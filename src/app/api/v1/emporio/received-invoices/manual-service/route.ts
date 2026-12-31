import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { digitarNfseAction } from "@/lib/actions/emporio-notas-nfse";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/received-invoices/manual-service  guarda como pendente uma NFS-e digitada, pela chave bipada (Q689).
 * Corpo: { access_key, company_id, issued_on (AAAA-MM-DD), description, service_amount, deductions?, due_on?,
 *   supplier_name? (obrigatório se o prestador é novo), notes? }. Valores em reais.
 * Quem pode: quem tem a permissão das notas. Responde 201 com a nota (origin "digitada").
 */

const texto = (msg: string) => z.string({ error: msg });
const numero = (msg: string) => z.number({ error: msg });

const schema = z.object({
  access_key: texto("Informe a chave de acesso da nota."),
  company_id: texto("Escolha a empresa que recebeu a nota."),
  supplier_name: texto("O nome do prestador precisa ser um texto.").nullish(),
  issued_on: texto("Informe a data de emissão da nota (AAAA-MM-DD)."),
  description: texto("Informe a descrição do serviço."),
  service_amount: numero("O valor do serviço precisa ser um número, em reais."),
  deductions: numero("Descontos e retenções precisa ser um número, em reais.").nullish(),
  due_on: texto("Informe o vencimento (AAAA-MM-DD).").nullish(),
  notes: texto("A anotação precisa ser um texto.").nullish(),
});

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = schema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await digitarNfseAction(g.db, g.user, parsed.data), 201);
}

export const POST = withApi(POSTHandler);
