import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { exigir, papelDoEmporio, pode, recusarFiscal } from "@/lib/emporio/papel";
import { decToNum } from "@/lib/serialize";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { entradasAbertas } from "@/lib/actions/emporio-caixa";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import { diferencas, registrarNoHistorico } from "@/lib/emporio/historico";
import type { AjusteDaBaixa } from "@/lib/emporio/baixas";
import { calcularEncargos, diasDeAtraso, resolverBaixaComRegra, type RegraDeEncargo } from "@/lib/emporio/encargos";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";

/**
 * Meu Empório, Entrega 4c-3 (C94 a C98, C100 a C102): juros e multa automáticos. Aqui moram a resolução da regra de um
 * título, o conferente da baixa, as regras (empresa, cliente, fornecedor e título) e a prévia. A conta pura vive em
 * `lib/emporio/encargos.ts`. Validação em TypeScript puro: o caminho do agente não passa pelo Zod da rota.
 */

type TenantTx = TenantTransactionClient;
type Lado = "receber" | "pagar";
type Origem = "titulo" | "cliente" | "fornecedor" | "empresa";

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const dia = (d: Date) => d.toISOString().slice(0, 10);
const AAAA_MM_DD = /^\d{4}-\d{2}-\d{2}$/;
const dataValida = (v: unknown): v is string =>
  typeof v === "string" && AAAA_MM_DD.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

// ---------------------------------------------------------------------------------------------------------------------
// O título e a regra que vale para ele (C94, C95)
// ---------------------------------------------------------------------------------------------------------------------

type TituloElegivel = {
  lado: Lado;
  /** AAAA-MM-DD, ou nulo (conta a pagar sem vencimento). */
  vencimento: string | null;
  abertoCent: number;
  lojaId: string | null;
  companyId: string | null;
  customerId: string | null;
  supplierId: string | null;
};

/**
 * C95: o título que aceita encargo, ou nulo. Ao receber, o que `entradasAbertas` lista (fiado de venda, parcela de acordo,
 * conta a receber avulsa). Ao pagar, a conta pendente de origem avulsa, compra ou frete, sem `emporio_direct` e sem
 * contraparte (o mesmo critério da C80). O que não é do Empório, ou já foi pago, também não.
 */
async function tituloElegivel(tx: TenantTx, entryId: string): Promise<TituloElegivel | null> {
  if (typeof entryId !== "string" || !entryId) return null;
  const e = await tx.financialEntry.findFirst({
    where: { id: entryId, related_module: "emporio" },
    include: {
      establishment: { select: { company_id: true } },
      payments: { select: { amount: true } },
      sale_variable_expense: { select: { id: true } },
      fixed_occurrence: { select: { id: true } },
    },
  });
  if (!e || e.status !== "pending" || e.emporio_counterparty_company_id) return null;
  const companyId = e.establishment?.company_id ?? e.emporio_company_id ?? null;
  if (e.entry_type === "income") {
    const abertas = await entradasAbertas(tx as unknown as TenantPrismaClient, { id: entryId });
    const a = abertas[0];
    if (!a) return null;
    return {
      lado: "receber",
      vencimento: dia(a.effective_due_date),
      abertoCent: a.open_cent,
      lojaId: e.establishment_id,
      companyId,
      customerId: e.emporio_customer_id,
      supplierId: null,
    };
  }
  if (e.entry_type !== "expense" || e.emporio_direct || e.sale_variable_expense || e.fixed_occurrence) return null;
  if (!e.emporio_manual) {
    if (!e.related_id) return null;
    if (e.category === CATEGORIA_FRETE) {
      if (!(await tx.emporioSale.findFirst({ where: { id: e.related_id }, select: { id: true } }))) return null;
    } else if (!(await tx.emporioPurchase.findFirst({ where: { id: e.related_id, canceled_at: null }, select: { id: true } }))) {
      return null;
    }
  }
  const aberto = centavos(decToNum(e.amount) ?? 0) - e.payments.reduce((s, p) => s + centavos(decToNum(p.amount) ?? 0), 0);
  if (aberto <= 0) return null;
  return {
    lado: "pagar",
    vencimento: e.due_date ? dia(e.due_date) : null,
    abertoCent: aberto,
    lojaId: e.establishment_id,
    companyId,
    customerId: null,
    supplierId: e.emporio_supplier_id,
  };
}

