/**
 * Emanação: áreas/auras PERSISTENTES que ficam no canvas por uma duração e
 * disparam a rolagem/efeito de uma ação para todo token que INICIAR o turno
 * dentro delas.
 *
 * - Uma "área" é fixa num ponto; uma "aura" segue o token de origem.
 * - Os metadados ficam na flag `ligeia-rpg.emanation` do MeasuredTemplate.
 * - O disparo acontece no início do turno de cada combatente (hook de
 *   atualização do combate). A duração é controlada por rodadas (ou até o
 *   fim da cena) e os templates expirados são removidos.
 *
 * Tudo é processado apenas pelo GM (um único cliente), para evitar execuções
 * duplicadas em mesa com vários jogadores.
 */

import { rollItemAction, passesAreaFilter } from "./dice.mjs";
import { areaFilterOverrideFor, actionIsAvailable, emanationEffectsOf, normalizeKey, durationExpired } from "./effects.mjs";

const FLAG_SCOPE = "ligeia-rpg";
const FLAG_KEY = "emanation";

/** Lê a flag de emanação de um template (ou null). */
export function emanationOf(template) {
  return template?.flags?.[FLAG_SCOPE]?.[FLAG_KEY] || null;
}

/** Todos os templates de emanação da cena ativa. */
export function emanationTemplates(scene) {
  const sc = scene || canvas?.scene;
  if (!sc) return [];
  // V14 removeu os Measured Templates: scene.templates pode não existir.
  const templates = sc.templates;
  if (!templates?.filter) return [];
  return templates.filter((t) => !!emanationOf(t));
}

/**
 * Templates que ACOMPANHAM um token: qualquer aura ancorada a ele pela flag
 * "follow" (auras simples e emanações novas) e — por compatibilidade com
 * áreas já colocadas antes desta versão — emanações de aura cujo
 * sourceTokenId aponte para o token.
 * @returns {Array} documentos de MeasuredTemplate
 */
function templatesFollowing(scene, tokenId) {
  const sc = scene || canvas?.scene;
  const templates = sc?.templates;
  if (!templates?.filter || !tokenId) return [];
  return templates.filter((t) => {
    const lig = t.getFlag?.("ligeia-rpg") ?? t.flags?.["ligeia-rpg"];
    if (lig?.follow === tokenId) return true;
    const ema = lig?.emanation;
    return !!ema?.isAura && ema.sourceTokenId === tokenId;
  });
}

/**
 * Quem cuida das auras de um documento (mover/remover): o GM responsável,
 * evitando duplicar a operação. Sem nenhum GM conectado, o próprio dono.
 */
function shouldHandleFor(doc) {
  const activeGMs = game.users.filter((u) => u.isGM && u.active);
  if (activeGMs.length) return isResponsibleClient();
  return !!doc?.isOwner;
}
const shouldMoveAuras = shouldHandleFor;

/** Remove templates de uma cena, ignorando erros de permissão. */
async function deleteTemplates(scene, ids) {
  if (!scene || !ids?.length) return;
  try { await scene.deleteEmbeddedDocuments("MeasuredTemplate", ids); }
  catch (e) { console.warn("Ligeia | falha ao remover área de aura:", e); }
}

/** Converte raio (unidades do grid) para pixels. */
function radiusToPx(radiusUnits) {
  const grid = canvas.grid;
  return (radiusUnits / grid.distance) * grid.size;
}

/** Um ponto (px) está dentro do círculo do template? */
function isPointInTemplate(px, py, template) {
  const r = radiusToPx(template.distance || 0);
  return Math.hypot(px - template.x, py - template.y) <= r + 0.5;
}

/**
 * Resolve a ação associada a uma emanação a partir das flags.
 * @returns {{actor, item, action}|null}
 */
