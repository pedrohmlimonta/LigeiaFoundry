/**
 * FIM DO COMBATE: o que dura uma cena ou menos acaba junto.
 *
 * Rodadas e turnos só andam dentro de um combate. Terminada a luta, um
 * efeito de "3 rodadas" que sobrou não teria mais como acabar, e "até o fim
 * da cena" é, na mesa, o fim desta briga. Então, quando um combate é
 * encerrado, sai o que durava isso:
 *
 *   - os efeitos aplicados (por ação ou na ficha) em rodadas, em turnos ou
 *     até o fim da cena — com as condições que só eles marcavam;
 *   - os encantamentos com essa duração nos itens dessas fichas;
 *   - os itens ligados com duração em rodadas ou turnos (desligam);
 *   - os equipamentos conjurados por esse prazo (da ficha e do chão);
 *   - as criaturas conjuradas e as áreas no mapa com esse prazo.
 *
 * SÓ DE QUEM LUTOU NESTE COMBATE. Pode haver dois combates ao mesmo tempo,
 * e quem está no outro — ou fora de qualquer um — não perde nada. Quem está
 * nos dois também não: os efeitos dele seguem contando no combate que
 * continua, e saem quando aquele acabar.
 *
 * Fica como está o que não conta nada ("Em rodadas" sem número, como o
 * vínculo de sustentação) e o que dura horas, dias ou para sempre.
 */

import { resolveEffectValue, removeEffectsAt } from "./effects.mjs";
import { removeEnchantment } from "./enchant.mjs";
import { updateItemAsGM } from "./gm-proxy.mjs";
import { desligarItem } from "./item-duration.mjs";
import { marcaDe } from "./item-summon.mjs";
import { summonFlagOf } from "./summon.mjs";
import { emanationOf, emanationTemplates } from "./emanation.mjs";
import { apagarAreas } from "./areas.mjs";
import { removerDoChao } from "./ground-items.mjs";

/**
 * Esta duração acaba com o combate?
 *
 * "Até o fim da cena" sempre. Rodadas e turnos, só quando há o que contar —
 * "Em rodadas" sem número nunca vence (é assim que o vínculo de sustentação
 * e os efeitos sem prazo se guardam). Tempo do mundo e permanente, nunca.
 *
 * @param {string} modo        o modo da duração ("" conta como rodadas)
 * @param {number} quantidade  quantas rodadas/turnos (já resolvida)
 * @param {number} restante    quanto ainda falta, quando a contagem começou
 */
export function acabaComOCombate(modo, quantidade = 0, restante = 0) {
  const m = String(modo || "rounds");
  if (m === "scene") return true;
  if (m !== "rounds" && m !== "turns") return false;
  return (Number(restante) || 0) > 0 || (Number(quantidade) || 0) > 0;
}

/* ======================================================================== */
/*  Quem lutou                                                              */
/* ======================================================================== */

/**
 * A ficha de um combatente: a do token, que é quem lutou. Um NPC não ligado
 * cujo token já saiu do mapa não tem mais ficha — o Foundry cairia na
 * ficha-modelo do mundo, que não é aquele NPC.
 */
export function fichaDoCombatente(c) {
  const a = c?.actor;
  if (!a) return null;
  if (!a.isToken && c.tokenId && !c.token && a.prototypeToken?.actorLink === false) return null;
  return a;
}

/** Quem lutou num combate, uma vez cada, pelo uuid da ficha. */
export function fichasDoCombate(combat) {
  const mapa = new Map();
  for (const c of combat?.combatants ?? []) {
    const a = fichaDoCombatente(c);
    if (a?.uuid && !mapa.has(a.uuid)) mapa.set(a.uuid, a);
  }
  return mapa;
}

/** Quem ainda luta em OUTRO combate, já começado. */
export function aindaLutando(combat, combates = globalThis.game?.combats) {
  const uuids = new Set();
  for (const outro of combates ?? []) {
    if (!outro || outro === combat || (combat?.id && outro.id === combat.id)) continue;
    if (!(Number(outro.round) > 0)) continue; // ainda não começou: ninguém luta nele
    for (const uuid of fichasDoCombate(outro).keys()) uuids.add(uuid);
  }
  return uuids;
}

/** As cenas do mundo (as criaturas e áreas de quem lutou podem estar em qualquer uma). */
function cenas() {
  const todas = [...(globalThis.game?.scenes ?? [])];
  const atual = globalThis.canvas?.scene;
  if (atual && !todas.includes(atual)) todas.push(atual);
  return todas;
}

