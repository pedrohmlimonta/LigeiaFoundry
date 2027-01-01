/**
 * Ligeia RPG — Sistema para Foundry VTT V13
 * Ponto de entrada (ES module).
 */
import { dialogoAntigo } from "./helpers/compat.mjs";
import { LigeiaActor } from "./documents/actor.mjs";
import { LigeiaItem } from "./documents/item.mjs";
import { LigeiaCombatant } from "./documents/combatant.mjs";
import { LigeiaCharacterSheet } from "./sheets/character-sheet.mjs";
import { LigeiaObjetoSheet } from "./sheets/objeto-sheet.mjs";
// Ficha alternativa "Elegante" (abas + barras + favoritos). Agora parte do
// sistema: importar aqui faz ela se registrar (init) e pré-carregar partials.
import "./sheets/ficha-elegante.mjs";
import { registerEmanationHooks } from "./helpers/emanation.mjs";
import { registerTokenRuler } from "./helpers/token-ruler.mjs";
import { registerMovementHooks, registerMovementSocket, registerForcedMovementActions,
         registerMovementSettings } from "./helpers/movement.mjs";
import { registerRollRequestSocket } from "./helpers/roll-request.mjs";
import { registerGmProxySocket } from "./helpers/gm-proxy.mjs";
import { registerSummonHooks } from "./helpers/summon.mjs";
import { registerActionSettings, registerActionHooks } from "./helpers/actions.mjs";
import { resyncEffectAuras } from "./helpers/emanation.mjs";
import { snapshotSustainLinks, syncSustainLinks } from "./helpers/sustain.mjs";
import { snapshotTransformLinks, syncTransformLinks } from "./helpers/transform.mjs";
import { registerTokenLinkSettings, registerTokenLinkHooks, migrateTokenLinks, registerTokenSizeHooks, syncTokenSize } from "./helpers/token-link.mjs";
import { registerTokenBarSettings, registerTokenBarHooks } from "./helpers/token-bars.mjs";
import { registerTokenArtHooks } from "./helpers/token-art.mjs";
import { registerVisionHooks } from "./helpers/vision.mjs";
import { registerGroundItemHooks } from "./helpers/ground-items.mjs";
import { registerItemSummonHooks } from "./helpers/item-summon.mjs";
import { registerTheatreArtHooks } from "./helpers/theatre-art.mjs";
import { registerChatPrivacyHooks } from "./helpers/chat-privacy.mjs";
import { syncConditionEffects } from "./helpers/conditions.mjs";
import { applyHealingToActor } from "./helpers/dice.mjs";
import { persistentFxName, playEffectFx, endEffectFx, limparFxOrfaos, resyncEffectFx } from "./helpers/integrations.mjs";
import { pedirItemParaEncantar, applyEnchantment, removeEnchantment } from "./helpers/enchant.mjs";
import { registerTurnEffectHooks } from "./helpers/turn-effects.mjs";
import { prazoAoLigar } from "./helpers/item-duration.mjs";
import { registerBarrierHooks } from "./helpers/barrier.mjs";
import { applyTempHpToActor } from "./helpers/dice.mjs";
import { activeEffectsOf, resolveEffectValue, autoActivationChanges } from "./helpers/effects.mjs";
import { levelForXp, xpSourceOptions, XP_SOURCES, LEVEL_STEPS, LEVEL_LABELS } from "./helpers/xp.mjs";
import { snapshotGrantLinks, syncGrantLinks } from "./helpers/grant.mjs";
import { snapshotAreaLightLinks, syncAreaLightLinks } from "./helpers/vision.mjs";
import {
  HabilidadeSheet,
  ComplicacaoSheet,
  MagiaSheet,
  EquipamentoSheet,
  TracoSheet,
  DefinicaoSheet,
} from "./sheets/item-sheets.mjs";
import { PersonagemData, NpcData, VeiculoData, ObjetoData } from "./data/actor-data.mjs";
import {
  HabilidadeData,
  ComplicacaoData,
  MagiaData,
  EquipamentoData,
  TracoData,
  RacaData,
  HerancaData,
  VocacaoData,
  OrganizacaoData,
  CarreiraData,
} from "./data/item-data.mjs";

