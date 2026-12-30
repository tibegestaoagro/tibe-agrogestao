import type { ContaAPagarView, PagamentoView } from "@/lib/actions/emporio-despesas";
import type { LinhaDoTitulo } from "@/lib/emporio/titulos-a-receber";
import { rotuloComNumero } from "@/lib/emporio/centros";
import { dataCalendario, ehDataCalendario } from "@/lib/dia-calendario";
import { normalizar } from "@/lib/emporio/dinheiro-telas";
import { emOrdem } from "@/lib/emporio/periodo";

/**
 * Q525 e Q526: as contas do A pagar e do A receber em blocos por loja, com subtotal, e as linhas da folha impressa.
 * Puro, sem React e sem servidor: a tela e a folha agrupam pela mesma função, e a suíte prova sem navegador.
 */

export const SEM_LOJA = "Sem loja";

/** O limite que `listarContasAPagarAction` aplica quando a tela não pede outro: a lista cortada nele pode ter mais contas. */
export const LIMITE_PADRAO_DE_CONTAS_A_PAGAR = 200;

/**
 * O período da aba Contas do A pagar. Ao contrário de `periodoDaUrl`, não há padrão: sem `de` e `ate` válidos não há
 * período, e a lista traz todas as pendentes (abrir em Este mês esconderia as vencidas dos meses anteriores).
 */
export function periodoDasContas(sp: { de?: string; ate?: string }): { de: string; ate: string } | null {
  const { de, ate } = sp;
  return ehDataCalendario(de) && ehDataCalendario(ate) ? emOrdem(de, ate) : null;
}

/** O `de` e o `ate` de `listarContasAPagarAction` para o período: os dois dias inteiros, inclusivos (`due_date` é lido em UTC). */
export function vencimentoDoPeriodo(p: { de: string; ate: string } | null): { de?: Date; ate?: Date } {
  return p ? { de: dataCalendario(p.de), ate: new Date(`${p.ate}T23:59:59.999Z`) } : {};
}

/**
 * A busca "Fornecedor ou pessoa" da aba Contas, no critério da aba Pagas ("contém", sem acento nem caixa, no nome de
 * quem recebe): o `supplier_name` da conta é o mesmo nome que a baixa dela mostra. Sem termo, todas.
 */
export function doFornecedorOuPessoa<T extends { supplier_name: string | null }>(contas: T[], quem: string): T[] {
  const termo = normalizar(quem);
  return termo === "" ? contas : contas.filter((c) => normalizar(c.supplier_name ?? "").includes(termo));
}

/**
 * O `?ids=` da folha ("Imprimir marcadas"). Só recorta o que a action já devolveu: id de outro tenant ou inexistente não
 * traz nada. Sem o parâmetro, todas; com ele, mesmo vazio ou sem nenhum que bata, só o que bater.
 */
export function soAsMarcadas<T extends { entry_id: string }>(contas: T[], ids: string | string[] | undefined): T[] {
  if (ids === undefined) return contas;
  const marcadas = new Set([ids].flat().join(",").split(","));
  return contas.filter((c) => marcadas.has(c.entry_id));
}

/** Teto de "Imprimir marcadas": os ids vão no endereço, e a Vercel recusa acima de 14 KB (Q652). */
export const LIMITE_DE_MARCADAS_NA_FOLHA = 500;

export type BlocoDeLoja<T> = {
  /** O id da loja, ou o nome quando só ele se conhece, ou "" na conta sem loja. */
  chave: string;
  nome: string;
  itens: T[];
  /** Em reais, somado em centavos. */
  subtotal: number;
};

const cent = (n: number) => Math.round(n * 100);

/**
 * Os blocos por loja, na ordem do nome (a conta sem loja vai para o fim); dentro de cada bloco, a ordem de entrada.
 * O total geral soma os subtotais em centavos, então bate com a soma das linhas.
 */
export function agruparPorLoja<T>(
  itens: T[],
  lojaDe: (t: T) => { id: string | null; nome: string | null },
  valorDe: (t: T) => number,
): { blocos: BlocoDeLoja<T>[]; total: number } {
  const porChave = new Map<string, { nome: string; itens: T[]; centavos: number }>();
  for (const t of itens) {
    const { id, nome } = lojaDe(t);
    const chave = id ?? nome ?? "";
    const b = porChave.get(chave) ?? { nome: nome ?? (chave ? "Loja" : SEM_LOJA), itens: [], centavos: 0 };
    b.itens.push(t);
    b.centavos += cent(valorDe(t));
    porChave.set(chave, b);
  }
  const blocos = [...porChave.entries()]
    .map(([chave, b]) => ({ chave, nome: b.nome, itens: b.itens, subtotal: b.centavos / 100 }))
    .sort((a, b) => {
      if (a.chave === "" && b.chave !== "") return 1;
      if (b.chave === "" && a.chave !== "") return -1;
      return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base", numeric: true });
    });
  return { blocos, total: blocos.reduce((s, b) => s + cent(b.subtotal), 0) / 100 };
}

// ---------------------------------------------------------------------------
// A folha impressa (Q526)
// ---------------------------------------------------------------------------

