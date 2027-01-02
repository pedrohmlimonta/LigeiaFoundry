/**
 * Motor de rolagem do Ligeia.
 *
 * Mecânica (Sessão 2 do livro):
 *  - Rola 2D6 + dados de melhoria extras.
 *  - Apenas os 2 MAIORES dados entram na soma.
 *  - Soma os 2 maiores + atributo + bônus = resultado.
 *  - Sucesso crítico: os 2 dados que entram na soma são ambos "6"
 *    E o resultado iguala/supera a dificuldade (se houver).
 *  - Falha crítica: os 2 dados que entram na soma são ambos "1".
 */

/**
 * Pequena pausa (ms). Usada para separar a rolagem de ataque da de defesa,
 * dando a sensação de duas rolagens distintas.
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Espera o tempo aproximado da animação 3D dos dados (Dice So Nice), se
 * estiver ativo, com um pequeno respiro adicional. Cai num delay fixo caso
 * o módulo não esteja presente.
 */
async function waitForDiceAnimation(fallbackMs = 1100) {
  const dsn = game.modules?.get?.("dice-so-nice")?.active;
  if (!dsn) {
    await delay(600);
    return;
  }
  await delay(fallbackMs);
}

import { conditionModifiers, attributeConditionDice, actorHasCondition, coverDefenseDice, hasFullCover, modificadorDeCondicao } from "./conditions.mjs";
import { playActionAnimation } from "./integrations.mjs";
import { executeActionMovement } from "./movement.mjs";
import { executarConjuracoes, conjuracoesDaAcao } from "./summon.mjs";
import { executarConjuracaoDeItens, conjuraEquipamento } from "./item-summon.mjs";
import { cardapioDeTransformacao, escolherTransformacao, transformarAlvo } from "./transform.mjs";
import { cardapioDeConcessao, concederItens } from "./grant.mjs";
import { spendActions, actionEconomyOn, actionEconomyStrict, hasAction, actionLabel, actionPoolFor } from "./actions.mjs";
import { areaFilterOverrideFor, actorRollData, resolveEffectValue, actionIsAvailable, actionIndexOf, activeEffectsOf, arcaneWordsOf, weaponTagsOf, WEAPON_ANY_TARGET, WEAPON_TAG_PREFIX, WORD_TARGET_PREFIX, ITEM_TARGET_PREFIX, CREATURE_TARGET_PREFIX, costsForLevel, resolvePreActivation, parsePreActivation, matchEffectsToRemove, removeEffectsAt, porQueNadaCasou, DEFENSE_ATTRS, normalizeKey, immuneToDamage, immuneToCondition, immunityReasonFor, fxClassLabel, durationFrom, durationLabel, creatureTypeOf, creatureTypeLabel, CREATURE_ANY_TARGET, creatureMatchesKey, creatureModKey, splitCreatureTarget, entrarEscalonados,
         ADJACENCY_SHORT, ADJACENCY_TYPES, ITEM_ACTION_SEP } from "./effects.mjs";
import { DEATH_HP, WOUND_LEVELS, woundLevelFor, setWoundLevel } from "./wounds.mjs";
import { updateActorAsGM, canAffectActor } from "./gm-proxy.mjs";
import { enchantmentMods, applyEnchantment, pedirItemParaEncantar, removeEnchantment, efeitosAplicadosPelaAcao, pedirAcoesDoItem, gastarUsosDosEncantamentos, danoExtraDoEncantamento } from "./enchant.mjs";
import { privateResource } from "./chat-privacy.mjs";
// Re-export: outros módulos importam estas funções daqui.
export { actorRollData, resolveEffectValue };
import { promptRollConfig, shouldPromptRoll, pedirAlvoPorClique } from "../apps/roll-dialog.mjs";
// template.mjs importa daqui (passesAreaFilter), então trazê-lo no topo
// fecharia um ciclo de módulos. Ele é carregado sob demanda, só quando uma
// ação em cadeia precisa reposicionar uma área — ver pedirAlvoDaCadeia.
import { requestRollConfig, requestDefenseReaction, requestDefenseReactionRun } from "./roll-request.mjs";
import { defenseReactionsOf } from "./defense-reaction.mjs";
import { isGroundItem, durezaOf, gastarDureza, removerDoChao, equipmentOf } from "./ground-items.mjs";
import { filtrarPorAntiMagia, isMagicSource } from "./anti-magic.mjs";
import { areaPorId } from "./areas.mjs";
import { icone } from "./icons.mjs";

/**
 * Executa uma rolagem do Ligeia e devolve um objeto Roll do Foundry
 * já avaliado, mais metadados de crítico.
 *
 * @param {object} opts
 * @param {number} opts.attribute   valor do atributo
 * @param {number} opts.improvement nº de dados de melhoria extras (além dos 2D)
 * @param {number} opts.bonus       bônus/redutor plano
 * @param {number|null} opts.difficulty dificuldade (ou null)
 * @returns {Promise<{roll: Roll, kept: number[], dropped: number[], total: number,
 *                     isCritSuccess: boolean, isCritFail: boolean,
 *                     outcome: string|null}>}
 */
export async function rollLigeia({
  attribute = 0,
  improvement = 0,
  bonus = 0,
  difficulty = null,
  reroll1 = 0,
  reroll6 = 0,
  critBonus = 0,
  failBonus = 0,
  baseDice = 2,
  // CRÍTICO AUTOMÁTICO: um efeito garante o crítico nesta rolagem, sem
  // depender dos dados (ver hasAutoCrit).
  forceCrit = false,
} = {}) {
  // Dados BÁSICOS: normalmente 2. Podem ser reduzidos até 1 (penalidade forte)
  // quando não há dados de melhoria para remover.
  const base = Math.max(1, Math.min(2, Math.round(Number(baseDice) || 2)));
  // Dados de melhoria: positivo = vantagem (mantém os MAIORES);
  // negativo = desvantagem (rola os mesmos dados extras e mantém os
  // MENORES). Ex.: -1D → 3d6kl2.
  const extra = Math.abs(improvement || 0);
  const totalDice = base + extra;
  const keepMode = ((improvement || 0) < 0 ? "kl" : "kh") + base;
  const flat = (attribute || 0) + (bonus || 0);

  // ----- Reroll de dados (1 e/ou 6) -----
  // Aplicamos o reroll SEMPRE manualmente após a rolagem (tanto para um
  // número limitado quanto para "todos"). Evitamos os modificadores nativos
  // do Foundry porque nesta build o `ro` não parseia o número corretamente
  // (acaba rerolando 1s). O caminho manual rerola cada dado-alvo uma vez,
  // respeitando a contagem ou "todos" (Infinity).
  const r1All = reroll1 === "all" || reroll1 === Infinity;
  const r6All = reroll6 === "all" || reroll6 === Infinity;
  const r1Count = r1All ? Infinity : Math.max(0, Number(reroll1) || 0);
  const r6Count = r6All ? Infinity : Math.max(0, Number(reroll6) || 0);

  const formulaParts = [`${totalDice}d6${keepMode}`];
  if (flat !== 0) formulaParts.push(`${flat >= 0 ? "+" : "-"} ${Math.abs(flat)}`);
  const formula = formulaParts.join(" ");

  const roll = new Roll(formula);
  await roll.evaluate();

  // Reroll manual (contagem OU todos). Reaproveita o termo de dados do roll,
  // troca os resultados marcados e recalcula o total preservando o modo de
  // manter (kh2/kl2).
  const dieTerm0 = roll.dice[0];
  if (dieTerm0 && (r1Count > 0 || r6Count > 0)) {
    await applyLimitedReroll(dieTerm0, { ones: r1Count, sixes: r6Count });
    // Recalcula quais dados ficam ativos (kh2/kl2) e o total da rolagem.
    recomputeKeep(dieTerm0, keepMode);
    // Atualiza o total do Roll somando o termo de dados + flat.
    roll._total = sumKept(dieTerm0) + flat;
  }

  // ----- CRÍTICO FORÇADO: os dados SAEM 6 -----
  // O crítico garantido não é um carimbo no resultado: os dados mostram 6 de
  // verdade. É a diferença entre "foi crítico, mas o ataque errou" e um
  // crítico que vale alguma coisa — com 6 em todos os dados vivos a soma
  // alcança o limiar de crítico sozinha, e o total é o melhor que aquele
  // personagem poderia tirar contra a defesa do outro.
  //
  // Os dados já trocados por reroll ficam como estão: eles são o histórico
  // que o cartão risca, e reescrevê-los contaria uma história que não houve.
  if (forceCrit && dieTerm0) {
    for (const r of dieTerm0.results) {
      if (r.rerolled) continue;
      r.result = 6;
    }
    recomputeKeep(dieTerm0, keepMode);
    roll._total = sumKept(dieTerm0) + flat;
  }

  // Extrai os dados individuais
  const dieTerm = roll.dice[0];
  const results = dieTerm ? dieTerm.results : [];
  const kept = results.filter((r) => r.active).map((r) => r.result);
  const dropped = results.filter((r) => !r.active).map((r) => r.result);

  // Crítico avaliado nos dados que entram na soma (os 2 maiores)
  // Crítico avaliado pela SOMA dos dados que entram na rolagem (os 2
  // mantidos), considerando apenas os dados (não soma atributo/bônus).
  //  - Crítico de sucesso: soma dos 2 dados ≥ (12 − critBonus). Padrão
  //    crita só com 12 (6+6); "crítico aprimorado" reduz o limiar (11, 10…).
  //  - Falha crítica: soma dos 2 dados ≤ (2 + failBonus). Padrão falha só
  //    com 2 (1+1); "falha piorada" aumenta o limiar (3, 4…).
  const keptSum = kept.reduce((s, v) => s + v, 0);
  // Limiares escalam com os dados básicos: com 2 dados → 12 e 2 (padrão);
  // com 1 dado → 6 e 1.
  const critThreshold = (6 * base) - Math.max(0, Number(critBonus) || 0);
  const failThreshold = base + Math.max(0, Number(failBonus) || 0);
  const isCritSuccessDice = (kept.length >= base && keptSum >= critThreshold) || !!forceCrit;
  // Com o crítico garantido não há falha crítica: as duas coisas juntas não
  // fazem sentido, e o crítico foi prometido por um efeito.
  const isCritFail = !forceCrit && kept.length >= base && keptSum <= failThreshold;

  const total = roll.total;

  let outcome = null;
  if (difficulty != null) {
    outcome = total >= difficulty ? "success" : "fail";
  }

  // Sucesso crítico só vale se igualar/superar a dificuldade (quando há uma).
  // Sem dificuldade, atingir o limiar de dados já conta como crítico.
  // O crítico garantido dispensa a dificuldade: o efeito promete o crítico,
  // não "crítico se você já teria acertado".
  const isCritSuccess = forceCrit
    || (isCritSuccessDice && (difficulty == null || total >= difficulty));

  // Se os limiares se sobrepõem (config extrema), o sucesso crítico tem
  // prioridade: não marca falha crítica ao mesmo tempo.
  const isCritFailFinal = isCritFail && !isCritSuccessDice;

  return {
    roll,
    kept,
    dropped,
    total,
    isCritSuccess,
    isCritFail: isCritFailFinal,
    // Marca para a mensagem distinguir o crítico de dados do garantido.
    critForced: !!forceCrit,
    outcome,
    difficulty,
    flat,
    totalDice,
    baseDice: base,
  };
}

/**
 * Reroll manual com contagem limitada. Para cada dado que mostra o valor
 * alvo (1 e/ou 6), até o limite informado, marca o resultado original como
 * descartado por reroll e adiciona um novo resultado no lugar.
 * @param {DiceTerm} dieTerm  termo de dados (d6) já avaliado
 * @param {{ones:number, sixes:number}} limits  quantos rerrolar de cada
 */
async function applyLimitedReroll(dieTerm, { ones = 0, sixes = 0 } = {}) {
  let remainingOnes = ones === Infinity ? Infinity : ones;
  let remainingSixes = sixes === Infinity ? Infinity : sixes;
  const faces = dieTerm.faces || 6;
  const newResults = [];
  for (const res of dieTerm.results) {
    // Rerrola QUALQUER dado que tenha caído no valor alvo, inclusive os que
    // o "manter os 2 maiores" (kh2/kl2) já havia descartado — um 1 continua
    // sendo um 1, mesmo que não fosse entrar na soma. Só ficam de fora os
    // que já foram rerrolados nesta passagem.
    if (res.rerolled) { newResults.push(res); continue; }
    let doReroll = false;
    if (res.result === 1 && remainingOnes > 0) { doReroll = true; if (remainingOnes !== Infinity) remainingOnes--; }
    else if (res.result === 6 && remainingSixes > 0) { doReroll = true; if (remainingSixes !== Infinity) remainingSixes--; }

    if (doReroll) {
      res.rerolled = true;
      res.active = false; // o valor original sai da soma
      newResults.push(res);
      // Novo dado no lugar
      const newVal = Math.ceil(CONFIG.Dice.randomUniform() * faces);
      newResults.push({ result: newVal, active: true });
    } else {
      newResults.push(res);
    }
  }
  dieTerm.results = newResults;
}

/**
 * Recalcula quais resultados ficam "ativos" segundo o modo de manter
 * (kh2 = 2 maiores; kl2 = 2 menores), considerando apenas os dados não
 * rerrolados (os rerrolados já estão com active=false).
 */
function recomputeKeep(dieTerm, keepMode) {
  // keepMode: "kh2" | "kl2" | "kh1" | "kl1" ...
  const m = /^(kl|kh)(\d+)$/.exec(String(keepMode)) || [];
  const low = m[1] === "kl";
  const n = Math.max(1, Number(m[2]) || 2);
  const live = dieTerm.results.filter((r) => !r.rerolled);
  // Ordena por valor
  const sorted = [...live].sort((a, b) => a.result - b.result);
  const keep = low ? sorted.slice(0, n) : sorted.slice(-n);
  const keepSet = new Set(keep);
  for (const r of live) {
    r.active = keepSet.has(r);
    // Mantém o "descartado" coerente com o que ficou ativo: um dado que era
    // descartado e, depois do reroll, passou a contar não pode continuar
    // riscado na mensagem do chat (e vice-versa).
    r.discarded = !r.active;
  }
}

/** Soma os resultados ativos de um termo de dados. */
function sumKept(dieTerm) {
  return dieTerm.results.filter((r) => r.active).reduce((s, r) => s + r.result, 0);
}

/**
 * Combina dois valores de reroll (número ≥0 ou "all"/Infinity). "all" vence.
 */
export function mergeReroll(a, b) {
  const aAll = a === "all" || a === Infinity;
  const bAll = b === "all" || b === Infinity;
  if (aAll || bAll) return Infinity;
  return (Number(a) || 0) + (Number(b) || 0);
}

/**
 * Soma os bônus de conjuração restritos às PALAVRAS ARCANAS desta magia.
 *
 * Um efeito pode mirar "Conjuração (todas)" ou uma palavra específica. Aqui
 * juntamos o que vale para ESTA magia: cada palavra dela que tenha bônus
 * entra na conta, então uma magia Maior com três palavras pode acumular três
 * bônus diferentes. Magias sem a palavra não recebem nada.
 *
 * REPETIÇÃO CONTA DE NOVO: a magia é percorrida palavra por palavra, então uma
 * magia com "ácida, ácida" soma o bônus de ácida duas vezes (+1 vira +2). Vale
 * para tudo — bônus, dados, crítico e rerrolagem.
 *
 * Só vale quando a rolagem é de Conjuração e o item é uma magia.
 *
 * @param {Actor} actor
 * @param {Item}  item     a magia sendo conjurada
 * @param {string} attrKey atributo da rolagem
 * @returns {{bonus:number, dice:number, rollDice:number, critBonus:number,
 *            failBonus:number, reroll1:(number|string), reroll6:(number|string),
 *            palavras:string[]}}
 */
export function arcaneWordMods(actor, item, attrKey) {
  const vazio = {
    bonus: 0, dice: 0, rollDice: 0, critBonus: 0, failBonus: 0,
    reroll1: 0, reroll6: 0, palavras: [],
  };
  if (attrKey !== "conjuracao") return vazio;
  const mapa = actor?.system?.wordMods;
  if (!mapa) return vazio;
  const palavras = arcaneWordsOf(item);
  if (!palavras.length) return vazio;

  const out = { ...vazio, palavras: [] };
  for (const palavra of palavras) {
    const m = mapa[palavra];
    if (!m) continue;
    out.bonus += m.bonus || 0;
    out.dice += m.dice || 0;
    out.rollDice += m.rollDice || 0;
    out.critBonus += m.critBonus || 0;
    out.failBonus += m.failBonus || 0;
    out.reroll1 = mergeReroll(out.reroll1, m.reroll1 || 0);
    out.reroll6 = mergeReroll(out.reroll6, m.reroll6 || 0);
    out.palavras.push(palavra);
  }
  if (out.reroll1 === Infinity) out.reroll1 = "all";
  if (out.reroll6 === Infinity) out.reroll6 = "all";
  return out;
}

/**
 * Soma os bônus restritos às TIPAGENS de arma deste item.
 *
 * É a contraparte das palavras arcanas para as armas, com duas diferenças:
 * não há teto de tipagens, e não há gatilho por atributo — se a rolagem sai
 * daquela arma, as tipagens dela valem, seja com Força ou Agilidade.
 *
 * Entram na conta o alvo "arma" (qualquer arma tipada) e cada "arma:<tipagem>"
 * que o item tenha. Duas tipagens diferentes com bônus acumulam; a mesma
 * tipagem não se repete numa arma, então não há acúmulo por repetição.
 *
 * @param {Actor} actor
 * @param {Item}  item
 * @returns {{bonus:number, dice:number, rollDice:number, critBonus:number,
 *            failBonus:number, reroll1:(number|string), reroll6:(number|string),
 *            damage:number, tipagens:string[]}}
 */
/**
 * Modificadores que valem nas ações de UM ITEM específico.
 *
 * Um efeito pode mirar "Item — Espada Longa": a partir daí toda ação
 * daquela espada ganha o bônus, seja ela qual for. Casa pelo NOME
 * normalizado, então a espada continua reconhecida se o item for copiado
 * para outra ficha, onde o id é outro.
 *
 * @param {Actor} actor
 * @param {Item}  item
 * @returns {{bonus:number, dice:number, rollDice:number, critBonus:number,
 *            failBonus:number, reroll1:(number|string), reroll6:(number|string),
 *            damage:number}}
 */
export function itemTargetMods(actor, item, action = null) {
  const vazio = {
    bonus: 0, dice: 0, rollDice: 0, critBonus: 0, failBonus: 0,
    reroll1: 0, reroll6: 0, damage: 0,
  };
  const mapa = actor?.system?.itemMods;
  if (!mapa || !item) return vazio;

  const chaves = chavesDoItem(item, mapa);

  // E duas larguras: a do item inteiro e a de UMA ação dele.
  const rotuloAcao = normalizeKey(action?.label || "");
  const baldes = [];
  for (const base of chaves) {
    if (mapa[base]) baldes.push(mapa[base]);
    if (rotuloAcao && mapa[`${base}${ITEM_ACTION_SEP}${rotuloAcao}`]) {
      baldes.push(mapa[`${base}${ITEM_ACTION_SEP}${rotuloAcao}`]);
    }
  }
  if (!baldes.length) return vazio;

  const out = { ...vazio };
  for (const m of baldes) {
    out.bonus += m.bonus || 0;
    out.dice += m.dice || 0;
    out.rollDice += m.rollDice || 0;
    out.critBonus += m.critBonus || 0;
    out.failBonus += m.failBonus || 0;
    out.damage += m.damage || 0;
    out.reroll1 = mergeReroll(out.reroll1, m.reroll1 || 0);
    out.reroll6 = mergeReroll(out.reroll6, m.reroll6 || 0);
  }
  return out;
}

/**
 * O personagem crita AUTOMATICAMENTE nesta rolagem?
 *
 * Um efeito do tipo "crítico automático" marca alvos de rolagem — os mesmos
 * do bônus, a lista inteira: "todas", um atributo, uma categoria de
 * ataque/defesa, uma palavra arcana, uma tipagem de arma, um item da ficha
 * ou um tipo de criatura do outro lado. Se qualquer alvo marcado valer para
 * esta rolagem, os dados saem 6.
 *
 * @param {Actor} actor
 * @param {string} attrKey
 * @param {string|string[]} [categorias]
 * @param {{item?:Item, action?:object, alvos?:Actor[]}} [ctx] O contexto que
 *   os alvos mais específicos precisam para serem conferidos.
 * @returns {boolean}
 */
/**
 * Este alvo de rolagem vale para ESTA rolagem?
 *
 * É a mesma pergunta que cada balde de bônus responde do seu jeito (palavra
 * arcana, tipagem de arma, item da ficha, tipo de criatura). Aqui ela é
 * respondida UMA vez, com as mesmas regras, para o crítico automático poder
 * mirar tudo o que o bônus mira — era o que faltava: a lista de alvos
 * oferecia "tipo de arma" e "palavra arcana", e nenhum dos dois fazia nada.
 *
 * @param {string} alvo O alvo marcado no efeito, na forma canônica.
 * @param {object} ctx
 * @returns {boolean}
 */
function alvoValeNaRolagem(alvo, { actor, attrKey, cats, item, action, alvos }) {
  if (!alvo) return false;
  if (alvo === "all") return true;
  if (attrKey && alvo === attrKey) return true;
  if (cats.includes(alvo)) return true;

  // PALAVRA ARCANA: como no bônus, só vale em rolagens de Conjuração, e só
  // nas magias que carregam a palavra.
  if (alvo.startsWith(WORD_TARGET_PREFIX)) {
    if (attrKey !== "conjuracao" || !item) return false;
    const p = alvo.slice(WORD_TARGET_PREFIX.length);
    return !!p && arcaneWordsOf(item).includes(p);
  }

  // TIPAGEM DE ARMA: "arma" vale em qualquer arma tipada; "arma:Haste" só
  // nas que têm aquela tipagem.
  if (alvo === WEAPON_ANY_TARGET) return !!item && weaponTagsOf(item).length > 0;
  if (alvo.startsWith(WEAPON_TAG_PREFIX)) {
    if (!item) return false;
    const tag = normalizeKey(alvo.slice(WEAPON_TAG_PREFIX.length));
    return !!tag && weaponTagsOf(item).some((t) => normalizeKey(t) === tag);
  }

  // UM ITEM DA FICHA — e, se o efeito disse, uma ação dele só.
  if (alvo.startsWith(ITEM_TARGET_PREFIX)) {
    if (!item) return false;
    const [base, soAcao] = alvo.slice(ITEM_TARGET_PREFIX.length).split(ITEM_ACTION_SEP);
    if (!base) return false;
    if (soAcao && normalizeKey(action?.label || "") !== soAcao) return false;
    return chavesDoItem(item, actor?.system?.itemMods).has(base);
  }

  // TIPO DE CRIATURA do outro lado: vale quando TODO o outro lado casa,
  // igual ao bônus (ver creatureTypeMods).
  if (alvo === CREATURE_ANY_TARGET || alvo.startsWith(CREATURE_TARGET_PREFIX)) {
    const lista = (Array.isArray(alvos) ? alvos : []).filter((a) => a && a !== actor);
    if (!lista.length) return false;
    if (alvo === CREATURE_ANY_TARGET) return true;
    // creatureMatchesKey espera a CHAVE do balde ("morto_vivo",
    // "humanoide:elfo"), não o alvo cru com o prefixo "criatura:".
    const chave = creatureModKey(alvo);
    return !!chave && lista.every((a) => creatureMatchesKey(a, chave));
  }

  return false;
}

export function hasAutoCrit(actor, attrKey, categorias = null, ctx = {}) {
  const marcados = actor?.system?.autoCrit;
  if (!Array.isArray(marcados) || !marcados.length) return false;
  const cats = Array.isArray(categorias) ? categorias : (categorias ? [categorias] : []);
  const { item = null, action = null, alvos = null } = ctx || {};
  return marcados.some((alvo) => alvoValeNaRolagem(String(alvo || ""), {
    actor, attrKey, cats, item, action, alvos,
  }));
}

