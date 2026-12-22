import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigirUma } from "@/lib/emporio/papel";
import { CATEGORIA_TAXAS_CARTAO } from "@/lib/emporio/cartao";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import { CHAVES_FORA_DAS_LINHAS as CHAVES_FORA_DAS_LINHAS_DA_DRE, ENTRA_NA_DRE_PELO_VENCIMENTO } from "@/lib/emporio/entra-na-dre";
import { diaDoInstante, inicioDoMesInstante, lerMes, primeiroDia, somarMeses, textoDoMes, compararMeses, type MesCivil } from "@/lib/emporio/mes";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { apurarLoja } from "@/lib/actions/emporio-resultado";
import { regimeDaEmpresaNoMes } from "@/lib/actions/emporio-configuracoes-resultado";
import { lerFatosDeCaixa } from "@/lib/actions/emporio-dre-caixa";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { RETRATO_PENDENTE } from "@/lib/emporio/fechamento";
import { compararDres, periodoComparado, type ComparacaoDaDre } from "@/lib/emporio/dre-comparacao";
import {
  LINHAS_DE_CAIXA,
  linhaDoLancamento,
  montarLinhasDaDre,
  montarLinhasDeCaixa,
  pesoDoLancamentoCent,
  type DeducaoDaEmpresa,
  type DreGap,
  type DreRegime,
  type DreScope,
  type DreView,
  type FatoDeCaixa,
  type FatosDaDre,
  type LancamentoDaDre,
  type LinhaDeLancamento,
} from "@/lib/emporio/dre";

/**
 * Meu Empório, Entrega 7a (C122, C123, C125): a DRE de competência. Os fatos saem das mesmas contas do quadro do
 * Resultado (`apurarLoja`) mais os lançamentos do Empório classificados pelo subcentro; a conta das linhas é a
 * função pura de `@/lib/emporio/dre`. Mês com o resultado fechado lê os fatos gravados no retrato (`dre.versao 2`).
 * Nada é gravado aqui.
 */

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const MAXIMO_DE_MESES = 12;
const MAXIMO_DA_ORIGEM = 500;

/**
 * As chaves de sistema que NÃO viram linha de lançamento, porque já entram por outro caminho ou não são resultado:
 * `mercadorias` (o custo vem do CMV), `vendas` e `acordo` (a receita já é a venda), `devolucoes` (já é a devolução),
 * `entre_empresas_*` (fora do resultado), `diferenca_caixa_*` (a conferência entra pelas perdas do quadro e a
 * diferença de sangria e malote pelo fato `diferencaEntregaCent`) e `estoque_maquinas_usadas` (o custo da máquina
 * vem do CMV quando ela é vendida).
 */
const CHAVES_FORA_DAS_LINHAS = new Set(CHAVES_FORA_DAS_LINHAS_DA_DRE);

type Janela = { de: Date; ate: Date };
const janelaDoMes = (mes: MesCivil): Janela => ({ de: inicioDoMesInstante(mes), ate: inicioDoMesInstante(somarMeses(mes, 1)) });
const diaTexto = (d: Date) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------------------------------
// Classificação efetiva
// ---------------------------------------------------------------------------------------------------------------------

type Classe = { behavior: LancamentoDaDre["behavior"]; nature: LancamentoDaDre["nature"]; cash: boolean | null };

export async function carregarClassificador(db: TenantPrismaClient) {
  const centros = new Map(
    (await db.emporioCostCenter.findMany({ select: { id: true, name: true, parent_id: true, system_key: true } })).map((c) => [c.id, c]),
  );
  const vigencias = new Map<string, { valid_from: string; behavior: Classe["behavior"]; nature: Classe["nature"]; cash: boolean | null }[]>();
  const linhas = await db.emporioCostCenterClassification.findMany({
    orderBy: [{ valid_from: "desc" }, { id: "asc" }],
    select: { cost_center_id: true, valid_from: true, behavior: true, nature: true, cash: true },
  });
  for (const l of linhas) {
    const lista = vigencias.get(l.cost_center_id) ?? [];
    lista.push({ valid_from: diaTexto(l.valid_from), behavior: l.behavior, nature: l.nature, cash: l.cash });
    vigencias.set(l.cost_center_id, lista);
  }
  /** A vigência de maior `valid_from` que já começou no dia; campo nulo herda do pai. */
  const doSubcentro = (centroId: string, dia: string): Classe => {
    const saida: Classe = { behavior: null, nature: null, cash: null };
    let atual: string | null = centroId;
    let guarda = 0;
    while (atual && guarda++ < 20) {
      const v = (vigencias.get(atual) ?? []).find((x) => x.valid_from <= dia);
      if (v) {
        if (saida.behavior === null) saida.behavior = v.behavior;
        if (saida.nature === null) saida.nature = v.nature;
        if (saida.cash === null) saida.cash = v.cash;
      }
      atual = centros.get(atual)?.parent_id ?? null;
    }
    return saida;
  };
  return { centros, doSubcentro };
}
export type Classificador = Awaited<ReturnType<typeof carregarClassificador>>;

