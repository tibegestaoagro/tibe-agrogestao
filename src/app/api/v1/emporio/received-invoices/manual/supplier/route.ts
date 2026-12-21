import { withApi } from "@/lib/route";
import { buscarFornecedorPorDocumentoAction } from "@/lib/actions/emporio-notas-digitada";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/received-invoices/manual/supplier?document=  o fornecedor da conta com esse CNPJ ou CPF
 * (`{ id, name }`), ou `null` quando ainda não existe: a tela da nota digitada só pede o nome nesse caso.
 * Quem pode: Dono, Gerente geral e Financeiro (a permissão das notas).
 */

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const documento = new URL(request.url).searchParams.get("document");
  return respostaDaAction(await buscarFornecedorPorDocumentoAction(g.db, g.user, documento));
}

export const GET = withApi(GETHandler);
