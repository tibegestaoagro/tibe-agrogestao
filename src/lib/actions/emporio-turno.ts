import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { lerPagina, recortar } from "@/lib/emporio/paginacao";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir, exigirUma, papelDoEmporio, pode, recusarFiscal, soOProprioTurno } from "@/lib/emporio/papel";
import { chaveDeSistemaPara, idDoCentroDeSistema } from "@/lib/emporio/estrutura";
import { createLinkedEntry, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { CATEGORIA_DIFERENCA_CAIXA } from "@/lib/emporio/cartao";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { empresaDaLoja, escritaComDataDeHoje, semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { acharLojaParaEscrita } from "@/lib/actions/emporio-estoque";
import { avisarSolicitanteDoVencimento, MOTIVO_DO_VENCIMENTO, pedidosDaGaveta, type PedidoVencido } from "@/lib/emporio/pedido-pagamento";
import { cruzarLojas, recorteDaEmpresa } from "@/lib/actions/emporio-empresas";
import {
  caixasDoAtor,
  COM_TARIFA,
  contarCaixa,
  fraseDaDiferenca,
  RecusaCaixa,
  saldoDaGerencia,
  saldoDoCaixa,
  saldosDasContas,
  viewDaTransferencia,
  viewsDosCaixas,
  type CaixaRegistradoView,
  type TransferenciaView,
} from "@/lib/actions/emporio-caixa";

export { resolverTurno, type ResultadoDoTurno, type TurnoResolvido } from "@/lib/emporio/turno";

/**
 * Meu Empório, entrega 2: caixa com turno. Caixas numerados por loja (cada um
 * uma gaveta física), o turno (abrir com o troco, sangria, encerrar com o
 * malote) e "Com a gerência", o lugar por loja que recebe a sangria e o malote
 * quando o gerente confirma o valor.
 *
 * Nenhum saldo é gravado (invariante 2): o do caixa, o da gaveta e o da
 * gerência são somas de `CashMovement`. A diferença de contagem segue a regra
 * única de `contarCaixa` (Q93). Toda escrita é serializável e idempotente pela
 * `operation_key`.
 */

/**
 * O relógio interno: o cenário de demonstração (`scripts/cenario-demonstracao-emporio.ts`)
 * data o turno de um dia passado. É parâmetro da action, fora do `input`: rota
 * nenhuma o passa, e o schema dela não tem campo de data, então quem opera pela
 * tela ou pelo WhatsApp grava sempre a hora real.
 */
export type RelogioInterno = { agora?: Date };

const NAO_ACHADO = (o: string, field?: string) => fail("NOT_FOUND", `${o} não encontrado.`, 404, field);
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ehErroUnico = (e: unknown) => (e as { code?: unknown })?.code === "P2002";

const JA_ABERTO = () => fail("SESSION_ALREADY_OPEN", "Este caixa já está aberto.", 409, "cash_register_id");
const TURNO_ENCERRADO = () => fail("SESSION_CLOSED", "Este turno já foi encerrado.", 409);
const SEM_DINHEIRO = (campo: string) => fail("INSUFFICIENT_CASH", "Não há dinheiro suficiente para isso.", 409, campo);
const SO_QUEM_ABRIU = () => fail("NOT_SESSION_OWNER", "Só quem abriu o caixa ou o gestor da loja encerra este turno.", 403);
const SO_QUEM_ABRIU_SANGRIA = () => fail("NOT_SESSION_OWNER", "Só quem abriu o caixa ou o gestor da loja faz sangria neste turno.", 403);
const SO_QUEM_ABRIU_SANGRIA_GAVETA = () =>
  fail("NOT_SESSION_OWNER", "Só quem abriu o caixa ou o gestor da loja passa dinheiro para outra gaveta neste turno.", 403);
const MALOTE_GRANDE = () => fail("MALOTE_TOO_BIG", "O malote não pode passar do que foi contado.", 422, "malote_amount");
const JA_CONFIRMADA = () => fail("HANDOVER_ALREADY_CONFIRMED", "Esta entrega já foi confirmada.", 409);
const ENTREGA_DESFEITA = () => fail("ENTREGA_DESFEITA", "Esta sangria foi desfeita: não há o que confirmar.", 409);
const SEM_CHAVE = () => fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
const CHAVE_USADA = () => fail("OPERATION_KEY_REUSED", "Esta chave de operação já foi usada em outra operação.", 409, "operation_key");

async function lojaVisivel(db: TenantPrismaClient, ator: Ator, lojaId: string): Promise<boolean> {
  const v = await lojasDoAtor(db, ator);
  return !v || v.has(lojaId);
}

/** "Loja sem Caixa" não é configuração: é a loja onde nenhum usuário ativo tem o papel Caixa. */
async function lojaTemCaixa(db: TenantPrismaClient, lojaId: string): Promise<boolean> {
  const n = await db.userEstablishment.count({
    where: { establishment_id: lojaId, user: { active: true, emporio_role: "caixa" } },
  });
  return n > 0;
}

/** Sangria, passagem e encerramento de turno alheio: só o gestor da loja quando há Caixa, e nunca quem só opera o próprio (Q628). */
async function soDeQuemAbriu(db: TenantPrismaClient, ator: Ator, lojaId: string): Promise<boolean> {
  return soOProprioTurno(await papelDoEmporio(db, ator)) || lojaTemCaixa(db, lojaId);
}

/** Q628: o filtro das leituras de turno de quem só vê os que abriu. */
async function osQueAbriu(db: TenantPrismaClient, ator: Ator): Promise<{ opened_by_user_id?: string }> {
  return soOProprioTurno(await papelDoEmporio(db, ator)) ? { opened_by_user_id: ator.id } : {};
}

function contado(v: unknown): ActionResult<number> {
  if (!numero(v) || centavos(v) < 0) return fail("VALIDATION_ERROR", "Informe quanto há na gaveta (zero ou mais).", 422, "counted");
  return ok(centavos(v));
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export type EntregaView = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  cash_register_id: string;
  register_number: number;
  cash_session_id: string;
  kind: "sangria" | "malote";
  amount: number;
  notes: string | null;
  created_by_user_id: string;
  created_at: string;
  /** Q703: desfeita vence as outras. */
  status: "pending" | "confirmed" | "undone";
  undone_at: string | null;
  undone_by_user_id: string | null;
  /** O turno da entrega segue aberto (só assim dá para desfazer). */
  session_open: boolean;
  /** Q695: confirmada na hora, sem ninguém conferir o valor. */
  auto_confirmed: boolean;
  confirmed_at: string | null;
  confirmed_by_user_id: string | null;
  received_amount: number | null;
  difference: number | null;
  confirm_notes: string | null;
  /** C177: a conta bancária que recebe a sangria; nulo = a gerência da loja. */
  bank_account_id: string | null;
  bank_account_name: string | null;
};

const INCLUDE_ENTREGA = {
  establishment: { select: { name: true } },
  cash_register: { select: { number: true } },
  bank_account: { select: { name: true } },
  cash_session: { select: { closed_at: true } },
} as const;

type EntregaRow = {
  id: string;
  establishment_id: string;
  cash_register_id: string;
  cash_session_id: string;
  kind: "sangria" | "malote";
  amount: unknown;
  notes: string | null;
  created_by_user_id: string;
  created_at: Date;
  confirmed_at: Date | null;
  confirmed_by_user_id: string | null;
  received_amount: unknown;
  difference: unknown;
  confirm_notes: string | null;
  bank_account_id: string | null;
  undone_at: Date | null;
  undone_by_user_id: string | null;
  confirm_operation_key: string | null;
  cash_session: { closed_at: Date | null };
  establishment: { name: string };
  cash_register: { number: number };
  bank_account: { name: string } | null;
};

function viewDaEntrega(h: EntregaRow): EntregaView {
  return {
    id: h.id,
    establishment_id: h.establishment_id,
    establishment_name: h.establishment.name,
    cash_register_id: h.cash_register_id,
    register_number: h.cash_register.number,
    cash_session_id: h.cash_session_id,
    kind: h.kind,
    amount: decToNum(h.amount as never) ?? 0,
    notes: h.notes,
    created_by_user_id: h.created_by_user_id,
    created_at: h.created_at.toISOString(),
    status: h.undone_at ? "undone" : h.confirmed_at ? "confirmed" : "pending",
    undone_at: isoOrNull(h.undone_at),
    undone_by_user_id: h.undone_by_user_id,
    session_open: !h.cash_session.closed_at,
    auto_confirmed: !!h.confirmed_at && !h.confirm_operation_key,
    confirmed_at: isoOrNull(h.confirmed_at),
    confirmed_by_user_id: h.confirmed_by_user_id,
    received_amount: decToNum(h.received_amount as never),
    difference: decToNum(h.difference as never),
    confirm_notes: h.confirm_notes,
    bank_account_id: h.bank_account_id,
    bank_account_name: h.bank_account?.name ?? null,
  };
}

export type TurnoView = {
  id: string;
  establishment_id: string;
  establishment_name: string;
  cash_register_id: string;
  number: number;
  nome: string;
  status: "open" | "closed";
  opened_by: { id: string; name: string };
  opened_at: string;
  opening_expected: number;
  opening_counted: number;
  reinforcement: number;
  closed_at: string | null;
  closed_by: { id: string; name: string } | null;
  closing_expected: number | null;
  closing_counted: number | null;
  malote_amount: number | null;
  /** O saldo do caixa agora (soma dos movimentos dele); nulo = o ator não pode ver (Q628). */
  balance: number | null;
  handovers: EntregaView[];
};

/** `expired_payment_requests`: pedidos de pagamento que este encerramento venceu (Q680); 0 na abertura. */
export type TurnoGravadoView = TurnoView & { replayed: boolean; expired_payment_requests: number };
/** `pending_payment_requests`: pedidos pendentes que o encerramento deste caixa venceria (Q680); 0 no turno fechado. */
export type TurnoLidoView = TurnoView & { pending_payment_requests: number };

async function viewsDosTurnos(
  db: TenantPrismaClient,
  ator: Ator,
  where: Record<string, unknown>,
  take = 100,
): Promise<TurnoView[]> {
  const soProprio = soOProprioTurno(await papelDoEmporio(db, ator));
  const sessoes = await db.cashSession.findMany({
    where,
    include: {
      establishment: { select: { name: true } },
      cash_register: { select: { number: true } },
      handovers: { include: INCLUDE_ENTREGA, orderBy: { created_at: "asc" } },
    },
    orderBy: { opened_at: "desc" },
    take,
  });
  if (sessoes.length === 0) return [];
  const pessoas = [...new Set(sessoes.flatMap((s) => [s.opened_by_user_id, s.closed_by_user_id]).filter((x): x is string => !!x))];
  const nomes = new Map(
    (await db.user.findMany({ where: { id: { in: pessoas } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );
  const caixas = [...new Set(sessoes.map((s) => s.cash_register_id))];
  const linhas = await db.cashMovement.groupBy({
    by: ["cash_register_id", "direction"],
    where: { cash_register_id: { in: caixas } },
    _sum: { amount: true },
  });
  const saldo = new Map<string, number>();
  for (const l of linhas) {
    const id = l.cash_register_id as string;
    const v = centavos(decToNum(l._sum.amount) ?? 0);
    saldo.set(id, (saldo.get(id) ?? 0) + (l.direction === "entrada" ? v : -v));
  }
  const pessoa = (id: string) => ({ id, name: nomes.get(id) ?? "" });
  return sessoes.map((s) => ({
    id: s.id,
    establishment_id: s.establishment_id,
    establishment_name: s.establishment.name,
    cash_register_id: s.cash_register_id,
    number: s.cash_register.number,
    nome: `Caixa ${s.cash_register.number}`,
    status: s.closed_at ? "closed" : "open",
    opened_by: pessoa(s.opened_by_user_id),
    opened_at: s.opened_at.toISOString(),
    opening_expected: decToNum(s.opening_expected) ?? 0,
    opening_counted: decToNum(s.opening_counted) ?? 0,
    reinforcement: decToNum(s.reinforcement) ?? 0,
    closed_at: isoOrNull(s.closed_at),
    closed_by: s.closed_by_user_id ? pessoa(s.closed_by_user_id) : null,
    closing_expected: decToNum(s.closing_expected),
    closing_counted: decToNum(s.closing_counted),
    malote_amount: decToNum(s.malote_amount),
    // Q628: o saldo é do caixa, então só com o turno dele ainda aberto.
    balance: soProprio && (s.closed_at || s.opened_by_user_id !== ator.id) ? null : (saldo.get(s.cash_register_id) ?? 0) / 100,
    handovers: s.handovers.map(viewDaEntrega),
  }));
}

/** Q628: quem só opera o próprio turno e não abriu este. */
async function turnoAlheio(db: TenantPrismaClient, ator: Ator, abertoPor: string): Promise<boolean> {
  return abertoPor !== ator.id && soOProprioTurno(await papelDoEmporio(db, ator));
}

async function turnoPorId(db: TenantPrismaClient, ator: Ator, id: string, replayed: boolean): Promise<ActionResult<TurnoGravadoView>> {
  const [t] = await viewsDosTurnos(db, ator, { id }, 1);
  return t ? ok({ ...t, replayed, expired_payment_requests: 0 }) : NAO_ACHADO("Turno");
}

/**
 * A repetição (§23.2): a chave já gravada devolve o turno, com `replayed`. A
 * chave só repete a MESMA operação: gravada noutro turno (ou noutro caixa, na
 * abertura), é recusada, nunca devolve o registro alheio.
 */
async function turnoGravado(
  db: TenantPrismaClient,
  ator: Ator,
  where: { operation_key: string } | { close_operation_key: string },
  dono: { id?: string; cash_register_id?: string | null },
): Promise<ActionResult<TurnoGravadoView> | null> {
  const s = await db.cashSession.findFirst({ where, select: { id: true, establishment_id: true, cash_register_id: true, opened_by_user_id: true } });
  if (!s) return null;
  if (!(await lojaVisivel(db, ator, s.establishment_id))) return NAO_ACHADO("Turno");
  if ((dono.id && s.id !== dono.id) || (dono.cash_register_id && s.cash_register_id !== dono.cash_register_id)) return CHAVE_USADA();
  if (await turnoAlheio(db, ator, s.opened_by_user_id)) return CHAVE_USADA();
  return turnoPorId(db, ator, s.id, true);
}

async function entregaPorId(db: TenantPrismaClient, id: string, replayed: boolean): Promise<ActionResult<EntregaView & { replayed: boolean }>> {
  const h = await db.cashHandover.findFirst({ where: { id }, include: INCLUDE_ENTREGA });
  return h ? ok({ ...viewDaEntrega(h), replayed }) : NAO_ACHADO("Entrega");
}

async function entregaGravada(
  db: TenantPrismaClient,
  ator: Ator,
  where: { operation_key: string } | { confirm_operation_key: string },
  dono: { id?: string; cash_session_id?: string; kind?: "sangria" | "malote" },
): Promise<ActionResult<EntregaView & { replayed: boolean }> | null> {
  const h = await db.cashHandover.findFirst({
    where,
    select: { id: true, establishment_id: true, cash_session_id: true, kind: true, cash_session: { select: { opened_by_user_id: true } } },
  });
  if (!h) return null;
  if (!(await lojaVisivel(db, ator, h.establishment_id))) return NAO_ACHADO("Entrega");
  if (
    (dono.id && h.id !== dono.id) ||
    (dono.cash_session_id && h.cash_session_id !== dono.cash_session_id) ||
    (dono.kind && h.kind !== dono.kind) ||
    (await turnoAlheio(db, ator, h.cash_session.opened_by_user_id))
  ) {
    return CHAVE_USADA();
  }
  return entregaPorId(db, h.id, true);
}

/** A chave do malote: uma por turno, num espaço que a chave de sangria não alcança (`sangriaAction` recusa o prefixo). */
const PREFIXO_DO_MALOTE = "malote:";
const chaveDoMalote = (sessionId: string) => `${PREFIXO_DO_MALOTE}${sessionId}`;

// ---------------------------------------------------------------------------
// Caixas
// ---------------------------------------------------------------------------

export async function listarCaixasAction(
  db: TenantPrismaClient,
  ator: Ator,
  establishmentId: string,
): Promise<ActionResult<CaixaRegistradoView[]>> {
  const semFiscal = await recusarFiscal(db, ator, "os caixas da loja");
  if (semFiscal) return semFiscal;
  const lojaId = texto(establishmentId);
  if (!lojaId) return fail("VALIDATION_ERROR", "Escolha a loja.", 422, "establishment_id");
  if (!(await lojaVisivel(db, ator, lojaId))) return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  if (!(await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true } }))) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  return ok(await caixasDoAtor(db, ator, [lojaId]));
}

/** Quem edita a loja (o Gestor dela para cima) cria o próximo caixa: `number` = o maior + 1. */
export async function criarCaixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { establishment_id: string },
): Promise<ActionResult<CaixaRegistradoView>> {
  const neg = await exigir(db, ator, "gestor_da_loja", "criar um caixa");
  if (neg) return neg;
  semEfeitoNoPeriodo("cadastro de um caixa novo: nasce sem movimento");
  const loja = await acharLojaParaEscrita(db, ator, input?.establishment_id);
  if (!loja.ok) return loja;
  const negLoja = await exigir(db, ator, "gestor_da_loja", "criar um caixa", loja.data.id);
  if (negLoja) return negLoja;

  const gravar = () =>
    runSerializableTenantTransaction(db, async (tx) => {
      const ultimo = await tx.cashRegister.aggregate({ where: { establishment_id: loja.data.id }, _max: { number: true } });
      const novo = await tx.cashRegister.create({
        data: scoped({ establishment_id: loja.data.id, number: (ultimo._max.number ?? 0) + 1, created_by_user_id: ator.id }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "caixa.criar",
        establishment_id: loja.data.id,
        target_type: "caixa",
        target_id: novo.id,
        summary: `Criou o Caixa ${novo.number} da ${loja.data.name}`,
      });
      return novo.id;
    });
  let id: string;
  try {
    id = await gravar();
  } catch (err) {
    if (!ehErroUnico(err)) throw err;
    id = await gravar();
  }
  const [v] = (await viewsDosCaixas(db, [loja.data.id])).filter((c) => c.id === id);
  return v ? ok(v) : NAO_ACHADO("Caixa");
}

// ---------------------------------------------------------------------------
// Turno
// ---------------------------------------------------------------------------

export type AbrirTurnoInput = {
  operation_key: string;
  cash_register_id: string;
  /** O troco que o operador contou na gaveta (já com o reforço, se houver). */
  counted: number;
  justification?: string | null;
  /** Reforço de troco vindo da gerência da loja, antes de conferir. */
  reinforcement?: number | null;
};

/**
 * Abrir é conferir o troco (a abertura confere o que o encerramento anterior
 * deixou): o reforço sai da gerência e entra no caixa ANTES do esperado ser
 * calculado, e a diferença segue `contarCaixa`.
 */
export async function abrirTurnoAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: AbrirTurnoInput,
  opts: RelogioInterno = {},
): Promise<ActionResult<TurnoGravadoView>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "abrir o caixa");
  if (neg) return neg;
  escritaComDataDeHoje(); // o turno, o reforço e a contagem gravam com o instante de agora
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return SEM_CHAVE();
  const caixaId = texto(input?.cash_register_id);
  const repeticao = () => turnoGravado(db, ator, { operation_key: chave }, { cash_register_id: caixaId });
  const gravado = await repeticao();
  if (gravado) return gravado;

  if (!caixaId) return fail("VALIDATION_ERROR", "Escolha o caixa.", 422, "cash_register_id");
  const caixa = await db.cashRegister.findFirst({ where: { id: caixaId }, select: { id: true, establishment_id: true, number: true } });
  if (!caixa) return NAO_ACHADO("Caixa", "cash_register_id");
  const negLoja = await exigir(db, ator, "vendedor_da_loja", "abrir o caixa", caixa.establishment_id);
  if (negLoja) return negLoja;
  const loja = await acharLojaParaEscrita(db, ator, caixa.establishment_id);
  if (!loja.ok) return loja;
  const cont = contado(input.counted);
  if (!cont.ok) return cont;
  const contadoCent = cont.data;
  if (input.reinforcement != null && (!numero(input.reinforcement) || centavos(input.reinforcement) < 0)) {
    return fail("VALIDATION_ERROR", "O reforço do troco não pode ser negativo.", 422, "reinforcement");
  }
  const reforcoCent = input.reinforcement == null ? 0 : centavos(input.reinforcement);
  const justificativa = texto(input.justification);
  const soProprio = soOProprioTurno(await papelDoEmporio(db, ator));

  try {
    const id = await runSerializableTenantTransaction(db, async (tx) => {
      const leitor = tx as unknown as TenantPrismaClient;
      if (await tx.cashSession.findFirst({ where: { open_register_id: caixa.id }, select: { id: true } })) {
        throw new RecusaCaixa(JA_ABERTO());
      }
      const esperadoCent = (await saldoDoCaixa(leitor, caixa.id)) + reforcoCent;
      // Q628: ele abre às cegas, então a recusa não diz o esperado. E vem antes de olhar a gerência, senão o par
      // de recusas entrega o saldo dela por busca binária, sem gravar nada.
      if (soProprio && contadoCent !== esperadoCent && !justificativa) {
        throw new RecusaCaixa(
          fail("VALIDATION_ERROR", "O troco contado não bate com o esperado. Explique a diferença.", 422, "justification"),
        );
      }
      if (reforcoCent > 0 && (await saldoDaGerencia(leitor, loja.data.id)) < reforcoCent) {
        throw new RecusaCaixa(
          soProprio
            ? fail("INSUFFICIENT_CASH", "A gerência não tem esse valor para o reforço.", 409, "reinforcement")
            : SEM_DINHEIRO("reinforcement"),
        );
      }
      const agora = opts.agora ?? new Date();
      const sessao = await tx.cashSession.create({
        data: scoped({
          establishment_id: loja.data.id,
          cash_register_id: caixa.id,
          open_register_id: caixa.id,
          operation_key: chave,
          opened_by_user_id: ator.id,
          opened_at: agora,
          opening_expected: esperadoCent / 100,
          opening_counted: contadoCent / 100,
          reinforcement: reforcoCent / 100,
        }),
      });
      if (reforcoCent > 0) {
        const comum = {
          amount: reforcoCent / 100,
          origin: "reforco" as const,
          occurred_at: agora,
          notes: "Reforço de troco",
          created_by_user_id: ator.id,
        };
        await tx.cashMovement.create({ data: scoped({ ...comum, manager_establishment_id: loja.data.id, direction: "saida" as const }) });
        await tx.cashMovement.create({
          data: scoped({
            ...comum,
            establishment_id: loja.data.id,
            cash_register_id: caixa.id,
            cash_session_id: sessao.id,
            direction: "entrada" as const,
          }),
        });
      }
      const contagem = await contarCaixa(tx, ator, {
        establishment_id: loja.data.id,
        cash_register_id: caixa.id,
        cash_session_id: sessao.id,
        kind: "abertura",
        esperadoCent,
        contadoCent,
        justificativa,
        agora,
      });
      await registrarNoHistorico(tx, ator, {
        action: "caixa.abrir",
        establishment_id: loja.data.id,
        target_type: "turno",
        target_id: sessao.id,
        summary:
          `Abriu o Caixa ${caixa.number} da ${loja.data.name} com ${dinheiro(contadoCent / 100)} de troco` +
          (reforcoCent > 0 ? ` (reforço de ${dinheiro(reforcoCent / 100)} da gerência)` : "") +
          `, ${fraseDaDiferenca(contagem.diffCent)}`,
      });
      return sessao.id;
    });
    return turnoPorId(db, ator, id, false);
  } catch (err) {
    // A mesma chave em paralelo: a segunda espera, recebe o conflito (único ou
    // 40001 com nova tentativa) e precisa devolver a abertura da primeira.
    if (err instanceof RecusaCaixa || ehErroUnico(err)) {
      const igual = await repeticao();
      if (igual) return igual;
      if (err instanceof RecusaCaixa) return err.recusa;
      return JA_ABERTO();
    }
    throw err;
  }
}

