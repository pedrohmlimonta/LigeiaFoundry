/**
 * ENCANTAR ITENS
 * ===========================================================================
 * Um efeito pode, em vez de valer para o personagem, ser gravado num ITEM:
 * é o que chamamos de encantamento. A partir daí ele vale nas AÇÕES daquele
 * item — bônus e penalidades na rolagem, dados de melhoria, crítico,
 * rerrolagem e dano.
 *
 * Vale para os três tipos de efeito do sistema, como todo o resto:
 *   - efeito de um item (marca `enchant` no próprio efeito);
 *   - efeito aplicável por uma ação (`fxEnchant`), que encanta um item do ALVO;
 *   - efeito ativo da ficha (`enchant`), que encanta um item do personagem.
 *
 * O encantamento mora no item encantado (`system.enchantments`), não em quem
 * lançou: assim ele segue o item se ele mudar de dono, e some quando o item
 * some. Cada um guarda de onde veio e quanto ainda dura.
 */

import { resolveEffectValue, durationFrom, durationExpired, durationLeftLabel, normalizeKey } from "./effects.mjs";
import { updateItemAsGM, updateActorAsGM } from "./gm-proxy.mjs";
import { icone } from "./icons.mjs";

/** Tipos de item que fazem sentido encantar (os que têm ações). */
export const ENCHANTABLE_TYPES = ["equipamento", "habilidade", "magia", "traco", "complicacao"];

/**
 * O item aceita encantamento?
 *
 * Além do tipo, cada item tem a trava "não encantável" na ficha dele
 * (`system.noEnchant`, desmarcada por padrão). Marcada, o item deixa de
 * aparecer na lista de escolha — serve para relíquias, itens de trama e
 * qualquer coisa que o Mestre não queira ver encantada.
 *
 * @param {Item} item
 * @returns {boolean}
 */
export function isEnchantable(item) {
  if (!item || !ENCHANTABLE_TYPES.includes(item.type)) return false;
  return !item.system?.noEnchant;
}

/**
 * Itens de um ator que podem receber encantamento.
 * @param {Actor} actor
 * @returns {Item[]}
 */
export function enchantableItemsOf(actor) {
  return (actor?.items || []).filter((i) => isEnchantable(i));
}

/**
 * Encantamentos que valem AGORA num item (os não desligados).
 * @param {Item} item
 * @returns {Array<object>}
 */
export function activeEnchantmentsOf(item) {
  return (item?.system?.enchantments || []).filter((e) => e && !e.disabled);
}

/**
 * Soma o que os encantamentos de um item somam às ações dele.
 *
 * Devolve só o que faz sentido numa ação: o que entra na rolagem e o que
 * entra no dano. Efeitos de outros tipos (condição, tamanho, recursos) são
 * ignorados aqui — eles não têm onde atuar numa ação de item.
 *
 * @param {Item} item
 * @param {Actor} actor  dono do item, para resolver fórmulas
 * @param {string} attrKey atributo da rolagem (para efeitos mirados nele)
 * @returns {{bonus:number, dice:number, rollDice:number, damage:number,
 *            critBonus:number, failBonus:number, reroll1:number|string,
 *            reroll6:number|string, labels:string[]}}
 */
export function enchantmentMods(item, actor, attrKey = "") {
  const out = {
    bonus: 0, dice: 0, rollDice: 0, damage: 0,
    critBonus: 0, failBonus: 0, reroll1: 0, reroll6: 0, labels: [],
  };
  const lista = activeEnchantmentsOf(item);
  if (!lista.length) return out;

  // Alvos que valem para a rolagem desta ação: o atributo usado, "todas as
  // rolagens" e as categorias de ataque.
  const valeNaRolagem = (alvo) => {
    const a = String(alvo || "all");
    if (a === "all" || a === "attack") return true;
    return !!attrKey && a === attrKey;
  };

  for (const ench of lista) {
    let contou = false;
    for (const e of ench.effects || []) {
      if (!e || e.enabled === false) continue;
      const v = resolveEffectValue(e.value, actor);
      switch (e.type) {
        case "bonus": case "attr":
          if (!valeNaRolagem(e.target)) continue;
          out.bonus += v; break;
        case "dice":
          if (!valeNaRolagem(e.target)) continue;
          out.dice += v; break;
        case "rollDice":
          if (!valeNaRolagem(e.target)) continue;
          out.rollDice += v; break;
        case "crit":
          if (!valeNaRolagem(e.target)) continue;
          out.critBonus += v; break;
        case "fumble":
          if (!valeNaRolagem(e.target)) continue;
          out.failBonus += v; break;
        case "reroll1":
          if (!valeNaRolagem(e.target)) continue;
          out.reroll1 = e.rerollAll ? "all" : (out.reroll1 === "all" ? "all" : (Number(out.reroll1) || 0) + v);
          break;
        case "reroll6":
          if (!valeNaRolagem(e.target)) continue;
          out.reroll6 = e.rerollAll ? "all" : (out.reroll6 === "all" ? "all" : (Number(out.reroll6) || 0) + v);
          break;
        case "damage":
          // Dano somado às parcelas da ação (o alvo aqui é o tipo de dano).
          out.damage += v; break;
        default:
          continue; // tipos sem lugar numa ação de item
      }
      contou = true;
    }
    if (contou) out.labels.push(ench.label || "Encantamento");
  }
  return out;
}

