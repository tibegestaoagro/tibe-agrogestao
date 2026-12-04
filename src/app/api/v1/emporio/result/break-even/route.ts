import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerEquilibrioAction } from "@/lib/actions/emporio-equilibrio";
import { guardEmporio, respostaDaAction, queryComoObjeto } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/result/break-even  `scope`, `id`, `month` (AAAA-MM) e, opcionais, `complement`, `target_amount`
 * (reais) e `target_pct` (0 a 100, exclusive). As mesmas pessoas e escopos da DRE.
 */

const mes = z.string({ error: "Informe o mês no formato AAAA-MM." }).regex(/^\d{4}-\d{2}$/, "Informe o mês no formato AAAA-MM.");
const numero = (mensagem: string) => z.coerce.number({ error: mensagem }).finite(mensagem).optional();

const querySchema = z.object({
  scope: z.enum(["consolidada", "empresa", "loja"], { error: "Escolha consolidada, empresa ou loja." }),
  id: z.string().optional(),
  month: mes,
  complement: numero("O complemento aceita um valor em reais, de zero para cima, com até 2 casas."),
  target_amount: numero("O objetivo em reais aceita um valor de zero para cima, com até 2 casas."),
  target_pct: numero("O objetivo em percentual fica entre 0 e 100, com até 2 casas."),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = querySchema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerEquilibrioAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
