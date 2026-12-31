import { loadState, saveState, getSyncQueue, clearSyncQueue, exportBackupJSON } from "./store.js";
import {
  calcKmCost,
  calcMovingAverage,
  isOutlierPrice,
  allocateTripCost,
  getDeadlineSemaphore,
  getBillSemaphore,
  calcOrderTotals
} from "./calc.js";
import {
  estimateOrderWithAI,
  parseStatementWithAI,
  parseCatalogHistoryWithAI
} from "./ai.js";
import {
  formatBRL,
  buildWhatsAppQuote,
  buildWhatsAppDelivery,
  buildCosturaAIReport,
  buildCasaAIReport
} from "./reports.js";
import {
  drawRevenueProfitChart,
  drawTimeComparisonChart,
  drawExpensesByCategoryChart
} from "./charts.js";
import {
  pushStateToCloud,
  listenCloudState,
  onCloudAuthChange,
  loginWithGoogle,
  logoutCloud
} from "./cloud.js";
let state = loadState();
let activeTab = "costura";
let costuraSubtab = "abertos";
let resumoScope = "all";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function applyTheme() {
  const tema = state.config?.tema === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = tema;
}

function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function showToast(msg) {
  const toast = $("#toast");
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, 2800);
}

function updateSyncUI() {
  const online = navigator.onLine;
  const queueCount = getSyncQueue().length;
  const text = online
    ? (queueCount ? `Sincronizando (${queueCount})` : "Online")
    : `Offline (${queueCount} pendente)`;
  const attr = online ? "online" : "offline";

  ["#sync-status", "#sync-status-mobile"].forEach((sel) => {
    const el = $(sel);
    if (el) el.dataset.state = attr;
  });
  ["#sync-text", "#sync-text-mobile"].forEach((sel) => {
    const el = $(sel);
    if (el) el.textContent = text;
  });
}

function persist(label = "update") {
  saveState(state, label);
  pushStateToCloud(state);
  updateSyncUI();
  renderAll();
}

function getKitCost(kitId, quantidade = 1) {
  const kit = (state.kits_embalagem || []).find((k) => k.id === kitId) || state.kits_embalagem?.[0];
  if (!kit) return 0;
  const unitSum = (kit.itens || []).reduce((acc, item) => {
    const ins = (state.insumos || []).find((i) => i.id === item.insumo_id);
    return acc + (Number(ins?.preco_medio) || 0) * (Number(item.qtd) || 1);
  }, 0);
  return Number((unitSum * Math.max(1, Number(quantidade) || 1)).toFixed(2));
}

function getTripAllocationMap() {
  const map = {};
  (state.viagens || []).forEach((v) => {
    const part = allocateTripCost(v, state.pedidos_costura || []);
    Object.entries(part).forEach(([pid, val]) => {
      map[pid] = Number(((map[pid] || 0) + val).toFixed(2));
    });
  });
  return map;
}

function openModal(title, bodyHtml, footerButtons = []) {
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML = bodyHtml;
  const footer = $("#modal-footer");
  footer.innerHTML = "";

  footerButtons.forEach((btnCfg) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `btn ${btnCfg.className || "btn-secondary"}`;
    b.textContent = btnCfg.label;
    b.addEventListener("click", () => btnCfg.onClick?.());
    footer.appendChild(b);
  });

  $("#modal-backdrop").hidden = false;
}

function closeModal() {
  $("#modal-backdrop").hidden = true;
}

function setTab(tabName) {
  activeTab = tabName;
  const titles = {
    costura: ["Costura", "Pedidos em aberto, prazos e orçamentos"],
    shopee: ["Shopee", "Lotes com frete diluído, embalagens e lucro"],
    casa: ["Casa & Despesas", "Boletos, semáforo de 5 dias, faturas e acertos"],
    resumo: ["Resumo", "Gráficos, ralo de hora e relatórios para IA"]
  };
  const [t, s] = titles[tabName] || ["Ateliê & Casa", ""];
  $("#page-title").textContent = t;
  $("#page-subtitle").textContent = s;

  $$(".tab-panel").forEach((p) => {
    const match = p.dataset.tabPanel === tabName;
    p.hidden = !match;
    p.classList.toggle("is-active", match);
  });
  $$(".nav-btn, .bottom-btn").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.tab === tabName);
  });
  if (tabName === "resumo") renderCharts();
}

function copyText(txt, msg = "Copiado!") {
  navigator.clipboard?.writeText(txt).then(() => showToast(msg)).catch(() => {
    openModal("Copiar texto", `<textarea rows="12" style="width:100%">${txt}</textarea>`, [
      { label: "Fechar", onClick: closeModal }
    ]);
  });
}

