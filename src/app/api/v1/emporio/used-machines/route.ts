import { z } from "zod";
import { apiError, apiErroDeZod, apiOk } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { PAYMENT_KINDS } from "@/lib/actions/emporio-compras";
import { criarMaquinaAction, listarMaquinasAction } from "@/lib/actions/emporio-maquinas-usadas";
import { guardEmporio, queryComoObjeto, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET  /api/v1/emporio/used-machines  ?establishment_id= &stage=em_reforma|disponivel|vendida
 * POST /api/v1/emporio/used-machines  cadastra a máquina e a entrada dela (chave de operação): wrapper fino.
 */

const data = (mensagem: string) =>
  z
    .string({ error: mensagem })
    .refine((v) => !Number.isNaN(Date.parse(v)), mensagem)
    .transform((v) => new Date(v));

const criarSchema = z.object({
  operation_key: z.string({ error: "Falta a chave da operação." }),
  establishment_id: z.string({ error: "Escolha a loja da máquina." }),
  machine_type: z.string({ error: "Escolha o tipo da máquina." }),
  brand: z.string({ error: "Informe a marca." }),
  model: z.string({ error: "Informe o modelo." }),
  year: z.number({ error: "Informe o ano em números." }).nullish(),
  serial: z.string({ error: "Informe a série ou o chassi em texto." }).nullish(),
  hour_meter: z.number({ error: "Informe o horímetro em números." }).nullish(),
  stage: z.string({ error: "Escolha a situação: em reforma ou disponível." }).nullish(),
  notes: z.string({ error: "Informe a observação em texto." }).nullish(),
  price: z.number({ error: "Informe o preço em números." }).nullish(),
  entry_mode: z.enum(["purchase", "awaiting_invoice", "owned"], {
    error: "Diga como a máquina entrou: compra agora, aguardando a nota ou já era nossa.",
  }),
  entry_date: z.string({ error: "Informe a data da compra." }).nullish(),
  entry_cost: z.number({ error: "Informe quanto a máquina custou." }).nullish(),
  purchase: z.record(z.string(), z.unknown(), { error: "Informe os dados da compra." }).nullish(),
});

// A compra é lida à parte para o `field` sair como a action o chama (`item_total`, não `purchase.item_total`).
const compraSchema = z.object({
  supplier_id: z.string({ error: "Escolha o fornecedor da máquina." }).nullish(),
  purchased_at: data("Informe a data da compra."),
  received: z.boolean({ error: "Informe se a máquina já chegou." }),
  freight: z.number({ error: "Informe o frete em números." }).nullish(),
  item_total: z.number({ error: "Informe o valor da máquina." }),
  payment: z
    .object(
      {
        kind: z.enum(PAYMENT_KINDS, { error: "Escolha como a compra foi paga." }),
        due_date: data("Informe o vencimento.").nullish(),
        down_payment: z.number({ error: "Informe a entrada em números." }).nullish(),
        installments: z
          .array(z.object({ amount: z.number({ error: "Informe o valor da parcela." }), due_date: data("Informe o vencimento da parcela.") }))
          .nullish(),
        paid_from: z
          .object({
            establishment_id: z.string().nullish(),
            bank_account_id: z.string().nullish(),
            cash_register_id: z.string().nullish(),
          })
          .nullish(),
      },
      { error: "Informe o pagamento." },
    )
    .nullish(),
  confirmar_saldo_negativo: z.boolean({ error: "Informe se confirma o saldo negativo." }).optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const q = queryComoObjeto(request);
  return respostaDaAction(await listarMaquinasAction(g.db, g.user, { establishment_id: q.establishment_id, stage: q.stage }));
}

async function POSTHandler(request: Request) {
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = criarSchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  const { purchase, ...dados } = parsed.data;
  const compra = dados.entry_mode === "purchase" && purchase ? compraSchema.safeParse(purchase) : null;
  if (compra && !compra.success) return apiErroDeZod(compra.error);

  const res = await criarMaquinaAction(g.db, g.user, {
    ...dados,
    purchase: compra ? { ...compra.data, payment: compra.data.payment ?? undefined } : null,
  });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field, res.details);
  // Chave repetida: a máquina já gravada, 200, sem escrever nada.
  const { replayed, ...maquina } = res.data;
  return apiOk(maquina, {}, replayed ? undefined : { status: 201 });
}

export const GET = withApi(GETHandler);
export const POST = withApi(POSTHandler);
