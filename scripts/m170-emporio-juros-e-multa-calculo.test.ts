import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M170: Módulo 39 (Empório), Documento Mestre, Entrega 4c-3, Task 2: juros e multa automáticos, o cálculo puro, a
 * resolução da regra de um título, o conferente da baixa, as regras e a prévia (C94 a C98, C100 a C102).
 * Roda: `npm run test:m170`
 *
 * As regras puras rodam direto; as regras e a prévia passam pelas ROTAS (Request construído com token).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💸 M170: Módulo 39 (Empório), Entrega 4c-3: juros e multa, cálculo, regras e prévia\n");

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
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const somaDias = (k: number) => new Date(Date.now() + k * DIA);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "PUT" | "DELETE", url: string, corpo?: unknown): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelFinanceiro, papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Enc = await import("@/lib/emporio/encargos");
  const Bx = await import("@/lib/emporio/baixas");
  const Ae = await import("@/lib/actions/emporio-encargos");
  const { CATEGORIA_ENTRE_EMPRESAS_RECEBER } = await import("@/lib/actions/emporio-entre-empresas");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const R = {
    regras: () => import("@/app/api/v1/emporio/finance/charge-rules/route"),
    previa: () => import("@/app/api/v1/emporio/finance/charges/route"),
  };

  // ------------------------------------------------------------------ Seção 1: cálculo puro
  console.log("Seção 1: cálculo puro (C96)");
  check("diasDeAtraso: 10 dias", Enc.diasDeAtraso("2026-11-01", "2026-11-11") === 10);
  check("diasDeAtraso: o mesmo dia dá 0", Enc.diasDeAtraso("2026-11-01", "2026-11-01") === 0);
  check("diasDeAtraso: antes do vencimento dá 0", Enc.diasDeAtraso("2026-11-10", "2026-11-01") === 0);
  check("diasDeAtraso: sem vencimento dá 0", Enc.diasDeAtraso(null, "2026-11-11") === 0);
  check("diasDeAtraso: atravessa a virada do ano", Enc.diasDeAtraso("2026-12-25", "2027-01-05") === 11);
  const regra = { finePct: 2, interestMonthPct: 1, graceDays: 0 };
  const c1 = Enc.calcularEncargos(100000, regra, 30);
  check("calcular: 1000 com 30 dias dá multa 2000 e juros 1000", c1.multaCent === 2000 && c1.jurosCent === 1000, j(c1));
  const c2 = Enc.calcularEncargos(40000, regra, 10);
  check("calcular: 400 com 10 dias dá multa 800 e juros 133", c2.multaCent === 800 && c2.jurosCent === 133, j(c2));
  const comCarencia = { ...regra, graceDays: 5 };
  const c3 = Enc.calcularEncargos(40000, comCarencia, 5);
  check("calcular: com carência de 5 e 5 dias de atraso dá zero", c3.multaCent === 0 && c3.jurosCent === 0, j(c3));
  const c4 = Enc.calcularEncargos(40000, comCarencia, 6);
  check("calcular: com 6 dias, juros sobre 6 dias (Q426) e a multa inteira", c4.multaCent === 800 && c4.jurosCent === 80, j(c4));
  const c5 = Enc.calcularEncargos(40000, null, 60);
  check("calcular: regra nula dá zero", c5.multaCent === 0 && c5.jurosCent === 0);
  const c6 = Enc.calcularEncargos(50, { finePct: 1, interestMonthPct: 0, graceDays: 0 }, 1);
  check("calcular: meio centavo sobe (0,5 vira 1)", c6.multaCent === 1, j(c6));

  console.log("\nSeção 2: resolverBaixaComRegra (C98)");
  const r1 = Enc.resolverBaixaComRegra(100000, 51000, null, { juros: false, multa: false }, regra, 30);
  check("dinheiro 510: principal 495,15, multa 9,90, juros 4,95, dinheiro 510", r1.ok && r1.data.principalCent === 49515 && r1.data.calculado?.multaCent === 990 && r1.data.calculado?.jurosCent === 495 && r1.data.dinheiroCent === 51000, j(r1));
  check("o ajuste devolvido carrega os encargos calculados", r1.ok && r1.data.ajuste?.jurosCent === 495 && r1.data.ajuste?.multaCent === 990, j(r1));
  const r1b = Enc.resolverBaixaComRegra(100000, 51001, null, { juros: false, multa: false }, regra, 30);
  check("com 49516 de principal o dinheiro seria 51001: com 510,01 cabe um centavo a mais", r1b.ok && r1b.data.principalCent === 49516 && r1b.data.dinheiroCent === 51001, j(r1b));
  const r2 = Enc.resolverBaixaComRegra(100000, 1000, { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 1500, motivo: null }, { juros: false, multa: false }, regra, 30);
  check("dinheiro que não cobre o encargo manual: principal 0", r2.ok && r2.data.principalCent === 0 && r2.data.dinheiroCent === 0, j(r2));
  const r3 = Enc.resolverBaixaComRegra(100000, 999999, null, { juros: false, multa: false }, regra, 30);
  check("dinheiro de sobra: o principal é o aberto e o dinheiro cobre os encargos", r3.ok && r3.data.principalCent === 100000 && r3.data.dinheiroCent === 103000, j(r3));
  const r4 = Enc.resolverBaixaComRegra(100000, 51000, { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: null }, { juros: true, multa: false }, regra, 30);
  check("juros informados (zero) ficam zero e a multa vem calculada", r4.ok && r4.data.ajuste?.jurosCent === 0 && r4.data.calculado !== null && r4.data.ajuste?.multaCent === Math.round(r4.data.principalCent * 0.02), j(r4));
  const ajustes = [
    null,
    { descontoCent: 0, jurosCent: 100, multaCent: 50, outrosCent: 0, motivo: null },
    { descontoCent: 200, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: "amigo" },
    { descontoCent: 200, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: null },
    { descontoCent: 500000, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: "x" },
    { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 99999, motivo: null },
  ];
  const casos: [number, number, (typeof ajustes)[number]][] = [
    [100000, 51000, ajustes[0]], [100000, 51000, ajustes[1]], [100000, 51000, ajustes[2]], [100000, 51000, ajustes[3]], [100000, 51000, ajustes[4]], [100000, 1000, ajustes[5]],
  ];
  let todosIguais = true;
  for (const [aberto, disp, aj] of casos) {
    const a = Bx.resolverBaixa(aberto, disp, aj);
    const b = Enc.resolverBaixaComRegra(aberto, disp, aj, { juros: false, multa: false }, null, 30);
    const igual = a.ok === b.ok && (a.ok && b.ok ? a.data.principalCent === b.data.principalCent && a.data.dinheiroCent === b.data.dinheiroCent && b.data.calculado === null && j(b.data.ajuste) === j(aj) : !a.ok && !b.ok && a.code === b.code && a.field === b.field);
    if (!igual) { todosIguais = false; console.log("    diferente:", j(a), j(b)); }
  }
  check("regra nula: igual a resolverBaixa numa tabela de 6 casos", todosIguais);
  const r5 = Enc.resolverBaixaComRegra(100000, 51000, null, { juros: false, multa: false }, regra, 0);
  const r5b = Bx.resolverBaixa(100000, 51000, null);
  check("regra com atraso zero (em dia): igual ao de hoje", r5.ok && r5b.ok && r5.data.principalCent === r5b.data.principalCent && r5.data.calculado === null && r5.data.ajuste === null);
  check("encargosInformados: ausente e nulo não são informados; zero é informado",
    j(Bx.encargosInformados({})) === j({ juros: false, multa: false }) &&
      j(Bx.encargosInformados({ interest: null, fine: undefined })) === j({ juros: false, multa: false }) &&
      j(Bx.encargosInformados({ interest: 0, fine: 3 })) === j({ juros: true, multa: true }) &&
      j(Bx.encargosInformados(null)) === j({ juros: false, multa: false }));

  try {
    // ------------------------------------------------------------------ mundo
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M170 ${nome} ${stamp}`, document: `M170${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M170" } });
    const emp2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M170" } });
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M170", company_id: emp1.id } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M170" } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (tenantId: string, suf: string, role: "OWNER" | "ADMIN" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({
        data: { tenant_id: tenantId, name: `M170 ${suf}`, email: `m170-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra },
      });
    const ownerRow = await mkUser(t.id, "own", "OWNER");
    const finRow = await mkUser(t.id, "fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gerRow = await mkUser(t.id, "ger", "ADMIN", papelDeFixture("ADMIN"));
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokFin = await token(finRow.email);
    const tokGer = await token(gerRow.email);

    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const hoje = diaBr(new Date());
    const diaIso = (k: number) => diaBr(somaDias(k));

    const cliente = (nome: string) => prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M170 ${nome}`, phone: "(65) 99999-1234", document: null } });
    const fornecedor = (nome: string) => prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: `M170 ${nome}` } });
    const aReceber = async (cli: Dado, valor: number, vencDias: number) => {
      const venc = new Date(`${diaIso(vencDias)}T00:00:00.000Z`);
      const r = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: loja1.id, cost_center_id: receita, description: "Título M170", amount: valor, issued_on: new Date(`${diaIso(Math.min(0, vencDias))}T00:00:00.000Z`),
        parcelas: [{ amount: valor, due_date: venc }], customer_id: cli.id,
      } as Dado);
      if (!r.ok) throw new Error(`conta a receber: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const aPagar = async (forn: Dado, valor: number, vencDias: number) => {
      const r = await Dp.criarContaAvulsaAction(db, ator, {
        establishment_id: loja1.id, description: "Conta M170", amount: valor, due_date: new Date(`${diaIso(vencDias)}T00:00:00.000Z`), status: "pending",
        emporio_supplier_id: forn.id, cost_center_id: despesa,
      });
      if (!r.ok) throw new Error(`conta avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const regraNoBanco = (alvo: Dado, active: boolean, fine: number, juros: number, grace = 0) =>
      prisma.emporioChargeRule.create({
        data: { tenant_id: t.id, active, fine_pct: fine, interest_month_pct: juros, grace_days: grace, ...alvo },
      });
    const resolver = (entryId: string) => runSerializableTenantTransaction(db, (tx: Dado) => Ae.regraDoTitulo(tx, entryId));

    console.log("\nSeção 3: regraDoTitulo (C94, C95)");
    const cli = await cliente("Cliente");
    const cli2 = await cliente("Cliente 2");
    const forn = await fornecedor("Fornecedor");
    const tr1 = await aReceber(cli, 1000, -40);
    const tr2 = await aReceber(cli2, 1000, -40);
    const tp1 = await aPagar(forn, 500, -20);

    check("sem nenhuma regra: nulo", (await resolver(tr1)) === null && (await resolver(tp1)) === null);
    await regraNoBanco({ company_id: emp1.id, side: "receber" }, true, 2, 1, 0);
    const rEmp = await resolver(tr1);
    check("a regra da empresa vale e traz os três valores", rEmp?.origem === "empresa" && rEmp.regra.finePct === 2 && rEmp.regra.interestMonthPct === 1 && rEmp.regra.graceDays === 0, j(rEmp));
    check("a regra do lado receber da empresa não vale num título a pagar", (await resolver(tp1)) === null);
    await regraNoBanco({ company_id: emp1.id, side: "pagar" }, true, 5, 3, 2);
    const rPagarEmp = await resolver(tp1);
    check("a regra do lado pagar da empresa vale no título a pagar, e não no a receber", rPagarEmp?.origem === "empresa" && rPagarEmp.regra.finePct === 5 && rPagarEmp.regra.graceDays === 2 && (await resolver(tr1))?.regra.finePct === 2, j(rPagarEmp));
    const regraCliente = await regraNoBanco({ customer_id: cli.id, side: "receber" }, true, 10, 4, 1);
    const rCli = await resolver(tr1);
    check("a regra do cliente vence a da empresa", rCli?.origem === "cliente" && rCli.regra.finePct === 10 && rCli.regra.interestMonthPct === 4 && rCli.regra.graceDays === 1, j(rCli));
    check("o outro cliente segue a empresa", (await resolver(tr2))?.origem === "empresa");
    await regraNoBanco({ entry_id: tr1, side: "receber" }, true, 7, 0, 0);
    const rTit = await resolver(tr1);
    check("a regra do título vence a do cliente", rTit?.origem === "titulo" && rTit.regra.finePct === 7, j(rTit));
    await regraNoBanco({ supplier_id: forn.id, side: "pagar" }, true, 9, 9, 0);
    check("a regra do fornecedor vence a da empresa no a pagar", (await resolver(tp1))?.origem === "fornecedor");
    await prisma.emporioChargeRule.update({ where: { id: regraCliente.id }, data: { active: false } });
    await prisma.emporioChargeRule.deleteMany({ where: { tenant_id: t.id, entry_id: tr1 } });
    check("a regra do cliente com active = false dá nulo com a empresa ligada (isento)", (await resolver(tr1)) === null);
    await prisma.emporioChargeRule.updateMany({ where: { tenant_id: t.id, company_id: emp1.id, side: "receber" }, data: { active: false } });
    check("a empresa desligada, sem exceção, dá nulo", (await resolver(tr2)) === null);
    await prisma.emporioChargeRule.updateMany({ where: { tenant_id: t.id, company_id: emp1.id, side: "receber" }, data: { active: true } });

    const trEntre = await aReceber(cli2, 300, -10);
    await prisma.financialEntry.update({ where: { id: trEntre }, data: { category: CATEGORIA_ENTRE_EMPRESAS_RECEBER } });
    check("título entre empresas (a receber) dá nulo", (await resolver(trEntre)) === null);
    const trPago = await aReceber(cli2, 300, -10);
    await prisma.financialEntry.update({ where: { id: trPago }, data: { status: "paid" } });
    check("título liquidado dá nulo", (await resolver(trPago)) === null);
    // Cheque e boleto pelo caminho real da venda: o pagamento quita o lançamento da venda na hora (a parcela É o recebido).
    const Cat = await import("@/lib/actions/emporio-catalogo");
    const Est = await import("@/lib/actions/emporio-estoque");
    const V = await import("@/lib/actions/emporio-vendas");
    const { abrirTurnoDeTeste } = await import("./_emporio-turno");
    const cat = await db.productCategory.create({ data: scoped({ name: `M170 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M170 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja1.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja1.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja1.id, number: 1 } });
    await abrirTurnoDeTeste(db, ator, loja1.id);
    const vender = async (pagamento: Dado, n: number) => {
      const r = await V.venderAction(db, ator, {
        operation_key: `m170-venda-${stamp}-${n}`, establishment_id: loja1.id, cash_register_id: caixa.id, customer_id: cli.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 10 }],
        payments: [pagamento],
      } as Dado);
      if (!r.ok) throw new Error(`venda de ${pagamento.kind}: ${j(r)}`);
      return (r.data as Dado).id as string;
    };
    const lancamentosDaVenda = (vendaId: string) => prisma.financialEntry.findMany({ where: { tenant_id: t.id, related_module: "emporio", related_id: vendaId, entry_type: "income" } });
    const vCheque = await vender({ kind: "cheque", amount: 100, check: { holder_name: "Titular M170", number: "1", bank: "Banco", good_for: new Date(`${diaIso(-30)}T00:00:00.000Z`) } }, 1);
    const vBoleto = await vender({ kind: "boleto", amount: 100, boleto: { due_on: new Date(`${hoje}T00:00:00.000Z`), number: "B-170" } }, 2);
    const lCheque = await lancamentosDaVenda(vCheque);
    const lBoleto = await lancamentosDaVenda(vBoleto);
    console.log(`    (cheque: ${lCheque.map((l) => `${l.category}/${l.status}`).join(",") || "nenhum lançamento"}; boleto: ${lBoleto.map((l) => `${l.category}/${l.status}`).join(",") || "nenhum lançamento"})`);
    for (const [nome, ls] of [["cheque", lCheque], ["boleto", lBoleto]] as const) {
      for (const l of ls) await prisma.financialEntry.update({ where: { id: l.id }, data: { due_date: new Date(`${diaIso(-30)}T00:00:00.000Z`) } });
      const regras = await Promise.all(ls.map((l) => resolver(l.id)));
      check(`venda no ${nome}: regraDoTitulo dá nulo com a regra da empresa ligada (lançamento da venda: ${ls.length})`, regras.every((r) => r === null), j(regras));
      const pv = ls.length ? await chamar(tok, R.previa, "GET", `emporio/finance/charges?entry_ids=${ls.map((l) => l.id).join(",")}&date=${hoje}`) : null;
      check(`venda no ${nome}: a prévia dá ativo falso e encargo zero`, pv === null || (pv.status === 200 && (pv.corpo?.data?.charges ?? []).every((c: Dado) => c.ativo === false && c.multa_sobre_aberto === 0 && c.juros_sobre_aberto === 0)), j(pv?.corpo));
    }
    const tpDireto = await aPagar(forn, 50, -5);
    await prisma.financialEntry.update({ where: { id: tpDireto }, data: { emporio_direct: true } });
    check("lançamento direto a pagar dá nulo", (await resolver(tpDireto)) === null);
    const tpContra = await aPagar(forn, 50, -5);
    await prisma.financialEntry.update({ where: { id: tpContra }, data: { establishment_id: null, emporio_company_id: emp1.id, emporio_counterparty_company_id: emp2.id } });
    check("título a pagar entre empresas dá nulo", (await resolver(tpContra)) === null);
    check("id que não existe dá nulo", (await resolver("nao-existe")) === null);

    console.log("\nSeção 4: conferirEncargosDaBaixa (C98)");
    const conferir = (entryId: string, extra: Dado = {}) =>
      runSerializableTenantTransaction(db, (tx: Dado) =>
        Ae.conferirEncargosDaBaixa(tx, {
          entryId, dataBaixa: hoje, abertoCent: 100000, disponivelCent: 999999, ajuste: null,
          informados: { juros: false, multa: false }, motivoDispensa: null, gestao: false, ...extra,
        }),
      );
    // tr2: empresa receber ligada (2% e 1%), vencido há 40 dias, sem carência.
    const k1 = await conferir(tr2);
    check("com regra e atraso, os calculados entram sozinhos (40 dias: multa 20,00 e juros 13,33)",
      k1.ok && k1.data.principalCent === 100000 && k1.data.ajuste?.multaCent === 2000 && k1.data.ajuste?.jurosCent === 1333 &&
        k1.data.camposCalculados.fine_calculated_amount === 20 && k1.data.camposCalculados.interest_calculated_amount === 13.33 &&
        k1.data.camposCalculados.charges_rule_source === "empresa" && k1.data.camposCalculados.charges_days_late === 40 && k1.data.dispensa === null, j(k1));
    const k0 = await conferir(tr2, { dataBaixa: diaIso(-40) });
    check("em dia: campos vazios e ajuste como veio", k0.ok && Object.keys(k0.data.camposCalculados).length === 0 && k0.data.ajuste === null && k0.data.principalCent === 100000, j(k0));
    const k2 = await conferir(tr2, { ajuste: { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: null }, informados: { juros: true, multa: false } });
    check("juros zero de quem não é gestão: CHARGES_WAIVER_NOT_ALLOWED 403 em interest", !k2.ok && k2.status === 403 && k2.code === "CHARGES_WAIVER_NOT_ALLOWED" && k2.field === "interest", j(k2));
    const k3 = await conferir(tr2, { ajuste: { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: null }, informados: { juros: true, multa: false }, gestao: true });
    check("juros zero da gestão sem motivo: CHARGES_WAIVER_REASON_REQUIRED 422", !k3.ok && k3.status === 422 && k3.code === "CHARGES_WAIVER_REASON_REQUIRED" && k3.field === "charges_waiver_reason", j(k3));
    const k4 = await conferir(tr2, { ajuste: { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: null }, informados: { juros: true, multa: false }, gestao: true, motivoDispensa: "  amigo da casa " });
    check("juros zero da gestão com motivo: aplica, guarda o calculado e a dispensa",
      k4.ok && k4.data.ajuste?.jurosCent === 0 && k4.data.ajuste?.multaCent === 2000 && k4.data.camposCalculados.interest_calculated_amount === 13.33 &&
        k4.data.camposCalculados.charges_waiver_reason === "amigo da casa" && k4.data.dispensa?.calculado.jurosCent === 1333 && k4.data.dispensa?.aplicado.jurosCent === 0, j(k4));
    const k5 = await conferir(tr2, { ajuste: { descontoCent: 0, jurosCent: 5000, multaCent: 0, outrosCent: 0, motivo: null }, informados: { juros: true, multa: false } });
    check("juros maior que o calculado é aceito, sem dispensa", k5.ok && k5.data.ajuste?.jurosCent === 5000 && k5.data.dispensa === null, j(k5));
    const k6 = await conferir(tr2, { disponivelCent: 51000 });
    // 40 dias: multa 2% e juros 1%/30*40 = 1,3333% do principal; o dinheiro cobre os encargos primeiro.
    const maisUm = k6.ok ? k6.data.principalCent + 1 : 0;
    const encMaisUm = Enc.calcularEncargos(maisUm, { finePct: 2, interestMonthPct: 1, graceDays: 0 }, 40);
    check("com dinheiro limitado, o principal sai do dinheiro e cobre os encargos: cabe no dinheiro e um centavo a mais de principal passaria",
      k6.ok && k6.data.dinheiroCent <= 51000 && k6.data.ajuste !== null &&
        k6.data.principalCent + k6.data.ajuste.jurosCent + k6.data.ajuste.multaCent === k6.data.dinheiroCent &&
        maisUm + encMaisUm.jurosCent + encMaisUm.multaCent > 51000, j(k6));
    const k7 = await conferir(tr2, { ajuste: { descontoCent: 0, jurosCent: 0, multaCent: 0, outrosCent: 0, motivo: null }, informados: { juros: true, multa: false }, motivoDispensa: "x".repeat(301), gestao: true });
    check("motivo da dispensa acima de 300 caracteres recusa", !k7.ok && k7.status === 422 && k7.field === "charges_waiver_reason", j(k7));
    const k8 = await conferir(tp1, { abertoCent: 50000 });
    check("no a pagar, a regra do fornecedor (9% e 9%, 20 dias) entra: multa 45,00 e juros 30,00",
      k8.ok && k8.data.ajuste?.multaCent === 4500 && k8.data.ajuste?.jurosCent === 3000 && k8.data.camposCalculados.charges_rule_source === "fornecedor", j(k8));
    const kSem = await conferir(trEntre);
    check("título sem regra: campos vazios, principal = aberto e ajuste nulo", kSem.ok && Object.keys(kSem.data.camposCalculados).length === 0 && kSem.data.ajuste === null && kSem.data.principalCent === 100000 && kSem.data.dispensa === null, j(kSem));

    console.log("\nSeção 5: as regras pelas rotas (C100, C101, C102)");
    const U = "emporio/finance/charge-rules";
    const putEmpresa = (tk: string, corpo: Dado) => chamar(tk, R.regras, "PUT", U, corpo);
    const semPapel = await putEmpresa(tokGer, { company_id: emp2.id, side: "receber", active: true, fine_pct: 2, interest_month_pct: 1, grace_days: 0 });
    check("PUT de quem não é dono nem financeiro: 403", erroDe(semPapel, 403), j(semPapel));
    const fineAlto = await putEmpresa(tok, { company_id: emp2.id, side: "receber", active: true, fine_pct: 101, interest_month_pct: 1, grace_days: 0 });
    check("PUT com fine_pct 101: 422 no field fine_pct", erroDe(fineAlto, 422, "fine_pct"), j(fineAlto));
    const jurosAlto = await putEmpresa(tok, { company_id: emp2.id, side: "receber", active: true, fine_pct: 2, interest_month_pct: 100.5, grace_days: 0 });
    check("PUT com juros acima de 100: 422 em interest_month_pct", erroDe(jurosAlto, 422, "interest_month_pct"), j(jurosAlto));
    const carenciaAlta = await putEmpresa(tok, { company_id: emp2.id, side: "receber", active: true, fine_pct: 2, interest_month_pct: 1, grace_days: 366 });
    check("PUT com carência de 366: 422 em grace_days", erroDe(carenciaAlta, 422, "grace_days"), j(carenciaAlta));
    const ladoErrado = await putEmpresa(tok, { customer_id: cli.id, side: "pagar", active: true, fine_pct: 2, interest_month_pct: 1, grace_days: 0 });
    check("customer_id com side pagar é recusado", ladoErrado.status === 422 && ladoErrado.corpo?.error?.field === "side", j(ladoErrado));
    const doisAlvos = await putEmpresa(tok, { customer_id: cli.id, supplier_id: forn.id, active: true, fine_pct: 2, interest_month_pct: 1, grace_days: 0 });
    check("dois alvos de uma vez: 422", doisAlvos.status === 422, j(doisAlvos));
    const semAlvo = await putEmpresa(tok, { active: true, fine_pct: 2, interest_month_pct: 1, grace_days: 0 });
    check("nenhum alvo: 422", semAlvo.status === 422, j(semAlvo));
    const empresaDeB = await putEmpresa(tok, { company_id: empB.id, side: "receber", active: true, fine_pct: 2, interest_month_pct: 1, grace_days: 0 });
    check("empresa de outra conta: 404 em company_id", erroDe(empresaDeB, 404, "company_id"), j(empresaDeB));

    const novaEmpresa = await putEmpresa(tokFin, { company_id: emp2.id, side: "receber", active: true, fine_pct: 2, interest_month_pct: 1.5, grace_days: 3 });
    check("o financeiro grava a regra da empresa: 200 com os valores", novaEmpresa.status === 200 && novaEmpresa.corpo?.data?.rule?.fine_pct === 2 && novaEmpresa.corpo?.data?.rule?.interest_month_pct === 1.5 && novaEmpresa.corpo?.data?.rule?.grace_days === 3 && novaEmpresa.corpo?.data?.rule?.active === true, j(novaEmpresa));
    const logs1 = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "encargos.regra" }, orderBy: { created_at: "asc" } });
    check("o Histórico recebe encargos.regra com o antes e o depois", logs1.length === 1 && JSON.stringify(logs1[0].changes).includes("\"depois\":2") && JSON.stringify(logs1[0].changes).includes("\"antes\":null"), j(logs1.map((l) => l.changes)));
    const edita = await putEmpresa(tok, { company_id: emp2.id, side: "receber", active: false, fine_pct: 2, interest_month_pct: 1.5, grace_days: 3 });
    const logs2 = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "encargos.regra" }, orderBy: { created_at: "asc" } });
    const regrasDaEmpresa2 = await prisma.emporioChargeRule.count({ where: { tenant_id: t.id, company_id: emp2.id, side: "receber" } });
    check("gravar de novo atualiza a mesma regra (uma só linha) e o Histórico guarda o antes e o depois", edita.status === 200 && regrasDaEmpresa2 === 1 && logs2.length === 2 && JSON.stringify(logs2.at(-1)?.changes).includes("\"antes\":true"), j(logs2.map((l) => l.changes)));

    const excCliente = await putEmpresa(tok, { customer_id: cli2.id, active: true, fine_pct: 1, interest_month_pct: 0.5, grace_days: 0 });
    check("a regra de cliente grava sem informar o lado (receber)", excCliente.status === 200 && excCliente.corpo?.data?.rule?.side === "receber" && excCliente.corpo?.data?.rule?.customer_id === cli2.id, j(excCliente));
    const excForn = await putEmpresa(tok, { supplier_id: forn.id, side: "receber", active: true, fine_pct: 1, interest_month_pct: 0.5, grace_days: 0 });
    check("supplier_id com side receber é recusado", excForn.status === 422 && excForn.corpo?.error?.field === "side", j(excForn));
    const excTitulo = await putEmpresa(tok, { entry_id: tr2, active: false, fine_pct: 0, interest_month_pct: 0, grace_days: 0 });
    check("a regra de título (isento) grava", excTitulo.status === 200 && excTitulo.corpo?.data?.rule?.entry_id === tr2 && excTitulo.corpo?.data?.rule?.side === "receber", j(excTitulo));
    const excTituloNaoElegivel = await putEmpresa(tok, { entry_id: trEntre, active: true, fine_pct: 1, interest_month_pct: 1, grace_days: 0 });
    check("regra para título que não é elegível: 422 em entry_id", erroDe(excTituloNaoElegivel, 422, "entry_id"), j(excTituloNaoElegivel));
    const excTituloInexistente = await putEmpresa(tok, { entry_id: "nao-existe", active: true, fine_pct: 1, interest_month_pct: 1, grace_days: 0 });
    check("título inexistente: 404 em entry_id", erroDe(excTituloInexistente, 404, "entry_id"), j(excTituloInexistente));

    const lista = await chamar(tok, R.regras, "GET", U);
    const regras: Dado[] = lista.corpo?.data?.rules ?? [];
    check("GET lista as regras das empresas e as exceções", lista.status === 200 && regras.some((r) => r.company_id === emp2.id) && regras.some((r) => r.customer_id === cli2.id) && regras.some((r) => r.entry_id === tr2), j(lista.corpo).slice(0, 400));
    const listaDaEmpresa = await chamar(tok, R.regras, "GET", `${U}?company_id=${emp2.id}`);
    check("GET com company_id traz só as regras daquela empresa entre as de empresa", (listaDaEmpresa.corpo?.data?.rules ?? []).filter((r: Dado) => r.company_id).every((r: Dado) => r.company_id === emp2.id), j(listaDaEmpresa.corpo).slice(0, 300));
    const listaSemPapel = await chamar(tokGer, R.regras, "GET", U);
    check("GET de quem não é dono nem financeiro: 403", erroDe(listaSemPapel, 403), j(listaSemPapel));

    const delEmpresa = await chamar(tok, R.regras, "DELETE", `${U}?company_id=${emp2.id}&side=receber`);
    check("DELETE da regra da empresa: CHARGE_RULE_COMPANY_KEEP 422", erroDe(delEmpresa, 422, undefined, "CHARGE_RULE_COMPANY_KEEP"), j(delEmpresa));
    const delSemPapel = await chamar(tokGer, R.regras, "DELETE", `${U}?customer_id=${cli2.id}`);
    check("DELETE de quem não é dono nem financeiro: 403", erroDe(delSemPapel, 403), j(delSemPapel));
    const delCli = await chamar(tok, R.regras, "DELETE", `${U}?customer_id=${cli2.id}`);
    const sobrouCli = await prisma.emporioChargeRule.count({ where: { tenant_id: t.id, customer_id: cli2.id } });
    const logsDel = await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "encargos.regra_removida" } });
    check("DELETE da exceção do cliente: 200, some do banco e vai ao Histórico", delCli.status === 200 && sobrouCli === 0 && logsDel === 1, j(delCli));
    const delDeNovo = await chamar(tok, R.regras, "DELETE", `${U}?customer_id=${cli2.id}`);
    check("DELETE do que não existe: 404", delDeNovo.status === 404, j(delDeNovo));
    const delSemAlvo = await chamar(tok, R.regras, "DELETE", U);
    check("DELETE sem alvo: 422", delSemAlvo.status === 422, j(delSemAlvo));
    const delTit = await chamar(tok, R.regras, "DELETE", `${U}?entry_id=${tr2}`);
    check("DELETE da exceção do título: 200", delTit.status === 200, j(delTit));

    console.log("\nSeção 6: a prévia (C101)");
    const P = "emporio/finance/charges";
    await prisma.emporioChargeRule.deleteMany({ where: { tenant_id: t.id, customer_id: { not: null } } });
    await prisma.emporioChargeRule.deleteMany({ where: { tenant_id: t.id, entry_id: { not: null } } });
    const previa = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${tr2},${tp1}&date=${hoje}`);
    const itens: Dado[] = previa.corpo?.data?.charges ?? [];
    const iR = itens.find((x) => x.entry_id === tr2);
    const iP = itens.find((x) => x.entry_id === tp1);
    check("a prévia do a receber: 40 dias, multa 20,00 e juros 13,33 sobre o aberto", previa.status === 200 && iR?.ativo === true && iR?.origem === "empresa" && iR?.dias_atraso === 40 && iR?.multa_sobre_aberto === 20 && iR?.juros_sobre_aberto === 13.33 && iR?.fine_pct === 2 && iR?.interest_month_pct === 1 && iR?.grace_days === 0, j(previa.corpo).slice(0, 500));
    check("a prévia do a pagar usa a regra do fornecedor (9% e 9%) com 20 dias, sem carência", iP?.ativo === true && iP?.origem === "fornecedor" && iP?.dias_atraso === 20 && iP?.multa_sobre_aberto === 45 && iP?.juros_sobre_aberto === 30, j(iP));
    const emDia = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${tr2}&date=${diaIso(-40)}`);
    check("a prévia na data do vencimento: zero dias, zero encargo", emDia.corpo?.data?.charges?.[0]?.dias_atraso === 0 && emDia.corpo?.data?.charges?.[0]?.multa_sobre_aberto === 0 && emDia.corpo?.data?.charges?.[0]?.juros_sobre_aberto === 0, j(emDia.corpo));
    const inelegivel = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${trEntre}&date=${hoje}`);
    check("título que não é elegível: ativo falso e zero", inelegivel.status === 200 && inelegivel.corpo?.data?.charges?.[0]?.ativo === false && inelegivel.corpo?.data?.charges?.[0]?.multa_sobre_aberto === 0, j(inelegivel.corpo));
    const paraRegraDaEmpresa = (active: boolean) => prisma.emporioChargeRule.updateMany({ where: { tenant_id: t.id, company_id: emp1.id, side: "receber" }, data: { active } });
    await paraRegraDaEmpresa(false);
    const semRegra = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${tr2}&date=${hoje}`);
    await paraRegraDaEmpresa(true);
    check("título elegível com a empresa desligada: elegivel true e ativo false (a exceção do título ainda cabe)", semRegra.corpo?.data?.charges?.[0]?.elegivel === true && semRegra.corpo?.data?.charges?.[0]?.ativo === false, j(semRegra.corpo));
    check("título entre empresas: elegivel false", inelegivel.corpo?.data?.charges?.[0]?.elegivel === false, j(inelegivel.corpo));
    const liquidado = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${trPago}&date=${hoje}`);
    check("título liquidado: elegivel false", liquidado.status === 200 && liquidado.corpo?.data?.charges?.[0]?.elegivel === false && liquidado.corpo?.data?.charges?.[0]?.ativo === false, j(liquidado.corpo));
    const muitos = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${Array.from({ length: 101 }, (_, i) => `id${i}`).join(",")}&date=${hoje}`);
    check("mais de 100 ids: 422 em entry_ids", erroDe(muitos, 422, "entry_ids"), j(muitos));
    const cemIds = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${tr2}&date=${hoje}`);
    check("um id só: 200", cemIds.status === 200);
    const semIds = await chamar(tok, R.previa, "GET", `${P}?date=${hoje}`);
    check("sem ids: 422 em entry_ids", erroDe(semIds, 422, "entry_ids"), j(semIds));
    const semData = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${tr2}`);
    check("sem data: 422 em date", erroDe(semData, 422, "date"), j(semData));
    const dataRuim = await chamar(tok, R.previa, "GET", `${P}?entry_ids=${tr2}&date=2026-02-31`);
    check("data inválida: 422 em date", erroDe(dataRuim, 422, "date"), j(dataRuim));
    const naoExiste = await chamar(tok, R.previa, "GET", `${P}?entry_ids=nao-existe&date=${hoje}`);
    check("título que não existe: 404", naoExiste.status === 404, j(naoExiste));
    const doFin = await chamar(tokFin, R.previa, "GET", `${P}?entry_ids=${tr2},${tp1}&date=${hoje}`);
    check("o financeiro lê a prévia dos dois lados", doFin.status === 200 && (doFin.corpo?.data?.charges ?? []).length === 2, j(doFin));
    const doGer = await chamar(tokGer, R.previa, "GET", `${P}?entry_ids=${tr2},${tp1}&date=${hoje}`);
    check("o gerente geral lê a prévia dos dois lados", doGer.status === 200 && (doGer.corpo?.data?.charges ?? []).length === 2, j(doGer));

    // Isolamento: o outro tenant não enxerga título nem regra.
    const ownerB = await mkUser(tB.id, "ownB", "OWNER");
    const tokB = await token(ownerB.email);
    const deB = await chamar(tokB, R.previa, "GET", `${P}?entry_ids=${tr2}&date=${hoje}`);
    check("isolamento: o título de outra conta dá 404", deB.status === 404, j(deB));
    const listaB = await chamar(tokB, R.regras, "GET", U);
    check("isolamento: a lista do outro tenant vem vazia", listaB.status === 200 && (listaB.corpo?.data?.rules ?? []).length === 0, j(listaB.corpo));

  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }
  console.log(falhas === 0 ? "\n✅ M170 passou" : `\n❌ M170: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
