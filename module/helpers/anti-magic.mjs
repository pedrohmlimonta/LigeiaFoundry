/**
 * ANTI-MAGIA
 * ===========================================================================
 * Uma ação com a caixa "anti-magia" marcada não ganha um efeito novo: o que
 * ela já faz passa a valer CONTRA A MAGIA, na forma que ela já tem — área,
 * área de inimigos, área de aliados, linha, cone, o que for.
 *
 * Duas coisas acontecem ao colocá-la:
 *
 *   1. DESFAZ o que é mágico ali dentro. Áreas conjuradas por magia dentro
 *      do alcance somem, e com elas a emanação e a luz que seguravam.
 *   2. IMPEDE magia ali, enquanto durar. Nenhuma magia é conjurada de dentro
 *      da zona nem sobre ela, e efeitos de origem mágica não pegam em quem
 *      estiver lá dentro.
 *
 * O QUE CONTA COMO MAGIA
 * ---------------------------------------------------------------------------
 * A origem, não a aparência: uma ação é mágica quando o item que a carrega é
 * uma magia. Toda área colocada por uma magia nasce marcada como mágica — é
 * essa marca que a anti-magia procura, e é por isso que ela sabe diferenciar
 * um muro de pedra conjurado de um muro de pedra construído.
 */

const FLAG = "ligeia-rpg";

/** A marca que uma área mágica carrega. */
export const MAGIC_AREA_FLAG = "areaMagica";

/** A marca de uma zona de anti-magia. */
export const ANTI_MAGIC_FLAG = "antiMagia";

/**
 * Esta ação é mágica? A origem é o item que a carrega.
 * @param {Item} item
 */
export function isMagicSource(item) {
  return item?.type === "magia";
}

/** Esta ação apaga magia? */
export function isAntiMagicAction(action) {
  return !!action?.isAntiMagic;
}

/** As marcas que um template recém-criado deve carregar. */
export function marcasDoTemplate(item, action) {
  const f = {};
  if (isMagicSource(item)) f[MAGIC_AREA_FLAG] = true;
  if (isAntiMagicAction(action)) {
    f[ANTI_MAGIC_FLAG] = true;
    f.antiMagiaDe = item?.parent?.uuid || "";
  }
  return Object.keys(f).length ? { [FLAG]: f } : null;
}

/** O template é uma área mágica? */
export function isMagicArea(tpl) {
  return !!(tpl?.getFlag?.(FLAG, MAGIC_AREA_FLAG) ?? tpl?.flags?.[FLAG]?.[MAGIC_AREA_FLAG]);
}

/** O template é uma zona de anti-magia? */
export function isAntiMagicZone(tpl) {
  return !!(tpl?.getFlag?.(FLAG, ANTI_MAGIC_FLAG) ?? tpl?.flags?.[FLAG]?.[ANTI_MAGIC_FLAG]);
}

/**
 * O ponto está dentro de um template?
 *
 * Usa a forma de verdade quando o Foundry a oferece (o objeto do template
 * sabe dizer); na falta dela, cai no raio, que é o bastante para círculo e
 * aura — as formas em que a anti-magia é usada quase sempre.
 */
export function pontoDentro(tpl, ponto) {
  if (!tpl || !ponto) return false;
  const obj = tpl.object || tpl;
  try {
    if (typeof obj.testPoint === "function") return obj.testPoint(ponto);
    const forma = obj.shape;
    if (forma && typeof forma.contains === "function") {
      return forma.contains(ponto.x - tpl.x, ponto.y - tpl.y);
    }
  } catch (e) { /* cai no raio */ }
  const gs = globalThis.canvas?.grid?.size || 100;
  const uni = globalThis.canvas?.grid?.distance || 1;
  const raio = ((Number(tpl.distance) || 0) * gs) / uni;
  return Math.hypot(ponto.x - tpl.x, ponto.y - tpl.y) <= raio;
}

/**
 * As zonas de anti-magia que cobrem um ponto.
 * @param {{x:number,y:number}} ponto
 */
export function zonasEm(ponto) {
  const cena = globalThis.canvas?.scene;
  if (!cena || !ponto) return [];
  return (cena.templates || []).filter((t) => isAntiMagicZone(t) && pontoDentro(t, ponto));
}

/** O token está dentro de alguma zona de anti-magia? */
export function tokenEmZona(token) {
  const c = token?.object?.center || token?.center
    || (Number.isFinite(token?.x) ? { x: token.x, y: token.y } : null);
  return zonasEm(c).length > 0;
}

/** Algum token deste ator está numa zona de anti-magia? */
export function atorEmZona(actor) {
  const tks = actor?.getActiveTokens?.() || [];
  return tks.some((t) => tokenEmZona(t));
}

