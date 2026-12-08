import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { lerPagina, recortar } from "@/lib/emporio/paginacao";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { chaveDeSistemaPara, idDoCentroDeSistema } from "@/lib/emporio/estrutura";
import { createLinkedEntry, isSerializableConflict, runSerializableTenantTransaction } from "@/lib/financial";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { exigirUma } from "@/lib/emporio/papel";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { cruzarLojas } from "@/lib/actions/emporio-empresas";
import { registrarNoHistorico, dinheiro } from "@/lib/emporio/historico";
import { empresaDaLoja, guardaDoPeriodo } from "@/lib/emporio/fechamento";
import { conferidaPelaAntecipacao } from "@/lib/actions/emporio-conferencia-cartao";
import { CATEGORIA_ANTECIPACAO, hojeEmBrasilia, pctEfetivoMes, ratearCustoCent } from "@/lib/emporio/cartao";

/**
 * Meu Empório, antecipação de recebíveis do cartão (Q262). A validação é em
 * TypeScript puro: o agente do WhatsApp chama estas funções sem o Zod da rota.
 *
 * A operação NÃO grava saldo (invariante 2): ela troca `effective_on` e
 * `effective_net` das parcelas, e o saldo da conta segue sendo a soma dos
 * líquidos efetivos que já venceram. O custo é uma despesa paga por loja, e
 * desfazer volta as parcelas ao previsto e cancela essas despesas.
 */

const DIA_MS = 86_400_000;
const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const reais = (cent: number) => Math.round(cent) / 100;
const diaDe = (d: Date) => d.toISOString().slice(0, 10);
/** A meia-noite UTC do dia: o valor que uma coluna `@db.Date` guarda. */
const soODia = (d: Date) => new Date(`${diaDe(d)}T00:00:00.000Z`);
const dataValida = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());

const PERMISSAO: ["gestor_da_loja", "dinheiro"] = ["gestor_da_loja", "dinheiro"];

export type AntecipacaoView = {
  id: string;
  kind: "pontual" | "automatica";
  acquirer_name: string | null;
  bank_account_id: string;
  bank_account_name: string;
  operated_on: string;
  gross_amount: number;
  expected_net: number;
  received_net: number;
  fee_amount: number;
  /** Custo / previsto, ao mês, pela média dos dias antecipados ponderada pelo líquido; nulo sem parcelas vivas ou com dias zero. */
  effective_pct_month: number | null;
  receivables_count: number;
  undone_at: string | null;
  can_undo: boolean;
};

const INCLUDE_OPERACAO = {
  acquirer: { select: { name: true } },
  bank_account: { select: { name: true } },
  receivables: {
    select: {
      establishment_id: true,
      gross_amount: true,
      expected_on: true,
      effective_net: true,
      anticipation_fee: true,
      reconciled_at: true,
      canceled_at: true,
      sale: { select: { status: true } },
    },
  },
} as const;

type OperacaoRow = Prisma.CardAnticipationGetPayload<{ include: typeof INCLUDE_OPERACAO }>;

/**
 * O alcance da lista limita também os totais. Depois de desfazer, só o custo por loja
 * permanece documentado nas despesas: as parcelas desvinculadas não podem ser inferidas.
 */
