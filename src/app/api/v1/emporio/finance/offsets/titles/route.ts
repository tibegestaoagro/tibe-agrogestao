import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerTitulosParaEncontroAction } from "@/lib/actions/emporio-encontro";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/offsets/titles  ?company_id= &customer_id= &supplier_id=
 * Os títulos de cada lado do encontro de contas: a receber do cliente e a pagar do fornecedor, nas lojas da empresa.
 * Documentos diferentes recusam. Só Dono e Financeiro.
 */

const schema = z.object({
  company_id: z.string({ error: "Escolha a empresa." }).min(1, "Escolha a empresa."),
  customer_id: z.string({ error: "Escolha o cliente." }).min(1, "Escolha o cliente."),
  supplier_id: z.string({ error: "Escolha o fornecedor." }).min(1, "Escolha o fornecedor."),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({
    company_id: sp.get("company_id") || undefined,
    customer_id: sp.get("customer_id") || undefined,
    supplier_id: sp.get("supplier_id") || undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerTitulosParaEncontroAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