/**
 * Os nomes pelos quais um efeito pode ter apontado para ESTE item.
 *
 * Três maneiras: pelo nome, pelo UUID inteiro e pelo id curto. O id também
 * é aceito dentro de um UUID (Actor.xxx.Item.yyy), que é o que o "Copiar
 * UUID" do Foundry entrega. Conjunto, não lista: a mesma chave encontrada
 * por dois caminhos seria somada duas vezes, e o bônus sairia dobrado.
 *
 * Saiu de dentro de itemTargetMods porque o crítico automático precisa da
 * MESMA resposta: duas versões disso dariam dois veredictos para a mesma
 * pergunta ("este efeito é deste item?").
 *
 * @param {Item} item
 * @param {object} [mapa] Os baldes por item, quando houver — é deles que
 *   saem os UUIDs de outras fichas que terminam neste mesmo item.
 * @returns {Set<string>}
 */
export function chavesDoItem(item, mapa = null) {
  const chaves = new Set();
  if (!item) return chaves;
  if (item.name) chaves.add(normalizeKey(item.name));
  if (item.uuid) chaves.add(`#id:${item.uuid}`);
  if (item.id) chaves.add(`#id:${item.id}`);
  // Um UUID apontando para este item a partir de OUTRA ficha: o caminho
  // difere, o id do item no fim dele não.
  for (const k of Object.keys(mapa || {})) {
    if (!k.startsWith("#id:")) continue;
    const base = k.split(ITEM_ACTION_SEP)[0];
    if (chaves.has(base)) continue;
    if (item.id && base.slice(4).split(".").pop() === item.id) chaves.add(base);
  }
  return chaves;
}

export function weaponTagMods(actor, item) {
  const vazio = {
    bonus: 0, dice: 0, rollDice: 0, critBonus: 0, failBonus: 0,
    reroll1: 0, reroll6: 0, damage: 0, tipagens: [],
  };
  const mapa = actor?.system?.weaponMods;
  if (!mapa) return vazio;
  const tipagens = weaponTagsOf(item);
  if (!tipagens.length) return vazio;

  const out = { ...vazio, tipagens: [] };
  // "arma" puro primeiro: vale para qualquer arma que tenha ao menos uma
  // tipagem, e soma junto das tipagens específicas.
  for (const chave of [WEAPON_ANY_TARGET, ...tipagens]) {
    const m = mapa[chave];
    if (!m) continue;
    out.bonus += m.bonus || 0;
    out.dice += m.dice || 0;
    out.rollDice += m.rollDice || 0;
    out.critBonus += m.critBonus || 0;
    out.failBonus += m.failBonus || 0;
    out.damage += m.damage || 0;
    out.reroll1 = mergeReroll(out.reroll1, m.reroll1 || 0);
    out.reroll6 = mergeReroll(out.reroll6, m.reroll6 || 0);
    if (chave !== WEAPON_ANY_TARGET) out.tipagens.push(chave);
  }
  if (out.reroll1 === Infinity) out.reroll1 = "all";
  if (out.reroll6 === Infinity) out.reroll6 = "all";
  return out;
}

/**
 * O que os efeitos mirados em TIPOS DE CRIATURA somam contra um conjunto de
 * alvos — "+2 de dano contra mortos-vivos", "-1D contra fadas".
 *
 * A regra do que vale depende do que se está somando:
 *  - no DANO, é alvo por alvo, e aí basta o tipo daquela criatura;
 *  - na ROLAGEM, que é uma só para o ataque inteiro, o bônus vale quando
 *    TODO o outro lado é daquele tipo. Três mortos-vivos recebem o bônus;
 *    dois mortos-vivos e um humano, não — o dado é um, e não há como ele
 *    valer mais contra parte da mesa.
 *
 * O alvo "criatura" puro (qualquer tipo) soma sempre que há alguém do outro
 * lado, junto do tipo específico.
 *
 * @param {Actor} actor  quem ataca
 * @param {Array<Actor>} alvos
 * @returns {{bonus:number, dice:number, rollDice:number, critBonus:number,
 *            failBonus:number, reroll1:(number|string), reroll6:(number|string),
 *            damage:number, tipos:string[]}}
 */
export function creatureTypeMods(actor, alvos) {
  const vazio = {
    bonus: 0, dice: 0, rollDice: 0, critBonus: 0, failBonus: 0,
    reroll1: 0, reroll6: 0, damage: 0, tipos: [],
  };
  const mapa = actor?.system?.creatureMods;
  if (!mapa) return vazio;
  const lista = (Array.isArray(alvos) ? alvos : [alvos]).filter(Boolean);
  if (!lista.length) return vazio;

  // Cada balde vale quando TODO o outro lado casa com a chave dele — o
  // tipo e, se a chave exigir, a raça ou a herança. O balde "criatura"
  // (qualquer tipo) vale sempre que houver alguém do outro lado.
  const out = { ...vazio, tipos: [] };
  for (const chave of Object.keys(mapa)) {
    if (chave !== CREATURE_ANY_TARGET && !lista.every((a) => creatureMatchesKey(a, chave))) continue;
    const m = mapa[chave];
    if (!m) continue;
    out.bonus += m.bonus || 0;
    out.dice += m.dice || 0;
    out.rollDice += m.rollDice || 0;
    out.critBonus += m.critBonus || 0;
    out.failBonus += m.failBonus || 0;
    out.damage += m.damage || 0;
    out.reroll1 = mergeReroll(out.reroll1, m.reroll1 || 0);
    out.reroll6 = mergeReroll(out.reroll6, m.reroll6 || 0);
    if (chave !== CREATURE_ANY_TARGET) out.tipos.push(chave);
  }
  if (out.reroll1 === Infinity) out.reroll1 = "all";
  if (out.reroll6 === Infinity) out.reroll6 = "all";
  return out;
}

/* ---------------------------------------------------------------------- */
/*  Categorias de rolagem (ataque / defesa, corpo a corpo x à distância)    */
/* ---------------------------------------------------------------------- */

/**
 * Categorias de rolagem que valem para um ATAQUE, conforme a ação.
 * Sempre inclui "attack" (qualquer ataque) MAIS a variante correspondente:
 * "attackMelee" se a ação está marcada como corpo a corpo, senão
 * "attackRanged". Nunca as duas — é isso que faz um bônus "só corpo a corpo"
 * não valer numa ação à distância, e vice-versa.
 * @param {boolean} isMelee A ação tem "esta ação é corpo a corpo" marcado?
 * @returns {string[]}
 */
export function attackCategories(isMelee) {
  return ["attack", isMelee ? "attackMelee" : "attackRanged"];
}

/**
 * Categorias de rolagem que valem para uma DEFESA. O que decide melee x
 * ranged é o ATAQUE que está chegando (a ação do atacante), não o defensor.
 * @param {boolean} isMelee O ataque recebido é corpo a corpo?
 * @returns {string[]}
 */
export function defenseCategories(isMelee, attrKey = "", fromMagic = false) {
  // A origem física (corpo a corpo OU à distância) e, por cima, "magia"
  // quando o ataque veio de uma magia. São ACUMULATIVAS de propósito: um
  // toque mágico é corpo a corpo E magia, então um bônus contra qualquer
  // uma das duas coisas deve valer.
  const origens = [isMelee ? "Melee" : "Ranged"];
  if (fromMagic) origens.push("Magia");

  const out = ["defense"];
  for (const o of origens) {
    out.push(`defense${o}`);
    // Combinação com o atributo usado para se defender.
    if (DEFENSE_ATTRS.includes(attrKey)) out.push(`${attrKey}${o}`);
  }
  return out;
}

/**
 * Normaliza um argumento de categoria (string, array ou nada) para array.
 */
function catList(category) {
  if (Array.isArray(category)) return category.filter(Boolean);
  return category ? [category] : [];
}

/**
 * Soma os dados de melhoria e os bônus das categorias de rolagem informadas,
 * já incluindo "all" (todas as rolagens). Usar isto em vez de ler
 * `rollMods.attack` na mão garante que as variantes corpo a corpo / à
 * distância entrem junto.
 * @param {Actor} actor
 * @param {string|string[]} category
 * @returns {{dice:number, bonus:number}}
 */
export function categoryMods(actor, category = null) {
  const rm = actor?.system?.rollMods || {};
  let dice = rm.all?.dice || 0;
  let bonus = rm.all?.bonus || 0;
  for (const c of catList(category)) {
    if (c === "all" || !rm[c]) continue;
    dice += rm[c].dice || 0;
    bonus += rm[c].bonus || 0;
  }
  return { dice, bonus };
}

/**
 * Calcula o reroll (1s e 6s) efetivo para uma rolagem de um ator, combinando:
 *  - o reroll do atributo/secundário (attrReroll[key])
 *  - o reroll da categoria "all" (todas as rolagens)
 *  - o reroll das categorias extras informadas ("attack", "attackMelee"…).
 *    Aceita uma string ou um array (ver attackCategories/defenseCategories).
 * @returns {{reroll1:(number|'all'), reroll6:(number|'all')}}
 */
export function rerollFor(actor, key, category = null) {
  const ar = actor?.system?.attrReroll?.[key] || {};
  const rm = actor?.system?.rollMods || {};
  let r1 = mergeReroll(ar.reroll1 || 0, rm.all?.reroll1 || 0);
  let r6 = mergeReroll(ar.reroll6 || 0, rm.all?.reroll6 || 0);
  for (const c of catList(category)) {
    if (c === "all" || !rm[c]) continue;
    r1 = mergeReroll(r1, rm[c].reroll1 || 0);
    r6 = mergeReroll(r6, rm[c].reroll6 || 0);
  }
  return { reroll1: r1 === Infinity ? "all" : r1, reroll6: r6 === Infinity ? "all" : r6 };
}

/**
 * Calcula o crítico aprimorado (critBonus) e a falha piorada (failBonus)
 * efetivos para uma rolagem, combinando o atributo + categoria "all" +
 * as categorias extras ("attack"/"attackMelee"/"defense"/…). Aceita uma
 * string ou um array.
 * @returns {{critBonus:number, failBonus:number}}
 */
export function critFor(actor, key, category = null) {
  const ac = actor?.system?.attrCrit?.[key] || {};
  const rm = actor?.system?.rollMods || {};
  let critBonus = (ac.critBonus || 0) + (rm.all?.critBonus || 0);
  let failBonus = (ac.failBonus || 0) + (rm.all?.failBonus || 0);
  for (const c of catList(category)) {
    if (c === "all" || !rm[c]) continue;
    critBonus += rm[c].critBonus || 0;
    failBonus += rm[c].failBonus || 0;
  }
  return { critBonus, failBonus };
}

/**
 * Monta o conteúdo HTML da mensagem de chat para uma rolagem.
 */
export function buildRollFlavor({ label, result }) {
  let tag = "";
  if (result.isCritSuccess) {
    tag = `<span class="ligeia-crit success">${icone("star")} Sucesso Crítico${result.critForced ? " garantido" : ""} ${icone("star")}</span>`;
  } else if (result.isCritFail) {
    tag = `<span class="ligeia-crit fail">${icone("xmark")} Falha Crítica ${icone("xmark")}</span>`;
  } else if (result.outcome === "success") {
    tag = `<span class="ligeia-outcome ok">${icone("check")} Sucesso (DC ${result.difficulty})</span>`;
  } else if (result.outcome === "fail") {
    tag = `<span class="ligeia-outcome ko">${icone("xmark")} Falha (DC ${result.difficulty})</span>`;
  }
  return `<div class="ligeia-roll-flavor"><strong>${label || "Rolagem"}</strong>${
    tag ? " " + tag : ""
  }</div>`;
}

/**
 * Posta uma rolagem no chat do Foundry.
 *
 * @param {object} opts
 * @param {Actor} opts.actor
 * @param {string} opts.label
 * @param {object} opts.result  retorno de rollLigeia
 * @param {boolean} opts.hidden se true, sussurra só para GMs (blind)
 */
export async function postRollToChat({ actor, label, result, hidden = false }) {
  const flavor = buildRollFlavor({ label, result });
  const speaker = ChatMessage.getSpeaker({ actor });

  const messageData = {
    speaker,
    flavor,
    rolls: [result.roll],
    sound: CONFIG.sounds.dice,
  };

  if (hidden) {
    // Rolagem oculta: visível só para o GM (e o autor vê como blind roll)
    messageData.whisper = ChatMessage.getWhisperRecipients("GM");
    messageData.blind = true;
  }

  return ChatMessage.create(messageData);
}

/* ======================================================================== */
/*  AÇÕES DE ITEM: rolagem de ataque, defesa do alvo e dano com tipo         */
/* ======================================================================== */

/**
 * Resolve {value, dice} de um atributo (primário ou secundário) de um ator.
 * Atributos secundários: bloqueio, esquiva, conjuracao, iniciativa.
 * Atributos primários: forca, agilidade, vigor, mente, percepcao.
 */
export function resolveAttr(actor, key) {
  const sys = actor?.system || {};
  const prim = sys.attributes?.[key];
  if (prim) {
    // value/dice = TOTAL (base + bônus de atributo/dados de efeitos).
    // rollBonus = bônus que vale só na rolagem (some ao "bonus" do rollLigeia).
    return {
      value: prim.total ?? prim.value ?? 0,
      dice: prim.totalDice ?? prim.dice ?? 0,
      rollBonus: prim.rollBonus || 0,
      rollDice: prim.rollDice || 0,
      key,
    };
  }
  const sec = sys.secondary || {};
  if (key in sec) {
    const value = sec[key] || 0;
    // Os dados de melhoria dos secundários já vêm calculados em
    // prepareDerivedData (herdam do primário + efeitos). Fallback ao primário.
    const diceMap = {
      bloqueio: sec.bloqueioDice ?? sys.attributes?.forca?.dice ?? 0,
      esquiva: sec.esquivaDice ?? sys.attributes?.agilidade?.dice ?? 0,
      conjuracao: sec.conjuracaoDice ?? sys.attributes?.mente?.dice ?? 0,
      iniciativa: sec.iniciativaDice || 0,
    };
    return {
      value,
      dice: diceMap[key] || 0,
      rollBonus: sys.secondaryRollBonus?.[key] || 0,
      rollDice: sys.secondaryRollDice?.[key] || 0,
      key,
    };
  }
  return { value: 0, dice: 0, rollBonus: 0, rollDice: 0, key };
}

/** Rótulo de um tipo de dano, tratando também o dano "Final". */
export function dmgTypeLabel(type) {
  if (!type) return "";
  const cfg = CONFIG.LIGEIA || {};
  if (type === (cfg.finalDamageType || "final")) return cfg.finalDamageLabel || "Final";
  return cfg.damageTypes?.[type] || type;
}

/**
 * A REDUÇÃO DE DANO (RD) de um ator contra um tipo de dano.
 *
 * Proteções contra o MESMO tipo de dano NÃO SE ACUMULAM: vale a maior. É a
 * regra do livro, na seção "Não Se Acumulam" da Sessão 2 — *"Proteções
 * contra um mesmo tipo de dano não se acumulam, é aplicada a proteção com
 * maior valor."* Duas fontes de RD 2 e RD 3 contra contundente dão 3, não 5,
 * e não importa de onde cada uma vem.
 *
 * Tipos DIFERENTES continuam cada um com a sua, porque esta conta é feita
 * uma vez por tipo de dano: RD 2 de corte e RD 3 de contundente convivem
 * sem se ver.
 *
 * Uma RD sem tipo (ou "all") protege contra qualquer dano, e por isso entra
 * na mesma disputa do tipo que estiver sendo sofrido — ela também é uma
 * proteção contra aquele dano. RD 2 geral com RD 3 contundente dá 3 contra
 * contundente e 2 contra todo o resto.
 *
 * AS EXCEÇÕES QUE ACUMULAM (pedido do Pedro):
 *  - "Acumulativa" (rdStack): soma POR CIMA de tudo, venha de onde vier;
 *  - "acumula no item" (rdStackItem, só em efeito de item): soma com as
 *    outras RD do MESMO item. O item vira uma proteção só — a maior RD
 *    comum dele mais essas —, e essa proteção disputa com as dos outros
 *    itens e efeitos pela maior.
 *
 *   RD = maior proteção entre as fontes + soma das "Acumulativa"
 *
 * Armadura com RD 2 corte e RD 1 corte "acumula no item" protege 3; um
 * escudo com RD 2 corte não soma (vale a maior, 3); uma magia com RD 1
 * "Acumulativa" soma: 4. O total nunca fica abaixo de 0 — dano a mais é
 * assunto da vulnerabilidade, não da proteção.
 *
 * @returns {number} a proteção aplicável (0 se não houver nenhuma)
 */
export function damageReductionFor(actor, damageType) {
  // Dano "Final" não é redutível: ignora qualquer Redução de Dano.
  if (damageType === (CONFIG.LIGEIA?.finalDamageType || "final")) return 0;
  const vale = (e) => {
    if (!e || e.type !== "rd" || e.enabled === false) return false;
    const t = e.damageType || "";
    return !t || t === "all" || t === damageType;
  };
  let maior = 0;      // a maior proteção entre as fontes (não acumulam)
  let acumulada = 0;  // as "Acumulativa": somam por cima de tudo
  // Uma FONTE é um item, ou um efeito aplicado na ficha.
  const fonte = (lista, { doItem = false } = {}) => {
    let comum = 0;    // a maior RD comum desta fonte (começa em 0: negativa não piora)
    let noItem = 0;   // as "acumula no item" desta fonte
    for (const e of lista) {
      if (!vale(e)) continue;
      const v = resolveEffectValue(e.value, actor);
      if (e.rdStack) acumulada += v;
      else if (doItem && e.rdStackItem) noItem += v;
      else comum = Math.max(comum, v);
    }
    maior = Math.max(maior, comum + noItem);
  };
  for (const item of actor?.items || []) {
    // activeEffectsOf cuida de modo (ativo/passivo), liga/desliga e nível
    // B/A/E — a conferência manual que havia aqui ignorava o nível, então
    // uma RD de nível épico contava numa habilidade ainda básica.
    fonte(activeEffectsOf(item), { doItem: true });
  }
  // Efeitos aplicados na ficha (buffs de resistência) entram na mesma disputa.
  for (const ae of actor?.system?.appliedEffects || []) {
    if (ae.disabled) continue;
    fonte(ae.effects || []);
  }
  return Math.max(0, maior + acumulada);
}

/**
 * Soma a VULNERABILIDADE de um ator a um tipo de dano, a partir dos efeitos
 * ativos dos seus itens (respeitando modo, liga/desliga e nível B/A/E) e dos
 * efeitos aplicados na ficha. Um efeito sem tipo (ou "all") vale para
 * qualquer tipo de dano.
 *
 * Cada efeito "vuln" pode ser:
 *   - FIXO (padrão): soma N ao dano recebido daquele tipo (espelho da RD);
 *   - PERCENTUAL (vulnPercent): +N% sobre o dano daquele tipo (100 = dobro).
 * Havendo vários, os fixos somam e os percentuais somam entre si.
 *
 * @returns {{flat:number, pct:number, mult:number}}
 */
export function damageVulnerabilityFor(actor, damageType) {
  let flat = 0;
  let pct = 0;
  const add = (e) => {
    const t = e.damageType || "";
    if (t && t !== "all" && t !== damageType) return;
    const v = resolveEffectValue(e.value, actor);
    if (e.vulnPercent) pct += v;
    else flat += v;
  };
  for (const item of actor?.items || []) {
    // activeEffectsOf já cuida de modo (ativo/passivo), enabled e nível.
    for (const e of activeEffectsOf(item)) {
      if (e.type === "vuln") add(e);
    }
  }
  for (const ae of actor?.system?.appliedEffects || []) {
    if (ae.disabled) continue;
    for (const e of ae.effects || []) {
      if (e.type !== "vuln" || e.enabled === false) continue;
      add(e);
    }
  }
  // Multiplicador nunca fica negativo (uma "vulnerabilidade" de -100% zeraria).
  return { flat, pct, mult: Math.max(0, 1 + pct / 100) };
}

/**
 * Aplica dano/drenagem a um recurso de um ator.
 *  - "hp" (Vida): desconta do PV temporário primeiro, depois do PV.
 *  - "mp" (Mana) / "heroic" (Pontos Heroicos): desconta direto do valor.
 *
 * Só altera a ficha se o usuário tiver permissão (OWNER) sobre o alvo.
 *
 * @param {Actor} actor  alvo
 * @param {number} amount  quantidade já calculada
 * @param {string} resource  "hp" | "mp" | "heroic"
 */
export async function applyDamageToActor(actor, amount, resource = "hp") {
  const dmg = Math.max(0, Math.floor(amount));
  const res = actor.system?.resources?.[resource];
  if (!res || dmg <= 0) {
    return { applied: false, dmg, fromTemp: 0, resource };
  }
  // Sem ser dono da ficha (ex.: jogador atingindo um NPC), a alteração é
  // repassada ao Mestre — o jogador nunca abre a ficha do alvo.
  if (!canAffectActor(actor)) {
    return { applied: false, dmg, fromTemp: 0, resource, noPermission: true, noGM: true };
  }

  const update = {};
  let fromTemp = 0;
  let rest = dmg;

  // PV temporário só existe para hp
  if (resource === "hp") {
    const temp = res.temp || 0;
    fromTemp = Math.min(temp, dmg);
    rest = dmg - fromTemp;
    update["system.resources.hp.temp"] = temp - fromTemp;
  }

  // PV podem ficar NEGATIVOS: o excedente define o nível de ferimento, até
  // o limite de -7 (morte automática). Outros recursos param em 0.
  const floor = resource === "hp" ? DEATH_HP : 0;
  const newValue = Math.max(floor, (res.value || 0) - rest);
  update[`system.resources.${resource}.value`] = newValue;
  const r = await updateActorAsGM(actor, update);
  if (!r.ok) return { applied: false, dmg, fromTemp: 0, resource, noPermission: true, ...r };

  const wound = resource === "hp" ? woundLevelFor(newValue) : null;

  return {
    applied: true,
    dmg,
    fromTemp,
    newValue,
    newMax: res.max,
    resource,
    downed: resource === "hp" && newValue <= 0,
    wound,
  };
}

/**
 * Explica por que uma alteração no alvo não foi aplicada. O caminho normal é
 * o relé pelo Mestre (ver helpers/gm-proxy.mjs); quando ele não funciona, o
 * motivo ajuda a identificar o que falta.
 */
function relayFailNote(res) {
  if (res?.noGM) return "Nenhum Mestre conectado — o alvo não pôde ser alterado.";
  if (res?.timeout) return "O Mestre não respondeu a tempo — o alvo não foi alterado.";
  return "Não foi possível alterar a ficha do alvo.";
}

/**
 * Aplica CURA a um ator, somando ao recurso e limitando ao máximo da ficha.
 * Cura não interage com PV temporário, RD nem multiplicadores de condição.
 * @returns {{applied:boolean, heal:number, gained:number, newValue?:number,
 *            newMax?:number, resource:string, noPermission?:boolean}}
 */
export async function applyHealingToActor(actor, amount, resource = "hp") {
  const heal = Math.max(0, Math.floor(amount));
  const res = actor.system?.resources?.[resource];
  if (!res || heal <= 0) {
    return { applied: false, heal, gained: 0, resource };
  }
  if (!canAffectActor(actor)) {
    return { applied: false, heal, gained: 0, resource, noPermission: true, noGM: true };
  }
  const max = res.max || 0;

  // FERIMENTOS GRAVES / À BEIRA DA MORTE: a cura mágica sobe o NÍVEL DE
  // FERIMENTO "independente de quantos pontos de vida ele recuperaria" —
  // grave vira leve (PV 0) e à beira da morte vira moderado (PV -1). Morto
  // não é curado por cura comum.
  if (resource === "hp") {
    const level = woundLevelFor(res.value || 0);
    if (level?.key === "morto") {
      return { applied: false, heal, gained: 0, resource, dead: true };
    }
    if (level?.magicTo) {
      const to = WOUND_LEVELS[level.magicTo];
      await setWoundLevel(actor, level.magicTo, { announce: false });
      return {
        applied: true, heal, gained: to.hp - (res.value || 0),
        newValue: to.hp, newMax: max, resource,
        woundFrom: level.key, woundTo: level.magicTo, woundLabel: to.label,
      };
    }
  }

  const newValue = Math.min(max, (res.value || 0) + heal);
  const gained = newValue - (res.value || 0);
  const r = await updateActorAsGM(actor, { [`system.resources.${resource}.value`]: newValue });
  if (!r.ok) return { applied: false, heal, gained: 0, resource, noPermission: true, ...r };
  return { applied: true, heal, gained, newValue, newMax: max, resource };
}

