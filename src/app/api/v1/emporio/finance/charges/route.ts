import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerPreviaDeEncargosAction } from "@/lib/actions/emporio-encargos";
import { diaEmTexto, guardEmporio, queryComoObjeto, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/finance/charges  ?entry_ids=a,b,c (até 100)  &date=AAAA-MM-DD
 * A prévia dos juros e da multa de cada título na data pedida: a regra que vale, os dias de atraso e o encargo sobre o
 * aberto. Quem lê é quem pode dar baixa no título. A regra mora na action.
 */

const schema = z.object({
  entry_ids: z
    .string({ error: "Informe os títulos." })
    .min(1, "Informe os títulos.")
    .transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)),
  date: diaEmTexto,
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = schema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerPreviaDeEncargosAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
