import { z } from "zod";
import { apiError, apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { importarNotaAction, listarNotasAction } from "@/lib/actions/emporio-notas";
import { importarCteAction } from "@/lib/actions/emporio-notas-cte";
import { importarNfseAction } from "@/lib/actions/emporio-notas-nfse";
import { pareceCte } from "@/lib/emporio/nfe/ler-cte";
import { pareceNfse } from "@/lib/emporio/nfe/ler-nfse";
import { guardEmporio, paginaDaQuery, respostaDaAction, respostaPaginada } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/received-invoices  ?status=pendente|lancada|descartada &company_id= &supplier_id= &issued_from= &issued_to= (AAAA-MM-DD) &page= &per_page= &order=
 * POST /api/v1/emporio/received-invoices  { file_name, content, aceitar_assinatura_nao_oficial?, aceitar_sem_assinatura? }  importa o XML de uma NF-e, de um CT-e ou de uma NFS-e recebida (texto no corpo).
 * A raiz do XML decide o leitor (Q549, Q580). No CT-e e na NFS-e o `aceitar_sem_assinatura` não vale.
 * Quem pode: Dono, Gerente geral e Financeiro (a permissão das notas).
 */

/** O XML de uma nota tem bem menos de 1 MB; acima de 2 MB nem se lê o corpo. */
const LIMITE_DO_CORPO = 2_000_000;

const schema = z.object({
  file_name: z.string({ error: "Informe o nome do arquivo." }),
  content: z.string({ error: "Envie o conteúdo do arquivo XML." }),
  aceitar_assinatura_nao_oficial: z.boolean({ error: "Use verdadeiro ou falso." }).optional(),
  aceitar_sem_assinatura: z.boolean({ error: "Use verdadeiro ou falso." }).optional(),
});

/** O corpo como texto, ou null se passar do teto (a leitura para na hora). */
async function lerCorpoComTeto(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const leitor = request.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > LIMITE_DO_CORPO) {
      await leitor.cancel();
      return null;
    }
    pedacos.push(value);
  }
  return Buffer.concat(pedacos).toString("utf8");
}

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

  const grande = () => apiError("FILE_TOO_LARGE", "O arquivo passa de 1 MB. Uma nota tem bem menos que isso.", 422, "file");
  const tamanho = Number(request.headers.get("content-length"));
  if (Number.isFinite(tamanho) && tamanho > LIMITE_DO_CORPO) return grande();

  // O cabeçalho pode faltar ou mentir: os bytes são contados enquanto o corpo é lido.
  const lido = await lerCorpoComTeto(request);
  if (lido === null) return grande();
  let json: unknown;
  try {
    json = JSON.parse(lido);
  } catch {
    return apiError("INVALID_JSON", "Corpo da requisição inválido", 400);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const { content } = parsed.data;
  const importar = pareceNfse(content) ? importarNfseAction : pareceCte(content) ? importarCteAction : importarNotaAction;
  const res = await importar(g.db, g.user, parsed.data);
  // Q688: trocar a cópia pelo XML original não cria nota, então é 200.
  const trocou = res.ok && "replaced_original" in res.data && res.data.replaced_original === true;
  return respostaDaAction(res, trocou ? 200 : 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
