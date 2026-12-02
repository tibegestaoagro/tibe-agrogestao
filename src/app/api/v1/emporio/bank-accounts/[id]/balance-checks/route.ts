import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { informarSaldoAction, listarSaldosInformadosAction } from "@/lib/actions/emporio-conciliacao";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/bank-accounts/:id/balance-checks?de=AAAA-MM-DD&ate=AAAA-MM-DD
 * POST /api/v1/emporio/bank-accounts/:id/balance-checks  { balance_on, bank_balance, notes? }
 * O saldo que o banco mostra numa data, comparado com o saldo do Tibé no fim do dia. Só mostra a diferença: nada é
 * ajustado. Quem pode: Dono, Gerente geral e Financeiro.
 */

const schema = z.object({
  balance_on: z.string({ error: "Informe a data do saldo no formato AAAA-MM-DD." }),
  bank_balance: z.number({ error: "Informe o saldo do banco como número." }),
  notes: z.string({ error: "A observação deve ser um texto." }).nullable().optional(),
});

type Props = { params: Promise<{ id: string }> };

async function GETHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  return respostaDaAction(await listarSaldosInformadosAction(g.db, g.user, id, { de: sp.get("de") ?? undefined, ate: sp.get("ate") ?? undefined }));
}

async function POSTHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await informarSaldoAction(g.db, g.user, id, parsed.data));
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
