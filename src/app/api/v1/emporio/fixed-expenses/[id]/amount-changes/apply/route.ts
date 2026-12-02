import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { aplicarValorVigenteAction } from "@/lib/actions/emporio-despesas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/fixed-expenses/:id/amount-changes/apply  { occurrence_id } ou { financial_entry_id }:
 * aplica o valor vigente a UMA conta aberta. Conta com baixa: 409 OCCURRENCE_HAS_PAYMENT. Repetir é idempotente.
 */

const schema = z.object({
  occurrence_id: z.string().nullish(),
  financial_entry_id: z.string().nullish(),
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

  return respostaDaAction(await aplicarValorVigenteAction(g.db, g.user, id, parsed.data));
}

export const POST = withApi(POSTHandler);
