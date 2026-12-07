import { CATEGORIA_ACORDO } from "@/lib/emporio/acordo";
import type { ChequeDaLinha, LinhaDeRecebimento } from "@/lib/actions/emporio-caixa";
import type { FiadoClienteView } from "@/lib/actions/emporio-caixa";
import type { TituloAvulsoAReceberView } from "@/lib/actions/emporio-financeiro";

/**
 * Regras puras da tabela "A receber por título" (Entrega 4c-1b, C73 e C74): montam, filtram e ordenam as linhas, sem
 * React e sem servidor, para a suíte rodar sem navegador. A tela só desenha o que sai daqui.
 */

export type RecorteDoTitulo = "vencido" | "hoje" | "a_vencer" | null;
export type SituacaoDoTitulo = "vencido" | "vence_hoje" | "a_vencer";
export type OrigemDoTitulo = "venda" | "acordo" | "avulsa";

export type LinhaDoTitulo = {
  entry_id: string;
  origem: OrigemDoTitulo;
  /** O texto da coluna Documento: "Venda nº 12", "Parcela 2/3 do acordo de ..." ou a descrição da conta. */
  documento: string;
  sale_id: string | null;
  sale_number: number | null;
  /** AAAA-MM-DD, ou nulo quando a origem não informa. */
  emissao: string | null;
  vencimento: string | null;
  customer_id: string | null;
  /** O cliente, ou o nome livre do devedor "outro". */
  cliente: string;
  phone: string | null;
  document: string | null;
  establishment_id: string | null;
  valor: number;
  recebido: number;
  aberto: number;
  situacao: SituacaoDoTitulo;
  /** AAAA-MM-DD da previsão de liquidação, quando houver. */
  previsao: string | null;
};

const cent = (n: number) => Math.round(n * 100);

export function situacaoDoVencimento(vencimento: string | null, hoje: string): SituacaoDoTitulo {
  if (vencimento === null) return "a_vencer";
  const d = vencimento.slice(0, 10);
  return d < hoje ? "vencido" : d === hoje ? "vence_hoje" : "a_vencer";
}

function dentroDoRecorte(vencimento: string | null, hoje: string, ver: RecorteDoTitulo): boolean {
  if (!ver) return true;
  const s = situacaoDoVencimento(vencimento, hoje);
  return ver === "vencido" ? s === "vencido" : ver === "hoje" ? s === "vence_hoje" : s === "a_vencer";
}

/** O Documento da conta a receber avulsa, com cliente ou sem: "Parcela 2/3, descrição, NF 77" (cada parte só quando existe). */
export function documentoDaContaAvulsa(t: Pick<TituloAvulsoAReceberView, "installment_no" | "installments" | "description" | "document">): string {
  const parcela = t.installments > 1 && t.installment_no !== null ? `Parcela ${t.installment_no}/${t.installments}` : null;
  return [parcela, t.description ?? "Conta a receber", t.document].filter(Boolean).join(", ");
}

function documentoDaEntrada(e: FiadoClienteView["entries"][number], avulso?: TituloAvulsoAReceberView): string {
  if (avulso) return documentoDaContaAvulsa(avulso);
  if (e.sale_number !== null) return `Venda nº ${e.sale_number}`;
  if (e.label) return e.label;
  return e.category ?? "Título";
}

/**
 * Uma linha por título: os `entries` de cada cliente do fiado mais os títulos avulsos, cada `entry_id` uma vez só (a
 * conta avulsa de cliente vem nos dois e conta uma vez; a sem cliente só vem em `avulsos`). O recorte dos cartões vale
 * por título, pelo vencimento, o mesmo que soma `overdue_amount`, `due_today_amount` e `upcoming_amount`.
 */
