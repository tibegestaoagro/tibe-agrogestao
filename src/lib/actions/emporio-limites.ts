import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigirUma } from "@/lib/emporio/papel";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { diferencas, dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import type { Ator } from "@/lib/actions/emporio-catalogo";

/**
 * Meu Empório, Entrega 4a (C34): o limite bancário (cheque especial) de uma conta, por vigência. Só informa: nada
 * aqui bloqueia pagamento ou transferência (a confirmação de saldo negativo, Q402, segue como era). Não existe
 * apagar: o limite que acabou é encerrado, e o histórico das vigências fica. A permissão é a do cadastro de conta.
 */

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const diaDeCalendario = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const dia = (d: Date) => d.toISOString().slice(0, 10);
const VALOR_MAXIMO = 9_999_999_999.99;
const TAXA_MAXIMA = 999.9999;

export type LimiteView = {
  id: string;
  bank_account_id: string;
  amount: number;
  starts_on: string;
  ends_on: string | null;
  monthly_rate: number | null;
  notes: string | null;
  /** `vigente` (hoje está dentro), `futuro` (ainda não começou) ou `encerrado`. */
  status: "vigente" | "futuro" | "encerrado";
  created_at: string;
};

type LinhaDoLimite = {
  id: string;
  bank_account_id: string;
  amount: unknown;
  starts_on: Date;
  ends_on: Date | null;
  monthly_rate: unknown;
  notes: string | null;
  created_at: Date;
};

export function statusDoLimite(l: { starts_on: Date; ends_on: Date | null }, hoje: Date): LimiteView["status"] {
  if (l.starts_on.getTime() > hoje.getTime()) return "futuro";
  if (l.ends_on && l.ends_on.getTime() < hoje.getTime()) return "encerrado";
  return "vigente";
}

function viewDoLimite(l: LinhaDoLimite, hoje: Date): LimiteView {
  return {
    id: l.id,
    bank_account_id: l.bank_account_id,
    amount: decToNum(l.amount as never) ?? 0,
    starts_on: dia(l.starts_on),
    ends_on: l.ends_on ? dia(l.ends_on) : null,
    monthly_rate: l.monthly_rate == null ? null : (decToNum(l.monthly_rate as never) ?? 0),
    notes: l.notes,
    status: statusDoLimite(l, hoje),
    created_at: isoOrNull(l.created_at) as string,
  };
}

class RecusaDoLimite extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa do limite");
  }
}

const CONTA_NAO_ACHADA = () => fail("NOT_FOUND", "Conta não encontrada.", 404, "bank_account_id");
const LIMITE_NAO_ACHADO = () => fail("NOT_FOUND", "Limite não encontrado.", 404, "limit_id");

const ORDEM_DO_STATUS = { vigente: 0, futuro: 1, encerrado: 2 } as const;

/** Os limites de uma conta: o vigente primeiro, depois os futuros e os encerrados, do mais recente ao mais antigo. */
export async function listarLimitesAction(db: TenantPrismaClient, ator: Ator, contaId: string): Promise<ActionResult<LimiteView[]>> {
  const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "ver os limites de uma conta bancária");
  if (neg) return neg;
  if (typeof contaId !== "string" || !contaId || !(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }))) {
    return CONTA_NAO_ACHADA();
  }
  const hoje = hojeEmBrasilia();
  const linhas = await db.emporioBankLimit.findMany({ where: { bank_account_id: contaId }, orderBy: [{ starts_on: "desc" }, { id: "desc" }] });
  const views = linhas.map((l) => viewDoLimite(l, hoje));
  return ok(views.sort((a, b) => ORDEM_DO_STATUS[a.status] - ORDEM_DO_STATUS[b.status]));
}

type EntradaDoLimite = { amount?: number; starts_on?: Date; ends_on?: Date | null; monthly_rate?: number | null; notes?: string | null };

function validarValor(v: unknown): ActionResult<number> {
  if (typeof v !== "number" || !Number.isFinite(v) || centavos(v) <= 0) {
    return fail("VALIDATION_ERROR", "O limite deve ser maior que zero.", 422, "amount");
  }
  if (v > VALOR_MAXIMO) return fail("VALIDATION_ERROR", "O limite é grande demais.", 422, "amount");
  return ok(centavos(v) / 100);
}

function validarTaxa(v: unknown): ActionResult<number | null> {
  if (v === undefined || v === null) return ok(null);
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > TAXA_MAXIMA) {
    return fail("VALIDATION_ERROR", `A taxa mensal deve ficar entre 0 e ${TAXA_MAXIMA.toString().replace(".", ",")}.`, 422, "monthly_rate");
  }
  return ok(Math.round(v * 10_000) / 10_000);
}

function validarNotas(v: unknown): ActionResult<string | null> {
  if (v === undefined || v === null) return ok(null);
  if (typeof v !== "string") return fail("VALIDATION_ERROR", "A observação deve ser um texto.", 422, "notes");
  const n = v.trim();
  if (n.length > 300) return fail("VALIDATION_ERROR", "A observação deve ter até 300 caracteres.", 422, "notes");
  return ok(n || null);
}

