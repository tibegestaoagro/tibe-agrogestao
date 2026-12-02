import { diaBr, gerarCsv, type ColunaCsv } from "@/lib/csv";
import type { AReceberPorIdadeView, APagarPorVencimentoCsvView, PosicaoPorLugarView } from "@/lib/actions/emporio-relatorios-financeiro";
import type { ExtratoConsolidadoView } from "@/lib/actions/emporio-financeiro";
import type { FluxoProjetadoView } from "@/lib/actions/emporio-projecao";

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
