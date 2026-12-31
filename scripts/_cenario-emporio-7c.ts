import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-equilibrio-estoque.py` (Entrega 7c do Meu
 * Emporio: a aba Equilibrio das Estatisticas e, na Task 4, a aba Estoque). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada ("E7 Conta"), com o dono e7-dono@teste.local, UMA empresa, UMA loja
 * ("E7 Loja") e um produto ("E7 Racao", custo R$ 4,00 o quilo, preco R$ 10,00), sem regime nem deducao (a receita
 * liquida sai "sem a deducao"). Os numeros, mes de hoje e mes anterior:
 *
 *   MES DE HOJE:     venda de 100 kg (R$ 1.000,00, CMV R$ 400,00: contribuicao R$ 600,00, margem de 60%);
 *                    despesas fixas vencendo hoje, no grupo "Ocupacao": Aluguel R$ 900,00 e Energia R$ 300,00
 *                    (R$ 1.200,00). Equilibrio = 1.200 x 1.000 / 600 = R$ 2.000,00; falta vender R$ 1.000,00.
 *                    Com complemento de R$ 300,00: equilibrio R$ 2.500,00, falta R$ 1.500,00.
 *                    Com o objetivo de R$ 600,00 a mais: R$ 3.500,00 (falta R$ 2.500,00).
 *   MES ANTERIOR:    venda de 50 kg no dia 15 (R$ 500,00, CMV R$ 200,00: contribuicao R$ 300,00, margem de 60%);
 *                    despesa fixa Aluguel R$ 600,00 vencendo no dia 15. Equilibrio R$ 1.000,00; falta R$ 500,00.
 *
 * O cenario nao tem feriado nem calendario proprios: os dias comerciais restantes vem do padrao da conta, e o roteiro os
 * le da tela. A Task 4 estendeu este arquivo com o estoque conhecido (ver o comentario antes das despesas fixas), sem
 * mexer no que esta acima: as vendas novas sao de dois meses atras.
 *
 * So banco local: `exigirBancoLocal()` barra o resto, e nada aqui toca a conta Da Mata. `--limpar` so libera o email.
 * Com `--nomes-do-manual` os nomes saem como numa conta de verdade.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "e7-dono@teste.local";
const N = process.argv.includes("--nomes-do-manual")
  ? { dono: "Paulo Mendes", empresa: "Sementes Matriz", loja: "Loja Matriz", banco: "Banco Matriz", produto: "Ração", categoria: "Grãos", milho: "Milho", aveia: "Aveia", sal: "Sal mineral", farelo: "Farelo" }
  : { dono: "E7 Dono", empresa: "E7 Empresa", loja: "E7 Loja", banco: "E7 Banco", produto: "E7 Racao", categoria: "E7 Categoria", milho: "E7 Milho", aveia: "E7 Aveia", sal: "E7 Sal", farelo: "E7 Farelo" };
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL_DONO } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `e7-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email e7-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `E7 Conta ${stamp}`, document: `E7${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: N.dono, email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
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

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: N.empresa } });

  const loja = (exigir(await cat.criarEstabelecimentoAction(db, ator, { name: N.loja, company_id: empresa.id } as never), "loja") as { id: string }).id;
  const banco = (exigir(await cx.criarContaAction(db, ator, { name: N.banco, bank: N.banco, pix_all_establishments: true, company_id: empresa.id } as never), "conta") as { id: string }).id;
  exigir(await cx.definirContaPixAction(db, ator, loja, { bank_account_id: banco }), "conta PIX padrao da loja");

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: N.categoria } });
  const produto = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: N.produto, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, produto, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja, emporio_product_id: produto, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");

  const turno = await abrirTurnoDeTeste(db, ator, loja);
  const vender = async (chave: string, kg: number, quando: Date) =>
    exigir(
      await vendas.venderAction(db, ator, {
        operation_key: `cenario-e7-${chave}-${stamp}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id: consumidor,
        sold_at: quando,
        items: [{ emporio_product_id: produto, presentation_id: quilo, quantity: kg }],
        payments: [{ amount: kg * 10, kind: "pix", bank_account_id: banco }],
      } as never),
      `venda ${chave}`,
    );

  const [anoHoje, mesHoje] = hojeStr.split("-").map(Number);
  const anterior = mesHoje === 1 ? { ano: anoHoje - 1, mes: 12 } : { ano: anoHoje, mes: mesHoje - 1 };
  const diaDoMesAnterior = `${anterior.ano}-${String(anterior.mes).padStart(2, "0")}-15`;
  await vender("hoje", 100, new Date());
  await vender("anterior", 50, new Date(`${diaDoMesAnterior}T12:00:00-03:00`));

  // Estoque conhecido (aba Estoque, Task 4). Tudo fica FORA do mes de hoje e do mes anterior, para a DRE e o equilibrio
  // do roteiro nao mudarem: as vendas destes produtos sao de dois meses atras.
  //   Racao: saldo 99.850 kg a R$ 4,00 (R$ 399.400,00), 100 kg vendidos no mes: a cobertura sai do dia do mes de hoje.
  //   Milho: 200 kg a R$ 3,00 (R$ 600,00), ultima venda ha dois meses, sem venda no mes: parado, capital R$ 600,00.
  //   Aveia: 20 kg a R$ 5,00 (R$ 100,00), nunca vendeu: parada, "Nunca vendeu".
  //   Sal:   saldo de menos 3 kg (implantou 5 kg, vendeu 8 kg com a loja liberando negativo): selo, fora do total.
  //   Farelo: 30 kg SEM custo e sem preco: selo "sem custo", fora do total.
  // Total do estoque: R$ 400.100,00 (Racao + Milho + Aveia). Negativo e sem custo ficam fora.
  const doisMesesAtras = (() => {
    const m = anterior.mes === 1 ? { ano: anterior.ano - 1, mes: 12 } : { ano: anterior.ano, mes: anterior.mes - 1 };
    return `${m.ano}-${String(m.mes).padStart(2, "0")}-15`;
  })();
  await prisma.establishment.update({ where: { id: loja }, data: { allow_negative_stock: true } });
  const novoProduto = async (nome: string, preco: number | null) => {
    const id = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "quilograma" } as never), nome) as { id: string }).id;
    const ap = (exigir(await cat.criarApresentacaoAction(db, ator, id, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), `quilo ${nome}`) as { id: string }).id;
    if (preco !== null) exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja, presentation_id: ap, price: preco }), `preco ${nome}`);
    return { id, ap };
  };
  const implantar = async (id: string, kg: number, custo: number | null) =>
    exigir(
      await est.implantarEstoqueAction(db, ator, { establishment_id: loja, emporio_product_id: id, sealed: [], loose_qty: kg, ...(custo === null ? {} : { unit_cost: custo }) } as never),
      "implantacao",
    );
  const venderAntigo = async (chave: string, p: { id: string; ap: string }, kg: number, preco: number) =>
    exigir(
      await vendas.venderAction(db, ator, {
        operation_key: `cenario-e7-${chave}-${stamp}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id: consumidor,
        sold_at: new Date(`${doisMesesAtras}T12:00:00-03:00`),
        items: [{ emporio_product_id: p.id, presentation_id: p.ap, quantity: kg }],
        payments: [{ amount: kg * preco, kind: "pix", bank_account_id: banco }],
        confirmar_saldo_negativo: true,
      } as never),
      `venda ${chave}`,
    );
  const milho = await novoProduto(N.milho, 10);
  await implantar(milho.id, 210, 3);
  await venderAntigo("milho", milho, 10, 10);
  const aveia = await novoProduto(N.aveia, 10);
  await implantar(aveia.id, 20, 5);
  const sal = await novoProduto(N.sal, 10);
  await implantar(sal.id, 5, 2);
  await venderAntigo("sal", sal, 8, 10);
  const farelo = await novoProduto(N.farelo, null);
  await implantar(farelo.id, 30, null);

  // Despesas fixas, em subcentros do grupo "Ocupacao" (fixo e operacional desde sempre).
  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, system_key: null, type: "despesa" }, select: { id: true } });
  const criarCentro = async (name: string, parent_id: string) => (exigir(await centros.criarCentroAction(db, ator, { name, parent_id }), name) as { id: string }).id;
  const grupo = await criarCentro("Ocupação", raiz.id);
  const aluguel = await criarCentro("Aluguel", grupo);
  const energia = await criarCentro("Energia", grupo);
  for (const id of [aluguel, energia]) {
    exigir(await centros.classificarCentroAction(db, ator, id, { valid_from: "2020-01-01", behavior: "fixo", nature: "operacional" }), "classificacao");
  }
  const lancar = (centro: string, valor: number, descricao: string, vence: string) =>
    prisma.financialEntry.create({
      data: {
        tenant_id: t.id,
        entry_type: "expense",
        amount: valor,
        related_module: "emporio",
        due_date: new Date(`${vence}T00:00:00.000Z`),
        status: "pending",
        establishment_id: loja,
        emporio_cost_center_id: centro,
        emporio_manual_description: descricao,
      },
    });
  await lancar(aluguel, 900, "Aluguel do mês", hojeStr);
  await lancar(energia, 300, "Conta de energia", hojeStr);
  await lancar(aluguel, 600, "Aluguel do mês anterior", diaDoMesAnterior);
  // C42: R$ 70,00 de receita sem classificacao so no mes de hoje. Fica fora da receita e da margem, entao os numeros
  // acima nao mudam. O manual nao leva.
  if (!process.argv.includes("--nomes-do-manual")) {
    const aClassificar = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, system_key: "receitas_a_classificar" }, select: { id: true } });
    await prisma.financialEntry.create({
      data: {
        tenant_id: t.id, entry_type: "income", amount: 70, related_module: "emporio", due_date: new Date(`${hojeStr}T00:00:00.000Z`), status: "pending",
        establishment_id: loja, emporio_cost_center_id: aClassificar.id, emporio_manual_description: "E7 Receita a classificar",
      },
    });
  }

  console.log("Conta:", t.id, "Loja:", loja, "(hoje:", hojeStr + ")");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
