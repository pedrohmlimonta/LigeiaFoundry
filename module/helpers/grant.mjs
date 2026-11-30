/**
 * CONCEDER ITENS — pôr uma habilidade, um traço ou um equipamento no alvo
 * ===========================================================================
 * Uma ação pode COLOCAR itens na ficha de quem ela atinge. Arrasta-se o item
 * para a ação, como se faz com as criaturas da conjuração e com as formas da
 * transformação, e quem for atingido recebe uma CÓPIA dele.
 *
 * Cada item concedido é de um de dois tipos:
 *
 *  - PERMANENTE: entra na ficha e fica. Sai como qualquer outro item, à mão.
 *
 *  - LIGADO AO EFEITO: entra junto de um efeito e vai embora com ele. O
 *    efeito guarda os ids do que concedeu; quando ele sai da ficha — pelo ✕,
 *    pela duração acabando, por uma dissipação —, os itens somem junto.
 *
 * O desenho é o mesmo dos vínculos de sustentação e da transformação: quem
 * manda é a PRESENÇA DO EFEITO, e um reconciliador em updateActor compara o
 * antes e o depois. Assim todo caminho que tira o efeito tira os itens, sem
 * precisar que cada caminho saiba disso.
 *
 * Uma habilidade concedida NÃO custa XP de quem a recebeu: ela não foi
 * comprada, foi emprestada. É por isso que ela entra marcada com `granted`.
 */

/** O cardápio de itens que a ação concede (os utilizáveis). */
export function cardapioDeConcessao(action) {
  return (action?.grants || [])
    .map((g, index) => ({ ...g, index }))
    .filter((g) => g && g.enabled !== false && g.itemUuid);
}

/**
 * As durações que uma concessão aceita: "ligado ao efeito" mais todas as
 * de sempre. É a lista do seletor de cada item na ficha da ação.
 */
export const GRANT_DURATION_MODES = {
  effect: "Enquanto o efeito durar",
  rounds: "Em rodadas",
  scene: "Até o fim da cena",
  hour: "Horas",
  day: "Dias",
  week: "Semanas",
  month: "Meses",
  year: "Anos",
  permanent: "Permanente",
};

/**
 * Como esta entrada dura. Trata o campo antigo, de quando a escolha era só
 * "fica" ou "sai com o efeito".
 *
 * @param {object} g  uma entrada de action.grants
 * @returns {string} a chave de GRANT_DURATION_MODES
 */
export function grantDurationModeOf(g) {
  const modo = String(g?.durationMode || "").trim();
  if (modo && modo in GRANT_DURATION_MODES) return modo;
  return g?.permanent ? "permanent" : "effect";
}

/** Tipos de item que podem ser concedidos. */
export const GRANTABLE_TYPES = ["habilidade", "traco", "equipamento", "magia"];

/** O rótulo de cada tipo, para as caixas e a ficha. */
export const GRANTABLE_LABELS = {
  habilidade: "Habilidade",
  traco: "Traço",
  equipamento: "Equipamento",
  magia: "Magia",
};

/**
 * Cria na ficha do alvo as cópias dos itens que a ação concede.
 *
 * Tudo passa pelo relé do Mestre: quem concede raramente é dono da ficha de
 * quem recebe.
 *
 * @param {Actor} alvo
 * @param {Array} entradas  retorno de cardapioDeConcessao
 * @param {{source?: string}} opts
 * @returns {Promise<{criados:Array<{id:string,name:string,permanent:boolean}>, avisos:string[]}>}
 */
