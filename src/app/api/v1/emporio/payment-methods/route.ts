import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarFormaAction, listarFormasAction } from "@/lib/actions/emporio-formas-pagamento";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { formaSchema, paraEntrada } from "./_schema";

/**
 * GET  /api/v1/emporio/payment-methods  as formas de pagamento da conta (as arquivadas no fim)
 * POST /api/v1/emporio/payment-methods  cadastra a forma: wrapper fino. Só Dono, Gerente geral e Financeiro.
 */

async function GETHandler() {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarFormasAction(g.db, g.user));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = formaSchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarFormaAction(g.db, g.user, paraEntrada(parsed.data)), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