/* ------------------------------------------------------------------ */
/*  INIT                                                               */
/* ------------------------------------------------------------------ */
Hooks.once("init", function () {
  // Token e ficha do ator são a MESMA ficha (configurável).
  registerTokenLinkSettings();
  registerTokenLinkHooks();
  // O token acompanha a categoria de tamanho do personagem.
  registerTokenSizeHooks();
  // Economia de ações por rodada (opcional — desligada por padrão).
  registerActionSettings();
  // Barras de PV/PM/PH desenhadas abaixo do token.
  registerTokenBarSettings();
  registerTokenBarHooks();
  // A arte do token acompanha o ferimento do personagem.
  registerTokenArtHooks();
  registerVisionHooks();
  registerGroundItemHooks();
  registerItemSummonHooks();
  // O mesmo para o retrato do Theatre Inserts, quando o módulo estiver ativo.
  registerTheatreArtHooks();
  // Esconde do chat os PV/PM/PH de quem o jogador não pode ver pela barra.
  registerChatPrivacyHooks();
  console.log("Ligeia RPG | Inicializando sistema");

  // Namespace global para debug/macros
  game.ligeia = {
    LigeiaActor,
    LigeiaItem,
  };

  // Configuração de iniciativa padrão (2d6 + iniciativa)
  CONFIG.Combat.initiative = {
    formula: "2d6 + @secondary.iniciativa",
    decimals: 0,
  };

  // Classes de documento
  CONFIG.Actor.documentClass = LigeiaActor;
  CONFIG.Item.documentClass = LigeiaItem;
  CONFIG.Combatant.documentClass = LigeiaCombatant;

  // Rastro de movimento colorido pelo Deslocamento (verde/amarelo/vermelho).
  registerTokenRuler();
  // Ações de movimento forçado (empurrão/puxão/telecinese) — deslize animado.
  registerForcedMovementActions();
  // Paredes: o que o boneco pode e não pode atravessar ao ser arrastado.
  registerMovementSettings();

  // DataModels — Actors
  CONFIG.Actor.dataModels = {
    personagem: PersonagemData,
    npc: NpcData,
    veiculo: VeiculoData,
    objeto: ObjetoData,
  };

  // DataModels — Items
  CONFIG.Item.dataModels = {
    habilidade: HabilidadeData,
    complicacao: ComplicacaoData,
    magia: MagiaData,
    equipamento: EquipamentoData,
    traco: TracoData,
    raca: RacaData,
    heranca: HerancaData,
    vocacao: VocacaoData,
    organizacao: OrganizacaoData,
    carreira: CarreiraData,
  };

  // Constantes do sistema (palavras arcanas, custos de XP, etc.)
  CONFIG.LIGEIA = {
    // ---- CATEGORIAS DE TAMANHO (tabela do livro) ----
    // move  = deslocamento bípede da categoria (o sistema usa só o bípede)
    // hp    = modificador de Pontos de Vida
    // weapon= bônus/penalidade de dano das ARMAS ("Base ±N")
    // reach = alcance corpo a corpo em metros (0 = adjacente)
    // token = quantos quadrados do grid o token ocupa (N x N)
    // cost  = custo em pontos de traço (referência de criação)
    sizes: {
      minusculo:   { label: "Minúsculo",   order: 0, cost: -4, move: 1,  hp: -3, weapon: -3, reach: 0, token: 1 },
      diminuto:    { label: "Diminuto",    order: 1, cost: -3, move: 2,  hp: -2, weapon: -2, reach: 0, token: 1 },
      miudo:       { label: "Miúdo",       order: 2, cost: -2, move: 3,  hp: -1, weapon: -1, reach: 0, token: 1 },
      pequeno:     { label: "Pequeno",     order: 3, cost: -1, move: 4,  hp: 0,  weapon: 0,  reach: 0, token: 1 },
      medio:       { label: "Médio",       order: 4, cost: 0,  move: 5,  hp: 0,  weapon: 0,  reach: 0, token: 1 },
      grande:      { label: "Grande",      order: 5, cost: 2,  move: 7,  hp: 2,  weapon: 1,  reach: 2, token: 2 },
      enorme:      { label: "Enorme",      order: 6, cost: 4,  move: 9,  hp: 5,  weapon: 2,  reach: 2, token: 3 },
      imenso:      { label: "Imenso",      order: 7, cost: 6,  move: 11, hp: 10, weapon: 3,  reach: 3, token: 4 },
      colossal:    { label: "Colossal",    order: 8, cost: 8,  move: 13, hp: 15, weapon: 4,  reach: 3, token: 7 },
      continental: { label: "Continental", order: 9, cost: 10, move: 25, hp: 30, weapon: 5,  reach: 5, token: 10 },
    },
    // Tamanho padrão de quem não tem raça definida
    defaultSize: "medio",
    // Alcance de um ataque corpo a corpo "adjacente" (metros)
    adjacentRange: 1.5,
    // CDs das rolagens por dificuldade (usadas pelos níveis de ferimento)
    difficulties: { facil: 6, normal: 8, dificil: 10, muito_dificil: 12 },
    // Custo de XP por nível de habilidade
    skillCost: { B: 20, A: 40, E: 80 },
    // XP CONCEDIDO por uma complicação (o inverso do custo de habilidade:
    // complicações DÃO XP em vez de gastar). É UM valor só: complicação não
    // tem nível — não existe complicação avançada. O XP que ela concede é
    // XP de CRIAÇÃO de personagem, e só isso (ver helpers/xp.mjs).
    complicationXp: 20,
    // Multiplicador quando a habilidade está fora das listas conhecidas
    offListMultiplier: 2,
    // XP DE CRIAÇÃO DE PERSONAGEM: um bolso à parte, que NÃO entra no XP
    // total da ficha. Gasta-se como XP normal (fora da lista custa o dobro),
    // com uma diferença: as habilidades das LISTAS DE PROGRESSÃO da vocação
    // custam o dobro quando pagas com ele. Ver helpers/xp.mjs.
    creationXp: 60,
    // ACERTO CRÍTICO: além do que a rolagem já dá, um crítico que cause dano
    // soma o NÍVEL de quem atacou ao dano, no tipo de dano base do ataque.
    // Vale para qualquer ataque — magia, arma, desarmado. Em false, some.
    critAddsLevelToDamage: true,
    // CONDIÇÕES QUE LIMITAM AÇÕES (só valem com a economia de ações ligada).
    //
    // Cada entrada diz o TETO que a condição impõe — não um desconto, um
    // limite: o personagem fica com o MENOR entre o que teria e o que a
    // condição permite.
    //   all   → teto para todos os tipos contados (inclusive a reação)
    //   <tipo>→ teto só para aquele tipo (standard/movement/simple/reaction)
    //   cap   → teto de ações no TURNO somando padrão + movimento + simples
    //           (a reação fica de fora: ela acontece fora do próprio turno)
    //
    // As condições implicadas entram sozinhas: Agarrado já é Imobilizado e
    // Dominado já é Pasmo (ver helpers/conditions.mjs), então não precisam
    // repetir o limite aqui. Mesa que queira outra leitura muda esta tabela.
    conditionActions: {
      // "não recebe ações no turno" — e sem ciência dos arredores, nem reage
      atordoado: { all: 0 },
      // "não recebe ações nem realiza reações"
      inconsciente: { all: 0 },
      // "sem ações no começo do turno" (o corpo não responde; só a percepção)
      paralisado: { all: 0 },
      // "incapaz de se mover"
      imobilizado: { movement: 0 },
      // "não se move por conta própria"
      telecinese: { movement: 0 },
      // "faz apenas uma ação por turno"
      pasmo: { cap: 1 },
    },
    // 28 palavras arcanas
    arcaneWords: [
      "acida", "augurado", "carmo", "devena", "energio", "exitium",
      "forjuri", "fulgur", "glacios", "ignis", "iluzio", "inanis",
      "kreo", "krucigon", "lumo", "majesto", "menso", "mortis",
      "noxia", "pluribus", "saeculorum", "sangon", "sankta", "sonigu",
      "sorcdiron", "tenebrae", "traumato", "vitae",
    ],
    // TIPAGENS DE ARMA (pág. 98-99 do livro): os GRUPOS de arma e as
    // PROPRIEDADES que elas carregam. Uma arma pode ter quantas quiser, e um
    // efeito pode mirar uma tipagem específica ("Arma — Militar") ou todas
    // as armas tipadas ("Arma (qualquer tipagem)").
    // A lista é aberta: o campo "outras tipagens" da arma aceita nomes que
    // não estejam aqui, e eles aparecem no seletor de alvos do mesmo jeito.
    weaponTags: {
      // Grupos
      arcos: "Arcos",
      bastoes: "Bastões",
      bestas: "Bestas",
      cajados: "Cajados",
      chicotes: "Chicotes",
      dardos: "Dardos",
      desarmado: "Desarmado",
      fundas: "Fundas",
      laminas_grandes: "Lâminas Grandes",
      laminas_pequenas: "Lâminas Pequenas",
      lancas: "Lanças",
      macas: "Maças",
      machados: "Machados",
      manguais: "Manguais",
      martelos: "Martelos",
      picaretas: "Picaretas",
      // Propriedades
      alcance: "Alcance",
      arremesso: "Arremesso",
      artilharia: "Artilharia",
      corpo_a_corpo: "Corpo a Corpo",
      duas_maos: "Duas Mãos",
      haste: "Haste",
      leve: "Leve",
      militar: "Militar",
      pesada: "Pesada",
      recarga: "Recarga",
      simples: "Simples",
      uma_mao: "Uma Mão",
      versatil: "Versátil",
    },

    // TIPOS DE CRIATURA: o que a ficha é, por baixo da ficha. Serve ao que
    // acerta um tipo em particular — "+2 de dano contra mortos-vivos", "-1D
    // nas rolagens contra fadas" — do mesmo jeito que um efeito mira uma
    // palavra arcana ou uma tipagem de arma. Personagens e NPCs nascem
    // humanoides; a ficha muda para o que for.
    creatureTypes: {
      aberracao: "Aberração",
      besta: "Besta",
      construto: "Construto",
      dragao: "Dragão",
      extraplanar: "Extraplanar",
      fada: "Fada",
      fera: "Fera",
      inseto: "Inseto",
      gigante: "Gigante",
      humanoide: "Humanoide",
      morto_vivo: "Morto-Vivo",
      planta: "Planta",
    },

    // Tabela de progressão (XP acumulado necessário por nível) — pág. 249
    xpTable: { 1: 0, 2: 100, 3: 210, 4: 330, 5: 460, 6: 600 },

    // Tipos de dano. A redução de dano (RD) de um tipo reduz apenas o dano
    // daquele tipo.
    // Tipos de dano REDUTÍVEIS (sujeitos à Redução de Dano).
    damageTypes: {
      acido: "Ácido",
      concussao: "Concussão",
      corte: "Corte",
      energia: "Energia",
      fogo: "Fogo",
      frio: "Frio",
      necrotico: "Necrótico",
      perfuracao: "Perfuração",
      psiquico: "Psíquico",
      radiante: "Radiante",
      raio: "Raio",
      sonico: "Sônico",
      veneno: "Veneno",
    },
    // Dano FINAL: não é redutível (ignora Redução de Dano). Fica separado dos
    // tipos acima na escolha do dano a causar.
    finalDamageType: "final",
    finalDamageLabel: "Final",

    // Atributos usáveis como ATAQUE (rolagem do atacante).
    attackAttrs: {
      forca: "Força",
      agilidade: "Agilidade",
      vigor: "Vigor",
      mente: "Mente",
      percepcao: "Percepção",
      conjuracao: "Conjuração",
      bloqueio: "Bloqueio",
      esquiva: "Esquiva",
    },

    // Atributos usáveis como DEFESA (rolagem do alvo).
    defenseAttrs: {
      esquiva: "Esquiva",
      bloqueio: "Bloqueio",
      conjuracao: "Conjuração",
      forca: "Força",
      agilidade: "Agilidade",
      vigor: "Vigor",
      mente: "Mente",
      percepcao: "Percepção",
    },

    // Condições do Livro de Regras (Sessão 14: Combate). Cada uma tem um
    // rótulo, um ícone e uma descrição resumida do efeito.
    conditions: {
      abalado: {
        label: "Abalado",
        icon: "icons/svg/terror.svg",
        desc: "Sente medo de quem causou. Move-se para longe da fonte; não pode se aproximar nem atacá-la. Anula com Mente.",
      },
      agarrado: {
        label: "Agarrado",
        icon: "icons/svg/net.svg",
        desc: "Preso por outra criatura. Fica também Imobilizado e Indefeso. Anula com Força ou Agilidade.",
      },
      atordoado: {
        label: "Atordoado",
        icon: "icons/svg/daze.svg",
        desc: "Sem ciência dos arredores; não recebe ações no turno. Fica também Indefeso. Anula com Mente ou Vigor.",
      },
      caido: {
        label: "Caído",
        icon: "icons/svg/falling.svg",
        desc: "Deitado no chão. Perde 1D em todas as rolagens. Fica também Lento e Indefeso. Levanta usando o movimento.",
      },
      cobertura_parcial: {
        label: "Cobertura Parcial",
        icon: "icons/svg/shield.svg",
        desc: "Parte da linha de visão está bloqueada. Recebe +1D em rolagens de Esquiva e Bloqueio contra o ataque. Ex.: quina de parede, meio muro, tronco fino, criatura pequena.",
      },
      cobertura_completa: {
        label: "Cobertura Completa",
        icon: "icons/svg/castle.svg",
        desc: "A linha de visão está totalmente bloqueada: NÃO pode sofrer o ataque. Ex.: porta fechada, tronco largo, criatura média ou maior.",
      },
      cego: {
        label: "Cego",
        icon: "icons/svg/blind.svg",
        desc: "Sem visão; não escolhe alvos para atacar/conjurar. -1D em rolagens que exijam visão. Fica também Indefeso.",
      },
      dano_continuo: {
        label: "Dano Contínuo",
        icon: "icons/svg/blood.svg",
        desc: "Sofre 1 ponto de dano do tipo especificado no começo de cada turno.",
      },
      dominado: {
        label: "Dominado",
        icon: "icons/svg/eye.svg",
        desc: "Age conforme a vontade de quem dominou; não conjura magias nem usa poderes divinos. Fica também Pasmo. Anula com Mente.",
      },
      enfeiticado: {
        label: "Enfeitiçado",
        icon: "icons/svg/sun.svg",
        desc: "Considera quem enfeitiçou como amigo e o protege. Anula com Mente.",
      },
      enfraquecido: {
        label: "Enfraquecido",
        icon: "icons/svg/downgrade.svg",
        desc: "Causa apenas metade do dano final em ataques e magias. Anula com Mente ou Vigor.",
      },
      exausto: {
        label: "Exausto",
        icon: "icons/svg/unconscious.svg",
        desc: "-1D em todas as rolagens. Fica também Lento. Anula com Mente ou Vigor (não se vier da perda total de PM).",
      },
      imobilizado: {
        label: "Imobilizado",
        icon: "icons/svg/anchor.svg",
        desc: "Incapaz de se mover. Anula com Força ou Vigor.",
      },
      inconsciente: {
        label: "Inconsciente",
        icon: "icons/svg/sleep.svg",
        desc: "Não recebe ações nem realiza reações; fica Indefeso.",
      },
      indefeso: {
        label: "Indefeso",
        icon: "icons/svg/statue.svg",
        desc: "Atacantes têm vantagem. Não pode bloquear e tem -3 em Esquiva. Anula com Mente.",
      },
      intangivel: {
        label: "Intangível",
        icon: "icons/svg/aura.svg",
        desc: "Incorpóreo; recebe metade do dano final. Atravessa objetos. Imune a Lento e Imobilizado.",
      },
      invisivel: {
        label: "Invisível",
        icon: "icons/svg/invisible.svg",
        desc: "Não pode ser vista. Quem não a vê fica indefeso para ela. +1D contra ataques de quem não a vê e em furtividade.",
      },
      lento: {
        label: "Lento",
        icon: "icons/svg/clockwork.svg",
        desc: "Deslocamento reduzido à metade. Anula com Vigor.",
      },
      oculto: {
        label: "Oculto",
        icon: "icons/svg/cowled.svg",
        desc: "Está escondido de quem ataca. Quem não o vê tem o alvo com +1D em Esquiva e Bloqueio, mesmo ouvindo-o. Iniciar o combate oculto dá +4 na iniciativa.",
      },
      paralisado: {
        label: "Paralisado",
        icon: "icons/svg/paralysis.svg",
        desc: "Sem ações no começo do turno, mas com ciência total dos arredores. Fica também Indefeso. Anula com Vigor ou Força.",
      },
      pasmo: {
        label: "Pasmo",
        icon: "icons/svg/stoned.svg",
        desc: "Faz apenas uma ação por turno. Anula com Mente.",
      },
      vendo_invisivel: {
        label: "Vendo Invisível",
        icon: "icons/svg/eye.svg",
        desc: "Enxerga criaturas invisíveis: os alvos com Invisível não recebem o bônus de defesa contra os ataques deste personagem.",
      },
      vendo_oculto: {
        label: "Vendo Oculto",
        icon: "icons/svg/target.svg",
        desc: "Percebe criaturas ocultas: os alvos com Oculto não recebem o bônus de defesa contra os ataques deste personagem.",
      },
      surdo: {
        label: "Surdo",
        icon: "icons/svg/silenced.svg",
        desc: "Não pode ouvir. Perde 1D em rolagens de Conjuração e em rolagens que exijam audição. Salvo indicado, anula com Vigor antes do fim da cena.",
      },
      surpreso: {
        label: "Surpreso",
        icon: "icons/svg/hazard.svg",
        desc: "Ainda não agiu em combate. Ataques contra criaturas surpresas recebem 1D nas rolagens.",
      },
      telecinese: {
        label: "Telecinese",
        icon: "icons/svg/explosion.svg",
        desc: "Sob controle telecinético: não se move por conta própria. Quem o controla o reposiciona; o Mestre pode movê-lo. Sair do efeito devolve o movimento.",
      },
    },
  };

  // ---- Registro de folhas (sheets) ----
  // Foundry V13: foundry.applications.apps.DocumentSheetConfig
  const DSC = foundry.applications.apps.DocumentSheetConfig;

  // A ficha básica continua disponível, mas NÃO é mais a padrão: a "Ficha
  // Elegante" (registrada em ./sheets/ficha-elegante.mjs) é a padrão.
  DSC.registerSheet(Actor, "ligeia-rpg", LigeiaCharacterSheet, {
    types: ["personagem", "npc", "veiculo"],
    makeDefault: false,
    label: "Ligeia — Ficha de Personagem (clássica)",
  });

  // EQUIPAMENTO NO CHÃO: a ficha do objeto é a ficha do equipamento que ele
  // carrega, a mesma dos equipamentos nas fichas (ver objeto-sheet.mjs). É a
  // única registrada para "objeto", para nenhuma ficha de criatura abrir.
  DSC.registerSheet(Actor, "ligeia-rpg", LigeiaObjetoSheet, {
    types: ["objeto"],
    makeDefault: true,
    label: "Ligeia — Equipamento no chão (ficha do equipamento)",
  });

  // Folhas de Item
  DSC.registerSheet(Item, "ligeia-rpg", HabilidadeSheet, {
    types: ["habilidade"], makeDefault: true, label: "Ligeia — Habilidade",
  });
  DSC.registerSheet(Item, "ligeia-rpg", ComplicacaoSheet, {
    types: ["complicacao"], makeDefault: true, label: "Ligeia — Complicação",
  });
  DSC.registerSheet(Item, "ligeia-rpg", MagiaSheet, {
    types: ["magia"], makeDefault: true, label: "Ligeia — Magia",
  });
  DSC.registerSheet(Item, "ligeia-rpg", EquipamentoSheet, {
    types: ["equipamento"], makeDefault: true, label: "Ligeia — Equipamento",
  });
  DSC.registerSheet(Item, "ligeia-rpg", TracoSheet, {
    types: ["traco"], makeDefault: true, label: "Ligeia — Traço",
  });
  DSC.registerSheet(Item, "ligeia-rpg", DefinicaoSheet, {
    types: ["raca", "heranca", "vocacao", "organizacao", "carreira"],
    makeDefault: true, label: "Ligeia — Definição",
  });

  // ---- Helpers Handlebars ----
  // O volume é guardado de 0 a 1 e mostrado em porcentagem: ninguém pensa
  // em "0,65 de volume".
  Handlebars.registerHelper("animVolumePct", (v) => {
    const n = Number(v);
    return Math.round((Number.isFinite(n) ? n : 0) * 100);
  });
  Handlebars.registerHelper("eq", (a, b) => a === b);
  Handlebars.registerHelper("ne", (a, b) => a !== b);
  Handlebars.registerHelper("lt", (a, b) => a < b);
  Handlebars.registerHelper("gt", (a, b) => a > b);
  Handlebars.registerHelper("or", (...args) => {
    // Último argumento é o objeto de options do Handlebars
    return args.slice(0, -1).some(Boolean);
  });

  console.log("Ligeia RPG | Sistema inicializado (Fase 4: listas e XP)");
});

