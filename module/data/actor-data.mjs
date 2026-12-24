/**
 * DataModels dos Actors do sistema Ligeia.
 */
import { expandConditions } from "../helpers/conditions.mjs";
import { actorRollData } from "../helpers/dice.mjs";
import { DEATH_HP } from "../helpers/wounds.mjs";
import { aggregateEffectModifiers, resolveEffectValue } from "../helpers/effects.mjs";
import { effectField, escalationField, extraDamageField } from "./fields.mjs";
import { migrateEffectTargets } from "./fields.mjs";

const fields = foundry.data.fields;

/**
 * Definições que concedem PV e PM ao entrar na ficha. São duas, e concedem
 * do mesmo jeito: o que está em hpBonus/mpBonus entra no máximo enquanto a
 * definição estiver na ficha e sai junto com ela.
 */
export const RESOURCE_DEFINITIONS = ["vocacao", "carreira"];

/**
 * Soma os bônus concedidos pelas definições (itens) embutidas no ator:
 *  - Vocação e Carreira → hpBonus (PV) e mpBonus (PM)
 *  - Raça → moveBonus (deslocamento)
 * Vocação e carreira SOMAM entre si: quem tem as duas recebe os PV/PM das
 * duas. Um personagem só pode ter uma de cada (ver UNIQUE_DEFINITION_TYPES
 * em ligeia.mjs), mas NPCs não têm essa trava, então a conta percorre tudo
 * o que estiver na ficha em vez de parar na primeira.
 * Retorna { hp, mp, move }.
 */
export function definitionBonuses(actor) {
  const out = { hp: 0, mp: 0, move: 0 };
  if (!actor?.items) return out;
  for (const item of actor.items) {
    if (RESOURCE_DEFINITIONS.includes(item.type)) {
      out.hp += resolveEffectValue(item.system?.hpBonus, actor);
      out.mp += resolveEffectValue(item.system?.mpBonus, actor);
    } else if (item.type === "raca") {
      out.move += resolveEffectValue(item.system?.moveBonus, actor);
    }
  }
  return out;
}

/**
 * Campo para os efeitos aplicados diretamente em um ator (buffs/debuffs de
 * magias, encantamentos, etc.). Cada entrada tem:
 *  - label/icon: identificação
 *  - effects: lista de modificadores (mesma estrutura dos itens)
 *  - disabled: liga/desliga sem remover
 *  - duration: { rounds, remaining } em rodadas (0 = sem limite), mais
 *    { mode, until }: o modo diz onde a duração conta — rodadas no combate,
 *    até o fim da cena, um tempo do relógio do mundo (hora, dia, semana,
 *    mês, ano) ou permanente — e `until` é o instante em que o relógio do
 *    mundo a encerra, nos modos de tempo.
 *  - endRoll: { enabled, attr, dc } — rolagem por rodada para encerrar
 *  - source: nome de quem aplicou
 */
