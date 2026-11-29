/**
 * MOEDAS — a bolsa do personagem e o preço das coisas
 * ===========================================================================
 * Quatro peças, cada uma valendo dez da seguinte:
 *
 *   1 platina = 10 ouro = 100 prata = 1000 cobre
 *
 * Toda a conta acontece em COBRE, a menor unidade: somar, comparar e cobrar
 * em moedas misturadas é fonte de erro, e com um inteiro só não há como
 * errar. A bolsa volta a ser moedas na hora de mostrar e de gravar.
 *
 * TROCO: pagar 5 de prata com uma peça de ouro deixa 5 de prata na bolsa,
 * não "uma peça de ouro a menos e nada em prata". É por isso que a cobrança
 * desmonta a bolsa inteira em cobre e a remonta depois — o troco sai de
 * graça, sem ninguém precisar trocar moeda à mão.
 */

/** As quatro peças, da maior para a menor, com o que cada uma vale em cobre. */
export const COIN_KINDS = ["platina", "ouro", "prata", "cobre"];

/** Quanto cada peça vale em COBRE. */
export const COIN_VALUE = { platina: 1000, ouro: 100, prata: 10, cobre: 1 };

/** O nome de cada peça, no singular e no plural, e a abreviação da ficha. */
export const COIN_LABELS = {
  platina: { one: "Peça de Platina", many: "Peças de Platina", abbr: "PL" },
  ouro: { one: "Peça de Ouro", many: "Peças de Ouro", abbr: "PO" },
  prata: { one: "Peça de Prata", many: "Peças de Prata", abbr: "PP" },
  cobre: { one: "Peça de Cobre", many: "Peças de Cobre", abbr: "PC" },
};

/**
 * Quanto um punhado de moedas vale em cobre.
 *
 * @param {object} moedas  {platina, ouro, prata, cobre} — faltando, vale 0
 * @returns {number} o valor em cobre, nunca negativo
 */
export function toCopper(moedas) {
  let total = 0;
  for (const k of COIN_KINDS) {
    const n = Math.floor(Number(moedas?.[k]) || 0);
    if (n > 0) total += n * COIN_VALUE[k];
  }
  return total;
}

/**
 * O caminho de volta: um valor em cobre vira o menor número de moedas.
 *
 * É o que dá o troco. 1234 de cobre saem como 1 platina, 2 ouro, 3 prata e
 * 4 cobre — e não como 1234 peças de cobre.
 *
 * @param {number} cobre
 * @returns {{platina:number, ouro:number, prata:number, cobre:number}}
 */
export function fromCopper(cobre) {
  let resto = Math.max(0, Math.floor(Number(cobre) || 0));
  const out = { platina: 0, ouro: 0, prata: 0, cobre: 0 };
  for (const k of COIN_KINDS) {
    out[k] = Math.floor(resto / COIN_VALUE[k]);
    resto -= out[k] * COIN_VALUE[k];
  }
  return out;
}

/**
 * As moedas em palavras, da maior para a menor, só as que existem.
 *
 * @param {object} moedas
 * @param {{zero?: string}} opts  o que dizer quando não há nada
 * @returns {string} ex.: "2 PO, 5 PP"
 */
export function coinLabel(moedas, { zero = "—" } = {}) {
  const partes = [];
  for (const k of COIN_KINDS) {
    const n = Math.floor(Number(moedas?.[k]) || 0);
    if (n > 0) partes.push(`${n} ${COIN_LABELS[k].abbr}`);
  }
  return partes.length ? partes.join(", ") : zero;
}

/** O mesmo, a partir de um valor em cobre. */
export function copperLabel(cobre, opts = {}) {
  return coinLabel(fromCopper(cobre), opts);
}

/**
 * O preço de um equipamento, em cobre, já multiplicado pela quantidade.
 *
 * CUSTO ZERO É UM PREÇO: um equipamento de graça existe, e não é o mesmo
 * que um equipamento sem preço definido. As duas situações dão 0 aqui, e
 * quem cobra simplesmente não cobra nada — sem aviso, sem caixa.
 *
 * @param {Item} item  item do tipo "equipamento"
 * @param {number|null} qty  quantas unidades (null = a do próprio item)
 * @returns {number} em cobre
 */
export function itemPriceInCopper(item, qty = null) {
  const unidade = toCopper(item?.system?.cost);
  if (unidade <= 0) return 0;
  const quantas = qty === null ? Math.max(1, Math.floor(Number(item?.system?.qty) || 1)) : Math.max(0, Math.floor(qty));
  return unidade * quantas;
}

/**
 * Tira um valor da bolsa, dando o troco.
 *
 * Não deixa a bolsa negativa: sem dinheiro suficiente, nada sai e quem
 * chamou decide o que fazer (ver _onDrop na ficha, que avisa e deixa o
 * equipamento entrar sem cobrar).
 *
 * @param {object} bolsa  {platina, ouro, prata, cobre}
 * @param {number} cobre  quanto cobrar, em cobre
 * @returns {{ok:boolean, coins:object, faltam:number, antes:number, depois:number}}
 */
export function spendCopper(bolsa, cobre) {
  const tinha = toCopper(bolsa);
  const preco = Math.max(0, Math.floor(Number(cobre) || 0));
  if (preco > tinha) {
    return { ok: false, coins: fromCopper(tinha), faltam: preco - tinha, antes: tinha, depois: tinha };
  }
  return { ok: true, coins: fromCopper(tinha - preco), faltam: 0, antes: tinha, depois: tinha - preco };
}

/**
 * Põe um valor na bolsa (vender algo, receber a paga, devolver um troco).
 *
 * @param {object} bolsa
 * @param {number} cobre
 * @returns {object} a bolsa nova
 */
export function gainCopper(bolsa, cobre) {
  return fromCopper(toCopper(bolsa) + Math.max(0, Math.floor(Number(cobre) || 0)));
}

/**
 * A bolsa pronta para a ficha: cada peça com o rótulo e a abreviação, mais
 * o total em cobre e o resumo em palavras.
 *
 * @param {Actor} actor
 * @returns {{entries:Array, total:number, label:string}}
 */
export function purseOf(actor) {
  const bolsa = actor?.system?.coins || {};
  const entries = COIN_KINDS.map((k) => ({
    key: k,
    value: Math.floor(Number(bolsa[k]) || 0),
    abbr: COIN_LABELS[k].abbr,
    label: COIN_LABELS[k].many,
    worth: COIN_VALUE[k],
  }));
  const total = toCopper(bolsa);
  return { entries, total, label: coinLabel(bolsa, { zero: "sem moeda" }) };
}
