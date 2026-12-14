import { formatarNumero } from "@/lib/emporio/numeracao";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigir, exigirUma } from "@/lib/emporio/papel";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { comSaldoCorrido } from "@/lib/emporio/saldo-projetado";
import { normalizar } from "@/lib/emporio/dinheiro-telas";
import { fimDeHojeEmBrasilia } from "@/lib/emporio/data-da-baixa";
import { dataCalendario, inicioDoDiaEmSaoPaulo, periodoDeDatasEmSaoPaulo } from "@/lib/dia-calendario";
import { conferirPeriodo, type Faixa, type Periodo } from "@/lib/emporio/periodo";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { dataBr } from "@/lib/emporio/datas";
import { empresaDaConta, guardaDoPeriodo } from "@/lib/emporio/fechamento";
import type { TenantTransactionClient } from "@/lib/financial";
import { CATEGORIA_RECEBER_AVULSA } from "@/lib/actions/emporio-receber";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { cruzarLojas, recorteDaEmpresa, type RecorteDaEmpresa } from "@/lib/actions/emporio-empresas";
import {
  entradasAbertas,
  lerDataDaBaixaDoAtor,
  listarBoletosAction,
  listarChequesAction,
  listarFiadoAction,
  saldoDaGaveta,
  saldoDaGerencia,
  saldosDasContas,
  agendadosDasContas,
  type BoletoView,
  type ChequeView,
  type FiadoClienteView,
} from "@/lib/actions/emporio-caixa";
import {
  INCLUDE_CARTAO,
  conferirParcelaAction,
  desfazerConferenciaAction,
  estadoDaParcela,
  viewDoCartao,
  type EstadoDaParcela,
} from "@/lib/actions/emporio-conferencia-cartao";
import { chequeIncompleto } from "@/lib/emporio/cheque";
import { lerQuantidadeDeContasAPagar, listarContasAPagarAction, type ContaAPagarView } from "@/lib/actions/emporio-despesas";

/**
 * Meu Empório, financeiro das lojas, entrega 1: a casa do Financeiro (Q215).
 *
 * Só lê. Nada daqui grava saldo (invariante 2): a posição de cada lugar é a
 * soma das movimentações, pelas mesmas funções que a tela de caixa já usa.
 */

const DIA_MS = 86_400_000;
// São Paulo é UTC-3 fixo desde 2019 (o mesmo deslocamento de `dia-calendario.ts`).
const MEIA_NOITE_SP_EM_UTC_MS = 3 * 3_600_000;
const PERIODO_MAXIMO_DIAS = 92;

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const arred2 = (n: number) => centavos(n) / 100;
const dia = (d: Date) => d.toISOString().slice(0, 10);
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
/** O dia de calendário que `de` e `ate` carregam (meia-noite UTC), sem conversão de fuso. */
const diaDeCalendario = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export type PosicaoView = {
  kind: "gaveta" | "gerencia" | "conta";
  id: string;
  name: string;
  establishment_id: string | null;
  balance: number;
  /** C171: o saldo mais o que já está lançado com data futura e as parcelas do cartão que ainda vão cair. Só conta bancária; nulo na gaveta e na gerência. */
  balance_with_scheduled: number | null;
};

export type HojeView = {
  positions: PosicaoView[];
  total_balance: number;
  payables_due: { count: number; total: number; items: ContaAPagarView[] };
  receivables_due: {
    fiado: { count: number; total: number };
    checks: { count: number; total: number };
    boletos: { count: number; total: number };
    cards: { count: number; total: number };
  };
  overdue_fiado: { customers: number; total: number };
  /** Entrega 3: pedidos de pagamento esperando aprovação (quem lê o Hoje, Dono, Gerente geral e Financeiro, vê todos). */
  pending_approvals: { count: number; total: number };
  /** Entrega 3: linhas de conta (movimentos e parcelas de cartão já devidas) sem carimbo nos últimos 30 dias. */
  unreconciled: { count: number; total: number };
  /** Frente B: parcelas de cartão a conferir (já caíram, dentro do prazo) e atrasadas (passou 1 dia útil sem conferência). */
  cards_to_confirm: { count: number; total: number };
  cards_overdue: { count: number; total: number };
  /** Frente C: cheques "A completar" (recebidos, com número, banco ou bom para faltando), nas lojas visíveis ou na do filtro. */
  checks_to_complete: { count: number; total: number };
};

export type CartaoAReceberView = {
  id: string;
  sale_id: string;
  establishment_id: string;
  establishment_name: string;
  bank_account_id: string;
  bank_account_name: string;
  installment: number;
  installments: number;
  gross_amount: number;
  net_amount: number;
  expected_on: string;
  /** Quando e quanto cai de fato (Q261): difere do previsto se a parcela foi antecipada. */
  effective_on: string;
  effective_net: number;
  fee_amount: number;
  anticipated: boolean;
  received: boolean;
  /** Taxas de cartão (Q254): nulos nas parcelas de antes da entrega. */
  acquirer_id: string | null;
  acquirer_name: string | null;
  brand: string | null;
  /** Frente A: a venda e o cliente da parcela, para os links. `customer_*` é nulo na venda sem cliente. */
  sale_number: number;
  customer_id: string | null;
  customer_name: string | null;
  /** Frente B: o estado da parcela, o que caiu de fato (nulo sem conferência) e a diferença com sinal (nula sem conferência; 0 se conferida sem diferença). */
  status: EstadoDaParcela;
  /** Q377: conferida pela antecipação pontual viva. A conferência só some desfazendo a antecipação, então a tela troca o Desfazer por uma explicação. */
  conferida_pela_antecipacao: boolean;
  confirmed_net: number | null;
  adjustment: number | null;
};

export type { Faixa, Periodo };

export type ResumoAReceber = {
  overdue: Faixa;
  due_today: Faixa;
  upcoming: Faixa;
  /** `direct` (2b-2, aditivo): os lançamentos diretos do período; ficam fora de `total`, `count` e `expected_pct`, mas entram em `received_items`. */
  received: Faixa & { expected_pct: number | null; direct: Faixa };
};

/** Uma linha de "Recebido no período" (A receber) e dos recebimentos da ficha do cliente. */
export type RecebimentoView = {
  id: string;
  /** `devolucao` só existe na ficha do cliente: o dinheiro devolvido, com `amount` negativo. */
  kind: "dinheiro" | "pix" | "cartao" | "fiado" | "cheque" | "boleto" | "devolucao" | "estorno";
  /** Dia de calendário (AAAA-MM-DD) em Brasília. */
  occurred_on: string;
  customer_id: string | null;
  customer_name: string | null;
  sale_id: string | null;
  sale_number: number | null;
  establishment_id: string | null;
  establishment_name: string | null;
  amount: number;
  /** C163: o valor original do que foi recebido (título, cheque, boleto); onde não há conta distinta, é o próprio `amount`. */
  entry_amount: number;
  /** Só no cheque: a situação dele. */
  check_status?: string;
  /** 2b-2 (aditivo): só no "Recebido no período": a linha é a entrada de um lançamento direto, e `entry_id` é o título dele (para estornar). */
  direct?: boolean;
  entry_id?: string;
  /** Só na ficha do cliente: a baixa tem data depois de hoje (agendada) e não soma no Recebido. */
  scheduled?: boolean;
  /**
   * Só na ficha do cliente, no recebimento de fiado (Entrega 2a, aditivo): a baixa, o quanto dela ainda pode
   * ser estornado, a liquidação e quantas baixas ela reúne. O estorno vira uma linha própria (`kind: "estorno"`,
   * valor negativo) com o motivo.
   */
  payment_id?: string;
  reversible?: number;
  settlement_id?: string | null;
  settlement_count?: number;
  reversed?: boolean;
  reason?: string | null;
};

export type AReceberView = {
  fiado: FiadoClienteView[];
  checks: ChequeView[];
  /** Q282: os boletos em aberto (os vencidos inclusive, com `overdue`). */
  boletos: BoletoView[];
  cards: CartaoAReceberView[];
};

/**
 * 2b-2 (C15, C16): um título aberto da conta a receber manual. Os de cliente também estão em `fiado`; os de
 * devedor "outro" (`customer_id` nulo, `other_name` preenchido) só aparecem aqui, nunca em lista de cliente.
 */
export type TituloAvulsoAReceberView = {
  entry_id: string;
  establishment_id: string | null;
  customer_id: string | null;
  customer_name: string | null;
  other_name: string | null;
  description: string | null;
  installment_no: number | null;
  /** Quantas parcelas o grupo tem (as canceladas contam: é o número que o contrato disse). */
  installments: number;
  group_id: string | null;
  document: string | null;
  due_date: string | null;
  /** 2b-2 (aditivo, C19): a previsão de liquidação (AAAA-MM-DD) ou nulo. */
  expected_on: string | null;
  /** 4c-1b (aditivo): AAAA-MM-DD em Brasília em que o lançamento foi criado (a emissão da tabela por título). */
  issued_on: string;
  amount: number;
  open: number;
  overdue: boolean;
};

export type ExtratoLinhaView = {
  kind: "movimento" | "cartao";
  id: string;
  occurred_on: string;
  direction: "entrada" | "saida";
  amount: number;
  origin: string;
  establishment_id: string | null;
  establishment_name: string | null;
  description: string;
  /** A venda que gerou a linha (PIX, dinheiro, cartão): o cliente e o número; nulos sem venda. */
  customer_name?: string | null;
  sale_number?: number | null;
  /** Frente A: ids para os links; nulos sem venda. */
  sale_id: string | null;
  customer_id: string | null;
  /** Quem está do outro lado: o cliente da venda ou do fiado, ou o fornecedor da despesa paga; nulo sem ninguém (transferência, ajuste). Aditivo: `customer_name` segue como está. */
  counterparty: string | null;
  /** Só na linha de cartão (Q254); nulos nas demais e nas parcelas antigas. */
  acquirer_name?: string | null;
  brand?: string | null;
  /** Entrega 3: o carimbo de conciliação (só linha de conta; gaveta e gerência vêm nulos). */
  reconciled_at: string | null;
  reconciled_by: string | null;
  /** Entrega 5 (C49): de onde veio o carimbo. Carimbo sem origem gravada (o antigo) sai `manual`; sem carimbo, nulo. */
  reconciled_source: OrigemDoCarimbo | null;
  /** Só na linha de cartão conferida: o valor que caiu (o `amount` segue o previsto, que é o que entra no saldo; a diferença é a linha `ajuste_cartao`). */
  confirmed_net?: number | null;
  /** Q480: o saldo do lugar depois desta linha, a partir de `opening_balance`, sobre o extrato inteiro (antes de `apenas_sem_carimbo` e do filtro de origem). Preenchido em `lines`. */
  running_balance?: number;
};

export type OrigemDoCarimbo = "manual" | "ofx";
/** O filtro do extrato por origem do carimbo: `sem` é a linha ainda sem carimbo. */
export type FiltroDeOrigemDoCarimbo = OrigemDoCarimbo | "sem";

function lerOrigemDoCarimbo(v: unknown): ActionResult<FiltroDeOrigemDoCarimbo | null> {
  if (v === undefined || v === null || v === "") return ok(null);
  if (v === "manual" || v === "ofx" || v === "sem") return ok(v);
  return fail("VALIDATION_ERROR", "Escolha a origem do carimbo: manual, ofx ou sem.", 422, "origem_carimbo");
}

const passaNoFiltroDeOrigem = (l: { reconciled_at: string | null; reconciled_source: OrigemDoCarimbo | null }, f: FiltroDeOrigemDoCarimbo | null) =>
  f === null || (f === "sem" ? l.reconciled_at === null : l.reconciled_at !== null && l.reconciled_source === f);

export type LugarDoExtrato = { kind: "conta" | "gaveta" | "gerencia"; id: string };

/**
 * Q480: o que vem DEPOIS de hoje, numa lista só, com o saldo corrido a partir do fechamento. O `depois` é a linha de resumo
 * dos agendados que ficam depois do fim do período (`amount` líquido com sinal; `after` é o último dia do período).
 */
export type LinhaProjetadaView =
  | { kind: "movimento"; line: ExtratoLinhaView; running_balance: number }
  | { kind: "cartao"; date: string; count: number; amount: number; running_balance: number }
  | { kind: "depois"; after: string; count: number; amount: number; running_balance: number };

