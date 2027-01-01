import type { TenantPrismaClient } from "@/lib/prisma";
import { delegates } from "@/lib/prisma-delegates";
import { ok, type ActionResult } from "@/lib/actions/types";
import { isoOrNull } from "@/lib/serialize";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { diaDoInstante } from "@/lib/emporio/mes";
import type { DreGap } from "@/lib/emporio/dre";
import { somarLinhas, type LinhaApurada } from "@/lib/emporio/itens";
import {
  coberturaEmDias,
  diasCorridosAteHoje,
  diasEntre,
  indicesSobreEstoque,
  situacaoDoEstoque,
  somarEstoque,
  valorDoEstoqueCent,
  type EntradaDeTotal,
  type IndicesSobreEstoque,
  type SituacaoDoEstoque,
  type TotalDeEstoque,
} from "@/lib/emporio/estoque-a-custo";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import { NAO_E_USO_E_CONSUMO, SO_DE_VENDA, SO_USO_E_CONSUMO } from "@/lib/emporio/tipo-do-produto";
import { reaisBr } from "@/lib/numero-br";
import { montarLinhasDeEstoque } from "@/lib/actions/emporio-estoque";
import { apurarLinhasDoPeriodo } from "@/lib/actions/emporio-itens";
import type { RelatorioDeVendasInput } from "@/lib/actions/emporio-relatorios";

/**
 * Meu Empório, Entrega 7c (C138 e C139): o estoque a custo, a cobertura e os produtos sem vendas. Só leitura, nada é
 * gravado (o saldo é sempre a soma das movimentações). A permissão, o período e as lojas são os da apuração dos itens
 * (7b). O saldo é o de HOJE; as vendas, o CMV e o lucro são do período.
 */

const TRES_HORAS = 3 * 3_600_000;
const DIA_MS = 86_400_000;
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const reais = (cent: number) => cent / 100;
const arred4 = (n: number) => Math.round(n * 10000) / 10000;
const arred3 = (n: number) => Math.round(n * 1000) / 1000;

