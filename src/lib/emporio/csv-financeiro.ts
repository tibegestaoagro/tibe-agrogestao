import { diaBr, gerarCsv, type ColunaCsv } from "@/lib/csv";
import type { AReceberPorIdadeView, APagarPorVencimentoCsvView, DisponibilidadesView, PosicaoPorLugarView } from "@/lib/actions/emporio-relatorios-financeiro";
import type { ExtratoConsolidadoView } from "@/lib/actions/emporio-financeiro";
import type { FluxoDeCaixaView, FluxoProjetadoView } from "@/lib/actions/emporio-projecao";
import type { PosicaoEntreEmpresasView } from "@/lib/actions/emporio-entre-empresas";

/** As planilhas dos relatórios do dinheiro (Q269): só montam linhas do que a action já devolveu. */

const ROTULO_FAIXA: Record<string, string> = { em_dia: "Em dia", "1-15": "1 a 15 dias", "16-30": "16 a 30 dias", "30+": "Mais de 30 dias" };
const ROTULO_LUGAR: Record<string, string> = { gaveta: "Gaveta", gerencia: "Gerência", conta: "Conta bancária" };

export function csvDoAReceberPorIdade(v: AReceberPorIdadeView): string {
  type L = { cliente: string; loja: string; faixa: string; valor: number; vencimento: string };
  const linhas: L[] = v.customers.flatMap((c) =>
    c.bands.map((b) => ({
      cliente: c.customer_name,
      loja: b.stores.join(", "),
      faixa: ROTULO_FAIXA[b.band] ?? b.band,
      valor: b.total,
      vencimento: diaBr(b.oldest_due),
    })),
  );
  const colunas: ColunaCsv<L>[] = [
    { titulo: "Cliente", valor: (l) => l.cliente },
    { titulo: "Loja", valor: (l) => l.loja },
    { titulo: "Faixa de idade", valor: (l) => l.faixa },
    { titulo: "Valor", valor: (l) => l.valor },
    { titulo: "Vencimento mais antigo", valor: (l) => l.vencimento },
  ];
  return gerarCsv(colunas, linhas);
}

export function csvDoAPagarPorVencimento(v: APagarPorVencimentoCsvView): string {
  type L = { semana: string; id: string; loja: string; conta: string; vencimento: string; valor: number | null; situacao: string };
  const linhas: L[] = v.entries.map((e) => ({
    semana: e.week ? `${diaBr(e.week.de)} a ${diaBr(e.week.ate)}` : "",
    id: e.entry_id,
    loja: e.establishment_name ?? "",
    conta: e.name,
    vencimento: e.due_date ? diaBr(e.due_date) : "Sem vencimento",
    valor: e.total,
    situacao: !e.due_date ? "Sem vencimento" : e.overdue ? "Vencida" : "A vencer",
  }));
  for (const nota of v.notes) linhas.push({ semana: `Nota: ${nota}`, id: "", loja: "", conta: "", vencimento: "", valor: null, situacao: "" });
  const colunas: ColunaCsv<L>[] = [
    { titulo: "Semana", valor: (l) => l.semana },
    { titulo: "Identificador da conta", valor: (l) => l.id },
    { titulo: "Loja", valor: (l) => l.loja },
    { titulo: "Conta", valor: (l) => l.conta },
    { titulo: "Vencimento", valor: (l) => l.vencimento },
    { titulo: "Valor", valor: (l) => l.valor },
    { titulo: "Situação", valor: (l) => l.situacao },
  ];
  return gerarCsv(colunas, linhas);
}

export function csvDaPosicaoPorLugar(v: PosicaoPorLugarView): string {
  const colunas: ColunaCsv<PosicaoPorLugarView["places"][number]>[] = [
    { titulo: "Lugar", valor: (p) => p.name },
    { titulo: "Tipo", valor: (p) => ROTULO_LUGAR[p.kind] ?? p.kind },
    { titulo: "Saldo", valor: (p) => p.balance },
  ];
  return gerarCsv(colunas, v.places);
}

const ROTULO_SITUACAO: Record<string, string> = {
  ok: "Ok",
  usando_limite: "Usando o limite",
  excedido: "Limite excedido",
  limite_vencido: "Limite vencido",
};