function appliedEffectsField() {
  return new fields.ArrayField(
    new fields.SchemaField({
      label: new fields.StringField({ blank: true, initial: "Efeito" }),
      icon: new fields.StringField({ blank: true, initial: "icons/svg/aura.svg" }),
      effects: effectField(),
      // DEGRAUS que ainda podem entrar, e quantas falhas o alvo já teve.
      // Os efeitos que já entraram não ficam aqui: eles foram para `effects`
      // acima, com o carimbo `fromEscalation`, e por isso valem como
      // qualquer outro e vão embora junto com este efeito.
      escalation: escalationField(),
      failures: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
      // Se este efeito ativa uma condição, guarda o id dela (para removê-la
      // quando o efeito terminar/for resistido).
      conditionId: new fields.StringField({ blank: true, initial: "" }),
      // CLASSIFICAÇÃO (ver helpers/effects.mjs): dois eixos de polos
      // opostos. É o que a dissipação lê para saber o que pode anular.
      polarity: new fields.StringField({ initial: "none", choices: ["none", "positive", "negative"] }),
      nature: new fields.StringField({ initial: "none", choices: ["none", "magical", "natural"] }),
      disabled: new fields.BooleanField({ initial: false }),
      duration: new fields.SchemaField({
        // Número OU fórmula com @variáveis do portador (ex.: "@nivel").
        rounds: new fields.StringField({ blank: true, initial: "" }),
        remaining: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        // COMO a duração conta: rodadas, cena, tempo do mundo (hora, dia,
        // semana, mês, ano) ou permanente. Ver helpers/effects.mjs.
        // O padrão é "rounds" por causa das fichas antigas: elas guardam só
        // o número, e é como rodadas que ele sempre foi lido.
        mode: new fields.StringField({ initial: "rounds", choices: ["rounds", "turns", "scene", "hour", "day", "week", "month", "year", "permanent"] }),
        // Para as durações de TEMPO: o instante do relógio do mundo
        // (game.time.worldTime, em segundos) em que o efeito acaba.
        until: new fields.NumberField({ required: false, nullable: true, initial: null }),
      }),
      endRoll: new fields.SchemaField({
        enabled: new fields.BooleanField({ initial: false }),
        attr: new fields.StringField({ blank: true, initial: "mente" }),
        dc: new fields.StringField({ blank: true, initial: "" }),
        // Quando true, a CD veio da rolagem de conjuração de quem aplicou.
        vsCast: new fields.BooleanField({ initial: false }),
        // Quando true, a CD é REFEITA a cada rodada: o atacante rola o atributo
        // abaixo de novo (rolagem resistida fresca), ignorando alcance. Guarda
        // quem é o atacante e qual atributo ele usa para o efeito.
        reroll: new fields.BooleanField({ initial: false }),
        // Quem aplicou o efeito. Guardado SEMPRE, não só quando o atacante
        // refaz a rolagem (para isso existe `reroll` acima): é por ele que a
        // rolagem para se livrar do efeito sabe de que CRIATURA ele veio, e
        // aplica o bônus contra aquele tipo.
        attackerUuid: new fields.StringField({ blank: true, initial: "" }),
        attackerAttr: new fields.StringField({ blank: true, initial: "" }),
        // A ação que aplicou o efeito era corpo a corpo? Define quais
        // categorias de ataque (attackMelee/attackRanged) entram na CD refeita.
        attackerMelee: new fields.BooleanField({ initial: false }),
      }),
      // Dano contínuo por rodada aplicado ao portador (vazio/0 = nenhum).
      // Texto para aceitar fórmula com @variáveis do PORTADOR, como os demais
      // campos de valor do sistema. Um efeito vindo de uma ação grava aqui um
      // número já resolvido com os dados de quem conjurou.
      tickDamage: new fields.SchemaField({
        amount: new fields.StringField({ blank: true, initial: "" }),
        type: new fields.StringField({ blank: true, initial: "" }),
        resource: new fields.StringField({ initial: "hp", choices: ["hp", "mp", "heroic"] }),
      }),
      // Regeneração contínua por rodada (contraparte do dano contínuo).
      tickHeal: new fields.SchemaField({
        amount: new fields.StringField({ blank: true, initial: "" }),
        resource: new fields.StringField({ initial: "hp", choices: ["hp", "mp", "heroic"] }),
      }),
      // Sobrevida VINCULADA concedida por este efeito (0 = nenhuma).
      // Vidas ligadas: sobrevida zerou → o efeito termina; efeito terminou →
      // a sobrevida concedida some (ver helpers/barrier.mjs).
      tempHp: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
      // Id único para rastrear remoções (barreiras) entre atualizações.
      fxId: new fields.StringField({ blank: true, initial: "" }),
      // HORA EM QUE O EFEITO CHEGOU (ms), para a pilha de visão e luz: entre
      // dois efeitos que mexem na mesma coisa manda o mais recente, e ao sair
      // volta a valer o anterior (ver helpers/vision.mjs).
      appliedAt: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
      // LUZES DE CENA que este efeito segura. Enquanto ele estiver na ficha,
      // elas ficam acesas no mapa; quando ele sai — por tempo, por
      // dissipação ou pela mão de alguém —, elas se apagam junto.
      areaLights: new fields.SchemaField({
        sceneId: new fields.StringField({ blank: true, initial: "" }),
        ids: new fields.ArrayField(new fields.StringField(), { initial: [] }),
        // Nasceu de uma magia? É o que a anti-magia procura para saber se
        // pode desfazer esta luz.
        magica: new fields.BooleanField({ initial: false }),
      }),
      // ENCANTAR: quando marcado, este efeito não vale para o personagem —
      // ele é gravado num ITEM escolhido e passa a valer nas ações dele.
      enchant: new fields.BooleanField({ initial: false }),
      // Id do item encantado por este efeito (para desfazer ao removê-lo).
      enchantItemId: new fields.StringField({ blank: true, initial: "" }),
      // Usos do encantamento que este efeito cria (vazio = sem limite) e
      // quando cada uso é gasto — os mesmos da ação (ver fields.mjs).
      enchantUses: new fields.StringField({ blank: true, initial: "" }),
      enchantSpendOn: new fields.StringField({ initial: "use", choices: ["use", "hit"] }),
      // Dano extra que o encantamento faz as ações do item causarem.
      enchantDamage: extraDamageField(),
      // Efeito visual PERSISTENTE preso ao token enquanto o efeito durar
      // (caminho do Sequencer; some sozinho quando o efeito sai).
      fxFile: new fields.StringField({ blank: true, initial: "" }),
      fxScale: new fields.StringField({ blank: true, initial: "1" }),
      // Animação puxada de um item (Automated Animations): instantâneo da
      // config, tocada pelo Sequencer enquanto o efeito durar.
      fxAaConfig: new fields.ObjectField({ required: false, nullable: true, initial: null }),
      fxAaName: new fields.StringField({ blank: true, initial: "" }),
      // Mantém a animação no token enquanto o efeito durar.
      fxAaPersist: new fields.BooleanField({ initial: true }),
      source: new fields.StringField({ blank: true, initial: "" }),
      // TRANSFORMAÇÃO: o efeito que segura a forma nova. Enquanto ele
      // estiver na ficha, o personagem é a criatura; apagá-lo devolve a
      // ficha e o token de antes (ver helpers/transform.mjs).
      // ITENS CONCEDIDOS por este efeito. Enquanto ele estiver na ficha,
      // eles estão também; quando sai, eles saem (ver helpers/grant.mjs).
      granted: new fields.SchemaField({
        itemIds: new fields.ArrayField(new fields.StringField({ blank: true }), { initial: [] }),
        labels: new fields.ArrayField(new fields.StringField({ blank: true }), { initial: [] }),
      }),
      transform: new fields.SchemaField({
        enabled: new fields.BooleanField({ initial: false }),
        // A ficha de origem, para onde se volta.
        originalActorUuid: new fields.StringField({ blank: true, initial: "" }),
        originalActorName: new fields.StringField({ blank: true, initial: "" }),
        // O token: cena, id e como ele era antes (nome, arte, tamanho…).
        sceneId: new fields.StringField({ blank: true, initial: "" }),
        tokenId: new fields.StringField({ blank: true, initial: "" }),
        originalToken: new fields.ObjectField({ required: false, nullable: true, initial: null }),
      }),
      // SUSTENTAÇÃO — o VÍNCULO.
      //
      // Tudo o que precisa de ação para continuar de pé (um item ligado, uma
      // área, uma aura, uma criatura conjurada, um efeito posto em outra
      // ficha) deixa aqui um efeito-vínculo na ficha de quem sustenta. É ele
      // que paga a ação a cada turno — e desligá-lo desfaz a coisa.
      //
      // Assim não há aba nova: o que o personagem está segurando aparece na
      // lista de Efeitos & Condições, e larga-se soltando o efeito.
      // Ver helpers/sustain.mjs. Só pesa com a economia de ações ligada.
      sustain: new fields.SchemaField({
        enabled: new fields.BooleanField({ initial: false }),
        action: new fields.StringField({
          initial: "simple",
          choices: ["none", "standard", "movement", "simple", "reaction", "free"],
        }),
        // Ficha de quem sustenta (normalmente a que carrega este vínculo).
        byUuid: new fields.StringField({ blank: true, initial: "" }),
        // O QUE este vínculo segura, e o que é preciso para desfazê-lo.
        //   item     → o item volta a ficar desligado
        //   template → a área/aura sai do mapa
        //   summon   → os tokens somem da cena e da iniciativa
        //   effect   → o efeito sai da ficha de quem o recebeu
        //   none     → não segura nada além de si (efeito sustentado comum)
        kind: new fields.StringField({
          initial: "none",
          choices: ["none", "item", "template", "summon", "effect"],
        }),
        itemId: new fields.StringField({ blank: true, initial: "" }),
        sceneId: new fields.StringField({ blank: true, initial: "" }),
        templateId: new fields.StringField({ blank: true, initial: "" }),
        tokenIds: new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] }),
        // kind=summon: as fichas criadas para as criaturas (apagadas junto).
        actorIds: new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] }),
        // kind=effect: TODOS os alvos que receberam este efeito. Um conjuro
        // que marca três inimigos é UMA sustentação com três alvos — soltar
        // o vínculo limpa os três de uma vez.
        targets: new fields.ArrayField(
          new fields.SchemaField({
            uuid: new fields.StringField({ blank: true, initial: "" }),
            fxId: new fields.StringField({ blank: true, initial: "" }),
          }),
          { initial: [] },
        ),
        // Alvo único — como as fichas antigas guardavam. Continua lido no
        // desfazer, para um vínculo gravado antes não ficar órfão.
        targetUuid: new fields.StringField({ blank: true, initial: "" }),
        targetFxId: new fields.StringField({ blank: true, initial: "" }),
      }),
    }),
    { initial: [] },
  );
}

