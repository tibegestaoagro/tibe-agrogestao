import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { registrarUsoAction } from "@/lib/actions/emporio-estoque";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** POST /api/v1/emporio/stock/usage: uso do material de uso e consumo (Q717). */

const schema = z.object({
  establishment_id: z.string({ error: "Escolha a loja." }).min(1, "Escolha a loja."),
  emporio_product_id: z.string({ error: "Escolha o produto." }).min(1, "Escolha o produto."),
  quantity: z.number({ error: "Informe a quantidade." }),
  notes: z.string().trim().max(200, "A observação pode ter até 200 caracteres.").nullish(),
  base_unit: z.string().optional(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await registrarUsoAction(g.db, g.user, parsed.data), 201);
}

export const POST = withApi(POSTHandler);
