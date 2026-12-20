/**
 * VISÃO E LUZ
 * ===========================================================================
 * Três tipos de efeito mexem no que o personagem ENXERGA e no que ele ILUMINA:
 *
 *   Visão .............. alcance e modo de visão do token — visão no escuro,
 *                        visão sísmica, o que o mundo tiver registrado.
 *   Luz pessoal ........ o token vira uma tocha: raio total, raio médio, cor,
 *                        intensidade da cor e animação da chama.
 *   Impedir visão ...... uma complicação que PROÍBE um modo. Quem enxerga só
 *                        em preto e branco não pode usar a visão básica.
 *
 * A PILHA — manda o mais recente
 * ---------------------------------------------------------------------------
 * Visão e luz são duas pilhas independentes: uma tocha não apaga a visão no
 * escuro. Em cada uma vale a camada ATIVADA POR ÚLTIMO; quando ela sai, volta
 * a valer a anterior que ainda estiver de pé, e assim por diante até os
 * efeitos passivos, que ficam no fundo. Sem camada nenhuma, o token volta
 * exatamente à configuração que tinha antes de o sistema encostar nele —
 * guardada na flag `visionBase` do próprio token na primeira alteração.
 *
 * A ordem vem de um carimbo de tempo: `system.activeSince` nos itens ativáveis
 * (gravado na hora em que são ligados) e `appliedAt` nos efeitos aplicados.
 * Passivo não tem carimbo e vale 0, então nunca ganha de um ativo.
 *
 * O BLOQUEIO
 * ---------------------------------------------------------------------------
 * Uma camada cujo modo esteja proibido é PULADA inteira: a pilha continua
 * descendo até achar uma permitida. Se nem a configuração original do token
 * passa, usa-se o primeiro modo livre que o mundo oferecer.
 *
 * QUEM ESCREVE
 * ---------------------------------------------------------------------------
 * Mexer no token é escrita na cena, então um único cliente aplica: o Narrador
 * principal, ou o dono do ator quando não há Narrador conectado. É a mesma
 * regra da arte por ferimento (helpers/token-art.mjs), e serve para o mesmo:
 * não ter dois clientes gravando o mesmo update.
 *
 * A LUZ DE ÁREA
 * ---------------------------------------------------------------------------
 * Um efeito de luz marcado como "acender na área" não vai para o alvo: vira
 * uma luz de cena no CENTRO da área e um EFEITO na ficha de quem a acendeu.
 * É o efeito que a segura — enquanto ele estiver lá, a luz fica; quando sai,
 * por tempo, por dissipação ou pela mão de alguém, ela se apaga. O template
 * não entra nessa conta: a mancha dele some do mapa como a de qualquer área
 * e a tocha continua acesa no chão.
 *
 * Jogador não tem permissão para criar nem apagar luz de cena, então esses
 * pedidos passam pelo relé do Mestre (helpers/gm-proxy.mjs).
 */

import { effectIsActive, resolveEffectValue, durationFrom } from "./effects.mjs";
import { areaPorId, geometriaDe, apagarAreas } from "./areas.mjs";

/** Tipos de efeito tratados aqui. */
export const VISION_TYPES = new Set(["vision", "light", "visionBlock"]);

/** Alvo do efeito de visão que NÃO troca o modo (mexe só no alcance). */
export const VISION_KEEP = "keep";

/** Flag onde fica a configuração original do token. */
const FLAG = "ligeia-rpg";
const BASE_KEY = "visionBase";

/** Tipos de ator que têm token na cena. */
const ACTOR_TYPES = ["personagem", "npc", "veiculo"];

/** Nomes em português dos modos que o Foundry traz de fábrica. */
const MODO_PTBR = {
  basic: "Visão básica",
  darkvision: "Visão no escuro",
  monochromatic: "Monocromática",
  tremorsense: "Visão sísmica",
  lightAmplification: "Amplificação de luz",
  blindness: "Cegueira",
};

/** Nomes em português das animações de luz de fábrica. */
const ANIM_PTBR = {
  torch: "Tocha",
  flame: "Chama",
  pulse: "Pulsar",
  chroma: "Cromática",
  wave: "Onda",
  fog: "Névoa",
  sunburst: "Explosão solar",
  dome: "Domo",
  emanation: "Emanação",
  hexa: "Hexa",
  ghost: "Fantasma",
  energy: "Campo de energia",
  roiling: "Massa revolta",
  hole: "Buraco negro",
  vortex: "Vórtice",
  witchwave: "Onda bruxa",
  rainbowswirl: "Redemoinho arco-íris",
  radialrainbow: "Arco-íris radial",
  starlight: "Luz estelar",
  smokepatch: "Fumaça",
  grid: "Grade",
  fairy: "Luzes feéricas",
};

