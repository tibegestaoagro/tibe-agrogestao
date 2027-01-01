import { formatarNumero } from "@/lib/emporio/numeracao";
import { encontroVivoDosTitulos, recusaTemEncontro } from "@/lib/emporio/encontro-trava";
import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir, exigirUma, papelDoEmporio, pode, recusarPagamentoDeQuemLanca, lancaSemPagar } from "@/lib/emporio/papel";
import { diferencas, dinheiro, registrarNoHistorico, type MudancaDoHistorico } from "@/lib/emporio/historico";
import { idDoCentroDeSistema } from "@/lib/emporio/estrutura";
import { createLinkedEntry, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { empresaDaLoja, empresaDoTitulo, guardaDoPeriodo, semEfeitoNoPeriodo, type EfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { NOTA_ARQUIVADA, NOTA_VOLTOU_DO_ARQUIVO, NAO_ARQUIVADA, juntarNota, motivoDoArquivamento } from "@/lib/emporio/arquivo-de-conta";
import { exigirFolhaAtiva } from "@/lib/actions/emporio-centros-de-custo";
import { recusaDeContaEmMaquinaVendida, recusaSeMaquina, recusaUseAFicha, type ActionFail } from "@/lib/emporio/maquina";
import { recusaSeUsoEConsumo } from "@/lib/emporio/tipo-do-produto";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { acharLojaParaEscrita } from "@/lib/actions/emporio-estoque";
import { criarEntradaAReceber, lerDevedor } from "@/lib/actions/emporio-receber";
import { randomUUID } from "node:crypto";
import { haviaNoDia, piorSaldoDesde, saldosParaConferir } from "@/lib/actions/emporio-caixa";
import { resolverTurno } from "@/lib/emporio/turno";
import { exigirMesmaEmpresa, exigirMesmaEmpresaDeLojas } from "@/lib/actions/emporio-empresas";
import { recusaDeTituloEntreEmpresas } from "@/lib/emporio/entre-empresas";
import {
  avisarAprovadores,
  contaEmAprovacao,
  EM_APROVACAO,
  viewDoPedidoDePagamento,
  type PedidoDePagamentoView,
} from "@/lib/emporio/pedido-pagamento";
import { avisarFinanceiroDeContaLancada } from "@/lib/emporio/aviso-de-conta-lancada";
import { campoFaltante, NA_CARTEIRA, NOME_DO_STATUS, ROTULO_DO_CAMPO } from "@/lib/emporio/cheque";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import { fimDeHojeEmBrasilia, lerDataDaBaixa } from "@/lib/emporio/data-da-baixa";
import { chaveDaLiquidacaoDePagar, chavesDaLiquidacao } from "@/lib/emporio/chave-da-liquidacao";
import {
  camposDeEncargoParaGravar,
  dinheiroDaBaixa,
  encargosDaBaixa,
  encargosInformados,
  lerAjusteDaBaixa,
  recusaDeDescontoSemPapel,
  pagoLiquido,
  ehInstanteFuturo,
  recusaDeSaldoNegativo,
  type SaldoParaConferir,
  resolverBaixa,
  situacaoDoTitulo,
  temBaixaViva,
  temEncargosOuDesconto,
  type AjusteDaBaixa,
  type Situacao,
  rotuloDoLugar,
} from "@/lib/emporio/baixas";
import { conferirEncargosDaBaixa, type ConferenciaDeEncargos } from "@/lib/actions/emporio-encargos";
import { dataCalendario, diaIsoEmBrasilia, ehDataCalendario, inicioDoDiaEmSaoPaulo, periodoDeDatasEmSaoPaulo } from "@/lib/dia-calendario";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { normalizar } from "@/lib/emporio/dinheiro-telas";
import { doFornecedorOuPessoa, vencimentoDoPeriodo } from "@/lib/emporio/contas-por-loja";
import { conferirPeriodo, type Faixa, type Periodo } from "@/lib/emporio/periodo";
import { CATEGORIAS_RESERVADAS } from "@/lib/emporio/vendeu-pagou";
import { faturamentoLiquidoDoMes } from "@/lib/emporio/faturamento";
import {
  CRITERIOS_AUTOMATICOS,
  ehCriterioAutomatico,
  ratearPorPeso,
  RATEIO_ROTULO_SERVIDOR,
  type CriterioAutomatico,
  type SplitKind,
} from "@/lib/emporio/rateio";
import {
  compararMeses,
  diaDoMes,
  lerMes,
  mesAtualEmBrasilia,
  mesDaData,
  primeiroDia,
  somarMeses,
  textoDoMes,
  type MesCivil,
} from "@/lib/emporio/mes";

/**
 * Empório: regras do "Vendeu, Pagou", despesa fixa e contas a pagar (Q97 a Q100).
 * Cada action confere o papel, e quem tem vínculo a lojas só enxerga as dele. A conta é `FinancialEntry`, a baixa
 * `FinancialPayment` e a saída `CashMovement`; saldo não se grava. A validação não depende do Zod da rota.
 */

type Tx = Prisma.TransactionClient;

const NAO_ACHADO = (o: string, field?: string) => fail("NOT_FOUND", `${o} não encontrado.`, 404, field);

/** C18: o lançamento direto nasce liquidado; só se desfaz estornando a baixa dele. */
const LANCAMENTO_DIRETO = () =>
  fail("DIRECT_ENTRY", "O lançamento direto não se muda: estorne a baixa dele.", 409, "entry_id");

const arred2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;
const arred4 = (n: number) => Math.round(n * 10000) / 10000;
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const idOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const diaIso = (d: Date) => d.toISOString().slice(0, 10);

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

export class RecusaDespesa extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa de despesa");
  }
}

/** C107: roda DENTRO da transação da escrita; mês fechado recusa com `PERIODO_FECHADO` e desfaz tudo. */
async function guardarPeriodo(tx: Tx, efeitos: EfeitoNoPeriodo[]): Promise<void> {
  const r = await guardaDoPeriodo(tx as unknown as TenantTransactionClient, efeitos);
  if (!r.ok) throw new RecusaDespesa(r);
}

const empresaDaLojaNaTx = (tx: Tx, lojaId: string) => empresaDaLoja(tx as unknown as TenantTransactionClient, lojaId);

/**
 * C107, C147: o mês em que cada título (despesa ou receita) está HOJE, pelo `due_date`; a data nova entra à parte.
 * O cancelado entra de propósito: refazê-lo o traz de volta para o mês.
 */
async function efeitosEconomicosDosTitulos(tx: Tx, entryIds: string[], field: string): Promise<EfeitoNoPeriodo[]> {
  if (entryIds.length === 0) return [];
  const linhas = await tx.financialEntry.findMany({
    where: { id: { in: entryIds } },
    select: { due_date: true, related_module: true, related_id: true, emporio_company_id: true, establishment: { select: { company_id: true } } },
  });
  // C118: título ligado a uma venda (`related_id`) entra no Resultado pelo `sold_at` dela, não pelo vencimento.
  const idsDeVenda = linhas.flatMap((l) => (l.related_module === "emporio" && l.related_id ? [l.related_id] : []));
  const vendas = idsDeVenda.length
    ? new Map(
        (await tx.emporioSale.findMany({ where: { id: { in: idsDeVenda } }, select: { id: true, sold_at: true } })).map((v) => [v.id, v.sold_at]),
      )
    : new Map<string, Date>();
  return linhas.flatMap((l) => {
    const companyId = l.establishment?.company_id ?? l.emporio_company_id;
    const soldAt = l.related_id ? vendas.get(l.related_id) : undefined;
    const data = soldAt ?? l.due_date;
    return companyId && data ? [{ companyId, data, tipo: "economico" as const, field }] : [];
  });
}

async function lojaVisivel(db: TenantPrismaClient, ator: Ator, lojaId: string): Promise<boolean> {
  const v = await lojasDoAtor(db, ator);
  return !v || v.has(lojaId);
}

/** Transação mais longa que a padrão: a despesa fixa grava até 12 meses por loja. */
function transacaoLonga<T>(db: TenantPrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => fn(tx as unknown as Tx), { timeout: 30_000, maxWait: 10_000 });
}

// Regras do "Vendeu, Pagou" (Q97)

export const TIPOS_DE_REGRA = ["percentual", "fixo_por_venda", "por_unidade", "embalagem"] as const;
export const FORMAS_DA_REGRA = ["dinheiro", "pix", "debito", "credito_vista", "credito_parcelado", "cheque", "fiado"] as const;
type TipoDeRegra = (typeof TIPOS_DE_REGRA)[number];
type FormaDaRegra = (typeof FORMAS_DA_REGRA)[number];

export type RegraVariavelView = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  name: string;
  kind: TipoDeRegra;
  value: number;
  payment_kind: FormaDaRegra | null;
  emporio_product_id: string | null;
  presentation_id: string | null;
  /** Q292: o nome da apresentação, em qualquer produto. Exclusivo com `presentation_id`. */
  presentation_name: string | null;
  packaging_emporio_product_id: string | null;
  cost_center_id: string | null;
  archived_at: string | null;
  created_at: string;
};

type RegraRow = Prisma.VariableExpenseRuleGetPayload<{ include: { establishment: { select: { name: true } } } }>;

const INCLUDE_REGRA = { establishment: { select: { name: true } } } as const;

function viewDaRegra(r: RegraRow): RegraVariavelView {
  return {
    id: r.id,
    establishment_id: r.establishment_id,
    establishment_name: r.establishment.name,
    name: r.name,
    kind: r.kind,
    value: decToNum(r.value) ?? 0,
    payment_kind: r.payment_kind as FormaDaRegra | null,
    emporio_product_id: r.emporio_product_id,
    presentation_id: r.presentation_id,
    presentation_name: r.presentation_name,
    packaging_emporio_product_id: r.packaging_emporio_product_id,
    cost_center_id: r.cost_center_id,
    archived_at: isoOrNull(r.archived_at),
    created_at: r.created_at.toISOString(),
  };
}

type RegraDados = {
  name: string;
  kind: TipoDeRegra;
  value: number;
  payment_kind: FormaDaRegra | null;
  emporio_product_id: string | null;
  presentation_id: string | null;
  presentation_name: string | null;
  packaging_emporio_product_id: string | null;
};

/** Q713, Q725: material de uso e consumo não é produto da regra nem embalagem dela. Vale ao criar, editar e reativar. */
async function recusaDeMaterialNaRegra(
  db: TenantPrismaClient,
  regra: { emporio_product_id: string | null; presentation_id: string | null; packaging_emporio_product_id: string | null },
): Promise<ActionFail | null> {
  const doMaterial = (ids: string[], field: string, resto: string) =>
    recusaSeUsoEConsumo(db, ids, (nome) =>
      fail("PRODUTO_DE_USO_E_CONSUMO", `${nome} é material de uso e consumo e ${resto}`, 422, field) as ActionFail,
    );
  if (regra.packaging_emporio_product_id) {
    const r = await doMaterial(
      [regra.packaging_emporio_product_id],
      "packaging_emporio_product_id",
      "não serve de embalagem de venda. Cadastre a embalagem como Matéria-prima.",
    );
    if (r) return r;
  }
  if (regra.emporio_product_id) return doMaterial([regra.emporio_product_id], "emporio_product_id", "não é vendido.");
  if (!regra.presentation_id) return null;
  const a = await db.productPresentation.findFirst({ where: { id: regra.presentation_id }, select: { emporio_product_id: true } });
  return a ? doMaterial([a.emporio_product_id], "presentation_id", "não é vendido.") : null;
}

async function validarRegra(db: TenantPrismaClient, raw: Record<string, unknown>): Promise<ActionResult<RegraDados>> {
  const name = texto(raw.name);
  if (!name) return fail("VALIDATION_ERROR", "Dê um nome à regra.", 422, "name");
  if (name.length > 80) return fail("VALIDATION_ERROR", "O nome da regra deve ter até 80 caracteres.", 422, "name");
  if (CATEGORIAS_RESERVADAS.some((c) => c.toLowerCase() === name.toLowerCase())) {
    return fail("VALIDATION_ERROR", `"${name}" já é o nome de um lançamento do Empório. Escolha outro nome.`, 422, "name");
  }

  const kind = raw.kind;
  if (!(TIPOS_DE_REGRA as readonly unknown[]).includes(kind)) {
    return fail("VALIDATION_ERROR", "Escolha o cálculo: percentual, fixo por venda, por unidade ou embalagem.", 422, "kind");
  }
  const tipo = kind as TipoDeRegra;

  if (!numero(raw.value)) return fail("VALIDATION_ERROR", "Informe o valor da regra.", 422, "value");
  const value = arred4(raw.value);
  if (tipo === "percentual") {
    if (value < 0 || value > 100) return fail("VALIDATION_ERROR", "O percentual deve ficar entre 0 e 100.", 422, "value");
  } else if (!(value > 0)) {
    return fail("VALIDATION_ERROR", "O valor da regra deve ser maior que zero.", 422, "value");
  }

  let forma: FormaDaRegra | null = null;
  if (raw.payment_kind != null && raw.payment_kind !== "") {
    if (!(FORMAS_DA_REGRA as readonly unknown[]).includes(raw.payment_kind)) {
      return fail("VALIDATION_ERROR", "Escolha uma forma de pagamento válida.", 422, "payment_kind");
    }
    forma = raw.payment_kind as FormaDaRegra;
  }

  const produtoId = idOuNulo(raw.emporio_product_id);
  if (produtoId) {
    const p = await db.emporioProduct.findFirst({ where: { id: produtoId }, select: { id: true } });
    if (!p) return fail("VALIDATION_ERROR", "Escolha um produto do Empório.", 422, "emporio_product_id");
  }
  const apresentacaoId = idOuNulo(raw.presentation_id);
  if (apresentacaoId) {
    const a = await db.productPresentation.findFirst({
      where: { id: apresentacaoId },
      select: { emporio_product_id: true },
    });
    if (!a || (produtoId && a.emporio_product_id !== produtoId)) {
      return fail("VALIDATION_ERROR", "Escolha uma apresentação do produto da regra.", 422, "presentation_id");
    }
  }

  const nomeDaApresentacao = texto(raw.presentation_name) || null;
  if (nomeDaApresentacao) {
    if (nomeDaApresentacao.length > 120) {
      return fail("VALIDATION_ERROR", "O nome da apresentação deve ter até 120 caracteres.", 422, "presentation_name");
    }
    if (produtoId) {
      return fail("VALIDATION_ERROR", "O nome da apresentação vale para qualquer produto: tire o produto da regra ou escolha a apresentação dele.", 422, "presentation_name");
    }
    if (apresentacaoId) {
      return fail("VALIDATION_ERROR", "Escolha o nome da apresentação ou uma apresentação do produto, não os dois.", 422, "presentation_name");
    }
  }

  const embalagemId = idOuNulo(raw.packaging_emporio_product_id);
  if (tipo === "embalagem") {
    if (!embalagemId) {
      return fail("VALIDATION_ERROR", "Escolha o produto de embalagem que sai do estoque.", 422, "packaging_emporio_product_id");
    }
    const e = await db.emporioProduct.findFirst({ where: { id: embalagemId }, select: { archived_at: true } });
    if (!e || e.archived_at) {
      return fail("VALIDATION_ERROR", "Escolha um produto de embalagem ativo.", 422, "packaging_emporio_product_id");
    }
    const maquina = await recusaSeMaquina(db as unknown as Prisma.TransactionClient, [embalagemId], () => ({
      ...recusaUseAFicha(),
      field: "packaging_emporio_product_id",
    }));
    if (maquina) return maquina;
  } else if (embalagemId) {
    return fail("VALIDATION_ERROR", "Só a regra de embalagem escolhe produto de embalagem.", 422, "packaging_emporio_product_id");
  }

  const deUso = await recusaDeMaterialNaRegra(db, {
    emporio_product_id: produtoId,
    presentation_id: apresentacaoId,
    packaging_emporio_product_id: tipo === "embalagem" ? embalagemId : null,
  });
  if (deUso) return deUso;

  return ok({
    name,
    kind: tipo,
    value,
    payment_kind: forma,
    emporio_product_id: produtoId,
    presentation_id: apresentacaoId,
    presentation_name: nomeDaApresentacao,
    packaging_emporio_product_id: tipo === "embalagem" ? embalagemId : null,
  });
}

async function regraPorId(db: TenantPrismaClient, id: string): Promise<RegraVariavelView | null> {
  const r = await db.variableExpenseRule.findFirst({ where: { id }, include: INCLUDE_REGRA });
  return r ? viewDaRegra(r) : null;
}

export async function listarRegrasVariaveisAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; incluir_arquivadas?: boolean } = {},
): Promise<ActionResult<RegraVariavelView[]>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const rows = await db.variableExpenseRule.findMany({
    where: {
      ...(opts.establishment_id
        ? { establishment_id: opts.establishment_id }
        : visiveis
          ? { establishment_id: { in: [...visiveis] } }
          : {}),
      ...(opts.incluir_arquivadas ? {} : { archived_at: null }),
    },
    include: INCLUDE_REGRA,
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
  return ok(rows.map(viewDaRegra));
}

const ROTULOS_REGRA: Record<string, string> = {
  name: "Nome",
  kind: "Tipo",
  value: "Valor",
  payment_kind: "Forma de pagamento",
  presentation_name: "Apresentação (nome)",
  arquivada: "Arquivada",
};

const camposDaRegraNoHistorico = (r: {
  name: string;
  kind: string;
  value: unknown;
  payment_kind: string | null;
  presentation_name: string | null;
  archived_at: Date | null;
}) => ({
  name: r.name,
  kind: r.kind,
  value: decToNum(r.value),
  payment_kind: r.payment_kind,
  presentation_name: r.presentation_name,
  arquivada: r.archived_at !== null,
});

export type CriarRegraInput = {
  establishment_id: string;
  name: string;
  kind: string;
  value: number;
  payment_kind?: string | null;
  emporio_product_id?: string | null;
  presentation_id?: string | null;
  presentation_name?: string | null;
  packaging_emporio_product_id?: string | null;
  /** Folha de despesa; sem ela, "A classificar". */
  cost_center_id?: string | null;
};

/** Vazio vale "sem escolha"; preenchido precisa ser folha ativa de despesa (INV-CC-01). */
async function centroDeDespesaEscolhido(db: TenantPrismaClient | Tx, id: unknown): Promise<ActionResult<string | null>> {
  const escolhido = idOuNulo(id);
  if (!escolhido) return ok(null);
  const recusa = await exigirFolhaAtiva(db as unknown as Tx, escolhido, "despesa");
  return recusa ?? ok(escolhido);
}

export async function criarRegraVariavelAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarRegraInput,
): Promise<ActionResult<RegraVariavelView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  semEfeitoNoPeriodo("a regra do Vendeu, Pagou só vale para vendas futuras: nenhuma despesa nem dinheiro do passado muda");
  const loja = await acharLojaParaEscrita(db, ator, input?.establishment_id);
  if (!loja.ok) return loja;
  const dados = await validarRegra(db, (input ?? {}) as unknown as Record<string, unknown>);
  if (!dados.ok) return dados;
  const centro = await centroDeDespesaEscolhido(db, input?.cost_center_id);
  if (!centro.ok) return centro;

  // O centro é conferido de novo na transação que grava: a checagem de cima só poupa trabalho.
  let criada;
  try {
  criada = await db.$transaction(async (tx) => {
    const centroNaTx = await centroDeDespesaEscolhido(tx as unknown as Tx, input?.cost_center_id);
    if (!centroNaTx.ok) throw new RecusaDespesa(centroNaTx);
    const nova = await tx.variableExpenseRule.create({
      data: scoped({
        ...dados.data,
        cost_center_id: centro.data ?? (await idDoCentroDeSistema(tx as unknown as Tx, "a_classificar")),
        establishment_id: loja.data.id,
        updated_by_user_id: ator.id,
      }),
      include: INCLUDE_REGRA,
    });
    await registrarNoHistorico(tx, ator, {
      action: "despesa.regra_variavel",
      establishment_id: loja.data.id,
      target_type: "regra_despesa",
      target_id: nova.id,
      summary: `Criou a regra de despesa variável ${nova.name} na ${loja.data.name}`,
    });
    return nova;
  });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  return ok(viewDaRegra(criada));
}

export type EditarRegraInput = Partial<Omit<CriarRegraInput, "establishment_id">> & { archived?: boolean };

export async function editarRegraVariavelAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  patch: EditarRegraInput,
): Promise<ActionResult<RegraVariavelView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  semEfeitoNoPeriodo("editar a regra do Vendeu, Pagou vale para vendas futuras: as despesas já geradas não mudam");
  const atual = await db.variableExpenseRule.findFirst({ where: { id } });
  if (!atual || !(await lojaVisivel(db, ator, atual.establishment_id))) return NAO_ACHADO("Regra");

  const p = (patch ?? {}) as Record<string, unknown>;
  const camposDaRegra = ["name", "kind", "value", "payment_kind", "emporio_product_id", "presentation_id", "presentation_name", "packaging_emporio_product_id"];
  const mexeNoCentro = p.cost_center_id !== undefined;
  const mexeNaRegra = camposDaRegra.some((c) => p[c] !== undefined);
  if (!mexeNaRegra && !mexeNoCentro && p.archived === undefined) {
    return fail("VALIDATION_ERROR", "Nada para alterar.", 422, "name");
  }
  if (p.archived !== undefined && typeof p.archived !== "boolean") {
    return fail("VALIDATION_ERROR", "Informe se a regra fica arquivada ou não.", 422, "archived");
  }

  let dados: RegraDados | null = null;
  if (mexeNaRegra) {
    if (atual.archived_at && p.archived !== false) {
      return fail("VALIDATION_ERROR", "Reative a regra antes de alterá-la.", 422, "name");
    }
    const mesclado: Record<string, unknown> = {
      name: atual.name,
      kind: atual.kind,
      value: decToNum(atual.value),
      payment_kind: atual.payment_kind,
      emporio_product_id: atual.emporio_product_id,
      presentation_id: atual.presentation_id,
      presentation_name: atual.presentation_name,
      packaging_emporio_product_id: atual.packaging_emporio_product_id,
    };
    for (const c of camposDaRegra) if (p[c] !== undefined) mesclado[c] = p[c];
    // O nome e a apresentação do produto se excluem: quem manda um, sem falar do outro, troca o que estava salvo.
    if (p.presentation_name === undefined && (idOuNulo(p.emporio_product_id) || idOuNulo(p.presentation_id))) {
      mesclado.presentation_name = null;
    }
    if (p.presentation_id === undefined && texto(p.presentation_name)) mesclado.presentation_id = null;
    const v = await validarRegra(db, mesclado);
    if (!v.ok) return v;
    dados = v.data;
  }

  // Reativar sem mexer na regra não passa por `validarRegra`, e o produto pode ter virado material enquanto arquivada.
  if (p.archived === false && atual.archived_at && !mexeNaRegra) {
    const deUso = await recusaDeMaterialNaRegra(db, atual);
    if (deUso) return deUso;
  }

  const centro = mexeNoCentro ? await centroDeDespesaEscolhido(db, p.cost_center_id) : ok(undefined);
  if (!centro.ok) return centro;

  const arquivada = p.archived === undefined ? undefined : p.archived ? (atual.archived_at ?? new Date()) : null;
  try {
  await db.$transaction(async (tx) => {
    if (mexeNoCentro) {
      const centroNaTx = await centroDeDespesaEscolhido(tx as unknown as Tx, p.cost_center_id);
      if (!centroNaTx.ok) throw new RecusaDespesa(centroNaTx);
    }
    const centroId = mexeNoCentro ? (centro.data ?? (await idDoCentroDeSistema(tx as unknown as Tx, "a_classificar"))) : undefined;
    const nova = await tx.variableExpenseRule.update({
      where: { id },
      data: { ...(dados ?? {}), ...(centroId ? { cost_center_id: centroId } : {}), ...(arquivada === undefined ? {} : { archived_at: arquivada }), updated_by_user_id: ator.id },
      include: INCLUDE_REGRA,
    });
    await registrarNoHistorico(tx, ator, {
      action: "despesa.regra_variavel",
      establishment_id: atual.establishment_id,
      target_type: "regra_despesa",
      target_id: id,
      summary:
        p.archived !== undefined && !mexeNaRegra && !mexeNoCentro
          ? `${p.archived ? "Arquivou" : "Reativou"} a regra de despesa variável ${atual.name} na ${nova.establishment.name}`
          : `Editou a regra de despesa variável ${atual.name} na ${nova.establishment.name}`,
      changes: diferencas(
        camposDaRegraNoHistorico(atual),
        camposDaRegraNoHistorico(nova),
        ROTULOS_REGRA,
        { arquivada: (x) => (x ? "Sim" : "Não") },
      ),
    });
  });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const v = await regraPorId(db, id);
  return v ? ok(v) : NAO_ACHADO("Regra");
}

// Despesa fixa mensal (Q25, Q100)

export const MESES_GERADOS = 12;

/** C40: o teto da antecedência (meses à frente), o mesmo do CHECK do banco. */
export const MAX_ANTECEDENCIA = 12;

type MudancaDeValor = { amount: unknown; effective_from: Date };

/** C41: o valor da despesa num mês: a mudança mais recente com `effective_from` até o mês, ou o valor do modelo. */
export function valorVigente(base: number, mudancas: MudancaDeValor[], mes: MesCivil): number {
  const limite = primeiroDia(mes).getTime();
  let melhor: { t: number; v: number } | null = null;
  for (const c of mudancas) {
    const t = c.effective_from.getTime();
    if (t <= limite && (!melhor || t > melhor.t)) melhor = { t, v: decToNum(c.amount) ?? base };
  }
  return melhor ? melhor.v : base;
}

/**
 * Partes em centavos com o valor `vigente`. No critério `valor` os reais fixos escalam na proporção do vigente
 * sobre o base (o centavo que sobra fica na primeira loja).
 */
export function partesManuaisComValor(
  kind: "percentual" | "valor",
  base: number,
  vigente: number,
  splits: { establishment_id: string; value: number }[],
): Map<string, number> {
  if (kind === "percentual" || centavos(vigente) === centavos(base)) return partesDoMes(kind, vigente, splits);
  const total = centavos(vigente);
  const partes = new Map<string, number>();
  let usado = 0;
  for (const s of splits) {
    const parte = Math.floor((total * centavos(s.value)) / centavos(base));
    partes.set(s.establishment_id, parte);
    usado += parte;
  }
  const primeira = splits[0].establishment_id;
  partes.set(primeira, (partes.get(primeira) ?? 0) + (total - usado));
  return partes;
}

export type DespesaFixaView = {
  id: string;
  name: string;
  /** C42: `pagar` (despesa fixa) ou `receber` (recorrente a receber, com devedor). Não muda depois de criado. */
  kind: "pagar" | "receber";
  /** Só no `receber`: o cliente do Empório (ou nulo, quando o devedor é um nome livre). */
  customer_id: string | null;
  customer_name: string | null;
  /** Nome livre de "Outros": o devedor no `receber`, quem recebe no `pagar` (C161). */
  other_name: string | null;
  /** Só no `pagar` (C161): o fornecedor que recebe a despesa (ou nulo, quando é um nome livre de Outros). */
  supplier_id: string | null;
  supplier_name: string | null;
  category: string;
  cost_center_id: string | null;
  amount: number;
  due_day: number;
  split_kind: SplitKind;
  /** C40: meses à frente que a geração ao acessar cria (só o critério automático usa). */
  advance_months: number;
  starts_on: string;
  ended_at: string | null;
  /** No critério automático: todas as lojas participantes, com a parte do mês corrente (ou a estimativa de agora). */
  splits: { establishment_id: string; establishment_name: string; value: number }[];
  /** Só no critério automático: de onde vem o peso ("Faturamento de outubro/2026", "Área (m²)", "Funcionários"). */
  base_label: string | null;
  /** Só no critério automático: loja sem base (recebeu zero) e divisão em partes iguais. */
  avisos: string[];
  /** Último mês com conta gerada (AAAA-MM), ou nulo. */
  generated_until: string | null;
  /** Quantos meses, do atual em diante, já têm conta gerada. */
  months_ahead: number;
  /** Menos de 3 meses gerados, não encerrada e não automática: a tela oferece "Renovar". */
  needs_renewal: boolean;
  created_at: string;
};

const INCLUDE_FIXA = {
  splits: { include: { establishment: { select: { name: true } } }, orderBy: { id: "asc" } },
  customer: { select: { name: true } },
  supplier: { select: { name: true } },
} as const;

type FixaRow = Prisma.FixedExpenseTemplateGetPayload<{ include: typeof INCLUDE_FIXA }>;

// Rateio automático: faturamento, área, funcionários

/** Nota da conta futura que a troca para critério automático cancelou: o gatilho de leitura a refaz quando o mês chega. */
export const NOTA_VIROU_AUTOMATICO = "Rateio passou a automático";

/**
 * Nota da conta que o "Recalcular este mês" cancelou (Q277). O gatilho de leitura NÃO a refaz; a edição do modelo a
 * apaga quando a conta volta (`semNotaSaiuDoRateio`).
 */
export const NOTA_RECALCULADO = "Mês recalculado pelo rateio";

const NOMES_DOS_MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const mesPorExtenso = (m: MesCivil) => `${NOMES_DOS_MESES[m.mes - 1]}/${m.ano}`;

type LojaDoRateio = { id: string; name: string; area_m2: unknown; employees_count: number | null };

