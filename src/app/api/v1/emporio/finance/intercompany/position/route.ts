import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { respostaCsv } from "@/lib/csv";
import { csvDaPosicaoEntreEmpresas } from "@/lib/emporio/csv-financeiro";
import { lerPosicaoEntreEmpresasAction } from "@/lib/actions/emporio-entre-empresas";
import { diaEmTexto, guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/intercompany/position  ?company_id= &ate= &format=csv
 * A posição entre empresas (C59): por par (empresa, contraparte), o que tem a receber e a pagar entre elas, com
 * original, liquidado, aberto e vencido, sem compensar. A regra mora em `lerPosicaoEntreEmpresasAction`.
 */

const schema = z.object({
  company_id: z.string().min(1, "Escolha a empresa.").optional(),
  ate: diaEmTexto.optional(),
  format: z.enum(["json", "csv"], { error: "Escolha json ou csv." }).optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({
    company_id: sp.get("company_id") || undefined,
    ate: sp.get("ate") || undefined,
    format: sp.get("format") ?? undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  const res = await lerPosicaoEntreEmpresasAction(g.db, g.user, { company_id: parsed.data.company_id, ate: parsed.data.ate });
  if (parsed.data.format === "csv" && res.ok) return respostaCsv(csvDaPosicaoEntreEmpresas(res.data), "posicao-entre-empresas", new Date());
  return respostaDaAction(res);
}

export const GET = withApi(GETHandler);
