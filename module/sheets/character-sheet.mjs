/**
 * Ficha de Personagem do Ligeia — Foundry V13 (ApplicationV2).
 */
import { rollLigeia, postRollToChat, rollItemAction, resolveAttr, rerollFor, critFor, hasAutoCrit, spendItemCosts, applyDamageToActor, applyHealingToActor, actorRollData,
         adjacencyMods } from "../helpers/dice.mjs";
import { rollSingleEndEffect } from "../helpers/turn-effects.mjs";
import { promptRollConfig, shouldPromptRoll, currentTargetActors, pedirFonteDeXp } from "../apps/roll-dialog.mjs";
import { requestRollConfig } from "../helpers/roll-request.mjs";
import { placeTemplateForAction, scheduleTransientCleanup } from "../helpers/template.mjs";
import { classeDeArquivos } from "../helpers/compat.mjs";
import { computeXpSpent, computeXpGained, xpPools, xpSourceOptions, xpSourceLabel,
         XP_SOURCES, nextLevelAt, heritageCost } from "../helpers/xp.mjs";
import { purseOf, itemPriceInCopper, spendCopper, copperLabel, coinLabel,
         COIN_KINDS, COIN_LABELS } from "../helpers/coins.mjs";
import { performRest, performMedicalCare, DEATH_HP } from "../helpers/wounds.mjs";
import { effectIsActive, availableActionsOf, resolveEffectValue, entrarUmEscalonado, WORD_TARGET_PREFIX, tipagensComoAlvos,
         activationLevelChoices, activationLevelOf, LEVELED_TYPES,
         chainTargetKeys, actionShowsInSheet, defesasComoAlvos, resistenciasComoAlvos,
         tiposDeCriaturaComoAlvos, CREATURE_TARGET_PREFIX, ADJACENCY_TYPES,
         ITEM_TARGET_PREFIX, WEAPON_ANY_TARGET, WEAPON_TAG_PREFIX,
         splitTargetArg, mergeTargetArg, tipagensConhecidas, acoesComoAlvos,
         EMANATION_TARGET_PREFIX, FX_POLARITIES, FX_NATURES,
         DURATION_MODES, durationLeftLabel } from "../helpers/effects.mjs";

import { createSustainLink, isSustainLink } from "../helpers/sustain.mjs";
import { actionEconomyOn, spendActions, refundActions, restoreActions, actionPoolFor, poolEntries,
         conditionActionLimits, ACTION_TYPES } from "../helpers/actions.mjs";
import { artRowsFor, tokenArtFor, healthPercent } from "../helpers/token-art.mjs";
import { visionModeChoices, lightAnimChoices, visionModeLabel } from "../helpers/vision.mjs";
import { enriquecerEfeitos, contextoDoEditor } from "../helpers/effect-ui.mjs";
import { pedirItemParaEncantar, applyEnchantment, removeEnchantment } from "../helpers/enchant.mjs";
import { theatreRowsFor, theatreActive } from "../helpers/theatre-art.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

