import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { compensarEntreEmpresasAction } from "@/lib/actions/emporio-encontro";
import { diaEmTexto, guardEmporio } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * POST /api/v1/emporio/finance/intercompany/offsets  compensa, sem dinheiro, os títulos a receber de uma empresa do grupo
 * contra os a pagar dela com outra empresa do grupo. Cada baixa repete no título espelho. Só Dono e Financeiro. A regra
 * mora na action; chave repetida devolve o mesmo encontro com 200. O estorno é o de `finance/offsets/:id/reverse`.
 */

const parte = z.object({
  entry_id: z.string({ error: "Informe o título." }).min(1, "Informe o título."),
  amount: z.number({ error: "Informe o valor da parte." }),
});

const schema = z.object({
  operation_key: chaveDeOperacao,
  company_id: z.string({ error: "Escolha a empresa." }).min(1, "Escolha a empresa."),
  counterparty_company_id: z.string({ error: "Escolha a outra empresa do grupo." }).min(1, "Escolha a outra empresa do grupo."),
  receivables: z.array(parte, { error: "Escolha ao menos um título a receber." }),
  payables: z.array(parte, { error: "Escolha ao menos um título a pagar." }),
  occurred_on: diaEmTexto.optional(),
  notes: z.string({ error: "A observação deve ser um texto." }).nullish(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await compensarEntreEmpresasAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...encontro } = res.data;
  return apiOk(encontro, {}, replayed ? undefined : { status: 201 });
}

export const POST = withApi(POSTHandler);