/** As lojas que dividem uma despesa automática: todas as não arquivadas, na ordem de criação (o resto dos centavos vai para a primeira com peso). */
async function lojasDoRateio(db: TenantPrismaClient): Promise<LojaDoRateio[]> {
  return db.establishment.findMany({
    where: { archived_at: null },
    select: { id: true, name: true, area_m2: true, employees_count: true },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
}

/**
 * O peso de cada loja no critério e de onde ele vem. `mes` é o mês da ocorrência: no faturamento, a base é o
 * faturamento líquido do mês anterior. `semBase` lista as lojas de peso zero.
 */
export async function basesDasLojas(
  db: TenantPrismaClient,
  kind: CriterioAutomatico,
  lojas: LojaDoRateio[],
  mes: MesCivil,
): Promise<{ pesos: number[]; base_label: string; semBase: string[] }> {
  let pesos: number[];
  let base_label: string;
  if (kind === "faturamento") {
    const anterior = somarMeses(mes, -1);
    pesos = await Promise.all(lojas.map(async (l) => Math.max(0, await faturamentoLiquidoDoMes(db, l.id, anterior))));
    base_label = `Faturamento de ${mesPorExtenso(anterior)}`;
  } else if (kind === "area") {
    pesos = lojas.map((l) => Math.max(0, centavos(decToNum(l.area_m2) ?? 0)));
    base_label = "Área (m²)";
  } else {
    pesos = lojas.map((l) => Math.max(0, l.employees_count ?? 0));
    base_label = "Funcionários";
  }
  return { pesos, base_label, semBase: lojas.filter((_, i) => pesos[i] <= 0).map((l) => l.name) };
}

/** Em centavos, na ordem dos pesos. */
export function partesAutomaticas(totalCent: number, pesos: number[]): { partes: number[]; iguais: boolean } {
  return ratearPorPeso(totalCent, pesos);
}

async function ratearOMes(
  db: TenantPrismaClient,
  kind: CriterioAutomatico,
  totalCent: number,
  lojas: LojaDoRateio[],
  mes: MesCivil,
): Promise<{ partes: Map<string, number>; base_label: string; avisos: string[] }> {
  const b = await basesDasLojas(db, kind, lojas, mes);
  const { partes, iguais } = partesAutomaticas(totalCent, b.pesos);
  const anterior = mesPorExtenso(somarMeses(mes, -1));
  const aviso = (nome: string) =>
    kind === "faturamento"
      ? `${nome} sem faturamento em ${anterior}: recebeu zero.`
      : kind === "area"
        ? `${nome} sem área cadastrada: recebeu zero.`
        : `${nome} sem funcionários cadastrados: recebeu zero.`;
  return {
    partes: new Map(lojas.map((l, i) => [l.id, partes[i]])),
    base_label: b.base_label,
    avisos: iguais ? ["Nenhuma loja tem base: dividida em partes iguais."] : b.semBase.map(aviso),
  };
}

function veTodas(visiveis: Set<string> | null, lojas: { id: string }[]): boolean {
  return !visiveis || lojas.every((l) => visiveis.has(l.id));
}

async function viewsDasFixas(db: TenantPrismaClient, ator: Ator, linhas: FixaRow[]): Promise<DespesaFixaView[]> {
  if (linhas.length === 0) return [];
  const visiveis = await lojasDoAtor(db, ator);
  const ocorrencias = await db.fixedExpenseOccurrence.findMany({
    where: { template_id: { in: linhas.map((l) => l.id) } },
    select: { template_id: true, period: true, establishment_id: true, financial_entry: { select: { amount: true, status: true, notes: true } } },
  });
  const atual = mesAtualEmBrasilia();
  const automaticas = linhas.some((t) => ehCriterioAutomatico(t.split_kind));
  const lojas = automaticas ? await lojasDoRateio(db) : [];
  // A mesma base serve a todos os modelos do mesmo critério e mês.
  const divisoes = new Map<string, ReturnType<typeof ratearOMes>>();

  return Promise.all(
    linhas.map(async (t) => {
      const meses = new Set(
        ocorrencias.filter((o) => o.template_id === t.id).map((o) => textoDoMes(mesDaData(o.period))),
      );
      const daquiPraFrente = [...meses].filter((m) => m >= textoDoMes(atual));
      const ultimo = [...meses].sort().pop() ?? null;
      const amount = decToNum(t.amount) ?? 0;

      let splits: DespesaFixaView["splits"];
      let base_label: string | null = null;
      let avisos: string[] = [];
      if (ehCriterioAutomatico(t.split_kind)) {
        const mesRef = compararMeses(mesDaData(t.starts_on), atual) > 0 ? mesDaData(t.starts_on) : atual;
        const chave = `${t.split_kind}|${textoDoMes(mesRef)}|${centavos(amount)}`;
        if (!divisoes.has(chave)) divisoes.set(chave, ratearOMes(db, t.split_kind, centavos(amount), lojas, mesRef));
        const d = await divisoes.get(chave)!;
        base_label = d.base_label;
        avisos = d.avisos;
        const doMes = ocorrencias.filter((o) => o.template_id === t.id && textoDoMes(mesDaData(o.period)) === textoDoMes(mesRef));
        const aRefazer = (o: (typeof doMes)[number]) =>
          o.financial_entry.status === "cancelled" && (o.financial_entry.notes ?? "").includes(NOTA_VIROU_AUTOMATICO);
        // Mês nascido: a divisão está feita, e a loja sem ocorrência mostra 0. Antes disso, a estimativa de agora.
        const nascido = doMes.some((o) => !aRefazer(o));
        const partesDoMes = new Map(
          doMes.filter((o) => !aRefazer(o)).map((o) => [o.establishment_id, o.financial_entry.status === "cancelled" ? 0 : centavos(decToNum(o.financial_entry.amount) ?? 0)]),
        );
        splits = lojas
          .filter((l) => !visiveis || visiveis.has(l.id))
          .map((l) => ({
            establishment_id: l.id,
            establishment_name: l.name,
            value: (nascido ? (partesDoMes.get(l.id) ?? 0) : (d.partes.get(l.id) ?? 0)) / 100,
          }));
      } else {
        splits = t.splits
          .filter((s) => !visiveis || visiveis.has(s.establishment_id))
          .map((s) => ({
            establishment_id: s.establishment_id,
            establishment_name: s.establishment.name,
            value: decToNum(s.value) ?? 0,
          }));
      }
      return {
        id: t.id,
        name: t.name,
        kind: t.kind,
        customer_id: t.customer_id,
        customer_name: t.customer?.name ?? null,
        other_name: t.other_name,
        supplier_id: t.supplier_id,
        supplier_name: t.supplier?.name ?? null,
        category: t.category,
        cost_center_id: t.cost_center_id,
        amount,
        due_day: t.due_day,
        split_kind: t.split_kind,
        advance_months: t.advance_months,
        starts_on: diaIso(t.starts_on),
        ended_at: isoOrNull(t.ended_at),
        splits,
        base_label,
        avisos,
        generated_until: ultimo,
        months_ahead: daquiPraFrente.length,
        needs_renewal: !t.ended_at && !ehCriterioAutomatico(t.split_kind) && daquiPraFrente.length < 3,
        created_at: t.created_at.toISOString(),
      };
    }),
  );
}

async function fixaPorId(db: TenantPrismaClient, ator: Ator, id: string): Promise<DespesaFixaView | null> {
  const t = await db.fixedExpenseTemplate.findFirst({ where: { id }, include: INCLUDE_FIXA });
  if (!t) return null;
  const [v] = await viewsDasFixas(db, ator, [t]);
  return v ?? null;
}

/** O modelo é do ator quando todas as lojas do rateio estão no vínculo dele (sem vínculo, todas). */
async function fixaVisivelParaEscrita(db: TenantPrismaClient, ator: Ator, id: string) {
  const t = await db.fixedExpenseTemplate.findFirst({ where: { id }, include: INCLUDE_FIXA });
  if (!t) return null;
  const visiveis = await lojasDoAtor(db, ator);
  if (visiveis && !t.splits.every((s) => visiveis.has(s.establishment_id))) return null;
  if (visiveis && ehCriterioAutomatico(t.split_kind) && !veTodas(visiveis, await lojasDoRateio(db))) return null;
  return t;
}

export async function listarDespesasFixasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { incluir_encerradas?: boolean; establishment_id?: string } = {},
): Promise<ActionResult<DespesaFixaView[]>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  await garantirOcorrenciasDoMes(db, ator);
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  // O modelo automático divide entre todas as lojas: quem não vê todas não o enxerga.
  const vePartes = visiveis ? veTodas(visiveis, await lojasDoRateio(db)) : true;
  const partes = opts.establishment_id
    ? { splits: { some: { establishment_id: opts.establishment_id } } }
    : visiveis
      ? { splits: { some: { establishment_id: { in: [...visiveis] } } } }
      : {};
  const linhas = await db.fixedExpenseTemplate.findMany({
    where: {
      ...(opts.incluir_encerradas ? {} : { ended_at: null }),
      ...(visiveis && !vePartes ? { split_kind: { in: ["percentual", "valor"] as ("percentual" | "valor")[] } } : {}),
      ...partes,
    },
    include: INCLUDE_FIXA,
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
  });
  return ok(await viewsDasFixas(db, ator, linhas));
}

/** C160: conta a pagar sem destinatário. */
export const DESTINATARIO_OBRIGATORIO = "Escolha para quem é a conta: um fornecedor ou o nome de quem recebe.";
const FORNECEDOR_ARQUIVADO = "Esse fornecedor está arquivado: desarquive em Fornecedores.";

type FixaDados = {
  name: string;
  category: string;
  amount: number;
  due_day: number;
  split_kind: SplitKind;
  advance_months: number;
  kind: "pagar" | "receber";
  /** `receber`: o devedor (`customer_id` ou `other_name`). `pagar`: quem recebe (`supplier_id` ou `other_name`). */
  customer_id: string | null;
  supplier_id: string | null;
  other_name: string | null;
  /** No critério automático: todas as lojas não arquivadas, com `value` 0 (a parte nasce do rateio do mês). */
  splits: { establishment_id: string; value: number }[];
  /** Só no critério automático (vazio no manual). */
  lojas: LojaDoRateio[];
};

/** C40: ausente vale 0. */
function lerAntecedencia(v: unknown): ActionResult<number> {
  if (v === undefined || v === null) return ok(0);
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > MAX_ANTECEDENCIA) {
    return fail("VALIDATION_ERROR", `A antecedência deve ser um número inteiro de meses, de 0 a ${MAX_ANTECEDENCIA}.`, 422, "advance_months");
  }
  return ok(v);
}

/**
 * C161: fornecedor OU nome de Outros. Destinatário igual ao gravado passa sem conferir (mesmo arquivado depois);
 * o modelo sem nenhum recusa até alguém preencher (C160).
 */
async function lerDestinatarioDaFixa(
  db: TenantPrismaClient,
  raw: Record<string, unknown>,
  atual?: { other_name: string | null; supplier_id: string | null },
): Promise<ActionResult<{ supplier_id: string | null; other_name: string | null }>> {
  const sup = idOuNulo(raw.supplier_id);
  const outro = texto(raw.other_name) || null;
  if (atual && (atual.supplier_id || atual.other_name) && sup === atual.supplier_id && outro === atual.other_name) {
    return ok({ supplier_id: atual.supplier_id, other_name: atual.other_name });
  }
  if (sup && outro) {
    return fail("VALIDATION_ERROR", "Escolha um fornecedor ou informe o nome de quem recebe, não os dois.", 422, "supplier_id");
  }
  if (!sup && !outro) return fail("VALIDATION_ERROR", DESTINATARIO_OBRIGATORIO, 422, "supplier_id");
  if (outro && outro.length > 200) {
    return fail("VALIDATION_ERROR", "O nome de quem recebe deve ter até 200 caracteres.", 422, "other_name");
  }
  if (sup) {
    const fornecedor = await db.emporioSupplier.findFirst({ where: { id: sup }, select: { archived_at: true } });
    if (!fornecedor) return NAO_ACHADO("Fornecedor", "supplier_id");
    if (fornecedor.archived_at) return fail("VALIDATION_ERROR", FORNECEDOR_ARQUIVADO, 422, "supplier_id");
  }
  return ok({ supplier_id: sup, other_name: sup ? null : outro });
}

async function validarFixa(
  db: TenantPrismaClient,
  ator: Ator,
  raw: Record<string, unknown>,
  /** Na edição: o devedor gravado. Se não mudou, o cliente arquivado depois não impede renomear. */
  devedorAtual?: { customer_id: string | null; other_name: string | null; supplier_id: string | null },
): Promise<ActionResult<FixaDados>> {
  const name = texto(raw.name);
  if (!name) return fail("VALIDATION_ERROR", "Dê um nome à despesa.", 422, "name");
  if (name.length > 80) return fail("VALIDATION_ERROR", "O nome da despesa deve ter até 80 caracteres.", 422, "name");
  const category = texto(raw.category) || name;
  if (CATEGORIAS_RESERVADAS.some((c) => c.toLowerCase() === category.toLowerCase())) {
    return fail("VALIDATION_ERROR", `"${category}" já é a categoria de um lançamento do Empório. Escolha outra.`, 422, "category");
  }

  if (!numero(raw.amount) || centavos(raw.amount) <= 0) {
    return fail("VALIDATION_ERROR", "O valor da despesa deve ser maior que zero.", 422, "amount");
  }
  const amount = arred2(raw.amount);

  if (!numero(raw.due_day) || !Number.isInteger(raw.due_day) || raw.due_day < 1 || raw.due_day > 31) {
    return fail("VALIDATION_ERROR", "O dia do vencimento deve ser de 1 a 31.", 422, "due_day");
  }

  const kindRecebido = raw.split_kind;
  if (
    typeof kindRecebido !== "string" ||
    !(kindRecebido === "percentual" || kindRecebido === "valor" || ehCriterioAutomatico(kindRecebido))
  ) {
    return fail("VALIDATION_ERROR", "Escolha como dividir entre as lojas.", 422, "split_kind");
  }
  const splitKind: SplitKind = kindRecebido;

  const antecedencia = lerAntecedencia(raw.advance_months);
  if (!antecedencia.ok) return antecedencia;

  const tipo = lerTipo(raw.kind);
  if (!tipo.ok) return tipo;
  const kind = tipo.data;
  let customer_id: string | null = null;
  let other_name: string | null = null;
  let supplier_id: string | null = null;
  if (kind === "receber" && idOuNulo(raw.supplier_id)) {
    return fail("VALIDATION_ERROR", "Só a despesa a pagar tem fornecedor.", 422, "supplier_id");
  }
  if (kind === "receber" && devedorAtual && idOuNulo(raw.customer_id) === devedorAtual.customer_id && (texto(raw.other_name) || null) === devedorAtual.other_name) {
    customer_id = devedorAtual.customer_id;
    other_name = devedorAtual.other_name;
  } else if (kind === "receber") {
    const devedor = await lerDevedor(db as unknown as Tx, { customer_id: raw.customer_id, other_name: raw.other_name });
    if (!devedor.ok) return devedor;
    customer_id = devedor.data.customerId;
    other_name = devedor.data.customerId ? null : devedor.data.otherName;
  } else if (idOuNulo(raw.customer_id)) {
    return fail("VALIDATION_ERROR", "Só o recorrente a receber tem devedor.", 422, "customer_id");
  }
  // C161: o destinatário do `pagar` é conferido depois das demais regras (rateio e lojas), para a recusa mais antiga
  // continuar vindo primeiro.
  const destinatarioDoPagar = async (): Promise<ActionResult<null>> => {
    if (kind !== "pagar") return ok(null);
    const dest = await lerDestinatarioDaFixa(db, raw, devedorAtual);
    if (!dest.ok) return dest;
    supplier_id = dest.data.supplier_id;
    other_name = dest.data.other_name;
    return ok(null);
  };

  if (ehCriterioAutomatico(splitKind)) {
    const lojas = await lojasDoRateio(db);
    if (lojas.length === 0) {
      return fail("VALIDATION_ERROR", "Cadastre ao menos uma loja para dividir a despesa.", 422, "split_kind");
    }
    if (!veTodas(await lojasDoAtor(db, ator), lojas)) {
      return fail(
        "CRITERIO_SEM_LOJAS",
        "O rateio automático divide entre todas as lojas. Só quem vê todas as lojas pode usá-lo.",
        403,
        "split_kind",
      );
    }
    const destAuto = await destinatarioDoPagar();
    if (!destAuto.ok) return destAuto;
    return ok({
      name,
      category,
      amount,
      due_day: raw.due_day,
      split_kind: splitKind,
      advance_months: antecedencia.data,
      kind,
      customer_id,
      supplier_id,
      other_name,
      splits: lojas.map((l) => ({ establishment_id: l.id, value: 0 })),
      lojas,
    });
  }

  if (!Array.isArray(raw.splits) || raw.splits.length === 0) {
    return fail("VALIDATION_ERROR", "Escolha ao menos uma loja para a despesa.", 422, "splits");
  }
  const vistas = new Set<string>();
  const splits: FixaDados["splits"] = [];
  for (const s of raw.splits as { establishment_id?: unknown; value?: unknown }[]) {
    const lojaId = idOuNulo(s?.establishment_id);
    if (!lojaId) return fail("VALIDATION_ERROR", "Escolha a loja de cada parte.", 422, "splits");
    if (vistas.has(lojaId)) return fail("VALIDATION_ERROR", "A mesma loja aparece mais de uma vez.", 422, "splits");
    vistas.add(lojaId);
    if (!numero(s.value) || centavos(s.value) <= 0) {
      return fail("VALIDATION_ERROR", "A parte de cada loja deve ser maior que zero.", 422, "splits");
    }
    const loja = await acharLojaParaEscrita(db, ator, lojaId);
    if (!loja.ok) return fail(loja.code, loja.message, loja.status, "splits");
    splits.push({ establishment_id: lojaId, value: arred2(s.value) });
  }
  const somaCent = splits.reduce((t, s) => t + centavos(s.value), 0);
  if (splitKind === "percentual" && somaCent !== 10000) {
    return fail(
      "VALIDATION_ERROR",
      `Os percentuais somam ${(somaCent / 100).toLocaleString("pt-BR")}%: precisam fechar 100%.`,
      422,
      "splits",
    );
  }
  if (splitKind === "valor" && somaCent !== centavos(amount)) {
    return fail(
      "VALIDATION_ERROR",
      `As partes somam ${brl(somaCent / 100)}: precisam fechar o valor da despesa (${brl(amount)}).`,
      422,
      "splits",
    );
  }
  const destManual = await destinatarioDoPagar();
  if (!destManual.ok) return destManual;
  return ok({ name, category, amount, due_day: raw.due_day, split_kind: splitKind, advance_months: antecedencia.data, kind, customer_id, supplier_id, other_name, splits, lojas: [] });
}

/** C42: ausente vale `pagar`. */
function lerTipo(v: unknown): ActionResult<"pagar" | "receber"> {
  if (v === undefined || v === null) return ok("pagar");
  if (v === "pagar" || v === "receber") return ok(v);
  return fail("VALIDATION_ERROR", "Escolha se a despesa é a pagar ou a receber.", 422, "kind");
}

/** `receber`: folha de receita obrigatória; `pagar`: folha de despesa opcional. */
async function centroDoModelo(db: TenantPrismaClient | Tx, id: unknown, kind: "pagar" | "receber"): Promise<ActionResult<string | null>> {
  if (kind === "pagar") return centroDeDespesaEscolhido(db, id);
  const escolhido = idOuNulo(id);
  if (!escolhido) return fail("VALIDATION_ERROR", "Escolha o centro de custo de receita do recorrente.", 422, "cost_center_id");
  const recusa = await exigirFolhaAtiva(db as unknown as Tx, escolhido, "receita");
  return recusa ?? ok(escolhido);
}

/** Vazio no automático: as partes dele nascem de `ratearOMes`. */
function partesManuais(d: FixaDados): Map<string, number> {
  return d.split_kind === "percentual" || d.split_kind === "valor"
    ? partesDoMes(d.split_kind, d.amount, d.splits)
    : new Map();
}

/** Em centavos. No percentual, o centavo que sobra fica na primeira loja. */
export function partesDoMes(
  splitKind: "percentual" | "valor",
  amount: number,
  splits: { establishment_id: string; value: number }[],
): Map<string, number> {
  const totalCent = centavos(amount);
  const partes = new Map<string, number>();
  if (splitKind === "valor") {
    for (const s of splits) partes.set(s.establishment_id, centavos(s.value));
    return partes;
  }
  let usado = 0;
  for (const s of splits) {
    const parte = Math.floor((totalCent * centavos(s.value)) / 10000);
    partes.set(s.establishment_id, parte);
    usado += parte;
  }
  const primeira = splits[0].establishment_id;
  partes.set(primeira, (partes.get(primeira) ?? 0) + (totalCent - usado));
  return partes;
}

/** Nota da conta cancelada porque a loja saiu do rateio; a cancelada à mão nunca volta sozinha. */
export const NOTA_SAIU_DO_RATEIO = "Saiu do rateio da despesa fixa";
const SEPARADOR_NOTA = " | ";

/**
 * Arquivada por `cancelarContaAction` (`emporio_archived_at`). Há registros sem a marca, só com a nota
 * `Cancelada: <motivo>`; essa nota não vale se a conta já voltou do arquivo.
 */
function canceladaAMao(l: { notes: string | null; emporio_archived_at: Date | null }): boolean {
  if (l.emporio_archived_at) return true;
  const notas = l.notes ?? "";
  if (notas.includes(NOTA_VOLTOU_DO_ARQUIVO)) return false;
  return notas.startsWith("Cancelada: ") || notas.includes(`${SEPARADOR_NOTA}Cancelada: `);
}

/** Tira a marca do rateio (saiu, virou automático ou recalculado) da conta que volta. */
function semNotaSaiuDoRateio(notas: string | null): string | null {
  if (notas === null) return null;
  for (const marca of [NOTA_SAIU_DO_RATEIO, NOTA_VIROU_AUTOMATICO, NOTA_RECALCULADO]) {
    if (notas === marca) return null;
    const fim = `${SEPARADOR_NOTA}${marca}`;
    if (notas.endsWith(fim)) return notas.slice(0, -fim.length);
  }
  return notas;
}

type ModeloDaOcorrencia = {
  id: string;
  name: string;
  kind: "pagar" | "receber";
  category: string;
  due_day: number;
  cost_center_id: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  other_name: string | null;
};

/** A conta de UMA ocorrência (loja e mês): a pagar do Empório, ou a receber avulsa sem venda (C42). */
async function contaDaOcorrencia(tx: Tx, t: ModeloDaOcorrencia, lojaId: string, mes: MesCivil, parteCent: number, campo = "due_day") {
  const vencimento = diaDoMes(mes, t.due_day);
  // C107, C147: despesa e receita contam pelo vencimento; mês com o resultado fechado recusa.
  await guardarPeriodo(tx, [{ companyId: await empresaDaLojaNaTx(tx, lojaId), data: vencimento, tipo: "economico", field: campo }]);
  if (t.kind === "receber") {
    return criarEntradaAReceber(tx, {
      loja_id: lojaId,
      customer_id: t.customer_id,
      other_name: t.other_name ?? "",
      cost_center_id: t.cost_center_id as string,
      description: `${t.name} (${mesPorExtenso(mes)})`,
      amount: parteCent / 100,
      due_date: vencimento,
      issued_on: primeiroDia(mes),
      group_id: randomUUID(),
      installment_no: 1,
    });
  }
  return createLinkedEntry(tx, {
    entry_type: "expense",
    category: t.category,
    amount: parteCent / 100,
    related_module: "emporio",
    related_id: t.id,
    occurred_at: vencimento,
    status: "pending",
    due_date: vencimento,
    establishment_id: lojaId,
    emporio_cost_center_id: t.cost_center_id ?? (await idDoCentroDeSistema(tx, "a_classificar")),
    emporio_supplier_id: t.supplier_id,
    emporio_other_name: t.other_name,
  });
}

async function criarOcorrencia(
  tx: Tx,
  t: ModeloDaOcorrencia,
  lojaId: string,
  mes: MesCivil,
  parteCent: number,
  campo = "due_day",
): Promise<boolean> {
  if (parteCent <= 0) return false;
  const conta = await contaDaOcorrencia(tx, t, lojaId, mes, parteCent, campo);
  await tx.fixedExpenseOccurrence.create({
    data: scoped({
      template_id: t.id,
      establishment_id: lojaId,
      period: primeiroDia(mes),
      financial_entry_id: conta.id,
    }),
  });
  return true;
}

/** C9: os com pago líquido maior que zero não se mexem; o estornado por inteiro volta a ser mexível. */
async function comPagamento(tx: Tx, entryIds: string[]): Promise<Set<string>> {
  if (entryIds.length === 0) return new Set();
  const baixas = await tx.financialPayment.findMany({
    where: { entry_id: { in: entryIds } },
    select: { entry_id: true, amount: true },
  });
  const porConta = new Map<string, { amount: number }[]>();
  for (const b of baixas) porConta.set(b.entry_id, [...(porConta.get(b.entry_id) ?? []), { amount: decToNum(b.amount) ?? 0 }]);
  return new Set([...porConta].filter(([, bs]) => centavos(pagoLiquido(bs)) > 0).map(([id]) => id));
}

const ROTULOS_FIXA: Record<string, string> = {
  name: "Nome",
  category: "Categoria",
  amount: "Valor",
  due_day: "Dia do vencimento",
  split_kind: "Divisão",
  advance_months: "Antecedência (meses)",
  rateio: "Rateio entre lojas",
};

async function rateioEmTexto(
  tx: Pick<Tx, "establishment">,
  splits: { establishment_id: string; value: number }[],
): Promise<string[]> {
  const lojas = await tx.establishment.findMany({
    where: { id: { in: splits.map((x) => x.establishment_id) } },
    select: { id: true, name: true },
  });
  return splits
    .map((x) => `${lojas.find((l) => l.id === x.establishment_id)?.name ?? "loja"}: ${x.value}`)
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export type CriarDespesaFixaInput = {
  name: string;
  category?: string | null;
  amount: number;
  due_day: number;
  split_kind: string;
  starts_on?: Date | null;
  /** Obrigatório nos critérios `percentual` e `valor`; no automático é ignorado. */
  splits?: { establishment_id: string; value: number }[];
  /** Folha de despesa; sem ela, "A classificar". */
  cost_center_id?: string | null;
  /** C40: meses à frente gerados ao acessar (0 a 12, padrão 0). Só o critério automático usa. */
  advance_months?: number | null;
  /** C42: `pagar` (padrão) ou `receber`. No `receber`, `cost_center_id` é folha de receita e o devedor é `customer_id` OU `other_name`. */
  kind?: "pagar" | "receber" | null;
  customer_id?: string | null;
  /** C161: no `pagar`, quem recebe é `supplier_id` OU `other_name` (obrigatório um dos dois). */
  supplier_id?: string | null;
  other_name?: string | null;
};

export async function criarDespesaFixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarDespesaFixaInput,
): Promise<ActionResult<DespesaFixaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const raw = (input ?? {}) as unknown as Record<string, unknown>;
  const dados = await validarFixa(db, ator, raw);
  if (!dados.ok) return dados;
  const centro = await centroDoModelo(db, raw.cost_center_id, dados.data.kind);
  if (!centro.ok) return centro;

  let inicio: MesCivil;
  if (raw.starts_on == null) {
    inicio = mesAtualEmBrasilia();
  } else {
    if (!dataValida(raw.starts_on)) return fail("VALIDATION_ERROR", "Informe uma data de início válida.", 422, "starts_on");
    inicio = mesDaData(raw.starts_on);
  }

  const d = dados.data;
  // Automática: só nasce o mês corrente, se o modelo já começou; os seguintes, na leitura (`garantirOcorrenciasDoMes`).
  const mesDaPrimeira = compararMeses(inicio, mesAtualEmBrasilia()) > 0 ? inicio : mesAtualEmBrasilia();
  const automatica = ehCriterioAutomatico(d.split_kind);
  const nascerAgora = !automatica || compararMeses(mesDaPrimeira, mesAtualEmBrasilia()) === 0;
  const partes = ehCriterioAutomatico(d.split_kind)
    ? nascerAgora
      ? (await ratearOMes(db, d.split_kind, centavos(d.amount), d.lojas, mesDaPrimeira)).partes
      : new Map<string, number>()
    : partesManuais(d);
  let id: string;
  try {
  id = await transacaoLonga(db, async (tx) => {
    const centroNaTx = await centroDoModelo(tx, raw.cost_center_id, d.kind);
    if (!centroNaTx.ok) throw new RecusaDespesa(centroNaTx);
    const t = await tx.fixedExpenseTemplate.create({
      data: scoped({
        name: d.name,
        kind: d.kind,
        customer_id: d.customer_id,
        supplier_id: d.supplier_id,
        other_name: d.other_name,
        category: d.category,
        cost_center_id: centro.data ?? (await idDoCentroDeSistema(tx as unknown as Tx, "a_classificar")),
        amount: d.amount,
        due_day: d.due_day,
        split_kind: d.split_kind,
        advance_months: d.advance_months,
        starts_on: primeiroDia(inicio),
        created_by_user_id: ator.id,
        updated_by_user_id: ator.id,
      }),
    });
    await tx.fixedExpenseSplit.createMany({
      data: d.splits.map((s) => scoped({ template_id: t.id, establishment_id: s.establishment_id, value: s.value })),
    });
    if (automatica) {
      if (nascerAgora) {
        for (const s of d.splits) {
          await criarOcorrencia(tx, t, s.establishment_id, mesDaPrimeira, partes.get(s.establishment_id) ?? 0, "starts_on");
        }
      }
    } else {
      for (let n = 0; n < MESES_GERADOS; n++) {
        for (const s of d.splits) {
          await criarOcorrencia(tx, t, s.establishment_id, somarMeses(inicio, n), partes.get(s.establishment_id) ?? 0, "starts_on");
        }
      }
    }
    await registrarNoHistorico(tx, ator, {
      action: "despesa.fixa",
      establishment_id: !automatica && d.splits.length === 1 ? d.splits[0].establishment_id : null,
      target_type: "despesa_fixa",
      target_id: t.id,
      summary: `Criou ${d.kind === "receber" ? "o recorrente a receber" : "a despesa fixa"} ${d.name} de ${dinheiro(d.amount)} por mês${automatica ? ` (${RATEIO_ROTULO_SERVIDOR[d.split_kind].toLowerCase()})` : ""}`,
    });
    return t.id;
  });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  // C40: com antecedência, os meses seguintes nascem já na criação (a mesma regra da leitura).
  if (automatica && d.advance_months > 0) await garantirOcorrenciasDoMes(db, ator);
  const v = await fixaPorId(db, ator, id);
  return v ? ok(v) : NAO_ACHADO("Despesa fixa");
}

