import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarContaAction, listarContasAction, listarContasDaLojaAction } from "@/lib/actions/emporio-caixa";
import { guardEmporio, incluirArquivados, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/bank-accounts  ?incluir_arquivados=1  só OWNER e ADMIN
 *      ?establishment_id=<loja>  as contas ativas da empresa da loja, só id, name e bank (seletor de quem recebe)
 * POST /api/v1/emporio/bank-accounts  cadastra a conta: wrapper fino.
 */

const schema = z.object({
  name: z.string({ error: "Dê um nome à conta." }).trim().min(1, "Dê um nome à conta."),
  bank: z.string().nullish(),
  document: z.string().nullish(),
  beneficiary: z.string().nullish(),
  receives_pix: z.boolean().optional(),
  pix_all_establishments: z.boolean().optional(),
  establishment_ids: z.array(z.string()).optional(),
  company_id: z.string().nullish(),
  /** Q698: ausente não mexe; nulo = todas as lojas. */
  store_ids: z.array(z.string()).nullish(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const lojaId = new URL(request.url).searchParams.get("establishment_id")?.trim();
  if (lojaId) return respostaDaAction(await listarContasDaLojaAction(g.db, g.user, lojaId));
  return respostaDaAction(await listarContasAction(g.db, g.user, { incluir_arquivadas: incluirArquivados(request) }));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await criarContaAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field);
  return apiOk(res.data, {}, { status: 201 });
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
