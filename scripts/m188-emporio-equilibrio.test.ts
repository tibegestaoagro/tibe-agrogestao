import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M188: Módulo 39 (Empório), Documento Mestre, Entrega 7c, Task 1: o equilíbrio e o lucro desejado (C135 a C137).
 * Roda: `npm run test:m188`
 *
 * Funções puras (`calcularEquilibrio`, `diasComerciais`), a action `lerEquilibrioAction` e a rota
 * `GET /api/v1/emporio/result/break-even`: o teste E do documento, o objetivo em valor e em percentual, o objetivo
 * impossível, os dias comerciais (com o filtro de feriados por escopo), a DRE intacta, as recusas e a permissão.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M188: Módulo 39 (Empório), Entrega 7c: o equilíbrio e o lucro desejado\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m188-${p}-${stamp}-${(seq += 1)}`;
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const recusou = (r: Dado, status: number, field?: string, code?: string) =>
  r && r.ok === false && r.status === status && (field === undefined || r.field === field) && (code === undefined || r.code === code);
const erroDe = (r: Resp, status: number, field?: string) => r.status === status && (field === undefined || r.corpo?.error?.field === field);
const temAviso = (v: Dado, key: string) => (v?.avisos ?? []).some((a: Dado) => a.key === key);

async function chamar(tok: string, rota: () => Promise<Dado>, url: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, { method: "GET", headers: { "content-type": "application/json" } });
  const res = await withBearer(tok, (): Promise<Response> => m.GET(req));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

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
  const Cli = await import("@/lib/actions/emporio-clientes");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Cfg = await import("@/lib/actions/emporio-configuracoes-resultado");
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const Dre = await import("@/lib/actions/emporio-dre");
  const Eq = await import("@/lib/emporio/equilibrio");
  const Act = await import("@/lib/actions/emporio-equilibrio");
  const { diaIsoEmBrasilia } = await import("@/lib/dia-calendario");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  // ------------------------------------------------------------------ seção 1: as contas (puro)
  console.log("Seção 1: o equilíbrio e o objetivo (puro)");
  const base = { receitaCent: 100_000_000, contribuicaoCent: 25_000_000, fixasCent: 18_000_000, complementoCent: 22_000_000, objetivoCent: null, objetivoPct: null };
  const e1 = Eq.calcularEquilibrio(base);
  check("teste E: fixas 180.000 + complemento 220.000, receita 1.000.000 e contribuição 250.000 dão equilíbrio 1.600.000 e falta 600.000", e1.status === "ok" && e1.break_even === 1_600_000 && e1.remaining === 600_000 && e1.margin_pct === 25 && e1.target === null, j(e1));
  const e2 = Eq.calcularEquilibrio({ ...base, objetivoCent: 10_000_000 });
  check("objetivo de R$ 100.000: precisa de 2.000.000, mandando o valor", e2.target?.required === 2_000_000 && e2.target.driver === "valor" && e2.target.status === "ok" && e2.target.remaining === 1_000_000, j(e2.target));
  const e3 = Eq.calcularEquilibrio({ ...base, objetivoPct: 10 });
  check("objetivo de 10%: precisa de 2.666.666,67, mandando o percentual", e3.target?.required === 2_666_666.67 && e3.target.driver === "pct" && e3.target.remaining === 1_666_666.67, j(e3.target));
  const e4 = Eq.calcularEquilibrio({ ...base, objetivoCent: 10_000_000, objetivoPct: 10 });
  check("com os dois, vale o maior (2.666.666,67, driver pct)", e4.target?.required === 2_666_666.67 && e4.target.driver === "pct", j(e4.target));
  const e4b = Eq.calcularEquilibrio({ ...base, objetivoCent: 100_000_000, objetivoPct: 1 });
  check("com os dois, se o valor é maior, o valor manda", e4b.target?.driver === "valor" && e4b.target.required === 5_600_000, j(e4b.target));
  const i1 = Eq.calcularEquilibrio({ ...base, objetivoPct: 25 });
  check("objetivo de 25% com margem de 25%: inalcançável, sem meta, e o equilíbrio continua", i1.target?.status === "inalcancavel" && i1.target.required === null && i1.target.remaining === null && i1.break_even === 1_600_000 && /25,00%.*25,00%/.test(i1.target.message ?? ""), j(i1));
  const i2 = Eq.calcularEquilibrio({ ...base, objetivoPct: 30 });
  check("objetivo de 30% com margem de 25%: inalcançável, com a frase", i2.target?.status === "inalcancavel" && i2.target.message === "A margem de contribuição de 25,00% não comporta um lucro de 30,00% da receita líquida.", j(i2.target));
  const s0 = Eq.calcularEquilibrio({ ...base, receitaCent: 0 });
  check("receita 0: sem_margem, tudo nulo, com a frase", s0.status === "sem_margem" && s0.break_even === null && s0.remaining === null && s0.margin_pct === null && s0.target === null && !!s0.message, j(s0));
  const s1 = Eq.calcularEquilibrio({ ...base, contribuicaoCent: -5_000 });
  check("contribuição negativa: sem_margem", s1.status === "sem_margem" && s1.break_even === null, j(s1));
  const s2 = Eq.calcularEquilibrio({ ...base, objetivoCent: 100, contribuicaoCent: 0 });
  check("contribuição zero com objetivo: sem_margem, sem divisão por zero", s2.status === "sem_margem" && s2.target === null, j(s2));
  const g1 = Eq.calcularEquilibrio({ ...base, complementoCent: 99_999_900_000 });
  check("um complemento enorme não mexe na margem", g1.margin_pct === 25 && g1.status === "ok" && (g1.break_even ?? 0) > 1e9, j(g1));
  const e5 = Eq.calcularEquilibrio({ ...base, complementoCent: 0, fixasCent: 1_000_000 });
  check("equilíbrio abaixo da receita: falta 0, nunca negativa", e5.break_even === 40_000 && e5.remaining === 0, j(e5));

  console.log("\nSeção 2: os dias comerciais (puro)");
  const semana = [1, 2, 3, 4, 5];
  const d1 = Eq.diasComerciais("2026-12", "2026-12-03", semana, ["2026-12-25"]);
  check("03/12/2026, segunda a sexta, feriado em 25/12: 22 no mês e 20 restantes (hoje conta)", d1.total === 22 && d1.remaining === 20 && d1.situacao === "corrente", j(d1));
  const d2 = Eq.diasComerciais("2026-11", "2026-12-03", semana, []);
  check("novembro (mês passado): restam 0 e a situação é passado", d2.total === 21 && d2.remaining === 0 && d2.situacao === "passado", j(d2));
  const d3 = Eq.diasComerciais("2027-01", "2026-12-03", semana, []);
  check("mês futuro: restantes iguais ao total", d3.situacao === "futuro" && d3.remaining === d3.total && d3.total === 21, j(d3));
  const d4 = Eq.diasComerciais("2026-12", "2026-12-03", [0, 6], []);
  const d5 = Eq.diasComerciais("2026-12", "2026-12-03", [3], ["2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"]);
  check("sábado e domingo: 8 dias no mês", d4.total === 8, j(d4));
  check("só as quartas, todas feriado: 0 e 0", d5.total === 0 && d5.remaining === 0, j(d5));
  const d6 = Eq.diasComerciais("2026-12", "2026-12-31", semana, []);
  check("no último dia do mês, 1 dia restante (hoje conta)", d6.remaining === 1, j(d6));

  // ------------------------------------------------------------------ com banco
  const atual = M.mesAtualEmBrasilia();
  const m1 = M.textoDoMes(M.somarMeses(atual, -1));
  const mAtual = M.textoDoMes(atual);
  const hoje = diaIsoEmBrasilia(new Date());

  const t = await prisma.tenant.create({
    data: { name: `M188 ${stamp}`, document: `M188${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  const t2 = await prisma.tenant.create({
    data: { name: `M188b ${stamp}`, document: `M188b${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id, t2.id);

  try {
    for (const x of [t, t2]) {
      await prisma.tenantProfile.create({ data: { tenant_id: x.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: x.id, feature_key: "emporio", enabled: true } });
      await P.emporioSettings.upsert({
        where: { tenant_id: x.id },
        create: { tenant_id: x.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
        update: {},
      });
    }
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa A M188" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa B M188" } });
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M188 ${suf}`, email: `m188-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser("own", "OWNER", papelDeFixture("OWNER"));
    const gestorRow = await mkUser("gestor", "OPERADOR", { emporio_role: "gestor", emporio_only: true });
    const vendedorRow = await mkUser("vend", "OPERADOR", { emporio_role: "vendedor", emporio_only: true });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const gestor = { id: gestorRow.id as string, role: "OPERADOR" as const };
    const vendedor = { id: vendedorRow.id as string, role: "OPERADOR" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkLoja = async (nome: string, empresa: string) => {
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa } as Dado);
      if (!l.ok) throw new Error(`loja ${nome}: ${j(l)}`);
      await P.establishment.update({ where: { id: l.data.id }, data: { area_m2: 100 } });
      return l.data.id as string;
    };
    const lojaA = await mkLoja("Loja A", empA.id);
    const lojaB = await mkLoja("Loja B", empB.id);
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorRow.id, establishment_id: lojaB } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedorRow.id, establishment_id: lojaA } });

    const cat = await db.productCategory.create({ data: scoped({ name: "M188 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M188 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    for (const l of [lojaA, lojaB]) {
      const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: l, presentation_id: pres.data.id, price: 10 });
      if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
      const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: l, emporio_product_id: prod.data.id, sealed: [], loose_qty: 5000, unit_cost: 6 });
      if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    }
    const turnoA = await abrirTurnoDeTeste(db, dono, lojaA);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    // Loja A: 100 kg a R$ 10 no mês passado (1.000, CMV 600).
    const venda = await Vd.venderAction(db, dono, {
      operation_key: chave("venda"), establishment_id: lojaA, cash_register_id: turnoA.cash_register_id, customer_id: consumidor,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 100 }],
      payments: [{ kind: "dinheiro", amount: 1000 }],
      sold_at: meioDia(`${m1}-15`),
    } as Dado);
    if (!venda.ok) throw new Error(`venda de preparo: ${j(venda)}`);

    // Uma despesa fixa de 200 em m1, classificada.
    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const cAluguel = await Cus.criarCentroAction(db, dono, { name: "Aluguel M188", parent_id: raizD });
    if (!cAluguel.ok) throw new Error(`centro: ${j(cAluguel)}`);
    const cl = await Cus.classificarCentroAction(db, dono, cAluguel.data.id, { valid_from: "2020-01-01", behavior: "fixo", nature: "operacional" });
    if (!cl.ok) throw new Error(`classificar: ${j(cl)}`);
    await P.financialEntry.create({
      data: {
        tenant_id: t.id, entry_type: "expense", amount: 200, related_module: "emporio", due_date: new Date(`${m1}-10T00:00:00.000Z`), status: "pending",
        establishment_id: lojaA, emporio_cost_center_id: cAluguel.data.id, emporio_manual_description: "Aluguel M188",
      },
    });

    const dreDe = (scope: string, id: string | undefined, mes: string) => Dre.lerDreAction(db, dono, { scope, id, from: mes, to: mes, regime: "competencia" });
    const lerEq = (o: Dado, ator: Dado = dono) => Act.lerEquilibrioAction(db, ator, { scope: "loja", id: lojaA, month: m1, ...o });
    const okEq = async (o: Dado) => {
      const r = await lerEq(o);
      if (!r.ok) throw new Error(`equilíbrio: ${j(r)}`);
      return r.data as Dado;
    };
    const valor = (v: Dado, key: string) => v.lines.find((l: Dado) => l.key === key)?.amount;

    // ------------------------------------------------------------------ seção 3: a action
    console.log("\nSeção 3: a action com banco");
    const dre = (await dreDe("loja", lojaA, m1)) as Dado;
    if (!dre.ok) throw new Error(`DRE: ${j(dre)}`);
    const v1 = await okEq({});
    check("fixed_expenses, net_revenue e contribution saem das linhas da DRE do mesmo mês e escopo", v1.fixed_expenses === Math.abs(valor(dre.data, "despesas_fixas")) && v1.net_revenue === valor(dre.data, "receita_liquida") && v1.contribution === valor(dre.data, "contribuicao"), j([v1.fixed_expenses, v1.net_revenue, v1.contribution]));
    check("os valores do cenário: fixas 200, receita 1.000, contribuição 400", v1.fixed_expenses === 200 && v1.net_revenue === 1000 && v1.contribution === 400, j([v1.fixed_expenses, v1.net_revenue, v1.contribution]));
    check("sem complemento: margem 40%, equilíbrio 500 e falta 0", v1.status === "ok" && v1.margin_pct === 40 && v1.break_even === 500 && v1.remaining === 0 && v1.complement === 0 && v1.target === null, j(v1));
    check("a resposta traz scope, id e month", v1.scope === "loja" && v1.id === lojaA && v1.month === m1);
    const v2 = await okEq({ complement: 400 });
    check("complemento 400: equilíbrio (200+400)*1000/400 = 1.500 e falta 500", v2.complement === 400 && v2.break_even === 1500 && v2.remaining === 500, j(v2));
    const v3 = await okEq({ target_amount: 100 });
    check("objetivo em R$ 100: (200+100)*1000/400 = 750, driver valor", v3.target?.required === 750 && v3.target.driver === "valor" && v3.target.amount === 100, j(v3.target));
    const v4 = await okEq({ target_pct: 10 });
    check("objetivo de 10%: 200*1000/(400-100) = 666,67, driver pct", v4.target?.required === 666.67 && v4.target.driver === "pct", j(v4.target));
    const v5 = await okEq({ target_pct: 40 });
    check("objetivo de 40% com margem de 40%: inalcançável e o equilíbrio segue", v5.target?.status === "inalcancavel" && v5.break_even === 500 && v5.daily.status === "mes_encerrado", j([v5.target, v5.daily]));

    const antes = (await dreDe("loja", lojaA, m1)) as Dado;
    await okEq({ complement: 220000 });
    const depois = (await dreDe("loja", lojaA, m1)) as Dado;
    check("DRE intacta: as linhas antes e depois do complemento de 220.000 são iguais, campo a campo", j(antes.data.lines) === j(depois.data.lines) && antes.data.lines.length === 22, "");

    // ------------------------------------------------------------------ seção 4: dias, avisos e feriados por escopo
    console.log("\nSeção 4: dias, avisos e a diária");
    check("mês passado: daily mes_encerrado, need nulo, days.remaining 0", v1.daily.status === "mes_encerrado" && v1.daily.need === null && v1.days.remaining === 0 && !!v1.daily.message, j([v1.daily, v1.days]));
    check("sem regime: avisos deducao_nao_informada e regime_nao_informado", temAviso(v1, "deducao_nao_informada") && temAviso(v1, "regime_nao_informado") && v1.sem_deducoes === true, j(v1.avisos));
    check("a frase do regime é a da C137", v1.avisos.find((a: Dado) => a.key === "regime_nao_informado")?.message === "O lucro líquido não é estimado: o regime de impostos não está informado.");
    check("mês fechado e sem classificação: nenhum aviso de sem_classificacao nem de mês em curso", !temAviso(v1, "sem_classificacao") && !temAviso(v1, "mes_em_curso"), j(v1.avisos));

    const dias = (mes: string, d: number) => `${mes}-${String(d).padStart(2, "0")}`;
    const util = (mes: string) => {
      const achados: string[] = [];
      for (let d = 1; d <= 28 && achados.length < 3; d++) {
        const w = new Date(`${dias(mes, d)}T12:00:00Z`).getUTCDay();
        if (w >= 1 && w <= 5) achados.push(dias(mes, d));
      }
      return achados;
    };
    const [diaB, diaG] = util(m1);
    const T = Eq.diasComerciais(m1, hoje, [1, 2, 3, 4, 5], []).total;
    check("sem feriados: days.total do escopo loja bate com a semana comercial padrão", v1.days.total === T, `${v1.days.total} x ${T}`);
    const fb = await Cfg.criarFeriadoAction(db, dono, { date: diaB, name: "Feriado da loja B", establishment_id: lojaB });
    if (!fb.ok) throw new Error(`feriado B: ${j(fb)}`);
    check("feriado cadastrado para OUTRA loja não reduz o total no escopo loja", (await okEq({})).days.total === T, "");
    const consolidadaDe = async (extra: Dado = {}) => {
      const r = await Act.lerEquilibrioAction(db, dono, { scope: "consolidada", month: m1, ...extra });
      if (!r.ok) throw new Error(`consolidada: ${j(r)}`);
      return r.data as Dado;
    };
    check("a consolidada ignora o feriado de loja (só os gerais contam)", (await consolidadaDe()).days.total === T, "");
    const fg = await Cfg.criarFeriadoAction(db, dono, { date: diaG, name: "Feriado geral", establishment_id: null });
    if (!fg.ok) throw new Error(`feriado geral: ${j(fg)}`);
    check("um feriado geral reduz o total no escopo loja", (await okEq({})).days.total === T - 1, "");
    check("e na consolidada", (await consolidadaDe()).days.total === T - 1, "");
    const emp = await Act.lerEquilibrioAction(db, dono, { scope: "empresa", id: empA.id, month: m1 });
    check("e na empresa, que não conta o feriado da loja B", emp.ok && emp.data.days.total === T - 1, j(emp).slice(0, 200));
    const lojaBv = await Act.lerEquilibrioAction(db, dono, { scope: "loja", id: lojaB, month: m1 });
    check("na loja B contam o geral e o dela (T - 2)", lojaBv.ok && lojaBv.data.days.total === T - 2, j(lojaBv).slice(0, 200));

    // Mês corrente: aviso e diária.
    const corrente = (await Act.lerEquilibrioAction(db, dono, { scope: "loja", id: lojaA, month: mAtual, complement: 100000 })) as Dado;
    check("mês corrente: o aviso mes_em_curso com a frase da C137", corrente.ok && temAviso(corrente.data, "mes_em_curso") && corrente.data.avisos.find((a: Dado) => a.key === "mes_em_curso").message === "A margem é a realizada até hoje.", j(corrente).slice(0, 300));
    if (corrente.ok) {
      const c = corrente.data;
      const esperado = Eq.diasComerciais(mAtual, hoje, [1, 2, 3, 4, 5], []);
      check("mês corrente: days bate com a função pura", c.days.total === esperado.total && c.days.remaining === esperado.remaining, j([c.days, esperado]));
      if (c.status === "ok" && c.days.remaining > 0 && (c.remaining ?? 0) > 0) {
        check("diária = falta / dias restantes, no centavo", c.daily.status === "ok" && c.daily.need === Math.round((c.remaining / c.days.remaining) * 100) / 100, j(c.daily));
      } else {
        check("mês corrente com a venda de hoje fora do cenário: situação escrita, sem R$ 0,00 no lugar", c.daily.need === null && !!c.daily.message, j([c.status, c.daily]));
      }
    }
    // sem_classificacao: um lançamento sem classe em m1.
    const nA = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, system_key: "a_classificar" } })).id as string;
    await P.financialEntry.create({
      data: {
        tenant_id: t.id, entry_type: "expense", amount: 50, related_module: "emporio", due_date: new Date(`${m1}-12T00:00:00.000Z`), status: "pending",
        establishment_id: lojaA, emporio_cost_center_id: nA, emporio_manual_description: "A classificar M188",
      },
    });
    const vsc = await okEq({});
    check("lançamento sem classificação: aviso sem_classificacao com o valor, e fora das fixas", temAviso(vsc, "sem_classificacao") && vsc.fixed_expenses === 200 && /50/.test(vsc.avisos.find((a: Dado) => a.key === "sem_classificacao").message), j(vsc.avisos));

    // C42: receita sem classificação fica fora da conta e precisa ser avisada.
    check("C42: sem receita sem classificação, a chave receitas_sem_classificacao não existe", !temAviso(vsc, "receitas_sem_classificacao"), j(vsc.avisos));
    const nR = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, system_key: "receitas_a_classificar" } })).id as string;
    await P.financialEntry.create({
      data: {
        tenant_id: t.id, entry_type: "income", amount: 70, related_module: "emporio", due_date: new Date(`${m1}-13T00:00:00.000Z`), status: "pending",
        establishment_id: lojaA, emporio_cost_center_id: nR, emporio_manual_description: "Receita a classificar M188",
      },
    });
    const dreR = (await dreDe("loja", lojaA, m1)) as Dado;
    check("(fixture C42) a DRE do mês tem R$ 70 em receitas sem classificação", dreR.ok && valor(dreR.data, "receitas_sem_classificacao") === 70, j(dreR.ok ? valor(dreR.data, "receitas_sem_classificacao") : dreR));
    const vrs = await okEq({});
    const avisoR = vrs.avisos.find((a: Dado) => a.key === "receitas_sem_classificacao");
    check(
      "C42: com receita sem classificação, o aviso traz o valor e a frase",
      avisoR?.message === `${(70).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em receitas sem classificação ficaram fora da receita e da margem deste cálculo.`,
      j(vrs.avisos),
    );
    check("C42: e o ponto de equilíbrio é o mesmo com e sem ela", vrs.break_even === vsc.break_even && vrs.net_revenue === vsc.net_revenue, j([vsc.break_even, vrs.break_even]));

    // Regime informado: os avisos de regime e dedução somem (empresa A).
    const reg = await Cfg.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2020-01-01", regime: "lucro_presumido", sales_deduction_pct: 5 });
    if (!reg.ok) throw new Error(`regime: ${j(reg)}`);
    const vreg = await okEq({});
    check("com regime e dedução informados, sem os dois avisos", !temAviso(vreg, "deducao_nao_informada") && !temAviso(vreg, "regime_nao_informado") && vreg.sem_deducoes === false && vreg.net_revenue === 950, j([vreg.avisos, vreg.net_revenue]));

    // ------------------------------------------------------------------ seção 5: recusas
    console.log("\nSeção 5: as recusas");
    check("complemento negativo: 422 em complement", recusou(await lerEq({ complement: -1 }), 422, "complement"));
    check("complemento com 3 casas: 422 em complement", recusou(await lerEq({ complement: 1.005 }), 422, "complement"));
    check("target_amount negativo: 422 em target_amount", recusou(await lerEq({ target_amount: -5 }), 422, "target_amount"));
    check("target_pct 100: 422 em target_pct", recusou(await lerEq({ target_pct: 100 }), 422, "target_pct"));
    check("target_pct 0: 422 em target_pct", recusou(await lerEq({ target_pct: 0 }), 422, "target_pct"));
    check("target_pct com 3 casas: 422 em target_pct", recusou(await lerEq({ target_pct: 10.123 }), 422, "target_pct"));
    check("mês inválido: 422 em month", recusou(await lerEq({ month: "2026-13" }), 422, "month"));
    check("mês fora do formato: 422 em month, antes de qualquer outra coisa", recusou(await Act.lerEquilibrioAction(db, dono, { scope: "tudo", month: "dezembro" }), 422, "month"));
    check("escopo inválido: 422 em scope (a recusa é da DRE)", recusou(await Act.lerEquilibrioAction(db, dono, { scope: "tudo", month: m1 }), 422, "scope"));

    // ------------------------------------------------------------------ seção 6: escopo e permissão
    console.log("\nSeção 6: escopo e permissão");
    const g1c = await Act.lerEquilibrioAction(db, gestor, { scope: "consolidada", month: m1 });
    check("o gestor de uma loja recebe 403 na consolidada", recusou(g1c, 403), j(g1c));
    const g2 = await Act.lerEquilibrioAction(db, gestor, { scope: "loja", id: lojaB, month: m1 });
    check("o gestor lê a loja dele", g2.ok === true, j(g2).slice(0, 200));
    const g3 = await Act.lerEquilibrioAction(db, gestor, { scope: "loja", id: lojaA, month: m1 });
    check("o gestor não vê a loja de outro alcance (404)", recusou(g3, 404), j(g3));
    const v6 = await Act.lerEquilibrioAction(db, vendedor, { scope: "loja", id: lojaA, month: m1 });
    check("o vendedor recebe 403", recusou(v6, 403), j(v6));

    const dbOutra = prismaForTenant(t2.id) as Dado;
    await runSerializableTenantTransaction(dbOutra, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const outroOwner = await prisma.user.create({
      data: { tenant_id: t2.id, name: "M188 outro", email: `m188-outro-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const outra = await Act.lerEquilibrioAction(dbOutra, { id: outroOwner.id as string, role: "OWNER" }, { scope: "loja", id: lojaA, month: m1 });
    check("outra conta não vê a loja (404)", recusou(outra, 404), j(outra));

    // ------------------------------------------------------------------ seção 7: rota
    console.log("\nSeção 7: a rota");
    const tokDe = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokDono = await tokDe(ownerRow.email);
    const tokGestor = await tokDe(gestorRow.email);
    const rota = () => import("@/app/api/v1/emporio/result/break-even/route");
    const q = `emporio/result/break-even?scope=loja&id=${lojaA}&month=${m1}`;
    const r1 = await chamar(tokDono, rota, `${q}&complement=400&target_pct=10`);
    check("GET break-even devolve o equilíbrio (200), com o objetivo (já com a dedução de 5%: contribuição 350)", r1.status === 200 && r1.corpo.data?.break_even === 1628.57 && r1.corpo.data.target?.required === 2235.29 && r1.corpo.data.target?.driver === "pct" && Array.isArray(r1.corpo.data.avisos) && r1.corpo.data.days?.total === T - 1, j(r1.corpo).slice(0, 300));
    const r2 = await chamar(tokDono, rota, `${q}&complement=-3`);
    check("complemento negativo: 422 no campo complement", erroDe(r2, 422, "complement"), j(r2.corpo));
    const r3 = await chamar(tokDono, rota, `${q}&target_pct=100`);
    check("target_pct 100: 422 no campo target_pct", erroDe(r3, 422, "target_pct"), j(r3.corpo));
    const r4 = await chamar(tokDono, rota, `emporio/result/break-even?scope=loja&id=${lojaA}&month=2026-1`);
    check("mês inválido: 422 no campo month", erroDe(r4, 422, "month"), j(r4.corpo));
    const r5 = await chamar(tokDono, rota, `emporio/result/break-even?scope=loja&id=${lojaA}`);
    check("sem month: 422 no campo month", erroDe(r5, 422, "month"), j(r5.corpo));
    const r6 = await chamar(tokGestor, rota, `emporio/result/break-even?scope=consolidada&month=${m1}`);
    check("o gestor de loja na consolidada: 403", r6.status === 403, j(r6.corpo));
    const r7 = await chamar(tokDono, rota, `${q}&complement=abc`);
    check("complemento que não é número: 422 no campo complement", erroDe(r7, 422, "complement"), j(r7.corpo));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M188 (Módulo 39, Empório): o equilíbrio e o lucro desejado passaram." : `\n❌ M188 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
