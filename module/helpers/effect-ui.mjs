import { WORD_TARGET_PREFIX, tipagensComoAlvos, defesasComoAlvos, resistenciasComoAlvos,
         tiposDeCriaturaComoAlvos, acoesComoAlvos, ITEM_TARGET_PREFIX, WEAPON_TAG_PREFIX,
         WEAPON_ANY_TARGET, EMANATION_TARGET_PREFIX, ADJACENCY_TYPES, splitTargetArg,
         CREATURE_TARGET_PREFIX } from "./effects.mjs";
import { visionModeChoices, lightAnimChoices } from "./vision.mjs";
import { modificadoresComCondicao } from "./conditions.mjs";
import { COND_KINDS, COND_OPS, COND_RESOURCES, COND_WHO, FX_POLARITIES, FX_NATURES } from "./effects.mjs";

/**
 * O EDITOR DE EFEITOS, numa peça só.
 *
 * Que alvos cada tipo de efeito aceita, e como uma lista de efeitos vira a
 * lista que o template desenha. Morava dentro da ficha de item; saiu para
 * cá quando a modal do escalonamento passou a precisar do MESMO editor.
 * Duas cópias disso dariam dois conjuntos de alvos para a mesma pergunta —
 * e foi assim que o "crítico automático" acabou com o seletor desabilitado.
 */

/**
 * Palavras arcanas como alvos de efeito ("conjuracao:ignis"), para o seletor.
 * O alvo "conjuracao" puro continua valendo para TODAS as magias.
 */
export function palavrasComoAlvos() {
  const out = {};
  for (const w of CONFIG.LIGEIA?.arcaneWords || []) {
    out[`${WORD_TARGET_PREFIX}${w}`] = `Conjuração — ${w.charAt(0).toUpperCase() + w.slice(1)}`;
  }
  return out;
}

