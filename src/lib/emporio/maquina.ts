/**
 * Gestão de Máquinas: a leitura da ficha e as recusas que as outras actions do
 * Empório usam (compras, vendas, transferências, devoluções).
 */
import type { EmporioMachineStage, Prisma } from "@/generated/prisma/client";
import { fail, type ActionResult } from "@/lib/actions/types";
import { pagoLiquido } from "@/lib/emporio/baixas";
import { custoDaMaquina } from "@/lib/emporio/custo-da-maquina";
import { decToNum } from "@/lib/serialize";

type Tx = Prisma.TransactionClient;
export type ActionFail = Extract<ActionResult<never>, { ok: false }>;

/** Filtro das listas comuns de produto: a máquina tem a lista dela. */
export const NAO_E_MAQUINA = { used_machine: { is: null } } satisfies Prisma.EmporioProductWhereInput;

export type MaquinaLida = {
  id: string;
  code: string;
  name: string;
  emporio_product_id: string;
  establishment_id: string;
  establishment_name: string;
  stage: EmporioMachineStage;
  tem_entrada: boolean;
  venda_id: string | null;
  arquivada: boolean;
  custo: { aquisicao: number | null; reforma: number; total: number };
};

const INCLUDE_FICHA = {
  establishment: { select: { name: true } },
  emporio_product: {
    include: {
      product: {
        include: {
          movements: {
            // Só de loja: uma compra da fazenda no mesmo Product não é a entrada da máquina.
            where: { movement_type: { in: ["compra", "implantacao"] }, canceled_at: null, establishment_id: { not: null } },
            orderBy: { created_at: "asc" },
          },
        },
      },
      presentations: { where: { archived_at: null }, orderBy: { created_at: "asc" } },
      purchase_items: { where: { purchase: { canceled_at: null } }, include: { purchase: true } },
      sale_items: { where: { sale: { status: "concluida", canceled_at: null } }, include: { sale: true } },
    },
  },
  costs: { include: { stock_movement: true, financial_entry: true }, orderBy: [{ occurred_at: "asc" }, { created_at: "asc" }] },
  attachments: { where: { deleted_at: null }, orderBy: { created_at: "asc" } },
} satisfies Prisma.EmporioUsedMachineInclude;

export type FichaCompleta = Prisma.EmporioUsedMachineGetPayload<{ include: typeof INCLUDE_FICHA }>;

export async function carregarFichas(tx: Tx, where: Prisma.EmporioUsedMachineWhereInput): Promise<FichaCompleta[]> {
  return tx.emporioUsedMachine.findMany({ where, include: INCLUDE_FICHA, orderBy: { code: "asc" } });
}

export type LinhaDaFicha = FichaCompleta["costs"][number];

/**
 * Quem sai junto no desfazer de uma linha: conta ligada leva as outras ligadas e ativas da mesma nota recebida que
 * vieram do mesmo centro; qualquer outra linha sai sozinha. É a regra da leitura (`undo_group`) e do desfazer.
 */
export async function gruposDoDesfazer(tx: Tx, costs: LinhaDaFicha[]): Promise<(linha: LinhaDaFicha) => LinhaDaFicha[]> {
  const ligadas = costs.filter((c) => c.linked && !c.canceled_at);
  if (ligadas.length === 0) return (linha) => [linha];
  const notas = await tx.emporioReceivedInvoiceEntry.findMany({
    where: { financial_entry_id: { in: ligadas.map((c) => c.financial_entry_id!) } },
    select: { financial_entry_id: true, invoice_id: true },
  });
  const notaDe = new Map(notas.map((n) => [n.financial_entry_id, n.invoice_id]));
  return (linha) => {
    const nota = linha.linked && !linha.canceled_at ? notaDe.get(linha.financial_entry_id!) : undefined;
    return nota
      ? ligadas.filter((c) => notaDe.get(c.financial_entry_id!) === nota && c.previous_cost_center_id === linha.previous_cost_center_id)
      : [linha];
  };
}

/** Q627: das contas pedidas, as que este usuário não lançou ou que já têm pagamento vivo. Só para quem `lancaSemPagar`. */
export async function contasForaDoAlcance(tx: Tx, userId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const contas = await tx.financialEntry.findMany({
    where: { id: { in: ids } },
    select: { id: true, status: true, created_by_user_id: true, payments: { select: { amount: true } } },
  });
  const livres = new Set(
    contas.filter((c) => c.created_by_user_id === userId && c.status !== "paid" && pagoLiquido(c.payments) <= 0).map((c) => c.id),
  );
  return new Set(ids.filter((id) => !livres.has(id)));
}

/** A soma, em reais, das contas das linhas (somada em centavos). */
export function somaDasContas(linhas: LinhaDaFicha[]): number {
  return linhas.reduce((s, l) => s + Math.round((decToNum(l.financial_entry!.amount) ?? 0) * 100), 0) / 100;
}

/** A linha de custo no formato da função pura (Decimal convertido). */
export function linhaDeCusto(l: LinhaDaFicha) {
  const m = l.stock_movement;
  const c = l.financial_entry;
  return {
    canceled_at: l.canceled_at,
    movimento: m ? { quantity: decToNum(m.quantity) ?? 0, unit_cost: decToNum(m.unit_cost), canceled_at: m.canceled_at } : null,
    conta: c ? { amount: decToNum(c.amount) ?? 0, status: c.status } : null,
  };
}

