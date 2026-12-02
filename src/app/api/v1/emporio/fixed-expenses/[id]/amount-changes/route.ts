import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { listarMudancasDeValorAction, mudarValorDaDespesaFixaAction } from "@/lib/actions/emporio-despesas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/fixed-expenses/:id/amount-changes  as mudanças de valor, cada uma com as ocorrências que alcança.
 * POST /api/v1/emporio/fixed-expenses/:id/amount-changes  { amount, effective_from: "AAAA-MM" ou AAAA-MM-01, reason }:
 *      registra a mudança e devolve as ocorrências afetadas (nada é alterado; cada conta se confirma em `apply`).
 */

const schema = z.object({
  amount: z.number({ error: "Informe o valor novo." }),
  effective_from: z.string({ error: "Informe o mês em que o valor novo começa (AAAA-MM)." }),
  reason: z.string({ error: "Diga o motivo da mudança de valor." }),
});

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarMudancasDeValorAction(g.db, g.user, id));
}

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await mudarValorDaDespesaFixaAction(g.db, g.user, id, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
