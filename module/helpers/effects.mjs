/**
 * Lógica de efeitos do Ligeia.
 *
 * Um efeito de item está "ativo" (contribuindo) quando:
 *  - o item é passivo OU está ligado (system.active);
 *  - o efeito individual está habilitado (effect.enabled);
 *  - para HABILIDADES, o nível adquirido (system.level) alcança o nível
 *    exigido pelo efeito (effect.level): "all" sempre vale; "B" vale em
 *    B/A/E; "A" vale em A/E; "E" vale só em E.
 */

const LEVEL_ORDER = { B: 1, A: 2, E: 3 };

/**
 * O nível adquirido alcança o nível exigido pelo efeito?
 * @param {string} acquired  "B" | "A" | "E"
 * @param {string} required  "all" | "B" | "A" | "E"
 */
export function levelMeets(acquired, required) {
  if (!required || required === "all") return true;
  const a = LEVEL_ORDER[acquired] || 0;
  const r = LEVEL_ORDER[required] || 0;
  return a >= r;
}

/**
 * O item está "ligado" (passivo sempre conta; ativo precisa de active=true)?
 */
export function itemIsOn(item) {
  const mode = item?.system?.mode;
  if (mode === "active") return !!item.system.active;
  return true; // passivo
}

/**
 * Um efeito específico está contribuindo agora?
 * @param {Item} item
 * @param {object} effect  entrada de system.effects
 */
export function effectIsActive(item, effect) {
  if (!effect || effect.enabled === false) return false;
  if (!itemIsOn(item)) return false;
  // CONDICIONAL: ligado, o efeito só vale enquanto a circunstância durar.
  if (effect.conditional?.enabled && !conditionMet(effect.conditional, item?.parent)) return false;
  // Nível só se aplica a habilidades e complicações. Vale o nível que está
  // sendo ATIVADO, não o adquirido: ativar no Básico uma habilidade que se
  // tem no Épico usa só os efeitos do Básico.
  if (item.type === "habilidade" || item.type === "complicacao") {
    return levelMeets(activationLevelOf(item), effect.level || "all");
  }
  return true;
}

/**
 * Retorna os efeitos ativos de um item (já filtrados por enabled, modo e
 * nível). Útil para somar modificadores.
 * @param {Item} item
 * @returns {Array} efeitos ativos
 */
export function activeEffectsOf(item) {
  const list = item?.system?.effects || [];
  return list.filter((e) => effectIsActive(item, e));
}

/**
 * Coleta todos os efeitos ativos de um ator, de todos os itens.
 * @param {Actor} actor
 * @returns {Array<{item, effect}>}
 */
export function collectActorEffects(actor) {
  const out = [];
  for (const item of actor.items) {
    for (const effect of activeEffectsOf(item)) {
      out.push({ item, effect });
    }
  }
  return out;
}

/* ======================================================================== */
/*  Variáveis (@) e resolução de valores com fórmula                        */
/* ======================================================================== */

/**
 * Dados de rolagem (@variáveis) de um ator, para fórmulas de dano, cura,
 * alcance, área e valores de efeito — ex.: "1d6+@forca", "floor(@nivel/2)".
 * Chaves sem acento (a sintaxe @ do Foundry só aceita ASCII). Vale para
 * personagens e NPCs (mesma ficha).
 */
export function actorRollData(actor) {
  const sys = actor?.system || {};
  const attrs = sys.attributes || {};
  const sec = sys.secondary || {};
  const res = sys.resources || {};
  const num = (v) => Number(v) || 0;
  return {
    // Atributos
    // Usa o TOTAL (base + bônus de atributo); cai na base se ainda não
    // houver derivado calculado.
    forca: num(attrs.forca?.total ?? attrs.forca?.value),
    agilidade: num(attrs.agilidade?.total ?? attrs.agilidade?.value),
    vigor: num(attrs.vigor?.total ?? attrs.vigor?.value),
    mente: num(attrs.mente?.total ?? attrs.mente?.value),
    percepcao: num(attrs.percepcao?.total ?? attrs.percepcao?.value),
    // Secundários (derivados)
    bloqueio: num(sec.bloqueio),
    esquiva: num(sec.esquiva),
    conjuracao: num(sec.conjuracao),
    iniciativa: num(sec.iniciativa),
    deslocamento: num(sec.deslocamento),
    // Progressão
    nivel: num(sys.details?.level) || 1,
    // Recursos (atual e máximo) + sobrevida
    pv: num(res.hp?.value), pvmax: num(res.hp?.max),
    pm: num(res.mp?.value), pmmax: num(res.mp?.max),
    ph: num(res.heroic?.value), phmax: num(res.heroic?.max),
    sobrevida: num(res.hp?.temp),
  };
}

/**
 * Resolve um VALOR que pode ser número ou fórmula DETERMINÍSTICA do Foundry
 * com @variáveis do ator — ex.: "floor(@nivel/2)", "@forca+1". Dados (1d6)
 * NÃO valem aqui; fórmulas inválidas e variáveis desconhecidas resolvem 0.
 *
 * Atenção: valores de efeitos de ITEM são agregados durante o
 * prepareDerivedData, ANTES dos secundários serem recalculados — nessas
 * fórmulas, @bloqueio/@esquiva/@conjuracao/@iniciativa/@deslocamento podem
 * valer 0 (ou o valor do preparo anterior). Prefira atributos e @nivel.
 */
export function resolveEffectValue(raw, actor, extra = null) {
  if (raw === null || raw === undefined || raw === "") return 0;
  const direct = Number(raw);
  if (Number.isFinite(direct)) return direct;
  try {
    const R = globalThis.Roll;
    // `extra` acrescenta variáveis além das do personagem — é por aqui que
    // @gasto (o recurso escolhido na ativação) entra nas fórmulas.
    const dados = extra && typeof extra === "object"
      ? { ...actorRollData(actor), ...extra }
      : actorRollData(actor);
    const expr = R.replaceFormulaData(String(raw), dados, { missing: "0", warn: false });
    const v = R.safeEval(expr);
    return Number.isFinite(v) ? v : 0;
  } catch (e) {
    return 0;
  }
}

/**
 * Índice de uma ação dentro do item.
 *
 * O normal é procurar pelo próprio objeto, mas a execução pode trabalhar
 * sobre uma CÓPIA da ação (é o que o custo escolhido na ativação faz, para
 * somar o gasto no dano e na área sem gravar nada no item). A cópia carrega
 * `_actionIndex`, e é ele que vale quando existe.
 */
export function actionIndexOf(item, action) {
  const i = Number(action?._actionIndex);
  if (Number.isInteger(i) && i >= 0) return i;
  return (item?.system?.actions || []).indexOf(action);
}

/* ======================================================================== */
/*  Palavras arcanas                                                        */
/* ======================================================================== */

/** Quantas palavras arcanas cada círculo de magia comporta. */
export const WORDS_BY_TIER = { "Menor": 1, "Intermediária": 2, "Maior": 3 };

/**
 * Prefixo do alvo do efeito que CRIA UMA EMANAÇÃO — uma aura que acompanha
 * quem carrega o efeito. O que vem depois do prefixo é o nome da ação que a
 * aura dispara a cada turno em quem estiver dentro; vazio = a aura é só o
 * círculo marcado no mapa.
 */
export const EMANATION_TARGET_PREFIX = "emanacao:";

/** Prefixo dos alvos de efeito que mexem nas AÇÕES por rodada. */
export const ACTION_TARGET_PREFIX = "acao:";

/** Alvo do efeito que libera a CORRIDA (duplo deslocamento sem a padrão). */
export const RUN_TARGET = "corrida";

/**
 * Alvo que concede um TURNO INTEIRO a mais: o valor entra em todos os tipos
 * de ação de uma vez. "+1 turno" dá uma padrão, uma de movimento, uma
 * simples e uma reação a mais.
 */
export const TURN_TARGET = "turno";

/** Prefixo dos alvos de efeito que valem só para uma palavra arcana. */
export const WORD_TARGET_PREFIX = "conjuracao:";

/**
 * Prefixo dos alvos que valem só nas rolagens para RESISTIR a efeitos de
 * uma condição: "resistir:cego" dá bônus nos testes contra o que cega.
 */
export const RESIST_TARGET_PREFIX = "resistir:";

/* ======================================================================== */
/*  Adjacência: bônus que dependem de quem está em volta                    */
/* ======================================================================== */

/**
 * Os três efeitos que olham para quem está ADJACENTE na hora da rolagem.
 *
 *  - adjAlliesFoe   aliados em volta do ALVO — o cerco, o flanqueamento;
 *  - adjAlliesSelf  aliados em volta de QUEM ROLA — lutar lado a lado;
 *  - adjEnemiesSelf inimigos em volta de QUEM ROLA — estar cercado.
 *
 * Nos três o VALOR conta uma vez a cada `per` criaturas, e um valor
 * negativo é penalidade. Nada aqui é intrinsecamente bom ou ruim: "+1 a
 * cada 2 aliados ao redor do alvo" e "-2 por inimigo ao meu redor" são a
 * mesma mecânica com sinais e contagens diferentes.
 *
 * Como qualquer outro bônus, cada um mira TODAS as rolagens ou uma em
 * particular — um atributo, "ataque", "defesa" e o que mais houver na
 * lista de alvos de rolagem.
 */
export const ADJACENCY_TYPES = new Set(["adjAlliesFoe", "adjAlliesSelf", "adjEnemiesSelf"]);

/** O rótulo de cada um, para as fichas e para o cartão da rolagem. */
export const ADJACENCY_LABELS = {
  adjAlliesFoe: "Por aliados adjacentes ao alvo",
  adjAlliesSelf: "Por aliados adjacentes a você",
  adjEnemiesSelf: "Por inimigos adjacentes a você",
};

/** O rótulo curto, para o cartão. */
export const ADJACENCY_SHORT = {
  adjAlliesFoe: "cerco ao alvo",
  adjAlliesSelf: "aliados ao redor",
  adjEnemiesSelf: "inimigos ao redor",
};

/* ======================================================================== */
/*  Tipos de criatura                                                       */
/* ======================================================================== */

/**
 * Prefixo dos alvos de efeito que valem só CONTRA um tipo de criatura:
 * "criatura:morto_vivo" dá o bônus (ou a penalidade, com valor negativo) nas
 * rolagens e no dano contra mortos-vivos.
 *
 * É o mesmo desenho das palavras arcanas e das tipagens de arma, com uma
 * diferença: quem decide não é o item na mão de quem ataca, e sim o TIPO DE
 * QUEM ESTÁ DO OUTRO LADO.
 */
export const CREATURE_TARGET_PREFIX = "criatura:";

/** Alvo que vale contra QUALQUER tipo de criatura (a contraparte de "arma"). */
export const CREATURE_ANY_TARGET = "criatura";

/**
 * O tipo de criatura de uma ficha. Sem campo gravado — ficha antiga, ou de
 * um tipo de documento que não o tenha — vale humanoide, que é o padrão de
 * personagens e de NPCs.
 *
 * @param {Actor} actor
 * @returns {string} o id do tipo
 */
export function creatureTypeOf(actor) {
  const t = String(actor?.system?.details?.creatureType || "").trim();
  return t || "humanoide";
}

/**
 * O rótulo de um tipo de criatura ("morto_vivo" → "Morto-Vivo").
 *
 * Aceita também a chave com linhagem ("humanoide:elfo" → "Humanoide (elfo)"),
 * que é o que o cartão da rolagem mostra.
 */
export function creatureTypeLabel(id) {
  const bruto = String(id || "");
  const corte = bruto.indexOf(":");
  if (corte < 0) return CONFIG?.LIGEIA?.creatureTypes?.[bruto] || bruto;
  const tipo = bruto.slice(0, corte);
  const linhagem = bruto.slice(corte + 1).replace(/_/g, " ");
  const nome = CONFIG?.LIGEIA?.creatureTypes?.[tipo] || tipo;
  return linhagem ? `${nome} (${linhagem})` : nome;
}

