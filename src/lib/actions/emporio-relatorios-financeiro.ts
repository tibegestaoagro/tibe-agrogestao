import type { TenantPrismaClient } from "@/lib/prisma";
import { contasSoDaLoja } from "@/lib/emporio/lojas-da-conta";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigir } from "@/lib/emporio/papel";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { fimDeHojeEmBrasilia } from "@/lib/emporio/data-da-baixa";
import { diasDeAtraso } from "@/lib/emporio/fiado";
import { faixaDeIdade, type FaixaDeIdade } from "@/lib/emporio/projecao";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { cruzarLojas, recorteDaEmpresa } from "@/lib/actions/emporio-empresas";
import { entradasAbertas } from "@/lib/actions/emporio-caixa";
import { CATEGORIA_RECEBER_AVULSA } from "@/lib/actions/emporio-receber";
import { agruparSemCadastro, lerPosicoes, ROTULO_ORIGEM } from "@/lib/actions/emporio-financeiro";
import { listarContasAPagarAction, TETO_DE_CONTAS_A_PAGAR } from "@/lib/actions/emporio-despesas";

/**
 * Meu Empório, financeiro das lojas, entrega 4: os três relatórios do dinheiro.
 *
 * Só leem, e só para quem lê o dinheiro (`dinheiro`), recortados pelas lojas do ator.
 */

const DIA_MS = 86_400_000;
const PERIODO_MAXIMO_DIAS = 366;
// São Paulo é UTC-3 fixo desde 2019 (o mesmo deslocamento do extrato).
const MEIA_NOITE_SP_EM_UTC_MS = 3 * 3_600_000;

const dia = (d: Date) => d.toISOString().slice(0, 10);
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const diaDeCalendario = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** A loja pedida (404 se não existe ou o ator não a vê) e o alcance de lojas do ator. */
async function alcance(
  db: TenantPrismaClient,
  ator: Ator,
  establishmentId: unknown,
): Promise<{ lojaId: string | undefined; visiveis: Set<string> | null } | ActionResult<never>> {
  const lojaId = typeof establishmentId === "string" && establishmentId ? establishmentId : undefined;
  const visiveis = await lojasDoAtor(db, ator);
  if (lojaId && ((visiveis && !visiveis.has(lojaId)) || !(await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } })))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  return { lojaId, visiveis };
}

/** Confere `de` e `ate`: datas válidas, na ordem, e no máximo 366 dias. Devolve o dia de calendário de cada um. */
function conferirPeriodo(input: { de: Date; ate: Date }): { de: Date; ate: Date } | ActionResult<never> {
  if (!dataValida(input?.de)) return fail("VALIDATION_ERROR", "Informe uma data inicial válida.", 422, "de");
  if (!dataValida(input?.ate)) return fail("VALIDATION_ERROR", "Informe uma data final válida.", 422, "ate");
  const de = diaDeCalendario(input.de);
  const ate = diaDeCalendario(input.ate);
  if (ate.getTime() < de.getTime()) return fail("VALIDATION_ERROR", "A data final não pode ser antes da inicial.", 422, "ate");
  if ((ate.getTime() - de.getTime()) / DIA_MS + 1 > PERIODO_MAXIMO_DIAS) {
    return fail("VALIDATION_ERROR", `O período é de até ${PERIODO_MAXIMO_DIAS} dias.`, 422, "ate");
  }
  return { de, ate };
}

const ehRecusa = (x: unknown): x is ActionResult<never> => typeof x === "object" && x !== null && "ok" in x;

// ---------------------------------------------------------------------------
// A receber por idade
// ---------------------------------------------------------------------------

export type LinhaDeIdadeView = Record<FaixaDeIdade, number> & { total: number };

export type AReceberPorIdadeView = {
  today: string;
  customers: ({
    /** Q685: nulo no devedor sem cadastro (só o nome digitado, sem telefone). */
    customer_id: string | null;
    customer_name: string;
    phone: string | null;
    /** Por faixa com saldo: a loja (ou lojas) e o vencimento mais antigo (AAAA-MM-DD). Alimenta a planilha. */
    bands: { band: FaixaDeIdade; total: number; oldest_due: string; stores: string[] }[];
  } & LinhaDeIdadeView)[];
  totals: LinhaDeIdadeView;
};

