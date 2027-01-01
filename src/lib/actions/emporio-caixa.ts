import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { lerPagina, recortar } from "@/lib/emporio/paginacao";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir, exigirUma, papelDoEmporio, pode, recusaDe, recusarFiscal, soOProprioTurno } from "@/lib/emporio/papel";
import { chaveDeSistemaPara, idDoCentroDeSistema } from "@/lib/emporio/estrutura";
import { createLinkedEntry, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { resolverTurno } from "@/lib/emporio/turno";
import {
  camposDeEncargoParaGravar,
  dinheiroDaBaixa,
  encargosDaBaixa,
  encargosInformados,
  lerAjusteDaBaixa,
  recusaDeDescontoSemPapel,
  ehInstanteFuturo,
  recusaDeSaldoNegativo,
  type AjusteDaBaixa,
  type SaldoParaConferir,
} from "@/lib/emporio/baixas";
import { conferirEncargosDaBaixa, type ConferenciaDeEncargos } from "@/lib/actions/emporio-encargos";
import { CATEGORIA_DIFERENCA_CAIXA, VIGENCIA_DESDE_SEMPRE, hojeEmBrasilia } from "@/lib/emporio/cartao";
import { fimDeHojeEmBrasilia, instanteDaBaixa, lerDataDaBaixa } from "@/lib/emporio/data-da-baixa";
import {
  criarTaxaAction,
  editarTaxaAction,
  garantirAdquirenteMaquininha,
  listarTaxasAction,
  novaVigenciaAction,
  removerTaxaAction,
  type TaxaView,
} from "@/lib/actions/emporio-cartoes";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { MOTIVO_DEVOLUCAO_NAO_ESTORNA, recusaDeTituloEntreEmpresas, transferenciaEhDevolucao } from "@/lib/emporio/entre-empresas";
import { diferencas, dinheiro, registrarNoHistorico, type AcaoDoHistorico } from "@/lib/emporio/historico";
import { campoFaltante, chequeIncompleto, lerCamposDoEmitente, NOME_DO_STATUS, ordenarCarteira, ROTULO_DO_CAMPO } from "@/lib/emporio/cheque";
import { diaUtc, vencimentoEfetivo } from "@/lib/emporio/fiado";
import { empresaDaConta, empresaDaLoja, escritaComDataDeHoje, guardaDoPeriodo, mesDe, semEfeitoNoPeriodo, type EfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { acharLojaParaEscrita } from "@/lib/actions/emporio-estoque";
import { CATEGORIA_VENDAS } from "@/lib/actions/emporio-vendas";
import { CATEGORIA_ACORDO } from "@/lib/emporio/acordo";
import { CATEGORIA_RECEBER_AVULSA } from "@/lib/actions/emporio-receber";
import { contaPixDisponivelParaLoja } from "@/lib/emporio/conta-pix";
import { contaValeNaLojaWhere, contasSoDaLoja, gravarLojasDaConta, lerLojasDasContas } from "@/lib/emporio/lojas-da-conta";
import { cnpjValido, normalizarCnpj } from "@/lib/contatos/cadastro";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { dataBr } from "@/lib/emporio/datas";
import { chaveDaLiquidacaoDeReceber, chavesDaLiquidacao } from "@/lib/emporio/chave-da-liquidacao";
import { estornarBaixaSemDinheiroNaTransacao } from "@/lib/actions/emporio-estornos";
import { estornarLancamentoDiretoNaTx, gravarSaidaDiretaNaTx } from "@/lib/actions/emporio-lancamento-direto";
import { RecusaDespesa } from "@/lib/actions/emporio-despesas";
import {
  empresaParaCadastro,
  empresaParaTroca,
  exigirMesmaEmpresa,
  exigirMesmaEmpresaDeContas,
  exigirMesmaEmpresaDeLojas,
  RecusaDeEmpresa,
  recorteDaEmpresa,
  cruzarLojas,
  type TxEmpresa,
} from "@/lib/actions/emporio-empresas";

/**
 * Empório: fiado, contas, caixa, cheques, boletos e transferências (Q82, Q83, Q86).
 * Saldo nunca é gravado (invariante 2): é a soma dos `CashMovement`; o fiado é o valor do lançamento menos os
 * `FinancialPayment`. As actions validam a entrada sozinhas, sem depender do Zod da rota.
 */

const NAO_ACHADO = (o: string, field?: string) => fail("NOT_FOUND", `${o} não encontrado.`, 404, field);


const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const arred2 = (n: number) => centavos(n) / 100;
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

// ---------------------------------------------------------------------------
// Fiado
// ---------------------------------------------------------------------------

export type FiadoEntradaView = {
  entry_id: string;
  sale_id: string | null;
  establishment_id: string | null;
  amount: number;
  paid: number;
  open: number;
  due_date: string | null;
  overdue: boolean;
  /** C19: a previsão de liquidação (AAAA-MM-DD). */
  expected_on: string | null;
  category: string | null;
  /** C76: nulo na parcela de acordo e na conta avulsa. */
  sale_number: number | null;
  /** C76: AAAA-MM-DD em Brasília: data da venda; na parcela e na avulsa, a criação do lançamento. */
  issued_on: string;
  /** C76: rótulo da parcela ou descrição da avulsa; nulo na venda. */
  label: string | null;
};

export type FiadoClienteView = {
  customer_id: string;
  customer_name: string;
  phone: string | null;
  owed: number;
  document: string | null;
  /** Só de vendas em aberto; nulo sem venda ligada. */
  oldest_sale_at: string | null;
  oldest_due_date: string | null;
  overdue_amount: number;
  /** O aberto que vence hoje e o que vence depois. */
  due_today_amount: number;
  upcoming_amount: number;
  entries: FiadoEntradaView[];
};

type EntradaAberta = {
  id: string;
  related_id: string | null;
  establishment_id: string | null;
  emporio_customer_id: string | null;
  amount: unknown;
  due_date: Date | null;
  /** C19: previsão de liquidação. */
  expected_on: Date | null;
  created_at: Date;
  sold_at: Date;
  /** Fiado sem data própria vale a venda mais o prazo padrão (`vencimentoEfetivo`). */
  effective_due_date: Date;
  open_cent: number;
  paid_cent: number;
  agreement_id: string | null;
  installment_label: string | null;
  category: string | null;
  sale_number: number | null;
  manual_description: string | null;
  /** Q685: o devedor sem cadastro, como foi digitado na conta avulsa. */
  emporio_other_name: string | null;
};

/**
 * Só o lançamento de VENDA aponta para venda: a conta a receber manual guarda a LOJA em `related_id` (C15, C16), e
 * esse id nunca pode virar `sale_id` de movimento nem de parte.
 */
const vendaDoLancamento = (e: { category: string | null; agreement_id: string | null; related_id: string | null }) =>
  e.category === CATEGORIA_VENDAS && !e.agreement_id ? e.related_id : null;

/**
 * Sufixo de `notes` que marca a parcela extra do acordo (cheque devolvido ou boleto mandado ao fiado, de origem já
 * absorvida). Gravado só aqui; `emporio-acordos.ts` lê por `ehParcelaExtra`.
 */
const SUFIXO_PARCELA_EXTRA = "parcela extra";
export const ehParcelaExtra = (notes: string | null | undefined) => !!notes && notes.endsWith(SUFIXO_PARCELA_EXTRA);

const diaBr = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Lançamentos de venda e parcelas de acordo do Empório ainda em aberto, com o saldo calculado pela soma dos pagamentos. */
export async function entradasAbertas(
  db: TenantPrismaClient,
  where: Record<string, unknown>,
  opts: { prazoPadraoDias?: number } = {},
): Promise<EntradaAberta[]> {
  const entradas = await db.financialEntry.findMany({
    where: {
      related_module: "emporio",
      entry_type: "income",
      // C16: a conta a receber manual com cliente mede dívida, então entra aqui junto com venda e acordo.
      category: { in: [CATEGORIA_VENDAS, CATEGORIA_ACORDO, CATEGORIA_RECEBER_AVULSA] },
      status: "pending",
      ...where,
    },
  });
  if (entradas.length === 0) return [];
  // O número da parcela sai da ordem entre as irmãs (extras por último).
  const acordoIds = [...new Set(entradas.flatMap((e) => (e.agreement_id ? [e.agreement_id] : [])))];
  const acordos = acordoIds.length
    ? await db.emporioCreditAgreement.findMany({ where: { id: { in: acordoIds } }, select: { id: true, created_at: true, installments: true } })
    : [];
  const acordoPorId = new Map(acordos.map((a) => [a.id, a]));
  const irmas = acordoIds.length
    ? await db.financialEntry.findMany({
        where: { agreement_id: { in: acordoIds }, category: CATEGORIA_ACORDO },
        select: { id: true, agreement_id: true, due_date: true, created_at: true, notes: true },
      })
    : [];
  const numeroDaParcela = new Map<string, number>();
  for (const id of acordoIds) {
    irmas
      .filter((p) => p.agreement_id === id)
      .sort(
        (a, b) =>
          Number(ehParcelaExtra(a.notes)) - Number(ehParcelaExtra(b.notes)) ||
          (a.due_date?.getTime() ?? 0) - (b.due_date?.getTime() ?? 0) ||
          a.created_at.getTime() - b.created_at.getTime(),
      )
      .forEach((p, i) => numeroDaParcela.set(p.id, i + 1));
  }
  const vendas = await db.emporioSale.findMany({
    where: { id: { in: entradas.map((e) => e.related_id as string) } },
    select: { id: true, sold_at: true, number: true },
  });
  const vendidoEm = new Map(vendas.map((v) => [v.id, v.sold_at]));
  const numeroDaVenda = new Map(vendas.map((v) => [v.id, v.number]));
  const pagamentosFiado = await db.emporioSalePayment.findMany({
    where: { sale_id: { in: vendas.map((v) => v.id) }, kind: "fiado" },
    select: { sale_id: true, due_date: true },
  });
  const fiadoDaVenda = new Map(pagamentosFiado.map((p) => [p.sale_id, p.due_date]));
  const prazoPadrao =
    opts.prazoPadraoDias ?? (await db.emporioSettings.findFirst({ select: { fiado_due_days: true } }))?.fiado_due_days ?? 30;
  const pagos = await db.financialPayment.findMany({
    where: { entry_id: { in: entradas.map((e) => e.id) } },
    select: { entry_id: true, amount: true },
  });
  const soma = new Map<string, number>();
  for (const p of pagos) soma.set(p.entry_id, (soma.get(p.entry_id) ?? 0) + centavos(decToNum(p.amount) ?? 0));
  return entradas
    .map((e) => {
      const pago = soma.get(e.id) ?? 0;
      const acordo = e.agreement_id ? acordoPorId.get(e.agreement_id) : undefined;
      const vendidoQuando = acordo ? e.created_at : (vendidoEm.get(e.related_id as string) ?? e.created_at);
      return {
        id: e.id,
        related_id: e.related_id,
        establishment_id: e.establishment_id,
        emporio_customer_id: e.emporio_customer_id,
        amount: e.amount,
        due_date: e.due_date,
        expected_on: e.expected_on,
        created_at: e.created_at,
        sold_at: vendidoQuando,
        // Parcela de acordo e conta avulsa têm vencimento próprio.
        effective_due_date: acordo || e.category === CATEGORIA_RECEBER_AVULSA
          ? (e.due_date ?? e.created_at)
          : vencimentoEfetivo(
              { due_date: e.due_date, sold_at: hojeEmBrasilia(vendidoQuando), fiado_due_date: fiadoDaVenda.get(e.related_id as string) ?? null },
              prazoPadrao,
            ),
        paid_cent: pago,
        open_cent: centavos(decToNum(e.amount) ?? 0) - pago,
        agreement_id: acordo ? acordo.id : null,
        category: e.category,
        installment_label: acordo
          ? ehParcelaExtra(e.notes)
            ? `Parcela extra do acordo de ${diaBr(acordo.created_at)}`
            : `Parcela ${numeroDaParcela.get(e.id) ?? "?"}/${acordo.installments} do acordo de ${diaBr(acordo.created_at)}`
          : null,
        sale_number: vendaDoLancamento(e) ? (numeroDaVenda.get(e.related_id as string) ?? null) : null,
        manual_description: e.category === CATEGORIA_RECEBER_AVULSA ? e.emporio_manual_description : null,
        emporio_other_name: e.emporio_other_name,
      };
    })
    .filter((e) => e.open_cent > 0)
    // A ordem da LISTA é por venda (a mais antiga primeiro), com o vencimento desempatando parcelas do mesmo acordo.
    // A FILA do recebimento é outra: `receberFiadoAction` reordena por vencimento efetivo (Q238).
    .sort(
      (a, b) =>
        a.sold_at.getTime() - b.sold_at.getTime() ||
        a.effective_due_date.getTime() - b.effective_due_date.getTime() ||
        a.created_at.getTime() - b.created_at.getTime(),
    );
}

function filtroDeLojas(visiveis: Set<string> | null): Record<string, unknown> {
  return visiveis ? { establishment_id: { in: [...visiveis] } } : {};
}

export async function listarFiadoAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; customer_id?: string; lojas?: Set<string> | null } = {},
): Promise<ActionResult<FiadoClienteView[]>> {
  const semFiscal = await recusarFiscal(db, ator, "o fiado");
  if (semFiscal) return semFiscal;
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  if (opts.establishment_id && opts.lojas && !opts.lojas.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const abertas = await entradasAbertas(db, {
    ...(opts.establishment_id
      ? { establishment_id: opts.establishment_id }
      : filtroDeLojas(opts.lojas ? (visiveis ? new Set([...opts.lojas].filter((l) => visiveis.has(l))) : opts.lojas) : visiveis)),
    ...(opts.customer_id ? { emporio_customer_id: opts.customer_id } : { emporio_customer_id: { not: null } }),
  });
  const clientesDb = await db.emporioCustomer.findMany({
    where: { id: { in: [...new Set(abertas.map((e) => e.emporio_customer_id as string))] } },
    select: { id: true, name: true, phone: true, document: true },
  });
  const porCliente = new Map(clientesDb.map((c) => [c.id, c]));
  const hoje = hojeEmBrasilia();

  const clientes = new Map<string, FiadoClienteView>();
  for (const e of abertas) {
    const id = e.emporio_customer_id as string;
    const c = porCliente.get(id);
    if (!c) continue;
    const venceEm = e.effective_due_date.toISOString();
    const vencido = diaUtc(e.effective_due_date) < hoje.getTime();
    const aberto = e.open_cent / 100;
    let cli = clientes.get(id);
    if (!cli) {
      cli = {
        customer_id: id,
        customer_name: c.name,
        phone: c.phone,
        document: c.document,
        oldest_sale_at: null,
        owed: 0,
        oldest_due_date: null,
        overdue_amount: 0,
        due_today_amount: 0,
        upcoming_amount: 0,
        entries: [],
      };
      clientes.set(id, cli);
    }
    cli.owed = arred2(cli.owed + aberto);
    const diaDoVencimento = diaUtc(e.effective_due_date);
    if (vencido) cli.overdue_amount = arred2(cli.overdue_amount + aberto);
    else if (diaDoVencimento === hoje.getTime()) cli.due_today_amount = arred2(cli.due_today_amount + aberto);
    else cli.upcoming_amount = arred2(cli.upcoming_amount + aberto);
    if (cli.oldest_due_date === null || venceEm < cli.oldest_due_date) cli.oldest_due_date = venceEm;
    if (vendaDoLancamento(e)) {
      const vendidoEm = e.sold_at.toISOString();
      if (cli.oldest_sale_at === null || vendidoEm < cli.oldest_sale_at) cli.oldest_sale_at = vendidoEm;
    }
    cli.entries.push({
      entry_id: e.id,
      sale_id: vendaDoLancamento(e),
      establishment_id: e.establishment_id,
      amount: decToNum(e.amount) ?? 0,
      paid: e.paid_cent / 100,
      open: aberto,
      due_date: venceEm,
      overdue: vencido,
      expected_on: e.expected_on ? e.expected_on.toISOString().slice(0, 10) : null,
      category: e.category,
      sale_number: e.sale_number,
      issued_on: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(e.sold_at),
      label: e.installment_label ?? e.manual_description,
    });
  }
  return ok(
    [...clientes.values()].sort((a, b) => {
      if (a.oldest_due_date && b.oldest_due_date) return a.oldest_due_date.localeCompare(b.oldest_due_date);
      if (a.oldest_due_date) return -1;
      if (b.oldest_due_date) return 1;
      return a.customer_name.localeCompare(b.customer_name, "pt-BR");
    }),
  );
}

/** Data da baixa já autorizada (Q370, Q371). */
type DataDaBaixa = { dia: Date; ehHoje: boolean; instante: (agora: Date) => Date; sufixo: string };

/** Hoje (ou ausente) qualquer um pode; outro dia só "dinheiro" (Financeiro, Gerente geral e Dono). */
export async function lerDataDaBaixaDoAtor(
  db: TenantPrismaClient,
  ator: Ator,
  valor: unknown,
  campo: string,
  /** Só o boleto passa: o Gestor desta loja também escolhe dia passado. */
  lojaDoGestor?: string,
): Promise<ActionResult<DataDaBaixa>> {
  const hoje = hojeEmBrasilia();
  const lida = lerDataDaBaixa(valor, hoje);
  if (!lida.ok) return fail("VALIDATION_ERROR", lida.mensagem, 422, campo);
  const ehHoje = lida.dia.getTime() === hoje.getTime();
  const papel = await papelDoEmporio(db, ator);
  if (!ehHoje && !pode(papel, "dinheiro")) {
    const futura = lida.dia.getTime() > hoje.getTime();
    if (lojaDoGestor && futura && pode(papel, "gestor_da_loja", lojaDoGestor)) {
      return fail("FORBIDDEN", "Só o Financeiro, o Gerente geral e o Dono agendam uma data futura.", 403, campo);
    }
    if (!(lojaDoGestor && !futura && pode(papel, "gestor_da_loja", lojaDoGestor))) {
      return fail("FORBIDDEN", "Só o Financeiro, o Gerente geral e o Dono mudam a data.", 403, campo);
    }
  }
  return ok({
    dia: lida.dia,
    ehHoje,
    instante: (agora) => instanteDaBaixa(lida.dia, hoje, agora),
    sufixo: ehHoje ? "" : ` (data da baixa: ${dataBr(lida.dia.toISOString())})`,
  });
}

/**
 * Linha de recebimento (RF-FIN-013). `amount` é o DINHEIRO. Desconto e encargos exigem `entry_id` (o ajuste é de UMA
 * conta). `cheque` leva `check` (pode vir incompleto, Q413) e exige o cliente que o entregou.
 */
export type ChequeDaLinha = {
  number?: string | null;
  bank?: string | null;
  agency?: string | null;
  account?: string | null;
  holder_name?: string | null;
  holder_document?: string | null;
  good_for?: Date | null;
  notes?: string | null;
};

export type LinhaDeRecebimento = {
  /** No lote, o cliente da linha; no recebimento de um cliente só, vale o `customer_id` do pedido. */
  customer_id?: string | null;
  entry_id?: string | null;
  method: string;
  amount: number;
  bank_account_id?: string | null;
  cash_register_id?: string | null;
  discount?: number | null;
  discount_reason?: string | null;
  interest?: number | null;
  fine?: number | null;
  other_charges?: number | null;
  /** C98: o motivo de cobrar menos juros ou multa que o calculado (só vale com `interest` ou `fine` abaixo do automático). */
  charges_waiver_reason?: string | null;
  /** Só na linha `cheque`: os dados do cheque (e do emitente), que podem vir incompletos. */
  check?: ChequeDaLinha | null;
  /** C152: linhas `cheque` com a mesma chave dividem UM cheque (do mesmo cliente), de valor igual à soma delas. */
  check_key?: string | null;
};

export type ReceberPorLinhasInput = {
  operation_key: string;
  establishment_id: string;
  customer_id?: string | null;
  linhas: LinhaDeRecebimento[];
  /** Se vier, tem de bater com a soma das linhas (`TOTAL_MISMATCH`, campo `linhas`). */
  total?: number | null;
  cash_register_id?: string | null;
  received_on?: string | Date | null;
};

export type ReceberFiadoInput = {
  operation_key: string;
  /** Obrigatório no formato antigo; com `linhas`, cada linha traz o seu e o título de um devedor "outro" dispensa. */
  customer_id?: string | null;
  establishment_id: string;
  /** Com `linhas`, é o total (opcional: se vier, tem de bater com a soma delas). */
  amount?: number;
  /** Vários meios e contas; sem ele vale o formato antigo (`kind` mais `amount`). */
  linhas?: LinhaDeRecebimento[];
  kind?: string;
  entry_id?: string | null;
  bank_account_id?: string | null;
  /** O caixa do turno: dinheiro exige turno, PIX leva o turno quando houver. */
  cash_register_id?: string | null;
  /** Q370: o dia em que o dinheiro caiu (AAAA-MM-DD ou Date); só o Financeiro, o Gerente geral e o Dono mudam. Dinheiro é sempre de hoje. */
  received_on?: string | Date | null;
  /** Encargos e desconto por título. `amount` é o DINHEIRO: o principal abatido é `amount + discount - encargos`. */
  valores?: {
    entry_id: string;
    discount?: number | null;
    discount_reason?: string | null;
    interest?: number | null;
    fine?: number | null;
    other_charges?: number | null;
    charges_waiver_reason?: string | null;
  }[];
};

/** Um plano de baixa: o principal, o dinheiro, o ajuste final e o que o conferente de encargos devolveu (C98). */
type BaixaPlanejada<E> = {
  e: E;
  principalCent: number;
  dinheiroCent: number;
  ajuste: AjusteDaBaixa | null;
  campos: ConferenciaDeEncargos["camposCalculados"];
  dispensa: ConferenciaDeEncargos["dispensa"];
};

/**
 * C118, econômico: a baixa com juros, multa, acréscimo ou desconto cai no Resultado do mês de `paid_at`, na empresa
 * da loja do título (o Resultado lê a loja do lançamento). Baixa sem nenhum desses valores não muda o quadro.
 */
async function efeitosEconomicosDasBaixas(
  tx: TenantTransactionClient,
  plano: BaixaPlanejada<{ establishment_id: string | null }>[],
  instante: Date,
  lojaPadrao: string,
): Promise<EfeitoNoPeriodo[]> {
  const empresas = new Set<string>();
  for (const p of plano) {
    const a = p.ajuste;
    if (!a || a.jurosCent + a.multaCent + a.outrosCent + a.descontoCent <= 0) continue;
    empresas.add(await empresaDaLoja(tx, p.e.establishment_id ?? lojaPadrao));
  }
  return [...empresas].map((companyId) => ({ companyId, data: instante, tipo: "economico" as const, field: "received_on" }));
}

/** C98 e C102: a dispensa (aplicado menor que o calculado) entra no Histórico DENTRO da transação da baixa. */
async function registrarDispensaDeEncargos(
  tx: TenantTransactionClient,
  ator: Ator,
  p: { entryId: string; lojaId: string | null; dispensa: ConferenciaDeEncargos["dispensa"]; campos: ConferenciaDeEncargos["camposCalculados"] },
) {
  if (!p.dispensa) return;
  const { calculado, aplicado } = p.dispensa;
  await registrarNoHistorico(tx, ator, {
    action: "encargos.dispensa",
    establishment_id: p.lojaId,
    target_type: "titulo",
    target_id: p.entryId,
    summary: `Cobrou menos juros ou multa que o calculado: calculado multa ${dinheiro(calculado.multaCent / 100)} e juros ${dinheiro(calculado.jurosCent / 100)}, cobrado multa ${dinheiro(aplicado.multaCent / 100)} e juros ${dinheiro(aplicado.jurosCent / 100)}. Motivo: ${String(p.campos.charges_waiver_reason ?? "")}`,
  });
}

/** Uma parte do recebimento: `amount` é o PRINCIPAL que abateu o título; `cash_amount` é o dinheiro que ela moveu (C11). */
export type ParteDoRecebimento = {
  entry_id: string;
  sale_id: string | null;
  amount: number;
  interest: number;
  fine: number;
  other_charges: number;
  discount: number;
  cash_amount: number;
  financial_payment_id: string;
  method: string | null;
  customer_id: string | null;
};

export type RecebimentoView = {
  operation_key: string;
  customer_id: string;
  establishment_id: string;
  kind: string;
  /** O dinheiro recebido (principal + encargos - desconto). */
  amount: number;
  /** C11: o mesmo recebimento aberto em principal abatido, encargos, desconto e dinheiro. */
  principal_amount: number;
  charges_amount: number;
  discount_amount: number;
  cash_amount: number;
  received_at: string;
  parts: ParteDoRecebimento[];
  /** Liquidação (para estornar tudo de uma vez); nula em recebimento antigo. */
  settlement_id: string | null;
  check_ids: string[];
  replayed: boolean;
};

async function recebimentoGravado(db: TenantPrismaClient, ator: Ator, chave: string): Promise<ActionResult<RecebimentoView> | null> {
  // Baixa de dinheiro zero (desconto que quita) não tem `CashMovement`: a fonte é a liquidação. Recebimento antigo,
  // sem liquidação, se acha pelo movimento.
  const liq = await db.emporioSettlement.findFirst({ where: { operation_key: { in: chavesDaLiquidacao("receber", chave) }, kind: "receber" }, select: { id: true, occurred_at: true } });
  const movs = await db.cashMovement.findMany({
    where: { operation_key: chave, origin: "recebimento_fiado" },
    orderBy: { created_at: "asc" },
  });
  const ids = movs.flatMap((m) => (m.financial_payment_id ? [m.financial_payment_id] : []));
  if (!liq && ids.length === 0) return null;
  const baixas = await db.financialPayment.findMany({
    where: liq ? { settlement_id: liq.id } : { id: { in: ids } },
    include: { entry: { select: { id: true, emporio_customer_id: true, establishment_id: true, related_id: true, agreement_id: true, category: true, emporio_direct: true } }, cash_movements: true },
    orderBy: { created_at: "asc" },
  });
  // A liquidação do lançamento direto pode casar com a mesma chave (`receber:`) e não é um recebimento.
  if (baixas.some((b) => b.entry.emporio_direct)) {
    return fail("CONFLICT", "Essa chave de operação já foi usada em outro lançamento.", 409, "operation_key");
  }
  const visiveis = await lojasDoAtor(db, ator);
  const primeira = baixas[0];
  if (!primeira) return NAO_ACHADO("Recebimento");
  const movimento = baixas.flatMap((b) => b.cash_movements)[0] ?? movs[0];
  const lojaId = movimento?.establishment_id ?? primeira.entry.establishment_id ?? null;
  if (visiveis && lojaId && !visiveis.has(lojaId)) return NAO_ACHADO("Recebimento");
  const partes = baixas.map((fp) => parteDaBaixa(fp, fp.entry));
  return ok({
    operation_key: chave,
    customer_id: clienteDoRecebimento(partes),
    establishment_id: lojaId ?? "",
    kind: meioDoRecebimento(partes),
    ...totaisDasPartes(partes),
    received_at: (movimento?.occurred_at ?? liq?.occurred_at ?? primeira.paid_at).toISOString(),
    parts: partes,
    settlement_id: primeira.settlement_id,
    check_ids: [...new Set(baixas.flatMap((b) => (b.emporio_check_id ? [b.emporio_check_id] : [])))],
    replayed: true,
  });
}

function parteDaBaixa(
  fp: { id: string; entry_id: string; method?: string | null; amount: unknown; interest_amount: unknown; fine_amount: unknown; other_charges_amount: unknown; discount_amount: unknown },
  entry: { related_id: string | null; agreement_id: string | null; category: string | null; emporio_customer_id?: string | null },
): ParteDoRecebimento {
  return {
    entry_id: fp.entry_id,
    sale_id: vendaDoLancamento(entry),
    amount: decToNum(fp.amount) ?? 0,
    ...encargosDaBaixa(fp),
    cash_amount: dinheiroDaBaixa(fp),
    financial_payment_id: fp.id,
    method: fp.method ?? null,
    customer_id: entry.emporio_customer_id ?? null,
  };
}

/** O meio do recebimento: o de todas as partes, ou "misto" quando há mais de um. */
function meioDoRecebimento(partes: ParteDoRecebimento[]): string {
  const meios = [...new Set(partes.map((p) => p.method ?? "dinheiro"))];
  return meios.length === 1 ? meios[0] : "misto";
}

/** O cliente do recebimento: o de todas as partes; vazio quando o lote mistura clientes. */
function clienteDoRecebimento(partes: ParteDoRecebimento[]): string {
  const clientes = [...new Set(partes.map((p) => p.customer_id ?? ""))];
  return clientes.length === 1 ? clientes[0] : "";
}

function totaisDasPartes(partes: ParteDoRecebimento[]) {
  const soma = (f: (p: ParteDoRecebimento) => number) => partes.reduce((s, p) => s + centavos(f(p)), 0) / 100;
  const cash = soma((p) => p.cash_amount);
  return {
    amount: cash,
    principal_amount: soma((p) => p.amount),
    charges_amount: soma((p) => p.interest + p.fine + p.other_charges),
    discount_amount: soma((p) => p.discount),
    cash_amount: cash,
  };
}

export async function receberFiadoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: ReceberFiadoInput,
): Promise<ActionResult<RecebimentoView>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "dinheiro"], "receber fiado");
  if (neg) return neg;
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  if (input?.linhas !== undefined && input.linhas !== null) {
    return receberPorLinhas(db, ator, {
      operation_key: chave,
      establishment_id: input.establishment_id,
      customer_id: input.customer_id,
      linhas: input.linhas,
      total: input.amount ?? null,
      cash_register_id: input.cash_register_id,
      received_on: input.received_on,
    });
  }

  // A chave não é única no banco (um recebimento toca vários lançamentos): a repetição se resolve por busca.
  const gravado = await recebimentoGravado(db, ator, chave);
  if (gravado) {
    // Mesma chave com outra data não é repetição: o cliente achou que gravou um recebimento que não é este.
    const temData = input?.received_on !== undefined && input.received_on !== null && input.received_on !== "";
    if (gravado.ok && temData) {
      // O papel vem antes do 409: quem não muda a data de um recebimento recebe 403 na repetição, como na primeira vez.
      const lida = await lerDataDaBaixaDoAtor(db, ator, input.received_on, "received_on");
      if (!lida.ok) return lida;
      const diaGravado = hojeEmBrasilia(new Date(gravado.data.received_at));
      if (lida.data.dia.getTime() !== diaGravado.getTime()) {
        return fail("CONFLICT", `Este recebimento já foi gravado com a data ${dataBr(diaGravado.toISOString())}.`, 409, "received_on");
      }
    }
    return gravado;
  }

  const loja = await acharLojaParaEscrita(db, ator, input?.establishment_id);
  if (!loja.ok) return loja;

  if (typeof input.customer_id !== "string" || !input.customer_id) {
    return fail("VALIDATION_ERROR", "Escolha o cliente.", 422, "customer_id");
  }
  const cliente = await db.emporioCustomer.findFirst({ where: { id: input.customer_id }, select: { id: true, name: true, archived_at: true } });
  if (!cliente || cliente.archived_at) return fail("VALIDATION_ERROR", "Escolha um cliente ativo.", 422, "customer_id");

  if (input.kind !== "dinheiro" && input.kind !== "pix") {
    return fail("VALIDATION_ERROR", "Escolha como o cliente pagou: dinheiro ou PIX.", 422, "kind");
  }
  const ajustes = new Map<string, AjusteDaBaixa>();
  // C98: juros e multa que o pedido trouxe (ausente não é zero) e o motivo de cobrar menos, por título.
  const encargosPedidos = new Map<string, { juros: boolean; multa: boolean }>();
  const motivosDeDispensa = new Map<string, string | null>();
  if (input.valores !== undefined && input.valores !== null) {
    if (!Array.isArray(input.valores)) return fail("VALIDATION_ERROR", "Informe os encargos e descontos de cada conta.", 422, "valores");
    for (const v of input.valores) {
      if (typeof v?.entry_id !== "string" || !v.entry_id) {
        return fail("VALIDATION_ERROR", "Cada ajuste precisa ser de uma conta.", 422, "valores");
      }
      if (ajustes.has(v.entry_id)) return fail("VALIDATION_ERROR", "A mesma conta aparece mais de uma vez.", 422, "valores");
      const a = lerAjusteDaBaixa(v as Record<string, unknown>);
      if (!a.ok) return a;
      if (a.data) ajustes.set(v.entry_id, a.data);
      encargosPedidos.set(v.entry_id, encargosInformados(v as Record<string, unknown>));
      motivosDeDispensa.set(v.entry_id, typeof v.charges_waiver_reason === "string" ? v.charges_waiver_reason : null);
    }
  }
  // Q412: desconto só da gestão (Gestor desta loja, Financeiro, Gerente geral, Dono).
  const papelDoAtor = await papelDoEmporio(db, ator);
  const gestao = pode(papelDoAtor, "gestor_da_loja", loja.data.id) || pode(papelDoAtor, "dinheiro");
  const semPapel = recusaDeDescontoSemPapel([...ajustes.values()], gestao);
  if (semPapel) return semPapel;
  // Com desconto o dinheiro pode ser zero (a conta quita só com o desconto); sem ele, tem de ser maior que zero.
  const temDesconto = [...ajustes.values()].some((a) => a.descontoCent > 0);
  if (!numero(input.amount) || centavos(input.amount) < 0 || (centavos(input.amount) === 0 && !temDesconto)) {
    return fail("VALIDATION_ERROR", "O valor recebido deve ser maior que zero.", 422, "amount");
  }
  const valorCent = centavos(input.amount);
  const data = await lerDataDaBaixaDoAtor(db, ator, input.received_on, "received_on");
  if (!data.ok) return data;
  if (input.kind === "dinheiro" && !data.data.ehHoje) {
    return fail("VALIDATION_ERROR", "Dinheiro na gaveta é sempre de hoje.", 422, "received_on");
  }
  // O Financeiro não trabalha na loja: o que ele recebe entra na conta e não toca turno nenhum.
  const naLoja = pode(await papelDoEmporio(db, ator), "vendedor_da_loja", loja.data.id);
  if (input.kind === "dinheiro" && !naLoja) {
    return fail("VALIDATION_ERROR", "O Financeiro recebe pela conta bancária; o dinheiro é no caixa da loja.", 422, "kind");
  }

  let contaId: string | null = null;
  if (input.kind === "pix") {
    const lojaExtra = await db.establishment.findFirst({ where: { id: loja.data.id }, select: { pix_bank_account_id: true } });
    const escolhida = input.bank_account_id || lojaExtra?.pix_bank_account_id || null;
    const conta = escolhida ? await db.bankAccount.findFirst({ where: { id: escolhida }, select: { id: true, archived_at: true } }) : null;
    if (!conta || conta.archived_at) {
      return fail(
        "VALIDATION_ERROR",
        input.bank_account_id
          ? "Essa conta de PIX não está mais ativa. Escolha outra conta."
          : "Para receber PIX, cadastre uma conta bancária e defina a conta PIX da loja.",
        422,
        input.bank_account_id ? "bank_account_id" : "kind",
      );
    }
    if (!(await contaPixDisponivelParaLoja(db, conta.id, loja.data.id))) {
      return fail("VALIDATION_ERROR", "Essa conta de PIX não vale para esta loja. Escolha outra conta.", 422, "bank_account_id");
    }
    contaId = conta.id;
  }

  const visiveis = await lojasDoAtor(db, ator);
  const entradaId = input.entry_id ? String(input.entry_id) : null;

  try {
    const partes = await runSerializableTenantTransaction(db, async (tx) => {
      if (contaId) {
        const outraEmpresa = await exigirMesmaEmpresa(tx, loja.data.id, contaId);
        if (outraEmpresa) throw new RecusaCaixa(outraEmpresa);
      }
      const abertas = await entradasAbertas(
        tx as unknown as TenantPrismaClient,
        {
          emporio_customer_id: cliente.id,
          ...filtroDeLojas(visiveis),
          ...(entradaId ? { id: entradaId } : {}),
        },
      );
      if (entradaId && abertas.length === 0) {
        throw new RecusaCaixa(fail("NOT_FOUND", "Essa conta a receber não foi encontrada ou já está quitada.", 404, "entry_id"));
      }
      // O dinheiro vai para o que vence primeiro (venda ou parcela); a venda mais antiga desempata.
      abertas.sort(
        (a, b) =>
          a.effective_due_date.getTime() - b.effective_due_date.getTime() ||
          a.sold_at.getTime() - b.sold_at.getTime() ||
          a.created_at.getTime() - b.created_at.getTime(),
      );
      for (const idDoAjuste of ajustes.keys()) {
        if (!abertas.some((e) => e.id === idDoAjuste)) {
          throw new RecusaCaixa(fail("NOT_FOUND", "Essa conta a receber não foi encontrada ou já está quitada.", 404, "entry_id"));
        }
      }
      const devido = abertas.reduce((s, e) => s + e.open_cent, 0);
      // O plano sai inteiro ANTES de gravar. C12: desconto não passa do aberto, e o dinheiro de um título com ajuste é
      // `principal + encargos - desconto`.
      let sobra = valorCent;
      const plano: BaixaPlanejada<(typeof abertas)[number]>[] = [];
      for (const e of abertas) {
        const ajuste = ajustes.get(e.id) ?? null;
        if (sobra <= 0 && !ajuste) continue;
        // C98, C99: com regra de encargo ativa, os encargos saem do dinheiro antes do principal.
        const c = await conferirEncargosDaBaixa(tx, {
          entryId: e.id,
          dataBaixa: data.data.dia.toISOString().slice(0, 10),
          abertoCent: e.open_cent,
          disponivelCent: sobra,
          ajuste,
          informados: encargosPedidos.get(e.id) ?? { juros: false, multa: false },
          motivoDispensa: motivosDeDispensa.get(e.id) ?? null,
          gestao,
        });
        if (!c.ok) throw new RecusaCaixa(c);
        if (c.data.principalCent <= 0) {
          throw new RecusaCaixa(fail("VALIDATION_ERROR", "O valor recebido não cobre os encargos dessa conta.", 422, "amount"));
        }
        sobra -= c.data.dinheiroCent;
        plano.push({ e, principalCent: c.data.principalCent, dinheiroCent: c.data.dinheiroCent, ajuste: c.data.ajuste, campos: c.data.camposCalculados, dispensa: c.data.dispensa });
      }
      if (sobra > 0 || plano.length === 0) {
        throw new RecusaCaixa(
          fail(
            "VALIDATION_ERROR",
            ajustes.size > 0
              ? "O valor recebido passa do que esse cliente deve, com os encargos e descontos."
              : devido > 0
                ? `Esse cliente deve ${brl(devido / 100)}: o valor recebido passa disso.`
                : "Esse cliente não tem fiado em aberto.",
            422,
            "amount",
          ),
        );
      }

      const naGaveta = input.kind === "dinheiro";
      const turno = naLoja
        ? await resolverTurno(tx, ator, loja.data.id, texto(input.cash_register_id) ?? undefined, naGaveta ? "exige" : "se_houver")
        : { ok: true as const, turno: null };
      if (!turno.ok) throw new RecusaCaixa(turno);

      const agora = new Date();
      const instante = data.data.instante(agora);
      // C107: a baixa e o movimento caem na data de `received_on`; mês fechado da empresa da loja recusa.
      const fechado = await guardaDoPeriodo(tx, [
        { companyId: await empresaDaLoja(tx, loja.data.id), data: instante, tipo: "financeiro", field: "received_on" },
        ...(await efeitosEconomicosDasBaixas(tx, plano, instante, loja.data.id)),
      ]);
      if (!fechado.ok) throw new RecusaCaixa(fechado);
      const feitas: RecebimentoView["parts"] = [];
      const liquidacao = await tx.emporioSettlement.create({
        data: scoped({ kind: "receber" as const, occurred_at: instante, operation_key: chaveDaLiquidacaoDeReceber(chave), created_by_user_id: ator.id }),
      });
      for (const { e, principalCent, dinheiroCent, ajuste, campos, dispensa } of plano) {
        const fp = await tx.financialPayment.create({
          data: scoped({
            entry_id: e.id,
            amount: principalCent / 100,
            ...camposDeEncargoParaGravar(ajuste),
            ...campos,
            paid_at: instante,
            method: input.kind as "dinheiro" | "pix",
            settlement_id: liquidacao.id,
            created_by_user_id: ator.id,
          }),
        });
        if (principalCent === e.open_cent) {
          await tx.financialEntry.update({ where: { id: e.id }, data: { status: "paid", paid_at: instante } });
        }
        // O movimento carrega o DINHEIRO, não o principal (C11). Dinheiro zero (desconto que quita) não move caixa.
        if (dinheiroCent > 0) {
          await tx.cashMovement.create({
            data: scoped({
              establishment_id: naGaveta ? loja.data.id : null,
              cash_register_id: naGaveta ? (turno.turno?.cash_register_id ?? null) : null,
              cash_session_id: turno.turno?.id ?? null,
              bank_account_id: contaId,
              direction: "entrada" as const,
              amount: dinheiroCent / 100,
              origin: "recebimento_fiado" as const,
              occurred_at: instante,
              sale_id: vendaDoLancamento(e),
              financial_payment_id: fp.id,
              operation_key: chave,
              created_by_user_id: ator.id,
            }),
          });
        }
        await registrarDispensaDeEncargos(tx, ator, { entryId: e.id, lojaId: loja.data.id, dispensa, campos });
        feitas.push(parteDaBaixa(fp, e));
      }
      await registrarNoHistorico(tx, ator, {
        action: "fiado.receber",
        establishment_id: loja.data.id,
        target_type: "fiado",
        target_id: cliente.id,
        summary: `Recebeu ${dinheiro(valorCent / 100)} de fiado de ${cliente.name} (${input.kind === "pix" ? "PIX" : "dinheiro"})${
          temDesconto || ajustes.size > 0
            ? `, abatendo ${dinheiro(totaisDasPartes(feitas).principal_amount)} das contas (encargos ${dinheiro(totaisDasPartes(feitas).charges_amount)}, desconto ${dinheiro(totaisDasPartes(feitas).discount_amount)})`
            : ""
        }${data.data.sufixo}`,
      });
      return { feitas, agora: instante, settlementId: liquidacao.id };
    });
    return ok({
      operation_key: chave,
      customer_id: cliente.id,
      establishment_id: loja.data.id,
      kind: input.kind,
      ...totaisDasPartes(partes.feitas),
      received_at: partes.agora.toISOString(),
      parts: partes.feitas,
      settlement_id: partes.settlementId,
      check_ids: [],
      replayed: false,
    });
  } catch (err) {
    // A mesma chave em paralelo: a outra gravou enquanto esta corria (e o turno
    // pode ter fechado no meio). A recusa só vale se a chave segue sem recebimento.
    if (err instanceof RecusaCaixa || ehErroUnico(err)) {
      const igual = await recebimentoGravado(db, ator, chave);
      if (igual) return igual;
      if (err instanceof RecusaCaixa) return err.recusa;
    }
    throw err;
  }
}

