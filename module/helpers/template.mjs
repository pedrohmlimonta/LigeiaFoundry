/**
 * Templates de medição (área/aura) para ações do Ligeia.
 *
 * - Área: posicionamento INTERATIVO de um círculo (raio da ação) no canvas;
 *   o jogador move o mouse e clica para confirmar (clique direito cancela).
 * - Aura: círculo centrado automaticamente no token do personagem.
 *
 * Após posicionar, os tokens cujo centro está dentro do círculo são mirados
 * automaticamente (viram alvos de game.user), para a ação resolver sobre eles.
 * O filtro de alvos da ação (só aliados/só inimigos — incluindo o override
 * por efeito e a checkbox "Inimigo" dos NPCs) é aplicado JÁ NA MIRA VISUAL,
 * para os marcadores no mapa espelharem exatamente quem será afetado.
 *
 * Toda a interação com o canvas é embrulhada em try/catch pelo chamador, de
 * modo que, se a API divergir nesta build, a rolagem ainda acontece.
 *
 * V13 E V14: onde a área é GRAVADA (Region no V14, MeasuredTemplate no V13)
 * é assunto de areas.mjs; como ela é DESENHADA enquanto o jogador a
 * posiciona é assunto de area-preview.mjs. Aqui ficou só a interação — mover
 * o mouse, conferir alcance, confirmar, mirar quem ficou dentro.
 */

import { metersToPx } from "./movement.mjs";
import { passesAreaFilter } from "./dice.mjs";
import { areaFilterOverrideFor, resolveEffectValue, actionIndexOf, durationFrom } from "./effects.mjs";
import { criarAreas, areaPorId, apagarAreas, centroDeToken } from "./areas.mjs";
import { PreviaDeArea } from "./area-preview.mjs";

/**
 * Mira automaticamente os tokens dentro de um círculo (centro em pixels,
 * raio em metros/unidades do grid). Se `filterFn(actor)` for fornecido,
 * apenas os tokens que passam no filtro são mirados (e devolvidos).
 * @returns {Actor[]} os atores dos tokens mirados
 */
export function targetTokensInCircle(cx, cy, radiusUnits, filterFn = null) {
  try {
    const grid = canvas.grid;
    const radiusPx = (radiusUnits / grid.distance) * grid.size;
    let inside = [];
    for (const tk of canvas.tokens.placeables) {
      // Pelo documento: a mira e o teste de "está dentro" precisam olhar o
      // token no mesmo lugar, senão divergem no meio de um movimento.
      const c = centroDeToken(tk);
      if (c && Math.hypot(c.x - cx, c.y - cy) <= radiusPx) inside.push(tk);
    }
    // Filtro de alvos (só aliados/só inimigos): aplicado ANTES da mira
    // visual, para que os marcadores no mapa espelhem exatamente quem a
    // ação vai afetar. NPCs contam como inimigos/aliados pela checkbox
    // "Inimigo" da ficha (via passesAreaFilter, no chamador).
    if (typeof filterFn === "function") {
      inside = inside.filter((tk) => tk.actor && filterFn(tk.actor));
    }
    // Mira visualmente (highlight) os tokens dentro do círculo. Usamos
    // Token#setTarget porque game.user.updateTokenTargets não existe em
    // todas as builds do V13.
    const insideSet = new Set(inside.map((t) => t.id));
    for (const tk of canvas.tokens.placeables) {
      const shouldTarget = insideSet.has(tk.id);
      const isTargeted = tk.targeted?.has?.(game.user);
      if (shouldTarget && !isTargeted) {
        tk.setTarget(true, { user: game.user, releaseOthers: false, groupSelection: true });
      } else if (!shouldTarget && isTargeted) {
        tk.setTarget(false, { user: game.user, releaseOthers: false, groupSelection: true });
      }
    }
    // Devolve os ATORES de dentro (fonte de verdade para resolver a ação,
    // evitando corrida com a atualização assíncrona de game.user.targets).
    return inside.map((t) => t.actor).filter(Boolean);
  } catch (e) {
    console.warn("Ligeia | falha ao mirar tokens na área:", e);
    return [];
  }
}