/* Atributo primário: valor + dados de melhoria */
function attrField(initial = 2) {
  return new fields.SchemaField({
    value: new fields.NumberField({ required: true, initial, integer: true, min: 0 }),
    dice: new fields.NumberField({ required: true, initial: 0, integer: true, min: 0 }),
  });
}

/* Recurso com atual/máximo + bônus do GM */
function resourceField() {
  return new fields.SchemaField({
    value: new fields.NumberField({ required: true, initial: 0, integer: true }),
    max: new fields.NumberField({ required: true, initial: 0, integer: true }),
    bonus: new fields.NumberField({ required: true, initial: 0, integer: true }),
  });
}

/**
 * MIGRAÇÃO dos valores de dano contínuo e regeneração.
 *
 * Os campos eram numéricos e passaram a ser texto, para aceitar fórmula com
 * @variáveis. Um número guardado vira o texto equivalente, e o zero — que
 * antes queria dizer "nenhum" — vira vazio, que é como o nada se escreve
 * agora. Nada muda de comportamento: zero e vazio não causam dano.
 */
function migrateTickAmounts(source) {
  if (!source || !Array.isArray(source.appliedEffects)) return source;
  for (const ae of source.appliedEffects) {
    for (const campo of ["tickDamage", "tickHeal"]) {
      const bloco = ae?.[campo];
      if (!bloco || typeof bloco !== "object") continue;
      if (typeof bloco.amount === "number") bloco.amount = bloco.amount > 0 ? String(bloco.amount) : "";
    }
  }
  return source;
}

/* ================================================================== */
/*  PERSONAGEM                                                         */
/* ================================================================== */
export class PersonagemData extends foundry.abstract.TypeDataModel {
  static migrateData(source) {
    return migrateTickAmounts(migrateEffectTargets(super.migrateData(source)));
  }