/**
 * Tipos de criatura como ALVOS de efeito, para os seletores das fichas.
 *
 * Mora aqui, e não numa ficha, porque os três lugares de efeito do sistema
 * (efeito do item, efeito que a ação aplica e efeito ativo na ficha)
 * precisam da mesma lista.
 *
 * @returns {Record<string,string>} alvo → rótulo
 */
export function tiposDeCriaturaComoAlvos() {
  const out = { [CREATURE_ANY_TARGET]: "Criatura (qualquer tipo)" };
  for (const [id, label] of Object.entries(CONFIG?.LIGEIA?.creatureTypes || {})) {
    // Com os dois-pontos no fim: o alvo aceita um ARGUMENTO ao lado — a
    // raça ou a herança — e o campo de texto aparece por causa dele
    // (ver targetArgPrefix). Vazio vale para o tipo inteiro.
    out[`${CREATURE_TARGET_PREFIX}${id}:`] = `Criatura — ${label}`;
  }
  return out;
}

/**
 * Um alvo "criatura:…" desmontado: o tipo e, se houver, a raça ou herança
 * exigida. Aceita as duas grafias — "criatura:humanoide" das primeiras
 * versões e "criatura:humanoide:" de hoje, que são a mesma coisa.
 *
 * @param {string} alvo
 * @returns {{tipo:string, exige:string}}
 */
export function splitCreatureTarget(alvo) {
  const t = String(alvo || "");
  if (t === CREATURE_ANY_TARGET) return { tipo: CREATURE_ANY_TARGET, exige: "" };
  if (!t.startsWith(CREATURE_TARGET_PREFIX)) return { tipo: "", exige: "" };
  const resto = t.slice(CREATURE_TARGET_PREFIX.length);
  const corte = resto.indexOf(":");
  if (corte < 0) return { tipo: resto, exige: "" };
  return { tipo: resto.slice(0, corte), exige: resto.slice(corte + 1).trim() };
}

/** A chave do balde de modificadores: "humanoide" ou "humanoide:elfo". */
export function creatureModKey(alvo) {
  const { tipo, exige } = splitCreatureTarget(alvo);
  if (!tipo) return "";
  return exige ? `${tipo}:${normalizeKey(exige)}` : tipo;
}

/**
 * Esta ficha é desta raça ou desta herança?
 *
 * Um humanoide é sempre humanoide de ALGUMA coisa, e um efeito pode mirar
 * essa coisa: "contra elfos", "contra celestiais". A comparação é por nome
 * normalizado, e vale tanto para a raça quanto para a herança — celestial
 * costuma ser herança, élfico costuma ser raça, e o efeito não precisa
 * saber qual dos dois.
 *
 * @param {Actor} actor
 * @param {string} nome  o nome procurado (já normalizado ou não)
 * @returns {boolean}
 */
export function hasLineage(actor, nome) {
  const procurado = normalizeKey(nome);
  if (!procurado) return true; // sem exigência, qualquer linhagem serve
  for (const item of actor?.items || []) {
    if (item.type !== "raca" && item.type !== "heranca") continue;
    if (normalizeKey(item.name) === procurado) return true;
  }
  return false;
}

/**
 * Esta ficha casa com a chave de um balde de criatura?
 *
 * @param {Actor} actor
 * @param {string} chave  "criatura" (qualquer), "humanoide" ou "humanoide:elfo"
 * @returns {boolean}
 */
export function creatureMatchesKey(actor, chave) {
  if (!chave) return false;
  if (chave === CREATURE_ANY_TARGET) return true;
  const corte = String(chave).indexOf(":");
  const tipo = corte < 0 ? chave : chave.slice(0, corte);
  const exige = corte < 0 ? "" : chave.slice(corte + 1);
  if (creatureTypeOf(actor) !== tipo) return false;
  return hasLineage(actor, exige);
}

/**
 * Prefixo dos alvos que valem só nas ações de um ITEM da ficha:
 * "item:Espada Longa" dá o bônus em qualquer ação daquela espada.
 * Casa pelo nome, normalizado, para sobreviver a cópias entre fichas.
 */
export const ITEM_TARGET_PREFIX = "item:";

/**
 * Separador entre o item e a AÇÃO dele na chave dos modificadores por item.
 * "espada longa" vale em todas as ações; "espada longa@@golpe pesado" só
 * naquela.
 */
export const ITEM_ACTION_SEP = "@@";

/**
 * O texto parece um CÓDIGO de documento do Foundry, e não um nome?
 *
 * São duas formas: o id curto que o botão "Copiar id" dá (16 caracteres
 * alfanuméricos) e o caminho completo de "Copiar UUID"
 * (Actor.RVYdEOCb3Y5SoUsy.Item.p78bWPk7eoIYgqd1).
 */
export function looksLikeDocId(s) {
  const t = String(s || "").trim();
  if (!t) return false;
  if (/^[A-Za-z0-9]{16}$/.test(t)) return true;
  return /^[A-Za-z]+\.[A-Za-z0-9]{16}(\.[A-Za-z]+\.[A-Za-z0-9]{16})*$/.test(t);
}

/**
 * A chave de um item no balde de modificadores.
 *
 * Por NOME, a chave é o nome normalizado — assim a espada continua
 * reconhecida depois de copiada para outra ficha, onde o id é outro. Por
 * CÓDIGO, a chave guarda o texto exato: id é sensível a maiúsculas e não
 * pode passar pelo normalizador.
 */
export function itemTargetKey(arg) {
  const t = String(arg || "").trim();
  if (!t) return "";
  return looksLikeDocId(t) ? `#id:${t}` : normalizeKey(t);
}

/**
 * Palavras arcanas VÁLIDAS de uma magia: as preenchidas, até o limite do
 * círculo (Menor 1, Intermediária 2, Maior 3). Baixar o círculo deixa de
 * contar as palavras excedentes, em vez de manter um bônus invisível.
 *
 * REPETIÇÕES CONTAM: uma magia com "ácida, ácida" usa a palavra duas vezes,
 * então um bônus de +1 em conjurações de ácida rende +2. Por isso a lista
 * sai com as repetições, e não como um conjunto.
 *
 * @param {Item} item
 * @returns {string[]} pode conter a mesma palavra mais de uma vez
 */
export function arcaneWordsOf(item) {
  if (item?.type !== "magia") return [];
  const sys = item.system || {};
  const limite = WORDS_BY_TIER[sys.tier] ?? 1;
  const todas = [sys.wordId, sys.wordId2, sys.wordId3];
  const out = [];
  for (let i = 0; i < limite; i++) {
    const w = String(todas[i] || "").trim();
    if (w) out.push(w);
  }
  return out;
}

/* ======================================================================== */
/*  Tipagens de arma                                                        */
/* ======================================================================== */

/** Prefixo dos alvos de efeito que valem só para UMA tipagem de arma. */
export const WEAPON_TAG_PREFIX = "arma:";

/** Alvo que vale para QUALQUER arma tipada (a contraparte de "conjuracao"). */
export const WEAPON_ANY_TARGET = "arma";

/**
 * Normaliza um nome de tipagem para virar id: minúsculas, sem acento, com
 * underscore no lugar dos espaços. É o que permite ao campo livre
 * ("outras tipagens") casar com um efeito mirado na mesma tipagem.
 * @param {string} nome
 * @returns {string}
 */
