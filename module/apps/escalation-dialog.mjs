/**
 * A MODAL DE UM DEGRAU DE ESCALONAMENTO.
 *
 * Um degrau é um pacote: nome, em qual falha entra e uma lista de efeitos.
 * Os efeitos são editados aqui pelo MESMO partial que a ficha de item usa,
 * e é por isso que eles têm os mesmos tipos, os mesmos alvos e os mesmos
 * campos — não existe um segundo editor de efeitos no sistema.
 *
 * A linha do degrau, lá fora, mostra só o nome, a canetinha e o xis; tudo
 * o mais acontece aqui dentro.
 */

import { enriquecerEfeitos, contextoDoEditor, conjuntosDeAlvo } from "../helpers/effect-ui.mjs";
import { dialogoAntigo } from "../helpers/compat.mjs";

const TEMPLATE = "systems/ligeia-rpg/templates/apps/escalonamento.hbs";

/** Um degrau vazio, do jeito que o esquema espera. */
export function degrauNovo() {
  return { label: "Escalonamento", enabled: true, failure: "1", effects: [] };
}

/** Um efeito vazio, do jeito que o esquema espera. */
function efeitoNovo() {
  return { type: "bonus", target: "all", value: "0", enabled: true, label: "" };
}

function renderizar() {
  return foundry.applications?.handlebars?.renderTemplate || globalThis.renderTemplate;
}

/**
 * Lê o formulário da modal de volta para um degrau.
 *
 * O formulário é plano ("effects.0.type"); `expandObject` o devolve em
 * árvore, e os índices viram um objeto que precisa virar lista de novo.
 */
function lerFormulario(form) {
  const dados = new foundry.applications.ux.FormDataExtended(form).object;
  const arvore = foundry.utils.expandObject(dados);
  const efeitos = arvore.effects || {};
  return {
    label: String(arvore.label ?? "").trim() || "Escalonamento",
    // Pelo menos 1: um degrau na "falha 0" nunca entraria.
    failure: String(Math.max(1, parseInt(arvore.failure, 10) || 1)),
    enabled: arvore.enabled !== false,
    effects: Object.keys(efeitos)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => efeitos[k])
      .filter(Boolean),
  };
}

/**
 * Abre a modal para editar um degrau.
 *
 * @param {object} degrau O degrau a editar (não é alterado).
 * @param {object} [opts]
 * @param {string} [opts.titulo] Título da janela.
 * @returns {Promise<object|null>} O degrau editado, ou null se cancelou.
 */
export async function editarDegrau(degrau, { titulo = "Degrau de escalonamento" } = {}) {
  const render = renderizar();
  if (typeof render !== "function") {
    ui.notifications?.error("Ligeia | não encontrei como desenhar a modal do escalonamento.");
    return null;
  }

  // Estado vivo da modal: o que está na tela agora. Cada adição, remoção ou
  // troca de tipo lê o formulário para cá antes de redesenhar, senão o que
  // foi digitado até então se perderia.
  let atual = foundry.utils.deepClone(degrau || degrauNovo());
  if (!Array.isArray(atual.effects)) atual.effects = [];

  const T = conjuntosDeAlvo();
  const html = async () => render(TEMPLATE, {
    degrau: atual,
    effects: enriquecerEfeitos(atual.effects, T),
    ...contextoDoEditor(),
    // O nível B/A/E é coisa de habilidade; aqui não se aplica.
    showEffectLevel: false,
  });

  const conteudo = await html();

  const ligar = (elemento) => {
    const form = elemento.querySelector("form.lig-escalonamento");
    if (!form) return;

    const redesenhar = async () => {
      atual = lerFormulario(form);
      const novo = await html();
      // Troca só o miolo: a janela e os botões ficam onde estão.
      const pai = form.parentElement;
      const molde = document.createElement("div");
      molde.innerHTML = novo;
      pai.replaceChild(molde.firstElementChild, form);
      ligar(elemento);
    };

    form.querySelector('[data-action="addEscEffect"]')?.addEventListener("click", async (ev) => {
      ev.preventDefault();
      atual = lerFormulario(form);
      atual.effects.push(efeitoNovo());
      const novo = await render(TEMPLATE, {
        degrau: atual, effects: enriquecerEfeitos(atual.effects, T),
        ...contextoDoEditor(), showEffectLevel: false,
      });
      const pai = form.parentElement;
      const molde = document.createElement("div");
      molde.innerHTML = novo;
      pai.replaceChild(molde.firstElementChild, form);
      ligar(elemento);
    });

    for (const btn of form.querySelectorAll('[data-action="removeEscEffect"]')) {
      btn.addEventListener("click", async (ev) => {
        ev.preventDefault();
        const i = Number(ev.currentTarget.closest("[data-index]")?.dataset.index);
        atual = lerFormulario(form);
        if (Number.isInteger(i)) atual.effects.splice(i, 1);
        await redesenhar();
      });
    }

    // O seletor de alvo depende do TIPO: trocar o tipo troca a lista.
    for (const sel of form.querySelectorAll('select[name$=".type"]')) {
      sel.addEventListener("change", () => { redesenhar(); });
    }
    // A animação da luz também muda quando a linha vira escuridão.
    for (const cx of form.querySelectorAll('input[name$=".lightDark"]')) {
      cx.addEventListener("change", () => { redesenhar(); });
    }
  };

  const DV2 = globalThis.foundry?.applications?.api?.DialogV2;
  if (DV2?.wait) {
    return DV2.wait({
      window: { title: titulo, icon: "fa-solid fa-stairs" },
      position: { width: 760 },
      content: conteudo,
      buttons: [
        {
          action: "salvar", label: "Salvar", icon: "fa-solid fa-check", default: true,
          callback: (ev, botao, dialogo) => {
            const form = (dialogo?.element || botao?.form?.ownerDocument)?.querySelector?.("form.lig-escalonamento");
            return form ? lerFormulario(form) : null;
          },
        },
        { action: "cancelar", label: "Cancelar", icon: "fa-solid fa-xmark" },
      ],
      render: (ev, dialogo) => ligar(dialogo.element),
      rejectClose: false,
      submit: (r) => r,
    }).then((r) => (r && typeof r === "object" ? r : null));
  }

  // Rede de segurança para uma build sem DialogV2.
  const Antigo = dialogoAntigo();
  if (!Antigo) {
    ui.notifications?.error("Ligeia | não encontrei como abrir a modal do escalonamento.");
    return null;
  }
  return new Promise((resolve) => {
    const d = new Antigo({
      title: titulo,
      content: conteudo,
      buttons: {
        salvar: {
          label: "Salvar",
          callback: (jq) => {
            const raiz = jq?.[0] || jq;
            const form = raiz?.querySelector?.("form.lig-escalonamento");
            resolve(form ? lerFormulario(form) : null);
          },
        },
        cancelar: { label: "Cancelar", callback: () => resolve(null) },
      },
      default: "salvar",
      close: () => resolve(null),
      render: (jq) => ligar(jq?.[0] || jq),
    });
    d.render(true);
  });
}