/** Todos os conjuntos de alvo, por nome. Lê só o CONFIG do mundo. */
export function conjuntosDeAlvo() {
  const condDefs = CONFIG.LIGEIA?.conditions || {};
  const condChoices = Object.fromEntries(Object.entries(condDefs).map(([id, d]) => [id, d.label]));
  const sizeChoices = CONFIG.LIGEIA?.sizes || {};
  const sizeTargets = { shift: "Aumentar/Diminuir categorias (usa o valor)", ...sizeChoices };
  const TARGETS = {
    roll: {
      all: "Todas as rolagens",
      forca: "Força", agilidade: "Agilidade", vigor: "Vigor", mente: "Mente",
      percepcao: "Percepção", conjuracao: "Conjuração",
      esquiva: "Esquiva", bloqueio: "Bloqueio", iniciativa: "Iniciativa",
      // Categorias de ataque/defesa. As variantes "corpo a corpo" e
      // "à distância" só valem em ações marcadas (ou não) com
      // "esta ação é corpo a corpo"; as versões "(qualquer)" valem sempre.
      attack: "Ataque (qualquer)",
      attackMelee: "Ataque (corpo a corpo)", attackRanged: "Ataque (à distância)",
      // Defesa: por origem do ataque e por atributo que defende.
      ...defesasComoAlvos(),
      // Resistir a efeitos de uma condição ("+2 contra o que cega").
      ...resistenciasComoAlvos(),
      // Um ITEM da ficha: toda ação dele recebe o bônus.
      [`${ITEM_TARGET_PREFIX}`]: "Item desta ficha (digite o nome)",
      // Conjuração restrita a uma palavra arcana: só as magias que tenham
      // aquela palavra recebem o bônus (e acumulam, se tiverem mais de uma).
      ...palavrasComoAlvos(),
      // Tipagem de arma: só as armas que carregam a tipagem recebem.
      ...tipagensComoAlvos(),
      // Tipo de criatura: o bônus (ou a penalidade) vale CONTRA quem é
      // daquele tipo — "+1 nas rolagens contra mortos-vivos".
      ...tiposDeCriaturaComoAlvos(),
    },
    stat: {
      hp: "PV máximo", mp: "PM máximo", heroic: "Pontos Heroicos máx.", deslocamento: "Deslocamento",
    },
    set: {
      forca: "Força", agilidade: "Agilidade", vigor: "Vigor", mente: "Mente", percepcao: "Percepção",
      bloqueio: "Bloqueio", esquiva: "Esquiva", conjuracao: "Conjuração", iniciativa: "Iniciativa",
      deslocamento: "Deslocamento", percepcao_passiva: "Percepção Passiva",
    },
    areaFilter: { enemies: "Só inimigos", allies: "Só aliados" },
    // Modos de visão e animações de luz vêm do mundo, não de uma lista
    // nossa: um módulo que registre um modo novo aparece aqui sozinho.
    vision: visionModeChoices(),
    visionBlock: visionModeChoices({ keep: false }),
    lightAnim: lightAnimChoices(),
    // IMUNIDADE: a que se é imune. Tipo de dano e condição vêm de listas;
    // circunstância e item são texto digitado ao lado.
    immune: {
      ...Object.fromEntries(Object.entries(CONFIG.LIGEIA?.damageTypes || {})
        .map(([id, l]) => [`dano:${id}`, `Dano — ${l}`])),
      ...Object.fromEntries(Object.entries(condDefs)
        .map(([id, d]) => [`condicao:${id}`, `Condição — ${d.label || id}`])),
      "efeito:": "Circunstância (digite o nome do efeito)",
      "item:": "Item (digite o nome)",
    },
    // AÇÕES POR RODADA: qual ação o efeito dá/tira, ou a licença de correr.
    action: acoesComoAlvos(),
    // EMANAÇÃO: o valor é o raio; o texto ao lado diz que ação a aura
    // dispara a cada turno em quem estiver dentro.
    emanation: { [EMANATION_TARGET_PREFIX]: "Aura (digite a ação que ela dispara)" },
    condition: condChoices,
    size: sizeTargets,
    restore: { hp: "Vida (PV)", mp: "Mana (PM)", heroic: "Pontos Heroicos" },
    // REGENERAÇÃO: o recurso que volta 1 ponto por rodada.
    regen: { hp: "Vida (PV)", mp: "Mana (PM)", heroic: "Pontos Heroicos" },
    none: { all: "—" },
  };
  return TARGETS;
}

/** Os alvos que UM tipo de efeito aceita. `fx` deixa a lista depender da linha. */
export function alvosDoTipo(type, fx = null, T = null) {
  const TARGETS = T || conjuntosDeAlvo();
  const dmgChoices = { all: "Qualquer", ...(CONFIG.LIGEIA?.damageTypes || {}) };
  // Alvos por tipo de efeito (para o select contextual de appliesEffects)
  // `fx` (quando vem) deixa a lista depender da própria linha: a animação
  // de uma fonte de ESCURIDÃO sai de outro registro do Foundry, e uma
  // animação de luz posta numa fonte negativa é ignorada.
  
    switch (type) {
      case "bonus":
      // Os três de adjacência miram as mesmas rolagens que um bônus
      // comum: todas, um atributo ou uma categoria.
      case "adjAlliesFoe":
      case "adjAlliesSelf":
      case "adjEnemiesSelf":
      case "attr":
      case "dice":
      case "rollDice":
      case "reroll1":
      case "reroll6":
      case "crit":
      case "fumble":
      // O crítico automático aceita os mesmos alvos do bônus de rolagem.
      case "autocrit": return TARGETS.roll;
      case "immune": return TARGETS.immune;
      case "action": return TARGETS.action;
      case "emanation": return TARGETS.emanation;
      case "stat": return TARGETS.stat;
      case "set": return TARGETS.set;
      // Dano: por TIPO de dano (fogo, corte...) ou por TIPAGEM de arma
      // ("+1 de dano com armas de Haste"), que soma na parcela principal
      // seja qual for o tipo de dano dela.
      // Também contra um TIPO de criatura: "+2 de dano em mortos-vivos".
      case "damage": return { ...dmgChoices, ...tipagensComoAlvos(), ...tiposDeCriaturaComoAlvos() };
      case "rd":
      case "vuln": return dmgChoices;
      case "condition": return condChoices;
      case "size": return sizeTargets;
      case "restore": return {
        hp: "Vida (PV)", mp: "Mana (PM)", heroic: "Pontos Heroicos",
        // Recuperar AÇÃO devolve o que já foi gasto no turno. Para GANHAR
        // ação a mais por rodada, o tipo é "Ações por rodada".
        standard: "Ação padrão (devolver)", movement: "Ação de movimento (devolver)",
        simple: "Ação simples (devolver)", reaction: "Reação (devolver)",
      };
      // Regeneração: qual recurso volta 1 ponto por rodada.
      case "regen": return TARGETS.regen;
      // Filtro de área forçado: enquanto durar, as áreas e auras do alvo
      // passam a pegar só um lado.
      case "areaFilter": return TARGETS.areaFilter;
      case "vision": return TARGETS.vision;
      case "visionBlock": return TARGETS.visionBlock;
      case "light": return lightAnimChoices({ dark: !!fx?.fxLightDark });
      // "Item aplicado" não tem alvo: o efeito só segura os itens que
      // a ação pôs na ficha, e quem os lista é o próprio efeito.
      case "granted": return { all: "—" };
      // O empurrão também não: ele tira o alvo da área, e pronto.
      case "pushOut": return { all: "—" };
    default: return TARGETS.roll;
  }
}

