import type { TenantPrismaClient } from "@/lib/prisma";
import { fail, type ActionResult } from "@/lib/actions/types";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { receberPorLinhas, type LinhaDeRecebimento, type RecebimentoView } from "@/lib/actions/emporio-caixa";
import { dinheiro, registrarNoHistorico, type EntradaDoHistorico } from "@/lib/emporio/historico";
import { pagarDespesasAction, type PagarDespesasInput, type PagamentoDeContasView } from "@/lib/actions/emporio-despesas";

/**
 * Meu Empório, Entrega 2b (RF-FIN-009, C14): a liquidação em lote. Receber de vários clientes, ou pagar a vários
 * fornecedores, é UMA liquidação (um `settlement_id`), numa transação só: uma linha que falha não grava nada, e
 * estornar a liquidação (`estornarLiquidacaoAction`) desfaz todas.
 *
 * A regra vive nas duas actions que já existiam; esta só escolhe o caminho pelo `kind`. Receber leva `linhas`
 * (cada uma com cliente, meio e conta); pagar leva `entry_ids` (de fornecedores diferentes) e, se quiser, `origens`.
 */
export type LiquidarEmLoteInput =
  | {
      kind: "receber";
      operation_key: string;
      establishment_id: string;
      linhas: LinhaDeRecebimento[];
      total?: number | null;
      cash_register_id?: string | null;
      received_on?: string | Date | null;
    }
  | ({ kind: "pagar" } & PagarDespesasInput);

export type LiquidacaoEmLoteView =
  | { kind: "receber"; result: RecebimentoView }
  | { kind: "pagar"; result: PagamentoDeContasView };

/**
 * A linha-resumo fica FORA da transação das escritas (as actions delegadas abrem a própria), então quando ela falha
 * a liquidação já está gravada: devolver erro faria o cliente repetir a chave, receber `replayed` e nunca mais
 * escrever o resumo. Por isso a falha só é registrada no log (sem valores nem nomes) e a operação segue como sucesso.
 */
async function resumirLote(db: TenantPrismaClient, ator: Ator, entrada: EntradaDoHistorico): Promise<void> {
  try {
    await registrarNoHistorico(db, ator, entrada);
  } catch (e) {
    console.error("liquidacao.lote: o resumo do Histórico não foi gravado", e instanceof Error ? e.name : "erro");
  }
}

/** O total recebido inclui o cheque (que não é dinheiro na gaveta): o valor dele entra à parte no resumo. */
function resumoDoCheque(partes: RecebimentoView["parts"]): string {
  const cent = partes.filter((p) => p.method === "cheque").reduce((s, p) => s + Math.round(p.cash_amount * 100), 0);
  return cent > 0 ? `, sendo ${dinheiro(cent / 100)} em cheque` : "";
}

export async function liquidarEmLoteAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: LiquidarEmLoteInput,
): Promise<ActionResult<LiquidacaoEmLoteView>> {
  // Cada baixa já entra no Histórico dentro da transação das duas actions (`fiado.receber`, `despesa.pagar`); aqui
  // fica só UMA linha-resumo do lote, sem repetir as linhas por título. Chave repetida não regrava.
  if (input?.kind === "receber") {
    const r = await receberPorLinhas(db, ator, input);
    if (!r.ok) return r;
    if (!r.data.replayed) {
      await resumirLote(db, ator, {
        action: "liquidacao.lote",
        establishment_id: r.data.establishment_id || null,
        target_type: "liquidacao",
        target_id: r.data.settlement_id,
        summary: `Liquidou em lote um recebimento de ${r.data.parts.length} ${r.data.parts.length === 1 ? "baixa" : "baixas"}: ${dinheiro(r.data.cash_amount)} recebido${resumoDoCheque(r.data.parts)}`,
      });
    }
    return { ok: true, data: { kind: "receber", result: r.data } };
  }
  if (input?.kind === "pagar") {
    const { kind: _kind, ...resto } = input;
    void _kind;
    const r = await pagarDespesasAction(db, ator, resto);
    if (!r.ok) return r;
    if (!r.data.waiting_approval && !r.data.replayed) {
      await resumirLote(db, ator, {
        action: "liquidacao.lote",
        establishment_id: r.data.from.establishment_id,
        target_type: "liquidacao",
        target_id: r.data.settlement_id,
        summary: `Liquidou em lote um pagamento de ${r.data.payments.length} ${r.data.payments.length === 1 ? "conta" : "contas"}: ${dinheiro(r.data.total)} em dinheiro`,
      });
    }
    return { ok: true, data: { kind: "pagar", result: r.data } };
  }
  return fail("VALIDATION_ERROR", "Diga se a liquidação é de receber ou de pagar.", 422, "kind");
}
