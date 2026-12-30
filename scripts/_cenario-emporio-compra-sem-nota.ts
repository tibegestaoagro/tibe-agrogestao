import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { montarMundo } from "./_maquina-de-teste";
import { cnpjDeTeste } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario da Compra sem nota e das quatro dividas juntas (Q653 a Q660) para o roteiro
 * `scripts/navegador/emporio-compra-sem-nota.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada: o dono (sn-dono@teste.local), o Gestor so da loja 1
 * (sn-gestor@teste.local), as lojas "SN Loja 1" e "SN Loja 2", uma empresa com CNPJ inventado, uma conta avulsa
 * pendente e uma paga hoje em cada loja e, na loja 1, uma compra pendente e uma cancelada (os selos). Para as fotos do
 * selo cinza: um produto, um fornecedor e um segmento arquivados.
 *
 * Escreve `<tmp>/tibe-sn/cenario.json` com `{ loja1, loja2, conta1, conta2, paga1, paga2 }`. Tenant nao se apaga (varias tabelas
 * apontam com Restrict): os emails da rodada anterior sao trocados (`sn-old-...`).
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAILS = { dono: "sn-dono@teste.local", gestor: "sn-gestor@teste.local" };

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function exigirOk(r: Dado, o: string) {
  if (!r.ok) throw new Error(`${o}: ${JSON.stringify(r)}`);
  return r.data;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  for (const email of Object.values(EMAILS)) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `sn-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }

  const m = await montarMundo("SN");
  const { db, owner } = m;
  await prisma.user.update({ where: { id: owner.id }, data: { name: "SN Dono", email: EMAILS.dono } });
  await prisma.user.update({ where: { id: m.gestor.id }, data: { name: "SN Gestor", email: EMAILS.gestor } });
  await prisma.establishment.update({ where: { id: m.L1 }, data: { name: "SN Loja 1" } });
  await prisma.establishment.update({ where: { id: m.L2 }, data: { name: "SN Loja 2" } });
  await prisma.emporioSupplier.update({ where: { id: m.fornecedorId }, data: { name: "SN Fornecedor" } });

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: m.tenantId }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "SN Empresa", document: cnpjDeTeste("12121255") } });
  await prisma.establishment.updateMany({ where: { tenant_id: m.tenantId }, data: { company_id: empresa.id } });

  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: m.tenantId, type: "despesa", parent_id: null } });
  const centro = await prisma.emporioCostCenter.create({
    data: { tenant_id: m.tenantId, code: 9001, name: "SN Folha de despesa", parent_id: raiz.id, sort_order: 99, type: "despesa" },
  });

  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Cp = (await import("@/lib/actions/emporio-compras")) as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const Seg = (await import("@/lib/actions/emporio-segmentos")) as Dado;
  const Forn = (await import("@/lib/actions/emporio-fornecedores")) as Dado;
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const hoje = hojeEmBrasilia();
  const dia = (n: number) => new Date(hoje.getTime() + n * DIA);

  const avulsa = async (loja: string, descricao: string, valor: number) =>
    exigirOk(
      await Dp.criarContaAvulsaAction(db, owner, {
        establishment_id: loja, description: descricao, amount: valor, due_date: dia(4), status: "pending", cost_center_id: centro.id, emporio_other_name: "SN Quem recebe",
      }),
      descricao,
    ).entry.entry_id as string;
  const conta1 = await avulsa(m.L1, "SN Conta da Loja 1", 100);
  const conta2 = await avulsa(m.L2, "SN Conta da Loja 2", 250);

  // Uma conta ja paga em cada loja, para a folha das pagas: nasce paga hoje, saindo de uma conta bancaria.
  const banco = await prisma.bankAccount.create({ data: { tenant_id: m.tenantId, name: "SN Banco", company_id: empresa.id, receives_pix: false } });
  await prisma.cashMovement.create({ data: { tenant_id: m.tenantId, bank_account_id: banco.id, direction: "entrada", amount: 10000, origin: "implantacao", occurred_at: new Date(Date.now() - 2 * DIA) } });
  const paga = async (loja: string, descricao: string, valor: number) =>
    exigirOk(
      await Dp.criarContaAvulsaAction(db, owner, {
        establishment_id: loja, description: descricao, amount: valor, due_date: hoje, status: "paid", paid_at: new Date(), from: { bank_account_id: banco.id },
        cost_center_id: centro.id, emporio_other_name: "SN Quem recebe",
      }),
      descricao,
    ).entry.entry_id as string;
  const paga1 = await paga(m.L1, "SN Paga da Loja 1", 60);
  const paga2 = await paga(m.L2, "SN Paga da Loja 2", 90);

  const compra = async (chave: string, valor: number) =>
    exigirOk(
      await Cp.criarCompraAction(db, owner, {
        operation_key: `sn-${chave}-${stamp}`, establishment_id: m.L1, supplier_id: m.fornecedorId, purchased_at: hoje, received: false,
        items: [{ emporio_product_id: m.produto.e, presentation_id: null, quantity: 2, item_total: valor }],
        payment: { kind: "a_prazo", due_date: dia(10) },
      }),
      `compra ${chave}`,
    ).id as string;
  await compra("pendente", 40);
  const paraCancelar = await compra("cancelada", 30);
  exigirOk(await Cp.cancelarCompraAction(db, owner, paraCancelar, { reason: "SN compra lancada em dobro" }), "cancelar a compra");

  // Selos cinza "Arquivado" para as fotos de Produtos, Segmentos e Fornecedores.
  const categoria = await prisma.productCategory.findFirstOrThrow({ where: { tenant_id: m.tenantId } });
  const produto = exigirOk(await Cat.criarProdutoEmporioAction(db, owner, { name: "SN Produto Arquivado", category_id: categoria.id, base_unit: "unidade" }), "produto");
  exigirOk(await Cat.arquivarProdutoEmporioAction(db, owner, produto.id, true), "arquivar produto");
  const segmento = exigirOk(await Seg.criarSegmentoAction(db, owner, { name: "SN Segmento Arquivado" }), "segmento");
  exigirOk(await Seg.editarSegmentoAction(db, owner, segmento.id, { archived: true }), "arquivar segmento");
  const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: m.tenantId, name: "SN Fornecedor Arquivado", kind: "externo" } as Dado });
  exigirOk(await Forn.arquivarFornecedorAction(db, owner, fornecedor.id, true), "arquivar fornecedor");

  const pasta = path.join(tmpdir(), "tibe-sn");
  mkdirSync(pasta, { recursive: true });
  const dados = { loja1: m.L1, loja2: m.L2, conta1, conta2, paga1, paga2 };
  writeFileSync(path.join(pasta, "cenario.json"), JSON.stringify(dados));
  console.log("Conta:", m.tenantId, JSON.stringify(dados));
  await prisma.$disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