/** Q695: só a loja com a chave ligada faz a sangria e o malote aguardarem. Leia dentro da transação. */
async function lojaPedeConfirmacao(tx: TenantTransactionClient, lojaId: string): Promise<boolean> {
  const l = await tx.establishment.findFirstOrThrow({ where: { id: lojaId }, select: { handover_confirmation_required: true } });
  return l.handover_confirmation_required;
}

/** O carimbo da entrega que entra na hora: recebida por inteiro, por quem fez, sem `confirm_operation_key` (Q695). */
const recebidaNaHora = (ator: Ator, valorCent: number, agora: Date) => ({
  confirmed_at: agora,
  confirmed_by_user_id: ator.id,
  received_amount: valorCent / 100,
  difference: 0,
});

/** A entrada no destino de uma entrega recebida: a conta da sangria (C178) ou a gerência da loja. */
async function entrarNoDestino(
  tx: TenantTransactionClient,
  ator: Ator,
  entrega: { id: string; establishment_id: string; bank_account_id: string | null },
  valorCent: number,
  agora: Date,
  notas: string | null = null,
): Promise<void> {
  await tx.cashMovement.create({
    data: scoped({
      ...(entrega.bank_account_id
        ? { bank_account_id: entrega.bank_account_id }
        : { manager_establishment_id: entrega.establishment_id }),
      cash_handover_id: entrega.id,
      direction: "entrada" as const,
      amount: valorCent / 100,
      origin: entrega.bank_account_id ? ("sangria" as const) : ("entrega_gerencia" as const),
      occurred_at: agora,
      notes: notas,
      created_by_user_id: ator.id,
    }),
  });
}

