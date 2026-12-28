/**
 * Integrações com módulos externos.
 *
 * Automated Animations (módulo "autoanimations"): dispara a animação
 * configurada para o item quando uma ação é executada. O módulo só reproduz
 * algo se o item estiver configurado no menu do Automated Animations (por
 * nome do item ou pela própria janela de configuração), então chamar a API
 * de forma incondicional é seguro — itens sem configuração simplesmente não
 * animam.
 */
import { resolveEffectValue } from "./effects.mjs";

/** O módulo Automated Animations está instalado e ativo? */
export function isAutomatedAnimationsActive() {
  return !!game.modules.get("autoanimations")?.active;
}

/** Pega o token (placeable) ativo de um ator na cena atual, se houver. */
function activeTokenOf(actor) {
  if (!actor?.getActiveTokens) return null;
  return actor.getActiveTokens(true)?.[0] || actor.getActiveTokens()?.[0] || null;
}

/** O módulo Sequencer está instalado e ativo? */
export function isSequencerActive() {
  return !!game.modules.get("sequencer")?.active && !!globalThis.Sequence;
}

/** Abre o visualizador da base de efeitos do Sequencer (para procurar caminhos). */
export function openSequencerDatabase() {
  try {
    if (globalThis.Sequencer?.DatabaseViewer?.show) {
      globalThis.Sequencer.DatabaseViewer.show();
    } else {
      ui.notifications?.warn("Sequencer não está disponível para abrir a base de efeitos.");
    }
  } catch (e) {
    console.warn("Ligeia | erro ao abrir a base do Sequencer:", e);
  }
}

/**
 * Toca a animação PRÓPRIA de uma ação via Sequencer, de forma independente
 * das outras ações do mesmo item.
 *
 * @returns {boolean} true se tocou (ou tentou tocar) algo; false se não havia
 *   animação configurada ou o Sequencer não está disponível (para permitir
 *   fallback para a animação geral do item via Automated Animations).
 */
/**
 * O volume com que a animação de uma ação deve tocar.
 *
 * Dois controles, um dentro do outro: o da ação diz quão alto ELA é, e o
 * geral da ficha diz quão alto o personagem inteiro é. Multiplicam-se, então
 * o geral manda — em zero, nada toca, por mais alto que esteja o da ação.
 *
 * @param {Actor} actor
 * @param {object} action
 * @returns {number} de 0 a 1
 */
export function volumeGeral(actor) {
  const v = actor?.system?.animVolume;
  if (v === null || v === undefined || v === "") return 1;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
}

export function volumeDaAnimacao(actor, action) {
  const corta = (v, padrao) => {
    // Ausência não é silêncio: campo vazio, nulo ou nunca gravado cai no
    // padrão. Zero só vem de alguém ter posto zero.
    if (v === null || v === undefined || v === "") return padrao;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : padrao;
  };
  const daAcao = corta(action?.animVolume, 0.8);
  return corta(daAcao * volumeGeral(actor), 0);
}

