import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerPreviaDoFechamentoAction, lerPreviaDoFechamentoEconomicoAction } from "@/lib/actions/emporio-fechamentos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/period-closes/preview  ?company_id= &month=AAAA-MM &kind=financeiro|economico
 * O retrato do mês, calculado agora e sem gravar. `financeiro` (padrão): resumo por conta e gaveta e as pendências.
 * `economico`: a apuração de cada loja da empresa, o resumo e as pendências. Só Dono e Financeiro.
 */

const schema = z.object({
  company_id: z.string({ error: "Escolha a empresa." }).min(1, "Escolha a empresa."),
  month: z.string({ error: "Informe o mês no formato AAAA-MM." }),
  kind: z.enum(["financeiro", "economico"], { error: "Escolha o que ver: financeiro ou economico." }).optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({
    company_id: sp.get("company_id") ?? undefined,
    month: sp.get("month") ?? undefined,
    kind: sp.get("kind") ?? undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  const { kind, ...entrada } = parsed.data;
  if (kind === "economico") return respostaDaAction(await lerPreviaDoFechamentoEconomicoAction(g.db, g.user, entrada));
  return respostaDaAction(await lerPreviaDoFechamentoAction(g.db, g.user, entrada));
}

export const GET = withApi(GETHandler);