async function resolveEmanationAction(ema) {
  let item = null;
  let action = null;
  let actor = null;
  try {
    if (ema.itemUuid) item = await fromUuid(ema.itemUuid);
    if (ema.actorUuid) actor = await fromUuid(ema.actorUuid);
  } catch (e) {
    item = null;
  }
  if (item) {
    const list = item.system?.actions || [];
    // Tenta pelo índice; se não bater, procura pelo label.
    action = list[ema.actionIndex] || list.find((a) => a.label === ema.actionLabel) || null;
    if (!actor) actor = item.parent || null;
  }
  if (!actor || !action) return null;
  // O nível do item pode ter mudado depois da emanação ser criada: se a ação
  // não está mais disponível, a emanação deixa de reagir.
  if (item && !actionIsAvailable(item, action)) return null;
  return { actor, item, action };
}

/**
 * A área tem algo a FAZER com quem começa o turno dentro dela?
 *
 * Uma área só de luz não tem: a luz foi acesa quando ela nasceu e fica no
 * chão iluminando, não é algo que aconteça a quem passa por cima. Sem esta
 * conta, quem começasse o turno em cima da tocha disparava a ação e recebia
 * um cartão vazio no chat.
 *
 * @param {object} a  a ação já preparada para o disparo do turno
 */
export function emanationHasTurnContent(a) {
  if (!a) return false;
  if ((a.appliesEffects || []).length) return true;
  if (String(a.damage || "").trim()) return true;
  if (String(a.heal || "").trim()) return true;
  if ((a.extraDamage || []).some((d) => String(d?.formula || "").trim())) return true;
  if (a.drain?.enabled) return true;
  // Invocar, transformar e dissipar são TIPOS de efeito, não campos da ação:
  // já entraram na conta de appliesEffects lá em cima.
  if (a.movement?.enabled) return true;
  return false;
}

/**
 * Dispara a rolagem/efeito de uma emanação contra UM ator-alvo (o que iniciou
 * o turno dentro da área). Reaproveita rollItemAction com override de alvo.
 */
async function triggerEmanationOn(ema, targetActor) {
  const resolved = await resolveEmanationAction(ema);
  if (!resolved) return;
  const { actor, item, action } = resolved;

  // Respeita o filtro de alvos da área (todos/aliados/inimigos): quem não
  // passa no filtro simplesmente não é afetado pela emanação. Um efeito
  // ativo do tipo "areaFilter" no conjurador sobrepõe o filtro da ação.
  if (!passesAreaFilter(actor, targetActor, areaFilterOverrideFor(actor) || action.areaFilter)) return;

  // Não reaplica os custos/macro da fonte a cada turno: clona a ação sem
  // custos e sem macro (a emanação é o efeito recorrente, não um novo conjuro).
  const turnAction = foundry.utils.deepClone(action);
  turnAction.costMp = 0; turnAction.costHp = 0; turnAction.costHeroic = 0;
  // Nem ação da rodada: o gatilho da área não é uma ação de ninguém. A
  // ação foi gasta ao erguer a área (e é gasta de novo só para sustentá-la).
  turnAction.actionCost = "none";
  turnAction.variableCost = { ...(turnAction.variableCost || {}), enabled: false };
  turnAction.macroUuid = ""; turnAction.macroEnabled = false;
  // LUZ DE ÁREA: acesa uma vez, quando a área nasceu. Não tem o que fazer a
  // quem está dentro, e sem tirá-la daqui a área só de luz disparava todo
  // turno para cuspir um cartão sem nada.
  turnAction.appliesEffects = (turnAction.appliesEffects || []).filter(
    (fx) => !(fx?.fxType === "light" && fx?.fxLightArea),
  );
  if (!emanationHasTurnContent(turnAction)) return;
  // A área já existe; ao disparar por turno NÃO recriamos template.
  turnAction.targetMode = "target";
  turnAction.persistArea = false;
  // Disparo automático: nunca abrir a caixa de rolagem (nem a do atacante,
  // nem a de defesa dos afetados).
  turnAction.skipRollDialog = true;
  turnAction.autoTrigger = true;
  // Movimentos INTERATIVOS (teleporte/telecinese) pediriam um clique a cada
  // turno — desligamos. Os direcionais (empurrar/puxar/lateral) continuam,
  // permitindo auras que arrastam quem está dentro.
  if (turnAction.movement?.enabled && ["teleport", "place"].includes(turnAction.movement.kind)) {
    turnAction.movement = { ...turnAction.movement, enabled: false };
  }

  // A rolagem de ataque: se a emanação marcar "refazer", rola de novo a cada
  // disparo (frozen = null). Senão, usa o total congelado na criação como CD.
  const frozen = ema.rerollAttack
    ? null
    : ((ema.attackTotal != null) ? Number(ema.attackTotal) : null);

  await rollItemAction({
    actor,
    item,
    action: turnAction,
    overrideTargets: [targetActor],
    hidden: actor.system?.rollHidden ?? false,
    frozenAttackTotal: frozen,
  });
}

