import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { cancelarContaAReceberAction } from "@/lib/actions/emporio-receber";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/receivables/:id/cancel  { reason, whole_group? }  cancela a conta a receber manual sem recebimento. */

const schema = z.object({
  reason: z.string({ error: "Diga o motivo do cancelamento." }).trim().min(1, "Diga o motivo do cancelamento."),
  whole_group: z.boolean({ error: "Informe true ou false." }).optional(),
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

  return respostaDaAction(await cancelarContaAReceberAction(g.db, g.user, { entry_id: id, ...parsed.data }));
}

export const POST = withApi(POSTHandler);
