/**
 * A MODAL DE UM EFEITO ESCALONADO.
 *
 * Um efeito escalonado é um efeito comum com um campo a mais: em qual FALHA
 * do alvo ele entra. Ele é editado aqui pelo MESMO partial que a ficha de
 * item usa — é por isso que tem os mesmos tipos, os mesmos alvos e os
 * mesmos campos. Não existe um segundo editor de efeitos no sistema.
 *
 * Lá fora, na ficha, a linha mostra só o resumo, a canetinha e o xis; tudo
 * o mais acontece aqui dentro.
 *
 * DUAS ARMADILHAS, as duas já pagas:
 *
 * 1. O conteúdo do DialogV2 mora dentro de um <form> dele. Um <form> dentro
 *    de outro é DESCARTADO pelo navegador ao ler o HTML — a raiz da modal é
 *    um <div> por isso. Era o que deixava os botões sem ninguém escutando.
 * 2. Os ouvintes ficam na RAIZ do diálogo, por delegação. O miolo é
 *    redesenhado quando o tipo muda (o seletor de alvo depende dele), e
 *    ouvintes presos ao miolo morreriam no primeiro redesenho.
 */

import { enriquecerEfeitos, contextoDoEditor, conjuntosDeAlvo } from "../helpers/effect-ui.mjs";
import { dialogoAntigo } from "../helpers/compat.mjs";

const TEMPLATE = "systems/ligeia-rpg/templates/apps/escalonamento.hbs";
/** Campos cuja mudança obriga a redesenhar (mudam o resto do formulário). */
const REDESENHA = /\.(type|lightDark|conditional\.(enabled|kind))$/;

/** Um efeito escalonado vazio, do jeito que o esquema espera. */
export function efeitoEscalonadoNovo() {
  return { type: "bonus", target: "all", value: "0", enabled: true, label: "", failure: "1" };
}

function renderizar() {
  return foundry.applications?.handlebars?.renderTemplate || globalThis.renderTemplate;
}

/**
 * Lê os campos da modal de volta para um efeito.
 *
 * Lê os elementos um a um em vez de usar FormDataExtended: aqui não há um
 * <form> próprio (ver o topo), e percorrer os elementos ainda acerta a
 * caixa DESMARCADA, que no FormData simplesmente não apareceria — era como
 * "ligado" voltava sempre verdadeiro.
 *
 * @param {HTMLElement} caixa O div .lig-escalonamento.
 * @returns {object|null} O efeito, ou null se não achou os campos.
 */
export function lerCampos(caixa) {
  const campos = caixa?.querySelectorAll?.("input[name], select[name], textarea[name]");
  if (!campos?.length) return null;
  const plano = {};
  for (const el of campos) {
    // O "item não encantável" do partial é da ficha de item, não do efeito.
    if (el.name.startsWith("system.")) continue;
    plano[el.name] = el.type === "checkbox" ? el.checked : el.value;
  }
  const arvore = foundry.utils.expandObject(plano);
  const efeito = arvore.fx?.["0"];
  if (!efeito) return null;
  // Pelo menos 1: um efeito na "falha 0" nunca entraria.
  efeito.failure = String(Math.max(1, parseInt(efeito.failure, 10) || 1));
  return efeito;
}

/**
 * Abre a modal para editar um efeito escalonado.
 *
 * @param {object} efeito O efeito a editar (não é alterado).
 * @param {object} [opts]
 * @param {string} [opts.titulo] Título da janela.
 * @returns {Promise<object|null>} O efeito editado, ou null se cancelou.
 */
