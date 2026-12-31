import { formatBRL } from "./reports.js";

function prepCanvas(canvas) {
  if (!canvas) return null;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(280, rect.width || canvas.parentElement?.clientWidth || 320);
  const height = Number(canvas.getAttribute("height")) || 210;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

export function drawRevenueProfitChart(canvas, series) {
  const prep = prepCanvas(canvas);
  if (!prep) return;
  const { ctx, width, height } = prep;
  const pad = { top: 16, right: 14, bottom: 28, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  if (!series.length) {
    ctx.fillStyle = "#54615d";
    ctx.font = "13px system-ui";
    ctx.fillText("Sem lançamentos no período.", pad.left, pad.top + 30);
    return;
  }

  const maxVal = Math.max(
    10,
    ...series.map((d) => Math.max(d.revenue || 0, d.profit || 0))
  );

  // Grade horizontal
  ctx.strokeStyle = "#e6e2d8";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();

    const val = maxVal * (1 - i / 4);
    ctx.fillStyle = "#54615d";
    ctx.font = "11px system-ui";
    ctx.fillText(`R$${Math.round(val)}`, 4, y + 4);
  }

  const plotLine = (key, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    series.forEach((pt, idx) => {
      const x = pad.left + (series.length === 1 ? plotW / 2 : (idx / (series.length - 1)) * plotW);
      const y = pad.top + plotH - ((pt[key] || 0) / maxVal) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };

  plotLine("revenue", "#1d4ed8");
  plotLine("profit", "#1d6f42");

  // Rótulos início/fim
  ctx.fillStyle = "#54615d";
  ctx.font = "11px system-ui";
  ctx.fillText(series[0].label, pad.left, height - 8);
  if (series.length > 1) {
    const last = series[series.length - 1].label;
    ctx.fillText(last, Math.max(pad.left, width - pad.right - 56), height - 8);
  }
}

export function drawTimeComparisonChart(canvas, items) {
  const prep = prepCanvas(canvas);
  if (!prep) return;
  const { ctx, width, height } = prep;
  const pad = { top: 14, right: 12, bottom: 32, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  if (!items.length) {
    ctx.fillStyle = "#54615d";
    ctx.font = "13px system-ui";
    ctx.fillText("Conclua pedidos para comparar tempo estimado vs. real.", pad.left, pad.top + 30);
    return;
  }

  const slice = items.slice(-6);
  const maxMin = Math.max(30, ...slice.map((i) => Math.max(i.est || 0, i.real || 0)));
  const groupW = plotW / slice.length;

  slice.forEach((item, idx) => {
    const x0 = pad.left + idx * groupW + groupW * 0.16;
    const barW = Math.max(8, groupW * 0.28);

    const estH = ((item.est || 0) / maxMin) * plotH;
    const realH = ((item.real || 0) / maxMin) * plotH;

    ctx.fillStyle = "#93c5fd";
    ctx.fillRect(x0, pad.top + plotH - estH, barW, estH);

    ctx.fillStyle = item.real > item.est * 1.25 ? "#b42318" : "#1f4e46";
    ctx.fillRect(x0 + barW + 4, pad.top + plotH - realH, barW, realH);

    ctx.fillStyle = "#54615d";
    ctx.font = "10px system-ui";
    ctx.fillText((item.label || "").slice(0, 10), x0, height - 10);
  });
}

export function drawExpensesByCategoryChart(canvas, rows) {
  const prep = prepCanvas(canvas);
  if (!prep) return;
  const { ctx, width, height } = prep;

  if (!rows.length) {
    ctx.fillStyle = "#54615d";
    ctx.font = "13px system-ui";
    ctx.fillText("Sem despesas categorizadas ainda.", 16, 40);
    return;
  }

  const maxVal = Math.max(10, ...rows.map((r) => Math.max(r.atual || 0, r.media || 0)));
  const rowH = Math.min(34, (height - 16) / rows.length);

  rows.slice(0, 6).forEach((row, idx) => {
    const y = 10 + idx * rowH;
    const labelW = 105;
    const barMax = Math.max(40, width - labelW - 95);

    ctx.fillStyle = "#18201e";
    ctx.font = "12px system-ui";
    ctx.fillText(row.categoria, 6, y + 16);

    const avgW = ((row.media || 0) / maxVal) * barMax;
    const curW = ((row.atual || 0) / maxVal) * barMax;

    ctx.fillStyle = "#dcd8ce";
    ctx.fillRect(labelW, y + 4, avgW, 16);

    ctx.fillStyle = (row.atual || 0) > (row.media || 0) * 1.2 ? "#b42318" : "#1f4e46";
    ctx.fillRect(labelW, y + 9, curW, 11);

    ctx.fillStyle = "#54615d";
    ctx.font = "11px system-ui";
    ctx.fillText(formatBRL(row.atual || 0), labelW + barMax + 8, y + 16);
  });
}