export function montarLinhasDeTitulos(
  fiado: FiadoClienteView[],
  avulsos: TituloAvulsoAReceberView[],
  hoje: string,
  ver: RecorteDoTitulo = null,
): LinhaDoTitulo[] {
  const vistos = new Set<string>();
  // A conta avulsa de cliente vem em `fiado` (sem parcela nem documento) e em `avulsos` (com): o Documento sai de `avulsos`.
  const avulsoPorId = new Map(avulsos.map((t) => [t.entry_id, t]));
  const linhas: LinhaDoTitulo[] = [];
  for (const c of fiado) {
    for (const e of c.entries) {
      if (e.open <= 0 || vistos.has(e.entry_id)) continue;
      vistos.add(e.entry_id);
      const vencimento = e.due_date ? e.due_date.slice(0, 10) : null;
      linhas.push({
        entry_id: e.entry_id,
        origem: e.sale_id !== null ? "venda" : e.category === CATEGORIA_ACORDO ? "acordo" : "avulsa",
        documento: documentoDaEntrada(e, avulsoPorId.get(e.entry_id)),
        sale_id: e.sale_id,
        sale_number: e.sale_number,
        emissao: e.issued_on,
        vencimento,
        customer_id: c.customer_id,
        cliente: c.customer_name,
        phone: c.phone,
        document: c.document,
        establishment_id: e.establishment_id,
        valor: e.amount,
        recebido: e.paid,
        aberto: e.open,
        situacao: situacaoDoVencimento(vencimento, hoje),
        previsao: e.expected_on,
      });
    }
  }
  for (const t of avulsos) {
    if (t.open <= 0 || vistos.has(t.entry_id)) continue;
    vistos.add(t.entry_id);
    const vencimento = t.due_date ? t.due_date.slice(0, 10) : null;
    linhas.push({
      entry_id: t.entry_id,
      origem: "avulsa",
      documento: documentoDaContaAvulsa(t),
      sale_id: null,
      sale_number: null,
      emissao: t.issued_on,
      vencimento,
      customer_id: t.customer_id,
      cliente: t.customer_name ?? t.other_name ?? "Sem cadastro",
      phone: null,
      document: null,
      establishment_id: t.establishment_id,
      valor: t.amount,
      recebido: Math.round((t.amount - t.open) * 100) / 100,
      aberto: t.open,
      situacao: situacaoDoVencimento(vencimento, hoje),
      previsao: t.expected_on,
    });
  }
  return linhas.filter((l) => dentroDoRecorte(l.vencimento, hoje, ver));
}

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
const soDigitos = (s: string | null) => (s ?? "").replace(/\D/g, "");

/** Cliente, CPF ou CNPJ, telefone e número da venda. Dígitos só casam documento e telefone a partir de 3, e a venda pelo número inteiro. */
export function linhaBateComABusca(l: LinhaDoTitulo, termo: string): boolean {
  const t = normalizar(termo);
  if (t === "") return true;
  if (normalizar(l.cliente).includes(t)) return true;
  const digitos = soDigitos(termo);
  if (digitos === "") return false;
  if (l.sale_number !== null && String(l.sale_number) === String(Number(digitos))) return true;
  if (digitos.length < 3) return false;
  return soDigitos(l.phone).includes(digitos) || soDigitos(l.document).includes(digitos);
}

export type ColunaDoTitulo =
  | "documento"
  | "emissao"
  | "vencimento"
  | "cliente"
  | "loja"
  | "valor"
  | "recebido"
  | "aberto"
  | "situacao";
export type SentidoDaOrdem = "asc" | "desc";

const PESO_DA_SITUACAO: Record<SituacaoDoTitulo, number> = { vencido: 0, vence_hoje: 1, a_vencer: 2 };

