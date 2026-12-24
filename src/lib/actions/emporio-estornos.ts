import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import { exigir } from "@/lib/emporio/papel";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { empresaDoTitulo, guardaDoPeriodo } from "@/lib/emporio/fechamento";
import { resolverTurno, type TurnoResolvido } from "@/lib/emporio/turno";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { formatarNumero } from "@/lib/emporio/numeracao";
import { dinheiroDaBaixa, ehInstanteFuturo, recusaDeSaldoNegativo, situacaoDoTitulo, temEncargosOuDesconto, type Situacao } from "@/lib/emporio/baixas";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import type { BaixaDoLancamento } from "@/lib/emporio/desfazer-pagamento";
import { haviaNoDia, lerDataDaBaixaDoAtor, piorSaldoDesde, saldosParaConferir } from "@/lib/actions/emporio-caixa";

/**
 * Meu Empório, Documento Mestre, Entrega 2a (Q400, Q401, C8, C10): o estorno de baixa.
 *
 * O estorno NUNCA apaga a baixa: grava uma `FinancialPayment` de valor NEGATIVO ligada à original
 * (`reverses_payment_id`) e um `CashMovement` INVERSO (direção oposta, valor positivo, mesmo lugar do original,
 * origem `estorno_baixa`, `reverses_movement_id`), na data do estorno. O pago do título segue sendo a soma das
 * baixas, então o saldo, a situação e o extrato saem certos sem campo gravado (invariante 2).
 *
 * Teto (C8, C10): a soma dos estornos de uma baixa não passa do valor dela; a original ganha `reversed_at` só
 * quando o estorno a zera. Só se estorna baixa positiva de lançamento do Empório, vinda de pagar conta, de compra paga
 * no ato (Q554) ou de receber fiado (as origens que tomam o dinheiro de um lugar). A conta que volta a ficar aberta volta a
 * `pending`.
 *
 * Idempotência: o estorno grava uma `EmporioSettlement` própria (do mesmo tipo da baixa) com
 * `operation_key = "estorno:<chave>"` e liga a ela as baixas negativas. A chave única da liquidação resolve o clique
 * duplo, inclusive em paralelo; repetir devolve o estorno gravado. O prefixo evita colidir com a chave do pagar/receber.
 */

const NAO_ACHADO = (o: string) => fail("NOT_FOUND", `${o} não encontrado.`, 404);
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

type Tx = Prisma.TransactionClient;

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

class RecusaEstorno extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa de estorno");
  }
}

const ORIGENS_ESTORNAVEIS = ["pagamento_despesa", "pagamento_compra", "recebimento_fiado", "lancamento_direto"] as const;

export type EstornoInput = {
  /** Sem ele, estorna o que falta da baixa. Só na baixa avulsa (a liquidação estorna tudo). */
  amount?: number;
  reason?: string | null;
  /** Dia do estorno (AAAA-MM-DD): hoje por padrão; outro dia só quem muda a data da baixa. */
  occurred_on?: string | Date | null;
  operation_key: string;
  /** Q402: estornar um recebimento que tira de conta bancária sem saldo exige confirmar. */
  confirmar_saldo_negativo?: boolean;
};

export type EstornoView = {
  settlement_id: string;
  operation_key: string;
  occurred_at: string;
  reason: string | null;
  total: number;
  reversals: {
    /** A baixa original. */
    payment_id: string;
    /** A baixa negativa criada. */
    reversal_payment_id: string;
    entry_id: string;
    amount: number;
    /** Entrega 2b: o dinheiro que o estorno devolveu (o da baixa, com encargos e desconto); 0 quando a baixa não moveu caixa. */
    cash_amount: number;
    /** A original foi estornada por inteiro (tem `reversed_at`). */
    fully_reversed: boolean;
    /** O que falta na conta depois do estorno e a situação dela. */
    balance: number;
    situation: Situacao;
  }[];
  replayed: boolean;
};

type Item = { paymentId: string; amountCent: number | null };

