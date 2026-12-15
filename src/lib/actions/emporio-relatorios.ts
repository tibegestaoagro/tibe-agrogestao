import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigirUma } from "@/lib/emporio/papel";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { valorDevolvidoDoItemCent } from "@/lib/actions/emporio-resultado";
import { diaDoInstante } from "@/lib/emporio/mes";
import { diaIsoEmBrasilia, somarDiasCalendario } from "@/lib/dia-calendario";
import { trechosDaComparacao } from "@/lib/emporio/estatisticas";
import { variacaoDoMes } from "@/lib/emporio/inicio";
import { somarLinhas, SEM_CLIENTE, type GrupoDeItens, type LinhaApurada } from "@/lib/emporio/itens";
import { apurarLinhasDoPeriodo } from "@/lib/actions/emporio-itens";
import { produtosSemVendas, type SemVendasItem } from "@/lib/actions/emporio-estoque-resultado";
import { LIMITE_ABC_A_PADRAO, LIMITE_ABC_B_PADRAO } from "@/lib/actions/emporio-configuracoes-resultado";

/**
 * Meu Empório, entrega 3: o relatório de vendas por vendedor, por produto, os
 * produtos parados e o resumo por loja.
 *
 * Calculado na leitura, como o Resultado: nada é gravado. O período é de dias
 * de Brasília (UTC-3 fixo), os dois extremos inclusivos. A quantidade conta as
 * vendas concluídas, menos a venda nova da troca (não é atendimento novo); o
 * total soma o líquido das concluídas (a da troca inclusa) e desconta o
 * devolvido no período, que vai ao vendedor e à loja da venda ORIGINAL, mesmo
 * que ela seja de antes do período. Por isso o total pode ficar negativo.
 */

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const reais = (cent: number) => Math.round(cent) / 100;
const DIA_MS = 86_400_000;
const TRES_HORAS = 3 * 3_600_000;
const MAX_DIAS = 366;

/** `company_id` (C128) restringe às lojas da empresa; só as linhas apuradas dos itens o usam. */
export type RelatorioDeVendasInput = { from: string; to: string; establishment_id?: string; company_id?: string };

export type VendasPorOrigem = {
  origin: "balcao" | "ecommerce";
  count: number;
  net: number;
  freight: number;
  /** Crédito de franqueado das vendas, fora do líquido (o cliente o paga junto, salvo nas vendas da Q490). */
  franchisee_credit: number;
  /** Participação no líquido do relatório (ou da loja), em % com 2 casas; 0 quando o total é zero. */
  share_pct: number;
}[];

export type RelatorioDeVendas = {
  periodo: { from: string; to: string };
  lojas: { id: string; name: string }[];
  /**
   * Pelo cadastro de vendedores (Onda C). `seller_user_id` repete `seller_id` e fica só para as telas antigas.
   * A venda de franqueado não entra aqui (vai em `por_franqueado`); a sem vendedor cai em "Sem vendedor".
   */
  por_vendedor: {
    seller_id: string | null;
    seller_user_id: string | null;
    name: string;
    sales_count: number;
    total: number;
    average_ticket: number | null;
    /** Comissão gerada no período: das vendas menos a das devoluções. */
    commission: number;
  }[];
  /** Vendas de franqueado no período, com o crédito (despesa de comissão) líquido de devolução. */
  por_franqueado: {
    franchisee_id: string;
    name: string;
    sales_count: number;
    total: number;
    credit: number;
  }[];
  por_produto: { emporio_product_id: string; name: string; base_unit: string; quantity: number; total: number }[];
  /** C139: preço na loja, saldo hoje e nenhuma venda concluída no período; além dos quatro primeiros, os campos são aditivos. */
  parados: SemVendasItem[];
  por_loja: {
    establishment_id: string;
    name: string;
    sales_count: number;
    total: number;
    average_ticket: number | null;
    by_origin: VendasPorOrigem;
    pix_by_account: PixPorConta;
  }[];
  /** Sempre as duas origens, com zero quando não houver venda; o líquido já desconta o devolvido, como o total. */
  by_origin: VendasPorOrigem;
  /** O PIX recebido por conta nas vendas concluídas do período, bruto (não desconta devolução), do maior valor para o menor. */
  pix_by_account: PixPorConta;
  /** Todo dia do período (calendário de Brasília), zero incluído: a venda no dia dela menos a devolução no dia dela. */
  por_dia: { date: string; total: number }[];
};