/**
 * Grava UMA baixa na transação do chamador. O movimento leva o DINHEIRO, não o principal (C11); `movimento` nulo não
 * move caixa (desconto que quita, cheque). Serve também à entrada do lançamento direto.
 */
export async function gravarBaixaDeRecebimentoNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  p: {
    entryId: string;
    principalCent: number;
    ajuste?: AjusteDaBaixa | null;
    /** C93: os campos do calculado que o conferente de encargos devolveu (vazio sem regra). */
    camposCalculados?: ConferenciaDeEncargos["camposCalculados"];
    instante: Date;
    method: "dinheiro" | "pix" | "transferencia" | "outro" | "cheque";
    settlementId: string;
    /** Baixa paga com cheque: `movimento` tem de ser nulo. */
    emporioCheckId?: string | null;
    quita: boolean;
    origin: "recebimento_fiado" | "lancamento_direto";
    movimento: {
      dinheiroCent: number;
      establishment_id: string | null;
      cash_register_id: string | null;
      cash_session_id: string | null;
      bank_account_id: string | null;
      sale_id: string | null;
      operation_key: string;
    } | null;
  },
) {
  const fp = await tx.financialPayment.create({
    data: scoped({
      entry_id: p.entryId,
      amount: p.principalCent / 100,
      ...camposDeEncargoParaGravar(p.ajuste ?? null),
      ...(p.camposCalculados ?? {}),
      paid_at: p.instante,
      method: p.method,
      settlement_id: p.settlementId,
      emporio_check_id: p.emporioCheckId ?? null,
      created_by_user_id: ator.id,
    }),
  });
  if (p.quita) {
    await tx.financialEntry.update({ where: { id: p.entryId }, data: { status: "paid", paid_at: p.instante } });
  }
  if (p.movimento) {
    const m = p.movimento;
    await tx.cashMovement.create({
      data: scoped({
        establishment_id: m.establishment_id,
        cash_register_id: m.cash_register_id,
        cash_session_id: m.cash_session_id,
        bank_account_id: m.bank_account_id,
        direction: "entrada" as const,
        amount: m.dinheiroCent / 100,
        origin: p.origin,
        occurred_at: p.instante,
        sale_id: m.sale_id,
        financial_payment_id: fp.id,
        operation_key: m.operation_key,
        created_by_user_id: ator.id,
      }),
    });
  }
  return fp;
}

type ChequeLido = {
  number: string | null;
  bank: string | null;
  agency: string | null;
  account: string | null;
  holder_name: string;
  holder_document: string | null;
  good_for: Date | null;
  notes: string | null;
};

/**
 * Tudo pode faltar (cheque "A completar", C23, Q413), mas o que vem é validado. Emitente ausente grava nome vazio:
 * nunca copiar o nome do cliente (C22). A recusa vai no campo `check`.
 */
function lerChequeDaLinha(c: ChequeDaLinha | null | undefined): ActionResult<ChequeLido> {
  const limpo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  const dado = c ?? {};
  const numeroDoCheque = limpo(dado.number);
  const banco = limpo(dado.bank);
  const titular = limpo(dado.holder_name) ?? "";
  const campo = (msg: string) => fail("VALIDATION_ERROR", msg, 422, "check");
  if (numeroDoCheque !== null && numeroDoCheque.length > 30) return campo("O número do cheque aceita até 30 caracteres.");
  if (banco !== null && banco.length > 60) return campo("O banco do cheque aceita até 60 caracteres.");
  if (titular.length > 120) return campo("O nome do titular do cheque aceita até 120 letras.");
  const emitente = lerCamposDoEmitente(dado);
  if (!emitente.ok) return campo(emitente.message);
  if (dado.good_for !== null && dado.good_for !== undefined && !dataValida(dado.good_for)) {
    return campo("Informe uma data válida para o bom para do cheque.");
  }
  return ok({
    number: numeroDoCheque,
    bank: banco,
    agency: emitente.agency,
    account: emitente.account,
    holder_name: titular,
    holder_document: emitente.holder_document,
    good_for: dataValida(dado.good_for) ? dado.good_for : null,
    notes: emitente.notes,
  });
}

/**
 * Recebe por LINHAS (RF-FIN-013, RF-FIN-009, C14), cada uma com meio (dinheiro, PIX, transferência ou cheque), conta e
 * cliente próprios. Uma transação e uma liquidação só: uma linha que falha não grava nada. Serve a
 * `receberFiadoAction` e a `liquidarEmLoteAction`.
 */
