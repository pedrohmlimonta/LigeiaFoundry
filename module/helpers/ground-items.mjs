/**
 * EQUIPAMENTOS NO CHÃO
 * ===========================================================================
 * Um equipamento largado no mapa vira um TOKEN com o ícone dele. Por baixo
 * há uma ficha avulsa do tipo "objeto" que carrega o equipamento como item —
 * então pegar do chão é, literalmente, mudar o item de ficha.
 *
 * Por que uma ficha e não um tile: porque o equipamento no chão precisa ser
 * ALVO. Telecinese e teleporte movem tokens; o motor de ataque mira tokens;
 * dano e destruição acontecem contra uma ficha. Como token, o equipamento
 * entra em tudo isso de graça.
 *
 * LARGAR
 * ---------------------------------------------------------------------------
 * Pelo botão "largar" do equipamento na ficha, ou arrastando o equipamento da
 * ficha para o mapa. O alcance máximo, em metros, é a FORÇA de quem larga —
 * o círculo aparece no mapa e o clique fora dele não é aceito.
 *
 * DUREZA
 * ---------------------------------------------------------------------------
 * No chão, o equipamento se defende com 2d6 + a dureza dele. Sempre: não
 * importa o que a ação diga sobre atributo de defesa, não há esquiva nem
 * bloqueio num objeto parado. Cada acerto tira 1 ponto de dureza; em 0 ele
 * quebra, e o token e a ficha avulsa somem com ele.
 *
 * PEGAR
 * ---------------------------------------------------------------------------
 * Botão direito no equipamento: no HUD aparece uma MÃO, com a cara dos
 * outros controles. Jogador: o equipamento vai para a ficha dele que está ao
 * lado. Mestre: uma caixa lista as fichas ao lado do equipamento e ele
 * escolhe quem recebe. Na ficha, ele sai do mapa — nada fica em dobro.
 */

import { metersToPx, centerOf, pickPoint } from "./movement.mjs";
import { tokensAdjacent } from "./dice.mjs";
import { elementoDaJanela } from "./compat.mjs";

const FLAG = "ligeia-rpg";

/** Tipo de ficha que carrega um equipamento largado. */
export const GROUND_TYPE = "objeto";

/** Onde as fichas avulsas de equipamento largado moram. */
export const GROUND_FOLDER = "Equipamentos no chão";

/** Esta ficha é um equipamento largado no mapa? */
export function isGroundItem(actor) {
  return actor?.type === GROUND_TYPE;
}

/** O equipamento que uma ficha de chão carrega. */
export function equipmentOf(actor) {
  if (!isGroundItem(actor)) return null;
  return (actor.items || []).find?.((i) => i.type === "equipamento") || null;
}

/**
 * A dureza de um equipamento largado.
 * Sem equipamento dentro (ficha quebrada, item apagado à mão), vale 0: o
 * próximo acerto termina de levá-la embora.
 */
export function durezaOf(actor) {
  const eq = equipmentOf(actor);
  if (!eq) return 0;
  return Math.max(0, Math.round(Number(eq.system?.dureza) || 0));
}

/**
 * O alcance de arremesso de quem larga: a FORÇA, em metros.
 * @param {Actor} actor
 */
export function throwRangeOf(actor) {
  const f = actor?.system?.attributes?.forca;
  const v = Number(f?.value ?? f) || 0;
  return Math.max(0, v);
}

/* ======================================================================== */
/*  Largar                                                                  */
/* ======================================================================== */

/**
 * Os dados do token e da ficha de um equipamento no chão.
 * @param {Item} item   o equipamento
 * @param {Actor} dono  quem largou (pode ser nulo numa conjuração no chão)
 */
export function groundActorData(item, dono = null) {
  const img = item?.img || "icons/svg/item-bag.svg";
  return {
    name: item?.name || "Equipamento",
    type: GROUND_TYPE,
    img,
    system: {
      ground: {
        ownerUuid: dono?.uuid || "",
        ownerName: dono?.name || "",
        conjurado: false,
      },
    },
    prototypeToken: {
      name: item?.name || "Equipamento",
      texture: { src: img },
      width: 1, height: 1,
      // Um objeto não enxerga nem bloqueia; e o nome aparece ao passar o
      // mouse, para não poluir o mapa com etiquetas de tralha.
      sight: { enabled: false },
      disposition: 0,
      actorLink: false,
      displayName: 30,
    },
    flags: { [FLAG]: { groundItem: true } },
  };
}