/* ------------------------------------------------------------------ */
/*  READY                                                              */
/* ------------------------------------------------------------------ */
Hooks.once("ready", function () {
  console.log("Ligeia RPG | Pronto");
  // Ativa as emanações (áreas/auras persistentes com disparo por turno).
  registerEmanationHooks();
  // Rolagens automáticas de fim de efeito no início do turno.
  registerTurnEffectHooks();
  registerBarrierHooks();
  // Efeitos de movimento: trava da Telecinese e receptor de pedidos ao Mestre.
  registerMovementHooks();
  registerMovementSocket();
  registerRollRequestSocket();
  // Relé: alterações em fichas de terceiros passam pelo Mestre.
  registerGmProxySocket();
  // Criaturas conjuradas com duração: saem da cena quando a duração acaba.
  registerSummonHooks();
  // Economia de ações (quando ligada): recuperação no turno e deslocamento.
  registerActionHooks();
  // Vincula fichas de token já existentes (uma vez, preservando os valores).
  migrateTokenLinks();
  // Acerta o tamanho dos tokens já colocados conforme a categoria atual.
  if (game.user.isGM) for (const a of game.actors ?? []) syncTokenSize(a);
});

/* ------------------------------------------------------------------ */
/*  Definições únicas: o personagem só pode ter UMA raça, UMA herança, */
/*  UMA vocação e UMA carreira. Organizações são livres.               */
/*  Ao tentar adicionar uma segunda do mesmo tipo, pergunta (Sim/Não)  */
/*  se deseja substituir. Não → mantém a atual e não adiciona.         */
/*  Sim → remove a atual e adiciona a nova.                            */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/*  ITENS QUE SE LIGAM SOZINHOS                                        */
/*  Um item com ativação automática acende quando a circunstância       */
/*  acontece (o PV caiu pela metade, a mana acabou, a condição entrou)  */
/*  e apaga quando ela passa, se assim estiver configurado. Só quem     */
/*  pode editar a ficha é que grava, e só uma vez por mudança.          */
/* ------------------------------------------------------------------ */
Hooks.on("updateActor", async function (actor, changes, options, userId) {
  if (game.user.id !== userId) return;
  if (!actor?.isOwner) return;
  // Só vale a pena conferir quando mudou algo que uma condição observa.
  const mexeu = foundry.utils.hasProperty(changes, "system.resources")
    || foundry.utils.hasProperty(changes, "system.conditions")
    || foundry.utils.hasProperty(changes, "system.attributes");
  if (!mexeu) return;
  try {
    for (const { item, ligar } of autoActivationChanges(actor)) {
      await item.update({ "system.active": ligar });
      ui.notifications?.info(`${item.name} ${ligar ? "se ativou" : "se desligou"} sozinho.`);
    }
  } catch (e) {
    console.warn("Ligeia | falha na ativação automática de item:", e);
  }
});