export async function receberPorLinhas(
  db: TenantPrismaClient,
  ator: Ator,
  input: ReceberPorLinhasInput,
): Promise<ActionResult<RecebimentoView>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "dinheiro"], "receber fiado");
  if (neg) return neg;
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  if (!Array.isArray(input.linhas) || input.linhas.length === 0) {
    return fail("VALIDATION_ERROR", "Informe ao menos uma linha de recebimento.", 422, "linhas");
  }

  type Lida = {
    clienteId: string | null;
    entryId: string | null;
    metodo: "dinheiro" | "pix" | "transferencia" | "cheque";
    cent: number;
    contaPedida: string | null;
    /** C152: linhas `cheque` com a mesma chave dividem um cheque só. */
    checkKey: string | null;
    caixa: string | null;
    ajuste: AjusteDaBaixa | null;
    /** C98: ausente não é zero. */
    informados: { juros: boolean; multa: boolean };
    motivoDispensa: string | null;
    cheque: ChequeLido | null;
  };
  const lidas: Lida[] = [];
  for (const l of input.linhas) {
    const clienteId = texto(l?.customer_id) ?? texto(input.customer_id);
    // C15: a linha de um título sem cliente (devedor "outro") dispensa o cliente, mas precisa dizer qual título é.
    if (!clienteId && !texto(l?.entry_id)) return fail("VALIDATION_ERROR", "Escolha o cliente de cada linha.", 422, "linhas");
    if (l.method !== "dinheiro" && l.method !== "pix" && l.method !== "transferencia" && l.method !== "cheque") {
      return fail("VALIDATION_ERROR", "Escolha o meio de cada linha: dinheiro, PIX, transferência ou cheque.", 422, "linhas");
    }
    // C151: a transferência não tem conta padrão como o PIX: a conta onde o dinheiro entrou é sempre dita.
    if (l.method === "transferencia" && !texto(l.bank_account_id)) {
      return fail("VALIDATION_ERROR", "Escolha a conta onde o dinheiro entrou.", 422, "linhas");
    }
    let cheque: ChequeLido | null = null;
    if (l.method === "cheque") {
      // O devedor "outro" não tem cadastro, e o cheque precisa de um cliente.
      if (!clienteId) return fail("VALIDATION_ERROR", "O cheque precisa do cliente que o entregou: escolha o cliente da linha.", 422, "linhas");
      const lido = lerChequeDaLinha(l.check);
      if (!lido.ok) return lido;
      cheque = lido.data;
    }
    const ajuste = lerAjusteDaBaixa(l as unknown as Record<string, unknown>);
    if (!ajuste.ok) return ajuste;
    const entryId = texto(l.entry_id);
    if (ajuste.data && !entryId) {
      return fail("VALIDATION_ERROR", "Desconto e encargos são de uma conta: informe a conta (entry_id) da linha.", 422, "linhas");
    }
    const comDesconto = !!ajuste.data && ajuste.data.descontoCent > 0;
    if (!numero(l.amount) || centavos(l.amount) < 0 || (centavos(l.amount) === 0 && !comDesconto)) {
      return fail("VALIDATION_ERROR", "O valor de cada linha deve ser maior que zero.", 422, "linhas");
    }
    if (cheque && centavos(l.amount) === 0) {
      return fail("VALIDATION_ERROR", "O cheque precisa de um valor maior que zero.", 422, "linhas");
    }
    lidas.push({
      clienteId,
      entryId,
      metodo: l.method,
      cent: centavos(l.amount),
      contaPedida: texto(l.bank_account_id),
      checkKey: l.method === "cheque" ? texto(l.check_key) : null,
      caixa: texto(l.cash_register_id) ?? texto(input.cash_register_id),
      ajuste: ajuste.data,
      // Sem `entry_id` a linha distribui o dinheiro e só os encargos automáticos entram.
      informados: entryId ? encargosInformados(l as unknown as Record<string, unknown>) : { juros: false, multa: false },
      motivoDispensa: typeof l.charges_waiver_reason === "string" ? l.charges_waiver_reason : null,
      cheque,
    });
  }
  // C152: as linhas de um mesmo cheque são de um cliente só e trazem os mesmos dados dele.
  const doCheque = new Map<string, { clienteId: string | null; dados: string; cent: number }>();
  for (const l of lidas) {
    if (!l.checkKey || !l.cheque) continue;
    const dados = JSON.stringify(l.cheque);
    const g = doCheque.get(l.checkKey);
    if (!g) {
      doCheque.set(l.checkKey, { clienteId: l.clienteId, dados, cent: l.cent });
      continue;
    }
    if (g.clienteId !== l.clienteId) {
      return fail("VALIDATION_ERROR", "Um cheque é de um cliente só: marque títulos do mesmo cliente para receber em cheque.", 422, "linhas");
    }
    if (g.dados !== dados) {
      return fail("VALIDATION_ERROR", "As linhas do mesmo cheque têm de trazer os mesmos dados do cheque.", 422, "linhas");
    }
    g.cent += l.cent;
  }
  // C55: título entre empresas só anda pela devolução.
  const entreEmpresas = await recusaDeTituloEntreEmpresas(db, lidas.flatMap((l) => (l.entryId ? [l.entryId] : [])), "linhas");
  if (entreEmpresas) return entreEmpresas;
  const somaCent = lidas.reduce((s, l) => s + l.cent, 0);
  if (input.total !== undefined && input.total !== null && (!numero(input.total) || centavos(input.total) !== somaCent)) {
    return fail(
      "TOTAL_MISMATCH",
      `As linhas somam ${brl(somaCent / 100)}, e o total informado é ${numero(input.total) ? brl(input.total) : "inválido"}. Confira os valores.`,
      422,
      "linhas",
    );
  }

  const gravado = await recebimentoGravado(db, ator, chave);
  if (gravado) {
    if (gravado.ok) {
      // Chave repetida só devolve o gravado com o mesmo conteúdo (senão 409): o mesmo dinheiro por cliente, meio e
      // conta, e baixa em cada título pedido. A ordem das linhas não conta.
      const movs = await db.cashMovement.findMany({
        where: { financial_payment_id: { in: gravado.data.parts.map((p) => p.financial_payment_id) } },
        select: { financial_payment_id: true, bank_account_id: true },
      });
      const contaDaBaixa = new Map(movs.map((m) => [m.financial_payment_id, m.bank_account_id ?? ""]));
      const gravadasPorLinha = new Map<string, number>();
      for (const p of gravado.data.parts) {
        if (centavos(p.cash_amount) === 0) continue;
        const k = `${p.customer_id ?? ""}|${p.method ?? ""}|${contaDaBaixa.get(p.financial_payment_id) ?? ""}`;
        gravadasPorLinha.set(k, (gravadasPorLinha.get(k) ?? 0) + centavos(p.cash_amount));
      }
      // Sem conta pedida no PIX, vale a conta PIX da loja: o que se compara é a conta gravada quando ela foi dita.
      const lojaPix = (await db.establishment.findFirst({ where: { id: input.establishment_id }, select: { pix_bank_account_id: true } }))?.pix_bank_account_id ?? "";
      const pedidasPorLinha = new Map<string, number>();
      for (const l of lidas) {
        if (l.cent === 0) continue;
        const conta = l.metodo === "pix" ? (l.contaPedida ?? lojaPix) : l.metodo === "transferencia" ? (l.contaPedida ?? "") : "";
        const k = `${l.clienteId ?? ""}|${l.metodo}|${conta}`;
        pedidasPorLinha.set(k, (pedidasPorLinha.get(k) ?? 0) + l.cent);
      }
      const mesmasLinhas =
        pedidasPorLinha.size === gravadasPorLinha.size && [...pedidasPorLinha].every(([k, cent]) => gravadasPorLinha.get(k) === cent);
      const entradasGravadas = new Set(gravado.data.parts.map((p) => p.entry_id));
      const mesmasContas = lidas.every((l) => !l.entryId || entradasGravadas.has(l.entryId));
      const pedidoPorTitulo = new Map<string, number>();
      for (const l of lidas) if (l.entryId) pedidoPorTitulo.set(l.entryId, (pedidoPorTitulo.get(l.entryId) ?? 0) + l.cent);
      const mesmoValorPorTitulo = [...pedidoPorTitulo].every(
        ([id, cent]) => gravado.data.parts.filter((p) => p.entry_id === id).reduce((s, p) => s + centavos(p.cash_amount), 0) === cent,
      );
      if (!mesmasLinhas || !mesmasContas || !mesmoValorPorTitulo || centavos(gravado.data.cash_amount) !== somaCent) {
        return fail("CONFLICT", "Essa chave de operação já foi usada em outro recebimento.", 409, "operation_key");
      }
    }
    return gravado;
  }

  const loja = await acharLojaParaEscrita(db, ator, input?.establishment_id);
  if (!loja.ok) return loja;
  // Q412: desconto só da gestão.
  const papelDoAtor = await papelDoEmporio(db, ator);
  const gestao = pode(papelDoAtor, "gestor_da_loja", loja.data.id) || pode(papelDoAtor, "dinheiro");
  const semPapel = recusaDeDescontoSemPapel(lidas.map((l) => l.ajuste), gestao);
  if (semPapel) return semPapel;
  const data = await lerDataDaBaixaDoAtor(db, ator, input.received_on, "received_on");
  if (!data.ok) return data;
  const naLoja = pode(papelDoAtor, "vendedor_da_loja", loja.data.id);
  if (lidas.some((l) => l.metodo === "dinheiro")) {
    if (!data.data.ehHoje) return fail("VALIDATION_ERROR", "Dinheiro na gaveta é sempre de hoje.", 422, "received_on");
    if (!naLoja) return fail("VALIDATION_ERROR", "O Financeiro recebe pela conta bancária; o dinheiro é no caixa da loja.", 422, "linhas");
  }

  const clientes = new Map<string, { id: string; name: string }>();
  for (const id of new Set(lidas.flatMap((l) => (l.clienteId ? [l.clienteId] : [])))) {
    const c = await db.emporioCustomer.findFirst({ where: { id }, select: { id: true, name: true, archived_at: true } });
    if (!c || c.archived_at) return fail("VALIDATION_ERROR", "Escolha clientes ativos em todas as linhas.", 422, "linhas");
    clientes.set(id, { id: c.id, name: c.name });
  }

  // PIX usa a conta da linha ou a conta PIX da loja.
  const lojaExtra = await db.establishment.findFirst({ where: { id: loja.data.id }, select: { pix_bank_account_id: true } });
  const contas: (string | null)[] = [];
  for (const l of lidas) {
    if (l.metodo === "transferencia") {
      // C151: qualquer conta ativa da empresa serve (sem `receives_pix` nem a conta PIX da loja); a empresa confere na gravação.
      const conta = await db.bankAccount.findFirst({ where: { id: l.contaPedida as string }, select: { id: true, archived_at: true } });
      if (!conta || conta.archived_at) {
        return fail("VALIDATION_ERROR", "Essa conta não está mais ativa. Escolha outra conta.", 422, "linhas");
      }
      contas.push(conta.id);
      continue;
    }
    if (l.metodo !== "pix") {
      contas.push(null);
      continue;
    }
    const escolhida = l.contaPedida || lojaExtra?.pix_bank_account_id || null;
    const conta = escolhida ? await db.bankAccount.findFirst({ where: { id: escolhida }, select: { id: true, archived_at: true } }) : null;
    if (!conta || conta.archived_at) {
      return fail(
        "VALIDATION_ERROR",
        l.contaPedida
          ? "Essa conta de PIX não está mais ativa. Escolha outra conta."
          : "Para receber PIX, cadastre uma conta bancária e defina a conta PIX da loja.",
        422,
        "linhas",
      );
    }
    if (!(await contaPixDisponivelParaLoja(db, conta.id, loja.data.id))) {
      return fail("VALIDATION_ERROR", "Essa conta de PIX não vale para esta loja. Escolha outra conta.", 422, "linhas");
    }
    contas.push(conta.id);
  }

  const visiveis = await lojasDoAtor(db, ator);

  try {
    const feito = await runSerializableTenantTransaction(db, async (tx) => {
      const leitor = tx as unknown as TenantPrismaClient;
      const instante = data.data.instante(new Date());
      // C107: toda baixa do lote cai em `received_on`; mês fechado da empresa da loja recusa antes de gravar.
      const fechado = await guardaDoPeriodo(tx, [{ companyId: await empresaDaLoja(tx, loja.data.id), data: instante, tipo: "financeiro", field: "received_on" }]);
      if (!fechado.ok) throw new RecusaCaixa(fechado);
      const liquidacao = await tx.emporioSettlement.create({
        data: scoped({ kind: "receber" as const, occurred_at: instante, operation_key: chaveDaLiquidacaoDeReceber(chave), created_by_user_id: ator.id }),
      });
      const turnos = new Map<string, Awaited<ReturnType<typeof resolverTurno>>>();
      const feitas: ParteDoRecebimento[] = [];
      const chequeIds: string[] = [];
      const chequesPorChave = new Map<string, string>();

      for (let n = 0; n < lidas.length; n++) {
        const l = lidas[n];
        const contaId = contas[n];
        // Sem cliente na linha, o título é o de um devedor "outro" (a busca abaixo exige cliente nulo).
        const cliente = l.clienteId
          ? (clientes.get(l.clienteId) as { id: string; name: string })
          : {
              id: "",
              name:
                (await tx.financialEntry.findFirst({ where: { id: l.entryId as string }, select: { emporio_other_name: true } }))
                  ?.emporio_other_name ?? "devedor sem cadastro",
            };
        // Relê dentro do laço: outra linha do mesmo cliente já pode ter abatido.
        const abertas = await entradasAbertas(leitor, {
          emporio_customer_id: l.clienteId ? cliente.id : null,
          ...filtroDeLojas(visiveis),
          ...(l.entryId ? { id: l.entryId } : {}),
        });
        if (l.entryId && abertas.length === 0) {
          throw new RecusaCaixa(fail("NOT_FOUND", "Uma conta a receber da linha não foi encontrada ou já está quitada.", 404, "linhas"));
        }
        abertas.sort(
          (a, b) =>
            a.effective_due_date.getTime() - b.effective_due_date.getTime() ||
            a.sold_at.getTime() - b.sold_at.getTime() ||
            a.created_at.getTime() - b.created_at.getTime(),
        );
        const plano: BaixaPlanejada<(typeof abertas)[number]>[] = [];
        let sobra = l.cent;
        const dataBaixa = data.data.dia.toISOString().slice(0, 10);
        // C98, C99: com regra de encargo ativa, os encargos saem do dinheiro antes do principal.
        for (const e of abertas) {
          if (sobra <= 0 && !l.ajuste) break;
          const c = await conferirEncargosDaBaixa(tx, {
            entryId: e.id,
            dataBaixa,
            abertoCent: e.open_cent,
            disponivelCent: sobra,
            ajuste: l.ajuste,
            informados: l.informados,
            motivoDispensa: l.motivoDispensa,
            gestao,
          });
          if (!c.ok) throw new RecusaCaixa(c);
          if (c.data.principalCent <= 0) {
            throw new RecusaCaixa(fail("VALIDATION_ERROR", "O valor da linha não cobre os encargos da conta.", 422, "linhas"));
          }
          plano.push({ e, principalCent: c.data.principalCent, dinheiroCent: c.data.dinheiroCent, ajuste: c.data.ajuste, campos: c.data.camposCalculados, dispensa: c.data.dispensa });
          sobra -= c.data.dinheiroCent;
          if (l.ajuste) break;
        }
        if (sobra > 0 || plano.length === 0) {
          const devido = abertas.reduce((s, e) => s + e.open_cent, 0);
          throw new RecusaCaixa(
            fail(
              "VALIDATION_ERROR",
              devido > 0
                ? `${cliente.name} deve ${brl(devido / 100)}: o valor da linha passa disso.`
                : `${cliente.name} não tem fiado em aberto.`,
              422,
              "linhas",
            ),
          );
        }

        // C118, econômico: baixa com encargo ou desconto muda o Resultado do mês da baixa (a recusa desfaz o lote).
        const efeitosDaLinha = await efeitosEconomicosDasBaixas(tx, plano, instante, loja.data.id);
        const fechadoDaLinha = await guardaDoPeriodo(tx, efeitosDaLinha);
        if (!fechadoDaLinha.ok) throw new RecusaCaixa(fechadoDaLinha);

        const naGaveta = l.metodo === "dinheiro";
        let turno: Awaited<ReturnType<typeof resolverTurno>> = { ok: true as const, turno: null };
        // O cheque não passa por gaveta nem turno: o dinheiro dele só anda na compensação.
        if (naLoja && !l.cheque) {
          const chaveDoTurno = `${naGaveta ? "g" : "p"}:${l.caixa ?? ""}`;
          const guardado = turnos.get(chaveDoTurno);
          turno = guardado ?? (await resolverTurno(tx, ator, loja.data.id, l.caixa ?? undefined, naGaveta ? "exige" : "se_houver"));
          if (!turno.ok) throw new RecusaCaixa(turno);
          turnos.set(chaveDoTurno, turno);
        }

        // O cheque nasce antes das baixas, que o levam em `emporio_check_id`; `financial_payment_id` dele fica nulo.
        // C152: com `check_key`, nasce na primeira linha do grupo (valor = soma do grupo) e as outras o reusam.
        let chequeId: string | null = (l.checkKey ? chequesPorChave.get(l.checkKey) : null) ?? null;
        if (l.cheque && !chequeId) {
          const novo = await tx.emporioCheck.create({
            data: scoped({
              customer_id: cliente.id,
              establishment_id: plano[0].e.establishment_id ?? loja.data.id,
              number: l.cheque.number,
              holder_name: l.cheque.holder_name,
              bank: l.cheque.bank,
              agency: l.cheque.agency,
              account: l.cheque.account,
              holder_document: l.cheque.holder_document,
              good_for: l.cheque.good_for,
              notes: l.cheque.notes,
              amount: (l.checkKey ? (doCheque.get(l.checkKey)?.cent ?? l.cent) : l.cent) / 100,
              status: "recebido" as const,
              settlement_id: liquidacao.id,
              updated_by_user_id: ator.id,
            }),
          });
          chequeId = novo.id;
          chequeIds.push(novo.id);
          if (l.checkKey) chequesPorChave.set(l.checkKey, novo.id);
          await registrarNoHistorico(tx, ator, {
            action: "cheque.receber",
            establishment_id: novo.establishment_id,
            target_type: "cheque",
            target_id: novo.id,
            summary: `Recebeu o ${nomeDoCheque(novo.number)} de ${dinheiro(Number(novo.amount))} de ${cliente.name} no fiado${chequeIncompleto(novo) ? " (a completar)" : ""}${data.data.sufixo}`,
          });
        }

        for (const { e, principalCent, dinheiroCent, ajuste, campos, dispensa } of plano) {
          // O dinheiro não atravessa empresas: a conta (ou a gaveta) é da empresa da loja do título.
          if (e.establishment_id) {
            const outraEmpresa = contaId
              ? await exigirMesmaEmpresa(tx, e.establishment_id, contaId)
              : await exigirMesmaEmpresaDeLojas(tx, e.establishment_id, loja.data.id);
            if (outraEmpresa) throw new RecusaCaixa({ ...outraEmpresa, field: "linhas" });
          }
          const fp = await gravarBaixaDeRecebimentoNaTx(tx, ator, {
            entryId: e.id,
            principalCent,
            ajuste,
            camposCalculados: campos,
            instante,
            method: l.metodo,
            settlementId: liquidacao.id,
            emporioCheckId: chequeId,
            quita: principalCent === e.open_cent,
            origin: "recebimento_fiado",
            movimento:
              dinheiroCent > 0 && !l.cheque
                ? {
                    dinheiroCent,
                    establishment_id: naGaveta ? loja.data.id : null,
                    cash_register_id: naGaveta ? (turno.turno?.cash_register_id ?? null) : null,
                    cash_session_id: turno.turno?.id ?? null,
                    bank_account_id: contaId,
                    sale_id: vendaDoLancamento(e),
                    operation_key: chave,
                  }
                : null,
          });
          await registrarDispensaDeEncargos(tx, ator, { entryId: e.id, lojaId: loja.data.id, dispensa, campos });
          feitas.push(parteDaBaixa(fp, e));
        }
        const dosTitulos = plano.reduce((s, p) => s + p.dinheiroCent, 0);
        await registrarNoHistorico(tx, ator, {
          action: "fiado.receber",
          establishment_id: loja.data.id,
          target_type: "fiado",
          target_id: cliente.id || (l.entryId as string),
          summary: `Recebeu ${dinheiro(dosTitulos / 100)} de fiado de ${cliente.name} (${l.metodo === "pix" ? "PIX" : l.metodo === "transferencia" ? "transferência" : l.metodo === "cheque" ? "cheque" : "dinheiro"}, linha ${n + 1} de ${lidas.length})${data.data.sufixo}`,
        });
      }
      return { feitas, instante, settlementId: liquidacao.id, chequeIds };
    });
    return ok({
      operation_key: chave,
      customer_id: clienteDoRecebimento(feito.feitas),
      establishment_id: loja.data.id,
      kind: meioDoRecebimento(feito.feitas),
      ...totaisDasPartes(feito.feitas),
      received_at: feito.instante.toISOString(),
      parts: feito.feitas,
      settlement_id: feito.settlementId,
      check_ids: feito.chequeIds,
      replayed: false,
    });
  } catch (err) {
    if (err instanceof RecusaCaixa || ehErroUnico(err)) {
      const igual = await recebimentoGravado(db, ator, chave);
      if (igual) return igual;
      if (err instanceof RecusaCaixa) return err.recusa;
    }
    throw err;
  }
}

/** Recusa lançada de dentro da transação para desfazê-la e devolver o `fail` pronto. */
export class RecusaCaixa extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa do caixa");
  }
}

// ---------------------------------------------------------------------------
// Contas bancárias
// ---------------------------------------------------------------------------

export type ContaView = {
  id: string;
  name: string;
  bank: string | null;
  archived_at: string | null;
  balance: number;
  pix_establishment_ids: string[];
  /** Q310: CNPJ normalizado, 14 caracteres (pode ter letras). */
  document: string | null;
  beneficiary: string | null;
  /** Q318: false = não recebe PIX (os dois campos abaixo não valem). */
  receives_pix: boolean;
  /** Q311: true = vale para o PIX de todas as lojas. */
  pix_all_establishments: boolean;
  /** Lojas onde a conta vale para o PIX; vazio quando vale em todas. */
  pix_available_establishment_ids: string[];
  company_id: string | null;
  /** Q698: true = aparece em todas as lojas (nenhuma marcada). */
  all_stores: boolean;
  /** As lojas marcadas, inclusive arquivadas; vazio quando vale em todas. */
  stores: { id: string; name: string }[];
};

function validarCnpjDaConta(v: unknown): ActionResult<string | null> {
  if (v == null) return ok(null);
  if (typeof v !== "string") return fail("VALIDATION_ERROR", "Informe um CNPJ válido.", 422, "document");
  if (!v.trim()) return ok(null);
  const cnpj = normalizarCnpj(v);
  if (!cnpjValido(cnpj)) return fail("VALIDATION_ERROR", "O CNPJ não é válido: confira os 14 caracteres.", 422, "document");
  return ok(cnpj);
}

function validarFavorecido(v: unknown): ActionResult<string | null> {
  if (v == null) return ok(null);
  if (typeof v !== "string") return fail("VALIDATION_ERROR", "Informe o nome do favorecido.", 422, "beneficiary");
  const n = v.trim();
  if (!n) return ok(null);
  if (n.length > 120) return fail("VALIDATION_ERROR", "O favorecido pode ter até 120 letras.", 422, "beneficiary");
  return ok(n);
}

export { contaPixDisponivelParaLoja };

/** Pelo menos uma loja, todas existentes no tenant. */
async function lojasDoPix(db: TenantPrismaClient, ids: unknown): Promise<ActionResult<{ id: string; name: string }[]>> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((x) => typeof x !== "string" || !x)) {
    return fail("VALIDATION_ERROR", "Escolha pelo menos uma loja onde a conta vale para o PIX.", 422, "establishment_ids");
  }
  const unicos = [...new Set(ids as string[])];
  const lojas = await db.establishment.findMany({ where: { id: { in: unicos } }, select: { id: true, name: true } });
  if (lojas.length !== unicos.length) {
    return fail("VALIDATION_ERROR", "Alguma das lojas escolhidas não existe.", 422, "establishment_ids");
  }
  return ok(lojas);
}

const textoDasLojas = (todas: boolean, nomes: string[]) => (todas ? "Todas as lojas" : [...nomes].sort((a, b) => a.localeCompare(b, "pt-BR")).join(", "));
const NAO_RECEBE_PIX = "Não recebe PIX";

const MARQUE_UMA_LOJA = "Marque pelo menos uma loja, ou escolha Todas as lojas.";
const SO_LOJA_DA_EMPRESA = "Só dá para marcar loja ativa da empresa desta conta.";
const recusaDeLojas = (frase: string) => fail("VALIDATION_ERROR", frase, 422, "store_ids");

/** Q698: a forma de `store_ids`; nulo é "todas". A empresa é conferida por `lojasDaEmpresaDaConta`. */
function lerLojasPedidas(v: unknown): ActionResult<string[] | null> {
  if (v === null) return ok(null);
  if (!Array.isArray(v) || v.length === 0) return recusaDeLojas(MARQUE_UMA_LOJA);
  if (!v.every((x) => typeof x === "string" && x)) return recusaDeLojas(SO_LOJA_DA_EMPRESA);
  return ok([...new Set(v as string[])]);
}

/** Q698: todas ativas e da empresa que a conta terá. */
async function lojasDaEmpresaDaConta(
  tx: TenantTransactionClient,
  ids: string[],
  companyId: string,
): Promise<ActionResult<{ id: string; name: string }[]>> {
  const lojas = await tx.establishment.findMany({
    where: { id: { in: ids }, archived_at: null, company_id: companyId },
    select: { id: true, name: true },
  });
  return lojas.length === ids.length ? ok(lojas) : recusaDeLojas(SO_LOJA_DA_EMPRESA);
}

/** Q313, Q318: a conta PIX padrão de uma loja ativa não pode sair do PIX dessa loja. */
async function lojaPresaNaConta(db: TenantPrismaClient, contaId: string, ficam: string[]): Promise<string | null> {
  const presa = await db.establishment.findFirst({
    // Loja arquivada não vende nem pode trocar a conta PIX: não segura a conta.
    where: { pix_bank_account_id: contaId, archived_at: null, id: { notIn: ficam } },
    select: { name: true },
  });
  return presa?.name ?? null;
}

/**
 * Saldo das contas, em centavos (Q90): `CashMovement` até hoje mais as parcelas de cartão não canceladas já caídas
 * (`effective_on` até hoje em Brasília, pelo `effective_net`). A data decide, sem job.
 */
export async function saldosDasContas(db: TenantPrismaClient, agora: Date = new Date()): Promise<Map<string, number>> {
  const linhas = await db.cashMovement.groupBy({
    by: ["bank_account_id", "direction"],
    // Data de amanhã em diante é "Agendado" e fica fora.
    where: { bank_account_id: { not: null }, occurred_at: { lt: fimDeHojeEmBrasilia(agora) } },
    _sum: { amount: true },
  });
  const mapa = new Map<string, number>();
  for (const l of linhas) {
    const id = l.bank_account_id as string;
    const v = centavos(decToNum(l._sum.amount) ?? 0);
    mapa.set(id, (mapa.get(id) ?? 0) + (l.direction === "entrada" ? v : -v));
  }
  const caidas = await db.cardReceivable.groupBy({
    by: ["bank_account_id"],
    where: { canceled_at: null, effective_on: { lte: hojeEmBrasilia(agora) } },
    _sum: { effective_net: true },
  });
  for (const c of caidas) {
    mapa.set(c.bank_account_id, (mapa.get(c.bank_account_id) ?? 0) + centavos(decToNum(c._sum.effective_net) ?? 0));
  }
  return mapa;
}

/** O que ainda vai cair em cada conta, em centavos (C171): complemento exato de `saldosDasContas`, sem teto de data. */
export async function agendadosDasContas(db: TenantPrismaClient, agora: Date = new Date()): Promise<Map<string, number>> {
  const linhas = await db.cashMovement.groupBy({
    by: ["bank_account_id", "direction"],
    where: { bank_account_id: { not: null }, occurred_at: { gte: fimDeHojeEmBrasilia(agora) } },
    _sum: { amount: true },
  });
  const mapa = new Map<string, number>();
  for (const l of linhas) {
    const id = l.bank_account_id as string;
    const v = centavos(decToNum(l._sum.amount) ?? 0);
    mapa.set(id, (mapa.get(id) ?? 0) + (l.direction === "entrada" ? v : -v));
  }
  const futuras = await db.cardReceivable.groupBy({
    by: ["bank_account_id"],
    where: { canceled_at: null, effective_on: { gt: hojeEmBrasilia(agora) } },
    _sum: { effective_net: true },
  });
  for (const c of futuras) {
    mapa.set(c.bank_account_id, (mapa.get(c.bank_account_id) ?? 0) + centavos(decToNum(c._sum.effective_net) ?? 0));
  }
  return mapa;
}

/** Q478: o que a confirmação de saldo negativo confere por conta, em centavos. Conta ausente vale zero nas duas bases. */
export async function saldosParaConferir(db: TenantPrismaClient, agora: Date = new Date()): Promise<Map<string, SaldoParaConferir>> {
  const [hoje, agendados] = await Promise.all([saldosDasContas(db, agora), agendadosDasContas(db, agora)]);
  const mapa = new Map<string, SaldoParaConferir>();
  for (const id of new Set([...hoje.keys(), ...agendados.keys()])) {
    const h = hoje.get(id) ?? 0;
    mapa.set(id, { hoje: h, com_agendados: h + (agendados.get(id) ?? 0) });
  }
  return mapa;
}

/** Entradas menos saídas, em centavos, dos movimentos que casam com o filtro. */
async function saldoDosMovimentos(
  db: TenantPrismaClient,
  where: ({ establishment_id: string } | { cash_register_id: string } | { manager_establishment_id: string }) & {
    occurred_at?: { lt: Date };
  },
): Promise<number> {
  const linhas = await db.cashMovement.groupBy({
    by: ["direction"],
    where,
    _sum: { amount: true },
  });
  let total = 0;
  for (const l of linhas) {
    const v = centavos(decToNum(l._sum.amount) ?? 0);
    total += l.direction === "entrada" ? v : -v;
  }
  return total;
}

/** Saldo da gaveta de uma loja, em centavos: a soma dos caixas dela. */
export function saldoDaGaveta(db: TenantPrismaClient, lojaId: string): Promise<number> {
  return saldoDosMovimentos(db, { establishment_id: lojaId });
}

/** Saldo de um caixa numerado, em centavos. */
export function saldoDoCaixa(db: TenantPrismaClient, cashRegisterId: string): Promise<number> {
  return saldoDosMovimentos(db, { cash_register_id: cashRegisterId });
}

/** Saldo "Com a gerência" de uma loja, em centavos. */
export function saldoDaGerencia(db: TenantPrismaClient, establishmentId: string): Promise<number> {
  return saldoDosMovimentos(db, { manager_establishment_id: establishmentId });
}

export type PiorSaldo = { saldoCent: number; dia: string | null };

/** Q589: o menor entre o saldo total e os de fim de dia desde `desde` até hoje; `dia` só vem se um dia for pior que o total. */
export async function piorSaldoDesde(
  db: TenantPrismaClient,
  where: { cash_register_id: string } | { manager_establishment_id: string },
  desde: Date,
): Promise<PiorSaldo> {
  const hoje = diaIsoEmBrasilia(new Date());
  const primeiroDia = diaIsoEmBrasilia(desde);
  if (primeiroDia >= hoje) return { saldoCent: await saldoDosMovimentos(db, where), dia: null };

  // São Paulo é UTC-3 fixo: o dia começa às 03:00 UTC.
  const inicio = new Date(`${primeiroDia}T03:00:00.000Z`);
  const anterior = await saldoDosMovimentos(db, { ...where, occurred_at: { lt: inicio } });
  const linhas = await db.cashMovement.findMany({
    where: { ...where, occurred_at: { gte: inicio } },
    select: { direction: true, amount: true, occurred_at: true },
    orderBy: { occurred_at: "asc" },
  });
  // O saldo só muda em dia com movimento: esses dias, mais o primeiro, bastam.
  const porDia = new Map<string, number>([[primeiroDia, 0]]);
  for (const l of linhas) {
    const v = centavos(decToNum(l.amount) ?? 0);
    const dia = diaIsoEmBrasilia(l.occurred_at);
    porDia.set(dia, (porDia.get(dia) ?? 0) + (l.direction === "entrada" ? v : -v));
  }
  let saldo = anterior;
  let pior: { saldoCent: number; dia: string } | null = null;
  for (const [dia, delta] of porDia) {
    saldo += delta;
    if (dia <= hoje && (pior === null || saldo < pior.saldoCent)) pior = { saldoCent: saldo, dia };
  }
  // No fim do laço, `saldo` é o total (inclui o que tiver data depois de hoje).
  return pior !== null && pior.saldoCent < saldo ? pior : { saldoCent: saldo, dia: null };
}

/** Q590: o começo da recusa quando o pior ponto é um dia passado; o ano só aparece se não for o atual (Q662). */
export const haviaNoDia = (dia: string, saldoCent: number) => {
  const esteAno = dia.slice(0, 4) === diaIsoEmBrasilia(new Date()).slice(0, 4);
  return `Em ${esteAno ? dataBr(dia).slice(0, 5) : dataBr(dia)} havia ${brl(saldoCent / 100)}`;
};

async function viewsDasContas(db: TenantPrismaClient, where: Record<string, unknown>): Promise<ContaView[]> {
  const contas = await db.bankAccount.findMany({
    where,
    include: {
      pix_of: { select: { id: true } },
      pix_establishments: { select: { establishment_id: true } },
      stores: { select: { establishment: { select: { id: true, name: true } } } },
    },
    orderBy: { name: "asc" },
  });
  const saldos = await saldosDasContas(db);
  return contas.map((c) => ({
    id: c.id,
    name: c.name,
    bank: c.bank,
    archived_at: isoOrNull(c.archived_at),
    balance: (saldos.get(c.id) ?? 0) / 100,
    pix_establishment_ids: c.pix_of.map((e) => e.id),
    document: c.document,
    beneficiary: c.beneficiary,
    receives_pix: c.receives_pix,
    pix_all_establishments: c.pix_all_establishments,
    pix_available_establishment_ids: c.pix_all_establishments ? [] : c.pix_establishments.map((p) => p.establishment_id),
    company_id: c.company_id,
    all_stores: c.stores.length === 0,
    stores: c.stores
      .map((s) => ({ id: s.establishment.id, name: s.establishment.name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
  }));
}

export async function listarContasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { incluir_arquivadas?: boolean; company_id?: string; establishment_id?: string } = {},
): Promise<ActionResult<ContaView[]>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "ver as contas bancárias");
  if (neg) return neg;
  const rec = await recorteDaEmpresa(db, opts.company_id);
  if (!rec.ok) return rec;
  const lojaId = opts.establishment_id || undefined;
  if (lojaId) {
    const fora = await recusaDeLojaForaDoAlcance(db, ator, lojaId, rec.data?.lojas ?? null);
    if (fora) return fora;
  }
  return ok(
    await viewsDasContas(db, {
      ...(opts.incluir_arquivadas ? {} : { archived_at: null }),
      ...(rec.data ? { id: { in: [...rec.data.contas] } } : {}),
      ...(lojaId ? contaValeNaLojaWhere(lojaId) : {}),
    }),
  );
}

/** A loja do filtro: existe, está ao alcance do ator e, com empresa, é dela. */
async function recusaDeLojaForaDoAlcance(db: TenantPrismaClient, ator: Ator, lojaId: string, daEmpresa: Set<string> | null) {
  const visiveis = cruzarLojas(await lojasDoAtor(db, ator), daEmpresa);
  if ((visiveis && !visiveis.has(lojaId)) || !(await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  return null;
}

export type ContaDoSeletorView = { id: string; name: string; bank: string | null };

/** C153: seletor de quem recebe, inclusive vendedor: só `id`, `name`, `bank`. Não exponha CNPJ, saldo nem PIX aqui. */
export async function listarContasDaLojaAction(
  db: TenantPrismaClient,
  ator: Ator,
  establishment_id: string,
): Promise<ActionResult<ContaDoSeletorView[]>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "gestor_da_loja", "dinheiro"], "ver as contas da loja");
  if (neg) return neg;
  const loja = await acharLojaParaEscrita(db, ator, establishment_id);
  if (!loja.ok) return loja;
  const empresa = await db.establishment.findFirst({ where: { id: loja.data.id }, select: { company_id: true } });
  const contas = await db.bankAccount.findMany({
    where: { archived_at: null, company_id: empresa?.company_id ?? "sem-empresa" },
    select: { id: true, name: true, bank: true },
    orderBy: { name: "asc" },
  });
  return ok(contas);
}

function validarNomeDaConta(nome: unknown): ActionResult<string> {
  const n = typeof nome === "string" ? nome.trim() : "";
  if (!n) return fail("VALIDATION_ERROR", "Dê um nome à conta.", 422, "name");
  if (n.length > 80) return fail("VALIDATION_ERROR", "O nome da conta pode ter até 80 letras.", 422, "name");
  return ok(n);
}

const NOME_REPETIDO = () => fail("DUPLICATE_NAME", "Já existe uma conta com esse nome.", 409, "name");

