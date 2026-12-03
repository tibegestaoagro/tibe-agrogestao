import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M174: Módulo 39 (Empório), Documento Mestre, Entrega 6a, Task 3: a guarda do período nas escritas de caixa, turno, vendas,
 * compras, franqueados, antecipação e receber (C107, C108).
 * Roda: `npm run test:m174`
 *
 * Fecha o financeiro do mês passado (pelo relógio, nunca um mês fixo) da empresa A e prova, caminho por caminho, que a
 * escrita com data nesse mês recusa PERIODO_FECHADO no campo da data sem gravar nada, que a mesma escrita com a data de
 * hoje passa, e que a empresa B (mês aberto) passa. As suítes antigas desses arquivos provam o resto: sem fechamento
 * nenhum, nada muda.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M174: Módulo 39 (Empório), Entrega 6a: guarda do período nas escritas de caixa\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m174-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);

/** A recusa da guarda: 409 PERIODO_FECHADO no campo dado. */
const fechada = (r: Dado, field: string) => r?.ok === false && r.code === "PERIODO_FECHADO" && r.status === 409 && r.field === field;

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
  const Rc = await import("@/lib/actions/emporio-receber");
  const Lote = await import("@/lib/actions/emporio-lote");
  const Compras = await import("@/lib/actions/emporio-compras");
  const Fr = await import("@/lib/actions/emporio-franqueados");
  const Ant = await import("@/lib/actions/emporio-antecipacao");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDoMesPassado = `${mesPassado}-${String(ultimoDia).padStart(2, "0")}`;
    const instanteDoMesPassado = meioDia(diaDoMesPassado);

    const t = await prisma.tenant.create({
      data: { name: `M174 ${stamp}`, document: `M174${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M174" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M174" } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M174 own", email: `m174-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const dono = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkLoja = async (nome: string, empresa: string) => {
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa } as Dado);
      if (!l.ok) throw new Error(`loja ${nome}: ${j(l)}`);
      return l.data.id as string;
    };
    const lojaA = await mkLoja("Loja A", empA.id);
    const lojaA2 = await mkLoja("Loja A2", empA.id);
    const lojaB = await mkLoja("Loja B", empB.id);
    const mkConta = async (nome: string, empresa: string) => {
      const c = await Cx.criarContaAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const contaA = await mkConta("Conta A", empA.id);
    const contaA2 = await mkConta("Conta A2", empA.id);
    const contaA3 = await mkConta("Conta A3", empA.id);
    const contaB = await mkConta("Conta B", empB.id);
    const contaB2 = await mkConta("Conta B2", empB.id);
    for (const [loja, conta] of [[lojaA, contaA], [lojaB, contaB]] as const) {
      const px = await Cx.definirContaPixAction(db, dono, loja, { bank_account_id: conta });
      if (!px.ok) throw new Error(`pix: ${j(px)}`);
    }
    // Saldo grande nas contas que pagam (a conta pode ficar negativa só com confirmação, e isso não é o assunto aqui).
    for (const conta of [contaA, contaB]) {
      await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: conta, direction: "entrada", origin: "implantacao", amount: 100000, occurred_at: new Date(`${atual.ano - 1}-01-10T15:00:00.000Z`) } });
    }

    const cat = await db.productCategory.create({ data: scoped({ name: "M174 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M174 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: lojaA, presentation_id: pres.data.id, price: 10 });
    if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
    const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: lojaA, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const turnoA = await abrirTurnoDeTeste(db, dono, lojaA);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;

    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const cliente = (nome: string) => P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M174 ${nome}`, phone: "(65) 99999-1234" } });
    const titulo = async (cli: Dado, loja: string, valor = 100) => {
      const r = await Rc.criarContaAReceberAction(db, dono, {
        establishment_id: loja, cost_center_id: receita, description: "Título M174", amount: valor,
        issued_on: new Date(`${hojeStr}T00:00:00.000Z`),
        parcelas: [{ amount: valor, due_date: new Date(`${hojeStr}T00:00:00.000Z`) }], customer_id: cli.id,
      } as Dado);
      if (!r.ok) throw new Error(`título: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const baixasDe = (entryId: string) => P.financialPayment.count({ where: { entry_id: entryId, amount: { gt: 0 } } }) as Promise<number>;
    const movsDe = (where: Dado) => P.cashMovement.count({ where: { tenant_id: t.id, ...where } }) as Promise<number>;

    // Uma venda de mentira no banco (id para o boleto, a parcela de cartão e o crédito do franqueado).
    let numeroDaVenda = 9000;
    const vendaNoBanco = (loja: string, extra: Dado = {}) =>
      P.emporioSale.create({
        data: { tenant_id: t.id, establishment_id: loja, operation_key: chave("sale"), number: (numeroDaVenda += 1), sold_at: new Date(), net_amount: 100, ...extra },
      }) as Promise<Dado>;

    // Fecha o financeiro do mês passado da empresa A (a B fica aberta).
    const fechamentoA = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "financeiro", closed_at: new Date(), snapshot: {} },
    });

    // ------------------------------------------------------------------ seção 1: receber
    console.log("Seção 1: receber (fiado, por linhas e em lote)");
    const c1 = await cliente("c1");
    const t1 = await titulo(c1, lojaA);
    const r1 = await Cx.receberFiadoAction(db, dono, { operation_key: chave("r1"), establishment_id: lojaA, customer_id: c1.id, kind: "pix", bank_account_id: contaA, amount: 100, entry_id: t1, received_on: diaDoMesPassado });
    check("receber fiado com received_on no mês fechado: PERIODO_FECHADO em received_on", fechada(r1, "received_on"), j(r1));
    check("e não gravou baixa nenhuma", (await baixasDe(t1)) === 0 && (await movsDe({ origin: "recebimento_fiado", bank_account_id: contaA })) === 0);
    const r1b = await Cx.receberFiadoAction(db, dono, { operation_key: chave("r1b"), establishment_id: lojaA, customer_id: c1.id, kind: "pix", bank_account_id: contaA, amount: 100, entry_id: t1 });
    check("o mesmo recebimento com a data de hoje passa", r1b.ok && (await baixasDe(t1)) === 1, j(r1b));

    const c2 = await cliente("c2");
    const t2 = await titulo(c2, lojaA);
    const r2 = await Cx.receberPorLinhas(db, dono, { operation_key: chave("r2"), establishment_id: lojaA, customer_id: c2.id, linhas: [{ entry_id: t2, method: "pix", amount: 100, bank_account_id: contaA }], received_on: diaDoMesPassado });
    check("receber por linhas com received_on no mês fechado: PERIODO_FECHADO em received_on", fechada(r2, "received_on"), j(r2));
    check("e não gravou baixa, liquidação nem movimento", (await baixasDe(t2)) === 0 && (await P.emporioSettlement.count({ where: { tenant_id: t.id, operation_key: { contains: "r2" } } })) === 0);
    const r2b = await Cx.receberPorLinhas(db, dono, { operation_key: chave("r2b"), establishment_id: lojaA, customer_id: c2.id, linhas: [{ entry_id: t2, method: "pix", amount: 100, bank_account_id: contaA }] });
    check("por linhas com a data de hoje passa", r2b.ok && (await baixasDe(t2)) === 1, j(r2b));

    const c3 = await cliente("c3");
    const t3 = await titulo(c3, lojaA);
    const r3 = await Lote.liquidarEmLoteAction(db, dono, { kind: "receber", operation_key: chave("r3"), establishment_id: lojaA, received_on: diaDoMesPassado, linhas: [{ customer_id: c3.id, entry_id: t3, method: "pix", amount: 100, bank_account_id: contaA }] } as Dado);
    check("liquidar em lote (receber) com data no mês fechado: PERIODO_FECHADO em received_on", fechada(r3, "received_on"), j(r3));
    check("e não gravou baixa", (await baixasDe(t3)) === 0);
    const r3b = await Lote.liquidarEmLoteAction(db, dono, { kind: "receber", operation_key: chave("r3b"), establishment_id: lojaA, linhas: [{ customer_id: c3.id, entry_id: t3, method: "pix", amount: 100, bank_account_id: contaA }] } as Dado);
    check("em lote com a data de hoje passa", r3b.ok && (await baixasDe(t3)) === 1, j(r3b));

    const cb = await cliente("cb");
    const tb = await titulo(cb, lojaB);
    const rb = await Cx.receberFiadoAction(db, dono, { operation_key: chave("rb"), establishment_id: lojaB, customer_id: cb.id, kind: "pix", bank_account_id: contaB, amount: 100, entry_id: tb, received_on: diaDoMesPassado });
    check("empresa B (mês aberto) recebe com a data do mês passado: passa", rb.ok && (await baixasDe(tb)) === 1, j(rb));

    // ------------------------------------------------------------------ seção 2: boleto, cheque
    console.log("\nSeção 2: pagar boleto, depositar e compensar cheque");
    const boleto = async (loja: string) => {
      const v = await vendaNoBanco(loja);
      const sp = await P.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: v.id, kind: "boleto", amount: 30 } });
      const cli = await cliente(`bol${(seq += 1)}`);
      return (await P.emporioBoleto.create({
        data: { tenant_id: t.id, sale_id: v.id, sale_payment_id: sp.id, customer_id: cli.id, establishment_id: loja, due_on: new Date(`${hojeStr}T00:00:00.000Z`), amount: 30 },
      })).id as string;
    };
    const bA = await boleto(lojaA);
    const pb = await Cx.pagarBoletoAction(db, dono, bA, { bank_account_id: contaA, paid_on: diaDoMesPassado });
    check("pagar boleto com paid_on no mês fechado: PERIODO_FECHADO em paid_on", fechada(pb, "paid_on"), j(pb));
    check("e o boleto segue aberto, sem movimento", (await P.emporioBoleto.findFirst({ where: { id: bA } })).status === "aberto" && (await movsDe({ boleto_id: bA })) === 0);
    const pb2 = await Cx.pagarBoletoAction(db, dono, bA, { bank_account_id: contaA });
    check("o mesmo boleto pago com a data de hoje passa", pb2.ok && (await movsDe({ boleto_id: bA })) === 1, j(pb2));
    const bB = await boleto(lojaB);
    const pbB = await Cx.pagarBoletoAction(db, dono, bB, { bank_account_id: contaB, paid_on: diaDoMesPassado });
    check("empresa B paga boleto com a data do mês passado: passa", pbB.ok, j(pbB));

    const cheque = async (extra: Dado) => {
      const cli = await cliente(`chq${(seq += 1)}`);
      const liq = await P.emporioSettlement.create({ data: { tenant_id: t.id, kind: "receber", occurred_at: new Date() } });
      return (await P.emporioCheck.create({
        data: {
          tenant_id: t.id, settlement_id: liq.id, customer_id: cli.id, establishment_id: lojaA, holder_name: "Emitente M174", amount: 40,
          bank: "001", agency: "1234", account: "99887", number: `N${seq}`, holder_document: "52998224725", good_for: new Date(`${hojeStr}T00:00:00.000Z`),
          ...extra,
        },
      })).id as string;
    };
    const ch1 = await cheque({ status: "recebido" });
    const dp1 = await Cx.depositarChequeAction(db, dono, ch1, { bank_account_id: contaA, deposited_on: diaDoMesPassado });
    check("depositar cheque com deposited_on no mês fechado: PERIODO_FECHADO em deposited_on", fechada(dp1, "deposited_on"), j(dp1));
    check("e o cheque segue recebido", (await P.emporioCheck.findFirst({ where: { id: ch1 } })).status === "recebido");
    const dp2 = await Cx.depositarChequeAction(db, dono, ch1, { bank_account_id: contaA });
    check("o mesmo cheque depositado com a data de hoje passa", dp2.ok, j(dp2));

    const ch2 = await cheque({ status: "depositado", bank_account_id: contaA, deposited_at: meioDia(`${mesPassado}-01`) });
    const cp1 = await Cx.compensarChequeAction(db, dono, ch2, { cleared_on: diaDoMesPassado });
    check("compensar cheque com cleared_on no mês fechado: PERIODO_FECHADO em cleared_on", fechada(cp1, "cleared_on"), j(cp1));
    check("e o cheque segue depositado, sem movimento", (await P.emporioCheck.findFirst({ where: { id: ch2 } })).status === "depositado" && (await movsDe({ check_id: ch2 })) === 0);
    const cp2 = await Cx.compensarChequeAction(db, dono, ch2, {});
    check("o mesmo cheque compensado com a data de hoje passa", cp2.ok && (await movsDe({ check_id: ch2 })) === 1, j(cp2));
    const ch3 = await cheque({ status: "depositado", bank_account_id: contaB, deposited_at: meioDia(`${mesPassado}-01`) });
    const cpB = await Cx.compensarChequeAction(db, dono, ch3, { cleared_on: diaDoMesPassado });
    check("empresa B compensa cheque com a data do mês passado: passa", cpB.ok, j(cpB));

    // ------------------------------------------------------------------ seção 3: compra
    console.log("\nSeção 3: compra paga");
    const compra = (loja: string, quando: Date, conta: string, pagamento: Dado = { kind: "a_vista", paid_from: { bank_account_id: conta } }, chaveCompra = chave("compra")) =>
      Compras.criarCompraAction(db, dono, {
        operation_key: chaveCompra, establishment_id: loja, purchased_at: quando, received: false,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 10, item_total: 100 }],
        payment: pagamento,
      } as Dado);
    const kc1 = chave("compra-fechada");
    const cmp1 = await compra(lojaA, instanteDoMesPassado, contaA, undefined, kc1);
    check("compra paga com purchased_at no mês fechado: PERIODO_FECHADO em purchased_at", fechada(cmp1, "purchased_at"), j(cmp1));
    check("e nada foi gravado (compra, movimento)", (await P.emporioPurchase.count({ where: { tenant_id: t.id, operation_key: kc1 } })) === 0 && (await movsDe({ origin: "pagamento_compra", bank_account_id: contaA })) === 0);
    const cmp2 = await compra(lojaA, new Date(), contaA);
    check("a mesma compra paga com a data de hoje passa", cmp2.ok && (await movsDe({ origin: "pagamento_compra", bank_account_id: contaA })) === 1, j(cmp2));
    const cmp3 = await compra(lojaA, instanteDoMesPassado, contaA, { kind: "a_prazo", due_date: new Date(`${hojeStr}T00:00:00.000Z`) });
    check("compra a prazo com a data do mês fechado passa: só cria título, não move dinheiro", cmp3.ok, j(cmp3));
    const cmp4 = await compra(lojaB, instanteDoMesPassado, contaB);
    check("empresa B paga compra com a data do mês passado: passa", cmp4.ok, j(cmp4));

    // ------------------------------------------------------------------ seção 4: franqueado
    console.log("\nSeção 4: pagamento de franqueado");
    const franqueado = async (loja: string) => {
      const f = await Fr.cadastrarFranqueadoAction(db, dono, { name: `M174 franqueado ${(seq += 1)}`, phone: "(65) 98888-7777" } as Dado);
      if (!f.ok) throw new Error(`franqueado: ${j(f)}`);
      await vendaNoBanco(loja, { franchisee_id: f.data.id, franchisee_credit: 100 });
      return f.data.id as string;
    };
    const fA = await franqueado(lojaA);
    const pf1 = await Fr.pagarFranqueadoAction(db, dono, fA, { operation_key: chave("pf1"), amount: 50, paid_at: instanteDoMesPassado, paid_from: { bank_account_id: contaA } } as Dado);
    check("pagar franqueado com paid_at no mês fechado: PERIODO_FECHADO em paid_at", fechada(pf1, "paid_at"), j(pf1));
    check("e não gravou pagamento nem movimento", (await P.emporioFranchiseePayment.count({ where: { tenant_id: t.id, franchisee_id: fA } })) === 0 && (await movsDe({ origin: "pagamento_franqueado" })) === 0);
    const pf2 = await Fr.pagarFranqueadoAction(db, dono, fA, { operation_key: chave("pf2"), amount: 50, paid_from: { bank_account_id: contaA } } as Dado);
    check("o mesmo pagamento com a data de hoje passa", pf2.ok, j(pf2));
    const fB = await franqueado(lojaB);
    const pf3 = await Fr.pagarFranqueadoAction(db, dono, fB, { operation_key: chave("pf3"), amount: 50, paid_at: instanteDoMesPassado, paid_from: { bank_account_id: contaB } } as Dado);
    check("empresa B paga franqueado com a data do mês passado: passa", pf3.ok, j(pf3));

    // ------------------------------------------------------------------ seção 5: antecipação
    console.log("\nSeção 5: antecipação de cartão");
    const parcelaDeCartao = async (loja: string, conta: string) => {
      const v = await vendaNoBanco(loja);
      const sp = await P.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: v.id, kind: "credito_vista", amount: 100, bank_account_id: conta } });
      const cobraEm = new Date(`${new Date(Date.now() + 20 * DIA).toISOString().slice(0, 10)}T00:00:00.000Z`);
      return (await P.cardReceivable.create({
        data: {
          tenant_id: t.id, sale_id: v.id, sale_payment_id: sp.id, establishment_id: loja, bank_account_id: conta, installment: 1, installments: 1,
          gross_amount: 100, net_amount: 100, expected_on: cobraEm, effective_on: cobraEm, effective_net: 100,
        },
      })).id as string;
    };
    const pcA = await parcelaDeCartao(lojaA, contaA);
    const an1 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcA], operated_on: instanteDoMesPassado, received_net: 95 });
    check("antecipar com operated_on no mês fechado: PERIODO_FECHADO em operated_on", fechada(an1, "operated_on"), j(an1));
    check("e a parcela segue sem antecipação", (await P.cardReceivable.findFirst({ where: { id: pcA } })).anticipation_id === null && (await P.cardAnticipation.count({ where: { tenant_id: t.id } })) === 0);
    const an2 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcA], operated_on: new Date(`${hojeStr}T12:00:00.000Z`), received_net: 95 });
    check("a mesma antecipação com o dia de hoje passa", an2.ok, j(an2));
    const pcB = await parcelaDeCartao(lojaB, contaB);
    const an3 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcB], operated_on: instanteDoMesPassado, received_net: 95 });
    check("empresa B antecipa com o dia do mês passado: passa", an3.ok, j(an3));

    // Desfazer uma antecipação do mês fechado: nasce com o mês aberto (reabre à mão), e fecha de novo antes de desfazer.
    await P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: new Date(), reopen_reason: "preparo do teste" } });
    const pcA2 = await parcelaDeCartao(lojaA, contaA);
    const an4 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcA2], operated_on: instanteDoMesPassado, received_net: 95 });
    check("com o mês reaberto, antecipar no mês passado passa", an4.ok, j(an4));
    await P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: null, reopen_reason: null } });
    const idAn4 = an4.ok ? (an4.data as Dado).id : "";
    const ds1 = await Ant.desfazerAntecipacaoAction(db, dono, idAn4);
    check("desfazer antecipação de um dia do mês fechado: PERIODO_FECHADO em id", fechada(ds1, "id"), j(ds1));
    check("e a antecipação segue de pé", (await P.cardAnticipation.findFirst({ where: { id: idAn4 } })).undone_at === null);
    const ds2 = await Ant.desfazerAntecipacaoAction(db, dono, an2.ok ? (an2.data as Dado).id : "");
    check("desfazer a antecipação de hoje passa", ds2.ok, j(ds2));
    const ds3 = await Ant.desfazerAntecipacaoAction(db, dono, an3.ok ? (an3.data as Dado).id : "");
    check("empresa B desfaz a antecipação do mês passado: passa", ds3.ok, j(ds3));

    // ------------------------------------------------------------------ seção 6: saldo inicial
    console.log("\nSeção 6: saldo inicial");
    const si1 = await Cx.saldoInicialCaixaAction(db, dono, { establishment_id: lojaA2, amount: 200, occurred_at: instanteDoMesPassado });
    check("saldo inicial do caixa com a data no mês fechado: PERIODO_FECHADO em occurred_at", fechada(si1, "occurred_at"), j(si1));
    const si2 = await Cx.saldoInicialCaixaAction(db, dono, { bank_account_id: contaA2, amount: 200, occurred_at: instanteDoMesPassado });
    check("saldo inicial de conta com a data no mês fechado: PERIODO_FECHADO em occurred_at", fechada(si2, "occurred_at"), j(si2));
    const si3 = await Cx.saldoInicialCaixaAction(db, dono, { manager_establishment_id: lojaA2, amount: 200, occurred_at: instanteDoMesPassado });
    check("saldo inicial da gerência com a data no mês fechado: PERIODO_FECHADO em occurred_at", fechada(si3, "occurred_at"), j(si3));
    check("e nenhuma implantação foi gravada", (await movsDe({ origin: "implantacao", OR: [{ bank_account_id: contaA2 }, { establishment_id: lojaA2 }, { manager_establishment_id: lojaA2 }] })) === 0);
    const si4 = await Cx.saldoInicialCaixaAction(db, dono, { establishment_id: lojaA2, amount: 200 });
    check("o mesmo saldo inicial do caixa com a data de hoje passa", si4.ok, j(si4));
    const si5 = await Cx.saldoInicialCaixaAction(db, dono, { bank_account_id: contaA3, amount: 200 });
    check("o mesmo saldo inicial de conta com a data de hoje passa", si5.ok, j(si5));
    const si6 = await Cx.saldoInicialCaixaAction(db, dono, { bank_account_id: contaB2, amount: 200, occurred_at: instanteDoMesPassado });
    check("empresa B informa saldo inicial com a data do mês passado: passa", si6.ok, j(si6));

    // ------------------------------------------------------------------ seção 7: venda
    console.log("\nSeção 7: venda com data informada");
    const vender = (soldAt: Date | undefined, chaveVenda: string) =>
      Vd.venderAction(db, dono, {
        operation_key: chaveVenda, establishment_id: lojaA, cash_register_id: turnoA.cash_register_id, customer_id: consumidor,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 2 }],
        payments: [{ kind: "pix", amount: 20, bank_account_id: contaA }],
        ...(soldAt ? { sold_at: soldAt } : {}),
      } as Dado);
    const kv1 = chave("venda-fechada");
    const v1 = await vender(instanteDoMesPassado, kv1);
    check("venda com sold_at no mês fechado: PERIODO_FECHADO em sold_at", fechada(v1, "sold_at"), j(v1));
    check("e nenhuma venda nem movimento foi gravado", (await P.emporioSale.count({ where: { tenant_id: t.id, operation_key: kv1 } })) === 0);
    const v2 = await vender(undefined, chave("venda-hoje"));
    check("a venda com a data de hoje passa", v2.ok, j(v2));

    // ------------------------------------------------------------------ seção 8: o que grava sempre com a data de hoje
    console.log("\nSeção 8: escritas com a data de hoje passam com o mês fechado");
    const tr = await Cx.transferirCaixaAction(db, dono, { operation_key: chave("tr"), from: { bank_account_id: contaA }, to: { bank_account_id: contaA2 }, amount: 10 } as Dado);
    check("transferência de caixa (sempre de hoje) passa", tr.ok, j(tr));
    const cf = await Cx.conferirGavetaAction(db, dono, { cash_register_id: turnoA.cash_register_id, counted: 0 });
    check("conferência da gaveta (sempre de hoje) passa", cf.ok, j(cf));

    // ------------------------------------------------------------------ seção 9: trocar a empresa de uma conta
    console.log("\nSeção 9: trocar a empresa de uma conta com movimento (Correção 1)");
    const mesRetrasado = M.textoDoMes(M.somarMeses(atual, -2));
    const contaComMov = await mkConta("Conta com movimento", empA.id);
    await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: contaComMov, direction: "entrada", origin: "lancamento_direto", amount: 10, occurred_at: meioDia(`${mesPassado}-10`) } });
    const tc1 = await Cx.editarContaAction(db, dono, contaComMov, { company_id: empB.id });
    check("trocar a conta (movimento em mês fechado da empresa antiga) de empresa: PERIODO_FECHADO em company_id", fechada(tc1, "company_id"), j(tc1));
    check("e a conta segue na empresa A", (await P.bankAccount.findFirst({ where: { id: contaComMov } })).company_id === empA.id);
    const contaDeB = await mkConta("Conta de B com movimento", empB.id);
    await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: contaDeB, direction: "entrada", origin: "lancamento_direto", amount: 10, occurred_at: meioDia(`${mesPassado}-10`) } });
    const tc2 = await Cx.editarContaAction(db, dono, contaDeB, { company_id: empA.id });
    check("trazer a conta (movimento em mês fechado da empresa nova) para a empresa A: PERIODO_FECHADO em company_id", fechada(tc2, "company_id"), j(tc2));
    const contaAberta = await mkConta("Conta só em mês aberto", empA.id);
    await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: contaAberta, direction: "entrada", origin: "lancamento_direto", amount: 10, occurred_at: meioDia(`${mesRetrasado}-10`) } });
    const tc3 = await Cx.editarContaAction(db, dono, contaAberta, { company_id: empB.id });
    check("conta com movimento só em mês aberto troca de empresa: passa", tc3.ok && (await P.bankAccount.findFirst({ where: { id: contaAberta } })).company_id === empB.id, j(tc3));
    const contaVazia = await mkConta("Conta sem movimento", empA.id);
    const tc4 = await Cx.editarContaAction(db, dono, contaVazia, { company_id: empB.id });
    check("conta sem movimento troca de empresa: passa", tc4.ok, j(tc4));
    const tc5 = await Cx.editarContaAction(db, dono, contaComMov, { name: `Conta renomeada ${stamp}` });
    check("renomear a conta com movimento em mês fechado (sem trocar de empresa) passa", tc5.ok, j(tc5));

    // ------------------------------------------------------------------ seção 10: antecipação com os dois dias em meses diferentes
    console.log("\nSeção 10: antecipação, o dia de onde o saldo sai e o dia para onde volta (Correção 1)");
    const parcelaPrevistaPara = async (dia: string) => {
      const v = await vendaNoBanco(lojaA);
      const sp = await P.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: v.id, kind: "credito_vista", amount: 100, bank_account_id: contaA } });
      const quando = new Date(`${dia}T00:00:00.000Z`);
      return (await P.cardReceivable.create({
        data: {
          tenant_id: t.id, sale_id: v.id, sale_payment_id: sp.id, establishment_id: lojaA, bank_account_id: contaA, installment: 1, installments: 1,
          gross_amount: 100, net_amount: 100, expected_on: quando, effective_on: quando, effective_net: 100,
        },
      })).id as string;
    };
    const diaAberto = meioDia(`${mesRetrasado}-20`);
    const pcFechada = await parcelaPrevistaPara(`${mesPassado}-05`);
    const an5 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcFechada], operated_on: diaAberto, received_net: 95 });
    check("antecipar em mês aberto uma parcela prevista para mês fechado: PERIODO_FECHADO em receivable_ids", fechada(an5, "receivable_ids"), j(an5));
    check("e a parcela segue sem antecipação", (await P.cardReceivable.findFirst({ where: { id: pcFechada } })).anticipation_id === null);
    const pcAberta = await parcelaPrevistaPara(`${mesRetrasado}-25`);
    const an6 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcAberta], operated_on: diaAberto, received_net: 95 });
    check("antecipar em mês aberto uma parcela prevista para outro mês aberto: passa", an6.ok, j(an6));

    // Desfazer: a antecipação nasce com o mês reaberto (dia aberto, parcela prevista para o mês fechado) e o mês fecha de novo.
    await P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: new Date(), reopen_reason: "preparo do teste 10" } });
    const pcVolta = await parcelaPrevistaPara(`${mesPassado}-06`);
    const an7 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcVolta], operated_on: diaAberto, received_net: 95 });
    check("com o mês reaberto, antecipar a parcela prevista para o mês passado passa", an7.ok, j(an7));
    await P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: null, reopen_reason: null } });
    const idAn7 = an7.ok ? (an7.data as Dado).id : "";
    const ds4 = await Ant.desfazerAntecipacaoAction(db, dono, idAn7);
    check("desfazer em mês aberto (dia da operação aberto) uma parcela prevista para mês fechado: PERIODO_FECHADO em id", fechada(ds4, "id"), j(ds4));
    check("e a antecipação segue de pé", (await P.cardAnticipation.findFirst({ where: { id: idAn7 } })).undone_at === null);
    const ds5 = await Ant.desfazerAntecipacaoAction(db, dono, an6.ok ? (an6.data as Dado).id : "");
    check("desfazer a antecipação toda em meses abertos passa", ds5.ok, j(ds5));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M174 (Módulo 39, Empório): a guarda do período nas escritas de caixa passou." : `\n❌ M174 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
