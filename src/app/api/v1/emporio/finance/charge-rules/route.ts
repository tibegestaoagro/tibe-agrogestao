import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { gravarRegraDeEncargoAction, listarRegrasDeEncargoAction, removerRegraDeEncargoAction } from "@/lib/actions/emporio-encargos";
import { guardEmporio, queryComoObjeto, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET    /api/v1/emporio/finance/charge-rules  ?company_id=  as regras de juros e multa: as das empresas e as exceções.
 * PUT    /api/v1/emporio/finance/charge-rules  grava (cria ou muda) a regra de UM alvo: `{ company_id, side }`,
 *        `{ customer_id }`, `{ supplier_id }` ou `{ entry_id }`, mais `active`, `fine_pct`, `interest_month_pct`, `grace_days`.
 * DELETE /api/v1/emporio/finance/charge-rules  ?company_id=&side= | ?customer_id= | ?supplier_id= | ?entry_id=  remove a exceção.
 * Só Dono e Financeiro. A regra da empresa não se remove, só se desliga. A regra mora na action.
 */

const alvo = {
  company_id: z.string({ error: "Escolha a empresa." }).min(1, "Escolha a empresa.").nullish(),
  side: z.enum(["receber", "pagar"], { error: "Escolha o lado: receber ou pagar." }).nullish(),
  customer_id: z.string({ error: "Escolha o cliente." }).min(1, "Escolha o cliente.").nullish(),
  supplier_id: z.string({ error: "Escolha o fornecedor." }).min(1, "Escolha o fornecedor.").nullish(),
  entry_id: z.string({ error: "Escolha o título." }).min(1, "Escolha o título.").nullish(),
};

const filtro = z.object({ company_id: z.string().min(1).optional() });

const gravar = z.object({
  ...alvo,
  active: z.boolean({ error: "Diga se a regra está ligada." }),
  fine_pct: z
    .number({ error: "Informe a multa em porcentagem." })
    .min(0, "A multa deve ser de 0 a 100%.")
    .max(100, "A multa deve ser de 0 a 100%."),
  interest_month_pct: z
    .number({ error: "Informe os juros ao mês em porcentagem." })
    .min(0, "Os juros devem ser de 0 a 100% ao mês.")
    .max(100, "Os juros devem ser de 0 a 100% ao mês."),
  grace_days: z
    .number({ error: "Informe a carência em dias." })
    .int({ error: "A carência deve ser um número inteiro de dias." })
    .min(0, "A carência deve ser de 0 a 365 dias.")
    .max(365, "A carência deve ser de 0 a 365 dias."),
});

const remover = z.object(alvo);

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const parsed = filtro.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await listarRegrasDeEncargoAction(g.db, g.user, parsed.data));
}

async function PUTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = gravar.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await gravarRegraDeEncargoAction(g.db, g.user, parsed.data));
}

async function DELETEHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const parsed = remover.safeParse(queryComoObjeto(request));
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await removerRegraDeEncargoAction(g.db, g.user, parsed.data));
}

export const GET = withApi(GETHandler);
export const PUT = withApi(PUTHandler);
export const DELETE = withApi(DELETEHandler);
