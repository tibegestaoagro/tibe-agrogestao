import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { EmporioSeller, Prisma } from "@/generated/prisma/client";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { haviaNoDia, piorSaldoDesde, saldosParaConferir } from "@/lib/actions/emporio-caixa";
import { exigir, papelDoEmporio, pode, recusaDe, type PapelContexto } from "@/lib/emporio/papel";
import { dinheiro, diferencas, registrarNoHistorico } from "@/lib/emporio/historico";
import { fimDeHojeEmBrasilia } from "@/lib/emporio/data-da-baixa";
import { resolverTurno } from "@/lib/emporio/turno";
import { empresaDaConta, empresaDaLoja, guardaDoPeriodo, semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { ehInstanteFuturo, recusaDeSaldoNegativo } from "@/lib/emporio/baixas";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { decToNum, isoOrNull } from "@/lib/serialize";

/**
 * O vendedor do Empório (Q491 a Q494): cadastro próprio, com percentual de comissão opcional e, se quiser, ligado a um
 * usuário do sistema (no máximo um vendedor por usuário). O saldo nunca é gravado (invariante 2): é a soma de
 * `EmporioSale.seller_commission` das vendas ativas, menos o `seller_commission` das devoluções delas, menos os
 * `EmporioSellerPayment` não cancelados. Pagar a comissão não gera `FinancialEntry` (Q494): só a saída de caixa.
 */

export type SellerInput = {
  name?: string | null;
  phone?: string | null;
  document?: string | null;
  notes?: string | null;
  commission_pct?: number | null;
  user_id?: string | null;
};

export type SellerView = {
  id: string;
  name: string;
  phone: string | null;
  document: string | null;
  notes: string | null;
  commission_pct: number | null;
  user_id: string | null;
  user_name: string | null;
  archived_at: string | null;
  /** Nulo para quem não vê a comissão (Q672). */
  balance: number | null;
  /** Falso: `commission_pct`, `balance` e o extrato foram escondidos (Q672). */
  commission_visible: boolean;
};

export type SellerStatementLine = {
  /**
   * `comissao` soma ao saldo; `devolucao` (comissão que voltou) e `pagamento` subtraem; `pagamento_cancelado` soma de
   * volta (aparece junto do `pagamento` que desfez, na data do cancelamento). O `amount` é sempre positivo.
   */
  kind: "comissao" | "devolucao" | "pagamento" | "pagamento_cancelado";
  date: string;
  amount: number;
  sale_id: string | null;
  sale_number: number | null;
  payment_id: string | null;
  /** Só no pagamento: de onde saiu o dinheiro. */
  paid_from: { establishment_id: string | null; establishment_name: string | null; bank_account_id: string | null; bank_account_name: string | null } | null;
  notes: string | null;
};

export type SellerPaymentView = {
  id: string;
  seller_id: string;
  amount: number;
  paid_at: string;
  establishment_id: string | null;
  bank_account_id: string | null;
  cash_register_id: string | null;
  notes: string | null;
  operation_key: string;
  canceled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
};

export type SellerPaymentInput = {
  operation_key: string;
  amount: number;
  paid_at?: Date | null;
  paid_from?: { establishment_id?: string | null; bank_account_id?: string | null; cash_register_id?: string | null } | null;
  notes?: string | null;
  /** Q402: confirma que a conta bancária pode ficar negativa com o pagamento. */
  confirmar_saldo_negativo?: boolean;
};

const NAO_ACHADO = () => fail("NOT_FOUND", "Vendedor não encontrado.", 404);

const ROTULOS: Record<string, string> = {
  name: "Nome",
  phone: "Telefone",
  document: "CPF/CNPJ",
  notes: "Observações",
  commission_pct: "Comissão (%)",
  user_id: "Usuário do sistema",
};
const mascarar = (v: unknown) => (v ? "informado" : null);
const PESSOAIS = { document: mascarar, phone: mascarar };

const centavos = (v: number) => Math.round(v * 100);
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const textoOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const ehErroUnico = (e: unknown) => (e as { code?: unknown })?.code === "P2002";

class AbortarPagamento extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("pagamento abortado");
  }
}

