import { encontroVivoDosTitulos, recusaTemEncontro } from "@/lib/emporio/encontro-trava";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { lerPagina, recortar } from "@/lib/emporio/paginacao";
import { dinheiro, itens as frasItens, registrarNoHistorico } from "@/lib/emporio/historico";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir, exigirUma, recusarCaixa, recusarPagamentoDeQuemLanca, papelDoEmporio, lancaSemPagar } from "@/lib/emporio/papel";
import { chaveDeSistemaPara, idDoCentroDeSistema } from "@/lib/emporio/estrutura";
import { createLinkedEntry, isSerializableConflict, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { lacradoEfetivo, lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { haviaNoDia, piorSaldoDesde, saldosParaConferir } from "@/lib/actions/emporio-caixa";
import { camposDeCusto, chaveLojaProduto, lerCustosDasLojas } from "@/lib/emporio/custos-da-loja";
import { resolverTurno } from "@/lib/emporio/turno";
import { empresaDaLoja, guardaDoPeriodo, semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { momentoDaEntrada } from "@/lib/emporio/datas";
import { contaEmAprovacao, EM_APROVACAO } from "@/lib/emporio/pedido-pagamento";
import { avisarFinanceiroDeContaLancada } from "@/lib/emporio/aviso-de-conta-lancada";
import { ehInstanteFuturo, recusaDeSaldoNegativo, temBaixaViva } from "@/lib/emporio/baixas";
import { lerMaquinas, NAO_E_MAQUINA, recusaDeEntrada, type ActionFail } from "@/lib/emporio/maquina";
import { NAO_E_USO_E_CONSUMO, recusaSeUsoEConsumo } from "@/lib/emporio/tipo-do-produto";
import { baixasDoLancamento, previaDasVoltas, recusaDoDesfazer, type PreviaDoDesfazer } from "@/lib/emporio/desfazer-pagamento";
import { estornarBaixasDoLancamentoNaTx } from "@/lib/actions/emporio-estornos";

/**
 * Meu Empório, F2a: compras (Módulo 39, Q38, Q39, Q61 a Q63, Q70).
 *
 * O estoque só entra no recebimento, e o saldo continua sendo a soma das
 * movimentações (invariante 2): aqui só nascem `StockMovement` do tipo
 * `compra`. O dinheiro é sempre `FinancialEntry` via `createLinkedEntry`.
 * A validação é em TypeScript puro: o agente do WhatsApp chama estas funções
 * sem passar pelo Zod da rota.
 */

export const CATEGORIA_MERCADORIAS = "Mercadorias para revenda";
export const PAYMENT_KINDS = ["a_vista", "a_prazo", "parcelada"] as const;
type PaymentKind = (typeof PAYMENT_KINDS)[number];

const NAO_ACHADO = (o: string, field?: string) => fail("NOT_FOUND", `${o} não encontrado.`, 404, field);

const centavos = (v: number) => Math.round(v * 100);
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const arred = (v: number, casas: number) => {
  const f = 10 ** casas;
  return Math.round(v * f) / f;
};

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

/** Aborta a transação com uma recusa de negócio (o rollback desfaz o que já foi escrito). */
export class AbortarCompra extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("compra abortada");
  }
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

export type CompraItemView = {
  id: string;
  emporio_product_id: string;
  product_name: string;
  base_unit: string;
  presentation_id: string | null;
  presentation_name: string | null;
  quantity: number;
  base_quantity: number;
  item_total: number;
  freight_share: number;
  unit_cost: number;
};

export type CompraLancamentoView = {
  id: string;
  amount: number;
  status: string;
  due_date: string | null;
  paid_at: string | null;
};

export type CompraView = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  supplier_id: string | null;
  supplier_name: string | null;
  supplier_kind: "propriedade" | "externo" | null;
  operation_key: string;
  purchased_at: string;
  received_at: string | null;
  status: "pendente" | "recebida" | "cancelada";
  freight: number;
  items_total: number;
  total: number;
  payment_kind: string | null;
  notes: string | null;
  canceled_at: string | null;
  canceled_reason: string | null;
  created_at: string;
  items: CompraItemView[];
  entries: CompraLancamentoView[];
};

const INCLUDE_COMPRA = {
  establishment: { select: { name: true } },
  supplier: { select: { name: true, kind: true } },
  items: {
    include: { emporio_product: { include: { product: { select: { name: true } } } }, presentation: { select: { name: true } } },
    orderBy: { created_at: "asc" },
  },
} as const;

type CompraRow = Awaited<ReturnType<typeof buscarCompras>>[number];

async function buscarCompras(
  db: TenantPrismaClient,
  where: Record<string, unknown>,
  take?: number,
  pag: { skip?: number; order?: "asc" | "desc" } = {},
) {
  const o = pag.order ?? "desc";
  return db.emporioPurchase.findMany({
    where,
    include: INCLUDE_COMPRA,
    orderBy: [{ purchased_at: o }, { created_at: o }, { id: o }],
    ...(pag.skip ? { skip: pag.skip } : {}),
    ...(take ? { take } : {}),
  });
}

async function montarViews(db: TenantPrismaClient, linhas: CompraRow[]): Promise<CompraView[]> {
  if (linhas.length === 0) return [];
  const lancs = await db.financialEntry.findMany({
    where: { related_module: "emporio", related_id: { in: linhas.map((c) => c.id) } },
    orderBy: [{ due_date: "asc" }, { created_at: "asc" }],
  });
  return linhas.map((c) => {
    const itens = c.items.map((i) => ({
      id: i.id,
      emporio_product_id: i.emporio_product_id,
      product_name: i.emporio_product.product.name,
      base_unit: i.emporio_product.base_unit,
      presentation_id: i.presentation_id,
      presentation_name: i.presentation?.name ?? null,
      quantity: decToNum(i.quantity) ?? 0,
      base_quantity: decToNum(i.base_quantity) ?? 0,
      item_total: decToNum(i.item_total) ?? 0,
      freight_share: decToNum(i.freight_share) ?? 0,
      unit_cost: decToNum(i.unit_cost) ?? 0,
    }));
    const itemsTotal = itens.reduce((s, i) => s + centavos(i.item_total), 0) / 100;
    const frete = decToNum(c.freight) ?? 0;
    return {
      id: c.id,
      establishment_id: c.establishment_id,
      establishment_name: c.establishment.name,
      supplier_id: c.supplier_id,
      supplier_name: c.supplier?.name ?? null,
      supplier_kind: c.supplier?.kind ?? null,
      operation_key: c.operation_key,
      purchased_at: c.purchased_at.toISOString(),
      received_at: isoOrNull(c.received_at),
      status: c.canceled_at ? "cancelada" : c.received_at ? "recebida" : "pendente",
      freight: frete,
      items_total: itemsTotal,
      total: (centavos(itemsTotal) + centavos(frete)) / 100,
      payment_kind: c.payment_kind,
      notes: c.notes,
      canceled_at: isoOrNull(c.canceled_at),
      canceled_reason: c.canceled_reason,
      created_at: c.created_at.toISOString(),
      items: itens,
      entries: lancs
        .filter((l) => l.related_id === c.id)
        .map((l) => ({
          id: l.id,
          amount: decToNum(l.amount) ?? 0,
          status: l.status,
          due_date: isoOrNull(l.due_date),
          paid_at: isoOrNull(l.paid_at),
        })),
    };
  });
}

async function viewDaCompra(db: TenantPrismaClient, id: string): Promise<CompraView | null> {
  const [c] = await buscarCompras(db, { id });
  if (!c) return null;
  const [v] = await montarViews(db, [c]);
  return v;
}

export async function lerCompraAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<CompraView>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver as compras");
  if (foraDoCaixa) return foraDoCaixa;
  const visiveis = await lojasDoAtor(db, ator);
  const v = await viewDaCompra(db, id);
  if (!v || (visiveis && !visiveis.has(v.establishment_id))) return NAO_ACHADO("Compra");
  return ok(v);
}