export function resumirFicha(f: FichaCompleta): MaquinaLida {
  const entrada = f.emporio_product.product.movements[0] ?? null;
  return {
    id: f.id,
    code: f.code,
    name: f.emporio_product.product.name,
    emporio_product_id: f.emporio_product_id,
    establishment_id: f.establishment_id,
    establishment_name: f.establishment.name,
    stage: f.stage,
    tem_entrada: entrada !== null,
    venda_id: f.emporio_product.sale_items[0]?.sale_id ?? null,
    arquivada: f.archived_at !== null,
    custo: custoDaMaquina(
      entrada ? { quantity: decToNum(entrada.quantity) ?? 0, unit_cost: decToNum(entrada.unit_cost) } : null,
      f.costs.map(linhaDeCusto),
    ),
  };
}

/** Uma por EmporioProduct que é máquina; os outros ids ficam fora do mapa. */
export async function lerMaquinas(tx: Tx, emporioProductIds: string[]): Promise<Map<string, MaquinaLida>> {
  if (emporioProductIds.length === 0) return new Map();
  const fichas = await carregarFichas(tx, { emporio_product_id: { in: emporioProductIds } });
  return new Map(fichas.map((f) => [f.emporio_product_id, resumirFicha(f)]));
}

/**
 * A trava da entrada única: ficha ativa, quantidade 1, na loja da máquina e sem outra entrada
 * viva (compra, mesmo ainda não recebida, ou estoque "já era nosso"). Chame
 * dentro de uma transação serializável, antes de gravar a entrada.
 */
export async function recusaDeEntrada(
  tx: Tx,
  lojaId: string,
  itens: { emporio_product_id: string; quantity: number }[],
): Promise<ActionFail | null> {
  const maquinas = await lerMaquinas(tx, itens.map((i) => i.emporio_product_id));
  const vistas = new Set<string>();
  for (const item of itens) {
    const m = maquinas.get(item.emporio_product_id);
    if (!m) continue;
    if (m.arquivada) return fail("MACHINE_ARCHIVED", "Essa máquina está arquivada.", 409, "items") as ActionFail;
    if (item.quantity !== 1) {
      return fail("MACHINE_QUANTITY", "Máquina se vende e se compra uma por vez: a quantidade é 1.", 422, "items") as ActionFail;
    }
    if (m.establishment_id !== lojaId) {
      return fail("MACHINE_OTHER_STORE", `Esta máquina fica na loja ${m.establishment_name}.`, 409, "establishment_id") as ActionFail;
    }
    const pendente = m.tem_entrada
      ? null
      : await tx.emporioPurchaseItem.findFirst({
          where: { emporio_product_id: m.emporio_product_id, purchase: { canceled_at: null, received_at: null } },
          select: { id: true },
        });
    if (m.tem_entrada || pendente || vistas.has(m.id)) {
      return fail(
        "MACHINE_ALREADY_ENTERED",
        "Esta máquina já tem uma entrada lançada. Para lançar outra, cancele a primeira.",
        409,
        "items",
      ) as ActionFail;
    }
    vistas.add(m.id);
  }
  return null;
}

/** A ficha em que a conta está lançada (linha não desfeita), e se a máquina já foi vendida. */
export async function maquinaDaConta(tx: Tx, entryId: string): Promise<{ code: string; vendida: boolean } | null> {
  const linha = await tx.emporioUsedMachineCost.findFirst({
    where: { financial_entry_id: entryId, canceled_at: null },
    select: {
      machine: {
        select: {
          code: true,
          emporio_product: { select: { sale_items: { where: { sale: { status: "concluida", canceled_at: null } }, select: { id: true }, take: 1 } } },
        },
      },
    },
  });
  return linha ? { code: linha.machine.code, vendida: linha.machine.emporio_product.sale_items.length > 0 } : null;
}

/** Vendida a máquina, o custo dela está fechado: a conta que o compõe não muda (Q536). */
export async function recusaDeContaEmMaquinaVendida(tx: Tx, entryId: string, field: string): Promise<ActionFail | null> {
  const m = await maquinaDaConta(tx, entryId);
  return m?.vendida
    ? (fail("ENTRY_IN_SOLD_MACHINE", `Esta conta faz parte do custo da máquina ${m.code}, já vendida: não dá para mudar.`, 409, field) as ActionFail)
    : null;
}

export const recusaUseAFicha = () =>
  fail("USE_MACHINE_PAGE", "Este produto é uma máquina usada: mexa nele pela ficha, em Gestão de Máquinas.", 409) as ActionFail;

/** Para as operações que não valem para máquina: devolve a recusa se algum dos produtos é uma. */
export async function recusaSeMaquina(
  tx: Tx,
  emporioProductIds: string[],
  recusa: () => ActionFail,
): Promise<ActionFail | null> {
  if (emporioProductIds.length === 0) return null;
  const achada = await tx.emporioUsedMachine.findFirst({
    where: { emporio_product_id: { in: emporioProductIds } },
    select: { id: true },
  });
  return achada ? recusa() : null;
}
