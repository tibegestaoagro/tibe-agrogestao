import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigir, exigirUma, papelDoEmporio, pode } from "@/lib/emporio/papel";
import { acharLojaParaEscrita } from "@/lib/actions/emporio-estoque";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { diferencas, dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { hojeEmBrasilia, type RegraDiaUtil } from "@/lib/emporio/cartao";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";

/**
 * Meu Empório, Onda 5a (C186 a C188): as formas de pagamento configuráveis do
 * Vender. Cada forma tem tipo (débito, crédito ou outro), conta de destino,
 * prazo, taxa por número de parcelas e as lojas onde vale. A validação é em
 * TypeScript puro: o agente do WhatsApp chama estas funções sem o Zod da rota.
 *
 * A taxa nova vale para as vendas novas: a venda guarda a taxa no pagamento.
 */

const TIPOS = ["debito", "credito", "outro"] as const;
type Tipo = (typeof TIPOS)[number];

export type EntradaDaForma = {
  name: string;
  kind: Tipo;
  acquirer_id?: string | null;
  bank_account_id?: string | null;
  days: number;
  installments_enabled: boolean;
  all_establishments: boolean;
  establishment_ids: string[];
  enabled: boolean;
  fees: { installments: number; fee_pct: number; fee_fixed?: number }[];
};

export type FormaView = {
  id: string;
  name: string;
  kind: Tipo;
  acquirer_id: string | null;
  acquirer_name: string | null;
  bank_account_id: string | null;
  bank_account_name: string | null;
  days: number;
  installments_enabled: boolean;
  all_establishments: boolean;
  establishment_ids: string[];
  enabled: boolean;
  archived_at: string | null;
  fees: { installments: number; fee_pct: number; fee_fixed: number }[];
  /** Algum pagamento aponta para a forma. */
  in_use: boolean;
};

const INCLUDE = {
  acquirer: {
    select: {
      name: true,
      archived_at: true,
      business_day_rule: true,
      auto_anticipation_enabled: true,
      auto_anticipation_pct_month: true,
      auto_anticipation_business_days: true,
      auto_anticipation_since: true,
    },
  },
  bank_account: { select: { name: true, company_id: true } },
  fees: { orderBy: { installments: "asc" } },
  establishments: { select: { establishment_id: true } },
  _count: { select: { sale_payments: true } },
} as const;

export type Linha = {
  id: string;
  name: string;
  kind: string;
  acquirer_id: string | null;
  bank_account_id: string | null;
  days: number;
  installments_enabled: boolean;
  all_establishments: boolean;
  enabled: boolean;
  archived_at: Date | null;
  acquirer: {
    name: string;
    archived_at: Date | null;
    business_day_rule: RegraDiaUtil;
    auto_anticipation_enabled: boolean;
    auto_anticipation_pct_month: unknown;
    auto_anticipation_business_days: number;
    auto_anticipation_since: Date | null;
  } | null;
  bank_account: { name: string; company_id: string } | null;
  fees: { installments: number; fee_pct: unknown; fee_fixed: unknown }[];
  establishments: { establishment_id: string }[];
  _count: { sale_payments: number };
};

const viewDaForma = (m: Linha): FormaView => ({
  id: m.id,
  name: m.name,
  kind: m.kind as Tipo,
  acquirer_id: m.acquirer_id,
  acquirer_name: m.acquirer?.name ?? null,
  bank_account_id: m.bank_account_id,
  bank_account_name: m.bank_account?.name ?? null,
  days: m.days,
  installments_enabled: m.installments_enabled,
  all_establishments: m.all_establishments,
  establishment_ids: m.establishments.map((e) => e.establishment_id),
  enabled: m.enabled,
  archived_at: m.archived_at ? m.archived_at.toISOString() : null,
  fees: m.fees.map((f) => ({
    installments: f.installments,
    fee_pct: decToNum(f.fee_pct as never) ?? 0,
    fee_fixed: decToNum(f.fee_fixed as never) ?? 0,
  })),
  in_use: m._count.sale_payments > 0,
});

const NAO_ACHADA = () => fail("NOT_FOUND", "Forma de pagamento não encontrada.", 404);
const RECUSA = (msg: string, field: string, status = 422) => fail("VALIDATION_ERROR", msg, status, field);

const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const arred2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;
const pct = (n: number) => `${n.toLocaleString("pt-BR")}%`;
const ehErroUnico = (e: unknown): boolean => (e as { code?: unknown })?.code === "P2002";

type Normalizada = {
  name: string;
  kind: Tipo;
  days: number;
  installments_enabled: boolean;
  all_establishments: boolean;
  enabled: boolean;
  fees: { installments: number; fee_pct: number; fee_fixed: number }[];
  conta: { id: string; name: string; company_id: string } | null;
  acquirer_id: string | null;
  /** As lojas escolhidas, só gravadas quando `all_establishments` é falso. */
  lojas: { id: string; name: string }[];
};

/** Valida a entrada inteira, na ordem em que a tela mostra os campos. `atual` é a forma que se edita. */
async function validar(
  db: TenantPrismaClient,
  input: EntradaDaForma,
  atual: { id: string; kind: string } | null,
): Promise<ActionResult<Normalizada>> {
  const i = (input ?? {}) as Record<string, unknown>;

  if (typeof i.name !== "string" || !i.name.trim()) return RECUSA("Dê um nome à forma de pagamento.", "name");
  const name = i.name.trim().replace(/\s+/g, " ");
  if (name.length > 80) return RECUSA("O nome deve ter até 80 caracteres.", "name");
  const igual = await db.emporioPaymentMethod.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(atual ? { id: { not: atual.id } } : {}) },
    select: { id: true },
  });
  if (igual) return RECUSA("Já existe uma forma com este nome.", "name", 409);

  if (!(TIPOS as readonly unknown[]).includes(i.kind)) {
    return RECUSA("Escolha o tipo: cartão de débito, cartão de crédito ou outro.", "kind");
  }
  const kind = i.kind as Tipo;
  if (atual && atual.kind !== kind && (await db.emporioSalePayment.count({ where: { payment_method_id: atual.id } })) > 0) {
    return RECUSA("A forma já tem vendas: o tipo não muda. Crie outra forma.", "kind", 409);
  }

  if (!numero(i.days) || !Number.isInteger(i.days) || i.days < 0 || i.days > 365) {
    return RECUSA("O prazo vai de 0 a 365 dias.", "days");
  }
  for (const [campo, rotulo] of [
    ["installments_enabled", "Informe se a forma aceita parcelado."],
    ["all_establishments", "Informe se a forma vale para todas as lojas."],
    ["enabled", "Informe se a forma está ligada."],
  ] as const) {
    if (typeof i[campo] !== "boolean") return RECUSA(rotulo, campo);
  }
  const enabled = i.enabled as boolean;
  const all = i.all_establishments as boolean;
  const parcelado = kind === "debito" ? false : (i.installments_enabled as boolean);

  // As taxas.
  const linhas = Array.isArray(i.fees) ? (i.fees as Record<string, unknown>[]) : [];
  const vistas = new Set<number>();
  const fees: Normalizada["fees"] = [];
  for (const l of linhas) {
    const n = l?.installments;
    if (!numero(n) || !Number.isInteger(n) || n < 1 || n > 12 || vistas.has(n)) {
      return RECUSA("Cada número de parcelas vai de 1 a 12 e aparece uma vez.", "fees");
    }
    vistas.add(n);
    if (!numero(l.fee_pct) || l.fee_pct < 0 || l.fee_pct > 100) return RECUSA("A taxa vai de 0% a 100%.", "fees");
    if (l.fee_fixed !== undefined && l.fee_fixed !== null && (!numero(l.fee_fixed) || l.fee_fixed < 0)) {
      return RECUSA("A taxa fixa não pode ser negativa.", "fees");
    }
    fees.push({ installments: n, fee_pct: arred2(l.fee_pct), fee_fixed: arred2(numero(l.fee_fixed) ? l.fee_fixed : 0) });
  }
  if (!vistas.has(1)) return RECUSA("Preencha a taxa à vista (1x).", "fees");
  if (kind === "debito" && fees.some((f) => f.installments > 1)) {
    return RECUSA("O cartão de débito tem uma taxa só, sem parcelas.", "fees");
  }
  if (parcelado && !fees.some((f) => f.installments >= 2)) {
    return RECUSA("Preencha a taxa de ao menos um número de parcelas, ou desligue o parcelado.", "fees");
  }
  fees.sort((a, b) => a.installments - b.installments);

  // A conta de destino.
  const contaId = typeof i.bank_account_id === "string" && i.bank_account_id ? i.bank_account_id : null;
  if (!contaId && enabled) return RECUSA("Escolha a conta de destino antes de ligar a forma.", "bank_account_id");
  let conta: { id: string; name: string; company_id: string } | null = null;
  if (contaId) {
    const c = await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true, name: true, company_id: true, archived_at: true } });
    if (!c) return fail("NOT_FOUND", "Conta não encontrada.", 404, "bank_account_id");
    if (c.archived_at) return RECUSA("Esta conta está arquivada: escolha outra.", "bank_account_id");
    conta = { id: c.id, name: c.name, company_id: c.company_id };
  }

  // As lojas: a escolha explícita é conferida mesmo com "Todas as lojas" (Review Focus 5).
  const ids = Array.isArray(i.establishment_ids) ? (i.establishment_ids as unknown[]) : [];
  if (ids.some((x) => typeof x !== "string" || !x)) return RECUSA("Escolha ao menos uma loja.", "establishment_ids");
  const unicos = [...new Set(ids as string[])];
  if (!all && unicos.length === 0) return RECUSA("Escolha ao menos uma loja.", "establishment_ids");
  let lojas: { id: string; name: string }[] = [];
  if (unicos.length > 0) {
    const achadas = await db.establishment.findMany({ where: { id: { in: unicos } }, select: { id: true, name: true, company_id: true } });
    if (achadas.length !== unicos.length) return RECUSA("Alguma das lojas escolhidas não existe.", "establishment_ids");
    const fora = conta ? achadas.find((l) => l.company_id !== conta.company_id) : undefined;
    if (fora) {
      return fail("EMPRESAS_DIFERENTES", `A loja ${fora.name} é de outra empresa que a conta.`, 409, "establishment_ids");
    }
    lojas = achadas.map((l) => ({ id: l.id, name: l.name }));
  }

  // A adquirente escolhida (quando vem; ligar sem ela é resolvido na transação).
  let acquirerId: string | null = null;
  if (i.acquirer_id !== undefined && i.acquirer_id !== null && i.acquirer_id !== "") {
    const a =
      typeof i.acquirer_id === "string"
        ? await db.cardAcquirer.findFirst({ where: { id: i.acquirer_id }, select: { id: true, archived_at: true } })
        : null;
    if (!a || a.archived_at) return RECUSA("Escolha uma maquininha ativa.", "acquirer_id");
    acquirerId = a.id;
  }

  return ok({ name, kind, days: i.days, installments_enabled: parcelado, all_establishments: all, enabled, fees, conta, acquirer_id: acquirerId, lojas });
}

