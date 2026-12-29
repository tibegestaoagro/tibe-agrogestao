import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { papelDeFixture } from "./_emporio-papel";
import { AsyncLocalStorage } from "node:async_hooks";

exigirBancoLocal();
(globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = AsyncLocalStorage;

/**
 * Módulo 39 (Meu Empório), Q623: a troca nunca é recusada por falta de dinheiro na gaveta,
 * e a resposta diz em `cash_shortfall` quanto da diferença devolvida a gaveta não cobria.
 * Roda: `npx tsx scripts/m281-emporio-troca-sem-saldo.test.ts`
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const DIA = 86_400_000;
const j = (x: unknown) => JSON.stringify(x);

let falhas = 0;
let total = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  total += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

async function limparTenant(tenantId: string) {
  const { prisma } = await import("@/lib/prisma");
  const cru = prisma as Dado;
  const por = { where: { tenant_id: tenantId } };
  await cru.emporioSale.updateMany({ ...por, data: { exchange_return_id: null } }).catch(() => undefined);
  for (const m of ["cashMovement", "cashCount", "cashHandover"]) {
    await cru[m].deleteMany(por).catch((e: unknown) => console.log(`  (teardown ${m}: ${e instanceof Error ? e.message.slice(0, 100) : e})`));
  }
  await prisma.tenant.delete({ where: { id: tenantId } }).catch((e: unknown) => console.log(`  (teardown: ${e instanceof Error ? e.message.slice(0, 100) : e})`));
}

async function main() {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  // As vendas entram primeiro de propósito: é a ordem de carga que um ciclo com o caixa quebraria.
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const T: Dado = await import("@/lib/actions/emporio-turno");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");

  console.log("🧾 M281: Módulo 39 (Meu Empório), troca sem dinheiro na gaveta (Q623)\n");

  const stamp = Date.now();
  const tenants: string[] = [];
  const novaConta = async (rotulo: string) => {
    const t = await prisma.tenant.create({
      data: { name: `M281${rotulo} ${stamp}`, document: `M281${rotulo}${stamp}`.slice(0, 5) + String(stamp).slice(-9), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenants.push(t.id);
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: `M281 dono ${rotulo}`, email: `m281-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    return { dono: { id: u.id, role: "OWNER" as const }, db: prismaForTenant(t.id) as Dado };
  };

  try {
    const { dono, db } = await novaConta("a");
    const cat = await db.productCategory.create({ data: scoped({ name: "M281 categoria" }) });
    const conta = (await X.criarContaAction(db, dono, { name: `M281 Conta ${stamp}`, bank: "B" })).data.id as string;
    const cliente = await db.emporioCustomer.create({ data: scoped({ name: "M281 Cliente" }) });

    // Cada caso tem a própria loja: a gaveta começa só com o saldo inicial pedido (a venda original é em PIX).
    const cenario = async (rotulo: string, gaveta: number) => {
      const lj = await C.criarEstabelecimentoAction(db, dono, { name: `M281 Loja ${rotulo}`, kind: "ponto_venda" });
      if (!lj.ok) throw new Error(`loja: ${j(lj)}`);
      const loja = lj.data;
      if (gaveta > 0) {
        const s = await X.saldoInicialCaixaAction(db, dono, { establishment_id: loja.id, amount: gaveta });
        if (!s.ok) throw new Error(`saldo inicial: ${j(s)}`);
      }
      const turno = await abrirTurnoDeTeste(db, dono, loja.id);
      const produto = async (nome: string, preco: number) => {
        const p = (await C.criarProdutoEmporioAction(db, dono, { name: `M281 ${rotulo} ${nome} ${stamp}`, category_id: cat.id, base_unit: "saca", content_qty: 20, content_unit: "quilograma" })).data;
        const ap = p.presentations[0].id as string;
        await C.definirPrecoAction(db, dono, { establishment_id: loja.id, presentation_id: ap, price: preco });
        await E.implantarEstoqueAction(db, dono, { establishment_id: loja.id, emporio_product_id: p.id, sealed: [], loose_qty: 100, unit_cost: 1 });
        return { emporio_product_id: p.id as string, presentation_id: ap, quantity: 1 };
      };
      const caro = await produto("caro", 100);
      const meio = await produto("meio", 50);
      const maior = await produto("maior", 130);
      const rv = await V.venderAction(db, dono, {
        operation_key: `m281-${rotulo}-venda-${stamp}`, establishment_id: loja.id, customer_id: cliente.id, cash_register_id: turno.cash_register_id,
        items: [{ ...caro, quantity: 2 }], payments: [{ kind: "pix", amount: 200, bank_account_id: conta }],
      });
      if (!rv.ok) throw new Error(`venda ${rotulo}: ${j(rv)}`);
      const corpo = (novo: Dado, pagamentos: Dado[], vez = "") => ({
        operation_key: `m281-${rotulo}-troca${vez}-${stamp}`,
        items_devolvidos: [{ sale_item_id: rv.data.items[0].id, quantity: 1 }],
        cash_register_id: turno.cash_register_id,
        venda: { customer_id: cliente.id, establishment_id: loja.id, items: [novo], payments: pagamentos },
      });
      const saidas = async () =>
        (await db.cashMovement.findMany({ where: { cash_register_id: turno.cash_register_id, direction: "saida", origin: "devolucao" } })) as Dado[];
      return { lojaId: loja.id as string, vendaId: rv.data.id as string, turno, meio, maior, corpo, saidas };
    };

    const semFalta = (r: Dado) => r.ok && r.data.cash_shortfall === null;

    console.log("1. gaveta com 100, diferença de 50");
    const a = await cenario("a", 100);
    const ra = await V.trocarAction(db, dono, a.vendaId, a.corpo(a.meio, []));
    check("a troca passa e cash_shortfall é nulo", semFalta(ra), j(ra.ok ? ra.data.cash_shortfall : ra));

    console.log("2. gaveta com 30, diferença de 50");
    const b = await cenario("b", 30);
    const rb = await V.trocarAction(db, dono, b.vendaId, b.corpo(b.meio, []));
    check("a troca passa e cash_shortfall é 20", rb.ok && rb.data.cash_shortfall === 20, j(rb.ok ? rb.data.cash_shortfall : rb));
    const sb = await b.saidas();
    check("a saída de 50 existe no caixa", sb.length === 1 && Number(sb[0].amount) === 50, j(sb.map((m) => Number(m.amount))));

    console.log("3. a mesma operation_key de novo");
    const rb2 = await V.trocarAction(db, dono, b.vendaId, b.corpo(b.meio, []));
    check("replayed verdadeiro", rb2.ok && rb2.data.replayed === true, j(rb2));
    check("cash_shortfall nulo na repetida", semFalta(rb2), j(rb2.ok ? rb2.data.cash_shortfall : rb2));
    check("uma saída só no caixa", (await b.saidas()).length === 1);

    console.log("4. gaveta vazia, diferença de 50");
    const c = await cenario("c", 0);
    const rc = await V.trocarAction(db, dono, c.vendaId, c.corpo(c.meio, []));
    check("a troca passa e cash_shortfall é 50", rc.ok && rc.data.cash_shortfall === 50, j(rc.ok ? rc.data.cash_shortfall : rc));
    const rc2 = await V.trocarAction(db, dono, c.vendaId, c.corpo(c.meio, [], "2"));
    check("com a gaveta já em -50, a segunda troca diz só a falta dela", rc2.ok && rc2.data.cash_shortfall === 50, j(rc2.ok ? rc2.data.cash_shortfall : rc2));

    console.log("5. venda nova maior que o devolvido");
    const d = await cenario("d", 0);
    const rd = await V.trocarAction(db, dono, d.vendaId, d.corpo(d.maior, [{ kind: "dinheiro", amount: 30 }]));
    check("a troca passa e cash_shortfall é nulo", semFalta(rd), j(rd.ok ? rd.data.cash_shortfall : rd));
    check("nenhuma saída de diferença no caixa", (await d.saidas()).length === 0);

    console.log("6. outra conta");
    const outra = await novaConta("b");
    const e = await cenario("e", 0);
    const re = await V.trocarAction(outra.db, outra.dono, e.vendaId, e.corpo(e.meio, []));
    check("a venda do primeiro não é encontrada pela outra conta", !re.ok && re.code === "NOT_FOUND" && re.status === 404, j(re));
    check("e nada saiu do caixa", (await e.saidas()).length === 0);

    console.log("7. loja com dois caixas: o da troca vazio, o outro com 200");
    const f = await cenario("f", 0);
    const segundo = await T.criarCaixaAction(db, dono, { establishment_id: f.lojaId });
    if (!segundo.ok) throw new Error(`segundo caixa: ${j(segundo)}`);
    const troco = await X.saldoInicialCaixaAction(db, dono, { cash_register_id: segundo.data.id, amount: 200 });
    if (!troco.ok) throw new Error(`saldo do segundo caixa: ${j(troco)}`);
    const rf = await V.trocarAction(db, dono, f.vendaId, f.corpo(f.meio, []));
    check("a falta é a do caixa da troca, não a da loja", rf.ok && rf.data.cash_shortfall === 50, j(rf.ok ? rf.data.cash_shortfall : rf));
  } finally {
    for (const id of tenants) await limparTenant(id);
  }

  await prisma.$disconnect();
  console.log(`\nChecagens: ${total}`);
  console.log(falhas === 0 ? "\n✅ M281 (Módulo 39, troca sem dinheiro na gaveta): passou." : `\n❌ M281 (Módulo 39, troca sem dinheiro na gaveta): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
