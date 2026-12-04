import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M193: Módulo 39 (Empório), Entrega 7e, Task 3 (C149, decisão A): a receita no centro de sistema "Receitas a
 * classificar" (ou sem centro) sai da linha "Outras receitas operacionais" e ganha a linha própria
 * `receitas_sem_classificacao`, com lacuna e dentro do EBITDA. Receita não tem classificação (só despesa): a em
 * subcentro comum segue em "Outras receitas". A DRE de caixa não muda.
 * Roda: `npm run test:m193`
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M193: Módulo 39 (Empório), Entrega 7e: receita sem classificação na DRE\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const linha = (v: Dado, key: string): Dado => v?.lines?.find((l: Dado) => l.key === key);
const valor = (v: Dado, key: string) => linha(v, key)?.amount;
const gap = (v: Dado, key: string): Dado => (v?.gaps ?? []).find((g: Dado) => g.key === key);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const Cfg = await import("@/lib/actions/emporio-configuracoes-resultado");
  const Fe = await import("@/lib/actions/emporio-fechamentos");
  const Dre = await import("@/lib/actions/emporio-dre");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash("SenhaForte#2026", 4);
  const P = prisma as Dado;

  try {
    const atual = M.mesAtualEmBrasilia();
    const m1 = M.textoDoMes(M.somarMeses(atual, -1));
    const m2 = M.textoDoMes(M.somarMeses(atual, -2));

    const t = await prisma.tenant.create({
      data: { name: `M193 ${stamp}`, document: `M193${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M193" } });
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M193 dono", email: `m193-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const loja = await Cat.criarEstabelecimentoAction(db, dono, { name: `Loja M193 ${stamp}`, company_id: emp.id } as Dado);
    if (!loja.ok) throw new Error(`loja: ${j(loja)}`);
    const reg = await Cfg.salvarRegimeAction(db, dono, { company_id: emp.id, valid_from: "2020-01-01", regime: "lucro_presumido", sales_deduction_pct: 0 });
    if (!reg.ok) throw new Error(`regime: ${j(reg)}`);

    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const raizR = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "receita" } })).id as string;
    const mkCentro = async (nome: string, pai: string) => {
      const c = await Cus.criarCentroAction(db, dono, { name: nome, parent_id: pai });
      if (!c.ok) throw new Error(`centro ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const cRecOperacional = await mkCentro("Aluguel de espaço", raizR);
    const cRecOutro = await mkCentro("Receita solta", raizR);
    const cDespFixa = await mkCentro("Aluguel pago", raizD);
    // Receita não tem classificação (só despesa): o centro escolhido é a classificação dela.
    const rc = await Cus.classificarCentroAction(db, dono, cDespFixa, { valid_from: "2020-01-01", behavior: "fixo", nature: "operacional" } as Dado);
    if (!rc.ok) throw new Error(`classificar: ${j(rc)}`);
    const sistema = async (k: string) => (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, k as Parameters<typeof E.idDoCentroDeSistema>[1]))) as string;
    const nRecAClassificar = await sistema("receitas_a_classificar");
    const nDespAClassificar = await sistema("a_classificar");

    const lanc = (o: { centro: string; valor: number; dia: string; tipo: "expense" | "income"; desc: string }) =>
      P.financialEntry.create({
        data: {
          tenant_id: t.id, entry_type: o.tipo, amount: o.valor, related_module: "emporio", due_date: diaUtc(o.dia), status: "pending",
          establishment_id: loja.data.id, emporio_cost_center_id: o.centro, emporio_manual_description: o.desc,
        },
      }) as Promise<Dado>;
    const dreMes = async (mes: string, regime = "competencia") => {
      const r = await Dre.lerDreAction(db, dono, { scope: "empresa", id: emp.id, from: mes, to: mes, regime });
      if (!r.ok) throw new Error(`DRE: ${j(r)}`);
      return r.data as Dado;
    };

    // ------------------------------------------------------------------ m1: com receita sem classificação
    console.log("Seção 1: receita no Receitas a classificar, sem centro, e em subcentro comum");
    await lanc({ centro: cRecOperacional, valor: 300, dia: `${m1}-05`, tipo: "income", desc: "Aluguel de espaço" });
    await lanc({ centro: nRecAClassificar, valor: 1000, dia: `${m1}-06`, tipo: "income", desc: "Entrada em Receitas a classificar" });
    await lanc({ centro: cRecOutro, valor: 200, dia: `${m1}-07`, tipo: "income", desc: "Receita em subcentro comum" });
    const semCentro = (await lanc({ centro: cRecOutro, valor: 25, dia: `${m1}-08`, tipo: "income", desc: "Receita sem centro" })) as Dado;
    await P.financialEntry.update({ where: { id: semCentro.id }, data: { emporio_cost_center_id: null } });
    await lanc({ centro: cDespFixa, valor: 100, dia: `${m1}-09`, tipo: "expense", desc: "Aluguel pago" });
    await lanc({ centro: nDespAClassificar, valor: 40, dia: `${m1}-10`, tipo: "expense", desc: "Despesa a classificar" });

    const d1 = await dreMes(m1);
    check("a DRE tem 22 linhas", d1.lines.length === 22, String(d1.lines.length));
    const chaves = d1.lines.map((l: Dado) => l.key);
    const i = chaves.indexOf("sem_classificacao");
    check("a linha nova vem logo depois de 'Despesas sem classificação' e antes do EBITDA", chaves[i + 1] === "receitas_sem_classificacao" && chaves[i + 2] === "ebitda", j(chaves));
    check("o rótulo é '(+) Receitas sem classificação'", linha(d1, "receitas_sem_classificacao")?.label === "(+) Receitas sem classificação", j(linha(d1, "receitas_sem_classificacao")));
    check("1.000 do Receitas a classificar e 25 sem centro saem na linha nova (1.025)", valor(d1, "receitas_sem_classificacao") === 1025, String(valor(d1, "receitas_sem_classificacao")));
    check("receita em subcentro comum (300 e 200) fica em 'Outras receitas operacionais': 500", valor(d1, "outras_receitas") === 500, String(valor(d1, "outras_receitas")));
    check("a linha nova abre no Receitas a classificar e no 'sem centro'", (linha(d1, "receitas_sem_classificacao")?.cost_centers ?? []).length === 2, j(linha(d1, "receitas_sem_classificacao")?.cost_centers));
    check("a despesa sem classificação segue na dela (40)", valor(d1, "sem_classificacao") === 40, String(valor(d1, "sem_classificacao")));
    check("EBITDA: 500 + 1.025 - 100 - 40 = 1.385 (a receita nova soma)", valor(d1, "ebitda") === 1385, String(valor(d1, "ebitda")));
    const g = gap(d1, "receitas_sem_classificacao");
    check(
      "a lacuna nova nomeia a receita, com count 2 e total 1.025",
      !!g && g.count === 2 && g.total === 1025 && g.message === "Há receitas no Receitas a classificar ou sem centro: confira antes de ler o EBITDA.",
      j(g),
    );
    check("a lacuna da despesa segue a de antes (count 1, total 40)", gap(d1, "sem_classificacao")?.count === 1 && gap(d1, "sem_classificacao")?.total === 40, j(gap(d1, "sem_classificacao")));

    const origem = await Dre.lerOrigemDaLinhaDaDreAction(db, dono, { scope: "empresa", id: emp.id, from: m1, to: m1, regime: "competencia", line: "receitas_sem_classificacao" });
    check("a origem da linha nova lista os dois lançamentos (1.025)", origem.ok && origem.data.total_count === 2 && origem.data.items.reduce((s: number, x: Dado) => s + x.amount, 0) === 1025, j(origem));

    const caixa = await dreMes(m1, "caixa");
    check("a DRE de caixa não ganhou a linha nova", !caixa.lines.some((l: Dado) => l.key === "receitas_sem_classificacao"), j(caixa.lines.map((l: Dado) => l.key)));

    // ------------------------------------------------------------------ retrato
    console.log("\nSeção 2: o retrato guarda fatos, e a linha sai da leitura");
    const f = await Fe.fecharMesEconomicoAction(db, dono, { company_id: emp.id, month: m1 });
    check("fechar o resultado de m1", f.ok, j(f));
    const fech = await P.emporioPeriodClose.findFirstOrThrow({ where: { tenant_id: t.id, company_id: emp.id, month: m1, kind: "economico", reopened_at: null } });
    const snap = fech.snapshot as Dado;
    check("o retrato guarda fatos (lancamentos com `sistema`), sem linhas montadas", snap.dre?.versao === 2 && Array.isArray(snap.dre.lojas) && snap.dre.lojas[0].lancamentos.length === 6 && snap.dre.lines === undefined, j(snap.dre).slice(0, 200));
    const d1f = await dreMes(m1);
    check("lido do retrato, o mês fechado mostra a linha nova igual à viva (1.025, EBITDA 1.385)", d1f.lines.length === 22 && valor(d1f, "receitas_sem_classificacao") === 1025 && valor(d1f, "ebitda") === 1385, j([d1f.lines.length, valor(d1f, "receitas_sem_classificacao")]));

    // ------------------------------------------------------------------ m2: sem receita sem classificação
    console.log("\nSeção 3: sem receita sem classificação, a lacuna não aparece");
    await lanc({ centro: cRecOperacional, valor: 70, dia: `${m2}-05`, tipo: "income", desc: "Aluguel de espaço" });
    const d2 = await dreMes(m2);
    check("a linha existe e vale zero, sem lacuna", d2.lines.length === 22 && valor(d2, "receitas_sem_classificacao") === 0 && !gap(d2, "receitas_sem_classificacao"), j(gap(d2, "receitas_sem_classificacao")));
    check("a receita operacional segue em 'Outras receitas' (70) e o EBITDA é 70", valor(d2, "outras_receitas") === 70 && valor(d2, "ebitda") === 70, j([valor(d2, "outras_receitas"), valor(d2, "ebitda")]));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M193 (Módulo 39, Empório): a receita sem classificação passou." : `\n❌ M193 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