/**
 * Sangria: notas saem da gaveta para o gerente (ou para uma conta bancária da
 * empresa da loja, C177). Entra na hora, salvo na loja que pede confirmação (Q695).
 */
export async function sangriaAction(
  db: TenantPrismaClient,
  ator: Ator,
  sessionId: string,
  input: { operation_key: string; amount: number; notes?: string | null; bank_account_id?: string | null },
  opts: RelogioInterno = {},
): Promise<ActionResult<EntregaView & { replayed: boolean }>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "fazer sangria");
  if (neg) return neg;
  escritaComDataDeHoje(); // a sangria grava com o instante de agora
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return SEM_CHAVE();
  if (chave.startsWith(PREFIXO_DO_MALOTE)) return CHAVE_USADA();
  const repeticao = () => entregaGravada(db, ator, { operation_key: chave }, { cash_session_id: String(sessionId ?? ""), kind: "sangria" });
  const gravada = await repeticao();
  if (gravada) return gravada;

  const sessao = await db.cashSession.findFirst({
    where: { id: String(sessionId ?? "") },
    include: { establishment: { select: { name: true } }, cash_register: { select: { number: true } } },
  });
  if (!sessao) return NAO_ACHADO("Turno");
  const negLoja = await exigir(db, ator, "vendedor_da_loja", "fazer sangria", sessao.establishment_id);
  if (negLoja) return negLoja;
  if (sessao.closed_at) return (await repeticao()) ?? TURNO_ENCERRADO();
  // Na loja com Caixa, a sangria é de quem abriu o turno ou do gestor da loja (a mesma regra do encerramento).
  if (
    sessao.opened_by_user_id !== ator.id &&
    !pode(await papelDoEmporio(db, ator), "gestor_da_loja", sessao.establishment_id) &&
    (await soDeQuemAbriu(db, ator, sessao.establishment_id))
  ) {
    return SO_QUEM_ABRIU_SANGRIA();
  }
  if (!numero(input.amount) || centavos(input.amount) <= 0) {
    return fail("VALIDATION_ERROR", "O valor da sangria deve ser maior que zero.", 422, "amount");
  }
  const valorCent = centavos(input.amount);
  const notas = texto(input.notes);

  // C177: o destino opcional. A conta precisa existir, estar ativa e ser da empresa da loja do turno.
  let conta: { id: string; name: string } | null = null;
  const contaPedida = texto(input.bank_account_id);
  if (contaPedida) {
    const c = await db.bankAccount.findFirst({ where: { id: contaPedida }, select: { id: true, name: true, archived_at: true, company_id: true } });
    if (!c) return fail("NOT_FOUND", "Conta não encontrada.", 404, "bank_account_id");
    if (c.archived_at) return fail("VALIDATION_ERROR", "Esta conta está arquivada: escolha outra.", 422, "bank_account_id");
    const loja = await db.establishment.findFirst({ where: { id: sessao.establishment_id }, select: { company_id: true } });
    if (!loja || loja.company_id !== c.company_id) {
      return fail("EMPRESAS_DIFERENTES", "A conta é de outra empresa: escolha uma conta da empresa desta loja.", 409, "bank_account_id");
    }
    conta = { id: c.id, name: c.name };
  }

  try {
    const id = await runSerializableTenantTransaction(db, async (tx) => {
      const aberta = await tx.cashSession.findFirst({ where: { id: sessao.id, open_register_id: { not: null } }, select: { id: true } });
      if (!aberta) throw new RecusaCaixa(TURNO_ENCERRADO());
      if ((await saldoDoCaixa(tx as unknown as TenantPrismaClient, sessao.cash_register_id)) < valorCent) {
        throw new RecusaCaixa(SEM_DINHEIRO("amount"));
      }
      const agora = opts.agora ?? new Date();
      const naHora = !(await lojaPedeConfirmacao(tx, sessao.establishment_id));
      const entrega = await tx.cashHandover.create({
        data: scoped({
          ...(naHora ? recebidaNaHora(ator, valorCent, agora) : {}),
          establishment_id: sessao.establishment_id,
          cash_register_id: sessao.cash_register_id,
          cash_session_id: sessao.id,
          kind: "sangria" as const,
          amount: valorCent / 100,
          operation_key: chave,
          notes: notas,
          created_by_user_id: ator.id,
          created_at: agora,
          bank_account_id: conta?.id ?? null,
        }),
      });
      await tx.cashMovement.create({
        data: scoped({
          establishment_id: sessao.establishment_id,
          cash_register_id: sessao.cash_register_id,
          cash_session_id: sessao.id,
          cash_handover_id: entrega.id,
          direction: "saida" as const,
          amount: valorCent / 100,
          origin: "sangria" as const,
          occurred_at: agora,
          notes: notas,
          created_by_user_id: ator.id,
        }),
      });
      if (naHora) await entrarNoDestino(tx, ator, entrega, valorCent, agora);
      await registrarNoHistorico(tx, ator, {
        action: "caixa.sangria",
        establishment_id: sessao.establishment_id,
        target_type: "entrega",
        target_id: entrega.id,
        summary:
          `Fez uma sangria de ${dinheiro(valorCent / 100)} do Caixa ${sessao.cash_register.number} da ${sessao.establishment.name}${conta ? ` para a conta ${conta.name}` : ""}` +
          (naHora ? ", que entrou na hora" : ""),
      });
      return entrega.id;
    });
    return entregaPorId(db, id, false);
  } catch (err) {
    if (err instanceof RecusaCaixa || ehErroUnico(err)) {
      const igual = await repeticao();
      if (igual) return igual;
      if (err instanceof RecusaCaixa) return err.recusa;
    }
    throw err;
  }
}

