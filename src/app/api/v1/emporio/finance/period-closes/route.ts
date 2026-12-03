import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { fecharMesEconomicoAction, fecharMesFinanceiroAction, listarFechamentosAction } from "@/lib/actions/emporio-fechamentos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * GET  /api/v1/emporio/finance/period-closes  ?company_id= &year=  os fechamentos do mês (vigentes e reabertos), com o retrato. Só Dono e Financeiro.
 * POST /api/v1/emporio/finance/period-closes  { company_id, month, kind?, operation_key? }  fecha o financeiro (padrão) ou o resultado (`kind: "economico"`) de um mês que já terminou.
 * Chave repetida devolve o mesmo fechamento, 200.
 */

const querySchema = z.object({
  company_id: z.string().min(1, "Escolha a empresa.").optional(),
  year: z.coerce.number({ error: "O ano deve ser um número." }).int({ error: "O ano deve ser um número inteiro." }).optional(),
});

const bodySchema = z.object({
  company_id: z.string({ error: "Escolha a empresa." }),
  month: z.string({ error: "Informe o mês no formato AAAA-MM." }),
  kind: z.enum(["financeiro", "economico"], { error: "Escolha o que fechar: financeiro ou economico." }).optional(),
  operation_key: chaveDeOperacao.optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({ company_id: sp.get("company_id") || undefined, year: sp.get("year") || undefined });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await listarFechamentosAction(g.db, g.user, parsed.data));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = bodySchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const fecharMes = parsed.data.kind === "economico" ? fecharMesEconomicoAction : fecharMesFinanceiroAction;
  const res = await fecharMes(g.db, g.user, {
    company_id: parsed.data.company_id,
    month: parsed.data.month,
    operation_key: parsed.data.operation_key,
  });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...fechamento } = res.data;
  return apiOk(fechamento, {}, replayed ? undefined : { status: 201 });
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