function renderCostura() {
  const tripMap = getTripAllocationMap();
  const pedidos = state.pedidos_costura || [];
  const abertos = pedidos.filter((p) => p.status_producao !== "concluido");
  const concluidos = pedidos.filter((p) => p.status_producao === "concluido");

  const horasFila = abertos.reduce((acc, p) => acc + (Number(p.tempo_estimado_min) || 0) / 60, 0);
  const faltaReceber = abertos.reduce((acc, p) => {
    const emb = getKitCost(p.kit_embalagem_id, p.quantidade);
    const t = calcOrderTotals(p, tripMap[p.id] || 0, emb);
    return acc + t.faltaReceber;
  }, 0);

  let lucroMes = 0;
  let somaHoras = 0;
  concluidos.forEach((p) => {
    const emb = getKitCost(p.kit_embalagem_id, p.quantidade);
    const t = calcOrderTotals(p, tripMap[p.id] || 0, emb);
    lucroMes += t.lucroLiquido;
    somaHoras += (Number(p.tempo_real_min) || Number(p.tempo_estimado_min) || 0) / 60;
  });

  $("#kpi-costura-abertos").textContent = String(abertos.length);
  $("#kpi-costura-horas").textContent = `${horasFila.toFixed(1)}h na fila`;
  $("#kpi-costura-receber").textContent = formatBRL(faltaReceber);
  $("#kpi-costura-lucro").textContent = formatBRL(lucroMes);
  $("#kpi-costura-hora-media").textContent = `Média ${formatBRL(somaHoras ? lucroMes / somaHoras : 0)}/h`;

  const badge = $("#badge-costura");
  badge.hidden = abertos.length === 0;
  badge.textContent = String(abertos.length);

  const urgentCount = abertos.filter((p) => getDeadlineSemaphore(p.data_entrega, p.status_producao).level === "danger").length;
  const alertEl = $("#costura-alertas");
  if (urgentCount > 0 || horasFila >= 20) {
    alertEl.hidden = false;
    alertEl.textContent = `Atenção: ${urgentCount} pedido(s) urgente(s)/atrasado(s) · ${horasFila.toFixed(1)}h previstas na fila.`;
  } else {
    alertEl.hidden = true;
  }

  const listEl = $("#costura-lista");
  if (costuraSubtab === "catalogo") {
    listEl.innerHTML = (state.catalogo_base || []).map((c) => `
      <article class="card card--ok">
        <strong>${c.peca_nome}</strong>
        <div>Tempo base: ${c.tempo_min} min · Valor base: ${formatBRL(c.valor_cobrado)}</div>
        <small>Materiais: ${c.materiais_resumo || "-"} · Origem: ${c.origem}</small>
      </article>
    `).join("") || `<div class="card">Nenhuma peça no catálogo ainda.</div>`;
    return;
  }

  if (costuraSubtab === "insumos") {
    listEl.innerHTML = (state.insumos || []).map((i) => {
      const low = i.tipo === "embalagem" && i.estoque_atual <= i.estoque_minimo;
      return `
        <article class="card ${low ? "card--warn" : "card--ok"}">
          <strong>${i.nome}</strong> <span class="badge ${low ? "badge--warn" : "badge--ok"}">${i.tipo}</span>
          <div>Média: ${formatBRL(i.preco_medio)} / ${i.unidade}</div>
          ${i.tipo === "embalagem" ? `<small>Estoque: ${i.estoque_atual} (mín. ${i.estoque_minimo})</small>` : ""}
        </article>
      `;
    }).join("");
    return;
  }

  const source = costuraSubtab === "abertos" ? abertos : concluidos;
  if (!source.length) {
    listEl.innerHTML = `<div class="card">Nenhum pedido aqui no momento.</div>`;
    return;
  }

  listEl.innerHTML = source.map((p) => {
    const sem = getDeadlineSemaphore(p.data_entrega, p.status_producao);
    const emb = getKitCost(p.kit_embalagem_id, p.quantidade);
    const t = calcOrderTotals(p, tripMap[p.id] || 0, emb);
    const qtdLabel = t.qtd > 1 ? ` (${t.qtd}x)` : "";
    return `
      <article class="card card--${sem.level}">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
          <div>
            <strong>${p.peca_nome}${qtdLabel}</strong>
            <div><small>${p.cliente?.nome || "Cliente"} · ${p.cliente?.telefone || ""}</small></div>
          </div>
          <span class="badge badge--${sem.level}">${sem.label}</span>
        </div>
        <div style="margin-top:8px">
          Total: <strong>${formatBRL(p.valor_total)}</strong> · Pago: ${formatBRL(t.pagoTotal)} · Falta: <strong class="${t.faltaReceber ? "is-warn" : "is-positive"}">${formatBRL(t.faltaReceber)}</strong>
        </div>
        <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px">
          <button class="btn btn-sm btn-secondary" data-action="pay" data-id="${p.id}">+ Pagamento</button>
          <button class="btn btn-sm btn-outline" data-action="wa" data-id="${p.id}">WhatsApp</button>
          <button class="btn btn-sm btn-secondary" data-action="edit" data-id="${p.id}">Editar</button>
          ${p.status_producao !== "concluido"
            ? `<button class="btn btn-sm btn-primary" data-action="finish" data-id="${p.id}">Concluir</button>`
            : ""}
        </div>
      </article>
    `;
  }).join("");
}