export function weaponTagId(nome) {
  return String(nome || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .trim().toLowerCase().replace(/\s+/g, "_");
}

/**
 * TIPAGENS de um item, como ids.
 *
 * Diferente das palavras arcanas, não há teto: uma arma pode ter quantas
 * tipagens quiser. Junta as marcadas na lista do livro com as digitadas no
 * campo livre, sem repetir — uma tipagem marcada duas vezes é a mesma
 * tipagem, então não acumula (ao contrário das palavras arcanas, em que a
 * repetição é deliberada e conta de novo).
 *
 * @param {Item} item
 * @returns {string[]} ids únicos
 */
export function weaponTagsOf(item) {
  const sys = item?.system || {};
  const marcadas = Array.isArray(sys.tags) ? sys.tags : [];
  // tagsExtra é o campo ANTIGO (tipagens livres separadas por vírgula). A
  // migração do item junta tudo em `tags`, mas ele continua sendo lido aqui
  // para que um mundo ainda não migrado não perca as tipagens.
  const livres = String(sys.tagsExtra || "").split(",");
  const out = [];
  for (const t of [...marcadas, ...livres]) {
    const id = weaponTagId(t);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * Tipagens de um item para EXIBIR: o id usado na comparação e o rótulo tal
 * como deve aparecer na tela.
 *
 * Uma tipagem inventada é guardada com o texto que a pessoa digitou
 * ("Forja Anã"), e não com o id normalizado, para que a acentuação e as
 * maiúsculas sobrevivam. O id continua sendo a forma normalizada, que é o
 * que os efeitos comparam.
 *
 * @param {Item} item
 * @returns {Array<{id:string, label:string}>}
 */
export function weaponTagEntriesOf(item) {
  const sys = item?.system || {};
  const guardadas = [
    ...(Array.isArray(sys.tags) ? sys.tags : []),
    ...String(sys.tagsExtra || "").split(","),
  ];
  const vistos = new Set();
  const out = [];
  for (const bruto of guardadas) {
    const id = weaponTagId(bruto);
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    out.push({ id, label: weaponTagLabel(bruto) });
  }
  return out;
}

/**
 * Rótulo de exibição de uma tipagem.
 *
 * Recebe o que está guardado, que pode ser um id do livro ("duas_maos") ou
 * o texto que a pessoa digitou ("Forja Anã"). No primeiro caso devolve o
 * rótulo do livro; no segundo, o próprio texto, limpo.
 *
 * @param {string} guardado
 * @returns {string}
 */
export function weaponTagLabel(guardado) {
  const bruto = String(guardado || "").trim();
  if (!bruto) return "";
  const doLivro = CONFIG?.LIGEIA?.weaponTags?.[bruto]
    || CONFIG?.LIGEIA?.weaponTags?.[weaponTagId(bruto)];
  if (doLivro) return doLivro;
  // Texto digitado: fica como está. Só um id cru (sem espaço, com
  // underscore) é reconstruído em palavras.
  if (/^[a-z0-9]+(_[a-z0-9]+)*$/.test(bruto) && bruto.includes("_")) {
    return bruto.split("_").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
  }
  return bruto;
}

/**
 * As categorias de DEFESA como alvos de efeito, com rótulo legível.
 *
 * Além de "Defesa (qualquer)", há a origem do ataque (corpo a corpo, à
 * distância, magia) e a combinação dela com o atributo que defende —
 * "Esquiva contra magia", "Bloqueio corpo a corpo".
 *
 * @returns {Record<string,string>}
 */
export function defesasComoAlvos() {
  const rotuloOrigem = { Melee: "corpo a corpo", Ranged: "à distância", Magia: "magia" };
  const rotuloAttr = { esquiva: "Esquiva", bloqueio: "Bloqueio" };
  const out = {
    defense: "Defesa (qualquer)",
    defenseMelee: "Defesa (corpo a corpo)",
    defenseRanged: "Defesa (à distância)",
    defenseMagia: "Defesa (magia)",
  };
  for (const a of DEFENSE_ATTRS) {
    for (const o of ATTACK_ORIGINS) {
      out[`${a}${o}`] = `${rotuloAttr[a]} (${rotuloOrigem[o]})`;
    }
  }
  return out;
}

/**
 * Tipagens que o mundo já conhece, para sugerir no campo de texto.
 *
 * O alvo de arma é digitado (ver tipagensComoAlvos), então a lista do livro
 * vira sugestão de autocompletar em vez de um seletor.
 *
 * @returns {string[]} rótulos em ordem alfabética
 */
export function tipagensConhecidas() {
  const vistos = new Map();
  for (const [id, label] of Object.entries(CONFIG?.LIGEIA?.weaponTags || {})) vistos.set(id, label);
  const varrer = (itens) => {
    for (const it of itens || []) {
      const guardadas = [
        ...(Array.isArray(it?.system?.tags) ? it.system.tags : []),
        ...String(it?.system?.tagsExtra || "").split(","),
      ];
      for (const t of guardadas) {
        const id = weaponTagId(t);
        if (id && !vistos.has(id)) vistos.set(id, weaponTagLabel(t));
      }
    }
  };
  try {
    varrer(globalThis.game?.items);
    for (const a of globalThis.game?.actors || []) varrer(a.items);
  } catch (e) { /* fora de um mundo carregado */ }
  return [...vistos.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/**
 * Condições como alvos de RESISTÊNCIA: "resistir:cego" dá bônus nas
 * rolagens para se livrar do que cega.
 *
 * @returns {Record<string,string>}
 */
export function resistenciasComoAlvos() {
  const out = {};
  for (const [id, def] of Object.entries(CONFIG?.LIGEIA?.conditions || {})) {
    out[`${RESIST_TARGET_PREFIX}${id}`] = `Resistir — ${def?.label || id}`;
  }
  return out;
}

/**
 * Tipagens de arma como ALVOS de efeito, para os seletores das fichas.
 *
 * Além das tipagens do livro, inclui as que o mundo já usa em alguma arma
 * (campo "outras tipagens"), senão não haveria como mirar uma tipagem
 * inventada. O alvo "arma" puro vale para qualquer arma tipada.
 *
 * Mora aqui, e não numa ficha, porque os três lugares de efeito do sistema
 * (item, ação e efeito ativo) precisam da mesma lista.
 *
 * @returns {Record<string,string>} alvo → rótulo
 */
export function tipagensComoAlvos() {
  // "Arma — digite a tipagem" é um prefixo com argumento: escolhido no
  // seletor, o nome da tipagem vai no campo ao lado (ver mergeTargetArg).
  const out = { [WEAPON_TAG_PREFIX]: "Arma — tipagem (digite)" };
  const ids = Object.keys(CONFIG?.LIGEIA?.weaponTags || {});
  // tipagem inventada → rótulo como foi digitado (a primeira grafia vista)
  const extras = new Map();
  const varrer = (itens) => {
    for (const it of itens || []) {
      const guardadas = [
        ...(Array.isArray(it?.system?.tags) ? it.system.tags : []),
        ...String(it?.system?.tagsExtra || "").split(","),
      ];
      for (const t of guardadas) {
        const id = weaponTagId(t);
        if (id && !ids.includes(id) && !extras.has(id)) extras.set(id, weaponTagLabel(t));
      }
    }
  };
  try {
    varrer(globalThis.game?.items);
    for (const a of globalThis.game?.actors || []) varrer(a.items);
  } catch (e) { /* fora de um mundo carregado: só a lista do livro */ }
  return out;
}

/* ======================================================================== */
/*  Agregação e aplicação de modificadores                                  */
/* ======================================================================== */

// Atributos primários e secundários reconhecidos como alvo de efeitos.
const PRIMARY_ATTRS = ["forca", "agilidade", "vigor", "mente", "percepcao"];
const SECONDARY_ATTRS = ["bloqueio", "esquiva", "conjuracao", "iniciativa"];
// Alvos de rolagem que não são um atributo específico.
//  - all                : vale para toda e qualquer rolagem
//  - attack / defense   : qualquer ataque / qualquer defesa (como antes)
//  - attackMelee/Ranged : só ataques de ações marcadas (ou não) como
//                         "esta ação é corpo a corpo"
//  - defenseMelee/Ranged: só defesas CONTRA ataques corpo a corpo / à distância
// Atributos de defesa que ganham categorias próprias por origem do ataque.
export const DEFENSE_ATTRS = ["esquiva", "bloqueio"];
// Origens de um ataque, do ponto de vista de quem se defende.
export const ATTACK_ORIGINS = ["Melee", "Ranged", "Magia"];

const ROLL_CATEGORIES = [
  "all", "attack", "defense",
  "attackMelee", "attackRanged",
  // Defesa por ORIGEM do ataque: corpo a corpo, à distância e magia.
  "defenseMelee", "defenseRanged", "defenseMagia",
  // E a combinação ATRIBUTO × ORIGEM: "esquiva contra magias",
  // "bloqueio contra ataques à distância"...
  ...DEFENSE_ATTRS.flatMap((a) => ATTACK_ORIGINS.map((o) => `${a}${o}`)),
];
// Recursos/derivados que aceitam +N via efeito "stat".
const STAT_TARGETS = ["hp", "mp", "heroic", "deslocamento"];

/**
 * Estrutura zerada de modificadores.
 */
function emptyMods() {
  const attr = {};
  // bonus     = bônus SÓ NA ROLAGEM daquele atributo (não muda o atributo)
  // attrBonus = bônus no VALOR do atributo (muda a ficha e o que dele deriva)
  // dice     = dados de melhoria NO ATRIBUTO (aparecem na ficha)
  // rollDice = dados que valem SÓ na rolagem (não mexem no atributo)
  for (const k of [...PRIMARY_ATTRS, ...SECONDARY_ATTRS]) attr[k] = { bonus: 0, attrBonus: 0, dice: 0, rollDice: 0, set: null, reroll1: 0, reroll6: 0, critBonus: 0, failBonus: 0 };
  // Tamanho: shift = categorias a mover (soma); set = categoria fixada.
  const size = { shift: 0, set: null };
  const roll = {};
  for (const k of ROLL_CATEGORIES) roll[k] = { bonus: 0, dice: 0, reroll1: 0, reroll6: 0, critBonus: 0, failBonus: 0 };
  const stat = {};
  for (const k of STAT_TARGETS) stat[k] = 0;
  // Bônus de conjuração restritos a uma PALAVRA ARCANA. Preenchido sob
  // demanda: palavra → mesmos campos de uma categoria de rolagem.
  const word = {};
  // Bônus restritos a uma TIPAGEM de arma, no mesmo molde. A chave
  // WEAPON_ANY_TARGET ("arma") guarda o que vale para qualquer arma tipada.
  const weapon = {};
  // Bônus (ou penalidades) CONTRA um tipo de criatura, no mesmo molde. A
  // chave CREATURE_ANY_TARGET ("criatura") guarda o que vale contra todos.
  const creature = {};
  // ADJACÊNCIA: bônus que dependem de quem está em volta na hora da
  // rolagem — e por isso não podem ser somados aqui. Ficam guardados como
  // uma LISTA por alvo de rolagem ("all", "attack", "forca"…), cada
  // entrada com o seu "a cada quantos"; quem conta as criaturas e fecha a
  // soma é adjacencyMods, em helpers/dice.mjs.
  const adjacency = {};
  // Bônus para RESISTIR a efeitos de uma condição: condição → modificadores.
  const resist = {};
  // Bônus nas ações de um ITEM específico: nome normalizado → modificadores.
  const perItem = {};
  // IMUNIDADES declaradas por efeitos: cada balde guarda chaves normalizadas.
  const immune = { damage: new Set(), condition: new Set(), label: new Set(), item: new Set() };
  // CRÍTICO AUTOMÁTICO: conjunto de alvos de rolagem em que o personagem
  // crita sem precisar dos dados (mesmos alvos do bônus de rolagem).
  const autocrit = new Set();
  // ECONOMIA DE AÇÕES: quantas ações de cada tipo o efeito dá (ou tira, com
  // valor negativo) por rodada, e se ele libera a CORRIDA — passar do
  // deslocamento gastando só a ação de movimento.
  const actions = { standard: 0, movement: 0, simple: 0, reaction: 0, run: false };
  return { attr, roll, stat, size, word, weapon, creature, adjacency, resist, perItem, immune, autocrit, actions };
}

/**
 * Combina dois valores de reroll (cada um número ≥0 ou "all"/Infinity).
 * "all" sempre vence; senão soma as contagens.
 */
function combineReroll(a, b) {
  const aAll = a === "all" || a === Infinity;
  const bAll = b === "all" || b === Infinity;
  if (aAll || bAll) return Infinity;
  return (Number(a) || 0) + (Number(b) || 0);
}

/**
 * Aplica um único efeito (já ativo) à estrutura de modificadores.
 *  - bonus: +valor na ROLAGEM do destino (atributo ou categoria). O valor do
 *           atributo na ficha NÃO muda. NEGATIVO reduz.
 *  - attr:  +valor no ATRIBUTO em si (reflete na ficha, nos secundários
 *           derivados e em tudo que usa o atributo). NEGATIVO reduz.
 *  - dice:  +dados de melhoria no ATRIBUTO (aparecem na ficha).
 *  - rollDice: +dados de melhoria SÓ NA ROLAGEM — não alteram o atributo,
 *           então não mexem em PV/PM nem no que deriva dele.
 *  - dice:  +valor de dados de melhoria ao destino. NEGATIVO reduz/dá desvantagem.
 *  - stat:  +valor a um recurso/derivado (hp/mp/heroic/deslocamento). NEGATIVO reduz.
 *  - set:   define (sobrescreve) o valor de um atributo.
 *  - reroll1: rerrola dados que caem 1 (valor = quantos, ou "all").
 *  - reroll6: rerrola dados que caem 6 (valor = quantos, ou "all").
 */
function applyEffectToMods(mods, effect, actor) {
  const t = effect.target || "all";

  // CRÍTICO AUTOMÁTICO: marca o alvo de rolagem em que o personagem crita
  // sem depender dos dados. Aceita os mesmos alvos do bônus de rolagem, e
  // por isso é resolvido ANTES dos baldes por prefixo: o balde da palavra
  // arcana (e os outros) só conhece tipos que viram número, e deixava cair
  // no chão um crítico mirado numa palavra.
  //
  // O alvo é guardado na forma CANÔNICA — a mesma com que o balde do item
  // guarda a chave dele —, para que a hora de casar não precise adivinhar
  // acento, caixa ou o "@@ação" no fim.
  if (effect.type === "autocrit") {
    let alvo = String(t);
    if (alvo.startsWith(ITEM_TARGET_PREFIX)) {
      const base = itemTargetKey(alvo.slice(ITEM_TARGET_PREFIX.length));
      if (!base) return;
      const soAcao = normalizeKey(effect.targetAction || "");
      alvo = `${ITEM_TARGET_PREFIX}${base}${soAcao ? `${ITEM_ACTION_SEP}${soAcao}` : ""}`;
    }
    mods.autocrit.add(alvo);
    return;
  }
  // Valor: número ou fórmula com as @variáveis do dono do efeito.
  const v = resolveEffectValue(effect.value, actor);

  // Alvo "conjuracao:<palavra>": vale só para magias que tenham aquela
  // palavra arcana. Vive num balde à parte, somado na hora da rolagem
  // (ver dice.mjs), e acumula quando a magia casa com mais de um efeito.
  if (t.startsWith(WORD_TARGET_PREFIX)) {
    const palavra = t.slice(WORD_TARGET_PREFIX.length);
    if (!palavra) return;
    const alvo = (mods.word[palavra] ||= {
      bonus: 0, dice: 0, rollDice: 0, reroll1: 0, reroll6: 0, critBonus: 0, failBonus: 0,
    });
    switch (effect.type) {
      case "bonus": case "attr": alvo.bonus += v; break;
      case "dice": alvo.dice += v; break;
      case "rollDice": alvo.rollDice += v; break;
      case "reroll1": alvo.reroll1 = combineReroll(alvo.reroll1, effect.rerollAll ? "all" : v); break;
      case "reroll6": alvo.reroll6 = combineReroll(alvo.reroll6, effect.rerollAll ? "all" : v); break;
      case "crit": alvo.critBonus += v; break;
      case "fumble": alvo.failBonus += v; break;
      default: break; // os demais tipos não fazem sentido por palavra
    }
    return;
  }

  // IMUNIDADE: não é um número, é uma trava. O alvo diz a QUE se é imune.
  if (effect.type === "immune") {
    const bruto = String(effect.target || "").trim();
    if (!bruto) return;
    // "dano:fogo", "condicao:cego", "efeito:Maldição", "item:Espada"
    const sep = bruto.indexOf(":");
    const tipo = sep > 0 ? bruto.slice(0, sep) : "dano";
    const chave = sep > 0 ? bruto.slice(sep + 1) : bruto;
    if (!chave) return;
    const balde = { dano: "damage", condicao: "condition", efeito: "label", item: "item" }[tipo];
    if (!balde) return;
    // Tipo de dano e condição são ids; nome de efeito e de item são texto
    // digitado, então entram normalizados para casar sem acento nem caixa.
    mods.immune[balde].add(balde === "damage" || balde === "condition" ? chave : normalizeKey(chave));
    return;
  }


  // AÇÕES POR RODADA: o alvo diz QUAL ação ("acao:standard") e o valor,
  // quantas a mais — ou a menos, se for negativo.
  //
  // Dois alvos não são um tipo de ação:
  //   "acao:turno" — um TURNO inteiro a mais: soma o valor em todos os
  //                  tipos de uma vez (padrão, movimento, simples, reação).
  //   "corrida"    — não conta número nenhum: é a licença de correr
  //                  pagando só a ação de movimento.
  if (effect.type === "action") {
    const bruto = String(effect.target || "").trim();
    if (bruto === RUN_TARGET) { mods.actions.run = true; return; }
    const tipo = bruto.startsWith(ACTION_TARGET_PREFIX)
      ? bruto.slice(ACTION_TARGET_PREFIX.length) : bruto;
    if (tipo === TURN_TARGET) {
      for (const k of Object.keys(mods.actions)) {
        if (k !== "run") mods.actions[k] += v;
      }
      return;
    }
    if (!(tipo in mods.actions) || tipo === "run") return;
    mods.actions[tipo] += v;
    return;
  }

  // Alvo "resistir:<condicao>": vale nas rolagens para se livrar de um
  // efeito que aplica aquela condição.
  if (t.startsWith(RESIST_TARGET_PREFIX)) {
    const cond = t.slice(RESIST_TARGET_PREFIX.length);
    if (!cond) return;
    const alvo = (mods.resist[cond] ||= {
      bonus: 0, dice: 0, rollDice: 0, reroll1: 0, reroll6: 0, critBonus: 0, failBonus: 0,
    });
    switch (effect.type) {
      case "bonus": case "attr": alvo.bonus += v; break;
      case "dice": alvo.dice += v; break;
      case "rollDice": alvo.rollDice += v; break;
      case "reroll1": alvo.reroll1 = combineReroll(alvo.reroll1, effect.rerollAll ? "all" : v); break;
      case "reroll6": alvo.reroll6 = combineReroll(alvo.reroll6, effect.rerollAll ? "all" : v); break;
      case "crit": alvo.critBonus += v; break;
      case "fumble": alvo.failBonus += v; break;
      default: break;
    }
    return;
  }

  // Alvo "item:<nome ou código>": vale nas ações daquele item da ficha —
  // em todas, ou só numa delas quando o campo "ação" estiver preenchido.
  if (t.startsWith(ITEM_TARGET_PREFIX)) {
    const base = itemTargetKey(t.slice(ITEM_TARGET_PREFIX.length));
    if (!base) return;
    const soAcao = normalizeKey(effect.targetAction || "");
    const nome = soAcao ? `${base}${ITEM_ACTION_SEP}${soAcao}` : base;
    const alvo = (mods.perItem[nome] ||= {
      bonus: 0, dice: 0, rollDice: 0, reroll1: 0, reroll6: 0, critBonus: 0, failBonus: 0, damage: 0,
    });
    switch (effect.type) {
      case "bonus": case "attr": alvo.bonus += v; break;
      case "dice": alvo.dice += v; break;
      case "rollDice": alvo.rollDice += v; break;
      case "reroll1": alvo.reroll1 = combineReroll(alvo.reroll1, effect.rerollAll ? "all" : v); break;
      case "reroll6": alvo.reroll6 = combineReroll(alvo.reroll6, effect.rerollAll ? "all" : v); break;
      case "crit": alvo.critBonus += v; break;
      case "fumble": alvo.failBonus += v; break;
      case "damage": alvo.damage += v; break;
      default: break;
    }
    return;
  }

  // Alvo "arma" (qualquer tipagem) ou "arma:<tipagem>": vale só para ações
  // de itens que carregam a tipagem. Mesmo balde separado das palavras.
  if (t === WEAPON_ANY_TARGET || t.startsWith(WEAPON_TAG_PREFIX)) {
    const tipagem = t === WEAPON_ANY_TARGET ? WEAPON_ANY_TARGET : t.slice(WEAPON_TAG_PREFIX.length);
    if (!tipagem) return;
    const alvo = (mods.weapon[tipagem] ||= {
      bonus: 0, dice: 0, rollDice: 0, reroll1: 0, reroll6: 0, critBonus: 0, failBonus: 0, damage: 0,
    });
    switch (effect.type) {
      case "bonus": case "attr": alvo.bonus += v; break;
      case "dice": alvo.dice += v; break;
      case "rollDice": alvo.rollDice += v; break;
      case "reroll1": alvo.reroll1 = combineReroll(alvo.reroll1, effect.rerollAll ? "all" : v); break;
      case "reroll6": alvo.reroll6 = combineReroll(alvo.reroll6, effect.rerollAll ? "all" : v); break;
      case "crit": alvo.critBonus += v; break;
      case "fumble": alvo.failBonus += v; break;
      // Dano por tipagem: "+1 de dano com armas de Haste".
      case "damage": alvo.damage += v; break;
      default: break;
    }
    return;
  }

  // Alvo "criatura" (qualquer tipo) ou "criatura:<tipo>": vale CONTRA quem
  // é daquele tipo — a rolagem de ataque quando o outro lado é todo dele, e
  // o dano criatura por criatura. Valor negativo é penalidade: "-1 contra
  // fadas" se escreve com valor -1, como em qualquer outro alvo.
  if (t === CREATURE_ANY_TARGET || t.startsWith(CREATURE_TARGET_PREFIX)) {
    // A chave guarda o tipo e, quando houver, a raça ou herança exigida:
    // "morto_vivo" ou "humanoide:elfo".
    const tipo = t === CREATURE_ANY_TARGET ? CREATURE_ANY_TARGET : creatureModKey(t);
    if (!tipo) return;
    const alvo = (mods.creature[tipo] ||= {
      bonus: 0, dice: 0, rollDice: 0, reroll1: 0, reroll6: 0, critBonus: 0, failBonus: 0, damage: 0,
    });
    switch (effect.type) {
      case "bonus": case "attr": alvo.bonus += v; break;
      case "dice": alvo.dice += v; break;
      case "rollDice": alvo.rollDice += v; break;
      case "reroll1": alvo.reroll1 = combineReroll(alvo.reroll1, effect.rerollAll ? "all" : v); break;
      case "reroll6": alvo.reroll6 = combineReroll(alvo.reroll6, effect.rerollAll ? "all" : v); break;
      case "crit": alvo.critBonus += v; break;
      case "fumble": alvo.failBonus += v; break;
      // "+2 de dano contra mortos-vivos".
      case "damage": alvo.damage += v; break;
      default: break;
    }
    return;
  }

  // ADJACÊNCIA: "+1 a cada 2 aliados adjacentes ao alvo", "-2 por inimigo
  // adjacente a mim". O valor não pode ser somado agora, porque depende de
  // quem está em volta na hora da rolagem — fica guardado com o seu "a
  // cada", e a conta fecha em adjacencyMods.
  if (ADJACENCY_TYPES.has(effect.type)) {
    const per = Math.max(1, Math.round(resolveEffectValue(effect.per ?? "1", actor) || 1));
    (mods.adjacency[t] ||= []).push({ kind: effect.type, value: v, per });
    return;
  }

  if (effect.type === "bonus") {
    // SÓ rolagem: nunca altera o valor do atributo (ver prepareDerivedData).
    if (mods.attr[t]) mods.attr[t].bonus += v;
    else if (mods.roll[t]) mods.roll[t].bonus += v;
  } else if (effect.type === "size") {
    // target "shift" → move N categorias (valor negativo diminui);
    // target = id de categoria → fixa aquela categoria.
    if (!effect.target || effect.target === "shift") mods.size.shift += v;
    else mods.size.set = effect.target;
  } else if (effect.type === "attr") {
    // Altera o ATRIBUTO em si. Só faz sentido em atributos (primários e
    // secundários); em categorias de rolagem, cai como bônus de rolagem.
    if (mods.attr[t]) mods.attr[t].attrBonus += v;
    else if (mods.roll[t]) mods.roll[t].bonus += v;
  } else if (effect.type === "rollDice") {
    // Só rolagem: nunca altera os dados do atributo na ficha.
    if (mods.attr[t]) mods.attr[t].rollDice += v;
    else if (mods.roll[t]) mods.roll[t].dice += v;
  } else if (effect.type === "dice") {
    if (mods.attr[t]) mods.attr[t].dice += v;
    else if (mods.roll[t]) mods.roll[t].dice += v;
  } else if (effect.type === "stat") {
    if (t in mods.stat) mods.stat[t] += v;
  } else if (effect.type === "set") {
    if (mods.attr[t]) mods.attr[t].set = v; // último a definir vence
  } else if (effect.type === "reroll1") {
    const val = effect.rerollAll ? "all" : v;
    if (mods.attr[t]) mods.attr[t].reroll1 = combineReroll(mods.attr[t].reroll1, val);
    else if (mods.roll[t]) mods.roll[t].reroll1 = combineReroll(mods.roll[t].reroll1, val);
  } else if (effect.type === "reroll6") {
    const val = effect.rerollAll ? "all" : v;
    if (mods.attr[t]) mods.attr[t].reroll6 = combineReroll(mods.attr[t].reroll6, val);
    else if (mods.roll[t]) mods.roll[t].reroll6 = combineReroll(mods.roll[t].reroll6, val);
  } else if (effect.type === "crit") {
    // Crítico aprimorado: reduz o limiar de dados para crítico.
    if (mods.attr[t]) mods.attr[t].critBonus += v;
    else if (mods.roll[t]) mods.roll[t].critBonus += v;
  } else if (effect.type === "fumble") {
    // Falha piorada: aumenta o limiar de dados para falha crítica.
    if (mods.attr[t]) mods.attr[t].failBonus += v;
    else if (mods.roll[t]) mods.roll[t].failBonus += v;
  }
  // "damage", "rd", "condition", "info" são tratados em outros lugares
}

/**
 * Agrega todos os modificadores ativos de um ator (itens + efeitos aplicados
 * diretamente na ficha) numa estrutura somada por destino.
 * @returns {{attr, roll, stat}}
 */
export function aggregateEffectModifiers(actor) {
  const mods = emptyMods();

  // Efeitos vindos dos itens
  for (const { effect } of collectActorEffects(actor)) {
    applyEffectToMods(mods, effect, actor);
  }

  // Efeitos aplicados diretamente na ficha (buffs/debuffs com duração)
  for (const ae of actor.system?.appliedEffects || []) {
    if (ae.disabled) continue;
    for (const effect of ae.effects || []) {
      if (effect.enabled === false) continue;
      // CONDICIONAL: o efeito está na ficha, mas só pesa enquanto a
      // circunstância valer — "+2 em tudo quando o PV cair pela metade".
      if (effect.conditional?.enabled && !conditionMet(effect.conditional, actor)) continue;
      applyEffectToMods(mods, effect, actor);
    }
  }

  return mods;
}

/** Os recursos que a REGENERAÇÃO DE RECURSO pode recuperar, na ordem do aviso. */
export const REGEN_RESOURCES = ["hp", "mp", "heroic"];

/**
 * Quais recursos este portador regenera por rodada.
 *
 * A "Regeneração de recurso" NÃO ACUMULA: o que importa é haver ao menos uma
 * ativa para aquele recurso — com duas, três ou dez de PV, volta 1 PV por
 * rodada do mesmo jeito. Recursos diferentes contam cada um o seu. Vale de
 * qualquer lugar: efeito de item ligado (ou passivo), efeito vindo de uma
 * ação ou posto na ficha — desligado não conta, e a condicional é ouvida.
 *
 * (Não tem nada a ver com a regeneração de um efeito aplicado, o "tickHeal",
 * que soma o valor de cada efeito.)
 *
 * @param {Actor} actor
 * @returns {string[]} os recursos ("hp", "mp", "heroic"), cada um uma vez
 */
export function recursosQueRegeneram(actor) {
  if (!actor) return [];
  const achados = new Set();
  const olha = (effect) => {
    if (effect?.type !== "regen" || effect.enabled === false) return;
    achados.add(REGEN_RESOURCES.includes(effect.target) ? effect.target : "hp");
  };
  for (const { effect } of collectActorEffects(actor)) olha(effect);
  for (const ae of actor.system?.appliedEffects || []) {
    if (ae?.disabled) continue;
    for (const effect of ae.effects || []) {
      if (effect?.conditional?.enabled && !conditionMet(effect.conditional, actor)) continue;
      olha(effect);
    }
  }
  return REGEN_RESOURCES.filter((r) => achados.has(r));
}

/** Alvos válidos do efeito "areaFilter" (filtro de área forçado). */
const AREA_FILTER_TARGETS = ["allies", "enemies"];

/**
 * Override do filtro de área: se o ator tiver QUALQUER efeito ativo do tipo
 * "areaFilter" — em itens ligados (respeitando nível B/A/E) ou em efeitos
 * aplicados não desligados — TODAS as ações de área/aura dele passam a
 * afetar só aliados ou só inimigos, sobrepondo o filtro configurado em cada
 * ação. Havendo mais de um ativo, vale o PRIMEIRO encontrado (itens na ordem
 * da ficha primeiro, depois efeitos aplicados).
 *
 * @param {Actor} actor
 * @returns {"allies"|"enemies"|null}
 */
export function areaFilterOverrideFor(actor) {
  for (const item of actor?.items || []) {
    for (const e of activeEffectsOf(item)) {
      if (e.type === "areaFilter" && AREA_FILTER_TARGETS.includes(e.target)) return e.target;
    }
  }
  for (const ae of actor?.system?.appliedEffects || []) {
    if (ae?.disabled) continue;
    for (const e of ae.effects || []) {
      if (e?.enabled === false) continue;
      if (e?.type === "areaFilter" && AREA_FILTER_TARGETS.includes(e.target)) return e.target;
    }
  }
  return null;
}

/* ======================================================================== */
/*  Nível das AÇÕES (mesma regra dos efeitos)                               */
/* ======================================================================== */

/**
 * A ação está disponível no nível atual do item?
 * Só habilidades e complicações têm nível; nos demais tipos, sempre true.
 * Diferente dos efeitos, NÃO exige que o item esteja ligado: ações são
 * executáveis mesmo em item ativável desligado (é o uso que o liga).
 * @param {Item} item
 * @param {object} action  entrada de system.actions
 */
export function actionIsAvailable(item, action) {
  if (!action) return false;
  if (item?.type === "habilidade" || item?.type === "complicacao") {
    // Idem: o que vale é o nível ativado.
    return levelMeets(activationLevelOf(item), action.level || "all");
  }
  return true;
}

/**
 * Modificadores para RESISTIR a um efeito, conforme a condição que ele
 * aplica.
 *
 * Assim como há bônus para rolar magia ou para rolar com certas armas, aqui
 * há bônus para se livrar do que cega, do que envenena, do que atordoa.
 * Vale tanto na rolagem de encerramento quanto no teste de resistência.
 *
 * @param {Actor} actor  quem está resistindo
 * @param {string} condId  condição que o efeito aplica ("" se nenhuma)
 * @returns {{bonus:number, dice:number, rollDice:number, critBonus:number,
 *            failBonus:number, reroll1:(number|string), reroll6:(number|string)}}
 */
/**
 * Quantas ações a mais (ou a menos) os efeitos ativos dão ao personagem.
 * Lê o que `prepareDerivedData` já calculou na ficha.
 * @returns {{standard:number, movement:number, simple:number, reaction:number}}
 */
export function actionMods(actor) {
  const m = actor?.system?.actionMods || {};
  return {
    standard: Number(m.standard) || 0,
    movement: Number(m.movement) || 0,
    simple: Number(m.simple) || 0,
    reaction: Number(m.reaction) || 0,
  };
}

/**
 * O personagem tem algum efeito de CORRIDA ativo? Com ele, passar do
 * deslocamento custa só a ação de movimento, sem levar junto a padrão.
 */
export function canRunFreely(actor) {
  return actor?.system?.actionMods?.run === true;
}

/**
 * As EMANAÇÕES que os efeitos ativos de um personagem criam.
 *
 * Um efeito do tipo "emanation" vira uma aura centrada em quem o carrega:
 * o valor é o raio em metros e o alvo diz, depois do prefixo, qual ação a
 * aura dispara a cada turno em quem estiver dentro (vazio = só o círculo).
 *
 * Cada entrada vem com uma CHAVE estável — o item ou o efeito aplicado de
 * onde saiu —, que é como a aura no mapa é reconhecida depois: é por ela
 * que se sabe o que criar, o que manter e o que apagar.
 *
 * @returns {Array<{key:string, radius:number, actionName:string, label:string}>}
 */
export function emanationEffectsOf(actor) {
  const out = [];
  const ler = (effect, key, rotuloPadrao) => {
    if (effect?.type !== "emanation") return;
    const radius = Math.max(0, resolveEffectValue(effect.value, actor));
    if (!radius) return;
    const alvo = String(effect.target || "");
    const actionName = alvo.startsWith(EMANATION_TARGET_PREFIX)
      ? alvo.slice(EMANATION_TARGET_PREFIX.length).trim() : "";
    out.push({ key, radius, actionName, label: effect.label || rotuloPadrao });
  };

  // Efeitos dos itens ligados (ou passivos), um por índice.
  for (const item of actor?.items || []) {
    (item.system?.effects || []).forEach((effect, i) => {
      if (!effectIsActive(item, effect)) return;
      ler(effect, `item:${item.id}:${i}`, item.name);
    });
  }
  // Efeitos aplicados na ficha (buffs/debuffs), um por efeito do grupo.
  (actor?.system?.appliedEffects || []).forEach((ae, ai) => {
    if (ae?.disabled) return;
    (ae.effects || []).forEach((effect, i) => {
      if (effect?.enabled === false) return;
      ler(effect, `fx:${ae.fxId || ai}:${i}`, ae.label || "Efeito");
    });
  });
  return out;
}

/** Os alvos de efeito que mexem nas ações, para os seletores das fichas. */
export function acoesComoAlvos() {
  return {
    [`${ACTION_TARGET_PREFIX}${TURN_TARGET}`]: "Turno (todas as ações de uma vez)",
    [`${ACTION_TARGET_PREFIX}standard`]: "Ação padrão",
    [`${ACTION_TARGET_PREFIX}movement`]: "Ação de movimento",
    [`${ACTION_TARGET_PREFIX}simple`]: "Ação simples",
    [`${ACTION_TARGET_PREFIX}reaction`]: "Reação",
    [RUN_TARGET]: "Corrida (correr sem gastar a ação padrão)",
  };
}

export function resistMods(actor, condId) {
  const vazio = {
    bonus: 0, dice: 0, rollDice: 0, critBonus: 0, failBonus: 0, reroll1: 0, reroll6: 0,
  };
  const mapa = actor?.system?.resistMods;
  if (!mapa || !condId) return vazio;
  const m = mapa[condId];
  if (!m) return vazio;
  return {
    bonus: m.bonus || 0, dice: m.dice || 0, rollDice: m.rollDice || 0,
    critBonus: m.critBonus || 0, failBonus: m.failBonus || 0,
    reroll1: m.reroll1 || 0, reroll6: m.reroll6 || 0,
  };
}

/* ======================================================================== */
/*  Alvos com argumento digitado                                            */
/* ======================================================================== */

/**
 * Prefixos de alvo que pedem um TEXTO para completar.
 *
 * O seletor oferece o prefixo ("Item desta ficha", "Arma — tipagem…") e um
 * campo ao lado recebe o nome. O que fica guardado é a junção dos dois:
 * "item:Espada Longa", "arma:haste", "efeito:Maldição".
 */
export const TARGET_ARG_PREFIXES = [ITEM_TARGET_PREFIX, WEAPON_TAG_PREFIX, "efeito:", "item:", EMANATION_TARGET_PREFIX];

/** O alvo pede um texto para completar? Devolve o prefixo, ou "". */
export function targetArgPrefix(alvo) {
  const t = String(alvo || "");
  // CRIATURA: o tipo já vem escolhido no seletor, e o argumento — a raça ou
  // a herança — vem depois dele: "criatura:humanoide:elfo". O prefixo é,
  // portanto, "criatura:<tipo>:". O alvo "criatura" puro (qualquer tipo)
  // não pede argumento nenhum.
  if (t !== CREATURE_ANY_TARGET && t.startsWith(CREATURE_TARGET_PREFIX)) {
    const { tipo } = splitCreatureTarget(t);
    return tipo ? `${CREATURE_TARGET_PREFIX}${tipo}:` : "";
  }
  // O mais longo primeiro, para "item:" não engolir um prefixo maior.
  const achado = [...new Set(TARGET_ARG_PREFIXES)]
    .sort((a, b) => b.length - a.length)
    .find((p) => t.startsWith(p));
  return achado || "";
}

/** Separa "item:Espada Longa" em { prefixo: "item:", arg: "Espada Longa" }. */
export function splitTargetArg(alvo) {
  const prefixo = targetArgPrefix(alvo);
  if (!prefixo) return { prefixo: "", arg: "" };
  return { prefixo, arg: String(alvo || "").slice(prefixo.length) };
}

/**
 * Junta o prefixo escolhido no seletor com o texto digitado ao lado.
 *
 * O formulário manda os dois separados (`target` com o prefixo, `targetArg`
 * com o texto) porque um select e um input não podem dividir o mesmo nome.
 * Aqui eles voltam a ser um valor só, e o campo auxiliar é descartado.
 *
 * @param {object} entrada  um efeito, com target/targetArg (ou fxTarget/fxTargetArg)
 * @param {string} [campo]  "target" ou "fxTarget"
 */
export function mergeTargetArg(entrada, campo = "target") {
  if (!entrada || typeof entrada !== "object") return entrada;
  const campoArg = `${campo}Arg`;
  if (!(campoArg in entrada)) return entrada;
  const arg = String(entrada[campoArg] ?? "").trim();
  delete entrada[campoArg];
  const prefixo = targetArgPrefix(entrada[campo]);
  if (!prefixo) return entrada;
  // Tipagem de arma em branco quer dizer "qualquer arma tipada", que é o
  // alvo próprio para isso — e não "arma:" , que não casaria com nada.
  if (prefixo === WEAPON_TAG_PREFIX) {
    // A tipagem é comparada pelo id normalizado ("Duas Mãos" → duas_maos).
    entrada[campo] = arg ? `${prefixo}${weaponTagId(arg)}` : WEAPON_ANY_TARGET;
  } else {
    entrada[campo] = `${prefixo}${arg}`;
  }
  return entrada;
}

/* ======================================================================== */
/*  Imunidades                                                              */
/* ======================================================================== */

/**
 * O personagem é imune a um TIPO DE DANO?
 * @param {Actor} actor
 * @param {string} tipo  id do tipo ("fogo", "corte"...)
 */
export function immuneToDamage(actor, tipo) {
  const lista = actor?.system?.immunities?.damage;
  if (!Array.isArray(lista) || !lista.length || !tipo) return false;
  return lista.includes(tipo);
}

/**
 * O personagem é imune a uma CONDIÇÃO?
 * @param {Actor} actor
 * @param {string} condId
 */
export function immuneToCondition(actor, condId) {
  const lista = actor?.system?.immunities?.condition;
  if (!Array.isArray(lista) || !lista.length || !condId) return false;
  return lista.includes(condId);
}

/**
 * O personagem é imune a um efeito por CIRCUNSTÂNCIA (o nome do efeito) ou
 * por ITEM de origem?
 *
 * A circunstância casa por TRECHO do nome, sem acento nem caixa: uma
 * imunidade a "maldição" alcança "Maldição do Lodo". O item casa pelo nome
 * inteiro, normalizado.
 *
 * @param {Actor} actor
 * @param {{label?:string, itemName?:string}} oque
 * @returns {string} o motivo da imunidade, ou "" se não há
 */
export function immunityReasonFor(actor, { label = "", itemName = "" } = {}) {
  const imm = actor?.system?.immunities;
  if (!imm) return "";
  const nome = normalizeKey(label);
  if (nome) {
    for (const trecho of imm.label || []) {
      if (trecho && nome.includes(trecho)) return `imune a "${trecho}"`;
    }
  }
  const item = normalizeKey(itemName);
  if (item && (imm.item || []).includes(item)) return `imune a ${itemName}`;
  return "";
}

/* ======================================================================== */
/*  Remoção de efeitos ativos (dissipar / purificar)                        */
/* ======================================================================== */

/** Rótulos dos modos de busca, para a ficha e para o chat. */
export const REMOVE_FX_MODES = {
  label: "Pelo nome",
  condition: "Que marcam a condição",
  mine: "Os que eu apliquei",
  all: "Todos",
};

/* ======================================================================== */
/*  Durações                                                                */
/* ======================================================================== */

/**
 * Por quanto tempo uma coisa dura.
 *
 * Há dois relógios no jogo, e cada modo usa o seu:
 *
 *   RODADAS  — conta no combate, uma a cada turno do portador.
 *   TEMPO    — hora, dia, semana, mês e ano contam no relógio do mundo
 *              (`game.time.worldTime`), que o Mestre avança entre as cenas.
 *              Uma maldição de uma semana atravessa quantos combates
 *              houver e cai quando a semana passa, não quando a luta acaba.
 *   CENA     — vale enquanto a cena durar, sem contagem.
 *   PERMANENTE — não acaba sozinha: sai quando alguém a tirar.
 *
 * O número ao lado é a QUANTIDADE: "3" + "dia" são três dias, e "1" + "hora"
 * é a hora que se esperava. Cena e permanente ignoram o número.
 */
export const DURATION_MODES = {
  rounds: "Em rodadas",
  // Turno é a vez de UMA criatura; rodada é a volta inteira da iniciativa.
  // "3 turnos" acaba depois de três vezes alguém agir, seja quem for —
  // bem mais curto que "3 rodadas", que espera três voltas completas.
  turns: "Em turnos",
  scene: "Até o fim da cena",
  hour: "Horas",
  day: "Dias",
  week: "Semanas",
  month: "Meses",
  year: "Anos",
  permanent: "Permanente",
};

/** Quantos segundos vale cada unidade de tempo (mês = 30 dias, ano = 365). */
export const DURATION_SECONDS = {
  hour: 3600,
  day: 86400,
  week: 604800,
  month: 2592000,
  year: 31536000,
};

/** O modo conta no relógio do mundo? */
export function isTimedDuration(mode) {
  return Object.prototype.hasOwnProperty.call(DURATION_SECONDS, mode);
}

/** O relógio do mundo agora, em segundos (0 quando não há jogo). */
export function worldNow() {
  return Number(globalThis.game?.time?.worldTime) || 0;
}

/**
 * Traduz "modo + quantidade" no que vai ser gravado na duração.
 *
 * @returns {{mode:string, rounds:number, until:number|null}}
 *   rounds — quantas rodadas (0 quando não conta por rodada)
 *   until  — o instante do relógio do mundo em que acaba (null se não conta
 *            no relógio)
 */
export function durationFrom(mode, quantidade = 1, agora = null) {
  const modo = mode && modo_valido(mode) ? mode : "scene";
  const qtd = Math.max(1, Math.round(Number(quantidade) || 0) || 1);
  if (modo === "rounds" || modo === "turns") return { mode: modo, rounds: qtd, until: null };
  if (isTimedDuration(modo)) {
    const base = agora === null ? worldNow() : Number(agora) || 0;
    return { mode: modo, rounds: 0, until: base + DURATION_SECONDS[modo] * qtd };
  }
  // cena e permanente não contam nada: ficam até alguém encerrar.
  return { mode: modo, rounds: 0, until: null };
}

function modo_valido(m) {
  return Object.prototype.hasOwnProperty.call(DURATION_MODES, m);
}

/**
 * A duração já venceu, pelo relógio do mundo?
 * Só responde sim para o que conta no relógio: rodadas vencem no turno, e
 * cena e permanente não vencem por tempo nenhum.
 */
export function durationExpired(duration, agora = null) {
  if (!duration?.until) return false;
  const t = agora === null ? worldNow() : Number(agora) || 0;
  return t >= Number(duration.until);
}

/** Quanto falta, em palavras ("2 dias", "3 horas", "faltam minutos"). */
export function durationLeftLabel(duration, agora = null) {
  if (!duration?.until) return "";
  const t = agora === null ? worldNow() : Number(agora) || 0;
  const faltam = Math.max(0, Number(duration.until) - t);
  if (faltam <= 0) return "acabou";
  const unidades = [
    ["year", "ano", "anos"], ["month", "mês", "meses"], ["week", "semana", "semanas"],
    ["day", "dia", "dias"], ["hour", "hora", "horas"],
  ];
  for (const [chave, um, varios] of unidades) {
    const seg = DURATION_SECONDS[chave];
    if (faltam >= seg) {
      const n = Math.floor(faltam / seg);
      return `${n} ${n === 1 ? um : varios}`;
    }
  }
  const min = Math.ceil(faltam / 60);
  return `${min} min`;
}

/** Como a duração se lê inteira ("3 dias", "5 rodadas", "permanente"). */
export function durationLabel(mode, quantidade = 1) {
  if (mode === "scene") return "até o fim da cena";
  if (mode === "permanent") return "permanente";
  const qtd = Math.max(1, Math.round(Number(quantidade) || 0) || 1);
  const nomes = {
    rounds: ["rodada", "rodadas"], hour: ["hora", "horas"], day: ["dia", "dias"],
    week: ["semana", "semanas"], month: ["mês", "meses"], year: ["ano", "anos"],
  };
  const par = nomes[mode];
  if (!par) return "";
  return `${qtd} ${qtd === 1 ? par[0] : par[1]}`;
}

/* ======================================================================== */
/*  Condicional: o efeito que só vale quando a circunstância acontece       */
/* ======================================================================== */

/** O que a condição pode observar. */
/**
 * ESCALONAMENTO: põe no efeito os degraus marcados para UMA falha.
 *
 * Os efeitos do degrau entram na MESMA lista do efeito principal,
 * carimbados com a falha de onde vieram. É de propósito: tudo que já lê os
 * efeitos de um efeito aplicado passa a ler estes também, sem nenhum caso
 * à parte — e quando o principal encerrar, eles saem junto, porque nunca
 * foram outra coisa senão parte dele.
 *
 * A falha 0 é a "falha nenhuma": esses entram no instante em que o efeito
 * é aplicado, junto com ele, sem o alvo precisar falhar em nada. Daí esta
 * função ser chamada de dois lugares — da aplicação (com 0) e do início de
 * turno (com 1, 2, 3...).
 *
 * @param {object} ae O efeito aplicado (alterado no lugar).
 * @param {number} falha Qual degrau entra agora.
 * @returns {string[]} Os nomes dos que entraram.
 */
export function entrarEscalonados(ae, falha) {
  if (!ae) return [];
  const deEntrar = (ae.escalation || []).filter((e) => {
    if (!e || e.enabled === false) return false;
    return (parseInt(e.failure, 10) || 0) === falha;
  });
  if (!deEntrar.length) return [];

  return deEntrar.map((e) => entrarUmEscalonado(ae, e, falha));
}

/**
 * Põe UM efeito escalonado no efeito, carimbado com a falha de onde veio.
 *
 * @param {object} ae O efeito aplicado (alterado no lugar).
 * @param {object} e O efeito escalonado.
 * @param {number} falha Qual degrau.
 * @returns {string} O nome dele, para o aviso no chat.
 */
export function entrarUmEscalonado(ae, e, falha) {
  const novo = foundry.utils.deepClone(e);
  novo.fromEscalation = String(falha);
  ae.effects = [...(ae.effects || []), novo];
  return novo.label || CONFIG.LIGEIA?.effectTypeLabels?.[novo.type] || novo.type || "efeito";
}

export const COND_KINDS = {
  resource: "Recurso (PV, PM, PH…)",
  attribute: "Atributo",
  condition: "Está com a condição",
  itemActive: "Item ligado",
  itemUsed: "Ação de um item usada",
  lastRoll: "Resultado da última rolagem",
};

/** Como o valor é comparado. */
export const COND_OPS = {
  lte: "menor ou igual a",
  lt: "menor que",
  eq: "igual a",
  gte: "maior ou igual a",
  gt: "maior que",
  ne: "diferente de",
};

/** Os recursos que a condição pode observar. */
export const COND_RESOURCES = {
  hp: "PV (vida)", mp: "PM (mana)", heroic: "PH (heroico)", hpTemp: "Sobrevida",
};

/** De quem é a circunstância observada. */
export const COND_WHO = { self: "De quem carrega", caster: "De quem aplicou" };

/** O valor e o máximo de um recurso na ficha. */
function recursoDe(actor, chave) {
  const res = actor?.system?.resources || {};
  if (chave === "hpTemp") return { valor: Number(res.hp?.temp) || 0, max: Number(res.hp?.max) || 0 };
  return { valor: Number(res[chave]?.value) || 0, max: Number(res[chave]?.max) || 0 };
}

/** Um atributo (primário ou secundário) na ficha. */
function atributoDe(actor, chave) {
  const a = actor?.system?.attributes?.[chave];
  if (a) return Number(a.total ?? a.value) || 0;
  return Number(actor?.system?.secondary?.[chave]) || 0;
}

/** Compara dois números pelo operador escolhido. */
function compara(a, op, b) {
  switch (op) {
    case "lt": return a < b;
    case "eq": return a === b;
    case "gte": return a >= b;
    case "gt": return a > b;
    case "ne": return a !== b;
    case "lte":
    default: return a <= b;
  }
}

/**
 * A ÚLTIMA ROLAGEM de uma ficha, guardada na flag.
 *
 * É escrita no fim de cada rolagem de ação (ver helpers/roll-trigger.mjs) e
 * serve a duas coisas: às ativações condicionais do tipo "lastRoll" e ao
 * texto que explica por que um efeito está aceso.
 *
 * @returns {{attr:string, total:number, word:string, words:string[],
 *            magic:boolean, at:number}|null}
 */
export function lastRollOf(actor) {
  return actor?.getFlag?.("ligeia-rpg", "lastRoll")
    ?? actor?.flags?.["ligeia-rpg"]?.lastRoll
    ?? null;
}

/** O item casa com o nome procurado? (por trecho, sem acento nem caixa) */
function itemCasa(item, procurado) {
  if (!procurado) return true; // sem nome, vale qualquer item
  return normalizeKey(item?.name).includes(normalizeKey(procurado));
}

/**
 * A circunstância de um efeito condicional está acontecendo?
 *
 * Sem o condicional ligado, a resposta é sempre sim — o efeito vale como
 * sempre valeu. Com ele, o que se observa pode ser:
 *
 *   recurso    — "PM menor ou igual a 0", "PV abaixo de 50%"
 *   atributo   — "Força maior ou igual a 4"
 *   condição   — "está Cego"
 *   item ligado— "o Manto de Sombras está ativo"
 *   ação usada — "usou alguma ação do Cajado" nesta cena
 *
 * `who` escolhe de quem é a circunstância: de quem carrega o efeito (o
 * normal) ou de quem o aplicou.
 *
 * @param {object} cond  o bloco `conditional` do efeito
 * @param {Actor} portador  quem carrega o efeito
 * @param {Actor} [aplicador]  quem o aplicou (quando houver)
 */
export function conditionMet(cond, portador, aplicador = null) {
  if (!cond?.enabled) return true;
  const quem = cond.who === "caster" ? (aplicador || portador) : portador;
  if (!quem) return false;

  switch (cond.kind) {
    case "resource": {
      const { valor, max } = recursoDe(quem, cond.target || "hp");
      const alvo = resolveEffectValue(cond.value, quem);
      if (cond.percent) {
        if (!max) return false;
        return compara(Math.round((valor / max) * 100), cond.op, alvo);
      }
      return compara(valor, cond.op, alvo);
    }
    case "attribute":
      return compara(atributoDe(quem, cond.target || "forca"), cond.op, resolveEffectValue(cond.value, quem));
    case "condition":
      return !!cond.target && (quem.system?.conditions || []).includes(cond.target);
    case "itemActive":
      return (quem.items || []).some((it) => it.system?.active && itemCasa(it, cond.target));
    case "itemUsed": {
      // "Usou uma ação deste item": o item guarda a marca do último uso, e
      // ela é limpa no fim da cena (ver documents/item.mjs).
      return (quem.items || []).some((it) => itemCasa(it, cond.target)
        && !!(it.getFlag?.("ligeia-rpg", "lastUsed") ?? it.flags?.["ligeia-rpg"]?.lastUsed));
    }
    case "lastRoll": {
      // "A última conjuração saiu 12 ou menos". `target` diz QUE rolagem
      // observar — em branco, qualquer uma. Sem rolagem nenhuma registrada,
      // a circunstância não está acontecendo.
      const ult = lastRollOf(quem);
      if (!ult || !Number.isFinite(Number(ult.total))) return false;
      const chave = String(cond.target || "").trim();
      if (chave && normalizeKey(chave) !== normalizeKey(ult.attr || "")) return false;
      return compara(Number(ult.total), cond.op, resolveEffectValue(cond.value, quem));
    }
    default:
      return true;
  }
}

/**
 * Os itens de uma ficha que devem LIGAR ou DESLIGAR sozinhos agora.
 *
 * Um item com ativação automática acende quando a circunstância acontece —
 * o amuleto que desperta com o PV pela metade — e, se pedir, apaga quando
 * ela passa. Itens sem a marca nunca são tocados.
 *
 * @returns {Array<{item, ligar:boolean}>} o que precisa mudar de estado
 */
export function autoActivationChanges(actor) {
  const mudancas = [];
  for (const item of actor?.items || []) {
    const cfg = item.system?.autoActivate;
    if (!cfg?.enabled) continue;
    const deveEstarLigado = conditionMet({ ...cfg, enabled: true }, actor);
    const estaLigado = !!item.system?.active;
    if (deveEstarLigado && !estaLigado) mudancas.push({ item, ligar: true });
    // Só desliga sozinho quem pediu para desligar sozinho: há item que
    // acende com a circunstância e fica aceso depois dela passar.
    else if (!deveEstarLigado && estaLigado && cfg.off !== false) mudancas.push({ item, ligar: false });
  }
  return mudancas;
}

/** Como a condição se lê na ficha, em uma linha. */
export function conditionLabel(cond) {
  if (!cond?.enabled) return "";
  const op = COND_OPS[cond.op] || cond.op;
  switch (cond.kind) {
    case "resource":
      return `${COND_RESOURCES[cond.target] || cond.target} ${op} ${cond.value}${cond.percent ? "%" : ""}`;
    case "attribute":
      return `${cond.target} ${op} ${cond.value}`;
    case "condition":
      return `está ${CONFIG.LIGEIA?.conditions?.[cond.target]?.label || cond.target}`;
    case "itemActive":
      return `${cond.target || "algum item"} ligado`;
    case "itemUsed":
      return `usou ${cond.target || "algum item"}`;
    default:
      return "";
  }
}

/* ======================================================================== */
/*  Classificação dos efeitos: polaridade e natureza                        */
/* ======================================================================== */

/**
 * Todo efeito pode ser classificado em dois eixos INDEPENDENTES, e cada eixo
 * tem polos opostos — por isso cada um é uma escolha só, não duas caixas:
 *
 *   POLARIDADE  positivo × negativo   (uma bênção não é também uma maldição)
 *   NATUREZA    mágico  × natural     (o que veio de magia não veio do veneno)
 *
 * Os dois eixos se combinam à vontade: existe o buff mágico, o debuff
 * mágico, o veneno natural e o efeito que não é nenhum dos dois.
 *
 * É isto que a dissipação lê: "anula só efeitos negativos", "anula só
 * efeitos mágicos", "anula os dois ao mesmo tempo" — ou qualquer um.
 */
export const FX_POLARITIES = {
  none: "— sem polaridade —",
  positive: "Positivo (benéfico)",
  negative: "Negativo (prejudicial)",
};

export const FX_NATURES = {
  none: "— sem natureza —",
  magical: "Mágico",
  natural: "Natural",
};

/** As mesmas listas do lado de quem ANULA, com o "qualquer" na frente. */
export const FX_POLARITY_FILTERS = {
  any: "Qualquer polaridade",
  positive: "Só positivos",
  negative: "Só negativos",
  none: "Só sem polaridade",
};

export const FX_NATURE_FILTERS = {
  any: "Qualquer natureza",
  magical: "Só mágicos",
  natural: "Só naturais",
  none: "Só sem natureza",
};

/** A polaridade de um efeito aplicado ("none" quando não tem). */
export function fxPolarityOf(ae) {
  const v = String(ae?.polarity || "none");
  return v in FX_POLARITIES ? v : "none";
}

/** A natureza de um efeito aplicado ("none" quando não tem). */
export function fxNatureOf(ae) {
  const v = String(ae?.nature || "none");
  return v in FX_NATURES ? v : "none";
}

/**
 * O efeito passa pelos filtros de polaridade e natureza de uma dissipação?
 * "any" (ou vazio) não filtra nada; os dois eixos são exigidos JUNTOS, então
 * "negativos" + "mágicos" só alcança a maldição mágica.
 */
export function fxMatchesClass(ae, { polarity = "any", nature = "any" } = {}) {
  const pol = polarity || "any";
  const nat = nature || "any";
  if (pol !== "any" && fxPolarityOf(ae) !== pol) return false;
  if (nat !== "any" && fxNatureOf(ae) !== nat) return false;
  return true;
}

/** Como a classificação de um efeito se lê na tela ("" quando não tem). */
export function fxClassLabel(ae) {
  const partes = [];
  const pol = fxPolarityOf(ae);
  const nat = fxNatureOf(ae);
  if (pol !== "none") partes.push(pol === "positive" ? "positivo" : "negativo");
  if (nat !== "none") partes.push(nat === "magical" ? "mágico" : "natural");
  return partes.join(" · ");
}

/**
 * Normaliza um texto digitado para servir de chave: sem acento, minúsculo,
 * sem espaços nas pontas. É o que faz "Espada Longa" casar com
 * "espada longa" entre fichas diferentes.
 */
export function normalizeKey(s) {
  return String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().toLowerCase().replace(/\s+/g, " ");
}

/** Normaliza para comparar nome de efeito: sem acento, minúsculo. */
function dobrarNome(s) {
  return String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().toLowerCase();
}

/**
 * Quais efeitos ativos de um alvo uma regra de remoção alcança.
 *
 * Devolve os ÍNDICES na lista do alvo, para que quem chama possa remover
 * sem depender da identidade dos objetos.
 *
 * @param {Array<object>} lista   system.appliedEffects do alvo
 * @param {object} regra          { mode, value, count }
 * @param {object} [ctx]          { casterName, limite }
 * @returns {number[]} índices a remover, na ordem da lista
 */
export function matchEffectsToRemove(lista, regra, { casterName = "", limite = 0 } = {}) {
  const todos = Array.isArray(lista) ? lista : [];
  const modo = regra?.mode || "label";
  const alvoTexto = dobrarNome(regra?.value);

  const casa = (ae) => {
    if (!ae) return false;
    // Antes do modo, os dois eixos: quem anula só maldições não encosta
    // numa bênção, por mais que o nome bata.
    if (!fxMatchesClass(ae, { polarity: regra?.polarity, nature: regra?.nature })) return false;
    switch (modo) {
      case "all": return true;
      // Casa por TRECHO: "veneno" alcança "Veneno da Aranha".
      case "label": return !!alvoTexto && dobrarNome(ae.label).includes(alvoTexto);
      case "condition": return !!regra?.value && ae.conditionId === regra.value;
      case "mine": return !!casterName && dobrarNome(ae.source) === dobrarNome(casterName);
      default: return false;
    }
  };

  const achados = [];
  for (let i = 0; i < todos.length; i++) if (casa(todos[i])) achados.push(i);
  // Sem limite, tira todos os que casaram; com limite, os primeiros.
  return limite > 0 ? achados.slice(0, limite) : achados;
}

/**
 * Por que uma regra de remoção não achou nada neste alvo.
 *
 * Uma dissipação que não encontra nada é indistinguível de uma quebrada —
 * foi assim que "só negativos" passou despercebido não alcançando efeitos
 * que ninguém marcou como negativos. Esta frase vai no cartão.
 *
 * @param {object} regra
 * @param {Array<object>} lista Os efeitos ativos do alvo.
 * @param {string} alvo Nome do alvo.
 * @returns {string} A explicação, em uma linha.
 */
export function porQueNadaCasou(regra, lista, alvo = "o alvo") {
  const todos = Array.isArray(lista) ? lista : [];
  if (!todos.length) return `${alvo} não tem efeitos ativos`;

  // "nenhum dos N" já nega sozinho; "o único" precisa do "não" no verbo,
  // senão a frase diz o contrário do que aconteceu.
  const quantos = todos.length;
  const um = quantos === 1;
  const n = um ? `o único efeito de ${alvo}` : `nenhum dos ${quantos} efeitos de ${alvo}`;
  const nao = um ? "não " : "";

  // Os filtros de classe são o motivo mais comum, e o mais invisível: a
  // polaridade precisa estar marcada NO efeito que está no alvo.
  const classe = [];
  if (regra?.polarity && regra.polarity !== "any") {
    classe.push(regra.polarity === "none" ? "sem polaridade"
      : regra.polarity === "positive" ? "positivo" : "negativo");
  }
  if (regra?.nature && regra.nature !== "any") {
    classe.push(regra.nature === "none" ? "sem natureza"
      : regra.nature === "magical" ? "mágico" : "natural");
  }
  const passouClasse = todos.filter((ae) => fxMatchesClass(ae, {
    polarity: regra?.polarity, nature: regra?.nature,
  })).length;

  if (classe.length && !passouClasse) {
    return `${n} ${nao}está marcado como ${classe.join(" e ")}`;
  }

  const modo = regra?.mode || "label";
  if (modo === "label") {
    return regra?.value
      ? `${n} ${nao}tem "${regra.value}" no nome`
      : `a regra não diz qual nome procurar`;
  }
  if (modo === "condition") {
    return regra?.value
      ? `${n} ${nao}marca essa condição`
      : `a regra não diz qual condição procurar`;
  }
  if (modo === "mine") return `${n} ${nao}foi aplicado por quem conjurou`;
  return `${n} ${nao}foi alcançado pela regra`;
}

/**
 * Tira da lista os efeitos nos índices dados e devolve o que precisa ser
 * gravado: a lista nova, as condições que ficam órfãs e os itens que
 * precisam ser desencantados.
 *
 * As condições só saem se nenhum efeito ATIVO que fica ainda as sustente —
 * a mesma regra do botão de remover da ficha.
 *
 * @param {Array<object>} lista
 * @param {number[]} indices
 * @param {string[]} condicoesAtuais
 * @returns {{restantes:Array, condicoes:string[], removidos:Array, mudouCondicoes:boolean}}
 */
export function removeEffectsAt(lista, indices, condicoesAtuais = []) {
  const fora = new Set(indices);
  const restantes = [];
  const removidos = [];
  (Array.isArray(lista) ? lista : []).forEach((ae, i) => {
    (fora.has(i) ? removidos : restantes).push(ae);
  });

  const aindaAtivas = new Set(
    restantes.filter((ae) => ae && !ae.disabled && ae.conditionId).map((ae) => ae.conditionId),
  );
  const sair = new Set(
    removidos.map((ae) => ae?.conditionId).filter((c) => c && !aindaAtivas.has(c)),
  );
  const condicoes = (condicoesAtuais || []).filter((c) => !sair.has(c));
  return {
    restantes,
    condicoes,
    removidos,
    mudouCondicoes: sair.size > 0,
  };
}

/* ======================================================================== */
/*  Ativações prévias                                                       */
/* ======================================================================== */

/**
 * Referência de uma ativação prévia, como texto: "tipo|idDoItem|índice|nome".
 *
 * O nome vai junto do id de propósito: ids de item são por ficha, então uma
 * habilidade copiada para outro personagem perderia a referência. Com o
 * nome, ela se reencontra na ficha nova.
 *
 * @param {"item"|"effect"|"action"} kind
 * @param {string} itemId
 * @param {number} index  índice do efeito/ação (ignorado em "item")
 * @param {string} nome
 * @returns {string}
 */
export function buildPreActivationRef(kind, itemId, index, nome) {
  const limpo = String(nome || "").replace(/\|/g, "/");
  return [kind, itemId, Number(index) || 0, limpo].join("|");
}

/**
 * Lê uma referência de ativação prévia.
 * @param {string} ref
 * @returns {{kind:string, itemId:string, index:number, itemName:string}}
 */
export function parsePreActivation(ref) {
  const partes = String(ref || "").split("|");
  const [kind = "", itemId = "", idx = "", ...resto] = partes;
  return {
    kind: kind || "",
    itemId: itemId || "",
    index: Number(idx) || 0,
    itemName: resto.join("|"),
  };
}

/**
 * Encontra o que uma referência de ativação prévia aponta, na ficha dada.
 *
 * Procura pelo id; não achando (item copiado para outra ficha, id trocado),
 * cai para o NOME. Devolve null quando nada corresponde — a ação segue sem
 * a ativação, em vez de travar.
 *
 * @param {Actor} actor
 * @param {string} ref
 * @returns {{kind:string, item:Item, index:number, effect?:object,
 *            action?:object, label:string}|null}
 */
export function resolvePreActivation(actor, ref) {
  const { kind, itemId, index, itemName } = parsePreActivation(ref);
  if (!kind) return null;
  const itens = actor?.items;
  if (!itens) return null;
  let item = itens.get?.(itemId) || null;
  if (!item && itemName) {
    item = [...itens].find((i) => i.name === itemName) || null;
  }
  if (!item) return null;

  if (kind === "item") {
    return { kind, item, index: 0, label: item.name };
  }
  if (kind === "effect") {
    const effect = (item.system?.effects || [])[index];
    if (!effect) return null;
    const nome = effect.label || `${effect.type || "efeito"} ${effect.target || ""}`.trim();
    return { kind, item, index, effect, label: `${item.name} — ${nome}` };
  }
  if (kind === "action") {
    const action = (item.system?.actions || [])[index];
    if (!action) return null;
    return { kind, item, index, action, label: `${item.name} — ${action.label || "Ação"}` };
  }
  return null;
}

/** Tipos de item cujo custo varia com o ESTADO (nível B/A/E). */
export const LEVELED_TYPES = ["habilidade", "complicacao"];

/** Ordem dos níveis, do menor para o maior. */
export const LEVEL_SEQUENCE = ["B", "A", "E"];

/**
 * NÍVEL DE ATIVAÇÃO de um item: em qual nível ele está sendo usado agora.
 *
 * Uma coisa é o nível que o personagem ADQUIRIU (system.level, que é o que
 * ele pagou em XP); outra é o nível que ele escolhe USAR nesta ativação
 * (system.activeLevel). Quem tem a habilidade no Épico pode querer ativá-la
 * no Básico — pagando o custo do Básico e usando só os efeitos e ações do
 * Básico.
 *
 * Nunca passa do nível adquirido: escolher acima do que se tem não vale, e
 * um valor antigo acima do adquirido é rebaixado em vez de dar erro.
 *
 * @param {Item} item
 * @returns {string} "B" | "A" | "E"
 */
export function activationLevelOf(item) {
  const adquirido = item?.system?.level || "B";
  if (!LEVELED_TYPES.includes(item?.type)) return adquirido;
  const escolhido = item?.system?.activeLevel || "";
  if (!escolhido || !LEVEL_SEQUENCE.includes(escolhido)) return adquirido;
  return levelMeets(adquirido, escolhido) ? escolhido : adquirido;
}

/**
 * Níveis que o personagem pode escolher ao ativar: do Básico até o que ele
 * adquiriu. Para o seletor da ficha.
 *
 * @param {Item} item
 * @returns {Array<{id:string, label:string, on:boolean}>}
 */
export function activationLevelChoices(item) {
  if (!LEVELED_TYPES.includes(item?.type)) return [];
  const adquirido = item.system?.level || "B";
  const atual = activationLevelOf(item);
  const rotulos = { B: "Básico", A: "Avançado", E: "Épico" };
  return LEVEL_SEQUENCE
    .filter((n) => levelMeets(adquirido, n))
    .map((n) => ({ id: n, label: rotulos[n], on: n === atual }));
}

/**
 * CUSTOS que valem no estado atual do item.
 *
 * Uma habilidade pode cobrar uma coisa no Básico e outra no Avançado. Há dois
 * modos, escolhidos pela trava `costsCumulative` do item:
 *
 *  - ISOLADO (padrão): cada nível cobra só o custo marcado para ele. Uma
 *    habilidade Avançada paga o custo de Avançado, e não o de Básico.
 *  - CONJUNTO: o nível cobra o dele MAIS os dos níveis anteriores. A mesma
 *    habilidade Avançada paga Básico + Avançado.
 *
 * Custos marcados como "Sempre" entram nos dois modos. Em itens sem estado
 * (equipamento, magia, traço) só os "Sempre" valem — não há nível para
 * comparar, e cobrar um custo de "Avançado" ali seria invisível na ficha.
 *
 * @param {Item} item
 * @returns {Array<object>} entradas de system.costs que devem ser pagas
 */
export const COST_LEVEL_MODES = {
  all: "Sempre",
  B: "Só Básico",
  A: "Só Avançado",
  E: "Só Épico",
  "A+": "Avançado + Básico",
  "E+": "Épico + Av. + Básico",
};

/** Separa "A+" em { nivel: "A", soma: true }. */
export function parseCostLevel(bruto) {
  const texto = String(bruto || "all");
  if (texto === "all") return { nivel: "all", soma: false };
  const soma = texto.endsWith("+");
  const nivel = soma ? texto.slice(0, -1) : texto;
  if (!LEVEL_SEQUENCE.includes(nivel)) return { nivel: "all", soma: false };
  return { nivel, soma };
}

export function costsForLevel(item, nivelAtivacao = null) {
  const todos = item?.system?.costs || [];
  if (!LEVELED_TYPES.includes(item?.type)) {
    return todos.filter((c) => parseCostLevel(c?.level).nivel === "all");
  }
  const ativacao = nivelAtivacao || activationLevelOf(item);

  // Os "Sempre" entram em qualquer ativação.
  const sempre = todos.filter((c) => parseCostLevel(c?.level).nivel === "all");
  const doNivel = (n) => todos.filter((c) => parseCostLevel(c?.level).nivel === n);

  // Desce a escada a partir do nível ativado: cobra o que está nele e, se
  // algum desses custos for do tipo "soma os inferiores", desce mais um
  // degrau e repete. Um custo marcado "Só no Avançado" para a descida ali;
  // um marcado "Avançado + Básico" puxa o Básico junto.
  const pagar = [];
  let i = LEVEL_SEQUENCE.indexOf(ativacao);
  while (i >= 0) {
    const nesteNivel = doNivel(LEVEL_SEQUENCE[i]);
    pagar.push(...nesteNivel);
    if (!nesteNivel.some((c) => parseCostLevel(c.level).soma)) break;
    i -= 1;
  }

  // Devolve na ordem original da lista, para a ficha não embaralhar.
  const escolhidos = new Set([...sempre, ...pagar]);
  return todos.filter((c) => escolhidos.has(c));
}

/**
 * AÇÕES QUE SÃO ALVO DE ALGUMA CADEIA nesta ficha.
 *
 * Varre todas as ações de todos os itens do personagem e devolve as que
 * aparecem como destino de uma cadeia, na forma "idDoItem:índice". A
 * resolução usa a mesma regra das referências (id, com o nome como
 * reserva), então uma habilidade copiada de outra ficha continua sendo
 * reconhecida.
 *
 * Só conta a cadeia LIGADA: uma entrada desmarcada não esconde nada.
 *
 * @param {Actor} actor
 * @returns {Set<string>}
 */
export function chainTargetKeys(actor) {
  const chaves = new Set();
  for (const it of actor?.items || []) {
    for (const acao of it.system?.actions || []) {
      for (const elo of acao?.chainActions || []) {
        if (!elo || elo.enabled === false || !elo.ref) continue;
        const alvo = resolvePreActivation(actor, elo.ref);
        if (alvo?.kind === "action") chaves.add(`${alvo.item.id}:${alvo.index}`);
      }
    }
  }
  return chaves;
}

/**
 * A ação deve aparecer com botão na ficha do personagem?
 *
 * Esconde apenas o que é alvo de uma cadeia e não pediu para aparecer. Uma
 * ação que ninguém encadeia aparece sempre — a primária não precisa de
 * permissão para existir.
 *
 * @param {Item} item
 * @param {object} action
 * @param {number} index
 * @param {Set<string>} alvosDeCadeia  saída de chainTargetKeys
 * @returns {boolean}
 */
export function actionShowsInSheet(item, action, index, alvosDeCadeia) {
  if (!alvosDeCadeia?.has(`${item?.id}:${index}`)) return true;
  return !!action?.showInSheet;
}

/**
 * Ações disponíveis de um item, preservando o ÍNDICE original de cada uma
 * (a execução na ficha e as emanações referenciam ações por índice).
 * @param {Item} item
 * @returns {Array<{action: object, index: number}>}
 */
export function availableActionsOf(item) {
  const list = item?.system?.actions || [];
  const out = [];
  list.forEach((action, index) => {
    if (actionIsAvailable(item, action)) out.push({ action, index });
  });
  return out;
}