/**
 * Edita o modelo e refaz as contas sem pagamento do mês atual em diante. `amount` é o valor BASE: o mês coberto por
 * uma mudança registrada fica com o valor dela (C41).
 */
export type EditarDespesaFixaInput =Partial<Omit<CriarDespesaFixaInput, "starts_on">>;

export async function editarDespesaFixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  patch: EditarDespesaFixaInput,
): Promise<ActionResult<DespesaFixaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const t = await fixaVisivelParaEscrita(db, ator, id);
  if (!t) return NAO_ACHADO("Despesa fixa");
  if (t.ended_at) return fail("EXPENSE_ENDED", "Essa despesa foi encerrada e não pode mais ser alterada.", 409);

  const p = (patch ?? {}) as Record<string, unknown>;
  // C42: o tipo não muda depois de criado (uma despesa não vira receita com ocorrências já geradas).
  if (p.kind !== undefined && p.kind !== null && p.kind !== t.kind) {
    return fail("VALIDATION_ERROR", "O tipo (a pagar ou a receber) não muda depois de criado. Crie outro e encerre este.", 422, "kind");
  }
  // Mandar um dos campos do devedor (ou do destinatário, no `pagar`) troca o par inteiro: o outro vira nulo.
  const mexeuNoDevedor =
    t.kind === "receber"
      ? p.customer_id !== undefined || p.other_name !== undefined
      : p.supplier_id !== undefined || p.other_name !== undefined;
  const mesclado: Record<string, unknown> = {
    kind: t.kind,
    customer_id: t.kind === "receber" && mexeuNoDevedor ? p.customer_id : t.customer_id,
    supplier_id: t.kind === "pagar" && mexeuNoDevedor ? p.supplier_id : t.supplier_id,
    other_name: mexeuNoDevedor ? p.other_name : t.other_name,
    name: t.name,
    category: t.category,
    amount: decToNum(t.amount),
    due_day: t.due_day,
    split_kind: t.split_kind,
    advance_months: t.advance_months,
    splits: t.splits.map((s) => ({ establishment_id: s.establishment_id, value: decToNum(s.value) ?? 0 })),
  };
  // Mudar o valor ou o tipo de divisão sem mandar o rateio novo deixaria o rateio antigo incoerente: a validação recusa em `splits`.
  for (const c of Object.keys(mesclado)) if (p[c] !== undefined) mesclado[c] = p[c];
  if (p.category === null || p.category === "") mesclado.category = mesclado.name;
  // As partes do modelo automático (todas 0) não valem para um critério manual: a pessoa precisa mandar o rateio.
  const eraAutomatico = ehCriterioAutomatico(t.split_kind);
  if (eraAutomatico && p.splits === undefined) mesclado.splits = [];
  const dados = await validarFixa(db, ator, mesclado, { customer_id: t.customer_id, other_name: t.other_name, supplier_id: t.supplier_id });
  if (!dados.ok) return dados;
  const escolhaDoCentro = p.cost_center_id !== undefined ? await centroDoModelo(db, p.cost_center_id, t.kind) : ok(undefined);
  if (!escolhaDoCentro.ok) return escolhaDoCentro;
  const mudouOCentro = p.cost_center_id !== undefined;
  const d = dados.data;
  const automatico = ehCriterioAutomatico(d.split_kind);
  const atual = mesAtualEmBrasilia();
  // Horizonte do automático: o mês seguinte, ou `advance_months` (C40), ou o último mês já gerado (baixar a
  // antecedência não apaga, e as edições seguintes ainda precisam alcançá-lo).
  let proximo = somarMeses(atual, Math.max(1, d.advance_months));
  if (eraAutomatico && automatico) {
    const ultima = await db.fixedExpenseOccurrence.findFirst({ where: { template_id: id }, orderBy: { period: "desc" }, select: { period: true } });
    if (ultima && compararMeses(mesDaData(ultima.period), proximo) > 0) proximo = mesDaData(ultima.period);
  }
  // C41: só valor base, critério ou rateio reescrevem o valor das contas existentes; renomear ou mudar vencimento,
  // categoria ou centro não aplica a mudança de valor pendente (ela se confirma uma a uma).
  const rateioEmChave = (xs: { establishment_id: string; value: number }[]) =>
    xs.map((s) => `${s.establishment_id}|${centavos(s.value)}`).sort().join(",");
  const mudouValor =
    centavos(d.amount) !== centavos(decToNum(t.amount) ?? 0) ||
    d.split_kind !== t.split_kind ||
    (!automatico && rateioEmChave(d.splits) !== rateioEmChave(t.splits.map((s) => ({ establishment_id: s.establishment_id, value: decToNum(s.value) ?? 0 }))));
  const mudancas = await db.fixedExpenseAmountChange.findMany({ where: { template_id: id }, select: { amount: true, effective_from: true } });
  // Automático: a base de agora, para o mês corrente e os meses futuros que já têm ocorrência.
  const partesDoMesAuto = new Map<string, Map<string, number>>();
  if (ehCriterioAutomatico(d.split_kind)) {
    const futuras = await db.fixedExpenseOccurrence.findMany({
      where: { template_id: id, period: { gt: primeiroDia(atual), lte: primeiroDia(proximo) } },
      select: { period: true },
    });
    const comOcorrencia = new Set(futuras.map((o) => textoDoMes(mesDaData(o.period))));
    for (let m = atual; compararMeses(m, proximo) <= 0; m = somarMeses(m, 1)) {
      if (compararMeses(m, atual) !== 0 && !comOcorrencia.has(textoDoMes(m))) continue;
      const valor = valorVigente(d.amount, mudancas, m);
      partesDoMesAuto.set(textoDoMes(m), (await ratearOMes(db, d.split_kind, centavos(valor), d.lojas, m)).partes);
    }
  }
  const partesManual = partesManuais(d);
  const partesDe = (m: MesCivil) =>
    partesDoMesAuto.get(textoDoMes(m)) ??
    (d.split_kind === "percentual" || d.split_kind === "valor"
      ? partesManuaisComValor(d.split_kind, d.amount, valorVigente(d.amount, mudancas, m), d.splits)
      : partesManual);
  const lojaUnica = !automatico && d.splits.length === 1 ? d.splits[0].establishment_id : null;

  try {
  await transacaoLonga(db, async (tx) => {
    if (mudouOCentro) {
      const centroNaTx = await centroDoModelo(tx, p.cost_center_id, t.kind);
      if (!centroNaTx.ok) throw new RecusaDespesa(centroNaTx);
    }
    const centroDaFixa: string | null = mudouOCentro
      ? (escolhaDoCentro.data ?? (await idDoCentroDeSistema(tx, "a_classificar")))
      : t.cost_center_id;
    // Uma conta da janela com aprovação pendente trava a edição inteira: ela mexeria no valor, vencimento ou estado.
    const daJanela = await tx.fixedExpenseOccurrence.findMany({
      where: { template_id: id, period: { gte: primeiroDia(compararMeses(mesDaData(t.starts_on), atual) > 0 ? mesDaData(t.starts_on) : atual) } },
      select: { financial_entry_id: true, establishment_id: true, period: true },
    });
    if (await contaEmAprovacao(tx, daJanela.map((o) => o.financial_entry_id))) {
      throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "fixed_expense_id"));
    }
    // C107: a guarda recebe o vencimento de hoje das contas e, se o dia mudou, o novo.
    await guardarPeriodo(tx, [
      ...(await efeitosEconomicosDosTitulos(tx, daJanela.map((o) => o.financial_entry_id), "due_day")),
      ...(d.due_day !== t.due_day
        ? await Promise.all(
            daJanela.map(async (o) => ({
              companyId: await empresaDaLojaNaTx(tx, o.establishment_id),
              data: diaDoMes(mesDaData(o.period), d.due_day),
              tipo: "economico" as const,
              field: "due_day",
            })),
          )
        : []),
    ]);
    await tx.fixedExpenseTemplate.update({
      where: { id },
      data: {
        name: d.name,
        category: d.category,
        ...(mudouOCentro ? { cost_center_id: centroDaFixa } : {}),
        ...(d.kind === "receber"
          ? { customer_id: d.customer_id, other_name: d.other_name }
          : { supplier_id: d.supplier_id, other_name: d.other_name }),
        amount: d.amount,
        due_day: d.due_day,
        split_kind: d.split_kind,
        advance_months: d.advance_months,
        updated_by_user_id: ator.id,
      },
    });
    await tx.fixedExpenseSplit.deleteMany({ where: { template_id: id } });
    await tx.fixedExpenseSplit.createMany({
      data: d.splits.map((s) => scoped({ template_id: id, establishment_id: s.establishment_id, value: s.value })),
    });
    // No critério automático o "rateio" do Histórico é o próprio critério: as partes mudam a cada mês.
    const rateioAntes = eraAutomatico
      ? [RATEIO_ROTULO_SERVIDOR[t.split_kind]]
      : await rateioEmTexto(
          tx,
          t.splits.map((s) => ({ establishment_id: s.establishment_id, value: decToNum(s.value) ?? 0 })),
        );
    const rateioDepois = automatico ? [RATEIO_ROTULO_SERVIDOR[d.split_kind]] : await rateioEmTexto(tx, d.splits);
    await registrarNoHistorico(tx, ator, {
      action: "despesa.fixa",
      establishment_id: lojaUnica,
      target_type: "despesa_fixa",
      target_id: id,
      summary: `Editou a despesa fixa ${t.name}`,
      changes: diferencas(
        {
          name: t.name,
          category: t.category,
          amount: decToNum(t.amount),
          due_day: t.due_day,
          split_kind: t.split_kind,
          advance_months: t.advance_months,
          rateio: rateioAntes,
        },
        { name: d.name, category: d.category, amount: d.amount, due_day: d.due_day, split_kind: d.split_kind, advance_months: d.advance_months, rateio: rateioDepois },
        ROTULOS_FIXA,
        {
          amount: (x) => (x == null ? null : dinheiro(x as number)),
          split_kind: (x) => (typeof x === "string" && ehCriterioAutomatico(x) ? RATEIO_ROTULO_SERVIDOR[x] : x),
        },
      ),
    });

    const ocorrencias = await tx.fixedExpenseOccurrence.findMany({
      where: { template_id: id },
      select: { id: true, establishment_id: true, period: true, financial_entry_id: true },
    });
    const completaOsDoze = eraAutomatico && !automatico;
    if (ocorrencias.length === 0 && !completaOsDoze) return;
    const inicioJanela = compararMeses(mesDaData(t.starts_on), atual) > 0 ? mesDaData(t.starts_on) : atual;
    const ultimoExistente = ocorrencias.map((o) => mesDaData(o.period)).sort(compararMeses).pop() ?? somarMeses(inicioJanela, -1);
    const ultimo = automatico && compararMeses(ultimoExistente, proximo) > 0 ? proximo : ultimoExistente;
    const pagas = await comPagamento(tx, ocorrencias.map((o) => o.financial_entry_id));
    const porChave = new Map(ocorrencias.map((o) => [`${o.establishment_id}|${textoDoMes(mesDaData(o.period))}`, o]));
    const nova = { id, name: d.name, kind: d.kind, category: d.category, due_day: d.due_day, cost_center_id: centroDaFixa, customer_id: d.customer_id, supplier_id: d.supplier_id, other_name: d.other_name };
    // Contas futuras sem pagamento:
    // 1. Arquivada à mão (`canceladaAMao`) fica cancelada.
    // 2. Outra cancelada volta a `pending` se a loja tem parte > 0, mesmo sem a marca do rateio (há cancelamentos
    //    sem nota, e voltar é deliberado).
    // 3. Vencimento adiado (`adiarVencimentoContaAction`) só se recalcula se o `due_day` mudou nesta edição.
    const lancamentos = new Map(
      (
        await tx.financialEntry.findMany({
          where: { id: { in: ocorrencias.map((o) => o.financial_entry_id) } },
          select: { id: true, status: true, notes: true, agreement_id: true, emporio_cost_center_id: true, emporio_archived_at: true },
        })
      ).map((e) => [e.id, e]),
    );
    const mudouODia = d.due_day !== t.due_day;
    const cancelarPorRateio = (entryId: string) => {
      const notas = lancamentos.get(entryId)?.notes ?? null;
      return {
        status: "cancelled" as const,
        notes: notas ? `${notas}${SEPARADOR_NOTA}${NOTA_SAIU_DO_RATEIO}` : NOTA_SAIU_DO_RATEIO,
        updated_by_user_id: ator.id,
      };
    };

    // De manual para automático, as contas sem pagamento do mês seguinte em diante ficam canceladas com
    // `NOTA_VIROU_AUTOMATICO` e o gatilho de leitura as refaz quando o mês chega.
    // No automático, mês com alguma ocorrência paga é fechado em TODA edição: redistribuir o valor entre as irmãs,
    // por cima da paga, faz o mês somar mais que o modelo. No manual as partes são fixas e a irmã não paga muda.
    const mesesFechados = new Set<string>();
    if (automatico) {
      for (const o of ocorrencias) {
        if (compararMeses(mesDaData(o.period), atual) >= 0 && pagas.has(o.financial_entry_id)) {
          mesesFechados.add(textoDoMes(mesDaData(o.period)));
        }
      }
    }
    if (!eraAutomatico && automatico) {
      for (const o of ocorrencias) {
        if (compararMeses(mesDaData(o.period), atual) <= 0) continue;
        if (mesesFechados.has(textoDoMes(mesDaData(o.period)))) continue;
        if (pagas.has(o.financial_entry_id)) continue;
        const lancamento = lancamentos.get(o.financial_entry_id);
        // A cancelada à mão fica cancelada; a cancelada pela saída do rateio troca a marca, para o gatilho refazê-la.
        if (lancamento?.status === "cancelled" && (canceladaAMao(lancamento) || !(lancamento.notes ?? "").includes(NOTA_SAIU_DO_RATEIO))) continue;
        const base = semNotaSaiuDoRateio(lancamento?.notes ?? null);
        const notas = base ? `${base}${SEPARADOR_NOTA}${NOTA_VIROU_AUTOMATICO}` : NOTA_VIROU_AUTOMATICO;
        await tx.financialEntry.update({
          where: { id: o.financial_entry_id },
          data: { status: "cancelled", notes: notas, updated_by_user_id: ator.id },
        });
        lancamentos.set(o.financial_entry_id, { id: o.financial_entry_id, status: "cancelled", notes: notas, agreement_id: lancamentos.get(o.financial_entry_id)?.agreement_id ?? null, emporio_cost_center_id: lancamentos.get(o.financial_entry_id)?.emporio_cost_center_id ?? null, emporio_archived_at: lancamentos.get(o.financial_entry_id)?.emporio_archived_at ?? null });
      }
    }

    for (let m = inicioJanela; compararMeses(m, ultimo) <= 0; m = somarMeses(m, 1)) {
      if (mesesFechados.has(textoDoMes(m))) continue;
      const partes = partesDe(m);
      for (const s of d.splits) {
        const parte = partes.get(s.establishment_id) ?? 0;
        const existente = porChave.get(`${s.establishment_id}|${textoDoMes(m)}`);
        if (!existente) {
          // Automático: o mês seguinte só nasce pela leitura, com a base daquele momento.
          if (!automatico || compararMeses(m, atual) === 0) await criarOcorrencia(tx, nova, s.establishment_id, m, parte);
          continue;
        }
        if (pagas.has(existente.financial_entry_id)) continue;
        const lancamento = lancamentos.get(existente.financial_entry_id);
        // Ruling R5: a conta cancelada por um acordo de fiado (tem `agreement_id`) nunca revive; as parcelas do acordo a substituem.
        if (lancamento?.status === "cancelled" && lancamento.agreement_id) continue;
        if (automatico && compararMeses(m, atual) > 0 && (lancamento?.notes ?? "").includes(NOTA_VIROU_AUTOMATICO)) continue;
        const voltaAoRateio = lancamento?.status === "cancelled" && !canceladaAMao(lancamento);
        if (lancamento?.status === "cancelled" && !(voltaAoRateio && parte > 0)) continue;
        const vencimento = diaDoMes(m, d.due_day);
        await tx.financialEntry.update({
          where: { id: existente.financial_entry_id },
          data:
            parte > 0
              ? {
                  ...(mudouValor || voltaAoRateio ? { amount: parte / 100 } : {}),
                  // A conta a receber guarda a categoria fixa da conta avulsa; o devedor acompanha o modelo.
                  ...(d.kind === "pagar"
                    ? { category: d.category, emporio_supplier_id: d.supplier_id, emporio_other_name: d.other_name }
                    : {
                        emporio_customer_id: d.customer_id,
                        emporio_other_name: d.other_name,
                        emporio_manual_description: `${d.name} (${mesPorExtenso(m)})`,
                      }),
                  ...(mudouOCentro && lancamento?.emporio_cost_center_id === t.cost_center_id ? { emporio_cost_center_id: centroDaFixa } : {}),
                  ...(mudouODia || voltaAoRateio ? { due_date: vencimento } : {}),
                  ...(voltaAoRateio ? { notes: semNotaSaiuDoRateio(lancamento?.notes ?? null) } : {}),
                  status: "pending",
                  paid_at: null,
                  updated_by_user_id: ator.id,
                }
              : cancelarPorRateio(existente.financial_entry_id),
        });
      }
      // A loja que saiu do rateio: a conta futura sem pagamento e ainda não cancelada é cancelada, com a marca.
      for (const o of ocorrencias) {
        if (textoDoMes(mesDaData(o.period)) !== textoDoMes(m)) continue;
        if (d.splits.some((s) => s.establishment_id === o.establishment_id)) continue;
        if (pagas.has(o.financial_entry_id)) continue;
        if (lancamentos.get(o.financial_entry_id)?.status === "cancelled") continue;
        await tx.financialEntry.update({
          where: { id: o.financial_entry_id },
          data: cancelarPorRateio(o.financial_entry_id),
        });
      }
    }

    // C42: renomear acompanha a descrição das contas a receber abertas, sem recebimento (inclusive as de um mês
    // fechado, que o laço acima não toca). As com recebimento e as canceladas ficam como estão.
    if (d.kind === "receber" && d.name !== t.name) {
      for (const o of ocorrencias) {
        if (compararMeses(mesDaData(o.period), inicioJanela) < 0 || pagas.has(o.financial_entry_id)) continue;
        await tx.financialEntry.updateMany({
          where: { id: o.financial_entry_id, status: "pending" },
          data: { emporio_manual_description: `${d.name} (${mesPorExtenso(mesDaData(o.period))})` },
        });
      }
    }

    // De automático para manual: completa os 12 meses como o "renovar" faz.
    if (completaOsDoze) {
      const feitas = await tx.fixedExpenseOccurrence.findMany({
        where: { template_id: id },
        select: { establishment_id: true, period: true },
      });
      const chaves = new Set(feitas.map((o) => `${o.establishment_id}|${textoDoMes(mesDaData(o.period))}`));
      for (let i = 0; i < MESES_GERADOS; i++) {
        const m = somarMeses(inicioJanela, i);
        for (const s of d.splits) {
          if (chaves.has(`${s.establishment_id}|${textoDoMes(m)}`)) continue;
          await criarOcorrencia(tx, nova, s.establishment_id, m, partesDe(m).get(s.establishment_id) ?? 0);
        }
      }
    }
  });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  // C40: subir a antecedência gera os meses que faltam agora (voltar a 0 não apaga nada).
  if (automatico && d.advance_months > 0) await garantirOcorrenciasDoMes(db, ator);
  const v = await fixaPorId(db, ator, id);
  return v ? ok(v) : NAO_ACHADO("Despesa fixa");
}

export async function encerrarDespesaFixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<DespesaFixaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const t = await fixaVisivelParaEscrita(db, ator, id);
  if (!t) return NAO_ACHADO("Despesa fixa");
  if (t.ended_at) return fail("EXPENSE_ENDED", "Essa despesa já foi encerrada.", 409);

  const atual = mesAtualEmBrasilia();
  try {
  await transacaoLonga(db, async (tx) => {
    // Qualquer ocorrência do modelo em pedido pendente (mesmo passada ou do mês atual) trava o encerramento.
    const aCancelar = await tx.fixedExpenseOccurrence.findMany({
      where: { template_id: id },
      select: { financial_entry_id: true },
    });
    if (await contaEmAprovacao(tx, aCancelar.map((o) => o.financial_entry_id))) {
      throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "fixed_expense_id"));
    }
    await tx.fixedExpenseTemplate.update({ where: { id }, data: { ended_at: new Date(), updated_by_user_id: ator.id } });
    await registrarNoHistorico(tx, ator, {
      action: "despesa.fixa",
      establishment_id: t.splits.length === 1 ? t.splits[0].establishment_id : null,
      target_type: "despesa_fixa",
      target_id: id,
      summary: `Encerrou a despesa fixa ${t.name}`,
    });
    const futuras = await tx.fixedExpenseOccurrence.findMany({
      where: { template_id: id, period: { gt: primeiroDia(atual) } },
      select: { financial_entry_id: true },
    });
    const pagas = await comPagamento(tx, futuras.map((o) => o.financial_entry_id));
    const livres = futuras.map((o) => o.financial_entry_id).filter((e) => !pagas.has(e));
    // C107: cancelar a conta tira a despesa do mês onde ela vence.
    await guardarPeriodo(tx, await efeitosEconomicosDosTitulos(tx, livres, "id"));
    if (livres.length > 0) {
      await tx.financialEntry.updateMany({
        where: { id: { in: livres }, status: "pending" },
        data: { status: "cancelled", updated_by_user_id: ator.id },
      });
    }
  });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const v = await fixaPorId(db, ator, id);
  return v ? ok(v) : NAO_ACHADO("Despesa fixa");
}

export async function renovarDespesaFixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<DespesaFixaView & { created: number }>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const t = await fixaVisivelParaEscrita(db, ator, id);
  if (!t) return NAO_ACHADO("Despesa fixa");
  if (t.ended_at) return fail("EXPENSE_ENDED", "Essa despesa foi encerrada: cadastre uma nova.", 409);

  // Modelo automático não se renova: o mês seguinte nasce pela leitura. Só garante o mês corrente.
  if (ehCriterioAutomatico(t.split_kind)) {
    await garantirOcorrenciasDoMes(db, ator);
    const v = await fixaPorId(db, ator, id);
    return v ? ok({ ...v, created: 0 }) : NAO_ACHADO("Despesa fixa");
  }

  const atual = mesAtualEmBrasilia();
  const comeco = compararMeses(mesDaData(t.starts_on), atual) > 0 ? mesDaData(t.starts_on) : atual;
  const splits = t.splits.map((s) => ({ establishment_id: s.establishment_id, value: decToNum(s.value) ?? 0 }));
  const base = decToNum(t.amount) ?? 0;
  const mudancas = await db.fixedExpenseAmountChange.findMany({ where: { template_id: id }, select: { amount: true, effective_from: true } });
  const partesDe = (m: MesCivil) => partesManuaisComValor(t.split_kind as "percentual" | "valor", base, valorVigente(base, mudancas, m), splits);

  try {
    const criadas = await transacaoLonga(db, async (tx) => {
      const existentes = await tx.fixedExpenseOccurrence.findMany({
        where: { template_id: id },
        select: { establishment_id: true, period: true },
      });
      const chaves = new Set(existentes.map((o) => `${o.establishment_id}|${textoDoMes(mesDaData(o.period))}`));
      let n = 0;
      for (let i = 0; i < MESES_GERADOS; i++) {
        const m = somarMeses(comeco, i);
        for (const s of splits) {
          if (chaves.has(`${s.establishment_id}|${textoDoMes(m)}`)) continue;
          if (await criarOcorrencia(tx, t, s.establishment_id, m, partesDe(m).get(s.establishment_id) ?? 0)) n++;
        }
      }
      await registrarNoHistorico(tx, ator, {
        action: "despesa.fixa",
        establishment_id: splits.length === 1 ? splits[0].establishment_id : null,
        target_type: "despesa_fixa",
        target_id: id,
        summary: `Renovou a despesa fixa ${t.name} (${n} ${n === 1 ? "conta nova" : "contas novas"})`,
      });
      return n;
    });
    const v = await fixaPorId(db, ator, id);
    return v ? ok({ ...v, created: criadas }) : NAO_ACHADO("Despesa fixa");
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    // Duas renovações ao mesmo tempo: a segunda esbarra no único por modelo, loja e mês.
    if (ehErroUnico(err)) return fail("CONFLICT", "A despesa foi renovada ao mesmo tempo. Tente de novo.", 409);
    throw err;
  }
}

/**
 * Q277: redivide o mês do rateio automático com as lojas e bases de hoje. Recusa mês passado ou com alguma conta
 * paga (lição `o-mes-que-ja-tem-conta-paga-nao-se-recalcula`). Cancela as contas com `NOTA_RECALCULADO` e cria
 * novas; a cancelada à mão fica como está.
 */
export async function recalcularMesDaDespesaFixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  modeloId: string,
  input: { month: string },
): Promise<ActionResult<{ month: string; parts: { establishment_id: string; amount: number }[] }>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const t = await fixaVisivelParaEscrita(db, ator, modeloId);
  if (!t) return NAO_ACHADO("Despesa fixa");
  if (t.ended_at) return fail("EXPENSE_ENDED", "Essa despesa foi encerrada e não pode mais ser alterada.", 409);
  const kind = t.split_kind;
  if (!ehCriterioAutomatico(kind)) {
    return fail("VALIDATION_ERROR", "Só a despesa dividida por faturamento, área ou funcionários se recalcula.", 422, "split_kind");
  }
  const mes = lerMes(input?.month);
  if (!mes) return fail("VALIDATION_ERROR", "Escolha o mês no formato AAAA-MM.", 422, "month");
  if (compararMeses(mes, mesAtualEmBrasilia()) < 0) {
    return fail("VALIDATION_ERROR", "Só o mês corrente ou um mês futuro pode ser recalculado.", 422, "month");
  }
  if (compararMeses(mes, mesDaData(t.starts_on)) < 0) {
    return fail("VALIDATION_ERROR", "A despesa ainda não valia nesse mês.", 422, "month");
  }

  const lojas = await lojasDoRateio(db);
  if (lojas.length === 0) return fail("VALIDATION_ERROR", "Não há loja para dividir a despesa.", 422, "month");
  const { partes } = await ratearOMes(db, kind, centavos(decToNum(t.amount) ?? 0), lojas, mes);
  const nomes = new Map(lojas.map((l) => [l.id, l.name]));
  const modelo = { id: t.id, name: t.name, kind: t.kind, category: t.category, due_day: t.due_day, cost_center_id: t.cost_center_id, customer_id: t.customer_id, supplier_id: t.supplier_id, other_name: t.other_name };

  try {
    // Serializável e cancelamento condicional: pagamento concorrente não pode deixar conta paga cancelada.
    await runSerializableTenantTransaction(db, async (txs) => {
      const tx = txs as unknown as Tx;
      const doMes = await tx.fixedExpenseOccurrence.findMany({
        where: { template_id: modeloId, period: primeiroDia(mes) },
        select: { id: true, establishment_id: true, financial_entry_id: true },
      });
      const ids = doMes.map((o) => o.financial_entry_id);
      const lancamentos = new Map(
        (await tx.financialEntry.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, notes: true, agreement_id: true, emporio_archived_at: true } })).map((e) => [e.id, e]),
      );
      const pagas = await comPagamento(tx, ids);
      if (doMes.some((o) => pagas.has(o.financial_entry_id) || lancamentos.get(o.financial_entry_id)?.status === "paid")) {
        throw new RecusaDespesa(
          fail("MES_FECHADO", `${mesPorExtenso(mes)} já tem conta paga: o mês está fechado e não se recalcula.`, 409, "month"),
        );
      }
      if (await contaEmAprovacao(tx, ids)) {
        throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "month"));
      }
      // C107: o vencimento das contas canceladas também passa pela guarda.
      await guardarPeriodo(tx, await efeitosEconomicosDosTitulos(tx, ids, "month"));

      const cancelar = async (lanc: { id: string; notes: string | null }) => {
        // C9: a trava de "sem pagamento" é a baixa viva (a estornada por inteiro entra no recálculo).
        const viva = await temBaixaViva(tx, lanc.id);
        const { count } = await tx.financialEntry.updateMany({
          where: { id: lanc.id, status: "pending" },
          data: {
            status: "cancelled",
            notes: lanc.notes ? `${lanc.notes}${SEPARADOR_NOTA}${NOTA_RECALCULADO}` : NOTA_RECALCULADO,
            updated_by_user_id: ator.id,
          },
        });
        if (count !== 1 || viva) {
          throw new RecusaDespesa(
            fail("MES_FECHADO", `${mesPorExtenso(mes)} já tem conta paga: o mês está fechado e não se recalcula.`, 409, "month"),
          );
        }
      };

      const mudancas: { campo: string; antes: string | null; depois: string | null }[] = [];
      for (const l of lojas) {
        const parte = partes.get(l.id) ?? 0;
        const o = doMes.find((x) => x.establishment_id === l.id);
        const lanc = o ? lancamentos.get(o.financial_entry_id) : undefined;
        // Ruling R5: a conta absorvida por acordo de fiado fica como está, como a cancelada à mão.
        if (o && lanc?.status === "cancelled" && (canceladaAMao(lanc) || lanc.agreement_id)) continue;
        const antes = lanc && lanc.status !== "cancelled" ? "conta ativa" : null;
        if (lanc && lanc.status !== "cancelled") await cancelar(lanc);
        if (parte <= 0) {
          if (antes) mudancas.push({ campo: nomes.get(l.id) ?? "loja", antes, depois: "sem parte" });
          continue;
        }
        if (!o) {
          await criarOcorrencia(tx, modelo, l.id, mes, parte, "month");
        } else {
          // A ocorrência é única por (modelo, loja, mês): ela passa a apontar para a conta nova.
          const conta = await contaDaOcorrencia(tx, modelo, l.id, mes, parte, "month");
          await tx.fixedExpenseOccurrence.update({ where: { id: o.id }, data: { financial_entry_id: conta.id } });
        }
        mudancas.push({ campo: nomes.get(l.id) ?? "loja", antes, depois: dinheiro(parte / 100) });
      }

      // Loja arquivada (ou fora do rateio): a conta não paga dela sai do mês, senão a soma passa do valor do modelo.
      const doRateio = new Set(lojas.map((l) => l.id));
      for (const o of doMes) {
        if (doRateio.has(o.establishment_id)) continue;
        const lanc = lancamentos.get(o.financial_entry_id);
        if (!lanc || lanc.status === "cancelled") continue;
        await cancelar(lanc);
        mudancas.push({ campo: "loja fora do rateio", antes: "conta ativa", depois: "sem parte" });
      }

      await registrarNoHistorico(tx, ator, {
        action: "despesa.fixa.recalcular",
        target_type: "despesa_fixa",
        target_id: t.id,
        summary: `Recalculou ${mesPorExtenso(mes)} do ${t.name} pelo rateio ${RATEIO_ROTULO_SERVIDOR[kind].toLowerCase()}: ${lojas
          .map((l) => `${l.name} ${dinheiro((partes.get(l.id) ?? 0) / 100)}`)
          .join(", ")}`,
        changes: mudancas,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    if (ehErroUnico(err)) return fail("CONFLICT", "O mês foi recalculado ao mesmo tempo. Tente de novo.", 409);
    throw err;
  }

  return ok({
    month: textoDoMes(mes),
    parts: lojas.filter((l) => (partes.get(l.id) ?? 0) > 0).map((l) => ({ establishment_id: l.id, amount: (partes.get(l.id) ?? 0) / 100 })),
  });
}

