/**
 * REAÇÕES AO SER ATACADO
 * ===========================================================================
 * Algumas ações não são usadas pela própria vontade: elas esperam o ataque.
 * Quando o personagem vira alvo, o sistema pergunta a QUEM CONTROLA esse
 * personagem se quer gastar a reação com alguma delas. São duas espécies:
 *
 *   DEFESA ("defense") ..... toma o lugar da esquiva ou do bloqueio. Pode
 *                            trocar com que atributo a defesa é rolada, e
 *                            essa mesma rolagem pode disparar os efeitos.
 *                            É resolvida DEPOIS da rolagem, que ela precisa.
 *   ATIVÁVEL ("trigger") ... não encosta na rolagem de defesa. Acontece
 *                            ANTES dela, a tempo de o que fizer já valer na
 *                            defesa e no ataque — um escudo que some +1D, um
 *                            passo que sai do alcance, uma redução de dano.
 *
 * As duas custam uma reação, e só uma é usada por ataque.
 *
 * O QUE A REAÇÃO PODE MUDAR
 * ---------------------------------------------------------------------------
 *   1. O ATRIBUTO da defesa. Uma reação de teleporte pode defender com
 *      Conjuração em vez de Esquiva (campo `defenseRollAttr`). Em branco,
 *      a defesa é a que seria sem a reação.
 *   2. Se a mesma rolagem DISPARA a ação (`defenseRollTriggers`). Marcada, o
 *      total da defesa é também o total da ação: é ele que passa na CD dos
 *      alvos da reação e decide se os efeitos dela acontecem. Desmarcada, a
 *      reação faz a rolagem dela, à parte.
 *
 * A ROLAGEM DE DEFESA SEMPRE ACONTECE. Mesmo numa reação de teleporte, em que
 * o personagem se afasta do alcance, o ataque é resolvido contra um número —
 * a reação muda com o que ele é rolado e o que mais acontece, não se acontece.
 *
 * A ORDEM
 * ---------------------------------------------------------------------------
 * Os efeitos da reação são resolvidos ANTES de o ataque ser concluído. É o
 * que faz sentido e é o que o jogo pede: uma redução de dano precisa estar de
 * pé quando o dano for calculado, e um teleporte precisa ter tirado o
 * personagem dali antes de o acerto valer.
 *
 * QUEM EXECUTA
 * ---------------------------------------------------------------------------
 * A resolução do ataque roda no cliente de quem ATACA, mas a reação é do
 * defensor: a escolha e a execução vão por socket até o cliente dele
 * (helpers/roll-request.mjs), que devolve o que aconteceu. Assim a reação é
 * gasta da ficha certa e o cartão sai no nome de quem reagiu.
 */

import { itemIsOn, actionIsAvailable } from "./effects.mjs";
import { actionEconomyOn, actionPoolFor } from "./actions.mjs";

/**
 * Quem está NESTE INSTANTE resolvendo uma reação de defesa.
 *
 * Uma reação pode contra-atacar, e o contra-atacado pode ter reação também:
 * sem trava, dois personagens com reações ofensivas ficariam revidando um ao
 * outro sem fim. Enquanto um ator está aqui dentro, ele não é perguntado de
 * novo — defende normalmente e a corrente para.
 */
const reagindoAgora = new Set();

/** Marca o início da resolução de uma reação deste ator. */
export function marcarReagindo(actorId) {
  if (actorId) reagindoAgora.add(actorId);
}

/** Libera o ator ao fim da resolução. */
export function liberarReagindo(actorId) {
  if (actorId) reagindoAgora.delete(actorId);
}

/** Este ator já está no meio de uma reação de defesa? */
export function estaReagindo(actorId) {
  return !!actorId && reagindoAgora.has(actorId);
}

/** O custo de uma reação de defesa é sempre este. */
export const DEFENSE_COST = "reaction";

/**
 * A ação é uma reação de defesa — a que TOMA O LUGAR da defesa comum?
 * @param {object} action
 */
