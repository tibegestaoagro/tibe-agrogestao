import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { cadastrarVendedorAction, listarVendedoresAction } from "@/lib/actions/emporio-vendedores";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/sellers?q=&include_archived=1: os vendedores da conta, com o saldo de comissão.
 * POST /api/v1/emporio/sellers: cadastro (só o nome é obrigatório). A regra vive na action.
 */

const schema = z.object({
  name: z.string({ error: "Informe o nome do vendedor." }).trim().min(1, "Informe o nome do vendedor.").max(200),
  phone: z.string().trim().max(40).nullish(),
  document: z.string().trim().max(40).nullish(),
  notes: z.string().trim().max(1000).nullish(),
  commission_pct: z.number({ error: "Informe a comissão como número." }).nullish(),
  user_id: z.string().trim().max(100).nullish(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const p = new URL(request.url).searchParams;
  const arquivados = p.get("include_archived") === "1" || p.get("include_archived") === "true";
  return respostaDaAction(await listarVendedoresAction(g.db, g.user, { q: p.get("q") ?? undefined, arquivados }));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await cadastrarVendedorAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
