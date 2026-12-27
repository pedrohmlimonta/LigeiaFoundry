/**
 * DataModels dos Items do sistema Ligeia.
 * Foundry V13 — foundry.abstract.TypeDataModel
 */
import { activatableFields, effectField, costField, actionsField, migrateFlatActionToArray, migrateEffectTargets } from "./fields.mjs";

const fields = foundry.data.fields;

/* ------------------------------------------------------------------ */
/*  Slots de ficha técnica (alvo, área, alcance, duração)              */
/* ------------------------------------------------------------------ */
function slotFields() {
  return {
    target: new fields.StringField({ blank: true, initial: "" }),
    area: new fields.StringField({ blank: true, initial: "" }),
    range: new fields.StringField({ blank: true, initial: "" }),
    duration: new fields.StringField({ blank: true, initial: "" }),
  };
}

/* ================================================================== */
/*  HABILIDADE                                                         */
/* ================================================================== */
export class HabilidadeData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      // Nível atual da habilidade adquirido pelo personagem
      level: new fields.StringField({
        required: true,
        initial: "B",
        choices: ["B", "A", "E"],
      }),
      // Custo de XP por nível. VAZIO = usa a tabela padrão do sistema
      // (20/40/80); qualquer valor escrito vale como está — inclusive "0",
      // que torna a habilidade gratuita. Aceita fórmula com @variáveis.
      // O custo efetivo dobra se a habilidade não estiver nas listas de
      // acesso do personagem, e é zerado se ela for habilidade-chave de uma
      // vocação do personagem.
      costBasic: new fields.StringField({ blank: true, initial: "" }),
      costAdvanced: new fields.StringField({ blank: true, initial: "" }),
      costSpecial: new fields.StringField({ blank: true, initial: "" }),
      // COM QUAL XP ESTA HABILIDADE FOI PAGA. Escolhido na hora de arrastá-la
      // para a ficha, entre os bolsos que ainda tinham com que pagar:
      //  - ""        XP normal (o total da ficha). É o padrão, e o que valia
      //              antes de existirem os outros bolsos;
      //  - creation  os 60 de criação de personagem;
      //  - race      o XP de criação que a raça carrega.
      // Fica gravado porque o custo é recalculado a cada abertura da ficha:
      // sem ele, não haveria como saber de que bolso cada compra saiu.
      xpSource: new fields.StringField({ blank: true, initial: "", choices: ["", "creation", "race"] }),
      // E com qual XP foi paga CADA SUBIDA de nível: do Básico para o
      // Avançado, e do Avançado para o Épico. Subir é uma compra como a
      // primeira, e cada degrau pode sair de um bolso diferente — o Básico
      // na criação, a subida com XP de progresso.
      //
      // "inherit" é o inicial: herda o bolso do Básico. É o que faz uma
      // habilidade comprada de uma vez num nível só — e toda ficha anterior
      // a isto — continuar custando exatamente o que custava.
      xpSourceA: new fields.StringField({ blank: true, initial: "inherit", choices: ["inherit", "", "creation", "race"] }),
      xpSourceE: new fields.StringField({ blank: true, initial: "inherit", choices: ["inherit", "", "creation", "race"] }),
      // Pré-requisito textual (ex: "Mente 4+")
      prereq: new fields.StringField({ blank: true, initial: "" }),
      // Listas a que pertence (texto livre separado por vírgula)
      lists: new fields.StringField({ blank: true, initial: "" }),
      // Ativação (Ação, Reação, etc.)
      activation: new fields.StringField({ blank: true, initial: "" }),
      ...slotFields(),
      // Descrições por nível
      descBasic: new fields.HTMLField({ blank: true, initial: "" }),
      descAdvanced: new fields.HTMLField({ blank: true, initial: "" }),
      descSpecial: new fields.HTMLField({ blank: true, initial: "" }),
      actions: actionsField(),
      ...activatableFields(),
    };
  }
  static migrateData(source) {
    return migrateFlatActionToArray(migrateEffectTargets(migrateCostLevels(
      migrateCostFields(super.migrateData(source), ["costBasic", "costAdvanced", "costSpecial"]))));
  }
}