async function viewDoEstorno(db: TenantPrismaClient | Tx, liquidacaoId: string, replayed: boolean): Promise<EstornoView | null> {
  const leitor = db as unknown as TenantPrismaClient;
  const l = await leitor.emporioSettlement.findFirst({
    where: { id: liquidacaoId },
    include: {
      payments: {
        include: {
          reverses_payment: { select: { reversed_at: true } },
          cash_movements: { select: { amount: true } },
          entry: { select: { amount: true, payments: { select: { amount: true } } } },
        },
        orderBy: { created_at: "asc" },
      },
    },
  });
  if (!l) return null;
  const negativas = l.payments.filter((p) => p.reverses_payment_id);
  const reversals = negativas.map((p) => {
    const valor = centavos(decToNum(p.entry.amount) ?? 0);
    const pago = p.entry.payments.reduce((s, x) => s + centavos(decToNum(x.amount) ?? 0), 0);
    return {
      payment_id: p.reverses_payment_id as string,
      reversal_payment_id: p.id,
      entry_id: p.entry_id,
      amount: Math.abs(decToNum(p.amount) ?? 0),
      cash_amount: p.cash_movements.reduce((s, m) => s + centavos(decToNum(m.amount) ?? 0), 0) / 100,
      fully_reversed: p.reverses_payment?.reversed_at != null,
      balance: Math.max(0, valor - pago) / 100,
      situation: situacaoDoTitulo(valor / 100, pago / 100),
    };
  });
  return {
    settlement_id: l.id,
    operation_key: (l.operation_key ?? "").replace(/^estorno:/, ""),
    occurred_at: l.occurred_at.toISOString(),
    reason: l.notes,
    total: reversals.reduce((s, r) => s + centavos(r.amount), 0) / 100,
    reversals,
    replayed,
  };
}

/** A chave repetida: devolve o estorno gravado se ele é desta mesma operação; senão, 409. */
async function estornoGravado(
  db: TenantPrismaClient,
  chave: string,
  confere: (reversas: { id: string; settlement_id: string | null }[]) => boolean,): Promise<ActionResult<EstornoView> | null> {
  const l = await db.emporioSettlement.findFirst({
    where: { operation_key: `estorno:${chave}` },
    include: { payments: { where: { reverses_payment_id: { not: null } }, select: { reverses_payment: { select: { id: true, settlement_id: true } } } } },
  });
  if (!l) return null;
  const reversas = l.payments.flatMap((p) => (p.reverses_payment ? [p.reverses_payment] : []));
  if (!confere(reversas)) {
    return fail("CONFLICT", "Essa chave de operação já foi usada em outro estorno.", 409, "operation_key");
  }
  const v = await viewDoEstorno(db, l.id, true);
  return v ? ok(v) : NAO_ACHADO("Estorno");
}

/**
 * Tudo o que acontece DENTRO da transação: relê as baixas, confere o teto, resolve o turno da gaveta, confere o
 * saldo de onde o dinheiro sai, grava a liquidação do estorno, as baixas negativas e os movimentos inversos, reabre
 * a conta e grava o Histórico. Recusa lançando `RecusaEstorno` (nada foi gravado antes de qualquer recusa).
 */