export type PixPorConta = { bank_account_id: string; name: string; count: number; amount: number }[];
type PixMapa = Map<string, { count: number; cent: number }>;

type Origem = "balcao" | "ecommerce";
const ORIGENS: Origem[] = ["balcao", "ecommerce"];
type SomaOrigem = { count: number; cent: number; freightCent: number; creditCent: number };
const somaVazia = (): Record<Origem, SomaOrigem> => ({
  balcao: { count: 0, cent: 0, freightCent: 0, creditCent: 0 },
  ecommerce: { count: 0, cent: 0, freightCent: 0, creditCent: 0 },
});
function viewDeOrigens(m: Record<Origem, SomaOrigem>): VendasPorOrigem {
  const total = ORIGENS.reduce((s, o) => s + m[o].cent, 0);
  return ORIGENS.map((o) => ({
    origin: o,
    count: m[o].count,
    net: reais(m[o].cent),
    freight: reais(m[o].freightCent),
    franchisee_credit: reais(m[o].creditCent),
    share_pct: total > 0 ? Math.round((m[o].cent * 10000) / total) / 100 : 0,
  }));
}

/** "AAAA-MM-DD" -> meia-noite UTC do dia; `null` se não for um dia que existe. */
function lerDia(texto: unknown): number | null {
  if (typeof texto !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (ano < 2000 || ano > 2200) return null;
  const t = Date.UTC(ano, mes - 1, dia);
  const d = new Date(t);
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return t;
}

type Soma = { count: number; cent: number };
const ticket = (s: Soma) => (s.count > 0 ? reais(Math.round(s.cent / s.count)) : null);

/**
 * O miolo comum do relatório de vendas e da curva ABC: a permissão, o período de
 * Brasília (até 366 dias), as lojas que o ator vê, as vendas concluídas do período
 * (a nova da troca inclusa) e as devoluções do período (que pertencem à venda
 * ORIGINAL). As duas actions somam em cima disto, para o mesmo período e a mesma
 * loja darem o mesmo total.
 */
export async function carregarVendasDoPeriodo(db: TenantPrismaClient, ator: Ator, input: RelatorioDeVendasInput) {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "ver os relatórios");
  if (neg) return neg;

  const de = lerDia(input?.from);
  if (de === null) return fail("VALIDATION_ERROR", "Informe a data inicial no formato AAAA-MM-DD.", 422, "from");
  const ate = lerDia(input?.to);
  if (ate === null) return fail("VALIDATION_ERROR", "Informe a data final no formato AAAA-MM-DD.", 422, "to");
  if (ate < de) return fail("VALIDATION_ERROR", "A data final não pode ser antes da inicial.", 422, "to");
  if ((ate - de) / DIA_MS + 1 > MAX_DIAS) return fail("VALIDATION_ERROR", "O período vai até 366 dias.", 422, "to");
  const janela = { gte: new Date(de + TRES_HORAS), lt: new Date(ate + DIA_MS + TRES_HORAS) };

  // As lojas do relatório: a pedida (mesmo arquivada), ou todas as não arquivadas que o ator vê.
  const visiveis = await lojasDoAtor(db, ator);
  const lojaId = typeof input?.establishment_id === "string" ? input.establishment_id.trim() : "";
  const empresaId = typeof input?.company_id === "string" ? input.company_id.trim() : "";
  if (empresaId && !(await db.emporioCompany.findFirst({ where: { id: empresaId }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  }
  let lojas: { id: string; name: string }[];
  if (lojaId) {
    const loja = await db.establishment.findFirst({
      where: { id: lojaId, ...(empresaId ? { company_id: empresaId } : {}) },
      select: { id: true, name: true },
    });
    if (!loja || (visiveis && !visiveis.has(lojaId))) {
      return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
    }
    lojas = [loja];
  } else {
    lojas = await db.establishment.findMany({
      where: {
        archived_at: null,
        ...(empresaId ? { company_id: empresaId } : {}),
        ...(visiveis ? { id: { in: [...visiveis] } } : {}),
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  }
  const lojaIds = lojas.map((l) => l.id);
  const periodo = { from: String(input.from).trim(), to: String(input.to).trim() };
  const vendas = await db.emporioSale.findMany({
    where: { establishment_id: { in: lojaIds }, status: "concluida", sold_at: janela },
    select: {
      id: true,
      establishment_id: true,
      sold_at: true,
      seller_user_id: true,
      seller_id: true,
      seller_commission: true,
      franchisee_id: true,
      customer_id: true,
      origin: true,
      freight_amount: true,
      franchisee_credit: true,
      net_amount: true,
      exchange_return_id: true,
      items: {
        select: {
          emporio_product_id: true,
          presentation_id: true,
          quantity: true,
          suggested_price: true,
          base_qty: true,
          total: true,
          unit_cost: true,
          cost_estimated: true,
          cost_provisional: true,
        },
      },
      payments: { where: { kind: "pix" }, select: { bank_account_id: true, amount: true } },
    },
  });
  const devolucoes = await db.emporioSaleReturn.findMany({
    where: { returned_at: janela, sale: { establishment_id: { in: lojaIds }, status: "concluida" } },
    select: {
      sale_id: true,
      franchisee_credit: true,
      seller_commission: true,
      returned_at: true,
      sale: {
        select: {
          establishment_id: true,
          seller_user_id: true,
          seller_id: true,
          franchisee_id: true,
          customer_id: true,
          origin: true,
        },
      },
      items: {
        select: {
          quantity: true,
          base_qty: true,
          sale_item: {
            select: {
              emporio_product_id: true,
              quantity: true,
              total: true,
              unit_cost: true,
              cost_estimated: true,
              cost_provisional: true,
            },
          },
        },
      },
    },
  });
  return ok({ periodo, lojas, lojaIds, vendas, devolucoes });
}

export async function relatorioDeVendasAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: RelatorioDeVendasInput,
): Promise<ActionResult<RelatorioDeVendas>> {
  const carga = await carregarVendasDoPeriodo(db, ator, input);
  if (!carga.ok) return carga;
  const { periodo, lojas, lojaIds, vendas, devolucoes } = carga.data;
  if (lojaIds.length === 0) {
    return ok({
      periodo,
      lojas,
      por_vendedor: [],
      por_franqueado: [],
      por_produto: [],
      parados: [],
      por_loja: [],
      by_origin: viewDeOrigens(somaVazia()),
      pix_by_account: [],
      por_dia: totalPorDia(periodo, vendas, devolucoes),
    });
  }

  const porVendedor = new Map<string | null, Soma>();
  const comissaoDoVendedor = new Map<string | null, number>();
  const porFranqueado = new Map<string, Soma & { creditCent: number }>();
  const doFranqueado = (id: string) => {
    let f = porFranqueado.get(id);
    if (!f) porFranqueado.set(id, (f = { count: 0, cent: 0, creditCent: 0 }));
    return f;
  };
  const porLoja = new Map<string, Soma>(lojaIds.map((id) => [id, { count: 0, cent: 0 }]));
  const porProduto = new Map<string, { qty: number; cent: number }>();
  const origemTotal = somaVazia();
  const origemDaLoja = new Map<string, Record<Origem, SomaOrigem>>(lojaIds.map((id) => [id, somaVazia()]));
  const pixTotal: PixMapa = new Map();
  const pixDaLoja = new Map<string, PixMapa>(lojaIds.map((id) => [id, new Map()]));
  const soma = <K>(m: Map<K, Soma>, k: K) => {
    let s = m.get(k);
    if (!s) m.set(k, (s = { count: 0, cent: 0 }));
    return s;
  };
  const produto = (id: string) => {
    let p = porProduto.get(id);
    if (!p) porProduto.set(id, (p = { qty: 0, cent: 0 }));
    return p;
  };

  for (const v of vendas) {
    const cent = centavos(decToNum(v.net_amount) ?? 0);
    const conta = v.exchange_return_id ? 0 : 1;
    for (const s of [soma(porLoja, v.establishment_id)]) {
      s.count += conta;
      s.cent += cent;
    }
    if (v.franchisee_id) {
      const f = doFranqueado(v.franchisee_id);
      f.count += conta;
      f.cent += cent;
      f.creditCent += centavos(decToNum(v.franchisee_credit) ?? 0);
    } else {
      const s = soma(porVendedor, v.seller_id);
      s.count += conta;
      s.cent += cent;
      comissaoDoVendedor.set(v.seller_id, (comissaoDoVendedor.get(v.seller_id) ?? 0) + centavos(decToNum(v.seller_commission) ?? 0));
    }
    for (const o of [origemTotal[v.origin], (origemDaLoja.get(v.establishment_id) as Record<Origem, SomaOrigem>)[v.origin]]) {
      o.count += conta;
      o.cent += cent;
      o.freightCent += centavos(decToNum(v.freight_amount) ?? 0);
      o.creditCent += centavos(decToNum(v.franchisee_credit) ?? 0);
    }
    for (const pg of v.payments) {
      if (!pg.bank_account_id) continue;
      for (const mapa of [pixTotal, pixDaLoja.get(v.establishment_id) as PixMapa]) {
        const a = mapa.get(pg.bank_account_id) ?? { count: 0, cent: 0 };
        a.count += 1;
        a.cent += centavos(decToNum(pg.amount) ?? 0);
        mapa.set(pg.bank_account_id, a);
      }
    }
    for (const i of v.items) {
      const p = produto(i.emporio_product_id);
      p.qty += decToNum(i.base_qty) ?? 0;
      p.cent += centavos(decToNum(i.total) ?? 0);
    }
  }
  for (const d of devolucoes) {
    let devolvido = 0;
    for (const i of d.items) {
      const valor = valorDevolvidoDoItemCent(i);
      devolvido += valor;
      const p = produto(i.sale_item.emporio_product_id);
      p.qty -= decToNum(i.base_qty) ?? 0;
      p.cent -= valor;
    }
    if (d.sale.franchisee_id) {
      const f = doFranqueado(d.sale.franchisee_id);
      f.cent -= devolvido;
      f.creditCent -= centavos(decToNum(d.franchisee_credit) ?? 0);
    } else {
      soma(porVendedor, d.sale.seller_id).cent -= devolvido;
      comissaoDoVendedor.set(
        d.sale.seller_id,
        (comissaoDoVendedor.get(d.sale.seller_id) ?? 0) - centavos(decToNum(d.seller_commission) ?? 0),
      );
    }
    soma(porLoja, d.sale.establishment_id).cent -= devolvido;
    origemTotal[d.sale.origin].cent -= devolvido;
    (origemDaLoja.get(d.sale.establishment_id) as Record<Origem, SomaOrigem>)[d.sale.origin].cent -= devolvido;
    // Q379: o crédito do franqueado devolvido sai do repasse mostrado por origem.
    const creditoDevolvido = centavos(decToNum(d.franchisee_credit) ?? 0);
    origemTotal[d.sale.origin].creditCent -= creditoDevolvido;
    (origemDaLoja.get(d.sale.establishment_id) as Record<Origem, SomaOrigem>)[d.sale.origin].creditCent -= creditoDevolvido;
  }

  // Nomes: o vendedor e o franqueado arquivados continuam com o nome deles.
  const sellerIds = [...porVendedor.keys()].filter((id): id is string => id !== null);
  const vendedores =
    sellerIds.length === 0
      ? []
      : await db.emporioSeller.findMany({ where: { id: { in: sellerIds } }, select: { id: true, name: true } });
  const nomeDe = new Map(vendedores.map((u) => [u.id, u.name]));
  const franqueadoIds = [...porFranqueado.keys()];
  const franqueados =
    franqueadoIds.length === 0
      ? []
      : await db.emporioFranchisee.findMany({ where: { id: { in: franqueadoIds } }, select: { id: true, name: true } });
  const nomeDoFranqueado = new Map(franqueados.map((f) => [f.id, f.name]));
  const porNome = (a: { total: number; name: string }, b: { total: number; name: string }) =>
    b.total - a.total || a.name.localeCompare(b.name, "pt-BR");

  const por_vendedor = [...porVendedor.entries()]
    .map(([id, s]) => ({
      seller_id: id,
      seller_user_id: id,
      name: id === null ? "Sem vendedor" : (nomeDe.get(id) ?? "Vendedor removido"),
      sales_count: s.count,
      total: reais(s.cent),
      average_ticket: ticket(s),
      commission: reais(comissaoDoVendedor.get(id) ?? 0),
    }))
    .sort(porNome);

  const por_franqueado = [...porFranqueado.entries()]
    .map(([id, f]) => ({
      franchisee_id: id,
      name: nomeDoFranqueado.get(id) ?? "Franqueado removido",
      sales_count: f.count,
      total: reais(f.cent),
      credit: reais(f.creditCent),
    }))
    .sort(porNome);

  const contaIds = [...pixTotal.keys()];
  const nomesDasContas = new Map(
    (contaIds.length === 0
      ? []
      : await db.bankAccount.findMany({ where: { id: { in: contaIds } }, select: { id: true, name: true } })
    ).map((c) => [c.id, c.name]),
  );
  const viewDoPix = (m: PixMapa): RelatorioDeVendas["pix_by_account"] =>
    [...m.entries()]
      .map(([id, a]) => ({ bank_account_id: id, name: nomesDasContas.get(id) ?? "Conta removida", count: a.count, amount: reais(a.cent) }))
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "pt-BR"));

  const por_loja = lojas
    .map((l) => {
      const s = porLoja.get(l.id) as Soma;
      return {
        pix_by_account: viewDoPix(pixDaLoja.get(l.id) as PixMapa),
        establishment_id: l.id,
        name: l.name,
        sales_count: s.count,
        total: reais(s.cent),
        average_ticket: ticket(s),
        by_origin: viewDeOrigens(origemDaLoja.get(l.id) as Record<Origem, SomaOrigem>),
      };
    })
    .sort(porNome);

  const produtos =
    porProduto.size === 0
      ? []
      : await db.emporioProduct.findMany({
          where: { id: { in: [...porProduto.keys()] } },
          select: { id: true, base_unit: true, product: { select: { name: true } } },
        });
  const por_produto = produtos
    .map((p) => {
      const a = porProduto.get(p.id) as { qty: number; cent: number };
      return {
        emporio_product_id: p.id,
        name: p.product.name,
        base_unit: p.base_unit,
        quantity: Math.round(a.qty * 1000) / 1000,
        total: reais(a.cent),
      };
    })
    .sort(porNome);

  // Parados (C139): preço na loja, saldo hoje e nenhuma venda concluída na loja no período.
  const parados = await produtosSemVendas(db, lojas, periodo, diaIsoEmBrasilia(new Date()));

  return ok({
    periodo,
    lojas,
    por_vendedor,
    por_franqueado,
    por_produto,
    parados,
    por_loja,
    by_origin: viewDeOrigens(origemTotal),
    pix_by_account: viewDoPix(pixTotal),
    por_dia: totalPorDia(periodo, vendas, devolucoes),
  });
}

type Carga = Extract<Awaited<ReturnType<typeof carregarVendasDoPeriodo>>, { ok: true }>["data"];

/** O valor devolvido de uma devolução, em centavos: a soma dos itens, como o relatório desconta do total. */
const devolvidoCent = (d: Carga["devolucoes"][number]) => d.items.reduce((s, i) => s + valorDevolvidoDoItemCent(i), 0);

/** O total do período em centavos: o líquido das vendas concluídas menos o devolvido, a mesma conta do `por_loja`. */
function totalDoPeriodoCent(vendas: Carga["vendas"], devolucoes: Carga["devolucoes"]): number {
  return (
    vendas.reduce((s, v) => s + centavos(decToNum(v.net_amount) ?? 0), 0) - devolucoes.reduce((s, d) => s + devolvidoCent(d), 0)
  );
}

/** O total de cada dia do período, com zero nos dias sem venda; o dia é o de Brasília. */
function totalPorDia(periodo: { from: string; to: string }, vendas: Carga["vendas"], devolucoes: Carga["devolucoes"]) {
  const porDia = new Map<string, number>();
  for (const v of vendas) {
    const dia = diaDoInstante(v.sold_at);
    porDia.set(dia, (porDia.get(dia) ?? 0) + centavos(decToNum(v.net_amount) ?? 0));
  }
  for (const d of devolucoes) {
    const dia = diaDoInstante(d.returned_at);
    porDia.set(dia, (porDia.get(dia) ?? 0) - devolvidoCent(d));
  }
  const dias: { date: string; total: number }[] = [];
  for (let dia = periodo.from; dia <= periodo.to; dia = somarDiasCalendario(dia, 1)) {
    dias.push({ date: dia, total: reais(porDia.get(dia) ?? 0) });
  }
  return dias;
}

export type ComparacaoDeVendas = {
  atual: { from: string; to: string; total: number };
  anterior: { from: string; to: string; total: number };
  variacao_pct: number | null;
};

/**
 * O total de vendas do período e o do mesmo trecho do mês anterior, pela mesma conta do relatório (o líquido
 * das concluídas menos o devolvido), com a mesma permissão e o mesmo alcance de lojas.
 */
export async function compararVendasAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: RelatorioDeVendasInput,
): Promise<ActionResult<ComparacaoDeVendas>> {
  const atual = await carregarVendasDoPeriodo(db, ator, input);
  if (!atual.ok) return atual;
  // O atual termina hoje (não há venda futura, então o total não muda) e o anterior é o mesmo trecho.
  const trechos = trechosDaComparacao(atual.data.periodo.from, atual.data.periodo.to, diaIsoEmBrasilia(new Date()));
  const ant = trechos.anterior;
  const anterior = await carregarVendasDoPeriodo(db, ator, { ...input, from: ant.de, to: ant.ate });
  if (!anterior.ok) return anterior;
  const atualCent = totalDoPeriodoCent(atual.data.vendas, atual.data.devolucoes);
  const anteriorCent = totalDoPeriodoCent(anterior.data.vendas, anterior.data.devolucoes);
  return ok({
    atual: { from: trechos.atual.de, to: trechos.atual.ate, total: reais(atualCent) },
    anterior: { from: ant.de, to: ant.ate, total: reais(anteriorCent) },
    variacao_pct: variacaoDoMes(atualCent, anteriorCent),
  });
}

export type CurvaAbcMedida = "revenue" | "profit" | "contribution";

export type CurvaAbcInput = {
  from: string;
  to: string;
  establishment_id?: string;
  kind: "products" | "customers";
  measure: CurvaAbcMedida;
};

/** `N` (A21): valor zero ou negativo, fora do acumulado. */
export type CurvaAbcClasse = "A" | "B" | "C" | "N";

export type CurvaAbc = {
  periodo: { from: string; to: string };
  kind: "products" | "customers";
  measure: CurvaAbcMedida;
  /** A medida somada do período: o vendido, o lucro bruto ou a contribuição das linhas apuradas. Em clientes, inclui `fora_da_curva`. */
  total: number;
  classes: { classe: CurvaAbcClasse; count: number; amount: number; share_pct: number }[];
  itens: {
    posicao: number;
    id: string;
    name: string;
    quantity?: number;
    base_unit?: string;
    sales_count?: number;
    amount: number;
    share_pct: number;
    cumulative_pct: number;
    classe: CurvaAbcClasse;
    cost_estimated: boolean;
    cost_missing: boolean;
  }[];
  fora_da_curva?: { label: string; amount: number; sales_count: number };
  /** Os limites das classes A e B, em %, vigentes na leitura (80 e 95 sem configuração). */
  limits: { a: number; b: number };
  /** Verdadeiro quando alguma linha ficou sem dedução informada (o lucro sai sem dedução nela). */
  sem_deducoes: boolean;
};

/**
 * A parte de cada valor positivo em `base`, em centésimos de ponto percentual (10000 = 100,00%), pelo método do maior
 * resto: a soma fecha exatamente em 10000. Valor zero ou negativo não participa (fica 0). Empate de resto: o mais antigo da lista.
 */
function repartirEmCentesimos(centavosPorItem: number[], base: number): number[] {
  if (base <= 0) return centavosPorItem.map(() => 0);
  const partes = centavosPorItem.map((c) => {
    const v = c > 0 ? c * 10000 : 0;
    return { inteiro: Math.floor(v / base), resto: v % base };
  });
  let sobra = 10000 - partes.reduce((s, p) => s + p.inteiro, 0);
  const porResto = partes.map((p, i) => ({ i, resto: p.resto })).sort((a, b) => b.resto - a.resto || a.i - b.i);
  const saida = partes.map((p) => p.inteiro);
  for (const { i, resto } of porResto) {
    if (sobra <= 0 || resto <= 0) break;
    saida[i] += 1;
    sobra -= 1;
  }
  return saida;
}

const ROTULO_FORA_DA_CURVA = "Consumidor final e vendas sem cliente";
const CONSUMIDOR_FINAL_KEY = "consumidor_final";

/** A mesma permissão do Resultado (`lerVisao`). */
const PERMISSOES_DO_LUCRO: ["gestor_da_loja", "dinheiro"] = ["gestor_da_loja", "dinheiro"];

/** Se o ator pode ver o lucro (a mesma checagem do `measure=profit` da curva): a página decide o seletor por ela. */
export async function podeVerLucroAction(db: TenantPrismaClient, ator: Ator): Promise<boolean> {
  const neg = await exigirUma(db, ator, PERMISSOES_DO_LUCRO, "ver o lucro");
  return !neg;
}

const FORA = "__fora_da_curva__";

/**
 * A curva ABC (C132, A21) de produtos ou de clientes, lida das linhas apuradas dos itens (`apurarLinhasDoPeriodo`):
 * `revenue` é o vendido, `profit` o lucro bruto e `contribution` a contribuição, os mesmos números do resultado por
 * item. Os limites das classes A e B vêm das configurações (80 e 95 sem elas). Quem tem valor zero ou negativo vai
 * para a classe N, fora do acumulado. Calculada na leitura, nada é gravado.
 */
export async function curvaAbcAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CurvaAbcInput,
): Promise<ActionResult<CurvaAbc>> {
  if (input?.kind !== "products" && input?.kind !== "customers") {
    return fail("VALIDATION_ERROR", "Escolha a curva: produtos ou clientes.", 422, "kind");
  }
  if (input.measure !== "revenue" && input.measure !== "profit" && input.measure !== "contribution") {
    return fail("VALIDATION_ERROR", "Escolha a medida: faturamento, lucro ou contribuição.", 422, "measure");
  }
  const { kind, measure } = input;
  if (measure !== "revenue") {
    const neg = await exigirUma(db, ator, PERMISSOES_DO_LUCRO, "ver o lucro");
    if (neg && !neg.ok) return fail(neg.code, neg.message, neg.status, "measure");
  }

  const apuracao = await apurarLinhasDoPeriodo(db, ator, input);
  if (!apuracao.ok) return apuracao;
  const { periodo, linhas } = apuracao.data;
  const comLucro = measure !== "revenue";

  const cfg = await db.emporioSettings.findFirst({ select: { abc_limit_a: true, abc_limit_b: true } });
  const limits = { a: cfg?.abc_limit_a ?? LIMITE_ABC_A_PADRAO, b: cfg?.abc_limit_b ?? LIMITE_ABC_B_PADRAO };

  let consumidorFinalId: string | null = null;
  if (kind === "customers") {
    const cf = await db.emporioCustomer.findFirst({ where: { system_key: CONSUMIDOR_FINAL_KEY }, select: { id: true } });
    consumidorFinalId = cf?.id ?? null;
  }
  const destinoDe = (l: LinhaApurada): string => {
    if (kind === "products") return l.emporio_product_id;
    return l.customer_id === null || l.customer_id === consumidorFinalId ? FORA : l.customer_id;
  };

  // As vendas (menos a venda nova da troca) e os avisos de custo, só das linhas de venda: a devolução não conta.
  const extras = new Map<string, { vendas: Set<string>; estimado: boolean; semCusto: boolean }>();
  for (const l of linhas) {
    if (l.qty < 0) continue;
    const k = destinoDe(l);
    let e = extras.get(k);
    if (!e) extras.set(k, (e = { vendas: new Set(), estimado: false, semCusto: false }));
    if (!l.troca) e.vendas.add(l.sale_id);
    if (comLucro) {
      if (l.custo_estimado) e.estimado = true;
      if (l.custo_ausente) e.semCusto = true;
    }
  }

  const { grupos, sem_deducoes } = somarLinhas(linhas, kind === "products" ? "produto" : "cliente");
  const valorDe = (g: GrupoDeItens) => centavos(measure === "revenue" ? g.vendido : measure === "profit" ? g.lucro_bruto : g.contribuicao);
  const doGrupo = (g: GrupoDeItens) => (kind === "products" || (g.key !== SEM_CLIENTE && g.key !== consumidorFinalId) ? g.key : FORA);
  let foraCent = 0;
  const reais1 = grupos.filter((g) => {
    if (doGrupo(g) !== FORA) return true;
    foraCent += valorDe(g);
    return false;
  });

  // Nomes
  const ids = reais1.map((g) => g.key);
  const nomes = new Map<string, { name: string; base_unit?: string }>();
  if (ids.length > 0) {
    if (kind === "products") {
      const ps = await db.emporioProduct.findMany({
        where: { id: { in: ids } },
        select: { id: true, base_unit: true, product: { select: { name: true } } },
      });
      for (const p of ps) nomes.set(p.id, { name: p.product.name, base_unit: p.base_unit });
    } else {
      const cs = await db.emporioCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
      for (const c of cs) nomes.set(c.id, { name: c.name });
    }
  }

  const lista = reais1
    .map((g) => ({ id: g.key, name: nomes.get(g.key)?.name ?? "", base_unit: nomes.get(g.key)?.base_unit, qty: g.quantity, cent: valorDe(g) }))
    .sort((x, y) => y.cent - x.cent || x.name.localeCompare(y.name, "pt-BR"));

  const baseCent = lista.reduce((s, x) => s + (x.cent > 0 ? x.cent : 0), 0);
  const totalCent = lista.reduce((s, x) => s + x.cent, 0) + (kind === "customers" ? foraCent : 0);
  const comClasses = totalCent > 0 && baseCent > 0;
  // Participações pelo maior resto, em centésimos de ponto: só quem tem valor positivo participa, e a soma fecha em 100,00.
  const partItens = comClasses ? repartirEmCentesimos(lista.map((x) => x.cent), baseCent) : lista.map(() => 0);
  let acumuladoCentesimos = 0;
  let acumulado = 0;
  const somaClasse: Record<CurvaAbcClasse, { count: number; cent: number; positivo: number }> = {
    A: { count: 0, cent: 0, positivo: 0 },
    B: { count: 0, cent: 0, positivo: 0 },
    C: { count: 0, cent: 0, positivo: 0 },
    N: { count: 0, cent: 0, positivo: 0 },
  };
  const itens: CurvaAbc["itens"] = lista.map((x, idx) => {
    let classe: CurvaAbcClasse = x.cent > 0 ? "C" : "N";
    if (comClasses && x.cent > 0) {
      // O acumulado ANTES do item decide: quem cruza o corte fica na classe de cima.
      classe = acumulado * 100 < limits.a * baseCent ? "A" : acumulado * 100 < limits.b * baseCent ? "B" : "C";
      acumulado += x.cent;
    }
    if (comClasses) {
      somaClasse[classe].count += 1;
      somaClasse[classe].cent += x.cent;
      somaClasse[classe].positivo += x.cent > 0 ? x.cent : 0;
    }
    acumuladoCentesimos += partItens[idx];
    const e = extras.get(x.id);
    return {
      posicao: idx + 1,
      id: x.id,
      name: x.name,
      ...(kind === "products"
        ? { quantity: Math.round(x.qty * 1000) / 1000, base_unit: x.base_unit }
        : { sales_count: e?.vendas.size ?? 0 }),
      amount: reais(x.cent),
      share_pct: partItens[idx] / 100,
      cumulative_pct: acumuladoCentesimos / 100,
      classe,
      cost_estimated: e?.estimado ?? false,
      cost_missing: e?.semCusto ?? false,
    };
  });

  const ordemDasClasses = ["A", "B", "C", "N"] as const;
  const partClasses = comClasses ? repartirEmCentesimos(ordemDasClasses.map((c) => somaClasse[c].positivo), baseCent) : [];
  const classes: CurvaAbc["classes"] = comClasses
    ? ordemDasClasses
        .map((c, k) => ({
          classe: c,
          count: somaClasse[c].count,
          amount: reais(somaClasse[c].cent),
          share_pct: partClasses[k] / 100,
        }))
        // A N só aparece quando há item nela: sem ela o resumo é A, B e C, como antes da 7b.
        .filter((c) => c.classe !== "N" || c.count > 0)
    : [];

  return ok({
    periodo,
    kind,
    measure,
    total: reais(totalCent),
    classes,
    itens,
    ...(kind === "customers"
      ? { fora_da_curva: { label: ROTULO_FORA_DA_CURVA, amount: reais(foraCent), sales_count: extras.get(FORA)?.vendas.size ?? 0 } }
      : {}),
    limits,
    sem_deducoes,
  });
}

