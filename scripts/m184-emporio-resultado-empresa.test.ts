import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M184: Módulo 39 (Empório), Documento Mestre, Entrega 7a, Task 4: o filtro Empresa na aba Resultado (C126).
 * Roda: `npm run test:m184`
 *
 * Seção 1: sem company_id o quadro é o de sempre; com a empresa A, soma só as lojas da A (vivo).
 * Seção 2: com um mês fechado da A, o filtro vale igual para loja congelada e viva (frozen só da A).
 * Seção 3: resultadoPorLojaAction também filtra.
 * Seção 4: recusas: loja específica (422), empresa de outra conta ou inexistente (404), quem vê só uma loja (403).
 * Seção 5: empresa arquivada.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M184: Módulo 39 (Empório), Entrega 7a, Task 4: filtro Empresa no Resultado\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m184-${p}-${stamp}-${(seq += 1)}`;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture, vincularTodas, virarGestor } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const V = await import("@/lib/actions/emporio-vendas");
  const Res = await import("@/lib/actions/emporio-resultado");
  const Fech = (await import("@/lib/actions/emporio-fechamentos")) as Dado;
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash("SenhaForte#2026", 4);
  const P = prisma as Dado;

  try {
    const atual = M.mesAtualEmBrasilia();
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const em = (dia: string) => new Date(`${mesPassado}-${dia}T15:00:00.000Z`);

    const criarTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M184 ${rotulo} ${stamp}`, document: `M184${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await criarTenant("a");
    const tOutra = await criarTenant("b");
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M184" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M184" } });
    const empOutraConta = await prisma.emporioCompany.create({ data: { tenant_id: tOutra.id, name: "De outra conta M184" } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M184", company_id: empA.id } });
    const lojaA2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A2 M184", company_id: empA.id } });
    const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja B M184", company_id: empB.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: "Dona M184", email: `m184-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const ator = { id: owner.id as string, role: "OWNER" as const };
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const cat = await db.productCategory.create({ data: scoped({ name: `M184 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M184 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M184 cliente ${stamp}` } });

    const prepararLoja = async (loja: { id: string }) => {
      const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: pres.data.id, price: 10 });
      if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
      const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
      if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
      const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
      await prisma.cashMovement.create({
        data: { tenant_id: t.id, establishment_id: loja.id, cash_register_id: caixa.id, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
      });
      await abrirTurnoDeTeste(db, ator, loja.id);
      return caixa;
    };
    const caixaA = await prepararLoja(lojaA);
    const caixaA2 = await prepararLoja(lojaA2);
    const caixaB = await prepararLoja(lojaB);
    const vender = async (loja: { id: string }, caixa: { id: string }, kg: number, dia: string) => {
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: caixa.id, customer_id: cliente.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: kg }],
        payments: [{ kind: "dinheiro", amount: kg * 10 }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      await P.emporioSale.update({ where: { id: (r.data as Dado).id }, data: { sold_at: em(dia) } });
    };
    await vender(lojaA, caixaA, 20, "10"); // 200
    await vender(lojaA2, caixaA2, 10, "12"); // 100
    await vender(lojaB, caixaB, 15, "11"); // 150

    const ler = async (id: string, company_id?: string) => {
      const r = await Res.resultadoDaLojaAction(db, ator, { establishment_id: id, month: mesPassado, ...(company_id !== undefined ? { company_id } : {}) } as Dado);
      return r as Dado;
    };
    const ids = (v: Dado) => (v.stores as Dado[]).map((s) => s.establishment_id).sort();
    const esperadoA = [lojaA.id, lojaA2.id].sort();

    // ------------------------------------------------------------------ seção 1
    console.log("Seção 1: sem company_id o de sempre; com a empresa A, só as lojas da A (vivo)");
    const semFiltro = await ler("all");
    check("sem company_id: as três lojas e 450 vendidos", semFiltro.ok && ids(semFiltro.data).length === 3 && semFiltro.data.sales === 450, j(semFiltro).slice(0, 200));
    const doA = await ler("all", empA.id);
    check("com company_id da A: só A e A2", doA.ok && j(ids(doA.data)) === j(esperadoA), j(doA).slice(0, 200));
    check("o quadro soma só A (300)", doA.ok && doA.data.sales === 300, `sales ${doA.data?.sales}`);
    const doB = await ler("all", empB.id);
    check("com company_id da B: só a B (150)", doB.ok && j(ids(doB.data)) === j([lojaB.id]) && doB.data.sales === 150, j(doB).slice(0, 200));
    const vazio = await ler("all", "");
    check("company_id vazio é o mesmo que sem", vazio.ok && vazio.data.sales === 450);

    // Crédito pago ao franqueado sem loja: chega à empresa pela conta bancária de onde saiu; sem conta, fica fora do filtro.
    const contaA = await P.bankAccount.create({ data: { tenant_id: t.id, name: `Conta A M184 ${stamp}`, company_id: empA.id } });
    const contaB = await P.bankAccount.create({ data: { tenant_id: t.id, name: `Conta B M184 ${stamp}`, company_id: empB.id } });
    const franqueado = await P.emporioFranchisee.create({ data: { tenant_id: t.id, name: `M184 franqueado ${stamp}`, phone: "(65) 99999-0000" } });
    const pagar = (valor: number, conta: string | null) =>
      P.emporioFranchiseePayment.create({
        data: { tenant_id: t.id, franchisee_id: franqueado.id, amount: valor, paid_at: em("15"), establishment_id: null, bank_account_id: conta, operation_key: chave("fr"), created_by_user_id: owner.id },
      });
    await pagar(30, contaA.id);
    await pagar(20, contaB.id);
    await pagar(7, null);
    const pagoDe = (v: Dado) => v.data.franchisee_credit.paid;
    const credTodas = await ler("all");
    check("sem company_id o crédito pago sem loja soma todos (30 + 20 + 7), como sempre", credTodas.ok && pagoDe(credTodas) === 57, String(credTodas.data?.franchisee_credit?.paid));
    const credA = await ler("all", empA.id);
    check("com a empresa A, só o pago por conta da A (30)", credA.ok && pagoDe(credA) === 30, String(credA.data?.franchisee_credit?.paid));
    const credB = await ler("all", empB.id);
    check("com a empresa B, só o pago por conta da B (20); sem conta fica fora do filtro", credB.ok && pagoDe(credB) === 20, String(credB.data?.franchisee_credit?.paid));

    // ------------------------------------------------------------------ seção 2
    console.log("\nSeção 2: mês fechado da A: o filtro vale para loja congelada e viva");
    const fe = await Fech.fecharMesEconomicoAction(db, ator, { company_id: empA.id, month: mesPassado });
    if (!fe.ok) throw new Error(`fechar: ${j(fe)}`);
    // A (congelada) não muda com o custo; B (viva) muda
    await P.emporioSaleItem.updateMany({ where: { sale: { establishment_id: lojaB.id } }, data: { unit_cost: 9 } });
    const congA = await ler("all", empA.id);
    check("empresa A fechada: só A e A2, 300 vendidos, frozen com as duas lojas da A", congA.ok && j(ids(congA.data)) === j(esperadoA) && congA.data.sales === 300 && congA.data.frozen.length === 2 && congA.data.frozen.every((f: Dado) => f.close_id === fe.data.id), j(congA.ok ? congA.data.frozen : congA).slice(0, 300));
    check("a margem da A bate com a de antes do fechamento (retrato)", congA.ok && congA.data.margin === doA.data.margin, `${congA.data?.margin} vs ${doA.data.margin}`);
    const vivaB = await ler("all", empB.id);
    check("empresa B (viva): só a B, sem frozen, margem com o custo novo", vivaB.ok && j(ids(vivaB.data)) === j([lojaB.id]) && vivaB.data.frozen.length === 0 && vivaB.data.margin < doB.data.margin, j(vivaB).slice(0, 200));
    const todasMisto = await ler("all");
    check("sem filtro, o quadro mistura congelada e viva como sempre", todasMisto.ok && ids(todasMisto.data).length === 3 && todasMisto.data.frozen.length === 2, j(todasMisto).slice(0, 200));

    // ------------------------------------------------------------------ seção 3
    console.log("\nSeção 3: resultadoPorLojaAction");
    const porLojaA = await Res.resultadoPorLojaAction(db, ator, { month: mesPassado, establishment_id: "all", company_id: empA.id } as Dado);
    check("por loja com company_id da A: só A e A2", porLojaA.ok && j(porLojaA.data.lojas.map((l: Dado) => l.establishment_id).sort()) === j(esperadoA), j(porLojaA).slice(0, 200));
    const porLojaSemId = await Res.resultadoPorLojaAction(db, ator, { month: mesPassado, company_id: empB.id } as Dado);
    check("por loja sem establishment_id e com company_id da B: só a B", porLojaSemId.ok && j(porLojaSemId.data.lojas.map((l: Dado) => l.establishment_id)) === j([lojaB.id]), j(porLojaSemId).slice(0, 200));
    const porLojaTodas = await Res.resultadoPorLojaAction(db, ator, { month: mesPassado });
    check("por loja sem company_id: as três", porLojaTodas.ok && porLojaTodas.data.lojas.length === 3);
    const porLojaEsp = await Res.resultadoPorLojaAction(db, ator, { month: mesPassado, establishment_id: lojaA.id, company_id: empA.id } as Dado);
    check("por loja com loja específica e company_id: 422 em company_id", !porLojaEsp.ok && porLojaEsp.status === 422, j(porLojaEsp));

    // ------------------------------------------------------------------ seção 4
    console.log("\nSeção 4: recusas");
    const espec = await ler(lojaA.id, empA.id);
    check("loja específica com company_id: 422 em company_id", !espec.ok && espec.status === 422 && espec.field === "company_id" && /[a-zçã]/i.test(espec.message), j(espec));
    const outraConta = await ler("all", empOutraConta.id);
    check("empresa de outra conta: 404 em company_id", !outraConta.ok && outraConta.status === 404 && outraConta.field === "company_id", j(outraConta));
    const inexistente = await ler("all", "nao-existe-m184");
    check("empresa inexistente: 404 em company_id", !inexistente.ok && inexistente.status === 404 && inexistente.field === "company_id", j(inexistente));

    const vinculado = await prisma.user.create({
      data: { tenant_id: t.id, name: "Gestor M184", email: `m184-ges-${stamp}@teste.local`, password_hash: hash, role: "ADMIN", ...papelDeFixture("ADMIN") },
    });
    const gestor = { id: vinculado.id as string, role: "ADMIN" as const };
    await virarGestor(prisma as Dado, gestor.id);
    await vincularTodas(prisma as Dado, t.id, [gestor.id], [lojaA.id]);
    const semFiltroGestor = await Res.resultadoDaLojaAction(db, gestor, { establishment_id: "all", month: mesPassado });
    const comFiltroGestor = await Res.resultadoDaLojaAction(db, gestor, { establishment_id: "all", month: mesPassado, company_id: empA.id } as Dado);
    check(
      "quem vê só uma loja recebe a mesma recusa de hoje (403 FORBIDDEN em establishment_id)",
      !semFiltroGestor.ok && !comFiltroGestor.ok && comFiltroGestor.status === 403 && j(comFiltroGestor) === j(semFiltroGestor),
      j([semFiltroGestor, comFiltroGestor]),
    );

    // ------------------------------------------------------------------ seção 5
    console.log("\nSeção 5: empresa arquivada");
    await P.emporioCompany.update({ where: { id: empB.id }, data: { archived_at: new Date() } });
    const arquivada = await ler("all", empB.id);
    check("empresa arquivada ainda filtra (as lojas não arquivadas dela)", arquivada.ok && j(ids(arquivada.data)) === j([lojaB.id]), j(arquivada).slice(0, 200));
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.emporioPeriodClose.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }
}

main()
  .then(() => {
    if (falhas > 0) {
      console.log(`\n❌ M184: ${falhas} falha(s)`);
      process.exit(1);
    }
    console.log("\n✅ M184 completo");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