/** Traduz um rótulo do Foundry, que vem como chave de tradução. */
function rotulo(chave, padrao) {
  if (!chave) return padrao;
  const t = globalThis.game?.i18n?.localize?.(chave);
  return t && t !== chave ? t : padrao;
}

/**
 * Modos de visão que o mundo oferece — os do Foundry mais os que módulos
 * tenham registrado. Lido na hora, nunca fixo numa lista nossa.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.keep] inclui a opção "só alcance" no topo
 * @returns {Record<string,string>} id → rótulo
 */
export function visionModeChoices({ keep = true } = {}) {
  const out = {};
  if (keep) out[VISION_KEEP] = "— manter o modo atual (só o alcance)";
  const modos = globalThis.CONFIG?.Canvas?.visionModes || {};
  const ids = Object.keys(modos);
  if (!ids.length) {
    // Fora da mesa (testes, carregamento) ainda devolvemos algo utilizável.
    for (const [id, l] of Object.entries(MODO_PTBR)) out[id] = l;
    return out;
  }
  for (const id of ids) {
    const m = modos[id];
    // Modos internos não aparecem na ficha de token do Foundry; aqui também
    // não. A visão básica é exceção: é o padrão de todo token.
    if (m?.tokenConfig === false && id !== "basic") continue;
    out[id] = MODO_PTBR[id] || rotulo(m?.label, id);
  }
  return out;
}

/** O rótulo de um modo de visão, para texto corrido. */
export function visionModeLabel(id) {
  if (!id || id === VISION_KEEP) return "o modo atual";
  return visionModeChoices({ keep: false })[id] || id;
}

/** Nomes em português das animações de escuridão de fábrica. */
const ANIM_ESCURO_PTBR = {
  magicalGloom: "Penumbra mágica",
  roiling: "Massa revolta",
  hole: "Buraco negro",
};

/**
 * Animações que o mundo oferece. As de ESCURIDÃO vivem noutro registro: uma
 * animação de luz posta numa fonte negativa é simplesmente ignorada.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.dark] lista as de escuridão em vez das de luz
 * @returns {Record<string,string>} id → rótulo ("none" = sem animação)
 */
export function lightAnimChoices({ dark = false } = {}) {
  const out = { none: "Sem animação" };
  const anims = dark
    ? (globalThis.CONFIG?.Canvas?.darknessAnimations || {})
    : (globalThis.CONFIG?.Canvas?.lightAnimations || {});
  if (dark) {
    const ids = Object.keys(anims);
    if (!ids.length) {
      for (const [id, l] of Object.entries(ANIM_ESCURO_PTBR)) out[id] = l;
      return out;
    }
    for (const id of ids) out[id] = ANIM_ESCURO_PTBR[id] || rotulo(anims[id]?.label, id);
    return out;
  }
  const ids = Object.keys(anims);
  if (!ids.length) {
    for (const [id, l] of Object.entries(ANIM_PTBR)) out[id] = l;
    return out;
  }
  for (const id of ids) out[id] = ANIM_PTBR[id] || rotulo(anims[id]?.label, id);
  return out;
}

/* ======================================================================== */
/*  Leitura dos efeitos                                                     */
/* ======================================================================== */

/**
 * A configuração de luz guardada num efeito, já com as fórmulas resolvidas.
 *
 * @param {object} e      efeito (forma de system.effects)
 * @param {Actor} actor   de quem saem as @variáveis
 * @returns {{bright:number, dim:number, color:string, alpha:number,
 *            anim:string, speed:number, intensity:number}}
 */
export function lightSpecOf(e, actor) {
  const num = (raw, padrao) => {
    if (raw === "" || raw === null || raw === undefined) return padrao;
    const v = resolveEffectValue(raw, actor);
    return Number.isFinite(v) ? v : padrao;
  };
  const bright = Math.max(0, num(e?.value, 0));
  // Sem raio médio declarado, o médio acompanha o total: uma tocha ilumina
  // forte perto e fraco longe, e esse é o desenho que as pessoas esperam.
  const dim = Math.max(bright, num(e?.lightDim, bright));
  const anim = String(e?.target || "none");
  return {
    bright,
    dim,
    color: String(e?.lightColor || "").trim(),
    alpha: Math.max(0, Math.min(1, num(e?.lightAlpha, 0.5))),
    anim: anim === "none" ? "" : anim,
    speed: Math.max(0, Math.min(10, Math.round(num(e?.lightSpeed, 5)))),
    intensity: Math.max(1, Math.min(10, Math.round(num(e?.lightIntensity, 5)))),
    dark: !!e?.lightDark,
    priority: Math.max(0, Math.round(num(e?.lightPriority, 0))),
  };
}

