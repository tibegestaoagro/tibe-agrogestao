import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerDreAction } from "@/lib/actions/emporio-dre";
import { guardEmporio, respostaDaAction, queryComoObjeto } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/result/dre  ?scope=(consolidada|empresa|loja) &id= &from=AAAA-MM &to=AAAA-MM &regime=(competencia|caixa)  a DRE do período (1 a 12 meses). */

const mes = (campo: string) => z.string({ error: `Informe o mês ${campo} no formato AAAA-MM.` }).regex(/^\d{4}-\d{2}$/, `Informe o mês ${campo} no formato AAAA-MM.`);

const querySchema = z.object({
  scope: z.enum(["consolidada", "empresa", "loja"], { error: "Escolha consolidada, empresa ou loja." }),
  id: z.string().optional(),
  from: mes("inicial"),
  to: mes("final"),
  regime: z.enum(["competencia", "caixa"], { error: "Escolha competência ou caixa." }),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = querySchema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerDreAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