export async function listarComprasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: {
    establishment_id?: string;
    status?: "pendente" | "recebida" | "cancelada";
    supplier_id?: string;
    limit?: number;
    page?: number;
    per_page?: number;
    order?: "asc" | "desc";
  } = {},
): Promise<ActionResult<{ linhas: CompraView[]; total: number; page: number; per_page: number }>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver as compras");
  if (foraDoCaixa) return foraDoCaixa;
  const pg = lerPagina(opts, "compras");
  if (!pg.ok) return pg;
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const where: Record<string, unknown> = {
    ...(opts.establishment_id
      ? { establishment_id: opts.establishment_id }
      : visiveis
        ? { establishment_id: { in: [...visiveis] } }
        : {}),
    ...(opts.supplier_id ? { supplier_id: opts.supplier_id } : {}),
    ...(opts.status === "cancelada"
      ? { canceled_at: { not: null } }
      : opts.status === "recebida"
        ? { canceled_at: null, received_at: { not: null } }
        : opts.status === "pendente"
          ? { canceled_at: null, received_at: null }
          : {}),
  };
  const total = await db.emporioPurchase.count({ where });
  const { page, skip, take } = recortar(total, pg.data);
  const linhas = await montarViews(db, await buscarCompras(db, where, take, { skip, order: pg.data.order }));
  return ok({ linhas, total, page, per_page: pg.data.porPagina });
}

export type SaldoParaCompra = {
  establishment_id: string;
  emporio_product_id: string;
  /** O que o sistema tem na loja ANTES da entrada, na unidade-base. */
  stock_balance: number;
  /** Custo médio atual por unidade-base; nulo sem estoque (Q296, Q297). */
  average_cost: number | null;
};

/**
 * Q296: o saldo e o custo médio que o sistema tem em cada loja, por produto,
 * para o formulário de compra avisar antes de lançar. Só das lojas em que o
 * ator pode lançar compra.
 */
export async function lerSaldosParaCompraAction(
  db: TenantPrismaClient,
  ator: Ator,
): Promise<ActionResult<SaldoParaCompra[]>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver as compras");
  if (foraDoCaixa) return foraDoCaixa;
  const visiveis = await lojasDoAtor(db, ator);
  const lojas = await db.establishment.findMany({
    where: { archived_at: null, ...(visiveis ? { id: { in: [...visiveis] } } : {}) },
    select: { id: true },
  });
  const produtos = await db.emporioProduct.findMany({
    where: { ...NAO_E_MAQUINA, ...NAO_E_USO_E_CONSUMO, archived_at: null },
    select: { id: true, product_id: true },
  });
  const custos = await lerCustosDasLojas(
    db as unknown as Parameters<typeof lerCustosDasLojas>[0],
    lojas.map((l) => l.id),
    produtos.map((p) => p.product_id),
  );
  const saida: SaldoParaCompra[] = [];
  for (const l of lojas) {
    for (const p of produtos) {
      const r = custos.get(chaveLojaProduto(l.id, p.product_id));
      if (!r) continue;
      const c = camposDeCusto(r, null);
      saida.push({
        establishment_id: l.id,
        emporio_product_id: p.id,
        stock_balance: r.saldo,
        average_cost: c.average_cost,
      });
    }
  }
  return ok(saida);
}

// ---------------------------------------------------------------------------
// Criação
// ---------------------------------------------------------------------------

export type CompraItemInput = {
  emporio_product_id: string;
  presentation_id?: string | null;
  quantity: number;
  item_total: number;
};

export type CompraInput = {
  operation_key: string;
  establishment_id: string;
  supplier_id?: string | null;
  purchased_at: Date;
  received: boolean;
  freight?: number | null;
  items: CompraItemInput[];
  /** Obrigatório, menos na compra de uma propriedade do Dono (entra só com o custo): lá é ignorado. */
  payment?: {
    kind: PaymentKind;
    due_date?: Date | null;
    down_payment?: number | null;
    installments?: { amount: number; due_date: Date }[] | null;
    /** De onde saiu o dinheiro da parte paga (à vista ou entrada): a gaveta da loja da compra OU uma conta. */
    paid_from?: { establishment_id?: string | null; bank_account_id?: string | null; cash_register_id?: string | null } | null;
  };
  notes?: string | null;
  /** Q402: confirma que a conta bancária pode ficar negativa com a parte paga na hora. */
  confirmar_saldo_negativo?: boolean;
};