// Mapa: tipo de efeito → qual conjunto de alvos usar
export const TIPO_PARA_CONJUNTO = {
  dice: "roll",
  rollDice: "roll",
  bonus: "roll",
  // Os três de adjacência miram as mesmas rolagens que um bônus comum.
  adjAlliesFoe: "roll",
  adjAlliesSelf: "roll",
  adjEnemiesSelf: "roll",
  attr: "roll",
  stat: "stat",
  set: "set",
  damage: "none",
  rd: "none",
  vuln: "none",
  // O empurrão não mira nada: o que ele faz é tirar o alvo da área. O
  // valor é a folga em metros além da borda.
  pushOut: "none",
  reroll1: "roll",
  reroll6: "roll",
  crit: "roll",
  fumble: "roll",
  // O crítico automático mira as MESMAS rolagens que um bônus. Estava
  // de fora do mapa: a linha caía no default "none" e o seletor vinha
  // DESABILITADO, sem jeito de dizer em que rolagem o crítico vale.
  autocrit: "roll",
  tempHp: "none",
  // Estes três têm conjunto próprio em TARGETS e estavam de fora do
  // mapa: a linha caía no default "none" e o seletor de alvo vinha
  // DESABILITADO, sem jeito de dizer imune a quê, qual ação ou qual aura.
  immune: "immune",
  // Visão: o alvo é o MODO. Luz: o alvo é a ANIMAÇÃO da chama.
  vision: "vision",
  visionBlock: "visionBlock",
  light: "lightAnim",
  action: "action",
  emanation: "emanation",
  areaFilter: "areaFilter",
  condition: "condition",
  size: "size",
  restore: "restore",
  regen: "regen",
  info: "none",
  // "Aplicar item" não mira nada: quem lista os itens é o próprio
  // efeito. Fica declarado para não depender do default.
  granted: "none",
};

/**
 * Enriquece cada efeito com o que o template precisa para desenhá-lo.
 *
 * `abertos`, quando vem, diz QUAIS linhas aparecem com os campos à mostra;
 * as demais viram um resumo de uma linha. Sem ele, todas vêm abertas — é o
 * caso das listas comuns, que não se dobram.
 */