async function executarEstornos(
  tx: Tx,
  ator: Ator,
  itens: Item[],
  ctx: {
    motivo: string;
    chave: string;
    dia: Date;
    instante: Date;
    confirmar?: boolean;
    campoDoValor: string;
    daLiquidacao: { id: string; kind: "pagar" | "receber" } | null;
    /**
     * Caminho interno (cheque devolvido, boleto para o fiado): a baixa não mexeu em dinheiro (cheque e boleto só
     * viram caixa na compensação), então não exige `CashMovement` de origem nem grava o inverso, e a conta
     * absorvida por acordo (cancelada) também aceita o estorno. O resto (teto, `reversed_at`, reabrir) é o mesmo.
     */
    semDinheiro?: boolean;
    /** C18: só o estorno do lançamento direto (`estornarBaixaNaTransacao`) mexe na baixa de um título direto. */
    doLancamentoDireto?: boolean;
  },
): Promise<string> {
  const leitor = tx as unknown as TenantPrismaClient;
  const agora = new Date();

  type Plano = {
    original: NonNullable<Awaited<ReturnType<typeof carregarBaixa>>>;
    movimento: { id: string; amount: unknown; establishment_id: string | null; bank_account_id: string | null; manager_establishment_id: string | null; sale_id: string | null; direction: "entrada" | "saida"; cash_register_id: string | null } | null;
    /** O principal que o estorno devolve ao título. */
    valorCent: number;
    /** O dinheiro que o inverso move: o da baixa com encargos ou desconto, senão o próprio principal. */
    dinheiroCent: number;
    turno: TurnoResolvido | null;
  };
  const planos: Plano[] = [];
  const turnos = new Map<string, TurnoResolvido>();

  for (const it of itens) {
    const original = await carregarBaixa(tx, it.paymentId);
    if (!original) throw new RecusaEstorno(NAO_ACHADO("Baixa"));
    if (original.entry.related_module !== "emporio") {
      throw new RecusaEstorno(fail("NOT_EMPORIO", "Essa baixa não é do Empório: estorne pelo Financeiro da fazenda.", 422));
    }
    if (original.entry.emporio_direct && !ctx.doLancamentoDireto) {
      throw new RecusaEstorno(fail("DIRECT_ENTRY", "Este é um lançamento direto: estorne pelo lançamento.", 422));
    }
    if (centavos(decToNum(original.amount) ?? 0) <= 0 || original.reverses_payment_id) {
      throw new RecusaEstorno(fail("PAYMENT_IS_REVERSAL", "Essa linha já é um estorno: não se estorna um estorno.", 422));
    }
    // 4c-2 (C86): a baixa de encontro de contas só se desfaz estornando o encontro inteiro (que chega por `semDinheiro`).
    if (!ctx.semDinheiro && original.reversed_at === null && original.settlement?.offset_id) {
      throw new RecusaEstorno(
        fail(
          "OFFSET_PAYMENT",
          `Esta baixa é do encontro de contas nº ${formatarNumero(original.settlement.offset?.number ?? 0)}: estorne o encontro inteiro, na tela Encontro de contas.`,
          409,
        ),
      );
    }
    // Entrega 3 (C27): a baixa do fornecedor paga com cheque repassado só se desfaz pela devolução do cheque (que
    // chega aqui pelo caminho `semDinheiro`), nunca pelo estorno genérico, individual ou da liquidação inteira.
    if (!ctx.semDinheiro && original.reversed_at === null) {
      const repassado = await tx.emporioCheck.findFirst({ where: { passed_payment_id: original.id }, select: { id: true } });
      if (repassado) {
        throw new RecusaEstorno(
          fail("CHECK_IN_PAYMENT", "Essa baixa foi paga com cheque repassado: registre a devolução do cheque repassado.", 409),
        );
      }
    }
    if (original.entry.status === "cancelled" && !ctx.semDinheiro) {
      throw new RecusaEstorno(fail("ENTRY_CANCELED", "A conta dessa baixa foi cancelada: não há o que estornar.", 409));
    }
    const movimento = ctx.semDinheiro
      ? null
      : (original.cash_movements.find((m) => (ORIGENS_ESTORNAVEIS as readonly string[]).includes(m.origin) && m.reverses_movement_id === null) ?? null);
    // Baixa que quitou só com desconto (dinheiro zero) não tem movimento: o estorno devolve o principal e nada de caixa.
    const semCaixaPorDesconto = !movimento && temEncargosOuDesconto(original) && dinheiroDaBaixa(original) === 0;
    // Entrega 3 (R1): a baixa paga com cheque não moveu caixa (o dinheiro do cheque só anda na compensação).
    const semCaixaPorCheque = !movimento && original.emporio_check_id !== null;
    if (!movimento && !ctx.semDinheiro && !semCaixaPorDesconto && !semCaixaPorCheque) {
      throw new RecusaEstorno(
        fail("NOT_REVERSIBLE", "Só se estorna a baixa de pagar conta ou de receber fiado.", 422),
      );
    }
    const baixaCent = centavos(decToNum(original.amount) ?? 0);
    const jaEstornado = original.reversals.reduce((s, r) => s - centavos(decToNum(r.amount) ?? 0), 0);
    const restante = baixaCent - jaEstornado;
    if (restante <= 0) {
      throw new RecusaEstorno(fail("PAYMENT_ALREADY_REVERSED", "Essa baixa já foi estornada por inteiro.", 409));
    }
    // Entrega 2b: baixa com juros, multa, acréscimos ou desconto só se estorna inteira (o dinheiro exato dela volta),
    // nunca em parte proporcional.
    const comEncargos = temEncargosOuDesconto(original);
    if (comEncargos && it.amountCent !== null && it.amountCent < restante) {
      throw new RecusaEstorno(
        fail(
          "PARTIAL_REVERSAL_WITH_CHARGES",
          `Essa baixa teve juros, multa, acréscimos ou desconto: o estorno é do restante inteiro (${brl(restante / 100)}), não de uma parte.`,
          422,
          ctx.campoDoValor,
        ),
      );
    }
    const valorCent = it.amountCent ?? restante;
    if (valorCent > restante) {
      throw new RecusaEstorno(
        fail("AMOUNT_EXCEEDS_REVERSIBLE", `O valor passa do que ainda pode ser estornado: ${brl(restante / 100)}.`, 422, ctx.campoDoValor),
      );
    }
    if (ctx.dia.getTime() < hojeEmBrasilia(original.paid_at).getTime()) {
      throw new RecusaEstorno(fail("VALIDATION_ERROR", "O estorno não pode ter data anterior à da baixa.", 422, "occurred_on"));
    }
    // Da gaveta, o inverso cai no turno aberto agora na loja (o de origem pode já ter encerrado). O dinheiro da gerência
    // (`manager_establishment_id`, sem `establishment_id`) volta para ela sem turno (Q586).
    let turno: TurnoResolvido | null = null;
    if (movimento?.establishment_id) {
      turno = turnos.get(movimento.establishment_id) ?? null;
      if (!turno) {
        let r = await resolverTurno(tx, ator, movimento.establishment_id, movimento.cash_register_id ?? undefined, "exige");
        if (!r.ok && r.code === "CASH_CLOSED") r = await resolverTurno(tx, ator, movimento.establishment_id, undefined, "exige");
        if (!r.ok) throw new RecusaEstorno(r);
        turno = r.turno;
        if (turno) turnos.set(movimento.establishment_id, turno);
      }
    }
    const dinheiroCent = !movimento ? 0 : comEncargos ? centavos(decToNum(movimento.amount) ?? 0) : valorCent;
    planos.push({ original, movimento, valorCent, dinheiroCent, turno });
  }

  // C25: estornar a liquidação que recebeu cheque. O cheque que saiu da carteira (depositado, compensado, repassado)
  // trava a liquidação inteira: o caminho é a devolução do cheque. Antes de qualquer escrita.
  const chequesDaLiquidacao: { id: string; number: string | null; amount: unknown; establishment_id: string; status: string }[] = [];
  if (ctx.daLiquidacao) {
    const idsDosCheques = [...new Set(planos.flatMap((p) => (p.original.emporio_check_id ? [p.original.emporio_check_id] : [])))];
    if (idsDosCheques.length > 0) {
      const cheques = await tx.emporioCheck.findMany({
        where: { id: { in: idsDosCheques } },
        select: { id: true, number: true, amount: true, establishment_id: true, status: true },
      });
      for (const c of cheques) {
        if (c.status === "recebido" || c.status === "reapresentado") {
          chequesDaLiquidacao.push(c);
        } else {
          throw new RecusaEstorno(
            fail(
              "CHECK_LEFT_WALLET",
              "Um cheque dessa liquidação já saiu da carteira (depositado, compensado ou repassado): registre a devolução do cheque em vez de estornar a liquidação.",
              409,
            ),
          );
        }
      }
    }
  }

  // Quem sai dinheiro de um lugar precisa caber no saldo dele (a gaveta nunca fica negativa; a conta, só com confirmação).
  const saidaDaGaveta = new Map<string, number>();
  const saidaDaConta = new Map<string, number>();
  for (const p of planos) {
    if (!p.movimento) continue;
    const saiDinheiro = p.movimento.direction === "entrada"; // o inverso de uma entrada é uma saída
    if (!saiDinheiro) continue;
    if (p.turno) saidaDaGaveta.set(p.turno.cash_register_id, (saidaDaGaveta.get(p.turno.cash_register_id) ?? 0) + p.dinheiroCent);
    else if (p.movimento.bank_account_id) saidaDaConta.set(p.movimento.bank_account_id, (saidaDaConta.get(p.movimento.bank_account_id) ?? 0) + p.dinheiroCent);
  }
  for (const [caixaId, saiCent] of saidaDaGaveta) {
    // Q589: nem no fim de um dia passado, porque o estorno aceita data.
    const pior = await piorSaldoDesde(leitor, { cash_register_id: caixaId }, ctx.instante);
    if (pior.saldoCent < saiCent) {
      throw new RecusaEstorno(
        fail(
          "INSUFFICIENT_CASH",
          pior.dia
            ? `${haviaNoDia(pior.dia, pior.saldoCent)} na gaveta, e o estorno tira ${brl(saiCent / 100)}.`
            : `Saldo insuficiente na gaveta: há ${brl(pior.saldoCent / 100)} e o estorno tira ${brl(saiCent / 100)}.`,
          409,
          ctx.campoDoValor,
        ),
      );
    }
  }
  if (saidaDaConta.size > 0) {
    const saldos = await saldosParaConferir(leitor);
    for (const [contaId, saiCent] of saidaDaConta) {
      const negativo = recusaDeSaldoNegativo(
        saldos.get(contaId) ?? { hoje: 0, com_agendados: 0 },
        saiCent,
        ehInstanteFuturo(ctx.instante),
        ctx.confirmar,
        ctx.campoDoValor,
      );
      if (negativo) throw new RecusaEstorno(negativo);
    }
  }

  // C107 (§6.7): o estorno grava na data do estorno (`ctx.instante`), na empresa de cada título. A baixa original,
  // de mês fechado ou não, NÃO é tocada nem entra na guarda: estornar baixa de novembro com novembro fechado passa
  // e o estorno fica no mês aberto. Só um estorno com data informada num mês fechado recusa.
  // C148: a baixa que carrega juros, multa, acréscimos ou desconto tem o encargo invertido NO estorno, e `apurarLoja`
  // soma esses campos pela data da baixa (o `paid_at` do estorno, que é `ctx.instante`). Então esse estorno também
  // muda o resultado do mês dele e passa pela guarda econômica; o sem encargo só mexe no caixa.
  const empresasDosEstornos = new Set<string>();
  const empresasComEncargo = new Set<string>();
  for (const p of planos) {
    const empresa = await empresaDoTitulo(tx as unknown as TenantTransactionClient, p.original.entry_id);
    if (!empresa) continue;
    empresasDosEstornos.add(empresa);
    if (temEncargosOuDesconto(p.original)) empresasComEncargo.add(empresa);
  }
  const fechado = await guardaDoPeriodo(tx as unknown as TenantTransactionClient, [
    ...[...empresasDosEstornos].map((companyId) => ({ companyId, data: ctx.instante, tipo: "financeiro" as const, field: "occurred_on" })),
    ...[...empresasComEncargo].map((companyId) => ({ companyId, data: ctx.instante, tipo: "economico" as const, field: "occurred_on" })),
  ]);
  if (!fechado.ok) throw new RecusaEstorno(fechado);

  const tipo = ctx.daLiquidacao?.kind ?? (planos[0].original.entry.entry_type === "expense" ? "pagar" : "receber");
  const liquidacao = await tx.emporioSettlement.create({
    data: scoped({
      kind: tipo,
      occurred_at: ctx.instante,
      operation_key: `estorno:${ctx.chave}`,
      created_by_user_id: ator.id,
      notes: ctx.motivo,
    }),
  });

  for (const p of planos) {
    const neg = await tx.financialPayment.create({
      data: scoped({
        entry_id: p.original.entry_id,
        amount: -p.valorCent / 100,
        // O estorno de baixa com encargos ou desconto é do restante inteiro e leva os MESMOS encargos com sinal
        // trocado: `dinheiroDaBaixa` do estorno sai igual a menos o dinheiro da original, e quem soma o dinheiro das
        // baixas de um título (teto de devolução, leitores de caixa) acerta sem olhar `reverses_payment_id`.
        ...encargosInvertidos(p.original),
        paid_at: ctx.instante,
        method: p.original.method,
        settlement_id: liquidacao.id,
        reverses_payment_id: p.original.id,
        reversal_reason: ctx.motivo,
        created_by_user_id: ator.id,
      }),
    });
    if (p.movimento) {
      const inversa = p.movimento.direction === "entrada" ? ("saida" as const) : ("entrada" as const);
      await tx.cashMovement.create({
        data: scoped({
          establishment_id: p.movimento.establishment_id,
          cash_register_id: p.turno?.cash_register_id ?? null,
          cash_session_id: p.turno?.id ?? null,
          bank_account_id: p.movimento.bank_account_id,
          manager_establishment_id: p.movimento.manager_establishment_id,
          direction: inversa,
          amount: p.dinheiroCent / 100,
          origin: "estorno_baixa" as const,
          occurred_at: ctx.instante,
          sale_id: p.movimento.sale_id,
          financial_payment_id: neg.id,
          reverses_movement_id: p.movimento.id,
          notes: ctx.motivo,
          created_by_user_id: ator.id,
        }),
      });
    }
    // A original ganha `reversed_at` quando o estorno a zera.
    const baixaCent = centavos(decToNum(p.original.amount) ?? 0);
    const jaEstornado = p.original.reversals.reduce((s, r) => s - centavos(decToNum(r.amount) ?? 0), 0);
    if (jaEstornado + p.valorCent >= baixaCent) {
      await tx.financialPayment.update({ where: { id: p.original.id }, data: { reversed_at: agora } });
    }
    // A conta que deixou de estar coberta volta a pendente.
    const pagamentos = await tx.financialPayment.findMany({ where: { entry_id: p.original.entry_id }, select: { amount: true } });
    const pago = pagamentos.reduce((s, x) => s + centavos(decToNum(x.amount) ?? 0), 0);
    if (p.original.entry.status === "paid" && pago < centavos(decToNum(p.original.entry.amount) ?? 0)) {
      await tx.financialEntry.update({
        where: { id: p.original.entry_id },
        data: { status: "pending", paid_at: null },
      });
      p.original.entry.status = "pending";
    }
  }

  // C25: o cheque ainda na carteira volta para o cliente, com o motivo do estorno.
  for (const c of chequesDaLiquidacao) {
    const r = await tx.emporioCheck.updateMany({
      where: { id: c.id, status: { in: ["recebido", "reapresentado"] } },
      data: { status: "devolvido_ao_cliente", returned_at: ctx.instante, return_reason: ctx.motivo, updated_by_user_id: ator.id },
    });
    if (r.count === 0) {
      throw new RecusaEstorno(fail("CHECK_LEFT_WALLET", "Um cheque dessa liquidação mudou de situação agora há pouco: confira a carteira e tente de novo.", 409));
    }
    await registrarNoHistorico(tx, ator, {
      action: "cheque.devolvido_ao_cliente",
      establishment_id: c.establishment_id,
      target_type: "cheque",
      target_id: c.id,
      summary: `Devolveu ao cliente o ${c.number ? `cheque ${c.number}` : "cheque sem número"} de ${dinheiro(decToNum(c.amount) ?? 0)}: a liquidação foi estornada (${ctx.motivo})`,
    });
  }

  const total = planos.reduce((s, p) => s + p.valorCent, 0);
  if (ctx.daLiquidacao) {
    await registrarNoHistorico(tx, ator, {
      action: "baixa.estornar_liquidacao",
      establishment_id: planos[0].movimento?.establishment_id ?? planos[0].movimento?.manager_establishment_id ?? planos[0].original.entry.establishment_id,
      target_type: "liquidacao",
      target_id: ctx.daLiquidacao.id,
      summary: `Estornou a liquidação de ${planos.length} baixa(s), ${dinheiro(total / 100)}: ${ctx.motivo}`,
    });
  } else {
    const p = planos[0];
    await registrarNoHistorico(tx, ator, {
      action: "baixa.estornar",
      establishment_id: p.movimento?.establishment_id ?? p.movimento?.manager_establishment_id ?? p.original.entry.establishment_id,
      target_type: p.original.entry.entry_type === "expense" ? "despesa" : "fiado",
      target_id: p.original.entry_id,
      summary: `Estornou ${dinheiro(p.valorCent / 100)} de uma baixa de ${dinheiro((centavos(decToNum(p.original.amount) ?? 0)) / 100)}: ${ctx.motivo}`,
    });
  }
  return liquidacao.id;
}

