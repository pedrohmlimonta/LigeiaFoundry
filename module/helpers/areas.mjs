/**
 * ONDE AS ÁREAS MORAM.
 *
 * O V14 apagou o documento MeasuredTemplate — foi a primeira vez que o
 * Foundry tirou um tipo de documento do core. O que era um template agora é
 * uma **Region** da cena. `Scene#templates` continua existindo, mas só como
 * atalho de compatibilidade: a cada leitura ele RECONSTRÓI um
 * MeasuredTemplateDocument para cada region da cena, e cada reconstrução
 * dessas cospe um aviso de API obsoleta. Numa mesa com uma aura no mapa isso
 * vira enxurrada, porque a aura confere as áreas a cada passo do token.
 *
 * Este módulo é o ÚNICO lugar do sistema que sabe onde as áreas estão:
 * Regions no V14, MeasuredTemplates no V13. Todo o resto — emanação, luz,
 * anti-magia, sustentação, barreira — passa por aqui e não toca em nenhuma
 * das duas APIs diretamente.
 *
 * O formato de ida e volta continua sendo o do template (t, x, y, distance,
 * direction, angle, width), porque é a linguagem que o sistema inteiro já
 * fala. Quem traduz para a forma da region é a função `formaDeRegion`, e a
 * geometria original viaja junto na flag `geo` — uma region guarda polígonos,
 * e um polígono não sabe dizer que nasceu cone de 60°.
 */

import { isV14Plus } from "./compat.mjs";

export const AREA_SCOPE = "ligeia-rpg";

/** Nome do documento embutido em cada geração. */
const DOC_V13 = "MeasuredTemplate";
const DOC_V14 = "Region";

/** Quantos lados aproximam o arco de um cone virado polígono. */
const LADOS_DO_ARCO = 32;

/* ------------------------------------------------------------------ */
/*  Qual coleção                                                       */
/* ------------------------------------------------------------------ */

/** Tamanho da casa do grid em pixels. */
function gridSize(scene = null) {
  return scene?.grid?.size || globalThis.canvas?.grid?.size || 100;
}

/** Quantos metros (unidades) vale uma casa. */
function gridDistance(scene = null) {
  return scene?.grid?.distance || globalThis.canvas?.grid?.distance || 1;
}

/** Metros → pixels. */
function px(metros, scene = null) {
  return ((Number(metros) || 0) / gridDistance(scene)) * gridSize(scene);
}

/** Pixels → metros. */
function metros(pixels, scene = null) {
  return ((Number(pixels) || 0) / gridSize(scene)) * gridDistance(scene);
}

/**
 * Cor em texto "#rrggbb".
 *
 * `game.user.color` é um objeto Color, não uma string: mandá-lo cru para o
 * campo de cor da region é pedir para a gravação ser recusada.
 */