/** O fiado, as parcelas e o vencido sem cadastro em aberto, por devedor e faixa. É o retrato de hoje: não tem período. */
export async function lerAReceberPorIdadeAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { establishment_id?: string } = {},
): Promise<ActionResult<AReceberPorIdadeView>> {
  const neg = await exigir(db, ator, "dinheiro", "ver o a receber por idade");
  if (neg) return neg;
  const al = await alcance(db, ator, input?.establishment_id);
  if (ehRecusa(al)) return al;
  const { lojaId, visiveis } = al;

  const hoje = hojeEmBrasilia();
  const abertas = await entradasAbertas(db, {
    emporio_customer_id: { not: null },
    ...(lojaId ? { establishment_id: lojaId } : visiveis ? { establishment_id: { in: [...visiveis] } } : {}),
  });

  // Q685: sem cadastro entra só o que já venceu, um grupo por nome digitado.
  const semCadastro = agruparSemCadastro(
    (
      await entradasAbertas(db, {
        emporio_customer_id: null,
        category: CATEGORIA_RECEBER_AVULSA,
        ...(lojaId ? { establishment_id: lojaId } : visiveis ? { establishment_id: { in: [...visiveis] } } : {}),
      })
    ).filter((e) => diasDeAtraso(e.effective_due_date, hoje) > 0),
  );
  const nomeSemCadastro = new Map(semCadastro.map((g) => [g.chave, g.nome]));

  const vazia = () => ({ em_dia: 0, "1-15": 0, "16-30": 0, "30+": 0, total: 0 }) as Record<FaixaDeIdade, number> & { total: number };
  const porCliente = new Map<string, ReturnType<typeof vazia>>();
  const totais = vazia();
  const detalhe = new Map<string, { cent: number; oldest: string; lojas: Set<string> }>();
  // Q280/Q282: o boleto aberto é a receber pelo vencimento dele, ao lado do fiado (o lançamento da venda já está pago).
  const boletos = await db.emporioBoleto.findMany({
    where: { status: "aberto", ...(lojaId ? { establishment_id: lojaId } : visiveis ? { establishment_id: { in: [...visiveis] } } : {}) },
    select: { customer_id: true, establishment_id: true, due_on: true, amount: true },
  });
  const itens = [
    ...abertas.map((e) => ({ cliente: e.emporio_customer_id, vence: e.effective_due_date, cent: e.open_cent, loja: e.establishment_id })),
    ...boletos.map((b) => ({ cliente: b.customer_id as string | null, vence: b.due_on, cent: centavos(decToNum(b.amount) ?? 0), loja: b.establishment_id as string | null })),
    ...semCadastro.flatMap((g) => g.titulos.map((e) => ({ cliente: g.chave as string | null, vence: e.effective_due_date, cent: e.open_cent, loja: e.establishment_id }))),
  ];
  for (const e of itens) {
    if (!e.cliente || e.cent <= 0) continue;
    const faixa = faixaDeIdade(diasDeAtraso(e.vence, hoje));
    const chave = `${e.cliente}|${faixa}`;
    const d = detalhe.get(chave) ?? { cent: 0, oldest: dia(e.vence), lojas: new Set<string>() };
    d.cent += e.cent;
    if (dia(e.vence) < d.oldest) d.oldest = dia(e.vence);
    if (e.loja) d.lojas.add(e.loja);
    detalhe.set(chave, d);
    const linha = porCliente.get(e.cliente) ?? vazia();
    linha[faixa] += e.cent;
    linha.total += e.cent;
    porCliente.set(e.cliente, linha);
    totais[faixa] += e.cent;
    totais.total += e.cent;
  }

  const idsCadastrados = [...porCliente.keys()].filter((id) => !nomeSemCadastro.has(id));
  const clientes = idsCadastrados.length
    ? await db.emporioCustomer.findMany({ where: { id: { in: idsCadastrados } }, select: { id: true, name: true, phone: true } })
    : [];
  const dadosDe = new Map(clientes.map((c) => [c.id, c]));
  const lojaIds = [...new Set([...detalhe.values()].flatMap((d) => [...d.lojas]))];
  const lojas = lojaIds.length ? await db.establishment.findMany({ where: { id: { in: lojaIds } }, select: { id: true, name: true } }) : [];
  const nomeDaLoja = new Map(lojas.map((l) => [l.id, l.name]));
  const FAIXAS: FaixaDeIdade[] = ["em_dia", "1-15", "16-30", "30+"];
  const faixasDe = (clienteId: string): AReceberPorIdadeView["customers"][number]["bands"] =>
    FAIXAS.flatMap((band) => {
      const d = detalhe.get(`${clienteId}|${band}`);
      return d
        ? [{ band, total: d.cent / 100, oldest_due: d.oldest, stores: [...d.lojas].map((id) => nomeDaLoja.get(id) ?? "").filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR")) }]
        : [];
    });
  const reais = (l: ReturnType<typeof vazia>): LinhaDeIdadeView => ({
    em_dia: l.em_dia / 100,
    "1-15": l["1-15"] / 100,
    "16-30": l["16-30"] / 100,
    "30+": l["30+"] / 100,
    total: l.total / 100,
  });

  const customers = [...porCliente.entries()]
    .map(([id, l]) => ({
      customer_id: nomeSemCadastro.has(id) ? null : id,
      customer_name: nomeSemCadastro.get(id) ?? dadosDe.get(id)?.name ?? "",
      phone: dadosDe.get(id)?.phone ?? null,
      bands: faixasDe(id),
      ...reais(l),
    }))
    .sort((a, b) => b.total - a.total || a.customer_name.localeCompare(b.customer_name, "pt-BR"));
  return ok({ today: dia(hoje), customers, totals: reais(totais) });
}

// ---------------------------------------------------------------------------
// A pagar por vencimento
// ---------------------------------------------------------------------------

export type APagarPorVencimentoView = {
  de: string;
  ate: string;
  weeks: { de: string; ate: string; total: number; overdue: boolean; items: { name: string; total: number; overdue_total: number }[] }[];
  by_name: { name: string; total: number; overdue_total: number }[];
  overdue_total: number;
  total: number;
  /** As contas pendentes sem vencimento: ficam fora das semanas e dos totais acima. */
  without_due: SemVencimentoView;
  notes: string[];
};

export type SemVencimentoView = { count: number; total: number; entries: { entry_id: string; name: string; total: number }[] };

const NOTA_TETO_DE_CONTAS = "Mais de 5.000 contas pendentes: a soma considera as 5.000 primeiras.";

type APagarPorVencimentoInput = { establishment_id?: string; de: Date; ate: Date; teto?: number };
export type ContaPorVencimentoCsv = {
  entry_id: string;
  name: string;
  establishment_name: string | null;
  due_date: string | null;
  total: number;
  overdue: boolean;
  week: { de: string; ate: string } | null;
};
export type APagarPorVencimentoCsvView = APagarPorVencimentoView & { entries: ContaPorVencimentoCsv[] };

/** O JSON preserva o agrupamento por nome; o CSV usa as mesmas contas e a mesma classificação temporal. */
export async function lerAPagarPorVencimentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: APagarPorVencimentoInput,
): Promise<ActionResult<APagarPorVencimentoView>> {
  const res = await lerAPagarPorVencimento(db, ator, input);
  return res.ok ? ok(res.data.report) : res;
}

export async function lerAPagarPorVencimentoCsvAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: APagarPorVencimentoInput,
): Promise<ActionResult<APagarPorVencimentoCsvView>> {
  const res = await lerAPagarPorVencimento(db, ator, input);
  return res.ok ? ok({ ...res.data.report, entries: res.data.entries }) : res;
}

