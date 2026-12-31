import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { decToNum, isoOrNull } from "@/lib/serialize";
import { diaIsoEmBrasilia } from "@/lib/dia-calendario";
import { dinheiro } from "@/lib/emporio/historico";
import { notify } from "@/lib/notify";
import { sendEmail } from "@/lib/email-send";
import { buildAlertEmailHtml, buildPaymentRequestEmailHtml } from "@/lib/email-templates";

/**
 * Entrega 3 do financeiro (Q227): a visão do pedido de aprovação de pagamento e os avisos dele.
 * Mora aqui, e não nas actions, para `emporio-despesas` (que cria o pedido), `emporio-aprovacoes` (que o decide)
 * e `emporio-turno` (que o vence) não se importarem em círculo.
 */

/** O que o pedido guardou para UMA conta (valor, desconto e encargos): é exatamente o que a aprovação paga. */
export type ValorDoPedidoView = {
  entry_id: string;
  amount: number;
  discount: number | null;
  discount_reason: string | null;
  interest: number | null;
  fine: number | null;
  other_charges: number | null;
};

/** O que o pedido guardou por conta (2b-2, aditivo): os valores e as origens do dinheiro. Nulo quando não guardou nada (a aprovação paga o aberto). */
export type PayInputDoPedidoView = {
  valores: ValorDoPedidoView[];
  origens: { establishment_id: string | null; manager_establishment_id: string | null; bank_account_id: string | null; amount: number }[];
  /** Entrega 3: os cheques da carteira que o pedido repassa (vazio sem cheque). */
  check_ids: string[];
  /** Quanto os cheques do pedido somam (0 sem cheque). O `total` do pedido segue sendo só o dinheiro. */
  check_total: number;
};

const numOuNulo = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Lê o JSON gravado em `pay_input` para o contrato tipado; formato desconhecido vira nulo. */
export function lerPayInputDoPedido(bruto: unknown): PayInputDoPedidoView | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const o = bruto as { valores?: unknown; origens?: unknown; check_ids?: unknown; check_total?: unknown };
  const check_total = numOuNulo(o.check_total) ?? 0;
  const check_ids = Array.isArray(o.check_ids) ? o.check_ids.filter((c): c is string => typeof c === "string") : [];
  const valores = (Array.isArray(o.valores) ? o.valores : []).flatMap((x): ValorDoPedidoView[] => {
    if (!x || typeof x !== "object") return [];
    const v = x as Record<string, unknown>;
    if (typeof v.entry_id !== "string") return [];
    return [
      {
        entry_id: v.entry_id,
        amount: numOuNulo(v.amount) ?? 0,
        discount: numOuNulo(v.discount),
        discount_reason: typeof v.discount_reason === "string" ? v.discount_reason : null,
        interest: numOuNulo(v.interest),
        fine: numOuNulo(v.fine),
        other_charges: numOuNulo(v.other_charges),
      },
    ];
  });
  const origens = (Array.isArray(o.origens) ? o.origens : []).flatMap((x): PayInputDoPedidoView["origens"] => {
    if (!x || typeof x !== "object") return [];
    const v = x as { from?: { establishment_id?: unknown; manager_establishment_id?: unknown; bank_account_id?: unknown }; amount?: unknown };
    return [
      {
        establishment_id: typeof v.from?.establishment_id === "string" ? v.from.establishment_id : null,
        manager_establishment_id: typeof v.from?.manager_establishment_id === "string" ? v.from.manager_establishment_id : null,
        bank_account_id: typeof v.from?.bank_account_id === "string" ? v.from.bank_account_id : null,
        amount: numOuNulo(v.amount) ?? 0,
      },
    ];
  });
  return valores.length > 0 || origens.length > 0 || check_ids.length > 0 ? { valores, origens, check_ids, check_total } : null;
}

/** Um item de `pay_input.valores` como fica gravado. `quita_aberto_cent` (Q693) marca quem quita: o aberto no pedido. */
export type ValorGuardado = {
  entry_id: string;
  amount: number;
  discount?: number | null;
  discount_reason?: string | null;
  interest?: number | null;
  fine?: number | null;
  other_charges?: number | null;
  charges_waiver_reason?: string | null;
  quita_aberto_cent?: number;
};

type ContaDoDia = { id: string; status: string; amount: Prisma.Decimal; payments: { amount: Prisma.Decimal }[] };

