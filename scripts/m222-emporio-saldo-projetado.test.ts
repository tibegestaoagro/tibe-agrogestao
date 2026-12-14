import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M222: Módulo 39 (Empório), Onda A (Q480): saldo projetado no extrato.
 * Roda: `npm run test:m222`
 *
 * Direto nas actions (`lerExtratoAction`, `lerExtratoConsolidadoAction`) e na função pura `comSaldoCorrido`.
 *
 * Seção 1: a função pura.
 * Seção 2: período que passa de hoje: `projected` com o movimento e depois o cartão, saldo corrido a partir do fechamento.
 * Seção 3: período que termina hoje: só a linha `depois`, e o último saldo bate com `balance_with_scheduled`.
 * Seção 4: período que termina ontem: `projected` vazio.
 * Seção 5: o saldo de cada linha não muda com o filtro da conferência.
 * Seção 6: gaveta: sem projeção, mas com saldo corrido.
 * Seção 7: o consolidado.
 * Seção 8: isolamento.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📈 M222: Módulo 39 (Empório), Onda A: saldo projetado\n");

const DIA = 86_400_000;
const HORA = 3_600_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const F = await import("@/lib/actions/emporio-financeiro");
  const { comSaldoCorrido } = await import("@/lib/emporio/saldo-projetado");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");

  const diaIso = (d: Date) => d.toISOString().slice(0, 10);
  const somar = (d: Date, n: number) => new Date(d.getTime() + n * DIA);

  async function novoTenant(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M222 ${rotulo} ${stamp}`, document: `M222${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M222 ${rotulo} ${stamp}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja M222 ${rotulo} ${stamp}`, company_id: empresa.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: `M222 ${rotulo}`, email: `m222-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Conta M222 ${rotulo}`, bank: "Banco M222" } });
    return { t, db, loja, owner, conta, ator: { id: owner.id as string, role: "OWNER" as const } };
  }

  async function parcela(A: Dado, valor: number, on: Date, numero: number) {
    const v = await prisma.emporioSale.create({
      data: { tenant_id: A.t.id, establishment_id: A.loja.id, operation_key: `m222-${stamp}-${numero}`, number: numero, sold_at: new Date(), net_amount: valor },
    });
    const p = await prisma.emporioSalePayment.create({ data: { tenant_id: A.t.id, sale_id: v.id, kind: "credito_vista", amount: valor, bank_account_id: A.conta.id } });
    return prisma.cardReceivable.create({
      data: {
        tenant_id: A.t.id, sale_id: v.id, sale_payment_id: p.id, establishment_id: A.loja.id, bank_account_id: A.conta.id, installment: 1, installments: 1,
        gross_amount: valor, net_amount: valor, expected_on: on, effective_on: on, effective_net: valor,
      },
    });
  }

  try {
    console.log("Seção 1: a função pura");
    const puro = comSaldoCorrido(100, [
      { direction: "entrada" as const, amount: 50 },
      { direction: "saida" as const, amount: 30 },
    ]);
    check("running_balance 150 e 120, fechamento 120", puro.linhas[0].running_balance === 150 && puro.linhas[1].running_balance === 120 && puro.fechamento === 120, j(puro));

    const A = await novoTenant("a");
    const B = await novoTenant("b");
    const hoje = hojeEmBrasilia();
    const dHoje = new Date(`${diaIso(hoje)}T00:00:00Z`);
    const meioDia = (n: number) => new Date(hoje.getTime() + n * DIA + 15 * HORA);
    const mov = (X: Dado, dir: "entrada" | "saida", valor: number, quando: Date, extra: Dado = {}) =>
      prisma.cashMovement.create({
        data: { tenant_id: X.t.id, bank_account_id: X.conta.id, direction: dir, origin: "implantacao", amount: valor, occurred_at: quando, ...extra },
      });
    const lerExtrato = async (X: Dado, de: Date, ate: Date, extra: Dado = {}, lugar?: Dado) => {
      const r = await F.lerExtratoAction(X.db, X.ator, { lugar: lugar ?? { kind: "conta", id: X.conta.id }, de, ate, ...extra });
      if (!r.ok) throw new Error(`extrato: ${j(r)}`);
      return r.data as Dado;
    };

    // Saldo inicial de R$ 1.000,00 (fora do período de 5 dias), mais um par carimbado/sem carimbo que se anula.
    await mov(A, "entrada", 1000, meioDia(-30));
    await mov(A, "entrada", 50, meioDia(-3), { reconciled_at: new Date(), reconciled_by_user_id: A.owner.id });
    await mov(A, "saida", 50, meioDia(-2));
    await mov(A, "saida", 200, meioDia(3));
    await parcela(A, 80, somar(hoje, 3), 1);
    // A gaveta da loja: R$ 300,00 já acontecidos.
    await prisma.cashMovement.create({
      data: { tenant_id: A.t.id, establishment_id: A.loja.id, direction: "entrada", origin: "implantacao", amount: 300, occurred_at: meioDia(-2) },
    });

    console.log("Seção 2: período que passa de hoje");
    const longo = await lerExtrato(A, somar(dHoje, -5), somar(dHoje, 15));
    const pj = longo.projected as Dado[];
    check(
      "projected: o movimento (800) e depois o cartão (880)",
      pj.length === 2 && pj[0].kind === "movimento" && pj[0].running_balance === 800 && pj[1].kind === "cartao" && pj[1].running_balance === 880 && pj[1].amount === 80 && pj[1].count === 1,
      j(pj),
    );
    check("o último saldo é o balance_with_scheduled (880)", pj[pj.length - 1].running_balance === longo.balance_with_scheduled && longo.balance_with_scheduled === 880, `${longo.balance_with_scheduled}`);
    check("scheduled e scheduled_card seguem como eram", longo.scheduled.length === 1 && longo.scheduled_card.length === 1 && longo.scheduled_card[0].amount === 80, j([longo.scheduled, longo.scheduled_card]));

    console.log("Seção 3: período que termina hoje");
    const ateHoje = await lerExtrato(A, somar(dHoje, -5), dHoje);
    const ph = ateHoje.projected as Dado[];
    check(
      "projected tem só o depois: 2 agendados, -120, após hoje, saldo 880",
      ph.length === 1 && ph[0].kind === "depois" && ph[0].count === 2 && ph[0].amount === -120 && ph[0].after === diaIso(dHoje) && ph[0].running_balance === 880,
      j(ph),
    );
    check("o último saldo bate com balance_with_scheduled (880)", ateHoje.balance_with_scheduled === 880 && ateHoje.closing_balance === 1000, `${ateHoje.balance_with_scheduled} / ${ateHoje.closing_balance}`);

    console.log("Seção 4: período que termina ontem");
    const ateOntem = await lerExtrato(A, somar(dHoje, -5), somar(dHoje, -1));
    check("projected vazio", (ateOntem.projected as Dado[]).length === 0, j(ateOntem.projected));

    console.log("Seção 5: o saldo de cada linha não muda com o filtro");
    const todas = (ateHoje.lines as Dado[]).filter((l) => l.description !== undefined);
    const filtrado = await lerExtrato(A, somar(dHoje, -5), dHoje, { apenas_sem_carimbo: true });
    const porOrigem = await lerExtrato(A, somar(dHoje, -5), dHoje, { origem_carimbo: "sem" });
    const saidaSemFiltro = todas.find((l) => l.direction === "saida" && l.amount === 50);
    check("sem filtro: as duas linhas têm saldo (1050 e 1000)", todas.length === 2 && todas[0].running_balance === 1050 && todas[1].running_balance === 1000, j(todas.map((l) => l.running_balance)));
    check(
      "apenas_sem_carimbo: sobra a saída, com o mesmo saldo (1000, e não 950)",
      filtrado.lines.length === 1 && filtrado.lines[0].id === saidaSemFiltro.id && filtrado.lines[0].running_balance === saidaSemFiltro.running_balance,
      j(filtrado.lines.map((l: Dado) => l.running_balance)),
    );
    check("origem_carimbo=sem: o mesmo", porOrigem.lines.length === 1 && porOrigem.lines[0].running_balance === 1000, j(porOrigem.lines.map((l: Dado) => l.running_balance)));

    console.log("Seção 6: gaveta");
    const gaveta = await lerExtrato(A, somar(dHoje, -5), dHoje, {}, { kind: "gaveta", id: A.loja.id });
    check("projected vazio e linhas com saldo", (gaveta.projected as Dado[]).length === 0 && gaveta.lines.length === 1 && gaveta.lines[0].running_balance === 300, j([gaveta.projected, gaveta.lines.map((l: Dado) => l.running_balance)]));

    console.log("Seção 7: o consolidado");
    const lugares = [{ kind: "conta" as const, id: A.conta.id }, { kind: "gaveta" as const, id: A.loja.id }];
    const consolidar = async (de: Date, ate: Date) => {
      const r = await F.lerExtratoConsolidadoAction(A.db, A.ator, { lugares, de, ate });
      if (!r.ok) throw new Error(`consolidado: ${j(r)}`);
      return r.data as Dado;
    };
    const cHoje = await consolidar(somar(dHoje, -5), dHoje);
    const cp = cHoje.projected as Dado[];
    check("balance_with_scheduled = closing_balance - 120 (1180)", cHoje.closing_balance === 1300 && cHoje.balance_with_scheduled === 1180, `${cHoje.closing_balance} / ${cHoje.balance_with_scheduled}`);
    check("a última linha de projected tem esse saldo, e é o depois", cp.length === 1 && cp[0].kind === "depois" && cp[0].running_balance === 1180 && cp[0].amount === -120, j(cp));
    const cLongo = await consolidar(somar(dHoje, -5), somar(dHoje, 15));
    const cl = cLongo.projected as Dado[];
    check(
      "período longo: movimento com lugar (1100) e cartão com lugar (1180)",
      cl.length === 2 && cl[0].kind === "movimento" && cl[0].line.place.kind === "conta" && cl[0].running_balance === 1100 && cl[1].kind === "cartao" && cl[1].place.id === A.conta.id && cl[1].running_balance === 1180 && cLongo.balance_with_scheduled === 1180,
      j(cl),
    );
    const cOntem = await consolidar(somar(dHoje, -5), somar(dHoje, -1));
    check("período que termina ontem: null e projected vazio", cOntem.balance_with_scheduled === null && (cOntem.projected as Dado[]).length === 0, j([cOntem.balance_with_scheduled, cOntem.projected]));

    console.log("Seção 8: isolamento");
    const r = await F.lerExtratoAction(B.db, B.ator, { lugar: { kind: "conta", id: A.conta.id }, de: somar(dHoje, -5), ate: dHoje });
    check("o tenant B pedindo a conta do A recebe 404", !r.ok && r.status === 404, j(r));
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M222 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