/**
 * No início do turno de um combatente, verifica todas as emanações da cena e
 * dispara as que o contêm.
 */
async function handleTurnStart(combatant) {
  if (!combatant) return;
  const token = combatant.token?.object || canvas.tokens?.get(combatant.tokenId);
  const tokenDoc = combatant.token;
  const targetActor = combatant.actor;
  if (!targetActor || !tokenDoc) return;

  const cx = (tokenDoc.x ?? 0) + ((tokenDoc.width ?? 1) * canvas.grid.size) / 2;
  const cy = (tokenDoc.y ?? 0) + ((tokenDoc.height ?? 1) * canvas.grid.size) / 2;

  for (const template of emanationTemplates(combatant.parent?.scene)) {
    const ema = emanationOf(template);
    if (!ema) continue;
    // Só dispara no início do turno se o gatilho incluir "turn".
    const trig = ema.trigger || "both";
    if (trig !== "turn" && trig !== "both") continue;
    // A fonte só é afetada se a ação marcar persistAffectsSelf.
    if (!ema.affectsSelf && ema.actorUuid === targetActor.uuid) continue;
    if (!isPointInTemplate(cx, cy, template)) continue;
    await triggerEmanationOn(ema, targetActor);
  }
}

/**
 * Decrementa a duração das emanações ao virar a rodada e remove as expiradas.
 * Emanações com rounds=0 duram até o fim da cena (não expiram por rodada).
 */
async function handleRoundAdvance(combat) {
  const scene = combat?.scene || canvas?.scene;
  if (!scene) return;
  const toDelete = [];
  const updates = [];
  for (const template of emanationTemplates(scene)) {
    const ema = emanationOf(template);
    // Só conta por rodada a área que dura RODADAS: as de tempo vencem no
    // relógio do mundo, e cena/permanente não vencem por contagem.
    if ((ema?.durMode || "rounds") !== "rounds") continue;
    if (!ema || !ema.rounds) continue; // 0 = até fim da cena
    const remaining = (ema.remaining ?? ema.rounds) - 1;
    if (remaining <= 0) {
      toDelete.push(template.id);
    } else {
      updates.push({ _id: template.id, [`flags.${FLAG_SCOPE}.${FLAG_KEY}.remaining`]: remaining });
    }
  }
  if (updates.length) await scene.updateEmbeddedDocuments("MeasuredTemplate", updates);
  if (toDelete.length) {
    await scene.deleteEmbeddedDocuments("MeasuredTemplate", toDelete);
    ui.notifications?.info(`${toDelete.length} emanação(ões) expiraram.`);
  }
}

/**
 * Move as auras (emanações que seguem o token) quando o token de origem se
 * move. Áreas fixas não se movem.
 *
 * IMPORTANTE: a posição é lida do parâmetro `dest` (vinda do objeto `changed`
 * do hook), porque nesta build, ao disparar `updateToken`, `tokenDoc.x/y`
 * ainda podem refletir a posição de PARTIDA — o que fazia a aura seguir o
 * ponto de onde o token saiu, em vez de onde parou.
 */
