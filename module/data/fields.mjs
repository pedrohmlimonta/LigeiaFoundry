/**
 * Campos de dados reutilizáveis entre os modelos de Item.
 * Foundry V13 — usa foundry.data.fields.
 */
const fields = foundry.data.fields;

/**
 * PARCELAS DE DANO EXTRA: cada uma com fórmula, tipo, recurso e
 * escalonamento próprios (podem repetir o tipo ou variar). A mesma forma
 * no dano extra da ação e no dano que um ENCANTAMENTO faz as ações do item
 * causarem — o motor rola e aplica as duas do mesmo jeito.
 */
export function extraDamageField() {
  return new fields.ArrayField(
    new fields.SchemaField({
      formula: new fields.StringField({ blank: true, initial: "" }),
      type: new fields.StringField({ blank: true, initial: "" }),
      resource: new fields.StringField({ initial: "hp", choices: ["hp", "mp", "heroic"] }),
      // Se esta parcela também recebe o dano escalonado (bônus por
      // superar a defesa). Independente do escalonamento do dano principal.
      scaling: new fields.BooleanField({ initial: false }),
    }),
    { initial: [] },
  );
}

/**
 * Um efeito mecânico que um item pode conceder quando ativo.
 * Tipos: dice (+dados melhoria), bonus (+rolagem), stat (modifica valor),
 *        set (define valor fixo), damage, rd (redução de dano), tempHp
 *        (sobrevida concedida ao ativar o item), areaFilter (força as áreas
 *        do personagem a afetar só aliados/só inimigos), condition (marca uma
 *        condição enquanto o efeito durar), info (texto).
 */
export function effectField() {
  return new fields.ArrayField(
    new fields.SchemaField({
      type: new fields.StringField({
        required: true,
        initial: "bonus",
        // "granted" é o MARCADOR do efeito que traz itens: não modifica
        // nada, só diz o que aquele efeito é. Sem ele nesta lista o
        // DataModel recusava a gravação inteira, e o efeito nunca chegava à
        // ficha do alvo — a habilidade entrava e ficava órfã.
        choices: ["dice", "rollDice", "bonus", "attr", "stat", "set", "damage", "rd", "vuln", "reroll1", "reroll6", "crit", "fumble", "autocrit", "immune", "action", "emanation", "tempHp", "areaFilter", "condition", "size", "restore", "regen", "info", "granted", "adjAlliesFoe", "adjAlliesSelf", "adjEnemiesSelf", "vision", "light", "visionBlock", "pushOut"],
      }),
      // CLASSIFICAÇÃO (dois eixos de polos opostos, ver helpers/effects.mjs):
      // é o que a dissipação lê para saber o que pode anular.
      polarity: new fields.StringField({ initial: "none", choices: ["none", "positive", "negative"] }),
      nature: new fields.StringField({ initial: "none", choices: ["none", "magical", "natural"] }),
      // CONDICIONAL: o efeito só vale quando a circunstância acontece.
      // Desligado (o normal), o efeito vale sempre que o item estiver ativo.
      conditional: new fields.SchemaField({
        enabled: new fields.BooleanField({ initial: false }),
        // O QUE se observa:
        //   resource  — PV, PM, PH ou sobrevida (valor ou % do máximo)
        //   attribute — um atributo primário ou secundário
        //   condition — o personagem está com a condição marcada
        //   itemActive— um item da ficha está ligado
        //   itemUsed  — uma ação daquele item foi usada nesta cena
        kind: new fields.StringField({
          initial: "resource",
          choices: ["resource", "attribute", "condition", "itemActive", "itemUsed"],
        }),
        // Qual recurso/atributo/condição, ou o NOME do item (itemActive,
        // itemUsed). No nome, casa por trecho, sem acento nem maiúscula.
        target: new fields.StringField({ blank: true, initial: "mp" }),
        // Como comparar (só para resource/attribute).
        op: new fields.StringField({
          initial: "lte",
          choices: ["lte", "lt", "eq", "gte", "gt", "ne"],
        }),
        // Com o que comparar — número ou fórmula com @variáveis.
        value: new fields.StringField({ blank: true, initial: "0" }),
        // Comparar com a PORCENTAGEM do máximo em vez do valor cru
        // ("PV abaixo de 50%").
        percent: new fields.BooleanField({ initial: false }),
        // De quem é a circunstância: de quem CARREGA o efeito, ou de quem o
        // aplicou. Um amuleto que acende com o PV do dono usa "self".
        who: new fields.StringField({ initial: "self", choices: ["self", "caster"] }),
      }),
      target: new fields.StringField({ required: true, initial: "all" }),
      // Número OU fórmula determinística com @variáveis do dono — ex.:
      // "floor(@nivel/2)". Dados (1d6) NÃO valem; ver resolveEffectValue.
      value: new fields.StringField({ required: true, blank: true, initial: "0" }),
      // Para reroll1/reroll6: se true, rerrola TODOS os dados que caírem no
      // valor alvo (ignora "value"). Senão, rerrola até "value" dados.
      rerollAll: new fields.BooleanField({ required: false, initial: false }),
      // Para "vuln": se true, o valor é PERCENTUAL (+50 = +50%, +100 = dobro);
      // se false (padrão), é um acréscimo fixo de dano (+N), espelhando a RD.
      vulnPercent: new fields.BooleanField({ required: false, initial: false }),
      // RD que ACUMULA. A regra é "proteções contra o mesmo tipo de dano não
      // se acumulam: vale a maior"; marcada, esta soma por cima das outras,
      // venham de onde vierem (ver damageReductionFor em dice.mjs).
      rdStack: new fields.BooleanField({ required: false, initial: false }),
      // RD que acumula SÓ COM AS DO MESMO ITEM (só nos efeitos de um item):
      // soma com as outras RD daquele item; contra as de outros itens,
      // continua valendo a maior.
      rdStackItem: new fields.BooleanField({ required: false, initial: false }),
      // A CADA QUANTOS, nos efeitos de adjacência: o valor é somado uma vez
      // a cada `per` criaturas adjacentes. Com per=2 e valor=1, dois
      // aliados dão +1 e quatro dão +2; com per=1 e valor=2, cada aliado
      // dá +2. Sobras não contam: três aliados com per=2 ainda dão +1.
      per: new fields.StringField({ required: false, blank: true, initial: "1" }),
      // LUZ PESSOAL (tipo "light"): o token vira uma tocha. O `value` é o
      // raio de luz TOTAL e o `target`, a animação da chama. Raio médio em
      // branco acompanha o total. A intensidade da cor é o "Color Intensity"
      // da ficha de token do Foundry (0 a 1).
      lightDim: new fields.StringField({ required: false, blank: true, initial: "" }),
      lightColor: new fields.StringField({ required: false, blank: true, initial: "" }),
      lightAlpha: new fields.StringField({ required: false, blank: true, initial: "0.5" }),
      lightSpeed: new fields.StringField({ required: false, blank: true, initial: "5" }),
      lightIntensity: new fields.StringField({ required: false, blank: true, initial: "5" }),
      // ESCURIDÃO: a mesma fonte, ao contrário. Em vez de iluminar, apaga —
      // bloqueia luz e visão, e as bordas dela barram a vista como paredes.
      // A prioridade resolve a briga quando luz e escuridão se sobrepõem:
      // ganha a maior, e no empate ganha a escuridão.
      // Alvo "item:": restringe o efeito a UMA ação daquele item, pelo nome
      // dela. Em branco, vale em todas as ações do item.
      targetAction: new fields.StringField({ required: false, blank: true, initial: "" }),
      lightDark: new fields.BooleanField({ initial: false }),
      lightPriority: new fields.StringField({ required: false, blank: true, initial: "0" }),
      label: new fields.StringField({ required: false, blank: true, initial: "" }),
      enabled: new fields.BooleanField({ initial: true }),
      // ESCALONAMENTO — dois campos, de mãos trocadas:
      //
      // `failure` é CONFIGURAÇÃO: num efeito da lista de escalonamento, diz
      // em qual falha do alvo ele entra (1 é a primeira). Vários efeitos
      // podem apontar para a mesma falha — entram todos juntos. Ignorado
      // nos efeitos comuns.
      failure: new fields.StringField({ required: false, blank: true, initial: "1" }),
      // `fromEscalation` é HISTÓRIA: num efeito que JÁ entrou por uma
      // falha, diz de qual falha ele veio. Vazio nos demais. Serve para a
      // ficha mostrar a origem — no mais ele é um efeito como os outros, e
      // por isso mora na mesma lista: tudo que lê os efeitos já o lê.
      fromEscalation: new fields.StringField({ required: false, blank: true, initial: "" }),
      // ENCANTAR: em vez de valer para o personagem, este efeito é gravado
      // num ITEM escolhido na hora e passa a valer nas ações dele.
      enchant: new fields.BooleanField({ required: false, initial: false }),
      // Nível em que o efeito passa a valer (SÓ habilidades usam isto):
      //   "all" = sempre; "B" = a partir de Básico; "A" = a partir de
      //   Avançado; "E" = só no Épico/Especial.
      // Para outros tipos de item, fica "all" e é ignorado.
      level: new fields.StringField({
        required: false,
        initial: "all",
        choices: ["all", "B", "A", "E"],
      }),
      // Tipo de dano (relevante para type "damage", "rd" e "vuln").
      //   "" / "all" = aplica a qualquer tipo de dano.
      //   Caso contrário, restringe ao tipo (ex.: rd "fogo" só reduz fogo;
      //   vuln "fogo" só aumenta o dano de fogo recebido).
      damageType: new fields.StringField({ required: false, blank: true, initial: "" }),
    }),
  );
}