// ---------------------------------------------------------------------------------------------------------------------
// Fatos do mês
// ---------------------------------------------------------------------------------------------------------------------

export const SELECAO_LANCAMENTO = {
  id: true,
  entry_type: true,
  amount: true,
  category: true,
  due_date: true,
  emporio_manual_description: true,
  emporio_cost_center_id: true,
  emporio_override_behavior: true,
  emporio_override_nature: true,
  emporio_override_cash: true,
  related_id: true,
  sale_variable_expense: { select: { sale_id: true } },
  fixed_occurrence: { select: { template: { select: { name: true } } } },
} satisfies Prisma.FinancialEntrySelect;

export type LinhaDeLancamentoBruta = {
  id: string;
  entry_type: "income" | "expense";
  amount: unknown;
  category: string | null;
  due_date: Date | null;
  emporio_manual_description: string | null;
  emporio_cost_center_id: string | null;
  emporio_override_behavior: Classe["behavior"];
  emporio_override_nature: Classe["nature"];
  emporio_override_cash: boolean | null;
  fixed_occurrence: { template: { name: string } } | null;
};

/** O lançamento no formato da DRE, ou nulo se a chave de sistema dele já entra por outro caminho. */
export function lancamentoDaDre(e: LinhaDeLancamentoBruta, data: string, c: Classificador): LancamentoDaDre | null {
  const centro = e.emporio_cost_center_id ? c.centros.get(e.emporio_cost_center_id) : undefined;
  const sistema = centro?.system_key ?? null;
  if (sistema && CHAVES_FORA_DAS_LINHAS.has(sistema)) return null;
  const base = e.emporio_cost_center_id ? c.doSubcentro(e.emporio_cost_center_id, data) : { behavior: null, nature: null, cash: null };
  return {
    id: e.id,
    data,
    descricao: e.fixed_occurrence?.template.name ?? e.emporio_manual_description ?? e.category ?? "Lançamento",
    tipo: e.entry_type,
    cent: centavos(decToNum(e.amount) ?? 0),
    centro_id: centro?.id ?? null,
    centro: centro?.name ?? "",
    centro_pai: centro?.parent_id ? (c.centros.get(centro.parent_id)?.name ?? null) : null,
    sistema,
    // A exceção do lançamento vence; o que ela deixa em branco herda o subcentro (C122).
    behavior: e.emporio_override_behavior ?? base.behavior,
    nature: e.emporio_override_nature ?? base.nature,
    cash: e.emporio_override_cash ?? base.cash,
  };
}

async function fatosDaLoja(db: TenantPrismaClient, companyId: string, lojaId: string, mes: MesCivil, c: Classificador): Promise<FatosDaDre> {
  const janela = janelaDoMes(mes);
  const apuracao = await apurarLoja(db, lojaId, mes, janela);
  const vendas = await db.emporioSale.findMany({
    where: { establishment_id: lojaId, status: "concluida", sold_at: { gte: janela.de, lt: janela.ate } },
    select: { id: true, sold_at: true, net_amount: true, discount_amount: true },
  });
  let brutoCent = 0;
  let descontosCent = 0;
  for (const v of vendas) {
    const liquido = centavos(decToNum(v.net_amount) ?? 0);
    const desconto = centavos(decToNum(v.discount_amount) ?? 0);
    brutoCent += liquido + desconto;
    descontosCent += desconto;
  }
  const diaDaVenda = new Map(vendas.map((v) => [v.id, diaDoInstante(v.sold_at)]));
  const ids = vendas.map((v) => v.id);

  // Competência: o título ligado à venda (frete, taxa de cartão, "Vendeu, Pagou") cai no dia da venda; os demais, no vencimento.
  const ligados =
    ids.length === 0
      ? []
      : await db.financialEntry.findMany({
          where: {
            related_module: "emporio",
            status: { not: "cancelled" },
            OR: [
              { sale_variable_expense: { is: { sale_id: { in: ids } } } },
              { category: { in: [CATEGORIA_FRETE, CATEGORIA_TAXAS_CARTAO] }, related_id: { in: ids } },
            ],
          },
          select: SELECAO_LANCAMENTO,
        });
  const pelaData = await db.financialEntry.findMany({
    where: {
      AND: [
        ENTRA_NA_DRE_PELO_VENCIMENTO,
        { establishment_id: lojaId, due_date: { gte: primeiroDia(mes), lt: primeiroDia(somarMeses(mes, 1)) } },
      ],
    },
    select: SELECAO_LANCAMENTO,
  });
  const lancamentos: LancamentoDaDre[] = [];
  for (const e of ligados) {
    const dia = diaDaVenda.get(e.sale_variable_expense?.sale_id ?? e.related_id ?? "");
    if (!dia) continue;
    const l = lancamentoDaDre(e as LinhaDeLancamentoBruta, dia, c);
    if (l) lancamentos.push(l);
  }
  for (const e of pelaData) {
    const l = lancamentoDaDre(e as LinhaDeLancamentoBruta, diaTexto(e.due_date as Date), c);
    if (l) lancamentos.push(l);
  }

  // Diferença de sangria e malote confirmados no mês: a conferência de caixa já está nas perdas do quadro, estas não.
  const entregas = await db.cashHandover.findMany({
    where: { establishment_id: lojaId, confirmed_at: { gte: janela.de, lt: janela.ate }, difference: { not: null } },
    select: { difference: true },
  });
  const diferencaEntregaCent = 0 - entregas.reduce((s, e) => s + centavos(decToNum(e.difference) ?? 0), 0);

  return {
    company_id: companyId,
    establishment_id: lojaId,
    mes: textoDoMes(mes),
    brutoCent,
    descontosCent,
    devolvidoCent: apuracao.devolvidoCent,
    custoCent: apuracao.custoCent,
    ajusteCartaoCent: apuracao.ajusteCartaoCent,
    perdasCent: apuracao.perdasCent,
    diferencaEntregaCent,
    comissaoCent: (apuracao.comissaoVendedorCent ?? 0) + (apuracao.comissaoFranqueadoCent ?? 0),
    freteRecebidoCent: apuracao.freteRecebidoCent,
    boletoJurosCent: apuracao.boletoJurosCent,
    boletoDescontoCent: apuracao.boletoDescontoCent,
    descontoDadoCent: apuracao.descontoDadoCent,
    descontoRecebidoCent: apuracao.descontoRecebidoCent,
    encargosRecebidosCent: apuracao.encargosRecebidosCent,
    encargosPagosCent: apuracao.encargosPagosCent,
    itensEstimados: apuracao.itensEstimados,
    perdaSemCusto: apuracao.perdaSemCusto,
    lancamentos,
  };
}