/* ======================================================================== */
/*  Gravar e remover                                                        */
/* ======================================================================== */

/**
 * Grava um encantamento num item.
 * @param {Item} item
 * @param {object} ench {id, label, effects, rounds, source}
 */
export async function applyEnchantment(item, ench) {
  if (!item) return false;
  const lista = foundry.utils.deepClone(item.system?.enchantments || []);
  const rodadas = resolveEffectValue(ench.rounds, item.parent);
  // A duração traduzida: rodadas contam no combate, hora/dia/semana/mês/ano
  // contam no relógio do mundo, cena e permanente não contam.
  // Quando o encantamento HERDA o prazo de um efeito que já estava
  // correndo (o botão ✨ na ficha), vem o instante de acabar pronto: usá-lo
  // é o que impede o relógio de reiniciar a cada troca de item.
  // Sem modo declarado vale RODADAS, e não cena: é como os encantamentos
  // sempre contaram, e quem não disser nada continua contando assim.
  const prazo = (ench.until != null)
    ? { mode: ench.durMode || "rounds", until: ench.until }
    : durationFrom(ench.durMode || "rounds", rodadas);
  // USOS: o total vem resolvido (fórmula já virou número); 0 = sem
  // limite. `usesLeft` é o que já sobrava de antes — o ✨ da ficha, ao
  // trocar de item, não pode recarregar os usos gastos.
  const usos = Math.max(0, Math.round(Number(ench.uses) || 0));
  const sobra = ench.usesLeft == null ? usos : Math.max(0, Math.min(usos, Math.round(Number(ench.usesLeft) || 0)));
  const id = ench.id || foundry.utils.randomID();
  // O mesmo id já gravado aqui (o ✨ apertado de novo no mesmo item) é
  // TROCADO, não repetido: dois registros com um id só e o "remover"
  // tiraria os dois, o gasto de usos contaria em dobro.
  const jaTinha = lista.findIndex((e) => e?.id === id);
  if (jaTinha >= 0) lista.splice(jaTinha, 1);
  lista.push({
    id,
    label: ench.label || "Encantamento",
    effects: foundry.utils.deepClone(ench.effects || []),
    rounds: String(ench.rounds ?? "0"),
    // Só a contagem em rodadas (ou turnos) tem "quantas faltam": nos modos
    // de tempo o que vale é o instante de acabar, e em cena/permanente, nada.
    remaining: (prazo.mode === "rounds" || prazo.mode === "turns") ? rodadas : 0,
    durMode: prazo.mode,
    until: prazo.until,
    source: ench.source || "",
    disabled: false,
    // O que as AÇÕES do item passam a aplicar no alvo delas, e em quais
    // ações. Vazio nos dois = encantamento comum, que só mexe na rolagem.
    appliesEffects: foundry.utils.deepClone(ench.appliesEffects || []),
    actions: [...(ench.actions || [])],
    uses: sobra,
    usesMax: usos,
    spendOn: ench.spendOn === "hit" ? "hit" : "use",
    // Só parcelas com fórmula: uma linha vazia no editor não vira dano.
    extraDamage: foundry.utils.deepClone((ench.extraDamage || []).filter((x) => String(x?.formula || "").trim())),
  });
  // Encantar o item de OUTRO personagem é comum (um mago abençoa a espada do
  // guerreiro, um inimigo amaldiçoa a arma de quem ataca). Quem conjura
  // raramente é dono da ficha do alvo, então a gravação passa pelo Mestre.
  const res = await updateItemAsGM(item, { "system.enchantments": lista });
  if (!res.ok) {
    console.warn("Ligeia | não foi possível encantar o item:", res);
    if (res.noGM) ui.notifications?.warn("Encantar o item de outro personagem exige um Mestre conectado.");
    else if (res.timeout) ui.notifications?.warn("O Mestre não respondeu ao pedido de encantamento.");
    else ui.notifications?.warn(`Não foi possível encantar ${item.name}.`);
  }
  return res.ok;
}

