import type { TenantPrismaClient } from "@/lib/prisma";
import { contasSoDaLoja } from "@/lib/emporio/lojas-da-conta";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigir } from "@/lib/emporio/papel";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { pagoLiquido } from "@/lib/emporio/baixas";
import { fimDeHojeEmBrasilia } from "@/lib/emporio/data-da-baixa";
import { dataCalendario, diaIsoEmBrasilia, ehDataCalendario, inicioDoDiaEmSaoPaulo, somarDiasCalendario } from "@/lib/dia-calendario";
import { CRITERIOS_AUTOMATICOS, ehCriterioAutomatico } from "@/lib/emporio/rateio";
import { compararMeses, diaDoMes, mesDaData, primeiroDia, somarMeses, textoDoMes, type MesCivil } from "@/lib/emporio/mes";
import {
  AGRUPAMENTOS_DO_FLUXO,
  MAXIMO_DE_DIAS_DO_FLUXO,
  agruparDias,
  diasDoPeriodo,
  semanasDaJanela,
  type AgrupamentoDoFluxo,
} from "@/lib/emporio/projecao";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { entradasAbertas } from "@/lib/actions/emporio-caixa";
import { CATEGORIA_RECEBER_AVULSA } from "@/lib/actions/emporio-receber";
import { contasSemVencimento, type SemVencimentoView } from "@/lib/actions/emporio-relatorios-financeiro";
import { lerPosicoes } from "@/lib/actions/emporio-financeiro";
import { cruzarLojas, recorteDaEmpresa } from "@/lib/actions/emporio-empresas";
import {
  basesDasLojas,
  garantirOcorrenciasDoMes,
  NOTA_VIROU_AUTOMATICO,
  listarContasAPagarAction,
  partesAutomaticas,
  partesManuaisComValor,
  TETO_DE_CONTAS_A_PAGAR,
  valorVigente,
} from "@/lib/actions/emporio-despesas";

/**
 * Meu Empório, financeiro das lojas, entrega 4: o fluxo de caixa projetado por semana.
 * Documento Mestre, Entrega 4b (C37 a C39): o mesmo conjunto de fontes, agora também por dia.
 *
 * Só lê. O saldo de abertura é a soma das posições de hoje (movimentações, nunca um número gravado,
 * invariante 2) e cada semana fecha com o anterior mais o que entra menos o que sai.
 *
 * As fontes (fiado, acordo, conta a receber avulsa, cartão, cheque, boleto, contas a pagar, despesa fixa estimada e
 * baixa agendada) são lidas UMA vez, por `lerFontesDoFluxo`, que devolve itens datados. A visão por semana e a visão
 * por dia só os distribuem de jeitos diferentes.
 */

const DIA_MS = 86_400_000;
const MEIA_NOITE_SP_EM_UTC_MS = 3 * 3_600_000;

export type SemanaProjetadaView = {
  numero: number;
  de: string;
  ate: string;
  /** `scheduled`: movimento da conta com data futura (baixa agendada); entra no saldo quando o dia chega. */
  receivables: { fiado: number; cards: number; checks: number; boletos: number; scheduled: number; total: number };
  payables: { entries: number; fixed_estimated: number; scheduled: number; total: number };
  net: number;
  closing_balance: number;
};

export type FluxoProjetadoView = {
  today: string;
  days: 30 | 60 | 90;
  establishment_id: string | null;
  opening_balance: number;
  weeks: SemanaProjetadaView[];
  closing_balance: number;
  /** As contas pendentes sem vencimento: ficam fora das semanas e do saldo projetado. */
  without_due: SemVencimentoView;
  /** C19: o título cuja data (previsão ou vencimento) já passou: fora das semanas e do saldo projetado. */
  overdue: { receivables: number; payables: number; count: number };
  notes: string[];
};

const NOTA_CONTA = "A conta bancária é da rede inteira e só entra em Todas as lojas.";
const NOTA_CONTA_DA_LOJA = "Só as contas marcadas apenas para esta loja entram aqui. As outras são da rede e entram em Todas as lojas.";
const NOTA_ESTIMATIVA = "Despesas fixas dos meses sem conta gerada são estimativa (as automáticas, com a base de hoje). O mesmo vale para os valores recorrentes a receber, que entram como entrada.";
const NOTA_TETO_DE_CONTAS = "Mais de 5.000 contas pendentes: a soma considera as 5.000 primeiras.";
const NOTA_ATRASADOS =
  "Atrasados sem previsão: títulos vencidos, ou com previsão vencida, ficam fora das semanas e do saldo projetado. Dê uma nova previsão a cada um para ele voltar ao fluxo.";

const dia = (d: Date) => d.toISOString().slice(0, 10);
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));

