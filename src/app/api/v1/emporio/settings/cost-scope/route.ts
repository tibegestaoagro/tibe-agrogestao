import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { definirEscopoDoCustoAction, lerEscopoDoCustoAction } from "@/lib/actions/emporio-custo-escopo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/settings/cost-scope: a chave do custo médio e a prévia por empresa.
 * PUT: troca a chave (só o Dono).
 */

const schema = z.object({
  cost_scope: z.string({ error: "Escolha o custo por loja ou por empresa." }),
});

async function GETHandler() {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerEscopoDoCustoAction(g.db, g.user));
}

async function PUTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await definirEscopoDoCustoAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
export const PUT = withApi(PUTHandler);