export function playSequencerAnimation({ actor, action, targetActors = [], attach = false } = {}) {
  try {
    if (!action) return false;
    const file = (action.animFile || "").trim();
    if (!file || action.animEnabled === false) return false;
    if (!isSequencerActive()) {
      ui.notifications?.warn("Esta ação tem animação, mas o módulo Sequencer não está ativo.");
      return false;
    }
    const sourceToken = activeTokenOf(actor);
    if (!sourceToken) return false;

    const targets = [];
    for (const ta of targetActors) {
      const tk = activeTokenOf(ta);
      if (tk && tk !== sourceToken) targets.push(tk);
    }

    const placement = action.animPlacement || "target";
    const scale = resolveEffectValue(action.animScale, actor) || 1;
    // VOLUME: o da ação multiplicado pelo GERAL de quem conjura. O geral
    // manda — em zero, nada toca, por mais alto que esteja o da ação.
    const volume = volumeDaAnimacao(actor, action);
    // Prende o efeito ao token (acompanha o movimento) quando pedido pela ação
    // ou quando a ação move tokens.
    const doAttach = !!attach || !!action.animAttach;
    const seq = new globalThis.Sequence();

    /** Põe o volume no efeito, se esta versão do Sequencer souber. */
    const comVolume = (fx) => {
      try { if (typeof fx.volume === "function") return fx.volume(volume); }
      catch (e) { /* versão sem volume: segue sem mexer no som */ }
      return fx;
    };

    /** Ancora o efeito num token: preso (segue) ou fixo na posição atual. */
    const anchor = (fx, token) => {
      if (doAttach && typeof fx.attachTo === "function") {
        try { return fx.attachTo(token); }
        catch (e) { console.warn("Ligeia | attachTo indisponível; usando atLocation:", e); }
      }
      return fx.atLocation(token);
    };

    if (placement === "cast" || targets.length === 0) {
      // No conjurador (ou sem alvos, toca na origem).
      comVolume(anchor(seq.effect().file(file), sourceToken).scale(scale));
    } else if (placement === "ranged") {
      // Projétil do conjurador até cada alvo. Preso, as duas pontas seguem.
      for (const t of targets) {
        const fx = anchor(seq.effect().file(file), sourceToken);
        try {
          comVolume(fx.stretchTo(t, doAttach ? { attachTo: true } : {}).scale(scale));
        } catch (e) {
          comVolume(fx.stretchTo(t).scale(scale));
        }
      }
    } else {
      // "target": toca sobre cada alvo.
      for (const t of targets) {
        comVolume(anchor(seq.effect().file(file), t).scale(scale));
      }
    }
    seq.play();
    return true;
  } catch (e) {
    console.warn("Ligeia | falha ao tocar animação (Sequencer):", e);
    return false;
  }
}

/* ==================================================================== */
/*  EFEITOS VISUAIS PERSISTENTES (enquanto o efeito/habilidade durar)    */
/* ==================================================================== */

/** Nome único do efeito visual de um efeito aplicado / item ativo. */
export function persistentFxName(chave) {
  return `ligeia-fx-${chave}`;
}

/**
 * Toca um efeito visual PRESO ao token e que PERMANECE até ser encerrado
 * (usado por efeitos ativos e habilidades ligadas).
 * @returns {boolean} true se começou a tocar
 */
export function playPersistentFx({ actor, file, scale = 1, name, persistir = true, action = null } = {}) {
  try {
    const caminho = (file || "").trim();
    if (!caminho || !name) return false;
    if (!isSequencerActive()) return false;
    const token = activeTokenOf(actor);
    if (!token) return false;
    // Evita duplicar se já houver um efeito com este nome.
    endPersistentFx(name);
    const seq = new globalThis.Sequence();
    const fx = seq.effect().file(caminho).scale(Number(scale) || 1);
    // VOLUME: esta é a animação puxada do ITEM, então não há volume de ação
    // para multiplicar — vale o geral da ficha, e em zero ela fica muda como
    // qualquer outra. Com uma ação em mãos, os dois se multiplicam.
    try {
      const vol = action ? volumeDaAnimacao(actor, action) : volumeGeral(actor);
      if (typeof fx.volume === "function") fx.volume(vol);
    } catch (e) { /* versão do Sequencer sem volume: segue sem mexer no som */ }
    try { fx.attachTo(token); } catch (e) { fx.atLocation(token); }
    // Sem permanência, toca uma vez e some — a caixinha "manter enquanto o
    // efeito durar" vale também para o caminho digitado.
    if (persistir) fx.persist().name(name);
    seq.play();
    return true;
  } catch (e) {
    console.warn("Ligeia | falha ao tocar efeito visual persistente:", e);
    return false;
  }
}

/** Encerra um efeito visual persistente pelo nome. */
export function endPersistentFx(name) {
  try {
    if (!name) return;
    globalThis.Sequencer?.EffectManager?.endEffects?.({ name });
  } catch (e) {
    console.warn("Ligeia | falha ao encerrar efeito visual persistente:", e);
  }
}

/* ==================================================================== */
/*  ANIMAÇÃO DE EFEITO (puxada do item, presa ao portador)               */
/* ==================================================================== */

