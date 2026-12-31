import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M182: Módulo 39 (Empório), Documento Mestre, Entrega 7a, Task 2: a DRE de competência (C122, C123, C125) e o teste A.
 * Roda: `npm run test:m182`
 *
 * Teste A do documento (venda 10.000, dedução de 5%, CMV 6.000, variável 500), ausente não é zero (A17), a classificação
 * dos lançamentos pelo subcentro e a exceção, nada contado duas vezes (compra de mercadoria, fiado, frete, diferença
 * de caixa e de entrega), subcentros, escopo e permissão, mês fechado (retrato com `dre.versao 2`), origem e rota.
 * O quadro da aba Resultado não muda: quem prova são as suítes m178 e m179 e as do Resultado.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M182: Módulo 39 (Empório), Entrega 7a: a DRE de competência e o teste A\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m182-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const recusou = (r: Dado, status: number, field?: string, code?: string) =>
  r && r.ok === false && r.status === status && (field === undefined || r.field === field) && (code === undefined || r.code === code);
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);
const linha = (v: Dado, key: string): Dado => v?.lines?.find((l: Dado) => l.key === key);
const valor = (v: Dado, key: string) => linha(v, key)?.amount;
const temGap = (v: Dado, key: string) => (v?.gaps ?? []).some((g: Dado) => g.key === key);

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
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const Cfg = await import("@/lib/actions/emporio-configuracoes-resultado");
  const Fe = await import("@/lib/actions/emporio-fechamentos");
  const Dre = await import("@/lib/actions/emporio-dre");
  const Res = await import("@/lib/actions/emporio-resultado");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  void scoped;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const m1 = M.textoDoMes(M.somarMeses(atual, -1));
    const m2 = M.textoDoMes(M.somarMeses(atual, -2));
    const mAtual = M.textoDoMes(atual);
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const vendaEm = meioDia(`${m1}-${String(ultimoDia).padStart(2, "0")}`);

    const t = await prisma.tenant.create({
      data: { name: `M182 ${stamp}`, document: `M182${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa A M182" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa B M182" } });
    const empC = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa C M182" } });
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M182 ${suf}`, email: `m182-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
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
      const c = await Cx.criarContaAction(db, dono, { name: `Conta ${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      const px = await Cx.definirContaPixAction(db, dono, l.data.id, { bank_account_id: c.data.id });
      if (!px.ok) throw new Error(`pix: ${j(px)}`);
      return { loja: l.data.id as string, conta: c.data.id as string };
    };
    const A = await mkLoja("Loja A", empA.id);
    const B = await mkLoja("Loja B", empB.id);
    const C = await mkLoja("Loja C", empC.id);
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorRow.id, establishment_id: C.loja } });

    const cat = await db.productCategory.create({ data: scoped({ name: "M182 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M182 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    for (const x of [A, B, C]) {
      const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: x.loja, presentation_id: pres.data.id, price: 10 });
      if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
      const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: x.loja, emporio_product_id: prod.data.id, sealed: [], loose_qty: 5000, unit_cost: 6 });
      if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    }
    const turnoA = await abrirTurnoDeTeste(db, dono, A.loja);
    const turnoB = await abrirTurnoDeTeste(db, dono, B.loja);
    const turnoC = await abrirTurnoDeTeste(db, dono, C.loja);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const cliente = (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M182 cliente", phone: "(65) 99999-1234" } })) as Dado;

    const vender = async (x: { loja: string; conta: string }, turno: Dado, o: { qtd: number; kind?: "pix" | "fiado"; freight?: number }) => {
      const total = o.qtd * 10 + (o.freight ?? 0);
      const kind = o.kind ?? "pix";
      const r = await Vd.venderAction(db, dono, {
        operation_key: chave("venda"), establishment_id: x.loja, cash_register_id: turno.cash_register_id, customer_id: kind === "fiado" ? cliente.id : consumidor,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: o.qtd }],
        payments: [kind === "pix" ? { kind: "pix", amount: total, bank_account_id: x.conta } : { kind: "fiado", amount: total }],
        ...(o.freight ? { freight_amount: o.freight } : {}),
        sold_at: vendaEm,
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparo: ${j(r)}`);
      return r.data as Dado;
    };

    // Subcentros e classificações (Empresa C e A).
    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const raizR = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "receita" } })).id as string;
    const mkCentro = async (nome: string, pai: string) => {
      const c = await Cus.criarCentroAction(db, dono, { name: nome, parent_id: pai });
      if (!c.ok) throw new Error(`centro ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const classificar = async (id: string, desde: string, o: Dado) => {
      const r = await Cus.classificarCentroAction(db, dono, id, { valid_from: desde, ...o });
      if (!r.ok) throw new Error(`classificar: ${j(r)}`);
    };
    const gOcupacao = await mkCentro("Ocupação", raizD);
    const cAluguel = await mkCentro("Aluguel", gOcupacao);
    const cEnergia = await mkCentro("Energia", gOcupacao);
    const cFixo = await mkCentro("Fixo avulso", raizD);
    const cMuda = await mkCentro("Muda de comportamento", raizD);
    const cDeprec = await mkCentro("Depreciação", raizD);
    const cFin = await mkCentro("Juros bancários", raizD);
    const cTrib = await mkCentro("IRPJ", raizD);
    const cSemNat = await mkCentro("Sem natureza", raizD);
    const cVar = await mkCentro("Comissão", raizD);
    const cRec = await mkCentro("Aluguel de espaço", raizR);
    const desde = "2020-01-01";
    await classificar(cAluguel, desde, { behavior: "fixo", nature: "operacional" });
    await classificar(cEnergia, desde, { behavior: "fixo", nature: "operacional" });
    await classificar(cFixo, desde, { behavior: "fixo", nature: "operacional" });
    await classificar(cMuda, desde, { behavior: "fixo", nature: "operacional" });
    await classificar(cMuda, `${m1}-01`, { behavior: "variavel", nature: "operacional" });
    await classificar(cDeprec, desde, { behavior: "fixo", nature: "operacional", cash: false });
    await classificar(cFin, desde, { behavior: "variavel", nature: "financeira" });
    await classificar(cTrib, desde, { behavior: "fixo", nature: "tributaria_resultado" });
    await classificar(cSemNat, desde, { behavior: "fixo" });
    await classificar(cVar, desde, { behavior: "variavel", nature: "operacional" });
    const sistema = async (k: string) => (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, k as Parameters<typeof E.idDoCentroDeSistema>[1]))) as string;
    const nFrete = await sistema("frete");
    await classificar(nFrete, desde, { behavior: "variavel", nature: "operacional" });
    const nAClassificar = await sistema("a_classificar");
    const nMercadorias = await sistema("mercadorias");
    const nVendas = await sistema("vendas");
    const nFalta = await sistema("diferenca_caixa_falta");

    const lanc = (o: { centro: string; valor: number; dia: string; tipo?: "expense" | "income"; loja?: string | null; empresa?: string | null; desc?: string; status?: string }) =>
      P.financialEntry.create({
        data: {
          tenant_id: t.id, entry_type: o.tipo ?? "expense", amount: o.valor, related_module: "emporio", due_date: diaUtc(o.dia), status: o.status ?? "pending",
          establishment_id: o.loja === undefined ? C.loja : o.loja, emporio_company_id: o.empresa ?? null, emporio_cost_center_id: o.centro, emporio_manual_description: o.desc ?? "Lançamento M182",
        },
      }) as Promise<Dado>;
    const dreDe = (scope: string, id: string | undefined, from: string, to = from, ator: Dado = dono) =>
      Dre.lerDreAction(db, ator, { scope, id, from, to, regime: "competencia" });
    const dreOk = async (scope: string, id: string | undefined, from: string, to = from) => {
      const r = await dreDe(scope, id, from, to);
      if (!r.ok) throw new Error(`DRE ${scope}: ${j(r)}`);
      return r.data as Dado;
    };

    // Regras de dedução: A com 5% (teste A), C com 0% informado, B sem regra nenhuma.
    for (const [emp, pct] of [[empA.id, 5], [empC.id, 0]] as const) {
      const r = await Cfg.salvarRegimeAction(db, dono, { company_id: emp, valid_from: "2020-01-01", regime: "lucro_presumido", sales_deduction_pct: pct });
      if (!r.ok) throw new Error(`regime: ${j(r)}`);
    }

    // ------------------------------------------------------------------ seção 1: o teste A
    console.log("Seção 1: o teste A do documento (venda 10.000, dedução 5%, CMV 6.000, variável 500)");
    const vendaA = await vender(A, turnoA, { qtd: 1000 });
    await lanc({ centro: cVar, valor: 500, dia: `${m1}-10`, loja: A.loja, desc: "Comissão do mês" });
    const a1 = await dreOk("empresa", empA.id, m1);
    check("valor bruto e valor vendido 10.000", valor(a1, "valor_bruto") === 10000 && valor(a1, "valor_vendido") === 10000, j(a1.lines.slice(0, 4)));
    check("deduções 500 (5%)", valor(a1, "deducoes") === 500 && linha(a1, "deducoes").pct === 5, j(linha(a1, "deducoes")));
    check("receita líquida 9.500", valor(a1, "receita_liquida") === 9500);
    check("CMV 6.000 e lucro bruto 3.500", valor(a1, "cmv") === 6000 && valor(a1, "lucro_bruto") === 3500);
    check("markup: fator 1,6667 e 66,67%", a1.markup.factor === 1.6667 && a1.markup.pct === 66.67, j(a1.markup));
    check("despesas variáveis 500 e contribuição 3.000", valor(a1, "despesas_variaveis") === 500 && valor(a1, "contribuicao") === 3000);
    check("margem de contribuição 30% (sobre o valor vendido)", linha(a1, "contribuicao").pct === 30, j(linha(a1, "contribuicao")));
    check("EBITDA 3.000 e lucro líquido 3.000 (regime informado, sem tributo)", valor(a1, "ebitda") === 3000 && valor(a1, "lucro_liquido") === 3000, j([valor(a1, "ebitda"), valor(a1, "lucro_liquido")]));
    check("nenhuma linha sem_deducoes e sem lacuna de regime ou dedução", a1.lines.every((l: Dado) => !l.sem_deducoes) && !temGap(a1, "deducao_nao_informada") && !temGap(a1, "regime_nao_informado"), j(a1.gaps));
    check("as 22 linhas, na ordem do documento", a1.lines.length === 22 && a1.lines[0].key === "valor_bruto" && a1.lines[21].key === "lucro_liquido", String(a1.lines.length));
    const aLoja = await dreOk("loja", A.loja, m1);
    check("a DRE da loja A é a mesma da empresa A (a loja tem a regra da empresa)", valor(aLoja, "lucro_liquido") === 3000 && valor(aLoja, "receita_liquida") === 9500);

    // ------------------------------------------------------------------ seção 2: ausente não é zero
    console.log("\nSeção 2: sem regime, a ausência não vira zero (A17)");
    await vender(B, turnoB, { qtd: 100 });
    const b1 = await dreOk("empresa", empB.id, m1);
    check("sem dedução cadastrada, a linha 5 é nula, com o rótulo 'não informado' e sem percentual", valor(b1, "deducoes") === null && linha(b1, "deducoes").pct === null && /não informado/.test(linha(b1, "deducoes").label), j(linha(b1, "deducoes")));
    const seguintes = b1.lines.slice(5);
    check("as linhas de 6 em diante saem marcadas sem_deducoes", seguintes.length === 17 && seguintes.every((l: Dado) => l.sem_deducoes === true), j(seguintes.map((l: Dado) => [l.key, l.sem_deducoes])));
    check("e calculadas sem a dedução: receita líquida 1.000, lucro bruto 400", valor(b1, "receita_liquida") === 1000 && valor(b1, "lucro_bruto") === 400, j([valor(b1, "receita_liquida"), valor(b1, "lucro_bruto")]));
    check("o lucro líquido é nulo (regime não informado), com o resultado antes dos tributos visível", valor(b1, "lucro_liquido") === null && valor(b1, "antes_dos_tributos") === 400, j([valor(b1, "lucro_liquido"), valor(b1, "antes_dos_tributos")]));
    check("as lacunas citam a dedução e o regime", temGap(b1, "deducao_nao_informada") && temGap(b1, "regime_nao_informado"), j(b1.gaps));
    check("nenhuma linha é zero por engano: a dedução é nula, não 0", linha(b1, "deducoes").amount !== 0);

    // ------------------------------------------------------------------ seção 3: classificação e subcentros (Empresa C, mês m1)
    console.log("\nSeção 3: classificação, vigência, exceção e subcentros");
    const vFrete = await vender(C, turnoC, { qtd: 2, freight: 20 });
    const vFiado = await vender(C, turnoC, { qtd: 2, kind: "fiado" });
    const freteDaVenda = (await P.financialEntry.findFirstOrThrow({ where: { tenant_id: t.id, related_id: vFrete.id, entry_type: "expense" } })) as Dado;
    const fretePago = Number(freteDaVenda.amount);
    // O frete vence no mês corrente, mas pertence à venda do mês passado.
    await P.financialEntry.update({ where: { id: freteDaVenda.id }, data: { due_date: diaUtc(hojeStr) } });

    const eAluguel = await lanc({ centro: cAluguel, valor: 800, dia: `${m1}-10`, desc: "Aluguel da loja" });
    await lanc({ centro: cEnergia, valor: 200, dia: `${m1}-11`, desc: "Conta de energia" });
    const eExcecao = await lanc({ centro: cFixo, valor: 100, dia: `${m1}-12`, desc: "Fixo com exceção" });
    const ex = await Cus.sobrescreverClassificacaoAction(db, dono, eExcecao.id, { behavior: "variavel", reason: "Foi comissão" });
    if (!ex.ok) throw new Error(`exceção: ${j(ex)}`);
    await lanc({ centro: cMuda, valor: 60, dia: `${m1}-13`, desc: "Muda, em m1" });
    await lanc({ centro: cMuda, valor: 60, dia: `${m2}-13`, desc: "Muda, em m2" });
    await lanc({ centro: nAClassificar, valor: 50, dia: `${m1}-14`, desc: "A classificar" });
    await lanc({ centro: cSemNat, valor: 25, dia: `${m1}-15`, desc: "Sem natureza" });
    await lanc({ centro: cDeprec, valor: 70, dia: `${m1}-16`, desc: "Depreciação" });
    await lanc({ centro: cFin, valor: 30, dia: `${m1}-17`, desc: "Juros" });
    await lanc({ centro: cTrib, valor: 40, dia: `${m1}-18`, desc: "IRPJ" });
    await lanc({ centro: cRec, valor: 300, dia: `${m1}-19`, tipo: "income", desc: "Aluguel de espaço" });
    // Sem dupla contagem: tudo isto já entra por outro caminho e não pode virar linha de lançamento.
    await lanc({ centro: nMercadorias, valor: 999, dia: `${m1}-20`, status: "paid", desc: "Compra de mercadoria paga no mês" });
    await lanc({ centro: nVendas, valor: 888, dia: `${m1}-20`, tipo: "income", desc: "Título de fiado" });
    await lanc({ centro: nFalta, valor: 5, dia: `${m1}-21`, status: "paid", desc: "Diferença de caixa de entrega" });

    const c1 = await dreOk("loja", C.loja, m1);
    check("despesa no subcentro fixo cai na linha 13: 800 + 200", valor(c1, "despesas_fixas") === 1000, String(valor(c1, "despesas_fixas")));
    check("a mesma classe com exceção 'variavel' cai na linha 9 (100), com a vigência de m1 (60) e o frete (a venda é de m1)", valor(c1, "despesas_variaveis") === 100 + 60 + fretePago, String(valor(c1, "despesas_variaveis")));
    check("'A classificar' e subcentro sem natureza caem na linha 14 (75), com a lacuna (2 itens)", valor(c1, "sem_classificacao") === 75 && (c1.gaps.find((g: Dado) => g.key === "sem_classificacao")?.count === 2) && c1.gaps.find((g: Dado) => g.key === "sem_classificacao")?.total === 75, j(c1.gaps));
    check("desembolso falso cai na linha 16", valor(c1, "depreciacao") === 70);
    check("natureza financeira cai na linha 18 (negativa)", valor(c1, "resultado_financeiro") === -30);
    check("tributária sobre o resultado cai na linha 20", valor(c1, "tributos") === 40);
    check("receita operacional lançada e o frete cobrado vão para a linha 11 (300 + 20)", valor(c1, "outras_receitas") === 320, String(valor(c1, "outras_receitas")));
    check("vendido 40 e CMV 24 (as duas vendas de C; a compra de mercadoria e o título de fiado não entram)", valor(c1, "valor_vendido") === 40 && valor(c1, "cmv") === 24, j([valor(c1, "valor_vendido"), valor(c1, "cmv")]));
    const variaveisC = 100 + 60 + fretePago;
    const contribC = 40 - 24 - variaveisC;
    const ebitdaC = contribC + 320 - 0 - 1000 - 75;
    check("EBITDA, resultado operacional, antes dos tributos e lucro líquido fecham a conta", valor(c1, "ebitda") === ebitdaC && valor(c1, "resultado_operacional") === ebitdaC - 70 && valor(c1, "antes_dos_tributos") === ebitdaC - 70 - 30 && valor(c1, "lucro_liquido") === ebitdaC - 70 - 30 - 40, j([valor(c1, "ebitda"), valor(c1, "resultado_operacional"), valor(c1, "antes_dos_tributos"), valor(c1, "lucro_liquido"), ebitdaC]));
    check("a despesa em m2 com a vigência antiga cai na linha 13 (a vigência de m1 não volta no tempo)", valor(await dreOk("loja", C.loja, m2), "despesas_fixas") === 60 && valor(await dreOk("loja", C.loja, m2), "despesas_variaveis") === 0);

    // O frete pago de uma venda de m1 com vencimento no mês corrente cai em m1, não no mês corrente.
    const cHoje = await dreOk("loja", C.loja, mAtual);
    check("o frete pago (vence no mês corrente) não aparece no mês corrente", valor(cHoje, "despesas_variaveis") === 0 && valor(cHoje, "valor_vendido") === 0, j([valor(cHoje, "despesas_variaveis"), valor(cHoje, "valor_vendido")]));

    // Recebimento de fiado não vira receita de novo.
    const tituloFiado = (await P.financialEntry.findFirstOrThrow({ where: { tenant_id: t.id, related_id: vFiado.id, entry_type: "income" } })) as Dado;
    const rec = await Cx.receberFiadoAction(db, dono, {
      operation_key: chave("rec"), establishment_id: C.loja, customer_id: cliente.id, kind: "pix", bank_account_id: C.conta, amount: Number(tituloFiado.amount), entry_id: tituloFiado.id, received_on: hojeStr,
    } as Dado);
    check("receber o fiado hoje funciona", rec.ok, j(rec));
    const c1b = await dreOk("loja", C.loja, m1);
    const cHoje2 = await dreOk("loja", C.loja, mAtual);
    check("a receita de m1 não muda com o recebimento, e o mês do recebimento não ganha receita", valor(c1b, "valor_vendido") === 40 && valor(c1b, "valor_bruto") === 40 && valor(cHoje2, "valor_vendido") === 0 && valor(cHoje2, "outras_receitas") === 0, j([valor(c1b, "valor_vendido"), valor(cHoje2, "valor_vendido"), valor(cHoje2, "outras_receitas")]));

    // Subcentros: o pai, depois as folhas, e a soma fecha com a linha.
    const sub = linha(c1, "despesas_fixas").cost_centers as Dado[];
    check("a linha 13 traz Aluguel e Energia com o pai 'Ocupação'", sub.length === 2 && sub.every((s) => s.parent_name === "Ocupação") && sub.some((s) => s.name === "Aluguel" && s.amount === 800) && sub.some((s) => s.name === "Energia" && s.amount === 200), j(sub));
    check("a soma dos subcentros fecha com a linha", sub.reduce((s, x) => s + x.amount, 0) === valor(c1, "despesas_fixas"));
    const subVar = linha(c1, "despesas_variaveis").cost_centers as Dado[];
    check("a linha 9 também fecha com os subcentros", Math.round(subVar.reduce((s, x) => s + x.amount, 0) * 100) === Math.round(valor(c1, "despesas_variaveis") * 100), j(subVar));

    // ------------------------------------------------------------------ seção 4: a diferença do malote e da sangria (perdas)
    console.log("\nSeção 4: a diferença de entrega e a conferência de caixa nas perdas (linha 12)");
    check("sem entrega nem conferência, a linha 12 é zero", valor(c1, "perdas") === 0, String(valor(c1, "perdas")));
    const entrega = (dif: number) =>
      P.cashHandover.create({
        data: {
          tenant_id: t.id, establishment_id: C.loja, cash_register_id: turnoC.cash_register_id, cash_session_id: turnoC.id, kind: "sangria", amount: 100,
          operation_key: chave("entrega"), created_by_user_id: dono.id, confirmed_at: vendaEm, confirmed_by_user_id: dono.id, received_amount: 100 + dif, difference: dif,
        },
      }) as Promise<Dado>;
    const eFalta = await entrega(-5);
    await entrega(2);
    const c2 = await dreOk("loja", C.loja, m1);
    check("uma falta de 5 e uma sobra de 2 nas entregas dão perda 3 (falta soma, sobra abate)", valor(c2, "perdas") === 3, String(valor(c2, "perdas")));
    await P.cashCount.create({
      data: { tenant_id: t.id, establishment_id: C.loja, expected: 50, counted: 47, difference: -3, counted_at: vendaEm, cash_register_id: turnoC.cash_register_id, cash_session_id: turnoC.id, kind: "livre", created_by_user_id: dono.id },
    });
    const c3 = await dreOk("loja", C.loja, m1);
    check("com a conferência de caixa (falta 3) somam as duas, sem contar nenhuma duas vezes: 6", valor(c3, "perdas") === 6, String(valor(c3, "perdas")));
    check("o lançamento 'diferença de caixa' (5) não entrou em nenhuma linha de lançamento", valor(c3, "sem_classificacao") === 75 && valor(c3, "despesas_fixas") === 1000);
    const ebitdaC2 = contribC + 320 - 6 - 1000 - 75;
    check("a perda de 6 entra no EBITDA", valor(c3, "ebitda") === ebitdaC2, j([valor(c3, "ebitda"), ebitdaC2]));
    // Q684: o quadro passa a ler a diferença de entrega; a DRE não pode somá-la duas vezes.
    check("(continua) o resultado da DRE deste mês não muda: perdas 6, uma vez só", valor(c3, "perdas") === 6 && valor(c3, "lucro_liquido") === ebitdaC2 - 70 - 30 - 40,
      j([valor(c3, "perdas"), valor(c3, "lucro_liquido")]));

    // ------------------------------------------------------------------ seção 5: escopo e permissão
    console.log("\nSeção 5: escopo, bloco sem loja e permissão");
    await lanc({ centro: nAClassificar, valor: 60, dia: `${m1}-22`, loja: null, empresa: empC.id, desc: "Sem loja da empresa C" });
    const cEmp = await dreOk("empresa", empC.id, m1);
    const cLoja = await dreOk("loja", C.loja, m1);
    check("o bloco sem loja entra na empresa (75 + 60)", valor(cEmp, "sem_classificacao") === 135, String(valor(cEmp, "sem_classificacao")));
    check("e não entra na loja (75)", valor(cLoja, "sem_classificacao") === 75, String(valor(cLoja, "sem_classificacao")));
    const aDepois = await dreOk("empresa", empA.id, m1);
    check("a empresa B e a C não entram na DRE da empresa A", valor(aDepois, "valor_vendido") === 10000 && valor(aDepois, "sem_classificacao") === 0, j([valor(aDepois, "valor_vendido"), valor(aDepois, "sem_classificacao")]));
    const bEmp = await dreOk("empresa", empB.id, m1);
    check("a loja de outra empresa não entra na DRE da empresa B", valor(bEmp, "valor_vendido") === 1000);
    const cons = await dreOk("consolidada", undefined, m1);
    check("a consolidada soma as três empresas (10.000 + 1.000 + 40) e o bloco sem loja", valor(cons, "valor_vendido") === 11040 && valor(cons, "sem_classificacao") === 135, j([valor(cons, "valor_vendido"), valor(cons, "sem_classificacao")]));
    check("na consolidada, uma empresa sem dedução deixa a linha 5 'não informado' e marca as seguintes", valor(cons, "deducoes") === null && linha(cons, "receita_liquida").sem_deducoes === true && valor(cons, "lucro_liquido") === null, j([valor(cons, "deducoes"), linha(cons, "receita_liquida")]));
    check("a consolidada traz o fato de A, B e C sem repetir (CMV 6.000 + 600 + 24)", valor(cons, "cmv") === 6624, String(valor(cons, "cmv")));

    const g1 = await dreDe("consolidada", undefined, m1, m1, gestor);
    check("quem vê só uma loja recebe 403 na consolidada", recusou(g1, 403, "scope", "FORBIDDEN"), j(g1));
    const g2 = await dreDe("empresa", empC.id, m1, m1, gestor);
    check("e 403 na DRE da empresa", recusou(g2, 403, "scope"), j(g2));
    const g3 = await dreDe("loja", C.loja, m1, m1, gestor);
    check("na loja dele, lê (sem o bloco sem loja)", g3.ok && valor(g3.data, "sem_classificacao") === 75, j(g3).slice(0, 200));
    const g4 = await dreDe("loja", A.loja, m1, m1, gestor);
    check("a loja de outro alcance é 404 em id", recusou(g4, 404, "id"), j(g4));
    const v1 = await dreDe("loja", C.loja, m1, m1, { id: "fantasma", role: "OPERADOR" });
    check("quem não tem função no Empório recebe 403", recusou(v1, 403), j(v1));
    check("escopo inválido: 422 em scope", recusou(await dreDe("tudo", undefined, m1), 422, "scope"));
    check("empresa inexistente: 404 em id", recusou(await dreDe("empresa", "nao-existe", m1), 404, "id"));
    check("mês torto: 422 em from", recusou(await dreDe("consolidada", undefined, "2026-13"), 422, "from"));
    check("período de 13 meses: 422 em to", recusou(await dreDe("consolidada", undefined, "2025-01", "2026-01"), 422, "to"));
    check("fim antes do início: 422 em to", recusou(await dreDe("consolidada", undefined, m1, m2), 422, "to"));
    const caixa = await Dre.lerDreAction(db, dono, { scope: "consolidada", from: m1, to: m1, regime: "caixa" });
    check("o regime de caixa (Task 3) já responde, com as linhas de caixa (a suíte m183 prova os valores)", caixa.ok && caixa.data.regime === "caixa" && caixa.data.lines.some((l: Dado) => l.key === "resultado_caixa"), j(caixa).slice(0, 200));
    const dois = await dreOk("loja", C.loja, m2, m1);
    check("período de 2 meses soma os meses (fixas 1.000 + 60)", valor(dois, "despesas_fixas") === 1060, String(valor(dois, "despesas_fixas")));

    // ------------------------------------------------------------------ seção 6: mês fechado
    console.log("\nSeção 6: mês fechado (retrato com dre.versao 2)");
    const f1 = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empA.id, month: m1 });
    check("fechar o resultado de m1 da empresa A", f1.ok, j(f1));
    const fechamento = await P.emporioPeriodClose.findFirstOrThrow({ where: { tenant_id: t.id, company_id: empA.id, month: m1, kind: "economico", reopened_at: null } });
    const snap = fechamento.snapshot as Dado;
    check("o retrato continua formato 1 e ganha dre.versao 2, com a loja e o bloco sem loja", snap.formato === 1 && snap.dre?.versao === 2 && snap.dre.lojas.length === 1 && snap.dre.lojas[0].establishment_id === A.loja && snap.dre.sem_loja?.establishment_id === null, j(snap.dre).slice(0, 200));
    const itensA = await P.emporioSaleItem.findMany({ where: { sale_id: vendaA.id } });
    check("o fato congelado traz o CMV de 6.000", snap.dre.lojas[0].custoCent === 600000, String(snap.dre.lojas[0].custoCent));
    await P.emporioSaleItem.updateMany({ where: { sale_id: vendaA.id }, data: { unit_cost: 7 } });
    const f2 = await dreOk("empresa", empA.id, m1);
    check("mudar o unit_cost de um item de m1 no banco não muda a DRE de m1 fechado", valor(f2, "cmv") === 6000 && valor(f2, "lucro_bruto") === 3500 && !temGap(f2, "mes_fechado_antes_da_dre"), j([valor(f2, "cmv"), f2.gaps]));
    const quadro = await Res.resultadoDaLojaAction(db, dono, { establishment_id: A.loja, month: m1 });
    check("e o quadro da aba Resultado segue congelado no custo antigo (6.000)", quadro.ok && quadro.data.cost === 6000, j(quadro.ok ? quadro.data.cost : quadro));
    const reab = await Fe.reabrirMesFinanceiroAction(db, dono, { close_id: fechamento.id, reason: "Teste da DRE" });
    check("reabrir o resultado", reab.ok, j(reab));
    const f3 = await dreOk("empresa", empA.id, m1);
    check("reaberto, a DRE mostra o número novo (CMV 7.000)", valor(f3, "cmv") === 7000 && valor(f3, "lucro_bruto") === 2500, j([valor(f3, "cmv"), valor(f3, "lucro_bruto")]));
    const f4 = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empA.id, month: m1 });
    check("fechar de novo congela o número novo", f4.ok && valor(await dreOk("empresa", empA.id, m1), "cmv") === 7000, j(f4));
    await P.emporioSaleItem.updateMany({ where: { sale_id: vendaA.id }, data: { unit_cost: 8 } });
    check("fechado de novo, o custo 8 no banco também não mexe", valor(await dreOk("empresa", empA.id, m1), "cmv") === 7000);
    // O regime e a dedução congelam com os fatos: uma vigência nova, valendo desde antes de m1, não mexe no mês fechado.
    const antes5 = await dreOk("empresa", empA.id, m1);
    check("fechado a 5%: dedução 500 e lucro líquido de antes", valor(antes5, "deducoes") === 500 && valor(antes5, "lucro_liquido") === 2000, j([valor(antes5, "deducoes"), valor(antes5, "lucro_liquido")]));
    const novaRegra = await Cfg.salvarRegimeAction(db, dono, { company_id: empA.id, valid_from: `${m2}-01`, regime: "lucro_real", sales_deduction_pct: 10 });
    check("cria a vigência de 10% (lucro real) desde antes de m1", novaRegra.ok, j(novaRegra));
    const depois5 = await dreOk("empresa", empA.id, m1);
    check("a DRE de m1 fechada segue com 5% e o mesmo lucro líquido", valor(depois5, "deducoes") === 500 && valor(depois5, "lucro_liquido") === valor(antes5, "lucro_liquido") && linha(depois5, "deducoes").pct === 5, j([valor(depois5, "deducoes"), valor(depois5, "lucro_liquido"), valor(antes5, "lucro_liquido")]));
    const vigente2 = await P.emporioPeriodClose.findFirstOrThrow({ where: { tenant_id: t.id, company_id: empA.id, month: m1, kind: "economico", reopened_at: null } });
    const reab2 = await Fe.reabrirMesFinanceiroAction(db, dono, { close_id: vigente2.id, reason: "Teste da regra congelada" });
    check("reabrir o resultado", reab2.ok, j(reab2));
    const vivo10 = await dreOk("empresa", empA.id, m1);
    check("reaberto, a DRE passa a 10% (dedução 1.000) e o lucro líquido muda", valor(vivo10, "deducoes") === 1000 && linha(vivo10, "deducoes").pct === 10 && valor(vivo10, "lucro_liquido") === 500, j([valor(vivo10, "deducoes"), valor(vivo10, "lucro_liquido"), valor(antes5, "lucro_liquido")]));
    const f6 = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empA.id, month: m1 });
    check("fechar de novo congela os 10%", f6.ok, j(f6));
    await P.emporioSaleItem.updateMany({ where: { sale_id: vendaA.id }, data: { unit_cost: 9 } });
    const novo = await P.emporioPeriodClose.findFirstOrThrow({ where: { tenant_id: t.id, company_id: empA.id, month: m1, kind: "economico", reopened_at: null } });
    const { dre: _tirado, ...semDre } = novo.snapshot as Dado;
    void _tirado;
    await P.emporioPeriodClose.update({ where: { id: novo.id }, data: { snapshot: semDre } });
    const f5 = await dreOk("empresa", empA.id, m1);
    check("retrato sem dre (de antes da DRE) dá o número vivo (CMV 9.000) com a lacuna", valor(f5, "cmv") === 9000 && temGap(f5, "mes_fechado_antes_da_dre"), j([valor(f5, "cmv"), f5.gaps]));
    check("o item de preparo existia", itensA.length >= 1);

    // ------------------------------------------------------------------ seção 7: origem
    console.log("\nSeção 7: a origem da linha");
    const o1 = await Dre.lerOrigemDaLinhaDaDreAction(db, dono, { scope: "empresa", id: empC.id, from: m1, to: m1, regime: "competencia", line: "despesas_fixas" });
    check("a origem da linha 13 lista os lançamentos dela, com o link", o1.ok && o1.data.items.length === 2 && o1.data.items.every((i: Dado) => i.kind === "lancamento" && i.href === `/emporio/financeiro/lancamentos/${i.id}`) && o1.data.items.some((i: Dado) => i.id === eAluguel.id && i.amount === 800), j(o1).slice(0, 300));
    const o2 = await Dre.lerOrigemDaLinhaDaDreAction(db, dono, { scope: "empresa", id: empC.id, from: m1, to: m1, regime: "competencia", line: "despesas_fixas", cost_center_id: cAluguel });
    check("filtrada pelo subcentro, só o do Aluguel", o2.ok && o2.data.items.length === 1 && o2.data.items[0].id === eAluguel.id, j(o2).slice(0, 200));
    const o3 = await Dre.lerOrigemDaLinhaDaDreAction(db, dono, { scope: "loja", id: C.loja, from: m1, to: m1, regime: "competencia", line: "valor_vendido" });
    check("a origem do valor vendido lista as vendas, com link da venda", o3.ok && o3.data.items.length === 2 && o3.data.items.every((i: Dado) => i.kind === "venda" && /^\/emporio\/vendas\//.test(i.href)), j(o3).slice(0, 300));
    const o4 = await Dre.lerOrigemDaLinhaDaDreAction(db, dono, { scope: "loja", id: C.loja, from: m1, to: m1, regime: "competencia", line: "perdas" });
    check("a origem das perdas lista as duas entregas e a conferência (soma 6)", o4.ok && o4.data.items.filter((i: Dado) => i.kind === "entrega").length === 2 && o4.data.items.filter((i: Dado) => i.kind === "conferencia").length === 1 && Math.round(o4.data.items.reduce((s: number, i: Dado) => s + i.amount, 0) * 100) === 600, j(o4).slice(0, 400));
    check("entrega e conferência não têm tela própria (href nulo)", o4.ok && o4.data.items.every((i: Dado) => i.href === null));
    const o5 = await Dre.lerOrigemDaLinhaDaDreAction(db, dono, { scope: "loja", id: C.loja, from: m1, to: m1, regime: "competencia", line: "lucro_bruto" });
    check("uma linha de resultado calculado recusa em line", recusou(o5, 422, "line"), j(o5));
    const o6 = await Dre.lerOrigemDaLinhaDaDreAction(db, gestor, { scope: "empresa", id: empC.id, from: m1, to: m1, regime: "competencia", line: "despesas_fixas" });
    check("a origem respeita o escopo (403 para quem vê só uma loja)", recusou(o6, 403, "scope"), j(o6));

    // ------------------------------------------------------------------ seção 9: correções do juiz
    console.log("\nSeção 10: loja arquivada, tributo não lançado e lançamento sem empresa");
    const empArq = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa Arq M182" } });
    const LA = await mkLoja("Loja Arq", empArq.id);
    const precoArq = await Cat.definirPrecoAction(db, dono, { establishment_id: LA.loja, presentation_id: pres.data.id, price: 10 });
    const impArq = await Est.implantarEstoqueAction(db, dono, { establishment_id: LA.loja, emporio_product_id: prod.data.id, sealed: [], loose_qty: 5000, unit_cost: 6 });
    if (!precoArq.ok || !impArq.ok) throw new Error(`loja arquivada: ${j([precoArq, impArq])}`);
    const turnoArq = await abrirTurnoDeTeste(db, dono, LA.loja);
    await vender(LA, turnoArq, { qtd: 2 });
    check("a loja arquivada vende 20 em m1 (a consolidada soma 11.060 com ela)", valor(await dreOk("consolidada", undefined, m1), "valor_vendido") === 11060);
    await P.establishment.update({ where: { id: LA.loja }, data: { archived_at: new Date() } });
    const arqCons = await dreOk("consolidada", undefined, m1);
    const arqEmp = await dreOk("empresa", empArq.id, m1);
    const arqLoja = await dreOk("loja", LA.loja, m1);
    check("arquivada a loja, a consolidada e a empresa do mês seguem com a venda dela", valor(arqCons, "valor_vendido") === 11060 && valor(arqEmp, "valor_vendido") === 20, j([valor(arqCons, "valor_vendido"), valor(arqEmp, "valor_vendido")]));
    check("e quem a alcança lê a loja arquivada no escopo loja", valor(arqLoja, "valor_vendido") === 20 && valor(arqLoja, "cmv") === 12, j([valor(arqLoja, "valor_vendido"), valor(arqLoja, "cmv")]));
    const fArq = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empArq.id, month: m1 });
    const snapArq = fArq.ok ? ((await P.emporioPeriodClose.findFirstOrThrow({ where: { tenant_id: t.id, company_id: empArq.id, month: m1, kind: "economico", reopened_at: null } })).snapshot as Dado) : null;
    check("o retrato grava a loja arquivada com movimento na DRE e no quadro (Q684)", fArq.ok && snapArq?.dre?.lojas?.length === 1 && snapArq.dre.lojas[0].establishment_id === LA.loja && snapArq.lojas.length === 1 && snapArq.lojas[0].establishment_id === LA.loja, j([fArq, snapArq?.dre?.lojas?.length, snapArq?.lojas?.length]));
    check("fechado, a DRE da empresa arquivada lê o fato gravado (vendido 20)", valor(await dreOk("empresa", empArq.id, m1), "valor_vendido") === 20);

    check("lucro presumido sem tributo lançado emite a lacuna (empresa A, 5%)", temGap(a1, "tributos_nao_lancados") && /nenhum tributo lançado/.test(a1.gaps.find((g: Dado) => g.key === "tributos_nao_lancados").message), j(a1.gaps));
    check("com o tributo lançado (empresa C), a lacuna não sai", !temGap(c1, "tributos_nao_lancados"), j(c1.gaps));
    const simples = await Cfg.salvarRegimeAction(db, dono, { company_id: empB.id, valid_from: "2020-01-01", regime: "simples_nacional", sales_deduction_pct: 4 });
    check("cadastra o Simples Nacional na empresa B", simples.ok, j(simples));
    const bSimples = await dreOk("empresa", empB.id, m1);
    check("no Simples não emite a lacuna (o tributo está na dedução) e o lucro líquido é calculado", !temGap(bSimples, "tributos_nao_lancados") && valor(bSimples, "lucro_liquido") !== null && valor(bSimples, "deducoes") === 40, j([bSimples.gaps, valor(bSimples, "lucro_liquido"), valor(bSimples, "deducoes")]));

    await lanc({ centro: nAClassificar, valor: 77, dia: `${m1}-23`, loja: null, empresa: null, desc: "Sem loja e sem empresa" });
    await lanc({ centro: nAClassificar, valor: 50, dia: `${m1}-23`, loja: null, empresa: null, desc: "Cancelado", status: "cancelled" });
    await lanc({ centro: nAClassificar, valor: 30, dia: `${m2}-23`, loja: null, empresa: null, desc: "Em outro mês" });
    const orf = await dreOk("consolidada", undefined, m1);
    const gOrf = orf.gaps.find((g: Dado) => g.key === "lancamentos_sem_empresa");
    check("a consolidada emite a lacuna com a contagem e o total (1 lançamento, 77; o cancelado e o de outro mês ficam de fora)", gOrf?.count === 1 && gOrf?.total === 77, j(orf.gaps));
    check("e o lançamento sem empresa não entra em nenhuma linha", valor(orf, "sem_classificacao") === 135, String(valor(orf, "sem_classificacao")));
    const orfEmp = await dreOk("empresa", empC.id, m1);
    const orfLoja = await dreOk("loja", C.loja, m1);
    check("a lacuna sai só na consolidada (nem na empresa nem na loja)", !temGap(orfEmp, "lancamentos_sem_empresa") && !temGap(orfLoja, "lancamentos_sem_empresa"));
    check("a consolidada de m2 conta o do outro mês", (await dreOk("consolidada", undefined, m2)).gaps.find((g: Dado) => g.key === "lancamentos_sem_empresa")?.total === 30);

    // ------------------------------------------------------------------ seção 8: rotas
    console.log("\nSeção 8: as rotas");
    const tokDono = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const R = {
      dre: () => import("@/app/api/v1/emporio/result/dre/route"),
      origem: () => import("@/app/api/v1/emporio/result/dre/origin/route"),
    };
    const r1 = await chamar(tokDono, R.dre, `emporio/result/dre?scope=empresa&id=${empC.id}&from=${m1}&to=${m1}&regime=competencia`);
    check("GET result/dre devolve as linhas (200)", r1.status === 200 && r1.corpo.data?.lines?.length === 22 && r1.corpo.data.lines.find((l: Dado) => l.key === "despesas_fixas")?.amount === 1000, j(r1.corpo).slice(0, 200));
    const r2 = await chamar(tokDono, R.dre, `emporio/result/dre?scope=tudo&from=${m1}&to=${m1}&regime=competencia`);
    check("scope inválido: 422 no campo scope, em português", erroDe(r2, 422, "scope") && /consolidada/.test(r2.corpo.error.message), j(r2.corpo));
    const r3 = await chamar(tokDono, R.dre, `emporio/result/dre?scope=consolidada&from=2026-1&to=${m1}&regime=competencia`);
    check("mês torto: 422 no campo from", erroDe(r3, 422, "from"), j(r3.corpo));
    const r4 = await chamar(tokDono, R.dre, `emporio/result/dre?scope=consolidada&from=${m1}&to=${m1}&regime=caixa`);
    check("regime caixa: desde a Task 3 devolve a DRE de caixa (200, com o resultado de caixa)", r4.status === 200 && r4.corpo.data?.regime === "caixa" && !!r4.corpo.data.lines.find((l: Dado) => l.key === "resultado_caixa"), j(r4.corpo).slice(0, 200));
    const r5 = await chamar(tokDono, R.origem, `emporio/result/dre/origin?scope=empresa&id=${empC.id}&from=${m1}&to=${m1}&regime=competencia&line=despesas_fixas`);
    check("GET result/dre/origin lista a origem (200)", r5.status === 200 && r5.corpo.data?.items?.length === 2 && r5.corpo.data.total_count === 2, j(r5.corpo).slice(0, 200));
    const r6 = await chamar(tokDono, R.origem, `emporio/result/dre/origin?scope=empresa&id=${empC.id}&from=${m1}&to=${m1}&regime=competencia`);
    check("sem line: 422 no campo line", erroDe(r6, 422, "line"), j(r6.corpo));
    // ------------------------------------------------------------------ seção 9: desconto e devolução (empresa própria, mês atual)
    console.log("\nSeção 9: o desconto comercial e a devolução nas linhas 1 a 3 e no CMV");
    const empD = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa D M182" } });
    const D1 = await mkLoja("Loja D", empD.id);
    const precoD = await Cat.definirPrecoAction(db, dono, { establishment_id: D1.loja, presentation_id: pres.data.id, price: 10 });
    if (!precoD.ok) throw new Error(`preço D: ${j(precoD)}`);
    const impD = await Est.implantarEstoqueAction(db, dono, { establishment_id: D1.loja, emporio_product_id: prod.data.id, sealed: [], loose_qty: 5000, unit_cost: 6 });
    if (!impD.ok) throw new Error(`implantar D: ${j(impD)}`);
    const turnoD = await abrirTurnoDeTeste(db, dono, D1.loja);
    // 10 kg a 10 = 100 de bruto, com 2 de desconto no total: a venda liquida 98. Custo 6 por kg: CMV 60.
    const vD = await Vd.venderAction(db, dono, {
      operation_key: chave("vendaD"), establishment_id: D1.loja, cash_register_id: turnoD.cash_register_id, customer_id: consumidor,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 10 }],
      payments: [{ kind: "dinheiro", amount: 98 }],
      order_discount_amount: 2,
    } as Dado);
    if (!vD.ok) throw new Error(`venda D: ${j(vD)}`);
    const itemD = await P.emporioSaleItem.findFirstOrThrow({ where: { sale_id: vD.data.id } });
    // Devolução de 2 kg no mês: tira 2 x 9,80 (preço já com o rateio do desconto) da receita e 2 x 6 do CMV.
    const devD = await Vd.devolverAction(db, dono, vD.data.id, {
      operation_key: chave("devD"), refund_kind: "dinheiro", cash_register_id: turnoD.cash_register_id, items: [{ sale_item_id: itemD.id, quantity: 2 }],
    } as Dado);
    if (!devD.ok) throw new Error(`devolução D: ${j(devD)}`);
    const devolucaoD = await P.emporioSaleReturn.findFirstOrThrow({ where: { sale_id: vD.data.id } });
    check("a devolução gravada é de 19,60 (2 kg a 9,80)", Number(devolucaoD.amount) === 19.6, String(devolucaoD.amount));
    const d9 = await dreOk("empresa", empD.id, mAtual);
    check("linha 1: valor bruto 100 (líquido 98 mais o desconto 2)", valor(d9, "valor_bruto") === 100, String(valor(d9, "valor_bruto")));
    check("linha 2: descontos comerciais 2", valor(d9, "descontos") === 2, String(valor(d9, "descontos")));
    check("linha 3: devoluções 19,60", valor(d9, "devolucoes") === 19.6, String(valor(d9, "devolucoes")));
    check("valor vendido 78,40 (100 menos 2 menos 19,60)", valor(d9, "valor_vendido") === 78.4, String(valor(d9, "valor_vendido")));
    check("CMV 48 (60 das 10 unidades menos 12 do custo das 2 devolvidas)", valor(d9, "cmv") === 48, String(valor(d9, "cmv")));
    void eFalta;

    // ------------------------------------------------------------------ seção 11: o quadro igual à DRE
    console.log("\nSeção 11: o quadro do Resultado igual à DRE, com diferença de malote e loja arquivada (Q684)");
    const empE = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa E M182" } });
    const lojaE = async (nome: string) => {
      const x = await mkLoja(nome, empE.id);
      const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: x.loja, presentation_id: pres.data.id, price: 10 });
      const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: x.loja, emporio_product_id: prod.data.id, sealed: [], loose_qty: 5000, unit_cost: 6 });
      if (!preco.ok || !imp.ok) throw new Error(`loja E: ${j([preco, imp])}`);
      return x;
    };
    const E1 = await lojaE("Loja E");
    const E2 = await lojaE("Loja E arquivada");
    const E3 = await lojaE("Loja E parada");
    const turnoE1 = await abrirTurnoDeTeste(db, dono, E1.loja);
    const turnoE2 = await abrirTurnoDeTeste(db, dono, E2.loja);
    await vender(E1, turnoE1, { qtd: 10 });
    await vender(E2, turnoE2, { qtd: 2 });
    // 1 kg a 10 com 5 de desconto: líquido 5, custo 6, margem -1.
    const vNeg = await Vd.venderAction(db, dono, {
      operation_key: chave("vendaNeg"), establishment_id: E2.loja, cash_register_id: turnoE2.cash_register_id, customer_id: consumidor,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 1 }],
      payments: [{ kind: "pix", amount: 5, bank_account_id: E2.conta }], order_discount_amount: 5, sold_at: vendaEm,
    } as Dado);
    if (!vNeg.ok) throw new Error(`venda negativa: ${j(vNeg)}`);
    await P.cashHandover.create({
      data: {
        tenant_id: t.id, establishment_id: E1.loja, cash_register_id: turnoE1.cash_register_id, cash_session_id: turnoE1.id, kind: "malote", amount: 100,
        operation_key: chave("malote"), created_by_user_id: dono.id, confirmed_at: vendaEm, confirmed_by_user_id: dono.id, received_amount: 95, difference: -5,
      },
    });
    await P.cashCount.create({
      data: { tenant_id: t.id, establishment_id: E1.loja, expected: 50, counted: 47, difference: -3, counted_at: vendaEm, cash_register_id: turnoE1.cash_register_id, cash_session_id: turnoE1.id, kind: "livre", created_by_user_id: dono.id },
    });
    // E4: nenhuma venda, só uma falta de 2 numa entrega (fora de `perdasCent` na apuração).
    const E4 = await lojaE("Loja E só com diferença");
    const turnoE4 = await abrirTurnoDeTeste(db, dono, E4.loja);
    await P.cashHandover.create({
      data: {
        tenant_id: t.id, establishment_id: E4.loja, cash_register_id: turnoE4.cash_register_id, cash_session_id: turnoE4.id, kind: "malote", amount: 100,
        operation_key: chave("maloteE4"), created_by_user_id: dono.id, confirmed_at: vendaEm, confirmed_by_user_id: dono.id, received_amount: 98, difference: -2,
      },
    });
    await P.establishment.updateMany({ where: { id: { in: [E2.loja, E3.loja, E4.loja] } }, data: { archived_at: new Date() } });

    const quadroDe = async (establishment_id: string, extra: Dado = {}) => {
      const r = await Res.resultadoDaLojaAction(db, dono, { establishment_id, month: m1, ...extra });
      if (!r.ok) throw new Error(`quadro: ${j(r)}`);
      return r.data as unknown as Record<string, Dado>;
    };
    const dreE1 = await dreOk("loja", E1.loja, m1);
    const dreEmp = await dreOk("empresa", empE.id, m1);
    check("(continua) a DRE da loja E soma a diferença uma vez: perdas 8 e resultado 32", valor(dreE1, "perdas") === 8 && valor(dreE1, "antes_dos_tributos") === 32,
      j([valor(dreE1, "perdas"), valor(dreE1, "antes_dos_tributos")]));
    check("(continua) a DRE da empresa E, com as arquivadas, dá 37", valor(dreEmp, "antes_dos_tributos") === 37, j(valor(dreEmp, "antes_dos_tributos")));
    const q1 = await quadroDe(E1.loja);
    check("o result do quadro da loja E é igual ao da DRE (32)", q1.result === valor(dreE1, "antes_dos_tributos"), j([q1.result, valor(dreE1, "antes_dos_tributos")]));
    check("as perdas do quadro contam a diferença de malote (8), com handover_differences 5 (perda é positiva)",
      q1.losses === 8 && q1.losses_detail.handover_differences === 5 && q1.losses_detail.cash_count_differences === 3, j([q1.losses, q1.losses_detail]));

    const qEmp = await quadroDe("all", { company_id: empE.id });
    const lojasQ = (qEmp.stores ?? []) as Record<string, unknown>[];
    const naLista = (id: string) => lojasQ.find((s) => s.establishment_id === id);
    check("a arquivada com venda no mês aparece em stores com archived true", naLista(E2.loja)?.archived === true, j(lojasQ.map((s) => [s.name, s.archived ?? "ausente"])));
    check("a loja ativa vem com archived false", naLista(E1.loja)?.archived === false, j(naLista(E1.loja)?.archived ?? "ausente"));
    check("(continua) a arquivada sem nada no mês não aparece", !naLista(E3.loja), j(lojasQ.map((s) => s.name)));
    check("a arquivada sem venda, só com diferença de entrega, aparece com archived true e perdas 2",
      naLista(E4.loja)?.archived === true && naLista(E4.loja)?.losses === 2, j(naLista(E4.loja) ?? "ausente"));
    check("com a empresa filtrada, handover_differences soma as duas entregas (7)", qEmp.losses_detail.handover_differences === 7, j(qEmp.losses_detail));
    check("com a empresa filtrada, o result do quadro é o da DRE dela (37)", qEmp.result === valor(dreEmp, "antes_dos_tributos"), j([qEmp.result, valor(dreEmp, "antes_dos_tributos")]));
    const qTodas = await quadroDe("all");
    const todasQ = (qTodas.stores ?? []) as Record<string, unknown>[];
    check("sem filtro de empresa, as arquivadas com movimento aparecem e a parada não",
      [E2.loja, E4.loja].every((id) => todasQ.some((s) => s.establishment_id === id)) && !todasQ.some((s) => s.establishment_id === E3.loja), j(todasQ.map((s) => s.name)));
    const porLoja = await Res.resultadoPorLojaAction(db, dono, { month: m1, company_id: empE.id });
    check("o resultado por loja traz as arquivadas com movimento e o total fecha com o quadro",
      porLoja.ok && [E2.loja, E4.loja].every((id) => porLoja.data.lojas.some((s) => s.establishment_id === id)) && !porLoja.data.lojas.some((s) => s.establishment_id === E3.loja) && porLoja.data.total.result === 37,
      j(porLoja.ok ? [porLoja.data.lojas.map((s) => s.name), porLoja.data.total.result] : porLoja));
    const prodsE = await Res.produtosDoMesAction(db, dono, { establishment_id: "all", month: m1, company_id: empE.id });
    check("os produtos do mês somam as vendas da arquivada (125)", prodsE.ok && prodsE.data.top_sales.reduce((s, x) => s + x.sales, 0) === 125, j(prodsE.ok ? prodsE.data.top_sales.map((x) => x.sales) : prodsE));
    const negE = await Res.vendasComMargemNegativaAction(db, dono, { establishment_id: "all", month: m1, company_id: empE.id });
    check("a venda negativa da arquivada está na lista", negE.ok && negE.data.some((v) => v.sale_id === vNeg.data.id), j(negE));

    const fE = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empE.id, month: m1 });
    if (!fE.ok) throw new Error(`fechar empresa E: ${j(fE)}`);
    const closeE = await P.emporioPeriodClose.findFirstOrThrow({ where: { tenant_id: t.id, company_id: empE.id, month: m1, kind: "economico", reopened_at: null } });
    const snapE = closeE.snapshot as Dado;
    check("o retrato grava a ativa e as duas arquivadas com movimento, sem a parada",
      snapE.lojas.length === 3 && [E1.loja, E2.loja, E4.loja].every((id) => snapE.lojas.some((l: Dado) => l.establishment_id === id)), j(snapE.lojas.map((l: Dado) => l.name)));

    // Q684: o retrato do fechamento e a loja arquivada. E2 tem venda (25, uma delas negativa); E4, só a diferença.
    const gravarRetrato = (snapshot: Dado) => P.emporioPeriodClose.update({ where: { id: closeE.id }, data: { snapshot } });
    const somada = async () => {
      const q = await quadroDe("all", { company_id: empE.id });
      const filtro = { establishment_id: "all", month: m1, company_id: empE.id };
      const prods = await Res.produtosDoMesAction(db, dono, filtro);
      const neg = await Res.vendasComMargemNegativaAction(db, dono, filtro);
      if (!prods.ok || !neg.ok) throw new Error(`listas somadas: ${j([prods, neg])}`);
      const lojas = (q.stores ?? []) as Dado[];
      return {
        loja: (id: string) => lojas.find((l) => l.establishment_id === id),
        nomes: lojas.map((l) => l.name),
        vendido: prods.data.top_sales.reduce((s, x) => s + x.sales, 0),
        temNegativa: neg.data.some((v) => v.sale_id === vNeg.data.id),
      };
    };
    const inteiro = await somada();
    check("(continua) retrato válido que traz a arquivada: ela no quadro, produtos 125 e a venda negativa na lista",
      inteiro.loja(E2.loja)?.archived === true && inteiro.vendido === 125 && inteiro.temNegativa, j([inteiro.nomes, inteiro.vendido, inteiro.temNegativa]));

    const { formato: _formato, ...semFormato } = snapE;
    void _formato;
    for (const [nome, snapshot] of [["retrato pendente", { retrato_pendente: true }], ["retrato sem formato 1", semFormato]] as const) {
      await gravarRetrato(snapshot);
      const s = await somada();
      check(`${nome}: a arquivada com venda continua no quadro, com archived true e vendas 25 ao vivo`,
        s.loja(E2.loja)?.archived === true && s.loja(E2.loja)?.sales === 25, j([s.nomes, s.loja(E2.loja) ?? "ausente"]));
      check(`${nome}: a arquivada só com diferença de entrega continua no quadro, com perdas 2`,
        s.loja(E4.loja)?.archived === true && s.loja(E4.loja)?.losses === 2, j([s.nomes, s.loja(E4.loja) ?? "ausente"]));
      check(`${nome}: os produtos somam 125 e a venda negativa da arquivada está na lista`, s.vendido === 125 && s.temNegativa, j([s.vendido, s.temNegativa]));
      check(`(continua) ${nome}: a ativa no quadro e a arquivada parada não`, s.loja(E1.loja)?.archived === false && !s.loja(E3.loja), j(s.nomes));
    }

    await gravarRetrato({ ...snapE, lojas: snapE.lojas.filter((l: Dado) => l.establishment_id !== E2.loja) });
    const fora = await somada();
    check("retrato válido sem a arquivada: ela fica fora do quadro e a ativa fica", !fora.loja(E2.loja) && !!fora.loja(E1.loja), j(fora.nomes));
    check("retrato válido sem a arquivada: os produtos da visão somada não contam as vendas dela (100)", fora.vendido === 100, j(fora.vendido));
    check("retrato válido sem a arquivada: a venda negativa dela não entra na lista", !fora.temNegativa, j(fora.temNegativa));
    const negTodas = await Res.vendasComMargemNegativaAction(db, dono, { establishment_id: "all", month: m1 });
    check("retrato válido sem a arquivada: nem na lista de todas as lojas, sem filtro de empresa",
      negTodas.ok && !negTodas.data.some((v) => v.sale_id === vNeg.data.id), j(negTodas));
    // Retrato gravado antes desta entrega: sem o campo da diferença de entrega.
    for (const l of snapE.lojas) delete l.apuracao.diferencaEntregaCent;
    await P.emporioPeriodClose.update({ where: { id: closeE.id }, data: { snapshot: snapE } });
    const velho = await quadroDe(E1.loja);
    check("retrato antigo, sem o campo: handover_differences 0, perdas 3 e result 37", velho.losses_detail.handover_differences === 0 && velho.losses === 3 && velho.result === 37,
      j([velho.losses_detail, velho.losses, velho.result]));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M182 (Módulo 39, Empório): a DRE de competência passou." : `\n❌ M182 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