function renderShopee() {
  const lotes = state.shopee_lotes || [];
  const vendas = state.shopee_vendas || [];
  const estoqueTotal = lotes.reduce((a, l) => a + (Number(l.estoque_restante) || 0), 0);
  const alertas = lotes.filter((l) => (Number(l.estoque_restante) || 0) <= 3).length;
  const investido = lotes.reduce((a, l) => a + (Number(l.estoque_restante) || 0) * (Number(l.custo_unit_real) || 0), 0);
  const lucro = vendas.reduce((a, v) => a + (Number(v.lucro_liquido) || 0), 0);

  $("#kpi-shopee-estoque").textContent = `${estoqueTotal} un`;
  $("#kpi-shopee-alertas").textContent = `${alertas} itens acabando`;
  $("#kpi-shopee-investido").textContent = formatBRL(investido);
  $("#kpi-shopee-lucro").textContent = formatBRL(lucro);

  $("#shopee-lista").innerHTML = lotes.map((l) => {
    const low = (Number(l.estoque_restante) || 0) <= 3;
    return `
      <article class="card ${low ? "card--warn" : "card--ok"}">
        <strong>${l.produto}</strong>
        <div>Estoque: <strong>${l.estoque_restante} un</strong> · Custo unit. real (c/ frete): <strong>${formatBRL(l.custo_unit_real)}</strong></div>
        <small>Lote inicial: ${l.quantidade} un · Frete: ${formatBRL(l.frete_lote)}</small>
      </article>
    `;
  }).join("") || `<div class="card">Nenhum lote cadastrado na Shopee ainda.</div>`;
}

function computeCasaMetrics() {
  const contas = state.contas_casa || [];
  let aPagar = 0, pagas = 0, atrasadas = 0, proximas5d = 0, mercado = 0;

  contas.forEach((c) => {
    const val = Number(c.valor_final) || 0;
    if (c.categoria === "mercado") mercado += val;
    if (c.status === "pago") {
      pagas += val;
    } else {
      aPagar += val;
      const sem = getBillSemaphore(c);
      if (sem.level === "danger") atrasadas++;
      if (sem.level === "warn") proximas5d++;
    }
  });

  const parcelasFuturas = (state.parcelas_futuras || []).reduce((a, p) => a + (Number(p.valor_restante) || 0), 0);
  const lucroCostura = (state.pedidos_costura || [])
    .filter((p) => p.status_producao === "concluido")
    .reduce((a, p) => a + calcOrderTotals(p, getTripAllocationMap()[p.id] || 0, getKitCost(p.kit_embalagem_id, p.quantidade)).lucroLiquido, 0);
  const lucroShopee = (state.shopee_vendas || []).reduce((a, v) => a + (Number(v.lucro_liquido) || 0), 0);
  const extra = (state.renda_extra || []).reduce((a, r) => a + (Number(r.valor) || 0), 0);
  const entradasLiquidas = lucroCostura + lucroShopee + extra;
  const faltaCobrir = Math.max(0, Number((aPagar - entradasLiquidas).toFixed(2)));

  return { aPagar, pagas, atrasadas, proximas5d, mercado, parcelasFuturas, entradasLiquidas, faltaCobrir, lucroCostura, lucroShopee, extra };
}

function renderCasa() {
  const m = computeCasaMetrics();
  $("#kpi-casa-apagar").textContent = formatBRL(m.aPagar);
  $("#kpi-casa-semaforo").textContent = `${m.atrasadas} atrasadas · ${m.proximas5d} em 5d`;
  $("#kpi-casa-mercado").textContent = formatBRL(m.mercado);
  $("#kpi-casa-parcelas").textContent = `Parcelas futuras: ${formatBRL(m.parcelasFuturas)}`;
  $("#kpi-casa-cobertura").textContent = formatBRL(m.faltaCobrir);

  const badge = $("#badge-casa");
  const alertTotal = m.atrasadas + m.proximas5d;
  badge.hidden = alertTotal === 0;
  badge.textContent = String(alertTotal);

  const contas = [...(state.contas_casa || [])].sort((a, b) => {
    const rank = { danger: 0, warn: 1, ok: 2, paid: 3 };
    return (rank[getBillSemaphore(a).level] ?? 9) - (rank[getBillSemaphore(b).level] ?? 9);
  });

  $("#casa-lista").innerHTML = contas.map((c) => {
    const sem = getBillSemaphore(c);
    return `
      <article class="card card--${sem.level}">
        <div style="display:flex;justify-content:space-between;gap:8px">
          <strong>${c.nome}</strong>
          <span class="badge badge--${sem.level}">${sem.label}</span>
        </div>
        <div style="margin-top:6px">Valor: <strong>${formatBRL(c.valor_final)}</strong> · Venc.: ${c.vencimento || "-"}</div>
        <div style="margin-top:10px;display:flex;gap:8px">
          ${c.status !== "pago" ? `<button class="btn btn-sm btn-primary" data-pay-bill="${c.id}">Marcar Paga</button>` : ""}
        </div>
      </article>
    `;
  }).join("") || `<div class="card">Nenhuma conta cadastrada ainda.</div>`;

  const abertos = (state.acertos_internos || []).filter((a) => a.status === "aberto");
  $("#casa-acertos-resumo").innerHTML = abertos.length
    ? `<div class="card card--warn"><strong>Acertos / Empréstimos em aberto:</strong><ul>${
        abertos.map((a) => `<li>${a.direcao === "ela_deve" ? "Deve a" : "Receber de"} <b>${a.pessoa}</b>: ${formatBRL(a.valor)} (${a.motivo || ""})</li>`).join("")
      }</ul></div>`
    : "";
}