/** Cria os dados base de um template circular.
 *  Se `persistFlags` for fornecido, a área é PERSISTENTE (emanação): não é
 *  transitória e carrega os metadados para refazer a rolagem por turno.
 */
function circleData(radius, x, y, persistFlags = null, followTokenId = null) {
  const lig = persistFlags
    ? { transient: false, emanation: persistFlags }
    : { transient: true };
  // AURA: guarda o token de origem para que a área ACOMPANHE o token quando
  // ele se mover (vale tanto para auras simples quanto para emanações).
  if (followTokenId) lig.follow = followTokenId;
  return {
    t: "circle",
    user: game.user.id,
    distance: radius,
    direction: 0,
    x: x ?? 0,
    y: y ?? 0,
    fillColor: game.user.color || "#ff0000",
    flags: { "ligeia-rpg": lig },
  };
}

/**
 * Remove a área TEMPORÁRIA (não-emanação) alguns segundos após a ação, para
 * o círculo não ficar marcado no mapa (e, no caso das auras, não seguir o
 * token para sempre). Emanações contínuas são preservadas — elas têm o
 * próprio ciclo de vida (duração em rodadas / fim de cena).
 * @param {string} templateId
 * @param {Scene} [scene]
 * @param {number} [delayMs] tempo que a área fica visível após resolver
 */
export function scheduleTransientCleanup(templateId, scene = null, delayMs = 3000) {
  if (!templateId) return;
  const sc = scene || canvas?.scene;
  if (!sc) return;
  setTimeout(async () => {
    try {
      const tpl = areaPorId(sc, templateId);
      if (!tpl) return;
      const lig = tpl.getFlag?.("ligeia-rpg") ?? tpl.flags?.["ligeia-rpg"];
      if (lig?.transient === false || lig?.emanation) return; // emanação: mantém
      await apagarAreas(sc, [templateId]);
    } catch (e) {
      console.warn("Ligeia | falha ao remover a área temporária:", e);
    }
  }, Math.max(0, delayMs));
}

/**
 * Monta os metadados de emanação gravados na flag do template, usados para
 * refazer a rolagem da ação a cada início de turno de quem está dentro.
 */
function buildEmanationFlags(actor, item, action) {
  const token = actor.getActiveTokens?.(true)?.[0] || actor.getActiveTokens?.()?.[0];
  return {
    actorUuid: actor.uuid,
    itemUuid: item?.uuid || null,
    actionLabel: action.label || "",
    // Índice da ação dentro do item (para reencontrá-la na execução por turno).
    actionIndex: actionIndexOf(item, action),
    isAura: action.targetMode === "aura",
    sourceTokenId: token?.id || null,
    affectsSelf: !!action.persistAffectsSelf,
    // Se true, refaz a rolagem de ataque a cada disparo (não congela). Vale
    // também para a barreira: com isto ligado, cada ataque que chega exige
    // uma rolagem nova de quem a ergueu.
    rerollAttack: !!action.persistRerollAttack,
    // BARREIRA: a área fica entre o golpe e quem está dentro dela, e as três
    // caixas dizem quem ela defende (ver helpers/area-barrier.mjs).
    isBarrier: !!action.isBarrier,
    barrierAll: !!action.barrierAll,
    barrierAllies: !!action.barrierAllies,
    barrierEnemies: !!action.barrierEnemies,
    // Gatilho: "turn" (início do turno dentro), "enter" (ao entrar) ou "both".
    trigger: action.persistTrigger || "both",
    // SUSTENTAÇÃO: ação cobrada de quem criou a área, a cada turno dela,
    // para a área continuar de pé ("none" = se mantém sozinha).
    sustain: action.persistSustain && action.persistSustain !== "none"
      ? action.persistSustain : "",
    radius: resolveEffectValue(action.area, actor),
    // Total do ataque rolado na CRIAÇÃO (congelado). Preenchido logo após a
    // primeira rolagem; usado como CD das defesas por turno. null = ainda não
    // rolado (ou ação sem ataque).
    attackTotal: null,
    // Duração: o modo diz onde ela conta. Rodadas descem a cada rodada do
    // combate; hora, dia, semana, mês e ano vencem no relógio do mundo;
    // cena e permanente não vencem sozinhas.
    ...(() => {
      const d = durationFrom(action.persistDurationMode, resolveEffectValue(action.persistRounds, actor));
      // Quantidade 0 em rodadas é o velho "até o fim da cena".
      const semConta = d.mode === "rounds" && resolveEffectValue(action.persistRounds, actor) <= 0;
      return { durMode: semConta ? "scene" : d.mode, until: d.until };
    })(),
    rounds: resolveEffectValue(action.persistRounds, actor),
    // Rodada do combate em que foi criada (para expiração).
    createdRound: game.combat?.round ?? null,
    remaining: resolveEffectValue(action.persistRounds, actor),
  };
}