// Mudança de valor com vigência (C41)

export type MudancaDeValorView = {
  id: string;
  amount: number;
  /** O primeiro dia do mês (AAAA-MM-DD). */
  effective_from: string;
  reason: string;
  created_by_user_id: string | null;
  created_at: string;
};

export type OcorrenciaDaMudancaView = {
  occurrence_id: string;
  financial_entry_id: string;
  establishment_id: string;
  establishment_name: string;
  /** AAAA-MM. */
  period: string;
  due_date: string | null;
  current_amount: number;
  /** A parte da loja no mês com o valor vigente. */
  new_amount: number;
  /** Com baixa (parcial ou total): nunca muda. */
  locked: boolean;
  locked_reason: string | null;
  /** Aberta e com valor diferente do vigente: falta confirmar. */
  needs_apply: boolean;
};

export type MudancaDeValorComOcorrencias = MudancaDeValorView & { occurrences: OcorrenciaDaMudancaView[] };

const MOTIVO_COM_PAGAMENTO = "já tem pagamento";

function viewDaMudanca(c: { id: string; amount: unknown; effective_from: Date; reason: string; created_by_user_id: string | null; created_at: Date }): MudancaDeValorView {
  return {
    id: c.id,
    amount: decToNum(c.amount) ?? 0,
    effective_from: diaIso(c.effective_from),
    reason: c.reason,
    created_by_user_id: c.created_by_user_id,
    created_at: c.created_at.toISOString(),
  };
}

/** Normaliza `effective_from`: Date, `AAAA-MM` ou `AAAA-MM-DD` (este só no dia 1). */
function lerVigencia(v: unknown): ActionResult<MesCivil> {
  const pedido = "Informe o mês em que o valor novo começa (AAAA-MM).";
  let txt: string | null = null;
  if (v instanceof Date) txt = dataValida(v) ? diaIso(v) : null;
  else if (typeof v === "string") txt = v.trim();
  if (!txt) return fail("VALIDATION_ERROR", pedido, 422, "effective_from");
  const completa = /^(\d{4}-\d{2})-(\d{2})$/.exec(txt);
  if (completa) {
    if (completa[2] !== "01") {
      return fail("VALIDATION_ERROR", "O valor novo vale a partir do primeiro dia de um mês.", 422, "effective_from");
    }
    txt = completa[1];
  }
  const mes = lerMes(txt);
  return mes ? ok(mes) : fail("VALIDATION_ERROR", pedido, 422, "effective_from");
}

/** A parte de cada loja no mês (centavos) com o valor vigente nele. */
async function partesVigentesDoMes(
  db: TenantPrismaClient,
  t: { split_kind: SplitKind; amount: unknown; splits: { establishment_id: string; value: unknown }[] },
  mudancas: MudancaDeValor[],
  mes: MesCivil,
  lojas: LojaDoRateio[],
): Promise<Map<string, number>> {
  const base = decToNum(t.amount) ?? 0;
  const vigente = valorVigente(base, mudancas, mes);
  if (ehCriterioAutomatico(t.split_kind)) return (await ratearOMes(db, t.split_kind, centavos(vigente), lojas, mes)).partes;
  if (t.split_kind !== "percentual" && t.split_kind !== "valor") return new Map();
  const splits = t.splits.map((s) => ({ establishment_id: s.establishment_id, value: decToNum(s.value) ?? 0 }));
  return partesManuaisComValor(t.split_kind, base, vigente, splits);
}

/** Só as não canceladas; `ateExclusivo` nulo = sem fim. */
async function ocorrenciasDaVigencia(
  db: TenantPrismaClient,
  t: FixaRow,
  mudancas: MudancaDeValor[],
  de: MesCivil,
  ateExclusivo: MesCivil | null,
): Promise<OcorrenciaDaMudancaView[]> {
  const linhas = await db.fixedExpenseOccurrence.findMany({
    where: { template_id: t.id, period: { gte: primeiroDia(de), ...(ateExclusivo ? { lt: primeiroDia(ateExclusivo) } : {}) } },
    orderBy: [{ period: "asc" }, { id: "asc" }],
    select: {
      id: true,
      establishment_id: true,
      period: true,
      financial_entry_id: true,
      establishment: { select: { name: true } },
      financial_entry: { select: { amount: true, status: true, due_date: true } },
    },
  });
  const vivas = linhas.filter((o) => o.financial_entry.status !== "cancelled");
  if (vivas.length === 0) return [];
  const pagas = await comPagamento(db as unknown as Tx, vivas.map((o) => o.financial_entry_id));
  const lojas = ehCriterioAutomatico(t.split_kind) ? await lojasDoRateio(db) : [];
  const partesPorMes = new Map<string, Map<string, number>>();
  const saida: OcorrenciaDaMudancaView[] = [];
  for (const o of vivas) {
    const mes = mesDaData(o.period);
    const chave = textoDoMes(mes);
    if (!partesPorMes.has(chave)) partesPorMes.set(chave, await partesVigentesDoMes(db, t, mudancas, mes, lojas));
    const atual = decToNum(o.financial_entry.amount) ?? 0;
    const parte = partesPorMes.get(chave)!.get(o.establishment_id);
    const novo = parte && parte > 0 ? parte / 100 : atual;
    const travada = pagas.has(o.financial_entry_id) || o.financial_entry.status === "paid";
    saida.push({
      occurrence_id: o.id,
      financial_entry_id: o.financial_entry_id,
      establishment_id: o.establishment_id,
      establishment_name: o.establishment.name,
      period: chave,
      due_date: o.financial_entry.due_date ? diaIso(o.financial_entry.due_date) : null,
      current_amount: atual,
      new_amount: novo,
      locked: travada,
      locked_reason: travada ? MOTIVO_COM_PAGAMENTO : null,
      needs_apply: !travada && centavos(novo) !== centavos(atual),
    });
  }
  return saida;
}

const mudancasDoModelo = (db: TenantPrismaClient, id: string) =>
  db.fixedExpenseAmountChange.findMany({ where: { template_id: id }, orderBy: { effective_from: "asc" } });

/**
 * C41: registra o valor novo a partir de um mês sem mexer em conta: devolve as ocorrências alcançadas, que a pessoa
 * confirma uma a uma (`aplicarValorVigenteAction`). Mês ainda não gerado nasce com o vigente.
 */
export async function mudarValorDaDespesaFixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { amount: number; effective_from: Date | string; reason: string },
): Promise<ActionResult<{ change: MudancaDeValorView; occurrences: OcorrenciaDaMudancaView[] }>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  semEfeitoNoPeriodo("só registra a mudança de valor da despesa fixa: nenhuma conta muda até a pessoa confirmar cada uma (aplicar o valor vigente tem a guarda própria)");
  const t = await fixaVisivelParaEscrita(db, ator, id);
  if (!t) return NAO_ACHADO("Despesa fixa");
  if (t.ended_at) return fail("EXPENSE_ENDED", "Essa despesa foi encerrada e não pode mais ser alterada.", 409);

  const raw = (input ?? {}) as unknown as Record<string, unknown>;
  if (!numero(raw.amount) || centavos(raw.amount) <= 0) {
    return fail("VALIDATION_ERROR", "O valor novo deve ser maior que zero.", 422, "amount");
  }
  const amount = arred2(raw.amount);
  const vigencia = lerVigencia(raw.effective_from);
  if (!vigencia.ok) return vigencia;
  const mes = vigencia.data;
  const motivo = texto(raw.reason);
  if (!motivo) return fail("VALIDATION_ERROR", "Diga o motivo da mudança de valor.", 422, "reason");
  if (motivo.length > 200) return fail("VALIDATION_ERROR", "O motivo deve ter até 200 caracteres.", 422, "reason");
  if (compararMeses(mes, mesDaData(t.starts_on)) < 0) {
    return fail("VALIDATION_ERROR", "A despesa ainda não valia nesse mês.", 422, "effective_from");
  }
  const JA_EXISTE = () => fail("AMOUNT_CHANGE_EXISTS", `Já existe uma mudança de valor para ${mesPorExtenso(mes)}.`, 409, "effective_from");
  if (await db.fixedExpenseAmountChange.findFirst({ where: { template_id: id, effective_from: primeiroDia(mes) }, select: { id: true } })) {
    return JA_EXISTE();
  }

  let criada: { id: string };
  try {
    criada = await transacaoLonga(db, async (tx) => {
      const c = await tx.fixedExpenseAmountChange.create({
        data: scoped({ template_id: id, amount, effective_from: primeiroDia(mes), reason: motivo, created_by_user_id: ator.id }),
        select: { id: true },
      });
      await registrarNoHistorico(tx, ator, {
        action: "despesa.fixa.valor",
        establishment_id: t.splits.length === 1 && !ehCriterioAutomatico(t.split_kind) ? t.splits[0].establishment_id : null,
        target_type: "despesa_fixa",
        target_id: id,
        summary: `Mudou o valor da despesa fixa ${t.name} de ${dinheiro(decToNum(t.amount) ?? 0)} para ${dinheiro(amount)} a partir de ${mesPorExtenso(mes)}: ${motivo}`,
        changes: [{ campo: "Valor a partir de " + mesPorExtenso(mes), antes: dinheiro(decToNum(t.amount) ?? 0), depois: dinheiro(amount) }],
      });
      return c;
    });
  } catch (err) {
    if (ehErroUnico(err)) return JA_EXISTE();
    throw err;
  }

  const todas = await mudancasDoModelo(db, id);
  const nova = todas.find((c) => c.id === criada.id);
  if (!nova) return NAO_ACHADO("Mudança de valor");
  const seguinte = todas.find((c) => c.effective_from.getTime() > nova.effective_from.getTime());
  const occurrences = await ocorrenciasDaVigencia(db, t, todas, mes, seguinte ? mesDaData(seguinte.effective_from) : null);
  return ok({ change: viewDaMudanca(nova), occurrences });
}

/** Da mais antiga à mais nova, cada uma com as ocorrências que alcança. */
export async function listarMudancasDeValorAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<MudancaDeValorComOcorrencias[]>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const t = await fixaVisivelParaEscrita(db, ator, id);
  if (!t) return NAO_ACHADO("Despesa fixa");
  const todas = await mudancasDoModelo(db, id);
  const saida: MudancaDeValorComOcorrencias[] = [];
  for (let i = 0; i < todas.length; i++) {
    const proxima = todas[i + 1];
    saida.push({
      ...viewDaMudanca(todas[i]),
      occurrences: await ocorrenciasDaVigencia(db, t, todas, mesDaData(todas[i].effective_from), proxima ? mesDaData(proxima.effective_from) : null),
    });
  }
  return ok(saida);
}

export type ValorAplicadoView = {
  occurrence_id: string;
  financial_entry_id: string;
  establishment_id: string;
  period: string;
  previous_amount: number;
  amount: number;
  /** Falso quando a conta já tinha o valor vigente: nada a mudar. */
  changed: boolean;
};

/**
 * C41: põe o valor vigente em UMA conta aberta e sem baixa, atualizando o mesmo lançamento. Aceita `occurrence_id`
 * ou `financial_entry_id`. Idempotente.
 */
export async function aplicarValorVigenteAction(
  db: TenantPrismaClient,
  ator: Ator,
  modeloId: string,
  input: { occurrence_id?: string | null; financial_entry_id?: string | null },
): Promise<ActionResult<ValorAplicadoView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const t = await fixaVisivelParaEscrita(db, ator, modeloId);
  if (!t) return NAO_ACHADO("Despesa fixa");
  if (t.ended_at) return fail("EXPENSE_ENDED", "Essa despesa foi encerrada e não pode mais ser alterada.", 409);

  const porOcorrencia = idOuNulo(input?.occurrence_id);
  const porLancamento = idOuNulo(input?.financial_entry_id);
  if (!porOcorrencia && !porLancamento) {
    return fail("VALIDATION_ERROR", "Escolha a conta a atualizar (occurrence_id ou financial_entry_id).", 422, "occurrence_id");
  }
  const o = await db.fixedExpenseOccurrence.findFirst({
    where: { template_id: modeloId, ...(porOcorrencia ? { id: porOcorrencia } : { financial_entry_id: porLancamento! }) },
    select: {
      id: true,
      establishment_id: true,
      period: true,
      financial_entry_id: true,
      financial_entry: { select: { amount: true, status: true } },
    },
  });
  if (!o) return NAO_ACHADO("Conta da despesa fixa", "occurrence_id");
  if (o.financial_entry.status === "cancelled") {
    return fail("OCCURRENCE_CANCELLED", "Essa conta foi cancelada: não há o que atualizar.", 409, "occurrence_id");
  }
  const COM_PAGAMENTO = () =>
    fail("OCCURRENCE_HAS_PAYMENT", `Essa conta ${MOTIVO_COM_PAGAMENTO}: o valor dela não muda.`, 409, "occurrence_id");
  if ((await comPagamento(db as unknown as Tx, [o.financial_entry_id])).size > 0 || o.financial_entry.status === "paid") {
    return COM_PAGAMENTO();
  }
  if (await contaEmAprovacao(db as unknown as Tx, [o.financial_entry_id])) {
    return fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "occurrence_id");
  }

  const mes = mesDaData(o.period);
  const mudancas = await mudancasDoModelo(db, modeloId);
  const lojas = ehCriterioAutomatico(t.split_kind) ? await lojasDoRateio(db) : [];
  const parte = (await partesVigentesDoMes(db, t, mudancas, mes, lojas)).get(o.establishment_id) ?? 0;
  const anterior = decToNum(o.financial_entry.amount) ?? 0;
  const pronto = (amount: number, changed: boolean) =>
    ok({
      occurrence_id: o.id,
      financial_entry_id: o.financial_entry_id,
      establishment_id: o.establishment_id,
      period: textoDoMes(mes),
      previous_amount: anterior,
      amount,
      changed,
    });
  // Loja sem parte no mês (critério sem base): não há valor a pôr, a conta fica como está.
  if (parte <= 0 || parte === centavos(anterior)) return pronto(anterior, false);

  try {
    await runSerializableTenantTransaction(db, async (txs) => {
      const tx = txs as unknown as Tx;
      // C107: o valor da conta muda o resultado do mês do vencimento dela (que pode ser um mês passado).
      await guardarPeriodo(tx, await efeitosEconomicosDosTitulos(tx, [o.financial_entry_id], "occurrence_id"));
      const viva = await temBaixaViva(tx, o.financial_entry_id);
      const { count } = await tx.financialEntry.updateMany({
        where: { id: o.financial_entry_id, status: "pending" },
        data: { amount: parte / 100, updated_by_user_id: ator.id },
      });
      // Um pagamento confirmado entre a checagem e a escrita: a escrita volta inteira.
      if (count !== 1 || viva) throw new RecusaDespesa(COM_PAGAMENTO());
      await registrarNoHistorico(tx, ator, {
        action: "despesa.fixa.valor_aplicar",
        establishment_id: o.establishment_id,
        target_type: "despesa_fixa",
        target_id: t.id,
        summary: `Aplicou o valor vigente à conta de ${mesPorExtenso(mes)} do ${t.name}: de ${dinheiro(anterior)} para ${dinheiro(parte / 100)}`,
        changes: [{ campo: "Valor", antes: dinheiro(anterior), depois: dinheiro(parte / 100) }],
      });
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  return pronto(parte / 100, true);
}

/**
 * Gatilho de leitura do rateio automático: faz nascer as ocorrências de `mes` (e da antecedência) e refaz as que a
 * troca de critério cancelou. Idempotente (único `(modelo, loja, mês)`) e nunca lança. Devolve quantas nasceram.
 */
export async function garantirOcorrenciasDoMes(
  db: TenantPrismaClient,
  ator: Ator,
  mes: MesCivil = mesAtualEmBrasilia(),
): Promise<number> {
  let nasceram = await garantirUmMes(db, ator, mes, 0);
  // C40: antecedência.
  try {
    const maior = await db.fixedExpenseTemplate.findFirst({
      where: { ended_at: null, split_kind: { in: [...CRITERIOS_AUTOMATICOS] }, advance_months: { gt: 0 } },
      orderBy: { advance_months: "desc" },
      select: { advance_months: true },
    });
    for (let k = 1; k <= (maior?.advance_months ?? 0); k++) nasceram += await garantirUmMes(db, ator, somarMeses(mes, k), k);
  } catch (e) {
    console.warn("garantirOcorrenciasDoMes (antecedência) falhou", e);
  }
  return nasceram;
}

/** Um mês do gatilho: com `adiante` > 0, só os modelos cuja antecedência alcança esse mês. */
async function garantirUmMes(db: TenantPrismaClient, ator: Ator, mes: MesCivil, adiante: number): Promise<number> {
  try {
    const modelos = await db.fixedExpenseTemplate.findMany({
      where: {
        ended_at: null,
        split_kind: { in: [...CRITERIOS_AUTOMATICOS] },
        starts_on: { lte: primeiroDia(mes) },
        ...(adiante > 0 ? { advance_months: { gte: adiante } } : {}),
      },
      select: {
        id: true,
        name: true,
        kind: true,
        customer_id: true,
        supplier_id: true,
        other_name: true,
        category: true,
        cost_center_id: true,
        due_day: true,
        amount: true,
        split_kind: true,
        amount_changes: { select: { amount: true, effective_from: true } },
      },
    });
    if (modelos.length === 0) return 0;
    const lojas = await lojasDoRateio(db);
    if (lojas.length === 0) return 0;
    const fechamentos = await db.emporioPeriodClose.findMany({
      where: { reopened_at: null, kind: "economico", month: textoDoMes(mes) },
      select: { company_id: true },
    });
    const empresasFechadas = new Set(fechamentos.map((f) => f.company_id));
    const lojasFechadas = new Set(
      empresasFechadas.size === 0
        ? []
        : (await db.establishment.findMany({ where: { id: { in: lojas.map((l) => l.id) } }, select: { id: true, company_id: true } }))
            .filter((l) => empresasFechadas.has(l.company_id))
            .map((l) => l.id),
    );
    const feitas = await db.fixedExpenseOccurrence.findMany({
      where: { template_id: { in: modelos.map((m) => m.id) }, period: primeiroDia(mes) },
      select: {
        template_id: true,
        establishment_id: true,
        financial_entry_id: true,
        financial_entry: { select: { status: true, notes: true, agreement_id: true } },
      },
    });

    let nasceram = 0;
    for (const m of modelos) {
      const kind = m.split_kind;
      if (!ehCriterioAutomatico(kind)) continue;
      const doModelo = feitas.filter((o) => o.template_id === m.id);
      const refazer = doModelo.filter(
        (o) => o.financial_entry.status === "cancelled" && !o.financial_entry.agreement_id && (o.financial_entry.notes ?? "").includes(NOTA_VIROU_AUTOMATICO),
      );
      // Mês nascido (há ocorrência fora as de `refazer`) não ganha loja nova: a soma passaria do valor da despesa.
      // Ela entra no mês seguinte ou numa edição.
      const nascido = doModelo.length > refazer.length;
      // Mês com conta paga: refazer as irmãs canceladas somaria acima do valor do modelo.
      if (doModelo.some((o) => o.financial_entry.status === "paid")) continue;
      const faltam = nascido ? [] : lojas.filter((l) => !doModelo.some((o) => o.establishment_id === l.id));
      if (faltam.length === 0 && refazer.length === 0) continue;

      const { partes } = await ratearOMes(db, kind, centavos(valorVigente(decToNum(m.amount) ?? 0, m.amount_changes, mes)), lojas, mes);
      // C119: loja de empresa com o mês fechado é pulada, sem recusar: não derruba as outras lojas e modelos.
      const aCriar = faltam.filter((l) => (partes.get(l.id) ?? 0) > 0 && !lojasFechadas.has(l.id));
      const aRefazer = refazer.filter((o) => (partes.get(o.establishment_id) ?? 0) > 0 && !lojasFechadas.has(o.establishment_id));
      if (aCriar.length === 0 && aRefazer.length === 0) continue;

      const nomes = new Map(lojas.map((l) => [l.id, l.name]));
      try {
        await transacaoLonga(db, async (tx) => {
          const nasceu: string[] = [];
          for (const l of aCriar) {
            if (await criarOcorrencia(tx, m, l.id, mes, partes.get(l.id) ?? 0)) nasceu.push(l.id);
          }
          // C107: refazer troca o vencimento antigo da conta cancelada pelo novo; as duas datas passam pela guarda.
          await guardarPeriodo(tx, [
            ...(await efeitosEconomicosDosTitulos(tx, aRefazer.map((o) => o.financial_entry_id), "due_day")),
            ...(await Promise.all(
              aRefazer.map(async (o) => ({
                companyId: await empresaDaLojaNaTx(tx, o.establishment_id),
                data: diaDoMes(mes, m.due_day),
                tipo: "economico" as const,
                field: "due_day",
              })),
            )),
          ]);
          for (const o of aRefazer) {
            // Condicional: de dois leitores ao mesmo tempo, só o que acha a conta ainda cancelada a refaz.
            const refeita = await tx.financialEntry.updateMany({
              where: { id: o.financial_entry_id, status: "cancelled", notes: { contains: NOTA_VIROU_AUTOMATICO } },
              data: {
                status: "pending",
                amount: (partes.get(o.establishment_id) ?? 0) / 100,
                due_date: diaDoMes(mes, m.due_day),
                notes: semNotaSaiuDoRateio(o.financial_entry.notes),
                paid_at: null,
                updated_by_user_id: ator.id,
              },
            });
            if (refeita.count === 1) nasceu.push(o.establishment_id);
          }
          if (nasceu.length === 0) return;
          await registrarNoHistorico(tx, ator, {
            action: "despesa.fixa",
            target_type: "despesa_fixa",
            target_id: m.id,
            summary: `A ocorrência de ${mesPorExtenso(mes)} do ${m.name} nasceu pelo rateio ${RATEIO_ROTULO_SERVIDOR[kind].toLowerCase()}: ${nasceu
              .map((id) => `${nomes.get(id)} ${dinheiro((partes.get(id) ?? 0) / 100)}`)
              .join(", ")}`,
            changes: nasceu.map((id) => ({
              campo: nomes.get(id) ?? "loja",
              antes: null,
              depois: dinheiro((partes.get(id) ?? 0) / 100),
            })),
          });
          nasceram += nasceu.length;
        });
      } catch (e) {
        // Outro leitor chegou antes: a transação inteira volta e a ocorrência dele vale.
        if (!ehErroUnico(e)) throw e;
      }
    }
    return nasceram;
  } catch (e) {
    console.warn("garantirOcorrenciasDoMes falhou", e);
    return 0;
  }
}

// Contas a pagar do Empório (Q98, Q100)

export type ContaAPagarView = {
  entry_id: string;
  origin: "vendeu_pagou" | "despesa_fixa" | "compra" | "frete" | "avulsa";
  /** Da compra: o nome do fornecedor, ou "Compra sem fornecedor". */
  name: string;
  category: string | null;
  cost_center: { id: string; code: number; code_label: string | null; name: string } | null;
  establishment_id: string | null;
  establishment_name: string | null;
  amount: number;
  paid_amount: number;
  open_amount: number;
  /** Pelo pago líquido. */
  situation: Situacao;
  due_date: string | null;
  /** C19: a previsão de liquidação (AAAA-MM-DD), quando houver; só o fluxo projetado a usa. */
  expected_on: string | null;
  status: "pending" | "paid" | "cancelled";
  /** Da regra do Vendeu, Pagou ou do frete: a venda que gerou a conta. */
  sale_id: string | null;
  /** Número da venda (só `origin: "frete"`). */
  sale_number: number | null;
  sale_variable_expense_id: string | null;
  template_id: string | null;
  period: string | null;
  purchase_id: string | null;
  /** Fornecedor ou nome de Outros; nulo em `vendeu_pagou`. */
  supplier_name: string | null;
  /** Fornecedor cadastrado, para o link; nulo em `vendeu_pagou` ou com "outro nome". */
  supplier_id: string | null;
  can_correct: boolean;
  /** C170: nulo se não está arquivada; o motivo vem da última nota `Arquivada: `. */
  archived_at: string | null;
  archive_reason: string | null;
  /** Q597: avulsa sem nota, sem máquina e sem lançamento direto; só ela se edita. */
  pure_manual: boolean;
  /** Nulo na conta sem autor gravado. */
  created_by_user_id: string | null;
  /** Q630: quem lançou a conta; na compra, quem lançou a compra. Nulo sem autor ou de autor que não existe mais. */
  created_by_name: string | null;
};

const INCLUDE_CONTA = {
  payments: { select: { amount: true } },
  establishment: { select: { name: true } },
  emporio_supplier: { select: { name: true } },
  emporio_cost_center: { select: { id: true, code: true, code_label: true, name: true } },
  sale_variable_expense: { include: { rule: { select: { name: true } } } },
  fixed_occurrence: { include: { template: { select: { id: true, name: true } } } },
} as const;

type ContaRow = Prisma.FinancialEntryGetPayload<{ include: typeof INCLUDE_CONTA }>;

/** C160, C161: quem recebe, o fornecedor ou o nome de "Outros". */
export function nomeDoDestinatario(e: {
  emporio_supplier?: { name: string } | null;
  emporio_other_name?: string | null;
}): string | null {
  return e.emporio_supplier?.name ?? e.emporio_other_name ?? null;
}

/** Só para linha já conferida por `filtroDoEmporio` ou `acharContaDoEmporio`: o que sobra é tratado como compra. */
/** `comOrigemPropria` vem de `contasComOrigemPropria`; sem ele, `pure_manual` sai falso. */
function viewDaConta(
  e: ContaRow,
  saleNumber: number | null = null,
  comOrigemPropria: Set<string> | null = null,
  autorDaLinha: string | null = null,
): ContaAPagarView {
  const sve = e.sale_variable_expense;
  const occ = e.fixed_occurrence;
  const avulsa = e.emporio_manual;
  const frete = !avulsa && !sve && !occ && e.category === CATEGORIA_FRETE;
  const compra = !avulsa && !sve && !occ && !frete;
  const valorCent = centavos(decToNum(e.amount) ?? 0);
  const pagoCent = e.payments.reduce((s, p) => s + centavos(decToNum(p.amount) ?? 0), 0);
  const aberto = e.status === "cancelled" ? 0 : Math.max(0, valorCent - pagoCent);
  return {
    entry_id: e.id,
    origin: avulsa ? "avulsa" : sve ? "vendeu_pagou" : occ ? "despesa_fixa" : frete ? "frete" : "compra",
    name: avulsa ? (e.emporio_manual_description ?? "Conta avulsa") : sve
      ? sve.rule.name
      : occ
        ? occ.template.name
        : frete
          ? CATEGORIA_FRETE
          : (e.emporio_supplier?.name ?? "Compra sem fornecedor"),
    purchase_id: compra ? e.related_id : null,
    // C81: no frete é a transportadora, que o encontro de contas casa com o cliente.
    supplier_name: compra || avulsa || frete || occ ? nomeDoDestinatario(e) : null,
    supplier_id: compra || avulsa || frete || occ ? e.emporio_supplier_id : null,
    category: e.category,
    cost_center: e.emporio_cost_center,
    establishment_id: e.establishment_id,
    establishment_name: e.establishment?.name ?? null,
    amount: valorCent / 100,
    paid_amount: pagoCent / 100,
    open_amount: aberto / 100,
    situation: situacaoDoTitulo(valorCent / 100, pagoCent / 100),
    due_date: e.due_date ? diaIso(e.due_date) : null,
    expected_on: e.expected_on ? diaIso(e.expected_on) : null,
    status: e.status as ContaAPagarView["status"],
    sale_id: sve ? sve.sale_id : frete ? e.related_id : null,
    sale_number: frete ? saleNumber : null,
    sale_variable_expense_id: sve?.id ?? null,
    template_id: occ ? occ.template_id : null,
    period: occ ? textoDoMes(mesDaData(occ.period)) : null,
    can_correct: !compra && e.status === "pending" && pagoCent === 0,
    archived_at: isoOrNull(e.emporio_archived_at),
    archive_reason: e.emporio_archived_at ? motivoDoArquivamento(e.notes) : null,
    pure_manual: !!comOrigemPropria && avulsa && !e.emporio_direct && !comOrigemPropria.has(e.id),
    created_by_user_id: e.created_by_user_id,
    created_by_name: autorDaLinha,
  };
}

async function numerosDasVendasDoFrete(db: TenantPrismaClient, linhas: ContaRow[]): Promise<Map<string, number>> {
  const ids = [
    ...new Set(
      linhas
        .filter((e) => !e.emporio_manual && !e.sale_variable_expense && !e.fixed_occurrence && e.category === CATEGORIA_FRETE && e.related_id)
        .map((e) => e.related_id as string),
    ),
  ];
  if (ids.length === 0) return new Map();
  const vendas = await db.emporioSale.findMany({ where: { id: { in: ids } }, select: { id: true, number: true } });
  return new Map(vendas.map((v) => [v.id, v.number]));
}

/** Q597: das contas pedidas, as que nasceram de uma nota ou são custo de máquina (mesma leitura de `maquinaDaConta`). */
export async function contasComOrigemPropria(leitor: TenantPrismaClient | Tx, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const tx = leitor as Tx;
  // Em série: o leitor pode ser uma transação, que não aceita consulta paralela.
  const deNota = await tx.emporioReceivedInvoiceEntry.findMany({ where: { financial_entry_id: { in: ids } }, select: { financial_entry_id: true } });
  const deMaquina = await tx.emporioUsedMachineCost.findMany({ where: { financial_entry_id: { in: ids }, canceled_at: null }, select: { financial_entry_id: true } });
  return new Set([...deNota, ...deMaquina].flatMap((l) => (l.financial_entry_id ? [l.financial_entry_id] : [])));
}

export async function viewsDasContas(db: TenantPrismaClient, linhas: ContaRow[]): Promise<ContaAPagarView[]> {
  const numeros = await numerosDasVendasDoFrete(db, linhas);
  const comOrigem = await contasComOrigemPropria(db, linhas.filter((e) => e.emporio_manual).map((e) => e.id));
  // A conta da compra não grava autor: ele está na compra.
  const semAutor = [...new Set(linhas.flatMap((e) => (!e.created_by_user_id && !e.emporio_manual && e.related_id ? [e.related_id] : [])))];
  const compras = semAutor.length
    ? await db.emporioPurchase.findMany({ where: { id: { in: semAutor } }, select: { id: true, created_by_user_id: true } })
    : [];
  const autorDaCompra = new Map(compras.map((c) => [c.id, c.created_by_user_id]));
  const autorDe = (e: ContaRow) => e.created_by_user_id ?? (e.related_id ? (autorDaCompra.get(e.related_id) ?? null) : null);
  const idsDosAutores = [...new Set(linhas.flatMap((e) => autorDe(e) ?? []))];
  const autores = idsDosAutores.length
    ? await db.user.findMany({ where: { id: { in: idsDosAutores } }, select: { id: true, name: true } })
    : [];
  const nomes = new Map(autores.map((u) => [u.id, u.name]));
  return linhas.map((e) =>
    viewDaConta(e, e.related_id ? (numeros.get(e.related_id) ?? null) : null, comOrigem, nomes.get(autorDe(e) ?? "") ?? null),
  );
}

const SO_DO_EMPORIO = [{ sale_variable_expense: { isNot: null } }, { fixed_occurrence: { isNot: null } }];

const SEM_AS_DUAS_FORMAS = { sale_variable_expense: { is: null }, fixed_occurrence: { is: null } };

/** É um `OR`: quem precisar de outro `OR` no mesmo `where` usa `AND`. */
type FiltroDoEmporio = { OR: Prisma.FinancialEntryWhereInput[] };

/**
 * Contas do Empório: avulsa, Vendeu Pagou, despesa fixa, compra não cancelada e frete. Confere só os `related_id`
 * das candidatas (não há relação no Prisma), para não carregar a lista inteira de compras.
 */
async function filtroDoEmporio(
  db: TenantPrismaClient,
  base: Prisma.FinancialEntryWhereInput,
): Promise<FiltroDoEmporio> {
  const candidatas = await db.financialEntry.findMany({
    where: { ...base, related_module: "emporio", entry_type: "expense", emporio_manual: false, ...SEM_AS_DUAS_FORMAS },
    select: { related_id: true },
  });
  const ids = [...new Set(candidatas.map((c) => c.related_id).filter((x): x is string => !!x))];
  const vivas = ids.length
    ? await db.emporioPurchase.findMany({ where: { id: { in: ids }, canceled_at: null }, select: { id: true } })
    : [];
  // Frete: venda cancelada também vale (a conta paga continua; as pendentes já saem pelo status).
  const vendasVivas = ids.length
    ? await db.emporioSale.findMany({ where: { id: { in: ids } }, select: { id: true } })
    : [];
  return {
    OR: [
      { emporio_manual: true },
      ...SO_DO_EMPORIO,
      ...(vivas.length > 0 ? [{ related_id: { in: vivas.map((c) => c.id) } }] : []),
      ...(vendasVivas.length > 0
        ? [{ category: CATEGORIA_FRETE, related_id: { in: vendasVivas.map((v) => v.id) } }]
        : []),
    ],
  };
}

/** O maior `limit` aceito; sem `limit`, a lista traz 200. */
export const TETO_DE_CONTAS_A_PAGAR = 5000;

type FiltroDeContasAPagar = {
  establishment_id?: string;
  /** C29: recorte de uma empresa, cruzado com o alcance do papel. */
  lojas?: Set<string> | null;
  /** `archived` (C170): a cancelada com a marca `emporio_archived_at`, da mais recente para a mais antiga. */
  status?: "pending" | "paid" | "cancelled" | "archived" | "all";
  de?: Date;
  ate?: Date;
  /** Só as contas sem vencimento (`due_date` nulo); `de` e `ate` não valem junto. */
  sem_vencimento?: boolean;
  /** Só as contas deste centro de custo (folha). */
  cost_center_id?: string;
  /** C19 (fluxo projetado): até este dia por `expected_on ?? due_date`. Substitui `de`, `ate` e `sem_vencimento`. */
  ate_da_projecao?: Date;
  /** Só a lista "Pago no período": o lançamento direto saiu dinheiro de verdade e aparece ali, com o selo. */
  incluir_diretos?: boolean;
  limit?: number;
};

async function filtroDeContasAPagar(
  db: TenantPrismaClient,
  ator: Ator,
  opts: FiltroDeContasAPagar,
): Promise<ActionResult<{ where: Prisma.FinancialEntryWhereInput; limite: number }>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro", "lancar_conta"], "mexer nas despesas da loja");
  if (neg) return neg;
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && ((visiveis && !visiveis.has(opts.establishment_id)) || (opts.lojas && !opts.lojas.has(opts.establishment_id)))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const status = opts.status ?? "pending";
  if (status !== "all" && status !== "pending" && status !== "paid" && status !== "cancelled" && status !== "archived") {
    return fail("VALIDATION_ERROR", "Escolha um status válido.", 422, "status");
  }
  const vencimento: Record<string, Date> = {};
  if (dataValida(opts.de)) vencimento.gte = opts.de;
  if (dataValida(opts.ate)) vencimento.lte = opts.ate;
  const limite = opts.limit && opts.limit > 0 ? Math.min(Math.floor(opts.limit), TETO_DE_CONTAS_A_PAGAR) : 200;

  const filtros: Prisma.FinancialEntryWhereInput = {
    ...(opts.establishment_id
      ? { establishment_id: opts.establishment_id }
      : visiveis || opts.lojas
        ? { establishment_id: { in: [...(opts.lojas ? (visiveis ? [...opts.lojas].filter((l) => visiveis.has(l)) : opts.lojas) : (visiveis as Set<string>))] } }
        : {}),
    ...(status === "all" ? {} : status === "archived" ? { status: "cancelled" as const, emporio_archived_at: { not: null } } : { status }),
    ...(opts.cost_center_id ? { emporio_cost_center_id: opts.cost_center_id } : {}),
    // C18: o lançamento direto nasce liquidado e nunca é conta a pagar (só o "Pago no período" o inclui).
    ...(opts.incluir_diretos ? {} : { emporio_direct: false }),
    ...(dataValida(opts.ate_da_projecao)
      ? // AND, não OR: `filtroDoEmporio` devolve o próprio OR e o espalhamento de `filtros` o sobrescreveria.
        { AND: [{ OR: [{ expected_on: { lte: opts.ate_da_projecao } }, { expected_on: null, due_date: { lte: opts.ate_da_projecao } }] }] }
      : opts.sem_vencimento
        ? { due_date: null }
        : Object.keys(vencimento).length > 0
          ? { due_date: vencimento }
          : {}),
  };
  return ok({
    where: {
      related_module: "emporio",
      entry_type: "expense",
      ...(await filtroDoEmporio(db, filtros)),
      ...filtros,
    },
    limite,
  });
}

export async function listarContasAPagarAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: FiltroDeContasAPagar = {},
): Promise<ActionResult<ContaAPagarView[]>> {
  const f = await filtroDeContasAPagar(db, ator, opts);
  if (!f.ok) return f;
  await garantirOcorrenciasDoMes(db, ator);
  const linhas = await db.financialEntry.findMany({
    where: f.data.where,
    include: INCLUDE_CONTA,
    orderBy:
      opts.status === "archived"
        ? [{ emporio_archived_at: "desc" }, { created_at: "desc" }]
        : [{ due_date: "asc" }, { created_at: "asc" }],
    take: f.data.limite,
  });
  return ok(await viewsDasContas(db, linhas));
}