type ProdutoDaCompra = {
  id: string;
  product_id: string;
  base_unit: string;
  archived_at: Date | null;
  track_sealed: boolean | null;
  presentations: { id: string; name: string; base_qty: unknown; is_sealed_package: boolean; archived_at: Date | null }[];
};

type ItemPlanejado = {
  emporio_product_id: string;
  presentation_id: string | null;
  quantity: number;
  base_quantity: number;
  item_total: number;
  freight_share: number;
  unit_cost: number;
};

type Lancamento = { amount: number; due_date: Date; paid: boolean };

/** Frete rateado pelo valor do item, em centavos; a sobra do arredondamento vai para o último (Q61). */
function ratearFrete(totaisEmCentavos: number[], freteEmCentavos: number): number[] {
  const soma = totaisEmCentavos.reduce((s, v) => s + v, 0);
  const partes = totaisEmCentavos.map((t) => (soma > 0 ? Math.floor((freteEmCentavos * t) / soma) : 0));
  const usado = partes.slice(0, -1).reduce((s, v) => s + v, 0);
  partes[partes.length - 1] = freteEmCentavos - usado;
  return partes;
}

export type PlanoDeCompra = {
  loja: { id: string; name: string };
  fornecedor: { id: string; kind: "propriedade" | "externo"; name: string } | null;
  itens: ItemPlanejado[];
  lancamentos: Lancamento[];
  lugar: { gaveta: boolean; conta_id: string | null; conta_nome: string | null; caixa_pedido: string | undefined } | null;
  payment_kind: PaymentKind | null;
  purchased_at: Date;
  received: boolean;
  notes: string | null;
  operation_key: string;
  freight_cent: number;
  total_cent: number;
  pago_cent: number;
  confirmar_saldo_negativo: boolean | undefined;
  produtos: Map<string, ProdutoDaCompra>;
};

export type OpcoesDoPlanoDeCompra = {
  /** Frete de cada item em reais, na ordem de `input.items`: substitui o rateio, e `freight` vira a soma. */
  partes_do_frete?: number[];
  /** Lançamentos já montados: substituem os que nasceriam de `input.payment`. */
  lancamentos?: { amount: number; due_date: Date; paid: boolean }[];
};

/** O que a compra deixa em A pagar, para o aviso ao Financeiro (Q630); nulo se tudo foi pago na hora. */
export function contaAPagarDoPlano(plano: PlanoDeCompra): { descricao: string; total: number; parcelas: number } | null {
  const abertos = plano.lancamentos.filter((l) => !l.paid);
  if (abertos.length === 0) return null;
  return {
    descricao: plano.fornecedor?.name ?? "Compra sem fornecedor",
    total: abertos.reduce((s, l) => s + centavos(l.amount), 0) / 100,
    parcelas: abertos.length,
  };
}

export async function criarCompraAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CompraInput,
): Promise<ActionResult<CompraView & { replayed: boolean }>> {
  const neg = await exigirUma(db, ator, ["chave:lancar_compra", "entrada_fiscal"], "lançar compra");
  if (neg) return neg;

  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const visiveis = await lojasDoAtor(db, ator);

  // Q70: repetir a chave devolve a compra gravada, sem escrever nada.
  const repetida = await db.emporioPurchase.findFirst({ where: { operation_key: chave }, select: { id: true } });
  if (repetida) {
    const v = await viewDaCompra(db, repetida.id);
    if (v && (!visiveis || visiveis.has(v.establishment_id))) return ok({ ...v, replayed: true });
    return NAO_ACHADO("Compra");
  }

  const plano = await planejarCompra(db, ator, input);
  if (!plano.ok) return plano;

  try {
    // Serializável (com a repetição do helper): duas compras à vista da mesma gaveta ou conta não passam juntas pelo saldo.
    const id = await runSerializableTenantTransaction(db, (tx) => gravarCompraNaTx(tx, ator, plano.data));
    const aPagar = contaAPagarDoPlano(plano.data);
    if (aPagar) await avisarFinanceiroDeContaLancada(db, ator, aPagar);
    const v = await viewDaCompra(db, id);
    return v ? ok({ ...v, replayed: false }) : NAO_ACHADO("Compra");
  } catch (err) {
    // A repetição que perdeu a corrida pode parar numa recusa (a máquina já tem a entrada que a outra gravou).
    if (ehErroUnico(err) || err instanceof AbortarCompra) {
      // Duas requisições com a mesma chave ao mesmo tempo: a perdedora devolve a gravada.
      const igual = await db.emporioPurchase.findFirst({ where: { operation_key: chave }, select: { id: true } });
      const v = igual ? await viewDaCompra(db, igual.id) : null;
      if (v) return ok({ ...v, replayed: true });
    }
    if (err instanceof AbortarCompra) return err.recusa;
    throw err;
  }
}

/**
 * As validações e as contas da compra, sem gravar a compra. Quem chama confere a permissão e a repetição pela chave.
 * A categoria "Mercadorias para revenda" nasce aqui, sob demanda, fora da transação de `gravarCompraNaTx`.
 */
