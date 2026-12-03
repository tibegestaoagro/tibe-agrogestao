import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { listarRegimesAction, salvarRegimeAction } from "@/lib/actions/emporio-configuracoes-resultado";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/settings/tax-regimes  ?company_id=  as vigências do regime de impostos e da dedução (A16, A17).
 * PUT /api/v1/emporio/settings/tax-regimes  { company_id, valid_from, regime, sales_deduction_pct? }  cria a vigência da empresa na data (ou corrige a que já está nela). Só Dono e Financeiro.
 */

const querySchema = z.object({ company_id: z.string().min(1, "Escolha a empresa.").optional() });

const bodySchema = z.object({
  company_id: z.string({ error: "Escolha a empresa." }),
  valid_from: z.string({ error: "Informe a data de início no formato AAAA-MM-DD." }),
  regime: z.string({ error: "Escolha o regime de impostos." }),
  sales_deduction_pct: z.number({ error: "A dedução deve ser um número." }).nullish(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({ company_id: sp.get("company_id") || undefined });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await listarRegimesAction(g.db, g.user, parsed.data));
}

async function PUTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = bodySchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await salvarRegimeAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
export const PUT = withApi(PUTHandler);
