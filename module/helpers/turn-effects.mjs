/**
 * Rolagens automáticas de "fim de efeito" no início do turno.
 *
 * Efeitos aplicados a um personagem (system.appliedEffects) podem ter uma
 * rolagem para encerrar (endRoll). Este helper executa essas rolagens
 * automaticamente no início do turno do personagem — sem o jogador precisar
 * clicar no botão 🎲. Em caso de sucesso (≥ CD), o efeito é removido (e a
 * condição associada, se houver).
 *
 * O processamento roda em um único cliente (o GM responsável) para evitar
 * rolagens/remoções duplicadas em mesa com vários jogadores.
 */

import { rollLigeia, resolveAttr, rerollFor, critFor, applyHealingToActor, applyDamageToActor, attackCategories, categoryMods, mergeReroll, hasAutoCrit, creatureTypeMods } from "./dice.mjs";
import { processWoundRollAtTurnStart } from "./wounds.mjs";
import { resolveEffectValue, resistMods, durationExpired, entrarEscalonados, recursosQueRegeneram } from "./effects.mjs";
import { privateResource } from "./chat-privacy.mjs";
import { tickEnchantmentsAtTurnStart, expirarEncantamentosPorTempo, tickEnchantmentTurnsForCombat } from "./enchant.mjs";
import { tickItensLigadosNoTurno, tickItensLigadosPorTurno, expirarItensLigadosPorTempo } from "./item-duration.mjs";
import { encerrarOQueDuraACena, mensagemDoFimDoCombate } from "./combat-end.mjs";

/** Detecta se ESTE cliente deve processar (apenas um GM ativo). */
function isResponsibleClient() {
  const activeGMs = game.users.filter((u) => u.isGM && u.active);
  if (!activeGMs.length) return game.user.isGM;
  const responsible = activeGMs.sort((a, b) => a.id.localeCompare(b.id))[0];
  return responsible?.id === game.user.id;
}

/**
 * Executa a rolagem de fim de UM efeito aplicado, postando o resultado.
 * @returns {boolean} true se o efeito encerrou (sucesso).
 */
