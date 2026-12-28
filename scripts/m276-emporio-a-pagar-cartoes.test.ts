import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M276: Módulo 39 (Empório), ajustes de 28/12: os cartões do A pagar somam o mesmo filtro da lista (Q592, Q594, Q595).
 * Roda: `npm run test:m276`
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔎 M276: Empório, A pagar: cartões com o filtro da lista\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Cc = (await import("@/lib/actions/emporio-centros-de-custo")) as Dado;
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const { empresaDeTeste } = await import("./_emporio-empresa-de-teste");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const rotaPagar = await import("@/app/api/v1/emporio/payables/summary/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    const t = await prisma.tenant.create({
      data: { name: `M276 ${stamp}`, document: `M276${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empresa = await empresaDeTeste(t.id);
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({ data: { tenant_id: t.id, name: "M276 own", email: `m276-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: j({ email: owner.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const loja = await P.establishment.create({ data: { tenant_id: t.id, name: "Loja M276", company_id: empresa } });
    const cr = await Cx.criarContaAction(db, ator, { name: `Conta M276 ${stamp}`, bank: "Banco M276", company_id: empresa });
    if (!cr.ok) throw new Error(`conta: ${j(cr)}`);
    const conta = cr.data.id as string;
    await P.bankAccount.update({ where: { id: conta }, data: { company_id: empresa } });
    const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: conta, amount: 20000 });
    if (!sb.ok) throw new Error(`saldo: ${j(sb)}`);

    const raiz = (await P.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const centro = async (name: string) => {
      const r = await Cc.criarCentroAction(db, ator, { name, parent_id: raiz });
      if (!r.ok) throw new Error(`centro: ${j(r)}`);
      return r.data.id as string;
    };
    const s1 = await centro("M276 S1");
    const s2 = await centro("M276 S2");
    const fornecedor = (nome: string) => P.emporioSupplier.create({ data: { tenant_id: t.id, name: nome, kind: "externo" } });
    const alfa = await fornecedor("Fornecedor Alfa");
    const beta = await fornecedor("Fornecedor Beta");

    const hoje = hojeEmBrasilia() as Date;
    const dia = (n: number) => new Date(hoje.getTime() + n * DIA);
    const iso = (n: number) => dia(n).toISOString().slice(0, 10);
    let seq = 0;
    const avulsa = async (valor: number, forn: Dado, sub: string, venc: number) => {
      const r = await Dp.criarContaAvulsaAction(db, ator, {
        establishment_id: loja.id, description: `Conta ${++seq}`, amount: valor, due_date: dia(venc),
        status: "pending", cost_center_id: sub, emporio_supplier_id: forn.id,
      });
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    await avulsa(100, alfa, s1, -1);
    await avulsa(200, alfa, s2, 0);
    await avulsa(400, beta, s1, 10);
    await avulsa(800, alfa, s1, -40);
    const p5 = await avulsa(50, alfa, s1, 3);
    const p6 = await avulsa(70, beta, s2, 3);
    for (const id of [p5, p6]) {
      const r = await Dp.pagarDespesasAction(db, ator, { entry_ids: [id], paid_at: new Date(), from: { bank_account_id: conta } });
      if (!r.ok) throw new Error(`pagar: ${j(r)}`);
    }

    const resumo = async (opts: Dado = {}) => {
      const r = await Dp.resumoDoAPagarAction(db, ator, { de: iso(0), ate: iso(0), ...opts });
      if (!r.ok) throw new Error(`resumo: ${j(r)}`);
      return r.data as Dado;
    };
    const cartoes = (s: Dado) => [s.overdue.total, s.overdue.count, s.due_today.total, s.due_today.count, s.upcoming.total, s.upcoming.count];
    const confere = (nome: string, s: Dado, esperado: number[]) => check(nome, j(cartoes(s)) === j(esperado), j(cartoes(s)));

    const sem = await resumo();
    confere("sem filtro: vencida 900/2, hoje 200/1, a vencer 400/1", sem.summary, [900, 2, 200, 1, 400, 1]);
    check("sem filtro: pago 120/2, 38% do previsto", sem.summary.paid.total === 120 && sem.summary.paid.count === 2 && sem.summary.paid.expected_pct === 38, j(sem.summary.paid));

    const q = await resumo({ quem: "alfa" });
    confere("quem=alfa: cartões do fornecedor", q.summary, [900, 2, 200, 1, 0, 0]);
    check("quem=alfa: pago 50, 20% do previsto", q.summary.paid.total === 50 && q.summary.paid.count === 1 && q.summary.paid.expected_pct === 20, j(q.summary.paid));
    check("quem=alfa: paid_items só a conta 5", q.paid_items.length === 1 && q.paid_items[0].entry_id === p5, j(q.paid_items));

    const c = await resumo({ cost_center_id: s1 });
    confere("subcentro S1: cartões", c.summary, [900, 2, 0, 0, 400, 1]);
    check("subcentro S1: pago 50, 100% do previsto", c.summary.paid.total === 50 && c.summary.paid.count === 1 && c.summary.paid.expected_pct === 100, j(c.summary.paid));
    check("subcentro S1: paid_items só a conta 5", c.paid_items.length === 1 && c.paid_items[0].entry_id === p5 && c.paid_filtered_total === 50, j(c.paid_items));

    const antigo = await resumo({ due_from: iso(-45), due_to: iso(-35) });
    confere("período antigo: só a vencida de 40 dias", antigo.summary, [800, 1, 0, 0, 0, 0]);
    check("período antigo: sem vencimento 0", antigo.summary.upcoming.undated_count === 0);
    check("o período de vencimento não muda o pago", j(antigo.summary.paid) === j(sem.summary.paid), j(antigo.summary.paid));

    const vazio = await resumo({ due_from: iso(1), due_to: iso(5) });
    confere("período sem conta: os três zerados", vazio.summary, [0, 0, 0, 0, 0, 0]);
    confere("só due_from: a partir de hoje", (await resumo({ due_from: iso(0) })).summary, [0, 0, 200, 1, 400, 1]);
    confere("só due_to: até ontem", (await resumo({ due_to: iso(-1) })).summary, [900, 2, 0, 0, 0, 0]);
    confere("due_from igual a due_to: o dia inteiro", (await resumo({ due_from: iso(-1), due_to: iso(-1) })).summary, [100, 1, 0, 0, 0, 0]);

    // Conta sem vencimento: entra em "a vencer" sem período, e sai com qualquer um dos dois lados.
    const semData = await avulsa(30, alfa, s1, 20);
    await P.financialEntry.update({ where: { id: semData }, data: { due_date: null } });
    const comSemData = await resumo();
    check("sem período: a sem vencimento entra em a vencer", comSemData.summary.upcoming.total === 430 && comSemData.summary.upcoming.undated_count === 1, j(comSemData.summary.upcoming));
    for (const [nome, o] of [["due_from", { due_from: iso(-45) }], ["due_to", { due_to: iso(30) }]] as const) {
      const r = await resumo(o);
      check(`com ${nome}: a sem vencimento sai`, r.summary.upcoming.total === 400 && r.summary.upcoming.undated_count === 0, j(r.summary.upcoming));
    }
    await P.financialEntry.delete({ where: { id: semData } });

    const sup = await resumo({ supplier_id: alfa.id });
    check("supplier_id não muda o summary", j(sup.summary) === j(sem.summary), j(sup.summary));
    check("supplier_id filtra paid_items: só a conta 5", sup.paid_items.length === 1 && sup.paid_items[0].entry_id === p5, j(sup.paid_items));

    const recusa = async (nome: string, opts: Dado, campo: string, msg?: string) => {
      const r = await Dp.resumoDoAPagarAction(db, ator, opts);
      check(nome, !r.ok && r.status === 422 && r.code === "VALIDATION_ERROR" && r.field === campo && (!msg || r.message === msg), j(r).slice(0, 300));
    };
    await recusa("período invertido: 422 em due_from", { due_from: iso(5), due_to: iso(1) }, "due_from", "O início do período não pode ser depois do fim.");
    await recusa("due_from que não existe: 422", { due_from: "2026-02-31" }, "due_from");
    await recusa("due_to mal escrito: 422", { due_to: "ontem" }, "due_to");

    const get = async (query: string) => {
      const res = await withBearer(tok, (): Promise<Response> => rotaPagar.GET(new Request(`http://localhost/api/v1/emporio/payables/summary?de=${iso(0)}&ate=${iso(0)}&${query}`)));
      return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
    };
    const rota = await get(`cost_center_id=${s1}&due_from=${iso(-45)}&due_to=${iso(-35)}`);
    check("a rota leva cost_center_id, due_from e due_to", rota.status === 200 && rota.corpo?.data?.summary?.overdue?.total === 800 && rota.corpo?.data?.summary?.paid?.total === 50, j(rota).slice(0, 300));
    const rInv = await get(`due_from=${iso(5)}&due_to=${iso(1)}`);
    check("a rota devolve 422 com o campo due_from", rInv.status === 422 && j(rInv.corpo).includes("due_from"), j(rInv).slice(0, 300));

    // Spec §7: a soma não corta no limite padrão da lista. Fica no fim para não mexer nos valores acima.
    const loja2 = await P.establishment.create({ data: { tenant_id: t.id, name: "Loja M276 Dois", company_id: empresa } });
    const gama = await fornecedor("Fornecedor Gama");
    const vencimentos = [...Array(150).fill(-1), ...Array(30).fill(0), ...Array(30).fill(5)] as number[];
    await P.financialEntry.createMany({
      data: vencimentos.map((v, i) => ({
        tenant_id: t.id, establishment_id: loja2.id, related_module: "emporio", entry_type: "expense", emporio_manual: true,
        status: "pending", category: "Conta avulsa", amount: 1, due_date: dia(v), notes: `Lote ${i}`,
        emporio_supplier_id: gama.id, emporio_cost_center_id: s1, created_by_user_id: ator.id,
      })),
    });
    const lista = await Dp.listarContasAPagarAction(db, ator, {});
    const todas = await resumo({ quem: "gama" });
    confere("quem=gama soma as 210 contas, além do limite da lista", todas.summary, [150, 150, 30, 30, 30, 30]);
    const contadas = todas.summary.overdue.count + todas.summary.due_today.count + todas.summary.upcoming.count;
    check("a lista no limite padrão traz menos contas do que o resumo conta", lista.ok && lista.data.length < contadas, `${lista.data?.length} < ${contadas}`);

    confere("establishment_id da primeira loja: só as dela", (await resumo({ establishment_id: loja.id })).summary, [900, 2, 200, 1, 400, 1]);
    confere("establishment_id da segunda loja: só as dela", (await resumo({ establishment_id: loja2.id })).summary, [150, 150, 30, 30, 30, 30]);
    confere("sem establishment_id: as duas lojas", (await resumo()).summary, [1050, 152, 230, 31, 430, 31]);
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M276 completo" : `\n❌ M276: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
