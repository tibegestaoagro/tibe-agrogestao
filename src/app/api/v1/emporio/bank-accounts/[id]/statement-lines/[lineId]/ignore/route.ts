import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { ignorarLinhaAction } from "@/lib/actions/emporio-conciliacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/bank-accounts/:id/statement-lines/:lineId/ignore  { reason }
 * Marca a linha aberta como ignorada, com o motivo. Volta a aberta com `undo`. Quem pode: Dono, Gerente geral e Financeiro.
 */

const schema = z.object({
  reason: z.string({ error: "Diga o motivo, de 3 a 300 caracteres." }),
});

type Props = { params: Promise<{ id: string; lineId: string }> };

async function POSTHandler(request: Request, props: Props) {
  const { id, lineId } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await ignorarLinhaAction(g.db, g.user, id, lineId, parsed.data));
}

export const POST = withApi(POSTHandler);