/**
 * Larga um equipamento no mapa.
 *
 * @param {Actor} actor  de quem é o equipamento
 * @param {Item} item    o equipamento
 * @param {object} [opts]
 * @param {{x:number,y:number}} [opts.point] destino já escolhido (arrastar)
 * @returns {Promise<{ok:boolean, motivo?:string, tokenId?:string}>}
 */
export async function largarEquipamento(actor, item, { point = null } = {}) {
  if (!actor || !item) return { ok: false, motivo: "faltou ficha ou equipamento" };
  if (item.type !== "equipamento") return { ok: false, motivo: "só equipamentos vão para o chão" };
  const cena = globalThis.canvas?.scene;
  if (!cena) return { ok: false, motivo: "nenhuma cena aberta" };

  const meu = tokenDoAtor(actor);
  const origem = meu ? centerOf(meu) : null;
  const alcance = throwRangeOf(actor);

  let destino = point;
  if (!destino) {
    if (!origem) return { ok: false, motivo: "seu token não está nesta cena" };
    destino = await pickPoint(origem, metersToPx(alcance),
      `Onde largar ${item.name}? Alcance ${alcance}m (sua Força). Botão direito cancela.`);
    if (!destino) return { ok: false, motivo: "cancelado" };
  } else if (origem && alcance >= 0) {
    // Arrastar não passa pelo círculo do pickPoint, então a conferência de
    // alcance é feita aqui — senão daria para largar do outro lado do mapa.
    const max = metersToPx(alcance);
    if (Math.hypot(destino.x - origem.x, destino.y - origem.y) > max + 1) {
      return { ok: false, motivo: `longe demais — você alcança ${alcance}m (sua Força)` };
    }
  }

  const res = await criarObjetoNoChao(cena, item, destino, actor);
  if (!res?.ok) return res;
  // O item sai da ficha só depois de o token existir: se a criação falhar,
  // ninguém perde o equipamento.
  try {
    await item.delete();
  } catch (e) {
    console.warn("Ligeia RPG | o equipamento foi para o chão mas não saiu da ficha:", e);
  }
  return res;
}

/**
 * Cria a ficha avulsa e o token de um equipamento no chão.
 * Jogador não cria ficha nem token: o pedido passa pelo Mestre.
 */
export async function criarObjetoNoChao(cena, item, destino, dono = null, extra = {}) {
  const dados = groundActorData(item, dono);
  if (extra.conjurado) dados.system.ground.conjurado = true;
  const fonte = item.toObject ? item.toObject() : foundry.utils.deepClone(item);
  delete fonte._id;

  const pedido = {
    sceneId: cena.id,
    actorData: dados,
    itemData: fonte,
    x: destino.x, y: destino.y,
  };
  try {
    if (globalThis.game?.user?.isGM) {
      const { tokenId } = await criarObjetoComoGM(pedido);
      return { ok: true, tokenId };
    }
    const { criarObjetoNoChaoAsGM } = await import("./gm-proxy.mjs");
    const r = await criarObjetoNoChaoAsGM(pedido);
    return r?.tokenId ? { ok: true, tokenId: r.tokenId } : { ok: false, motivo: r?.error || "o Mestre não respondeu" };
  } catch (e) {
    return { ok: false, motivo: e?.message || String(e) };
  }
}

