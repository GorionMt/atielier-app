const STORAGE_KEY = "atelie_casa_state_v1";
const SYNC_QUEUE_KEY = "atelie_casa_sync_queue_v1";

export const DEFAULT_STATE = {
  config: {
    veiculo: { consumo_km_l: 12, preco_gasolina_litro: 5.99, desgaste_extra_km: 0.15 },
    rotas: [
      { id: "boqeirao", nome: "Boqueirão", km_ida_volta: 22 },
      { id: "centro", nome: "Centro", km_ida_volta: 18 }
    ],
    costura: {
      valor_hora_alvo: 30,
      margem_recomendada_pct: 30,
      reserva_imprevisto_pct: 12,
      sinal_padrao_pct: 50,
      escala_tempo_pct: 100
    },
    shopee: { comissao_pct: 14, taxa_fixa_pedido: 4, margem_alvo_pct: 20 },
    cartao: { dia_fechamento: 18, dia_vencimento: 25 },
    tema: "light", // "light" | "dark"
    tema: "light", // "light" | "dark"
    gemini_api_key: "",
    gemini_endpoint: ""
  },
  insumos: [
    { id: "emb_sacola", tipo: "embalagem", nome: "Sacola de entrega", unidade: "un", preco_medio: 0.45, estoque_atual: 80, estoque_minimo: 15, historico_precos: [0.45] },
    { id: "emb_etiqueta", tipo: "embalagem", nome: "Etiqueta / Tag", unidade: "un", preco_medio: 0.2, estoque_atual: 120, estoque_minimo: 25, historico_precos: [0.2] },
    { id: "mat_tricoline", tipo: "material", nome: "Tricoline", unidade: "m", preco_medio: 32, estoque_atual: 0, estoque_minimo: 0, historico_precos: [32] }
  ],
  kits_embalagem: [
    {
      id: "kit_costura",
      contexto: "costura",
      nome: "Kit Padrão Costura",
      padrao: true,
      itens: [
        { insumo_id: "emb_sacola", qtd: 1 },
        { insumo_id: "emb_etiqueta", qtd: 1 }
      ]
    },
    {
      id: "kit_shopee",
      contexto: "shopee",
      nome: "Kit Padrão Shopee",
      padrao: true,
      itens: [
        { insumo_id: "emb_sacola", qtd: 1 },
        { insumo_id: "emb_etiqueta", qtd: 1 }
      ]
    }
  ],
  catalogo_base: [
    { id: "cat_1", peca_nome: "Barra de calça", categoria: "ajuste", tempo_min: 30, materiais_resumo: "Linha", valor_cobrado: 25, origem: "importado" },
    { id: "cat_2", peca_nome: "Pijama infantil", categoria: "sob_encomenda", tempo_min: 150, materiais_resumo: "1.5m malha + elástico", valor_cobrado: 95, origem: "importado" }
  ],
  pedidos_costura: [],
  viagens: [],
  shopee_lotes: [],
  shopee_vendas: [],
  contas_casa: [],
  parcelas_futuras: [],
  acertos_internos: [],
  renda_extra: []
};

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      config: {
        ...structuredClone(DEFAULT_STATE.config),
        ...(parsed.config || {}),
        veiculo: { ...structuredClone(DEFAULT_STATE.config.veiculo), ...(parsed.config?.veiculo || {}) },
        costura: { ...structuredClone(DEFAULT_STATE.config.costura), ...(parsed.config?.costura || {}) },
        shopee: { ...structuredClone(DEFAULT_STATE.config.shopee), ...(parsed.config?.shopee || {}) },
        cartao: { ...structuredClone(DEFAULT_STATE.config.cartao), ...(parsed.config?.cartao || {}) }
      }
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state, actionLabel = "update") {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (!navigator.onLine) {
    const queue = getSyncQueue();
    queue.push({ id: `q_${Date.now()}`, actionLabel, at: new Date().toISOString() });
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
  }
}

export function getSyncQueue() {
  try {
    return JSON.parse(localStorage.getItem(SYNC_QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

export function clearSyncQueue() {
  localStorage.removeItem(SYNC_QUEUE_KEY);
}

export function exportBackupJSON(state) {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `backup-atelie-casa-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}