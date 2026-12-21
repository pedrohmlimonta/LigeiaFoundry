/**
 * Folhas de Item do Ligeia — Foundry V13 (ApplicationV2).
 *
 * Uma classe base genérica + uma PARTS/template por tipo de item.
 */
import { WORDS_BY_TIER, WORD_TARGET_PREFIX, tipagensComoAlvos, weaponTagsOf, weaponTagEntriesOf,
         weaponTagId, WEAPON_TAG_PREFIX, costsForLevel, LEVELED_TYPES, COST_LEVEL_MODES,
         LEVEL_SEQUENCE, levelMeets, activationLevelOf,
         buildPreActivationRef, parsePreActivation, resolvePreActivation,
         REMOVE_FX_MODES, chainTargetKeys, defesasComoAlvos, resistenciasComoAlvos,
         tiposDeCriaturaComoAlvos, CREATURE_TARGET_PREFIX, ADJACENCY_TYPES,
         ITEM_TARGET_PREFIX, WEAPON_ANY_TARGET,
         splitTargetArg, mergeTargetArg, tipagensConhecidas, acoesComoAlvos,
         EMANATION_TARGET_PREFIX, FX_POLARITIES, FX_NATURES,
         FX_POLARITY_FILTERS, FX_NATURE_FILTERS,
         COND_KINDS, COND_OPS, COND_RESOURCES, COND_WHO,
         DURATION_MODES, durationLeftLabel } from "../helpers/effects.mjs";
import { actionEconomyOn, ACTION_TYPES } from "../helpers/actions.mjs";
import { visionModeChoices, lightAnimChoices } from "../helpers/vision.mjs";
import { GRANTABLE_TYPES, GRANTABLE_LABELS, GRANT_DURATION_MODES } from "../helpers/grant.mjs";
import { activateTagInputs } from "../apps/tag-input.mjs";
import { CHAIN_WHEN_LABELS } from "../helpers/dice.mjs";
import { removeEnchantment } from "../helpers/enchant.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/* ================================================================== */
/*  Base                                                              */
/* ================================================================== */
/**
 * Inventário das animações que o SISTEMA guarda num item, para o botão
 * "limpar todas". Conta tanto as puxadas do Automated Animations quanto os
 * caminhos digitados do Sequencer.
 *
 * NÃO inclui `flags.autoanimations` (a animação configurada no módulo): ela é
 * a FONTE de onde se puxa e continua intacta.
 *
 * @param {Item} item
 * @returns {{total:number, itemFx:number, acoes:number, efeitos:number}}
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

/**
 * Árvore do que uma ação pode ativar antes de rolar: os OUTROS itens da
 * mesma ficha, cada um com seus efeitos e suas ações.
 *
 * O próprio item fica de fora (uma ação que liga o item dela mesma não tem
 * para onde ir), mas as OUTRAS ações do mesmo item entram — encadear duas
 * ações do mesmo golpe é justamente um dos usos.
 *
 * @param {Actor} actor
 * @param {Item}  itemAtual
 * @returns {Array<{nome:string, entradas:Array<{ref:string, rotulo:string}>}>}
 */
export function opcoesDeAtivacaoPrevia(actor, itemAtual) {
  const grupos = [];
  for (const it of actor?.items || []) {
    const entradas = [];
    const ehOAtual = it.id === itemAtual?.id;

    // O item inteiro (só faz sentido no que é ativável, e não nele mesmo).
    if (!ehOAtual && it.system?.mode === "active") {
      entradas.push({
        ref: buildPreActivationRef("item", it.id, 0, it.name),
        rotulo: `${it.name} — ligar o item`,
      });
    }
    // Efeitos soltos do item.
    if (!ehOAtual) {
      (it.system?.effects || []).forEach((e, idx) => {
        const nome = e?.label || `${e?.type || "efeito"} ${e?.target || ""}`.trim();
        entradas.push({
          ref: buildPreActivationRef("effect", it.id, idx, it.name),
          rotulo: `${it.name} — efeito: ${nome}`,
        });
      });
    }
    // Ações — inclusive as do próprio item, menos nenhuma: a que está sendo
    // editada é filtrada na hora de montar o select de cada linha.
    (it.system?.actions || []).forEach((a, idx) => {
      entradas.push({
        ref: buildPreActivationRef("action", it.id, idx, it.name),
        rotulo: `${it.name} — ação: ${a?.label || "Ação"}`,
      });
    });

    if (entradas.length) grupos.push({ nome: it.name, entradas });
  }
  return grupos;
}

/**
 * HTML do select de uma linha de ativação prévia, com a opção escolhida
 * marcada. Quando a referência guardada não existe mais nesta ficha, ela
 * entra como uma opção própria para não sumir calada da ficha.
 *
 * @param {Array} grupos  saída de opcoesDeAtivacaoPrevia
 * @param {string} escolhido  ref guardada
 * @param {boolean} perdido  a ref não resolve nesta ficha
 * @returns {string}
 */
export function htmlDeOpcoesPre(grupos, escolhido, perdido) {
  const esc = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
  const sel = (v) => (v === escolhido ? " selected" : "");
  let out = `<option value=""${escolhido ? "" : " selected"}>— escolha o que ativar —</option>`;
  if (perdido) {
    const { itemName } = parsePreActivation(escolhido);
    out += `<option value="${esc(escolhido)}" selected>⚠ ${esc(itemName || escolhido)} (fora desta ficha)</option>`;
  }
  for (const g of grupos) {
    const linhas = g.entradas
      .map((e) => `<option value="${esc(e.ref)}"${sel(e.ref)}>${esc(e.rotulo)}</option>`)
      .join("");
    out += `<optgroup label="${esc(g.nome)}">${linhas}</optgroup>`;
  }
  return out;
}

export function contarAnimacoes(item) {
  const sys = item?.system || {};
  const temCfg = (c) => !!(c && typeof c === "object" && Object.keys(c).length > 0);
  const temTexto = (s) => !!String(s || "").trim();
  let itemFx = 0, acoes = 0, efeitos = 0;

  if (temCfg(sys.fxAaConfig)) itemFx++;
  if (temTexto(sys.fxFile)) itemFx++;

  for (const a of sys.actions || []) {
    if (temCfg(a?.aaConfig)) acoes++;
    if (temTexto(a?.animFile)) acoes++;
    for (const fx of a?.appliesEffects || []) {
      if (temCfg(fx?.fxAaConfig)) efeitos++;
      if (temTexto(fx?.fxFile)) efeitos++;
    }
  }
  return { total: itemFx + acoes + efeitos, itemFx, acoes, efeitos };
}

