import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { importarOfxAction, listarImportacoesAction } from "@/lib/actions/emporio-conciliacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/bank-accounts/:id/statement-imports  as importações de extrato da conta (a mais recente primeiro).
 * POST /api/v1/emporio/bank-accounts/:id/statement-imports  { file_name, content }  importa um extrato OFX (texto no corpo).
 * Quem pode: Dono, Gerente geral e Financeiro (a permissão de conferir o extrato).
 */

const schema = z.object({
  file_name: z.string({ error: "Informe o nome do arquivo." }),
  content: z.string({ error: "Envie o conteúdo do arquivo OFX." }),
});

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarImportacoesAction(g.db, g.user, id));
}

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await importarOfxAction(g.db, g.user, id, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