/** Quantas contas o filtro alcança, sem o teto da lista. */
export async function lerQuantidadeDeContasAPagar(
  db: TenantPrismaClient,
  ator: Ator,
  opts: FiltroDeContasAPagar = {},
): Promise<ActionResult<number>> {
  const f = await filtroDeContasAPagar(db, ator, opts);
  if (!f.ok) return f;
  return ok(await db.financialEntry.count({ where: f.data.where }));
}

export type ResumoAPagar = {
  overdue: Faixa;
  due_today: Faixa;
  upcoming: Faixa & { undated_count: number };
  /** `direct`: lançamentos diretos; fora de `total`, `count` e `expected_pct`, mas dentro de `paid_items`. */
  paid: Faixa & { expected_pct: number | null; direct: Faixa };
};

/** Uma linha de "Pago no período" (A pagar). */
export type PagamentoView = {
  id: string;
  /** Estorno (valor negativo), com o motivo em `reason`; `reversed` marca a baixa estornada por inteiro. */
  is_reversal: boolean;
  reason: string | null;
  reversed: boolean;
  /** Dia de calendário (AAAA-MM-DD) em Brasília. */
  paid_on: string;
  entry_id: string;
  name: string;
  supplier_id: string | null;
  supplier_name: string | null;
  origin: ContaAPagarView["origin"];
  /** De onde saiu o dinheiro: "Gaveta da loja X", "Com a gerência: loja X" (Q586) ou o nome da conta bancária. */
  source_label: string;
  establishment_name: string | null;
  amount: number;
  /** C163: o valor da conta (`amount` da `ContaAPagarView`), ao lado do valor desta baixa. */
  entry_amount: number;
  /** C163: quem recebeu (fornecedor ou o nome de Outros); nulo só quando a conta não tem destinatário. */
  payee_name: string | null;
  /** Lançamento direto. */
  direct: boolean;
  /** Número do encontro de contas da baixa (ou do estorno dela); fica fora do total pago. */
  offset_number?: number | null;
  /** Q550, Q554: baixa viva, fora de encontro, direta ou com saída de conta paga ou compra paga no ato. */
  reversible: boolean;
};

/** Resumo do A pagar (Q345, Q346); as sem vencimento entram em "a vencer", e a cancelada fica fora. */
export async function resumoDoAPagarAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: {
    establishment_id?: string;
    de?: string;
    ate?: string;
    lojas?: Set<string> | null;
    /** Q592, Q595: nome de quem recebe ("contém", sem acento nem caixa), nos cartões, no pago e em `paid_items`. */
    quem?: string;
    /** C163: filtra só `paid_items`, por este fornecedor exato; `summary` não muda. */
    supplier_id?: string;
    /** Q592, Q595: subcentro (folha), nos cartões, no pago e em `paid_items`. */
    cost_center_id?: string;
    /** Q594: período de vencimento dos cartões (AAAA-MM-DD, inclusivo); com ele, a conta sem vencimento sai. */
    due_from?: string;
    due_to?: string;
  } = {},
): Promise<ActionResult<{ summary: ResumoAPagar; paid_items: PagamentoView[]; paid_filtered_total: number; period: Periodo }>> {
  const hoje = hojeEmBrasilia();
  const periodo = conferirPeriodo(opts?.de, opts?.ate, hoje);
  const lojaId = idOuNulo(opts?.establishment_id) ?? undefined;
  const escopo = await filtroDeContasAPagar(db, ator, { establishment_id: lojaId, lojas: opts?.lojas, status: "all", incluir_diretos: true });
  if (!escopo.ok) return escopo;
  if (lojaId && !(await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  if (!periodo.ok) return periodo;
  const { de, ate } = periodo.data;
  const dueFrom = opts?.due_from || undefined;
  const dueTo = opts?.due_to || undefined;
  for (const [campo, v] of [["due_from", dueFrom], ["due_to", dueTo]] as const) {
    if (v !== undefined && !ehDataCalendario(v)) return fail("VALIDATION_ERROR", "Informe uma data válida (AAAA-MM-DD).", 422, campo);
  }
  if (dueFrom && dueTo && dueFrom > dueTo) {
    return fail("VALIDATION_ERROR", "O início do período não pode ser depois do fim.", 422, "due_from");
  }

  const quem = typeof opts?.quem === "string" ? opts.quem : "";
  const centroId = idOuNulo(opts?.cost_center_id) ?? undefined;
  const filtroDosCartoes = {
    establishment_id: lojaId,
    lojas: opts?.lojas,
    cost_center_id: centroId,
    status: "pending" as const,
    limit: TETO_DE_CONTAS_A_PAGAR,
  };
  const pendentes = await listarContasAPagarAction(db, ator, filtroDosCartoes);
  if (!pendentes.ok) return pendentes;
  // Mesmo recorte de vencimento da lista; o previsto do "Pago no período" segue `de` e `ate`, sem ele (Q595).
  let dosCartoes = pendentes.data;
  if (dueFrom || dueTo) {
    const noVencimento = await listarContasAPagarAction(db, ator, {
      ...filtroDosCartoes,
      de: dueFrom ? dataCalendario(dueFrom) : undefined,
      ate: dueTo ? vencimentoDoPeriodo({ de: dueTo, ate: dueTo }).ate : undefined,
    });
    if (!noVencimento.ok) return noVencimento;
    dosCartoes = noVencimento.data;
  }

  const hojeIso = diaIso(hoje);
  const faixa = (xs: ContaAPagarView[]): Faixa => ({
    total: xs.reduce((s, c) => s + centavos(c.open_amount), 0) / 100,
    count: xs.length,
  });
  const cartoes = doFornecedorOuPessoa(dosCartoes, quem);
  const comVencimento = cartoes.filter((c) => c.due_date !== null);
  const semVencimento = cartoes.filter((c) => c.due_date === null);
  const previstoCent = doFornecedorOuPessoa(pendentes.data, quem)
    .filter((c) => c.due_date !== null && c.due_date >= de && c.due_date <= ate)
    .reduce((s, c) => s + centavos(c.open_amount), 0);

  const { since, until } = periodoDeDatasEmSaoPaulo(de, ate);
  const pagamentos = await db.financialPayment.findMany({
    where: { paid_at: { gte: since, lte: until }, entry: { AND: [escopo.data.where, { status: { not: "cancelled" } }] } },
    include: {
      entry: { include: INCLUDE_CONTA },
      reverses_payment: true,
      settlement: { select: { offset: { select: { number: true } } } },
    },
    orderBy: [{ paid_at: "desc" }, { id: "desc" }],
  });
  // C88: o estorno de baixa de encontro leva o número da baixa original.
  const originaisDeEncontro = new Map(
    (
      await db.financialPayment.findMany({
        where: { id: { in: pagamentos.flatMap((p) => (p.reverses_payment_id ? [p.reverses_payment_id] : [])) }, settlement: { offset_id: { not: null } } },
        select: { id: true, settlement: { select: { offset: { select: { number: true } } } } },
      })
    ).map((o) => [o.id, o.settlement?.offset?.number ?? null] as const),
  );
  const numeroDoEncontro = (p: (typeof pagamentos)[number]): number | null =>
    p.settlement?.offset?.number ?? (p.reverses_payment_id ? (originaisDeEncontro.get(p.reverses_payment_id) ?? null) : null);
  const contasDosPagamentos = await viewsDasContas(db, [...new Map(pagamentos.map((p) => [p.entry.id, p.entry])).values()]);
  const viewDaEntrada = new Map(contasDosPagamentos.map((v) => [v.entry_id, v]));
  const saidas = pagamentos.length
    ? await db.cashMovement.findMany({
        where: { financial_payment_id: { in: pagamentos.map((p) => p.id) } },
        include: { establishment: { select: { name: true } }, manager_establishment: { select: { name: true } }, bank_account: { select: { name: true } } },
      })
    : [];
  // A baixa com cheque repassado não tem `CashMovement`.
  const baixasDeCheque = new Set(
    (pagamentos.length
      ? await db.emporioCheck.findMany({
          where: { passed_payment_id: { in: pagamentos.flatMap((p) => (p.reverses_payment_id ? [p.id, p.reverses_payment_id] : [p.id])) } },
          select: { passed_payment_id: true },
        })
      : []
    ).map((c) => c.passed_payment_id),
  );
  const origemDoPagamento = new Map(
    saidas.flatMap((m) => (m.financial_payment_id ? [[m.financial_payment_id, rotuloDoLugar(m)] as const] : [])),
  );
  // "Pago" soma o DINHEIRO (`CashMovement` com sinal), não o principal: diferem com desconto ou encargos.
  // Sem movimento, vale a própria baixa.
  const dinheiroDoPagamento = (p: (typeof pagamentos)[number]): number => {
    const movs = saidas.filter((m) => m.financial_payment_id === p.id);
    if (movs.length > 0) {
      return movs.reduce((s, m) => s + (m.direction === "saida" ? 1 : -1) * centavos(decToNum(m.amount) ?? 0), 0) / 100;
    }
    if (p.reverses_payment) return temEncargosOuDesconto(p.reverses_payment) ? -dinheiroDaBaixa(p.reverses_payment) : (decToNum(p.amount) ?? 0);
    return dinheiroDaBaixa(p);
  };
  const comSaidaEstornavel = new Set(saidas.filter((m) => m.origin === "pagamento_despesa" || m.origin === "pagamento_compra").map((m) => m.financial_payment_id));
  const paid_items: PagamentoView[] = pagamentos.map((p) => {
    const v = viewDaEntrada.get(p.entry.id) as ContaAPagarView;
    return {
      id: p.id,
      is_reversal: p.reverses_payment_id !== null,
      reason: p.reversal_reason,
      reversed: p.reversed_at !== null,
      paid_on: diaIso(inicioDoDiaEmSaoPaulo(p.paid_at)),
      entry_id: p.entry.id,
      name: v.name,
      supplier_id: v.supplier_id,
      supplier_name: v.supplier_name,
      origin: v.origin,
      offset_number: numeroDoEncontro(p),
      source_label:
        (numeroDoEncontro(p) !== null ? `Encontro de contas nº ${formatarNumero(numeroDoEncontro(p) as number)}` : null) ??
        origemDoPagamento.get(p.id) ??
        (baixasDeCheque.has(p.id) || (p.reverses_payment_id && baixasDeCheque.has(p.reverses_payment_id))
          ? "Cheque repassado"
          : "Sem saída de caixa registrada"),
      establishment_name: v.establishment_name,
      amount: dinheiroDoPagamento(p),
      entry_amount: v.amount,
      payee_name: nomeDoDestinatario(p.entry),
      direct: p.entry.emporio_direct === true,
      reversible:
        p.reverses_payment_id === null &&
        p.reversed_at === null &&
        numeroDoEncontro(p) === null &&
        (p.entry.emporio_direct === true || comSaidaEstornavel.has(p.id)),
    };
  });
  const termo = normalizar(quem);
  const fornecedor = typeof opts?.supplier_id === "string" && opts.supplier_id ? opts.supplier_id : null;
  const doFiltro = paid_items.filter(
    (i) =>
      (termo === "" || normalizar(i.payee_name ?? "").includes(termo)) &&
      (centroId === undefined || viewDaEntrada.get(i.entry_id)?.cost_center?.id === centroId),
  );
  const filtrados = fornecedor === null ? doFiltro : doFiltro.filter((i) => i.supplier_id === fornecedor);
  // Fora do total e da contagem: o lançamento direto (não era previsto) e o encontro (C88, não saiu dinheiro).
  const pagosDoPrevisto = doFiltro.filter((i) => !i.direct && (i.offset_number ?? null) === null);
  const diretosDoPeriodo = doFiltro.filter((i) => i.direct);
  const pagoCent = pagosDoPrevisto.reduce((s, i) => s + centavos(i.amount), 0);
  const diretoCent = diretosDoPeriodo.reduce((s, i) => s + centavos(i.amount), 0);
  const base = pagoCent + previstoCent;

  return ok({
    summary: {
      overdue: faixa(comVencimento.filter((c) => (c.due_date as string) < hojeIso)),
      due_today: faixa(comVencimento.filter((c) => c.due_date === hojeIso)),
      upcoming: { ...faixa([...comVencimento.filter((c) => (c.due_date as string) > hojeIso), ...semVencimento]), undated_count: semVencimento.length },
      paid: {
        total: pagoCent / 100,
        count: pagosDoPrevisto.length,
        expected_pct: base > 0 ? Math.round((pagoCent / base) * 100) : null,
        direct: { total: diretoCent / 100, count: diretosDoPeriodo.length },
      },
    },
    paid_items: filtrados,
    paid_filtered_total: filtrados.reduce((s, i) => s + centavos(i.amount), 0) / 100,
    period: periodo.data,
  });
}

/** `semVisibilidade` acha a conta mesmo de loja fora do vínculo: só para distinguir "não existe" de "não é sua". */
export async function acharContaDoEmporio(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: unknown,
  semVisibilidade = false,
): Promise<ContaRow | null> {
  if (typeof entryId !== "string" || !entryId) return null;
  const e = await db.financialEntry.findFirst({
    where: { id: entryId, related_module: "emporio", entry_type: "expense" },
    include: INCLUDE_CONTA,
  });
  if (!e) return null;
  if (!e.emporio_manual && !e.sale_variable_expense && !e.fixed_occurrence) {
    // Sem as duas formas de sempre, só vale a conta de uma compra não cancelada.
    const compra =
      e.related_id && e.category !== CATEGORIA_FRETE
        ? await db.emporioPurchase.findFirst({ where: { id: e.related_id, canceled_at: null }, select: { id: true } })
        : null;
    const frete =
      e.related_id && e.category === CATEGORIA_FRETE
        ? await db.emporioSale.findFirst({ where: { id: e.related_id }, select: { id: true } })
        : null;
    if (!compra && !frete) return null;
  }
  if (!semVisibilidade && e.establishment_id && !(await lojaVisivel(db, ator, e.establishment_id))) return null;
  return e;
}

export type ContaDoEmporio = NonNullable<Awaited<ReturnType<typeof acharContaDoEmporio>>>;

export function recusaDoValor(valor: unknown) {
  return !numero(valor) || centavos(valor) <= 0
    ? fail("VALIDATION_ERROR", "O valor da conta deve ser maior que zero.", 422, "amount")
    : null;
}

/** Na transação serializável do chamador, que registra no Histórico; recusa lança `RecusaDespesa`. */
export async function corrigirValorNaTx(tx: Tx, ator: Ator, conta: ContaDoEmporio, novo: number): Promise<MudancaDoHistorico[]> {
  if (await contaEmAprovacao(tx, [conta.id])) {
    throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "amount"));
  }
  const daMaquina = await recusaDeContaEmMaquinaVendida(tx, conta.id, "amount");
  if (daMaquina) throw new RecusaDespesa(daMaquina);
  // C107: o valor novo cai no resultado do mês do vencimento (o valor não muda de mês, só de tamanho).
  await guardarPeriodo(tx, await efeitosEconomicosDosTitulos(tx, [conta.id], "amount"));
  // Relê dentro da transação: um pagamento que entrou agora fecha a correção.
  const e = await tx.financialEntry.findFirst({ where: { id: conta.id }, select: { status: true } });
  // C9: só a baixa viva trava (a conta estornada por inteiro se corrige como a sem pagamento).
  const pagamentos = (await temBaixaViva(tx, conta.id)) ? 1 : 0;
  if (pagamentos > 0 || e?.status === "paid") {
    throw new RecusaDespesa(fail("ENTRY_PAID", "Essa conta já tem pagamento: não dá para corrigir o valor.", 409, "amount"));
  }
  if (e?.status === "cancelled") {
    throw new RecusaDespesa(fail("ENTRY_CANCELED", "Essa conta foi cancelada.", 409, "amount"));
  }
  await tx.financialEntry.update({
    where: { id: conta.id },
    data: { amount: novo, updated_by_user_id: ator.id },
  });
  const sve = conta.sale_variable_expense;
  if (sve) {
    const snapshot = (sve.rule_snapshot ?? {}) as Record<string, unknown>;
    await tx.saleVariableExpense.update({
      where: { id: sve.id },
      data: {
        amount: novo,
        rule_snapshot: {
          ...snapshot,
          original_amount: snapshot.original_amount ?? decToNum(sve.amount),
        } as Prisma.InputJsonValue,
      },
    });
  }
  return diferencas(
    { amount: decToNum(conta.amount) },
    { amount: novo },
    { amount: "Valor" },
    { amount: (x) => (x == null ? null : dinheiro(x as number)) },
  );
}