export function enriquecerEfeitos(lista, T = null, { abertos = null } = {}) {
  const TARGETS = T || conjuntosDeAlvo();
  const typeToTargetSet = TIPO_PARA_CONJUNTO;
  // Enriquece cada efeito com as opções de alvo apropriadas e uma flag
  // indicando se o alvo é aplicável (para o template mostrar select ou "—").
  return (lista || []).map((e, i) => {
    const setKey = typeToTargetSet[e.type] || "none";
    const choices = e.type === "light"
      ? lightAnimChoices({ dark: !!e.lightDark })
      : TARGETS[setKey];
    // Se o alvo atual não existe no conjunto deste tipo, usa o primeiro
    // válido (evita um select mostrando valor fora das opções).
    let target = e.target;
    if (!Object.prototype.hasOwnProperty.call(choices, target)) {
      target = Object.keys(choices)[0];
    }
    return {
      ...e,
      target,
      targetSet: setKey,
      targetChoices: choices,
      targetApplies: setKey !== "none",
      // Alvos com argumento digitado: o seletor fica no prefixo e o texto
      // vai num campo ao lado (ver mergeTargetArg em effects.mjs).
      ...(() => {
        const { prefixo, arg } = splitTargetArg(e.target);
        // "arma" sem dois-pontos é o legado "qualquer tipagem": mostra o
        // mesmo seletor, com o campo vazio.
        const ehArmaQualquer = e.target === WEAPON_ANY_TARGET;
        const pref = prefixo || (ehArmaQualquer ? WEAPON_TAG_PREFIX : "");
        const dicas = {
          [WEAPON_TAG_PREFIX]: ["vazio = qualquer tipagem", "Deixe vazio para valer em qualquer arma tipada, ou escreva a tipagem (Militar, Haste, Duas Mãos...)."],
          [ITEM_TARGET_PREFIX]: ["nome ou código do item", "Nome do item na ficha — ou o código dele, que o botão \"Copiar UUID\" do Foundry dá (Actor.RVYdEOCb3Y5SoUsy.Item.p78bWPk7eoIYgqd1) e o \"Copiar id\" também serve. O nome sobrevive a cópias entre fichas; o código aponta para um item só. Sem preencher a ação ao lado, toda ação dele recebe o efeito."],
          "efeito:": ["nome do efeito", "Casa por trecho do nome, sem acento nem maiúscula."],
          // O campo da linhagem só aparece nos alvos de criatura, e o
          // prefixo é "criatura:<tipo>:" — um por tipo.
          ...Object.fromEntries(Object.keys(CONFIG.LIGEIA?.creatureTypes || {})
            .map((t) => [`${CREATURE_TARGET_PREFIX}${t}:`, ["raça ou herança (vazio = qualquer)", "Só vale contra quem tiver esta RAÇA ou HERANÇA — um humanoide é sempre humanoide de alguma coisa. Arraste a raça ou a herança para este campo, ou escreva o nome. Vazio vale para o tipo inteiro."]])),
          [EMANATION_TARGET_PREFIX]: ["ação que a aura dispara", "Nome da ação que a aura refaz a cada turno em quem estiver dentro — \"Item — Ação\" ou só a ação. Vazio = a aura é só o círculo no mapa. O VALOR do efeito é o raio, em metros."],
        };
        const [hint, title] = dicas[pref] || ["", ""];
        return {
          targetSel: pref || e.target,
          targetArgPrefix: pref,
          targetArg: arg,
          targetArgHint: hint,
          targetArgTitle: title,
        };
      })(),
      // damage, rd e vuln têm tipo de dano associado
      isDamageType: e.type === "damage" || e.type === "rd" || e.type === "vuln",
      // vuln mostra o toggle de valor percentual
      isVuln: e.type === "vuln",
      isRd: e.type === "rd",
      // reroll1/reroll6 mostram o campo "todos" e o valor é uma contagem
      isReroll: e.type === "reroll1" || e.type === "reroll6",
      // Os de adjacência ganham o campo "a cada quantos".
      isAdjacency: ADJACENCY_TYPES.has(e.type),
      isLight: e.type === "light",
      // Alvo de item abre o campo que limita o efeito a UMA ação dele.
      isItemTarget: String(e.target || "").startsWith(ITEM_TARGET_PREFIX),
      // Dobra: aberta mostra os campos, fechada mostra só o resumo.
      aberto: abertos ? abertos.has(i) : true,
      // 0 é a "falha nenhuma": entra junto com o efeito principal, na hora
      // em que ele é aplicado. Dizer "0ª falha" não ajudaria ninguém.
      failureLabel: (parseInt(e.failure, 10) || 0) === 0 ? "de imediato" : `${parseInt(e.failure, 10)}ª falha`,
      resumo: resumoDoEfeito(e, choices),
    };
  });
}

