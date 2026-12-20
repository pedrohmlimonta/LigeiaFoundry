/**
 * PARA QUEM VAI O EQUIPAMENTO
 * ===========================================================================
 * Quando o Mestre pega uma coisa do chão, ele não está pegando para si: está
 * entregando. A caixa lista os tokens da cena e ele escolhe o dono.
 *
 * Jogador não vê esta caixa — o equipamento vai para a ficha dele e pronto.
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
 * @param {Array<{actor:Actor, nome:string, img:string, perto:boolean}>} candidatos
 * @param {string} nomeDoItem
 * @returns {Promise<Actor|null>} nulo se desistir
 */
export async function escolherQuemRecebe(candidatos, nomeDoItem = "o equipamento") {
  const lista = (candidatos || []).filter((c) => c?.actor);
  if (!lista.length) return null;

  const linhas = lista.map((c, i) => `
    <label class="lig-def-option">
      <input type="radio" name="quem" value="${i}" ${i === 0 ? "checked" : ""}/>
      <span class="lig-def-name">${esc(c.nome)}</span>
      ${c.perto ? '<span class="lig-def-from">ao lado</span>' : ""}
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
      window: { title: "Entregar equipamento" },
      classes: ["ligeia"],
      content,
      buttons: [
        {
          action: "ok", label: "Entregar", icon: "fa-solid fa-hand", default: true,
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
      title: "Entregar equipamento",
      content,
      buttons: {
        ok: {
          label: "Entregar",
          callback: (html) => resolve(escolher(html?.[0]?.querySelector?.("form") || html?.[0])),
        },
        no: { label: "Deixar no chão", callback: () => resolve(null) },
      },
      default: "ok",
      close: () => resolve(null),
    }).render(true);
  });
}
