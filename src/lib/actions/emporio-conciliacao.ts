import { createHash } from "node:crypto";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { exigir, exigirUma } from "@/lib/emporio/papel";
import { isSerializableConflict, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { diaIsoEmBrasilia, ehDataCalendario, periodoDeDatasEmSaoPaulo, somarDiasCalendario } from "@/lib/dia-calendario";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { descricaoDoMovimento } from "@/lib/actions/emporio-financeiro";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { lerOfx } from "@/lib/emporio/ofx";
import { empresaDaConta, guardaDoPeriodo, semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import type { Ator } from "@/lib/actions/emporio-catalogo";

/**
 * Meu Empório, Entrega 5 (C43 a C46, C50): a importação do extrato OFX. O Tibé não guarda o arquivo: guarda o
 * resumo da importação e as linhas do extrato (situação `aberta`). Nada aqui cria `CashMovement`, `FinancialEntry`
 * nem `FinancialPayment`: importar só traz o que o banco diz; casar com o que o Tibé tem é outra etapa.
 * A permissão é a de carimbar o extrato (`dinheiro`).
 */

/** O limite do conteúdo, em BYTES (UTF-8) do texto recebido: 2 MiB. */
export const OFX_TAMANHO_MAXIMO = 2 * 1024 * 1024;

export type ImportacaoView = {
  id: string;
  bank_account_id: string;
  file_name: string;
  format: "ofx1" | "ofx2";
  period_start: string | null;
  period_end: string | null;
  bank_balance: number | null;
  bank_balance_on: string | null;
  new_lines: number;
  repeated_lines: number;
  created_at: string;
};

/** Q683: `balance_skipped` só vem preenchido quando o saldo do arquivo cai num mês fechado. */
export type ImportacaoFeitaView = ImportacaoView & {
  balance_skipped: { balance_on: string; bank_balance: number; message: string } | null;
};

type LinhaDaImportacao = {
  id: string;
  bank_account_id: string;
  file_name: string;
  format: "ofx1" | "ofx2";
  period_start: Date | null;
  period_end: Date | null;
  bank_balance: unknown;
  bank_balance_on: Date | null;
  new_lines: number;
  repeated_lines: number;
  created_at: Date;
};

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const diaBr = (iso: string) => iso.split("-").reverse().join("/");
const diaDeCalendario = (iso: string) => new Date(`${iso}T00:00:00Z`);

function viewDaImportacao(i: LinhaDaImportacao): ImportacaoView {
  return {
    id: i.id,
    bank_account_id: i.bank_account_id,
    file_name: i.file_name,
    format: i.format,
    period_start: dia(i.period_start),
    period_end: dia(i.period_end),
    bank_balance: i.bank_balance == null ? null : (decToNum(i.bank_balance as never) ?? 0),
    bank_balance_on: dia(i.bank_balance_on),
    new_lines: i.new_lines,
    repeated_lines: i.repeated_lines,
    created_at: isoOrNull(i.created_at) as string,
  };
}

class RecusaDaImportacao extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa da importação");
  }
}

const CONTA_NAO_ACHADA = () => fail("NOT_FOUND", "Conta não encontrada.", 404, "bank_account_id");

/** Finais de linha unificados e sem BOM nem espaço final: o mesmo extrato baixado em Windows e em Linux dá o mesmo hash. */
const normalizar = (c: string) => c.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trimEnd();