/**
 * AURA: cria um círculo centrado no token do ator (sem posicionamento).
 * @returns {MeasuredTemplateDocument|null}
 */
export async function placeAuraTemplate(actor, radius, persistFlags = null, filterFn = null) {
  const token = actor.getActiveTokens?.(true)?.[0] || actor.getActiveTokens?.()?.[0];
  if (!token) {
    ui.notifications?.warn("O personagem precisa de um token na cena para a aura.");
    return null;
  }
  // A aura nasce centrada no token e passa a segui-lo (flag "follow").
  const data = circleData(radius, token.center.x, token.center.y, persistFlags, token.id);
  const created = await criarAreas(canvas.scene, [data]);
  // Mira e devolve os atores dentro da aura (já passando pelo filtro)
  const actors = targetTokensInCircle(token.center.x, token.center.y, radius, filterFn);
  return { actors, templateId: created?.[0]?.id || null };
}

/**
 * ÁREA: posicionamento interativo de um círculo. Resolve com o template
 * criado, ou null se cancelado.
 * @returns {Promise<MeasuredTemplateDocument|null>}
 */
/**
 * Um ponto SORTEADO dentro de um alcance, a partir de uma origem.
 *
 * O sorteio é por área, não por raio: tirar um raio uniforme amontoaria os
 * resultados no centro, porque há muito mais chão longe do que perto. A raiz
 * do acaso corrige isso e espalha o ponto por igual.
 *
 * @param {{x:number,y:number}} origem
 * @param {number} maxPx  alcance em pixels (0 ou menos: devolve a origem)
 */
export function pontoAleatorio(origem, maxPx) {
  const o = origem || { x: 0, y: 0 };
  if (!(maxPx > 0)) return { x: o.x, y: o.y };
  const ang = Math.random() * Math.PI * 2;
  const r = maxPx * Math.sqrt(Math.random());
  return { x: Math.round(o.x + Math.cos(ang) * r), y: Math.round(o.y + Math.sin(ang) * r) };
}

/**
 * Coloca a área num ponto JÁ ESCOLHIDO, sem preview nem clique.
 *
 * É o caminho das ações sorteadas: ninguém mira, a forma cai onde o acaso
 * mandou. Fora isso faz o mesmo que a colocação à mão — cria o template e
 * devolve quem ficou dentro.
 */
export async function placeAreaTemplateAt(actor, radius, persistFlags, filterFn, ponto) {
  const dados = circleData(radius, ponto.x, ponto.y, persistFlags);
  const criado = await criarAreas(canvas?.scene, [dados]);
  return {
    ok: true,
    actors: targetTokensInCircle(ponto.x, ponto.y, radius, filterFn),
    templateId: criado?.[0]?.id || null,
  };
}