/** Q687: a maquininha com conta e a conta da forma são da mesma empresa. Sem conta, não recusa nada. */
async function recusaDeEmpresaDaMaquininha(
  tx: TenantTransactionClient,
  acquirerId: string | null,
  conta: Normalizada["conta"],
) {
  if (!acquirerId || !conta) return null;
  const a = await tx.cardAcquirer.findFirst({
    where: { id: acquirerId },
    select: { name: true, bank_account: { select: { company_id: true } } },
  });
  if (!a?.bank_account || a.bank_account.company_id === conta.company_id) return null;
  return fail(
    "EMPRESAS_DIFERENTES",
    `A maquininha ${a.name} recebe em outra empresa. Escolha uma conta da mesma empresa ou outra maquininha. Para mudar a maquininha de empresa, tire antes a conta dela.`,
    409,
    "acquirer_id",
  );
}

/** Q687: reativar não pode devolver a forma a uma maquininha que recebe em outra empresa. Sem campo: não há o que escolher. */
async function recusaDeReativar(tx: TenantTransactionClient, forma: Linha) {
  if (!forma.acquirer_id || !forma.bank_account) return null;
  const a = await tx.cardAcquirer.findFirst({
    where: { id: forma.acquirer_id },
    select: { name: true, bank_account: { select: { company_id: true } } },
  });
  if (!a?.bank_account || a.bank_account.company_id === forma.bank_account.company_id) return null;
  return fail(
    "EMPRESAS_DIFERENTES",
    `A maquininha ${a.name} hoje recebe em outra empresa. Para reativar esta forma, deixe a maquininha sem conta, ou crie uma forma nova com uma conta da mesma empresa.`,
    409,
  );
}