type SellerComUsuario = EmporioSeller & { user?: { name: string } | null };

function serializar(s: SellerComUsuario, saldoEmCentavos: number): SellerView {
  return {
    id: s.id,
    name: s.name,
    phone: s.phone,
    document: s.document,
    notes: s.notes,
    commission_pct: decToNum(s.commission_pct),
    user_id: s.user_id,
    user_name: s.user?.name ?? null,
    archived_at: isoOrNull(s.archived_at),
    balance: saldoEmCentavos / 100,
    commission_visible: true,
  };
}

/** Q672: o recorte de quem não passa em `ve_comissao`; o banco não muda. */
function recortarVendedor(c: PapelContexto, v: SellerView): SellerView {
  return pode(c, "ve_comissao") ? v : { ...v, commission_pct: null, balance: null, commission_visible: false };
}

/** Q672: enviar a chave `commission_pct` (até nula) sem ver a comissão é recusa. */
function recusarPercentualDeQuemNaoVe(c: PapelContexto, input: SellerInput | null | undefined): ActionResult<never> | null {
  if (!input || !("commission_pct" in input) || pode(c, "ve_comissao")) return null;
  const r = recusaDe("ve_comissao");
  return r.ok ? r : { ...r, field: "commission_pct" };
}

/**
 * Saldos em centavos de vários vendedores de uma vez: comissão das vendas ativas, menos a das devoluções, menos os
 * pagamentos não cancelados. Pode ficar negativo (venda cancelada depois de a comissão ser paga).
 */
export async function saldoDoVendedorCent(db: TenantPrismaClient, sellerIds: string[]): Promise<Map<string, number>> {
  const saldos = new Map<string, number>(sellerIds.map((id) => [id, 0]));
  if (sellerIds.length === 0) return saldos;
  const comissoes = await db.emporioSale.groupBy({
    by: ["seller_id"],
    where: { seller_id: { in: sellerIds }, canceled_at: null },
    _sum: { seller_commission: true },
  });
  for (const c of comissoes) {
    if (c.seller_id) saldos.set(c.seller_id, (saldos.get(c.seller_id) ?? 0) + centavos(decToNum(c._sum.seller_commission) ?? 0));
  }
  const devolvidos = await db.emporioSaleReturn.findMany({
    where: { seller_commission: { gt: 0 }, sale: { seller_id: { in: sellerIds }, canceled_at: null } },
    select: { seller_commission: true, sale: { select: { seller_id: true } } },
  });
  for (const d of devolvidos) {
    const sid = d.sale.seller_id;
    if (sid) saldos.set(sid, (saldos.get(sid) ?? 0) - centavos(decToNum(d.seller_commission) ?? 0));
  }
  const pagos = await db.emporioSellerPayment.groupBy({
    by: ["seller_id"],
    where: { seller_id: { in: sellerIds }, canceled_at: null },
    _sum: { amount: true },
  });
  for (const p of pagos) {
    saldos.set(p.seller_id, (saldos.get(p.seller_id) ?? 0) - centavos(decToNum(p._sum.amount) ?? 0));
  }
  return saldos;
}

async function visaoDe(db: TenantPrismaClient, s: SellerComUsuario): Promise<SellerView> {
  const saldos = await saldoDoVendedorCent(db, [s.id]);
  return serializar(s, saldos.get(s.id) ?? 0);
}

const COM_USUARIO = { user: { select: { name: true } } } as const;

/** De 0 a 100, até 2 casas. Nulo ou ausente é "sem percentual". */
function percentualInvalido(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v !== "number" || !Number.isFinite(v)) return true;
  if (v < 0 || v > 100) return true;
  return Math.abs(v * 100 - Math.round(v * 100)) > 1e-6;
}
const RECUSA_PERCENTUAL = () =>
  fail("VALIDATION_ERROR", "A comissão deve ficar entre 0 e 100, com no máximo duas casas decimais.", 422, "commission_pct");