export async function criarContaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: {
    name: string;
    bank?: string | null;
    document?: string | null;
    beneficiary?: string | null;
    receives_pix?: boolean;
    pix_all_establishments?: boolean;
    establishment_ids?: string[];
    company_id?: string | null;
    /** Q698: ausente ou nulo = aparece em todas as lojas. */
    store_ids?: string[] | null;
  },
): Promise<ActionResult<ContaView>> {
  const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "criar uma conta bancária");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastro de uma conta nova: nasce sem movimento");
  const nome = validarNomeDaConta(input?.name);
  if (!nome.ok) return nome;
  const banco = typeof input.bank === "string" && input.bank.trim() ? input.bank.trim() : null;
  const cnpj = validarCnpjDaConta(input.document);
  if (!cnpj.ok) return cnpj;
  const favorecido = validarFavorecido(input.beneficiary);
  if (!favorecido.ok) return favorecido;
  if (input.receives_pix !== undefined && typeof input.receives_pix !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se a conta recebe PIX.", 422, "receives_pix");
  }
  const recebe = input.receives_pix ?? true;
  if (input.pix_all_establishments !== undefined && typeof input.pix_all_establishments !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se a conta vale para todas as lojas.", 422, "pix_all_establishments");
  }
  // Q318: sem PIX, as lojas não valem e não são conferidas.
  const todas = recebe ? (input.pix_all_establishments ?? true) : true;
  let lojas: { id: string; name: string }[] = [];
  if (!todas) {
    const r = await lojasDoPix(db, input.establishment_ids);
    if (!r.ok) return r;
    lojas = r.data;
  }
  const marcadas = lerLojasPedidas(input.store_ids ?? null);
  if (!marcadas.ok) return marcadas;
  if (await db.bankAccount.findFirst({ where: { name: nome.data }, select: { id: true } })) return NOME_REPETIDO();
  try {
    const c = await db.$transaction(async (tx) => {
      const empresa = await empresaParaCadastro(tx as unknown as TxEmpresa, input.company_id);
      if (!empresa.ok) throw new RecusaDeEmpresa(empresa);
      let daVisao: { id: string; name: string }[] = [];
      if (marcadas.data) {
        const r = await lojasDaEmpresaDaConta(tx as unknown as TenantTransactionClient, marcadas.data, empresa.data);
        if (!r.ok) throw new RecusaDeEmpresa(r);
        daVisao = r.data;
      }
      const criada = await tx.bankAccount.create({
        data: scoped({
          company_id: empresa.data,
          name: nome.data,
          bank: banco,
          document: cnpj.data,
          beneficiary: favorecido.data,
          receives_pix: recebe,
          pix_all_establishments: todas,
          created_by_user_id: ator.id,
        }),
      });
      for (const l of lojas) {
        await tx.bankAccountPixEstablishment.create({
          data: scoped({ bank_account_id: criada.id, establishment_id: l.id }),
        });
      }
      if (marcadas.data) await gravarLojasDaConta(tx, criada.id, marcadas.data);
      const nomesDaVisao = textoDasLojas(!marcadas.data, daVisao.map((l) => l.name));
      await registrarNoHistorico(tx, ator, {
        action: "conta_bancaria.criar",
        target_type: "conta_bancaria",
        target_id: criada.id,
        summary: `Criou a conta bancária ${criada.name} (lojas: ${nomesDaVisao})`,
        changes: diferencas(
          { document: null, beneficiary: null, disponivel: null, lojas: null },
          {
            lojas: marcadas.data ? nomesDaVisao : null,
            document: cnpj.data,
            beneficiary: favorecido.data,
            disponivel: !recebe ? NAO_RECEBE_PIX : todas ? null : textoDasLojas(false, lojas.map((l) => l.name)),
          },
          { document: "CNPJ", beneficiary: "Favorecido", disponivel: "Disponível para PIX em", lojas: "Lojas desta conta" },
        ),
      });
      return criada;
    });
    const [v] = await viewsDasContas(db, { id: c.id });
    return ok(v);
  } catch (err) {
    if (err instanceof RecusaDeEmpresa) return err.recusa;
    if (ehErroUnico(err)) return NOME_REPETIDO();
    throw err;
  }
}

/**
 * Q687: o nome da maquininha que, com a conta `contaId` na empresa nova, ficaria numa empresa e uma
 * forma não arquivada dela em outra (nulo se nenhuma). Só olha os pares que envolvem essa conta.
 */
async function maquininhaSeparada(tx: TenantTransactionClient, contaId: string, empresaNova: string | null): Promise<string | null> {
  const maquininhas = await tx.cardAcquirer.findMany({
    where: {
      archived_at: null,
      bank_account_id: { not: null },
      OR: [{ bank_account_id: contaId }, { payment_methods: { some: { archived_at: null, bank_account_id: contaId } } }],
    },
    select: {
      name: true,
      bank_account_id: true,
      bank_account: { select: { company_id: true } },
      payment_methods: {
        where: { archived_at: null, bank_account_id: { not: null } },
        select: { bank_account_id: true, bank_account: { select: { company_id: true } } },
      },
    },
    orderBy: { name: "asc" },
  });
  const empresaDepois = (conta: string | null, atual: string | undefined) => (conta === contaId ? empresaNova : atual);
  const separada = maquininhas.find((m) =>
    m.payment_methods.some(
      (f) =>
        (m.bank_account_id === contaId || f.bank_account_id === contaId) &&
        empresaDepois(m.bank_account_id, m.bank_account?.company_id) !== empresaDepois(f.bank_account_id, f.bank_account?.company_id),
    ),
  );
  return separada?.name ?? null;
}

export async function editarContaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: {
    name?: string;
    bank?: string | null;
    archived?: boolean;
    document?: string | null;
    beneficiary?: string | null;
    receives_pix?: boolean;
    pix_all_establishments?: boolean;
    establishment_ids?: string[];
    company_id?: string | null;
    /** Q698: ausente não mexe; nulo = todas as lojas. */
    store_ids?: string[] | null;
  },
): Promise<ActionResult<ContaView>> {
  const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "mudar uma conta bancária");
  if (neg) return neg;
  // A edição de cadastro sem troca de empresa não move dinheiro; a troca de empresa passa pela guarda, dentro da transação.
  semEfeitoNoPeriodo("edita o cadastro da conta (nome, banco, PIX, arquivar); a troca de empresa tem a guarda própria abaixo");
  const atual = await db.bankAccount.findFirst({
    where: { id },
    include: {
      pix_establishments: { select: { establishment_id: true } },
      stores: { select: { establishment: { select: { id: true, name: true } } } },
    },
  });
  if (!atual) return NAO_ACHADO("Conta");
  let marcadas: string[] | null | undefined;
  if (input?.store_ids !== undefined) {
    const r = lerLojasPedidas(input.store_ids);
    if (!r.ok) return r;
    marcadas = r.data;
  }
  if (input?.company_id !== undefined && input.company_id !== atual.company_id) {
    const negEmpresa = await exigir(db, ator, "conta", "mudar a empresa da conta");
    if (negEmpresa) return negEmpresa;
  }

  const data: {
    name?: string;
    bank?: string | null;
    archived_at?: Date | null;
    document?: string | null;
    beneficiary?: string | null;
    receives_pix?: boolean;
    pix_all_establishments?: boolean;
    company_id?: string;
  } = {};
  if (input?.document !== undefined) {
    const cnpj = validarCnpjDaConta(input.document);
    if (!cnpj.ok) return cnpj;
    data.document = cnpj.data;
  }
  if (input?.beneficiary !== undefined) {
    const fav = validarFavorecido(input.beneficiary);
    if (!fav.ok) return fav;
    data.beneficiary = fav.data;
  }
  // Q318: tirar a conta do PIX. Ela não pode ser a conta PIX padrão de uma loja ativa.
  if (input?.receives_pix !== undefined && typeof input.receives_pix !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se a conta recebe PIX.", 422, "receives_pix");
  }
  const recebeDepois = input?.receives_pix ?? atual.receives_pix;
  const saiDoPix = atual.receives_pix && !recebeDepois;
  if (saiDoPix) {
    const presa = await lojaPresaNaConta(db, id, []);
    if (presa) {
      return fail(
        "VALIDATION_ERROR",
        `Essa conta é a conta PIX da loja ${presa}. Troque a conta PIX da loja antes de tirá-la do PIX.`,
        422,
        "receives_pix",
      );
    }
  }
  if (input?.receives_pix !== undefined) data.receives_pix = recebeDepois;
  // Q311, Q313: a disponibilidade só muda quando o corpo a menciona. Ao sair do PIX, a lista é apagada e volta a "todas".
  const mexeNaDisponibilidade =
    saiDoPix || (recebeDepois && (input?.pix_all_establishments !== undefined || input?.establishment_ids !== undefined));
  const todasDepois = saiDoPix ? true : (input?.pix_all_establishments ?? atual.pix_all_establishments);
  let lojasDepois: { id: string; name: string }[] = [];
  if (mexeNaDisponibilidade) {
    if (input?.pix_all_establishments !== undefined && typeof input.pix_all_establishments !== "boolean") {
      return fail("VALIDATION_ERROR", "Informe se a conta vale para todas as lojas.", 422, "pix_all_establishments");
    }
    if (!todasDepois) {
      const idsDepois = input?.establishment_ids ?? atual.pix_establishments.map((p) => p.establishment_id);
      const r = await lojasDoPix(db, idsDepois);
      if (!r.ok) return r;
      lojasDepois = r.data;
      const presa = await lojaPresaNaConta(db, id, lojasDepois.map((l) => l.id));
      if (presa) {
        return fail(
          "VALIDATION_ERROR",
          `Essa conta é a conta PIX da loja ${presa}. Troque a conta PIX da loja antes de tirá-la da lista.`,
          422,
          "establishment_ids",
        );
      }
    }
    data.pix_all_establishments = todasDepois;
  }
  const nomesAntes = atual.pix_all_establishments
    ? []
    : (await db.establishment.findMany({ where: { id: { in: atual.pix_establishments.map((p) => p.establishment_id) } }, select: { name: true } })).map((l) => l.name);
  const disponivelAntes = atual.receives_pix ? textoDasLojas(atual.pix_all_establishments, nomesAntes) : NAO_RECEBE_PIX;
  const disponivelDepois = !recebeDepois
    ? NAO_RECEBE_PIX
    : mexeNaDisponibilidade
      ? textoDasLojas(todasDepois, lojasDepois.map((l) => l.name))
      : textoDasLojas(atual.pix_all_establishments, nomesAntes);
  if (input?.name !== undefined) {
    const nome = validarNomeDaConta(input.name);
    if (!nome.ok) return nome;
    if (nome.data !== atual.name) {
      if (await db.bankAccount.findFirst({ where: { name: nome.data, id: { not: id } }, select: { id: true } })) {
        return NOME_REPETIDO();
      }
      data.name = nome.data;
    }
  }
  if (input?.bank !== undefined) {
    data.bank = typeof input.bank === "string" && input.bank.trim() ? input.bank.trim() : null;
  }
  if (input?.archived !== undefined) {
    if (typeof input.archived !== "boolean") {
      return fail("VALIDATION_ERROR", "Informe se a conta fica arquivada.", 422, "archived");
    }
    data.archived_at = input.archived ? (atual.archived_at ?? new Date()) : null;
  }
  try {
    if (Object.keys(data).length > 0 || input?.company_id !== undefined || marcadas !== undefined) {
      await db.$transaction(async (tx) => {
        let empresaMudada: { antes: string | null; depois: string | null } | null = null;
        if (input?.company_id !== undefined) {
          const troca = await empresaParaTroca(tx as unknown as TxEmpresa, input.company_id);
          if (!troca.ok) throw new RecusaDeEmpresa(troca);
          if (troca.data !== atual.company_id) {
            // C107: os movimentos passam para a empresa nova, mudando o saldo de cada mês deles nas duas.
            const movs = await tx.cashMovement.findMany({ where: { bank_account_id: id }, select: { occurred_at: true } });
            const meses = [...new Set(movs.map((m) => mesDe(m.occurred_at)))];
            const empresas = [atual.company_id, troca.data].filter((x): x is string => !!x);
            const fechado = await guardaDoPeriodo(
              tx as unknown as TenantTransactionClient,
              empresas.flatMap((companyId) => meses.map((mes) => ({ companyId, data: `${mes}-15`, tipo: "financeiro" as const, field: "company_id" }))),
            );
            if (!fechado.ok) throw new RecusaDeEmpresa(fechado);
            const separada = await maquininhaSeparada(tx as unknown as TenantTransactionClient, id, troca.data);
            if (separada) {
              const recusa = fail(
                "EMPRESAS_DIFERENTES",
                `A mudança deixaria a maquininha ${separada} e as formas dela em empresas diferentes. Deixe a maquininha sem conta antes de mudar a empresa desta conta.`,
                409,
                "company_id",
              );
              if (!recusa.ok) throw new RecusaDeEmpresa(recusa);
            }
            data.company_id = troca.data;
            const nomes = await tx.emporioCompany.findMany({
              where: { id: { in: [atual.company_id, troca.data].filter((x): x is string => !!x) } },
              select: { id: true, name: true },
            });
            const nome = (cid: string | null) => nomes.find((x) => x.id === cid)?.name ?? null;
            empresaMudada = { antes: nome(atual.company_id), depois: nome(troca.data) };
          }
        }
        // Q698: as lojas valem contra a empresa que a conta terá; trocar a empresa sem lojas novas recusa as antigas.
        const lojasAntes = (await lerLojasDasContas(tx, [id])).get(id);
        const conferir = marcadas !== undefined ? marcadas : empresaMudada ? (lojasAntes ? [...lojasAntes] : null) : null;
        const nomesAntesDaVisao = textoDasLojas(atual.stores.length === 0, atual.stores.map((s) => s.establishment.name));
        let nomesDaVisao = nomesAntesDaVisao;
        if (conferir) {
          const r = await lojasDaEmpresaDaConta(tx as unknown as TenantTransactionClient, conferir, data.company_id ?? atual.company_id);
          if (!r.ok) throw new RecusaDeEmpresa(r);
          nomesDaVisao = textoDasLojas(false, r.data.map((l) => l.name));
        }
        if (marcadas === null) nomesDaVisao = textoDasLojas(true, []);
        await tx.bankAccount.update({ where: { id }, data });
        if (marcadas !== undefined) await gravarLojasDaConta(tx, id, marcadas);
        if (mexeNaDisponibilidade) {
          await tx.bankAccountPixEstablishment.deleteMany({ where: { bank_account_id: id } });
          for (const l of lojasDepois) {
            await tx.bankAccountPixEstablishment.create({ data: scoped({ bank_account_id: id, establishment_id: l.id }) });
          }
        }
        await registrarNoHistorico(tx, ator, {
          action: "conta_bancaria.editar",
          target_type: "conta_bancaria",
          target_id: id,
          summary:
            (data.archived_at !== undefined && Object.keys(data).length === 1 && marcadas === undefined
              ? `${data.archived_at ? "Arquivou" : "Reativou"} a conta bancária ${atual.name}`
              : `Editou a conta bancária ${atual.name}`) + ` (lojas: ${nomesDaVisao})`,
          changes: diferencas(
            {
              name: atual.name,
              bank: atual.bank,
              document: atual.document,
              beneficiary: atual.beneficiary,
              disponivel: disponivelAntes,
              lojas: nomesAntesDaVisao,
              arquivada: atual.archived_at !== null,
            },
            {
              name: data.name ?? atual.name,
              bank: data.bank !== undefined ? data.bank : atual.bank,
              document: data.document !== undefined ? data.document : atual.document,
              beneficiary: data.beneficiary !== undefined ? data.beneficiary : atual.beneficiary,
              disponivel: disponivelDepois,
              lojas: nomesDaVisao,
              arquivada: data.archived_at !== undefined ? data.archived_at !== null : atual.archived_at !== null,
            },
            { name: "Nome", bank: "Banco", document: "CNPJ", beneficiary: "Favorecido", disponivel: "Disponível para PIX em", lojas: "Lojas desta conta", arquivada: "Arquivada" },
            { arquivada: (v) => (v ? "Sim" : "Não") },
          ).concat(empresaMudada ? [{ campo: "Empresa", antes: empresaMudada.antes, depois: empresaMudada.depois }] : []),
        });
      });
    }
  } catch (err) {
    if (err instanceof RecusaDeEmpresa) return err.recusa;
    if (ehErroUnico(err)) return NOME_REPETIDO();
    throw err;
  }
  const [v] = await viewsDasContas(db, { id });
  return ok(v);
}

export async function definirContaPixAction(
  db: TenantPrismaClient,
  ator: Ator,
  establishment_id: string,
  input: { bank_account_id: string | null },
): Promise<ActionResult<{ establishment_id: string; pix_bank_account_id: string | null }>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "definir a conta PIX da loja");
  if (neg) return neg;
  semEfeitoNoPeriodo("escolhe a conta do PIX da loja: configuração, sem dinheiro");
  const loja = await acharLojaParaEscrita(db, ator, establishment_id);
  if (!loja.ok) return loja;
  let contaId: string | null = null;
  if (input?.bank_account_id != null) {
    const conta = await db.bankAccount.findFirst({
      where: { id: String(input.bank_account_id) },
      select: { id: true, archived_at: true },
    });
    if (!conta || conta.archived_at) {
      return fail("VALIDATION_ERROR", "Escolha uma conta bancária ativa.", 422, "bank_account_id");
    }
    if (!(await contaPixDisponivelParaLoja(db, conta.id, loja.data.id))) {
      return fail("VALIDATION_ERROR", "Essa conta não está disponível para o PIX desta loja. Inclua a loja na lista da conta.", 422, "bank_account_id");
    }
    contaId = conta.id;
  }
  const lojaAntes = await db.establishment.findFirst({
    where: { id: loja.data.id },
    select: { name: true, pix_bank_account_id: true },
  });
  const nomesContas = new Map(
    (
      await db.bankAccount.findMany({
        where: { id: { in: [contaId, lojaAntes?.pix_bank_account_id].filter((x): x is string => !!x) } },
        select: { id: true, name: true },
      })
    ).map((c) => [c.id, c.name]),
  );
  const nomeConta = (cid: string | null | undefined) => (cid ? (nomesContas.get(cid) ?? null) : null);
  await db.$transaction(async (tx) => {
    await tx.establishment.update({ where: { id: loja.data.id }, data: { pix_bank_account_id: contaId } });
    await registrarNoHistorico(tx, ator, {
      action: "conta_bancaria.pix",
      establishment_id: loja.data.id,
      target_type: "estabelecimento",
      target_id: loja.data.id,
      summary: contaId
        ? `Definiu a conta do Pix da ${lojaAntes?.name ?? "loja"}: ${nomeConta(contaId)}`
        : `Tirou a conta do Pix da ${lojaAntes?.name ?? "loja"}`,
      changes: diferencas(
        { pix: nomeConta(lojaAntes?.pix_bank_account_id) },
        { pix: nomeConta(contaId) },
        { pix: "Conta do Pix" },
      ),
    });
  });
  return ok({ establishment_id: loja.data.id, pix_bank_account_id: contaId });
}

export type ContaPixDaLojaView = {
  id: string;
  name: string;
  bank: string | null;
  beneficiary: string | null;
  document: string | null;
  is_store_default: boolean;
};

/** As contas que a loja pode escolher no PIX (Q314): ativas e disponíveis, a padrão primeiro. Sem saldo. */
export async function listarContasPixDaLojaAction(
  db: TenantPrismaClient,
  ator: Ator,
  establishment_id: string,
): Promise<ActionResult<ContaPixDaLojaView[]>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "dinheiro"], "ver as contas PIX da loja");
  if (neg) return neg;
  const loja = await acharLojaParaEscrita(db, ator, establishment_id);
  if (!loja.ok) return loja;
  const padrao = (await db.establishment.findFirst({ where: { id: loja.data.id }, select: { pix_bank_account_id: true } }))?.pix_bank_account_id ?? null;
  const contas = await db.bankAccount.findMany({
    where: {
      archived_at: null,
      receives_pix: true,
      OR: [{ pix_all_establishments: true }, { pix_establishments: { some: { establishment_id: loja.data.id } } }],
    },
    select: { id: true, name: true, bank: true, beneficiary: true, document: true },
    orderBy: { name: "asc" },
  });
  const lista = contas.map((c) => ({ ...c, is_store_default: c.id === padrao }));
  lista.sort((a, b) => Number(b.is_store_default) - Number(a.is_store_default) || a.name.localeCompare(b.name, "pt-BR"));
  return ok(lista);
}

// ---------------------------------------------------------------------------
// Caixa
// ---------------------------------------------------------------------------

export type MovimentoDeCaixaView = {
  id: string;
  establishment_id: string | null;
  bank_account_id: string | null;
  direction: "entrada" | "saida";
  amount: number;
  origin: string;
  occurred_at: string;
  sale_id: string | null;
  sale_return_id: string | null;
  financial_payment_id: string | null;
  cash_transfer_id: string | null;
  cash_count_id: string | null;
  check_id: string | null;
  boleto_id: string | null;
  card_receivable_id: string | null;
  cash_register_id: string | null;
  cash_session_id: string | null;
  manager_establishment_id: string | null;
  cash_handover_id: string | null;
  notes: string | null;
  /** Data depois de hoje em Brasília: ainda não entrou no saldo. */
  scheduled: boolean;
  /** Só na leitura do caixa. */
  sale_number?: number | null;
};

type MovimentoRow = {
  id: string;
  establishment_id: string | null;
  bank_account_id: string | null;
  direction: "entrada" | "saida";
  amount: unknown;
  origin: string;
  occurred_at: Date;
  sale_id: string | null;
  sale_return_id: string | null;
  financial_payment_id: string | null;
  cash_transfer_id: string | null;
  cash_count_id: string | null;
  check_id: string | null;
  boleto_id: string | null;
  card_receivable_id: string | null;
  cash_register_id: string | null;
  cash_session_id: string | null;
  manager_establishment_id: string | null;
  cash_handover_id: string | null;
  notes: string | null;
  sale?: { number: number } | null;
};

/** Em lista, passe o mesmo `fimDeHoje` a todas as linhas (a leitura pode atravessar a meia-noite). */
function viewDoMovimento(m: MovimentoRow, fimDeHoje: Date = fimDeHojeEmBrasilia()): MovimentoDeCaixaView {
  return {
    ...(m.sale !== undefined ? { sale_number: m.sale?.number ?? null } : {}),
    id: m.id,
    establishment_id: m.establishment_id,
    bank_account_id: m.bank_account_id,
    direction: m.direction,
    amount: decToNum(m.amount as never) ?? 0,
    origin: m.origin,
    occurred_at: m.occurred_at.toISOString(),
    sale_id: m.sale_id,
    sale_return_id: m.sale_return_id,
    financial_payment_id: m.financial_payment_id,
    cash_transfer_id: m.cash_transfer_id,
    cash_count_id: m.cash_count_id,
    check_id: m.check_id,
    boleto_id: m.boleto_id,
    card_receivable_id: m.card_receivable_id,
    cash_register_id: m.cash_register_id,
    cash_session_id: m.cash_session_id,
    manager_establishment_id: m.manager_establishment_id,
    cash_handover_id: m.cash_handover_id,
    notes: m.notes,
    scheduled: m.occurred_at.getTime() >= fimDeHoje.getTime(),
  };
}

export type ConferenciaView = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  cash_register_id: string | null;
  cash_session_id: string | null;
  kind: "abertura" | "livre" | "encerramento";
  expected: number;
  counted: number;
  difference: number;
  justification: string | null;
  counted_at: string;
  created_by_user_id: string | null;
};

export type ParcelaCartaoView = {
  id: string;
  sale_id: string;
  establishment_id: string;
  bank_account_id: string;
  bank_account_name: string;
  installment: number;
  installments: number;
  gross_amount: number;
  net_amount: number;
  /** Data de calendário (AAAA-MM-DD). */
  expected_on: string;
  /** Quando e quanto cai de fato (Q261): difere do previsto se a parcela foi antecipada. */
  effective_on: string;
  effective_net: number;
  fee_amount: number;
  anticipated: boolean;
  /** Taxas de cartão (Q254): nulos nas parcelas de antes da entrega. */
  acquirer_name: string | null;
  brand: string | null;
  /** `customer_*` é nulo na venda sem cliente. */
  sale_number: number;
  customer_id: string | null;
  customer_name: string | null;
};

export type ChequeView = {
  id: string;
  sale_id: string;
  sale_number: number | null;
  sale_payment_id: string;
  customer_id: string;
  customer_name: string;
  establishment_id: string;
  /** Q354: nulo enquanto o Financeiro não completa. */
  number: string | null;
  /** Q284: em nome de quem é o cheque. */
  holder_name: string;
  bank: string | null;
  /** C22: agência, conta, CPF/CNPJ do emitente (só dígitos) e observação; nulos enquanto o cheque está "A completar". */
  agency: string | null;
  account: string | null;
  holder_document: string | null;
  notes: string | null;
  /** Data de calendário (AAAA-MM-DD); nulo enquanto o cheque está "A completar". */
  good_for: string | null;
  /** "A completar" (C24): na carteira (recebido ou reapresentado) e com qualquer obrigatório faltando. */
  incomplete: boolean;
  amount: number;
  status: string;
  bank_account_id: string | null;
  deposited_at: string | null;
  cleared_at: string | null;
  returned_at: string | null;
  return_reason: string | null;
  /** RF-FIN-025: última devolução temporária e quantas houve. */
  represented_at: string | null;
  represent_count: number;
  /** Repasse (C26): o fornecedor que recebeu o cheque (nulo se a despesa não tinha fornecedor) e quando. */
  supplier_id: string | null;
  supplier_name: string | null;
  passed_at: string | null;
};

/** Um caixa numerado (a gaveta física). */
export type CaixaRegistradoView = {
  id: string;
  establishment_id: string;
  number: number;
  nome: string;
  /** Nulo = o ator não pode ver (Q628, `caixasDoAtor`). */
  saldo: number | null;
  turno_aberto: {
    id: string;
    aberto_por: { id: string; name: string };
    aberto_em: string;
    /** Q325: vendas concluídas do turno por forma, sem a troca. Não é o saldo da gaveta. */
    vendas: { forma: string; valor: number }[];
    /** Nulo = turno de outra pessoa para quem só vê o próprio (Q628). */
    vendas_total: number | null;
  } | null;
};

/** Q325: os três cartões somam juntos. */
const FORMA_NO_TURNO: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  debito: "Cartão",
  credito_vista: "Cartão",
  credito_parcelado: "Cartão",
  cheque: "Cheque",
  boleto: "Boleto",
  fiado: "Fiado",
};
const ORDEM_NO_TURNO = ["Dinheiro", "PIX", "Cartão", "Cheque", "Boleto", "Fiado"];

/** Por turno e forma, em centavos. */
async function vendasDosTurnos(db: TenantPrismaClient, turnoIds: string[]): Promise<Map<string, Map<string, number>>> {
  const porTurno = new Map<string, Map<string, number>>();
  if (turnoIds.length === 0) return porTurno;
  const pagamentos = await db.emporioSalePayment.findMany({
    where: { sale: { cash_session_id: { in: turnoIds }, status: "concluida" }, kind: { not: "troca" } },
    select: { kind: true, amount: true, sale: { select: { cash_session_id: true } } },
  });
  for (const p of pagamentos) {
    const turno = p.sale.cash_session_id as string;
    const forma = FORMA_NO_TURNO[p.kind] ?? p.kind;
    const mapa = porTurno.get(turno) ?? new Map<string, number>();
    mapa.set(forma, (mapa.get(forma) ?? 0) + centavos(decToNum(p.amount) ?? 0));
    porTurno.set(turno, mapa);
  }
  return porTurno;
}