/* ------------------------------------------------------------------ */
/*  FICHA NOVA JÁ NASCE SEM A CAIXA DE ROLAGEM                         */
/*  A caixa de configuração antes de cada rolagem é útil para ajustar  */
/*  bônus e dados na hora, mas atrapalha quem rola direto. Toda ficha  */
/*  criada agora começa com "sem caixa" ligado; quem quiser a caixa    */
/*  desmarca na própria ficha, e as fichas que já existem ficam como   */
/*  estão.                                                             */
/* ------------------------------------------------------------------ */
Hooks.on("preCreateActor", function (actor, data, options, userId) {
  // Só mexe quando o valor não veio no dado de criação (duplicar uma ficha,
  // importar de compêndio ou colar JSON traz o que estava gravado lá).
  if (foundry.utils.hasProperty(data, "system.skipRollDialog")) return;
  actor.updateSource({ "system.skipRollDialog": true });
});

const UNIQUE_DEFINITION_TYPES = ["raca", "heranca", "vocacao", "carreira"];
const UNIQUE_DEFINITION_LABELS = { raca: "raça", heranca: "herança", vocacao: "vocação", carreira: "carreira" };

Hooks.on("preCreateItem", function (item, data, options, userId) {
  const parent = item.parent; // o Actor, se embutido
  if (!parent || parent.documentName !== "Actor") return;

  // Carreira só pode ser adicionada a um personagem de nível 6.
  if (item.type === "carreira" && parent.type === "personagem") {
    const level = Number(parent.system?.details?.level) || 1;
    if (level < 6) {
      ui.notifications?.warn(`Carreira só pode ser adicionada a personagens de nível 6 (${parent.name} está no nível ${level}).`);
      return false; // impede a criação
    }
  }

  if (!UNIQUE_DEFINITION_TYPES.includes(item.type)) return;
  // Se esta criação já foi autorizada pelo diálogo de substituição, deixa passar.
  if (options.ligeiaConfirmedReplace) return;

  const existing = parent.items.filter((i) => i.type === item.type);
  if (!existing.length) return; // não há conflito, criação normal

  // Já existe uma do mesmo tipo: CANCELA esta criação e abre o diálogo.
  // (preCreateItem é síncrono, então tratamos a confirmação fora dele.)
  const label = UNIQUE_DEFINITION_LABELS[item.type] || item.type;
  promptReplaceUniqueDefinition(parent, item, data, existing, label);
  return false; // impede a criação automática
});

