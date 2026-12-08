import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M211: Módulo 39 (Empório), ajustes do financeiro, Onda 5a, Task 4: o script que converte as taxas de cartão
 * de hoje em formas de pagamento (C191). Chama a função exportada contra o banco local.
 * Roda: `npm run test:m211`
 *
 * Seção 1: o cenário de duas lojas (Stone, Rede, Getnet, Sem Coringa, taxa encerrada, adquirente arquivada).
 * Seção 2: o ensaio (sem gravar) não escreve nada e lista o que seria criado.
 * Seção 3: rodar duas vezes não cria nada novo; as iniciais nascem desligadas e a "Stone" genérica não nasce.
 * Seção 4: `parceladoDesligado` e a "Stone" genérica quando a tela abriu antes do script.
 * Seção 5: a venda pela forma convertida dá a mesma taxa que a venda pelo caminho antigo.
 * Seção 6: conta de outra empresa que a loja e crédito sem 1x nascem desligados, com aviso.
 * (Seção 2 também cobre as iniciais listadas no ensaio e a recusa de id de conta inexistente.)
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔁 M211: Módulo 39 (Empório), Onda 5a: a conversão das taxas em formas de pagamento\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const n = (x: unknown) => (x === null || x === undefined ? NaN : Number(x));

async function main() {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const S: Dado = await import("./formas-de-pagamento-iniciais");
  const F: Dado = await import("@/lib/actions/emporio-formas-pagamento");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");

  async function montar(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M211 ${rotulo} ${stamp}`, document: `M211${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: `M211 ${rotulo}`, email: `m211-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const ator = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    const L1 = (await C.criarEstabelecimentoAction(db, ator, { name: `Loja A ${rotulo}`, kind: "ponto_venda" })).data;
    const L2 = (await C.criarEstabelecimentoAction(db, ator, { name: `Loja B ${rotulo}`, kind: "ponto_venda" })).data;
    const empresa = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
    const rConta = await X.criarContaAction(db, ator, { name: `Conta M211 ${rotulo}`, bank: "Banco", company_id: empresa.id });
    if (!rConta.ok) throw new Error(`conta: ${j(rConta)}`);
    const conta = rConta.data;
    const adq = async (name: string, archived = false) =>
      (await prisma.cardAcquirer.create({ data: { tenant_id: t.id, name, archived_at: archived ? new Date() : null } })).id as string;
    const taxa = (loja: Dado, acq: string, kind: string, de: number, ate: number, pct: number, days: number, extra: Dado = {}) =>
      prisma.cardFeeRate.create({
        data: {
          tenant_id: t.id, establishment_id: loja.id, acquirer_id: acq, brand: "qualquer", kind: kind as never,
          installments_from: de, installments_to: ate, fee_pct: pct, fee_fixed: 0, days, bank_account_id: conta.id,
          valid_from: new Date("2020-01-01"), valid_to: null, ...extra,
        },
      });
    const stone = async () => {
      const id = await adq("Stone");
      for (const loja of [L1, L2]) {
        await taxa(loja, id, "debito", 1, 1, 1.5, 1);
        await taxa(loja, id, "credito_vista", 1, 1, 3, 30);
        await taxa(loja, id, "credito_parcelado", 2, 6, 5, 30);
        await taxa(loja, id, "credito_parcelado", 7, 12, 8, 30);
      }
      return id;
    };
    const formas = async () => (await db.emporioPaymentMethod.findMany({ include: { fees: true, establishments: true }, orderBy: { name: "asc" } })) as Dado[];
    return { t, db, ator, L1, L2, conta, adq, taxa, stone, formas };
  }

  const taxasDe = (f: Dado) => Object.fromEntries(f.fees.map((x: Dado) => [x.installments, n(x.fee_pct)]));

  try {
    const A = await montar("a");
    const stoneId = await A.stone();

    console.log("Seção 1: o cenário de duas lojas");
    // Rede: a bandeira visa_master vence a qualquer na loja A.
    const rede = await A.adq("Rede");
    await A.taxa(A.L1, rede, "debito", 1, 1, 2, 1);
    await A.taxa(A.L1, rede, "debito", 1, 1, 1, 1, { brand: "visa_master" });
    // Getnet: taxa diferente em cada loja.
    const getnet = await A.adq("Getnet");
    await A.taxa(A.L1, getnet, "debito", 1, 1, 2, 1);
    await A.taxa(A.L2, getnet, "debito", 1, 1, 2.5, 1);
    // Sem Coringa: só bandeiras específicas, vale a de maior taxa e avisa.
    const semCoringa = await A.adq("Sem Coringa");
    await A.taxa(A.L1, semCoringa, "debito", 1, 1, 2, 1, { brand: "elo" });
    await A.taxa(A.L1, semCoringa, "debito", 1, 1, 4, 1, { brand: "hipercard" });
    // Encerrada e arquivada: não viram forma.
    const antiga = await A.adq("Antiga");
    await A.taxa(A.L1, antiga, "debito", 1, 1, 9, 1, { valid_to: new Date(Date.now() - 5 * DIA) });
    const velha = await A.adq("Velha", true);
    await A.taxa(A.L1, velha, "debito", 1, 1, 9, 1);

    const rel = await S.converterTaxasEmFormas({ gravar: true, contas: [A.t.id], parceladoDesligado: [] });
    const fs = await A.formas();
    const nomes = fs.map((f: Dado) => f.name);
    const por = (nome: string) => fs.find((f: Dado) => f.name === nome);
    check("o relatório traz a conta", rel.contas.length === 1 && rel.contas[0].tenant_id === A.t.id, j(rel).slice(0, 300));

    const sd = por("Stone débito");
    const sc = por("Stone crédito");
    check(
      "nascem Stone débito e Stone crédito, ligadas, com as duas lojas",
      !!sd && !!sc && sd.enabled && sc.enabled && !sd.all_establishments && !sc.all_establishments &&
        [sd, sc].every((f: Dado) => f.establishments.length === 2 && f.acquirer_id === stoneId && f.bank_account_id === A.conta.id),
      j(nomes),
    );
    check("o débito tem prazo 1, taxa 1x de 1,5% e parcelado desligado", !!sd && sd.days === 1 && j(taxasDe(sd)) === j({ 1: 1.5 }) && sd.installments_enabled === false, j(sd));
    const t1 = sc ? taxasDe(sc) : {};
    check("o crédito tem prazo 30, 1x a 3%", !!sc && sc.days === 30 && t1[1] === 3, j(sc));
    check(
      "o crédito tem parcelado ligado e 2x a 6x a 5%, 7x a 12x a 8%",
      !!sc && sc.installments_enabled === true && sc.fees.length === 12 && [2, 3, 4, 5, 6].every((k) => t1[k] === 5) && [7, 8, 9, 10, 11, 12].every((k) => t1[k] === 8),
      j(t1),
    );
    const rd = por("Rede débito");
    check("a linha visa_master vence a qualquer (Rede débito 1%)", !!rd && j(taxasDe(rd)) === j({ 1: 1 }), j(rd && taxasDe(rd)));
    check(
      "taxa diferente por loja: duas formas Getnet com a loja entre parênteses",
      nomes.includes("Getnet débito (Loja A a)") && nomes.includes("Getnet débito (Loja B a)") && !nomes.includes("Getnet débito"),
      j(nomes),
    );
    const ga = por("Getnet débito (Loja A a)");
    const gb = por("Getnet débito (Loja B a)");
    check("cada Getnet tem a sua loja e a sua taxa", !!ga && !!gb && ga.establishments.length === 1 && gb.establishments.length === 1 && taxasDe(ga)[1] === 2 && taxasDe(gb)[1] === 2.5, j([ga && taxasDe(ga), gb && taxasDe(gb)]));
    const sg = por("Sem Coringa débito");
    check("sem visa_master nem qualquer: a de maior taxa (4%)", !!sg && taxasDe(sg)[1] === 4, j(sg && taxasDe(sg)));
    check("e a saída avisa", rel.contas[0].avisos.some((a: string) => /Sem Coringa/.test(a) && /maior/.test(a)), j(rel.contas[0].avisos));
    check("taxa encerrada e adquirente arquivada não viram forma", !nomes.some((x: string) => /Antiga|Velha/.test(x)), j(nomes));
    check(
      "seed_key segue a C191",
      !!sc && sc.seed_key === `conversao:${stoneId}:credito:${[A.L1.id, A.L2.id].sort().join(",")}`,
      j(sc && sc.seed_key),
    );
    check(
      "a Stone genérica não nasceu; Cielo, Mercado Pago e Mercado Livre nasceram desligadas e sem conta",
      !nomes.includes("Stone") &&
        ["Cielo", "Mercado Pago", "Mercado Livre"].every((x) => {
          const f = por(x);
          return !!f && f.enabled === false && f.bank_account_id === null && f.acquirer_id === null;
        }),
      j(nomes),
    );

    console.log("Seção 2: o ensaio não escreve");
    const C2 = await montar("c");
    await C2.stone();
    const antes = (await C2.formas()).length;
    const relEnsaio = await S.converterTaxasEmFormas({ gravar: false, contas: [C2.t.id], parceladoDesligado: [] });
    check("sem gravar, nenhuma forma nasce", (await C2.formas()).length === antes && antes === 0, String(antes));
    const listadas = relEnsaio.contas[0].formas.map((f: Dado) => f.name).sort();
    check("o relatório lista o que seria criado", j(listadas) === j(["Stone crédito", "Stone débito"]), j(listadas));
    check("e marca como a criar", relEnsaio.contas[0].formas.every((f: Dado) => f.acao === "criar"), j(relEnsaio.contas[0].formas.map((f: Dado) => f.acao)));
    check(
      "o ensaio lista as iniciais que nasceriam: Cielo, Mercado Livre e Mercado Pago, sem a Stone",
      j([...relEnsaio.contas[0].iniciais].sort()) === j(["Cielo", "Mercado Livre", "Mercado Pago"]),
      j(relEnsaio.contas[0].iniciais),
    );
    const antesRecusa = await C2.db.emporioPaymentMethod.count();
    const recusa = async (opcoes: Dado) => {
      try {
        await S.converterTaxasEmFormas(opcoes);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    };
    const idRuim = "conta-que-nao-existe";
    check("--parcelado-desligado com id inexistente: recusa", (await recusa({ gravar: true, contas: [C2.t.id], parceladoDesligado: [idRuim] })) === `Conta ${idRuim} não encontrada.`);
    check("--conta com id inexistente: recusa", (await recusa({ gravar: true, contas: [C2.t.id, idRuim], parceladoDesligado: [] })) === `Conta ${idRuim} não encontrada.`);
    check(
      "--parcelado-desligado de conta fora das processadas: recusa",
      (await recusa({ gravar: true, contas: [C2.t.id], parceladoDesligado: [A.t.id] })) === `Conta ${A.t.id} não encontrada.`,
    );
    check("as recusas não gravaram nada", (await C2.db.emporioPaymentMethod.count()) === antesRecusa && antesRecusa === 0);

    console.log("Seção 3: a segunda rodada não cria nada");
    const antes3 = await A.db.emporioPaymentMethod.count();
    const rel2 = await S.converterTaxasEmFormas({ gravar: true, contas: [A.t.id], parceladoDesligado: [] });
    check("a contagem de formas não muda", (await A.db.emporioPaymentMethod.count()) === antes3, `${antes3} -> ${await A.db.emporioPaymentMethod.count()}`);
    check("o relatório diz que as formas já existiam", rel2.contas[0].formas.every((f: Dado) => f.acao === "ja_existe"), j(rel2.contas[0].formas.map((f: Dado) => f.acao)));

    console.log("Seção 4: parcelado desligado e a tela aberta antes do script");
    const D = await montar("d");
    await D.stone();
    await F.garantirFormasIniciais(D.db);
    const antesD = (await D.formas()).map((f: Dado) => f.name);
    check("com a Stone cadastrada, garantirFormasIniciais antes não cria a Stone", !antesD.includes("Stone"), j(antesD));
    await S.converterTaxasEmFormas({ gravar: true, contas: [D.t.id], parceladoDesligado: [D.t.id] });
    const fd = await D.formas();
    const dc = fd.find((f: Dado) => f.name === "Stone crédito");
    check("depois da conversão a Stone genérica continua sem existir", !fd.some((f: Dado) => f.name === "Stone"), j(fd.map((f: Dado) => f.name)));
    check(
      "parcelado desligado: a forma nasce com o parcelado desligado e as linhas 2x a 12x copiadas",
      !!dc && dc.installments_enabled === false && dc.fees.length === 12 && taxasDe(dc)[2] === 5 && taxasDe(dc)[12] === 8,
      j(dc && { i: dc.installments_enabled, f: taxasDe(dc) }),
    );

    console.log("Seção 5: a venda pela forma dá a mesma taxa que o caminho antigo");
    const cat = await A.db.productCategory.create({ data: scoped({ name: "M211 categoria" }) });
    const prod = (await C.criarProdutoEmporioAction(A.db, A.ator, { name: "M211 Produto", category_id: cat.id, base_unit: "quilograma" })).data;
    const pres = (await C.criarApresentacaoAction(A.db, A.ator, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).data;
    await C.definirPrecoAction(A.db, A.ator, { establishment_id: A.L1.id, presentation_id: pres.id, price: 10 });
    await E.implantarEstoqueAction(A.db, A.ator, { establishment_id: A.L1.id, emporio_product_id: prod.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    await abrirTurnoDeTeste(A.db, A.ator, A.L1.id);
    const cf = (await garantirConsumidorFinal(A.db)).id as string;
    let seq = 0;
    const vender = (pagamento: Dado) =>
      V.venderAction(A.db, A.ator, {
        operation_key: `m211-${stamp}-${(seq += 1)}`, establishment_id: A.L1.id, customer_id: cf,
        items: [{ emporio_product_id: prod.id, presentation_id: pres.id, quantity: pagamento.amount / 10 }], payments: [pagamento],
      });
    const pag = async (id: string) => A.db.emporioSalePayment.findFirst({ where: { sale_id: id } });
    const comparar = async (rotulo: string, novo: Dado, antigo: Dado) => {
      const a = await vender(novo);
      const b = await vender(antigo);
      check(`${rotulo}: as duas vendas passam`, a.ok && b.ok, j([a.ok ? "ok" : a, b.ok ? "ok" : b]));
      if (!a.ok || !b.ok) return;
      const pa = await pag(a.data.id);
      const pb = await pag(b.data.id);
      check(
        `${rotulo}: mesma taxa, valor da taxa, parcelas e conta`,
        n(pa.fee_pct) === n(pb.fee_pct) && n(pa.fee_amount) === n(pb.fee_amount) && pa.installments === pb.installments && pa.kind === pb.kind && pa.bank_account_id === pb.bank_account_id,
        j([pa, pb]),
      );
    };
    await comparar("crédito 3x", { kind: "forma", payment_method_id: sc.id, amount: 300, installments: 3 }, { kind: "credito_parcelado", acquirer_id: stoneId, brand: "visa_master", installments: 3, amount: 300 });
    await comparar("crédito 9x", { kind: "forma", payment_method_id: sc.id, amount: 300, installments: 9 }, { kind: "credito_parcelado", acquirer_id: stoneId, brand: "visa_master", installments: 9, amount: 300 });
    await comparar("débito", { kind: "forma", payment_method_id: sd.id, amount: 100 }, { kind: "debito", acquirer_id: stoneId, brand: "visa_master", amount: 100 });

    console.log("Seção 6: conta de outra empresa e crédito sem 1x nascem desligados");
    const Em = await montar("e");
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: Em.t.id, name: `Empresa 2 M211 ${stamp}` } });
    const LB = (await C.criarEstabelecimentoAction(Em.db, Em.ator, { name: `M211 LB e`, kind: "ponto_venda", company_id: empresa2.id })).data;
    const mista = await Em.adq("Mista");
    await Em.taxa(Em.L1, mista, "debito", 1, 1, 2, 1);
    await Em.taxa(LB, mista, "debito", 1, 1, 2, 1); // conta da empresa 1 numa loja da empresa 2
    const sem1x = await Em.adq("Sem1x");
    await Em.taxa(Em.L1, sem1x, "credito_parcelado", 2, 12, 6, 30);
    const normal = await Em.adq("Normal");
    await Em.taxa(Em.L1, normal, "debito", 1, 1, 1, 1);
    const relE = await S.converterTaxasEmFormas({ gravar: true, contas: [Em.t.id], parceladoDesligado: [] });
    const fe = await Em.formas();
    const pm = (nome: string) => fe.find((f: Dado) => f.name === nome);
    check("a forma da conta de outra empresa existe e nasce desligada", !!pm("Mista débito") && pm("Mista débito").enabled === false, j(fe.map((f: Dado) => [f.name, f.enabled])));
    check(
      "e o aviso diz qual conta e qual loja",
      relE.contas[0].avisos.includes(`Forma Mista débito nasce desligada: a conta ${Em.conta.name} é de outra empresa que a loja ${LB.name}.`),
      j(relE.contas[0].avisos),
    );
    check("o relatório marca a forma como desligada", relE.contas[0].formas.find((f: Dado) => f.name === "Mista débito")?.enabled === false);
    check("crédito sem linha de 1x nasce desligado, sem a linha de 1x", !!pm("Sem1x crédito") && pm("Sem1x crédito").enabled === false && !pm("Sem1x crédito").fees.some((x: Dado) => x.installments === 1), j(pm("Sem1x crédito")));
    check("e o aviso de 1x já existente diz que nasce desligada", relE.contas[0].avisos.some((a: string) => /Sem1x/.test(a) && /sem taxa à vista/.test(a) && /desligada/.test(a)), j(relE.contas[0].avisos));
    check("a forma comum continua ligada", !!pm("Normal débito") && pm("Normal débito").enabled === true);
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.cashMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.cashCount.deleteMany({ where: { tenant_id: id } });
        await prisma.cardReceivable.deleteMany({ where: { tenant_id: id } });
        await prisma.cardAnticipation.deleteMany({ where: { tenant_id: id } });
        await prisma.stockMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSalePayment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null } });
        await prisma.emporioSaleItem.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.deleteMany({ where: { tenant_id: id } });
        await prisma.cardFeeRate.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioPaymentMethod.deleteMany({ where: { tenant_id: id } });
        await prisma.cardAcquirer.deleteMany({ where: { tenant_id: id } });
        await prisma.financialEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.presentationPrice.deleteMany({ where: { tenant_id: id } });
        await prisma.productPresentation.deleteMany({ where: { tenant_id: id } });
        await prisma.userEstablishment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioProduct.deleteMany({ where: { tenant_id: id } });
        await prisma.product.deleteMany({ where: { tenant_id: id } });
        await prisma.establishment.deleteMany({ where: { tenant_id: id } });
        await prisma.bankAccount.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioCustomer.deleteMany({ where: { tenant_id: id } });
        await prisma.productCategory.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        console.log(`limpeza: ${String(e).slice(-400)}`);
      }
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M211 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
