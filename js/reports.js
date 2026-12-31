export function formatBRL(valor) {
  return (Number(valor) || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

export function buildWhatsAppQuote(pedido) {
  const qtd = Math.max(1, Number(pedido.quantidade) || 1);
  const total = Number(pedido.valor_total) || 0;
  const sinal = Number(((total * (Number(pedido.sinal_pct) || 50)) / 100).toFixed(2));
  const prazo = pedido.data_entrega
    ? pedido.data_entrega.split("-").reverse().join("/")
    : "a combinar";
  const peca = qtd > 1 ? `${qtd}x ${pedido.peca_nome}` : pedido.peca_nome;

  return [
    `Olá${pedido.cliente?.nome ? ` ${pedido.cliente.nome}` : ""}! Tudo bem?`,
    `Segue o orçamento de *${peca}*:`,
    `• Valor total: *${formatBRL(total)}*`,
    `• Entrada sugerida (${pedido.sinal_pct ?? 50}%): *${formatBRL(sinal)}*`,
    `• Previsão de entrega: *${prazo}*`
  ].join("\n");
}

export function buildWhatsAppDelivery(pedido, pagoTotal, faltaReceber) {
  const qtd = Math.max(1, Number(pedido.quantidade) || 1);
  const peca = qtd > 1 ? `${qtd}x ${pedido.peca_nome}` : pedido.peca_nome;
  const linhas = [
    `Olá${pedido.cliente?.nome ? ` ${pedido.cliente.nome}` : ""}! Seu pedido (*${peca}*) está pronto!`,
    `• Total: *${formatBRL(pedido.valor_total)}*`,
    `• Já pago: *${formatBRL(pagoTotal)}*`
  ];
  if (faltaReceber > 0) {
    linhas.push(`• Falta receber: *${formatBRL(faltaReceber)}*`);
  } else {
    linhas.push(`• Pagamento quitado!`);
  }
  return linhas.join("\n");
}

export function buildCosturaAIReport(state, metrics) {
  const linhas = [
    "PROMPT PARA IA: Analise este relatório mensal de COSTURA sob encomenda. Aponte: 1) 3 gargalos de tempo ou margem, 2) peças que parecem 'ralo de hora', 3) retrabalho e rateio de rotas (ex.: Boqueirão), 4) 1 ação prática para o próximo mês. Responda em português direto.",
    "",
    "--- DADOS COSTURA ---",
    `Pedidos concluídos no recorte: ${metrics.concluidosCount}`,
    `Pedidos em aberto: ${metrics.abertosCount} (${metrics.horasFila.toFixed(1)}h na fila)`,
    `Faturamento bruto: ${formatBRL(metrics.faturamento)}`,
    `Lucro líquido real: ${formatBRL(metrics.lucro)}`,
    `Ganho médio por hora: ${formatBRL(metrics.ganhoHoraMedio)}/h`,
    `Retrabalhos registrados: ${metrics.retrabalhosCount}`,
    `Total rateado em viagens: ${formatBRL(metrics.viagensTotal)}`,
    "",
    "Top peças por lucro/hora:"
  ];

  metrics.rankingPecas.slice(0, 8).forEach((item, idx) => {
    linhas.push(
      `${idx + 1}. ${item.nome} | Qtd: ${item.qtd} | Lucro: ${formatBRL(item.lucro)} | ${formatBRL(item.ganhoHora)}/h | Tempo: ${item.tempoMin} min`
    );
  });

  if (metrics.ralosHora.length) {
    linhas.push("", "Alerta 'Ralo de Hora' (fatura bem, mas R$/h abaixo da meta):");
    metrics.ralosHora.slice(0, 5).forEach((r) => {
      linhas.push(`- ${r.nome}: ${formatBRL(r.valorTotal)} em ${r.tempoMin} min (${formatBRL(r.ganhoHora)}/h)`);
    });
  }

  return linhas.join("\n");
}

export function buildCasaAIReport(state, casaMetrics) {
  const linhas = [
    "PROMPT PARA IA: Analise este relatório de CASA & DESPESAS (isolado da costura/Shopee). Identifique: 1) categorias acima da média, 2) impacto de mercado vs. cartão, 3) risco de cobertura no mês e 4) 1 ajuste prático. Responda em português direto.",
    "",
    "--- DADOS CASA & DESPESAS ---",
    `Contas a pagar (pendentes/vencidas): ${formatBRL(casaMetrics.aPagar)}`,
    `Contas pagas no mês: ${formatBRL(casaMetrics.pagas)}`,
    `Atrasadas: ${casaMetrics.atrasadas} | Vencendo em até 5 dias: ${casaMetrics.proximas5d}`,
    `Mercado no recorte: ${formatBRL(casaMetrics.mercado)}`,
    `Parcelas futuras (radar): ${formatBRL(casaMetrics.parcelasFuturas)}`,
    `Receitas líquidas (Costura + Shopee + Extra): ${formatBRL(casaMetrics.entradasLiquidas)}`,
    `Falta cobrir no mês: ${formatBRL(casaMetrics.faltaCobrir)}`,
    "",
    "Acertos / Empréstimos internos (não somados ao consumo):"
  ];

  const abertos = (state.acertos_internos || []).filter((a) => a.status === "aberto");
  if (!abertos.length) {
    linhas.push("- Nenhum acerto em aberto.");
  } else {
    abertos.forEach((a) => {
      const dir = a.direcao === "ela_deve" ? "Ela deve a" : "Devem a ela:";
      linhas.push(`- ${dir} ${a.pessoa}: ${formatBRL(a.valor)} (${a.motivo || "sem motivo"})`);
    });
  }

  return linhas.join("\n");
}