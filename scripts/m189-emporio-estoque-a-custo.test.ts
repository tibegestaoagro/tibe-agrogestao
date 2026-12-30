import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M189: Módulo 39 (Empório), Documento Mestre, Entrega 7c, Task 2: o estoque a custo, a cobertura e os produtos sem
 * vendas (C138, C139). Roda: `npm run test:m189`
 *
 * Valor (10 a custo 5 valem 50), índices (CMV 100 sobre 50 dá 2,00; lucro 40 dá 80%), ausente não é zero (saldo
 * negativo e custo ausente com valor nulo e contados nas lacunas), cobertura (30 em 30 dias com saldo 10 dão 10,0;
 * devolução maior que a venda dá cobertura nula; período que passa de hoje conta só até hoje), sem vendas
 * (`last_sale_at`, dias, última compra, capital), os relatórios com a mesma lista, escopo, permissão e rota.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M189: Módulo 39 (Empório), Entrega 7c: estoque a custo, cobertura e sem vendas\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m189-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const diaAtras = (n: number) => new Date(Date.parse(`${hojeStr}T00:00:00.000Z`) - n * DIA).toISOString().slice(0, 10);
const diaDepois = (n: number) => diaAtras(-n);
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const perto = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 0.0051;
const recusou = (r: Dado, status: number, field?: string) => r && r.ok === false && r.status === status && (field === undefined || r.field === field);

