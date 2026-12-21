import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { anotarNotaAction, lerNotaAction } from "@/lib/actions/emporio-notas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET   /api/v1/emporio/received-invoices/:id  a nota com itens e duplicatas (nunca o XML).
 * PATCH /api/v1/emporio/received-invoices/:id  { notes: string | null }  a anotação da nota (até 2000 caracteres; vazio apaga).
 *       Vale em qualquer situação (pendente, lançada, descartada) e não mexe em compra, estoque nem lançamento.
 * Quem pode: Dono, Gerente geral e Financeiro.
 */

const schema = z.object({
  notes: z.string({ error: "A anotação precisa ser um texto." }).nullable(),
});

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerNotaAction(g.db, g.user, id));
}

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await anotarNotaAction(g.db, g.user, id, parsed.data));
}

export const GET = withApi(GETHandler);
export const PATCH = withApi(PATCHHandler);