class LigeiaItemSheetBase extends HandlebarsApplicationMixin(ItemSheetV2) {
  /** @override Preserva a rolagem (corpo + caixas de texto) entre re-renders
   *  — o submitOnChange re-renderiza a cada campo editado. */
  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState(partId, newElement, priorElement, state);
    state.ligScroll = { root: [priorElement.scrollTop || 0, priorElement.scrollLeft || 0], inner: [] };
    priorElement.querySelectorAll(".lig-rendered").forEach((el, i) => {
      if (el.scrollTop || el.scrollLeft) state.ligScroll.inner.push([i, el.scrollTop, el.scrollLeft]);
    });
  }

  /** @override */
  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState(partId, newElement, priorElement, state);
    const saved = state.ligScroll;
    if (!saved) return;
    newElement.scrollTop = saved.root[0];
    newElement.scrollLeft = saved.root[1];
    const boxes = newElement.querySelectorAll(".lig-rendered");
    for (const [i, top, left] of saved.inner) {
      if (boxes[i]) {
        boxes[i].scrollTop = top;
        boxes[i].scrollLeft = left;
      }
    }
  }

  static DEFAULT_OPTIONS = {
    classes: ["ligeia", "sheet", "item"],
    position: { width: 560, height: 620 },
    window: { resizable: true },
    // Permite soltar Macros (e outros) sobre o editor de ações.
    dragDrop: [{ dragSelector: null, dropSelector: null }],
    form: {
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      addEffect: LigeiaItemSheetBase._onAddEffect,
      removeEffect: LigeiaItemSheetBase._onRemoveEffect,
      addCost: LigeiaItemSheetBase._onAddCost,
      removeCost: LigeiaItemSheetBase._onRemoveCost,
      addMeta: LigeiaItemSheetBase._onAddMeta,
      removeMeta: LigeiaItemSheetBase._onRemoveMeta,
      addListItem: LigeiaItemSheetBase._onAddListItem,
      removeListItem: LigeiaItemSheetBase._onRemoveListItem,
      addProgressionItem: LigeiaItemSheetBase._onAddProgressionItem,
      removeProgressionItem: LigeiaItemSheetBase._onRemoveProgressionItem,
      removeTrait: LigeiaItemSheetBase._onRemoveTrait,
      removeKeySkill: LigeiaItemSheetBase._onRemoveKeySkill,
      addAction: LigeiaItemSheetBase._onAddAction,
      duplicateAction: LigeiaItemSheetBase._onDuplicateAction,
      removeAction: LigeiaItemSheetBase._onRemoveAction,
      addAppliesEffect: LigeiaItemSheetBase._onAddAppliesEffect,
      removeAppliesEffect: LigeiaItemSheetBase._onRemoveAppliesEffect,
      addExtraDamage: LigeiaItemSheetBase._onAddExtraDamage,
      removeExtraDamage: LigeiaItemSheetBase._onRemoveExtraDamage,
      removeSummon: LigeiaItemSheetBase._onRemoveSummon,
      removeItemSummon: LigeiaItemSheetBase._onRemoveItemSummon,
      removeTransform: LigeiaItemSheetBase._onRemoveTransform,
      removeGrant: LigeiaItemSheetBase._onRemoveGrant,
      removeFxGrant: LigeiaItemSheetBase._onRemoveFxGrant,
      removeMacro: LigeiaItemSheetBase._onRemoveMacro,
      toggleMacro: LigeiaItemSheetBase._onToggleMacro,
      openMacro: LigeiaItemSheetBase._onOpenMacro,
      openAnimDb: LigeiaItemSheetBase._onOpenAnimDb,
      testAnim: LigeiaItemSheetBase._onTestAnim,
      pullAnim: LigeiaItemSheetBase._onPullAnim,
      pullFxAnim: LigeiaItemSheetBase._onPullFxAnim,
      clearAllAnims: LigeiaItemSheetBase._onClearAllAnims,
      removeEnchantment: LigeiaItemSheetBase._onRemoveEnchantment,
      addPreActivation: LigeiaItemSheetBase._onAddPreActivation,
      removePreActivation: LigeiaItemSheetBase._onRemovePreActivation,
      addChainAction: LigeiaItemSheetBase._onAddChainAction,
      removeChainAction: LigeiaItemSheetBase._onRemoveChainAction,
      addRemoveEffect: LigeiaItemSheetBase._onAddRemoveEffect,
      removeRemoveEffect: LigeiaItemSheetBase._onRemoveRemoveEffect,
      clearFxAnim: LigeiaItemSheetBase._onClearFxAnim,
      clearAnim: LigeiaItemSheetBase._onClearAnim,
      toggleAnim: LigeiaItemSheetBase._onToggleAnim,
    },
  };

  /**
   * Protege os campos de array (effects, costs, metamagics, skillList) de
   * serem apagados quando o formulário é submetido sem inputs deles.
   *
   * As alterações nesses arrays acontecem SOMENTE pelos botões de
   * adicionar/remover (que chamam document.update diretamente). Aqui
   * garantimos que um submit normal do formulário (ex.: editar o nome)
   * não sobrescreva esses arrays com vazio.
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
      // Durante uma adição/remoção programática (_appendToArray/_removeFromArray),
      // NÃO reconstrói os arrays a partir do form: o update já traz o array
      // correto e o form ainda reflete o estado antigo. Reconstruir aqui
      // sobrescreveria a operação (causava o bug de "não cria ação ao reabrir").
      if (this.#arrayOpInProgress) {
        for (const key of ["actions", "effects", "costs", "metamagics", "skillList",
                           "progressionList", "grantedTraits", "keySkills"]) {
          delete sys[key];
        }
        return submitData;
      }

      // ALVOS COM ARGUMENTO: o seletor manda o prefixo e o campo ao lado o
      // texto; aqui os dois voltam a ser um valor só ("item:Espada Longa").
      const juntarAlvos = (lista, campo) => {
        const arr = Array.isArray(lista) ? lista
          : (lista && typeof lista === "object" ? Object.values(lista) : []);
        for (const e of arr) mergeTargetArg(e, campo);
      };
      juntarAlvos(sys.effects, "target");
      // O mesmo para os efeitos aplicáveis de cada ação.
      {
        const acoes = Array.isArray(sys.actions) ? sys.actions
          : (sys.actions && typeof sys.actions === "object" ? Object.values(sys.actions) : []);
        for (const ac of acoes) juntarAlvos(ac?.appliesEffects, "fxTarget");
      }
      // O bloco da circunstância só é desenhado com o condicional ligado:
      // sem preservar, desligar a caixa apagaria o que foi configurado.
      const efeitosAtuais = this.document.system?.effects || [];
      const efeitosForm = Array.isArray(sys.effects) ? sys.effects
        : (sys.effects && typeof sys.effects === "object" ? Object.values(sys.effects) : []);
      efeitosForm.forEach((e, i) => {
        if (!e) return;
        const velho = efeitosAtuais[i]?.conditional;
        if (!velho) return;
        e.conditional = e.conditional === undefined
          ? foundry.utils.deepClone(velho)
          : { ...velho, ...e.conditional };
      });
      const acoesBrutas = Array.isArray(sys.actions) ? sys.actions
        : (sys.actions && typeof sys.actions === "object" ? Object.values(sys.actions) : []);
      for (const a of acoesBrutas) juntarAlvos(a?.appliesEffects, "fxTarget");

      // Converte um objeto indexado do form ({0:{...},1:{...}}) em array.
      // Ignora chaves que não sejam índices inteiros: um `name` malformado no
      // template (ex.: "system.actions..extraDamage.0.formula") vira a chave ""
      // no expandObject e, somada ao índice 0 real, sobrescrevia a ação inteira
      // com um objeto incompleto — que o DataModel então preenchia com os
      // valores padrão, "zerando" a ação a cada digitada.
      const indexedToArray = (obj) => {
        if (Array.isArray(obj)) return obj;
        if (!obj || typeof obj !== "object") return [];
        return Object.keys(obj)
          .filter((k) => /^\d+$/.test(k))
          .sort((a, b) => Number(a) - Number(b))
          .map((k) => obj[k]);
      };

      // ----- Reconstrói o array system.actions a partir do form -----
      // Descobre quantas ações existem contando os campos .label.
      const actionLabels = form?.querySelectorAll?.('[name^="system.actions."][name$=".label"]');
      if (actionLabels && actionLabels.length) {
        // Converte o objeto indexado (expandObject) em array ordenado.
        let arr = indexedToArray(sys.actions);
        // Remove buracos ANTES de mexer (evita arr[i] undefined).
        arr = arr.filter((v) => v !== undefined && v !== null);
        // Campos que NÃO têm input no form (a macro é vinculada por
        // drag&drop e gerida pelos botões). Preserva-os a partir do
        // documento atual para não serem zerados num submit normal.
        const current = this.document.system.actions || [];
        for (let i = 0; i < arr.length; i++) {
          const cur = current[i] || {};
          if (arr[i].macroUuid === undefined) arr[i].macroUuid = cur.macroUuid || "";
          if (arr[i].macroName === undefined) arr[i].macroName = cur.macroName || "";
          if (arr[i].macroEnabled === undefined) arr[i].macroEnabled = cur.macroEnabled ?? true;
          // Animação por ação (sem input no form): preserva do documento.
          if (arr[i].aaConfig === undefined) arr[i].aaConfig = cur.aaConfig ?? null;
          if (arr[i].aaName === undefined) arr[i].aaName = cur.aaName || "";
          if (arr[i].aaEnabled === undefined) arr[i].aaEnabled = cur.aaEnabled ?? true;
          // Custo de ação: o seletor só existe com a economia de ações
          // ligada, então sem ela o campo não vem no form e seria zerado.
          if (arr[i].actionCost === undefined) arr[i].actionCost = cur.actionCost || "none";
          // REAÇÃO DE DEFESA: os dois campos só são desenhados com a caixa
          // marcada, e o custo é imposto — uma defesa é sempre uma reação,
          // não adianta a pessoa escolher outra coisa no seletor.
          // A conjuração de equipamentos é montada por arraste: um submit
          // parcial não a traz, e sem isto a lista sumiria.
          if (arr[i].itemSummons === undefined) arr[i].itemSummons = cur.itemSummons || [];
          if (arr[i].itemSummonCount === undefined) arr[i].itemSummonCount = cur.itemSummonCount || "1";
          if (arr[i].defenseRollAttr === undefined) arr[i].defenseRollAttr = cur.defenseRollAttr || "";
          if (arr[i].defenseVs === undefined) arr[i].defenseVs = cur.defenseVs || "any";
          if (arr[i].animVolume === undefined) arr[i].animVolume = cur.animVolume ?? 0.8;
          // O gatilho só é desenhado com a caixa marcada: trocar de aba e
          // voltar não pode perder o que estava configurado nele.
          if (arr[i].rollTrigger === undefined) arr[i].rollTrigger = cur.rollTrigger || {};
          else if (arr[i].rollTrigger.attr === undefined && cur.rollTrigger) {
            arr[i].rollTrigger = { ...cur.rollTrigger, ...arr[i].rollTrigger };
          }
          if (arr[i].defenseRollTriggers === undefined) arr[i].defenseRollTriggers = false;
          if (arr[i].isDefense || arr[i].isReaction) arr[i].actionCost = "reaction";
          // "Aplicar todos os efeitos" é uma caixa: desmarcada não vem no
          // formulário, e sem isto ela voltaria sozinha para marcada.
          if (arr[i].applyAllEffects === undefined) arr[i].applyAllEffects = false;
          // Sustentação da emanação: mesmo caso do custo de ação.
          if (arr[i].persistSustain === undefined) arr[i].persistSustain = cur.persistSustain || "none";
          // Duração da emanação: o seletor e o número só são desenhados com a
          // emanação ligada, e o número também desaparece nos modos que não
          // pedem conta (cena, permanente) — preserva os dois.
          if (arr[i].persistDurationMode === undefined) {
            arr[i].persistDurationMode = cur.persistDurationMode || "rounds";
          }
          if (arr[i].persistRounds === undefined) arr[i].persistRounds = cur.persistRounds ?? "0";
          // Formas da transformação: mesma história da conjuração.
          const tr = arr[i].transforms;
          if (tr && !Array.isArray(tr) && typeof tr === "object") {
            arr[i].transforms = indexedToArray(tr);
          } else if (tr === undefined) {
            arr[i].transforms = foundry.utils.deepClone(cur.transforms || []);
          }
          if (arr[i].transformRounds === undefined) arr[i].transformRounds = cur.transformRounds ?? "0";
          if (arr[i].transformDurationMode === undefined) {
            arr[i].transformDurationMode = cur.transformDurationMode || "rounds";
          }
          // Criaturas conjuradas: a lista é montada por drag&drop, então um
          // submit parcial não a traz. Objeto indexado → array; ausente →
          // preserva o que está no documento.
          // Itens concedidos: a lista é montada por drag&drop, como a das
          // criaturas — um submit parcial não a traz.
          const gr = arr[i].grants;
          if (gr && !Array.isArray(gr) && typeof gr === "object") {
            arr[i].grants = indexedToArray(gr);
          } else if (gr === undefined) {
            arr[i].grants = foundry.utils.deepClone(cur.grants || []);
          }
          // O campo da conta some nos modos que não pedem número — sem
          // preservar, voltar para "rodadas" mostraria 0 no lugar do que
          // estava configurado.
          if (Array.isArray(arr[i].grants)) {
            const antigos = cur.grants || [];
            arr[i].grants.forEach((g, j) => {
              if (!g) return;
              if (g.durationMode === undefined) g.durationMode = antigos[j]?.durationMode || "effect";
              if (g.durationRounds === undefined) g.durationRounds = antigos[j]?.durationRounds ?? "0";
            });
          }
          const su = arr[i].summons;
          if (su && !Array.isArray(su) && typeof su === "object") {
            arr[i].summons = indexedToArray(su);
          } else if (su === undefined) {
            arr[i].summons = foundry.utils.deepClone(cur.summons || []);
          }
          // A sustentação de cada criatura só tem seletor com a economia de
          // ações ligada: sem ela, preserva o que está gravado.
          if (Array.isArray(arr[i].summons)) {
            const antigos = cur.summons || [];
            arr[i].summons.forEach((s, j) => {
              if (!s) return;
              if (s.sustain === undefined) s.sustain = antigos[j]?.sustain || "none";
              // O número próprio some do formulário enquanto a linha segue o
              // número geral — sem preservar, destravar "geral" mostraria 1
              // no lugar do que estava configurado.
              if (s.count === undefined) s.count = antigos[j]?.count ?? "1";
              // A duração: cena e permanente não pedem número, então o campo
              // da conta sai do formulário — sem preservar, voltar para
              // rodadas mostraria 0 no lugar do que estava configurado.
              if (s.durationMode === undefined) s.durationMode = antigos[j]?.durationMode || "rounds";
              if (s.rounds === undefined) s.rounds = antigos[j]?.rounds ?? "0";
            });
          }
          // O número geral só é desenhado quando há criaturas na lista.
          if (arr[i].summonCount === undefined) arr[i].summonCount = cur.summonCount ?? "1";
          // Custo escolhido na ativação: um submit parcial (vindo de um
          // botão, não do formulário inteiro) não traz o sub-objeto, e o
          // DataModel o devolveria aos valores iniciais — desligando a
          // configuração a cada clique. Preserva o que está no documento.
          if (arr[i].variableCost === undefined) {
            arr[i].variableCost = foundry.utils.deepClone(cur.variableCost || {});
          } else if (cur.variableCost) {
            arr[i].variableCost = { ...cur.variableCost, ...arr[i].variableCost };
          }
          // A caixa "mostrar botão na ficha" só é desenhada enquanto a ação
          // for alvo de uma cadeia. Tirar a cadeia faria o campo sumir do
          // formulário e voltar ao padrão — preserva o que estava escolhido.
          if (arr[i].showInSheet === undefined) arr[i].showInSheet = cur.showInSheet ?? false;
          // Cada ação pode ter appliesEffects como objeto indexado {0:{...}}
          // vindo do form → converte para array.
          const fx = arr[i].appliesEffects;
          if (fx && !Array.isArray(fx) && typeof fx === "object") {
            arr[i].appliesEffects = indexedToArray(fx);
          }
          // A animação puxada de cada efeito NÃO tem input no form (vem do
          // botão), então precisa ser preservada do documento — senão sumiria
          // na primeira digitada em qualquer outro campo.
          if (Array.isArray(arr[i].appliesEffects)) {
            const fxAtuais = cur.appliesEffects || [];
            for (let j = 0; j < arr[i].appliesEffects.length; j++) {
              const novo = arr[i].appliesEffects[j];
              const velho = fxAtuais[j] || {};
              if (!novo) continue;
              if (novo.fxAaConfig === undefined) novo.fxAaConfig = velho.fxAaConfig ?? null;
              if (novo.fxAaName === undefined) novo.fxAaName = velho.fxAaName || "";
              // A sustentação do efeito só tem seletor com a economia de
              // ações ligada: sem ela, preserva o que está gravado.
              if (novo.fxSustain === undefined) novo.fxSustain = velho.fxSustain || "none";
              // O "a cada quantos" só é desenhado nos tipos de adjacência:
              // trocar o tipo e voltar não pode perder o que estava lá.
              if (novo.fxPer === undefined) novo.fxPer = velho.fxPer ?? "1";
              // Os campos de luz só existem no tipo "Luz pessoal", pelo mesmo
              // motivo. A caixa "na área" é checkbox: ausente no formulário
              // significa desmarcada, então só vale preservar quando a linha
              // inteira de luz não foi desenhada.
              if (novo.fxLightDim === undefined) {
                novo.fxLightDim = velho.fxLightDim ?? "";
                novo.fxLightColor = velho.fxLightColor ?? "";
                novo.fxLightAlpha = velho.fxLightAlpha ?? "0.5";
                novo.fxLightSpeed = velho.fxLightSpeed ?? "5";
                novo.fxLightIntensity = velho.fxLightIntensity ?? "5";
                novo.fxLightArea = velho.fxLightArea ?? false;
                novo.fxLightDark = velho.fxLightDark ?? false;
                novo.fxLightPriority = velho.fxLightPriority ?? "0";
              }
              // O recorte por ação só é desenhado quando o alvo é um item.
              if (novo.fxTargetAction === undefined) {
                novo.fxTargetAction = velho.fxTargetAction ?? "";
              }
              // Os itens que o efeito traz são montados por drag&drop: um
              // submit parcial não os traz, e sem isto sumiriam.
              const g = novo.grants;
              if (g && !Array.isArray(g) && typeof g === "object") {
                novo.grants = indexedToArray(g);
              } else if (g === undefined) {
                novo.grants = foundry.utils.deepClone(velho.grants || []);
              }
              // O bloco da circunstância só é desenhado com o condicional
              // ligado: sem preservar, desligar a caixa apagaria o que foi
              // configurado, e religá-la começaria do zero.
              if (novo.conditional === undefined) {
                novo.conditional = foundry.utils.deepClone(velho.conditional || {});
              } else if (velho.conditional) {
                novo.conditional = { ...velho.conditional, ...novo.conditional };
              }
            }
          }
          // Idem para o dano extra (objeto indexado → array).
          const xd = arr[i].extraDamage;
          if (xd && !Array.isArray(xd) && typeof xd === "object") {
            arr[i].extraDamage = indexedToArray(xd);
          }
          // Ativações prévias: mesmo tratamento (objeto indexado → array).
          // Sem isto, digitar em qualquer campo da ação apagaria a lista,
          // como acontecia com o dano extra.
          const pa = arr[i].preActivations;
          if (pa && !Array.isArray(pa) && typeof pa === "object") {
            arr[i].preActivations = indexedToArray(pa);
          } else if (pa === undefined) {
            arr[i].preActivations = foundry.utils.deepClone(cur.preActivations || []);
          }
          // Ações em cadeia: mesmo tratamento.
          const ca = arr[i].chainActions;
          if (ca && !Array.isArray(ca) && typeof ca === "object") {
            arr[i].chainActions = indexedToArray(ca);
          } else if (ca === undefined) {
            arr[i].chainActions = foundry.utils.deepClone(cur.chainActions || []);
          }
          // Efeitos removidos: idem.
          const re = arr[i].removesEffects;
          if (re && !Array.isArray(re) && typeof re === "object") {
            arr[i].removesEffects = indexedToArray(re);
          } else if (re === undefined) {
            arr[i].removesEffects = foundry.utils.deepClone(cur.removesEffects || []);
          }
          // DRENO: como o movimento, os subcampos só aparecem no form com a
          // caixa marcada — sem mesclar, desmarcar apagaria a configuração.
          if (arr[i].drain === undefined) {
            if (cur.drain) arr[i].drain = foundry.utils.deepClone(cur.drain);
          } else if (typeof arr[i].drain === "object") {
            arr[i].drain = foundry.utils.mergeObject(
              foundry.utils.deepClone(cur.drain || {}),
              arr[i].drain,
              { inplace: false },
            );
          }
          // Movimento: os subcampos só aparecem no form quando visíveis, então
          // mesclamos com o que já está salvo para não perder configuração.
          if (arr[i].movement === undefined) {
            if (cur.movement) arr[i].movement = foundry.utils.deepClone(cur.movement);
          } else if (typeof arr[i].movement === "object") {
            arr[i].movement = foundry.utils.mergeObject(
              foundry.utils.deepClone(cur.movement || {}),
              arr[i].movement,
              { inplace: false },
            );
          }
        }
        sys.actions = arr;
      } else {
        // Form sem nenhum campo de ação → preserva o documento.
        delete sys.actions;
      }

      for (const key of ["effects", "costs", "metamagics", "skillList"]) {
        // Conta quantos índices existem no form para esta chave.
        const inputs = form?.querySelectorAll?.(`[name^="system.${key}."]`) || [];
        if (inputs.length === 0) {
          // O form não tem nenhum input deste array → preserva o que já
          // está no documento (não sobrescreve com vazio).
          delete sys[key];
        } else {
          // Reconstrói o array a partir do objeto indexado do form.
          if (sys[key] && !Array.isArray(sys[key]) && typeof sys[key] === "object") {
            sys[key] = Object.keys(sys[key])
              .sort((a, b) => Number(a) - Number(b))
              .map((k) => sys[key][k]);
          }
          // Se virou array, garante que não há buracos (índices faltando).
          if (Array.isArray(sys[key])) {
            sys[key] = sys[key].filter((v) => v !== undefined && v !== null);
          }
        }
      }
    }
    return submitData;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.document;
    context.item = item;
    context.system = item.system;
    context.editable = this.isEditable;
    context.isGM = game.user.isGM;

    // Expõe os arrays no NÍVEL RAIZ do contexto, pois os partials
    // (effects.hbs, costs.hbs, etc.) usam {{#each effects}} / {{#each costs}}
    // herdando o contexto do pai. Sem isto, iteram sobre undefined.
    context.effects = item.system.effects || [];
    context.costs = item.system.costs || [];
    context.metamagics = item.system.metamagics || [];
    context.skillList = item.system.skillList || [];
    context.mode = item.system.mode;
    context.active = item.system.active;

    // Opções para selects
    context.attrChoices = {
      forca: "Força",
      agilidade: "Agilidade",
      vigor: "Vigor",
      mente: "Mente",
      percepcao: "Percepção",
    };
    context.effectTypes = {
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
    // ECONOMIA DE AÇÕES: os seletores de custo de ação só aparecem com a
    // mecânica ligada nas opções do mundo.
    context.actionEconomy = actionEconomyOn();
    context.actionCostChoices = {
      none: "— nenhuma ação —",
      ...Object.fromEntries(Object.entries(ACTION_TYPES).map(([k, d]) => [k, d.label])),
    };
    // CLASSIFICAÇÃO dos efeitos (polaridade e natureza) e os filtros que a
    // dissipação usa para alcançar só uma parte deles.
    // CONDICIONAL: as listas da circunstância que liga um efeito ou um item.
    context.durationModes = DURATION_MODES;
    // Rótulos dos tipos que podem ser concedidos, para a etiqueta da linha.
    context.grantableLabels = GRANTABLE_LABELS;
    // "Enquanto o efeito durar" mais as durações de sempre.
    context.grantDurationModes = GRANT_DURATION_MODES;
    context.condKinds = COND_KINDS;
    context.condOps = COND_OPS;
    context.condResources = COND_RESOURCES;
    context.condWho = COND_WHO;
    context.condAttributes = {
      forca: "Força", agilidade: "Agilidade", vigor: "Vigor", mente: "Mente", percepcao: "Percepção",
      bloqueio: "Bloqueio", esquiva: "Esquiva", conjuracao: "Conjuração",
      iniciativa: "Iniciativa", deslocamento: "Deslocamento",
    };
    context.fxPolarities = FX_POLARITIES;
    context.fxNatures = FX_NATURES;
    context.fxPolarityFilters = FX_POLARITY_FILTERS;
    context.fxNatureFilters = FX_NATURE_FILTERS;
    context.costResources = {
      mp: "Mana (PM)",
      hp: "Vida (PV)",
      hpTemp: "Vida temporária",
      heroic: "Ponto Heroico",
    };
    // CUSTO POR ESTADO: só habilidades e complicações têm níveis, então só
    // nelas aparece o seletor de estado e a trava de custo conjunto.
    const NIVEIS = { B: "Básico", A: "Avançado", E: "Épico/Especial" };
    context.hasLevels = LEVELED_TYPES.includes(item.type);
    if (context.hasLevels) {
      context.costLevels = COST_LEVEL_MODES;
      context.levelLabel = NIVEIS[item.system?.level || "B"] || item.system?.level;
      context.itemWord = item.type === "complicacao" ? "complicação" : "habilidade";
      // Prévia do que CADA nível de ativação cobra. Com os modos "+" na
      // mistura, a conta deixa de ser óbvia só olhando as linhas soltas.
      const resLabels = { mp: "PM", hp: "PV", hpTemp: "PV temp.", heroic: "PH" };
      const temValor = (c) => String(c.value ?? "").trim() && String(c.value) !== "0";
      const textoDe = (lista) => lista.filter(temValor)
        .map((c) => `${c.value} ${resLabels[c.resource] || c.resource}`).join(" + ");
      context.costPreview = LEVEL_SEQUENCE
        .filter((n) => levelMeets(item.system?.level || "B", n))
        .map((n) => ({
          nivel: n,
          label: NIVEIS[n],
          texto: textoDe(costsForLevel(item, n)) || "nada",
          atual: n === activationLevelOf(item),
        }));
    }
    context.arcaneWords = (CONFIG.LIGEIA?.arcaneWords || []).reduce((acc, w) => {
      acc[w] = w.charAt(0).toUpperCase() + w.slice(1);
      return acc;
    }, {});
    // Quantos campos de palavra arcana mostrar: o círculo decide.
    const limitePalavras = WORDS_BY_TIER[item.system?.tier] ?? 1;
    context.wordSlots = { second: limitePalavras >= 2, third: limitePalavras >= 3 };

    // Opções para o bloco de AÇÃO (ataque/defesa/dano)
    context.attackAttrs = CONFIG.LIGEIA?.attackAttrs || {};
    context.defenseAttrs = CONFIG.LIGEIA?.defenseAttrs || {};
    // Atributos do alvo que podem ser somados à dificuldade fixa. Inclui
    // "nenhum" + primários + especiais (conjuração, iniciativa, esquiva,
    // bloqueio). "iniciativa" não está em attackAttrs, então é incluída aqui.
    context.difficultyAttrChoices = {
      nenhum: "Nenhum",
      forca: "Força",
      agilidade: "Agilidade",
      vigor: "Vigor",
      mente: "Mente",
      percepcao: "Percepção",
      conjuracao: "Conjuração",
      iniciativa: "Iniciativa",
      esquiva: "Esquiva",
      bloqueio: "Bloqueio",
    };
    context.damageTypes = CONFIG.LIGEIA?.damageTypes || {};
    // Tipos de dano + opção "qualquer" para o seletor de RD nos efeitos
    context.damageTypesWithAny = { "": "Qualquer", ...(CONFIG.LIGEIA?.damageTypes || {}) };

    // ----- Opções de ALVO por tipo de efeito -----
    // Condições e suas escolhas (id → label) — declaradas antes de TARGETS,
    // que as usa como alvos do tipo "condition".
    const condDefs = CONFIG.LIGEIA?.conditions || {};
    const condChoices = Object.fromEntries(Object.entries(condDefs).map(([id, d]) => [id, d.label]));
    // Categorias de tamanho (para a raça e para os efeitos de tamanho)
    const sizeDefs = CONFIG.LIGEIA?.sizes || {};
    const sizeChoices = Object.fromEntries(
      Object.entries(sizeDefs).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0)).map(([id, d]) => [id, d.label || id]),
    );
    context.sizeChoices = sizeChoices;
    // Alvos do efeito de tamanho: mover categorias ou fixar uma delas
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
      none: { all: "—" },
    };
    context.targetOptions = TARGETS;

    const dmgChoices = { all: "Qualquer", ...(CONFIG.LIGEIA?.damageTypes || {}) };
    // Alvos por tipo de efeito (para o select contextual de appliesEffects)
    // `fx` (quando vem) deixa a lista depender da própria linha: a animação
    // de uma fonte de ESCURIDÃO sai de outro registro do Foundry, e uma
    // animação de luz posta numa fonte negativa é ignorada.
    const targetsForType = (type, fx = null) => {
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
    };

    // Ações do item (lista). Cada efeito aplicado recebe targetChoices conforme seu tipo.
    const aaActive = !!game.modules.get("autoanimations")?.active;
    const seqActive = !!game.modules.get("sequencer")?.active;
    context.aaActive = aaActive;
    context.seqActive = seqActive;
    // Botão "limpar todas as animações": só aparece quando há o que limpar.
    context.animInventory = contarAnimacoes(item);
    // Encantamentos recebidos, com um resumo legível do que cada um faz.
    // TIPAGENS da arma: o campo de etiquetas da ficha do equipamento.
    // As já escolhidas viram etiquetas; as sugestões são as do livro mais
    // as que outras armas do mundo já inventaram.
    if (item.type === "equipamento") {
      const escolhidas = weaponTagEntriesOf(item);
      context.weaponTags = escolhidas;
      context.tagsCount = escolhidas.length;
      const jaTem = new Set(escolhidas.map((t) => t.id));
      // tipagensComoAlvos já junta livro + inventadas pelo mundo; aqui só
      // tiramos o prefixo de alvo e o "qualquer tipagem", que não é tipagem.
      const sugestoes = [];
      for (const [alvo, rotulo] of Object.entries(tipagensComoAlvos())) {
        if (!alvo.startsWith(WEAPON_TAG_PREFIX)) continue;
        const id = alvo.slice(WEAPON_TAG_PREFIX.length);
        if (jaTem.has(id)) continue;
        sugestoes.push({ id, label: rotulo.replace(/^Arma — /, "") });
      }
      context.weaponTagOptionsJson = JSON.stringify(sugestoes);
    }

    context.enchantments = (item.system?.enchantments || []).map((e) => ({
      ...e,
      duracaoTexto: (e.until != null)
        ? durationLeftLabel({ until: e.until })
        : ((e.remaining > 0) ? `${e.remaining} rodada(s)` : ""),
      resumo: (e.effects || [])
        .map((x) => `${x.type} ${Number(x.value) >= 0 ? "+" : ""}${x.value} ${x.target || ""}`.trim())
        .join(", "),
    }));
    context.animPlacements = {
      cast: "No conjurador",
      target: "No alvo",
      ranged: "Projétil (origem → alvo)",
    };
    // ATIVAÇÕES PRÉVIAS: a árvore do que dá para ligar antes da ação são os
    // OUTROS itens da mesma ficha — com seus efeitos e ações. Sem ficha (item
    // de mundo ou de compêndio) não há o que listar.
    const ator = item.parent?.documentName === "Actor" ? item.parent : null;
    context.hasParentActor = !!ator;
    const arvorePre = ator ? opcoesDeAtivacaoPrevia(ator, item) : [];
    // A cadeia só encadeia AÇÕES — ligar um item ou um efeito solto é o que
    // as ativações prévias fazem, antes da rolagem.
    const arvoreAcoes = arvorePre
      .map((g) => ({ ...g, entradas: g.entradas.filter((e) => e.ref.startsWith("action|")) }))
      .filter((g) => g.entradas.length);
    context.chainWhenChoices = CHAIN_WHEN_LABELS;
    context.removeFxModes = REMOVE_FX_MODES;
    // Sugestões do campo de tipagem de arma (datalist).
    context.weaponTagSuggestions = tipagensConhecidas();
    context.drainResources = { hp: "Vida (PV)", mp: "Mana (PM)", heroic: "Pontos Heroicos", hpTemp: "Sobrevida" };
    context.drainFromChoices = {
      both: "Todo o dano",
      base: "Só o dano base",
      scaling: "Só o escalonado",
    };
    context.conditionChoices = condChoices;
    context.chainTargetChoices = {
      own: "Alvos dela mesma",
      same: "Os mesmos desta",
      hitOnly: "Só os acertados",
      pick: "Variável (escolher na hora)",
    };

    // Quais ações DESTE item são alvo de alguma cadeia da ficha: só nelas
    // a caixa "mostrar botão" faz diferença, então só nelas ela aparece.
    const alvosDeCadeia = ator ? chainTargetKeys(ator) : new Set();
    const quemEncadeia = (idx) => {
      if (!ator) return "";
      const nomes = [];
      for (const it of ator.items || []) {
        for (const acao of it.system?.actions || []) {
          for (const elo of acao?.chainActions || []) {
            if (!elo || elo.enabled === false || !elo.ref) continue;
            const alvo = resolvePreActivation(ator, elo.ref);
            if (alvo?.kind !== "action") continue;
            if (alvo.item.id !== item.id || alvo.index !== idx) continue;
            const nome = `${it.name} — ${acao.label || "Ação"}`;
            if (!nomes.includes(nome)) nomes.push(nome);
          }
        }
      }
      return nomes.join(", ");
    };

    context.actions = (item.system?.actions || []).map((a, idx) => ({
      ...a,
      isChainTarget: alvosDeCadeia.has(`${item.id}:${idx}`),
      chainedBy: alvosDeCadeia.has(`${item.id}:${idx}`) ? quemEncadeia(idx) : "",
      // Tem animação PUXADA do item? (cópia não-vazia)
      hasAnim: !!(a.aaConfig && typeof a.aaConfig === "object" && Object.keys(a.aaConfig).length > 0),
      // Cada linha carrega o próprio HTML de opções, com a dela marcada —
      // um único texto compartilhado não saberia qual está selecionada.
      chainActions: (a.chainActions || []).map((elo) => {
        const escolhido = resolvePreActivation(ator, elo.ref);
        const alvoPerdido = !!elo.ref && !escolhido;
        return {
          ...elo,
          optionsHtml: htmlDeOpcoesPre(arvoreAcoes, elo.ref, alvoPerdido),
          aviso: alvoPerdido
            ? `"${parsePreActivation(elo.ref).itemName || elo.ref}" não está nesta ficha.`
            : "",
        };
      }),
      preActivations: (a.preActivations || []).map((pre) => {
        const escolhido = resolvePreActivation(ator, pre.ref);
        const alvoPerdido = !!pre.ref && !escolhido;
        return {
          ...pre,
          optionsHtml: htmlDeOpcoesPre(arvorePre, pre.ref, alvoPerdido),
          aviso: alvoPerdido
            ? `"${parsePreActivation(pre.ref).itemName || pre.ref}" não está nesta ficha.`
            : "",
        };
      }),
      appliesEffects: (a.appliesEffects || []).map((fx) => {
        // Alvo com argumento ("item:Espada Longa"): o seletor fica com o
        // prefixo e o texto vai num campo ao lado — o mesmo arranjo dos
        // efeitos do item. Sem isto dava para escolher "Item desta ficha" na
        // ação e não havia onde dizer QUAL item.
        const { prefixo, arg } = splitTargetArg(fx.fxTarget);
        const ehArmaQualquer = fx.fxTarget === WEAPON_ANY_TARGET;
        const pref = prefixo || (ehArmaQualquer ? WEAPON_TAG_PREFIX : "");
        return {
          ...fx,
          targetChoices: targetsForType(fx.fxType, fx),
          fxTargetSel: pref || fx.fxTarget,
          fxTargetArgPrefix: pref,
          fxTargetArg: arg,
          fxIsItemTarget: String(fx.fxTarget || "").startsWith(ITEM_TARGET_PREFIX),
        };
      }),
    }));


    // Mapa: tipo de efeito → qual conjunto de alvos usar
    const typeToTargetSet = {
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
      info: "none",
      // "Aplicar item" não mira nada: quem lista os itens é o próprio
      // efeito. Fica declarado para não depender do default.
      granted: "none",
    };

    // Enriquece cada efeito com as opções de alvo apropriadas e uma flag
    // indicando se o alvo é aplicável (para o template mostrar select ou "—").
    context.effects = (item.system.effects || []).map((e) => {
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
        // reroll1/reroll6 mostram o campo "todos" e o valor é uma contagem
        isReroll: e.type === "reroll1" || e.type === "reroll6",
        // Os de adjacência ganham o campo "a cada quantos".
        isAdjacency: ADJACENCY_TYPES.has(e.type),
        isLight: e.type === "light",
        // Alvo de item abre o campo que limita o efeito a UMA ação dele.
        isItemTarget: String(e.target || "").startsWith(ITEM_TARGET_PREFIX),
      };
    });

    return context;
  }

  #savedScroll = 0;
  // Quando true, o próximo _prepareSubmitData NÃO reconstrói os arrays a
  // partir do form (evita corrida que sobrescreve uma adição/remoção
  // programática feita por _appendToArray/_removeFromArray).
  #arrayOpInProgress = false;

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
    const root = this.element;
    if (!root) return;

    // Os botões de adicionar/remover itens de lista (efeitos, custos, ações,
    // etc.) são tratados pelo dispatcher nativo de `actions` do ApplicationV2
    // (ver DEFAULT_OPTIONS.actions), que é re-vinculado a cada render. Não
    // usamos mais delegação manual aqui — ela ficava órfã após um re-render
    // que troca o elemento raiz, fazendo os botões de Ação pararem de
    // funcionar até um F5.

    // ----- Campo de etiquetas das TIPAGENS de arma -----
    activateTagInputs(root, {
      editable: () => this.isEditable,
      onAdd: (texto) => this._addWeaponTag(texto),
      onRemove: (id) => this._removeWeaponTag(id),
    });

    // ----- Drag & drop de MACRO sobre as ações -----
    // Liga um DragDrop a cada render (o elemento muda no re-render do
    // submitOnChange). Permite soltar uma macro nas "drop zones" das ações.
    const DragDropCls =
      foundry.applications.ux?.DragDrop?.implementation ||
      foundry.applications.ux?.DragDrop;
    if (DragDropCls) {
      const dd = new DragDropCls({
        dragSelector: null,
        dropSelector: ".lig-macro-drop",
        permissions: { drop: () => this.isEditable },
        callbacks: { drop: this._onDropMacro.bind(this) },
      });
      dd.bind(root);

      // ----- Drag & drop de FICHA sobre a conjuração das ações -----
      const ddSummon = new DragDropCls({
        dragSelector: null,
        dropSelector: ".lig-summon-drop",
        permissions: { drop: () => this.isEditable },
        callbacks: { drop: this._onDropSummon.bind(this) },
      });
      ddSummon.bind(root);

      // ----- Drag & drop de FICHA sobre a transformação das ações -----
      const ddTransform = new DragDropCls({
        dragSelector: null,
        dropSelector: ".lig-transform-drop",
        permissions: { drop: () => this.isEditable },
        callbacks: { drop: this._onDropTransform.bind(this) },
      });
      ddTransform.bind(root);

      // ----- Drag & drop de EQUIPAMENTO sobre a conjuração de itens -----
      const ddItemSummon = new DragDropCls({
        dragSelector: null,
        dropSelector: ".lig-itemsummon-drop",
        permissions: { drop: () => this.isEditable },
        callbacks: { drop: this._onDropItemSummon.bind(this) },
      });
      ddItemSummon.bind(root);

      // ----- Drag & drop de ITEM sobre a concessão das ações -----
      const ddGrant = new DragDropCls({
        dragSelector: null,
        dropSelector: ".lig-grant-drop",
        permissions: { drop: () => this.isEditable },
        callbacks: { drop: this._onDropGrant.bind(this) },
      });
      ddGrant.bind(root);
    }

    // ----- Preservação de scroll -----
    // O elemento que rola é .ligeia-item-body (o .window-content tem
    // overflow:hidden). Fazemos fallback para outros caso mude.
    const scroller =
      root.querySelector(".ligeia-item-body") ||
      root.querySelector(".ligeia-sheet-body") ||
      root.querySelector(".window-content") ||
      root;
    if (this.#savedScroll) {
      const y = this.#savedScroll;
      requestAnimationFrame(() => { scroller.scrollTop = y; });
    }
    if (scroller.dataset.ligScrollBound !== "1") {
      scroller.dataset.ligScrollBound = "1";
      scroller.addEventListener("scroll", () => {
        this.#savedScroll = scroller.scrollTop;
      });
    }
  }

  /**
   * Recebe uma Macro arrastada para a drop zone de uma ação e a vincula.
   * O índice da ação vem do atributo data-action-index do alvo do drop.
   */
  async _onDropMacro(event) {
    let data;
    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
    } catch (e) {
      return;
    }
    if (data?.type !== "Macro") {
      ui.notifications?.warn("Arraste uma macro para este campo.");
      return;
    }
    // Descobre a ação alvo pelo elemento da drop zone.
    const zone = event.target?.closest?.(".lig-macro-drop");
    const ai = Number(zone?.dataset?.actionIndex);
    if (!Number.isInteger(ai)) return;

    let macro;
    try {
      macro = await Macro.implementation.fromDropData(data);
    } catch (e) {
      macro = null;
    }
    if (!macro) {
      ui.notifications?.warn("Não foi possível ler a macro arrastada.");
      return;
    }

    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].macroUuid = macro.uuid;
    actions[ai].macroName = macro.name;
    actions[ai].macroEnabled = true;
    await this._replaceActions(actions);
    ui.notifications?.info(`Macro "${macro.name}" vinculada à ação.`);
  }

  /* ---- helpers para mutar arrays do system ---- */
  async _appendToArray(path, entry) {
    try {
      const sysPath = path.replace(/^system\./, "");
      const current = foundry.utils.getProperty(this.document.system, sysPath);
      const arr = Array.isArray(current) ? foundry.utils.deepClone(current) : [];
      arr.push(entry);
      this.#arrayOpInProgress = true;
      await this.document.update({ [path]: arr });
    } catch (err) {
      console.error(`Ligeia | ERRO ao adicionar em ${path}:`, err);
      ui.notifications?.error(`Ligeia: falha ao adicionar (${path}). Veja o console.`);
    } finally {
      this.#arrayOpInProgress = false;
    }
  }
  async _removeFromArray(path, index) {
    try {
      const sysPath = path.replace(/^system\./, "");
      const current = foundry.utils.getProperty(this.document.system, sysPath);
      const arr = Array.isArray(current) ? foundry.utils.deepClone(current) : [];
      arr.splice(index, 1);
      this.#arrayOpInProgress = true;
      await this.document.update({ [path]: arr });
    } catch (err) {
      console.error(`Ligeia | ERRO ao remover de ${path}:`, err);
      ui.notifications?.error(`Ligeia: falha ao remover (${path}). Veja o console.`);
    } finally {
      this.#arrayOpInProgress = false;
    }
  }

  /* ---- Efeitos ---- */
  static async _onAddEffect() {
    await this._appendToArray("system.effects", {
      type: "bonus", target: "all", value: 1, label: "", enabled: true,
    });
  }
  static async _onRemoveEffect(event, target) {
    await this._removeFromArray("system.effects", Number(target.dataset.index));
  }

  /* ---- Custos ---- */
  static async _onAddCost() {
    await this._appendToArray("system.costs", { resource: "mp", value: 1, label: "" });
  }
  static async _onRemoveCost(event, target) {
    await this._removeFromArray("system.costs", Number(target.dataset.index));
  }

  /* ---- Metamagias (magia) ---- */
  static async _onAddMeta() {
    await this._appendToArray("system.metamagics", { name: "", wordId: "", description: "" });
  }
  static async _onRemoveMeta(event, target) {
    await this._removeFromArray("system.metamagics", Number(target.dataset.index));
  }

  /* ---- Lista de habilidades (definições) ---- */
  static async _onAddListItem() {
    await this._appendToArray("system.skillList", "");
  }
  static async _onAddProgressionItem() {
    await this._appendToArray("system.progressionList", "");
  }
  static async _onRemoveProgressionItem(event, target) {
    const i = Number(target?.dataset?.index);
    if (!Number.isFinite(i)) return;
    await this._removeFromArray("system.progressionList", i);
  }
  static async _onRemoveListItem(event, target) {
    await this._removeFromArray("system.skillList", Number(target.dataset.index));
  }

  /* ---- Traços concedidos (definições) ---- */
  static async _onRemoveTrait(event, target) {
    await this._removeFromArray("system.grantedTraits", Number(target.dataset.index));
  }

  static async _onRemoveKeySkill(event, target) {
    await this._removeFromArray("system.keySkills", Number(target.dataset.index));
  }

  /* ---- Ações (habilidade/magia/equipamento/traço) ---- */
  static async _onAddAction() {
    await this._appendToArray("system.actions", {
      label: "Ação", canRoll: true, rollAttr: "forca", rollBonus: 0, rollDice: 0,
      vsDifficulty: false, fixedDifficulty: 8, difficultyAttr: "nenhum",
      targetMode: "target", includeSelf: false, defenseAttr: "esquiva", defenseAttr2: "",
      damage: "", damageType: "", damageResource: "hp", scalingDamage: false, extraDamage: [],
      skipRollDialog: true,
      appliesEffects: [], summons: [], transforms: [], grants: [], range: 0, area: 0, costMp: 0, costHp: 0, costHeroic: 0,
      persistArea: false, persistRounds: 1, persistAffectsSelf: false,
      persistRerollAttack: false, persistTrigger: "both",
      animFile: "", animPlacement: "target", animScale: 1, animEnabled: true, animAttach: false,
      movement: { enabled: false, kind: "push", who: "targets", distance: 0, lateralSide: "right", ignoreWalls: false, snap: true },
    });
  }
  static async _onRemoveAction(event, target) {
    await this._removeFromArray("system.actions", Number(target.dataset.index));
  }

  /**
   * Duplica uma ação: cópia completa (efeitos aplicados, danos extras,
   * custos, movimento, macro, animação...) inserida logo DEPOIS da original,
   * com "(cópia)" no nome para diferenciar.
   */
  static async _onDuplicateAction(event, target) {
    const i = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[i]) return;
    const copy = foundry.utils.deepClone(actions[i]);
    copy.label = `${copy.label || "Ação"} (cópia)`;
    actions.splice(i + 1, 0, copy);
    await this._replaceActions(actions);
  }

  /** Reescreve o array inteiro de ações (preservando contra a corrida). */
  async _replaceActions(actions, extra = {}) {
    this.#arrayOpInProgress = true;
    try { await this.document.update({ "system.actions": actions, ...extra }); }
    finally { this.#arrayOpInProgress = false; }
  }

  /* ---- Efeitos aplicados ao alvo (sub-lista de cada ação) ---- */
  static async _onAddAppliesEffect(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].appliesEffects = actions[ai].appliesEffects || [];
    actions[ai].appliesEffects.push({
      label: "Efeito", fxType: "bonus", fxTarget: "all", fxValue: 0, fxAll: false,
      durationMode: "scene", durationRounds: 1,
      resist: false, resistAttr: "vigor", resistVsCast: true, resistDc: 0, resistReroll: false,
      tickAmount: 0, tickType: "", tickResource: "hp",
    });
    await this._replaceActions(actions);
  }
  static async _onRemoveAppliesEffect(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const fi = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.appliesEffects) return;
    actions[ai].appliesEffects.splice(fi, 1);
    await this._replaceActions(actions);
  }

  /* ---- Ativações prévias da ação ---- */

  static async _onAddPreActivation(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].preActivations = actions[ai].preActivations || [];
    // Entra vazia: a linha aparece com o seletor aberto para escolher.
    actions[ai].preActivations.push({ ref: "", enabled: true });
    await this._replaceActions(actions);
  }

  static async _onRemovePreActivation(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const pi = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.preActivations) return;
    actions[ai].preActivations.splice(pi, 1);
    await this._replaceActions(actions);
  }

  /* ---- Ações em cadeia (disparam depois) ---- */

  static async _onAddChainAction(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].chainActions = actions[ai].chainActions || [];
    // "Se acertar" é o encadeamento mais comum (o golpe que puxa a cura).
    actions[ai].chainActions.push({ ref: "", when: "hit", targets: "own", enabled: true });
    await this._replaceActions(actions);
  }

  static async _onRemoveChainAction(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const ci = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.chainActions) return;
    actions[ai].chainActions.splice(ci, 1);
    await this._replaceActions(actions);
  }

  /* ---- Efeitos removidos do alvo (dissipar) ---- */

  static async _onAddRemoveEffect(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].removesEffects = actions[ai].removesEffects || [];
    actions[ai].removesEffects.push({ mode: "label", value: "", count: "", enabled: true });
    await this._replaceActions(actions);
  }

  static async _onRemoveRemoveEffect(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const ri = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.removesEffects) return;
    actions[ai].removesEffects.splice(ri, 1);
    await this._replaceActions(actions);
  }

  /* ---- Dano extra da ação ---- */
  static async _onAddExtraDamage(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].extraDamage = actions[ai].extraDamage || [];
    actions[ai].extraDamage.push({ formula: "", type: "", resource: "hp", scaling: false });
    await this._replaceActions(actions);
  }
  static async _onRemoveExtraDamage(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const di = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.extraDamage) return;
    actions[ai].extraDamage.splice(di, 1);
    await this._replaceActions(actions);
  }

  /* ---- Criaturas conjuradas pela ação ---- */
  /** Tira um equipamento da lista de conjuração de uma ação. */
  static async _onRemoveItemSummon(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const si = Number(target.dataset.summonIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.itemSummons) return;
    actions[ai].itemSummons.splice(si, 1);
    await this._replaceActions(actions);
  }

  static async _onRemoveSummon(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const si = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.summons) return;
    actions[ai].summons.splice(si, 1);
    await this._replaceActions(actions);
  }

  /**
   * Recebe uma FICHA arrastada para a zona de conjuração de uma ação.
   * Qualquer tipo serve — personagem, NPC ou veículo —, e a mesma ação pode
   * conjurar mais de uma criatura.
   */
  async _onDropSummon(event) {
    let data;
    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
    } catch (e) {
      return;
    }
    if (data?.type !== "Actor") {
      ui.notifications?.warn("Arraste uma ficha (personagem, NPC ou veículo) para este campo.");
      return;
    }
    const zone = event.target?.closest?.(".lig-summon-drop");
    const ai = Number(zone?.dataset?.actionIndex);
    if (!Number.isInteger(ai)) return;

    let ficha;
    try {
      ficha = await Actor.implementation.fromDropData(data);
    } catch (e) {
      ficha = null;
    }
    if (!ficha) {
      ui.notifications?.warn("Não foi possível ler a ficha arrastada.");
      return;
    }

    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    const lista = Array.isArray(actions[ai].summons) ? actions[ai].summons : [];
    if (lista.some((s) => s?.actorUuid === ficha.uuid)) {
      ui.notifications?.info(`${ficha.name} já é conjurada por esta ação.`);
      return;
    }
    lista.push({
      actorUuid: ficha.uuid, actorName: ficha.name, count: "1", ownSheet: true,
      // Criatura nova já segue o número geral da ação — é o caso comum, e
      // quem precisar de um número próprio desmarca.
      useGlobalCount: true,
      disposition: "same", rounds: "0", giveControl: true, hidden: false,
      sustain: "none", enabled: true,
    });
    actions[ai].summons = lista;
    await this._replaceActions(actions);
    ui.notifications?.info(`${ficha.name} será conjurada por esta ação.`);
  }

  /* ---- Formas da transformação ---- */
  static async _onRemoveTransform(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const ti = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.transforms) return;
    actions[ai].transforms.splice(ti, 1);
    await this._replaceActions(actions);
  }

  /** Recebe uma FICHA arrastada para a zona de transformação de uma ação. */
  async _onDropTransform(event) {
    let data;
    try { data = JSON.parse(event.dataTransfer.getData("text/plain")); }
    catch (e) { return; }
    if (data?.type !== "Actor") {
      ui.notifications?.warn("Arraste uma ficha de criatura para este campo.");
      return;
    }
    const zone = event.target?.closest?.(".lig-transform-drop");
    const ai = Number(zone?.dataset?.actionIndex);
    if (!Number.isInteger(ai)) return;

    let ficha;
    try { ficha = await Actor.implementation.fromDropData(data); }
    catch (e) { ficha = null; }
    if (!ficha) {
      ui.notifications?.warn("Não foi possível ler a ficha arrastada.");
      return;
    }

    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    const lista = Array.isArray(actions[ai].transforms) ? actions[ai].transforms : [];
    if (lista.some((t) => t?.actorUuid === ficha.uuid)) {
      ui.notifications?.info(`${ficha.name} já é uma das formas desta ação.`);
      return;
    }
    lista.push({ actorUuid: ficha.uuid, actorName: ficha.name, enabled: true });
    actions[ai].transforms = lista;
    await this._replaceActions(actions);
    ui.notifications?.info(`Esta ação pode transformar em ${ficha.name}.`);
  }

  /**
   * Recebe um ITEM arrastado para a concessão de uma ação: a habilidade, o
   * traço, o equipamento ou a magia que ela põe na ficha de quem atingir.
   */
  /**
   * Arrastar um EQUIPAMENTO para a conjuração de itens de uma ação.
   * Só equipamento: é o único tipo que sabe cair no chão e virar token.
   */
  async _onDropItemSummon(event) {
    let data;
    try { data = JSON.parse(event.dataTransfer.getData("text/plain")); }
    catch (e) { return; }
    if (data?.type !== "Item") {
      ui.notifications?.warn("Arraste um equipamento.");
      return;
    }
    const zone = event.target?.closest?.(".lig-itemsummon-drop");
    const ai = Number(zone?.dataset?.actionIndex);
    if (!Number.isInteger(ai)) return;

    let item;
    try { item = await Item.implementation.fromDropData(data); }
    catch (e) { item = null; }
    if (!item) {
      ui.notifications?.warn("Não foi possível ler o item arrastado.");
      return;
    }
    if (item.type !== "equipamento") {
      ui.notifications?.warn(`"${item.name}" é do tipo "${item.type}" — só equipamentos podem ser conjurados aqui.`);
      return;
    }
    const uuid = item.uuid || data.uuid || "";
    if (!uuid) {
      ui.notifications?.warn("Esse item não tem um endereço fixo para ser conjurado. Arraste um do compêndio ou da barra lateral.");
      return;
    }

    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    const lista = Array.isArray(actions[ai].itemSummons) ? actions[ai].itemSummons : [];
    if (lista.some((s) => s.itemUuid === uuid)) {
      ui.notifications?.info(`"${item.name}" já está na lista.`);
      return;
    }
    lista.push({
      itemUuid: uuid, itemName: item.name,
      count: "1", useGlobalCount: true, where: "self",
      durationMode: "scene", rounds: "0", enabled: true,
    });
    actions[ai].itemSummons = lista;
    await this.document.update({ "system.actions": actions });
  }

  async _onDropGrant(event) {
    let data;
    try { data = JSON.parse(event.dataTransfer.getData("text/plain")); }
    catch (e) { return; }
    if (data?.type !== "Item") {
      ui.notifications?.warn("Arraste uma habilidade, um traço, um equipamento ou uma magia.");
      return;
    }
    const zone = event.target?.closest?.(".lig-grant-drop");
    const ai = Number(zone?.dataset?.actionIndex);
    if (!Number.isInteger(ai)) return;
    // A zona dentro de um EFEITO carrega o índice dele; a da ação inteira,
    // não. É o que decide onde o item vai parar.
    const fiBruto = zone?.dataset?.fxIndex;
    const fi = fiBruto === undefined || fiBruto === "" ? null : Number(fiBruto);

    let item;
    try { item = await Item.implementation.fromDropData(data); }
    catch (e) { item = null; }
    if (!item) {
      ui.notifications?.warn("Não foi possível ler o item arrastado.");
      return;
    }
    if (!GRANTABLE_TYPES.includes(item.type)) {
      ui.notifications?.warn(`"${item.name}" é do tipo "${item.type}" e não pode ser concedido.`);
      return;
    }

    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    const dono = Number.isInteger(fi) ? actions[ai].appliesEffects?.[fi] : actions[ai];
    if (!dono) return;
    const lista = Array.isArray(dono.grants) ? dono.grants : [];
    if (lista.some((g) => g?.itemUuid === item.uuid)) {
      ui.notifications?.info(`${item.name} já é concedido aqui.`);
      return;
    }
    lista.push({
      itemUuid: item.uuid, itemName: item.name, itemType: item.type,
      img: item.img || "", enabled: true, permanent: false,
    });
    dono.grants = lista;
    await this._replaceActions(actions);
    ui.notifications?.info(Number.isInteger(fi)
      ? `"${dono.label || "Efeito"}" passa a trazer ${item.name}.`
      : `Esta ação concede ${item.name}.`);
  }

  static async _onRemoveFxGrant(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const fi = Number(target.dataset.fxIndex);
    const gi = Number(target.dataset.index);
    if (![ai, fi, gi].every(Number.isInteger)) return;
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    const fx = actions[ai]?.appliesEffects?.[fi];
    if (!fx?.grants) return;
    fx.grants.splice(gi, 1);
    await this._replaceActions(actions);
  }

  static async _onRemoveGrant(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const gi = Number(target.dataset.index);
    if (!Number.isInteger(ai) || !Number.isInteger(gi)) return;
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]?.grants) return;
    actions[ai].grants.splice(gi, 1);
    await this._replaceActions(actions);
  }

  /* ---- Macro vinculada à ação ---- */
  static async _onRemoveMacro(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].macroUuid = "";
    actions[ai].macroName = "";
    await this._replaceActions(actions);
  }
  static async _onToggleMacro(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].macroEnabled = !actions[ai].macroEnabled;
    await this._replaceActions(actions);
  }
  static async _onOpenMacro(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const uuid = this.document.system.actions?.[ai]?.macroUuid;
    if (!uuid) return;
    const macro = await fromUuid(uuid);
    if (macro?.sheet) macro.sheet.render(true);
    else ui.notifications?.warn("Macro não encontrada (foi removida?).");
  }

  /* ---- Animação por ação (Sequencer) ---- */
  // Abre o visualizador da base de efeitos do Sequencer (para achar caminhos).
  static async _onOpenAnimDb() {
    const { openSequencerDatabase } = await import("../helpers/integrations.mjs");
    openSequencerDatabase();
  }
  // Toca a animação da ação uma vez (pré-visualização), usando o token
  // selecionado como origem e os alvos atuais.
  static async _onTestAnim(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const action = this.document.system.actions?.[ai];
    if (!action?.animFile) {
      ui.notifications?.warn("Defina um efeito de animação primeiro.");
      return;
    }
    const actor = this.document.actor || canvas.tokens?.controlled?.[0]?.actor;
    if (!actor) {
      ui.notifications?.warn("Selecione um token na cena para testar a animação.");
      return;
    }
    const { playSequencerAnimation } = await import("../helpers/integrations.mjs");
    const targets = Array.from(game.user?.targets ?? []).map((t) => t.actor).filter(Boolean);
    playSequencerAnimation({ actor, action, targetActors: targets });
  }

  /* ---- Puxar a animação do item (Automated Animations) para a ação ---- */
  // Guarda uma CÓPIA da config atual do item nesta ação. Mudar a animação do
  // item depois NÃO afeta a cópia já puxada (é um instantâneo).
  static async _onPullAnim(event, target) {
    const ai = Number(target.dataset.actionIndex);
    if (!game.modules.get("autoanimations")?.active) {
      ui.notifications?.warn("O módulo Automated Animations não está ativo.");
      return;
    }
    const cfg = foundry.utils.deepClone(this.document.flags?.autoanimations ?? null);
    const hasCfg = cfg && typeof cfg === "object" && Object.keys(cfg).length > 0;
    if (!hasCfg) {
      ui.notifications?.warn("O item ainda não tem animação. Configure-a no menu do Automated Animations (na ficha do item) e depois puxe.");
      return;
    }
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].aaConfig = cfg;
    actions[ai].aaName = this.document.name;
    actions[ai].aaEnabled = true;
    await this._replaceActions(actions);
    // Informa o que veio junto, para não restar dúvida se a secundária e a
    // do alvo foram capturadas.
    const partes = ["primária"];
    if (cfg.secondary && (cfg.secondary.enable ?? true)) partes.push("secundária");
    if (cfg.target && (cfg.target.enable ?? true)) partes.push("no alvo");
    ui.notifications?.info(`Animação do item copiada para esta ação (${partes.join(", ")}).`);
  }
  /* ---- Puxar a animação do item para um EFEITO ---- */
  // Sem data-action-index: é o visual do item ligado (system.fxAaConfig).
  // Com data-action-index + data-index: é um efeito aplicável de uma ação.
  // Em ambos os casos guardamos um INSTANTÂNEO da config do Automated
  // Animations; o visual é tocado pelo Sequencer e dura exatamente enquanto
  // o efeito estiver ativo (ver helpers/integrations.mjs → playEffectFx).
  static async _onPullFxAnim(event, target) {
    if (!game.modules.get("autoanimations")?.active) {
      ui.notifications?.warn("O módulo Automated Animations não está ativo.");
      return;
    }
    const cfg = foundry.utils.deepClone(this.document.flags?.autoanimations ?? null);
    if (!(cfg && typeof cfg === "object" && Object.keys(cfg).length > 0)) {
      ui.notifications?.warn("O item ainda não tem animação. Configure-a no menu do Automated Animations (na ficha do item) e depois puxe.");
      return;
    }
    const ai = target.dataset.actionIndex;
    if (ai === undefined || ai === "") {
      await this.document.update({ "system.fxAaConfig": cfg, "system.fxAaName": this.document.name });
      ui.notifications?.info("Animação do item copiada — ela fica no token enquanto o item estiver ligado.");
      return;
    }
    const fi = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    const fx = actions[Number(ai)]?.appliesEffects?.[fi];
    if (!fx) return;
    fx.fxAaConfig = cfg;
    fx.fxAaName = this.document.name;
    await this._replaceActions(actions);
    ui.notifications?.info("Animação do item copiada para este efeito — dura enquanto o efeito durar.");
  }

  /**
   * Limpa TODAS as animações que o sistema guarda neste item: o visual do item
   * ligado, as de cada ação e as de cada efeito aplicável — tanto as puxadas
   * do Automated Animations quanto os caminhos digitados.
   *
   * A configuração do próprio Automated Animations no item (flags) NÃO é
   * tocada: é dela que se puxa, e apagá-la seria uma surpresa.
   */
  static async _onClearAllAnims() {
    const inv = contarAnimacoes(this.document);
    if (!inv.total) {
      ui.notifications?.info("Este item não tem nenhuma animação guardada.");
      return;
    }
    const linhas = [];
    if (inv.itemFx) linhas.push("<li>visual do item ligado</li>");
    if (inv.acoes) linhas.push(`<li>${inv.acoes} em ações</li>`);
    if (inv.efeitos) linhas.push(`<li>${inv.efeitos} em efeitos aplicáveis</li>`);
    const plural = inv.total > 1;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Limpar todas as animações" },
      content: `<p>Remover <strong>${inv.total}</strong> animaç${plural ? "ões" : "ão"} deste item?</p>
        <ul class="lig-hint">${linhas.join("")}</ul>
        <p class="lig-hint">Inclui as animações puxadas e os caminhos digitados à mão.
        A animação configurada no <strong>Automated Animations</strong> do item continua
        intacta — é dela que você puxa.</p>`,
      rejectClose: false,
      modal: true,
    });
    if (!ok) return;

    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    for (const a of actions) {
      a.aaConfig = null;
      a.aaName = "";
      a.animFile = "";
      for (const fx of a.appliesEffects || []) {
        fx.fxAaConfig = null;
        fx.fxAaName = "";
        fx.fxFile = "";
      }
    }
    // Update único (visual do item + array de ações), com a trava que impede
    // a ficha de reconstruir os arrays a partir do form durante a operação.
    await this._replaceActions(actions, {
      "system.fxAaConfig": null,
      "system.fxAaName": "",
      "system.fxFile": "",
    });
    ui.notifications?.info(`${inv.total} animaç${plural ? "ões removidas" : "ão removida"} deste item.`);
  }

  /** Remove um encantamento gravado neste item. */
  static async _onRemoveEnchantment(event, target) {
    await removeEnchantment(this.document, target.dataset.id);
  }

  /**
   * Acrescenta uma TIPAGEM à arma.
   *
   * Recebe o que o campo de etiquetas entregou: um id do livro, quando foi
   * escolhido da lista, ou o texto digitado, quando é uma tipagem nova. O
   * texto é guardado como veio, para não perder acento nem maiúsculas; a
   * comparação usa a forma normalizada, que é o que os efeitos olham.
   *
   * Grava direto no documento em vez de passar pelo formulário: uma lista
   * de etiquetas não tem um input por valor para o Foundry remontar.
   */
  async _addWeaponTag(texto) {
    const novo = String(texto || "").trim();
    if (!novo) return;
    const atuais = Array.isArray(this.document.system?.tags) ? [...this.document.system.tags] : [];
    const id = weaponTagId(novo);
    if (!id) return;
    if (atuais.some((t) => weaponTagId(t) === id)) return; // já tem
    atuais.push(novo);
    await this.document.update({ "system.tags": atuais });
  }

  /** Tira uma TIPAGEM da arma (pelo id normalizado). */
  async _removeWeaponTag(id) {
    const alvo = weaponTagId(id);
    if (!alvo) return;
    const atuais = Array.isArray(this.document.system?.tags) ? this.document.system.tags : [];
    const restantes = atuais.filter((t) => weaponTagId(t) !== alvo);
    // O campo antigo pode ainda ter a tipagem (mundo não migrado): limpa lá
    // também, senão ela voltaria no próximo render.
    const update = { "system.tags": restantes };
    const extra = String(this.document.system?.tagsExtra || "");
    if (extra) {
      update["system.tagsExtra"] = extra.split(",")
        .filter((t) => weaponTagId(t) !== alvo).join(", ");
    }
    await this.document.update(update);
  }

  static async _onClearFxAnim(event, target) {
    const ai = target.dataset.actionIndex;
    if (ai === undefined || ai === "") {
      await this.document.update({ "system.fxAaConfig": null, "system.fxAaName": "" });
      return;
    }
    const fi = Number(target.dataset.index);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    const fx = actions[Number(ai)]?.appliesEffects?.[fi];
    if (!fx) return;
    fx.fxAaConfig = null;
    fx.fxAaName = "";
    await this._replaceActions(actions);
  }

  static async _onClearAnim(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].aaConfig = null;
    actions[ai].aaName = "";
    await this._replaceActions(actions);
  }
  static async _onToggleAnim(event, target) {
    const ai = Number(target.dataset.actionIndex);
    const actions = foundry.utils.deepClone(this.document.system.actions || []);
    if (!actions[ai]) return;
    actions[ai].aaEnabled = !actions[ai].aaEnabled;
    await this._replaceActions(actions);
  }
}

