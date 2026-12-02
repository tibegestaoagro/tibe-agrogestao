import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { respostaCsv } from "@/lib/csv";
import { csvDasDisponibilidades } from "@/lib/emporio/csv-financeiro";
import { lerDisponibilidadesAction } from "@/lib/actions/emporio-relatorios-financeiro";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/availability  ?company_id= &format=csv
 * O que cada lugar tem e o que ainda pode usar (saldo, limite vigente, usado, disponível e situação), com os subtotais
 * por empresa e o consolidado. É o retrato de hoje: não tem período.
 */

const schema = z.object({
  company_id: z.string().min(1, "Escolha a empresa.").optional(),
  format: z.enum(["json", "csv"], { error: "Escolha json ou csv." }).optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({
    company_id: sp.get("company_id") || undefined,
    format: sp.get("format") ?? undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  const res = await lerDisponibilidadesAction(g.db, g.user, { company_id: parsed.data.company_id });
  if (parsed.data.format === "csv" && res.ok) return respostaCsv(csvDasDisponibilidades(res.data), "disponibilidades", new Date());
  return respostaDaAction(res);
}

export const GET = withApi(GETHandler);
