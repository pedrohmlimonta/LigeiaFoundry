/**
 * PARA QUEM VAI O EQUIPAMENTO
 * ===========================================================================
 * Quando o Mestre pega uma coisa do chão, ele não está pegando para si: está
 * entregando. A caixa lista as fichas AO LADO do equipamento e ele escolhe.
 *
 * O jogador só vê esta caixa quando tem mais de uma ficha sua ao lado; com
 * uma só, o equipamento vai para ela e pronto.
 */

/** Escapa texto que vai para dentro do HTML da caixa. */
import { dialogoAntigo } from "../helpers/compat.mjs";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/**
 * Pergunta para quem vai o equipamento.
 *
 * @param {Array<{actor:Actor, nome:string}>} candidatos  as fichas ao lado
 * @param {string} nomeDoItem
 * @param {object} [textos]
 * @param {string} [textos.titulo="Entregar equipamento"]
 * @param {string} [textos.botao="Entregar"]
 * @returns {Promise<Actor|null>} nulo se desistir
 */
export async function escolherQuemRecebe(candidatos, nomeDoItem = "o equipamento",
  { titulo = "Entregar equipamento", botao = "Entregar" } = {}) {
  const lista = (candidatos || []).filter((c) => c?.actor);
  if (!lista.length) return null;

  const linhas = lista.map((c, i) => `
    <label class="lig-def-option">
      <input type="radio" name="quem" value="${i}" ${i === 0 ? "checked" : ""}/>
      <span class="lig-def-name">${esc(c.nome)}</span>
    </label>`).join("");

  const content = `
    <div class="lig-def-dialog">
      <p class="lig-def-hint">Para quem vai <strong>${esc(nomeDoItem)}</strong>?</p>
      <div class="lig-def-options">${linhas}</div>
    </div>`;

  const escolher = (form) => {
    const v = form?.elements?.quem;
    const i = Number(v ? (v.value ?? -1) : -1);
    return lista[i]?.actor || null;
  };

  const DV2 = globalThis.foundry?.applications?.api?.DialogV2;
  if (DV2?.wait) {
    const out = await DV2.wait({
      window: { title: titulo },
      classes: ["ligeia"],
      content,
      buttons: [
        {
          action: "ok", label: botao, icon: "fa-solid fa-hand", default: true,
          callback: (event, button) => ({ actor: escolher(button.form) }),
        },
        { action: "no", label: "Deixar no chão", icon: "fa-solid fa-xmark", callback: () => ({ actor: null }) },
      ],
      rejectClose: false,
      close: () => ({ actor: null }),
    }).catch(() => null);
    return out?.actor || null;
  }

  // Rede de segurança para uma build sem DialogV2 (pelo namespace: o global
  // avisa e some no V16). Sem caixa, o equipamento fica no chão.
  const DialogAntigo = dialogoAntigo();
  if (!DialogAntigo) return null;
  return new Promise((resolve) => {
    new DialogAntigo({
      title: titulo,
      content,
      buttons: {
        ok: {
          label: botao,
          callback: (html) => resolve(escolher(html?.[0]?.querySelector?.("form") || html?.[0])),
        },
        no: { label: "Deixar no chão", callback: () => resolve(null) },
      },
      default: "ok",
      close: () => resolve(null),
    }).render(true);
  });
}