export async function corrigirDespesaAction(
  db: TenantPrismaClient,
  ator: Ator,
  entry_id: string,
  input: { amount: number },
): Promise<ActionResult<ContaAPagarView>> {
  // Q609, Q627: quem lança sem pagar corrige o valor só da avulsa que lançou.
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  const neg = soOQueLancou ? null : await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;
  const conta = await acharContaDoEmporio(db, ator, entry_id);
  if (!conta) return NAO_ACHADO("Conta", "entry_id");
  const alheia = () => fail("FORBIDDEN", "Você só edita a conta que lançou e que ainda não tem pagamento.", 403, "amount");
  if (soOQueLancou && !(await ehAContaDoFiscal(db as unknown as Tx, ator, conta))) return alheia();
  if (conta.emporio_direct) return LANCAMENTO_DIRETO();
  if (viewDaConta(conta).origin === "compra") {
    return fail("VALIDATION_ERROR", "O valor da conta de uma compra vem da compra: não dá para corrigir aqui.", 422, "amount");
  }
  const recusa = recusaDoValor(input?.amount);
  if (recusa) return recusa;
  const novo = arred2(input.amount);

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      if (soOQueLancou && !(await ehAContaDoFiscal(tx, ator, conta))) throw new RecusaDespesa(alheia());
      const changes = await corrigirValorNaTx(tx, ator, conta, novo);
      const nomeConta = viewDaConta(conta).name || "uma despesa";
      await registrarNoHistorico(tx, ator, {
        action: "despesa.corrigir",
        establishment_id: conta.establishment_id,
        target_type: "despesa",
        target_id: conta.id,
        summary: `Corrigiu o valor de ${nomeConta} para ${dinheiro(novo)}`,
        changes,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const atualizada = await acharContaDoEmporio(db, ator, entry_id);
  const v = atualizada ? (await viewsDasContas(db, [atualizada]))[0] : null;
  return v ? ok(v) : NAO_ACHADO("Conta", "entry_id");
}

/** Q585: exatamente UM dos três. A gerência só chega pela rota `payables/pay`. */
export type OrigemDoPagamento = {
  /** A gaveta da loja. */
  establishment_id?: string | null;
  /** O dinheiro que está com a gerência da loja. */
  manager_establishment_id?: string | null;
  /** A conta bancária. */
  bank_account_id?: string | null;
};

/** `amount`: o dinheiro que sai desta origem, em reais. */
export type OrigemComValor = { from: OrigemDoPagamento; amount: number; cash_register_id?: string | null };

export type PagarDespesasInput = {
  entry_ids: string[];
  paid_at?: Date | null;
  /** Com `origens`, `from` é ignorado. */
  from?: OrigemDoPagamento;
  /** A soma tem de bater com o dinheiro das contas (`TOTAL_MISMATCH`), que é repartido na ordem das origens. */
  origens?: OrigemComValor[];
  /** O caixa do turno, quando sai da gaveta. */
  cash_register_id?: string | null;
  /**
   * Sem `valores`, paga o aberto de cada conta. `amount` é o DINHEIRO que sai: o principal abatido é
   * `amount + discount - encargos`.
   */
  valores?: {
    entry_id: string;
    amount: number;
    discount?: number | null;
    discount_reason?: string | null;
    interest?: number | null;
    fine?: number | null;
    other_charges?: number | null;
    /** C98: motivo de cobrar menos juros ou multa que o calculado (só da gestão). */
    charges_waiver_reason?: string | null;
  }[];
  /** Q402: `true` deixa a conta bancária ficar negativa. */
  confirmar_saldo_negativo?: boolean;
  /** Repetir a chave devolve a liquidação gravada, sem pagar de novo. */
  operation_key?: string | null;
  /**
   * C26, R3: cheques da carteira repassados, para UMA despesa só; cada um é uma baixa sem `CashMovement`. Sem
   * `valores`, o dinheiro é o aberto menos os cheques; com `valores`, os dois juntos não passam do aberto.
   */
  check_ids?: string[];
};

/** Q227: acima do teto, quem não é da conta não paga: vira pedido de aprovação. */
export type PagamentoDeContasView =
  | {
      waiting_approval: false;
      paid_at: string;
      /** O dinheiro que saiu (principal + encargos - desconto). */
      total: number;
      /** C11: `total` = principal + encargos - desconto. */
      principal_total: number;
      charges_total: number;
      discount_total: number;
      from: { establishment_id: string | null; manager_establishment_id: string | null; bank_account_id: string | null };
      /** Na chave repetida vem dos movimentos gravados (vazia se a baixa não moveu caixa). */
      origens?: { establishment_id: string | null; manager_establishment_id: string | null; bank_account_id: string | null; amount: number }[];
      settlement_id: string | null;
      payments: PagoView[];
      /** Só na resposta de uma chave repetida. */
      replayed?: boolean;
    }
  | { waiting_approval: true; request: PedidoDePagamentoView };

/** Uma baixa feita; `balance` é o que falta na conta depois dela. */
export type PagoView = {
  entry_id: string;
  /** O PRINCIPAL que abateu a conta. */
  amount: number;
  interest: number;
  fine: number;
  other_charges: number;
  discount: number;
  /** O dinheiro que a baixa moveu: `amount + interest + fine + other_charges - discount`. */
  cash_amount: number;
  financial_payment_id: string;
  balance: number;
  situation: Situacao;
  /** Baixa com cheque repassado: `cash_amount` é zero. */
  check_id?: string;
};

type Pagos = PagoView[];


type OrigemGravada = { establishment_id: string | null; manager_establishment_id: string | null; bank_account_id: string | null; amount: number };
/** Um lugar do dinheiro: `lojaId` é a gaveta, `gerenciaId` a loja da gerência, `contaId` a conta bancária. */
type LugarDaOrigem = { lojaId: string | null; gerenciaId: string | null; contaId: string | null };
type OrigemLida = LugarDaOrigem & { caixa: string | null; cent: number };

const lerLugar = (from: OrigemDoPagamento | null | undefined): LugarDaOrigem => ({
  lojaId: idOuNulo(from?.establishment_id),
  gerenciaId: idOuNulo(from?.manager_establishment_id),
  contaId: idOuNulo(from?.bank_account_id),
});
const quantosLugares = (o: LugarDaOrigem) => [o.lojaId, o.gerenciaId, o.contaId].filter((x) => x !== null).length;
const temLugar = (o: LugarDaOrigem) => quantosLugares(o) > 0;
/** Identifica o lugar: a gaveta (`l`) e a gerência (`g`) da mesma loja são origens diferentes. */
const chaveDoLugar = (o: LugarDaOrigem) => (o.lojaId ? `l=${o.lojaId}` : o.gerenciaId ? `g=${o.gerenciaId}` : `c=${o.contaId ?? ""}`);

const ORIGENS_NA_NOTA = "origens:";
/** As origens gravadas na liquidação (`notes`), para comparar a repetição quando a baixa não moveu caixa. */
const notaDasOrigens = (origens: LugarDaOrigem[]) => `${ORIGENS_NA_NOTA}${origens.map(chaveDoLugar).join(",")}`;

/** Lê o que `notaDasOrigens` gravou; vazio se a nota não é dessa forma (liquidações de antes). */
function lerNotaDasOrigens(nota: string | null): Omit<OrigemGravada, "amount">[] {
  if (!nota || !nota.startsWith(ORIGENS_NA_NOTA)) return [];
  return nota
    .slice(ORIGENS_NA_NOTA.length)
    .split(",")
    .flatMap((p) => {
      const [tipo, id] = p.split("=");
      if (!id) return [];
      return [
        {
          establishment_id: tipo === "l" ? id : null,
          manager_establishment_id: tipo === "g" ? id : null,
          bank_account_id: tipo === "c" ? id : null,
        },
      ];
    });
}

const FRASE_DA_ORIGEM = "Diga de onde sai o dinheiro: a gaveta, a gerência OU uma conta.";

/** `origens` ou, sem elas, o `from` único, que volta com `cent: 0` (o chamador põe o total) e sem validar o lugar. */
function lerOrigens(input: PagarDespesasInput): ActionResult<OrigemLida[]> {
  if (!Array.isArray(input.origens)) {
    return ok([
      {
        ...lerLugar(input.from),
        caixa: idOuNulo(input.cash_register_id),
        cent: 0,
      },
    ]);
  }
  if (input.origens.length === 0) return fail("VALIDATION_ERROR", "Informe ao menos uma origem do dinheiro.", 422, "origens");
  const vistas = new Set<string>();
  const lidas: OrigemLida[] = [];
  for (const o of input.origens) {
    const lugar = lerLugar(o?.from);
    if (quantosLugares(lugar) !== 1) return fail("VALIDATION_ERROR", FRASE_DA_ORIGEM, 422, "origens");
    if (!numero(o.amount) || centavos(o.amount) <= 0) {
      return fail("VALIDATION_ERROR", "O valor de cada origem deve ser maior que zero.", 422, "origens");
    }
    const id = chaveDoLugar(lugar);
    if (vistas.has(id)) return fail("VALIDATION_ERROR", "A mesma origem aparece mais de uma vez.", 422, "origens");
    vistas.add(id);
    lidas.push({ ...lugar, caixa: idOuNulo(o.cash_register_id) ?? (lugar.lojaId ? idOuNulo(input.cash_register_id) : null), cent: centavos(o.amount) });
  }
  return ok(lidas);
}

type ChequeDoRepasse = { id: string; number: string | null; amount: number; cent: number; establishment_id: string };

const ORIGEM_FALTANDO = () => fail("VALIDATION_ERROR", FRASE_DA_ORIGEM, 422, "from");

/** O nome do lugar nas frases do Histórico e do pedido: "gaveta da X", "gerência da X" ou "conta X". */
async function nomeDoLugar(tx: Tx, o: LugarDaOrigem): Promise<string> {
  const lojaId = o.lojaId ?? o.gerenciaId;
  if (!lojaId) return `conta ${(await tx.bankAccount.findFirst({ where: { id: o.contaId as string }, select: { name: true } }))?.name ?? "bancária"}`;
  const nome = (await tx.establishment.findFirst({ where: { id: lojaId }, select: { name: true } }))?.name ?? "loja";
  return `${o.lojaId ? "gaveta" : "gerência"} da ${nome}`;
}

const RECUSA_CHEQUE =(code: string, message: string, status: number) => new RecusaDespesa(fail(code, message, status, "check_ids"));

/** C24, C26: só leitura. Cheque de loja do ator, na carteira, completo, da empresa da despesa, e uma despesa só (R3). */
async function lerChequesDoRepasse(leitor: TenantPrismaClient, ator: Ator, bruto: unknown, contas: ContaRow[]): Promise<ChequeDoRepasse[]> {
  if (bruto === undefined || bruto === null) return [];
  if (!Array.isArray(bruto) || bruto.some((i) => typeof i !== "string" || !i)) {
    throw RECUSA_CHEQUE("VALIDATION_ERROR", "Escolha os cheques do repasse.", 422);
  }
  if (bruto.length === 0) return [];
  if (new Set(bruto).size !== bruto.length) throw RECUSA_CHEQUE("VALIDATION_ERROR", "O mesmo cheque aparece mais de uma vez.", 422);
  if (contas.length !== 1) {
    throw RECUSA_CHEQUE("CHECK_SINGLE_ENTRY", "O repasse de cheque vale para uma conta por vez: pague as outras contas sem cheque.", 422);
  }
  const achados = await leitor.emporioCheck.findMany({ where: { id: { in: bruto as string[] } } });
  const lojaDaConta = contas[0].establishment_id;
  const lidos: ChequeDoRepasse[] = [];
  for (const id of bruto as string[]) {
    const c = achados.find((x) => x.id === id);
    if (!c || !(await lojaVisivel(leitor, ator, c.establishment_id))) throw RECUSA_CHEQUE("NOT_FOUND", "Cheque não encontrado.", 404);
    const nome = c.number ? `cheque ${c.number}` : "cheque sem número";
    if (!NA_CARTEIRA.includes(c.status)) {
      throw RECUSA_CHEQUE("CHECK_STATUS", `O ${nome} está ${NOME_DO_STATUS[c.status] ?? c.status} e não pode ser repassado.`, 409);
    }
    const faltando = campoFaltante(c);
    if (faltando !== null) {
      throw RECUSA_CHEQUE("CHEQUE_INCOMPLETO", `Complete ${ROTULO_DO_CAMPO[faltando]} do ${nome} antes de repassar.`, 409);
    }
    if (lojaDaConta) {
      const outraEmpresa = await exigirMesmaEmpresaDeLojas(leitor as unknown as Tx, lojaDaConta, c.establishment_id);
      if (outraEmpresa) {
        throw RECUSA_CHEQUE("EMPRESAS_DIFERENTES", `O ${nome} é de uma loja de outra empresa: não dá para repassá-lo nesta despesa.`, 409);
      }
    }
    const amount = decToNum(c.amount) ?? 0;
    lidos.push({ id: c.id, number: c.number, amount, cent: centavos(amount), establishment_id: c.establishment_id });
  }
  return lidos;
}

/** Só leitura: confere as contas e calcula principal e dinheiro de cada baixa; recusa lançando `RecusaDespesa`. */
async function carregarContasDoPagamento(
  leitor: TenantPrismaClient,
  ator: Ator,
  ids: string[],
  valores?: PagarDespesasInput["valores"],
  checkIds?: unknown,
  /** C98 e C99: a data da baixa (AAAA-MM-DD) liga os juros e a multa automáticos. Nulo: sem regra (conta que nasce paga). */
  automaticos: { dataBaixa: string } | null = null,
) {
  const contas: ContaRow[] = [];
  // C55: título entre empresas só anda pela devolução.
  const entreEmpresas = await recusaDeTituloEntreEmpresas(leitor, ids, "entry_ids");
  if (entreEmpresas) throw new RecusaDespesa(entreEmpresas);
  for (const id of ids) {
    const c = await acharContaDoEmporio(leitor, ator, id);
    if (!c) {
      // A conta existe mas é de loja fora do vínculo do ator: não é dele.
      if (await acharContaDoEmporio(leitor, ator, id, true)) {
        throw new RecusaDespesa(fail("NOT_FOUND", "Loja não encontrada.", 404, "entry_ids"));
      }
      throw new RecusaDespesa(fail("VALIDATION_ERROR", "Uma das contas não é uma conta do Empório.", 422, "entry_ids"));
    }
    const v = viewDaConta(c);
    if (v.status !== "pending" || !(v.open_amount > 0)) {
      throw new RecusaDespesa(fail("VALIDATION_ERROR", `A conta "${v.name}" já foi paga ou cancelada.`, 422, "entry_ids"));
    }
    contas.push(c);
  }
  const abertoCent = contas.map((c) => {
    const pago = c.payments.reduce((s, p) => s + centavos(decToNum(p.amount) ?? 0), 0);
    return centavos(decToNum(c.amount) ?? 0) - pago;
  });

  const pedido = new Map<string, number>();
  const ajusteDe = new Map<string, AjusteDaBaixa>();
  const informadosDe = new Map<string, { juros: boolean; multa: boolean }>();
  const motivoDe = new Map<string, string | null>();
  if (valores !== undefined) {
    if (!Array.isArray(valores)) throw new RecusaDespesa(fail("VALIDATION_ERROR", "Informe os valores a pagar.", 422, "valores"));
    for (const v of valores) {
      if (typeof v?.entry_id !== "string" || !ids.includes(v.entry_id)) {
        throw new RecusaDespesa(fail("VALIDATION_ERROR", "Cada valor precisa ser de uma das contas escolhidas.", 422, "valores"));
      }
      if (pedido.has(v.entry_id)) {
        throw new RecusaDespesa(fail("VALIDATION_ERROR", "A mesma conta aparece mais de uma vez nos valores.", 422, "valores"));
      }
      const ajuste = lerAjusteDaBaixa(v as Record<string, unknown>);
      if (!ajuste.ok) throw new RecusaDespesa(ajuste);
      // Com desconto o dinheiro pode ser zero (a conta quita só com o desconto); sem ele, tem de ser maior que zero.
      if (!numero(v.amount) || centavos(v.amount) < 0 || (centavos(v.amount) === 0 && !(ajuste.data && ajuste.data.descontoCent > 0))) {
        throw new RecusaDespesa(fail("VALIDATION_ERROR", "O valor a pagar de cada conta deve ser maior que zero.", 422, "valores"));
      }
      if (ajuste.data) ajusteDe.set(v.entry_id, ajuste.data);
      informadosDe.set(v.entry_id, encargosInformados(v as Record<string, unknown>));
      motivoDe.set(v.entry_id, typeof v.charges_waiver_reason === "string" ? v.charges_waiver_reason : null);
      pedido.set(v.entry_id, centavos(v.amount));
    }
  }
  // Q412, Q427: desconto e cobrar menos juros ou multa são só da gestão.
  let gestao = false;
  if (ajusteDe.size > 0 || automaticos) {
    const papelDoAtor = await papelDoEmporio(leitor, ator);
    gestao = pode(papelDoAtor, "gestor_da_loja") || pode(papelDoAtor, "dinheiro");
    const semPapel = recusaDeDescontoSemPapel([...ajusteDe.values()], gestao);
    if (semPapel) throw new RecusaDespesa(semPapel);
  }
  // `pagarCent` é o PRINCIPAL de cada baixa e `dinheiroCent` o que sai de caixa (C12: desconto não passa do aberto).
  const pagarCent: number[] = [];
  const dinheiroCent: number[] = [];
  const ajustes: (AjusteDaBaixa | null)[] = [];
  // C93, C102: campos calculados e dispensa (aplicado menor que o calculado); vazios sem regra ativa.
  const camposDe: ConferenciaDeEncargos["camposCalculados"][] = [];
  const dispensas: ConferenciaDeEncargos["dispensa"][] = [];
  const resolver = async (c: ContaRow, aberto: number, disponivel: number, ajuste: AjusteDaBaixa | null) => {
    if (!automaticos) {
      const r = resolverBaixa(aberto, disponivel, ajuste);
      return r.ok ? ok({ ...r.data, ajuste, camposCalculados: {} as ConferenciaDeEncargos["camposCalculados"], dispensa: null as ConferenciaDeEncargos["dispensa"] }) : r;
    }
    return conferirEncargosDaBaixa(leitor as unknown as Parameters<typeof conferirEncargosDaBaixa>[0], {
      entryId: c.id,
      dataBaixa: automaticos.dataBaixa,
      abertoCent: aberto,
      disponivelCent: disponivel,
      ajuste,
      informados: informadosDe.get(c.id) ?? { juros: false, multa: false },
      motivoDispensa: motivoDe.get(c.id) ?? null,
      gestao,
    });
  };
  const cheques = await lerChequesDoRepasse(leitor, ator, checkIds, contas);
  const chequeCent = cheques.reduce((s, c) => s + c.cent, 0);
  for (let n = 0; n < contas.length; n++) {
    const c = contas[n];
    const querido = pedido.get(c.id);
    const ajuste = ajusteDe.get(c.id) ?? null;
    ajustes.push(ajuste);
    camposDe.push({});
    dispensas.push(null);
    if (chequeCent > abertoCent[n]) {
      throw new RecusaDespesa(
        fail(
          "CHECK_EXCEEDS_PAYMENT",
          `Os cheques somam ${brl(chequeCent / 100)} e a conta "${viewDaConta(c).name}" tem ${brl(abertoCent[n] / 100)} em aberto: o repasse não dá troco.`,
          422,
          "check_ids",
        ),
      );
    }
    if (querido === undefined) {
      // Sem valor dito, o dinheiro é o que os cheques não cobrem (pode ser zero: a conta quita só com cheque).
      const alvo = abertoCent[n] - chequeCent;
      if (automaticos && alvo > 0) {
        // C97: o principal é o que falta; os encargos automáticos se somam ao dinheiro (nada limita o dinheiro aqui).
        const a = await resolver(c, alvo, Number.MAX_SAFE_INTEGER / 4, null);
        if (!a.ok) throw new RecusaDespesa(a);
        ajustes[n] = a.data.ajuste;
        camposDe[n] = a.data.camposCalculados;
        dispensas[n] = a.data.dispensa;
        pagarCent.push(a.data.principalCent);
        dinheiroCent.push(a.data.dinheiroCent);
        continue;
      }
      pagarCent.push(alvo);
      dinheiroCent.push(alvo);
      continue;
    }
    const r = await resolver(c, abertoCent[n], querido, ajuste);
    if (!r.ok) throw new RecusaDespesa(r);
    ajustes[n] = r.data.ajuste;
    camposDe[n] = r.data.camposCalculados;
    dispensas[n] = r.data.dispensa;
    const ajusteFinal = r.data.ajuste;
    const encargos = ajusteFinal ? ajusteFinal.jurosCent + ajusteFinal.multaCent + ajusteFinal.outrosCent : 0;
    const teto = abertoCent[n] + encargos - (ajusteFinal?.descontoCent ?? 0);
    if (querido > teto) {
      throw new RecusaDespesa(
        fail(
          "AMOUNT_EXCEEDS_OPEN",
          `O valor passa do que falta pagar em "${viewDaConta(c).name}": faltam ${brl(teto / 100)}.`,
          422,
          "valores",
        ),
      );
    }
    if (r.data.principalCent <= 0) {
      throw new RecusaDespesa(fail("VALIDATION_ERROR", `O valor não cobre os encargos de "${viewDaConta(c).name}".`, 422, "valores"));
    }
    // Dinheiro e cheques juntos não passam do aberto (o mesmo teto do pagamento a mais).
    if (chequeCent > 0 && r.data.principalCent + chequeCent > abertoCent[n]) {
      throw new RecusaDespesa(
        fail(
          "AMOUNT_EXCEEDS_OPEN",
          `O valor e os cheques passam do que falta pagar em "${viewDaConta(c).name}": faltam ${brl(abertoCent[n] / 100)}.`,
          422,
          "valores",
        ),
      );
    }
    pagarCent.push(r.data.principalCent);
    dinheiroCent.push(r.data.dinheiroCent);
  }
  return { contas, abertoCent, pagarCent, dinheiroCent, ajustes, camposDe, dispensas, totalCent: dinheiroCent.reduce((s, v) => s + v, 0), cheques, chequeCent };
}

/**
 * O pagamento DENTRO da transação (direto e aprovação de pedido); `pagoPor` assina. Recusa lançando `RecusaDespesa`,
 * às vezes depois de já ter gravado: o chamador precisa deixar a transação desfazer. Contas em aprovação e papel
 * são conferidos pelo chamador.
 */
export async function executarPagamentoDeContas(
  tx: Tx,
  ator: Ator,
  input: PagarDespesasInput,
  /** `semEncargosAutomaticos`: a conta que nasce paga (o pagamento já foi feito) não ganha juros nem multa da regra. */
  opts: { pagoPor: Ator; semEncargosAutomaticos?: boolean },
): Promise<{ pagos: Pagos; totalCent: number; pagoEm: Date; settlementId: string; origens: OrigemGravada[] }> {
  const pagoEm = input.paid_at != null ? input.paid_at : new Date();
  const pagoPor = opts.pagoPor;
  const leitor = tx as unknown as TenantPrismaClient;
  const { contas, abertoCent, pagarCent, dinheiroCent, ajustes, camposDe, dispensas, totalCent, cheques, chequeCent } = await carregarContasDoPagamento(
    leitor,
    ator,
    input.entry_ids,
    input.valores,
    input.check_ids,
    opts.semEncargosAutomaticos ? null : { dataBaixa: diaIsoEmBrasilia(pagoEm) },
  );
  const comOrigens = Array.isArray(input.origens);
  const campo = comOrigens ? "origens" : "from";
  const lidas = lerOrigens(input);
  if (!lidas.ok) throw new RecusaDespesa(lidas);
  const origens = lidas.data;
  if (comOrigens) {
    const soma = origens.reduce((s, o) => s + o.cent, 0);
    if (soma !== totalCent) {
      throw new RecusaDespesa(
        fail(
          "TOTAL_MISMATCH",
          `As origens somam ${brl(soma / 100)} e as contas pedem ${brl(totalCent / 100)} em dinheiro. Confira os valores.`,
          422,
          "origens",
        ),
      );
    }
  } else {
    origens[0].cent = totalCent;
  }
  // R3: o que os cheques não cobrem sai de uma origem. Sem origem, só vale se não sobra dinheiro (a origem que vier
  // com zero de dinheiro não é validada: não passa por turno, empresa nem saldo).
  if (totalCent > 0 && !origens.some(temLugar)) throw new RecusaDespesa(ORIGEM_FALTANDO());
  const semDinheiroNaOrigem = (o: { cent: number }) => chequeCent > 0 && o.cent <= 0;
  // O dinheiro não atravessa empresas, e só este trecho impede: cada origem é da empresa da loja de cada despesa.
  for (const c of contas) {
    if (!c.establishment_id) continue;
    for (const o of origens) {
      if (semDinheiroNaOrigem(o)) continue;
      const lojaDaOrigem = o.lojaId ?? o.gerenciaId;
      const outraEmpresa = o.contaId
        ? await exigirMesmaEmpresa(tx, c.establishment_id, o.contaId)
        : lojaDaOrigem
          ? await exigirMesmaEmpresaDeLojas(tx, c.establishment_id, lojaDaOrigem)
          : null;
      if (outraEmpresa) throw new RecusaDespesa({ ...outraEmpresa, field: campo });
    }
  }

  // C107: o efeito é a data da baixa (`pagoEm`), não o vencimento: título antigo se liquida no mês aberto.
  const empresasDasContas = new Set<string>();
  for (const c of contas) {
    const empresa = await empresaDoTitulo(tx as unknown as TenantTransactionClient, c.id);
    if (empresa) empresasDasContas.add(empresa);
  }
  // C118: juros, multa, acréscimo ou desconto mudam também o Resultado do mês de `paid_at`; só principal, não.
  const empresasComEncargo = new Set<string>();
  for (let n = 0; n < contas.length; n++) {
    const a = ajustes[n];
    const estabelecimento = contas[n].establishment_id;
    if (!a || !estabelecimento || a.jurosCent + a.multaCent + a.outrosCent + a.descontoCent <= 0) continue;
    empresasComEncargo.add(await empresaDaLojaNaTx(tx, estabelecimento));
  }
  await guardarPeriodo(tx, [
    ...[...empresasDasContas].map((companyId) => ({ companyId, data: pagoEm, tipo: "financeiro" as const, field: "paid_at" })),
    ...[...empresasComEncargo].map((companyId) => ({ companyId, data: pagoEm, tipo: "economico" as const, field: "paid_at" })),
  ]);

  // Da gaveta, o dinheiro sai do turno aberto, e o saldo que vale é o do caixa dele. Cada origem confere o seu saldo.
  const turnos: ({ id: string; cash_register_id: string } | null)[] = [];
  let saldosDeContas: Map<string, SaldoParaConferir> | null = null;
  for (const o of origens) {
    let turno: { id: string; cash_register_id: string } | null = null;
    if (semDinheiroNaOrigem(o)) {
      turnos.push(null);
      continue;
    }
    if (o.lojaId) {
      const r = await resolverTurno(tx, ator, o.lojaId, o.caixa ?? undefined, "exige");
      if (!r.ok) throw new RecusaDespesa(r);
      turno = r.turno;
    }
    turnos.push(turno);
    if (o.cent <= 0) continue;
    if (turno) {
      // A gaveta nunca fica negativa, nem no fim de um dia passado (Q589).
      const pior = await piorSaldoDesde(leitor, { cash_register_id: turno.cash_register_id }, pagoEm);
      if (pior.saldoCent < o.cent) {
        throw new RecusaDespesa(
          fail(
            "INSUFFICIENT_CASH",
            pior.dia
              ? `${haviaNoDia(pior.dia, pior.saldoCent)} na gaveta, e as contas somam ${brl(o.cent / 100)}.`
              : `Saldo insuficiente: há ${brl(pior.saldoCent / 100)} e as contas somam ${brl(o.cent / 100)}.`,
            409,
            campo,
          ),
        );
      }
    } else if (o.gerenciaId) {
      // Q586: a gerência também não, e `confirmar_saldo_negativo` não vale para ela.
      const pior = await piorSaldoDesde(leitor, { manager_establishment_id: o.gerenciaId }, pagoEm);
      if (pior.saldoCent < o.cent) {
        const lugar = await nomeDoLugar(tx, o);
        throw new RecusaDespesa(
          fail(
            "INSUFFICIENT_CASH",
            pior.dia
              ? `${haviaNoDia(pior.dia, pior.saldoCent)} com a ${lugar}, e as contas somam ${brl(o.cent / 100)}.`
              : `Saldo insuficiente com a ${lugar}: há ${brl(pior.saldoCent / 100)} e as contas somam ${brl(o.cent / 100)}.`,
            409,
            campo,
          ),
        );
      }
    } else {
      // Q402: a conta bancária pode ficar negativa, com confirmação.
      saldosDeContas ??= await saldosParaConferir(leitor);
      const negativo = recusaDeSaldoNegativo(
        saldosDeContas.get(o.contaId as string) ?? { hoje: 0, com_agendados: 0 },
        o.cent,
        ehInstanteFuturo(pagoEm),
        input.confirmar_saldo_negativo,
        campo,
      );
      if (negativo) throw new RecusaDespesa(negativo);
    }
  }

  const liquidacao = await tx.emporioSettlement.create({
    data: scoped({
      kind: "pagar" as const,
      occurred_at: pagoEm,
      operation_key: texto(input.operation_key) ? chaveDaLiquidacaoDePagar(texto(input.operation_key)) : null,
      // As origens ficam na nota: sem movimento de caixa (desconto que quita) é o único rastro delas para a repetição.
      notes: notaDasOrigens(origens.filter(temLugar)),
      created_by_user_id: pagoPor.id,
    }),
  });
  const pagos: Pagos = [];
  // O dinheiro de cada conta é repartido pelas origens na ordem; cada pedaço é uma baixa com o seu movimento.
  const restoDaOrigem = origens.map((o) => o.cent);
  for (let n = 0; n < contas.length; n++) {
    const c = contas[n];
    const pedacos: { o: number; cash: number }[] = [];
    let falta = dinheiroCent[n];
    for (let o = 0; o < origens.length && falta > 0; o++) {
      const leva = Math.min(falta, restoDaOrigem[o]);
      if (leva <= 0) continue;
      pedacos.push({ o, cash: leva });
      restoDaOrigem[o] -= leva;
      falta -= leva;
    }
    // Conta quitada só com cheque (nada de dinheiro): não há baixa de dinheiro, só a do cheque, adiante.
    const soCheque = chequeCent > 0 && pagarCent[n] === 0;
    // Dinheiro zero (desconto que quita): um pedaço sem movimento, na primeira origem.
    if (pedacos.length === 0 && !soCheque) pedacos.push({ o: 0, cash: 0 });
    // O ajuste (desconto e encargos) vai no pedaço de mais dinheiro; os outros abatem exatamente o dinheiro deles.
    const doAjuste = pedacos.reduce((m, p, i) => (p.cash > pedacos[m].cash ? i : m), 0);
    const principais = pedacos.map((p, i) => (i === doAjuste ? 0 : p.cash));
    if (!soCheque) principais[doAjuste] = pagarCent[n] - principais.reduce((s, v) => s + v, 0);
    if (!soCheque && principais[doAjuste] <= 0) {
      throw new RecusaDespesa(fail("VALIDATION_ERROR", `O dinheiro da origem não cobre os encargos de "${viewDaConta(c).name}".`, 422, "origens"));
    }
    let abatidoCent = 0;
    for (let k = 0; k < pedacos.length; k++) {
      const origem = origens[pedacos[k].o];
      const turno = turnos[pedacos[k].o];
      const fp = await tx.financialPayment.create({
        data: scoped({
          entry_id: c.id,
          amount: principais[k] / 100,
          ...(k === doAjuste ? { ...camposDeEncargoParaGravar(ajustes[n]), ...camposDe[n] } : {}),
          paid_at: pagoEm,
          method: origem.lojaId || origem.gerenciaId ? ("dinheiro" as const) : ("outro" as const),
          settlement_id: liquidacao.id,
          created_by_user_id: pagoPor.id,
        }),
      });
      if (k === doAjuste && dispensas[n]) {
        const { calculado, aplicado } = dispensas[n] as NonNullable<ConferenciaDeEncargos["dispensa"]>;
        await registrarNoHistorico(tx, pagoPor, {
          action: "encargos.dispensa",
          establishment_id: c.establishment_id ?? origem.lojaId ?? origem.gerenciaId ?? null,
          target_type: "titulo",
          target_id: c.id,
          summary: `Cobrou menos juros ou multa que o calculado: calculado multa ${dinheiro(calculado.multaCent / 100)} e juros ${dinheiro(calculado.jurosCent / 100)}, cobrado multa ${dinheiro(aplicado.multaCent / 100)} e juros ${dinheiro(aplicado.jurosCent / 100)}. Motivo: ${String(camposDe[n].charges_waiver_reason ?? "")}`,
        });
      }
      abatidoCent += principais[k];
      // O movimento carrega o DINHEIRO que sai, não o principal (C11). Dinheiro zero (desconto que quita) não move caixa.
      if (pedacos[k].cash > 0) {
        await tx.cashMovement.create({
          data: scoped({
            establishment_id: origem.lojaId,
            cash_register_id: turno?.cash_register_id ?? null,
            cash_session_id: turno?.id ?? null,
            manager_establishment_id: origem.gerenciaId,
            bank_account_id: origem.contaId,
            direction: "saida" as const,
            amount: pedacos[k].cash / 100,
            origin: "pagamento_despesa" as const,
            occurred_at: pagoEm,
            financial_payment_id: fp.id,
            created_by_user_id: pagoPor.id,
          }),
        });
      }
      const faltaCent = abertoCent[n] - abatidoCent;
      pagos.push({
        entry_id: c.id,
        amount: principais[k] / 100,
        ...encargosDaBaixa(fp),
        cash_amount: dinheiroDaBaixa(fp),
        financial_payment_id: fp.id,
        balance: faltaCent / 100,
        situation: situacaoDoTitulo(centavos(decToNum(c.amount) ?? 0) / 100, (centavos(decToNum(c.amount) ?? 0) - faltaCent) / 100),
      });
    }
    // Cada cheque é uma baixa própria (1:1 com `passed_payment_id`), sem `CashMovement`.
    let chequesNaConta = 0;
    for (const ch of cheques) {
      const fp = await tx.financialPayment.create({
        data: scoped({
          entry_id: c.id,
          amount: ch.amount,
          paid_at: pagoEm,
          method: "cheque" as const,
          settlement_id: liquidacao.id,
          created_by_user_id: pagoPor.id,
        }),
      });
      const r = await tx.emporioCheck.updateMany({
        where: { id: ch.id, status: { in: NA_CARTEIRA as ("recebido" | "reapresentado")[] } },
        data: {
          status: "repassado",
          supplier_id: viewDaConta(c).supplier_id,
          passed_at: pagoEm,
          passed_payment_id: fp.id,
          updated_by_user_id: pagoPor.id,
        },
      });
      if (r.count === 0) {
        throw new RecusaDespesa(fail("CHECK_STATUS", `O ${ch.number ? `cheque ${ch.number}` : "cheque sem número"} mudou de situação agora há pouco: confira a carteira e tente de novo.`, 409, "check_ids"));
      }
      abatidoCent += ch.cent;
      chequesNaConta += ch.cent;
      const faltaCent = abertoCent[n] - abatidoCent;
      pagos.push({
        entry_id: c.id,
        amount: ch.amount,
        ...encargosDaBaixa(fp),
        cash_amount: 0,
        financial_payment_id: fp.id,
        balance: faltaCent / 100,
        situation: situacaoDoTitulo(centavos(decToNum(c.amount) ?? 0) / 100, (centavos(decToNum(c.amount) ?? 0) - faltaCent) / 100),
        check_id: ch.id,
      });
      await registrarNoHistorico(tx, pagoPor, {
        action: "cheque.repassar",
        establishment_id: ch.establishment_id,
        target_type: "cheque",
        target_id: ch.id,
        summary: `Repassou o ${ch.number ? `cheque ${ch.number}` : "cheque sem número"} de ${dinheiro(ch.amount)} a ${viewDaConta(c).supplier_name ?? "um fornecedor"} para pagar ${viewDaConta(c).name}`,
      });
    }
    if (pagarCent[n] + chequesNaConta === abertoCent[n]) {
      await tx.financialEntry.update({
        where: { id: c.id },
        data: { status: "paid", paid_at: pagoEm, updated_by_user_id: pagoPor.id },
      });
    }
  }
  // Histórico: uma linha por conta; a da compra aponta a compra.
  const nomesDasOrigens: string[] = [];
  for (const o of origens) {
    if (!temLugar(o)) continue; // sem origem (só cheque): não há lugar a nomear
    nomesDasOrigens.push(await nomeDoLugar(tx, o));
  }
  const origemNome =
    totalCent === 0 && chequeCent > 0
      ? "só com cheque repassado"
      : nomesDasOrigens.length === 1
        ? `pela ${nomesDasOrigens[0]}`
        : `por ${nomesDasOrigens.length} origens (${nomesDasOrigens.join(", ")})`;
  const lojaId = origens[0].lojaId ?? origens[0].gerenciaId;
  for (let n = 0; n < contas.length; n++) {
    const c = contas[n];
    const v = viewDaConta(c);
    const valor =
      chequeCent > 0
        ? `${dinheiro(dinheiroCent[n] / 100)} e ${cheques.length} cheque(s) repassado(s), ${dinheiro(chequeCent / 100)}`
        : dinheiro(dinheiroCent[n] / 100);
    const falta = abertoCent[n] - pagarCent[n] - chequeCent;
    const daCompra = v.origin === "compra" && !!v.purchase_id;
    await registrarNoHistorico(tx, pagoPor, {
      action: "despesa.pagar",
      establishment_id: c.establishment_id ?? lojaId ?? cheques[0]?.establishment_id ?? null,
      target_type: daCompra ? "compra" : "despesa",
      target_id: daCompra ? (v.purchase_id as string) : c.id,
      summary: daCompra
        ? `Pagou a compra${v.supplier_name ? ` de ${v.supplier_name}` : ""} (${valor}${falta > 0 ? `, faltam ${dinheiro(falta / 100)}` : ""}) ${origemNome}`
        : `Pagou a conta de despesa ${v.name} (${valor}${falta > 0 ? `, faltam ${dinheiro(falta / 100)}` : ""}) ${origemNome}`,
    });
  }
  return {
    pagos,
    totalCent,
    pagoEm,
    settlementId: liquidacao.id,
    origens: origens.filter(temLugar).map((o) => ({ establishment_id: o.lojaId, manager_establishment_id: o.gerenciaId, bank_account_id: o.contaId, amount: o.cent / 100 })),
  };
}

/**
 * C154: passado sem limite; futuro até `JANELA_DA_BAIXA_DIAS` (`lerDataDaBaixa`). O chamador decide se a origem
 * aceita data futura.
 */
function lerDataDoPagamento(paidAt: Date): ActionResult<{ futura: boolean }> {
  if (!dataValida(paidAt)) return fail("VALIDATION_ERROR", "Informe uma data de pagamento válida.", 422, "paid_at");
  if (paidAt.getTime() < fimDeHojeEmBrasilia().getTime()) return ok({ futura: false });
  const lida = lerDataDaBaixa(diaIsoEmBrasilia(paidAt), hojeEmBrasilia());
  if (!lida.ok) return fail("VALIDATION_ERROR", lida.mensagem, 422, "paid_at");
  return ok({ futura: true });
}

export async function pagarDespesasAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: PagarDespesasInput,
): Promise<ActionResult<PagamentoDeContasView>> {
  return pagarDespesas(db, ator, input);
}

async function pagarDespesas(
  db: TenantPrismaClient,
  ator: Ator,
  input: PagarDespesasInput,
  txExistente?: Tx,
): Promise<ActionResult<PagamentoDeContasView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "mexer nas despesas da loja");
  if (neg) return neg;

  const ids = Array.isArray(input?.entry_ids) ? input.entry_ids : [];
  if (ids.length === 0 || ids.some((i) => typeof i !== "string" || !i)) {
    return fail("VALIDATION_ERROR", "Escolha ao menos uma conta para pagar.", 422, "entry_ids");
  }
  if (new Set(ids).size !== ids.length) {
    return fail("VALIDATION_ERROR", "A mesma conta aparece mais de uma vez.", 422, "entry_ids");
  }

  const chave = texto(input?.operation_key);
  if (chave && !txExistente) {
    const repetida = await repeticaoDaChave(db, chave, ids, input);
    if (repetida) return repetida;
  }

  const comOrigens = Array.isArray(input.origens);
  const campoDaOrigem = comOrigens ? "origens" : "from";
  // R3: com cheque a origem pode faltar; se sobrar dinheiro, a recusa vem depois de somar os cheques.
  const comCheques = Array.isArray(input.check_ids) && input.check_ids.length > 0;
  const semNenhumaOrigem = !temLugar(lerLugar(input.from));
  if (!comOrigens && quantosLugares(lerLugar(input.from)) !== 1 && !(comCheques && semNenhumaOrigem)) return ORIGEM_FALTANDO();
  const origensLidas = lerOrigens(input);
  if (!origensLidas.ok) return origensLidas;
  for (const o of origensLidas.data) {
    if (!temLugar(o)) continue; // sem origem: só vale se os cheques cobrirem tudo (conferido no pagamento)
    if (o.lojaId) {
      // O dinheiro da gaveta é da loja: o Financeiro (que passa só em `dinheiro`) paga pela conta bancária.
      if (!pode(await papelDoEmporio(db, ator), "gestor_da_loja")) {
        return fail("VALIDATION_ERROR", "O Financeiro paga pela conta bancária; o dinheiro da gaveta é com a loja.", 422, campoDaOrigem);
      }
      const loja = await db.establishment.findFirst({ where: { id: o.lojaId }, select: { id: true } });
      if (!loja || !(await lojaVisivel(db, ator, o.lojaId))) return fail("NOT_FOUND", "Loja não encontrada.", 404, campoDaOrigem);
    } else if (o.gerenciaId) {
      // Q586: o dinheiro que está com a gerência é do gestor DAQUELA loja.
      const loja = await db.establishment.findFirst({ where: { id: o.gerenciaId }, select: { id: true } });
      if (!loja || !(await lojaVisivel(db, ator, o.gerenciaId))) return fail("NOT_FOUND", "Loja não encontrada.", 404, campoDaOrigem);
      if (!pode(await papelDoEmporio(db, ator), "gestor_da_loja", o.gerenciaId)) {
        return fail(
          "VALIDATION_ERROR",
          "Só o gestor da loja paga com o dinheiro que está com a gerência dela. O Financeiro paga pela conta bancária.",
          422,
          campoDaOrigem,
        );
      }
    } else {
      const conta = await db.bankAccount.findFirst({ where: { id: o.contaId as string }, select: { id: true } });
      if (!conta) return NAO_ACHADO("Conta", campoDaOrigem);
    }
  }
  const { lojaId, gerenciaId, contaId } = origensLidas.data[0];

  let pagoEm = new Date();
  let dataFutura = false;
  if (input.paid_at != null) {
    const lida = lerDataDoPagamento(input.paid_at);
    if (!lida.ok) return lida;
    dataFutura = lida.data.futura;
    pagoEm = input.paid_at;
  }
  if (dataFutura) {
    // C154: data futura só se todo o dinheiro sai de conta bancária (com `from`, `cent` ainda é zero).
    const comValor = origensLidas.data.filter((o) => temLugar(o) && (!comOrigens || o.cent > 0));
    if (comValor.length === 0 || comValor.some((o) => !o.contaId)) {
      return fail("VALIDATION_ERROR", "Pagamento com data futura sai só de conta bancária.", 422, "paid_at");
    }
  }

  const papel = await papelDoEmporio(db, ator);
  const daConta = pode(papel, "conta");

  try {
    const executar = async (tx: Tx) => {
      const leitor = tx as unknown as TenantPrismaClient;
      if (await contaEmAprovacao(tx, ids)) {
        throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "entry_ids"));
      }

      // Q227: acima do teto, quem não é da conta pede aprovação em vez de pagar.
      const settings = await tx.emporioSettings.findFirst({ select: { payment_approval_limit: true } });
      const limite = settings?.payment_approval_limit;
      if (limite != null && !daConta) {
        const { contas, abertoCent, totalCent: saiCent, pagarCent, dinheiroCent, chequeCent } = await carregarContasDoPagamento(
          leitor,
          ator,
          ids,
          input.valores,
          input.check_ids,
          txExistente ? null : { dataBaixa: diaIsoEmBrasilia(pagoEm) },
        );
        // Q412, Q678: o maior entre o que sai (com juros e multa) e o que se QUITA (principal e cheques).
        const principalCent = pagarCent.reduce((s, v) => s + v, 0) + chequeCent;
        // Q679: o pedido grava como antes, e conta sem valor dito entra sem o encargo (a aprovação confere o aberto).
        const totalCent = contas.reduce((s, c, n) => s + (input.valores?.some((v) => v.entry_id === c.id) ? dinheiroCent[n] : pagarCent[n]), 0);
        if (Math.max(saiCent, principalCent) > centavos(decToNum(limite) ?? 0)) {
          // O pedido não guarda `paid_at`: a aprovação pagaria hoje, e a data futura se perderia em silêncio.
          if (dataFutura) {
            throw new RecusaDespesa(
              fail("VALIDATION_ERROR", "Este pagamento precisa de aprovação e não pode ter data futura. Use a data de hoje.", 422, "paid_at"),
            );
          }
          if (totalCent > 0 && semNenhumaOrigem && !comOrigens) throw new RecusaDespesa(ORIGEM_FALTANDO());
          if (comOrigens && origensLidas.data.reduce((s, o) => s + o.cent, 0) !== totalCent) {
            throw new RecusaDespesa(
              fail("TOTAL_MISMATCH", "As origens não somam o dinheiro das contas. Confira os valores.", 422, "origens"),
            );
          }
          // O caixa do turno se resolve agora e vai no pedido, senão a aprovação emperra em ESCOLHA_O_CAIXA.
          // O saldo só se confere na aprovação.
          const origensDoPedido: OrigemComValor[] = [];
          for (const o of origensLidas.data) {
            let caixa: string | null = null;
            if (o.lojaId) {
              const r = await resolverTurno(tx, ator, o.lojaId, o.caixa ?? undefined, "exige");
              if (!r.ok) throw new RecusaDespesa(r);
              caixa = r.turno?.cash_register_id ?? null;
            }
            origensDoPedido.push({
              from: { establishment_id: o.lojaId, manager_establishment_id: o.gerenciaId, bank_account_id: o.contaId },
              // Com `from` o valor ainda não foi repartido: a origem é a única e leva o total.
              amount: (comOrigens ? o.cent : totalCent) / 100,
              cash_register_id: caixa,
            });
          }
          const caixaDoPedido = origensDoPedido[0].cash_register_id ?? null;
          // O que não cabe em coluna vai em `pay_input`, e a aprovação refaz o pagamento com ele (nulo: paga o aberto).
          // Q586: a gerência vai SEMPRE em `pay_input`: a coluna `establishment_id` é só o recorte por loja, e quem
          // lesse só ela pagaria pela gaveta.
          const guardarOrigens = comOrigens || gerenciaId !== null;
          // Q693: quem quita a conta com juros e multa automáticos leva a marca, com o aberto de agora.
          const marcaDeQuitacao = (v: NonNullable<PagarDespesasInput["valores"]>[number]) => {
            const n = contas.findIndex((c) => c.id === v.entry_id);
            const informados = encargosInformados(v as Record<string, unknown>);
            const quita = !txExistente && pagarCent[n] > 0 && pagarCent[n] + chequeCent === abertoCent[n];
            return quita && !informados.juros && !informados.multa ? { quita_aberto_cent: abertoCent[n] } : {};
          };
          const payInput =
            input.valores !== undefined || guardarOrigens || comCheques
              ? {
                  check_ids: comCheques ? input.check_ids : null,
                  // O `total` do pedido é só o dinheiro; este é o dos cheques, para a aprovação mostrar.
                  check_total: comCheques ? chequeCent / 100 : null,
                  valores: Array.isArray(input.valores)
                    ? input.valores.map((v) => ({
                        ...marcaDeQuitacao(v),
                        entry_id: v.entry_id,
                        amount: v.amount,
                        discount: v.discount ?? null,
                        discount_reason: v.discount_reason ?? null,
                        interest: v.interest ?? null,
                        fine: v.fine ?? null,
                        other_charges: v.other_charges ?? null,
                        charges_waiver_reason: v.charges_waiver_reason ?? null,
                      }))
                    : null,
                  origens: guardarOrigens ? origensDoPedido : null,
                }
              : null;
          const pedido = await tx.emporioPaymentRequest.create({
            data: scoped({
              requested_by_user_id: ator.id,
              entry_ids: ids,
              establishment_id: lojaId ?? gerenciaId,
              cash_register_id: caixaDoPedido,
              bank_account_id: contaId,
              total: totalCent / 100,
              status: "pendente",
              ...(payInput ? { pay_input: payInput as unknown as Prisma.InputJsonValue } : {}),
            }),
          });
          // Com a gerência entre várias origens, a frase nomeia todas: só a primeira esconderia de onde o dinheiro sai.
          const aNomear = origensLidas.data.some((o) => o.gerenciaId) ? origensLidas.data : origensLidas.data.slice(0, 1);
          const lugares: string[] = [];
          for (const o of aNomear.filter(temLugar)) lugares.push(`${o.gerenciaId ? "com a" : "pela"} ${await nomeDoLugar(tx, o)}`);
          const deOnde = lugares.length > 0 ? lugares.join(" e ") : "só com cheque repassado";
          await registrarNoHistorico(tx, ator, {
            action: "pagamento.pedir",
            establishment_id: lojaId ?? gerenciaId,
            target_type: "pedido_pagamento",
            target_id: pedido.id,
            summary: `Pediu aprovação para pagar ${ids.length} conta(s), ${
              chequeCent > 0 ? `${dinheiro(totalCent / 100)} em dinheiro e ${dinheiro(chequeCent / 100)} em cheque` : dinheiro(totalCent / 100)
            }, ${deOnde}`,
          });
          return { pedidoId: pedido.id as string, pago: null };
        }
      }

      // Conta que nasce paga (`txExistente`) não leva juros nem multa da regra.
      const r = await executarPagamentoDeContas(tx, ator, { ...input, entry_ids: ids, paid_at: pagoEm }, { pagoPor: ator, semEncargosAutomaticos: !!txExistente });
      return { pedidoId: null, pago: r };
    };
    const feito = txExistente ? await executar(txExistente) : await runSerializableTenantTransaction(db, executar);

    if (feito.pago === null) {
      const view = await viewDoPedidoDePagamento(db, feito.pedidoId);
      if (!view) return NAO_ACHADO("Pedido", "entry_ids");
      if (!txExistente) await avisarAprovadores(db, view);
      return ok({ waiting_approval: true, request: view });
    }
    return ok({
      waiting_approval: false,
      paid_at: feito.pago.pagoEm.toISOString(),
      ...totaisDosPagos(feito.pago.pagos),
      from: { establishment_id: lojaId, manager_establishment_id: gerenciaId, bank_account_id: contaId },
      origens: feito.pago.origens,
      settlement_id: feito.pago.settlementId,
      payments: feito.pago.pagos,
    });
  } catch (err) {
    // A mesma chave em paralelo: a outra gravou primeiro, e a resposta é a dela (a recusa de "já foi paga" é só o rastro).
    if (chave && !txExistente && (err instanceof RecusaDespesa || ehErroUnico(err))) {
      const igual = await repeticaoDaChave(db, chave, ids, input);
      if (igual) return igual;
    }
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
}