export async function viewsDosCaixas(db: TenantPrismaClient, lojaIds: string[]): Promise<CaixaRegistradoView[]> {
  if (lojaIds.length === 0) return [];
  const caixas = await db.cashRegister.findMany({
    where: { establishment_id: { in: lojaIds } },
    orderBy: [{ establishment_id: "asc" }, { number: "asc" }],
  });
  if (caixas.length === 0) return [];
  const ids = caixas.map((c) => c.id);
  const [linhas, abertos] = await Promise.all([
    db.cashMovement.groupBy({
      by: ["cash_register_id", "direction"],
      where: { cash_register_id: { in: ids } },
      _sum: { amount: true },
    }),
    db.cashSession.findMany({
      where: { open_register_id: { in: ids } },
      select: { id: true, cash_register_id: true, opened_by_user_id: true, opened_at: true },
    }),
  ]);
  const saldo = new Map<string, number>();
  for (const l of linhas) {
    const id = l.cash_register_id as string;
    const v = centavos(decToNum(l._sum.amount) ?? 0);
    saldo.set(id, (saldo.get(id) ?? 0) + (l.direction === "entrada" ? v : -v));
  }
  const nomes = new Map(
    (
      await db.user.findMany({
        where: { id: { in: [...new Set(abertos.map((a) => a.opened_by_user_id))] } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  const turno = new Map(abertos.map((a) => [a.cash_register_id, a]));
  const vendas = await vendasDosTurnos(db, abertos.map((a) => a.id));
  return caixas.map((c) => {
    const t = turno.get(c.id);
    const doTurno = t ? (vendas.get(t.id) ?? new Map<string, number>()) : null;
    const linhas = doTurno
      ? [...doTurno.entries()]
          .filter(([, cent]) => cent !== 0)
          .sort(([a], [b]) => ORDEM_NO_TURNO.indexOf(a) - ORDEM_NO_TURNO.indexOf(b))
      : [];
    return {
      id: c.id,
      establishment_id: c.establishment_id,
      number: c.number,
      nome: `Caixa ${c.number}`,
      saldo: (saldo.get(c.id) ?? 0) / 100,
      turno_aberto: t
        ? {
            id: t.id,
            aberto_por: { id: t.opened_by_user_id, name: nomes.get(t.opened_by_user_id) ?? "" },
            aberto_em: t.opened_at.toISOString(),
            vendas: linhas.map(([forma, cent]) => ({ forma, valor: cent / 100 })),
            vendas_total: linhas.reduce((s, [, cent]) => s + cent, 0) / 100,
          }
        : null,
    };
  });
}

/** Q628: os caixas como o ator vê; com `soOProprioTurno`, saldo e vendas só do turno que ele abriu. */
export async function caixasDoAtor(db: TenantPrismaClient, ator: Ator, lojaIds: string[]): Promise<CaixaRegistradoView[]> {
  const caixas = await viewsDosCaixas(db, lojaIds);
  if (!soOProprioTurno(await papelDoEmporio(db, ator))) return caixas;
  return caixas.map((c) => {
    const t = c.turno_aberto;
    if (t?.aberto_por.id === ator.id) return c;
    return { ...c, saldo: null, turno_aberto: t ? { ...t, vendas: [], vendas_total: null } : null };
  });
}

export type CaixaView = {
  drawers: {
    establishment_id: string;
    name: string;
    /** A soma dos caixas da loja; nulo para quem só vê o próprio turno. */
    balance: number | null;
    last_count: ConferenciaView | null;
    registers: CaixaRegistradoView[];
    /** "Com a gerência"; nulo para quem não é gestor da loja. */
    manager_balance: number | null;
    /** Q695: a sangria e o malote desta loja aguardam quem recebe confirmar. */
    handover_confirmation_required: boolean;
  }[];
  /** `balance` já inclui as parcelas do cartão que caíram; `to_receive` é o que ainda vai cair. */
  accounts: { bank_account_id: string; name: string; balance: number; to_receive: number }[];
  /** Parcelas futuras do cartão; como `accounts`, só para gestor de loja e "dinheiro". */
  card_receivables: ParcelaCartaoView[];
  /** Carteira: recebidos, reapresentados e depositados. */
  checks: ChequeView[];
  movements: MovimentoDeCaixaView[];
  /** Total sob o mesmo filtro; `movements` é só a página. */
  movimentos_total: number;
  movimentos_page: number;
  movimentos_per_page: number;
};

const dia = (d: Date) => d.toISOString().slice(0, 10);

type ConferenciaRow = {
  id: string;
  establishment_id: string;
  cash_register_id: string | null;
  cash_session_id: string | null;
  kind: "abertura" | "livre" | "encerramento";
  expected: unknown;
  counted: unknown;
  difference: unknown;
  justification: string | null;
  counted_at: Date;
  created_by_user_id: string | null;
  establishment: { name: string };
};

function viewDaConferencia(c: ConferenciaRow): ConferenciaView {
  return {
    id: c.id,
    establishment_id: c.establishment_id,
    establishment_name: c.establishment.name,
    cash_register_id: c.cash_register_id,
    cash_session_id: c.cash_session_id,
    kind: c.kind,
    expected: decToNum(c.expected as never) ?? 0,
    counted: decToNum(c.counted as never) ?? 0,
    difference: decToNum(c.difference as never) ?? 0,
    justification: c.justification,
    counted_at: c.counted_at.toISOString(),
    created_by_user_id: c.created_by_user_id,
  };
}

type ChequeRow = {
  id: string;
  sale_id: string | null;
  sale_payment_id: string | null;
  customer_id: string | null;
  establishment_id: string;
  number: string | null;
  holder_name: string;
  bank: string | null;
  agency: string | null;
  account: string | null;
  holder_document: string | null;
  notes: string | null;
  good_for: Date | null;
  amount: unknown;
  status: string;
  bank_account_id: string | null;
  deposited_at: Date | null;
  cleared_at: Date | null;
  returned_at: Date | null;
  return_reason: string | null;
  represented_at: Date | null;
  represent_count: number;
  supplier_id: string | null;
  passed_at: Date | null;
  customer: { name: string } | null;
  sale?: { number: number } | null;
  supplier?: { name: string } | null;
};

function viewDoCheque(c: ChequeRow): ChequeView {
  return {
    id: c.id,
    sale_id: c.sale_id ?? "",
    sale_number: c.sale?.number ?? null,
    sale_payment_id: c.sale_payment_id ?? "",
    customer_id: c.customer_id ?? "",
    customer_name: c.customer?.name ?? "",
    establishment_id: c.establishment_id,
    number: c.number,
    holder_name: c.holder_name,
    bank: c.bank,
    agency: c.agency,
    account: c.account,
    holder_document: c.holder_document,
    notes: c.notes,
    good_for: c.good_for ? dia(c.good_for) : null,
    incomplete: chequeIncompleto(c),
    amount: decToNum(c.amount as never) ?? 0,
    status: c.status,
    bank_account_id: c.bank_account_id,
    deposited_at: isoOrNull(c.deposited_at),
    cleared_at: isoOrNull(c.cleared_at),
    returned_at: isoOrNull(c.returned_at),
    return_reason: c.return_reason,
    represented_at: isoOrNull(c.represented_at),
    represent_count: c.represent_count,
    supplier_id: c.supplier_id,
    supplier_name: c.supplier?.name ?? null,
    passed_at: isoOrNull(c.passed_at),
  };
}

const COM_NOMES = { customer: { select: { name: true } }, sale: { select: { number: true } }, supplier: { select: { name: true } } } as const;

export async function lerCaixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: {
    establishment_id?: string;
    bank_account_id?: string;
    limit?: number;
    /** Só os movimentos paginam. Sem `mov_page` nem `mov_per_page`, vale `limit` (padrão 100). */
    mov_page?: number;
    mov_per_page?: number;
    mov_order?: "asc" | "desc";
    /** C29: só lojas e contas da empresa. */
    company_id?: string;
  } = {},
): Promise<ActionResult<CaixaView>> {
  const semFiscal = await recusarFiscal(db, ator, "o caixa");
  if (semFiscal) return semFiscal;
  const modoPaginado = opts.mov_page !== undefined || opts.mov_per_page !== undefined;
  const pg = lerPagina(
    { page: opts.mov_page, per_page: opts.mov_per_page, order: opts.mov_order, limit: modoPaginado ? undefined : (opts.limit && opts.limit > 0 ? opts.limit : 100) },
    "movimentos",
    { page: "mov_page", per_page: "mov_per_page", order: "mov_order" },
  );
  if (!pg.ok) return pg;
  const rec = await recorteDaEmpresa(db, opts.company_id);
  if (!rec.ok) return rec;
  const recorteEmpresa = rec.data;
  const visiveis = cruzarLojas(await lojasDoAtor(db, ator), recorteEmpresa ? recorteEmpresa.lojas : null);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const papel = await papelDoEmporio(db, ator);
  const soProprio = soOProprioTurno(papel);
  const veContas = pode(papel, "gestor_da_loja") || pode(papel, "dinheiro");
  if (opts.bank_account_id && !veContas) return recusaDe("gestor_da_loja", "ver uma conta bancária");
  if (opts.bank_account_id && recorteEmpresa && !recorteEmpresa.contas.has(opts.bank_account_id)) {
    return fail("NOT_FOUND", "Conta não encontrada.", 404, "bank_account_id");
  }
  const contasDaEmpresa = recorteEmpresa ? { id: { in: [...recorteEmpresa.contas] } } : {};

  const lojas = await db.establishment.findMany({
    where: { archived_at: null, ...(visiveis ? { id: { in: [...visiveis] } } : {}) },
    select: { id: true, name: true, handover_confirmation_required: true },
    orderBy: { name: "asc" },
  });
  const linhas = await db.cashMovement.groupBy({
    by: ["establishment_id", "direction"],
    where: { establishment_id: { in: lojas.map((l) => l.id) } },
    _sum: { amount: true },
  });
  const saldoLoja = new Map<string, number>();
  for (const l of linhas) {
    const id = l.establishment_id as string;
    const v = centavos(decToNum(l._sum.amount) ?? 0);
    saldoLoja.set(id, (saldoLoja.get(id) ?? 0) + (l.direction === "entrada" ? v : -v));
  }

  const conferencias = await db.cashCount.findMany({
    where: { establishment_id: { in: lojas.map((l) => l.id) } },
    include: { establishment: { select: { name: true } } },
    orderBy: [{ counted_at: "desc" }, { created_at: "desc" }],
  });
  const ultimaConferencia = new Map<string, ConferenciaView>();
  for (const c of conferencias) {
    if (!ultimaConferencia.has(c.establishment_id)) ultimaConferencia.set(c.establishment_id, viewDaConferencia(c));
  }
  const caixas = await caixasDoAtor(db, ator, lojas.map((l) => l.id));
  const gerenciadas = lojas.filter((l) => pode(papel, "gestor_da_loja", l.id)).map((l) => l.id);
  const saldoGerencia = new Map<string, number>();
  for (const id of gerenciadas) saldoGerencia.set(id, await saldoDaGerencia(db, id));

  let contas: CaixaView["accounts"] = [];
  let parcelas: ParcelaCartaoView[] = [];
  if (veContas) {
    // Q697: com loja, só as contas que valem para ela.
    const todas = await viewsDasContas(db, {
      archived_at: null,
      ...contasDaEmpresa,
      ...(opts.establishment_id ? contaValeNaLojaWhere(opts.establishment_id) : {}),
    });
    const todasFuturas = await db.cardReceivable.findMany({
      where: {
        canceled_at: null,
        effective_on: { gt: hojeEmBrasilia() },
        ...(recorteEmpresa ? { bank_account_id: { in: [...recorteEmpresa.contas] } } : {}),
      },
      include: {
        bank_account: { select: { name: true } },
        acquirer: { select: { name: true } },
        sale: { select: { number: true, customer_id: true, customer: { select: { name: true } } } },
      },
      orderBy: [{ effective_on: "asc" }, { installment: "asc" }],
    });
    parcelas = todasFuturas
      .filter(
        (f) =>
          (!opts.establishment_id || f.establishment_id === opts.establishment_id) &&
          (!opts.bank_account_id || f.bank_account_id === opts.bank_account_id),
      )
      .map((f) => ({
        id: f.id,
        sale_id: f.sale_id,
        establishment_id: f.establishment_id,
        bank_account_id: f.bank_account_id,
        bank_account_name: f.bank_account.name,
        installment: f.installment,
        installments: f.installments,
        gross_amount: decToNum(f.gross_amount) ?? 0,
        net_amount: decToNum(f.net_amount) ?? 0,
        expected_on: dia(f.expected_on),
        effective_on: dia(f.effective_on),
        effective_net: decToNum(f.effective_net) ?? 0,
        fee_amount: decToNum(f.fee_amount) ?? 0,
        anticipated: f.anticipation_id !== null,
        acquirer_name: f.acquirer?.name ?? null,
        brand: f.brand,
        sale_number: f.sale.number,
        customer_id: f.sale.customer_id,
        customer_name: f.sale.customer?.name ?? null,
      }));
    const aReceber = new Map<string, number>();
    for (const f of todasFuturas) {
      aReceber.set(f.bank_account_id, (aReceber.get(f.bank_account_id) ?? 0) + centavos(decToNum(f.effective_net) ?? 0));
    }
    contas = todas.map((c) => ({
      bank_account_id: c.id,
      name: c.name,
      balance: c.balance,
      to_receive: (aReceber.get(c.id) ?? 0) / 100,
    }));
  }

  const carteira = await db.emporioCheck.findMany({
    where: {
      status: { in: ["recebido", "reapresentado", "depositado"] },
      establishment_id: opts.establishment_id ? opts.establishment_id : { in: lojas.map((l) => l.id) },
    },
    include: COM_NOMES,
    // A ordem final vem de ordenarCarteira (Q369): sem bom para no topo, depois os sem número ou banco.
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });

  const lojaIds = opts.establishment_id ? [opts.establishment_id] : lojas.map((l) => l.id);
  const daGerencia = gerenciadas.filter((id) => lojaIds.includes(id));
  const gaveta = daGerencia.length > 0
    ? [{ establishment_id: { in: lojaIds } }, { manager_establishment_id: { in: daGerencia } }]
    : [{ establishment_id: { in: lojaIds } }];
  // Q697: com loja, os movimentos trazem também os das contas marcadas só para ela.
  const soDaLoja =
    veContas && opts.establishment_id
      ? [...(await contasSoDaLoja(db, opts.establishment_id))].filter((c) => !recorteEmpresa || recorteEmpresa.contas.has(c))
      : [];
  // Q628: os movimentos do turno aberto por ele; sem turno, a lista fica vazia.
  const meusTurnos = soProprio
    ? await db.cashSession.findMany({
        where: { opened_by_user_id: ator.id, open_register_id: { not: null }, establishment_id: { in: lojaIds } },
        select: { id: true },
      })
    : null;
  const onde = meusTurnos
    ? { cash_session_id: { in: meusTurnos.map((t) => t.id) } }
    : opts.bank_account_id
      ? { bank_account_id: opts.bank_account_id }
      : {
          OR:
            veContas && !opts.establishment_id
              ? [...gaveta, { bank_account_id: recorteEmpresa ? { in: [...recorteEmpresa.contas] } : { not: null } }]
              : soDaLoja.length > 0
                ? [...gaveta, { bank_account_id: { in: soDaLoja } }]
                : gaveta,
        };
  const movimentosTotal = await db.cashMovement.count({ where: onde });
  const recorte = recortar(movimentosTotal, pg.data);
  const movs = await db.cashMovement.findMany({
    where: onde,
    include: { sale: { select: { number: true } } },
    orderBy: [{ occurred_at: pg.data.order }, { created_at: pg.data.order }, { id: pg.data.order }],
    skip: recorte.skip,
    take: recorte.take,
  });

  return ok({
    drawers: lojas.map((l) => ({
      establishment_id: l.id,
      name: l.name,
      balance: soProprio ? null : (saldoLoja.get(l.id) ?? 0) / 100,
      last_count: soProprio ? null : (ultimaConferencia.get(l.id) ?? null),
      registers: caixas.filter((c) => c.establishment_id === l.id),
      manager_balance: saldoGerencia.has(l.id) ? (saldoGerencia.get(l.id) as number) / 100 : null,
      handover_confirmation_required: l.handover_confirmation_required,
    })),
    accounts: contas,
    card_receivables: parcelas,
    checks: ordenarCarteira(carteira).map(viewDoCheque),
    movements: ((fimDeHoje) => movs.map((m) => viewDoMovimento(m, fimDeHoje)))(fimDeHojeEmBrasilia()),
    movimentos_total: movimentosTotal,
    movimentos_page: recorte.page,
    movimentos_per_page: pg.data.porPagina,
  });
}

const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Saldo inicial, uma vez por caixa, gerência ou conta. `establishment_id` sozinho vale como o Caixa 1 da loja. */
export async function saldoInicialCaixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: {
    establishment_id?: string | null;
    cash_register_id?: string | null;
    manager_establishment_id?: string | null;
    bank_account_id?: string | null;
    amount: number;
    occurred_at?: Date | null;
  },
): Promise<ActionResult<MovimentoDeCaixaView>> {
  const pedidoCaixa = texto(input?.cash_register_id);
  const pedidoLoja = texto(input?.establishment_id);
  const pedidoGerencia = texto(input?.manager_establishment_id);
  const pedidoConta = texto(input?.bank_account_id);
  const lugares = [pedidoCaixa ?? pedidoLoja, pedidoGerencia, pedidoConta].filter((x) => x !== null).length;
  if (lugares !== 1 || (pedidoCaixa && pedidoLoja)) {
    return fail("VALIDATION_ERROR", "Informe o caixa, a gerência OU a conta que recebe o saldo inicial.", 422, "cash_register_id");
  }
  if (!numero(input.amount) || centavos(input.amount) <= 0) {
    return fail("VALIDATION_ERROR", "O saldo inicial deve ser maior que zero.", 422, "amount");
  }
  const quando = input.occurred_at == null ? new Date() : input.occurred_at;
  if (!dataValida(quando)) return fail("VALIDATION_ERROR", "Informe uma data válida.", 422, "occurred_at");
  if (quando.getTime() >= fimDeHojeEmBrasilia().getTime()) return fail("VALIDATION_ERROR", "A data não pode ser futura.", 422, "occurred_at");

  let lojaId: string | null = null;
  let caixaId: string | null = null;
  let gerenciaId: string | null = null;
  let contaId: string | null = null;
  let numeroDoCaixa = 1;
  if (pedidoCaixa || pedidoLoja) {
    // Só o Gestor: quem opera o caixa põe troco pelo reforço da gerência, nunca dinheiro do nada.
    const neg = await exigir(db, ator, "gestor_da_loja", "informar o saldo inicial do caixa");
    if (neg) return neg;
    const caixa = pedidoCaixa
      ? await db.cashRegister.findFirst({ where: { id: pedidoCaixa }, select: { id: true, establishment_id: true, number: true } })
      : await db.cashRegister.findFirst({ where: { establishment_id: pedidoLoja as string, number: 1 }, select: { id: true, establishment_id: true, number: true } });
    if (pedidoCaixa && !caixa) return NAO_ACHADO("Caixa", "cash_register_id");
    const loja = await acharLojaParaEscrita(db, ator, caixa?.establishment_id ?? pedidoLoja);
    if (!loja.ok) return loja;
    if (!caixa) return NAO_ACHADO("Caixa", "cash_register_id");
    const negLoja = await exigir(db, ator, "gestor_da_loja", "informar o saldo inicial do caixa", loja.data.id);
    if (negLoja) return negLoja;
    lojaId = loja.data.id;
    caixaId = caixa.id;
    numeroDoCaixa = caixa.number;
  } else if (pedidoGerencia) {
    const loja = await acharLojaParaEscrita(db, ator, pedidoGerencia);
    if (!loja.ok) return fail(loja.code, loja.message, loja.status, "manager_establishment_id");
    const neg = await exigir(db, ator, "gestor_da_loja", "informar o saldo inicial da gerência", loja.data.id);
    if (neg) return neg;
    gerenciaId = loja.data.id;
  } else {
    const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "informar o saldo inicial de uma conta bancária");
    if (neg) return neg;
    const conta = await db.bankAccount.findFirst({
      where: { id: String(input.bank_account_id) },
      select: { id: true, archived_at: true },
    });
    if (!conta) return NAO_ACHADO("Conta", "bank_account_id");
    if (conta.archived_at) return fail("VALIDATION_ERROR", "Essa conta está arquivada.", 422, "bank_account_id");
    contaId = conta.id;
  }

  try {
    const m = await runSerializableTenantTransaction(db, async (tx) => {
      const ja = await tx.cashMovement.findFirst({
        where: {
          origin: "implantacao",
          ...(caixaId
            ? { cash_register_id: caixaId }
            : gerenciaId
              ? { manager_establishment_id: gerenciaId }
              : { bank_account_id: contaId }),
        },
        select: { id: true },
      });
      const campo = caixaId ? (pedidoCaixa ? "cash_register_id" : "establishment_id") : gerenciaId ? "manager_establishment_id" : "bank_account_id";
      if (ja) {
        throw new RecusaCaixa(
          fail("OPENING_ALREADY_DONE", "O saldo inicial já foi lançado. Para corrigir, lance a diferença como movimento.", 409, campo),
        );
      }
      // Depois do primeiro turno, o saldo do caixa é o que as contagens disseram: o troco novo entra pelo reforço.
      if (caixaId && (await tx.cashSession.findFirst({ where: { cash_register_id: caixaId }, select: { id: true } }))) {
        throw new RecusaCaixa(
          fail(
            "OPENING_ALREADY_DONE",
            "Este caixa já teve turno: o troco entra pelo reforço da gerência na abertura.",
            409,
            campo,
          ),
        );
      }
      // C107: o saldo inicial entra na data informada; a empresa é a da loja (caixa ou gerência) ou a da conta.
      const fechado = await guardaDoPeriodo(tx, [
        {
          companyId: contaId ? await empresaDaConta(tx, contaId) : await empresaDaLoja(tx, (lojaId ?? gerenciaId) as string),
          data: quando,
          tipo: "financeiro",
          field: "occurred_at",
        },
      ]);
      if (!fechado.ok) throw new RecusaCaixa(fechado);
      const mov = await tx.cashMovement.create({
        data: scoped({
          establishment_id: lojaId,
          cash_register_id: caixaId,
          manager_establishment_id: gerenciaId,
          bank_account_id: contaId,
          direction: "entrada" as const,
          amount: arred2(input.amount),
          origin: "implantacao" as const,
          occurred_at: quando,
          notes: "Saldo inicial",
          created_by_user_id: ator.id,
        }),
      });
      const nomeDaLoja = async (id: string) => (await tx.establishment.findFirst({ where: { id }, select: { name: true } }))?.name ?? "loja";
      const valor = dinheiro(arred2(input.amount));
      await registrarNoHistorico(tx, ator, {
        action: "caixa.saldo_inicial",
        establishment_id: lojaId ?? gerenciaId,
        target_type: "caixa",
        target_id: mov.id,
        summary: lojaId
          ? `Informou ${valor} de saldo inicial no Caixa ${numeroDoCaixa} da ${await nomeDaLoja(lojaId)}`
          : gerenciaId
            ? `Informou ${valor} de saldo inicial com a gerência da ${await nomeDaLoja(gerenciaId)}`
            : `Informou ${valor} de saldo inicial na conta ${(await tx.bankAccount.findFirst({ where: { id: contaId as string }, select: { name: true } }))?.name ?? ""}`.trim(),
      });
      return mov;
    });
    return ok(viewDoMovimento(m));
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Taxas de cartão, formato antigo (Q89): só cenários e suítes; tela e rota usam emporio-cartoes.ts.
// A regra antiga é a linha `qualquer` da faixa padrão da adquirente "Maquininha".
// ---------------------------------------------------------------------------

const FORMAS_DE_CARTAO = ["debito", "credito_vista", "credito_parcelado"] as const;
type FormaDeCartao = (typeof FORMAS_DE_CARTAO)[number];

const faixaPadrao = (kind: FormaDeCartao) => ({
  installments_from: kind === "credito_parcelado" ? 2 : 1,
  installments_to: kind === "credito_parcelado" ? 12 : 1,
});

const ADQUIRENTE_PADRAO = "Maquininha";

export type RegraCartaoView = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  kind: FormaDeCartao;
  fee_pct: number;
  days: number;
  bank_account_id: string;
  /** Nulo para quem não é gestor de loja nem "dinheiro". */
  bank_account_name: string | null;
};

function viewDaRegra(t: TaxaView, nomeDaLoja: string): RegraCartaoView {
  return {
    id: t.id,
    establishment_id: t.establishment_id,
    establishment_name: nomeDaLoja,
    kind: t.kind,
    fee_pct: t.fee_pct,
    days: t.days,
    bank_account_id: t.bank_account_id,
    bank_account_name: t.bank_account_name,
  };
}

const ehDaRegraAntiga = (t: TaxaView) => {
  const f = faixaPadrao(t.kind);
  return (
    t.acquirer_name.toLowerCase() === ADQUIRENTE_PADRAO.toLowerCase() &&
    t.brand === "qualquer" &&
    t.installments_from === f.installments_from &&
    t.installments_to === f.installments_to
  );
};

/** @deprecated */
export async function listarRegrasCartaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string } = {},
): Promise<ActionResult<RegraCartaoView[]>> {
  const res = await listarTaxasAction(db, ator, {
    establishment_id: opts?.establishment_id,
    vigentes_em: hojeEmBrasilia(),
  });
  if (!res.ok) return res;
  const linhas = res.data.filter(ehDaRegraAntiga);
  const lojas = await db.establishment.findMany({
    where: { id: { in: [...new Set(linhas.map((l) => l.establishment_id))] } },
    select: { id: true, name: true },
  });
  const nomes = new Map(lojas.map((l) => [l.id, l.name]));
  return ok(linhas.map((l) => viewDaRegra(l, nomes.get(l.establishment_id) ?? "")));
}

export type DefinirRegraCartaoInput = {
  establishment_id: string;
  kind: string;
  fee_pct: number;
  days: number;
  bank_account_id: string;
};

/** @deprecated Muda no lugar; se alguma venda já copiou a linha, abre nova vigência desde hoje. */
export async function definirRegraCartaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: DefinirRegraCartaoInput,
): Promise<ActionResult<RegraCartaoView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "definir a regra de cartão");
  if (neg) return neg;
  semEfeitoNoPeriodo("regra de cartão (taxa e prazo) vale para vendas futuras; nada do passado muda");
  const loja = await acharLojaParaEscrita(db, ator, input?.establishment_id);
  if (!loja.ok) return loja;
  if (!(FORMAS_DE_CARTAO as readonly unknown[]).includes(input.kind)) {
    return fail("VALIDATION_ERROR", "Escolha a forma: débito, crédito à vista ou crédito parcelado.", 422, "kind");
  }
  const kind = input.kind as FormaDeCartao;
  const faixa = faixaPadrao(kind);
  const conta = await db.bankAccount.findFirst({
    where: { id: typeof input.bank_account_id === "string" ? input.bank_account_id : "" },
    select: { archived_at: true },
  });
  if (!conta || conta.archived_at) {
    return fail("VALIDATION_ERROR", "Escolha uma conta bancária ativa para receber o cartão.", 422, "bank_account_id");
  }

  const adq = await garantirAdquirenteMaquininha(db, ator);
  const hoje = hojeEmBrasilia();
  const existentes = await listarTaxasAction(db, ator, {
    establishment_id: loja.data.id,
    acquirer_id: adq.id,
    vigentes_em: hoje,
  });
  if (!existentes.ok) return existentes;
  const atual = existentes.data.find((t) => t.kind === kind && ehDaRegraAntiga(t));

  let res: ActionResult<TaxaView>;
  if (!atual) {
    res = await criarTaxaAction(db, ator, {
      establishment_id: loja.data.id,
      acquirer_id: adq.id,
      brand: "qualquer",
      kind,
      ...faixa,
      fee_pct: input.fee_pct,
      days: input.days,
      bank_account_id: input.bank_account_id,
      valid_from: new Date(`${VIGENCIA_DESDE_SEMPRE}T00:00:00.000Z`),
    });
  } else if (!atual.in_use) {
    res = await editarTaxaAction(db, ator, atual.id, {
      fee_pct: input.fee_pct,
      days: input.days,
      bank_account_id: input.bank_account_id,
    });
  } else {
    res = await novaVigenciaAction(db, ator, atual.id, {
      valid_from: hoje,
      fee_pct: input.fee_pct,
      days: input.days,
      bank_account_id: input.bank_account_id,
    });
  }
  if (!res.ok) return res;
  await registrarNoHistorico(db, ator, {
    action: "cartao.regra",
    establishment_id: loja.data.id,
    target_type: "taxa_cartao",
    target_id: res.data.id,
    summary: `Definiu a regra de cartão (formato antigo) de ${kind} na ${loja.data.name}: taxa de ${res.data.fee_pct.toLocaleString("pt-BR")}% em ${res.data.days} dias`,
  });
  return ok(viewDaRegra(res.data, loja.data.name));
}

/** @deprecated Linha em uso é encerrada, não apagada. */
export async function removerRegraCartaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<{ id: string }>> {
  semEfeitoNoPeriodo("encerra ou remove uma regra de cartão: configuração, sem dinheiro");
  let res = await removerTaxaAction(db, ator, id);
  if (!res.ok && res.code === "RATE_IN_USE") res = await removerTaxaAction(db, ator, id, { encerrar: true });
  if (!res.ok) return res;
  await registrarNoHistorico(db, ator, {
    action: "cartao.regra_remover",
    target_type: "taxa_cartao",
    target_id: res.data.id,
    summary: res.data.encerrada ? "Encerrou a regra de cartão (formato antigo)" : "Removeu a regra de cartão (formato antigo)",
  });
  return ok({ id: res.data.id });
}

async function lojaVisivel(db: TenantPrismaClient, ator: Ator, lojaId: string): Promise<boolean> {
  const v = await lojasDoAtor(db, ator);
  return !v || v.has(lojaId);
}