export type ExtratoView = {
  /** O lugar do extrato; para gaveta e gerência o `id` é o da loja e o `name`, o dela. */
  place: { kind: "conta" | "gaveta" | "gerencia"; id: string; name: string };
  /** Só para `place.kind === "conta"`; nulo nos outros lugares. */
  account: { id: string; name: string; bank: string | null } | null;
  opening_balance: number;
  lines: ExtratoLinhaView[];
  /** Só conta: os movimentos com data depois de hoje (Agendado). Ficam fora de `lines` e do saldo corrido; entram sozinhos quando o dia chega. */
  scheduled: ExtratoLinhaView[];
  /** C171, só conta (nulo nos outros lugares): o saldo de hoje mais TODOS os agendados, independente do período do extrato. */
  balance_with_scheduled: number | null;
  /** C171, só conta (vazio nos outros lugares): as parcelas de cartão futuras dentro do período, uma linha por dia. `amount` soma o `effective_net`. */
  scheduled_card: { date: string; count: number; amount: number }[];
  /** Q480, só conta e só com o período terminando hoje ou depois (senão vazio): os agendados em ordem, com o saldo corrido a partir de `closing_balance`. O último saldo é `balance_with_scheduled`. */
  projected: LinhaProjetadaView[];
  closing_balance: number;
  /** Linhas de conta sem carimbo no período e a soma dos valores absolutos, antes do filtro `apenas_sem_carimbo`. */
  unreconciled_count: number;
  unreconciled_total: number;
};

/** Quem está do outro lado da linha: o cliente da venda ou do fiado, ou o fornecedor da despesa paga. */
export type Contraparte = { kind: "cliente" | "fornecedor"; id: string; name: string };

type LugarNomeado = ExtratoView["place"];

/** O consolidado carrega a contraparte completa (tipo e id), não só o nome da linha de um lugar. */
export type ExtratoConsolidadoLinhaBase = Omit<ExtratoLinhaView, "counterparty"> & {
  place: LugarNomeado;
  counterparty: Contraparte | null;
  /** A linha de uma transferência cujas duas pontas estão entre os lugares do extrato: fora das entradas e saídas externas. */
  internal: boolean;
};

export type ExtratoConsolidadoLinhaView = ExtratoConsolidadoLinhaBase & {
  /** O saldo do conjunto depois desta linha (saldo inicial somado mais as linhas até aqui). */
  running_balance: number;
  /** `running_balance` abaixo de zero. */
  negative_balance: boolean;
};

/** Q480: a projeção do consolidado; o movimento e o cartão dizem de que lugar vêm, e o `depois` soma todas as contas. */
export type LinhaProjetadaConsolidadaView =
  | { kind: "movimento"; line: ExtratoConsolidadoLinhaBase; running_balance: number }
  | { kind: "cartao"; place: LugarNomeado; date: string; count: number; amount: number; running_balance: number }
  | { kind: "depois"; after: string; count: number; amount: number; running_balance: number };

export type ExtratoConsolidadoView = {
  places: LugarNomeado[];
  opening_balance: number;
  closing_balance: number;
  /** Q480: o fechamento do conjunto mais os agendados das contas (nulo quando o período termina antes de hoje ou não há conta). */
  balance_with_scheduled: number | null;
  /** Q480: os agendados das contas em ordem, com o saldo do conjunto corrido a partir de `closing_balance`; vazio quando o período termina antes de hoje. */
  projected: LinhaProjetadaConsolidadaView[];
  /** Entradas e saídas externas não contam a transferência interna; `internal` a soma uma vez por transferência. */
  totals: { inflow_external: number; outflow_external: number; internal: number };
  lines: ExtratoConsolidadoLinhaView[];
  /** Só dos lugares que são conta: os movimentos com data depois de hoje. Ficam fora de `lines` e do saldo corrido. */
  scheduled: ExtratoConsolidadoLinhaBase[];
};

type MetaDaLinha = { hora: number; cash_transfer_id: string | null; counterparty: Contraparte | null };

type ComContraparte = {
  sale: { customer_id: string | null; customer: { name: string } | null } | null;
  financial_payment: {
    entry: {
      emporio_customer_id: string | null;
      emporio_customer: { name: string } | null;
      emporio_supplier_id: string | null;
      emporio_supplier: { name: string } | null;
    } | null;
  } | null;
};

/** O cliente da venda; senão o cliente ou o fornecedor do lançamento que a baixa pagou. */
function contraparteDoMovimento(m: ComContraparte): Contraparte | null {
  if (m.sale?.customer_id && m.sale.customer) return { kind: "cliente", id: m.sale.customer_id, name: m.sale.customer.name };
  const e = m.financial_payment?.entry;
  if (e?.emporio_customer_id && e.emporio_customer) return { kind: "cliente", id: e.emporio_customer_id, name: e.emporio_customer.name };
  if (e?.emporio_supplier_id && e.emporio_supplier) return { kind: "fornecedor", id: e.emporio_supplier_id, name: e.emporio_supplier.name };
  return null;
}

/** A frase do movimento no extrato: as notas, ou o rótulo da origem. O estorno de cartão leva o rótulo na frente do motivo (Q368). */
export function descricaoDoMovimento(m: { origin: string; notes: string | null }): string {
  const notas = m.notes?.trim();
  if (m.origin === "estorno_cartao") return notas ? `${ROTULO_ORIGEM.estorno_cartao}: ${notas}` : ROTULO_ORIGEM.estorno_cartao;
  if (m.origin === "estorno_baixa") return notas ? `${ROTULO_ORIGEM.estorno_baixa}: ${notas}` : ROTULO_ORIGEM.estorno_baixa;
  return notas || ROTULO_ORIGEM[m.origin] || m.origin;
}

export const ROTULO_ORIGEM: Record<string, string> = {
  venda: "Venda",
  recebimento_fiado: "Fiado recebido",
  lancamento_direto: "Lançamento direto",
  cancelamento_venda: "Venda cancelada",
  devolucao: "Devolução",
  implantacao: "Saldo inicial",
  transferencia: "Transferência",
  conferencia: "Conferência",
  cheque_compensado: "Cheque compensado",
  boleto_pago: "Boleto pago",
  estorno_cartao: "Estorno de cartão",
  estorno_baixa: "Estorno de baixa",
  pagamento_despesa: "Conta paga",
  sangria: "Sangria",
  malote: "Malote",
  reforco: "Reforço",
  entrega_gerencia: "Entrega à gerência",
  pagamento_compra: "Pagamento de compra",
  cartao: "Cartão",
  ajuste_cartao: "Ajuste da conferência do cartão",
};

/**
 * As posições (gaveta e gerência de cada loja, e as contas bancárias): cada saldo é a soma das movimentações.
 * `visiveis` recorta as lojas do alcance (nulo ou ausente: todas); as contas só entram com `comContas`, e `contas`
 * (o recorte de uma empresa) limita quais.
 */