/**
 * A chave repetida: devolve a liquidação gravada só se o pedido é o mesmo (as mesmas contas e, quando o
 * pedido traz valores, os mesmos valores). Chave de outro conteúdo: 409 `CONFLICT`. Nula se a chave é nova.
 */
async function repeticaoDaChave(
  db: TenantPrismaClient,
  chave: string,
  ids: string[],
  input: PagarDespesasInput,
): Promise<ActionResult<PagamentoDeContasView> | null> {
  const valores = input.valores;
  const lida = await liquidacaoGravada(db, chave);
  if (!lida) return null;
  const { view: gravada, quitou, comRegra, origensGravadas, chequesGravados } = lida;
  const conflito = () => fail("CONFLICT", "Essa chave de operação já foi usada em outro pagamento.", 409, "operation_key");
  // Os cheques do repasse também são parte do pedido: outros cheques com a mesma chave são outro pagamento.
  const pedidos = Array.isArray(input.check_ids) ? [...input.check_ids].sort() : [];
  if (pedidos.join("|") !== [...chequesGravados].sort().join("|")) return conflito();
  // As origens pedidas (de onde sai o dinheiro e quanto) têm de ser as gravadas, em qualquer ordem. Sem movimento
  // (desconto que quita) a origem gravada vem da nota da liquidação, e só ela é comparada (não há valor a comparar).
  const pedidas = lerOrigens(input);
  if (pedidas.ok && origensGravadas.length > 0) {
    const doPedido = new Map(pedidas.data.map((o) => [chaveDoLugar(o), o.cent]));
    const gravadasPorOrigem = new Map(origensGravadas.map((o) => [chaveDoLugar(lerLugar(o)), centavos(o.amount)]));
    const comValores = Array.isArray(input.origens) && gravada.total > 0;
    const mesmasOrigens =
      doPedido.size === gravadasPorOrigem.size &&
      [...doPedido].every(([k, cent]) => gravadasPorOrigem.has(k) && (!comValores || gravadasPorOrigem.get(k) === cent));
    if (!mesmasOrigens) return conflito();
  }
  // O valor pedido é o DINHEIRO da baixa (o principal, quando não há desconto nem encargo); desconto e encargos
  // pedidos também precisam ser os gravados, senão é outro pagamento com a mesma chave.
  // Uma conta paga por várias origens tem várias baixas: somam-se por conta.
  const gravadas = new Map<string, { cash_amount: number; discount: number; interest: number; fine: number; other_charges: number }>();
  for (const p of gravada.payments) {
    const g = gravadas.get(p.entry_id) ?? { cash_amount: 0, discount: 0, interest: 0, fine: 0, other_charges: 0 };
    g.cash_amount = (centavos(g.cash_amount) + centavos(p.cash_amount)) / 100;
    g.discount = (centavos(g.discount) + centavos(p.discount)) / 100;
    g.interest = (centavos(g.interest) + centavos(p.interest)) / 100;
    g.fine = (centavos(g.fine) + centavos(p.fine)) / 100;
    g.other_charges = (centavos(g.other_charges) + centavos(p.other_charges)) / 100;
    gravadas.set(p.entry_id, g);
  }
  const mesmasContas = gravadas.size === ids.length && ids.every((i) => gravadas.has(i));
  const mesmosValores = ids.every((id) => {
    const v = (valores ?? []).find((x) => x.entry_id === id);
    const g = gravadas.get(id);
    if (!g) return false;
    // Sem valor dito, o pedido é "pagar a conta inteira": só é a mesma operação se aquela baixa a quitou, sem ajuste.
    if (!v) {
      // Juros e multa gravados por regra (C93) são do automático, e o pedido de "pagar a conta inteira" não os repete.
      const automatico = comRegra.has(id);
      return (
        quitou.has(id) &&
        centavos(g.discount) === 0 &&
        (automatico || (centavos(g.interest) === 0 && centavos(g.fine) === 0)) &&
        centavos(g.other_charges) === 0
      );
    }
    // Juros ou multa que o pedido não trouxe, numa baixa de regra: o calculado entrou sozinho e não precisa bater com zero.
    const jurosAutomaticos = comRegra.has(id) && (v.interest === undefined || v.interest === null);
    const multaAutomatica = comRegra.has(id) && (v.fine === undefined || v.fine === null);
    return (
      centavos(g.cash_amount) === centavos(v.amount) &&
      centavos(g.discount) === centavos(v.discount ?? 0) &&
      (jurosAutomaticos || centavos(g.interest) === centavos(v.interest ?? 0)) &&
      (multaAutomatica || centavos(g.fine) === centavos(v.fine ?? 0)) &&
      centavos(g.other_charges) === centavos(v.other_charges ?? 0)
    );
  });
  if (!mesmasContas || !mesmosValores) return conflito();
  return ok(gravada);
}

/**
 * A liquidação já gravada com a chave; nula se não existe. `quitou`: contas que ela deixou pagas por inteiro.
 * `origensGravadas`: dos movimentos ou, sem eles, da nota (com `amount` zero).
 */
async function liquidacaoGravada(
  db: TenantPrismaClient,
  chave: string,
): Promise<{
  view: Extract<PagamentoDeContasView, { waiting_approval: false }>;
  quitou: Set<string>;
  /** C93: baixa com encargo de regra, que o pedido não precisa repetir. */
  comRegra: Set<string>;
  origensGravadas: OrigemGravada[];
  chequesGravados: string[];
} | null> {
  const l = await db.emporioSettlement.findFirst({
    where: { operation_key: { in: chavesDaLiquidacao("pagar", chave) }, kind: "pagar" },
    include: {
      payments: {
        include: {
          entry: { select: { amount: true, payments: { select: { amount: true, created_at: true } } } },
          cash_movements: true,
          passed_checks: { select: { id: true } },
        },
      },
    },
  });
  if (!l) return null;
  const baixas = l.payments.filter((p) => centavos(decToNum(p.amount) ?? 0) > 0).sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
  const movimentos = baixas.flatMap((p) => p.cash_movements);
  const mov = movimentos[0];
  const porOrigem = new Map<string, OrigemGravada>();
  for (const m of movimentos) {
    const k = chaveDoLugar(lerLugar(m));
    const o = porOrigem.get(k) ?? { establishment_id: m.establishment_id, manager_establishment_id: m.manager_establishment_id, bank_account_id: m.bank_account_id, amount: 0 };
    o.amount = (centavos(o.amount) + centavos(decToNum(m.amount) ?? 0)) / 100;
    porOrigem.set(k, o);
  }
  const quitou = new Set<string>();
  for (const p of baixas) {
    const ate = Math.max(...baixas.filter((b) => b.entry_id === p.entry_id).map((b) => b.created_at.getTime()));
    const pagoAte = p.entry.payments.filter((x) => x.created_at.getTime() <= ate).reduce((s, x) => s + centavos(decToNum(x.amount) ?? 0), 0);
    if (pagoAte === centavos(decToNum(p.entry.amount) ?? 0)) quitou.add(p.entry_id);
  }
  const pagos: PagoView[] = baixas.map((p) => {
    const valor = centavos(decToNum(p.entry.amount) ?? 0);
    const pago = p.entry.payments.reduce((s, x) => s + centavos(decToNum(x.amount) ?? 0), 0);
    return {
      entry_id: p.entry_id,
      amount: decToNum(p.amount) ?? 0,
      ...encargosDaBaixa(p),
      // A baixa do cheque repassado não moveu dinheiro: o principal dela é o do cheque.
      cash_amount: p.passed_checks.length > 0 ? 0 : dinheiroDaBaixa(p),
      financial_payment_id: p.id,
      balance: Math.max(0, valor - pago) / 100,
      situation: situacaoDoTitulo(valor / 100, pago / 100),
      ...(p.passed_checks.length > 0 ? { check_id: p.passed_checks[0].id } : {}),
    };
  });
  const origens = [...porOrigem.values()];
  return {
    chequesGravados: baixas.flatMap((p) => p.passed_checks.map((c) => c.id)),
    quitou,
    comRegra: new Set(baixas.filter((p) => p.charges_rule_source !== null).map((p) => p.entry_id)),
    origensGravadas: origens.length > 0 ? origens : lerNotaDasOrigens(l.notes).map((o) => ({ ...o, amount: 0 })),
    view: {
      waiting_approval: false,
      paid_at: l.occurred_at.toISOString(),
      ...totaisDosPagos(pagos),
      from: { establishment_id: mov?.establishment_id ?? null, manager_establishment_id: mov?.manager_establishment_id ?? null, bank_account_id: mov?.bank_account_id ?? null },
      origens,
      settlement_id: l.id,
      replayed: true,
      payments: pagos,
    },
  };
}

function totaisDosPagos(pagos: PagoView[]) {
  const soma = (f: (p: PagoView) => number) => pagos.reduce((s, p) => s + centavos(f(p)), 0) / 100;
  return {
    total: soma((p) => p.cash_amount),
    principal_total: soma((p) => p.amount),
    charges_total: soma((p) => p.interest + p.fine + p.other_charges),
    discount_total: soma((p) => p.discount),
  };
}

// Conta avulsa

export type CriarContaAvulsaInput = {
  establishment_id: string;
  description: string;
  amount: number;
  due_date: Date;
  status: "pending" | "paid";
  emporio_supplier_id?: string | null;
  emporio_other_name?: string | null;
  /** Folha de despesa. */
  cost_center_id: string;
  paid_at?: Date | null;
  from?: OrigemDoPagamento;
  cash_register_id?: string | null;
  /** Q402: reenviar com `true` depois de `SALDO_NEGATIVO_CONFIRMAR`. */
  confirmar_saldo_negativo?: boolean;
};

export type ContaAvulsaCriadaView = { entry: ContaAPagarView; payment: PagamentoDeContasView | null };

/** Lançamento direto (C18): a conta nasce `emporio_direct` e a baixa leva a chave da operação. */
export type OpcoesDaContaAvulsa = { emporio_direct?: boolean; operation_key?: string | null; daFichaDaMaquina?: boolean };

type ContaAvulsaValidada = {
  loja: { id: string; name: string };
  description: string;
  supplierId: string | null;
  otherName: string;
  centroId: string;
};

export function lerDescricao(valor: unknown): ActionResult<string> {
  const description = texto(valor);
  if (!description || description.length > 200) return fail("VALIDATION_ERROR", "Informe uma descrição com até 200 caracteres.", 422, "description");
  return ok(description);
}

