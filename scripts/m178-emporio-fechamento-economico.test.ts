import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { isDeepStrictEqual } from "node:util";
import { hojeEmBrasilia } from "@/lib/emporio/datas";

exigirBancoLocal();

/**
 * M178: Módulo 39 (Empório), Documento Mestre, Entrega 6b, Task 1: o fechamento econômico do mês (C114 a C116, Q432).
 * Roda: `npm run test:m178`
 *
 * Seção 1: a refatoração do Resultado não muda nada. O quadro de um cenário com venda, devolução, perda, fixa, frete,
 *   antecipação e baixas com juros e desconto foi medido ANTES da refatoração e está fixado aqui como valor literal.
 * Seção 2: `apurarLoja` devolve só números, textos e listas (vai e volta por JSON sem mudar).
 * Seção 3: fechar o econômico: a linha, o retrato (lojas, resumo, pendências), a prévia, as recusas e a chave repetida.
 * Seção 4: permissões, independência do financeiro, reabrir e o Histórico.
 * Seção 5: a rota.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M178: Módulo 39 (Empório), Entrega 6b, Task 1: fechamento econômico do mês\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);
let seq = 0;
const chave = (p: string) => `m178-${p}-${stamp}-${(seq += 1)}`;

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST", url: string, corpo?: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

/**
 * Valores medidos no código ANTES da refatoração, com a suíte rodada contra o `resultadoDaLojaAction` original.
 * Sem `tracking.days`, que entra como `dias_com_venda`; os ids de loja viram `<A>`, `<A2>` e `<B>`.
 */
// O cenário cai sempre no mês passado, que já terminou: os dias dele dependem de qual mês é.
const [ANO_DE_HOJE, MES_DE_HOJE] = hojeEmBrasilia().split("-").map(Number);
const DIAS_DO_MES_PASSADO = new Date(Date.UTC(ANO_DE_HOJE, MES_DE_HOJE - 1, 0)).getUTCDate();