/** `empresaDaLoja` pede o client de transação: fora dela, o mesmo cálculo, pelo client escopado. */
const empresaDaLojaLida = (db: TenantPrismaClient, lojaId: string) => empresaDaLoja(db as unknown as Parameters<typeof empresaDaLoja>[0], lojaId);

const DESTINO_FECHADO = () =>
  fail("VALIDATION_ERROR", "A gaveta de destino não está com o turno aberto.", 422, "to_session_id");

export type GavetaDeDestinoView = {
  session_id: string;
  establishment_id: string;
  establishment_name: string;
  register_number: number;
};

/**
 * C180: passa dinheiro da gaveta deste turno para a de outro turno aberto, de outro caixa, numa loja ativa da mesma
 * empresa (pode ser a mesma loja). Sai da gaveta de origem e entra na de destino, cada movimento no turno do seu lado.
 * A permissão é a da sangria na origem; não é preciso enxergar a loja de destino.
 */
export async function transferirEntreGavetasAction(
  db: TenantPrismaClient,
  ator: Ator,
  sessionId: string,
  input: { operation_key: string; to_session_id: string; amount: number; notes?: string | null },
): Promise<ActionResult<TransferenciaView>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "passar dinheiro entre gavetas");
  if (neg) return neg;
  escritaComDataDeHoje(); // a passagem grava com o instante de agora
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return SEM_CHAVE();

  const sessao = await db.cashSession.findFirst({
    where: { id: String(sessionId ?? "") },
    include: { establishment: { select: { name: true } }, cash_register: { select: { number: true } } },
  });
  if (!sessao) return NAO_ACHADO("Turno");
  const negLoja = await exigir(db, ator, "vendedor_da_loja", "passar dinheiro entre gavetas", sessao.establishment_id);
  if (negLoja) return negLoja;
  // Na loja com Caixa, é de quem abriu o turno ou do gestor da loja (a mesma regra da sangria).
  if (
    sessao.opened_by_user_id !== ator.id &&
    !pode(await papelDoEmporio(db, ator), "gestor_da_loja", sessao.establishment_id) &&
    (await soDeQuemAbriu(db, ator, sessao.establishment_id))
  ) {
    return SO_QUEM_ABRIU_SANGRIA_GAVETA();
  }

  const repeticao = async (): Promise<ActionResult<TransferenciaView> | null> => {
    const t = await db.cashTransfer.findFirst({ where: { operation_key: chave }, include: COM_TARIFA });
    if (!t) return null;
    if (t.from_cash_register_id !== sessao.cash_register_id || !t.to_cash_register_id) return CHAVE_USADA();
    return ok(viewDaTransferencia(t, true));
  };
  const gravada = await repeticao();
  if (gravada) return gravada;

  if (sessao.closed_at) return TURNO_ENCERRADO();
  if (!numero(input.amount) || centavos(input.amount) <= 0) {
    return fail("VALIDATION_ERROR", "O valor da transferência deve ser maior que zero.", 422, "amount");
  }
  const valorCent = centavos(input.amount);
  const notas = texto(input.notes);

  const destinoId = texto(input.to_session_id);
  if (!destinoId) return fail("VALIDATION_ERROR", "Escolha a gaveta de destino.", 422, "to_session_id");
  if (destinoId === sessao.id) return fail("VALIDATION_ERROR", "Escolha outra gaveta.", 422, "to_session_id");
  const destino = await db.cashSession.findFirst({
    where: { id: destinoId },
    include: { establishment: { select: { name: true, archived_at: true } }, cash_register: { select: { number: true } } },
  });
  if (!destino || destino.closed_at || destino.establishment.archived_at) return DESTINO_FECHADO();
  if (destino.cash_register_id === sessao.cash_register_id) return fail("VALIDATION_ERROR", "Escolha outra gaveta.", 422, "to_session_id");
  if ((await empresaDaLojaLida(db, destino.establishment_id)) !== (await empresaDaLojaLida(db, sessao.establishment_id))) {
    return fail("EMPRESAS_DIFERENTES", "A gaveta de destino é de outra empresa.", 409, "to_session_id");
  }

  try {
    const t = await runSerializableTenantTransaction(db, async (tx) => {
      const aberta = await tx.cashSession.findFirst({ where: { id: sessao.id, open_register_id: { not: null } }, select: { id: true } });
      if (!aberta) throw new RecusaCaixa(TURNO_ENCERRADO());
      // O destino pode ter encerrado entre a lista e o envio: confere de novo, dentro da transação.
      const destinoAberto = await tx.cashSession.findFirst({ where: { id: destino.id, open_register_id: { not: null } }, select: { id: true } });
      if (!destinoAberto) throw new RecusaCaixa(DESTINO_FECHADO());
      if ((await saldoDoCaixa(tx as unknown as TenantPrismaClient, sessao.cash_register_id)) < valorCent) {
        throw new RecusaCaixa(SEM_DINHEIRO("amount"));
      }
      const agora = new Date();
      const transf = await tx.cashTransfer.create({
        data: scoped({
          operation_key: chave,
          from_establishment_id: sessao.establishment_id,
          from_cash_register_id: sessao.cash_register_id,
          to_establishment_id: destino.establishment_id,
          to_cash_register_id: destino.cash_register_id,
          amount: valorCent / 100,
          notes: notas,
          created_by_user_id: ator.id,
          created_at: agora,
        }),
      });
      const comum = { amount: valorCent / 100, origin: "transferencia" as const, occurred_at: agora, cash_transfer_id: transf.id, notes: notas, created_by_user_id: ator.id };
      await tx.cashMovement.create({
        data: scoped({
          ...comum,
          establishment_id: sessao.establishment_id,
          cash_register_id: sessao.cash_register_id,
          cash_session_id: sessao.id,
          direction: "saida" as const,
        }),
      });
      await tx.cashMovement.create({
        data: scoped({
          ...comum,
          establishment_id: destino.establishment_id,
          cash_register_id: destino.cash_register_id,
          cash_session_id: destino.id,
          direction: "entrada" as const,
        }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "caixa.transferir_gaveta",
        establishment_id: sessao.establishment_id,
        target_type: "caixa",
        target_id: transf.id,
        summary: `Passou ${dinheiro(valorCent / 100)} do Caixa ${sessao.cash_register.number} da ${sessao.establishment.name} para o Caixa ${destino.cash_register.number} da ${destino.establishment.name}`,
      });
      return tx.cashTransfer.findFirstOrThrow({ where: { id: transf.id }, include: COM_TARIFA });
    });
    return ok(viewDaTransferencia(t, false));
  } catch (err) {
    if (err instanceof RecusaCaixa || ehErroUnico(err)) {
      const igual = await repeticao();
      if (igual) return igual;
      if (err instanceof RecusaCaixa) return err.recusa;
    }
    throw err;
  }
}

