/**
 * GATILHO POR ROLAGEM
 * ===========================================================================
 * Uma ação pode ficar à espreita de um RESULTADO. "Quando a conjuração de uma
 * magia com a palavra Ignis sair 12 ou menos, a chama escapa" — o item reage
 * sozinho, sem ninguém precisar clicar.
 *
 * O que o gatilho olha, em ordem:
 *
 *   attr ........ que rolagem observar. Em branco, qualquer uma.
 *   magicOnly ... só quando a rolagem veio de uma magia.
 *   word ........ só quando a magia tiver aquela palavra arcana.
 *   op / value .. o número e o lado: 12 ou menos, 18 ou mais.
 *   anyItem ..... desmarcado (o normal), só dispara quando a rolagem sai do
 *                 PRÓPRIO item que carrega o gatilho — é o que torna isto
 *                 "uma ação dentro do item" e não um alarme do mundo todo.
 *
 * A mesma rolagem fica guardada na ficha, e por ela as ativações condicionais
 * do tipo "lastRoll" sabem o que aconteceu (ver conditionMet em effects.mjs).
 *
 * A TRAVA
 * ---------------------------------------------------------------------------
 * A ação disparada rola os dados dela, e esse resultado poderia disparar o
 * mesmo gatilho outra vez, sem fim. Enquanto uma ficha está resolvendo um
 * gatilho, ela não entra noutro.
 */

import { itemIsOn, actionIsAvailable, arcaneWordsOf, normalizeKey,
         resolveEffectValue } from "./effects.mjs";

const FLAG = "ligeia-rpg";

/** Fichas que estão NESTE INSTANTE resolvendo um gatilho. */
const disparando = new Set();

/** Compara o resultado com o número do gatilho. */
function passa(total, op, alvo) {
  const a = Number(total);
  const b = Number(alvo);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  switch (op) {
    case "lt": return a < b;
    case "lte": return a <= b;
    case "gt": return a > b;
    case "gte": return a >= b;
    case "eq": return a === b;
    default: return false;
  }
}

/**
 * Este gatilho casa com a rolagem que acabou de sair?
 *
 * @param {object} gat        o bloco rollTrigger da ação
 * @param {object} ctx        {total, attr, magic, words, itemId, actor}
 * @param {Item} itemDoGatilho  o item que carrega o gatilho
 */
export function gatilhoCasa(gat, ctx, itemDoGatilho) {
  if (!gat?.enabled) return false;
  // Do próprio item, salvo quando o gatilho disser o contrário.
  if (!gat.anyItem && itemDoGatilho?.id !== ctx?.itemId) return false;
  if (gat.magicOnly && !ctx?.magic) return false;

  const querAttr = String(gat.attr || "").trim();
  if (querAttr && normalizeKey(querAttr) !== normalizeKey(ctx?.attr || "")) return false;

  const querPalavra = String(gat.word || "").trim();
  if (querPalavra) {
    const tem = (ctx?.words || []).some((w) => normalizeKey(w) === normalizeKey(querPalavra));
    if (!tem) return false;
  }
  const alvo = resolveEffectValue(gat.value ?? "0", ctx?.actor);
  return passa(ctx?.total, gat.op || "lte", alvo);
}

/**
 * Os gatilhos de uma ficha que casam com esta rolagem.
 * @returns {Array<{item:Item, action:object, index:number}>}
 */
export function gatilhosQueCasam(actor, ctx, { quando = null } = {}) {
  const out = [];
  if (!actor || disparando.has(actor.id)) return out;
  for (const item of actor.items || []) {
    if (!itemIsOn(item)) continue;
    (item.system?.actions || []).forEach((action, index) => {
      if (!action?.rollTrigger?.enabled) return;
      // "antes" acontece logo depois da rolagem, com os alvos ainda por
      // decidir; "depois" espera a ação terminar.
      if (quando === "before" && !action.rollTrigger.before) return;
      if (quando === "after" && action.rollTrigger.before) return;
      if (!actionIsAvailable(item, action)) return;
      if (!gatilhoCasa(action.rollTrigger, ctx, item)) return;
      out.push({ item, action, index });
    });
  }
  return out;
}

/**
 * Guarda na ficha o resultado da rolagem que acabou de sair.
 *
 * Só grava quando alguma coisa da ficha depende disso — um gatilho ou uma
 * ativação condicional do tipo "lastRoll". Sem ninguém interessado, uma
 * gravação por rolagem seria barulho puro no banco.
 */
export async function guardarUltimaRolagem(actor, ctx) {
  if (!actor?.isOwner) return;
  const interessa = (actor.items || []).some((item) => {
    if ((item.system?.actions || []).some((a) => a?.rollTrigger?.enabled)) return true;
    if ((item.system?.effects || []).some((e) => e?.conditional?.enabled && e.conditional.kind === "lastRoll")) return true;
    return item.system?.autoActivate?.enabled && item.system.autoActivate.kind === "lastRoll";
  });
  if (!interessa) return;
  try {
    await actor.setFlag(FLAG, "lastRoll", {
      attr: String(ctx?.attr || ""),
      total: Number(ctx?.total) || 0,
      words: Array.isArray(ctx?.words) ? ctx.words : [],
      magic: !!ctx?.magic,
      at: Date.now(),
    });
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível guardar a última rolagem:", e);
  }
}

/**
 * Dispara os gatilhos que casam com a rolagem.
 *
 * @param {object} ctx {actor, item, total, attr}
 * @returns {Promise<string[]>} os rótulos do que disparou
 */
export async function dispararGatilhos({ actor, item, total, attr, quando = null }) {
  if (!actor) return [];
  const ctx = {
    actor, total, attr: String(attr || ""),
    itemId: item?.id || "",
    magic: item?.type === "magia",
    words: arcaneWordsOf(item),
  };
  // A rolagem é guardada uma vez só, na primeira passada.
  if (quando !== "after") await guardarUltimaRolagem(actor, ctx);

  const casaram = gatilhosQueCasam(actor, ctx, { quando });
  if (!casaram.length) return [];

  const feitos = [];
  disparando.add(actor.id);
  try {
    const { rollItemAction } = await import("./dice.mjs");
    for (const { item: it, action } of casaram) {
      try {
        await rollItemAction({ actor, item: it, action });
        feitos.push(action.label || it.name);
      } catch (e) {
        console.warn("Ligeia RPG | falha ao disparar o gatilho:", e);
      }
    }
  } finally {
    disparando.delete(actor.id);
  }
  return feitos;
}