export async function lerPosicoes(
  db: TenantPrismaClient,
  opts: { lojaId?: string; visiveis?: Set<string> | null; comContas: boolean; contas?: Set<string> | null; agora?: Date },
): Promise<PosicaoView[]> {
  const { lojaId, visiveis } = opts;
  const lojas = await db.establishment.findMany({
    where: {
      archived_at: null,
      ...(lojaId ? { id: lojaId } : visiveis ? { id: { in: [...visiveis] } } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const positions: PosicaoView[] = [];
  for (const l of lojas) {
    positions.push({ kind: "gaveta", id: l.id, name: l.name, establishment_id: l.id, balance: (await saldoDaGaveta(db, l.id)) / 100, balance_with_scheduled: null });
    positions.push({ kind: "gerencia", id: l.id, name: l.name, establishment_id: l.id, balance: (await saldoDaGerencia(db, l.id)) / 100, balance_with_scheduled: null });
  }
  if (opts.comContas) {
    const contas = await db.bankAccount.findMany({ where: { archived_at: null, ...(opts.contas ? { id: { in: [...opts.contas] } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const saldos = await saldosDasContas(db, opts.agora);
    const agendados = await agendadosDasContas(db, opts.agora);
    for (const c of contas) {
      const saldo = saldos.get(c.id) ?? 0;
      positions.push({
        kind: "conta",
        id: c.id,
        name: c.name,
        establishment_id: null,
        balance: saldo / 100,
        balance_with_scheduled: (saldo + (agendados.get(c.id) ?? 0)) / 100,
      });
    }
  }
  return positions;
}

/** O que existe hoje em cada lugar, com o que vence hoje a pagar e a receber. */
export async function lerResumoHojeAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; company_id?: string } = {},
): Promise<ActionResult<HojeView>> {
  const neg = await exigir(db, ator, "dinheiro", "ver a posição de caixa");
  if (neg) return neg;
  const lojaId = typeof opts?.establishment_id === "string" && opts.establishment_id ? opts.establishment_id : undefined;
  if (lojaId && !(await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  // C29: com empresa, todo número de dinheiro vem só das lojas e contas dela, cruzadas com o alcance do papel.
  const rec = await recorteDaEmpresa(db, opts?.company_id);
  if (!rec.ok) return rec;
  const recorte = rec.data;
  if (lojaId && recorte && !recorte.lojas.has(lojaId)) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  const visiveis = await lojasDoAtor(db, ator);
  const lojasDaEmpresa = recorte ? cruzarLojas(visiveis, recorte.lojas) : null;
  const naEmpresa = lojasDaEmpresa ? { establishment_id: { in: [...lojasDaEmpresa] } } : {};

  const hoje = hojeEmBrasilia();
  const fimDoDia = new Date(hoje.getTime() + DIA_MS - 1);

  const positions = await lerPosicoes(db, {
    lojaId,
    comContas: true,
    ...(recorte ? { visiveis: lojasDaEmpresa, contas: recorte.contas } : {}),
  });
  const total = positions.reduce((s, p) => s + centavos(p.balance), 0) / 100;

  const pagar = await listarContasAPagarAction(db, ator, {
    establishment_id: lojaId,
    lojas: lojasDaEmpresa,
    status: "pending",
    ate: fimDoDia,
    limit: 500,
  });
  if (!pagar.ok) return pagar;
  const itens = pagar.data;
  // A lista tem teto de 500; a contagem é do filtro inteiro.
  const quantas = await lerQuantidadeDeContasAPagar(db, ator, { establishment_id: lojaId, lojas: lojasDaEmpresa, status: "pending", ate: fimDoDia });
  if (!quantas.ok) return quantas;

  const escopo = recorte ? lojasDaEmpresa : visiveis;
  const abertas = (
    await entradasAbertas(db, {
      emporio_customer_id: { not: null },
      ...(lojaId ? { establishment_id: lojaId } : escopo ? { establishment_id: { in: [...escopo] } } : {}),
    })
  ).filter((e) => e.effective_due_date.getTime() <= fimDoDia.getTime());
  const lojasDoFiltro = lojaId ? { establishment_id: lojaId } : naEmpresa;
  const cheques = await db.emporioCheck.findMany({
    where: { status: { in: ["recebido", "reapresentado", "depositado"] }, good_for: { lte: hoje }, ...lojasDoFiltro },
    select: { amount: true },
  });
  // Uma regra só para "A completar": a de `chequeIncompleto`, aplicada às linhas da carteira.
  const aCompletar = (
    await db.emporioCheck.findMany({
      where: {
        status: { in: ["recebido", "reapresentado"] },
        ...(lojaId ? { establishment_id: lojaId } : escopo ? { establishment_id: { in: [...escopo] } } : {}),
      },
      select: { status: true, bank: true, agency: true, account: true, number: true, holder_name: true, holder_document: true, amount: true, good_for: true },
    })
  ).filter((c) => chequeIncompleto(c));
  const boletos = await db.emporioBoleto.findMany({
    where: { status: "aberto", due_on: { lte: hoje }, ...lojasDoFiltro },
    select: { amount: true },
  });
  const cartoes = await db.cardReceivable.findMany({
    where: { canceled_at: null, effective_on: hoje, ...lojasDoFiltro },
    select: { effective_net: true },
  });
  const fiado = await listarFiadoAction(db, ator, { establishment_id: lojaId, lojas: lojasDaEmpresa });
  if (!fiado.ok) return fiado;
  const vencidos = fiado.data.filter((c) => c.overdue_amount > 0);
  // Com filtro de loja: os pedidos pela gaveta daquela loja, mais os pela conta bancária (a conta não é de loja).
  const pedidosPendentes = await db.emporioPaymentRequest.findMany({
    where: {
      status: "pendente",
      ...(!recorte && lojaId ? { OR: [{ establishment_id: lojaId }, { establishment_id: null }] } : {}),
    },
    select: { total: true, establishment_id: true, bank_account_id: true, entry_ids: true },
  });
  // Com empresa: o pedido entra pela origem (gaveta de loja dela, conta dela) ou, quando a origem é nula (só cheque, várias
  // origens), pela loja de algum lançamento que ele paga.
  let pedidos = pedidosPendentes;
  if (recorte) {
    const lojasDoRecorte = new Set<string>(lojaId ? [lojaId] : (lojasDaEmpresa ?? recorte.lojas));
    const dosLancamentos = await db.financialEntry.findMany({
      where: { id: { in: [...new Set(pedidosPendentes.flatMap((p) => p.entry_ids))] }, establishment_id: { in: [...lojasDoRecorte] } },
      select: { id: true },
    });
    const idsDaEmpresa = new Set(dosLancamentos.map((e) => e.id));
    pedidos = pedidosPendentes.filter(
      (p) =>
        (p.establishment_id !== null && lojasDoRecorte.has(p.establishment_id)) ||
        (p.bank_account_id !== null && recorte.contas.has(p.bank_account_id)) ||
        p.entry_ids.some((id) => idsDaEmpresa.has(id)),
    );
  }
  // `unreconciled` (sem carimbo) não filtra por loja de propósito: conta bancária não é de loja.
  const desdeCarimbo = new Date(hoje.getTime() - 30 * DIA_MS);
  const [movsSem, cartoesSem] = await Promise.all([
    db.cashMovement.findMany({
      where: { bank_account_id: recorte ? { in: [...recorte.contas] } : { not: null }, reconciled_at: null, occurred_at: { gte: new Date(desdeCarimbo.getTime() + MEIA_NOITE_SP_EM_UTC_MS), lt: new Date(hoje.getTime() + DIA_MS + MEIA_NOITE_SP_EM_UTC_MS) } },
      select: { amount: true },
    }),
    db.cardReceivable.findMany({
      where: { canceled_at: null, reconciled_at: null, effective_on: { gte: desdeCarimbo, lte: hoje }, ...(recorte ? { bank_account_id: { in: [...recorte.contas] } } : {}) },
      select: { effective_net: true },
    }),
  ]);
  const semCarimbo = [...movsSem.map((m) => m.amount), ...cartoesSem.map((c) => c.effective_net)];

  // Frente B: o cartão que já caiu e falta conferir, dentro do prazo (a conferir) e fora dele (atrasadas).
  const aberto = await db.cardReceivable.findMany({
    where: { canceled_at: null, reconciled_at: null, effective_on: { lte: hoje }, sale: { status: { not: "cancelada" } }, ...lojasDoFiltro },
    select: { effective_on: true, reconciled_at: true, effective_net: true },
  });
  const doEstado = (estado: EstadoDaParcela) => {
    const xs = aberto.filter((p) => estadoDaParcela(p, hoje) === estado);
    return { count: xs.length, total: xs.reduce((s, p) => s + centavos(decToNum(p.effective_net) ?? 0), 0) / 100 };
  };

  return ok({
    positions,
    total_balance: total,
    payables_due: {
      count: quantas.data,
      total: itens.reduce((s, i) => s + centavos(i.open_amount), 0) / 100,
      items: itens,
    },
    receivables_due: {
      fiado: {
        count: new Set(abertas.map((e) => e.emporio_customer_id)).size,
        total: abertas.reduce((s, e) => s + e.open_cent, 0) / 100,
      },
      checks: { count: cheques.length, total: cheques.reduce((s, c) => s + centavos(decToNum(c.amount) ?? 0), 0) / 100 },
      boletos: { count: boletos.length, total: boletos.reduce((s, b) => s + centavos(decToNum(b.amount) ?? 0), 0) / 100 },
      cards: { count: cartoes.length, total: cartoes.reduce((s, c) => s + centavos(decToNum(c.effective_net) ?? 0), 0) / 100 },
    },
    overdue_fiado: {
      customers: vencidos.length,
      total: arred2(vencidos.reduce((s, c) => s + c.overdue_amount, 0)),
    },
    pending_approvals: { count: pedidos.length, total: pedidos.reduce((s, p) => s + centavos(decToNum(p.total) ?? 0), 0) / 100 },
    unreconciled: { count: semCarimbo.length, total: semCarimbo.reduce((s, v) => s + centavos(Math.abs(decToNum(v) ?? 0)), 0) / 100 },
    cards_to_confirm: doEstado("a_conferir"),
    cards_overdue: doEstado("atrasada"),
    checks_to_complete: {
      count: aCompletar.length,
      total: aCompletar.reduce((s, c) => s + centavos(decToNum(c.amount) ?? 0), 0) / 100,
    },
  });
}

/** O fiado por cliente, os cheques em carteira e as parcelas de cartão que ainda vão cair (ou caem hoje). */
export async function listarContasAReceberAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: {
    establishment_id?: string;
    de?: string;
    ate?: string;
    lojas?: Set<string> | null;
    /** C163: filtra `received_items` pelo nome do cliente ou de Outros ("contém", sem acento nem caixa). `summary` não muda. */
    quem?: string;
    /** C163: filtra `received_items` por este cliente, exato. */
    customer_id?: string;
  } = {},
): Promise<
  ActionResult<
    AReceberView & {
      summary: ResumoAReceber;
      received_items: RecebimentoView[];
      received_filtered_total: number;
      /** 4c-2 (C88, aditivo): as baixas de encontro de contas do período, que dizem o número do encontro e ficam fora de `received`. */
      offset_items: BaixaDeEncontroView[];
      period: Periodo;
      manual_titles: TituloAvulsoAReceberView[];
    }
  >
> {
  const neg = await exigir(db, ator, "dinheiro", "ver as contas a receber");
  if (neg) return neg;
  const lojaId = typeof opts?.establishment_id === "string" && opts.establishment_id ? opts.establishment_id : undefined;
  if (lojaId && !(await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const hoje = hojeEmBrasilia();
  const periodo = conferirPeriodo(opts?.de, opts?.ate, hoje);
  if (!periodo.ok) return periodo;
  const recorteDeLojas = opts?.lojas ?? null;
  const fiado = await listarFiadoAction(db, ator, { establishment_id: lojaId, lojas: recorteDeLojas });
  if (!fiado.ok) return fiado;
  const carteira = await listarChequesAction(db, ator, { establishment_id: lojaId, lojas: recorteDeLojas });
  if (!carteira.ok) return carteira;
  const boletos = await listarBoletosAction(db, ator, { establishment_id: lojaId, status: "aberto", lojas: recorteDeLojas });
  if (!boletos.ok) return boletos;

  // Toda soma respeita as lojas do ator (quem vê uma loja só soma a dele), cruzadas com o recorte da empresa.
  const visiveis = cruzarLojas(await lojasDoAtor(db, ator), recorteDeLojas);
  const lojas = lojaId ? { establishment_id: lojaId } : visiveis ? { establishment_id: { in: [...visiveis] } } : {};
  const parcelas = await db.cardReceivable.findMany({
    // Frente B: as que ainda vão cair, as passadas que seguem sem conferência e as conferidas dos últimos 7 dias,
    // que ficam à vista para o Desfazer (venda cancelada fica fora). As conferidas não entram em soma nenhuma:
    // a data delas é passada e o estado não é Atrasada.
    where: {
      canceled_at: null,
      sale: { status: { not: "cancelada" } },
      OR: [
        { effective_on: { gte: hoje } },
        { reconciled_at: null },
        { effective_on: { gte: new Date(hoje.getTime() - 7 * DIA_MS) } },
      ],
      ...lojas,
    },
    include: INCLUDE_CARTAO,
    orderBy: [{ effective_on: "asc" }, { installment: "asc" }],
  });
  const cheques = carteira.data.filter((c) => c.status === "recebido" || c.status === "reapresentado" || c.status === "depositado");
  const recebidos = await recebidosNoPeriodo(db, lojas, periodo.data, hoje);
  const hojeIso = dia(hoje);
  const manuais = await titulosAvulsosAbertos(db, lojas, hojeIso);
  // O de cliente já está em `fiado` (e nas faixas dele); o de devedor "outro" soma por título nas faixas e no previsto.
  const doOutro = manuais.filter((m) => m.customer_id === null);

  const soma = (xs: { cent: number }[]): Faixa => ({ total: xs.reduce((s, x) => s + x.cent, 0) / 100, count: xs.length });
  // O fiado tem uma linha por cliente: a quantidade é a de clientes com valor naquele recorte.
  const faixaDoFiado = (campo: "overdue_amount" | "due_today_amount" | "upcoming_amount") => {
    const com = fiado.data.filter((c) => c[campo] > 0);
    return com.map((c) => ({ cent: centavos(c[campo]) }));
  };
  const doCheque = (c: ChequeView) => ({ cent: centavos(c.amount), em: c.good_for });
  const doBoleto = (b: BoletoView) => ({ cent: centavos(b.amount), em: b.due_on as string | null });
  // O cheque sem data (A completar, Q354) não tem vencimento: fica fora de todas as faixas.
  const recorte = (f: (em: string) => boolean) => [
    ...cheques.map(doCheque).filter((x) => x.em !== null && f(x.em)),
    ...boletos.data.map(doBoleto).filter((x) => x.em !== null && f(x.em)),
  ];
  const doCartao = (f: (em: string) => boolean) =>
    parcelas.filter((p) => f(dia(p.effective_on))).map((p) => ({ cent: centavos(decToNum(p.effective_net) ?? 0) }));

  // O previsto do período que segue em aberto: o aberto de cada lançamento (não o valor original) e o cartão que ainda não caiu.
  const noPeriodo = (em: string) => em >= periodo.data.de && em <= periodo.data.ate;
  const previstoCent =
    fiado.data.flatMap((c) => c.entries).filter((e) => e.due_date && noPeriodo(e.due_date.slice(0, 10))).reduce((s, e) => s + centavos(e.open), 0) +
    doOutro.filter((m) => m.due_date && noPeriodo(m.due_date.slice(0, 10))).reduce((s, m) => s + centavos(m.open), 0) +
    recorte(noPeriodo).reduce((s, x) => s + x.cent, 0) +
    doCartao((em) => em > hojeIso && noPeriodo(em)).reduce((s, x) => s + x.cent, 0);
  // O lançamento direto aparece na lista, mas não é fiado nem recebimento previsto: fica fora do total e do % do previsto (Tarefa 8).
  const recebidosDoPrevisto = recebidos.filter((r) => !r.direct);
  const recebidoCent = recebidosDoPrevisto.reduce((s, r) => s + centavos(r.amount), 0);
  const diretosDoPeriodo = recebidos.filter((r) => r.direct);
  const base = recebidoCent + previstoCent;

  const doOutroCom = (f: (m: TituloAvulsoAReceberView) => boolean) => doOutro.filter(f).map((m) => ({ cent: centavos(m.open) }));
  const summary: ResumoAReceber = {
    overdue: soma([
      ...faixaDoFiado("overdue_amount"),
      ...doOutroCom((m) => m.overdue),
      ...recorte((em) => em < hojeIso),
      ...parcelas.filter((p) => estadoDaParcela(p, hoje) === "atrasada").map((p) => ({ cent: centavos(decToNum(p.effective_net) ?? 0) })),
    ]),
    due_today: soma([...faixaDoFiado("due_today_amount"), ...doOutroCom((m) => !m.overdue && m.due_date?.slice(0, 10) === hojeIso), ...recorte((em) => em === hojeIso), ...doCartao((em) => em === hojeIso)]),
    upcoming: soma([...faixaDoFiado("upcoming_amount"), ...doOutroCom((m) => !m.overdue && m.due_date?.slice(0, 10) !== hojeIso), ...recorte((em) => em > hojeIso), ...doCartao((em) => em > hojeIso)]),
    received: {
      total: recebidoCent / 100,
      count: recebidosDoPrevisto.length,
      expected_pct: base > 0 ? Math.round((recebidoCent / base) * 100) : null,
      direct: soma(diretosDoPeriodo.map((r) => ({ cent: centavos(r.amount) }))),
    },
  };

  const termo = normalizar(typeof opts?.quem === "string" ? opts.quem : "");
  const cliente = typeof opts?.customer_id === "string" && opts.customer_id ? opts.customer_id : null;
  const filtrados = recebidos.filter(
    (r) => (termo === "" || normalizar(r.customer_name ?? "").includes(termo)) && (cliente === null || r.customer_id === cliente),
  );
  return ok({
    summary,
    received_items: filtrados,
    received_filtered_total: filtrados.reduce((s, r) => s + centavos(r.amount), 0) / 100,
    offset_items: await baixasDeEncontroNoPeriodo(db, lojas, periodo.data),
    period: periodo.data,
    fiado: fiado.data,
    checks: cheques,
    boletos: boletos.data,
    cards: parcelas.map((p) => viewDoCartao(p, hoje)),
    manual_titles: manuais,
  });
}

/** Uma baixa (ou o estorno dela) de encontro de contas num título a receber. Não é dinheiro: não entra em nenhum total. */
export type BaixaDeEncontroView = {
  id: string;
  entry_id: string;
  is_reversal: boolean;
  offset_number: number;
  /** "Encontro de contas nº 000012": no lugar da origem do dinheiro. */
  source_label: string;
  occurred_on: string;
  customer_id: string | null;
  customer_name: string | null;
  establishment_name: string | null;
  amount: number;
};

async function baixasDeEncontroNoPeriodo(
  db: TenantPrismaClient,
  lojas: { establishment_id?: string | { in: string[] } },
  periodo: Periodo,
): Promise<BaixaDeEncontroView[]> {
  const { since, until } = periodoDeDatasEmSaoPaulo(periodo.de, periodo.ate);
  const doEncontro = { settlement: { offset_id: { not: null } } };
  const nome = { select: { name: true } };
  const baixas = await db.financialPayment.findMany({
    where: {
      paid_at: { gte: since, lte: until },
      entry: { related_module: "emporio", entry_type: "income", status: { not: "cancelled" }, emporio_company_id: null, ...lojas },
      OR: [doEncontro, { reverses_payment: doEncontro }],
    },
    include: {
      settlement: { select: { offset: { select: { number: true } } } },
      reverses_payment: { select: { settlement: { select: { offset: { select: { number: true } } } } } },
      entry: { select: { emporio_customer_id: true, emporio_customer: nome, establishment: nome } },
    },
    orderBy: [{ paid_at: "desc" }, { id: "desc" }],
  });
  return baixas.map((p) => {
    const numero = (p.settlement?.offset?.number ?? p.reverses_payment?.settlement?.offset?.number) as number;
    return {
      id: p.id,
      entry_id: p.entry_id,
      is_reversal: p.reverses_payment_id !== null,
      offset_number: numero,
      source_label: `Encontro de contas nº ${formatarNumero(numero)}`,
      occurred_on: dia(inicioDoDiaEmSaoPaulo(p.paid_at)),
      customer_id: p.entry.emporio_customer_id,
      customer_name: p.entry.emporio_customer?.name ?? null,
      establishment_name: p.entry.establishment?.name ?? null,
      amount: decToNum(p.amount) ?? 0,
    };
  });
}

/** Os títulos abertos da conta a receber manual (com cliente ou de devedor "outro"), com o aberto pela soma das baixas. */
async function titulosAvulsosAbertos(
  db: TenantPrismaClient,
  lojas: { establishment_id?: string | { in: string[] } },
  hojeIso: string,
): Promise<TituloAvulsoAReceberView[]> {
  const entradas = await db.financialEntry.findMany({
    where: {
      related_module: "emporio",
      entry_type: "income",
      category: CATEGORIA_RECEBER_AVULSA,
      status: "pending",
      emporio_direct: false,
      ...lojas,
    },
    include: { emporio_customer: { select: { name: true } } },
    orderBy: [{ due_date: "asc" }, { emporio_installment_no: "asc" }],
  });
  if (entradas.length === 0) return [];
  const pagos = await db.financialPayment.groupBy({ by: ["entry_id"], where: { entry_id: { in: entradas.map((e) => e.id) } }, _sum: { amount: true } });
  const pagoDe = new Map(pagos.map((p) => [p.entry_id, centavos(decToNum(p._sum.amount) ?? 0)]));
  const grupos = [...new Set(entradas.flatMap((e) => (e.emporio_title_group_id ? [e.emporio_title_group_id] : [])))];
  const contagem = grupos.length
    ? await db.financialEntry.groupBy({ by: ["emporio_title_group_id"], where: { emporio_title_group_id: { in: grupos } }, _count: { _all: true } })
    : [];
  const totalDoGrupo = new Map(contagem.map((c) => [c.emporio_title_group_id as string, c._count._all]));
  return entradas
    .map((e): TituloAvulsoAReceberView => {
      const abertoCent = centavos(decToNum(e.amount) ?? 0) - (pagoDe.get(e.id) ?? 0);
      const venc = e.due_date ? dia(e.due_date) : null;
      return {
        entry_id: e.id,
        establishment_id: e.establishment_id,
        customer_id: e.emporio_customer_id,
        customer_name: e.emporio_customer?.name ?? null,
        other_name: e.emporio_customer_id ? null : e.emporio_other_name,
        description: e.emporio_manual_description,
        installment_no: e.emporio_installment_no,
        installments: e.emporio_title_group_id ? (totalDoGrupo.get(e.emporio_title_group_id) ?? 1) : 1,
        group_id: e.emporio_title_group_id,
        document: e.emporio_document,
        due_date: e.due_date ? e.due_date.toISOString() : null,
        expected_on: e.expected_on ? dia(e.expected_on) : null,
        issued_on: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(e.created_at),
        amount: decToNum(e.amount) ?? 0,
        open: abertoCent / 100,
        overdue: venc !== null && venc < hojeIso,
      };
    })
    .filter((t) => t.open > 0);
}

/**
 * O que entrou no período e já foi A receber: fiado recebido, cheque compensado, boleto pago e
 * parcela de cartão caída (até hoje). O dinheiro e o PIX do ato da venda ficam fora. Venda
 * cancelada fica fora; os instantes se medem pelo dia de Brasília (o das 22h do último dia vale o mês).
 */
async function recebidosNoPeriodo(
  db: TenantPrismaClient,
  lojas: { establishment_id?: string | { in: string[] } },
  periodo: Periodo,
  hoje: Date,
): Promise<RecebimentoView[]> {
  const { since, until: untilDoPeriodo } = periodoDeDatasEmSaoPaulo(periodo.de, periodo.ate);
  // Baixa com data futura (Q370) ainda não entrou: nenhum recebimento passa de hoje.
  const ultimoInstanteDeHoje = new Date(fimDeHojeEmBrasilia().getTime() - 1);
  const until = untilDoPeriodo && untilDoPeriodo.getTime() < ultimoInstanteDeHoje.getTime() ? untilDoPeriodo : ultimoInstanteDeHoje;
  const deDia = dataCalendario(periodo.de);
  const ateDoPeriodo = dataCalendario(periodo.ate);
  const ateDia = ateDoPeriodo.getTime() < hoje.getTime() ? ateDoPeriodo : hoje;
  const ateCartao = ateDia;
  const nome = { select: { name: true } };

  const [fiados, diretos, cheques, boletos, cartoes] = await Promise.all([
    db.cashMovement.findMany({
      where: {
        origin: "recebimento_fiado",
        direction: "entrada",
        occurred_at: { gte: since, lte: until },
        financial_payment: { entry: lojas },
        OR: [{ sale_id: null }, { sale: { status: "concluida" } }],
      },
      include: {
        sale: { select: { number: true } },
        financial_payment: {
          select: { entry: { select: { amount: true, emporio_customer_id: true, establishment_id: true, emporio_other_name: true, emporio_customer: nome, establishment: nome } } },
        },
      },
    }),
    // 2b-2: a ENTRADA do lançamento direto (origem própria) aparece na lista com a marca `direct`; o estornado
    // (título cancelado) sai, e o `kind: "fiado"` segue só com `recebimento_fiado`.
    db.cashMovement.findMany({
      where: {
        origin: "lancamento_direto",
        direction: "entrada",
        occurred_at: { gte: since, lte: until },
        financial_payment: { entry: { ...lojas, emporio_direct: true, status: { not: "cancelled" } } },
      },
      include: {
        financial_payment: {
          select: {
            entry_id: true,
            entry: { select: { emporio_customer_id: true, establishment_id: true, emporio_other_name: true, emporio_customer: nome, establishment: nome } },
          },
        },
      },
    }),
    db.emporioCheck.findMany({
      where: { status: "compensado", cleared_at: { gte: since, lte: until }, ...lojas },
      include: { customer: nome, establishment: nome, sale: { select: { number: true } } },
    }),
    db.emporioBoleto.findMany({
      where: { status: "pago", paid_on: { gte: deDia, lte: ateDia }, ...lojas },
      include: { customer: nome, establishment: nome, sale: { select: { number: true } } },
    }),
    db.cardReceivable.findMany({
      where: { canceled_at: null, effective_on: { gte: deDia, lte: ateCartao }, sale: { status: "concluida" }, ...lojas },
      include: { establishment: nome, sale: { select: { number: true, customer_id: true, customer: nome } } },
    }),
  ]);

  const linhas: RecebimentoView[] = [
    ...fiados.map((m): RecebimentoView => {
      const e = m.financial_payment?.entry;
      return {
        id: m.id,
        kind: "fiado",
        occurred_on: dia(inicioDoDiaEmSaoPaulo(m.occurred_at)),
        customer_id: e?.emporio_customer_id ?? null,
        customer_name: e?.emporio_customer?.name ?? e?.emporio_other_name ?? null,
        sale_id: m.sale_id,
        sale_number: m.sale?.number ?? null,
        establishment_id: e?.establishment_id ?? null,
        establishment_name: e?.establishment?.name ?? null,
        amount: decToNum(m.amount) ?? 0,
        entry_amount: decToNum(e?.amount) ?? decToNum(m.amount) ?? 0,
      };
    }),
    ...diretos.map((m): RecebimentoView => {
      const e = m.financial_payment?.entry;
      return {
        id: m.id,
        // Gaveta é dinheiro; a conta bancária aparece como "pix" (a view não tem outro meio), e a marca `direct` a distingue.
        kind: m.bank_account_id ? "pix" : "dinheiro",
        occurred_on: dia(inicioDoDiaEmSaoPaulo(m.occurred_at)),
        customer_id: e?.emporio_customer_id ?? null,
        customer_name: e?.emporio_customer?.name ?? e?.emporio_other_name ?? null,
        sale_id: null,
        sale_number: null,
        establishment_id: e?.establishment_id ?? null,
        establishment_name: e?.establishment?.name ?? null,
        amount: decToNum(m.amount) ?? 0,
        entry_amount: decToNum(m.amount) ?? 0,
        direct: true,
        entry_id: m.financial_payment?.entry_id,
      };
    }),
    ...cheques.map((c): RecebimentoView => ({
      id: c.id,
      kind: "cheque",
      occurred_on: dia(inicioDoDiaEmSaoPaulo(c.cleared_at as Date)),
      customer_id: c.customer_id,
      customer_name: c.customer.name,
      sale_id: c.sale_id,
      sale_number: c.sale?.number ?? null,
      establishment_id: c.establishment_id,
      establishment_name: c.establishment.name,
      amount: decToNum(c.amount) ?? 0,
      entry_amount: decToNum(c.amount) ?? 0,
      check_status: c.status,
    })),
    ...boletos.map((b): RecebimentoView => ({
      id: b.id,
      kind: "boleto",
      occurred_on: dia(b.paid_on as Date),
      customer_id: b.customer_id,
      customer_name: b.customer.name,
      sale_id: b.sale_id,
      sale_number: b.sale.number,
      establishment_id: b.establishment_id,
      establishment_name: b.establishment.name,
      amount: decToNum(b.paid_amount ?? b.amount) ?? 0,
      entry_amount: decToNum(b.amount) ?? 0,
    })),
    ...cartoes.map((p): RecebimentoView => ({
      id: p.id,
      kind: "cartao",
      occurred_on: dia(p.effective_on),
      customer_id: p.sale.customer_id,
      customer_name: p.sale.customer?.name ?? null,
      sale_id: p.sale_id,
      sale_number: p.sale.number,
      establishment_id: p.establishment_id,
      establishment_name: p.establishment.name,
      amount: decToNum(p.effective_net) ?? 0,
      entry_amount: decToNum(p.effective_net) ?? 0,
    })),
  ];
  return linhas.sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.id.localeCompare(a.id));
}

type MovimentoDoExtrato = {
  id: string;
  occurred_at: Date;
  direction: "entrada" | "saida";
  amount: unknown;
  origin: string;
  notes: string | null;
  establishment_id: string | null;
  manager_establishment_id: string | null;
  sale_id: string | null;
  establishment: { name: string } | null;
  sale: { number: number; customer_id: string | null; customer: { name: string } | null; establishment: { name: string } } | null;
  /** Só o extrato de um lugar carrega a baixa (fornecedor ou cliente do lançamento pago). */
  financial_payment?: ComContraparte["financial_payment"];
};

/** Um movimento como linha do extrato. `nomeDoLugar` é a loja da gerência quando o lugar é a gerência. */
function linhaDeMovimento(
  m: MovimentoDoExtrato,
  nomeDoLugar: string,
  carimbo: { reconciled_at: string | null; reconciled_by: string | null; reconciled_source: OrigemDoCarimbo | null },
  /** Nome da outra empresa quando o movimento é de uma transferência entre empresas (a linha deixa de dizer só "Transferência"). */
  entreEmpresasCom: string | null = null,
): ExtratoLinhaView {
  return {
    kind: "movimento",
    id: m.id,
    occurred_on: dia(inicioDoDiaEmSaoPaulo(m.occurred_at)),
    direction: m.direction,
    amount: decToNum(m.amount as never) ?? 0,
    origin: m.origin,
    // O movimento da gerência grava `manager_establishment_id`, não `establishment_id`: a loja é a do lugar.
    establishment_id: m.establishment_id ?? m.manager_establishment_id ?? null,
    establishment_name: m.establishment?.name ?? (m.manager_establishment_id ? nomeDoLugar : null) ?? m.sale?.establishment.name ?? null,
    description: entreEmpresasCom
      ? `Transferência entre empresas, com ${entreEmpresasCom}${m.notes?.trim() ? `: ${m.notes.trim()}` : ""}`
      : descricaoDoMovimento(m),
    customer_name: m.sale?.customer?.name ?? null,
    sale_number: m.sale?.number ?? null,
    sale_id: m.sale_id,
    customer_id: m.sale?.customer_id ?? null,
    counterparty: contraparteDoMovimento({ sale: m.sale, financial_payment: m.financial_payment ?? null })?.name ?? null,
    ...carimbo,
  };
}

/**
 * O extrato de uma conta no período: os movimentos mais as parcelas de cartão
 * (linhas iguais, como o banco mostra). `de` e `ate` são o dia de calendário,
 * como meia-noite UTC; o período é de `de` ao fim de `ate`, em São Paulo.
 */
export async function lerExtratoDaContaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { bank_account_id: string; de: Date; ate: Date },
): Promise<ActionResult<ExtratoView>> {
  return lerExtratoAction(db, ator, {
    lugar: { kind: "conta", id: input?.bank_account_id },
    de: input?.de,
    ate: input?.ate,
  });
}

type LugarPermitido = {
  kind: "conta" | "gaveta" | "gerencia";
  lugarId: string;
  campoId: "bank_account_id" | "id";
  acoesDaLoja: ["vendedor_da_loja" | "gestor_da_loja", "dinheiro"];
  oQue: string;
};

type LugarAchado = {
  conta: { id: string; name: string; bank: string | null } | null;
  lugar: { kind: "conta" | "gaveta" | "gerencia"; id: string; name: string };
  ondeMovimentos: { bank_account_id: string } | { establishment_id: string } | { manager_establishment_id: string };
};

/**
 * O primeiro passo do extrato de um lugar: o tipo, a permissão da ação (403) e o id. A loja do extrato se confere
 * depois de achá-la, e loja que o ator não vê é 404, como em `lerCaixaAction`: assim o Vendedor da loja A e o
 * Financeiro recebem a mesma resposta para uma loja de outra conta de cliente.
 */
async function permitirLugarDoExtrato(db: TenantPrismaClient, ator: Ator, lugar: LugarDoExtrato | undefined): Promise<ActionResult<LugarPermitido>> {
  const kind = lugar?.kind;
  if (kind !== "conta" && kind !== "gaveta" && kind !== "gerencia") {
    return fail("VALIDATION_ERROR", "Escolha o lugar: conta, gaveta ou gerência.", 422, "kind");
  }
  const campoId = kind === "conta" ? "bank_account_id" : "id";
  const lugarId = typeof lugar?.id === "string" ? lugar.id.trim() : "";
  const acoesDaLoja: ["vendedor_da_loja" | "gestor_da_loja", "dinheiro"] = [
    kind === "gaveta" ? "vendedor_da_loja" : "gestor_da_loja",
    "dinheiro",
  ];
  const oQue = kind === "conta" ? "ver o extrato de uma conta" : kind === "gaveta" ? "ver o extrato da gaveta" : "ver o extrato da gerência";
  const neg =
    kind === "conta"
      ? await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], oQue)
      : await exigirUma(db, ator, acoesDaLoja, oQue);
  if (neg) return neg;
  if (!lugarId) {
    return fail("VALIDATION_ERROR", kind === "conta" ? "Escolha a conta." : "Escolha a loja.", 422, campoId);
  }
  return ok({ kind, lugarId, campoId, acoesDaLoja, oQue });
}

/** O período do extrato: `de` e `ate` são dias de calendário (meia-noite UTC), de até 92 dias. */
function periodoDoExtrato(de: unknown, ate: unknown): ActionResult<{ deDia: Date; ateDia: Date }> {
  if (!dataValida(de)) return fail("VALIDATION_ERROR", "Informe uma data inicial válida.", 422, "de");
  if (!dataValida(ate)) return fail("VALIDATION_ERROR", "Informe uma data final válida.", 422, "ate");
  const deDia = diaDeCalendario(de);
  const ateDia = diaDeCalendario(ate);
  if (ateDia.getTime() < deDia.getTime()) {
    return fail("VALIDATION_ERROR", "A data final não pode ser antes da inicial.", 422, "ate");
  }
  if ((ateDia.getTime() - deDia.getTime()) / DIA_MS + 1 > PERIODO_MAXIMO_DIAS) {
    return fail("VALIDATION_ERROR", `O período do extrato é de até ${PERIODO_MAXIMO_DIAS} dias.`, 422, "ate");
  }
  return ok({ deDia, ateDia });
}

/** Acha a conta ou a loja do extrato, respeitando o recorte da empresa e o alcance do ator. */
async function acharLugarDoExtrato(
  db: TenantPrismaClient,
  ator: Ator,
  p: LugarPermitido,
  recorte: RecorteDaEmpresa | null,
): Promise<ActionResult<LugarAchado>> {
  const { kind, lugarId } = p;
  if (kind === "conta") {
    const conta = await db.bankAccount.findFirst({ where: { id: lugarId }, select: { id: true, name: true, bank: true } });
    if (!conta || (recorte && !recorte.contas.has(conta.id))) return fail("NOT_FOUND", "Conta não encontrada.", 404, "bank_account_id");
    return ok({ conta, lugar: { kind, id: conta.id, name: conta.name }, ondeMovimentos: { bank_account_id: conta.id } });
  }
  const loja = await db.establishment.findFirst({ where: { id: lugarId }, select: { id: true, name: true } });
  if (!loja || (recorte && !recorte.lojas.has(loja.id))) return fail("NOT_FOUND", "Loja não encontrada.", 404, "id");
  const negLoja = await exigirUma(db, ator, p.acoesDaLoja, p.oQue, loja.id);
  if (negLoja) return fail("NOT_FOUND", "Loja não encontrada.", 404, "id");
  return ok({
    conta: null,
    lugar: { kind, id: loja.id, name: loja.name },
    // O mesmo filtro de `saldoDaGaveta` e `saldoDaGerencia`, que alimentam o bloco 1 do Hoje.
    ondeMovimentos: kind === "gaveta" ? { establishment_id: loja.id } : { manager_establishment_id: loja.id },
  });
}

/**
 * O extrato de um lugar do bloco 1 (conta, gaveta ou gerência de uma loja) no
 * período. Conta: movimentos mais parcelas de cartão. Gaveta e gerência: só
 * movimentos, pelo mesmo filtro e pela mesma soma da posição do Hoje, para o
 * fechamento bater com ela. Permissão: conta pede gestor ou dinheiro; gaveta,
 * vendedor da loja ou dinheiro; gerência, gestor da loja ou dinheiro.
 */
export async function lerExtratoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { lugar: LugarDoExtrato; de: Date; ate: Date; apenas_sem_carimbo?: boolean; origem_carimbo?: FiltroDeOrigemDoCarimbo; company_id?: string },
  agora: Date = new Date(),
): Promise<ActionResult<ExtratoView>> {
  const p = await permitirLugarDoExtrato(db, ator, input?.lugar);
  if (!p.ok) return p;
  const origem = lerOrigemDoCarimbo(input?.origem_carimbo);
  if (!origem.ok) return origem;
  const per = periodoDoExtrato(input.de, input.ate);
  if (!per.ok) return per;
  const rec = await recorteDaEmpresa(db, input?.company_id);
  if (!rec.ok) return rec;
  const achado = await acharLugarDoExtrato(db, ator, p.data, rec.data);
  if (!achado.ok) return achado;
  const { view } = await calcularExtratoDoLugar(db, achado.data, per.data.deDia, per.data.ateDia, agora, input.apenas_sem_carimbo === true, origem.data);
  return ok(view);
}

export const MAXIMO_DE_LUGARES_DO_EXTRATO = 10;

/** Deixa o `field` da recusa no campo `places` (a permissão, que não é de campo, segue sem ele). */
const noCampoPlaces = <T>(r: Extract<ActionResult<T>, { ok: false }>): Extract<ActionResult<never>, { ok: false }> =>
  r.status === 403 ? r : { ...r, field: "places" };

/**
 * C30: o extrato de vários lugares (até 10: conta, gaveta, gerência). O saldo inicial é a soma; as linhas vêm
 * mescladas por data e hora, cada uma com o lugar, a contraparte e um saldo corrido consolidado. A transferência
 * com as DUAS pontas entre os lugares escolhidos aparece nas duas, marcada `internal`, e fica fora das entradas e
 * saídas externas (soma uma vez em `totals.internal`). Com um lugar só, os números são os de `lerExtratoAction`.
 * O carimbo de conciliação só aparece: carimbar continua no extrato de um lugar.
 */
export async function lerExtratoConsolidadoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { lugares: LugarDoExtrato[]; de: Date; ate: Date; company_id?: string; origem_carimbo?: FiltroDeOrigemDoCarimbo },
  agora: Date = new Date(),
): Promise<ActionResult<ExtratoConsolidadoView>> {
  const origem = lerOrigemDoCarimbo(input?.origem_carimbo);
  if (!origem.ok) return origem;
  const lista = Array.isArray(input?.lugares) ? input.lugares : [];
  if (lista.length === 0) return fail("VALIDATION_ERROR", "Escolha ao menos um lugar para o extrato.", 422, "places");
  if (lista.length > MAXIMO_DE_LUGARES_DO_EXTRATO) {
    return fail("VALIDATION_ERROR", `O extrato junta até ${MAXIMO_DE_LUGARES_DO_EXTRATO} lugares.`, 422, "places");
  }
  const permitidos: LugarPermitido[] = [];
  const vistos = new Set<string>();
  for (const l of lista) {
    const p = await permitirLugarDoExtrato(db, ator, l);
    if (!p.ok) return noCampoPlaces(p);
    const chave = `${p.data.kind}:${p.data.lugarId}`;
    if (vistos.has(chave)) return fail("VALIDATION_ERROR", "O mesmo lugar aparece mais de uma vez.", 422, "places");
    vistos.add(chave);
    permitidos.push(p.data);
  }
  const per = periodoDoExtrato(input.de, input.ate);
  if (!per.ok) return per;
  const rec = await recorteDaEmpresa(db, input?.company_id);
  if (!rec.ok) return rec;
  const achados: LugarAchado[] = [];
  for (const p of permitidos) {
    const a = await acharLugarDoExtrato(db, ator, p, rec.data);
    if (!a.ok) return noCampoPlaces(a);
    achados.push(a.data);
  }
  const calculados = await Promise.all(achados.map((a) => calcularExtratoDoLugar(db, a, per.data.deDia, per.data.ateDia, agora, false)));

  // Uma transferência é interna quando as duas pontas dela são lugares do extrato.
  const escolhidos = new Set(achados.map((a) => `${a.lugar.kind}:${a.lugar.id}`));
  const idsDeTransferencia = [
    ...new Set(
      calculados.flatMap((c) =>
        [...c.view.lines, ...c.view.scheduled].flatMap((l) => {
          const id = c.meta.get(l.id)?.cash_transfer_id;
          return id ? [id] : [];
        }),
      ),
    ),
  ];
  const transferencias = idsDeTransferencia.length
    ? await db.cashTransfer.findMany({
        where: { id: { in: idsDeTransferencia } },
        select: {
          id: true,
          from_bank_account_id: true,
          from_manager_establishment_id: true,
          from_establishment_id: true,
          to_bank_account_id: true,
          to_manager_establishment_id: true,
          to_establishment_id: true,
          reversed_at: true,
        },
      })
    : [];
  // O estorno grava o par inverso no mesmo instante em que marca `reversed_at`: é assim que se reconhece a linha dele.
  const instanteDoEstorno = new Map(transferencias.map((t) => [t.id, t.reversed_at ? t.reversed_at.getTime() : null]));
  const ponta = (conta: string | null, gerencia: string | null, gaveta: string | null) =>
    conta ? `conta:${conta}` : gerencia ? `gerencia:${gerencia}` : gaveta ? `gaveta:${gaveta}` : null;
  const internas = new Set(
    transferencias
      .filter((t) => {
        const de = ponta(t.from_bank_account_id, t.from_manager_establishment_id, t.from_establishment_id);
        const para = ponta(t.to_bank_account_id, t.to_manager_establishment_id, t.to_establishment_id);
        return de !== null && para !== null && escolhidos.has(de) && escolhidos.has(para);
      })
      .map((t) => t.id),
  );

  type Decorada = { linha: ExtratoConsolidadoLinhaBase; hora: number; grupo: string };
  const decorar = (c: (typeof calculados)[number], achado: LugarAchado, l: ExtratoLinhaView): Decorada => {
    const m = c.meta.get(l.id);
    const interna = !!m?.cash_transfer_id && internas.has(m.cash_transfer_id);
    return {
      linha: { ...l, place: achado.lugar, counterparty: m?.counterparty ?? null, internal: interna },
      hora: m?.hora ?? 0,
      // O par de uma interna fica junto, com a entrada na frente: o saldo corrido não passa por um falso negativo.
      grupo: interna && m?.cash_transfer_id ? m.cash_transfer_id : l.id,
    };
  };
  const ordem = (a: Decorada, b: Decorada) =>
    a.linha.occurred_on.localeCompare(b.linha.occurred_on) ||
    a.hora - b.hora ||
    a.grupo.localeCompare(b.grupo) ||
    (a.linha.direction === b.linha.direction ? 0 : a.linha.direction === "entrada" ? -1 : 1) ||
    a.linha.id.localeCompare(b.linha.id);

  const doCorpo = calculados.flatMap((c, i) => c.view.lines.map((l) => decorar(c, achados[i], l))).sort(ordem);
  const dosAgendados = calculados.flatMap((c, i) => c.view.scheduled.map((l) => decorar(c, achados[i], l))).sort(ordem);

  const abertura = calculados.reduce((s, c) => s + centavos(c.view.opening_balance), 0);
  let corrido = abertura;
  let entradas = 0;
  let saidas = 0;
  let internasTotal = 0;
  const doCorpoHora = new Map(doCorpo.map((d) => [d.linha.id, d.hora]));
  const doCorpoTransf = new Map(doCorpo.map((d) => [d.linha.id, d.grupo]));
  // O filtro por origem só esconde linha DEPOIS do saldo corrido e dos totais: o saldo de cada linha segue o do extrato inteiro.
  const linhasDoCorpo: ExtratoConsolidadoLinhaView[] = doCorpo.map(({ linha }) => {
    const c = centavos(linha.amount);
    corrido += linha.direction === "entrada" ? c : -c;
    if (linha.internal) {
      // Uma transferência tem duas linhas: conta-se só a que entra. O par do estorno desconta o da original (líquido).
      if (linha.direction === "entrada") {
        const doEstorno = doCorpoHora.get(linha.id) === instanteDoEstorno.get(doCorpoTransf.get(linha.id) ?? "");
        internasTotal += doEstorno ? -c : c;
      }
    } else if (linha.direction === "entrada") entradas += c;
    else saidas += c;
    return { ...linha, running_balance: corrido / 100, negative_balance: corrido < 0 };
  });
  const lines = linhasDoCorpo.filter((l) => passaNoFiltroDeOrigem(l, origem.data));

  // Q480: a projeção do conjunto: os agendados das contas, na ordem do extrato (o cartão, sem hora, depois dos movimentos do dia).
  const projected: LinhaProjetadaConsolidadaView[] = [];
  let comAgendados: number | null = null;
  if (per.data.ateDia.getTime() >= hojeEmBrasilia(agora).getTime() && achados.some((a) => a.conta)) {
    type ItemProj = { data: string; hora: number; grupo: string; entrada: boolean; id: string; montar: (saldo: number) => LinhaProjetadaConsolidadaView; delta: number };
    const itens: ItemProj[] = dosAgendados.map((d) => ({
      data: d.linha.occurred_on.slice(0, 10),
      hora: d.hora,
      grupo: d.grupo,
      entrada: d.linha.direction === "entrada",
      id: d.linha.id,
      delta: d.linha.direction === "entrada" ? centavos(d.linha.amount) : -centavos(d.linha.amount),
      montar: (saldo) => ({ kind: "movimento", line: d.linha, running_balance: saldo / 100 }),
    }));
    let depoisCount = 0;
    let depoisLiquido = 0;
    calculados.forEach((c, i) => {
      for (const p of c.view.projected) {
        if (p.kind === "cartao") {
          itens.push({
            data: p.date,
            hora: Number.MAX_SAFE_INTEGER,
            grupo: "",
            entrada: true,
            id: achados[i].lugar.id,
            delta: centavos(p.amount),
            montar: (saldo) => ({ kind: "cartao", place: achados[i].lugar, date: p.date, count: p.count, amount: p.amount, running_balance: saldo / 100 }),
          });
        } else if (p.kind === "depois") {
          depoisCount += p.count;
          depoisLiquido += centavos(p.amount);
        }
      }
    });
    itens.sort(
      (a, b) =>
        a.data.localeCompare(b.data) || a.hora - b.hora || a.grupo.localeCompare(b.grupo) || (a.entrada === b.entrada ? 0 : a.entrada ? -1 : 1) || a.id.localeCompare(b.id),
    );
    let saldoProj = corrido;
    for (const it of itens) {
      saldoProj += it.delta;
      projected.push(it.montar(saldoProj));
    }
    if (depoisCount > 0) {
      saldoProj += depoisLiquido;
      projected.push({ kind: "depois", after: dia(per.data.ateDia), count: depoisCount, amount: depoisLiquido / 100, running_balance: saldoProj / 100 });
    }
    comAgendados = saldoProj / 100;
  }

  return ok({
    places: achados.map((a) => a.lugar),
    opening_balance: abertura / 100,
    closing_balance: corrido / 100,
    balance_with_scheduled: comAgendados,
    projected,
    totals: { inflow_external: entradas / 100, outflow_external: saidas / 100, internal: internasTotal / 100 },
    lines,
    scheduled: dosAgendados.map((d) => d.linha),
  });
}

/** O cálculo do extrato de UM lugar já achado; `meta` leva, por linha, a hora, a transferência e a contraparte (o consolidado as usa). */
async function calcularExtratoDoLugar(
  db: TenantPrismaClient,
  achado: LugarAchado,
  deDia: Date,
  ateDia: Date,
  agora: Date,
  apenasSemCarimbo: boolean,
  origemDoCarimbo: FiltroDeOrigemDoCarimbo | null = null,
): Promise<{ view: ExtratoView; meta: Map<string, MetaDaLinha> }> {
  const { conta, lugar, ondeMovimentos } = achado;
  const desde = new Date(deDia.getTime() + MEIA_NOITE_SP_EM_UTC_MS);
  const ate = new Date(ateDia.getTime() + DIA_MS + MEIA_NOITE_SP_EM_UTC_MS);

  // O saldo só conta movimento com data até hoje: o de data futura é "Agendado" e fica de fora das linhas.
  const fimDeHoje = fimDeHojeEmBrasilia(agora);
  // A parcela de cartão futura também não entra no corpo nem no fechamento: bate com `saldosDasContas`.
  const hojeDia = hojeEmBrasilia(agora);
  const amanhaDia = new Date(hojeDia.getTime() + DIA_MS);
  const teto =(d: Date) => (d.getTime() < fimDeHoje.getTime() ? d : fimDeHoje);

  const [antes, antesCartao, movs, parcelas, agendados] = await Promise.all([
    db.cashMovement.groupBy({
      by: ["direction"],
      where: { ...ondeMovimentos, occurred_at: { lt: teto(desde) } },
      _sum: { amount: true },
    }),
    conta
      ? db.cardReceivable.aggregate({
          where: { bank_account_id: conta.id, canceled_at: null, effective_on: { lt: deDia.getTime() < amanhaDia.getTime() ? deDia : amanhaDia } },
          _sum: { effective_net: true },
        })
      : null,
    db.cashMovement.findMany({
      where: { ...ondeMovimentos, occurred_at: { gte: desde, lt: teto(ate) } },
      include: {
        establishment: { select: { name: true } },
        // O PIX e a transferência caem na conta sem loja: a venda diz a loja e o cliente da linha.
        sale: { select: { number: true, customer_id: true, customer: { select: { name: true } }, establishment: { select: { name: true } } } },
        financial_payment: { select: { entry: { select: { emporio_customer_id: true, emporio_customer: { select: { name: true } }, emporio_supplier_id: true, emporio_supplier: { select: { name: true } } } } } },
      },
      orderBy: [{ occurred_at: "asc" }, { created_at: "asc" }],
    }),
    conta
      ? db.cardReceivable.findMany({
          where: { bank_account_id: conta.id, canceled_at: null, effective_on: { gte: deDia, lte: ateDia.getTime() < hojeDia.getTime() ? ateDia : hojeDia } },
          include: {
            establishment: { select: { name: true } },
            acquirer: { select: { name: true } },
            sale: { select: { number: true, customer_id: true, customer: { select: { name: true } } } },
          },
          orderBy: [{ effective_on: "asc" }, { installment: "asc" }],
        })
      : [],
    conta
      ? db.cashMovement.findMany({
          where: { ...ondeMovimentos, occurred_at: { gte: fimDeHoje, lt: ate } },
          include: {
            establishment: { select: { name: true } },
            sale: { select: { number: true, customer_id: true, customer: { select: { name: true } }, establishment: { select: { name: true } } } },
            financial_payment: { select: { entry: { select: { emporio_customer_id: true, emporio_customer: { select: { name: true } }, emporio_supplier_id: true, emporio_supplier: { select: { name: true } } } } } },
          },
          orderBy: [{ occurred_at: "asc" }, { created_at: "asc" }],
        })
      : [],
  ]);

  let abertura = centavos(decToNum(antesCartao?._sum.effective_net) ?? 0);
  for (const l of antes) {
    const v = centavos(decToNum(l._sum.amount) ?? 0);
    abertura += l.direction === "entrada" ? v : -v;
  }

  // Quem carimbou, por nome (só conta tem carimbo; gaveta e gerência nunca o têm).
  const idsCarimbadores = [
    ...new Set(
      [...movs, ...agendados, ...parcelas].map((l) => l.reconciled_by_user_id).filter((u): u is string => typeof u === "string" && !!u),
    ),
  ];
  const nomes = new Map<string, string>(
    idsCarimbadores.length
      ? (await db.user.findMany({ where: { id: { in: idsCarimbadores } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])
      : [],
  );
  const carimbo = (r: { reconciled_at: Date | null; reconciled_by_user_id: string | null; reconciled_source: OrigemDoCarimbo | null }) => ({
    reconciled_at: r.reconciled_at ? r.reconciled_at.toISOString() : null,
    reconciled_by: r.reconciled_at && r.reconciled_by_user_id ? (nomes.get(r.reconciled_by_user_id) ?? null) : null,
    reconciled_source: r.reconciled_at ? (r.reconciled_source ?? ("manual" as const)) : null,
  });

  // Transferência entre contas de empresas diferentes: o extrato diz isso e nomeia a outra empresa (conta sem empresa não conta).
  const outraEmpresaDaTransferencia = new Map<string, { deConta: string; deEmpresa: string; paraConta: string; paraEmpresa: string }>();
  const idsDeTransferenciaDoLugar = [
    ...new Set([...movs, ...agendados].flatMap((m) => (m.origin === "transferencia" && m.cash_transfer_id ? [m.cash_transfer_id] : []))),
  ];
  if (idsDeTransferenciaDoLugar.length) {
    const transf = await db.cashTransfer.findMany({
      where: { id: { in: idsDeTransferenciaDoLugar }, from_bank_account_id: { not: null }, to_bank_account_id: { not: null } },
      select: { id: true, from_bank_account_id: true, to_bank_account_id: true },
    });
    const contaIds = [...new Set(transf.flatMap((t) => [t.from_bank_account_id, t.to_bank_account_id]).filter((x): x is string => !!x))];
    const contasDe = contaIds.length ? await db.bankAccount.findMany({ where: { id: { in: contaIds } }, select: { id: true, company_id: true } }) : [];
    const empresaIds = [...new Set(contasDe.map((c) => c.company_id).filter((x): x is string => !!x))];
    const empresasDe = empresaIds.length ? await db.emporioCompany.findMany({ where: { id: { in: empresaIds } }, select: { id: true, name: true } }) : [];
    const empresaDaConta = (contaId: string | null) => {
      const cid = contasDe.find((c) => c.id === contaId)?.company_id;
      return cid ? { id: cid, name: empresasDe.find((e) => e.id === cid)?.name ?? "outra empresa" } : null;
    };
    for (const t of transf) {
      const de = empresaDaConta(t.from_bank_account_id);
      const para = empresaDaConta(t.to_bank_account_id);
      if (de && para && de.id !== para.id && t.from_bank_account_id && t.to_bank_account_id) {
        outraEmpresaDaTransferencia.set(t.id, {
          deConta: t.from_bank_account_id,
          deEmpresa: de.name,
          paraConta: t.to_bank_account_id,
          paraEmpresa: para.name,
        });
      }
    }
  }
  const linhaDoMovimento = (m: (typeof movs)[number]): ExtratoLinhaView => {
    const t = m.origin === "transferencia" && m.cash_transfer_id ? outraEmpresaDaTransferencia.get(m.cash_transfer_id) : undefined;
    // A outra empresa é a da ponta que NÃO é a conta deste movimento (vale também para o par do estorno, que inverte o sentido).
    const outra = t ? (m.bank_account_id === t.deConta ? t.paraEmpresa : t.deEmpresa) : null;
    return linhaDeMovimento(m, lugar.name, carimbo(m), outra);
  };

  const todas: ExtratoLinhaView[] = [
    ...movs.map(linhaDoMovimento),
    ...parcelas.map((p): ExtratoLinhaView => ({
      kind: "cartao",
      id: p.id,
      occurred_on: dia(p.effective_on),
      direction: "entrada",
      amount: decToNum(p.effective_net) ?? 0,
      origin: "cartao",
      establishment_id: p.establishment_id,
      establishment_name: p.establishment.name,
      description: `Cartão, parcela ${p.installment}/${p.installments}`,
      customer_name: p.sale?.customer?.name ?? null,
      sale_number: p.sale?.number ?? null,
      sale_id: p.sale_id,
      customer_id: p.sale?.customer_id ?? null,
      counterparty: p.sale?.customer?.name ?? null,
      acquirer_name: p.acquirer?.name ?? null,
      brand: p.brand,
      confirmed_net: decToNum(p.confirmed_net),
      ...carimbo(p),
    })),
  ].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on));

  // Frente B: o ajuste da conferência fica logo abaixo da linha de cartão a que pertence (quando ela está no período).
  const parcelaDoAjuste = new Map(movs.filter((m) => m.origin === "ajuste_cartao" && m.card_receivable_id).map((m) => [m.id, m.card_receivable_id as string]));
  const idsDeCartao = new Set(todas.filter((l) => l.kind === "cartao").map((l) => l.id));
  const ajustesDe = new Map<string, ExtratoLinhaView[]>();
  const ordenadas: ExtratoLinhaView[] = [];
  for (const l of todas) {
    const pai = l.kind === "movimento" ? parcelaDoAjuste.get(l.id) : undefined;
    if (pai && idsDeCartao.has(pai)) ajustesDe.set(pai, [...(ajustesDe.get(pai) ?? []), l]);
    else ordenadas.push(l);
  }
  todas.length = 0;
  for (const l of ordenadas) {
    todas.push(l);
    if (l.kind === "cartao") todas.push(...(ajustesDe.get(l.id) ?? []));
  }

  // Q480: o saldo de cada linha sai do extrato inteiro, antes dos filtros: cada número é o saldo real depois daquela linha.
  const corrida = comSaldoCorrido(abertura / 100, todas);
  const comSaldo = corrida.linhas;

  // O total sem carimbo se calcula ANTES do filtro, para o aviso não mudar com ele.
  const semCarimbo = conta ? comSaldo.filter((l) => l.reconciled_at === null) : [];
  const linhas = comSaldo.filter((l) => (apenasSemCarimbo ? l.reconciled_at === null : true) && passaNoFiltroDeOrigem(l, origemDoCarimbo));

  const meta = new Map<string, MetaDaLinha>();
  for (const m of [...movs, ...agendados]) {
    meta.set(m.id, { hora: m.occurred_at.getTime(), cash_transfer_id: m.cash_transfer_id, counterparty: contraparteDoMovimento(m) });
  }
  // A parcela de cartão não tem hora: no dia, vem depois dos movimentos (como no extrato de um lugar).
  for (const p of parcelas) {
    meta.set(p.id, {
      hora: Number.MAX_SAFE_INTEGER,
      cash_transfer_id: null,
      counterparty: p.sale?.customer_id && p.sale.customer ? { kind: "cliente", id: p.sale.customer_id, name: p.sale.customer.name } : null,
    });
  }

  // C171: só conta. O saldo com agendados não depende do período; as parcelas futuras do cartão aparecem só dentro dele.
  let saldoComAgendados: number | null = null;
  const cartaoAgendado: ExtratoView["scheduled_card"] = [];
  const projetado: LinhaProjetadaView[] = [];
  if (conta) {
    const saldoDeHoje = (await saldosDasContas(db, agora)).get(conta.id) ?? 0;
    saldoComAgendados = (saldoDeHoje + ((await agendadosDasContas(db, agora)).get(conta.id) ?? 0)) / 100;
    // Sem teto no começo do período: a projeção precisa de toda parcela entre hoje e o fim para o último saldo bater com `balance_with_scheduled`.
    const porDia = await db.cardReceivable.groupBy({
      by: ["effective_on"],
      where: { bank_account_id: conta.id, canceled_at: null, effective_on: { gt: hojeDia, lte: ateDia } },
      _count: { _all: true },
      _sum: { effective_net: true },
      orderBy: { effective_on: "asc" },
    });
    const cartaoPorDia = porDia.map((g) => ({ date: dia(g.effective_on), count: g._count._all, amount: centavos(decToNum(g._sum.effective_net) ?? 0) }));
    for (const g of cartaoPorDia) if (g.date >= dia(deDia)) cartaoAgendado.push({ date: g.date, count: g.count, amount: g.amount / 100 });

    // Q480: a projeção só existe quando o período chega até hoje; começa do fechamento e termina no `balance_with_scheduled`.
    if (ateDia.getTime() >= hojeDia.getTime()) {
      // A mesma ordem da tela: por dia, o movimento antes do cartão; os movimentos já vêm por `occurred_at` (o sort é estável).
      const itens = [
        ...agendados.map((m) => {
          const linha = linhaDoMovimento(m);
          return { data: linha.occurred_on.slice(0, 10), tipo: 0, linha };
        }),
        ...cartaoPorDia.map((g) => ({ data: g.date, tipo: 1, g })),
      ].sort((a, b) => (a.data === b.data ? a.tipo - b.tipo : a.data < b.data ? -1 : 1));
      let corridoProj = centavos(corrida.fechamento);
      for (const it of itens) {
        if ("linha" in it) {
          corridoProj += it.linha.direction === "entrada" ? centavos(it.linha.amount) : -centavos(it.linha.amount);
          projetado.push({ kind: "movimento", line: it.linha, running_balance: corridoProj / 100 });
        } else {
          corridoProj += it.g.amount;
          projetado.push({ kind: "cartao", date: it.g.date, count: it.g.count, amount: it.g.amount / 100, running_balance: corridoProj / 100 });
        }
      }
      // O que fica depois do fim do período: uma linha de resumo, para o último saldo bater com o do topo.
      const [movDepois, cartaoDepois] = await Promise.all([
        db.cashMovement.groupBy({ by: ["direction"], where: { ...ondeMovimentos, occurred_at: { gte: ate } }, _sum: { amount: true }, _count: { _all: true } }),
        db.cardReceivable.aggregate({
          where: { bank_account_id: conta.id, canceled_at: null, effective_on: { gt: ateDia } },
          _sum: { effective_net: true },
          _count: { _all: true },
        }),
      ]);
      let liquidoDepois = centavos(decToNum(cartaoDepois._sum.effective_net) ?? 0);
      let quantosDepois = cartaoDepois._count._all;
      for (const g of movDepois) {
        const v = centavos(decToNum(g._sum.amount) ?? 0);
        liquidoDepois += g.direction === "entrada" ? v : -v;
        quantosDepois += g._count._all;
      }
      if (quantosDepois > 0) {
        corridoProj += liquidoDepois;
        projetado.push({ kind: "depois", after: dia(ateDia), count: quantosDepois, amount: liquidoDepois / 100, running_balance: corridoProj / 100 });
      }
    }
  }

  const view: ExtratoView = {
    place: lugar,
    account: conta ? { id: conta.id, name: conta.name, bank: conta.bank } : null,
    opening_balance: abertura / 100,
    lines: linhas,
    scheduled: agendados.map(linhaDoMovimento),
    balance_with_scheduled: saldoComAgendados,
    scheduled_card: cartaoAgendado,
    projected: projetado,
    closing_balance: corrida.fechamento,
    unreconciled_count: semCarimbo.length,
    unreconciled_total: semCarimbo.reduce((s, l) => s + centavos(Math.abs(l.amount)), 0) / 100,
  };
  return { view, meta };
}

type KindDaLinha = "movimento" | "cartao";
type LinhaDoCarimbo = {
  conta_id: string | null;
  descricao: string;
  valor: number;
  dia: Date;
  carimbada: boolean;
};

const diaBr = (d: Date) => `${dia(d).slice(8, 10)}/${dia(d).slice(5, 7)}`;

/** Acha a linha de conta a carimbar; devolve a recusa quando não existe ou não é de conta. */
async function acharLinhaDeConta(
  db: TenantPrismaClient,
  input: { kind: KindDaLinha; id: string },
): Promise<{ linha: LinhaDoCarimbo } | { erro: ActionResult<never> }> {
  if (input?.kind !== "movimento" && input?.kind !== "cartao") {
    return { erro: fail("VALIDATION_ERROR", "Escolha o tipo da linha: movimento ou cartão.", 422, "kind") };
  }
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) return { erro: fail("VALIDATION_ERROR", "Escolha a linha.", 422, "id") };
  if (input.kind === "movimento") {
    const m = await db.cashMovement.findFirst({ where: { id } });
    if (!m) return { erro: fail("NOT_FOUND", "Linha não encontrada.", 404, "id") };
    if (!m.bank_account_id) {
      return { erro: fail("LINHA_NAO_E_DE_CONTA", "Só linha de conta bancária é conferida com o banco.", 422, "id") };
    }
    return {
      linha: {
        conta_id: m.bank_account_id,
        descricao: descricaoDoMovimento(m),
        valor: decToNum(m.amount) ?? 0,
        dia: inicioDoDiaEmSaoPaulo(m.occurred_at),
        carimbada: !!m.reconciled_at,
      },
    };
  }
  const p = await db.cardReceivable.findFirst({ where: { id, canceled_at: null } });
  if (!p) return { erro: fail("NOT_FOUND", "Linha não encontrada.", 404, "id") };
  return {
    linha: {
      conta_id: p.bank_account_id,
      descricao: `Cartão, parcela ${p.installment}/${p.installments}`,
      valor: decToNum(p.effective_net) ?? 0,
      dia: p.effective_on,
      carimbada: !!p.reconciled_at,
    },
  };
}

/** Marca a linha do extrato como conferida com o banco. Não mexe em valor nem em saldo. */
export async function carimbarLinhaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { kind: KindDaLinha; id: string; received_amount?: number },
): Promise<ActionResult<{ kind: KindDaLinha; id: string; reconciled_at: string; reconciled_by: string }>> {
  const neg = await exigir(db, ator, "dinheiro", "conferir o extrato com o banco");
  if (neg) return neg;
  const a = await acharLinhaDeConta(db, input);
  if ("erro" in a) return a.erro;
  const { linha } = a;
  if (linha.carimbada) return fail("JA_CARIMBADO", "Esta linha já foi conferida com o banco.", 409, "id");
  const id = input.id.trim();
  // Q352: na linha de cartão, carimbar É conferir a parcela (o valor padrão é o previsto).
  if (input.kind === "cartao") {
    const r = await conferirParcelaAction(db, ator, id, { received_amount: input.received_amount ?? linha.valor });
    if (!r.ok) return r.code === "JA_CONFERIDA" ? fail("JA_CARIMBADO", "Esta linha já foi conferida com o banco.", 409, "id") : r;
    // A conferência da parcela não conhece a origem: aqui o carimbo é manual.
    await db.cardReceivable.updateMany({ where: { id, reconciled_at: { not: null }, reconciled_source: null }, data: { reconciled_source: "manual" } });
    return ok({ kind: "cartao", id, reconciled_at: r.data.reconciled_at, reconciled_by: r.data.reconciled_by ?? "" });
  }
  const agora = new Date();
  const quem = await db.user.findFirst({ where: { id: ator.id }, select: { name: true } });
  const gravou = await db.$transaction(async (tx) => {
    // C107: carimbar é efeito financeiro no dia da linha, na empresa da conta.
    const fechado = await guardaDoPeriodo(tx as unknown as TenantTransactionClient, [{ companyId: await empresaDaConta(tx as unknown as TenantTransactionClient, linha.conta_id as string), data: linha.dia, tipo: "financeiro", field: "id" }]);
    if (!fechado.ok) return fechado;
    const alvo = { where: { id, reconciled_at: null }, data: { reconciled_at: agora, reconciled_by_user_id: ator.id, reconciled_source: "manual" as const } };
    const r = input.kind === "movimento" ? await tx.cashMovement.updateMany(alvo) : await tx.cardReceivable.updateMany(alvo);
    if (r.count === 0) return false;
    await registrarNoHistorico(tx, ator, {
      action: "conciliacao.carimbar",
      target_type: "conta",
      target_id: linha.conta_id,
      summary: `Conferiu com o banco ${linha.descricao}, ${dinheiro(linha.valor)} de ${diaBr(linha.dia)}`,
    });
    return true;
  });
  if (typeof gravou === "object") return gravou;
  if (!gravou) return fail("JA_CARIMBADO", "Esta linha já foi conferida com o banco.", 409, "id");
  return ok({ kind: input.kind, id, reconciled_at: agora.toISOString(), reconciled_by: quem?.name ?? "" });
}

/** Tira o carimbo da linha (a conferência foi um engano). */
export async function descarimbarLinhaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { kind: KindDaLinha; id: string },
): Promise<ActionResult<{ kind: KindDaLinha; id: string }>> {
  const neg = await exigir(db, ator, "dinheiro", "desfazer a conferência do extrato");
  if (neg) return neg;
  const a = await acharLinhaDeConta(db, input);
  if ("erro" in a) return a.erro;
  const { linha } = a;
  if (!linha.carimbada) return fail("SEM_CARIMBO", "Esta linha ainda não foi conferida com o banco.", 409, "id");
  const id = input.id.trim();
  // Q352: na linha de cartão, tirar o carimbo É desfazer a conferência.
  if (input.kind === "cartao") {
    const r = await desfazerConferenciaAction(db, ator, id, { reason: "Conferência desfeita no extrato" });
    if (!r.ok) return r.code === "NAO_CONFERIDA" ? fail("SEM_CARIMBO", "Esta linha ainda não foi conferida com o banco.", 409, "id") : r;
    return ok({ kind: "cartao", id });
  }
  // Entrega 5: o movimento casado com uma linha do extrato só solta pelo "desfazer" do par (senão a linha ficaria casada sem carimbo).
  // A checagem fica na MESMA transação do update: numa corrida a recusa certa continua sendo CASADA_NO_EXTRATO.
  const limpou = await db.$transaction(async (tx) => {
    const casada = await tx.emporioBankStatementLine.findFirst({ where: { cash_movement_id: id }, select: { id: true } });
    if (casada) return "casada" as const;
    // C107: descarimbar é efeito financeiro no dia da linha, na empresa da conta.
    const fechado = await guardaDoPeriodo(tx as unknown as TenantTransactionClient, [{ companyId: await empresaDaConta(tx as unknown as TenantTransactionClient, linha.conta_id as string), data: linha.dia, tipo: "financeiro", field: "id" }]);
    if (!fechado.ok) return fechado;
    const alvo = {
      where: { id, reconciled_at: { not: null }, statement_line: { is: null } },
      data: { reconciled_at: null, reconciled_by_user_id: null, reconciled_source: null },
    };
    const r = input.kind === "movimento" ? await tx.cashMovement.updateMany(alvo) : await tx.cardReceivable.updateMany(alvo);
    if (r.count === 0) {
      const casouAgora = await tx.emporioBankStatementLine.findFirst({ where: { cash_movement_id: id }, select: { id: true } });
      return casouAgora ? ("casada" as const) : false;
    }
    await registrarNoHistorico(tx, ator, {
      action: "conciliacao.descarimbar",
      target_type: "conta",
      target_id: linha.conta_id,
      summary: `Desfez a conferência de ${linha.descricao}, ${dinheiro(linha.valor)} de ${diaBr(linha.dia)}`,
    });
    return true;
  });
  if (typeof limpou === "object") return limpou;
  if (limpou === "casada") {
    return fail("CASADA_NO_EXTRATO", "Esta linha está casada com uma linha do extrato do banco: desfaça o par na conciliação primeiro.", 409, "id");
  }
  if (!limpou) return fail("SEM_CARIMBO", "Esta linha ainda não foi conferida com o banco.", 409, "id");
  return ok({ kind: input.kind, id });
}

/** O lote vale para linhas de movimento da conta (a parcela de cartão se confere pela conferência de cartão). */
export const MAXIMO_DE_LINHAS_NO_LOTE = 200;

class RecusaDoLote extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa do lote");
  }
}

