import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { preverLiquidacaoAction } from "@/lib/actions/emporio-previsao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { dataIso } from "@/lib/emporio/venda-schema";

/** PUT /api/v1/emporio/entries/:id/expected-on  { expected_on: "AAAA-MM-DD" | null, reason }  prevê (ou limpa) a liquidação de um título aberto. */

const schema = z.object({
  expected_on: dataIso.nullable(),
  reason: z.string({ error: "Diga o motivo da previsão." }),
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

  return respostaDaAction(await preverLiquidacaoAction(g.db, g.user, { entry_id: id, ...parsed.data }));
}

export const PUT = withApi(PUTHandler);