/**
 * Um custo de recurso (mp, hp, hpTemp, heroic) para ativar/usar um item.
 */
/**
 * ESCALONAMENTO: os efeitos que entram a cada falha.
 *
 * Um efeito aplicável pode escalonar: a cada FALHA do alvo na rolagem de
 * início de turno para se livrar dele, os efeitos marcados para aquela
 * falha entram também. O efeito inicial continua; os escalonados se somam.
 *
 * É uma lista de efeitos comuns — mesmos tipos, mesmos alvos, mesmos
 * campos —, cada um dizendo no campo `failure` em qual falha entra. Vários
 * na mesma falha entram juntos.
 *
 * Viaja da ação para a ficha do alvo junto com o efeito, e pode ser
 * ajustada nos dois lugares.
 */
export function escalationField() {
  return effectField();
}

export function costField() {
  return new fields.ArrayField(
    new fields.SchemaField({
      resource: new fields.StringField({
        required: true,
        initial: "mp",
        choices: ["mp", "hp", "hpTemp", "heroic"],
      }),
      // Número OU fórmula com @variáveis ("ceil(@nivel/2)"), como os demais
      // custos do sistema.
      value: new fields.StringField({ required: true, blank: true, initial: "0" }),
      label: new fields.StringField({ required: false, blank: true, initial: "" }),
      // QUANDO este custo é cobrado, conforme o nível que está sendo
      // ATIVADO (não o adquirido). Para habilidades e complicações:
      //   all  — sempre, em qualquer ativação (a habilidade como um todo)
      //   B/A/E — só quando ativada naquele nível
      //   A+   — ativada no Avançado, somando os custos do Básico
      //   E+   — ativada no Épico, somando os do Avançado e do Básico
      // Ver costsForLevel em helpers/effects.mjs.
      level: new fields.StringField({
        required: false,
        initial: "all",
        choices: ["all", "B", "A", "E", "A+", "E+"],
      }),
    }),
  );
}

/**
 * Campos comuns a itens "ativáveis" (passivo/ativo + efeitos + custos).
 */
export function activatableFields() {
  return {
    // ENCANTAMENTOS recebidos: efeitos gravados NESTE item que valem nas
    // ações dele (ver helpers/enchant.mjs). Cada um tem a mesma forma dos
    // demais efeitos, mais duração e procedência.
    enchantments: new fields.ArrayField(
      new fields.SchemaField({
        id: new fields.StringField({ blank: true, initial: "" }),
        label: new fields.StringField({ blank: true, initial: "Encantamento" }),
        effects: effectField(),
        rounds: new fields.StringField({ blank: true, initial: "0" }),
        remaining: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        // Como a duração conta. "rounds" é o padrão por causa dos
        // encantamentos antigos, que só sabiam contar rodadas.
        durMode: new fields.StringField({ blank: true, initial: "rounds" }),
        until: new fields.NumberField({ required: false, nullable: true, initial: null }),
        source: new fields.StringField({ blank: true, initial: "" }),
        disabled: new fields.BooleanField({ initial: false }),
        // USOS: quantos faltam e quantos eram (0 em usesMax = sem limite).
        // Cada uso de uma ação que o encantamento afeta gasta um; no zero
        // ele acaba (ver gastarUsosDosEncantamentos em helpers/enchant.mjs).
        uses: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        usesMax: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        // "use" = a cada uso da ação; "hit" = só quando ela acerta alguém.
        spendOn: new fields.StringField({ initial: "use", choices: ["use", "hit"] }),
        // DANO EXTRA que as ações do item passam a causar (nas escolhidas,
        // e só nas que já causam dano). Ver danoExtraDoEncantamento.
        extraDamage: extraDamageField(),
        // EFEITOS QUE AS AÇÕES DO ITEM PASSAM A APLICAR NO ALVO.
        //
        // Diferente de `effects` acima: aqueles mexem na ROLAGEM e no DANO
        // das ações do item (mais um bônus, mais um dado). Estes são
        // aplicados a QUEM a ação acertar, como se a própria ação os
        // tivesse. Mesma entrada da ação, de propósito: o resto do sistema
        // não precisa saber de onde o efeito veio.
        appliesEffects: appliesEffectsField(),
        // EM QUAIS AÇÕES do item. Vazio = todas. Guarda o rótulo da ação
        // normalizado (sem acento, minúsculo), que é como o sistema já
        // identifica uma ação em "item:espada@@golpe forte".
        actions: new fields.ArrayField(new fields.StringField(), { initial: [] }),
      }),
      { initial: [] },
    ),
    // LEGADO: antes a soma dos níveis anteriores era uma trava do item
    // inteiro. Hoje cada custo diz por si se soma os inferiores ("A+"/"E+"),
    // o que permite misturar os dois modos na mesma habilidade. O campo fica
    // para a migração (ver migrateCostLevels em item-data.mjs).
    costsCumulative: new fields.BooleanField({ initial: false }),
    // NÍVEL ESCOLHIDO PARA ESTA ATIVAÇÃO (B/A/E). Vazio = usa o adquirido.
    // Nunca passa do adquirido; ver activationLevelOf em helpers/effects.mjs.
    activeLevel: new fields.StringField({ blank: true, initial: "" }),
    // CONCEDIDO: este item foi posto na ficha por um efeito, não comprado.
    // Uma habilidade concedida não cobra XP de quem a recebeu, e some junto
    // do efeito que a trouxe — a menos que tenha vindo como permanente.
    granted: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      source: new fields.StringField({ blank: true, initial: "" }),
      permanent: new fields.BooleanField({ initial: false }),
    }),
    // TRAVA DE ENCANTAMENTO: marcada, o item não aparece na lista de escolha
    // de "encantar um item". Desmarcada por padrão — todo item encantável
    // entra na lista até alguém decidir o contrário.
    noEnchant: new fields.BooleanField({ initial: false }),
    // O ENCANTAMENTO QUE ESTE ITEM CRIA: quando efeitos dele estão marcados
    // "encantar", ligar o item encanta outro. Duração vazia = enquanto este
    // item estiver ligado (o de sempre); usos vazios = sem limite. Os mesmos
    // campos do efeito de ação e do efeito da ficha.
    enchantDurMode: new fields.StringField({ blank: true, initial: "" }),
    enchantDurRounds: new fields.StringField({ blank: true, initial: "1" }),
    enchantUses: new fields.StringField({ blank: true, initial: "" }),
    enchantSpendOn: new fields.StringField({ initial: "use", choices: ["use", "hit"] }),
    enchantDamage: extraDamageField(),
    // Efeito visual PERSISTENTE enquanto o item estiver ligado (Sequencer)
    fxFile: new fields.StringField({ blank: true, initial: "" }),
    fxScale: new fields.StringField({ blank: true, initial: "1" }),
    // Animação PUXADA do item (Automated Animations), como nas ações: um
    // instantâneo de flags.autoanimations. O visual é tocado pelo Sequencer a
    // partir dela e dura exatamente enquanto o efeito estiver ativo.
    fxAaConfig: new fields.ObjectField({ required: false, nullable: true, initial: null }),
    fxAaName: new fields.StringField({ blank: true, initial: "" }),
    // Força a animação puxada a FICAR no token enquanto o efeito durar
    // (liga a persistência do Automated Animations, mesmo que ela não
    // esteja marcada no menu dele). Desmarcada, a animação segue o que
    // estiver configurado lá — normalmente um disparo único.
    fxAaPersist: new fields.BooleanField({ initial: true }),
    // LEGADO: antes disparava a animação do Automated Animations ao ligar o
    // item, o que tocava uma segunda animação junto da puxada. O campo fica
    // para não invalidar fichas antigas, mas não é mais lido nem exibido —
    // hoje existe só o botão "puxar animação do item".
    animOnActivate: new fields.BooleanField({ initial: true }),
    // Por padrão os itens são ATIVÁVEIS (precisam ser ligados para valer) e
    // começam desligados (active=false). Use "passive" para efeitos sempre-on.
    mode: new fields.StringField({
      required: true,
      initial: "active",
      choices: ["passive", "active"],
    }),
    active: new fields.BooleanField({ initial: false }),
    // HORA EM QUE FOI LIGADO (ms). Serve à pilha de visão e luz: entre dois
    // efeitos que mexem na mesma coisa, vale o ativado por último; quando ele
    // é desligado, volta a valer o anterior (ver helpers/vision.mjs).
    activeSince: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
    // DURAÇÃO LIGADO: ligado, o item desliga sozinho ao fim dela. Vazio =
    // sem duração (fica ligado até alguém desligar). Rodadas, turnos ou o
    // relógio do mundo (ver helpers/item-duration.mjs).
    activeDurMode: new fields.StringField({ blank: true, initial: "" }),
    activeDurRounds: new fields.StringField({ blank: true, initial: "1" }),
    // O que falta, gravado AO LIGAR: rodadas/turnos restantes, ou o
    // instante (relógio do mundo) em que acaba. Zerados ao desligar.
    activeRemaining: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
    activeUntil: new fields.NumberField({ required: false, nullable: true, initial: null }),
    // ATIVAÇÃO AUTOMÁTICA: o item se liga sozinho quando a circunstância
    // acontece — o amuleto que acende quando o PV cai pela metade, a lâmina
    // que desperta quando a mana acaba. Mesmo desenho do efeito condicional.
    autoActivate: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      kind: new fields.StringField({
        initial: "resource",
        choices: ["resource", "attribute", "condition", "itemActive", "itemUsed"],
      }),
      target: new fields.StringField({ blank: true, initial: "hp" }),
      op: new fields.StringField({ initial: "lte", choices: ["lte", "lt", "eq", "gte", "gt", "ne"] }),
      value: new fields.StringField({ blank: true, initial: "0" }),
      percent: new fields.BooleanField({ initial: false }),
      // Desliga sozinho quando a circunstância deixa de valer.
      off: new fields.BooleanField({ initial: true }),
    }),
    // ECONOMIA DE AÇÕES (opcional): que ação LIGAR este item consome.
    // "none" = não consome nenhuma. Só pesa com a economia de ações ligada.
    actionCost: new fields.StringField({
      initial: "none",
      choices: ["none", "standard", "movement", "simple", "reaction", "free"],
    }),
    // SUSTENTAÇÃO: o item ligado cobra uma ação a cada turno para CONTINUAR
    // ligado. Quem não tiver a ação na hora, perde o item — ele se desfaz
    // sozinho. Só pesa com a economia de ações ligada.
    sustain: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      action: new fields.StringField({ initial: "simple", choices: ["none", "standard", "movement", "simple", "reaction", "free"] }),
    }),
    effects: effectField(),
    costs: costField(),
  };
}

