import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerComparacaoDaDreAction } from "@/lib/actions/emporio-dre";
import { guardEmporio, respostaDaAction, queryComoObjeto } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/result/dre/comparison  os mesmos filtros da DRE mais `compare`
 * (periodo_anterior|ano_anterior|periodo|safra|escopo) e, conforme o caso, `compare_from`, `compare_to`, `harvest_id`,
 * `compare_scope` e `compare_id`.
 */

const mes = (campo: string) => z.string({ error: `Informe o mês ${campo} no formato AAAA-MM.` }).regex(/^\d{4}-\d{2}$/, `Informe o mês ${campo} no formato AAAA-MM.`);

const querySchema = z.object({
  scope: z.enum(["consolidada", "empresa", "loja"], { error: "Escolha consolidada, empresa ou loja." }),
  id: z.string().optional(),
  from: mes("inicial"),
  to: mes("final"),
  regime: z.enum(["competencia", "caixa"], { error: "Escolha competência ou caixa." }),
  compare: z.enum(["periodo_anterior", "ano_anterior", "periodo", "safra", "escopo"], {
    error: "Escolha período anterior, ano anterior, período livre, safra ou outro escopo.",
  }),
  compare_from: mes("inicial da comparação").optional(),
  compare_to: mes("final da comparação").optional(),
  harvest_id: z.string().optional(),
  compare_scope: z.enum(["consolidada", "empresa", "loja"], { error: "Escolha consolidada, empresa ou loja para comparar." }).optional(),
  compare_id: z.string().optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = querySchema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerComparacaoDaDreAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