/** Aborta a transação com a recusa: o rollback desfaz a maquininha criada ou reativada no caminho. */
class RecusaDaForma extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa de forma de pagamento");
  }
}

/** Dentro da transação: a adquirente ativa de mesmo nome (reativa a arquivada) ou uma nova, com a conta da forma (Q687). */
async function adquirenteDaForma(
  tx: TenantTransactionClient,
  ator: Ator,
  nome: string,
  contaId: string | null,
): Promise<string> {
  const achada = await tx.cardAcquirer.findFirst({ where: { name: { equals: nome, mode: "insensitive" } } });
  if (achada) {
    if (achada.archived_at) {
      await tx.cardAcquirer.update({ where: { id: achada.id }, data: { archived_at: null, updated_by_user_id: ator.id } });
      await registrarNoHistorico(tx, ator, {
        action: "cartao.adquirente.reativar",
        target_type: "adquirente",
        target_id: achada.id,
        summary: `Reativou a adquirente ${achada.name}`,
      });
    }
    return achada.id;
  }
  const criada = await tx.cardAcquirer.create({
    data: scoped({ name: nome, bank_account_id: contaId, updated_by_user_id: ator.id }),
  });
  await registrarNoHistorico(tx, ator, {
    action: "cartao.adquirente.criar",
    target_type: "adquirente",
    target_id: criada.id,
    summary: `Cadastrou a adquirente ${criada.name}`,
  });
  return criada.id;
}

