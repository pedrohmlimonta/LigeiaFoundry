/**
 * A FICHA EM PDF, NO LAYOUT DO LIVRO.
 *
 * O que sai daqui é a lista de habilidades do personagem — cada uma com as
 * suas listas, o seu pré-requisito e a descrição de cada nível — montada
 * como a Sessão 9 do Livro de Regras monta as dela: nome em versalete
 * vermelho-escuro com um fio embaixo, faixas claras alternadas para cada
 * parte, duas colunas justificadas em papel creme. A diferença é que a ficha
 * mostra só os níveis que o personagem DE FATO tem, e diz qual é o mais alto
 * deles logo abaixo do nome.
 *
 * COMO O PDF NASCE. Pelo próprio navegador: o botão abre uma janela com o
 * documento pronto e chama a impressão, e quem salva como PDF é o "Salvar
 * como PDF" do diálogo. É de propósito. A alternativa seria embutir uma
 * biblioteca de PDF no sistema e reescrever à mão a quebra de linha, a
 * justificação e a métrica das fontes — muito código novo para um resultado
 * tipograficamente pior do que o que o navegador já faz de graça.
 *
 * Os fundos das faixas pedem "gráficos de plano de fundo" ligados no diálogo
 * de impressão. Por isso cada faixa tem TAMBÉM um fio à esquerda: com os
 * fundos desligados o documento perde a cor, não a estrutura.
 */

import { LEVEL_LABELS, LEVEL_STEPS, baseSkillCost } from "./xp.mjs";

/** As cores tiradas das páginas do livro. */
const PAPEL = "#f0ece4";
const TINTA = "#1c1a18";
const VINHO = "#7b2d26";
const FAIXA_A = "#ddd6cd";
const FAIXA_B = "#e9e4dc";
const FIO = "#8a7a6a";

/** Escapa texto para dentro do HTML. */
export function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * A descrição de um nível, pronta para o papel.
 *
 * O texto é escrito pelo dono do mundo no editor da habilidade, então o HTML
 * dele vale; o que sai são as coisas que não fazem sentido no papel (script,
 * estilo) e o clique dos links, que viram texto comum.
 */
