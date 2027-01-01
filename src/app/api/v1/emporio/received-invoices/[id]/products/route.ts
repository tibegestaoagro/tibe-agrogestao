import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarProdutoPelaNotaAction } from "@/lib/actions/emporio-notas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { TIPOS_DO_PRODUTO } from "@/lib/emporio/tipo-do-produto";

/**
 * POST /api/v1/emporio/received-invoices/:id/products  cria o produto (e, se pedida, a embalagem) de dentro da nota
 * pendente, numa transação só. Quem pode lançar a nota (Dono, Gerente geral e Financeiro) cria, sem a chave
 * `cadastrar_produto`. Fora da nota, `POST /products` continua com a chave.
 */

const schema = z.object({
  name: z.string({ error: "Informe o nome do produto." }).min(1, "Informe o nome do produto."),
  category_id: z.string({ error: "Escolha a categoria." }).min(1, "Escolha a categoria."),
  base_unit: z.string({ error: "Escolha a unidade-base." }).min(1, "Escolha a unidade-base."),
  content_qty: z.number({ error: "Informe o conteúdo como número." }).nullish(),
  content_unit: z.string({ error: "Escolha a unidade do conteúdo." }).nullish(),
  kind: z.enum(TIPOS_DO_PRODUTO, { error: "Escolha o tipo: Venda, Matéria-prima ou Uso e consumo." }).optional(),
  is_supply: z.boolean({ error: "Informe se o produto é insumo." }).optional(),
  presentation: z
    .object({
      name: z.string({ error: "Informe o nome da embalagem." }).min(1, "Informe o nome da embalagem."),
      base_qty: z.number({ error: "Informe a quantidade na unidade-base." }),
      barcode: z.string({ error: "O código de barras tem 8 ou 13 números." }).nullish(),
    })
    .nullish(),
});

type Props = { params: Promise<{ id: string }> };

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(
    await criarProdutoPelaNotaAction(g.db, g.user, id, {
      ...parsed.data,
      content_qty: parsed.data.content_qty ?? null,
      content_unit: parsed.data.content_unit ?? null,
      presentation: parsed.data.presentation ?? null,
    }),
    201,
  );
}

export const POST = withApi(POSTHandler);