/** O bloco "sem loja" da empresa: lançamentos com `emporio_company_id` e sem loja, pelo vencimento. Só lançamentos. */
async function fatosSemLoja(db: TenantPrismaClient, companyId: string, mes: MesCivil, c: Classificador): Promise<FatosDaDre> {
  const linhas = await db.financialEntry.findMany({
    where: {
      related_module: "emporio",
      status: { not: "cancelled" },
      establishment_id: null,
      emporio_company_id: companyId,
      due_date: { gte: primeiroDia(mes), lt: primeiroDia(somarMeses(mes, 1)) },
    },
    select: SELECAO_LANCAMENTO,
  });
  const lancamentos: LancamentoDaDre[] = [];
  for (const e of linhas) {
    const l = lancamentoDaDre(e as LinhaDeLancamentoBruta, diaTexto(e.due_date as Date), c);
    if (l) lancamentos.push(l);
  }
  return {
    company_id: companyId,
    establishment_id: null,
    mes: textoDoMes(mes),
    brutoCent: 0,
    descontosCent: 0,
    devolvidoCent: 0,
    custoCent: 0,
    ajusteCartaoCent: 0,
    perdasCent: 0,
    diferencaEntregaCent: 0,
    freteRecebidoCent: 0,
    boletoJurosCent: 0,
    boletoDescontoCent: 0,
    descontoDadoCent: 0,
    descontoRecebidoCent: 0,
    encargosRecebidosCent: 0,
    encargosPagosCent: 0,
    itensEstimados: 0,
    perdaSemCusto: 0,
    lancamentos,
  };
}

/** O que o retrato do fechamento econômico congela (C125): os fatos de cada loja da empresa e o bloco "sem loja". */
export type DreDoRetrato = {
  versao: 2;
  lojas: FatosDaDre[];
  sem_loja: FatosDaDre;
  /** O regime e a dedução da empresa no mês, congelados com os fatos. */
  deducoes: DeducaoDaEmpresa[];
};