  static defineSchema() {
    return {
      // Identidade
      details: new fields.SchemaField({
        concept: new fields.StringField({ blank: true, initial: "" }),
        race: new fields.StringField({ blank: true, initial: "" }),
        // TIPO DE CRIATURA: humanoide por padrão, em personagem e em NPC.
        // É por ele que um efeito mirado em "criatura:morto_vivo" sabe se
        // vale contra esta ficha. Fichas antigas, sem o campo, entram como
        // humanoides pelo valor inicial.
        creatureType: new fields.StringField({ blank: true, initial: "humanoide" }),
        heritage: new fields.StringField({ blank: true, initial: "" }),
        vocation: new fields.StringField({ blank: true, initial: "" }),
        careers: new fields.StringField({ blank: true, initial: "" }),
        nation: new fields.StringField({ blank: true, initial: "" }),
        organizations: new fields.StringField({ blank: true, initial: "" }),
        level: new fields.NumberField({ initial: 1, integer: true, min: 1, max: 6 }),
        xp: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        corruption: new fields.NumberField({ initial: 0, integer: true }),
        personality: new fields.HTMLField({ blank: true, initial: "" }),
        notes: new fields.HTMLField({ blank: true, initial: "" }),
      }),

      // ECONOMIA DE AÇÕES (opcional, ligada nas opções do sistema).
      //
      // Guarda quantas ações de cada tipo já foram GASTAS nesta rodada — e
      // não quantas restam. A diferença importa: o teto vem dos efeitos
      // ativos, e um efeito que conceda uma ação extra NO MEIO DO TURNO
      // (Saeculorum, por exemplo) precisa valer na hora. Guardando o gasto,
      // o disponível é sempre teto − gasto, então a ação concedida aparece
      // imediatamente; guardando o resto, ela só chegaria na rodada
      // seguinte. Ver helpers/actions.mjs.
      actions: new fields.SchemaField({
        standard: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        movement: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        simple: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        reaction: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        // Quantos METROS o personagem já andou neste turno. É o que diz se
        // o próximo passo ainda está no verde ou já entrou no amarelo —
        // dois trechos curtos somam, não se cobram como dois começos.
        moved: new fields.NumberField({ initial: 0, min: 0 }),
      }),
      // BOLSA: as moedas do personagem. Platina, ouro, prata e cobre, cada
      // uma valendo dez da seguinte. A conta de verdade acontece em cobre
      // (ver helpers/coins.mjs), e é de onde sai o troco.
      coins: new fields.SchemaField({
        platina: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        ouro: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        prata: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        cobre: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
      }),
      // Condições ativas (lista de ids; ver CONFIG.LIGEIA.conditions)
      conditions: new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] }),

      // Efeitos aplicados diretamente na ficha (buffs/debuffs de magias,
      // encantamentos, etc.), com duração opcional e rolagem para encerrar.
      appliedEffects: appliedEffectsField(),

      // Atributos primários
      attributes: new fields.SchemaField({
        forca: attrField(2),
        agilidade: attrField(2),
        vigor: attrField(2),
        mente: attrField(2),
        percepcao: attrField(2),
      }),

      // Recursos
      resources: new fields.SchemaField({
        hp: new fields.SchemaField({
          value: new fields.NumberField({ initial: 0, integer: true }),
          max: new fields.NumberField({ initial: 0, integer: true }),
          bonus: new fields.NumberField({ initial: 0, integer: true }),
          temp: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        }),
        mp: resourceField(),
        heroic: new fields.SchemaField({
          value: new fields.NumberField({ initial: 0, integer: true }),
          max: new fields.NumberField({ initial: 0, integer: true }),
          bonus: new fields.NumberField({ initial: 0, integer: true }),
        }),
      }),

      // Bônus manuais do GM aplicados a secundários
      secondaryBonus: new fields.SchemaField({
        deslocamento: new fields.NumberField({ initial: 0, integer: true }),
        moveBonusRace: new fields.NumberField({ initial: 0, integer: true }),
      }),

      // Magia
      magic: new fields.SchemaField({
        knownWords: new fields.ArrayField(new fields.StringField({ blank: true })),
        minorSpells: new fields.HTMLField({ blank: true, initial: "" }),
      }),


      // Barras de recurso desenhadas abaixo do token. Cada caixinha liga ou
      // desliga uma barra; "players" (só NPCs/veículos) libera as barras
      // daquele ator para os jogadores — sem ela, só o Narrador as vê.
      tokenBars: new fields.SchemaField({
        hp: new fields.BooleanField({ initial: true }),
        mp: new fields.BooleanField({ initial: true }),
        heroic: new fields.BooleanField({ initial: true }),
        players: new fields.BooleanField({ initial: false }),
      }),

      // Arte do token por faixa de ferimento (aba "Tokens e Teatro").
      // Faixa vazia cai para a faixa ACIMA, até o padrão; o padrão vazio usa
      // a imagem do token padrão do ator. Ver helpers/token-art.mjs.
      tokenArt: new fields.SchemaField({
        default: new fields.StringField({ blank: true, initial: "" }),
        p75: new fields.StringField({ blank: true, initial: "" }),
        p50: new fields.StringField({ blank: true, initial: "" }),
        p25: new fields.StringField({ blank: true, initial: "" }),
        down: new fields.StringField({ blank: true, initial: "" }),
        dead: new fields.StringField({ blank: true, initial: "" }),
      }),

      // Retrato do módulo Theatre Inserts por faixa de ferimento. Mesmas
      // faixas e mesma cascata da arte do token; só vale com o módulo ativo.
      theatreArt: new fields.SchemaField({
        default: new fields.StringField({ blank: true, initial: "" }),
        p75: new fields.StringField({ blank: true, initial: "" }),
        p50: new fields.StringField({ blank: true, initial: "" }),
        p25: new fields.StringField({ blank: true, initial: "" }),
        down: new fields.StringField({ blank: true, initial: "" }),
        dead: new fields.StringField({ blank: true, initial: "" }),
      }),

      // Rolagem oculta por ficha
      rollHidden: new fields.BooleanField({ initial: false }),
      // VOLUME GERAL das animações desta ficha, de 0 a 1. Multiplica o
      // volume de cada ação e o das animações do item (Automated
      // Animations): em zero, nada toca (ver helpers/integrations.mjs).
      animVolume: new fields.NumberField({ initial: 1, min: 0, max: 1 }),
      // Não abrir a caixa de configuração antes das rolagens deste ator.
      skipRollDialog: new fields.BooleanField({ initial: false }),
    };
  }

  /**
   * Calcula valores derivados (secundários e máximos de recursos).
   * Chamado automaticamente pelo Foundry após preparar os dados base.
   */
  prepareDerivedData() {
    const a = this.attributes;
    const lvl = this.details.level || 1;

    // ---- Modificadores de efeitos ativos (itens + buffs na ficha) ----
    // Aplica bônus/dados aos ATRIBUTOS PRIMÁRIOS primeiro, para que os
    // secundários derivados (bloqueio=força, esquiva=agilidade, etc.) já
    // reflitam os efeitos. Guarda também os modificadores de categorias de
    // rolagem (all/attack/defense) em this.rollMods, para uso nas rolagens.
    const mods = aggregateEffectModifiers(this.parent);
    this.rollMods = mods.roll;
    // Bônus de conjuração restritos a palavras arcanas (palavra → modificadores).
    this.wordMods = mods.word;
    // Bônus restritos a tipagens de arma (tipagem → modificadores).
    this.weaponMods = mods.weapon;
    // Bônus (ou penalidades) contra tipos de criatura (tipo → modificadores).
    this.creatureMods = mods.creature;
    // Bônus por ADJACÊNCIA (alvo de rolagem → lista de efeitos). A conta só
    // fecha na hora de rolar, quando se sabe quem está em volta.
    this.adjacencyMods = mods.adjacency;
    // Bônus para resistir a efeitos de uma condição (condição → modificadores).
    this.resistMods = mods.resist;
    // Bônus nas ações de um item específico (nome normalizado → modificadores).
    this.itemMods = mods.perItem;
    // Imunidades declaradas (dano, condição, nome de efeito, item).
    this.immunities = {
      damage: [...mods.immune.damage],
      condition: [...mods.immune.condition],
      label: [...mods.immune.label],
      item: [...mods.immune.item],
    };
    // Alvos de rolagem em que o crítico sai automaticamente.
    this.autoCrit = [...mods.autocrit];
    // Ações por rodada que os efeitos dão (ou tiram), e a licença de correr.
    this.actionMods = { ...mods.actions };
    // Reroll por atributo (primários + secundários) para as rolagens.
    this.attrReroll = {};
    this.attrCrit = {};
    for (const k of [...Object.keys(mods.attr)]) {
      this.attrReroll[k] = { reroll1: mods.attr[k].reroll1 || 0, reroll6: mods.attr[k].reroll6 || 0 };
      this.attrCrit[k] = { critBonus: mods.attr[k].critBonus || 0, failBonus: mods.attr[k].failBonus || 0 };
    }
    this.effectMods = mods; // exposto para depuração/uso externo
    // ATENÇÃO: value e dice são a BASE editada na ficha (vão para o banco).
    // NUNCA sobrescrever aqui — a ficha renderiza esses campos nos <input>,
    // então gravar o valor buffado tornaria o efeito PERMANENTE e cumulativo.
    // Os efeitos entram apenas em campos DERIVADOS:
    //   total     = base + bônus de ATRIBUTO (ou "set")
    //   totalDice = dados base + dados de melhoria dos efeitos
    //   rollBonus = bônus que vale SÓ na rolagem (não altera o atributo)
    //   rollDice  = dados de melhoria que valem SÓ na rolagem
    for (const k of ["forca", "agilidade", "vigor", "mente", "percepcao"]) {
      if (!a[k]) continue;
      const m = mods.attr[k] || {};
      const base = a[k].value || 0;
      a[k].total = (m.set !== null && m.set !== undefined) ? m.set : base + (m.attrBonus || 0);
      a[k].totalDice = (a[k].dice || 0) + (m.dice || 0);
      a[k].rollBonus = m.bonus || 0;
      a[k].rollDice = m.rollDice || 0;
    }

    // Bônus concedidos pelas definições embutidas (vocação e carreira:
    // PV/PM; raça: deslocamento)
    const defBonus = definitionBonuses(this.parent);

    // ---- CATEGORIA DE TAMANHO ----
    // Base: a raça do personagem (ou o padrão). Depois os efeitos: uma
    // categoria fixada tem prioridade e, sobre ela, somam-se os aumentos e
    // reduções de categoria.
    const sizes = CONFIG.LIGEIA?.sizes || {};
    const ordered = Object.entries(sizes).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0));
    const raceItem = this.parent?.items?.find?.((i) => i.type === "raca");
    let sizeKey = raceItem?.system?.size || CONFIG.LIGEIA?.defaultSize || "medio";
    if (!sizes[sizeKey]) sizeKey = CONFIG.LIGEIA?.defaultSize || "medio";
    const baseSizeKey = sizeKey;
    if (mods.size?.set && sizes[mods.size.set]) sizeKey = mods.size.set;
    if (mods.size?.shift) {
      const idx = ordered.findIndex(([k]) => k === sizeKey);
      const alvo = Math.min(ordered.length - 1, Math.max(0, idx + mods.size.shift));
      sizeKey = ordered[alvo]?.[0] || sizeKey;
    }
    const sizeDef = sizes[sizeKey] || { label: sizeKey, move: 0, hp: 0, weapon: 0, reach: 0 };
    this.size = {
      key: sizeKey,
      label: sizeDef.label || sizeKey,
      move: sizeDef.move || 0,
      hpMod: sizeDef.hp || 0,
      weaponBonus: sizeDef.weapon || 0,
      reach: sizeDef.reach || 0,
      token: Math.max(1, Number(sizeDef.token) || 1),
      base: baseSizeKey,
      changed: sizeKey !== baseSizeKey,
    };

    // ---- Atributos secundários ----
    this.secondary = {
      bloqueio: a.forca.total,
      esquiva: a.agilidade.total,
      conjuracao: a.mente.total,
      // Iniciativa = maior entre Agilidade e Percepção (herda dados de ambos)
      iniciativa: Math.max(a.agilidade.total, a.percepcao.total),
      iniciativaDice: Math.max(a.agilidade.totalDice, a.percepcao.totalDice),
      // Deslocamento = Agilidade + deslocamento da categoria de tamanho
      // (coluna bípede) + ajuste da raça + ajuste do GM
      deslocamento:
        a.agilidade.total +
        this.size.move +
        defBonus.move +
        (this.secondaryBonus.moveBonusRace || 0) +
        (this.secondaryBonus.deslocamento || 0),
    };

    // Aplica os bônus de ATRIBUTO dos efeitos aos SECUNDÁRIOS (esquiva,
    // bloqueio, conjuração, iniciativa) por cima do valor derivado. O bônus
    // de ROLAGEM fica separado em secondaryRollBonus (usado só ao rolar).
    for (const k of ["bloqueio", "esquiva", "conjuracao", "iniciativa"]) {
      const m = mods.attr[k] || {};
      this.secondary[k] += m.attrBonus || 0;
      if (m.set !== null && m.set !== undefined) this.secondary[k] = m.set;
    }
    this.secondaryRollDice = {
      bloqueio: mods.attr.bloqueio?.rollDice || 0,
      esquiva: mods.attr.esquiva?.rollDice || 0,
      conjuracao: mods.attr.conjuracao?.rollDice || 0,
      iniciativa: mods.attr.iniciativa?.rollDice || 0,
      deslocamento: mods.attr.deslocamento?.rollDice || 0,
    };
    this.secondaryRollBonus = {
      bloqueio: mods.attr.bloqueio?.bonus || 0,
      esquiva: mods.attr.esquiva?.bonus || 0,
      conjuracao: mods.attr.conjuracao?.bonus || 0,
      iniciativa: mods.attr.iniciativa?.bonus || 0,
      deslocamento: mods.attr.deslocamento?.bonus || 0,
    };
    this.secondary.iniciativaDice += mods.attr.iniciativa?.dice || 0;
    // Dados extras de bloqueio/esquiva/conjuração (herdam do primário, mas o
    // efeito pode adicionar) — guardados para o resolveAttr usar.
    this.secondary.bloqueioDice = (a.forca.totalDice || 0) + (mods.attr.bloqueio?.dice || 0);
    this.secondary.esquivaDice = (a.agilidade.totalDice || 0) + (mods.attr.esquiva?.dice || 0);
    this.secondary.conjuracaoDice = (a.mente.totalDice || 0) + (mods.attr.conjuracao?.dice || 0);
    // Deslocamento via efeito "stat"
    this.secondary.deslocamento += mods.stat.deslocamento || 0;

    // Lento (ou condições que implicam Lento, como Caído/Exausto): metade do
    // deslocamento, arredondado para baixo.
    const condSet = expandConditions(this.conditions || []);
    if (condSet.has("lento")) {
      this.secondary.deslocamento = Math.floor(this.secondary.deslocamento / 2);
      this.secondary.slowed = true;
    }

    // ---- Máximos de recursos ----
    // PV = Vigor + DADOS DE MELHORIA de Vigor + bônus da vocação e da
    //      carreira + tamanho + bônus manual + nível (+ efeito stat hp).
    // totalDice = dados da ficha + dados de melhoria vindos de efeitos. Os
    // "dados na rolagem" (rollDice) ficam de fora de propósito: eles valem
    // só ao rolar e não alteram o atributo.
    const hpMax = a.vigor.total + (a.vigor.totalDice || 0) + defBonus.hp + this.size.hpMod + (this.resources.hp.bonus || 0) + lvl + (mods.stat.hp || 0);
    // PM = Mente + DADOS DE MELHORIA de Mente + bônus da vocação e da
    //      carreira + bônus manual + nível (+ efeito stat mp). Ver a nota
    //      dos PV acima.
    const mpMax = a.mente.total + (a.mente.totalDice || 0) + defBonus.mp + (this.resources.mp.bonus || 0) + lvl + (mods.stat.mp || 0);
    // PH = nível (+ efeito stat heroic)
    const heroicMax = lvl + (this.resources.heroic.bonus || 0) + (mods.stat.heroic || 0);

    this.resources.hp.max = hpMax;
    this.resources.mp.max = mpMax;
    this.resources.heroic.max = heroicMax;

    // Clampa atuais ao máximo. Os PV podem ficar NEGATIVOS até -7 (o valor
    // negativo é o dano excedente / nível de ferimento); os demais param em 0.
    this.resources.hp.value = Math.max(DEATH_HP, Math.min(this.resources.hp.value, hpMax));
    this.resources.mp.value = Math.max(0, Math.min(this.resources.mp.value, mpMax));
    this.resources.heroic.value = Math.max(0, Math.min(this.resources.heroic.value, heroicMax));
    this.resources.hp.temp = Math.max(0, this.resources.hp.temp || 0);
  }

  /**
   * @variáveis amigáveis para fórmulas e rolagens inline no chat — ex.:
   * @forca, @nivel, @conjuracao, @pv (ver actorRollData). Mantém também os
   * campos completos do sistema (attributes, resources...) por
   * compatibilidade com caminhos longos. Herdado pelo NPC.
   */
  getRollData() {
    let base = {};
    try { base = this.toObject(false); } catch (e) { base = {}; }
    return { ...base, ...actorRollData(this.parent) };
  }
}