/**
 * Pergunta em QUAIS ações do item o encantamento vai pôr seus efeitos.
 *
 * Devolve os rótulos normalizados das escolhidas, ou lista VAZIA para
 * "todas" — que é como o resto do sistema lê "sem restrição". Devolve null
 * se a pessoa desistiu.
 *
 * @param {Item} item
 * @param {string} titulo
 * @returns {Promise<string[]|null>}
 */
export async function pedirAcoesDoItem(item, titulo = "Em quais ações?") {
  const acoes = (item?.system?.actions || []).filter(Boolean);
  // Sem ação nenhuma não há o que escolher — e o encantamento fica parado
  // até o item ganhar uma. Quem conjura precisa saber disso agora.
  if (!acoes.length) {
    ui.notifications?.warn(`${item?.name || "O item"} não tem ações: os efeitos do encantamento só vão valer quando ele tiver alguma.`);
    return [];
  }
  // Com UMA ação também pergunta: escolher "esta ação" e escolher "todas"
  // dão no mesmo hoje, mas não quando o item ganhar outra — e quem encanta
  // precisa ver onde o encantamento vai agir.

  const escapar = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
  const linhas = acoes.map((a, i) => {
    const rot = a.label || `Ação ${i + 1}`;
    return `<label class="lig-inline-check" style="display:block">
      <input type="checkbox" name="acao" value="${escapar(normalizeKey(rot))}"/> ${escapar(rot)}
    </label>`;
  }).join("");

  const r = await foundry.applications.api.DialogV2.wait({
    window: { title: titulo },
    content: `<p class="lig-hint">Marque as ações de <strong>${escapar(item?.name)}</strong> em que o
      encantamento age — os efeitos que elas aplicam e o dano extra (este, só nas que já causam
      dano). Sem marcar nenhuma, vale para todas.</p>${linhas}`,
    buttons: [
      {
        action: "ok", label: "Encantar", default: true,
        callback: (ev, btn) => Array.from(btn.form.elements.acao?.length
          ? btn.form.elements.acao : [btn.form.elements.acao])
          .filter((c) => c?.checked).map((c) => c.value),
      },
      { action: "todas", label: "Todas as ações", callback: () => [] },
      { action: "cancel", label: "Cancelar" },
    ],
    rejectClose: false,
  });
  if (r === "cancel" || r == null) return null;
  return Array.isArray(r) ? r : [];
}

/**
 * Os efeitos que UMA ação aplica no alvo: os dela mais os que os
 * encantamentos do item acrescentaram.
 *
 * Um encantamento pode fazer as ações do item aplicarem efeitos — "esta
 * espada agora envenena quem ela acertar". Os efeitos vêm na MESMA forma
 * dos efeitos da própria ação, e entram DEPOIS deles: assim os índices dos
 * efeitos da ação não mudam, e a caixa de "quais efeitos aplicar" continua
 * apontando para os mesmos.
 *
 * Existe uma função só porque a pergunta é feita em dois lugares (a caixa
 * de escolha e a hora de aplicar); duas listas diferentes fariam a pessoa
 * escolher uma coisa e o alvo receber outra.
 *
 * @param {object} action A ação.
 * @param {Item} [item] O item dono dela.
 * @returns {Array<object>}
 */
export function efeitosAplicadosPelaAcao(action, item = null) {
  const daAcao = action?.appliesEffects || [];
  if (!item) return [...daAcao];
  const chave = normalizeKey(action?.label || "");
  const doEncanto = [];
  for (const ench of activeEnchantmentsOf(item)) {
    const lista = ench?.appliesEffects || [];
    if (!lista.length) continue;
    // Sem ações escolhidas, vale em todas.
    const quais = (ench.actions || []).filter(Boolean);
    if (quais.length && !quais.includes(chave)) continue;
    for (const fx of lista) {
      doEncanto.push({
        ...foundry.utils.deepClone(fx),
        // De onde veio, para o cartão poder dizer.
        enchantLabel: ench.label || "Encantamento",
      });
    }
  }
  return [...daAcao, ...doEncanto];
}