/**
 * Abre uma caixa Sim/Não perguntando se o usuário quer substituir a
 * definição única atual (raça/herança/vocação/carreira). Se sim, remove a
 * antiga e cria a nova; se não, não faz nada.
 */
async function promptReplaceUniqueDefinition(actor, item, data, existing, label) {
  const currentName = existing[0]?.name || `(${label} atual)`;
  const newName = item.name || data?.name || `nova ${label}`;
  const DialogV2 = foundry.applications?.api?.DialogV2;

  let confirmed = false;
  try {
    if (DialogV2?.confirm) {
      confirmed = await DialogV2.confirm({
        window: { title: `Substituir ${label}?` },
        content: `<p>${actor.name} já tem a ${label} <strong>${currentName}</strong>.</p>
                  <p>Deseja substituí-la por <strong>${newName}</strong>?</p>`,
        yes: { label: "Sim, substituir" },
        no: { label: "Não, manter atual" },
        modal: true,
      });
    } else {
      // Rede de segurança: a caixa do ApplicationV1 pelo namespace (o global
      // avisa no console e some no V16). Sem ela, não substitui.
      const DialogAntigo = dialogoAntigo();
      confirmed = DialogAntigo ? await DialogAntigo.confirm({
        title: `Substituir ${label}?`,
        content: `<p>${actor.name} já tem a ${label} <strong>${currentName}</strong>.</p>
                  <p>Deseja substituí-la por <strong>${newName}</strong>?</p>`,
      }) : false;
    }
  } catch (e) {
    confirmed = false; // se o diálogo for fechado/cancelado, não substitui
  }

  if (!confirmed) {
    ui.notifications?.info(`${label.charAt(0).toUpperCase() + label.slice(1)} mantida: ${currentName}.`);
    return;
  }

  // Remove a(s) antiga(s) e cria a nova (autorizando a criação no hook).
  const ids = existing.map((i) => i.id).filter((id) => actor.items.has(id));
  if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
  const createData = foundry.utils.deepClone(data);
  await actor.createEmbeddedDocuments("Item", [createData], { ligeiaConfirmedReplace: true });
  ui.notifications?.info(`${label.charAt(0).toUpperCase() + label.slice(1)} substituída por ${newName}.`);
}

/* ------------------------------------------------------------------ */
/*  Preload de templates parciais                                      */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/*  SUBIR DE NÍVEL UMA HABILIDADE É UMA COMPRA                          */
/*                                                                      */
/*  Do Básico para o Avançado, e do Avançado para o Épico: custa a      */
/*  DIFERENÇA entre os dois, e essa diferença sai de um bolso escolhido */
/*  na hora, como no arraste. Um bolso só compra direto; nenhum avisa   */
/*  que o XP de progresso ficou negativo; desistir devolve o nível.     */
/* ------------------------------------------------------------------ */
Hooks.on("preUpdateItem", function (item, changes, options) {
  if (item?.type !== "habilidade") return;
  if (item.parent?.type !== "personagem") return;
  const novo = foundry.utils.getProperty(changes, "system.level");
  if (novo === undefined || novo === item.system?.level) return;
  options.ligeiaNivelAntes = item.system?.level || "B";
});