async function chamar(tok: string, url: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await import("@/app/api/v1/emporio/result/stock/route");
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
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cli = await import("@/lib/actions/emporio-clientes");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Cfg = await import("@/lib/actions/emporio-configuracoes-resultado");
  const Res = await import("@/lib/actions/emporio-estoque-resultado");
  const Rel = await import("@/lib/actions/emporio-relatorios");
  const Pure = await import("@/lib/emporio/estoque-a-custo");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ as funções puras
    console.log("Seção 1: as contas puras");
    const ind = Pure.indicesSobreEstoque(5000, 10000, 4000, 3000);
    check("CMV 100 sobre estoque 50 dá 2,00 vezes; lucro bruto 40 dá 80,00%", ind.cmv_sobre_estoque === 2 && ind.lucro_bruto_sobre_estoque_pct === 80 && ind.contribuicao_sobre_estoque_pct === 60, j(ind));
    const zerado = Pure.indicesSobreEstoque(0, 10000, 4000, 3000);
    const semValor = Pure.indicesSobreEstoque(null, 10000, 4000, 3000);
    check("estoque zerado ou sem valor: os três índices são nulos", Object.values(zerado).every((v) => v === null) && Object.values(semValor).every((v) => v === null), j([zerado, semValor]));
    check("valor: 10 unidades a custo médio 5 valem 50", Pure.valorDoEstoqueCent(10, 5, "positivo") === 5000);
    check("saldo negativo e custo ausente não têm valor; zerado vale 0", Pure.valorDoEstoqueCent(-3, 5, "negativo") === null && Pure.valorDoEstoqueCent(4, null, "custo_ausente") === null && Pure.valorDoEstoqueCent(0, null, "zerado") === 0);
    check("a situação sai do saldo e do custo", Pure.situacaoDoEstoque(-1, 2) === "negativo" && Pure.situacaoDoEstoque(0, null) === "zerado" && Pure.situacaoDoEstoque(3, null) === "custo_ausente" && Pure.situacaoDoEstoque(3, 2) === "positivo");
    const cob = Pure.coberturaEmDias(10, 30, 30);
    check("cobertura: 30 vendidas em 30 dias e saldo 10 dão 10,0 dias", cob.coverage_days === 10 && cob.daily_avg === 1, j(cob));
    check("devolução maior que a venda: cobertura nula, nunca negativa", Pure.coberturaEmDias(10, -3, 30).coverage_days === null && Pure.coberturaEmDias(10, 0, 30).coverage_days === null);
    check("sem saldo: cobertura nula", Pure.coberturaEmDias(0, 30, 30).coverage_days === null);
    check("sem dias: média e cobertura nulas", Pure.coberturaEmDias(10, 30, 0).daily_avg === null && Pure.coberturaEmDias(10, 30, 0).coverage_days === null);
    check("dias corridos: período que passa de hoje conta só até hoje, nas duas pontas", Pure.diasCorridosAteHoje("2026-12-01", "2026-12-31", "2026-12-10") === 10 && Pure.diasCorridosAteHoje("2026-12-01", "2026-12-05", "2026-12-10") === 5);
    check("período que começa depois de hoje: 0 dias", Pure.diasCorridosAteHoje("2026-12-11", "2026-12-31", "2026-12-10") === 0);
    const tot = Pure.somarEstoque([
      { situacao: "positivo", valueCent: 5000, cmvCent: 10000, lucroBrutoCent: 4000, contribuicaoCent: 3000 },
      { situacao: "negativo", valueCent: null, cmvCent: 2400, lucroBrutoCent: 600, contribuicaoCent: 500 },
      { situacao: "custo_ausente", valueCent: null, cmvCent: 700, lucroBrutoCent: 300, contribuicaoCent: 200 },
      { situacao: "zerado", valueCent: 0, cmvCent: 0, lucroBrutoCent: 0, contribuicaoCent: 0 },
    ]);
    check("a soma deixa negativo e custo ausente fora do valor e os conta", tot.value === 50 && tot.negativos === 1 && tot.custo_ausente === 1 && tot.zerados === 1 && tot.cmv_sobre_estoque === 2, j(tot));
    check("a soma só traz CMV, lucro e contribuição das linhas com valor", tot.cmv === 100 && tot.lucro_bruto === 40 && tot.contribuicao === 30, j(tot));
    check("o CMV das linhas fora do valor vai em cmv_fora_do_valor (24 + 7 = 31)", tot.cmv_fora_do_valor === 31, j(tot));
    const soFora = Pure.somarEstoque([
      { situacao: "negativo", valueCent: null, cmvCent: 2400, lucroBrutoCent: 600, contribuicaoCent: 500 },
      { situacao: "custo_ausente", valueCent: null, cmvCent: 700, lucroBrutoCent: 300, contribuicaoCent: 200 },
    ]);
    check("grupo só com negativo e sem custo: value nulo (A17), nunca 0, e o CMV fica em cmv_fora_do_valor", soFora.value === null && soFora.cmv === 0 && soFora.cmv_fora_do_valor === 31 && soFora.negativos === 1 && soFora.custo_ausente === 1 && soFora.cmv_sobre_estoque === null, j(soFora));
    const soZerado = Pure.somarEstoque([{ situacao: "zerado", valueCent: 0, cmvCent: 0, lucroBrutoCent: 0, contribuicaoCent: 0 }]);
    check("grupo só com zerado: value 0 de verdade", soZerado.value === 0 && soZerado.zerados === 1 && soZerado.cmv_fora_do_valor === 0, j(soZerado));
    check("grupo vazio: value nulo", Pure.somarEstoque([]).value === null);

    // ------------------------------------------------------------------ o mundo
    const from = diaAtras(29);
    const to = hojeStr;
    const periodo = { from, to };

    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M189 ${nome} ${stamp}`, document: `M189${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      await P.emporioSettings.upsert({
        where: { tenant_id: t.id },
        create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
        update: {},
      });
      return t;
    };
    const t = await mkTenant("a");
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa A M189" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa B M189" } });
    const mkUser = (tid: string, suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: tid, name: `M189 ${suf}`, email: `m189-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser(t.id, "own", "OWNER", papelDeFixture("OWNER"));
    const vendedorRow = await mkUser(t.id, "vend", "OPERADOR", { emporio_role: "vendedor", emporio_only: true });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const vendedor = { id: vendedorRow.id as string, role: "OPERADOR" as const };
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
      return { loja: l.data.id as string };
    };
    const A = await mkLoja("Loja A", empA.id);
    const B = await mkLoja("Loja B", empB.id);
    await P.establishment.update({ where: { id: B.loja }, data: { allow_negative_stock: true } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedorRow.id, establishment_id: A.loja } });
    const turnoA = await abrirTurnoDeTeste(db, dono, A.loja);
    const turnoB = await abrirTurnoDeTeste(db, dono, B.loja);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const cat = (await db.productCategory.create({ data: scoped({ name: `M189 cat` }) })).id as string;

    const prods: Record<string, { id: string; pres: string }> = {};
    // `custo` nulo: estoque implantado sem custo (custo ausente). `saldo` 0: só preço, sem estoque.
    const mkProd = async (k: string, x: { loja: string }, o: { preco: number | null; saldo: number; custo: number | null; unidade?: string }) => {
      const p = await Cat.criarProdutoEmporioAction(db, dono, { name: `M189 ${k} ${stamp}`, category_id: cat, base_unit: o.unidade ?? "quilograma" });
      if (!p.ok) throw new Error(`produto ${k}: ${j(p)}`);
      const pr = await Cat.criarApresentacaoAction(db, dono, p.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
      if (!pr.ok) throw new Error(`apresentação ${k}: ${j(pr)}`);
      if (o.preco !== null) {
        const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: x.loja, presentation_id: pr.data.id, price: o.preco });
        if (!preco.ok) throw new Error(`preço ${k}: ${j(preco)}`);
      }
      if (o.saldo > 0) {
        const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: x.loja, emporio_product_id: p.data.id, sealed: [], loose_qty: o.saldo, ...(o.custo === null ? {} : { unit_cost: o.custo }) });
        if (!imp.ok) throw new Error(`implantar ${k}: ${j(imp)}`);
      }
      prods[k] = { id: p.data.id, pres: pr.data.id };
    };
    const vender = async (x: { loja: string }, turno: Dado, k: string, qtd: number, dia: string) => {
      const preco = Number((await P.presentationPrice.findFirstOrThrow({ where: { presentation_id: prods[k].pres, establishment_id: x.loja } })).price);
      const r = await Vd.venderAction(db, dono, {
        operation_key: chave("venda"), establishment_id: x.loja, cash_register_id: turno.cash_register_id, customer_id: consumidor,
        items: [{ emporio_product_id: prods[k].id, presentation_id: prods[k].pres, quantity: qtd }],
        payments: [{ kind: "dinheiro", amount: qtd * preco }],
        sold_at: meioDia(dia),
      } as Dado);
      if (!r.ok) throw new Error(`venda ${k}: ${j(r)}`);
      return r.data as Dado;
    };

    // Dedução 0% na empresa A (a lucro bruto sai igual ao vendido menos o CMV); a B não tem regime.
    const rg = await Cfg.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2020-01-01", regime: "lucro_presumido", sales_deduction_pct: 0 });
    if (!rg.ok) throw new Error(`regime: ${j(rg)}`);

    await mkProd("PV", A, { preco: 7, saldo: 30, custo: 5 });
    await vender(A, turnoA, "PV", 20, diaAtras(3)); // vendido 140, CMV 100, lucro 40, saldo 10 a custo 5
    await mkProd("PC", A, { preco: 3, saldo: 40, custo: 2 });
    await vender(A, turnoA, "PC", 30, diaAtras(3)); // 30 em 30 dias, saldo 10
    await mkProd("PZ", A, { preco: 5, saldo: 10, custo: 2 });
    await vender(A, turnoA, "PZ", 10, diaAtras(3)); // saldo zerado
    await mkProd("PA", A, { preco: 5, saldo: 5, custo: null }); // custo ausente
    await mkProd("PX", A, { preco: 5, saldo: 10, custo: null }); // vendido sem custo no período
    await vender(A, turnoA, "PX", 2, diaAtras(3)); // saldo 8, custo ausente; a venda entra com CMV zero
    await mkProd("PN", B, { preco: 5, saldo: 5, custo: 3 });
    await vender(B, turnoB, "PN", 8, diaAtras(3)); // saldo -3, CMV 24
    await mkProd("PB", B, { preco: 5, saldo: 10, custo: 2 });
    await vender(B, turnoB, "PB", 4, diaAtras(3)); // saldo 6 a custo 2 (valor 12), CMV 8
    // Devolução maior que a venda no período: a venda é de antes do período, a devolução é de agora.
    await mkProd("PD", A, { preco: 5, saldo: 100, custo: 4 });
    const sD = await vender(A, turnoA, "PD", 10, diaAtras(40));
    const itemD = await P.emporioSaleItem.findFirstOrThrow({ where: { sale_id: sD.id } });
    const dev = await Vd.devolverAction(db, dono, sD.id, {
      operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: turnoA.cash_register_id, items: [{ sale_item_id: itemD.id, quantity: 3 }],
    } as Dado);
    if (!dev.ok) throw new Error(`devolução: ${j(dev)}`);
    // Sem vendas: PS1 vendeu há 60 dias e tem compra; PS2 nunca vendeu; PS3 sem saldo; PS4 sem preço.
    await mkProd("PS1", A, { preco: 5, saldo: 30, custo: 4 });
    await vender(A, turnoA, "PS1", 10, diaAtras(60));
    // Unidade diferente das demais, para a conferência C43 não passar com um valor fixo.
    await mkProd("PS2", A, { preco: 5, saldo: 5, custo: 4, unidade: "litro" });
    await mkProd("PS3", A, { preco: 5, saldo: 0, custo: null });
    await mkProd("PS4", A, { preco: null, saldo: 7, custo: 4 });
    const F1 = await P.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: `M189 Fornecedor ${stamp}` } });
    const compra = (loja: string, produto: string, dia: string, cancelada = false) =>
      P.emporioPurchase.create({
        data: {
          tenant_id: t.id, establishment_id: loja, supplier_id: F1.id, operation_key: chave("compra"), purchased_at: meioDia(dia),
          ...(cancelada ? { canceled_at: new Date() } : {}),
          items: { create: [{ tenant_id: t.id, emporio_product_id: prods[produto].id, quantity: 10, base_quantity: 10, item_total: 40, freight_share: 0, unit_cost: 4 }] },
        },
      }) as Promise<Dado>;
    await compra(A.loja, "PS1", diaAtras(45));
    await compra(A.loja, "PS1", diaAtras(2), true);

    const ler = (extra: Dado = {}, ator: Dado = dono) => Res.lerEstoqueDoPeriodoAction(db, ator, { ...periodo, ...extra });
    const lerOk = async (extra: Dado = {}) => {
      const r = await ler(extra);
      if (!r.ok) throw new Error(`leitura: ${j(r)}`);
      return r.data as Dado;
    };
    const linha = (v: Dado, k: string, loja: string): Dado => v.linhas.find((l: Dado) => l.emporio_product_id === prods[k].id && l.establishment_id === loja);
    const soma = (ls: Dado[], campo: string) => ls.reduce((s, l) => s + Math.round((l[campo] ?? 0) * 100), 0);

    // ------------------------------------------------------------------ valor e índices
    console.log("\nSeção 2: valor, índices e totais");
    const tudo = await lerOk();
    const pv = linha(tudo, "PV", A.loja);
    check("PV: 10 unidades a custo médio 5 valem 50", pv?.quantity === 10 && pv.unit_cost === 5 && pv.value === 50 && pv.situacao === "positivo", j(pv));
    check("PV: do período, vendidas 20, CMV 100, lucro bruto 40", pv?.sold_qty === 20 && pv.cmv === 100 && pv.lucro_bruto === 40, j(pv));
    check("PV: CMV sobre estoque 2,00 vezes e lucro bruto sobre estoque 80,00%", pv?.cmv_sobre_estoque === 2 && pv.lucro_bruto_sobre_estoque_pct === 80, j(pv));
    const pz = linha(tudo, "PZ", A.loja);
    check("PZ zerado: valor 0 (não nulo) e os três índices nulos", pz?.situacao === "zerado" && pz.value === 0 && pz.cmv_sobre_estoque === null && pz.lucro_bruto_sobre_estoque_pct === null && pz.contribuicao_sobre_estoque_pct === null && pz.coverage_days === null, j(pz));
    const lojaA = tudo.por_loja.find((l: Dado) => l.establishment_id === A.loja);
    const lojaB = tudo.por_loja.find((l: Dado) => l.establishment_id === B.loja);
    const daA = tudo.linhas.filter((l: Dado) => l.establishment_id === A.loja);
    const daB = tudo.linhas.filter((l: Dado) => l.establishment_id === B.loja);
    const comValor = (ls: Dado[]) => ls.filter((l) => l.value !== null);
    check("a soma por loja fecha com as linhas que têm valor (valor, CMV, lucro bruto)", soma([lojaA], "value") === soma(daA, "value") && soma([lojaA], "cmv") === soma(comValor(daA), "cmv") && soma([lojaB], "value") === soma(daB, "value") && soma([lojaA], "lucro_bruto") === soma(comValor(daA), "lucro_bruto"), j([lojaA, lojaB]));
    check("loja com uma linha positiva e uma negativa: o CMV do total é só o da positiva e o índice bate", daB.length === 2 && lojaB.value === 12 && lojaB.cmv === 8 && lojaB.cmv_sobre_estoque === 0.67 && tudo.total.cmv === lojaA.cmv + 8, j([lojaB, daB.map((l: Dado) => [l.situacao, l.cmv])]));
    const empresaA = tudo.por_empresa.find((e: Dado) => e.company_id === empA.id);
    const empresaB = tudo.por_empresa.find((e: Dado) => e.company_id === empB.id);
    check("a soma por empresa é a da loja dela", empresaA?.value === lojaA.value && empresaB?.value === lojaB.value && empresaA.cmv === lojaA.cmv, j([empresaA, empresaB]));
    check("o total fecha com as linhas e os índices são recalculados depois de somar", soma([tudo.total], "value") === soma(tudo.linhas, "value") && tudo.total.cmv_sobre_estoque === Math.round((tudo.total.cmv / tudo.total.value) * 100) / 100, j(tudo.total));
    check("o total de A conta 1 zerado (PZ)", lojaA.zerados === 1, String(lojaA.zerados));

    // ------------------------------------------------------------------ ausente não é zero
    console.log("\nSeção 3: ausente não é zero");
    const pn = linha(tudo, "PN", B.loja);
    check("PN com saldo negativo: value nulo, situação negativo", pn?.quantity === -3 && pn.value === null && pn.situacao === "negativo" && pn.cmv_sobre_estoque === null, j(pn));
    const pa = linha(tudo, "PA", A.loja);
    check("PA com saldo e sem custo: unit_cost e value nulos, custo_ausente", pa?.quantity === 5 && pa.unit_cost === null && pa.value === null && pa.situacao === "custo_ausente", j(pa));
    check("os dois ficam fora do valor da loja e são contados", lojaB.value === 12 && lojaB.negativos === 1 && lojaA.custo_ausente === 2 && tudo.total.negativos === 1 && tudo.total.custo_ausente === 2, j([lojaA, lojaB]));
    const gapDe = (v: Dado, key: string) => v.gaps.find((g: Dado) => g.key === key);
    check("as lacunas do estoque contam estoque_custo_ausente (PA e PX) e estoque_negativo (PN)", gapDe(tudo, "estoque_custo_ausente")?.count === 2 && gapDe(tudo, "estoque_negativo")?.count === 1, j(tudo.gaps));
    const chaves = tudo.gaps.map((g: Dado) => g.key);
    check("com um item VENDIDO sem custo (PX): custo_ausente da apuração e estoque_custo_ausente do estoque, uma vez cada, sem chave repetida", gapDe(tudo, "custo_ausente")?.count === 1 && /sem custo: o CMV deles entra como zero/.test(gapDe(tudo, "custo_ausente")?.message) && chaves.filter((c: string) => c === "custo_ausente").length === 1 && chaves.filter((c: string) => c === "estoque_custo_ausente").length === 1 && new Set(chaves).size === chaves.length, j(tudo.gaps));
    check("a lacuna saldo_de_hoje avisa que o estoque é o de hoje", gapDe(tudo, "saldo_de_hoje")?.message === "O estoque é o de hoje; vendas e CMV são do período.");
    check("a loja B (sem regime) traz a lacuna da dedução, a empresa A não", !!gapDe(await lerOk({ company_id: empB.id }), "deducao_nao_informada") && !gapDe(await lerOk({ company_id: empA.id }), "deducao_nao_informada"));

    // ------------------------------------------------------------------ cobertura
    console.log("\nSeção 4: cobertura");
    const pc = linha(tudo, "PC", A.loja);
    check("PC: 30 vendidas em 30 dias e saldo 10 dão média 1 e 10,0 dias", pc?.sold_qty === 30 && pc.daily_avg === 1 && pc.coverage_days === 10, j(pc));
    check("PV: 20 em 30 dias e saldo 10 dão 15,0 dias", pv?.coverage_days === 15, String(pv?.coverage_days));
    const pd = linha(tudo, "PD", A.loja);
    check("PD: devolução maior que a venda no período: sold_qty -3, média e cobertura nulas", pd?.sold_qty === -3 && pd.coverage_days === null && pd.daily_avg === null && pd.quantity === 93, j(pd));
    check("sem venda no período (sold_qty 0): média 0 e cobertura nula", Pure.coberturaEmDias(10, 0, 30).daily_avg === 0 && Pure.coberturaEmDias(10, 0, 30).coverage_days === null && Pure.coberturaEmDias(10, -3, 30).daily_avg === null);
    const futuro = await lerOk({ to: diaDepois(10) });
    check("período que termina depois de hoje conta os dias só até hoje", linha(futuro, "PC", A.loja)?.coverage_days === 10 && linha(futuro, "PC", A.loja)?.daily_avg === 1, j(linha(futuro, "PC", A.loja)));
    const soFuturo = await ler({ from: diaDepois(1), to: diaDepois(10) });
    check("período inteiro depois de hoje: sem média e sem cobertura", soFuturo.ok && soFuturo.data.linhas.length > 0 && soFuturo.data.linhas.every((l: Dado) => l.daily_avg === null && l.coverage_days === null), j(soFuturo.ok ? soFuturo.data.linhas[0] : soFuturo));

    // ------------------------------------------------------------------ sem vendas
    console.log("\nSeção 5: sem vendas");
    const semDe = (v: Dado, k: string, loja = A.loja): Dado => v.sem_vendas.find((s: Dado) => s.emporio_product_id === prods[k].id && s.establishment_id === loja);
    const s1 = semDe(tudo, "PS1");
    check("PS1 entra: saldo 20, última venda de há 60 dias e dias sem vender 60", s1?.quantity === 20 && String(s1.last_sale_at).startsWith(diaAtras(60)) && s1.days_without_sale === 60, j(s1));
    check("PS1: última compra é a não cancelada (a cancelada mais nova não conta)", String(s1?.last_purchase_at).startsWith(diaAtras(45)), j(s1));
    check("PS1: custo unitário 4 e capital 80", s1?.unit_cost === 4 && s1.capital === 80, j(s1));
    const s2 = semDe(tudo, "PS2");
    check("PS2 nunca vendeu: última venda e dias nulos, capital 20", s2 && s2.last_sale_at === null && s2.days_without_sale === null && s2.last_purchase_at === null && s2.capital === 20, j(s2));
    check("sem saldo (PS3) e sem preço (PS4) não entram", !semDe(tudo, "PS3") && !semDe(tudo, "PS4"));
    check("quem vendeu no período (PV, PC) não entra", !semDe(tudo, "PV") && !semDe(tudo, "PC"));
    check("PD (a venda é de antes do período) entra, com a venda de há 40 dias", semDe(tudo, "PD")?.days_without_sale === 40, j(semDe(tudo, "PD")));
    const comPeriodoFuturo = await lerOk({ to: diaDepois(10) });
    check("com o período passando de hoje, os dias vão só até hoje", semDe(comPeriodoFuturo, "PS1")?.days_without_sale === 60, j(semDe(comPeriodoFuturo, "PS1")));
    const antes = await lerOk({ from: diaAtras(100), to: diaAtras(50) });
    check("período mais antigo: PS1 vendeu nele, então sai da lista", !semDe(antes, "PS1") && !!semDe(antes, "PS2"));

    // ------------------------------------------------------------------ relatórios
    console.log("\nSeção 6: o parados dos relatórios é a mesma lista");
    const rel = await Rel.relatorioDeVendasAction(db, dono, periodo);
    if (!rel.ok) throw new Error(`relatório: ${j(rel)}`);
    check("parados é a mesma lista do sem_vendas, na mesma ordem", j(rel.data.parados) === j(tudo.sem_vendas) && rel.data.parados.length >= 3, `${rel.data.parados.length} x ${tudo.sem_vendas.length}`);
    const r1 = rel.data.parados.find((p: Dado) => p.emporio_product_id === prods.PS1.id);
    check("mantém os quatro campos antigos e ganha os novos", !!r1 && r1.name === `M189 PS1 ${stamp}` && r1.establishment_id === A.loja && typeof r1.establishment_name === "string" && r1.quantity === 20 && r1.days_without_sale === 60 && r1.capital === 80, j(r1));

    const unidadeDe = (id: string) => (id === prods.PS2.id ? "litro" : "quilograma");
    const comUnidade = (lista: Dado[]) => lista.length >= 3 && lista.every((i) => i.base_unit === unidadeDe(i.emporio_product_id));
    const unidades = (lista: Dado[]) => j(lista.map((i) => [i.name, i.base_unit ?? null]));
    check("C43: cada item de sem vendas traz a unidade-base do produto", comUnidade(tudo.sem_vendas), unidades(tudo.sem_vendas));
    check("C43: e cada item dos parados do relatório também", comUnidade(rel.data.parados), unidades(rel.data.parados));

    // ------------------------------------------------------------------ escopo e permissão
    console.log("\nSeção 7: escopo e permissão");
    const soA = await lerOk({ company_id: empA.id });
    check("company_id tira a loja de outra empresa", soA.linhas.every((l: Dado) => l.establishment_id === A.loja) && soA.por_loja.length === 1 && soA.por_empresa.length === 1 && !soA.linhas.some((l: Dado) => l.emporio_product_id === prods.PN.id));
    const soLojaB = await lerOk({ establishment_id: B.loja });
    check("loja B: só as linhas da B, sem sem_vendas da A", soLojaB.linhas.every((l: Dado) => l.establishment_id === B.loja) && soLojaB.sem_vendas.every((s: Dado) => s.establishment_id === B.loja));
    const fora = await ler({ company_id: empA.id, establishment_id: B.loja });
    check("loja B com a empresa A: 404 em establishment_id", recusou(fora, 404, "establishment_id"), j(fora));
    const semEmpresa = await ler({ company_id: "nao-existe" });
    check("empresa inexistente: 404 em company_id", recusou(semEmpresa, 404, "company_id"), j(semEmpresa));
    const rVend = await ler({}, vendedor);
    check("o vendedor recebe 403", recusou(rVend, 403), j(rVend));
    const rLongo = await ler({ from: "2024-01-01", to: hojeStr });
    check("período acima de 366 dias: 422 em to", recusou(rLongo, 422, "to"), j(rLongo));
    const t2 = await mkTenant("b");
    const owner2 = await mkUser(t2.id, "own2", "OWNER", papelDeFixture("OWNER"));
    const db2 = prismaForTenant(t2.id) as Dado;
    await runSerializableTenantTransaction(db2, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const r2 = await Res.lerEstoqueDoPeriodoAction(db2, { id: owner2.id, role: "OWNER" }, periodo);
    check("outra conta não vê nada", r2.ok && r2.data.linhas.length === 0 && r2.data.sem_vendas.length === 0 && r2.data.total.value === null, j(r2));

    // ------------------------------------------------------------------ rota
    console.log("\nSeção 8: a rota");
    const login = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokDono = await login(ownerRow.email);
    const tokVend = await login(vendedorRow.email);
    const q = `from=${from}&to=${hojeStr}`;
    const a = await chamar(tokDono, `emporio/result/stock?${q}&company_id=${empA.id}`);
    check("200 com as linhas da empresa A", a.status === 200 && Array.isArray(a.corpo?.data?.linhas) && a.corpo.data.linhas.every((l: Dado) => l.establishment_id === A.loja), j(a).slice(0, 300));
    check("o número da rota é o da action (PV vale 50)", a.corpo?.data?.linhas?.find((l: Dado) => l.emporio_product_id === prods.PV.id)?.value === 50);
    const b = await chamar(tokDono, `emporio/result/stock?from=2026-1&to=${hojeStr}`);
    check("data torta: 422 em from", b.status === 422 && b.corpo?.error?.field === "from", j(b));
    const d = await chamar(tokDono, `emporio/result/stock?${q}&company_id=nao-existe`);
    check("empresa inexistente: 404 em company_id", d.status === 404 && d.corpo?.error?.field === "company_id", j(d));
    const e = await chamar(tokVend, `emporio/result/stock?${q}`);
    check("vendedor: 403", e.status === 403, j(e));
    const f = await chamar("", `emporio/result/stock?${q}`);
    check("sem sessão: 401", f.status === 401, j(f));
    void perto;
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M189 (Módulo 39, Empório): o estoque a custo, a cobertura e o sem vendas passaram." : `\n❌ M189 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