/**
 * Concede SOBREVIDA (PV temporário) a um ator.
 * Regra padrão: sobrevida NÃO acumula — fica o MAIOR valor entre a atual e
 * a concedida. Com stack=true, soma à atual (para efeitos que "adicionam").
 * @returns {{applied:boolean, gain:number, kept?:boolean, newTemp?:number,
 *            noPermission?:boolean}}
 */
export async function applyTempHpToActor(actor, amount, { stack = false } = {}) {
  const gain = Math.max(0, Math.floor(amount));
  const hp = actor.system?.resources?.hp;
  if (!hp || gain <= 0) return { applied: false, gain };
  if (!canAffectActor(actor)) return { applied: false, gain, noPermission: true, noGM: true };
  const cur = hp.temp || 0;
  const newTemp = stack ? cur + gain : Math.max(cur, gain);
  if (newTemp !== cur) {
    const r = await updateActorAsGM(actor, { "system.resources.hp.temp": newTemp });
    if (!r.ok) return { applied: false, gain, noPermission: true };
  }
  // kept = a sobrevida atual era maior e foi mantida (nada mudou).
  return { applied: true, gain, kept: newTemp === cur, newTemp };
}

/**
 * Adiciona condições (ids) à ficha de um ator, sem duplicar. Só funciona se
 * o usuário tiver permissão sobre o alvo.
 * @returns {string[]} rótulos das condições efetivamente adicionadas
 */
export async function applyConditionsToActor(actor, ids = []) {
  if (!ids.length || !canAffectActor(actor)) return [];
  const current = actor.system?.conditions || [];
  const toAdd = ids.filter((id) => !current.includes(id));
  if (!toAdd.length) return [];
  const r = await updateActorAsGM(actor, { "system.conditions": [...current, ...toAdd] });
  if (!r.ok) return [];
  const defs = CONFIG.LIGEIA?.conditions || {};
  return toAdd.map((id) => defs[id]?.label || id);
}

/**
 * Aplica o dano e as condições de uma ação a UM ator-alvo, devolvendo o
 * HTML de detalhamento. Usado tanto para alvos mirados quanto para o próprio
 * personagem (self/area/aura com includeSelf). `acertou` indica se a defesa
 * falhou (ou se não houve defesa, em self/auto).
 */
// Exportada para a bancada poder EXECUTAR o caminho de um acerto, em vez de
// só ler o código dele: foi lendo o código que um efeito com "encantar" e
// "aplicar pelas ações" marcados juntos passou como certo sem nunca abrir a
// caixa de escolher o item.
export async function resolveHitOnActor(action, tActor, { damageRoll, extraDamageRolls = [], healRoll = null, atkTotal, defTotal, dcTotal = null, acertou, cfg, attackerMods, caster, item = null, outcome = null, isCrit = false, sustainOut = null, removeOut = null, fxEscolhidos = null, formaEscolhida = null, areaId = null, areaPonto = null }) {
  // Os efeitos que esta ação acabou de aplicar neste alvo, pelo fxId.
  const fxIdsNovos = [];
  // O que o alvo recebeu de itens — montado dentro do laço dos efeitos,
  // porque é lá que cada efeito traz os seus.
  let grText = "";
  let dmgText = "";

  const hasExtra = Array.isArray(extraDamageRolls) && extraDamageRolls.length > 0;
  if (acertou && (damageRoll || hasExtra)) {
    // Multiplicadores de condição (valem para todas as parcelas de dano):
    //  - Enfraquecido (atacante): causa metade do dano
    //  - Intangível (alvo): recebe metade do dano
    const targetMods = conditionModifiers(tActor);
    const dealtMult = (attackerMods?.damageDealtMult ?? 1);
    const takenMult = targetMods.damageTakenMult;
    const multBits = [];
    if (dealtMult !== 1) multBits.push("½ Enfraquecido");
    if (takenMult !== 1) multBits.push("½ Intangível");
    const multNote = multBits.length ? ` <span class="lig-cond-note">(${multBits.join(", ")})</span>` : "";

    // Aplica UMA parcela de dano (tipo/recurso/fórmula) e devolve a linha HTML.
    // CRÍTICO: soma o nível de quem atacou ao dano, no tipo de dano base.
    // Só na parcela PRINCIPAL (é ela que carrega o tipo base) e só quando o
    // ataque de fato acertou criticamente.
    const critLevel = (isCrit && (cfg.critAddsLevelToDamage !== false))
      ? Math.max(0, Number(caster?.system?.details?.level) || 0)
      : 0;

    const applyParcel = async (total, type, resource, scaling, isMain, origem = "") => {
      const isHp = resource === "hp";
      // IMUNIDADE ao tipo de dano: a parcela inteira não acontece.
      if (isHp && type && immuneToDamage(tActor, type)) {
        const tl = dmgTypeLabel(type) || type;
        return `<div class="lig-atk-dmg muted">Imune a ${tl} — sem dano.</div>`;
      }
      const rd = isHp ? damageReductionFor(tActor, type || "") : 0;
      // Vulnerabilidade do ALVO ao tipo de dano: entra depois da RD (a armadura
      // reduz, a fraqueza amplifica o que passou).
      const vuln = isHp ? damageVulnerabilityFor(tActor, type || "") : { flat: 0, pct: 0, mult: 1 };
      // ARMA: bônus (ou penalidade) de dano da categoria de tamanho de quem
      // ataca. Só vale para ações marcadas como arma.
      const sizeDmg = (isMain && action.isWeapon) ? (caster?.system?.size?.weaponBonus || 0) : 0;
      // ENCANTAMENTO do item: soma de dano, só na parcela principal (as
      // parcelas extras têm fórmula própria).
      const enchDmg = (isMain && isHp) ? (enchantmentMods(item, caster).damage || 0) : 0;
      // TIPAGEM da arma: "+1 de dano com armas de Haste". Como o
      // encantamento, só na parcela principal e só em dano de PV.
      const tagDmg = (isMain && isHp) ? (weaponTagMods(caster, item).damage || 0) : 0;
      // TIPO DE CRIATURA do alvo: "+2 de dano contra mortos-vivos". Como as
      // duas de cima, só na parcela principal e só em dano de PV — e aqui o
      // tipo é o DESTA criatura, não o do conjunto.
      const tipoDmg = (isMain && isHp) ? (creatureTypeMods(caster, [tActor]).damage || 0) : 0;
      // CRÍTICO: o nível entra como dano base, não como parcela à parte.
      const critDmg = isMain ? critLevel : 0;
      let amount = (total + (scaling || 0) + sizeDmg + enchDmg + tagDmg + tipoDmg + critDmg) * dealtMult;
      amount = amount - rd;
      amount = (amount + vuln.flat) * vuln.mult;
      amount = amount * takenMult;
      const dealt = Math.max(0, Math.floor(amount));
      // Relata para quem chamou: as ações em cadeia com condição "causou
      // dano" precisam saber se algo passou da RD, não só se acertou.
      if (outcome && dealt > 0) outcome.dealtDamage = true;
      // DRENO: separa o que passou entre a parte BASE e a ESCALONADA.
      // A RD e os multiplicadores reduzem o conjunto, então cada parte
      // entra na conta pela fatia que lhe cabe do que realmente passou —
      // se metade do dano foi aparada, metade de cada parte drena.
      if (outcome && dealt > 0) {
        const parteBase = total + sizeDmg + enchDmg + tagDmg + tipoDmg;
        const parteEscalada = scaling || 0;
        const antes = parteBase + parteEscalada;
        const fatia = antes > 0 ? dealt / antes : 0;
        outcome.drainBase += parteBase * fatia;
        outcome.drainScaling += parteEscalada * fatia;
      }
      const typeLabel = dmgTypeLabel(type);
      const scaleNote = scaling ? ` <span class="lig-scale">(+${scaling} escalonado)</span>` : "";
      const typeNote = isHp && typeLabel ? " " + typeLabel : "";
      const sizeNote = sizeDmg ? ` <span class="lig-scale">(${sizeDmg > 0 ? "+" : ""}${sizeDmg} por tamanho)</span>` : "";
      const enchNote = enchDmg ? ` <span class="lig-scale">(${enchDmg > 0 ? "+" : ""}${enchDmg} por encantamento)</span>` : "";
      const critNote = critDmg ? ` <span class="lig-crit-dmg">(+${critDmg} crítico, nível)</span>` : "";
      const rdNote = rd ? ` <span class="lig-rd">(RD ${rd})</span>` : "";
      const vulnBits = [];
      if (vuln.flat) vulnBits.push(`+${vuln.flat}`);
      if (vuln.pct) vulnBits.push(`+${vuln.pct}%`);
      const vulnNote = vulnBits.length ? ` <span class="lig-vuln">(vulnerável ${vulnBits.join(" e ")})</span>` : "";
      const resWord = { hp: "Dano", mp: "Mana drenada", heroic: "Heroico drenado" }[resource];
      const applied = await applyDamageToActor(tActor, dealt, resource);
      let applyNote = "";
      if (applied.applied) {
        const resLabel = { hp: "PV", mp: "PM", heroic: "PH" }[resource];
        const parts = [];
        if (applied.fromTemp) parts.push(`${applied.fromTemp} do PV temp.`);
        // Quanto SOBROU no alvo é informação privada (ver chat-privacy.mjs);
        // o dano causado, logo abaixo, continua visível para todos.
        const estado = `${resLabel}: ${applied.newValue}/${applied.newMax}${parts.length ? " — " + parts.join(", ") : ""}`;
        const marca = applied.wound
          ? ` <span class="lig-wound lig-wound-${applied.wound.key}">${icone("triangle-exclamation")} ${applied.wound.label}</span>`
          : (applied.downed ? ` <span class="lig-downed">${icone("triangle-exclamation")} Caído!</span>` : "");
        applyNote = `<div class="lig-dmg-applied">${privateResource(tActor, estado, resource)}${marca}</div>`;
      } else if (applied.noPermission) {
        applyNote = `<div class="lig-dmg-applied muted">${relayFailNote(applied)}</div>`;
      }
      // Parcela de encantamento diz qual; a da própria ação, só "extra".
      const tag = isMain ? "" : (origem
        ? ` <span class="lig-extra-tag">${icone("wand-magic-sparkles")} ${foundry.utils.escapeHTML?.(String(origem)) ?? origem}</span>`
        : ' <span class="lig-extra-tag">extra</span>');
      return `<div class="lig-atk-dmg">${resWord}: <strong>${dealt}</strong>${typeNote}${tag}${scaleNote}${critNote}${sizeNote}${enchNote}${rdNote}${vulnNote}${isMain ? multNote : ""}</div>${applyNote}`;
    };

    // Valor do escalonamento (bônus por superar a defesa) — calculado uma vez;
    // cada parcela decide se o recebe pelo próprio toggle.
    let scalingAmount = 0;
    if (Number.isFinite(defTotal)) {
      scalingAmount = Math.floor((atkTotal - defTotal) / 2);
      if (scalingAmount < 0) scalingAmount = 0;
    }

    const lines = [];

    // Dano principal (recebe escalonamento se o toggle da ação estiver ligado).
    if (damageRoll) {
      const sc = action.scalingDamage ? scalingAmount : 0;
      lines.push(await applyParcel(damageRoll.total, action.damageType || "", action.damageResource || "hp", sc, true));
    }

    // Parcelas de dano extra (cada uma com seu próprio toggle de escalonamento).
    for (const ex of extraDamageRolls) {
      const sc = ex.scaling ? scalingAmount : 0;
      lines.push(await applyParcel(ex.roll.total, ex.type || "", ex.resource || "hp", sc, false, ex.origem || ""));
    }

    dmgText = lines.join("");
  }

  // ---- CURA (recuperação de vida/recurso) ----
  // Aplicada quando a ação "acerta" (ou automaticamente em self/sem teste).
  // Cura não sofre RD nem os multiplicadores de condição de dano.
  let healText = "";
  if (acertou && healRoll) {
    // Escalonamento da cura: +1 por 2 pontos pelos quais a rolagem superou o
    // teste mais exigente que se aplicou (defesa do alvo e/ou CD efetiva).
    let healScale = 0;
    if (action.scalingHeal) {
      let threshold = null;
      if (Number.isFinite(defTotal)) threshold = defTotal;
      if (dcTotal != null) threshold = threshold == null ? dcTotal : Math.max(threshold, dcTotal);
      if (threshold != null) {
        healScale = Math.floor((atkTotal - threshold) / 2);
        if (healScale < 0) healScale = 0;
      }
    }
    const hResource = action.healResource || "hp";
    const amount = Math.max(0, Math.floor(healRoll.total + healScale));
    const scaleNote = healScale ? ` <span class="lig-scale">(+${healScale} escalonado)</span>` : "";
    let applyNote = "";
    if (hResource === "hpTemp") {
      // SOBREVIDA: PV temporário. Padrão: mantém o maior valor entre a
      // sobrevida atual e a concedida; com tempStack, soma.
      const applied = await applyTempHpToActor(tActor, amount, { stack: !!action.tempStack });
      if (applied.applied) {
        const keptNote = applied.kept ? ` <span class="lig-cond-note">(manteve a atual, maior)</span>` : "";
        applyNote = `<div class="lig-heal-applied">${privateResource(tActor, `Sobrevida atual: ${applied.newTemp}${keptNote}`, "hp")}</div>`;
      } else if (applied.noPermission) {
        applyNote = `<div class="lig-dmg-applied muted">${relayFailNote(applied)}</div>`;
      }
      healText = `<div class="lig-atk-heal">Sobrevida: <strong>${amount}</strong>${scaleNote}</div>${applyNote}`;
    } else {
      const resWord = { hp: "Cura", mp: "Mana recuperada", heroic: "Heroico recuperado" }[hResource];
      const resShort = { hp: "PV", mp: "PM", heroic: "PH" }[hResource];
      const applied = await applyHealingToActor(tActor, amount, hResource);
      if (outcome && (applied.gained ?? 0) > 0) outcome.healed = true;
      if (applied.applied) {
        const overNote = applied.gained < applied.heal ? ` <span class="lig-cond-note">(+${applied.heal - applied.gained} acima do máximo)</span>` : "";
        const woundNote = applied.woundTo
          ? ` <span class="lig-wound lig-wound-${applied.woundTo}">→ ${applied.woundLabel}</span>`
          : "";
        const estadoCura = `${resShort}: ${applied.newValue}/${applied.newMax}${overNote}`;
        applyNote = `<div class="lig-heal-applied">${privateResource(tActor, estadoCura, hResource)}${woundNote}</div>`;
      } else if (applied.dead) {
        applyNote = `<div class="lig-dmg-applied muted">O alvo está morto — a cura não tem efeito.</div>`;
      } else if (applied.noPermission) {
        applyNote = `<div class="lig-dmg-applied muted">${relayFailNote(applied)}</div>`;
      }
      healText = `<div class="lig-atk-heal">${resWord}: <strong>${amount}</strong>${scaleNote}</div>${applyNote}`;
    }
  }

  // REMOVE efeitos ativos do alvo (dissipar / purificar), quando acerta.
  // Roda ANTES de aplicar os novos: uma ação que tira o veneno e põe uma
  // bênção no lugar faz as duas coisas na ordem esperada.
  let remText = "";
  const remList = (action.removesEffects || []).filter((r) => r && r.enabled !== false);
  if (acertou && remList.length) {
    if (canAffectActor(tActor)) {
      let lista = foundry.utils.deepClone(tActor.system?.appliedEffects || []);
      let condicoes = foundry.utils.deepClone(tActor.system?.conditions || []);
      const tirados = [];
      const semNada = [];
      let mexeuCondicoes = false;
      for (const regra of remList) {
        const limite = resolveEffectValue(regra.count, caster);
        // REGRA QUE PERGUNTA: aqui ela só LEVANTA os candidatos deste alvo.
        // A escolha vem depois, numa caixa só para todos os alvos — senão
        // uma dissipação em área abriria uma caixa por criatura.
        if (regra.ask && Array.isArray(removeOut)) {
          const achados = matchEffectsToRemove(lista, regra, { casterName: caster?.name || "" });
          for (const i of achados) {
            const ae = lista[i];
            if (!ae) continue;
            // Efeito antigo, sem identidade própria: vale pela POSIÇÃO. Sem
            // isto ele casava com a regra e sumia da caixa de escolha — o
            // caminho sem perguntar o removia, o que pergunta, não.
            const fxId = ae.fxId || "";
            removeOut.push({
              id: `${tActor.uuid}|${fxId || `#${i}`}`,
              alvoUuid: tActor.uuid,
              alvo: tActor.name,
              fxId,
              indice: i,
              label: ae.label || "Efeito",
              classe: fxClassLabel(ae),
              fonte: ae.source || "",
              limite,
            });
          }
          if (!achados.length) semNada.push(porQueNadaCasou(regra, lista, tActor.name));
          continue;
        }
        const indices = matchEffectsToRemove(lista, regra, {
          casterName: caster?.name || "", limite,
        });
        if (!indices.length) {
          semNada.push(porQueNadaCasou(regra, lista, tActor.name));
          continue;
        }
        const r = removeEffectsAt(lista, indices, condicoes);
        lista = r.restantes;
        condicoes = r.condicoes;
        if (r.mudouCondicoes) mexeuCondicoes = true;
        for (const ae of r.removidos) {
          tirados.push(ae?.label || "Efeito");
          // Um efeito que encantava um item leva o encantamento junto.
          if (ae?.enchantItemId && ae?.fxId) {
            const encantado = tActor.items?.get?.(ae.enchantItemId);
            if (encantado) { try { await removeEnchantment(encantado, ae.fxId); } catch (e) { /* segue */ } }
          }
        }
      }
      if (tirados.length) {
        const upd = { "system.appliedEffects": lista };
        if (mexeuCondicoes) upd["system.conditions"] = condicoes;
        await updateActorAsGM(tActor, upd);
        remText = `<div class="lig-atk-fx lig-atk-dispel">Efeitos removidos: <strong>${tirados.join(", ")}</strong></div>`;
      } else if (semNada.length) {
        // Uma dissipação que não acha nada precisa dizer POR QUÊ: calada,
        // ela é indistinguível de uma quebrada.
        const motivos = [...new Set(semNada)];
        remText = `<div class="lig-atk-fx muted">Nada a remover — ${motivos.join("; ")}.</div>`;
      }
    } else {
      remText = `<div class="lig-atk-fx muted">Efeitos a remover — nenhum Mestre conectado para alterar o alvo.</div>`;
    }
  }

  // Aplica EFEITOS (buffs/debuffs/condições) ao alvo quando acerta.
  // Com a escolha feita na ativação, só os marcados entram.
  let fxText = "";
  // Os da ação MAIS os que os encantamentos do item acrescentaram.
  const fxTodos = efeitosAplicadosPelaAcao(action, item);
  let fxList = Array.isArray(fxEscolhidos)
    ? fxTodos.filter((_, i) => fxEscolhidos.includes(i))
    : fxTodos;
  // Os marcados para ir PELO ENCANTAMENTO não são aplicados a quem esta
  // ação acertou: eles viajam dentro do encantamento e serão aplicados
  // pelas ações do item encantado, mais tarde.
  // Quem tem as DUAS caixas (encanta e viaja) fica: é ele que abre a caixa
  // de escolher o item. Era o que faltava — filtrado aqui, ele nunca
  // chegava ao trecho que encanta, e a modal não abria.
  fxList = fxList.filter((x) => !x?.fxViaEnchant || x?.fxEnchant);
  // LEGADO: a concessão já morou na AÇÃO inteira, antes de morar dentro de
  // cada efeito. O que estiver configurado lá entra no primeiro efeito que
  // a ação aplica, para nada se perder.
  if (action.grants?.length && fxList.length) {
    fxList = fxList.map((ae, i) => (i === 0
      ? { ...ae, grants: [...(ae.grants || []), ...action.grants] }
      : ae));
  }
  if (acertou && fxList.length) {
    if (canAffectActor(tActor)) {
      const cur = foundry.utils.deepClone(tActor.system?.appliedEffects || []);
      // Os efeitos que ESTA ação acabou de pôr neste alvo. É a eles que os
      // itens concedidos se penduram — e não a um que já estava lá.
      fxIdsNovos.length = 0;
      const encantados = [];
      const conds = foundry.utils.deepClone(tActor.system?.conditions || []);
      const condsBefore = conds.length;
      const names = [];
      const imunes = [];
      // Efeitos que o conjurador terá de SUSTENTAR, anotados aqui e virados
      // em vínculos na ficha dele depois de o alvo ser atualizado.
      const sustentados = [];
      // OS EFEITOS QUE VIAJAM DENTRO DO ENCANTAMENTO desta ação. Vão SEM
      // as marcas de encantar: quando a ação do item encantado os aplicar
      // num alvo, eles são efeitos comuns — se levassem "encantar" junto,
      // cada golpe da espada abriria a caixa de encantar um item de quem
      // ela acertou, e o encantamento se reproduziria a cada acerto.
      const viaEncantoDaAcao = fxTodos
        .filter((x) => x?.fxViaEnchant)
        .map((x) => {
          const copia = foundry.utils.deepClone(x);
          delete copia.fxEnchant;
          delete copia.fxViaEnchant;
          delete copia.fxEnchantCount;
          delete copia.enchantLabel;
          // Duração e usos do encantamento são de quem encanta, não do que
          // viaja dentro dele.
          delete copia.fxEnchantDurMode;
          delete copia.fxEnchantDurRounds;
          delete copia.fxEnchantUses;
          delete copia.fxEnchantSpendOn;
          return copia;
        });

      /**
       * Encanta item(ns) DO ALVO com este efeito: pergunta quais (até o
       * limite do efeito), pergunta em quais ações de cada um os efeitos
       * que viajam valem, e grava.
       *
       * @param {object} ae O efeito que encanta.
       * @param {Array} modificadores O que mexe na rolagem e no dano das
       *   ações do item. Vazio quando o efeito só viaja.
       */
      const encantarItensDoAlvo = async (ae, modificadores) => {
        // A escolha é de QUEM ESTÁ CONJURANDO (este código roda no cliente
        // dele), mas a lista é dos itens do ALVO.
        const origem = item?.name || action?.label || "Encantamento";
        const quantosItens = Math.max(1, resolveEffectValue(ae.fxEnchantCount, caster) || 1);
        const escolhidos = await pedirItemParaEncantar(
          tActor,
          quantosItens > 1
            ? `${origem} — encantar até ${quantosItens} itens de ${tActor.name}`
            : `${origem} — encantar um item de ${tActor.name}`,
          { quantos: quantosItens },
        );
        if (!escolhidos?.length) {
          encantados.push(`${ae.label || "Encantamento"} → nenhum item escolhido`);
          return;
        }
        // Cada item escolhido recebe o seu encantamento — e, quando há
        // efeitos para as ações, a pergunta de EM QUAIS ações é feita por
        // item: as ações de uma adaga não são as de um cajado.
        // O dano extra que o encantamento leva (só as parcelas com fórmula).
        const danoDoEncanto = (ae.fxEnchantDamage || []).filter((x) => String(x?.formula || "").trim());
        for (const alvoItem of escolhidos) {
          let quaisAcoes = [];
          if (viaEncantoDaAcao.length || danoDoEncanto.length) {
            quaisAcoes = await pedirAcoesDoItem(
              alvoItem, `${origem} — em quais ações de ${alvoItem.name}?`,
            );
            if (quaisAcoes === null) continue; // desistiu deste item
          }
          // DURAÇÃO: a do encantamento, quando ele tem uma própria; senão a
          // do efeito (rodadas, turnos, cena, hora, dia, semana, mês, ano ou
          // para sempre). Própria é o que separa "a espada fica encantada
          // por uma hora" de "quem ela acerta fica Abalado por 2 rodadas".
          const durPropria = String(ae.fxEnchantDurMode || "");
          const qtdEnc = resolveEffectValue(durPropria ? ae.fxEnchantDurRounds : ae.durationRounds, caster);
          const ok = await applyEnchantment(alvoItem, {
            label: ae.label || "Encantamento",
            effects: modificadores,
            appliesEffects: viaEncantoDaAcao,
            // DANO DE OUTRO TIPO: as ações do item passam a causar também
            // estas parcelas (ex.: +1d6 de fogo), cada uma com o seu tipo.
            extraDamage: danoDoEncanto,
            actions: quaisAcoes,
            rounds: String(qtdEnc),
            durMode: durPropria || ae.durationMode,
            // USOS: cada uso de uma ação que ele afeta gasta um (vazio = sem
            // limite), a cada uso ou só ao acertar.
            uses: resolveEffectValue(ae.fxEnchantUses, caster),
            spendOn: ae.fxEnchantSpendOn,
            source: caster?.name || "",
          });
          if (ok) encantados.push(`${ae.label || "Encantamento"} → ${alvoItem.name}`);
        }
      };

      for (const ae of fxList) {
        // LUZ NA ÁREA: esta não é do alvo. Já foi acesa no chão, onde a área
        // caiu, e fica lá pelo tempo dela — passar por aqui faria o alvo sair
        // andando com a tocha.
        if (ae.fxType === "light" && ae.fxLightArea) continue;
        // O EFEITO QUE ENCANTA E VIAJA (as duas caixas no mesmo efeito):
        // ele não é aplicado a este alvo — escolhe o item, vai dentro do
        // encantamento e passa a ser aplicado pelas ações do item. Vem
        // ANTES de imunidade, recuperação, empurrão e condição, porque tudo
        // isso é do alvo, e este efeito não chega nele.
        if (ae.fxEnchant && ae.fxViaEnchant) {
          await encantarItensDoAlvo(ae, []);
          continue;
        }
        // IMUNIDADES: o alvo pode recusar este efeito por condição, pelo
        // nome dele (circunstância) ou pelo item de onde ele veio.
        const porCondicao = ae.fxType === "condition" && ae.fxTarget
          && immuneToCondition(tActor, ae.fxTarget);
        const motivo = porCondicao
          ? `imune a ${CONFIG.LIGEIA?.conditions?.[ae.fxTarget]?.label || ae.fxTarget}`
          : immunityReasonFor(tActor, { label: ae.label || "", itemName: item?.name || "" });
        if (motivo) {
          imunes.push(`${ae.label || "Efeito"} (${motivo})`);
          continue;
        }
        // "restore": recuperação INSTANTÂNEA de recurso ao aplicar — sobe o
        // recurso na hora (como a cura faz) e NÃO gera efeito duradouro.
        if (ae.fxType === "restore") {
          // RECUPERAR AÇÃO: devolve o que já saiu neste turno, para ser
          // usado de novo. É diferente de GANHAR ação (o tipo "action", que
          // sobe o teto da rodada): aqui o teto fica igual e o gasto é que
          // desce.
          const acoes = { standard: "ação padrão", movement: "ação de movimento",
                          simple: "ação simples", reaction: "reação" };
          if (acoes[ae.fxTarget]) {
            const quantas = Math.max(1, Math.round(resolveEffectValue(ae.fxValue, caster) || 1));
            const { refundActions } = await import("./actions.mjs");
            await refundActions(tActor, Array.from({ length: quantas }, () => ae.fxTarget));
            names.push(`${ae.label || "Recuperação"} (+${quantas} ${acoes[ae.fxTarget]}${quantas > 1 ? "s" : ""})`);
            continue;
          }
          const rRes = ["hp", "mp", "heroic"].includes(ae.fxTarget) ? ae.fxTarget : "mp";
          const rApplied = await applyHealingToActor(tActor, resolveEffectValue(ae.fxValue, caster), rRes);
          const rShort = { hp: "PV", mp: "PM", heroic: "PH" }[rRes];
          names.push(`${ae.label || "Recuperação"} (+${rApplied.gained ?? 0} ${rShort})`);
          continue;
        }
        // "pushOut": o alvo é posto para FORA da área, e nada mais. Não
        // vira efeito na ficha dele — é um deslocamento, que acontece e
        // acabou. Numa área com gatilho "ao entrar", é isto que a torna
        // intransponível: cada entrada empurra de novo, então não há como
        // ficar lá dentro. Parede no caminho segura o empurrão (ver
        // empurrarParaForaDaArea): ninguém é empurrado através de pedra.
        if (ae.fxType === "pushOut") {
          const area = areaId ? areaPorId(globalThis.canvas?.scene, areaId) : null;
          const tk = tActor.getActiveTokens?.(true)?.[0] || tActor.getActiveTokens?.()?.[0];
          const nome = ae.label || "Empurrão";
          if (!area) {
            names.push(`${nome} (sem área de onde empurrar)`);
          } else if (!tk?.document) {
            names.push(`${nome} (sem token na cena)`);
          } else {
            const { empurrarParaForaDaArea } = await import("./movement.mjs");
            // O ponto em que o gatilho viu este token, quando foi ele que
            // disparou a área: é dali que o empurrão sai.
            const de = (areaPonto && areaPonto.uuid === tActor.uuid) ? areaPonto : null;
            const r = await empurrarParaForaDaArea(tk.document, area, resolveEffectValue(ae.fxValue, caster), { de });
            if (r.ok) {
              const extras = [`${r.metros}m`];
              if (r.parede) extras.push("parado na parede");
              names.push(`${nome} (para fora da área: ${extras.join(", ")})`);
            } else {
              names.push(`${nome} (${r.motivo})`);
            }
          }
          continue;
        }
        const isCondition = ae.fxType === "condition";
        // "Aplicar item" não modifica nada: o efeito existe para TRAZER os
        // itens e para ser o que se apaga quando o empréstimo acaba. O
        // marcador é o que faz a ficha dizer "Aplicar item" em vez de
        // mostrar o primeiro tipo da lista como se fosse um bônus.
        const isGrantFx = ae.fxType === "granted";
        const condId = isCondition ? (ae.fxTarget || "") : "";
        // Tipos que viram modificador no array effects
        let effects = [];
        // Valor do efeito: número ou fórmula resolvida com as @variáveis do
        // CONJURADOR no momento de aplicar (fica gravado já como número).
        const fxVal = resolveEffectValue(ae.fxValue, caster);
        if (isGrantFx) {
          effects = [{ type: "granted", target: "all", value: 0, enabled: true }];
        } else if (ae.fxType === "regen") {
          // REGENERAÇÃO: não tem valor — é sempre 1 ponto por rodada, e não
          // acumula com outras. Só o recurso viaja (e a condicional, se houver).
          const eff = {
            type: "regen", value: 1, enabled: true,
            target: ["hp", "mp", "heroic"].includes(ae.fxTarget) ? ae.fxTarget : "hp",
          };
          if (ae.conditional?.enabled) eff.conditional = foundry.utils.deepClone(ae.conditional);
          effects = [eff];
        } else if (!isCondition && (fxVal !== 0 || ae.fxAll)) {
          const eff = { type: ae.fxType || "bonus", target: ae.fxTarget || "all", value: fxVal, enabled: true };
          // ADJACÊNCIA: o "a cada quantos" viaja junto, senão o efeito
          // aplicado contaria uma vez por criatura em vez de por grupo.
          if (ADJACENCY_TYPES.has(ae.fxType)) {
            eff.per = String(Math.max(1, Math.round(resolveEffectValue(ae.fxPer ?? "1", caster) || 1)));
          }
          // LUZ PESSOAL: raio médio, cor, intensidade e animação viajam com o
          // efeito; sem eles o alvo acenderia com os padrões, não com o que a
          // ação configurou. O valor já resolvido é o raio total.
          if (ae.fxType === "light") {
            eff.lightDim = String(ae.fxLightDim ?? "");
            eff.lightColor = String(ae.fxLightColor ?? "");
            eff.lightAlpha = String(ae.fxLightAlpha ?? "0.5");
            eff.lightSpeed = String(ae.fxLightSpeed ?? "5");
            eff.lightIntensity = String(ae.fxLightIntensity ?? "5");
            eff.lightDark = !!ae.fxLightDark;
            eff.lightPriority = String(ae.fxLightPriority ?? "0");
          }
          // CONDICIONAL: viaja junto, e passa a ser conferido na ficha do
          // alvo a cada vez que os modificadores são recalculados.
          if (ae.conditional?.enabled) eff.conditional = foundry.utils.deepClone(ae.conditional);
          // Para dano/RD/vulnerabilidade, o "alvo" é o tipo de dano.
          if (ae.fxType === "damage" || ae.fxType === "rd" || ae.fxType === "vuln") {
            eff.damageType = ae.fxTarget || "";
          }
          // Vulnerabilidade: a flag "Todos" vira o modo percentual.
          if (ae.fxType === "vuln") eff.vulnPercent = !!ae.fxAll;
          // RD: a caixa "Acumulativa" da ação viaja para o efeito do alvo.
          if (ae.fxType === "rd") eff.rdStack = !!ae.fxRdStack;
          // Para reroll, propaga a flag "todos".
          if (ae.fxType === "reroll1" || ae.fxType === "reroll6") eff.rerollAll = !!ae.fxAll;
          effects = [eff];
        }
        // VAI PARA O ITEM? Só quando há o que gravar nele: modificadores de
        // rolagem, ou efeitos que viajam. Um "encantar" sem nada disso cai
        // na aplicação normal — e aí a condição dele TEM de marcar o alvo.
        const vaiParaOItem = !!ae.fxEnchant && (effects.length > 0 || viaEncantoDaAcao.length > 0
          || (ae.fxEnchantDamage || []).some((x) => String(x?.formula || "").trim()));

        // Ativa a condição no alvo (marcador), se for o caso — menos quando
        // o efeito vai para o item: aí ele não chega no alvo.
        if (isCondition && condId && !vaiParaOItem && !conds.includes(condId)) conds.push(condId);

        // ENCANTAR: em vez de ir para a ficha do alvo, o efeito é gravado num
        // ITEM dele, escolhido agora, e passa a valer nas ações daquele item.
        if (vaiParaOItem) {
          await encantarItensDoAlvo(ae, effects);
          continue; // não vai para os efeitos do personagem
        }

        // A duração traduzida: rodadas contam no combate, hora/dia/semana/
        // mês/ano contam no relógio do mundo, cena e permanente não contam.
        const dur = durationFrom(ae.durationMode, resolveEffectValue(ae.durationRounds, caster));
        const condLabel = CONFIG.LIGEIA?.conditions?.[condId]?.label || condId;
        const fxIdNovo = foundry.utils.randomID();
        fxIdsNovos.push(fxIdNovo);

        // ITENS QUE ESTE EFEITO TRAZ: criados ANTES de o efeito ser
        // gravado, para que os ids entrem na MESMA escrita. Era o que
        // faltava: criar o efeito primeiro e tentar achá-lo depois para
        // pendurar os itens deixava a ficha e a memória fora de passo, e o
        // vínculo se perdia — com a habilidade ficando órfã na ficha.
        let concedidos = { itemIds: [], labels: [] };
        const grantsDoEfeito = cardapioDeConcessao({ grants: ae.grants })
          // Os permanentes não se penduram: entram e ficam.
          .filter((g) => !g.permanent);
        const grantsPermanentes = cardapioDeConcessao({ grants: ae.grants })
          .filter((g) => g.permanent);
        if (grantsDoEfeito.length || grantsPermanentes.length) {
          const { criados, avisos } = await concederItens(
            tActor, [...grantsDoEfeito, ...grantsPermanentes],
            { source: caster?.name || item?.name || "" },
          );
          const presos = criados.filter((c) => !c.permanent);
          concedidos = {
            itemIds: presos.map((c) => c.id),
            labels: presos.map((c) => c.name),
          };
          const fica = criados.filter((c) => c.permanent).map((c) => c.name);
          const partes = [];
          if (presos.length) partes.push(`<strong>${concedidos.labels.join(", ")}</strong> enquanto durar`);
          if (fica.length) partes.push(`<strong>${fica.join(", ")}</strong> para ficar`);
          if (partes.length) grText += `<div class="lig-atk-fx">Recebeu ${partes.join(" · ")}</div>`;
          if (avisos.length) grText += `<div class="lig-atk-fx muted">Não concedeu: ${avisos.join("; ")}.</div>`;
        }

        cur.push({
          // O que este efeito emprestou. Vai junto, na mesma gravação.
          granted: concedidos,
          label: ae.label || (isCondition ? condLabel : "Efeito"),
          icon: isCondition ? (CONFIG.LIGEIA?.conditions?.[condId]?.icon || "icons/svg/aura.svg") : "icons/svg/aura.svg",
          // A CONDIÇÃO vai também como primeiro modificador, que é como a
          // ficha a mostra e a edita. Só em conditionId, o alvo via um
          // "Bônus em Rolagem" vazio no lugar do Abalado que a ação mandou.
          effects: isCondition && condId ? [modificadorDeCondicao(condId), ...effects] : effects,
          // DEGRAUS: viajam da ação para a ficha do alvo. Quem os aplica é a
          // rolagem de início de turno, a cada falha (ver turn-effects.mjs)
          // — menos os do degrau 0, que entram agora, logo abaixo.
          escalation: foundry.utils.deepClone(ae.escalation || []),
          failures: 0,
          conditionId: condId,
          // CLASSIFICAÇÃO: viaja da ação para a ficha do alvo, e é o que uma
          // dissipação vai ler para saber se pode anular este efeito.
          polarity: ae.fxPolarity || "none",
          nature: ae.fxNature || "none",
          disabled: false,
          duration: {
            rounds: String(dur.rounds), remaining: dur.rounds,
            mode: dur.mode, until: dur.until,
          },
          endRoll: {
            enabled: !!ae.resist,
            attr: ae.resistAttr || "vigor",
            // CD inicial: refazível > conjuração > fixa.
            dc: ae.resistVsCast ? atkTotal : resolveEffectValue(ae.resistDc, caster),
            vsCast: !!ae.resistVsCast,
            // Modo "refazer a cada rodada": guarda o atacante e o atributo do
            // ataque para re-rolar a CD por rodada (rolagem resistida fresca).
            reroll: !!ae.resistReroll,
            // Guardado SEMPRE, não só no modo "refazer": é por ele que a
            // rolagem para se livrar do efeito sabe de que CRIATURA ele
            // veio, e aplica o bônus contra aquele tipo.
            attackerUuid: caster?.uuid || "",
            attackerAttr: ae.resistReroll ? (action.rollAttr || "forca") : "",
            attackerMelee: !!action.isMelee,
          },
          tickDamage: { amount: resolveEffectValue(ae.tickAmount, caster), type: ae.tickType || "", resource: ae.tickResource || "hp" },
          // Regeneração por rodada (contraparte do dano contínuo)
          tickHeal: { amount: resolveEffectValue(ae.tickHealAmount, caster), resource: ae.tickHealResource || "hp" },
          // Sobrevida VINCULADA (barreira): o efeito e a sobrevida vivem e
          // morrem juntos (ciclo de vida em helpers/barrier.mjs).
          tempHp: resolveEffectValue(ae.grantTempHp, caster),
          fxId: fxIdNovo,
          // Carimbo de chegada: é ele que diz quem é o mais recente na
          // pilha de visão e luz (ver helpers/vision.mjs).
          appliedAt: Date.now(),
          // Efeito visual persistente enquanto durar (herdado da ação).
          fxFile: ae.fxFile || "",
          fxScale: ae.fxScale || "1",
          // A animação puxada acompanha o efeito até o alvo.
          fxAaConfig: ae.fxAaConfig ?? null,
          fxAaName: ae.fxAaName || "",
          fxAaPersist: ae.fxAaPersist !== false,
          source: caster?.name || "",
        });
        // DEGRAU 0 — "falha nenhuma": entra JUNTO com o efeito, agora, sem
        // o alvo precisar falhar em nada. Os demais degraus esperam a
        // rolagem de início de turno.
        const jaEntraram = entrarEscalonados(cur[cur.length - 1], 0);
        if (jaEntraram.length) {
          grText += `<div class="lig-atk-fx">Com <strong>${jaEntraram.join(", ")}</strong> de imediato</div>`;
        }
        // SUSTENTAÇÃO: o efeito mora na ficha do alvo, mas quem paga é quem
        // conjurou. Fica anotado para, depois de gravar no alvo, nascer o
        // vínculo na ficha do conjurador (ver helpers/sustain.mjs).
        if (ae.fxSustain && ae.fxSustain !== "none") {
          sustentados.push({
            fxId: cur[cur.length - 1].fxId,
            action: ae.fxSustain,
            label: ae.label || (isCondition ? condLabel : "Efeito"),
          });
        }
        names.push(ae.label || (isCondition ? condLabel : "Efeito"));
      }
      const update = { "system.appliedEffects": cur };
      if (conds.length !== condsBefore) update["system.conditions"] = conds;
      // Sobrevida vinculada das barreiras recém-aplicadas: concedida na MESMA
      // atualização, pela regra padrão (fica o maior valor; não acumula).
      let barrierNote = "";
      const maxBarrier = fxList.reduce((m, ae) => Math.max(m, ae.fxType === "restore" ? 0 : resolveEffectValue(ae.grantTempHp, caster)), 0);
      if (maxBarrier > 0) {
        const curTemp = tActor.system?.resources?.hp?.temp || 0;
        if (maxBarrier > curTemp) update["system.resources.hp.temp"] = maxBarrier;
        const estadoBarreira = `Sobrevida vinculada: ${Math.max(maxBarrier, curTemp)}${maxBarrier <= curTemp ? ' <span class="lig-cond-note">(manteve a atual, maior)</span>' : ""}`;
        barrierNote = `<div class="lig-heal-applied">${privateResource(tActor, estadoBarreira, "hp")}</div>`;
      }
      await updateActorAsGM(tActor, update);

      // SUSTENTAÇÃO: o efeito está na ficha do alvo, mas quem paga é quem
      // conjurou. Fica ANOTADO aqui e vira um vínculo só no fim da ação —
      // um conjuro que pega três inimigos é UMA sustentação, não três.
      if (sustentados.length && caster && Array.isArray(sustainOut)) {
        for (const s of sustentados) {
          sustainOut.push({
            action: s.action, label: s.label,
            targetUuid: tActor.uuid, targetName: tActor.name, fxId: s.fxId,
          });
        }
      }

      const encText = encantados.length
        ? `<div class="lig-atk-fx">Encantou: <strong>${encantados.join(", ")}</strong></div>`
        : "";
      const immText = imunes.length
        ? `<div class="lig-atk-fx muted">Sem efeito: ${imunes.join(", ")}</div>`
        : "";
      fxText = (names.length
        ? `<div class="lig-atk-fx">Efeitos aplicados: <strong>${names.join(", ")}</strong></div>`
        : "") + immText + encText + barrierNote;
    } else {
      fxText = `<div class="lig-atk-fx muted">Efeitos a aplicar: ${fxList.map((e) => e.label || "Efeito").join(", ")} — nenhum Mestre conectado para aplicar no alvo.</div>`;
    }
  }

  // A ação SEM efeito aplicado que mesmo assim concede itens: nasce um
  // efeito só para segurá-los, porque é preciso haver o que apagar para o
  // empréstimo acabar. Com efeitos, cada um já trouxe os seus (acima).
  if (acertou && !fxIdsNovos.length) {
    const soltos = cardapioDeConcessao(action);
    if (soltos.length) {
      const { criados, avisos } = await concederItens(tActor, soltos, {
        source: caster?.name || item?.name || "",
      });
      const presos = criados.filter((c) => !c.permanent);
      const fica = criados.filter((c) => c.permanent).map((c) => c.name);
      if (presos.length) {
        const lista = foundry.utils.deepClone(tActor.system?.appliedEffects || []);
        lista.push({
          fxId: foundry.utils.randomID(),
          appliedAt: Date.now(),
          label: `Aplicar item: ${presos.map((c) => c.name).join(", ")}`,
          source: caster?.name || item?.name || "",
          disabled: false,
          effects: [{ type: "granted", target: "all", value: 0, enabled: true }],
          duration: { rounds: "0", remaining: 0, mode: "scene", until: null },
          granted: { itemIds: presos.map((c) => c.id), labels: presos.map((c) => c.name) },
        });
        await updateActorAsGM(tActor, { "system.appliedEffects": lista });
      }
      const partes = [];
      if (presos.length) partes.push(`<strong>${presos.map((c) => c.name).join(", ")}</strong> enquanto durar`);
      if (fica.length) partes.push(`<strong>${fica.join(", ")}</strong> para ficar`);
      if (partes.length) grText += `<div class="lig-atk-fx">Recebeu ${partes.join(" · ")}</div>`;
      if (avisos.length) grText += `<div class="lig-atk-fx muted">Não concedeu: ${avisos.join("; ")}.</div>`;
    }
  }

  // TRANSFORMAÇÃO: o alvo atingido vira a criatura escolhida. A ficha e o
  // token trocam, e o caminho de volta fica guardado no efeito que nasce na
  // forma nova — apagá-lo desfaz tudo.
  let trText = "";
  if (acertou && formaEscolhida) {
    const res = await transformarAlvo({ alvo: tActor, forma: formaEscolhida, action, caster });
    trText = res.ok
      ? `<div class="lig-atk-fx">Transformado em <strong>${res.nome}</strong></div>`
      : `<div class="lig-atk-fx muted">Não transformou: ${res.erro}.</div>`;
  }

  return dmgText + healText + remText + fxText + grText + trText;
}