Hooks.on("updateItem", async function (item, changes, options, userId) {
  if (game.user.id !== userId) return;
  const antes = options.ligeiaNivelAntes;
  if (!antes) return;
  const actor = item.parent;
  if (actor?.documentName !== "Actor") return;

  const de = LEVEL_STEPS.indexOf(antes);
  const para = LEVEL_STEPS.indexOf(item.system?.level || "B");
  // Só a SUBIDA cobra. DESCER devolve, e devolve sozinho: o custo é a soma
  // dos degraus subidos, então tirar o Épico simplesmente deixa de contar o
  // degrau do Épico — e com ele sai exatamente o que ele custou, do bolso
  // que o pagou. Nada a fazer aqui.
  if (para <= de) return;

  const novos = LEVEL_STEPS.slice(de + 1, para + 1);
  const opcoes = xpSourceOptions(actor, item, { steps: novos });
  const deGraca = opcoes.length > 1 && opcoes.every((o) => o.total === 0);
  const quais = novos.map((l) => LEVEL_LABELS[l]).join(" e ");

  let bolso = "";
  if (deGraca || opcoes.length === 1) {
    bolso = opcoes[0].id;
    if (!deGraca) ui.notifications?.info(`${item.name} → ${quais}: pago com ${XP_SOURCES[bolso]}.`);
  } else if (opcoes.length > 1) {
    const { pedirFonteDeXp } = await import("./apps/roll-dialog.mjs");
    const escolhido = await pedirFonteDeXp(`${item.name} → ${quais}`, opcoes);
    if (escolhido === null) {
      // Desistiu: o nível volta ao que era, e nada é cobrado.
      await item.update({ "system.level": antes });
      return;
    }
    bolso = escolhido;
  } else {
    ui.notifications?.warn(
      `Nenhum XP dá conta de ${item.name} → ${quais} — a subida saiu do XP de progresso e ele ficou negativo.`,
    );
  }

  // Grava o bolso de cada degrau novo. Os degraus de baixo ficam como
  // estavam: quem pagou o Básico na criação continua tendo pago na criação.
  const update = {};
  for (const lv of novos) update[`system.xpSource${lv}`] = bolso;
  await item.update(update);
});

/* ------------------------------------------------------------------ */
/*  Sobrevida ao ativar (efeitos "tempHp")                             */
/*  Quando um item ativável é LIGADO, os efeitos "tempHp" válidos       */
/*  (habilitados e dentro do nível B/A/E) concedem sobrevida ao dono.   */
/*  Regra: sobrevida não acumula — fica o maior valor.                  */
/* ------------------------------------------------------------------ */
Hooks.on("preUpdateItem", function (item, changes, options) {
  const will = foundry.utils.getProperty(changes, "system.active");
  if (will === true && item.system?.active === false) options.ligeiaJustActivated = true;
  // CARIMBO DE ATIVAÇÃO: entra na mesma gravação que liga o item, para que a
  // pilha de visão e luz saiba quem foi ligado por último (helpers/vision.mjs).
  if (will === true) foundry.utils.setProperty(changes, "system.activeSince", Date.now());
  // DURAÇÃO LIGADO: o prazo começa ao LIGAR, por qualquer caminho (botão,
  // ativação automática, macro); desligar zera. Religar recomeça a conta.
  if (will === true && item.system?.active === false) {
    const prazo = prazoAoLigar(item);
    foundry.utils.setProperty(changes, "system.activeRemaining", prazo.activeRemaining);
    foundry.utils.setProperty(changes, "system.activeUntil", prazo.activeUntil);
  } else if (will === false && item.system?.active === true) {
    foundry.utils.setProperty(changes, "system.activeRemaining", 0);
    foundry.utils.setProperty(changes, "system.activeUntil", null);
  }
});

/* ------------------------------------------------------------------ */
/*  EFEITOS VISUAIS de habilidades ligadas/desligadas                  */
/*  Ao LIGAR: toca a animação do Automated Animations do item e, se ele */
/*  tiver um efeito visual persistente, prende-o ao token. Ao DESLIGAR: */
/*  o efeito persistente é encerrado.                                   */
/* ------------------------------------------------------------------ */
Hooks.on("updateItem", async function (item, changes, options, userId) {
  if (game.user.id !== userId) return;
  const mudou = foundry.utils.getProperty(changes, "system.active");
  if (mudou === undefined) return;
  const actor = item.parent;
  if (actor?.documentName !== "Actor") return;
  const nome = persistentFxName(`item-${item.id}`);
  // Efeitos marcados como ENCANTAR: ao ligar o item, escolhe-se o item a
  // encantar; ao desligar, o encantamento sai junto.
  const encEfeitos = (item.system?.effects || []).filter((e) => e?.enchant && e.enabled !== false);
  if (encEfeitos.length) {
    if (mudou === true) {
      const [alvo] = await pedirItemParaEncantar(actor, `${item.name} — encantar um item`) || [];
      if (alvo) {
        // Duração própria (vazia = enquanto este item estiver ligado, o de
        // sempre) e usos: configurados no próprio item, como na ação e no
        // efeito da ficha.
        const durPropria = String(item.system?.enchantDurMode || "");
        await applyEnchantment(alvo, {
          id: `item-${item.id}`,
          label: item.name,
          effects: encEfeitos,
          rounds: durPropria ? String(resolveEffectValue(item.system?.enchantDurRounds, actor)) : "0",
          durMode: durPropria || "rounds",
          uses: resolveEffectValue(item.system?.enchantUses, actor),
          spendOn: item.system?.enchantSpendOn,
          extraDamage: item.system?.enchantDamage,
          source: item.name,
        });
        ui.notifications?.info(`"${alvo.name}" encantado por ${item.name}.`);
      }
    } else {
      for (const outro of actor.items || []) await removeEnchantment(outro, `item-${item.id}`);
    }
  }

  if (mudou === true) {
    // UMA animação só: a puxada do item (ou o caminho digitado). Ela já vem
    // com tudo o que foi configurado no Automated Animations e fica no token
    // enquanto o item estiver ligado.
    await playEffectFx({ actor, fx: item.system, name: nome, item });
  } else {
    endEffectFx(nome);
    // Mesmo motivo do hook dos efeitos: o visual do AA é nomeado por token,
    // então reacendemos o que ainda vale depois de apagar.
    await resyncEffectFx(actor, visuaisAtivosDe(actor));
  }
  // Um efeito de EMANAÇÃO neste item acende (ou apaga) a aura dele.
  await resyncEffectAuras(actor);
});

Hooks.on("updateItem", async function (item, changes, options, userId) {
  if (!options.ligeiaJustActivated) return;
  if (game.user.id !== userId) return; // só quem fez a mudança aplica
  const actor = item.parent;
  if (actor?.documentName !== "Actor") return;

  let total = 0;
  for (const e of activeEffectsOf(item)) {
    if (e.type === "tempHp") total += resolveEffectValue(e.value, actor);
  }
  if (total <= 0) return;

  const res = await applyTempHpToActor(actor, total, { stack: false });
  if (!res.applied) return;
  const keptNote = res.kept ? ' <span class="lig-cond-note">(manteve a atual, maior)</span>' : "";
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: `<div class="ligeia-roll-flavor"><strong>${item.name}</strong> ativada — <span class="lig-atk-heal">Sobrevida: <strong>${total}</strong></span><div class="lig-heal-applied">Sobrevida atual: ${res.newTemp}${keptNote}</div></div>`,
  });
});

