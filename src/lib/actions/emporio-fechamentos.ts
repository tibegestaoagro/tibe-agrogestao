import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir, papelDoEmporio, podeFechamento, type PermissaoFechamento } from "@/lib/emporio/papel";
import { isSerializableConflict, runSerializableTenantTransaction } from "@/lib/financial";
import { inicioDoMesInstante, lerMes, mesAtualEmBrasilia, primeiroDia, somarMeses, textoDoMes, type MesCivil } from "@/lib/emporio/mes";
import { apurarLoja, montarQuadro, semMovimento, type ApuracaoDaLoja, type ApuradaDaLoja } from "@/lib/actions/emporio-resultado";
import { fatosParaORetrato, type DreDoRetrato } from "@/lib/actions/emporio-dre";
import { mesPorExtenso, RETRATO_PENDENTE } from "@/lib/emporio/fechamento";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { lerExtratoAction } from "@/lib/actions/emporio-financeiro";
import { listarSaldosInformadosAction } from "@/lib/actions/emporio-conciliacao";
import type { Ator } from "@/lib/actions/emporio-catalogo";

/**
 * Meu Empório, Entrega 6a (C106, C110, C111): fechar e reabrir o financeiro de um mês, por empresa. O retrato que
 * o fechamento grava é um relatório congelado (§6.7), não um saldo: o saldo continua sendo a soma das movimentações.
 * A guarda que recusa a escrita em mês fechado está em `src/lib/emporio/fechamento.ts`.
 */

const MAXIMO_DO_MOTIVO = 300;
const TRES_HORAS_MS = 3 * 3_600_000;
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const ABERTOS = ["recebido", "depositado", "reapresentado"] as const;

export type LugarDoRetrato = {
  kind: "conta" | "gaveta" | "gerencia";
  id: string;
  name: string;
  opening_balance: number;
  inflow: number;
  outflow: number;
  closing_balance: number;
};

export type RetratoDoFechamento = {
  month: string;
  company: { id: string; name: string };
  summary: { places: LugarDoRetrato[] };
  pendencias: {
    unreconciled: { count: number; total: number };
    balance_checks: { bank_account_id: string; bank_account_name: string; balance_on: string; bank_balance: number; system_balance: number; difference: number }[];
    checks_not_cleared: { count: number; total: number };
    cards_to_credit: { count: number; total: number };
  };
};

export type FechamentoView = {
  id: string;
  company_id: string;
  company_name: string;
  month: string;
  kind: "financeiro" | "economico";
  /** Vigente (não reaberto). */
  active: boolean;
  closed_at: string;
  closed_by: string | null;
  reopened_at: string | null;
  reopened_by: string | null;
  reopen_reason: string | null;
  snapshot: unknown;
};

const chaveDe = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

async function exigirFechamento(db: TenantPrismaClient, ator: Ator, qual: PermissaoFechamento, oQue: string) {
  const c = await papelDoEmporio(db, ator);
  const u = await db.user.findFirst({ where: { id: ator.id }, select: { emporio_close_denied: true } });
  if (c.papel && podeFechamento(c.papel, u?.emporio_close_denied ?? [], qual)) return null;
  return fail("FORBIDDEN", `Você não tem permissão para ${oQue}. Peça ao dono.`, 403);
}

async function acharEmpresa(db: TenantPrismaClient, companyId: unknown): Promise<ActionResult<{ id: string; name: string }>> {
  const id = typeof companyId === "string" ? companyId.trim() : "";
  if (!id) return fail("VALIDATION_ERROR", "Escolha a empresa.", 422, "company_id");
  const e = await db.emporioCompany.findFirst({ where: { id }, select: { id: true, name: true } });
  return e ? ok(e) : fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
}

function lerMesDeFechar(month: unknown): ActionResult<MesCivil> {
  const m = lerMes(month);
  if (!m) return fail("VALIDATION_ERROR", "Informe o mês no formato AAAA-MM.", 422, "month");
  return ok(m);
}