/** O usuário precisa ser da conta e estar ativo; e ninguém mais pode ser o vendedor dele. */
async function conferirUsuario(db: TenantPrismaClient, userId: string, vendedorAtualId: string | null): Promise<ActionResult<never> | null> {
  const u = await db.user.findFirst({ where: { id: userId }, select: { active: true } });
  if (!u || !u.active) return fail("INVALID_USER", "Esse usuário não existe ou está desativado.", 422, "user_id");
  const outro = await db.emporioSeller.findFirst({
    where: { user_id: userId, ...(vendedorAtualId ? { id: { not: vendedorAtualId } } : {}) },
    select: { id: true },
  });
  if (outro) return fail("SELLER_USER_TAKEN", "Esse usuário já é o vendedor de outro cadastro.", 409, "user_id");
  return null;
}

export async function cadastrarVendedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: SellerInput,
): Promise<ActionResult<SellerView>> {
  const neg = await exigir(db, ator, "chave:lancar_compra", "cadastrar um vendedor");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastro de um vendedor novo: nasce sem comissão nem pagamento");
  const c = await papelDoEmporio(db, ator);
  const negPct = recusarPercentualDeQuemNaoVe(c, input);
  if (negPct) return negPct;

  const nome = textoOuNulo(input?.name);
  if (!nome) return fail("VALIDATION_ERROR", "Informe o nome do vendedor.", 422, "name");
  if (percentualInvalido(input.commission_pct)) return RECUSA_PERCENTUAL();
  const userId = textoOuNulo(input.user_id);
  if (userId) {
    const recusa = await conferirUsuario(db, userId, null);
    if (recusa) return recusa;
  }

  try {
    const criado = await db.$transaction(async (tx) => {
      const novo = await tx.emporioSeller.create({
        data: scoped({
          name: nome,
          phone: textoOuNulo(input.phone),
          document: textoOuNulo(input.document),
          notes: textoOuNulo(input.notes),
          commission_pct: input.commission_pct ?? null,
          user_id: userId,
        }) as Prisma.EmporioSellerUncheckedCreateInput,
        include: COM_USUARIO,
      });
      await registrarNoHistorico(tx, ator, {
        action: "vendedor.cadastrar",
        target_type: "vendedor",
        target_id: novo.id,
        summary: `Cadastrou o vendedor ${novo.name}`,
      });
      return novo;
    });
    return ok(recortarVendedor(c, serializar(criado, 0)));
  } catch (err) {
    if (ehErroUnico(err)) return fail("SELLER_USER_TAKEN", "Esse usuário já é o vendedor de outro cadastro.", 409, "user_id");
    throw err;
  }
}

/** Edita o vendedor (ausente mantém, nulo limpa o que é opcional; `name` não fica vazio). */
export async function editarVendedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: SellerInput,
): Promise<ActionResult<SellerView>> {
  const neg = await exigir(db, ator, "chave:lancar_compra", "editar um vendedor");
  if (neg) return neg;
  semEfeitoNoPeriodo("edita o cadastro: a comissão das vendas antigas já está gravada nelas, nenhum dinheiro muda");
  const c = await papelDoEmporio(db, ator);
  const negPct = recusarPercentualDeQuemNaoVe(c, input);
  if (negPct) return negPct;

  const atual = await db.emporioSeller.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADO();

  const entrada = (input ?? {}) as Record<string, unknown>;
  const dados: Prisma.EmporioSellerUncheckedUpdateInput = {};
  if ("name" in entrada) {
    const v = textoOuNulo(entrada.name);
    if (!v) return fail("VALIDATION_ERROR", "Informe o nome do vendedor.", 422, "name");
    dados.name = v;
  }
  if ("phone" in entrada) dados.phone = textoOuNulo(entrada.phone);
  if ("document" in entrada) dados.document = textoOuNulo(entrada.document);
  if ("notes" in entrada) dados.notes = textoOuNulo(entrada.notes);
  if ("commission_pct" in entrada) {
    if (percentualInvalido(entrada.commission_pct)) return RECUSA_PERCENTUAL();
    dados.commission_pct = (entrada.commission_pct as number | null | undefined) ?? null;
  }
  if ("user_id" in entrada) {
    const userId = textoOuNulo(entrada.user_id);
    if (userId && userId !== atual.user_id) {
      const recusa = await conferirUsuario(db, userId, id);
      if (recusa) return recusa;
    }
    dados.user_id = userId;
  }

  const guardado = {
    name: atual.name,
    phone: atual.phone,
    document: atual.document,
    notes: atual.notes,
    commission_pct: decToNum(atual.commission_pct),
    user_id: atual.user_id,
  };
  try {
    const novo = await db.$transaction(async (tx) => {
      const r = await tx.emporioSeller.update({ where: { id }, data: dados, include: COM_USUARIO });
      await registrarNoHistorico(tx, ator, {
        action: "vendedor.editar",
        target_type: "vendedor",
        target_id: id,
        summary: `Editou o vendedor ${r.name}`,
        changes: diferencas(
          guardado,
          { name: r.name, phone: r.phone, document: r.document, notes: r.notes, commission_pct: decToNum(r.commission_pct), user_id: r.user_id },
          ROTULOS,
          PESSOAIS,
        ),
      });
      return r;
    });
    return ok(recortarVendedor(c, await visaoDe(db, novo)));
  } catch (err) {
    if (ehErroUnico(err)) return fail("SELLER_USER_TAKEN", "Esse usuário já é o vendedor de outro cadastro.", 409, "user_id");
    throw err;
  }
}