/**
 * Task 3 (C8, C9): o estorno por dentro de OUTRA transação, para os caminhos que antes apagavam a baixa (cheque
 * devolvido, boleto para o fiado). Mesma regra do estorno público (teto, `reversed_at`, conta reaberta, Histórico),
 * sem papel nem data própria (quem chama já conferiu a permissão dele) e sem dinheiro (ver `semDinheiro`). Devolve
 * a recusa para o chamador abortar a transação dele; `PAYMENT_ALREADY_REVERSED` quando a baixa já foi estornada.
 */
export async function estornarBaixaSemDinheiroNaTransacao(
  tx: Tx,
  ator: Ator,
  paymentId: string,
  motivo: string,
  chave: string,
): Promise<ActionResult<null>> {
  const agora = new Date();
  try {
    await executarEstornos(tx, ator, [{ paymentId, amountCent: null }], {
      motivo,
      chave,
      dia: hojeEmBrasilia(agora),
      instante: agora,
      campoDoValor: "amount",
      daLiquidacao: null,
      semDinheiro: true,
    });
    return ok(null);
  } catch (err) {
    if (err instanceof RecusaEstorno) return err.recusa;
    throw err;
  }
}

/**
 * Task 8 (C18): o estorno COM dinheiro por dentro de OUTRA transação, para o lançamento direto estornar a baixa e
 * cancelar o título de uma vez. Mesma regra do estorno público (inverso exato do movimento, teto, saldo da gaveta e
 * da conta), na data de hoje; o papel e o motivo são de quem chama. Devolve a recusa para o chamador abortar a dele.
 */