async function handleTokenMove(tokenDoc, dest) {
  const scene = tokenDoc.parent;
  if (!scene) return;
  const gridSize = scene.grid?.size || canvas.grid?.size || 100;
  const x = dest?.x ?? tokenDoc.x ?? 0;
  const y = dest?.y ?? tokenDoc.y ?? 0;
  const cx = x + ((tokenDoc.width ?? 1) * gridSize) / 2;
  const cy = y + ((tokenDoc.height ?? 1) * gridSize) / 2;

  const following = templatesFollowing(scene, tokenDoc.id);
  if (!following.length) return;

  // A área é REFEITA (some e reaparece no destino) em vez de movida.
  // Motivo: no V14 os Measured Templates são um shim sobre Template Regions
  // e atualizar x/y do documento NÃO reposiciona a área desenhada — a aura
  // ficava para trás. Recriar funciona no V13 e no V14; o custo é um piscar
  // no momento em que o token para.
  const ids = [];
  const creations = [];
  for (const t of following) {
    // Flags lidas do documento vivo: no V14 o template vem de uma Region e o
    // toObject() pode não trazê-las de volta, então reanexamos explicitamente.
    const lig = t.getFlag?.("ligeia-rpg") ?? t.flags?.["ligeia-rpg"] ?? null;
    let data;
    try { data = t.toObject ? t.toObject() : foundry.utils.deepClone(t); }
    catch (e) { data = null; }
    // Reconstrução mínima caso o toObject não sirva como dado de criação.
    if (!data || typeof data !== "object") data = {};
    data.t = data.t || "circle";
    data.distance = data.distance ?? t.distance ?? lig?.emanation?.radius ?? 0;
    data.direction = data.direction ?? 0;
    data.user = data.user || t.user || game.user.id;
    if (data.fillColor === undefined && t.fillColor !== undefined) data.fillColor = t.fillColor;
    // Sem _id (é uma criação nova) e no centro do token no destino.
    delete data._id;
    delete data.id;
    data.x = cx;
    data.y = cy;
    // Preserva TODAS as flags (dados da emanação: ataque congelado, rodadas
    // restantes, item de origem, âncora do token...).
    if (lig) data.flags = { ...(data.flags || {}), "ligeia-rpg": foundry.utils.deepClone(lig) };
    creations.push(data);
    ids.push(t.id);
  }

  try {
    await scene.deleteEmbeddedDocuments("MeasuredTemplate", ids);
    await scene.createEmbeddedDocuments("MeasuredTemplate", creations);
  } catch (e) {
    console.warn("Ligeia | falha ao reposicionar a área da aura:", e);
  }
}

/**
 * Dispara as emanações em que o token ENTROU com este movimento (centro antes
 * estava FORA e agora está DENTRO). Usa o gatilho "enter"/"both".
 * @param {TokenDocument} tokenDoc
 * @param {{x:number,y:number}} oldCenter  centro antes do movimento
 * @param {{x:number,y:number}} newCenter  centro após o movimento
 */
async function handleTokenEnter(tokenDoc, oldCenter, newCenter) {
  const scene = tokenDoc.parent;
  if (!scene || !oldCenter || !newCenter) return;
  const targetActor = tokenDoc.actor;
  if (!targetActor) return;

  for (const template of emanationTemplates(scene)) {
    const ema = emanationOf(template);
    if (!ema) continue;
    const trig = ema.trigger || "both";
    if (trig !== "enter" && trig !== "both") continue;
    // A fonte só é afetada se marcar persistAffectsSelf.
    if (!ema.affectsSelf && ema.actorUuid === targetActor.uuid) continue;
    const wasInside = isPointInTemplate(oldCenter.x, oldCenter.y, template);
    const nowInside = isPointInTemplate(newCenter.x, newCenter.y, template);
    // Só dispara na TRANSIÇÃO de fora → dentro (não a cada passo dentro).
    if (!wasInside && nowInside) {
      await triggerEmanationOn(ema, targetActor);
    }
  }
}

