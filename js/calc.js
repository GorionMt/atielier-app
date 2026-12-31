export function calcKmCost(veiculo) {
  const consumo = Number(veiculo?.consumo_km_l) || 10;
  const preco = Number(veiculo?.preco_gasolina_litro) || 0;
  const desgaste = Number(veiculo?.desgaste_extra_km) || 0;
  return (preco / consumo) + desgaste;
}

export function calcBatchUnitCost(valorLote, freteLote, qtd) {
  const q = Math.max(1, Number(qtd) || 1);
  return ((Number(valorLote) || 0) + (Number(freteLote) || 0)) / q;
}

export function calcMovingAverage(historico, novoValor, maxItens = 5) {
  const arr = Array.isArray(historico) ? [...historico] : [];
  if (typeof novoValor === "number" && !Number.isNaN(novoValor)) {
    arr.push(novoValor);
  }
  const trimmed = arr.slice(-maxItens);
  const avg = trimmed.length ? trimmed.reduce((a, b) => a + b, 0) / trimmed.length : 0;
  return { historico: trimmed, media: Number(avg.toFixed(2)) };
}

export function isOutlierPrice(valor, mediaAtual) {
  if (!mediaAtual || mediaAtual <= 0) return false;
  const ratio = valor / mediaAtual;
  return ratio > 2.2 || ratio < 0.4;
}

export function allocateTripCost(viagem, pedidos) {
  const total = Number(viagem?.custo_total) || 0;
  const ids = Array.isArray(viagem?.pedidos_ids) ? viagem.pedidos_ids : [];
  const mapa = {};
  if (!ids.length) return mapa;

  if (viagem.modo_rateio === "unico") {
    mapa[ids[0]] = Number(total.toFixed(2));
    return mapa;
  }

  if (viagem.modo_rateio === "proporcional") {
    const selecionados = pedidos.filter((p) => ids.includes(p.id));
    const somaValores = selecionados.reduce((acc, p) => acc + (Number(p.valor_total) || 0), 0);
    if (somaValores > 0) {
      selecionados.forEach((p) => {
        mapa[p.id] = Number((total * ((Number(p.valor_total) || 0) / somaValores)).toFixed(2));
      });
      return mapa;
    }
  }

  const porPedido = total / ids.length;
  ids.forEach((id) => {
    mapa[id] = Number(porPedido.toFixed(2));
  });
  return mapa;
}

export function getDeadlineSemaphore(dataEntregaISO, statusProducao) {
  if (statusProducao === "concluido") return { level: "done", label: "Concluído" };
  if (!dataEntregaISO) return { level: "ok", label: "Sem prazo" };

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const entrega = new Date(`${dataEntregaISO}T00:00:00`);
  const diffDays = Math.round((entrega - hoje) / 86400000);

  if (diffDays < 0) return { level: "danger", label: `Atrasado (${Math.abs(diffDays)}d)` };
  if (diffDays === 0) return { level: "danger", label: "Entrega hoje" };
  if (diffDays <= 2) return { level: "danger", label: `Urgente (${diffDays}d)` };
  if (diffDays <= 5) return { level: "warn", label: `Perto (${diffDays}d)` };
  return { level: "ok", label: `Em ${diffDays}d` };
}

export function getBillSemaphore(conta) {
  if (conta.status === "pago") return { level: "paid", label: "Paga" };
  if (!conta.vencimento) return { level: "ok", label: "Sem data" };

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const venc = new Date(`${conta.vencimento}T00:00:00`);
  const diffDays = Math.round((venc - hoje) / 86400000);

  if (diffDays < 0) return { level: "danger", label: `Vencida há ${Math.abs(diffDays)}d` };
  if (diffDays <= 5) return { level: "warn", label: diffDays === 0 ? "Vence hoje" : `Vence em ${diffDays}d` };
  return { level: "ok", label: `Em ${diffDays}d` };
}

export function calcOrderTotals(pedido, deslocamentoAlocado = 0, embalagemCusto = 0) {
  const qtd = Math.max(1, Number(pedido.quantidade) || 1);
  const materiaisTotal = (pedido.materiais || []).reduce(
    (acc, m) => acc + ((Number(m.qtd) || 0) * (Number(m.preco_unit) || 0)),
    0
  );
  const custoBase = materiaisTotal + (Number(embalagemCusto) || 0) + (Number(deslocamentoAlocado) || 0);
  const pagoTotal = (pedido.pagamentos || []).reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
  const valorTotal = Number(pedido.valor_total) || 0;
  const faltaReceber = Math.max(0, Number((valorTotal - pagoTotal).toFixed(2)));
  const lucroLiquido = Number((valorTotal - custoBase).toFixed(2));
  const horasReais = (Number(pedido.tempo_real_min) || Number(pedido.tempo_estimado_min) || 0) / 60;
  const ganhoHora = horasReais > 0 ? Number((lucroLiquido / horasReais).toFixed(2)) : 0;

  return { qtd, materiaisTotal, custoBase, pagoTotal, faltaReceber, lucroLiquido, ganhoHora };
}