/** A criação de verdade, do lado de quem pode criar. */
export async function criarObjetoComoGM(pedido) {
  const cena = globalThis.game?.scenes?.get?.(pedido.sceneId);
  if (!cena) throw new Error("cena não encontrada");
  const pasta = await pastaDoChao();
  const ficha = await Actor.create({
    ...pedido.actorData,
    folder: pasta?.id || null,
    items: [pedido.itemData],
  });
  if (!ficha) throw new Error("não foi possível criar a ficha do objeto");

  const gs = globalThis.canvas?.grid?.size || 100;
  const tokenData = await ficha.getTokenDocument({
    x: Math.round(pedido.x - gs / 2),
    y: Math.round(pedido.y - gs / 2),
  });
  const [criado] = await cena.createEmbeddedDocuments("Token", [tokenData.toObject()]);
  if (!criado) {
    await ficha.delete();
    throw new Error("não foi possível colocar o token");
  }
  // O token guarda a ficha a apagar junto com ele.
  await criado.setFlag(FLAG, "groundActorId", ficha.id);
  return { tokenId: criado.id, actorId: ficha.id };
}

/** A pasta das fichas avulsas, criada na primeira vez. */
async function pastaDoChao() {
  const achada = globalThis.game?.folders?.find?.(
    (f) => f.type === "Actor" && f.name === GROUND_FOLDER,
  );
  if (achada) return achada;
  try {
    return await Folder.create({ name: GROUND_FOLDER, type: "Actor" });
  } catch (e) {
    return null;
  }
}

/**
 * O equipamento no chão mudou de NOME ou de IMAGEM — pela ficha dele, que é
 * a que abre para o que está no chão. A ficha avulsa e o token acompanham,
 * para o mapa seguir mostrando o que ele é.
 *
 * @returns {Promise<boolean>} se havia o que acompanhar
 */
export async function sincronizarChaoComEquipamento(item, mudou = {}) {
  const chao = item?.parent;
  if (!isGroundItem(chao) || item.type !== "equipamento") return false;
  const doAtor = {};
  const doToken = {};
  if (mudou?.name !== undefined) {
    doAtor.name = item.name;
    doToken.name = item.name;
  }
  if (mudou?.img !== undefined) {
    doAtor.img = item.img;
    doToken["texture.src"] = item.img;
  }
  if (!Object.keys(doAtor).length) return false;

  // Token não ligado (o normal): a ficha do token mora nele; muda ela e o
  // próprio token, que é o que aparece no mapa.
  if (chao.isToken) {
    await chao.update(doAtor);
    if (chao.token) await chao.token.update(doToken);
    return true;
  }
  // A ficha avulsa do mundo (aberta pela barra lateral): ela, o protótipo e
  // o token que aponta para ela.
  const proto = {};
  if (doToken.name !== undefined) proto["prototypeToken.name"] = doToken.name;
  if (doToken["texture.src"] !== undefined) proto["prototypeToken.texture.src"] = doToken["texture.src"];
  await chao.update({ ...doAtor, ...proto });
  for (const sc of globalThis.game?.scenes ?? []) {
    const daFicha = [...(sc.tokens ?? [])].filter((t) =>
      (t.getFlag?.(FLAG, "groundActorId") ?? t.flags?.[FLAG]?.groundActorId) === chao.id);
    if (daFicha.length) await sc.updateEmbeddedDocuments("Token", daFicha.map((t) => ({ _id: t.id, ...doToken })));
  }
  return true;
}

/* ======================================================================== */
/*  Pegar                                                                   */
/* ======================================================================== */

/**
 * Pega um equipamento do chão.
 *
 * @param {Actor} actor         quem pega
 * @param {TokenDocument} tokenDoc  o token do equipamento
 */
export async function pegarEquipamento(actor, tokenDoc) {
  const chao = tokenDoc?.actor;
  if (!actor || !isGroundItem(chao)) return { ok: false, motivo: "isso não é um equipamento no chão" };
  const eq = equipmentOf(chao);
  if (!eq) return { ok: false, motivo: "não há equipamento nesta ficha" };

  // O Mestre entrega a quem quiser, de onde quiser: é a mão dele na mesa.
  // Para todos os outros, vale a distância do braço.
  if (!globalThis.game?.user?.isGM) {
    const meu = tokenDoAtor(actor);
    if (meu && !tokensAdjacent(meu.object || meu, tokenDoc.object || tokenDoc)) {
      return { ok: false, motivo: "você precisa estar ao lado para pegar" };
    }
  }

  const fonte = eq.toObject ? eq.toObject() : foundry.utils.deepClone(eq);
  delete fonte._id;
  try {
    await actor.createEmbeddedDocuments("Item", [fonte]);
  } catch (e) {
    return { ok: false, motivo: e?.message || "não foi possível guardar na ficha" };
  }
  await removerDoChao(tokenDoc);
  return { ok: true, nome: fonte.name };
}