/* ======================================================================== */
/*  Custo escolhido na ativação                                             */
/* ======================================================================== */

/** Quanto o personagem tem do recurso agora (mp, hp, hpTemp, heroic). */
export function recursoAtual(actor, resource) {
  const res = actor?.system?.resources || {};
  if (resource === "hpTemp") return Number(res.hp?.temp) || 0;
  return Number(res[resource]?.value) || 0;
}

/**
 * Pergunta quanto recurso canalizar nesta ação.
 *
 * Devolve `null` quando a ação não tem custo escolhido (ou quando não há
 * ninguém para perguntar), `{ cancelado: true }` quando a pessoa desistiu, e
 * `{ resource, amount }` com a escolha. O gasto em si fica para
 * `spendActionCosts`, junto dos custos fixos, para sair numa linha só.
 */
export async function promptVariableCost(actor, item, action) {
  const vc = action?.variableCost;
  if (!vc?.enabled) return null;

  const min = Math.max(0, Math.round(resolveEffectValue(vc.min, actor)));
  const maxCfg = Math.max(0, Math.round(resolveEffectValue(vc.max, actor)));
  // Com "Nenhum" recurso a caixa nem olha o disponível: o teto é o máximo
  // da ação (ver pedirGastoVariavel).
  const disponivel = recursoAtual(actor, vc.resource);

  // Sem permissão para gastar (o Mestre rolando pelo NPC de outro, por
  // exemplo): usa o mínimo e não incomoda ninguém com a caixa.
  if (!actor?.isOwner) return min > 0 ? { resource: vc.resource, amount: min } : null;

  const { pedirGastoVariavel } = await import("../apps/roll-dialog.mjs");
  const escolhido = await pedirGastoVariavel(actor, {
    titulo: `${item?.name || "Ação"} — ${action.label || "Ação"}`,
    recurso: vc.resource,
    min, max: maxCfg, disponivel,
    explica: vc.label || resumoDoGasto(vc),
  });
  if (escolhido == null) return { cancelado: true };
  return { resource: vc.resource, amount: escolhido };
}

/** Frase curta dizendo o que cada ponto gasto amplia (para a caixa). */
export function resumoDoGasto(vc) {
  const partes = [];
  if (String(vc?.damageBonus || "").trim()) partes.push(`dano +${vc.damageBonus}`);
  if (String(vc?.healBonus || "").trim()) partes.push(`cura +${vc.healBonus}`);
  if (String(vc?.areaBonus || "").trim()) partes.push(`área +${vc.areaBonus}m`);
  if (String(vc?.rangeBonus || "").trim()) partes.push(`alcance +${vc.rangeBonus}m`);
  if (String(vc?.rollBonus || "").trim()) partes.push(`rolagem +${vc.rollBonus}`);
  const semRecurso = vc?.resource === "none";
  if (!partes.length) return semRecurso ? "Escolha o valor." : "Escolha quanto gastar.";
  return `Cada escolha amplia: ${partes.join(", ")} (@gasto = ${semRecurso ? "o valor escolhido" : "o que você gastar"}).`;
}