function renderCharts() {
  const m = computeCasaMetrics();
  const totalGastosCasa = m.aPagar + m.pagas;
  const saldoFinal = m.entradasLiquidas - totalGastosCasa;

  $("#res-lucro-costura").textContent = formatBRL(m.lucroCostura);
  $("#res-lucro-shopee").textContent = formatBRL(m.lucroShopee);
  $("#res-gastos-casa").textContent = formatBRL(totalGastosCasa);
  const saldoEl = $("#res-saldo-final");
  saldoEl.textContent = formatBRL(saldoFinal);
  saldoEl.className = `kpi-value ${saldoFinal >= 0 ? "is-positive" : "is-danger"}`;

  const seriesMap = new Map();
  if (resumoScope !== "shopee") {
    (state.pedidos_costura || []).filter((p) => p.status_producao === "concluido").forEach((p) => {
      const day = p.data_entrega || new Date().toISOString().slice(0, 10);
      const t = calcOrderTotals(p, getTripAllocationMap()[p.id] || 0, getKitCost(p.kit_embalagem_id, p.quantidade));
      const cur = seriesMap.get(day) || { label: day.slice(5), revenue: 0, profit: 0 };
      cur.revenue += Number(p.valor_total) || 0;
      cur.profit += t.lucroLiquido;
      seriesMap.set(day, cur);
    });
  }
  if (resumoScope !== "costura") {
    (state.shopee_vendas || []).forEach((v) => {
      const day = v.data || new Date().toISOString().slice(0, 10);
      const cur = seriesMap.get(day) || { label: day.slice(5), revenue: 0, profit: 0 };
      cur.revenue += Number(v.valor_venda) || 0;
      cur.profit += Number(v.lucro_liquido) || 0;
      seriesMap.set(day, cur);
    });
  }
  const series = Array.from(seriesMap.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v);
  drawRevenueProfitChart($("#chart-revenue-profit"), series);

  const timeItems = (state.pedidos_costura || [])
    .filter((p) => p.status_producao === "concluido")
    .map((p) => ({
      label: p.peca_nome,
      est: Number(p.tempo_estimado_min) || 0,
      real: Number(p.tempo_real_min) || Number(p.tempo_estimado_min) || 0
    }));
  drawTimeComparisonChart($("#chart-time-avg"), timeItems);

  const cats = ["mercado", "energia", "moradia", "cartao", "outros"].map((cat) => {
    const items = (state.contas_casa || []).filter((c) => (c.categoria || "outros") === cat);
    const atual = items.reduce((a, c) => a + (Number(c.valor_final) || 0), 0);
    const media = items.reduce((a, c) => a + (Number(c.valor_base_media) || Number(c.valor_final) || 0), 0) / (items.length || 1);
    return { categoria: cat, atual, media };
  });
  drawExpensesByCategoryChart($("#chart-expenses-cat"), cats);

  const metaHora = state.config?.costura?.valor_hora_alvo || 30;
  const ralos = (state.pedidos_costura || [])
    .filter((p) => p.status_producao === "concluido")
    .map((p) => {
      const t = calcOrderTotals(p, getTripAllocationMap()[p.id] || 0, getKitCost(p.kit_embalagem_id, p.quantidade));
      return { nome: p.peca_nome, valorTotal: p.valor_total, tempoMin: p.tempo_real_min || p.tempo_estimado_min || 0, ganhoHora: t.ganhoHora };
    })
    .filter((r) => r.tempoMin > 0 && r.ganhoHora < metaHora * 0.75);

  $("#resumo-ralo-hora").innerHTML = ralos.length
    ? `<div class="card card--warn"><strong>Detetor de Ralo de Hora (abaixo de ${formatBRL(metaHora * 0.75)}/h):</strong><ul>${
        ralos.map((r) => `<li>${r.nome}: ${formatBRL(r.ganhoHora)}/h em ${r.tempoMin} min</li>`).join("")
      }</ul></div>`
    : "";
}

