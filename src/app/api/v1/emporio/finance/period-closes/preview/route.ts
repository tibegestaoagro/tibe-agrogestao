import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerPreviaDoFechamentoAction } from "@/lib/actions/emporio-fechamentos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/period-closes/preview  ?company_id= &month=AAAA-MM
 * O retrato do mês (resumo por conta e gaveta, e as pendências), calculado agora e sem gravar. Só Dono e Financeiro.
 */

const schema = z.object({
  company_id: z.string({ error: "Escolha a empresa." }).min(1, "Escolha a empresa."),
  month: z.string({ error: "Informe o mês no formato AAAA-MM." }),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({ company_id: sp.get("company_id") ?? undefined, month: sp.get("month") ?? undefined });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerPreviaDoFechamentoAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