export async function importarOfxAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  input: { file_name?: string; content?: string },
): Promise<ActionResult<ImportacaoFeitaView>> {
  const neg = await exigir(db, ator, "dinheiro", "importar o extrato do banco");
  if (neg) return neg;

  const nome = typeof input?.file_name === "string" ? input.file_name.trim() : "";
  if (!nome) return fail("VALIDATION_ERROR", "Informe o nome do arquivo.", 422, "file_name");
  if (nome.length > 200) return fail("VALIDATION_ERROR", "O nome do arquivo deve ter até 200 caracteres.", 422, "file_name");
  const conteudo = input?.content;
  if (typeof conteudo !== "string" || !conteudo.trim()) return fail("VALIDATION_ERROR", "O arquivo OFX está vazio.", 422, "file");
  if (Buffer.byteLength(conteudo, "utf8") > OFX_TAMANHO_MAXIMO) {
    return fail("FILE_TOO_LARGE", "O arquivo passa de 2 MB. Exporte um período menor no banco.", 422, "file");
  }
  if (typeof contaId !== "string" || !contaId || !(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }))) {
    return CONTA_NAO_ACHADA();
  }

  // C109: importar só traz o que o banco diz; nenhum dinheiro muda. A guarda lá embaixo não recusa, só decide o saldo (Q683).
  semEfeitoNoPeriodo("importar o extrato não cria nem altera dinheiro: as linhas entram abertas, sem carimbo");
  const lido = lerOfx(conteudo);
  if (!lido.ok) return lido;
  const ofx = lido.data;
  const sha256 = createHash("sha256").update(normalizar(conteudo)).digest("hex");
  const ref = ofx.account.bankId ? `${ofx.account.bankId}:${ofx.account.acctId}` : ofx.account.acctId;

  try {
    const criada = await runSerializableTenantTransaction(db, async (tx) => {
      const leitor = tx as unknown as TenantPrismaClient;
      const conta = await leitor.bankAccount.findFirst({ where: { id: contaId }, select: { id: true, name: true, ofx_account_ref: true } });
      if (!conta) throw new RecusaDaImportacao(CONTA_NAO_ACHADA());

      const repetido = await tx.emporioBankStatementImport.findFirst({ where: { bank_account_id: contaId, sha256 }, select: { file_name: true } });
      if (repetido) {
        throw new RecusaDaImportacao(
          fail("IMPORT_REPEATED", `Este arquivo já foi importado nesta conta (como ${repetido.file_name}). Nada foi alterado.`, 409, "file"),
        );
      }

      if (conta.ofx_account_ref && conta.ofx_account_ref !== ref) {
        throw new RecusaDaImportacao(
          fail("OFX_OTHER_ACCOUNT", "Este arquivo é de outra conta bancária: o identificador não bate com o desta conta. Nada foi importado.", 422, "file"),
        );
      }
      const ligouAConta = !conta.ofx_account_ref;
      if (ligouAConta) {
        await tx.bankAccount.update({ where: { id: contaId }, data: { ofx_account_ref: ref } });
        await registrarNoHistorico(tx, ator, {
          action: "conciliacao.conta_do_arquivo",
          target_type: "conta",
          target_id: contaId,
          summary: `Ligou a conta ${conta.name} ao identificador ${ref} do extrato do banco`,
        });
      }

      const jaExistem = new Set(
        (await tx.emporioBankStatementLine.findMany({
          where: { bank_account_id: contaId, fitid: { in: ofx.transactions.map((t) => t.fitid) } },
          select: { fitid: true },
        })).map((l) => l.fitid),
      );
      const novas = ofx.transactions.filter((t) => !jaExistem.has(t.fitid));
      const repetidas = ofx.transactions.length - novas.length;

      // Q683: saldo de mês fechado não é gravado em nenhum dos dois lugares; as linhas entram.
      const saldoPulado = ofx.ledger
        ? !(await guardaDoPeriodo(tx, [{ companyId: await empresaDaConta(tx, contaId), data: ofx.ledger.on, tipo: "financeiro", field: "file" }])).ok
        : false;
      const ledger = saldoPulado ? null : ofx.ledger;

      const imp = await tx.emporioBankStatementImport.create({
        data: scoped({
          bank_account_id: contaId,
          file_name: nome,
          sha256,
          format: ofx.format,
          period_start: ofx.period ? diaDeCalendario(ofx.period.start) : null,
          period_end: ofx.period ? diaDeCalendario(ofx.period.end) : null,
          bank_balance: ledger ? ledger.balance : null,
          bank_balance_on: ledger ? diaDeCalendario(ledger.on) : null,
          new_lines: novas.length,
          repeated_lines: repetidas,
          created_by_user_id: ator.id,
        }),
      });

      if (novas.length > 0) {
        await tx.emporioBankStatementLine.createMany({
          data: novas.map((t) =>
            scoped({
              import_id: imp.id,
              bank_account_id: contaId,
              fitid: t.fitid,
              posted_on: diaDeCalendario(t.postedOn),
              amount: t.amount,
              trn_type: t.trnType,
              description: t.description,
            }),
          ),
          skipDuplicates: true,
        });
      }

      if (ledger) {
        await tx.emporioBankBalanceCheck.create({
          data: scoped({
            bank_account_id: contaId,
            balance_on: diaDeCalendario(ledger.on),
            bank_balance: ledger.balance,
            source: "ofx" as const,
            notes: null,
            import_id: imp.id,
            created_by_user_id: ator.id,
          }),
        });
      }

      const saldo = ofx.ledger ? `, saldo do banco ${dinheiro(ofx.ledger.balance)} em ${diaBr(ofx.ledger.on)}` : "";
      const semSaldo = saldoPulado ? ", sem gravar o saldo (mês fechado)" : "";
      await registrarNoHistorico(tx, ator, {
        action: "conciliacao.importar",
        target_type: "conta",
        target_id: contaId,
        summary: `Importou o extrato ${nome} na conta ${conta.name}: ${novas.length} linha(s) nova(s), ${repetidas} já importada(s)${saldo}${semSaldo}`,
      });
      const pulado =
        saldoPulado && ofx.ledger
          ? {
              balance_on: ofx.ledger.on,
              bank_balance: ofx.ledger.balance,
              message: `O extrato entrou, mas o saldo de ${diaBr(ofx.ledger.on)} não foi gravado: o mês está fechado. Para gravá-lo, reabra o mês e informe o saldo.`,
            }
          : null;
      return { imp, pulado };
    });
    return ok({ ...viewDaImportacao(criada.imp as unknown as LinhaDaImportacao), balance_skipped: criada.pulado });
  } catch (err) {
    if (err instanceof RecusaDaImportacao) return err.recusa;
    if (isSerializableConflict(err)) return fail("IMPORT_CONFLICT", "Outra importação desta conta estava em andamento. Tente de novo.", 409, "file");
    // Dois envios simultâneos do mesmo arquivo: o segundo bate na unique e, ao reler, acha o primeiro.
    if ((err as { code?: unknown })?.code === "P2002") {
      const repetido = await db.emporioBankStatementImport.findFirst({ where: { bank_account_id: contaId, sha256 }, select: { file_name: true } });
      if (repetido) {
        return fail("IMPORT_REPEATED", `Este arquivo já foi importado nesta conta (como ${repetido.file_name}). Nada foi alterado.`, 409, "file");
      }
      return fail("IMPORT_CONFLICT", "Outra importação desta conta estava em andamento. Tente de novo.", 409, "file");
    }
    throw err;
  }
}

/** As importações da conta, da mais recente para a mais antiga. */
export async function listarImportacoesAction(db: TenantPrismaClient, ator: Ator, contaId: string): Promise<ActionResult<ImportacaoView[]>> {
  const neg = await exigirUma(db, ator, ["dinheiro", "conta"], "ver os extratos importados");
  if (neg) return neg;
  if (typeof contaId !== "string" || !contaId || !(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }))) {
    return CONTA_NAO_ACHADA();
  }
  const linhas = await db.emporioBankStatementImport.findMany({
    where: { bank_account_id: contaId },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
  });
  return ok(linhas.map((l) => viewDaImportacao(l as unknown as LinhaDaImportacao)));
}

// ---------------------------------------------------------------------------
// Pares (C47, C48): sugerir, confirmar, desfazer e ignorar. Nada aqui cria lançamento, baixa ou movimento:
// casar só liga a linha do banco ao que o Tibé já tem e carimba o lado do Tibé com a origem `ofx`.
// ---------------------------------------------------------------------------

/** A tolerância de data entre a linha do banco e o que o Tibé tem, em dias de calendário. */
export const DIAS_DE_TOLERANCIA = 3;
const MAXIMO_DE_PARES = 500;

type Leitor = TenantPrismaClient;
type KindDoAlvo = "movimento" | "cartao";

type Alvo = { kind: KindDoAlvo; id: string; dia: string; cent: number; descricao: string };
type LinhaAberta = { id: string; import_id: string; fitid: string; dia: string; cent: number; trn_type: string | null; description: string | null };

