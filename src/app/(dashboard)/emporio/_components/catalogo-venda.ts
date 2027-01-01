import { lerLojasDosProdutos } from "@/lib/emporio/lojas-do-produto";
import { SO_DE_VENDA } from "@/lib/emporio/tipo-do-produto";
import type { TenantPrismaClient } from "@/lib/prisma";
import { decToNum } from "@/lib/serialize";
import { garantirConsumidorFinal } from "@/lib/actions/emporio-clientes";
import type { PrecosVenda, ProdutoVenda } from "./venda-estado";

/**
 * O que a tela de venda precisa saber do catálogo: produtos com apresentação
 * ativa, o preço sugerido de cada apresentação em cada loja, e o Consumidor
 * final (os outros clientes vêm da busca no servidor, na janela de escolha).
 * Roda no servidor (leitura direta pelo client escopado, como as outras
 * páginas do Empório); o resultado desce por prop para o formulário.
 */
export async function carregarCatalogoDeVenda(
  db: TenantPrismaClient,
  lojaIds: string[],
  /** Embalagens da venda ou do orçamento em edição: ficam, com o produto, mesmo não sendo de venda ou sendo só para compra. */
  opts: { manter?: Set<string> } = {},
): Promise<{ produtos: ProdutoVenda[]; precos: PrecosVenda; consumidorFinal: { id: string; name: string } }> {
  // Conta nova ainda não tem o cliente fixo: garante antes de oferecê-lo.
  const consumidorFinal = await garantirConsumidorFinal(db);
  const manter = [...(opts.manter ?? [])];
  const [linhas, tabela, maquinasVendidas, restritos] = await Promise.all([
    db.emporioProduct.findMany({
      where: {
        archived_at: null,
        OR: [SO_DE_VENDA, { presentations: { some: { id: { in: manter } } } }],
      },
      select: {
        id: true,
        base_unit: true,
        manufacturer: true,
        internal_code: true,
        product: { select: { name: true, brand: true } },
        presentations: {
          where: {
            archived_at: null,
            OR: [{ purchase_only: false }, { id: { in: manter } }],
          },
          select: { id: true, name: true, base_qty: true, is_sealed_package: true, barcode: true },
          orderBy: { name: "asc" },
        },
      },
    }),
    db.presentationPrice.findMany({
      where: { establishment_id: { in: lojaIds }, price: { not: null } },
      select: { presentation_id: true, establishment_id: true, price: true },
    }),
    // Máquina usada é peça única: com venda viva ela vai marcada, e a busca não a oferece.
    db.emporioUsedMachine.findMany({
      where: { emporio_product: { sale_items: { some: { sale: { status: "concluida", canceled_at: null } } } } },
      select: { emporio_product_id: true },
    }),
    lerLojasDosProdutos(db),
  ]);
  const vendidas = new Set(maquinasVendidas.map((m) => m.emporio_product_id));

  const produtos = linhas
    .map((p) => ({
      id: p.id,
      name: p.product.name,
      brand: p.product.brand,
      manufacturer: p.manufacturer,
      internal_code: p.internal_code,
      base_unit: p.base_unit,
      // Na edição que a contém (`manter`) ela volta a ser um item comum.
      vendida: vendidas.has(p.id) && !p.presentations.some((a) => opts.manter?.has(a.id)),
      // O produto de outra loja fica no catálogo: o navegador precisa dele para os avisos (Q646).
      lojas: restritos.has(p.id) ? [...restritos.get(p.id)!] : null,
      apresentacoes: p.presentations.map((a) => ({
        id: a.id,
        name: a.name,
        base_qty: decToNum(a.base_qty) ?? 0,
        lacrada: a.is_sealed_package,
        barcode: a.barcode,
      })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  const precos: PrecosVenda = {};
  for (const p of tabela) {
    const valor = decToNum(p.price);
    if (valor === null) continue;
    (precos[p.presentation_id] ??= {})[p.establishment_id] = valor;
  }
  return { produtos, precos, consumidorFinal: { id: consumidorFinal.id, name: consumidorFinal.name } };
}
