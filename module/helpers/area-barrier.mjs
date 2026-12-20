/**
 * BARREIRA DE ÁREA.
 *
 * Uma ação marcada como barreira ergue uma área que fica ENTRE o golpe e quem
 * está dentro dela. Quem ataca alguém lá dentro rola UMA vez só, e esse mesmo
 * total precisa vencer duas coisas, em ordem:
 *
 *   1. a rolagem da barreira;
 *   2. se passar, a rolagem de defesa do alvo.
 *
 * Falhar na primeira para o ataque ali: o alvo nem chega a se defender,
 * porque o golpe não chegou nele.
 *
 * DE QUEM É A ROLAGEM DA BARREIRA
 * ---------------------------------------------------------------------------
 * De quem a ergueu, nunca do alvo. Por padrão ela é FIXA: vale o total rolado
 * quando a barreira subiu, congelado na flag da área (`attackTotal`) — a mesma
 * que os disparos por turno da emanação já usavam. Com "refazer a rolagem de
 * ataque a cada vez" marcado na emanação contínua, cada ataque que chega
 * exige uma rolagem NOVA de quem ergueu a barreira. O alvo, de um jeito ou de
 * outro, sempre rola a defesa dele normalmente.
 *
 * QUEM A BARREIRA PROTEGE
 * ---------------------------------------------------------------------------
 * Três caixas, independentes e que somam: **todos**, **só aliados** e **só
 * inimigos** (aliados + inimigos dá no mesmo que todos; nenhuma marcada vale
 * como todos). Elas são separadas do filtro de alvos da área de propósito: o
 * filtro diz quem a AÇÃO atinge, as caixas dizem quem a CASCA defende — e
 * uma barreira que machuca quem entra e protege quem já estava dentro é uma
 * coisa perfeitamente razoável de se querer.
 *
 * Aliado e inimigo são decididos pela mesma régua do resto do sistema, e o
 * lado é relativo a QUEM ERGUEU a barreira: "só aliados" quer dizer os
 * aliados dele.
 *
 * QUEM A BARREIRA NÃO BARRA
 * ---------------------------------------------------------------------------
 * Quem está dentro junto com o alvo: a barreira é uma casca, e de dentro dela
 * não há casca entre os dois.
 */

import { areasDaCena, pontoNaArea } from "./areas.mjs";

const FLAG = "ligeia-rpg";

/** A emanação gravada numa área (ou null). */
export function emanacaoDe(area) {
  if (!area) return null;
  const lig = (area.getFlag?.(FLAG) ?? area.flags?.[FLAG]) || null;
  return lig?.emanation || null;
}

/**
 * A barreira protege este alvo?
 *
 * @param {object} ema      a emanação da área
 * @param {object} dono     quem ergueu a barreira
 * @param {object} alvo     quem está levando o ataque
 * @param {Function} passa  a régua de lado do sistema (passesAreaFilter)
 */
export function barreiraProtege(ema, dono, alvo, passa) {
  const todos = !!ema?.barrierAll;
  const aliados = !!ema?.barrierAllies;
  const inimigos = !!ema?.barrierEnemies;
  // Marcar as duas pontas é o mesmo que marcar todos; nenhuma marcada
  // também, senão a barreira ficaria de pé sem defender ninguém.
  if (todos || (aliados && inimigos) || (!aliados && !inimigos)) return true;
  // Sem dono não há lado de referência: na dúvida, protege.
  if (!dono || typeof passa !== "function") return true;
  if (aliados && passa(dono, alvo, "allies")) return true;
  if (inimigos && passa(dono, alvo, "enemies")) return true;
  return false;
}

/** Esta ação ergue uma barreira? */
export function isBarrierAction(action) {
  return !!action?.isBarrier;
}

/** Esta área é uma barreira? */
export function isBarrierArea(area) {
  return !!emanacaoDe(area)?.isBarrier;
}

/** O centro do token de um ator na cena (ou null se ele não tem token aqui). */
export function centroDoToken(actor) {
  const tks = actor?.getActiveTokens?.(true) || actor?.getActiveTokens?.() || [];
  const tk = tks[0];
  if (!tk) return null;
  const doc = tk.document || tk;
  const elevation = Number(doc?.elevation) || 0;
  if (tk.center) return { x: tk.center.x, y: tk.center.y, elevation };
  const gs = globalThis.canvas?.grid?.size || 100;
  if (!Number.isFinite(doc?.x)) return null;
  return {
    x: doc.x + ((doc.width ?? 1) * gs) / 2,
    y: doc.y + ((doc.height ?? 1) * gs) / 2,
    elevation,
  };
}

