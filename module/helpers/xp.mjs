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
 *  - XP DE PROGRESSO (details.xp): o XP de sempre, o que faz o personagem
 *    subir de nível. Fora da lista custa o dobro.
 *
 *  - XP DE CRIAÇÃO (60, de CONFIG.LIGEIA.creationXp, mais o que as
 *    COMPLICAÇÕES concedem — elas só dão XP de criação): um bolso à parte, que
 *    NÃO entra no XP de progresso. Gasta-se igual ao de progresso — fora da
 *    lista custa o dobro — com um acréscimo: o que vem das LISTAS DE
 *    PROGRESSÃO da vocação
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
  "": "XP de progresso (o da ficha)",
  creation: "XP de criação (com o das complicações)",
  race: "XP de criação da raça",
};

/** O rótulo curto de um bolso, para as etiquetas da ficha. */
export function xpSourceLabel(source) {
  return { "": "progresso", creation: "criação", race: "raça" }[source || ""] || "progresso";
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
 * personagem e o nível BÁSICO delas não custa XP; Avançado e Épico custam o
 * preço normal de habilidade da lista (ver skillStepCosts). A comparação é
 * por nome normalizado, então o Básico continua gratuito mesmo que a
 * habilidade tenha sido adicionada à mão, e volta a custar se a vocação
 * sair da ficha.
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
  const passos = skillStepCosts(skillItem, accessLists, keySkills, progression, source);
  const ultimo = passos[passos.length - 1] || {};
  return {
    // O do degrau atual, que é o que a etiqueta da linha mostra.
    base: ultimo.base || 0,
    onList: !!ultimo.onList,
    isKey: !!ultimo.isKey,
    // A habilidade INTEIRA não custou nada: é chave e ainda está no Básico.
    // Subiu de nível, passa a ter custo (o dos degraus de cima).
    keyFree: !!ultimo.isKey && (ultimo.level || "B") === "B",
    isProgression: !!ultimo.isProgression,
    source: ultimo.source || "",
    multiplier: ultimo.multiplier ?? 1,
    reason: ultimo.reason || "",
    // A soma de TODOS os degraus subidos — o que a habilidade custou.
    total: passos.reduce((n, p) => n + p.total, 0),
    steps: passos,
  };
}

/** Os três degraus de uma habilidade, na ordem em que se sobem. */
export const LEVEL_STEPS = ["B", "A", "E"];

/** O nome de cada degrau. */
export const LEVEL_LABELS = { B: "Básico", A: "Avançado", E: "Épico" };

/**
 * De qual bolso saiu UM degrau desta habilidade.
 *
 * O degrau Básico guarda em system.xpSource; o Avançado e o Épico em
 * xpSourceA e xpSourceE. Estes dois nascem com "inherit": herdam o bolso do
 * Básico, que é o que faz uma ficha antiga — e qualquer habilidade comprada
 * de uma vez num nível só — continuar valendo exatamente o que valia.
 *
 * @param {Item} skillItem
 * @param {string} level  "B" | "A" | "E"
 * @returns {string} "" | "creation" | "race"
 */
export function xpSourceOfStep(skillItem, level) {
  const sys = skillItem?.system || {};
  const base = sys.xpSource || "";
  if (level === "B") return base;
  const bruto = level === "A" ? sys.xpSourceA : sys.xpSourceE;
  if (bruto === undefined || bruto === null || bruto === "inherit") return base;
  return bruto || "";
}

/**
 * O custo de CADA DEGRAU subido até o nível adquirido.
 *
 * Subir do Básico para o Avançado, e do Avançado para o Épico, é uma compra
 * como a primeira: custa o preço CHEIO daquele nível, sai de um bolso
 * escolhido na hora e segue a regra daquele bolso.
 *
 * Os degraus se SOMAM, não se substituem: uma habilidade que custa 10 no
 * Básico e 30 no Avançado custa 30 para subir, e 40 no total. O preço do
 * nível de cima não desconta o que já foi pago pelo de baixo.
 *
 * DESCER DE NÍVEL devolve o XP pelo mesmo caminho, sem precisar de nada: um
 * degrau que deixa de ser contado leva embora o que custou, e leva de volta
 * ao bolso que o pagou. Quem subiu para Épico com XP de raça e volta ao
 * Avançado recebe aquele XP de raça de volta, na mesma quantia.
 *
 * @param {Item} skillItem
 * @param {Set<string>} accessLists
 * @param {Set<string>} keySkills
 * @param {Set<string>} progression
 * @param {string|null} source  força o bolso de todos os degraus (null = os gravados)
 * @returns {Array<object>} um por degrau, do Básico até o nível adquirido
 */