/** Vigências da mesma conta não se sobrepõem; sem fim é um intervalo aberto. Dentro da transação. */
async function conferirSobreposicao(
  tx: TenantPrismaClient,
  contaId: string,
  inicio: Date,
  fim: Date | null,
  ignorarId: string | null,
): Promise<void> {
  const choque = await tx.emporioBankLimit.findFirst({
    where: {
      bank_account_id: contaId,
      ...(ignorarId ? { id: { not: ignorarId } } : {}),
      ...(fim ? { starts_on: { lte: fim } } : {}),
      OR: [{ ends_on: null }, { ends_on: { gte: inicio } }],
    },
    select: { starts_on: true, ends_on: true },
  });
  if (choque) {
    const ate = choque.ends_on ? `até ${dia(choque.ends_on).split("-").reverse().join("/")}` : "sem data de fim";
    throw new RecusaDoLimite(
      fail("LIMIT_OVERLAP", `Já existe um limite vigente nesse período (desde ${dia(choque.starts_on).split("-").reverse().join("/")}, ${ate}). Encerre-o antes.`, 409, "starts_on"),
    );
  }
}

const CAMPOS_DO_HISTORICO = { amount: "Valor", starts_on: "Início", ends_on: "Fim", monthly_rate: "Taxa mensal (%)", notes: "Observação" };

function paraHistorico(l: { amount: number; starts_on: Date; ends_on: Date | null; monthly_rate: number | null; notes: string | null }) {
  return { amount: l.amount, starts_on: dia(l.starts_on), ends_on: l.ends_on ? dia(l.ends_on) : null, monthly_rate: l.monthly_rate, notes: l.notes };
}

async function nomeDaConta(tx: TenantPrismaClient, contaId: string): Promise<string> {
  return (await tx.bankAccount.findFirst({ where: { id: contaId }, select: { name: true } }))?.name ?? "";
}

export async function criarLimiteAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  input: EntradaDoLimite,
): Promise<ActionResult<LimiteView>> {
  const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "definir o limite de uma conta bancária");
  if (neg) return neg;
  const valor = validarValor(input?.amount);
  if (!valor.ok) return valor;
  if (!dataValida(input?.starts_on)) return fail("VALIDATION_ERROR", "Informe o dia em que o limite começa.", 422, "starts_on");
  const inicio = diaDeCalendario(input.starts_on);
  let fim: Date | null = null;
  if (input.ends_on !== undefined && input.ends_on !== null) {
    if (!dataValida(input.ends_on)) return fail("VALIDATION_ERROR", "Informe uma data de fim válida.", 422, "ends_on");
    fim = diaDeCalendario(input.ends_on);
    if (fim.getTime() < inicio.getTime()) return fail("VALIDATION_ERROR", "O fim não pode ser antes do início.", 422, "ends_on");
  }
  const taxa = validarTaxa(input.monthly_rate);
  if (!taxa.ok) return taxa;
  const notas = validarNotas(input.notes);
  if (!notas.ok) return notas;
  if (typeof contaId !== "string" || !contaId || !(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }))) {
    return CONTA_NAO_ACHADA();
  }

  try {
    const criado = await runSerializableTenantTransaction(db, async (tx) => {
      const leitor = tx as unknown as TenantPrismaClient;
      await conferirSobreposicao(leitor, contaId, inicio, fim, null);
      const l = await tx.emporioBankLimit.create({
        data: scoped({
          bank_account_id: contaId,
          amount: valor.data,
          starts_on: inicio,
          ends_on: fim,
          monthly_rate: taxa.data,
          notes: notas.data,
          created_by_user_id: ator.id,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "limite_bancario.criar",
        target_type: "limite_bancario",
        target_id: l.id,
        summary: `Definiu o limite de ${dinheiro(valor.data)} da conta ${await nomeDaConta(leitor, contaId)}, desde ${dia(inicio).split("-").reverse().join("/")}`,
      });
      return l;
    });
    return ok(viewDoLimite(criado, hojeEmBrasilia()));
  } catch (err) {
    if (err instanceof RecusaDoLimite) return err.recusa;
    throw err;
  }
}

/** Edita o limite: valor, vigência, taxa e observação. O que não vem fica como está; `null` limpa fim, taxa e observação. */
export async function editarLimiteAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  limiteId: string,
  input: EntradaDoLimite,
): Promise<ActionResult<LimiteView>> {
  const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "mudar o limite de uma conta bancária");
  if (neg) return neg;
  const atual = await achar(db, contaId, limiteId);
  if (!atual.ok) return atual;
  const antes = atual.data;

  const data: { amount?: number; starts_on?: Date; ends_on?: Date | null; monthly_rate?: number | null; notes?: string | null } = {};
  if (input?.amount !== undefined) {
    const v = validarValor(input.amount);
    if (!v.ok) return v;
    data.amount = v.data;
  }
  if (input?.starts_on !== undefined) {
    if (!dataValida(input.starts_on)) return fail("VALIDATION_ERROR", "Informe o dia em que o limite começa.", 422, "starts_on");
    data.starts_on = diaDeCalendario(input.starts_on);
  }
  if (input?.ends_on !== undefined) {
    if (input.ends_on === null) data.ends_on = null;
    else if (!dataValida(input.ends_on)) return fail("VALIDATION_ERROR", "Informe uma data de fim válida.", 422, "ends_on");
    else data.ends_on = diaDeCalendario(input.ends_on);
  }
  if (input?.monthly_rate !== undefined) {
    const t = validarTaxa(input.monthly_rate);
    if (!t.ok) return t;
    data.monthly_rate = t.data;
  }
  if (input?.notes !== undefined) {
    const n = validarNotas(input.notes);
    if (!n.ok) return n;
    data.notes = n.data;
  }
  return gravarMudanca(db, ator, antes, data, "limite_bancario.editar", "Mudou");
}