export type CandidatoView = { kind: KindDoAlvo; id: string; date: string; amount: number; description: string; days_apart: number };
export type LinhaSugeridaView = {
  id: string;
  import_id: string;
  fitid: string;
  posted_on: string;
  amount: number;
  trn_type: string | null;
  description: string | null;
  strong: boolean;
  candidates: CandidatoView[];
};
export type SemParView = { kind: KindDoAlvo; id: string; date: string; amount: number; description: string };
export type StatusDaLeitura = "aberta" | "casada" | "ignorada" | "todas";
export type ParDaLinhaView = SemParView & { matched_by: string | null; matched_at: string | null };
export type IgnoradaView = { reason: string | null; ignored_by: string | null; ignored_at: string | null };
/** Toda linha traz o seu `status`; `match` só na casada e `ignored` só na ignorada (nos outros casos, null). */
export type LinhaDoExtratoView = Omit<LinhaSugeridaView, never> & {
  status: "aberta" | "casada" | "ignorada";
  match: ParDaLinhaView | null;
  ignored: IgnoradaView | null;
};
export type SugestoesView = { lines: LinhaDoExtratoView[]; unmatched_movements: SemParView[] };

const centavos = (n: number) => Math.round(n * 100);
const reais = (c: number) => c / 100;
const diaDoDate = (d: Date) => d.toISOString().slice(0, 10);
const dias = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
const chaveDoAlvo = (a: { kind: KindDoAlvo; id: string }) => `${a.kind}:${a.id}`;

const SEM_ALVO_NO_LUGAR_DO_PAR = { statement_line: { is: null } } as const;

async function contaExiste(db: Leitor, contaId: unknown): Promise<boolean> {
  return typeof contaId === "string" && !!contaId && !!(await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true } }));
}

/**
 * Os movimentos e as parcelas de cartão da conta que ainda podem casar: sem carimbo, sem par. A parcela precisa já
 * ter caído (data efetiva até hoje), não estar cancelada e ser de venda viva (a conferência recusa venda cancelada).
 * `de` e `ate` (já com a folga) cortam a leitura; sem eles lê tudo.
 */
async function carregarAlvos(db: Leitor, contaId: string, de: string | null, ate: string | null): Promise<Alvo[]> {
  const janela = periodoDeDatasEmSaoPaulo(de, ate);
  const hoje = hojeEmBrasilia();
  const movimentos = await db.cashMovement.findMany({
    where: {
      bank_account_id: contaId,
      reconciled_at: null,
      ...SEM_ALVO_NO_LUGAR_DO_PAR,
      ...(janela.since || janela.until ? { occurred_at: { ...(janela.since ? { gte: janela.since } : {}), ...(janela.until ? { lte: janela.until } : {}) } } : {}),
    },
    select: { id: true, direction: true, amount: true, occurred_at: true, origin: true, notes: true },
  });
  const limiteSuperior = ate && Date.parse(`${ate}T00:00:00Z`) < hoje.getTime() ? new Date(`${ate}T00:00:00Z`) : hoje;
  const parcelas = await db.cardReceivable.findMany({
    where: {
      bank_account_id: contaId,
      canceled_at: null,
      reconciled_at: null,
      sale: { status: { not: "cancelada" } },
      ...SEM_ALVO_NO_LUGAR_DO_PAR,
      effective_on: { ...(de ? { gte: new Date(`${de}T00:00:00Z`) } : {}), lte: limiteSuperior },
    },
    select: { id: true, effective_on: true, effective_net: true, installment: true, installments: true },
  });
  return [
    ...movimentos.map((m): Alvo => {
      const c = centavos(decToNum(m.amount) ?? 0);
      return { kind: "movimento", id: m.id, dia: diaIsoEmBrasilia(m.occurred_at), cent: m.direction === "entrada" ? c : -c, descricao: descricaoDoMovimento(m) };
    }),
    ...parcelas.map((p): Alvo => ({
      kind: "cartao",
      id: p.id,
      dia: diaDoDate(p.effective_on),
      cent: centavos(decToNum(p.effective_net) ?? 0),
      descricao: `Cartão, parcela ${p.installment}/${p.installments}`,
    })),
  ];
}

const casa = (l: { dia: string; cent: number }, a: { dia: string; cent: number }) => l.cent === a.cent && Math.abs(dias(l.dia, a.dia)) <= DIAS_DE_TOLERANCIA;

/**
 * Para cada linha aberta da conta (TODAS, não só as do período: a força de uma sugestão depende das outras linhas
 * abertas), os candidatos em ordem de proximidade. Forte = candidato único e que não é candidato de outra linha.
 */
