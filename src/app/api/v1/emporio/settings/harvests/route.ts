import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarSafraAction, listarSafrasAction } from "@/lib/actions/emporio-configuracoes-resultado";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/settings/harvests  as safras (A20), da mais recente para a mais antiga.
 * POST /api/v1/emporio/settings/harvests  { name, starts_on, ends_on }  a safra pode cruzar o ano; fim antes do início: 422 em `ends_on`. Só Dono e Financeiro.
 */

const bodySchema = z.object({
  name: z.string({ error: "Informe o nome da safra." }),
  starts_on: z.string({ error: "Informe o início no formato AAAA-MM-DD." }),
  ends_on: z.string({ error: "Informe o fim no formato AAAA-MM-DD." }),
});

async function GETHandler() {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarSafrasAction(g.db, g.user));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = bodySchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await criarSafraAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
