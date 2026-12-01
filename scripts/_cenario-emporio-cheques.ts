import "./_env-local";
import { limparTaxasDeCenario } from "./_cartao-cenario";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { soltarDespesaFixa } from "./_cenario-despesa-fixa";
import { centroDeDespesaDeTeste } from "./_emporio-centro";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { CPF_DE_TESTE } from "./_emporio-cheque";

/**
 * Monta, no banco LOCAL, o cenario do cheque do Documento Mestre do Emporio (Entrega 3, Task 6b) para o roteiro
 * `scripts/navegador/emporio-cheques.py`. Nao e suite.
 *
 * Na conta do seed, com o prefixo "Ck ", sem mexer em configuracao da conta:
 *   - "Ck Loja 1" com o turno do Caixa 1 aberto; "Ck Racao" a R$ 10,00 o quilo, com estoque;
 *   - a conta "Ck Banco" com saldo inicial de R$ 300,00, PIX padrao da loja;
 *   - o fornecedor "Ck Fornecedor";
 *   - FIADO (vendas no fiado): "Ck Ana" deve R$ 100,00, "Ck Beto" R$ 80,00, "Ck Carla" R$ 100,00 e "Ck Davi" R$ 50,00;
 *   - contas a pagar do "Ck Fornecedor": "Ck Forn A" R$ 100,00 (teste D), "Ck Pagar Aviso" R$ 90,00 e
 *     "Ck Pagar Misto" R$ 100,00;
 *   - tres cheques COMPLETOS ja na carteira, de "Ck Eva" (sem fiado): R$ 120,00 (nº 9001, maior que a conta de
 *     R$ 90,00), R$ 90,00 (nº 9002, cobre a conta inteira) e R$ 45,00 (nº 9003, soma com dinheiro);
 *   - clientes "Ck Fabio" e "Ck Gabi" para as vendas do balcao do roteiro.
 *
 * Apaga antes o que rodadas anteriores criaram. Idempotente. `--limpar` so apaga. So banco local:
 * `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const PREFIXO = "Ck ";
const DIA = 86_400_000;

const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (dia: string, n: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA);
const dia = (dia_: string, n: number) => new Date(`${somaDias(dia_, n).toISOString().slice(0, 10)}T00:00:00Z`);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function limpar(tenant_id: string) {
  const lojas = (await prisma.establishment.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((l) => l.id);
  const contas = (await prisma.bankAccount.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const vendas = (await prisma.emporioSale.findMany({ where: { tenant_id, establishment_id: { in: lojas } }, select: { id: true } })).map((v) => v.id);
  const clientes = (await prisma.emporioCustomer.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const fornecedores = (await prisma.emporioSupplier.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const cheques = (
    await prisma.emporioCheck.findMany({
      where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { customer_id: { in: clientes } }, { sale_id: { in: vendas } }] },
      select: { id: true },
    })
  ).map((c) => c.id);
  const lancamentos = (
    await prisma.financialEntry.findMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { related_id: { in: vendas } }] }, select: { id: true } })
  ).map((l) => l.id);
  const baixas = await prisma.financialPayment.findMany({ where: { tenant_id, entry_id: { in: lancamentos } }, select: { settlement_id: true } });
  const liquidacoes = [...new Set(baixas.map((b) => b.settlement_id).filter((x): x is string => !!x))];
  const doCheque = await prisma.emporioCheck.findMany({ where: { tenant_id, id: { in: cheques }, settlement_id: { not: null } }, select: { settlement_id: true } });
  for (const c of doCheque) if (c.settlement_id && !liquidacoes.includes(c.settlement_id)) liquidacoes.push(c.settlement_id);
  const ondeHaDinheiro = [{ establishment_id: { in: lojas } }, { manager_establishment_id: { in: lojas } }, { bank_account_id: { in: contas } }, { sale_id: { in: vendas } }];
  const movimentos = await prisma.cashMovement.findMany({ where: { tenant_id, OR: ondeHaDinheiro }, select: { cash_transfer_id: true } });
  const transferencias = [...new Set(movimentos.map((m) => m.cash_transfer_id).filter((x): x is string => !!x))];
  const produtos = (await prisma.product.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((p) => p.id);
  const emporio = (await prisma.emporioProduct.findMany({ where: { tenant_id, product_id: { in: produtos } }, select: { id: true } })).map((p) => p.id);

  await prisma.emporioAuditLog.deleteMany({
    where: { tenant_id, OR: [{ target_id: { in: [...clientes, ...vendas, ...lancamentos, ...lojas, ...contas, ...cheques, ...fornecedores] } }, { establishment_id: { in: lojas } }] },
  });
  await prisma.cashMovement.deleteMany({ where: { tenant_id, OR: [...ondeHaDinheiro, { check_id: { in: cheques } }] } });
  await prisma.cashTransfer.deleteMany({ where: { tenant_id, id: { in: transferencias } } });
  await prisma.cashCount.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.emporioCheck.deleteMany({ where: { tenant_id, id: { in: cheques } } });
  await prisma.stockMovement.deleteMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { product_id: { in: produtos } }] } });
  await prisma.cardReceivable.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.emporioSalePayment.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  // O estorno aponta para a baixa (Restrict): as negativas saem primeiro.
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos }, reverses_payment_id: { not: null } } });
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos } } });
  await prisma.emporioSettlement.deleteMany({ where: { tenant_id, id: { in: liquidacoes } } });
  await soltarDespesaFixa(prisma, { tenant_id, lojas, lancamentos });
  await prisma.financialEntry.deleteMany({ where: { tenant_id, id: { in: lancamentos } } });
  await prisma.emporioSaleItem.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.emporioSale.deleteMany({ where: { tenant_id, id: { in: vendas } } });
  await prisma.emporioCustomer.deleteMany({ where: { tenant_id, id: { in: clientes } } });
  await prisma.emporioSupplier.deleteMany({ where: { tenant_id, id: { in: fornecedores } } });
  await prisma.cashHandover.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashSession.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashRegister.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.stockLimit.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.presentationPrice.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.productPresentation.deleteMany({ where: { tenant_id, emporio_product_id: { in: emporio } } });
  await prisma.emporioProduct.deleteMany({ where: { tenant_id, id: { in: emporio } } });
  await prisma.product.deleteMany({ where: { tenant_id, id: { in: produtos } } });
  await prisma.userEstablishment.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await limparTaxasDeCenario(prisma, { tenant_id, establishment_ids: lojas });
  await prisma.establishment.deleteMany({ where: { tenant_id, id: { in: lojas } } });
  await prisma.bankAccount.deleteMany({ where: { tenant_id, id: { in: contas } } });
}

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com: rode npm run db:seed.");
  const tenant_id = owner.tenant_id;

  await limpar(tenant_id);
  if (process.argv.includes("--limpar")) {
    console.log("Limpo o prefixo", JSON.stringify(PREFIXO), "na conta", tenant_id);
    await prisma.$disconnect();
    return;
  }

  await prisma.tenant.update({ where: { id: tenant_id }, data: { plan: "grupo" } });
  const { setTenantFeatureAction } = await import("@/lib/actions/platform-features");
  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);

  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const cx = await import("@/lib/actions/emporio-caixa");
  const desp = await import("@/lib/actions/emporio-despesas");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const db = prismaForTenant(tenant_id);
  const dono = { id: owner.id, role: owner.role };

  const categoria = await prisma.productCategory.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { name: "asc" } });
  if (!categoria) throw new Error("A conta do seed nao tem categoria de produto: abra o Estoque uma vez.");
  const empresa = await prisma.emporioCompany.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { created_at: "asc" }, select: { id: true } });
  const company_id = empresa?.id ?? null;

  const loja = (exigir(await cat.criarEstabelecimentoAction(db, dono, { name: `${PREFIXO}Loja 1`, company_id } as never), "loja") as { id: string }).id;
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, dono, { name: `${PREFIXO}Ração`, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, dono, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, dono, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
  exigir(await est.implantarEstoqueAction(db, dono, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");

  const conta = (
    exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}Banco`, bank: "Banco Ck", pix_all_establishments: true, company_id } as never), "conta") as { id: string }
  ).id;
  exigir(await cx.saldoInicialCaixaAction(db, dono, { bank_account_id: conta, amount: 300 }), "saldo inicial da conta");
  exigir(await cx.definirContaPixAction(db, dono, loja, { bank_account_id: conta }), "conta PIX padrao da loja");
  const turno = await abrirTurnoDeTeste(db, dono, loja);

  const fornecedor = await prisma.emporioSupplier.create({
    data: { tenant_id, kind: "externo", name: `${PREFIXO}Fornecedor`, person_kind: "pj", phone: "(34) 3222-0001" },
  });

  const aClassificar = await centroDeDespesaDeTeste(db);
  for (const [nome, valor] of [["Forn A", 100], ["Pagar Aviso", 90], ["Pagar Misto", 100]] as const) {
    exigir(
      await desp.criarContaAvulsaAction(db, dono, {
        cost_center_id: aClassificar,
        establishment_id: loja,
        description: `${PREFIXO}${nome}`,
        amount: valor,
        due_date: somaDias(hojeStr, 15),
        status: "pending",
        emporio_supplier_id: fornecedor.id,
      }),
      nome,
    );
  }

  let seq = 0;
  const cliente = (nome: string, fone: string) => prisma.emporioCustomer.create({ data: { tenant_id, name: `${PREFIXO}${nome}`, person_kind: "pf", phone: fone } as never });
  const venda = async (customer_id: string, valor: number, pagamento: Record<string, unknown>) =>
    exigir(
      await vendas.venderAction(db, dono, {
        operation_key: `cenario-ck-${Date.now()}-${(seq += 1)}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id,
        items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: valor / 10 }],
        payments: [{ amount: valor, ...pagamento }],
      } as never),
      `venda de ${valor}`,
    ) as { id: string };

  for (const [nome, valor, fone] of [["Ana", 100, "34990000291"], ["Beto", 80, "34990000292"], ["Carla", 100, "34990000293"], ["Davi", 50, "34990000294"]] as const) {
    const c = await cliente(nome, fone);
    await venda(c.id, valor, { kind: "fiado", due_date: dia(hojeStr, 5) });
  }

  // Tres cheques completos na carteira, de um cliente sem fiado.
  const eva = await cliente("Eva", "34990000295");
  for (const [valor, numero] of [[120, "9001"], [90, "9002"], [45, "9003"]] as const) {
    await venda(eva.id, valor, {
      kind: "cheque",
      check: {
        number: numero,
        bank: "Sicoob",
        agency: "0001",
        account: "12345-6",
        holder_name: `${PREFIXO}Eva`,
        holder_document: CPF_DE_TESTE,
        good_for: dia(hojeStr, 3),
      },
    });
  }

  await cliente("Fabio", "34990000296");
  await cliente("Gabi", "34990000297");

  console.log("Conta do seed:", tenant_id, "(hoje:", hojeStr + ")");
  console.log("Loja:", loja, "Conta:", conta, "Fornecedor:", fornecedor.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