/**
 * Todas as camadas de visão/luz ativas de um ator, da MAIS ANTIGA para a MAIS
 * RECENTE. Empate (dois passivos, por exemplo) mantém a ordem de coleta:
 * primeiro os itens, depois os efeitos aplicados — um buff que chegou vale
 * mais que um passivo que sempre esteve lá.
 *
 * @param {Actor} actor
 * @returns {Array<{kind:string, target:string, effect:object, stamp:number,
 *                  source:string}>}
 */
export function visionLayersOf(actor) {
  const out = [];
  const ler = (effect, stamp, source) => {
    if (!VISION_TYPES.has(effect?.type)) return;
    out.push({ kind: effect.type, target: String(effect.target || ""), effect, stamp, source });
  };

  for (const item of actor?.items || []) {
    // Passivo vive no fundo da pilha; ativável carrega a hora em que foi ligado.
    const stamp = item.system?.mode === "active" ? Number(item.system?.activeSince) || 0 : 0;
    for (const e of item.system?.effects || []) {
      if (!effectIsActive(item, e)) continue;
      ler(e, stamp, item.name);
    }
  }
  (actor?.system?.appliedEffects || []).forEach((ae, i) => {
    if (ae?.disabled) return;
    // Sem carimbo (ficha antiga, linha criada à mão), a posição na lista já é
    // a ordem de chegada: o que entrou depois está mais ao fim.
    const stamp = Number(ae?.appliedAt) || i + 1;
    for (const e of ae.effects || []) {
      if (e?.enabled === false) continue;
      ler(e, stamp, ae.label || "Efeito");
    }
  });

  out.sort((a, b) => a.stamp - b.stamp);
  return out;
}

/**
 * O que vale AGORA para este ator: qual camada de visão ganhou, qual de luz,
 * e quais modos estão proibidos.
 *
 * @param {Actor} actor
 * @returns {{layers:Array, blocked:Set<string>, vision:object|null,
 *            light:object|null, hasAny:boolean}}
 */
export function resolveVision(actor) {
  const layers = visionLayersOf(actor);
  const blocked = new Set();
  for (const c of layers) {
    if (c.kind === "visionBlock" && c.target && c.target !== VISION_KEEP) blocked.add(c.target);
  }
  let vision = null;
  let light = null;
  for (const c of layers) {
    // Camada cujo modo está proibido não vale: a pilha segue descendo.
    if (c.kind === "vision" && !(c.target !== VISION_KEEP && blocked.has(c.target))) vision = c;
    if (c.kind === "light") light = c;
  }
  return { layers, blocked, vision, light, hasAny: !!(vision || light || blocked.size) };
}

/* ======================================================================== */
/*  Aplicação no token                                                      */
/* ======================================================================== */

/** A configuração original do token, ou a atual quando ainda não foi guardada. */
function baseOf(tokenDoc) {
  const guardada = tokenDoc?.getFlag?.(FLAG, BASE_KEY) ?? tokenDoc?.flags?.[FLAG]?.[BASE_KEY];
  if (guardada) return guardada;
  const s = tokenDoc?.sight || {};
  const l = tokenDoc?.light || {};
  return {
    sight: {
      enabled: s.enabled !== false,
      range: s.range ?? 0,
      visionMode: s.visionMode || "basic",
      ...Object.fromEntries(SIGHT_LOOK.map((k) => [k, s[k] ?? null])),
    },
    light: {
      bright: Number(l.bright) || 0,
      dim: Number(l.dim) || 0,
      color: l.color || "",
      alpha: l.alpha ?? 0.5,
      negative: !!l.negative,
      priority: Number(l.priority) || 0,
      animation: {
        type: l.animation?.type || "",
        speed: l.animation?.speed ?? 5,
        intensity: l.animation?.intensity ?? 5,
      },
    },
  };
}

/**
 * As cinco regulagens de imagem que um modo de visão traz consigo. A ficha de
 * token do Foundry copia estes valores ao trocar o modo no seletor; sem isso
 * a visão no escuro fica com a aparência do modo anterior — vira visão no
 * escuro colorida, que não é visão no escuro nenhuma.
 */
const SIGHT_LOOK = ["color", "attenuation", "brightness", "saturation", "contrast"];

/** Os padrões de imagem de um modo, se o mundo os declarar. */
function lookOf(modeId) {
  const d = globalThis.CONFIG?.Canvas?.visionModes?.[modeId]?.vision?.defaults;
  if (!d || typeof d !== "object") return null;
  const out = {};
  for (const k of SIGHT_LOOK) if (d[k] !== undefined) out[k] = d[k];
  return Object.keys(out).length ? out : null;
}

/**
 * Um modo permitido para quem tem o seu proibido: o primeiro da lista do
 * mundo que não esteja bloqueado. Sem nenhum livre, devolve o que veio.
 */
