async function callGeminiDirect(apiKey, systemPrompt, userContent) {
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userContent }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    }
  );
  if (!r.ok) throw new Error("HTTP " + r.status);
  const data = await r.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  return JSON.parse(text);
}

export async function estimateOrderWithAI(endpoint, payload, apiKey = "") {
  if (!navigator.onLine || (!endpoint && !apiKey)) {
    return fallbackEstimate(payload);
  }
  try {
    if (apiKey) {
      const prompt = 'Retorne APENAS JSON válido: {"pecas_similares":[],"tempo_estimado_min":90,"materiais_sugeridos":[{"nome":"","qtd":1,"unidade":"m"}],"alertas":[]}. Não calcule moeda.';
      const data = await callGeminiDirect(apiKey, prompt, JSON.stringify(payload || {}));
      return normalizeEstimate(data, payload);
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "estimate_order", payload })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return normalizeEstimate(data, payload);
  } catch {
    return fallbackEstimate(payload);
  }
}

export async function parseStatementWithAI(endpoint, rawText, apiKey = "") {
  if (!navigator.onLine || (!endpoint && !apiKey)) {
    return fallbackParseStatement(rawText);
  }
  try {
    if (apiKey) {
      const prompt = 'Retorne APENAS JSON válido: {"items":[{"data":"YYYY-MM-DD","descricao_limpa":"","valor":0,"escopo_sugerido":"casa|costura|shopee","categoria_sugerida":"mercado|energia|moradia|cartao|outros","confianca":0.8}]}.';
      const data = await callGeminiDirect(apiKey, prompt, String(rawText || ""));
      return Array.isArray(data?.items) ? data.items : fallbackParseStatement(rawText);
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "parse_statement", rawText })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : fallbackParseStatement(rawText);
  } catch {
    return fallbackParseStatement(rawText);
  }
}

export async function parseCatalogHistoryWithAI(endpoint, rawText, apiKey = "") {
  if (!navigator.onLine || (!endpoint && !apiKey)) {
    return fallbackParseCatalog(rawText);
  }
  try {
    if (apiKey) {
      const prompt = 'Retorne APENAS JSON válido: {"items":[{"peca_nome":"","categoria":"importado","tempo_min":60,"materiais_resumo":"","valor_cobrado":0,"origem":"importado"}]}.';
      const data = await callGeminiDirect(apiKey, prompt, String(rawText || ""));
      return Array.isArray(data?.items) ? data.items : fallbackParseCatalog(rawText);
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "parse_catalog_history", rawText })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : fallbackParseCatalog(rawText);
  } catch {
    return fallbackParseCatalog(rawText);
  }
}

function normalizeEstimate(data, payload) {
  return {
    source: "gemini",
    pecas_similares: Array.isArray(data?.pecas_similares) ? data.pecas_similares.slice(0, 3) : [],
    tempo_estimado_min: Number(data?.tempo_estimado_min) || Number(payload.tempo_informado_min) || 90,
    materiais_sugeridos: Array.isArray(data?.materiais_sugeridos) ? data.materiais_sugeridos : [],
    alertas: Array.isArray(data?.alertas) ? data.alertas : []
  };
}

function fallbackEstimate(payload) {
  const catalog = payload.catalogo_base || [];
  const desc = (payload.descricao || "").toLowerCase();
  const match = catalog.find((item) =>
    desc.split(/\s+/).some((w) => w.length > 3 && item.peca_nome.toLowerCase().includes(w))
  );
  const qtd = Math.max(1, Number(payload.quantidade) || 1);
  const baseMin = Number(payload.tempo_informado_min) || Number(match?.tempo_min) || 90;

  return {
    source: "local_fallback",
    pecas_similares: match ? [match.peca_nome] : [],
    tempo_estimado_min: Math.round(baseMin * qtd),
    materiais_sugeridos: match?.materiais_resumo
      ? [{ nome: match.materiais_resumo, qtd, unidade: "un" }]
      : [],
    alertas: ["Estimativa local (sem conexão com API Gemini). Revise o tempo e os tecidos."]
  };
}

function fallbackParseStatement(rawText) {
  const lines = (rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items = [];
  for (const line of lines) {
    const match = line.match(/(-?\d+[.,]\d{2})\s*$/);
    const valor = match ? Math.abs(Number(match[1].replace(",", "."))) : 0;
    const desc = line.replace(match ? match[0] : "", "").trim() || "Lançamento";
    const lower = desc.toLowerCase();

    let escopo_sugerido = "casa";
    let categoria_sugerida = "cartao";
    if (lower.includes("mercado") || lower.includes("condor") || lower.includes("festval") || lower.includes("acougue")) {
      categoria_sugerida = "mercado";
    } else if (lower.includes("shopee")) {
      escopo_sugerido = "shopee";
      categoria_sugerida = "estoque";
    } else if (lower.includes("tecido") || lower.includes("ziper") || lower.includes("linha") || lower.includes("armarinho")) {
      escopo_sugerido = "costura";
      categoria_sugerida = "insumo";
    }

    items.push({
      data: new Date().toISOString().slice(0, 10),
      descricao_limpa: desc,
      valor,
      escopo_sugerido,
      categoria_sugerida,
      confianca: match ? 0.7 : 0.4
    });
  }
  return items;
}

function fallbackParseCatalog(rawText) {
  return (rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/(\d+[.,]?\d*)\s*$/);
      const valor_cobrado = m ? Number(m[1].replace(",", ".")) : 0;
      const peca_nome = line.replace(m ? m[0] : "", "").replace(/[-–—|]+$/, "").trim() || "Peça";
      return {
        peca_nome,
        categoria: "importado",
        tempo_min: 60,
        materiais_resumo: "",
        valor_cobrado,
        origem: "importado"
      };
    });
}