/** C35: uma linha por lugar; no fim, os subtotais por empresa e o consolidado (positivos e negativos separados). */
export function csvDasDisponibilidades(v: DisponibilidadesView): string {
  type L = {
    empresa: string;
    lugar: string;
    tipo: string;
    proprio: number | null;
    limite: number | null;
    usado: number | null;
    disponivel: number | null;
    situacao: string;
  };
  const vazia: L = { empresa: "", lugar: "", tipo: "", proprio: null, limite: null, usado: null, disponivel: null, situacao: "" };
  const linhas: L[] = [];
  for (const c of v.companies) {
    for (const p of c.places) {
      linhas.push({
        empresa: c.company_name,
        lugar: p.name,
        tipo: ROTULO_LUGAR[p.kind] ?? p.kind,
        proprio: p.own,
        limite: p.limit,
        usado: p.used,
        disponivel: p.available,
        situacao: ROTULO_SITUACAO[p.situation] ?? p.situation,
      });
    }
  }
  for (const c of v.companies) {
    linhas.push(
      { ...vazia, empresa: c.company_name, lugar: "Soma dos positivos", proprio: c.positive_total },
      { ...vazia, empresa: c.company_name, lugar: "Soma dos negativos", proprio: c.negative_total },
      { ...vazia, empresa: c.company_name, lugar: "Líquido da empresa", proprio: c.net_total, limite: c.limit_total, usado: c.used_total, disponivel: c.available_total },
    );
  }
  linhas.push(
    { ...vazia, empresa: "Consolidado", lugar: "Soma dos positivos", proprio: v.consolidated.positive_total },
    { ...vazia, empresa: "Consolidado", lugar: "Soma dos negativos", proprio: v.consolidated.negative_total },
    {
      ...vazia,
      empresa: "Consolidado",
      lugar: "Líquido",
      proprio: v.consolidated.net_total,
      limite: v.consolidated.limit_total,
      usado: v.consolidated.used_total,
      disponivel: v.consolidated.available_total,
    },
  );
  if (v.consolidated.note) linhas.push({ ...vazia, empresa: `Nota: ${v.consolidated.note}` });
  const colunas: ColunaCsv<L>[] = [
    { titulo: "Empresa", valor: (l) => l.empresa },
    { titulo: "Lugar", valor: (l) => l.lugar },
    { titulo: "Tipo", valor: (l) => l.tipo },
    { titulo: "Próprio", valor: (l) => l.proprio },
    { titulo: "Limite vigente", valor: (l) => l.limite },
    { titulo: "Usado", valor: (l) => l.usado },
    { titulo: "Disponível", valor: (l) => l.disponivel },
    { titulo: "Situação", valor: (l) => l.situacao },
  ];
  return gerarCsv(colunas, linhas);
}

/**
 * C31: o extrato de vários lugares. Uma linha por linha do extrato, e no fim os totais e os saldos (o rótulo na
 * coluna Descrição; o valor na coluna do que ele é, e as internas na coluna Interna).
 */
export function csvDoExtrato(v: ExtratoConsolidadoView): string {
  type L = {
    data: string;
    lugar: string;
    descricao: string;
    contraparte: string;
    entrada: number | null;
    saida: number | null;
    saldo: number | null;
    interna: string | number;
  };
  const vazia: L = { data: "", lugar: "", descricao: "", contraparte: "", entrada: null, saida: null, saldo: null, interna: "" };
  const linhas: L[] = v.lines.map((l) => ({
    data: diaBr(l.occurred_on),
    lugar: l.place.name,
    descricao: l.description,
    contraparte: l.counterparty?.name ?? "",
    entrada: l.direction === "entrada" ? l.amount : null,
    saida: l.direction === "saida" ? l.amount : null,
    saldo: l.running_balance,
    interna: l.internal ? "Sim" : "Não",
  }));
  linhas.push(
    { ...vazia, descricao: "Saldo inicial", saldo: v.opening_balance },
    { ...vazia, descricao: "Entradas externas", entrada: v.totals.inflow_external },
    { ...vazia, descricao: "Saídas externas", saida: v.totals.outflow_external },
    { ...vazia, descricao: "Internas", interna: v.totals.internal },
    { ...vazia, descricao: "Saldo final", saldo: v.closing_balance },
  );
  const colunas: ColunaCsv<L>[] = [
    { titulo: "Data", valor: (l) => l.data },
    { titulo: "Lugar", valor: (l) => l.lugar },
    { titulo: "Descrição", valor: (l) => l.descricao },
    { titulo: "Contraparte", valor: (l) => l.contraparte },
    { titulo: "Entrada", valor: (l) => l.entrada },
    { titulo: "Saída", valor: (l) => l.saida },
    { titulo: "Saldo corrido", valor: (l) => l.saldo },
    { titulo: "Interna", valor: (l) => l.interna },
  ];
  return gerarCsv(colunas, linhas);
}

/**
 * C37: o fluxo de caixa por dia, uma linha por grupo (dia, semana, mês...), com o saldo inicial, as entradas, as saídas,
 * o saldo final e o menor e o maior saldo de fim de dia (com a data). Depois, os blocos que ficam fora dos dias (C38):
 * os atrasados sem previsão e as contas sem vencimento, sem saldo.
 */
