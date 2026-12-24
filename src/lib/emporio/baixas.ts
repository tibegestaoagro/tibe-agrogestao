import type { Prisma } from "@/generated/prisma/client";
import { decToNum } from "@/lib/serialize";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { fimDeHojeEmBrasilia } from "@/lib/emporio/data-da-baixa";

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
/** Saldo da conta em centavos: o de hoje e o "Com agendados" (hoje mais o que ainda vai cair ou sair). */
export type SaldoParaConferir = { hoje: number; com_agendados: number };

/** Q478: o instante gravado no movimento cai depois de hoje em Brasília (a saída é agendada). */
export function ehInstanteFuturo(instante: Date, agora: Date = new Date()): boolean {
  return instante.getTime() >= fimDeHojeEmBrasilia(agora).getTime();
}

/**
 * Q478: além do saldo de hoje, o "Com agendados" também não pode ficar negativo sem confirmação. Saída de hoje
 * confere as duas bases (a de hoje primeiro); saída agendada (`futuro`) só a dos agendados, porque o dinheiro
 * dela não sai hoje. `details.base` diz qual disparou.
 */
export function recusaDeSaldoNegativo(
  saldo: SaldoParaConferir,
  valorCent: number,
  futuro: boolean,
  confirmar: boolean | undefined,
  campo: string,
): ActionResult<never> | null {
  if (confirmar === true) return null;
  if (!futuro && saldo.hoje - valorCent < 0) {
    const resultante = (saldo.hoje - valorCent) / 100;
    return fail(
      "SALDO_NEGATIVO_CONFIRMAR",
      `A conta tem ${brl(saldo.hoje / 100)} e a saída é de ${brl(valorCent / 100)}: o saldo ficaria em ${brl(resultante)}. Confirme para seguir.`,
      409,
      campo,
      { saldo_atual: saldo.hoje / 100, saldo_resultante: resultante, base: "hoje" },
    );
  }
  if (saldo.com_agendados - valorCent < 0) {
    const resultante = (saldo.com_agendados - valorCent) / 100;
    return fail(
      "SALDO_NEGATIVO_CONFIRMAR",
      `A conta tem ${brl(saldo.com_agendados / 100)} com os agendados e a saída é de ${brl(valorCent / 100)}: o saldo com agendados ficaria em ${brl(resultante)}. Confirme para seguir.`,
      409,
      campo,
      { saldo_atual: saldo.com_agendados / 100, saldo_resultante: resultante, base: "agendados" },
    );
  }
  return null;
}

export type Situacao = "aberta" | "parcial" | "liquidada";

type CamposDeEncargo = {
  interest_amount?: unknown;
  fine_amount?: unknown;
  other_charges_amount?: unknown;
  discount_amount?: unknown;
};

const cent = (v: unknown) => centavos(decToNum(v) ?? 0);

/** Juros, multa, acréscimos e desconto de uma baixa, em reais (nulo vale 0). */
export function encargosDaBaixa(p: CamposDeEncargo) {
  return {
    interest: cent(p.interest_amount) / 100,
    fine: cent(p.fine_amount) / 100,
    other_charges: cent(p.other_charges_amount) / 100,
    discount: cent(p.discount_amount) / 100,
  };
}

/** A baixa tem juros, multa, acréscimos ou desconto (a antiga, de campos nulos, não tem). */
export function temEncargosOuDesconto(p: CamposDeEncargo): boolean {
  return cent(p.interest_amount) + cent(p.fine_amount) + cent(p.other_charges_amount) + cent(p.discount_amount) > 0;
}

/**
 * Entrega 2b (C11): o DINHEIRO que a baixa moveu, em reais = principal + juros + multa + acréscimos - desconto.
 * `amount` é o principal (o que abate o título). Vale para a baixa positiva; o estorno (negativo) não carrega
 * encargos: o dinheiro dele é o do `CashMovement` inverso, que copia o da baixa original.
 */
export function dinheiroDaBaixa(p: { amount: unknown } & CamposDeEncargo): number {
  return (cent(p.amount) + cent(p.interest_amount) + cent(p.fine_amount) + cent(p.other_charges_amount) - cent(p.discount_amount)) / 100;
}

/** O dinheiro líquido das baixas de um título, em reais: o que entrou menos o que voltou (o estorno carrega os encargos com sinal trocado). */
export function dinheiroLiquido(baixas: ({ amount: unknown } & CamposDeEncargo)[]): number {
  return baixas.reduce((s, p) => s + Math.round(dinheiroDaBaixa(p) * 100), 0) / 100;
}

/** Juros, multa, acréscimos e desconto pedidos para UM título, em centavos. */
export type AjusteDaBaixa = {
  descontoCent: number;
  jurosCent: number;
  multaCent: number;
  outrosCent: number;
  motivo: string | null;
};

/**
 * Lê `discount`, `discount_reason`, `interest`, `fine` e `other_charges` de um item (TypeScript puro: o caminho do
 * agente desvia do Zod). Nulo quando tudo é zero ou ausente (baixa comum).
 */
