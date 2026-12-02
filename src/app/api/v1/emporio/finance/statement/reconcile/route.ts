import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import {
  carimbarLinhaAction,
  carimbarLinhasEmLoteAction,
  descarimbarLinhaAction,
  descarimbarLinhasEmLoteAction,
} from "@/lib/actions/emporio-financeiro";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST   /api/v1/emporio/finance/statement/reconcile  { kind: "movimento"|"cartao", id }: carimba a linha do extrato da conta.
 * DELETE /api/v1/emporio/finance/statement/reconcile  { kind, id }: tira o carimbo.
 * Entrega 5 (C49): os dois aceitam também `{ ids: [...] }` (até 200 linhas de movimento, numa transação).
 */

const schema = z.object({
  kind: z.enum(["movimento", "cartao"], { error: "Escolha o tipo da linha: movimento ou cartão." }),
  id: z.string({ error: "Escolha a linha." }).trim().min(1, "Escolha a linha."),
  /** Só na linha de cartão (frente B): o valor que caiu; padrão o previsto. */
  received_amount: z.number({ error: "Informe o valor que caiu, zero ou mais." }).min(0, "Informe o valor que caiu, zero ou mais.").optional(),
});

/** O tamanho da lista e o `kind` são regra da action (a tela e o agente passam por lá); aqui só o formato. */
const schemaDoLote = z.object({
  kind: z.string({ error: "Escolha o tipo da linha: movimento." }).optional(),
  ids: z.array(z.string({ error: "Cada linha do lote precisa de um id." }), { error: "Envie a lista de linhas." }),
});

const ehLote = (json: unknown) => typeof json === "object" && json !== null && "ids" in json;

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  if (ehLote(body.json)) {
    const lote = schemaDoLote.safeParse(body.json);
    if (!lote.success) return apiErroDeZod(lote.error);
    return respostaDaAction(await carimbarLinhasEmLoteAction(g.db, g.user, lote.data));
  }
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await carimbarLinhaAction(g.db, g.user, parsed.data));
}

async function DELETEHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  if (ehLote(body.json)) {
    const lote = schemaDoLote.safeParse(body.json);
    if (!lote.success) return apiErroDeZod(lote.error);
    return respostaDaAction(await descarimbarLinhasEmLoteAction(g.db, g.user, lote.data));
  }
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await descarimbarLinhaAction(g.db, g.user, parsed.data));
}

export const POST = withApi(POSTHandler);
export const DELETE = withApi(DELETEHandler);