async function rollEndForEffect(actor, ae) {
  const attrKey = ae.endRoll?.attr || "mente";
  const r = resolveAttr(actor, attrKey);
  const rBonus = r.rollBonus || 0;
  const rDados = r.rollDice || 0;
  const rm = actor.system?.rollMods || {};
  const rr = rerollFor(actor, attrKey);
  const cr = critFor(actor, attrKey);

  // CD do teste: normalmente fixa (endRoll.dc). No modo "refazer", o ATACANTE
  // rola o atributo do ataque de novo para gerar a CD fresca desta rodada
  // (rolagem resistida — ignora alcance, é só o contraste de atributos).
  let dc = ae.endRoll?.dc || 0;
  let atkNote = "";
  if (ae.endRoll?.reroll && ae.endRoll?.attackerUuid) {
    let attacker = null;
    try { attacker = await fromUuid(ae.endRoll.attackerUuid); } catch (e) { attacker = null; }
    // fromUuid pode devolver um token/ator; normaliza para o ator.
    if (attacker?.actor) attacker = attacker.actor;
    if (attacker) {
      const aKey = ae.endRoll.attackerAttr || "forca";
      const aR = resolveAttr(attacker, aKey);
      // Mesmas categorias do ataque original (corpo a corpo x à distância).
      const aCats = attackCategories(!!ae.endRoll.attackerMelee);
      const aRm = categoryMods(attacker, aCats);
      const aRr = rerollFor(attacker, aKey, aCats);
      const aCr = critFor(attacker, aKey, aCats);
      const atkRoll = await rollLigeia({
        attribute: aR.value,
        improvement: aR.dice + aRm.dice,
        bonus: aRm.bonus + (aR.rollBonus || 0),
        reroll1: aRr.reroll1, reroll6: aRr.reroll6,
        critBonus: aCr.critBonus, failBonus: aCr.failBonus,
      });
      dc = atkRoll.total;
      const aLabel = (CONFIG.LIGEIA?.attackAttrs?.[aKey]) || aKey;
      atkNote = ` <span class="lig-dc-note">(CD refeita: ${attacker.name} ${aLabel} → ${dc})</span>`;
      // Mostra também os dados do atacante na mensagem.
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: attacker }),
        flavor: `<div class="ligeia-roll-flavor"><strong>${attacker.name}</strong> — mantém <em>${ae.label}</em> sobre ${actor.name} (${aLabel} → ${dc})</div>`,
        rolls: [atkRoll.roll],
        sound: CONFIG.sounds.dice,
      });
    }
  }

  // Bônus para RESISTIR à condição que este efeito aplica: "+2 para se
  // livrar do que cega". Só vale se o efeito marca alguma condição.
  const res = resistMods(actor, ae.conditionId || "");
  // TIPO DE CRIATURA de quem aplicou o efeito: o bônus contra mortos-vivos
  // vale também para se livrar do que um morto-vivo lançou.
  let quemAplicou = null;
  if (ae.endRoll?.attackerUuid) {
    try { quemAplicou = await fromUuid(ae.endRoll.attackerUuid); } catch (e) { quemAplicou = null; }
    if (quemAplicou?.actor) quemAplicou = quemAplicou.actor;
  }
  const resTipo = creatureTypeMods(actor, quemAplicou ? [quemAplicou] : []);
  const resNote = (res.bonus || res.dice || res.rollDice)
    ? ` <span class="lig-dc-note">(resistência${res.bonus ? ` ${res.bonus > 0 ? "+" : ""}${res.bonus}` : ""}${(res.dice + res.rollDice) ? ` ${res.dice + res.rollDice > 0 ? "+" : ""}${res.dice + res.rollDice}D` : ""})</span>`
    : "";

  const result = await rollLigeia({
    attribute: r.value,
    improvement: r.dice + rDados + (rm.all?.dice || 0) + res.dice + res.rollDice
      + resTipo.dice + resTipo.rollDice,
    bonus: (rm.all?.bonus || 0) + rBonus + res.bonus + resTipo.bonus,
    difficulty: dc,
    reroll1: (() => { const v = mergeReroll(mergeReroll(rr.reroll1, res.reroll1), resTipo.reroll1); return v === Infinity ? "all" : v; })(),
    reroll6: (() => { const v = mergeReroll(mergeReroll(rr.reroll6, res.reroll6), resTipo.reroll6); return v === Infinity ? "all" : v; })(),
    critBonus: cr.critBonus + res.critBonus + resTipo.critBonus,
    failBonus: cr.failBonus + res.failBonus + resTipo.failBonus,
    // Um efeito pode garantir o crítico também aqui.
    forceCrit: hasAutoCrit(actor, attrKey),
  });
  const success = result.total >= dc;
  const label = (CONFIG.LIGEIA?.attackAttrs?.[attrKey]) || attrKey;
  const note = success
    ? `<span class="lig-outcome ok">Encerrou!</span>`
    : `<span class="lig-outcome ko">Persiste</span>`;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong> — encerrar <em>${ae.label}</em> (início do turno · ${label} vs CD ${dc}${atkNote}${resNote}): ${result.total} ${note}</div>`,
    rolls: [result.roll],
    sound: CONFIG.sounds.dice,
  });
  return success;
}

/**
 * REGENERAÇÃO no início do turno: efeitos aplicados com tickHeal recuperam
 * o recurso do portador enquanto durarem (contraparte do dano contínuo).
 * Efeitos desligados (disabled) não regeneram.
 */
export async function processRegenAtTurnStart(actor) {
  if (!actor) return;
  for (const ae of actor.system?.appliedEffects || []) {
    if (ae?.disabled) continue;
    const th = ae?.tickHeal || {};
    // Como o dano contínuo: número ou fórmula do portador.
    const amount = resolveEffectValue(th.amount, actor);
    if (amount <= 0) continue;
    const resource = th.resource || "hp";
    const applied = await applyHealingToActor(actor, amount, resource);
    const resLabel = { hp: "PV", mp: "PM", heroic: "PH" }[resource];
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong> — <em>${ae.label}</em>: <span class="lig-atk-heal">regenera <strong>${amount}</strong> ${resLabel}</span>${applied.applied ? privateResource(actor, ` (${resLabel}: ${applied.newValue}/${applied.newMax})`, resource) : ""}</div>`,
    });
  }
}

