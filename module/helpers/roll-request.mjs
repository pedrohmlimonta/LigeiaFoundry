/**
 * Caixa de rolagem REMOTA.
 *
 * Quando um ataque exige a rolagem de defesa do alvo, quem decide os ajustes
 * (bônus, dados de melhoria) é quem CONTROLA o alvo — não o atacante. Este
 * módulo pede, via socket, que o dono do ator abra a caixa de rolagem e
 * devolve a configuração escolhida.
 *
 * Regras de quem responde:
 *   1. Um jogador ATIVO com permissão de dono sobre o ator (preferindo aquele
 *      que tem o ator como personagem designado);
 *   2. Não havendo (caso típico de NPC), o Mestre ativo responsável.
 * Se o responsável for o próprio usuário atual, a caixa abre localmente, sem
 * passar pelo socket.
 */
import { promptRollConfig } from "../apps/roll-dialog.mjs";

const SOCKET = "system.ligeia-rpg";

/** Pedidos aguardando resposta: requestId → resolve. */
const pending = new Map();

/** Mestre ativo responsável (o mesmo critério do movimento: menor id). */
function responsibleGM() {
  const gms = game.users.filter((u) => u.isGM && u.active);
  if (!gms.length) return null;
  return gms.sort((a, b) => a.id.localeCompare(b.id))[0];
}

/**
 * Usuário que deve responder pela ficha (abrir a caixa de rolagem).
 * @returns {User|null}
 */
export function responderUserFor(actor) {
  if (!actor) return null;
  const owners = game.users.filter(
    (u) => u.active && !u.isGM && actor.testUserPermission?.(u, "OWNER"),
  );
  if (owners.length) {
    const primary = owners.find((u) => u.character?.id === actor.id);
    return primary || owners[0];
  }
  return responsibleGM();
}

/**
 * Pede a configuração de rolagem para o dono do ator.
 * @param {Actor} actor  dono da rolagem (quem vai rolar)
 * @param {object} opts  opções do promptRollConfig
 * @param {number} timeoutMs  tempo máximo de espera (padrão 60s)
 * @returns {Promise<object|null>} config escolhida, ou null (sem resposta,
 *          cancelado ou sem ninguém para responder) — o chamador então rola
 *          com os valores padrão.
 */
export async function requestRollConfig(actor, opts = {}, timeoutMs = 60000) {
  const user = responderUserFor(actor);
  if (!user) return null;

  // Sou eu mesmo quem controla: abre localmente (socket não entrega a si).
  if (user.id === game.user.id) return await promptRollConfig(opts);

  const requestId = foundry.utils.randomID();
  ui.notifications?.info(`Aguardando a rolagem de ${actor.name} (${user.name})...`);

  return new Promise((resolve) => {
    const finish = (cfg) => {
      clearTimeout(timer);
      pending.delete(requestId);
      resolve(cfg);
    };
    const timer = setTimeout(() => {
      ui.notifications?.warn(`${user.name} não respondeu a tempo — rolando com os valores padrão.`);
      finish(null);
    }, timeoutMs);
    pending.set(requestId, finish);
    game.socket?.emit(SOCKET, {
      type: "rollConfigRequest",
      requestId,
      userId: user.id,
      fromUserId: game.user.id,
      opts,
    });
  });
}


/**
 * Pergunta ao dono do alvo se ele quer usar uma REAÇÃO DE DEFESA contra o
 * ataque que está chegando.
 *
 * @param {Actor} actor       quem está sendo atacado
 * @param {object} opts       {atacante, ataque, reacoes:[{itemId,index,label,
 *                            itemName,rollAttr,triggers}]}
 * @returns {Promise<{itemId:string,index:number}|null>} a escolha, ou null
 *          para "defender normalmente" (inclusive se ninguém responder).
 */
export async function requestDefenseReaction(actor, opts = {}, timeoutMs = 60000) {
  return pedirAoDono(actor, "defenseReactionRequest", opts, timeoutMs, null);
}

/**
 * Manda o dono do alvo EXECUTAR a reação escolhida.
 *
 * A reação roda na máquina dele: é a ficha dele que gasta a reação, e o
 * cartão sai no nome dele. `frozenTotal` vai preenchido quando a rolagem de
 * defesa também é a rolagem da ação.
 *
 * @param {Actor} actor
 * @param {{itemId:string, index:number, frozenTotal:number|null}} opts
 * @returns {Promise<{ok:boolean, label?:string, paid?:boolean}|null>}
 */
export async function requestDefenseReactionRun(actor, opts = {}, timeoutMs = 60000) {
  return pedirAoDono(actor, "defenseReactionRun", opts, timeoutMs, null);
}