function openNovoPedidoModal(pedidoExistente = null) {
  const sinalPadrao = pedidoExistente?.sinal_pct ?? state.config.costura.sinal_padrao_pct ?? 50;
  const qtdPadrao = pedidoExistente?.quantidade ?? 1;
  const rotaOptions = (state.config.rotas || [])
    .map((r) => `<option value="${r.id}">${r.nome} (${r.km_ida_volta} km)</option>`)
    .join("");

  openModal(
    pedidoExistente ? "Editar Pedido" : "Novo Pedido / Orçamento",
    `
      <label>Peça<br><input id="f-peca" type="text" value="${pedidoExistente?.peca_nome || ""}" style="width:100%;min-height:44px" placeholder="Ex: Pijama de ursinhos"></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Cliente<br><input id="f-cli-nome" type="text" value="${pedidoExistente?.cliente?.nome || ""}" style="width:100%;min-height:44px"></label>
        <label>Telefone (WhatsApp)<br><input id="f-cli-tel" type="tel" value="${pedidoExistente?.cliente?.telefone || ""}" style="width:100%;min-height:44px"></label>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
        <label>Quantidade<br><input id="f-qtd" type="number" min="1" value="${qtdPadrao}" style="width:100%;min-height:44px"></label>
        <label>Valor Total (R$)<br><input id="f-total" type="number" step="0.01" value="${pedidoExistente?.valor_total || ""}" style="width:100%;min-height:44px"></label>
        <label>Sinal (%)<br><input id="f-sinal" type="number" min="0" max="100" value="${sinalPadrao}" style="width:100%;min-height:44px"></label>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Entrega<br><input id="f-data" type="date" value="${pedidoExistente?.data_entrega || ""}" style="width:100%;min-height:44px"></label>
        <label>Tempo estimado (min)<br><input id="f-tempo" type="number" value="${pedidoExistente?.tempo_estimado_min || 90}" style="width:100%;min-height:44px"></label>
      </div>
      <label>Rota / Deslocamento (opcional)<br>
        <select id="f-rota" style="width:100%;min-height:44px">
          <option value="">Sem viagem vinculada</option>
          ${rotaOptions}
        </select>
      </label>
      <button class="btn btn-outline" id="btn-ia-estimar" type="button">✨ Estimar com IA (usa Catálogo Base)</button>
      <div id="ia-estimativa-box" style="font-size:0.9rem;color:var(--ink-muted)"></div>
    `,
    [
      { label: "Cancelar", onClick: closeModal },
      {
        label: "Salvar",
        className: "btn-primary",
        onClick: () => {
          const peca = $("#f-peca").value.trim();
          if (!peca) return showToast("Informe o nome da peça.");
          const qtd = Math.max(1, Number($("#f-qtd").value) || 1);
          const total = Number($("#f-total").value) || 0;
          const sinalPct = Math.min(100, Math.max(0, Number($("#f-sinal").value) || 0));
          const sinalValor = Number(((total * sinalPct) / 100).toFixed(2));
          const rotaId = $("#f-rota").value;

          if (rotaId) {
            const rota = (state.config.rotas || []).find((r) => r.id === rotaId);
            if (rota) {
              const custoKm = calcKmCost(state.config.veiculo);
              state.viagens.push({
                id: uid("vg"),
                rota_id: rota.id,
                data: new Date().toISOString().slice(0, 10),
                km_total: rota.km_ida_volta,
                custo_total: Number((rota.km_ida_volta * custoKm).toFixed(2)),
                modo_rateio: "igual",
                pedidos_ids: [pedidoExistente?.id || "pending"]
              });
            }
          }

          if (pedidoExistente) {
            pedidoExistente.peca_nome = peca;
            pedidoExistente.cliente = { nome: $("#f-cli-nome").value.trim(), telefone: $("#f-cli-tel").value.trim() };
            pedidoExistente.quantidade = qtd;
            pedidoExistente.valor_total = total;
            pedidoExistente.sinal_pct = sinalPct;
            pedidoExistente.data_entrega = $("#f-data").value;
            pedidoExistente.tempo_estimado_min = Number($("#f-tempo").value) || 0;
          } else {
            const id = uid("ped");
            const lastTrip = state.viagens[state.viagens.length - 1];
            if (lastTrip && lastTrip.pedidos_ids.includes("pending")) {
              lastTrip.pedidos_ids = lastTrip.pedidos_ids.map((x) => (x === "pending" ? id : x));
            }
            state.pedidos_costura.unshift({
              id,
              peca_nome: peca,
              cliente: { nome: $("#f-cli-nome").value.trim(), telefone: $("#f-cli-tel").value.trim() },
              quantidade: qtd,
              data_entrega: $("#f-data").value,
              status_producao: "aprovado",
              tempo_estimado_min: Number($("#f-tempo").value) || 0,
              tempo_real_min: null,
              materiais: [],
              kit_embalagem_id: "kit_costura",
              valor_total: total,
              sinal_pct: sinalPct,
              pagamentos: sinalValor > 0 ? [{ data: new Date().toISOString().slice(0, 10), valor: sinalValor, tipo: "sinal" }] : [],
              retrabalho: false
            });
          }
          persist("pedido_save");
          closeModal();
          showToast("Pedido salvo!");
        }
      }
    ]
  );

  $("#btn-ia-estimar")?.addEventListener("click", async () => {
    const res = await estimateOrderWithAI(
      state.config.gemini_endpoint,
      {
        descricao: $("#f-peca").value,
        quantidade: Number($("#f-qtd").value) || 1,
        tempo_informado_min: Number($("#f-tempo").value) || 0,
        catalogo_base: state.catalogo_base
      },
      state.config.gemini_api_key
    );
    $("#f-tempo").value = res.tempo_estimado_min;
    $("#ia-estimativa-box").textContent = `Sugestão: ${res.tempo_estimado_min} min · Base: ${res.pecas_similares.join(", ") || "geral"} · ${res.alertas.join(" ")}`;
  });
}

