/**
 * Máquinas usadas: a leitura da ficha e as recusas que as outras actions do
 * Empório usam (compras, vendas, transferências, devoluções).
 */
import type { EmporioMachineStage, Prisma } from "@/generated/prisma/client";
import { fail, type ActionResult } from "@/lib/actions/types";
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
  custo: { aquisicao: number | null; reforma: number; total: number };
};

const INCLUDE_FICHA = {
  establishment: { select: { name: true } },
  emporio_product: {
    include: {
      product: {
        include: {
          movements: {
            where: { movement_type: { in: ["compra", "implantacao"] }, canceled_at: null },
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
 * A trava da entrada única: quantidade 1, na loja da máquina e sem outra entrada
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
