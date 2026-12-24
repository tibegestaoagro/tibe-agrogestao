import type { Prisma } from "@/generated/prisma/client";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, type ActionResult } from "@/lib/actions/types";
import { exigir, papelDoEmporio, pode } from "@/lib/emporio/papel";
import { diaDoInstante } from "@/lib/emporio/datas";
import { decToNum } from "@/lib/serialize";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { listarComprasAction } from "@/lib/actions/emporio-compras";
import { documentoDaNota } from "@/lib/actions/emporio-notas";
import { tipoDoDocumento, type TipoDoDocumento } from "@/lib/emporio/nfe/chave";
import { listarContasAPagarAction, TETO_DE_CONTAS_A_PAGAR } from "@/lib/actions/emporio-despesas";

/**
 * A ficha do fornecedor: o que se deve a ele e o que se comprou dele. Só leitura.
 *
 * A nota lançada toda como despesa não cria `EmporioPurchase`: o histórico precisa das notas recebidas além das
 * compras, senão o fornecedor de uso e consumo parece nunca ter vendido nada.
 */

const QUANTAS_NO_HISTORICO = 20;
const ITENS_NA_LINHA = 3;

export type ContaEmAbertoDoFornecedor = {
  entry_id: string;
  conta: string;
  /** AAAA-MM-DD; nulo na conta sem vencimento. */
  due_date: string | null;
  establishment_name: string | null;
  /** O saldo em aberto, já descontada a baixa parcial. */
  open_amount: number;
};

/**
 * As contas em aberto do fornecedor, da que vence primeiro para a última, sem filtro de período. Passa pela lista do
 * A pagar (mesma permissão, mesmas lojas) e usa o mesmo `supplier_id` do "Pago", para as duas seções concordarem.
 */
export async function lerAPagarDoFornecedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  supplierId: string,
): Promise<ActionResult<{ contas: ContaEmAbertoDoFornecedor[]; total: number }>> {
  const res = await listarContasAPagarAction(db, ator, { status: "pending", limit: TETO_DE_CONTAS_A_PAGAR });
  if (!res.ok) return res;
  const dele = res.data.filter((c) => c.supplier_id === supplierId && c.open_amount > 0);
  // Na conta de compra o nome é o do próprio fornecedor, que aqui não diz nada: vale o número da nota.
  const idsDeCompra = dele.flatMap((c) => (c.purchase_id ? [c.purchase_id] : []));
  const numeroDaNota = await numerosDasNotas(db, idsDeCompra);
  const contas = dele.map((c): ContaEmAbertoDoFornecedor => {
    const nota = c.purchase_id ? numeroDaNota.get(c.purchase_id) : undefined;
    return {
      entry_id: c.entry_id,
      conta: c.origin === "compra" ? (nota ? `Compra, ${nota.nome}` : "Compra") : c.name,
      due_date: c.due_date,
      establishment_name: c.establishment_name,
      open_amount: c.open_amount,
    };
  });
  return ok({ contas, total: contas.reduce((s, c) => s + Math.round(c.open_amount * 100), 0) / 100 });
}

/** `nome`: "NF 10", "CT-e 10" ou "NFS-e 10". */
type NotaDaLinha = { id: string; number: number; nome: string; tipo: TipoDoDocumento };

export type LinhaDoHistoricoDoFornecedor = {
  id: string;
  /** AAAA-MM-DD: o dia da compra; na nota sem compra, o da emissão. */
  date: string;
  nota: NotaDaLinha | null;
  /** Se quem olha pode abrir a nota recebida. */
  abre_a_nota: boolean;
  establishment_name: string | null;
  /** No máximo os três primeiros nomes. */
  itens: string[];
  mais_itens: number;
  total: number;
  situacao: "pendente" | "recebida" | "cancelada" | "despesa" | "falta_lancar";
};

