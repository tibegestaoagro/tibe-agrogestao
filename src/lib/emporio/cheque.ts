import { cnpjValido, cpfValido } from "@/lib/contatos/cadastro";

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

/** C23: só dígitos (11 ou 14), com a máscara aceita na entrada e o dígito verificador conferido localmente. */
export function documentoDoEmitente(v: string): string | null {
  const d = v.replace(/\D/g, "");
  if (d.length === 11) return cpfValido(d) ? d : null;
  if (d.length === 14) return cnpjValido(d) ? d : null;
  return null;
}

/** Q664: a mesma frase na recusa do servidor e no aviso do campo. */
export const CPF_DO_EMITENTE_INVALIDO = "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para o emitente do cheque.";

export type CamposDoEmitente = { agency: string | null; account: string | null; holder_document: string | null; notes: string | null };

/**
 * Os quatro campos do emitente (C22, C23), lidos por um validador só: o completar, o cheque do fiado e o do balcão.
 * Todos opcionais (Q413); o que vem é aparado, o documento sai só com dígitos e o que for inválido recusa com o `field`
 * do próprio campo (quem chama troca pelo nome do caminho dele, se for outro).
 */
export function lerCamposDoEmitente(dado: {
  agency?: unknown;
  account?: unknown;
  holder_document?: unknown;
  notes?: unknown;
}): ({ ok: true } & CamposDoEmitente) | { ok: false; field: "agency" | "account" | "holder_document" | "notes"; message: string } {
  const limpo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  const agency = limpo(dado.agency);
  const account = limpo(dado.account);
  const notes = limpo(dado.notes);
  const bruto = limpo(dado.holder_document);
  if (agency !== null && agency.length > 10) return { ok: false, field: "agency", message: "A agência do cheque aceita até 10 caracteres." };
  if (account !== null && account.length > 20) return { ok: false, field: "account", message: "A conta do cheque aceita até 20 caracteres." };
  if (notes !== null && notes.length > 500) return { ok: false, field: "notes", message: "A observação do cheque aceita até 500 caracteres." };
  let holder_document: string | null = null;
  if (bruto !== null) {
    holder_document = documentoDoEmitente(bruto);
    if (holder_document === null) {
      return { ok: false, field: "holder_document", message: CPF_DO_EMITENTE_INVALIDO };
    }
  }
  return { ok: true, agency, account, holder_document, notes };
}

export const NA_CARTEIRA =["recebido", "reapresentado"];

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
