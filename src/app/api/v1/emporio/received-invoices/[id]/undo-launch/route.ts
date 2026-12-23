import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { desfazerLancamentoDaNotaAction } from "@/lib/actions/emporio-notas-desfazer";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/received-invoices/:id/undo-launch  { reason, refund_total? }  desfaz o que o lançamento gerou (contas,
 * compra e estoque) e devolve a nota para pendente.
 * Quem pode: Dono e Gerente geral; o Financeiro só quando não há compra a cancelar.
 */

const schema = z.object({
  reason: z.string({ error: "Diga o motivo da correção." }).trim().min(1, "Diga o motivo da correção."),
  /** O total que a tela mostrou (Q557). */
  refund_total: z.number({ error: "O total que volta deve ser um número." }).min(0, "O total que volta não pode ser negativo.").optional(),
});

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await desfazerLancamentoDaNotaAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
