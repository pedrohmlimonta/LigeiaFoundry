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