export async function placeAreaTemplate(actor, radius, persistFlags = null, filterFn = null, maxRange = 0) {
  if (!canvas?.scene) return { ok: false, actors: [] };

  // Começa perto do token do ator, se houver
  const token = actor.getActiveTokens?.(true)?.[0];
  const start = token ? { x: token.center.x, y: token.center.y } : { x: 0, y: 0 };

  const BORDA_OK = "#ffffff";
  const BORDA_FORA = "#ff4444";
  const previa = new PreviaDeArea(
    { t: "circle", x: start.x, y: start.y, distance: radius },
    { preenchimento: game.user.color?.css ?? game.user.color ?? "#ff0000", borda: BORDA_OK },
  );
  previa.desenhar();
  const camada = previa.camada;

  return new Promise((resolve) => {
    let finished = false;
    let lastMove = 0;
    let lastInRange = true;
    let ponto = { x: start.x, y: start.y };

    const getPoint = (event) => {
      // Compatibilidade entre versões de PIXI/Foundry
      if (camada && typeof event.getLocalPosition === "function") return event.getLocalPosition(camada);
      if (camada && event.data?.getLocalPosition) return event.data.getLocalPosition(camada);
      return ponto;
    };

    const snap = (pt) => {
      try {
        const mode = CONST.GRID_SNAPPING_MODES?.CENTER ?? 0;
        return canvas.grid.getSnappedPoint
          ? canvas.grid.getSnappedPoint({ x: pt.x, y: pt.y }, { mode })
          : pt;
      } catch (e) {
        return pt;
      }
    };

    // Distância (em metros do grid) do centro do token do conjurador até um
    // ponto do canvas — mesma conversão usada pela mira da área.
    const distFromCaster = (pt) => {
      const grid = canvas.grid;
      return Math.hypot(pt.x - token.center.x, pt.y - token.center.y) / grid.size * grid.distance;
    };

    const onMove = (event) => {
      if (finished) return;
      event.stopPropagation?.();
      const now = Date.now();
      if (now - lastMove < 20) return;
      lastMove = now;
      ponto = snap(getPoint(event));
      previa.mover(ponto.x, ponto.y);
      // Feedback de ALCANCE: borda vermelha quando o centro passa do limite.
      if (maxRange > 0 && token?.center) {
        try {
          const inRange = distFromCaster(ponto) <= maxRange + 0.001;
          if (inRange !== lastInRange) {
            lastInRange = inRange;
            previa.corDaBorda(inRange ? BORDA_OK : BORDA_FORA);
          }
        } catch (e) { /* cosmético — ignora */ }
      }
    };

    const cleanup = () => {
      finished = true;
      canvas.stage.off("mousemove", onMove);
      canvas.stage.off("mousedown", onConfirm);
      if (canvas.app?.view) canvas.app.view.oncontextmenu = null;
      previa.destruir();
    };

    const onConfirm = async (event) => {
      if (finished) return;
      event.stopPropagation?.();
      const pt = snap(getPoint(event));
      // ---- Checagem de ALCANCE do centro da área ----
      // O centro precisa estar a até maxRange metros do token do conjurador
      // (0 = ilimitado). Fora disso, a ação NÃO acontece — mesma regra do
      // alvo mirado fora de alcance.
      if (maxRange > 0 && token?.center) {
        const distM = distFromCaster(pt);
        if (distM > maxRange + 0.001) {
          cleanup();
          ui.notifications?.warn(
            `Fora de alcance: o centro da área está a ${distM.toFixed(1)}m — alcance máximo ${maxRange}m. A ação não foi executada.`,
          );
          resolve({ ok: false, actors: [] });
          return;
        }
      }
      cleanup();
      const criados = await criarAreas(canvas.scene, [circleData(radius, pt.x, pt.y, persistFlags)]);
      const actors = targetTokensInCircle(pt.x, pt.y, radius, filterFn);
      resolve({ ok: true, actors, templateId: criados?.[0]?.id || null });
    };

    const onCancel = (event) => {
      event.preventDefault?.();
      if (finished) return;
      cleanup();
      resolve({ ok: false, actors: [] }); // cancelado
    };

    canvas.stage.on("mousemove", onMove);
    canvas.stage.on("mousedown", onConfirm);
    if (canvas.app?.view) canvas.app.view.oncontextmenu = onCancel;
    ui.notifications?.info(
      maxRange > 0
        ? `Clique para posicionar a área — alcance máximo ${maxRange}m (botão direito cancela).`
        : "Clique para posicionar a área (botão direito cancela).",
    );
  });
}