function modoPermitido(desejado, blocked) {
  if (!blocked.has(desejado)) return desejado;
  for (const id of Object.keys(visionModeChoices({ keep: false }))) {
    if (!blocked.has(id)) return id;
  }
  return desejado;
}

/**
 * O que o token deveria estar mostrando agora, comparado com o que mostra.
 *
 * @param {Actor} actor
 * @param {TokenDocument} tokenDoc
 * @returns {{changes:object, base:object|null, limpar:boolean}}
 *          `changes` vazio = nada a fazer; `limpar` pede para esquecer a base.
 */
export function visionUpdateFor(actor, tokenDoc) {
  const { vision, light, blocked, hasAny } = resolveVision(actor);
  const base = baseOf(tokenDoc);
  const jaGuardada = !!(tokenDoc?.getFlag?.(FLAG, BASE_KEY) ?? tokenDoc?.flags?.[FLAG]?.[BASE_KEY]);

  // Sem efeito nenhum e sem base guardada: o sistema nunca encostou neste
  // token e não tem o que fazer. Com base guardada, é hora de devolvê-la.
  if (!hasAny && !jaGuardada) return { changes: {}, base: null, limpar: false };

  const alvo = {
    sight: { ...base.sight },
    light: {
      ...base.light,
      animation: { ...(base.light.animation || {}) },
    },
  };

  if (vision) {
    const spec = vision.effect;
    const alcance = spec?.value;
    // Valor em branco não mexe no alcance: dá para ter um efeito que só
    // troca o modo, e outro que só estica a vista.
    if (alcance !== "" && alcance !== null && alcance !== undefined) {
      const n = resolveEffectValue(alcance, actor);
      if (Number.isFinite(n)) alvo.sight.range = Math.max(0, n);
    }
    if (vision.target && vision.target !== VISION_KEEP) alvo.sight.visionMode = vision.target;
    alvo.sight.enabled = true;
  }
  // O bloqueio alcança até a configuração original do token: o personagem que
  // só enxerga em preto e branco não volta para a visão básica ao perder o
  // efeito que lhe deu outra coisa.
  alvo.sight.visionMode = modoPermitido(alvo.sight.visionMode, blocked);

  // Modo diferente do que o token tinha: a aparência vem junto.
  if (alvo.sight.visionMode !== (tokenDoc?.sight?.visionMode || "basic")) {
    const look = lookOf(alvo.sight.visionMode);
    if (look) Object.assign(alvo.sight, look);
  }

  if (light) {
    const l = lightSpecOf(light.effect, actor);
    alvo.light.bright = l.bright;
    alvo.light.dim = l.dim;
    alvo.light.color = l.color || null;
    alvo.light.alpha = l.alpha;
    alvo.light.negative = l.dark;
    alvo.light.priority = l.priority;
    alvo.light.animation = { type: l.anim || null, speed: l.speed, intensity: l.intensity };
  }

  // Só mandamos o que de fato mudou: update vazio não acorda a cena.
  const changes = {};
  const s = tokenDoc?.sight || {};
  if ((s.enabled !== false) !== alvo.sight.enabled) changes["sight.enabled"] = alvo.sight.enabled;
  if ((s.range ?? 0) !== alvo.sight.range) changes["sight.range"] = alvo.sight.range;
  if ((s.visionMode || "basic") !== alvo.sight.visionMode) changes["sight.visionMode"] = alvo.sight.visionMode;
  for (const k of SIGHT_LOOK) {
    if (alvo.sight[k] === undefined) continue;
    if ((s[k] ?? null) !== alvo.sight[k]) changes[`sight.${k}`] = alvo.sight[k];
  }

  const tl = tokenDoc?.light || {};
  const al = alvo.light;
  if ((Number(tl.bright) || 0) !== (Number(al.bright) || 0)) changes["light.bright"] = Number(al.bright) || 0;
  if ((Number(tl.dim) || 0) !== (Number(al.dim) || 0)) changes["light.dim"] = Number(al.dim) || 0;
  if ((tl.color || null) !== (al.color || null)) changes["light.color"] = al.color || null;
  if ((tl.alpha ?? 0.5) !== (al.alpha ?? 0.5)) changes["light.alpha"] = al.alpha ?? 0.5;
  if (!!tl.negative !== !!al.negative) changes["light.negative"] = !!al.negative;
  if ((Number(tl.priority) || 0) !== (Number(al.priority) || 0)) changes["light.priority"] = Number(al.priority) || 0;
  const ta = tl.animation || {};
  const aa = al.animation || {};
  if ((ta.type || null) !== (aa.type || null)) changes["light.animation.type"] = aa.type || null;
  if ((ta.speed ?? 5) !== (aa.speed ?? 5)) changes["light.animation.speed"] = aa.speed ?? 5;
  if ((ta.intensity ?? 5) !== (aa.intensity ?? 5)) changes["light.animation.intensity"] = aa.intensity ?? 5;

  // A base é gravada na PRIMEIRA alteração e some quando tudo é devolvido.
  const limpar = !hasAny && jaGuardada;
  const guardar = hasAny && !jaGuardada ? base : null;
  return { changes, base: guardar, limpar };
}