/** O vencido anterior a `de` entra na primeira semana, mesmo fora do período (Q243). */
async function lerAPagarPorVencimento(
  db: TenantPrismaClient,
  ator: Ator,
  input: APagarPorVencimentoInput,
): Promise<ActionResult<{ report: APagarPorVencimentoView; entries: ContaPorVencimentoCsv[] }>> {
  const neg = await exigir(db, ator, "dinheiro", "ver o a pagar por vencimento");
  if (neg) return neg;
  const periodo = conferirPeriodo(input);
  if (ehRecusa(periodo)) return periodo;
  const al = await alcance(db, ator, input.establishment_id);
  if (ehRecusa(al)) return al;

  const { de, ate } = periodo;
  // `teto` só existe para o teste provar o corte sem criar 5.000 contas; as rotas nunca o passam.
  const teto = input.teto ?? TETO_DE_CONTAS_A_PAGAR;
  const hojeTxt = dia(hojeEmBrasilia());
  const contas = await listarContasAPagarAction(db, ator, {
    establishment_id: al.lojaId,
    status: "pending",
    ate: new Date(ate.getTime() + DIA_MS - 1),
    limit: teto,
  });
  if (!contas.ok) return contas;
  const notes: string[] = [];
  if (contas.data.length >= teto) notes.push(NOTA_TETO_DE_CONTAS);

  const dias = Math.round((ate.getTime() - de.getTime()) / DIA_MS) + 1;
  const semanas: { de: string; ate: string; total: number; vencido: boolean; itens: Map<string, { total: number; overdue: number }> }[] = [];
  for (let ini = 0; ini < dias; ini += 7) {
    semanas.push({
      de: dia(new Date(de.getTime() + ini * DIA_MS)),
      ate: dia(new Date(de.getTime() + Math.min(ini + 6, dias - 1) * DIA_MS)),
      total: 0,
      vencido: false,
      itens: new Map(),
    });
  }
  const porNome = new Map<string, { total: number; overdue: number }>();
  let total = 0;
  let vencidoTotal = 0;
  const entries: ContaPorVencimentoCsv[] = [];
  for (const c of contas.data) {
    if (!c.due_date) continue;
    // O que já VENCEU (antes de hoje) entra na primeira semana mesmo fora do período: o vencido é justo o
    // que importa. Conta que vence entre hoje e um `de` futuro não venceu nem é do período: fica fora.
    const vencidaAntesDoPeriodo = c.due_date < semanas[0].de && c.due_date < hojeTxt;
    const semana = vencidaAntesDoPeriodo ? semanas[0] : semanas.find((s) => c.due_date! >= s.de && c.due_date! <= s.ate);
    if (!semana) continue;
    const valor = centavos(c.open_amount);
    const vencida = c.due_date < hojeTxt;
    entries.push({ entry_id: c.entry_id, name: c.name, establishment_name: c.establishment_name, due_date: c.due_date, total: valor / 100, overdue: vencida, week: { de: semana.de, ate: semana.ate } });
    semana.total += valor;
    const item = semana.itens.get(c.name) ?? { total: 0, overdue: 0 };
    item.total += valor;
    if (vencida) item.overdue += valor;
    semana.itens.set(c.name, item);
    if (vencida) semana.vencido = true;
    const n = porNome.get(c.name) ?? { total: 0, overdue: 0 };
    n.total += valor;
    if (vencida) n.overdue += valor;
    porNome.set(c.name, n);
    total += valor;
    if (vencida) vencidoTotal += valor;
  }

  const semVenc = await contasSemVencimento(db, ator, al.lojaId, teto);
  if (!semVenc.ok) return semVenc;
  if (semVenc.data.nota) notes.push(semVenc.data.nota);

  return ok({
    entries: [...entries, ...semVenc.data.entries],
    report: {
      de: dia(de),
      ate: dia(ate),
      weeks: semanas.map((s) => ({
        de: s.de,
        ate: s.ate,
        total: s.total / 100,
        overdue: s.vencido,
        items: [...s.itens.entries()]
          .sort((a, b) => b[1].total - a[1].total)
          .map(([name, t]) => ({ name, total: t.total / 100, overdue_total: t.overdue / 100 })),
      })),
      by_name: [...porNome.entries()]
        .sort((a, b) => b[1].total - a[1].total)
        .map(([name, v]) => ({ name, total: v.total / 100, overdue_total: v.overdue / 100 })),
      overdue_total: vencidoTotal / 100,
      total: total / 100,
      without_due: semVenc.data.view,
      notes,
    },
  });
}

