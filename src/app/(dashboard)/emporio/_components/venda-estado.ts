"use client";

import { useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/client-api";
import { mascararDocumentoDoEmitente } from "./cheque-campos";
import {
  adquirentesComTaxa,
  datasDasParcelas,
  hojeEmBrasilia,
  REGRA_DIA_UTIL_PADRAO,
  resolverTaxa,
  ROTULO_DA_BANDEIRA,
  type Bandeira,
  type LinhaDeTaxa,
  type RegraDiaUtil,
} from "@/lib/emporio/cartao";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { precoComDesconto, ratearDescontoNosItens } from "@/lib/emporio/desconto";
import type { ClienteEscolhido } from "@/lib/emporio/cliente-escolhido";
import type { OrigemDaVenda } from "@/lib/emporio/frete";
import type { VendaView } from "@/lib/actions/emporio-vendas";

/**
 * O estado e as contas da venda do Meu Empório (F3a), compartilhados pelo
 * balcão (`/emporio/vender`) e pela troca (`/emporio/vendas/[id]`): a troca é
 * uma devolução mais uma venda nova, e a venda nova usa o mesmo formulário.
 *
 * Dinheiro sempre em centavos inteiros: somar float é como o "falta fechar"
 * ganha um centavo fantasma. As regras de arredondamento espelham a action
 * (`prepararVenda`), para o total da tela ser o que o servidor vai gravar.
 */

export type ApresentacaoVenda = { id: string; name: string; base_qty: number; lacrada: boolean; barcode: string | null };
export type ProdutoVenda = {
  id: string;
  name: string;
  /** Também entram na busca do balcão (Q124). */
  brand: string | null;
  manufacturer: string | null;
  internal_code: string | null;
  base_unit: string;
  apresentacoes: ApresentacaoVenda[];
};
/** apresentação -> loja -> preço sugerido. */
export type PrecosVenda = Record<string, Record<string, number>>;

export type LinhaItem = {
  key: number;
  produtoId: string;
  apresentacaoId: string;
  qtd: string;
  /** Desconto da linha em %, como texto do campo (vazio vale zero). O preço não se digita: vem do cadastro (Q327). */
  desconto: string;
  /**
   * Linha que vem da venda editada: mantém o preço e a referência da original, e o servidor a aceita igual
   * mesmo que o cadastro tenha mudado. Trocar a apresentação a faz virar linha nova.
   */
  daOriginal: { preco: number; referencia: number } | null;
};

/** O que a tela precisa do limite de desconto de uma loja: o teto (nulo vale 0%) e se quem vende é gestor dela. */
export type LimiteDaLoja = { max: number | null; gestor: boolean };

/** A autorização do gestor guardada na tela: nunca o PIN, só o que o servidor devolveu. */
export type AutorizacaoGuardada = {
  authorization: string;
  max_pct: number;
  authorizer_name: string;
  expires_at: string;
  /** A autorização vale para uma loja só. */
  loja: string;
};

export type FormaDePagamento =
  | "dinheiro"
  | "pix"
  | "debito"
  | "credito_vista"
  | "credito_parcelado"
  | "cheque"
  | "boleto"
  | "fiado";
export type LinhaPagamento = {
  key: number;
  kind: FormaDePagamento;
  valor: string;
  /** Fiado: "vence em" (opcional). Boleto: o vencimento (obrigatório), AAAA-MM-DD. */
  vencimento: string;
  /** Boleto: o número impresso, opcional. */
  boletoNumero: string;
  /** Cheque: "Em nome de" (Q284). */
  chequeTitular: string;
  /** Falso enquanto o titular é o do cliente da venda: trocar de cliente o acompanha. */
  chequeTitularEditado: boolean;
  /** Crédito parcelado: 2 a 12. */
  parcelas: string;
  chequeNumero: string;
  chequeBanco: string;
  /** Entrega 3 (C22): agência, conta, CPF/CNPJ do emitente (com máscara na tela) e observação. Opcionais no balcão (Q413). */
  chequeAgencia: string;
  chequeConta: string;
  chequeDocumento: string;
  chequeObs: string;
  /** "Bom para", AAAA-MM-DD. */
  chequeBomPara: string;
  /** Cartão: a adquirente escolhida. Vazio com uma só adquirente com taxa na loja: vale a única. */
  adquirenteId: string;
  /** Cartão: a bandeira, sempre escolhida (nenhuma vem marcada). */
  bandeira: Bandeira | "";
  /** PIX: a conta escolhida. Vazio vale a padrão da loja (`contaPixDe`); na edição, a que a venda já tinha. */
  contaPixId: string;
  /** O nome da conta que a venda já tinha, para mostrá-la mesmo fora da lista da loja. */
  contaPixNome: string;
};

/** Uma conta que a loja pode escolher no PIX (`GET /emporio/establishments/[id]/pix-accounts`). */
export type ContaPixDaLoja = {
  id: string;
  name: string;
  bank: string | null;
  beneficiary: string | null;
  document: string | null;
  is_store_default: boolean;
};

/** O que a prévia do balcão usa da configuração da adquirente (Q260, Q263). */
export type ConfigDaAdquirente = {
  id: string;
  business_day_rule: RegraDiaUtil;
  auto_anticipation_enabled: boolean;
  auto_anticipation_pct_month: number | null;
  auto_anticipation_business_days: number;
  auto_anticipation_since: string | null;
};

/** Uma linha de taxa vigente da loja, com o nome da adquirente (a rota devolve os dois). */
export type TaxaDaVenda = LinhaDeTaxa & { acquirer_name: string };

export const FORMAS_DE_CARTAO: string[] = ["debito", "credito_vista", "credito_parcelado"];
export const ehCartao = (kind: string) => FORMAS_DE_CARTAO.includes(kind);

export type CampoDaVenda =
  | "establishment_id"
  | "items"
  | "customer_id"
  | "freight_amount"
  | "origin"
  | "acquirer_id"
  | "order_discount_amount"
  | "discount_authorization"
  | "payments";

export const cent = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const arred3 = (n: number) => Math.round(Number((n * 1000).toPrecision(14))) / 1000;
export const centavosParaCampo = (c: number) => (c / 100).toFixed(2).replace(".", ",");

/** Total do item em centavos, com os mesmos arredondamentos da action. */
export function totalDoItemCent(qtd: number, preco: number): number {
  return cent(arred3(qtd) * (cent(preco) / 100));
}

/** Sem acento e sem caixa: "racao" acha "Ração". */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * A busca do balcão: nome, marca, fabricante e código interno, sem acento.
 * É o mesmo critério de `listarProdutosEmporioAction`; não importa `semAcento`
 * de lá porque aquele módulo arrasta o banco e este é client (`normalizar` faz
 * a mesma conta).
 */
export function produtoCasaBusca(p: ProdutoVenda, termo: string): boolean {
  return (
    [p.name, p.brand, p.manufacturer, p.internal_code].some((campo) => !!campo && normalizar(campo).includes(termo)) ||
    // Digitar parte do código de barras também acha o produto (balcão rápido, Q358).
    p.apresentacoes.some((a) => !!a.barcode && a.barcode.includes(termo))
  );
}

/**
 * A leitura do código de barras (Enter na busca): o produto e a apresentação cujo `barcode` é
 * EXATAMENTE o texto lido. `codigo` já vem de `codigoParaBusca` (12 dígitos viram 13, como o gravado).
 */
export function apresentacaoDoCodigo(
  produtos: ProdutoVenda[],
  codigo: string,
): { produto: ProdutoVenda; apresentacao: ApresentacaoVenda } | null {
  for (const produto of produtos) {
    const apresentacao = produto.apresentacoes.find((a) => a.barcode === codigo);
    if (apresentacao) return { produto, apresentacao };
  }
  return null;
}

const CARTAO_NOME: Record<string, string> = {
  debito: "débito",
  credito_vista: "crédito à vista",
  credito_parcelado: "crédito parcelado",
};

/** Hoje em Brasília, AAAA-MM-DD: o dia que vale para a taxa da venda. */
export const diaDeHoje = () => hojeEmBrasilia().toISOString().slice(0, 10);

const paraIso =(data: string) => new Date(`${data}T12:00:00`).toISOString();

export type CorpoDaVenda = {
  establishment_id: string;
  customer_id: string | null;
  /**
   * O preço não vai: vem do cadastro (Q327). Só a linha da venda editada leva `unit_price` (o original),
   * e só a linha com desconto leva `discount_pct`; nunca os dois no mesmo item.
   */
  items: {
    emporio_product_id: string;
    presentation_id: string;
    quantity: number;
    unit_price?: number;
    discount_pct?: number;
  }[];
  payments: {
    kind: FormaDePagamento;
    amount: number;
    due_date: string | null;
    installments?: number;
    acquirer_id?: string;
    brand?: Bandeira;
    /** PIX: a conta que recebe. Omitida sem conta liberada: o servidor recusa. */
    bank_account_id?: string;
    check?: {
      number?: string;
      bank?: string;
      agency?: string;
      account?: string;
      holder_document?: string;
      notes?: string;
      good_for?: string;
      holder_name: string;
    };
    boleto?: { due_on: string; number?: string };
  }[];
  /** Frete cobrado do cliente (Q244). O balcão manda sempre, zero inclusive (Q326). */
  freight_amount?: number;
  /** De onde veio a venda (Q248). */
  origin?: OrigemDaVenda;
  /**
   * O franqueado e o crédito cobrado a mais por conta dele (Q301). Vão SEMPRE explícitos no balcão
   * (nulo e zero quando não há): sem eles o servidor herda os do orçamento ou da venda antiga.
   */
  franchisee_id?: string | null;
  franchisee_credit?: number;
  /** Q329: desconto no total, em R$. Só o balcão e o orçamento o têm (a troca não). */
  order_discount_amount?: number;
  /** A autorização do gestor (PIN), só quando há uma valendo. */
  discount_authorization?: string;
};

/**
 * Entrega 4: o orçamento posto no carrinho para faturar, por apresentação, com
 * as contas do servidor. `referencia` (`preco_de_referencia`) faz o papel do
 * preço sugerido enquanto ele está carregado, e o desconto da tela é medido
 * contra ela, como na action; `vale` (`preco_que_vale`) é o preço da linha.
 * Apresentação sem preço que valha fica fora dos dois, e o item entra sem preço.
 */
export type CargaDoOrcamento = {
  referencia: Record<string, number>;
  vale: Record<string, number>;
  /** Verdadeiro quando `vale` é o preço de hoje na loja (orçamento refeito): a tela não o chama de "do orçamento". */
  deHoje?: boolean;
  itens: { produtoId: string; apresentacaoId: string; qtd: string }[];
  /** O cliente do orçamento (só `id`, `name`, `phone` e `document`; o resto nulo), ou nulo sem cliente. */
  cliente: ClienteEscolhido | null;
  /** O franqueado do orçamento ("" sem ele) e o crédito, como texto do campo de dinheiro. */
  franqueadoId: string;
  credito: string;
  /** Q326: o frete do orçamento, como texto do campo de dinheiro ("" sem frete). */
  frete: string;
  /** Q329: o desconto no total do orçamento, como texto do campo de dinheiro ("" sem desconto). */
  descontoTotal: string;
};

/** Os itens do orçamento como linhas do carrinho: o preço que vale vem de `orc`, na conta de `linhas`. */
function linhasDaCarga(carga: CargaDoOrcamento, chave: (n: number) => number): LinhaItem[] {
  return carga.itens.map((i, n) => ({
    key: chave(n),
    produtoId: i.produtoId,
    apresentacaoId: i.apresentacaoId,
    qtd: i.qtd,
    desconto: "",
    daOriginal: null,
  }));
}

/** O estado com que o balcão abre a edição de uma venda (Q249): tudo o que a venda tem, menos as chaves das linhas. */
export type InicialDaVenda = {
  itens: Omit<LinhaItem, "key">[];
  pagamentos: Omit<LinhaPagamento, "key">[];
  frete: string;
  origem: OrigemDaVenda;
  cliente: ClienteEscolhido | null;
  franqueadoId: string;
  credito: string;
  /** Q329: o desconto no total da venda original, como texto do campo de dinheiro. */
  descontoTotal: string;
};

/**
 * A venda gravada como estado do balcão. O item cuja apresentação já não está no
 * catálogo carregado fica de fora (e é contado em `ausentes`): o servidor
 * recusaria a venda com um item que não pode ser vendido, e quem edita o
 * acrescenta de novo. A linha leva o preço e a referência da original (`daOriginal`),
 * para trocar de loja ou o cadastro mudar não reescrever o que foi cobrado.
 */
export function inicialDaVenda(
  venda: VendaView,
  produtos: ProdutoVenda[],
  cliente: ClienteEscolhido | null,
): { inicial: InicialDaVenda; ausentes: number } {
  const existe = (produtoId: string, apresentacaoId: string) =>
    !!produtos.find((p) => p.id === produtoId)?.apresentacoes.some((a) => a.id === apresentacaoId);
  const presentes = venda.items.filter((i) => existe(i.emporio_product_id, i.presentation_id));
  return {
    ausentes: venda.items.length - presentes.length,
    inicial: {
      itens: presentes.map((i) => ({
        produtoId: i.emporio_product_id,
        apresentacaoId: i.presentation_id,
        qtd: String(i.quantity).replace(".", ","),
        desconto: "",
        daOriginal: { preco: i.unit_price, referencia: i.suggested_price ?? i.unit_price },
      })),
      pagamentos: venda.payments.map((p) => ({
        kind: p.kind as FormaDePagamento,
        valor: centavosParaCampo(cent(p.amount)),
        vencimento: p.boleto ? p.boleto.due_on.slice(0, 10) : p.due_date ? p.due_date.slice(0, 10) : "",
        boletoNumero: p.boleto?.number ?? "",
        parcelas: String(p.installments ?? 2),
        chequeNumero: p.check?.number ?? "",
        chequeBanco: p.check?.bank ?? "",
        chequeAgencia: p.check?.agency ?? "",
        chequeConta: p.check?.account ?? "",
        chequeDocumento: mascararDocumentoDoEmitente(p.check?.holder_document ?? ""),
        chequeObs: p.check?.notes ?? "",
        chequeBomPara: p.check?.good_for ? p.check.good_for.slice(0, 10) : "",
        chequeTitular: p.check?.holder_name ?? "",
        chequeTitularEditado: !!p.check && p.check.holder_name !== cliente?.name,
        // O pagamento antigo sem adquirente e bandeira vem vazio: quem edita escolhe de novo.
        adquirenteId: p.acquirer_id ?? "",
        bandeira: (p.brand && p.brand !== "qualquer" ? p.brand : "") as Bandeira | "",
        contaPixId: p.kind === "pix" ? (p.bank_account_id ?? "") : "",
        contaPixNome: p.kind === "pix" ? (p.bank_account_name ?? "") : "",
      })),
      frete: venda.freight_amount > 0 ? centavosParaCampo(cent(venda.freight_amount)) : "",
      origem: venda.origin,
      cliente,
      franqueadoId: venda.franchisee_credit > 0 ? (venda.franchisee_id ?? "") : "",
      credito: venda.franchisee_credit > 0 ? centavosParaCampo(cent(venda.franchisee_credit)) : "",
      descontoTotal: venda.order_discount_amount > 0 ? centavosParaCampo(cent(venda.order_discount_amount)) : "",
    },
  };
}

/**
 * Os campos do franqueado ficam fora de `CampoDaVenda`: a troca usa o mesmo estado e não os tem, e o
 * `ORDEM` dela não os aceitaria. Só o balcão os lê (`novosDaFranquia`) e os junta aos demais.
 */
export type CampoDaFranquia = "franchisee_id" | "franchisee_credit";

export type Montagem = {
  novos: Partial<Record<CampoDaVenda, string>>;
  /** As recusas locais do franqueado e do crédito, vazias fora do balcão. */
  novosDaFranquia: Partial<Record<CampoDaFranquia, string>>;
  corpo: CorpoDaVenda | null;
  /** Muda quando qualquer coisa da venda muda: é o que decide se a chave de operação é reaproveitada. */
  assinatura: string;
};

export function useVenda({
  produtos,
  precos,
  lojaInicial,
  clienteInicial = null,
  abatimentoCent = 0,
  cargaInicial = null,
  inicial = null,
  diaDaVenda,
  comFranquia = false,
  comDescontoNoTotal = false,
  limites = {},
}: {
  /** Q329: o balcão e o orçamento têm o desconto no total; a troca não (o servidor o ignora nela). */
  comDescontoNoTotal?: boolean;
  /** O limite de desconto e o papel de quem vende, por loja (resolvidos no servidor, descem por prop). */
  limites?: Record<string, LimiteDaLoja>;
  /** O balcão tem os campos do franqueado: o corpo leva os dois explícitos (ver `CorpoDaVenda`). */
  comFranquia?: boolean;
  /** A venda que o balcão abre para editar (`/emporio/vender?editar=<id>`). */
  inicial?: InicialDaVenda | null;
  /** O orçamento que o balcão abre carregado (`/emporio/vender?orcamento=<id>`). */
  cargaInicial?: CargaDoOrcamento | null;
  produtos: ProdutoVenda[];
  precos: PrecosVenda;
  lojaInicial: string;
  /** A troca abre com o cliente da venda de origem; venda e orçamento, sem cliente. */
  clienteInicial?: ClienteEscolhido | null;
  /** Valor da troca que já paga parte da venda. */
  abatimentoCent?: number;
  /**
   * O dia (AAAA-MM-DD, Brasília) em que a taxa é resolvida. Na edição é o dia da
   * venda antiga (o servidor resolve em `sold_at`, decisão 1); sem ele, hoje.
   */
  diaDaVenda?: string;
}) {
  const diaDaTaxa = diaDaVenda ?? diaDeHoje();
  const contador = useRef(0);
  const proximo = () => {
    contador.current += 1;
    return contador.current;
  };

  const [loja, setLojaEstado] = useState(lojaInicial);
  // Os itens do orçamento inicial ganham chaves negativas: o contador só dá positivas.
  const [itens, setItens] = useState<LinhaItem[]>(() =>
    cargaInicial
      ? linhasDaCarga(cargaInicial, (n) => -(n + 1))
      : (inicial?.itens ?? []).map((i, n) => ({ ...i, key: -(n + 1) })),
  );
  const [pagamentos, setPagamentos] = useState<LinhaPagamento[]>(() =>
    (inicial?.pagamentos ?? []).map((p, n) => ({ ...p, key: -(n + 1) })),
  );
  // O frete é o texto digitado no campo de dinheiro; vazio vale zero.
  const [frete, setFrete] = useState(cargaInicial?.frete ?? inicial?.frete ?? "");
  const [origem, setOrigem] = useState<OrigemDaVenda>(inicial?.origem ?? "balcao");
  // O franqueado e o crédito dele (Q301): o crédito é o texto digitado, e vazio vale zero.
  const [franqueadoId, setFranqueadoEstado] = useState(cargaInicial?.franqueadoId ?? inicial?.franqueadoId ?? "");
  const [credito, setCredito] = useState(cargaInicial?.credito ?? inicial?.credito ?? "");
  // Q329: o desconto no total é o texto digitado no campo de dinheiro; vazio vale zero.
  const [descontoTotal, setDescontoTotal] = useState(cargaInicial?.descontoTotal ?? inicial?.descontoTotal ?? "");
  // Q331: a autorização do gestor (PIN). `agora` só anda quando ela vence, para a tela a soltar na hora.
  const [autorizacao, setAutorizacao] = useState<AutorizacaoGuardada | null>(null);
  const [pedidoAberto, setPedidoAberto] = useState(false);
  const [agora, setAgora] = useState(() => Date.now());
  const venceEm = autorizacao ? Date.parse(autorizacao.expires_at) : null;
  useEffect(() => {
    if (venceEm === null) return;
    const espera = Math.max(0, venceEm - Date.now());
    const t = setTimeout(() => setAgora(Date.now()), Math.min(espera + 50, 2_000_000_000));
    return () => clearTimeout(t);
  }, [venceEm]);
  /** Escolher "Nenhum" zera o crédito: crédito sem franqueado não existe. */
  function setFranqueado(id: string) {
    setFranqueadoEstado(id);
    if (id === "") setCredito("");
  }
  // O Consumidor final é `cliente.fixed`: não serve para fiado nem cheque.
  const [cliente, setClienteEstado] = useState<ClienteEscolhido | null>(
    cargaInicial ? cargaInicial.cliente : (inicial?.cliente ?? clienteInicial),
  );
  /** Trocar o cliente leva junto o "Em nome de" dos cheques que ninguém editou à mão. */
  function setCliente(novo: ClienteEscolhido | null) {
    setClienteEstado(novo);
    setPagamentos((lista) =>
      lista.map((p) => (p.kind === "cheque" && !p.chequeTitularEditado ? { ...p, chequeTitular: novo?.name ?? "" } : p)),
    );
  }
  const [orc, setOrc] = useState<Pick<CargaDoOrcamento, "referencia" | "vale" | "deHoje"> | null>(
    cargaInicial ? { referencia: cargaInicial.referencia, vale: cargaInicial.vale, deHoje: cargaInicial.deHoje } : null,
  );

  const precoDaLoja = (apresentacaoId: string, lojaId: string): number | null =>
    precos[apresentacaoId]?.[lojaId] ?? null;

  /** Com orçamento carregado, a referência dele vale como o sugerido (a mesma conta do servidor). */
  const sugerido = (apresentacaoId: string, lojaId: string): number | null =>
    orc?.referencia[apresentacaoId] ?? precoDaLoja(apresentacaoId, lojaId);

  /** O preço da linha (Q327): o que vale no orçamento carregado, senão o do cadastro na loja. Nulo é "sem preço". */
  const precoQueVale = (apresentacaoId: string): number | null =>
    orc?.vale[apresentacaoId] ?? precoDaLoja(apresentacaoId, loja);

  /** Sem loja escolhida ainda não há como saber o preço: a apresentação vale até a loja ser escolhida. */
  const temPreco = (apresentacaoId: string): boolean => loja === "" || precoQueVale(apresentacaoId) !== null;

  /** Trocar de loja tira o orçamento carregado (o preço dele só vale na loja dele) e a autorização (é de uma loja). */
  function setLoja(nova: string) {
    setLojaEstado(nova);
    setOrc(null);
    setAutorizacao(null);
    // A conta do PIX é da loja: trocar de loja volta à padrão da nova. A que veio da venda em edição
    // (tem nome) fica: o servidor mantém a loja da venda e aceita essa conta (Q315).
    setPagamentos((lista) =>
      lista.map((p) => (p.contaPixId && !p.contaPixNome ? { ...p, contaPixId: "", contaPixNome: "" } : p)),
    );
  }

  /** Põe o orçamento no carrinho: os itens dele no lugar dos que havia, o cliente dele, sem pagamento. */
  function carregarOrcamento(carga: CargaDoOrcamento) {
    setOrc({ referencia: carga.referencia, vale: carga.vale, deHoje: carga.deHoje });
    setItens(linhasDaCarga(carga, proximo));
    setPagamentos([]);
    setCliente(carga.cliente);
    setFranqueadoEstado(carga.franqueadoId);
    setCredito(carga.credito);
    setFrete(carga.frete);
    setDescontoTotal(carga.descontoTotal);
  }

  /** Tira o orçamento: o carrinho fica, e os preços voltam ao cadastro da loja (a linha lê o preço na hora). */
  function soltarOrcamento() {
    setOrc(null);
  }

  /** A menor apresentação com preço na loja primeiro: no balcão se vende o pacote pequeno mais vezes. */
  function apresentacaoPadrao(p: ProdutoVenda): ApresentacaoVenda | null {
    const candidatas = p.apresentacoes.filter((a) => temPreco(a.id));
    return [...candidatas].sort((a, b) => a.base_qty - b.base_qty)[0] ?? null;
  }

  /** Falso quando nenhuma apresentação do produto tem preço na loja: não entra no carrinho (Q328). */
  function adicionarProduto(p: ProdutoVenda, escolhida?: ApresentacaoVenda): boolean {
    if (p.apresentacoes.length === 0) return false;
    // A leitura do código entra na apresentação lida, não na padrão; sem preço na loja, não entra.
    const ap = escolhida ? (temPreco(escolhida.id) ? escolhida : null) : apresentacaoPadrao(p);
    if (!ap) return false;
    setItens((lista) => {
      const mesmo = lista.find((i) => i.produtoId === p.id && i.apresentacaoId === ap.id);
      if (mesmo) {
        const q = lerNumeroBr(mesmo.qtd);
        return lista.map((i) =>
          i.key === mesmo.key ? { ...i, qtd: String(((q === null ? 0 : q) + 1)).replace(".", ",") } : i,
        );
      }
      return [
        ...lista,
        { key: proximo(), produtoId: p.id, apresentacaoId: ap.id, qtd: "1", desconto: "", daOriginal: null },
      ];
    });
    return true;
  }

  function atualizarItem(key: number, parte: Partial<LinhaItem>) {
    setItens((lista) =>
      lista.map((i) => {
        if (i.key !== key) return i;
        const novo = { ...i, ...parte };
        // Outra apresentação é outra linha: o preço da original não vale mais (o do cadastro entra no lugar).
        if (parte.apresentacaoId && parte.apresentacaoId !== i.apresentacaoId) novo.daOriginal = null;
        return novo;
      }),
    );
  }

  function removerItem(key: number) {
    setItens((lista) => lista.filter((i) => i.key !== key));
  }

  // ----- contas -----
  const linhas = itens.map((i) => {
    const produto = produtos.find((p) => p.id === i.produtoId) ?? null;
    const apresentacao = produto?.apresentacoes.find((a) => a.id === i.apresentacaoId) ?? null;
    const q = lerNumeroBr(i.qtd);
    // O desconto da linha (0 a 100): vazio vale zero, texto ilegível ou fora da faixa reprova a linha.
    const pctLido = i.desconto.trim() === "" ? 0 : lerNumeroBr(i.desconto);
    const pctValido = pctLido !== null && pctLido >= 0 && pctLido <= 100;
    const pct = pctValido ? pctLido : 0;
    const original = i.daOriginal;
    // O preço vem do cadastro (Q327), nunca digitado; a linha da venda editada mantém o da original.
    const piso = original ? original.preco : precoQueVale(i.apresentacaoId);
    const sug = original ? original.referencia : (sugerido(i.apresentacaoId, loja) ?? piso);
    const unitCent = piso === null ? null : original || pct <= 0 ? cent(piso) : precoComDesconto(cent(piso), pct);
    const semPreco = piso === null;
    const valida = q !== null && q > 0 && unitCent !== null && pctValido;
    const total = valida ? totalDoItemCent(q, unitCent / 100) : 0;
    const refCent = sug === null ? null : cent(sug);
    // Desconto (Q85): só o que fica abaixo da referência.
    const desconto =
      valida && refCent !== null && unitCent < refCent ? Math.round(arred3(q) * (refCent - unitCent)) : 0;
    const baseDoItem = valida && refCent !== null ? Math.round(arred3(q) * refCent) : 0;
    // O preço que o orçamento garante nesta linha (nulo fora dele).
    const doOrcamento = orc?.deHoje ? null : (orc?.vale[i.apresentacaoId] ?? null);
    return {
      linha: i,
      produto,
      apresentacao,
      q,
      pct,
      pctValido,
      /** O preço unitário com o desconto da linha, em centavos; nulo sem preço. */
      unitCent,
      /** O preço de cadastro da linha (antes do desconto da linha), em R$; nulo sem preço. */
      preco: piso,
      semPreco,
      sugerido: sug,
      doOrcamento,
      valida,
      totalCent: total,
      descontoCent: desconto,
      baseCent: baseDoItem,
    };
  });

  // Q329: o desconto no total, em R$, de 0 até o valor dos itens (a tela recusa o que passa).
  const somaItensCent = linhas.reduce((s, l) => s + l.totalCent, 0);
  const descontoTotalLido = lerNumeroBr(descontoTotal);
  const descontoTotalDigitadoCent = !comDescontoNoTotal || descontoTotalLido === null || descontoTotalLido <= 0 ? 0 : cent(descontoTotalLido);
  const descontoTotalIlegivel = comDescontoNoTotal && descontoTotal.trim() !== "" && (descontoTotalLido === null || descontoTotalLido < 0);
  const descontoTotalExcede = descontoTotalDigitadoCent > somaItensCent;
  const descontoNoTotalCent = descontoTotalExcede ? 0 : descontoTotalDigitadoCent;
  // As partes que o servidor vai gravar em cada linha: a soma fecha o desconto, e a linha de brinde fica com 0.
  const partesDoDesconto = ratearDescontoNosItens(
    linhas.map((l) => l.totalCent),
    descontoNoTotalCent,
  );
  const totalCent = linhas.reduce((s, l, n) => s + l.totalCent - partesDoDesconto[n], 0);
  const descontoDasLinhasCent = linhas.reduce((s, l) => s + l.descontoCent, 0);
  const descontoCent = descontoDasLinhasCent + descontoNoTotalCent;
  const baseCent = linhas.reduce((s, l) => s + l.baseCent, 0);
  const descontoPct = baseCent > 0 ? (descontoCent / baseCent) * 100 : 0;
  // O % que se pede ao gestor: arredondado PARA CIMA em 2 casas, porque o servidor compara o teto da
  // autorização com o % arredondado dele.
  const pctParaAutorizar = Math.ceil(Number((descontoPct * 100).toFixed(6))) / 100;
  const limiteDaLoja = limites[loja] ?? null;
  const limitePct = limiteDaLoja?.max ?? 0;
  const ehGestorDaLoja = limiteDaLoja?.gestor ?? false;
  const acimaDoLimite = descontoCent > 0 && descontoPct > limitePct + 1e-9;
  // A autorização vale para esta loja, até o % que o gestor liberou e antes de vencer.
  const autorizacaoValida =
    autorizacao &&
    autorizacao.loja === loja &&
    agora < Date.parse(autorizacao.expires_at) &&
    pctParaAutorizar <= autorizacao.max_pct + 1e-9
      ? autorizacao
      : null;
  const precisaDeAutorizacao = acimaDoLimite && !ehGestorDaLoja && !autorizacaoValida;
  const freteLido = lerNumeroBr(frete);
  const freteCent = freteLido === null || freteLido <= 0 ? 0 : cent(freteLido);
  const creditoLido = lerNumeroBr(credito);
  const creditoDigitadoCent = creditoLido === null || creditoLido <= 0 ? 0 : cent(creditoLido);
  // Sem franqueado escolhido o crédito não vale (o servidor também o ignora): a tela não o soma.
  const creditoCent = franqueadoId === "" ? 0 : creditoDigitadoCent;
  // O frete e o crédito do franqueado são cobrados além dos itens: o cliente paga itens mais frete mais crédito.
  const aPagarCent = Math.max(0, totalCent + freteCent + creditoCent - abatimentoCent);

  // As linhas de taxa vigentes da loja escolhida (hoje, em Brasília): recarregam ao trocar de loja.
  const [taxas, setTaxas] = useState<{ lojaId: string; linhas: TaxaDaVenda[] } | null>(null);
  useEffect(() => {
    if (!loja) return;
    let vivo = true;
    void apiGet<TaxaDaVenda[]>(
      `/api/v1/emporio/card-fee-rates?establishment_id=${encodeURIComponent(loja)}&vigentes_em=${diaDaTaxa}`,
    ).then((res) => {
      if (vivo && res.ok) setTaxas({ lojaId: loja, linhas: res.data });
    });
    return () => {
      vivo = false;
    };
  }, [loja, diaDaTaxa]);
  // A configuração das adquirentes (regra de dia útil, antecipação automática): uma vez só.
  const [configs, setConfigs] = useState<ConfigDaAdquirente[]>([]);
  useEffect(() => {
    let vivo = true;
    void apiGet<ConfigDaAdquirente[]>("/api/v1/emporio/card-acquirers").then((res) => {
      if (vivo && res.ok) setConfigs(res.data);
    });
    return () => {
      vivo = false;
    };
  }, []);
  // As contas do PIX que a loja escolhida aceita (a padrão primeiro): recarregam ao trocar de loja.
  const [contas, setContas] = useState<{ lojaId: string; lista: ContaPixDaLoja[] } | null>(null);
  useEffect(() => {
    if (!loja) return;
    let vivo = true;
    void apiGet<ContaPixDaLoja[]>(`/api/v1/emporio/establishments/${encodeURIComponent(loja)}/pix-accounts`).then((res) => {
      if (vivo && res.ok) setContas({ lojaId: loja, lista: res.data });
    });
    return () => {
      vivo = false;
    };
  }, [loja]);
  const contasPix = contas && contas.lojaId === loja ? contas.lista : null;
  const contasPixCarregadas = contasPix !== null;

  /** A conta do PIX que vale: a escolhida, senão a padrão da loja, senão a primeira. Vazio sem conta liberada. */
  function contaPixDe(p: LinhaPagamento): string {
    if (p.contaPixId) return p.contaPixId;
    if (!contasPix) return "";
    // Q314: só vem marcada a padrão da loja, ou a única liberada. Com várias e sem padrão, o caixa escolhe:
    // marcar a primeira poria o PIX num CNPJ que ninguém escolheu.
    const padrao = contasPix.find((c) => c.is_store_default) ?? (contasPix.length === 1 ? contasPix[0] : undefined);
    return padrao?.id ?? "";
  }

  /** As opções do select: a lista da loja, mais a conta que a venda editada já tinha, se estiver fora dela. */
  function opcoesDeContaPix(p: LinhaPagamento): ContaPixDaLoja[] {
    const lista = contasPix ?? [];
    if (p.contaPixId && !lista.some((c) => c.id === p.contaPixId)) {
      return [
        ...lista,
        { id: p.contaPixId, name: p.contaPixNome || "Conta da venda", bank: null, beneficiary: null, document: null, is_store_default: false },
      ];
    }
    return lista;
  }

  const linhasDaLoja = taxas && taxas.lojaId === loja ? taxas.linhas : null;
  const taxasCarregadas = linhasDaLoja !== null;
  const adquirentes = linhasDaLoja
    ? adquirentesComTaxa(linhasDaLoja, diaDaTaxa).map((id) => ({
        id,
        name: linhasDaLoja.find((l) => l.acquirer_id === id)?.acquirer_name ?? "",
      }))
    : [];

  const somaPagamentos = pagamentos.reduce((s, p) => {
    const n = lerNumeroBr(p.valor);
    return s + (n === null || n <= 0 ? 0 : cent(n));
  }, 0);
  const faltaCent = Math.max(0, aPagarCent - somaPagamentos);
  const trocoCent = Math.max(0, somaPagamentos - aPagarCent);

  function adicionarPagamento(kind: FormaDePagamento) {
    setPagamentos((lista) => {
      if (kind === "fiado" && lista.some((p) => p.kind === "fiado")) return lista;
      return [
        ...lista,
        {
          key: proximo(),
          kind,
          valor: faltaCent > 0 ? centavosParaCampo(faltaCent) : "",
          vencimento: "",
          boletoNumero: "",
          parcelas: "2",
          chequeNumero: "",
          chequeBanco: "",
          chequeAgencia: "",
          chequeConta: "",
          chequeDocumento: "",
          chequeObs: "",
          chequeBomPara: "",
          chequeTitular: kind === "cheque" ? (cliente?.name ?? "") : "",
          chequeTitularEditado: false,
          adquirenteId: "",
          bandeira: "",
          contaPixId: "",
          contaPixNome: "",
        },
      ];
    });
  }

  /**
   * A adquirente que vale para o pagamento: a escolhida, ou a única com taxa na
   * loja. Vazio quando há mais de uma e nenhuma foi escolhida.
   */
  function adquirenteDe(p: LinhaPagamento): string {
    // A adquirente do pagamento antigo fica, mesmo sem linha vigente no dia: trocar em silêncio
    // mudaria a taxa sem a pessoa ver. A prévia avisa e ela escolhe outra.
    if (p.adquirenteId) return p.adquirenteId;
    return adquirentes.length === 1 ? adquirentes[0].id : "";
  }

  /** O que o cartão rende, com a mesma conta do servidor. `null` sem bandeira, sem adquirente ou sem linha. */
  function taxaDe(
    p: LinhaPagamento,
  ): { linha: TaxaDaVenda; parcelas: number; primeira: Date; datas: Date[]; config: ConfigDaAdquirente | null; dia: string } | null {
    if (!linhasDaLoja || p.bandeira === "") return null;
    const acquirer_id = adquirenteDe(p);
    if (!acquirer_id) return null;
    const parcelas = p.kind === "credito_parcelado" ? Number(p.parcelas) || 2 : 1;
    const linha = resolverTaxa(linhasDaLoja, {
      acquirer_id,
      brand: p.bandeira,
      kind: p.kind as LinhaDeTaxa["kind"],
      installments: parcelas,
      dia: diaDaTaxa,
    }) as TaxaDaVenda | null;
    if (!linha) return null;
    const config = configs.find((c) => c.id === acquirer_id) ?? null;
    const datas = datasDasParcelas(
      new Date(`${diaDaTaxa}T12:00:00Z`),
      linha.days,
      parcelas,
      config?.business_day_rule ?? REGRA_DIA_UTIL_PADRAO,
    );
    return { linha, parcelas, primeira: datas[0], datas, config, dia: diaDaTaxa };
  }

  /** Há cartão sem bandeira, sem adquirente ou sem taxa para a combinação: a venda não fecha. */
  const cartaoIncompleto = taxasCarregadas && pagamentos.some((p) => ehCartao(p.kind) && taxaDe(p) === null);

  function atualizarPagamento(key: number, parte: Partial<LinhaPagamento>) {
    setPagamentos((lista) => lista.map((p) => (p.key === key ? { ...p, ...parte } : p)));
  }

  function removerPagamento(key: number) {
    setPagamentos((lista) => lista.filter((p) => p.key !== key));
  }

  function reiniciar() {
    setItens([]);
    setPagamentos([]);
    setCliente(clienteInicial);
    setOrc(null);
    setFrete("");
    setOrigem("balcao");
    setFranqueadoEstado("");
    setCredito("");
    setDescontoTotal("");
    setAutorizacao(null);
  }

  function itensDaApi(): CorpoDaVenda["items"] {
    return linhas.map((l) => ({
      emporio_product_id: l.linha.produtoId,
      presentation_id: l.linha.apresentacaoId,
      quantity: l.q ?? 0,
      // O preço é do cadastro: só a linha da venda editada leva o original, e só a linha com desconto leva o %.
      ...(l.linha.daOriginal ? { unit_price: l.linha.daOriginal.preco } : l.pct > 0 ? { discount_pct: l.pct } : {}),
    }));
  }

  /** Os campos de desconto do corpo: o total (balcão e orçamento) e a autorização, só quando há uma valendo. */
  function descontoDaApi(): Pick<CorpoDaVenda, "order_discount_amount" | "discount_authorization"> {
    return {
      ...(comDescontoNoTotal ? { order_discount_amount: descontoNoTotalCent / 100 } : {}),
      ...(autorizacaoValida ? { discount_authorization: autorizacaoValida.authorization } : {}),
    };
  }

  /**
   * Valida e monta o corpo da API. `exigeLoja` é falso na troca, em que a loja é a da venda de origem.
   * `orcamento` (entrega 4): sem pagamento, e o cliente tem de ser de verdade (o servidor confere o cadastro).
   */
  function montar(exigeLoja: boolean, { orcamento = false }: { orcamento?: boolean } = {}): Montagem {
    const novos: Partial<Record<CampoDaVenda, string>> = {};
    const novosFranquia: Partial<Record<CampoDaFranquia, string>> = {};
    if (exigeLoja && !loja) novos.establishment_id = "Escolha a loja que está vendendo.";

    if (linhas.length === 0) {
      novos.items = orcamento ? "Inclua ao menos um produto no orçamento." : "Inclua ao menos um produto na venda.";
    } else {
      // A mesma frase do servidor (Q328): sem preço no cadastro da loja a venda não segue. Sem loja escolhida a
      // recusa é a da loja, e o preço ainda não se sabe.
      const semPreco = loja !== "" ? linhas.find((l) => l.semPreco) : undefined;
      const pctRuim = linhas.find((l) => !l.pctValido);
      if (semPreco) {
        novos.items = `Cadastre o preço de ${semPreco.produto?.name ?? "um produto"} (${semPreco.apresentacao?.name ?? "apresentação"}) nesta loja antes de vender.`;
      } else if (pctRuim) {
        novos.items = `O desconto de "${pctRuim.produto?.name ?? "um item"}" deve ficar entre 0% e 100%.`;
      } else if (linhas.some((l) => l.q === null || l.q <= 0)) {
        novos.items = "Cada item precisa de quantidade maior que zero.";
      } else if (loja !== "" && totalCent <= 0) {
        // Q334: um brinde acompanha uma venda. A mesma frase do servidor.
        novos.items = "Um brinde acompanha uma venda: inclua ao menos um produto pago.";
      }
    }
    if (comDescontoNoTotal) {
      if (descontoTotalIlegivel) novos.order_discount_amount = "Informe o desconto no total em reais, zero ou mais.";
      else if (descontoTotalExcede) novos.order_discount_amount = "O desconto no total não pode passar do valor dos itens.";
    }

    const temFiado = pagamentos.some((p) => p.kind === "fiado");
    const temCheque = pagamentos.some((p) => p.kind === "cheque");
    const temBoleto = pagamentos.some((p) => p.kind === "boleto");
    const ehConsumidorFinal = cliente?.fixed === true;
    // O crédito do franqueado: texto ilegível ou negativo, ou crédito sem franqueado, fica embaixo do campo certo.
    if (comFranquia) {
      if (credito.trim() !== "" && (creditoLido === null || creditoLido < 0)) {
        novosFranquia.franchisee_credit = "Informe o crédito do franqueado em reais, zero ou mais.";
      } else if (creditoDigitadoCent > 0 && franqueadoId === "") {
        novosFranquia.franchisee_id = "Escolha o franqueado do crédito.";
      }
    }
    const franquiaDaApi: Pick<CorpoDaVenda, "franchisee_id" | "franchisee_credit"> = comFranquia
      ? {
          franchisee_id: creditoCent > 0 ? franqueadoId : null,
          franchisee_credit: creditoCent / 100,
        }
      : {};
    if (orcamento) {
      // A mesma frase do servidor (`QUOTE_CUSTOMER_REQUIRED`). O Consumidor final serve;
      // o cadastro incompleto é o servidor que recusa (`QUOTE_CUSTOMER_INCOMPLETE`).
      if (!cliente) {
        novos.customer_id = "Escolha o cliente do orçamento. Quem não quer se identificar entra como Consumidor final.";
      }
      if (frete.trim() !== "" && (freteLido === null || freteLido < 0)) {
        novos.freight_amount = "Informe o frete em reais, zero ou mais.";
      }
      return {
        novos,
        novosDaFranquia: novosFranquia,
        corpo:
          Object.keys(novos).length > 0 || Object.keys(novosFranquia).length > 0 || !cliente
            ? null
            : {
                establishment_id: loja,
                customer_id: cliente.id,
                items: itensDaApi(),
                payments: [],
                // Q326: sempre explícito no orçamento, para editar e zerar o frete.
                freight_amount: freteCent / 100,
                ...franquiaDaApi,
                ...descontoDaApi(),
              },
        assinatura: JSON.stringify([
          "orcamento",
          loja,
          cliente?.id ?? null,
          itensDaApi(),
          franquiaDaApi,
          freteCent,
          descontoDaApi(),
        ]),
      };
    }
    // Texto preenchido e ilegível ou negativo: a recusa fica embaixo do campo do frete.
    if (frete.trim() !== "" && (freteLido === null || freteLido < 0)) {
      novos.freight_amount = "Informe o frete em reais, zero ou mais.";
    }
    if (!cliente) novos.customer_id = "Escolha o cliente da venda.";
    else if (temFiado && ehConsumidorFinal) novos.customer_id = "Fiado precisa do cliente de verdade, não do Consumidor final.";
    else if (temCheque && ehConsumidorFinal) novos.customer_id = "Cheque precisa do cliente de verdade, não do Consumidor final.";
    else if (temBoleto && ehConsumidorFinal) novos.customer_id = "Boleto precisa do cliente de verdade, não do Consumidor final.";

    const pagamentosApi: CorpoDaVenda["payments"] = [];
    const ilegivel = pagamentos.some((p) => {
      const n = lerNumeroBr(p.valor);
      return n === null || n <= 0;
    });
    // Com as taxas da loja carregadas, a conferência é daqui; sem elas (leitura falhou) fica com o servidor.
    const cartoes = taxasCarregadas && loja ? pagamentos.filter((p) => ehCartao(p.kind)) : [];
    const semAdquirente = cartoes.find((p) => adquirenteDe(p) === "") && adquirentes.length > 1;
    if (semAdquirente) novos.acquirer_id = "Escolha a adquirente do cartão.";
    const semBandeira = cartoes.find((p) => p.bandeira === "");
    const semTaxa = cartoes.find((p) => p.bandeira !== "" && adquirenteDe(p) !== "" && taxaDe(p) === null);
    const chequeSemTitular = pagamentos.some((p) => p.kind === "cheque" && !p.chequeTitular.trim());
    const boletoSemVencimento = pagamentos.some((p) => p.kind === "boleto" && !p.vencimento);
    const boletoAntesDoDia = pagamentos.some((p) => p.kind === "boleto" && p.vencimento && p.vencimento < diaDeHoje());
    // Com a lista da loja carregada, a falta de conta do PIX é recusada aqui; sem ela, fica com o servidor.
    const pixSemConta = contasPixCarregadas && pagamentos.some((p) => p.kind === "pix" && !contaPixDe(p));
    if (ilegivel) {
      novos.payments = "Cada pagamento precisa de um valor maior que zero.";
    } else if (semAdquirente) {
      // A recusa fica embaixo do seletor da adquirente; o rodapé do pagamento não repete.
    } else if (semBandeira) {
      novos.payments = `Escolha a bandeira do cartão (${CARTAO_NOME[semBandeira.kind] ?? "cartão"}).`;
    } else if (adquirentes.length === 0 && cartoes.length > 0) {
      novos.payments = "Esta loja não tem taxa de cartão cadastrada. Cadastre em Configurações, Cartões.";
    } else if (semTaxa) {
      novos.payments = `Sem taxa para ${semTaxa.bandeira === "" ? "" : ROTULO_DA_BANDEIRA[semTaxa.bandeira]}, ${CARTAO_NOME[semTaxa.kind] ?? "cartão"}: cadastre em Configurações.`;
    } else if (chequeSemTitular) {
      novos.payments = "Informe em nome de quem é o cheque.";
    } else if (boletoSemVencimento) {
      novos.payments = "Informe o vencimento do boleto.";
    } else if (boletoAntesDoDia) {
      novos.payments = "O vencimento do boleto não pode ser antes de hoje.";
    } else if (pixSemConta) {
      novos.payments =
        (contasPix?.length ?? 0) === 0 ? "Nenhuma conta PIX liberada para esta loja." : "Escolha a conta do PIX.";
    } else if (aPagarCent > 0 && pagamentos.length === 0) {
      novos.payments = "Escolha como o cliente vai pagar.";
    } else if (faltaCent > 0) {
      novos.payments = `Faltam ${reaisBr(faltaCent / 100)} para fechar a venda.`;
    } else {
      // O troco é só da tela: o servidor recebe o valor da venda, então o
      // excesso sai das linhas de dinheiro, da última para a primeira.
      let excesso = trocoCent;
      const dinheiro = pagamentos.filter((p) => p.kind === "dinheiro").reduce((s, p) => s + cent(lerNumeroBr(p.valor) as number), 0);
      if (excesso > dinheiro) {
        novos.payments = "O valor passa do total e só o dinheiro dá troco.";
      } else {
        for (const p of [...pagamentos].reverse()) {
          let c = cent(lerNumeroBr(p.valor) as number);
          if (p.kind === "dinheiro" && excesso > 0) {
            const tira = Math.min(excesso, c);
            c -= tira;
            excesso -= tira;
          }
          if (c > 0) {
            pagamentosApi.unshift({
              kind: p.kind,
              amount: c / 100,
              due_date: p.kind === "fiado" && p.vencimento ? paraIso(p.vencimento) : null,
              ...(p.kind === "credito_parcelado" ? { installments: Number(p.parcelas) || 2 } : {}),
              ...(ehCartao(p.kind) && p.bandeira !== ""
                ? { brand: p.bandeira, ...(adquirenteDe(p) ? { acquirer_id: adquirenteDe(p) } : {}) }
                : {}),
              ...(p.kind === "pix" && contaPixDe(p) ? { bank_account_id: contaPixDe(p) } : {}),
              ...(p.kind === "cheque"
                ? {
                    check: {
                      ...(p.chequeNumero.trim() ? { number: p.chequeNumero.trim() } : {}),
                      ...(p.chequeBanco.trim() ? { bank: p.chequeBanco.trim() } : {}),
                      ...(p.chequeAgencia.trim() ? { agency: p.chequeAgencia.trim() } : {}),
                      ...(p.chequeConta.trim() ? { account: p.chequeConta.trim() } : {}),
                      ...(p.chequeDocumento.trim() ? { holder_document: p.chequeDocumento.trim() } : {}),
                      ...(p.chequeObs.trim() ? { notes: p.chequeObs.trim() } : {}),
                      ...(p.chequeBomPara ? { good_for: p.chequeBomPara } : {}),
                      holder_name: p.chequeTitular.trim(),
                    },
                  }
                : {}),
              ...(p.kind === "boleto"
                ? { boleto: { due_on: p.vencimento, ...(p.boletoNumero.trim() ? { number: p.boletoNumero.trim() } : {}) } }
                : {}),
            });
          }
        }
      }
    }

    const corpo: CorpoDaVenda = {
      establishment_id: loja,
      customer_id: cliente?.id ?? null,
      items: itensDaApi(),
      payments: pagamentosApi,
      // Sempre explícito: sem o campo, o servidor herdaria o frete do orçamento faturado (Q326).
      freight_amount: freteCent / 100,
      origin: origem,
      ...franquiaDaApi,
      ...descontoDaApi(),
    };
    return {
      novos,
      novosDaFranquia: novosFranquia,
      corpo: Object.keys(novos).length > 0 || Object.keys(novosFranquia).length > 0 ? null : corpo,
      assinatura: JSON.stringify(corpo),
    };
  }

  return {
    loja,
    setLoja,
    itens,
    linhas,
    adicionarProduto,
    atualizarItem,
    removerItem,
    pagamentos,
    adicionarPagamento,
    adquirentes,
    adquirenteDe,
    taxaDe,
    taxasCarregadas,
    contasPix,
    contasPixCarregadas,
    contaPixDe,
    opcoesDeContaPix,
    cartaoIncompleto,
    atualizarPagamento,
    removerPagamento,
    cliente,
    setCliente,
    totalCent,
    somaItensCent,
    partesDoDesconto,
    descontoCent,
    descontoPct,
    descontoTotal,
    definirDescontoTotal: setDescontoTotal,
    descontoNoTotalCent,
    limitePct,
    pctParaAutorizar,
    precisaDeAutorizacao,
    autorizacaoValida,
    guardarAutorizacao: setAutorizacao,
    soltarAutorizacao: () => setAutorizacao(null),
    pedidoAberto,
    definirPedidoAberto: setPedidoAberto,
    temPreco,
    aPagarCent,
    frete,
    freteCent,
    definirFrete: setFrete,
    franqueadoId,
    definirFranqueado: setFranqueado,
    credito,
    creditoCent,
    definirCredito: setCredito,
    origem,
    definirOrigem: setOrigem,
    somaPagamentos,
    faltaCent,
    trocoCent,
    reiniciar,
    montar,
    carregarOrcamento,
    soltarOrcamento,
  };
}

export type EstadoDaVenda = ReturnType<typeof useVenda>;