export async function estornarBaixaNaTransacao(
  tx: Tx,
  ator: Ator,
  paymentId: string,
  motivo: string,
  chave: string,
  confirmarSaldoNegativo?: boolean,
): Promise<ActionResult<{ settlement_id: string }>> {
  const agora = new Date();
  try {
    const id = await executarEstornos(tx, ator, [{ paymentId, amountCent: null }], {
      motivo,
      chave,
      dia: hojeEmBrasilia(agora),
      instante: agora,
      confirmar: confirmarSaldoNegativo,
      campoDoValor: "amount",
      daLiquidacao: null,
      doLancamentoDireto: true,
    });
    return ok({ settlement_id: id });
  } catch (err) {
    if (err instanceof RecusaEstorno) return err.recusa;
    throw err;
  }
}

/**
 * Q555: estorna o que foi pago no próprio lançamento, por dentro da transação de quem cancela a compra ou corrige a
 * nota. Mesma regra do estorno público; o papel é o do botão de quem chama, e a data é a que a prévia mostrou (Q558).
 */
export async function estornarBaixasDoLancamentoNaTx(
  tx: Tx,
  ator: Ator,
  baixas: BaixaDoLancamento[],
  motivo: string,
): Promise<ActionResult<null>> {
  try {
    for (const b of baixas) {
      await executarEstornos(tx, ator, [{ paymentId: b.payment_id, amountCent: null }], {
        motivo,
        chave: `desfazer:${b.payment_id}`,
        dia: b.dia,
        instante: b.instante,
        campoDoValor: "refund_total",
        daLiquidacao: null,
      });
    }
    return ok(null);
  } catch (err) {
    if (err instanceof RecusaEstorno) return err.recusa;
    throw err;
  }
}