/**
 * Tira do mapa o token de um equipamento e a ficha avulsa dele.
 * Jogador não apaga token nem ficha: o pedido passa pelo Mestre.
 */
export async function removerDoChao(tokenDoc) {
  if (!tokenDoc) return;
  const cena = tokenDoc.parent || globalThis.canvas?.scene;
  const actorId = tokenDoc.getFlag?.(FLAG, "groundActorId")
    ?? tokenDoc.flags?.[FLAG]?.groundActorId
    ?? tokenDoc.actor?.id;
  const pedido = { sceneId: cena?.id || "", tokenId: tokenDoc.id, actorId };
  try {
    if (globalThis.game?.user?.isGM) {
      await removerDoChaoComoGM(pedido);
      return;
    }
    const { removerObjetoDoChaoAsGM } = await import("./gm-proxy.mjs");
    await removerObjetoDoChaoAsGM(pedido);
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível tirar o equipamento do mapa:", e);
  }
}

/** A remoção de verdade, do lado de quem pode apagar. */
export async function removerDoChaoComoGM(pedido) {
  const cena = globalThis.game?.scenes?.get?.(pedido.sceneId);
  const tk = cena?.tokens?.get?.(pedido.tokenId);
  // A ficha é lida ANTES de o token sumir: depois não há de onde tirá-la.
  const ficha = globalThis.game?.actors?.get?.(pedido.actorId) || tk?.actor || null;
  if (tk) await cena.deleteEmbeddedDocuments("Token", [tk.id]);
  // Só apaga ficha avulsa nossa — nunca uma ficha de verdade do mundo.
  if (ficha && isGroundItem(ficha) && !ficha.prototypeToken?.actorLink) {
    try { await ficha.delete(); } catch (e) { /* já foi */ }
  }
}

/* ======================================================================== */
/*  Quebrar                                                                 */
/* ======================================================================== */

/**
 * Tira um ponto de dureza de um equipamento atingido no chão.
 *
 * @param {Actor} chao  a ficha do objeto
 * @returns {Promise<{dureza:number, quebrou:boolean}>}
 */
export async function gastarDureza(chao) {
  const eq = equipmentOf(chao);
  if (!eq) return { dureza: 0, quebrou: true };
  const atual = Math.max(0, Math.round(Number(eq.system?.dureza) || 0));
  const nova = Math.max(0, atual - 1);
  try {
    await eq.update({ "system.dureza": nova });
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível gastar a dureza:", e);
  }
  return { dureza: nova, quebrou: nova <= 0 };
}

/** O token de um ator na cena atual. */
export function tokenDoAtor(actor) {
  const controlado = globalThis.canvas?.tokens?.controlled?.find?.((t) => t.actor === actor);
  if (controlado?.document) return controlado.document;
  const ativos = actor?.getActiveTokens?.(true) || actor?.getActiveTokens?.() || [];
  return ativos[0]?.document || ativos[0] || null;
}

/* ======================================================================== */
/*  A mão no HUD (botão direito no equipamento)                             */
/* ======================================================================== */

/**
 * As fichas AO LADO de um equipamento no chão — quem pode recebê-lo. Cada
 * ficha uma vez (um personagem com dois tokens não aparece duas vezes), e a
 * tralha do chão nunca conta.
 *
 * @param {Token} alvoToken  o token do equipamento
 * @param {object} [opts]
 * @param {boolean} [opts.soAsMinhas=false]  só as fichas de quem clica
 * @returns {Array<{actor:Actor, nome:string}>}
 */
