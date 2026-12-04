import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import type { TenantTransactionClient } from "@/lib/financial";

/**
 * Meu Empório, Entrega 6a (C106 a C108): a guarda do período fechado. Toda escrita que mexe em dinheiro ou
 * resultado de uma empresa chama `guardaDoPeriodo` DENTRO da sua transação, antes de gravar. Sem nenhuma linha de
 * `EmporioPeriodClose`, a guarda passa sempre: nada muda para quem nunca fechou um mês.
 */

export type TenantTx = TenantTransactionClient;
export type TipoDeFechamento = "financeiro" | "economico";
export type EfeitoNoPeriodo = { companyId: string; data: Date | string; tipo: TipoDeFechamento; field: string };

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "2026-11" vira "novembro de 2026". */
export function mesPorExtenso(mes: string): string {
  const [ano, m] = mes.split("-");
  return `${MESES[Number(m) - 1] ?? m} de ${ano}`;
}

/**
 * O mês (AAAA-MM) de uma data, em Brasília. Texto `AAAA-MM-DD` e `Date` à meia-noite UTC exata são DIA DE
 * CALENDÁRIO (`due_date`, `balance_on`) e valem pelo próprio dia; qualquer outro instante (`sold_at`, `occurred_at`)
 * é cortado no fuso de Brasília. Um instante que caia justo em 00:00:00.000Z seria lido como dia de calendário:
 * o custo é aceito porque a alternativa deslocaria todo vencimento do dia 1 para o mês anterior.
 */
export function mesDe(data: Date | string): string {
  if (typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data)) return data.slice(0, 7);
  const d = typeof data === "string" ? new Date(data) : data;
  if (Number.isNaN(d.getTime())) throw new Error("mesDe: data inválida");
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) {
    return d.toISOString().slice(0, 7);
  }
  return diaIsoEmBrasilia(d).slice(0, 7);
}

/**
 * C107: recusa (409 `PERIODO_FECHADO`, no `field` do efeito) o efeito que cai num mês fechado, do mesmo tipo, da
 * mesma empresa. Lista vazia passa. O fechamento vigente é o de `reopened_at` nulo.
 */
export async function guardaDoPeriodo(tx: TenantTx, efeitos: EfeitoNoPeriodo[]): Promise<ActionResult<null>> {
  if (efeitos.length === 0) return ok(null);
  const alvos = efeitos.map((e) => ({ ...e, mes: mesDe(e.data) }));
  const vigentes = await tx.emporioPeriodClose.findMany({
    where: {
      reopened_at: null,
      OR: alvos.map((a) => ({ company_id: a.companyId, month: a.mes, kind: a.tipo })),
    },
    select: { company_id: true, month: true, kind: true },
  });
  if (vigentes.length === 0) return ok(null);
  for (const a of alvos) {
    if (!vigentes.some((v) => v.company_id === a.companyId && v.month === a.mes && v.kind === a.tipo)) continue;
    const empresa = await tx.emporioCompany.findFirst({ where: { id: a.companyId }, select: { name: true } });
    const quem = a.tipo === "financeiro" ? "O financeiro" : "O resultado";
    return fail(
      "PERIODO_FECHADO",
      `${quem} de ${mesPorExtenso(a.mes)} da empresa ${empresa?.name ?? ""} está fechado. Use uma data de um mês aberto ou peça para reabrir o mês.`,
      409,
      a.field,
    );
  }
  return ok(null);
}

/** C150: o retrato de um fechamento recém-gravado ainda não foi calculado; quem lê o mês usa os dados vivos. */
export const RETRATO_PENDENTE = "retrato_pendente";

/** C108: marca, só para quem procura depois, a escrita que grava sempre com a data de hoje. Não faz nada. */
export function escritaComDataDeHoje(): void {}

/** C109: marca a escrita de um arquivo de dinheiro que não toca dinheiro nem resultado. O motivo não pode ser vazio. */
export function semEfeitoNoPeriodo(motivo: string): void {
  if (!motivo.trim()) throw new Error("semEfeitoNoPeriodo: diga o motivo");
}

export async function empresaDaLoja(tx: TenantTx, establishmentId: string): Promise<string> {
  const l = await tx.establishment.findFirstOrThrow({ where: { id: establishmentId }, select: { company_id: true } });
  return l.company_id;
}

export async function empresaDaConta(tx: TenantTx, bankAccountId: string): Promise<string> {
  const c = await tx.bankAccount.findFirstOrThrow({ where: { id: bankAccountId }, select: { company_id: true } });
  return c.company_id;
}

/** A empresa do título: a da loja, ou `emporio_company_id` quando não há loja. Nulo se não tem nenhuma das duas. */
export async function empresaDoTitulo(tx: TenantTx, entryId: string): Promise<string | null> {
  const e = await tx.financialEntry.findFirst({
    where: { id: entryId },
    select: { emporio_company_id: true, establishment: { select: { company_id: true } } },
  });
  return e?.establishment?.company_id ?? e?.emporio_company_id ?? null;
}
