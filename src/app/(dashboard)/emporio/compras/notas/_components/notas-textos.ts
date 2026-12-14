/** O aviso fixo da lista e do detalhe: a assinatura e a autorização são conferidas, o cancelamento posterior não. */
export const AVISO_DO_CANCELAMENTO =
  "O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois. Na dúvida, consulte a chave no portal da NF-e.";

/** O aviso da nota pendente nesta onda. */
export const AVISO_DA_PROXIMA_ETAPA =
  "Lançar a nota como compra ou despesa chega na próxima etapa. Por enquanto, lance pela tela de Compras ou de A pagar.";

export const SITUACAO_DA_NOTA: Record<string, { rotulo: string; variante: "amber" | "green" | "gray" }> = {
  pendente: { rotulo: "Pendente", variante: "amber" },
  lancada: { rotulo: "Lançada", variante: "green" },
  descartada: { rotulo: "Descartada", variante: "gray" },
};
