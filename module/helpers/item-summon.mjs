/**
 * CONJURAR EQUIPAMENTOS
 * ===========================================================================
 * O mesmo arranjo da conjuração de criaturas (helpers/summon.mjs), para
 * coisas em vez de gente: a ação carrega um cardápio de equipamentos, cada
 * um com quantos saem, quanto duram e ONDE aparecem —
 *
 *   na ficha de quem conjurou .... uma espada que nasce na mão
 *   na ficha do alvo ............. uma algema que aparece em quem foi atingido
 *   no chão ...................... um token no mapa, como um equipamento
 *                                  largado (helpers/ground-items.mjs)
 *
 * O que é conjurado leva uma marca com a duração. Quando o prazo vence, some
 * sozinho — da ficha onde estava ou do mapa, conforme onde nasceu.
 *
 * CONJURÁVEIS: o botão da varinha no topo da ficha de um equipamento o marca como
 * conjurável, como o 🐾 faz com as criaturas — seja ele da barra lateral de
 * Itens, seja de dentro da ficha de alguém. Uma ação que "oferece os
 * conjuráveis" põe esses equipamentos no cardápio, ao lado dos arrastados
 * para ela — com o lugar, a duração e o número geral da ação.
 *
 * NA HORA DE USAR, a ação pode soltar tudo o que está na lista (o de sempre)
 * ou perguntar: apenas 1, ou vários.
 */

import { resolveEffectValue, durationFrom } from "./effects.mjs";
import { metersToPx, centerOf, pickPoint } from "./movement.mjs";
import { criarObjetoNoChao, removerDoChao, tokenDoAtor } from "./ground-items.mjs";

const FLAG = "ligeia-rpg";

/** Onde o equipamento conjurado pode nascer. */
export const ITEM_SUMMON_WHERE = {
  self: "Na minha ficha",
  target: "Na ficha do alvo",
  ground: "No chão (token no mapa)",
};

/**
 * O cardápio de equipamentos de uma ação, já com a quantidade resolvida
 * entre o número geral e o próprio de cada entrada.
 */
export function cardapioDeEquipamentos(action) {
  const geral = String(action?.itemSummonCount ?? "1");
  return (action?.itemSummons || [])
    .map((s, index) => ({
      ...s, index,
      countEff: s?.useGlobalCount !== false ? geral : String(s?.count ?? "1"),
    }))
    .filter((s) => s && s.enabled !== false && s.itemUuid);
}

/** A ação conjura algum equipamento? (a lista dela, ou os conjuráveis) */
export function conjuraEquipamento(action) {
  return cardapioDeEquipamentos(action).length > 0 || !!action?.itemSummonConjuraveis;
}

/* ======================================================================== */
/*  Conjuráveis: os equipamentos marcados no topo da ficha                  */
/* ======================================================================== */

/** O equipamento está marcado como CONJURÁVEL (a varinha no topo da ficha)? */
export function ehItemConjuravel(item) {
  return !!(item?.getFlag?.(FLAG, "conjuravel") ?? item?.flags?.[FLAG]?.conjuravel);
}

/** A ficha é uma das que guardam conjuráveis? (do mundo — não a do chão, nem a de um token avulso) */
function fichaQueGuarda(actor) {
  return !!actor && actor.documentName === "Actor" && actor.type !== "objeto" && !actor.isToken;
}

/**
 * Quem pode marcar, e onde: o Mestre ou o dono, num EQUIPAMENTO da barra
 * lateral de Itens ou dentro de uma ficha do mundo. Não num de compêndio,
 * nem no que está no chão, nem na ficha avulsa de um token, nem numa cópia
 * que já nasceu de uma conjuração.
 */
export function podeMarcarConjuravel(item, user = globalThis.game?.user) {
  if (!item || item.documentName !== "Item" || item.type !== "equipamento") return false;
  if (item.pack) return false;
  if (item.parent && !fichaQueGuarda(item.parent)) return false;
  if (marcaDe(item)?.conjurado) return false;
  return !!(user?.isGM || item.isOwner);
}

/** O botão do cabeçalho: se aparece, se está aceso e o que ele diz. */
export function dadosDoBotaoConjuravel(item, user = globalThis.game?.user) {
  if (!podeMarcarConjuravel(item, user)) return null;
  const ativo = ehItemConjuravel(item);
  return {
    ativo,
    dica: ativo
      ? "Conjurável: aparece no cardápio das ações que oferecem os conjuráveis. Clique para desmarcar."
      : "Marcar como conjurável: passa a aparecer no cardápio das ações que oferecem os conjuráveis.",
  };
}