/**
 * Uma linha de texto dizendo o que o efeito faz, para quando ele está
 * fechado. O nome que o jogador deu vem na frente; sem nome, o tipo.
 */
export function resumoDoEfeito(e, choices = null) {
  const partes = [];
  if (e?.label) partes.push(e.label);
  partes.push(ROTULOS_DE_TIPO[e?.type] || e?.type || "efeito");
  const alvo = (choices || {})[e?.target];
  // "Todas as rolagens" não acrescenta nada a quem lê; os outros, sim.
  if (alvo && e?.target !== "all") partes.push(alvo);
  const v = String(e?.value ?? "").trim();
  if (v && v !== "0") partes.push(v.startsWith("-") ? v : `+${v}`);
  return partes.join(" · ");
}

export const ROTULOS_DE_TIPO = {
    dice: "+Dados de Melhoria (muda o atributo)",
    rollDice: "+Dados na Rolagem (só na rolagem)",
    bonus: "+Bônus em Rolagem (só na rolagem)",
    attr: "+Bônus de Atributo (muda o atributo)",
    stat: "Modificar Valor",
    set: "Definir Valor",
    damage: "Bônus de Dano",
    rd: "Redução de Dano",
    vuln: "Vulnerabilidade a Dano",
    reroll1: "Rerrolar dados que caem 1",
    reroll6: "Rerrolar dados que caem 6",
    crit: "Crítico aprimorado",
    fumble: "Falha crítica piorada",
    autocrit: "Crítico automático (os dados saem 6)",
    immune: "Imunidade",
    action: "Ações por rodada (dá, tira ou libera corrida)",
    emanation: "Emanação (aura em volta de quem carrega)",
    tempHp: "Sobrevida ao ativar",
    areaFilter: "Filtro de área (força só aliados/inimigos)",
    condition: "Condição (marca enquanto durar)",
    size: "Tamanho (muda a categoria)",
    restore: "Recuperar recurso (ao aplicar)",
    // Não acumula: com várias na ficha, cada recurso ainda volta só 1.
    regen: "Regeneração de recurso (+1 por rodada, não acumula)",
    pushOut: "Empurrar para fora da área (ao aplicar)",
    vision: "Visão (alcance e modo)",
    light: "Luz pessoal (tocha)",
    visionBlock: "Impedir um modo de visão",
    adjAlliesFoe: "Por aliados adjacentes ao alvo",
    adjAlliesSelf: "Por aliados adjacentes a você",
    adjEnemiesSelf: "Por inimigos adjacentes a você",
    // Marcador do efeito que SEGURA itens concedidos. Não modifica nada:
    // existe para a ficha dizer o que aquele efeito é, em vez de mostrar
    // o primeiro tipo da lista como se fosse um bônus de rolagem.
    granted: "Aplicar item",
    info: "Condição / Texto",
};

/**
 * Tudo o que o template do editor de efeitos lê, além da lista em si.
 * A ficha de item e a modal do degrau pegam daqui — dois lugares montando
 * estas listas à mão acabariam divergindo.
 */
export function contextoDoEditor() {
  const condDefs = CONFIG.LIGEIA?.conditions || {};
  return {
    effectTypes: ROTULOS_DE_TIPO,
    condKinds: COND_KINDS,
    condOps: COND_OPS,
    condResources: COND_RESOURCES,
    condWho: COND_WHO,
    condAttributes: {
      forca: "Força", agilidade: "Agilidade", vigor: "Vigor", mente: "Mente", percepcao: "Percepção",
      bloqueio: "Bloqueio", esquiva: "Esquiva", conjuracao: "Conjuração",
      iniciativa: "Iniciativa", deslocamento: "Deslocamento",
    },
    fxPolarities: FX_POLARITIES,
    fxNatures: FX_NATURES,
    damageTypesWithAny: { "": "Qualquer", ...(CONFIG.LIGEIA?.damageTypes || {}) },
    conditionChoices: Object.fromEntries(Object.entries(condDefs).map(([id, d]) => [id, d.label])),
  };
}

