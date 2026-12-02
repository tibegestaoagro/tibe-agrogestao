import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerResumoHojeAction } from "@/lib/actions/emporio-financeiro";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/today  ?establishment_id= &company_id=  a posição de caixa e o que vence hoje: só o Financeiro, o Gerente geral e o Dono.
 * `company_id` (C29) recorta todo número às lojas e contas da empresa; empresa que não existe: 404.
 */

const schema = z.object({
  establishment_id: z.string().min(1, "Escolha a loja.").optional(),
  company_id: z.string().min(1, "Escolha a empresa.").optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({
    establishment_id: sp.get("establishment_id") || undefined,
    company_id: sp.get("company_id") || undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerResumoHojeAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