async function calcularSugestoes(db: Leitor, contaId: string, de: string | null, ate: string | null) {
  const abertas = (await db.emporioBankStatementLine.findMany({
    where: { bank_account_id: contaId, status: "aberta" },
    orderBy: [{ posted_on: "asc" }, { id: "asc" }],
  })).map((l): LinhaAberta => ({
    id: l.id,
    import_id: l.import_id,
    fitid: l.fitid,
    dia: diaDoDate(l.posted_on),
    cent: centavos(decToNum(l.amount) ?? 0),
    trn_type: l.trn_type,
    description: l.description,
  }));
  // Ponta do período em aberto = lê tudo daquele lado (o "sem par" do Tibé precisa mostrar o que está fora das linhas).
  // Com a ponta dada, lê do período e de todas as linhas abertas, com a folga dos dias.
  const dias_ = abertas.map((l) => l.dia);
  const menor = de ? [de, ...dias_].sort()[0] : null;
  const maior = ate ? [ate, ...dias_].sort().at(-1) ?? null : null;
  const alvos = await carregarAlvos(
    db,
    contaId,
    menor ? somarDiasCalendario(menor, -DIAS_DE_TOLERANCIA) : null,
    maior ? somarDiasCalendario(maior, DIAS_DE_TOLERANCIA) : null,
  );

  const candidatosDe = new Map<string, Alvo[]>();
  const usos = new Map<string, number>();
  for (const l of abertas) {
    const lista = alvos
      .filter((a) => casa(l, a))
      .sort((x, y) => Math.abs(dias(l.dia, x.dia)) - Math.abs(dias(l.dia, y.dia)) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    candidatosDe.set(l.id, lista);
    for (const a of lista) usos.set(chaveDoAlvo(a), (usos.get(chaveDoAlvo(a)) ?? 0) + 1);
  }
  const noPeriodo = (dia: string) => (!de || dia >= de) && (!ate || dia <= ate);

  const linhas = abertas
    .filter((l) => noPeriodo(l.dia))
    .map((l): LinhaSugeridaView => {
      const lista = candidatosDe.get(l.id) ?? [];
      return {
        id: l.id,
        import_id: l.import_id,
        fitid: l.fitid,
        posted_on: l.dia,
        amount: reais(l.cent),
        trn_type: l.trn_type,
        description: l.description,
        strong: lista.length === 1 && usos.get(chaveDoAlvo(lista[0])) === 1,
        candidates: lista.map((a) => ({ kind: a.kind, id: a.id, date: a.dia, amount: reais(a.cent), description: a.descricao, days_apart: Math.abs(dias(l.dia, a.dia)) })),
      };
    });
  const semPar = alvos
    .filter((a) => noPeriodo(a.dia) && !usos.has(chaveDoAlvo(a)))
    .sort((x, y) => (x.dia < y.dia ? -1 : x.dia > y.dia ? 1 : x.id < y.id ? -1 : 1))
    .map((a): SemParView => ({ kind: a.kind, id: a.id, date: a.dia, amount: reais(a.cent), description: a.descricao }));
  return { linhas, semPar };
}

export async function sugerirParesAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  input: { de?: string; ate?: string; status?: StatusDaLeitura } = {},
): Promise<ActionResult<SugestoesView>> {
  const neg = await exigir(db, ator, "dinheiro", "conciliar o extrato do banco");
  if (neg) return neg;
  if (!(await contaExiste(db, contaId))) return CONTA_NAO_ACHADA();
  const de = input?.de === undefined || input.de === "" ? null : input.de;
  const ate = input?.ate === undefined || input.ate === "" ? null : input.ate;
  if (de !== null && !ehDataCalendario(de)) return fail("VALIDATION_ERROR", "Informe a data inicial no formato AAAA-MM-DD.", 422, "de");
  if (ate !== null && !ehDataCalendario(ate)) return fail("VALIDATION_ERROR", "Informe a data final no formato AAAA-MM-DD.", 422, "ate");
  if (de !== null && ate !== null && de > ate) return fail("VALIDATION_ERROR", "A data inicial não pode ser depois da final.", 422, "de");
  const status = input?.status === undefined || (input.status as unknown) === "" ? "aberta" : input.status;
  if (status !== "aberta" && status !== "casada" && status !== "ignorada" && status !== "todas") {
    return fail("VALIDATION_ERROR", "Informe o status: aberta, casada, ignorada ou todas.", 422, "status");
  }

  const abertas = status === "aberta" || status === "todas" ? await calcularSugestoes(db, contaId, de, ate) : { linhas: [], semPar: [] };
  const daAberta = abertas.linhas.map((l): LinhaDoExtratoView => ({ ...l, status: "aberta", match: null, ignored: null }));
  if (status === "aberta") return ok({ lines: daAberta, unmatched_movements: abertas.semPar });

  // Casadas e ignoradas: leitura direta, no período da data da linha. Sugestões e `unmatched_movements` só existem
  // para as abertas: com `casada` ou `ignorada` não são calculados (vêm vazios); com `todas` vêm das abertas.
  const decididas = await db.emporioBankStatementLine.findMany({
    where: {
      bank_account_id: contaId,
      status: status === "todas" ? { in: ["casada", "ignorada"] } : status,
      ...(de !== null || ate !== null ? { posted_on: { ...(de !== null ? { gte: diaDeCalendario(de) } : {}), ...(ate !== null ? { lte: diaDeCalendario(ate) } : {}) } } : {}),
    },
    include: {
      cash_movement: { select: { id: true, direction: true, amount: true, occurred_at: true, origin: true, notes: true } },
      card_receivable: { select: { id: true, effective_on: true, effective_net: true, installment: true, installments: true } },
    },
  });
  const idsQuem = [...new Set(decididas.map((l) => l.matched_by_user_id).filter((u): u is string => !!u))];
  const nomes = new Map(
    idsQuem.length ? (await db.user.findMany({ where: { id: { in: idsQuem } }, select: { id: true, name: true } })).map((u) => [u.id, u.name] as const) : [],
  );
  const quem = (id: string | null) => (id ? (nomes.get(id) ?? null) : null);
  const daDecidida = decididas.map((l): LinhaDoExtratoView => {
    let match: ParDaLinhaView | null = null;
    let ignored: IgnoradaView | null = null;
    if (l.status === "casada") {
      const base = { matched_by: quem(l.matched_by_user_id), matched_at: isoOrNull(l.matched_at) };
      if (l.cash_movement) {
        const c = centavos(decToNum(l.cash_movement.amount) ?? 0);
        match = {
          kind: "movimento",
          id: l.cash_movement.id,
          date: diaIsoEmBrasilia(l.cash_movement.occurred_at),
          amount: reais(l.cash_movement.direction === "entrada" ? c : -c),
          description: descricaoDoMovimento(l.cash_movement),
          ...base,
        };
      } else if (l.card_receivable) {
        const p = l.card_receivable;
        match = {
          kind: "cartao",
          id: p.id,
          date: diaDoDate(p.effective_on),
          amount: decToNum(p.effective_net) ?? 0,
          description: `Cartão, parcela ${p.installment}/${p.installments}`,
          ...base,
        };
      }
    } else {
      ignored = { reason: l.ignored_reason, ignored_by: quem(l.matched_by_user_id), ignored_at: isoOrNull(l.matched_at) };
    }
    return {
      id: l.id,
      import_id: l.import_id,
      fitid: l.fitid,
      posted_on: diaDoDate(l.posted_on),
      amount: decToNum(l.amount) ?? 0,
      trn_type: l.trn_type,
      description: l.description,
      strong: false,
      candidates: [],
      status: l.status === "casada" ? "casada" : "ignorada",
      match,
      ignored,
    };
  });
  const lines = [...daAberta, ...daDecidida].sort((a, b) => (a.posted_on < b.posted_on ? -1 : a.posted_on > b.posted_on ? 1 : a.id < b.id ? -1 : 1));
  return ok({ lines, unmatched_movements: abertas.semPar });
}

type ParDeEntrada = { line_id?: unknown; cash_movement_id?: unknown; card_receivable_id?: unknown };
type ParResolvido = { line_id: string; kind: KindDoAlvo; alvo_id: string };

class RecusaDoPar extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa do par");
  }
}

const invalido = (indice: number, line_id: string | null, motivo: string) =>
  fail("INVALID_PAIR", `Par ${indice + 1}: ${motivo}`, 422, "pairs", { index: indice, line_id: line_id ?? null });