/* ==================================================================== */
/*  FORMAS DIRECIONAIS: LINHA (ray) e CONE                              */
/*  Linha e cone partem do token de quem age; a mira define a direção.  */
/*  A "linha personalizada" é posicionada livremente (origem e rotação).*/
/* ==================================================================== */

/** Converte metros do grid para pixels. */
function toPx(units) {
  const grid = canvas.grid;
  return (Number(units) || 0) / grid.distance * grid.size;
}

/** Dados de um template de LINHA (ray). Comprimento/largura em metros. */
function rayData(length, width, x, y, direction, persistFlags = null, followTokenId = null) {
  const lig = persistFlags ? { transient: false, emanation: persistFlags } : { transient: true };
  if (followTokenId) lig.follow = followTokenId;
  return {
    t: "ray",
    user: game.user.id,
    x, y,
    direction: Number(direction) || 0,
    distance: Number(length) || 0,
    width: Number(width) || 0,
    fillColor: game.user.color?.css ?? game.user.color ?? "#ff9900",
    flags: { "ligeia-rpg": lig },
  };
}

/** Dados de um template de CONE. Comprimento em metros, ângulo em graus. */
function coneData(length, angle, x, y, direction, persistFlags = null, followTokenId = null) {
  const lig = persistFlags ? { transient: false, emanation: persistFlags } : { transient: true };
  if (followTokenId) lig.follow = followTokenId;
  return {
    t: "cone",
    user: game.user.id,
    x, y,
    direction: Number(direction) || 0,
    distance: Number(length) || 0,
    angle: Number(angle) || 45,
    fillColor: game.user.color?.css ?? game.user.color ?? "#ff9900",
    flags: { "ligeia-rpg": lig },
  };
}

/**
 * Mira os tokens dentro de uma LINHA: retângulo de comprimento x largura que
 * começa na origem e segue a direção informada.
 * @returns {Actor[]} atores mirados
 */
export function targetTokensInRay(ox, oy, directionDeg, length, width, filterFn = null, excluirId = null) {
  const lenPx = toPx(length);
  const widPx = toPx(width);
  const rad = (Number(directionDeg) || 0) * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return targetTokensWhere((c) => {
    const dx = c.x - ox;
    const dy = c.y - oy;
    const ao_longo = dx * cos + dy * sin;         // projeção na direção
    if (ao_longo < 0 || ao_longo > lenPx) return false;
    const lateral = -dx * sin + dy * cos;         // distância perpendicular
    return Math.abs(lateral) <= widPx / 2;
  }, filterFn, excluirId);
}

/**
 * Mira os tokens dentro de um CONE: setor circular de raio "length" e
 * abertura "angle" (graus), centrado na direção informada.
 * @returns {Actor[]} atores mirados
 */
export function targetTokensInCone(ox, oy, directionDeg, length, angleDeg, filterFn = null, excluirId = null) {
  const lenPx = toPx(length);
  const rad = (Number(directionDeg) || 0) * Math.PI / 180;
  const meia = ((Number(angleDeg) || 45) * Math.PI / 180) / 2;
  return targetTokensWhere((c) => {
    const dx = c.x - ox;
    const dy = c.y - oy;
    const dist = Math.hypot(dx, dy);
    if (dist > lenPx) return false;
    if (dist === 0) return true; // exatamente na origem
    let delta = Math.atan2(dy, dx) - rad;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    return Math.abs(delta) <= meia;
  }, filterFn, excluirId);
}

