import { fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { reaisBr } from "@/lib/numero-br";
import { inicioDoDiaEmSaoPaulo } from "@/lib/dia-calendario";
import { dataBr, diaEmBrasilia } from "@/lib/emporio/datas";
import { empresaDoTitulo, guardaDoPeriodo } from "@/lib/emporio/fechamento";
import type { TenantTransactionClient } from "@/lib/financial";

/**
 * Meu Empório, Q555 a Q561: o pagamento feito no próprio lançamento (compra à vista ou com entrada, despesa da nota à
 * vista), que o Cancelar compra e o Corrigir lançamento desfazem junto. Aqui só se lê e se confere; quem estorna é
 * `estornarBaixasDoLancamentoNaTx`.
 */

export type VoltaDoDinheiro = {
  place: { kind: "conta" | "gaveta" | "gerencia"; id: string; name: string };
  amount: number;
  /** AAAA-MM-DD: o dia em que a volta entra. */
  occurred_on: string;
};
export type PreviaDoDesfazer = { refunds: VoltaDoDinheiro[]; refund_total: number };

export type BaixaDoLancamento = {
  payment_id: string;
  entry_id: string;
  /** O que ainda falta estornar dela, em centavos. */
  cent: number;
  dia: Date;
  instante: Date;
  place: VoltaDoDinheiro["place"];
  conciliada: boolean;
  pago_em: Date;
};

const centavos = (v: unknown) => Math.round(Number(((decToNum(v as never) ?? 0) * 100).toPrecision(12)));

/** A despesa da nota nasce e é paga na mesma operação; o pagamento pelo A pagar vem depois. */
const MESMA_OPERACAO_MS = 60_000;

const BAIXA_VIVA = { amount: { gt: 0 }, reverses_payment_id: null, reversed_at: null } as const;

/** As baixas vivas feitas no próprio lançamento destas contas (Q556), com a data em que o dinheiro volta (Q558). */
export async function baixasDoLancamento(tx: TenantTransactionClient, entryIds: string[]): Promise<BaixaDoLancamento[]> {
  if (entryIds.length === 0) return [];
  const pagamentos = await tx.financialPayment.findMany({
    where: { entry_id: { in: entryIds }, ...BAIXA_VIVA },
    include: {
      entry: { select: { created_at: true, emporio_manual: true } },
      reversals: { select: { amount: true } },
      cash_movements: {
        where: { origin: { in: ["pagamento_compra", "pagamento_despesa"] }, reverses_movement_id: null },
        include: {
          establishment: { select: { id: true, name: true } },
          manager_establishment: { select: { id: true, name: true } },
          bank_account: { select: { id: true, name: true } },
          statement_line: { select: { id: true } },
        },
      },
    },
    orderBy: { created_at: "asc" },
  });
  const agora = new Date();
  const baixas: BaixaDoLancamento[] = [];
  for (const p of pagamentos) {
    const m = p.cash_movements[0];
    if (!m) continue;
    // A conta da compra só conta pela origem dela: a parcela paga logo depois, pelo A pagar, grava "pagamento_despesa".
    const noAto =
      m.origin === "pagamento_compra" ||
      (p.entry.emporio_manual && p.created_at.getTime() - p.entry.created_at.getTime() <= MESMA_OPERACAO_MS);
    if (!noAto) continue;
    const cent = centavos(p.amount) + p.reversals.reduce((s, r) => s + centavos(r.amount), 0);
    if (cent <= 0) continue;
    // Da conta, no dia em que saiu: o banco só teve uma saída. Mês fechado ou gaveta (o turno é o de agora): hoje.
    let instante = agora;
    if (m.bank_account) {
      const companyId = await empresaDoTitulo(tx, p.entry_id);
      const aberto = !companyId || (await guardaDoPeriodo(tx, [{ companyId, data: p.paid_at, tipo: "financeiro", field: "occurred_on" }])).ok;
      if (aberto) instante = p.paid_at;
    }
    // Compra lançada com data futura: a volta não pode cair antes da saída.
    if (diaEmBrasilia(p.paid_at) > diaEmBrasilia(instante)) instante = p.paid_at;
    baixas.push({
      payment_id: p.id,
      entry_id: p.entry_id,
      cent,
      instante,
      dia: inicioDoDiaEmSaoPaulo(instante),
      place: m.bank_account
        ? { kind: "conta", id: m.bank_account.id, name: m.bank_account.name }
        : m.manager_establishment
          ? { kind: "gerencia", id: m.manager_establishment.id, name: m.manager_establishment.name }
          : { kind: "gaveta", id: m.establishment?.id ?? "", name: m.establishment?.name ?? "" },
      pago_em: p.paid_at,
      conciliada: m.reconciled_at !== null || m.statement_line !== null,
    });
  }
  return baixas;
}

/** O aviso da tela: uma linha por lugar e dia. */
export function previaDasVoltas(baixas: BaixaDoLancamento[]): PreviaDoDesfazer {
  const linhas = new Map<string, { volta: VoltaDoDinheiro; cent: number }>();
  for (const b of baixas) {
    const occurred_on = diaEmBrasilia(b.instante);
    const chave = `${b.place.kind}:${b.place.id}:${occurred_on}`;
    const linha = linhas.get(chave) ?? { volta: { place: b.place, amount: 0, occurred_on }, cent: 0 };
    linha.cent += b.cent;
    linha.volta.amount = linha.cent / 100;
    linhas.set(chave, linha);
  }
  return { refunds: [...linhas.values()].map((l) => l.volta), refund_total: baixas.reduce((s, b) => s + b.cent, 0) / 100 };
}

/**
 * O que impede de desfazer o pagamento: saída já conferida com o banco (Q560), compra antiga sem saída registrada (Q561)
 * e total diferente do que a tela mostrou (Q557), inclusive o de uma página aberta antes de o aviso existir.
 */
export async function recusaDoDesfazer(
  tx: TenantTransactionClient,
  entryIds: string[],
  baixas: BaixaDoLancamento[],
  refundTotal: number | undefined,
): Promise<ActionResult<never> | null> {
  // A baixa do A pagar sempre tem liquidação; sem ela e sem movimento, é a compra de antes da Q215.
  const semSaida = await tx.financialPayment.findFirst({
    where: { entry_id: { in: entryIds }, ...BAIXA_VIVA, settlement_id: null, emporio_check_id: null, cash_movements: { none: {} } },
    select: { id: true },
  });
  if (semSaida) {
    return fail(
      "PURCHASE_PAYMENT_UNTRACKED",
      "Esta compra foi paga antes de o Tibé registrar de onde saiu o dinheiro: ela não se cancela por aqui.",
      409,
    );
  }
  const conferida = baixas.find((b) => b.conciliada);
  if (conferida) {
    const saiu = dataBr(diaEmBrasilia(conferida.pago_em));
    return fail(
      "PAYMENT_RECONCILED",
      `O pagamento de ${reaisBr(conferida.cent / 100)} da conta ${conferida.place.name}, em ${saiu}, já foi conferido com o banco. Desfaça a conferência antes.`,
      409,
    );
  }
  const total = previaDasVoltas(baixas).refund_total;
  if (centavos(refundTotal ?? 0) !== centavos(total)) {
    return fail(
      "REFUND_CHANGED",
      total > 0
        ? `Este lançamento já foi pago: ${reaisBr(total)} voltam para de onde saíram. Confira e confirme de novo.`
        : "Não há mais dinheiro para voltar. Confira e confirme de novo.",
      409,
      undefined,
      { refund_total: total },
    );
  }
  return null;
}