/**
 * Tira TODOS os encantamentos de um item de uma vez.
 *
 * @param {Item} item
 * @returns {Promise<number>} Quantos saíram.
 */
export async function removeAllEnchantments(item) {
  const quantos = (item?.system?.enchantments || []).length;
  if (!quantos) return 0;
  const res = await updateItemAsGM(item, { "system.enchantments": [] });
  if (!res.ok) {
    console.warn("Ligeia | não foi possível limpar os encantamentos:", res);
    return 0;
  }
  return quantos;
}

/**
 * Remove um encantamento de um item, pelo id.
 * @param {Item} item
 * @param {string} id
 */
export async function removeEnchantment(item, id) {
  if (!item || !id) return false;
  const lista = (item.system?.enchantments || []).filter((e) => e.id !== id);
  if (lista.length === (item.system?.enchantments || []).length) return false;
  const res = await updateItemAsGM(item, { "system.enchantments": lista });
  if (!res.ok) console.warn("Ligeia | não foi possível remover o encantamento:", res);
  return res.ok;
}

/**
 * Pergunta qual(is) item(ns) encantar.
 *
 * Com `quantos` acima de 1, a caixa vira uma lista de marcar e o efeito
 * pode encantar vários itens de uma vez, até o limite.
 *
 * @param {Actor} actor  dono dos itens
 * @param {string} titulo
 * @param {object} [opts]
 * @param {number} [opts.quantos] Quantos itens podem ser encantados (1 ou mais).
 * @returns {Promise<Item[]|null>} Os itens escolhidos, ou null se desistiu.
 */
export async function pedirItemParaEncantar(actor, titulo = "Encantar um item", { quantos = 1 } = {}) {
  const itens = enchantableItemsOf(actor);
  if (!itens.length) {
    // Ou o alvo não carrega nada encantável, ou tudo que ele tem está
    // marcado como não encantável — vale distinguir, senão parece bug.
    const travados = (actor?.items || []).filter(
      (i) => ENCHANTABLE_TYPES.includes(i.type) && i.system?.noEnchant,
    ).length;
    ui.notifications?.warn(travados
      ? `Os itens de ${actor?.name || "o alvo"} estão marcados como não encantáveis.`
      : `${actor?.name || "O alvo"} não tem itens que possam ser encantados.`);
    return null;
  }

  // Agrupa por tipo, com os equipamentos primeiro: é o que se encanta na
  // prática, e numa ficha cheia a lista solta fica difícil de ler.
  const escapar = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
  const rotulos = {
    equipamento: "Equipamentos", magia: "Magias", habilidade: "Habilidades",
    traco: "Traços", complicacao: "Complicações",
  };
  const opcoes = ENCHANTABLE_TYPES.map((tipo) => {
    const doTipo = itens.filter((i) => i.type === tipo);
    if (!doTipo.length) return "";
    const linhas = doTipo.map((i) => {
      const qtd = i.type === "equipamento" && (i.system?.qty ?? 1) > 1 ? ` ×${i.system.qty}` : "";
      const jaTem = (i.system?.enchantments || []).length;
      const nota = jaTem ? ` — já encantado (${jaTem})` : "";
      return `<option value="${i.id}">${escapar(i.name)}${qtd}${nota}</option>`;
    }).join("");
    return `<optgroup label="${rotulos[tipo] || tipo}">${linhas}</optgroup>`;
  }).join("");

  // Encantar UM é o caso comum: uma lista suspensa basta e é mais rápida.
  // Vários pede marcar, e aí o limite precisa aparecer e ser respeitado.
  const limite = Math.max(1, Math.floor(Number(quantos) || 1));
  if (limite === 1) {
    const escolhido = await foundry.applications.api.DialogV2.wait({
      window: { title: titulo },
      content: `<p class="lig-hint">O efeito passa a valer nas ações deste item.</p>
        <label>Item de ${escapar(actor?.name) || "—"}<select name="itemId" style="width:100%">${opcoes}</select></label>`,
      buttons: [
        { action: "ok", label: "Encantar", default: true, callback: (ev, btn) => btn.form.elements.itemId.value },
        { action: "cancel", label: "Cancelar" },
      ],
      rejectClose: false,
    });
    if (!escolhido || escolhido === "cancel") return null;
    const it = actor.items.get(escolhido);
    return it ? [it] : null;
  }

  // Lista de marcar, agrupada do mesmo jeito.
  const grupos = ENCHANTABLE_TYPES.map((tipo) => {
    const doTipo = itens.filter((i) => i.type === tipo);
    if (!doTipo.length) return "";
    const linhas = doTipo.map((i) => {
      const qtd = i.type === "equipamento" && (i.system?.qty ?? 1) > 1 ? ` ×${i.system.qty}` : "";
      const jaTem = (i.system?.enchantments || []).length;
      const nota = jaTem ? ` <span class="lig-hint">— já encantado (${jaTem})</span>` : "";
      return `<label class="lig-inline-check" style="display:block">
        <input type="checkbox" name="itemId" value="${i.id}"/> ${escapar(i.name)}${qtd}${nota}
      </label>`;
    }).join("");
    return `<div class="lig-section-title">${rotulos[tipo] || tipo}</div>${linhas}`;
  }).join("");

  const escolhidos = await foundry.applications.api.DialogV2.wait({
    window: { title: titulo, resizable: true },
    position: { width: 520, height: 460 },
    content: `<div class="ligeia-sheet-body">
      <p class="lig-hint">O efeito passa a valer nas ações destes itens.
        Marque até <strong>${limite}</strong> item(ns) de ${escapar(actor?.name) || "—"}.</p>
      ${grupos}</div>`,
    buttons: [
      {
        action: "ok", label: "Encantar", default: true,
        callback: (ev, btn) => {
          const campos = btn.form.elements.itemId;
          const lista = campos?.length ? Array.from(campos) : [campos].filter(Boolean);
          return lista.filter((c) => c?.checked).map((c) => c.value);
        },
      },
      { action: "cancel", label: "Cancelar" },
    ],
    rejectClose: false,
  });
  if (!Array.isArray(escolhidos) || !escolhidos.length) return null;
  // Mais do que o limite: valem os primeiros, e a pessoa fica sabendo.
  const dentro = escolhidos.slice(0, limite);
  if (escolhidos.length > dentro.length) {
    ui.notifications?.warn(`O efeito encanta até ${limite} item(ns); os ${escolhidos.length - dentro.length} últimos marcados ficaram de fora.`);
  }
  return dentro.map((id) => actor.items.get(id)).filter(Boolean);
}

