/** O aviso fixo da lista e do detalhe: a assinatura e a autorização são conferidas, o cancelamento posterior não. */
export const AVISO_DO_CANCELAMENTO =
  "O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois. Na dúvida, consulte a chave no portal da NF-e.";

export const SITUACAO_DA_NOTA: Record<string, { rotulo: string; variante: "amber" | "green" | "gray" }> = {
  pendente: { rotulo: "Pendente", variante: "amber" },
  lancada: { rotulo: "Lançada", variante: "green" },
  descartada: { rotulo: "Descartada", variante: "gray" },
};

const LANCADA_COMO: Record<string, string> = {
  compra: "Lançada: Compra",
  despesa: "Lançada: Despesa",
  compra_e_despesa: "Lançada: Compra e despesa",
};

/** O rótulo da situação; a lançada diz o que gerou (bonificação conta como compra). */
export function rotuloDaSituacao(status: string, lancadaComo: string | null): string {
  if (status === "lancada" && lancadaComo && LANCADA_COMO[lancadaComo]) return LANCADA_COMO[lancadaComo];
  return SITUACAO_DA_NOTA[status]?.rotulo ?? status;
}

export const DESTINO_ROTULO: Record<string, string> = {
  mercadoria: "Mercadoria",
  despesa: "Despesa",
  bonificacao: "Bonificação",
};

export const SITUACAO_DA_CONTA: Record<string, string> = {
  pending: "A pagar",
  paid: "Paga",
  cancelled: "Cancelada",
};