/**
 * A magia pode acontecer?
 *
 * Nem de dentro da zona, nem sobre ela: a anti-magia não distingue quem
 * conjura de quem recebe — o que ela faz é não deixar magia existir ali.
 *
 * @param {Item} item     o item que carrega a ação
 * @param {Actor} actor   quem está usando
 * @param {object} [opts]
 * @param {{x:number,y:number}} [opts.ponto]  onde a ação vai cair
 * @returns {{ok:boolean, motivo?:string}}
 */
export function magiaPermitida(item, actor, { ponto = null } = {}) {
  if (!isMagicSource(item)) return { ok: true };
  if (atorEmZona(actor)) {
    return { ok: false, motivo: "você está numa área de anti-magia: nenhuma magia acontece aí" };
  }
  if (ponto && zonasEm(ponto).length) {
    return { ok: false, motivo: "aquele ponto está numa área de anti-magia: a magia não chega lá" };
  }
  return { ok: true };
}

/**
 * Desfaz as áreas MÁGICAS que a zona de anti-magia cobre.
 *
 * Apaga o template; o que estava pendurado nele — emanação, sustentação —
 * cai junto pelos ganchos que já existem.
 *
 * @param {MeasuredTemplateDocument} zona
 * @returns {Promise<number>} quantas áreas foram desfeitas
 */
export async function dissiparMagiaEm(zona) {
  const cena = globalThis.canvas?.scene;
  if (!cena || !zona) return 0;
  const alvos = (cena.templates || []).filter(
    (t) => t.id !== zona.id && isMagicArea(t) && pontoDentro(zona, { x: t.x, y: t.y }),
  );
  // As LUZES mágicas da região também se desfazem: elas não vivem presas ao
  // template, e sim a um efeito na ficha de quem as acendeu — sem isto, a
  // tocha conjurada continuaria acesa depois de a área sumir.
  let luzes = 0;
  try {
    const { dissiparLuzesMagicas } = await import("./vision.mjs");
    luzes = await dissiparLuzesMagicas((p) => pontoDentro(zona, p));
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível desfazer as luzes mágicas:", e);
  }

  if (!alvos.length) return luzes;
  if (!globalThis.game?.user?.isGM) {
    try {
      const { dissiparAreasAsGM } = await import("./gm-proxy.mjs");
      const r = await dissiparAreasAsGM({ sceneId: cena.id, ids: alvos.map((t) => t.id) });
      return (r?.ids?.length || 0) + luzes;
    } catch (e) {
      console.warn("Ligeia RPG | não foi possível dissipar as áreas mágicas:", e);
      return luzes;
    }
  }
  try {
    await cena.deleteEmbeddedDocuments("MeasuredTemplate", alvos.map((t) => t.id));
    return alvos.length + luzes;
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível dissipar as áreas mágicas:", e);
    return luzes;
  }
}

/**
 * Dissipa, do lado do Mestre, áreas pedidas por um jogador.
 * Só apaga o que for MÁGICO — um pedido forjado não limpa o mapa.
 */
export async function dissiparComoGM(pedido) {
  const cena = globalThis.game?.scenes?.get?.(pedido.sceneId);
  if (!cena) throw new Error("cena não encontrada");
  const ids = (pedido.ids || []).filter((id) => isMagicArea(cena.templates?.get?.(id)));
  if (!ids.length) return { ids: [] };
  await cena.deleteEmbeddedDocuments("MeasuredTemplate", ids);
  return { ids };
}

/**
 * Marca o template recém-colocado e, sendo anti-magia, limpa o que é mágico
 * ali dentro. Chamado logo depois de a área nascer.
 *
 * @returns {Promise<number>} quantas áreas mágicas foram desfeitas
 */
export async function arrumarAreaMagica(item, action, templateId) {
  const cena = globalThis.canvas?.scene;
  const tpl = cena?.templates?.get?.(templateId);
  if (!tpl) return 0;
  const marcas = marcasDoTemplate(item, action);
  if (marcas) {
    try { await tpl.update({ flags: marcas }); }
    catch (e) { console.warn("Ligeia RPG | não foi possível marcar a área:", e); }
  }
  if (!isAntiMagicAction(action)) return 0;
  return dissiparMagiaEm(tpl);
}

/**
 * Tira da lista de atingidos quem estiver protegido por anti-magia.
 * Só vale para ação de origem mágica.
 *
 * @param {Item} item
 * @param {Array<{actor:Actor}>} afetados
 * @returns {{restantes:Array, protegidos:Actor[]}}
 */
export function filtrarPorAntiMagia(item, afetados) {
  if (!isMagicSource(item)) return { restantes: afetados, protegidos: [] };
  const protegidos = [];
  const restantes = [];
  for (const a of afetados || []) {
    if (atorEmZona(a?.actor)) protegidos.push(a.actor);
    else restantes.push(a);
  }
  return { restantes, protegidos };
}
