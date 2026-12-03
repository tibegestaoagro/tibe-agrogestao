import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { compensarClienteFornecedorAction, listarEncontrosAction } from "@/lib/actions/emporio-encontro";
import { diaEmTexto, guardEmporio, respostaDaAction } from "@/lib/emporio/rota";
import { chaveDeOperacao } from "@/lib/emporio/venda-schema";

/**
 * GET  /api/v1/emporio/finance/offsets  ?company_id=&kind=&from=&to=  lista os encontros de contas (dos dois tipos).
 * POST /api/v1/emporio/finance/offsets  compensa o a receber do cliente contra o a pagar do fornecedor (mesmo CPF ou CNPJ),
 * sem dinheiro. Só Dono e Financeiro. A regra mora nas actions; chave repetida devolve o mesmo encontro com 200.
 */

const filtro = z.object({
  company_id: z.string().min(1).optional(),
  kind: z.enum(["cliente_fornecedor", "entre_empresas"], { error: "Tipo de encontro inválido." }).optional(),
  from: diaEmTexto.optional(),
  to: diaEmTexto.optional(),
});

const parte = z.object({
  entry_id: z.string({ error: "Informe o título." }).min(1, "Informe o título."),
  amount: z.number({ error: "Informe o valor da parte." }),
});

const schema = z.object({
  operation_key: chaveDeOperacao,
  company_id: z.string({ error: "Escolha a empresa." }).min(1, "Escolha a empresa."),
  customer_id: z.string({ error: "Escolha o cliente." }).min(1, "Escolha o cliente."),
  supplier_id: z.string({ error: "Escolha o fornecedor." }).min(1, "Escolha o fornecedor."),
  receivables: z.array(parte, { error: "Escolha ao menos um título a receber." }),
  payables: z.array(parte, { error: "Escolha ao menos um título a pagar." }),
  occurred_on: diaEmTexto.optional(),
  notes: z.string({ error: "A observação deve ser um texto." }).nullish(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = filtro.safeParse({
    company_id: sp.get("company_id") || undefined,
    kind: sp.get("kind") || undefined,
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
  });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(await listarEncontrosAction(g.db, g.user, parsed.data));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const res = await compensarClienteFornecedorAction(g.db, g.user, parsed.data);
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  const { replayed, ...encontro } = res.data;
  return apiOk(encontro, {}, replayed ? undefined : { status: 201 });
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
