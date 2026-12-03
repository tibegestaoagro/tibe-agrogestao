import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-encontro-de-contas.py` (Entrega 4c-2 do
 * Meu Emporio: o encontro de contas). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada ("EC Conta", dono ec-dono@teste.local), com DUAS empresas:
 *
 *   "EC Matriz" com a loja "EC Loja Matriz" (turno aberto) e a conta "EC Banco Matriz" (R$ 50.000,00)
 *   "EC Filial" com a loja "EC Loja Filial" e a conta "EC Banco Filial" (R$ 50.000,00)
 *
 * Cliente que tambem e fornecedor (o mesmo CPF escrito de dois jeitos: com pontos no cliente, sem pontos no fornecedor):
 * cliente "EC Parceiro" e fornecedor "EC Parceiro ME". Titulos, todos na loja da Matriz:
 *   a receber: venda no fiado R$ 100,00 (vence em 5 dias), venda no fiado R$ 60,00 (vence em 30 dias) e a conta avulsa
 *     "EC Aluguel do silo" R$ 50,00 (vence em 15 dias): R$ 210,00;
 *   a pagar: a conta avulsa "EC Conserto do silo" R$ 80,00 (7 dias) e a compra de R$ 70,00 (9 dias): R$ 150,00, mais o
 *     FRETE de R$ 20,00 de uma venda a outro cliente, que nasce SEM transportadora e so entra no encontro depois que o
 *     roteiro a informa.
 *
 * Entre as empresas: a Matriz emprestou R$ 600,00 a Filial (parcelas de R$ 400,00 e R$ 200,00) e a Filial emprestou
 * R$ 300,00 a Matriz (uma parcela). Os titulos de cada lado tem o espelho na outra empresa.
 *
 * So banco local: `exigirBancoLocal()` barra o resto. `--limpar` so libera o email. Com `--nomes-do-manual` os nomes
 * saem como numa conta de verdade (as figuras do manual).
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "ec-dono@teste.local";
const N = process.argv.includes("--nomes-do-manual")
  ? {
      matriz: "Sementes Matriz", filial: "Insumos Filial", lojaMatriz: "Loja Matriz", lojaFilial: "Loja Filial",
      bancoMatriz: "Banco Matriz", bancoFilial: "Banco Filial", cliente: "Joaquim Alves", fornecedor: "Joaquim Alves Transportes",
      produto: "Ração", aluguel: "Aluguel do silo", conserto: "Conserto do silo", dono: "Paulo Mendes", clienteFrete: "Marta Lima",
    }
  : {
      matriz: "EC Matriz", filial: "EC Filial", lojaMatriz: "EC Loja Matriz", lojaFilial: "EC Loja Filial",
      bancoMatriz: "EC Banco Matriz", bancoFilial: "EC Banco Filial", cliente: "EC Parceiro", fornecedor: "EC Parceiro ME",
      produto: "EC Racao", aluguel: "EC Aluguel do silo", conserto: "EC Conserto do silo", dono: "EC Dono", clienteFrete: "EC Cliente Frete",
    };
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const diaTexto = (n: number) => new Date(new Date(`${hojeStr}T12:00:00Z`).getTime() + n * DIA).toISOString().slice(0, 10);
const diaUtc = (n: number) => new Date(`${diaTexto(n)}T00:00:00Z`);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `ec-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email ec-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio, idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `EC Conta ${stamp}`, document: `EC${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: N.dono, email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });
  const ator = { id: dono.id, role: dono.role };

  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const compras = await import("@/lib/actions/emporio-compras");
  const despesas = await import("@/lib/actions/emporio-despesas");
  const entre = await import("@/lib/actions/emporio-entre-empresas");
  const { criarContaAReceberAction } = await import("@/lib/actions/emporio-receber");

  // A estrutura ja criou a primeira empresa: a Matriz a RENOMEIA, e a Filial nasce nova.
  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const matriz = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: N.matriz } });
  const filial = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: N.filial } });
  const lojaMatriz = (exigir(await cat.criarEstabelecimentoAction(db, ator, { name: N.lojaMatriz, company_id: matriz.id } as never), "loja matriz") as { id: string }).id;
  await prisma.establishment.create({ data: { tenant_id: t.id, name: N.lojaFilial, company_id: filial.id } });
  const conta = async (empresa: string, nome: string) => {
    const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: nome, company_id: empresa } });
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: c.id, direction: "entrada", amount: 50000, origin: "implantacao", occurred_at: new Date() },
    });
    return c;
  };
  const bancoMatriz = await conta(matriz.id, N.bancoMatriz);
  const bancoFilial = await conta(filial.id, N.bancoFilial);

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "EC Categoria" } });
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: N.produto, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: lojaMatriz, presentation_id: quilo, price: 10 }), "preco");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: lojaMatriz, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");
  const turno = await abrirTurnoDeTeste(db, ator, lojaMatriz);

  // O mesmo CPF escrito de dois jeitos: o encontro casa pelo documento sem a mascara.
  const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: N.cliente, person_kind: "pf", phone: "34990000401", document: "123.456.789-09" } as never });
  const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: N.fornecedor, document: "12345678909" } as never });
  const clienteFrete = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: N.clienteFrete, person_kind: "pf", phone: "34990000402" } as never });

  const vender = async (quantidade: number, vendidaHa: number, venceEm: number, chave: string) =>
    exigir(
      await vendas.venderAction(db, ator, {
        operation_key: `cenario-ec-${chave}-${stamp}`,
        establishment_id: lojaMatriz,
        cash_register_id: turno.cash_register_id,
        customer_id: cliente.id,
        sold_at: new Date(Date.now() - vendidaHa * DIA),
        items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: quantidade }],
        payments: [{ amount: quantidade * 10, kind: "fiado", due_date: new Date(`${diaTexto(venceEm)}T12:00:00.000Z`) }],
      } as never),
      `venda ${chave}`,
    );
  await vender(10, 10, 5, "venda-100");
  await vender(6, 2, 30, "venda-60");

  const despesa = await runSerializableTenantTransaction(db, (tx) => idDoCentroDeSistema(tx as never, "a_classificar"));
  const receitaId = await runSerializableTenantTransaction(db, (tx) => idDoCentroDeSistema(tx as never, "receitas_a_classificar"));
  exigir(
    await criarContaAReceberAction(db, ator, {
      establishment_id: lojaMatriz,
      customer_id: cliente.id,
      cost_center_id: receitaId,
      description: N.aluguel,
      amount: 50,
      issued_on: new Date(),
      parcelas: [{ amount: 50, due_date: diaUtc(15) }],
    } as never),
    "conta a receber avulsa",
  );

  exigir(
    await despesas.criarContaAvulsaAction(db, ator, {
      establishment_id: lojaMatriz,
      description: N.conserto,
      amount: 80,
      due_date: diaUtc(7),
      status: "pending",
      emporio_supplier_id: fornecedor.id,
      cost_center_id: despesa,
    } as never),
    "conta avulsa a pagar",
  );
  exigir(
    await compras.criarCompraAction(db, ator, {
      operation_key: `cenario-ec-compra-${stamp}`,
      establishment_id: lojaMatriz,
      supplier_id: fornecedor.id,
      purchased_at: new Date(),
      received: true,
      freight: 0,
      items: [{ emporio_product_id: racao, quantity: 10, item_total: 70 }],
      payment: { kind: "a_prazo", due_date: diaUtc(9) },
    } as never),
    "compra a prazo",
  );
  // O frete nasce sem fornecedor: a venda a outro cliente, paga em dinheiro, com R$ 20,00 de frete.
  exigir(
    await vendas.venderAction(db, ator, {
      operation_key: `cenario-ec-frete-${stamp}`,
      establishment_id: lojaMatriz,
      cash_register_id: turno.cash_register_id,
      customer_id: clienteFrete.id,
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 10 }],
      payments: [{ kind: "dinheiro", amount: 120 }],
      freight_amount: 20,
    } as never),
    "venda com frete",
  );

  // Os dois emprestimos entre as empresas: cada um cria o a receber de quem emprestou e o a pagar de quem recebeu.
  const emprestar = async (de: string, para: string, parcelas: number[], chave: string) =>
    exigir(
      await entre.transferirEntreEmpresasAction(db, ator, {
        operation_key: `cenario-ec-${chave}-${stamp}`,
        from_bank_account_id: de,
        to_bank_account_id: para,
        amount: parcelas.reduce((s, a) => s + a, 0),
        obrigacao_de_devolver: true,
        parcelas: parcelas.map((amount, i) => ({ due_date: diaTexto(10 + i * 30), amount })),
      } as never),
      `emprestimo ${chave}`,
    );
  await emprestar(bancoMatriz.id, bancoFilial.id, [400, 200], "matriz-filial");
  await emprestar(bancoFilial.id, bancoMatriz.id, [300], "filial-matriz");

  console.log("Conta:", t.id, "Matriz:", matriz.id, "Filial:", filial.id, "Cliente:", cliente.id, "Fornecedor:", fornecedor.id, "(hoje:", hojeStr + ")");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
