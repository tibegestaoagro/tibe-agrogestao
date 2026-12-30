import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { isDeepStrictEqual } from "node:util";

exigirBancoLocal();

/**
 * M179: Módulo 39 (Empório), Documento Mestre, Entrega 6b, Task 2: o Resultado lê o retrato do fechamento econômico (C117).
 * Roda: `npm run test:m179`
 *
 * Seção 1: sem fechamento, `frozen` é [] e o quadro é o de sempre.
 * Seção 2: fechar e ler logo depois dá o mesmo quadro (tirando `frozen`), na loja e em Todas as lojas, com menos de 10 vendas.
 * Seção 3: mudar o custo direto no banco não mexe no quadro fechado; reabrir mostra o custo novo.
 * Seção 4: duas empresas (A fechada, B aberta), `resultadoPorLojaAction` e loja criada depois do fechamento.
 * Seção 5: retrato torto ou sem formato 1 cai na leitura viva.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M179: Módulo 39 (Empório), Entrega 6b, Task 2: o Resultado lê o retrato\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m179-${p}-${stamp}-${(seq += 1)}`;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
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

    const t = await prisma.tenant.create({
      data: { name: `M179 ${stamp}`, document: `M179${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M179" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M179" } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M179", company_id: empA.id } });
    const lojaA2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A2 M179", company_id: empA.id } });
    const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja B M179", company_id: empB.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: "Dona M179", email: `m179-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const ator = { id: owner.id as string, role: "OWNER" as const };
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    // ------------------------------------------------------------------ cenário: produto, preço, estoque, caixa e turno em A e B
    const cat = await db.productCategory.create({ data: scoped({ name: `M179 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M179 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M179 cliente ${stamp}` } });

    const prepararLoja = async (loja: { id: string }, numero: number) => {
      const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: pres.data.id, price: 10 });
      if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
      const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
      if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
      const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: numero } });
      await prisma.cashMovement.create({
        data: { tenant_id: t.id, establishment_id: loja.id, cash_register_id: caixa.id, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
      });
      await abrirTurnoDeTeste(db, ator, loja.id);
      return caixa;
    };
    const caixaA = await prepararLoja(lojaA, 1);
    const caixaB = await prepararLoja(lojaB, 1);

    const vender = async (loja: { id: string }, caixa: { id: string }, kg: number, dia: string) => {
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: caixa.id, customer_id: cliente.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: kg }],
        payments: [{ kind: "dinheiro", amount: kg * 10 }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const id = (r.data as Dado).id as string;
      await P.emporioSale.update({ where: { id }, data: { sold_at: em(dia) } });
      return id;
    };
    const SA1 = await vender(lojaA, caixaA, 20, "10");
    await vender(lojaA, caixaA, 10, "20");
    await vender(lojaB, caixaB, 15, "11");

    const semFrozen = (v: Dado) => {
      const { frozen, ...resto } = v;
      void frozen;
      return resto;
    };
    const ler = async (id: string) => {
      const r = await Res.resultadoDaLojaAction(db, ator, { establishment_id: id, month: mesPassado });
      if (!r.ok) throw new Error(`resultado: ${j(r)}`);
      return r.data as Dado;
    };

    // ------------------------------------------------------------------ seção 1
    console.log("Seção 1: sem fechamento, nada muda");
    const vivoA = await ler(lojaA.id);
    const vivoTodas = await ler("all");
    check("sem fechamento, frozen é [] na loja e em Todas as lojas", isDeepStrictEqual(vivoA.frozen, []) && isDeepStrictEqual(vivoTodas.frozen, []), j([vivoA.frozen, vivoTodas.frozen]));
    check("o quadro tem menos de 10 vendas e usa os últimos 30 dias", vivoA.sales_count < 10 && vivoA.break_even?.basis !== undefined, j(vivoA.break_even));

    // C39: Gestor de parte das lojas (A e B; a A2, também da empresa A, ele não alcança).
    const gestorRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "Gestor M179", email: `m179-gestor-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", emporio_role: "gestor", emporio_only: true },
    });
    for (const l of [lojaA, lojaB]) await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorRow.id, establishment_id: l.id } });
    const gestor = { id: gestorRow.id as string, role: "OPERADOR" as const };
    const frozenDoGestor = async () => {
      const r = await Res.resultadoPorLojaAction(db, gestor, { month: mesPassado });
      return r.ok ? (r.data as Dado).frozen : r;
    };
    const antesDoFecho = await frozenDoGestor();
    check("C39: resultadoPorLojaAction do Gestor, antes do fechamento, traz frozen []", isDeepStrictEqual(antesDoFecho, []), j(antesDoFecho));

    // ------------------------------------------------------------------ seção 2
    console.log("\nSeção 2: fechar e ler logo depois dá o mesmo quadro");
    const vivoB = await ler(lojaB.id);
    const vivoA2 = await ler(lojaA2.id);
    const fe = await Fech.fecharMesEconomicoAction(db, ator, { company_id: empA.id, month: mesPassado });
    if (!fe.ok) throw new Error(`fechar: ${j(fe)}`);
    const congA = await ler(lojaA.id);
    check("o quadro da Loja A depois de fechar é o mesmo (tirando frozen)", isDeepStrictEqual(semFrozen(congA), semFrozen(vivoA)), j(semFrozen(congA)).slice(0, 300));
    check("frozen da Loja A traz close_id, closed_at e closed_by", congA.frozen.length === 1 && congA.frozen[0].establishment_id === lojaA.id && congA.frozen[0].close_id === fe.data.id && congA.frozen[0].closed_at === fe.data.closed_at && congA.frozen[0].closed_by === "Dona M179", j(congA.frozen));
    const congA2 = await ler(lojaA2.id);
    check("a Loja A2 (sem vendas) também é igual e congelada", isDeepStrictEqual(semFrozen(congA2), semFrozen(vivoA2)) && congA2.frozen.length === 1, j(congA2.frozen));
    const congTodas = await ler("all");
    check("Todas as lojas depois de fechar é o mesmo quadro (tirando frozen)", isDeepStrictEqual(semFrozen(congTodas), semFrozen(vivoTodas)), j(semFrozen(congTodas)).slice(0, 300));
    check("o ponto de equilíbrio com menos de 10 vendas segue pelos últimos 30 dias", congTodas.break_even?.basis === "ultimos_30_dias" && isDeepStrictEqual(congTodas.break_even, vivoTodas.break_even), j(congTodas.break_even));

    // ------------------------------------------------------------------ seção 3
    console.log("\nSeção 3: mudar o custo no banco não mexe no mês fechado");
    await P.emporioSaleItem.updateMany({ where: { sale_id: SA1 }, data: { unit_cost: 9 } });
    const depoisDoCusto = await ler(lojaA.id);
    check("o quadro de novembro não muda com o custo mexido no banco", isDeepStrictEqual(depoisDoCusto, congA), `custo ${depoisDoCusto.cost} vs ${congA.cost}`);
    const reaberto = await Fech.reabrirMesFinanceiroAction(db, ator, { close_id: fe.data.id, reason: "M179 conferência" });
    if (!reaberto.ok) throw new Error(`reabrir: ${j(reaberto)}`);
    const aposReabrir = await ler(lojaA.id);
    check("reabrir e ler mostra o custo novo e frozen vazio", aposReabrir.cost > congA.cost && isDeepStrictEqual(aposReabrir.frozen, []), `custo ${aposReabrir.cost} vs ${congA.cost}`);
    await P.emporioSaleItem.updateMany({ where: { sale_id: SA1 }, data: { unit_cost: 4 } });

    // ------------------------------------------------------------------ seção 4
    console.log("\nSeção 4: duas empresas, resultadoPorLojaAction e loja nova");
    const feA = await Fech.fecharMesEconomicoAction(db, ator, { company_id: empA.id, month: mesPassado });
    if (!feA.ok) throw new Error(`fechar de novo: ${j(feA)}`);
    await P.emporioSaleItem.updateMany({ where: { sale_id: SA1 }, data: { unit_cost: 9 } });
    await P.emporioSaleItem.updateMany({ where: { sale: { establishment_id: lojaB.id } }, data: { unit_cost: 9 } });
    const todas = await ler("all");
    const linhaA = todas.stores.find((s: Dado) => s.establishment_id === lojaA.id);
    const linhaB = todas.stores.find((s: Dado) => s.establishment_id === lojaB.id);
    check("em Todas as lojas, a Loja A vem do retrato (custo antigo) e a B, viva (custo novo)", linhaA.margin === vivoA.margin && linhaB.margin < vivoB.margin, j([linhaA.margin, vivoA.margin, linhaB.margin, vivoB.margin]));
    check("frozen traz só as lojas de A, com close_id da empresa A", todas.frozen.length === 2 && todas.frozen.every((f: Dado) => f.close_id === feA.data.id && [lojaA.id, lojaA2.id].includes(f.establishment_id)) && !todas.frozen.some((f: Dado) => f.establishment_id === lojaB.id), j(todas.frozen));
    const bViva = await ler(lojaB.id);
    check("a Loja B sozinha segue viva, frozen vazio", bViva.margin === linhaB.margin && isDeepStrictEqual(bViva.frozen, []));
    const depoisDoFecho = await frozenDoGestor();
    check(
      "C39: depois do fechamento, frozen do Gestor traz só a loja fechada que ele alcança",
      isDeepStrictEqual(depoisDoFecho, [{ establishment_id: lojaA.id, close_id: feA.data.id, closed_at: feA.data.closed_at, closed_by: "Dona M179" }]),
      j(depoisDoFecho),
    );
    const porLoja = await Res.resultadoPorLojaAction(db, ator, { month: mesPassado, establishment_id: lojaA.id });
    check("resultadoPorLojaAction devolve para a Loja A o número do retrato", porLoja.ok && porLoja.data.lojas[0]?.margin === vivoA.margin && porLoja.data.lojas[0]?.result === vivoA.result, j(porLoja));
    const porLojaTodas = await Res.resultadoPorLojaAction(db, ator, { month: mesPassado });
    const pa = porLojaTodas.ok ? porLojaTodas.data.lojas.find((l: Dado) => l.establishment_id === lojaA.id) : null;
    check("resultadoPorLojaAction (todas) também traz o número do retrato para A", !!pa && pa.margin === vivoA.margin, j(porLojaTodas).slice(0, 300));

    const lojaNova = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Nova M179", company_id: empA.id } });
    const nova = await ler(lojaNova.id);
    check("uma loja criada depois do fechamento aparece viva (frozen vazio)", isDeepStrictEqual(nova.frozen, []) && nova.sales === 0, j(nova.frozen));
    const todasComNova = await ler("all");
    check("em Todas as lojas, a nova entra e não está em frozen", todasComNova.stores.some((s: Dado) => s.establishment_id === lojaNova.id) && !todasComNova.frozen.some((f: Dado) => f.establishment_id === lojaNova.id), j(todasComNova.frozen));

    // ------------------------------------------------------------------ seção 5
    console.log("\nSeção 5: retrato torto cai na leitura viva");
    const linhaFech = await P.emporioPeriodClose.findFirst({ where: { id: feA.data.id } });
    await P.emporioPeriodClose.update({ where: { id: feA.data.id }, data: { snapshot: { ...linhaFech.snapshot, formato: 2 } } });
    const semFormato = await ler(lojaA.id);
    check("sem formato 1, a Loja A sai viva (custo novo, frozen vazio)", semFormato.cost > congA.cost && isDeepStrictEqual(semFormato.frozen, []), `custo ${semFormato.cost}`);
    await P.emporioPeriodClose.update({ where: { id: feA.data.id }, data: { snapshot: { formato: 1, lojas: "torto" } } });
    const torto = await Res.resultadoDaLojaAction(db, ator, { establishment_id: lojaA.id, month: mesPassado });
    check("snapshot torto não lança e sai vivo", torto.ok && torto.data.frozen.length === 0, j(torto).slice(0, 200));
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
      console.log(`\n❌ M179: ${falhas} falha(s)`);
      process.exit(1);
    }
    console.log("\n✅ M179 completo");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
