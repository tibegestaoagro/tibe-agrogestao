import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarCentroAction, listarArvoreAction } from "@/lib/actions/emporio-centros-de-custo";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/cost-centers  ?incluir_inativos=1  a árvore em lista plana, em ordem de árvore
 * POST /api/v1/emporio/cost-centers  { name, description?, parent_id }  cria o subcentro, no fim dos irmãos.
 * Wrapper fino: a regra está em `emporio-centros-de-custo.ts`.
 */

const schema = z.object({
  name: z.string({ error: "Dê um nome ao centro de custo." }).trim().min(1, "Dê um nome ao centro de custo."),
  description: z.string().nullish(),
  parent_id: z.string({ error: "Escolha onde o centro fica." }).min(1, "Escolha onde o centro fica."),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const v = new URL(request.url).searchParams.get("incluir_inativos");
  return respostaDaAction(await listarArvoreAction(g.db, g.user, { incluir_inativos: v === "1" || v === "true" }));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarCentroAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
