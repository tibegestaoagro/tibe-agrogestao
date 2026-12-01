import type { TenantPrismaClient } from "@/lib/prisma";
import { fail, type ActionResult } from "@/lib/actions/types";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { receberPorLinhas, type LinhaDeRecebimento, type RecebimentoView } from "@/lib/actions/emporio-caixa";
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

export async function liquidarEmLoteAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: LiquidarEmLoteInput,
): Promise<ActionResult<LiquidacaoEmLoteView>> {
  if (input?.kind === "receber") {
    const r = await receberPorLinhas(db, ator, input);
    return r.ok ? { ok: true, data: { kind: "receber", result: r.data } } : r;
  }
  if (input?.kind === "pagar") {
    const { kind: _kind, ...resto } = input;
    void _kind;
    const r = await pagarDespesasAction(db, ator, resto);
    return r.ok ? { ok: true, data: { kind: "pagar", result: r.data } } : r;
  }
  return fail("VALIDATION_ERROR", "Diga se a liquidação é de receber ou de pagar.", 422, "kind");
}