/** Centro (px) de um token a partir de uma posição (x,y) de canto. */
function centerFromPos(tokenDoc, x, y, gridSize) {
  const gs = gridSize || tokenDoc.parent?.grid?.size || canvas.grid?.size || 100;
  return {
    x: (x ?? 0) + ((tokenDoc.width ?? 1) * gs) / 2,
    y: (y ?? 0) + ((tokenDoc.height ?? 1) * gs) / 2,
  };
}

/* ------------------------------------------------------------------ */
/*  Registro dos hooks                                                 */
/* ------------------------------------------------------------------ */

/** Detecta se ESTE cliente deve processar (apenas um GM ativo). */
function isResponsibleClient() {
  // O GM com menor id entre os ativos processa (evita duplicação).
  const activeGMs = game.users.filter((u) => u.isGM && u.active);
  if (!activeGMs.length) return game.user.isGM; // fallback
  const responsible = activeGMs.sort((a, b) => a.id.localeCompare(b.id))[0];
  return responsible?.id === game.user.id;
}

/* ======================================================================== */
/*  Emanações criadas por EFEITOS                                           */
/* ======================================================================== */

/**
 * Acha, na ficha, a ação que uma emanação de efeito deve disparar.
 * O efeito guarda o NOME; aqui ele vira o item e o índice que a emanação
 * precisa. Aceita "Item — Ação" ou só o nome da ação.
 * @returns {{item, index:number, label:string}|null}
 */
export function findActionByName(actor, nome) {
  const procurado = normalizeKey(nome);
  if (!procurado) return null;
  // "Bola de Fogo — Explosão": o lado esquerdo estreita a busca ao item.
  const partes = String(nome).split(/\s+[—-]\s+/);
  const itemAlvo = partes.length > 1 ? normalizeKey(partes[0]) : "";
  const acaoAlvo = partes.length > 1 ? normalizeKey(partes.slice(1).join(" - ")) : procurado;

  for (const item of actor?.items || []) {
    if (itemAlvo && normalizeKey(item.name) !== itemAlvo) continue;
    const lista = item.system?.actions || [];
    for (let i = 0; i < lista.length; i++) {
      if (normalizeKey(lista[i]?.label) !== acaoAlvo) continue;
      if (!actionIsAvailable(item, lista[i])) continue;
      return { item, index: i, label: lista[i].label || "" };
    }
  }
  return null;
}

/**
 * Põe as auras de EFEITO deste personagem no estado que a ficha pede.
 *
 * Um efeito do tipo "emanação" projeta uma aura em volta de quem o carrega
 * enquanto estiver ativo. Esta função é idempotente: cria o que falta,
 * atualiza o raio do que mudou e apaga o que o efeito não pede mais. É por
 * isso que ela pode ser chamada em qualquer mudança de ficha sem medo.
 */