/**
 * Devolve uma CÓPIA da ação com o gasto escolhido já somado nos campos que a
 * configuração mandou ampliar. Nada é gravado no item: a cópia vale só para
 * esta execução, e leva `_actionIndex` para continuar reconhecível (cadeias
 * de ação e emanações procuram a ação pelo índice).
 *
 * As fórmulas usam `@gasto` e as @variáveis do personagem. No dano e na cura
 * o acréscimo entra como TERMO da fórmula, então pode ter dados
 * ("@gastod6" com 3 gastos vira "3d6"); nos demais, vira número.
 */
export function applyVariableCost(item, action, gasto, actor) {
  const vc = action?.variableCost || {};
  const qtd = Math.max(0, Math.round(Number(gasto?.amount) || 0));
  const copia = { ...action, _actionIndex: actionIndexOf(item, action), _varSpent: gasto };
  if (!qtd) return copia;

  const extra = { gasto: qtd };
  // Termo somado a uma fórmula de dados: só troca @gasto pelo número e
  // deixa o resto das @variáveis para o Roll resolver.
  const termo = (f) => String(f).replace(/@gasto/g, String(qtd));
  const somarFormula = (base, bonus) => {
    const b = String(bonus || "").trim();
    if (!b) return base;
    const atual = String(base || "").trim();
    return atual ? `${atual} + (${termo(b)})` : termo(b);
  };
  const somarNumero = (base, bonus) => {
    const b = String(bonus || "").trim();
    if (!b) return base;
    return String(resolveEffectValue(base, actor) + resolveEffectValue(b, actor, extra));
  };

  copia.damage = somarFormula(action.damage, vc.damageBonus);
  copia.heal = somarFormula(action.heal, vc.healBonus);
  copia.area = somarNumero(action.area, vc.areaBonus);
  copia.range = somarNumero(action.range, vc.rangeBonus);
  copia.rollBonus = somarNumero(action.rollBonus, vc.rollBonus);
  return copia;
}

/**
 * Uma linha curta descrevendo o que um efeito de ação faz, para a caixa de
 * escolha — "+2 em Ataque", "Cego por 3 rodadas", "Cura 1d6".
 */
export function resumoDoEfeitoAplicado(ae) {
  if (!ae) return "";
  const partes = [];
  if (ae.fxType === "condition") {
    partes.push(CONFIG.LIGEIA?.conditions?.[ae.fxTarget]?.label || ae.fxTarget || "condição");
  } else if (ae.fxType === "restore") {
    partes.push(`recupera ${ae.fxValue} ${{ hp: "PV", mp: "PM", heroic: "PH" }[ae.fxTarget] || ae.fxTarget || ""}`);
  } else if (ae.fxValue && String(ae.fxValue) !== "0") {
    const sinal = String(ae.fxValue).startsWith("-") ? "" : "+";
    partes.push(`${sinal}${ae.fxValue}${ae.fxTarget && ae.fxTarget !== "all" ? ` em ${ae.fxTarget}` : ""}`);
  }
  const dur = durationLabel(ae.durationMode, ae.durationRounds);
  if (dur && ae.durationMode !== "scene") partes.push(dur);
  return partes.join(" · ");
}

/**
 * Tira dos alvos os efeitos escolhidos na caixa de dissipação.
 *
 * Os escolhidos vêm de alvos diferentes, então a remoção é agrupada por
 * ficha: cada uma recebe uma atualização só, com os efeitos fora e as
 * condições que eles marcavam acertadas junto.
 *
 * @param {Array} candidatos  o que a caixa mostrou
 * @param {string[]|null} escolhidos  os ids marcados (null = cancelou)
 * @returns {Promise<string[]>} os nomes do que saiu
 */
export async function aplicarRemocaoEscolhida(candidatos, escolhidos, caster = null) {
  if (!Array.isArray(escolhidos) || !escolhidos.length) return [];
  const marcados = new Set(escolhidos);

  // Agrupa por ficha: id → { uuid, fxIds }
  const porAlvo = new Map();
  for (const c of candidatos) {
    if (!marcados.has(c.id)) continue;
    if (!porAlvo.has(c.alvoUuid)) porAlvo.set(c.alvoUuid, []);
    porAlvo.get(c.alvoUuid).push(c);
  }

  const tirados = [];
  for (const [uuid, lista] of porAlvo) {
    let alvo = null;
    try { alvo = await fromUuid(uuid); } catch (e) { alvo = null; }
    if (alvo?.documentName !== "Actor" || !canAffectActor(alvo)) continue;

    const atuais = foundry.utils.deepClone(alvo.system?.appliedEffects || []);
    let condicoes = foundry.utils.deepClone(alvo.system?.conditions || []);
    const fora = new Set(lista.map((c) => c.fxId).filter(Boolean));
    // Os que não têm identidade própria são achados pela posição em que
    // estavam quando a caixa foi montada.
    const porPosicao = new Set(lista.filter((c) => !c.fxId && Number.isInteger(c.indice)).map((c) => c.indice));
    const indices = [];
    atuais.forEach((ae, i) => {
      if (ae?.fxId && fora.has(ae.fxId)) indices.push(i);
      else if (!ae?.fxId && porPosicao.has(i)) indices.push(i);
    });
    if (!indices.length) continue;

    const r = removeEffectsAt(atuais, indices, condicoes);
    const upd = { "system.appliedEffects": r.restantes };
    if (r.mudouCondicoes) upd["system.conditions"] = r.condicoes;
    await updateActorAsGM(alvo, upd);

    for (const ae of r.removidos) {
      tirados.push(`${ae?.label || "Efeito"}${porAlvo.size > 1 ? ` (${alvo.name})` : ""}`);
      // Um efeito que encantava um item leva o encantamento junto.
      if (ae?.enchantItemId && ae?.fxId) {
        const encantado = alvo.items?.get?.(ae.enchantItemId);
        if (encantado) { try { await removeEnchantment(encantado, ae.fxId); } catch (e) { /* segue */ } }
      }
    }
  }
  return tirados;
}

/**
 * Gasta os custos de uma ação (PM/PV/PH) do personagem que a executa.
 * Desconta do valor de cada recurso (clampando em 0) e devolve o HTML
 * resumindo o gasto. Pago ao executar, independente de acertar.
 *
 * `gastoVar` é o que a caixa de custo escolhido devolveu ({resource, amount}).
 * Ele soma ao custo fixo do MESMO recurso em vez de disputar a atualização, e
 * aparece no chat marcado como canalizado.
 *
 * @returns {Promise<string>} HTML do resumo (vazio se não há custo)
 */
export async function spendActionCosts(actor, action, gastoVar = null) {
  // Total por recurso, para que custo fixo e gasto escolhido se somem.
  const total = new Map();
  const somar = (key, value) => {
    if (!(value > 0)) return;
    total.set(key, (total.get(key) || 0) + value);
  };
  somar("mp", resolveEffectValue(action.costMp, actor));
  somar("hp", resolveEffectValue(action.costHp, actor));
  somar("heroic", resolveEffectValue(action.costHeroic, actor));
  const canalizado = Math.max(0, Math.round(Number(gastoVar?.amount) || 0));
  // Sem recurso, o valor escolhido não sai de lugar nenhum: só aparece no
  // cartão, para a mesa saber quanto a ação ampliou.
  const semRecurso = gastoVar?.resource === "none";
  if (canalizado > 0 && !semRecurso) somar(gastoVar.resource, canalizado);
  const escolha = semRecurso && canalizado > 0
    ? `<div class="lig-cost-line">Valor escolhido: <strong>${canalizado}</strong> <span class="lig-cond-note">(sem gastar recurso)</span></div>`
    : "";
  if (!total.size) return escolha;

  const rotulo = (key) => (canalizado > 0 && key === gastoVar.resource
    ? `${total.get(key)} ${resLabel(key)} <span class="lig-cond-note">(${canalizado} canalizado)</span>`
    : `${total.get(key)} ${resLabel(key)}`);
  const parts = [...total.keys()].map(rotulo);

  if (!actor.isOwner) {
    return `<div class="lig-cost-line muted">Custo: ${parts.join(", ")} (não aplicado)</div>${escolha}`;
  }

  const update = {};
  let insufficient = false;
  for (const [key, value] of total) {
    const cur = recursoAtual(actor, key);
    if (cur < value) insufficient = true;
    const alvo = Math.max(0, cur - value);
    if (key === "hpTemp") update["system.resources.hp.temp"] = alvo;
    else if (actor.system?.resources?.[key]) update[`system.resources.${key}.value`] = alvo;
  }
  if (Object.keys(update).length) await actor.update(update);
  return `<div class="lig-cost-line">Custo: ${parts.join(", ")}${insufficient ? ' <span class="lig-insufficient">(recurso insuficiente!)</span>' : ""}</div>${escolha}`;
}

/**
 * Desconta os custos de um ITEM (array system.costs) do ator. Usada ao ATIVAR
 * um item ativável. Custos válidos: mp (PM), hp (PV), hpTemp (PV temp), heroic
 * (PH). Retorna um texto para o chat e um flag de recurso insuficiente.
 * @returns {{text:string, insufficient:boolean, spent:boolean}}
 */
export async function spendItemCosts(actor, item) {
  // Só os custos do ESTADO atual da habilidade (e, com a trava de custo
  // conjunto ligada, também os dos níveis anteriores).
  const costs = costsForLevel(item).filter((c) => resolveEffectValue(c.value, actor) > 0);
  if (!costs.length) return { text: "", insufficient: false, spent: false };
  if (!actor?.isOwner) {
    return { text: costs.map((c) => `${resolveEffectValue(c.value, actor)} ${resLabel(c.resource)}`).join(", "), insufficient: false, spent: false };
  }

  const update = {};
  const parts = [];
  let insufficient = false;
  for (const c of costs) {
    // O custo aceita fórmula com @variáveis do próprio personagem.
    const val = resolveEffectValue(c.value, actor);
    if (c.resource === "hpTemp") {
      const cur = actor.system?.resources?.hp?.temp || 0;
      if (cur < val) insufficient = true;
      update["system.resources.hp.temp"] = Math.max(0, cur - val);
    } else {
      const res = actor.system?.resources?.[c.resource];
      if (!res) continue;
      const cur = res.value || 0;
      if (cur < val) insufficient = true;
      update[`system.resources.${c.resource}.value`] = Math.max(0, cur - val);
    }
    parts.push(`${val} ${resLabel(c.resource)}`);
  }
  if (Object.keys(update).length) await actor.update(update);
  return { text: parts.join(", "), insufficient, spent: true };
}

/* ======================================================================== */
/*  Ativações prévias                                                       */
/* ======================================================================== */

/**
 * Liga o que a ação pediu ANTES de rolar: itens, efeitos soltos de itens ou
 * outras ações do mesmo personagem.
 *
 * O que cada tipo faz:
 *  - item   : liga o item ativável (o que já dispara efeitos, animação e
 *             encantamento dele). Item passivo ou já ligado é pulado.
 *  - effect : liga aquele efeito do item e, se o item for ativável, liga o
 *             item junto — um efeito de item desligado não vale nada.
 *  - action : executa a outra ação inteira, com rolagem e tudo.
 *
 * Uma ação pode chamar outra que chame uma terceira; `preChain` guarda o que
 * já rodou nesta cadeia, para que um par de ações que se chamam não entre em
 * laço infinito.
 *
 * @returns {Promise<string>} HTML resumindo o que foi ligado (ou "")
 */
export async function runPreActivations({ actor, item, action, hidden, preChain }) {
  const lista = (action?.preActivations || []).filter((p) => p && p.enabled !== false && p.ref);
  if (!lista.length) return "";

  // Marca esta ação como já visitada antes de chamar as outras.
  const cadeia = preChain instanceof Set ? preChain : new Set();
  cadeia.add(`${item?.id || ""}:${actionIndexOf(item, action)}`);

  const ligados = [];
  const avisos = [];
  for (const pre of lista) {
    const alvo = resolvePreActivation(actor, pre.ref);
    if (!alvo) {
      const { itemName } = parsePreActivation(pre.ref);
      avisos.push(`${itemName || "algo"} (não encontrado nesta ficha)`);
      continue;
    }

    if (alvo.kind === "action") {
      const chave = `${alvo.item.id}:${alvo.index}`;
      if (cadeia.has(chave)) {
        avisos.push(`${alvo.label} (já estava nesta cadeia)`);
        continue;
      }
      cadeia.add(chave);
      await rollItemAction({
        actor, item: alvo.item, action: alvo.action, hidden, preChain: cadeia,
      });
      ligados.push(alvo.label);
      continue;
    }

    // Item e efeito: os dois podem precisar ligar o item.
    const update = {};
    const precisaLigar = alvo.item.system?.mode === "active" && !alvo.item.system?.active;
    if (precisaLigar) update["system.active"] = true;

    if (alvo.kind === "effect") {
      const efeitos = foundry.utils.deepClone(alvo.item.system?.effects || []);
      if (efeitos[alvo.index] && efeitos[alvo.index].enabled === false) {
        efeitos[alvo.index].enabled = true;
        update["system.effects"] = efeitos;
      }
    }

    if (!Object.keys(update).length) {
      ligados.push(`${alvo.label} (já estava ligado)`);
      continue;
    }
    try {
      await alvo.item.update(update);
      ligados.push(alvo.label);
    } catch (e) {
      console.warn("Ligeia | não foi possível ativar previamente:", alvo.label, e);
      avisos.push(`${alvo.label} (sem permissão)`);
    }
  }

  if (!ligados.length && !avisos.length) return "";
  const partes = [];
  if (ligados.length) partes.push(`<strong>Ativado antes:</strong> ${ligados.join(", ")}`);
  if (avisos.length) partes.push(`<span class="muted">não ativado: ${avisos.join(", ")}</span>`);
  return `<div class="lig-preact">${partes.join(" · ")}</div>`;
}

/* ======================================================================== */
/*  Ações em cadeia                                                         */
/* ======================================================================== */

/** Rótulos das condições de disparo, para o chat e para a ficha. */
export const CHAIN_WHEN_LABELS = {
  always: "Sempre",
  hit: "Se acertar",
  miss: "Se errar",
  crit: "Se for crítico",
  damage: "Se causar dano",
  heal: "Se curar",
};

/**
 * A condição de disparo de uma ação encadeada foi satisfeita?
 *
 * @param {string} when   always | hit | miss | crit | damage | heal
 * @param {object} desfecho  { hits, isCrit }
 * @returns {boolean}
 */
export function chainConditionMet(when, { hits = [], isCrit = false } = {}) {
  // Para "acertou"/"errou", o que conta são os ALVOS — atingir a si mesmo
  // numa área não torna o golpe um acerto nem um erro.
  const alvos = hits.filter((h) => !h.isSelf);
  const base = alvos.length ? alvos : hits;
  switch (when) {
    case "always": return true;
    case "hit": return base.some((h) => h.acertou);
    case "miss": return base.length > 0 && !base.some((h) => h.acertou);
    case "crit": return !!isCrit;
    case "damage": return hits.some((h) => h.dealtDamage);
    case "heal": return hits.some((h) => h.healed);
    default: return false;
  }
}

/** Modos de alvo que desenham uma REGIÃO no mapa (área, linha, cone...). */
const MODOS_DE_REGIAO = ["area", "aura", "line", "cone", "lineCustom"];

/**
 * Pergunta o alvo da ação encadeada, do jeito que ela precisa.
 *
 * Uma ação de ÁREA pede o template de novo: o jogador reposiciona o círculo
 * (ou o cone, ou a linha) onde quiser, e os alvos saem de lá. Uma ação de
 * ALVO abre a janela de mira, e o jogador escolhe outro inimigo. Uma ação
 * "em si" ou sem alvo não tem o que perguntar e segue direto.
 *
 * @returns {Promise<{proceed:boolean, actors:Actor[]|null, templateId:string|null}>}
 */
async function pedirAlvoDaCadeia(actor, item, action) {
  const modo = action.targetMode || "target";

  if (MODOS_DE_REGIAO.includes(modo)) {
    const { placeTemplateForAction } = await import("./template.mjs");
    const { proceed, actors, templateId } = await placeTemplateForAction(actor, item, action);
    // LUZ DE ÁREA: mesmo tratamento do caminho da ficha.
    if (proceed && templateId) {
      const { acenderEArrumarArea } = await import("./vision.mjs");
      await acenderEArrumarArea(actor, action, templateId,
        { magica: isMagicSource(item) });
    }
    return { proceed, actors: actors ?? null, templateId: templateId ?? null };
  }

  if (modo === "target") {
    // Um clique = um alvo = a ação sai. Para atingir mais de um, encadeia-se
    // mais de uma ação — que é justamente o que a cascata faz.
    const escolhidos = await pedirAlvoPorClique(`${item.name} — ${action.label || "Ação"}`);
    if (escolhidos === null) return { proceed: false, actors: null, templateId: null };
    return { proceed: true, actors: escolhidos, templateId: null };
  }

  // "self" / "none": não há alvo a escolher.
  return { proceed: true, actors: null, templateId: null };
}

/**
 * Dispara as AÇÕES EM CADEIA depois que esta ação se resolveu.
 *
 * Cada entrada aponta para outra ação do personagem e só roda se a condição
 * dela bater com o desfecho: "se causar dano", "se errar", "se for crítico"...
 * É o que liga um golpe à cura que vem depois dele.
 *
 * A cadeia é a mesma das ativações prévias (`preChain`), então uma ação que
 * encadeia outra que volta para a primeira roda cada uma só uma vez.
 *
 * @returns {Promise<string>} HTML resumindo o que disparou (ou "")
 */
export async function runChainActions({ actor, item, action, hidden, preChain, hits, isCrit }) {
  const lista = (action?.chainActions || []).filter((c) => c && c.enabled !== false && c.ref);
  if (!lista.length) return "";

  const cadeia = preChain instanceof Set ? preChain : new Set();
  cadeia.add(`${item?.id || ""}:${actionIndexOf(item, action)}`);

  const disparadas = [];
  const avisos = [];
  for (const elo of lista) {
    if (!chainConditionMet(elo.when || "hit", { hits, isCrit })) continue;

    const alvo = resolvePreActivation(actor, elo.ref);
    if (!alvo || alvo.kind !== "action") {
      const { itemName } = parsePreActivation(elo.ref);
      avisos.push(`${itemName || "algo"} (não encontrado nesta ficha)`);
      continue;
    }
    const chave = `${alvo.item.id}:${alvo.index}`;
    if (cadeia.has(chave)) {
      avisos.push(`${alvo.label} (já estava nesta cadeia)`);
      continue;
    }
    cadeia.add(chave);

    // Em quem a ação encadeada age:
    //   same    — os mesmos alvos desta ação
    //   hitOnly — só os que esta acertou
    //   own     — o que a própria ação definir (alvos atuais, "em si"...)
    //   pick    — VARIÁVEL: pergunta agora, antes de executar
    let override = null;
    let templateId = null;
    if (elo.targets === "same") override = hits.map((h) => h.actor);
    else if (elo.targets === "hitOnly") override = hits.filter((h) => h.acertou).map((h) => h.actor);
    else if (elo.targets === "pick") {
      const escolha = await pedirAlvoDaCadeia(actor, alvo.item, alvo.action);
      if (!escolha.proceed) {
        avisos.push(`${alvo.label} (alvo não escolhido)`);
        continue;
      }
      override = escolha.actors;
      templateId = escolha.templateId;
    }
    if (override && !override.length) {
      avisos.push(`${alvo.label} (sem alvos para encadear)`);
      continue;
    }

    try {
      await rollItemAction({
        actor, item: alvo.item, action: alvo.action, hidden,
        overrideTargets: override, preChain: cadeia, areaId: templateId,
      });
      // A área reposicionada é um retrato do momento, como nas ações
      // normais: some do mapa depois de resolver (a não ser que a ação
      // seja uma emanação contínua, que fica).
      if (templateId && !alvo.action.persistArea) {
        const { scheduleTransientCleanup } = await import("./template.mjs");
        scheduleTransientCleanup(templateId);
      } else if (templateId && alvo.action.persistSustain && alvo.action.persistSustain !== "none") {
        // Emanação sustentada também na cadeia: nasce o vínculo que a segura.
        const { createSustainLink } = await import("./sustain.mjs");
        await createSustainLink(actor, {
          label: `Sustentando: ${alvo.action.label || alvo.item?.name || "Área"}`,
          action: alvo.action.persistSustain,
          kind: "template",
          refs: { sceneId: globalThis.canvas?.scene?.id || "", templateId },
          source: alvo.item?.name || "",
        });
      }
      const marca = elo.targets === "pick" ? " <span class=\"lig-chain-when\">(alvo escolhido)</span>" : "";
      disparadas.push(`${alvo.label} <span class="lig-chain-when">(${CHAIN_WHEN_LABELS[elo.when] || elo.when})</span>${marca}`);
    } catch (e) {
      console.warn("Ligeia | falha ao encadear a ação:", alvo.label, e);
      avisos.push(`${alvo.label} (falhou)`);
    }
  }

  if (!disparadas.length && !avisos.length) return "";
  const partes = [];
  if (disparadas.length) partes.push(`<strong>Encadeou:</strong> ${disparadas.join(", ")}`);
  if (avisos.length) partes.push(`<span class="muted">não encadeado: ${avisos.join(", ")}</span>`);
  return `<div class="lig-chain">${partes.join(" · ")}</div>`;
}

/** Rótulo curto de um recurso de custo. */
function resLabel(resource) {
  return { mp: "PM", hp: "PV", hpTemp: "PV temp.", heroic: "PH" }[resource] || resource;
}

/**
 * Executa a macro vinculada a uma ação, se houver UUID e estiver ativa.
 * A macro recebe um escopo com referências úteis (actor, item, action,
 * token, alvos), além do contexto padrão do Foundry (speaker, character).
 */
async function executeActionMacro({ actor, item, action, overrideTargets = null }) {
  if (!action?.macroUuid || action.macroEnabled === false) return;
  let macro;
  try {
    macro = await fromUuid(action.macroUuid);
  } catch (e) {
    macro = null;
  }
  if (!macro) {
    ui.notifications?.warn(`Macro da ação "${action.label || ""}" não encontrada.`);
    return;
  }
  try {
    const token = actor?.getActiveTokens?.()?.[0] ?? null;
    const speaker = ChatMessage.getSpeaker({ actor });
    const targets = overrideTargets ?? Array.from(game.user?.targets ?? []).map((t) => t.actor);
    // O escopo é injetado como variáveis disponíveis dentro da macro.
    await macro.execute({
      actor,
      item,
      action,
      token,
      speaker,
      targets,
      character: game.user?.character ?? null,
    });
  } catch (err) {
    console.error("Ligeia | erro ao executar macro da ação:", err);
    ui.notifications?.error(`Erro ao executar a macro "${macro.name}". Veja o console.`);
  }
}

/**
 * Mede a distância (nas unidades da cena — metros, no sistema) entre dois
 * tokens (placeables), de centro a centro. Usa a medição do grid do Foundry
 * (respeita tipo de grade e regra de diagonal); cai para euclidiana se
 * necessário.
 * @returns {number|null} distância em metros, ou null se não der para medir.
 */
function measureTokenDistance(tokenA, tokenB) {
  if (!tokenA || !tokenB) return null;
  const a = tokenA.center || { x: tokenA.x, y: tokenA.y };
  const b = tokenB.center || { x: tokenB.x, y: tokenB.y };
  try {
    const grid = canvas?.grid;
    if (grid?.measurePath) {
      const r = grid.measurePath([a, b]);
      if (Number.isFinite(r?.distance)) return r.distance;
    }
    if (grid?.measureDistance) {
      const d = grid.measureDistance(a, b, { gridSpaces: true });
      if (Number.isFinite(d)) return d;
    }
  } catch (e) {
    /* cai para o euclidiano */
  }
  const grid = canvas?.grid;
  if (!grid?.size) return null;
  const px = Math.hypot(a.x - b.x, a.y - b.y);
  return (px / grid.size) * (grid.distance || 1);
}