export function isDefenseAction(action) {
  return !!action?.isDefense;
}

/**
 * A ação é uma reação ativável — a que NÃO mexe na defesa, só acontece
 * antes dela?
 * @param {object} action
 */
export function isTriggerAction(action) {
  return !action?.isDefense && !!action?.isReaction;
}

/** Esta ação é oferecida quando o personagem vira alvo de um ataque? */
export function isAnyReaction(action) {
  return isDefenseAction(action) || isTriggerAction(action);
}

/**
 * A espécie da reação: "defense" muda a rolagem de defesa; "trigger" só
 * acontece antes dela.
 */
export function reactionKindOf(action) {
  return isDefenseAction(action) ? "defense" : "trigger";
}

/**
 * O personagem ainda tem reação para gastar?
 *
 * Com a economia de ações desligada não há o que contar: pode sempre.
 * @param {Actor} actor
 */
export function hasReactionLeft(actor) {
  if (!actionEconomyOn()) return true;
  try {
    const pool = actionPoolFor(actor);
    const r = pool?.[DEFENSE_COST];
    if (!r) return true;
    return (Number(r.available) || 0) > 0;
  } catch (e) {
    // Na dúvida, deixa perguntar: o gasto é conferido de novo na hora.
    return true;
  }
}

/**
 * As reações de defesa que este personagem pode usar AGORA.
 *
 * Conta só o que está de pé: item ligado, ação liberada pelo nível do item e
 * reação disponível na economia. A lista sai na ordem em que aparece na
 * ficha, que é a ordem que a pessoa conhece.
 *
 * @param {Actor} actor
 * @returns {Array<{itemId:string, itemName:string, index:number, action:object,
 *                  label:string, rollAttr:string, triggers:boolean}>}
 */
export function defenseReactionsOf(actor, { fromMagic = null } = {}) {
  const out = [];
  if (!actor) return out;
  // Já está resolvendo uma reação: não entra noutra por cima.
  if (estaReagindo(actor.id)) return out;
  if (!hasReactionLeft(actor)) return out;
  for (const item of actor.items || []) {
    if (!itemIsOn(item)) continue;
    const acoes = item.system?.actions || [];
    acoes.forEach((action, index) => {
      if (!isAnyReaction(action)) return;
      if (!actionIsAvailable(item, action)) return;
      // Serve contra o que está vindo? Um escudo arcano que só para magia
      // nem é oferecido contra uma flecha, e vice-versa. Sem saber a origem
      // (fromMagic nulo), todas valem.
      const contra = action.defenseVs || "any";
      if (fromMagic !== null && contra !== "any") {
        if (contra === "magic" && !fromMagic) return;
        if (contra === "mundane" && fromMagic) return;
      }
      const kind = reactionKindOf(action);
      out.push({
        itemId: item.id,
        itemName: item.name,
        index,
        action,
        kind,
        label: action.label || "Ação",
        // Só a de defesa troca o atributo e congela a rolagem: a ativável
        // não encosta na defesa.
        contra,
        rollAttr: kind === "defense" ? String(action.defenseRollAttr || "") : "",
        triggers: kind === "defense" && !!action.defenseRollTriggers,
      });
    });
  }
  return out;
}

/**
 * Localiza de novo uma reação escolhida, do lado de quem vai executá-la.
 * Volta a ler da ficha em vez de confiar no que veio pelo socket: entre a
 * pergunta e a resposta o item pode ter sido desligado ou apagado.
 *
 * @param {Actor} actor
 * @param {{itemId:string, index:number}} escolha
 * @returns {{item:Item, action:object}|null}
 */
export function findDefenseReaction(actor, escolha) {
  if (!actor || !escolha?.itemId) return null;
  const item = actor.items?.get?.(escolha.itemId);
  if (!item || !itemIsOn(item)) return null;
  const action = (item.system?.actions || [])[escolha.index];
  if (!action || !isAnyReaction(action)) return null;
  if (!actionIsAvailable(item, action)) return null;
  return { item, action };
}
