import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarFormaAction } from "@/lib/actions/emporio-formas-pagamento";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { formaSchema, paraEntrada } from "../_schema";

/** PATCH /api/v1/emporio/payment-methods/:id  o corpo inteiro da forma (as taxas trocam todas de uma vez). */

type Props = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = formaSchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await editarFormaAction(g.db, g.user, id, paraEntrada(parsed.data)));
}

export const PATCH = withApi(PATCHHandler);