/** Token (placeable) ativo de um ator na cena atual. */
function activeTokenOfActor(actor) {
  if (!actor?.getActiveTokens) return null;
  return actor.getActiveTokens(true)?.[0] || actor.getActiveTokens()?.[0] || null;
}

/**
 * Duas criaturas estão ADJACENTES?
 *
 * Adjacente é uma coisa de CASAS, não de metros: quem está na diagonal
 * está colado, embora a distância medida seja maior que a de quem está ao
 * lado. Por isso a conta é feita nas casas que cada token OCUPA — a maior
 * folga entre as duas faixas, em colunas e em linhas, tem de ser no máximo
 * uma casa. Isso resolve de graça o ogro de duas casas, que encosta em
 * quem está ao lado do corpo dele, não do centro.
 *
 * Numa cena sem grade não há casas a comparar: aí vale a distância medida,
 * de borda a borda, contra CONFIG.LIGEIA.adjacentRange.
 */
export function tokensAdjacent(tokenA, tokenB) {
  if (!tokenA || !tokenB || tokenA === tokenB) return false;
  const gs = canvas?.grid?.size || 0;
  const semGrade = !gs || canvas?.grid?.type === 0 || canvas?.grid?.isGridless;
  if (!semGrade) {
    const faixa = (tk) => {
      const d = tk.document || tk;
      const w = Math.max(1, Math.round(d.width ?? 1));
      const h = Math.max(1, Math.round(d.height ?? 1));
      // Sem x/y (um token de teste, por exemplo), deduz do centro.
      const x = Number.isFinite(d.x) ? d.x : (tk.center?.x ?? 0) - (w * gs) / 2;
      const y = Number.isFinite(d.y) ? d.y : (tk.center?.y ?? 0) - (h * gs) / 2;
      const c0 = Math.round(x / gs);
      const l0 = Math.round(y / gs);
      return { c0, c1: c0 + w - 1, l0, l1: l0 + h - 1 };
    };
    const a = faixa(tokenA);
    const b = faixa(tokenB);
    const folga = (a0, a1, b0, b1) => Math.max(0, b0 - a1, a0 - b1);
    return folga(a.c0, a.c1, b.c0, b.c1) <= 1 && folga(a.l0, a.l1, b.l0, b.l1) <= 1;
  }
  const d = measureTokenDistance(tokenA, tokenB);
  if (d == null) return false;
  const uni = canvas?.grid?.distance || 1;
  const raio = (tk) => ((Math.max(tk?.document?.width ?? 1, tk?.document?.height ?? 1) - 1) / 2) * uni;
  const encosto = CONFIG.LIGEIA?.adjacentRange ?? 1.5;
  return d - raio(tokenA) - raio(tokenB) <= encosto + 0.01;
}

/**
 * Quantas criaturas de um LADO estão adjacentes a um token.
 *
 * O lado é relativo a `refActor`, com a mesma régua dos filtros de área
 * (ver passesAreaFilter): "allies" são os do mesmo lado dele, "enemies" os
 * do lado contrário. Quem está sendo contado nunca conta a si mesmo, e
 * `ignorar` tira mais alguém da conta — é por ele que o atacante não se
 * conta entre os aliados que cercam o alvo.
 *
 * @param {Token} tokenCentro  de quem são os vizinhos
 * @param {Actor} refActor     de quem é o ponto de vista
 * @param {"allies"|"enemies"} lado
 * @param {Actor|null} ignorar
 * @returns {number}
 */
export function countAdjacent(tokenCentro, refActor, lado, ignorar = null) {
  if (!tokenCentro) return 0;
  const todos = canvas?.tokens?.placeables || [];
  let n = 0;
  for (const tk of todos) {
    if (tk === tokenCentro) continue;
    const a = tk.actor;
    if (!a || a === ignorar) continue;
    if (a === tokenCentro.actor) continue;      // o próprio, noutro token
    if (tk.document?.hidden && !game.user?.isGM) continue;
    if (!passesAreaFilter(refActor, a, lado)) continue;
    if (!tokensAdjacent(tokenCentro, tk)) continue;
    n += 1;
  }
  return n;
}

/**
 * O que os efeitos de ADJACÊNCIA somam nesta rolagem.
 *
 * Conta quem está em volta AGORA — de quem rola e, quando houver, do alvo
 * — e fecha a conta de cada efeito guardado: uma vez o valor a cada `per`
 * criaturas, as sobras sem valer nada (três aliados "a cada 2" ainda dão
 * um múltiplo só).
 *
 * @param {Actor} actor     quem rola
 * @param {object} opts
 * @param {string|null} opts.key       o atributo rolado ("forca"…)
 * @param {string|string[]|null} opts.category  as categorias da rolagem
 * @param {Actor|null} opts.foe        o alvo, quando a rolagem tem um
 * @returns {{bonus:number, partes:string[]}}
 */
export function adjacencyMods(actor, { key = null, category = null, foe = null } = {}) {
  const mapa = actor?.system?.adjacencyMods;
  const vazio = { bonus: 0, partes: [] };
  if (!mapa || !Object.keys(mapa).length) return vazio;

  // Os alvos de rolagem que valem aqui: "all" sempre, mais o atributo e as
  // categorias desta rolagem — a mesma régua de categoryMods.
  const chaves = ["all"];
  if (key) chaves.push(key);
  for (const c of catList(category)) if (c !== "all") chaves.push(c);

  const meuToken = activeTokenOfActor(actor);
  const alvoToken = foe ? activeTokenOfActor(foe) : null;
  // Cada contagem é feita UMA vez, por mais efeitos que a peçam.
  const cache = {};
  const contar = (kind) => {
    if (kind in cache) return cache[kind];
    let n = 0;
    if (kind === "adjAlliesFoe") {
      // Quem cerca o alvo são os aliados de quem ataca — e o atacante não
      // se conta: o cerco é o que os OUTROS fazem por ele.
      n = alvoToken ? countAdjacent(alvoToken, actor, "allies", actor) : 0;
    } else if (kind === "adjAlliesSelf") {
      n = meuToken ? countAdjacent(meuToken, actor, "allies") : 0;
    } else if (kind === "adjEnemiesSelf") {
      n = meuToken ? countAdjacent(meuToken, actor, "enemies") : 0;
    }
    cache[kind] = n;
    return n;
  };

  let bonus = 0;
  const porTipo = {};
  for (const chave of chaves) {
    for (const e of mapa[chave] || []) {
      const n = contar(e.kind);
      const vezes = Math.floor(n / Math.max(1, e.per || 1));
      if (!vezes) continue;
      const soma = vezes * (e.value || 0);
      if (!soma) continue;
      bonus += soma;
      porTipo[e.kind] = (porTipo[e.kind] || 0) + soma;
    }
  }
  const partes = Object.entries(porTipo).map(([kind, soma]) =>
    `${soma > 0 ? "+" : ""}${soma} (${ADJACENCY_SHORT[kind] || kind}: ${contar(kind)})`);
  return { bonus, partes };
}

/**
 * A QUE LADO um ator pertence, para os filtros de área: a checkbox
 * "Inimigo" da ficha de NPC decide — marcada = lado INIMIGO; desmarcada =
 * lado ALIADO. Personagens contam SEMPRE no lado do grupo. Funciona até
 * para atores sem token na cena.
 *
 * São os dois LADOS da mesa, não "amigo" e "hostil": quem é inimigo de quem
 * é passesAreaFilter que decide, comparando o lado do alvo com o de quem
 * lança.
 */
function actorSide(actor) {
  if (!actor) return null;
  if (actor.type === "npc" || actor.type === "veiculo") {
    return actor.system?.isEnemy ? "enemy" : "ally";
  }
  return "ally";
}

/**
 * Testa o filtro de alvos de área/aura (todos/aliados/inimigos).
 *
 * "Inimigo" é RELATIVO A QUEM LANÇA, não um rótulo fixo do alvo. Os lados
 * saem da checkbox "Inimigo" da ficha de NPC (ver actorSide), mas quem
 * decide o que é inimigo de quem é o lado de quem conjura:
 *
 *  - "enemies" afeta quem está do lado CONTRÁRIO ao do conjurador;
 *  - "allies" afeta quem está do MESMO lado dele.
 *
 * É o que faz a mesma ação servir aos dois lados da mesa sem precisar de
 * duas versões: um goblin marcado como inimigo lançando "só inimigos"
 * acerta os personagens e os NPCs aliados — porque, para ele, são esses os
 * inimigos. O mesmo feitiço na mão de um personagem acerta os goblins.
 *
 * Sem conseguir classificar um dos dois lados, não bloqueia: na dúvida o
 * efeito acontece, em vez de sumir sem explicação.
 */
export function sortearUmAlvo(affected) {
  const lista = Array.isArray(affected) ? affected : [];
  if (lista.length <= 1) return { escolhido: lista[0] || null, restantes: lista, sorteados: [] };
  // Quem conjurou fica de fora da urna: se ele está na lista, é porque a
  // ação já previa atingi-lo, e isso vale à parte do acaso. Só quando não há
  // mais ninguém o sorteio recai sobre ele.
  const candidatos = lista.filter((x) => !x.isSelf);
  const urna = candidatos.length ? candidatos : lista;
  const escolhido = urna[Math.floor(Math.random() * urna.length)];
  return {
    escolhido,
    restantes: lista.filter((x) => x === escolhido || x.isSelf),
    // Os que ficaram de fora — é com eles que o cartão conta de quantos saiu.
    sorteados: lista.filter((x) => x !== escolhido && !x.isSelf).map((x) => x.actor),
  };
}

export function passesAreaFilter(casterActor, targetActor, filter) {
  const f = filter || "all";
  if (f === "all") return true;
  const ladoAlvo = actorSide(targetActor);
  if (ladoAlvo == null) return true; // sem como classificar, não bloqueia
  const ladoConjurador = actorSide(casterActor) ?? "ally";
  return f === "enemies"
    ? ladoAlvo !== ladoConjurador
    : ladoAlvo === ladoConjurador;
}

/**
 * Os modificadores por TIPO DE CRIATURA que valem nesta rolagem.
 *
 * Os alvos vêm da mesma fonte que o resto da execução usa — a lista
 * repassada (tokens dentro de uma área) ou o que está marcado no mapa —
 * porque a rolagem acontece antes de a lista de atingidos ser montada.
 */
function creatureModsForRoll(actor, overrideTargets) {
  const alvos = (Array.isArray(overrideTargets)
    ? overrideTargets.filter(Boolean)
    : Array.from(game.user?.targets ?? []).map((t) => t.actor).filter(Boolean)
  ).filter((a) => a && a !== actor);
  return creatureTypeMods(actor, alvos);
}

/**
 * A ROLAGEM DE ATAQUE DE UMA AÇÃO, sozinha.
 *
 * Saiu de dentro de rollItemAction para poder ser chamada de fora dele. Quem
 * precisa disso é a BARREIRA: quando ela está marcada para refazer a rolagem
 * a cada vez, cada ataque que chega exige uma rolagem nova de quem a ergueu —
 * e só a rolagem, sem cartão no chat, sem custo, sem efeito.
 *
 * Tudo o que entra na conta continua entrando: condição, categoria de
 * rolagem, adjacência, palavra arcana, encantamento, tipagem da arma, efeito
 * mirado no item e tipo de criatura do outro lado.
 *
 * @returns {Promise<{roll:object, partes:string[]}>}
 */
export async function rolarAtaqueDaAcao({
  actor, item, action, atkKey = null, alvos = null, atkCond = null,
  improvement = null, bonusExtra = 0, baseDice = 2, difficulty = null,
}) {
  const chave = atkKey || action.rollAttr || "forca";
  const cond = atkCond || conditionModifiers(actor);
  const atk = resolveAttr(actor, chave);
  // Modificadores de categoria de rolagem do atacante: "all" + "attack" +
  // "attackMelee" OU "attackRanged", conforme a ação seja corpo a corpo.
  const atkCats = attackCategories(action.isMelee);
  const rmCat = categoryMods(actor, atkCats);
  const rmDice = rmCat.dice;
  const rmBonus = rmCat.bonus;
  // ADJACÊNCIA: quem está em volta de mim e em volta do alvo. Conta no
  // momento da rolagem, e por isso não pode vir do cálculo derivado.
  const adjAtk = adjacencyMods(actor, {
    key: chave, category: atkCats,
    foe: (Array.isArray(alvos) ? alvos[0] : null)
      ?? Array.from(game.user?.targets ?? [])[0]?.actor ?? null,
  });
  const atkRr = rerollFor(actor, chave, atkCats);
  const atkCrit = critFor(actor, chave, atkCats);
  // Bônus que valem só para as palavras arcanas DESTA magia (acumulam).
  const wordM = arcaneWordMods(actor, item, chave);
  // O que os ENCANTAMENTOS gravados neste item somam às ações dele.
  const enchM = enchantmentMods(item, actor, chave);
  // O que as TIPAGENS desta arma somam (Militar, Haste, Duas Mãos...).
  const tagM = weaponTagMods(actor, item);
  // O que um efeito mirado NESTE ITEM soma (vale em qualquer ação dele).
  const itemM = itemTargetMods(actor, item, action);
  // O que vale CONTRA o tipo de criatura do outro lado — na rolagem, só
  // quando todo o outro lado é do mesmo tipo (ver creatureTypeMods).
  const tipoM = creatureModsForRoll(actor, alvos);
  // A mesma lista do outro lado que o bônus por tipo de criatura usou — o
  // crítico automático não pode olhar para um conjunto diferente.
  const alvosDoTipo = (Array.isArray(alvos) ? alvos.filter(Boolean)
    : Array.from(game.user?.targets ?? []).map((t) => t.actor).filter(Boolean));
  // Surdo: -1D em rolagens de Conjuração.
  const attrCondDice = attributeConditionDice(actor, chave);
  // Surpreso: +1D para o atacante se o(s) alvo(s) diretos estão surpresos.
  const surpriseDice = surpriseDiceFor(actor, action, alvos);
  const feita = await rollLigeia({
    attribute: atk.value,
    improvement: improvement != null
      ? improvement
      : atk.dice + (atk.rollDice || 0) + resolveEffectValue(action.rollDice, actor) + cond.atkDice + rmDice + attrCondDice + surpriseDice + wordM.dice + wordM.rollDice + enchM.dice + enchM.rollDice + tagM.dice + tagM.rollDice + itemM.dice + itemM.rollDice + tipoM.dice + tipoM.rollDice,
    // O bônus da ação aceita fórmula com @variáveis ("2+ceil(@nivel/2)"),
    // como os demais campos — Number() sozinho devolvia NaN → 0.
    bonus: resolveEffectValue(action.rollBonus, actor) + rmBonus + bonusExtra + (atk.rollBonus || 0) + wordM.bonus + enchM.bonus + tagM.bonus + itemM.bonus + tipoM.bonus + adjAtk.bonus,
    baseDice,
    // Passa a CD fixa (quando houver) para marcar sucesso/falha e crítico.
    difficulty,
    // Rerrolagem: atributo/categorias + palavras arcanas + encantamentos
    // + tipagens da arma + efeitos mirados neste item.
    reroll1: (() => { const v = mergeReroll(mergeReroll(mergeReroll(mergeReroll(mergeReroll(atkRr.reroll1, wordM.reroll1), enchM.reroll1), tagM.reroll1), itemM.reroll1), tipoM.reroll1); return v === Infinity ? "all" : v; })(),
    reroll6: (() => { const v = mergeReroll(mergeReroll(mergeReroll(mergeReroll(mergeReroll(atkRr.reroll6, wordM.reroll6), enchM.reroll6), tagM.reroll6), itemM.reroll6), tipoM.reroll6); return v === Infinity ? "all" : v; })(),
    critBonus: atkCrit.critBonus + wordM.critBonus + enchM.critBonus + tagM.critBonus + itemM.critBonus + tipoM.critBonus,
    failBonus: atkCrit.failBonus + wordM.failBonus + enchM.failBonus + tagM.failBonus + itemM.failBonus + tipoM.failBonus,
    // CRÍTICO AUTOMÁTICO: um efeito pode garantir o crítico nesta rolagem,
    // sem depender dos dados.
    forceCrit: hasAutoCrit(actor, chave, atkCats, { item, action, alvos: alvosDoTipo }),
  });
  // As partes da adjacência voltam junto: é delas que o cartão monta a nota
  // de "quem estava em volta" embaixo da rolagem.
  return { roll: feita, partes: adjAtk.partes };
}


/** +1D no ataque quando TODOS os alvos diretos estão Surpresos. */
function surpriseDiceFor(actor, action, overrideTargets) {
  if (!action.canRoll || (action.targetMode || "target") !== "target") return 0;
  const preTargets = (Array.isArray(overrideTargets)
    ? overrideTargets.filter(Boolean)
    : Array.from(game.user?.targets ?? []).map((t) => t.actor).filter(Boolean)
  ).filter((a) => a && a !== actor);
  if (!preTargets.length) return 0;
  return preTargets.every((a) => actorHasCondition(a, "surpreso")) ? 1 : 0;
}