/** As notas que geraram as compras, pelo id da compra. */
async function numerosDasNotas(db: TenantPrismaClient, compraIds: string[]): Promise<Map<string, NotaDaLinha>> {
  if (compraIds.length === 0) return new Map();
  const notas = await db.emporioReceivedInvoice.findMany({
    where: { purchase_id: { in: compraIds } },
    select: { id: true, number: true, purchase_id: true, access_key: true },
  });
  return new Map(notas.map((n) => [n.purchase_id as string, { id: n.id, number: n.number, nome: documentoDaNota(n).nome, tipo: tipoDoDocumento(n.access_key) }]));
}

const cortar = (nomes: string[], quantos: number) => ({
  itens: nomes.slice(0, ITENS_NA_LINHA),
  mais_itens: Math.max(0, quantos - ITENS_NA_LINHA),
});

/**
 * As 20 mais recentes, juntando as compras e as notas recebidas que não viraram compra. A nota que criou compra
 * aparece só como a compra. A pendente é de quem cuida das notas; a de despesa, de quem cuida das notas ou vê as
 * contas da loja (Gestor, só as das lojas dele).
 */
export async function listarComprasENotasDoFornecedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  supplierId: string,
): Promise<ActionResult<LinhaDoHistoricoDoFornecedor[]>> {
  const neg = await exigir(db, ator, "fora_do_caixa", "ver as compras");
  if (neg) return neg;
  // Sem fornecedor, os filtros abaixo deixariam de filtrar.
  if (!supplierId) return ok([]);

  const comprasRes = await listarComprasAction(db, ator, { supplier_id: supplierId, limit: QUANTAS_NO_HISTORICO });
  if (!comprasRes.ok) return comprasRes;
  const compras = comprasRes.data.linhas;

  const papel = await papelDoEmporio(db, ator);
  const abreNota = pode(papel, "notas");
  const visiveis = await lojasDoAtor(db, ator);
  const situacoes: Prisma.EmporioReceivedInvoiceWhereInput[] = [];
  if (abreNota) situacoes.push({ status: "pendente" });
  if (abreNota || pode(papel, "gestor_da_loja")) {
    situacoes.push({
      status: "lancada",
      purchase_id: null,
      ...(visiveis ? { establishment_id: { in: [...visiveis] } } : {}),
    });
  }
  const notas = situacoes.length
    ? await db.emporioReceivedInvoice.findMany({
        where: { supplier_id: supplierId, OR: situacoes },
        select: {
          id: true,
          number: true,
          access_key: true,
          issued_at: true,
          status: true,
          total_invoice: true,
          establishment: { select: { name: true } },
          items: { select: { description: true }, orderBy: { item_number: "asc" }, take: ITENS_NA_LINHA },
          _count: { select: { items: true } },
        },
        orderBy: [{ issued_at: "desc" }, { id: "desc" }],
        take: QUANTAS_NO_HISTORICO,
      })
    : [];

  const notaDaCompra = await numerosDasNotas(db, compras.map((c) => c.id));
  const linhas: LinhaDoHistoricoDoFornecedor[] = [
    ...compras.map((c): LinhaDoHistoricoDoFornecedor => ({
      id: c.id,
      date: c.purchased_at.slice(0, 10),
      nota: notaDaCompra.get(c.id) ?? null,
      abre_a_nota: abreNota,
      establishment_name: c.establishment_name,
      ...cortar(c.items.map((i) => i.product_name), c.items.length),
      total: c.total,
      situacao: c.status,
    })),
    ...notas.map((n): LinhaDoHistoricoDoFornecedor => ({
      id: n.id,
      date: diaDoInstante(n.issued_at),
      nota: { id: n.id, number: n.number, nome: documentoDaNota(n).nome, tipo: tipoDoDocumento(n.access_key) },
      abre_a_nota: abreNota,
      establishment_name: n.establishment?.name ?? null,
      ...cortar(n.items.map((i) => i.description), n._count.items),
      total: decToNum(n.total_invoice) ?? 0,
      situacao: n.status === "pendente" ? "falta_lancar" : "despesa",
    })),
  ];
  // A ordenação é estável: no mesmo dia, vale a ordem em que cada fonte veio.
  return ok(linhas.sort((a, b) => b.date.localeCompare(a.date)).slice(0, QUANTAS_NO_HISTORICO));
}