/** Este cliente é o responsável por escrever no token deste ator? */
function shouldApply(actor) {
  const activeGM = globalThis.game?.users?.activeGM;
  if (activeGM) return activeGM.isSelf === true || activeGM.id === globalThis.game?.user?.id;
  return !!actor?.isOwner;
}

/**
 * Acerta a visão e a luz de um token.
 * @param {TokenDocument} tokenDoc
 */
export async function syncVisionForToken(tokenDoc) {
  const actor = tokenDoc?.actor;
  if (!actor || !ACTOR_TYPES.includes(actor.type)) return;
  if (!shouldApply(actor)) return;
  const { changes, base, limpar } = visionUpdateFor(actor, tokenDoc);
  const update = { ...changes };
  if (base) update[`flags.${FLAG}.${BASE_KEY}`] = base;
  if (limpar) update[`flags.${FLAG}.-=${BASE_KEY}`] = null;
  if (!Object.keys(update).length) return;
  try {
    await tokenDoc.update(update);
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível ajustar a visão do token:", e);
  }
}

/** Acerta todos os tokens deste ator na cena atual. */
export async function syncVision(actor) {
  if (!actor || !ACTOR_TYPES.includes(actor.type)) return;
  for (const t of globalThis.canvas?.tokens?.placeables || []) {
    const mesmo = t.actor?.id === actor.id || t.document?.actorId === actor.id;
    if (!mesmo) continue;
    await syncVisionForToken(t.document);
  }
}

/** Reaplica em todos os tokens da cena (ao carregar, por exemplo). */
export async function syncAllVision() {
  const vistos = new Set();
  for (const t of globalThis.canvas?.tokens?.placeables || []) {
    const a = t.actor;
    if (!a || vistos.has(a.id)) continue;
    vistos.add(a.id);
    await syncVision(a);
  }
}

/* ======================================================================== */
/*  Luz de área                                                             */
/* ======================================================================== */

/**
 * Acende a luz de uma área recém-colocada, se a ação pedir.
 *
 * A luz nasce no CENTRO da área e passa a viver presa a um EFEITO na ficha
 * de quem a acendeu — não ao template. É o efeito que a segura: enquanto ele
 * estiver lá, a luz fica; quando sai, por tempo ou pela mão de alguém, ela se
 * apaga. Assim a mancha do template pode sumir do mapa na hora e a luz
 * continua, que é o que se quer de uma tocha largada no chão.
 *
 * @param {Actor} actor       quem conjurou (fonte das @variáveis e dono do vínculo)
 * @param {object} action     a ação que colocou a área
 * @param {string} templateId
 * @returns {Promise<{ids:string[], sceneId:string, fxId:string}|null>}
 */
