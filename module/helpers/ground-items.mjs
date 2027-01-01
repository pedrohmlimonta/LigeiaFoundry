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
 * Quem fica adjacente ao equipamento vê uma mãozinha sobre ele. Um clique
 * leva o equipamento para a ficha e apaga o que estava no mapa.
 */

import { metersToPx, centerOf, pickPoint } from "./movement.mjs";
import { tokensAdjacent } from "./dice.mjs";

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

/**
 * Os equipamentos no chão que este usuário pode pegar agora: os que estão
 * ao lado de algum token dele.
 * @returns {Array<{token:object, dono:Actor}>}
 */
export function aoAlcanceDaMao() {
  const meus = (globalThis.canvas?.tokens?.placeables || []).filter(
    (t) => t.actor && !isGroundItem(t.actor) && t.actor.isOwner,
  );
  if (!meus.length) return [];
  const out = [];
  for (const t of globalThis.canvas?.tokens?.placeables || []) {
    if (!isGroundItem(t.actor)) continue;
    const perto = meus.find((m) => tokensAdjacent(m, t));
    if (perto) out.push({ token: t, dono: perto.actor });
  }
  return out;
}

/* ======================================================================== */
/*  A mãozinha e o arraste                                                  */
/* ======================================================================== */

/** Nome do filho PIXI que marca "dá para pegar". */
const MARCA = "ligeiaMarcaPegar";

/**
 * Os candidatos a receber um equipamento do chão: todo token da cena que
 * não seja tralha. O que está ao lado vem primeiro, e marcado como tal.
 */
export function candidatosParaReceber(alvoToken) {
  const vistos = new Set();
  const out = [];
  for (const t of globalThis.canvas?.tokens?.placeables || []) {
    const a = t.actor;
    if (!a || isGroundItem(a) || vistos.has(a.id)) continue;
    vistos.add(a.id);
    out.push({
      actor: a,
      nome: t.document?.name || a.name,
      perto: alvoToken ? tokensAdjacent(t, alvoToken) : false,
    });
  }
  out.sort((x, y) => (y.perto ? 1 : 0) - (x.perto ? 1 : 0));
  return out;
}

/**
 * O CLIQUE NA MÃOZINHA, de ponta a ponta.
 *
 * Jogador: o equipamento vai para a ficha dele — a do token que ele tem ao
 * lado da coisa no chão. Mestre: ele não está pegando, está entregando, e a
 * caixa pergunta para quem dos tokens da cena vai.
 *
 * Qualquer tropeço vira aviso na tela. Um clique que não faz nada e não diz
 * por quê é pior do que um que recusa.
 */
export async function cliqueDaMao(alvoToken) {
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

    let dono = null;
    if (globalThis.game?.user?.isGM) {
      const candidatos = candidatosParaReceber(alvoToken);
      if (!candidatos.length) {
        ui.notifications?.warn("Não há nenhum token na cena para receber.");
        return;
      }
      const { escolherQuemRecebe } = await import("../apps/pickup-dialog.mjs");
      dono = await escolherQuemRecebe(candidatos, eq.name);
      if (!dono) return; // desistiu
    } else {
      dono = quemPega(alvoToken);
      if (!dono) {
        ui.notifications?.warn("Chegue ao lado com um token seu para pegar isto.");
        return;
      }
    }

    const r = await pegarEquipamento(dono, tokenDoc);
    if (r?.ok) ui.notifications?.info(`${dono.name} pegou ${r.nome}.`);
    else ui.notifications?.warn(`Não deu para pegar: ${r?.motivo || "motivo desconhecido"}.`);
  } catch (e) {
    console.error("Ligeia RPG | falha ao pegar o equipamento:", e);
    ui.notifications?.error(`Falha ao pegar o equipamento: ${e?.message || e}`);
  }
}

/**
 * Quem recebe o equipamento ao clicar na mãozinha.
 *
 * O token SELECIONADO tem a palavra final — é assim que o Mestre põe uma
 * coisa do mapa na ficha de um jogador: marca o token dele e clica. Sem nada
 * selecionado, vale o token próprio que estiver ao lado.
 *
 * @param {Token} alvoToken  o token do equipamento
 * @returns {Actor|null}
 */
export function quemPega(alvoToken) {
  const marcado = (globalThis.canvas?.tokens?.controlled || [])
    .find((t) => t.actor && !isGroundItem(t.actor));
  if (marcado?.actor) return marcado.actor;
  const perto = (globalThis.canvas?.tokens?.placeables || []).find(
    (t) => t.actor && !isGroundItem(t.actor) && t.actor.isOwner && tokensAdjacent(t, alvoToken),
  );
  return perto?.actor || null;
}

/**
 * Desenha (ou tira) a mãozinha sobre o token do equipamento.
 *
 * É desenhada com a MESMA CARA dos controles do HUD — quadrado escuro de
 * cantos redondos, borda clara, símbolo no meio — porque é o que ela é: um
 * botão. E é clicável: a área de toque é declarada à mão, que é justamente o
 * que faltava para o clique chegar antes.
 *
 * Mesmo assim ela é o caminho confortável, não o único: o botão do HUD do
 * token faz a mesma coisa e não depende do desenho dar certo.
 */