/** C180: os turnos abertos dos outros caixas das lojas da mesma empresa do turno, para escolher a gaveta de destino. */
export async function listarGavetasDeDestinoAction(
  db: TenantPrismaClient,
  ator: Ator,
  sessionId: string,
): Promise<ActionResult<GavetaDeDestinoView[]>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "ver as gavetas de destino");
  if (neg) return neg;
  const sessao = await db.cashSession.findFirst({
    where: { id: String(sessionId ?? "") },
    select: { cash_register_id: true, establishment_id: true },
  });
  if (!sessao) return NAO_ACHADO("Turno");
  const negLoja = await exigir(db, ator, "vendedor_da_loja", "ver as gavetas de destino", sessao.establishment_id);
  if (negLoja) return negLoja;
  const turnos = await db.cashSession.findMany({
    where: {
      open_register_id: { not: null },
      cash_register_id: { not: sessao.cash_register_id },
      establishment: { company_id: await empresaDaLojaLida(db, sessao.establishment_id), archived_at: null },
    },
    include: { establishment: { select: { name: true } }, cash_register: { select: { number: true } } },
  });
  return ok(
    turnos
      .map((s) => ({
        session_id: s.id,
        establishment_id: s.establishment_id,
        establishment_name: s.establishment.name,
        register_number: s.cash_register.number,
      }))
      .sort((a, b) => a.establishment_name.localeCompare(b.establishment_name, "pt-BR") || a.register_number - b.register_number),
  );
}