export function corHex(cor, padrao = "#ff0000") {
  if (typeof cor === "string" && /^#[0-9a-f]{6}$/i.test(cor.trim())) return cor.trim();
  const css = cor?.css;
  if (typeof css === "string" && /^#[0-9a-f]{6}$/i.test(css)) return css;
  // Só um número DE VERDADE vira cor: `Number(null)` é 0, e 0 é preto — sem
  // esta trava, "sem cor" virava preto em vez de cair no padrão.
  if (typeof cor === "number" && Number.isFinite(cor) && cor >= 0) {
    return `#${(cor & 0xffffff).toString(16).padStart(6, "0")}`;
  }
  return padrao;
}

/**
 * Esta build guarda as áreas como Region?
 *
 * Decidido pela geração do Foundry, e não por "existe tal classe": no V14 as
 * classes de template CONTINUAM existindo como atalho, então procurá-las
 * daria a resposta errada.
 */
export function usaRegions(scene = null) {
  if (!isV14Plus()) return false;
  const sc = scene || globalThis.canvas?.scene;
  // Sem a coleção de regions não há para onde ir: fica no caminho antigo.
  return !!sc?.regions;
}

/** O nome do documento embutido a usar nesta cena. */
export function nomeDoDocumento(scene = null) {
  return usaRegions(scene) ? DOC_V14 : DOC_V13;
}

/**
 * A coleção viva onde as áreas estão. É a única leitura da coleção em todo o
 * sistema — e ela nunca passa por `Scene#templates` no V14.
 */
export function colecaoDeAreas(scene = null) {
  const sc = scene || globalThis.canvas?.scene;
  if (!sc) return null;
  if (usaRegions(sc)) return sc.regions || null;
  return sc.templates || null;
}

/** Todas as áreas da cena, como documentos vivos. */
export function areasDaCena(scene = null) {
  const col = colecaoDeAreas(scene);
  if (!col) return [];
  if (typeof col.filter === "function") return col.filter(() => true);
  try { return Array.from(col); } catch (e) { return []; }
}

/** Uma área pelo id (ou null). */
export function areaPorId(scene, id) {
  if (!id) return null;
  const col = colecaoDeAreas(scene);
  return col?.get?.(id) || null;
}

/** A flag do sistema num documento de área. */
export function ligDe(doc) {
  if (!doc) return null;
  try {
    const f = doc.getFlag?.(AREA_SCOPE);
    if (f) return f;
  } catch (e) { /* documento sem a API de flags: lê direto */ }
  return doc.flags?.[AREA_SCOPE] ?? null;
}

/* ------------------------------------------------------------------ */
/*  Geometria                                                          */
/* ------------------------------------------------------------------ */

/** A primeira forma de uma region (ou null se não for region). */
function formaViva(doc) {
  const formas = doc?.shapes;
  if (!formas) return null;
  try {
    const f = Array.isArray(formas) ? formas[0] : Array.from(formas)[0];
    return f || null;
  } catch (e) { return null; }
}

/**
 * A geometria de uma área, SEMPRE na linguagem do template:
 * `{ t, x, y, distance, direction, angle, width }`, com distance/width em
 * metros e direction/angle em graus.
 *
 * A ordem das fontes importa: o documento vivo manda, porque é ele que sabe
 * se alguém arrastou a área pelo mapa; a flag `geo` entra para contar o que
 * a forma sozinha não conta (que aquele polígono é um cone, e de quantos
 * graus).
 */
export function geometriaDe(doc) {
  if (!doc) return null;

  // V13: o documento JÁ é o template. Vale também para o documento que não
  // declara `t` mas traz `distance`: um template sem forma declarada é
  // círculo, que é o padrão do próprio campo.
  if (doc.t || Number.isFinite(Number(doc.distance))) {
    return {
      t: doc.t || "circle",
      x: Number(doc.x) || 0,
      y: Number(doc.y) || 0,
      distance: Number(doc.distance) || 0,
      direction: Number(doc.direction) || 0,
      angle: Number(doc.angle) || 0,
      width: Number(doc.width) || 0,
    };
  }

  const geo = ligDe(doc)?.geo || null;
  const forma = formaViva(doc);
  if (!geo && !forma) return null;

  const base = {
    t: geo?.t || (forma?.type === "circle" ? "circle" : "polygon"),
    x: Number(geo?.x) || 0,
    y: Number(geo?.y) || 0,
    distance: Number(geo?.distance) || 0,
    direction: Number(geo?.direction) || 0,
    angle: Number(geo?.angle) || 0,
    width: Number(geo?.width) || 0,
  };
  if (!forma) return base;

  // O que a forma viva sabe melhor do que a flag: onde a área está agora.
  if (forma.type === "circle") {
    if (Number.isFinite(forma.x)) base.x = Number(forma.x);
    if (Number.isFinite(forma.y)) base.y = Number(forma.y);
    if (Number.isFinite(forma.radius)) base.distance = metros(forma.radius);
    if (!geo) base.t = "circle";
  } else if (Array.isArray(forma.points) && forma.points.length >= 2) {
    // Cone e linha viram polígono, e o PRIMEIRO ponto é a origem dos dois.
    base.x = Number(forma.points[0]) || 0;
    base.y = Number(forma.points[1]) || 0;
  }
  return base;
}

/** Os pontos (px) do polígono de uma LINHA. */
export function pontosDaLinha(geo, scene = null) {
  const rad = ((Number(geo.direction) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const L = px(geo.distance, scene);
  const W = px(geo.width, scene) / 2;
  // Perpendicular à direção: é ela que dá a largura para os dois lados.
  const nx = -sin * W;
  const ny = cos * W;
  const x = Number(geo.x) || 0;
  const y = Number(geo.y) || 0;
  const fx = x + cos * L;
  const fy = y + sin * L;
  return [x + nx, y + ny, fx + nx, fy + ny, fx - nx, fy - ny, x - nx, y - ny];
}

/** Os pontos (px) do polígono de um CONE (setor circular). */
export function pontosDoCone(geo, scene = null) {
  const x = Number(geo.x) || 0;
  const y = Number(geo.y) || 0;
  const L = px(geo.distance, scene);
  const dir = ((Number(geo.direction) || 0) * Math.PI) / 180;
  const meia = (((Number(geo.angle) || 45) * Math.PI) / 180) / 2;
  const pts = [x, y];
  for (let i = 0; i <= LADOS_DO_ARCO; i++) {
    const a = dir - meia + (2 * meia * i) / LADOS_DO_ARCO;
    pts.push(x + Math.cos(a) * L, y + Math.sin(a) * L);
  }
  return pts;
}

/**
 * A geometria do template virada forma de region.
 *
 * O círculo é círculo de verdade (a region tem esse tipo). Linha e cone
 * viram POLÍGONO calculado por nós, e não os tipos "line"/"cone" novos do
 * V14 de propósito: o polígono é exatamente a mesma conta que a mira dos
 * alvos já faz, então o desenho e quem é atingido não podem divergir.
 */
export function formaDeRegion(geo, scene = null) {
  const t = geo?.t || "circle";
  if (t === "cone") return { type: "polygon", points: pontosDoCone(geo, scene) };
  if (t === "ray" || t === "line") return { type: "polygon", points: pontosDaLinha(geo, scene) };
  if (t === "polygon" && Array.isArray(geo.points)) return { type: "polygon", points: geo.points.slice() };
  return { type: "circle", x: Number(geo?.x) || 0, y: Number(geo?.y) || 0, radius: px(geo?.distance, scene) };
}

/** A geometria embutida nos dados de criação no formato template. */
function geoDeDados(dados) {
  return {
    t: dados.t || "circle",
    x: Number(dados.x) || 0,
    y: Number(dados.y) || 0,
    distance: Number(dados.distance) || 0,
    direction: Number(dados.direction) || 0,
    angle: Number(dados.angle) || 0,
    width: Number(dados.width) || 0,
  };
}

/**
 * O CENTRO de um token, pela posição do DOCUMENTO.
 *
 * Nunca pela do desenho. `tokenDoc.object` é o token na tela, e durante um
 * movimento ele está ANIMANDO: por meio segundo ele continua lá atrás, no
 * ponto de partida, enquanto o documento já está no destino desde o primeiro
 * instante. Perguntar ao desenho é ver o token onde ele não está mais — e era
 * assim que um alvo recém-entrado numa aura era considerado fora dela: o
 * gatilho de entrada olhava o documento e disparava, e o empurrão, meio
 * segundo depois, olhava o desenho e respondia "já estava fora".
 *
 * O centro também não é "o canto mais meia largura": num grid hexagonal, o
 * centro de um token grande é o centroide do hexágono. Por isso a conta do
 * próprio Foundry (`TokenDocument#getCenterPoint`, do V13) vem primeiro, e a
 * conta à mão fica de reserva.
 *
 * @param {object} tokenLike  um TokenDocument ou o Token desenhado
 * @returns {{x:number,y:number,elevation:number}|null}
 */
export function centroDeToken(tokenLike) {
  const doc = tokenLike?.document ?? tokenLike;
  if (!doc) return null;
  const pos = { x: Number(doc.x) || 0, y: Number(doc.y) || 0 };
  const elevation = Number(doc.elevation) || 0;
  try {
    const c = doc.getCenterPoint?.(pos);
    if (Number.isFinite(c?.x) && Number.isFinite(c?.y)) {
      return { x: c.x, y: c.y, elevation: Number.isFinite(c.elevation) ? c.elevation : elevation };
    }
  } catch (e) { /* cai na conta à mão */ }
  if (!Number.isFinite(Number(doc.x))) return null;
  const gs = gridSize(doc.parent);
  return {
    x: pos.x + ((Number(doc.width) || 1) * gs) / 2,
    y: pos.y + ((Number(doc.height) || 1) * gs) / 2,
    elevation,
  };
}

/** As formas que o sistema cria. Destas, a conta é nossa. */
const NOSSAS_FORMAS = ["circle", "cone", "ray", "line"];

/**
 * Um ponto está dentro da área?
 *
 * A conta é NOSSA para as formas que o sistema cria — círculo, cone e linha.
 * É de propósito: é a mesma conta que escolhe os alvos na hora de ativar a
 * área (targetTokensInCircle/Cone/Ray), então quem a área pega ao nascer e
 * quem ela continua pegando depois nunca podem divergir.
 *
 * Perguntar à region parecia mais certo e custou caro: o `testPoint` do V14
 * espera um ponto COM elevação (`{x, y, elevation}`), e chamado sem ela
 * respondia "fora" para todo mundo, sempre. A área funcionava ao ser ativada
 * — esse caminho usa a mira, que nunca passou por aqui — e nunca mais
 * disparava: nem ao alguém entrar, nem no começo do turno de quem estava
 * dentro. A barreira e a anti-magia caíam pelo mesmo buraco.
 *
 * A region só decide quando a forma NÃO é nossa (uma region desenhada à mão
 * pelo Mestre), e aí o ponto vai com elevação, servindo as duas assinaturas
 * que o `testPoint` já teve.
 *
 * O preço: um buraco que o Mestre recorte numa área nossa não é respeitado
 * aqui, porque a conta olha a forma que gravamos, não a que ficou no mapa.
 *
 * @param {object} doc        a área
 * @param {{x,y,elevation?}} ponto
 * @param {number|null} elevacao  elevação de quem está sendo testado
 */
export function pontoNaArea(doc, ponto, elevacao = null) {
  if (!doc || !ponto) return false;
  const g = geometriaDe(doc);
  if (g && NOSSAS_FORMAS.includes(g.t)) return pontoNaGeometria(g, ponto);
  if (typeof doc.testPoint === "function") {
    const alt = Number.isFinite(elevacao) ? Number(elevacao)
      : (Number.isFinite(ponto.elevation) ? Number(ponto.elevation) : 0);
    try { return !!doc.testPoint({ x: ponto.x, y: ponto.y, elevation: alt }, alt); }
    catch (e) { /* cai na conta à mão */ }
  }
  return g ? pontoNaGeometria(g, ponto) : false;
}

/** A conta à mão de "está dentro", nas três formas. */
export function pontoNaGeometria(g, ponto) {
  if (!g || !ponto) return false;
  const dx = ponto.x - g.x;
  const dy = ponto.y - g.y;
  if (g.t === "cone") {
    const L = px(g.distance);
    const dist = Math.hypot(dx, dy);
    if (dist > L + 0.5) return false;
    if (dist === 0) return true;
    const dir = ((Number(g.direction) || 0) * Math.PI) / 180;
    const meia = (((Number(g.angle) || 45) * Math.PI) / 180) / 2;
    let delta = Math.atan2(dy, dx) - dir;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    return Math.abs(delta) <= meia;
  }
  if (g.t === "ray" || g.t === "line") {
    const rad = ((Number(g.direction) || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const aoLongo = dx * cos + dy * sin;
    if (aoLongo < 0 || aoLongo > px(g.distance) + 0.5) return false;
    return Math.abs(-dx * sin + dy * cos) <= px(g.width) / 2 + 0.5;
  }
  return Math.hypot(dx, dy) <= px(g.distance) + 0.5;
}

/* ------------------------------------------------------------------ */
/*  Criar, atualizar, apagar                                           */
/* ------------------------------------------------------------------ */

/**
 * Dados de template → dados de region.
 *
 * A visibilidade vai em ALWAYS porque um template era visível para todo
 * mundo: uma region nasce só para o Mestre, e uma área que o jogador não vê
 * não é a área que o sistema promete.
 */
export function dadosDeRegion(dados, scene = null) {
  const lig = foundry.utils.deepClone(dados.flags?.[AREA_SCOPE] || {});
  const geo = geoDeDados(dados);
  lig.geo = geo;
  const outrasFlags = { ...(dados.flags || {}) };
  delete outrasFlags[AREA_SCOPE];
  const sempre = globalThis.CONST?.REGION_VISIBILITY?.ALWAYS ?? 2;
  const out = {
    name: String(lig.emanation?.actionLabel || "Área").slice(0, 60) || "Área",
    color: corHex(dados.fillColor),
    shapes: [formaDeRegion(geo, scene)],
    visibility: sempre,
    flags: { ...outrasFlags, [AREA_SCOPE]: lig },
  };
  if (dados._id) out._id = dados._id;
  return out;
}

/**
 * Cria áreas na cena. Recebe e devolve sempre no formato do template.
 * @returns {Promise<Array>} os documentos criados
 */
export async function criarAreas(scene, lista, { semRele = false } = {}) {
  const sc = scene || globalThis.canvas?.scene;
  if (!sc || !lista?.length) return [];
  const regions = usaRegions(sc);
  const dados = regions ? lista.map((d) => dadosDeRegion(d, sc)) : lista;
  try {
    const criados = await sc.createEmbeddedDocuments(regions ? DOC_V14 : DOC_V13, dados);
    return Array.isArray(criados) ? criados : [criados].filter(Boolean);
  } catch (e) {
    // SEM PERMISSÃO PARA CRIAR: no V14 as Regions podem exigir mais do que os
    // templates exigiam, e um jogador conjurando uma área esbarraria nisso.
    // Aí quem cria é o Mestre, pelo relé — a área do jogador não pode
    // depender de o jogador poder desenhar regions.
    if (!semRele && !globalThis.game?.user?.isGM) {
      try {
        const { criarAreasAsGM } = await import("./gm-proxy.mjs");
        const r = await criarAreasAsGM({ sceneId: sc.id, dados });
        // O documento criado pelo Mestre pode ainda não ter chegado neste
        // cliente: o id já serve para quem só precisa dele.
        return (r?.ids || []).map((id) => areaPorId(sc, id) || { id });
      } catch (e2) {
        console.warn("Ligeia | o Mestre não conseguiu criar a área:", e2);
      }
    }
    console.warn("Ligeia | falha ao criar a área:", e);
    return [];
  }
}

/**
 * Traduz UMA atualização no formato template para o formato region.
 *
 * Mexer em x/y/distance quer dizer mexer na forma, e a forma da region é
 * recalculada a partir da geometria atual com o que mudou por cima — é assim
 * que a aura passa a ser MOVIDA em vez de refeita.
 */
export function atualizacaoDeRegion(doc, mudanca, scene = null) {
  const out = {};
  for (const [k, v] of Object.entries(mudanca)) {
    if (["x", "y", "distance", "direction", "angle", "width", "t"].includes(k)) continue;
    if (k === "fillColor") { out.color = corHex(v); continue; }
    out[k] = v;
  }
  const mexeNaForma = ["x", "y", "distance", "direction", "angle", "width", "t"]
    .some((k) => Object.prototype.hasOwnProperty.call(mudanca, k));
  if (mexeNaForma) {
    const g = { ...(geometriaDe(doc) || {}) };
    for (const k of ["x", "y", "distance", "direction", "angle", "width", "t"]) {
      if (Object.prototype.hasOwnProperty.call(mudanca, k)) g[k] = mudanca[k];
    }
    out.shapes = [formaDeRegion(g, scene)];
    // A flag `geo` anda junto, senão o cone vira polígono sem memória.
    out[`flags.${AREA_SCOPE}.geo`] = g;
  }
  return out;
}

/** Atualiza áreas. Cada entrada traz `_id` e campos no formato template. */
export async function atualizarAreas(scene, updates) {
  const sc = scene || globalThis.canvas?.scene;
  if (!sc || !updates?.length) return;
  const regions = usaRegions(sc);
  let lista = updates;
  if (regions) {
    lista = updates.map((u) => {
      const { _id, ...resto } = u;
      const doc = areaPorId(sc, _id);
      return { _id, ...atualizacaoDeRegion(doc, resto, sc) };
    });
  }
  try { await sc.updateEmbeddedDocuments(regions ? DOC_V14 : DOC_V13, lista); }
  catch (e) { console.warn("Ligeia | falha ao atualizar a área:", e); }
}

/** Move uma área para um novo centro (usado pelas auras que seguem o token). */
export async function moverAreas(scene, movimentos) {
  if (!movimentos?.length) return;
  await atualizarAreas(scene, movimentos.map((m) => ({ _id: m.id, x: m.x, y: m.y })));
}

/** Apaga áreas, engolindo erro de permissão. */
export async function apagarAreas(scene, ids) {
  const sc = scene || globalThis.canvas?.scene;
  const limpos = (ids || []).filter(Boolean);
  if (!sc || !limpos.length) return;
  try { await sc.deleteEmbeddedDocuments(nomeDoDocumento(sc), limpos); }
  catch (e) { console.warn("Ligeia | falha ao remover a área:", e); }
}

/**
 * Apaga áreas deixando o erro subir. Para quem precisa saber que falhou
 * (o proxy do Mestre responde ao jogador com base nisso).
 */
export async function apagarAreasEstrito(scene, ids) {
  const sc = scene || globalThis.canvas?.scene;
  const limpos = (ids || []).filter(Boolean);
  if (!sc || !limpos.length) return;
  await sc.deleteEmbeddedDocuments(nomeDoDocumento(sc), limpos);
}

/* ------------------------------------------------------------------ */
/*  Empurrar para fora                                                 */
/* ------------------------------------------------------------------ */

/**
 * O ponto, fora da área, mais perto de onde o token está.
 *
 * Num círculo é o raio: sai pela reta que liga o centro a ele. Num cone ou
 * numa linha, a saída é pelo lado mais curto, e por isso o caminho é
 * procurado em volta — anda-se em oito direções, um passo de cada vez, e
 * fica a primeira que puser o token do lado de fora. Quem está exatamente no
 * centro de um círculo não tem direção de saída: vai para a direita, que é
 * tão arbitrário quanto qualquer outra e melhor do que não sair.
 *
 * @param {object} doc        a área
 * @param {{x,y}} de          onde o token está (centro, px)
 * @param {number} margemPx   quanto além da borda ele deve parar
 * @returns {{x:number,y:number}|null}  null = já está fora
 */
export function pontoForaDaArea(doc, de, margemPx = 0) {
  if (!doc || !de) return null;
  if (!pontoNaArea(doc, de)) return null;
  const g = geometriaDe(doc);
  if (!g) return null;

  // Círculo: a saída é a própria reta do centro para fora.
  if (!g.t || g.t === "circle") {
    const dx = de.x - g.x;
    const dy = de.y - g.y;
    const len = Math.hypot(dx, dy);
    const alvo = px(g.distance) + margemPx + 1;
    if (len < 0.001) return { x: g.x + alvo, y: g.y };
    return { x: g.x + (dx / len) * alvo, y: g.y + (dy / len) * alvo };
  }

  // Cone e linha: procura a saída mais curta em volta.
  const passo = Math.max(8, gridSize() / 4);
  const limite = px(g.distance) * 2 + margemPx + passo;
  for (let d = passo; d <= limite; d += passo) {
    let melhor = null;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const p = { x: de.x + Math.cos(a) * d, y: de.y + Math.sin(a) * d };
      if (pontoNaArea(doc, p)) continue;
      // Com a margem pedida, o ponto precisa estar fora COM folga.
      if (margemPx > 0) {
        const extra = { x: de.x + Math.cos(a) * (d + margemPx), y: de.y + Math.sin(a) * (d + margemPx) };
        if (pontoNaArea(doc, extra)) continue;
        melhor = extra;
      } else {
        melhor = p;
      }
      break;
    }
    if (melhor) return melhor;
  }
  return null;
}