export async function editarEfeitoEscalonado(efeito, { titulo = "Efeito escalonado" } = {}) {
  const render = renderizar();
  if (typeof render !== "function") {
    ui.notifications?.error("Ligeia | não encontrei como desenhar a modal do escalonamento.");
    return null;
  }

  // O que está na tela agora. Antes de redesenhar, os campos são lidos para
  // cá — senão o que foi digitado até ali se perderia.
  let atual = foundry.utils.deepClone(efeito || efeitoEscalonadoNovo());

  const T = conjuntosDeAlvo();
  const desenhar = () => render(TEMPLATE, {
    efeito: atual,
    // Uma lista de um só, sempre aberta: a modal É a linha aberta.
    effects: enriquecerEfeitos([atual], T),
    ...contextoDoEditor(),
    // O nível B/A/E é coisa de habilidade; aqui não se aplica.
    showEffectLevel: false,
  });

  const conteudo = await desenhar();
  const caixaDe = (raiz) => raiz?.querySelector?.(".lig-escalonamento");

  const redesenhar = async (raiz) => {
    const velha = caixaDe(raiz);
    if (!velha) return;
    const molde = document.createElement("div");
    molde.innerHTML = await desenhar();
    const nova = molde.firstElementChild;
    if (nova) velha.replaceWith(nova);
  };

  /** Ouvintes na raiz do diálogo, por delegação: sobrevivem ao redesenho. */
  const ligar = (raiz) => {
    if (!raiz || raiz.dataset.ligEscLigado === "1") return;
    raiz.dataset.ligEscLigado = "1";
    raiz.addEventListener("change", async (ev) => {
      const alvo = ev.target;
      if (!alvo?.name || !REDESENHA.test(alvo.name)) return;
      if (!caixaDe(raiz)?.contains(alvo)) return;
      const lido = lerCampos(caixaDe(raiz));
      if (lido) atual = lido;
      await redesenhar(raiz);
    });
  };

  const DV2 = globalThis.foundry?.applications?.api?.DialogV2;
  if (DV2?.wait) {
    const r = await DV2.wait({
      // As classes da ficha: é delas que vêm o fundo, as cores e o
      // espaçamento dos campos. A modal não tem tema próprio — segue o
      // mesmo CSS, para não divergir quando a ficha mudar.
      classes: ["ligeia", "sheet", "lig-dialogo-esc"],
      // resizable: a alça no canto, a mesma das fichas. A altura é um
      // NÚMERO de propósito: com "auto" a janela encolhe de volta ao
      // tamanho do conteúdo assim que a alça é solta.
      window: { title: titulo, icon: "fa-solid fa-stairs", resizable: true },
      position: { width: 860, height: 460 },
      content: conteudo,
      buttons: [
        {
          action: "salvar", label: "Salvar", icon: "fa-solid fa-check", default: true,
          callback: (ev, botao, dialogo) => {
            const raiz = dialogo?.element || botao?.closest?.(".application");
            return lerCampos(caixaDe(raiz));
          },
        },
        { action: "cancelar", label: "Cancelar", icon: "fa-solid fa-xmark" },
      ],
      render: (ev, dialogo) => ligar(dialogo?.element),
      rejectClose: false,
      submit: (resultado) => resultado,
    });
    return r && typeof r === "object" ? r : null;
  }

  // Rede de segurança para uma build sem DialogV2.
  const Antigo = dialogoAntigo();
  if (!Antigo) {
    ui.notifications?.error("Ligeia | não encontrei como abrir a modal do escalonamento.");
    return null;
  }
  return new Promise((resolve) => {
    let respondido = false;
    const responder = (v) => { if (!respondido) { respondido = true; resolve(v); } };
    new Antigo({
      title: titulo,
      content: conteudo,
      buttons: {
        salvar: {
          label: "Salvar",
          callback: (jq) => responder(lerCampos(caixaDe(jq?.[0] || jq))),
        },
        cancelar: { label: "Cancelar", callback: () => responder(null) },
      },
      default: "salvar",
      close: () => responder(null),
      render: (jq) => ligar(jq?.[0] || jq),
    }, { classes: ["ligeia", "sheet", "lig-dialogo-esc"], resizable: true, width: 860, height: 460 }).render(true);
  });
}