// ---------------------------------------------------------------------------
// As fontes, comuns às duas visões
// ---------------------------------------------------------------------------

/** O que um item é: decide a coluna da semana e o lado (entrada ou saída) do dia. */
type TipoDeItem = "fiado" | "cards" | "checks" | "boletos" | "entries" | "fixed" | "scheduled";

/**
 * Um valor datado do fluxo, em centavos. `dia` é o dia do título (previsão ou vencimento): cheque e boleto atrasados
 * trazem a data antiga, e quem consome decide (a semana os põe na primeira; o dia os põe em hoje).
 */
type ItemDoFluxo = { dia: string; kind: TipoDeItem; direction: "entrada" | "saida"; amount: number };

type AtrasadosDoFluxo = { receivables: number; payables: number; count: number };

type FontesDoFluxo = { itens: ItemDoFluxo[]; atrasados: AtrasadosDoFluxo; estimou: boolean; contasNoTeto: boolean };

async function lerFontesDoFluxo(
  db: TenantPrismaClient,
  ator: Ator,
  ctx: {
    lojaId: string | undefined;
    /** As lojas do escopo (o alcance do papel, já cruzado com o recorte da empresa); `null` é todas. */
    visiveis: Set<string> | null;
    /** O recorte da empresa, repassado à lista de contas a pagar (que cruza com o alcance do papel). */
    lojasDoRecorte?: Set<string> | null;
    /** As contas cujas baixas agendadas entram; `null` é qualquer conta (a leitura por semana, em Todas as lojas). */
    contasAgendadas: Set<string> | null;
    /** A baixa agendada é da conta: com loja, só entra a de conta marcada apenas para ela (Q699). */
    comContas: boolean;
    /** C58: a empresa escolhida; só com ela os títulos entre empresas entram. */
    empresaId?: string | null;
    hoje: Date;
    /** O último dia da janela, incluído (um instante à meia-noite UTC do dia). */
    fimDaJanela: Date;
  },
): Promise<ActionResult<FontesDoFluxo>> {
  const { lojaId, visiveis, hoje, fimDaJanela } = ctx;
  const hojeTxt = dia(hoje);
  const ultimoDia = dia(fimDaJanela);
  const itens: ItemDoFluxo[] = [];
  const atrasados: AtrasadosDoFluxo = { receivables: 0, payables: 0, count: 0 };

  const ondeLoja = lojaId
    ? { establishment_id: lojaId }
    : visiveis
      ? { establishment_id: { in: [...visiveis] } }
      : {};

  // As baixas agendadas (data depois de hoje) já são dinheiro certo: entram no dia da data. A conta é da rede inteira.
  // Sem filtro de transferência interna (o do realizado, mais abaixo): hoje só se agenda baixa de título, nunca
  // transferência entre contas. Se agendar transferência passar a existir, as duas pontas no escopo inflariam
  // entradas e saídas do dia (o saldo ficaria certo) e o filtro de `cash_transfer_id` precisa entrar aqui.
  if (ctx.comContas) {
    const agendados = await db.cashMovement.findMany({
      where: {
        bank_account_id: ctx.contasAgendadas ? { in: [...ctx.contasAgendadas] } : { not: null },
        occurred_at: { gte: fimDeHojeEmBrasilia() },
      },
      select: { occurred_at: true, amount: true, direction: true },
    });
    for (const m of agendados) {
      itens.push({ dia: dia(inicioDoDiaEmSaoPaulo(m.occurred_at)), kind: "scheduled", direction: m.direction === "entrada" ? "entrada" : "saida", amount: centavos(decToNum(m.amount) ?? 0) });
    }
  }

  // C19: a data do título é a previsão, quando houver, e o vencimento quando não. O que já passou vai para a faixa dos
  // atrasados (fora das semanas e do saldo). Vale para fiado, acordo, conta a receber avulsa e conta a pagar; o cheque e
  // o boleto atrasados seguem na primeira semana (Entregas 3 e 4).
  const dataDoTitulo = (previsao: Date | null, vencimento: Date) => dia(previsao ?? vencimento);
  const lancar = (d: string, cent: number, kind: TipoDeItem, lado: "receivables" | "payables") => {
    if (d < hojeTxt) {
      atrasados[lado] += cent;
      atrasados.count += 1;
      return;
    }
    itens.push({ dia: d, kind, direction: lado === "receivables" ? "entrada" : "saida", amount: cent });
  };

  // Fiado e parcela de acordo, e a conta a receber avulsa com cliente ou de nome livre (aberta, a receber).
  const abertas = [
    ...(await entradasAbertas(db, { emporio_customer_id: { not: null }, ...ondeLoja })),
    ...(await entradasAbertas(db, { emporio_customer_id: null, category: CATEGORIA_RECEBER_AVULSA, ...ondeLoja })),
  ];
  for (const e of abertas) lancar(dataDoTitulo(e.expected_on, e.effective_due_date), e.open_cent, "fiado", "receivables");

  // Com recorte de empresa (a visão por dia), a parcela segue a CONTA onde cai, como o realizado e o saldo inicial:
  // a loja pode ser de uma empresa e a conta de outra. Sem recorte, ou com loja escolhida, vale o filtro por loja.
  const porConta = ctx.lojasDoRecorte !== undefined && ctx.contasAgendadas && !lojaId;
  const cartoes = await db.cardReceivable.findMany({
    where: {
      canceled_at: null,
      effective_on: { gt: hoje, lte: fimDaJanela },
      ...(porConta ? { bank_account_id: { in: [...ctx.contasAgendadas!] } } : ondeLoja),
    },
    select: { effective_on: true, effective_net: true },
  });
  for (const c of cartoes) itens.push({ dia: dia(c.effective_on), kind: "cards", direction: "entrada", amount: centavos(decToNum(c.effective_net) ?? 0) });

  const cheques = await db.emporioCheck.findMany({
    where: { status: { in: ["recebido", "reapresentado", "depositado"] }, good_for: { lte: fimDaJanela }, ...ondeLoja },
    select: { good_for: true, amount: true },
  });
  for (const c of cheques) {
    if (!c.good_for) continue; // o filtro já exclui o nulo (A completar, Q354); o tipo pede a guarda
    itens.push({ dia: dia(c.good_for), kind: "checks", direction: "entrada", amount: centavos(decToNum(c.amount) ?? 0) });
  }

  // Boleto aberto (Q282): entra pelo vencimento; o vencido e não pago cai na primeira semana, como o cheque atrasado.
  const boletos = await db.emporioBoleto.findMany({
    where: { status: "aberto", due_on: { lte: fimDaJanela }, ...ondeLoja },
    select: { due_on: true, amount: true },
  });
  for (const b of boletos) itens.push({ dia: dia(b.due_on), kind: "boletos", direction: "entrada", amount: centavos(decToNum(b.amount) ?? 0) });

  const contas = await listarContasAPagarAction(db, ator, {
    establishment_id: lojaId,
    ...(ctx.lojasDoRecorte !== undefined ? { lojas: ctx.lojasDoRecorte } : {}),
    status: "pending",
    ate_da_projecao: new Date(fimDaJanela.getTime() + DIA_MS - 1),
    limit: TETO_DE_CONTAS_A_PAGAR,
  });
  if (!contas.ok) return contas;
  for (const c of contas.data) {
    const d = c.expected_on ?? c.due_date;
    if (!d) continue;
    lancar(d, centavos(c.open_amount), "entries", "payables");
  }

  // C58: o título entre empresas (sem loja) só entra com a empresa escolhida, e só o dela. Sem filtro as duas pontas se
  // anulam e ficam de fora; com loja escolhida ele também fica de fora, porque não tem loja. O aberto é o valor menos a
  // soma das baixas (o estorno é baixa negativa).
  if (ctx.empresaId && !lojaId) {
    const entreEmpresas = await db.financialEntry.findMany({
      where: {
        emporio_company_id: ctx.empresaId,
        emporio_counterparty_company_id: { not: null },
        status: "pending",
        OR: [{ due_date: { not: null } }, { expected_on: { not: null } }],
      },
      select: { entry_type: true, amount: true, due_date: true, expected_on: true, payments: { select: { amount: true } } },
    });
    for (const e of entreEmpresas) {
      const d = e.expected_on ?? e.due_date;
      if (!d) continue;
      const aberto = centavos(decToNum(e.amount) ?? 0) - centavos(pagoLiquido(e.payments));
      if (aberto <= 0) continue;
      const dd = dia(d);
      if (dd > ultimoDia) continue;
      lancar(dd, aberto, e.entry_type === "income" ? "fiado" : "entries", e.entry_type === "income" ? "receivables" : "payables");
    }
  }

  // C42: a despesa fixa estimada é saída; o recorrente a receber estimado é entrada (na coluna do fiado, a conta a
  // receber avulsa que ele vai gerar).
  const fixas = await estimarFixas(db, { lojaId, visiveis, hoje, ultimoDia });
  for (const f of fixas) {
    itens.push(
      f.receber
        ? { dia: f.dia, kind: "fiado", direction: "entrada", amount: f.amount }
        : { dia: f.dia, kind: "fixed", direction: "saida", amount: f.amount },
    );
  }

  return ok({ itens, atrasados, estimou: fixas.length > 0, contasNoTeto: contas.data.length >= TETO_DE_CONTAS_A_PAGAR });
}