/**
 * REGENERAÇÃO DE RECURSO no início do turno (o tipo de efeito "regen"): cada
 * recurso com ao menos uma regeneração ativa volta 1 ponto — uma vez por
 * rodada, porque o turno do portador vem uma vez por rodada.
 *
 * NÃO ACUMULA: duas, três ou infinitas regenerações de PV dão 1 PV. É outra
 * coisa que a regeneração acima (tickHeal), que soma o valor de cada efeito
 * e segue igual. Recurso já no máximo não gera aviso.
 *
 * @returns {Promise<string[]>} os recursos que subiram
 */
export async function processResourceRegenAtTurnStart(actor) {
  if (!actor) return [];
  const subiram = [];
  const partes = [];
  for (const resource of recursosQueRegeneram(actor)) {
    const r = await applyHealingToActor(actor, 1, resource);
    if (!r?.applied || !(r.gained > 0)) continue;
    const rotulo = { hp: "PV", mp: "PM", heroic: "PH" }[resource];
    subiram.push(resource);
    partes.push(`+1 ${rotulo}${privateResource(actor, ` (${rotulo}: ${r.newValue}/${r.newMax})`, resource)}`);
  }
  if (partes.length) {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong> — Regeneração: <span class="lig-atk-heal">${partes.join(", ")}</span></div>`,
    });
  }
  return subiram;
}

/**
 * DANO CONTÍNUO no início do turno: efeitos aplicados com tickDamage ferem o
 * portador enquanto durarem (contraparte da regeneração acima).
 */
export async function processTickDamageAtTurnStart(actor) {
  if (!actor) return;
  for (const ae of actor.system?.appliedEffects || []) {
    if (ae?.disabled) continue;
    const tick = ae?.tickDamage || {};
    // Aceita número ou fórmula com as @variáveis de quem carrega o efeito.
    const amount = resolveEffectValue(tick.amount, actor);
    if (amount <= 0) continue;
    const resource = tick.resource || "hp";
    const applied = await applyDamageToActor(actor, amount, resource);
    const resLabel = { hp: "PV", mp: "PM", heroic: "PH" }[resource];
    const typeLabel = tick.type ? (CONFIG.LIGEIA?.damageTypes?.[tick.type] || tick.type) : "";
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong> — <em>${ae.label}</em>: ${amount} de dano${typeLabel ? " " + typeLabel : ""}${applied.applied ? privateResource(actor, ` (${resLabel}: ${applied.newValue}/${applied.newMax})`, resource) : ""}</div>`,
    });
  }
}

/**
 * DURAÇÃO POR RODADA: desconta 1 rodada de cada efeito aplicado com duração
 * no INÍCIO do turno do personagem e remove os que chegaram a zero (junto das
 * condições que eles marcavam). Efeitos com rounds = 0 duram até o fim da
 * cena e não são tocados.
 */
/**
 * Desconta UM TURNO dos efeitos que duram turnos.
 *
 * Diferente da contagem por rodada, esta vale para TODO MUNDO que está no
 * combate, a cada vez que a iniciativa anda — turno é a vez de uma criatura,
 * e ela passa para todos quando qualquer um age.
 *
 * @param {Combat} combat
 * @returns {Promise<string[]>} o que acabou, com o nome de quem o carregava
 */
export async function processTurnsForCombat(combat) {
  const fora = [];
  for (const c of combat?.combatants ?? []) {
    const actor = c?.actor;
    if (!actor?.isOwner) continue;
    const arr = foundry.utils.deepClone(actor.system?.appliedEffects || []);
    if (!arr.length) continue;

    const expirados = [];
    const restantes = [];
    for (const ae of arr) {
      if ((ae?.duration?.mode || "rounds") !== "turns") { restantes.push(ae); continue; }
      const turnos = resolveEffectValue(ae?.duration?.rounds, actor);
      if (turnos <= 0) { restantes.push(ae); continue; }
      const atual = (ae.duration.remaining > 0) ? ae.duration.remaining : turnos;
      const remaining = Math.max(0, atual - 1);
      ae.duration.remaining = remaining;
      if (remaining <= 0) expirados.push(ae);
      else restantes.push(ae);
    }
    if (!arr.some((ae) => (ae?.duration?.mode || "rounds") === "turns")) continue;
    try {
      await actor.update({ "system.appliedEffects": restantes });
      for (const ae of expirados) fora.push(`${ae.label || "Efeito"} (${actor.name})`);
    } catch (e) {
      console.warn("Ligeia | falha ao descontar turnos:", e);
    }
  }
  return fora;
}