function viewDaOperacao(o: OperacaoRow, lojas: Set<string> | null = null, custoSemParcelasCent = 0): AntecipacaoView {
  const restrita = lojas !== null;
  const parcelas = lojas ? o.receivables.filter((r) => lojas.has(r.establishment_id)) : o.receivables;
  let brutoCent = 0;
  let previstoCent = 0;
  let recebidoCent = 0;
  let feeCent = 0;
  let pesoTotal = 0;
  let pesoDias = 0;
  for (const r of parcelas) {
    const efetivo = centavos(decToNum(r.effective_net) ?? 0);
    const taxa = centavos(decToNum(r.anticipation_fee) ?? 0);
    const liquido = efetivo + taxa;
    const dias = Math.max(0, Math.round((r.expected_on.getTime() - o.operated_on.getTime()) / DIA_MS));
    brutoCent += centavos(decToNum(r.gross_amount) ?? 0);
    previstoCent += liquido;
    recebidoCent += efetivo;
    feeCent += taxa;
    pesoTotal += liquido;
    pesoDias += liquido * dias;
  }
  const fee = restrita ? reais(o.receivables.length > 0 ? feeCent : custoSemParcelasCent) : (decToNum(o.fee_amount) ?? 0);
  const previsto = restrita ? reais(previstoCent) : (decToNum(o.expected_net) ?? 0);
  const mediaDias = pesoTotal > 0 ? pesoDias / pesoTotal : 0;
  const pctMes = pctEfetivoMes(centavos(fee), centavos(previsto), mediaDias);
  const conciliada = o.receivables.some((r) => r.reconciled_at !== null && !conferidaPelaAntecipacao(r, o));
  return {
    id: o.id,
    kind: o.kind,
    acquirer_name: o.acquirer?.name ?? null,
    bank_account_id: o.bank_account_id,
    bank_account_name: o.bank_account.name,
    operated_on: diaDe(o.operated_on),
    gross_amount: restrita ? reais(brutoCent) : (decToNum(o.gross_amount) ?? 0),
    expected_net: previsto,
    received_net: restrita ? reais(recebidoCent) : (decToNum(o.received_net) ?? 0),
    fee_amount: fee,
    effective_pct_month: pctMes,
    receivables_count: parcelas.length,
    undone_at: isoOrNull(o.undone_at),
    can_undo:
      (!lojas || o.receivables.every((r) => lojas.has(r.establishment_id))) &&
      o.kind === "pontual" &&
      o.undone_at === null &&
      !conciliada &&
      !o.receivables.some((r) => r.canceled_at !== null || r.sale.status === "cancelada"),
  };
}

/** Aborta a transação com uma recusa de negócio (o rollback desfaz o que já foi escrito). */
class AbortarAntecipacao extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("antecipação abortada");
  }
}

const NAO_ACHADA = () => fail("NOT_FOUND", "Antecipação não encontrada.", 404);
const PARCELA_NAO_ACHADA = () => fail("NOT_FOUND", "Parcela não encontrada.", 404, "receivable_ids");

// ---------------------------------------------------------------------------
// Listar
// ---------------------------------------------------------------------------

export async function listarAntecipacoesAction(
  db: TenantPrismaClient,
  ator: Ator,
  filtro: {
    de?: Date | null;
    ate?: Date | null;
    establishment_id?: string | null;
    /** O recorte de uma empresa: só as operações das lojas deste conjunto, cruzado com o alcance do papel. */
    lojas?: Set<string> | null;
    before?: { operated_on: Date; id: string } | null;
    limit?: number;
    page?: number;
    per_page?: number;
    order?: "asc" | "desc";
  } = {},
): Promise<ActionResult<{ linhas: AntecipacaoView[]; total: number; page: number; per_page: number }>> {
  const neg = await exigirUma(db, ator, PERMISSAO, "ver as antecipações");
  if (neg) return neg;
  // O cursor `before` (sempre em ordem decrescente) é o caminho antigo: sem `page` nem `limit`, mantém o corte em 200.
  const pg = lerPagina({ ...filtro, limit: filtro?.limit ?? (filtro?.before ? 200 : undefined) }, "antecipações");
  if (!pg.ok) return pg;

  const visiveis = await lojasDoAtor(db, ator);
  const pedida = typeof filtro?.establishment_id === "string" && filtro.establishment_id ? filtro.establishment_id : null;
  const alcanceBase = cruzarLojas(visiveis, filtro?.lojas ?? null);
  const alcance = pedida ? new Set(alcanceBase && !alcanceBase.has(pedida) ? [] : [pedida]) : alcanceBase;
  const custosPorOperacao = new Map<string, number>();
  const where: Prisma.CardAnticipationWhereInput = {};
  if (dataValida(filtro?.de) || dataValida(filtro?.ate)) {
    where.operated_on = {
      ...(dataValida(filtro?.de) ? { gte: soODia(filtro.de) } : {}),
      ...(dataValida(filtro?.ate) ? { lte: soODia(filtro.ate) } : {}),
    };
  }
  if (alcance) {
    const lojas = [...alcance];
    // A operação desfeita já não tem parcelas: a loja dela é a da despesa (cancelada) que gerou.
    const despesas = await db.financialEntry.findMany({
      where: {
        related_module: "emporio",
        entry_type: "expense",
        category: CATEGORIA_ANTECIPACAO,
        establishment_id: { in: lojas },
      },
      select: { related_id: true, amount: true },
    });
    for (const d of despesas) {
      if (d.related_id) custosPorOperacao.set(d.related_id, (custosPorOperacao.get(d.related_id) ?? 0) + centavos(decToNum(d.amount) ?? 0));
    }
    where.OR = [
      { receivables: { some: { establishment_id: { in: lojas } } } },
      { id: { in: despesas.map((d) => d.related_id).filter((x): x is string => !!x) } },
    ];
  }

  // Cursor: o dia e o id da última operação da página anterior; o `id` desempata operações do mesmo dia.
  const antes = filtro?.before;
  if (antes != null) {
    if (typeof antes !== "object" || !dataValida(antes.operated_on) || typeof antes.id !== "string" || !antes.id) {
      return fail("VALIDATION_ERROR", "Cursor inválido: informe a data e o id da última antecipação da página.", 422, "before");
    }
    const corte: Prisma.CardAnticipationWhereInput = {
      OR: [{ operated_on: { lt: soODia(antes.operated_on) } }, { operated_on: soODia(antes.operated_on), id: { lt: antes.id } }],
    };
    where.AND = [corte];
  }

  const total = await db.cardAnticipation.count({ where });
  const { page, skip, take } = recortar(total, pg.data);
  const rows = await db.cardAnticipation.findMany({
    where,
    include: INCLUDE_OPERACAO,
    orderBy: [{ operated_on: pg.data.order }, { id: pg.data.order }],
    skip,
    take,
  });
  return ok({
    linhas: rows.map((r) => viewDaOperacao(r, alcance, custosPorOperacao.get(r.id) ?? 0)),
    total,
    page,
    per_page: pg.data.porPagina,
  });
}

