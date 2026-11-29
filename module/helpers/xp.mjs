/**
 * Cálculo de custo de XP e listas de acesso do Ligeia.
 *
 * Regra (Sessão 16 / Sessão 9 do livro):
 *  - Cada Raça, Herança, Vocação, Organização e Carreira concede ACESSO
 *    a uma lista de habilidades.
 *  - Comprar uma habilidade que está em alguma lista de acesso custa o
 *    valor normal (Básico 20 / Avançado 40 / Épico 80, ou o que a
 *    habilidade especificar).
 *  - Comprar uma habilidade FORA de todas as listas de acesso custa o
 *    DOBRO.
 *
 * TRÊS BOLSOS DE XP
 * ===========================================================================
 * O personagem gasta de três lugares diferentes, e cada um tem a sua regra:
 *
 *  - XP NORMAL (details.xp + o que as complicações concedem): o total da
 *    ficha, o XP de sempre. Fora da lista custa o dobro.
 *
 *  - XP DE CRIAÇÃO (60, de CONFIG.LIGEIA.creationXp): um bolso à parte, que
 *    NÃO entra no XP total. Gasta-se igual ao normal — fora da lista custa o
 *    dobro — com um acréscimo: o que vem das LISTAS DE PROGRESSÃO da vocação
 *    também custa o dobro quando pago com ele. A mesma habilidade, comprada
 *    mais tarde com XP normal, custa o preço de sempre.
 *
 *  - XP DA RAÇA (o que a raça carrega em system.creationXp, como humanos e
 *    elfos): NUNCA custa o dobro, mesmo fora de todas as listas. Esgotado o
 *    bolso, o custo volta ao normal — porque a compra seguinte sai de outro
 *    bolso, com a regra dele.
 *
 * Os dois multiplicadores não se multiplicam entre si: uma habilidade de
 * progressão e fora da lista, paga na criação, custa o dobro, não o
 * quádruplo — é o MAIOR dos motivos que vale, não a soma deles.
 *
 * Cada habilidade guarda de que bolso saiu (system.xpSource), porque o custo
 * é recalculado a cada abertura da ficha.
 */

import { resolveEffectValue } from "./effects.mjs";

/** Normaliza um nome para comparação (sem acentos, minúsculo, sem espaços extras). */
export function normalizeName(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    // remove sufixo de subgrupo entre parênteses para comparar o nome base
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+/g, " ");
}

/**
 * Coleta o conjunto de nomes de habilidades às quais o ator tem acesso,
 * a partir das Definições embutidas (raça/herança/vocação/organização) e
 * do campo de carreiras (texto livre, separado por vírgula — apenas
 * informativo, já que carreiras não carregam lista estruturada aqui).
 *
 * @param {Actor} actor
 * @returns {Set<string>} nomes normalizados
 */
export function collectAccessLists(actor) {
  const access = new Set();
  const defTypes = ["raca", "heranca", "vocacao", "organizacao"];
  for (const item of actor.items) {
    if (!defTypes.includes(item.type)) continue;
    const list = item.system?.skillList || [];
    for (const name of list) {
      const n = normalizeName(name);
      if (n) access.add(n);
    }
    // A lista de PROGRESSÃO da vocação também dá acesso: o que está nela
    // nunca é "fora da lista". O que ela muda é outra coisa — o dobro na
    // criação de personagem (ver collectProgressionLists).
    for (const name of item.system?.progressionList || []) {
      const n = normalizeName(name);
      if (n) access.add(n);
    }
  }
  return access;
}

/**
 * HABILIDADES DE PROGRESSÃO das vocações do personagem.
 *
 * São o segundo tipo de lista da vocação. Dão acesso como a lista normal,
 * mas custam o DOBRO quando pagas com o XP de criação de personagem.
 *
 * @param {Actor} actor
 * @returns {Set<string>} nomes normalizados
 */