/** Liga/desliga a marca. @returns {Promise<boolean>} o novo estado */
export async function alternarItemConjuravel(item) {
  const novo = !ehItemConjuravel(item);
  if (novo) await item.setFlag(FLAG, "conjuravel", true);
  else await item.unsetFlag(FLAG, "conjuravel");
  return novo;
}

/**
 * Os equipamentos conjuráveis, por ordem de nome: os da barra lateral de
 * Itens e os de dentro das fichas do mundo.
 *
 * Cópias iguais (mesmo nome e imagem — a espada do mundo que foi arrastada
 * para três fichas) aparecem UMA vez: a do mundo, senão a de quem conjura,
 * senão a primeira.
 *
 * @param {Iterable<Item>} [itens]   os da barra lateral
 * @param {Iterable<Actor>} [atores] as fichas do mundo
 * @param {Actor} [conjurador]       quem conjura (a cópia dele tem a vez)
 */
export function itensConjuraveis(itens = globalThis.game?.items, atores = globalThis.game?.actors, conjurador = null) {
  const valido = (i) => i?.type === "equipamento" && ehItemConjuravel(i) && !marcaDe(i)?.conjurado;
  const doMundo = [...(itens ?? [])].filter((i) => valido(i) && !i.parent);
  const dasFichas = [];
  for (const a of atores ?? []) {
    if (!fichaQueGuarda(a)) continue;
    for (const i of a.items ?? []) if (valido(i)) dasFichas.push(i);
  }
  const vez = (i) => (!i.parent ? 0 : (conjurador && i.parent === conjurador ? 1 : 2));
  const unicos = new Map();
  for (const i of [...doMundo, ...dasFichas]) {
    const chave = `${i.name}\u0000${i.img || ""}`;
    const ja = unicos.get(chave);
    if (!ja || vez(i) < vez(ja)) unicos.set(chave, i);
  }
  return [...unicos.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), "pt"));
}

/**
 * Como a ação escolhe na hora de usar: "all" (sai tudo o que está na lista,
 * sem perguntar — o de sempre), "one" (apenas 1) ou "many" (vários).
 * Com os conjuráveis no cardápio não existe "sai tudo": vale "apenas 1",
 * que é o que a ficha mostra.
 */
export function modoDeEscolha(action) {
  const p = String(action?.itemSummonPick || "all");
  const modo = ["all", "one", "many"].includes(p) ? p : "all";
  return action?.itemSummonConjuraveis && modo === "all" ? "one" : modo;
}

/**
 * Os conjuráveis como entradas do cardápio: cada um com o lugar, a duração
 * e o número geral DA AÇÃO. O que também está na lista arrastada fica só lá,
 * com a configuração da própria linha.
 */
export function entradasConjuraveis(action, itens = itensConjuraveis()) {
  const arrastados = new Set((action?.itemSummons || []).map((s) => s?.itemUuid).filter(Boolean));
  const geral = String(action?.itemSummonCount ?? "1");
  const onde = ["self", "target", "ground"].includes(action?.itemSummonWhere) ? action.itemSummonWhere : "self";
  return [...(itens ?? [])].filter((i) => i?.uuid && !arrastados.has(i.uuid)).map((i, k) => ({
    itemUuid: i.uuid, itemName: i.name, img: i.img || "",
    // De dentro de uma ficha: a caixa diz de quem é.
    dono: i.parent?.name || "",
    where: onde,
    durationMode: action?.itemSummonDurationMode || "scene",
    rounds: String(action?.itemSummonRounds ?? "0"),
    count: geral, useGlobalCount: true, countEff: geral,
    enabled: true, conjuravel: true, index: `c${k}`,
  }));
}

/** O cardápio inteiro: a lista da ação e, se ela oferece, os conjuráveis. */
export function cardapioCompleto(action, itens, conjurador = null) {
  const proprios = cardapioDeEquipamentos(action);
  if (!action?.itemSummonConjuraveis) return proprios;
  return [...proprios, ...entradasConjuraveis(action, itens ?? itensConjuraveis(undefined, undefined, conjurador))];
}

/**
 * O que ESTA ativação conjura.
 *
 * "Sai tudo" não pergunta nada. "Apenas 1" e "vários" perguntam na hora,
 * numa caixa com o cardápio; com uma opção só não há o que perguntar, e ela
 * sai direto (como na conjuração de criaturas).
 *
 * @param {object} action
 * @param {object} [opts]
 * @param {boolean} [opts.perguntar=true]  quem usa pode responder à caixa?
 * @param {Function} [opts.pedir]  a caixa (menu, modo) → chaves | null
 * @param {Item[]} [opts.itens]    os conjuráveis (padrão: os do mundo)
 * @param {Actor} [opts.conjurador] quem conjura (a cópia dele tem a vez)
 * @returns {Promise<object[]|null>} as entradas ([] = cardápio vazio; null =
 *          desistiu na caixa)
 */