// ---------------------------------------------------------------------------
// A visão por semana (Entrega 4): responde como sempre
// ---------------------------------------------------------------------------

export async function lerFluxoProjetadoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { establishment_id?: string; days: 30 | 60 | 90 },
): Promise<ActionResult<FluxoProjetadoView>> {
  const neg = await exigir(db, ator, "dinheiro", "ver o fluxo de caixa projetado");
  if (neg) return neg;
  const days = input?.days;
  if (days !== 30 && days !== 60 && days !== 90) return fail("VALIDATION_ERROR", "Escolha 30, 60 ou 90 dias.", 422, "days");
  const lojaId = typeof input.establishment_id === "string" && input.establishment_id ? input.establishment_id : undefined;
  const visiveis = await lojasDoAtor(db, ator);
  if (lojaId && ((visiveis && !visiveis.has(lojaId)) || !(await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } })))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  await garantirOcorrenciasDoMes(db, ator);

  const hoje = hojeEmBrasilia();
  const semanas = semanasDaJanela(hoje, days);
  const ultimoDia = semanas[semanas.length - 1].ate;
  const fimDaJanela = new Date(hoje.getTime() + (days - 1) * DIA_MS);

  /** A semana (índice) do dia; o que já venceu cai na primeira; depois da janela, -1. */
  const semanaDoDia = (d: string): number => {
    if (d > ultimoDia) return -1;
    const i = semanas.findIndex((s) => d <= s.ate);
    return i < 0 ? -1 : i;
  };
  const acc = semanas.map(() => ({ fiado: 0, cards: 0, checks: 0, boletos: 0, entries: 0, fixed: 0, sched_in: 0, sched_out: 0 }));

  // Q699: com loja, entram só as contas marcadas apenas para ela, para o saldo não ser contado em duas lojas.
  const soDaLoja = lojaId ? await contasSoDaLoja(db, lojaId) : null;
  const comContas = !soDaLoja || soDaLoja.size > 0;
  const posicoes = await lerPosicoes(db, { lojaId, visiveis, comContas, ...(soDaLoja ? { contas: soDaLoja } : {}) });
  const abertura = posicoes.reduce((s, p) => s + centavos(p.balance), 0);

  const fontes = await lerFontesDoFluxo(db, ator, { lojaId, visiveis, contasAgendadas: soDaLoja, comContas, hoje, fimDaJanela });
  if (!fontes.ok) return fontes;
  for (const it of fontes.data.itens) {
    const i = semanaDoDia(it.dia);
    if (i < 0) continue;
    if (it.kind === "scheduled") acc[i][it.direction === "entrada" ? "sched_in" : "sched_out"] += it.amount;
    else acc[i][it.kind] += it.amount;
  }
  const { atrasados, estimou, contasNoTeto } = fontes.data;

  const notes: string[] = [];
  if (soDaLoja) {
    if (soDaLoja.size === 0) notes.push(NOTA_CONTA);
    else if ((await db.bankAccount.count({ where: { archived_at: null, id: { notIn: [...soDaLoja] } } })) > 0) notes.push(NOTA_CONTA_DA_LOJA);
  }
  if (estimou) notes.push(NOTA_ESTIMATIVA);
  if (contasNoTeto) notes.push(NOTA_TETO_DE_CONTAS);
  if (atrasados.count > 0) notes.push(NOTA_ATRASADOS);

  const semVenc = await contasSemVencimento(db, ator, lojaId);
  if (!semVenc.ok) return semVenc;
  if (semVenc.data.nota) notes.push(semVenc.data.nota);

  let saldo = abertura;
  const weeks = semanas.map((s, i): SemanaProjetadaView => {
    const a = acc[i];
    const rec = a.fiado + a.cards + a.checks + a.boletos + a.sched_in;
    const pag = a.entries + a.fixed + a.sched_out;
    saldo += rec - pag;
    return {
      numero: s.numero,
      de: s.de,
      ate: s.ate,
      receivables: { fiado: a.fiado / 100, cards: a.cards / 100, checks: a.checks / 100, boletos: a.boletos / 100, scheduled: a.sched_in / 100, total: rec / 100 },
      payables: { entries: a.entries / 100, fixed_estimated: a.fixed / 100, scheduled: a.sched_out / 100, total: pag / 100 },
      net: (rec - pag) / 100,
      closing_balance: saldo / 100,
    };
  });

  return ok({
    today: dia(hoje),
    days,
    establishment_id: lojaId ?? null,
    opening_balance: abertura / 100,
    weeks,
    closing_balance: saldo / 100,
    without_due: semVenc.data.view,
    overdue: {
      receivables: atrasados.receivables / 100,
      payables: atrasados.payables / 100,
      count: atrasados.count,
    },
    notes,
  });
}

