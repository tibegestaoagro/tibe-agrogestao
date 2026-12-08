import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { criarDespesaFixaAction, listarDespesasFixasAction } from "@/lib/actions/emporio-despesas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { dataIso } from "@/lib/emporio/venda-schema";

/**
 * GET  /api/v1/emporio/fixed-expenses  ?incluir_encerradas=1 &establishment_id=  as despesas fixas mensais: só OWNER e ADMIN.
 * POST /api/v1/emporio/fixed-expenses  cria o modelo e gera os 12 meses de contas, uma por loja e mês.
 */

const splitDaDespesaSchema = z.object({
  establishment_id: z.string({ error: "Escolha a loja de cada parte." }).min(1, "Escolha a loja de cada parte."),
  value: z.number({ error: "Informe a parte de cada loja." }),
});

const schema = z.object({
  name: z.string({ error: "Dê um nome à despesa." }),
  category: z.string().nullish(),
  cost_center_id: z.string().nullish(),
  amount: z.number({ error: "Informe o valor da despesa." }),
  due_day: z.number({ error: "Informe o dia do vencimento." }),
  split_kind: z.enum(["percentual", "valor", "faturamento", "area", "funcionarios"], {
    error: "Escolha como dividir entre as lojas.",
  }),
  // C42: `receber` gera contas a receber avulsas (com `cost_center_id` de receita e um devedor); a action valida o resto.
  kind: z.enum(["pagar", "receber"], { error: "Escolha se a despesa é a pagar ou a receber." }).nullish(),
  customer_id: z.string().nullish(),
  // C161: no `pagar`, quem recebe é `supplier_id` OU `other_name` (a action exige um dos dois).
  supplier_id: z.string().nullish(),
  other_name: z.string().nullish(),
  starts_on: dataIso.nullish(),
  // C40: meses à frente gerados ao acessar (0 a 12; a action recusa o resto em `advance_months`).
  advance_months: z.number({ error: "Informe a antecedência em meses, de 0 a 12." }).nullish(),
  // Obrigatório nos critérios manuais (a action recusa a falta); o automático divide entre todas as lojas.
  splits: z.array(splitDaDespesaSchema, { error: "Escolha as lojas da despesa." }).optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const v = sp.get("incluir_encerradas");
  return respostaDaAction(
    await listarDespesasFixasAction(g.db, g.user, {
      incluir_encerradas: v === "1" || v === "true",
      establishment_id: sp.get("establishment_id") || undefined,
    }),
  );
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await criarDespesaFixaAction(g.db, g.user, parsed.data), 201);
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