/* ================================================================== */
/*  Habilidade                                                        */
/* ================================================================== */
export class HabilidadeSheet extends LigeiaItemSheetBase {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    LigeiaItemSheetBase.DEFAULT_OPTIONS,
    { classes: ["ligeia", "sheet", "item", "habilidade"] },
    { inplace: false },
  );
  static PARTS = {
    body: { template: "systems/ligeia-rpg/templates/item/habilidade.hbs" },
  };
  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    ctx.enrichedBasic = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.descBasic || "", { secrets: this.document.isOwner });
    ctx.enrichedAdvanced = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.descAdvanced || "", { secrets: this.document.isOwner });
    ctx.enrichedSpecial = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.descSpecial || "", { secrets: this.document.isOwner });
    // Habilidades têm efeitos vinculados a nível (B/A/E)
    ctx.showEffectLevel = true;
    return ctx;
  }
}

/* ================================================================== */
/*  Complicação                                                        */
/*  Igual à habilidade, mas CONCEDE XP em vez de custar.               */
/* ================================================================== */
export class ComplicacaoSheet extends LigeiaItemSheetBase {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    LigeiaItemSheetBase.DEFAULT_OPTIONS,
    { classes: ["ligeia", "sheet", "item", "complicacao"] },
    { inplace: false },
  );
  static PARTS = {
    body: { template: "systems/ligeia-rpg/templates/item/complicacao.hbs" },
  };
  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    ctx.enrichedBasic = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.descBasic || "", { secrets: this.document.isOwner });
    ctx.enrichedAdvanced = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.descAdvanced || "", { secrets: this.document.isOwner });
    ctx.enrichedSpecial = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.descSpecial || "", { secrets: this.document.isOwner });
    // Complicação NÃO tem nível: o seletor "a partir de qual nível" não
    // aparece nos efeitos nem nas ações dela. O nível gravado nos efeitos
    // antigos fica onde está, e continua valendo como valia — uma
    // complicação está sempre no Básico.
    ctx.showEffectLevel = false;
    return ctx;
  }
}