const conflito = (indice: number, line_id: string, motivo: string) =>
  fail("PAIR_CONFLICT", `Par ${indice + 1}: ${motivo}`, 409, "pairs", { index: indice, line_id });

const textoOuNulo = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function lerPares(entrada: unknown): ActionResult<ParResolvido[]> {
  if (!Array.isArray(entrada) || entrada.length === 0) return fail("VALIDATION_ERROR", "Escolha ao menos um par para confirmar.", 422, "pairs");
  if (entrada.length > MAXIMO_DE_PARES) return fail("VALIDATION_ERROR", `Confirme até ${MAXIMO_DE_PARES} pares por vez.`, 422, "pairs");
  const lista: ParResolvido[] = [];
  const linhas = new Set<string>();
  const alvos = new Set<string>();
  for (let i = 0; i < entrada.length; i++) {
    const p = (entrada[i] ?? {}) as ParDeEntrada;
    const linha = textoOuNulo(p.line_id);
    const mov = textoOuNulo(p.cash_movement_id);
    const parcela = textoOuNulo(p.card_receivable_id);
    if (!linha) return invalido(i, null, "escolha a linha do extrato.");
    if ((mov === null) === (parcela === null)) return invalido(i, linha, "escolha o movimento OU a parcela de cartão, um só.");
    const kind: KindDoAlvo = mov ? "movimento" : "cartao";
    const alvoId = (mov ?? parcela) as string;
    if (linhas.has(linha)) return invalido(i, linha, "a mesma linha do extrato aparece em mais de um par.");
    if (alvos.has(`${kind}:${alvoId}`)) return invalido(i, linha, "o mesmo movimento ou parcela aparece em mais de um par: um deles só casa com uma linha.");
    linhas.add(linha);
    alvos.add(`${kind}:${alvoId}`);
    lista.push({ line_id: linha, kind, alvo_id: alvoId });
  }
  return ok(lista);
}

export type ParConfirmadoView = { line_id: string; cash_movement_id: string | null; card_receivable_id: string | null };

/**
 * Confirma pares: `pairs` (a lista escolhida) ou `fortes: true` (as sugestões fortes, calculadas aqui, na hora).
 * `fortes: true` olha a conta INTEIRA, sem o filtro de período da tela: a tela manda `pairs` com o que ela mostra.
 * Cada par precisa valer na hora: o par ruim recusa o lote inteiro e nada é gravado.
 */
export async function confirmarParesAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  input: { pairs?: unknown; fortes?: boolean },
): Promise<ActionResult<{ confirmed: number; pairs: ParConfirmadoView[] }>> {
  const neg = await exigir(db, ator, "dinheiro", "conciliar o extrato do banco");
  if (neg) return neg;
  if (!(await contaExiste(db, contaId))) return CONTA_NAO_ACHADA();
  const querFortes = input?.fortes === true;
  const temLista = input?.pairs !== undefined && input.pairs !== null;
  if (querFortes && temLista) return fail("VALIDATION_ERROR", "Escolha os pares OU as sugestões fortes, não os dois.", 422, "pairs");
  if (!querFortes && !temLista) return fail("VALIDATION_ERROR", "Escolha os pares para confirmar ou use as sugestões fortes.", 422, "pairs");
  let escolhidos: ParResolvido[] = [];
  if (!querFortes) {
    const lidos = lerPares(input.pairs);
    if (!lidos.ok) return lidos;
    escolhidos = lidos.data;
  }

  try {
    const feitos = await runSerializableTenantTransaction(db, async (tx) => {
      const leitor = tx as unknown as Leitor;
      const hoje = hojeEmBrasilia();
      const agora = new Date();
      let lista = escolhidos;
      if (querFortes) {
        const { linhas } = await calcularSugestoes(leitor, contaId, null, null);
        lista = linhas.filter((l) => l.strong).map((l) => ({ line_id: l.id, kind: l.candidates[0].kind, alvo_id: l.candidates[0].id }));
      }
      const gravados: ParConfirmadoView[] = [];
      for (let i = 0; i < lista.length; i++) {
        const par = lista[i];
        const linha = await tx.emporioBankStatementLine.findFirst({ where: { id: par.line_id, bank_account_id: contaId } });
        if (!linha) throw new RecusaDoPar(invalido(i, par.line_id, "a linha do extrato não existe nesta conta."));
        if (linha.status !== "aberta") throw new RecusaDoPar(conflito(i, par.line_id, "a linha do extrato já foi casada ou ignorada."));
        const alvo =
          par.kind === "movimento"
            ? await tx.cashMovement.findFirst({
                where: { id: par.alvo_id, bank_account_id: contaId },
                select: { id: true, direction: true, amount: true, occurred_at: true, reconciled_at: true, statement_line: { select: { id: true } } },
              })
            : await tx.cardReceivable.findFirst({
                where: { id: par.alvo_id, bank_account_id: contaId, canceled_at: null, sale: { status: { not: "cancelada" } } },
                select: { id: true, effective_on: true, effective_net: true, reconciled_at: true, statement_line: { select: { id: true } } },
              });
        if (!alvo) throw new RecusaDoPar(invalido(i, par.line_id, "o movimento ou a parcela não existe nesta conta, ou não pode mais casar."));
        if (alvo.reconciled_at || alvo.statement_line) throw new RecusaDoPar(conflito(i, par.line_id, "o movimento ou a parcela já foi conferido com o banco."));
        let alvoCent: number;
        let alvoDia: string;
        let alvoTexto: string;
        if ("direction" in alvo) {
          const c = centavos(decToNum(alvo.amount) ?? 0);
          alvoCent = alvo.direction === "entrada" ? c : -c;
          alvoDia = diaIsoEmBrasilia(alvo.occurred_at);
          alvoTexto = "o movimento";
        } else {
          if (alvo.effective_on.getTime() > hoje.getTime()) throw new RecusaDoPar(invalido(i, par.line_id, "a parcela de cartão ainda não caiu."));
          alvoCent = centavos(decToNum(alvo.effective_net) ?? 0);
          alvoDia = diaDoDate(alvo.effective_on);
          alvoTexto = "a parcela de cartão";
        }
        const linhaCent = centavos(decToNum(linha.amount) ?? 0);
        const linhaDia = diaDoDate(linha.posted_on);
        if (linhaCent !== alvoCent) throw new RecusaDoPar(invalido(i, par.line_id, `o valor de ${alvoTexto} não é o mesmo da linha do extrato.`));
        if (Math.abs(dias(linhaDia, alvoDia)) > DIAS_DE_TOLERANCIA) {
          throw new RecusaDoPar(invalido(i, par.line_id, `a data de ${alvoTexto} está a mais de ${DIAS_DE_TOLERANCIA} dias da linha do extrato.`));
        }

        // C107: casar carimba a linha do extrato e o movimento (ou a parcela): os dois dias de efeito entram na guarda.
        const fechado = await guardaDoPeriodo(tx, [
          { companyId: await empresaDaConta(tx, contaId), data: linhaDia, tipo: "financeiro", field: "pairs" },
          { companyId: await empresaDaConta(tx, contaId), data: alvoDia, tipo: "financeiro", field: "pairs" },
        ]);
        if (!fechado.ok) throw new RecusaDoPar(fechado);
        const casou = await tx.emporioBankStatementLine.updateMany({
          where: { id: linha.id, status: "aberta", cash_movement_id: null, card_receivable_id: null },
          data: {
            status: "casada",
            ...(par.kind === "movimento" ? { cash_movement_id: alvo.id } : { card_receivable_id: alvo.id }),
            matched_by_user_id: ator.id,
            matched_at: agora,
          },
        });
        if (casou.count === 0) throw new RecusaDoPar(conflito(i, par.line_id, "a linha do extrato acabou de ser casada por outra pessoa."));
        const carimbo = { reconciled_at: agora, reconciled_by_user_id: ator.id, reconciled_source: "ofx" as const };
        const carimbou =
          par.kind === "movimento"
            ? await tx.cashMovement.updateMany({ where: { id: alvo.id, reconciled_at: null }, data: carimbo })
            : await tx.cardReceivable.updateMany({ where: { id: alvo.id, reconciled_at: null }, data: { ...carimbo, confirmed_net: reais(alvoCent) } });
        if (carimbou.count === 0) throw new RecusaDoPar(conflito(i, par.line_id, "o movimento ou a parcela acabou de ser conferido por outra pessoa."));
        await registrarNoHistorico(tx, ator, {
          action: "conciliacao.casar",
          target_type: "conta",
          target_id: contaId,
          summary: `Casou a linha do extrato ${linha.description ?? linha.fitid} (${dinheiro(reais(linhaCent))} de ${diaBr(linhaDia)}) com ${alvoTexto} de ${diaBr(alvoDia)}`,
        });
        gravados.push({
          line_id: linha.id,
          cash_movement_id: par.kind === "movimento" ? alvo.id : null,
          card_receivable_id: par.kind === "cartao" ? alvo.id : null,
        });
      }
      return gravados;
    });
    return ok({ confirmed: feitos.length, pairs: feitos });
  } catch (err) {
    if (err instanceof RecusaDoPar) return err.recusa;
    if ((err as { code?: unknown })?.code === "P2002" || isSerializableConflict(err)) {
      return fail("PAIR_CONFLICT", "Outra pessoa confirmou um destes pares ao mesmo tempo. Recarregue as sugestões e tente de novo.", 409, "pairs");
    }
    throw err;
  }
}