export function skillStepCosts(skillItem, accessLists, keySkills = null,
                               progression = null, source = null) {
  const name = normalizeName(skillItem?.name);
  // Habilidade-chave de uma vocação do personagem: o BÁSICO vem junto com a
  // vocação e não custa nada. O Avançado e o Épico se compram pelo preço
  // normal, como os de qualquer habilidade DA LISTA do personagem — a chave
  // conta como da lista, esteja ou não nas listas de acesso, então nunca
  // dobra por "fora da lista".
  const isKey = !!keySkills?.has(name);
  const onList = !!accessLists?.has(name) || isKey;
  const isProgression = !!progression?.has(name);
  const dobro = CONFIG.LIGEIA?.offListMultiplier || 2;

  const nivel = skillItem?.system?.level || "B";
  const ate = Math.max(0, LEVEL_STEPS.indexOf(nivel));
  const passos = [];
  for (let i = 0; i <= ate; i++) {
    const lv = LEVEL_STEPS[i];
    const base = baseSkillCost(skillItem, lv);
    // O preço CHEIO do nível é o que se paga ao subir para ele. Nada é
    // descontado do que já foi pago pelo nível de baixo.
    const increment = base;
    const bolso = source === null ? xpSourceOfStep(skillItem, lv) : (source || "");

    // Os dois motivos de dobrar, e o bolso que os liga:
    //  - fora de todas as listas: vale no XP de progresso e no de criação;
    //  - habilidade de progressão: vale SÓ no XP de criação.
    // O XP da raça não dobra por motivo nenhum.
    const foraDaLista = !onList && bolso !== "race";
    const progressaoNaCriacao = isProgression && bolso === "creation";
    // O MAIOR dos motivos, não a soma: progressão E fora da lista continua
    // sendo o dobro, nunca o quádruplo.
    const multiplier = (foraDaLista || progressaoNaCriacao) ? dobro : 1;
    // Só o degrau Básico da chave é de graça.
    const gratis = isKey && lv === "B";
    const reason = gratis ? "chave"
      : (foraDaLista && progressaoNaCriacao) ? "fora da lista e de progressão, na criação"
        : foraDaLista ? "fora das suas listas"
          : progressaoNaCriacao ? "de progressão, paga na criação"
            : "";
    passos.push({
      level: lv, levelLabel: LEVEL_LABELS[lv], base, increment,
      onList, isKey, isProgression, source: bolso,
      multiplier: gratis ? 0 : multiplier,
      total: gratis ? 0 : increment * multiplier,
      reason,
    });
  }
  return passos;
}

/**
 * O que as HERANÇAS do personagem custam, em XP de criação.
 *
 * Herança se paga com XP de criação e com mais nada: não há escolha de
 * bolso, não há dobro, não há lista que a torne mais barata. Tirá-la da
 * ficha devolve o XP, como tudo o mais aqui — o custo é recalculado.
 *
 * @param {Actor} actor
 * @returns {{total:number, perHeritage:Array<{id:string,name:string,cost:number}>}}
 */
export function heritageCost(actor) {
  let total = 0;
  const perHeritage = [];
  for (const item of actor?.items || []) {
    if (item.type !== "heranca") continue;
    const cost = Math.max(0, resolveEffectValue(item.system?.cost, actor));
    total += cost;
    perHeritage.push({ id: item.id, name: item.name, cost });
  }
  return { total, perHeritage };
}

/**
 * Soma o XP gasto em todas as habilidades do ator, aplicando a regra do
 * bolso de cada compra.
 *
 * `spent` é o gasto do XP NORMAL — o que o painel de XP livre desconta.
 * `porBolso` traz os três separados, porque cada um tem o seu teto.
 *
 * `ignore` tira da conta degraus que AINDA NÃO FORAM PAGOS. Serve a um
 * momento só, mas decisivo: quando a habilidade já subiu de nível na ficha
 * e só agora se pergunta de qual bolso aquele degrau sai. Sem isto, o
 * degrau novo já estaria descontado, e a pergunta seria feita sobre um
 * bolso que parece mais vazio do que está — o que fazia uma subida
 * perfeitamente paga parecer impossível.
 *
 * @param {Actor} actor
 * @param {{ignore?: {itemId:string, steps:string[]}}} opts
 * @returns {{spent:number, porBolso:Record<string,number>, perSkill:Array}}
 */