/**
 * Encerrar: o operador conta tudo, separa o malote para o gerente (na hora ou
 * aguardando, Q695) e o resto fica na gaveta como troco do próximo turno. Encerra
 * quem abriu, o gestor da loja, ou qualquer um da loja quando ela não tem Caixa.
 */
export async function encerrarTurnoAction(
  db: TenantPrismaClient,
  ator: Ator,
  sessionId: string,
  input: { operation_key: string; counted: number; justification?: string | null; malote_amount: number },
  opts: RelogioInterno = {},
): Promise<ActionResult<TurnoGravadoView>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "encerrar o caixa");
  if (neg) return neg;
  escritaComDataDeHoje(); // a contagem, o malote e a diferença gravam com o instante de agora
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return SEM_CHAVE();
  // Q680: os vencidos por este fechamento são os da gaveta com `decided_at` igual ao `closed_at`.
  const repeticao = async () => {
    const r = await turnoGravado(db, ator, { close_operation_key: chave }, { id: String(sessionId ?? "") });
    if (!r?.ok || !r.data.closed_at) return r;
    const vencidos = await pedidosDaGaveta(db, r.data.cash_register_id, { status: "vencido", decided_at: new Date(r.data.closed_at) });
    return ok({ ...r.data, expired_payment_requests: vencidos.length });
  };
  const gravado = await repeticao();
  if (gravado) return gravado;

  const sessao = await db.cashSession.findFirst({
    where: { id: String(sessionId ?? "") },
    include: { establishment: { select: { name: true } }, cash_register: { select: { number: true } } },
  });
  if (!sessao) return NAO_ACHADO("Turno");
  const negLoja = await exigir(db, ator, "vendedor_da_loja", "encerrar o caixa", sessao.establishment_id);
  if (negLoja) return negLoja;
  if (sessao.closed_at) return (await repeticao()) ?? TURNO_ENCERRADO();
  const papel = await papelDoEmporio(db, ator);
  if (
    sessao.opened_by_user_id !== ator.id &&
    !pode(papel, "gestor_da_loja", sessao.establishment_id) &&
    (await soDeQuemAbriu(db, ator, sessao.establishment_id))
  ) {
    return SO_QUEM_ABRIU();
  }
  const cont = contado(input.counted);
  if (!cont.ok) return cont;
  const contadoCent = cont.data;
  if (!numero(input.malote_amount) || centavos(input.malote_amount) < 0) {
    return fail("VALIDATION_ERROR", "Informe o valor do malote (zero ou mais).", 422, "malote_amount");
  }
  const maloteCent = centavos(input.malote_amount);
  if (maloteCent > contadoCent) return MALOTE_GRANDE();
  const justificativa = texto(input.justification);
  let vencidos: PedidoVencido[] = [];

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const agora = opts.agora ?? new Date();
      const fechou = await tx.cashSession.updateMany({
        where: { id: sessao.id, open_register_id: { not: null } },
        data: { open_register_id: null, closed_at: agora, closed_by_user_id: ator.id, close_operation_key: chave },
      });
      if (fechou.count === 0) throw new RecusaCaixa(TURNO_ENCERRADO());
      const esperadoCent = await saldoDoCaixa(tx as unknown as TenantPrismaClient, sessao.cash_register_id);
      const contagem = await contarCaixa(tx, ator, {
        establishment_id: sessao.establishment_id,
        cash_register_id: sessao.cash_register_id,
        cash_session_id: sessao.id,
        kind: "encerramento",
        esperadoCent,
        contadoCent,
        justificativa,
        agora,
      });
      await tx.cashSession.update({
        where: { id: sessao.id },
        data: { closing_expected: esperadoCent / 100, closing_counted: contadoCent / 100, malote_amount: maloteCent / 100 },
      });
      const naHora = maloteCent > 0 && !(await lojaPedeConfirmacao(tx, sessao.establishment_id));
      if (maloteCent > 0) {
        const malote = await tx.cashHandover.create({
          data: scoped({
            ...(naHora ? recebidaNaHora(ator, maloteCent, agora) : {}),
            establishment_id: sessao.establishment_id,
            cash_register_id: sessao.cash_register_id,
            cash_session_id: sessao.id,
            kind: "malote" as const,
            amount: maloteCent / 100,
            operation_key: chaveDoMalote(sessao.id),
            created_by_user_id: ator.id,
            created_at: agora,
          }),
        });
        await tx.cashMovement.create({
          data: scoped({
            establishment_id: sessao.establishment_id,
            cash_register_id: sessao.cash_register_id,
            cash_session_id: sessao.id,
            cash_handover_id: malote.id,
            direction: "saida" as const,
            amount: maloteCent / 100,
            origin: "malote" as const,
            occurred_at: agora,
            created_by_user_id: ator.id,
          }),
        });
        if (naHora) await entrarNoDestino(tx, ator, malote, maloteCent, agora);
      }
      await registrarNoHistorico(tx, ator, {
        action: "caixa.encerrar",
        establishment_id: sessao.establishment_id,
        target_type: "turno",
        target_id: sessao.id,
        summary:
          `Encerrou o Caixa ${sessao.cash_register.number} da ${sessao.establishment.name}: contou ${dinheiro(contadoCent / 100)}, ${fraseDaDiferenca(contagem.diffCent)}` +
          (maloteCent > 0 ? `, malote de ${dinheiro(maloteCent / 100)}` : "") +
          (naHora ? ", que entrou na hora" : ""),
      });
      // Q680: o pedido pela gaveta vence com o caixa, inteiro, mesmo com outras origens.
      vencidos = await pedidosDaGaveta(tx, sessao.cash_register_id, { status: "pendente" });
      for (const p of vencidos) {
        await tx.emporioPaymentRequest.update({
          where: { id: p.id },
          data: { status: "vencido", reason: MOTIVO_DO_VENCIMENTO, decided_at: agora },
        });
        await registrarNoHistorico(tx, ator, {
          action: "pagamento.vencer",
          establishment_id: p.establishment_id ?? sessao.establishment_id,
          target_type: "pedido_pagamento",
          target_id: p.id,
          summary: `Cancelou o pedido de pagamento de ${p.entry_ids.length} conta(s), ${dinheiro(Number(p.total))}: o Caixa ${sessao.cash_register.number} da ${sessao.establishment.name} foi fechado antes da aprovação`,
        });
      }
    });
    try {
      await avisarSolicitanteDoVencimento(db, vencidos);
    } catch (err) {
      console.warn("[emporio] o caixa fechou, mas o aviso dos pedidos vencidos falhou", err);
    }
    const fechado = await turnoPorId(db, ator, sessao.id, false);
    return fechado.ok ? ok({ ...fechado.data, expired_payment_requests: vencidos.length }) : fechado;
  } catch (err) {
    // A mesma chave em paralelo: a segunda encontra o turno já fechado pela
    // primeira e devolve o encerramento dela, não SESSION_CLOSED.
    if (err instanceof RecusaCaixa || ehErroUnico(err)) {
      const igual = await repeticao();
      if (igual) return igual;
      if (err instanceof RecusaCaixa) return err.recusa;
    }
    throw err;
  }
}