async function gravarFilhos(tx: TenantTransactionClient, methodId: string, n: Normalizada): Promise<void> {
  await tx.emporioPaymentMethodFee.deleteMany({ where: { method_id: methodId } });
  await tx.emporioPaymentMethodFee.createMany({
    data: n.fees.map((f) => scoped({ method_id: methodId, installments: f.installments, fee_pct: f.fee_pct, fee_fixed: f.fee_fixed })),
  });
  await tx.emporioPaymentMethodEstablishment.deleteMany({ where: { method_id: methodId } });
  if (!n.all_establishments) {
    await tx.emporioPaymentMethodEstablishment.createMany({
      data: n.lojas.map((l) => scoped({ method_id: methodId, establishment_id: l.id })),
    });
  }
}

const textoDasTaxas = (fees: { installments: number; fee_pct: number; fee_fixed: number }[]) =>
  fees.map((f) => `${f.installments}x ${pct(f.fee_pct)}${f.fee_fixed > 0 ? ` + ${dinheiro(f.fee_fixed)}` : ""}`).join(", ");

const CAMPOS_DA_FORMA: Record<string, string> = {
  name: "Nome",
  kind: "Tipo",
  acquirer: "Maquininha",
  conta: "Conta de destino",
  days: "Prazo (dias)",
  installments_enabled: "Aceita parcelado",
  lojas: "Lojas",
  enabled: "Ligada",
  taxas: "Taxas",
};