function contagem(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sem vendas (C139)
// ---------------------------------------------------------------------------------------------------------------------

export type SemVendasItem = {
  emporio_product_id: string;
  name: string;
  establishment_id: string;
  establishment_name: string;
  quantity: number;
  /** C43: a unidade-base do produto, a de `quantity`. */
  base_unit: string;
  last_sale_at: string | null;
  days_without_sale: number | null;
  last_purchase_at: string | null;
  unit_cost: number | null;
  capital: number | null;
};

/**
 * Um produto entra quando tem preço na loja (apresentação ativa, produto não arquivado), saldo maior que zero hoje e
 * nenhuma venda concluída na loja no período. `lojas` já vem validada pelo chamador (permissão e alcance).
 */
export async function produtosSemVendas(
  db: TenantPrismaClient,
  lojas: { id: string; name: string }[],
  periodo: { from: string; to: string },
  hoje: string,
): Promise<SemVendasItem[]> {
  if (lojas.length === 0) return [];
  const lojaIds = lojas.map((l) => l.id);
  const nomeDaLoja = new Map(lojas.map((l) => [l.id, l.name]));

  const precos = await db.presentationPrice.findMany({
    where: {
      establishment_id: { in: lojaIds },
      price: { not: null },
      presentation: { archived_at: null, purchase_only: false, emporio_product: { ...NAO_E_MAQUINA, archived_at: null, ...SO_DE_VENDA } },
    },
    select: {
      establishment_id: true,
      presentation: { select: { emporio_product: { select: { id: true, base_unit: true, product: { select: { name: true } } } } } },
    },
  });
  const comPreco = new Map<string, { id: string; name: string; base_unit: string; establishment_id: string }>();
  for (const p of precos) {
    const prod = p.presentation.emporio_product;
    comPreco.set(`${prod.id}@${p.establishment_id}`, { id: prod.id, name: prod.product.name, base_unit: prod.base_unit, establishment_id: p.establishment_id });
  }
  if (comPreco.size === 0) return [];

  // Vendidos no período, na loja.
  const de = new Date(Date.parse(`${periodo.from}T00:00:00.000Z`) + TRES_HORAS);
  const ateExclusivo = new Date(Date.parse(`${periodo.to}T00:00:00.000Z`) + DIA_MS + TRES_HORAS);
  const produtoIds = [...new Set([...comPreco.values()].map((p) => p.id))];
  const noPeriodo = await db.emporioSale.findMany({
    where: { establishment_id: { in: lojaIds }, status: "concluida", sold_at: { gte: de, lt: ateExclusivo }, items: { some: { emporio_product_id: { in: produtoIds } } } },
    select: { establishment_id: true, items: { where: { emporio_product_id: { in: produtoIds } }, select: { emporio_product_id: true } } },
  });
  const vendidos = new Set<string>();
  for (const v of noPeriodo) for (const i of v.items) vendidos.add(`${i.emporio_product_id}@${v.establishment_id}`);

  // O saldo de hoje e o custo médio.
  const lojasDeEstoque = await db.establishment.findMany({
    where: { id: { in: lojaIds } },
    select: { id: true, name: true, allow_negative_stock: true, archived_at: true },
  });
  // As lojas do produto não mudam o resultado: par zerado fora delas também vem.
  const saldos = await montarLinhasDeEstoque(delegates(db), lojasDeEstoque, { todosOsPares: true });
  const saldoDe = new Map(saldos.map((s) => [`${s.emporio_product_id}@${s.establishment_id}`, s]));

  const candidatos = [...comPreco.entries()].filter(([k]) => !vendidos.has(k) && (saldoDe.get(k)?.total_qty ?? 0) > 0);
  if (candidatos.length === 0) return [];
  const idsDosCandidatos = [...new Set(candidatos.map(([, p]) => p.id))];

  // A última venda (até o fim do período) e a última compra não cancelada, por loja e produto.
  const anteriores = await db.emporioSale.findMany({
    where: { establishment_id: { in: lojaIds }, status: "concluida", sold_at: { lt: ateExclusivo }, items: { some: { emporio_product_id: { in: idsDosCandidatos } } } },
    select: { establishment_id: true, sold_at: true, items: { where: { emporio_product_id: { in: idsDosCandidatos } }, select: { emporio_product_id: true } } },
  });
  const ultimaVenda = new Map<string, Date>();
  for (const v of anteriores) {
    for (const i of v.items) {
      const k = `${i.emporio_product_id}@${v.establishment_id}`;
      const atual = ultimaVenda.get(k);
      if (!atual || v.sold_at > atual) ultimaVenda.set(k, v.sold_at);
    }
  }
  const compras = await db.emporioPurchaseItem.findMany({
    where: { emporio_product_id: { in: idsDosCandidatos }, purchase: { canceled_at: null, establishment_id: { in: lojaIds } } },
    select: { emporio_product_id: true, purchase: { select: { establishment_id: true, purchased_at: true } } },
  });
  const ultimaCompra = new Map<string, Date>();
  for (const c of compras) {
    const k = `${c.emporio_product_id}@${c.purchase.establishment_id}`;
    const atual = ultimaCompra.get(k);
    if (!atual || c.purchase.purchased_at > atual) ultimaCompra.set(k, c.purchase.purchased_at);
  }

  const fimDoPeriodo = periodo.to < hoje ? periodo.to : hoje;
  return candidatos
    .map(([k, p]): SemVendasItem => {
      const s = saldoDe.get(k);
      const quantity = arred3(s?.total_qty ?? 0);
      const unitCost = s?.average_cost ?? null;
      const ultima = ultimaVenda.get(k) ?? null;
      return {
        emporio_product_id: p.id,
        name: p.name,
        establishment_id: p.establishment_id,
        establishment_name: nomeDaLoja.get(p.establishment_id) ?? "",
        quantity,
        base_unit: p.base_unit,
        last_sale_at: isoOrNull(ultima),
        days_without_sale: ultima ? diasEntre(diaDoInstante(ultima), fimDoPeriodo) : null,
        last_purchase_at: isoOrNull(ultimaCompra.get(k) ?? null),
        unit_cost: unitCost,
        capital: unitCost === null ? null : reais(centavos(quantity * unitCost)),
      };
    })
    .sort((a, b) => a.establishment_name.localeCompare(b.establishment_name, "pt-BR") || a.name.localeCompare(b.name, "pt-BR"));
}

// ---------------------------------------------------------------------------------------------------------------------
// Estoque a custo (C138)
// ---------------------------------------------------------------------------------------------------------------------

export type LinhaDeEstoqueView = IndicesSobreEstoque & {
  establishment_id: string;
  establishment_name: string;
  company_id: string;
  emporio_product_id: string;
  name: string;
  base_unit: string;
  quantity: number;
  unit_cost: number | null;
  custo_estimado: boolean;
  value: number | null;
  situacao: SituacaoDoEstoque;
  sold_qty: number;
  cmv: number;
  lucro_bruto: number;
  contribuicao: number;
  daily_avg: number | null;
  coverage_days: number | null;
};

export type EstoqueDoPeriodoView = {
  periodo: { from: string; to: string };
  linhas: LinhaDeEstoqueView[];
  por_loja: (TotalDeEstoque & { establishment_id: string; name: string })[];
  por_empresa: (TotalDeEstoque & { company_id: string; name: string })[];
  total: TotalDeEstoque;
  sem_vendas: SemVendasItem[];
  gaps: DreGap[];
};

export async function lerEstoqueDoPeriodoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: RelatorioDeVendasInput,
): Promise<ActionResult<EstoqueDoPeriodoView>> {
  const apuracao = await apurarLinhasDoPeriodo(db, ator, input);
  if (!apuracao.ok) return apuracao;
  const { periodo, lojas, linhas: apuradas, gaps: gapsDaApuracao } = apuracao.data;
  const hoje = diaIsoEmBrasilia(new Date());
  const vazio = (): EstoqueDoPeriodoView => ({
    periodo,
    linhas: [],
    por_loja: [],
    por_empresa: [],
    total: somarEstoque([]),
    sem_vendas: [],
    gaps: gapsDaApuracao,
  });
  if (lojas.length === 0) return ok(vazio());

  const lojaIds = lojas.map((l) => l.id);
  const lojasDeEstoque = await db.establishment.findMany({
    where: { id: { in: lojaIds } },
    select: { id: true, name: true, company_id: true, allow_negative_stock: true, archived_at: true },
  });
  const empresas = await db.emporioCompany.findMany({
    where: { id: { in: [...new Set(lojasDeEstoque.map((l) => l.company_id))] } },
    select: { id: true, name: true },
  });
  const nomeDaEmpresa = new Map(empresas.map((e) => [e.id, e.name]));
  const empresaDaLoja = new Map(lojasDeEstoque.map((l) => [l.id, l.company_id]));

  // Idem: `unit_cost` e `custo_estimado` da linha zerada vêm daqui.
  // Q720: o uso e consumo só tem quantidade, e fica fora de todo total em dinheiro.
  const deUso = new Set((await db.emporioProduct.findMany({ where: SO_USO_E_CONSUMO, select: { id: true } })).map((p) => p.id));
  const saldos = (await montarLinhasDeEstoque(delegates(db), lojasDeEstoque, { todosOsPares: true })).filter(
    (s) => !deUso.has(s.emporio_product_id),
  );
  const saldoDe = new Map(saldos.map((s) => [`${s.establishment_id}|${s.emporio_product_id}`, s]));

  // Do período: a apuração 7b, loja a loja e produto a produto.
  const porPar = new Map<string, LinhaApurada[]>();
  for (const l of apuradas) {
    const k = `${l.establishment_id}|${l.emporio_product_id}`;
    const lista = porPar.get(k);
    if (lista) lista.push(l);
    else porPar.set(k, [l]);
  }

  const chaves = new Set<string>(porPar.keys());
  for (const s of saldos) if (s.total_qty !== 0) chaves.add(`${s.establishment_id}|${s.emporio_product_id}`);

  // Produto vendido que o saldo não trouxe (arquivado, saldo zero): nome e unidade vêm do cadastro.
  // A máquina usada não vem de nenhum dos dois, e por isso fica fora das linhas e dos totais.
  const faltantes = [...chaves].filter((k) => !saldoDe.has(k)).map((k) => k.split("|")[1]);
  const cadastro =
    faltantes.length === 0
      ? []
      : await db.emporioProduct.findMany({ where: { ...NAO_E_MAQUINA, ...NAO_E_USO_E_CONSUMO, id: { in: [...new Set(faltantes)] } }, select: { id: true, base_unit: true, product: { select: { name: true } } } });
  const doCadastro = new Map(cadastro.map((p) => [p.id, p]));
  const nomeDaLoja = new Map(lojas.map((l) => [l.id, l.name]));

  const dias = diasCorridosAteHoje(periodo.from, periodo.to, hoje);
  const calculadas: { view: LinhaDeEstoqueView; entrada: EntradaDeTotal }[] = [];
  for (const k of chaves) {
    const [lojaId, produtoId] = k.split("|");
    const s = saldoDe.get(k);
    const cad = doCadastro.get(produtoId);
    if (!s && !cad) continue;
    const quantity = arred3(s?.total_qty ?? 0);
    const unitCost = s?.average_cost ?? null;
    const situacao = situacaoDoEstoque(quantity, unitCost);
    const valorCent = valorDoEstoqueCent(quantity, unitCost, situacao);
    const soma = porPar.has(k) ? somarLinhas(porPar.get(k) as LinhaApurada[], "produto").total : null;
    const cmvCent = soma ? centavos(soma.cmv) : 0;
    const lucroCent = soma ? centavos(soma.lucro_bruto) : 0;
    const contribCent = soma ? centavos(soma.contribuicao) : 0;
    const soldQty = soma ? arred3(soma.quantity) : 0;
    calculadas.push({
      entrada: { situacao, valueCent: valorCent, cmvCent, lucroBrutoCent: lucroCent, contribuicaoCent: contribCent },
      view: {
        establishment_id: lojaId,
        establishment_name: nomeDaLoja.get(lojaId) ?? s?.establishment_name ?? "",
        company_id: empresaDaLoja.get(lojaId) as string,
        emporio_product_id: produtoId,
        name: s?.product_name ?? cad?.product.name ?? "",
        base_unit: s?.base_unit ?? cad?.base_unit ?? "",
        quantity,
        unit_cost: unitCost === null ? null : arred4(unitCost),
        custo_estimado: s?.estimated ?? false,
        value: valorCent === null ? null : reais(valorCent),
        situacao,
        sold_qty: soldQty,
        cmv: reais(cmvCent),
        lucro_bruto: reais(lucroCent),
        contribuicao: reais(contribCent),
        ...indicesSobreEstoque(valorCent, cmvCent, lucroCent, contribCent),
        ...coberturaEmDias(quantity, soldQty, dias),
      },
    });
  }
  calculadas.sort(
    (a, b) =>
      a.view.establishment_name.localeCompare(b.view.establishment_name, "pt-BR") ||
      a.view.name.localeCompare(b.view.name, "pt-BR"),
  );

  const porLoja = lojas.map((l) => ({
    establishment_id: l.id,
    name: l.name,
    ...somarEstoque(calculadas.filter((c) => c.view.establishment_id === l.id).map((c) => c.entrada)),
  }));
  const porEmpresa = [...new Set(lojasDeEstoque.map((l) => l.company_id))]
    .map((id) => ({
      company_id: id,
      name: nomeDaEmpresa.get(id) ?? "",
      ...somarEstoque(calculadas.filter((c) => c.view.company_id === id).map((c) => c.entrada)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const total = somarEstoque(calculadas.map((c) => c.entrada));

  const semVendas = await produtosSemVendas(db, lojas, periodo, hoje);

  const gaps: DreGap[] = [...gapsDaApuracao];
  const ausentes = calculadas.filter((c) => c.view.situacao === "custo_ausente").length;
  if (ausentes > 0) {
    gaps.push({ key: "estoque_custo_ausente", message: `${contagem(ausentes, "linha", "linhas")} com saldo e sem custo: o valor fica fora do total.`, count: ausentes });
  }
  const negativos = calculadas.filter((c) => c.view.situacao === "negativo").length;
  if (negativos > 0) {
    gaps.push({ key: "estoque_negativo", message: `${contagem(negativos, "linha", "linhas")} com saldo negativo: o valor fica fora do total.`, count: negativos });
  }
  const estimados = calculadas.filter((c) => c.view.custo_estimado).length;
  if (estimados > 0) {
    gaps.push({ key: "estoque_custo_estimado", message: `${contagem(estimados, "linha", "linhas")} com custo estimado.`, count: estimados });
  }
  // A máquina vendida fica fora do quadro (peça única distorce giro e cobertura), mas o CMV dela não pode sumir sem aviso.
  // Quem decide o que é máquina é a ficha: par sem saldo e sem cadastro por outro motivo não entra.
  const fichas = await db.emporioUsedMachine.findMany({
    where: { emporio_product_id: { in: [...new Set(apuradas.map((l) => l.emporio_product_id))] } },
    select: { emporio_product_id: true },
  });
  const maquinas = new Set(fichas.map((f) => f.emporio_product_id));
  if (maquinas.size > 0) {
    const cmv = reaisBr(reais(apuradas.filter((l) => maquinas.has(l.emporio_product_id)).reduce((s, l) => s + l.cmvCent, 0)));
    const [frase, sujeito] =
      maquinas.size === 1
        ? ["1 máquina usada vendida no período fica fora deste quadro", "Ela aparece"]
        : [`${maquinas.size} máquinas usadas vendidas no período ficam fora deste quadro`, "Elas aparecem"];
    gaps.push({ key: "maquinas_usadas_fora", message: `${frase}: CMV de ${cmv}. ${sujeito} na aba Itens e na DRE.`, count: maquinas.size });
  }
  gaps.push({ key: "saldo_de_hoje", message: "O estoque é o de hoje; vendas e CMV são do período." });

  return ok({ periodo, linhas: calculadas.map((c) => c.view), por_loja: porLoja, por_empresa: porEmpresa, total, sem_vendas: semVendas, gaps });
}