/**
 * O caminho comum dos pedidos: se eu mesmo controlo a ficha, resolvo aqui;
 * se não, mando pelo socket e espero.
 */
async function pedirAoDono(actor, tipo, opts, timeoutMs, padrao) {
  const user = responderUserFor(actor);
  if (!user) return padrao;
  if (user.id === game.user.id) return await atender(tipo, { ...opts, actorUuid: actor.uuid });

  const requestId = foundry.utils.randomID();
  return new Promise((resolve) => {
    const finish = (r) => { clearTimeout(timer); pending.delete(requestId); resolve(r); };
    const timer = setTimeout(() => finish(padrao), timeoutMs);
    pending.set(requestId, finish);
    game.socket?.emit(SOCKET, {
      type: tipo, requestId, userId: user.id, fromUserId: game.user.id,
      opts: { ...opts, actorUuid: actor.uuid },
    });
  });
}

/** Atende um pedido do lado de quem controla a ficha. */
async function atender(tipo, opts) {
  const actor = await fromUuid(opts?.actorUuid).catch(() => null);
  if (!actor) return null;

  if (tipo === "defenseReactionRequest") {
    const { promptDefenseReaction } = await import("../apps/defense-dialog.mjs");
    return await promptDefenseReaction(actor, opts);
  }

  if (tipo === "defenseReactionRun") {
    const { findDefenseReaction, marcarReagindo, liberarReagindo, hasReactionLeft }
      = await import("./defense-reaction.mjs");
    const achado = findDefenseReaction(actor, opts);
    if (!achado) return { ok: false };
    // O GASTO É DA AÇÃO, e acontece uma vez só, lá dentro, no mesmo ponto em
    // que qualquer outra ação paga o seu custo. Aqui só se confere se há
    // reação a gastar — cobrar antes deixaria a reação paga mesmo quando a
    // ação não chega a acontecer, e cobraria duas vezes quando acontece.
    if (!hasReactionLeft(actor)) return { ok: false, paid: false };
    // DEFESA QUE FALHOU: a reação foi declarada e é gasta, mas a ação não
    // roda — nada de efeito. Sem este caminho, declarar a reação sairia de
    // graça toda vez que ela falhasse.
    if (opts?.spendOnly) {
      const { spendActions } = await import("./actions.mjs");
      const pago = await spendActions(actor, "reaction", {
        motivo: `Reação de defesa (falhou): ${achado.action.label || achado.item.name}`,
      });
      return { ok: false, spentOnly: true, paid: !!pago?.ok };
    }
    const { rollItemAction } = await import("./dice.mjs");
    const congelado = opts?.frozenTotal;
    // A trava impede a corrente: se esta reação contra-atacar alguém que
    // também tem reação, ela não volta para cá.
    marcarReagindo(actor.id);
    try {
      await rollItemAction({
        actor, item: achado.item, action: achado.action,
        frozenAttackTotal: congelado == null ? null : Number(congelado) || 0,
      });
    } finally {
      liberarReagindo(actor.id);
    }
    return { ok: true, label: achado.action.label || achado.item.name };
  }
  return null;
}

/** Registra o receptor de pedidos/respostas de caixa de rolagem. */
export function registerRollRequestSocket() {
  game.socket?.on(SOCKET, async (payload) => {
    // Pedido: sou eu quem deve abrir a caixa.
    if (payload?.type === "rollConfigRequest") {
      if (payload.userId !== game.user.id) return;
      let cfg = null;
      try { cfg = await promptRollConfig(payload.opts || {}); }
      catch (e) { cfg = null; }
      game.socket?.emit(SOCKET, {
        type: "rollConfigResponse",
        requestId: payload.requestId,
        userId: payload.fromUserId,
        cfg,
      });
      return;
    }
    // Resposta ao meu pedido.
    if (payload?.type === "rollConfigResponse") {
      if (payload.userId !== game.user.id) return;
      pending.get(payload.requestId)?.(payload.cfg || null);
      return;
    }
    // REAÇÃO DE DEFESA: escolher uma, e depois executá-la.
    if (payload?.type === "defenseReactionRequest" || payload?.type === "defenseReactionRun") {
      if (payload.userId !== game.user.id) return;
      let r = null;
      try { r = await atender(payload.type, payload.opts || {}); }
      catch (e) { console.warn("Ligeia RPG | reação de defesa:", e); r = null; }
      game.socket?.emit(SOCKET, {
        type: `${payload.type}Response`, requestId: payload.requestId,
        userId: payload.fromUserId, resposta: r,
      });
      return;
    }
    if (payload?.type === "defenseReactionRequestResponse" || payload?.type === "defenseReactionRunResponse") {
      if (payload.userId !== game.user.id) return;
      pending.get(payload.requestId)?.(payload.resposta ?? null);
    }
  });
}