function openNovaContaModal() {
  openModal(
    "Nova Conta / Boleto",
    `
      <label>Nome<br><input id="c-nome" type="text" style="width:100%;min-height:44px" placeholder="Ex: Luz COPEL, Mercado"></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Categoria<br>
          <select id="c-cat" style="width:100%;min-height:44px">
            <option value="energia">Energia</option>
            <option value="mercado">Mercado</option>
            <option value="moradia">Moradia / Água</option>
            <option value="cartao">Cartão</option>
            <option value="outros">Outros</option>
          </select>
        </label>
        <label>Vencimento<br><input id="c-venc" type="date" style="width:100%;min-height:44px"></label>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Média base (R$)<br><input id="c-base" type="number" step="0.01" style="width:100%;min-height:44px"></label>
        <label>Ajuste + / - (R$)<br><input id="c-delta" type="number" step="0.01" value="0" style="width:100%;min-height:44px"></label>
      </div>
    `,
    [
      { label: "Cancelar", onClick: closeModal },
      {
        label: "Salvar",
        className: "btn-primary",
        onClick: () => {
          const nome = $("#c-nome").value.trim();
          if (!nome) return showToast("Informe o nome da conta.");
          const cat = $("#c-cat").value;
          const base = Number($("#c-base").value) || 0;
          const delta = Number($("#c-delta").value) || 0;
          const finalVal = Number((base + delta).toFixed(2));

          const existing = (state.contas_casa || []).filter((x) => x.categoria === cat && x.valor_base_media > 0);
          const avgAtual = existing.length ? existing.reduce((a, b) => a + b.valor_base_media, 0) / existing.length : base;
          const outlier = isOutlierPrice(finalVal, avgAtual);

          state.contas_casa.push({
            id: uid("cta"),
            nome,
            categoria: cat,
            vencimento: $("#c-venc").value,
            valor_base_media: base,
            ajuste_delta: delta,
            valor_final: finalVal,
            status: "pendente",
            outlier
          });
          persist("conta_add");
          closeModal();
          showToast(outlier ? "Conta salva (marcada como fora da média)." : "Conta salva!");
        }
      }
    ]
  );
}

function openImportarCatalogoModal() {
  openModal(
    "Importar Peças Antigas (Costura)",
    `
      <p style="margin:0;color:var(--ink-muted)">Cole uma peça por linha com o valor cobrado no final (ex.: <i>Barra de calça 25</i>). Elas entram direto no <b>Catálogo Base</b>.</p>
      <textarea id="catalogo-raw" rows="8" style="width:100%" placeholder="Barra de calça 25&#10;Pijama infantil 95&#10;Troca de zíper 35"></textarea>
    `,
    [
      { label: "Cancelar", onClick: closeModal },
      {
        label: "Importar para Catálogo",
        className: "btn-primary",
        onClick: async () => {
          const items = await parseCatalogHistoryWithAI(
            state.config.gemini_endpoint,
            $("#catalogo-raw").value,
            state.config.gemini_api_key
          );
          items.forEach((it) => {
            state.catalogo_base.push({
              id: uid("cat"),
              peca_nome: it.peca_nome || "Peça",
              categoria: it.categoria || "importado",
              tempo_min: Number(it.tempo_min) || 60,
              materiais_resumo: it.materiais_resumo || "",
              valor_cobrado: Number(it.valor_cobrado) || 0,
              origem: "importado"
            });
          });
          persist("catalogo_import");
          closeModal();
          showToast(`${items.length} peça(s) importada(s) para o Catálogo Base!`);
        }
      }
    ]
  );
}

function openImportarFaturaModal() {
  openModal(
    "Importar Fatura / Despesas (IA)",
    `
      <p style="margin:0;color:var(--ink-muted)">Cole linhas da fatura (Nubank ou outros cartões). A IA separa Casa, Mercado, Costura e Shopee.</p>
      <textarea id="fatura-raw" rows="8" style="width:100%" placeholder="CONDOR SUPER 245,90&#10;ARMAZEM TECIDOS 89,50&#10;SHOPEE BR 64,00"></textarea>
    `,
    [
      { label: "Cancelar", onClick: closeModal },
      {
        label: "Organizar e Salvar",
        className: "btn-primary",
        onClick: async () => {
          const items = await parseStatementWithAI(
            state.config.gemini_endpoint,
            $("#fatura-raw").value,
            state.config.gemini_api_key
          );
          items.forEach((it) => {
            if (it.escopo_sugerido === "casa") {
              state.contas_casa.push({
                id: uid("cta"),
                nome: it.descricao_limpa,
                categoria: it.categoria_sugerida || "cartao",
                vencimento: it.data,
                valor_base_media: it.valor,
                ajuste_delta: 0,
                valor_final: it.valor,
                status: "pendente"
              });
            } else if (it.escopo_sugerido === "costura") {
              state.catalogo_base.push({
                id: uid("cat"),
                peca_nome: it.descricao_limpa,
                categoria: "importado",
                tempo_min: 60,
                materiais_resumo: it.descricao_limpa,
                valor_cobrado: it.valor,
                origem: "importado"
              });
            }
          });
          persist("fatura_import");
          closeModal();
          showToast(`${items.length} item(ns) importado(s)!`);
        }
      }
    ]
  );
}