/** Encerra o limite: o fim passa a ser hoje (Brasília) ou o dia informado. O limite continua na lista. */
export async function encerrarLimiteAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  limiteId: string,
  input: { ends_on?: Date | null } = {},
): Promise<ActionResult<LimiteView>> {
  const neg = await exigirUma(db, ator, ["conta", "dinheiro"], "encerrar o limite de uma conta bancária");
  if (neg) return neg;
  const atual = await achar(db, contaId, limiteId);
  if (!atual.ok) return atual;
  let fim = hojeEmBrasilia();
  if (input?.ends_on !== undefined && input.ends_on !== null) {
    if (!dataValida(input.ends_on)) return fail("VALIDATION_ERROR", "Informe uma data de fim válida.", 422, "ends_on");
    fim = diaDeCalendario(input.ends_on);
  }
  if (fim.getTime() < atual.data.starts_on.getTime() && atual.data.starts_on.getTime() > hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "Esse limite ainda não começou: para corrigi-lo, mude a data de início.", 422, "ends_on");
  }
  return gravarMudanca(db, ator, atual.data, { ends_on: fim }, "limite_bancario.encerrar", "Encerrou");
}

async function achar(db: TenantPrismaClient, contaId: string, limiteId: string): Promise<ActionResult<LinhaDoLimite & { amount: number; monthly_rate: number | null }>> {
  if (typeof contaId !== "string" || !contaId || !(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }))) {
    return CONTA_NAO_ACHADA();
  }
  const l = typeof limiteId === "string" && limiteId ? await db.emporioBankLimit.findFirst({ where: { id: limiteId, bank_account_id: contaId } }) : null;
  if (!l) return LIMITE_NAO_ACHADO();
  return ok({ ...l, amount: decToNum(l.amount) ?? 0, monthly_rate: l.monthly_rate == null ? null : (decToNum(l.monthly_rate) ?? 0) });
}

async function gravarMudanca(
  db: TenantPrismaClient,
  ator: Ator,
  antes: LinhaDoLimite & { amount: number; monthly_rate: number | null },
  data: { amount?: number; starts_on?: Date; ends_on?: Date | null; monthly_rate?: number | null; notes?: string | null },
  acao: "limite_bancario.editar" | "limite_bancario.encerrar",
  verbo: string,
): Promise<ActionResult<LimiteView>> {
  const inicio = data.starts_on ?? antes.starts_on;
  const fim = data.ends_on !== undefined ? data.ends_on : antes.ends_on;
  if (fim && fim.getTime() < inicio.getTime()) {
    return fail("VALIDATION_ERROR", "O fim não pode ser antes do início.", 422, "ends_on");
  }
  try {
    const gravado = await runSerializableTenantTransaction(db, async (tx) => {
      const leitor = tx as unknown as TenantPrismaClient;
      await conferirSobreposicao(leitor, antes.bank_account_id, inicio, fim, antes.id);
      const l = await tx.emporioBankLimit.update({ where: { id: antes.id }, data });
      const depois = { ...antes, ...data, amount: data.amount ?? antes.amount, monthly_rate: data.monthly_rate !== undefined ? data.monthly_rate : antes.monthly_rate };
      await registrarNoHistorico(tx, ator, {
        action: acao,
        target_type: "limite_bancario",
        target_id: antes.id,
        summary: `${verbo} o limite de ${dinheiro(depois.amount)} da conta ${await nomeDaConta(leitor, antes.bank_account_id)}`,
        changes: diferencas(
          paraHistorico({ ...antes, notes: antes.notes }),
          paraHistorico({ amount: depois.amount, starts_on: inicio, ends_on: fim, monthly_rate: depois.monthly_rate, notes: data.notes !== undefined ? data.notes : antes.notes }),
          CAMPOS_DO_HISTORICO,
        ),
      });
      return l;
    });
    return ok(viewDoLimite(gravado, hojeEmBrasilia()));
  } catch (err) {
    if (err instanceof RecusaDoLimite) return err.recusa;
    throw err;
  }
}