export async function escolherEquipamentos(action, { perguntar = true, pedir = null, itens, conjurador = null } = {}) {
  const menu = cardapioCompleto(action, itens, conjurador);
  if (!menu.length) return [];
  const modo = modoDeEscolha(action);
  if (modo === "all") return menu;
  if (menu.length === 1 || !perguntar) return [menu[0]];
  const caixa = pedir ?? (await import("../apps/roll-dialog.mjs")).pedirEquipamentosConjurados;
  const chaves = await caixa(menu, modo);
  if (chaves == null) return null;
  const quero = new Set([].concat(chaves).map(String));
  const escolhidos = menu.filter((e) => quero.has(String(e.index)));
  return modo === "one" ? escolhidos.slice(0, 1) : escolhidos;
}

/**
 * A marca que um equipamento conjurado carrega: de onde veio e até quando
 * fica. É por ela que a limpeza sabe o que apagar.
 */
export function marcaDeConjuracao(actor, action, prazo) {
  return {
    conjurado: true,
    porUuid: actor?.uuid || "",
    porNome: actor?.name || "",
    acao: action?.label || "",
    criadoEm: Date.now(),
    rodada: globalThis.game?.combat?.round ?? null,
    durMode: prazo.mode,
    rounds: prazo.rounds,
    until: prazo.until,
  };
}

/**
 * Conjura os equipamentos de uma ação.
 *
 * @param {object} ctx
 * @param {Actor} ctx.actor    quem conjurou
 * @param {object} ctx.action  a ação
 * @param {Actor[]} ctx.alvos  quem foi atingido (para o modo "na ficha do alvo")
 * @param {number} ctx.gasto   custo escolhido na ativação, para as fórmulas
 * @param {Function} [ctx.pedir]  a caixa do cardápio (para testes e macros)
 * @returns {Promise<string>}  as linhas para o cartão
 */
export async function executarConjuracaoDeItens({ actor, action, alvos = [], gasto = 0, pedir = null }) {
  const escolhidos = await escolherEquipamentos(action, { perguntar: !!actor?.isOwner, pedir, conjurador: actor });
  if (escolhidos === null) return ""; // desistiu na caixa
  if (!escolhidos.length) {
    return action?.itemSummonConjuraveis && !cardapioDeEquipamentos(action).length
      ? `<div class="lig-summon-line muted">Nenhum equipamento conjurável — marque um com a varinha no topo da ficha dele.</div>`
      : "";
  }

  const linhas = [];
  for (const conj of escolhidos) {
    const base = await fromUuid(conj.itemUuid).catch(() => null);
    if (!base || base.documentName !== "Item") {
      linhas.push(`<div class="lig-summon-line muted">${conj.itemName || "equipamento"} (não encontrado)</div>`);
      continue;
    }
    const quantas = Math.max(1, Math.round(resolveEffectValue(conj.countEff, actor, { gasto }) || 1));
    const rodadas = Math.max(0, Math.round(resolveEffectValue(conj.rounds, actor, { gasto })));
    const prazo = durationFrom(conj.durationMode, rodadas);
    const marca = marcaDeConjuracao(actor, action, { ...prazo, rounds: rodadas });

    const fonte = base.toObject();
    delete fonte._id;
    foundry.utils.setProperty(fonte, `flags.${FLAG}.conjurado`, marca);

    if (conj.where === "ground") {
      linhas.push(await noChao(actor, action, base, fonte, quantas, prazo, gasto));
      continue;
    }
    const destinos = conj.where === "target" ? alvos.filter(Boolean) : [actor];
    if (!destinos.length) {
      linhas.push(`<div class="lig-summon-line muted">${base.name}: nenhum alvo para receber.</div>`);
      continue;
    }
    for (const dest of destinos) {
      const copias = Array.from({ length: quantas }, () => foundry.utils.deepClone(fonte));
      try {
        await dest.createEmbeddedDocuments("Item", copias);
        linhas.push(`<div class="lig-summon-line">${quantas > 1 ? `${quantas}× ` : ""}<strong>${base.name}</strong> na ficha de ${dest.name}${textoDePrazo(prazo, rodadas)}.</div>`);
      } catch (e) {
        linhas.push(`<div class="lig-summon-line muted">${base.name}: não foi possível pôr na ficha de ${dest.name}.</div>`);
      }
    }
  }
  return linhas.join("");
}

/**
 * Conjura no chão: um token por cópia, escolhido no mapa.
 *
 * O alcance é o DA AÇÃO, exatamente como na conjuração de criaturas — não o
 * da Força de quem larga, que é outra coisa e vale só para arremessar o que
 * já se tem na mão.
 */