/**
 * Extrai de uma config do Automated Animations o caminho que o Sequencer
 * entende, para podermos tocá-la nós mesmos — e assim controlar quando ela
 * começa e quando acaba (o AA só oferece disparo avulso).
 *
 * A config guarda a escolha em `primary.video` como
 * {dbSection, menuType, animation, variant, color} ou um `customPath`; o
 * caminho da base é "autoanimations.<seção>.<tipo>.<animação>.<variante>[.<cor>]".
 *
 * @param {object} cfg conteúdo de flags.autoanimations
 * @returns {string} caminho, ou "" se não der para montar
 */
export function aaConfigFilePath(cfg) {
  try {
    const v = cfg?.primary?.video || cfg?.data?.video || {};
    if (v.enableCustom && v.customPath) return String(v.customPath).trim();
    const { dbSection, menuType, animation, variant, color } = v;
    if (!dbSection || !menuType || !animation || !variant) return "";
    const base = `autoanimations.${dbSection}.${menuType}.${animation}.${variant}`;
    const comCor = color && color !== "random" ? `${base}.${color}` : base;
    // Se o Sequencer estiver presente, confirma que a entrada existe; sem ele,
    // devolve o caminho mesmo assim (quem toca decide o que fazer).
    const db = globalThis.Sequencer?.Database;
    if (db?.getEntry) {
      if (db.getEntry(comCor, { softFail: true })) return comCor;
      if (db.getEntry(base, { softFail: true })) return base;
      return "";
    }
    return comCor;
  } catch (e) {
    return "";
  }
}