async function paraHistorico(db: TenantPrismaClient, v: FormaView): Promise<Record<string, unknown>> {
  const nomes =
    !v.all_establishments && v.establishment_ids.length > 0
      ? (await db.establishment.findMany({ where: { id: { in: v.establishment_ids } }, select: { name: true } })).map((l) => l.name).sort((a, b) => a.localeCompare(b, "pt-BR"))
      : [];
  return {
    name: v.name,
    kind: v.kind,
    acquirer: v.acquirer_name,
    conta: v.bank_account_name,
    days: v.days,
    installments_enabled: v.installments_enabled,
    lojas: v.all_establishments ? "Todas as lojas" : nomes.join(", "),
    enabled: v.enabled,
    taxas: textoDasTaxas(v.fees),
  };
}

async function acharForma(db: TenantPrismaClient, id: unknown) {
  if (typeof id !== "string" || !id) return null;
  return (await db.emporioPaymentMethod.findFirst({ where: { id }, include: INCLUDE })) as Linha | null;
}

// ---------------------------------------------------------------------------
// Formas iniciais (C187)
// ---------------------------------------------------------------------------

const INICIAIS: { name: string; kind: Tipo; seed_key: string }[] = [
  { name: "Cielo", kind: "credito", seed_key: "inicial:cielo" },
  { name: "Stone", kind: "credito", seed_key: "inicial:stone" },
  { name: "Mercado Pago", kind: "outro", seed_key: "inicial:mercado-pago" },
  { name: "Mercado Livre", kind: "outro", seed_key: "inicial:mercado-livre" },
];

/**
 * Cria, desligadas e sem conta, as formas que quase todo lojista usa. Idempotente
 * pelo `seed_key`. Não cria a do nome X quando já existe forma que começa por X,
 * nem quando existe adquirente ativa X com taxa vigente (a conta que já cadastrou
 * a Stone pelo caminho antigo não ganha uma "Stone" genérica).
 */
export async function garantirFormasIniciais(db: TenantPrismaClient): Promise<void> {
  for (const s of await formasIniciaisQueNasceriam(db)) {
    try {
      await db.$transaction(async (tx) => {
        const m = await tx.emporioPaymentMethod.create({
          data: scoped({ name: s.name, kind: s.kind, seed_key: s.seed_key, days: 1, enabled: false }),
        });
        await tx.emporioPaymentMethodFee.create({ data: scoped({ method_id: m.id, installments: 1, fee_pct: 0 }) });
      });
    } catch (err) {
      if (!ehErroUnico(err)) throw err;
    }
  }
}

/** Só leitura: quais das formas iniciais `garantirFormasIniciais` criaria agora (a mesma regra de pular). */
export async function formasIniciaisQueNasceriam(db: TenantPrismaClient): Promise<{ name: string; kind: Tipo; seed_key: string }[]> {
  const formas = await db.emporioPaymentMethod.findMany({ select: { name: true, seed_key: true } });
  const hoje = hojeEmBrasilia();
  const adquirentes = await db.cardAcquirer.findMany({ where: { archived_at: null }, select: { id: true, name: true } });
  const comTaxa = new Set(
    (
      await db.cardFeeRate.findMany({
        where: {
          acquirer_id: { in: adquirentes.map((a) => a.id) },
          valid_from: { lte: hoje },
          OR: [{ valid_to: null }, { valid_to: { gte: hoje } }],
        },
        select: { acquirer_id: true },
        distinct: ["acquirer_id"],
      })
    ).map((r) => r.acquirer_id),
  );
  const minusculo = (s: string) => s.toLocaleLowerCase("pt-BR");
  return INICIAIS.filter((s) => {
    const x = minusculo(s.name);
    if (formas.some((f) => f.seed_key === s.seed_key || minusculo(f.name).startsWith(x))) return false;
    return !adquirentes.some((a) => minusculo(a.name) === x && comTaxa.has(a.id));
  });
}

// ---------------------------------------------------------------------------
// Vender (C189, C190)
// ---------------------------------------------------------------------------

