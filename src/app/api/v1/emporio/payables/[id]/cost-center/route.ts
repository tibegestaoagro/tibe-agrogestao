import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { reclassificarLancamentoAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PATCH /api/v1/emporio/payables/:id/cost-center  { cost_center_id }  muda o subcentro de um lançamento do Empório (folha ativa do mesmo tipo): Financeiro, Gerente geral e Dono. */

const schema = z.object({
  cost_center_id: z.string({ error: "Escolha o centro de custo." }),
});

type Props = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await reclassificarLancamentoAction(g.db, g.user, id, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
