import type { Prisma, NegotiationEntryRole, WorkerEntryKind, PaymentMethod } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";

// O RelatedModule do Prisma, IMPORTADO, não espelhado à mão.
//
// Até 2026-09-02 esta linha era uma união escrita a mão, e ela já tinha sido
// alargada uma vez (confinamento, 31/08). Na segunda vez que o enum cresceu
// (leite), os dois espelhos deste projeto voltaram a ficar para trás juntos, e
// o `tsc` só reclamou porque o valor novo foi usado no mesmo commit. Importar
// é a versão que não pode envelhecer: é a mesma lição do
// `Record<string, ...>` em `docs/conhecimento/`.
import type { RelatedModule } from "@/generated/prisma/enums";
type EntryType = "income" | "expense";
type EntryStatus = "pending" | "paid" | "overdue";

/**
 * A conta é do Empório quando tem loja ou veio do módulo `emporio` (Q222).
 * O Financeiro do Tibé recusa essas: pagar sem `CashMovement` deixaria o
 * dinheiro "pago" sem sair de lugar nenhum.
 */
export const ENTRY_DO_EMPORIO_MSG = "Esta conta é do Empório: pague, adie ou cancele em Meu Empório > Financeiro.";

export function ehDoEmporio(entry: { establishment_id: string | null; related_module: string }): boolean {
  return entry.establishment_id !== null || entry.related_module === "emporio";
}

export type TenantTransactionClient = Prisma.TransactionClient;
export type FinancialEntryCreateClient = {
  financialEntry: {
    create(args: Prisma.FinancialEntryCreateArgs): Promise<{ id: string }>;
  };
  /**
   * Módulo 35, fase 1: quem cria lançamento já pago precisa saber criar o
   * pagamento junto, senão ele nasce com pago zero. Ver `createLinkedEntry`.
   */
  financialPayment: {
    create(args: Prisma.FinancialPaymentCreateArgs): Promise<{ id: string }>;
  };
};

export function isSerializableConflict(error: unknown): boolean {
  const candidate = error as {
    code?: string;
    cause?: { originalCode?: string; kind?: string };
    meta?: { driverAdapterError?: { cause?: { originalCode?: string; kind?: string } } };
  };
  // Em SQL cru (`$executeRaw`) o conflito não vira P2034: chega como P2010, com a causa dentro de `meta`.
  const cause = candidate.cause ?? candidate.meta?.driverAdapterError?.cause;
  return (
    candidate.code === "P2034" ||
    cause?.originalCode === "40001" ||
    cause?.kind === "TransactionWriteConflict"
  );
}

export async function runSerializableTenantTransaction<T>(
  db: TenantPrismaClient,
  operation: (tx: TenantTransactionClient) => Promise<T>,
  maxAttempts = 8,
  opcoes: { timeout?: number } = {},
): Promise<T> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await db.$transaction(
        async (tx) => operation(tx as TenantTransactionClient),
        { isolationLevel: "Serializable", ...(opcoes.timeout ? { timeout: opcoes.timeout } : {}) },
      );
    } catch (error) {
      const retryable = isSerializableConflict(error);
      if (!retryable || attempt === maxAttempts) throw error;
      // Espera sorteada: quem repete na hora volta a colidir com os mesmos (Q565).
      await new Promise((resolve) => setTimeout(resolve, Math.random() * Math.min(50 * 2 ** (attempt - 1), 800)));
    }
  }
  throw new Error("Transação serializável excedeu o limite de tentativas");
}

/**
 * Cria um FinancialEntry vinculado a um evento de negócio (venda/compra de animal,
 * custo de vacina, insumo de lavoura, ordem de serviço faturada...).
 *
 * Default: `paid` (o evento já ocorreu: venda/compra/insumo), com paid_at/due_date
 * na data do evento. Para recebíveis (ex: ordem faturada), passe `status: "pending"`
 * e opcionalmente `due_date`; nesse caso paid_at fica null.
 */