export async function fatosParaORetrato(
  db: TenantPrismaClient,
  empresaId: string,
  lojas: { id: string }[],
  mes: MesCivil,
): Promise<DreDoRetrato> {
  const c = await carregarClassificador(db);
  const fatos: FatosDaDre[] = [];
  for (const l of lojas) fatos.push(await fatosDaLoja(db, empresaId, l.id, mes, c));
  const regra = await regimeDaEmpresaNoMes(db, empresaId, mes);
  return {
    versao: 2,
    lojas: fatos,
    sem_loja: await fatosSemLoja(db, empresaId, mes, c),
    deducoes: [{ company_id: empresaId, mes: textoDoMes(mes), regime: regra.regime, pct: regra.sales_deduction_pct }],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------------------------------------------------

export type DreInput = { scope: string; id?: string; from: string; to: string; regime: string };

type Carga = {
  scope: DreScope;
  regime: DreRegime;
  from: string;
  to: string;
  meses: MesCivil[];
  lojas: { id: string; name: string; company_id: string }[];
  fatos: FatosDaDre[];
  /** Só no regime de caixa (C124): o dinheiro que entrou e saiu. */
  fatosDeCaixa: FatoDeCaixa[];
  deducoes: DeducaoDaEmpresa[];
  gaps: DreGap[];
  classificador: Classificador | null;
};

const REGIMES: readonly string[] = ["competencia", "caixa"];
const ESCOPOS: readonly string[] = ["consolidada", "empresa", "loja"];

async function carregar(db: TenantPrismaClient, ator: Ator, input: DreInput): Promise<ActionResult<Carga>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "ver a DRE");
  if (neg) return neg;
  if (!ESCOPOS.includes(input?.scope)) return fail("VALIDATION_ERROR", "Escolha consolidada, empresa ou loja.", 422, "scope");
  if (!REGIMES.includes(input?.regime)) return fail("VALIDATION_ERROR", "Escolha competência ou caixa.", 422, "regime");
  const de = lerMes(input?.from);
  if (!de) return fail("VALIDATION_ERROR", "Informe o mês inicial no formato AAAA-MM.", 422, "from");
  const ate = lerMes(input?.to);
  if (!ate) return fail("VALIDATION_ERROR", "Informe o mês final no formato AAAA-MM.", 422, "to");
  const n = compararMeses(ate, de) + 1;
  if (n < 1) return fail("VALIDATION_ERROR", "O mês final não pode ser anterior ao inicial.", 422, "to");
  if (n > MAXIMO_DE_MESES) return fail("VALIDATION_ERROR", `O período vai de 1 a ${MAXIMO_DE_MESES} meses.`, 422, "to");
  const scope = input.scope as DreScope;
  const regime = input.regime as DreRegime;
  const id = typeof input.id === "string" ? input.id.trim() : "";

  const visiveis = await lojasDoAtor(db, ator);
  if (scope !== "loja" && visiveis) {
    return fail("FORBIDDEN", "Só o dono, o gerente geral e o financeiro veem a DRE da empresa e a consolidada.", 403, "scope");
  }
  // Na competência as lojas arquivadas entram: o que elas venderam num mês aberto continua sendo da empresa (como no caixa).
  const todasAsLojas = await db.establishment.findMany({
    select: { id: true, name: true, company_id: true },
    orderBy: { name: "asc" },
  });
  let lojas = todasAsLojas;
  let empresas: string[];
  if (scope === "loja") {
    const l = id ? todasAsLojas.find((x) => x.id === id) : undefined;
    if (!l || (visiveis && !visiveis.has(l.id))) return fail("NOT_FOUND", "Loja não encontrada.", 404, "id");
    lojas = [l];
    empresas = [l.company_id];
  } else if (scope === "empresa") {
    const e = id ? await db.emporioCompany.findFirst({ where: { id }, select: { id: true } }) : null;
    if (!e) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "id");
    lojas = todasAsLojas.filter((x) => x.company_id === e.id);
    empresas = [e.id];
  } else {
    empresas = [...new Set(todasAsLojas.map((x) => x.company_id))];
  }

  const meses: MesCivil[] = [];
  for (let i = 0; i < n; i++) meses.push(somarMeses(de, i));

  if (regime === "caixa") {
    // C124: caixa lê sempre ao vivo do extrato, mesmo em mês fechado (o fechamento financeiro já protege as linhas dele).
    const doCaixa = await lerFatosDeCaixa(db, ator, {
      scope,
      lojaId: scope === "loja" ? lojas[0].id : null,
      empresas,
      meses,
      classificador: await carregarClassificador(db),
    });
    if (!doCaixa.ok) return doCaixa;
    return ok({ scope, regime, from: textoDoMes(de), to: textoDoMes(ate), meses, lojas, fatos: [], fatosDeCaixa: doCaixa.data, deducoes: [], gaps: [], classificador: null });
  }

  const fechamentos = await db.emporioPeriodClose.findMany({
    where: { company_id: { in: empresas }, month: { in: meses.map(textoDoMes) }, kind: "economico", reopened_at: null },
    orderBy: { closed_at: "desc" },
    select: { company_id: true, month: true, snapshot: true },
  });
  const fechadoDe = new Map<string, unknown>();
  for (const f of fechamentos) {
    // C150: o retrato ainda não foi calculado (o fechamento acabou de ser gravado): vale o dado vivo, sem a lacuna de "antes da DRE".
    if ((f.snapshot as Record<string, unknown> | null)?.[RETRATO_PENDENTE] === true) continue;
    if (!fechadoDe.has(`${f.company_id}|${f.month}`)) fechadoDe.set(`${f.company_id}|${f.month}`, f.snapshot);
  }

  let classificador: Classificador | null = null;
  const comClassificador = async () => (classificador ??= await carregarClassificador(db));
  const fatos: FatosDaDre[] = [];
  const deducoes: DeducaoDaEmpresa[] = [];
  let antesDaDre = 0;
  const comSemLoja = scope !== "loja";

  for (const mes of meses) {
    const mesTxt = textoDoMes(mes);
    for (const empresaId of empresas) {
      const lojasDaEmpresa = lojas.filter((l) => l.company_id === empresaId);

      const chave = `${empresaId}|${mesTxt}`;
      const snap = fechadoDe.has(chave) ? (fechadoDe.get(chave) as { dre?: Partial<DreDoRetrato> } | null) : undefined;
      const congelado = snap?.dre && snap.dre.versao === 2 && Array.isArray(snap.dre.lojas) && snap.dre.sem_loja ? (snap.dre as DreDoRetrato) : null;
      if (snap !== undefined && !congelado) antesDaDre++;

      // Mês fechado: o regime e a dedução gravados no retrato valem; senão, a vigência de hoje.
      const gravada = congelado && Array.isArray(congelado.deducoes) ? congelado.deducoes.find((d) => d.company_id === empresaId && d.mes === mesTxt) : undefined;
      if (gravada) deducoes.push(gravada);
      else {
        const r = await regimeDaEmpresaNoMes(db, empresaId, mes);
        deducoes.push({ company_id: empresaId, mes: mesTxt, regime: r.regime, pct: r.sales_deduction_pct });
      }

      if (congelado) {
        for (const l of lojasDaEmpresa) {
          const g = congelado.lojas.find((x) => x.establishment_id === l.id);
          fatos.push(g ?? (await fatosDaLoja(db, empresaId, l.id, mes, await comClassificador())));
        }
        if (comSemLoja) fatos.push(congelado.sem_loja);
      } else {
        for (const l of lojasDaEmpresa) fatos.push(await fatosDaLoja(db, empresaId, l.id, mes, await comClassificador()));
        if (comSemLoja) fatos.push(await fatosSemLoja(db, empresaId, mes, await comClassificador()));
      }
    }
  }

  const gaps: DreGap[] = [];
  if (antesDaDre > 0) {
    gaps.push({ key: "mes_fechado_antes_da_dre", message: "Mês fechado antes da DRE: números calculados agora.", count: antesDaDre });
  }
  if (scope === "consolidada") {
    // Lançamento sem loja e sem empresa não pertence a nenhuma DRE de empresa: fica fora das linhas, mas a lacuna avisa.
    const orfaos = await db.financialEntry.findMany({
      where: {
        related_module: "emporio",
        status: { not: "cancelled" },
        establishment_id: null,
        emporio_company_id: null,
        due_date: { gte: primeiroDia(de), lt: primeiroDia(somarMeses(ate, 1)) },
      },
      select: { amount: true },
    });
    if (orfaos.length > 0) {
      gaps.push({
        key: "lancamentos_sem_empresa",
        message: "Há lançamentos do Empório sem loja e sem empresa no período: eles não entram nas linhas.",
        count: orfaos.length,
        total: orfaos.reduce((t, e) => t + centavos(decToNum(e.amount) ?? 0), 0) / 100,
      });
    }
  }
  return ok({ scope, regime, from: textoDoMes(de), to: textoDoMes(ate), meses, lojas, fatos, fatosDeCaixa: [], deducoes, gaps, classificador });
}