/**
 * Desconta uma rodada dos encantamentos com duração e remove os que
 * acabaram. Chamado no início do turno do dono, junto dos demais efeitos.
 * @param {Actor} actor
 * @returns {Promise<string[]>} rótulos dos que terminaram
 */
export async function tickEnchantmentsAtTurnStart(actor) {
  const terminados = [];
  for (const item of actor?.items || []) {
    const lista = item.system?.enchantments || [];
    if (!lista.length) continue;
    const restantes = [];
    let mudou = false;
    for (const ench of lista) {
      // Só a contagem em rodadas desconta por turno: cena e permanente não
      // vencem, e hora/dia/semana/mês/ano vencem pelo relógio do mundo.
      if ((ench.durMode || "rounds") !== "rounds") { restantes.push(ench); continue; }
      const rodadas = resolveEffectValue(ench.rounds, actor);
      if (rodadas <= 0) { restantes.push(ench); continue; } // 0 = permanente
      const falta = (ench.remaining > 0 ? ench.remaining : rodadas) - 1;
      mudou = true;
      if (falta <= 0) terminados.push(`${ench.label} (${item.name})`);
      else restantes.push({ ...ench, remaining: falta });
    }
    if (mudou) {
      const res = await updateItemAsGM(item, { "system.enchantments": restantes });
      if (!res.ok) console.warn("Ligeia | falha ao descontar encantamento:", res);
    }
  }
  return terminados;
}

/**
 * Retira os encantamentos cujo prazo no RELÓGIO DO MUNDO venceu — os de
 * hora, dia, semana, mês e ano. Chamado quando o tempo do mundo avança, não
 * por turno: uma hora de encantamento acaba ao passar a hora, esteja ou não
 * alguém em combate.
 *
 * @param {Actor} actor
 * @param {number} agora  o tempo do mundo
 * @returns {Promise<string[]>} rótulos dos que terminaram
 */