/** As contas pendentes sem vencimento (Q273): a lista com período as deixa de fora, e o dinheiro delas existe. */
export async function contasSemVencimento(
  db: TenantPrismaClient,
  ator: Ator,
  lojaId: string | undefined,
  teto: number = TETO_DE_CONTAS_A_PAGAR,
  /** O recorte de uma empresa (C29), cruzado com o alcance do papel; ausente é sem recorte. */
  lojas?: Set<string> | null,
): Promise<ActionResult<{ view: SemVencimentoView; nota: string | null; entries: ContaPorVencimentoCsv[] }>> {
  // Consulta própria (`sem_vencimento`): a lista com vencimento pode estar no teto e não pode esconder estas.
  const lista = await listarContasAPagarAction(db, ator, {
    establishment_id: lojaId,
    ...(lojas !== undefined ? { lojas } : {}),
    status: "pending",
    sem_vencimento: true,
    limit: teto,
  });
  if (!lista.ok) return lista;
  const sem = lista.data;
  const n = teto.toLocaleString("pt-BR");
  return ok({
    entries: sem.map((c) => ({ entry_id: c.entry_id, name: c.name, establishment_name: c.establishment_name, due_date: null, total: centavos(c.open_amount) / 100, overdue: false, week: null })),
    view: {
      count: sem.length,
      total: sem.reduce((s, c) => s + centavos(c.open_amount), 0) / 100,
      entries: sem.map((c) => ({ entry_id: c.entry_id, name: c.name, total: centavos(c.open_amount) / 100 })),
    },
    nota: sem.length >= teto ? `Mais de ${n} contas sem vencimento: a lista mostra as ${n} primeiras.` : null,
  });
}

