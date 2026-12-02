import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarLimiteAction, listarLimitesAction } from "@/lib/actions/emporio-limites";
import { diaComMensagem, guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/bank-accounts/:id/limits  os limites da conta (o vigente primeiro).
 * POST /api/v1/emporio/bank-accounts/:id/limits  { amount, starts_on, ends_on?, monthly_rate?, notes? }
 * O limite só informa: não bloqueia pagamento nem transferência. Só OWNER e ADMIN, como o cadastro da conta.
 */

const schema = z.object({
  amount: z.number({ error: "Informe o valor do limite." }),
  starts_on: diaComMensagem("Informe o dia em que o limite começa."),
  ends_on: diaComMensagem("Informe uma data de fim válida.").nullish(),
  monthly_rate: z.number({ error: "A taxa mensal deve ser um número." }).nullish(),
  notes: z.string({ error: "A observação deve ser um texto." }).nullish(),
});

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await listarLimitesAction(g.db, g.user, id));
}

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarLimiteAction(g.db, g.user, id, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