function encargosInvertidos(o: { interest_amount: unknown; fine_amount: unknown; other_charges_amount: unknown; discount_amount: unknown }) {
  if (!temEncargosOuDesconto(o)) return {};
  const inv = (v: unknown) => {
    const c = centavos(decToNum(v) ?? 0);
    return c > 0 ? -c / 100 : null;
  };
  return {
    interest_amount: inv(o.interest_amount),
    fine_amount: inv(o.fine_amount),
    other_charges_amount: inv(o.other_charges_amount),
    discount_amount: inv(o.discount_amount),
  };
}

function carregarBaixa(tx: Tx, id: string) {
  return tx.financialPayment.findFirst({
    where: { id },
    include: {
      entry: { select: { id: true, related_module: true, status: true, amount: true, entry_type: true, establishment_id: true, emporio_direct: true } },
      cash_movements: true,
      reversals: { select: { amount: true } },
      settlement: { select: { offset_id: true, offset: { select: { number: true } } } },
    },
  });
}

/** O que as duas actions conferem antes de abrir a transação: papel, motivo, chave e data. */
async function conferirComum(db: TenantPrismaClient, ator: Ator, input: EstornoInput) {
  const neg = await exigir(db, ator, "dinheiro", "estornar uma baixa");
  if (neg) return neg;
  const motivo = texto(input?.reason);
  if (!motivo) return fail("REASON_REQUIRED", "Diga o motivo do estorno.", 422, "reason");
  if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo deve ter até 300 caracteres.", 422, "reason");
  const chave = texto(input?.operation_key);
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  return null;
}