/** Ordena sem mexer na lista de entrada. Data ausente vai para o fim nos dois sentidos; o desempate é o vencimento e depois o título. */
export function ordenarTitulos(
  linhas: LinhaDoTitulo[],
  coluna: ColunaDoTitulo,
  sentido: SentidoDaOrdem,
  nomeDaLoja: (id: string | null) => string = () => "",
): LinhaDoTitulo[] {
  const fator = sentido === "asc" ? 1 : -1;
  const texto = (a: string, b: string) => a.localeCompare(b, "pt-BR", { sensitivity: "base", numeric: true });
  const data = (a: string | null, b: string | null) => {
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a < b ? -1 : 1) * fator;
  };
  const cmp = (a: LinhaDoTitulo, b: LinhaDoTitulo): number => {
    switch (coluna) {
      case "documento":
        return texto(a.documento, b.documento) * fator;
      case "emissao":
        return data(a.emissao, b.emissao);
      case "vencimento":
        return data(a.vencimento, b.vencimento);
      case "cliente":
        return texto(a.cliente, b.cliente) * fator;
      case "loja":
        return texto(nomeDaLoja(a.establishment_id), nomeDaLoja(b.establishment_id)) * fator;
      case "valor":
        return (cent(a.valor) - cent(b.valor)) * fator;
      case "recebido":
        return (cent(a.recebido) - cent(b.recebido)) * fator;
      case "aberto":
        return (cent(a.aberto) - cent(b.aberto)) * fator;
      case "situacao":
        return (PESO_DA_SITUACAO[a.situacao] - PESO_DA_SITUACAO[b.situacao]) * fator;
    }
  };
  return [...linhas].sort(
    (a, b) => cmp(a, b) || data(a.vencimento, b.vencimento) * (coluna === "vencimento" ? 0 : 1) || a.entry_id.localeCompare(b.entry_id),
  );
}

export type TituloMarcadoParaReceber = {
  entry_id: string;
  /** Nulo no título de devedor "outro". */
  customer_id: string | null;
  /** O que entra, em reais (o dinheiro, quando há desconto ou encargos). */
  valor: number;
  desconto?: number;
  juros?: number;
  multa?: number;
  outros?: number;
};

/**
 * As linhas do recebimento, UMA por título marcado. O `entry_id` em cada linha é o que faz o dinheiro abater aquele
 * título: sem ele o servidor distribui pela fila do cliente e abate o mais antigo. Por isso a tela monta o corpo aqui,
 * e a suíte prova que toda linha traz o título e o valor dele.
 */
export function montarLinhasDeRecebimento(
  titulos: TituloMarcadoParaReceber[],
  opcoes: {
    method: "dinheiro" | "pix" | "transferencia" | "cheque";
    bank_account_id?: string | null;
    /** Só com `cheque`: os dados do cheque, uma vez para o recebimento (C152). */
    check?: ChequeDaLinha;
    discount_reason?: string;
  },
): LinhaDeRecebimento[] {
  // C152: um cheque só para todos os títulos marcados: a mesma chave em toda linha.
  const checkKey = opcoes.method === "cheque" ? `cheque-${titulos.map((t) => t.entry_id).join("+")}` : null;
  return titulos.map((t) => ({
    entry_id: t.entry_id,
    ...(t.customer_id ? { customer_id: t.customer_id } : {}),
    method: opcoes.method,
    amount: t.valor,
    ...((opcoes.method === "pix" || opcoes.method === "transferencia") && opcoes.bank_account_id ? { bank_account_id: opcoes.bank_account_id } : {}),
    ...(checkKey ? { check: opcoes.check ?? {}, check_key: checkKey } : {}),
    ...((t.desconto ?? 0) > 0 ? { discount: t.desconto, discount_reason: opcoes.discount_reason ?? "" } : {}),
    ...((t.juros ?? 0) > 0 ? { interest: t.juros } : {}),
    ...((t.multa ?? 0) > 0 ? { fine: t.multa } : {}),
    ...((t.outros ?? 0) > 0 ? { other_charges: t.outros } : {}),
  }));
}

/**
 * Quanto do título o recebimento abate, em centavos. O valor da linha é o DINHEIRO entregue: o desconto abate sem
 * entrar dinheiro e os encargos entram sem abater, então o principal é `valor + desconto - encargos`.
 */
export function principalAbatido(
  valorCent: number,
  ajuste: { descontoCent: number; encargosCent: number },
): number {
  return valorCent + ajuste.descontoCent - ajuste.encargosCent;
}

/** O maior valor em dinheiro que o título aceita com esse ajuste, em centavos: aberto - desconto + encargos. */
export function maximoEmDinheiro(abertoCent: number, ajuste: { descontoCent: number; encargosCent: number }): number {
  return abertoCent - ajuste.descontoCent + ajuste.encargosCent;
}

/** Soma em centavos, sem a deriva do ponto flutuante. */
export function somaEmReais(valores: number[]): number {
  return valores.reduce((s, v) => s + cent(v), 0) / 100;
}