const LINHA_NAO_ACHADA = () => fail("NOT_FOUND", "Linha do extrato não encontrada nesta conta.", 404, "line_id");

/**
 * Desfaz o par da linha casada (e o carimbo do alvo, só se veio do OFX: carimbo manual ou antigo nunca sai por aqui)
 * ou devolve a linha ignorada a aberta.
 */
export async function desfazerParAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  lineId: string,
): Promise<ActionResult<{ id: string; status: "aberta" }>> {
  const neg = await exigir(db, ator, "dinheiro", "conciliar o extrato do banco");
  if (neg) return neg;
  if (!(await contaExiste(db, contaId))) return CONTA_NAO_ACHADA();
  if (typeof lineId !== "string" || !lineId.trim()) return LINHA_NAO_ACHADA();
  const id = lineId.trim();

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const linha = await tx.emporioBankStatementLine.findFirst({ where: { id, bank_account_id: contaId } });
      if (!linha) throw new RecusaDoPar(LINHA_NAO_ACHADA());
      const resumo = `${linha.description ?? linha.fitid} (${dinheiro(decToNum(linha.amount) ?? 0)} de ${diaBr(diaDoDate(linha.posted_on))})`;
      if (linha.status === "aberta") {
        throw new RecusaDoPar(fail("LINE_OPEN", "Esta linha do extrato ainda está aberta: não há o que desfazer.", 409, "line_id"));
      }
      // C107: desfazer um par tira o carimbo do movimento (ou da parcela); voltar uma ignorada a aberta não mexe em dinheiro.
      if (linha.status === "ignorada") {
        semEfeitoNoPeriodo("voltar a aberta uma linha ignorada não carimba nem desfaz carimbo de dinheiro");
      } else {
        const efeitos = [{ companyId: await empresaDaConta(tx, contaId), data: diaDoDate(linha.posted_on), tipo: "financeiro" as const, field: "line_id" }];
        if (linha.cash_movement_id) {
          const m = await tx.cashMovement.findFirst({ where: { id: linha.cash_movement_id }, select: { occurred_at: true } });
          if (m) efeitos.push({ ...efeitos[0], data: diaIsoEmBrasilia(m.occurred_at) });
        }
        if (linha.card_receivable_id) {
          const c = await tx.cardReceivable.findFirst({ where: { id: linha.card_receivable_id }, select: { effective_on: true } });
          if (c) efeitos.push({ ...efeitos[0], data: diaDoDate(c.effective_on) });
        }
        const fechado = await guardaDoPeriodo(tx, efeitos);
        if (!fechado.ok) throw new RecusaDoPar(fechado);
      }
      const volta = { status: "aberta" as const, cash_movement_id: null, card_receivable_id: null, ignored_reason: null, matched_by_user_id: null, matched_at: null };
      const limpou = await tx.emporioBankStatementLine.updateMany({ where: { id, status: linha.status }, data: volta });
      if (limpou.count === 0) throw new RecusaDoPar(fail("PAIR_CONFLICT", "A linha do extrato mudou enquanto você desfazia. Recarregue e tente de novo.", 409, "line_id"));
      if (linha.status === "ignorada") {
        await registrarNoHistorico(tx, ator, {
          action: "conciliacao.desfazer_ignorada",
          target_type: "conta",
          target_id: contaId,
          summary: `Voltou a aberta a linha do extrato ${resumo}, antes ignorada`,
        });
        return;
      }
      const limpa = { reconciled_at: null, reconciled_by_user_id: null, reconciled_source: null };
      if (linha.cash_movement_id) {
        await tx.cashMovement.updateMany({ where: { id: linha.cash_movement_id, reconciled_source: "ofx" }, data: limpa });
      }
      if (linha.card_receivable_id) {
        await tx.cardReceivable.updateMany({ where: { id: linha.card_receivable_id, reconciled_source: "ofx" }, data: { ...limpa, confirmed_net: null } });
      }
      await registrarNoHistorico(tx, ator, {
        action: "conciliacao.desfazer_par",
        target_type: "conta",
        target_id: contaId,
        summary: `Desfez o par da linha do extrato ${resumo}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDoPar) return err.recusa;
    if (isSerializableConflict(err)) return fail("PAIR_CONFLICT", "A linha do extrato mudou enquanto você desfazia. Recarregue e tente de novo.", 409, "line_id");
    throw err;
  }
  return ok({ id, status: "aberta" });
}

/** Marca a linha aberta como ignorada (a tarifa que o Tibé não lança, por exemplo), com o motivo. */
export async function ignorarLinhaAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  lineId: string,
  input: { reason?: unknown },
): Promise<ActionResult<{ id: string; status: "ignorada"; ignored_reason: string }>> {
  const neg = await exigir(db, ator, "dinheiro", "conciliar o extrato do banco");
  if (neg) return neg;
  if (!(await contaExiste(db, contaId))) return CONTA_NAO_ACHADA();
  if (typeof lineId !== "string" || !lineId.trim()) return LINHA_NAO_ACHADA();
  const id = lineId.trim();
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (motivo.length < 3 || motivo.length > 300) return fail("VALIDATION_ERROR", "Diga o motivo, de 3 a 300 caracteres.", 422, "reason");

  // C109: ignorar só muda a situação da linha do extrato (do banco); nada é carimbado nem movimentado no Tibé.
  semEfeitoNoPeriodo("ignorar uma linha do extrato não carimba nem movimenta dinheiro do Tibé");
  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const linha = await tx.emporioBankStatementLine.findFirst({ where: { id, bank_account_id: contaId } });
      if (!linha) throw new RecusaDoPar(LINHA_NAO_ACHADA());
      if (linha.status !== "aberta") {
        throw new RecusaDoPar(fail("LINE_NOT_OPEN", "Só se ignora uma linha aberta. Desfaça o par ou a decisão anterior primeiro.", 409, "line_id"));
      }
      const marcou = await tx.emporioBankStatementLine.updateMany({
        where: { id, status: "aberta" },
        data: { status: "ignorada", ignored_reason: motivo, matched_by_user_id: ator.id, matched_at: new Date() },
      });
      if (marcou.count === 0) throw new RecusaDoPar(fail("LINE_NOT_OPEN", "A linha do extrato mudou enquanto você a ignorava. Recarregue e tente de novo.", 409, "line_id"));
      await registrarNoHistorico(tx, ator, {
        action: "conciliacao.ignorar",
        target_type: "conta",
        target_id: contaId,
        summary: `Ignorou a linha do extrato ${linha.description ?? linha.fitid} (${dinheiro(decToNum(linha.amount) ?? 0)} de ${diaBr(diaDoDate(linha.posted_on))}): ${motivo}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDoPar) return err.recusa;
    if (isSerializableConflict(err)) return fail("LINE_NOT_OPEN", "A linha do extrato mudou enquanto você a ignorava. Recarregue e tente de novo.", 409, "line_id");
    throw err;
  }
  return ok({ id, status: "ignorada", ignored_reason: motivo });
}