/* ================================================================== */
/*  Magia                                                             */
/* ================================================================== */
export class MagiaSheet extends LigeiaItemSheetBase {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    LigeiaItemSheetBase.DEFAULT_OPTIONS,
    { classes: ["ligeia", "sheet", "item", "magia"] },
    { inplace: false },
  );
  static PARTS = {
    body: { template: "systems/ligeia-rpg/templates/item/magia.hbs" },
  };
  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    ctx.enrichedDescription = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.description || "", { secrets: this.document.isOwner });
    ctx.enrichedPeculiarities = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.peculiarities || "", { secrets: this.document.isOwner });
    ctx.tierChoices = { "Menor": "Menor", "Intermediária": "Intermediária", "Maior": "Maior" };
    return ctx;
  }
}

/* ================================================================== */
/*  Equipamento                                                       */
/* ================================================================== */
export class EquipamentoSheet extends LigeiaItemSheetBase {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    LigeiaItemSheetBase.DEFAULT_OPTIONS,
    { classes: ["ligeia", "sheet", "item", "equipamento"] },
    { inplace: false },
  );
  static PARTS = {
    body: { template: "systems/ligeia-rpg/templates/item/equipamento.hbs" },
  };
  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    ctx.enrichedDescription = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.description || "", { secrets: this.document.isOwner });
    return ctx;
  }
}

