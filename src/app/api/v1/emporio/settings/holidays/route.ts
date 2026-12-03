import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarFeriadoAction, listarFeriadosAction } from "@/lib/actions/emporio-configuracoes-resultado";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/settings/holidays  os feriados do calendário comercial (A19), por data.
 * POST /api/v1/emporio/settings/holidays  { date, name, establishment_id? }  `establishment_id` ausente = todas as lojas. Só Dono e Financeiro. Mesma data e mesma loja: 409 `DUPLICATE_HOLIDAY`.
 */

const bodySchema = z.object({
  date: z.string({ error: "Informe a data no formato AAAA-MM-DD." }),
  name: z.string({ error: "Informe o nome do feriado." }),
  establishment_id: z.string({ error: "Escolha a loja." }).nullish(),
});

async function GETHandler() {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarFeriadosAction(g.db, g.user));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = bodySchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await criarFeriadoAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
