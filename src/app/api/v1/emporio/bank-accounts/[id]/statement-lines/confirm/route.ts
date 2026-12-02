import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { confirmarParesAction } from "@/lib/actions/emporio-conciliacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/bank-accounts/:id/statement-lines/confirm
 * { pairs: [{ line_id, cash_movement_id | card_receivable_id }] }  ou  { fortes: true }
 * Casa linhas do extrato com movimentos ou parcelas de cartão. Nunca cria lançamento. Quem pode: Dono, Gerente geral e Financeiro.
 */

const schema = z.object({
  pairs: z
    .array(
      z.object({
        line_id: z.string({ error: "Escolha a linha do extrato." }),
        cash_movement_id: z.string({ error: "Movimento inválido." }).optional(),
        card_receivable_id: z.string({ error: "Parcela inválida." }).optional(),
      }),
      { error: "Envie a lista de pares." },
    )
    .optional(),
  fortes: z.boolean({ error: "O campo fortes deve ser verdadeiro ou falso." }).optional(),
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
  return respostaDaAction(await confirmarParesAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
