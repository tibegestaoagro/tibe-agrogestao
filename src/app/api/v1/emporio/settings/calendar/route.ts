import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { lerCalendarioAction, salvarCalendarioAction } from "@/lib/actions/emporio-configuracoes-resultado";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/settings/calendar  os dias comerciais (0 = domingo) e os limites da curva ABC (A18, A21).
 * PUT /api/v1/emporio/settings/calendar  { commercial_weekdays?, abc_limit_a?, abc_limit_b? }  só Dono e Financeiro.
 */

const bodySchema = z.object({
  commercial_weekdays: z.array(z.number({ error: "Os dias devem ser números de 0 a 6." }), { error: "Os dias comerciais devem ser uma lista." }).optional(),
  abc_limit_a: z.number({ error: "O limite da classe A deve ser um número." }).optional(),
  abc_limit_b: z.number({ error: "O limite da classe B deve ser um número." }).optional(),
});

async function GETHandler() {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerCalendarioAction(g.db, g.user));
}

async function PUTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = bodySchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await salvarCalendarioAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
export const PUT = withApi(PUTHandler);