export async function processDurationAtTurnStart(actor) {
  if (!actor?.isOwner) return;
  const arr = foundry.utils.deepClone(actor.system?.appliedEffects || []);
  if (!arr.length) return;

  const expirados = [];
  const restantes = [];
  for (const ae of arr) {
    // Só conta por rodada quem dura RODADAS. Hora, dia, semana, mês e ano
    // vencem no relógio do mundo, e cena e permanente não vencem por
    // contagem nenhuma — descontar aqui faria um efeito de três dias
    // acabar em três rodadas de combate.
    const modo = ae?.duration?.mode || "rounds";
    if (modo !== "rounds") { restantes.push(ae); continue; }
    const rounds = resolveEffectValue(ae?.duration?.rounds, actor);
    if (rounds <= 0) { restantes.push(ae); continue; } // vazio/0 = permanente
    // remaining só vale quando já foi iniciado (> 0). Como o campo da ficha
    // grava apenas "rounds", um efeito recém-criado tem remaining 0 — nesse
    // caso a contagem começa pelo total informado.
    const atual = (ae.duration.remaining > 0) ? ae.duration.remaining : rounds;
    const remaining = Math.max(0, atual - 1);
    ae.duration.remaining = remaining;
    if (remaining <= 0) expirados.push(ae);
    else restantes.push(ae);
  }
  // Nada expirou e nenhum efeito tem duração por rodada? Nada a gravar.
  // (a duração pode ser uma fórmula, então precisa ser resolvida aqui também)
  if (!expirados.length && !arr.some((ae) => (ae?.duration?.mode || "rounds") === "rounds"
    && resolveEffectValue(ae?.duration?.rounds, actor) > 0)) return;

  const update = { "system.appliedEffects": restantes };
  if (expirados.length) {
    // Tira as condições marcadas pelos efeitos que acabaram, a menos que
    // outro efeito ativo ainda as sustente.
    const aindaAtivas = new Set(
      restantes.filter((ae) => !ae.disabled && ae.conditionId).map((ae) => ae.conditionId),
    );
    const sair = new Set(
      expirados.map((ae) => ae.conditionId).filter((c) => c && !aindaAtivas.has(c)),
    );
    if (sair.size) {
      update["system.conditions"] = (actor.system?.conditions || []).filter((c) => !sair.has(c));
    }
  }
  await actor.update(update);

  for (const ae of expirados) {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong>: o efeito <em>${ae.label}</em> terminou.</div>`,
    });
  }
}

/**
 * ESCALONAMENTO: o alvo falhou mais uma vez em se livrar do efeito, e os
 * efeitos marcados para esta falha entram agora.
 *
 * Eles são acrescentados à MESMA lista do efeito original,
 * carimbados com a falha de onde vieram. É de propósito: tudo que já lê os
 * efeitos de um efeito aplicado passa a ler estes também, sem nenhum
 * caso à parte — e quando o efeito principal encerrar, eles saem junto,
 * porque nunca foram outra coisa senão parte dele.
 *
 * Falhas além do último degrau não acrescentam nada.
 *
 * @param {object} ae O efeito aplicado (clone, alterado no lugar).
 * @returns {string[]} Os nomes dos degraus que entraram agora.
 */
function escalarEfeito(ae) {
  const falha = (Number(ae.failures) || 0) + 1;
  ae.failures = falha;
  // Quem sabe quais entram é effects.mjs — a mesma conta que a aplicação
  // usa para a falha 0, para não haver duas respostas à mesma pergunta.
  return entrarEscalonados(ae, falha);
}

/**
 * Avisa no chat o que a falha trouxe.
 */
async function avisarEscalonamento(actor, ae, entraram) {
  if (!entraram.length) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong> — <em>${ae.label}</em> escalonou na ${ae.failures}ª falha: <strong>${entraram.join(", ")}</strong></div>`,
  });
  // (nomes acima: o rótulo do efeito escalonado, ou o tipo dele quando não
  // tiver nome — é o que o jogador vê no cartão.)
}