async function rodar(
  db: TenantPrismaClient,
  ator: Ator,
  itens: Item[],
  input: EstornoInput,
  daLiquidacao: { id: string; kind: "pagar" | "receber" } | null,
  campoDoValor: string,
  confere: Parameters<typeof estornoGravado>[2],
): Promise<ActionResult<EstornoView>> {
  const data = await lerDataDaBaixaDoAtor(db, ator, input.occurred_on, "occurred_on");
  if (!data.ok) return data;
  const motivo = texto(input.reason);
  const chave = texto(input.operation_key);
  try {
    const id = await runSerializableTenantTransaction(db, (tx) =>
      executarEstornos(tx, ator, itens, {
        motivo,
        chave,
        dia: data.data.dia,
        instante: data.data.instante(new Date()),
        confirmar: input.confirmar_saldo_negativo,
        campoDoValor,
        daLiquidacao,
      }),
    );
    const v = await viewDoEstorno(db, id, false);
    return v ? ok(v) : NAO_ACHADO("Estorno");
  } catch (err) {
    // A mesma chave em paralelo: a outra gravou primeiro (e a recusa, seja o teto, seja a colisão da chave
    // única, só vale se a chave segue sem estorno gravado).
    if (err instanceof RecusaEstorno || ehErroUnico(err)) {
      const igual = await estornoGravado(db, chave, confere);
      if (igual) return igual;
      if (err instanceof RecusaEstorno) return err.recusa;
    }
    throw err;
  }
}