/* ======================================================================== */
/*  O que sai de cada ficha                                                 */
/* ======================================================================== */

/** Efeitos aplicados: saem, com as condições que só eles marcavam. */
async function tirarEfeitos(actor) {
  const lista = actor.system?.appliedEffects || [];
  const indices = [];
  lista.forEach((ae, i) => {
    const d = ae?.duration || {};
    if (acabaComOCombate(d.mode, resolveEffectValue(d.rounds, actor), d.remaining)) indices.push(i);
  });
  if (!indices.length) return [];
  const r = removeEffectsAt(foundry.utils.deepClone(lista), indices, actor.system?.conditions || []);
  const upd = { "system.appliedEffects": r.restantes };
  if (r.mudouCondicoes) upd["system.conditions"] = r.condicoes;
  await actor.update(upd);
  // Como na dissipação: o efeito que encantava um item leva o encantamento.
  for (const ae of r.removidos) {
    if (!ae?.enchantItemId || !ae?.fxId) continue;
    const encantado = actor.items?.get?.(ae.enchantItemId);
    if (encantado) {
      try { await removeEnchantment(encantado, ae.fxId); } catch (e) { /* segue */ }
    }
  }
  return r.removidos.map((ae) => ae?.label || "Efeito");
}

/** Encantamentos com duração de cena ou menos, nos itens da ficha. */
async function tirarEncantamentos(actor) {
  const fora = [];
  for (const item of actor.items || []) {
    const lista = item.system?.enchantments || [];
    if (!lista.length) continue;
    const ficam = lista.filter((ench) => {
      if (!acabaComOCombate(ench?.durMode, resolveEffectValue(ench?.rounds, actor), ench?.remaining)) return true;
      fora.push(`${ench?.label || "Encantamento"} (${item.name})`);
      return false;
    });
    if (ficam.length === lista.length) continue;
    const res = await updateItemAsGM(item, { "system.enchantments": ficam });
    if (!res?.ok) console.warn("Ligeia | falha ao tirar o encantamento no fim do combate:", res);
  }
  return fora;
}

/** Itens ligados com duração em rodadas ou turnos: desligam. */
async function desligarItens(actor) {
  const fora = [];
  for (const item of [...(actor.items || [])]) {
    const modo = String(item?.system?.activeDurMode || "");
    // Sem modo é "sem duração": fica ligado até alguém desligar.
    if (!item?.system?.active || !modo || !acabaComOCombate(modo, 1)) continue;
    if (await desligarItem(item)) fora.push(item.name);
  }
  return fora;
}

/** Equipamentos conjurados por rodadas ou até o fim da cena, na ficha. */
async function apagarConjurados(actor) {
  const vencidos = [...(actor.items || [])].filter((i) => {
    const m = marcaDe(i);
    return !!m?.conjurado && acabaComOCombate(m.durMode || "scene", m.rounds);
  });
  if (!vencidos.length) return [];
  await actor.deleteEmbeddedDocuments("Item", vencidos.map((i) => i.id));
  return vencidos.map((i) => i.name);
}

/* ======================================================================== */
/*  O que sai do mapa                                                       */
/* ======================================================================== */

/**
 * Criaturas conjuradas com esse prazo: a de quem conjurou e lutou, ou a que
 * lutou ela mesma. A que ainda luta em outro combate fica.
 */
async function dispensarConjuracoes(livres, ocupados) {
  const fora = [];
  for (const sc of cenas()) {
    const ids = [];
    for (const td of sc.tokens ?? []) {
      const s = summonFlagOf(td);
      if (!s || !acabaComOCombate(s.durMode || "rounds", s.rounds, s.remaining)) continue;
      const criatura = td.actor?.uuid || "";
      if (criatura && ocupados.has(criatura)) continue;
      if (!livres.has(s.summonerUuid) && !(criatura && livres.has(criatura))) continue;
      ids.push(td.id);
      fora.push(td.name);
    }
    // Apagar o token é o caminho da expiração natural: o hook de token
    // apagado leva a ficha junto e avisa quem sustentava.
    if (ids.length) await sc.deleteEmbeddedDocuments("Token", ids);
  }
  return fora;
}

/**
 * Áreas no mapa (emanações, zonas, barreiras) de quem lutou, com esse
 * prazo. A aura que nasce de um efeito segue o efeito, não o combate.
 */