/**
 * Base comum: mira os tokens cujo centro satisfaz o teste geométrico e que
 * passam pelo filtro de alvos (só aliados / só inimigos).
 *
 * `excluirId` tira um token da mira custe o que custar — é por ele que o
 * CONE e a LINHA não pegam quem os lançou: as duas formas partem do token
 * de quem age, então o conjurador está sempre na origem e seria sempre
 * atingido. Uma área em volta de si (círculo) não usa isto: ali estar no
 * meio é o ponto, e quem decide é o "afeta também a fonte" da ação.
 */
function targetTokensWhere(dentro, filterFn = null, excluirId = null) {
  try {
    let alvos = canvas.tokens.placeables.filter((tk) => {
      const c = centroDeToken(tk);
      return !!c && dentro(c);
    });
    if (excluirId) alvos = alvos.filter((tk) => tk.id !== excluirId);
    if (typeof filterFn === "function") alvos = alvos.filter((tk) => tk.actor && filterFn(tk.actor));
    const ids = new Set(alvos.map((tk) => tk.id));
    for (const tk of canvas.tokens.placeables) {
      const querido = ids.has(tk.id);
      if (tk.targeted?.has?.(game.user) !== querido) tk.setTarget(querido, { user: game.user, releaseOthers: false, groupSelection: true });
    }
    return alvos.map((tk) => tk.actor).filter(Boolean);
  } catch (e) {
    console.warn("Ligeia | falha ao mirar tokens da forma:", e);
    return [];
  }
}

/**
 * Posiciona LINHA, CONE ou LINHA PERSONALIZADA e devolve os atores atingidos.
 *
 * spec = {
 *   kind: "ray" | "cone",
 *   length,            // comprimento em metros
 *   width,             // largura da linha (só ray)
 *   angle,             // abertura do cone em graus (só cone)
 *   rotation,          // direção inicial em graus
 *   freeOrigin,        // true = a origem é escolhida no mapa (linha custom)
 * }
 *
 * Da origem: a mira define a DIREÇÃO e o clique confirma.
 * Origem livre: o 1º clique fixa a origem, a mira gira a forma e o 2º clique
 * confirma (o botão direito cancela em qualquer fase).
 */
