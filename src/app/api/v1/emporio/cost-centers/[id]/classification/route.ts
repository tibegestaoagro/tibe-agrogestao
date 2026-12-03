import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { classificarCentroAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PUT /api/v1/emporio/cost-centers/:id/classification  { valid_from, behavior?, nature?, recurring?, cash? }: só folha de despesa. */

const schema = z.object({
  valid_from: z.string({ error: "Informe a data de início (AAAA-MM-DD)." }),
  behavior: z.enum(["fixo", "variavel"], { error: "Escolha fixo ou variável." }).nullish(),
  nature: z.enum(["operacional", "financeira", "tributaria_resultado"], { error: "Escolha operacional, financeira ou tributária sobre resultado." }).nullish(),
  recurring: z.boolean({ error: "Informe sim ou não." }).nullish(),
  cash: z.boolean({ error: "Informe sim ou não." }).nullish(),
});

type Props = { params: Promise<{ id: string }> };

async function PUTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await classificarCentroAction(g.db, g.user, id, parsed.data));
}

export const PUT = withApi(PUTHandler);