const emCent = (n: number) => Math.round(n * 100);

/**
 * Q693: o que a aprovação paga em `dataBaixa` por um pedido com item marcado (nulo sem marca). Item marcado leva o
 * aberto mais juros e multa do dia; os outros, o guardado. `recusa`: por que o pedido já não dá para pagar.
 */
export async function pagamentoDoDia<O extends { amount: number }>(
  leitor: object,
  pedido: { pay_input: unknown; entry_ids: string[]; total: Prisma.Decimal },
  contas: ContaDoDia[],
  dataBaixa: string,
) {
  const o = (pedido.pay_input ?? {}) as { valores?: ValorGuardado[] | null; origens?: O[] | null; check_total?: number | null };
  const valores = Array.isArray(o.valores) ? o.valores : [];
  if (!valores.some((v) => typeof v?.quita_aberto_cent === "number")) return null;
  // Importado aqui: estático, fecharia o círculo com `emporio-despesas`, que importa este arquivo.
  const { conferirEncargosDaBaixa } = await import("@/lib/actions/emporio-encargos");
  const chequeCent = emCent(o.check_total ?? 0);
  const porId = new Map(contas.map((c) => [c.id, c]));
  const novos = new Map<string, number>();
  let totalCent = 0;
  for (const id of pedido.entry_ids) {
    const c = porId.get(id);
    const abertoCent =
      c?.status === "pending" ? emCent(decToNum(c.amount) ?? 0) - c.payments.reduce((s, x) => s + emCent(decToNum(x.amount) ?? 0), 0) : 0;
    const v = valores.find((x) => x.entry_id === id);
    const marca = v?.quita_aberto_cent;
    if (marca !== undefined && marca !== abertoCent) {
      const recusa = `O valor das contas mudou desde o pedido: ${dinheiro(abertoCent / 100)} agora, ${dinheiro(marca / 100)} no pedido. Recuse este pedido e quem pediu refaz.`;
      return { recusa };
    }
    if (v && marca === undefined) {
      totalCent += emCent(v.amount);
      continue;
    }
    const alvoCent = abertoCent - chequeCent;
    if (alvoCent <= 0) continue;
    // Sem teto de dinheiro, o principal é o alvo inteiro; `outros` e desconto entram por fora.
    const r = await conferirEncargosDaBaixa(leitor as Parameters<typeof conferirEncargosDaBaixa>[0], {
      entryId: id,
      dataBaixa,
      abertoCent: alvoCent,
      disponivelCent: Number.MAX_SAFE_INTEGER / 4,
      ajuste: null,
      informados: { juros: false, multa: false },
      motivoDispensa: null,
      gestao: false,
    });
    const cent = (r.ok ? r.data.dinheiroCent : alvoCent) + emCent(v?.other_charges ?? 0) - emCent(v?.discount ?? 0);
    if (v) novos.set(id, cent);
    totalCent += cent;
  }
  // Q693: a diferença para o pedido entra na primeira origem, que com várias tem de seguir positiva.
  const difCent = totalCent - emCent(decToNum(pedido.total) ?? 0);
  const origens = Array.isArray(o.origens)
    ? o.origens.map((x, i) => (i === 0 ? { ...x, amount: (emCent(x.amount) + difCent) / 100 } : x))
    : null;
  if (origens && origens.length > 1 && emCent(origens[0].amount) <= 0) {
    return { recusa: "O valor deste pagamento mudou desde o pedido e a primeira origem não comporta a diferença. Recuse o pedido e peça de novo." };
  }
  return {
    recusa: null,
    totalCent,
    origens,
    valores: valores.map((v) => {
      const cent = novos.get(v.entry_id);
      return cent === undefined ? v : { ...v, amount: cent / 100 };
    }),
  };
}

export type LugarDoPedidoView = { kind: "gaveta" | "gerencia" | "conta"; id: string; name: string };

