import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { respostaCsv } from "@/lib/csv";
import { csvDoFluxoDeCaixa } from "@/lib/emporio/csv-financeiro";
import { lerFluxoDeCaixaAction } from "@/lib/actions/emporio-projecao";
import { AGRUPAMENTOS_DO_FLUXO } from "@/lib/emporio/projecao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/cash-flow  ?de= &ate= &agrupar= &company_id= &format=csv
 * O fluxo de caixa por dia (C37): realizado até ontem, projetado de hoje em diante, em grupos de dia, semana, mês,
 * trimestre, semestre ou ano. O período é livre, de até 400 dias. A regra mora em `lerFluxoDeCaixaAction`.
 */

const schema = z.object({
  de: z.string({ error: "Informe a data inicial (AAAA-MM-DD)." }).min(1, "Informe a data inicial (AAAA-MM-DD)."),
  ate: z.string({ error: "Informe a data final (AAAA-MM-DD)." }).min(1, "Informe a data final (AAAA-MM-DD)."),
  agrupar: z.enum(AGRUPAMENTOS_DO_FLUXO, { error: "Agrupe por dia, semana, mês, trimestre, semestre ou ano." }).optional(),
  company_id: z.string().min(1, "Escolha a empresa.").optional(),
  format: z.enum(["json", "csv"], { error: "Escolha json ou csv." }).optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({
    de: sp.get("de") ?? undefined,
    ate: sp.get("ate") ?? undefined,
    agrupar: sp.get("agrupar") || undefined,
    company_id: sp.get("company_id") || undefined,
    format: sp.get("format") ?? undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  const res = await lerFluxoDeCaixaAction(g.db, g.user, {
    de: parsed.data.de,
    ate: parsed.data.ate,
    agrupar: parsed.data.agrupar,
    company_id: parsed.data.company_id,
  });
  if (parsed.data.format === "csv" && res.ok) return respostaCsv(csvDoFluxoDeCaixa(res.data), "fluxo-de-caixa", new Date());
  return respostaDaAction(res);
}

export const GET = withApi(GETHandler);