export async function estornarBaixaAction(
  db: TenantPrismaClient,
  ator: Ator,
  paymentId: string,
  input: EstornoInput,
): Promise<ActionResult<EstornoView>> {
  const recusa = await conferirComum(db, ator, input);
  if (recusa) return recusa;
  if (typeof paymentId !== "string" || !paymentId) return NAO_ACHADO("Baixa");
  let amountCent: number | null = null;
  if (input.amount !== undefined && input.amount !== null) {
    if (!numero(input.amount) || centavos(input.amount) <= 0) {
      return fail("VALIDATION_ERROR", "O valor do estorno deve ser maior que zero.", 422, "amount");
    }
    amountCent = centavos(input.amount);
  }

  const existe = await db.financialPayment.findFirst({ where: { id: paymentId }, select: { id: true, emporio_check_id: true, reversed_at: true } });
  if (!existe) return NAO_ACHADO("Baixa");

  const confere = (reversas: { id: string }[]) => reversas.some((r) => r.id === paymentId);
  const gravado = await estornoGravado(db, texto(input.operation_key), confere);
  if (gravado) return gravado;

  // Baixa de cheque já estornada: a recusa certa é a de "já estornada", não a de "estorne a liquidação".
  if (existe.emporio_check_id && existe.reversed_at) {
    return fail("PAYMENT_ALREADY_REVERSED", "Essa baixa já foi estornada por inteiro.", 409);
  }

  // R4: estornar parte de um cheque o deixaria meio devolvido. Só a liquidação inteira (C25) ou a devolução do cheque.
  if (existe.emporio_check_id) {
    return fail(
      "CHECK_IN_PAYMENT",
      "Essa baixa foi paga com cheque: estorne a liquidação inteira ou registre a devolução do cheque.",
      409,
    );
  }

  return rodar(db, ator, [{ paymentId, amountCent }], input, null, "amount", confere);
}

export async function estornarLiquidacaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  settlementId: string,
  input: Omit<EstornoInput, "amount">,
): Promise<ActionResult<EstornoView>> {
  const recusa = await conferirComum(db, ator, input);
  if (recusa) return recusa;
  if (typeof settlementId !== "string" || !settlementId) return NAO_ACHADO("Liquidação");

  const l = await db.emporioSettlement.findFirst({
    where: { id: settlementId },
    include: { payments: { select: { id: true, amount: true, reversals: { select: { amount: true } } } } },
  });
  if (!l) return NAO_ACHADO("Liquidação");

  const confere = (reversas: { settlement_id: string | null }[]) => reversas.every((r) => r.settlement_id === settlementId);
  const gravado = await estornoGravado(db, texto(input.operation_key), confere);
  if (gravado) return gravado;

  const positivas = l.payments.filter((p) => centavos(decToNum(p.amount) ?? 0) > 0);
  if (positivas.length === 0) {
    return fail("NOT_REVERSIBLE", "Essa liquidação é um estorno: não há baixa para estornar.", 422);
  }
  const vivas = positivas.filter(
    (p) => centavos(decToNum(p.amount) ?? 0) + p.reversals.reduce((s, r) => s + centavos(decToNum(r.amount) ?? 0), 0) > 0,
  );
  if (vivas.length === 0) {
    return fail("PAYMENT_ALREADY_REVERSED", "Todas as baixas dessa liquidação já foram estornadas.", 409);
  }
  return rodar(db, ator, vivas.map((p) => ({ paymentId: p.id, amountCent: null })), input, { id: l.id, kind: l.kind }, "amount", confere);
}
