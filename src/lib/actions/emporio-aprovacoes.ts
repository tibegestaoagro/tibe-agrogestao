import type { Prisma } from "@/generated/prisma/client";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { TenantPrismaClient } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { decToNum } from "@/lib/serialize";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { exigir } from "@/lib/emporio/papel";
import { lerPagina, recortar } from "@/lib/emporio/paginacao";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { escritaComDataDeHoje, semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { executarPagamentoDeContas, RecusaDespesa, type PagarDespesasInput } from "@/lib/actions/emporio-despesas";
import {
  INCLUDE_PEDIDO,
  pagamentoDoDia,
  viewDoPedidoDePagamento,
  viewsDosPedidos,
  type PedidoDePagamentoView,
} from "@/lib/emporio/pedido-pagamento";

export { avisarAprovadores } from "@/lib/emporio/pedido-pagamento";
export type { PedidoDePagamentoView } from "@/lib/emporio/pedido-pagamento";

/**
 * Meu Empório, entrega 3 do financeiro (Q227): a alçada de pagamento. Quem não é da conta (Dono e Gerente geral)
 * e paga acima do teto cria um pedido (em `pagarDespesasAction`); aqui o pedido é lido, aprovado (e aí o
 * pagamento acontece, com o saldo conferido na hora) ou recusado com motivo.
 */

const STATUS = ["pendente", "aprovado", "recusado", "vencido"] as const;
const DECIDIDOS = ["aprovado", "recusado", "vencido"];
type StatusDoPedido = (typeof STATUS)[number];

const NAO_ACHADO = () => fail("NOT_FOUND", "Pedido de pagamento não encontrado.", 404, "request_id");
const NAO_PENDENTE = () => fail("PEDIDO_NAO_PENDENTE", "Este pedido já foi decidido.", 409, "request_id");

export async function listarPedidosDePagamentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { status?: StatusDoPedido | "decididos"; before?: string; before_id?: string; page?: number; per_page?: number; order?: "asc" | "desc" } = {},
): Promise<ActionResult<{ linhas: PedidoDePagamentoView[]; total: number; page: number; per_page: number }>> {
  const neg = await exigir(db, ator, "dinheiro", "ver os pedidos de pagamento");
  if (neg) return neg;
  const status = opts?.status;
  if (status !== undefined && status !== "decididos" && !STATUS.includes(status)) {
    return fail("VALIDATION_ERROR", "Escolha um estado válido: pendente, aprovado, recusado, vencido ou decididos.", 422, "status");
  }
  if (status === "decididos") {
    // Cursor: `before` é o decided_at do último item da página anterior (ISO) e `before_id` o id dele, que desempata
    // pedidos decididos no mesmo instante. Sem `before_id` vale o corte antigo (só `decided_at` menor).
    const antes = opts?.before ? new Date(opts.before) : null;
    if (antes && Number.isNaN(antes.getTime())) {
      return fail("VALIDATION_ERROR", "Cursor inválido: use uma data ISO8601.", 422, "before");
    }
    const antesId = typeof opts?.before_id === "string" && opts.before_id ? opts.before_id : null;
    if (antesId && !antes) {
      return fail("VALIDATION_ERROR", "Informe também o cursor before (data ISO8601).", 422, "before");
    }
    const corte: Prisma.EmporioPaymentRequestWhereInput = !antes
      ? {}
      : antesId
        ? { OR: [{ decided_at: { lt: antes } }, { decided_at: antes, id: { lt: antesId } }] }
        : { decided_at: { lt: antes } };
    const decididos = await db.emporioPaymentRequest.findMany({
      where: { status: { in: DECIDIDOS }, ...corte },
      include: INCLUDE_PEDIDO,
      orderBy: [{ decided_at: "desc" }, { id: "desc" }],
      take: DECIDIDOS_POR_VEZ,
    });
    // Os decididos seguem pelo cursor ("Ver mais antigos"); `total` conta todos, `page` e `per_page` dizem o recorte.
    const total = await db.emporioPaymentRequest.count({ where: { status: { in: DECIDIDOS } } });
    return ok({ linhas: await viewsDosPedidos(db, decididos), total, page: 1, per_page: DECIDIDOS_POR_VEZ });
  }
  // Q366 (achado do juiz, 18/11): os pendentes e os de um estado paginam como as outras listas, sem o corte
  // silencioso em 200. Os pendentes vêm do mais antigo (a fila de quem aprova); os outros, do mais novo.
  const pg = lerPagina({ page: opts.page, per_page: opts.per_page, order: opts.order ?? (status === "pendente" ? "asc" : "desc") }, "pedidos");
  if (!pg.ok) return pg;
  const where: Prisma.EmporioPaymentRequestWhereInput = status ? { status } : {};
  const total = await db.emporioPaymentRequest.count({ where });
  const { page, skip, take } = recortar(total, pg.data);
  const linhas = await db.emporioPaymentRequest.findMany({
    where,
    include: INCLUDE_PEDIDO,
    orderBy: [{ created_at: pg.data.order }, { id: pg.data.order }],
    skip,
    take,
  });
  return ok({ linhas: await viewsDosPedidos(db, linhas), total, page, per_page: pg.data.porPagina });
}

