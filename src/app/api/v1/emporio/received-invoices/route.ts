import { z } from "zod";
import { apiError, apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { importarNotaAction, listarNotasAction } from "@/lib/actions/emporio-notas";
import { guardEmporio, paginaDaQuery, respostaDaAction, respostaPaginada } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/received-invoices  ?status=pendente|lancada|descartada &company_id= &supplier_id= &issued_from= &issued_to= (AAAA-MM-DD) &page= &per_page= &order=
 * POST /api/v1/emporio/received-invoices  { file_name, content }  importa o XML de uma NF-e recebida (texto no corpo).
 * Quem pode: Dono, Gerente geral e Financeiro (a permissão das notas).
 */

/** O XML de uma NF-e tem bem menos de 1 MB; acima de 2 MB nem se lê o corpo. */
const LIMITE_DO_CORPO = 2_000_000;

const schema = z.object({
  file_name: z.string({ error: "Informe o nome do arquivo." }),
  content: z.string({ error: "Envie o conteúdo do arquivo XML." }),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const pagina = paginaDaQuery(sp, "notas");
  if (!pagina.success) return apiErroDeZod(pagina.error);
  return respostaPaginada(
    await listarNotasAction(g.db, g.user, {
      ...pagina.data,
      status: sp.get("status") || undefined,
      company_id: sp.get("company_id") || undefined,
      supplier_id: sp.get("supplier_id") || undefined,
      issued_from: sp.get("issued_from") || undefined,
      issued_to: sp.get("issued_to") || undefined,
    }),
  );
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const tamanho = Number(request.headers.get("content-length"));
  if (Number.isFinite(tamanho) && tamanho > LIMITE_DO_CORPO) {
    return apiError("FILE_TOO_LARGE", "O arquivo passa de 1 MB. Uma NF-e tem bem menos que isso.", 422, "file");
  }

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await importarNotaAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