function openConfigModal() {
  openModal(
    "Configurações & Backup",
    `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Gasolina (R$/L)<br><input id="cfg-gas" type="number" step="0.01" value="${state.config.veiculo.preco_gasolina_litro}" style="width:100%;min-height:44px"></label>
        <label>Consumo (km/L)<br><input id="cfg-km" type="number" step="0.1" value="${state.config.veiculo.consumo_km_l}" style="width:100%;min-height:44px"></label>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Valor/hora alvo (R$)<br><input id="cfg-hora" type="number" value="${state.config.costura.valor_hora_alvo}" style="width:100%;min-height:44px"></label>
        <label>Sinal padrão (%)<br><input id="cfg-sinal" type="number" value="${state.config.costura.sinal_padrao_pct}" style="width:100%;min-height:44px"></label>
      </div>
      <label>Chave API Gemini (salva só neste aparelho)<br><input id="cfg-api-key" type="password" value="${state.config.gemini_api_key || ""}" style="width:100%;min-height:44px" placeholder="AIza..."></label>
      <label>Endpoint Gemini (opcional)<br><input id="cfg-ai" type="url" value="${state.config.gemini_endpoint || ""}" style="width:100%;min-height:44px" placeholder="https://..."></label>
      <label>Tema do app<br>
        <select id="cfg-tema" style="width:100%;min-height:44px">
          <option value="light" ${state.config.tema !== "dark" ? "selected" : ""}>Claro (padrão)</option>
          <option value="dark" ${state.config.tema === "dark" ? "selected" : ""}>Escuro</option>
        </select>
      </label>
      <button class="btn btn-primary" id="btn-google-login" type="button">🔐 Conectar Google (Sincronia)</button>
<button class="btn btn-secondary" id="btn-google-logout" type="button">Sair da conta Google</button>
      <button class="btn btn-outline" id="btn-export-json" type="button">⬇️ Baixar Backup JSON</button>
    `,
    [
      { label: "Fechar", onClick: closeModal },
      {
        label: "Salvar",
        className: "btn-primary",
        onClick: () => {
          state.config.veiculo.preco_gasolina_litro = Number($("#cfg-gas").value) || 0;
          state.config.veiculo.consumo_km_l = Number($("#cfg-km").value) || 10;
          state.config.costura.valor_hora_alvo = Number($("#cfg-hora").value) || 30;
          state.config.costura.sinal_padrao_pct = Number($("#cfg-sinal").value) || 50;
          state.config.gemini_api_key = $("#cfg-api-key").value.trim();
          state.config.gemini_endpoint = $("#cfg-ai").value.trim();
          state.config.tema = $("#cfg-tema").value === "dark" ? "dark" : "light";
          applyTheme();
          persist("config_save");
          closeModal();
          showToast("Configurações salvas!");
        }
      }
    ]
  );
  $("#btn-export-json")?.addEventListener("click", () => exportBackupJSON(state));
$("#btn-google-login")?.addEventListener("click", async () => {
  try {
    await loginWithGoogle();
    showToast("Conectado ao Google! Sincronizando...");
    closeModal();
  } catch (err) {
    showToast("Não foi possível entrar: " + (err?.message || "erro"));
  }
});
$("#btn-google-logout")?.addEventListener("click", async () => {
  await logoutCloud();
  showToast("Conta desconectada.");
});
}

function renderAll() {
  renderCostura();
  renderShopee();
  renderCasa();
  if (activeTab === "resumo") renderCharts();
}

