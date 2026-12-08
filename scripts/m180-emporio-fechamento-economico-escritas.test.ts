import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M180: Módulo 39 (Empório), Documento Mestre, Entrega 6b, Task 3: a guarda ECONÔMICA nas escritas (C118), o C7 da
 * despesa fixa automática (C119) e o teste F do documento (Q431).
 * Roda: `npm run test:m180`
 *
 * Monta tudo com o mês passado ABERTO, depois fecha o resultado (econômico) do mês passado da empresa A direto no
 * banco e prova, escrita por escrita, que a que muda um número do quadro daquele mês recusa PERIODO_FECHADO no campo
 * da data sem gravar nada, e que a que não muda (ou que grava hoje) passa. A guarda de resolver a diferença de uma
 * transferência vale no instante da resolução (`received_at` é gravado com "agora"), então esse caso fecha o mês
 * ATUAL direto no banco: um mês só fecha depois de terminar, e é a única forma de ver a guarda ligada.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M180: Módulo 39 (Empório), Entrega 6b: guarda econômica nas escritas, C7 e o teste F\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m180-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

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
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Cc = await import("@/lib/actions/emporio-conferencia-cartao");
  const Ant = await import("@/lib/actions/emporio-antecipacao");
  const Tr = await import("@/lib/actions/emporio-transferencias");
  const Cus = await import("@/lib/actions/emporio-centros-de-custo");
  const Fe = await import("@/lib/actions/emporio-fechamentos");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const mesRetrasado = M.textoDoMes(M.somarMeses(atual, -2));
    const mesAtualTxt = M.textoDoMes(atual);
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDoMesPassado = `${mesPassado}-${String(ultimoDia).padStart(2, "0")}`;
    const instanteDoMesPassado = meioDia(diaDoMesPassado);

    const t = await prisma.tenant.create({
      data: { name: `M180 ${stamp}`, document: `M180${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M180" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M180" } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M180 own", email: `m180-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const dono = { id: u.id as string, role: "OWNER" as const };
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
    const mkConta = async (nome: string, empresa: string) => {
      const c = await Cx.criarContaAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const contaA = await mkConta("Conta A", empA.id);
    const contaB = await mkConta("Conta B", empB.id);
    for (const [loja, conta] of [[lojaA, contaA], [lojaB, contaB]] as const) {
      const px = await Cx.definirContaPixAction(db, dono, loja, { bank_account_id: conta });
      if (!px.ok) throw new Error(`pix: ${j(px)}`);
      await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: conta, direction: "entrada", origin: "implantacao", amount: 100000, occurred_at: new Date(`${atual.ano - 1}-01-10T15:00:00.000Z`) } });
    }

    const cat = await db.productCategory.create({ data: scoped({ name: "M180 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M180 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: lojaA, presentation_id: pres.data.id, price: 10 });
    if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
    const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: lojaA, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const turnoA = await abrirTurnoDeTeste(db, dono, lojaA);
    const consumidor = (await Cli.garantirConsumidorFinal(db)).id as string;
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const cliente = (nome: string) => P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M180 ${nome}`, phone: "(65) 99999-1234" } }) as Promise<Dado>;
    const c1 = await cliente("c1");
    const c2 = await cliente("c2");

    const vender = (o: { soldAt?: Date; kind: "pix" | "fiado"; cliente?: string; freight?: number; qtd?: number; chaveVenda?: string }) => {
      const qtd = o.qtd ?? 2;
      const total = qtd * 10 + (o.freight ?? 0);
      return Vd.venderAction(db, dono, {
        operation_key: o.chaveVenda ?? chave("venda"), establishment_id: lojaA, cash_register_id: turnoA.cash_register_id, customer_id: o.cliente ?? consumidor,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: qtd }],
        payments: [o.kind === "pix" ? { kind: "pix", amount: total, bank_account_id: contaA } : { kind: "fiado", amount: total }],
        ...(o.freight ? { freight_amount: o.freight } : {}),
        ...(o.soldAt ? { sold_at: o.soldAt } : {}),
      } as Dado);
    };
    const venda = async (o: Parameters<typeof vender>[0]) => {
      const r = await vender(o);
      if (!r.ok) throw new Error(`venda de preparo: ${j(r)}`);
      return r.data as Dado;
    };
    const statusDaVenda = async (id: string) => (await P.emporioSale.findFirst({ where: { id } })).status as string;
    const baixasDe = (entryId: string) => P.financialPayment.count({ where: { entry_id: entryId, amount: { gt: 0 } } }) as Promise<number>;
    const avulsa = async (loja: string, vencimento: string, valor = 100) => {
      const r = await Dp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        establishment_id: loja, description: `Conta M180 ${(seq += 1)}`, amount: valor, due_date: diaUtc(vencimento), status: "pending", cost_center_id: despesa,
      } as Dado);
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const titulo = async (cli: Dado, loja: string, valor = 100) => {
      const r = await Rc.criarContaAReceberAction(db, dono, {
        establishment_id: loja, cost_center_id: receita, description: "Título M180", amount: valor,
        issued_on: diaUtc(hojeStr), parcelas: [{ amount: valor, due_date: diaUtc(hojeStr) }], customer_id: cli.id,
      } as Dado);
      if (!r.ok) throw new Error(`título: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    let numeroDaVenda = 9000;
    const vendaNoBanco = (loja: string) =>
      P.emporioSale.create({
        data: { tenant_id: t.id, establishment_id: loja, operation_key: chave("sale"), number: (numeroDaVenda += 1), sold_at: new Date(), net_amount: 100 },
      }) as Promise<Dado>;
    const boleto = async (loja: string) => {
      const v = await vendaNoBanco(loja);
      const sp = await P.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: v.id, kind: "boleto", amount: 30 } });
      const cli = await cliente(`bol${(seq += 1)}`);
      return (await P.emporioBoleto.create({
        data: { tenant_id: t.id, sale_id: v.id, sale_payment_id: sp.id, customer_id: cli.id, establishment_id: loja, due_on: diaUtc(hojeStr), amount: 30 },
      })).id as string;
    };
    const parcelaDeCartao = async (loja: string, conta: string, effectiveOn: Date) => {
      const v = await vendaNoBanco(loja);
      const sp = await P.emporioSalePayment.create({ data: { tenant_id: t.id, sale_id: v.id, kind: "credito_vista", amount: 100, bank_account_id: conta } });
      return (await P.cardReceivable.create({
        data: {
          tenant_id: t.id, sale_id: v.id, sale_payment_id: sp.id, establishment_id: loja, bank_account_id: conta, installment: 1, installments: 1,
          gross_amount: 100, net_amount: 100, expected_on: effectiveOn, effective_on: effectiveOn, effective_net: 100,
        },
      })).id as string;
    };
    const futuro = diaUtc(new Date(Date.now() + 20 * DIA).toISOString().slice(0, 10));
    const pagar = (ids: string[], extra: Dado = {}) => Dp.pagarDespesasAction(db, dono, { entry_ids: ids, from: { bank_account_id: contaA }, ...extra } as Dado);

    // ------------------------------------------------------------------ o que nasce ANTES do fechamento
    const vCancela = await venda({ soldAt: instanteDoMesPassado, kind: "pix" });
    const vFiadoPuro = await venda({ soldAt: instanteDoMesPassado, kind: "fiado", cliente: c1.id });
    const vEdita = await venda({ soldAt: instanteDoMesPassado, kind: "pix" });
    const vFrete = await venda({ soldAt: instanteDoMesPassado, kind: "pix", freight: 20 });
    const vDev = await venda({ soldAt: instanteDoMesPassado, kind: "pix" });
    const vHoje = await venda({ kind: "pix" });
    const vFiadoF = await venda({ soldAt: instanteDoMesPassado, kind: "fiado", cliente: c1.id });
    const vFiadoG = await venda({ soldAt: instanteDoMesPassado, kind: "fiado", cliente: c2.id });
    const freteDaVenda = (await P.financialEntry.findFirstOrThrow({ where: { tenant_id: t.id, related_id: vFrete.id, entry_type: "expense" } })) as Dado;
    // O frete vence em dezembro (o mês aberto), mas pertence à venda de novembro.
    await P.financialEntry.update({ where: { id: freteDaVenda.id }, data: { due_date: diaUtc(hojeStr) } });
    const bPaga = await boleto(lojaA);
    const bExato = await boleto(lojaA);
    const pcConf = await parcelaDeCartao(lojaA, contaA, diaUtc(diaDoMesPassado));
    const pcConfExata = await parcelaDeCartao(lojaA, contaA, diaUtc(diaDoMesPassado));
    const pcAnt0 = await parcelaDeCartao(lojaA, contaA, futuro);
    const an0 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcAnt0], operated_on: instanteDoMesPassado, received_net: 95 });
    if (!an0.ok) throw new Error(`antecipação de preparo: ${j(an0)}`);
    const eN1 = await avulsa(lojaA, diaDoMesPassado);
    const eN2 = await avulsa(lojaA, diaDoMesPassado);
    const eN3 = await avulsa(lojaA, hojeStr);
    const eN4 = await avulsa(lojaA, hojeStr);
    const tJuros = await titulo(c1, lojaA);
    const tSemJuros = await titulo(c1, lojaA);
    const tF1 = await titulo(c2, lojaA);
    const tF2 = await titulo(c2, lojaA);
    const raizD = (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const mkCentro = async (nome: string, pai: string) => {
      const c = await Cus.criarCentroAction(db, dono, { name: `${nome} M180 ${stamp}`, parent_id: pai });
      if (!c.ok) throw new Error(`centro ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const centroClass = await mkCentro("Marketing", raizD);
    const centroMover = await mkCentro("Frete extra", raizD);
    const grupoDestino = await mkCentro("Grupo destino", raizD);

    // ------------------------------------------------------------------ fecha o resultado de novembro da empresa A
    const fechEcoA = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "economico", closed_at: new Date(), snapshot: {} },
    });

    // ------------------------------------------------------------------ seção 1: vendas
    console.log("Seção 1: vendas (cancelar, editar, criar, trocar o dia)");
    const k1 = await Vd.cancelarVendaAction(db, dono, vCancela.id, { reason: "teste", cash_register_id: turnoA.cash_register_id });
    check("cancelar venda de novembro: PERIODO_FECHADO em sold_at", fechada(k1, "sold_at"), j(k1));
    check("e a venda segue concluída", (await statusDaVenda(vCancela.id)) === "concluida");
    const k2 = await Vd.cancelarVendaAction(db, dono, vFiadoPuro.id, { reason: "teste" });
    check("cancelar venda de novembro em fiado puro: PERIODO_FECHADO em sold_at", fechada(k2, "sold_at"), j(k2));
    check("e a venda em fiado puro segue concluída", (await statusDaVenda(vFiadoPuro.id)) === "concluida");
    const kEd = chave("edita");
    const e1 = await Vd.editarVendaAction(db, dono, vEdita.id, {
      operation_key: kEd, items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 3 }],
      payments: [{ kind: "pix", amount: 30, bank_account_id: contaA }], cash_register_id: turnoA.cash_register_id,
    } as Dado);
    check("editar venda de novembro: PERIODO_FECHADO em sold_at", fechada(e1, "sold_at"), j(e1));
    check("e a antiga segue concluída, sem venda nova", (await statusDaVenda(vEdita.id)) === "concluida" && (await P.emporioSale.count({ where: { tenant_id: t.id, operation_key: kEd } })) === 0);
    const e2 = await Vd.editarVendaAction(db, dono, vHoje.id, {
      operation_key: chave("edita-hoje"), items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 2 }],
      payments: [{ kind: "pix", amount: 20, bank_account_id: contaA }], cash_register_id: turnoA.cash_register_id, sold_at: instanteDoMesPassado,
    } as Dado);
    check("editar venda de hoje para uma data de novembro (a venda nova cai no mês fechado): PERIODO_FECHADO em sold_at", fechada(e2, "sold_at"), j(e2));
    check("e a venda de hoje segue concluída", (await statusDaVenda(vHoje.id)) === "concluida");
    const kNova = chave("nova-fiado");
    const n1 = await vender({ soldAt: instanteDoMesPassado, kind: "fiado", cliente: c1.id, chaveVenda: kNova });
    check("criar venda em fiado puro com sold_at em novembro: PERIODO_FECHADO em sold_at", fechada(n1, "sold_at"), j(n1));
    check("e nada foi gravado", (await P.emporioSale.count({ where: { tenant_id: t.id, operation_key: kNova } })) === 0);
    const n2 = await vender({ kind: "pix" });
    check("a venda com a data de hoje passa", n2.ok, j(n2));
    const d1 = await Vd.devolverAction(db, dono, vDev.id, {
      operation_key: chave("dev"), refund_kind: "dinheiro", cash_register_id: turnoA.cash_register_id, items: [{ sale_item_id: vDev.items[0].id, quantity: 1 }],
    } as Dado);
    check("devolução de venda de novembro passa (grava com a data de hoje)", d1.ok, j(d1));

    // ------------------------------------------------------------------ seção 2: título da venda (frete)
    console.log("\nSeção 2: título ligado à venda (frete a pagar com vencimento em dezembro)");
    const f1 = await Dp.cancelarContaAction(db, dono, { entry_id: freteDaVenda.id, reason: "teste" });
    check("cancelar o frete de venda de novembro (vence em dezembro): PERIODO_FECHADO em entry_id", fechada(f1, "entry_id"), j(f1));
    check("e o frete segue pendente", (await P.financialEntry.findFirst({ where: { id: freteDaVenda.id } })).status === "pending");
    const f2 = await Dp.corrigirDespesaAction(db, dono, freteDaVenda.id, { amount: 25 });
    check("mudar o valor do frete da venda de novembro: PERIODO_FECHADO em amount", fechada(f2, "amount"), j(f2));
    const f3 = await Dp.adiarVencimentoContaAction(db, dono, { entry_id: freteDaVenda.id, due_date: diaUtc(hojeStr) });
    check("adiar o vencimento do frete de venda de novembro: PERIODO_FECHADO em due_date (o título é do mês da venda)", fechada(f3, "due_date"), j(f3));

    // ------------------------------------------------------------------ seção 3: cartão
    console.log("\nSeção 3: conferência do cartão");
    const cf1 = await Cc.conferirParcelaAction(db, dono, pcConf, { received_amount: 90 });
    check("ajuste de conferência com effective_on em novembro: PERIODO_FECHADO em id", fechada(cf1, "id"), j(cf1));
    check("e a parcela segue sem conferência", (await P.cardReceivable.findFirst({ where: { id: pcConf } })).reconciled_at === null);
    const cf2 = await Cc.conferirParcelaAction(db, dono, pcConfExata, { received_amount: 100 });
    check("conferir sem diferença (nenhum ajuste) passa, com o financeiro de novembro aberto", cf2.ok, j(cf2));

    // ------------------------------------------------------------------ seção 4: antecipação
    console.log("\nSeção 4: antecipação");
    const pcAnt1 = await parcelaDeCartao(lojaA, contaA, futuro);
    const a1 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcAnt1], operated_on: instanteDoMesPassado, received_net: 95 });
    check("antecipar com custo e dia de novembro: PERIODO_FECHADO em operated_on", fechada(a1, "operated_on"), j(a1));
    check("e a parcela segue sem antecipação", (await P.cardReceivable.findFirst({ where: { id: pcAnt1 } })).anticipation_id === null);
    const a2 = await Ant.desfazerAntecipacaoAction(db, dono, (an0.data as Dado).id);
    check("desfazer antecipação de novembro: PERIODO_FECHADO em id", fechada(a2, "id"), j(a2));
    check("e a antecipação segue de pé", (await P.cardAnticipation.findFirst({ where: { id: (an0.data as Dado).id } })).undone_at === null);
    const a3 = await Ant.anteciparAction(db, dono, { receivable_ids: [pcAnt1], operated_on: new Date(`${hojeStr}T12:00:00.000Z`), received_net: 95 });
    check("a mesma antecipação com o dia de hoje passa", a3.ok, j(a3));

    // ------------------------------------------------------------------ seção 5: boleto
    console.log("\nSeção 5: boleto pago");
    const b1 = await Cx.pagarBoletoAction(db, dono, bPaga, { bank_account_id: contaA, paid_on: diaDoMesPassado, paid_amount: 35 });
    check("boleto pago em novembro com valor diferente: PERIODO_FECHADO em paid_on", fechada(b1, "paid_on"), j(b1));
    check("e o boleto segue aberto", (await P.emporioBoleto.findFirst({ where: { id: bPaga } })).status === "aberto");
    const b2 = await Cx.pagarBoletoAction(db, dono, bExato, { bank_account_id: contaA, paid_on: diaDoMesPassado });
    check("boleto pago em novembro pelo valor exato passa (o financeiro de novembro está aberto)", b2.ok, j(b2));

    // ------------------------------------------------------------------ seção 6: baixas com encargo
    console.log("\nSeção 6: baixas com juros, multa ou desconto");
    const p1 = await pagar([eN3], { paid_at: instanteDoMesPassado, valores: [{ entry_id: eN3, amount: 105, interest: 5 }] });
    check("pagar com juros e paid_at em novembro: PERIODO_FECHADO em paid_at", fechada(p1, "paid_at"), j(p1));
    check("e a conta segue sem baixa", (await baixasDe(eN3)) === 0);
    const p2 = await pagar([eN4], { paid_at: instanteDoMesPassado });
    check("pagar sem encargo com paid_at em novembro passa (o financeiro está aberto)", p2.ok, j(p2));
    const p3 = await pagar([eN1], { valores: [{ entry_id: eN1, amount: 105, interest: 5 }] });
    check("pagar hoje, com juros, uma conta vencida em novembro passa", p3.ok && (await baixasDe(eN1)) === 1, j(p3));
    const p4 = await pagar([eN2]);
    check("pagar hoje, sem juros, uma conta vencida em novembro passa", p4.ok && (await baixasDe(eN2)) === 1, j(p4));
    const r1 = await Cx.receberFiadoAction(db, dono, {
      operation_key: chave("r1"), establishment_id: lojaA, customer_id: c1.id, kind: "pix", bank_account_id: contaA, amount: 110, entry_id: tJuros,
      valores: [{ entry_id: tJuros, interest: 10 }], received_on: diaDoMesPassado,
    } as Dado);
    check("receber com juros e received_on em novembro: PERIODO_FECHADO em received_on", fechada(r1, "received_on"), j(r1));
    check("e o título segue sem baixa", (await baixasDe(tJuros)) === 0);
    const r2 = await Cx.receberFiadoAction(db, dono, {
      operation_key: chave("r2"), establishment_id: lojaA, customer_id: c1.id, kind: "pix", bank_account_id: contaA, amount: 100, entry_id: tSemJuros, received_on: diaDoMesPassado,
    } as Dado);
    check("receber sem encargo com received_on em novembro passa (o financeiro está aberto)", r2.ok && (await baixasDe(tSemJuros)) === 1, j(r2));

    // ------------------------------------------------------------------ seção 7: centros de custo
    console.log("\nSeção 7: classificar subcentro e mover centro");
    const cl1 = await Cus.classificarCentroAction(db, dono, centroClass, { valid_from: `${mesRetrasado}-01`, behavior: "fixo" });
    check("classificar com valid_from em outubro (a vigência alcança novembro): PERIODO_FECHADO em valid_from", fechada(cl1, "valid_from"), j(cl1));
    check("e nenhuma classificação foi gravada", (await P.emporioCostCenterClassification.count({ where: { tenant_id: t.id, cost_center_id: centroClass } })) === 0);
    const cl2 = await Cus.classificarCentroAction(db, dono, centroClass, { valid_from: `${mesAtualTxt}-01`, behavior: "fixo" });
    check("classificar com valid_from em dezembro passa", cl2.ok, j(cl2));
    const cl3 = await Cus.classificarCentroAction(db, dono, centroClass, { valid_from: `${mesRetrasado}-01`, behavior: "variavel" });
    check("com uma vigência seguinte em dezembro, a de outubro ainda alcança novembro: PERIODO_FECHADO", fechada(cl3, "valid_from"), j(cl3));
    const mv = await Cus.moverCentroAction(db, dono, centroMover, { parent_id: grupoDestino });
    check("mover centro passa", mv.ok, j(mv));

    // ------------------------------------------------------------------ seção 8: transferência
    console.log("\nSeção 8: resolver a diferença da transferência (no instante da resolução)");
    const enviar = async () => {
      const r = await Tr.enviarTransferenciaAction(db, dono, {
        operation_key: chave("tr"), origin_establishment_id: lojaA, destination_establishment_id: lojaB, items: [{ emporio_product_id: prod.data.id, quantity: 10 }],
      } as Dado);
      if (!r.ok) throw new Error(`transferência: ${j(r)}`);
      return r.data.id as string;
    };
    const receber = async (id: string, qtd: number, extra: Dado = {}) => {
      const lida = await Tr.lerTransferenciaAction(db, dono, id);
      const itens = lida.ok ? ((lida.data as Dado).items ?? []) : [];
      return Tr.receberTransferenciaAction(db, dono, id, {
        items: itens.map((i: Dado) => ({ item_id: i.id, received_qty: qtd, ...(qtd < Number(i.sent_qty) ? { loss_reason: "avaria" } : {}) })), ...extra,
      } as Dado);
    };
    const tr1 = await enviar();
    const tr2 = await enviar();
    const fechAtual = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empA.id, month: mesAtualTxt, kind: "economico", closed_at: new Date(), snapshot: {} },
    });
    const rc1 = await receber(tr1, 6, { resolution: "perda_no_caminho", reason: "avaria no caminho" });
    check("receber com diferença resolvida (perda da origem, empresa A) com o resultado do mês fechado: PERIODO_FECHADO em resolution", fechada(rc1, "resolution"), j(rc1));
    check("e a transferência segue em trânsito", ((await P.stockTransfer.findFirst({ where: { id: tr1 } })).status as string) === "em_transito");
    const rc2 = await receber(tr2, 10);
    check("receber sem diferença passa mesmo com o resultado do mês fechado", rc2.ok, j(rc2));
    await P.emporioPeriodClose.delete({ where: { id: fechAtual.id } });
    const rc3 = await receber(tr1, 6, { resolution: "perda_no_caminho", reason: "avaria no caminho" });
    check("sem o fechamento, a mesma transferência com diferença é recebida", rc3.ok, j(rc3));

    // ------------------------------------------------------------------ seção 9: C7, despesa fixa automática
    console.log("\nSeção 9: C7, a ocorrência automática pula o mês com o resultado fechado");
    const fx = await Dp.criarDespesaFixaAction(db, dono, { other_name: "Fornecedor de teste", name: `Fixa M180 ${stamp}`, amount: 1000, due_day: 28, split_kind: "area" } as Dado);
    if (!fx.ok) throw new Error(`despesa fixa: ${j(fx)}`);
    const tmplId = (fx.data as Dado).id as string;
    await P.fixedExpenseTemplate.update({ where: { id: tmplId }, data: { starts_on: diaUtc(`${mesRetrasado}-01`) } });
    const nasceram = await Dp.garantirOcorrenciasDoMes(db, dono, M.somarMeses(atual, -1));
    const ocs = (await P.fixedExpenseOccurrence.findMany({ where: { template_id: tmplId, period: diaUtc(`${mesPassado}-01`) } })) as Dado[];
    check("o mês fechado não cria a ocorrência da loja da empresa A", !ocs.some((o) => o.establishment_id === lojaA), j(ocs.map((o) => o.establishment_id)));
    check("e cria a da loja da empresa B, sem lançar erro", ocs.length === 1 && ocs[0].establishment_id === lojaB && nasceram === 1, `${ocs.length} / ${nasceram}`);
    const nasceram2 = await Dp.garantirOcorrenciasDoMes(db, dono, M.somarMeses(atual, -1));
    check("rodar de novo não cria nada nem dá erro", nasceram2 === 0, String(nasceram2));

    // ------------------------------------------------------------------ seção 10: o teste F do documento
    console.log("\nSeção 10: o teste F (o financeiro e o econômico não dependem um do outro)");
    await P.emporioPeriodClose.delete({ where: { id: fechEcoA.id } });
    const ff = await Fe.fecharMesFinanceiroAction(db, dono, { company_id: empA.id, month: mesPassado });
    check("fecha o financeiro de novembro (o resultado segue aberto)", ff.ok, j(ff));
    const fk1 = await Vd.cancelarVendaAction(db, dono, vFiadoF.id, { reason: "teste F" });
    check("financeiro fechado e resultado aberto: cancelar venda de novembro em fiado puro passa", fk1.ok && (await statusDaVenda(vFiadoF.id)) === "cancelada", j(fk1));
    const fr1 = await Cx.receberFiadoAction(db, dono, {
      operation_key: chave("rf1"), establishment_id: lojaA, customer_id: c2.id, kind: "pix", bank_account_id: contaA, amount: 100, entry_id: tF1, received_on: diaDoMesPassado,
    } as Dado);
    check("financeiro fechado e resultado aberto: receber com data em novembro recusa", fechada(fr1, "received_on"), j(fr1));
    const ruim = await P.emporioPeriodClose.findFirstOrThrow({ where: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "financeiro", reopened_at: null } });
    const ra = await Fe.reabrirMesFinanceiroAction(db, dono, { close_id: ruim.id, reason: "teste F: vai fechar o resultado" });
    check("reabre o financeiro", ra.ok, j(ra));
    const fe = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empA.id, month: mesPassado });
    check("fecha o resultado de novembro (o financeiro segue aberto)", fe.ok, j(fe));
    const fk2 = await Vd.cancelarVendaAction(db, dono, vFiadoG.id, { reason: "teste F" });
    check("resultado fechado e financeiro aberto: o cancelamento da venda de novembro recusa", fechada(fk2, "sold_at"), j(fk2));
    const fr2 = await Cx.receberFiadoAction(db, dono, {
      operation_key: chave("rf2"), establishment_id: lojaA, customer_id: c2.id, kind: "pix", bank_account_id: contaA, amount: 100, entry_id: tF2, received_on: diaDoMesPassado,
    } as Dado);
    check("resultado fechado e financeiro aberto: o recebimento com data em novembro passa", fr2.ok, j(fr2));
    const idEco = fe.ok ? (fe.data as Dado).id : "";
    const rb = await Fe.reabrirMesFinanceiroAction(db, dono, { close_id: idEco, reason: "teste F: reabrir o resultado" });
    check("reabrir o resultado com motivo", rb.ok, j(rb));
    const fk3 = await Vd.cancelarVendaAction(db, dono, vFiadoG.id, { reason: "teste F depois de reabrir" });
    check("reaberto o resultado, o cancelamento passa", fk3.ok && (await statusDaVenda(vFiadoG.id)) === "cancelada", j(fk3));
    const hist = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "fechamento.reabrir", summary: { contains: "resultado" } } });
    check("o Histórico tem a reabertura do resultado", hist >= 1, String(hist));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M180 (Módulo 39, Empório): a guarda econômica nas escritas passou." : `\n❌ M180 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