/* ================================================================== */
/*  Traço                                                             */
/* ================================================================== */
export class TracoSheet extends LigeiaItemSheetBase {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    LigeiaItemSheetBase.DEFAULT_OPTIONS,
    { classes: ["ligeia", "sheet", "item", "traco"] },
    { inplace: false },
  );
  static PARTS = {
    body: { template: "systems/ligeia-rpg/templates/item/traco.hbs" },
  };
  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    ctx.enrichedDescription = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.description || "", { secrets: this.document.isOwner });
    ctx.sourceChoices = { race: "Racial", heritage: "Herança", background: "Antecedente", other: "Outro" };
    return ctx;
  }
}

/* ================================================================== */
/*  Definições (raça, herança, vocação, organização)                   */
/* ================================================================== */
export class DefinicaoSheet extends LigeiaItemSheetBase {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    LigeiaItemSheetBase.DEFAULT_OPTIONS,
    {
      classes: ["ligeia", "sheet", "item", "definicao"],
      // Permite soltar Itens (habilidades) na ficha da definição.
      dragDrop: [{ dragSelector: null, dropSelector: null }],
    },
    { inplace: false },
  );
  static PARTS = {
    body: { template: "systems/ligeia-rpg/templates/item/definicao.hbs" },
  };
  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    ctx.enrichedDescription = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ctx.system.description || "", { secrets: this.document.isOwner });
    ctx.itemType = this.document.type; // raca | heranca | vocacao | organizacao | carreira
    return ctx;
  }

  /**
   * @override Liga o drag & drop com ouvintes NATIVOS.
   *
   * Antes usávamos a classe DragDrop com `dropSelector: null`, contando com o
   * comportamento "se não houver seletor, liga na raiz". Isso é frágil (e não
   * funcionava), então agora ligamos `dragover`/`drop` direto no elemento da
   * ficha. O elemento-raiz persiste entre renders, então usamos uma marca no
   * dataset para não empilhar ouvintes duplicados.
   */
  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element;
    if (!root) return;
    if (root.dataset.ligDefDropBound === "1") return;
    root.dataset.ligDefDropBound = "1";

    const zones = () => Array.from(root.querySelectorAll(".lig-def-drop"));
    const highlight = (on) => zones().forEach((z) => z.classList.toggle("dragover", on));

    root.addEventListener("dragover", (event) => {
      if (!this.isEditable) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      highlight(true);
    });
    root.addEventListener("dragleave", (event) => {
      // Só apaga o destaque ao sair de fato da ficha.
      if (event.relatedTarget && root.contains(event.relatedTarget)) return;
      highlight(false);
    });
    root.addEventListener("drop", async (event) => {
      highlight(false);
      if (!this.isEditable) return;
      event.preventDefault();
      event.stopPropagation();
      // A ficha inteira aceita o arraste, mas cada área tem um destino
      // próprio: soltar sobre "Habilidades-chave" não é o mesmo que soltar
      // sobre a lista de acesso. Fora de uma área marcada, vale o padrão.
      const zona = event.target?.closest?.("[data-drop]")?.dataset.drop || "";
      await this._onDropSkill(event, zona);
    });
  }

  /**
   * Recebe um item arrastado:
   *  - HABILIDADE → adiciona o NOME à skillList (lista de acesso; casa por
   *    nome no cálculo de XP).
   *  - TRAÇO → adiciona um snapshot a grantedTraits (traços concedidos que
   *    serão criados na ficha do personagem ao inserir esta definição).
   */
  async _onDropSkill(event, zona = "") {
    // Extrai os dados do arraste pela API do Foundry (com fallback manual).
    let data = null;
    try {
      const TE = foundry.applications?.ux?.TextEditor?.implementation || globalThis.TextEditor;
      if (TE?.getDragEventData) data = TE.getDragEventData(event);
    } catch (e) { data = null; }
    if (!data) {
      try { data = JSON.parse(event.dataTransfer?.getData("text/plain") || "null"); }
      catch (e) { data = null; }
    }
    if (!data) return;
    if (data.type !== "Item") {
      ui.notifications?.warn("Arraste uma Habilidade ou um Traço.");
      return;
    }

    let dropped;
    try {
      dropped = await Item.implementation.fromDropData(data);
    } catch (e) {
      console.warn("Ligeia | não foi possível ler o item arrastado:", e);
      return;
    }
    if (!dropped) return;

    if (dropped.type === "habilidade") {
      // Habilidade-chave: a vocação a concede pronta e de graça.
      if (zona === "keySkills") return this._addKeySkill(dropped);
      // Lista de PROGRESSÃO: dá acesso como a outra, mas custa o dobro
      // quando paga com o XP de criação de personagem.
      if (zona === "progressionList") {
        const nome = dropped.name;
        const lista = foundry.utils.deepClone(this.document.system.progressionList || []);
        if (lista.some((n) => String(n).trim().toLowerCase() === nome.trim().toLowerCase())) {
          ui.notifications?.info(`"${nome}" já está na lista de progressão.`);
          return;
        }
        lista.push(nome);
        await this.document.update({ "system.progressionList": lista });
        ui.notifications?.info(`Habilidade "${nome}" adicionada à lista de progressão.`);
        return;
      }

      const name = dropped.name;
      const list = foundry.utils.deepClone(this.document.system.skillList || []);
      if (list.some((n) => String(n).trim().toLowerCase() === name.trim().toLowerCase())) {
        ui.notifications?.info(`"${name}" já está na lista de habilidades.`);
        return;
      }
      list.push(name);
      await this.document.update({ "system.skillList": list });
      ui.notifications?.info(`Habilidade "${name}" adicionada à lista.`);
      return;
    }

    if (dropped.type === "traco") {
      const granted = foundry.utils.deepClone(this.document.system.grantedTraits || []);
      if (granted.some((t) => t.name.trim().toLowerCase() === dropped.name.trim().toLowerCase())) {
        ui.notifications?.info(`Traço "${dropped.name}" já está nesta definição.`);
        return;
      }
      granted.push({
        name: dropped.name,
        img: dropped.img || "icons/svg/aura.svg",
        system: foundry.utils.deepClone(dropped.system?.toObject?.() ?? dropped.system ?? {}),
        sourceUuid: dropped.uuid || "",
      });
      await this.document.update({ "system.grantedTraits": granted });
      ui.notifications?.info(`Traço "${dropped.name}" será concedido por esta definição.`);
      return;
    }

    ui.notifications?.warn(`"${dropped.name}" é do tipo "${dropped.type}". Arraste uma Habilidade ou um Traço.`);
  }

  /**
   * Grava uma habilidade como HABILIDADE-CHAVE desta vocação.
   *
   * Guarda um instantâneo (nome, ícone e system), como os traços
   * concedidos, para que a habilidade possa ser recriada na ficha de quem
   * receber a vocação mesmo que o item original saia do mundo.
   */
  async _addKeySkill(dropped) {
    if (this.document.type !== "vocacao") {
      ui.notifications?.warn("Só vocações têm habilidades-chave.");
      return;
    }
    const lista = foundry.utils.deepClone(this.document.system.keySkills || []);
    const mesmoNome = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
    if (lista.some((k) => mesmoNome(k.name, dropped.name))) {
      ui.notifications?.info(`"${dropped.name}" já é habilidade-chave desta vocação.`);
      return;
    }
    lista.push({
      name: dropped.name,
      img: dropped.img || "icons/svg/book.svg",
      system: foundry.utils.deepClone(dropped.system?.toObject?.() ?? dropped.system ?? {}),
      sourceUuid: dropped.uuid || "",
    });
    await this.document.update({ "system.keySkills": lista });
    ui.notifications?.info(`"${dropped.name}" é agora habilidade-chave desta vocação.`);
  }
}