/**
 * Campos de AÇÃO/ROLAGEM comuns a itens que podem rolar e atacar
 * (habilidade, magia, equipamento, traço).
 *
 *  - canRoll: se a ação dispara uma rolagem ao ser clicada.
 *  - rollAttr: atributo do ATACANTE usado na rolagem (força…esquiva).
 *  - rollBonus / rollDice: bônus plano e dados de melhoria extras.
 *  - hasTarget: se a ação exige rolagem de DEFESA do alvo.
 *  - defenseAttr: atributo de DEFESA que o alvo rola (esquiva…percepção).
 *  - damage / damageType: fórmula de dano e o tipo (corte, fogo, …).
 *    O dano só é aplicado/sugerido se houver dano definido.
 */
/**
 * EFEITOS QUE ALGO APLICA NO ALVO.
 *
 * Nasceu dentro da ação, que é onde quase sempre está. Virou fábrica quando
 * o ENCANTAMENTO passou a poder fazer as ações de um item aplicarem efeitos
 * também: os dois precisam da MESMA entrada, com os mesmos campos, para o
 * resto do sistema não ter de saber de onde o efeito veio.
 */
export function appliesEffectsField() {
  return new fields.ArrayField(
    new fields.SchemaField({
      label: new fields.StringField({ blank: true, initial: "Efeito" }),
      // Degraus que entram a cada falha do alvo na resistência.
      escalation: escalationField(),
      // Tipo do modificador (mesma lista dos efeitos de itens + condição)
      fxType: new fields.StringField({
        initial: "bonus",
        choices: ["bonus", "dice", "rollDice", "attr", "stat", "set", "damage", "rd", "vuln", "reroll1", "reroll6", "crit", "fumble", "autocrit", "immune", "action", "emanation", "restore", "regen", "areaFilter", "condition", "size", "granted", "adjAlliesFoe", "adjAlliesSelf", "adjEnemiesSelf", "vision", "light", "visionBlock", "pushOut"],
      }),
      // ITENS QUE ESTE EFEITO TRAZ: habilidades, traços, equipamentos ou
      // magias arrastados para dentro dele. Enquanto o efeito estiver na
      // ficha do alvo, eles estão também; quando ele sai, eles saem.
      //
      // A duração é a DO EFEITO — não há uma segunda a configurar. Só o
      // "permanente" escapa: aquele item fica mesmo depois que o efeito
      // passa.
      grants: new fields.ArrayField(
        new fields.SchemaField({
          enabled: new fields.BooleanField({ initial: true }),
          itemUuid: new fields.StringField({ blank: true, initial: "" }),
          itemName: new fields.StringField({ blank: true, initial: "" }),
          itemType: new fields.StringField({ blank: true, initial: "" }),
          img: new fields.StringField({ blank: true, initial: "" }),
          permanent: new fields.BooleanField({ initial: false }),
        }),
        { initial: [] },
      ),
      // Alvo do modificador — depende do tipo (atributo, recurso, tipo de
      // dano ou id de condição). Sempre escolhido por select.
      fxTarget: new fields.StringField({ blank: true, initial: "all" }),
      // Número OU fórmula com @variáveis do CONJURADOR, resolvida na hora
      // de aplicar — ex.: "floor(@nivel/2)".
      fxValue: new fields.StringField({ blank: true, initial: "0" }),
      // A CADA QUANTOS, nos efeitos de adjacência (ver `per` em
      // effectField): o valor conta uma vez a cada tantas criaturas.
      fxPer: new fields.StringField({ blank: true, initial: "1" }),
      // LUZ (ver os campos light* em effectField).
      fxLightDim: new fields.StringField({ blank: true, initial: "" }),
      fxLightColor: new fields.StringField({ blank: true, initial: "" }),
      fxLightAlpha: new fields.StringField({ blank: true, initial: "0.5" }),
      fxLightSpeed: new fields.StringField({ blank: true, initial: "5" }),
      fxLightIntensity: new fields.StringField({ blank: true, initial: "5" }),
      fxTargetAction: new fields.StringField({ blank: true, initial: "" }),
      fxLightDark: new fields.BooleanField({ initial: false }),
      fxLightPriority: new fields.StringField({ blank: true, initial: "0" }),
      // Marcada, a luz NÃO vai para o alvo: fica acesa no lugar onde a área
      // caiu, pelo tempo que a área durar (ver helpers/vision.mjs).
      fxLightArea: new fields.BooleanField({ initial: false }),
      // Para reroll: se true, rerrola TODOS os dados no valor alvo.
      fxAll: new fields.BooleanField({ initial: false }),
      // RD aplicada que ACUMULA por cima das outras (vira rdStack no
      // efeito do alvo). Campo próprio, e não o fxAll de "Todos"/"%": um
      // efeito que já foi vulnerabilidade com % e virou RD não pode chegar
      // acumulativo sem ninguém ter marcado.
      fxRdStack: new fields.BooleanField({ initial: false }),
      // Duração: rodadas, até o fim da cena, um tempo do relógio do
      // mundo (hora, dia, semana, mês, ano) ou permanente.
      // Ver helpers/effects.mjs — DURATION_MODES.
      durationMode: new fields.StringField({ initial: "scene", choices: ["rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"] }),
      // A QUANTIDADE da duração: "3" com o modo "dia" são três dias.
      // Cena e permanente ignoram este número.
      durationRounds: new fields.StringField({ blank: true, initial: "1" }),
        // CONDICIONAL: o efeito só vale quando a circunstância acontece.
      // Desligado (o normal), o efeito vale sempre que o item estiver ativo.
      conditional: new fields.SchemaField({
        enabled: new fields.BooleanField({ initial: false }),
        // O QUE se observa:
        //   resource  — PV, PM, PH ou sobrevida (valor ou % do máximo)
        //   attribute — um atributo primário ou secundário
        //   condition — o personagem está com a condição marcada
        //   itemActive— um item da ficha está ligado
        //   itemUsed  — uma ação daquele item foi usada nesta cena
        //   lastRoll  — o resultado da ÚLTIMA rolagem (em `target`, que
        //               rolagem observar; em branco, qualquer uma)
        kind: new fields.StringField({
          initial: "resource",
          choices: ["resource", "attribute", "condition", "itemActive", "itemUsed", "lastRoll"],
        }),
        // Qual recurso/atributo/condição, ou o NOME do item (itemActive,
        // itemUsed). No nome, casa por trecho, sem acento nem maiúscula.
        target: new fields.StringField({ blank: true, initial: "mp" }),
        // Como comparar (só para resource/attribute).
        op: new fields.StringField({
          initial: "lte",
          choices: ["lte", "lt", "eq", "gte", "gt", "ne"],
        }),
        // Com o que comparar — número ou fórmula com @variáveis.
        value: new fields.StringField({ blank: true, initial: "0" }),
        // Comparar com a PORCENTAGEM do máximo em vez do valor cru
        // ("PV abaixo de 50%").
        percent: new fields.BooleanField({ initial: false }),
        // De quem é a circunstância: de quem CARREGA o efeito, ou de quem o
        // aplicou. Um amuleto que acende com o PV do dono usa "self".
        who: new fields.StringField({ initial: "self", choices: ["self", "caster"] }),
      }),
      // CLASSIFICAÇÃO do efeito que vai para o alvo — é com ela que uma
      // dissipação sabe se pode anulá-lo.
      fxPolarity: new fields.StringField({ initial: "none", choices: ["none", "positive", "negative"] }),
      fxNature: new fields.StringField({ initial: "none", choices: ["none", "magical", "natural"] }),
      // SUSTENTAÇÃO: quem conjurou paga esta ação a cada turno para o
      // efeito continuar de pé no alvo. "none" = não precisa sustentar.
      fxSustain: new fields.StringField({
        initial: "none",
        choices: ["none", "standard", "movement", "simple", "reaction", "free"],
      }),
      // Resistência por rodada
      resist: new fields.BooleanField({ initial: false }),
      resistAttr: new fields.StringField({ blank: true, initial: "vigor" }),
      resistVsCast: new fields.BooleanField({ initial: true }),
      resistDc: new fields.StringField({ blank: true, initial: "0" }),
      // Quando true, a CD do teste de resistência é REFEITA a cada rodada:
      // o atacante rola o atributo do ataque de novo (rolagem resistida
      // fresca, ignorando alcance) para gerar a nova CD.
      resistReroll: new fields.BooleanField({ initial: false }),
      // Dano contínuo por rodada (0 = nenhum) — ex.: Corrosão
      tickAmount: new fields.StringField({ blank: true, initial: "0" }),
      tickType: new fields.StringField({ blank: true, initial: "" }),
      tickResource: new fields.StringField({ initial: "hp", choices: ["hp", "mp", "heroic"] }),
      // REGENERAÇÃO por rodada (0 = nenhuma): recupera o recurso no início
      // dos turnos do portador enquanto o efeito durar (contraparte do
      // dano contínuo acima).
      tickHealAmount: new fields.StringField({ blank: true, initial: "0" }),
      tickHealResource: new fields.StringField({ initial: "hp", choices: ["hp", "mp", "heroic"] }),
      // Efeito visual PERSISTENTE preso ao alvo enquanto o efeito durar
      // (caminho do Sequencer; some sozinho quando o efeito acaba).
      fxFile: new fields.StringField({ blank: true, initial: "" }),
      fxScale: new fields.StringField({ blank: true, initial: "1" }),
      // Animação puxada do item para ESTE efeito (cada efeito da ação pode
      // ter a sua). O portador do efeito é conjurador e alvo ao mesmo tempo.
      fxAaConfig: new fields.ObjectField({ required: false, nullable: true, initial: null }),
      fxAaName: new fields.StringField({ blank: true, initial: "" }),
      // Mantém a animação no alvo enquanto o efeito durar (ver fields.mjs).
      fxAaPersist: new fields.BooleanField({ initial: true }),
      // ENCANTAR: ao aplicar, pergunta qual ITEM do alvo encantar e grava o
      // efeito nele, valendo nas ações daquele item.
      fxEnchant: new fields.BooleanField({ initial: false }),
      // QUANTOS ITENS este efeito encanta de uma vez. 1 por padrão; acima
      // disso a caixa de escolha vira uma lista de marcar. Aceita fórmula.
      fxEnchantCount: new fields.StringField({ blank: true, initial: "1" }),
      // DURAÇÃO DO ENCANTAMENTO, quando não é a do efeito. Vazio = a mesma
      // do efeito (o comportamento de sempre). Separada porque o MESMO
      // efeito pode encantar e ser o que as ações aplicam: aí a duração do
      // efeito vale no alvo atingido, e esta vale no item.
      fxEnchantDurMode: new fields.StringField({ blank: true, initial: "" }),
      fxEnchantDurRounds: new fields.StringField({ blank: true, initial: "1" }),
      // USOS DO ENCANTAMENTO: cada uso de uma ação do item que ele afeta
      // gasta um, e no zero ele acaba. Vazio ou 0 = sem limite (só a
      // duração encerra). Aceita fórmula.
      fxEnchantUses: new fields.StringField({ blank: true, initial: "" }),
      // Quando o uso é gasto: a cada uso da ação, ou só quando ela acerta.
      fxEnchantSpendOn: new fields.StringField({ initial: "use", choices: ["use", "hit"] }),
      // DANO que o encantamento faz as ações do item causarem, além do
      // delas: "+1d6 de fogo" numa espada de corte. Parcelas com tipo
      // próprio (imunidade, RD e vulnerabilidade contam por parcela).
      fxEnchantDamage: extraDamageField(),
      // VAI PELO ENCANTAMENTO: em vez de ser aplicado ao alvo desta ação,
      // este efeito é entregue ao ENCANTAMENTO que esta mesma ação cria, e
      // passa a ser aplicado pelas AÇÕES do item encantado, a quem elas
      // acertarem. É um efeito comum, com os campos de sempre — muda só
      // quem o aplica, e quando.
      fxViaEnchant: new fields.BooleanField({ initial: false }),
      // SOBREVIDA VINCULADA (barreira): concede N de sobrevida ao aplicar.
      // O efeito e a sobrevida vivem e morrem juntos: sobrevida zerou →
      // o efeito termina; efeito terminou → a sobrevida some.
      grantTempHp: new fields.StringField({ blank: true, initial: "0" }),
    }),
    { initial: [] },
  );
}

