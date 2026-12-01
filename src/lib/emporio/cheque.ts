/**
 * Cheque "A completar" (C22 a C24, Q413): é calculado, nunca gravado.
 * Vale para `recebido` e `reapresentado`: depositado em diante já passou pela
 * trava de `depositarChequeAction`, então um campo nulo ali não é pendência.
 * O cliente (`customer_id`) já é obrigatório no banco e fica fora daqui.
 */
type DadosDoCheque = {
  status: string;
  bank: string | null;
  agency?: string | null;
  account?: string | null;
  number: string | null;
  holder_name: string;
  holder_document?: string | null;
  amount: unknown;
  good_for: Date | string | null;
};

const vazio = (v: string | null | undefined) => v === null || v === undefined || v.trim() === "";

/** O primeiro obrigatório que falta, na ordem da tela, ou null quando está completo. */
export function campoFaltante(c: Omit<DadosDoCheque, "status">): string | null {
  if (vazio(c.bank)) return "bank";
  if (vazio(c.agency)) return "agency";
  if (vazio(c.account)) return "account";
  if (vazio(c.number)) return "number";
  if (vazio(c.holder_name)) return "holder_name";
  if (vazio(c.holder_document)) return "holder_document";
  if (!(Number(c.amount) > 0)) return "amount";
  if (c.good_for === null) return "good_for";
  return null;
}

export const NA_CARTEIRA = ["recebido", "reapresentado"];

/** A situação do cheque em palavras, para as recusas. */
export const NOME_DO_STATUS: Record<string, string> = {
  recebido: "na carteira",
  reapresentado: "reapresentado",
  depositado: "depositado",
  compensado: "compensado",
  repassado: "repassado a um fornecedor",
  devolvido: "devolvido pelo banco",
  devolvido_ao_cliente: "devolvido ao cliente",
};

/** O campo obrigatório que falta, em palavras ("Complete o banco do cheque..."). */
export const ROTULO_DO_CAMPO: Record<string, string> = {
  bank: "o banco",
  agency: "a agência",
  account: "a conta",
  number: "o número",
  holder_name: "o nome do emitente",
  holder_document: "o CPF ou CNPJ do emitente",
  amount: "o valor",
  good_for: "o bom para",
};

export function chequeIncompleto(c: DadosDoCheque): boolean {
  if (!NA_CARTEIRA.includes(c.status)) return false;
  return campoFaltante(c) !== null;
}

/**
 * Ordem da carteira (Q369): 1 = na carteira sem bom para; 2 = com bom para, mas faltando
 * outro obrigatório; 3 = o resto (completos e qualquer outra situação).
 */
export function grupoNaCarteira(c: DadosDoCheque): 1 | 2 | 3 {
  if (!NA_CARTEIRA.includes(c.status)) return 3;
  if (c.good_for === null) return 1;
  return campoFaltante(c) !== null ? 2 : 3;
}

/** Grupos 1 e 2 por lançamento; grupo 3 por bom para e depois lançamento. Devolve cópia. */
export function ordenarCarteira<T extends DadosDoCheque & { id?: string; good_for: Date | null; created_at: Date }>(cheques: T[]): T[] {
  const porId = (a: T, b: T) => (a.id ?? "").localeCompare(b.id ?? "");
  return [...cheques].sort((a, b) => {
    const ga = grupoNaCarteira(a);
    const gb = grupoNaCarteira(b);
    if (ga !== gb) return ga - gb;
    if (ga === 3 && a.good_for?.getTime() !== b.good_for?.getTime()) {
      if (a.good_for === null) return 1;
      if (b.good_for === null) return -1;
      return a.good_for.getTime() - b.good_for.getTime();
    }
    return a.created_at.getTime() - b.created_at.getTime() || porId(a, b);
  });
}
