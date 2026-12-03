import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerOrigemDaLinhaDaDreAction } from "@/lib/actions/emporio-dre";
import { guardEmporio, respostaDaAction, queryComoObjeto } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/result/dre/origin  os mesmos filtros da DRE, mais `line` (a chave da linha) e `cost_center_id` opcional  as vendas, devoluções, lançamentos e diferenças que formam a linha (até 500). */

const mes = (campo: string) => z.string({ error: `Informe o mês ${campo} no formato AAAA-MM.` }).regex(/^\d{4}-\d{2}$/, `Informe o mês ${campo} no formato AAAA-MM.`);

const querySchema = z.object({
  scope: z.enum(["consolidada", "empresa", "loja"], { error: "Escolha consolidada, empresa ou loja." }),
  id: z.string().optional(),
  from: mes("inicial"),
  to: mes("final"),
  regime: z.enum(["competencia", "caixa"], { error: "Escolha competência ou caixa." }),
  line: z.string({ error: "Escolha a linha da DRE." }).min(1, "Escolha a linha da DRE."),
  cost_center_id: z.string().optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = querySchema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerOrigemDaLinhaDaDreAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