/**
 * MIGRAÇÃO dos campos de custo/XP que eram numéricos.
 *
 * Na regra antiga o 0 queria dizer "usa a tabela padrão"; na nova, vazio
 * quer dizer isso e 0 quer dizer zero. Converter os zeros guardados em
 * vazio mantém as fichas existentes exatamente como estavam — quem quiser
 * uma habilidade gratuita agora escreve 0 de propósito.
 */
/**
 * MIGRAÇÃO do modo de custo: a trava de "custo conjunto" do item inteiro
 * vira o modo "+" de cada custo.
 *
 * Com a trava ligada, cada custo de nível passava a somar os inferiores —
 * então ele vira "A+"/"E+". O Básico não tem nível abaixo, então continua
 * "B". Sem a trava, nada muda.
 */
function migrateCostLevels(source) {
  if (!source || typeof source !== "object") return source;
  if (!source.costsCumulative || !Array.isArray(source.costs)) return source;
  for (const c of source.costs) {
    if (!c || typeof c !== "object") continue;
    if (c.level === "A" || c.level === "E") c.level = `${c.level}+`;
  }
  source.costsCumulative = false;
  return source;
}

function migrateCostFields(source, campos) {
  if (!source || typeof source !== "object") return source;
  for (const campo of campos) {
    const v = source[campo];
    if (typeof v === "number") source[campo] = v > 0 ? String(v) : "";
  }
  return source;
}

/* ================================================================== */
/*  COMPLICAÇÃO                                                        */
/*  Funciona como uma habilidade, mas em vez de CUSTAR XP ela CONCEDE  */
/*  XP ao personagem (somado ao disponível para gastar em habilidades).*/
/* ================================================================== */
export class ComplicacaoData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      // NÍVEL: complicação não tem. O campo fica porque o maquinário de
      // efeitos e custos por nível é compartilhado com as habilidades
      // (ver LEVELED_TYPES em helpers/effects.mjs) — uma complicação está
      // sempre no Básico, e os efeitos dela valem como sempre valeram. A
      // ficha não oferece a escolha.
      level: new fields.StringField({
        required: true,
        initial: "B",
        choices: ["B", "A", "E"],
      }),
      // XP CONCEDIDO. UM valor só, porque não existe complicação avançada.
      // VAZIO = usa o padrão do sistema (CONFIG.LIGEIA.complicationXp);
      // valor escrito vale como está, inclusive "0". Aceita fórmula.
      xp: new fields.StringField({ blank: true, initial: "" }),
      // Pré-requisito textual (ex: "Mente 4+")
      prereq: new fields.StringField({ blank: true, initial: "" }),
      // Listas a que pertence (texto livre separado por vírgula)
      lists: new fields.StringField({ blank: true, initial: "" }),
      // Ativação (Ação, Reação, etc.) — se a complicação tiver uso ativo
      activation: new fields.StringField({ blank: true, initial: "" }),
      ...slotFields(),
      // Descrições por nível
      descBasic: new fields.HTMLField({ blank: true, initial: "" }),
      descAdvanced: new fields.HTMLField({ blank: true, initial: "" }),
      descSpecial: new fields.HTMLField({ blank: true, initial: "" }),
      actions: actionsField(),
      ...activatableFields(),
    };
  }
  static migrateData(source) {
    return migrateFlatActionToArray(migrateEffectTargets(migrateCostLevels(
      migrateComplicationXp(migrateCostFields(super.migrateData(source),
        ["xpBasic", "xpAdvanced", "xpSpecial"])))));
  }
}