// ---------------------------------------------------------------------------
// Posição de caixa por lugar
// ---------------------------------------------------------------------------

export type PosicaoPorLugarView = {
  de: string;
  ate: string;
  places: {
    kind: "gaveta" | "gerencia" | "conta";
    id: string;
    name: string;
    establishment_id: string | null;
    balance: number;
    period: {
      entradas: number;
      saidas: number;
      by_origin: { origin: string; label: string; entradas: number; saidas: number }[];
    };
  }[];
  total_balance: number;
};

/**
 * O saldo de hoje de cada lugar e o que se moveu nele no período, por origem. A conta soma também as parcelas
 * de cartão do período (origem `cartao`): a parcela não tem movimento de caixa, então não conta em dobro.
 */
export async function lerPosicaoPorLugarAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { establishment_id?: string; de: Date; ate: Date; company_id?: string },
): Promise<ActionResult<PosicaoPorLugarView>> {
  const neg = await exigir(db, ator, "dinheiro", "ver a posição de caixa por lugar");
  if (neg) return neg;
  const periodo = conferirPeriodo(input);
  if (ehRecusa(periodo)) return periodo;
  const al = await alcance(db, ator, input.establishment_id);
  if (ehRecusa(al)) return al;
  // C29: com empresa, só as lojas e as contas dela, cruzadas com o alcance do papel.
  const rec = await recorteDaEmpresa(db, input?.company_id);
  if (!rec.ok) return rec;
  const recorte = rec.data;
  if (al.lojaId && recorte && !recorte.lojas.has(al.lojaId)) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");

  const { de, ate } = periodo;
  const desde = new Date(de.getTime() + MEIA_NOITE_SP_EM_UTC_MS);
  const ateInstante = new Date(ate.getTime() + DIA_MS + MEIA_NOITE_SP_EM_UTC_MS);
  const fimDeHoje = fimDeHojeEmBrasilia();
  // Q699: com loja, só as contas marcadas apenas para ela.
  const contas = al.lojaId
    ? new Set([...(await contasSoDaLoja(db, al.lojaId))].filter((c) => !recorte || recorte.contas.has(c)))
    : recorte?.contas;
  const posicoes = await lerPosicoes(db, {
    lojaId: al.lojaId,
    visiveis: recorte ? cruzarLojas(al.visiveis, recorte.lojas) : al.visiveis,
    comContas: !al.lojaId || !!contas?.size,
    ...(contas ? { contas } : {}),
  });

  // Uma consulta por tabela, distribuída em memória por lugar.
  const movimentos = await db.cashMovement.groupBy({
    by: ["establishment_id", "manager_establishment_id", "bank_account_id", "origin", "direction"],
    // O movimento agendado (data depois de hoje) não está no saldo: fica fora do período, como o cartão futuro.
    where: { occurred_at: { gte: desde, lt: ateInstante.getTime() < fimDeHoje.getTime() ? ateInstante : fimDeHoje } },
    _sum: { amount: true },
  });
  // A parcela de cartão futura não está no saldo (que soma até hoje): fica fora do período também.
  const hojeDia = hojeEmBrasilia();
  const cartaoAte = ate.getTime() < hojeDia.getTime() ? ate : hojeDia;
  const cartoes = await db.cardReceivable.groupBy({
    by: ["bank_account_id"],
    where: { canceled_at: null, effective_on: { gte: de, lte: cartaoAte } },
    _sum: { effective_net: true },
  });
  const cartaoDaConta = new Map(cartoes.map((c) => [c.bank_account_id, centavos(decToNum(c._sum.effective_net) ?? 0)]));

  const places: PosicaoPorLugarView["places"] = [];
  for (const p of posicoes) {
    const doLugar = movimentos.filter((l) =>
      p.kind === "gaveta" ? l.establishment_id === p.id : p.kind === "gerencia" ? l.manager_establishment_id === p.id : l.bank_account_id === p.id,
    );
    const porOrigem = new Map<string, { entradas: number; saidas: number }>();
    const somar = (origin: string, entrada: boolean, cent: number) => {
      const o = porOrigem.get(origin) ?? { entradas: 0, saidas: 0 };
      if (entrada) o.entradas += cent;
      else o.saidas += cent;
      porOrigem.set(origin, o);
    };
    for (const l of doLugar) somar(l.origin, l.direction === "entrada", centavos(decToNum(l._sum.amount) ?? 0));
    if (p.kind === "conta") {
      const v = cartaoDaConta.get(p.id) ?? 0;
      if (v > 0) somar("cartao", true, v);
    }
    const byOrigin = [...porOrigem.entries()]
      .sort((a, b) => b[1].entradas + b[1].saidas - (a[1].entradas + a[1].saidas))
      .map(([origin, v]) => ({ origin, label: ROTULO_ORIGEM[origin] ?? origin, entradas: v.entradas / 100, saidas: v.saidas / 100 }));
    places.push({
      kind: p.kind,
      id: p.id,
      name: p.name,
      establishment_id: p.establishment_id,
      balance: p.balance,
      period: {
        entradas: byOrigin.reduce((s, o) => s + centavos(o.entradas), 0) / 100,
        saidas: byOrigin.reduce((s, o) => s + centavos(o.saidas), 0) / 100,
        by_origin: byOrigin,
      },
    });
  }
  return ok({
    de: dia(de),
    ate: dia(ate),
    places,
    total_balance: places.reduce((s, p) => s + centavos(p.balance), 0) / 100,
  });
}