// ---------------------------------------------------------------------------
// A visão por dia (Entrega 4b, C37 a C39)
// ---------------------------------------------------------------------------

export type DiaDoFluxoView = {
  /** AAAA-MM-DD, dia de Brasília. */
  date: string;
  inflow: number;
  outflow: number;
  closing_balance: number;
  /** Dia que já passou: só movimento feito. Hoje e depois é `false` (hoje soma o feito ao que ainda está previsto). */
  realized: boolean;
};

export type GrupoDoFluxoView = {
  label: string;
  /** Recortados pelo período: são o primeiro e o último dia do grupo DENTRO de `de` e `ate`. */
  from: string;
  to: string;
  opening_balance: number;
  inflow: number;
  outflow: number;
  closing_balance: number;
  /** O menor e o maior saldo de FIM DE DIA no grupo, com a data (o primeiro dia, no empate). */
  min: { balance: number; date: string };
  max: { balance: number; date: string };
};

export type FluxoDeCaixaView = {
  today: string;
  from: string;
  to: string;
  group_by: AgrupamentoDoFluxo;
  company_id: string | null;
  opening_balance: number;
  closing_balance: number;
  days: DiaDoFluxoView[];
  groups: GrupoDoFluxoView[];
  /** Os dias com saldo final negativo. */
  critical_dates: { date: string; closing_balance: number }[];
  /** As contas pendentes sem vencimento: fora dos dias e do saldo (C38). */
  without_due: SemVencimentoView;
  /** Título cuja data (previsão ou vencimento) já passou: fora dos dias e do saldo (C38). */
  overdue: { receivables: number; payables: number; count: number };
  notes: string[];
};