export function fichasAoLado(alvoToken, { soAsMinhas = false } = {}) {
  const vistos = new Set();
  const out = [];
  for (const t of globalThis.canvas?.tokens?.placeables || []) {
    const a = t.actor;
    if (!a || isGroundItem(a)) continue;
    const chave = a.uuid || a.id;
    if (vistos.has(chave)) continue;
    if (soAsMinhas && !a.isOwner) continue;
    if (!tokensAdjacent(t, alvoToken)) continue;
    vistos.add(chave);
    out.push({ actor: a, nome: t.document?.name || a.name });
  }
  return out;
}

/**
 * Quem recebe o equipamento ao clicar na mão.
 *
 * Mestre: ele não está pegando, está entregando — a caixa lista as fichas ao
 * lado do equipamento e ele escolhe uma. Jogador: vai para a ficha DELE que
 * está ao lado (a do personagem dele, se estiver); com mais de uma ficha sua
 * ao lado, a caixa pergunta qual.
 *
 * @param {Token} alvoToken
 * @param {string} nomeDoItem
 * @param {object} [opts]
 * @param {Function} [opts.escolher]  a caixa (lista, nome, textos) → Actor|null
 * @returns {Promise<Actor|null>}
 */
export async function quemRecebe(alvoToken, nomeDoItem = "o equipamento", { escolher = null } = {}) {
  const mestre = !!globalThis.game?.user?.isGM;
  const lista = fichasAoLado(alvoToken, { soAsMinhas: !mestre });
  if (!lista.length) {
    ui.notifications?.warn(mestre
      ? `Não há nenhuma ficha ao lado de ${nomeDoItem} para receber.`
      : `Chegue ao lado de ${nomeDoItem} com um token seu para pegar.`);
    return null;
  }
  if (!mestre) {
    const meu = globalThis.game?.user?.character;
    const doPersonagem = meu ? lista.find((c) => c.actor === meu || c.actor?.id === meu.id) : null;
    if (doPersonagem) return doPersonagem.actor;
    if (lista.length === 1) return lista[0].actor;
  }
  const caixa = escolher ?? (await import("../apps/pickup-dialog.mjs")).escolherQuemRecebe;
  return caixa(lista, nomeDoItem, mestre
    ? { titulo: "Entregar equipamento", botao: "Entregar" }
    : { titulo: "Pegar equipamento", botao: "Pegar" });
}

/**
 * O CLIQUE NA MÃO, de ponta a ponta: decide quem recebe, põe o equipamento
 * na ficha dele e tira o token do mapa (pegarEquipamento faz as duas coisas,
 * nessa ordem — se a ficha não aceitar, nada some do chão).
 *
 * Qualquer tropeço vira aviso na tela: um clique que não faz nada e não diz
 * por quê é pior do que um que recusa.
 */
export async function cliqueDaMao(alvoToken, { escolher = null } = {}) {
  try {
    const tokenDoc = alvoToken?.document || alvoToken;
    if (!isGroundItem(tokenDoc?.actor)) {
      ui.notifications?.warn("Isso não é um equipamento no chão.");
      return;
    }
    const eq = equipmentOf(tokenDoc.actor);
    if (!eq) {
      ui.notifications?.warn("Não há equipamento nesta ficha para pegar.");
      return;
    }
    const dono = await quemRecebe(alvoToken, eq.name, { escolher });
    if (!dono) return; // ninguém ao lado, ou desistiu na caixa
    const r = await pegarEquipamento(dono, tokenDoc);
    if (r?.ok) ui.notifications?.info(`${dono.name} pegou ${r.nome}.`);
    else ui.notifications?.warn(`Não deu para pegar: ${r?.motivo || "motivo desconhecido"}.`);
  } catch (e) {
    console.error("Ligeia RPG | falha ao pegar o equipamento:", e);
    ui.notifications?.error(`Falha ao pegar o equipamento: ${e?.message || e}`);
  }
}