// ---------------------------------------------------------------------------
// Cheques (F3b, Q91)
// ---------------------------------------------------------------------------

const FORA_DE_ORDEM = (status: string) =>
  fail("CHECK_STATUS", `Esse cheque está ${NOME_DO_STATUS[status] ?? status} e não pode seguir para essa etapa.`, 409);

/** "cheque 123", ou "cheque sem número" enquanto o número não foi completado (Q354). */
const nomeDoCheque = (numero: string | null) => (numero ? `cheque ${numero}` : "cheque sem número");

const FORA_DA_CARTEIRA = (status: string) =>
  fail(
    "CHEQUE_FORA_DA_CARTEIRA",
    `Esse cheque está ${NOME_DO_STATUS[status] ?? status}: só dá para completar ou corrigir cheque recebido ou reapresentado.`,
    409,
  );

const STATUS_DE_CHEQUE = ["recebido", "reapresentado", "depositado", "compensado", "repassado", "devolvido", "devolvido_ao_cliente"] as const;

export async function listarChequesAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; customer_id?: string; status?: string; lojas?: Set<string> | null } = {},
): Promise<ActionResult<ChequeView[]>> {
  const semFiscal = await recusarFiscal(db, ator, "os cheques");
  if (semFiscal) return semFiscal;
  const visiveis = cruzarLojas(await lojasDoAtor(db, ator), opts.lojas ?? null);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  if (opts.status && !(STATUS_DE_CHEQUE as readonly string[]).includes(opts.status)) {
    return fail("VALIDATION_ERROR", "Escolha uma situação de cheque válida.", 422, "status");
  }
  const cheques = await db.emporioCheck.findMany({
    where: {
      ...(opts.establishment_id ? { establishment_id: opts.establishment_id } : filtroDeLojas(visiveis)),
      ...(opts.customer_id ? { customer_id: opts.customer_id } : {}),
      ...(opts.status ? { status: opts.status as (typeof STATUS_DE_CHEQUE)[number] } : {}),
    },
    include: COM_NOMES,
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
  return ok(ordenarCarteira(cheques).map(viewDoCheque));
}

async function acharCheque(db: TenantPrismaClient, ator: Ator, id: string) {
  const c = await db.emporioCheck.findFirst({ where: { id } });
  if (!c || !(await lojaVisivel(db, ator, c.establishment_id))) return null;
  return c;
}

async function chequePorId(db: TenantPrismaClient, id: string): Promise<ActionResult<ChequeView>> {
  const c = await db.emporioCheck.findFirst({ where: { id }, include: COM_NOMES });
  return c ? ok(viewDoCheque(c)) : NAO_ACHADO("Cheque");
}

/** Depositar: `recebido` (ou `reapresentado`, depois da devolução temporária) para `depositado`, escolhendo a conta. */
export async function depositarChequeAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { bank_account_id: string; deposited_on?: string | Date | null },
): Promise<ActionResult<ChequeView>> {
  // Depósito não mexe na gaveta nem pede turno: o Financeiro também deposita.
  const neg = await exigirUma(db, ator, ["chave:depositar_cheque", "dinheiro"], "depositar cheque");
  if (neg) return neg;
  const cheque = await acharCheque(db, ator, id);
  if (!cheque) return NAO_ACHADO("Cheque");
  if (cheque.status !== "recebido" && cheque.status !== "reapresentado") return FORA_DE_ORDEM(cheque.status);
  const faltando = campoFaltante(cheque);
  if (faltando !== null) {
    return fail("CHEQUE_INCOMPLETO", `Complete ${ROTULO_DO_CAMPO[faltando]} do cheque antes de depositar.`, 409, faltando);
  }
  const conta =
    typeof input?.bank_account_id === "string" && input.bank_account_id
      ? await db.bankAccount.findFirst({ where: { id: input.bank_account_id }, select: { id: true, archived_at: true } })
      : null;
  if (!conta || conta.archived_at) {
    return fail("VALIDATION_ERROR", "Escolha a conta bancária onde o cheque foi depositado.", 422, "bank_account_id");
  }
  const data = await lerDataDaBaixaDoAtor(db, ator, input.deposited_on, "deposited_on");
  if (!data.ok) return data;
  try {
    await db.$transaction(async (tx) => {
      // C107: mês fechado da empresa da conta recusa.
      const txGuarda = tx as unknown as TenantTransactionClient;
      const fechado = await guardaDoPeriodo(txGuarda, [{ companyId: await empresaDaConta(txGuarda, conta.id), data: data.data.instante(new Date()), tipo: "financeiro", field: "deposited_on" }]);
      if (!fechado.ok) throw new RecusaCaixa(fechado);
      const r = await tx.emporioCheck.updateMany({
        where: { id, status: { in: ["recebido", "reapresentado"] } },
        data: { status: "depositado", bank_account_id: conta.id, deposited_at: data.data.instante(new Date()), updated_by_user_id: ator.id },
      });
      if (r.count === 0) throw new RecusaCaixa(FORA_DE_ORDEM("depositado"));
      await registrarNoHistorico(tx, ator, {
        action: "cheque.depositar",
        establishment_id: cheque.establishment_id,
        target_type: "cheque",
        target_id: id,
        summary: `Depositou o ${nomeDoCheque(cheque.number)} de ${dinheiro(decToNum(cheque.amount) ?? 0)}${data.data.sufixo}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) {
      if (err.recusa.ok === false && err.recusa.code === "PERIODO_FECHADO") return err.recusa;
      return FORA_DE_ORDEM((await acharCheque(db, ator, id))?.status ?? "recebido");
    }
    throw err;
  }
  return chequePorId(db, id);
}

const NAO_APAGA = "Não dá para apagar: troque por outro valor.";

/** Completa ou corrige (Q354, Q355, C22). Não apaga o que já tem (só a observação pode sair). */
export async function completarChequeAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: {
    number?: string | null;
    bank?: string | null;
    good_for?: Date | null;
    holder_name?: string | null;
    agency?: string | null;
    account?: string | null;
    holder_document?: string | null;
    notes?: string | null;
  },
): Promise<ActionResult<ChequeView>> {
  const achado = await db.emporioCheck.findFirst({ where: { id }, select: { establishment_id: true } });
  if (!achado) return NAO_ACHADO("Cheque");
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "completar o cheque", achado.establishment_id);
  if (neg) return neg;
  semEfeitoNoPeriodo("completa os dados do cheque (número, banco, emitente, bom para): nenhum dinheiro se move");

  const dado = input ?? {};
  const informou = (v: unknown) => v !== undefined;
  if (![dado.number, dado.bank, dado.good_for, dado.holder_name, dado.agency, dado.account, dado.holder_document, dado.notes].some(informou)) {
    return fail("VALIDATION_ERROR", "Informe ao menos um dado do cheque.", 422, "number");
  }
  const limpo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  const numero = limpo(dado.number);
  const banco = limpo(dado.bank);
  const titular = limpo(dado.holder_name);
  if (informou(dado.holder_name) && titular === null) return fail("VALIDATION_ERROR", NAO_APAGA, 422, "holder_name");
  if (numero !== null && numero.length > 30) {
    return fail("VALIDATION_ERROR", "O número do cheque aceita até 30 caracteres.", 422, "number");
  }
  if (banco !== null && banco.length > 60) {
    return fail("VALIDATION_ERROR", "O banco do cheque aceita até 60 caracteres.", 422, "bank");
  }
  if (titular !== null && titular.length > 120) {
    return fail("VALIDATION_ERROR", "O nome do titular do cheque aceita até 120 letras.", 422, "holder_name");
  }
  const emitente = lerCamposDoEmitente(dado);
  if (!emitente.ok) return fail("VALIDATION_ERROR", emitente.message, 422, emitente.field);
  const { agency: agencia, account: conta, notes: observacao, holder_document: documento } = emitente;
  const dataInformada = dado.good_for !== null && dado.good_for !== undefined;
  if (dataInformada && !(dado.good_for instanceof Date && !Number.isNaN(dado.good_for.getTime()))) {
    return fail("VALIDATION_ERROR", "Informe uma data válida.", 422, "good_for");
  }

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const c = await tx.emporioCheck.findFirst({ where: { id } });
      if (!c) throw new RecusaCaixa(NAO_ACHADO("Cheque"));
      if (c.status !== "recebido" && c.status !== "reapresentado") throw new RecusaCaixa(FORA_DA_CARTEIRA(c.status));
      // Esvaziar o que já tem é recusado; esvaziar o que falta é só não completar.
      const apagaIndevido: [string, unknown, string | null, string | null][] = [
        ["number", dado.number, numero, c.number],
        ["bank", dado.bank, banco, c.bank],
        ["agency", dado.agency, agencia, c.agency],
        ["account", dado.account, conta, c.account],
        ["holder_document", dado.holder_document, documento, c.holder_document],
      ];
      for (const [campo, bruto, limpoNovo, atual] of apagaIndevido) {
        if (informou(bruto) && limpoNovo === null && atual !== null) {
          throw new RecusaCaixa(fail("VALIDATION_ERROR", NAO_APAGA, 422, campo));
        }
      }
      if (informou(dado.good_for) && !dataInformada && c.good_for !== null) {
        throw new RecusaCaixa(fail("VALIDATION_ERROR", NAO_APAGA, 422, "good_for"));
      }
      const algumDado = [numero, banco, titular, agencia, conta, documento].some((v) => v !== null) || dataInformada || informou(dado.notes);
      if (!algumDado) {
        throw new RecusaCaixa(fail("VALIDATION_ERROR", "Informe ao menos um dado do cheque.", 422, "number"));
      }

      const novo = {
        number: numero ?? c.number,
        bank: banco ?? c.bank,
        good_for: dataInformada ? (dado.good_for as Date) : c.good_for,
        holder_name: titular ?? c.holder_name,
        agency: agencia ?? c.agency,
        account: conta ?? c.account,
        holder_document: documento ?? c.holder_document,
        notes: informou(dado.notes) ? observacao : c.notes,
      };
      type Foto = {
        number: string | null;
        bank: string | null;
        good_for: Date | null;
        holder_name: string;
        agency: string | null;
        account: string | null;
        holder_document: string | null;
        notes: string | null;
      };
      const foto = (o: Foto) => ({
        number: o.number,
        bank: o.bank,
        good_for: o.good_for ? dia(o.good_for) : null,
        holder_name: o.holder_name,
        agency: o.agency,
        account: o.account,
        holder_document: o.holder_document,
        notes: o.notes,
      });
      const mudancas = diferencas(
        foto(c),
        foto(novo),
        {
          number: "Número",
          bank: "Banco",
          agency: "Agência",
          account: "Conta",
          good_for: "Bom para",
          holder_name: "Em nome de",
          holder_document: "CPF ou CNPJ do emitente",
          notes: "Observação",
        },
      );
      const r = await tx.emporioCheck.updateMany({
        where: { id, status: c.status },
        data: { ...novo, updated_by_user_id: ator.id },
      });
      if (r.count === 0) throw new RecusaCaixa(FORA_DA_CARTEIRA("depositado"));
      if (mudancas.length === 0) return;
      const eraIncompleto = chequeIncompleto(c);
      await registrarNoHistorico(tx, ator, {
        action: "cheque.completar",
        establishment_id: c.establishment_id,
        target_type: "cheque",
        target_id: id,
        summary: `${eraIncompleto ? "Completou" : "Corrigiu"} o ${nomeDoCheque(novo.number)} de ${dinheiro(decToNum(c.amount) ?? 0)}`,
        changes: mudancas,
      });
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) {
      // O status pode ter mudado entre a leitura e a gravação: diga o de agora.
      if (err.recusa.ok === false && err.recusa.code === "CHEQUE_FORA_DA_CARTEIRA") {
        const agora = await db.emporioCheck.findFirst({ where: { id }, select: { status: true } });
        if (agora) return FORA_DA_CARTEIRA(agora.status);
      }
      return err.recusa;
    }
    throw err;
  }
  return chequePorId(db, id);
}

/** Compensou: `depositado` para `compensado`, e o dinheiro entra na conta do depósito. */
export async function compensarChequeAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input?: { cleared_on?: string | Date | null },
): Promise<ActionResult<ChequeView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "marcar o cheque como compensado");
  if (neg) return neg;
  const cheque = await acharCheque(db, ator, id);
  if (!cheque) return NAO_ACHADO("Cheque");
  if (cheque.status !== "depositado" || !cheque.bank_account_id) return FORA_DE_ORDEM(cheque.status);
  const data = await lerDataDaBaixaDoAtor(db, ator, input?.cleared_on, "cleared_on");
  if (!data.ok) return data;
  if (cheque.deposited_at) {
    const diaDoDeposito = hojeEmBrasilia(cheque.deposited_at);
    if (data.data.dia.getTime() < diaDoDeposito.getTime()) {
      return fail("VALIDATION_ERROR", `A compensação não pode ser antes do depósito (${dataBr(diaDoDeposito.toISOString())}).`, 422, "cleared_on");
    }
  }
  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const agora = data.data.instante(new Date());
      // C107: mês fechado da empresa da conta recusa.
      const fechado = await guardaDoPeriodo(tx, [{ companyId: await empresaDaConta(tx, cheque.bank_account_id as string), data: agora, tipo: "financeiro", field: "cleared_on" }]);
      if (!fechado.ok) throw new RecusaCaixa(fechado);
      const r = await tx.emporioCheck.updateMany({
        where: { id, status: "depositado" },
        data: { status: "compensado", cleared_at: agora, updated_by_user_id: ator.id },
      });
      if (r.count === 0) throw new RecusaCaixa(FORA_DE_ORDEM("compensado"));
      await tx.cashMovement.create({
        data: scoped({
          establishment_id: null,
          bank_account_id: cheque.bank_account_id,
          direction: "entrada" as const,
          amount: decToNum(cheque.amount) ?? 0,
          origin: "cheque_compensado" as const,
          occurred_at: agora,
          sale_id: cheque.sale_id,
          check_id: cheque.id,
          created_by_user_id: ator.id,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "cheque.compensar",
        establishment_id: cheque.establishment_id,
        target_type: "cheque",
        target_id: id,
        summary: `Compensou o ${nomeDoCheque(cheque.number)} de ${dinheiro(decToNum(cheque.amount) ?? 0)}${data.data.sufixo}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
  return chequePorId(db, id);
}

/**
 * Devolução temporária (RF-FIN-025, RF-FIN-026): `depositado` vira `reapresentado`. A dívida segue quitada e nenhum
 * dinheiro se move (o depósito não credita o banco); sem `operation_key`, o segundo clique recusa por estado.
 */
export async function chequeDevolvidoTemporarioAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason: string; good_for: Date | null },
): Promise<ActionResult<ChequeView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "registrar a devolução temporária do cheque");
  if (neg) return neg;
  semEfeitoNoPeriodo("devolução temporária: o cheque volta a ser reapresentado e nenhum dinheiro se move (o depósito nunca creditou o banco)");
  const cheque = await acharCheque(db, ator, id);
  if (!cheque) return NAO_ACHADO("Cheque");
  if (cheque.status !== "depositado") return FORA_DE_ORDEM(cheque.status);
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("VALIDATION_ERROR", "Diga por que o banco devolveu o cheque.", 422, "reason");
  const novaData = input?.good_for;
  if (!(novaData instanceof Date) || Number.isNaN(novaData.getTime())) {
    return fail("VALIDATION_ERROR", "Informe a nova previsão de depósito do cheque.", 422, "good_for");
  }
  if (hojeEmBrasilia(novaData).getTime() < hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "A nova previsão não pode ser antes de hoje.", 422, "good_for");
  }

  try {
    await db.$transaction(async (tx) => {
      const r = await tx.emporioCheck.updateMany({
        where: { id, status: "depositado" },
        data: {
          status: "reapresentado",
          deposited_at: null,
          bank_account_id: null,
          good_for: novaData,
          represented_at: new Date(),
          represent_count: { increment: 1 },
          updated_by_user_id: ator.id,
        },
      });
      if (r.count === 0) throw new RecusaCaixa(FORA_DE_ORDEM("reapresentado"));
      await registrarNoHistorico(tx, ator, {
        action: "cheque.devolvido_temporario",
        establishment_id: cheque.establishment_id,
        target_type: "cheque",
        target_id: id,
        summary: `O banco devolveu o ${nomeDoCheque(cheque.number)} de ${dinheiro(decToNum(cheque.amount) ?? 0)}: será reapresentado, novo bom para ${dataBr(novaData.toISOString())} (${motivo})`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) return FORA_DE_ORDEM((await acharCheque(db, ator, id))?.status ?? "depositado");
    throw err;
  }
  return chequePorId(db, id);
}

/** Voltou: `recebido`, `reapresentado` ou `depositado` para `devolvido`; o pagamento sai do lançamento e a dívida reabre. */
export async function chequeVoltouAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason: string },
): Promise<ActionResult<ChequeView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "marcar o cheque como devolvido");
  if (neg) return neg;
  escritaComDataDeHoje(); // o estorno grava na data de hoje; a baixa original não é tocada
  const cheque = await acharCheque(db, ator, id);
  if (!cheque) return NAO_ACHADO("Cheque");
  if (cheque.status !== "recebido" && cheque.status !== "reapresentado" && cheque.status !== "depositado") return FORA_DE_ORDEM(cheque.status);
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("VALIDATION_ERROR", "Diga por que o cheque voltou.", 422, "reason");

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const r = await tx.emporioCheck.updateMany({
        where: { id, status: { in: ["recebido", "reapresentado", "depositado"] } },
        data: {
          status: "devolvido",
          returned_at: new Date(),
          return_reason: motivo,
          financial_payment_id: null,
          updated_by_user_id: ator.id,
        },
      });
      if (r.count === 0) throw new RecusaCaixa(FORA_DE_ORDEM("devolvido"));
      await registrarNoHistorico(tx, ator, {
        action: "cheque.devolvido",
        establishment_id: cheque.establishment_id,
        target_type: "cheque",
        target_id: id,
        summary: `Marcou o ${nomeDoCheque(cheque.number)} de ${dinheiro(decToNum(cheque.amount) ?? 0)} como devolvido: ${motivo}`,
      });
      if (cheque.financial_payment_id) {
        await desfazerBaixaDoChequeNaTx(tx, ator, cheque, cheque.financial_payment_id, motivo, `cheque-voltou:${id}`);
        return;
      }
      // Cheque do fiado (sem `financial_payment_id`): todas as baixas vivas que o levam, cada uma com a sua chave.
      const baixas = await tx.financialPayment.findMany({
        where: { emporio_check_id: id, amount: { gt: 0 }, reversed_at: null },
        select: { id: true },
        orderBy: { created_at: "asc" },
      });
      for (const b of baixas) {
        await desfazerBaixaDoChequeNaTx(tx, ator, cheque, b.id, motivo, `cheque-voltou:${id}:${b.id}`);
      }
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
  return chequePorId(db, id);
}

/**
 * C27 (RF-FIN-028): o fornecedor devolveu o cheque `repassado`. Numa transação, reabre a conta do fornecedor e a dívida
 * do cliente. `supplier_id`, `passed_at` e `passed_payment_id` ficam (auditoria). Sem `operation_key`: o segundo pedido
 * recusa por estado.
 */
export async function chequeRepassadoVoltouAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason: string; operation_key?: string | null },
): Promise<ActionResult<ChequeView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "registrar a devolução do cheque repassado");
  if (neg) return neg;
  escritaComDataDeHoje(); // os estornos gravam na data de hoje; as baixas originais não são tocadas
  const cheque = await acharCheque(db, ator, id);
  if (!cheque) return NAO_ACHADO("Cheque");
  if (cheque.status !== "repassado") return FORA_DE_ORDEM(cheque.status);
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("VALIDATION_ERROR", "Diga por que o fornecedor devolveu o cheque.", 422, "reason");
  const baixaDoFornecedor = cheque.passed_payment_id;
  if (!baixaDoFornecedor) return fail("NOT_REVERSIBLE", "Esse cheque repassado não tem a baixa do fornecedor registrada.", 409);

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const r = await tx.emporioCheck.updateMany({
        where: { id, status: "repassado" },
        data: {
          status: "devolvido",
          returned_at: new Date(),
          return_reason: motivo,
          financial_payment_id: null,
          updated_by_user_id: ator.id,
        },
      });
      if (r.count === 0) throw new RecusaCaixa(FORA_DE_ORDEM("devolvido"));
      await registrarNoHistorico(tx, ator, {
        action: "cheque.repassado_voltou",
        establishment_id: cheque.establishment_id,
        target_type: "cheque",
        target_id: id,
        summary: `O fornecedor devolveu o ${nomeDoCheque(cheque.number)} de ${dinheiro(decToNum(cheque.amount) ?? 0)}, repassado: ${motivo}`,
      });
      // Lado do fornecedor. Baixa já estornada recusa e desfaz tudo (nada de cheque meio devolvido).
      const estorno = await estornarBaixaSemDinheiroNaTransacao(
        tx,
        ator,
        baixaDoFornecedor,
        `Cheque repassado devolvido: ${motivo}`,
        `repassado-voltou:${id}:${baixaDoFornecedor}`,
      );
      if (!estorno.ok) {
        throw new RecusaCaixa(
          estorno.code === "PAYMENT_ALREADY_REVERSED"
            ? fail("PAYMENT_ALREADY_REVERSED", "A baixa do fornecedor desse cheque já foi estornada: não há pagamento a desfazer.", 409)
            : estorno,
        );
      }
      // Lado do cliente: igual a `chequeVoltouAction`.
      if (cheque.financial_payment_id) {
        await desfazerBaixaDoChequeNaTx(tx, ator, cheque, cheque.financial_payment_id, motivo, `repassado-voltou:${id}:${cheque.financial_payment_id}`);
        return;
      }
      const baixas = await tx.financialPayment.findMany({
        where: { emporio_check_id: id, amount: { gt: 0 }, reversed_at: null },
        select: { id: true },
        orderBy: { created_at: "asc" },
      });
      for (const b of baixas) {
        await desfazerBaixaDoChequeNaTx(tx, ator, cheque, b.id, motivo, `repassado-voltou:${id}:${b.id}`);
      }
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
  return chequePorId(db, id);
}

/**
 * Desfaz UMA baixa de cheque devolvido e reabre o título; se a origem foi absorvida por acordo, o valor volta como
 * parcela extra. Recusa lançando `RecusaCaixa`, que desfaz a transação do chamador.
 */
async function desfazerBaixaDoChequeNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  cheque: { id: string; number: string | null; amount: unknown; establishment_id: string },
  paymentId: string,
  motivo: string,
  chave: string,
): Promise<void> {
  const id = cheque.id;
  const pagamento = await tx.financialPayment.findFirst({
    where: { id: paymentId },
    select: { id: true, entry_id: true, amount: true },
  });
  if (!pagamento) return;
  // A baixa NÃO se apaga (deixaria solta a negativa de um estorno anterior): estorna-se. Já estornada recusa.
  const estorno = await estornarBaixaSemDinheiroNaTransacao(tx, ator, pagamento.id, `Cheque devolvido: ${motivo}`, chave);
  if (!estorno.ok) {
    throw new RecusaCaixa(
      estorno.code === "PAYMENT_ALREADY_REVERSED"
        ? fail("PAYMENT_ALREADY_REVERSED", "A baixa desse cheque já foi estornada: não há pagamento a desfazer.", 409)
        : estorno,
    );
  }
  const lancamento = await tx.financialEntry.findFirst({ where: { id: pagamento.entry_id } });
  // Origem absorvida por acordo não revive (o aberto seria recalculado errado): parcela extra vencendo hoje.
  if (lancamento && lancamento.status === "cancelled" && lancamento.agreement_id) {
    const valor = decToNum(pagamento.amount) ?? 0;
    const venda = lancamento.related_id
      ? await tx.emporioSale.findFirst({ where: { id: lancamento.related_id }, select: { sold_at: true } })
      : null;
    await createLinkedEntry(tx, {
      entry_type: "income",
      category: CATEGORIA_ACORDO,
      amount: valor,
      related_module: "emporio",
      related_id: lancamento.agreement_id,
      occurred_at: new Date(),
      status: "pending",
      due_date: hojeEmBrasilia(),
      agreement_id: lancamento.agreement_id,
      emporio_customer_id: lancamento.emporio_customer_id,
      establishment_id: lancamento.establishment_id,
      emporio_cost_center_id: await idDoCentroDeSistema(tx, chaveDeSistemaPara(CATEGORIA_ACORDO, "income")),
      notes: `Cheque devolvido da venda de ${venda ? dataBr(venda.sold_at.toISOString()) : "data desconhecida"}, ${SUFIXO_PARCELA_EXTRA}`,
    });
    await registrarNoHistorico(tx, ator, {
      action: "cheque.devolvido",
      establishment_id: cheque.establishment_id,
      target_type: "cheque",
      target_id: id,
      summary: `O valor do ${nomeDoCheque(cheque.number)} (${dinheiro(valor)}) virou parcela extra do acordo de fiado do cliente`,
    });
    return;
  }
  if (!lancamento || lancamento.status !== "paid") return;
  const pago = await tx.financialPayment.aggregate({ where: { entry_id: lancamento.id }, _sum: { amount: true } });
  if (centavos(decToNum(pago._sum.amount) ?? 0) < centavos(decToNum(lancamento.amount) ?? 0)) {
    await tx.financialEntry.update({ where: { id: lancamento.id }, data: { status: "pending", paid_at: null } });
  }
}

// ---------------------------------------------------------------------------
// Boletos (Q278 a Q282): gerados fora do Tibé, só registrados na venda
// ---------------------------------------------------------------------------

export type BoletoView = {
  id: string;
  sale_id: string;
  sale_number: number;
  customer_id: string;
  customer_name: string;
  establishment_id: string;
  establishment_name: string;
  number: string | null;
  /** Data de calendário (AAAA-MM-DD). */
  due_on: string;
  amount: number;
  status: string;
  /** Q280: `aberto` e vencido antes de hoje em Brasília (calculado). */
  overdue: boolean;
  bank_account_id: string | null;
  bank_account_name: string | null;
  /** Data de calendário (AAAA-MM-DD) do pagamento no banco. */
  paid_on: string | null;
  /** O que o banco recebeu (nulo no boleto não pago); sem valor digitado vale `amount`. */
  paid_amount: number | null;
  /** Pago menos o original (positivo: juros; negativo: desconto); nulo no boleto não pago. */
  difference: number | null;
  sent_to_fiado_at: string | null;
  reason: string | null;
};

const STATUS_DE_BOLETO = ["aberto", "vencido", "pago", "no_fiado"] as const;

const NOME_DO_STATUS_DO_BOLETO: Record<string, string> = {
  aberto: "em aberto",
  pago: "pago",
  no_fiado: "no fiado",
  cancelado: "cancelado",
};

const BOLETO_FORA_DE_ORDEM = (status: string) =>
  fail("BOLETO_STATUS", `Esse boleto está ${NOME_DO_STATUS_DO_BOLETO[status] ?? status} e não pode seguir para essa etapa.`, 409);

const INCLUDE_BOLETO = {
  customer: { select: { name: true } },
  establishment: { select: { name: true } },
  sale: { select: { number: true } },
  bank_account: { select: { name: true } },
} as const;

type BoletoRow = {
  id: string;
  sale_id: string;
  customer_id: string;
  establishment_id: string;
  number: string | null;
  due_on: Date;
  amount: unknown;
  status: string;
  bank_account_id: string | null;
  paid_on: Date | null;
  paid_amount?: unknown;
  sent_to_fiado_at: Date | null;
  fiado_reason: string | null;
  customer: { name: string };
  establishment: { name: string };
  sale: { number: number };
  bank_account: { name: string } | null;
};

function viewDoBoleto(b: BoletoRow, hoje: Date): BoletoView {
  const original = decToNum(b.amount as never) ?? 0;
  const pago = b.status === "pago" ? (decToNum(b.paid_amount as never) ?? original) : null;
  return {
    id: b.id,
    sale_id: b.sale_id,
    sale_number: b.sale.number,
    customer_id: b.customer_id,
    customer_name: b.customer.name,
    establishment_id: b.establishment_id,
    establishment_name: b.establishment.name,
    number: b.number,
    due_on: dia(b.due_on),
    amount: decToNum(b.amount as never) ?? 0,
    status: b.status,
    overdue: b.status === "aberto" && b.due_on.getTime() < hoje.getTime(),
    bank_account_id: b.bank_account_id,
    bank_account_name: b.bank_account?.name ?? null,
    paid_on: b.paid_on ? dia(b.paid_on) : null,
    paid_amount: pago,
    difference: pago === null ? null : arred2(pago - original),
    sent_to_fiado_at: isoOrNull(b.sent_to_fiado_at),
    reason: b.fiado_reason,
  };
}