export async function placeShapeTemplate(actor, spec, persistFlags = null, filterFn = null, maxRange = 0) {
  if (!canvas?.scene) return { ok: true, actors: [], templateId: null };

  const token = actor.getActiveTokens?.(true)?.[0] || actor.getActiveTokens?.()?.[0];
  const centro = token?.center || { x: 0, y: 0 };
  const seguir = spec.freeOrigin ? null : token?.id;

  let origem = { x: centro.x, y: centro.y };
  let direcao = Number(spec.rotation) || 0;

  const montaDados = () => (spec.kind === "cone"
    ? coneData(spec.length, spec.angle, origem.x, origem.y, direcao, persistFlags, seguir)
    : rayData(spec.length, spec.width, origem.x, origem.y, direcao, persistFlags, seguir));

  const geoDaForma = () => (spec.kind === "cone"
    ? { t: "cone", x: origem.x, y: origem.y, distance: spec.length, angle: spec.angle, direction: direcao }
    : { t: "ray", x: origem.x, y: origem.y, distance: spec.length, width: spec.width, direction: direcao });

  const previa = new PreviaDeArea(geoDaForma(), {
    preenchimento: game.user.color?.css ?? game.user.color ?? "#ff9900",
    borda: "#ffffff",
  });
  previa.desenhar();
  const camada = previa.camada;

  const nomeForma = spec.kind === "cone" ? "cone" : "linha";

  return new Promise((resolve) => {
    let finished = false;
    let lastMove = 0;
    // Origem livre começa na fase 1 (posicionar); as demais já giram.
    let fase = spec.freeOrigin ? "posicao" : "direcao";

    const getPoint = (event) => {
      if (camada && typeof event.getLocalPosition === "function") return event.getLocalPosition(camada);
      if (camada && event.data?.getLocalPosition) return event.data.getLocalPosition(camada);
      return { x: origem.x, y: origem.y };
    };

    const snap = (pt) => {
      try {
        const m = CONST.GRID_SNAPPING_MODES?.CENTER ?? 0;
        return canvas.grid.getSnappedPoint ? canvas.grid.getSnappedPoint({ x: pt.x, y: pt.y }, { mode: m }) : pt;
      } catch (e) { return pt; }
    };

    const distDoConjurador = (pt) =>
      Math.hypot(pt.x - centro.x, pt.y - centro.y) / canvas.grid.size * canvas.grid.distance;

    const onMove = (event) => {
      if (finished) return;
      event.stopPropagation?.();
      const agora = Date.now();
      if (agora - lastMove < 20) return;
      lastMove = agora;
      const pt = getPoint(event);
      if (fase === "posicao") {
        origem = snap(pt);
        previa.mover(origem.x, origem.y);
      } else {
        const dx = pt.x - origem.x;
        const dy = pt.y - origem.y;
        if (dx || dy) {
          direcao = Math.atan2(dy, dx) * 180 / Math.PI;
          previa.girar(direcao);
        }
      }
    };

    const cleanup = () => {
      finished = true;
      canvas.stage.off("mousemove", onMove);
      canvas.stage.off("mousedown", onClick);
      if (canvas.app?.view) canvas.app.view.oncontextmenu = null;
      previa.destruir();
    };

    // O cone e a linha PARTEM do token de quem age: ele está na origem, e
    // estaria sempre dentro da própria forma. Fica de fora.
    const semOConjurador = token?.id || null;
    const mirar = (dados) => (spec.kind === "cone"
      ? targetTokensInCone(dados.x, dados.y, dados.direction, spec.length, spec.angle, filterFn, semOConjurador)
      : targetTokensInRay(dados.x, dados.y, dados.direction, spec.length, spec.width, filterFn, semOConjurador));

    const onClick = async (event) => {
      if (finished) return;
      event.stopPropagation?.();

      // Fase 1 (linha personalizada): fixa a origem e passa a girar.
      if (fase === "posicao") {
        const pt = snap(getPoint(event));
        if (maxRange > 0 && token?.center) {
          const d = distDoConjurador(pt);
          if (d > maxRange + 0.001) {
            cleanup();
            ui.notifications?.warn(`Fora de alcance: a origem está a ${d.toFixed(1)}m — alcance máximo ${maxRange}m. A ação não foi executada.`);
            resolve({ ok: false, actors: [] });
            return;
          }
        }
        origem = pt;
        previa.mover(origem.x, origem.y);
        fase = "direcao";
        ui.notifications?.info("Agora gire a linha e clique para confirmar (botão direito cancela).");
        return;
      }

      // Fase final: confirma a forma.
      const finalData = montaDados();
      cleanup();
      const criados = await criarAreas(canvas.scene, [finalData]);
      resolve({ ok: true, actors: mirar(finalData), templateId: criados?.[0]?.id || null });
    };

    const onCancel = (event) => {
      event.preventDefault?.();
      if (finished) return;
      cleanup();
      resolve({ ok: false, actors: [] });
    };

    canvas.stage.on("mousemove", onMove);
    canvas.stage.on("mousedown", onClick);
    if (canvas.app?.view) canvas.app.view.oncontextmenu = onCancel;
    ui.notifications?.info(
      fase === "posicao"
        ? "Clique para posicionar a origem da linha (botão direito cancela)."
        : `Mire a direção do ${nomeForma} e clique para confirmar (botão direito cancela).`,
    );
  });
}

/**
 * Ponto de entrada: posiciona o template apropriado para uma ação de
 * área/aura e devolve os atores afetados.
 *
 * @returns {Promise<{proceed: boolean, actors: Actor[]|null}>}
 *   proceed=false só quando o jogador cancela o posicionamento da área.
 *   actors=null quando o modo não é área/aura (use o targeting normal).
 */