/** Escala guardada na config do Automated Animations (1 se não houver). */
export function aaConfigScale(cfg) {
  const n = Number(cfg?.primary?.options?.size ?? cfg?.data?.options?.size);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * Liga a persistência em todos os ramos de uma config do Automated Animations.
 * O menu "Active Effects" do AA tem a opção "Persistent"; forçando-a aqui, uma
 * animação puxada vale como visual contínuo mesmo que o usuário não a tenha
 * marcado — e nós é que decidimos quando ela acaba.
 */
function forcarPersistencia(cfg) {
  const copia = foundry.utils.deepClone(cfg);
  for (const ramo of ["primary", "source", "target", "secondary", "data"]) {
    const r = copia?.[ramo];
    if (r && typeof r === "object") {
      r.options = r.options || {};
      r.options.persistent = true;
    }
  }
  return copia;
}

/**
 * Toca a animação PUXADA pelo próprio Automated Animations, para que venha
 * com tudo o que foi configurado nele (cor, tamanho, opacidade, secundária,
 * no alvo), e a prende a um "origin" que nós escolhemos — é por ele que a
 * encerramos quando o efeito sair.
 *
 * O AA grava `origin: item.uuid` em toda animação persistente. Entregamos a
 * ele um item temporário cujo uuid É o nome do nosso efeito, de modo que
 * `endEffectFx(nome)` consiga encerrar exatamente esta animação.
 *
 * @returns {Promise<boolean>} true se a animação foi disparada
 */
/**
 * De que `origin` o Automated Animations marcou cada visual de efeito que
 * começamos. O AA grava `origin: item.uuid` nas animações persistentes; como
 * às vezes entregamos o item REAL (para a animação vir perfeita) e às vezes um
 * temporário, guardamos aqui qual foi, para encerrar a certa depois.
 */
const origemPorNome = new Map();

/**
 * Toca a animação PUXADA pelo próprio Automated Animations — exatamente pelo
 * mesmo caminho das ações, que é o que faz a animação vir completa (cor,
 * tamanho, opacidade, secundária e no alvo).
 *
 * A única diferença para uma ação é que aqui o portador do efeito é o
 * conjurador E o alvo (allowSelfTarget), e que forçamos a persistência quando
 * precisamos montar um item temporário de qualquer jeito.
 *
 * @returns {Promise<boolean>} true se a animação foi disparada
 */
async function playAaEffect({ actor, cfg, name, item = null, persistir = true }) {
  try {
    if (!isAutomatedAnimationsActive()) return false;
    const token = activeTokenOf(actor);
    if (!token) return false;

    const atual = item?.flags?.autoanimations ?? null;
    const mesma = !!item && JSON.stringify(cfg) === JSON.stringify(atual);

    // Quando o visual tem de PERMANECER, sempre montamos um item temporário
    // cujo uuid é o nome do efeito. Isso serve a duas coisas: liga a
    // persistência mesmo que ela não esteja marcada no menu do Automated
    // Animations, e — principalmente — faz o AA gravar um `origin` que
    // QUALQUER cliente consegue recalcular na hora de encerrar. Usar o item
    // real aqui deixaria o origin dependendo do uuid dele, que o efeito
    // aplicado não carrega, e a animação ficaria presa na tela.
    if (mesma && !persistir) {
      // Caminho IDÊNTICO ao das ações: entrega o item REAL. É o que preserva
      // a configuração inteira — um clone pode perder partes dela.
      origemPorNome.set(name, item.uuid);
      await playAutomatedAnimation({
        actor, item, action: null, targetActors: [actor], allowSelfTarget: true,
      });
      return true;
    }

    // A config puxada já não é a do item (ou não há item): monta um
    // temporário com ela, como a ação faz, e aproveita para ligar a
    // persistência e fixar o `origin` pelo qual vamos encerrar.
    const base = item?.toObject?.() ?? { name: "Efeito", type: "traco" };
    const cfgFinal = persistir ? forcarPersistencia(cfg) : foundry.utils.deepClone(cfg);
    base.flags = { ...(base.flags || {}), autoanimations: cfgFinal };
    const Classe = item?.constructor ?? CONFIG?.Item?.documentClass;
    if (!Classe) return false;
    const temp = new Classe(base, { parent: actor });
    // O AA marca TODAS as animações (primária, source, secundária e no alvo)
    // com `origin: item.uuid`. Tentamos fixar esse uuid no nome do efeito; se
    // o documento não deixar, lemos o que ficou de fato — é por ele que vamos
    // encerrar depois, e errar aqui deixava as animações presas na tela.
    try {
      Object.defineProperty(temp, "uuid", { value: name, configurable: true });
    } catch (e) { /* o documento não permite; usamos o uuid que ele tiver */ }
    origemPorNome.set(name, temp.uuid || name);

    const AA = globalThis.AutomatedAnimations;
    if (!AA?.playAnimation) return false;
    await AA.playAnimation(token, temp, { targets: [token] });
    return true;
  } catch (e) {
    console.warn("Ligeia | falha ao tocar a animação puxada do efeito:", e);
    return false;
  }
}

/**
 * Toca o visual de um EFEITO (de item, aplicado por ação ou ativo na ficha).
 * Ele permanece até `endEffectFx(name)`.
 *
 * Fontes, em ordem:
 *  1. animação PUXADA do item (fxAaConfig) — tocada pelo próprio Automated
 *     Animations, com todas as configurações dele, e com a persistência
 *     forçada para durar o que o efeito durar;
 *  2. caminho digitado à mão (fxFile) — tocado direto pelo Sequencer.
 *
 * @param {object} p
 * @param {Actor}  p.actor  portador do efeito
 * @param {object} p.fx     o efeito ({fxFile, fxScale, fxAaConfig})
 * @param {string} p.name   nome do visual (para encerrar depois)
 * @param {Item}   [p.item] item de origem, quando houver
 * @returns {Promise<boolean>} true se algo começou a tocar
 */
export async function playEffectFx({ actor, fx, name, item = null } = {}) {
  if (!actor || !fx || !name) return false;
  const cfg = fx.fxAaConfig;
  const temCfg = cfg && typeof cfg === "object" && Object.keys(cfg).length > 0;

  if (temCfg) {
    // A caixinha "manter enquanto durar" decide se forçamos a permanência.
    const persistir = fx.fxAaPersist !== false;
    const tocou = await playAaEffect({ actor, cfg, name, item, persistir });
    if (tocou) return true;
  }
  if (fx.fxFile) {
    return playPersistentFx({
      actor, file: fx.fxFile, scale: fx.fxScale, name,
      persistir: fx.fxAaPersist !== false,
    });
  }
  return false;
}

/**
 * Encerra o visual de um efeito, qualquer que tenha sido a fonte: o nome cobre
 * o que tocamos pelo Sequencer, e o origin cobre o que o Automated Animations
 * tocou por nossa conta.
 */
export function endEffectFx(name) {
  if (!name) return;
  endPersistentFx(name);
  const fim = globalThis.Sequencer?.EffectManager?.endEffects;
  if (!fim) return;
  const origens = new Set([name]);
  const registrada = origemPorNome.get(name);
  if (registrada) origens.add(registrada);
  for (const origin of origens) {
    try { fim({ origin }); } catch (e) {
      console.warn("Ligeia | falha ao encerrar a animação do efeito:", e);
    }
  }
  origemPorNome.delete(name);
}

/**
 * Nome que o Automated Animations dá ao visual que ele põe num token quando
 * chamado pela API: "spot <id do token>". Só a animação primária recebe esse
 * nome — as de origem, secundária e no alvo ficam SEM nome, e por isso não
 * podem ser encerradas por ele. O que todas têm em comum é o `origin`.
 */
function nomeAaDoToken(token) {
  return token?.id ? `spot ${token.id}` : "";
}

/** O origin aponta para um documento que ainda existe? */
function originTemDono(origin) {
  if (!origin || typeof origin !== "string") return false;
  try { return !!globalThis.fromUuidSync?.(origin); } catch (e) { return false; }
}

/**
 * Derruba TODOS os visuais que o sistema pôs num token, venham eles de qual
 * ramo vierem (primária, origem, secundária, no alvo).
 *
 * Por que não basta o nome: o Automated Animations só batiza a primária
 * ("spot <token>"); as demais ficam anônimas. O denominador comum é o
 * `origin`, que ele copia do uuid do item usado — por isso varremos os
 * efeitos presos ao token e encerramos os que são nossos:
 *   - os que levam um origin que registramos ao tocar;
 *   - os nomeados "spot <token>" ou "ligeia-fx-…";
 *   - os de origin órfão (item temporário que já não existe), que só este
 *     sistema cria.
 * Efeitos de outros módulos, cujo origin aponta para um documento real que
 * não é nosso, ficam intactos.
 *
 * @param {Token} token
 * @param {Set<string>} [origensConhecidas] origins que sabemos ser nossos
 */
export function endAllAaFxOnToken(token, origensConhecidas = new Set()) {
  const EM = globalThis.Sequencer?.EffectManager;
  if (!EM?.endEffects || !token) return;
  const nome = nomeAaDoToken(token);
  const prefixo = persistentFxName("");

  // 1) O que dá para encerrar direto pelo nome.
  try { EM.endEffects({ name: nome, object: token }); } catch (e) { /* nada a encerrar */ }

  // 2) O resto, pelo origin — é o que alcança origem, secundária e no alvo.
  const alvos = new Set(origensConhecidas);
  try {
    for (const efeito of EM.getEffects?.({ object: token }) || []) {
      const origin = efeito?.data?.origin ?? efeito?.origin ?? "";
      const nomeFx = efeito?.data?.name ?? efeito?.name ?? "";
      if (!origin) continue;
      const nosso =
        origensConhecidas.has(origin) ||
        (typeof origin === "string" && origin.startsWith(prefixo)) ||
        (typeof nomeFx === "string" && (nomeFx === nome || nomeFx.startsWith(prefixo))) ||
        !originTemDono(origin); // item temporário: ninguém mais cria isso aqui
      if (nosso) alvos.add(origin);
    }
  } catch (e) { /* sem getEffects, fica só o que o nome alcançou */ }

  for (const origin of alvos) {
    try { EM.endEffects({ origin }); } catch (e) { /* segue para os outros */ }
  }
}

/**
 * Põe os visuais de um ator exatamente no estado que a ficha dele pede.
 *
 * Por que apagar tudo e reacender: o Automated Animations batiza todo visual
 * que coloca num token como "spot <id do token>", sem distinguir de qual
 * efeito ele veio. Encerrar "só o efeito que saiu" é impossível por nome, e o
 * `origin` nem sempre chega ao cliente que precisa encerrar. Então zeramos os
 * nossos visuais naquele token e tocamos de novo os que continuam ativos.
 *
 * @param {Actor} actor
 * @param {Array<{fx:object, name:string, item?:Item}>} ativos o que deve estar tocando
 */
export async function resyncEffectFx(actor, ativos = []) {
  const token = activeTokenOf(actor);
  if (!token) return;

  // 1) Apaga os nossos: os do Automated Animations (todos os ramos, via
  //    origin) e os que tocamos direto pelo Sequencer (nome por efeito).
  endAllAaFxOnToken(token, new Set(origemPorNome.values()));
  for (const nome of origemPorNome.keys()) {
    if (typeof nome === "string" && nome.startsWith(persistentFxName(""))) endPersistentFx(nome);
  }
  origemPorNome.clear();

  // 2) Reacende o que continua valendo.
  for (const { fx, name, item } of ativos) {
    if (!fx || !name) continue;
    await playEffectFx({ actor, fx, name, item: item ?? null });
  }
}

/**
 * Encerra visuais de efeito que ficaram órfãos: animações persistentes
 * nossas (origin "ligeia-fx-…") cujo efeito já não existe mais em ninguém.
 *
 * Serve de rede de segurança para o que escapou — uma troca de cena no meio
 * do caminho, um cliente que caiu, ou visuais presos por uma versão antiga do
 * sistema, que não sabia encerrar as animações puxadas.
 *
 * @param {Iterable<string>} nomesVivos nomes que DEVEM continuar tocando
 */
export function limparFxOrfaos(nomesVivos = []) {
  try {
    const EM = globalThis.Sequencer?.EffectManager;
    if (!EM?.getEffects) return 0;
    const vivos = new Set(nomesVivos);
    const prefixo = persistentFxName("");
    const origens = new Set();
    for (const efeito of EM.getEffects() || []) {
      const origin = efeito?.data?.origin ?? efeito?.origin ?? "";
      if (typeof origin !== "string" || !origin.startsWith(prefixo)) continue;
      if (vivos.has(origin)) continue;
      origens.add(origin);
    }
    for (const origin of origens) {
      try { EM.endEffects({ origin }); } catch (e) { /* segue para os outros */ }
    }
    return origens.size;
  } catch (e) {
    console.warn("Ligeia | falha ao limpar visuais órfãos:", e);
    return 0;
  }
}

/**
 * Dispara a animação de uma ação. Prioriza a animação PRÓPRIA da ação (via
 * Sequencer); se a ação não tiver uma, cai para a animação geral do item via
 * Automated Animations.
 */
export async function playActionAnimation({ actor, item, action = null, targetActors = [], attach = false } = {}) {
  // 1) Animação PUXADA do item para a ação (cópia visual, sem digitar).
  //    O Automated Animations controla ele mesmo se o efeito segue o token
  //    (opção de "attach" na configuração dele) — aqui só controlamos QUANDO.
  const cfg = action?.aaConfig;
  const hasPulled =
    action?.aaEnabled !== false &&
    cfg && typeof cfg === "object" && Object.keys(cfg).length > 0;
  if (hasPulled) {
    await playAutomatedAnimation({ actor, item, action, targetActors });
    return;
  }
  // 2) Animação própria da ação por caminho (Sequencer, avançado).
  const played = playSequencerAnimation({ actor, action, targetActors, attach });
  if (played) return;
  // 3) Fallback: animação geral do item (Automated Animations).
  await playAutomatedAnimation({ actor, item, action: null, targetActors });
}

/**
 * Dispara a animação geral do item via Automated Animations. Se a ação tiver
 * animação própria capturada (legado, action.aaConfig) e habilitada, monta um
 * clone do item com essa config na flag `flags.autoanimations`. Sem isso, usa
 * a animação configurada no próprio item.
 */
/**
 * ESCALA OS VOLUMES DE SOM de uma configuração do Automated Animations.
 *
 * O som daquela janela não passa pelo nosso código: quem o toca é o próprio
 * módulo, lendo a configuração que está na flag do item. Então é a flag que
 * precisa chegar nele já com o volume certo.
 *
 * A varredura é cega de propósito — desce por todo o objeto e multiplica
 * QUALQUER `volume` numérico que encontrar, em vez de procurar caminhos
 * fixos como `primary.sound.volume`. O módulo guarda som na animação
 * principal, na secundária, na do alvo e em outros cantos, e esses caminhos
 * mudam de versão para versão; o nome do campo, não.
 *
 * Com fator zero não basta zerar o número: a caixa de som é DESLIGADA onde
 * houver uma, porque um volume 0 ainda faz o módulo carregar e disparar o
 * arquivo.
 *
 * @param {object} cfg    conteúdo de flags.autoanimations
 * @param {number} fator  de 0 a 1
 * @returns {object} uma cópia com os volumes escalados
 */
export function escalarVolumeAA(cfg, fator) {
  const f = Math.max(0, Math.min(1, Number(fator)));
  if (!cfg || typeof cfg !== "object") return cfg;
  if (!Number.isFinite(f) || f === 1) return cfg;

  const copia = JSON.parse(JSON.stringify(cfg));
  const desce = (no) => {
    if (!no || typeof no !== "object") return;
    if (Array.isArray(no)) { no.forEach(desce); return; }
    for (const [k, v] of Object.entries(no)) {
      if (k === "volume" && typeof v === "number") {
        no[k] = Math.max(0, Math.min(1, v * f));
        continue;
      }
      desce(v);
    }
  };
  desce(copia);
  // Em volume zero não basta o número: a caixa "Sound" — que vive um nível
  // acima do volume — é desligada e o arquivo some, porque um volume 0 ainda
  // faria o módulo carregar e disparar o arquivo.
  if (f === 0) {
    const apaga = (no) => {
      if (!no || typeof no !== "object") return;
      if (Array.isArray(no)) { no.forEach(apaga); return; }
      const temSom = no.sound && typeof no.sound === "object";
      if (temSom) {
        for (const nome of ["enable", "enabled", "activate"]) {
          if (nome in no.sound) no.sound[nome] = false;
        }
        no.sound.volume = 0;
        no.sound.file = "";
      }
      Object.values(no).forEach(apaga);
    };
    apaga(copia);
  }
  return copia;
}

/**
 * Um _id PRÓPRIO para o item temporário que carrega a animação de uma ação.
 *
 * O Automated Animations marca cada efeito com a ORIGEM — o uuid do item — e,
 * antes de tocar, pula o alvo (ou quem age) que já tem um efeito daquela
 * origem. Com o item temporário usando o id do item real, duas ações do
 * MESMO item eram a mesma origem: numa cadeia, a segunda animação não tocava
 * enquanto a primeira ainda estava no alvo, e parecia que uma animação só
 * valia para as duas.
 *
 * O id é ESTÁVEL: a mesma ação (mesmo item, mesmo nome, mesma animação)
 * gera sempre o mesmo, para o módulo continuar reconhecendo a repetição
 * dela — uma aura persistente não se duplica a cada uso. Ações diferentes
 * geram ids diferentes. 16 letras e números, o formato de id do Foundry.
 *
 * @param {Item} item
 * @param {object} action
 * @returns {string}
 */
export function idDaAnimacaoDaAcao(item, action) {
  const base = `${item?.id || ""}|${action?.label || ""}|${JSON.stringify(action?.aaConfig ?? null)}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9 ^ base.length;
  for (let i = 0; i < base.length; i++) {
    const c = base.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  const txt = (h1.toString(36) + h2.toString(36)).replace(/[^a-z0-9]/g, "");
  return `aa${txt}0000000000000000`.slice(0, 16);
}

/**
 * Item temporário NÃO GRAVA. Se a animação guardada estiver numa versão
 * antiga, o Automated Animations a atualiza chamando item.update(...) — no
 * temporário com o id do item real, isso gravava no item de verdade (a
 * animação da ação, ou os volumes já reduzidos, no lugar da dele). O módulo
 * usa a versão atualizada que ele mesmo calculou; gravar não faz falta.
 */
function semGravar(temp) {
  temp.update = async () => temp;
  return temp;
}

export async function playAutomatedAnimation({ actor, item, action = null, targetActors = [], allowSelfTarget = false } = {}) {
  try {
    if (!isAutomatedAnimationsActive()) return;
    const AA = globalThis.AutomatedAnimations;
    if (!AA || typeof AA.playAnimation !== "function") return;
    if (!item) return;

    const sourceToken = activeTokenOf(actor);
    if (!sourceToken) return; // sem token na cena, não há de onde animar

    const targets = [];
    for (const ta of targetActors) {
      const tk = activeTokenOf(ta);
      // Normalmente o conjurador não é alvo de si mesmo; nos EFEITOS ele é,
      // porque quem carrega o efeito faz os dois papéis.
      if (tk && (allowSelfTarget || tk !== sourceToken)) targets.push(tk);
    }

    // Decide qual "item" entregar ao módulo: o item real (animação geral) ou
    // um clone carregando a animação própria da ação.
    //
    // O VOLUME entra aqui. Abaixo de cheio, o item precisa ser clonado de
    // qualquer jeito, porque é na flag dele que o módulo lê o som — e o item
    // de verdade não pode ser alterado só para tocar uma animação.
    const fatorVolume = action ? volumeDaAnimacao(actor, action) : volumeGeral(actor);
    let aaItem = item;
    const cfg = action?.aaConfig;
    const hasOwn =
      action?.aaEnabled !== false &&
      cfg && typeof cfg === "object" && Object.keys(cfg).length > 0;
    if (hasOwn) {
      // Config puxada IGUAL à do item (o caso normal): entrega o item REAL.
      // Um clone pode perder partes da configuração — como as animações
      // secundária e no alvo —, então só clonamos quando é imprescindível.
      const atual = item.flags?.autoanimations ?? null;
      const mesma = JSON.stringify(cfg) === JSON.stringify(atual) && fatorVolume === 1;
      if (!mesma) {
        try {
          // Item temporário com a config EXATA que foi puxada (substitui a
          // flag inteira, em vez de mesclar com a atual do item).
          const dados = item.toObject();
          dados.flags = {
            ...(dados.flags || {}),
            autoanimations: escalarVolumeAA(foundry.utils.deepClone(cfg), fatorVolume),
          };
          // ORIGEM PRÓPRIA da ação (ver idDaAnimacaoDaAcao): sem isto, duas
          // ações do mesmo item se bloqueavam no Automated Animations.
          dados._id = idDaAnimacaoDaAcao(item, action);
          aaItem = semGravar(new item.constructor(dados, { parent: item.parent }));
        } catch (e) {
          console.warn("Ligeia | não foi possível montar a animação própria da ação; usando a do item:", e);
          aaItem = item;
        }
      }
    }

    // ANIMAÇÃO GERAL DO ITEM (a puxada na janela do módulo): o item real
    // seria entregue como está, e o som sairia no volume dele. Abaixo de
    // cheio, entregamos um clone com os volumes já escalados.
    if (aaItem === item && fatorVolume !== 1) {
      const atual = item.flags?.autoanimations;
      if (atual && typeof atual === "object") {
        try {
          const dados = item.toObject();
          dados.flags = {
            ...(dados.flags || {}),
            autoanimations: escalarVolumeAA(foundry.utils.deepClone(atual), fatorVolume),
          };
          // A animação GERAL do item mantém a origem do item (é ela mesma);
          // só não pode gravar os volumes reduzidos nele.
          aaItem = semGravar(new item.constructor(dados, { parent: item.parent }));
        } catch (e) {
          console.warn("Ligeia | não foi possível aplicar o volume à animação do item:", e);
        }
      }
    }

    // API do Automated Animations: playAnimation(sourceToken, item, options).
    await AA.playAnimation(sourceToken, aaItem, { targets });
  } catch (e) {
    console.warn("Ligeia | falha ao acionar Automated Animations:", e);
  }
}