// ---------------------------------------------------------------------------
// Disponibilidades (Entrega 4a, C35)
// ---------------------------------------------------------------------------

export type SituacaoDoLugar = "ok" | "usando_limite" | "excedido" | "limite_vencido";

export const FRASE_DE_EMPRESAS_DIFERENTES = "Soma de empresas diferentes: o dinheiro de uma não está livre para a outra.";

export type DisponibilidadeDoLugarView = {
  kind: "gaveta" | "gerencia" | "conta";
  id: string;
  name: string;
  establishment_id: string | null;
  /** O saldo do lugar (a soma das movimentações). */
  own: number;
  /** O limite vigente hoje (só conta bancária); nulo sem limite vigente. */
  limit: number | null;
  /** O que está sendo usado de fora: `max(0, -own)`. */
  used: number;
  /** `own + limite vigente`. */
  available: number;
  situation: SituacaoDoLugar;
};

export type TotaisDeDisponibilidade = {
  /** A soma dos saldos positivos e a dos negativos ficam separadas: um não cobre o outro. */
  positive_total: number;
  negative_total: number;
  net_total: number;
  limit_total: number;
  used_total: number;
  available_total: number;
};

export type DisponibilidadesView = {
  today: string;
  companies: ({ company_id: string; company_name: string; places: DisponibilidadeDoLugarView[] } & TotaisDeDisponibilidade)[];
  consolidated: TotaisDeDisponibilidade & { note: string | null };
};

function totaisDe(lugares: DisponibilidadeDoLugarView[]): TotaisDeDisponibilidade {
  let pos = 0;
  let neg = 0;
  let lim = 0;
  let usado = 0;
  let disp = 0;
  for (const l of lugares) {
    const c = centavos(l.own);
    if (c >= 0) pos += c;
    else neg += c;
    lim += centavos(l.limit ?? 0);
    usado += centavos(l.used);
    disp += centavos(l.available);
  }
  return {
    positive_total: pos / 100,
    negative_total: neg / 100,
    net_total: (pos + neg) / 100,
    limit_total: lim / 100,
    used_total: usado / 100,
    available_total: disp / 100,
  };
}

/**
 * C35: o que cada lugar tem e o que ainda pode usar. Por lugar (conta, gerência e gaveta ao alcance do ator): o
 * próprio (saldo), o limite vigente hoje (só conta), o usado (`max(0, -próprio)`), o disponível (`próprio + limite`)
 * e a situação. Por empresa, e no consolidado: a soma dos positivos e a dos negativos separadas, mais o líquido. O
 * dinheiro de uma empresa não cobre o negativo de outra, e o consolidado diz isso quando há mais de uma. O limite só
 * informa: nada aqui bloqueia pagamento ou transferência. Nada é gravado: tudo sai das movimentações e dos limites.
 */