// ---------------------------------------------------------------------------
// Antecipar
// ---------------------------------------------------------------------------

export type AnteciparInput = {
  receivable_ids: string[];
  operated_on: Date;
  received_net: number;
  notes?: string | null;
};

/**
 * C195: o corpo da antecipação pontual. `anteciparAction` chama com `aceitaJaCaidas: false` (só se antecipa o que
 * cai depois da data da operação); o recebimento pela venda (C196) chama com `true`, e a parcela que já caiu entra
 * sem mudar de dia. Com `venda`, as parcelas, o recebido e o Histórico vêm da venda, dentro da mesma transação.
 */
type OpcoesDoNucleo = {
  aceitaJaCaidas: boolean;
  venda?: { id: string; taxaCent: number; observacao: string | null };
};

const TAXA_DA_ANTECIPACAO = "Taxa de antecipação";
const SEM_PARCELA = () => fail("SEM_PARCELA", "Esta venda não tem parcela de cartão a receber.", 409);

async function executarAntecipacao(
  db: TenantPrismaClient,
  ator: Ator,
  input: AnteciparInput,
  opcoes: OpcoesDoNucleo,
): Promise<ActionResult<AntecipacaoView>> {
  const venda = opcoes.venda;
  const neg = await exigirUma(db, ator, PERMISSAO, "antecipar recebíveis do cartão");
  if (neg) return neg;

  const bruto = Array.isArray(input?.receivable_ids) ? input.receivable_ids : [];
  const ids = [...new Set(bruto.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()))];
  if (!venda && ids.length === 0) {
    return fail("VALIDATION_ERROR", "Escolha ao menos uma parcela para antecipar.", 422, "receivable_ids");
  }
  if (!dataValida(input?.operated_on)) {
    return fail("VALIDATION_ERROR", "Informe a data da operação.", 422, "operated_on");
  }
  const dia = soODia(input.operated_on);
  if (dia.getTime() > hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "A data da operação não pode estar no futuro.", 422, "operated_on");
  }
  if (!venda && (typeof input.received_net !== "number" || !Number.isFinite(input.received_net) || input.received_net <= 0)) {
    return fail("VALIDATION_ERROR", "Informe o valor que a adquirente pagou, maior que zero.", 422, "received_net");
  }
  if (input.notes != null && typeof input.notes !== "string") {
    return fail("VALIDATION_ERROR", "A observação deve ser um texto.", 422, "notes");
  }
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim().slice(0, 500) : null;
  let recebidoCent = venda ? 0 : centavos(input.received_net);

  try {
    const id = await runSerializableTenantTransaction(db, async (tx) => {
      const visiveis = await lojasDoAtor(db, ator);
      let numeroDaVenda = 0;
      let parcelas: Awaited<ReturnType<typeof tx.cardReceivable.findMany>>;
      if (venda) {
        const v = await tx.emporioSale.findFirst({ where: { id: venda.id }, select: { number: true, establishment_id: true, sold_at: true, status: true } });
        if (!v || (visiveis && !visiveis.has(v.establishment_id))) throw new AbortarAntecipacao(fail("NOT_FOUND", "Venda não encontrada.", 404));
        const negVenda = await exigirUma(db, ator, PERMISSAO, "antecipar recebíveis do cartão", v.establishment_id);
        if (negVenda) throw new AbortarAntecipacao(negVenda);
        if (v.status === "cancelada") throw new AbortarAntecipacao(SEM_PARCELA());
        numeroDaVenda = v.number;
        // As parcelas são lidas aqui, dentro da transação serializável: dois recebimentos juntos não pegam as mesmas.
        parcelas = await tx.cardReceivable.findMany({ where: { sale_id: venda.id, canceled_at: null, reconciled_at: null, anticipation_id: null } });
        if (parcelas.length === 0) throw new AbortarAntecipacao(SEM_PARCELA());
        const diaDaVenda = diaIsoEmBrasilia(v.sold_at);
        if (diaDe(dia) < diaDaVenda) {
          throw new AbortarAntecipacao(fail("VALIDATION_ERROR", "A data do recebimento não pode ser antes da venda.", 422, "received_on"));
        }
        if (new Set(parcelas.map((p) => p.bank_account_id)).size > 1) {
          throw new AbortarAntecipacao(
            fail("VALIDATION_ERROR", "As parcelas desta venda caem em contas diferentes: antecipe pela lista do A receber.", 422, "received_on"),
          );
        }
        const somaVendaCent = parcelas.reduce((s, p) => s + centavos(decToNum(p.effective_net) ?? 0), 0);
        if (venda.taxaCent >= somaVendaCent) {
          throw new AbortarAntecipacao(
            fail(
              "VALIDATION_ERROR",
              `A taxa não pode ser igual ou maior que o líquido das parcelas (${dinheiro(reais(somaVendaCent))}).`,
              422,
              "fee_amount",
            ),
          );
        }
        recebidoCent = somaVendaCent - venda.taxaCent;
      } else {
        parcelas = await tx.cardReceivable.findMany({ where: { id: { in: ids } } });
        if (parcelas.length !== ids.length) throw new AbortarAntecipacao(PARCELA_NAO_ACHADA());
        if (visiveis && parcelas.some((p) => !visiveis.has(p.establishment_id))) {
          throw new AbortarAntecipacao(PARCELA_NAO_ACHADA());
        }
      }
      for (const lojaId of new Set(parcelas.map((p) => p.establishment_id))) {
        const negLoja = await exigirUma(db, ator, PERMISSAO, "antecipar recebíveis do cartão", lojaId);
        if (negLoja) throw new AbortarAntecipacao(negLoja);
      }

      // C107: a operação (a despesa do custo e a nova data das parcelas) cai em `operated_on`; mês fechado de
      // qualquer empresa das parcelas recusa antes de gravar.
      // Também o dia de que o saldo sai (`effective_on` atual de cada parcela): a data antiga e a nova (C107).
      const empresaDaLojaDaParcela = new Map<string, string>();
      for (const lojaId of new Set(parcelas.map((p) => p.establishment_id))) empresaDaLojaDaParcela.set(lojaId, await empresaDaLoja(tx, lojaId));
      // C118, econômico: o custo da antecipação é despesa de cada loja no dia da operação, e o Resultado a lê pelo
      // vencimento. Só as lojas que ficam com custo (parte maior que zero) mexem no quadro.
      const liquidosAntes = parcelas.map((p) => centavos(decToNum(p.effective_net) ?? 0));
      const custoAntesCent = liquidosAntes.reduce((a, b) => a + b, 0) - recebidoCent;
      const partesAntes = custoAntesCent > 0 ? ratearCustoCent(custoAntesCent, liquidosAntes) : liquidosAntes.map(() => 0);
      const empresasComCusto = new Set<string>();
      parcelas.forEach((p, i) => {
        if (partesAntes[i] > 0) empresasComCusto.add(empresaDaLojaDaParcela.get(p.establishment_id) as string);
      });
      const fechado = await guardaDoPeriodo(tx, [
        ...[...new Set(empresaDaLojaDaParcela.values())].map((companyId) => ({ companyId, data: dia, tipo: "financeiro" as const, field: "operated_on" })),
        ...[...empresasComCusto].map((companyId) => ({ companyId, data: dia, tipo: "economico" as const, field: "operated_on" })),
        ...parcelas.map((p) => ({
          companyId: empresaDaLojaDaParcela.get(p.establishment_id) as string,
          data: p.effective_on,
          tipo: "financeiro" as const,
          field: "receivable_ids",
        })),
      ]);
      if (!fechado.ok) throw new AbortarAntecipacao(fechado);

      const recusar = (msg: string) =>
        new AbortarAntecipacao(fail("VALIDATION_ERROR", msg, 422, "receivable_ids"));
      if (parcelas.some((p) => p.canceled_at !== null)) throw recusar("Há parcela cancelada na seleção.");
      if (parcelas.some((p) => p.anticipation_id !== null)) throw recusar("Há parcela já antecipada na seleção.");
      if (parcelas.some((p) => p.reconciled_at !== null)) throw recusar("Há parcela já conferida na seleção.");
      if (!opcoes.aceitaJaCaidas && parcelas.some((p) => p.effective_on.getTime() <= dia.getTime())) {
        throw recusar("Só se antecipa parcela que cai depois da data da operação.");
      }
      if (new Set(parcelas.map((p) => p.bank_account_id)).size > 1) {
        throw recusar("As parcelas precisam cair na mesma conta bancária.");
      }

      const liquidos = parcelas.map((p) => centavos(decToNum(p.effective_net) ?? 0));
      const somaCent = liquidos.reduce((a, b) => a + b, 0);
      if (recebidoCent > somaCent) {
        throw new AbortarAntecipacao(
          fail(
            "VALIDATION_ERROR",
            `O valor recebido não pode passar da soma dos líquidos das parcelas (${dinheiro(reais(somaCent))}).`,
            422,
            "received_net",
          ),
        );
      }
      const custoCent = somaCent - recebidoCent;
      const partes = ratearCustoCent(custoCent, liquidos);
      const brutoCent = parcelas.reduce((s, p) => s + centavos(decToNum(p.gross_amount) ?? 0), 0);
      const adquirentes = new Set(parcelas.map((p) => p.acquirer_id));
      const adquirenteId = adquirentes.size === 1 ? ([...adquirentes][0] ?? null) : null;

      const op = await tx.cardAnticipation.create({
        data: scoped({
          acquirer_id: adquirenteId,
          bank_account_id: parcelas[0].bank_account_id,
          operated_on: dia,
          kind: "pontual" as const,
          gross_amount: reais(brutoCent),
          expected_net: reais(somaCent),
          received_net: reais(recebidoCent),
          fee_amount: reais(custoCent),
          notes: venda ? [TAXA_DA_ANTECIPACAO, venda.observacao].filter(Boolean).join(": ").slice(0, 500) : notes,
          created_by_user_id: ator.id,
        }),
      });

      const porLoja = new Map<string, number>();
      for (let i = 0; i < parcelas.length; i++) {
        const p = parcelas[i];
        // A antecipação pontual já pede o líquido que a adquirente pagou: a parcela nasce conferida, sem ajuste.
        // O carimbo é o `created_at` da operação, para o desfazer reconhecer a conferência como dela.
        await tx.cardReceivable.update({
          where: { id: p.id },
          data: {
            // A parcela que já caiu (só no recebimento pela venda) fica no dia dela; a futura vem para a operação.
            effective_on: p.effective_on.getTime() > dia.getTime() ? dia : p.effective_on,
            effective_net: reais(liquidos[i] - partes[i]),
            anticipation_fee: reais(partes[i]),
            anticipation_id: op.id,
            reconciled_at: op.created_at,
            reconciled_by_user_id: ator.id,
            confirmed_net: reais(liquidos[i] - partes[i]),
          },
        });
        porLoja.set(p.establishment_id, (porLoja.get(p.establishment_id) ?? 0) + partes[i]);
      }
      for (const [lojaId, c] of porLoja) {
        if (c <= 0) continue;
        await createLinkedEntry(tx, {
          entry_type: "expense",
          category: CATEGORIA_ANTECIPACAO,
          amount: reais(c),
          related_module: "emporio",
          related_id: op.id,
          occurred_at: new Date(dia.getTime() + 12 * 3_600_000),
          status: "paid",
          due_date: dia,
          establishment_id: lojaId,
          emporio_cost_center_id: await idDoCentroDeSistema(tx, chaveDeSistemaPara(CATEGORIA_ANTECIPACAO, "expense")),
          ...(venda ? { emporio_manual_description: TAXA_DA_ANTECIPACAO } : {}),
        });
      }

      const qtdParcelas = `${parcelas.length} ${parcelas.length === 1 ? "parcela" : "parcelas"}`;
      await registrarNoHistorico(tx, ator, venda
        ? {
            action: "cartao.receber_venda",
            establishment_id: parcelas[0].establishment_id,
            target_type: "antecipacao",
            target_id: op.id,
            summary: `Recebeu a venda nº ${numeroDaVenda} no cartão (${qtdParcelas}, líquido ${dinheiro(reais(somaCent))}) ${custoCent > 0 ? `com taxa de antecipação de ${dinheiro(reais(custoCent))}` : "sem taxa"}`,
          }
        : {
            action: "cartao.antecipar",
            establishment_id: porLoja.size === 1 ? [...porLoja.keys()][0] : null,
            target_type: "antecipacao",
            target_id: op.id,
            summary: `Antecipou ${qtdParcelas} de cartão (previsto ${dinheiro(reais(somaCent))}): recebeu ${dinheiro(reais(recebidoCent))}, custo ${dinheiro(reais(custoCent))}`,
          });
      return op.id;
    });
    const row = await db.cardAnticipation.findFirst({ where: { id }, include: INCLUDE_OPERACAO });
    return row ? ok(viewDaOperacao(row)) : NAO_ACHADA();
  } catch (err) {
    if (err instanceof AbortarAntecipacao) return err.recusa;
    // Conflito esgotado: só é "sem parcela" se outro recebimento levou as parcelas; senão a venda ainda está aberta.
    if (venda && isSerializableConflict(err)) {
      const aindaAberta = await db.cardReceivable.findFirst({
        where: { sale_id: venda.id, canceled_at: null, reconciled_at: null, anticipation_id: null },
        select: { id: true },
      });
      if (!aindaAberta) return SEM_PARCELA();
      return fail("RECEIVE_CONFLICT", "Outra pessoa mexeu nesta venda ao mesmo tempo. Recarregue e tente de novo.", 409);
    }
    throw err;
  }
}

