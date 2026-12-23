import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M263: Módulo 39 (Empório), Q565: o conflito de gravação espera um tempo curto e sorteado antes de tentar de
 * novo, em até 8 tentativas, para toda action.
 * Roda: `npx tsx scripts/m263-emporio-vendas-simultaneas.test.ts`
 *
 * 1 cinco vendas ao mesmo tempo, seis vezes; 2 o que repete e o que não repete; 3 as formas em que o conflito chega.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const j = (x: unknown) => JSON.stringify(x);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

const stamp = Date.now();
const tenantIds: string[] = [];

console.log("M263: Módulo 39 (Empório), Q565: vendas ao mesmo tempo\n");

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { papelDeFixture } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction, isSerializableConflict } = await import("@/lib/financial");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const V = await import("@/lib/actions/emporio-vendas");
  const { carregarCatalogoDeVenda } = await import("@/app/(dashboard)/emporio/_components/catalogo-venda");

  try {
    const t = await prisma.tenant.create({
      data: { name: `M263 ${stamp}`, document: `M263${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 86_400_000) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M263 dono", email: `m263-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const owner = { id: u.id, role: "OWNER" as const, email: u.email };
    const db = prismaForTenant(t.id);
    const cliente = (await carregarCatalogoDeVenda(db, [])).consumidorFinal.id;
    const loja = await Cat.criarEstabelecimentoAction(db, owner, { name: "M263 Loja" });
    if (!loja.ok) throw new Error(`loja: ${j(loja)}`);
    const categoria = await db.productCategory.create({ data: scoped({ name: "M263 categoria" }) });
    const p = await Cat.criarProdutoEmporioAction(db, owner, { name: `M263 Ração ${stamp}`, category_id: categoria.id, base_unit: "quilograma" });
    if (!p.ok) throw new Error(`produto: ${j(p)}`);
    const pres = await Cat.criarApresentacaoAction(db, owner, p.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const preco = await Cat.definirPrecoAction(db, owner, { establishment_id: loja.data.id, presentation_id: pres.data.id, price: 10 });
    if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
    const imp = await Est.implantarEstoqueAction(db, owner, { establishment_id: loja.data.id, emporio_product_id: p.data.id, sealed: [], loose_qty: 100, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    await abrirTurnoDeTeste(db, owner, loja.data.id);

    let seq = 0;
    const vender = (cliente_db: typeof db, quantidade = 1) =>
      V.venderAction(cliente_db, owner, {
        operation_key: `m263-${stamp}-${(seq += 1)}`,
        establishment_id: loja.data.id,
        customer_id: cliente,
        items: [{ emporio_product_id: p.data.id, presentation_id: pres.data.id, quantity: quantidade }],
        payments: [{ kind: "dinheiro", amount: 10 * quantidade }],
      });
    const estoque = async () => {
      const r = await Est.saldoDaLojaAction(db, owner, loja.data.id);
      return r.ok ? (r.data.find((l) => l.emporio_product_id === p.data.id)?.total_qty ?? null) : null;
    };
    const contarTransacoes = () => {
      const contagem = { n: 0 };
      const proxy = new Proxy(db, {
        get: (alvo, chave) => {
          if (chave !== "$transaction") return Reflect.get(alvo, chave);
          return (...args: unknown[]) => {
            contagem.n += 1;
            return (alvo.$transaction as Dado)(...args);
          };
        },
      }) as typeof db;
      return { contagem, proxy };
    };

    console.log("1. Cinco vendas ao mesmo tempo, seis rodadas");
    const numeros: number[] = [];
    const recusas: string[] = [];
    for (let rodada = 0; rodada < 6; rodada += 1) {
      const lote = await Promise.allSettled([1, 2, 3, 4, 5].map(() => vender(db)));
      for (const r of lote) {
        if (r.status === "rejected") recusas.push((r.reason as { code?: string })?.code ?? String(r.reason));
        else if (!r.value.ok) recusas.push(j(r.value));
        else numeros.push(r.value.data.number as number);
      }
    }
    check("as 30 vendas gravam", numeros.length === 30, `${numeros.length} gravadas, recusas: ${j(recusas)}`);
    check("30 números diferentes", new Set(numeros).size === 30, j([...numeros].sort((a, b) => a - b)));
    check("o estoque baixou 30 vezes (100 para 70)", (await estoque()) === 70, String(await estoque()));

    console.log("\n2. O que repete e o que não repete");
    const semEstoque = contarTransacoes();
    const antes = await estoque();
    const faltou = await vender(semEstoque.proxy, 1000);
    check("venda sem estoque: recusada", !faltou.ok, j(faltou));
    check("venda sem estoque: a transação roda uma vez só", semEstoque.contagem.n === 1, String(semEstoque.contagem.n));
    check("venda sem estoque: o estoque não muda", (await estoque()) === antes);

    let chamadas = 0;
    const outro = new Error("outro erro");
    const pego = await runSerializableTenantTransaction(db, async () => {
      chamadas += 1;
      throw outro;
    }).catch((e: unknown) => e);
    check("outro erro: chamada uma vez só", chamadas === 1, String(chamadas));
    check("outro erro: sobe o próprio erro", pego === outro, String(pego));

    chamadas = 0;
    const conflito = Object.assign(new Error("conflito"), { code: "P2034" });
    const sorteio = Math.random;
    Math.random = () => 0.999;
    const inicio = Date.now();
    let devolvido: unknown;
    try {
      devolvido = await runSerializableTenantTransaction(db, async () => {
        chamadas += 1;
        throw conflito;
      }).catch((e: unknown) => e);
    } finally {
      Math.random = sorteio;
    }
    const levou = Date.now() - inicio;
    check("sempre em conflito: chamada 8 vezes", chamadas === 8, String(chamadas));
    check("sempre em conflito: devolve o conflito", devolvido === conflito, String(devolvido));
    // No sorteio máximo: 50 + 100 + 200 + 400 + 800 + 800 + 800 = 3150 ms.
    check("espera entre as tentativas (no máximo sorteado, perto de 3,2 s)", levou >= 3100 && levou < 6000, `${levou} ms`);

    console.log("\n3. As formas em que o conflito do banco chega");
    // No commit: cada transação lê o que a outra vai gravar, e as duas só confirmam depois das duas gravações.
    let chegaram = 0;
    let liberar: () => void = () => {};
    const ambas = new Promise<void>((r) => (liberar = r));
    const cruzada = (nome: string) =>
      runSerializableTenantTransaction(
        db,
        async (tx) => {
          await tx.productCategory.findMany({ select: { id: true } });
          await tx.productCategory.create({ data: scoped({ name: `M263 cruzada ${nome}` }) });
          if ((chegaram += 1) === 2) liberar();
          await ambas;
        },
        1,
      );
    const cruzadas = await Promise.allSettled([cruzada("a"), cruzada("b")]);
    const noCommit = cruzadas.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    check("conflito no commit: uma das duas cai", noCommit.length === 1, String(noCommit.length));
    check("conflito no commit: é reconhecido", noCommit.length === 1 && isSerializableConflict(noCommit[0]), j(noCommit[0]));

    // Em SQL cru (o caso do `$executeRaw` dentro da transação): o erro não vem como P2034.
    const linha = await db.emporioCounter.findFirstOrThrow({ where: { key: "venda" }, select: { id: true } });
    const emSqlCru = await runSerializableTenantTransaction(
      db,
      async (tx) => {
        await tx.emporioCounter.findFirst({ where: { id: linha.id } });
        await db.emporioCounter.update({ where: { id: linha.id }, data: { value: { increment: 0 } } });
        await tx.$executeRaw`UPDATE "EmporioCounter" SET "value" = "value" WHERE "id" = ${linha.id}`;
      },
      1,
    ).then(
      () => null,
      (e: unknown) => e,
    );
    check("conflito em SQL cru: acontece", emSqlCru !== null);
    check("conflito em SQL cru: é reconhecido", emSqlCru !== null && isSerializableConflict(emSqlCru), j(emSqlCru));
    check("erro comum não é conflito", !isSerializableConflict(outro));
  } finally {
    const modelos = [
      "emporioAuditLog", "cashMovement", "cashCount", "cashSession", "stockMovement", "emporioSalePayment", "emporioSaleItem", "emporioSale",
      "emporioCounter", "emporioSettings", "financialEntry", "presentationPrice", "productPresentation", "userEstablishment", "emporioProduct",
      "product", "cashRegister", "establishment", "bankAccount", "emporioCustomer", "contact", "productCategory", "user", "tenantProfile",
      "tenantFeature",
    ];
    for (const id of tenantIds) {
      for (const m of modelos) {
        try {
          await (prisma as Dado)[m]?.deleteMany({ where: { tenant_id: id } });
        } catch {
          // o tenant.delete abaixo acusa o que sobrar
        }
      }
      await prisma.tenant.delete({ where: { id } }).catch(() => undefined);
    }
    check("a limpeza não deixou tenant para trás", (await prisma.tenant.count({ where: { id: { in: tenantIds } } })) === 0);
    await prisma.$disconnect();
  }
}

main()
  .catch((e) => {
    console.error(e);
    falhas += 1;
  })
  .finally(() => {
    console.log(falhas === 0 ? "\nM263: tudo certo" : `\nM263: ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  });
