/**
 * Os nomes dos tipos de forma de pagamento. Mora fora do `forma-pagamento-form.tsx` (um módulo "use client"):
 * um Server Component que importa um valor de módulo cliente recebe uma referência, e o rótulo sumia da lista.
 */
export const TIPO_DA_FORMA_ROTULO: Record<string, string> = {
  debito: "Cartão de débito",
  credito: "Cartão de crédito",
  outro: "Outro (link de pagamento, marketplace)",
};