/** A antecipação pontual da lista do A receber: só parcela que cai depois da data da operação. */
export async function anteciparAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: AnteciparInput,
): Promise<ActionResult<AntecipacaoView>> {
  return executarAntecipacao(db, ator, input, { aceitaJaCaidas: false });
}

export type ReceberCartaoDaVendaInput = {
  received_on: string;
  fee_amount: number;
  notes?: string | null;
};

/**
 * C196: recebe, de uma vez, as parcelas de cartão abertas de UMA venda, pagas com a taxa da antecipação que a
 * adquirente cobrou. Reaproveita o núcleo da antecipação com `aceitaJaCaidas: true`: a parcela que já caiu entra
 * sem mudar de dia, as futuras vêm para `received_on`, e todas ficam conferidas. Taxa zero não lança despesa.
 */
export async function receberCartaoDaVendaAction(
  db: TenantPrismaClient,
  ator: Ator,
  saleId: string,
  input: ReceberCartaoDaVendaInput,
): Promise<ActionResult<AntecipacaoView>> {
  const neg = await exigirUma(db, ator, PERMISSAO, "receber a venda no cartão");
  if (neg) return neg;
  if (typeof saleId !== "string" || !saleId.trim()) return fail("NOT_FOUND", "Venda não encontrada.", 404);

  const taxa = input?.fee_amount;
  if (typeof taxa !== "number" || !Number.isFinite(taxa) || taxa < 0) {
    return fail("VALIDATION_ERROR", "Informe a taxa da antecipação, zero ou mais.", 422, "fee_amount");
  }
  const texto = typeof input?.received_on === "string" ? input.received_on : "";
  const data = /^\d{4}-\d{2}-\d{2}$/.test(texto) ? new Date(`${texto}T00:00:00.000Z`) : null;
  if (!data || !dataValida(data) || diaDe(data) !== texto) {
    return fail("VALIDATION_ERROR", "Informe a data do recebimento (AAAA-MM-DD).", 422, "received_on");
  }
  if (data.getTime() > hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "A data do recebimento não pode estar no futuro.", 422, "received_on");
  }
  if (input.notes != null && typeof input.notes !== "string") {
    return fail("VALIDATION_ERROR", "A observação deve ser um texto.", 422, "notes");
  }
  const observacao = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : null;

  const r = await executarAntecipacao(
    db,
    ator,
    { receivable_ids: [], operated_on: data, received_net: 0, notes: null },
    { aceitaJaCaidas: true, venda: { id: saleId.trim(), taxaCent: centavos(taxa), observacao } },
  );
  // A tela do recebimento não tem os campos da antecipação comum: a recusa deles aparece na data (ou na taxa).
  if (!r.ok && (r.field === "receivable_ids" || r.field === "operated_on")) return { ...r, field: "received_on" };
  if (!r.ok && r.field === "received_net") return { ...r, field: "fee_amount" };
  return r;
}

