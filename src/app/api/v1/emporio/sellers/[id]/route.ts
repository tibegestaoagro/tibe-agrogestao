import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarVendedorAction, lerVendedorAction } from "@/lib/actions/emporio-vendedores";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET /api/v1/emporio/sellers/:id: o cadastro, o saldo e o extrato (comissão por venda, devoluções e pagamentos).
 * PATCH: edita. Chave ausente mantém, nulo limpa o que é opcional (inclusive `commission_pct` e `user_id`).
 */

const schema = z.object({
  name: z.string().trim().min(1, "Informe o nome do vendedor.").max(200).optional(),
  phone: z.string().trim().max(40).nullish(),
  document: z.string().trim().max(40).nullish(),
  notes: z.string().trim().max(1000).nullish(),
  commission_pct: z.number({ error: "Informe a comissão como número." }).nullish(),
  user_id: z.string().trim().max(100).nullish(),
});

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerVendedorAction(g.db, g.user, id));
}

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await editarVendedorAction(g.db, g.user, id, parsed.data));
}

export const GET = withApi(GETHandler);
export const PATCH = withApi(PATCHHandler);