export function computeXpSpent(actor, { ignore = null } = {}) {
  const access = collectAccessLists(actor);
  const chaves = collectKeySkills(actor);
  const progressao = collectProgressionLists(actor);
  const porBolso = { "": 0, creation: 0, race: 0 };
  const perSkill = [];
  for (const item of actor.items) {
    if (item.type !== "habilidade") continue;
    // CONCEDIDA por um efeito: não foi comprada, foi emprestada, e não
    // cobra XP de quem a recebeu. Mesmo assim ENTRA na lista, com custo
    // zero: é por esta lista que a ficha desenha a linha da habilidade, e
    // uma habilidade sem entrada aqui simplesmente sumiria da ficha.
    if (item.system?.granted?.enabled) {
      perSkill.push({
        id: item.id, name: item.name, base: 0, total: 0, multiplier: 0,
        onList: true, isKey: false, keyFree: false, isProgression: false, isGranted: true,
        source: "", sourceLabel: "", sourceField: "xpSource", steps: [],
        stepsLabel: "", reason: "concedida por um efeito",
        grantSource: item.system?.granted?.source || "",
      });
      continue;
    }
    const cost = skillCostFor(item, access, chaves, progressao);
    const pular = (ignore?.itemId && ignore.itemId === item.id)
      ? new Set(ignore.steps || []) : null;
    // Cada DEGRAU desconta do bolso que o pagou: o Básico pode ter saído da
    // criação e a subida para Avançado do XP de progresso.
    for (const p of cost.steps) {
      if (pular?.has(p.level)) continue;
      porBolso[p.source] = (porBolso[p.source] || 0) + p.total;
    }
    const topo = cost.steps[cost.steps.length - 1]?.level || "B";
    perSkill.push({
      id: item.id, name: item.name, ...cost,
      sourceLabel: xpSourceLabel(cost.source),
      // O seletor da linha edita o degrau DE CIMA — a compra mais recente.
      // Os de baixo ficam onde estão: quem pagou o Básico na criação
      // continua tendo pago na criação.
      sourceField: topo === "B" ? "xpSource" : `xpSource${topo}`,
      topStep: topo,
      topStepLabel: LEVEL_LABELS[topo],
      // O detalhe por degrau, para a dica da linha ("B: 20 da criação · A: +20 do progresso").
      stepsLabel: cost.steps.length > 1
        ? cost.steps.map((p) => `${p.level}: ${p.level === "B" ? "" : "+"}${p.total} (${p.reason === "chave" ? "chave, de graça" : xpSourceLabel(p.source)})`).join(" · ")
        : "",
    });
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
export function xpPools(actor, { ignore = null } = {}) {
  const gasto = computeXpSpent(actor, { ignore }).porBolso;
  const ganho = computeXpGained(actor).gained;
  const criacao = Math.max(0, Number(CONFIG.LIGEIA?.creationXp) || 0);
  const raca = raceCreationXp(actor);
  // As HERANÇAS saem do bolso da criação, e só dele.
  const herancas = heritageCost(actor).total;
  const monta = (id, max, spent) => ({
    id, label: XP_SOURCES[id], short: xpSourceLabel(id),
    max, spent, left: max - spent,
  });
  return {
    normal: monta("", Number(actor?.system?.details?.xp) || 0, gasto[""] || 0),
    // As COMPLICAÇÕES engrossam o bolso da CRIAÇÃO, e só ele: o XP que elas
    // concedem é XP de criação de personagem, não XP de progresso — não faz
    // o personagem subir de nível nem serve para comprar mais tarde.
    creation: monta("creation", criacao + ganho, (gasto.creation || 0) + herancas),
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
 * Com `steps`, cobra só os degraus listados — é o caso da SUBIDA de nível,
 * em que o que se paga agora é a diferença do degrau novo, não a habilidade
 * inteira. Sem ele, cobra todos os degraus até o nível do item, que é o caso
 * de arrastá-la para a ficha.
 *
 * @param {Actor} actor
 * @param {Item} skillItem
 * @param {{steps?: string[]}} opts
 * @returns {Array<{id:string, label:string, total:number, left:number,
 *                  reason:string, multiplier:number}>}
 */
export function xpSourceOptions(actor, skillItem, { steps = null } = {}) {
  const access = collectAccessLists(actor);
  const chaves = collectKeySkills(actor);
  const progressao = collectProgressionLists(actor);
  // Os degraus que estão sendo cotados ainda não foram pagos — mesmo que a
  // habilidade já esteja na ficha com o nível novo (é o caso da subida, em
  // que a pergunta vem depois da mudança). Tirá-los da conta é o que faz a
  // pergunta ser sobre o bolso de verdade.
  const bolsos = xpPools(actor, {
    ignore: steps && skillItem?.id ? { itemId: skillItem.id, steps } : null,
  });
  const out = [];
  for (const chave of ["", "creation", "race"]) {
    const bolso = chave === "" ? bolsos.normal : bolsos[chave];
    // Bolso que não existe para este personagem (raça sem XP extra).
    if (bolso.max <= 0 && chave !== "") continue;
    const passos = skillStepCosts(skillItem, access, chaves, progressao, chave);
    const cobrados = steps ? passos.filter((p) => steps.includes(p.level)) : passos;
    const custo = {
      total: cobrados.reduce((n, p) => n + p.total, 0),
      multiplier: cobrados[cobrados.length - 1]?.multiplier ?? 1,
      reason: cobrados[cobrados.length - 1]?.reason || "",
    };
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

/* ======================================================================== */
/*  Nível pelo XP de progresso                                              */
/* ======================================================================== */

/**
 * A tabela de progressão, em pares [nível, XP exigido], do menor para o
 * maior. Vem de CONFIG.LIGEIA.xpTable (1:0, 2:100, 3:210, 4:330, 5:460,
 * 6:600), e é o que decide o nível pelo XP.
 *
 * @returns {Array<[number, number]>}
 */
export function progressionTable() {
  const tabela = CONFIG?.LIGEIA?.xpTable || {};
  return Object.entries(tabela)
    .map(([nivel, xp]) => [Number(nivel), Number(xp)])
    .filter(([n, x]) => Number.isFinite(n) && Number.isFinite(x))
    .sort((a, b) => a[1] - b[1]);
}

/**
 * O nível que este XP DE PROGRESSO concede.
 *
 * O nível sobe sozinho ao cruzar cada marca. Passado o último degrau, o
 * nível para — mas o XP não: ele continua subindo sem teto, só não muda
 * mais o nível.
 *
 * @param {number} xp
 * @returns {number}
 */
export function levelForXp(xp) {
  const pontos = Math.max(0, Number(xp) || 0);
  const tabela = progressionTable();
  if (!tabela.length) return 1;
  let nivel = tabela[0][0];
  for (const [n, exigido] of tabela) {
    if (pontos >= exigido) nivel = n;
  }
  return nivel;
}

/**
 * O próximo degrau da tabela: quanto falta e para que nível.
 *
 * @param {number} xp
 * @returns {{level:number, at:number, missing:number}|null} null no topo
 */
export function nextLevelAt(xp) {
  const pontos = Math.max(0, Number(xp) || 0);
  for (const [n, exigido] of progressionTable()) {
    if (pontos < exigido) return { level: n, at: exigido, missing: exigido - pontos };
  }
  return null; // já no último nível: o XP continua subindo, o nível não
}

/**
 * XP CONCEDIDO por uma complicação.
 *
 * UM valor só: complicação não tem nível, não existe complicação avançada.
 * Vale o que está escrito no próprio item; vazio usa o padrão do sistema
 * (CONFIG.LIGEIA.complicationXp). Aceita fórmula com @variáveis.
 *
 * @param {Item} compItem  item do tipo "complicacao"
 * @returns {number}
 */
export function baseComplicationXp(compItem) {
  const bruto = compItem?.system?.xp;
  // Mesma regra do custo das habilidades: vazio usa o padrão, escrito vale
  // como está — uma complicação que não concede nada pode valer 0.
  if (!custoPreenchido(bruto)) return Math.max(0, Number(CONFIG.LIGEIA?.complicationXp) || 0);
  return Math.max(0, resolveEffectValue(bruto, compItem?.parent));
}

/**
 * Soma o XP CONCEDIDO por todas as complicações do ator. Complicações são
 * o inverso das habilidades: em vez de custar XP, cada uma ADICIONA o seu
 * valor — e ADICIONA ao bolso da CRIAÇÃO de personagem, que é o único XP
 * que elas concedem (ver xpPools).
 *
 * @param {Actor} actor
 * @returns {{ gained: number, perComplication: Array }}
 */
export function computeXpGained(actor) {
  let gained = 0;
  const perComplication = [];
  for (const item of actor.items) {
    if (item.type !== "complicacao") continue;
    const xp = baseComplicationXp(item);
    gained += xp;
    perComplication.push({ id: item.id, name: item.name, xp });
  }
  return { gained, perComplication };
}