/**
 * C37: o fluxo de caixa por dia, de `de` a `ate` (AAAA-MM-DD, dias de Brasília, até 400 dias, as duas pontas
 * contadas), agrupado em dia, semana (segunda a domingo), mês, trimestre, semestre ou ano.
 *
 * O escopo são os lugares das disponibilidades (conta, gerência e gaveta ao alcance do ator, recortados pela empresa),
 * os mesmos de `lerDisponibilidadesAction`: o saldo é sempre a soma das movimentações, nada é gravado.
 *
 * Dias antes de hoje são REALIZADOS: os movimentos do escopo naquele dia (e a parcela de cartão que caiu nele), sem as
 * transferências cujas duas pontas estão no escopo (não mudam o saldo do conjunto). Hoje e depois são PROJETADOS pelas
 * mesmas fontes da projeção por semana. HOJE soma os dois sem contar duas vezes: o realizado de hoje é o que já virou
 * movimento (e a parcela de cartão que caiu hoje, que já está no saldo), e o projetado de hoje é só o que ainda está em
 * aberto (título pendente, cheque, boleto), que por definição não virou movimento; a baixa agendada só entra do dia
 * seguinte em diante. Por isso hoje tem `realized: false`. O que já venceu, e os sem vencimento, ficam fora dos dias
 * (C38); o cheque e o boleto com data vencida entram em hoje, como na primeira semana da projeção.
 *
 * Se `de` é depois de hoje, o saldo inicial é o saldo projetado da véspera (a série corre de hoje até `ate`).
 */