function lerIdsDoLote(input: { kind?: unknown; ids?: unknown } | undefined): ActionResult<string[]> {
  if (input?.kind !== undefined && input.kind !== "movimento") {
    return fail("VALIDATION_ERROR", "O lote vale só para linhas de movimento. A parcela de cartão se confere pela conferência de cartão.", 422, "kind");
  }
  const bruto = input?.ids;
  if (!Array.isArray(bruto) || bruto.length === 0) return fail("VALIDATION_ERROR", "Escolha ao menos uma linha.", 422, "ids");
  if (bruto.length > MAXIMO_DE_LINHAS_NO_LOTE) {
    return fail("VALIDATION_ERROR", `O lote leva até ${MAXIMO_DE_LINHAS_NO_LOTE} linhas por vez.`, 422, "ids");
  }
  const ids: string[] = [];
  for (const v of bruto) {
    const id = typeof v === "string" ? v.trim() : "";
    if (!id) return fail("VALIDATION_ERROR", "Cada linha do lote precisa de um id.", 422, "ids");
    ids.push(id);
  }
  if (new Set(ids).size !== ids.length) return fail("VALIDATION_ERROR", "Há linha repetida no lote.", 422, "ids");
  return ok(ids);
}

const recusaDaLinha = (code: string, message: string, status: number, id: string) => new RecusaDoLote(fail(code, message, status, "ids", { id }));