/* ================================================================== */
/*  NPC — mesma ficha do personagem, porém SEM XP                      */
/*  O schema espelha o do personagem (identidade, atributos, recursos, */
/*  bônus, magia), apenas sem o campo details.xp: NPCs não gastam nem  */
/*  ganham XP. prepareDerivedData e migrateData são HERDADOS de        */
/*  PersonagemData, então vocação/raça, efeitos ativos e secundários   */
/*  se comportam exatamente como na ficha de jogador.                  */
/* ================================================================== */
export class NpcData extends PersonagemData {
  static defineSchema() {
    return {
      // Identidade (igual ao personagem, sem o campo xp)
      details: new fields.SchemaField({
        concept: new fields.StringField({ blank: true, initial: "" }),
        race: new fields.StringField({ blank: true, initial: "" }),
        // TIPO DE CRIATURA: humanoide por padrão, em personagem e em NPC.
        // É por ele que um efeito mirado em "criatura:morto_vivo" sabe se
        // vale contra esta ficha. Fichas antigas, sem o campo, entram como
        // humanoides pelo valor inicial.
        creatureType: new fields.StringField({ blank: true, initial: "humanoide" }),
        heritage: new fields.StringField({ blank: true, initial: "" }),
        vocation: new fields.StringField({ blank: true, initial: "" }),
        careers: new fields.StringField({ blank: true, initial: "" }),
        nation: new fields.StringField({ blank: true, initial: "" }),
        organizations: new fields.StringField({ blank: true, initial: "" }),
        // NPCs podem passar do nível 6 (sem máximo)
        level: new fields.NumberField({ initial: 1, integer: true, min: 1 }),
        corruption: new fields.NumberField({ initial: 0, integer: true }),
        personality: new fields.HTMLField({ blank: true, initial: "" }),
        notes: new fields.HTMLField({ blank: true, initial: "" }),
      }),

      // ECONOMIA DE AÇÕES (opcional, ligada nas opções do sistema).
      //
      // Guarda quantas ações de cada tipo já foram GASTAS nesta rodada — e
      // não quantas restam. A diferença importa: o teto vem dos efeitos
      // ativos, e um efeito que conceda uma ação extra NO MEIO DO TURNO
      // (Saeculorum, por exemplo) precisa valer na hora. Guardando o gasto,
      // o disponível é sempre teto − gasto, então a ação concedida aparece
      // imediatamente; guardando o resto, ela só chegaria na rodada
      // seguinte. Ver helpers/actions.mjs.
      actions: new fields.SchemaField({
        standard: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        movement: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        simple: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        reaction: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        // Quantos METROS o personagem já andou neste turno. É o que diz se
        // o próximo passo ainda está no verde ou já entrou no amarelo —
        // dois trechos curtos somam, não se cobram como dois começos.
        moved: new fields.NumberField({ initial: 0, min: 0 }),
      }),
      // BOLSA: as moedas do personagem. Platina, ouro, prata e cobre, cada
      // uma valendo dez da seguinte. A conta de verdade acontece em cobre
      // (ver helpers/coins.mjs), e é de onde sai o troco.
      coins: new fields.SchemaField({
        platina: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        ouro: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        prata: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        cobre: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
      }),
      // Condições ativas (lista de ids; ver CONFIG.LIGEIA.conditions)
      conditions: new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] }),

      // Efeitos aplicados diretamente na ficha (buffs/debuffs)
      appliedEffects: appliedEffectsField(),

      // Atributos primários
      attributes: new fields.SchemaField({
        forca: attrField(2),
        agilidade: attrField(2),
        vigor: attrField(2),
        mente: attrField(2),
        percepcao: attrField(2),
      }),

      // Recursos
      resources: new fields.SchemaField({
        hp: new fields.SchemaField({
          value: new fields.NumberField({ initial: 0, integer: true }),
          max: new fields.NumberField({ initial: 0, integer: true }),
          bonus: new fields.NumberField({ initial: 0, integer: true }),
          temp: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        }),
        mp: resourceField(),
        heroic: new fields.SchemaField({
          value: new fields.NumberField({ initial: 0, integer: true }),
          max: new fields.NumberField({ initial: 0, integer: true }),
          bonus: new fields.NumberField({ initial: 0, integer: true }),
        }),
      }),

      // Bônus manuais do GM aplicados a secundários
      secondaryBonus: new fields.SchemaField({
        deslocamento: new fields.NumberField({ initial: 0, integer: true }),
        moveBonusRace: new fields.NumberField({ initial: 0, integer: true }),
      }),

      // Magia
      magic: new fields.SchemaField({
        knownWords: new fields.ArrayField(new fields.StringField({ blank: true })),
        minorSpells: new fields.HTMLField({ blank: true, initial: "" }),
      }),

      // Este NPC é um INIMIGO? (padrão: sim). Fonte da verdade ABSOLUTA dos
      // filtros de área "só aliados/só inimigos": marcado = lado inimigo;
      // desmarcado = lado aliado — independente de quem conjura e da
      // disposição do token. Personagens contam sempre como aliados.
      isEnemy: new fields.BooleanField({ initial: true }),

      // Barras de recurso desenhadas abaixo do token. Cada caixinha liga ou
      // desliga uma barra; "players" (só NPCs/veículos) libera as barras
      // daquele ator para os jogadores — sem ela, só o Narrador as vê.
      tokenBars: new fields.SchemaField({
        hp: new fields.BooleanField({ initial: true }),
        mp: new fields.BooleanField({ initial: true }),
        heroic: new fields.BooleanField({ initial: true }),
        players: new fields.BooleanField({ initial: false }),
      }),

      // Arte do token por faixa de ferimento (aba "Tokens e Teatro").
      // Faixa vazia cai para a faixa ACIMA, até o padrão; o padrão vazio usa
      // a imagem do token padrão do ator. Ver helpers/token-art.mjs.
      tokenArt: new fields.SchemaField({
        default: new fields.StringField({ blank: true, initial: "" }),
        p75: new fields.StringField({ blank: true, initial: "" }),
        p50: new fields.StringField({ blank: true, initial: "" }),
        p25: new fields.StringField({ blank: true, initial: "" }),
        down: new fields.StringField({ blank: true, initial: "" }),
        dead: new fields.StringField({ blank: true, initial: "" }),
      }),

      // Retrato do módulo Theatre Inserts por faixa de ferimento. Mesmas
      // faixas e mesma cascata da arte do token; só vale com o módulo ativo.
      theatreArt: new fields.SchemaField({
        default: new fields.StringField({ blank: true, initial: "" }),
        p75: new fields.StringField({ blank: true, initial: "" }),
        p50: new fields.StringField({ blank: true, initial: "" }),
        p25: new fields.StringField({ blank: true, initial: "" }),
        down: new fields.StringField({ blank: true, initial: "" }),
        dead: new fields.StringField({ blank: true, initial: "" }),
      }),

      // NPCs rolam ocultamente por padrão
      rollHidden: new fields.BooleanField({ initial: true }),
      // VOLUME GERAL das animações desta ficha, de 0 a 1. Multiplica o
      // volume de cada ação e o das animações do item (Automated
      // Animations): em zero, nada toca (ver helpers/integrations.mjs).
      animVolume: new fields.NumberField({ initial: 1, min: 0, max: 1 }),
      // Não abrir a caixa de configuração antes das rolagens deste ator.
      skipRollDialog: new fields.BooleanField({ initial: false }),
    };
  }
}


