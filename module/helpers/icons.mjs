/**
 * ÍCONES DO SISTEMA
 *
 * Vêm do Font Awesome que o Foundry já traz — nada de emoji, que cada
 * computador pinta de um jeito. Nas fichas, nos itens e no chat são dourados:
 * a cor é da classe .lig-ico (styles/ligeia.css), e nas telas o mesmo <i>
 * está escrito direto no .hbs. Os dos menus (topo das janelas e HUD) são
 * brancos e não usam esta classe.
 */

/**
 * O HTML de um ícone, para os textos montados em código (cartões do chat).
 * @param {string} nome  o nome no Font Awesome, sem o "fa-" ("xmark", "star"...)
 * @returns {string}
 */
export function icone(nome) {
  return `<i class="fa-solid fa-${nome} lig-ico" inert></i>`;
}