export async function arquivarVendedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  arquivado: boolean,
): Promise<ActionResult<SellerView>> {
  const neg = await exigir(db, ator, "gestor_da_loja", "arquivar um vendedor");
  if (neg) return neg;
  semEfeitoNoPeriodo("arquivar só esconde o cadastro: o saldo segue sendo a soma dos lançamentos");
  const atual = await db.emporioSeller.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADO();

  const novo = await db.$transaction(async (tx) => {
    const r = await tx.emporioSeller.update({ where: { id }, data: { archived_at: arquivado ? new Date() : null }, include: COM_USUARIO });
    await registrarNoHistorico(tx, ator, {
      action: arquivado ? "vendedor.arquivar" : "vendedor.desarquivar",
      target_type: "vendedor",
      target_id: id,
      summary: `${arquivado ? "Arquivou" : "Desarquivou"} o vendedor ${r.name}`,
    });
    return r;
  });
  return ok(await visaoDe(db, novo));
}

export async function listarVendedoresAction(
  db: TenantPrismaClient,
  ator: Ator,
  f: { q?: string; arquivados?: boolean } = {},
): Promise<ActionResult<SellerView[]>> {
  const neg = await exigir(db, ator, "fora_do_caixa", "ver os vendedores");
  if (neg) return neg;

  const termo = (f.q ?? "").trim();
  const where: Prisma.EmporioSellerWhereInput = {
    ...(f.arquivados ? {} : { archived_at: null }),
    ...(termo
      ? {
          OR: [
            { name: { contains: termo, mode: "insensitive" } },
            { phone: { contains: termo } },
            { document: { contains: termo } },
          ],
        }
      : {}),
  };
  const linhas = await db.emporioSeller.findMany({ where, include: COM_USUARIO, orderBy: [{ name: "asc" }, { id: "asc" }] });
  const saldos = await saldoDoVendedorCent(db, linhas.map((l) => l.id));
  const c = await papelDoEmporio(db, ator);
  return ok(linhas.map((l) => recortarVendedor(c, serializar(l, saldos.get(l.id) ?? 0))));
}

/**
 * A leitura da venda e do orçamento: quem vende (o Caixa inclusive) escolhe o vendedor. Só `id`, `name` e `user_id`
 * dos ativos, de todas as lojas da conta (§11.3): saldo, comissão e extrato seguem em `listarVendedoresAction` e
 * `lerVendedorAction`, que o Caixa não enxerga. O `user_id` deixa a tela marcar o vendedor de quem está lançando.
 */
