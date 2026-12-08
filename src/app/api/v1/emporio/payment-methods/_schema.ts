import { z } from "zod";

/**
 * O corpo do POST e do PATCH das formas de pagamento. As regras de negócio
 * (faixas, empresa da loja, taxas) ficam na action: aqui só o formato.
 */
export const formaSchema = z.object({
  name: z.string({ error: "Dê um nome à forma de pagamento." }),
  kind: z.string({ error: "Escolha o tipo: cartão de débito, cartão de crédito ou outro." }),
  acquirer_id: z.string().nullish(),
  bank_account_id: z.string().nullish(),
  days: z.number({ error: "O prazo vai de 0 a 365 dias." }),
  installments_enabled: z.boolean({ error: "Informe se a forma aceita parcelado." }),
  all_establishments: z.boolean({ error: "Informe se a forma vale para todas as lojas." }),
  establishment_ids: z.array(z.string()).default([]),
  enabled: z.boolean({ error: "Informe se a forma está ligada." }),
  fees: z.array(
    z.object({
      installments: z.number({ error: "Cada número de parcelas vai de 1 a 12 e aparece uma vez." }),
      fee_pct: z.number({ error: "A taxa vai de 0% a 100%." }),
      fee_fixed: z.number({ error: "A taxa fixa não pode ser negativa." }).optional(),
    }),
    { error: "Preencha a taxa à vista (1x)." },
  ),
});