export function csvDoFluxoDeCaixa(v: FluxoDeCaixaView): string {
  type L = {
    periodo: string;
    de: string;
    ate: string;
    inicial: number | null;
    entradas: number | null;
    saidas: number | null;
    final: number | null;
    menor: number | null;
    dataMenor: string;
    maior: number | null;
    dataMaior: string;
  };
  const vazia: L = { periodo: "", de: "", ate: "", inicial: null, entradas: null, saidas: null, final: null, menor: null, dataMenor: "", maior: null, dataMaior: "" };
  const linhas: L[] = v.groups.map((g) => ({
    periodo: g.label,
    de: diaBr(g.from),
    ate: diaBr(g.to),
    inicial: g.opening_balance,
    entradas: g.inflow,
    saidas: g.outflow,
    final: g.closing_balance,
    menor: g.min.balance,
    dataMenor: diaBr(g.min.date),
    maior: g.max.balance,
    dataMaior: diaBr(g.max.date),
  }));
  if (v.overdue.count > 0) {
    linhas.push({ ...vazia, periodo: "Atrasados sem previsão", entradas: v.overdue.receivables, saidas: v.overdue.payables });
  }
  if (v.without_due.count > 0) {
    linhas.push({ ...vazia, periodo: `Sem vencimento (${v.without_due.count} conta(s))`, saidas: v.without_due.total });
  }
  if (v.critical_dates.length > 0) {
    linhas.push({ ...vazia, periodo: `Nota: saldo negativo em ${v.critical_dates.map((d) => diaBr(d.date)).join(", ")}` });
  }
  for (const nota of v.notes) linhas.push({ ...vazia, periodo: `Nota: ${nota}` });
  const colunas: ColunaCsv<L>[] = [
    { titulo: "Período", valor: (l) => l.periodo },
    { titulo: "De", valor: (l) => l.de },
    { titulo: "Até", valor: (l) => l.ate },
    { titulo: "Saldo inicial", valor: (l) => l.inicial },
    { titulo: "Entradas", valor: (l) => l.entradas },
    { titulo: "Saídas", valor: (l) => l.saidas },
    { titulo: "Saldo final", valor: (l) => l.final },
    { titulo: "Menor saldo", valor: (l) => l.menor },
    { titulo: "Data do menor saldo", valor: (l) => l.dataMenor },
    { titulo: "Maior saldo", valor: (l) => l.maior },
    { titulo: "Data do maior saldo", valor: (l) => l.dataMaior },
  ];
  return gerarCsv(colunas, linhas);
}

export function csvDaProjecao(v: FluxoProjetadoView): string {
  type L = { semana: string; entradas: number | null; saidas: number | null; saldo: number | null };
  const linhas: L[] = v.weeks.map((w) => ({
    semana: `${diaBr(w.de)} a ${diaBr(w.ate)}`,
    entradas: w.receivables.total,
    saidas: w.payables.total,
    saldo: w.closing_balance,
  }));
  // C19: a faixa dos atrasados fica fora do saldo projetado (saldo vazio), como na tela.
  if (v.overdue.count > 0) {
    linhas.push({ semana: "Atrasados sem previsão", entradas: v.overdue.receivables, saidas: v.overdue.payables, saldo: null });
  }
  for (const nota of v.notes) linhas.push({ semana: `Nota: ${nota}`, entradas: null, saidas: null, saldo: null });
  if (v.without_due.count > 0) {
    linhas.push({
      semana: `Nota: ${v.without_due.count} conta(s) sem vencimento, no total de ${v.without_due.total.toFixed(2).replace(".", ",")}, ficam fora da projeção.`,
      entradas: null,
      saidas: null,
      saldo: null,
    });
  }
  const colunas: ColunaCsv<L>[] = [
    { titulo: "Semana", valor: (l) => l.semana },
    { titulo: "Entradas", valor: (l) => l.entradas },
    { titulo: "Saídas", valor: (l) => l.saidas },
    { titulo: "Saldo projetado", valor: (l) => l.saldo },
  ];
  return gerarCsv(colunas, linhas);
}

/** C59: uma linha por título, com o par, o sentido e as baixas somadas (o estorno é baixa negativa). */
export function csvDaPosicaoEntreEmpresas(v: PosicaoEntreEmpresasView): string {
  type L = { empresa: string; contraparte: string; sentido: string; parcela: number | null; vencimento: string; original: number; liquidado: number; aberto: number; vencido: string };
  const linhas: L[] = v.pairs.flatMap((p) =>
    p.titles.map((t) => ({
      empresa: p.company.name,
      contraparte: p.counterparty.name,
      sentido: t.direction === "receber" ? "A receber" : "A pagar",
      parcela: t.installment_no,
      vencimento: t.due_date ? diaBr(t.due_date) : "Sem vencimento",
      original: t.amount,
      liquidado: Math.round((t.amount - t.open) * 100) / 100,
      aberto: t.open,
      vencido: t.open > 0 && t.due_date !== null && t.due_date < v.until ? "Sim" : "Não",
    })),
  );
  const colunas: ColunaCsv<L>[] = [
    { titulo: "Empresa", valor: (l) => l.empresa },
    { titulo: "Contraparte", valor: (l) => l.contraparte },
    { titulo: "Sentido", valor: (l) => l.sentido },
    { titulo: "Parcela", valor: (l) => (l.parcela === null ? "" : String(l.parcela)) },
    { titulo: "Vencimento", valor: (l) => l.vencimento },
    { titulo: "Original", valor: (l) => l.original },
    { titulo: "Liquidado", valor: (l) => l.liquidado },
    { titulo: "Aberto", valor: (l) => l.aberto },
    { titulo: "Vencido", valor: (l) => l.vencido },
  ];
  return gerarCsv(colunas, linhas);
}