export async function createLinkedEntry(
  db: FinancialEntryCreateClient,
  params: {
    entry_type: EntryType;
    category: string;
    amount: number;
    related_module: RelatedModule;
    related_id: string;
    occurred_at: Date;
    status?: EntryStatus;
    due_date?: Date | null;
    /**
     * Módulo 31: amarra o lançamento ao envelope da negociação, e diz se ele é
     * o valor combinado (`principal`) ou um custo adicional do §15
     * (`custo_adicional`). Sem estes dois campos aqui, o módulo de Negociações
     * teria que criar `FinancialEntry` por fora deste helper, que é justamente
     * o que o CLAUDE.md proíbe.
     */
    negotiation_id?: string | null;
    negotiation_role?: NegotiationEntryRole | null;
    /**
     * Módulo 33: que tipo de pagamento de mão de obra é este (§9, §10, §11).
     * Entra aqui pela mesma razão de `negotiation_role`: sem o campo no helper,
     * a Mão de Obra teria que criar `FinancialEntry` por fora dele, que é o que
     * o CLAUDE.md proíbe.
     */
    worker_entry_kind?: WorkerEntryKind | null;
    /**
     * Módulo 35, fase 1: de qual fazenda é este dinheiro (§32) e com quem foi
     * o negócio (§9, §10). Os dois OPCIONAIS: quem sabe, passa; quem não sabe,
     * deixa nulo, e o lançamento aparece em "todas as fazendas".
     *
     * Não existe query nova em lugar nenhum por causa destes dois campos. Treze
     * das quinze origens já tinham o `property_id` em mãos quando chamam este
     * helper, e seis já tinham o contato.
     */
    property_id?: string | null;
    contact_id?: string | null;
    /**
     * Frente 1 do Empório: o cliente (fiado, cheque, devolução) e o fornecedor
     * (conta a pagar da compra) do Empório. Lançamento do Empório nunca preenche
     * `contact_id`, que fica só para a fazenda.
     */
    emporio_customer_id?: string | null;
    emporio_supplier_id?: string | null;
    emporio_manual?: boolean;
    emporio_manual_description?: string | null;
    emporio_other_name?: string | null;
    /** Módulo 39 (Q28): a loja do Empório dona do dinheiro; nulo na fazenda. */
    establishment_id?: string | null;
    /** Documento Mestre do Empório, Entrega 1: o subcentro (folha) do lançamento; nulo na fazenda. */
    emporio_cost_center_id?: string | null;
    /** Documento Mestre, 2b-2: a conta a receber manual em parcelas (grupo, número da parcela, documento, emissão) e o lançamento direto. */
    emporio_title_group_id?: string | null;
    emporio_installment_no?: number | null;
    emporio_document?: string | null;
    emporio_issued_on?: Date | null;
    emporio_direct?: boolean;
    /**
     * §13 de Negociações: a forma combinada. Vai para o lançamento e, quando
     * ele nasce pago, também para o pagamento que nasce junto, porque é a
     * forma em que aquele dinheiro saiu de fato.
     */
    payment_method?: PaymentMethod | null;
    /** Acordo de fiado do Empório (entrega 3): a parcela e a origem absorvida apontam para o acordo. */
    agreement_id?: string | null;
    /** Texto do lançamento (a parcela do acordo diz "Acordo de fiado, parcela 1/3"). */
    notes?: string | null;
    /** Entre empresas (4c-1): a empresa do título, a outra empresa e a transferência que criou a obrigação. */
    emporio_company_id?: string | null;
    emporio_counterparty_company_id?: string | null;
    emporio_cash_transfer_id?: string | null;
    /** Q610: quem lançou; nulo = sem autor. */
    created_by_user_id?: string | null;
  },
) {
  const status = params.status ?? "paid";
  const entry = await db.financialEntry.create({
    data: scoped({
      entry_type: params.entry_type,
      category: params.category,
      amount: params.amount,
      related_module: params.related_module,
      related_id: params.related_id,
      due_date: params.due_date ?? params.occurred_at,
      paid_at: status === "paid" ? params.occurred_at : null,
      status,
      negotiation_id: params.negotiation_id ?? null,
      negotiation_role: params.negotiation_role ?? null,
      worker_entry_kind: params.worker_entry_kind ?? null,
      property_id: params.property_id ?? null,
      contact_id: params.contact_id ?? null,
      emporio_customer_id: params.emporio_customer_id ?? null,
      emporio_supplier_id: params.emporio_supplier_id ?? null,
      emporio_manual: params.emporio_manual ?? false,
      emporio_manual_description: params.emporio_manual_description ?? null,
      emporio_other_name: params.emporio_other_name ?? null,
      establishment_id: params.establishment_id ?? null,
      emporio_cost_center_id: params.emporio_cost_center_id ?? null,
      emporio_title_group_id: params.emporio_title_group_id ?? null,
      emporio_installment_no: params.emporio_installment_no ?? null,
      emporio_document: params.emporio_document ?? null,
      emporio_issued_on: params.emporio_issued_on ?? null,
      emporio_direct: params.emporio_direct ?? false,
      payment_method: params.payment_method ?? null,
      agreement_id: params.agreement_id ?? null,
      notes: params.notes ?? null,
      emporio_company_id: params.emporio_company_id ?? null,
      emporio_counterparty_company_id: params.emporio_counterparty_company_id ?? null,
      emporio_cash_transfer_id: params.emporio_cash_transfer_id ?? null,
      created_by_user_id: params.created_by_user_id ?? null,
    }),
  });

  /**
   * ⚠️ Lançamento que nasce PAGO precisa nascer com o pagamento junto.
   *
   * Desde a fase 35.1 o valor pago é a soma dos `FinancialPayment`. Sem esta
   * linha, toda venda, compra, insumo e diária que nasce quitada teria
   * `status: paid` e pago ZERO, e a tela mostraria "falta pagar tudo" numa
   * conta que já foi paga. O backfill do T02 arrumou o passado; isto é o que
   * impede o problema de voltar a cada lançamento novo.
   *
   * O valor é o total, porque `createLinkedEntry` só cria conta quitada de uma
   * vez: pagamento parcial nasce pela action, nunca por aqui.
   */
  if (status === "paid") {
    await db.financialPayment.create({
      data: scoped({
        entry_id: entry.id,
        amount: params.amount,
        paid_at: params.occurred_at,
        method: params.payment_method ?? null,
      }),
    });
  }

  return entry;
}