export async function planejarCompra(
  db: TenantPrismaClient,
  ator: Ator,
  input: CompraInput,
  opcoes: OpcoesDoPlanoDeCompra = {},
): Promise<ActionResult<PlanoDeCompra>> {
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");

  const visiveis = await lojasDoAtor(db, ator);

  if (!input.establishment_id || (visiveis && !visiveis.has(input.establishment_id))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const loja = await db.establishment.findFirst({ where: { id: input.establishment_id } });
  if (!loja) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  if (loja.archived_at) {
    return fail("VALIDATION_ERROR", "Essa loja está arquivada.", 422, "establishment_id");
  }

  let fornecedor: { id: string; kind: "propriedade" | "externo"; name: string } | null = null;
  if (input.supplier_id) {
    const f = await db.emporioSupplier.findFirst({ where: { id: input.supplier_id } });
    if (!f) return NAO_ACHADO("Fornecedor", "supplier_id");
    if (f.archived_at) return fail("VALIDATION_ERROR", "Esse fornecedor está arquivado.", 422, "supplier_id");
    fornecedor = f;
  }
  // A propriedade do Dono não é paga com dinheiro do Empório: só o custo entra no estoque.
  const semPagamento = fornecedor?.kind === "propriedade";

  if (!dataValida(input.purchased_at)) {
    return fail("VALIDATION_ERROR", "Informe a data da compra.", 422, "purchased_at");
  }
  if (typeof input.received !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se a mercadoria já chegou.", 422, "received");
  }
  const partesDoFrete = opcoes.partes_do_frete;
  let frete = input.freight ?? 0;
  if (partesDoFrete) {
    if (
      !Array.isArray(input.items) ||
      partesDoFrete.length !== input.items.length ||
      partesDoFrete.some((p) => typeof p !== "number" || !Number.isFinite(p) || p < 0)
    ) {
      return fail("VALIDATION_ERROR", "O frete de cada item não pode ser negativo.", 422, "freight");
    }
    frete = partesDoFrete.reduce((s, p) => s + centavos(p), 0) / 100;
  }
  if (typeof frete !== "number" || !Number.isFinite(frete) || frete < 0) {
    return fail("VALIDATION_ERROR", "O frete não pode ser negativo.", 422, "freight");
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return fail("VALIDATION_ERROR", "Inclua ao menos um item.", 422, "items");
  }

  // Itens: produto, apresentação, quantidade na unidade-base.
  const ids = [...new Set(input.items.map((i) => i?.emporio_product_id))].filter((x): x is string => typeof x === "string");
  // Q713: material de uso e consumo entra pela nota ou pela contagem, nunca por compra.
  const deUso = await recusaSeUsoEConsumo(db, ids, (nome) =>
    fail(
      "PRODUTO_DE_USO_E_CONSUMO",
      `${nome} é material de uso e consumo e não entra por compra. Lance a nota com o destino Uso e consumo, ou acerte o estoque pela contagem.`,
      422,
      "items",
    ) as ActionFail,
  );
  if (deUso) return deUso;
  const produtos = await db.emporioProduct.findMany({
    where: { id: { in: ids } },
    include: { presentations: true },
  });
  const porId = new Map<string, ProdutoDaCompra>(produtos.map((p) => [p.id, p]));

  const parciais: Omit<ItemPlanejado, "freight_share" | "unit_cost">[] = [];
  for (const it of input.items) {
    const p = porId.get(it?.emporio_product_id);
    if (!p) return NAO_ACHADO("Produto", "items");
    if (p.archived_at) return fail("VALIDATION_ERROR", "Um dos produtos está arquivado.", 422, "items");
    if (typeof it.quantity !== "number" || !Number.isFinite(it.quantity) || it.quantity <= 0) {
      return fail("VALIDATION_ERROR", "A quantidade de cada item deve ser maior que zero.", 422, "items");
    }
    if (typeof it.item_total !== "number" || !Number.isFinite(it.item_total) || it.item_total < 0) {
      return fail("VALIDATION_ERROR", "O valor de cada item não pode ser negativo.", 422, "items");
    }
    let fator = 1;
    if (it.presentation_id) {
      const ap = p.presentations.find((x) => x.id === it.presentation_id);
      if (!ap) {
        return fail("VALIDATION_ERROR", "A apresentação não pertence ao produto.", 422, "items");
      }
      if (ap.archived_at) return fail("VALIDATION_ERROR", "Uma das apresentações está arquivada.", 422, "items");
      fator = decToNum(ap.base_qty) ?? 0;
    }
    const base = arred(it.quantity * fator, 3);
    if (!(base > 0)) {
      return fail("VALIDATION_ERROR", "A quantidade de cada item deve ser maior que zero.", 422, "items");
    }
    if (p.base_unit === "unidade" && !Number.isInteger(base)) {
      return fail("VALIDATION_ERROR", "Produto vendido por unidade só aceita quantidade inteira.", 422, "items");
    }
    parciais.push({
      emporio_product_id: p.id,
      presentation_id: it.presentation_id ?? null,
      quantity: arred(it.quantity, 3),
      base_quantity: base,
      item_total: centavos(it.item_total) / 100,
    });
  }

  const totaisC = parciais.map((i) => centavos(i.item_total));
  const freteC = centavos(frete);
  const partes = partesDoFrete ? partesDoFrete.map(centavos) : ratearFrete(totaisC, freteC);
  const itens: ItemPlanejado[] = parciais.map((i, idx) => ({
    ...i,
    freight_share: partes[idx] / 100,
    unit_cost: arred((totaisC[idx] + partes[idx]) / 100 / i.base_quantity, 4),
  }));
  const totalC = totaisC.reduce((s, v) => s + v, 0) + freteC;

  // Pagamento: os lançamentos que vão nascer (Q39, Q62).
  const pg = semPagamento ? null : input.payment;
  const lancamentos: Lancamento[] = [];
  const prontos = semPagamento ? undefined : opcoes.lancamentos;
  if (!semPagamento && !prontos && (!pg || !(PAYMENT_KINDS as readonly string[]).includes(pg.kind))) {
    return fail("VALIDATION_ERROR", "Escolha como a compra foi paga: à vista, a prazo ou parcelada.", 422, "payment");
  }
  if (prontos) {
    for (const l of prontos) {
      if (typeof l?.amount !== "number" || !Number.isFinite(l.amount) || l.amount <= 0 || !dataValida(l.due_date)) {
        return fail("VALIDATION_ERROR", "Cada lançamento precisa de valor maior que zero e vencimento.", 422, "payment");
      }
      lancamentos.push({ amount: centavos(l.amount) / 100, due_date: l.due_date, paid: l.paid === true });
    }
  } else if (!pg) {
    // compra de propriedade: nenhum lançamento
  } else if (pg.kind === "a_vista") {
    if (totalC > 0) lancamentos.push({ amount: totalC / 100, due_date: input.purchased_at, paid: true });
  } else if (pg.kind === "a_prazo") {
    if (!dataValida(pg.due_date)) {
      return fail("VALIDATION_ERROR", "Informe o vencimento da conta a pagar.", 422, "due_date");
    }
    if (totalC > 0) lancamentos.push({ amount: totalC / 100, due_date: pg.due_date, paid: false });
  } else {
    const entrada = pg.down_payment ?? 0;
    if (typeof entrada !== "number" || !Number.isFinite(entrada) || entrada < 0) {
      return fail("VALIDATION_ERROR", "A entrada não pode ser negativa.", 422, "down_payment");
    }
    const parcelas = pg.installments ?? [];
    if (!Array.isArray(parcelas) || parcelas.length === 0) {
      return fail("VALIDATION_ERROR", "Informe as parcelas.", 422, "installments");
    }
    for (const p of parcelas) {
      if (typeof p?.amount !== "number" || !Number.isFinite(p.amount) || p.amount <= 0 || !dataValida(p.due_date)) {
        return fail("VALIDATION_ERROR", "Cada parcela precisa de valor maior que zero e vencimento.", 422, "installments");
      }
    }
    const somaC = parcelas.reduce((s, p) => s + centavos(p.amount), 0);
    if (somaC + centavos(entrada) !== totalC) {
      return fail(
        "VALIDATION_ERROR",
        "As parcelas, somadas à entrada, não fecham o total da compra com o frete.",
        422,
        "installments",
      );
    }
    if (centavos(entrada) > 0) lancamentos.push({ amount: centavos(entrada) / 100, due_date: input.purchased_at, paid: true });
    for (const p of parcelas) lancamentos.push({ amount: centavos(p.amount) / 100, due_date: p.due_date, paid: false });
  }

  // A parte paga na hora (à vista ou entrada) sai da gaveta da loja OU de uma conta: dinheiro não aparece (Q215).
  let lugar: PlanoDeCompra["lugar"] = null;
  if (!semPagamento && lancamentos.some((l) => l.paid)) {
    const semPagar = await recusarPagamentoDeQuemLanca(db, ator, "a_prazo", "payment");
    if (semPagar) return semPagar;
    const pf = input.payment?.paid_from;
    const gavetaId = typeof pf?.establishment_id === "string" && pf.establishment_id.trim() ? pf.establishment_id.trim() : null;
    const contaId = typeof pf?.bank_account_id === "string" && pf.bank_account_id.trim() ? pf.bank_account_id.trim() : null;
    if ((gavetaId === null) === (contaId === null)) {
      return fail("VALIDATION_ERROR", "Diga de onde saiu o dinheiro da compra: a gaveta da loja ou uma conta.", 422, "paid_from");
    }
    if (gavetaId && gavetaId !== loja.id) {
      return fail("VALIDATION_ERROR", "O dinheiro da gaveta sai da loja da compra.", 422, "paid_from");
    }
    let contaNome: string | null = null;
    if (contaId) {
      const negConta = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "pagar da conta bancária", loja.id);
      if (negConta) return negConta;
      const conta = await db.bankAccount.findFirst({ where: { id: contaId }, select: { name: true, archived_at: true } });
      if (!conta) return NAO_ACHADO("Conta", "paid_from");
      if (conta.archived_at) return fail("VALIDATION_ERROR", "Essa conta está arquivada.", 422, "paid_from");
      contaNome = conta.name;
    }
    lugar = {
      gaveta: gavetaId !== null,
      conta_id: contaId,
      conta_nome: contaNome,
      caixa_pedido: typeof pf?.cash_register_id === "string" && pf.cash_register_id.trim() ? pf.cash_register_id.trim() : undefined,
    };
  }

  // A categoria nasce sob demanda (Q62). skipDuplicates cobre duas compras simultâneas.
  if (lancamentos.length > 0) {
    const cat = await db.financialCategory.findFirst({
      where: { name: { equals: CATEGORIA_MERCADORIAS, mode: "insensitive" }, entry_type: "expense" },
    });
    if (!cat) {
      await db.financialCategory.createMany({
        data: [scoped({ name: CATEGORIA_MERCADORIAS, entry_type: "expense" as const })],
        skipDuplicates: true,
      });
    }
  }

  const pagoCent = lancamentos.filter((l) => l.paid).reduce((s, l) => s + centavos(l.amount), 0);

  const kindValido = pg && (PAYMENT_KINDS as readonly string[]).includes(pg.kind) ? pg.kind : null;
  const paymentKind: PaymentKind | null =
    kindValido ?? (!prontos || lancamentos.length === 0 ? null : lancamentos.length > 1 ? "parcelada" : lancamentos[0].paid ? "a_vista" : "a_prazo");

  return ok({
    loja: { id: loja.id, name: loja.name },
    fornecedor,
    itens,
    lancamentos,
    lugar,
    payment_kind: paymentKind,
    purchased_at: input.purchased_at,
    received: input.received,
    notes: input.notes?.trim() || null,
    operation_key: chave,
    freight_cent: freteC,
    total_cent: totalC,
    pago_cent: pagoCent,
    confirmar_saldo_negativo: input.confirmar_saldo_negativo,
    produtos: porId,
  });
}