/**
 * Processa TODAS as rolagens de fim de efeito de um ator (as que estão
 * habilitadas e não desativadas). Remove os efeitos que encerrarem, junto das
 * condições associadas. Escalona os que persistirem. Faz uma única
 * atualização ao final.
 */
export async function processEndRollsAtTurnStart(actor) {
  if (!actor) return;
  const arr = foundry.utils.deepClone(actor.system?.appliedEffects || []);
  if (!arr.length) return;

  // Índices a remover (efeitos que encerraram).
  const toRemove = [];
  // Persistir é falhar: quem não encerrou escalona.
  let escalou = false;
  for (let i = 0; i < arr.length; i++) {
    const ae = arr[i];
    if (!ae?.endRoll?.enabled) continue;
    if (ae.disabled) continue; // efeito desligado não rola
    const ended = await rollEndForEffect(actor, ae);
    if (ended) { toRemove.push(i); continue; }
    const entraram = escalarEfeito(ae);
    escalou = true; // o contador de falhas subiu, mesmo sem degrau nesta
    await avisarEscalonamento(actor, ae, entraram);
  }
  if (!toRemove.length && !escalou) return;

  // Monta o novo array sem os encerrados e limpa condições associadas.
  const removeSet = new Set(toRemove);
  const conditionsToClear = new Set(
    toRemove.map((i) => arr[i].conditionId).filter(Boolean)
  );
  const newArr = arr.filter((_, i) => !removeSet.has(i));
  const upd = { "system.appliedEffects": newArr };
  if (conditionsToClear.size) {
    upd["system.conditions"] = (actor.system?.conditions || []).filter(
      (c) => !conditionsToClear.has(c)
    );
  }
  await actor.update(upd);
}

/**
 * Rola o fim de UM efeito aplicado (por índice) e, em caso de sucesso, remove
 * o efeito e a condição associada. Usada tanto pelo botão manual da ficha
 * quanto (indiretamente) pelo processamento automático de turno.
 */
export async function rollSingleEndEffect(actor, idx) {
  const arr = foundry.utils.deepClone(actor.system?.appliedEffects || []);
  const ae = arr[idx];
  if (!ae || !ae.endRoll?.enabled) return false;
  const ended = await rollEndForEffect(actor, ae);
  if (!ended) {
    // Falhou: sobe um degrau, pelo mesmo caminho do início de turno.
    const entraram = escalarEfeito(ae);
    await actor.update({ "system.appliedEffects": arr });
    await avisarEscalonamento(actor, ae, entraram);
    return false;
  }
  arr.splice(idx, 1);
  const upd = { "system.appliedEffects": arr };
  if (ae.conditionId) {
    upd["system.conditions"] = (actor.system?.conditions || []).filter((c) => c !== ae.conditionId);
  }
  await actor.update(upd);
  return true;
}

/** Registra o hook de início de turno para as rolagens de fim de efeito. */
/**
 * Expira os efeitos cuja duração conta no RELÓGIO DO MUNDO.
 *
 * Hora, dia, semana, mês e ano não contam em rodadas: eles guardam o
 * instante em que acabam e vencem quando o Mestre avança o relógio — entre
 * cenas, num descanso, num salto de dias. Rodadas, cena e permanente
 * passam batido por aqui.
 *
 * @returns {Promise<string[]>} os nomes do que venceu
 */
export async function expireTimedEffects(actor, agora = null) {
  if (!actor?.isOwner) return [];
  const arr = actor.system?.appliedEffects || [];
  if (!arr.length) return [];
  const vencidos = arr.filter((ae) => durationExpired(ae?.duration, agora));
  if (!vencidos.length) return [];

  const fora = new Set(vencidos.map((ae) => ae.fxId).filter(Boolean));
  const restantes = arr.filter((ae) => !fora.has(ae.fxId));
  // As condições que só esses efeitos sustentavam saem junto.
  const aindaAtivas = new Set(
    restantes.filter((ae) => !ae.disabled && ae.conditionId).map((ae) => ae.conditionId),
  );
  const sair = new Set(
    vencidos.map((ae) => ae.conditionId).filter((c) => c && !aindaAtivas.has(c)),
  );
  const update = { "system.appliedEffects": restantes };
  if (sair.size) {
    update["system.conditions"] = (actor.system?.conditions || []).filter((c) => !sair.has(c));
  }
  await actor.update(update);
  return vencidos.map((ae) => ae.label || "Efeito");
}

