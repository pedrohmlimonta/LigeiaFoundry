/**
 * A PERGUNTA DA REAÇÃO DE DEFESA
 * ===========================================================================
 * Abre na tela de quem controla o alvo, no instante em que o ataque chega:
 * "fulano está te atacando com tanto — quer gastar sua reação?"
 *
 * A caixa lista as reações de defesa disponíveis e diz, em cada uma, o que
 * ela muda: com que atributo a defesa passa a ser rolada e se essa mesma
 * rolagem também dispara os efeitos da reação. Não escolher nada é defender
 * normalmente — e é o que acontece também se a caixa for fechada ou se o
 * tempo acabar, porque ninguém deve perder a defesa por não ter visto a
 * pergunta a tempo.
 */

/** Escapa texto que vai para dentro do HTML da caixa. */
import { dialogoAntigo } from "../helpers/compat.mjs";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/** O nome do atributo da rolagem, como a pessoa o conhece. */
function nomeDoAtributo(key) {
  const cfg = globalThis.CONFIG?.LIGEIA || {};
  if (!key) return "";
  return cfg.attributes?.[key] || cfg.defenseAttrs?.[key]
    || cfg.secondaryAttributes?.[key] || key;
}

/** Monta o corpo da caixa. */
function buildContent(opts) {
  const { atacante, ataque, reacoes, defesaPadrao } = opts;
  const linhas = reacoes.map((r, i) => {
    const notas = [];
    if (r.kind === "trigger") notas.push("acontece antes da defesa, sem mudá-la");
    if (r.rollAttr) notas.push(`defende com <strong>${esc(nomeDoAtributo(r.rollAttr))}</strong>`);
    else if (r.kind !== "trigger") notas.push("defende como de costume");
    if (r.triggers) notas.push("a mesma rolagem dispara os efeitos");
    const nota = notas.length ? `<div class="lig-def-note">${notas.join(" · ")}</div>` : "";
    return `
      <label class="lig-def-option">
        <input type="radio" name="escolha" value="${i}"/>
        <span class="lig-def-name">${esc(r.label)}</span>
        <span class="lig-def-from">${esc(r.itemName)}</span>
        ${nota}
      </label>`;
  }).join("");

  const quem = atacante ? esc(atacante) : "Alguém";
  const origem = opts.magia === true ? " com uma <strong>magia</strong>"
    : opts.magia === false ? "" : "";
  const valor = Number.isFinite(Number(ataque))
    ? `<strong>${Number(ataque)}</strong>`
    : "um ataque";
  const padrao = defesaPadrao
    ? `Sem reação, você defende com <strong>${esc(defesaPadrao)}</strong>.`
    : "";

  return `
    <div class="lig-def-dialog">
      <p class="lig-def-hint">${quem} está te atacando${origem} com ${valor}. ${padrao}</p>
      <div class="lig-def-options">
        <label class="lig-def-option">
          <input type="radio" name="escolha" value="" checked/>
          <span class="lig-def-name">Defender normalmente</span>
          <div class="lig-def-note">não gasta reação</div>
        </label>
        ${linhas}
      </div>
      <p class="lig-def-foot">Usar uma reação de defesa gasta a sua reação do turno.</p>
    </div>`;
}

/**
 * Pergunta qual reação de defesa usar.
 *
 * @param {Actor} actor  quem está sendo atacado
 * @param {object} opts  {atacante, ataque, reacoes, defesaPadrao}
 * @returns {Promise<{itemId:string, index:number}|null>} null = defesa comum
 */
export async function promptDefenseReaction(actor, opts = {}) {
  const reacoes = Array.isArray(opts.reacoes) ? opts.reacoes : [];
  if (!reacoes.length) return null;

  const content = buildContent({ ...opts, reacoes });
  const escolher = (form) => {
    const v = form?.elements?.escolha;
    const bruto = v ? (v.value ?? "") : "";
    if (bruto === "" || bruto == null) return null;
    const r = reacoes[Number(bruto)];
    return r ? { itemId: r.itemId, index: r.index } : null;
  };

  const title = `${actor?.name || "Defesa"} — Reação de defesa`;
  const DV2 = globalThis.foundry?.applications?.api?.DialogV2;
  if (DV2?.wait) {
    const out = await DV2.wait({
      window: { title },
      classes: ["ligeia", "lig-def-dialog-window"],
      content,
      buttons: [
        {
          action: "ok", label: "Confirmar", icon: "fas fa-shield-halved", default: true,
          callback: (event, button) => escolher(button.form) ?? { nenhuma: true },
        },
        { action: "normal", label: "Defender normalmente", icon: "fas fa-times", callback: () => ({ nenhuma: true }) },
      ],
      rejectClose: false,
      close: () => ({ nenhuma: true }),
    }).catch(() => null);
    if (!out || out.nenhuma) return null;
    return out;
  }

  // Rede de segurança para uma build sem DialogV2: a caixa do ApplicationV1,
  // alcançada pelo namespace (o global avisa no console e some no V16). Sem
  // ela, defende normalmente, que é o que fechar a caixa também faz.
  const DialogAntigo = dialogoAntigo();
  if (!DialogAntigo) return null;
  return new Promise((resolve) => {
    new DialogAntigo({
      title,
      content,
      buttons: {
        ok: {
          label: "Confirmar",
          callback: (html) => resolve(escolher(html?.[0]?.querySelector?.("form") || html?.[0])),
        },
        normal: { label: "Defender normalmente", callback: () => resolve(null) },
      },
      default: "ok",
      close: () => resolve(null),
    }).render(true);
  });
}
