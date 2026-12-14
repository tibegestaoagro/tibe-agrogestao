import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M185: Módulo 39 (Empório), Documento Mestre, Entrega 7b, Task 1: as linhas apuradas de item e o resultado por item
 * (C128 a C131). Roda: `npm run test:m185`
 *
 * Teste A no item (venda 10.000, dedução 5%, CMV 6.000, despesa da venda 500), ausente não é zero, rateio da
 * despesa da venda antes do filtro, índices depois de somar, devolução no item original, desconto, reposição
 * (a última compra vence, a cancelada não conta), filtros, lacunas, escopo, permissão e rota.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M185: Módulo 39 (Empório), Entrega 7b: o resultado por item\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m185-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const perto = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 0.0051;
const recusou = (r: Dado, status: number, field?: string) => r && r.ok === false && r.status === status && (field === undefined || r.field === field);

async function chamar(tok: string, url: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await import("@/app/api/v1/emporio/result/items/route");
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
  const { CATEGORIA_TAXAS_CARTAO } = await import("@/lib/emporio/cartao");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cli = await import("@/lib/actions/emporio-clientes");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const Cfg = await import("@/lib/actions/emporio-configuracoes-resultado");
  const It = await import("@/lib/actions/emporio-itens");
  const Pure = await import("@/lib/emporio/itens");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const m1 = M.textoDoMes(M.somarMeses(atual, -1));
    const mAtual = M.textoDoMes(atual);
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDaVenda = `${m1}-${String(ultimoDia).padStart(2, "0")}`;
    const vendaEm = meioDia(diaDaVenda);
    const from = `${m1}-01`;
    const periodo = { from, to: hojeStr };

    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M185 ${nome} ${stamp}`, document: `M185${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa A M185" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa B M185" } });
    const mkUser = (tid: string, suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: tid, name: `M185 ${suf}`, email: `m185-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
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
      return { loja: l.data.id as string, conta: c.data.id as string };
    };
    const A = await mkLoja("Loja A", empA.id);
    const B = await mkLoja("Loja B", empB.id);
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedorRow.id, establishment_id: A.loja } });
    const turnoA = await abrirTurnoDeTeste(db, dono, A.loja);
    const turnoB = await abrirTurnoDeTeste(db, dono, B.loja);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const c1 = (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M185 cliente 1", phone: "(65) 99999-1111" } })) as Dado;
    const c2 = (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M185 cliente 2", phone: "(65) 99999-2222" } })) as Dado;

    // Categorias e produtos
    const catDe: Record<string, string> = {};
    for (const n of ["cat1", "cat2", "cat3", "cat4"]) catDe[n] = (await db.productCategory.create({ data: scoped({ name: `M185 ${n}` }) })).id;
    const prods: Record<string, { id: string; pres: string; cat: string }> = {};
    const mkProd = async (k: string, cat: string, brand: string, lojas: { x: { loja: string }; custo: number }[]) => {
      const p = await Cat.criarProdutoEmporioAction(db, dono, { name: `M185 ${k} ${stamp}`, category_id: catDe[cat], base_unit: "quilograma" });
      if (!p.ok) throw new Error(`produto ${k}: ${j(p)}`);
      const ep = await P.emporioProduct.findFirstOrThrow({ where: { id: p.data.id } });
      await P.product.update({ where: { id: ep.product_id }, data: { brand } });
      const pr = await Cat.criarApresentacaoAction(db, dono, p.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
      if (!pr.ok) throw new Error(`apresentação ${k}: ${j(pr)}`);
      for (const l of lojas) {
        const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: l.x.loja, presentation_id: pr.data.id, price: 10 });
        if (!preco.ok) throw new Error(`preço ${k}: ${j(preco)}`);
        const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: l.x.loja, emporio_product_id: p.data.id, sealed: [], loose_qty: 5000, unit_cost: l.custo });
        if (!imp.ok) throw new Error(`implantar ${k}: ${j(imp)}`);
      }
      prods[k] = { id: p.data.id, pres: pr.data.id, cat: catDe[cat] };
    };
    await mkProd("P1", "cat1", "Marca X", [{ x: A, custo: 6 }]);
    await mkProd("P2", "cat2", "Marca Y", [{ x: A, custo: 6 }]);
    await mkProd("P3", "cat3", "MARCA Y", [{ x: A, custo: 6 }]);
    await mkProd("P4", "cat4", "Marca Z", [{ x: B, custo: 9 }]);
    await mkProd("P5", "cat4", "Marca W", [{ x: B, custo: 5 }]);
    await mkProd("P6", "cat1", "marca x", [{ x: A, custo: 6 }]);
    await mkProd("P7", "cat2", "Marca V", [{ x: A, custo: 6 }]);
    await mkProd("P8", "cat2", "Marca V", [{ x: A, custo: 6 }]);

    const vender = async (
      x: { loja: string; conta: string },
      turno: Dado,
      o: { cliente?: string; itens: { k: string; qtd: number; unit_price?: number }[]; dinheiro?: boolean; desconto?: number; vendedor?: string },
    ) => {
      const liquido = o.itens.reduce((s, i) => s + i.qtd * (i.unit_price ?? 10), 0) - (o.desconto ?? 0);
      const r = await Vd.venderAction(db, dono, {
        operation_key: chave("venda"), establishment_id: x.loja, cash_register_id: turno.cash_register_id, customer_id: o.cliente ?? consumidor,
        items: o.itens.map((i) => ({ emporio_product_id: prods[i.k].id, presentation_id: prods[i.k].pres, quantity: i.qtd, ...(i.unit_price ? { unit_price: i.unit_price } : {}) })),
        payments: [o.dinheiro ? { kind: "dinheiro", amount: liquido } : { kind: "pix", amount: liquido, bank_account_id: x.conta }],
        ...(o.desconto ? { order_discount_amount: o.desconto } : {}),
        sold_at: vendaEm,
      } as Dado);
      if (!r.ok) throw new Error(`venda: ${j(r)}`);
      if (o.vendedor) {
        // O vendedor é do cadastro (`EmporioSeller`, Onda C): o ligado ao usuário, criado na primeira vez.
        const cadastro =
          (await P.emporioSeller.findFirst({ where: { tenant_id: t.id, user_id: o.vendedor } })) ??
          (await P.emporioSeller.create({ data: { tenant_id: t.id, name: `M185 vendedor ${o.vendedor.slice(-4)}`, user_id: o.vendedor } }));
        await P.emporioSale.update({ where: { id: r.data.id }, data: { seller_user_id: o.vendedor, seller_id: cadastro.id } });
      }
      return r.data as Dado;
    };
    const taxa = (saleId: string, loja: string, valor: number) =>
      P.financialEntry.create({
        data: { tenant_id: t.id, entry_type: "expense", amount: valor, related_module: "emporio", category: CATEGORIA_TAXAS_CARTAO, related_id: saleId, due_date: diaUtc(diaDaVenda), status: "pending", establishment_id: loja },
      });

    // Dedução: A com 5%; B sem regime nenhum.
    const rg = await Cfg.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: "2020-01-01", regime: "lucro_presumido", sales_deduction_pct: 5 });
    if (!rg.ok) throw new Error(`regime: ${j(rg)}`);

    // As vendas
    const S1 = await vender(A, turnoA, { cliente: c1.id, itens: [{ k: "P1", qtd: 1000 }], vendedor: dono.id });
    await taxa(S1.id, A.loja, 500);
    const S2 = await vender(A, turnoA, { cliente: c1.id, itens: [{ k: "P2", qtd: 100 }, { k: "P3", qtd: 300 }], vendedor: dono.id });
    await taxa(S2.id, A.loja, 400);
    const SB1 = await vender(B, turnoB, { cliente: c2.id, itens: [{ k: "P4", qtd: 100 }], vendedor: vendedor.id });
    await vender(B, turnoB, { cliente: c2.id, itens: [{ k: "P5", qtd: 300 }], vendedor: dono.id });
    const S4 = await vender(A, turnoA, { cliente: c2.id, itens: [{ k: "P6", qtd: 10 }], dinheiro: true, vendedor: vendedor.id });
    const S5 = await vender(A, turnoA, { itens: [{ k: "P7", qtd: 10, unit_price: 9 }], vendedor: dono.id });
    const S6 = await vender(A, turnoA, { itens: [{ k: "P8", qtd: 10 }], desconto: 2, vendedor: dono.id });
    void SB1;

    const itemS4 = await P.emporioSaleItem.findFirstOrThrow({ where: { sale_id: S4.id } });
    const dev = await Vd.devolverAction(db, dono, S4.id, {
      operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: turnoA.cash_register_id, items: [{ sale_item_id: itemS4.id, quantity: 2 }],
    } as Dado);
    if (!dev.ok) throw new Error(`devolução: ${j(dev)}`);

    // Compras de P1 (fornecedor F1): a mais recente vence, a cancelada não conta.
    const F1 = await P.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: `M185 Fornecedor ${stamp}` } });
    const compra = (diasAtras: number, custo: number, cancelada = false) =>
      P.emporioPurchase.create({
        data: {
          tenant_id: t.id, establishment_id: A.loja, supplier_id: F1.id, operation_key: chave("compra"), purchased_at: new Date(Date.now() - diasAtras * DIA),
          ...(cancelada ? { canceled_at: new Date() } : {}),
          items: { create: [{ tenant_id: t.id, emporio_product_id: prods.P1.id, quantity: 100, base_quantity: 100, item_total: custo * 100, freight_share: 0, unit_cost: custo }] },
        },
      }) as Promise<Dado>;
    await compra(10, 5);
    const cNova = await compra(5, 6.5);
    await compra(1, 99, true);

    // Uma despesa variável do período que não é de venda, e uma fixa que não conta como variável.
    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const mkCentro = async (nome: string, behavior: string) => {
      const c = await Cus.criarCentroAction(db, dono, { name: nome, parent_id: raizD });
      if (!c.ok) throw new Error(`centro: ${j(c)}`);
      const k = await Cus.classificarCentroAction(db, dono, c.data.id, { valid_from: "2020-01-01", behavior, nature: "operacional" } as Dado);
      if (!k.ok) throw new Error(`classificar: ${j(k)}`);
      return c.data.id as string;
    };
    const cVar = await mkCentro("Comissão M185", "variavel");
    const cFix = await mkCentro("Aluguel M185", "fixo");
    const lanc = (centro: string, valor: number) =>
      P.financialEntry.create({
        data: { tenant_id: t.id, entry_type: "expense", amount: valor, related_module: "emporio", due_date: diaUtc(`${m1}-10`), status: "pending", establishment_id: A.loja, emporio_cost_center_id: centro, emporio_manual_description: "M185" },
      });
    await lanc(cVar, 77);
    await lanc(cFix, 300);

    const ler = async (extra: Dado = {}, ator: Dado = dono) => It.lerResultadoPorItemAction(db, ator, { ...periodo, ...extra });
    const lerOk = async (extra: Dado = {}) => {
      const r = await ler(extra);
      if (!r.ok) throw new Error(`leitura: ${j(r)}`);
      return r.data as Dado;
    };
    const item = (v: Dado, k: string): Dado => v.itens.find((i: Dado) => i.id === prods[k].id);
    const ids = (v: Dado) => new Set<string>(v.itens.map((i: Dado) => i.id));
    const mesmos = (v: Dado, ks: string[]) => ids(v).size === ks.length && ks.every((k) => ids(v).has(prods[k].id));

    // ------------------------------------------------------------------ 1: teste A no item
    console.log("Seção 1: o teste A no item (venda 10.000, dedução 5%, CMV 6.000, despesa da venda 500)");
    const tudo = await lerOk();
    const p1 = item(tudo, "P1");
    check("vendido 10.000, dedução 500, receita líquida 9.500", p1?.vendido === 10000 && p1.deducoes === 500 && p1.receita_liquida === 9500, j(p1));
    check("CMV 6.000, lucro bruto 3.500, despesa variável 500, contribuição 3.000", p1?.cmv === 6000 && p1.lucro_bruto === 3500 && p1.variavel === 500 && p1.contribuicao === 3000);
    check("markup 66,67% (fator 1,6667) e margem de contribuição 30%", p1?.markup_pct === 66.67 && p1.markup_fator === 1.6667 && p1.margem_contribuicao_pct === 30 && p1.margem_bruta_pct === 35, j([p1?.markup_pct, p1?.markup_fator, p1?.margem_contribuicao_pct]));
    check("quantidade 1000 e preço médio 10", p1?.quantity === 1000 && p1.preco_medio === 10);
    check("a empresa A tem dedução: item sem a marca sem_deducoes", p1?.sem_deducoes === false);

    // ------------------------------------------------------------------ 2: ausente não é zero
    console.log("\nSeção 2: sem regime, a ausência não vira zero (A17)");
    const soB = await lerOk({ company_id: empB.id });
    const p4 = item(soB, "P4");
    check("a empresa B só tem os itens da loja B", mesmos(soB, ["P4", "P5"]), j([...ids(soB)]));
    check("dedução nula, receita líquida igual ao vendido, sem_deducoes", p4?.deducoes === null && p4.receita_liquida === p4.vendido && p4.sem_deducoes === true && soB.sem_deducoes === true && soB.total.deducoes === null, j(p4));
    check("a lacuna cita a dedução", soB.gaps.some((g: Dado) => g.key === "deducao_nao_informada"), j(soB.gaps));
    const soA = await lerOk({ company_id: empA.id });
    check("a empresa A não traz a lacuna da dedução nem itens da B", !soA.gaps.some((g: Dado) => g.key === "deducao_nao_informada") && soA.sem_deducoes === false && !ids(soA).has(prods.P4.id));
    const r404 = await ler({ company_id: "nao-existe" });
    check("empresa inexistente: 404 em company_id", recusou(r404, 404, "company_id"), j(r404));

    // ------------------------------------------------------------------ 3: rateio antes do filtro
    console.log("\nSeção 3: a despesa da venda é rateada antes do filtro");
    const p2 = item(tudo, "P2");
    const p3 = item(tudo, "P3");
    check("sem filtro: taxa 400 repartida 100 e 300 pelo valor dos itens", p2?.variavel === 100 && p3?.variavel === 300, j([p2?.variavel, p3?.variavel]));
    const soCat2 = await lerOk({ category_id: prods.P2.cat });
    check("com o filtro de categoria, o P2 guarda a parte dele (100) e não ganha os 400", item(soCat2, "P2")?.variavel === 100 && !ids(soCat2).has(prods.P3.id), j(item(soCat2, "P2")));

    // ------------------------------------------------------------------ 4: índices depois de somar
    console.log("\nSeção 4: os índices nascem depois da soma");
    const cat4 = await lerOk({ category_id: prods.P4.cat });
    check("margens por produto: 10% e 50%", item(cat4, "P4")?.margem_bruta_pct === 10 && item(cat4, "P5")?.margem_bruta_pct === 50, j([item(cat4, "P4")?.margem_bruta_pct, item(cat4, "P5")?.margem_bruta_pct]));
    check("a margem do total é 40% (lucro 1.600 sobre 4.000), não a média 30%", cat4.total.vendido === 4000 && cat4.total.lucro_bruto === 1600 && cat4.total.margem_bruta_pct === 40, j(cat4.total));
    const porCat = await lerOk({ group_by: "categoria" });
    const somaDosProdutos = (cat: string) =>
      Object.entries(prods).filter(([, p]) => p.cat === cat).reduce((s, [k]) => s + Math.round((item(tudo, k)?.vendido ?? 0) * 100), 0);
    check(
      "o total por categoria é a soma dos produtos dela (vendido e lucro)",
      Object.keys(catDe).every((c) => {
        const g = porCat.itens.find((i: Dado) => i.id === catDe[c]);
        const lucro = Object.entries(prods).filter(([, p]) => p.cat === catDe[c]).reduce((s, [k]) => s + Math.round((item(tudo, k)?.lucro_bruto ?? 0) * 100), 0);
        return g && Math.round(g.vendido * 100) === somaDosProdutos(catDe[c]) && Math.round(g.lucro_bruto * 100) === lucro;
      }),
      j(porCat.itens.map((i: Dado) => [i.name, i.vendido])),
    );
    check("por categoria vem sem reposição e o nome é o da categoria", porCat.itens.every((i: Dado) => i.replacement === undefined && /M185 cat/.test(i.name)));
    check("o total geral é igual nos dois agrupamentos e as participações fecham em 100", porCat.total.vendido === tudo.total.vendido && Math.abs(tudo.itens.reduce((s: number, i: Dado) => s + (i.part_vendido_pct ?? 0), 0) - 100) < 0.2);
    const pura = Pure.somarLinhas(
      [
        { emporio_product_id: "a", category_id: "c", brand: null, customer_id: null, seller_user_id: null, seller_id: null, establishment_id: "l", company_id: "e", mes: "2026-01", qty: 1, brutoCent: 1000, descontoCent: 0, devolvidoCent: 0, deducaoCent: 0, cmvCent: 900, variavelCent: 0, custo_estimado: false, custo_ausente: false, sale_id: "s1", troca: false },
        { emporio_product_id: "b", category_id: "c", brand: null, customer_id: null, seller_user_id: null, seller_id: null, establishment_id: "l", company_id: "e", mes: "2026-01", qty: 3, brutoCent: 3000, descontoCent: 0, devolvidoCent: 0, deducaoCent: 0, cmvCent: 1500, variavelCent: 0, custo_estimado: false, custo_ausente: false, sale_id: "s2", troca: false },
      ],
      "cliente",
    );
    check("somarLinhas por cliente: um grupo só (sem cliente) com margem 40", pura.grupos.length === 1 && pura.grupos[0].key === "sem_cliente" && pura.total.margem_bruta_pct === 40);

    // ------------------------------------------------------------------ 5: devolução
    console.log("\nSeção 5: a devolução sai no mês dela, com o cliente e o vendedor da venda original");
    const cheio = await lerOk({ emporio_product_id: prods.P6.id });
    check("período inteiro: vendido 80 (100 menos 20 devolvidos), CMV 48, quantidade 8", item(cheio, "P6")?.vendido === 80 && item(cheio, "P6").devolvido === 20 && item(cheio, "P6").cmv === 48 && item(cheio, "P6").quantity === 8, j(item(cheio, "P6")));
    const soAgora = await It.lerResultadoPorItemAction(db, dono, { from: `${mAtual}-01`, to: hojeStr, emporio_product_id: prods.P6.id });
    const devLinha = soAgora.ok ? item(soAgora.data, "P6") : null;
    check("só o mês da devolução: a linha é negativa (vendido -20, CMV -12, quantidade -2, dedução -1)", !!devLinha && devLinha.vendido === -20 && devLinha.cmv === -12 && devLinha.quantity === -2 && devLinha.deducoes === -1, j(devLinha));
    const doCliente = await It.lerResultadoPorItemAction(db, dono, { from: `${mAtual}-01`, to: hojeStr, customer_id: c2.id });
    const doVendedor = await It.lerResultadoPorItemAction(db, dono, { from: `${mAtual}-01`, to: hojeStr, seller_user_id: vendedor.id });
    check("filtrar pelo cliente e pelo vendedor da venda original acha a devolução", doCliente.ok && doVendedor.ok && !!item(doCliente.data, "P6") && !!item(doVendedor.data, "P6"));
    const apur = await It.apurarLinhasDoPeriodo(db, dono, { from: `${mAtual}-01`, to: hojeStr, establishment_id: A.loja });
    const linhaDev = apur.ok ? apur.data.linhas.find((l: Dado) => l.emporio_product_id === prods.P6.id) : null;
    check("a linha traz a venda original (sale_id) e não é troca", !!linhaDev && linhaDev.sale_id === S4.id && linhaDev.troca === false && linhaDev.seller_user_id === vendedor.id && linhaDev.mes === mAtual, j(linhaDev));

    // ------------------------------------------------------------------ 6: desconto
    console.log("\nSeção 6: desconto na linha e no total");
    const p7 = item(tudo, "P7");
    const p8 = item(tudo, "P8");
    check("desconto na linha (preço 9 sobre 10): bruto 100, desconto 10, vendido 90", p7?.bruto === 100 && p7.desconto === 10 && p7.vendido === 90, j(p7));
    check("desconto no total (2 rateado na linha): bruto 100, desconto 2, vendido 98", p8?.bruto === 100 && p8.desconto === 2 && p8.vendido === 98, j(p8));
    const liquidos = await P.emporioSale.findMany({ where: { id: { in: [S5.id, S6.id] } }, select: { net_amount: true } });
    const somaLiquidos = liquidos.reduce((s: number, v: Dado) => s + Number(v.net_amount), 0);
    check("bruto menos desconto fecha com o líquido das vendas", perto(p7.bruto - p7.desconto + (p8.bruto - p8.desconto), somaLiquidos), `${somaLiquidos}`);

    // ------------------------------------------------------------------ 7: reposição
    console.log("\nSeção 7: reposição (a última compra não cancelada)");
    const rep = p1?.replacement;
    check("a compra mais recente vence (6,50), a cancelada de 99 é ignorada", rep && rep.unit_cost === 6.5 && rep.purchase_id === cNova.id && rep.source === "ultima_compra", j(rep));
    check("traz fornecedor, loja e data", rep?.supplier_name === F1.name && /Loja A/.test(rep?.establishment_name ?? "") && rep?.date === M.diaDoInstante(cNova.purchased_at), j(rep));
    check("ao lado, o custo congelado (6)", p1?.unit_cost_frozen === 6);
    check("sem compra, replacement é null", p2?.replacement === null);

    // ------------------------------------------------------------------ 8: filtros
    console.log("\nSeção 8: filtros");
    check("fornecedor: só o produto comprado dele", mesmos(await lerOk({ supplier_id: F1.id }), ["P1"]));
    check("marca (sem caixa): 'marca x' acha P1 e P6", mesmos(await lerOk({ brand: "MARCA X" }), ["P1", "P6"]));
    check("cliente 1: P1, P2 e P3", mesmos(await lerOk({ customer_id: c1.id }), ["P1", "P2", "P3"]));
    check("vendedor: P4 e P6 (a devolução também é da venda dele)", mesmos(await lerOk({ seller_user_id: vendedor.id }), ["P4", "P6"]));
    const cadastroDoVendedor = await P.emporioSeller.findFirst({ where: { tenant_id: t.id, user_id: vendedor.id } });
    check("vendedor pelo cadastro (seller_id): os mesmos P4 e P6", mesmos(await lerOk({ seller_id: cadastroDoVendedor.id }), ["P4", "P6"]));
    check("seller_id de ninguém: nenhum item", mesmos(await lerOk({ seller_id: "inexistente" }), []));
    check("produto: só ele", mesmos(await lerOk({ emporio_product_id: prods.P3.id }), ["P3"]));
    // Correção 3: busca por trecho do nome. P1 e P2 passam a ter "ra" no nome; o P3 não.
    for (const [k, nome] of [["P1", "M185 Ração"], ["P2", "M185 Mistura"]] as const) {
      const ep = await P.emporioProduct.findFirstOrThrow({ where: { id: prods[k].id } });
      await P.product.update({ where: { id: ep.product_id }, data: { name: `${nome} ${stamp}` } });
    }
    const buscaRa = await lerOk({ product_search: "ra" });
    check("busca 'ra': acha P1 e P2 e não o P3", mesmos(buscaRa, ["P1", "P2"]), j([...ids(buscaRa)]));
    const buscaRA = await lerOk({ product_search: "  RA " });
    check("maiúscula e minúscula (e espaços nas pontas) dão o mesmo resultado", mesmos(buscaRA, ["P1", "P2"]));
    check(
      "o total.vendido é a soma dos dois itens",
      buscaRa.total.vendido === item(buscaRa, "P1").vendido + item(buscaRa, "P2").vendido && buscaRa.total.vendido < tudo.total.vendido,
      j([buscaRa.total.vendido, tudo.total.vendido]),
    );
    check("busca vazia ou só espaços é o mesmo que sem filtro", (await lerOk({ product_search: "   " })).itens.length === tudo.itens.length);
    check("a busca guarda a despesa rateada sobre todos os itens da venda", item(buscaRa, "P2")?.variavel === item(tudo, "P2")?.variavel);
    check("mais de 80 caracteres: 422 em product_search", recusou(await ler({ product_search: "a".repeat(81) }), 422, "product_search"));
    check("80 caracteres passam", (await ler({ product_search: "a".repeat(80) })).ok === true);
    const r404f = await ler({ supplier_id: "nao-existe" });
    check("fornecedor inexistente: 404 em supplier_id", recusou(r404f, 404, "supplier_id"));
    check("group_by inválido: 422 em group_by", recusou(await ler({ group_by: "x" }), 422, "group_by"));
    const op = tudo.opcoes;
    check("as opções trazem categorias, marcas, fornecedores, vendedores e clientes do escopo", op.categorias.length === 4 && op.marcas.length === 5 && op.fornecedores.some((f: Dado) => f.id === F1.id) && op.vendedores.length === 2 && op.clientes.length === 3, j({ c: op.categorias.length, m: op.marcas, v: op.vendedores.length, cl: op.clientes.length }));

    // ------------------------------------------------------------------ 9: lacunas
    console.log("\nSeção 9: lacunas");
    const gap = (v: Dado, k: string) => v.gaps.find((g: Dado) => g.key === k);
    check("variaveis_nao_rateadas: só a despesa variável solta (77); a fixa e as da venda ficam fora", gap(tudo, "variaveis_nao_rateadas")?.total === 77 && gap(tudo, "variaveis_nao_rateadas")?.count === 1, j(gap(tudo, "variaveis_nao_rateadas")));
    check("sem item sem custo, sem a lacuna custo_ausente", !gap(tudo, "custo_ausente"));
    await P.emporioSaleItem.updateMany({ where: { sale_id: S6.id }, data: { unit_cost: null } });
    await P.emporioSaleItem.updateMany({ where: { sale_id: S5.id }, data: { cost_estimated: true } });
    const comLacuna = await lerOk();
    check("custo_ausente: 1 item, e o item sai marcado com o CMV zero", gap(comLacuna, "custo_ausente")?.count === 1 && item(comLacuna, "P8").custo_ausente === true && item(comLacuna, "P8").cmv === 0, j(gap(comLacuna, "custo_ausente")));
    check("custo ausente: o custo congelado por unidade é null, não 0 (A17)", item(comLacuna, "P8").unit_cost_frozen === null, j(item(comLacuna, "P8").unit_cost_frozen));
    check("custo_estimado: 1 item",gap(comLacuna, "custo_estimado")?.count === 1 && item(comLacuna, "P7").custo_estimado === true);

    // ------------------------------------------------------------------ 10: escopo e permissão
    console.log("\nSeção 10: escopo e permissão");
    const soLojaA = await lerOk({ establishment_id: A.loja });
    check("loja A: sem os itens da loja B", !ids(soLojaA).has(prods.P4.id) && ids(soLojaA).has(prods.P1.id));
    check("a loja de outra empresa não entra com company_id", !ids(soA).has(prods.P5.id));
    const lojaForaDaEmpresa = await ler({ company_id: empA.id, establishment_id: B.loja });
    check("loja B com a empresa A: 404 em establishment_id", recusou(lojaForaDaEmpresa, 404, "establishment_id"), j(lojaForaDaEmpresa));
    const rVend = await ler({}, vendedor);
    check("o vendedor recebe 403", recusou(rVend, 403), j(rVend));
    const t2 = await mkTenant("b");
    const owner2 = await mkUser(t2.id, "own2", "OWNER", papelDeFixture("OWNER"));
    const db2 = prismaForTenant(t2.id) as Dado;
    await runSerializableTenantTransaction(db2, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const r2 = await It.lerResultadoPorItemAction(db2, { id: owner2.id, role: "OWNER" }, periodo);
    check("outra conta não vê nada", r2.ok && r2.data.itens.length === 0 && r2.data.total.vendido === 0, j(r2));
    const rLongo = await ler({ from: "2024-01-01", to: hojeStr });
    check("período acima de 366 dias: 422 em to", recusou(rLongo, 422, "to"));

    // ------------------------------------------------------------------ 11: rota
    console.log("\nSeção 11: a rota");
    const login = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokDono = await login(ownerRow.email);
    const tokVend = await login(vendedorRow.email);
    const q = `from=${from}&to=${hojeStr}`;
    const a = await chamar(tokDono, `emporio/result/items?${q}&brand=Marca%20X`);
    check("200 com os itens filtrados", a.status === 200 && Array.isArray(a.corpo?.data?.itens) && a.corpo.data.itens.length === 2, j(a).slice(0, 300));
    check("o número da rota é o da action (P1 vendido 10.000)", a.corpo?.data?.itens?.find((i: Dado) => i.id === prods.P1.id)?.vendido === 10000);
    const busca = await chamar(tokDono, `emporio/result/items?${q}&product_search=ra`);
    check("a rota aceita product_search", busca.status === 200 && busca.corpo?.data?.itens?.length === 2, j(busca).slice(0, 300));
    const buscaLonga = await chamar(tokDono, `emporio/result/items?${q}&product_search=${"a".repeat(81)}`);
    check("a rota recusa 81 caracteres: 422 em product_search", buscaLonga.status === 422 && buscaLonga.corpo?.error?.field === "product_search", j(buscaLonga));
    const b = await chamar(tokDono, `emporio/result/items?from=2026-1&to=${hojeStr}`);
    check("data torta: 422 em from", b.status === 422 && b.corpo?.error?.field === "from", j(b));
    const c = await chamar(tokDono, `emporio/result/items?${q}&group_by=marca`);
    check("group_by torto: 422 em group_by", c.status === 422 && c.corpo?.error?.field === "group_by", j(c));
    const d = await chamar(tokDono, `emporio/result/items?${q}&company_id=nao-existe`);
    check("empresa inexistente: 404 em company_id", d.status === 404 && d.corpo?.error?.field === "company_id", j(d));
    const e = await chamar(tokVend, `emporio/result/items?${q}`);
    check("vendedor: 403", e.status === 403, j(e));
    const f = await chamar("", `emporio/result/items?${q}`);
    check("sem sessão: 401", f.status === 401, j(f));

    // ------------------------------------------------------------------ 12: troca
    console.log("\nSeção 12: a venda nova da troca leva troca = true");
    await mkProd("P9", "cat1", "Marca T", [{ x: A, custo: 6 }]);
    const S7 = await vender(A, turnoA, { itens: [{ k: "P9", qtd: 5 }], dinheiro: true });
    const itemS7 = await P.emporioSaleItem.findFirstOrThrow({ where: { sale_id: S7.id } });
    const tr = await Vd.trocarAction(db, dono, S7.id, {
      operation_key: chave("troca"), cash_register_id: turnoA.cash_register_id, items_devolvidos: [{ sale_item_id: itemS7.id, quantity: 1 }],
      venda: { customer_id: consumidor, items: [{ emporio_product_id: prods.P9.id, presentation_id: prods.P9.pres, quantity: 1 }], payments: [] },
    } as Dado);
    check("a troca foi feita", tr.ok, j(tr));
    const apurT = await It.apurarLinhasDoPeriodo(db, dono, { ...periodo, establishment_id: A.loja });
    const linhasP9 = apurT.ok ? apurT.data.linhas.filter((l: Dado) => l.emporio_product_id === prods.P9.id) : [];
    const daNova = linhasP9.filter((l: Dado) => l.troca === true);
    const demais = linhasP9.filter((l: Dado) => l.troca === false);
    check("uma linha da venda nova da troca (troca true, venda diferente da original)", daNova.length === 1 && daNova[0].sale_id !== S7.id && daNova[0].qty === 1, j(linhasP9.map((l: Dado) => [l.sale_id === S7.id, l.troca, l.qty])));
    check("as da venda comum (e a da devolução, da venda original) saem com troca false", demais.length === 2 && demais.every((l: Dado) => l.sale_id === S7.id), j(demais.map((l: Dado) => [l.sale_id === S7.id, l.qty])));

    // ------------------------------------------------------------------ 13: frete pago ligado à venda
    console.log("\nSeção 13: o frete pago ligado à venda entra na despesa variável dos itens dela");
    await mkProd("P10", "cat2", "Marca F", [{ x: A, custo: 6 }]);
    await mkProd("P11", "cat2", "Marca F", [{ x: A, custo: 6 }]);
    const rf = await Vd.venderAction(db, dono, {
      operation_key: chave("vfrete"), establishment_id: A.loja, cash_register_id: turnoA.cash_register_id, customer_id: consumidor,
      items: [
        { emporio_product_id: prods.P10.id, presentation_id: prods.P10.pres, quantity: 100 },
        { emporio_product_id: prods.P11.id, presentation_id: prods.P11.pres, quantity: 300 },
      ],
      payments: [{ kind: "pix", amount: 4020, bank_account_id: A.conta }], freight_amount: 20, sold_at: vendaEm,
    } as Dado);
    if (!rf.ok) throw new Error(`venda com frete: ${j(rf)}`);
    const tituloFrete = (await P.financialEntry.findFirstOrThrow({ where: { tenant_id: t.id, related_id: rf.data.id, entry_type: "expense", category: "Frete de entrega" } })) as Dado;
    const fretePago = Number(tituloFrete.amount);
    check("a venda gerou o frete pago (título de despesa ligado à venda)", fretePago > 0, String(fretePago));
    const comFrete = await lerOk();
    const f10 = item(comFrete, "P10");
    const f11 = item(comFrete, "P11");
    check("o frete pago foi repartido pelo valor dos itens (1/4 e 3/4) e a soma fecha", !!f10 && !!f11 && perto(f10.variavel + f11.variavel, fretePago) && perto(f10.variavel, fretePago / 4) && perto(f11.variavel, (fretePago * 3) / 4), j([f10?.variavel, f11?.variavel, fretePago]));
    check("e o frete pago não aparece como despesa variável não rateada", (comFrete.gaps.find((g: Dado) => g.key === "variaveis_nao_rateadas")?.total ?? 0) === 77);
    // ------------------------------------------------------------------ 14: mês fechado (por último: fechar m1 trava novas vendas nele)
    console.log("\nSeção 14: a lacuna mes_fechado");
    const Fe = await import("@/lib/actions/emporio-fechamentos");
    check("antes de fechar, sem a lacuna", !(await lerOk()).gaps.some((g: Dado) => g.key === "mes_fechado"));
    const fecho = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empA.id, month: m1 });
    check("fechar o resultado econômico de m1 da empresa A", fecho.ok, j(fecho));
    const comFecho = await lerOk();
    const gFecho = comFecho.gaps.find((g: Dado) => g.key === "mes_fechado");
    check("com m1 fechado dentro do período, a lacuna aparece", !!gFecho && /congela só o quadro e a DRE/.test(gFecho.message), j(comFecho.gaps));
    check("o item continua calculado agora (P1 vendido 10.000)", item(comFecho, "P1")?.vendido === 10000);
    const soAtual = await It.lerResultadoPorItemAction(db, dono, { from: `${mAtual}-01`, to: hojeStr });
    check("período sem mês fechado: sem a lacuna", soAtual.ok && !soAtual.data.gaps.some((g: Dado) => g.key === "mes_fechado"), j(soAtual.ok ? soAtual.data.gaps : soAtual));
    const soB2 = await lerOk({ company_id: empB.id });
    check("a empresa B (sem fechamento) não leva a lacuna mesmo com m1 no período", !soB2.gaps.some((g: Dado) => g.key === "mes_fechado"));

  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M185 (Módulo 39, Empório): o resultado por item passou." : `\n❌ M185 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