export async function resyncEffectAuras(actor) {
  const scene = globalThis.canvas?.scene;
  if (!scene || !actor) return;
  const token = actor.getActiveTokens?.(true)?.[0] || actor.getActiveTokens?.()?.[0];

  // O que a ficha pede agora, por chave.
  const pedidas = new Map(emanationEffectsOf(actor).map((e) => [e.key, e]));
  // O que já existe no mapa vindo de efeitos DESTE personagem.
  const existentes = new Map();
  for (const template of emanationTemplates(scene)) {
    const ema = emanationOf(template);
    if (!ema?.fromEffect || ema.actorUuid !== actor.uuid) continue;
    existentes.set(ema.fromEffect, template);
  }

  // Sem token na cena não há onde centrar a aura: recolhe o que havia.
  const paraApagar = [];
  if (!token) {
    for (const t of existentes.values()) paraApagar.push(t.id);
    if (paraApagar.length) await deleteTemplates(scene, paraApagar);
    return;
  }

  for (const [key, template] of existentes) {
    if (!pedidas.has(key)) paraApagar.push(template.id);
  }

  const paraCriar = [];
  const paraAtualizar = [];
  for (const [key, pedida] of pedidas) {
    const antiga = existentes.get(key);
    const alvo = pedida.actionName ? findActionByName(actor, pedida.actionName) : null;
    const flags = {
      actorUuid: actor.uuid,
      itemUuid: alvo?.item?.uuid || null,
      actionLabel: alvo?.label || pedida.label,
      actionIndex: alvo ? alvo.index : -1,
      isAura: true,
      sourceTokenId: token.id,
      affectsSelf: false,
      rerollAttack: true,
      trigger: "both",
      radius: pedida.radius,
      attackTotal: null,
      // A duração é a do efeito: enquanto ele estiver ativo, a aura está.
      rounds: 0,
      createdRound: globalThis.game?.combat?.round ?? null,
      remaining: 0,
      // Marca de nascença: esta aura veio de um efeito, e é por esta chave
      // que ela é reconhecida nas próximas conferências.
      fromEffect: key,
      // Aura de efeito não se sustenta por ação: quem paga é o efeito.
      sustain: "",
    };
    if (!antiga) {
      paraCriar.push({ pedida, flags });
    } else if (Number(antiga.distance) !== Number(pedida.radius)) {
      paraAtualizar.push({
        _id: antiga.id,
        distance: pedida.radius,
        [`flags.${FLAG_SCOPE}.${FLAG_KEY}.radius`]: pedida.radius,
      });
    }
  }

  if (paraApagar.length) await deleteTemplates(scene, paraApagar);
  if (paraAtualizar.length) {
    try { await scene.updateEmbeddedDocuments("MeasuredTemplate", paraAtualizar); }
    catch (e) { console.warn("Ligeia | falha ao ajustar a aura de efeito:", e); }
  }
  for (const { pedida, flags } of paraCriar) {
    try {
      const { placeAuraTemplate } = await import("./template.mjs");
      await placeAuraTemplate(actor, pedida.radius, flags);
    } catch (e) {
      console.warn("Ligeia | falha ao criar a aura de efeito:", e);
    }
  }
}

/**
 * Tira do mapa as áreas cuja duração de TEMPO venceu (hora, dia, semana,
 * mês, ano). Chamada quando o relógio do mundo avança.
 * @returns {Promise<number>} quantas saíram
 */
export async function expirarEmanacoesPorTempo(agora = null, scene = null) {
  const sc = scene || globalThis.canvas?.scene;
  if (!sc) return 0;
  const vencidas = [];
  for (const template of emanationTemplates(sc)) {
    const ema = emanationOf(template);
    if (durationExpired({ until: ema?.until }, agora)) vencidas.push(template.id);
  }
  if (!vencidas.length) return 0;
  await deleteTemplates(sc, vencidas);
  return vencidas.length;
}

