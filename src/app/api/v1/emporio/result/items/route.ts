import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { lerResultadoPorItemAction } from "@/lib/actions/emporio-itens";
import { guardEmporio, respostaDaAction, queryComoObjeto } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/result/items  ?from= &to= (AAAA-MM-DD, até 366 dias) &establishment_id= &company_id= &group_by=(produto|categoria) &emporio_product_id= &category_id= &brand= &product_search= (trecho do nome, até 80) &supplier_id= &customer_id= &seller_id= (o vendedor do cadastro) &seller_user_id= (apelido antigo: o usuário do vendedor)  o resultado por item do período. */

const dia = (campo: string) =>
  z.string({ error: `Informe a data ${campo} no formato AAAA-MM-DD.` }).regex(/^\d{4}-\d{2}-\d{2}$/, `Informe a data ${campo} no formato AAAA-MM-DD.`);

const querySchema = z.object({
  from: dia("inicial"),
  to: dia("final"),
  establishment_id: z.string().optional(),
  company_id: z.string().optional(),
  group_by: z.enum(["produto", "categoria"], { error: "Agrupe por produto ou por categoria." }).optional(),
  emporio_product_id: z.string().optional(),
  category_id: z.string().optional(),
  brand: z.string().optional(),
  product_search: z.string().max(80, "A busca por produto aceita até 80 caracteres.").optional(),
  supplier_id: z.string().optional(),
  customer_id: z.string().optional(),
  seller_id: z.string().optional(),
  seller_user_id: z.string().optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = querySchema.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await lerResultadoPorItemAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