const regraDoBanco = (r: { fine_pct: unknown; interest_month_pct: unknown; grace_days: number }): RegraDeEncargo => ({
  finePct: decToNum(r.fine_pct) ?? 0,
  interestMonthPct: decToNum(r.interest_month_pct) ?? 0,
  graceDays: r.grace_days,
});

/**
 * C94: a regra mais específica vence (título, depois cliente ou fornecedor, depois a empresa no lado do título). A
 * encontrada com `active = false` é "isento": nenhum encargo, mesmo com a empresa ligada. Nunca herda campo a campo.
 */
async function regraDeUmTitulo(tx: TenantTx, t: TituloElegivel, entryId: string): Promise<{ regra: RegraDeEncargo; origem: Origem } | null> {
  const candidatas: { origem: Origem; where: Prisma.EmporioChargeRuleWhereInput }[] = [{ origem: "titulo", where: { entry_id: entryId } }];
  if (t.lado === "receber" && t.customerId) candidatas.push({ origem: "cliente", where: { customer_id: t.customerId } });
  if (t.lado === "pagar" && t.supplierId) candidatas.push({ origem: "fornecedor", where: { supplier_id: t.supplierId } });
  if (t.companyId) candidatas.push({ origem: "empresa", where: { company_id: t.companyId, side: t.lado } });
  for (const c of candidatas) {
    const r = await tx.emporioChargeRule.findFirst({ where: c.where });
    if (!r) continue;
    return r.active ? { regra: regraDoBanco(r), origem: c.origem } : null;
  }
  return null;
}