export function descricaoHtml(bruto) {
  let html = String(bruto ?? "").trim();
  if (!html) return "";
  html = html.replace(/<\s*(script|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
  html = html.replace(/<\s*a\b[^>]*>/gi, "<span>").replace(/<\s*\/\s*a\s*>/gi, "</span>");
  return html;
}

/** Os níveis que o personagem tem de fato, do básico até o adquirido. */
export function niveisAdquiridos(nivel) {
  const ate = LEVEL_STEPS.indexOf(nivel || "B");
  return LEVEL_STEPS.slice(0, (ate < 0 ? 0 : ate) + 1);
}

/** A descrição gravada para cada nível. */
const CAMPO_DESC = { B: "descBasic", A: "descAdvanced", E: "descSpecial" };

/**
 * O bloco de UMA habilidade.
 *
 * As faixas alternam de tom na ordem em que aparecem, como no livro, e o
 * nível adquirido vem logo abaixo do nome porque é a informação que esta
 * folha tem e o livro não.
 */
export function blocoDeHabilidade(item, { custo = baseSkillCost } = {}) {
  const sys = item?.system || {};
  const nome = item?.name || "Habilidade";
  const prereq = String(sys.prereq || "").trim() || "–";
  const niveis = niveisAdquiridos(sys.level);
  const adquirido = LEVEL_LABELS[niveis[niveis.length - 1]] || "Básico";

  const faixas = [];
  const listas = String(sys.lists || "").trim();
  if (listas) faixas.push({ rotulo: "Listas", corpo: `<p>${esc(listas)}</p>` });
  const ativacao = String(sys.activation || "").trim();
  if (ativacao) faixas.push({ rotulo: "Ativação", corpo: `<p>${esc(ativacao)}</p>` });

  for (const lv of niveis) {
    const desc = descricaoHtml(sys[CAMPO_DESC[lv]]);
    let pontos = "";
    try {
      const n = custo(item, lv);
      if (Number.isFinite(n)) pontos = ` (${n} ponto${n === 1 ? "" : "s"})`;
    } catch (e) { /* sem custo legível: fica só o nome do nível */ }
    faixas.push({
      rotulo: `${LEVEL_LABELS[lv]}${pontos}`,
      corpo: desc || "<p><em>Sem descrição.</em></p>",
    });
  }

  const linhas = faixas.map((f, i) => `
      <div class="lig-faixa ${i % 2 ? "par" : "impar"}">
        <b>${esc(f.rotulo)}</b>
        <div class="lig-corpo">${f.corpo}</div>
      </div>`).join("");

  return `
    <article class="lig-hab">
      <header class="lig-hab-topo">
        <span class="lig-hab-nome">${esc(nome)}</span>
        <span class="lig-hab-prereq">${esc(prereq)}</span>
      </header>
      <div class="lig-hab-nivel">Nível adquirido: ${esc(adquirido)}</div>
      ${linhas}
    </article>`;
}

/** A linha de identidade: o que o personagem é. */
function identidade(actor) {
  const porTipo = (t) => (actor?.items || [])
    .filter((i) => i.type === t).map((i) => i.name).filter(Boolean);
  const partes = [];
  const nivel = Number(actor?.system?.details?.level);
  if (Number.isFinite(nivel) && nivel > 0) partes.push(`Nível ${nivel}`);
  for (const t of ["raca", "heranca", "vocacao", "carreira", "organizacao"]) {
    partes.push(...porTipo(t));
  }
  return partes;
}

/** A linha de atributos, quando houver o que mostrar. */
function atributos(actor) {
  const rotulos = globalThis.CONFIG?.LIGEIA?.attributes || {
    forca: "Força", agilidade: "Agilidade", vigor: "Vigor",
    mente: "Mente", percepcao: "Percepção",
  };
  const attrs = actor?.system?.attributes || {};
  const out = [];
  for (const [chave, rotulo] of Object.entries(rotulos)) {
    const v = attrs[chave]?.total ?? attrs[chave]?.value;
    if (Number.isFinite(Number(v))) out.push(`${rotulo} ${Number(v)}`);
  }
  return out;
}

/** O estilo do documento — o papel, a tinta e as faixas do livro. */
export function estiloDoLivro() {
  return `
    @page { size: A4; margin: 16mm 14mm 14mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      background: ${PAPEL};
      color: ${TINTA};
      font-family: "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif;
      font-size: 10pt;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    /* O creme precisa cobrir a FOLHA INTEIRA, e não só a mancha de texto:
       um elemento fixo se repete em cada página impressa, enquanto o fundo
       do body para na margem da página. */
    .lig-fundo { position: fixed; inset: 0; background: ${PAPEL}; z-index: -1; }
    .lig-folha { max-width: 190mm; margin: 0 auto; padding: 10mm 6mm 16mm; }
    .lig-topo { text-align: center; margin: 0 0 7mm; }
    .lig-nome {
      font-variant: small-caps; font-size: 21pt; color: ${VINHO};
      letter-spacing: .03em; margin: 0 0 1.5mm;
    }
    .lig-sub { font-size: 10pt; font-style: italic; margin: 0 0 1mm; }
    .lig-attrs { font-size: 9pt; font-variant: small-caps; letter-spacing: .04em; }
    .lig-regua { border: 0; border-top: 1.4pt solid ${VINHO}; margin: 4mm 0 0; }

    .lig-colunas { column-count: 2; column-gap: 7mm; }
    .lig-hab { break-inside: avoid; page-break-inside: avoid; margin: 0 0 5mm; }
    .lig-hab-topo {
      display: flex; justify-content: space-between; align-items: baseline;
      gap: 3mm; border-bottom: 1.2pt solid ${VINHO}; padding: 0 0 .5mm;
    }
    .lig-hab-nome {
      font-variant: small-caps; font-size: 12pt; color: ${VINHO}; letter-spacing: .02em;
    }
    .lig-hab-prereq { font-size: 9pt; font-weight: bold; white-space: nowrap; }
    .lig-hab-nivel {
      font-variant: small-caps; font-size: 8.5pt; color: ${VINHO};
      letter-spacing: .05em; padding: .8mm 0 1mm;
    }
    /* Fios finos entre as seções, como no livro — e é o que segura a
       estrutura quando a impressão sai sem os fundos coloridos. */
    .lig-faixa { padding: 1.3mm 2mm 1.5mm; }
    .lig-faixa + .lig-faixa { border-top: .5pt solid ${FIO}; }
    .lig-faixa:last-child { border-bottom: .5pt solid ${FIO}; }
    .lig-faixa.impar { background: ${FAIXA_A}; }
    .lig-faixa.par { background: ${FAIXA_B}; }
    .lig-faixa b { display: block; font-size: 9.5pt; }
    .lig-corpo { text-align: justify; hyphens: auto; }
    .lig-corpo p { margin: .4mm 0 0; }
    .lig-corpo p:first-child { margin-top: .4mm; }
    .lig-corpo ul, .lig-corpo ol { margin: .6mm 0 0; padding-left: 5mm; }

    .lig-vazio { font-style: italic; text-align: center; padding: 10mm 0; }
    .lig-rodape {
      position: fixed; left: 0; right: 0; bottom: 4mm;
      text-align: center; font-size: 8.5pt; color: ${TINTA};
    }
    .lig-barra {
      position: sticky; top: 0; display: flex; gap: 8px; justify-content: center;
      padding: 8px; background: ${VINHO};
    }
    .lig-barra button {
      font: inherit; font-size: 11pt; padding: 5px 14px; cursor: pointer;
      border: 0; border-radius: 3px; background: ${PAPEL}; color: ${VINHO};
    }
    @media print { .lig-barra { display: none; } }`;
}

/**
 * O documento inteiro, em HTML. Separado da janela de propósito: assim o
 * que decide o conteúdo pode ser conferido sem navegador nenhum.
 */
export function documentoHtml(actor, { custo = baseSkillCost } = {}) {
  const nome = actor?.name || "Personagem";
  const habs = (actor?.items || [])
    .filter((i) => i.type === "habilidade")
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"));

  const sub = identidade(actor);
  const attrs = atributos(actor);
  const corpo = habs.length
    ? `<div class="lig-colunas">${habs.map((h) => blocoDeHabilidade(h, { custo })).join("")}</div>`
    : `<p class="lig-vazio">Esta ficha não tem nenhuma habilidade.</p>`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<title>${esc(nome)} — Habilidades</title>
<style>${estiloDoLivro()}</style>
</head>
<body>
<div class="lig-fundo"></div>
<div class="lig-barra"><button type="button" onclick="window.print()">Salvar como PDF</button></div>
<div class="lig-folha">
  <header class="lig-topo">
    <div class="lig-nome">${esc(nome)}</div>
    ${sub.length ? `<div class="lig-sub">${esc(sub.join(" · "))}</div>` : ""}
    ${attrs.length ? `<div class="lig-attrs">${esc(attrs.join(" · "))}</div>` : ""}
    <hr class="lig-regua"/>
  </header>
  ${corpo}
</div>
<div class="lig-rodape">${esc(nome)} &nbsp;|&nbsp; Ligeia RPG — Habilidades</div>
</body>
</html>`;
}

/**
 * Abre o documento numa janela e chama a impressão.
 *
 * A janela fica aberta depois disso: se o diálogo for cancelado, o botão
 * "Salvar como PDF" lá dentro chama de novo, sem refazer a ficha.
 */
export async function exportarFichaPdf(actor) {
  if (!actor) return false;
  const html = documentoHtml(actor);
  const janela = globalThis.open("", "_blank", "width=900,height=1000");
  if (!janela) {
    globalThis.ui?.notifications?.warn(
      "O navegador bloqueou a janela do PDF. Libere as janelas pop-up deste site e tente de novo.",
    );
    return false;
  }
  janela.document.open();
  janela.document.write(html);
  janela.document.close();
  // A impressão espera o documento assentar: chamada cedo demais, o
  // diálogo abre antes de as fontes e as colunas terem lugar.
  const imprimir = () => { try { janela.focus(); janela.print(); } catch (e) { /* o botão da janela resolve */ } };
  if (janela.document.readyState === "complete") setTimeout(imprimir, 250);
  else janela.addEventListener("load", () => setTimeout(imprimir, 250));
  return true;
}