function desenharMao(tokenObj, mostrar) {
  try {
    const velho = tokenObj.children?.find?.((c) => c?.name === MARCA);
    if (!mostrar) {
      if (velho) velho.destroy({ children: true });
      return;
    }
    if (velho) return;

    const gs = globalThis.canvas?.grid?.size || 100;
    const lado = Math.max(24, Math.round(gs * 0.34));
    const botao = new PIXI.Container();
    botao.name = MARCA;

    const fundo = new PIXI.Graphics();
    fundo.beginFill(0x000000, 0.65);
    fundo.lineStyle(2, 0xf0f0e0, 0.85);
    fundo.drawRoundedRect(0, 0, lado, lado, 5);
    fundo.endFill();
    botao.addChild(fundo);

    const glifo = new PIXI.Text("✋", {
      fontSize: Math.round(lado * 0.6),
      fill: 0xf0f0e0,
    });
    glifo.anchor?.set?.(0.5, 0.5);
    glifo.x = lado / 2;
    glifo.y = lado / 2;
    botao.addChild(glifo);

    // Em cima do token, centralizado.
    botao.x = Math.round(((tokenObj.w ?? gs) - lado) / 2);
    botao.y = -lado - 4;

    // Sem hitArea o clique não chega: um Container não tem área própria.
    botao.hitArea = new PIXI.Rectangle(0, 0, lado, lado);
    botao.eventMode = "static";
    botao.cursor = "pointer";
    const pegar = (ev) => {
      ev?.stopPropagation?.();
      cliqueDaMao(tokenObj);
    };
    botao.on("pointerdown", pegar);
    botao.on("click", pegar);

    tokenObj.addChild(botao);
  } catch (e) {
    // A mãozinha é conforto: sem ela, o botão do HUD continua lá.
    console.warn("Ligeia RPG | não foi possível desenhar a mãozinha:", e);
  }
}

/** Reavalia a marca de todos os equipamentos da cena. */
export function atualizarMaos() {
  const perto = new Map(aoAlcanceDaMao().map((p) => [p.token.id, p.dono]));
  // O Mestre vê a mãozinha em tudo que está no chão: ele não precisa estar
  // ao lado de nada para entregar uma coisa a alguém.
  const mestre = !!globalThis.game?.user?.isGM;
  for (const t of globalThis.canvas?.tokens?.placeables || []) {
    if (!isGroundItem(t.actor)) continue;
    desenharMao(t, mestre || perto.has(t.id));
  }
}

/**
 * Põe o botão da mãozinha no HUD de um equipamento no chão.
 *
 * Duas coisas aqui são deliberadas:
 *
 * 1. O botão COPIA as classes de um irmão já existente no HUD. É o único
 *    jeito de ele sair idêntico aos outros sem fixar nomes de classe que
 *    mudam de versão para versão do Foundry.
 * 2. NÃO leva `data-action`. O HUD é uma aplicação V2 e intercepta cliques
 *    em elementos com esse atributo para despachá-los pela lista de ações
 *    dela; um nome que não está nessa lista é engolido, e o clique não
 *    chega aqui. Sem o atributo, o clique é nosso.
 *
 * @param {TokenHUD} hud
 * @param {HTMLElement|jQuery} html
 */
export function montarBotaoDeMao(hud, html) {
  try {
    const tokenObj = hud?.object;
    if (!isGroundItem(tokenObj?.actor)) return;
    const raiz = html?.[0] ?? html;
    if (!raiz?.querySelector) return;
    if (raiz.querySelector(".lig-pick-up")) return;

    // Um irmão para copiar: é o que garante o mesmo tamanho, a mesma borda
    // e o mesmo fundo dos outros controles.
    const irmao = raiz.querySelector(".control-icon");
    const col = irmao?.parentElement
      || raiz.querySelector(".col.left") || raiz.querySelector(".col.right")
      || raiz.querySelector(".col") || raiz;

    const botao = document.createElement("div");
    botao.className = irmao ? `${irmao.className} lig-pick-up` : "control-icon lig-pick-up";
    botao.classList.remove("active");
    botao.setAttribute("role", "button");
    botao.innerHTML = '<i class="fa-solid fa-hand"></i>';

    botao.dataset.tooltip = globalThis.game?.user?.isGM
      ? "Entregar este equipamento a alguém da cena"
      : "Pegar este equipamento (precisa estar ao lado)";
    botao.title = botao.dataset.tooltip;

    const pegar = async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      hud?.clear?.();
      await cliqueDaMao(tokenObj);
    };
    // Os dois: o HUD do Foundry responde a um ou a outro conforme a versão.
    botao.addEventListener("click", pegar);
    botao.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    col.appendChild(botao);
  } catch (e) {
    console.warn("Ligeia RPG | não foi possível montar o botão de pegar:", e);
  }
}

/** Liga o arraste para o mapa, a marca e o botão do HUD. */
export function registerGroundItemHooks() {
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

  // O botão de pegar, no HUD do equipamento.
  Hooks.on("renderTokenHUD", (hud, html) => montarBotaoDeMao(hud, html));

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

  // A marca acompanha quem anda, quem chega e quem sai.
  for (const gancho of ["canvasReady", "createToken", "deleteToken", "controlToken"]) {
    Hooks.on(gancho, () => atualizarMaos());
  }
  Hooks.on("updateToken", (doc, mudou) => {
    if (mudou?.x === undefined && mudou?.y === undefined) return;
    atualizarMaos();
  });
  Hooks.on("refreshToken", (tk) => {
    if (!isGroundItem(tk?.actor)) return;
    const pode = !!globalThis.game?.user?.isGM
      || aoAlcanceDaMao().some((p) => p.token.id === tk.id);
    desenharMao(tk, pode);
  });
}
