/**
 * Utilidades de compatibilidade entre versões do Foundry VTT.
 *
 * O sistema suporta V13 e V14. A maior diferença é que o V14 REMOVEU os
 * Measured Templates (documento "MeasuredTemplate"), substituindo-os por
 * Template Regions. Quem resolve essa diferença é helpers/areas.mjs: ele
 * grava, lê e apaga as áreas na coleção certa de cada geração, e é o único
 * lugar do sistema que fala com qualquer uma das duas APIs. Daqui ele leva
 * só a pergunta de qual geração está rodando.
 */

/** Geração principal do Foundry em execução (13, 14, …). */
export function foundryGeneration() {
  const g = game?.release?.generation;
  if (Number.isFinite(g)) return g;
  // Fallback: tenta extrair de game.version (ex.: "14.364")
  const v = parseInt(String(game?.version || "0").split(".")[0], 10);
  return Number.isFinite(v) ? v : 0;
}

/** É Foundry V14 ou mais novo? */
export function isV14Plus() {
  return foundryGeneration() >= 14;
}

/**
 * O ELEMENTO RAIZ da janela que um gancho de render entrega.
 *
 * Do V13 em diante o gancho passa o próprio elemento; antes vinha um jQuery,
 * e o elemento era o [0] dele. O teste não pode ser "tem [0]? então usa": o
 * HUD do token é um <form>, e num <form> o [0] é o PRIMEIRO CAMPO, não o
 * formulário. Foi assim que a mão de pegar nascia dentro da caixinha de
 * elevação do HUD — criada, mas com tamanho zero, sem ninguém ver.
 *
 * Confere por nodeType, e não por instanceof: uma janela destacada do V14
 * mora noutro documento, com outras classes.
 *
 * @param {HTMLElement|jQuery} html  o que o gancho passou
 * @param {Application} [app]        a janela, se o gancho não passou nada útil
 * @returns {HTMLElement|null}
 */
export function elementoDaJanela(html, app = null) {
  for (const x of [html, app?.element]) {
    if (x?.nodeType === 1) return x;
    if (x?.[0]?.nodeType === 1) return x[0];
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Classes que mudaram de namespace no V13                            */
/* ------------------------------------------------------------------ */
/*
 * O V13 moveu várias classes de cliente do global para dentro do namespace
 * `foundry.*`. Os globais antigos continuam funcionando no V13 e no V14, mas
 * CADA ACESSO a um deles cospe um aviso de API obsoleta no console — e todos
 * somem de vez no V15/V16. Como o namespace existe nas duas gerações que o
 * sistema suporta, é por ele que passamos, e sem fallback para o global: ler
 * o global só para testar se ele existe já dispararia o aviso que viemos
 * evitar.
 */

/** A classe de animação do canvas (`foundry.canvas.animation` desde o V13). */
export function classeDeAnimacao() {
  return globalThis.foundry?.canvas?.animation?.CanvasAnimation ?? null;
}

/** O seletor de arquivos (`foundry.applications.apps` desde o V13). */
export function classeDeArquivos() {
  const FP = globalThis.foundry?.applications?.apps?.FilePicker;
  return FP?.implementation ?? FP ?? null;
}

/**
 * A caixa de diálogo do ApplicationV1 (`foundry.appv1.api` desde o V13).
 *
 * Todas as caixas do sistema são DialogV2; esta é só a rede de segurança de
 * uma build em que o DialogV2 falte. Devolve null quando não houver nada, e
 * aí quem chamou desiste da caixa em vez de explodir.
 */
export function dialogoAntigo() {
  return globalThis.foundry?.appv1?.api?.Dialog ?? null;
}

/**
 * As classes de Measured Template ainda existem nesta build?
 *
 * ATENÇÃO: no V14 elas EXISTEM, como atalho de compatibilidade sobre as
 * Regions — então isto não serve para decidir onde gravar uma área. Quem
 * decide isso é `usaRegions` (helpers/areas.mjs), pela geração do Foundry.
 */
export function measuredTemplateClassesExist() {
  const hasDocClass = !!CONFIG?.MeasuredTemplate?.documentClass;
  const hasObjClass =
    !!(foundry?.canvas?.placeables?.MeasuredTemplate) ||
    !!CONFIG?.MeasuredTemplate?.objectClass;
  return hasDocClass || hasObjClass;
}