export class LigeiaCharacterSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["ligeia", "sheet", "actor", "personagem"],
    position: { width: 860, height: 760 },
    window: { resizable: true },
    actions: {
      rollAttribute: LigeiaCharacterSheet.#onRollAttribute,
      rollSecondary: LigeiaCharacterSheet.#onRollSecondary,
      itemEdit: LigeiaCharacterSheet.#onItemEdit,
      itemDelete: LigeiaCharacterSheet.#onItemDelete,
      itemDrop: LigeiaCharacterSheet.#onItemDrop,
      itemToggle: LigeiaCharacterSheet.#onItemToggle,
      effectToggle: LigeiaCharacterSheet.#onEffectToggle,
      conditionToggle: LigeiaCharacterSheet.#onConditionToggle,
      spendAction: LigeiaCharacterSheet.#onSpendAction,
      restoreActions: LigeiaCharacterSheet.#onRestoreActions,
      addAppliedEffect: LigeiaCharacterSheet.#onAddAppliedEffect,
      removeAppliedEffect: LigeiaCharacterSheet.#onRemoveAppliedEffect,
      addEscEffect: LigeiaCharacterSheet.#onAddEscEffect,
      removeEscEffect: LigeiaCharacterSheet.#onRemoveEscEffect,
      openEscEffect: LigeiaCharacterSheet.#onOpenEscEffect,
      toggleAppliedEffect: LigeiaCharacterSheet.#onToggleAppliedEffect,
      tickAppliedEffect: LigeiaCharacterSheet.#onTickAppliedEffect,
      rollEndEffect: LigeiaCharacterSheet.#onRollEndEffect,
      itemRoll: LigeiaCharacterSheet.#onItemRoll,
      editImage: LigeiaCharacterSheet.#onEditImage,
      itemCreate: LigeiaCharacterSheet.#onItemCreate,
      showRollVars: LigeiaCharacterSheet.#onShowRollVars,
      rest: LigeiaCharacterSheet.#onRest,
      medicalCare: LigeiaCharacterSheet.#onMedicalCare,
      pullEffectAnim: LigeiaCharacterSheet.#onPullEffectAnim,
      enchantItem: LigeiaCharacterSheet.#onEnchantItem,
      unenchantItem: LigeiaCharacterSheet.#onUnenchantItem,
      clearEffectAnim: LigeiaCharacterSheet.#onClearEffectAnim,
    },
    form: {
      submitOnChange: true,
      closeOnSubmit: false,
    },
    dragDrop: [{ dragSelector: ".lig-item-entry", dropSelector: null }],
  };

  /** @override */
  static PARTS = {
    body: {
      template: "systems/ligeia-rpg/templates/actor/personagem.hbs",
      // Preserva a rolagem do CORPO da ficha entre re-renders ("" = raiz).
      scrollable: [""],
    },
  };

  /** Seletores internos cuja rolagem também deve sobreviver ao re-render.
   *  O `scrollable` nativo só preserva o PRIMEIRO elemento de cada seletor,
   *  então listas repetidas (grupos de itens) são tratadas por índice. */
  static #INNER_SCROLL_SELECTORS = [".lig-item-group", ".lig-defs-grid", ".lig-tab-panel", ".lig-rendered"];

  /** @override Captura a rolagem das listas internas antes do re-render. */
  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState(partId, newElement, priorElement, state);
    state.ligScroll = [];
    for (const sel of LigeiaCharacterSheet.#INNER_SCROLL_SELECTORS) {
      priorElement.querySelectorAll(sel).forEach((el, i) => {
        if (el.scrollTop || el.scrollLeft) state.ligScroll.push([sel, i, el.scrollTop, el.scrollLeft]);
      });
    }
  }

  /** @override Restaura a rolagem das listas internas após o re-render. */
  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState(partId, newElement, priorElement, state);
    for (const [sel, i, top, left] of state.ligScroll ?? []) {
      const el = newElement.querySelectorAll(sel)[i];
      if (el) {
        el.scrollTop = top;
        el.scrollLeft = left;
      }
    }
  }

  // Evita corrida: durante add/remove programático de appliedEffects, não
  // reconstrói o array a partir do form.
  #fxOpInProgress = false;

  // Ids dos efeitos aplicados NA ORDEM EM QUE A FICHA FOI DESENHADA. O
  // formulário identifica cada efeito pela posição; se a lista mudar antes
  // da gravação, é por estes ids que a mesclagem reencontra o efeito certo.
  #renderedFxIds = [];

  /**
   * Reconstrói system.appliedEffects (array) a partir do form e protege-o
   * contra ser apagado quando uma operação programática está em curso.
   */
  _prepareSubmitData(event, form, formData, updateData) {
    let submitData;
    try {
      submitData = super._prepareSubmitData(event, form, formData, updateData);
    } catch (e) {
      submitData = foundry.utils.expandObject(formData?.object ?? {});
    }
    if (!submitData || typeof submitData !== "object") {
      submitData = foundry.utils.expandObject(formData?.object ?? {});
    }
    const sys = submitData.system;
    if (sys && typeof sys === "object") {
      if (this.#fxOpInProgress) {
        delete sys.appliedEffects;
        return submitData;
      }
      const hasFx = form?.querySelector?.('[name^="system.appliedEffects."]');
      if (hasFx) {
        if (sys.appliedEffects && !Array.isArray(sys.appliedEffects) && typeof sys.appliedEffects === "object") {
          sys.appliedEffects = Object.keys(sys.appliedEffects)
            .sort((a, b) => Number(a) - Number(b))
            .map((k) => sys.appliedEffects[k]);
        }
        if (Array.isArray(sys.appliedEffects)) {
          sys.appliedEffects = sys.appliedEffects.filter((v) => v !== undefined && v !== null);
          for (const ae of sys.appliedEffects) {
            if (ae && ae.effects && !Array.isArray(ae.effects) && typeof ae.effects === "object") {
              ae.effects = Object.keys(ae.effects).sort((a, b) => Number(a) - Number(b)).map((k) => ae.effects[k]);
            }
          }
          // Alvos com argumento: o seletor manda o prefixo, o campo o texto.
          for (const ae of sys.appliedEffects) {
            for (const e of (Array.isArray(ae?.effects) ? ae.effects : [])) mergeTargetArg(e, "target");
          }
          sys.appliedEffects = this.#mergeAppliedEffects(sys.appliedEffects);
        }
      } else {
        delete sys.appliedEffects;
      }
    }
    return submitData;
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
   * @param {Array<object>} doForm
   * @returns {Array<object>}
   */
  #mergeAppliedEffects(doForm) {
    const guardados = this.document.system?.appliedEffects || [];
    // O formulário identifica cada efeito pela POSIÇÃO. Se a lista tiver
    // mudado entre o desenho da ficha e a gravação (o Mestre aplicou um
    // efeito no meio, por exemplo), a posição aponta para outro efeito e a
    // mesclagem misturaria campos de dois. O id guardado resolve: quando a
    // ficha desenhada trazia um, a mesclagem procura por ele primeiro.
    const porId = new Map(guardados.filter((ae) => ae?.fxId).map((ae) => [ae.fxId, ae]));
    const idsNoForm = this.#renderedFxIds || [];
    return doForm.map((novo, i) => {
      const idEsperado = idsNoForm[i];
      const velho = (idEsperado && porId.get(idEsperado)) || guardados[i];
      if (!velho) return novo;                    // efeito novo: nada a preservar
      // A posição aponta para OUTRO efeito e não há id para reencontrar o
      // certo: é mais seguro não mesclar do que misturar dois efeitos.
      if (idEsperado && velho.fxId && velho.fxId !== idEsperado) return novo;
      const base = foundry.utils.deepClone(velho.toObject?.() ?? velho);

      // Os modificadores: o form traz só o primeiro; os demais ficam.
      const efeitosVelhos = Array.isArray(base.effects) ? base.effects : [];
      const efeitosNovos = Array.isArray(novo.effects) ? novo.effects : [];
      const efeitos = efeitosVelhos.map((e, j) =>
        (efeitosNovos[j] ? foundry.utils.mergeObject(e, efeitosNovos[j], { inplace: false }) : e),
      );
      for (let j = efeitosVelhos.length; j < efeitosNovos.length; j++) efeitos.push(efeitosNovos[j]);

      const semEfeitos = { ...novo };
      delete semEfeitos.effects;
      const juntado = foundry.utils.mergeObject(base, semEfeitos, { inplace: false });
      juntado.effects = efeitos;
      return juntado;
    });
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const sys = actor.system;

    context.actor = actor;
    context.system = sys;
    context.isGM = game.user.isGM;
    // Limite inferior dos PV (morte), usado no campo de PV das fichas.
    context.deathHp = DEATH_HP;
    // Categoria de tamanho atual (exibida junto dos demais dados).
    // Veículos não usam categorias de tamanho.
    context.size = (sys.size && !sys.size.disabled) ? sys.size : null;
    context.editable = this.isEditable;
    // NPCs e veículos usam exatamente a mesma ficha, mas sem NADA de XP.
    context.isVehicle = actor.type === "veiculo";
    context.isNpc = actor.type === "npc" || context.isVehicle;
    // Carreira: personagens só no nível 6; NPCs não têm a restrição.
    context.canAddCareer = context.isNpc || (Number(sys.details?.level) || 1) >= 6;

    // ---- Aba "Tokens e Teatro": arte do token por faixa de ferimento ----
    // Cada linha já traz a imagem que a faixa usaria de verdade (depois da
    // cascata) e de onde ela veio, para o campo vazio não parecer quebrado.
    context.tokenArtRows = artRowsFor(actor);
    context.tokenArtCurrent = tokenArtFor(actor);
    context.tokenArtPercent = Math.round(healthPercent(actor));
    // Retratos do Theatre Inserts: a seção só existe com o módulo ativo.
    context.theatreActive = theatreActive();
    context.theatreArtRows = context.theatreActive ? theatreRowsFor(actor) : [];

    // Enriquece campos HTML para exibição
    context.enriched = {
      personality: await foundry.applications.ux.TextEditor.implementation.enrichHTML(
        sys.details.personality || "",
        { secrets: actor.isOwner },
      ),
      notes: await foundry.applications.ux.TextEditor.implementation.enrichHTML(
        sys.details.notes || "",
        { secrets: actor.isOwner },
      ),
    };

    // Labels dos atributos
    context.attrLabels = {
      forca: "Força",
      agilidade: "Agilidade",
      vigor: "Vigor",
      mente: "Mente",
      percepcao: "Percepção",
    };

    // Agrupa itens embutidos por tipo
    const groups = {
      habilidade: [],
      complicacao: [],
      magia: [],
      equipamento: [],
      traco: [],
      raca: [],
      heranca: [],
      vocacao: [],
      organizacao: [],
      carreira: [],
    };
    for (const item of actor.items) {
      if (groups[item.type]) groups[item.type].push(item);
    }
    context.itemGroups = groups;

    // NÍVEL DE ATIVAÇÃO: para habilidades e complicações com mais de um
    // nível disponível, a ficha mostra um seletor. Quem tem a habilidade só
    // no Básico não tem o que escolher, então o seletor nem aparece.
    context.activationLevels = {};
    for (const item of actor.items) {
      const opcoes = activationLevelChoices(item);
      if (opcoes.length > 1) context.activationLevels[item.id] = opcoes;
    }

    // TIPOS DE CRIATURA para o seletor da linha de identidade.
    context.creatureTypes = CONFIG.LIGEIA?.creatureTypes || {};

    // Condições: monta a lista completa (do CONFIG) marcando as ativas no ator.
    const activeConds = sys.conditions || [];
    const condDefs = CONFIG.LIGEIA?.conditions || {};
    context.conditions = Object.entries(condDefs).map(([id, def]) => ({
      id,
      label: def.label,
      icon: def.icon,
      desc: def.desc,
      active: activeConds.includes(id),
    }));
    context.activeConditionCount = activeConds.length;

    // Efeitos aplicados na ficha (buffs/debuffs), enriquecidos para exibição.
    // Cada efeito recebe os alvos contextuais (como nos efeitos de habilidade).
    const fxTypeLabels = {
      dice: "Dados", rollDice: "Dados (rolagem)", bonus: "Bônus", stat: "Modificar", set: "Definir",
      attr: "Atributo", damage: "Dano", rd: "Red. Dano", vuln: "Vulnerab.", reroll1: "Rerrola 1", reroll6: "Rerrola 6",
      crit: "Crít. apr.", fumble: "Falha pior.", info: "Info",
      autocrit: "Crít. autom.", immune: "Imunidade", action: "Ações", emanation: "Emanação",
    };
    const rollTargets = {
      all: "Todas as rolagens",
      forca: "Força", agilidade: "Agilidade", vigor: "Vigor", mente: "Mente",
      percepcao: "Percepção", conjuracao: "Conjuração",
      esquiva: "Esquiva", bloqueio: "Bloqueio", iniciativa: "Iniciativa",
      // Ataque/defesa: além das versões "(qualquer)", as variantes que só
      // valem conforme a ação seja corpo a corpo ou à distância.
      attack: "Ataque (qualquer)",
      attackMelee: "Ataque (corpo a corpo)", attackRanged: "Ataque (à distância)",
      // Defesa por origem do ataque e por atributo que defende.
      ...defesasComoAlvos(),
      // Resistir a efeitos de uma condição.
      ...resistenciasComoAlvos(),
      // Um ITEM da ficha: toda ação dele recebe o bônus.
      [ITEM_TARGET_PREFIX]: "Item desta ficha (digite o nome)",
      // Conjuração restrita a uma palavra arcana: vale só para as magias que
      // tenham aquela palavra, e acumula quando a magia tem mais de uma.
      ...(CONFIG.LIGEIA?.arcaneWords || []).reduce((acc, w) => {
        acc[`${WORD_TARGET_PREFIX}${w}`] = `Conjuração — ${w.charAt(0).toUpperCase() + w.slice(1)}`;
        return acc;
      }, {}),
      // Tipagem de arma: vale só para as armas que carregam a tipagem.
      ...tipagensComoAlvos(),
      // Tipo de criatura: vale CONTRA quem é daquele tipo.
      ...tiposDeCriaturaComoAlvos(),
    };
    const statTargets = { hp: "PV máximo", mp: "PM máximo", heroic: "Pontos Heroicos máx.", deslocamento: "Deslocamento" };
    const setTargets = {
      forca: "Força", agilidade: "Agilidade", vigor: "Vigor", mente: "Mente", percepcao: "Percepção",
      bloqueio: "Bloqueio", esquiva: "Esquiva", conjuracao: "Conjuração", iniciativa: "Iniciativa", deslocamento: "Deslocamento",
    };
    context.weaponTagSuggestions = tipagensConhecidas();
    // CLASSIFICAÇÃO dos efeitos (polaridade × natureza), lida pelas
    // dissipações para saber o que podem anular.
    context.durationModes = DURATION_MODES;
    // O partial do escalonamento lê as mesmas listas que a ficha de item:
    // tipos, condicional, tipos de dano. Vêm prontas da peça compartilhada.
    Object.assign(context, contextoDoEditor());
    context.fxPolarities = FX_POLARITIES;
    context.fxNatures = FX_NATURES;
    // ECONOMIA DE AÇÕES: o painel da rodada só existe com a mecânica ligada.
    context.actionEconomy = actionEconomyOn();
    if (context.actionEconomy) {
      const pool = actionPoolFor(this.document);
      context.actionPool = poolEntries(pool);
      context.actionCap = pool.cap ? { ...pool.cap, motivosTexto: pool.cap.motivos.join(", ") } : null;
      context.canRunFree = this.document.system?.actionMods?.run === true;
      // Condições como Atordoado, Imobilizado ou Pasmo apertam as ações:
      // dizer QUAIS evita o "por que não consigo usar isso?".
      context.actionLimits = conditionActionLimits(this.document).motivos.join(", ");
    }
    const dmgTargets = { all: "Qualquer", ...(CONFIG.LIGEIA?.damageTypes || {}) };
    // IMUNIDADE: a que se é imune (dano, condição, circunstância, item).
    const immuneTargets = {
      ...Object.fromEntries(Object.entries(CONFIG.LIGEIA?.damageTypes || {})
        .map(([id, l]) => [`dano:${id}`, `Dano — ${l}`])),
      ...Object.fromEntries(Object.entries(CONFIG.LIGEIA?.conditions || {})
        .map(([id, d]) => [`condicao:${id}`, `Condição — ${d.label || id}`])),
      "efeito:": "Circunstância (digite o nome do efeito)",
      "item:": "Item (digite o nome)",
    };
    // Listas dos campos de dano contínuo / regeneração por rodada.
    context.damageTypeChoices = { ...(CONFIG.LIGEIA?.damageTypes || {}) };
    context.tickResourceChoices = { hp: "PV", mp: "PM", heroic: "PH" };
    // Condições disponíveis como alvo do efeito do tipo "Condição".
    const condTargets = Object.fromEntries(
      Object.entries(CONFIG.LIGEIA?.conditions || {}).map(([id, d]) => [id, d.label || id]),
    );
    // Efeito de tamanho: mover categorias ou fixar uma delas
    const sizeDefs = CONFIG.LIGEIA?.sizes || {};
    const sizeTargets = {
      shift: "Aumentar/Diminuir categorias (usa o valor)",
      ...Object.fromEntries(
        Object.entries(sizeDefs).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0)).map(([id, d]) => [id, d.label || id]),
      ),
    };
    // `fx` deixa a lista depender da linha: ver o mesmo ponto na ficha do item.
    const targetsFor = (type, fx = null) => {
      switch (type) {
        // Os três de adjacência miram as mesmas rolagens que um bônus comum.
        case "adjAlliesFoe": case "adjAlliesSelf": case "adjEnemiesSelf":
        case "bonus": case "attr": case "dice": case "rollDice": case "reroll1": case "reroll6": case "crit": case "fumble":
        case "autocrit": return rollTargets;
        case "immune": return immuneTargets;
        case "action": return acoesComoAlvos();
        case "emanation": return { [EMANATION_TARGET_PREFIX]: "Aura (digite a ação que ela dispara)" };
        case "stat": return statTargets;
        case "set": return setTargets;
        // Dano por tipo, por tipagem de arma OU contra um tipo de criatura
        // (ver item-sheets.mjs).
        case "damage": return { ...dmgTargets, ...tipagensComoAlvos(), ...tiposDeCriaturaComoAlvos() };
        case "rd": case "vuln": return dmgTargets;
        case "condition": return condTargets;
        case "size": return sizeTargets;
        case "restore": return {
          hp: "Vida (PV)", mp: "Mana (PM)", heroic: "Pontos Heroicos",
          // Recuperar AÇÃO devolve o que já foi gasto no turno. Para GANHAR
          // ação a mais por rodada, o tipo é "Ações por rodada".
          standard: "Ação padrão (devolver)", movement: "Ação de movimento (devolver)",
          simple: "Ação simples (devolver)", reaction: "Reação (devolver)",
        };
        // Filtro de área forçado: enquanto o efeito durar, TODAS as áreas e
        // auras do dono passam a pegar só um lado.
        case "areaFilter": return { enemies: "Só inimigos", allies: "Só aliados" };
        // Modo de visão e animação de luz saem do que o mundo registrou.
        case "vision": return visionModeChoices();
        case "visionBlock": return visionModeChoices({ keep: false });
        case "light": return lightAnimChoices({ dark: !!fx?.lightDark });
        // "Item aplicado" não tem alvo: o efeito só segura os itens que
        // a ação pôs na ficha, e quem os lista é o próprio efeito.
        case "granted": return { all: "—" };
        // Nem o empurrão: ele tira o alvo da área, e o valor é a folga.
        case "pushOut": return { all: "—" };
        default: return rollTargets;
      }
    };
    this.#renderedFxIds = (sys.appliedEffects || []).map((ae) => ae?.fxId || "");
    context.appliedEffects = (sys.appliedEffects || []).map((ae, idx) => {
      const e0 = (ae.effects && ae.effects[0]) || {};
      const type0 = e0.type || "bonus";
      const escCtx = `e${idx}`;
      return {
        ...ae,
        index: idx,
        escalationBase: `system.appliedEffects.${idx}.escalation`,
        escalationCtx: escCtx,
        // Sempre recolhidas: a linha mostra o resumo, a canetinha e o
        // xis, e quem edita é a modal (apps/escalation-dialog.mjs).
        escalationView: enriquecerEfeitos(ae.escalation || [], null, { abertos: new Set() }),
        fx0: e0,
        fx0Type: type0,
        fx0TargetChoices: targetsFor(type0, e0),
        fx0IsLight: type0 === "light",
        fx0IsItemTarget: String(e0.target || "").startsWith("item:"),
        // Alvos com argumento digitado (tipagem de arma, item, circunstância).
        ...(() => {
          const { prefixo, arg } = splitTargetArg(e0?.target);
          const pref = prefixo || (e0?.target === WEAPON_ANY_TARGET ? WEAPON_TAG_PREFIX : "");
          const dicas = {
            [WEAPON_TAG_PREFIX]: ["vazio = qualquer tipagem", "Vazio vale para qualquer arma tipada; escreva a tipagem para restringir."],
            [ITEM_TARGET_PREFIX]: ["nome do item", "Nome do item na ficha. Toda ação dele recebe este efeito."],
            "efeito:": ["nome do efeito", "Casa por trecho do nome, sem acento nem maiúscula."],
            // O campo da linhagem só aparece nos alvos de criatura, e o
            // prefixo é "criatura:<tipo>:" — um por tipo.
            ...Object.fromEntries(Object.keys(CONFIG.LIGEIA?.creatureTypes || {})
              .map((t) => [`${CREATURE_TARGET_PREFIX}${t}:`, ["raça ou herança (vazio = qualquer)", "Só vale contra quem tiver esta RAÇA ou HERANÇA — um humanoide é sempre humanoide de alguma coisa. Arraste a raça ou a herança para este campo, ou escreva o nome. Vazio vale para o tipo inteiro."]])),
            [EMANATION_TARGET_PREFIX]: ["ação que a aura dispara", "Nome da ação que a aura refaz a cada turno em quem estiver dentro — \"Item — Ação\" ou só a ação. Vazio = a aura é só o círculo no mapa. O VALOR do efeito é o raio, em metros."],
          };
          const [hint, title] = dicas[pref] || ["", ""];
          return { fx0TargetSel: pref || e0?.target, fx0ArgPrefix: pref, fx0Arg: arg, fx0ArgHint: hint, fx0ArgTitle: title };
        })(),
        fx0IsReroll: type0 === "reroll1" || type0 === "reroll6",
        fx0IsVuln: type0 === "vuln",
        // Os de adjacência ganham o campo "a cada quantos".
        fx0IsAdjacency: ADJACENCY_TYPES.has(type0),
        // Nome do item que este efeito encantou (para mostrar na ficha).
        enchantItemName: ae.enchantItemId ? (actor.items.get(ae.enchantItemId)?.name || "") : "",
        // VÍNCULO DE SUSTENTAÇÃO: este efeito não modifica nada — ele segura
        // uma coisa de pé pagando uma ação por rodada. Desligá-lo larga a
        // coisa, e é isso que a nota na ficha explica.
        // Cena e permanente não têm número a preencher; as de tempo mostram
        // quanto falta no relógio do mundo.
        durationSemNumero: ae.duration?.mode === "scene" || ae.duration?.mode === "permanent",
        durationRestante: durationLeftLabel(ae.duration),
        isSustain: isSustainLink(ae),
        sustainNote: isSustainLink(ae)
          ? `Custa ${ACTION_TYPES[ae.sustain.action]?.label || ae.sustain.action} por rodada. ${
            { item: "Soltar desliga o item.", template: "Soltar tira a área do mapa.",
              summon: "Soltar dispensa a criatura (sai da cena e da iniciativa).",
              effect: `Soltar tira o efeito de ${
                (ae.sustain.targets || []).length > 1
                  ? `todos os ${ae.sustain.targets.length} alvos` : "quem o recebeu"
              }.` }[ae.sustain.kind] || "Soltar encerra a sustentação."
          }`
          : "",
        fx0NoValue: false,
        summary: [
          (ae.effects || [])
            .map((e) => {
              const sign = (Number(e.value) || 0) >= 0 ? "+" : "";
              const kind = e.type === "dice" ? "D" : "";
              if (e.type === "reroll1") return `Rerrola 1 (${e.rerollAll ? "todos" : e.value})`;
              if (e.type === "reroll6") return `Rerrola 6 (${e.rerollAll ? "todos" : e.value})`;
              if (e.type === "crit") return `Crítico ≥${12 - (Number(e.value) || 0)}`;
              if (e.type === "fumble") return `Falha ≤${2 + (Number(e.value) || 0)}`;
              if (e.type === "areaFilter") return `Áreas: ${e.target === "allies" ? "só aliados" : "só inimigos"}`;
              if (e.type === "vision") {
                const alc = e.value === "" || e.value === null || e.value === undefined ? "" : `${e.value}m`;
                const modo = e.target && e.target !== "keep" ? visionModeLabel(e.target) : "";
                return ["Visão", modo, alc].filter(Boolean).join(" · ");
              }
              if (e.type === "light") return `Luz ${e.value || 0}m`;
              if (e.type === "visionBlock") return `Sem ${visionModeLabel(e.target)}`;
              return `${fxTypeLabels[e.type] || e.type} ${sign}${e.value}${kind} ${e.target || ""}`.trim();
            })
            .join(", "),
          // Etiquetas extras: barreira (sobrevida vinculada) e regeneração
          (Number(ae.tempHp) || 0) > 0 ? `Barreira ${ae.tempHp}` : "",
          resolveEffectValue(ae.tickDamage?.amount, actor) > 0
            ? `Dano ${ae.tickDamage.amount} ${({ hp: "PV", mp: "PM", heroic: "PH" })[ae.tickDamage.resource || "hp"]}/rodada`
            : "",
          resolveEffectValue(ae.tickHeal?.amount, actor) > 0
            ? `Regen +${ae.tickHeal.amount} ${({ hp: "PV", mp: "PM", heroic: "PH" })[ae.tickHeal.resource || "hp"]}/rodada`
            : "",
        ].filter(Boolean).join(" · "),
        // O botão de passar uma rodada só faz sentido em duração por
        // rodada: as de tempo correm no relógio do mundo.
        hasDuration: (ae.duration?.mode || "rounds") === "rounds"
          && resolveEffectValue(ae.duration?.rounds, actor) > 0,
        // Rodadas que ainda faltam (parte do total quando ainda não começou).
        durationLeft: resolveEffectValue(ae.duration?.rounds, actor) > 0
          ? ((ae.duration.remaining > 0) ? ae.duration.remaining : resolveEffectValue(ae.duration.rounds, actor))
          : null,
      };
    });

    // Quais ações desta ficha são alvo de alguma cadeia — elas não ganham
    // botão, a menos que peçam (ver actionShowsInSheet).
    const alvosDeCadeia = chainTargetKeys(actor);

    // Anota em cada efeito de cada item se ele está ativo agora (considerando
    // modo do item, enabled e — para habilidades — o nível adquirido vs.
    // o nível exigido pelo efeito).
    for (const list of Object.values(groups)) {
      for (const item of list) {
        const effects = item.system?.effects || [];
        item._fxView = effects.map((e) => ({
          ...e,
          _active: effectIsActive(item, e),
        }));
        // Ações disponíveis no nível atual (mantendo o índice original, que
        // é o que a execução usa).
        // Ações encadeadas não ganham botão: elas saem sozinhas quando a
        // ação que as chama resolve. Só aparecem se pedirem (showInSheet).
        item._actionsView = availableActionsOf(item)
          .filter(({ action, index }) => actionShowsInSheet(item, action, index, alvosDeCadeia))
          .map(({ action, index }) => ({
            label: action.label,
            index,
          }));
      }
    }

    // Rótulos amigáveis para tipos de efeito e alvos (para exibir na ficha
    // sem precisar abrir a edição do item).
    context.effectTypeLabels = {
      dice: "Dados", rollDice: "Dados (rolagem)", bonus: "Bônus", stat: "Modifica", set: "Define",
      attr: "Atributo", damage: "Dano", rd: "Red. Dano", vuln: "Vulnerab.", tempHp: "Sobrevida", areaFilter: "Filtro de área", info: "Condição",
      vision: "Visão", light: "Luz", visionBlock: "Visão proibida",
      restore: "Recuperação", pushOut: "Empurrão",
    };
    context.effectTargetLabels = {
      all: "todas", forca: "Força", agilidade: "Agilidade", vigor: "Vigor",
      mente: "Mente", percepcao: "Percepção", attack: "Ataque",
      defense: "Defesa", initiative: "Iniciativa", conjuracao: "Conjuração",
      attackMelee: "Ataque (c. a corpo)", attackRanged: "Ataque (distância)",
      defenseMelee: "Defesa (c. a corpo)", defenseRanged: "Defesa (distância)",
      max_hp: "PV máx", max_mp: "PM máx", max_heroic: "PH máx",
      deslocamento: "Deslocamento", bloqueio: "Bloqueio", esquiva: "Esquiva",
      iniciativa: "Iniciativa", percepcao_passiva: "Perc. Passiva",
      allies: "só aliados", enemies: "só inimigos",
    };

    // ---- Cálculo de XP gasto (com regra de dobro fora da lista) ----
    // IMPORTANTE: calcular também para NPCs — os templates envolvem cada
    // item em {{#with (lookup ...)}} e mapas vazios fariam os itens
    // sumirem da lista. Para NPCs a ficha funciona igual à de player;
    // apenas a UI de XP (painel, campo e etiquetas) fica oculta.
    const xp = computeXpSpent(actor);
    // ---- XP concedido pelas complicações (somado ao disponível) ----
    const gain = computeXpGained(actor);
    context.xpSpent = xp.spent;
    context.xpGained = gain.gained;
    // O XP de progresso livre. O que as complicações concedem NÃO entra
    // aqui: aquilo é XP de criação, e engrossa o bolso da criação.
    context.xpAvailable = (sys.details.xp || 0) - xp.spent;
    // Os três bolsos, cada um com o seu teto: o painel mostra o que resta de
    // criação e de raça ao lado do XP livre.
    context.xpPools = xpPools(actor);
    // O próximo degrau da tabela de progressão (null no nível máximo). O
    // nível em si não se digita: sobe sozinho quando o XP cruza a marca.
    context.xpNext = actor.type === "personagem" ? nextLevelAt(sys.details?.xp) : null;
    // HERANÇAS: o que cada uma custou, em XP de criação, para a etiqueta da
    // linha. Mapa id → custo, como o das habilidades.
    context.heritageCosts = {};
    for (const h of heritageCost(actor).perHeritage) context.heritageCosts[h.id] = h.cost;

    // BOLSA: as quatro peças para o painel no topo dos equipamentos, e o
    // preço de cada equipamento em palavras para a linha dele.
    context.purse = purseOf(actor);
    context.itemPrices = {};
    for (const it of actor.items) {
      if (it.type !== "equipamento") continue;
      const unidade = coinLabel(it.system?.cost, { zero: "" });
      if (!unidade) continue;
      const total = itemPriceInCopper(it);
      const quantas = Math.max(1, Math.floor(Number(it.system?.qty) || 1));
      context.itemPrices[it.id] = quantas > 1
        ? `${unidade} cada · ${copperLabel(total)}`
        : unidade;
    }
    // Rótulos curtos para o seletor de bolso na linha de cada habilidade. O
    // da raça só entra quando a raça carrega XP: sem isso ele não existe.
    context.xpSourceShort = { "": xpSourceLabel(""), creation: xpSourceLabel("creation") };
    // ... e também quando alguma compra já saiu dele: tirar a raça da ficha
    // não deve esconder de onde a habilidade veio.
    const usouRaca = xp.perSkill.some((s) => s.source === "race");
    if (context.xpPools.race.max > 0 || usouRaca) context.xpSourceShort.race = xpSourceLabel("race");
    // Mapa id → custo, para anotar cada habilidade no template
    context.skillCosts = {};
    for (const s of xp.perSkill) context.skillCosts[s.id] = s;
    // Mapa id → XP concedido, para anotar cada complicação no template
    context.complicationXp = {};
    for (const c of gain.perComplication) context.complicationXp[c.id] = c;

    return context;
  }

  #savedScroll = 0;

  /** @override Configura drag & drop e restaura scroll após renderizar. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    // A PORCENTAGEM ACOMPANHA A BARRA. O número é desenhado uma vez pelo
    // Handlebars e congelaria ali; quem o mantém em dia enquanto se arrasta
    // é este ouvinte. O valor só é gravado ao soltar, como qualquer campo.
    try {
      const raiz = this.element;
      for (const barra of raiz?.querySelectorAll?.('input[type="range"]') || []) {
        const saida = barra.parentElement?.querySelector?.("output");
        if (!saida) continue;
        const pinta = () => {
          const n = Number(barra.value);
          saida.textContent = `${Math.round((Number.isFinite(n) ? n : 0) * 100)}%`;
        };
        barra.addEventListener("input", pinta);
        pinta();
      }
    } catch (e) {
      console.warn("Ligeia | não foi possível ligar a porcentagem às barras:", e);
    }

    // AÇÕES DA RODADA: o clique gasta (pelo dispatcher), o clique com o
    // direito devolve. Sem menu de contexto do navegador por cima.
    for (const btn of this.element?.querySelectorAll?.("[data-action='spendAction']") || []) {
      btn.addEventListener("contextmenu", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        await refundActions(this.document, btn.dataset.actionType);
      });
    }

    // Preservação de scroll: registra a posição continuamente e restaura
    // após cada re-render (submitOnChange re-renderiza a ficha inteira).
    // O elemento que rola é .ligeia-sheet-body (.window-content tem
    // overflow:hidden).
    const root = this.element;
    if (root) {
      const scroller =
        root.querySelector(".ligeia-sheet-body") ||
        root.querySelector(".window-content") ||
        root;
      // Restaura a posição salva
      if (this.#savedScroll) {
        const y = this.#savedScroll;
        requestAnimationFrame(() => { scroller.scrollTop = y; });
      }
      // Passa a registrar a posição (uma vez só por elemento)
      if (scroller.dataset.ligScrollBound !== "1") {
        scroller.dataset.ligScrollBound = "1";
        scroller.addEventListener("scroll", () => {
          this.#savedScroll = scroller.scrollTop;
        });
      }
    }
    // ----- Seletor de NÍVEL DE ATIVAÇÃO das habilidades -----
    // O despachante de `actions` do ApplicationV2 responde a clique, não a
    // mudança de select — e estes selects pertencem a outro documento (o
    // item), então também não entram no formulário da ficha.
    if (root) {
      for (const sel of root.querySelectorAll("select.lig-actlevel")) {
        sel.addEventListener("change", async (ev) => {
          const id = ev.currentTarget.closest("[data-item-id]")?.dataset.itemId;
          const item = this.document.items.get(id);
          if (!item) return;
          await item.update({ "system.activeLevel": ev.currentTarget.value });
        });
        // Abrir o select não deve iniciar o arraste do item.
        sel.addEventListener("mousedown", (ev) => ev.stopPropagation());
        sel.addEventListener("dragstart", (ev) => { ev.preventDefault(); ev.stopPropagation(); });
      }
      // ----- Seletor do BOLSO DE XP de cada habilidade -----
      // O bolso é escolhido na compra, mas errar não deve custar apagar e
      // arrastar de novo: aqui se troca depois, e o custo se recalcula.
      for (const sel of root.querySelectorAll("select.lig-xpsource")) {
        sel.addEventListener("change", async (ev) => {
          const id = ev.currentTarget.closest("[data-item-id]")?.dataset.itemId;
          const item = this.document.items.get(id);
          if (!item) return;
          // O campo vem na marcação: numa habilidade que já subiu de nível,
          // o seletor edita o degrau de cima, não o Básico.
          const campo = ev.currentTarget.dataset.field || "xpSource";
          await item.update({ [`system.${campo}`]: ev.currentTarget.value });
        });
        sel.addEventListener("mousedown", (ev) => ev.stopPropagation());
        sel.addEventListener("dragstart", (ev) => { ev.preventDefault(); ev.stopPropagation(); });
      }
    }

    // Cria o manipulador de DragDrop (V13 não faz isso automaticamente)
    const DragDropCls =
      foundry.applications.ux?.DragDrop?.implementation ||
      foundry.applications.ux?.DragDrop;
    if (!DragDropCls) return;
    const dd = new DragDropCls({
      dragSelector: ".lig-item-entry",
      dropSelector: null,
      permissions: {
        dragstart: () => this.isEditable,
        drop: () => this.isEditable,
      },
      callbacks: {
        dragstart: this._onDragStart.bind(this),
        drop: this._onDrop.bind(this),
      },
    });
    dd.bind(this.element);
  }

  /* ---------------------------------------------------------------- */
  /*  Drag & Drop                                                      */
  /* ---------------------------------------------------------------- */

  /** @override Inicia o drag de um item embutido. */
  _onDragStart(event) {
    const li = event.currentTarget.closest("[data-item-id]");
    if (!li) return super._onDragStart(event);
    const item = this.document.items.get(li.dataset.itemId);
    if (!item) return;
    const dragData = item.toDragData();
    event.dataTransfer.setData("text/plain", JSON.stringify(dragData));
  }

  /** @override Recebe um drop de Item. */
  async _onDrop(event) {
    let data;
    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
    } catch (e) {
      return super._onDrop?.(event);
    }
    if (data?.type !== "Item") return super._onDrop?.(event);

    const item = await Item.implementation.fromDropData(data);
    if (!item) return;

    // Se já é do próprio ator (reordenar), ignora; senão cria cópia embutida
    if (item.parent === this.document) return;

    const toCreate = [item.toObject()];

    // EQUIPAMENTO ARRASTADO = COMPRA, cobrada da BOLSA com troco. Custo
    // zero não cobra nada e não avisa nada: equipamento de graça existe.
    // Sem dinheiro, o equipamento entra e o aviso diz que não foi cobrado —
    // a bolsa nunca fica negativa, e o Mestre que está dando o item de
    // presente não é barrado por isso.
    if (item.type === "equipamento") {
      const preco = itemPriceInCopper(item);
      if (preco > 0) {
        const res = spendCopper(this.document.system?.coins, preco);
        if (res.ok) {
          await this.document.update({ "system.coins": res.coins });
          ui.notifications?.info(
            `${item.name}: ${copperLabel(preco)} pagos — restam ${copperLabel(res.depois, { zero: "0" })}.`,
          );
        } else {
          ui.notifications?.warn(
            `${item.name} custa ${copperLabel(preco)} e faltam ${copperLabel(res.faltam)} —`
            + " o equipamento entrou sem ser cobrado.",
          );
        }
      }
    }

    // HERANÇA ARRASTADA = COMPRA, e sempre do XP DE CRIAÇÃO. Não há escolha
    // de bolso: nenhum outro XP compra herança. Só avisa quando o bolso da
    // criação não dá conta — e deixa passar, como no resto da ficha, porque
    // o painel mostra o negativo.
    if (item.type === "heranca" && this.document.type === "personagem") {
      const custo = Math.max(0, resolveEffectValue(item.system?.cost, this.document));
      if (custo > 0) {
        const bolso = xpPools(this.document).creation;
        if (custo > bolso.left) {
          ui.notifications?.warn(
            `${item.name} custa ${custo} de XP de criação e só restam ${bolso.left} —`
            + " a herança entrou e o bolso ficou negativo.",
          );
        } else {
          ui.notifications?.info(`${item.name}: ${custo} de XP de criação (restam ${bolso.left - custo}).`);
        }
      }
    }

    // HABILIDADE ARRASTADA = COMPRA. Aqui se decide de qual bolso ela sai —
    // XP normal, os 60 da criação de personagem ou o que a raça carrega.
    // Só aparecem os bolsos que ainda têm com que pagar; com um só, compra
    // direto, sem caixa; com nenhum, vai no XP normal e o aviso diz que
    // ficou negativo (a ficha também mostra, como já mostrava).
    // NPCs não gastam XP (nem têm o painel), então para eles não há escolha.
    if (item.type === "habilidade" && this.document.type === "personagem") {
      const opcoes = xpSourceOptions(this.document, item);
      // De graça (habilidade-chave, custo 0): não há o que escolher.
      const deGraca = opcoes.length > 1 && opcoes.every((o) => o.total === 0);
      let bolso = "";
      if (deGraca || opcoes.length === 1) {
        bolso = opcoes[0].id;
      } else if (opcoes.length > 1) {
        const escolhido = await pedirFonteDeXp(item.name, opcoes);
        if (escolhido === null) return; // desistiu: nada entra na ficha
        bolso = escolhido;
      } else {
        const pools = xpPools(this.document);
        ui.notifications?.warn(
          `Nenhum XP dá conta de ${item.name} — a compra saiu do XP normal e ele ficou negativo.`
          + ` (livre ${pools.normal.left}, criação ${pools.creation.left}, raça ${pools.race.left})`,
        );
      }
      toCreate[0].system = { ...(toCreate[0].system || {}), xpSource: bolso };
      if (bolso && opcoes.length === 1) {
        ui.notifications?.info(`${item.name} paga com ${XP_SOURCES[bolso]}.`);
      }
    }

    // Se for uma DEFINIÇÃO (raça/herança/vocação/organização) que concede
    // traços, cria também esses traços como itens embutidos.
    const defTypes = ["raca", "heranca", "vocacao", "organizacao", "carreira"];
    if (defTypes.includes(item.type)) {
      const granted = item.system?.grantedTraits || [];
      for (const t of granted) {
        if (!t?.name) continue;
        // Evita duplicar um traço de mesmo nome já presente no ator.
        const exists = this.document.items.some(
          (i) => i.type === "traco" && i.name.trim().toLowerCase() === t.name.trim().toLowerCase(),
        );
        if (exists) continue;
        toCreate.push({
          name: t.name,
          type: "traco",
          img: t.img || "icons/svg/aura.svg",
          system: foundry.utils.deepClone(t.system || {}),
        });
      }

      // HABILIDADES-CHAVE da vocação: vêm junto, sem precisar adicioná-las.
      // Não custam XP (quem zera o custo é collectKeySkills, comparando o
      // nome com as chaves das vocações que o personagem tem).
      for (const k of item.system?.keySkills || []) {
        if (!k?.name) continue;
        const exists = this.document.items.some(
          (i) => i.type === "habilidade" && i.name.trim().toLowerCase() === k.name.trim().toLowerCase(),
        );
        if (exists) continue;
        toCreate.push({
          name: k.name,
          type: "habilidade",
          img: k.img || "icons/svg/book.svg",
          system: foundry.utils.deepClone(k.system || {}),
        });
      }
    }

    await this.document.createEmbeddedDocuments("Item", toCreate);
  }

  /* ---------------------------------------------------------------- */
  /*  Ações de Item                                                    */
  /* ---------------------------------------------------------------- */

  static async #onItemEdit(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.document.items.get(id);
    item?.sheet.render(true);
  }

  /**
   * LARGAR NO CHÃO: o equipamento sai da ficha e vira um token no mapa, com
   * o ícone dele. O alcance do arremesso é a Força, em metros.
   */
  static async #onItemDrop(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.document.items.get(id);
    if (!item) return;
    const { largarEquipamento } = await import("../helpers/ground-items.mjs");
    const r = await largarEquipamento(this.document, item);
    if (!r?.ok && r?.motivo && r.motivo !== "cancelado") {
      ui.notifications?.warn(`Não deu para largar ${item.name}: ${r.motivo}.`);
    } else if (r?.ok) {
      ui.notifications?.info(`${item.name} ficou no chão.`);
    }
  }

  static async #onItemDelete(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.document.items.get(id);
    if (!item) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Remover item" },
      content: `<p>Remover <strong>${item.name}</strong> da ficha?</p>`,
    });
    if (ok) await item.delete();
  }

  /**
   * Executa a ação/rolagem de um item (habilidade, magia, equipamento,
   * traço): rola o atributo de ataque e, se configurado, resolve a defesa
   * do(s) alvo(s) e o dano.
   */
  /**
   * Abre o seletor de arquivos para trocar uma imagem do ator. O alvo é
   * indicado por data-target: "img" (retrato da ficha) ou
   * "prototypeToken.texture.src" (imagem padrão do token).
   */
  static async #onEditImage(event, target) {
    const attr = target.dataset.target || "img";
    const current = foundry.utils.getProperty(this.document, attr);
    const defaultArtwork = this.document.constructor.getDefaultArtwork?.(this.document.toObject()) || {};
    const fallback = attr === "img" ? defaultArtwork.img : defaultArtwork.texture?.src;
    // Pelo namespace, nunca pelo global: o global `FilePicker` avisa no
    // console e some no V15.
    const FP = classeDeArquivos();
    if (!FP) {
      ui.notifications?.warn("Esta versão do Foundry não oferece o seletor de arquivos.");
      return;
    }
    // Imagens de TOKEN aceitam vídeo (webm animado); o retrato da ficha, não.
    const ehToken = attr.startsWith("prototypeToken") || attr.startsWith("system.tokenArt");
    const fp = new FP({
      type: ehToken ? "imagevideo" : "image",
      current: current ?? fallback,
      callback: (path) => this.document.update({ [attr]: path }),
      top: (this.position.top ?? 0) + 40,
      left: (this.position.left ?? 0) + 10,
    });
    return fp.browse();
  }

  static async #onItemRoll(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.document.items.get(id);
    if (!item) return;
    const idx = Number(target.dataset.actionIndex ?? 0);
    const action = (item.system.actions || [])[idx];
    if (!action) return;

    // Para ações de área/aura, posiciona o template visual e obtém os atores
    // dentro dele. Se o jogador cancelar o posicionamento, aborta.
    // ANTI-MAGIA: uma magia não sai de dentro de uma zona dessas. A conta é
    // feita ANTES de colocar a área e antes de qualquer custo — barrar
    // depois já teria gasto mana.
    {
      const { magiaPermitida } = await import("../helpers/anti-magic.mjs");
      const pode = magiaPermitida(item, this.document);
      if (!pode.ok) {
        ui.notifications?.warn(`${item.name}: ${pode.motivo}.`);
        return;
      }
    }

    const { proceed, actors, templateId } = await placeTemplateForAction(this.document, item, action);
    if (!proceed) return;

    // A área recém-posta é marcada: mágica, se veio de uma magia; zona de
    // anti-magia, se a ação pede. Sendo anti-magia, o que é mágico ali
    // dentro se desfaz agora.
    if (templateId) {
      try {
        const { arrumarAreaMagica } = await import("../helpers/anti-magic.mjs");
        const desfeitas = await arrumarAreaMagica(item, action, templateId);
        if (desfeitas) ui.notifications?.info(`Anti-magia desfez ${desfeitas} área${desfeitas > 1 ? "s" : ""} mágica${desfeitas > 1 ? "s" : ""}.`);
      } catch (e) {
        console.warn("Ligeia | falha ao marcar/dissipar a área:", e);
      }
    }

    const result = await rollItemAction({
      actor: this.document,
      item,
      action,
      overrideTargets: actors, // null em modos sem template (usa targeting normal)
      hidden: this.document.system.rollHidden ?? false,
      // De onde o efeito de empurrão vai jogar quem for afetado para fora.
      areaId: templateId,
    });

    // LUZ NA ÁREA: efeitos de luz marcados como "na área" acendem no centro
    // dela e passam a viver presos a um efeito nesta ficha.
    if (templateId) {
      try {
        const { acenderEArrumarArea } = await import("../helpers/vision.mjs");
        const { isMagicSource } = await import("../helpers/anti-magic.mjs");
        await acenderEArrumarArea(this.document, action, templateId,
          { magica: isMagicSource(item) });
      } catch (e) {
        console.warn("Ligeia | falha ao acender a luz da área:", e);
      }
    }

    // Emanação contínua: congela o total do ataque da CRIAÇÃO na flag do
    // template, para os disparos por turno usarem como CD (sem re-rolar).
    // Só faz sentido quando a ação tem rolagem de ATAQUE real (canRoll); com
    // CD fixa pura a dificuldade já é constante e não precisa congelar.
    if (templateId && action.persistArea && action.canRoll && result?.atkRolled && canvas?.scene) {
      try {
        const { areaPorId } = await import("../helpers/areas.mjs");
        const tpl = areaPorId(canvas.scene, templateId);
        if (tpl) {
          await tpl.setFlag("ligeia-rpg", "emanation.attackTotal", Number(result.atkTotal) || 0);
        }
      } catch (e) {
        console.warn("Ligeia | falha ao congelar ataque da emanação:", e);
      }
    }

    // SUSTENTAÇÃO da emanação: a área só fica de pé enquanto quem a criou
    // pagar a ação. O vínculo na ficha é o que cobra — e soltá-lo tira a
    // área do mapa.
    if (templateId && action.persistArea && action.persistSustain && action.persistSustain !== "none") {
      await createSustainLink(this.document, {
        label: `Sustentando: ${action.label || item.name}`,
        action: action.persistSustain,
        kind: "template",
        refs: { sceneId: canvas?.scene?.id || "", templateId },
        source: item.name,
      });
    }

    // Ação normal (sem emanação contínua): a área/aura é só o retrato do
    // momento — some do mapa logo após a resolução.
    if (templateId && !action.persistArea) scheduleTransientCleanup(templateId);
  }

  /** Liga/desliga uma condição na ficha. */
  static async #onConditionToggle(event, target) {
    const id = target.dataset.conditionId;
    if (!id) return;
    const current = this.document.system.conditions || [];
    const has = current.includes(id);
    const next = has ? current.filter((c) => c !== id) : [...current, id];
    await this.document.update({ "system.conditions": next });
  }

  /** Adiciona um efeito em branco à ficha (buff/debuff manual). */
  static async #onAddAppliedEffect() {
    const arr = foundry.utils.deepClone(this.document.system.appliedEffects || []);
    arr.push({
      label: "Novo efeito",
      icon: "icons/svg/aura.svg",
      effects: [{ type: "bonus", target: "all", value: 1, label: "", enabled: true }],
      disabled: false,
      duration: { rounds: 0, remaining: 0 },
      endRoll: { enabled: false, attr: "mente", dc: 0 },
      // Identidade própria desde o começo: é por ela que a mesclagem do
      // formulário reencontra o efeito se a lista mudar de ordem.
      fxId: foundry.utils.randomID(),
      // Linha criada à mão agora: é a mais recente da pilha de visão e luz.
      appliedAt: Date.now(),
      source: "",
    });
    this.#fxOpInProgress = true;
      try { await this.document.update({ "system.appliedEffects": arr }); }
      finally { this.#fxOpInProgress = false; }
  }

  /* ---- Escalonamento no efeito já aplicado ---- */

  /** O efeito aplicado a que uma linha pertence, e como gravá-lo de volta. */
  static #escDe(sheet, ctx) {
    const m = /^e(\d+)$/.exec(String(ctx || ""));
    if (!m) return null;
    const arr = foundry.utils.deepClone(sheet.document.system.appliedEffects || []);
    const ae = arr[Number(m[1])];
    if (!ae) return null;
    if (!Array.isArray(ae.escalation)) ae.escalation = [];
    return { arr, ae, gravar: () => sheet.document.update({ "system.appliedEffects": arr }) };
  }

  static async #onAddEscEffect(event, target) {
    const c = LigeiaCharacterSheet.#escDe(this, target.dataset.ctx);
    if (!c) return;
    const { editarEfeitoEscalonado, efeitoEscalonadoNovo } = await import("../apps/escalation-dialog.mjs");
    const podeDegraus = !!c.ae.endRoll?.enabled;
    const novo = await editarEfeitoEscalonado(efeitoEscalonadoNovo(podeDegraus),
      { titulo: "Novo efeito escalonado", permiteDegraus: podeDegraus });
    if (!novo) return;
    c.ae.escalation.push(novo);
    // Degrau 0 num efeito que JÁ está no alvo: não há falha a esperar, ele
    // entra agora. (Na ação é a aplicação que faz isto; aqui o efeito já
    // foi aplicado, então quem faz é a ficha.)
    if ((parseInt(novo.failure, 10) || 0) === 0) entrarUmEscalonado(c.ae, novo, 0);
    await c.gravar();
  }

  static async #onRemoveEscEffect(event, target) {
    const i = Number(target.dataset.index);
    const c = LigeiaCharacterSheet.#escDe(this, target.dataset.ctx);
    if (!c || !Number.isInteger(i)) return;
    c.ae.escalation.splice(i, 1);
    await c.gravar();
  }

  /** A canetinha: abre a modal naquele efeito e grava o que voltar. */
  static async #onOpenEscEffect(event, target) {
    const i = Number(target.dataset.index);
    const c = LigeiaCharacterSheet.#escDe(this, target.dataset.ctx);
    if (!c || !Number.isInteger(i) || !c.ae.escalation[i]) return;
    const { editarEfeitoEscalonado } = await import("../apps/escalation-dialog.mjs");
    const novo = await editarEfeitoEscalonado(c.ae.escalation[i], {
      titulo: "Efeito escalonado",
      permiteDegraus: !!c.ae.endRoll?.enabled,
    });
    if (!novo) return;
    c.ae.escalation[i] = novo;
    await c.gravar();
  }


  static async #onRemoveAppliedEffect(event, target) {
    const idx = Number(target.dataset.index);
    const arr = foundry.utils.deepClone(this.document.system.appliedEffects || []);
    const removed = arr[idx];
    arr.splice(idx, 1);

    const upd = { "system.appliedEffects": arr };

    // Se o efeito removido aplicava uma condição, só mantém a condição se
    // ainda houver outro efeito ATIVO que a aplique.
    const condId = removed?.conditionId;
    if (condId) {
      const stillActive = arr.some((ae) => ae.conditionId === condId && !ae.disabled);
      if (!stillActive) {
        upd["system.conditions"] = (this.document.system.conditions || []).filter((c) => c !== condId);
      }
    }

    this.#fxOpInProgress = true;
    try { await this.document.update(upd); }
    finally { this.#fxOpInProgress = false; }
  }

  static async #onToggleAppliedEffect(event, target) {
    const idx = Number(target.dataset.index);
    const arr = foundry.utils.deepClone(this.document.system.appliedEffects || []);
    if (!arr[idx]) return;
    arr[idx].disabled = !arr[idx].disabled;

    const upd = { "system.appliedEffects": arr };

    // Sincroniza a condição associada ao efeito (se houver).
    const condId = arr[idx].conditionId;
    if (condId) {
      const conds = new Set(this.document.system.conditions || []);
      // Ainda há ALGUM efeito ATIVO (não desativado) que aplica esta condição?
      const stillActive = arr.some((ae) => ae.conditionId === condId && !ae.disabled);
      if (stillActive) {
        // Ao reativar (ou se outro efeito ainda a mantém): garante a condição.
        conds.add(condId);
      } else {
        // Nenhum efeito ativo mantém a condição → desativa automaticamente.
        conds.delete(condId);
      }
      upd["system.conditions"] = Array.from(conds);
    }

    this.#fxOpInProgress = true;
    try { await this.document.update(upd); }
    finally { this.#fxOpInProgress = false; }
  }

  /** Passa uma rodada: aplica dano contínuo e decrementa a duração. */
  static async #onTickAppliedEffect(event, target) {
    const idx = Number(target.dataset.index);
    const arr = foundry.utils.deepClone(this.document.system.appliedEffects || []);
    const ae = arr[idx];
    if (!ae) return;

    // Dano contínuo por rodada (ex.: Corrosão)
    const tick = ae.tickDamage || {};
    const tickVal = resolveEffectValue(tick.amount, this.document);
    if (tickVal > 0) {
      const applied = await applyDamageToActor(this.document, tickVal, tick.resource || "hp");
      const resLabel = { hp: "PV", mp: "PM", heroic: "PH" }[tick.resource || "hp"];
      const typeLabel = tick.type ? (CONFIG.LIGEIA?.damageTypes?.[tick.type] || tick.type) : "";
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.document }),
        content: `<div class="ligeia-roll-flavor"><strong>${this.document.name}</strong> — <em>${ae.label}</em>: ${tickVal} de dano${typeLabel ? " " + typeLabel : ""}${applied.applied ? ` (${resLabel}: ${applied.newValue}/${applied.newMax})` : ""}</div>`,
      });
    }

    // Regeneração por rodada (contraparte do dano contínuo)
    const th = ae.tickHeal || {};
    const healVal = resolveEffectValue(th.amount, this.document);
    if (healVal > 0) {
      const healed = await applyHealingToActor(this.document, healVal, th.resource || "hp");
      const hLabel = { hp: "PV", mp: "PM", heroic: "PH" }[th.resource || "hp"];
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.document }),
        content: `<div class="ligeia-roll-flavor"><strong>${this.document.name}</strong> — <em>${ae.label}</em>: <span class="lig-atk-heal">regenera <strong>${healVal}</strong> ${hLabel}</span>${healed.applied ? ` (${hLabel}: ${healed.newValue}/${healed.newMax})` : ""}</div>`,
      });
    }

    const rounds = resolveEffectValue(ae.duration?.rounds, this.document);
    if (rounds > 0) {
      // Duração contada em rodadas
      const atual = (ae.duration.remaining > 0) ? ae.duration.remaining : rounds;
      ae.duration.remaining = Math.max(0, atual - 1);
      if (ae.duration.remaining <= 0) {
        arr.splice(idx, 1);
        const upd = { "system.appliedEffects": arr };
        if (ae.conditionId) {
          upd["system.conditions"] = (this.document.system.conditions || []).filter((c) => c !== ae.conditionId);
        }
        this.#fxOpInProgress = true;
        try { await this.document.update(upd); }
        finally { this.#fxOpInProgress = false; }
        ChatMessage.create({
          speaker: ChatMessage.getSpeaker({ actor: this.document }),
          content: `<div class="ligeia-roll-flavor"><strong>${this.document.name}</strong>: o efeito <em>${ae.label}</em> terminou.</div>`,
        });
        return;
      }
    }
    // rounds === 0 → dura até o fim da cena (não expira por rodada)
    this.#fxOpInProgress = true;
      try { await this.document.update({ "system.appliedEffects": arr }); }
      finally { this.#fxOpInProgress = false; }
  }

  /* ---- Economia de ações ---- */

  /** Gasta uma ação da rodada pelo painel da ficha. */
  static async #onSpendAction(event, target) {
    const tipo = target.dataset.actionType;
    if (!tipo) return;
    await spendActions(this.document, tipo, { motivo: "esta ação" });
  }

  /** Devolve todas as ações (o que o início do turno faz sozinho). */
  static async #onRestoreActions() {
    await restoreActions(this.document);
  }

  /** Rola para tentar encerrar um efeito (sucesso ≥ CD remove o efeito). */
  static async #onRollEndEffect(event, target) {
    const idx = Number(target.dataset.index);
    this.#fxOpInProgress = true;
    try {
      await rollSingleEndEffect(this.document, idx);
    } finally {
      this.#fxOpInProgress = false;
    }
  }

  static async #onItemToggle(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.document.items.get(id);
    if (!item) return;
    const turningOn = !item.system.active;

    // SUSTENTAÇÃO: desligar à mão um item sustentado solta o vínculo, que
    // é quem estava pagando por ele. (Soltar o vínculo também desliga o
    // item; os dois caminhos levam ao mesmo lugar.)
    if (!turningOn) {
      const links = (this.document.system?.appliedEffects || []);
      const restantes = links.filter((ae) => !(ae?.sustain?.enabled && ae.sustain.kind === "item" && ae.sustain.itemId === item.id));
      if (restantes.length !== links.length) {
        await this.document.update({ "system.appliedEffects": restantes });
      }
    }

    // ECONOMIA DE AÇÕES (quando ligada): LIGAR o item pode custar uma ação
    // da rodada. Cobrada antes de ligar — sem ação, o item nem acende.
    // Desligar não custa nada.
    let actionText = "";
    if (turningOn && actionEconomyOn() && item.system.actionCost && item.system.actionCost !== "none") {
      const res = await spendActions(this.document, item.system.actionCost, { motivo: `ativar ${item.name}` });
      if (!res.ok) return;
      actionText = res.text;
    }

    await item.update({ "system.active": !item.system.active });

    // Item SUSTENTÁVEL ligado: nasce o vínculo que o segura de pé.
    if (turningOn && item.system.sustain?.enabled && item.system.sustain.action !== "none") {
      await createSustainLink(this.document, {
        label: `Sustentando: ${item.name}`,
        action: item.system.sustain.action,
        kind: "item",
        refs: { itemId: item.id },
        source: item.name,
      });
    }

    // Ao LIGAR um item ativo com custos, desconta os custos obrigatórios
    // (PV/PM/PH) automaticamente e anuncia no chat.
    if (turningOn && item.system.mode === "active") {
      const { text, insufficient, spent } = await spendItemCosts(this.document, item);
      if (spent && text) {
        // Com o nível de ativação escolhível, dizer QUAL nível foi usado
        // deixa de ser detalhe: é o que explica o custo cobrado.
        const niveis = { B: "Básico", A: "Avançado", E: "Épico" };
        const nivel = LEVELED_TYPES.includes(item.type)
          ? ` <span class="lig-act-level">(${niveis[activationLevelOf(item)] || ""})</span>` : "";
        await ChatMessage.create({
          speaker: ChatMessage.getSpeaker({ actor: this.document }),
          flavor: `<div class="ligeia-roll-flavor"><strong>${item.name}</strong>${nivel} ativada — custo: ${text}${insufficient ? ' <span class="lig-insufficient">(recurso insuficiente!)</span>' : ""}${actionText}</div>`,
        });
        actionText = "";
      }
    }
    // Item sem custo de recurso, mas que gastou ação: o chat conta mesmo
    // assim — é o registro de que a rodada ficou mais curta.
    if (actionText) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.document }),
        flavor: `<div class="ligeia-roll-flavor"><strong>${item.name}</strong> ativada${actionText}</div>`,
      });
    }
  }

  /**
   * Liga/desliga UM efeito específico de um item embutido, direto da ficha
   * do personagem (sem abrir a edição do item).
   */
  static async #onEffectToggle(event, target) {
    const id = target.dataset.itemId;
    const index = Number(target.dataset.effectIndex);
    const item = this.document.items.get(id);
    if (!item || Number.isNaN(index)) return;
    const effects = foundry.utils.deepClone(item.system.effects || []);
    if (!effects[index]) return;
    effects[index].enabled = !effects[index].enabled;
    await item.update({ "system.effects": effects });
  }

  /**
   * Diálogo com as @variáveis do personagem (valores atuais) para usar nas
   * fórmulas de dano, dano extra e cura — com clique-para-copiar.
   */
  static async #onShowRollVars() {
    const data = actorRollData(this.document);
    const rows = [
      ["@forca", "Força"],
      ["@agilidade", "Agilidade"],
      ["@vigor", "Vigor"],
      ["@mente", "Mente"],
      ["@percepcao", "Percepção"],
      ["@bloqueio", "Bloqueio"],
      ["@esquiva", "Esquiva"],
      ["@conjuracao", "Conjuração"],
      ["@iniciativa", "Iniciativa"],
      ["@deslocamento", "Deslocamento"],
      ["@nivel", "Nível"],
      ["@pv", "Pontos de Vida (atuais)"],
      ["@pvmax", "Pontos de Vida (máximo)"],
      ["@pm", "Pontos de Mana (atuais)"],
      ["@pmmax", "Pontos de Mana (máximo)"],
      ["@ph", "Pontos Heroicos (atuais)"],
      ["@phmax", "Pontos Heroicos (máximo)"],
      ["@sobrevida", "Sobrevida (PV temporários)"],
    ];
    const body = rows
      .map(([ref, label]) => {
        const key = ref.slice(1);
        return `<tr><td><code class="lig-var-copy" data-ref="${ref}" title="Clique para copiar">${ref}</code></td><td>${label}</td><td class="lig-var-val">${data[key] ?? 0}</td></tr>`;
      })
      .join("");
    const content = `
      <p class="lig-hint">Use estas variáveis nas fórmulas de <strong>dano</strong>, <strong>dano extra</strong> e <strong>cura</strong> das ações (e em rolagens inline como <code>[[1d6+@forca]]</code>). Clique na variável para copiar.</p>
      <table class="lig-vars-table">
        <thead><tr><th>Variável</th><th>O que é</th><th>Valor atual</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
      <p class="lig-hint">Exemplos: <code>@nivel</code> (o nível) · <code>floor(@nivel/2)</code> (metade do nível, arredondada para baixo) · <code>ceil(@nivel/2)</code> (metade para cima) · <code>1d6+@forca</code> · <code>2d6+@conjuracao</code>. Em subtrações, use espaços: <code>@pvmax - @pv</code> (sem espaços o Foundry não resolve).</p>
      <p class="lig-hint">As fórmulas também valem em <strong>Alcance</strong>, <strong>Raio da área</strong> e nos <strong>valores de efeitos</strong> — nesses campos, sem dados (1d6). Em valores de efeitos de item, os secundários (@bloqueio, @esquiva, @conjuracao, @iniciativa, @deslocamento) podem valer 0 no momento do cálculo; prefira atributos e @nivel.</p>`;
    await foundry.applications.api.DialogV2.wait({
      window: { title: `Variáveis de ${this.document.name}` },
      position: { width: 460 },
      content,
      buttons: [{ action: "ok", label: "Fechar", default: true }],
      rejectClose: false,
      render: (event, dialog) => {
        const root = dialog?.element ?? dialog;
        if (!root?.querySelectorAll) return;
        root.querySelectorAll(".lig-var-copy").forEach((el) => {
          el.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(el.dataset.ref);
              ui.notifications?.info(`${el.dataset.ref} copiado!`);
            } catch (e) {
              ui.notifications?.warn("Não foi possível copiar — selecione o texto manualmente.");
            }
          });
        });
      },
    });
  }

  /**
   * Copia para um EFEITO ATIVO a animação do Automated Animations de um item
   * deste personagem. O visual é tocado pelo Sequencer, preso ao token, e
   * dura exatamente enquanto o efeito estiver ativo — com o portador fazendo
   * os papéis de conjurador e de alvo.
   */
  static async #onPullEffectAnim(event, target) {
    const actor = this.document;
    if (!game.modules.get("autoanimations")?.active) {
      ui.notifications?.warn("O módulo Automated Animations não está ativo.");
      return;
    }
    const idx = Number(target.dataset.index);
    const efeitos = foundry.utils.deepClone(actor.system?.appliedEffects || []);
    if (!efeitos[idx]) return;

    // Só itens que realmente têm animação configurada.
    const comAnim = actor.items.filter((it) => {
      const c = it.flags?.autoanimations;
      return c && typeof c === "object" && Object.keys(c).length > 0;
    });
    if (!comAnim.length) {
      ui.notifications?.warn("Nenhum item deste personagem tem animação configurada no Automated Animations.");
      return;
    }

    const opcoes = comAnim
      .map((it) => `<option value="${it.id}">${foundry.utils.escapeHTML?.(it.name) ?? it.name}</option>`)
      .join("");
    const escolhido = await foundry.applications.api.DialogV2.wait({
      window: { title: "Puxar animação de um item" },
      content: `<p class="lig-hint">A animação é copiada como instantâneo e fica presa ao token enquanto este efeito durar.</p>
        <label>Item<select name="itemId" style="width:100%">${opcoes}</select></label>`,
      buttons: [
        { action: "ok", label: "Puxar", default: true, callback: (ev, btn) => btn.form.elements.itemId.value },
        { action: "cancel", label: "Cancelar" },
      ],
      rejectClose: false,
    });
    if (!escolhido || escolhido === "cancel") return;

    const item = actor.items.get(escolhido);
    if (!item) return;
    efeitos[idx].fxAaConfig = foundry.utils.deepClone(item.flags.autoanimations);
    efeitos[idx].fxAaName = item.name;
    await actor.update({ "system.appliedEffects": efeitos });
    ui.notifications?.info(`Animação de "${item.name}" copiada para este efeito.`);
  }

  /** Remove a animação puxada de um efeito ativo. */
  static async #onClearEffectAnim(event, target) {
    const idx = Number(target.dataset.index);
    const efeitos = foundry.utils.deepClone(this.document.system?.appliedEffects || []);
    if (!efeitos[idx]) return;
    efeitos[idx].fxAaConfig = null;
    efeitos[idx].fxAaName = "";
    await this.document.update({ "system.appliedEffects": efeitos });
  }

  /**
   * Escolhe um item deste personagem e grava nele os efeitos deste efeito
   * ativo — a partir daí eles valem nas ações daquele item.
   */
  static async #onEnchantItem(event, target) {
    const actor = this.document;
    const idx = Number(target.dataset.index);
    const efeitos = foundry.utils.deepClone(actor.system?.appliedEffects || []);
    const ae = efeitos[idx];
    if (!ae) return;
    if (!(ae.effects || []).length) {
      ui.notifications?.warn("Este efeito não tem nenhum modificador para encantar.");
      return;
    }
    // A caixa devolve uma lista; este caminho encanta um item só.
    const [alvo] = await pedirItemParaEncantar(actor, `Encantar com "${ae.label || "efeito"}"`) || [];
    if (!alvo) return;

    // Troca de item: tira o encantamento do anterior.
    if (ae.enchantItemId && ae.enchantItemId !== alvo.id) {
      const antigo = actor.items.get(ae.enchantItemId);
      if (antigo) await removeEnchantment(antigo, ae.fxId);
    }
    const ok = await applyEnchantment(alvo, {
      id: ae.fxId,
      label: ae.label || "Encantamento",
      effects: ae.effects,
      rounds: String(ae.duration?.rounds ?? "0"),
      // O encantamento herda a duração do efeito que o criou — inclusive o
      // instante de acabar, para o relógio não reiniciar na troca de item.
      durMode: ae.duration?.mode || "rounds",
      until: ae.duration?.until ?? null,
      source: actor.name,
    });
    if (!ok) return;
    efeitos[idx].enchantItemId = alvo.id;
    await actor.update({ "system.appliedEffects": efeitos });
    ui.notifications?.info(`"${alvo.name}" encantado.`);
  }

  /** Desfaz o encantamento deste efeito. */
  static async #onUnenchantItem(event, target) {
    const actor = this.document;
    const idx = Number(target.dataset.index);
    const efeitos = foundry.utils.deepClone(actor.system?.appliedEffects || []);
    const ae = efeitos[idx];
    if (!ae?.enchantItemId) return;
    const item = actor.items.get(ae.enchantItemId);
    if (item) await removeEnchantment(item, ae.fxId);
    efeitos[idx].enchantItemId = "";
    await actor.update({ "system.appliedEffects": efeitos });
  }

  /** Botão DESCANSAR: pergunta o local e aplica os efeitos do descanso. */
  static async #onRest() {
    const actor = this.document;
    const proper = await foundry.applications.api.DialogV2.wait({
      window: { title: `Descanso de ${actor.name}` },
      content: `<p class="lig-hint">Um descanso leva <strong>8 horas</strong> e recupera PV igual ao Vigor, PM igual à Mente e <strong>todos</strong> os Pontos Heroicos.</p>
        <p class="lig-hint">Em local inapropriado (sem cama, colchão, peles ou ao menos um saco de dormir), recupera apenas <strong>metade</strong> de tudo. Níveis de ferimento limitam a recuperação de PV.</p>`,
      buttons: [
        { action: "proper", label: "Local apropriado", default: true },
        { action: "rough", label: "Local inapropriado (metade)" },
        { action: "cancel", label: "Cancelar" },
      ],
      rejectClose: false,
    });
    if (!proper || proper === "cancel") return;
    await performRest(actor, { proper: proper === "proper" });
  }

  /** Botão CUIDADOS MÉDICOS: rola Mente para reduzir o nível de ferimento. */
  static async #onMedicalCare() {
    const actor = this.document;
    // Alvo mirado = paciente; sem alvo, cuida de si mesmo.
    const targets = Array.from(game.user?.targets ?? []).map((t) => t.actor).filter(Boolean);
    const patient = targets[0] || actor;
    await performMedicalCare(actor, patient);
  }

  static async #onItemCreate(event, target) {
    const type = target.dataset.type;
    const names = {
      habilidade: "Nova Habilidade",
      complicacao: "Nova Complicação",
      magia: "Nova Magia",
      equipamento: "Novo Equipamento",
      traco: "Novo Traço",
      raca: "Nova Raça",
      heranca: "Nova Herança",
      vocacao: "Nova Vocação",
      organizacao: "Nova Organização",
      carreira: "Nova Carreira",
    };
    await this.document.createEmbeddedDocuments("Item", [
      { name: names[type] || "Novo Item", type },
    ]);
  }

  /* ---------------------------------------------------------------- */
  /*  Ações de Rolagem                                                 */
  /* ---------------------------------------------------------------- */

  /** Rola um atributo primário (2d6 + valor + dados de melhoria). */
  static async #onRollAttribute(event, target) {
    const key = target.dataset.attr;
    const actor = this.document;
    if (!actor.system.attributes?.[key]) return;
    // resolveAttr devolve o TOTAL (base + bônus de atributo), os dados de
    // melhoria já somados (totalDice) e o bônus que vale só na rolagem.
    const attr = resolveAttr(actor, key);

    const labels = {
      forca: "Força",
      agilidade: "Agilidade",
      vigor: "Vigor",
      mente: "Mente",
      percepcao: "Percepção",
    };

    const rm = actor.system?.rollMods || {};
    const rr = rerollFor(actor, key);
    const cr = critFor(actor, key);
    // ADJACÊNCIA: quem está em volta na hora. Numa rolagem da ficha o
    // "alvo" é quem estiver mirado, se houver.
    const adj = adjacencyMods(actor, { key, foe: currentTargetActors()[0] || null });
    await LigeiaCharacterSheet.#rollWithDialog({
      actor,
      label: labels[key] || key,
      attribute: attr.value,
      improvement: attr.dice + (attr.rollDice || 0) + (rm.all?.dice || 0),
      bonus: (rm.all?.bonus || 0) + (attr.rollBonus || 0) + adj.bonus,
      reroll: rr,
      crit: cr,
      forceCrit: hasAutoCrit(actor, key),
    });
  }

  /**
   * Rola um atributo/secundário passando (se configurado) pela caixa de
   * rolagem, que permite ajustar bônus, dados, CD ou a defesa do alvo.
   */
  static async #rollWithDialog({ actor, label, attribute, improvement, bonus, reroll, crit, forceCrit = false }) {
    let imp = improvement;
    let bns = bonus;
    let baseDice = 2;
    let difficulty = null;
    let defAttr = "";

    if (shouldPromptRoll(actor)) {
      const cfg = await promptRollConfig({ title: `${actor.name} — ${label}`, improvement: imp });
      if (!cfg) return; // cancelado
      imp = cfg.improvement;
      baseDice = cfg.baseDice;
      bns += cfg.bonus;
      difficulty = cfg.difficulty;
      defAttr = cfg.defenseAttr || "";
    }

    // Se um atributo de defesa do alvo foi escolhido, o alvo rola a defesa e
    // o resultado dele vira a dificuldade desta rolagem.
    let defResult = null;
    let defActor = null;
    if (defAttr) {
      defActor = currentTargetActors()[0] || null;
      if (defActor) {
        const d = resolveAttr(defActor, defAttr);
        const drm = defActor.system?.rollMods || {};
        const drr = rerollFor(defActor, defAttr, "defense");
        const dcr = critFor(defActor, defAttr, "defense");
        const dImpBase = d.dice + (d.rollDice || 0) + (drm.all?.dice || 0) + (drm.defense?.dice || 0);
        // A caixa da defesa abre para quem controla o alvo (ou o Mestre, se
        // for NPC), respeitando o "sem caixa" DELE.
        let dImp = dImpBase;
        let dBonus = 0;
        let dBaseDice = 2;
        if (shouldPromptRoll(defActor)) {
          const dLabel = CONFIG.LIGEIA?.defenseAttrs?.[defAttr] || defAttr;
          const dcfg = await requestRollConfig(defActor, {
            title: `${defActor.name} — Defesa (${dLabel})`,
            improvement: dImpBase,
            hint: `Rolagem de ${actor.name}. Role o máximo que puder.`,
            showDifficulty: false,
            allowDefense: false,
          });
          if (dcfg) {
            dBonus = dcfg.bonus || 0;
            if (dcfg.improvement != null) dImp = dcfg.improvement;
            dBaseDice = dcfg.baseDice ?? 2;
          }
        }
        defResult = await rollLigeia({
          attribute: d.value,
          improvement: dImp,
          baseDice: dBaseDice,
          bonus: (drm.all?.bonus || 0) + (drm.defense?.bonus || 0) + (d.rollBonus || 0) + dBonus
            + adjacencyMods(defActor, { key: defAttr, category: "defense", foe: actor }).bonus,
          reroll1: drr.reroll1, reroll6: drr.reroll6,
          critBonus: dcr.critBonus, failBonus: dcr.failBonus,
        });
        difficulty = defResult.total;
      }
    }

    const result = await rollLigeia({
      attribute,
      improvement: imp,
      bonus: bns,
      baseDice,
      difficulty,
      reroll1: reroll.reroll1,
      reroll6: reroll.reroll6,
      critBonus: crit.critBonus,
      failBonus: crit.failBonus,
      // Crítico garantido também vale fora do ataque: rolar Força na ficha
      // com o efeito ligado em Força tira 6 nos dados.
      forceCrit,
    });

    const hidden = !!actor.system.rollHidden;
    await postRollToChat({ actor, label, result, hidden });
    if (defResult && defActor) {
      const defLabel = CONFIG.LIGEIA?.defenseAttrs?.[defAttr] || defAttr;
      await postRollToChat({ actor: defActor, label: `Defesa (${defLabel})`, result: defResult, hidden });
    }
  }

  /** Rola um atributo secundário. */
  static async #onRollSecondary(event, target) {
    const key = target.dataset.secondary;
    const actor = this.document;
    const sec = actor.system.secondary;
    if (!sec) return;

    const labels = {
      bloqueio: "Bloqueio",
      esquiva: "Esquiva",
      conjuracao: "Conjuração",
      iniciativa: "Iniciativa",
    };

    // Usa o resolvedor central (já considera dados de efeitos nos secundários)
    const r = resolveAttr(actor, key);
    const rm = actor.system?.rollMods || {};
    const rr = rerollFor(actor, key);
    const cr = critFor(actor, key);
    const adj = adjacencyMods(actor, { key, foe: currentTargetActors()[0] || null });
    await LigeiaCharacterSheet.#rollWithDialog({
      actor,
      label: labels[key] || key,
      attribute: r.value,
      improvement: r.dice + (r.rollDice || 0) + (rm.all?.dice || 0),
      bonus: (rm.all?.bonus || 0) + (r.rollBonus || 0) + adj.bonus,
      reroll: rr,
      crit: cr,
      forceCrit: hasAutoCrit(actor, key),
    });
  }
}