export async function acenderLuzDeArea(actor, action, templateId, { magica = false } = {}) {
  if (!templateId || !actor) return null;
  const cena = globalThis.canvas?.scene;
  const tpl = areaPorId(cena, templateId);
  if (!tpl) return null;

  const luzes = (action?.appliesEffects || []).filter(
    (fx) => fx?.fxType === "light" && fx?.fxLightArea,
  );
  if (!luzes.length) return null;

  // O efeito que vai segurar as luzes nasce antes delas, para que a flag de
  // cada luz já aponte para ele.
  const fxId = foundry.utils.randomID();
  const centro = centroDaArea(tpl);
  const dados = luzes.map((fx) => {
    const spec = lightSpecOf({
      value: fx.fxValue,
      target: fx.fxTarget,
      lightDim: fx.fxLightDim,
      lightColor: fx.fxLightColor,
      lightAlpha: fx.fxLightAlpha,
      lightSpeed: fx.fxLightSpeed,
      lightIntensity: fx.fxLightIntensity,
      lightDark: fx.fxLightDark,
      lightPriority: fx.fxLightPriority,
    }, actor);
    return areaLightData(spec, centro.x, centro.y, fxId, actor.uuid, magica);
  }).filter((d) => d.config.bright > 0 || d.config.dim > 0);
  if (!dados.length) return null;

  let ids = [];
  try {
    if (globalThis.game?.user?.isGM) {
      const criadas = await cena.createEmbeddedDocuments("AmbientLight", dados);
      ids = criadas.map((l) => l.id);
    } else {
      // Jogador não cria luz de cena: o pedido passa pelo Mestre.
      const { criarLuzDeAreaAsGM } = await import("./gm-proxy.mjs");
      const res = await criarLuzDeAreaAsGM({ sceneId: cena.id, templateId, fxId, dados });
      ids = res?.ids || [];
    }
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível acender a luz da área:", e);
    return null;
  }
  if (!ids.length) return null;

  const primeira = luzes[0];
  const escura = !!primeira.fxLightDark;
  const dur = durationFrom(primeira.fxDurationMode || primeira.durationMode || "scene",
    Number(resolveEffectValue(primeira.fxDurationRounds ?? primeira.durationRounds ?? "0", actor)) || 0);
  const vinculo = {
    label: `${escura ? "Escuridão" : "Luz"} na área${action?.label ? `: ${action.label}` : ""}`,
    icon: escura ? "icons/svg/explosion.svg" : "icons/svg/light.svg",
    effects: [],
    disabled: false,
    fxId,
    appliedAt: Date.now(),
    source: actor.name || "",
    duration: { rounds: String(dur.rounds), remaining: dur.rounds, mode: dur.mode, until: dur.until },
    areaLights: { sceneId: cena.id, ids, magica: !!magica },
  };
  try {
    const lista = foundry.utils.deepClone(actor.system?.appliedEffects || []);
    lista.push(vinculo);
    await actor.update({ "system.appliedEffects": lista });
  } catch (e) {
    // Sem o vínculo a luz ficaria para sempre: melhor apagá-la e avisar.
    console.warn("Ligeia RPG | não foi possível criar o vínculo da luz:", e);
    await apagarLuzes(cena, ids);
    return null;
  }
  return { ids, sceneId: cena.id, fxId };
}

/**
 * Acende a luz de uma área e, se a área não tiver mais nada a fazer com
 * ninguém, tira a mancha dela do mapa.
 *
 * É o ponto único por onde os dois caminhos que colocam área passam: o da
 * ficha, quando se clica no botão da ação, e o das ações em cadeia.
 *
 * @returns {Promise<boolean>} se alguma luz foi acesa
 */
export async function acenderEArrumarArea(actor, action, templateId, { magica = false } = {}) {
  if (!templateId) return false;
  const acesa = await acenderLuzDeArea(actor, action, templateId, { magica });
  if (!acesa) return false;
  // A luz vive presa ao efeito na ficha, não ao template. Sem mais nada a
  // fazer com quem estiver dentro, a mancha sai do mapa na hora: o que
  // importa ver é a luz no chão, não o círculo por baixo dela.
  try {
    const { emanationHasTurnContent } = await import("./emanation.mjs");
    const semLuz = {
      ...action,
      appliesEffects: (action.appliesEffects || []).filter(
        (fx) => !(fx?.fxType === "light" && fx?.fxLightArea),
      ),
    };
    if (!emanationHasTurnContent(semLuz)) {
      await apagarAreas(globalThis.canvas?.scene, [templateId]);
    }
  } catch (e) {
    // Sem permissão para apagar: a mancha fica, e a luz não depende dela.
  }
  return true;
}

/**
 * O centro de um template.
 *
 * Num círculo, x/y JÁ é o centro. Num cone ou numa linha, x/y é a ponta de
 * onde a forma sai — e a luz no centro de um cone ficaria em cima de quem
 * conjurou. Nesses, a luz vai para o meio do alcance, na direção da forma.
 */
export function centroDaArea(tpl) {
  // A geometria sai normalizada de areas.mjs: no V14 a área é uma region e
  // ler `tpl.x` direto devolveria undefined — a luz nasceria no canto do
  // mapa em vez do meio da área.
  const g = geometriaDe(tpl) || { x: Number(tpl?.x) || 0, y: Number(tpl?.y) || 0 };
  const x = Number(g.x) || 0;
  const y = Number(g.y) || 0;
  const tipo = g.t;
  if (tipo !== "cone" && tipo !== "ray" && tipo !== "line") return { x, y };
  const gs = globalThis.canvas?.grid?.size || 100;
  const uni = globalThis.canvas?.grid?.distance || 1;
  const metade = ((Number(g.distance) || 0) / 2) * (gs / uni);
  const rad = ((Number(g.direction) || 0) * Math.PI) / 180;
  return { x: x + Math.cos(rad) * metade, y: y + Math.sin(rad) * metade };
}

/**
 * Os dados de uma luz de cena presa a um efeito.
 *
 * @param {object} spec    saída de lightSpecOf
 * @param {number} x
 * @param {number} y
 * @param {string} fxId      o efeito que a segura
 * @param {string} ownerUuid a ficha onde esse efeito mora
 */