export async function expirarEncantamentosPorTempo(actor, agora = null) {
  const terminados = [];
  for (const item of actor?.items || []) {
    const lista = item.system?.enchantments || [];
    if (!lista.length) continue;
    const restantes = lista.filter((ench) => {
      if (!durationExpired({ until: ench?.until }, agora)) return true;
      terminados.push(`${ench.label} (${item.name})`);
      return false;
    });
    if (restantes.length !== lista.length) {
      const res = await updateItemAsGM(item, { "system.enchantments": restantes });
      if (!res.ok) console.warn("Ligeia | falha ao expirar encantamento:", res);
    }
  }
  return terminados;
}

/* ======================================================================== */
/*  USOS: cada uso de uma ação que o encantamento afeta gasta um            */
/* ======================================================================== */

/**
 * O encantamento age NESTA ação?
 *
 * Bônus na rolagem e no dano (`effects`) valem em todas as ações do item.
 * Os efeitos que as ações aplicam (`appliesEffects`) valem nas ações
 * escolhidas ao encantar — nenhuma escolhida, todas.
 */
function ageNaAcao(ench, chave, action = null) {
  if ((ench?.effects || []).length) return true;
  const quais = (ench?.actions || []).filter(Boolean);
  const naEscolhida = !quais.length || quais.includes(chave);
  if ((ench?.appliesEffects || []).length && naEscolhida) return true;
  // O dano extra só age em ação que já causa dano (ver danoExtraDoEncantamento).
  if ((ench?.extraDamage || []).length && naEscolhida && acaoCausaDano(action)) return true;
  return false;
}

/**
 * GASTA UM USO de cada encantamento do item que age na ação usada.
 *
 * Chamado quando a ação ACONTECEU (as saídas de "desistiu" ficam antes). Um
 * encantamento "só ao acertar" gasta quando a ação acertou alguém — ação sem
 * alvo nenhum não acerta ninguém, então não gasta nesse modo. No zero o
 * encantamento acaba; se ele vinha do ✨ da ficha, o efeito que o segurava
 * sai junto.
 *
 * @param {Item} item
 * @param {object} action
 * @param {object} [opts]
 * @param {boolean} [opts.acertou] A ação acertou pelo menos um alvo?
 * @returns {Promise<string>} linhas para o cartão da ação ("" se nada mudou)
 */
export async function gastarUsosDosEncantamentos(item, action, { acertou = false } = {}) {
  const lista = item?.system?.enchantments || [];
  if (!lista.length) return "";
  const chave = normalizeKey(action?.label || "");
  const novos = [];
  const restam = [];
  const esgotados = [];
  for (const ench of lista) {
    const max = Number(ench?.usesMax) || 0;
    const gasta = ench && !ench.disabled && max > 0 && ageNaAcao(ench, chave, action)
      && (ench.spendOn !== "hit" || acertou);
    if (!gasta) { novos.push(ench); continue; }
    const resta = Math.max(0, (Number(ench.uses) || 0) - 1);
    if (resta <= 0) { esgotados.push(ench); continue; }
    novos.push({ ...ench, uses: resta });
    restam.push(`${ench.label} ${resta}/${max}`);
  }
  if (!restam.length && !esgotados.length) return "";
  const res = await updateItemAsGM(item, { "system.enchantments": novos });
  if (!res.ok) {
    console.warn("Ligeia | não foi possível gastar o uso do encantamento:", res);
    return "";
  }
  if (esgotados.length) await retirarEfeitosQueSeguravam(item, esgotados);
  const esc = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
  const linhas = [];
  if (restam.length) linhas.push(`<div class="lig-atk-fx">${icone("wand-magic-sparkles")} Usos: ${esc(restam.join(" · "))}</div>`);
  for (const e of esgotados) {
    linhas.push(`<div class="lig-atk-fx">${icone("wand-magic-sparkles")} <strong>${esc(e.label)}</strong> se esgotou — ${esc(item.name)} não está mais encantado por ele</div>`);
  }
  return linhas.join("");
}

/**
 * O ✨ da aba Efeitos deixa o efeito na ficha, SEGURANDO o encantamento
 * (mesmo id). Esgotados os usos, o efeito não tem mais o que segurar.
 */