export async function listarVendedoresParaVendaAction(
  db: TenantPrismaClient,
  ator: Ator,
): Promise<ActionResult<{ id: string; name: string; user_id: string | null }[]>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "escolher o vendedor da venda");
  if (neg) return neg;
  const linhas = await db.emporioSeller.findMany({
    where: { archived_at: null },
    select: { id: true, name: true, user_id: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return ok(linhas);
}

export async function lerVendedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<SellerView & { statement: SellerStatementLine[] }>> {
  const neg = await exigir(db, ator, "fora_do_caixa", "ver um vendedor");
  if (neg) return neg;
  const s = await db.emporioSeller.findFirst({ where: { id }, include: COM_USUARIO });
  if (!s) return NAO_ACHADO();

  const vendas = await db.emporioSale.findMany({
    where: { seller_id: id, canceled_at: null, seller_commission: { gt: 0 } },
    select: { id: true, number: true, sold_at: true, seller_commission: true },
  });
  const pagamentos = await db.emporioSellerPayment.findMany({
    where: { seller_id: id },
    include: { establishment: { select: { name: true } }, bank_account: { select: { name: true } } },
  });
  const devolucoes = await db.emporioSaleReturn.findMany({
    where: { seller_commission: { gt: 0 }, sale: { seller_id: id, canceled_at: null } },
    select: { seller_commission: true, returned_at: true, sale: { select: { id: true, number: true } } },
  });

  const deOnde = (p: (typeof pagamentos)[number]): SellerStatementLine["paid_from"] => ({
    establishment_id: p.establishment_id,
    establishment_name: p.establishment?.name ?? null,
    bank_account_id: p.bank_account_id,
    bank_account_name: p.bank_account?.name ?? null,
  });
  const linhas: SellerStatementLine[] = [
    ...vendas.map((v): SellerStatementLine => ({
      kind: "comissao",
      date: v.sold_at.toISOString(),
      amount: decToNum(v.seller_commission) ?? 0,
      sale_id: v.id,
      sale_number: v.number,
      payment_id: null,
      paid_from: null,
      notes: null,
    })),
    ...devolucoes.map((d): SellerStatementLine => ({
      kind: "devolucao",
      date: d.returned_at.toISOString(),
      amount: decToNum(d.seller_commission) ?? 0,
      sale_id: d.sale.id,
      sale_number: d.sale.number,
      payment_id: null,
      paid_from: null,
      notes: null,
    })),
    ...pagamentos.map((p): SellerStatementLine => ({
      kind: "pagamento",
      date: p.paid_at.toISOString(),
      amount: decToNum(p.amount) ?? 0,
      sale_id: null,
      sale_number: null,
      payment_id: p.id,
      paid_from: deOnde(p),
      notes: p.notes,
    })),
    ...pagamentos
      .filter((p) => p.canceled_at)
      .map((p): SellerStatementLine => ({
        kind: "pagamento_cancelado",
        date: (p.canceled_at as Date).toISOString(),
        amount: decToNum(p.amount) ?? 0,
        sale_id: null,
        sale_number: null,
        payment_id: p.id,
        paid_from: deOnde(p),
        notes: p.cancel_reason,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const c = await papelDoEmporio(db, ator);
  return ok({ ...recortarVendedor(c, await visaoDe(db, s)), statement: pode(c, "ve_comissao") ? linhas : [] });
}

/**
 * Q494: paga parte ou toda a comissão. Sai da gaveta do turno aberto ou de uma conta bancária, com a mesma checagem
 * de saldo do pagamento ao franqueado. Não cria `FinancialEntry`. Vendedor arquivado ainda recebe: pode ter saldo.
 */
export async function pagarVendedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: SellerPaymentInput,
): Promise<ActionResult<{ payment: SellerPaymentView; seller: SellerView }>> {
  const neg = await exigir(db, ator, "dinheiro", "pagar a comissão de um vendedor");
  if (neg) return neg;

  const s = await db.emporioSeller.findFirst({ where: { id }, include: COM_USUARIO });
  if (!s) return NAO_ACHADO();

  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const devolver = async (p: Awaited<ReturnType<typeof db.emporioSellerPayment.findFirst>>) => {
    if (!p || p.seller_id !== id) return fail("OPERATION_KEY_REUSED", "Essa chave de operação já foi usada em outro registro.", 409, "operation_key");
    const atualizado = await db.emporioSeller.findFirst({ where: { id }, include: COM_USUARIO });
    return ok({ payment: serializarPagamento(p), seller: await visaoDe(db, atualizado ?? s) });
  };

  // Repetir a chave devolve o pagamento gravado, sem escrever nada.
  const repetido = await db.emporioSellerPayment.findFirst({ where: { operation_key: chave } });
  if (repetido) return devolver(repetido);

  const valor = input?.amount;
  if (typeof valor !== "number" || !Number.isFinite(valor) || centavos(valor) <= 0) {
    return fail("VALIDATION_ERROR", "O valor do pagamento deve ser maior que zero.", 422, "amount");
  }
  const valorC = centavos(valor);
  const quando = input.paid_at ?? new Date();
  if (!(quando instanceof Date) || Number.isNaN(quando.getTime())) {
    return fail("VALIDATION_ERROR", "Informe uma data de pagamento válida.", 422, "paid_at");
  }
  if (quando.getTime() >= fimDeHojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "A data não pode ser futura.", 422, "paid_at");
  }

  const pf = input.paid_from;
  const gavetaId = typeof pf?.establishment_id === "string" && pf.establishment_id.trim() ? pf.establishment_id.trim() : null;
  const contaId = typeof pf?.bank_account_id === "string" && pf.bank_account_id.trim() ? pf.bank_account_id.trim() : null;
  if ((gavetaId === null) === (contaId === null)) {
    return fail("VALIDATION_ERROR", "Diga de onde saiu o dinheiro: a gaveta da loja ou uma conta.", 422, "paid_from");
  }
  const caixaPedido = typeof pf?.cash_register_id === "string" && pf.cash_register_id.trim() ? pf.cash_register_id.trim() : undefined;
  if (gavetaId) {
    const loja = await db.establishment.findFirst({ where: { id: gavetaId }, select: { archived_at: true } });
    if (!loja) return fail("NOT_FOUND", "Loja não encontrada.", 404, "paid_from");
    if (loja.archived_at) return fail("VALIDATION_ERROR", "Essa loja está arquivada.", 422, "paid_from");
  }
  if (contaId) {
    const conta = await db.bankAccount.findFirst({ where: { id: contaId }, select: { archived_at: true } });
    if (!conta) return fail("NOT_FOUND", "Conta não encontrada.", 404, "paid_from");
    if (conta.archived_at) return fail("VALIDATION_ERROR", "Essa conta está arquivada.", 422, "paid_from");
  }

  try {
    // Serializável: dois pagamentos simultâneos não passam do saldo do vendedor nem do da gaveta ou conta.
    const criado = await runSerializableTenantTransaction(db, async (txSerial) => {
      const leitor = txSerial as unknown as TenantPrismaClient;
      const tx = txSerial as unknown as Parameters<Parameters<TenantPrismaClient["$transaction"]>[0]>[0];

      // C107: a saída cai em `paid_at`; mês fechado da empresa da gaveta (loja) ou da conta recusa antes de gravar.
      const fechado = await guardaDoPeriodo(txSerial, [
        {
          companyId: gavetaId ? await empresaDaLoja(txSerial, gavetaId) : await empresaDaConta(txSerial, contaId as string),
          data: quando,
          tipo: "financeiro",
          field: "paid_at",
        },
      ]);
      if (!fechado.ok) throw new AbortarPagamento(fechado);

      const saldoV = (await saldoDoVendedorCent(leitor, [id])).get(id) ?? 0;
      if (valorC > saldoV) {
        throw new AbortarPagamento(
          fail("AMOUNT_ABOVE_BALANCE", `O valor passa da comissão a pagar: o saldo é ${brl(saldoV / 100)}.`, 422, "amount"),
        );
      }

      let turno: { id: string; cash_register_id: string } | null = null;
      if (gavetaId) {
        const r = await resolverTurno(txSerial as unknown as TenantTransactionClient, ator, gavetaId, caixaPedido, "exige");
        if (!r.ok) throw new AbortarPagamento(r);
        turno = r.turno;
      }
      if (turno) {
        // A gaveta nunca fica negativa, nem no fim de um dia passado (Q589).
        const pior = await piorSaldoDesde(leitor, { cash_register_id: turno.cash_register_id }, quando);
        if (pior.saldoCent < valorC) {
          throw new AbortarPagamento(
            fail(
              "INSUFFICIENT_CASH",
              pior.dia
                ? `${haviaNoDia(pior.dia, pior.saldoCent)} na gaveta, e o pagamento é ${brl(valorC / 100)}.`
                : `Saldo insuficiente: há ${brl(pior.saldoCent / 100)} e o pagamento é ${brl(valorC / 100)}.`,
              409,
              "paid_from",
            ),
          );
        }
      } else {
        // Q402 e Q478: da conta bancária o saldo (de hoje e com agendados) pode ficar negativo, depois de a pessoa confirmar.
        const saldoConta = (await saldosParaConferir(leitor)).get(contaId as string) ?? { hoje: 0, com_agendados: 0 };
        const negativo = recusaDeSaldoNegativo(saldoConta, valorC, ehInstanteFuturo(quando), input.confirmar_saldo_negativo, "paid_from");
        if (negativo) throw new AbortarPagamento(negativo);
      }

      const pagamento = await tx.emporioSellerPayment.create({
        data: scoped({
          seller_id: id,
          amount: valorC / 100,
          paid_at: quando,
          establishment_id: gavetaId,
          bank_account_id: contaId,
          cash_register_id: turno?.cash_register_id ?? null,
          cash_session_id: turno?.id ?? null,
          notes: textoOuNulo(input.notes),
          operation_key: chave,
          created_by_user_id: ator.id,
        }),
      });
      await tx.cashMovement.create({
        data: scoped({
          establishment_id: gavetaId,
          cash_register_id: turno?.cash_register_id ?? null,
          cash_session_id: turno?.id ?? null,
          bank_account_id: contaId,
          direction: "saida" as const,
          amount: valorC / 100,
          origin: "pagamento_comissao" as const,
          occurred_at: quando,
          seller_payment_id: pagamento.id,
          created_by_user_id: ator.id,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "vendedor.pagar",
        establishment_id: gavetaId,
        target_type: "vendedor",
        target_id: id,
        summary: `Pagou ${dinheiro(valorC / 100)} da comissão do vendedor ${s.name}`,
      });
      return pagamento;
    });
    return ok({ payment: serializarPagamento(criado), seller: await visaoDe(db, s) });
  } catch (err) {
    if (err instanceof AbortarPagamento) return err.recusa;
    if (ehErroUnico(err)) {
      // Duas requisições com a mesma chave ao mesmo tempo: a perdedora devolve a gravada.
      const igual = await db.emporioSellerPayment.findFirst({ where: { operation_key: chave } });
      if (igual) return devolver(igual);
    }
    throw err;
  }
}

/**
 * Cancela um pagamento de comissão e devolve o dinheiro ao mesmo lugar: o movimento de entrada desfaz o de saída
 * (`reverses_movement_id`). Nada é apagado: o pagamento ganha `canceled_at`, `canceled_by_user_id` e `cancel_reason`, e
 * o saldo do vendedor volta a ser calculado sem ele. Da gaveta, a entrada cai no turno aberto do mesmo caixa (o do
 * pagamento, se ainda está aberto); sem turno aberto, recusa com `CASH_SESSION_CLOSED`.
 */
export async function cancelarPagamentoDoVendedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  paymentId: string,
  input: { reason?: string | null } = {},
): Promise<ActionResult<{ payment: SellerPaymentView; seller: SellerView }>> {
  const neg = await exigir(db, ator, "dinheiro", "cancelar o pagamento da comissão de um vendedor");
  if (neg) return neg;

  const s = await db.emporioSeller.findFirst({ where: { id }, include: COM_USUARIO });
  if (!s) return NAO_ACHADO();
  const antes = await db.emporioSellerPayment.findFirst({ where: { id: paymentId, seller_id: id } });
  if (!antes) return fail("NOT_FOUND", "Pagamento não encontrado.", 404);
  const JA_CANCELADO = () => fail("PAYMENT_ALREADY_CANCELED", "Esse pagamento já foi cancelado.", 409);
  if (antes.canceled_at) return JA_CANCELADO();

  const motivo = textoOuNulo(input?.reason);
  const agora = new Date();

  try {
    const cancelado = await runSerializableTenantTransaction(db, async (txSerial) => {
      const tx = txSerial as unknown as Parameters<Parameters<TenantPrismaClient["$transaction"]>[0]>[0];

      const p = await tx.emporioSellerPayment.findFirst({ where: { id: paymentId, seller_id: id } });
      if (!p) throw new AbortarPagamento(fail("NOT_FOUND", "Pagamento não encontrado.", 404));
      if (p.canceled_at) throw new AbortarPagamento(JA_CANCELADO());

      // A entrada cai hoje, na empresa do lugar de onde o dinheiro saiu: mês fechado recusa antes de gravar.
      const fechado = await guardaDoPeriodo(txSerial, [
        {
          companyId: p.establishment_id
            ? await empresaDaLoja(txSerial, p.establishment_id)
            : await empresaDaConta(txSerial, p.bank_account_id as string),
          data: agora,
          tipo: "financeiro",
          field: "canceled_at",
        },
      ]);
      if (!fechado.ok) throw new AbortarPagamento(fechado);

      const original = await tx.cashMovement.findFirst({
        where: { seller_payment_id: p.id, direction: "saida", reverses_movement_id: null },
        select: { id: true },
      });
      if (!original) throw new Error(`pagamento de comissão ${p.id} sem movimento de saída`);

      let turno: { id: string; cash_register_id: string } | null = null;
      if (p.establishment_id) {
        const r = await resolverTurno(
          txSerial as unknown as TenantTransactionClient,
          ator,
          p.establishment_id,
          p.cash_register_id ?? undefined,
          "exige",
        );
        if (!r.ok || !r.turno) {
          throw new AbortarPagamento(
            fail("CASH_SESSION_CLOSED", "O caixa do pagamento está fechado. Abra o caixa para devolver o dinheiro à gaveta.", 409),
          );
        }
        turno = r.turno;
      }

      const marcado = await tx.emporioSellerPayment.updateMany({
        where: { id: p.id, canceled_at: null },
        data: { canceled_at: agora, canceled_by_user_id: ator.id, cancel_reason: motivo },
      });
      if (marcado.count !== 1) throw new AbortarPagamento(JA_CANCELADO());
      await tx.cashMovement.create({
        data: scoped({
          establishment_id: p.establishment_id,
          cash_register_id: turno?.cash_register_id ?? null,
          cash_session_id: turno?.id ?? null,
          bank_account_id: p.bank_account_id,
          direction: "entrada" as const,
          amount: decToNum(p.amount) ?? 0,
          origin: "pagamento_comissao" as const,
          occurred_at: agora,
          seller_payment_id: p.id,
          reverses_movement_id: original.id,
          notes: motivo,
          created_by_user_id: ator.id,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "vendedor.cancelar_pagamento",
        establishment_id: p.establishment_id,
        target_type: "vendedor",
        target_id: id,
        summary: `Cancelou o pagamento de ${dinheiro(decToNum(p.amount) ?? 0)} da comissão do vendedor ${s.name}`,
      });
      return tx.emporioSellerPayment.findFirstOrThrow({ where: { id: p.id } });
    });
    return ok({ payment: serializarPagamento(cancelado), seller: await visaoDe(db, s) });
  } catch (err) {
    if (err instanceof AbortarPagamento) return err.recusa;
    throw err;
  }
}

function serializarPagamento(p: {
  id: string;
  seller_id: string;
  amount: unknown;
  paid_at: Date;
  establishment_id: string | null;
  bank_account_id: string | null;
  cash_register_id: string | null;
  notes: string | null;
  operation_key: string;
  canceled_at: Date | null;
  cancel_reason: string | null;
  created_at: Date;
}): SellerPaymentView {
  return {
    id: p.id,
    seller_id: p.seller_id,
    amount: decToNum(p.amount as Parameters<typeof decToNum>[0]) ?? 0,
    paid_at: p.paid_at.toISOString(),
    establishment_id: p.establishment_id,
    bank_account_id: p.bank_account_id,
    cash_register_id: p.cash_register_id,
    notes: p.notes,
    operation_key: p.operation_key,
    canceled_at: isoOrNull(p.canceled_at),
    cancel_reason: p.cancel_reason,
    created_at: p.created_at.toISOString(),
  };
}