export async function placeTemplateForAction(actor, item, action) {
  const mode = action.targetMode;
  const radius = resolveEffectValue(action.area, actor);
  const formas = ["line", "cone", "lineCustom"];
  if (mode !== "area" && mode !== "aura" && !formas.includes(mode)) return { proceed: true, actors: null };
  // Linha/cone usam o ALCANCE como comprimento; a linha personalizada usa a
  // "área" como comprimento.
  const comprimento = (mode === "line" || mode === "cone")
    ? resolveEffectValue(action.range, actor)
    : radius;
  if (formas.includes(mode) ? comprimento <= 0 : radius <= 0) return { proceed: true, actors: null };
  if (!canvas?.scene) return { proceed: true, actors: null };

  // Filtro de alvos EFETIVO (todos/só aliados/só inimigos): um efeito ativo
  // do tipo "Filtro de área" no conjurador sobrepõe o filtro configurado na
  // ação. Aliado/inimigo é decidido por passesAreaFilter — para NPCs, pela
  // checkbox "Inimigo" da ficha (marcada = inimigo; desmarcada = aliado).
  const effFilter = areaFilterOverrideFor(actor) || action.areaFilter || "all";
  const filterFn = effFilter === "all" ? null : (tActor) => passesAreaFilter(actor, tActor, effFilter);

  // Alcance da ação (fórmula resolvida com o conjurador): em ÁREA, limita a
  // distância máxima do CENTRO do círculo até o token (0 = ilimitado).
  const maxRange = resolveEffectValue(action.range, actor);

  // Se a ação cria emanação persistente, monta os metadados para gravar na
  // flag do template (usados para refazer a rolagem por turno).
  const persistFlags = action.persistArea ? buildEmanationFlags(actor, item, action) : null;

  // ALEATÓRIO: ninguém mira. A forma cai num ponto sorteado dentro do
  // alcance — e, sem alcance declarado, em cima do próprio conjurador.
  if (action.randomTarget && (mode === "area" || formas.includes(mode))) {
    const token = actor.getActiveTokens?.(true)?.[0] || actor.getActiveTokens?.()?.[0];
    const origem = token?.center || { x: 0, y: 0 };
    const ponto = pontoAleatorio(origem, maxRange > 0 ? metersToPx(maxRange) : 0);
    const raio = mode === "area" ? radius : comprimento;
    const res = await placeAreaTemplateAt(actor, raio, persistFlags, filterFn, ponto);
    ui.notifications?.info(`${action.label || item?.name || "Ação"}: área sorteada no mapa.`);
    return { proceed: res.ok, actors: res.actors || [], templateId: res?.templateId || null };
  }

  try {
    if (formas.includes(mode)) {
      const spec = {
        kind: mode === "cone" ? "cone" : "ray",
        length: comprimento,
        width: resolveEffectValue(action.lineWidth, actor) || 1.5,
        angle: resolveEffectValue(action.coneAngle, actor) || 45,
        rotation: resolveEffectValue(action.lineRotation, actor) || 0,
        freeOrigin: mode === "lineCustom",
      };
      // Só a linha personalizada tem a origem limitada pelo alcance; linha e
      // cone partem do próprio personagem.
      const limite = mode === "lineCustom" ? maxRange : 0;
      const res = await placeShapeTemplate(actor, spec, persistFlags, filterFn, limite);
      return { proceed: res.ok, actors: res.actors || [], templateId: res?.templateId || null };
    }
    if (mode === "aura") {
      const res = await placeAuraTemplate(actor, radius, persistFlags, filterFn);
      return { proceed: true, actors: (res?.actors) || [], templateId: res?.templateId || null };
    } else {
      const res = await placeAreaTemplate(actor, radius, persistFlags, filterFn, maxRange);
      return { proceed: res.ok, actors: res.actors || [], templateId: res?.templateId || null };
    }
  } catch (e) {
    console.warn("Ligeia | erro ao posicionar template; seguindo sem ele:", e);
    return { proceed: true, actors: null, templateId: null };
  }
}