export async function concederItens(alvo, entradas, { source = "" } = {}) {
  const criados = [];
  const avisos = [];
  if (!alvo || !entradas?.length) return { criados, avisos };

  const paraCriar = [];
  const marcas = [];
  for (const g of entradas) {
    let origem = null;
    try { origem = await fromUuid(g.itemUuid); } catch (e) { origem = null; }
    if (!origem) { avisos.push(`${g.itemName || "item"} (não encontrado)`); continue; }
    if (!GRANTABLE_TYPES.includes(origem.type)) {
      avisos.push(`${origem.name} (${origem.type} não pode ser concedido)`);
      continue;
    }
    const dados = origem.toObject();
    delete dados._id;
    dados.system = dados.system || {};
    // MARCA DE NASCENÇA: este item foi concedido, não comprado. É o que
    // impede uma habilidade emprestada de cobrar XP de quem a recebeu, e o
    // que permite reconhecê-la depois.
    const modo = grantDurationModeOf(g);
    dados.system.granted = {
      enabled: true,
      source: source || "",
      permanent: modo === "permanent",
    };
    // A habilidade emprestada chega PRONTA PARA USAR. Uma de modo "ativo"
    // nasceria desligada, e aí o efeito dela não valeria enquanto ninguém
    // a ligasse — mas quem a ligou foi o efeito que a trouxe.
    if (dados.system.mode === "active") dados.system.active = true;
    paraCriar.push(dados);
    marcas.push({
      name: origem.name,
      modo,
      quantidade: g.durationRounds ?? "0",
      permanent: modo === "permanent",
    });
  }
  if (!paraCriar.length) return { criados, avisos };

  const { createItemsAsGM } = await import("./gm-proxy.mjs");
  const res = await createItemsAsGM(alvo, paraCriar);
  if (!res?.ok) {
    avisos.push(res?.error || "o Mestre não respondeu");
    return { criados, avisos };
  }
  (res.ids || []).forEach((id, i) => {
    if (!id) return;
    criados.push({ id, ...(marcas[i] || { name: "item", modo: "effect", permanent: false }) });
  });
  return { criados, avisos };
}

/**
 * Tira da ficha os itens que um efeito havia concedido.
 *
 * Chamada quando o efeito sai, por qualquer caminho. Os permanentes ficam:
 * eles nunca estiveram presos ao efeito.
 *
 * @param {Actor} actor
 * @param {object} ae  o efeito aplicado que saiu
 * @returns {Promise<string[]>} os nomes do que foi tirado
 */
export async function retirarConcessoes(actor, ae) {
  const ids = (ae?.granted?.itemIds || []).filter(Boolean);
  if (!ids.length) return [];
  const existem = ids.filter((id) => actor?.items?.get?.(id));
  if (!existem.length) return [];
  const nomes = existem.map((id) => actor.items.get(id)?.name).filter(Boolean);
  const { deleteItemsAsGM } = await import("./gm-proxy.mjs");
  const res = await deleteItemsAsGM(actor, existem);
  if (!res?.ok) {
    console.warn("Ligeia | não foi possível retirar os itens concedidos:", res);
    return [];
  }
  return nomes;
}

/**
 * Reconcilia as concessões de uma ficha depois de ela mudar.
 *
 * Mesmo desenho dos vínculos de sustentação: o efeito sumiu ou foi
 * desligado, então o que ele emprestava volta.
 *
 * @param {Actor} actor
 * @param {Array} antes  os efeitos com concessão, como estavam
 * @returns {Promise<string[]>} os nomes do que foi tirado
 */
export async function syncGrantLinks(actor, antes) {
  if (!Array.isArray(antes) || !antes.length) return [];
  const agora = new Map(
    (actor?.system?.appliedEffects || []).filter((ae) => ae.fxId).map((ae) => [ae.fxId, ae]),
  );
  const tirados = [];
  for (const ae of antes) {
    if (!ae?.granted?.itemIds?.length) continue;
    const atual = agora.get(ae.fxId);
    const saiu = !atual || atual.disabled || !atual.granted?.itemIds?.length;
    if (!saiu) continue;
    tirados.push(...(await retirarConcessoes(actor, ae)));
  }
  return tirados;
}

/** O retrato das concessões de uma ficha, para o preUpdateActor guardar. */
export function snapshotGrantLinks(actor) {
  return (actor?.system?.appliedEffects || [])
    .filter((ae) => ae?.granted?.itemIds?.length)
    .map((ae) => foundry.utils.deepClone(ae));
}

/** Este item veio de uma concessão (e não foi comprado)? */
export function isGranted(item) {
  return !!item?.system?.granted?.enabled;
}
