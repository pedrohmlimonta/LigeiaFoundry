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

/** A ação conjura algum equipamento? */
export function conjuraEquipamento(action) {
  return cardapioDeEquipamentos(action).length > 0;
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
 * @returns {Promise<string>}  as linhas para o cartão
 */
export async function executarConjuracaoDeItens({ actor, action, alvos = [], gasto = 0 }) {
  const cardapio = cardapioDeEquipamentos(action);
  if (!cardapio.length) return "";

  const linhas = [];
  for (const conj of cardapio) {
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