/** C125: a DRE do período, por escopo (consolidada, empresa ou loja). Competência lê o retrato quando o mês está fechado. */
export async function lerDreAction(db: TenantPrismaClient, ator: Ator, input: DreInput): Promise<ActionResult<DreView>> {
  const c = await carregar(db, ator, input);
  if (!c.ok) return c;
  const { scope, regime, from, to, fatos, fatosDeCaixa, deducoes, gaps } = c.data;
  if (regime === "caixa") return ok(montarLinhasDeCaixa(fatosDeCaixa, { scope, from, to, regime, deducoes }));
  const view = montarLinhasDaDre(fatos, { scope, from, to, regime, deducoes });
  view.gaps.push(...gaps);
  return ok(view);
}

// ---------------------------------------------------------------------------------------------------------------------
// Comparações (C133, Q438)
// ---------------------------------------------------------------------------------------------------------------------

export type ComparacaoInput = DreInput & {
  compare: string;
  compare_from?: string;
  compare_to?: string;
  harvest_id?: string;
  compare_scope?: string;
  compare_id?: string;
};

export type ComparacaoView = ComparacaoDaDre & { base: DreView; comparado: DreView; comparado_rotulo: string };

const COMPARACOES: readonly string[] = ["periodo_anterior", "ano_anterior", "periodo", "safra", "escopo"];

const mesBR = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
const periodoBR = (de: string, ate: string) => (de === ate ? mesBR(de) : `${mesBR(de)} a ${mesBR(ate)}`);