export function areaLightData(spec, x, y, fxId, ownerUuid = "", magica = false) {
  return {
    x, y,
    rotation: 0,
    walls: true,
    vision: false,
    hidden: false,
    config: {
      bright: Math.max(0, Number(spec?.bright) || 0),
      dim: Math.max(0, Number(spec?.dim) || 0),
      color: spec?.color || null,
      alpha: spec?.alpha ?? 0.5,
      angle: 360,
      // Fonte NEGATIVA: apaga em vez de acender. A prioridade decide a
      // sobreposição com uma luz comum — ganha a maior, empate vai para a
      // escuridão.
      negative: !!spec?.dark,
      priority: Math.max(0, Number(spec?.priority) || 0),
      animation: {
        type: spec?.anim || null,
        speed: spec?.speed ?? 5,
        intensity: spec?.intensity ?? 5,
      },
    },
    flags: { [FLAG]: { areaLightFx: fxId, areaLightOwner: ownerUuid, areaLightMagica: !!magica } },
  };
}

/** Apaga luzes de cena por id. Só o Mestre apaga documento de cena. */
export async function apagarLuzes(cena, ids) {
  const lista = (ids || []).filter(Boolean);
  if (!cena || !lista.length) return;
  if (!globalThis.game?.user?.isGM) {
    try {
      const { apagarLuzDeAreaAsGM } = await import("./gm-proxy.mjs");
      await apagarLuzDeAreaAsGM({ sceneId: cena.id, ids: lista });
    } catch (e) {
      console.warn("Ligeia RPG | não foi possível pedir o apagamento da luz:", e);
    }
    return;
  }
  const existentes = lista.filter((id) => cena.lights?.get?.(id));
  if (!existentes.length) return;
  try {
    await cena.deleteEmbeddedDocuments("AmbientLight", existentes);
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível apagar a luz da área:", e);
  }
}

/**
 * O retrato dos vínculos de luz de uma ficha, para o preUpdateActor guardar.
 * Mesmo arranjo das concessões (helpers/grant.mjs): o gancho de antes tira a
 * foto, o de depois compara e desfaz o que saiu.
 */
export function snapshotAreaLightLinks(actor) {
  return (actor?.system?.appliedEffects || [])
    .filter((ae) => ae?.areaLights?.ids?.length)
    .map((ae) => foundry.utils.deepClone(ae));
}

/**
 * Apaga as luzes dos vínculos que saíram da ficha.
 * @param {Actor} actor
 * @param {object[]} antes  o retrato de snapshotAreaLightLinks
 */
export async function syncAreaLightLinks(actor, antes) {
  if (!Array.isArray(antes) || !antes.length) return 0;
  const agora = new Map(
    (actor?.system?.appliedEffects || []).filter((ae) => ae.fxId).map((ae) => [ae.fxId, ae]),
  );
  let apagadas = 0;
  for (const ae of antes) {
    const atual = agora.get(ae.fxId);
    // Desligar o efeito apaga a luz tanto quanto removê-lo: o que o efeito
    // segura não fica aceso por um efeito que não está valendo.
    const saiu = !atual || atual.disabled || !atual.areaLights?.ids?.length;
    if (!saiu) continue;
    const cena = globalThis.game?.scenes?.get?.(ae.areaLights.sceneId) || globalThis.canvas?.scene;
    await apagarLuzes(cena, ae.areaLights.ids);
    apagadas += ae.areaLights.ids.length;
  }
  return apagadas;
}

/**
 * Apaga luzes de área cujo vínculo não existe mais — o que sobra quando a
 * ficha é apagada, quando o mundo cai no meio ou quando ninguém estava
 * conectado para desfazer.
 * @param {Scene} [cena]
 */
export async function limparLuzesOrfas(cena = null) {
  const sc = cena || globalThis.canvas?.scene;
  if (!sc || !globalThis.game?.user?.isGM) return;
  const orfas = [];
  for (const l of sc.lights || []) {
    const f = l.getFlag?.(FLAG, "areaLightFx") ?? l.flags?.[FLAG]?.areaLightFx;
    if (!f) continue;
    const dono = l.getFlag?.(FLAG, "areaLightOwner") ?? l.flags?.[FLAG]?.areaLightOwner;
    const ator = dono ? await fromUuid(dono).catch(() => null) : null;
    const vivo = (ator?.system?.appliedEffects || []).some(
      (ae) => ae.fxId === f && !ae.disabled && ae.areaLights?.ids?.includes(l.id),
    );
    if (!vivo) orfas.push(l.id);
  }
  if (!orfas.length) return;
  try {
    await sc.deleteEmbeddedDocuments("AmbientLight", orfas);
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível limpar as luzes de área órfãs:", e);
  }
}

/* ======================================================================== */
/*  Ganchos                                                                 */
/* ======================================================================== */