const SEM_VENDA = { margin_pct: null, losses: 0, fixed_expenses: 0, anticipation_costs: 0, boleto_interest: 0, boleto_discount: 0, discount_given: 0, discount_obtained: 0, charges_received: 0, charges_paid: 0, result: 0 };
const LOJA_VAZIA = {
  sales: 0, margin: 0, ...SEM_VENDA,
  freight: { received: 0, paid: 0, difference: 0 },
  commissions: { sellers: 0, franchisees: 0 },
  franchisee_credit: { received: 0, returned: 0, paid: 0 },
  card_cost: { card_sales: 0, mdr: 0, anticipation: 0, adjustments: 0, pct: null },
};
const QUADRO_MEDIDO = {
  month: "MES",
  sales: 280,
  sales_count: 2,
  returns_amount: 20,
  cost: 112,
  variable_expenses: 15,
  variable_expenses_by_rule: [{ name: "M178 Comissão", amount: 15 }],
  card_fees: 0,
  margin: 153,
  margin_pct: 54.64,
  losses: 12,
  losses_detail: { stock_losses: 12, transfer_differences: 0, cash_count_differences: 0, handover_differences: 0 },
  fixed_expenses: 300,
  fixed_expenses_items: [{ name: "M178 Aluguel", establishment_id: "<A>", amount: 300, due_date: "MES-10", status: "pending" }],
  freight: { received: 20, paid: 20, difference: 0 },
  commissions: { sellers: 0, franchisees: 0 },
  franchisee_credit: { received: 0, returned: 0, paid: 0 },
  anticipation_costs: 15,
  boleto_interest: 0,
  boleto_discount: 0,
  discount_given: 10,
  discount_obtained: 5,
  charges_received: 4,
  charges_paid: 8,
  result: -183,
  card_cost: { card_sales: 0, mdr: 0, anticipation: 15, adjustments: 0, pct: null },
  break_even: {
    status: "ok",
    amount: 549.02,
    missing: 269.02,
    margin_pct_used: 54.64,
    basis: "ultimos_30_dias",
    message: "Poucas vendas no mês (menos de 10): calculado pela margem dos últimos 30 dias.",
  },
  estimated: true,
  estimated_reasons: ["1 perda sem custo conhecido, contada(s) como zero.", "1 conta fixa do mês ainda não paga."],
  tracking: { days_in_month: DIAS_DO_MES_PASSADO, days_elapsed: DIAS_DO_MES_PASSADO, projected_sales: 280, dias_com_venda: [["MES-10", 200], ["MES-12", -20], ["MES-20", 100]] },
};
const ESPERADO_DA_LOJA: Dado = { establishment_id: "<A>", establishment_name: "Loja A M178", ...QUADRO_MEDIDO };
const ESPERADO_DE_TODAS: Dado = {
  establishment_id: "all",
  establishment_name: "Todas as lojas",
  ...QUADRO_MEDIDO,
  stores: [
    { establishment_id: "<A2>", name: "Loja A2 M178", ...LOJA_VAZIA, archived: false },
    {
      establishment_id: "<A>", name: "Loja A M178", sales: 280, margin: 153, margin_pct: 54.64, losses: 12, fixed_expenses: 300,
      freight: { received: 20, paid: 20, difference: 0 },
      commissions: { sellers: 0, franchisees: 0 },
      franchisee_credit: { received: 0, returned: 0, paid: 0 },
      anticipation_costs: 15, boleto_interest: 0, boleto_discount: 0, discount_given: 10, discount_obtained: 5, charges_received: 4, charges_paid: 8,
      result: -183,
      card_cost: { card_sales: 0, mdr: 0, anticipation: 15, adjustments: 0, pct: null },
      archived: false,
    },
    { establishment_id: "<B>", name: "Loja B M178", ...LOJA_VAZIA, archived: false },
  ],
};

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture, papelFinanceiro } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const F = await import("@/lib/emporio/fechamento");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const V = await import("@/lib/actions/emporio-vendas");
  const Desp = await import("@/lib/actions/emporio-despesas");
  const Res = await import("@/lib/actions/emporio-resultado");
  const Fech = (await import("@/lib/actions/emporio-fechamentos")) as Dado;
  const { CATEGORIA_ANTECIPACAO } = await import("@/lib/emporio/cartao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    lista: () => import("@/app/api/v1/emporio/finance/period-closes/route"),
    previa: () => import("@/app/api/v1/emporio/finance/period-closes/preview/route"),
    reabrir: () => import("@/app/api/v1/emporio/finance/period-closes/[id]/reopen/route"),
    devolver: () => import("@/app/api/v1/emporio/sales/[id]/return/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const atual = M.mesAtualEmBrasilia();
    const mesAtual = M.textoDoMes(atual);
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const mesLido = M.lerMes(mesPassado)!;
    const janela = { de: M.inicioDoMesInstante(mesLido), ate: M.inicioDoMesInstante(M.somarMeses(mesLido, 1)) };
    const em = (dia: string) => new Date(`${mesPassado}-${dia}T15:00:00.000Z`);
    const diaDeCalendario = (dia: string) => new Date(`${mesPassado}-${dia}T00:00:00.000Z`);

    const t = await prisma.tenant.create({
      data: { name: `M178 ${stamp}`, document: `M178${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M178" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M178" } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M178", company_id: empA.id } });
    const lojaA2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A2 M178", company_id: empA.id } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Arquivada M178", company_id: empA.id, archived_at: new Date() } });
    const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja B M178", company_id: empB.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M178 ${suf}`, email: `m178-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...papelDeFixture(role), ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const finRow = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const finSemEcoRow = await mkUser("fin-se", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [], emporio_close_denied: ["fechar_economico"] });
    const finSemFinRow = await mkUser("fin-sf", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [], emporio_close_denied: ["fechar_financeiro"] });
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokSemEco = await token(finSemEcoRow.email);
    const tokSemFin = await token(finSemFinRow.email);
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    // ------------------------------------------------------------------ o cenário do mês passado, na Loja A
    const cat = await db.productCategory.create({ data: scoped({ name: `M178 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M178 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: lojaA.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: lojaA.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: lojaA.id, number: 1 } });
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, establishment_id: lojaA.id, cash_register_id: caixa.id, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
    });
    await abrirTurnoDeTeste(db, ator, lojaA.id);
    const regra = await Desp.criarRegraVariavelAction(db, ator, { establishment_id: lojaA.id, name: "M178 Comissão", kind: "percentual", value: 5 });
    if (!regra.ok) throw new Error(`regra: ${j(regra)}`);

    const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M178 cliente ${stamp}` } });
    const vender = async (kg: number, frete: number, diaDaVenda: string) => {
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: lojaA.id, cash_register_id: caixa.id, customer_id: cliente.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: kg }],
        payments: [{ kind: "dinheiro", amount: kg * 10 + frete }],
        ...(frete > 0 ? { freight_amount: frete } : {}),
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const id = (r.data as Dado).id as string;
      await P.emporioSale.update({ where: { id }, data: { sold_at: em(diaDaVenda) } });
      return id;
    };
    const S1 = await vender(20, 20, "10");
    await vender(10, 0, "20");
    const item1 = await P.emporioSaleItem.findFirst({ where: { sale_id: S1 } });
    const dev = await chamar(tok, R.devolver, "POST", `emporio/sales/${S1}/return`, {
      operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: caixa.id, items: [{ sale_item_id: item1?.id, quantity: 2 }],
    }, S1);
    if (dev.status !== 201 && dev.status !== 200) throw new Error(`devolução de preparação: ${dev.status} ${j(dev.corpo)}`);
    await P.emporioSaleReturn.updateMany({ where: { sale_id: S1 }, data: { returned_at: em("12") } });

    const produto = await P.emporioProduct.findFirst({ where: { id: prod.data.id } });
    if (!produto) throw new Error("produto do Empório não achado");
    // Perda de 3 kg a R$ 4 (R$ 12), e uma sem custo conhecido.
    await P.stockMovement.create({
      data: { tenant_id: t.id, product_id: produto.product_id, establishment_id: lojaA.id, movement_type: "perda", quantity: 3, unit_cost: 4, occurred_at: em("14") },
    });
    await P.stockMovement.create({
      data: { tenant_id: t.id, product_id: produto.product_id, establishment_id: lojaA.id, movement_type: "perda", quantity: 1, occurred_at: em("15") },
    });
    // Fixa de R$ 300 (não paga) pelo vencimento no mês.
    const modelo = await P.fixedExpenseTemplate.create({
      data: { tenant_id: t.id, name: "M178 Aluguel", category: "Aluguel", amount: 300, due_day: 10, split_kind: "percentual", starts_on: diaDeCalendario("01") },
    });
    const entradaFixa = await P.financialEntry.create({
      data: { tenant_id: t.id, entry_type: "expense", amount: 300, related_module: "emporio", establishment_id: lojaA.id, due_date: diaDeCalendario("10"), status: "pending" },
    });
    await P.fixedExpenseOccurrence.create({
      data: { tenant_id: t.id, template_id: modelo.id, establishment_id: lojaA.id, period: diaDeCalendario("01"), financial_entry_id: entradaFixa.id },
    });
    // Antecipação de R$ 15, paga no dia da operação.
    await P.financialEntry.create({
      data: { tenant_id: t.id, entry_type: "expense", amount: 15, category: CATEGORIA_ANTECIPACAO, related_module: "emporio", establishment_id: lojaA.id, due_date: diaDeCalendario("12"), status: "paid" },
    });
    // Baixa de fiado com desconto de R$ 10 e juros de R$ 4; baixa de conta a pagar com juros de R$ 8 e desconto de R$ 5.
    const aReceber = await P.financialEntry.create({
      data: { tenant_id: t.id, entry_type: "income", amount: 100, related_module: "emporio", establishment_id: lojaA.id, due_date: diaDeCalendario("05"), status: "paid" },
    });
    await P.financialPayment.create({ data: { tenant_id: t.id, entry_id: aReceber.id, amount: 100, paid_at: em("15"), discount_amount: 10, interest_amount: 4 } });
    const aPagar = await P.financialEntry.create({
      data: { tenant_id: t.id, entry_type: "expense", amount: 200, related_module: "emporio", establishment_id: lojaA.id, due_date: diaDeCalendario("06"), status: "paid" },
    });
    await P.financialPayment.create({ data: { tenant_id: t.id, entry_id: aPagar.id, amount: 200, paid_at: em("16"), interest_amount: 8, discount_amount: 5 } });
    // Despesa no "A classificar" da empresa A, vencida no mês passado (pendência do retrato).
    const aClassificar = await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"));
    await P.financialEntry.create({
      data: {
        tenant_id: t.id, entry_type: "expense", amount: 50, related_module: "emporio", establishment_id: lojaA2.id, due_date: diaDeCalendario("08"),
        status: "pending", emporio_cost_center_id: aClassificar, emporio_manual: true, emporio_manual_description: "M178 a classificar",
      },
    });

    const normalizar = (v: Dado) => {
      // `frozen` (C117, Task 2) é aditivo e vazio sem retrato: a medida de antes da refatoração não o tem.
      const { tracking, stores, frozen, ...resto } = v;
      void frozen;
      const dias = (tracking.days as Dado[]).filter((d) => d.sales !== 0).map((d) => [d.date, d.sales]);
      const cru = j({ ...resto, tracking: { ...tracking, days: undefined, dias_com_venda: dias }, ...(stores ? { stores } : {}) });
      const texto = cru
        .split(lojaA.id).join("<A>")
        .split(lojaA2.id).join("<A2>")
        .split(lojaB.id).join("<B>")
        .split(mesPassado).join("MES");
      return JSON.parse(texto) as Dado;
    };
    const quadroDaLoja = async () => {
      const r = await Res.resultadoDaLojaAction(db, ator, { establishment_id: lojaA.id, month: mesPassado });
      if (!r.ok) throw new Error(`resultado: ${j(r)}`);
      return normalizar(r.data);
    };
    const quadroDeTodas = async () => {
      const r = await Res.resultadoDaLojaAction(db, ator, { establishment_id: "all", month: mesPassado });
      if (!r.ok) throw new Error(`resultado todas: ${j(r)}`);
      return normalizar(r.data);
    };

    // ------------------------------------------------------------------ seção 1: a refatoração não muda nada
    console.log("Seção 1: o quadro do Resultado, medido antes da refatoração");
    const medidoLoja = await quadroDaLoja();
    const medidoTodas = await quadroDeTodas();
    check("o quadro da Loja A é igual ao medido antes da refatoração", isDeepStrictEqual(medidoLoja, ESPERADO_DA_LOJA), j(medidoLoja));
    check("o quadro de Todas as lojas é igual ao medido antes da refatoração", isDeepStrictEqual(medidoTodas, ESPERADO_DE_TODAS), j(medidoTodas));

    // ------------------------------------------------------------------ seção 2: a apuração é JSON-safe
    console.log("\nSeção 2: ApuracaoDaLoja só com números, textos e listas (C114)");
    const apuracao = await (Res as Dado).apurarLoja(db, lojaA.id, mesLido, janela);
    check("JSON.parse(JSON.stringify(apuracao)) devolve o mesmo objeto", isDeepStrictEqual(JSON.parse(j(apuracao)), apuracao), j(apuracao).slice(0, 400));
    check("a apuração traz os campos de C114", ["vendasCent", "custoCent", "margemCent", "perdasCent", "fixasCent", "n_vendas", "por_dia", "regras", "fixas", "ultimos30"].every((k) => k in apuracao), Object.keys(apuracao).join(","));
    check("ultimos30 é nulo na leitura sem retrato", apuracao.ultimos30 === null);
    check("regras é lista de { name, cent } e fixas é lista no formato do quadro", Array.isArray(apuracao.regras) && apuracao.regras[0]?.name === "M178 Comissão" && Array.isArray(apuracao.fixas) && apuracao.fixas[0]?.due_date === `${mesPassado}-10`, j([apuracao.regras, apuracao.fixas]));
    check("por_dia é Record dia -> centavos, líquido da devolução", apuracao.por_dia?.[`${mesPassado}-10`] === 20000 && apuracao.por_dia?.[`${mesPassado}-12`] === -2000, j(apuracao.por_dia));

    // ------------------------------------------------------------------ seção 3: fechar o econômico
    console.log("\nSeção 3: fechar o econômico (C115, C116)");
    const fechar = (tk: string, corpo: Dado) => chamar(tk, R.lista, "POST", "emporio/finance/period-closes", corpo);
    const reabrir = (tk: string, id: string, corpo: Dado) => chamar(tk, R.reabrir, "POST", `emporio/finance/period-closes/${id}/reopen`, corpo, id);
    const previa = (tk: string, companyId: string, kind?: string) =>
      chamar(tk, R.previa, "GET", `emporio/finance/period-closes/preview?company_id=${companyId}&month=${mesPassado}${kind ? `&kind=${kind}` : ""}`);
    const linhasDe = (companyId: string, month: string, kind: string) =>
      P.emporioPeriodClose.findMany({ where: { company_id: companyId, month, kind }, orderBy: { created_at: "asc" } }) as Promise<Dado[]>;

    const corrente = await Fech.fecharMesEconomicoAction(db, ator, { company_id: empA.id, month: mesAtual });
    check("mês corrente recusa MES_NAO_TERMINOU (422, month)", !corrente.ok && corrente.code === "MES_NAO_TERMINOU" && corrente.status === 422 && corrente.field === "month", j(corrente));

    const previaA = await Fech.lerPreviaDoFechamentoEconomicoAction(db, ator, { company_id: empA.id, month: mesPassado });
    check("a prévia devolve o retrato", previaA.ok && previaA.data?.formato === 1 && previaA.data?.month === mesPassado, j(previaA).slice(0, 300));
    check("a prévia não grava nada", (await linhasDe(empA.id, mesPassado, "economico")).length === 0);

    const k1 = chave("eco");
    const f1 = await fechar(tok, { company_id: empA.id, month: mesPassado, kind: "economico", operation_key: k1 });
    check("fechar o econômico de novembro: 201, kind economico", f1.status === 201 && f1.corpo.data?.kind === "economico" && f1.corpo.data?.month === mesPassado, j(f1.corpo));
    const linha = (await linhasDe(empA.id, mesPassado, "economico"))[0];
    check("a linha grava kind economico, quem fechou e vigente", linha?.kind === "economico" && linha?.closed_by_user_id === ownerRow.id && linha?.reopened_at === null);
    const snap = linha?.snapshot as Dado;
    check("o retrato tem formato 1, mês e empresa", snap?.formato === 1 && snap?.month === mesPassado && snap?.company?.id === empA.id && snap?.company?.name === "AGROMAX M178", j(snap).slice(0, 200));
    const nomes = ((snap?.lojas ?? []) as Dado[]).map((l) => l.name).sort();
    check("as lojas do retrato são as da empresa, sem a arquivada e sem a de outra empresa", j(nomes) === j(["Loja A M178", "Loja A2 M178"]), j(nomes));
    const retratoA = ((snap?.lojas ?? []) as Dado[]).find((l) => l.establishment_id === lojaA.id);
    check("a apuração da Loja A no retrato é a calculada na hora (menos ultimos30, que só o retrato traz)", isDeepStrictEqual({ ...retratoA?.apuracao, ultimos30: null }, apuracao), j(retratoA?.apuracao).slice(0, 300));
    check("o retrato traz ultimos30 com as vendas da janela", retratoA?.apuracao?.ultimos30 !== null && typeof retratoA?.apuracao?.ultimos30?.n === "number", j(retratoA?.apuracao?.ultimos30));
    const linhaA = snap?.resumo?.lojas?.find?.((l: Dado) => l.establishment_id === lojaA.id);
    check("o resumo traz sales, margin, fixed_expenses, losses e result por loja e no total", ["sales", "margin", "fixed_expenses", "losses", "result"].every((k) => typeof linhaA?.[k] === "number" && typeof snap?.resumo?.total?.[k] === "number"), j(snap?.resumo));
    const esperadoLoja = medidoLoja as Dado;
    check("o resumo da Loja A bate com o quadro vivo", linhaA?.sales === esperadoLoja.sales && linhaA?.margin === esperadoLoja.margin && linhaA?.losses === esperadoLoja.losses && linhaA?.fixed_expenses === esperadoLoja.fixed_expenses && linhaA?.result === esperadoLoja.result, j([linhaA, esperadoLoja.result]));
    check("as pendências trazem a despesa no A classificar vencida no mês", snap?.pendencias?.a_classificar?.count >= 1 && snap?.pendencias?.a_classificar?.total >= 50, j(snap?.pendencias));
    check("as pendências trazem fixas não pagas, itens estimados e perdas sem custo", snap?.pendencias?.fixas_nao_pagas === 1 && snap?.pendencias?.perdas_sem_custo === 1 && typeof snap?.pendencias?.itens_estimados === "number", j(snap?.pendencias));
    check("o retrato leva generated_at e a operation_key", typeof snap?.generated_at === "string" && snap?.operation_key === k1);

    const previaDepois = await previa(tok, empA.id, "economico");
    const semHora = (x: Dado) => ({ ...x, generated_at: undefined, operation_key: undefined });
    check("a prévia devolve o mesmo retrato que foi gravado (menos a hora e a chave)", previaDepois.status === 200 && isDeepStrictEqual(JSON.parse(j(semHora(previaDepois.corpo.data))), JSON.parse(j(semHora(snap)))), j(previaDepois.corpo).slice(0, 300));
    check("a prévia, depois de fechada, continua sem gravar outra linha", (await linhasDe(empA.id, mesPassado, "economico")).length === 1);

    const f1b = await fechar(tok, { company_id: empA.id, month: mesPassado, kind: "economico", operation_key: k1 });
    check("a mesma operation_key: 200 com o mesmo id", f1b.status === 200 && f1b.corpo.data?.id === f1.corpo.data?.id, j(f1b.corpo));
    check("a mesma operation_key grava uma linha só", (await linhasDe(empA.id, mesPassado, "economico")).length === 1);
    const f1c = await fechar(tok, { company_id: empA.id, month: mesPassado, kind: "economico" });
    check("fechar duas vezes recusa JA_FECHADO com a frase do resultado (409, month)", erroDe(f1c, 409, "month", "JA_FECHADO") && f1c.corpo.error.message === "O resultado desse mês já está fechado para essa empresa.", j(f1c.corpo));

    // ------------------------------------------------------------------ seção 4: permissões, independência, reabrir
    console.log("\nSeção 4: permissões, independência do financeiro e reabrir");
    const negSem = await fechar(tokSemEco, { company_id: empB.id, month: mesPassado, kind: "economico" });
    check("Financeiro com fechar_economico negada recebe 403", erroDe(negSem, 403), j(negSem.corpo));
    check("o 403 não gravou nada", (await linhasDe(empB.id, mesPassado, "economico")).length === 0);
    const soFin = await fechar(tokSemFin, { company_id: empB.id, month: mesPassado, kind: "economico" });
    check("Financeiro com só fechar_financeiro negada fecha o econômico (201)", soFin.status === 201 && soFin.corpo.data?.kind === "economico", j(soFin.corpo));
    const finDepois = await fechar(tok, { company_id: empB.id, month: mesPassado });
    check("o financeiro da mesma empresa e mês fecha depois do econômico (201)", finDepois.status === 201 && finDepois.corpo.data?.kind === "financeiro", j(finDepois.corpo));
    const finPrimeiro = await fechar(tok, { company_id: empA.id, month: mesPassado, kind: "financeiro" });
    check("e o inverso: econômico já fechado, o financeiro fecha também (201)", finPrimeiro.status === 201 && finPrimeiro.corpo.data?.kind === "financeiro", j(finPrimeiro.corpo));
    const lojasB = await prisma.emporioPeriodClose.findMany({ where: { company_id: empB.id, month: mesPassado } });
    check("econômico e financeiro de B convivem vigentes, um sem o outro", lojasB.length === 2 && lojasB.every((l) => l.reopened_at === null));

    const semMotivo = await reabrir(tok, linha.id, { reason: "  " });
    check("reabrir sem motivo recusa REASON_REQUIRED", erroDe(semMotivo, 422, "reason", "REASON_REQUIRED"), j(semMotivo.corpo));
    const reab = await reabrir(tok, linha.id, { reason: "Faltou lançar o aluguel" });
    check("reabrir o econômico com motivo funciona (200, kind economico)", reab.status === 200 && reab.corpo.data?.kind === "economico", j(reab.corpo));
    const hist = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "fechamento.reabrir", target_id: linha.id } })) as Dado[];
    check("o Histórico diz Reabriu o resultado", hist.length === 1 && (hist[0].summary as string).startsWith("Reabriu o resultado de "), hist[0]?.summary);
    const refechado = await fechar(tok, { company_id: empA.id, month: mesPassado, kind: "economico" });
    check("depois de reaberto, fecha de novo (201) e fica uma vigente", refechado.status === 201 && (await linhasDe(empA.id, mesPassado, "economico")).filter((l) => l.reopened_at === null).length === 1, j(refechado.corpo));

    // ------------------------------------------------------------------ seção 5: a rota
    console.log("\nSeção 5: a rota");
    const prevRota = await previa(tok, empB.id, "economico");
    check("GET preview?kind=economico devolve o retrato (200)", prevRota.status === 200 && prevRota.corpo.data?.formato === 1 && Array.isArray(prevRota.corpo.data?.lojas), j(prevRota.corpo).slice(0, 300));
    const prevFin = await previa(tok, empB.id);
    check("sem kind, a prévia continua sendo a financeira", prevFin.status === 200 && prevFin.corpo.data?.summary?.places !== undefined && prevFin.corpo.data?.formato === undefined, j(prevFin.corpo).slice(0, 200));
    const kindRuim = await fechar(tok, { company_id: empA.id, month: mesPassado, kind: "outro" });
    check("kind desconhecido recusa no campo kind (422)", erroDe(kindRuim, 422, "kind"), j(kindRuim.corpo));
    const semLoja = await fechar(tokFin, { company_id: empA.id, month: mesAtual, kind: "economico" });
    check("pela rota, mês corrente também recusa MES_NAO_TERMINOU", erroDe(semLoja, 422, "month", "MES_NAO_TERMINOU"), j(semLoja.corpo));
    // Empresa sem nenhuma loja ativa: o resultado fecha com lojas vazio e total zerado (o Resultado é por loja).
    const empC = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Sem Loja M178" } });
    await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Arquivada C M178", company_id: empC.id, archived_at: new Date() } });
    const zero = { sales: 0, margin: 0, fixed_expenses: 0, losses: 0, result: 0 };
    const prevC = await previa(tok, empC.id, "economico");
    check("empresa sem loja ativa: prévia econômica ok, lojas vazio e total zero", prevC.status === 200 && prevC.corpo.data?.lojas?.length === 0 && prevC.corpo.data?.resumo?.lojas?.length === 0 && isDeepStrictEqual(prevC.corpo.data?.resumo?.total, zero), j(prevC.corpo).slice(0, 300));
    const fecC = await fechar(tok, { company_id: empC.id, month: mesPassado, kind: "economico" });
    check("empresa sem loja ativa: fechar o econômico responde 201", fecC.status === 201 && fecC.corpo.data?.kind === "economico", j(fecC.corpo));
    const snapC = ((await linhasDe(empC.id, mesPassado, "economico"))[0]?.snapshot ?? {}) as Dado;
    check("o retrato dela grava lojas vazio e total zero", snapC.lojas?.length === 0 && isDeepStrictEqual(snapC.resumo?.total, zero), j(snapC).slice(0, 300));
    void [lojaB, F, tokFin];
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.emporioPeriodClose.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }
}

main()
  .then(() => {
    if (falhas > 0) {
      console.log(`\n❌ M178: ${falhas} falha(s)`);
      process.exit(1);
    }
    console.log("\n✅ M178 completo");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
