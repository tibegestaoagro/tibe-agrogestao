import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M187: Módulo 39 (Empório), Documento Mestre, Entrega 7b, Task 3: as comparações na DRE (C133, Q438).
 * Roda: `npm run test:m187`
 *
 * Funções puras (`periodoComparado`, `compararDres`), a action `lerComparacaoDaDreAction` e a rota
 * `GET /api/v1/emporio/result/dre/comparison`: período anterior, ano anterior, período livre, safra e outro escopo,
 * variação em valor, em percentual e em pontos, base zero, "não informado" sem variação, mês em curso e permissão.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M187: Módulo 39 (Empório), Entrega 7b: as comparações na DRE\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m187-${p}-${stamp}-${(seq += 1)}`;
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const recusou = (r: Dado, status: number, field?: string, code?: string) =>
  r && r.ok === false && r.status === status && (field === undefined || r.field === field) && (code === undefined || r.code === code);
const erroDe = (r: Resp, status: number, field?: string) => r.status === status && (field === undefined || r.corpo?.error?.field === field);
const linhaDe = (c: Dado, key: string): Dado => c?.linhas?.find((l: Dado) => l.key === key);
const temAviso = (c: Dado, key: string) => (c?.avisos ?? []).some((a: Dado) => a.key === key);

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
  const Dre = await import("@/lib/actions/emporio-dre");
  const Cmp = await import("@/lib/emporio/dre-comparacao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  void scoped;

  // ------------------------------------------------------------------ seção 1: funções puras
  console.log("Seção 1: o período comparado (puro)");
  const p1 = Cmp.periodoComparado("periodo_anterior", { from: "2026-03", to: "2026-04" }, {});
  check("período anterior de 2026-03..2026-04 é 2026-01..2026-02", "from" in p1 && p1.from === "2026-01" && p1.to === "2026-02" && !p1.arredondada, j(p1));
  const p1b = Cmp.periodoComparado("periodo_anterior", { from: "2026-01", to: "2026-01" }, {});
  check("período anterior de um mês em janeiro cruza o ano (2025-12)", "from" in p1b && p1b.from === "2025-12" && p1b.to === "2025-12", j(p1b));
  const p2 = Cmp.periodoComparado("ano_anterior", { from: "2026-01", to: "2026-01" }, {});
  check("ano anterior de 2026-01 é 2025-01", "from" in p2 && p2.from === "2025-01" && p2.to === "2025-01", j(p2));
  const p3 = Cmp.periodoComparado("safra", { from: "2026-03", to: "2026-03" }, { safra: { starts_on: "2025-09-15", ends_on: "2026-03-20" } });
  check("safra de 15/09/2025 a 20/03/2026 é 2025-09..2026-03, arredondada", "from" in p3 && p3.from === "2025-09" && p3.to === "2026-03" && p3.arredondada === true, j(p3));
  const p3b = Cmp.periodoComparado("safra", { from: "2026-03", to: "2026-03" }, { safra: { starts_on: "2025-09-01", ends_on: "2026-03-31" } });
  check("safra de dia 1 ao último dia não é arredondada", "from" in p3b && p3b.arredondada === false, j(p3b));
  const p3c = Cmp.periodoComparado("safra", { from: "2026-03", to: "2026-03" }, { safra: { starts_on: "2025-01-01", ends_on: "2026-02-28" } });
  check("safra de 14 meses recusa em harvest_id", "erro" in p3c && p3c.field === "harvest_id", j(p3c));
  const p4 = Cmp.periodoComparado("periodo", { from: "2026-03", to: "2026-03" }, { compare_from: "2025-01", compare_to: "2026-02" });
  check("período livre de 14 meses recusa em compare_to", "erro" in p4 && p4.field === "compare_to", j(p4));
  const p4b = Cmp.periodoComparado("periodo", { from: "2026-03", to: "2026-03" }, {});
  check("período livre sem datas recusa em compare_from", "erro" in p4b && p4b.field === "compare_from", j(p4b));
  const p4c = Cmp.periodoComparado("periodo", { from: "2026-03", to: "2026-03" }, { compare_from: "2026-02", compare_to: "2026-01" });
  check("período livre com fim antes do início recusa em compare_to", "erro" in p4c && p4c.field === "compare_to", j(p4c));

  console.log("\nSeção 2: as variações (puro)");
  const vista = (to: string, linhas: Dado[], pct: number | null = null): Dado => ({
    scope: "empresa", from: to, to, regime: "competencia", lines: linhas, markup: { factor: null, pct }, gaps: [],
  });
  const hojeFixo = "2026-12-03";
  const a = Cmp.compararDres(
    vista("2026-10", [
      { key: "valor_vendido", label: "Valor vendido", amount: 1200, pct: 100 },
      { key: "margem", label: "Margem", amount: 360, pct: 30 },
      { key: "deducoes", label: "Deduções (não informado)", amount: null, pct: null },
    ], 66.67),
    vista("2026-09", [
      { key: "valor_vendido", label: "Valor vendido", amount: 1000, pct: 100 },
      { key: "margem", label: "Margem", amount: 250, pct: 25 },
      { key: "deducoes", label: "Deduções (não informado)", amount: 50, pct: 5 },
      { key: "so_comparado", label: "Só no comparado", amount: 10, pct: null },
    ], 50),
    hojeFixo,
  );
  const lv = linhaDe(a, "valor_vendido");
  check("base 1.200 contra 1.000: var_valor 200 e var_pct 20", lv.var_valor === 200 && lv.var_pct === 20, j(lv));
  check("margem 30% contra 25%: var_pp 5", linhaDe(a, "margem").var_pp === 5, j(linhaDe(a, "margem")));
  const ld = linhaDe(a, "deducoes");
  check("linha 'não informado' na base dá variação nula nas três contas", ld.var_valor === null && ld.var_pct === null && ld.var_pp === null && ld.base === null && ld.comparado === 50, j(ld));
  check("a linha que só existe no comparado vai ao fim, com a base nula", a.linhas[a.linhas.length - 1].key === "so_comparado" && a.linhas[a.linhas.length - 1].base === null && a.linhas[a.linhas.length - 1].var_valor === null);
  check("as linhas da base vêm na ordem da base", a.linhas.slice(0, 3).map((l: Dado) => l.key).join() === "valor_vendido,margem,deducoes");
  check("markup_var_pp é 16,67", a.markup_var_pp === 16.67, String(a.markup_var_pp));
  check("sem base zero e sem mês em curso, nenhum aviso", a.avisos.length === 0, j(a.avisos));
  const z = Cmp.compararDres(
    vista("2026-10", [{ key: "valor_vendido", label: "Valor vendido", amount: 800, pct: 100 }]),
    vista("2026-09", [{ key: "valor_vendido", label: "Valor vendido", amount: 0, pct: 100 }]),
    hojeFixo,
  );
  check("comparado 0: var_pct nulo e o aviso base_zero", linhaDe(z, "valor_vendido").var_pct === null && linhaDe(z, "valor_vendido").var_valor === 800 && temAviso(z, "base_zero"), j(z));
  const nn = Cmp.compararDres(
    vista("2026-10", [{ key: "valor_vendido", label: "Valor vendido", amount: 800, pct: 100 }]),
    vista("2026-09", [{ key: "valor_vendido", label: "Valor vendido", amount: null, pct: null }]),
    hojeFixo,
  );
  check("comparado nulo ('não informado'): variação nula e SEM o aviso base_zero", linhaDe(nn, "valor_vendido").var_valor === null && !temAviso(nn, "base_zero"), j(nn));
  const neg = Cmp.compararDres(
    vista("2026-10", [{ key: "x", label: "X", amount: -50, pct: null }]),
    vista("2026-09", [{ key: "x", label: "X", amount: -100, pct: null }]),
    hojeFixo,
  );
  check("comparado negativo: var_pct sobre o valor absoluto (50 sobre 100 = 50)", linhaDe(neg, "x").var_valor === 50 && linhaDe(neg, "x").var_pct === 50, j(linhaDe(neg, "x")));
  const mes = Cmp.compararDres(vista("2026-12", [], null), vista("2026-12", [], null), hojeFixo);
  check("o mês de hoje nos dois lados: periodo_incompleto_base e _comparado, e markup_var_pp nulo", temAviso(mes, "periodo_incompleto_base") && temAviso(mes, "periodo_incompleto_comparado") && mes.markup_var_pp === null, j(mes.avisos));
  const fut = Cmp.compararDres(vista("2026-11", [], null), vista("2027-01", [], null), hojeFixo);
  check("mês anterior ao de hoje é completo; mês depois é incompleto", !temAviso(fut, "periodo_incompleto_base") && temAviso(fut, "periodo_incompleto_comparado"), j(fut.avisos));

  // ------------------------------------------------------------------ com banco
  const atual = M.mesAtualEmBrasilia();
  const m1 = M.textoDoMes(M.somarMeses(atual, -1));
  const m2 = M.textoDoMes(M.somarMeses(atual, -2));
  const mAtual = M.textoDoMes(atual);
  const mAno = M.textoDoMes(M.somarMeses(atual, -13));

  const t = await prisma.tenant.create({
    data: { name: `M187 ${stamp}`, document: `M187${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);

  try {
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa A M187" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa B M187" } });
    const empC = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa C M187" } });
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M187 ${suf}`, email: `m187-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser("own", "OWNER", papelDeFixture("OWNER"));
    const gestorRow = await mkUser("gestor", "OPERADOR", { emporio_role: "gestor", emporio_only: true });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const gestor = { id: gestorRow.id as string, role: "OPERADOR" as const };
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
    const lojaC = await mkLoja("Loja C", empC.id);
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorRow.id, establishment_id: lojaC } });

    const cat = await db.productCategory.create({ data: scoped({ name: "M187 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M187 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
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
    const turnoB = await abrirTurnoDeTeste(db, dono, lojaB);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const vender = async (loja: string, turno: Dado, qtd: number, mes: string) => {
      const r = await Vd.venderAction(db, dono, {
        operation_key: chave("venda"), establishment_id: loja, cash_register_id: turno.cash_register_id, customer_id: consumidor,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: qtd }],
        payments: [{ kind: "dinheiro", amount: qtd * 10 }],
        ...(mes === mAtual ? {} : { sold_at: meioDia(`${mes}-15`) }),
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparo: ${j(r)}`);
    };
    // Empresa A: 1.000 em m1 e 500 em m2. Empresa B: 400 em m1. Dedução de 5% só na A.
    await vender(lojaA, turnoA, 100, m1);
    await vender(lojaA, turnoA, 50, m2);
    await vender(lojaA, turnoA, 20, mAtual);
    await vender(lojaB, turnoB, 40, m1);
    const reg = await Cfg.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2020-01-01", regime: "lucro_presumido", sales_deduction_pct: 5 });
    if (!reg.ok) throw new Error(`regime: ${j(reg)}`);

    const comparar = (o: Dado, ator: Dado = dono) =>
      Dre.lerComparacaoDaDreAction(db, ator, { scope: "empresa", id: empA.id, from: m1, to: m1, regime: "competencia", ...o });
    const okc = async (o: Dado) => {
      const r = await comparar(o);
      if (!r.ok) throw new Error(`comparar: ${j(r)}`);
      return r.data as Dado;
    };
    const br = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

    // ------------------------------------------------------------------ seção 3: a action
    console.log("\nSeção 3: a action com banco");
    const c1 = await okc({ compare: "periodo_anterior" });
    const lv1 = linhaDe(c1, "valor_vendido");
    check("novembro contra outubro (mês contra o anterior): vendido 1.000 contra 500, +500 e +100%", lv1.base === 1000 && lv1.comparado === 500 && lv1.var_valor === 500 && lv1.var_pct === 100, j(lv1));
    check("a base e o comparado trazem a DRE inteira do mês certo", c1.base.from === m1 && c1.comparado.from === m2 && c1.comparado.to === m2 && c1.base.lines.length === 22, j([c1.base.from, c1.comparado.from]));
    check("o rótulo diz o período anterior com meses em português", c1.comparado_rotulo === `Período anterior: ${br(m2)}`, c1.comparado_rotulo);
    check("os dois meses fechados, sem aviso de período incompleto", !temAviso(c1, "periodo_incompleto_base") && !temAviso(c1, "periodo_incompleto_comparado"), j(c1.avisos));
    check("a dedução (5%) existe dos dois lados e varia: 50 contra 25", linhaDe(c1, "deducoes").base === 50 && linhaDe(c1, "deducoes").comparado === 25 && linhaDe(c1, "deducoes").var_pct === 100, j(linhaDe(c1, "deducoes")));
    check("o CMV varia em valor (600 contra 300)", linhaDe(c1, "cmv").base === 600 && linhaDe(c1, "cmv").comparado === 300 && linhaDe(c1, "cmv").var_valor === 300);
    check("o markup é igual nos dois meses: markup_var_pp 0", c1.markup_var_pp === 0, String(c1.markup_var_pp));

    const cHoje = await okc({ compare: "periodo_anterior", from: mAtual, to: mAtual });
    check("o mês de hoje na base dá periodo_incompleto_base (e o comparado, fechado, não)", temAviso(cHoje, "periodo_incompleto_base") && !temAviso(cHoje, "periodo_incompleto_comparado"), j(cHoje.avisos));
    const cPeriodoHoje = await okc({ compare: "periodo", compare_from: mAtual, compare_to: mAtual });
    check("o mês de hoje só no comparado dá periodo_incompleto_comparado", temAviso(cPeriodoHoje, "periodo_incompleto_comparado") && !temAviso(cPeriodoHoje, "periodo_incompleto_base"), j(cPeriodoHoje.avisos));

    const cAno = await okc({ compare: "ano_anterior" });
    check("ano anterior sem venda: comparado 0, var_pct nulo e o aviso base_zero", linhaDe(cAno, "valor_vendido").comparado === 0 && linhaDe(cAno, "valor_vendido").var_pct === null && linhaDe(cAno, "valor_vendido").var_valor === 1000 && temAviso(cAno, "base_zero"), j(linhaDe(cAno, "valor_vendido")));
    check("o comparado do ano anterior é o mesmo mês, 12 antes", cAno.comparado.from === M.textoDoMes(M.somarMeses(M.lerMes(m1) as Dado, -12)));
    void mAno;

    const cLivre = await okc({ compare: "periodo", compare_from: m2, compare_to: m1 });
    check("período livre de dois meses soma os dois (1.500)", linhaDe(cLivre, "valor_vendido").comparado === 1500 && cLivre.comparado_rotulo === `Período livre: ${br(m2)} a ${br(m1)}`, j([linhaDe(cLivre, "valor_vendido"), cLivre.comparado_rotulo]));
    check("período livre inválido recusa em compare_from", recusou(await comparar({ compare: "periodo" }), 422, "compare_from"));
    check("período livre de 13 meses recusa em compare_to", recusou(await comparar({ compare: "periodo", compare_from: M.textoDoMes(M.somarMeses(atual, -20)), compare_to: M.textoDoMes(M.somarMeses(atual, -8)) }), 422, "compare_to"));

    const s1 = await Cfg.criarSafraAction(db, dono, { name: "2099/00 M187", starts_on: `${m2}-15`, ends_on: `${m1}-20` });
    if (!s1.ok) throw new Error(`safra: ${j(s1)}`);
    const cSafra = await okc({ compare: "safra", harvest_id: s1.data.id });
    check("safra de dia 15 a dia 20: conta os meses inteiros (1.500) e avisa safra_arredondada", linhaDe(cSafra, "valor_vendido").comparado === 1500 && temAviso(cSafra, "safra_arredondada"), j([linhaDe(cSafra, "valor_vendido"), cSafra.avisos]));
    check("o rótulo da safra traz o nome e os meses", cSafra.comparado_rotulo === `Safra 2099/00 M187: ${br(m2)} a ${br(m1)}`, cSafra.comparado_rotulo);
    const s2 = await Cfg.criarSafraAction(db, dono, { name: "Cheia M187", starts_on: `${m2}-01`, ends_on: `${m1}-${String(M.diasNoMes(M.lerMes(m1) as Dado)).padStart(2, "0")}` });
    if (!s2.ok) throw new Error(`safra 2: ${j(s2)}`);
    check("safra do dia 1 ao último dia não avisa safra_arredondada", !temAviso(await okc({ compare: "safra", harvest_id: s2.data.id }), "safra_arredondada"));
    const s3 = await Cfg.criarSafraAction(db, dono, { name: "Longa M187", starts_on: `${M.textoDoMes(M.somarMeses(atual, -16))}-01`, ends_on: `${m1}-20` });
    if (!s3.ok) throw new Error(`safra 3: ${j(s3)}`);
    check("safra de mais de 12 meses recusa 422 em harvest_id", recusou(await comparar({ compare: "safra", harvest_id: s3.data.id }), 422, "harvest_id"));
    check("safra inexistente: 404 em harvest_id", recusou(await comparar({ compare: "safra", harvest_id: "nao-existe" }), 404, "harvest_id"));
    check("safra sem id: 422 em harvest_id", recusou(await comparar({ compare: "safra" }), 422, "harvest_id"));

    const cEsc = await okc({ compare: "escopo", compare_scope: "empresa", compare_id: empB.id });
    check("empresa A contra empresa B no mesmo mês: 1.000 contra 400, +600 e +150%", linhaDe(cEsc, "valor_vendido").comparado === 400 && linhaDe(cEsc, "valor_vendido").var_valor === 600 && linhaDe(cEsc, "valor_vendido").var_pct === 150, j(linhaDe(cEsc, "valor_vendido")));
    check("o rótulo traz o nome da empresa e o mês", cEsc.comparado_rotulo === `Empresa B M187, ${br(m1)}`, cEsc.comparado_rotulo);
    check("a empresa B sem dedução cadastrada: o comparado nulo não vira zero, sem variação", linhaDe(cEsc, "deducoes").base === 50 && linhaDe(cEsc, "deducoes").comparado === null && linhaDe(cEsc, "deducoes").var_valor === null && linhaDe(cEsc, "deducoes").var_pct === null, j(linhaDe(cEsc, "deducoes")));
    check("e o 'não informado' do comparado não dispara base_zero", !temAviso(cEsc, "base_zero"), j(cEsc.avisos));
    const cCons = await okc({ compare: "escopo", compare_scope: "consolidada" });
    check("empresa A contra a consolidada: o rótulo diz Consolidada", cCons.comparado_rotulo === `Consolidada, ${br(m1)}`, cCons.comparado_rotulo);
    check("escopo sem compare_scope recusa 422 em compare_scope", recusou(await comparar({ compare: "escopo" }), 422, "compare_scope"));
    check("empresa comparada inexistente: 404 em compare_id", recusou(await comparar({ compare: "escopo", compare_scope: "empresa", compare_id: "nao-existe" }), 404, "compare_id"));
    check("compare inválido recusa 422 em compare", recusou(await comparar({ compare: "tudo" }), 422, "compare"));

    // ------------------------------------------------------------------ seção 4: permissão
    console.log("\nSeção 4: permissão, em cada lado");
    const g1 = await Dre.lerComparacaoDaDreAction(db, gestor, { scope: "loja", id: lojaC, from: m1, to: m1, regime: "competencia", compare: "escopo", compare_scope: "consolidada" });
    check("quem vê só uma loja recebe 403 ao comparar com a consolidada, no campo compare_scope", recusou(g1, 403, "compare_scope", "FORBIDDEN"), j(g1));
    const g2 = await Dre.lerComparacaoDaDreAction(db, gestor, { scope: "consolidada", from: m1, to: m1, regime: "competencia", compare: "periodo_anterior" });
    check("a base consolidada para quem vê só uma loja recusa 403 em scope (a base é da lerDreAction)", recusou(g2, 403, "scope"), j(g2));
    const g3 = await Dre.lerComparacaoDaDreAction(db, gestor, { scope: "loja", id: lojaC, from: m1, to: m1, regime: "competencia", compare: "periodo_anterior" });
    check("na loja dele, compara com o mês anterior normalmente", g3.ok && g3.data.comparado.from === m2, j(g3).slice(0, 200));
    const g4 = await Dre.lerComparacaoDaDreAction(db, gestor, { scope: "loja", id: lojaC, from: m1, to: m1, regime: "competencia", compare: "escopo", compare_scope: "loja", compare_id: lojaA });
    check("a loja de outro alcance como comparada: 404 em compare_id", recusou(g4, 404, "compare_id"), j(g4));
    const g5 = await Dre.lerComparacaoDaDreAction(db, { id: "fantasma", role: "OPERADOR" }, { scope: "loja", id: lojaC, from: m1, to: m1, regime: "competencia", compare: "periodo_anterior" });
    check("quem não tem função no Empório recebe 403", recusou(g5, 403), j(g5));

    // ------------------------------------------------------------------ seção 5: rota
    console.log("\nSeção 5: a rota");
    const tokDono = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const tokGestor = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: gestorRow.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const rota = () => import("@/app/api/v1/emporio/result/dre/comparison/route");
    const base = `emporio/result/dre/comparison?scope=empresa&id=${empA.id}&from=${m1}&to=${m1}&regime=competencia`;
    const r1 = await chamar(tokDono, rota, `${base}&compare=periodo_anterior`);
    check("GET comparison devolve a comparação (200)", r1.status === 200 && r1.corpo.data?.linhas?.find((l: Dado) => l.key === "valor_vendido")?.var_valor === 500 && typeof r1.corpo.data.comparado_rotulo === "string" && Array.isArray(r1.corpo.data.avisos), j(r1.corpo).slice(0, 200));
    const r2 = await chamar(tokDono, rota, `${base}&compare=tudo`);
    check("compare inválido: 422 no campo compare, em português", erroDe(r2, 422, "compare") && /anterior/.test(r2.corpo.error.message), j(r2.corpo));
    const r3 = await chamar(tokDono, rota, base);
    check("sem compare: 422 no campo compare", erroDe(r3, 422, "compare"), j(r3.corpo));
    const r4 = await chamar(tokDono, rota, `${base}&compare=periodo&compare_from=2026-1&compare_to=${m2}`);
    check("compare_from torto: 422 no campo compare_from", erroDe(r4, 422, "compare_from"), j(r4.corpo));
    const r5 = await chamar(tokDono, rota, `${base}&compare=safra&harvest_id=${s3.data.id}`);
    check("safra longa: 422 no campo harvest_id", erroDe(r5, 422, "harvest_id"), j(r5.corpo));
    const r6 = await chamar(tokDono, rota, `${base}&compare=escopo&compare_scope=empresa&compare_id=${empB.id}`);
    check("escopo: 200 com o rótulo da empresa", r6.status === 200 && r6.corpo.data?.comparado_rotulo === `Empresa B M187, ${br(m1)}`, j(r6.corpo).slice(0, 200));
    const r7 = await chamar(tokGestor, rota, `emporio/result/dre/comparison?scope=loja&id=${lojaC}&from=${m1}&to=${m1}&regime=competencia&compare=escopo&compare_scope=consolidada`);
    check("quem vê só uma loja: 403 no campo compare_scope", erroDe(r7, 403, "compare_scope"), j(r7.corpo));
    const r8 = await chamar(tokDono, rota, `${base}&compare=escopo&compare_scope=tudo`);
    check("compare_scope inválido: 422 no campo compare_scope", erroDe(r8, 422, "compare_scope"), j(r8.corpo));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M187 (Módulo 39, Empório): as comparações na DRE passaram." : `\n❌ M187 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