/**
 * O gerente confirma o valor recebido de uma sangria ou de um malote: só então
 * ele entra em "Com a gerência". A diferença fica na entrega e vira "Diferença
 * de caixa" (despesa se faltou, receita se sobrou), como na conferência (Q93).
 */
export async function confirmarEntregaAction(
  db: TenantPrismaClient,
  ator: Ator,
  handoverId: string,
  input: { operation_key: string; received_amount: number; notes?: string | null },
  opts: RelogioInterno = {},
): Promise<ActionResult<EntregaView & { replayed: boolean }>> {
  // C179: o gestor da loja ou o Financeiro (e quem tem a conta toda) confirma; o Caixa nunca.
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "confirmar o dinheiro recebido");
  if (neg) return neg;
  escritaComDataDeHoje(); // a entrada na gerência e a diferença gravam com o instante de agora
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return SEM_CHAVE();
  const repeticao = () => entregaGravada(db, ator, { confirm_operation_key: chave }, { id: String(handoverId ?? "") });
  const gravada = await repeticao();
  if (gravada) return gravada;

  const entrega = await db.cashHandover.findFirst({ where: { id: String(handoverId ?? "") }, include: INCLUDE_ENTREGA });
  if (!entrega || !(await lojaVisivel(db, ator, entrega.establishment_id))) return NAO_ACHADO("Entrega");
  const negLoja = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "confirmar o dinheiro recebido", entrega.establishment_id);
  if (negLoja) return negLoja;
  if (entrega.undone_at) return (await repeticao()) ?? ENTREGA_DESFEITA();
  if (entrega.confirmed_at) return (await repeticao()) ?? JA_CONFIRMADA();
  if (!numero(input.received_amount) || centavos(input.received_amount) < 0) {
    return fail("VALIDATION_ERROR", "Informe quanto foi recebido (zero ou mais).", 422, "received_amount");
  }
  const recebidoCent = centavos(input.received_amount);
  const valorCent = centavos(decToNum(entrega.amount) ?? 0);
  const diffCent = recebidoCent - valorCent;
  const notas = texto(input.notes);
  if (diffCent !== 0 && !notas) {
    return fail(
      "VALIDATION_ERROR",
      `O valor recebido tem ${diffCent > 0 ? "sobra" : "falta"} de ${brl(Math.abs(diffCent) / 100)}: diga o motivo.`,
      422,
      "notes",
    );
  }

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const agora = opts.agora ?? new Date();
      const confirmou = await tx.cashHandover.updateMany({
        where: { id: entrega.id, confirmed_at: null, undone_at: null },
        data: {
          confirmed_at: agora,
          confirmed_by_user_id: ator.id,
          confirm_operation_key: chave,
          received_amount: recebidoCent / 100,
          difference: diffCent / 100,
          confirm_notes: notas,
        },
      });
      if (confirmou.count === 0) {
        const atual = await tx.cashHandover.findFirst({ where: { id: entrega.id }, select: { undone_at: true } });
        throw new RecusaCaixa(atual?.undone_at ? ENTREGA_DESFEITA() : JA_CONFIRMADA());
      }
      if (recebidoCent > 0) await entrarNoDestino(tx, ator, entrega, recebidoCent, agora, notas);
      if (diffCent !== 0) {
        await createLinkedEntry(tx, {
          emporio_cost_center_id: await idDoCentroDeSistema(
            tx,
            chaveDeSistemaPara(CATEGORIA_DIFERENCA_CAIXA, diffCent > 0 ? "income" : "expense"),
          ),
          entry_type: diffCent > 0 ? "income" : "expense",
          category: CATEGORIA_DIFERENCA_CAIXA,
          amount: Math.abs(diffCent) / 100,
          related_module: "emporio",
          related_id: entrega.id,
          occurred_at: agora,
          status: "paid",
          establishment_id: entrega.establishment_id,
          payment_method: "dinheiro",
        });
      }
      await registrarNoHistorico(tx, ator, {
        action: "caixa.confirmar_entrega",
        establishment_id: entrega.establishment_id,
        target_type: "entrega",
        target_id: entrega.id,
        summary:
          `Confirmou ${dinheiro(recebidoCent / 100)} recebidos d${entrega.kind === "sangria" ? "a sangria" : "o malote"} de ${dinheiro(valorCent / 100)} do Caixa ${entrega.cash_register.number} da ${entrega.establishment.name}` +
          (entrega.bank_account ? ` na conta ${entrega.bank_account.name}` : "") +
          (diffCent !== 0 ? `, ${fraseDaDiferenca(diffCent)}` : ""),
      });
    });
    return entregaPorId(db, entrega.id, false);
  } catch (err) {
    // A mesma chave em paralelo: a segunda acha a entrega já confirmada pela primeira e devolve essa confirmação.
    if (err instanceof RecusaCaixa || ehErroUnico(err)) {
      const igual = await repeticao();
      if (igual) return igual;
      if (err instanceof RecusaCaixa) return err.recusa;
    }
    throw err;
  }
}

/**
 * Desfazer a sangria errada (Q703), com o turno aberto: a que entrou na hora ou a pendente, nunca a que
 * alguém confirmou. Quem fez ou o gestor da loja. Grava os movimentos inversos; nada é apagado.
 */