/** O `pay_input` do pedido (gravado por `pagarDespesas`): os `valores` e as `origens` do pagamento pedido. Nulo nos pedidos antigos. */
function lerPayInput(
  bruto: Prisma.JsonValue | null,
): { valores: PagarDespesasInput["valores"] | null; origens: PagarDespesasInput["origens"] | null; check_ids: string[] | null } | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const o = bruto as { valores?: unknown; origens?: unknown; check_ids?: unknown };
  return {
    valores: Array.isArray(o.valores) ? (o.valores as PagarDespesasInput["valores"]) : null,
    origens: Array.isArray(o.origens) ? (o.origens as PagarDespesasInput["origens"]) : null,
    check_ids: Array.isArray(o.check_ids) && o.check_ids.length > 0 ? (o.check_ids as string[]) : null,
  };
}

/** Quantos decididos cada "Ver mais antigos" traz. */
const DECIDIDOS_POR_VEZ = 200;

export async function aprovarPedidoDePagamentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  opts: { confirmar_saldo_negativo?: boolean } = {},
): Promise<ActionResult<PedidoDePagamentoView>> {
  const neg = await exigir(db, ator, "conta", "aprovar pagamentos");
  if (neg) return neg;
  // A aprovação paga com a data de HOJE (o pedido não guarda `paid_at`); a guarda do período roda dentro de `executarPagamentoDeContas`.
  escritaComDataDeHoje();
  const existe = typeof id === "string" && id ? await db.emporioPaymentRequest.findFirst({ where: { id }, select: { id: true } }) : null;
  if (!existe) return NAO_ACHADO();

  let saiu: { cash_amount: number; interest: number; fine: number } | null = null;
  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      // Relê dentro da transação: duas aprovações ao mesmo tempo pagariam duas vezes.
      const p = await tx.emporioPaymentRequest.findFirst({ where: { id } });
      if (!p) throw new RecusaDespesa(NAO_ACHADO());
      if (p.status !== "pendente") throw new RecusaDespesa(NAO_PENDENTE());
      // A tela mostra `total`: o que o aprovador viu é o que se paga. Se o aberto atual das contas difere do total do
      // pedido (conta que sumiu, foi paga ou mudou de valor por outro caminho), NÃO paga: o pedido segue pendente,
      // com a falha gravada, e quem pediu refaz ou o aprovador recusa.
      const contas = await tx.financialEntry.findMany({
        where: { id: { in: p.entry_ids } },
        select: { id: true, status: true, amount: true, payments: { select: { amount: true } } },
      });
      const abertoAgoraCent = contas.reduce((soma, c) => {
        if (c.status !== "pending") return soma;
        const pago = c.payments.reduce((s, x) => s + Math.round((decToNum(x.amount) ?? 0) * 100), 0);
        return soma + Math.round((decToNum(c.amount) ?? 0) * 100) - pago;
      }, 0);
      const totalPedidoCent = Math.round((decToNum(p.total) ?? 0) * 100);
      // Pedido com `valores` guardados (valor por conta, desconto, encargos): `total` é o DINHEIRO e não o aberto, então
      // o que vale é refazer o pagamento com o que foi guardado, e as validações dele dizem se ainda cabe.
      const guardado = lerPayInput(p.pay_input);
      // Com cheques guardados, `total` é só o dinheiro (o aberto menos os cheques): quem confere a soma é o pagamento.
      if (contas.length !== p.entry_ids.length || (!guardado?.valores && !guardado?.check_ids && abertoAgoraCent !== totalPedidoCent)) {
        const msg = `O valor das contas mudou desde o pedido: ${dinheiro(abertoAgoraCent / 100)} agora, ${dinheiro(totalPedidoCent / 100)} no pedido. Recuse este pedido e quem pediu refaz.`;
        throw new RecusaDespesa(fail("PEDIDO_DESATUALIZADO", msg, 409, "request_id"));
      }
      // Q586: a origem única pela gerência está só em `pay_input` (a coluna `establishment_id` guarda a loja dela, e sozinha
      // leria como gaveta). Volta como `from`, que leva o total que as contas pedirem HOJE, como na gaveta única: o valor
      // guardado recusaria (`TOTAL_MISMATCH`) se a regra de juros e multa somasse encargo depois do pedido.
      const unica = guardado?.origens?.length === 1 ? guardado.origens[0].from : null;
      const gerenciaUnica = unica?.manager_establishment_id ? { manager_establishment_id: unica.manager_establishment_id } : null;
      // A data do pagamento é a da aprovação, num instante só: o dia dos encargos e o da baixa são o mesmo.
      const agora = new Date();
      // Q693: o item que quitava paga os encargos de hoje, e a diferença para o pedido entra na primeira origem.
      const dia = await pagamentoDoDia(tx, p.pay_input, p.entry_ids, contas, diaIsoEmBrasilia(agora));
      if (dia?.mudou) {
        const msg = `O valor das contas mudou desde o pedido: ${dinheiro(dia.mudou.agoraCent / 100)} agora, ${dinheiro(dia.mudou.antesCent / 100)} no pedido. Recuse este pedido e quem pediu refaz.`;
        throw new RecusaDespesa(fail("PEDIDO_DESATUALIZADO", msg, 409, "request_id"));
      }
      const valores = dia ? dia.valores : guardado?.valores;
      const origens =
        dia && guardado?.origens
          ? guardado.origens.map((o, i) => (i === 0 ? { ...o, amount: (Math.round(o.amount * 100) + dia.totalCent - totalPedidoCent) / 100 } : o))
          : guardado?.origens;
      let pago: Awaited<ReturnType<typeof executarPagamentoDeContas>>;
      try {
        pago = await executarPagamentoDeContas(
          tx,
          ator,
          {
            entry_ids: p.entry_ids,
            from: gerenciaUnica ?? { establishment_id: p.establishment_id, bank_account_id: p.bank_account_id },
            cash_register_id: p.cash_register_id,
            ...(valores ? { valores: valores as PagarDespesasInput["valores"] } : {}),
            ...(origens && !gerenciaUnica ? { origens } : {}),
            paid_at: agora,
            ...(guardado?.check_ids ? { check_ids: guardado.check_ids } : {}),
            confirmar_saldo_negativo: opts?.confirmar_saldo_negativo === true,
          },
          { pagoPor: ator },
        );
      } catch (err) {
        // Os valores guardados já valeram quando o pedido abriu: "o valor passa do que falta" agora é o aberto que mudou.
        // As outras recusas do campo `valores` (conta repetida, valor zero, não cobre os encargos) seguem como são.
        if (guardado?.valores && err instanceof RecusaDespesa && !err.recusa.ok && err.recusa.code === "AMOUNT_EXCEEDS_OPEN") {
          const msg = `O que falta pagar nas contas mudou desde o pedido e os valores guardados não cabem mais (${err.recusa.message}). Recuse este pedido e quem pediu refaz.`;
          throw new RecusaDespesa(fail("PEDIDO_DESATUALIZADO", msg, 409, "request_id"));
        }
        throw err;
      }
      await tx.emporioPaymentRequest.update({
        where: { id },
        data: { status: "aprovado", decided_by_user_id: ator.id, decided_at: new Date(), last_failure: null },
      });
      // C99: o encargo automático é calculado na data da execução, então o dinheiro que sai pode passar do total do pedido.
      const centavos = (n: number) => Math.round(n * 100);
      const soma = (f: (x: (typeof pago.pagos)[number]) => number) => pago.pagos.reduce((s, x) => s + centavos(f(x)), 0) / 100;
      saiu = { cash_amount: soma((x) => x.cash_amount), interest: soma((x) => x.interest), fine: soma((x) => x.fine) };
      const comEncargo = saiu.interest > 0 || saiu.fine > 0;
      const diferente = centavos(saiu.cash_amount) !== totalPedidoCent;
      await registrarNoHistorico(tx, ator, {
        action: "pagamento.aprovar",
        establishment_id: p.establishment_id,
        target_type: "pedido_pagamento",
        target_id: p.id,
        summary:
          comEncargo || diferente
            ? `Aprovou o pagamento de ${p.entry_ids.length} conta(s): pedido de ${dinheiro(Number(p.total))}, saíram ${dinheiro(saiu.cash_amount)}${
                comEncargo ? ` (juros ${dinheiro(saiu.interest)} e multa ${dinheiro(saiu.fine)} pelo atraso)` : ""
              }`
            : `Aprovou o pagamento de ${p.entry_ids.length} conta(s), ${dinheiro(Number(p.total))}`,
      });
    });
  } catch (err) {
    if (!(err instanceof RecusaDespesa)) throw err;
    const r = err.recusa;
    // A transação desfez tudo: o pedido segue pendente, e a falha fica gravada para quem abrir a lista.
    if (!r.ok && r.code !== "PEDIDO_NAO_PENDENTE" && r.code !== "NOT_FOUND") {
      await db.emporioPaymentRequest.updateMany({ where: { id, status: "pendente" }, data: { last_failure: r.message } });
    }
    return r;
  }
  const view = await viewDoPedidoDePagamento(db, id);
  const dinheiroQueSaiu = saiu as { cash_amount: number; interest: number; fine: number } | null;
  return view ? ok(dinheiroQueSaiu ? { ...view, paid: dinheiroQueSaiu } : view) : NAO_ACHADO();
}

export async function recusarPedidoDePagamentoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: { reason: string },
): Promise<ActionResult<PedidoDePagamentoView>> {
  const neg = await exigir(db, ator, "conta", "recusar pagamentos");
  if (neg) return neg;
  semEfeitoNoPeriodo("recusar só marca o pedido como recusado: nenhum dinheiro se move");
  const motivo = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (motivo.length < 3 || motivo.length > 300) {
    return fail("VALIDATION_ERROR", "Diga o motivo da recusa, de 3 a 300 caracteres.", 422, "reason");
  }
  const existe = typeof id === "string" && id ? await db.emporioPaymentRequest.findFirst({ where: { id }, select: { id: true } }) : null;
  if (!existe) return NAO_ACHADO();

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const p = await tx.emporioPaymentRequest.findFirst({ where: { id } });
      if (!p) throw new RecusaDespesa(NAO_ACHADO());
      if (p.status !== "pendente") throw new RecusaDespesa(NAO_PENDENTE());
      await tx.emporioPaymentRequest.update({
        where: { id },
        data: { status: "recusado", reason: motivo, decided_by_user_id: ator.id, decided_at: new Date() },
      });
      await registrarNoHistorico(tx, ator, {
        action: "pagamento.recusar",
        establishment_id: p.establishment_id,
        target_type: "pedido_pagamento",
        target_id: p.id,
        summary: `Recusou o pagamento de ${p.entry_ids.length} conta(s), ${dinheiro(Number(p.total))}: ${motivo}`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDespesa) return err.recusa;
    throw err;
  }
  const view = await viewDoPedidoDePagamento(db, id);
  return view ? ok(view) : NAO_ACHADO();
}