/**
 * Grava a compra dentro da transação de quem chama (que deve ser serializável): o período, o turno, o saldo, a compra,
 * os itens, os lançamentos com o pagamento, o estoque e o histórico. Não abre transação e não engole recusa:
 * ela sai como `AbortarCompra`. Devolve o id da compra.
 */
export async function gravarCompraNaTx(
  txSerial: TenantTransactionClient,
  ator: Ator,
  plano: PlanoDeCompra,
): Promise<string> {
  const { loja, fornecedor, itens, lancamentos, lugar, pago_cent: pagoCent, total_cent: totalC, freight_cent: freteC } = plano;
  const chave = plano.operation_key;
  const input = { purchased_at: plano.purchased_at, confirmar_saldo_negativo: plano.confirmar_saldo_negativo, notes: plano.notes };
  const porId = plano.produtos;
  // Q298: compra de hoje entra no estoque na hora do lançamento, depois de uma contagem feita antes.
  const recebidaEm = plano.received ? momentoDaEntrada(plano.purchased_at) : null;
  {
    {
      const tx = txSerial as unknown as TxLike;
      // Máquina usada tem uma entrada só, uma unidade, na loja dela.
      const maquina = await recusaDeEntrada(
        txSerial,
        loja.id,
        itens.map((i) => ({ emporio_product_id: i.emporio_product_id, quantity: i.base_quantity })),
      );
      if (maquina) throw new AbortarCompra(maquina);
      // C107: a parte paga na hora (à vista ou entrada) sai em `purchased_at`; mês fechado da empresa da loja recusa.
      // Compra a prazo só cria título: não move dinheiro.
      if (lancamentos.some((l) => l.paid)) {
        const fechado = await guardaDoPeriodo(txSerial, [
          { companyId: await empresaDaLoja(txSerial, loja.id), data: input.purchased_at, tipo: "financeiro", field: "purchased_at" },
        ]);
        if (!fechado.ok) throw new AbortarCompra(fechado);
      }
      // Da gaveta o dinheiro sai do turno aberto, e o saldo que vale é o do caixa dele; da conta, o saldo da conta.
      let turno: { id: string; cash_register_id: string } | null = null;
      if (lugar) {
        const pagoC = pagoCent;
        const leitor = tx as unknown as TenantPrismaClient;
        if (lugar.gaveta) {
          const r = await resolverTurno(tx as unknown as TenantTransactionClient, ator, loja.id, lugar.caixa_pedido, "exige");
          if (!r.ok) throw new AbortarCompra(r);
          turno = r.turno;
        }
        if (turno) {
          // A gaveta nunca fica negativa, nem no fim de um dia passado (Q589). Cada parte paga sai na data dela (`due_date`):
          // o total pago conferido desde a primeira data cobre todas.
          const primeiraSaida = new Date(Math.min(...lancamentos.filter((l) => l.paid).map((l) => l.due_date.getTime())));
          const pior = await piorSaldoDesde(leitor, { cash_register_id: turno.cash_register_id }, primeiraSaida);
          if (pior.saldoCent < pagoC) {
            throw new AbortarCompra(
              fail(
                "INSUFFICIENT_CASH",
                pior.dia
                  ? `${haviaNoDia(pior.dia, pior.saldoCent)} na gaveta, e a parte paga da compra é ${brl(pagoC / 100)}.`
                  : `Saldo insuficiente: há ${brl(pior.saldoCent / 100)} e a parte paga da compra é ${brl(pagoC / 100)}.`,
                409,
                "paid_from",
              ),
            );
          }
        } else {
          // Q402 e Q478: da conta bancária o saldo (de hoje e com agendados) pode ficar negativo, depois de a pessoa confirmar.
          const saldoConta = (await saldosParaConferir(leitor)).get(lugar.conta_id as string) ?? { hoje: 0, com_agendados: 0 };
          const negativo = recusaDeSaldoNegativo(
            saldoConta,
            pagoC,
            ehInstanteFuturo(input.purchased_at),
            input.confirmar_saldo_negativo,
            "paid_from",
          );
          if (negativo) throw new AbortarCompra(negativo);
        }
      }
      const compra = await tx.emporioPurchase.create({
        data: scoped({
          establishment_id: loja.id,
          supplier_id: fornecedor?.id ?? null,
          operation_key: chave,
          purchased_at: input.purchased_at,
          received_at: recebidaEm,
          freight: freteC / 100,
          payment_kind: plano.payment_kind,
          notes: plano.notes,
          created_by_user_id: ator.id,
        }),
      });
      await tx.emporioPurchaseItem.createMany({
        data: itens.map((i) => scoped({ ...i, purchase_id: compra.id })),
      });
      for (const l of lancamentos) {
        const entrada = await createLinkedEntry(tx, {
          entry_type: "expense",
          category: CATEGORIA_MERCADORIAS,
          amount: l.amount,
          related_module: "emporio",
          related_id: compra.id,
          occurred_at: l.paid ? l.due_date : input.purchased_at,
          due_date: l.due_date,
          status: l.paid ? "paid" : "pending",
          emporio_supplier_id: fornecedor?.id ?? null,
          establishment_id: loja.id,
          emporio_cost_center_id: await idDoCentroDeSistema(tx as unknown as TenantTransactionClient, chaveDeSistemaPara(CATEGORIA_MERCADORIAS, "expense")),
        });
        if (l.paid && lugar) {
          // O pagamento nasce dentro de `createLinkedEntry`: o movimento de caixa se amarra a ele.
          const pagamento = await tx.financialPayment.findFirst({ where: { entry_id: entrada.id }, select: { id: true } });
          if (!pagamento) throw new Error("pagamento da compra não nasceu");
          await tx.financialPayment.update({
            where: { id: pagamento.id },
            data: { method: lugar.gaveta ? "dinheiro" : "outro", created_by_user_id: ator.id },
          });
          await tx.cashMovement.create({
            data: scoped({
              establishment_id: lugar.gaveta ? loja.id : null,
              cash_register_id: turno?.cash_register_id ?? null,
              cash_session_id: turno?.id ?? null,
              bank_account_id: lugar.conta_id,
              direction: "saida" as const,
              amount: l.amount,
              origin: "pagamento_compra" as const,
              occurred_at: l.due_date,
              financial_payment_id: pagamento.id,
              created_by_user_id: ator.id,
            }),
          });
        }
      }
      if (recebidaEm) {
        await entrarNoEstoque(tx, ator, compra.id, loja.id, recebidaEm, itens, porId);
      }
      await registrarNoHistorico(tx, ator, {
        action: "compra.criar",
        establishment_id: loja.id,
        target_type: "compra",
        target_id: compra.id,
        summary: `Lançou uma compra de ${dinheiro(totalC / 100)} na ${loja.name} (${frasItens(itens.length)}${recebidaEm ? ", já recebida" : ""})`,
        changes: lugar
          ? [
              {
                campo: "Dinheiro saiu de",
                antes: null,
                depois: `${dinheiro(pagoCent / 100)} ${lugar.gaveta ? `da gaveta da ${loja.name}` : `da conta ${lugar.conta_nome}`}`,
              },
            ]
          : undefined,
      });
      return compra.id;
    }
  }
}