export type PedidoDePagamentoView = {
  id: string;
  status: "pendente" | "aprovado" | "recusado" | "vencido";
  total: number;
  /** Q693: o dinheiro que a aprovação pagaria HOJE; só em pedido pendente que quita com juros e multa automáticos. */
  total_today: number | null;
  created_at: string;
  requested_by: { id: string; name: string };
  /** Q586: `gerencia` quando a primeira origem do pedido é o dinheiro que está com a gerência da loja. */
  from: LugarDoPedidoView;
  /** Cada lugar de onde o dinheiro sai, com o valor guardado, quando o pedido o divide em mais de um; senão vazio. */
  places: (LugarDoPedidoView & { amount: number })[];
  /** `supplier_id` (frente A): o fornecedor cadastrado da conta, para o link; nulo sem fornecedor (ou com "outro nome"). */
  entries: { entry_id: string; description: string; supplier_id: string | null; supplier_or_category: string | null; due_date: string | null; amount: number }[];
  reason: string | null;
  last_failure: string | null;
  decided_by: { name: string } | null;
  decided_at: string | null;
  pay_input: PayInputDoPedidoView | null;
  /**
   * Entrega 4c-3 (aditivo), só na resposta de `approve`: o que de fato saiu na aprovação. Difere de `total` quando a regra
   * de juros e multa calculou encargos na data da execução.
   */
  paid?: { cash_amount: number; interest: number; fine: number };
};

type PedidoRow = Prisma.EmporioPaymentRequestGetPayload<{ include: { requested_by: { select: { id: true; name: true } } } }>;

export const INCLUDE_PEDIDO = { requested_by: { select: { id: true, name: true } } } as const;

const diaIso = (d: Date) => d.toISOString().slice(0, 10);

export const EM_APROVACAO = "Esta conta está esperando aprovação de pagamento.";

/** Alguma das contas já está num pedido pendente? Pagar, cancelar (inclusive pela compra ou pela venda), adiar e corrigir recusam. */
export async function contaEmAprovacao(tx: object, ids: string[]): Promise<boolean> {
  const leitor = tx as Prisma.TransactionClient;
  if (ids.length === 0) return false;
  const p = await leitor.emporioPaymentRequest.findFirst({
    where: { status: "pendente", entry_ids: { hasSome: ids } },
    select: { id: true },
  });
  return !!p;
}

export const MOTIVO_DO_VENCIMENTO = "O caixa do pedido foi fechado antes da aprovação.";

/** Q680: os pedidos (dentro de `where`) que tiram dinheiro da gaveta deste caixa, pela coluna ou por uma das origens. */
export async function pedidosDaGaveta(tx: object, cashRegisterId: string, where: Prisma.EmporioPaymentRequestWhereInput) {
  const linhas = await (tx as Prisma.TransactionClient).emporioPaymentRequest.findMany({ where, orderBy: { created_at: "asc" } });
  return linhas.filter((p) => {
    const origens = (p.pay_input as { origens?: unknown } | null)?.origens;
    return (
      p.cash_register_id === cashRegisterId ||
      (Array.isArray(origens) && origens.some((o) => (o as { cash_register_id?: unknown } | null)?.cash_register_id === cashRegisterId))
    );
  });
}

export type PedidoVencido = { id: string; requested_by_user_id: string; establishment_id: string | null; total: Prisma.Decimal; entry_ids: string[] };

/** Email a quem pediu (Q680); sem WhatsApp. Nunca lança. */
export async function avisarSolicitanteDoVencimento(db: TenantPrismaClient, pedidos: PedidoVencido[]): Promise<void> {
  for (const p of pedidos) {
    try {
      const u = await db.user.findFirst({ where: { id: p.requested_by_user_id, active: true }, select: { tenant_id: true, email: true } });
      if (!u) continue;
      const contas = p.entry_ids.length === 1 ? "1 conta" : `${p.entry_ids.length} contas`;
      await sendEmail({
        to: u.email,
        subject: "Pedido de pagamento cancelado: o caixa foi fechado",
        html: buildAlertEmailHtml({
          message: `${MOTIVO_DO_VENCIMENTO} O seu pedido de ${dinheiro(decToNum(p.total) ?? 0)} (${contas}) foi cancelado. O que ele pagaria voltou ao A pagar.`,
        }),
        tenant_id: u.tenant_id,
        type: "emporio_pedido_pagamento",
        related_id: p.id,
      });
    } catch (err) {
      console.warn("[emporio] não foi possível avisar quem pediu que o pedido de pagamento venceu", err);
    }
  }
}