/** C133: a DRE da base contra outra (período anterior, ano anterior, período livre, safra ou outro escopo), mês a mês. */
export async function lerComparacaoDaDreAction(db: TenantPrismaClient, ator: Ator, input: ComparacaoInput): Promise<ActionResult<ComparacaoView>> {
  if (!COMPARACOES.includes(input?.compare)) {
    return fail("VALIDATION_ERROR", "Escolha período anterior, ano anterior, período livre, safra ou outro escopo.", 422, "compare");
  }
  const base = await lerDreAction(db, ator, input);
  if (!base.ok) return base;

  let periodo: { from: string; to: string };
  let escopo = { scope: input.scope, id: input.id };
  let rotulo: string;
  const arredondada = { valor: false };

  if (input.compare === "escopo") {
    const cs = typeof input.compare_scope === "string" ? input.compare_scope.trim() : "";
    if (!cs) return fail("VALIDATION_ERROR", "Escolha consolidada, empresa ou loja para comparar.", 422, "compare_scope");
    escopo = { scope: cs, id: typeof input.compare_id === "string" ? input.compare_id : undefined };
    periodo = { from: base.data.from, to: base.data.to };
    rotulo = "";
  } else {
    let safra: { starts_on: string; ends_on: string } | undefined;
    let nomeDaSafra = "";
    if (input.compare === "safra") {
      const id = typeof input.harvest_id === "string" ? input.harvest_id.trim() : "";
      if (!id) return fail("VALIDATION_ERROR", "Escolha a safra.", 422, "harvest_id");
      const h = await db.emporioHarvest.findFirst({ where: { id }, select: { name: true, starts_on: true, ends_on: true } });
      if (!h) return fail("NOT_FOUND", "Safra não encontrada.", 404, "harvest_id");
      safra = { starts_on: diaTexto(h.starts_on), ends_on: diaTexto(h.ends_on) };
      nomeDaSafra = h.name;
    }
    const p = periodoComparado(input.compare, base.data, { compare_from: input.compare_from, compare_to: input.compare_to, safra });
    if ("erro" in p) return fail("VALIDATION_ERROR", p.erro, 422, p.field);
    periodo = p;
    arredondada.valor = p.arredondada;
    const rotuloDoPeriodo = periodoBR(p.from, p.to);
    rotulo =
      input.compare === "periodo_anterior"
        ? `Período anterior: ${rotuloDoPeriodo}`
        : input.compare === "ano_anterior"
          ? `Mesmo período do ano anterior: ${rotuloDoPeriodo}`
          : input.compare === "periodo"
            ? `Período livre: ${rotuloDoPeriodo}`
            : `Safra ${nomeDaSafra}: ${rotuloDoPeriodo}`;
  }

  const comp = await lerDreAction(db, ator, { scope: escopo.scope, id: escopo.id, from: periodo.from, to: periodo.to, regime: input.regime });
  if (!comp.ok) {
    if (input.compare !== "escopo") return comp;
    // O lado comparado fala pelo campo dele: o escopo e o id dele são `compare_scope` e `compare_id`.
    const field = comp.field === "scope" ? "compare_scope" : comp.field === "id" ? "compare_id" : comp.field;
    return fail(comp.code, comp.message, comp.status, field);
  }

  if (input.compare === "escopo") {
    let nome = "Consolidada";
    if (escopo.scope === "empresa") nome = (await db.emporioCompany.findFirst({ where: { id: escopo.id ?? "" }, select: { name: true } }))?.name ?? "Empresa";
    else if (escopo.scope === "loja") nome = (await db.establishment.findFirst({ where: { id: escopo.id ?? "" }, select: { name: true } }))?.name ?? "Loja";
    rotulo = `${nome}, ${periodoBR(periodo.from, periodo.to)}`;
  }

  const hoje = diaIsoEmBrasilia(new Date());
  const c = compararDres(base.data, comp.data, hoje);
  if (arredondada.valor) {
    c.avisos.push({ key: "safra_arredondada", message: "A safra não começa no dia 1 ou não termina no último dia: a comparação conta os meses inteiros que ela toca." });
  }
  return ok({ base: base.data, comparado: comp.data, comparado_rotulo: rotulo, ...c });
}

// ---------------------------------------------------------------------------------------------------------------------
// Origem
// ---------------------------------------------------------------------------------------------------------------------

export type OrigemDaDreItem = {
  /** `movimento` e `cartao` são as linhas de dinheiro da DRE de caixa. */
  kind: "venda" | "devolucao" | "lancamento" | "conferencia" | "entrega" | "perda" | "transferencia" | "movimento" | "cartao";
  id: string;
  date: string;
  description: string;
  amount: number;
  /** A tela que já existe para o item; nulo quando não há (entrega, conferência, perda e transferência). */
  href: string | null;
};

export type OrigemDaDreView = { line: string; items: OrigemDaDreItem[]; total_count: number; truncated: boolean };

export type OrigemInput = DreInput & { line: string; cost_center_id?: string };

const LINHAS_DE_LANCAMENTO: readonly LinhaDeLancamento[] = [
  "despesas_variaveis",
  "outras_receitas",
  "receitas_sem_classificacao",
  "despesas_fixas",
  "sem_classificacao",
  "depreciacao",
  "resultado_financeiro",
  "tributos",
];
const LINHAS_DE_VENDA = ["valor_bruto", "descontos", "devolucoes", "valor_vendido", "receita_liquida", "cmv"] as const;