export type LinhaImpressa = {
  chave: string;
  conta: string;
  /** A segunda linha da conta: a origem e o fornecedor, ou o cliente. */
  detalhe: string;
  /** AAAA-MM-DD: o vencimento, ou o dia do pagamento na aba Pagas. */
  data: string | null;
  subcentro: string | null;
  situacao: string;
  valor: number;
  loja_id: string | null;
  loja_nome: string | null;
};

export type ListaImpressa = {
  /** Com a loja escolhida no topo, a folha vem num bloco só, sem cabeçalho de loja. */
  agrupada: boolean;
  rotuloDaData: string;
  rotuloDoValor: string;
  blocos: BlocoDeLoja<LinhaImpressa>[];
  total: number;
  quantidade: number;
  /** Teto da leitura ou corte por linha (Q649): pode haver mais contas do que as da folha. */
  cortada: boolean;
  /** Q658: o limite que cortou e o que ele conta. Só valem com `cortada`. */
  limiteDoCorte: number;
  unidadeDoCorte: "linhas" | "contas";
};

export function montarListaImpressa(
  linhas: LinhaImpressa[],
  opcoes: {
    agrupar: boolean;
    rotuloDaData: string;
    rotuloDoValor: string;
    cortada?: boolean;
    limiteDoCorte?: number;
    unidadeDoCorte?: ListaImpressa["unidadeDoCorte"];
  },
): ListaImpressa {
  const lojaDe = (l: LinhaImpressa) => ({ id: l.loja_id, nome: l.loja_nome });
  const g = opcoes.agrupar
    ? agruparPorLoja(linhas, lojaDe, (l) => l.valor)
    : {
        blocos: [{ chave: "", nome: "", itens: linhas, subtotal: linhas.reduce((s, l) => s + cent(l.valor), 0) / 100 }],
        total: linhas.reduce((s, l) => s + cent(l.valor), 0) / 100,
      };
  return {
    agrupada: opcoes.agrupar,
    rotuloDaData: opcoes.rotuloDaData,
    rotuloDoValor: opcoes.rotuloDoValor,
    blocos: g.blocos,
    total: g.total,
    quantidade: linhas.length,
    cortada: opcoes.cortada ?? false,
    limiteDoCorte: opcoes.limiteDoCorte ?? linhas.length,
    unidadeDoCorte: opcoes.unidadeDoCorte ?? "contas",
  };
}

const ORIGEM_ROTULO: Record<ContaAPagarView["origin"], string> = {
  vendeu_pagou: "Vendeu, Pagou",
  despesa_fixa: "Despesa fixa",
  compra: "Compra",
  frete: "Frete de entrega",
  avulsa: "Avulsa",
};

/** As contas em aberto do A pagar: o saldo é o que falta pagar. */
export function linhasDasContasAPagar(contas: ContaAPagarView[], hoje: string): LinhaImpressa[] {
  return contas.map((c) => {
    const vencida = c.due_date !== null && c.due_date.slice(0, 10) < hoje;
    const situacao = [vencida ? "Vencida" : null, c.situation === "parcial" ? "Parcial" : null].filter(Boolean).join(", ");
    return {
      chave: c.entry_id,
      conta: c.name,
      detalhe: [ORIGEM_ROTULO[c.origin], (c.origin === "avulsa" || c.origin === "frete") && c.supplier_name ? c.supplier_name : null]
        .filter(Boolean)
        .join(", "),
      data: c.due_date ? c.due_date.slice(0, 10) : null,
      subcentro: c.cost_center ? rotuloComNumero(c.cost_center) : null,
      situacao: situacao || "Aberta",
      valor: c.open_amount,
      loja_id: c.establishment_id,
      loja_nome: c.establishment_name,
    };
  });
}

/** A aba Pagas: cada baixa do período, com o valor pago (o estorno entra negativo, como na tela). */
export function linhasDasContasPagas(itens: PagamentoView[]): LinhaImpressa[] {
  return itens.map((p) => ({
    chave: p.id,
    conta: p.name,
    detalhe: [ORIGEM_ROTULO[p.origin], p.payee_name].filter(Boolean).join(", "),
    data: p.paid_on.slice(0, 10),
    subcentro: null,
    situacao: p.is_reversal ? "Estorno" : p.reversed ? "Estornada" : "Paga",
    valor: p.amount,
    // A baixa só traz o nome da loja: ele é a chave do bloco.
    loja_id: null,
    loja_nome: p.establishment_name,
  }));
}

/** A vista por título do A receber: o saldo é o que falta receber. */
export function linhasDosTitulosAReceber(linhas: LinhaDoTitulo[], nomeDaLoja: (id: string) => string | null): LinhaImpressa[] {
  return linhas.map((l) => ({
    chave: l.entry_id,
    conta: l.documento,
    detalhe: l.cliente,
    data: l.vencimento,
    subcentro: null,
    situacao: l.situacao === "vencido" ? "Vencido" : l.situacao === "vence_hoje" ? "Vence hoje" : "A vencer",
    valor: l.aberto,
    loja_id: l.establishment_id,
    loja_nome: l.establishment_id ? nomeDaLoja(l.establishment_id) : null,
  }));
}