export function registerEmanationHooks() {
  // O relógio do mundo avançou: as áreas de hora/dia/semana/mês/ano podem
  // ter vencido.
  Hooks.on("updateWorldTime", async (worldTime) => {
    if (!isResponsibleClient()) return;
    const n = await expirarEmanacoesPorTempo(worldTime);
    if (n) ui.notifications?.info(`${n} emanação(ões) acabaram com o tempo.`);
  });

  // Início de turno: o Foundry dispara updateCombat com mudança de turn/round.
  Hooks.on("updateCombat", async (combat, changed, options, userId) => {
    if (!isResponsibleClient()) return;
    // Avanço de rodada (para expiração de duração).
    if (Object.prototype.hasOwnProperty.call(changed, "round")) {
      await handleRoundAdvance(combat);
    }
    // Mudança de turno (ou de rodada, que também muda o combatente ativo):
    const turnChanged =
      Object.prototype.hasOwnProperty.call(changed, "turn") ||
      Object.prototype.hasOwnProperty.call(changed, "round");
    if (turnChanged) {
      const current = combat.combatant;
      await handleTurnStart(current);
    }
  });

  // Captura o centro ANTIGO do token antes do movimento (para detectar
  // entrada na área). O objeto `options` é o mesmo no pre e no update.
  Hooks.on("preUpdateToken", (tokenDoc, changed, options, userId) => {
    if (!("x" in changed) && !("y" in changed)) return;
    options.ligeiaOldCenter = centerFromPos(tokenDoc, tokenDoc.x, tokenDoc.y);
  });

  // No movimento do token: (1) move as auras que pertencem a ele e (2)
  // dispara emanações em que ele ENTROU. Lê o destino de `changed` (e não de
  // tokenDoc.x/y, que pode estar na posição de partida no momento do hook).
  Hooks.on("updateToken", async (tokenDoc, changed, options, userId) => {
    if (!("x" in changed) && !("y" in changed)) return;
    // O acompanhamento da aura e os disparos de emanação têm responsáveis
    // diferentes: a aura pode ser movida pelo dono do token quando não há GM.
    const moveAuras = shouldMoveAuras(tokenDoc);
    const runTriggers = isResponsibleClient();
    if (!moveAuras && !runTriggers) return;

    const gs = tokenDoc.parent?.grid?.size || canvas.grid?.size || 100;
    const newX = changed.x ?? tokenDoc.x;
    const newY = changed.y ?? tokenDoc.y;
    const dest = { x: newX, y: newY };
    const newCenter = centerFromPos(tokenDoc, newX, newY, gs);
    const oldCenter = options.ligeiaOldCenter || centerFromPos(tokenDoc, tokenDoc.x, tokenDoc.y, gs);

    // (1) Mover as auras ancoradas a este token (espera a animação terminar,
    // para a área chegar junto com o token e não saltar na frente dele).
    const followsThis = moveAuras && templatesFollowing(tokenDoc.parent, tokenDoc.id).length > 0;
    if (followsThis) {
      try {
        const obj = tokenDoc.object;
        if (obj && options?.animate !== false && typeof CanvasAnimation !== "undefined") {
          const name = obj.animationName || `Token.${tokenDoc.id}.animate`;
          const anim = CanvasAnimation.getAnimation?.(name);
          if (anim?.promise) await anim.promise;
        }
      } catch (e) { /* sem animação disponível; segue */ }
      await handleTokenMove(tokenDoc, dest);
    }

    // (2) Detectar ENTRADA em qualquer emanação (gatilho enter/both).
    if (runTriggers) await handleTokenEnter(tokenDoc, oldCenter, newCenter);
  });

  // A aura acaba quando o EFEITO acaba: ao DESLIGAR o item que a criou, as
  // emanações dele saem do mapa. (Ligar de novo recria a área ao executar a
  // ação.) Vale para qualquer cena carregada.
  Hooks.on("updateItem", async (item, changes) => {
    const becameOff = foundry.utils.getProperty(changes, "system.active") === false;
    if (!becameOff) return;
    if (!shouldHandleFor(item)) return;
    const scene = canvas?.scene;
    if (!scene) return;
    const ids = emanationTemplates(scene)
      .filter((t) => emanationOf(t)?.itemUuid && emanationOf(t).itemUuid === item.uuid)
      .map((t) => t.id);
    if (ids.length) {
      await deleteTemplates(scene, ids);
      ui.notifications?.info(`${item.name} desligada — a área da aura foi removida.`);
    }
  });

  // Token removido da cena (morreu/saiu): as auras ancoradas a ele somem.
  Hooks.on("deleteToken", async (tokenDoc) => {
    if (!shouldHandleFor(tokenDoc)) return;
    const scene = tokenDoc.parent;
    const ids = templatesFollowing(scene, tokenDoc.id).map((t) => t.id);
    if (ids.length) await deleteTemplates(scene, ids);
  });

  // Limpeza: ao encerrar o combate, remove as emanações de duração por rodada.
  Hooks.on("deleteCombat", async (combat) => {
    if (!isResponsibleClient()) return;
    const scene = combat?.scene || canvas?.scene;
    if (!scene) return;
    const ids = emanationTemplates(scene)
      .filter((t) => (emanationOf(t)?.rounds || 0) > 0)
      .map((t) => t.id);
    if (ids.length) await scene.deleteEmbeddedDocuments("MeasuredTemplate", ids);
  });
}