export function lerAjusteDaBaixa(raw: Record<string, unknown> | null | undefined): ActionResult<AjusteDaBaixa | null> {
  const campo = (nome: string, rotulo: string): ActionResult<number> => {
    const v = raw?.[nome];
    if (v === undefined || v === null) return ok(0);
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      return fail("VALIDATION_ERROR", `${rotulo} deve ser um valor de zero para cima.`, 422, nome);
    }
    return ok(centavos(v));
  };
  const desconto = campo("discount", "O desconto");
  if (!desconto.ok) return desconto;
  const juros = campo("interest", "Os juros");
  if (!juros.ok) return juros;
  const multa = campo("fine", "A multa");
  if (!multa.ok) return multa;
  const outros = campo("other_charges", "Os acréscimos");
  if (!outros.ok) return outros;
  const motivoBruto = raw?.discount_reason;
  if (motivoBruto !== undefined && motivoBruto !== null && typeof motivoBruto !== "string") {
    return fail("VALIDATION_ERROR", "O motivo do desconto deve ser um texto.", 422, "discount_reason");
  }
  const motivo = typeof motivoBruto === "string" ? motivoBruto.trim() : "";
  if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo do desconto deve ter até 300 caracteres.", 422, "discount_reason");
  if (desconto.data + juros.data + multa.data + outros.data === 0) return ok(null);
  return ok({ descontoCent: desconto.data, jurosCent: juros.data, multaCent: multa.data, outrosCent: outros.data, motivo: motivo || null });
}

/**
 * C98: quais encargos o pedido trouxe. Ausente ou nulo é "não informado" (o automático entra); zero é informado, e é
 * assim que a pessoa pede para não cobrar. Mesmo item que `lerAjusteDaBaixa` lê (o do agente não passa pelo Zod).
 */
export function encargosInformados(raw: Record<string, unknown> | null | undefined): { juros: boolean; multa: boolean } {
  const trouxe = (nome: string) => raw?.[nome] !== undefined && raw?.[nome] !== null;
  return { juros: trouxe("interest"), multa: trouxe("fine") };
}

/**
 * C12: de um título com `abertoCent` em aberto e `disponivelCent` de DINHEIRO para ele, o principal que a baixa
 * abate e o dinheiro que ela move. `principal = min(aberto, dinheiro + desconto - encargos)` e
 * `dinheiro = principal + encargos - desconto`. Desconto maior que o aberto recusa (campo `discount`); todo desconto
 * exige motivo (campo `discount_reason`, Q412). Principal 0 (o dinheiro não cobre os encargos)
 * volta como `principalCent: 0` para o chamador decidir.
 */
export function resolverBaixa(
  abertoCent: number,
  disponivelCent: number,
  ajuste: AjusteDaBaixa | null,
): ActionResult<{ principalCent: number; dinheiroCent: number }> {
  if (!ajuste) {
    const p = Math.min(abertoCent, disponivelCent);
    return ok({ principalCent: p, dinheiroCent: p });
  }
  if (ajuste.descontoCent > abertoCent) {
    return fail("DISCOUNT_EXCEEDS_OPEN", `O desconto passa do que falta na conta: faltam ${brl(abertoCent / 100)}.`, 422, "discount");
  }
  // Q412: todo desconto precisa de motivo, não só o que zera o dinheiro.
  if (ajuste.descontoCent > 0 && !ajuste.motivo) {
    return fail("DISCOUNT_REASON_REQUIRED", "Todo desconto precisa de um motivo.", 422, "discount_reason");
  }
  const encargos = ajuste.jurosCent + ajuste.multaCent + ajuste.outrosCent;
  const principalCent = Math.min(abertoCent, disponivelCent + ajuste.descontoCent - encargos);
  if (principalCent <= 0) return ok({ principalCent: 0, dinheiroCent: 0 });
  const dinheiroCent = principalCent + encargos - ajuste.descontoCent;
  return ok({ principalCent, dinheiroCent });
}

/**
 * Q412: só a gestão dá (ou registra) desconto: Gestor da loja, Financeiro, Gerente geral e Dono. Vendedor e Caixa
 * baixam sem desconto. Nulo quando ninguém pediu desconto ou quando `podeDar`; senão a recusa 403 no campo `discount`.
 */
export function recusaDeDescontoSemPapel(ajustes: (AjusteDaBaixa | null | undefined)[], podeDar: boolean) {
  if (podeDar || !ajustes.some((a) => a && a.descontoCent > 0)) return null;
  return fail("DISCOUNT_NOT_ALLOWED", "Só a gestão (gestor da loja, financeiro, gerente geral ou dono) pode dar desconto.", 403, "discount");
}

/** Os campos de encargo para gravar na `FinancialPayment` (nulo quando a baixa é comum). */
export function camposDeEncargoParaGravar(a: AjusteDaBaixa | null) {
  if (!a) return {};
  const v = (c: number) => (c > 0 ? c / 100 : null);
  return {
    interest_amount: v(a.jurosCent),
    fine_amount: v(a.multaCent),
    other_charges_amount: v(a.outrosCent),
    discount_amount: v(a.descontoCent),
    discount_reason: a.descontoCent > 0 ? a.motivo : null,
  };
}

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

type ComNome = { name: string } | null;

/** De onde o dinheiro de um movimento saiu (ou para onde voltou), como a aba Pagas e o detalhe da conta o dizem. */
export function rotuloDoLugar(m: { establishment: ComNome; manager_establishment: ComNome; bank_account: ComNome }): string {
  if (m.establishment) return `Gaveta da ${m.establishment.name}`;
  if (m.manager_establishment) return `Com a gerência: ${m.manager_establishment.name}`;
  return m.bank_account?.name ?? "Conta bancária";
}