export function registerTurnEffectHooks() {
  // FIM DO COMBATE: o que durava rodadas, turnos ou a cena acaba junto —
  // só de quem lutou NESTE combate (ver combat-end.mjs). Encerrar o combate
  // no Foundry apaga o documento, e é isso que dispara este gancho.
  Hooks.on("deleteCombat", async (combat) => {
    if (!isResponsibleClient()) return;
    try {
      const content = mensagemDoFimDoCombate(await encerrarOQueDuraACena(combat));
      if (content) await ChatMessage.create({ content });
    } catch (e) {
      console.warn("Ligeia | falha ao encerrar o que durava a cena:", e);
    }
  });

  // O RELÓGIO DO MUNDO avançou: o que durava horas, dias ou anos pode ter
  // vencido. É o que faz uma maldição de uma semana cair num descanso
  // longo, sem depender de combate nenhum.
  Hooks.on("updateWorldTime", async (worldTime) => {
    if (!isResponsibleClient()) return;
    for (const actor of globalThis.game?.actors ?? []) {
      try {
        const idos = await expireTimedEffects(actor, worldTime);
        // Os encantamentos gravados nos itens contam pelo mesmo relógio.
        idos.push(...(await expirarEncantamentosPorTempo(actor, worldTime)));
        // Itens ligados com duração no relógio: desligam sozinhos.
        idos.push(...(await expirarItensLigadosPorTempo(actor, worldTime)));
        if (idos.length) {
          await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor }),
            content: `<div class="ligeia-roll-flavor">Com o tempo, acabou: <strong>${idos.join(", ")}</strong></div>`,
          });
        }
      } catch (e) {
        console.warn("Ligeia | falha ao expirar efeito por tempo:", e);
      }
    }
  });

  Hooks.on("updateCombat", async (combat, changed, options, userId) => {
    if (!isResponsibleClient()) return;
    // Só quando o turno (ou a rodada, que muda o combatente) avança.
    const turnChanged =
      Object.prototype.hasOwnProperty.call(changed, "turn") ||
      Object.prototype.hasOwnProperty.call(changed, "round");
    if (!turnChanged) return;
    // TURNOS: contam para todo mundo do combate, porque a vez de qualquer
    // um é um turno que passou. Vem antes do resto, para que um efeito de
    // "1 turno" não chegue a agir de novo.
    const turnosFim = await processTurnsForCombat(combat);
    // Encantamentos "em turnos" contam igual, nos itens de todo mundo.
    turnosFim.push(...(await tickEnchantmentTurnsForCombat(combat)));
    // Itens ligados "em turnos", nas mãos de todo mundo, também.
    turnosFim.push(...(await tickItensLigadosPorTurno(combat)));
    if (turnosFim.length) {
      await ChatMessage.create({
        content: `<div class="ligeia-roll-flavor">Passou o turno: <strong>${turnosFim.join(", ")}</strong></div>`,
      });
    }

    const actor = combat.combatant?.actor;
    if (!actor) return;
    // Ordem do início do turno: os efeitos agem (dano/cura contínuos), o
    // personagem tenta se livrar deles (rolagens de fim) e só então o tempo
    // passa (desconto de 1 rodada de duração).
    await processTickDamageAtTurnStart(actor);
    await processRegenAtTurnStart(actor);
    // A regeneração de recurso: 1 ponto por recurso, sem acumular.
    await processResourceRegenAtTurnStart(actor);
    await processEndRollsAtTurnStart(actor);
    await processDurationAtTurnStart(actor);
    // Encantamentos com duração nos itens deste personagem, e os itens
    // ligados "em rodadas" dele (desligam sozinhos ao fim da duração).
    const encFim = await tickEnchantmentsAtTurnStart(actor);
    encFim.push(...(await tickItensLigadosNoTurno(actor)));
    if (encFim.length) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong>: ${encFim.length > 1 ? "terminaram" : "terminou"} <em>${encFim.join(", ")}</em>.</div>`,
      });
    }
    // Ferimentos graves / à beira da morte: Vigor no começo do turno.
    await processWoundRollAtTurnStart(actor);
  });
}