/** Boletos cancelados (venda cancelada) não aparecem. */
export async function listarBoletosAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; customer_id?: string; status?: string; company_id?: string; lojas?: Set<string> | null } = {},
): Promise<ActionResult<BoletoView[]>> {
  const semFiscal = await recusarFiscal(db, ator, "os boletos");
  if (semFiscal) return semFiscal;
  const rec = await recorteDaEmpresa(db, opts.company_id);
  if (!rec.ok) return rec;
  const visiveis = cruzarLojas(cruzarLojas(await lojasDoAtor(db, ator), rec.data ? rec.data.lojas : null), opts.lojas ?? null);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  if (opts.status && !(STATUS_DE_BOLETO as readonly string[]).includes(opts.status)) {
    return fail("VALIDATION_ERROR", "Escolha uma situação de boleto válida: aberto, vencido, pago ou no fiado.", 422, "status");
  }
  const hoje = hojeEmBrasilia();
  // "aberto" inclui os vencidos.
  const doStatus =
    opts.status === "vencido"
      ? { status: "aberto" as const, due_on: { lt: hoje } }
      : opts.status
        ? { status: opts.status as "aberto" | "pago" | "no_fiado" }
        : { status: { not: "cancelado" as const } };
  const boletos = await db.emporioBoleto.findMany({
    where: {
      ...(opts.establishment_id ? { establishment_id: opts.establishment_id } : filtroDeLojas(visiveis)),
      ...(opts.customer_id ? { customer_id: opts.customer_id } : {}),
      ...doStatus,
    },
    include: INCLUDE_BOLETO,
    orderBy: [{ due_on: "asc" }, { created_at: "asc" }],
  });
  return ok(boletos.map((b) => viewDoBoleto(b, hoje)));
}

async function acharBoleto(db: TenantPrismaClient, ator: Ator, id: string) {
  const b = await db.emporioBoleto.findFirst({ where: { id } });
  if (!b || !(await lojaVisivel(db, ator, b.establishment_id))) return null;
  return b;
}

async function boletoPorId(db: TenantPrismaClient, id: string): Promise<ActionResult<BoletoView>> {
  const b = await db.emporioBoleto.findFirst({ where: { id }, include: INCLUDE_BOLETO });
  return b ? ok(viewDoBoleto(b, hojeEmBrasilia())) : NAO_ACHADO("Boleto");
}