type TxLike = Parameters<Parameters<TenantPrismaClient["$transaction"]>[0]>[0];

/** Uma `StockMovement` `compra` por item, lacrada ou avulsa conforme Q65 e Q31. */
async function entrarNoEstoque(
  tx: TxLike,
  ator: Ator,
  purchaseId: string,
  establishmentId: string,
  ocorreuEm: Date,
  itens: Pick<ItemPlanejado, "emporio_product_id" | "presentation_id" | "base_quantity" | "unit_cost">[],
  produtos: Map<string, ProdutoDaCompra>,
): Promise<void> {
  for (const i of itens) {
    const p = produtos.get(i.emporio_product_id);
    if (!p) throw new Error("produto da compra sumiu");
    let estado: "lacrado" | "avulso" | null = null;
    let presentationId: string | null = null;
    if (lacradoEfetivo(p)) {
      const ap = i.presentation_id ? p.presentations.find((x) => x.id === i.presentation_id) : undefined;
      if (ap?.is_sealed_package) {
        estado = "lacrado";
        presentationId = ap.id;
      } else {
        estado = "avulso";
      }
    }
    await tx.stockMovement.create({
      data: scoped({
        product_id: p.product_id,
        establishment_id: establishmentId,
        property_id: null,
        movement_type: "compra" as const,
        quantity: i.base_quantity,
        occurred_at: ocorreuEm,
        package_state: estado,
        presentation_id: presentationId,
        unit_cost: i.unit_cost,
        purchase_id: purchaseId,
        recorded_by_user_id: ator.id,
      }),
    });
  }
}