/** C94 e C95: a regra de encargo que vale para o título, ou nulo (sem regra, regra desligada ou título não elegível). */
export async function regraDoTitulo(tx: TenantTx, entryId: string): Promise<{ regra: RegraDeEncargo; origem: Origem } | null> {
  const t = await tituloElegivel(tx, entryId);
  return t ? regraDeUmTitulo(tx, t, entryId) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// O conferente da baixa (C98)
// ---------------------------------------------------------------------------------------------------------------------

export type ConferenciaDeEncargos = {
  principalCent: number;
  dinheiroCent: number;
  ajuste: AjusteDaBaixa | null;
  /** Os campos da C93 para o `create` da baixa; vazio sem regra ou sem encargo a cobrar. */
  camposCalculados: Record<string, unknown>;
  dispensa: { calculado: { multaCent: number; jurosCent: number }; aplicado: { multaCent: number; jurosCent: number } } | null;
};

/**
 * C98: dado o título, a data, o aberto e o dinheiro disponível, resolve o principal da baixa com os encargos automáticos.
 * Sem regra ativa devolve o de hoje (o ajuste como veio, campos vazios). Cobrar menos juros ou multa que o calculado
 * exige gestão e motivo. Lê a regra DENTRO da transação de quem chama. `gestao` já vem calculado, esta função não lê papel.
 */
export async function conferirEncargosDaBaixa(
  tx: TenantTx,
  args: {
    entryId: string;
    dataBaixa: string;
    abertoCent: number;
    disponivelCent: number;
    ajuste: AjusteDaBaixa | null;
    informados: { juros: boolean; multa: boolean };
    motivoDispensa: string | null;
    gestao: boolean;
  },
): Promise<ActionResult<ConferenciaDeEncargos>> {
  const titulo = await tituloElegivel(tx, args.entryId);
  const achada = titulo ? await regraDeUmTitulo(tx, titulo, args.entryId) : null;
  const dias = titulo ? diasDeAtraso(titulo.vencimento, args.dataBaixa) : 0;
  const r = resolverBaixaComRegra(args.abertoCent, args.disponivelCent, args.ajuste, args.informados, achada?.regra ?? null, dias);
  if (!r.ok) return r;
  const { principalCent, dinheiroCent, ajuste } = r.data;
  const semEncargo = { principalCent, dinheiroCent, ajuste, camposCalculados: {}, dispensa: null };
  if (!achada || principalCent <= 0) return ok(semEncargo);
  const calc = calcularEncargos(principalCent, achada.regra, dias);
  if (calc.multaCent === 0 && calc.jurosCent === 0) return ok(semEncargo);

  const aplicado = { jurosCent: ajuste?.jurosCent ?? 0, multaCent: ajuste?.multaCent ?? 0 };
  const jurosAbaixo = args.informados.juros && aplicado.jurosCent < calc.jurosCent;
  const multaAbaixo = args.informados.multa && aplicado.multaCent < calc.multaCent;
  let dispensa: ConferenciaDeEncargos["dispensa"] = null;
  let motivo: string | null = null;
  if (jurosAbaixo || multaAbaixo) {
    if (!args.gestao) {
      return fail(
        "CHARGES_WAIVER_NOT_ALLOWED",
        "Só a gestão (gestor da loja, financeiro, gerente geral ou dono) pode cobrar menos juros ou multa que o calculado.",
        403,
        jurosAbaixo ? "interest" : "fine",
      );
    }
    motivo = texto(args.motivoDispensa) || null;
    if (!motivo) return fail("CHARGES_WAIVER_REASON_REQUIRED", "Diga o motivo de cobrar menos juros ou multa que o calculado.", 422, "charges_waiver_reason");
    if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo deve ter até 300 caracteres.", 422, "charges_waiver_reason");
    dispensa = { calculado: calc, aplicado: { multaCent: aplicado.multaCent, jurosCent: aplicado.jurosCent } };
  }
  return ok({
    principalCent,
    dinheiroCent,
    ajuste,
    camposCalculados: {
      interest_calculated_amount: calc.jurosCent / 100,
      fine_calculated_amount: calc.multaCent / 100,
      charges_rule_source: achada.origem,
      charges_days_late: dias,
      charges_waiver_reason: motivo,
    },
    dispensa,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// As regras (C100, C101, C102)
// ---------------------------------------------------------------------------------------------------------------------

export type RegraView = {
  id: string;
  side: Lado;
  company_id: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  entry_id: string | null;
  active: boolean;
  fine_pct: number;
  interest_month_pct: number;
  grace_days: number;
};

type LinhaDaRegra = {
  id: string;
  side: Lado;
  company_id: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  entry_id: string | null;
  active: boolean;
  fine_pct: unknown;
  interest_month_pct: unknown;
  grace_days: number;
};

const viewDaRegra = (r: LinhaDaRegra): RegraView => ({
  id: r.id,
  side: r.side,
  company_id: r.company_id,
  customer_id: r.customer_id,
  supplier_id: r.supplier_id,
  entry_id: r.entry_id,
  active: r.active,
  fine_pct: decToNum(r.fine_pct) ?? 0,
  interest_month_pct: decToNum(r.interest_month_pct) ?? 0,
  grace_days: r.grace_days,
});

export type AlvoDaRegra = { company_id?: string | null; side?: string | null; customer_id?: string | null; supplier_id?: string | null; entry_id?: string | null };
export type GravarRegraInput = AlvoDaRegra & { active: boolean; fine_pct: number; interest_month_pct: number; grace_days: number };

type AlvoLido =
  | { tipo: "empresa"; company_id: string; side: Lado }
  | { tipo: "cliente"; customer_id: string }
  | { tipo: "fornecedor"; supplier_id: string }
  | { tipo: "titulo"; entry_id: string };

const oQue = "mudar juros e multa";

/** Exatamente um alvo; a empresa pede o lado, e cliente e fornecedor só combinam com o lado deles. */
function lerAlvo(input: AlvoDaRegra): ActionResult<AlvoLido> {
  const company = texto(input?.company_id);
  const customer = texto(input?.customer_id);
  const supplier = texto(input?.supplier_id);
  const entry = texto(input?.entry_id);
  const quantos = [company, customer, supplier, entry].filter(Boolean).length;
  if (quantos !== 1) {
    return fail("VALIDATION_ERROR", "Escolha um só alvo para a regra: a empresa, o cliente, o fornecedor ou o título.", 422, quantos === 0 ? "company_id" : "customer_id");
  }
  const side = input?.side === undefined || input?.side === null || input?.side === "" ? null : input.side;
  if (side !== null && side !== "receber" && side !== "pagar") return fail("VALIDATION_ERROR", "Escolha o lado: receber ou pagar.", 422, "side");
  if (company) {
    if (!side) return fail("VALIDATION_ERROR", "Escolha o lado da regra da empresa: receber ou pagar.", 422, "side");
    return ok({ tipo: "empresa", company_id: company, side });
  }
  if (customer) {
    if (side === "pagar") return fail("VALIDATION_ERROR", "A regra do cliente vale só ao receber.", 422, "side");
    return ok({ tipo: "cliente", customer_id: customer });
  }
  if (supplier) {
    if (side === "receber") return fail("VALIDATION_ERROR", "A regra do fornecedor vale só ao pagar.", 422, "side");
    return ok({ tipo: "fornecedor", supplier_id: supplier });
  }
  return ok({ tipo: "titulo", entry_id: entry });
}

const whereDoAlvo = (a: AlvoLido): Prisma.EmporioChargeRuleWhereInput =>
  a.tipo === "empresa" ? { company_id: a.company_id, side: a.side } : a.tipo === "cliente" ? { customer_id: a.customer_id } : a.tipo === "fornecedor" ? { supplier_id: a.supplier_id } : { entry_id: a.entry_id };

/** Número com no máximo `casas` casas decimais e dentro da faixa; senão a recusa 422 no campo. */
function lerPercentual(v: unknown, campo: string, rotulo: string, casas: number): ActionResult<number> {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100) {
    return fail("VALIDATION_ERROR", `${rotulo} deve ser de 0 a 100.`, 422, campo);
  }
  const fator = 10 ** casas;
  if (!Number.isInteger(Number((v * fator).toPrecision(12)))) {
    return fail("VALIDATION_ERROR", `${rotulo} aceita até ${casas} casas decimais.`, 422, campo);
  }
  return ok(v);
}

function lerValores(input: GravarRegraInput): ActionResult<{ active: boolean; fine_pct: number; interest_month_pct: number; grace_days: number }> {
  if (typeof input?.active !== "boolean") return fail("VALIDATION_ERROR", "Diga se a regra está ligada.", 422, "active");
  const multa = lerPercentual(input.fine_pct, "fine_pct", "A multa", 2);
  if (!multa.ok) return multa;
  const juros = lerPercentual(input.interest_month_pct, "interest_month_pct", "Os juros ao mês", 3);
  if (!juros.ok) return juros;
  const g = input.grace_days;
  if (typeof g !== "number" || !Number.isInteger(g) || g < 0 || g > 365) {
    return fail("VALIDATION_ERROR", "A carência deve ser de 0 a 365 dias.", 422, "grace_days");
  }
  return ok({ active: input.active, fine_pct: multa.data, interest_month_pct: juros.data, grace_days: g });
}

export async function listarRegrasDeEncargoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id?: string | null } = {},
): Promise<ActionResult<{ rules: RegraView[] }>> {
  const neg = await exigir(db, ator, "encargos", oQue);
  if (neg) return neg;
  const companyId = texto(input?.company_id);
  const linhas = await db.emporioChargeRule.findMany({
    // As exceções (cliente, fornecedor e título) vêm sempre; as da empresa, só da escolhida.
    where: companyId ? { OR: [{ company_id: companyId }, { company_id: null }] } : {},
    orderBy: { created_at: "asc" },
  });
  return ok({ rules: linhas.map((r) => viewDaRegra(r as LinhaDaRegra)) });
}

/** Nome do alvo para a frase do Histórico (e a prova de que o alvo existe, 404 no campo). */
async function nomeDoAlvo(tx: TenantTx, a: AlvoLido): Promise<ActionResult<string>> {
  if (a.tipo === "empresa") {
    const e = await tx.emporioCompany.findFirst({ where: { id: a.company_id }, select: { name: true } });
    return e ? ok(`da empresa ${e.name} (ao ${a.side === "receber" ? "receber" : "pagar"})`) : fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  }
  if (a.tipo === "cliente") {
    const c = await tx.emporioCustomer.findFirst({ where: { id: a.customer_id }, select: { name: true } });
    return c ? ok(`do cliente ${c.name}`) : fail("NOT_FOUND", "Cliente não encontrado.", 404, "customer_id");
  }
  if (a.tipo === "fornecedor") {
    const f = await tx.emporioSupplier.findFirst({ where: { id: a.supplier_id }, select: { name: true } });
    return f ? ok(`do fornecedor ${f.name}`) : fail("NOT_FOUND", "Fornecedor não encontrado.", 404, "supplier_id");
  }
  const e = await tx.financialEntry.findFirst({ where: { id: a.entry_id, related_module: "emporio" }, select: { id: true } });
  return e ? ok("de um título") : fail("NOT_FOUND", "Título não encontrado.", 404, "entry_id");
}

const CAMPOS_DA_REGRA = { active: "Ligado", fine_pct: "Multa (%)", interest_month_pct: "Juros (% ao mês)", grace_days: "Carência (dias)" };

const pct = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}%`;

export async function gravarRegraDeEncargoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: GravarRegraInput,
): Promise<ActionResult<{ rule: RegraView }>> {
  const neg = await exigir(db, ator, "encargos", oQue);
  if (neg) return neg;
  const alvo = lerAlvo(input);
  if (!alvo.ok) return alvo;
  const valores = lerValores(input);
  if (!valores.ok) return valores;
  const v = valores.data;

  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<{ rule: RegraView }>> => {
    const nome = await nomeDoAlvo(tx, alvo.data);
    if (!nome.ok) return nome;
    let side: Lado;
    if (alvo.data.tipo === "empresa") side = alvo.data.side;
    else if (alvo.data.tipo === "cliente") side = "receber";
    else if (alvo.data.tipo === "fornecedor") side = "pagar";
    else {
      // A regra de título só vale para título elegível, e o lado é o dele.
      const t = await tituloElegivel(tx, alvo.data.entry_id);
      if (!t) {
        return fail("CHARGE_RULE_ENTRY_NOT_ELIGIBLE", "Esse título não aceita juros e multa (só fiado, parcela de acordo, conta a receber e conta a pagar avulsa, de compra ou de frete, em aberto).", 422, "entry_id");
      }
      side = t.lado;
    }
    const antes = await tx.emporioChargeRule.findFirst({ where: whereDoAlvo(alvo.data) });
    const ligacao = {
      company_id: alvo.data.tipo === "empresa" ? alvo.data.company_id : null,
      customer_id: alvo.data.tipo === "cliente" ? alvo.data.customer_id : null,
      supplier_id: alvo.data.tipo === "fornecedor" ? alvo.data.supplier_id : null,
      entry_id: alvo.data.tipo === "titulo" ? alvo.data.entry_id : null,
    };
    const gravada = antes
      ? await tx.emporioChargeRule.update({ where: { id: antes.id }, data: { ...v, side, updated_by_user_id: ator.id } })
      : await tx.emporioChargeRule.create({ data: scoped({ ...ligacao, ...v, side, updated_by_user_id: ator.id }) });
    const depois = viewDaRegra(gravada as LinhaDaRegra);
    await registrarNoHistorico(tx, ator, {
      action: "encargos.regra",
      target_type: "encargos",
      target_id: gravada.id,
      summary: `${antes ? "Mudou" : "Criou"} a regra de juros e multa ${nome.data}: ${depois.active ? "ligada" : "desligada"}, multa ${pct(depois.fine_pct)}, juros ${pct(depois.interest_month_pct)} ao mês, carência de ${depois.grace_days} dia(s)`,
      changes: diferencas(antes ? { ...viewDaRegra(antes as LinhaDaRegra) } : {}, { ...depois }, CAMPOS_DA_REGRA),
    });
    return ok({ rule: depois });
  });
}

export async function removerRegraDeEncargoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: AlvoDaRegra,
): Promise<ActionResult<{ removed: true }>> {
  const neg = await exigir(db, ator, "encargos", oQue);
  if (neg) return neg;
  const alvo = lerAlvo(input);
  if (!alvo.ok) return alvo;
  if (alvo.data.tipo === "empresa") {
    return fail("CHARGE_RULE_COMPANY_KEEP", "A regra da empresa não se remove: desligue-a.", 422, "company_id");
  }
  return runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<{ removed: true }>> => {
    const regra = await tx.emporioChargeRule.findFirst({ where: whereDoAlvo(alvo.data) });
    if (!regra) return fail("NOT_FOUND", "Regra não encontrada.", 404);
    const nome = await nomeDoAlvo(tx, alvo.data);
    await tx.emporioChargeRule.delete({ where: { id: regra.id } });
    await registrarNoHistorico(tx, ator, {
      action: "encargos.regra_removida",
      target_type: "encargos",
      target_id: regra.id,
      summary: `Removeu a exceção de juros e multa ${nome.ok ? nome.data : "do alvo"}, que voltou a seguir a regra da empresa`,
      changes: diferencas(viewDaRegra(regra as LinhaDaRegra) as unknown as Record<string, unknown>, { active: null, fine_pct: null, interest_month_pct: null, grace_days: null }, CAMPOS_DA_REGRA),
    });
    return ok({ removed: true });
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// A prévia (C101)
// ---------------------------------------------------------------------------------------------------------------------

export type PreviaDeEncargo = {
  entry_id: string;
  /** O título aceita encargo (pendente, de uma empresa só, sem liquidação). Independe de haver regra ligada. */
  elegivel: boolean;
  ativo: boolean;
  origem: Origem | null;
  fine_pct: number | null;
  interest_month_pct: number | null;
  grace_days: number | null;
  dias_atraso: number;
  multa_sobre_aberto: number;
  juros_sobre_aberto: number;
};

const TETO_DA_PREVIA = 100;

/**
 * Para cada título, a regra que vale e o encargo sobre o aberto inteiro na data pedida. Receber vale para quem vende na
 * loja do título (ou mexe no dinheiro); pagar, para a gestão da loja. Título que o ator não pode ver é 404, como nas
 * outras rotas. Título que existe mas não aceita encargo volta com `ativo: false`.
 */
export async function lerPreviaDeEncargosAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { entry_ids: string[]; date: string },
): Promise<ActionResult<{ charges: PreviaDeEncargo[] }>> {
  const semFiscal = await recusarFiscal(db, ator, "os juros e a multa");
  if (semFiscal) return semFiscal;
  if (!Array.isArray(input?.entry_ids) || input.entry_ids.some((x) => typeof x !== "string")) {
    return fail("VALIDATION_ERROR", "Informe os títulos.", 422, "entry_ids");
  }
  const ids = [...new Set(input.entry_ids.map((x) => x.trim()).filter(Boolean))];
  if (ids.length === 0) return fail("VALIDATION_ERROR", "Informe ao menos um título.", 422, "entry_ids");
  if (ids.length > TETO_DA_PREVIA) return fail("VALIDATION_ERROR", `Informe até ${TETO_DA_PREVIA} títulos por vez.`, 422, "entry_ids");
  if (!dataValida(input?.date)) return fail("VALIDATION_ERROR", "Informe a data como AAAA-MM-DD.", 422, "date");

  const c = await papelDoEmporio(db, ator);
  const linhas = await db.financialEntry.findMany({
    where: { id: { in: ids }, related_module: "emporio" },
    select: { id: true, entry_type: true, establishment_id: true },
  });
  const porId = new Map(linhas.map((l) => [l.id, l]));
  for (const id of ids) {
    const l = porId.get(id);
    const loja = l?.establishment_id ?? undefined;
    const pode_ler = l
      ? l.entry_type === "income"
        ? pode(c, "vendedor_da_loja", loja) || pode(c, "dinheiro")
        : pode(c, "gestor_da_loja", loja) || pode(c, "dinheiro")
      : false;
    if (!l || !pode_ler) return fail("NOT_FOUND", "Título não encontrado.", 404, "entry_ids");
  }

  const tx = db as unknown as TenantTx;
  const charges: PreviaDeEncargo[] = [];
  for (const id of ids) {
    const t = await tituloElegivel(tx, id);
    const achada = t ? await regraDeUmTitulo(tx, t, id) : null;
    const dias = t ? diasDeAtraso(t.vencimento, input.date) : 0;
    const calc = t && achada ? calcularEncargos(t.abertoCent, achada.regra, dias) : { multaCent: 0, jurosCent: 0 };
    charges.push({
      entry_id: id,
      elegivel: t !== null,
      ativo: achada !== null,
      origem: achada?.origem ?? null,
      fine_pct: achada?.regra.finePct ?? null,
      interest_month_pct: achada?.regra.interestMonthPct ?? null,
      grace_days: achada?.regra.graceDays ?? null,
      dias_atraso: dias,
      multa_sobre_aberto: calc.multaCent / 100,
      juros_sobre_aberto: calc.jurosCent / 100,
    });
  }
  return ok({ charges });
}