export async function rollItemAction({ actor, item, action, hidden = false, overrideTargets = null, frozenAttackTotal = null, preChain = null, areaId = null, areaPonto = null }) {
  const cfg = CONFIG.LIGEIA || {};
  // Compatibilidade: se nenhuma ação for passada, usa a primeira do item.
  if (!action) action = (item.system.actions || [])[0];
  if (!action) {
    ui.notifications?.warn("Este item não tem nenhuma ação configurada.");
    return;
  }
  // A ação exige um nível que o item ainda não alcançou?
  if (!actionIsAvailable(item, action)) {
    const nivel = { B: "Básico", A: "Avançado", E: "Épico/Especial" }[action.level] || action.level;
    ui.notifications?.warn(
      `"${action.label || "Ação"}" só está disponível a partir do nível ${nivel} de ${item.name}.`,
    );
    return;
  }

  // ECONOMIA DE AÇÕES (quando ligada): a ação pode consumir uma das ações da
  // rodada. Aqui só se CONFERE — sem a ação, nada acontece e nenhum recurso
  // é gasto. A cobrança vem depois da caixa de rolagem, porque é lá que a
  // pessoa pode trocar a ação deste uso.
  //
  // DISPARO AUTOMÁTICO NÃO COBRA. Uma área ou aura que reage a quem entra
  // nela ou inicia o turno dentro não gasta ação nenhuma: a ação foi paga
  // para erguer a área, e é paga de novo só para sustentá-la no turno de
  // quem a criou. O efeito em si é um gatilho — dispara sozinho quando o
  // alvo cumpre a condição, e ninguém está agindo ali.
  // Uma REAÇÃO DE DEFESA cobra mesmo com o total congelado. O congelamento
  // existe para ações em cadeia, que não pagam nada: aqui ele só diz que a
  // rolagem veio pronta (é a rolagem de defesa), e o gasto continua sendo
  // desta ação — e dela só uma vez, por isso quem a dispara não cobra nada.
  const ehReacaoDefesa = !!action.isDefense && !action.autoTrigger;
  const economiaLigada = actionEconomyOn() && !action.autoTrigger
    && (frozenAttackTotal == null || ehReacaoDefesa);
  let custoDaAcao = economiaLigada ? (action.actionCost || "none") : "none";
  let actionText = "";
  if (custoDaAcao !== "none" && !hasAction(actor, custoDaAcao) && actionEconomyStrict()) {
    ui.notifications?.warn(
      `${actor?.name || "O personagem"} não tem ${actionLabel(custoDaAcao)} nesta rodada para usar ${action.label || item.name}.`,
    );
    return;
  }

  // CUSTO ESCOLHIDO NA ATIVAÇÃO: pergunta quanto canalizar e já trabalha com
  // uma cópia da ação ampliada pelo gasto. Perguntar aqui, antes das
  // ativações prévias e de qualquer desconto, deixa o cancelamento limpo.
  // Disparo por turno de emanação não pergunta: o gasto foi feito na criação.
  let gastoVar = null;
  if (action.variableCost?.enabled && frozenAttackTotal == null) {
    gastoVar = await promptVariableCost(actor, item, action);
    if (gastoVar?.cancelado) return;
    if (gastoVar) action = applyVariableCost(item, action, gastoVar, actor);
  }

  const mode = action.targetMode || "target";
  // Modos que atingem uma REGIÃO do mapa (os alvos vêm da mira do template).
  const isRegion = mode === "area" || mode === "line" || mode === "cone" || mode === "lineCustom";
  const atkKey = action.rollAttr || "forca";
  // O que a ADJACÊNCIA somou, em palavras, para o cartão lá embaixo — o
  // cálculo acontece dentro do bloco da rolagem, o cartão é montado fora.
  let adjPartes = [];
  const lines = [];
  const atkRolls = []; // ataque + dano (1ª mensagem)
  const defRolls = []; // defesas dos alvos (2ª mensagem)

  // Modo "ataque congelado": disparos por turno de uma emanação NÃO re-rolam
  // o ataque; usam o total da rolagem feita na criação da área como CD.
  const isFrozen = frozenAttackTotal != null;

  // ATIVAÇÕES PRÉVIAS: liga o que a ação depende antes de qualquer rolagem,
  // para que os bônus dessas habilidades/itens já estejam valendo.
  const preText = await runPreActivations({ actor, item, action, hidden, preChain });

  // Gasta os custos da ação (PM/PV/PH) do executor, somando o que foi
  // canalizado na caixa de custo escolhido.
  const costText = await spendActionCosts(actor, action, gastoVar);

  // Marca que uma ação DESTE item foi usada: é o que a condição
  // "usou uma ação do item X" procura. A marca é limpa no fim da cena.
  if (item?.isOwner && !action.autoTrigger) {
    try { await item.setFlag("ligeia-rpg", "lastUsed", Date.now()); }
    catch (e) { /* a marca é um conforto, não pode derrubar a ação */ }
  }

  // Executa a macro vinculada à ação (se houver e estiver ativa).
  await executeActionMacro({ actor, item, action, overrideTargets });

  // Rolagem de ataque (se a ação rola)
  // Modificadores de condição do ATACANTE
  const atkCond = conditionModifiers(actor);

  // A ação rola se faz ataque OU se testa contra dificuldade fixa.
  const rollsDice = action.canRoll || action.vsDifficulty;
  let fixedDC = action.vsDifficulty ? resolveEffectValue(action.fixedDifficulty, actor) : null;

  // Caixa de rolagem (se habilitada para este ator e esta ação). Permite
  // ajustar bônus, dados de melhoria, a CD e o atributo de defesa do alvo.
  let dlgBonus = 0;
  let dlgImprovement = null; // null = manter o cálculo normal
  let dlgBaseDice = 2;
  let defAttrOverride = "";
  if (rollsDice && !isFrozen && shouldPromptRoll(actor, action)) {
    const atkPre = resolveAttr(actor, atkKey);
    // "attack" + a variante do alcance desta ação (corpo a corpo OU distância)
    const rmPre = categoryMods(actor, attackCategories(action.isMelee));
    // Os dados das palavras arcanas também entram na caixa, senão o número
    // que ela mostra não bate com o da rolagem.
    const wordPre = arcaneWordMods(actor, item, atkKey);
    const enchPre = enchantmentMods(item, actor, atkKey);
    const tagPre = weaponTagMods(actor, item);
    const itemPre = itemTargetMods(actor, item, action);
    // O que vale contra o TIPO de quem está do outro lado.
    const tipoPre = creatureModsForRoll(actor, overrideTargets);
    const impPre =
      atkPre.dice + resolveEffectValue(action.rollDice, actor) + atkCond.atkDice +
      rmPre.dice + wordPre.dice + wordPre.rollDice + enchPre.dice + enchPre.rollDice +
      tagPre.dice + tagPre.rollDice + itemPre.dice + itemPre.rollDice +
      tipoPre.dice + tipoPre.rollDice +
      attributeConditionDice(actor, atkKey) +
      surpriseDiceFor(actor, action, overrideTargets);
    const cfg2 = await promptRollConfig({
      title: `${item.name} — ${action.label || "Ação"}`,
      improvement: impPre,
      difficulty: fixedDC,
      defenseAttr: action.canRoll ? (action.defenseAttr || "") : "",
      allowDefense: !!action.canRoll,
      // ECONOMIA DE AÇÕES: a caixa mostra qual ação este uso gasta — com o
      // que resta de cada tipo — e deixa trocar na hora.
      actionPool: economiaLigada ? actionPoolFor(actor) : null,
      actionCost: custoDaAcao,
    });
    if (!cfg2) return; // cancelado pelo usuário
    dlgBonus = cfg2.bonus;
    dlgImprovement = cfg2.improvement;
    dlgBaseDice = cfg2.baseDice;
    if (cfg2.difficulty != null) fixedDC = cfg2.difficulty;
    if (cfg2.defenseAttr) defAttrOverride = cfg2.defenseAttr;
    // A caixa pode trocar a ação que este uso consome (vale só desta vez).
    if (cfg2.actionCost != null) custoDaAcao = cfg2.actionCost;
  }

  // Agora sim: cobra a ação da rodada, já com a escolha feita na caixa.
  if (custoDaAcao !== "none") {
    const res = await spendActions(actor, custoDaAcao, {
      motivo: `usar ${action.label || item.name}`,
    });
    if (!res.ok) return;
    actionText = res.text;
  }

  let atkRoll = null;
  if (rollsDice && !isFrozen) {
    // A conta inteira mora em rolarAtaqueDaAcao, que a barreira também usa.
    const feita = await rolarAtaqueDaAcao({
      actor, item, action, atkKey, alvos: overrideTargets, atkCond,
      improvement: dlgImprovement, bonusExtra: dlgBonus, baseDice: dlgBaseDice,
      difficulty: fixedDC,
    });
    atkRoll = feita.roll;
    adjPartes = feita.partes;
    atkRolls.push(atkRoll.roll);
  }
  const atkLabel = (cfg.attackAttrs?.[atkKey]) || atkKey;
  // Total do ataque: o congelado (emanação por turno) ou o recém-rolado.
  const atkTotal = isFrozen ? Number(frozenAttackTotal) || 0 : (atkRoll ? atkRoll.total : 0);

  // Dificuldade fixa: a CD efetiva por alvo pode somar um atributo do alvo.
  // "nenhum" (ou vazio) = só a CD base. Calculada por alvo dentro do loop.
  const dcAttr = action.difficultyAttr || "nenhum";
  const dcUsesAttr = fixedDC != null && dcAttr && dcAttr !== "nenhum";
  const dcAttrLabel = dcUsesAttr
    ? (cfg.attackAttrs?.[dcAttr] || cfg.defenseAttrs?.[dcAttr] || dcAttr)
    : "";
  /**
   * CD efetiva contra um alvo específico (base + atributo do alvo, se houver).
   * Sem alvo (tActor null) ou "nenhum", retorna a CD base.
   */
  const effectiveDCFor = (tActor) => {
    if (fixedDC == null) return null;
    if (!dcUsesAttr || !tActor) return fixedDC;
    const a = resolveAttr(tActor, dcAttr);
    return fixedDC + (a?.value || 0);
  };
  // passedDC base (sem alvo) — usado no cabeçalho de modos sem defesa.
  const passedDC = fixedDC == null ? true : atkTotal >= fixedDC;
  const atkCondNote = atkCond.atkDice ? ` <span class="lig-cond-note">(${atkCond.atkDice}D por condição)</span>` : "";

  // Rola dano (uma vez; aplicado a cada alvo afetado)
  let damageRoll = null;
  if (action.damage && String(action.damage).trim()) {
    try { damageRoll = new Roll(String(action.damage), actorRollData(actor)); await damageRoll.evaluate(); atkRolls.push(damageRoll); }
    catch (e) { damageRoll = null; }
  }

  // Rola cada parcela de DANO EXTRA (fórmula + tipo + recurso próprios).
  const extraDamageRolls = [];
  for (const ex of (action.extraDamage || [])) {
    const f = String(ex?.formula || "").trim();
    if (!f) continue;
    try {
      const r = new Roll(f, actorRollData(actor));
      await r.evaluate();
      atkRolls.push(r);
      extraDamageRolls.push({ roll: r, type: ex.type || "", resource: ex.resource || "hp", scaling: !!ex.scaling });
    } catch (e) { /* fórmula inválida — ignora esta parcela */ }
  }
  // DANO DO ENCANTAMENTO: as parcelas que um encantamento do item faz esta
  // ação causar (ex.: +1d6 de fogo numa espada de corte). Rolam uma vez e
  // valem em cada alvo atingido, como as da própria ação — imunidade, RD e
  // vulnerabilidade contam pelo tipo de cada uma.
  for (const ex of danoExtraDoEncantamento(action, item)) {
    try {
      const r = new Roll(ex.formula, actorRollData(actor));
      await r.evaluate();
      atkRolls.push(r);
      extraDamageRolls.push({ roll: r, type: ex.type, resource: ex.resource, scaling: ex.scaling, origem: ex.enchantLabel });
    } catch (e) { /* fórmula inválida — ignora esta parcela */ }
  }

  // Rola a CURA (uma vez; aplicada a cada afetado quando a ação acerta)
  let healRoll = null;
  if (action.heal && String(action.heal).trim()) {
    try { healRoll = new Roll(String(action.heal), actorRollData(actor)); await healRoll.evaluate(); atkRolls.push(healRoll); }
    catch (e) { healRoll = null; }
  }

  // ALCANCE da ação (fórmula resolvida com o conjurador). Precisa ficar
  // antes do resumo abaixo, que já mostra o valor final.
  let rangeM = resolveEffectValue(action.range, actor);
  // CORPO A CORPO: o alcance mínimo é o da categoria de tamanho de quem
  // ataca (adjacente para os pequenos; 2m, 3m ou 5m para os grandes).
  if (action.isMelee) {
    const reach = actor.system?.size?.reach || 0;
    rangeM = Math.max(rangeM || 0, reach > 0 ? reach : (CONFIG.LIGEIA?.adjacentRange ?? 1.5));
  }

  // Resumo de alcance/área (fórmulas resolvidas com o conjurador)
  const meta = [];
  const rangeShown = rangeM;
  if (rangeShown > 0) meta.push(`Alcance ${rangeShown}m${action.isMelee ? " (corpo a corpo)" : ""}`);
  if (isRegion || mode === "aura") {
    if (mode === "line" || mode === "lineCustom") {
      const comp = mode === "line" ? rangeM : resolveEffectValue(action.area, actor);
      meta.push(`Linha ${comp}m × ${resolveEffectValue(action.lineWidth, actor)}m`);
    } else if (mode === "cone") {
      meta.push(`Cone ${rangeM}m (${resolveEffectValue(action.coneAngle, actor) || 45}°)`);
    } else {
      meta.push(`${mode === "aura" ? "Aura" : "Área"} ${resolveEffectValue(action.area, actor)}m`);
    }
    const ovFilter = areaFilterOverrideFor(actor);
    const fLabel = { allies: "só aliados", enemies: "só inimigos" }[ovFilter || action.areaFilter];
    if (fLabel) meta.push(fLabel + (ovFilter ? " (por efeito)" : ""));
  }
  // TIPO DE CRIATURA: um bônus que depende de quem está do outro lado não é
  // óbvio ao ler a rolagem, então o cartão diz contra quem ele valeu.
  if (rollsDice && !isFrozen) {
    const tM = creatureModsForRoll(actor, overrideTargets);
    const partes = [];
    if (tM.bonus) partes.push(`${tM.bonus > 0 ? "+" : ""}${tM.bonus}`);
    const dadosTipo = (tM.dice || 0) + (tM.rollDice || 0);
    if (dadosTipo) partes.push(`${dadosTipo > 0 ? "+" : ""}${dadosTipo}D`);
    if (partes.length) {
      const quem = tM.tipos.length
        ? tM.tipos.map((t) => creatureTypeLabel(t)).join(", ")
        : "criaturas";
      meta.push(`contra ${quem}: ${partes.join(" ")}`);
    }
  }
  // ADJACÊNCIA: um bônus que vem de quem está em volta não se lê na
  // rolagem, então o cartão diz de onde veio e quantos contaram.
  if (adjPartes.length) meta.push(adjPartes.join(" · "));
  const metaText = meta.length ? `<span class="lig-act-meta">${meta.join(" · ")}</span>` : "";

  // ---- Monta a lista de alvos afetados conforme o modo ----
  // GATILHO "ANTES": acontece aqui, com a rolagem na mão e os alvos ainda
  // por decidir. É o que permite à ação acordada mudar o alvo desta — virar
  // aura, área, o que for — antes de os efeitos saírem.
  if (atkRoll && !action.autoTrigger) {
    try {
      const { dispararGatilhos } = await import("./roll-trigger.mjs");
      await dispararGatilhos({ actor, item, total: atkTotal, attr: atkKey, quando: "before" });
    } catch (e) {
      console.warn("Ligeia | falha nos gatilhos por rolagem (antes):", e);
    }
  }

  // Se overrideTargets foi passado (ex.: tokens dentro de um template de
  // área/aura), usa-o como fonte de verdade — evita corrida com a atualização
  // assíncrona de game.user.targets.
  const targeted = Array.isArray(overrideTargets)
    ? overrideTargets.filter(Boolean)
    : Array.from(game.user?.targets ?? []).map((t) => t.actor).filter(Boolean);
  let affected = []; // { actor, isSelf }

  if (mode === "self") {
    affected.push({ actor, isSelf: true });
  } else if (mode === "target") {
    for (const a of targeted) affected.push({ actor: a, isSelf: a === actor });
  } else if (isRegion) {
    // ÁREA: afeta exatamente quem está na área (vindo do targeting), passando
    // pelo filtro de alvos (todos/aliados/inimigos). Um efeito ativo do tipo
    // "areaFilter" sobrepõe o filtro configurado na ação. O próprio é
    // incluído naturalmente SE estiver dentro do círculo (e o filtro deixar).
    const areaF = areaFilterOverrideFor(actor) || action.areaFilter;
    for (const a of targeted) {
      if (!passesAreaFilter(actor, a, areaF)) continue;
      affected.push({ actor: a, isSelf: a === actor });
    }
    // Override opcional: forçar incluir o próprio mesmo se estiver fora —
    // exceto se o filtro for "só inimigos" (você nunca é seu inimigo).
    if (action.includeSelf && passesAreaFilter(actor, actor, areaF) &&
        !affected.some((x) => x.actor === actor)) {
      affected.push({ actor, isSelf: true });
    }
  } else if (mode === "aura") {
    // AURA: nunca afeta o próprio personagem, mesmo que ele esteja dentro do
    // círculo — a menos que includeSelf esteja explicitamente marcado (e o
    // filtro de alvos permita). O override de efeito também vale aqui.
    const areaF = areaFilterOverrideFor(actor) || action.areaFilter;
    for (const a of targeted) {
      if (a === actor && !action.includeSelf) continue;
      if (!passesAreaFilter(actor, a, areaF)) continue;
      affected.push({ actor: a, isSelf: a === actor });
    }
  }
  // mode "none": nenhum alvo

  // ---- Checagem de ALCANCE (modo alvo direto) ----
  // Se a ação tem alcance definido (>0), mede a distância do token de origem
  // até cada alvo. Alvos além do alcance são marcados como fora de alcance
  // (não são atingidos) e geram um aviso. Só se aplica ao modo "target" —
  // em área/aura os alvos já vêm de dentro do template.
  const rangeOutMsgs = [];
  if (rangeM > 0 && mode === "target") {
    const srcToken = activeTokenOfActor(actor);
    if (srcToken) {
      for (const entry of affected) {
        if (entry.isSelf) continue;
        const tgtToken = activeTokenOfActor(entry.actor);
        const dist = measureTokenDistance(srcToken, tgtToken);
        if (dist == null) continue; // sem como medir; não bloqueia
        entry.dist = dist;
        if (dist > rangeM + 1e-6) {
          entry.outOfRange = true;
          const d = Math.round(dist * 10) / 10;
          rangeOutMsgs.push(`${entry.actor.name}: ${d}m (máx. ${rangeM}m)`);
        }
      }
    }
  }
  if (rangeOutMsgs.length) {
    ui.notifications?.warn(`Fora de alcance — ${rangeOutMsgs.join("; ")}. Alcance máximo: ${rangeM}m.`);
  }

  // Integração de animação: prioriza a animação PRÓPRIA da ação (Sequencer);
  // se não houver, usa a animação geral do item (Automated Animations).
  //
  // Quando a ação MOVE tokens, adiamos a animação para o instante do
  // movimento e a prendemos aos tokens (attachTo), de modo que ela acompanhe
  // o deslocamento. Ver o bloco de movimento mais abaixo.
  const animTargets = affected.filter((x) => !x.isSelf).map((x) => x.actor);
  const movesTokens = !!action.movement?.enabled;
  if (!movesTokens) {
    playActionAnimation({ actor, item, action, targetActors: animTargets });
  }

  // Cabeçalho do ataque (atacante) — usado na 1ª mensagem.
  // Mostra o resultado da CD no cabeçalho apenas quando NÃO há alvos
  // afetados (ex.: modo "Nenhum", ou nenhum alvo selecionado). Havendo
  // alvos, cada um exibe sua própria CD efetiva na linha do alvo.
  const showDCInHeader = fixedDC != null && affected.length === 0;
  const dcHeader = showDCInHeader
    ? ` <span class="lig-dc-note">vs CD ${fixedDC}: ${passedDC ? '<span class="lig-outcome ok">Sucesso!</span>' : '<span class="lig-outcome ko">Falhou</span>'}</span>`
    : "";
  const atkHeader = atkRoll
    ? `<span class="lig-atk-attr">${atkLabel} → ${atkRoll.total}${atkCondNote}${dcHeader}</span>
       ${atkRoll.isCritSuccess ? `<span class="ligeia-crit success">${icone("star")} Crítico${atkRoll.critForced ? " garantido" : ""} ${icone("star")}</span>` : ""}
       ${atkRoll.isCritFail ? `<span class="ligeia-crit fail">${icone("xmark")} Falha Crítica ${icone("xmark")}</span>` : ""}`
    : (isFrozen
        ? `<span class="lig-atk-attr lig-emanation-tag">Emanação · CD ${atkTotal} (ataque da criação)</span>`
        : "");
  // ALEATÓRIO: só um, sorteado, recebe. Vale tanto para a ação de alvo
  // único — que sorteia entre quem está ao alcance — quanto para a que pega
  // uma área inteira e escolhe uma vítima lá dentro. Quem conjurou nunca é
  // sorteado contra si: se ele estiver na lista, é porque a ação já previa
  // atingi-lo, e isso continua valendo à parte.
  if (action.randomTarget && affected.length > 1) {
    const { escolhido, restantes, sorteados } = sortearUmAlvo(affected);
    affected = restantes;
    if (sorteados.length) {
      lines.push(`<div class="lig-atk-target"><div class="lig-atk-line"><span class="lig-outcome">Sorteio</span>: entre ${
        sorteados.length + 1
      } ao alcance, saiu <strong>${escolhido?.actor?.name || "?"}</strong>.</div></div>`);
    }
  }

  // ANTI-MAGIA: quem está dentro de uma zona não é alcançado por magia. A
  // ação acontece do mesmo jeito para os outros — a zona protege quem está
  // nela, não desfaz o resto. Entra antes de o cartão ser montado, e por
  // isso a proteção aparece nele.
  if (isMagicSource(item) && affected.length) {
    const { restantes, protegidos } = filtrarPorAntiMagia(item, affected);
    if (protegidos.length) {
      affected = restantes;
      lines.push(`<div class="lig-atk-target"><div class="lig-atk-line">${
        protegidos.map((a) => a.name).join(", ")
      } — <span class="lig-outcome ko">anti-magia</span>: a magia não alcança.</div></div>`);
    }
  }

  const speaker = ChatMessage.getSpeaker({ actor });
  const whisperData = hidden
    ? { whisper: ChatMessage.getWhisperRecipients("GM"), blind: true }
    : {};

  // Determina se HAVERÁ rolagem de defesa (algum alvo que não seja o próprio,
  // num modo com defesa). Só nesse caso separamos em duas mensagens com delay.
  const willDefend = action.canRoll
    && (mode === "target" || isRegion || mode === "aura")
    && affected.some((x) => !x.isSelf);

  // Se haverá defesa, posta PRIMEIRO o ataque (e o dano) numa mensagem
  // própria, espera a animação dos dados e só então rola/posta as defesas —
  // dando a sensação de duas rolagens distintas.
  if (willDefend && atkRoll) {
    const atkFlavor = `
      <div class="ligeia-roll-flavor lig-action">
        <strong>${item.name}</strong> <span class="lig-act-name">— ${action.label || "Ação"}</span>
        ${metaText}
        ${preText}
        ${actionText}
        ${costText}
        ${atkHeader}
        <div class="lig-atk-hint">Resolvendo defesa…</div>
      </div>`;
    await ChatMessage.create({ speaker, flavor: atkFlavor, rolls: atkRolls, sound: CONFIG.sounds.dice, ...whisperData });
    await waitForDiceAnimation();
  }

  // ---- Resolve cada alvo afetado ----
  const hits = []; // { actor, acertou, isSelf } — usado pelo efeito de movimento
  // TRANSFORMAÇÃO: a forma é escolhida UMA vez, antes dos alvos — todos os
  // atingidos viram a mesma criatura.
  let formaEscolhida = null;
  if (cardapioDeTransformacao(action).length) {
    formaEscolhida = await escolherTransformacao(action, { perguntar: !!actor?.isOwner });
    if (!formaEscolhida) return; // desistiu
  }

  // QUAIS EFEITOS entram desta vez. Com "todos" ligado (o normal) vão
  // todos; desligado, a pessoa escolhe UMA vez, antes de resolver os alvos
  // — a escolha é da ação, não de cada alvo.
  let fxEscolhidos = null; // null = todos
  const fxDaAcao = efeitosAplicadosPelaAcao(action, item);
  if (action.applyAllEffects === false && fxDaAcao.length) {
    const { pedirEfeitosParaAplicar } = await import("../apps/roll-dialog.mjs");
    const opcoes = fxDaAcao.map((ae, i) => ({
      i,
      label: `${ae.label || "Efeito"}${ae.enchantLabel ? ` (${ae.enchantLabel})` : ""}`,
      classe: fxClassLabel({ polarity: ae.fxPolarity, nature: ae.fxNature }),
      resumo: resumoDoEfeitoAplicado(ae),
    }));
    const escolha = await pedirEfeitosParaAplicar(opcoes);
    if (escolha === null) return; // desistiu: a ação não acontece
    fxEscolhidos = escolha;
  }

  // Efeitos que uma dissipação com escolha alcançou, de TODOS os alvos.
  // Viram uma caixa só depois que todos forem resolvidos.
  const removeOut = [];
  // Efeitos SUSTENTADOS postos nos alvos: anotados aqui e reunidos num
  // vínculo só por efeito, depois que todos os alvos forem resolvidos.
  const sustainOut = [];
  if (affected.length) {
    for (const { actor: tActor, isSelf, outOfRange, dist } of affected) {
      // Alvo fora de alcance: não é atingido; mostra uma linha informativa.
      if (outOfRange) {
        const d = Math.round((dist || 0) * 10) / 10;
        lines.push(`<div class="lig-target-line lig-out-range"><span class="lig-tgt-name">${tActor.name}</span> <span class="lig-outcome ko">Fora de alcance (${d}m > ${rangeM}m)</span></div>`);
        continue;
      }
      // COBERTURA COMPLETA: a linha de visão está totalmente bloqueada, o
      // alvo não pode sofrer o ataque (nem dano, nem efeitos).
      if (!isSelf && action.canRoll && hasFullCover(tActor)) {
        lines.push(`<div class="lig-target-line lig-out-range"><span class="lig-tgt-name">${tActor.name}</span> <span class="lig-outcome ko">Cobertura completa — não pode ser atacado</span></div>`);
        continue;
      }
      // Há defesa quando: a ação faz ATAQUE E o modo é target/area/aura E não é o self.
      const needsDefense = action.canRoll && !isSelf && (mode === "target" || isRegion || mode === "aura");

      let defTotal = NaN;
      let acertou = true;
      let defInfo = "";

      // ---- BARREIRA ----
      // Uma área marcada como barreira fica ENTRE o golpe e quem está dentro
      // dela. O atacante já rolou — uma vez só —, e é este mesmo total que
      // precisa vencer primeiro a barreira. Não vencendo, o ataque para na
      // casca e o alvo nem se defende: o golpe não chegou nele.
      let barreiraNota = "";
      if (needsDefense) {
        try {
          const { conferirBarreiras } = await import("./area-barrier.mjs");
          const b = await conferirBarreiras({ atacante: actor, alvo: tActor, total: atkTotal });
          if (b.bloqueou) {
            lines.push(`<div class="lig-atk-target"><div class="lig-atk-line"><strong>${tActor.name}</strong> — barreira <strong>${b.nome}</strong>: ${b.valor} <span class="lig-outcome ko">Barrado pela barreira</span></div></div>`);
            hits.push({ actor: tActor, acertou: false, isSelf: false, barrado: true });
            continue;
          }
          if (b.notas.length) {
            const txt = b.notas.map((n) => `${n.nome} ${n.valor}`).join(", ");
            barreiraNota = ` <span class="lig-barrier-note">[atravessou a barreira (${txt})]</span>`;
          }
        } catch (e) {
          console.warn("Ligeia | falha ao conferir a barreira:", e);
        }
      }

      // EQUIPAMENTO NO CHÃO: um objeto parado não esquiva nem bloqueia, e
      // não tem reação. Ele aguenta — 2d6 + dureza, sempre, mesmo que a ação
      // mande rolar outra coisa contra ele.
      if (needsDefense && isGroundItem(tActor)) {
        const dureza = durezaOf(tActor);
        const defRoll = await rollLigeia({
          attribute: dureza, improvement: 0, baseDice: 2, bonus: 0, difficulty: atkTotal,
        });
        defRolls.push(defRoll.roll);
        defTotal = defRoll.total;
        acertou = defRoll.total < atkTotal;
        defInfo = ` — dureza ${dureza}: ${defRoll.total} ${acertou
          ? '<span class="lig-outcome ok">Atingiu!</span>'
          : '<span class="lig-outcome ko">Aguentou</span>'}`;
      } else if (needsDefense) {
        const defCond = conditionModifiers(tActor);

        // Monta as defesas candidatas; Indefeso não pode usar Bloqueio.
        // A caixa de rolagem pode sobrescrever o atributo de defesa do alvo.
        let keys = defAttrOverride
          ? [defAttrOverride]
          : [action.defenseAttr || "esquiva"];
        if (!defAttrOverride && action.defenseAttr2 && action.defenseAttr2 !== keys[0]) keys.push(action.defenseAttr2);
        if (defCond.blockDisabled) {
          const filtered = keys.filter((k) => k !== "bloqueio");
          keys = filtered.length ? filtered : ["esquiva"]; // só tinha bloqueio → vira esquiva
        }

        // ---- REAÇÃO DE DEFESA ----
        // Antes de rolar, quem controla o alvo é perguntado se quer gastar a
        // reação com alguma ação de defesa. A pergunta abre no cliente DELE;
        // sem resposta a tempo, a defesa segue normal — ninguém perde a
        // defesa por não ter visto a caixa.
        // Duas espécies são oferecidas aqui. A de DEFESA toma o lugar da
        // rolagem e é resolvida depois dela (pode precisar do total). A
        // ATIVÁVEL não encosta na defesa e acontece AGORA, antes de rolar —
        // é para isso que ela serve: o que ela fizer já vale na defesa.
        let reacao = null;
        let reacaoNota = "";
        if (!action.autoTrigger) {
          // De onde vem o golpe: uma magia é outra coisa, e algumas defesas
          // só servem contra uma ou contra a outra.
          const veioDeMagia = item?.type === "magia";
          const disponiveis = defenseReactionsOf(tActor, { fromMagic: veioDeMagia });
          if (disponiveis.length) {
            const padraoLabel = (cfg.defenseAttrs?.[keys[0]]) || keys[0];
            const escolha = await requestDefenseReaction(tActor, {
              atacante: actor.name,
              ataque: atkTotal,
              magia: veioDeMagia,
              defesaPadrao: padraoLabel,
              reacoes: disponiveis.map((r) => ({
                itemId: r.itemId, index: r.index, label: r.label, kind: r.kind,
                itemName: r.itemName, rollAttr: r.rollAttr, triggers: r.triggers,
              })),
            });
            const escolhida = escolha
              ? disponiveis.find((r) => r.itemId === escolha.itemId && r.index === escolha.index)
              : null;
            if (escolhida?.kind === "trigger") {
              const run = await requestDefenseReactionRun(tActor, {
                itemId: escolhida.itemId, index: escolhida.index, frozenTotal: null,
              });
              reacaoNota = run?.ok
                ? ` <span class="lig-def-reaction">[reação: ${escolhida.label}]</span>`
                : ` <span class="lig-def-reaction ko">[reação ${escolhida.label}: não foi possível usar]</span>`;
              // A reação rodou na máquina do alvo; esta aqui precisa enxergar
              // a ficha dele já alterada antes de montar a defesa.
              if (run?.ok) await delay(200);
            } else if (escolhida) {
              reacao = escolhida;
            }
          }
        }
        // A reação pode trocar COM O QUE a defesa é rolada — conjuração no
        // lugar de esquiva, por exemplo. Em branco, fica como estava.
        if (reacao?.rollAttr) keys = [reacao.rollAttr];

        // Resolve cada candidata aplicando o modificador de Esquiva (-3 se
        // Indefeso) ao VALOR, e escolhe a de maior valor efetivo.
        const cands = keys.map((k) => {
          const r = resolveAttr(tActor, k);
          const penalty = k === "esquiva" ? defCond.esquivaMod : 0;
          return { key: k, base: r.value, dice: r.dice + (r.rollDice || 0), rollBonus: r.rollBonus || 0, penalty, eff: r.value + penalty };
        });
        let def = cands[0];
        for (let i = 1; i < cands.length; i++) if (cands[i].eff > def.eff) def = cands[i];

        const chooseNote = cands.length > 1
          ? ` <span class="lig-def-choice">(melhor de ${cands.map((c) => cfg.defenseAttrs?.[c.key] || c.key).join(" / ")})</span>`
          : "";

        // "defense" + as variantes conforme o ATAQUE recebido: corpo a
        // corpo ou à distância (quem decide é a ação do atacante), magia
        // quando vem de uma magia, e a combinação com o atributo que está
        // defendendo (esquiva contra magia, bloqueio corpo a corpo...).
        const defCats = defenseCategories(action.isMelee, def.key, item?.type === "magia");
        const defRr = rerollFor(tActor, def.key, defCats);
        const defCrit = critFor(tActor, def.key, defCats);
        // Surdo: -1D se a defesa usar Conjuração.
        const defAttrCondDice = attributeConditionDice(tActor, def.key);
        // Cobertura / ocultação / invisibilidade: +1D defensivo, anulados
        // quando o atacante tem a percepção correspondente.
        const cover = coverDefenseDice(tActor, actor);
        const defCatMods = categoryMods(tActor, defCats);
        // TIPO DE CRIATURA de QUEM ATACA: o bônus contra mortos-vivos vale
        // tanto para acertá-los quanto para se defender deles. Aqui o alvo
        // é quem rola, e o tipo que importa é o do atacante.
        const defTipoM = creatureTypeMods(tActor, [actor]);
        // ADJACÊNCIA na defesa: quem defende olha para quem está em volta
        // DELE, e o "alvo" do ponto de vista dele é quem está atacando.
        const defAdj = adjacencyMods(tActor, { key: def.base, category: defCats, foe: actor });
        const defImpBase =
          def.dice + defCond.defDice + cover.dice +
          defCatMods.dice + defAttrCondDice + defTipoM.dice + defTipoM.rollDice;
        // ---- Caixa de rolagem da DEFESA ----
        // Abre para quem CONTROLA o alvo (jogador dono; Mestre se for NPC),
        // a menos que esse personagem esteja com "sem caixa" marcado. Não
        // depende da caixa do atacante: cada lado segue a própria configuração.
        let defImp = defImpBase;
        let defDlgBonus = 0;
        let defBaseDice = 2;
        if (!action.autoTrigger && shouldPromptRoll(tActor)) {
          const dLabel = (cfg.defenseAttrs?.[def.key]) || def.key;
          const dcfg = await requestRollConfig(tActor, {
            title: `${tActor.name} — Defesa (${dLabel})`,
            improvement: defImpBase,
            hint: `Ataque de ${actor.name}: <strong>${atkTotal}</strong>. É preciso superar esse valor para não ser atingido.`,
            showDifficulty: false,
            allowDefense: false,
          });
          if (dcfg) {
            defDlgBonus = dcfg.bonus || 0;
            if (dcfg.improvement != null) defImp = dcfg.improvement;
            defBaseDice = dcfg.baseDice ?? 2;
          }
        }
        const defRoll = await rollLigeia({
          attribute: def.base,
          improvement: defImp,
          baseDice: defBaseDice,
          bonus: def.penalty + (def.rollBonus || 0) + defDlgBonus + defCatMods.bonus + defTipoM.bonus + defAdj.bonus,
          difficulty: atkTotal,
          reroll1: (() => { const v = mergeReroll(defRr.reroll1, defTipoM.reroll1); return v === Infinity ? "all" : v; })(),
          reroll6: (() => { const v = mergeReroll(defRr.reroll6, defTipoM.reroll6); return v === Infinity ? "all" : v; })(),
          critBonus: defCrit.critBonus + defTipoM.critBonus,
          failBonus: defCrit.failBonus + defTipoM.failBonus,
        });
        defRolls.push(defRoll.roll);
        defTotal = defRoll.total;
        // Supera a defesa E (se houver) a dificuldade fixa (CD efetiva do alvo).
        const beatDefense = defRoll.total < atkTotal;

        // A REAÇÃO DE DEFESA SÓ ACONTECE SE A DEFESA TIVER VENCIDO. Ela é a
        // própria rolagem de defesa: falhar nela é falhar na reação, e quem
        // falha não teleporta, não apara, não reduz dano nenhum. A reação é
        // gasta de todo jeito — foi declarada e usada —, mas os efeitos não
        // saem. (A reação ATIVÁVEL é outra coisa: não é rolagem de defesa,
        // acontece antes dela e não depende deste resultado.)
        //
        // Acontece aqui, com o desfecho já conhecido e ainda ANTES de o
        // ataque se concluir: uma redução de dano precisa estar de pé quando
        // o dano for calculado, e um teleporte precisa ter tirado o
        // personagem dali antes de o acerto valer.
        if (reacao) {
          const venceu = !beatDefense;
          const r = await requestDefenseReactionRun(tActor, {
            itemId: reacao.itemId, index: reacao.index,
            frozenTotal: venceu && reacao.triggers ? defRoll.total : null,
            spendOnly: !venceu,
          });
          if (!venceu) {
            reacaoNota = ` <span class="lig-def-reaction ko">[reação ${reacao.label}: a defesa falhou, sem efeito]</span>`;
          } else if (r?.ok) {
            reacaoNota = ` <span class="lig-def-reaction">[reação: ${reacao.label}]</span>`;
          } else {
            reacaoNota = ` <span class="lig-def-reaction ko">[reação ${reacao.label}: não foi possível usar]</span>`;
          }
        }
        const tgtDC = effectiveDCFor(tActor);
        const passedTgtDC = tgtDC == null ? true : atkTotal >= tgtDC;
        acertou = beatDefense && passedTgtDC;
        const defLabel = (cfg.defenseAttrs?.[def.key]) || def.key;
        // Notas de condição na defesa
        const condBits = [];
        if (def.penalty) condBits.push(`${def.penalty} Esquiva (Indefeso)`);
        if (defCond.defDice) condBits.push(`${defCond.defDice}D`);
        if (cover.dice) condBits.push(`+${cover.dice}D por ${cover.notes.join(" e ")}`);
        if (defCond.blockDisabled && (action.defenseAttr === "bloqueio" || action.defenseAttr2 === "bloqueio")) {
          condBits.push("sem Bloqueio");
        }
        const condNote = condBits.length ? ` <span class="lig-cond-note">(${condBits.join(", ")})</span>` : "";
        // Nota da CD fixa quando também é exigida (mostra a CD efetiva e, se
        // somou atributo do alvo, detalha base + atributo).
        const dcNote = tgtDC != null
          ? ` <span class="lig-dc-note">[CD ${tgtDC}${dcUsesAttr ? ` = ${fixedDC}+${dcAttrLabel}` : ""}: ${passedTgtDC ? "ok" : "falhou"}]</span>`
          : "";
        let outcomeTag;
        if (acertou) outcomeTag = '<span class="lig-outcome ok">Acertou!</span>';
        else if (!beatDefense) outcomeTag = '<span class="lig-outcome ko">Defendeu</span>';
        else outcomeTag = '<span class="lig-outcome ko">Não superou a CD</span>';
        defInfo = ` — defesa ${defLabel}${chooseNote}: ${defRoll.total}${condNote}${reacaoNota}${dcNote} ${outcomeTag}`;
      } else if (fixedDC != null) {
        // Sem defesa, mas testa contra dificuldade fixa (CD efetiva do alvo).
        const tgtDC = effectiveDCFor(tActor);
        const passedTgtDC = atkTotal >= tgtDC;
        acertou = passedTgtDC;
        const dcDetail = dcUsesAttr ? ` (${fixedDC}+${dcAttrLabel})` : "";
        defInfo = ` — CD ${tgtDC}${dcDetail}: ${atkTotal} ${passedTgtDC ? '<span class="lig-outcome ok">Sucesso!</span>' : '<span class="lig-outcome ko">Falhou</span>'}`;
      } else {
        defInfo = isSelf ? ' <span class="lig-outcome self">(em si)</span>' : ' <span class="lig-outcome ok">(automático)</span>';
      }

      // O desfecho por alvo alimenta as condições das ações em cadeia.
      const outcome = { dealtDamage: false, healed: false, drainBase: 0, drainScaling: 0 };
      const detail = await resolveHitOnActor(action, tActor, { damageRoll, extraDamageRolls, healRoll, atkTotal, defTotal, dcTotal: effectiveDCFor(tActor), acertou, cfg, attackerMods: atkCond, caster: actor, item, outcome, isCrit: !!atkRoll?.isCritSuccess, sustainOut, removeOut, fxEscolhidos, formaEscolhida, areaId, areaPonto });
      hits.push({ actor: tActor, acertou, isSelf, ...outcome });
      // DUREZA GASTA: o equipamento atingido perde um ponto. Em zero ele
      // quebra, e o que estava no mapa some com ele — token e ficha avulsa.
      let quebraInfo = "";
      const temDano = !!damageRoll || !!(extraDamageRolls && extraDamageRolls.length);
      if (acertou && isGroundItem(tActor) && temDano) {
        const eq = equipmentOf(tActor);
        const { dureza, quebrou } = await gastarDureza(tActor);
        if (quebrou) {
          const tk = tActor.getActiveTokens?.()?.[0]?.document
            || tActor.getActiveTokens?.()?.[0] || null;
          if (tk) await removerDoChao(tk);
          quebraInfo = `<div class="lig-atk-dmg lig-broken">${eq?.name || "O equipamento"} <strong>quebrou</strong>.</div>`;
        } else {
          quebraInfo = `<div class="lig-atk-dmg">Dureza: <strong>${dureza}</strong> (−1).</div>`;
        }
      }
      lines.push(`<div class="lig-atk-target"><div class="lig-atk-line"><strong>${tActor.name}</strong>${barreiraNota}${defInfo}</div>${detail}${quebraInfo}</div>`);
    }
  } else if (mode === "target") {
    lines.push(`<div class="lig-atk-hint">Selecione um ou mais alvos (target) para resolver a ação.</div>`);
  } else if (mode === "none" && (damageRoll || (extraDamageRolls && extraDamageRolls.length) || healRoll)) {
    const dmgLine = (total, type, resource) => {
      const resWord = { hp: "Dano", mp: "Mana drenada", heroic: "Heroico drenado" }[resource];
      const typeLabel = dmgTypeLabel(type);
      const typeNote = resource === "hp" && typeLabel ? " " + typeLabel : "";
      return `<div class="lig-atk-dmg">${resWord}: <strong>${total}</strong>${typeNote}</div>`;
    };
    if (damageRoll) lines.push(dmgLine(damageRoll.total, action.damageType || "", action.damageResource || "hp"));
    for (const ex of (extraDamageRolls || [])) {
      lines.push(dmgLine(ex.roll.total, ex.type || "", ex.resource || "hp")
        + (ex.origem ? ` <span class="lig-extra-tag">${icone("wand-magic-sparkles")} ${foundry.utils.escapeHTML?.(String(ex.origem)) ?? ex.origem}</span>` : ' <span class="lig-extra-tag">extra</span>'));
    }
    if (healRoll) {
      const hRes = action.healResource || "hp";
      const hWord = { hp: "Cura", mp: "Mana recuperada", heroic: "Heroico recuperado", hpTemp: "Sobrevida" }[hRes];
      lines.push(`<div class="lig-atk-heal">${hWord}: <strong>${healRoll.total}</strong></div>`);
    }
  }

  // ---- DRENO: o dano causado volta como recurso para quem conjurou ----
  // Soma o que passou em TODOS os alvos atingidos, então uma área drena de
  // cada um. Roda depois dos alvos e antes do movimento, para que a linha
  // apareça junto do dano que a originou.
  if (action.drain?.enabled) {
    const somaBase = hits.reduce((s, h) => s + (h.drainBase || 0), 0);
    const somaEscala = hits.reduce((s, h) => s + (h.drainScaling || 0), 0);
    const modo = action.drain.from || "both";
    const bruto = modo === "base" ? somaBase
      : modo === "scaling" ? somaEscala
        : somaBase + somaEscala;
    // Campo vazio vale 1 (converte tudo). Sem isso, limpar o campo zeraria
    // o dreno em silêncio, que não é o que se espera ao apagar uma
    // proporção — quem quiser desligar desmarca a caixa.
    const taxaBruta = String(action.drain.ratio ?? "").trim();
    const taxa = taxaBruta === "" ? 1 : resolveEffectValue(taxaBruta, actor);
    const recuperar = Math.max(0, Math.floor(bruto * (Number.isFinite(taxa) ? taxa : 1)));
    if (recuperar > 0) {
      const recurso = action.drain.resource || "mp";
      const curto = { hp: "PV", mp: "PM", heroic: "PH", hpTemp: "Sobrevida" }[recurso] || recurso;
      let nota = "";
      if (recurso === "hpTemp") {
        const r = await applyTempHpToActor(actor, recuperar, { stack: false });
        nota = r.applied ? ` <span class="lig-cond-note">(${curto}: ${r.newTemp})</span>` : "";
      } else {
        const r = await applyHealingToActor(actor, recuperar, recurso);
        nota = r.applied ? ` ${privateResource(actor, `(${curto}: ${r.newValue}/${r.newMax})`, recurso)}` : "";
      }
      const comoLabel = { base: "dano base", scaling: "dano escalonado", both: "dano causado" }[modo];
      const taxaNota = taxa !== 1 ? ` <span class="lig-scale">(×${taxa})</span>` : "";
      lines.push(`<div class="lig-atk-drain">Drenou do ${comoLabel}${taxaNota}: <strong>+${recuperar}</strong> ${curto}${nota}</div>`);
    }
  }

  // ---- Efeito de movimento (teleporte/empurrar/puxar/lateral/telecinese) ----
  // Roda depois de resolvidos os alvos, pois depende de quem foi atingido.
  if (action.movement?.enabled) {
    try {
      // Sucesso GERAL da ação — decide se o conjurador chega a se mover.
      //  - sem CD fixa e sem rolagem de defesa → automático
      //  - com alvos → precisa ter acertado algum (acertou já cobre defesa+CD)
      //  - modo "em si"/"nenhum" com CD → o total precisa alcançar a CD
      const others = hits.filter((h) => !h.isSelf);
      const selfEntry = hits.find((h) => h.isSelf);
      const hasDefenseTest = !!action.canRoll && others.length > 0;
      const hasDCTest = fixedDC != null && rollsDice;
      let actionOk;
      if (!hasDefenseTest && !hasDCTest) actionOk = true;
      else if (others.length) actionOk = others.some((h) => h.acertou);
      else if (selfEntry) actionOk = selfEntry.acertou;
      else actionOk = atkTotal >= fixedDC;
      const moveLines = await executeActionMovement({
        caster: actor,
        action,
        hits,
        actionOk,
        // De qual área o tipo "para fora da área" vai expulsar quem foi
        // atingido: a que esta ação acabou de pôr no mapa, e o ponto em que
        // o gatilho viu o alvo.
        areaId,
        areaPonto,
        // Toca a animação PRESA aos tokens no instante do movimento, para que
        // ela acompanhe o deslize / vá junto no teleporte.
        onBeforeMove: () => playActionAnimation({ actor, item, action, targetActors: animTargets, attach: true }),
      });
      if (moveLines) lines.push(moveLines);
      // Se nada se moveu (falhou a CD/defesa, ou o jogador cancelou a escolha
      // do destino), a animação ainda toca — só que sem prender a ninguém.
      if (!moveLines) playActionAnimation({ actor, item, action, targetActors: animTargets });
    } catch (e) {
      console.warn("Ligeia | falha no efeito de movimento:", e);
    }
  }

  // DISSIPAÇÃO COM ESCOLHA: uma caixa só, com os efeitos de todos os alvos
  // agrupados por quem os carrega, e o limite da ação segurando a mão.
  if (removeOut.length) {
    const { pedirEfeitosParaRemover } = await import("../apps/roll-dialog.mjs");
    // O limite é o da regra; havendo mais de uma regra que pergunta, vale a
    // mais generosa (0 = sem limite).
    const limites = removeOut.map((c) => c.limite || 0);
    const limite = limites.includes(0) ? 0 : Math.max(...limites);
    const escolhidos = await pedirEfeitosParaRemover(removeOut, limite);
    const tirados = await aplicarRemocaoEscolhida(removeOut, escolhidos, actor);
    if (tirados.length) {
      lines.push(`<div class="lig-atk-fx lig-atk-dispel">Efeitos anulados: <strong>${tirados.join(", ")}</strong></div>`);
    } else if (escolhidos && escolhidos.length === 0) {
      lines.push(`<div class="lig-atk-fx muted">Nenhum efeito foi anulado.</div>`);
    }
  }

  // SUSTENTAÇÃO DOS EFEITOS POSTOS NOS ALVOS: um vínculo por EFEITO, com
  // todos os alvos que o receberam. Assim a magia que marca três inimigos
  // custa uma ação para sustentar, não três — e soltá-la limpa os três.
  if (sustainOut.length) {
    const { createSustainLink } = await import("./sustain.mjs");
    const porEfeito = new Map();
    for (const s of sustainOut) {
      const chave = `${s.label}|${s.action}`;
      if (!porEfeito.has(chave)) porEfeito.set(chave, { action: s.action, label: s.label, alvos: [] });
      porEfeito.get(chave).alvos.push({ uuid: s.targetUuid, fxId: s.fxId, name: s.targetName });
    }
    for (const g of porEfeito.values()) {
      const nomes = [...new Set(g.alvos.map((a) => a.name))];
      const emQuem = nomes.length > 2 ? `${nomes.length} alvos` : nomes.join(" e ");
      await createSustainLink(actor, {
        label: `Sustentando: ${g.label} em ${emQuem}`,
        action: g.action,
        kind: "effect",
        refs: { targets: g.alvos.map((a) => ({ uuid: a.uuid, fxId: a.fxId })) },
        source: item?.name || "",
      });
    }
  }

  // CONJURAÇÃO: a ação invoca criaturas. Acontece depois de a ação se
  // resolver — primeiro o golpe (ou a magia) acontece, depois o jogador
  // escolhe no mapa, dentro do alcance, onde cada criatura aparece.
  if (conjuracoesDaAcao(action).length) {
    try {
      const sumLines = await executarConjuracoes({
        actor, item, action, gasto: Number(gastoVar?.amount) || 0,
      });
      if (sumLines) lines.push(sumLines);
    } catch (e) {
      console.warn("Ligeia | falha na conjuração:", e);
    }
  }

  // GATILHO POR ROLAGEM: o resultado que acabou de sair pode acordar uma
  // ação à espreita — "quando a conjuração sair 12 ou menos". Acontece
  // depois de a ação se resolver, para o cartão dela vir antes.
  if (atkRoll && !action.autoTrigger) {
    try {
      const { dispararGatilhos } = await import("./roll-trigger.mjs");
      await dispararGatilhos({ actor, item, total: atkTotal, attr: atkKey, quando: "after" });
    } catch (e) {
      console.warn("Ligeia | falha nos gatilhos por rolagem:", e);
    }
  }

  // CONJURAR EQUIPAMENTO: mesma hora da conjuração de criaturas, e mesmo
  // motivo — a ação acontece primeiro, o que ela traz vem depois. Os que
  // nascem "na ficha do alvo" vão para quem a ação atingiu.
  if (conjuraEquipamento(action)) {
    try {
      const atingidos = hits.filter((h) => h.acertou).map((h) => h.actor);
      const itLines = await executarConjuracaoDeItens({
        actor, action, alvos: atingidos, gasto: Number(gastoVar?.amount) || 0,
      });
      if (itLines) lines.push(itLines);
    } catch (e) {
      console.warn("Ligeia | falha ao conjurar equipamento:", e);
    }
  }

  // USOS DO ENCANTAMENTO: a ação aconteceu (quem desistiu saiu antes), então
  // cada encantamento deste item que age nela gasta um uso — sempre, ou só
  // se ela acertou alguém. Disparo automático (aura, gatilho) não gasta,
  // como também não cobra ação. Vem antes do cartão, para ele contar.
  if (item && !action.autoTrigger) {
    try {
      const usoLines = await gastarUsosDosEncantamentos(item, action, {
        acertou: hits.some((h) => h.acertou),
      });
      if (usoLines) lines.push(usoLines);
    } catch (e) {
      console.warn("Ligeia | falha ao gastar o uso do encantamento:", e);
    }
  }

  // ---- Monta a mensagem final ----
  if (willDefend && atkRoll) {
    // Já postamos o ataque; esta 2ª mensagem traz as defesas e resultados.
    const defFlavor = `
      <div class="ligeia-roll-flavor lig-action lig-action-resolve">
        <span class="lig-act-name">${item.name} — ${action.label || "Ação"} · resultado (ataque ${atkRoll.total})</span>
        ${lines.join("")}
      </div>`;
    const msg = await ChatMessage.create({ speaker, flavor: defFlavor, rolls: defRolls, sound: CONFIG.sounds.dice, ...whisperData });
    // A cadeia roda DEPOIS da mensagem: a ação encadeada posta a dela em
    // seguida, na ordem em que as coisas aconteceram.
    await postarCadeia(await runChainActions({
      actor, item, action, hidden, preChain, hits, isCrit: !!atkRoll?.isCritSuccess,
    }));
    return { message: msg, atkTotal, atkRolled: !!atkRoll };
  }

  // Caso sem defesa: uma mensagem única com tudo.
  const flavor = `
    <div class="ligeia-roll-flavor lig-action">
      <strong>${item.name}</strong> <span class="lig-act-name">— ${action.label || "Ação"}</span>
      ${metaText}
      ${preText}
      ${actionText}
      ${costText}
      ${atkHeader}
      ${lines.join("")}
    </div>`;
  const msg = await ChatMessage.create({ speaker, flavor, rolls: [...atkRolls, ...defRolls], sound: CONFIG.sounds.dice, ...whisperData });
  await postarCadeia(await runChainActions({
    actor, item, action, hidden, preChain, hits, isCrit: !!atkRoll?.isCritSuccess,
  }));
  return { message: msg, atkTotal, atkRolled: !!atkRoll };

  /** Anuncia no chat o que a cadeia disparou, se disparou algo. */
  async function postarCadeia(texto) {
    if (!texto) return;
    await ChatMessage.create({ speaker, content: `<div class="ligeia-roll-flavor">${texto}</div>`, ...whisperData });
  }
}
