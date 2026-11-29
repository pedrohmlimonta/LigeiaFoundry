/**
 * TRANSFORMAÇÃO — virar outra criatura
 * ===========================================================================
 * Uma ação pode trocar a ficha E o token do alvo pelos de outra criatura. A
 * ação carrega um cardápio de formas possíveis (fichas arrastadas para ela) e
 * quem executa escolhe na hora qual delas o alvo vira, como acontece na
 * conjuração.
 *
 * COMO FUNCIONA
 *  1. nasce uma CÓPIA da ficha da criatura, na pasta "Transformados" — ferir
 *     o urso não arranha o urso original, nem o personagem transformado;
 *  2. o token passa a apontar para essa cópia, com a arte e o tamanho dela;
 *  3. a cópia recebe um efeito "Transformado em…" que guarda o caminho de
 *     volta: a ficha de origem e como o token era antes.
 *
 * DESFAZER é apagar esse efeito. Vale para qualquer caminho — o ✕ na ficha,
 * a duração acabando, a rolagem que encerra o efeito: quando ele sai da
 * ficha, o personagem volta ao que era e a cópia é apagada.
 *
 * A posse acompanha: quem era dono do personagem é dono da forma nova.
 */

import { resolveEffectValue, durationFrom } from "./effects.mjs";

/** O cardápio de formas que a ação oferece (as utilizáveis). */
export function cardapioDeTransformacao(action) {
  return (action?.transforms || [])
    .map((t, index) => ({ ...t, index }))
    .filter((t) => t && t.enabled !== false && t.actorUuid);
}

/**
 * Qual forma esta ativação vai usar.
 *
 * A escolha é na HORA, depois do clique na ação — e com uma forma só no
 * cardápio ela sai direto, sem perguntar nada.
 *
 * @returns {Promise<object|null>} a entrada escolhida, ou null
 */
export async function escolherTransformacao(action, { perguntar = true } = {}) {
  const cardapio = cardapioDeTransformacao(action);
  if (!cardapio.length) return null;
  if (cardapio.length === 1 || !perguntar) return cardapio[0];

  const { pedirFormaDaTransformacao } = await import("../apps/roll-dialog.mjs");
  const escolhida = await pedirFormaDaTransformacao(cardapio);
  if (escolhida === null) return null;
  return cardapio.find((c) => c.index === escolhida) || cardapio[0];
}

/** O efeito que segura a forma nova (ou null). */
export function transformLinkOf(actor) {
  for (const ae of actor?.system?.appliedEffects || []) {
    if (ae?.transform?.enabled) return ae;
  }
  return null;
}

/** A ficha é uma forma transformada? */
export function isTransformed(actor) {
  return !!transformLinkOf(actor);
}

/**
 * Transforma um alvo na criatura escolhida.
 *
 * Tudo o que precisa de permissão — criar a ficha, mexer no token — passa
 * pelo relé do Mestre, porque quem conjura raramente é dono do alvo.
 *
 * @returns {Promise<{ok:boolean, nome?:string, erro?:string}>}
 */
export async function transformarAlvo({ alvo, forma, action, caster }) {
  if (!alvo || !forma?.actorUuid) return { ok: false, erro: "sem forma" };

  // Já transformado: não se empilha forma sobre forma — desfaz-se a
  // anterior antes, senão o caminho de volta se perde.
  if (isTransformed(alvo)) {
    return { ok: false, erro: `${alvo.name} já está transformado` };
  }

  const token = alvo.getActiveTokens?.(true)?.[0] || alvo.getActiveTokens?.()?.[0];
  const tokenDoc = token?.document || token || null;
  if (!tokenDoc) return { ok: false, erro: `${alvo.name} não tem token na cena` };

  const rounds = Math.max(0, Math.round(resolveEffectValue(action?.transformRounds, caster)));
  const prazo = durationFrom(action?.transformDurationMode, rounds);
  const { transformAsGM } = await import("./gm-proxy.mjs");
  const res = await transformAsGM({
    alvoUuid: alvo.uuid,
    formaUuid: forma.actorUuid,
    sceneId: tokenDoc.parent?.id || globalThis.canvas?.scene?.id || "",
    tokenId: tokenDoc.id,
    rounds,
    // A duração traduzida: rodadas contam no combate, hora/dia/semana/mês/
    // ano contam no relógio do mundo, cena e permanente não contam.
    durMode: prazo.mode,
    until: prazo.until,
    keepHp: !!action?.transformKeepHp,
    source: caster?.name || "",
  });
  if (!res?.ok) return { ok: false, erro: res?.error || "falhou" };
  return { ok: true, nome: res.nome || forma.actorName };
}

/**
 * Desfaz uma transformação a partir do efeito que a segurava.
 *
 * Chamada quando esse efeito sai da ficha, por qualquer caminho. Devolve o
 * token ao que era, repõe a ficha de origem e apaga a cópia.
 *
 * @returns {Promise<string>} o nome de quem voltou (ou "")
 */
export async function desfazerTransformacao(fichaForma, ae) {
  const t = ae?.transform;
  if (!t?.enabled) return "";
  const { untransformAsGM } = await import("./gm-proxy.mjs");
  const res = await untransformAsGM({
    formaId: fichaForma?.id || "",
    originalActorUuid: t.originalActorUuid,
    sceneId: t.sceneId,
    tokenId: t.tokenId,
    originalToken: t.originalToken || null,
  });
  return res?.ok ? (t.originalActorName || "a forma original") : "";
}

/**
 * Reconcilia as transformações de uma ficha depois de ela mudar.
 *
 * O efeito "Transformado" sumiu ou foi desligado? Então a forma acabou.
 * Mesmo desenho dos vínculos de sustentação — é o que faz o ✕ na ficha, a
 * duração zerando e a rolagem de encerramento levarem todos ao mesmo lugar.
 *
 * @param {Actor} actor  a ficha da FORMA (a cópia)
 * @param {Array} antes  os efeitos de transformação como estavam
 * @returns {Promise<string[]>} quem voltou ao normal
 */
export async function syncTransformLinks(actor, antes) {
  if (!Array.isArray(antes) || !antes.length) return [];
  const agora = new Map(
    (actor?.system?.appliedEffects || []).filter((ae) => ae.fxId).map((ae) => [ae.fxId, ae]),
  );
  const voltaram = [];
  for (const ae of antes) {
    if (!ae?.transform?.enabled) continue;
    const atual = agora.get(ae.fxId);
    const saiu = !atual || atual.disabled || !atual.transform?.enabled;
    if (!saiu) continue;
    const nome = await desfazerTransformacao(actor, ae);
    if (nome) voltaram.push(nome);
  }
  return voltaram;
}

/** O retrato das transformações de uma ficha, para o preUpdateActor guardar. */
export function snapshotTransformLinks(actor) {
  return (actor?.system?.appliedEffects || [])
    .filter((ae) => ae?.transform?.enabled)
    .map((ae) => foundry.utils.deepClone(ae));
}