/* ------------------------------------------------------------------ */
/*  NÍVEL PELO XP DE PROGRESSO                                          */
/*                                                                      */
/*  O nível não se digita: ele sobe sozinho quando o XP de progresso    */
/*  cruza cada marca da tabela (100, 210, 330, 460, 600). Passado o     */
/*  último degrau o nível para, e o XP segue subindo sem teto.          */
/*                                                                      */
/*  O MESTRE pode corrigir o nível à mão; o jogador não. A correção do  */
/*  Mestre vale até o XP mudar de novo — é o XP que manda.              */
/* ------------------------------------------------------------------ */
Hooks.on("preUpdateActor", function (actor, changes, options, userId) {
  if (actor?.type !== "personagem") return; // NPCs passam do 6 e não têm XP
  const mexeuNoXp = foundry.utils.hasProperty(changes, "system.details.xp");
  const mexeuNoNivel = foundry.utils.hasProperty(changes, "system.details.level");
  if (!mexeuNoXp && !mexeuNoNivel) return;

  const xpFinal = mexeuNoXp
    ? foundry.utils.getProperty(changes, "system.details.xp")
    : actor.system?.details?.xp;
  const devido = levelForXp(xpFinal);

  const nivelAtual = Number(actor.system?.details?.level) || 1;
  const nivelPedido = mexeuNoNivel
    ? (Number(foundry.utils.getProperty(changes, "system.details.level")) || 1)
    : nivelAtual;
  // A ficha manda o formulário inteiro: o nível vir no envio não quer dizer
  // que alguém o tenha mexido. O que conta é o valor ter MUDADO.
  const mandouOutroNivel = mexeuNoNivel && nivelPedido !== nivelAtual;

  if (mexeuNoXp) {
    // O XP mandou: o nível acompanha. Só não acompanha se o Mestre estiver
    // corrigindo o nível no mesmo envio — aí o dele é que vale.
    if (mandouOutroNivel && game.user?.isGM) return;
    if (nivelAtual !== devido || mexeuNoNivel) {
      foundry.utils.setProperty(changes, "system.details.level", devido);
    }
    return;
  }

  // Só o nível mudou. Do Mestre, passa; de um jogador, não — o nível dele
  // vem do XP de progresso, e acertá-lo à mão é coisa do Mestre.
  if (mandouOutroNivel && !game.user?.isGM) {
    foundry.utils.setProperty(changes, "system.details.level", nivelAtual);
    ui.notifications?.warn("O nível vem do XP de progresso — quem o ajusta à mão é o Mestre.");
  }
});

/* ------------------------------------------------------------------ */
/*  Efeitos aplicados do tipo "Condição"                               */
/*  Marcam/desmarcam a condição escolhida enquanto o efeito existir,    */
/*  venha ele de uma ação ou da aba Efeitos & Condições.                */
/* ------------------------------------------------------------------ */
Hooks.on("preUpdateActor", function (actor, changes) {
  const nextFx = foundry.utils.getProperty(changes, "system.appliedEffects");
  if (!Array.isArray(nextFx)) return;

  // DURAÇÃO: o editor grava só "rounds". Acerta o contador "remaining" para
  // que a contagem siga o número informado: vazio/0 = permanente; um número
  // novo (ou menor que o que falta) reinicia a contagem por ele.
  for (const ae of nextFx) {
    const d = ae?.duration;
    if (!d) continue;
    const rounds = resolveEffectValue(d.rounds, actor);
    if (rounds <= 0) { d.remaining = 0; continue; }
    const rest = Number(d.remaining) || 0;
    if (rest <= 0 || rest > rounds) d.remaining = rounds;
  }
  const base = foundry.utils.getProperty(changes, "system.conditions") ?? actor.system?.conditions ?? [];
  const { conditions, changed } = syncConditionEffects(nextFx, actor.system?.appliedEffects || [], base);
  if (changed) foundry.utils.setProperty(changes, "system.conditions", conditions);
});