// ---------------------------------------------------------------------------
// Entrega 5, Task 4 (C50): o saldo informado
// ---------------------------------------------------------------------------

export type SaldoInformadoView = {
  id: string;
  bank_account_id: string;
  balance_on: string;
  bank_balance: number;
  source: "manual" | "ofx";
  notes: string | null;
  import_id: string | null;
  created_by: string | null;
  created_at: string;
  /** O saldo do Tibé no FIM do dia `balance_on`: movimentos da conta mais parcelas de cartão creditadas, até a data. */
  system_balance: number;
  /** `bank_balance` menos `system_balance`, em centavos exatos. Nada é ajustado por causa dela. */
  difference: number;
  has_difference: boolean;
};

export const MAXIMO_DE_SALDOS_NO_HISTORICO = 200;

/** A mesma regra de `saldosDasContas` (emporio-caixa), só que até o fim de uma data de calendário (Brasília), em centavos. */
async function saldoDoSistemaEm(db: TenantPrismaClient, contaId: string, diaIso: string): Promise<number> {
  const { until } = periodoDeDatasEmSaoPaulo(null, diaIso);
  const [movs, cartoes] = await Promise.all([
    db.cashMovement.groupBy({
      by: ["direction"],
      where: { bank_account_id: contaId, occurred_at: { lte: until as Date } },
      _sum: { amount: true },
    }),
    db.cardReceivable.aggregate({
      where: { bank_account_id: contaId, canceled_at: null, effective_on: { lte: diaDeCalendario(diaIso) } },
      _sum: { effective_net: true },
    }),
  ]);
  let total = centavos(decToNum(cartoes._sum.effective_net) ?? 0);
  for (const m of movs) {
    const v = centavos(decToNum(m._sum.amount) ?? 0);
    total += m.direction === "entrada" ? v : -v;
  }
  return total;
}

type LinhaDoSaldo = {
  id: string;
  bank_account_id: string;
  balance_on: Date;
  bank_balance: unknown;
  source: "manual" | "ofx";
  notes: string | null;
  import_id: string | null;
  created_by_user_id: string | null;
  created_at: Date;
};