export function collectProgressionLists(actor) {
  const out = new Set();
  for (const item of actor?.items || []) {
    if (item.type !== "vocacao") continue;
    for (const name of item.system?.progressionList || []) {
      const n = normalizeName(name);
      if (n) out.add(n);
    }
  }
  return out;
}

/**
 * Quanto XP DE CRIAÇÃO a raça do personagem carrega, por cima dos 60 de
 * todo mundo. É o tamanho do bolso da raça; sem raça (ou com raça que não
 * carrega nada), ele é zero e nem aparece como opção de compra.
 *
 * @param {Actor} actor
 * @returns {number}
 */
export function raceCreationXp(actor) {
  let total = 0;
  for (const item of actor?.items || []) {
    if (item.type !== "raca") continue;
    total += Math.max(0, resolveEffectValue(item.system?.creationXp, actor));
  }
  return total;
}

/** Os três bolsos, com o rótulo de cada um. */
export const XP_SOURCES = {
  "": "XP normal (total da ficha)",
  creation: "XP de criação de personagem",
  race: "XP de criação da raça",
};

/** O rótulo curto de um bolso, para as etiquetas da ficha. */
export function xpSourceLabel(source) {
  return { "": "normal", creation: "criação", race: "raça" }[source || ""] || "normal";
}

/**
 * O campo de custo foi PREENCHIDO?
 *
 * Vazio significa "usa a tabela padrão do sistema". Um valor escrito —
 * inclusive **zero** — significa aquele custo e mais nada: uma habilidade
 * marcada com 0 é de graça, não de 20.
 *
 * (Antes o campo era numérico e 0 valia como "não preenchido", o que tornava
 * impossível declarar uma habilidade gratuita. A migração do item converte
 * os zeros antigos em vazio, preservando o que os mundos já tinham.)
 *
 * @param {*} bruto
 * @returns {boolean}
 */
export function custoPreenchido(bruto) {
  if (bruto === null || bruto === undefined) return false;
  return String(bruto).trim() !== "";
}

/**
 * Custo base de uma habilidade conforme o nível adquirido.
 *
 * Usa o custo escrito NO PRÓPRIO item (costBasic/costAdvanced/costSpecial)
 * quando ele existe — zero incluso — e cai na tabela do CONFIG quando o
 * campo está vazio. O campo aceita fórmula com @variáveis, como os demais
 * valores do sistema.
 *
 * @param {Item} skillItem  item do tipo "habilidade"
 * @param {string} level  "B" | "A" | "E"
 * @returns {number}
 */
export function baseSkillCost(skillItem, level) {
  const table = CONFIG.LIGEIA?.skillCost || { B: 20, A: 40, E: 80 };
  const sys = skillItem?.system || {};
  const perItem = { B: sys.costBasic, A: sys.costAdvanced, E: sys.costSpecial };
  const bruto = perItem[level];
  if (!custoPreenchido(bruto)) return table[level] ?? 0;
  return Math.max(0, resolveEffectValue(bruto, skillItem?.parent));
}

/**
 * HABILIDADES-CHAVE que as vocações do personagem concedem.
 *
 * Toda vocação tem uma ou mais habilidades-chave: elas já vêm com o
 * personagem e não custam XP. A comparação é por nome normalizado, então a
 * habilidade continua gratuita mesmo que tenha sido adicionada à mão, e
 * volta a custar se a vocação sair da ficha.
 *
 * @param {Actor} actor
 * @returns {Set<string>} nomes normalizados
 */
export function collectKeySkills(actor) {
  const chaves = new Set();
  for (const item of actor?.items || []) {
    if (item.type !== "vocacao") continue;
    for (const k of item.system?.keySkills || []) {
      const n = normalizeName(k?.name);
      if (n) chaves.add(n);
    }
  }
  return chaves;
}

