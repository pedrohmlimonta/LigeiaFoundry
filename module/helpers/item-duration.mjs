/**
 * DURAÇÃO DO ITEM LIGADO.
 *
 * Um item ativável pode ter uma duração (no bloco "Custos para usar"):
 * ligado, ele conta o tempo e DESLIGA SOZINHO quando acaba. Vale ligar pelo
 * botão da ficha, pela ativação automática ou por macro — o prazo é marcado
 * no momento em que `system.active` vira true (preUpdateItem, em
 * ligeia.mjs), então nenhum caminho escapa.
 *
 * Os mesmos modos dos efeitos, menos os que não acabam sozinhos (cena e
 * permanente: isso é o item sem duração, que fica ligado até alguém
 * desligar):
 *  - rodadas: desconta no começo do turno do DONO;
 *  - turnos: desconta a cada vez que alguém age no combate;
 *  - hora/dia/semana/mês/ano: pelo relógio do mundo.
 *
 * Desligar é o MESMO desligar da ficha: solta o vínculo de sustentação (se
 * o item for sustentado) e grava `system.active: false` — o que dispara a
 * limpeza de sempre (encantamento que ele criou sai, visual apaga, aura
 * apaga).
 */

import { resolveEffectValue, durationFrom, durationLeftLabel } from "./effects.mjs";

/** Os modos em que o item desliga sozinho. */
export const MODOS_QUE_ACABAM = ["rounds", "turns", "hour", "day", "week", "month", "year"];

/**
 * O que gravar no item quando ele LIGA: quantas rodadas/turnos faltam, ou o
 * instante (relógio do mundo) em que acaba. Sem duração, zera os dois.
 *
 * @param {Item} item
 * @param {number|null} [agora] relógio do mundo (padrão: o atual)
 * @returns {{activeRemaining:number, activeUntil:number|null}}
 */
export function prazoAoLigar(item, agora = null) {
  const modo = String(item?.system?.activeDurMode || "");
  if (!MODOS_QUE_ACABAM.includes(modo)) return { activeRemaining: 0, activeUntil: null };
  const qtd = Math.max(1, Math.round(Number(resolveEffectValue(item.system?.activeDurRounds ?? "1", item.parent)) || 1));
  if (modo === "rounds" || modo === "turns") return { activeRemaining: qtd, activeUntil: null };
  return { activeRemaining: 0, activeUntil: durationFrom(modo, qtd, agora).until ?? null };
}

/**
 * Quanto falta para o item ligado desligar, em palavras ("2 rodadas",
 * "3 horas"). Vazio quando ele está desligado ou não tem duração.
 */
export function faltaDoItemLigado(item, agora = null) {
  const sys = item?.system || {};
  if (!sys.active) return "";
  const modo = String(sys.activeDurMode || "");
  if (modo === "rounds" || modo === "turns") {
    const n = Number(sys.activeRemaining) || 0;
    if (n <= 0) return "";
    const [um, varios] = modo === "turns" ? ["turno", "turnos"] : ["rodada", "rodadas"];
    return `${n} ${n === 1 ? um : varios}`;
  }
  if (sys.activeUntil != null) return durationLeftLabel({ until: sys.activeUntil }, agora);
  return "";
}

/**
 * DESLIGA o item como a ficha desliga: solta o vínculo de sustentação dele
 * (senão o vínculo seguiria cobrando ação de um item apagado) e grava
 * `system.active: false`.
 *
 * @returns {Promise<boolean>} se desligou
 */
export async function desligarItem(item) {
  if (!item?.system?.active) return false;
  const actor = item.parent;
  if (actor?.documentName === "Actor") {
    const efeitos = actor.system?.appliedEffects || [];
    const ficam = efeitos.filter((ae) => !(ae?.sustain?.enabled && ae.sustain.kind === "item" && ae.sustain.itemId === item.id));
    if (ficam.length !== efeitos.length) await actor.update({ "system.appliedEffects": ficam });
  }
  // Soltar o vínculo pode já ter desligado o item (o sustain cuida disso).
  if (item.system?.active) await item.update({ "system.active": false });
  return true;
}

/** Itens ligados, com duração do modo pedido, que este cliente pode mexer. */
function ligadosCom(actor, modos) {
  if (!actor?.isOwner) return [];
  return [...(actor.items || [])].filter((i) =>
    i?.system?.active && modos.includes(String(i.system?.activeDurMode || "")));
}

/** Desconta 1 de cada item da lista; o que chega a zero desliga. */
async function descontar(itens) {
  const fim = [];
  for (const item of itens) {
    const falta = (Number(item.system?.activeRemaining) || 0) - 1;
    if (falta <= 0) {
      if (await desligarItem(item)) fim.push(item.name);
    } else {
      await item.update({ "system.activeRemaining": falta });
    }
  }
  return fim;
}

/**
 * RODADAS: no começo do turno do dono, cada item ligado "em rodadas" perde
 * uma; no zero, desliga. É a mesma conta da duração dos efeitos aplicados.
 *
 * @returns {Promise<string[]>} os nomes dos itens que desligaram
 */
export async function tickItensLigadosNoTurno(actor) {
  return descontar(ligadosCom(actor, ["rounds"]));
}

/**
 * TURNOS: a cada vez que alguém age no combate, os itens ligados "em
 * turnos" de todo mundo perdem um.
 *
 * @returns {Promise<string[]>} "Item (dono)" do que desligou
 */
export async function tickItensLigadosPorTurno(combat) {
  const fim = [];
  for (const c of combat?.combatants ?? []) {
    const actor = c?.actor;
    for (const nome of await descontar(ligadosCom(actor, ["turns"]))) fim.push(`${nome} (${actor.name})`);
  }
  return fim;
}

/**
 * RELÓGIO DO MUNDO: os itens ligados por horas, dias... que já venceram.
 *
 * @returns {Promise<string[]>} os nomes dos itens que desligaram
 */
export async function expirarItensLigadosPorTempo(actor, worldTime) {
  const fim = [];
  const agora = Number(worldTime) || 0;
  for (const item of ligadosCom(actor, ["hour", "day", "week", "month", "year"])) {
    const ate = item.system?.activeUntil;
    if (ate != null && agora >= Number(ate) && await desligarItem(item)) fim.push(item.name);
  }
  return fim;
}