// ---------------------------------------------------------------------------
// Desfazer
// ---------------------------------------------------------------------------

export async function desfazerAntecipacaoAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<AntecipacaoView>> {
  const neg = await exigirUma(db, ator, PERMISSAO, "desfazer uma antecipação");
  if (neg) return neg;
  if (typeof id !== "string" || !id) return NAO_ACHADA();

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const op = await tx.cardAnticipation.findFirst({
        where: { id },
        include: {
          receivables: {
            select: {
              id: true,
              establishment_id: true,
              expected_on: true,
              net_amount: true,
              reconciled_at: true,
              canceled_at: true,
              sale: { select: { status: true } },
            },
          },
        },
      });
      if (!op) throw new AbortarAntecipacao(NAO_ACHADA());

      const despesas = await tx.financialEntry.findMany({
        where: { related_module: "emporio", entry_type: "expense", category: CATEGORIA_ANTECIPACAO, related_id: op.id },
        select: { establishment_id: true },
      });
      const lojas = new Set<string>([
        ...op.receivables.map((r) => r.establishment_id),
        ...despesas.map((d) => d.establishment_id).filter((x): x is string => !!x),
      ]);
      const visiveis = await lojasDoAtor(db, ator);
      if (visiveis && (lojas.size === 0 || [...lojas].some((l) => !visiveis.has(l)))) {
        throw new AbortarAntecipacao(NAO_ACHADA());
      }
      for (const lojaId of lojas) {
        const negLoja = await exigirUma(db, ator, PERMISSAO, "desfazer uma antecipação", lojaId);
        if (negLoja) throw new AbortarAntecipacao(negLoja);
      }

      if (op.kind === "automatica") {
        throw new AbortarAntecipacao(
          fail("VALIDATION_ERROR", "A antecipação automática se desfaz cancelando a venda.", 422),
        );
      }
      if (op.undone_at) {
        throw new AbortarAntecipacao(fail("ANTECIPACAO_DESFEITA", "Essa antecipação já foi desfeita.", 409));
      }
      if (op.receivables.some((r) => r.canceled_at !== null || r.sale.status === "cancelada")) {
        throw new AbortarAntecipacao(
          fail(
            "ANTECIPACAO_VENDA_CANCELADA",
            "Essa antecipação tem parcela de venda cancelada: o estorno já foi feito pelo valor recebido e o custo da antecipação fica. Não dá para desfazer.",
            409,
          ),
        );
      }
      if (op.receivables.some((r) => r.reconciled_at !== null && !conferidaPelaAntecipacao(r, op))) {
        throw new AbortarAntecipacao(
          fail(
            "ANTECIPACAO_CONCILIADA",
            "Essa antecipação já foi conferida com o extrato. Desfaça a conferência das parcelas antes de desfazer.",
            409,
          ),
        );
      }

      // C107: desfazer cancela a despesa do custo, que está no dia da operação (`operated_on`); se esse mês está
      // fechado, o financeiro dele não pode mudar.
      // Também o dia para onde o saldo volta (`expected_on` de cada parcela): a data antiga e a nova (C107).
      const empresaDaLojaDoDesfazer = new Map<string, string>();
      for (const lojaId of lojas) empresaDaLojaDoDesfazer.set(lojaId, await empresaDaLoja(tx, lojaId));
      // C118, econômico: cancelar a despesa do custo tira o valor do Resultado do mês da operação, nas lojas dela.
      const lojasComCusto = new Set(
        (
          await tx.financialEntry.findMany({
            where: { related_module: "emporio", entry_type: "expense", category: CATEGORIA_ANTECIPACAO, related_id: op.id, status: { not: "cancelled" } },
            select: { establishment_id: true },
          })
        ).flatMap((d) => (d.establishment_id ? [d.establishment_id] : [])),
      );
      const empresasComCusto = new Set<string>();
      for (const lojaId of lojasComCusto) empresasComCusto.add(empresaDaLojaDoDesfazer.get(lojaId) ?? (await empresaDaLoja(tx, lojaId)));
      const fechado = await guardaDoPeriodo(tx, [
        ...[...empresaDaLojaDoDesfazer.values()].map((companyId) => ({ companyId, data: op.operated_on, tipo: "financeiro" as const, field: "id" })),
        ...[...empresasComCusto].map((companyId) => ({ companyId, data: op.operated_on, tipo: "economico" as const, field: "id" })),
        ...op.receivables.map((r) => ({
          companyId: empresaDaLojaDoDesfazer.get(r.establishment_id) as string,
          data: r.expected_on,
          tipo: "financeiro" as const,
          field: "id",
        })),
      ]);
      if (!fechado.ok) throw new AbortarAntecipacao(fechado);

      const marcada = await tx.cardAnticipation.updateMany({
        where: { id: op.id, undone_at: null },
        data: { undone_at: new Date(), undone_by_user_id: ator.id },
      });
      if (marcada.count === 0) {
        throw new AbortarAntecipacao(fail("ANTECIPACAO_DESFEITA", "Essa antecipação já foi desfeita.", 409));
      }
      for (const r of op.receivables) {
        await tx.cardReceivable.update({
          where: { id: r.id },
          data: {
            effective_on: r.expected_on,
            effective_net: r.net_amount,
            anticipation_fee: null,
            anticipation_id: null,
            reconciled_at: null,
            reconciled_by_user_id: null,
            confirmed_net: null,
          },
        });
      }
      await tx.financialEntry.updateMany({
        where: {
          related_module: "emporio",
          entry_type: "expense",
          category: CATEGORIA_ANTECIPACAO,
          related_id: op.id,
          status: { not: "cancelled" },
        },
        data: { status: "cancelled" },
      });
      await registrarNoHistorico(tx, ator, {
        action: "cartao.antecipacao.desfazer",
        establishment_id: lojas.size === 1 ? [...lojas][0] : null,
        target_type: "antecipacao",
        target_id: op.id,
        summary: `Desfez a antecipação de ${op.receivables.length} ${op.receivables.length === 1 ? "parcela" : "parcelas"} de cartão (custo ${dinheiro(decToNum(op.fee_amount) ?? 0)} cancelado)`,
      });
    });
    const row = await db.cardAnticipation.findFirst({ where: { id }, include: INCLUDE_OPERACAO });
    return row ? ok(viewDaOperacao(row)) : NAO_ACHADA();
  } catch (err) {
    if (err instanceof AbortarAntecipacao) return err.recusa;
    throw err;
  }
}