/**
 * UMA entrada de ação. Um item pode ter VÁRIAS (array actionsField).
 * Cada ação tem sua própria rolagem, alvo, área/alcance, dano e condições.
 *
 *  targetMode:
 *    "none"   — sem alvo (só uma rolagem e/ou dano anunciado)
 *    "self"   — afeta o próprio personagem (sem defesa)
 *    "target" — afeta o(s) alvo(s) mirados (com defesa, se canRoll)
 *    "area"   — área centrada no personagem; inclui ele por padrão (includeSelf)
 *    "aura"   — aura centrada no personagem; NÃO o inclui por padrão
 *    "line"   — LINHA reta a partir do personagem: o alcance é o
 *               comprimento e "lineWidth" é a largura
 *    "cone"   — CONE a partir do personagem: o alcance é o comprimento e
 *               "coneAngle" é a abertura (45° por padrão)
 *    "lineCustom" — linha posicionada livremente no mapa: comprimento em
 *               "area", largura em "lineWidth" e rotação inicial em
 *               "lineRotation" (o alcance limita onde a origem pode ficar)
 *    Modos COMPOSTOS ("area:all|allies|enemies", "aura:...") vêm do seletor
 *    da UI e são divididos na leitura em targetMode + areaFilter (ver
 *    normalizeCompositeTargetModes) — o resto do sistema só vê os simples.
 *
 *  includeSelf: força incluir/excluir o próprio personagem em area/aura.
 *  range/area: alcance e raio em metros (informativo + usado no resumo).
 */