// ---------------------------------------------------------------------------
// Recebimento e cancelamento
// ---------------------------------------------------------------------------

async function compraVisivel(db: TenantPrismaClient, ator: Ator, id: string) {
  const visiveis = await lojasDoAtor(db, ator);
  const c = await db.emporioPurchase.findFirst({ where: { id } });
  if (!c || (visiveis && !visiveis.has(c.establishment_id))) return null;
  return c;
}

export async function receberCompraAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { received_at?: Date | null } = {},
): Promise<ActionResult<CompraView>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "receber compra");
  if (foraDoCaixa) return foraDoCaixa;
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "entrada_fiscal"], "receber compra");
  if (neg) return neg;
  semEfeitoNoPeriodo("receber a compra só entra a mercadoria no estoque: nenhum dinheiro se move");
  const compra = await compraVisivel(db, ator, id);
  if (!compra) return NAO_ACHADO("Compra");
  if (compra.canceled_at) return fail("PURCHASE_CANCELED", "Essa compra foi cancelada.", 409);
  if (compra.received_at) return fail("ALREADY_RECEIVED", "Essa compra já foi recebida.", 409);

  const quando = input.received_at ? momentoDaEntrada(input.received_at) : new Date();
  if (!dataValida(quando)) {
    return fail("VALIDATION_ERROR", "Informe uma data de recebimento válida.", 422, "received_at");
  }

  const itens = await db.emporioPurchaseItem.findMany({ where: { purchase_id: id } });
  const produtos = await db.emporioProduct.findMany({
    where: { id: { in: [...new Set(itens.map((i) => i.emporio_product_id))] } },
    include: { presentations: true },
  });
  const porId = new Map<string, ProdutoDaCompra>(produtos.map((p) => [p.id, p]));

  try {
    await db.$transaction(async (tx) => {
      // O filtro no update é o que impede o recebimento em dobro por duas chamadas simultâneas.
      const r = await tx.emporioPurchase.updateMany({
        where: { id, received_at: null, canceled_at: null },
        data: { received_at: quando },
      });
      if (r.count === 0) {
        throw new AbortarCompra(fail("ALREADY_RECEIVED", "Essa compra já foi recebida ou cancelada.", 409));
      }
      await entrarNoEstoque(
        tx,
        ator,
        id,
        compra.establishment_id,
        quando,
        itens.map((i) => ({
          emporio_product_id: i.emporio_product_id,
          presentation_id: i.presentation_id,
          base_quantity: decToNum(i.base_quantity) ?? 0,
          unit_cost: decToNum(i.unit_cost) ?? 0,
        })),
        porId,
      );
      await registrarNoHistorico(tx, ator, {
        action: "compra.receber",
        establishment_id: compra.establishment_id,
        target_type: "compra",
        target_id: id,
        summary: `Recebeu uma compra (${frasItens(itens.length)})`,
      });
    });
  } catch (err) {
    if (err instanceof AbortarCompra) return err.recusa;
    throw err;
  }
  return lerCompraAction(db, ator, id);
}

/**
 * O cancelamento dentro da transação de quem chama (que deve ser serializável): máquina vendida, encontro,
 * aprovação e pagamento; depois a compra, as contas, o estoque e o histórico. Não confere papel nem loja, e não
 * engole recusa: ela sai como `AbortarCompra`.
 */
export async function cancelarCompraNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  compra: { id: string; establishment_id: string },
  motivo: string,
): Promise<void> {
  const id = compra.id;
  const itens = await tx.emporioPurchaseItem.findMany({ where: { purchase_id: id }, select: { emporio_product_id: true } });
  const maquinas = await lerMaquinas(tx, itens.map((i) => i.emporio_product_id));
  if ([...maquinas.values()].some((m) => m.venda_id)) {
    throw new AbortarCompra(fail("MACHINE_SOLD", "Esta máquina já foi vendida.", 409));
  }
  const lancs = await tx.financialEntry.findMany({
    where: { related_module: "emporio", related_id: id, status: { not: "cancelled" } },
    select: { id: true, status: true },
  });
  const noEncontro = await encontroVivoDosTitulos(tx, lancs.map((l) => l.id));
  if (noEncontro) throw new AbortarCompra(recusaTemEncontro(noEncontro.number, "purchase_id"));
  if (await contaEmAprovacao(tx, lancs.map((l) => l.id))) {
    throw new AbortarCompra(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "purchase_id"));
  }
  const comPagamento = lancs.some((l) => l.status === "paid");
  // C9: só conta a baixa viva (pago líquido maior que zero); a conta estornada por inteiro cancela.
  let pagos = false;
  for (const l of lancs) {
    if (await temBaixaViva(tx as unknown as Parameters<typeof temBaixaViva>[0], l.id)) pagos = true;
  }
  if (comPagamento || pagos) {
    throw new AbortarCompra(
      fail("PURCHASE_HAS_PAYMENT", "Essa compra tem pagamento registrado. Desfaça os pagamentos antes de cancelar.", 409),
    );
  }
  const agora = new Date();
  const r = await tx.emporioPurchase.updateMany({
    where: { id, canceled_at: null },
    data: { canceled_at: agora, canceled_reason: motivo },
  });
  if (r.count === 0) {
    throw new AbortarCompra(fail("ALREADY_CANCELED", "Essa compra já foi cancelada.", 409));
  }
  if (lancs.length > 0) {
    await tx.financialEntry.updateMany({
      where: { id: { in: lancs.map((l) => l.id) } },
      data: { status: "cancelled" },
    });
  }
  await tx.stockMovement.updateMany({
    where: { purchase_id: id, canceled_at: null },
    data: { canceled_at: agora, canceled_reason: motivo },
  });
  await registrarNoHistorico(tx, ator, {
    action: "compra.cancelar",
    establishment_id: compra.establishment_id,
    target_type: "compra",
    target_id: id,
    summary: `Cancelou uma compra: ${motivo}`,
  });
}