/** C110 e Q587: o resumo por conta, gaveta e gerência da empresa, nessa ordem, e as pendências, calculados pelas leituras do extrato da 4a. */
async function montarRetrato(
  db: TenantPrismaClient,
  ator: Ator,
  empresa: { id: string; name: string },
  mes: MesCivil,
): Promise<ActionResult<RetratoDoFechamento>> {
  const mesTxt = textoDoMes(mes);
  const de = new Date(Date.UTC(mes.ano, mes.mes - 1, 1));
  const ate = new Date(Date.UTC(mes.ano, mes.mes, 0));
  const deIso = de.toISOString().slice(0, 10);
  const ateIso = ate.toISOString().slice(0, 10);
  const fimDoMes = new Date(Date.UTC(mes.ano, mes.mes, 1) + TRES_HORAS_MS);

  const [contas, lojas] = await Promise.all([
    db.bankAccount.findMany({ where: { company_id: empresa.id }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.establishment.findMany({ where: { company_id: empresa.id }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const places: LugarDoRetrato[] = [];
  let semCarimbo = { count: 0, total: 0 };
  const saldos: RetratoDoFechamento["pendencias"]["balance_checks"] = [];

  const somar = (linhas: { direction: "entrada" | "saida"; amount: number }[]) => {
    let entrada = 0;
    let saida = 0;
    for (const l of linhas) {
      if (l.direction === "entrada") entrada += centavos(l.amount);
      else saida += centavos(l.amount);
    }
    return { entrada: entrada / 100, saida: saida / 100 };
  };

  for (const conta of contas) {
    const r = await lerExtratoAction(db, ator, { lugar: { kind: "conta", id: conta.id }, de, ate, company_id: empresa.id });
    if (!r.ok) return r;
    const { entrada, saida } = somar(r.data.lines);
    if (r.data.opening_balance !== 0 || r.data.closing_balance !== 0 || r.data.lines.length > 0) {
      places.push({ kind: "conta", id: conta.id, name: conta.name, opening_balance: r.data.opening_balance, inflow: entrada, outflow: saida, closing_balance: r.data.closing_balance });
    }
    semCarimbo = { count: semCarimbo.count + r.data.unreconciled_count, total: (centavos(semCarimbo.total) + centavos(r.data.unreconciled_total)) / 100 };
    const s = await listarSaldosInformadosAction(db, ator, conta.id, { de: deIso, ate: ateIso });
    if (!s.ok) return s;
    const ultimo = s.data.checks[0];
    if (ultimo) {
      saldos.push({
        bank_account_id: conta.id,
        bank_account_name: conta.name,
        balance_on: ultimo.balance_on,
        bank_balance: ultimo.bank_balance,
        system_balance: ultimo.system_balance,
        difference: ultimo.difference,
      });
    }
  }
  // Todas as gavetas antes de todas as gerências (Q587).
  for (const kind of ["gaveta", "gerencia"] as const) {
    for (const loja of lojas) {
      const r = await lerExtratoAction(db, ator, { lugar: { kind, id: loja.id }, de, ate, company_id: empresa.id });
      if (!r.ok) return r;
      if (r.data.opening_balance === 0 && r.data.closing_balance === 0 && r.data.lines.length === 0) continue;
      const { entrada, saida } = somar(r.data.lines);
      places.push({ kind, id: loja.id, name: loja.name, opening_balance: r.data.opening_balance, inflow: entrada, outflow: saida, closing_balance: r.data.closing_balance });
    }
  }

  const [cheques, cartoes] = await Promise.all([
    db.emporioCheck.aggregate({
      where: { establishment: { company_id: empresa.id }, status: { in: [...ABERTOS] }, created_at: { lt: fimDoMes } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    db.cardReceivable.aggregate({
      where: { bank_account: { company_id: empresa.id }, canceled_at: null, reconciled_at: null, effective_on: { gte: de, lte: ate } },
      _count: { _all: true },
      _sum: { effective_net: true },
    }),
  ]);

  return ok({
    month: mesTxt,
    company: empresa,
    summary: { places },
    pendencias: {
      unreconciled: semCarimbo,
      balance_checks: saldos,
      checks_not_cleared: { count: cheques._count._all, total: decToNum(cheques._sum.amount) ?? 0 },
      cards_to_credit: { count: cartoes._count._all, total: decToNum(cartoes._sum.effective_net) ?? 0 },
    },
  });
}

/** C111: o retrato do mês, calculado agora e sem gravar. Dono e Financeiro. */
export async function lerPreviaDoFechamentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id: string; month: string },
): Promise<ActionResult<RetratoDoFechamento>> {
  const neg = await exigir(db, ator, "acordo", "ver a prévia do fechamento");
  if (neg) return neg;
  const empresa = await acharEmpresa(db, input?.company_id);
  if (!empresa.ok) return empresa;
  const mes = lerMesDeFechar(input?.month);
  if (!mes.ok) return mes;
  return montarRetrato(db, ator, empresa.data, mes.data);
}

type ResumoDoResultado = { sales: number; margin: number; fixed_expenses: number; losses: number; result: number };

/** C115: o retrato do fechamento econômico. Só o quadro congela (Q432): produtos e margem negativa seguem calculados na hora. */
export type RetratoEconomico = {
  month: string;
  company: { id: string; name: string };
  formato: 1;
  /** Entrega 7a (C125): os fatos da DRE de competência, congelados. Retrato sem `dre` é de antes da DRE. */
  dre: DreDoRetrato;
  lojas: { establishment_id: string; name: string; apuracao: ApuracaoDaLoja }[];
  resumo: { lojas: (ResumoDoResultado & { establishment_id: string; name: string })[]; total: ResumoDoResultado };
  pendencias: {
    a_classificar: { count: number; total: number };
    fixas_nao_pagas: number;
    itens_estimados: number;
    perdas_sem_custo: number;
  };
  generated_at: string;
  operation_key?: string;
};

/** O retrato do resultado do mês: a apuração de cada loja da empresa (arquivada só com movimento, Q684), o resumo e as pendências. */
async function montarRetratoEconomico(
  db: TenantPrismaClient,
  empresa: { id: string; name: string },
  mes: MesCivil,
): Promise<ActionResult<RetratoEconomico>> {
  const janela = { de: inicioDoMesInstante(mes), ate: inicioDoMesInstante(somarMeses(mes, 1)) };
  const lojas = await db.establishment.findMany({
    where: { company_id: empresa.id },
    select: { id: true, name: true, archived_at: true },
    orderBy: { name: "asc" },
  });
  const apuradas: ApuradaDaLoja[] = [];
  for (const loja of lojas) {
    const apuracao = await apurarLoja(db, loja.id, mes, janela, { comUltimos30: true });
    if (!loja.archived_at || !semMovimento(apuracao)) apuradas.push({ loja, apuracao });
  }

  const resumoDe = async (a: typeof apuradas): Promise<ResumoDoResultado> => {
    const q = await montarQuadro(a, { todas: false, mes, janela }, db);
    return { sales: q.sales, margin: q.margin, fixed_expenses: q.fixed_expenses, losses: q.losses, result: q.result };
  };
  const resumoLojas: RetratoEconomico["resumo"]["lojas"] = [];
  for (const a of apuradas) resumoLojas.push({ establishment_id: a.loja.id, name: a.loja.name, ...(await resumoDe([a])) });

  const centro = await db.emporioCostCenter.findFirst({ where: { system_key: "a_classificar" }, select: { id: true } });
  const aClassificar = centro
    ? await db.financialEntry.findMany({
        where: {
          related_module: "emporio",
          entry_type: "expense",
          status: { not: "cancelled" },
          emporio_cost_center_id: centro.id,
          due_date: { gte: primeiroDia(mes), lt: primeiroDia(somarMeses(mes, 1)) },
          OR: [{ establishment: { company_id: empresa.id } }, { establishment_id: null, emporio_company_id: empresa.id }],
        },
        select: { amount: true },
      })
    : [];
  const somaDe = (f: (a: ApuracaoDaLoja) => number) => apuradas.reduce((s, a) => s + f(a.apuracao), 0);

  return ok({
    month: textoDoMes(mes),
    company: empresa,
    formato: 1,
    // A DRE grava todas as lojas da empresa; o quadro, as ativas e as arquivadas com movimento (Q684).
    dre: await fatosParaORetrato(db, empresa.id, await db.establishment.findMany({ where: { company_id: empresa.id }, select: { id: true }, orderBy: { name: "asc" } }), mes),
    lojas: apuradas.map((a) => ({ establishment_id: a.loja.id, name: a.loja.name, apuracao: a.apuracao })),
    resumo: { lojas: resumoLojas, total: apuradas.length === 0 ? { sales: 0, margin: 0, fixed_expenses: 0, losses: 0, result: 0 } : await resumoDe(apuradas) },
    pendencias: {
      a_classificar: { count: aClassificar.length, total: aClassificar.reduce((s, e) => s + centavos(decToNum(e.amount) ?? 0), 0) / 100 },
      fixas_nao_pagas: somaDe((a) => a.fixasNaoPagas),
      itens_estimados: somaDe((a) => a.itensEstimados),
      perdas_sem_custo: somaDe((a) => a.perdaSemCusto),
    },
    generated_at: new Date().toISOString(),
  });
}

/** C116: o retrato do resultado do mês, calculado agora e sem gravar. Dono e Financeiro. */
export async function lerPreviaDoFechamentoEconomicoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id: string; month: string },
): Promise<ActionResult<RetratoEconomico>> {
  const neg = await exigir(db, ator, "acordo", "ver a prévia do fechamento");
  if (neg) return neg;
  const empresa = await acharEmpresa(db, input?.company_id);
  if (!empresa.ok) return empresa;
  const mes = lerMesDeFechar(input?.month);
  if (!mes.ok) return mes;
  return montarRetratoEconomico(db, empresa.data, mes.data);
}

const MOTIVO_DO_RETRATO_QUE_FALHOU = "retrato falhou";
const MOTIVO_DO_RETRATO_ABANDONADO = "o retrato não terminou";
const RETRATO_ABANDONADO_MS = 2 * 60_000;

export type FecharMesInput = { company_id: string; month: string; operation_key?: string };
export type FecharMesResultado = { id: string; company_id: string; month: string; kind: "financeiro" | "economico"; closed_at: string; replayed: boolean };

/** O que difere entre fechar o financeiro e fechar o resultado: o resto (mês, chave, vigência, transação) é igual. */
type TipoDeFechar = {
  kind: "financeiro" | "economico";
  permissao: PermissaoFechamento;
  oQue: string;
  jaFechado: string;
  historico: string;
  retrato: (db: TenantPrismaClient, ator: Ator, empresa: { id: string; name: string }, mes: MesCivil) => Promise<ActionResult<object>>;
};

const FECHAR_FINANCEIRO: TipoDeFechar = {
  kind: "financeiro",
  permissao: "fechar_financeiro",
  oQue: "fechar o financeiro do mês",
  jaFechado: "O financeiro desse mês já está fechado para essa empresa.",
  historico: "o financeiro",
  retrato: (db, ator, empresa, mes) => montarRetrato(db, ator, empresa, mes),
};

const FECHAR_ECONOMICO: TipoDeFechar = {
  kind: "economico",
  permissao: "fechar_economico",
  oQue: "fechar o resultado do mês",
  jaFechado: "O resultado desse mês já está fechado para essa empresa.",
  historico: "o resultado",
  retrato: (db, _ator, empresa, mes) => montarRetratoEconomico(db, empresa, mes),
};

export function fecharMesFinanceiroAction(db: TenantPrismaClient, ator: Ator, input: FecharMesInput): Promise<ActionResult<FecharMesResultado>> {
  return fecharMes(db, ator, input, FECHAR_FINANCEIRO);
}

/** C116: o fechamento do resultado do mês (Entrega 6b), pela permissão `fechar_economico`. */
export function fecharMesEconomicoAction(db: TenantPrismaClient, ator: Ator, input: FecharMesInput): Promise<ActionResult<FecharMesResultado>> {
  return fecharMes(db, ator, input, FECHAR_ECONOMICO);
}

async function fecharMes(
  db: TenantPrismaClient,
  ator: Ator,
  input: FecharMesInput,
  tipo: TipoDeFechar,
): Promise<ActionResult<FecharMesResultado>> {
  const JA_FECHADO = () => fail("JA_FECHADO", tipo.jaFechado, 409, "month");
  const neg = await exigirFechamento(db, ator, tipo.permissao, tipo.oQue);
  if (neg) return neg;
  const empresa = await acharEmpresa(db, input?.company_id);
  if (!empresa.ok) return empresa;
  const mesLido = lerMesDeFechar(input?.month);
  if (!mesLido.ok) return mesLido;
  const mes = textoDoMes(mesLido.data);
  if (mes >= textoDoMes(mesAtualEmBrasilia())) {
    return fail("MES_NAO_TERMINOU", "Só se fecha um mês que já terminou. Escolha um mês anterior ao atual.", 422, "month");
  }
  const chave = chaveDe(input?.operation_key);

  let emAndamento = false;
  const repetida = async (q: Pick<TenantPrismaClient, "emporioPeriodClose">): Promise<ActionResult<FecharMesResultado> | null> => {
    if (!chave) return null;
    const l = await q.emporioPeriodClose.findFirst({ where: { snapshot: { path: ["operation_key"], equals: chave } } });
    if (!l) return null;
    if (l.company_id !== empresa.data.id || l.month !== mes || l.kind !== tipo.kind) {
      return fail("CONFLICT", "Essa chave de operação já foi usada em outra operação.", 409, "operation_key");
    }
    if (l.reopened_at) {
      return fail("CONFLICT", "Esse fechamento já foi reaberto. Abra o painel de novo para fechar o mês.", 409, "operation_key");
    }
    // C150: com o retrato pendente o fechamento pode ainda ser desfeito; dizer "fechado" aqui seria prometer o que talvez não fique.
    if ((l.snapshot as Record<string, unknown> | null)?.[RETRATO_PENDENTE] === true) {
      emAndamento = true;
      return fail("CONFLICT", "O fechamento deste mês ainda está em andamento. Tente de novo em instantes.", 409, "operation_key");
    }
    return ok({ id: l.id, company_id: l.company_id, month: l.month, kind: tipo.kind, closed_at: l.closed_at.toISOString(), replayed: true });
  };
  const vigenteDe = (q: Pick<TenantPrismaClient, "emporioPeriodClose">) =>
    q.emporioPeriodClose.findFirst({ where: { company_id: empresa.data.id, month: mes, kind: tipo.kind, reopened_at: null }, select: { id: true, snapshot: true } });
  const retratoPendente = (snapshot: unknown) => (snapshot as Record<string, unknown> | null)?.[RETRATO_PENDENTE] === true;
  const EM_ANDAMENTO = () => fail("CONFLICT", "O fechamento deste mês ainda está em andamento. Tente de novo em instantes.", 409, "month");

  const reabrirRetratoAbandonado = async () => {
    const limite = new Date(Date.now() - RETRATO_ABANDONADO_MS);
    const abandonadas = await db.emporioPeriodClose.findMany({
      where: {
        company_id: empresa.data.id,
        month: mes,
        kind: tipo.kind,
        reopened_at: null,
        closed_at: { lt: limite },
        snapshot: { path: [RETRATO_PENDENTE], equals: true },
      },
      select: { id: true },
    });
    for (const a of abandonadas) {
      try {
        await runSerializableTenantTransaction(db, async (tx) => {
          const r = await tx.emporioPeriodClose.updateMany({
            where: { id: a.id, reopened_at: null, snapshot: { path: [RETRATO_PENDENTE], equals: true } },
            data: { reopened_at: new Date(), reopened_by_user_id: ator.id, reopen_reason: MOTIVO_DO_RETRATO_ABANDONADO, snapshot: { retrato_abandonado: true } },
          });
          if (r.count === 0) return;
          await registrarNoHistorico(tx, ator, {
            action: "fechamento.reabrir",
            target_type: "fechamento",
            target_id: a.id,
            summary: `Reabriu o fechamento ${tipo.historico} de ${mesPorExtenso(mes)} da empresa ${empresa.data.name}: ${MOTIVO_DO_RETRATO_ABANDONADO}`,
            changes: [{ campo: "Motivo", antes: null, depois: MOTIVO_DO_RETRATO_ABANDONADO }],
          });
        });
      } catch (e) {
        // Outro pedido reabriu a mesma linha ao mesmo tempo: o que importa é ela não estar mais vigente, o que o seguinte confere.
        if (!isSerializableConflict(e)) throw e;
      }
    }
  };

  const esperarVigente = async () => {
    let v = await vigenteDe(db);
    for (let tentativa = 0; v && retratoPendente(v.snapshot) && tentativa < 30; tentativa++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      v = await vigenteDe(db);
    }
    return v;
  };

  // O clique duplo com a mesma chave espera o primeiro terminar (alguns segundos) em vez de ouvir "em andamento".
  const repetidaEsperando = async (primeira: ActionResult<FecharMesResultado> | null) => {
    let r = primeira;
    for (let tentativa = 0; r && emAndamento && tentativa < 30; tentativa++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      emAndamento = false;
      r = await repetida(db);
    }
    return r;
  };
  // Um retrato pendente há mais de 2 minutos é de um processo que morreu no meio: a linha é reaberta e o mês fecha de novo.
  await reabrirRetratoAbandonado();
  const antes = await repetidaEsperando(await repetida(db));
  if (antes) return antes;
  // Sem chave (ou com a chave de outra linha), o vigente com retrato pendente também espera, como a repetição com chave.
  const vigente = await esperarVigente();
  if (vigente) return retratoPendente(vigente.snapshot) ? EM_ANDAMENTO() : JA_FECHADO();

  // C150: o fechamento é gravado PRIMEIRO, com um retrato pendente (a partir daí a guarda recusa escrita nova no mês), e o
  // retrato é calculado e gravado depois. Uma escrita que passou pela guarda antes do fechamento já está no banco e entra
  // no retrato; uma depois dele é recusada. Enquanto o retrato é pendente, as leituras do mês usam os dados vivos.
  let gravado: ActionResult<FecharMesResultado>;
  try {
    gravado = await runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<FecharMesResultado>> => {
      const igual = await repetida(tx as unknown as TenantPrismaClient);
      if (igual) return igual;
      if (await vigenteDe(tx as unknown as TenantPrismaClient)) return JA_FECHADO();
      const linha = await tx.emporioPeriodClose.create({
        data: scoped({
          company_id: empresa.data.id,
          month: mes,
          kind: tipo.kind,
          closed_at: new Date(),
          closed_by_user_id: ator.id,
          snapshot: { [RETRATO_PENDENTE]: true, ...(chave ? { operation_key: chave } : {}) } as unknown as Prisma.InputJsonValue,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "fechamento.fechar",
        target_type: "fechamento",
        target_id: linha.id,
        summary: `Fechou ${tipo.historico} de ${mesPorExtenso(mes)} da empresa ${empresa.data.name}.`,
        changes: [
          { campo: "Empresa", antes: null, depois: empresa.data.name },
          { campo: "Mês", antes: null, depois: mes },
          { campo: "Tipo", antes: null, depois: tipo.kind },
        ],
      });
      return ok({ id: linha.id, company_id: linha.company_id, month: linha.month, kind: tipo.kind, closed_at: linha.closed_at.toISOString(), replayed: false });
    });
  } catch (e) {
    if (isSerializableConflict(e)) return fail("CONFLICT", "Outro fechamento estava em andamento. Tente de novo.", 409);
    throw e;
  }
  // A chave repetida em paralelo achou o fechamento do outro pedido ainda pendente dentro da transação: espera como acima.
  if (!gravado.ok && emAndamento) return (await repetidaEsperando(gravado)) ?? gravado;
  if (!gravado.ok || gravado.data.replayed) return gravado;

  const idDoFechamento = gravado.data.id;
  /** Reabre a linha pendente (só se ninguém a reabriu antes). Devolve a recusa a mostrar se NÃO conseguiu desfazer. */
  const desfazer = async (): Promise<ActionResult<never> | null> => {
    try {
      await runSerializableTenantTransaction(db, async (tx) => {
        const r = await tx.emporioPeriodClose.updateMany({
          where: { id: idDoFechamento, reopened_at: null },
          data: { reopened_at: new Date(), reopened_by_user_id: ator.id, reopen_reason: MOTIVO_DO_RETRATO_QUE_FALHOU, snapshot: { retrato_falhou: true } },
        });
        if (r.count === 0) return;
        await registrarNoHistorico(tx, ator, {
          action: "fechamento.reabrir",
          target_type: "fechamento",
          target_id: idDoFechamento,
          summary: `Desfez o fechamento ${tipo.historico} de ${mesPorExtenso(mes)} da empresa ${empresa.data.name}: ${MOTIVO_DO_RETRATO_QUE_FALHOU}`,
          changes: [{ campo: "Motivo", antes: null, depois: MOTIVO_DO_RETRATO_QUE_FALHOU }],
        });
      });
      return null;
    } catch (e) {
      console.error("fecharMes: o fechamento sem retrato não pôde ser desfeito", e);
      // Melhor esforço: o Histórico guarda que o mês ficou fechado sem retrato, para alguém reabrir.
      await runSerializableTenantTransaction(db, (tx) =>
        registrarNoHistorico(tx, ator, {
          action: "fechamento.desfazer_falhou",
          target_type: "fechamento",
          target_id: idDoFechamento,
          summary: `O retrato de ${mesPorExtenso(mes)} da empresa ${empresa.data.name} falhou e o fechamento ${tipo.historico} não pôde ser desfeito: reabra o mês e feche de novo.`,
          changes: [{ campo: "Motivo", antes: null, depois: MOTIVO_DO_RETRATO_QUE_FALHOU }],
        }),
      ).catch(() => undefined);
      return fail("RETRATO_FALHOU", "O retrato do mês falhou e o fechamento não pôde ser desfeito: reabra o mês e feche de novo.", 500, "month");
    }
  };

  try {
    const retrato = await tipo.retrato(db, ator, empresa.data, mesLido.data);
    if (!retrato.ok) return (await desfazer()) ?? retrato;
    const snapshot = { ...retrato.data, generated_at: new Date().toISOString(), ...(chave ? { operation_key: chave } : {}) };
    const gravou = await db.emporioPeriodClose.updateMany({
      where: { id: idDoFechamento, reopened_at: null },
      data: { snapshot: snapshot as unknown as Prisma.InputJsonValue },
    });
    if (gravou.count === 0) return fail("CONFLICT", "O fechamento foi reaberto enquanto o retrato era calculado. Feche o mês de novo.", 409, "month");
  } catch (e) {
    const naoDesfez = await desfazer();
    if (naoDesfez) {
      console.error("fecharMes: o retrato falhou (exceção original)", e);
      return naoDesfez;
    }
    throw e;
  }
  return gravado;
}

export type ReabrirMesInput = { close_id: string; reason: string; operation_key?: string };
export type ReabrirMesResultado = { id: string; company_id: string; month: string; kind: "financeiro" | "economico"; reopened_at: string; replayed: boolean };

/** Serve aos dois tipos de fechamento (financeiro e econômico): o tipo vem da linha, e a permissão acompanha. */
export async function reabrirMesFinanceiroAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: ReabrirMesInput,
): Promise<ActionResult<ReabrirMesResultado>> {
  const neg = await exigir(db, ator, "acordo", "reabrir um mês");
  if (neg) return neg;
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!motivo) return fail("REASON_REQUIRED", "Diga o motivo de reabrir o mês.", 422, "reason");
  if (motivo.length > MAXIMO_DO_MOTIVO) return fail("VALIDATION_ERROR", `O motivo deve ter até ${MAXIMO_DO_MOTIVO} caracteres.`, 422, "reason");
  const id = typeof input?.close_id === "string" ? input.close_id.trim() : "";
  const alvo = id ? await db.emporioPeriodClose.findFirst({ where: { id }, include: { company: { select: { name: true } } } }) : null;
  if (!alvo) return fail("NOT_FOUND", "Fechamento não encontrado.", 404, "close_id");
  const negKind = await exigirFechamento(
    db,
    ator,
    alvo.kind === "financeiro" ? "reabrir_financeiro" : "reabrir_economico",
    alvo.kind === "financeiro" ? "reabrir o financeiro do mês" : "reabrir o resultado do mês",
  );
  if (negKind) return negKind;
  const chave = chaveDe(input?.operation_key);

  try {
    return await runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<ReabrirMesResultado>> => {
      const atual = await tx.emporioPeriodClose.findFirst({ where: { id: alvo.id } });
      if (!atual) return fail("NOT_FOUND", "Fechamento não encontrado.", 404, "close_id");
      const snap = (atual.snapshot ?? {}) as Record<string, unknown>;
      if (atual.reopened_at) {
        if (chave && snap.reopen_operation_key === chave) {
          return ok({ id: atual.id, company_id: atual.company_id, month: atual.month, kind: atual.kind, reopened_at: atual.reopened_at.toISOString(), replayed: true });
        }
        return fail("JA_REABERTO", "Esse mês já foi reaberto.", 409, "close_id");
      }
      const agora = new Date();
      await tx.emporioPeriodClose.update({
        where: { id: atual.id },
        data: {
          reopened_at: agora,
          reopened_by_user_id: ator.id,
          reopen_reason: motivo,
          ...(chave ? { snapshot: { ...snap, reopen_operation_key: chave } as unknown as Prisma.InputJsonValue } : {}),
        },
      });
      await registrarNoHistorico(tx, ator, {
        action: "fechamento.reabrir",
        target_type: "fechamento",
        target_id: atual.id,
        summary: `Reabriu o ${atual.kind === "financeiro" ? "financeiro" : "resultado"} de ${mesPorExtenso(atual.month)} da empresa ${alvo.company.name}: ${motivo}`,
        changes: [
          { campo: "Empresa", antes: null, depois: alvo.company.name },
          { campo: "Mês", antes: null, depois: atual.month },
          { campo: "Tipo", antes: null, depois: atual.kind },
          { campo: "Motivo", antes: null, depois: motivo },
        ],
      });
      return ok({ id: atual.id, company_id: atual.company_id, month: atual.month, kind: atual.kind, reopened_at: agora.toISOString(), replayed: false });
    });
  } catch (e) {
    if (isSerializableConflict(e)) return fail("CONFLICT", "Outra reabertura estava em andamento. Tente de novo.", 409);
    throw e;
  }
}

/** C111: os fechamentos (um por linha, vigentes e reabertos), do mais recente para o mais antigo. Dono e Financeiro. */
export async function listarFechamentosAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id?: string; year?: number } = {},
): Promise<ActionResult<FechamentoView[]>> {
  const neg = await exigir(db, ator, "acordo", "ver os fechamentos");
  if (neg) return neg;
  let companyId: string | undefined;
  if (input?.company_id !== undefined && input.company_id !== "") {
    const e = await acharEmpresa(db, input.company_id);
    if (!e.ok) return e;
    companyId = e.data.id;
  }
  const ano = input?.year;
  if (ano !== undefined && (!Number.isInteger(ano) || ano < 2000 || ano > 2200)) {
    return fail("VALIDATION_ERROR", "Informe um ano válido.", 422, "year");
  }
  const linhas = await db.emporioPeriodClose.findMany({
    where: { ...(companyId ? { company_id: companyId } : {}), ...(ano !== undefined ? { month: { startsWith: `${ano}-` } } : {}) },
    include: { company: { select: { name: true } } },
    orderBy: [{ month: "desc" }, { closed_at: "desc" }],
  });
  const idsUsuarios = [...new Set(linhas.flatMap((l) => [l.closed_by_user_id, l.reopened_by_user_id]).filter((u): u is string => !!u))];
  const nomes = new Map(
    idsUsuarios.length ? (await db.user.findMany({ where: { id: { in: idsUsuarios } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]) : [],
  );
  return ok(
    linhas.map((l) => ({
      id: l.id,
      company_id: l.company_id,
      company_name: l.company.name,
      month: l.month,
      kind: l.kind,
      active: l.reopened_at === null,
      closed_at: l.closed_at.toISOString(),
      closed_by: l.closed_by_user_id ? (nomes.get(l.closed_by_user_id) ?? null) : null,
      reopened_at: isoOrNull(l.reopened_at),
      reopened_by: l.reopened_by_user_id ? (nomes.get(l.reopened_by_user_id) ?? null) : null,
      reopen_reason: l.reopen_reason,
      snapshot: l.snapshot,
    })),
  );
}