/** C125: as vendas, devoluções, lançamentos e diferenças que formam uma linha da DRE, até 500, com o link de cada um. */
export async function lerOrigemDaLinhaDaDreAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: OrigemInput,
): Promise<ActionResult<OrigemDaDreView>> {
  const linha = typeof input?.line === "string" ? input.line.trim() : "";
  if (input?.regime === "caixa") return lerOrigemDaLinhaDeCaixa(db, ator, input, linha);
  const ehLancamento = (LINHAS_DE_LANCAMENTO as readonly string[]).includes(linha);
  const ehVenda = (LINHAS_DE_VENDA as readonly string[]).includes(linha);
  if (!ehLancamento && !ehVenda && linha !== "perdas") {
    return fail("VALIDATION_ERROR", "Essa linha é um resultado calculado: abra uma linha de valor.", 422, "line");
  }
  const c = await carregar(db, ator, input);
  if (!c.ok) return c;
  const { fatos, lojas, meses } = c.data;
  const itens: OrigemDaDreItem[] = [];

  if (ehLancamento) {
    const centro = typeof input.cost_center_id === "string" && input.cost_center_id.trim() ? input.cost_center_id.trim() : null;
    for (const l of fatos.flatMap((f) => f.lancamentos)) {
      if (linhaDoLancamento(l) !== linha) continue;
      if (centro && l.centro_id !== centro) continue;
      itens.push({
        kind: "lancamento",
        id: l.id,
        date: l.data,
        description: l.centro ? `${l.descricao} (${l.centro})` : l.descricao,
        amount: pesoDoLancamentoCent(l) / 100,
        href: `/emporio/financeiro/lancamentos/${l.id}`,
      });
    }
  } else {
    // Vendas, devoluções e perdas são lidas vivas: o retrato congela os totais, não a lista.
    const idsDasLojas = new Set(fatos.filter((f) => f.establishment_id).map((f) => f.establishment_id as string));
    const lojasLidas = lojas.filter((l) => idsDasLojas.has(l.id));
    for (const mes of meses) {
      const j = janelaDoMes(mes);
      for (const l of lojasLidas) {
        if (ehVenda) await origemDeVendas(db, l.id, j, linha, itens);
        else await origemDePerdas(db, l.id, j, itens);
      }
    }
  }

  itens.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return ok({ line: linha, items: itens.slice(0, MAXIMO_DA_ORIGEM), total_count: itens.length, truncated: itens.length > MAXIMO_DA_ORIGEM });
}

/** C124: os movimentos de dinheiro que formam uma linha de caixa (o valor de cada um é o seu peso na linha), até 500. */
async function lerOrigemDaLinhaDeCaixa(
  db: TenantPrismaClient,
  ator: Ator,
  input: OrigemInput,
  linha: string,
): Promise<ActionResult<OrigemDaDreView>> {
  if (!(LINHAS_DE_CAIXA as readonly string[]).includes(linha)) {
    return fail("VALIDATION_ERROR", "Essa linha é um resultado calculado ou não existe no caixa: abra uma linha de valor.", 422, "line");
  }
  const c = await carregar(db, ator, input);
  if (!c.ok) return c;
  const centro = typeof input.cost_center_id === "string" && input.cost_center_id.trim() ? input.cost_center_id.trim() : null;
  // Linha de entrada soma o efeito no caixa; as de saída, o inverso (a grandeza positiva), como na linha.
  const sinal = linha === "entradas_vendas" || linha === "recebimentos_prazo" || linha === "outras_entradas" || linha === "entre_empresas" ? 1 : -1;
  const itens: OrigemDaDreItem[] = [];
  for (const f of c.data.fatosDeCaixa) {
    if (f.linha !== linha) continue;
    if (centro && f.centro_id !== centro) continue;
    itens.push({
      kind: f.kind,
      id: f.id,
      date: f.data,
      description: f.centro ? `${f.descricao} (${f.centro})` : f.descricao,
      amount: (sinal * f.cent) / 100,
      href: f.entry_id ? `/emporio/financeiro/lancamentos/${f.entry_id}` : f.sale_id ? `/emporio/vendas/${f.sale_id}` : null,
    });
  }
  itens.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return ok({ line: linha, items: itens.slice(0, MAXIMO_DA_ORIGEM), total_count: itens.length, truncated: itens.length > MAXIMO_DA_ORIGEM });
}

