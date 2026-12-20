/**
 * O DESENHO DA ÁREA ENQUANTO ELA ESTÁ SENDO POSICIONADA.
 *
 * Antes o preview era um MeasuredTemplate de mentira: um documento criado só
 * na memória, desenhado pela camada de templates e jogado fora no clique. No
 * V14 isso deixou de ser possível sem barulho — construir um
 * MeasuredTemplateDocument com a cena como pai é justamente o que dispara o
 * aviso de API obsoleta, mesmo que o documento nunca seja salvo.
 *
 * Então o desenho passou a ser nosso: um PIXI.Graphics com a mesma conta de
 * geometria que areas.mjs usa para criar a área de verdade e que a mira usa
 * para decidir quem é atingido. Três contas que eram três agora são uma, e o
 * que aparece na tela é exatamente o que vai pegar.
 */

import { pontosDaLinha, pontosDoCone } from "./areas.mjs";

/** Cor em texto ("#rrggbb") para o número que o PIXI quer. */
export function corParaNumero(cor, padrao = 0xff0000) {
  if (typeof cor === "number" && Number.isFinite(cor)) return cor;
  try {
    const c = foundry.utils?.Color?.from?.(cor);
    if (c != null) {
      const n = Number(c);
      if (Number.isFinite(n)) return n;
    }
  } catch (e) { /* cai na leitura à mão */ }
  const m = /^#?([0-9a-f]{6})$/i.exec(String(cor ?? "").trim());
  return m ? parseInt(m[1], 16) : padrao;
}

/** Metros → pixels, pelo grid da cena atual. */
function px(metros) {
  const gs = globalThis.canvas?.grid?.size || 100;
  const uni = globalThis.canvas?.grid?.distance || 1;
  return ((Number(metros) || 0) / uni) * gs;
}

/**
 * Onde o desenho entra.
 *
 * A camada de regions é a casa natural da área, e ela existe nas duas
 * gerações. A camada de templates, que seria a casa antiga, fica fora da
 * lista de propósito: no V14 ela também é um atalho obsoleto, e tocá-la só
 * renderia outro aviso no console — justamente o que viemos calar aqui.
 * Faltando a de regions, qualquer contêiner no espaço do canvas serve.
 */
export function camadaDePrevia() {
  const c = globalThis.canvas;
  return c?.regions?.preview || c?.controls || c?.stage || null;
}

/**
 * A prévia de uma área: desenha, move, gira e some.
 *
 * A geometria é a mesma linguagem do resto do sistema
 * (`{ t, x, y, distance, direction, angle, width }`, metros e graus).
 */
export class PreviaDeArea {
  constructor(geo, { preenchimento = "#ff0000", borda = "#ffffff", camada = null } = {}) {
    this.geo = { ...geo };
    this.preenchimento = preenchimento;
    this.borda = borda;
    this.camada = camada || camadaDePrevia();
    this.g = null;
  }

  /** Põe o desenho na tela. Devolve false se não houver onde desenhar. */
  desenhar() {
    if (!this.camada || typeof PIXI === "undefined") return false;
    try {
      this.g = new PIXI.Graphics();
      this.camada.addChild(this.g);
      this.redesenhar();
      return true;
    } catch (e) {
      console.warn("Ligeia | não foi possível desenhar a prévia da área:", e);
      this.g = null;
      return false;
    }
  }

  /** Refaz o traço com a geometria atual. */
  redesenhar() {
    const g = this.g;
    if (!g) return;
    try {
      g.clear();
      g.lineStyle({ width: 3, color: corParaNumero(this.borda, 0xffffff), alpha: 0.9 });
      g.beginFill(corParaNumero(this.preenchimento), 0.22);
      const t = this.geo.t || "circle";
      if (t === "cone") g.drawPolygon(pontosDoCone(this.geo));
      else if (t === "ray" || t === "line") g.drawPolygon(pontosDaLinha(this.geo));
      else g.drawCircle(Number(this.geo.x) || 0, Number(this.geo.y) || 0, px(this.geo.distance));
      g.endFill();
    } catch (e) {
      console.warn("Ligeia | falha ao redesenhar a prévia da área:", e);
    }
  }

  /** Leva a prévia para outro ponto. */
  mover(x, y) {
    this.geo.x = x;
    this.geo.y = y;
    this.redesenhar();
  }

  /** Gira a prévia (linha e cone). */
  girar(direcao) {
    this.geo.direction = direcao;
    this.redesenhar();
  }

  /** Troca a cor da borda (o aviso de fora de alcance). */
  corDaBorda(cor) {
    if (cor === this.borda) return;
    this.borda = cor;
    this.redesenhar();
  }

  /** Tira o desenho da tela. */
  destruir() {
    try {
      if (this.g) {
        this.g.parent?.removeChild(this.g);
        this.g.destroy();
      }
    } catch (e) { /* já foi */ }
    this.g = null;
  }
}