/**
 * LEGADO: a complicação tinha três valores de XP, um por nível, e um nível
 * para dizer qual valia. Hoje tem um só.
 *
 * A conversão pega o valor do nível em que a complicação estava — e, se ele
 * estava vazio (ou seja, usando a tabela antiga), o número que a tabela dava
 * para aquele nível. Assim uma complicação Avançada que concedia 40 continua
 * concedendo 40, e nenhuma ficha muda de conta.
 */
function migrateComplicationXp(source) {
  if (!source || typeof source !== "object") return source;
  if (source.xp !== undefined && String(source.xp).trim() !== "") return source;
  const tinha = ["xpBasic", "xpAdvanced", "xpSpecial"].some((k) => source[k] !== undefined);
  if (!tinha) return source;
  const nivel = ["B", "A", "E"].includes(source.level) ? source.level : "B";
  const porNivel = { B: source.xpBasic, A: source.xpAdvanced, E: source.xpSpecial }[nivel];
  if (porNivel !== undefined && String(porNivel).trim() !== "") source.xp = String(porNivel);
  else source.xp = String({ B: 20, A: 40, E: 80 }[nivel]);
  return source;
}

/* ================================================================== */
/*  MAGIA                                                              */
/* ================================================================== */
export class MagiaData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      // Palavras arcanas da magia. Quantas valem depende do círculo:
      // Menor = 1, Intermediária = 2, Maior = 3 (ver arcaneWordsOf).
      wordId: new fields.StringField({ blank: true, initial: "" }),
      wordId2: new fields.StringField({ blank: true, initial: "" }),
      wordId3: new fields.StringField({ blank: true, initial: "" }),
      // Círculo: Menor / Intermediária / Maior
      tier: new fields.StringField({
        required: true,
        initial: "Menor",
        choices: ["Menor", "Intermediária", "Maior"],
      }),
      // Conjuração (tempo de conjurar)
      casting: new fields.StringField({ blank: true, initial: "" }),
      ...slotFields(),
      description: new fields.HTMLField({ blank: true, initial: "" }),
      peculiarities: new fields.HTMLField({ blank: true, initial: "" }),
      // Metamagias: lista de { name, wordId, description }
      metamagics: new fields.ArrayField(
        new fields.SchemaField({
          name: new fields.StringField({ blank: true, initial: "" }),
          wordId: new fields.StringField({ blank: true, initial: "" }),
          description: new fields.StringField({ blank: true, initial: "" }),
        }),
      ),
      actions: actionsField(),
      ...activatableFields(),
    };
  }
  static migrateData(source) {
    return migrateFlatActionToArray(migrateEffectTargets(super.migrateData(source)));
  }
}