async function viewsDosSaldos(db: TenantPrismaClient, contaId: string, linhas: LinhaDoSaldo[]): Promise<SaldoInformadoView[]> {
  const datas = [...new Set(linhas.map((l) => dia(l.balance_on) as string))];
  // Em blocos: uma consulta dupla por data, todas de uma vez, esgotaria o pool de conexões com 200 datas.
  const saldos = new Map<string, number>();
  for (let i = 0; i < datas.length; i += 10) {
    const bloco = datas.slice(i, i + 10);
    const lidos = await Promise.all(bloco.map(async (d) => [d, await saldoDoSistemaEm(db, contaId, d)] as const));
    for (const [d, v] of lidos) saldos.set(d, v);
  }
  const idsQuem = [...new Set(linhas.map((l) => l.created_by_user_id).filter((u): u is string => !!u))];
  const nomes = new Map(
    idsQuem.length ? (await db.user.findMany({ where: { id: { in: idsQuem } }, select: { id: true, name: true } })).map((u) => [u.id, u.name] as const) : [],
  );
  return linhas.map((l) => {
    const informadoCent = centavos(decToNum(l.bank_balance as never) ?? 0);
    const sistemaCent = saldos.get(dia(l.balance_on) as string) ?? 0;
    return {
      id: l.id,
      bank_account_id: l.bank_account_id,
      balance_on: dia(l.balance_on) as string,
      bank_balance: reais(informadoCent),
      source: l.source,
      notes: l.notes,
      import_id: l.import_id,
      created_by: l.created_by_user_id ? (nomes.get(l.created_by_user_id) ?? null) : null,
      created_at: isoOrNull(l.created_at) as string,
      system_balance: reais(sistemaCent),
      difference: reais(informadoCent - sistemaCent),
      has_difference: informadoCent !== sistemaCent,
    };
  });
}

/**
 * Grava o saldo que o banco mostra numa data (origem `manual`). Mais de um registro na mesma data é permitido:
 * é histórico. Nada é ajustado: a diferença para o saldo do Tibé só aparece. A data não pode ser futura.
 */
export async function informarSaldoAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  input: { balance_on?: unknown; bank_balance?: unknown; notes?: unknown },
  agora: Date = new Date(),
): Promise<ActionResult<SaldoInformadoView>> {
  const neg = await exigir(db, ator, "dinheiro", "informar o saldo do banco");
  if (neg) return neg;
  const conta = typeof contaId === "string" && contaId ? await db.bankAccount.findFirst({ where: { id: contaId }, select: { id: true, name: true } }) : null;
  if (!conta) return CONTA_NAO_ACHADA();

  const data = typeof input?.balance_on === "string" ? input.balance_on.trim() : "";
  if (!ehDataCalendario(data)) return fail("VALIDATION_ERROR", "Informe a data do saldo no formato AAAA-MM-DD.", 422, "balance_on");
  if (data > diaIsoEmBrasilia(agora)) return fail("VALIDATION_ERROR", "A data do saldo não pode ser no futuro.", 422, "balance_on");
  const saldo = input?.bank_balance;
  if (typeof saldo !== "number" || !Number.isFinite(saldo) || Math.abs(saldo) >= 1e12) {
    return fail("VALIDATION_ERROR", "Informe o saldo do banco como número.", 422, "bank_balance");
  }
  const cent = centavos(saldo);
  if (Math.abs(cent - saldo * 100) > 1e-6) return fail("VALIDATION_ERROR", "O saldo do banco leva no máximo duas casas decimais.", 422, "bank_balance");
  let notas: string | null = null;
  if (input?.notes !== undefined && input.notes !== null) {
    if (typeof input.notes !== "string") return fail("VALIDATION_ERROR", "A observação deve ser um texto.", 422, "notes");
    notas = input.notes.trim() || null;
    if (notas !== null && notas.length > 300) return fail("VALIDATION_ERROR", "A observação deve ter até 300 caracteres.", 422, "notes");
  }

  const criado = await db.$transaction(async (tx) => {
    // C107: o dia do saldo informado é efeito financeiro (`balance_on`).
    const fechado = await guardaDoPeriodo(tx as unknown as TenantTransactionClient, [{ companyId: await empresaDaConta(tx as unknown as TenantTransactionClient, conta.id), data, tipo: "financeiro", field: "balance_on" }]);
    if (!fechado.ok) return fechado;
    const linha = await tx.emporioBankBalanceCheck.create({
      data: scoped({
        bank_account_id: conta.id,
        balance_on: diaDeCalendario(data),
        bank_balance: reais(cent),
        source: "manual" as const,
        notes: notas,
        import_id: null,
        created_by_user_id: ator.id,
      }),
    });
    await registrarNoHistorico(tx, ator, {
      action: "conciliacao.saldo_informado",
      target_type: "conta",
      target_id: conta.id,
      summary: `Informou o saldo do banco ${dinheiro(reais(cent))} em ${diaBr(data)} na conta ${conta.name}`,
    });
    return linha;
  });
  if ("ok" in criado) return criado;
  const [view] = await viewsDosSaldos(db, conta.id, [criado as unknown as LinhaDoSaldo]);
  return ok(view);
}

/** O histórico dos saldos informados da conta (os do OFX incluídos), do mais recente ao mais antigo, até 200. Só lê. */
export async function listarSaldosInformadosAction(
  db: TenantPrismaClient,
  ator: Ator,
  contaId: string,
  input: { de?: string; ate?: string } = {},
): Promise<ActionResult<{ checks: SaldoInformadoView[] }>> {
  const neg = await exigir(db, ator, "dinheiro", "ver os saldos informados do banco");
  if (neg) return neg;
  if (!(await contaExiste(db, contaId))) return CONTA_NAO_ACHADA();
  const de = input?.de === undefined || input.de === "" ? null : input.de;
  const ate = input?.ate === undefined || input.ate === "" ? null : input.ate;
  if (de !== null && !ehDataCalendario(de)) return fail("VALIDATION_ERROR", "Informe a data inicial no formato AAAA-MM-DD.", 422, "de");
  if (ate !== null && !ehDataCalendario(ate)) return fail("VALIDATION_ERROR", "Informe a data final no formato AAAA-MM-DD.", 422, "ate");
  if (de !== null && ate !== null && de > ate) return fail("VALIDATION_ERROR", "A data inicial não pode ser depois da final.", 422, "de");
  const linhas = await db.emporioBankBalanceCheck.findMany({
    where: {
      bank_account_id: contaId,
      ...(de !== null || ate !== null ? { balance_on: { ...(de !== null ? { gte: diaDeCalendario(de) } : {}), ...(ate !== null ? { lte: diaDeCalendario(ate) } : {}) } } : {}),
    },
    orderBy: [{ balance_on: "desc" }, { created_at: "desc" }],
    take: MAXIMO_DE_SALDOS_NO_HISTORICO,
  });
  return ok({ checks: await viewsDosSaldos(db, contaId, linhas as unknown as LinhaDoSaldo[]) });
}