export function actionEntryField() {
  return new fields.SchemaField({
    label: new fields.StringField({ blank: true, initial: "Ação" }),
    // Nível em que a ação passa a existir (SÓ habilidades/complicações usam):
    //   "all" = sempre; "B" = a partir de Básico; "A" = a partir de
    //   Avançado; "E" = só no Épico/Especial. Ações de nível não atingido
    //   não aparecem na ficha nem podem ser executadas.
    level: new fields.StringField({
      required: false,
      initial: "all",
      choices: ["all", "B", "A", "E"],
    }),
    // MOSTRAR NA FICHA mesmo sendo alvo de uma cadeia.
    //
    // Uma ação que só existe para ser disparada por outra (a cura que vem
    // depois do golpe) não precisa de botão próprio na ficha — ela sai
    // sozinha quando a hora chega. Por isso, ser alvo de cadeia esconde o
    // botão, a menos que esta caixa esteja marcada.
    //
    // Só vale para ações encadeadas: uma ação que ninguém encadeia aparece
    // sempre, marcada ou não.
    showInSheet: new fields.BooleanField({ initial: false }),
    canRoll: new fields.BooleanField({ initial: true }),
    rollAttr: new fields.StringField({ blank: true, initial: "forca" }),
    rollBonus: new fields.StringField({ blank: true, initial: "0" }),
    rollDice: new fields.StringField({ blank: true, initial: "0" }),
    // Rolagem contra dificuldade FIXA (CD). Pode coexistir com a rolagem de
    // ataque: quando ambas ativas, a ação precisa superar a defesa do alvo E
    // a CD fixa. Quando só esta está ativa, basta superar a CD.
    vsDifficulty: new fields.BooleanField({ initial: false }),
    // Campos abaixo aceitam número OU fórmula com @variáveis do dono
    // (determinística, sem dados). Ver resolveEffectValue.
    fixedDifficulty: new fields.StringField({ blank: true, initial: "8" }),
    // Atributo do ALVO somado à dificuldade fixa (a CD efetiva = CD fixa +
    // atributo do alvo). "nenhum" = não soma nada. Inclui especiais
    // (conjuração, iniciativa, esquiva, bloqueio) e os primários.
    difficultyAttr: new fields.StringField({ blank: true, initial: "nenhum" }),
    targetMode: new fields.StringField({
      required: true,
      initial: "target",
      choices: [
        "none", "self", "target", "area", "aura", "line", "cone", "lineCustom",
        // Compostos vindos do seletor da UI (divididos pelo migrateData):
        "area:all", "area:allies", "area:enemies",
        "aura:all", "aura:allies", "aura:enemies",
        "line:all", "line:allies", "line:enemies",
        "cone:all", "cone:allies", "cone:enemies",
        "lineCustom:all", "lineCustom:allies", "lineCustom:enemies",
      ],
    }),
    includeSelf: new fields.BooleanField({ initial: false }),
    // Filtro de alvos para ÁREA/AURA: todos, só aliados ou só inimigos.
    // Os lados são ABSOLUTOS: "inimigos" = NPCs com a checkbox "Inimigo"
    // marcada; "aliados" = personagens e NPCs desmarcados. Não depende de
    // quem conjura nem da disposição dos tokens.
    areaFilter: new fields.StringField({
      required: false,
      initial: "all",
      choices: ["all", "allies", "enemies"],
    }),
    defenseAttr: new fields.StringField({ blank: true, initial: "esquiva" }),
    defenseAttr2: new fields.StringField({ blank: true, initial: "" }),
    damage: new fields.StringField({ blank: true, initial: "" }),
    damageType: new fields.StringField({ blank: true, initial: "" }),
    damageResource: new fields.StringField({
      required: false,
      initial: "hp",
      choices: ["hp", "mp", "heroic"],
    }),
    scalingDamage: new fields.BooleanField({ initial: false }),
    // --- CURA (recuperação de vida/recurso) ---
    // Fórmula de cura aplicada a cada afetado quando a ação "acerta" (em
    // self/aliados sem teste, aplica automaticamente). Recupera o recurso
    // escolhido, limitado ao máximo da ficha. Cura ignora RD e os
    // multiplicadores de condição de dano.
    heal: new fields.StringField({ blank: true, initial: "" }),
    healResource: new fields.StringField({
      required: false,
      initial: "hp",
      choices: ["hp", "mp", "heroic", "hpTemp"],
    }),
    // Cura ESCALONADA: como o dano escalonado, soma +1 por 2 pontos pelos
    // quais a rolagem superou o teste que se aplicou (defesa do alvo e/ou
    // CD efetiva — o mais alto entre eles).
    scalingHeal: new fields.BooleanField({ initial: false }),
    // Quando a cura vai para SOBREVIDA (healResource "hpTemp"): se true,
    // SOMA à sobrevida atual; se false (padrão), fica apenas o MAIOR valor
    // entre a atual e a concedida (sobrevida não acumula).
    tempStack: new fields.BooleanField({ initial: false }),
    // Não abrir a caixa de rolagem ao executar esta ação. Ligado por padrão:
    // nas ações a rolagem já vem planejada.
    skipRollDialog: new fields.BooleanField({ initial: true }),
    // Dano EXTRA: parcelas adicionais de dano, cada uma com sua fórmula e tipo
    // (podem repetir o tipo ou variar). Aplicadas junto do dano principal ao
    // acertar. Não recebem o escalonamento (esse é só do dano principal).
    extraDamage: extraDamageField(),
    // Efeito de MOVIMENTO: teleporta, empurra, puxa, desloca lateralmente,
    // reposiciona (telecinese) ou joga para FORA DA ÁREA o alvo ou o próprio
    // conjurador. Aciona sob as mesmas regras da ação (CD fixa / resistida /
    // ambas / automático).
    movement: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      kind: new fields.StringField({
        initial: "push",
        choices: ["teleport", "push", "pull", "lateral", "place", "outOfArea"],
      }),
      who: new fields.StringField({ initial: "targets", choices: ["self", "targets"] }),
      // Distância em metros. Em teleporte/telecinese, 0 = sem limite; em
      // "para fora da área", é a folga além da borda.
      distance: new fields.StringField({ blank: true, initial: "0" }),
      lateralSide: new fields.StringField({ initial: "right", choices: ["left", "right"] }),
      // Ignora paredes (sempre verdadeiro no teleporte).
      ignoreWalls: new fields.BooleanField({ initial: false }),
      // Encaixa o destino no centro da casa do grid.
      snap: new fields.BooleanField({ initial: true }),
    }),
    // ATIVAÇÕES PRÉVIAS: itens, efeitos ou ações do próprio personagem que
    // entram em jogo ANTES da rolagem desta ação. Serve para a ação que só
    // faz sentido com uma postura ligada, ou que encadeia outra ação.
    //
    // Cada entrada guarda uma referência codificada (ver parsePreActivation
    // em helpers/effects.mjs): "tipo|idDoItem|índice|nome". O nome entra na
    // referência para que ela continue valendo se o item for copiado para
    // outra ficha, onde os ids são outros.
    preActivations: new fields.ArrayField(
      new fields.SchemaField({
        ref: new fields.StringField({ blank: true, initial: "" }),
        enabled: new fields.BooleanField({ initial: true }),
      }),
      { initial: [] },
    ),
    // DRENO: parte do dano causado volta como recurso para quem conjurou.
    // Serve para "causar dano e recuperar mana", "drenar mana e recuperar
    // vida", "causar dano em vida e recuperar vida" — qualquer combinação,
    // já que o recurso ferido é o da ação (damageResource) e o recuperado é
    // escolhido aqui.
    drain: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      // O que o CONJURADOR recupera (pode ser o mesmo que a ação feriu).
      resource: new fields.StringField({
        initial: "mp",
        choices: ["hp", "mp", "heroic", "hpTemp"],
      }),
      // Qual parte do dano vira recurso:
      //   base     — só o dano base (a rolagem e os bônus fixos)
      //   scaling  — só o dano escalonado (o bônus por superar a defesa)
      //   both     — os dois
      from: new fields.StringField({
        initial: "both",
        choices: ["base", "scaling", "both"],
      }),
      // Quanto se recupera por ponto drenado. 1 = tudo; 0.5 = metade.
      // Aceita fórmula com @variáveis de quem conjura.
      ratio: new fields.StringField({ blank: true, initial: "1" }),
    }),
    // EFEITOS REMOVIDOS do alvo quando a ação acerta — a contraparte de
    // appliesEffects. É o que faz uma ação dissipar, purificar ou curar uma
    // condição, em vez de aplicar algo novo.
    removesEffects: new fields.ArrayField(
      new fields.SchemaField({
        // O QUE procurar na aba de efeitos do alvo:
        //   label     — pelo nome do efeito (texto digitado abaixo)
        //   condition — os que marcam a condição escolhida
        //   mine      — os que ESTE personagem aplicou
        //   all       — todos
        mode: new fields.StringField({
          required: false,
          initial: "label",
          choices: ["label", "condition", "mine", "all"],
        }),
        // FILTROS DE CLASSE: além do modo, a dissipação pode alcançar só
        // uma parte dos efeitos — "só negativos", "só mágicos", ou os dois
        // juntos ("negativos E mágicos"). "any" não filtra.
        polarity: new fields.StringField({ initial: "any", choices: ["any", "none", "positive", "negative"] }),
        nature: new fields.StringField({ initial: "any", choices: ["any", "none", "magical", "natural"] }),
        // PERGUNTAR: em vez de levar os primeiros que casarem, mostra os
        // efeitos encontrados nos alvos e deixa escolher quais tirar, até o
        // limite. É o jeito de usar uma dissipação com critério.
        ask: new fields.BooleanField({ initial: false }),
        // Nome a procurar (modo "label") ou id da condição (modo "condition").
        // No nome, a comparação ignora acentos e maiúsculas, e casa por
        // trecho: "veneno" alcança "Veneno da Aranha".
        value: new fields.StringField({ blank: true, initial: "" }),
        // Quantos remover entre os que casarem (vazio/0 = todos).
        // Aceita fórmula com @variáveis de quem conjura.
        count: new fields.StringField({ blank: true, initial: "" }),
        enabled: new fields.BooleanField({ initial: true }),
      }),
      { initial: [] },
    ),
    // AÇÕES EM CADEIA: outras ações do personagem que disparam DEPOIS desta
    // se resolver, conforme o desfecho dela. É a contraparte das ativações
    // prévias acima — aquelas ligam o que a ação precisa antes de rolar;
    // estas reagem ao que a ação conseguiu.
    //
    // Exemplo: um golpe que, ao causar dano, dispara a ação de se curar.
    chainActions: new fields.ArrayField(
      new fields.SchemaField({
        // Mesma referência codificada das ativações prévias, sempre do tipo
        // "action" (ver parsePreActivation em helpers/effects.mjs).
        ref: new fields.StringField({ blank: true, initial: "" }),
        // QUANDO dispara:
        //   always — sempre que a ação é usada
        //   hit    — acertou pelo menos um alvo
        //   miss   — não acertou nenhum
        //   crit   — a rolagem foi crítica
        //   damage — causou dano de fato (passou da RD)
        //   heal   — curou alguém de fato
        when: new fields.StringField({
          required: false,
          initial: "hit",
          choices: ["always", "hit", "miss", "crit", "damage", "heal"],
        }),
        // Em quem a ação encadeada age:
        //   own     — o que a própria ação definir (mira atual, "em si"...)
        //   same    — os mesmos alvos que esta ação atingiu
        //   hitOnly — só os que esta acertou
        //   pick    — VARIÁVEL: pergunta na hora. Antes de executar, o
        //             jogador mira outro alvo ou reposiciona a área, o que
        //             permite encadear duas magias em inimigos diferentes.
        targets: new fields.StringField({
          required: false,
          initial: "own",
          choices: ["same", "hitOnly", "own", "pick"],
        }),
        enabled: new fields.BooleanField({ initial: true }),
      }),
      { initial: [] },
    ),
    // APLICAR TODOS os efeitos abaixo, ou escolher na hora.
    // Ligado (o normal), a ação põe no alvo tudo o que listar. Desligado,
    // ela pergunta — numa caixa só, como a da conjuração — quais efeitos
    // entram desta vez, e a escolha vale para todos os alvos atingidos.
    applyAllEffects: new fields.BooleanField({ initial: true }),
    // Efeitos aplicados ao ALVO quando a ação acerta. Cada um é como um
    // efeito de habilidade (qualquer tipo, incluindo "condition") e vira um
    // "efeito ativo" na ficha do alvo, com duração e resistência por rodada.
    appliesEffects: appliesEffectsField(),
    // Largura da LINHA em metros (número ou fórmula)
    lineWidth: new fields.StringField({ blank: true, initial: "1.5" }),
    // Abertura do CONE em graus (padrão 45°)
    coneAngle: new fields.StringField({ blank: true, initial: "45" }),
    // Rotação inicial da linha personalizada, em graus
    lineRotation: new fields.StringField({ blank: true, initial: "0" }),
    // Esta ação pertence a uma ARMA: recebe o bônus (ou a penalidade) de dano
    // da categoria de tamanho de quem ataca ("Bônus das Armas" na tabela).
    isWeapon: new fields.BooleanField({ initial: false }),
    // Esta ação é CORPO A CORPO: o alcance mínimo passa a ser o alcance
    // corpo a corpo da categoria de tamanho (adjacente, 2m, 3m, 5m).
    isMelee: new fields.BooleanField({ initial: false }),
    // Esta ação é uma REAÇÃO DE DEFESA: quando o personagem vira alvo de um
    // ataque, o sistema pergunta a ele se quer usá-la no lugar da rolagem de
    // defesa comum. Custa obrigatoriamente uma reação.
    //   defenseRollAttr ..... com que atributo a defesa é rolada quando esta
    //                         reação é usada. Em branco, mantém esquiva ou
    //                         bloqueio, como seria sem ela.
    //   defenseRollTriggers . a MESMA rolagem também vale como a rolagem da
    //                         ação: é ela que passa (ou não) na CD e dispara
    //                         os efeitos da reação.
    isDefense: new fields.BooleanField({ initial: false }),
    // Esta ação é uma REAÇÃO ATIVÁVEL: também é oferecida quando o
    // personagem vira alvo, mas NÃO mexe na rolagem de defesa — ela só
    // acontece antes, a tempo de o que fizer já valer na defesa e no ataque.
    // Custa uma reação, como a de defesa.
    isReaction: new fields.BooleanField({ initial: false }),
    defenseRollAttr: new fields.StringField({ blank: true, initial: "" }),
    defenseRollTriggers: new fields.BooleanField({ initial: false }),
    // Contra o quê esta defesa serve. "magic" só é oferecida quando o que
    // vem é uma magia; "mundane", só quando não é.
    defenseVs: new fields.StringField({
      initial: "any", choices: ["any", "magic", "mundane"],
    }),
    // Esta ação é uma BARREIRA: a área dela fica entre o golpe e quem está
    // dentro. Um ataque contra quem está lá dentro precisa vencer, com a
    // MESMA rolagem, primeiro a rolagem da barreira e depois a defesa do
    // alvo (ver helpers/area-barrier.mjs). A rolagem da barreira é de quem a
    // ergueu: fixa por padrão, refeita a cada ataque se a emanação marcar
    // "refazer a rolagem de ataque a cada vez".
    isBarrier: new fields.BooleanField({ initial: false }),
    // QUEM a barreira protege. São caixas independentes e SOMAM-SE: marcar
    // aliados e inimigos dá no mesmo que marcar todos. Nenhuma marcada vale
    // como "todos", para uma barreira nunca ficar de pé sem proteger
    // ninguém. Isto é separado do filtro de alvos da área: o filtro diz quem
    // a AÇÃO atinge, estas caixas dizem quem a CASCA defende.
    barrierAll: new fields.BooleanField({ initial: true }),
    barrierAllies: new fields.BooleanField({ initial: false }),
    barrierEnemies: new fields.BooleanField({ initial: false }),
    // ANTI-MAGIA: a área desta ação desfaz o que for mágico dentro dela e
    // impede que magia aconteça ali enquanto durar (ver helpers/anti-magic.mjs).
    isAntiMagic: new fields.BooleanField({ initial: false }),
    // ALEATÓRIO: ninguém escolhe onde isto cai.
    //   área, aura, linha, cone — a forma é jogada num ponto sorteado
    //                             dentro do alcance;
    //   alvo único .............. o alvo é sorteado entre os que estão ao
    //                             alcance;
    //   alvo único numa área .... todos são pegos, mas só um, sorteado,
    //                             recebe o efeito.
    randomTarget: new fields.BooleanField({ initial: false }),
    // GATILHO POR ROLAGEM: esta ação dispara sozinha quando uma rolagem sai
    // acima ou abaixo de um número. Serve para o que acontece "quando a
    // conjuração falha": a palavra sai torta e o item reage.
    //   attr  — que rolagem observar ("" = qualquer uma)
    //   word  — só quando a magia tiver esta palavra arcana ("" = qualquer)
    //   magicOnly — só quando a rolagem vier de uma magia
    rollTrigger: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      attr: new fields.StringField({ blank: true, initial: "" }),
      op: new fields.StringField({
        initial: "lte", choices: ["lte", "lt", "gte", "gt", "eq"],
      }),
      value: new fields.StringField({ blank: true, initial: "12" }),
      word: new fields.StringField({ blank: true, initial: "" }),
      magicOnly: new fields.BooleanField({ initial: false }),
      // Dispara mesmo quando a rolagem é de OUTRO item? Desmarcado, só
      // quando a rolagem sai deste item mesmo.
      anyItem: new fields.BooleanField({ initial: false }),
      // QUANDO dispara. Desmarcado (o normal), depois de a ação se resolver
      // inteira. Marcado, logo depois da rolagem e ANTES de os alvos serem
      // decididos — é o que permite ao gatilho mudar o alvo da ação que o
      // acordou, virando aura, área, o que for.
      before: new fields.BooleanField({ initial: false }),
    }),
    // Alcance e raio da área em metros: número OU fórmula com @variáveis do
    // personagem (ex.: "@nivel", "3+floor(@nivel/2)"), resolvida ao usar.
    range: new fields.StringField({ blank: true, initial: "" }),
    area: new fields.StringField({ blank: true, initial: "" }),
    // Macro executada ao rodar a ação (arrastada para o editor). Pode ser
    // ligada/desligada sem remover. Guarda também o nome para exibição.
    macroUuid: new fields.StringField({ blank: true, initial: "" }),
    macroName: new fields.StringField({ blank: true, initial: "" }),
    macroEnabled: new fields.BooleanField({ initial: true }),
    // Animação PRÓPRIA da ação (Automated Animations) — legado (capturada do
    // item). Mantida por compatibilidade; o editor usa os campos anim* abaixo.
    aaConfig: new fields.ObjectField({ required: false, nullable: true, initial: null }),
    aaName: new fields.StringField({ blank: true, initial: "" }),
    aaEnabled: new fields.BooleanField({ initial: true }),
    // Animação por ação via Sequencer (independente entre ações do mesmo item).
    // animFile: caminho do efeito (base de dados do Sequencer, ex.
    //   "jb2a.fireball.explosion.orange", ou uma URL de arquivo).
    animFile: new fields.StringField({ blank: true, initial: "" }),
    // Onde tocar: "cast" (no conjurador), "target" (em cada alvo),
    // "ranged" (projétil do conjurador até cada alvo).
    animPlacement: new fields.StringField({
      initial: "target",
      choices: ["cast", "target", "ranged"],
    }),
    animScale: new fields.StringField({ blank: true, initial: "1" }),
    animEnabled: new fields.BooleanField({ initial: true }),
    // Prende o efeito ao token (acompanha o movimento). Ações que MOVEM
    // tokens já prendem automaticamente; isto força também nas demais.
    animAttach: new fields.BooleanField({ initial: false }),
    // VOLUME da animação, de 0 a 1. É multiplicado pelo volume geral da
    // ficha de quem usa a ação (ver helpers/integrations.mjs): o geral manda,
    // e em zero não sai som nenhum, seja qual for o valor daqui.
    animVolume: new fields.NumberField({ initial: 0.8, min: 0, max: 1 }),
    // Custo da ação ao ser executada (descontado do personagem). 0 = grátis.
    costMp: new fields.StringField({ blank: true, initial: "0" }),
    costHp: new fields.StringField({ blank: true, initial: "0" }),
    costHeroic: new fields.StringField({ blank: true, initial: "0" }),
    // ECONOMIA DE AÇÕES (opcional): que ação esta AÇÃO consome ao ser
    // executada. "none" = nenhuma; "free" = ação livre (infinitas).
    actionCost: new fields.StringField({
      initial: "none",
      choices: ["none", "standard", "movement", "simple", "reaction", "free"],
    }),
    // --- CUSTO ESCOLHIDO NA ATIVAÇÃO ---
    // Em vez de um custo fixo, a ação pergunta quanto recurso o personagem
    // quer gastar, e dano/área/alcance crescem com o gasto. É o molde da
    // magia que "você pode canalizar mais mana para ampliar".
    variableCost: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      // Qual recurso é gasto na escolha. "none" = NENHUM: a caixa pergunta o
      // valor (entre o mínimo e o máximo) e o @gasto amplia o que tiver de
      // ampliar, mas nada sai da ficha — o custo básico já pagou tudo.
      resource: new fields.StringField({
        initial: "mp",
        choices: ["mp", "hp", "hpTemp", "heroic", "none"],
      }),
      // Mínimo e máximo que a caixa aceita (fórmula com @variáveis).
      // Máximo vazio ou 0 = o que o personagem tiver (sem recurso: sem teto).
      min: new fields.StringField({ blank: true, initial: "1" }),
      max: new fields.StringField({ blank: true, initial: "" }),
      // Rótulo da caixa, para explicar o que o gasto faz.
      label: new fields.StringField({ blank: true, initial: "" }),
      // O que o gasto AMPLIA. Cada fórmula usa @gasto (o que foi escolhido)
      // e as @variáveis do personagem, e o resultado é SOMADO ao campo.
      //   dano    → a parcela principal de dano
      //   cura    → o que a ação cura
      //   área    → raio/comprimento da área
      //   alcance → alcance da ação
      //   bônus   → bônus na rolagem
      // Dano e cura aceitam dados ("@gastod6" com 3 gastos vira "3d6"); os
      // outros três têm de dar um número.
      damageBonus: new fields.StringField({ blank: true, initial: "" }),
      healBonus: new fields.StringField({ blank: true, initial: "" }),
      areaBonus: new fields.StringField({ blank: true, initial: "" }),
      rangeBonus: new fields.StringField({ blank: true, initial: "" }),
      rollBonus: new fields.StringField({ blank: true, initial: "" }),
    }),
    // --- TRANSFORMAÇÃO ---
    // A ação troca a ficha E o token do alvo pelos de outra criatura, pela
    // duração que ela disser. A lista é um cardápio, como na conjuração:
    // arrastam-se as fichas possíveis e quem executa escolhe na hora qual
    // delas o alvo vira.
    //
    // A ficha nova é uma CÓPIA (ninguém fere o original), e ela nasce com um
    // efeito "Transformado" dentro. Apagar esse efeito desfaz tudo: a ficha
    // e o token de antes voltam, e a cópia some.
    transforms: new fields.ArrayField(
      new fields.SchemaField({
        actorUuid: new fields.StringField({ blank: true, initial: "" }),
        actorName: new fields.StringField({ blank: true, initial: "" }),
        enabled: new fields.BooleanField({ initial: true }),
      }),
      { initial: [] },
    ),
    // Duração da transformação: modo e quantidade (0 rodadas, cena ou
    // permanente = até ser desfeita à mão, apagando o efeito na ficha nova).
    transformDurationMode: new fields.StringField({ initial: "rounds", choices: ["rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"] }),
    // ITENS CONCEDIDOS: habilidades, traços, equipamentos ou magias que esta
    // ação PÕE na ficha de quem ela atinge. Arrastados para a ação, como as
    // criaturas da conjuração e as formas da transformação.
    //
    // Cada um é permanente — fica na ficha — ou LIGADO AO EFEITO: entra com
    // o efeito e sai com ele, por qualquer caminho que o tire.
    grants: new fields.ArrayField(
      new fields.SchemaField({
        enabled: new fields.BooleanField({ initial: true }),
        itemUuid: new fields.StringField({ blank: true, initial: "" }),
        itemName: new fields.StringField({ blank: true, initial: "" }),
        itemType: new fields.StringField({ blank: true, initial: "" }),
        img: new fields.StringField({ blank: true, initial: "" }),
        // QUANTO O ITEM FICA. "effect" prende-o ao efeito que esta ação
        // aplica — ele sai quando o efeito sair, por qualquer caminho. Os
        // demais são as durações de sempre, e o item ganha um efeito só
        // dele para contá-la. "permanent" é para ficar.
        durationMode: new fields.StringField({
          initial: "effect",
          choices: ["effect", "rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"],
        }),
        durationRounds: new fields.StringField({ blank: true, initial: "0" }),
        // LEGADO: antes a escolha era só "fica" ou "sai com o efeito". Vira
        // o modo acima na migração; ver migrateGrantDuration.
        permanent: new fields.BooleanField({ initial: false }),
      }),
      { initial: [] },
    ),
    transformRounds: new fields.StringField({ blank: true, initial: "0" }),
    // Leva os PV atuais para a forma nova, em vez de entrar com a vida
    // cheia da criatura.
    transformKeepHp: new fields.BooleanField({ initial: false }),
    // --- CONJURAÇÃO DE ATORES ---
    // A ação invoca criaturas: arrastam-se as fichas (personagem, NPC ou
    // veículo) para a ação, e na execução escolhe-se no mapa, dentro do
    // alcance, onde cada token aparece.
    //
    // A lista é um CARDÁPIO: a ação conjura UMA das criaturas, não todas, e
    // quem escolhe é quem executa — a caixa aparece depois do clique no
    // botão da ação, não antes. Três lobos, nunca um lobo e um urso juntos.
    //
    // QUANTAS saem: o número GERAL abaixo vale para toda criatura que
    // marcar "seguir o geral"; as demais usam o número próprio. Assim uma
    // ação que invoca "três do que for" se escreve uma vez só, e a criatura
    // que foge à regra (um urso, nunca três) guarda o número dela.
    summonCount: new fields.StringField({ blank: true, initial: "1" }),
    // CONJURAR EQUIPAMENTOS — o mesmo arranjo da conjuração de criaturas,
    // para coisas em vez de gente. Cada entrada diz QUAL equipamento, QUANTOS
    // e ONDE ele aparece: na ficha de quem conjurou, na do alvo, ou no chão
    // (e aí vira um token no mapa, como um equipamento largado).
    itemSummonCount: new fields.StringField({ blank: true, initial: "1" }),
    // NA HORA DE USAR: sai tudo o que está na lista ("all", o de sempre) ou
    // uma caixa pergunta — apenas 1 ("one") ou vários ("many").
    itemSummonPick: new fields.StringField({ initial: "all", choices: ["all", "one", "many"] }),
    // Oferece também os equipamentos marcados como CONJURÁVEIS (a varinha no topo
    // da ficha do item), com o lugar e a duração abaixo e o número geral.
    itemSummonConjuraveis: new fields.BooleanField({ initial: false }),
    itemSummonWhere: new fields.StringField({ initial: "self", choices: ["self", "target", "ground"] }),
    itemSummonDurationMode: new fields.StringField({
      initial: "scene",
      choices: ["rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"],
    }),
    itemSummonRounds: new fields.StringField({ blank: true, initial: "0" }),
    itemSummons: new fields.ArrayField(
      new fields.SchemaField({
        itemUuid: new fields.StringField({ blank: true, initial: "" }),
        itemName: new fields.StringField({ blank: true, initial: "" }),
        count: new fields.StringField({ blank: true, initial: "1" }),
        useGlobalCount: new fields.BooleanField({ initial: true }),
        // Onde ele nasce.
        where: new fields.StringField({
          initial: "self",
          choices: ["self", "target", "ground"],
        }),
        // Quanto dura. Acabando, o que foi conjurado some — da ficha ou do
        // mapa, conforme onde tenha nascido.
        durationMode: new fields.StringField({
          initial: "scene",
          choices: ["rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"],
        }),
        rounds: new fields.StringField({ blank: true, initial: "0" }),
        enabled: new fields.BooleanField({ initial: true }),
      }),
      { initial: [] },
    ),
    summons: new fields.ArrayField(
      new fields.SchemaField({
        actorUuid: new fields.StringField({ blank: true, initial: "" }),
        actorName: new fields.StringField({ blank: true, initial: "" }),
        // Quantos tokens aparecem (fórmula com @variáveis e @gasto, quando a
        // ação tem custo escolhido na ativação). Ignorado quando a entrada
        // segue o número geral da ação.
        count: new fields.StringField({ blank: true, initial: "1" }),
        // Segue o número GERAL da ação em vez do próprio. As entradas que
        // já existiam continuam no número delas (initial false); as novas
        // nascem seguindo o geral, que é o caso comum.
        useGlobalCount: new fields.BooleanField({ initial: false }),
        // De que lado a criatura fica. "same" copia a atitude de quem
        // conjurou — é o que se quer num aliado invocado por um NPC.
        disposition: new fields.StringField({
          initial: "same",
          choices: ["same", "friendly", "neutral", "hostile", "secret"],
        }),
        // Quanto a criatura dura: o modo e a quantidade. 0 rodadas (ou o
        // modo permanente) = fica até ser dispensada.
        durationMode: new fields.StringField({ initial: "rounds", choices: ["rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"] }),
        rounds: new fields.StringField({ blank: true, initial: "0" }),
        // Entrega o controle do token a quem conjurou.
        giveControl: new fields.BooleanField({ initial: true }),
        // FICHA PRÓPRIA: cada criatura conjurada ganha uma ficha nova em
        // Atores (na pasta "Conjurados"), apagada quando ela é dispensada
        // ou morre. É o que evita dois lobos dividindo os mesmos PV no
        // combate. Desmarcado, o token é avulso e nenhuma ficha é criada.
        ownSheet: new fields.BooleanField({ initial: true }),
        // SUSTENTAÇÃO: ação cobrada por rodada para a criatura CONTINUAR em
        // campo. Sem a ação, a conjuração se desfaz: o token sai da cena e
        // o combatente sai da iniciativa. "none" = a criatura se mantém
        // sozinha (fica até a duração acabar ou ser removida à mão).
        sustain: new fields.StringField({
          initial: "none",
          choices: ["none", "standard", "movement", "simple", "reaction", "free"],
        }),
        // Aparece escondida (só o Mestre vê até ser revelada).
        hidden: new fields.BooleanField({ initial: false }),
        enabled: new fields.BooleanField({ initial: true }),
      }),
      { initial: [] },
    ),
    // --- Área/aura PERSISTENTE (emanação) ---
    // Quando a ação é de área ou aura, ela pode deixar a área no canvas por
    // uma duração. Enquanto ativa, todo token que INICIAR o turno dentro da
    // área refaz a rolagem/efeito da ação automaticamente (emanação contínua).
    persistArea: new fields.BooleanField({ initial: false }),
    // Duração da emanação: o modo diz se conta em rodadas, no relógio do
    // mundo (hora, dia, semana, mês, ano), até o fim da cena ou nunca.
    persistDurationMode: new fields.StringField({ initial: "rounds", choices: ["rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"] }),
    // A QUANTIDADE da duração (rodadas, dias…). 0 = até o fim da cena.
    persistRounds: new fields.StringField({ blank: true, initial: "1" }),
    // Se a área deve afetar também quem a criou ao iniciar o turno dentro dela.
    persistAffectsSelf: new fields.BooleanField({ initial: false }),
    // Se true, a rolagem de ataque é REFEITA a cada disparo; se false, usa o
    // total do ataque rolado na criação (congelado) como CD fixa.
    persistRerollAttack: new fields.BooleanField({ initial: false }),
    // Quando a emanação afeta um personagem: ao INICIAR o turno dentro
    // ("turn"), ao ENTRAR na área ("enter"), ou em ambos ("both").
    persistTrigger: new fields.StringField({
      initial: "both",
      choices: ["turn", "enter", "both"],
    }),
    // SUSTENTAÇÃO da emanação: a cada turno de quem a criou, esta ação é
    // cobrada para a área CONTINUAR de pé. Sem a ação, a área se desfaz.
    // "none" = a área se mantém sozinha (o normal). Só pesa com a economia
    // de ações ligada.
    persistSustain: new fields.StringField({
      initial: "none",
      choices: ["none", "standard", "movement", "simple", "reaction", "free"],
    }),
  });
}