async function retirarEfeitosQueSeguravam(item, esgotados) {
  const actor = item?.parent;
  if (actor?.documentName !== "Actor") return;
  const ids = new Set(esgotados.map((e) => e?.id).filter(Boolean));
  const atuais = actor.system?.appliedEffects || [];
  const ficam = atuais.filter((ae) => !(ae?.fxId && ids.has(ae.fxId) && ae.enchantItemId === item.id));
  if (ficam.length === atuais.length) return;
  const res = await updateActorAsGM(actor, { "system.appliedEffects": ficam });
  if (!res.ok) console.warn("Ligeia | não foi possível tirar o efeito do encantamento esgotado:", res);
}

/* ======================================================================== */
/*  DURAÇÃO EM TURNOS                                                       */
/* ======================================================================== */

/**
 * Desconta UM TURNO dos encantamentos que duram turnos, nos itens de todo
 * mundo que está no combate — turno é a vez de uma criatura, e ele passa
 * para todos quando qualquer um age. É a mesma conta dos efeitos aplicados
 * (processTurnsForCombat); sem ela, um encantamento "em turnos" nunca
 * acabava.
 *
 * @param {Combat} combat
 * @returns {Promise<string[]>} o que acabou, com o nome do item
 */
export async function tickEnchantmentTurnsForCombat(combat) {
  const terminados = [];
  for (const c of combat?.combatants ?? []) {
    const actor = c?.actor;
    if (!actor?.isOwner) continue;
    for (const item of actor.items || []) {
      const lista = item.system?.enchantments || [];
      if (!lista.some((e) => (e?.durMode || "rounds") === "turns")) continue;
      const restantes = [];
      for (const ench of lista) {
        if ((ench.durMode || "rounds") !== "turns") { restantes.push(ench); continue; }
        const turnos = resolveEffectValue(ench.rounds, actor);
        if (turnos <= 0) { restantes.push(ench); continue; }
        const falta = (ench.remaining > 0 ? ench.remaining : turnos) - 1;
        if (falta <= 0) terminados.push(`${ench.label} (${item.name})`);
        else restantes.push({ ...ench, remaining: falta });
      }
      const res = await updateItemAsGM(item, { "system.enchantments": restantes });
      if (!res.ok) console.warn("Ligeia | falha ao descontar turno de encantamento:", res);
    }
  }
  return terminados;
}

/* ======================================================================== */
/*  O QUE A LINHA DO ENCANTAMENTO MOSTRA                                    */
/* ======================================================================== */

/**
 * Quanto falta, em palavras, para a linha do encantamento no item. Toda
 * duração diz alguma coisa — antes, cena e permanente saíam em branco, e
 * parecia que o encantamento não tinha duração.
 */
export function duracaoDoEncantamento(ench) {
  if (!ench) return "";
  if (ench.until != null) return durationLeftLabel({ until: ench.until });
  const modo = ench.durMode || "rounds";
  if (modo === "scene") return "até o fim da cena";
  if (modo === "permanent") return "permanente";
  if (modo === "rounds" || modo === "turns") {
    const n = Number(ench.remaining) || 0;
    if (n > 0) {
      const [um, varios] = modo === "turns" ? ["turno", "turnos"] : ["rodada", "rodadas"];
      return `${n} ${n === 1 ? um : varios}`;
    }
    // Sem contagem: o que vem de um item ligado dura enquanto ele estiver
    // ligado; o resto, para sempre.
    return String(ench.id || "").startsWith("item-") ? "enquanto o item que encanta estiver ligado" : "permanente";
  }
  return "";
}

/** "2/3 usos · gasta ao acertar" — vazio quando não há limite de usos. */
export function usosDoEncantamento(ench) {
  const max = Number(ench?.usesMax) || 0;
  if (max <= 0) return "";
  const resta = Math.max(0, Number(ench.uses) || 0);
  const quando = ench.spendOn === "hit" ? "gasta ao acertar" : "gasta a cada uso";
  return `${resta}/${max} ${max === 1 ? "uso" : "usos"} · ${quando}`;
}

/* ======================================================================== */
/*  O ✨ DA ABA EFEITOS                                                      */
/* ======================================================================== */

/**
 * Encanta `alvo` com o efeito aplicado de posição `idx` da ficha de
 * `actor`. O efeito fica na ficha, segurando o encantamento (mesmo id), e o
 * encantamento herda o prazo dele — inclusive o instante de acabar, para o
 * relógio não reiniciar na troca de item. Trocar de item também não
 * recarrega os usos já gastos.
 *
 * @returns {Promise<boolean>}
 */