function bindEvents() {
  $$(".nav-btn, .bottom-btn").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $$(".subtab-btn").forEach((b) => b.addEventListener("click", () => {
    costuraSubtab = b.dataset.subtab;
    $$(".subtab-btn").forEach((x) => x.classList.toggle("is-active", x === b));
    renderCostura();
  }));

  $("#modal-close").addEventListener("click", closeModal);
  $("#modal-backdrop").addEventListener("click", (e) => { if (e.target === $("#modal-backdrop")) closeModal(); });

  $("#btn-novo-pedido").addEventListener("click", () => openNovoPedidoModal());
  $("#fab-quick-add").addEventListener("click", () => {
    if (activeTab === "casa") openNovaContaModal();
    else openNovoPedidoModal();
  });

  $("#btn-nova-conta").addEventListener("click", openNovaContaModal);
  $("#btn-importar-fatura").addEventListener("click", openImportarFaturaModal);
  $("#btn-importar-historico").addEventListener("click", openImportarCatalogoModal);

  ["#btn-open-config", "#btn-open-config-mobile"].forEach((s) => $(s)?.addEventListener("click", openConfigModal));

  ["#btn-open-extra", "#btn-open-extra-mobile"].forEach((s) => $(s)?.addEventListener("click", () => {
    openModal("Renda Extra", `<label>Descrição<br><input id="ex-desc" type="text" style="width:100%;min-height:44px"></label><label>Valor (R$)<br><input id="ex-val" type="number" step="0.01" style="width:100%;min-height:44px"></label>`, [
      { label: "Cancelar", onClick: closeModal },
      {
        label: "Salvar",
        className: "btn-primary",
        onClick: () => {
          const val = Number($("#ex-val").value) || 0;
          if (val <= 0) return;
          state.renda_extra.push({ id: uid("ex"), descricao: $("#ex-desc").value.trim() || "Extra", valor: val, data: new Date().toISOString().slice(0, 10) });
          persist("extra_add");
          closeModal();
          showToast("Renda extra registrada!");
        }
      }
    ]);
  }));

  $("#btn-copiar-ia-costura").addEventListener("click", () => {
    const pedidos = state.pedidos_costura || [];
    const concluidos = pedidos.filter((p) => p.status_producao === "concluido");
    const abertos = pedidos.filter((p) => p.status_producao !== "concluido");
    const map = getTripAllocationMap();
    const ranking = concluidos.map((p) => {
      const t = calcOrderTotals(p, map[p.id] || 0, getKitCost(p.kit_embalagem_id, p.quantidade));
      return { nome: p.peca_nome, qtd: p.quantidade || 1, lucro: t.lucroLiquido, ganhoHora: t.ganhoHora, tempoMin: p.tempo_real_min || p.tempo_estimado_min || 0, valorTotal: p.valor_total };
    }).sort((a, b) => b.ganhoHora - a.ganhoHora);

    const meta = state.config.costura.valor_hora_alvo || 30;
    const report = buildCosturaAIReport(state, {
      concluidosCount: concluidos.length,
      abertosCount: abertos.length,
      horasFila: abertos.reduce((a, p) => a + (Number(p.tempo_estimado_min) || 0) / 60, 0),
      faturamento: concluidos.reduce((a, p) => a + (Number(p.valor_total) || 0), 0),
      lucro: ranking.reduce((a, r) => a + r.lucro, 0),
      ganhoHoraMedio: ranking.length ? ranking.reduce((a, r) => a + r.ganhoHora, 0) / ranking.length : 0,
      retrabalhosCount: pedidos.filter((p) => p.retrabalho).length,
      viagensTotal: (state.viagens || []).reduce((a, v) => a + (Number(v.custo_total) || 0), 0),
      rankingPecas: ranking,
      ralosHora: ranking.filter((r) => r.tempoMin > 0 && r.ganhoHora < meta * 0.75)
    });
    copyText(report, "Relatório de Costura copiado para IA!");
  });

  $("#btn-copiar-ia-casa").addEventListener("click", () => {
    const m = computeCasaMetrics();
    copyText(buildCasaAIReport(state, m), "Relatório de Casa copiado para IA!");
  });

  $("#costura-lista").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const pedido = state.pedidos_costura.find((p) => p.id === btn.dataset.id);
    if (!pedido) return;

    if (btn.dataset.action === "edit") return openNovoPedidoModal(pedido);
    if (btn.dataset.action === "wa") {
      const t = calcOrderTotals(pedido, getTripAllocationMap()[pedido.id] || 0, getKitCost(pedido.kit_embalagem_id, pedido.quantidade));
      const msg = pedido.status_producao === "concluido"
        ? buildWhatsAppDelivery(pedido, t.pagoTotal, t.faltaReceber)
        : buildWhatsAppQuote(pedido);
      copyText(msg, "Mensagem de WhatsApp copiada!");
    }
    if (btn.dataset.action === "pay") {
      openModal("Registrar Pagamento", `<label>Valor recebido (R$)<br><input id="pay-val" type="number" step="0.01" style="width:100%;min-height:44px"></label>`, [
        { label: "Cancelar", onClick: closeModal },
        {
          label: "Confirmar",
          className: "btn-primary",
          onClick: () => {
            const val = Number($("#pay-val").value) || 0;
            if (val <= 0) return;
            pedido.pagamentos = pedido.pagamentos || [];
            pedido.pagamentos.push({ data: new Date().toISOString().slice(0, 10), valor: val, tipo: "parcial" });
            persist("order_pay");
            closeModal();
            showToast("Pagamento registrado!");
          }
        }
      ]);
    }
    if (btn.dataset.action === "finish") {
      pedido.status_producao = "concluido";
      pedido.tempo_real_min = pedido.tempo_real_min ?? pedido.tempo_estimado_min;
      const kit = (state.kits_embalagem || []).find((k) => k.id === pedido.kit_embalagem_id);
      (kit?.itens || []).forEach((it) => {
        const ins = state.insumos.find((i) => i.id === it.insumo_id);
        if (ins) ins.estoque_atual = Math.max(0, (Number(ins.estoque_atual) || 0) - (Number(it.qtd) || 1) * (pedido.quantidade || 1));
      });
      state.catalogo_base.push({
        id: uid("cat"),
        peca_nome: pedido.peca_nome,
        categoria: "concluido",
        tempo_min: pedido.tempo_real_min || 60,
        materiais_resumo: (pedido.materiais || []).map((m) => m.nome).join(", "),
        valor_cobrado: pedido.valor_total,
        origem: "concluido_app"
      });
      persist("order_finish");
      showToast("Pedido concluído e adicionado ao catálogo!");
    }
  });

  $("#casa-lista").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-pay-bill]");
    if (!btn) return;
    const conta = state.contas_casa.find((c) => c.id === btn.dataset.payBill);
    if (!conta) return;
    conta.status = "pago";
    if (conta.valor_final > 0) {
      const avg = calcMovingAverage(conta.historico_valores || [conta.valor_base_media || conta.valor_final], conta.valor_final);
      conta.historico_valores = avg.historico;
      conta.valor_base_media = avg.media;
    }
    persist("bill_paid");
    showToast("Conta marcada como paga!");
  });

  window.addEventListener("online", () => { clearSyncQueue(); updateSyncUI(); showToast("Conexão restaurada!"); });
  window.addEventListener("offline", updateSyncUI);
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

applyTheme();
bindEvents();
updateSyncUI();

let stopCloudListener = null;

onCloudAuthChange((user) => {
  if (stopCloudListener) {
    stopCloudListener();
    stopCloudListener = null;
  }
  if (user) {
    stopCloudListener = listenCloudState((remoteState) => {
      state = remoteState;
      saveState(state, "cloud_sync");
      applyTheme();
      renderAll();
      showToast("Sincronizado da nuvem!");
    });
  }
});

renderAll();