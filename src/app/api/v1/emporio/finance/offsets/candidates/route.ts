import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { listarParesParaEncontroAction } from "@/lib/actions/emporio-encontro";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/offsets/candidates  ?company_id=
 * Os pares cliente e fornecedor (mesmo CPF ou CNPJ) com aberto nos dois lados, nas lojas da empresa. Só Dono e
 * Financeiro. A regra mora em `listarParesParaEncontroAction`.
 */

const schema = z.object({ company_id: z.string({ error: "Escolha a empresa." }).min(1, "Escolha a empresa.") });

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({ company_id: sp.get("company_id") || undefined });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await listarParesParaEncontroAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