/**
 * O BOTÃO DIREITO NO EQUIPAMENTO DO CHÃO vale para todos.
 *
 * O Foundry só abre o HUD de um token para quem é dono dele — e da tralha do
 * chão só o Mestre é dono. Sem isto, o jogador não teria onde clicar para
 * pegar. Para quem não é dono, o HUD mostra só a mão (montarBotaoDeMao).
 *
 * @returns {boolean} se aplicou agora
 */
export function liberarHudDoChao(TokenClass = globalThis.CONFIG?.Token?.objectClass) {
  const proto = TokenClass?.prototype;
  if (!proto || proto._ligeiaHudDoChao) return false;
  const original = proto._canHUD;
  if (typeof original !== "function") return false;
  proto._canHUD = function (user, event) {
    if (isGroundItem(this.actor) && !this.document?.hidden) return true;
    return original.call(this, user, event);
  };
  proto._ligeiaHudDoChao = true;
  return true;
}

/**
 * Põe a MÃO no HUD de um equipamento no chão.
 *
 * Ela sai com a cara dos outros controles: copia a tag e as classes de um
 * botão que já está no HUD e entra no TOPO da mesma coluna (a da direita) —
 * sem fixar nomes de classe que mudam de versão para versão do Foundry. NÃO
 * leva data-action: o clique é tratado aqui, não pela lista de ações do HUD.
 *
 * Quem não é dono do equipamento (o jogador) vê SÓ a mão: os outros
 * controles mexeriam numa ficha que não é dele.
 *
 * Pode ser chamada quantas vezes for: se a mão já está lá, não faz nada.
 *
 * @param {TokenHUD} hud
 * @param {HTMLElement|jQuery} html
 * @returns {boolean} se a mão está no HUD ao sair
 */
export function montarBotaoDeMao(hud, html) {
  try {
    const tokenObj = hud?.object;
    const actor = hud?.actor ?? tokenObj?.actor;
    if (!isGroundItem(actor)) return false;
    // O HUD do token é um <form>: html[0] seria a caixinha de elevação.
    const raiz = elementoDaJanela(html, hud);
    if (!raiz?.querySelector) return false;
    if (raiz.querySelector(".lig-pick-up")) return true;

    const irmao = raiz.querySelector(".col.right .control-icon")
      ?? raiz.querySelector('[data-action="target"]')
      ?? raiz.querySelector(".control-icon")
      ?? raiz.querySelector("button[data-action]");
    const coluna = irmao?.parentElement ?? raiz.querySelector(".col.right") ?? raiz;

    const tag = String(irmao?.tagName || "BUTTON").toLowerCase() === "div" ? "div" : "button";
    const botao = document.createElement(tag);
    if (tag === "button") botao.type = "button";
    botao.className = irmao?.className || "control-icon";
    botao.classList.remove("active");
    botao.classList.add("lig-pick-up");
    botao.setAttribute("role", "button");
    const mestre = !!globalThis.game?.user?.isGM;
    botao.dataset.tooltip = mestre ? "Entregar a uma ficha ao lado" : "Pegar para a sua ficha";
    botao.setAttribute("aria-label", botao.dataset.tooltip);
    botao.innerHTML = '<i class="fa-solid fa-hand" inert></i>';

    const pegar = async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      try { await hud?.close?.(); } catch (e) { /* o HUD já fechou */ }
      await cliqueDaMao(tokenObj);
    };
    botao.addEventListener("click", pegar);
    botao.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    // No TOPO da coluna: é onde ela aparece sempre, por mais que a coluna
    // cresça para baixo do token.
    coluna.insertBefore(botao, coluna.firstElementChild ?? null);

    if (!mestre && !actor.isOwner) soAMao(raiz, botao);
    return true;
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível montar a mão no HUD:", e);
    return false;
  }
}

/**
 * Confere o HUD de token aberto agora e, se ele mostra um equipamento do
 * chão sem a mão, põe a mão. É a rede de segurança do gancho de render:
 * se o Foundry redesenhar o HUD depois do gancho (ou sem ele), a mão volta.
 */
export function conferirMaoNoHud(hud = globalThis.canvas?.hud?.token) {
  // montarBotaoDeMao já recusa o que não é do chão (e o HUD fechado, que não
  // tem ator) e não duplica a mão: aqui é só entregar o HUD de agora a ela.
  if (!hud?.element) return false;
  return montarBotaoDeMao(hud, hud.element);
}