/** Liga a visão e a luz às mudanças que podem alterá-las. */
export function registerVisionHooks() {
  // Efeitos aplicados chegaram ou saíram.
  Hooks.on("updateActor", (actor, changes) => {
    const sys = changes?.system;
    if (!sys) return;
    // Efeitos que chegaram ou saíram — e também recursos e atributos, porque
    // um efeito CONDICIONAL ("enquanto meus PV estiverem abaixo da metade")
    // acende e apaga sem que ninguém encoste na lista de efeitos.
    if (sys.appliedEffects === undefined && sys.resources === undefined
        && sys.attributes === undefined && sys.conditions === undefined) return;
    syncVision(actor);
  });

  // Um item foi ligado, desligado, alterado, criado ou apagado.
  const porItem = (item) => {
    const actor = item?.parent;
    if (actor?.documentName === "Actor") syncVision(actor);
  };
  Hooks.on("updateItem", (item, changes) => {
    const sys = changes?.system;
    if (!sys) return;
    if (sys.active === undefined && sys.effects === undefined && sys.mode === undefined) return;
    porItem(item);
  });
  Hooks.on("createItem", porItem);
  Hooks.on("deleteItem", porItem);

  // Token colocado na cena: já nasce enxergando o que deve.
  Hooks.on("createToken", (tokenDoc) => syncVisionForToken(tokenDoc));

  // Cena carregada: acerta o que ficou para trás e recolhe luzes órfãs.
  Hooks.on("canvasReady", () => { syncAllVision(); limparLuzesOrfas(); });

  // A luz de área NÃO morre com o template: ela vive presa ao efeito na
  // ficha de quem a acendeu, e quem a apaga é o reconciliador de
  // appliedEffects (snapshotAreaLightLinks / syncAreaLightLinks, ligados em
  // ligeia.mjs). A mancha do template some do mapa e a tocha fica no chão.
}

/**
 * Desfaz as luzes de área MÁGICAS que estão dentro de uma região.
 *
 * O caminho é pelo VÍNCULO, não pela luz: tira-se da ficha o efeito que a
 * segura, e o reconciliador de appliedEffects apaga a luz em seguida — o
 * mesmo caminho de quando o prazo vence ou alguém desliga o efeito na mão.
 * Assim não sobra efeito órfão apontando para uma luz que já não existe.
 *
 * @param {(ponto:{x:number,y:number}) => boolean} dentro  a região, em forma
 *        de pergunta: este ponto está nela?
 * @returns {Promise<number>} quantas luzes foram desfeitas
 */
export async function dissiparLuzesMagicas(dentro) {
  const cena = globalThis.canvas?.scene;
  if (!cena || typeof dentro !== "function") return 0;

  // Agrupa por vínculo: um efeito pode segurar mais de uma luz, e tirar o
  // efeito uma vez leva todas.
  const porVinculo = new Map();
  const soltas = [];
  for (const l of cena.lights || []) {
    const f = l.getFlag?.(FLAG, "areaLightFx") ?? l.flags?.[FLAG]?.areaLightFx;
    const magica = l.getFlag?.(FLAG, "areaLightMagica") ?? l.flags?.[FLAG]?.areaLightMagica;
    if (!f || !magica) continue;
    if (!dentro({ x: l.x, y: l.y })) continue;
    const dono = l.getFlag?.(FLAG, "areaLightOwner") ?? l.flags?.[FLAG]?.areaLightOwner;
    if (!dono) { soltas.push(l.id); continue; }
    const chave = `${dono}|${f}`;
    if (!porVinculo.has(chave)) porVinculo.set(chave, { dono, fxId: f, ids: [] });
    porVinculo.get(chave).ids.push(l.id);
  }
  if (!porVinculo.size && !soltas.length) return 0;

  let desfeitas = 0;
  for (const { dono, fxId, ids } of porVinculo.values()) {
    const ator = await fromUuid(dono).catch(() => null);
    if (!ator) { await apagarLuzes(cena, ids); desfeitas += ids.length; continue; }
    const lista = (ator.system?.appliedEffects || []).filter((ae) => ae.fxId !== fxId);
    try {
      if (ator.isOwner) await ator.update({ "system.appliedEffects": lista });
      else {
        const { updateActorAsGM } = await import("./gm-proxy.mjs");
        await updateActorAsGM(ator, { "system.appliedEffects": lista });
      }
      desfeitas += ids.length;
    } catch (e) {
      // Sem conseguir mexer na ficha, ao menos a luz se apaga.
      await apagarLuzes(cena, ids);
      desfeitas += ids.length;
    }
  }
  // Luz sem dono conhecido (ficha apagada, por exemplo): some direto.
  if (soltas.length) {
    await apagarLuzes(cena, soltas);
    desfeitas += soltas.length;
  }
  return desfeitas;
}