export async function lerDisponibilidadesAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id?: string } = {},
): Promise<ActionResult<DisponibilidadesView>> {
  const neg = await exigir(db, ator, "dinheiro", "ver as disponibilidades");
  if (neg) return neg;
  const rec = await recorteDaEmpresa(db, input?.company_id);
  if (!rec.ok) return rec;
  const recorte = rec.data;
  const visiveis = await lojasDoAtor(db, ator);
  const posicoes = await lerPosicoes(db, {
    visiveis: recorte ? cruzarLojas(visiveis, recorte.lojas) : visiveis,
    comContas: true,
    ...(recorte ? { contas: recorte.contas } : {}),
  });

  const hoje = hojeEmBrasilia();
  const contaIds = posicoes.filter((p) => p.kind === "conta").map((p) => p.id);
  const lojaIds = [...new Set(posicoes.filter((p) => p.kind !== "conta").map((p) => p.id))];
  const [contas, lojas, limites] = await Promise.all([
    contaIds.length ? db.bankAccount.findMany({ where: { id: { in: contaIds } }, select: { id: true, company_id: true } }) : [],
    lojaIds.length ? db.establishment.findMany({ where: { id: { in: lojaIds } }, select: { id: true, company_id: true } }) : [],
    contaIds.length ? db.emporioBankLimit.findMany({ where: { bank_account_id: { in: contaIds } }, select: { bank_account_id: true, amount: true, starts_on: true, ends_on: true } }) : [],
  ]);
  const empresaDaConta = new Map(contas.map((c) => [c.id, c.company_id]));
  const empresaDaLoja = new Map(lojas.map((l) => [l.id, l.company_id]));
  const vigente = new Map<string, number>();
  const jaTeve = new Set<string>();
  for (const l of limites) {
    const comecou = l.starts_on.getTime() <= hoje.getTime();
    // Um limite que ainda vai começar não conta como "já teve": só o que já valeu e acabou vira `limite_vencido`.
    if (comecou) jaTeve.add(l.bank_account_id);
    const naoAcabou = l.ends_on === null || l.ends_on.getTime() >= hoje.getTime();
    if (comecou && naoAcabou) vigente.set(l.bank_account_id, centavos(decToNum(l.amount) ?? 0));
  }

  const porEmpresa = new Map<string, DisponibilidadeDoLugarView[]>();
  for (const p of posicoes) {
    const own = centavos(p.balance);
    const limiteCent = p.kind === "conta" ? (vigente.get(p.id) ?? null) : null;
    let situation: SituacaoDoLugar = "ok";
    if (own < 0) {
      if (limiteCent !== null) situation = -own <= limiteCent ? "usando_limite" : "excedido";
      else situation = p.kind === "conta" && jaTeve.has(p.id) ? "limite_vencido" : "excedido";
    }
    const lugar: DisponibilidadeDoLugarView = {
      kind: p.kind,
      id: p.id,
      name: p.name,
      establishment_id: p.establishment_id,
      own: own / 100,
      limit: limiteCent === null ? null : limiteCent / 100,
      used: Math.max(0, -own) / 100,
      available: (own + (limiteCent ?? 0)) / 100,
      situation,
    };
    const empresa = (p.kind === "conta" ? empresaDaConta.get(p.id) : empresaDaLoja.get(p.id)) as string;
    porEmpresa.set(empresa, [...(porEmpresa.get(empresa) ?? []), lugar]);
  }

  const ids = [...porEmpresa.keys()];
  const empresas = ids.length
    ? await db.emporioCompany.findMany({ where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: [{ created_at: "asc" }, { id: "asc" }] })
    : [];
  const companies: DisponibilidadesView["companies"] = empresas.map((e) => {
    const places = porEmpresa.get(e.id) ?? [];
    return { company_id: e.id, company_name: e.name, places, ...totaisDe(places) };
  });
  const todos = companies.flatMap((c) => c.places);
  return ok({
    today: dia(hoje),
    companies,
    consolidated: { ...totaisDe(todos), note: companies.length > 1 ? FRASE_DE_EMPRESAS_DIFERENTES : null },
  });
}
