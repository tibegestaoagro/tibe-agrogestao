import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-dre.py` (Entrega 7a do Meu Emporio: a DRE, o
 * seletor Empresa da aba Resultado e Configuracoes > Resultados). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada ("DR Conta"), com o dono dr-dono@teste.local, o financeiro
 * dr-fin@teste.local e um gestor que so enxerga a loja um (dr-gestor@teste.local), e DUAS empresas, sem regime nem
 * deducao nenhuma (tudo "a definir"):
 *
 *   empresa "DR Empresa Um", loja "DR Loja Um": uma venda de 100 kg a R$ 10,00 (R$ 1.000,00, custo R$ 4,00 o quilo),
 *     paga no PIX; mais dois lancamentos de despesa fixa vencendo hoje, no grupo "Ocupacao":
 *     Aluguel R$ 300,00 e Energia R$ 100,00 (despesas fixas R$ 400,00 na DRE); e uma despesa financeira de R$ 50,00
 *     (juros do banco), que deixa o resultado financeiro NEGATIVO (-50,00) para o CSV provar o formato do negativo
 *   empresa "DR Empresa Dois", loja "DR Loja Dois": uma venda de 50 kg a R$ 10,00 (R$ 500,00), paga no PIX
 *
 * Os dois dias de venda e de vencimento sao HOJE (Brasilia), porque a DRE abre no mes de hoje.
 * Consolidada, competencia: valor bruto R$ 1.500,00, CMV R$ 600,00, despesas fixas R$ 400,00. Em caixa: entradas de
 * vendas R$ 1.500,00 (as despesas nao foram pagas).
 *
 * So banco local: `exigirBancoLocal()` barra o resto, e nada aqui toca a conta Da Mata. `--limpar` so libera os emails.
 * Com `--nomes-do-manual` os nomes saem como numa conta de verdade.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "dr-dono@teste.local";
const EMAIL_FIN = "dr-fin@teste.local";
const EMAIL_GESTOR = "dr-gestor@teste.local";
const N = process.argv.includes("--nomes-do-manual")
  ? {
      empresa1: "Sementes Matriz",
      empresa2: "Sementes Filial",
      loja1: "Loja Matriz",
      loja2: "Loja Filial",
      banco1: "Banco Matriz",
      banco2: "Banco Filial",
      produto: "Ração",
      dono: "Paulo Mendes",
      fin: "Carla Nunes",
      gestor: "Marcos Dias",
    }
  : {
      empresa1: "DR Empresa Um",
      empresa2: "DR Empresa Dois",
      loja1: "DR Loja Um",
      loja2: "DR Loja Dois",
      banco1: "DR Banco Um",
      banco2: "DR Banco Dois",
      produto: "DR Racao",
      dono: "DR Dono",
      fin: "DR Financeiro",
      gestor: "DR Gestor",
    };
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  for (const email of [EMAIL_DONO, EMAIL_FIN, EMAIL_GESTOR]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `dr-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails dr-dono, dr-fin e dr-gestor liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `DR Conta ${stamp}`, document: `DR${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: N.dono, email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  await prisma.user.create({
    data: { tenant_id: t.id, name: N.fin, email: EMAIL_FIN, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "financeiro", emporio_only: true },
  });
  const gestor = await prisma.user.create({
    data: { tenant_id: t.id, name: N.gestor, email: EMAIL_GESTOR, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "gestor", emporio_only: true },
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
  const cx = await import("@/lib/actions/emporio-caixa");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const centros = await import("@/lib/actions/emporio-centros-de-custo");
  const clientes = await import("@/lib/actions/emporio-clientes");
  const consumidor = (await clientes.garantirConsumidorFinal(db)).id as string;

  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const empresa1 = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: N.empresa1 } });
  const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: N.empresa2 } });

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "DR Categoria" } });
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: N.produto, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;

  async function montarLoja(nomeLoja: string, nomeBanco: string, empresaId: string, quilos: number) {
    const loja = (exigir(await cat.criarEstabelecimentoAction(db, ator, { name: nomeLoja, company_id: empresaId } as never), "loja") as { id: string }).id;
    const banco = (
      exigir(await cx.criarContaAction(db, ator, { name: nomeBanco, bank: "Banco DR", pix_all_establishments: true, company_id: empresaId } as never), "conta") as { id: string }
    ).id;
    exigir(await cx.definirContaPixAction(db, ator, loja, { bank_account_id: banco }), "conta PIX padrao da loja");
    exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
    exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");
    const turno = await abrirTurnoDeTeste(db, ator, loja);
    exigir(
      await vendas.venderAction(db, ator, {
        operation_key: `cenario-dr-${nomeLoja}-${stamp}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id: consumidor,
        sold_at: new Date(),
        items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: quilos }],
        payments: [{ amount: quilos * 10, kind: "pix", bank_account_id: banco }],
      } as never),
      `venda da ${nomeLoja}`,
    );
    return loja;
  }
  const loja1 = await montarLoja(N.loja1, N.banco1, empresa1.id, 100);
  const loja2 = await montarLoja(N.loja2, N.banco2, empresa2.id, 50);
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja1 } });

  // Despesas fixas da loja um, em subcentros do grupo "Ocupacao" (fixo e operacional desde sempre), vencendo hoje.
  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, system_key: null, type: "despesa" }, select: { id: true } });
  const criarCentro = async (name: string, parent_id: string) => (exigir(await centros.criarCentroAction(db, ator, { name, parent_id }), name) as { id: string }).id;
  const grupo = await criarCentro("Ocupação", raiz.id);
  const aluguel = await criarCentro("Aluguel", grupo);
  const energia = await criarCentro("Energia", grupo);
  const juros = await criarCentro("Juros bancários", raiz.id);
  exigir(await centros.classificarCentroAction(db, ator, juros, { valid_from: "2020-01-01", behavior: "variavel", nature: "financeira" }), "classificacao dos juros");
  for (const id of [aluguel, energia]) {
    exigir(await centros.classificarCentroAction(db, ator, id, { valid_from: "2020-01-01", behavior: "fixo", nature: "operacional" }), "classificacao");
  }
  const lancar = (centro: string, valor: number, descricao: string) =>
    prisma.financialEntry.create({
      data: {
        tenant_id: t.id,
        entry_type: "expense",
        amount: valor,
        related_module: "emporio",
        due_date: new Date(`${hojeStr}T00:00:00.000Z`),
        status: "pending",
        establishment_id: loja1,
        emporio_cost_center_id: centro,
        emporio_manual_description: descricao,
      },
    });
  await lancar(aluguel, 300, "Aluguel do mês");
  await lancar(energia, 100, "Conta de energia");
  await lancar(juros, 50, "Juros do banco");

  console.log("Conta:", t.id, "Empresas:", empresa1.id, empresa2.id, "Lojas:", loja1, loja2, "(hoje:", hojeStr + ")");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