async function noChao(actor, action, base, fonte, quantas, prazo, gasto = 0) {
  const cena = globalThis.canvas?.scene;
  if (!cena) return `<div class="lig-summon-line muted">${base.name}: nenhuma cena aberta.</div>`;
  const meu = tokenDoAtor(actor);
  const origem = meu ? centerOf(meu) : null;
  const alcanceM = Number(resolveEffectValue(action?.range, actor, { gasto })) || 0;
  const maxPx = origem && alcanceM > 0 ? metersToPx(alcanceM) : 0;

  let feitas = 0;
  for (let n = 0; n < quantas; n++) {
    const ordem = quantas > 1 ? ` (${n + 1}/${quantas})` : "";
    const ponto = origem
      ? await pickPoint(origem, maxPx,
        `Onde ${base.name} aparece${ordem}? ${alcanceM > 0 ? `Alcance ${alcanceM}m. ` : ""}Botão direito cancela.`)
      : await pickPoint({ x: 0, y: 0 }, 0, `Onde ${base.name} aparece${ordem}?`);
    if (!ponto) break;
    const copia = foundry.utils.deepClone(fonte);
    const r = await criarObjetoNoChao(cena, { ...base, toObject: () => copia, name: base.name, img: base.img },
      ponto, actor, { conjurado: true });
    if (r?.ok) feitas++;
    else break;
  }
  if (!feitas) return `<div class="lig-summon-line muted">${base.name}: nada apareceu no chão.</div>`;
  return `<div class="lig-summon-line">${feitas > 1 ? `${feitas}× ` : ""}<strong>${base.name}</strong> no chão${textoDePrazo(prazo)}.</div>`;
}

/** "por 3 rodadas", "até o fim da cena", ou nada quando é permanente. */
function textoDePrazo(prazo, rodadas = 0) {
  if (prazo.mode === "permanent") return "";
  if (prazo.mode === "rounds") return rodadas > 0 ? ` por ${rodadas} rodada${rodadas > 1 ? "s" : ""}` : "";
  if (prazo.mode === "scene") return " até o fim da cena";
  return " por um tempo";
}

/* ======================================================================== */
/*  A limpeza                                                               */
/* ======================================================================== */

/** A marca de conjuração de um item, se tiver. */
export function marcaDe(item) {
  return item?.getFlag?.(FLAG, "conjurado") ?? item?.flags?.[FLAG]?.conjurado ?? null;
}

/** O prazo deste item conjurado venceu? */
export function venceu(marca, rodadaAtual = null, agora = null) {
  if (!marca?.conjurado) return false;
  const modo = marca.durMode || "scene";
  if (modo === "permanent" || modo === "scene") return false;
  if (modo === "rounds") {
    const r = Number(marca.rounds) || 0;
    if (r <= 0 || marca.rodada == null || rodadaAtual == null) return false;
    return rodadaAtual >= marca.rodada + r;
  }
  const limite = Number(marca.until) || 0;
  if (!limite) return false;
  return (agora ?? (globalThis.game?.time?.worldTime ?? 0)) >= limite;
}

/**
 * Apaga o que foi conjurado e já venceu — nas fichas e no mapa.
 * @param {number|null} rodadaAtual
 */
export async function expirarEquipamentos(rodadaAtual = null, agora = null) {
  if (!globalThis.game?.user?.isGM) return 0;
  let fora = 0;
  // Nas fichas.
  for (const ator of globalThis.game?.actors || []) {
    const vencidos = (ator.items || []).filter((i) => venceu(marcaDe(i), rodadaAtual, agora));
    if (!vencidos.length) continue;
    try {
      await ator.deleteEmbeddedDocuments("Item", vencidos.map((i) => i.id));
      fora += vencidos.length;
    } catch (e) { /* segue */ }
  }
  // No mapa.
  for (const t of globalThis.canvas?.tokens?.placeables || []) {
    const eq = (t.actor?.items || []).find?.((i) => i.type === "equipamento");
    if (!eq || !venceu(marcaDe(eq), rodadaAtual, agora)) continue;
    await removerDoChao(t.document);
    fora++;
  }
  return fora;
}

/** Liga a limpeza ao passar das rodadas e do relógio. */
export function registerItemSummonHooks() {
  Hooks.on("updateCombat", (combat, changed) => {
    if (changed?.round === undefined && changed?.turn === undefined) return;
    expirarEquipamentos(combat?.round ?? null);
  });
  Hooks.on("updateWorldTime", (worldTime) => {
    expirarEquipamentos(globalThis.game?.combat?.round ?? null, worldTime);
  });
}
