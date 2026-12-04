import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerEstoqueDoPeriodoAction } from "@/lib/actions/emporio-estoque-resultado";
import { guardEmporio, respostaDaAction, queryComoObjeto } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/result/stock  ?from= &to= (AAAA-MM-DD, até 366 dias) &establishment_id= &company_id=  o estoque a custo, a cobertura e os produtos sem vendas. */

const dia = (campo: string) =>
  z.string({ error: `Informe a data ${campo} no formato AAAA-MM-DD.` }).regex(/^\d{4}-\d{2}-\d{2}$/, `Informe a data ${campo} no formato AAAA-MM-DD.`);

const querySchema = z.object({
  from: dia("inicial"),
  to: dia("final"),
  establishment_id: z.string().optional(),
  company_id: z.string().optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = querySchema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerEstoqueDoPeriodoAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
