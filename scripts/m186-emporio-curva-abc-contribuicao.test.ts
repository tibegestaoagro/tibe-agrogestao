import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M186: Módulo 39 (Empório), Documento Mestre, Entrega 7b, Task 2: a curva ABC lê as linhas apuradas (C132, A21).
 * Roda: `npm run test:m186`
 *
 * A medida `contribution`, a classe N (valor zero ou negativo, fora do acumulado), os limites gravados pela 7a,
 * o `fora_da_curva` dos clientes, a permissão no field `measure` e o CSV.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M186: Módulo 39 (Empório), Entrega 7b: a curva ABC por contribuição\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m186-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const perto = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 0.0051;

async function chamar(tok: string, url: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await import("@/app/api/v1/emporio/reports/abc/route");
  const req = new Request(`http://localhost/api/v1/${url}`, { method: "GET", headers: { "content-type": "application/json" } });
  const res = await withBearer(tok, (): Promise<Response> => m.GET(req));
  return { status: res.status, corpo: (await res.text().catch(() => "")) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const { CATEGORIA_TAXAS_CARTAO } = await import("@/lib/emporio/cartao");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cli = await import("@/lib/actions/emporio-clientes");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Cfg = await import("@/lib/actions/emporio-configuracoes-resultado");
  const It = await import("@/lib/actions/emporio-itens");
  const Rel = await import("@/lib/actions/emporio-relatorios");
  const { csvDaCurvaAbc } = await import("@/lib/emporio/csv-estatisticas");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    const atual = M.mesAtualEmBrasilia();
    const m1 = M.textoDoMes(M.somarMeses(atual, -1));
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDaVenda = `${m1}-${String(ultimoDia).padStart(2, "0")}`;
    const vendaEm = meioDia(diaDaVenda);
    const periodo = { from: `${m1}-01`, to: hojeStr };

    const t = await prisma.tenant.create({
      data: { name: `M186 a ${stamp}`, document: `M186a${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa A M186" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa B M186" } });
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M186 ${suf}`, email: `m186-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser("own", "OWNER", papelDeFixture("OWNER"));
    const vendedorRow = await mkUser("vend", "OPERADOR", { emporio_role: "vendedor", emporio_only: true });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkLoja = async (nome: string, empresa: string) => {
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa } as Dado);
      if (!l.ok) throw new Error(`loja ${nome}: ${j(l)}`);
      await P.establishment.update({ where: { id: l.data.id }, data: { area_m2: 100 } });
      const c = await Cx.criarContaAction(db, dono, { name: `Conta ${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      const px = await Cx.definirContaPixAction(db, dono, l.data.id, { bank_account_id: c.data.id });
      if (!px.ok) throw new Error(`pix: ${j(px)}`);
      return { loja: l.data.id as string, conta: c.data.id as string };
    };
    const A = await mkLoja("Loja A", empA.id);
    const B = await mkLoja("Loja B", empB.id);
    const turnoA = await abrirTurnoDeTeste(db, dono, A.loja);
    const turnoB = await abrirTurnoDeTeste(db, dono, B.loja);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const c1 = (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M186 cliente 1", phone: "(65) 99999-1111" } })) as Dado;
    const c2 = (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M186 cliente 2", phone: "(65) 99999-2222" } })) as Dado;
    const cat = (await db.productCategory.create({ data: scoped({ name: "M186 cat" }) })).id as string;

    const prods: Record<string, { id: string; pres: string }> = {};
    const mkProd = async (k: string, x: { loja: string }) => {
      const p = await Cat.criarProdutoEmporioAction(db, dono, { name: `M186 ${k} ${stamp}`, category_id: cat, base_unit: "quilograma" });
      if (!p.ok) throw new Error(`produto ${k}: ${j(p)}`);
      const pr = await Cat.criarApresentacaoAction(db, dono, p.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
      if (!pr.ok) throw new Error(`apresentação ${k}: ${j(pr)}`);
      const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: x.loja, presentation_id: pr.data.id, price: 10 });
      if (!preco.ok) throw new Error(`preço ${k}: ${j(preco)}`);
      const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: x.loja, emporio_product_id: p.data.id, sealed: [], loose_qty: 5000, unit_cost: 6 });
      if (!imp.ok) throw new Error(`implantar ${k}: ${j(imp)}`);
      prods[k] = { id: p.data.id, pres: pr.data.id };
    };
    for (const k of ["P1", "P2", "P3", "P4", "P5", "P6"]) await mkProd(k, A);
    await mkProd("Q1", B);

    const vender = async (x: { loja: string; conta: string }, turno: Dado, cliente: string, itens: { k: string; qtd: number; unit_price?: number }[]) => {
      const liquido = itens.reduce((s, i) => s + i.qtd * (i.unit_price ?? 10), 0);
      const r = await Vd.venderAction(db, dono, {
        operation_key: chave("venda"), establishment_id: x.loja, cash_register_id: turno.cash_register_id, customer_id: cliente,
        items: itens.map((i) => ({ emporio_product_id: prods[i.k].id, presentation_id: prods[i.k].pres, quantity: i.qtd, ...(i.unit_price ? { unit_price: i.unit_price } : {}) })),
        payments: [{ kind: "pix", amount: liquido, bank_account_id: x.conta }],
        sold_at: vendaEm,
      } as Dado);
      if (!r.ok) throw new Error(`venda: ${j(r)}`);
      return r.data as Dado;
    };

    // Dedução de 5% na empresa A; a B fica sem regime.
    const rg = await Cfg.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2020-01-01", regime: "lucro_presumido", sales_deduction_pct: 5 });
    if (!rg.ok) throw new Error(`regime: ${j(rg)}`);

    // Custo 6 e preço 10: lucro de 3,50 por unidade com a dedução. P6 vende abaixo do custo (4 contra 6).
    const S1 = await vender(A, turnoA, c1.id, [{ k: "P1", qtd: 500 }]);
    await P.financialEntry.create({
      data: { tenant_id: t.id, entry_type: "expense", amount: 250, related_module: "emporio", category: CATEGORIA_TAXAS_CARTAO, related_id: S1.id, due_date: diaUtc(diaDaVenda), status: "pending", establishment_id: A.loja },
    });
    await vender(A, turnoA, c1.id, [{ k: "P2", qtd: 300 }]);
    await vender(A, turnoA, c2.id, [{ k: "P3", qtd: 100 }, { k: "P4", qtd: 60 }]);
    await vender(A, turnoA, consumidor, [{ k: "P5", qtd: 40 }]);
    await vender(A, turnoA, c2.id, [{ k: "P6", qtd: 100, unit_price: 4 }]);
    await vender(B, turnoB, c1.id, [{ k: "Q1", qtd: 10 }]);

    const login = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokDono = await login(ownerRow.email);
    const tokVend = await login(vendedorRow.email);

    const curva = async (kind: string, measure: string, extra: Dado = {}) =>
      Rel.curvaAbcAction(db, dono, { ...periodo, establishment_id: A.loja, kind, measure, ...extra } as Dado);
    const curvaOk = async (kind: string, measure: string, extra: Dado = {}) => {
      const r = await curva(kind, measure, extra);
      if (!r.ok) throw new Error(`curva ${kind}/${measure}: ${j(r)}`);
      return r.data as Dado;
    };
    const nomeDe = (k: string) => `M186 ${k} ${stamp}`;
    const por = (v: Dado, k: string): Dado => v.itens.find((i: Dado) => i.name === nomeDe(k));
    const classes = (v: Dado, ks: string[]) => ks.map((k) => por(v, k)?.classe);

    // ------------------------------------------------------------------ 1: contribuição igual à do resultado por item
    console.log("Seção 1: a contribuição de cada produto é a do resultado por item");
    const contrib = await curvaOk("products", "contribution");
    const resultado = await It.lerResultadoPorItemAction(db, dono, { ...periodo, establishment_id: A.loja });
    check("o resultado por item responde", resultado.ok, j(resultado));
    const doItem = (k: string): Dado => (resultado.ok ? resultado.data.itens.find((i: Dado) => i.id === prods[k].id) : undefined);
    check(
      "cada produto: amount da curva igual à contribuição do resultado por item",
      ["P1", "P2", "P3", "P4", "P5", "P6"].every((k) => perto(por(contrib, k)?.amount, doItem(k)?.contribuicao)),
      j(["P1", "P2", "P3", "P4", "P5", "P6"].map((k) => [por(contrib, k)?.amount, doItem(k)?.contribuicao])),
    );
    check("P1 tem a taxa do cartão descontada (lucro 1.750 menos 250 = 1.500)", perto(por(contrib, "P1")?.amount, 1500), j(por(contrib, "P1")));
    check("o resumo devolve a medida contribution e o total é o do resultado por item", contrib.measure === "contribution" && perto(contrib.total, resultado.ok ? resultado.data.total.contribuicao : -1), j([contrib.measure, contrib.total]));
    check("sem_deducoes falso na loja da empresa com regime", contrib.sem_deducoes === false);
    const doB = await Rel.curvaAbcAction(db, dono, { ...periodo, establishment_id: B.loja, kind: "products", measure: "profit" } as Dado);
    check("a loja da empresa sem regime volta com sem_deducoes verdadeiro", doB.ok && doB.data.sem_deducoes === true, j(doB));
    const lucro = await curvaOk("products", "profit");
    check("profit é o lucro bruto (P1 1.750, P2 1.050)", perto(por(lucro, "P1")?.amount, 1750) && perto(por(lucro, "P2")?.amount, 1050), j([por(lucro, "P1")?.amount, por(lucro, "P2")?.amount]));
    const fat = await curvaOk("products", "revenue");
    check("revenue é o vendido (P1 5.000, P6 400)", perto(por(fat, "P1")?.amount, 5000) && perto(por(fat, "P6")?.amount, 400), j([por(fat, "P1")?.amount, por(fat, "P6")?.amount]));
    check("revenue não leva a classe N com P6 (valor positivo)", por(fat, "P6")?.classe !== "N");
    check("sem item N, o resumo classes traz só A, B e C", j(fat.classes.map((c: Dado) => c.classe)) === j(["A", "B", "C"]), j(fat.classes));

    // ------------------------------------------------------------------ 2: classe N
    console.log("\nSeção 2: o item abaixo do custo vai para N, fora do acumulado");
    const p6 = por(lucro, "P6");
    check("P6 (vendido a 4, custo 6) tem lucro negativo e classe N", !!p6 && perto(p6.amount, -220) && p6.classe === "N", j(p6));
    check("P6 é o último da lista", lucro.itens[lucro.itens.length - 1]?.name === nomeDe("P6"));
    check("P6 não entra no acumulado nem na participação (fica em 100 e 0)", perto(p6?.cumulative_pct, 100) && p6?.share_pct === 0, j(p6));
    check("classes dos demais (limites 80 e 95): A, A, B, B, C", j(classes(lucro, ["P1", "P2", "P3", "P4", "P5"])) === j(["A", "A", "B", "B", "C"]), j(classes(lucro, ["P1", "P2", "P3", "P4", "P5"])));
    check("a base é a dos positivos: P5 acumula 100", perto(por(lucro, "P5")?.cumulative_pct, 100), j(por(lucro, "P5")));
    const cls = (v: Dado, c: string): Dado => v.classes.find((x: Dado) => x.classe === c);
    check("o resumo traz A, B, C e N, nessa ordem", j(lucro.classes.map((c: Dado) => c.classe)) === j(["A", "B", "C", "N"]), j(lucro.classes));
    check("N: 1 item, valor -220, participação 0", cls(lucro, "N")?.count === 1 && perto(cls(lucro, "N")?.amount, -220) && cls(lucro, "N")?.share_pct === 0, j(cls(lucro, "N")));
    check("A: 2 itens e 80%; B: 2 itens e 16%; C: 1 item e 4%", cls(lucro, "A")?.count === 2 && perto(cls(lucro, "A")?.share_pct, 80) && cls(lucro, "B")?.count === 2 && perto(cls(lucro, "B")?.share_pct, 16) && cls(lucro, "C")?.count === 1 && perto(cls(lucro, "C")?.share_pct, 4), j(lucro.classes));
    check("o total inclui o negativo (3.500 menos 220)", perto(lucro.total, 3280), String(lucro.total));

    // ------------------------------------------------------------------ 3: limites
    console.log("\nSeção 3: os limites gravados pela 7a");
    check("sem limite gravado, os limites voltam 80 e 95", lucro.limits?.a === 80 && lucro.limits?.b === 95, j(lucro.limits));
    const grava = await Cfg.salvarCalendarioAction(db, dono, { abc_limit_a: 70, abc_limit_b: 90 });
    check("gravar 70 e 90", grava.ok, j(grava));
    const v70 = await curvaOk("products", "profit");
    check("com 70 e 90 o caso fixo muda: A, A, B, C, C (P4 sai de B para C)", j(classes(v70, ["P1", "P2", "P3", "P4", "P5"])) === j(["A", "A", "B", "C", "C"]), j(classes(v70, ["P1", "P2", "P3", "P4", "P5"])));
    check("os limites voltam 70 e 90", v70.limits?.a === 70 && v70.limits?.b === 90, j(v70.limits));
    check("P6 continua em N com os novos limites", por(v70, "P6")?.classe === "N");
    const vFat70 = await curvaOk("products", "revenue");
    check("os limites valem também no faturamento", vFat70.limits?.a === 70 && vFat70.limits?.b === 90);

    // ------------------------------------------------------------------ 4: clientes
    console.log("\nSeção 4: clientes com a contribuição");
    const cli = await curvaOk("customers", "contribution");
    const nomesCli = cli.itens.map((i: Dado) => i.name);
    check("só entram clientes de verdade (o consumidor final fica fora)", j([...nomesCli].sort()) === j(["M186 cliente 1", "M186 cliente 2"]), j(nomesCli));
    check("o consumidor final segue em fora_da_curva, com 1 venda e a contribuição de P5 (140)", cli.fora_da_curva?.sales_count === 1 && perto(cli.fora_da_curva?.amount, 140), j(cli.fora_da_curva));
    const cl1 = cli.itens.find((i: Dado) => i.name === "M186 cliente 1");
    const cl2 = cli.itens.find((i: Dado) => i.name === "M186 cliente 2");
    check("cliente 1: 2 vendas e 1.500 + 1.050 = 2.550", cl1?.sales_count === 2 && perto(cl1?.amount, 2550), j(cl1));
    check("cliente 2: 2 vendas e 350 + 210 - 220 = 340", cl2?.sales_count === 2 && perto(cl2?.amount, 340), j(cl2));
    check("o total inclui o fora_da_curva (2.550 + 340 + 140)", perto(cli.total, 3030), String(cli.total));
    check("cliente: o cliente 2 (340) vem depois do 1", cli.itens[0]?.name === "M186 cliente 1");

    // ------------------------------------------------------------------ 5: validação e permissão
    console.log("\nSeção 5: a medida e a permissão");
    const torta = await curva("products", "margem");
    check("medida desconhecida: 422 em measure", !torta.ok && torta.status === 422 && torta.field === "measure", j(torta));
    const vend = { id: vendedorRow.id as string, role: "OPERADOR" as const };
    const negado = await Rel.curvaAbcAction(db, vend, { ...periodo, kind: "products", measure: "contribution" } as Dado);
    check("quem não vê o lucro: 403 no field measure com contribution", !negado.ok && negado.status === 403 && negado.field === "measure", j(negado));
    const q = `from=${periodo.from}&to=${periodo.to}&establishment_id=${A.loja}&kind=products`;
    const rVend = await chamar(tokVend, `emporio/reports/abc?${q}&measure=contribution`);
    check("pela rota, o vendedor com measure=contribution: 403", rVend.status === 403, j(rVend).slice(0, 200));

    // ------------------------------------------------------------------ 6: rota e CSV
    console.log("\nSeção 6: a rota e o CSV");
    const rota = await chamar(tokDono, `emporio/reports/abc?${q}&measure=contribution`);
    const corpo = JSON.parse(String(rota.corpo));
    check("a rota aceita measure=contribution e devolve limits, sem_deducoes e a classe N", rota.status === 200 && corpo.data.measure === "contribution" && corpo.data.limits?.a === 70 && typeof corpo.data.sem_deducoes === "boolean" && corpo.data.itens.some((i: Dado) => i.classe === "N"), j(corpo).slice(0, 300));
    check("o número da rota é o da action (P1 1.500)", perto(corpo.data.itens.find((i: Dado) => i.name === nomeDe("P1"))?.amount, 1500));
    const rCsv = await chamar(tokDono, `emporio/reports/abc?${q}&measure=contribution&format=csv`);
    check("o CSV da rota responde 200", rCsv.status === 200 && String(rCsv.corpo).includes(nomeDe("P6")), String(rCsv.corpo).slice(0, 200));
    check("e traz a classe N na linha de P6", String(rCsv.corpo).split(/\r?\n/).map((l) => l.replace(/^﻿/, "")).some((l) => l.startsWith(`N;${nomeDe("P6")}`)), String(rCsv.corpo).slice(0, 400));
    check("csvDaCurvaAbc aceita a classe N direto", csvDaCurvaAbc(v70).includes(nomeDe("P6")));
    const rZ = await chamar(tokDono, `emporio/reports/abc?${q}&measure=margem`);
    check("measure torta na rota: 422 em measure", rZ.status === 422 && JSON.parse(String(rZ.corpo))?.error?.field === "measure", String(rZ.corpo).slice(0, 200));

    // ------------------------------------------------------------------ 7: lista vazia
    console.log("\nSeção 7: sem base positiva, classes continua vazio");
    const soNeg = await Rel.curvaAbcAction(db, dono, { from: periodo.from, to: periodo.to, establishment_id: B.loja, kind: "products", measure: "profit" } as Dado);
    check("loja com lucro positivo e sem item N ainda tem classes (A, B e C)", soNeg.ok && j(soNeg.data.classes.map((c: Dado) => c.classe)) === j(["A", "B", "C"]), j(soNeg));
    const vazia = await Rel.curvaAbcAction(db, dono, { from: `${hojeStr}`, to: hojeStr, establishment_id: A.loja, kind: "products", measure: "contribution" } as Dado);
    check("período sem vendas: itens e classes vazios, limits presente", vazia.ok && vazia.data.itens.length === 0 && vazia.data.classes.length === 0 && vazia.data.limits?.a === 70, j(vazia));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M186 (Módulo 39, Empório): a curva ABC por contribuição passou." : `\n❌ M186 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