/**
 * Vigia o contêiner dos HUDs (#hud): a cada mudança nele, confere a mão.
 * Barato — o HUD muda pouco —, e pega qualquer caminho de desenho do HUD.
 */
export function vigiarHud(raiz = globalThis.canvas?.hud?.element ?? globalThis.document?.getElementById?.("hud")) {
  if (!raiz || raiz._ligeiaVigiaMao || typeof MutationObserver === "undefined") return false;
  const vigia = new MutationObserver(() => {
    try { conferirMaoNoHud(); } catch (e) { /* o HUD está no meio do desenho */ }
  });
  vigia.observe(raiz, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
  raiz._ligeiaVigiaMao = vigia;
  return true;
}

/**
 * Esconde tudo do HUD menos a mão: em cada nível, do botão até a raiz, os
 * irmãos somem. Funciona seja qual for o desenho das colunas do HUD.
 */
function soAMao(raiz, botao) {
  raiz.classList?.add?.("lig-hud-so-mao");
  let el = botao;
  while (el && el !== raiz) {
    const pai = el.parentElement;
    for (const outro of pai?.children ?? []) {
      if (outro !== el) outro.style.display = "none";
    }
    el = pai;
  }
}

/** Liga o arraste para o mapa, a mão do HUD e o HUD para todos no chão. */
export function registerGroundItemHooks() {
  // O botão direito no equipamento do chão abre o HUD para qualquer um.
  liberarHudDoChao();

  // ARRASTAR da ficha para o mapa: o equipamento cai onde for solto, desde
  // que dentro do alcance da Força de quem o largou.
  Hooks.on("dropCanvasData", (cv, data) => {
    if (data?.type !== "Item" || !data?.uuid) return true;
    (async () => {
      const item = await fromUuid(data.uuid).catch(() => null);
      const dono = item?.parent;
      if (!item || item.type !== "equipamento") return;
      if (!dono || dono.documentName !== "Actor" || !dono.isOwner) return;
      const r = await largarEquipamento(dono, item, { point: { x: data.x, y: data.y } });
      if (!r?.ok && r?.motivo && r.motivo !== "cancelado") {
        ui.notifications?.warn(`Não deu para largar ${item.name}: ${r.motivo}.`);
      }
    })();
    // O equipamento é nosso: nenhum outro tratador precisa vê-lo.
    return false;
  });

  // A mão de pegar, no HUD do equipamento (botão direito nele). Três
  // caminhos para a mesma coisa: o gancho de render, uma conferida no quadro
  // seguinte (se o HUD se redesenhar logo depois) e o vigia do #hud.
  Hooks.on("renderTokenHUD", (hud, html) => {
    montarBotaoDeMao(hud, html);
    globalThis.requestAnimationFrame?.(() => conferirMaoNoHud(hud));
  });
  Hooks.on("canvasReady", () => vigiarHud());
  Hooks.once("ready", () => vigiarHud());

  // A FICHA DO CHÃO É A DO EQUIPAMENTO: mudar o nome ou a imagem dele ali
  // muda também o token. Só quem fez a mudança acompanha (e pode).
  Hooks.on("updateItem", (item, mudou, opcoes, userId) => {
    if (userId !== globalThis.game?.user?.id) return;
    sincronizarChaoComEquipamento(item, mudou).catch((e) =>
      console.warn("Ligeia RPG | o token no chão não acompanhou o equipamento:", e));
  });

  // UM EQUIPAMENTO NÃO ENTRA EM COMBATE. Sem isto, um Ctrl+A seguido de
  // "adicionar ao combate" encheria a iniciativa de tralha do chão.
  Hooks.on("preCreateCombatant", (combatant, dados) => {
    const ator = globalThis.game?.actors?.get?.(dados?.actorId)
      || globalThis.canvas?.scene?.tokens?.get?.(dados?.tokenId)?.actor;
    if (isGroundItem(ator)) return false;
    return true;
  });
}