async function origemDeVendas(db: TenantPrismaClient, lojaId: string, j: Janela, linha: string, itens: OrigemDaDreItem[]) {
  const comVendas = linha !== "devolucoes";
  const comDevolucoes = linha === "devolucoes" || linha === "valor_vendido" || linha === "receita_liquida" || linha === "cmv";
  if (comVendas) {
    const vendas = await db.emporioSale.findMany({
      where: { establishment_id: lojaId, status: "concluida", sold_at: { gte: j.de, lt: j.ate } },
      select: { id: true, number: true, sold_at: true, net_amount: true, discount_amount: true, items: { select: { unit_cost: true, base_qty: true } } },
    });
    for (const v of vendas) {
      const liquido = centavos(decToNum(v.net_amount) ?? 0);
      const desconto = centavos(decToNum(v.discount_amount) ?? 0);
      const custo = v.items.reduce((s, i) => s + Math.round((decToNum(i.unit_cost) ?? 0) * (decToNum(i.base_qty) ?? 0) * 100), 0);
      const cent = linha === "valor_bruto" ? liquido + desconto : linha === "descontos" ? desconto : linha === "cmv" ? custo : liquido;
      if (linha === "descontos" && desconto === 0) continue;
      itens.push({
        kind: "venda",
        id: v.id,
        date: diaDoInstante(v.sold_at),
        description: `Venda nº ${String(v.number).padStart(6, "0")}`,
        amount: cent / 100,
        href: `/emporio/vendas/${v.id}`,
      });
    }
  }
  if (comDevolucoes) {
    const devolucoes = await db.emporioSaleReturn.findMany({
      where: { returned_at: { gte: j.de, lt: j.ate }, sale: { establishment_id: lojaId } },
      select: {
        id: true,
        sale_id: true,
        returned_at: true,
        amount: true,
        sale: { select: { number: true } },
        items: { select: { base_qty: true, sale_item: { select: { unit_cost: true } } } },
      },
    });
    for (const d of devolucoes) {
      const custo = d.items.reduce((s, i) => s + Math.round((decToNum(i.sale_item.unit_cost) ?? 0) * (decToNum(i.base_qty) ?? 0) * 100), 0);
      const valor = centavos(decToNum(d.amount) ?? 0);
      // A devolução tira da receita (sinal negativo) e do CMV (sinal negativo); na linha "Devoluções" é a grandeza positiva.
      const cent = linha === "devolucoes" ? valor : linha === "cmv" ? -custo : -valor;
      itens.push({
        kind: "devolucao",
        id: d.id,
        date: diaDoInstante(d.returned_at),
        description: `Devolução da venda nº ${String(d.sale.number).padStart(6, "0")}`,
        amount: cent / 100,
        href: `/emporio/vendas/${d.sale_id}`,
      });
    }
  }
}

async function origemDePerdas(db: TenantPrismaClient, lojaId: string, j: Janela, itens: OrigemDaDreItem[]) {
  const entregas = await db.cashHandover.findMany({
    where: { establishment_id: lojaId, confirmed_at: { gte: j.de, lt: j.ate }, difference: { not: null } },
    select: { id: true, confirmed_at: true, difference: true },
  });
  for (const e of entregas) {
    const cent = 0 - centavos(decToNum(e.difference) ?? 0);
    if (cent === 0) continue;
    itens.push({ kind: "entrega", id: e.id, date: diaDoInstante(e.confirmed_at as Date), description: "Diferença da entrega de dinheiro", amount: cent / 100, href: null });
  }
  const conferencias = await db.cashCount.findMany({
    where: { establishment_id: lojaId, counted_at: { gte: j.de, lt: j.ate } },
    select: { id: true, counted_at: true, difference: true },
  });
  for (const c of conferencias) {
    const cent = 0 - centavos(decToNum(c.difference) ?? 0);
    if (cent === 0) continue;
    itens.push({ kind: "conferencia", id: c.id, date: diaDoInstante(c.counted_at), description: "Diferença da conferência de caixa", amount: cent / 100, href: null });
  }
  const perdas = await db.stockMovement.findMany({
    where: { establishment_id: lojaId, movement_type: "perda", canceled_at: null, occurred_at: { gte: j.de, lt: j.ate } },
    select: { id: true, occurred_at: true, quantity: true, unit_cost: true },
  });
  for (const p of perdas) {
    const cent = Math.round((decToNum(p.unit_cost) ?? 0) * (decToNum(p.quantity) ?? 0) * 100);
    itens.push({ kind: "perda", id: p.id, date: diaDoInstante(p.occurred_at), description: "Perda ou quebra de estoque", amount: cent / 100, href: null });
  }
  const transferencias = await db.stockTransfer.findMany({
    where: {
      origin_establishment_id: lojaId,
      received_at: { gte: j.de, lt: j.ate },
      OR: [{ resolution: null }, { resolution: "perda_no_caminho" }],
    },
    select: { id: true, received_at: true, items: { select: { sent_qty: true, received_qty: true, unit_cost: true } } },
  });
  for (const t of transferencias) {
    let cent = 0;
    for (const i of t.items) {
      if (i.received_qty === null) continue;
      cent += Math.round(((decToNum(i.sent_qty) ?? 0) - (decToNum(i.received_qty) ?? 0)) * (decToNum(i.unit_cost) ?? 0) * 100);
    }
    if (cent === 0) continue;
    itens.push({ kind: "transferencia", id: t.id, date: diaDoInstante(t.received_at as Date), description: "Diferença de transferência entre lojas", amount: cent / 100, href: null });
  }
}
