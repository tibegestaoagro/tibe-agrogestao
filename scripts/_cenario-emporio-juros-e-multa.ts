import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-juros-e-multa.py` (Entrega 4c-3 do Meu Emporio:
 * juros e multa automaticos, desligados por padrao). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada ("JM Conta", dono jm-dono@teste.local, caixa jm-caixa@teste.local), com UMA
 * empresa e NENHUMA regra de juros ou multa (Q405: nada nasce gravado):
 *
 *   empresa "JM Empresa", loja "JM Loja" (turno aberto, com o caixa) e conta "JM Banco" (R$ 50.000,00)
 *   tres clientes, cada um com UM fiado de R$ 100,00 vencido ha 40 dias: "JM Ana", "JM Beto" e "JM Caio"
 *   o fornecedor "JM Fornecedor" com a conta avulsa "JM Conserto" de R$ 100,00, vencida ha 40 dias
 *
 * Com a regra ligada a 2% de multa e 1% ao mes de juros, sem carencia, cada titulo de R$ 100,00 com 40 dias de atraso
 * cobra multa R$ 2,00 e juros R$ 1,33 (100 x 1% / 30 x 40, arredondado): R$ 3,33 de encargos, R$ 103,33 de dinheiro.
 *
 * So banco local: `exigirBancoLocal()` barra o resto, e nada aqui toca a conta Da Mata. `--limpar` so libera os emails.
 * Com `--nomes-do-manual` os nomes saem como numa conta de verdade (as figuras do manual).
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "jm-dono@teste.local";
const EMAIL_CAIXA = "jm-caixa@teste.local";
const N = process.argv.includes("--nomes-do-manual")
  ? {
      empresa: "Sementes Matriz", loja: "Loja Matriz", banco: "Banco Matriz", ana: "Ana Souza", beto: "Beto Lima", caio: "Caio Dias",
      fornecedor: "Transportes Alves", conserto: "Conserto do silo", produto: "Ração", dono: "Paulo Mendes", caixa: "Marta Lima",
    }
  : {
      empresa: "JM Empresa", loja: "JM Loja", banco: "JM Banco", ana: "JM Ana", beto: "JM Beto", caio: "JM Caio",
      fornecedor: "JM Fornecedor", conserto: "JM Conserto", produto: "JM Racao", dono: "JM Dono", caixa: "JM Caixa",
    };
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const diaTexto = (n: number) => new Date(new Date(`${hojeStr}T12:00:00Z`).getTime() + n * DIA).toISOString().slice(0, 10);
const diaUtc = (n: number) => new Date(`${diaTexto(n)}T00:00:00Z`);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  for (const email of [EMAIL_DONO, EMAIL_CAIXA]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `jm-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails jm-dono e jm-caixa liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio, idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `JM Conta ${stamp}`, document: `JM${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: N.dono, email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const caixaUser = await prisma.user.create({
    data: { tenant_id: t.id, name: N.caixa, email: EMAIL_CAIXA, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "caixa", emporio_only: true },
  });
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
  const despesas = await import("@/lib/actions/emporio-despesas");

  // A estrutura ja criou a primeira empresa: so a renomeia. Nenhuma regra de encargo e criada.
  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const empresa = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: N.empresa } });
  const loja = (exigir(await cat.criarEstabelecimentoAction(db, ator, { name: N.loja, company_id: empresa.id } as never), "loja") as { id: string }).id;
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: caixaUser.id, establishment_id: loja } });
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: N.banco, company_id: empresa.id } });
  await prisma.cashMovement.create({
    data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 50000, origin: "implantacao", occurred_at: new Date() },
  });

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "JM Categoria" } });
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: N.produto, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");
  const turno = await abrirTurnoDeTeste(db, ator, loja);

  const cliente = (nome: string, fone: string) =>
    prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: nome, person_kind: "pf", phone: fone } as never });
  const ana = await cliente(N.ana, "34990000501");
  const beto = await cliente(N.beto, "34990000502");
  const caio = await cliente(N.caio, "34990000503");

  // Cada cliente leva uma venda de R$ 100,00 no fiado, vendida ha 45 dias e vencida ha 40.
  const vender = async (clienteId: string, chave: string) =>
    exigir(
      await vendas.venderAction(db, ator, {
        operation_key: `cenario-jm-${chave}-${stamp}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id: clienteId,
        sold_at: new Date(Date.now() - 45 * DIA),
        items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 10 }],
        payments: [{ amount: 100, kind: "fiado", due_date: new Date(`${diaTexto(-40)}T12:00:00.000Z`) }],
      } as never),
      `venda ${chave}`,
    );
  await vender(ana.id, "ana");
  await vender(beto.id, "beto");
  await vender(caio.id, "caio");

  const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: N.fornecedor, document: "98765432100" } as never });
  const centroDespesa = await runSerializableTenantTransaction(db, (tx) => idDoCentroDeSistema(tx as never, "a_classificar"));
  exigir(
    await despesas.criarContaAvulsaAction(db, ator, {
      establishment_id: loja,
      description: N.conserto,
      amount: 100,
      due_date: diaUtc(-40),
      status: "pending",
      emporio_supplier_id: fornecedor.id,
      cost_center_id: centroDespesa,
    } as never),
    "conta avulsa a pagar",
  );

  console.log("Conta:", t.id, "Empresa:", empresa.id, "Loja:", loja, "Fornecedor:", fornecedor.id, "(hoje:", hojeStr + ")");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