/** Lista de ações de um item. */
export function actionsField() {
  return new fields.ArrayField(actionEntryField(), { initial: [] });
}

/**
 * MIGRAÇÃO: corrige nomes de alvo de efeito que mudaram (inglês/antigos →
 * português/atuais), para que os modificadores voltem a ser reconhecidos.
 */
const EFFECT_TARGET_RENAMES = {
  initiative: "iniciativa",
  max_hp: "hp",
  max_mp: "mp",
  max_heroic: "heroic",
  defense: "defense", // mantém (categoria geral)
};
export function migrateEffectTargets(source) {
  if (!source || typeof source !== "object") return source;
  const fix = (list) => {
    if (!Array.isArray(list)) return;
    for (const e of list) {
      if (e && e.target && EFFECT_TARGET_RENAMES[e.target]) {
        e.target = EFFECT_TARGET_RENAMES[e.target];
      }
    }
  };
  fix(source.effects);
  // efeitos dentro de appliedEffects (atores)
  if (Array.isArray(source.appliedEffects)) {
    for (const ae of source.appliedEffects) fix(ae?.effects);
  }
  return source;
}

/**
 * Wrapper de MIGRAÇÃO: converte os campos planos de ação antigos (canRoll,
 * rollAttr, hasTarget, damage, etc. no nível system) em uma única entrada
 * no novo array system.actions, quando este ainda não existir.
 * Deve ser chamado de static migrateData(source) de cada item.
 */
