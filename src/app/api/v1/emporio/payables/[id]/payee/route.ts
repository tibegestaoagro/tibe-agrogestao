import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { mudarDestinatarioAction } from "@/lib/actions/emporio-despesas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** PATCH /api/v1/emporio/payables/:id/payee  { supplier_id? | other_name? }  muda para quem é uma conta a pagar, mesmo já paga: Dono e Gerente geral. */

const schema = z.object({
  supplier_id: z.string({ error: "Escolha o fornecedor." }).nullable().optional(),
  other_name: z.string({ error: "Informe o nome de quem recebe." }).nullable().optional(),
});

type Props = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await mudarDestinatarioAction(g.db, g.user, id, parsed.data));
}

export const PATCH = withApi(PATCHHandler);
