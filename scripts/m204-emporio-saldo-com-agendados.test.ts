import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M204: Módulo 39 (Empório), ajustes do financeiro, Onda 3, Task 3: saldo com agendados (C171).
 * Roda: `npm run test:m204`
 *
 * Direto nas actions (`lerPosicoes`, `lerExtratoAction`, `agendadosDasContas`), com `agora` passado para virar o dia.
 *
 * Seção 1: a regra do plano (saída de amanhã de R$ 100, parcela de cartão de depois de amanhã de R$ 50, parcela cancelada).
 * Seção 2: virar o dia (agora + 1): os R$ 100 entram no saldo e o "com agendados" não muda.
 * Seção 3: entrada agendada soma; gaveta e gerência com null.
 * Seção 4: o extrato da conta (mesmo número da posição, período que termina hoje, scheduled_card por dia dentro do período).
 * Seção 5: a parcela de HOJE não entra nas duas somas nem falta nas duas.
 * Seção 6: isolamento entre tenants.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📅 M204: Módulo 39 (Empório), Onda 3: saldo com agendados\n");

const DIA = 86_400_000;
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
  const Cx = await import("@/lib/actions/emporio-caixa");
  const F = await import("@/lib/actions/emporio-financeiro");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");

  const diaIso = (d: Date) => d.toISOString().slice(0, 10);
  const somar = (d: Date, n: number) => new Date(d.getTime() + n * DIA);

  async function novoTenant(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M204 ${rotulo} ${stamp}`, document: `M204${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M204 ${rotulo} ${stamp}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja M204 ${rotulo} ${stamp}`, company_id: empresa.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: `M204 ${rotulo}`, email: `m204-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Conta M204 ${rotulo}`, bank: "Banco M204" } });
    return { t, db, loja, owner, conta, ator: { id: owner.id as string, role: "OWNER" as const } };
  }

  async function parcela(A: Dado, valor: number, on: Date, extra: { canceled?: boolean; numero: number }) {
    const v = await prisma.emporioSale.create({
      data: { tenant_id: A.t.id, establishment_id: A.loja.id, operation_key: `m204-${stamp}-${extra.numero}`, number: extra.numero, sold_at: new Date(), net_amount: valor },
    });
    const p = await prisma.emporioSalePayment.create({ data: { tenant_id: A.t.id, sale_id: v.id, kind: "credito_vista", amount: valor, bank_account_id: A.conta.id } });
    return prisma.cardReceivable.create({
      data: {
        tenant_id: A.t.id, sale_id: v.id, sale_payment_id: p.id, establishment_id: A.loja.id, bank_account_id: A.conta.id, installment: 1, installments: 1,
        gross_amount: valor, net_amount: valor, expected_on: on, effective_on: on, effective_net: valor, canceled_at: extra.canceled ? new Date() : null,
      },
    });
  }

  try {
    const A = await novoTenant("a");
    const B = await novoTenant("b");
    const hoje = hojeEmBrasilia();
    const mov = (X: Dado, dir: "entrada" | "saida", valor: number, quando: Date) =>
      prisma.cashMovement.create({
        data: { tenant_id: X.t.id, bank_account_id: X.conta.id, direction: dir, origin: "implantacao", amount: valor, occurred_at: quando },
      });
    const pos = async (X: Dado, agora?: Date) => {
      const l = await F.lerPosicoes(X.db, { comContas: true, agora });
      return l as Dado[];
    };
    const daConta = async (X: Dado, agora?: Date) => (await pos(X, agora)).find((p) => p.kind === "conta" && p.id === X.conta.id);

    console.log("Seção 1: saída de amanhã (100), parcela de depois de amanhã (50), parcela cancelada");
    await mov(A, "entrada", 1000, new Date(Date.now() - 2 * DIA));
    const p0 = await daConta(A);
    check("sem agendado: com agendados igual ao saldo", p0.balance === 1000 && p0.balance_with_scheduled === 1000, j(p0));
    await mov(A, "saida", 100, new Date(Date.now() + DIA));
    await parcela(A, 50, somar(hoje, 2), { numero: 1 });
    await parcela(A, 70, somar(hoje, 3), { canceled: true, numero: 2 });
    const p1 = await daConta(A);
    check("o saldo de hoje fica igual", p1.balance === 1000, j(p1));
    check("com agendados = saldo - 100 + 50", p1.balance_with_scheduled === 950, j(p1));
    const ag = await Cx.agendadosDasContas(A.db);
    check("agendadosDasContas: -100 + 50 = -5000 centavos", ag.get(A.conta.id) === -5000, j([...ag]));

    console.log("Seção 2: virar o dia (agora + 1)");
    const amanha = new Date(Date.now() + DIA);
    const p2 = await daConta(A, amanha);
    check("os R$ 100 entram no saldo (900)", p2.balance === 900, j(p2));
    check("o com agendados não muda (950)", p2.balance_with_scheduled === 950, j(p2));

    console.log("Seção 3: entrada agendada soma; gaveta e gerência com null");
    await mov(A, "entrada", 25, new Date(Date.now() + 2 * DIA));
    const p3 = await daConta(A);
    check("entrada agendada soma (975)", p3.balance_with_scheduled === 975 && p3.balance === 1000, j(p3));
    const todas = await pos(A);
    const gav = todas.find((p) => p.kind === "gaveta");
    const ger = todas.find((p) => p.kind === "gerencia");
    check("gaveta e gerência: balance_with_scheduled null", gav?.balance_with_scheduled === null && ger?.balance_with_scheduled === null, j([gav, ger]));

    console.log("Seção 4: o extrato da conta");
    const dHoje = new Date(`${diaIso(hoje)}T00:00:00Z`);
    const lerExtrato = async (X: Dado, de: Date, ate: Date, lugar?: Dado) => {
      const r = await F.lerExtratoAction(X.db, X.ator, { lugar: lugar ?? { kind: "conta", id: X.conta.id }, de, ate });
      if (!r.ok) throw new Error(`extrato: ${j(r)}`);
      return r.data as Dado;
    };
    const exHoje = await lerExtrato(A, somar(dHoje, -3), dHoje);
    check("período que termina hoje: mesmo com agendados da posição", exHoje.balance_with_scheduled === p3.balance_with_scheduled, `${exHoje.balance_with_scheduled} x ${p3.balance_with_scheduled}`);
    check("período que termina hoje: scheduled_card vazio", exHoje.scheduled_card.length === 0, j(exHoje.scheduled_card));
    check("o fechamento do extrato segue sendo o saldo de hoje", exHoje.closing_balance === p3.balance, `${exHoje.closing_balance}`);
    await parcela(A, 30, somar(hoje, 2), { numero: 3 });
    const exFut = await lerExtrato(A, dHoje, somar(dHoje, 5));
    const sc = exFut.scheduled_card as Dado[];
    check(
      "scheduled_card agrupa por dia: hoje+2 com 2 parcelas e 80",
      sc.length === 1 && sc[0].date === diaIso(somar(hoje, 2)) && sc[0].count === 2 && sc[0].amount === 80,
      j(sc),
    );
    check("a parcela cancelada (hoje+3) não aparece", !sc.some((s) => s.date === diaIso(somar(hoje, 3))), j(sc));
    check("com agendados do extrato é o da posição mais a nova parcela (1005)", exFut.balance_with_scheduled === 1005, `${exFut.balance_with_scheduled}`);
    const exCurto = await lerExtrato(A, dHoje, somar(dHoje, 1));
    check("período curto (até amanhã): sem parcela, mas com agendados inteiro", exCurto.scheduled_card.length === 0 && exCurto.balance_with_scheduled === 1005, j([exCurto.scheduled_card, exCurto.balance_with_scheduled]));
    const exGaveta = await lerExtrato(A, somar(dHoje, -3), dHoje, { kind: "gaveta", id: A.loja.id });
    check("extrato da gaveta: null e vazio", exGaveta.balance_with_scheduled === null && exGaveta.scheduled_card.length === 0, j([exGaveta.balance_with_scheduled, exGaveta.scheduled_card]));

    console.log("Seção 5: a parcela de hoje entra uma vez só (no saldo, não nos agendados)");
    const antesSaldo = (await daConta(A)).balance;
    const antesCom = (await daConta(A)).balance_with_scheduled;
    await parcela(A, 40, hoje, { numero: 4 });
    const p5 = await daConta(A);
    check("o saldo ganha os 40", p5.balance === antesSaldo + 40, j(p5));
    check("o com agendados ganha os 40 uma vez só", p5.balance_with_scheduled === antesCom + 40, j(p5));

    console.log("Seção 6: isolamento");
    const agB = await Cx.agendadosDasContas(B.db);
    check("o tenant B não vê os agendados do A", agB.size === 0, j([...agB]));
    const pB = await pos(B);
    check("as posições do B não trazem a conta do A", !pB.some((p) => p.id === A.conta.id), j(pB.map((p) => p.id)));
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M204 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