/* ================================================================== */
/*  EQUIPAMENTO                                                        */
/* ================================================================== */
export class EquipamentoData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      category: new fields.StringField({ blank: true, initial: "" }),
      // DUREZA: quanto o equipamento aguenta antes de quebrar. A tabela dos
      // materiais do livro é só referência — a dureza é escolhida aqui, item
      // a item, e o material não entra na conta. Caído no chão, é com ela
      // que o equipamento se defende: 2d6 + dureza, sempre, mesmo que a ação
      // que o atingiu diga outra coisa. Cada acerto tira 1 ponto; em 0 ele
      // quebra, e o que estava no mapa some junto (helpers/ground-items.mjs).
      dureza: new fields.NumberField({ initial: 3, integer: true, min: 0, max: 20 }),
      // TIPAGENS da arma (grupos e propriedades do livro, mais as que você
      // inventar). Diferente das palavras arcanas, que têm teto por círculo,
      // uma arma carrega quantas quiser.
      //
      // Guarda o id do livro ("duas_maos") para as de lá, e o texto digitado
      // ("Forja Anã") para as inventadas — assim a grafia sobrevive. A
      // comparação é sempre pela forma normalizada (ver weaponTagId).
      tags: new fields.ArrayField(new fields.StringField({ blank: true }), { initial: [] }),
      // LEGADO: antes as tipagens inventadas moravam aqui, separadas por
      // vírgula, num campo à parte. Hoje entram direto em `tags` pelo campo
      // de etiquetas. O campo fica para migrar fichas antigas (migrateData
      // abaixo o esvazia) e não aparece mais na ficha.
      tagsExtra: new fields.StringField({ blank: true, initial: "" }),
      qty: new fields.NumberField({ initial: 1, integer: true, min: 0 }),
      weight: new fields.NumberField({ initial: 0, min: 0 }),
      // CUSTO em moedas. Arrastar o equipamento para a ficha cobra isto da
      // bolsa, com troco (ver helpers/coins.mjs). Tudo zero é um preço
      // legítimo — equipamento de graça existe — e simplesmente não cobra.
      cost: new fields.SchemaField({
        platina: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        ouro: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        prata: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
        cobre: new fields.NumberField({ initial: 0, integer: true, min: 0 }),
      }),
      // LEGADO: o preço era um texto livre ("50 Vo"). Fica para não apagar
      // o que os mundos escreveram; a ficha o mostra como nota enquanto
      // tiver conteúdo, e quem cobra usa o `cost` acima.
      price: new fields.StringField({ blank: true, initial: "" }),
      notes: new fields.StringField({ blank: true, initial: "" }),
      description: new fields.HTMLField({ blank: true, initial: "" }),
      actions: actionsField(),
      ...activatableFields(),
    };
  }
  static migrateData(source) {
    return migrateFlatActionToArray(migrateEffectTargets(migrateWeaponTags(super.migrateData(source))));
  }
}

/**
 * MIGRAÇÃO das tipagens de arma: as que moravam no campo de texto separado
 * por vírgula (`tagsExtra`) passam a ser etiquetas normais em `tags`.
 * Preserva a grafia digitada e não duplica o que já está marcado.
 */
function migrateWeaponTags(source) {
  if (!source || typeof source !== "object") return source;
  const extra = String(source.tagsExtra || "").trim();
  if (!extra) return source;
  const tags = Array.isArray(source.tags) ? [...source.tags] : [];
  const normal = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().toLowerCase().replace(/\s+/g, "_");
  const vistos = new Set(tags.map(normal));
  for (const bruto of extra.split(",")) {
    const texto = bruto.trim();
    const id = normal(texto);
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    tags.push(texto);
  }
  source.tags = tags;
  source.tagsExtra = "";
  return source;
}

/* ================================================================== */
/*  TRAÇO                                                              */
/* ================================================================== */
export class TracoData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      // Origem: race, heritage, background, other
      source: new fields.StringField({ blank: true, initial: "other" }),
      description: new fields.HTMLField({ blank: true, initial: "" }),
      // Traços também podem permitir ataque
      isWeapon: new fields.BooleanField({ initial: false }),
      actions: actionsField(),
      ...activatableFields(),
    };
  }
  static migrateData(source) {
    return migrateFlatActionToArray(migrateEffectTargets(super.migrateData(source)));
  }
}

/* ================================================================== */
/*  DEFINIÇÕES (raça, herança, vocação, organização)                   */
/*  Cada uma carrega uma lista de habilidades concedidas.              */
/* ================================================================== */
function definitionBaseFields() {
  return {
    description: new fields.HTMLField({ blank: true, initial: "" }),
    // Lista de nomes de habilidades que a definição concede (custo normal)
    skillList: new fields.ArrayField(new fields.StringField({ blank: true })),
    // Traços concedidos automaticamente quando a definição é adicionada a
    // um personagem. Guardamos os dados essenciais para recriar o Item-traço
    // embutido (nome, descrição, efeitos, etc.).
    grantedTraits: new fields.ArrayField(
      new fields.SchemaField({
        name: new fields.StringField({ required: true, blank: false }),
        img: new fields.StringField({ blank: true, initial: "icons/svg/aura.svg" }),
        // Snapshot do system do traço (description, source, mode, effects,
        // costs, isWeapon, attack). Objeto livre para flexibilidade.
        system: new fields.ObjectField({}),
        // Referência opcional ao traço original (uuid do compêndio/mundo)
        sourceUuid: new fields.StringField({ blank: true, initial: "" }),
      }),
    ),
  };
}