/**
 * Calcula o custo de uma habilidade para este ator, considerando a lista de
 * acesso, as habilidades-chave e DE QUAL BOLSO a compra sai.
 *
 * O bolso vem de `source` quando passado; sem ele, do que está gravado na
 * própria habilidade (system.xpSource). É o que permite perguntar "quanto
 * custaria pagando com a raça?" sem mexer no item.
 *
 * @param {Item} skillItem  item do tipo "habilidade"
 * @param {Set<string>} accessLists  retorno de collectAccessLists
 * @param {Set<string>} keySkills  retorno de collectKeySkills
 * @param {Set<string>} progression  retorno de collectProgressionLists
 * @param {string|null} source  "" | "creation" | "race" (null = o gravado)
 * @returns {{base:number, onList:boolean, isKey:boolean, isProgression:boolean,
 *            source:string, multiplier:number, total:number, reason:string}}
 */
export function skillCostFor(skillItem, accessLists, keySkills = null,
                             progression = null, source = null) {
  const base = baseSkillCost(skillItem, skillItem.system?.level || "B");
  const name = normalizeName(skillItem.name);
  const onList = accessLists.has(name);
  const isProgression = !!progression?.has(name);
  const bolso = source === null ? (skillItem.system?.xpSource || "") : (source || "");
  // Habilidade-chave de uma vocação do personagem: vem junto com a vocação
  // e não custa nada, esteja ou não nas listas de acesso.
  const isKey = !!keySkills?.has(name);
  const dobro = CONFIG.LIGEIA?.offListMultiplier || 2;

  // Os dois motivos de dobrar, e o bolso que os liga:
  //  - fora de todas as listas: vale no XP normal e no de criação;
  //  - habilidade de progressão: vale SÓ no XP de criação.
  // O XP da raça não dobra por motivo nenhum.
  const foraDaLista = !onList && bolso !== "race";
  const progressaoNaCriacao = isProgression && bolso === "creation";
  // O MAIOR dos motivos, não a soma: progressão E fora da lista continua
  // sendo o dobro, nunca o quádruplo.
  const multiplier = (foraDaLista || progressaoNaCriacao) ? dobro : 1;
  const reason = isKey ? "chave"
    : (foraDaLista && progressaoNaCriacao) ? "fora da lista e de progressão, na criação"
      : foraDaLista ? "fora das suas listas"
        : progressaoNaCriacao ? "de progressão, paga na criação"
          : "";
  return {
    base,
    onList,
    isKey,
    isProgression,
    source: bolso,
    multiplier: isKey ? 0 : multiplier,
    total: isKey ? 0 : base * multiplier,
    reason,
  };
}

/**
 * Soma o XP gasto em todas as habilidades do ator, aplicando a regra do
 * bolso de cada compra.
 *
 * `spent` é o gasto do XP NORMAL — o que o painel de XP livre desconta.
 * `porBolso` traz os três separados, porque cada um tem o seu teto.
 *
 * @param {Actor} actor
 * @returns {{spent:number, porBolso:Record<string,number>, perSkill:Array}}
 */
export function computeXpSpent(actor) {
  const access = collectAccessLists(actor);
  const chaves = collectKeySkills(actor);
  const progressao = collectProgressionLists(actor);
  const porBolso = { "": 0, creation: 0, race: 0 };
  const perSkill = [];
  for (const item of actor.items) {
    if (item.type !== "habilidade") continue;
    const cost = skillCostFor(item, access, chaves, progressao);
    porBolso[cost.source] = (porBolso[cost.source] || 0) + cost.total;
    perSkill.push({ id: item.id, name: item.name, ...cost, sourceLabel: xpSourceLabel(cost.source) });
  }
  return { spent: porBolso[""], porBolso, perSkill };
}

/**
 * O retrato dos três bolsos: quanto cada um tem, quanto já saiu e quanto
 * resta. É o que a ficha mostra e o que decide quais aparecem na hora de
 * comprar uma habilidade.
 *
 * @param {Actor} actor
 * @returns {{normal:object, creation:object, race:object}}
 */