export function migrateFlatActionToArray(source) {
  if (!source || typeof source !== "object") return source;
  if (Array.isArray(source.actions) && source.actions.length) {
    return normalizeCompositeTargetModes(source);
  }
  const hasLegacy =
    "canRoll" in source || "rollAttr" in source || "hasTarget" in source ||
    "damage" in source;
  if (!hasLegacy) return source;

  const legacyTargetMode = source.hasTarget ? "target" : "none";
  source.actions = [{
    label: "Ação",
    canRoll: source.canRoll ?? true,
    rollAttr: source.rollAttr ?? "forca",
    rollBonus: source.rollBonus ?? 0,
    rollDice: source.rollDice ?? 0,
    targetMode: legacyTargetMode,
    includeSelf: false,
    defenseAttr: source.defenseAttr ?? "esquiva",
    defenseAttr2: source.defenseAttr2 ?? "",
    damage: source.damage ?? "",
    damageType: source.damageType ?? "",
    damageResource: source.damageResource ?? "hp",
    scalingDamage: source.scalingDamage ?? false,
    extraDamage: Array.isArray(source.extraDamage) ? source.extraDamage : [],
    range: 0,
    area: 0,
  }];
  return normalizeCompositeTargetModes(source);
}

/**
 * Divide modos de alvo COMPOSTOS ("area:enemies", "aura:allies", "area:all")
 * vindos do seletor da UI nos dois campos que o resto do sistema entende:
 * targetMode ("area"/"aura") + areaFilter ("all"/"allies"/"enemies").
 * Escolher a opção simples ("area:all") também RESETA o filtro para "all",
 * garantindo que o seletor sempre reflita o estado salvo.
 */
export function normalizeCompositeTargetModes(source) {
  if (!source || !Array.isArray(source.actions)) return source;
  for (const a of source.actions) {
    if (typeof a?.targetMode === "string" && a.targetMode.includes(":")) {
      const [m, f] = a.targetMode.split(":");
      a.targetMode = m;
      if (f === "all" || f === "allies" || f === "enemies") a.areaFilter = f;
    }
  }
  return source;
}