/** A forma com tudo o que a venda precisa (adquirente, conta, taxas, lojas); nula se não existe. */
export async function formaParaVenda(db: TenantPrismaClient, id: unknown): Promise<Linha | null> {
  return acharForma(db, id);
}

/**
 * A forma vale na loja: a conta é da mesma empresa da loja e a forma é de todas as lojas ou
 * lista esta. A empresa é conferida de novo aqui (o cadastro já a conferiu), porque a venda
 * por API não passa pela tela.
 */
export function formaValeNaLoja(forma: Linha, loja: { id: string; company_id: string }): boolean {
  if (!forma.bank_account || forma.bank_account.company_id !== loja.company_id) return false;
  return forma.all_establishments || forma.establishments.some((e) => e.establishment_id === loja.id);
}

export type FormaDoBalcao = {
  id: string;
  name: string;
  kind: Tipo;
  installments_enabled: boolean;
  /** Q673: falso esconde taxa, prazo, regra do dia útil e antecipação (vêm nulos); as parcelas continuam. */
  fees_visible: boolean;
  days: number | null;
  business_day_rule: RegraDiaUtil | null;
  fees: { installments: number; fee_pct: number | null; fee_fixed: number | null }[];
  /** A antecipação automática da maquininha da forma (a prévia do líquido); `since` em AAAA-MM-DD. */
  auto_anticipation_enabled: boolean | null;
  auto_anticipation_pct_month: number | null;
  auto_anticipation_business_days: number | null;
  auto_anticipation_since: string | null;
};

/** As formas ligadas, não arquivadas e com maquininha ativa que valem na loja. */
async function formasLigadasDaLoja(db: TenantPrismaClient, lojaId: string): Promise<Linha[]> {
  const loja = await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true, company_id: true } });
  if (!loja) return [];
  const rows = (await db.emporioPaymentMethod.findMany({
    where: { enabled: true, archived_at: null },
    include: INCLUDE,
    orderBy: { name: "asc" },
  })) as unknown as Linha[];
  return rows.filter((f) => f.acquirer && !f.acquirer.archived_at && formaValeNaLoja(f, loja));
}

/** Quantas formas ligadas valem na loja: o passo do cartão dos primeiros passos. */
export async function contarFormasLigadasDaLoja(db: TenantPrismaClient, lojaId: string): Promise<number> {
  return (await formasLigadasDaLoja(db, lojaId)).length;
}

export async function listarFormasDoBalcaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  establishmentId: string,
): Promise<ActionResult<FormaDoBalcao[]>> {
  const lojaId = typeof establishmentId === "string" ? establishmentId : "";
  const neg = await exigir(db, ator, "vendedor_da_loja", "ver as formas de pagamento", lojaId || undefined);
  if (neg) return neg;
  const loja = await acharLojaParaEscrita(db, ator, lojaId);
  if (!loja.ok) return loja;
  const formas = await formasLigadasDaLoja(db, loja.data.id);
  const ve = pode(await papelDoEmporio(db, ator), "ve_valores_da_venda", loja.data.id);
  return ok(
    formas.map((f): FormaDoBalcao => {
      const a = f.acquirer as NonNullable<Linha["acquirer"]>;
      const fees = viewDaForma(f).fees;
      return {
        id: f.id,
        name: f.name,
        kind: f.kind as Tipo,
        installments_enabled: f.installments_enabled,
        fees_visible: ve,
        days: ve ? f.days : null,
        business_day_rule: ve ? a.business_day_rule : null,
        fees: ve ? fees : fees.map((x) => ({ installments: x.installments, fee_pct: null, fee_fixed: null })),
        auto_anticipation_enabled: ve ? a.auto_anticipation_enabled : null,
        auto_anticipation_pct_month: ve ? decToNum(a.auto_anticipation_pct_month as never) : null,
        auto_anticipation_business_days: ve ? a.auto_anticipation_business_days : null,
        auto_anticipation_since: ve && a.auto_anticipation_since ? a.auto_anticipation_since.toISOString().slice(0, 10) : null,
      };
    }),
  );
}

