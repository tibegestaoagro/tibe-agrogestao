import type { TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { exigir } from "@/lib/emporio/papel";
import { decToNum } from "@/lib/serialize";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { entradasAbertas } from "@/lib/actions/emporio-caixa";
import { contasAPagarParaEncontro } from "@/lib/actions/emporio-despesas";
import { CATEGORIA_VENDAS } from "@/lib/actions/emporio-vendas";
import { CATEGORIA_ACORDO } from "@/lib/emporio/acordo";
import { ehConsumidorFinal } from "@/lib/emporio/cliente-cadastro";
import { documentoComparavel } from "@/lib/emporio/encontro";

/**
 * Meu Empório, Entrega 4c-2 (RF-FIN-019 e 020, C80, C81, C84): a leitura do encontro de contas entre o cliente que
 * também é fornecedor. Os pares casam pelo documento (CPF ou CNPJ, sem máscara), e cada lado traz os títulos que
 * aceitam a compensação. Só Dono e Financeiro (Q416). Validação em TypeScript puro: o caminho do agente não passa
 * pelo Zod da rota.
 */

export type TituloDoEncontro = {
  entry_id: string;
  origin: "venda" | "acordo" | "avulsa" | "compra" | "frete";
  label: string;
  establishment_name: string;
  /** AAAA-MM-DD em Brasília. */
  issued_on: string;
  due_date: string | null;
  amount: number;
  open: number;
};

export type ParParaEncontro = {
  customer: { id: string; name: string };
  supplier: { id: string; name: string };
  document: string;
  receivable_open: number;
  payable_open: number;
};

const diaBr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
const oQue = "fazer o encontro de contas";

type Lojas = { ids: string[]; nomes: Map<string, string> };

/** Confere o papel e a empresa (404 em `company_id`) e devolve as lojas dela. */
async function lojasDaEmpresa(db: TenantPrismaClient, ator: Ator, companyId: unknown): Promise<ActionResult<Lojas>> {
  const neg = await exigir(db, ator, "encontro_de_contas", oQue);
  if (neg) return neg;
  if (typeof companyId !== "string" || !companyId.trim()) {
    return fail("VALIDATION_ERROR", "Escolha a empresa.", 422, "company_id");
  }
  const empresa = await db.emporioCompany.findFirst({ where: { id: companyId }, select: { id: true } });
  if (!empresa) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  const lojas = await db.establishment.findMany({ where: { company_id: empresa.id }, select: { id: true, name: true } });
  return ok({ ids: lojas.map((l) => l.id), nomes: new Map(lojas.map((l) => [l.id, l.name])) });
}

export async function listarParesParaEncontroAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id: string },
): Promise<ActionResult<{ pairs: ParParaEncontro[] }>> {
  const l = await lojasDaEmpresa(db, ator, input?.company_id);
  if (!l.ok) return l;
  const lojas = l.data;
  if (lojas.ids.length === 0) return ok({ pairs: [] });

  const aReceber = new Map<string, number>();
  for (const e of await entradasAbertas(db, { establishment_id: { in: lojas.ids }, emporio_customer_id: { not: null } })) {
    const id = e.emporio_customer_id as string;
    aReceber.set(id, (aReceber.get(id) ?? 0) + e.open_cent);
  }
  const aPagar = new Map<string, number>();
  for (const { view } of await contasAPagarParaEncontro(db, lojas.ids)) {
    const id = view.supplier_id as string;
    aPagar.set(id, (aPagar.get(id) ?? 0) + Math.round(view.open_amount * 100));
  }
  if (aReceber.size === 0 || aPagar.size === 0) return ok({ pairs: [] });

  const clientes = await db.emporioCustomer.findMany({
    where: { id: { in: [...aReceber.keys()] } },
    select: { id: true, name: true, document: true, system_key: true },
  });
  const fornecedores = await db.emporioSupplier.findMany({
    where: { id: { in: [...aPagar.keys()] } },
    select: { id: true, name: true, document: true },
  });
  const fornecedorPorDocumento = new Map<string, typeof fornecedores>();
  for (const f of fornecedores) {
    const doc = documentoComparavel(f.document);
    if (!doc) continue;
    fornecedorPorDocumento.set(doc, [...(fornecedorPorDocumento.get(doc) ?? []), f]);
  }
  const pairs: ParParaEncontro[] = [];
  for (const c of clientes) {
    if (ehConsumidorFinal(c)) continue;
    const doc = documentoComparavel(c.document);
    if (!doc) continue;
    for (const f of fornecedorPorDocumento.get(doc) ?? []) {
      pairs.push({
        customer: { id: c.id, name: c.name },
        supplier: { id: f.id, name: f.name },
        document: doc,
        receivable_open: (aReceber.get(c.id) ?? 0) / 100,
        payable_open: (aPagar.get(f.id) ?? 0) / 100,
      });
    }
  }
  pairs.sort((a, b) => a.customer.name.localeCompare(b.customer.name, "pt-BR") || a.supplier.name.localeCompare(b.supplier.name, "pt-BR"));
  return ok({ pairs });
}

export async function lerTitulosParaEncontroAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id: string; customer_id: string; supplier_id: string },
): Promise<ActionResult<{ receivables: TituloDoEncontro[]; payables: TituloDoEncontro[] }>> {
  const l = await lojasDaEmpresa(db, ator, input?.company_id);
  if (!l.ok) return l;
  const lojas = l.data;
  if (typeof input.customer_id !== "string" || !input.customer_id.trim()) {
    return fail("VALIDATION_ERROR", "Escolha o cliente.", 422, "customer_id");
  }
  if (typeof input.supplier_id !== "string" || !input.supplier_id.trim()) {
    return fail("VALIDATION_ERROR", "Escolha o fornecedor.", 422, "supplier_id");
  }
  const cliente = await db.emporioCustomer.findFirst({
    where: { id: input.customer_id },
    select: { id: true, document: true, system_key: true },
  });
  if (!cliente) return fail("NOT_FOUND", "Cliente não encontrado.", 404, "customer_id");
  const fornecedor = await db.emporioSupplier.findFirst({ where: { id: input.supplier_id }, select: { id: true, document: true } });
  if (!fornecedor) return fail("NOT_FOUND", "Fornecedor não encontrado.", 404, "supplier_id");
  const docCliente = documentoComparavel(cliente.document);
  if (ehConsumidorFinal(cliente) || !docCliente || docCliente !== documentoComparavel(fornecedor.document)) {
    return fail(
      "DOCUMENTOS_DIFERENTES",
      "O encontro de contas só vale para o mesmo CPF ou CNPJ: cliente e fornecedor precisam ter o mesmo documento cadastrado.",
      422,
      "supplier_id",
    );
  }

  const receivables: TituloDoEncontro[] = (
    await entradasAbertas(db, { establishment_id: { in: lojas.ids }, emporio_customer_id: cliente.id })
  ).map((e) => ({
    entry_id: e.id,
    origin: e.category === CATEGORIA_VENDAS && !e.agreement_id ? "venda" : e.category === CATEGORIA_ACORDO ? "acordo" : "avulsa",
    label:
      e.sale_number !== null
        ? `Venda nº ${e.sale_number}`
        : (e.installment_label ?? e.manual_description ?? e.category ?? "Título a receber"),
    establishment_name: lojas.nomes.get(e.establishment_id ?? "") ?? "",
    issued_on: diaBr.format(e.sold_at),
    due_date: e.effective_due_date.toISOString().slice(0, 10),
    amount: decToNum(e.amount) ?? 0,
    open: e.open_cent / 100,
  }));

  const payables: TituloDoEncontro[] = (await contasAPagarParaEncontro(db, lojas.ids, [fornecedor.id])).map(({ view: v, issued_on }) => ({
    entry_id: v.entry_id,
    origin: v.origin as "avulsa" | "compra" | "frete",
    label:
      v.origin === "frete"
        ? v.sale_number !== null
          ? `Frete da venda nº ${v.sale_number}`
          : "Frete de entrega"
        : v.origin === "compra"
          ? `Compra de ${v.supplier_name ?? "fornecedor"}`
          : v.name,
    establishment_name: v.establishment_name ?? "",
    issued_on,
    due_date: v.due_date,
    amount: v.amount,
    open: v.open_amount,
  }));

  return ok({ receivables, payables });
}
