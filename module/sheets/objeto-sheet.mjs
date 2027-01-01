/**
 * A FICHA DE UM EQUIPAMENTO NO CHÃO É A FICHA DO EQUIPAMENTO
 * ===========================================================================
 * Por baixo do token no mapa há uma ficha avulsa do tipo "objeto" — é ela
 * que deixa o equipamento ser alvo, tomar dano, ser empurrado e quebrar (ver
 * helpers/ground-items.mjs). Mas quem abre o que está no chão quer ver o
 * EQUIPAMENTO, e igualzinho a como ele aparece na ficha de um personagem —
 * não uma ficha de criatura com atributos, PV e perícias.
 *
 * Então abrir a ficha do objeto (duplo clique no token, a barra lateral, o
 * HUD) abre a ficha do equipamento que ele carrega: a mesma dos equipamentos.
 * O que se muda ali muda o equipamento que está no chão — e é ele que vai
 * para a mão de quem o pegar. Nome e imagem mudados ali acompanham no token.
 */

import { equipmentOf } from "../helpers/ground-items.mjs";

const ActorSheetBase = foundry.applications.sheets.ActorSheetV2;

export class LigeiaObjetoSheet extends ActorSheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["ligeia", "sheet", "actor", "objeto"],
  };

  /** O equipamento que esta ficha carrega — é a ficha dele que abre. */
  get equipamento() {
    return equipmentOf(this.document);
  }

  /**
   * Abrir a ficha do objeto abre a do equipamento. Quando o Foundry só pede
   * para redesenhar o que já está aberto (render sem "force"), vale o mesmo:
   * a ficha do equipamento se redesenha se estiver na tela, e nada se abre.
   */
  async render(options = {}, _options = {}) {
    const opts = typeof options === "boolean"
      ? { ...(_options || {}), force: options }
      : { ...(options || {}) };
    const eq = this.equipamento;
    if (eq?.sheet) {
      await eq.sheet.render({ ...opts, force: !!opts.force });
      return this;
    }
    if (opts.force) {
      globalThis.ui?.notifications?.warn(`${this.document?.name || "Objeto"}: não há mais equipamento neste objeto no chão.`);
    }
    return this;
  }
}