/**
 * Mescla os efeitos aplicados vindos do FORMULÁRIO sobre os que já estão
 * gravados, preservando o que o formulário não tem como enviar.
 *
 * A aba Efeitos & Condições mostra só parte de cada efeito: rótulo,
 * duração, o primeiro modificador, o visual e a rolagem de encerramento.
 * Tudo o mais — dano contínuo, regeneração, sobrevida vinculada, o id da
 * barreira, a animação puxada, a condição marcada, o item encantado — não
 * tem input nenhum. Sem esta mesclagem o DataModel repõe esses campos pelos
 * valores iniciais a cada gravação, e qualquer digitada na ficha (mudar os
 * PV à mão, por exemplo) zerava o dano contínuo, estourava as barreiras e
 * apagava as animações.
 *
 * Também preserva os modificadores além do primeiro: a ficha edita apenas
 * `effects.0`, mas um efeito vindo de uma ação pode trazer vários.
 *
 * @param {Array<object>} guardados Os efeitos gravados na ficha agora.
 * @param {Array<object>} doForm Os que o formulário mandou.
 * @param {string[]} idsNoForm O fxId de cada posição, como a ficha foi desenhada.
 * @returns {Array<object>}
 */
export function mesclarEfeitosDoFormulario(guardados, doForm, idsNoForm = []) {
  guardados = guardados || [];
  // O formulário identifica cada efeito pela POSIÇÃO. Se a lista tiver
  // mudado entre o desenho da ficha e a gravação (o Mestre aplicou um
  // efeito no meio, por exemplo), a posição aponta para outro efeito e a
  // mesclagem misturaria campos de dois. O id guardado resolve: quando a
  // ficha desenhada trazia um, a mesclagem procura por ele primeiro.
  const porId = new Map(guardados.filter((ae) => ae?.fxId).map((ae) => [ae.fxId, ae]));
  return doForm.map((novo, i) => {
    const idEsperado = idsNoForm[i];
    const velho = (idEsperado && porId.get(idEsperado)) || guardados[i];
    if (!velho) return novo;                    // efeito novo: nada a preservar
    // A posição aponta para OUTRO efeito e não há id para reencontrar o
    // certo: é mais seguro não mesclar do que misturar dois efeitos.
    if (idEsperado && velho.fxId && velho.fxId !== idEsperado) return novo;
    const base = foundry.utils.deepClone(velho.toObject?.() ?? velho);

    // Os modificadores: o form traz só o primeiro; os demais ficam.
    // Na MESMA forma em que a ficha os mostrou: uma condição guardada só
    // em conditionId apareceu como modificador 0, e é nessa posição que o
    // formulário a devolve — sem isto, ela cairia em cima de outro.
    const { efeitos: efeitosVelhos, inserida } = modificadoresComCondicao(base);
    const efeitosNovos = Array.isArray(novo.effects) ? novo.effects : [];
    const efeitos = efeitosVelhos.map((e, j) =>
      (efeitosNovos[j] ? foundry.utils.mergeObject(e, efeitosNovos[j], { inplace: false }) : e),
    );
    for (let j = efeitosVelhos.length; j < efeitosNovos.length; j++) efeitos.push(efeitosNovos[j]);

    const semEfeitos = { ...novo };
    delete semEfeitos.effects;
    const juntado = foundry.utils.mergeObject(base, semEfeitos, { inplace: false });
    juntado.effects = efeitos;
    // Trocou o tipo de uma condição na forma antiga: ela deixa de ser
    // condição. Na forma nova quem percebe é a sincronização (ela vê a
    // condição sumir do modificador 0); na antiga não havia modificador
    // para ela comparar, então o aviso sai daqui.
    if (inserida && efeitos[0]?.type !== "condition") juntado.conditionId = "";
    return juntado;
  });
}