async function apagarAreasDeQuemLutou(livres) {
  let n = 0;
  for (const sc of cenas()) {
    const ids = emanationTemplates(sc).filter((t) => {
      const ema = emanationOf(t);
      if (!ema || ema.fromEffect || !livres.has(ema.actorUuid)) return false;
      return acabaComOCombate(ema.durMode || "rounds", ema.rounds, ema.remaining);
    }).map((t) => t.id);
    if (!ids.length) continue;
    await apagarAreas(sc, ids);
    n += ids.length;
  }
  return n;
}

/** Equipamentos conjurados no chão por quem lutou. */
async function tirarDoChao(livres) {
  const fora = [];
  for (const sc of cenas()) {
    for (const td of [...(sc.tokens ?? [])]) {
      const eq = [...(td.actor?.items ?? [])].find((i) => i?.type === "equipamento");
      const m = marcaDe(eq);
      if (!m?.conjurado || !livres.has(m.porUuid)) continue;
      if (!acabaComOCombate(m.durMode || "scene", m.rounds)) continue;
      await removerDoChao(td);
      fora.push(eq.name);
    }
  }
  return fora;
}

/* ======================================================================== */
/*  O combate acabou                                                        */
/* ======================================================================== */

/**
 * Encerra o que durava até o fim da cena para quem lutou neste combate.
 *
 * Um combate que nem começou (rodada 0) não tem o que encerrar: nenhuma
 * rodada passou.
 *
 * @param {Combat} combat  o combate que terminou
 * @param {object} [opts]
 * @param {Iterable<Combat>} [opts.combates]  todos os combates (padrão: os do mundo)
 * @returns {Promise<null|{porFicha:Array<{nome:string,nomes:string[]}>, criaturas:string[], areas:number, chao:string[], poupados:string[]}>}
 */
export async function encerrarOQueDuraACena(combat, { combates } = {}) {
  if (!(Number(combat?.round) > 0)) return null;
  const fichas = fichasDoCombate(combat);
  const ocupados = aindaLutando(combat, combates ?? globalThis.game?.combats);
  const livres = new Map([...fichas].filter(([uuid]) => !ocupados.has(uuid)));

  const porFicha = [];
  for (const actor of livres.values()) {
    if (!actor?.isOwner) continue;
    const nomes = [];
    for (const passo of [tirarEfeitos, tirarEncantamentos, desligarItens, apagarConjurados]) {
      try { nomes.push(...(await passo(actor))); }
      catch (e) { console.warn(`Ligeia | fim do combate (${actor.name}):`, e); }
    }
    if (nomes.length) porFicha.push({ nome: actor.name, nomes });
  }

  const seguro = async (fn, vazio) => {
    try { return await fn(); } catch (e) { console.warn("Ligeia | fim do combate:", e); return vazio; }
  };
  const criaturas = await seguro(() => dispensarConjuracoes(livres, ocupados), []);
  const areas = await seguro(() => apagarAreasDeQuemLutou(livres), 0);
  const chao = await seguro(() => tirarDoChao(livres), []);
  const poupados = [...fichas.keys()].filter((u) => ocupados.has(u)).map((u) => fichas.get(u).name);
  return { porFicha, criaturas, areas, chao, poupados };
}

/** O aviso do chat (vazio quando nada mudou). */
export function mensagemDoFimDoCombate(res) {
  if (!res) return "";
  const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
  const linhas = res.porFicha.map(({ nome, nomes }) => `<strong>${esc(nome)}</strong>: ${nomes.map(esc).join(", ")}`);
  if (res.criaturas.length) linhas.push(`Conjuração desfeita: <strong>${res.criaturas.map(esc).join(", ")}</strong>`);
  if (res.chao.length) linhas.push(`Sumiu do chão: <strong>${res.chao.map(esc).join(", ")}</strong>`);
  if (res.areas) linhas.push(`${res.areas === 1 ? "1 área saiu" : `${res.areas} áreas saíram`} do mapa`);
  const poupados = res.poupados.length
    ? `${res.poupados.map(esc).join(", ")} ${res.poupados.length === 1 ? "ainda luta" : "ainda lutam"} em outro combate: o que dura até a cena segue valendo.`
    : "";
  if (!linhas.length && !poupados) return "";
  const corpo = linhas.length
    ? `<strong>Fim do combate</strong> — acabou o que durava até o fim da cena:<br>${linhas.join("<br>")}${poupados ? `<br><em>${poupados}</em>` : ""}`
    : `<strong>Fim do combate</strong> — <em>${poupados}</em>`;
  return `<div class="ligeia-roll-flavor">${corpo}</div>`;
}