// ---------------------------------------------------------------------------
// Ações (C186)
// ---------------------------------------------------------------------------

export async function listarFormasAction(db: TenantPrismaClient, ator: Ator): Promise<ActionResult<FormaView[]>> {
  const neg = await exigirUma(db, ator, ["dinheiro", "conta"], "ver as formas de pagamento");
  if (neg) return neg;
  await garantirFormasIniciais(db);
  const rows = await db.emporioPaymentMethod.findMany({
    include: INCLUDE,
    orderBy: [{ archived_at: { sort: "asc", nulls: "first" } }, { name: "asc" }],
  });
  return ok((rows as unknown as Linha[]).map(viewDaForma));
}

export async function criarFormaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: EntradaDaForma,
): Promise<ActionResult<FormaView>> {
  const neg = await exigirUma(db, ator, ["dinheiro", "conta"], "cadastrar uma forma de pagamento");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastro sem dinheiro");
  const n = await validar(db, input, null);
  if (!n.ok) return n;
  try {
    const criada = await runSerializableTenantTransaction(db, async (tx) => {
      const acquirerId =
        n.data.acquirer_id ??
        (n.data.enabled ? await adquirenteDaForma(tx, ator, n.data.name, n.data.conta?.id ?? null) : null);
      const fora = await recusaDeEmpresaDaMaquininha(tx, acquirerId, n.data.conta);
      if (fora) throw new RecusaDaForma(fora);
      const m = await tx.emporioPaymentMethod.create({
        data: scoped({
          name: n.data.name,
          kind: n.data.kind,
          acquirer_id: acquirerId,
          bank_account_id: n.data.conta?.id ?? null,
          days: n.data.days,
          installments_enabled: n.data.installments_enabled,
          all_establishments: n.data.all_establishments,
          enabled: n.data.enabled,
          updated_by_user_id: ator.id,
        }),
      });
      await gravarFilhos(tx, m.id, n.data);
      await registrarNoHistorico(tx, ator, {
        action: "forma.criar",
        target_type: "forma_pagamento",
        target_id: m.id,
        summary: `Criou a forma de pagamento ${m.name}`,
      });
      return (await acharForma(tx as unknown as TenantPrismaClient, m.id)) as Linha;
    });
    return ok(viewDaForma(criada));
  } catch (err) {
    if (err instanceof RecusaDaForma) return err.recusa;
    if (ehErroUnico(err)) return RECUSA("Já existe uma forma com este nome.", "name", 409);
    throw err;
  }
}