/** Monta as visões de uma lista de pedidos com poucas leituras (contas, lugares e decisores de uma vez). */
export async function viewsDosPedidos(db: TenantPrismaClient, linhas: PedidoRow[]): Promise<PedidoDePagamentoView[]> {
  if (linhas.length === 0) return [];
  const entryIds = [...new Set(linhas.flatMap((l) => l.entry_ids))];
  const guardados = new Map(linhas.map((l) => [l.id, lerPayInputDoPedido(l.pay_input)]));
  const origens = [...guardados.values()].flatMap((g) => g?.origens ?? []);
  const semRepetir = (ids: (string | null)[]) => [...new Set(ids.filter((x): x is string => !!x))];
  const lojaIds = semRepetir([...linhas.map((l) => l.establishment_id), ...origens.flatMap((o) => [o.establishment_id, o.manager_establishment_id])]);
  const contaIds = semRepetir([...linhas.map((l) => l.bank_account_id), ...origens.map((o) => o.bank_account_id)]);
  const decisorIds = [...new Set(linhas.map((l) => l.decided_by_user_id).filter((x): x is string => !!x))];

  const entradas = await db.financialEntry.findMany({
    where: { id: { in: entryIds } },
    select: {
      id: true,
      category: true,
      amount: true,
      status: true,
      payments: { select: { amount: true } },
      due_date: true,
      emporio_manual: true,
      emporio_manual_description: true,
      emporio_other_name: true,
      emporio_supplier_id: true,
      emporio_supplier: { select: { name: true } },
      sale_variable_expense: { select: { rule: { select: { name: true } } } },
      fixed_occurrence: { select: { template: { select: { name: true } } } },
    },
  });
  const porId = new Map(entradas.map((e) => [e.id, e]));
  const lojas = new Map(
    (await db.establishment.findMany({ where: { id: { in: lojaIds } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]),
  );
  const contas = new Map(
    (await db.bankAccount.findMany({ where: { id: { in: contaIds } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]),
  );
  const decisores = new Map(
    (await db.user.findMany({ where: { id: { in: decisorIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );

  // Q693: só os pendentes com item marcado gastam leitura; o que a aprovação recusaria fica sem valor de hoje.
  const hoje = diaIsoEmBrasilia(new Date());
  const deHoje = new Map<string, number>();
  for (const l of linhas) {
    if (l.status !== "pendente") continue;
    const dia = await pagamentoDoDia(db, l, entradas, hoje);
    if (dia && dia.recusa === null) deHoje.set(l.id, dia.totalCent / 100);
  }

  return linhas.map((l) => {
    const guardado = guardados.get(l.id) ?? null;
    const daLoja = !!l.establishment_id;
    const lugarId = (daLoja ? l.establishment_id : l.bank_account_id) ?? "";
    // A coluna `establishment_id` guarda a loja nos dois casos: quem diz se é a gerência é o `pay_input`.
    const daGerencia = daLoja && !!guardado?.origens[0]?.manager_establishment_id;
    return {
      id: l.id,
      status: l.status as PedidoDePagamentoView["status"],
      total: decToNum(l.total) ?? 0,
      total_today: deHoje.get(l.id) ?? null,
      created_at: l.created_at.toISOString(),
      requested_by: { id: l.requested_by.id, name: l.requested_by.name },
      from: {
        kind: daGerencia ? "gerencia" : daLoja ? "gaveta" : "conta",
        id: lugarId,
        // Pedido sem origem: só cheque repassado, nenhum dinheiro sai de gaveta nem de conta.
        name: !lugarId ? "Só cheque repassado" : ((daLoja ? lojas.get(lugarId) : contas.get(lugarId)) ?? (daLoja ? "Loja" : "Conta")),
      },
      places:
        guardado && guardado.origens.length > 1
          ? guardado.origens.map((o) => {
              const loja = o.manager_establishment_id ?? o.establishment_id;
              const id = loja ?? o.bank_account_id ?? "";
              return {
                kind: o.manager_establishment_id ? ("gerencia" as const) : loja ? ("gaveta" as const) : ("conta" as const),
                id,
                name: (loja ? lojas.get(id) : contas.get(id)) ?? (loja ? "Loja" : "Conta"),
                amount: o.amount,
              };
            })
          : [],
      entries: l.entry_ids.flatMap((id) => {
        const e = porId.get(id);
        if (!e) return [];
        const fornecedor = e.emporio_supplier?.name ?? (e.emporio_manual ? e.emporio_other_name : null);
        const nome =
          (e.emporio_manual ? (e.emporio_manual_description ?? `Conta avulsa de ${fornecedor ?? "Outros"}`) : null) ??
          e.sale_variable_expense?.rule.name ??
          e.fixed_occurrence?.template.name ??
          fornecedor ??
          "Compra sem fornecedor";
        return [
          {
            entry_id: e.id,
            description: nome,
            supplier_id: e.emporio_supplier_id,
            supplier_or_category: fornecedor ?? e.category ?? null,
            due_date: e.due_date ? diaIso(e.due_date) : null,
            amount: decToNum(e.amount) ?? 0,
          },
        ];
      }),
      reason: l.reason,
      last_failure: l.last_failure,
      decided_by: l.decided_by_user_id ? { name: decisores.get(l.decided_by_user_id) ?? "Usuário" } : null,
      decided_at: isoOrNull(l.decided_at),
      pay_input: guardado,
    };
  });
}

export async function viewDoPedidoDePagamento(db: TenantPrismaClient, id: string): Promise<PedidoDePagamentoView | null> {
  const l = await db.emporioPaymentRequest.findFirst({ where: { id }, include: INCLUDE_PEDIDO });
  if (!l) return null;
  return (await viewsDosPedidos(db, [l]))[0] ?? null;
}

/**
 * Avisa por email e por WhatsApp (este só para quem tem telefone) o Dono e o Gerente geral ativos de que há
 * pagamento esperando aprovação. É um aviso, não parte do pagamento: nunca lança (o pedido segue na tela).
 */
export async function avisarAprovadores(db: TenantPrismaClient, pedido: PedidoDePagamentoView): Promise<void> {
  try {
    const aprovadores = await db.user.findMany({
      where: { active: true, OR: [{ role: "OWNER" }, { emporio_role: "gerente_geral" }] },
      select: { id: true, tenant_id: true, phone: true, email: true },
    });
    const primeira = pedido.entries[0];
    const aQuem = primeira ? (primeira.supplier_or_category ?? primeira.description) : "uma conta";
    const maisContas = pedido.entries.length > 1 ? ` e mais ${pedido.entries.length - 1} conta(s)` : "";
    const vencimentos = pedido.entries.map((e) => e.due_date).filter((d): d is string => !!d).sort();
    const venc = vencimentos[0] ? `${vencimentos[0].slice(8, 10)}/${vencimentos[0].slice(5, 7)}` : "sem data";
    const chequeTotal = pedido.pay_input?.check_total ?? 0;
    const total = chequeTotal > 0 ? `${dinheiro(pedido.total)} em dinheiro e ${dinheiro(chequeTotal)} em cheque` : dinheiro(pedido.total);
    const base = (process.env.NEXTAUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    const resumo = `${pedido.requested_by.name} pediu aprovação para pagar ${total} a ${aQuem}${maisContas}, vencimento ${venc}.`;
    for (const u of aprovadores) {
      // Um try por canal e por destinatário: a falha de um envio não cala os seguintes.
      try {
        await sendEmail({
          to: u.email,
          subject: `Pedido de pagamento de ${total} para aprovar`,
          html: buildPaymentRequestEmailHtml({ resumo, url: `${base}/emporio/financeiro/aprovacoes` }),
          tenant_id: u.tenant_id,
          type: "emporio_pedido_pagamento",
          related_id: pedido.id,
        });
      } catch (err) {
        console.warn("[emporio] não foi possível enviar o email do pedido de pagamento", err);
      }
      if (!u.phone) continue;
      try {
        await notify(
          { tenant_id: u.tenant_id, user_id: u.id, phone: u.phone, email: u.email },
          {
            pushTitle: "Pagamento esperando aprovação",
            pushBody: `${pedido.requested_by.name} pediu para pagar ${total} a ${aQuem}`,
            pushUrl: "/emporio/financeiro/aprovacoes",
            whatsappText: `${pedido.requested_by.name} pediu aprovação para pagar ${total} a ${aQuem}${maisContas}, vencimento ${venc}. Aprove em ${base}/emporio/financeiro/aprovacoes`,
          },
          "conversa",
        );
      } catch (err) {
        console.warn("[emporio] não foi possível avisar um aprovador do pedido de pagamento", err);
      }
    }
  } catch (err) {
    console.warn("[emporio] não foi possível avisar os aprovadores do pedido de pagamento", err);
  }
}