/** Lê as linhas do lote na transação e recusa o lote INTEIRO se alguma não existe ou não é de conta. */
async function lerLinhasDoLote(tx: TenantPrismaClient, ids: string[]) {
  const linhas = await tx.cashMovement.findMany({ where: { id: { in: ids } } });
  const porId = new Map(linhas.map((m) => [m.id, m]));
  for (const id of ids) {
    const m = porId.get(id);
    if (!m) throw recusaDaLinha("NOT_FOUND", "Linha não encontrada.", 404, id);
    if (!m.bank_account_id) throw recusaDaLinha("LINHA_NAO_E_DE_CONTA", "Só linha de conta bancária é conferida com o banco.", 422, id);
  }
  return ids.map((id) => porId.get(id) as (typeof linhas)[number]);
}

/** C107: carimbar ou descarimbar muda o efeito financeiro no dia de CADA linha, na empresa da conta dela. */
async function guardaDasLinhasDoLote(tx: Parameters<typeof guardaDoPeriodo>[0], linhas: { bank_account_id: string | null; occurred_at: Date }[]) {
  const empresas = new Map<string, string>();
  const efeitos = [];
  for (const m of linhas) {
    const conta = m.bank_account_id as string;
    if (!empresas.has(conta)) empresas.set(conta, await empresaDaConta(tx, conta));
    efeitos.push({ companyId: empresas.get(conta) as string, data: m.occurred_at, tipo: "financeiro" as const, field: "ids" });
  }
  return guardaDoPeriodo(tx, efeitos);
}