export async function editarFormaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: EntradaDaForma,
): Promise<ActionResult<FormaView>> {
  const neg = await exigirUma(db, ator, ["dinheiro", "conta"], "cadastrar uma forma de pagamento");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastro sem dinheiro");
  const atual = await acharForma(db, id);
  if (!atual) return NAO_ACHADA();
  if (atual.archived_at) return fail("VALIDATION_ERROR", "A forma está arquivada: reative antes de editar.", 422);
  const n = await validar(db, input, { id: atual.id, kind: atual.kind });
  if (!n.ok) return n;
  const antes = await paraHistorico(db, viewDaForma(atual));
  try {
    const nova = await runSerializableTenantTransaction(db, async (tx) => {
      // Sem escolha nova, a forma fica com a maquininha que já tem; ligada, ela precisa de uma ativa.
      let acquirerId = n.data.acquirer_id ?? atual.acquirer_id;
      if (n.data.enabled && !acquirerId) {
        acquirerId = await adquirenteDaForma(tx, ator, n.data.name, n.data.conta?.id ?? null);
      } else if (n.data.enabled && n.data.acquirer_id === null && atual.acquirer?.archived_at && acquirerId) {
        // A maquininha atual está arquivada: reativa essa mesma, em vez de criar outra com o nome da forma.
        await tx.cardAcquirer.update({ where: { id: acquirerId }, data: { archived_at: null, updated_by_user_id: ator.id } });
        await registrarNoHistorico(tx, ator, {
          action: "cartao.adquirente.reativar",
          target_type: "adquirente",
          target_id: acquirerId,
          summary: `Reativou a adquirente ${atual.acquirer.name}`,
        });
      }
      const fora = await recusaDeEmpresaDaMaquininha(tx, acquirerId, n.data.conta);
      if (fora) throw new RecusaDaForma(fora);
      await tx.emporioPaymentMethod.update({
        where: { id: atual.id },
        data: {
          name: n.data.name,
          kind: n.data.kind,
          acquirer_id: acquirerId,
          bank_account_id: n.data.conta?.id ?? null,
          days: n.data.days,
          installments_enabled: n.data.installments_enabled,
          all_establishments: n.data.all_establishments,
          enabled: n.data.enabled,
          updated_by_user_id: ator.id,
        },
      });
      await gravarFilhos(tx, atual.id, n.data);
      const depois = viewDaForma((await acharForma(tx as unknown as TenantPrismaClient, atual.id)) as Linha);
      await registrarNoHistorico(tx, ator, {
        action: "forma.editar",
        target_type: "forma_pagamento",
        target_id: atual.id,
        summary: `Editou a forma de pagamento ${depois.name}`,
        changes: diferencas(antes, await paraHistorico(tx as unknown as TenantPrismaClient, depois), CAMPOS_DA_FORMA),
      });
      return depois;
    });
    return ok(nova);
  } catch (err) {
    if (err instanceof RecusaDaForma) return err.recusa;
    if (ehErroUnico(err)) return RECUSA("Já existe uma forma com este nome.", "name", 409);
    throw err;
  }
}

export async function arquivarFormaAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<FormaView>> {
  const neg = await exigirUma(db, ator, ["dinheiro", "conta"], "cadastrar uma forma de pagamento");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastro sem dinheiro");
  const atual = await acharForma(db, id);
  if (!atual) return NAO_ACHADA();
  if (atual.archived_at) return ok(viewDaForma(atual));
  const nova = await runSerializableTenantTransaction(db, async (tx) => {
    await tx.emporioPaymentMethod.update({ where: { id: atual.id }, data: { archived_at: new Date(), updated_by_user_id: ator.id } });
    await registrarNoHistorico(tx, ator, {
      action: "forma.arquivar",
      target_type: "forma_pagamento",
      target_id: atual.id,
      summary: `Arquivou a forma de pagamento ${atual.name}`,
    });
    return viewDaForma((await acharForma(tx as unknown as TenantPrismaClient, atual.id)) as Linha);
  });
  return ok(nova);
}

export async function reativarFormaAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<FormaView>> {
  const neg = await exigirUma(db, ator, ["dinheiro", "conta"], "cadastrar uma forma de pagamento");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastro sem dinheiro");
  const atual = await acharForma(db, id);
  if (!atual) return NAO_ACHADA();
  if (!atual.archived_at) return ok(viewDaForma(atual));
  const semConta = !atual.bank_account_id;
  try {
    const nova = await runSerializableTenantTransaction(db, async (tx) => {
      // Q687: a maquininha pode ter mudado de empresa enquanto a forma estava arquivada.
      const fora = await recusaDeReativar(tx, atual);
      if (fora) throw new RecusaDaForma(fora);
      await tx.emporioPaymentMethod.update({
        where: { id: atual.id },
        data: { archived_at: null, ...(semConta ? { enabled: false } : {}), updated_by_user_id: ator.id },
      });
      await registrarNoHistorico(tx, ator, {
        action: "forma.reativar",
        target_type: "forma_pagamento",
        target_id: atual.id,
        summary: `Reativou a forma de pagamento ${atual.name}`,
      });
      return viewDaForma((await acharForma(tx as unknown as TenantPrismaClient, atual.id)) as Linha);
    });
    return ok(nova);
  } catch (err) {
    if (err instanceof RecusaDaForma) return err.recusa;
    throw err;
  }
}
