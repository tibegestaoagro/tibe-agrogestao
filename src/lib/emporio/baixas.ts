import type { Prisma } from "@/generated/prisma/client";
import { decToNum } from "@/lib/serialize";
import { fail } from "@/lib/actions/types";

/**
 * Meu Empório, Documento Mestre, Entrega 2a: o que se lê de uma baixa.
 *
 * `FinancialPayment.amount` positivo é baixa e negativo é estorno (C1): o pago
 * de um título é sempre a soma líquida, em centavos, e nunca um campo gravado
 * (invariante 2). Funções puras e de leitura; as escritas vivem nas actions.
 */

type Tx = Prisma.TransactionClient;

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Q402: a saída de CONTA BANCÁRIA sem saldo pode ser feita, mas só depois de a pessoa confirmar que a conta
 * vai ficar negativa. Nulo quando cabe no saldo ou quando a confirmação veio; senão a recusa 409 com os
 * dois números em `details`. A gaveta NÃO usa esta função: continua com `INSUFFICIENT_CASH`.
 */
export function recusaDeSaldoNegativo(saldoCent: number, valorCent: number, confirmar: boolean | undefined, campo: string) {
  if (saldoCent >= valorCent || confirmar === true) return null;
  const resultante = (saldoCent - valorCent) / 100;
  return fail(
    "SALDO_NEGATIVO_CONFIRMAR",
    `A conta tem ${brl(saldoCent / 100)} e a saída é de ${brl(valorCent / 100)}: o saldo ficaria em ${brl(resultante)}. Confirme para seguir.`,
    409,
    campo,
    { saldo_atual: saldoCent / 100, saldo_resultante: resultante },
  );
}

export type Situacao = "aberta" | "parcial" | "liquidada";

/** O pago líquido, em reais: baixas menos estornos. */
export function pagoLiquido(payments: { amount: unknown }[]): number {
  return payments.reduce((s, p) => s + centavos(decToNum(p.amount) ?? 0), 0) / 100;
}

/** Aberta (nada pago), parcial (algo pago, falta algo) ou liquidada (pago cobre o valor). */
export function situacaoDoTitulo(valor: number, pago: number): Situacao {
  const v = centavos(valor);
  const p = centavos(pago);
  if (p <= 0) return "aberta";
  return p >= v ? "liquidada" : "parcial";
}

/** C9: a conta tem baixa viva quando o pago líquido é maior que zero (a estornada por inteiro volta a ser "sem pagamento"). */
export async function temBaixaViva(tx: Tx, entryId: string): Promise<boolean> {
  const pagamentos = await tx.financialPayment.findMany({ where: { entry_id: entryId }, select: { amount: true } });
  return centavos(pagoLiquido(pagamentos)) > 0;
}