export async function lerFluxoDeCaixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { de: string; ate: string; agrupar?: AgrupamentoDoFluxo; company_id?: string },
): Promise<ActionResult<FluxoDeCaixaView>> {
  const neg = await exigir(db, ator, "dinheiro", "ver o fluxo de caixa projetado");
  if (neg) return neg;
  const de = typeof input?.de === "string" ? input.de.trim() : "";
  const ate = typeof input?.ate === "string" ? input.ate.trim() : "";
  if (!ehDataCalendario(de)) return fail("VALIDATION_ERROR", "Informe a data inicial (AAAA-MM-DD).", 422, "de");
  if (!ehDataCalendario(ate)) return fail("VALIDATION_ERROR", "Informe a data final (AAAA-MM-DD).", 422, "ate");
  if (ate < de) return fail("VALIDATION_ERROR", "A data final não pode ser antes da inicial.", 422, "ate");
  if (diasDoPeriodo(de, ate) > MAXIMO_DE_DIAS_DO_FLUXO) {
    return fail("VALIDATION_ERROR", `O período vai até ${MAXIMO_DE_DIAS_DO_FLUXO} dias.`, 422, "ate");
  }
  const agrupar = input.agrupar ?? "dia";
  if (!(AGRUPAMENTOS_DO_FLUXO as readonly string[]).includes(agrupar)) {
    return fail("VALIDATION_ERROR", "Agrupe por dia, semana, mês, trimestre, semestre ou ano.", 422, "agrupar");
  }
  const hoje = hojeEmBrasilia();
  const hojeTxt = dia(hoje);
  if (ate > somarDiasCalendario(hojeTxt, MAXIMO_DE_DIAS_DO_FLUXO)) {
    return fail("VALIDATION_ERROR", `A data final vai até ${MAXIMO_DE_DIAS_DO_FLUXO} dias depois de hoje.`, 422, "ate");
  }

  const rec = await recorteDaEmpresa(db, input.company_id);
  if (!rec.ok) return rec;
  const recorte = rec.data;
  const visiveisDoAtor = await lojasDoAtor(db, ator);
  const escopo = recorte ? cruzarLojas(visiveisDoAtor, recorte.lojas) : visiveisDoAtor;
  await garantirOcorrenciasDoMes(db, ator);

  const posicoes = await lerPosicoes(db, { visiveis: escopo, comContas: true, ...(recorte ? { contas: recorte.contas } : {}) });
  const lojaIds = posicoes.filter((p) => p.kind === "gaveta").map((p) => p.id);
  const contaIds = posicoes.filter((p) => p.kind === "conta").map((p) => p.id);
  const lojaSet = new Set(lojaIds);
  const contaSet = new Set(contaIds);
  const lugares: Record<string, unknown>[] = [];
  if (lojaIds.length > 0) lugares.push({ establishment_id: { in: lojaIds } }, { manager_establishment_id: { in: lojaIds } });
  if (contaIds.length > 0) lugares.push({ bank_account_id: { in: contaIds } });

  // A série começa em `de`, ou em hoje quando `de` é futuro (o saldo de véspera é o projetado).
  const inicio = de < hojeTxt ? de : hojeTxt;
  const total = diasDoPeriodo(inicio, ate);
  const indiceDe = (d: string) => diasDoPeriodo(inicio, d) - 1;
  const entradas = new Array<number>(total).fill(0);
  const saidas = new Array<number>(total).fill(0);
  // O deslocamento fixo de 3 horas (meia-noite de São Paulo) vale para o Brasil desde 2019, quando acabou o horário de verão.
  const doInstante = (d: string) => new Date(dataCalendario(d).getTime() + MEIA_NOITE_SP_EM_UTC_MS);

  // O saldo antes do primeiro dia da série: movimentos (e parcelas de cartão caídas) de antes dele.
  let abertura = 0;
  if (lugares.length > 0) {
    const linhas = await db.cashMovement.groupBy({
      by: ["direction"],
      where: { occurred_at: { lt: doInstante(inicio) }, OR: lugares },
      _sum: { amount: true },
    });
    for (const l of linhas) {
      const v = centavos(decToNum(l._sum.amount) ?? 0);
      abertura += l.direction === "entrada" ? v : -v;
    }
  }
  if (contaIds.length > 0) {
    const caidas = await db.cardReceivable.aggregate({
      where: { canceled_at: null, bank_account_id: { in: contaIds }, effective_on: { lt: dataCalendario(inicio) } },
      _sum: { effective_net: true },
    });
    abertura += centavos(decToNum(caidas._sum.effective_net) ?? 0);
  }

  // O realizado: do primeiro dia até hoje (ou até `ate`, se for antes). Hoje entra aqui só com o que já foi feito.
  const fimReal = ate < hojeTxt ? ate : hojeTxt;
  if (lugares.length > 0) {
    const movs = await db.cashMovement.findMany({
      where: { occurred_at: { gte: doInstante(inicio), lt: doInstante(somarDiasCalendario(fimReal, 1)) }, OR: lugares },
      select: { occurred_at: true, amount: true, direction: true, cash_transfer_id: true },
    });
    const idsDeTransferencia = [...new Set(movs.map((m) => m.cash_transfer_id).filter((x): x is string => !!x))];
    const transferencias = idsDeTransferencia.length
      ? await db.cashTransfer.findMany({
          where: { id: { in: idsDeTransferencia } },
          select: {
            id: true,
            from_establishment_id: true,
            from_manager_establishment_id: true,
            from_bank_account_id: true,
            to_establishment_id: true,
            to_manager_establishment_id: true,
            to_bank_account_id: true,
          },
        })
      : [];
    // Uma transferência com as duas pontas no escopo não muda o saldo do conjunto: some do fluxo (ida, volta e estorno).
    const pontaNoEscopo = (conta: string | null, loja: string | null, gerencia: string | null) =>
      conta ? contaSet.has(conta) : lojaSet.has(loja ?? gerencia ?? "");
    const internas = new Set(
      transferencias
        .filter(
          (t) =>
            pontaNoEscopo(t.from_bank_account_id, t.from_establishment_id, t.from_manager_establishment_id) &&
            pontaNoEscopo(t.to_bank_account_id, t.to_establishment_id, t.to_manager_establishment_id),
        )
        .map((t) => t.id),
    );
    for (const m of movs) {
      if (m.cash_transfer_id && internas.has(m.cash_transfer_id)) continue;
      const i = indiceDe(diaIsoEmBrasilia(m.occurred_at));
      if (i < 0 || i >= total) continue;
      const v = centavos(decToNum(m.amount) ?? 0);
      if (m.direction === "entrada") entradas[i] += v;
      else saidas[i] += v;
    }
  }
  if (contaIds.length > 0) {
    const caidasNoPeriodo = await db.cardReceivable.findMany({
      where: { canceled_at: null, bank_account_id: { in: contaIds }, effective_on: { gte: dataCalendario(inicio), lte: dataCalendario(fimReal) } },
      select: { effective_on: true, effective_net: true },
    });
    for (const c of caidasNoPeriodo) {
      const i = indiceDe(dia(c.effective_on));
      if (i >= 0 && i < total) entradas[i] += centavos(decToNum(c.effective_net) ?? 0);
    }
  }

  // O projetado: de hoje até `ate`. Com `ate` antes de hoje, as fontes só alimentam os vencidos e os sem vencimento.
  const fontes = await lerFontesDoFluxo(db, ator, {
    lojaId: undefined,
    visiveis: escopo,
    lojasDoRecorte: recorte ? escopo : undefined,
    contasAgendadas: contaSet,
    comContas: true,
    empresaId: typeof input.company_id === "string" && input.company_id.trim() ? input.company_id.trim() : null,
    hoje,
    fimDaJanela: ate >= hojeTxt ? dataCalendario(ate) : hoje,
  });
  if (!fontes.ok) return fontes;
  for (const it of fontes.data.itens) {
    const d = it.dia < hojeTxt ? hojeTxt : it.dia;
    if (d > ate) continue;
    const i = indiceDe(d);
    if (i < 0 || i >= total) continue;
    if (it.direction === "entrada") entradas[i] += it.amount;
    else saidas[i] += it.amount;
  }
  const { atrasados, estimou, contasNoTeto } = fontes.data;

  const fechamentos = new Array<number>(total);
  let saldo = abertura;
  for (let i = 0; i < total; i += 1) {
    saldo += entradas[i] - saidas[i];
    fechamentos[i] = saldo;
  }

  // A saída: só de `de` em diante; o saldo inicial é o fecho da véspera.
  const primeiro = indiceDe(de);
  const aberturaDoPeriodo = primeiro === 0 ? abertura : fechamentos[primeiro - 1];
  const diasEmCentavos = [];
  for (let i = primeiro; i < total; i += 1) {
    diasEmCentavos.push({ date: somarDiasCalendario(inicio, i), inflow: entradas[i], outflow: saidas[i], closing: fechamentos[i] });
  }
  const days = diasEmCentavos.map((d): DiaDoFluxoView => ({ date: d.date, inflow: d.inflow / 100, outflow: d.outflow / 100, closing_balance: d.closing / 100, realized: d.date < hojeTxt }));
  const groups = agruparDias(diasEmCentavos, aberturaDoPeriodo, agrupar).map(
    (g): GrupoDoFluxoView => ({
      label: g.label,
      from: g.from,
      to: g.to,
      opening_balance: g.opening / 100,
      inflow: g.inflow / 100,
      outflow: g.outflow / 100,
      closing_balance: g.closing / 100,
      min: { balance: g.min.balance / 100, date: g.min.date },
      max: { balance: g.max.balance / 100, date: g.max.date },
    }),
  );

  const notes: string[] = [];
  if (estimou) notes.push(NOTA_ESTIMATIVA);
  if (contasNoTeto) notes.push(NOTA_TETO_DE_CONTAS);
  if (atrasados.count > 0) notes.push(NOTA_ATRASADOS);
  const semVenc = await contasSemVencimento(db, ator, undefined, TETO_DE_CONTAS_A_PAGAR, recorte ? escopo : undefined);
  if (!semVenc.ok) return semVenc;
  if (semVenc.data.nota) notes.push(semVenc.data.nota);

  return ok({
    today: hojeTxt,
    from: de,
    to: ate,
    group_by: agrupar,
    company_id: typeof input.company_id === "string" && input.company_id.trim() ? input.company_id.trim() : null,
    opening_balance: aberturaDoPeriodo / 100,
    closing_balance: fechamentos[total - 1] / 100,
    days,
    groups,
    critical_dates: days.filter((d) => d.closing_balance < 0).map((d) => ({ date: d.date, closing_balance: d.closing_balance })),
    without_due: semVenc.data.view,
    overdue: { receivables: atrasados.receivables / 100, payables: atrasados.payables / 100, count: atrasados.count },
    notes,
  });
}