/** Boleto pago: `aberto` para `pago`, e o dinheiro entra na conta escolhida na data do pagamento. */
export async function pagarBoletoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { bank_account_id: string; paid_on?: string | Date | null; paid_amount?: number | null },
): Promise<ActionResult<BoletoView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "marcar o boleto como pago");
  if (neg) return neg;
  const boleto = await acharBoleto(db, ator, id);
  if (!boleto) return NAO_ACHADO("Boleto");
  if (boleto.status !== "aberto") return BOLETO_FORA_DE_ORDEM(boleto.status);
  const conta =
    typeof input?.bank_account_id === "string" && input.bank_account_id
      ? await db.bankAccount.findFirst({ where: { id: input.bank_account_id }, select: { id: true, archived_at: true } })
      : null;
  if (!conta || conta.archived_at) {
    return fail("VALIDATION_ERROR", "Escolha a conta bancária onde o boleto foi pago.", 422, "bank_account_id");
  }
  const digitado = input.paid_amount;
  if (digitado !== undefined && digitado !== null && (typeof digitado !== "number" || !Number.isFinite(digitado) || centavos(digitado) <= 0)) {
    return fail("VALIDATION_ERROR", "Informe o valor pago, maior que zero.", 422, "paid_amount");
  }
  // O teto é o que cabe em Decimal(14,2) depois de arredondar: o `centavos()` leva 999999999999,99 a 1e14.
  if (digitado !== undefined && digitado !== null && centavos(digitado) >= 1e14) {
    return fail("VALIDATION_ERROR", "O valor pago é maior que o sistema aceita.", 422, "paid_amount");
  }
  const data = await lerDataDaBaixaDoAtor(db, ator, input.paid_on, "paid_on", boleto.establishment_id);
  if (!data.ok) return data;
  const pagoEm = data.data.dia;
  const originalCent = centavos(decToNum(boleto.amount) ?? 0);
  const pagoCent = digitado === undefined || digitado === null ? originalCent : centavos(digitado);
  const diferencaCent = pagoCent - originalCent;
  const sufixoDoValor =
    diferencaCent === 0
      ? ""
      : `, pago ${dinheiro(pagoCent / 100)} (${diferencaCent > 0 ? "juros" : "desconto"} ${dinheiro(Math.abs(diferencaCent) / 100)})`;
  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const agora = new Date();
      // C107: financeiro na empresa da conta. C118: juros ou desconto entram no Resultado da empresa da loja do boleto,
      // então o efeito econômico só existe quando o valor difere.
      const fechado = await guardaDoPeriodo(tx, [
        { companyId: await empresaDaConta(tx, conta.id), data: data.data.instante(agora), tipo: "financeiro", field: "paid_on" },
        ...(diferencaCent !== 0
          ? [{ companyId: await empresaDaLoja(tx, boleto.establishment_id), data: pagoEm, tipo: "economico" as const, field: "paid_on" }]
          : []),
      ]);
      if (!fechado.ok) throw new RecusaCaixa(fechado);
      const r = await tx.emporioBoleto.updateMany({
        where: { id, status: "aberto" },
        data: {
          status: "pago",
          bank_account_id: conta.id,
          paid_on: pagoEm,
          paid_at: agora,
          paid_amount: pagoCent / 100,
          updated_by_user_id: ator.id,
        },
      });
      if (r.count === 0) throw new RecusaCaixa(BOLETO_FORA_DE_ORDEM("pago"));
      await tx.cashMovement.create({
        data: scoped({
          establishment_id: null,
          bank_account_id: conta.id,
          direction: "entrada" as const,
          amount: pagoCent / 100,
          origin: "boleto_pago" as const,
          // Hoje vale o instante da baixa; outro dia, o meio-dia de Brasília: o extrato mostra o dia certo.
          occurred_at: data.data.instante(agora),
          sale_id: boleto.sale_id,
          boleto_id: boleto.id,
          created_by_user_id: ator.id,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "boleto.pagar",
        establishment_id: boleto.establishment_id,
        target_type: "boleto",
        target_id: id,
        summary: `Marcou o boleto${boleto.number ? ` ${boleto.number}` : ""} de ${dinheiro(decToNum(boleto.amount) ?? 0)} como pago${sufixoDoValor}${data.data.sufixo}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
  return boletoPorId(db, id);
}

/** `aberto` para `no_fiado`: estorna a baixa e a dívida reabre. */
export async function boletoParaFiadoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason: string },
): Promise<ActionResult<BoletoView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mandar o boleto para o fiado");
  if (neg) return neg;
  escritaComDataDeHoje(); // o estorno e a parcela extra do acordo gravam com a data de hoje
  const boleto = await acharBoleto(db, ator, id);
  if (!boleto) return NAO_ACHADO("Boleto");
  if (boleto.status !== "aberto") return BOLETO_FORA_DE_ORDEM(boleto.status);
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("VALIDATION_ERROR", "Diga por que o boleto vai para o fiado.", 422, "reason");
  const rotulo = `boleto${boleto.number ? ` ${boleto.number}` : ""}`;

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const agora = new Date();
      const r = await tx.emporioBoleto.updateMany({
        where: { id, status: "aberto" },
        data: {
          status: "no_fiado",
          sent_to_fiado_at: agora,
          fiado_reason: motivo,
          financial_payment_id: null,
          updated_by_user_id: ator.id,
        },
      });
      if (r.count === 0) throw new RecusaCaixa(BOLETO_FORA_DE_ORDEM("no_fiado"));
      await registrarNoHistorico(tx, ator, {
        action: "boleto.fiado",
        establishment_id: boleto.establishment_id,
        target_type: "boleto",
        target_id: id,
        summary: `Mandou o ${rotulo} de ${dinheiro(decToNum(boleto.amount) ?? 0)} para o fiado: ${motivo}`,
      });
      if (!boleto.financial_payment_id) return;

      const pagamento = await tx.financialPayment.findFirst({
        where: { id: boleto.financial_payment_id },
        select: { id: true, entry_id: true, amount: true },
      });
      if (!pagamento) return;
      // Estorna em vez de apagar (ver `desfazerBaixaDoChequeNaTx`).
      const estorno = await estornarBaixaSemDinheiroNaTransacao(tx, ator, pagamento.id, `Boleto para o fiado: ${motivo}`, `boleto-fiado:${id}`);
      if (!estorno.ok) {
        throw new RecusaCaixa(
          estorno.code === "PAYMENT_ALREADY_REVERSED"
            ? fail("PAYMENT_ALREADY_REVERSED", "A baixa desse boleto já foi estornada: não há pagamento a desfazer.", 409)
            : estorno,
        );
      }
      const lancamento = await tx.financialEntry.findFirst({ where: { id: pagamento.entry_id } });
      // Origem absorvida por acordo não revive: parcela extra vencendo hoje.
      if (lancamento && lancamento.status === "cancelled" && lancamento.agreement_id) {
        const valor = decToNum(pagamento.amount) ?? 0;
        const venda = lancamento.related_id
          ? await tx.emporioSale.findFirst({ where: { id: lancamento.related_id }, select: { sold_at: true } })
          : null;
        await createLinkedEntry(tx, {
          entry_type: "income",
          category: CATEGORIA_ACORDO,
          amount: valor,
          related_module: "emporio",
          related_id: lancamento.agreement_id,
          occurred_at: new Date(),
          status: "pending",
          due_date: hojeEmBrasilia(),
          agreement_id: lancamento.agreement_id,
          emporio_customer_id: lancamento.emporio_customer_id,
          establishment_id: lancamento.establishment_id,
          emporio_cost_center_id: await idDoCentroDeSistema(tx, chaveDeSistemaPara(CATEGORIA_ACORDO, "income")),
          notes: `Boleto mandado ao fiado da venda de ${venda ? dataBr(venda.sold_at.toISOString()) : "data desconhecida"}, ${SUFIXO_PARCELA_EXTRA}`,
        });
        await registrarNoHistorico(tx, ator, {
          action: "boleto.fiado",
          establishment_id: boleto.establishment_id,
          target_type: "boleto",
          target_id: id,
          summary: `O valor do ${rotulo} (${dinheiro(valor)}) virou parcela extra do acordo de fiado do cliente`,
        });
        return;
      }
      if (!lancamento || lancamento.status !== "paid") return;
      const pago = await tx.financialPayment.aggregate({ where: { entry_id: lancamento.id }, _sum: { amount: true } });
      if (centavos(decToNum(pago._sum.amount) ?? 0) < centavos(decToNum(lancamento.amount) ?? 0)) {
        await tx.financialEntry.update({ where: { id: lancamento.id }, data: { status: "pending", paid_at: null } });
      }
    });
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
  return boletoPorId(db, id);
}

// ---------------------------------------------------------------------------
// Transferência entre caixas (F3b, Q92)
// ---------------------------------------------------------------------------

/** Uma conta OU a gerência de uma loja. `establishment_id` (a gaveta) é recusado: ela sai pela sangria ou pelo malote. */
export type PontaDeCaixa = {
  establishment_id?: string | null;
  bank_account_id?: string | null;
  manager_establishment_id?: string | null;
};

type PontaView = {
  establishment_id: string | null;
  bank_account_id: string | null;
  manager_establishment_id: string | null;
  /** C180: transferência entre gavetas. */
  cash_register_id: string | null;
};

export type TransferenciaView = {
  id: string;
  operation_key: string;
  /** `establishment_id` é ponta de gaveta: entre gavetas (C180, `emporio-turno.ts`) ou dado antigo. */
  from: PontaView;
  to: PontaView;
  amount: number;
  notes: string | null;
  created_at: string;
  /** C32: tarifa bancária, a despesa em `fee_entry_id`. */
  fee_amount: number | null;
  fee_entry_id: string | null;
  /** C36 */
  receipt_ref: string | null;
  /** C33: estorno. */
  reversed_at: string | null;
  reversed_reason: string | null;
  reversed_by_user_id: string | null;
  replayed: boolean;
};

type TransferenciaRow = {
  id: string;
  operation_key: string;
  from_establishment_id: string | null;
  from_bank_account_id: string | null;
  from_manager_establishment_id: string | null;
  to_establishment_id: string | null;
  to_bank_account_id: string | null;
  to_manager_establishment_id: string | null;
  from_cash_register_id: string | null;
  to_cash_register_id: string | null;
  amount: unknown;
  notes: string | null;
  created_at: Date;
  fee_entry_id: string | null;
  fee_entry: { amount: unknown } | null;
  receipt_ref: string | null;
  reversed_at: Date | null;
  reversed_reason: string | null;
  reversed_by_user_id: string | null;
};

export const COM_TARIFA = { fee_entry: { select: { amount: true } } } as const;

export function viewDaTransferencia(t: TransferenciaRow, replayed: boolean): TransferenciaView {
  return {
    id: t.id,
    operation_key: t.operation_key,
    from: { establishment_id: t.from_establishment_id, bank_account_id: t.from_bank_account_id, manager_establishment_id: t.from_manager_establishment_id, cash_register_id: t.from_cash_register_id },
    to: { establishment_id: t.to_establishment_id, bank_account_id: t.to_bank_account_id, manager_establishment_id: t.to_manager_establishment_id, cash_register_id: t.to_cash_register_id },
    amount: decToNum(t.amount as never) ?? 0,
    notes: t.notes,
    created_at: t.created_at.toISOString(),
    fee_amount: t.fee_entry ? (decToNum(t.fee_entry.amount as never) ?? 0) : null,
    fee_entry_id: t.fee_entry_id,
    receipt_ref: t.receipt_ref,
    reversed_at: isoOrNull(t.reversed_at),
    reversed_reason: t.reversed_reason,
    reversed_by_user_id: t.reversed_by_user_id,
    replayed,
  };
}

const GAVETA_NAO_TRANSFERE = (campo: "from" | "to") =>
  fail("DRAWER_TRANSFER", "A gaveta vai ao gerente pela sangria ou pelo malote.", 422, campo);

function resolverPonta(
  ponta: PontaDeCaixa | undefined,
  campo: "from" | "to",
): ActionResult<{ gerenciaId: string | null; contaId: string | null }> {
  if (texto(ponta?.establishment_id)) return GAVETA_NAO_TRANSFERE(campo);
  const gerenciaId = texto(ponta?.manager_establishment_id);
  const contaId = texto(ponta?.bank_account_id);
  if ((gerenciaId === null) === (contaId === null)) {
    return fail(
      "VALIDATION_ERROR",
      campo === "from"
        ? "Diga de onde sai o dinheiro: uma conta OU a gerência de uma loja."
        : "Diga para onde vai o dinheiro: uma conta OU a gerência de uma loja.",
      422,
      campo,
    );
  }
  return ok({ gerenciaId, contaId });
}

async function transferenciaGravada(
  db: TenantPrismaClient,
  ator: Ator,
  chave: string,
): Promise<ActionResult<TransferenciaView> | null> {
  const t = await db.cashTransfer.findFirst({ where: { operation_key: chave }, include: COM_TARIFA });
  if (!t) return null;
  if (!(await transferenciaVisivel(db, ator, t))) return NAO_ACHADO("Transferência");
  return ok(viewDaTransferencia(t, true));
}

/** Regra de VER: enxerga a loja de origem ou, se sai de conta, tem "dinheiro". A de estornar é `negarEstorno`. */
async function transferenciaVisivel(
  db: TenantPrismaClient,
  ator: Ator,
  t: { from_establishment_id: string | null; from_manager_establishment_id: string | null },
): Promise<boolean> {
  const lojaDeOrigem = t.from_establishment_id ?? t.from_manager_establishment_id;
  if (lojaDeOrigem) return lojaVisivel(db, ator, lojaDeOrigem);
  return pode(await papelDoEmporio(db, ator), "dinheiro");
}

export type PontaResolvida = { gerenciaId: string | null; contaId: string | null };

export const MOTIVO_ENTRE_EMPRESAS_NAO_ESTORNA = "Esta transferência é entre empresas: estorne pelo botão Entre empresas, no alto do Caixa.";

/** C52: a transferência do Caixa não atravessa empresas. */
export const FRASE_ENTRE_EMPRESAS = "Entre empresas, use Transferir entre empresas, no Caixa.";

/**
 * Núcleo da transferência (do Caixa e entre empresas), na transação do chamador. Permissão, validação de entrada e
 * regra de empresa são de quem chama.
 */
export async function gravarTransferenciaNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  p: {
    chave: string;
    origem: PontaResolvida;
    destino: PontaResolvida;
    valorCent: number;
    notas: string | null;
    comprovante: string | null;
    tarifaCent: number;
    feeEstablishmentId?: string | null;
    confirmarSaldoNegativo?: boolean;
    /** Sem ele, agora (a devolução entre empresas pode ser de dia passado). */
    instante?: Date;
    /** Nulo: quem chama grava o Histórico na mesma transação. */
    historico: ((de: string, para: string) => { action: AcaoDoHistorico; summary: string; establishment_id?: string | null }) | null;
  },
) {
  const origem = { data: p.origem };
  const destino = { data: p.destino };
  const { chave, valorCent, tarifaCent, notas, comprovante } = p;
  const cOrigem = p.origem.contaId;
  const input = { fee_establishment_id: p.feeEstablishmentId, confirmar_saldo_negativo: p.confirmarSaldoNegativo };
  const leitor = tx as unknown as TenantPrismaClient;
  // R2: a loja da despesa da tarifa, da mesma empresa da conta de origem. Antes de qualquer escrita.
  let lojaDaTarifa: { id: string; name: string } | null = null;
  if (tarifaCent > 0) {
    const contaDeOrigem = await tx.bankAccount.findFirst({ where: { id: cOrigem as string }, select: { company_id: true } });
    const pedida = typeof input.fee_establishment_id === "string" ? input.fee_establishment_id.trim() : "";
    if (pedida) {
      const loja = await acharLojaParaEscrita(leitor, ator, pedida);
      if (!loja.ok) throw new RecusaCaixa({ ...loja, field: "fee_establishment_id" });
      const daEmpresa = await tx.establishment.findFirst({ where: { id: loja.data.id }, select: { company_id: true } });
      if (daEmpresa?.company_id !== contaDeOrigem?.company_id) {
        throw new RecusaCaixa(
          fail("EMPRESAS_DIFERENTES", "A loja da tarifa é de outra empresa: escolha uma loja da empresa da conta de origem.", 409, "fee_establishment_id"),
        );
      }
      lojaDaTarifa = { id: loja.data.id, name: loja.data.name };
    } else {
      const lojas = await tx.establishment.findMany({
        where: { company_id: contaDeOrigem?.company_id, archived_at: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 2,
      });
      if (lojas.length !== 1) {
        throw new RecusaCaixa(
          fail(
            "VALIDATION_ERROR",
            lojas.length === 0
              ? "A empresa da conta não tem loja ativa para receber a despesa da tarifa."
              : "Escolha a loja da despesa da tarifa: a empresa da conta tem mais de uma.",
            422,
            "fee_establishment_id",
          ),
        );
      }
      lojaDaTarifa = lojas[0];
    }
  }
  const saldo = origem.data.gerenciaId ? await saldoDaGerencia(leitor, origem.data.gerenciaId) : 0;
  if (origem.data.gerenciaId) {
    // A gerência (dinheiro de loja) nunca fica negativa.
    if (saldo < valorCent) {
      throw new RecusaCaixa(
        fail(
          "INSUFFICIENT_CASH",
          `Saldo insuficiente na origem: há ${brl(saldo / 100)} e a transferência pede ${brl(valorCent / 100)}.`,
          409,
          "amount",
        ),
      );
    }
  } else {
    // Q402: a conta pode ficar negativa, com confirmação. C32: sai o valor mais a tarifa.
    const saldoConta = (await saldosParaConferir(leitor)).get(origem.data.contaId as string) ?? { hoje: 0, com_agendados: 0 };
    const negativo = recusaDeSaldoNegativo(
      saldoConta,
      valorCent + tarifaCent,
      ehInstanteFuturo(p.instante ?? new Date()),
      input.confirmar_saldo_negativo,
      "amount",
    );
    if (negativo) throw new RecusaCaixa(negativo);
  }
  const agora = p.instante ?? new Date();
  const transf = await tx.cashTransfer.create({
    data: scoped({
      operation_key: chave,
      from_manager_establishment_id: origem.data.gerenciaId,
      from_bank_account_id: origem.data.contaId,
      to_manager_establishment_id: destino.data.gerenciaId,
      to_bank_account_id: destino.data.contaId,
      amount: valorCent / 100,
      notes: notas,
      receipt_ref: comprovante,
      created_by_user_id: ator.id,
      // A lista do Caixa data a transferência por `created_at`: tem de ser o instante dos movimentos.
      created_at: agora,
    }),
  });
  const comum = {
    amount: valorCent / 100,
    origin: "transferencia" as const,
    occurred_at: agora,
    cash_transfer_id: transf.id,
    notes: notas,
    created_by_user_id: ator.id,
  };
  await tx.cashMovement.create({
    data: scoped({
      ...comum,
      manager_establishment_id: origem.data.gerenciaId,
      bank_account_id: origem.data.contaId,
      direction: "saida" as const,
    }),
  });
  await tx.cashMovement.create({
    data: scoped({
      ...comum,
      manager_establishment_id: destino.data.gerenciaId,
      bank_account_id: destino.data.contaId,
      direction: "entrada" as const,
    }),
  });
  const nomeDe = async (gerenciaId: string | null, contaId: string | null) =>
    gerenciaId
      ? `gerência da ${(await tx.establishment.findFirst({ where: { id: gerenciaId }, select: { name: true } }))?.name ?? "loja"}`
      : `conta ${(await tx.bankAccount.findFirst({ where: { id: contaId as string }, select: { name: true } }))?.name ?? ""}`.trim();
  if (p.historico) {
    const frase = p.historico(
      await nomeDe(origem.data.gerenciaId, origem.data.contaId),
      await nomeDe(destino.data.gerenciaId, destino.data.contaId),
    );
    await registrarNoHistorico(tx, ator, {
      action: frase.action,
      establishment_id: frase.establishment_id ?? null,
      target_type: "caixa",
      target_id: transf.id,
      summary: frase.summary,
    });
  }
  if (tarifaCent > 0 && lojaDaTarifa) {
    // O saldo já foi conferido com a tarifa somada, daí `confirmar_saldo_negativo: true`.
    try {
      // C160: toda conta a pagar diz para quem é; a tarifa é do banco da conta de origem.
      const contaDaTarifa = origem.data.contaId
        ? await tx.bankAccount.findFirst({ where: { id: origem.data.contaId }, select: { bank: true } })
        : null;
      const saida = await gravarSaidaDiretaNaTx(tx, ator, {
        loja: lojaDaTarifa,
        chave: `${chave}:tarifa`,
        dia: hojeEmBrasilia(agora),
        instante: agora,
        amount: tarifaCent / 100,
        description: "Tarifa bancária da transferência",
        centroId: await idDoCentroDeSistema(tx, "tarifas_bancarias"),
        fornecedorId: null,
        outro: contaDaTarifa?.bank?.trim() || "Banco",
        caixaId: null,
        contaId: origem.data.contaId,
        confirmar_saldo_negativo: true,
      });
      await tx.cashTransfer.update({ where: { id: transf.id }, data: { fee_entry_id: saida.entryId } });
    } catch (err) {
      if (!(err instanceof RecusaDespesa)) throw err;
      const r = err.recusa;
      if (!r.ok && r.code === "PAGAMENTO_PEDE_APROVACAO") {
        throw new RecusaCaixa(
          fail("PAGAMENTO_PEDE_APROVACAO", "A tarifa passa do teto de aprovação: a transferência não vira pedido de aprovação. Peça ao dono ou ao gerente geral.", 409, "fee_amount"),
        );
      }
      throw new RecusaCaixa(!r.ok && ["amount", "place", "from", "origens"].includes(r.field ?? "") ? { ...r, field: "fee_amount" } : r);
    }
  }
  const gravada = await tx.cashTransfer.findFirst({ where: { id: transf.id }, include: COM_TARIFA });
  if (!gravada) throw new Error("Transferência gravada não encontrada.");
  return gravada;
}

export async function transferirCaixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: {
    operation_key: string;
    from: PontaDeCaixa;
    to: PontaDeCaixa;
    amount: number;
    notes?: string | null;
    /** Q402: saindo de conta bancária sem saldo, reenviar com `true` deixa a conta ficar negativa. */
    confirmar_saldo_negativo?: boolean;
    /** C32: tarifa bancária, só com origem em conta. Vira despesa paga pela conta de origem, no nó de tarifas. */
    fee_amount?: number | null;
    /** R2: a loja da despesa da tarifa; sem ela, vale a única loja ativa da empresa da conta. */
    fee_establishment_id?: string | null;
    /** C36 */
    receipt_ref?: string | null;
  },
): Promise<ActionResult<TransferenciaView>> {
  const negBase = await exigir(db, ator, "vendedor_da_loja", "transferir entre caixas");
  if (negBase) return negBase;
  escritaComDataDeHoje(); // a transferência e a tarifa gravam sempre com a data de hoje
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const gravada = await transferenciaGravada(db, ator, chave);
  if (gravada) return gravada;

  const origem = resolverPonta(input.from, "from");
  if (!origem.ok) return origem;
  const destino = resolverPonta(input.to, "to");
  if (!destino.ok) return destino;
  if (origem.data.gerenciaId === destino.data.gerenciaId && origem.data.contaId === destino.data.contaId) {
    return fail("VALIDATION_ERROR", "A origem e o destino precisam ser diferentes.", 422, "to");
  }
  if (!numero(input.amount) || centavos(input.amount) <= 0) {
    return fail("VALIDATION_ERROR", "O valor da transferência deve ser maior que zero.", 422, "amount");
  }
  const valorCent = centavos(input.amount);
  if (input.fee_amount != null && (!numero(input.fee_amount) || centavos(input.fee_amount) < 0 || input.fee_amount > 9999999999.99)) {
    return fail("VALIDATION_ERROR", "A tarifa deve ser zero ou mais.", 422, "fee_amount");
  }
  const tarifaCent = input.fee_amount == null ? 0 : centavos(input.fee_amount);
  if (tarifaCent > 0 && origem.data.gerenciaId) {
    return fail("VALIDATION_ERROR", "A tarifa só vale quando o dinheiro sai de uma conta bancária.", 422, "fee_amount");
  }
  if (input.receipt_ref != null && typeof input.receipt_ref !== "string") {
    return fail("VALIDATION_ERROR", "O comprovante deve ser um texto.", 422, "receipt_ref");
  }
  const comprovante = typeof input.receipt_ref === "string" && input.receipt_ref.trim() ? input.receipt_ref.trim() : null;
  if (comprovante && comprovante.length > 60) {
    return fail("VALIDATION_ERROR", "O comprovante deve ter até 60 caracteres.", 422, "receipt_ref");
  }

  // Q92 revista: sai da gerência quem é gestor daquela loja; sai de conta quem cuida das contas.
  if (origem.data.gerenciaId) {
    const loja = await acharLojaParaEscrita(db, ator, origem.data.gerenciaId);
    if (!loja.ok) return fail(loja.code, loja.message, loja.status, "from");
    const negGestor = await exigir(db, ator, "gestor_da_loja", "levar o dinheiro da gerência", loja.data.id);
    if (negGestor) return negGestor;
  } else {
    const negConta = await exigir(db, ator, "conta", "transferir saindo de uma conta bancária");
    if (negConta) return negConta;
    const conta = await db.bankAccount.findFirst({ where: { id: origem.data.contaId as string }, select: { archived_at: true } });
    if (!conta) return NAO_ACHADO("Conta de origem", "from");
  }
  if (destino.data.gerenciaId) {
    // Ninguém manda dinheiro à gerência de loja fora do seu alcance.
    const negDestino = await exigir(db, ator, "vendedor_da_loja", "levar dinheiro para a gerência dessa loja", destino.data.gerenciaId);
    if (negDestino) return negDestino;
    const loja = await db.establishment.findFirst({ where: { id: destino.data.gerenciaId }, select: { archived_at: true } });
    if (!loja || loja.archived_at) return fail("VALIDATION_ERROR", "Escolha uma loja ativa para receber.", 422, "to");
  } else {
    const conta = await db.bankAccount.findFirst({ where: { id: destino.data.contaId as string }, select: { archived_at: true } });
    if (!conta || conta.archived_at) return fail("VALIDATION_ERROR", "Escolha uma conta ativa para receber.", 422, "to");
  }
  const notas = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : null;

  try {
    const t = await runSerializableTenantTransaction(db, async (tx) => {
      // O dinheiro não atravessa empresas.
      const { gerenciaId: gOrigem, contaId: cOrigem } = origem.data;
      const { gerenciaId: gDestino, contaId: cDestino } = destino.data;
      const outraEmpresa =
        gOrigem && cDestino
          ? await exigirMesmaEmpresa(tx, gOrigem, cDestino)
          : cOrigem && gDestino
            ? await exigirMesmaEmpresa(tx, gDestino, cOrigem)
            : cOrigem && cDestino
              ? await exigirMesmaEmpresaDeContas(tx, cOrigem, cDestino)
              : gOrigem && gDestino
                ? await exigirMesmaEmpresaDeLojas(tx, gOrigem, gDestino)
                : null;
      if (outraEmpresa) throw new RecusaCaixa({ ...outraEmpresa, message: FRASE_ENTRE_EMPRESAS, field: "to" });
      return gravarTransferenciaNaTx(tx, ator, {
        chave,
        origem: origem.data,
        destino: destino.data,
        valorCent,
        notas,
        comprovante,
        tarifaCent,
        feeEstablishmentId: input.fee_establishment_id,
        confirmarSaldoNegativo: input.confirmar_saldo_negativo,
        historico: (de, para) => ({
          action: "caixa.transferir",
          establishment_id: origem.data.gerenciaId ?? destino.data.gerenciaId,
          summary: `Transferiu ${dinheiro(valorCent / 100)} da ${de} para a ${para}${comprovante ? ` (comprovante ${comprovante})` : ""}`,
        }),
      });
    });
    return ok(viewDaTransferencia(t, false));
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    if (ehErroUnico(err)) {
      const igual = await transferenciaGravada(db, ator, chave);
      if (igual) return igual;
    }
    throw err;
  }
}

export type TransferenciaDaListaView = Omit<TransferenciaView, "replayed"> & {
  occurred_on: string;
  from_name: string;
  to_name: string;
  created_by_user_id: string | null;
  created_by_name: string | null;
  reversed: boolean;
  /** Ver não implica poder estornar. */
  can_reverse: boolean;
  /** Só na transferência entre empresas. */
  reverse_blocked_reason: string | null;
  entre_empresas: "emprestimo" | "devolucao" | null;
};

const PERIODO_MAXIMO_DA_LISTA_DE_TRANSFERENCIAS = 92;
const TETO_DA_LISTA_DE_TRANSFERENCIAS = 500;

/** Transferências do período (pelo dia de criação em Brasília); cada linha só para quem passa em `transferenciaVisivel`. */
export async function listarTransferenciasAction(
  db: TenantPrismaClient,
  ator: Ator,
  // `teto` só existe para o teste provar o corte sem criar 501 transferências; as rotas nunca o passam.
  input: { de: Date; ate: Date; company_id?: string; establishment_id?: string; teto?: number },
): Promise<ActionResult<TransferenciaDaListaView[]>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "ver as transferências");
  if (neg) return neg;
  if (!dataValida(input?.de)) return fail("VALIDATION_ERROR", "Informe uma data inicial válida.", 422, "de");
  if (!dataValida(input?.ate)) return fail("VALIDATION_ERROR", "Informe uma data final válida.", 422, "ate");
  const dia0 = Date.UTC(input.de.getUTCFullYear(), input.de.getUTCMonth(), input.de.getUTCDate());
  const dia1 = Date.UTC(input.ate.getUTCFullYear(), input.ate.getUTCMonth(), input.ate.getUTCDate());
  if (dia1 < dia0) return fail("VALIDATION_ERROR", "A data final não pode ser antes da inicial.", 422, "ate");
  if ((dia1 - dia0) / 86_400_000 + 1 > PERIODO_MAXIMO_DA_LISTA_DE_TRANSFERENCIAS) {
    return fail("VALIDATION_ERROR", `O período é de até ${PERIODO_MAXIMO_DA_LISTA_DE_TRANSFERENCIAS} dias.`, 422, "ate");
  }
  const rec = await recorteDaEmpresa(db, input.company_id);
  if (!rec.ok) return rec;
  const recorte = rec.data;
  const lojaId = input.establishment_id || undefined;
  if (lojaId) {
    const fora = await recusaDeLojaForaDoAlcance(db, ator, lojaId, recorte?.lojas ?? null);
    if (fora) return fora;
  }
  // São Paulo é UTC-3 fixo: o dia começa às 03:00 UTC.
  const desde = new Date(dia0 + 3 * 3_600_000);
  const ateInstante = new Date(dia1 + 86_400_000 + 3 * 3_600_000);
  const daEmpresa = recorte
    ? {
        OR: [
          { from_bank_account_id: { in: [...recorte.contas] } },
          { to_bank_account_id: { in: [...recorte.contas] } },
          { from_manager_establishment_id: { in: [...recorte.lojas] } },
          { to_manager_establishment_id: { in: [...recorte.lojas] } },
          { from_establishment_id: { in: [...recorte.lojas] } },
          { to_establishment_id: { in: [...recorte.lojas] } },
        ],
      }
    : {};
  const linhas = await db.cashTransfer.findMany({
    where: { created_at: { gte: desde, lt: ateInstante }, ...daEmpresa },
    include: COM_TARIFA,
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
  });
  // Q697: com loja, a transferência precisa de uma ponta nela ou numa conta que vale para ela. A conta arquivada
  // também conta: é histórico.
  let daLoja = linhas;
  if (lojaId) {
    const contas = new Set(
      (await db.bankAccount.findMany({ where: contaValeNaLojaWhere(lojaId), select: { id: true } })).map((c) => c.id),
    );
    daLoja = linhas.filter(
      (l) =>
        [l.from_establishment_id, l.from_manager_establishment_id, l.to_establishment_id, l.to_manager_establishment_id].includes(lojaId) ||
        [l.from_bank_account_id, l.to_bank_account_id].some((c) => !!c && contas.has(c)),
    );
  }
  // A visibilidade vem ANTES do teto: o corte nunca troca uma linha que o papel vê por uma que ele não vê.
  const visiveis: typeof linhas = [];
  for (const l of daLoja) if (await transferenciaVisivel(db, ator, l)) visiveis.push(l);
  if (visiveis.length > (input.teto ?? TETO_DA_LISTA_DE_TRANSFERENCIAS)) {
    return fail("VALIDATION_ERROR", "Muitas transferências no período: reduza o intervalo.", 422, "ate");
  }

  const contaIds = [...new Set(visiveis.flatMap((l) => [l.from_bank_account_id, l.to_bank_account_id]).filter((x): x is string => !!x))];
  const lojaIds = [
    ...new Set(
      visiveis
        .flatMap((l) => [l.from_manager_establishment_id, l.to_manager_establishment_id, l.from_establishment_id, l.to_establishment_id])
        .filter((x): x is string => !!x),
    ),
  ];
  const caixaIds = [...new Set(visiveis.flatMap((l) => [l.from_cash_register_id, l.to_cash_register_id]).filter((x): x is string => !!x))];
  const userIds = [...new Set(visiveis.map((l) => l.created_by_user_id).filter((x): x is string => !!x))];
  const [contas, lojas, caixas, usuarios] = await Promise.all([
    contaIds.length ? db.bankAccount.findMany({ where: { id: { in: contaIds } }, select: { id: true, name: true } }) : [],
    lojaIds.length ? db.establishment.findMany({ where: { id: { in: lojaIds } }, select: { id: true, name: true } }) : [],
    caixaIds.length ? db.cashRegister.findMany({ where: { id: { in: caixaIds } }, select: { id: true, number: true } }) : [],
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
  ]);
  const nomeConta = new Map(contas.map((c) => [c.id, c.name]));
  const nomeLoja = new Map(lojas.map((l) => [l.id, l.name]));
  const numeroDoCaixa = new Map(caixas.map((c) => [c.id, c.number]));
  const nomeUsuario = new Map(usuarios.map((u) => [u.id, u.name]));
  const nome = (contaId: string | null, lojaId: string | null, caixaId: string | null = null, lojaDaGaveta: string | null = null) =>
    caixaId
      ? `Caixa ${numeroDoCaixa.get(caixaId) ?? "?"} da ${nomeLoja.get(lojaDaGaveta ?? "") ?? "loja"}`
      : contaId
        ? (nomeConta.get(contaId) ?? "Conta")
        : `Gerência da ${nomeLoja.get(lojaId ?? "") ?? "loja"}`;

  const podeEstornar = new Map<string, boolean>();
  const entreEmpresas = new Map<string, string>();
  const tipoEntreEmpresas = new Map<string, "emprestimo" | "devolucao">();
  for (const l of visiveis) {
    if (await transferenciaEhEntreEmpresas(db, l)) {
      const devolucao = await transferenciaEhDevolucao(db, l.id);
      tipoEntreEmpresas.set(l.id, devolucao ? "devolucao" : "emprestimo");
      entreEmpresas.set(l.id, devolucao ? MOTIVO_DEVOLUCAO_NAO_ESTORNA : MOTIVO_ENTRE_EMPRESAS_NAO_ESTORNA);
    }
    const entreGavetas = !!l.from_cash_register_id && !!l.to_cash_register_id;
    podeEstornar.set(l.id, !entreGavetas && !entreEmpresas.has(l.id) && (await negarEstorno(db, ator, l)) === null);
  }

  return ok(
    visiveis.map((l) => {
      const { replayed: _replayed, ...v } = viewDaTransferencia(l, false);
      return {
        can_reverse: podeEstornar.get(l.id) === true,
        reverse_blocked_reason: entreEmpresas.get(l.id) ?? null,
        entre_empresas: tipoEntreEmpresas.get(l.id) ?? null,
        ...v,
        occurred_on: new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(l.created_at),
        from_name: nome(l.from_bank_account_id, l.from_manager_establishment_id, l.from_cash_register_id, l.from_establishment_id),
        to_name: nome(l.to_bank_account_id, l.to_manager_establishment_id, l.to_cash_register_id, l.to_establishment_id),
        created_by_user_id: l.created_by_user_id,
        created_by_name: l.created_by_user_id ? (nomeUsuario.get(l.created_by_user_id) ?? null) : null,
        reversed: l.reversed_at !== null,
      };
    }),
  );
}

/** Regra de ESTORNAR: as permissões de quem transferiu. Nulo quando pode. */
async function negarEstorno(
  db: TenantPrismaClient,
  ator: Ator,
  alvo: { from_manager_establishment_id: string | null; to_manager_establishment_id: string | null },
): Promise<ActionResult<never> | null> {
  if (alvo.from_manager_establishment_id) {
    const loja = await acharLojaParaEscrita(db, ator, alvo.from_manager_establishment_id);
    if (!loja.ok) return loja;
    const negGestor = await exigir(db, ator, "gestor_da_loja", "levar o dinheiro de volta à gerência", loja.data.id);
    if (negGestor) return negGestor;
  } else {
    const negConta = await exigir(db, ator, "conta", "estornar uma transferência que saiu de uma conta bancária");
    if (negConta) return negConta;
  }
  if (alvo.to_manager_establishment_id) {
    const negDestino = await exigir(db, ator, "vendedor_da_loja", "tirar o dinheiro da gerência dessa loja", alvo.to_manager_establishment_id);
    if (negDestino) return negDestino;
  }
  return null;
}

/** Verdadeiro quando as duas pontas são contas de empresas diferentes (conta sem empresa não conta). */
export async function transferenciaEhEntreEmpresas(
  db: TenantPrismaClient,
  t: { from_bank_account_id: string | null; to_bank_account_id: string | null },
): Promise<boolean> {
  if (!t.from_bank_account_id || !t.to_bank_account_id) return false;
  const contas = await db.bankAccount.findMany({
    where: { id: { in: [t.from_bank_account_id, t.to_bank_account_id] } },
    select: { id: true, company_id: true },
  });
  const de = contas.find((c) => c.id === t.from_bank_account_id)?.company_id ?? null;
  const para = contas.find((c) => c.id === t.to_bank_account_id)?.company_id ?? null;
  return de !== null && para !== null && de !== para;
}

const TRANSFERENCIA_JA_ESTORNADA = () => fail("TRANSFER_ALREADY_REVERSED", "Essa transferência já foi estornada.", 409);

/** Núcleo do estorno, na transação do chamador. Permissão, visibilidade e idempotência são de quem chama. */
export async function gravarEstornoDeTransferenciaNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  p: {
    alvoId: string;
    motivo: string;
    chave: string;
    confirmarSaldoNegativo?: boolean;
    /** Nulo: quem chama grava o Histórico na mesma transação. */
    historico: ((t: { valorCent: number; comTarifa: boolean; lojaId: string | null }) => { action: AcaoDoHistorico; summary: string }) | null;
  },
) {
  const alvo = { id: p.alvoId };
  const { motivo, chave } = p;
  const input = { confirmar_saldo_negativo: p.confirmarSaldoNegativo };
  const jaEstornada = TRANSFERENCIA_JA_ESTORNADA;
  const leitor = tx as unknown as TenantPrismaClient;
  const atual = await tx.cashTransfer.findFirst({ where: { id: alvo.id } });
  if (!atual) throw new RecusaCaixa(NAO_ACHADO("Transferência", "id"));
  if (atual.reversed_at) throw new RecusaCaixa(jaEstornada());
  const valorCent = centavos(decToNum(atual.amount) ?? 0);
  const agora = new Date();

  // O saldo do destino é conferido antes de gravar qualquer coisa.
  if (atual.to_manager_establishment_id) {
    const saldo = await saldoDaGerencia(leitor, atual.to_manager_establishment_id);
    if (saldo < valorCent) {
      throw new RecusaCaixa(
        fail(
          "INSUFFICIENT_CASH",
          `Saldo insuficiente no destino: há ${brl(saldo / 100)} e o estorno tira ${brl(valorCent / 100)}.`,
          409,
          "amount",
        ),
      );
    }
  } else if (atual.to_bank_account_id) {
    const saldo = (await saldosParaConferir(leitor)).get(atual.to_bank_account_id) ?? { hoje: 0, com_agendados: 0 };
    const negativo = recusaDeSaldoNegativo(saldo, valorCent, ehInstanteFuturo(agora), input.confirmar_saldo_negativo, "amount");
    if (negativo) throw new RecusaCaixa(negativo);
  }

  const nota = `Estorno da transferência: ${motivo}`;
  const comum = { amount: valorCent / 100, origin: "transferencia" as const, occurred_at: agora, cash_transfer_id: atual.id, notes: nota, created_by_user_id: ator.id };
  await tx.cashMovement.create({
    data: scoped({
      ...comum,
      manager_establishment_id: atual.from_manager_establishment_id,
      bank_account_id: atual.from_bank_account_id,
      direction: "entrada" as const,
    }),
  });
  await tx.cashMovement.create({
    data: scoped({
      ...comum,
      manager_establishment_id: atual.to_manager_establishment_id,
      bank_account_id: atual.to_bank_account_id,
      direction: "saida" as const,
    }),
  });

  if (atual.fee_entry_id) {
    const tarifa = await tx.financialEntry.findFirst({
      where: { id: atual.fee_entry_id },
      select: { id: true, establishment_id: true, entry_type: true, emporio_manual_description: true, amount: true, status: true },
    });
    // Tarifa já estornada à parte (pelo lançamento direto): o dinheiro dela já voltou, não se estorna de novo.
    if (tarifa && tarifa.status !== "cancelled") {
      try {
        await estornarLancamentoDiretoNaTx(tx, ator, tarifa, `Estorno da transferência: ${motivo}`, `${chave}:tarifa`, true);
      } catch (err) {
        if (err instanceof RecusaDespesa) throw new RecusaCaixa(err.recusa);
        throw err;
      }
    }
  }

  const lojaDoHistorico = atual.from_manager_establishment_id ?? atual.to_manager_establishment_id;
  if (p.historico) {
    const frase = p.historico({ valorCent, comTarifa: !!atual.fee_entry_id, lojaId: lojaDoHistorico });
    await registrarNoHistorico(tx, ator, {
      action: frase.action,
      establishment_id: lojaDoHistorico,
      target_type: "caixa",
      target_id: atual.id,
      summary: frase.summary,
    });
  }
  // Guarda contra o estorno duplo: só o primeiro a marcar vence (a leitura acima pode ser de antes do outro).
  const marcada = await tx.cashTransfer.updateMany({
    where: { id: atual.id, reversed_at: null },
    data: { reversed_at: agora, reversed_reason: motivo, reversed_by_user_id: ator.id, reversed_operation_key: chave },
  });
  if (marcada.count === 0) throw new RecusaCaixa(jaEstornada());
  const gravada = await tx.cashTransfer.findFirst({ where: { id: atual.id }, include: COM_TARIFA });
  if (!gravada) throw new Error("Transferência estornada não encontrada.");
  return gravada;
}

/**
 * C33: estorna a transferência e a tarifa, na data de hoje. Destino sem saldo recusa: gerência com `INSUFFICIENT_CASH`,
 * conta com `SALDO_NEGATIVO_CONFIRMAR` (Q402).
 */
export async function estornarTransferenciaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason: string; operation_key: string; confirmar_saldo_negativo?: boolean },
): Promise<ActionResult<TransferenciaView>> {
  const negBase = await exigir(db, ator, "vendedor_da_loja", "estornar uma transferência");
  if (negBase) return negBase;
  escritaComDataDeHoje(); // o estorno grava na data de hoje; os movimentos originais não são tocados
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("REASON_REQUIRED", "Diga o motivo do estorno.", 422, "reason");
  if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo deve ter até 300 caracteres.", 422, "reason");
  const chave = typeof input?.operation_key === "string" ? input.operation_key.trim() : "";
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const achar = (tx: TenantPrismaClient) =>
    typeof id === "string" && id ? tx.cashTransfer.findFirst({ where: { id }, include: COM_TARIFA }) : Promise.resolve(null);
  const alvo = await achar(db);
  if (!alvo || !(await transferenciaVisivel(db, ator, alvo))) return NAO_ACHADO("Transferência", "id");
  // C180: a passagem de dinheiro entre gavetas não se estorna: devolve-se passando de volta.
  if (alvo.from_cash_register_id && alvo.to_cash_register_id) {
    return fail("VALIDATION_ERROR", "A transferência entre gavetas não tem estorno: transfira de volta.", 422);
  }
  // Entre empresas deixa títulos espelhados: só se estorna por `estornarTransferenciaEntreEmpresasAction`.
  if (await transferenciaEhEntreEmpresas(db, alvo)) {
    return fail("EMPRESAS_DIFERENTES", (await transferenciaEhDevolucao(db, alvo.id)) ? MOTIVO_DEVOLUCAO_NAO_ESTORNA : MOTIVO_ENTRE_EMPRESAS_NAO_ESTORNA, 409, "id");
  }

  const repetida = async (): Promise<ActionResult<TransferenciaView> | null> => {
    const usada = await db.cashTransfer.findFirst({ where: { reversed_operation_key: chave }, include: COM_TARIFA });
    if (!usada) return null;
    return usada.id === alvo.id
      ? ok(viewDaTransferencia(usada, true))
      : fail("CONFLICT", "Essa chave de operação já foi usada em outro estorno.", 409, "operation_key");
  };
  const igual = await repetida();
  if (igual) return igual;
  const jaEstornada = () => fail("TRANSFER_ALREADY_REVERSED", "Essa transferência já foi estornada.", 409);
  if (alvo.reversed_at) return jaEstornada();

  const negEstorno = await negarEstorno(db, ator, alvo);
  if (negEstorno) return negEstorno;

  try {
    const t = await runSerializableTenantTransaction(db, async (tx) => {
      return gravarEstornoDeTransferenciaNaTx(tx, ator, {
        alvoId: alvo.id,
        motivo,
        chave,
        confirmarSaldoNegativo: input.confirmar_saldo_negativo,
        historico: ({ valorCent, comTarifa }) => ({
          action: "caixa.estornar_transferencia",
          summary: `Estornou a transferência de ${dinheiro(valorCent / 100)}${comTarifa ? " e a tarifa dela" : ""}: ${motivo}`,
        }),
      });
    });
    return ok(viewDaTransferencia(t, false));
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    if (ehErroUnico(err)) {
      const outra = await repetida();
      if (outra) return outra;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Conferência da gaveta (F3b, Q93)
// ---------------------------------------------------------------------------

/** "sem diferença" ou "sobra de R$ 5,00" / "falta de R$ 5,00", para a frase do Histórico. */
export function fraseDaDiferenca(diffCent: number): string {
  return diffCent === 0 ? "sem diferença" : `${diffCent > 0 ? "sobra" : "falta"} de ${dinheiro(Math.abs(diffCent) / 100)}`;
}

/**
 * A regra da diferença (Q93), única para conferência livre, abertura e encerramento: diferença exige justificativa
 * (lança `RecusaCaixa`), ajusta o caixa e lança "Diferença de caixa". Rode dentro da transação da escrita.
 */
export async function contarCaixa(
  tx: TenantTransactionClient,
  ator: Ator,
  c: {
    establishment_id: string;
    cash_register_id: string;
    cash_session_id: string;
    kind: "abertura" | "livre" | "encerramento";
    esperadoCent: number;
    contadoCent: number;
    justificativa: string | null;
    agora: Date;
  },
): Promise<{ id: string; diffCent: number }> {
  const diffCent = c.contadoCent - c.esperadoCent;
  if (diffCent !== 0 && !c.justificativa) {
    throw new RecusaCaixa(
      fail(
        "VALIDATION_ERROR",
        `A gaveta tem ${diffCent > 0 ? "sobra" : "falta"} de ${brl(Math.abs(diffCent) / 100)}: diga o motivo.`,
        422,
        "justification",
      ),
    );
  }
  const contagem = await tx.cashCount.create({
    data: scoped({
      establishment_id: c.establishment_id,
      cash_register_id: c.cash_register_id,
      cash_session_id: c.cash_session_id,
      kind: c.kind,
      expected: c.esperadoCent / 100,
      counted: c.contadoCent / 100,
      difference: diffCent / 100,
      justification: c.justificativa,
      counted_at: c.agora,
      created_by_user_id: ator.id,
    }),
  });
  if (diffCent !== 0) {
    const sobra = diffCent > 0;
    const lancamento = await createLinkedEntry(tx, {
      entry_type: sobra ? "income" : "expense",
      category: CATEGORIA_DIFERENCA_CAIXA,
      amount: Math.abs(diffCent) / 100,
      related_module: "emporio",
      related_id: contagem.id,
      occurred_at: c.agora,
      status: "paid",
      establishment_id: c.establishment_id,
      emporio_cost_center_id: await idDoCentroDeSistema(tx, chaveDeSistemaPara(CATEGORIA_DIFERENCA_CAIXA, sobra ? "income" : "expense")),
      payment_method: "dinheiro",
    });
    const fp = await tx.financialPayment.findFirst({ where: { entry_id: lancamento.id }, select: { id: true } });
    await tx.cashMovement.create({
      data: scoped({
        establishment_id: c.establishment_id,
        cash_register_id: c.cash_register_id,
        cash_session_id: c.cash_session_id,
        bank_account_id: null,
        direction: sobra ? ("entrada" as const) : ("saida" as const),
        amount: Math.abs(diffCent) / 100,
        origin: "conferencia" as const,
        occurred_at: c.agora,
        cash_count_id: contagem.id,
        financial_payment_id: fp?.id ?? null,
        notes: c.justificativa,
        created_by_user_id: ator.id,
      }),
    });
  }
  return { id: contagem.id, diffCent };
}

/** Conferência livre (Q35, Q93): exige turno e não o encerra. Sem `cash_register_id`, `resolverTurno` escolhe o da loja. */
export async function conferirGavetaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { cash_register_id?: string | null; establishment_id?: string | null; counted: number; justification?: string | null },
): Promise<ActionResult<ConferenciaView>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "conferir a gaveta");
  if (neg) return neg;
  escritaComDataDeHoje(); // a contagem e a diferença gravam com o instante de agora
  const pedido = texto(input?.cash_register_id);
  let lojaId = texto(input?.establishment_id);
  if (pedido) {
    const caixa = await db.cashRegister.findFirst({ where: { id: pedido }, select: { establishment_id: true } });
    if (!caixa) return NAO_ACHADO("Caixa", "cash_register_id");
    lojaId = caixa.establishment_id;
  } else if (!lojaId) {
    return fail("VALIDATION_ERROR", "Escolha o caixa.", 422, "cash_register_id");
  }
  const loja = await acharLojaParaEscrita(db, ator, lojaId);
  if (!loja.ok) return loja;
  const negLoja = await exigir(db, ator, "vendedor_da_loja", "conferir a gaveta", loja.data.id);
  if (negLoja) return negLoja;
  if (!numero(input.counted) || centavos(input.counted) < 0) {
    return fail("VALIDATION_ERROR", "Informe quanto há na gaveta (zero ou mais).", 422, "counted");
  }
  const contadoCent = centavos(input.counted);
  const justificativa = typeof input.justification === "string" && input.justification.trim() ? input.justification.trim() : null;
  const soProprio = soOProprioTurno(await papelDoEmporio(db, ator));
  const naoEMeu = () => new RecusaCaixa(fail("FORBIDDEN", "Você só confere a gaveta do caixa que abriu.", 403, "cash_register_id"));

  try {
    const id = await runSerializableTenantTransaction(db, async (tx) => {
      // Antes de resolver o turno: caixa fechado também responde 403 (Q628).
      if (soProprio && pedido && !(await tx.cashSession.findFirst({ where: { open_register_id: pedido, opened_by_user_id: ator.id }, select: { id: true } }))) {
        throw naoEMeu();
      }
      const turno = await resolverTurno(tx, ator, loja.data.id, pedido ?? undefined, "exige");
      if (!turno.ok) throw new RecusaCaixa(turno);
      if (!turno.turno) throw new Error("resolverTurno no modo exige devolveu turno nulo");
      const { id: sessaoId, cash_register_id: caixaId } = turno.turno;
      if (soProprio && !(await tx.cashSession.findFirst({ where: { id: sessaoId, opened_by_user_id: ator.id }, select: { id: true } }))) {
        throw naoEMeu();
      }
      const esperadoCent = await saldoDoCaixa(tx as unknown as TenantPrismaClient, caixaId);
      const caixa = await tx.cashRegister.findFirst({ where: { id: caixaId }, select: { number: true } });
      const conferencia = await contarCaixa(tx, ator, {
        establishment_id: loja.data.id,
        cash_register_id: caixaId,
        cash_session_id: sessaoId,
        kind: "livre",
        esperadoCent,
        contadoCent,
        justificativa,
        agora: new Date(),
      });
      await registrarNoHistorico(tx, ator, {
        action: "caixa.conferir",
        establishment_id: loja.data.id,
        target_type: "gaveta",
        target_id: conferencia.id,
        summary: `Conferiu o Caixa ${caixa?.number ?? ""} da ${loja.data.name}: ${dinheiro(contadoCent / 100)}, ${fraseDaDiferenca(conferencia.diffCent)}`,
      });
      return conferencia.id;
    });
    const c = await db.cashCount.findFirst({ where: { id }, include: { establishment: { select: { name: true } } } });
    return c ? ok(viewDaConferencia(c)) : NAO_ACHADO("Conferência");
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
}

export async function listarConferenciasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; limit?: number; page?: number; per_page?: number; order?: "asc" | "desc" } = {},
): Promise<ActionResult<{ linhas: ConferenciaView[]; total: number; page: number; per_page: number }>> {
  const semFiscal = await recusarFiscal(db, ator, "as conferências do caixa");
  if (semFiscal) return semFiscal;
  const pg = lerPagina(opts, "conferências");
  if (!pg.ok) return pg;
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const where = {
    ...(opts.establishment_id ? { establishment_id: opts.establishment_id } : filtroDeLojas(visiveis)),
    ...(soOProprioTurno(await papelDoEmporio(db, ator)) ? { cash_session: { opened_by_user_id: ator.id } } : {}),
  };
  const total = await db.cashCount.count({ where });
  const { page, skip, take } = recortar(total, pg.data);
  const o = pg.data.order;
  const linhas = await db.cashCount.findMany({
    where,
    include: { establishment: { select: { name: true } } },
    orderBy: [{ counted_at: o }, { created_at: o }, { id: o }],
    skip,
    take,
  });
  return ok({ linhas: linhas.map(viewDaConferencia), total, page, per_page: pg.data.porPagina });
}
