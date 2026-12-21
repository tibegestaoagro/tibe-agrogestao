import { z } from "zod";
import { apiError, apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { digitarNotaAction } from "@/lib/actions/emporio-notas-digitada";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * POST /api/v1/emporio/received-invoices/manual  guarda como pendente uma nota lançada à mão, a partir da nota impressa.
 * Corpo: { access_key, company_id, issued_on (AAAA-MM-DD), items[], supplier_name?, emitter_document? (só na nota avulsa, séries 890 a 899),
 *   operation_nature?, freight?, discount?, other_expenses?, total_invoice? (só para conferir), installments[]?,
 *   carrier_name?, carrier_document?, freight_payer?, notes? }. Valores em reais. Os quatro de transporte e a anotação são opcionais.
 * Quem pode: Dono, Gerente geral e Financeiro (a permissão das notas). Responde 201 com a nota (origin "digitada").
 * A regra vive na action; o schema só protege a forma do corpo e nunca leva tenant_id.
 */

/** A nota digitada é pequena: acima de 200 KB nem se lê o corpo. */
const LIMITE_DO_CORPO = 200_000;

const FRETE = ["emitente", "destinatario", "terceiros", "proprio_emitente", "proprio_destinatario", "sem_frete"] as const;

const texto = (msg: string) => z.string({ error: msg });
const numero = (msg: string) => z.number({ error: msg });

const item = z.object(
  {
    code: texto("O código do item precisa ser um texto.").nullish(),
    description: texto("Informe a descrição do item."),
    cfop: texto("Informe o CFOP do item (4 números)."),
    unit: texto("Informe a unidade do item."),
    quantity: numero("A quantidade do item precisa ser um número."),
    unit_price: numero("O preço unitário do item precisa ser um número."),
    amount: numero("O valor do item precisa ser um número, em reais."),
    ncm: texto("O NCM do item precisa ser um texto.").nullish(),
    ean: texto("O código de barras do item precisa ser um texto.").nullish(),
  },
  { error: "Cada item precisa ser um objeto com descrição, CFOP, unidade, quantidade, preço e valor." },
);

const parcela = z.object(
  {
    number: texto("O número da parcela precisa ser um texto.").nullish(),
    due_date: texto("Informe o vencimento da parcela (AAAA-MM-DD)."),
    amount: numero("O valor da parcela precisa ser um número, em reais."),
  },
  { error: "Cada parcela precisa ser um objeto com vencimento e valor." },
);

const schema = z.object({
  access_key: texto("Informe a chave de acesso da nota."),
  company_id: texto("Escolha a empresa que recebeu a nota."),
  supplier_name: texto("O nome do fornecedor precisa ser um texto.").nullish(),
  emitter_document: texto("O CNPJ ou CPF de quem vendeu precisa ser um texto.").nullish(),
  issued_on: texto("Informe a data de emissão da nota (AAAA-MM-DD)."),
  operation_nature: texto("A natureza da operação precisa ser um texto.").nullish(),
  items: z.array(item, { error: "Informe os itens da nota." }),
  freight: numero("O frete precisa ser um número, em reais.").nullish(),
  discount: numero("O desconto precisa ser um número, em reais.").nullish(),
  other_expenses: numero("As outras despesas precisam ser um número, em reais.").nullish(),
  total_invoice: numero("O total da nota precisa ser um número, em reais.").nullish(),
  installments: z.array(parcela, { error: "As parcelas precisam ser uma lista." }).nullish(),
  carrier_name: texto("O nome da transportadora precisa ser um texto.").nullish(),
  carrier_document: texto("O CNPJ ou CPF da transportadora precisa ser um texto.").nullish(),
  freight_payer: z.enum(FRETE, { error: "Escolha uma das opções de frete." }).nullish(),
  notes: texto("A anotação precisa ser um texto.").nullish(),
});

/** O corpo como texto, ou null se passar do teto (a leitura para na hora). */
async function lerCorpoComTeto(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const leitor = request.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > LIMITE_DO_CORPO) {
      await leitor.cancel();
      return null;
    }
    pedacos.push(value);
  }
  return Buffer.concat(pedacos).toString("utf8");
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const grande = () => apiError("FILE_TOO_LARGE", "O corpo passa de 200 KB. Uma nota digitada é bem menor que isso.", 422);
  const tamanho = Number(request.headers.get("content-length"));
  if (Number.isFinite(tamanho) && tamanho > LIMITE_DO_CORPO) return grande();

  // O cabeçalho pode faltar ou mentir: os bytes são contados enquanto o corpo é lido.
  const lido = await lerCorpoComTeto(request);
  if (lido === null) return grande();
  let json: unknown;
  try {
    json = JSON.parse(lido);
  } catch {
    return apiError("INVALID_JSON", "Corpo da requisição inválido", 400);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await digitarNotaAction(g.db, g.user, parsed.data), 201);
}

export const POST = withApi(POSTHandler);