/** Sem checar o papel (o chamador confere). `db` pode ser o client escopado ou o da transação do chamador. */
export async function validarContaAvulsa(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarContaAvulsaInput,
  // Fora do `input` de propósito: o corpo que vem de fora não pode marcar que veio da ficha.
  opts: Pick<OpcoesDaContaAvulsa, "daFichaDaMaquina"> = {},
): Promise<ActionResult<ContaAvulsaValidada>> {
  if (!idOuNulo(input?.establishment_id)) return fail("VALIDATION_ERROR", "Escolha a loja.", 422, "establishment_id");
  const loja = await acharLojaParaEscrita(db, ator, input.establishment_id);
  if (!loja.ok) return { ...loja, field: "establishment_id" };
  if (!(await lojaVisivel(db, ator, loja.data.id))) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  const lida = lerDescricao(input.description);
  if (!lida.ok) return lida;
  const description = lida.data;
  if (!numero(input.amount) || arred2(input.amount) <= 0 || input.amount > 9999999999.99) {
    return fail("VALIDATION_ERROR", "Informe um valor positivo válido.", 422, "amount");
  }
  if (!dataValida(input.due_date)) return fail("VALIDATION_ERROR", "Informe um vencimento válido.", 422, "due_date");
  if (input.status !== "pending" && input.status !== "paid") return fail("VALIDATION_ERROR", "Escolha Pendente ou Paga.", 422, "status");
  const supplierId = idOuNulo(input.emporio_supplier_id);
  const otherName = texto(input.emporio_other_name);
  if (input.emporio_other_name != null && (!otherName || otherName.length > 200 || supplierId)) {
    return fail("VALIDATION_ERROR", "Informe o nome de Outros, sem escolher fornecedor.", 422, "emporio_other_name");
  }
  if (supplierId) {
    const fornecedor = await db.emporioSupplier.findFirst({ where: { id: supplierId }, select: { archived_at: true } });
    if (!fornecedor) return NAO_ACHADO("Fornecedor", "emporio_supplier_id");
    if (fornecedor.archived_at) {
      return fail("VALIDATION_ERROR", FORNECEDOR_ARQUIVADO, 422, "emporio_supplier_id");
    }
  }
  const centroId = idOuNulo(input.cost_center_id);
  if (!centroId) return fail("VALIDATION_ERROR", "Escolha o centro de custo.", 422, "cost_center_id");
  const recusaDoCentro = await exigirFolhaAtiva(db as unknown as Tx, centroId, "despesa", opts);
  if (recusaDoCentro) return recusaDoCentro;
  if (input.status === "paid") {
    if (!dataValida(input.paid_at)) return fail("VALIDATION_ERROR", "Informe uma data de pagamento válida.", 422, "paid_at");
    const lida = lerDataDoPagamento(input.paid_at);
    if (!lida.ok) return lida;
    if (!input.from) return fail("VALIDATION_ERROR", "Diga de onde sai o dinheiro.", 422, "from");
    if (idOuNulo(input.from.establishment_id) && input.from.establishment_id !== loja.data.id) {
      return fail("VALIDATION_ERROR", "Escolha a gaveta da loja da conta.", 422, "from");
    }
  } else {
    if (input.from != null || input.cash_register_id != null) return fail("VALIDATION_ERROR", "A conta pendente não tem origem de pagamento.", 422, "from");
    if (input.paid_at != null) return fail("VALIDATION_ERROR", "A conta pendente não tem data de pagamento.", 422, "paid_at");
  }
  // C160: fica por último, para as outras recusas virem antes. O lançamento direto de saída herda a regra.
  if (!supplierId && !otherName) return fail("VALIDATION_ERROR", DESTINATARIO_OBRIGATORIO, 422, "emporio_supplier_id");
  return ok({ loja: { id: loja.data.id, name: loja.data.name }, description, supplierId, otherName, centroId });
}

/** Grava a conta (e o pagamento, se nasce paga) na transação do chamador; recusa lança `RecusaDespesa`. */
export async function gravarContaAvulsaNaTx(
  tx: Tx,
  ator: Ator,
  input: CriarContaAvulsaInput,
  v: ContaAvulsaValidada,
  opts: OpcoesDaContaAvulsa = {},
): Promise<ContaAvulsaCriadaView> {
  const recusaNaTx = await exigirFolhaAtiva(tx, v.centroId, "despesa", opts);
  if (recusaNaTx) throw new RecusaDespesa(recusaNaTx);
  // C107: a despesa conta no mês do vencimento; a baixa tem guarda própria em `executarPagamentoDeContas`.
  await guardarPeriodo(tx, [{ companyId: await empresaDaLojaNaTx(tx, v.loja.id), data: input.due_date, tipo: "economico", field: "due_date" }]);
  const entry = await createLinkedEntry(tx, {
    entry_type: "expense", category: "Conta avulsa", amount: arred2(input.amount),
    related_module: "emporio", related_id: v.loja.id, occurred_at: new Date(),
    status: "pending", due_date: input.due_date, establishment_id: v.loja.id,
    emporio_manual: true, emporio_manual_description: v.description,
    emporio_supplier_id: v.supplierId, emporio_other_name: v.otherName || null,
    emporio_cost_center_id: v.centroId,
    emporio_direct: opts.emporio_direct === true,
    created_by_user_id: ator.id,
  });
  await registrarNoHistorico(tx, ator, {
    action: "despesa.avulsa.criar", establishment_id: v.loja.id,
    target_type: "despesa", target_id: entry.id,
    summary: `Criou a conta avulsa ${v.description} (${dinheiro(arred2(input.amount))}) na ${v.loja.name}`,
  });
  let payment: PagamentoDeContasView | null = null;
  if (input.status === "paid") {
    const resultado = await pagarDespesas(tx as unknown as TenantPrismaClient, ator, {
      entry_ids: [entry.id], paid_at: input.paid_at, from: input.from!, cash_register_id: input.cash_register_id,
      confirmar_saldo_negativo: input.confirmar_saldo_negativo,
      operation_key: opts.operation_key ?? null,
    }, tx);
    if (!resultado.ok) throw new RecusaDespesa(resultado);
    payment = resultado.data;
  }
  const conta = await acharContaDoEmporio(tx as unknown as TenantPrismaClient, ator, entry.id);
  if (!conta) throw new Error("Conta avulsa criada não encontrada na transação.");
  const [view] = await viewsDasContas(tx as unknown as TenantPrismaClient, [conta]);
  return { entry: view, payment };
}

export async function criarContaAvulsaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarContaAvulsaInput,
): Promise<ActionResult<ContaAvulsaCriadaView>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro", "lancar_conta"], "mexer nas despesas da loja");
  if (neg) return neg;
  if (input?.status === "paid") {
    const semPagar = await recusarPagamentoDeQuemLanca(db, ator, "pendente", "status");
    if (semPagar) return semPagar;
  }
  const valida = await validarContaAvulsa(db, ator, input);
  if (!valida.ok) return valida;
  try {
    const feita = await runSerializableTenantTransaction(db, (tx) => gravarContaAvulsaNaTx(tx, ator, input, valida.data));
    if (feita.payment?.waiting_approval) await avisarAprovadores(db, feita.payment.request);
    if (input.status === "pending") {
      await avisarFinanceiroDeContaLancada(db, ator, { descricao: feita.entry.name, total: feita.entry.amount, parcelas: 1 });
    }
    return ok(feita);
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
}

// Adiar o vencimento e cancelar a conta

export type AdiarVencimentoInput = { entry_id: string; due_date: Date };

export function recusaDoVencimento(valor: unknown) {
  return dataValida(valor) ? null : fail("VALIDATION_ERROR", "Informe uma data de vencimento válida.", 422, "due_date");
}

/** Na transação serializável do chamador, que registra no Histórico; recusa lança `RecusaDespesa`. */
export async function adiarVencimentoNaTx(tx: Tx, ator: Ator, conta: ContaDoEmporio, nova: Date): Promise<MudancaDoHistorico[]> {
  if (await contaEmAprovacao(tx, [conta.id])) {
    throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "due_date"));
  }
  // Relê dentro da transação: um pagamento ou cancelamento que entrou agora fecha o adiamento.
  const e = await tx.financialEntry.findFirst({ where: { id: conta.id }, select: { status: true, due_date: true } });
  if (e?.status !== "pending") {
    throw new RecusaDespesa(fail("NOT_PENDING", "Só é possível adiar o vencimento de uma conta pendente.", 422, "due_date"));
  }
  // C107: adiar tira a despesa do mês do vencimento antigo e a põe no do novo: as duas datas passam pela guarda.
  const companyId = (await empresaDoTitulo(tx as unknown as TenantTransactionClient, conta.id)) as string | null;
  const ligada = await tx.financialEntry.findFirst({ where: { id: conta.id }, select: { related_module: true, related_id: true } });
  const daVenda =
    ligada?.related_module === "emporio" && ligada.related_id
      ? await tx.emporioSale.findFirst({ where: { id: ligada.related_id }, select: { id: true } })
      : null;
  if (daVenda) {
    // C118: o título da venda (frete, taxa, Vendeu, Pagou) é do mês da venda; mudar o vencimento não o move.
    await guardarPeriodo(tx, await efeitosEconomicosDosTitulos(tx, [conta.id], "due_date"));
  } else if (companyId) {
    await guardarPeriodo(tx, [
      ...(e.due_date ? [{ companyId, data: e.due_date, tipo: "economico" as const, field: "due_date" }] : []),
      { companyId, data: nova, tipo: "economico" as const, field: "due_date" },
    ]);
  }
  await tx.financialEntry.update({ where: { id: conta.id }, data: { due_date: nova, updated_by_user_id: ator.id } });
  return [{ campo: "Vencimento", antes: e.due_date ? diaIso(e.due_date) : null, depois: diaIso(nova) }];
}

export async function adiarVencimentoContaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: AdiarVencimentoInput,
): Promise<ActionResult<ContaAPagarView>> {
  const neg = await exigir(db, ator, "dinheiro", "mexer nas contas da loja");
  if (neg) return neg;
  const conta = await acharContaDoEmporio(db, ator, input?.entry_id);
  if (!conta) return NAO_ACHADO("Conta", "entry_id");
  if (conta.emporio_direct) return LANCAMENTO_DIRETO();
  const recusa = recusaDoVencimento(input?.due_date);
  if (recusa) return recusa;
  const nova = input.due_date;

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const changes = await adiarVencimentoNaTx(tx, ator, conta, nova);
      await registrarNoHistorico(tx, ator, {
        action: "despesa.adiar",
        establishment_id: conta.establishment_id,
        target_type: "despesa",
        target_id: conta.id,
        summary: `Adiou o vencimento de ${viewDaConta(conta).name || "uma conta"} para ${diaIso(nova)}`,
        changes,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const atualizada = await acharContaDoEmporio(db, ator, input.entry_id);
  return atualizada ? ok((await viewsDasContas(db, [atualizada]))[0]) : NAO_ACHADO("Conta", "entry_id");
}

export type CancelarContaInput = { entry_id: string; reason: string };

/**
 * C169: a arquivada volta a `pending`, com a nota "Voltou do arquivo.". A cancelada pelo sistema não tem a marca
 * `emporio_archived_at` e recusa.
 */
export async function desarquivarContaAction(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: string,
): Promise<ActionResult<ContaAPagarView>> {
  const neg = await exigir(db, ator, "dinheiro", "mexer nas contas da loja");
  if (neg) return neg;
  if (typeof entryId !== "string" || !entryId) return NAO_ACHADO("Conta", "entry_id");
  const e = await db.financialEntry.findFirst({
    where: { id: entryId, related_module: "emporio", entry_type: "expense" },
    include: INCLUDE_CONTA,
  });
  if (!e || (e.establishment_id && !(await lojaVisivel(db, ator, e.establishment_id)))) return NAO_ACHADO("Conta", "entry_id");
  if (e.emporio_direct) return LANCAMENTO_DIRETO();
  if (!e.emporio_archived_at) return NAO_ARQUIVADA();
  // Sem `acharContaDoEmporio`: ele deixa de fora a conta de compra cancelada, e a recusa precisa dizer por quê.
  if (!e.emporio_manual && !e.fixed_occurrence) {
    if (e.sale_variable_expense || e.category === CATEGORIA_FRETE) {
      const vendaId = e.sale_variable_expense?.sale_id ?? e.related_id;
      const venda = vendaId ? await db.emporioSale.findFirst({ where: { id: vendaId }, select: { canceled_at: true } }) : null;
      if (!venda) return NAO_ACHADO("Conta", "entry_id");
      if (venda.canceled_at || e.sale_variable_expense?.canceled_at) {
        return fail("SALE_CANCELED", "A venda desta conta foi cancelada: a conta não volta.", 422);
      }
    } else {
      const compra = e.related_id ? await db.emporioPurchase.findFirst({ where: { id: e.related_id }, select: { canceled_at: true } }) : null;
      if (!compra) return NAO_ACHADO("Conta", "entry_id");
      if (compra.canceled_at) return fail("PURCHASE_CANCELED", "A compra desta conta foi cancelada: a conta não volta.", 422);
    }
  }

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const atual = await tx.financialEntry.findFirst({ where: { id: e.id }, select: { notes: true, emporio_archived_at: true } });
      if (!atual?.emporio_archived_at) throw new RecusaDespesa(NAO_ARQUIVADA());
      const daMaquina = await recusaDeContaEmMaquinaVendida(tx, e.id, "entry_id");
      if (daMaquina) throw new RecusaDespesa(daMaquina);
      // C107: voltar põe a despesa de novo no resultado do mês do vencimento.
      await guardarPeriodo(tx, await efeitosEconomicosDosTitulos(tx, [e.id], "entry_id"));
      await tx.financialEntry.update({
        where: { id: e.id },
        data: {
          status: "pending",
          emporio_archived_at: null,
          notes: juntarNota(atual.notes, NOTA_VOLTOU_DO_ARQUIVO),
          updated_by_user_id: ator.id,
        },
      });
      await registrarNoHistorico(tx, ator, {
        action: "despesa.desarquivar",
        establishment_id: e.establishment_id,
        target_type: "despesa",
        target_id: e.id,
        summary: `Trouxe de volta do arquivo ${viewDaConta(e).name || "uma conta"}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const atualizada = await acharContaDoEmporio(db, ator, entryId);
  return atualizada ? ok((await viewsDasContas(db, [atualizada]))[0]) : NAO_ACHADO("Conta", "entry_id");
}

/**
 * Arquiva na transação do chamador, que deve ser serializável. Não confere papel nem visibilidade (`conta` vem de
 * `acharContaDoEmporio`); recusa sai como `RecusaDespesa`.
 */
export async function cancelarContaNaTx(
  tx: Tx,
  ator: Ator,
  conta: NonNullable<Awaited<ReturnType<typeof acharContaDoEmporio>>>,
  motivo: string,
): Promise<void> {
  if (await contaEmAprovacao(tx, [conta.id])) {
    throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "entry_id"));
  }
  const e = await tx.financialEntry.findFirst({ where: { id: conta.id }, select: { status: true, notes: true } });
  const daMaquina = await recusaDeContaEmMaquinaVendida(tx, conta.id, "entry_id");
  if (daMaquina) throw new RecusaDespesa(daMaquina);
  // C107: cancelar tira a despesa do resultado do mês do vencimento.
  await guardarPeriodo(tx, await efeitosEconomicosDosTitulos(tx, [conta.id], "entry_id"));
  const noEncontro = await encontroVivoDosTitulos(tx, [conta.id]);
  if (noEncontro) throw new RecusaDespesa(recusaTemEncontro(noEncontro.number, "entry_id"));
  // C9: a conta estornada por inteiro cancela como a sem pagamento.
  const pagamentos = (await temBaixaViva(tx, conta.id)) ? 1 : 0;
  if (pagamentos > 0 || e?.status === "paid") {
    throw new RecusaDespesa(fail("ENTRY_HAS_PAYMENTS", "Esta conta já tem pagamento registrado.", 422));
  }
  if (e?.status === "cancelled") {
    throw new RecusaDespesa(fail("ENTRY_CANCELED", "Essa conta já foi cancelada.", 409));
  }
  await tx.financialEntry.update({
    where: { id: conta.id },
    data: {
      status: "cancelled",
      emporio_archived_at: new Date(),
      notes: juntarNota(e?.notes ?? null, `${NOTA_ARQUIVADA}${motivo}`),
      updated_by_user_id: ator.id,
    },
  });
  await registrarNoHistorico(tx, ator, {
    action: "despesa.cancelar",
    establishment_id: conta.establishment_id,
    target_type: "despesa",
    target_id: conta.id,
    summary: `Arquivou ${viewDaConta(conta).name || "uma conta"}: ${motivo}`,
  });
}

/** Q609: avulsa pura, lançada por este ator e sem pagamento vivo. */
export async function ehAContaDoFiscal(tx: Tx, ator: Ator, conta: ContaDoEmporio): Promise<boolean> {
  if (!conta.emporio_manual || conta.emporio_direct || conta.created_by_user_id !== ator.id) return false;
  const atual = await tx.financialEntry.findFirst({ where: { id: conta.id }, select: { status: true } });
  if (!atual || atual.status === "paid" || (await temBaixaViva(tx, conta.id))) return false;
  return (await contasComOrigemPropria(tx, [conta.id])).size === 0;
}

export async function cancelarContaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CancelarContaInput,
): Promise<ActionResult<ContaAPagarView>> {
  // Q609, Q627: quem lança sem pagar não mexe no dinheiro, mas arquiva a avulsa que lançou.
  const soOQueLancou = lancaSemPagar(await papelDoEmporio(db, ator));
  const neg = soOQueLancou ? null : await exigir(db, ator, "dinheiro", "mexer nas contas da loja");
  if (neg) return neg;
  const conta = await acharContaDoEmporio(db, ator, input?.entry_id);
  if (!conta) return NAO_ACHADO("Conta", "entry_id");
  const alheia = () => fail("FORBIDDEN", "Você só arquiva a conta que lançou e que ainda não tem pagamento.", 403, "entry_id");
  if (soOQueLancou && !(await ehAContaDoFiscal(db as unknown as Tx, ator, conta))) return alheia();
  if (conta.emporio_direct) return LANCAMENTO_DIRETO();
  const motivo = texto(input?.reason);
  if (!motivo) return fail("VALIDATION_ERROR", "Diga o motivo do cancelamento.", 422, "reason");

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      if (soOQueLancou && !(await ehAContaDoFiscal(tx, ator, conta))) throw new RecusaDespesa(alheia());
      await cancelarContaNaTx(tx, ator, conta, motivo);
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const atualizada = await acharContaDoEmporio(db, ator, input.entry_id);
  return atualizada ? ok((await viewsDasContas(db, [atualizada]))[0]) : NAO_ACHADO("Conta", "entry_id");
}

/**
 * C80: títulos a pagar que o encontro de contas aceita. Não confere papel. O título entre empresas não tem loja
 * (CHECK `FinancialEntry_entre_empresas`), então o filtro de loja já o exclui.
 */
export async function contasAPagarParaEncontro(
  db: TenantPrismaClient,
  lojaIds: string[],
  supplierIds?: string[],
): Promise<{ view: ContaAPagarView; issued_on: string }[]> {
  if (lojaIds.length === 0 || (supplierIds && supplierIds.length === 0)) return [];
  const base: Prisma.FinancialEntryWhereInput = {
    status: "pending",
    establishment_id: { in: lojaIds },
    emporio_supplier_id: supplierIds ? { in: supplierIds } : { not: null },
    emporio_direct: false,
  };
  const filtro = await filtroDoEmporio(db, base);
  const linhas = await db.financialEntry.findMany({
    where: { ...base, related_module: "emporio", entry_type: "expense", ...filtro },
    include: INCLUDE_CONTA,
  });
  if (linhas.length === 0) return [];
  const pedidos = await db.emporioPaymentRequest.findMany({
    where: { status: "pendente", entry_ids: { hasSome: linhas.map((l) => l.id) } },
    select: { entry_ids: true },
  });
  const emAprovacao = new Set(pedidos.flatMap((p) => p.entry_ids));
  const livres = linhas.filter((l) => !emAprovacao.has(l.id));
  const views = await viewsDasContas(db, livres);
  const diaBr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
  // A emissão: a data da compra (compra), a da venda (frete) e a emitida da conta (avulsa, ou o lançamento).
  const compraIds = livres.filter((_, i) => views[i].origin === "compra" && livres[i].related_id).map((l) => l.related_id as string);
  const vendaIds = livres.filter((_, i) => views[i].origin === "frete" && livres[i].related_id).map((l) => l.related_id as string);
  const compras = compraIds.length
    ? await db.emporioPurchase.findMany({ where: { id: { in: compraIds } }, select: { id: true, purchased_at: true } })
    : [];
  const vendas = vendaIds.length
    ? await db.emporioSale.findMany({ where: { id: { in: vendaIds } }, select: { id: true, sold_at: true } })
    : [];
  const compraEm = new Map(compras.map((c) => [c.id, c.purchased_at]));
  const vendaEm = new Map(vendas.map((v) => [v.id, v.sold_at]));
  const emissao = (i: number): string => {
    const l = livres[i];
    const origem = views[i].origin;
    if (origem === "compra") return diaBr.format(compraEm.get(l.related_id ?? "") ?? l.created_at);
    if (origem === "frete") return diaBr.format(vendaEm.get(l.related_id ?? "") ?? l.created_at);
    return l.emporio_issued_on ? l.emporio_issued_on.toISOString().slice(0, 10) : diaBr.format(l.created_at);
  };
  return views
    .map((view, i) => ({ view, issued_on: emissao(i) }))
    .filter(({ view: v }) => (v.origin === "avulsa" || v.origin === "compra" || v.origin === "frete") && v.open_amount > 0);
}

export type DefinirTransportadoraInput = { operation_key: string; supplier_id: string | null };

/**
 * C81: grava a transportadora na conta de frete pendente, para ela entrar no encontro de contas. A `operation_key`
 * vive no Histórico: repetida com o mesmo pedido devolve `replayed`, com outro recusa `CONFLICT`. Fornecedor já
 * gravado também é `replayed`, sem histórico.
 */
export async function definirTransportadoraDoFreteAction(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: string,
  input: DefinirTransportadoraInput,
): Promise<ActionResult<{ entry_id: string; supplier_id: string | null; replayed: boolean }>> {
  const neg = await exigir(db, ator, "conta", "definir a transportadora do frete");
  if (neg) return neg;
  semEfeitoNoPeriodo("só grava quem é a transportadora do frete: o valor, o vencimento e o dinheiro não mudam");
  const chaveDaOperacao = texto(input?.operation_key);
  if (!chaveDaOperacao) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  const conta = await acharContaDoEmporio(db, ator, entryId);
  if (!conta) return NAO_ACHADO("Conta", "entry_id");
  if (viewDaConta(conta).origin !== "frete") {
    return fail("NOT_FREIGHT", "Só a conta de frete tem transportadora.", 422, "entry_id");
  }
  const novo = idOuNulo(input?.supplier_id);
  let nomeNovo: string | null = null;
  if (novo) {
    const f = await db.emporioSupplier.findFirst({ where: { id: novo }, select: { name: true, archived_at: true } });
    if (!f) return NAO_ACHADO("Fornecedor", "supplier_id");
    if (f.archived_at) return fail("VALIDATION_ERROR", FORNECEDOR_ARQUIVADO, 422, "supplier_id");
    nomeNovo = f.name;
  }
  try {
    const replayed = await runSerializableTenantTransaction(db, async (tx) => {
      const anterior = await tx.emporioAuditLog.findFirst({
        where: { action: "conta.transportadora", changes: { array_contains: [{ operation_key: chaveDaOperacao }] } },
        select: { target_id: true, changes: true },
      });
      if (anterior) {
        const gravado = Array.isArray(anterior.changes)
          ? ((anterior.changes as unknown as { supplier_id?: string | null }[]).find((m) => m && "supplier_id" in m)?.supplier_id ?? null)
          : null;
        if (anterior.target_id !== conta.id || gravado !== novo) {
          throw new RecusaDespesa(
            fail("CONFLICT", "Esta chave de operação já foi usada com outro pedido.", 409, "operation_key"),
          );
        }
        return true;
      }
      const e = await tx.financialEntry.findFirst({ where: { id: conta.id }, select: { status: true, emporio_supplier_id: true } });
      if (e?.status !== "pending") {
        throw new RecusaDespesa(fail("NOT_PENDING", "Só a conta de frete pendente aceita transportadora.", 422, "entry_id"));
      }
      if (await contaEmAprovacao(tx, [conta.id])) {
        throw new RecusaDespesa(fail("CONTA_EM_APROVACAO", EM_APROVACAO, 409, "entry_id"));
      }
      if ((e.emporio_supplier_id ?? null) === novo) return true;
      await tx.financialEntry.update({ where: { id: conta.id }, data: { emporio_supplier_id: novo, updated_by_user_id: ator.id } });
      await registrarNoHistorico(tx, ator, {
        action: "conta.transportadora",
        establishment_id: conta.establishment_id,
        target_type: "despesa",
        target_id: conta.id,
        summary: nomeNovo ? `Definiu a transportadora do frete: ${nomeNovo}` : "Tirou a transportadora do frete",
        // O replay lê `operation_key` e `supplier_id` daqui; a tela só lê campo, antes e depois.
        changes: [
          { campo: "Transportadora", antes: conta.emporio_supplier?.name ?? null, depois: nomeNovo, operation_key: chaveDaOperacao, supplier_id: novo },
        ] as unknown as MudancaDoHistorico[],
      });
      return false;
    });
    return ok({ entry_id: conta.id, supplier_id: novo, replayed });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
}

export type MudarDestinatarioInput = { supplier_id?: string | null; other_name?: string | null };

type DestinatarioLido = { supplierId: string | null; otherName: string; nomeNovo: string };

/** Fornecedor OU nome de quem recebe, já conferido. `db` pode ser o da transação do chamador. */
export async function lerDestinatarioDaConta(db: TenantPrismaClient, input: MudarDestinatarioInput): Promise<ActionResult<DestinatarioLido>> {
  const supplierId = idOuNulo(input?.supplier_id);
  const otherName = texto(input?.other_name);
  if (supplierId && otherName) {
    return fail("VALIDATION_ERROR", "Escolha só um: um fornecedor ou o nome de quem recebe.", 422, "supplier_id");
  }
  if (!supplierId && !otherName) return fail("VALIDATION_ERROR", DESTINATARIO_OBRIGATORIO, 422, "supplier_id");
  if (otherName.length > 200) return fail("VALIDATION_ERROR", "O nome de quem recebe aceita até 200 caracteres.", 422, "other_name");
  let nomeNovo = otherName;
  if (supplierId) {
    const f = await db.emporioSupplier.findFirst({ where: { id: supplierId }, select: { name: true, archived_at: true } });
    if (!f) return NAO_ACHADO("Fornecedor", "supplier_id");
    if (f.archived_at) return fail("VALIDATION_ERROR", FORNECEDOR_ARQUIVADO, 422, "supplier_id");
    nomeNovo = f.name;
  }
  return ok({ supplierId, otherName, nomeNovo });
}

/** Na transação do chamador, que registra no Histórico. */
export async function gravarDestinatarioNaTx(tx: Tx, ator: Ator, conta: ContaDoEmporio, d: DestinatarioLido): Promise<MudancaDoHistorico[]> {
  await tx.financialEntry.update({
    where: { id: conta.id },
    data: { emporio_supplier_id: d.supplierId, emporio_other_name: d.supplierId ? null : d.otherName, updated_by_user_id: ator.id },
  });
  return [{ campo: "Destinatário", antes: nomeDoDestinatario(conta), depois: d.nomeNovo }];
}

/**
 * C162: troca para quem é a conta, mesmo paga. Só avulsa (inclui o lançamento direto) e despesa fixa: nas outras o
 * destinatário vem da compra, da transportadora ou da regra.
 */
export async function mudarDestinatarioAction(
  db: TenantPrismaClient,
  ator: Ator,
  entryId: string,
  input: MudarDestinatarioInput,
): Promise<ActionResult<ContaAPagarView>> {
  const neg = await exigir(db, ator, "conta", "mudar o destinatário de uma conta");
  if (neg) return neg;
  semEfeitoNoPeriodo("o destinatário não muda valor, data nem classificação");
  const conta = await acharContaDoEmporio(db, ator, entryId);
  if (!conta) return NAO_ACHADO("Conta", "entry_id");
  const origem = viewDaConta(conta).origin;
  if (origem === "compra" || origem === "frete") {
    return fail("VALIDATION_ERROR", "O fornecedor desta conta vem da compra.", 422, "supplier_id");
  }
  if (origem === "vendeu_pagou") {
    return fail("VALIDATION_ERROR", "O destinatário desta conta vem da regra do Vendeu, Pagou.", 422, "supplier_id");
  }
  const lido = await lerDestinatarioDaConta(db, input);
  if (!lido.ok) return lido;
  await runSerializableTenantTransaction(db, async (tx) => {
    const changes = await gravarDestinatarioNaTx(tx, ator, conta, lido.data);
    await registrarNoHistorico(tx, ator, {
      action: "conta.destinatario",
      establishment_id: conta.establishment_id,
      target_type: "despesa",
      target_id: conta.id,
      summary: `Mudou o destinatário de ${viewDaConta(conta).name || "uma conta"} para ${lido.data.nomeNovo}`,
      changes,
    });
  });
  const atualizada = await acharContaDoEmporio(db, ator, entryId);
  return atualizada ? ok((await viewsDasContas(db, [atualizada]))[0]) : NAO_ACHADO("Conta", "entry_id");
}