/** O alvo do Histórico: a conta, quando o lote é todo de uma conta só. */
const contaDoLote = (linhas: { bank_account_id: string | null }[]) => {
  const contas = new Set(linhas.map((l) => l.bank_account_id));
  return contas.size === 1 ? ([...contas][0] ?? null) : null;
};

/**
 * Carimba uma lista de linhas de movimento (até 200) com a origem `manual`, numa transação: se uma linha não vale
 * (inexistente, de gaveta, já carimbada), o lote inteiro é recusado, com `details.id` dizendo qual. Só carimba.
 */
export async function carimbarLinhasEmLoteAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { kind?: unknown; ids?: unknown },
): Promise<ActionResult<{ count: number; ids: string[]; reconciled_at: string }>> {
  const neg = await exigir(db, ator, "dinheiro", "conferir o extrato com o banco");
  if (neg) return neg;
  const lidos = lerIdsDoLote(input);
  if (!lidos.ok) return lidos;
  const ids = lidos.data;
  const agora = new Date();
  try {
    await db.$transaction(async (tx) => {
      const linhas = await lerLinhasDoLote(tx as unknown as TenantPrismaClient, ids);
      for (const m of linhas) {
        if (m.reconciled_at) throw recusaDaLinha("JA_CARIMBADO", "Esta linha já foi conferida com o banco.", 409, m.id);
      }
      const fechado = await guardaDasLinhasDoLote(tx as unknown as TenantTransactionClient, linhas);
      if (!fechado.ok) throw new RecusaDoLote(fechado);
      const r = await tx.cashMovement.updateMany({
        where: { id: { in: ids }, reconciled_at: null },
        data: { reconciled_at: agora, reconciled_by_user_id: ator.id, reconciled_source: "manual" },
      });
      if (r.count !== ids.length) throw new RecusaDoLote(fail("JA_CARIMBADO", "Uma das linhas acabou de ser conferida por outra pessoa. Nada foi gravado.", 409, "ids"));
      await registrarNoHistorico(tx, ator, {
        action: "conciliacao.carimbar_lote",
        target_type: "conta",
        target_id: contaDoLote(linhas),
        summary: `Conferiu com o banco ${ids.length} linha(s) do extrato, de uma vez`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDoLote) return err.recusa;
    throw err;
  }
  return ok({ count: ids.length, ids, reconciled_at: agora.toISOString() });
}

/**
 * Tira o carimbo de uma lista de linhas de movimento (até 200), numa transação. Recusa o lote inteiro se alguma
 * não tem carimbo ou está casada com uma linha do extrato do banco (`CASADA_NO_EXTRATO`: o par se desfaz na conciliação).
 */
export async function descarimbarLinhasEmLoteAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { kind?: unknown; ids?: unknown },
): Promise<ActionResult<{ count: number; ids: string[] }>> {
  const neg = await exigir(db, ator, "dinheiro", "desfazer a conferência do extrato");
  if (neg) return neg;
  const lidos = lerIdsDoLote(input);
  if (!lidos.ok) return lidos;
  const ids = lidos.data;
  try {
    await db.$transaction(async (tx) => {
      const linhas = await lerLinhasDoLote(tx as unknown as TenantPrismaClient, ids);
      for (const m of linhas) {
        if (!m.reconciled_at) throw recusaDaLinha("SEM_CARIMBO", "Esta linha ainda não foi conferida com o banco.", 409, m.id);
      }
      const casadas = await tx.emporioBankStatementLine.findMany({ where: { cash_movement_id: { in: ids } }, select: { cash_movement_id: true } });
      const casada = ids.find((id) => casadas.some((c) => c.cash_movement_id === id));
      if (casada) {
        throw recusaDaLinha("CASADA_NO_EXTRATO", "Esta linha está casada com uma linha do extrato do banco: desfaça o par na conciliação primeiro.", 409, casada);
      }
      const fechado = await guardaDasLinhasDoLote(tx as unknown as TenantTransactionClient, linhas);
      if (!fechado.ok) throw new RecusaDoLote(fechado);
      const r = await tx.cashMovement.updateMany({
        where: { id: { in: ids }, reconciled_at: { not: null }, statement_line: { is: null } },
        data: { reconciled_at: null, reconciled_by_user_id: null, reconciled_source: null },
      });
      if (r.count !== ids.length) throw new RecusaDoLote(fail("SEM_CARIMBO", "Uma das linhas mudou enquanto o lote rodava. Nada foi gravado.", 409, "ids"));
      await registrarNoHistorico(tx, ator, {
        action: "conciliacao.descarimbar_lote",
        target_type: "conta",
        target_id: contaDoLote(linhas),
        summary: `Desfez a conferência de ${ids.length} linha(s) do extrato, de uma vez`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDoLote) return err.recusa;
    throw err;
  }
  return ok({ count: ids.length, ids });
}

/**
 * Q372: o PIX e a transferência da venda caem na conta no ato; o Financeiro corrige o dia da linha
 * quando o dinheiro caiu em outro. Só a linha de conta com origem `venda` e sem carimbo: fiado, boleto
 * e cheque escolhem a data na baixa, e despesa, compra e transferência guardam a data em outro registro.
 */
export async function corrigirDataDoMovimentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { occurred_on: string | Date },
): Promise<ActionResult<ExtratoLinhaView>> {
  const neg = await exigir(db, ator, "dinheiro", "corrigir a data do extrato");
  if (neg) return neg;
  const movId = typeof id === "string" ? id.trim() : "";
  if (!movId) return fail("VALIDATION_ERROR", "Escolha a linha.", 422, "id");
  const m = await db.cashMovement.findFirst({
    where: { id: movId },
    include: {
      establishment: { select: { name: true } },
      sale: { select: { number: true, customer_id: true, customer: { select: { name: true } }, establishment: { select: { name: true } } } },
    },
  });
  if (!m) return fail("NOT_FOUND", "Linha não encontrada.", 404, "id");
  if (m.reconciled_at) return fail("JA_CARIMBADA", "Desfaça a conferência antes de corrigir a data.", 409, "occurred_on");
  if (!m.bank_account_id || m.origin !== "venda") {
    return fail("LINHA_NAO_CORRIGIVEL", "Só a data do PIX ou da transferência da venda se corrige aqui.", 422, "occurred_on");
  }
  const bruta = input?.occurred_on as unknown;
  if (bruta === null || bruta === undefined || (typeof bruta === "string" && !bruta.trim())) {
    return fail("VALIDATION_ERROR", "Informe a data em que o dinheiro caiu.", 422, "occurred_on");
  }
  const data = await lerDataDaBaixaDoAtor(db, ator, bruta, "occurred_on");
  if (!data.ok) return data;
  const novo = data.data.instante(new Date());
  const de = dia(inicioDoDiaEmSaoPaulo(m.occurred_at));

  const gravou = await db.$transaction(async (tx) => {
    // C107: a correção muda o efeito de uma data para outra: a antiga e a nova entram na guarda.
    const empresa = await empresaDaConta(tx as unknown as TenantTransactionClient, m.bank_account_id as string);
    const fechado = await guardaDoPeriodo(tx as unknown as TenantTransactionClient, [
      { companyId: empresa, data: m.occurred_at, tipo: "financeiro", field: "occurred_on" },
      { companyId: empresa, data: novo, tipo: "financeiro", field: "occurred_on" },
    ]);
    if (!fechado.ok) return fechado;
    const r = await tx.cashMovement.updateMany({ where: { id: m.id, reconciled_at: null }, data: { occurred_at: novo } });
    if (r.count === 0) return false;
    await registrarNoHistorico(tx, ator, {
      action: "financeiro.data_corrigida",
      target_type: "conta",
      target_id: m.bank_account_id,
      summary: `Corrigiu a data do recebimento da venda nº ${m.sale?.number ?? "?"} de ${dataBr(de)} para ${dataBr(dia(data.data.dia))}`,
    });
    return true;
  });
  if (typeof gravou === "object") return gravou;
  if (!gravou) return fail("JA_CARIMBADA", "Desfaça a conferência antes de corrigir a data.", 409, "occurred_on");
  return ok(linhaDeMovimento({ ...m, occurred_at: novo }, "", { reconciled_at: null, reconciled_by: null, reconciled_source: null }));
}