/* ================================================================== */
/*  VEÍCULO — mesma ficha, SEM a mecânica de categorias de tamanho     */
/*  Herda tudo do NPC (inclusive não usar XP). A única diferença é que */
/*  o tamanho fica neutro: nenhuma categoria, nenhum efeito de tamanho */
/*  aplicado, nenhum bônus de dano de arma nem alcance corpo a corpo   */
/*  por tamanho, e o token não é redimensionado automaticamente.       */
/* ================================================================== */
/**
 * OBJETO NO CHÃO: a ficha de um equipamento largado no mapa.
 *
 * Não é uma criatura — é um carregador. Herda do NPC porque o motor de
 * ataque lê dezenas de campos de uma ficha, e um modelo magro quebraria em
 * cada um deles; o que muda é o comportamento, não a forma. O equipamento
 * em si mora dentro dela, como item: pegá-lo do chão é mudá-lo de ficha.
 *
 * A defesa não vem de atributo nenhum: é 2d6 + a dureza do equipamento,
 * sempre (ver helpers/ground-items.mjs e o bloco de defesa em dice.mjs).
 */
export class ObjetoData extends NpcData {
  static defineSchema() {
    const schema = super.defineSchema();
    schema.ground = new fields.SchemaField({
      // Quem largou — serve para a mensagem e para saber de quem era.
      ownerUuid: new fields.StringField({ blank: true, initial: "" }),
      ownerName: new fields.StringField({ blank: true, initial: "" }),
      // Veio de uma conjuração e some quando ela acabar?
      conjurado: new fields.BooleanField({ initial: false }),
    });
    return schema;
  }

  prepareDerivedData() {
    super.prepareDerivedData();
    // Um objeto não tem deslocamento próprio, nem ações, nem tamanho que
    // mexa em ficha. Quem o move é quem o empurra.
    this.secondary = { ...(this.secondary || {}), deslocamento: 0, iniciativa: 0 };
    this.size = {
      key: null, label: "", move: 0, hpMod: 0, weaponBonus: 0, reach: 0,
      token: 1, base: null, changed: false, disabled: true,
    };
  }
}

export class VeiculoData extends NpcData {
  prepareDerivedData() {
    super.prepareDerivedData();
    // Desfaz o que a categoria de tamanho havia somado e zera o estado.
    const s = this.size || {};
    if (s.move) this.secondary.deslocamento -= s.move;
    if (s.hpMod) this.resources.hp.max -= s.hpMod;
    this.size = {
      key: null, label: "", move: 0, hpMod: 0, weaponBonus: 0, reach: 0,
      token: 1, base: null, changed: false, disabled: true,
    };
  }
}
