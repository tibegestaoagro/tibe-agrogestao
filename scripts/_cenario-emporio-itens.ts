import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-itens.py` (Entrega 7b do Meu Emporio: a aba
 * Itens das Estatisticas, o resultado por item). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada ("IT Conta"), com o dono it-dono@teste.local, UMA empresa e UMA loja
 * ("IT Loja"), sem regime nem deducao nenhuma (a receita liquida sai "sem a dedução"). Tres produtos, em duas categorias:
 *
 *   categoria "IT Graos":     "IT Racao"  100 kg a R$ 10,00 = R$ 1.000,00, custo R$ 4,00 o quilo (CMV R$ 400,00), no PIX
 *                             "IT Milho"   50 kg a R$  8,00 = R$   400,00, custo R$ 5,00 o quilo (CMV R$ 250,00), no PIX
 *   categoria "IT Minerais":  "IT Sal"     20 kg a R$ 20,00 = R$   400,00, custo R$ 6,00 o quilo (CMV R$ 120,00), no credito
 *                             em 3x (taxa de 3,5%: R$ 14,00 de despesa variavel da venda)
 *
 * Duas compras DEPOIS das vendas (o custo congelado das vendas nao muda), de fornecedores diferentes:
 *   "IT Fornecedor Um":   50 kg de IT Racao a R$ 5,00 o quilo, ha dois dias
 *   "IT Fornecedor Dois": 20 kg de IT Sal a R$ 8,00 o quilo, ontem
 * IT Milho nao tem compra (a reposicao diz "Sem compra registrada").
 *
 * Mais, para a curva ABC e a DRE comparada (Task 5 da 7b): "IT Brinde" (categoria IT Minerais), 10 kg a R$ 3,00 com custo
 * de R$ 5,00, vendido no dia 15 do MES ANTERIOR (R$ 30,00 de venda, CMV R$ 50,00: contribuicao de menos R$ 20,00, o item
 * cai no bloco "Zero ou negativo"). Fica fora do mes de hoje, entao os numeros da aba Itens nao mudam. E a safra
 * "IT Safra", do dia 1 do mes anterior ao fim do mes de hoje.
 *
 * Totais do mes (sem deducao): vendido R$ 1.800,00, CMV R$ 770,00, despesa variavel R$ 14,00, lucro bruto R$ 1.030,00,
 * contribuicao R$ 1.016,00. As vendas sao de HOJE (Brasilia), porque as Estatisticas abrem no mes de hoje.
 *
 * Com `--nomes-do-manual` os nomes saem como numa conta de verdade (para as figuras do manual).
 *
 * So banco local: `exigirBancoLocal()` barra o resto, e nada aqui toca a conta Da Mata. `--limpar` so libera o email.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "it-dono@teste.local";
const N = process.argv.includes("--nomes-do-manual")
  ? {
      dono: "Paulo Mendes",
      empresa: "Sementes Matriz",
      loja: "Loja Matriz",
      banco: "Banco Matriz",
      graos: "Grãos",
      minerais: "Minerais",
      racao: "Ração",
      milho: "Milho",
      sal: "Sal mineral",
      brinde: "Brinde",
      adquirente: "Stone",
      safra: "Safra 2026",
      safraFutura: "Safra 2028",
      safraLonga: "Safra longa",
      fornecedor1: "Agro Fornecedor",
      fornecedor2: "Minerais do Sul",
    }
  : {
      dono: "IT Dono",
      empresa: "IT Empresa",
      loja: "IT Loja",
      banco: "IT Banco",
      graos: "IT Graos",
      minerais: "IT Minerais",
      racao: "IT Racao",
      milho: "IT Milho",
      sal: "IT Sal",
      brinde: "IT Brinde",
      adquirente: "IT Stone",
      safra: "IT Safra",
      safraFutura: "IT Futura",
      safraLonga: "IT Longa",
      fornecedor1: "IT Fornecedor Um",
      fornecedor2: "IT Fornecedor Dois",
    };
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const diaAntes = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() - n * DIA));

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL_DONO } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `it-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email it-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `IT Conta ${stamp}`, document: `IT${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: N.dono, email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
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
  const clientes = await import("@/lib/actions/emporio-clientes");
  const cartoes = await import("@/lib/actions/emporio-cartoes");
  const compras = await import("@/lib/actions/emporio-compras");
  const fornecedores = await import("@/lib/actions/emporio-fornecedores");
  const consumidor = (await clientes.garantirConsumidorFinal(db)).id as string;

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: N.empresa } });

  const loja = (exigir(await cat.criarEstabelecimentoAction(db, ator, { name: N.loja, company_id: empresa.id } as never), "loja") as { id: string }).id;
  const banco = (exigir(await cx.criarContaAction(db, ator, { name: N.banco, bank: N.banco, pix_all_establishments: true, company_id: empresa.id } as never), "conta") as { id: string }).id;
  exigir(await cx.definirContaPixAction(db, ator, loja, { bank_account_id: banco }), "conta PIX padrao da loja");

  const graos = await prisma.productCategory.create({ data: { tenant_id: t.id, name: N.graos } });
  const minerais = await prisma.productCategory.create({ data: { tenant_id: t.id, name: N.minerais } });

  async function produto(nome: string, categoriaId: string, preco: number, custo: number) {
    const id = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoriaId, base_unit: "quilograma" } as never), nome) as { id: string }).id;
    const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, id, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
    exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja, presentation_id: quilo, price: preco }), "preco");
    exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja, emporio_product_id: id, sealed: [], loose_qty: 1000, unit_cost: custo } as never), "estoque");
    return { id, quilo };
  }
  const racao = await produto(N.racao, graos.id, 10, 4);
  const milho = await produto(N.milho, graos.id, 8, 5);
  const sal = await produto(N.sal, minerais.id, 20, 6);

  // A taxa do cartao: credito parcelado de 2 a 12 vezes, 3,5% em 30 dias.
  const adquirente = exigir(await cartoes.criarAdquirenteAction(db, ator, { name: N.adquirente }), "adquirente") as { id: string };
  exigir(
    await cartoes.criarTaxaAction(db, ator, {
      establishment_id: loja,
      acquirer_id: adquirente.id,
      brand: "visa_master",
      kind: "credito_parcelado",
      installments_from: 2,
      installments_to: 12,
      fee_pct: 3.5,
      days: 30,
      bank_account_id: banco,
      valid_from: new Date("2020-01-01T12:00:00Z"),
    } as never),
    "taxa do cartao",
  );

  // O produto vendido ABAIXO do custo, no MES ANTERIOR (dia 15): a curva por contribuicao o poe no bloco "Zero ou
  // negativo", e a DRE comparada com o periodo anterior ganha uma base de comparacao. Fica fora do mes de hoje de
  // proposito, para os numeros da aba Itens (que abre no mes de hoje) nao mudarem.
  const brinde = await produto(N.brinde, minerais.id, 3, 5);

  const turno = await abrirTurnoDeTeste(db, ator, loja);
  const vender = async (chave: string, p: { id: string; quilo: string }, kg: number, preco: number, pagamento: Record<string, unknown>, quando: Date = new Date()) =>
    exigir(
      await vendas.venderAction(db, ator, {
        operation_key: `cenario-it-${chave}-${stamp}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id: consumidor,
        sold_at: quando,
        items: [{ emporio_product_id: p.id, presentation_id: p.quilo, quantity: kg }],
        payments: [{ amount: kg * preco, ...pagamento }],
      } as never),
      `venda ${chave}`,
    );
  await vender("racao", racao, 100, 10, { kind: "pix", bank_account_id: banco });
  await vender("milho", milho, 50, 8, { kind: "pix", bank_account_id: banco });
  await vender("sal", sal, 20, 20, { kind: "credito_parcelado", installments: 3, acquirer_id: adquirente.id, brand: "visa_master" });

  // Mes anterior, dia 15: 10 kg de IT Brinde a R$ 3,00 (R$ 30,00) com custo de R$ 5,00 (CMV R$ 50,00): contribuicao de menos R$ 20,00.
  const [anoHoje, mesHoje] = hojeStr.split("-").map(Number);
  const anterior = mesHoje === 1 ? { ano: anoHoje - 1, mes: 12 } : { ano: anoHoje, mes: mesHoje - 1 };
  const diaDoBrinde = `${anterior.ano}-${String(anterior.mes).padStart(2, "0")}-15`;
  await vender("brinde", brinde, 10, 3, { kind: "pix", bank_account_id: banco }, new Date(`${diaDoBrinde}T12:00:00-03:00`));

  // A safra "IT Safra": do dia 1 do mes anterior ao ultimo dia do mes de hoje (dois meses, inteiros), para o atalho
  // "Safra" do filtro da DRE preencher De e Ate com esses dois meses.
  const ultimoDiaDoMesDeHoje = new Date(Date.UTC(anoHoje, mesHoje, 0)).getUTCDate();
  exigir(
    await (await import("@/lib/actions/emporio-configuracoes-resultado")).criarSafraAction(db, ator, {
      name: N.safra,
      starts_on: `${anterior.ano}-${String(anterior.mes).padStart(2, "0")}-01`,
      ends_on: `${anoHoje}-${String(mesHoje).padStart(2, "0")}-${String(ultimoDiaDoMesDeHoje).padStart(2, "0")}`,
    }),
    "safra",
  );

  // Mais duas safras, para o atalho nos extremos: "IT Futura" (tres meses, comecando 14 meses depois do mes de hoje,
  // bem alem da lista do seletor) e "IT Longa" (14 meses, terminando no mes de hoje: passa do limite de 12 da DRE).
  const mesComDeslocamento = (n: number) => {
    const total = anoHoje * 12 + (mesHoje - 1) + n;
    return { ano: Math.floor(total / 12), mes: (total % 12) + 1 };
  };
  const primeiroDoMes = (m: { ano: number; mes: number }) => `${m.ano}-${String(m.mes).padStart(2, "0")}-01`;
  const ultimoDoMes = (m: { ano: number; mes: number }) => `${m.ano}-${String(m.mes).padStart(2, "0")}-${String(new Date(Date.UTC(m.ano, m.mes, 0)).getUTCDate()).padStart(2, "0")}`;
  const configuracoes = await import("@/lib/actions/emporio-configuracoes-resultado");
  exigir(
    await configuracoes.criarSafraAction(db, ator, { name: N.safraFutura, starts_on: primeiroDoMes(mesComDeslocamento(14)), ends_on: ultimoDoMes(mesComDeslocamento(16)) }),
    "safra futura",
  );
  exigir(
    await configuracoes.criarSafraAction(db, ator, { name: N.safraLonga, starts_on: primeiroDoMes(mesComDeslocamento(-13)), ends_on: ultimoDoMes(mesComDeslocamento(0)) }),
    "safra longa",
  );

  // As duas compras, de fornecedores diferentes, depois das vendas.
  const fornecedor = async (nome: string) => (exigir(await fornecedores.cadastrarFornecedorAction(db, ator, { kind: "externo", name: nome } as never), nome) as { id: string }).id;
  const um = await fornecedor(N.fornecedor1);
  const dois = await fornecedor(N.fornecedor2);
  const comprar = async (chave: string, fornecedorId: string, p: { id: string; quilo: string }, kg: number, total: number, dia: string) =>
    exigir(
      await compras.criarCompraAction(db, ator, {
        operation_key: `cenario-it-compra-${chave}-${stamp}`,
        establishment_id: loja,
        supplier_id: fornecedorId,
        purchased_at: new Date(`${dia}T12:00:00-03:00`),
        received: true,
        freight: 0,
        items: [{ emporio_product_id: p.id, presentation_id: p.quilo, quantity: kg, item_total: total }],
        payment: { kind: "a_prazo", due_date: new Date(Date.now() + 30 * DIA) },
      } as never),
      `compra ${chave}`,
    );
  await comprar("racao", um, racao, 50, 250, diaAntes(2));
  await comprar("sal", dois, sal, 20, 160, diaAntes(1));

  console.log("Conta:", t.id, "Loja:", loja, "(hoje:", hojeStr + ")");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