export async function encantarItemComEfeitoAplicado(actor, idx, alvo) {
  const efeitos = foundry.utils.deepClone(actor?.system?.appliedEffects || []);
  const ae = efeitos[idx];
  if (!ae || !alvo) return false;

  // De onde estava (outro item, ou este mesmo): os usos que sobravam.
  let usosQueSobravam = null;
  if (ae.enchantItemId) {
    const antes = actor.items.get(ae.enchantItemId);
    const encAntes = (antes?.system?.enchantments || []).find((e) => e?.id === ae.fxId);
    if (encAntes && (Number(encAntes.usesMax) || 0) > 0) usosQueSobravam = Number(encAntes.uses) || 0;
    // Troca de item: tira o encantamento do anterior. (No mesmo item,
    // applyEnchantment troca o registro pelo id.)
    if (antes && antes.id !== alvo.id) await removeEnchantment(antes, ae.fxId);
  }
  const ok = await applyEnchantment(alvo, {
    id: ae.fxId,
    label: ae.label || "Encantamento",
    effects: ae.effects,
    rounds: String(ae.duration?.rounds ?? "0"),
    durMode: ae.duration?.mode || "rounds",
    until: ae.duration?.until ?? null,
    source: actor.name,
    uses: resolveEffectValue(ae.enchantUses, actor),
    usesLeft: usosQueSobravam,
    spendOn: ae.enchantSpendOn,
    extraDamage: ae.enchantDamage,
  });
  if (!ok) return false;
  efeitos[idx].enchantItemId = alvo.id;
  await actor.update({ "system.appliedEffects": efeitos });
  return true;
}

/* ======================================================================== */
/*  DANO DE OUTROS TIPOS                                                    */
/* ======================================================================== */

/** A ação causa dano por conta própria (principal ou parcela extra)? */
export function acaoCausaDano(action) {
  if (String(action?.damage || "").trim()) return true;
  return (action?.extraDamage || []).some((x) => String(x?.formula || "").trim());
}

/**
 * As PARCELAS DE DANO que os encantamentos do item somam a esta ação:
 * "+1d6 de fogo" numa espada de corte. Valem nas ações escolhidas ao
 * encantar (nenhuma escolhida, todas) e só nas que JÁ causam dano — senão
 * encantar um cajado com fogo faria o "Curar" dele queimar o aliado.
 *
 * Cada parcela sai com `enchantLabel`, para o cartão dizer de onde veio. O
 * motor rola e aplica como o dano extra da própria ação: imunidade, RD e
 * vulnerabilidade contam pelo tipo de cada parcela.
 *
 * @param {object} action
 * @param {Item} [item]
 * @returns {Array<{formula:string,type:string,resource:string,scaling:boolean,enchantLabel:string}>}
 */
export function danoExtraDoEncantamento(action, item = null) {
  if (!item || !acaoCausaDano(action)) return [];
  const chave = normalizeKey(action?.label || "");
  const out = [];
  for (const ench of activeEnchantmentsOf(item)) {
    const lista = (ench?.extraDamage || []).filter((x) => String(x?.formula || "").trim());
    if (!lista.length) continue;
    const quais = (ench.actions || []).filter(Boolean);
    if (quais.length && !quais.includes(chave)) continue;
    for (const x of lista) {
      out.push({
        formula: String(x.formula).trim(),
        type: x.type || "",
        resource: x.resource || "hp",
        scaling: !!x.scaling,
        enchantLabel: ench.label || "Encantamento",
      });
    }
  }
  return out;
}

/** "+1d6 Fogo, +2 Frio" — o dano extra de um encantamento, para a linha do item. */
export function danoDoEncantamentoTexto(ench) {
  const cfg = CONFIG.LIGEIA || {};
  const rotulo = (t) => {
    if (!t) return "";
    if (t === (cfg.finalDamageType || "final")) return cfg.finalDamageLabel || "Final";
    return cfg.damageTypes?.[t] || t;
  };
  const recurso = { mp: "de PM", heroic: "de PH" };
  return (ench?.extraDamage || [])
    .filter((x) => String(x?.formula || "").trim())
    .map((x) => {
      const quanto = String(x.formula).trim();
      const sinal = /^[+-]/.test(quanto) ? "" : "+";
      const tipo = (x.resource || "hp") === "hp" ? rotulo(x.type) : recurso[x.resource];
      return `${sinal}${quanto}${tipo ? ` ${tipo}` : ""}`;
    })
    .join(", ");
}