/**
 * (C42: o recorrente a receber segue a mesma regra e volta com `receber: true`, para entrar como entrada.)
 * A despesa fixa ainda sem conta nos meses seguintes (a manual cujo lote de 12 meses acabou, a automática que ainda
 * não nasceu): entra como estimativa no dia do vencimento, com as partes do modelo nos critérios manuais e com a
 * base de agora nos automáticos. O mês que já nasceu (tem ocorrência que a troca de critério não cancelou) entra
 * pela lista de contas, não aqui.
 * Devolve as estimativas maiores que zero, uma por modelo e mês, com o dia e o valor em centavos.
 */
async function estimarFixas(
  db: TenantPrismaClient,
  ctx: {
    lojaId: string | undefined;
    visiveis: Set<string> | null;
    hoje: Date;
    ultimoDia: string;
  },
): Promise<{ dia: string; amount: number; receber: boolean }[]> {
  const modelos = await db.fixedExpenseTemplate.findMany({
    where: { ended_at: null },
    select: {
      id: true,
      kind: true,
      due_day: true,
      amount: true,
      split_kind: true,
      starts_on: true,
      splits: { select: { establishment_id: true, value: true }, orderBy: { id: "asc" } },
      amount_changes: { select: { amount: true, effective_from: true } },
    },
  });
  if (modelos.length === 0) return [];
  const lojas = await db.establishment.findMany({
    where: { archived_at: null },
    select: { id: true, name: true, area_m2: true, employees_count: true },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
  if (lojas.length === 0) return [];

  const mesDeHoje = mesDaData(ctx.hoje);
  const mesFinal = mesDaData(new Date(`${ctx.ultimoDia}T00:00:00Z`));
  const meses: MesCivil[] = [];
  for (let m = mesDeHoje; compararMeses(m, mesFinal) <= 0; m = somarMeses(m, 1)) meses.push(m);

  const feitas = await db.fixedExpenseOccurrence.findMany({
    where: { template_id: { in: modelos.map((m) => m.id) }, period: { in: meses.map(primeiroDia) } },
    select: { template_id: true, period: true, financial_entry: { select: { status: true, notes: true } } },
  });
  // O mês nasceu quando existe ocorrência dele que não foi cancelada pela troca de manual para automático: a mesma
  // regra do gatilho (`garantirOcorrenciasDoMes`). Nascido, a conta real já está na lista e nada é estimado.
  const nasceu = new Set(
    feitas
      .filter((o) => !(o.financial_entry.status === "cancelled" && (o.financial_entry.notes ?? "").includes(NOTA_VIROU_AUTOMATICO)))
      .map((o) => `${o.template_id}|${textoDoMes(mesDaData(o.period))}`),
  );

  // A base de hoje, uma vez por critério: a estimativa de todos os meses usa a mesma.
  const basesPorCriterio = new Map<string, Awaited<ReturnType<typeof basesDasLojas>>>();
  const basesDe = async (kind: (typeof CRITERIOS_AUTOMATICOS)[number]) => {
    const guardada = basesPorCriterio.get(kind);
    if (guardada) return guardada;
    const b = await basesDasLojas(db, kind, lojas, mesDeHoje);
    basesPorCriterio.set(kind, b);
    return b;
  };

  const hojeTxt = dia(ctx.hoje);
  const estimativas: { dia: string; amount: number; receber: boolean }[] = [];
  for (const modelo of modelos) {
    const kind = modelo.split_kind;
    for (const mes of meses) {
      if (compararMeses(mes, mesDaData(modelo.starts_on)) < 0) continue;
      const vencimento = dia(diaDoMes(mes, modelo.due_day));
      if (vencimento < hojeTxt) continue;
      if (vencimento > ctx.ultimoDia) continue;
      if (nasceu.has(`${modelo.id}|${textoDoMes(mes)}`)) continue;
      const daLoja = (id: string) => (ctx.lojaId ? id === ctx.lojaId : !ctx.visiveis || ctx.visiveis.has(id));
      let soma = 0;
      if (ehCriterioAutomatico(kind)) {
        const bases = await basesDe(kind);
        const { partes } = partesAutomaticas(centavos(valorVigente(decToNum(modelo.amount) ?? 0, modelo.amount_changes, mes)), bases.pesos);
        lojas.forEach((l, k) => {
          if (daLoja(l.id)) soma += partes[k];
        });
      } else if (kind === "percentual" || kind === "valor") {
        const base = decToNum(modelo.amount) ?? 0;
        const partes = partesManuaisComValor(
          kind,
          base,
          valorVigente(base, modelo.amount_changes, mes),
          modelo.splits.map((sp) => ({ establishment_id: sp.establishment_id, value: decToNum(sp.value) ?? 0 })),
        );
        for (const [id, parte] of partes) if (daLoja(id)) soma += parte;
      }
      if (soma <= 0) continue;
      estimativas.push({ dia: vencimento, amount: soma, receber: modelo.kind === "receber" });
    }
  }
  return estimativas;
}
