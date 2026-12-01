import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarEmpresaAction, listarEmpresasAction } from "@/lib/actions/emporio-empresas";
import { guardEmporio, incluirArquivados, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/companies  ?incluir_arquivados=1  Dono, Gerente geral e Financeiro
 * POST /api/v1/emporio/companies  cria a empresa: só Dono e Gerente geral. Wrapper fino.
 */

const schema = z.object({
  name: z.string({ error: "Dê um nome à empresa." }).trim().min(1, "Dê um nome à empresa."),
  document: z.string().nullish(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarEmpresasAction(g.db, g.user, { incluir_arquivadas: incluirArquivados(request) }));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarEmpresaAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