export async function desfazerSangriaAction(
  db: TenantPrismaClient,
  ator: Ator,
  handoverId: string,
): Promise<ActionResult<EntregaView & { replayed: boolean }>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "desfazer uma sangria");
  if (neg) return neg;
  escritaComDataDeHoje(); // os movimentos inversos gravam com o instante de agora

  const entrega = await db.cashHandover.findFirst({
    where: { id: String(handoverId ?? "") },
    include: { establishment: { select: { name: true } }, cash_register: { select: { number: true } }, cash_session: { select: { closed_at: true } } },
  });
  if (!entrega || !(await lojaVisivel(db, ator, entrega.establishment_id))) return NAO_ACHADO("Entrega");
  const negLoja = await exigir(db, ator, "vendedor_da_loja", "desfazer uma sangria", entrega.establishment_id);
  if (negLoja) return negLoja;
  if (entrega.created_by_user_id !== ator.id && !pode(await papelDoEmporio(db, ator), "gestor_da_loja", entrega.establishment_id)) {
    return fail("FORBIDDEN", "Só quem fez a sangria ou o gestor da loja pode desfazer.", 403);
  }
  if (entrega.undone_at) return entregaPorId(db, entrega.id, true);
  if (entrega.kind !== "sangria") return fail("NAO_E_SANGRIA", "Só a sangria pode ser desfeita. O malote do fechamento não.", 409);
  if (entrega.cash_session.closed_at) return TURNO_ENCERRADO();

  try {
    const repetida = await runSerializableTenantTransaction(db, async (tx) => {
      const atual = await tx.cashHandover.findFirstOrThrow({ where: { id: entrega.id } });
      if (atual.undone_at) return true;
      const aberta = await tx.cashSession.findFirst({ where: { id: atual.cash_session_id, open_register_id: { not: null } }, select: { id: true } });
      if (!aberta) throw new RecusaCaixa(TURNO_ENCERRADO());
      if (centavos(decToNum(atual.difference) ?? 0) !== 0) {
        throw new RecusaCaixa(fail("SANGRIA_COM_DIFERENCA", "Esta sangria foi confirmada com valor diferente e não pode ser desfeita.", 409));
      }
      // Q703: com a chave de confirmação, o dinheiro já está com quem recebeu.
      if (atual.confirm_operation_key !== null) {
        throw new RecusaCaixa(fail("SANGRIA_CONFIRMADA", "Esta sangria já foi confirmada por quem recebeu e não pode ser desfeita.", 409));
      }
      const originais = await tx.cashMovement.findMany({ where: { cash_handover_id: atual.id, reverses_movement_id: null } });
      const saida = originais.find((m) => m.direction === "saida");
      if (!saida) throw new Error("Sangria sem a saída da gaveta.");
      const entrada = originais.find((m) => m.direction === "entrada");
      if (entrada) {
        const leitor = tx as unknown as TenantPrismaClient;
        const saldo = entrada.bank_account_id
          ? ((await saldosDasContas(leitor)).get(entrada.bank_account_id) ?? 0)
          : await saldoDaGerencia(leitor, atual.establishment_id);
        if (saldo < centavos(decToNum(entrada.amount) ?? 0)) {
          throw new RecusaCaixa(fail("SEM_SALDO_NO_DESTINO", "O dinheiro desta sangria já saiu do destino: não dá para desfazer.", 409));
        }
        if (entrada.reconciled_at) {
          throw new RecusaCaixa(
            fail("MOVIMENTO_CONCILIADO", "A entrada desta sangria na conta já foi conciliada com o extrato: desfaça a conciliação antes.", 409),
          );
        }
      }

      const agora = new Date();
      const carimbou = await tx.cashHandover.updateMany({
        where: { id: atual.id, undone_at: null },
        data: { undone_at: agora, undone_by_user_id: ator.id },
      });
      if (carimbou.count === 0) return true;
      const comum = {
        cash_handover_id: atual.id,
        origin: "sangria" as const,
        occurred_at: agora,
        notes: atual.notes ? `Sangria desfeita: ${atual.notes}` : "Sangria desfeita",
        created_by_user_id: ator.id,
      };
      await tx.cashMovement.create({
        data: scoped({
          ...comum,
          establishment_id: saida.establishment_id,
          cash_register_id: saida.cash_register_id,
          cash_session_id: saida.cash_session_id,
          direction: "entrada" as const,
          amount: saida.amount,
          reverses_movement_id: saida.id,
        }),
      });
      if (entrada) {
        await tx.cashMovement.create({
          data: scoped({
            ...comum,
            origin: entrada.origin,
            bank_account_id: entrada.bank_account_id,
            manager_establishment_id: entrada.manager_establishment_id,
            direction: "saida" as const,
            amount: entrada.amount,
            reverses_movement_id: entrada.id,
          }),
        });
      }
      await registrarNoHistorico(tx, ator, {
        action: "caixa.desfazer_sangria",
        establishment_id: atual.establishment_id,
        target_type: "entrega",
        target_id: atual.id,
        summary: `Desfez a sangria de ${dinheiro(decToNum(atual.amount) ?? 0)} do Caixa ${entrega.cash_register.number} da ${entrega.establishment.name}`,
      });
      return false;
    });
    return entregaPorId(db, entrega.id, repetida);
  } catch (err) {
    if (err instanceof RecusaCaixa) return err.recusa;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Leituras
// ---------------------------------------------------------------------------

/** Meia-noite de hoje em São Paulo (o mesmo critério das vendas do dia do Caixa). */
function inicioDeHojeEmSaoPaulo(): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return new Date(`${ymd}T00:00:00-03:00`);
}

/** O Caixa só lê o turno aberto agora ou aberto hoje. */
async function soTurnosDeHoje(db: TenantPrismaClient, ator: Ator): Promise<Record<string, unknown> | null> {
  if ((await papelDoEmporio(db, ator)).papel !== "caixa") return null;
  return { OR: [{ open_register_id: { not: null } }, { opened_at: { gte: inicioDeHojeEmSaoPaulo() } }] };
}

export async function listarEntregasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; status?: string; limit?: number; page?: number; per_page?: number; order?: "asc" | "desc"; company_id?: string } = {},
): Promise<ActionResult<{ linhas: EntregaView[]; total: number; page: number; per_page: number }>> {
  const neg = await exigirUma(db, ator, ["gestor_da_loja", "dinheiro"], "ver as entregas do caixa", opts.establishment_id);
  if (neg) return neg;
  const rec = await recorteDaEmpresa(db, opts.company_id);
  if (!rec.ok) return rec;
  const status = opts.status ?? "pending";
  if (status !== "pending" && status !== "confirmed") {
    return fail("VALIDATION_ERROR", "Escolha a situação: pending ou confirmed.", 422, "status");
  }
  // A ordem natural: as pendentes da mais antiga (a que espera há mais tempo), as confirmadas da mais nova.
  const pg = lerPagina({ ...opts, order: opts.order ?? (status === "pending" ? "asc" : "desc") }, "entregas");
  if (!pg.ok) return pg;
  const visiveis = cruzarLojas(await lojasDoAtor(db, ator), rec.data ? rec.data.lojas : null);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  // Só as lojas em que o ator é gestor ou tem a permissão de dinheiro (vê a loja não basta): o filtro vai na consulta, para o
  // total e as páginas contarem só o que a tela mostra (antes a tela filtrava depois de paginar).
  const papel = await papelDoEmporio(db, ator);
  const lojasComAcesso = visiveis ? [...visiveis].filter((id) => pode(papel, "gestor_da_loja", id) || pode(papel, "dinheiro", id)) : null;
  const where = {
    ...(opts.establishment_id ? { establishment_id: opts.establishment_id } : lojasComAcesso ? { establishment_id: { in: lojasComAcesso } } : {}),
    ...(status === "pending" ? { confirmed_at: null, undone_at: null } : { confirmed_at: { not: null } }),
  };
  const total = await db.cashHandover.count({ where });
  const { page, skip, take } = recortar(total, pg.data);
  const linhas = await db.cashHandover.findMany({
    where,
    include: INCLUDE_ENTREGA,
    orderBy: [{ created_at: pg.data.order }, { id: pg.data.order }],
    skip,
    take,
  });
  return ok({ linhas: linhas.map(viewDaEntrega), total, page, per_page: pg.data.porPagina });
}

export async function listarTurnosAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; status?: string } = {},
): Promise<ActionResult<TurnoView[]>> {
  const semFiscal = await recusarFiscal(db, ator, "os turnos de caixa");
  if (semFiscal) return semFiscal;
  if (opts.status !== undefined && opts.status !== "open" && opts.status !== "closed") {
    return fail("VALIDATION_ERROR", "Escolha a situação: open ou closed.", 422, "status");
  }
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) {
    return fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");
  }
  const hoje = await soTurnosDeHoje(db, ator);
  return ok(
    await viewsDosTurnos(db, ator, {
      ...(opts.establishment_id ? { establishment_id: opts.establishment_id } : visiveis ? { establishment_id: { in: [...visiveis] } } : {}),
      ...(opts.status === "open" ? { open_register_id: { not: null } } : opts.status === "closed" ? { closed_at: { not: null } } : {}),
      ...(hoje ?? {}),
      ...(await osQueAbriu(db, ator)),
    }),
  );
}

export async function lerTurnoAction(db: TenantPrismaClient, ator: Ator, sessionId: string): Promise<ActionResult<TurnoLidoView>> {
  const semFiscal = await recusarFiscal(db, ator, "os turnos de caixa");
  if (semFiscal) return semFiscal;
  const hoje = await soTurnosDeHoje(db, ator);
  const s = await db.cashSession.findFirst({
    where: { id: String(sessionId ?? ""), ...(hoje ?? {}), ...(await osQueAbriu(db, ator)) },
    select: { id: true, establishment_id: true },
  });
  if (!s || !(await lojaVisivel(db, ator, s.establishment_id))) return NAO_ACHADO("Turno");
  const [t] = await viewsDosTurnos(db, ator, { id: s.id }, 1);
  if (!t) return NAO_ACHADO("Turno");
  const pendentes = t.status === "open" ? await pedidosDaGaveta(db, t.cash_register_id, { status: "pendente" }) : [];
  return ok({ ...t, pending_payment_requests: pendentes.length });
}