export function xpPools(actor) {
  const gasto = computeXpSpent(actor).porBolso;
  const ganho = computeXpGained(actor).gained;
  const criacao = Math.max(0, Number(CONFIG.LIGEIA?.creationXp) || 0);
  const raca = raceCreationXp(actor);
  const monta = (id, max, spent) => ({
    id, label: XP_SOURCES[id], short: xpSourceLabel(id),
    max, spent, left: max - spent,
  });
  return {
    normal: monta("", (Number(actor?.system?.details?.xp) || 0) + ganho, gasto[""] || 0),
    creation: monta("creation", criacao, gasto.creation || 0),
    race: monta("race", raca, gasto.race || 0),
  };
}

/**
 * Com quais bolsos esta habilidade pode ser paga AGORA — os que ainda têm
 * com que pagar o custo dela sob a própria regra.
 *
 * O bolso da raça só entra quando a raça carrega algum XP: sem isso ele não
 * existe para este personagem e não deve aparecer como opção.
 *
 * @param {Actor} actor
 * @param {Item} skillItem
 * @returns {Array<{id:string, label:string, total:number, left:number,
 *                  reason:string, multiplier:number}>}
 */
export function xpSourceOptions(actor, skillItem) {
  const access = collectAccessLists(actor);
  const chaves = collectKeySkills(actor);
  const progressao = collectProgressionLists(actor);
  const bolsos = xpPools(actor);
  const out = [];
  for (const chave of ["", "creation", "race"]) {
    const bolso = chave === "" ? bolsos.normal : bolsos[chave];
    // Bolso que não existe para este personagem (raça sem XP extra).
    if (bolso.max <= 0 && chave !== "") continue;
    const custo = skillCostFor(skillItem, access, chaves, progressao, chave);
    // Esgotado para esta compra: não aparece como opção.
    if (custo.total > bolso.left) continue;
    out.push({
      id: chave, label: bolso.label, short: bolso.short,
      total: custo.total, multiplier: custo.multiplier, reason: custo.reason,
      left: bolso.left, leftAfter: bolso.left - custo.total,
    });
  }
  return out;
}

/**
 * XP CONCEDIDO por uma complicação conforme o nível.
 * Prioriza os valores definidos NO PRÓPRIO item (xpBasic/xpAdvanced/
 * xpSpecial); se forem 0, cai na tabela padrão do CONFIG.
 *
 * @param {Item} compItem  item do tipo "complicacao"
 * @param {string} level  "B" | "A" | "E"
 * @returns {number}
 */
export function baseComplicationXp(compItem, level) {
  const table = CONFIG.LIGEIA?.complicationXp || { B: 20, A: 40, E: 80 };
  const sys = compItem?.system || {};
  const perItem = { B: sys.xpBasic, A: sys.xpAdvanced, E: sys.xpSpecial };
  const bruto = perItem[level];
  // Mesma regra do custo das habilidades: vazio usa a tabela, escrito vale
  // como está — uma complicação que não concede nada pode valer 0.
  if (!custoPreenchido(bruto)) return table[level] ?? 0;
  return Math.max(0, resolveEffectValue(bruto, compItem?.parent));
}

/**
 * Soma o XP CONCEDIDO por todas as complicações do ator. Complicações são
 * o inverso das habilidades: em vez de custar XP, cada uma ADICIONA o seu
 * valor ao total de XP disponível do personagem.
 *
 * @param {Actor} actor
 * @returns {{ gained: number, perComplication: Array }}
 */
export function computeXpGained(actor) {
  let gained = 0;
  const perComplication = [];
  for (const item of actor.items) {
    if (item.type !== "complicacao") continue;
    const xp = baseComplicationXp(item, item.system?.level || "B");
    gained += xp;
    perComplication.push({ id: item.id, name: item.name, xp });
  }
  return { gained, perComplication };
}