/**
 * As barreiras que estão entre o atacante e o alvo.
 *
 * O alvo precisa estar DENTRO e o atacante FORA. Sem token na cena não há
 * geometria nenhuma, e aí não há barreira que valha.
 *
 * @returns {Array<{area:object, ema:object}>}
 */
export function barreirasEntre(alvo, atacante, scene = null) {
  const centroAlvo = centroDoToken(alvo);
  if (!centroAlvo) return [];
  const centroAtk = centroDoToken(atacante);
  const out = [];
  for (const area of areasDaCena(scene)) {
    const ema = emanacaoDe(area);
    if (!ema?.isBarrier) continue;
    if (!pontoNaArea(area, centroAlvo, centroAlvo.elevation)) continue;
    // De dentro da casca não há casca entre os dois.
    if (centroAtk && pontoNaArea(area, centroAtk, centroAtk.elevation)) continue;
    out.push({ area, ema });
  }
  return out;
}

/**
 * O número que o ataque precisa superar para atravessar UMA barreira.
 *
 * `null` quer dizer "esta barreira não tem rolagem": não barra nada. É o caso
 * da barreira erguida por uma ação sem rolagem de ataque, e o da que ainda
 * não tinha rolado quando subiu.
 *
 * @param {object} ema              a emanação da área
 * @param {object} [resolvido]      {actor, item, action}, se já em mãos
 */
export async function valorDaBarreira(ema, resolvido = null) {
  if (!ema) return null;
  const congelado = ema.attackTotal != null ? Number(ema.attackTotal) : null;
  // Fixa: vale o que foi rolado quando a barreira subiu.
  if (!ema.rerollAttack) return congelado;

  // Refazer a cada vez: rolagem nova de quem ergueu a barreira — só a
  // rolagem, sem cartão no chat, sem custo e sem efeito.
  let alvo = resolvido;
  if (!alvo?.action) {
    try {
      const { resolveEmanationAction } = await import("./emanation.mjs");
      alvo = await resolveEmanationAction(ema);
    } catch (e) {
      alvo = null;
    }
  }
  if (!alvo?.actor || !alvo?.action || !alvo.action.canRoll) return congelado;
  try {
    const { rolarAtaqueDaAcao } = await import("./dice.mjs");
    const r = await rolarAtaqueDaAcao({ actor: alvo.actor, item: alvo.item, action: alvo.action });
    const t = r?.roll?.total;
    return Number.isFinite(t) ? t : congelado;
  } catch (e) {
    console.warn("Ligeia | falha ao refazer a rolagem da barreira:", e);
    return congelado;
  }
}

/**
 * Confere um total de ataque contra todas as barreiras que protegem o alvo.
 *
 * Havendo mais de uma, o ataque precisa vencer TODAS: duas cascas são duas
 * cascas. A primeira que segurar encerra a conferência — não faz sentido
 * conferir a segunda quando o golpe parou na primeira.
 *
 * @returns {Promise<{bloqueou:boolean, nome?:string, valor?:number, notas:Array}>}
 */
export async function conferirBarreiras({ atacante, alvo, total, scene = null }) {
  const zonas = barreirasEntre(alvo, atacante, scene);
  if (!zonas.length) return { bloqueou: false, notas: [] };

  const { passesAreaFilter } = await import("./dice.mjs");
  const notas = [];
  for (const z of zonas) {
    let resolvido = null;
    try {
      const { resolveEmanationAction } = await import("./emanation.mjs");
      resolvido = await resolveEmanationAction(z.ema);
    } catch (e) { resolvido = null; }

    // As caixas da barreira decidem quem ela protege — e não o filtro de
    // alvos da área, que é outra pergunta (quem a ação atinge).
    if (!barreiraProtege(z.ema, resolvido?.actor, alvo, passesAreaFilter)) continue;

    const valor = await valorDaBarreira(z.ema, resolvido);
    if (valor == null) continue; // barreira sem rolagem não barra nada
    const nome = z.ema.actionLabel || resolvido?.item?.name || "Barreira";
    // Mesma régua da defesa: o ataque passa quando SUPERA o número.
    if (total <= valor) return { bloqueou: true, nome, valor, notas };
    notas.push({ nome, valor });
  }
  return { bloqueou: false, notas };
}