export class RacaData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...definitionBaseFields(),
      // Categoria de tamanho da raça: define o TAMANHO INICIAL do personagem
      // e, por ele, o deslocamento base (coluna bípede da tabela).
      size: new fields.StringField({ blank: true, initial: "medio" }),
      // Ajuste de deslocamento por cima do que o tamanho já concede
      moveBonus: new fields.StringField({ blank: true, initial: "0" }),
      // XP DE CRIAÇÃO que a raça carrega consigo, por cima dos 60 de todo
      // mundo (humanos e elfos, por exemplo). É um bolso PRÓPRIO: o que sai
      // dele NUNCA custa o dobro, mesmo fora das listas de acesso — e, uma
      // vez esgotado, o custo volta ao normal. Aceita fórmula.
      creationXp: new fields.StringField({ blank: true, initial: "0" }),
    };
  }
}

export class HerancaData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...definitionBaseFields(),
      // CUSTO da herança, em XP DE CRIAÇÃO de personagem. Arrastá-la para a
      // ficha gasta este valor, e gasta SÓ desse bolso: nenhum outro XP
      // compra herança. Vazio ou 0 = de graça. Aceita fórmula.
      cost: new fields.StringField({ blank: true, initial: "0" }),
    };
  }
}

export class VocacaoData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...definitionBaseFields(),
      // LISTA DE PROGRESSÃO: o segundo tipo de lista da vocação. Dá acesso
      // como a lista normal (nunca é "fora da lista"), mas o que vem dela
      // custa o DOBRO quando pago com o XP de criação de personagem. Com XP
      // normal, mais adiante, o preço é o de sempre.
      progressionList: new fields.ArrayField(new fields.StringField({ blank: true })),
      // Bônus de PV e PM concedidos pela vocação
      // Aceitam fórmula com @variáveis, como os demais campos numéricos.
      hpBonus: new fields.StringField({ blank: true, initial: "0" }),
      mpBonus: new fields.StringField({ blank: true, initial: "0" }),
      // HABILIDADES-CHAVE: toda vocação tem uma ou mais. Elas vêm com o
      // personagem assim que a vocação entra na ficha, sem precisar
      // adicioná-las, e o nível Básico delas não custa XP — Avançado e
      // Épico custam como os de habilidade da lista (ver skillStepCosts).
      //
      // Guarda um instantâneo da habilidade, como grantedTraits faz com os
      // traços, para recriá-la na ficha do personagem.
      keySkills: new fields.ArrayField(
        new fields.SchemaField({
          name: new fields.StringField({ required: true, blank: false }),
          img: new fields.StringField({ blank: true, initial: "icons/svg/book.svg" }),
          system: new fields.ObjectField({}),
          sourceUuid: new fields.StringField({ blank: true, initial: "" }),
        }),
        { initial: [] },
      ),
    };
  }
}

export class OrganizacaoData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...definitionBaseFields() };
  }
}

export class CarreiraData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...definitionBaseFields(),
      // Bônus de PV e PM concedidos pela carreira, do mesmo jeito que a
      // vocação concede os dela: entram no máximo assim que a carreira está
      // na ficha, somam-se aos da vocação e saem junto com a carreira.
      // Aceitam fórmula com @variáveis, como os demais campos numéricos.
      hpBonus: new fields.StringField({ blank: true, initial: "0" }),
      mpBonus: new fields.StringField({ blank: true, initial: "0" }),
    };
  }
}