/** As contas vivas da compra: as que o cancelamento desfaz. */
async function contasVivasDaCompra(tx: TenantTransactionClient, id: string): Promise<string[]> {
  const contas = await tx.financialEntry.findMany({
    where: { related_module: "emporio", related_id: id, status: { not: "cancelled" } },
    select: { id: true },
  });
  return contas.map((c) => c.id);
}

/** Q612: alguma das contas tem pagamento vivo. */
export async function algumaContaPaga(tx: TenantTransactionClient, ids: string[]): Promise<boolean> {
  const contas = await tx.financialEntry.findMany({ where: { id: { in: ids }, status: { not: "cancelled" } }, select: { id: true, status: true } });
  for (const c of contas) {
    if (c.status === "paid" || (await temBaixaViva(tx as unknown as Parameters<typeof temBaixaViva>[0], c.id))) return true;
  }
  return false;
}

/** Q612, Q627: quem lança sem pagar só cancela a compra que lançou, sem pagamento vivo. Nulo = pode. */
async function recusaDoFiscalNoCancelamento(tx: TenantTransactionClient, ator: Ator, compra: { id: string; created_by_user_id: string | null }) {
  if (compra.created_by_user_id === ator.id && !(await algumaContaPaga(tx, await contasVivasDaCompra(tx, compra.id)))) return null;
  return fail("FORBIDDEN", "Você só cancela a compra que lançou e que ainda não tem pagamento.", 403);
}

/** Q557: o dinheiro que volta se a compra for cancelada agora. */
export async function lerPreviaDoCancelamentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<PreviaDoDesfazer>> {
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  const neg = soOQueLancou ? null : await exigir(db, ator, "gestor_da_loja", "cancelar uma compra");
  if (neg) return neg;
  const compra = await compraVisivel(db, ator, id);
  if (!compra) return NAO_ACHADO("Compra");
  const leitor = db as unknown as TenantTransactionClient;
  const alheia = soOQueLancou ? await recusaDoFiscalNoCancelamento(leitor, ator, compra) : null;
  if (alheia) return alheia;
  return ok(previaDasVoltas(await baixasDoLancamento(leitor, await contasVivasDaCompra(leitor, compra.id))));
}

/** `refund_total` é o total que a tela mostrou (Q557): o pagamento feito no próprio lançamento volta junto. */
export async function cancelarCompraAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason: string; refund_total?: number },
): Promise<ActionResult<CompraView>> {
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  const neg = soOQueLancou ? null : await exigir(db, ator, "gestor_da_loja", "cancelar uma compra");
  if (neg) return neg;
  semEfeitoNoPeriodo("o dinheiro que volta passa pela guarda dentro do estorno, e o Resultado não lê a compra (o custo é o congelado na venda), então o econômico não muda");
  const compra = await compraVisivel(db, ator, id);
  if (!compra) return NAO_ACHADO("Compra");
  if (compra.canceled_at) return fail("ALREADY_CANCELED", "Essa compra já foi cancelada.", 409);
  const motivo = String(input?.reason ?? "").trim();
  if (!motivo) return fail("VALIDATION_ERROR", "Diga o motivo do cancelamento.", 422, "reason");

  try {
    // Serializável: cancelar a compra de uma máquina não passa junto com a venda dela.
    await runSerializableTenantTransaction(db, async (tx) => {
      // Quem cancelou no meio do caminho já devolveu o dinheiro: a resposta certa é "já cancelada", não o total mudado.
      const agora = await tx.emporioPurchase.findFirst({ where: { id: compra.id }, select: { canceled_at: true } });
      if (agora?.canceled_at) throw new AbortarCompra(fail("ALREADY_CANCELED", "Essa compra já foi cancelada.", 409));
      // Antes do estorno: o pagamento que o Financeiro fez não volta pela mão de quem só lança.
      const alheia = soOQueLancou ? await recusaDoFiscalNoCancelamento(tx, ator, compra) : null;
      if (alheia) throw new AbortarCompra(alheia);
      const contas = await contasVivasDaCompra(tx, compra.id);
      const baixas = await baixasDoLancamento(tx, contas);
      const recusa = await recusaDoDesfazer(tx, contas, baixas, input.refund_total);
      if (recusa) throw new AbortarCompra(recusa);
      const estorno = await estornarBaixasDoLancamentoNaTx(tx as unknown as Parameters<typeof estornarBaixasDoLancamentoNaTx>[0], ator, baixas, motivo);
      if (!estorno.ok) throw new AbortarCompra(estorno);
      await cancelarCompraNaTx(tx, ator, compra, motivo);
    });
  } catch (err) {
    if (err instanceof AbortarCompra) return err.recusa;
    // P2002: o outro cancelamento gravou o mesmo estorno primeiro.
    if (isSerializableConflict(err) || (err as { code?: unknown })?.code === "P2002") return fail("CONFLITO", "Outra operação estava em andamento. Tente de novo.", 409);
    throw err;
  }
  return lerCompraAction(db, ator, id);
}
