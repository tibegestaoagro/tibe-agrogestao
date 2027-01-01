import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { diaDoInstante, hojeEmBrasilia } from "@/lib/emporio/datas";
import { SO_USO_E_CONSUMO } from "@/lib/emporio/tipo-do-produto";
import { decToNum } from "@/lib/serialize";

/** Meu Empório: "Compras deste material" (Q723). Só leitura. */

const LINHAS_MAXIMAS = 50;

export type CompraDoMaterial = {
  invoice_id: string;
  /** "AAAA-MM-DD": o dia da entrada no estoque; sem entrada, o da emissão. */
  date: string;
  supplier_name: string;
  /** Na unidade-base do produto (`unit`). */
  quantity: number;
  unit: string;
  amount: number;
};

export type ComprasDoMaterial = { total_12m: number; lines: CompraDoMaterial[] };

export async function lerComprasDoMaterialAction(
  db: TenantPrismaClient,
  ator: Ator,
  emporioProductId: string,
): Promise<ActionResult<ComprasDoMaterial>> {
  if (!pode(await papelDoEmporio(db, ator), "lancar_conta")) {
    return fail("FORBIDDEN", "Seu acesso não permite ver as compras deste material.", 403);
  }
  const produto = await db.emporioProduct.findFirst({
    where: { id: emporioProductId, ...SO_USO_E_CONSUMO },
    select: { id: true, base_unit: true },
  });
  if (!produto) return fail("NOT_FOUND", "Produto não encontrado.", 404);

  const lojas = await lojasDoAtor(db, ator);
  const itens = await db.emporioReceivedInvoiceItem.findMany({
    where: {
      emporio_product_id: produto.id,
      destination: "despesa",
      invoice: { status: "lancada", ...(lojas ? { establishment_id: { in: [...lojas] } } : {}) },
    },
    select: {
      invoice_id: true,
      item_number: true,
      quantity: true,
      amount: true,
      presentation: { select: { base_qty: true } },
      invoice: { select: { issued_at: true, supplier: { select: { name: true } } } },
      stock_movements: { where: { canceled_at: null }, select: { occurred_at: true, quantity: true } },
    },
  });

  const hoje = hojeEmBrasilia();
  const corte = `${Number(hoje.slice(0, 4)) - 1}${hoje.slice(4)}`;
  const linhas = itens
    .map((i) => {
      const entrada = i.stock_movements[0];
      // Sem movimento ligado, a quantidade da nota vezes a embalagem.
      const quantity = entrada
        ? (decToNum(entrada.quantity) ?? 0)
        : Math.round((decToNum(i.quantity) ?? 0) * (decToNum(i.presentation?.base_qty) ?? 1) * 1000) / 1000;
      return {
        invoice_id: i.invoice_id,
        date: diaDoInstante(entrada?.occurred_at ?? i.invoice.issued_at),
        supplier_name: i.invoice.supplier.name,
        quantity,
        unit: produto.base_unit,
        amount: decToNum(i.amount) ?? 0,
        item: i.item_number,
      };
    })
    .filter((l) => l.date > corte)
    .sort((a, b) => b.date.localeCompare(a.date) || a.invoice_id.localeCompare(b.invoice_id) || a.item - b.item);

  const cent = linhas.reduce((soma, l) => soma + Math.round(l.amount * 100), 0);
  return ok({
    total_12m: cent / 100,
    lines: linhas.slice(0, LINHAS_MAXIMAS).map((l) => ({
      invoice_id: l.invoice_id,
      date: l.date,
      supplier_name: l.supplier_name,
      quantity: l.quantity,
      unit: l.unit,
      amount: l.amount,
    })),
  });
}