/* ------------------------------------------------------------------ */
/*  Efeito "Recuperar recurso (ao aplicar)" criado na ficha            */
/*  É instantâneo: recupera o recurso uma vez e sai da lista, igual ao  */
/*  que acontece quando vem de uma ação.                                */
/* ------------------------------------------------------------------ */
Hooks.on("updateActor", async function (actor, changes, options, userId) {
  if (game.user.id !== userId) return;
  if (options.ligeiaRestoreOp) return;
  if (!foundry.utils.hasProperty(changes, "system.appliedEffects")) return;

  const lista = actor.system?.appliedEffects || [];
  const instantaneos = lista.filter((ae) =>
    !ae?.disabled && (ae.effects || []).some((e) => e?.type === "restore" && e?.enabled !== false),
  );
  if (!instantaneos.length) return;

  const restantes = lista.filter((ae) => !instantaneos.includes(ae));
  const linhas = [];
  for (const ae of instantaneos) {
    for (const e of ae.effects || []) {
      if (e?.type !== "restore" || e?.enabled === false) continue;
      const recurso = ["hp", "mp", "heroic"].includes(e.target) ? e.target : "mp";
      const valor = resolveEffectValue(e.value, actor);
      const r = await applyHealingToActor(actor, valor, recurso);
      const curto = { hp: "PV", mp: "PM", heroic: "PH" }[recurso];
      linhas.push(`${ae.label || "Recuperação"}: +${r.gained ?? 0} ${curto}`);
    }
  }
  await actor.update({ "system.appliedEffects": restantes }, { ligeiaRestoreOp: true });
  if (linhas.length) {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="ligeia-roll-flavor"><strong>${actor.name}</strong> — <span class="lig-atk-heal">${linhas.join(" · ")}</span></div>`,
    });
  }
});

/* ------------------------------------------------------------------ */
/*  EFEITOS VISUAIS de efeitos aplicados (Efeitos & Condições)         */
/*  Um efeito com "efeito visual" preso ao token aparece quando ele é   */
/*  aplicado e some quando é removido, desligado ou expira.             */
/**
 * Lista tudo o que deve estar tocando num ator agora: os efeitos aplicados
 * ativos e os itens ligados que tenham visual.
 */
function visuaisAtivosDe(actor) {
  const temVisual = (o) => !!(o?.fxFile || (o?.fxAaConfig && Object.keys(o.fxAaConfig).length > 0));
  const lista = [];
  for (const ae of actor?.system?.appliedEffects || []) {
    if (!ae.disabled && ae.fxId && temVisual(ae)) {
      lista.push({ fx: ae, name: persistentFxName(ae.fxId) });
    }
  }
  for (const item of actor?.items || []) {
    if (item.system?.active && temVisual(item.system)) {
      lista.push({ fx: item.system, name: persistentFxName(`item-${item.id}`), item });
    }
  }
  return lista;
}

/* Cena carregada: põe os visuais no estado que as fichas pedem. Isto também
   derruba o que ficou preso de sessões anteriores — inclusive animações de
   versões do sistema que não sabiam encerrá-las. */
Hooks.on("canvasReady", async function () {
  // Só o Narrador faz a faxina, para os clientes não brigarem pela mesma
  // remoção; o Sequencer propaga o resultado.
  if (!game.user?.isGM) return;
  const vivos = new Set();
  for (const token of canvas?.tokens?.placeables || []) {
    const actor = token.actor;
    if (!actor) continue;
    const ativos = visuaisAtivosDe(actor);
    for (const v of ativos) vivos.add(v.name);
    await resyncEffectFx(actor, ativos);
    // As auras de efeito voltam com a cena (e as órfãs saem).
    await resyncEffectAuras(actor);
  }
  // Rede final: visuais nossos que não pertencem a nenhum token em cena.
  const n = limparFxOrfaos(vivos);
  if (n) console.log(`Ligeia RPG | ${n} visual(is) de efeito sem dono encerrado(s).`);
});

/* Item apagado do personagem: o visual que ele mantinha vai junto. */
Hooks.on("deleteItem", async function (item) {
  const actor = item?.parent;
  if (actor?.documentName !== "Actor") return;
  endEffectFx(persistentFxName(`item-${item.id}`));
  await resyncEffectFx(actor, visuaisAtivosDe(actor));
  // E a aura que um efeito dele projetava sai do mapa junto.
  await resyncEffectAuras(actor);
});

/* ------------------------------------------------------------------ */
Hooks.on("preUpdateActor", function (actor, changes, options) {
  if (!foundry.utils.hasProperty(changes, "system.appliedEffects")) return;
  // VÍNCULOS DE SUSTENTAÇÃO: guarda como estavam, para saber o que foi
  // largado — e desfazer o que cada um segurava.
  options.ligeiaSustainAntes = snapshotSustainLinks(actor);
  // TRANSFORMAÇÃO: o mesmo retrato, para saber quando a forma acabou.
  options.ligeiaTransformAntes = snapshotTransformLinks(actor);
  // CONCESSÕES: o mesmo retrato, para saber quais itens emprestados voltam.
  options.ligeiaGrantAntes = snapshotGrantLinks(actor);
  // Mesma foto, para as luzes de área que efeitos desta ficha seguram.
  options.ligeiaLuzAntes = snapshotAreaLightLinks(actor);
  options.ligeiaFxAntes = (actor.system?.appliedEffects || []).map((ae) => ({
    fxId: ae.fxId,
    fxFile: ae.fxFile,
    fxScale: ae.fxScale,
    // Sem isto, um efeito cuja animação veio do botão "puxar" não era
    // reconhecido como tendo visual, e a animação persistente nunca era
    // encerrada ao desligar/remover/expirar o efeito.
    temAnim: !!(ae.fxAaConfig && typeof ae.fxAaConfig === "object" && Object.keys(ae.fxAaConfig).length > 0),
    disabled: !!ae.disabled,
  }));
});

Hooks.on("updateActor", async function (actor, changes, options, userId) {
  if (game.user.id !== userId) return;
  // Efeito aplicado que CRIA EMANAÇÃO: entrou, saiu ou foi desligado, a
  // aura no mapa acompanha. Vale mesmo sem nenhum visual envolvido.
  if (foundry.utils.hasProperty(changes, "system.appliedEffects")) {
    await resyncEffectAuras(actor);
    // Vínculo largado (desligado, removido, expirado) solta o que segurava:
    // a área sai do mapa, a criatura some, o item se desliga.
    const largados = await syncSustainLinks(actor, options.ligeiaSustainAntes);
    if (largados.length) {
      ui.notifications?.info(`Sustentação encerrada: ${largados.join(", ")}.`);
    }
    // O efeito "Transformado" saiu da ficha: a forma acabou e o personagem
    // volta ao que era, com o token de antes.
    const voltaram = await syncTransformLinks(actor, options.ligeiaTransformAntes);
    if (voltaram.length) {
      ui.notifications?.info(`Transformação desfeita: ${voltaram.join(", ")} voltou ao normal.`);
    }
    // O efeito que EMPRESTAVA itens saiu: eles voltam com ele. Os
    // concedidos como permanentes ficam, porque nunca estiveram presos.
    await syncAreaLightLinks(actor, options.ligeiaLuzAntes);
    const devolvidos = await syncGrantLinks(actor, options.ligeiaGrantAntes);
    if (devolvidos.length) {
      ui.notifications?.info(`Saiu junto com o efeito: ${devolvidos.join(", ")}.`);
    }
  }
  if (!Array.isArray(options.ligeiaFxAntes)) return;
  const antes = new Map(options.ligeiaFxAntes.filter((e) => e.fxId).map((e) => [e.fxId, e]));
  const agora = new Map(
    (actor.system?.appliedEffects || []).filter((ae) => ae.fxId).map((ae) => [ae.fxId, ae]),
  );

  // Algum efeito COM visual saiu de cena (removido, desligado, expirado,
  // dispensado por rolagem)?
  let saiuAlgum = false;
  for (const [id, ae] of antes) {
    const atual = agora.get(id);
    const saiu = !atual || (atual.disabled && !ae.disabled);
    if (saiu && (ae.fxFile || ae.temAnim)) { saiuAlgum = true; break; }
  }

  // O Automated Animations dá um nome só por token, então não dá para apagar
  // o visual de um efeito sem apagar o dos outros: apagamos todos os nossos
  // naquele token e reacendemos os que continuam valendo.
  if (saiuAlgum) {
    await resyncEffectFx(actor, visuaisAtivosDe(actor));
    return;
  }

  // Ninguém saiu: só acende o que entrou ou foi reativado.
  for (const [id, ae] of agora) {
    const anterior = antes.get(id);
    const entrou = !anterior || (anterior.disabled && !ae.disabled);
    const temVisual = !!(ae.fxFile || (ae.fxAaConfig && Object.keys(ae.fxAaConfig).length > 0));
    if (temVisual && !ae.disabled && entrou) {
      playEffectFx({ actor, fx: ae, name: persistentFxName(id) });
    }
  }
});

Hooks.once("setup", async function () {
  const partials = [
    "systems/ligeia-rpg/templates/item/partials/header.hbs",
    "systems/ligeia-rpg/templates/item/partials/mode.hbs",
    "systems/ligeia-rpg/templates/item/partials/effects.hbs",
    "systems/ligeia-rpg/templates/apps/escalonamento.hbs",
    "systems/ligeia-rpg/templates/item/partials/costs.hbs",
    "systems/ligeia-rpg/templates/item/partials/action.hbs",
    "systems/ligeia-rpg/templates/actor/partials/item-effects-inline.hbs",
    "systems/ligeia-rpg/templates/actor/partials/item-actions.hbs",
  ];
  // V13 expõe loadTemplates em foundry.applications.handlebars
  const loader =
    foundry.applications?.handlebars?.loadTemplates ||
    globalThis.loadTemplates;
  if (loader) await loader(partials);
});
