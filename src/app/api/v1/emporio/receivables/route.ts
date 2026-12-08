import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { listarFiadoAction } from "@/lib/actions/emporio-caixa";
import { criarContaAReceberAction, listarContasAReceberArquivadasAction } from "@/lib/actions/emporio-receber";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { dataIso } from "@/lib/emporio/venda-schema";

/** GET /api/v1/emporio/receivables  ?establishment_id= &customer_id=  o fiado em aberto, por cliente. Com `view=archived`: as contas a receber arquivadas. */

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  if (sp.get("view") === "archived") {
    return respostaDaAction(
      await listarContasAReceberArquivadasAction(g.db, g.user, {
        establishment_id: sp.get("establishment_id") ?? undefined,
        customer_id: sp.get("customer_id") ?? undefined,
      }),
    );
  }
  return respostaDaAction(
    await listarFiadoAction(g.db, g.user, {
      establishment_id: sp.get("establishment_id") ?? undefined,
      customer_id: sp.get("customer_id") ?? undefined,
    }),
  );
}

export const GET = withApi(GETHandler);

/** POST /api/v1/emporio/receivables  cria a conta a receber manual (RF-FIN-008), em 1 a 60 parcelas: wrapper fino. */

const criarSchema = z.object({
  establishment_id: z.string({ error: "Escolha a loja." }),
  customer_id: z.string().nullish(),
  other_name: z.string().nullish(),
  cost_center_id: z.string({ error: "Escolha o centro de custo." }),
  description: z.string({ error: "Informe a descrição." }),
  amount: z.number({ error: "Informe um valor positivo válido." }),
  issued_on: dataIso,
  document: z.string().nullish(),
  notes: z.string().nullish(),
  parcelas: z.array(
    z.object({
      amount: z.number({ error: "Informe o valor da parcela." }),
      due_date: dataIso,
    }),
    { error: "Informe as parcelas." },
  ),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = criarSchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await criarContaAReceberAction(g.db, g.user, parsed.data), 201);
}

export const POST = withApi(POSTHandler);
