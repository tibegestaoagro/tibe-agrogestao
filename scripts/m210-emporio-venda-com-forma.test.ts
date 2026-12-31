import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { taxaPadraoDeCenario } from "./_cartao-cenario";
import { papelDeFixture, vincularTodas } from "./_emporio-papel";

exigirBancoLocal();

/**
 * M210: Módulo 39 (Empório), ajustes do financeiro, Onda 5a, Task 3: a venda no cartão passa pela forma de
 * pagamento (C189), a leitura do balcão e os efeitos em volta (C190).
 * Roda: `npm run test:m210`
 *
 * Seção 1: crédito 3x pela forma (pagamento e parcelas), débito, crédito 1x e "outro" em 1x e 2x.
 * Seção 2: a forma muda entre abrir o Vender e fechar a venda (Review Focus 1): nada é gravado.
 * Seção 3: a taxa muda depois da venda (Review Focus 2).
 * Seção 4: parcelas sem taxa, parcelado desligado e fora de 1 a 12 (Review Focus 3).
 * Seção 5: loja de outra empresa (Review Focus 5) e a leitura do balcão.
 * Seção 6: antecipação automática, edição, caminho antigo e cancelamento.
 * Seção 7: os primeiros passos.
 * Seção 8: a rota do balcão e o isolamento.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💳 M210: Módulo 39 (Empório), Onda 5a: a venda no cartão pela forma de pagamento\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const rec = (r: Dado, code: string, status: number, field?: string, texto?: string) =>
  !!r && !r.ok && r.code === code && r.status === status && (field === undefined || r.field === field) && (texto === undefined || r.message === texto);
const perto = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 0.005;
const n = (x: unknown) => (x === null || x === undefined ? NaN : Number(x));

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const F: Dado = await import("@/lib/actions/emporio-formas-pagamento");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const PP: Dado = await import("@/lib/actions/emporio-primeiros-passos");
  const { datasDasParcelas } = await import("@/lib/emporio/cartao");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");
  const { signAccessToken } = await import("@/lib/auth-token");
  const { withBearer } = await import("./_escopo-de-requisicao");

  type Role = "OWNER" | "OPERADOR";

  async function montar(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M210 ${rotulo} ${stamp}`, document: `M210${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const mkUser = async (suf: string, role: Role) => {
      const u = await prisma.user.create({
        data: { tenant_id: t.id, name: `M210 ${rotulo} ${suf}`, email: `m210-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: "x", role, ...papelDeFixture(role) },
      });
      return { ator: { id: u.id as string, role }, id: u.id as string };
    };
    const owner = await mkUser("own", "OWNER");
    const op = await mkUser("op", "OPERADOR");
    const db = prismaForTenant(t.id) as Dado;
    const cat = await db.productCategory.create({ data: scoped({ name: "M210 categoria" }) });
    const L1 = (await C.criarEstabelecimentoAction(db, owner.ator, { name: `M210 L1 ${rotulo}`, kind: "ponto_venda" })).data;
    const L2 = (await C.criarEstabelecimentoAction(db, owner.ator, { name: `M210 L2 ${rotulo}`, kind: "ponto_venda" })).data;
    const empresa1 = await db.emporioCompany.findFirst({ orderBy: { created_at: "asc" } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa 2 M210 ${rotulo} ${stamp}` } });
    const LB = (await C.criarEstabelecimentoAction(db, owner.ator, { name: `M210 LB ${rotulo}`, kind: "ponto_venda", company_id: empresa2.id })).data;
    await vincularTodas(prisma as Dado, t.id, [op.id], [L1.id]);
    await abrirTurnoDeTeste(db, owner.ator, L1.id);
    const rConta = await X.criarContaAction(db, owner.ator, { name: `Conta M210 ${rotulo}`, bank: "Banco", company_id: empresa1.id });
    if (!rConta.ok) throw new Error(`conta: ${j(rConta)}`);
    const conta = rConta.data;
    const contaB = (await X.criarContaAction(db, owner.ator, { name: `Conta B M210 ${rotulo}`, bank: "Banco", company_id: empresa2.id })).data;

    const prod = (await C.criarProdutoEmporioAction(db, owner.ator, { name: "M210 Produto", category_id: cat.id, base_unit: "quilograma" })).data;
    const pres = (await C.criarApresentacaoAction(db, owner.ator, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).data;
    for (const loja of [L1, LB]) {
      const p = await C.definirPrecoAction(db, owner.ator, { establishment_id: loja.id, presentation_id: pres.id, price: 10 });
      if (!p.ok) throw new Error(`preço: ${j(p)}`);
      const i = await E.implantarEstoqueAction(db, owner.ator, { establishment_id: loja.id, emporio_product_id: prod.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
      if (!i.ok) throw new Error(`estoque: ${j(i)}`);
    }
    const cf = (await garantirConsumidorFinal(db)).id as string;
    let seq = 0;
    const chave = (p: string) => `m210-${rotulo}-${p}-${stamp}-${(seq += 1)}`;
    const item = (qty: number) => ({ emporio_product_id: prod.id, presentation_id: pres.id, quantity: qty });
    // Cada R$ 10 é um quilo: o valor do pagamento é o preço da venda inteira.
    const vender = (pagamento: Dado, loja: Dado = L1, ator: Dado = owner.ator) =>
      V.venderAction(db, ator, {
        operation_key: chave("v"),
        establishment_id: loja.id,
        customer_id: cf,
        items: [item(pagamento.amount / 10)],
        payments: [pagamento],
      });
    const forma = (nome: string, sobre: Dado = {}) =>
      F.criarFormaAction(db, owner.ator, {
        name: nome,
        kind: "credito",
        acquirer_id: null,
        bank_account_id: conta.id,
        days: 30,
        installments_enabled: true,
        all_establishments: true,
        establishment_ids: [] as string[],
        enabled: true,
        fees: [
          { installments: 1, fee_pct: 2.5, fee_fixed: 0 },
          { installments: 2, fee_pct: 3, fee_fixed: 0 },
          { installments: 3, fee_pct: 4, fee_fixed: 0 },
        ],
        ...sobre,
      });
    const contagens = async () => ({
      vendas: await db.emporioSale.count(),
      pagamentos: await db.emporioSalePayment.count(),
      parcelas: await db.cardReceivable.count(),
    });
    return { t, db, owner, op, L1, L2, LB, conta, contaB, empresa1, empresa2, prod, pres, cf, chave, item, vender, forma, contagens };
  }

  const pagamentoDa = async (X0: Dado, saleId: string) => X0.db.emporioSalePayment.findFirst({ where: { sale_id: saleId } });
  const parcelasDa = async (X0: Dado, saleId: string) => X0.db.cardReceivable.findMany({ where: { sale_id: saleId }, orderBy: { installment: "asc" } });
  const recusaDaVenda = (r: Dado, texto: string, status = 422) => rec(r, status === 404 ? "NOT_FOUND" : "VALIDATION_ERROR", status, "payments", texto);

  try {
    const A = await montar("a");
    const B = await montar("b");

    console.log("Seção 1: a venda pela forma");
    const f3 = (await A.forma("Rede 3x", { fees: [{ installments: 1, fee_pct: 2.5 }, { installments: 2, fee_pct: 3 }, { installments: 3, fee_pct: 4 }] })).data;
    const v1 = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 300, installments: 3 });
    check("venda de R$ 300 em 3x pela forma: ok", v1.ok, j(v1));
    const p1 = await pagamentoDa(A, v1.data.id);
    check(
      "o pagamento grava credito_parcelado, 3x, 4%, taxa de R$ 12, forma, adquirente e conta",
      p1.kind === "credito_parcelado" && p1.installments === 3 && n(p1.fee_pct) === 4 && n(p1.fee_amount) === 12 && p1.payment_method_id === f3.id && p1.acquirer_id === f3.acquirer_id && p1.bank_account_id === A.conta.id,
      j(p1),
    );
    check("brand e fee_rate_id ficam nulos", p1.brand === null && p1.fee_rate_id === null, j(p1));
    const venda1 = await A.db.emporioSale.findFirst({ where: { id: v1.data.id } });
    const par1 = await parcelasDa(A, v1.data.id);
    const datas = datasDasParcelas(venda1.sold_at, 30, 3, "proximo_dia_util");
    check("nascem 3 parcelas na conta da forma", par1.length === 3 && par1.every((p: Dado) => p.bank_account_id === A.conta.id && p.acquirer_id === f3.acquirer_id), j(par1.length));
    check("as datas são as de datasDasParcelas", par1.every((p: Dado, i: number) => p.expected_on.getTime() === datas[i].getTime()), j(par1.map((p: Dado) => p.expected_on)));
    check("as parcelas somam R$ 300 brutos e R$ 288 líquidos", perto(par1.reduce((s: number, p: Dado) => s + n(p.gross_amount), 0), 300) && perto(par1.reduce((s: number, p: Dado) => s + n(p.net_amount), 0), 288));
    const lida = await V.lerVendaAction(A.db, A.owner.ator, v1.data.id);
    const pl = lida.data.payments[0];
    check("a leitura traz payment_method_id e payment_method_name", pl.payment_method_id === f3.id && pl.payment_method_name === "Rede 3x", j(pl));

    const fDeb = (await A.forma("Rede Débito", { kind: "debito", installments_enabled: false, days: 1, fees: [{ installments: 1, fee_pct: 1.2 }] })).data;
    const vd = await A.vender({ kind: "forma", payment_method_id: fDeb.id, amount: 100 });
    const pd = vd.ok ? await pagamentoDa(A, vd.data.id) : null;
    check("débito: kind debito, sem parcelas, taxa 1,2%", vd.ok && pd.kind === "debito" && pd.installments === null && n(pd.fee_pct) === 1.2 && perto(n(pd.fee_amount), 1.2), j(vd.ok ? pd : vd));
    const vc1 = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 100, installments: 1 });
    const pc1 = vc1.ok ? await pagamentoDa(A, vc1.data.id) : null;
    check("crédito 1x: credito_vista com a taxa 1x", vc1.ok && pc1.kind === "credito_vista" && pc1.installments === null && n(pc1.fee_pct) === 2.5, j(vc1.ok ? pc1 : vc1));
    const vc2 = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 100 });
    const pc2 = vc2.ok ? await pagamentoDa(A, vc2.data.id) : null;
    check("installments ausente vale 1x", vc2.ok && pc2.kind === "credito_vista" && (await parcelasDa(A, vc2.data.id)).length === 1, j(vc2.ok ? pc2 : vc2));
    const fOutro = (await A.forma("Link de Pagamento", { kind: "outro", fees: [{ installments: 1, fee_pct: 5 }, { installments: 2, fee_pct: 6 }] })).data;
    const vo1 = await A.vender({ kind: "forma", payment_method_id: fOutro.id, amount: 100, installments: 1 });
    const vo2 = await A.vender({ kind: "forma", payment_method_id: fOutro.id, amount: 100, installments: 2 });
    check("outro em 1x: credito_vista", vo1.ok && (await pagamentoDa(A, vo1.data.id)).kind === "credito_vista", j(vo1));
    const po2 = vo2.ok ? await pagamentoDa(A, vo2.data.id) : null;
    check("outro em 2x: credito_parcelado, 2 parcelas, 6%", vo2.ok && po2.kind === "credito_parcelado" && po2.installments === 2 && n(po2.fee_pct) === 6 && (await parcelasDa(A, vo2.data.id)).length === 2, j(vo2.ok ? po2 : vo2));

    console.log("Seção 2: a forma muda entre abrir o Vender e fechar a venda");
    const mutaveis = {
      desligada: (await A.forma("Mutável desligada")).data,
      arquivada: (await A.forma("Mutável arquivada")).data,
      fora: (await A.forma("Mutável fora da loja")).data,
    };
    const entradaDe = (f: Dado, sobre: Dado = {}) => ({
      name: f.name, kind: f.kind, acquirer_id: f.acquirer_id, bank_account_id: f.bank_account_id, days: f.days,
      installments_enabled: f.installments_enabled, all_establishments: f.all_establishments, establishment_ids: f.establishment_ids,
      enabled: f.enabled, fees: f.fees, ...sobre,
    });
    const ctn0 = await A.contagens();
    const sem = async (nome: string, f: Dado, texto: string) => {
      const antes = await A.contagens();
      const r = await A.vender({ kind: "forma", payment_method_id: f.id, amount: 100 });
      const depois = await A.contagens();
      check(`${nome}: recusa em payments com o texto da C189`, recusaDaVenda(r, texto), j(r));
      check(`${nome}: nenhuma venda, pagamento ou parcela gravado`, j(antes) === j(depois), `${j(antes)} -> ${j(depois)}`);
    };
    const ok1 = await A.vender({ kind: "forma", payment_method_id: mutaveis.desligada.id, amount: 100 });
    check("antes de mudar, a venda passa", ok1.ok, j(ok1));
    await F.editarFormaAction(A.db, A.owner.ator, mutaveis.desligada.id, entradaDe(mutaveis.desligada, { enabled: false }));
    await sem("forma desligada", mutaveis.desligada, "A forma Mutável desligada está desligada: ligue em Configurações ou escolha outra.");
    await F.arquivarFormaAction(A.db, A.owner.ator, mutaveis.arquivada.id);
    await sem("forma arquivada", mutaveis.arquivada, "A forma Mutável arquivada está arquivada: escolha outra.");
    await F.editarFormaAction(A.db, A.owner.ator, mutaveis.fora.id, entradaDe(mutaveis.fora, { all_establishments: false, establishment_ids: [A.L2.id] }));
    await sem("loja tirada da forma", mutaveis.fora, "A forma Mutável fora da loja não vale nesta loja.");
    check("o total de vendas não passou da venda de antes da mudança", (await A.contagens()).vendas === ctn0.vendas + 1);

    console.log("Seção 3: a taxa muda depois da venda");
    const fTaxa = (await A.forma("Taxa que muda", { fees: [{ installments: 1, fee_pct: 2 }] , installments_enabled: false })).data;
    const vOntem = await A.vender({ kind: "forma", payment_method_id: fTaxa.id, amount: 100 });
    const antesP = await pagamentoDa(A, vOntem.data.id);
    const antesPar = (await parcelasDa(A, vOntem.data.id)).map((p: Dado) => `${n(p.net_amount)}|${n(p.fee_amount)}`);
    await F.editarFormaAction(A.db, A.owner.ator, fTaxa.id, entradaDe(fTaxa, { fees: [{ installments: 1, fee_pct: 5 }] }));
    const vHoje = await A.vender({ kind: "forma", payment_method_id: fTaxa.id, amount: 100 });
    const depoisP = await pagamentoDa(A, vOntem.data.id);
    const depoisPar = (await parcelasDa(A, vOntem.data.id)).map((p: Dado) => `${n(p.net_amount)}|${n(p.fee_amount)}`);
    check("a primeira venda mantém a taxa e as parcelas", n(antesP.fee_amount) === 2 && n(depoisP.fee_amount) === 2 && n(depoisP.fee_pct) === 2 && j(antesPar) === j(depoisPar), j([depoisP, depoisPar]));
    const pHoje = await pagamentoDa(A, vHoje.data.id);
    check("a segunda usa a taxa nova", n(pHoje.fee_pct) === 5 && n(pHoje.fee_amount) === 5, j(pHoje));

    console.log("Seção 4: parcelas fora do que a forma aceita");
    const ctn4 = await A.contagens();
    const r4 = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 100, installments: 4 });
    check("4x sem linha de 4x", recusaDaVenda(r4, "A forma Rede 3x não tem taxa para 4x: cadastre em Configurações."), j(r4));
    const fVista = (await A.forma("Só à vista", { installments_enabled: false, fees: [{ installments: 1, fee_pct: 2 }] })).data;
    const r4b = await A.vender({ kind: "forma", payment_method_id: fVista.id, amount: 100, installments: 2 });
    check("2x com o parcelado desligado", recusaDaVenda(r4b, "A forma Só à vista não aceita parcelado."), j(r4b));
    const r4c = await A.vender({ kind: "forma", payment_method_id: fDeb.id, amount: 100, installments: 2 });
    check("débito em 2x", recusaDaVenda(r4c, "A forma Rede Débito não aceita parcelado."), j(r4c));
    for (const x of [0, 13, 1.5, -1]) {
      const rx = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 100, installments: x });
      check(`${x}x recusa com "As parcelas vão de 1 a 12."`, recusaDaVenda(rx, "As parcelas vão de 1 a 12."), j(rx));
    }
    const rNao = await A.vender({ kind: "forma", payment_method_id: "nao-existe", amount: 100 });
    check("forma não achada: 404 em payments", recusaDaVenda(rNao, "Forma de pagamento não encontrada.", 404), j(rNao));
    const rSem = await A.vender({ kind: "forma", amount: 100 });
    check("sem payment_method_id: 404 em payments", recusaDaVenda(rSem, "Forma de pagamento não encontrada.", 404), j(rSem));
    const rFixa = await (async () => {
      const ff = (await A.forma("Fixa grande", { installments_enabled: false, fees: [{ installments: 1, fee_pct: 1, fee_fixed: 50 }] })).data;
      return A.vender({ kind: "forma", payment_method_id: ff.id, amount: 50 });
    })();
    check("taxa fixa que não cabe: o texto de hoje", rec(rFixa, "VALIDATION_ERROR", 422, "payments") && /^A taxa fixa de .* não cabe num pagamento de /.test(rFixa.message ?? ""), j(rFixa));
    check("nada foi gravado nas recusas da seção", (await A.contagens()).vendas === ctn4.vendas);

    console.log("Seção 5: loja de outra empresa e a leitura do balcão");
    const rLB = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 100 }, A.LB);
    check("a forma da empresa 1 na loja da empresa 2 recusa", recusaDaVenda(rLB, "A forma Rede 3x não vale nesta loja."), j(rLB));
    const balcaoLB = await F.listarFormasDoBalcaoAction(A.db, A.owner.ator, A.LB.id);
    check("o balcão da loja da empresa 2 não traz a forma da empresa 1", balcaoLB.ok && !balcaoLB.data.some((f: Dado) => f.id === f3.id), j(balcaoLB));
    const fB = (await F.criarFormaAction(A.db, A.owner.ator, {
      name: "Da empresa 2", kind: "debito", bank_account_id: A.contaB.id, days: 1, installments_enabled: false, all_establishments: true,
      establishment_ids: [], enabled: true, fees: [{ installments: 1, fee_pct: 1 }],
    })).data;
    const balcaoLB2 = await F.listarFormasDoBalcaoAction(A.db, A.owner.ator, A.LB.id);
    check("a forma com conta da empresa 2 aparece na loja da empresa 2", balcaoLB2.ok && balcaoLB2.data.some((f: Dado) => f.id === fB.id), j(balcaoLB2));
    const balcao1 = await F.listarFormasDoBalcaoAction(A.db, A.owner.ator, A.L1.id);
    check("e não aparece na loja da empresa 1", balcao1.ok && !balcao1.data.some((f: Dado) => f.id === fB.id), j(balcao1));
    const rLB2 = await A.vender({ kind: "forma", payment_method_id: fB.id, amount: 100 }, A.L1);
    check("a venda por API da forma da empresa 2 na loja da empresa 1 recusa", recusaDaVenda(rLB2, "A forma Da empresa 2 não vale nesta loja."), j(rLB2));
    const nomes1 = balcao1.ok ? balcao1.data.map((f: Dado) => f.name) : [];
    check(
      "o balcão da L1 traz só as ligadas, não arquivadas e que valem (sem a desligada, a arquivada e a fora da loja)",
      nomes1.includes("Rede 3x") && !nomes1.includes("Mutável desligada") && !nomes1.includes("Mutável arquivada") && !nomes1.includes("Mutável fora da loja"),
      j(nomes1),
    );
    const f3b = balcao1.ok ? balcao1.data.find((f: Dado) => f.id === f3.id) : null;
    check(
      "cada forma traz kind, installments_enabled, days, business_day_rule e as taxas",
      !!f3b && f3b.kind === "credito" && f3b.installments_enabled === true && f3b.days === 30 && f3b.business_day_rule === "proximo_dia_util" && f3b.fees.length === 3 && f3b.fees[2].fee_pct === 4,
      j(f3b),
    );

    console.log("Seção 6: antecipação automática, edição, caminho antigo e cancelamento");
    const fAuto = (await A.forma("Rede Antecipa", { installments_enabled: false, fees: [{ installments: 1, fee_pct: 2 }] })).data;
    await A.db.cardAcquirer.update({
      where: { id: fAuto.acquirer_id },
      data: { auto_anticipation_enabled: true, auto_anticipation_pct_month: 2, auto_anticipation_business_days: 1, auto_anticipation_since: new Date("2020-01-01") },
    });
    const vAuto = await A.vender({ kind: "forma", payment_method_id: fAuto.id, amount: 200 });
    const parAuto = vAuto.ok ? await parcelasDa(A, vAuto.data.id) : [];
    check("a antecipação automática da adquirente da forma antecipa a parcela", parAuto.length === 1 && parAuto[0].anticipation_id !== null, j(parAuto));
    check("e grava a antecipação automática", !!parAuto[0] && (await A.db.cardAnticipation.findFirst({ where: { id: parAuto[0].anticipation_id } }))?.kind === "automatica");

    const vEd = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 100, installments: 1 });
    const vEd2 = await V.editarVendaAction(A.db, A.owner.ator, vEd.data.id, {
      operation_key: A.chave("ed"), customer_id: A.cf, items: [A.item(20)],
      payments: [{ kind: "forma", payment_method_id: f3.id, amount: 200, installments: 2 }],
    });
    const pEd = vEd2.ok ? await pagamentoDa(A, vEd2.data.id) : null;
    check("a edição com forma grava o pagamento novo pela forma", vEd2.ok && pEd.payment_method_id === f3.id && pEd.kind === "credito_parcelado" && pEd.installments === 2 && n(pEd.fee_pct) === 3, j(vEd2.ok ? pEd : vEd2));
    check("e cancela a venda antiga", (await A.db.emporioSale.findFirst({ where: { id: vEd.data.id } })).status === "cancelada");

    await taxaPadraoDeCenario(prisma as Dado, { tenant_id: A.t.id, establishment_id: A.L1.id, kind: "credito_vista", fee_pct: 3.3, days: 30, bank_account_id: A.conta.id });
    const vOld = await A.vender({ kind: "credito_vista", amount: 100 });
    const pOld = vOld.ok ? await pagamentoDa(A, vOld.data.id) : null;
    check(
      "o caminho antigo (kind de cartão sem forma) grava igual: linha da tabela, sem forma",
      vOld.ok && pOld.kind === "credito_vista" && pOld.payment_method_id === null && pOld.fee_rate_id !== null && n(pOld.fee_pct) === 3.3,
      j(vOld.ok ? pOld : vOld),
    );
    const lidaOld = await V.lerVendaAction(A.db, A.owner.ator, vOld.data.id);
    check("a leitura da venda antiga traz payment_method_name nulo", lidaOld.data.payments[0].payment_method_name === null);

    const vCan = await A.vender({ kind: "forma", payment_method_id: f3.id, amount: 300, installments: 3 });
    const canc = await V.cancelarVendaAction(A.db, A.owner.ator, vCan.data.id, { reason: "desistiu" });
    const vivas = (await parcelasDa(A, vCan.data.id)).filter((p: Dado) => p.canceled_at === null);
    check("cancelar a venda com forma: concluída vira cancelada e as parcelas saem", canc.ok && vivas.length === 0, j(canc.ok ? vivas : canc));
    check("as parcelas canceladas seguem gravadas", (await parcelasDa(A, vCan.data.id)).length === 3);

    console.log("Seção 7: os primeiros passos");
    const Cc = await montar("c");
    const passo = async () => {
      const r = await PP.primeirosPassosAction(Cc.db, Cc.owner.ator);
      const loja = r.ok ? r.data.establishments.find((e: Dado) => e.establishment_id === Cc.L1.id) : null;
      return loja?.steps.find((s: Dado) => s.key === "taxa_cartao") ?? null;
    };
    check("sem venda no cartão, o passo não aparece", (await passo()) === null);
    const fC = (await Cc.forma("Rede C", { installments_enabled: false, fees: [{ installments: 1, fee_pct: 2 }] })).data;
    const vC = await Cc.vender({ kind: "forma", payment_method_id: fC.id, amount: 100 });
    check("vendeu no cartão pela forma ligada", vC.ok, j(vC));
    const s1 = await passo();
    check("com uma forma ligada o passo está feito", !!s1 && s1.done === true, j(s1));
    await F.editarFormaAction(Cc.db, Cc.owner.ator, fC.id, entradaDe(fC, { enabled: false }));
    const s2 = await passo();
    check("sem nenhuma forma ligada (e sem taxa antiga) o passo fica pendente, apontando para Formas de pagamento", !!s2 && s2.done === false && /Formas de pagamento/.test(s2.detail ?? ""), j(s2));
    await F.editarFormaAction(Cc.db, Cc.owner.ator, fC.id, entradaDe(fC, { enabled: true }));
    check("ligada de novo, feito", (await passo())?.done === true);
    await F.arquivarFormaAction(Cc.db, Cc.owner.ator, fC.id);
    check("arquivada, pendente", (await passo())?.done === false);

    console.log("Seção 8: a rota do balcão e o isolamento");
    type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
    const rota = (await import("@/app/api/v1/emporio/establishments/[id]/payment-methods/route")) as unknown as Record<string, Handler>;
    const chamar = async (tok: string | null, lojaId: string) => {
      const go = () => rota.GET(new Request(`http://localhost/api/v1/emporio/establishments/${lojaId}/payment-methods`), { params: Promise.resolve({ id: lojaId }) });
      const res = tok ? await withBearer(tok, go) : await go();
      return { status: res.status, json: (await res.json().catch(() => null)) as Dado };
    };
    const rOp = await chamar(signAccessToken(A.op.id), A.L1.id);
    check("o vendedor da loja lê as formas do balcão (200)", rOp.status === 200 && rOp.json?.data?.some((f: Dado) => f.id === f3.id), j(rOp).slice(0, 300));
    const fAutoOp = rOp.json?.data?.find((f: Dado) => f.id === fAuto.id);
    const antecipacao = ["auto_anticipation_enabled", "auto_anticipation_pct_month", "auto_anticipation_business_days", "auto_anticipation_since"];
    check(
      "Q673: o vendedor da loja recebe os quatro auto_anticipation_* nulos e fees_visible false",
      !!fAutoOp && fAutoOp.fees_visible === false && antecipacao.every((c) => fAutoOp[c] === null),
      j(fAutoOp),
    );
    // Q673: a antecipação é leitura de quem é da gerência, aqui o Dono.
    const rGer = await chamar(signAccessToken(A.owner.id), A.L1.id);
    const fAutoRota = rGer.json?.data?.find((f: Dado) => f.id === fAuto.id);
    check(
      "a rota do balcão traz a antecipação automática da adquirente que antecipa",
      !!fAutoRota && fAutoRota.auto_anticipation_enabled === true && fAutoRota.auto_anticipation_pct_month === 2 && fAutoRota.auto_anticipation_business_days === 1 && fAutoRota.auto_anticipation_since === "2020-01-01",
      j(fAutoRota),
    );
    const fSemAuto = rGer.json?.data?.find((f: Dado) => f.id === f3.id);
    check(
      "e traz desligada na forma cuja adquirente não antecipa",
      !!fSemAuto && fSemAuto.auto_anticipation_enabled === false && fSemAuto.auto_anticipation_pct_month === null && fSemAuto.auto_anticipation_since === null,
      j(fSemAuto),
    );
    const rOp2 = await chamar(signAccessToken(A.op.id), A.L2.id);
    check("o vendedor de outra loja não lê (403 ou 404)", rOp2.status === 403 || rOp2.status === 404, j(rOp2));
    const rOwn = await chamar(signAccessToken(A.owner.id), A.L1.id);
    check("o dono lê (200)", rOwn.status === 200, j(rOwn.status));
    const rB = await chamar(signAccessToken(B.owner.id), A.L1.id);
    check("o dono de outra conta não lê a loja do A: 404", rB.status === 404, j(rB));
    const lB = await F.listarFormasDoBalcaoAction(B.db, B.owner.ator, B.L1.id);
    check("o balcão da loja do B não traz forma nenhuma do A", lB.ok && !lB.data.some((f: Dado) => f.id === f3.id));
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.cashMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.cashCount.deleteMany({ where: { tenant_id: id } });
        await prisma.cardReceivable.deleteMany({ where: { tenant_id: id } });
        await prisma.cardAnticipation.deleteMany({ where: { tenant_id: id } });
        await prisma.stockMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSalePayment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.updateMany({ where: { tenant_id: id }, data: { exchange_return_id: null } });
        await prisma.emporioSaleItem.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioSale.deleteMany({ where: { tenant_id: id } });
        await prisma.cardFeeRate.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioPaymentMethod.deleteMany({ where: { tenant_id: id } });
        await prisma.cardAcquirer.deleteMany({ where: { tenant_id: id } });
        await prisma.financialEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.presentationPrice.deleteMany({ where: { tenant_id: id } });
        await prisma.productPresentation.deleteMany({ where: { tenant_id: id } });
        await prisma.userEstablishment.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioProduct.deleteMany({ where: { tenant_id: id } });
        await prisma.product.deleteMany({ where: { tenant_id: id } });
        await prisma.establishment.deleteMany({ where: { tenant_id: id } });
        await prisma.bankAccount.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioCustomer.deleteMany({ where: { tenant_id: id } });
        await prisma.productCategory.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        console.log(`limpeza: ${String(e).slice(-400)}`);
      }
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M210 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
