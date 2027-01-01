import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M192: Módulo 39 (Empório), Documento Mestre, Entrega 7e, Task 1: a guarda do resultado fechado vale para a
 * RECEITA (C146, C147). A DRE conta a receita pelo vencimento desde a Entrega 7a, então criar, cancelar e estornar
 * receita com vencimento num mês de resultado fechado muda um número que já foi fechado.
 * Roda: `npm run test:m192`
 *
 * Monta tudo com o mês passado ABERTO, fecha o resultado (econômico) do mês passado da empresa direto no banco e
 * prova que a escrita de receita recusa PERIODO_FECHADO no campo da data, e que a mesma escrita num mês aberto passa.
 * Fecha ainda o mês seguinte (a conta a receber de uma venda segue a C118) e o mês atual (o recorrente a receber).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔒 M192: Módulo 39 (Empório), Entrega 7e: a guarda do resultado fechado vale para a receita\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m192-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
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
  const Ld = await import("@/lib/actions/emporio-lancamento-direto");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Vd = await import("@/lib/actions/emporio-vendas");
  const Ac = await import("@/lib/actions/emporio-acordos");
  const Es = await import("@/lib/actions/emporio-estornos");
  const Cc = await import("@/lib/actions/emporio-centros-de-custo");
  const { mesPorExtenso } = await import("@/lib/emporio/fechamento");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const mesAtualTxt = M.textoDoMes(atual);
    const mesSeguinte = M.textoDoMes(M.somarMeses(atual, 1));
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDoMesPassado = `${mesPassado}-${String(ultimoDia).padStart(2, "0")}`;

    const t = await prisma.tenant.create({
      data: { name: `M192 ${stamp}`, document: `M192${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M192" } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M192 own", email: `m192-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const dono = { id: u.id as string, role: "OWNER" as const };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `Loja A ${stamp}`, company_id: empA.id } as Dado);
    if (!l.ok) throw new Error(`loja: ${j(l)}`);
    const loja = l.data.id as string;
    const c = await Cx.criarContaAction(db, dono, { name: `Conta A ${stamp}`, company_id: empA.id });
    if (!c.ok) throw new Error(`conta: ${j(c)}`);
    const conta = c.data.id as string;
    await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: conta, direction: "entrada", origin: "implantacao", amount: 100000, occurred_at: new Date(`${atual.ano - 1}-01-10T15:00:00.000Z`) } });
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    // Para a venda (Review Focus 2): produto, preço, estoque, turno e um cliente de fiado.
    await P.establishment.update({ where: { id: loja }, data: { area_m2: 100 } });
    const cat = await db.productCategory.create({ data: scoped({ name: "M192 categoria" }) });
    const prod = await Cat.criarProdutoEmporioAction(db, dono, { name: `M192 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, dono, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const preco = await Cat.definirPrecoAction(db, dono, { establishment_id: loja, presentation_id: pres.data.id, price: 10 });
    if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
    const imp = await Est.implantarEstoqueAction(db, dono, { establishment_id: loja, emporio_product_id: prod.data.id, sealed: [], loose_qty: 1000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const turno = await abrirTurnoDeTeste(db, dono, loja);
    await Cli.garantirConsumidorFinal(db);
    const cli = (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M192 cli ${stamp}`, phone: "(65) 99999-1234" } })) as Dado;

    const receber = (o: { due: string; valor?: number; issued?: string }) =>
      Rc.criarContaAReceberAction(db, dono, {
        establishment_id: loja, cost_center_id: receita, description: `Receita M192 ${(seq += 1)}`, amount: o.valor ?? 100,
        issued_on: diaUtc(o.issued ?? o.due), parcelas: [{ amount: o.valor ?? 100, due_date: diaUtc(o.due) }], customer_id: cli.id,
      } as Dado);
    const entrada = (dia: string) =>
      Ld.lancarDiretoAction(db, dono, {
        operation_key: chave("ent"), nature: "entrada", establishment_id: loja, place: { bank_account_id: conta }, amount: 300, occurred_on: dia,
        description: `Entrada M192 ${(seq += 1)}`, cost_center_id: receita, other_name: "Fulano",
      } as Dado);
    const saida = (dia: string) =>
      Ld.lancarDiretoAction(db, dono, {
        operation_key: chave("sai"), nature: "saida", establishment_id: loja, place: { bank_account_id: conta }, amount: 300, occurred_on: dia,
        description: `Saída M192 ${(seq += 1)}`, cost_center_id: despesa, other_name: "Fulano",
      } as Dado);
    const estornar = (entryId: string) => Ld.estornarLancamentoDiretoAction(db, dono, { entry_id: entryId, reason: "teste M192", operation_key: chave("est") });
    const cancelar = (entryId: string) => Rc.cancelarContaAReceberAction(db, dono, { entry_id: entryId, reason: "teste M192" });
    const statusDe = async (id: string) => (await P.financialEntry.findFirst({ where: { id } })).status as string;
    const totalDeLancamentos = () => P.financialEntry.count({ where: { tenant_id: t.id, related_module: "emporio" } }) as Promise<number>;

    // ------------------------------------------------------------------ o que nasce ANTES do fechamento
    const rAberta = await receber({ due: diaDoMesPassado });
    if (!rAberta.ok) throw new Error(`receber de preparo: ${j(rAberta)}`);
    const idRecebivel = rAberta.data.entries[0].id as string;
    const dAberta = await entrada(diaDoMesPassado);
    if (!dAberta.ok) throw new Error(`entrada de preparo: ${j(dAberta)}`);
    const idEntradaDireta = (dAberta.data as Dado).entry_id as string;
    const dHoje = await entrada(hojeStr);
    if (!dHoje.ok) throw new Error(`entrada de hoje de preparo: ${j(dHoje)}`);
    const idEntradaDeHoje = (dHoje.data as Dado).entry_id as string;
    const rHoje = await receber({ due: hojeStr });
    if (!rHoje.ok) throw new Error(`receber de hoje de preparo: ${j(rHoje)}`);
    const idRecebivelDeHoje = rHoje.data.entries[0].id as string;
    // O acordo de fiado (rodada de correção 1): origem avulsa vencida no mês que vai fechar, e outra de mês aberto.
    const origemFechada = await receber({ due: diaDoMesPassado });
    const origemAberta = await receber({ due: hojeStr });
    const origemDoDesfazer = await receber({ due: diaDoMesPassado });
    if (!origemFechada.ok || !origemAberta.ok || !origemDoDesfazer.ok) throw new Error("origens do acordo de preparo");
    const parcelaFutura = (valor: number) => [{ due_date: new Date(Date.now() + 20 * DIA).toISOString().slice(0, 10), amount: valor }];
    const acordoDoDesfazer = await Ac.fazerAcordoAction(db, dono, cli.id, { entry_ids: [origemDoDesfazer.data.entries[0].id], installments: parcelaFutura(100) });
    if (!acordoDoDesfazer.ok) throw new Error(`acordo de preparo: ${j(acordoDoDesfazer)}`);
    const vFiado = await Vd.venderAction(db, dono, {
      operation_key: chave("venda"), establishment_id: loja, cash_register_id: turno.cash_register_id, customer_id: cli.id,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 2 }],
      // Vencimento explícito: pelo prazo de 30 dias, a venda do dia 1 venceria no próprio mês.
      payments: [{ kind: "fiado", amount: 20, due_date: diaUtc(`${mesSeguinte}-15`) }],
    } as Dado);
    if (!vFiado.ok) throw new Error(`venda de preparo: ${j(vFiado)}`);

    // O recorrente a receber, na empresa, a partir do mês atual (manual, uma loja só).
    const fx = await Dp.criarDespesaFixaAction(db, dono, {
      name: `Aluguel M192 ${stamp}`, amount: 500, due_day: 15, split_kind: "percentual", splits: [{ establishment_id: loja, value: 100 }],
      kind: "receber", cost_center_id: receita, other_name: "Inquilino",
    } as Dado);
    if (!fx.ok) throw new Error(`recorrente a receber: ${j(fx)}`);
    const idFixa = (fx.data as Dado).id as string;

    // Três contas a pagar quitadas no mês passado, ainda aberto: duas com R$ 5 de juros e uma sem encargo (C148).
    const pagarNoMesPassado = async (juros: number) => {
      const av = await Dp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        establishment_id: loja, description: `Conta M192 ${(seq += 1)}`, amount: 100, due_date: diaUtc(diaDoMesPassado), status: "pending", cost_center_id: despesa,
      } as Dado);
      if (!av.ok) throw new Error(`conta a pagar de preparo: ${j(av)}`);
      const eid = (av.data as Dado).entry.entry_id as string;
      const pg = await Dp.pagarDespesasAction(db, dono, {
        entry_ids: [eid], from: { bank_account_id: conta }, paid_at: new Date(`${diaDoMesPassado}T15:00:00.000Z`),
        valores: [{ entry_id: eid, amount: 100 + juros, ...(juros > 0 ? { interest: juros } : {}) }],
      } as Dado);
      if (!pg.ok) throw new Error(`baixa de preparo: ${j(pg)}`);
      return (await P.financialPayment.findFirst({ where: { entry_id: eid, amount: { gt: 0 } } })) as Dado;
    };
    const baixaComJuros = await pagarNoMesPassado(5);
    const baixaComJuros2 = await pagarNoMesPassado(5);
    const baixaSemJuros = await pagarNoMesPassado(0);

    // ------------------------------------------------------------------ o resultado do mês passado fecha
    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "economico", closed_at: new Date(), snapshot: {} } });

    console.log("Review Focus 1: a receita num mês de resultado fechado");
    const antes = await totalDeLancamentos();
    const r1 = await receber({ due: diaDoMesPassado });
    check("conta a receber vencendo no mês fechado: PERIODO_FECHADO no campo das parcelas", fechada(r1, "parcelas"), j(r1));
    const r2 = await entrada(diaDoMesPassado);
    check("entrada direta com data no mês fechado: PERIODO_FECHADO em occurred_on", fechada(r2, "occurred_on"), j(r2));
    check("e nenhuma das duas gravou um lançamento", (await totalDeLancamentos()) === antes, `${antes} -> ${await totalDeLancamentos()}`);
    const r3 = await cancelar(idRecebivel);
    check("cancelar a conta a receber que vence no mês fechado: PERIODO_FECHADO em entry_id", fechada(r3, "entry_id"), j(r3));
    check("e a conta segue pendente", (await statusDe(idRecebivel)) === "pending");
    const r4 = await estornar(idEntradaDireta);
    check("estornar a entrada direta do mês fechado: PERIODO_FECHADO em entry_id", fechada(r4, "entry_id"), j(r4));
    check("e a entrada segue paga, sem estorno", (await statusDe(idEntradaDireta)) === "paid" && (await P.financialPayment.count({ where: { entry_id: idEntradaDireta, reversed_at: { not: null } } })) === 0);
    const r5 = await saida(diaDoMesPassado);
    check("controle: a saída direta no mês fechado continua recusando", fechada(r5, "occurred_on"), j(r5));

    console.log("\nO acordo de fiado tira a receita avulsa do mês (fazer) e a devolve (desfazer)");
    const idOrigemFechada = origemFechada.ok ? origemFechada.data.entries[0].id : "";
    const ac1 = await Ac.fazerAcordoAction(db, dono, cli.id, { entry_ids: [idOrigemFechada], installments: parcelaFutura(100) });
    check("acordo sobre receita avulsa que vence no mês fechado: PERIODO_FECHADO em entry_ids", fechada(ac1, "entry_ids"), j(ac1));
    check("e a origem segue pendente, fora de qualquer acordo", (await statusDe(idOrigemFechada)) === "pending");
    const ac2 = await Ac.desfazerAcordoAction(db, dono, acordoDoDesfazer.data.id, { reason: "teste M192" });
    check("desfazer o acordo cuja origem vence no mês fechado: PERIODO_FECHADO em agreement_id", fechada(ac2, "agreement_id"), j(ac2));
    check("e o acordo segue vivo, com a origem cancelada", (await statusDe(origemDoDesfazer.ok ? origemDoDesfazer.data.entries[0].id : "")) === "cancelled");
    const nFixas = await P.fixedExpenseTemplate.count({ where: { tenant_id: t.id } });
    const fx2 = await Dp.criarDespesaFixaAction(db, dono, {
      name: `Aluguel passado M192 ${stamp}`, amount: 500, due_day: 15, split_kind: "percentual", splits: [{ establishment_id: loja, value: 100 }],
      kind: "receber", cost_center_id: receita, other_name: "Inquilino", starts_on: diaUtc(`${mesPassado}-01`),
    } as Dado);
    check("o recorrente a receber que nasce num mês de resultado fechado recusa (a ocorrência é do mês)", fechada(fx2, "starts_on"), j(fx2));
    check("e nenhum modelo nem título ficou", (await P.fixedExpenseTemplate.count({ where: { tenant_id: t.id } })) === nFixas);

    console.log("\nA mesma escrita num mês aberto passa");
    const a1 = await receber({ due: hojeStr });
    check("conta a receber vencendo num mês aberto passa", a1.ok, j(a1));
    const a2 = await entrada(hojeStr);
    check("entrada direta com data de um mês aberto passa", a2.ok, j(a2));
    const a3 = await cancelar(idRecebivelDeHoje);
    check("cancelar a conta a receber de um mês aberto passa", a3.ok && (await statusDe(idRecebivelDeHoje)) === "cancelled", j(a3));
    const a4 = await estornar(idEntradaDeHoje);
    check("estornar a entrada direta de um mês aberto passa", a4.ok && (await statusDe(idEntradaDeHoje)) === "cancelled", j(a4));
    const a5 = await Ac.fazerAcordoAction(db, dono, cli.id, { entry_ids: [origemAberta.ok ? origemAberta.data.entries[0].id : ""], installments: parcelaFutura(100) });
    check("acordo sobre receita avulsa de um mês aberto passa", a5.ok, j(a5));

    console.log("\nO recorrente a receber (a janela de edição vai do mês atual em diante)");
    const ed1 = await Dp.editarDespesaFixaAction(db, dono, idFixa, { amount: 600 } as Dado);
    check("com os meses dos títulos abertos, mudar o valor do recorrente passa", ed1.ok, j(ed1));
    const fechaAtual = await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empA.id, month: mesAtualTxt, kind: "economico", closed_at: new Date(), snapshot: {} } });
    const ed2: Dado = await Dp.editarDespesaFixaAction(db, dono, idFixa, { amount: 700 } as Dado);
    check("com o resultado do mês de um título fechado, mudar o valor do recorrente recusa em due_day", fechada(ed2, "due_day"), j(ed2));
    check("e a recusa cita o mês atual", String(ed2.message ?? "").includes(mesPorExtenso(mesAtualTxt)), String(ed2.message));
    await P.emporioPeriodClose.update({ where: { id: fechaAtual.id }, data: { reopened_at: new Date() } });

    console.log("\nReview Focus 3 (C148): o estorno de baixa com encargo passa pela guarda do resultado");
    check("a baixa de preparo carrega juros", Number(baixaComJuros.interest_amount) === 5 && baixaSemJuros.interest_amount === null, j(baixaComJuros));
    const estornoBaixa = (id: string, dia?: string) =>
      Es.estornarBaixaAction(db, dono, id, { operation_key: chave("eb"), reason: "teste M192", ...(dia ? { occurred_on: dia } : {}) } as Dado);
    const semEstorno = async (id: string) => (await P.financialPayment.count({ where: { reverses_payment_id: id } })) === 0;
    const e1 = await estornoBaixa(baixaComJuros.id, diaDoMesPassado);
    check("estorno da baixa com juros, occurred_on no mês de resultado fechado: PERIODO_FECHADO em occurred_on", fechada(e1, "occurred_on"), j(e1));
    check("e a baixa segue sem estorno", await semEstorno(baixaComJuros.id));
    const e2 = await estornoBaixa(baixaSemJuros.id, diaDoMesPassado);
    check("estorno da baixa SEM encargo, no mesmo mês, passa (só a guarda financeira vale)", e2.ok, j(e2));
    const e3 = await estornoBaixa(baixaComJuros2.id);
    check("estorno da baixa com juros, com a data de hoje (mês aberto), passa", e3.ok, j(e3));

    console.log("\nReview Focus 2: a conta a receber de venda segue a C118 (mês do sold_at), não o vencimento");
    const diaDoTituloDaVenda = (await P.financialEntry.findFirst({ where: { related_id: (vFiado.data as Dado).id, related_module: "emporio", entry_type: "income" } }))?.due_date as Date | null;
    const mesDoTitulo = diaDoTituloDaVenda ? diaDoTituloDaVenda.toISOString().slice(0, 7) : "";
    check("o título da venda fiada vence depois do mês da venda", mesDoTitulo !== "" && mesDoTitulo !== mesAtualTxt, mesDoTitulo);
    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empA.id, month: mesDoTitulo || mesSeguinte, kind: "economico", closed_at: new Date(), snapshot: {} } });
    const cv = await Vd.cancelarVendaAction(db, dono, (vFiado.data as Dado).id, { reason: "teste M192" });
    check("com o mês do vencimento fechado, cancelar a venda do mês aberto passa (a venda é pelo sold_at)", cv.ok, j(cv));

    console.log("\nC150: reclassificar a despesa PAGA num mês de financeiro fechado (a DRE de caixa classifica o pago pelo centro)");
    const raizDespesa = (await P.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, parent_id: null, type: "despesa" } })).id as string;
    const novoCentro = await Cc.criarCentroAction(db, dono, { name: `Folha M192 ${stamp}`, parent_id: raizDespesa });
    if (!novoCentro.ok) throw new Error(`centro de preparo: ${j(novoCentro)}`);
    const contaPagaEm = async (due: string, pagoEm: string) => {
      const av = await Dp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        establishment_id: loja, description: `Reclassificar M192 ${(seq += 1)}`, amount: 100, due_date: diaUtc(due), status: "pending", cost_center_id: despesa,
      } as Dado);
      if (!av.ok) throw new Error(`conta de preparo: ${j(av)}`);
      const eid = (av.data as Dado).entry.entry_id as string;
      const pg = await Dp.pagarDespesasAction(db, dono, { entry_ids: [eid], from: { bank_account_id: conta }, paid_at: new Date(`${pagoEm}T15:00:00.000Z`) } as Dado);
      if (!pg.ok) throw new Error(`baixa de preparo: ${j(pg)}`);
      return eid;
    };
    const paga1 = await contaPagaEm(hojeStr, diaDoMesPassado);
    const paga2 = await contaPagaEm(hojeStr, hojeStr);
    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "financeiro", closed_at: new Date(), snapshot: {} } });
    const rc1 = await Cc.reclassificarLancamentoAction(db, dono, paga1, { cost_center_id: novoCentro.data.id });
    check("despesa vencendo no mês aberto, mas paga num mês de financeiro fechado: PERIODO_FECHADO em cost_center_id", fechada(rc1, "cost_center_id"), j(rc1));
    check("e o centro do lançamento não mudou", (await P.financialEntry.findFirst({ where: { id: paga1 } })).emporio_cost_center_id === despesa);
    const rc2 = await Cc.reclassificarLancamentoAction(db, dono, paga2, { cost_center_id: novoCentro.data.id });
    check("a mesma despesa paga num mês aberto passa", rc2.ok, j(rc2));

    console.log("\nC150: o retrato nasce DEPOIS de o fechamento estar gravado");
    const mesRetrato = M.textoDoMes(M.somarMeses(atual, -2));
    const diaRetrato = `${mesRetrato}-10`;
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "RETRATO M192" } });
    const lb = await Cat.criarEstabelecimentoAction(db, dono, { name: `Loja B ${stamp}`, company_id: empB.id } as Dado);
    if (!lb.ok) throw new Error(`loja B: ${j(lb)}`);
    await P.establishment.update({ where: { id: lb.data.id }, data: { area_m2: 100 } });
    const contaAvulsaB = (valor: number, dia: string) =>
      Dp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        establishment_id: lb.data.id, description: `Retrato M192 ${(seq += 1)}`, amount: valor, due_date: diaUtc(dia), status: "pending", cost_center_id: despesa,
      } as Dado);
    const antesDoFechamento = await contaAvulsaB(777.77, diaRetrato);
    if (!antesDoFechamento.ok) throw new Error(`escrita de preparo: ${j(antesDoFechamento)}`);
    const vigentesB = () => P.emporioPeriodClose.count({ where: { tenant_id: t.id, company_id: empB.id, month: mesRetrato, kind: "economico", reopened_at: null } }) as Promise<number>;

    // O retrato lê o centro "a classificar" do banco: é por aí que a prova entra no meio do cálculo, sem mudar assinatura.
    const noMeioDoRetrato = (gancho: () => Promise<void>) =>
      new Proxy(db, {
        get(alvo, prop) {
          if (prop === "emporioCostCenter") {
            return new Proxy(alvo.emporioCostCenter, {
              get(m, nome) {
                if (nome === "findFirst") {
                  return async (...args: unknown[]) => {
                    await gancho();
                    return m.findFirst(...args);
                  };
                }
                const v = m[nome];
                return typeof v === "function" ? v.bind(m) : v;
              },
            });
          }
          const v = alvo[prop];
          return typeof v === "function" ? v.bind(alvo) : v;
        },
      }) as Dado;

    let vigentesNoMeio = -1;
    let escritaNoMeio: Dado = null;
    const Fe = await import("@/lib/actions/emporio-fechamentos");
    const chaveDoRetrato = chave("fecha");
    let repeticaoNoMeio: Dado = null;
    let repeticaoSemChaveNoMeio: Dado = null;
    const dbComEscritaNoMeio = noMeioDoRetrato(async () => {
      vigentesNoMeio = await vigentesB();
      escritaNoMeio = await contaAvulsaB(555.55, diaRetrato);
      repeticaoNoMeio = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empB.id, month: mesRetrato, operation_key: chaveDoRetrato });
      repeticaoSemChaveNoMeio = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empB.id, month: mesRetrato });
    });
    const fechou = await Fe.fecharMesEconomicoAction(dbComEscritaNoMeio, dono, { company_id: empB.id, month: mesRetrato, operation_key: chaveDoRetrato });
    check(
      "repetir a chave DURANTE o cálculo do retrato: 409 CONFLICT 'em andamento' (não 'fechado')",
      repeticaoNoMeio?.ok === false && repeticaoNoMeio.code === "CONFLICT" && repeticaoNoMeio.status === 409 && /em andamento/.test(repeticaoNoMeio.message),
      j(repeticaoNoMeio),
    );
    check(
      "repetir SEM chave durante o retrato: 409 CONFLICT 'em andamento' (não JA_FECHADO)",
      repeticaoSemChaveNoMeio?.ok === false && repeticaoSemChaveNoMeio.code === "CONFLICT" && repeticaoSemChaveNoMeio.status === 409 && /em andamento/.test(repeticaoSemChaveNoMeio.message),
      j(repeticaoSemChaveNoMeio),
    );
    check("o fechamento passou", fechou.ok, j(fechou));
    check("quando o retrato começou, o fechamento já estava gravado", vigentesNoMeio === 1, String(vigentesNoMeio));
    check("a escrita gravada DURANTE o cálculo do retrato é recusada: PERIODO_FECHADO em due_date", fechada(escritaNoMeio, "due_date") || fechada(escritaNoMeio, "due_dates"), j(escritaNoMeio));
    const linhaFechada = (await P.emporioPeriodClose.findFirst({ where: { tenant_id: t.id, company_id: empB.id, month: mesRetrato, kind: "economico", reopened_at: null } })) as Dado;
    const pend = linhaFechada?.snapshot?.pendencias?.a_classificar;
    check("o retrato traz a escrita de ANTES do fechamento (e só ela)", pend?.count === 1 && Math.abs(pend?.total - 777.77) < 0.005, j(pend));
    check("o retrato gravado é o completo (formato 1) e guarda a chave de operação", linhaFechada?.snapshot?.formato === 1 && typeof linhaFechada?.snapshot?.operation_key === "string", j(Object.keys(linhaFechada?.snapshot ?? {})));
    const repetido = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empB.id, month: mesRetrato, operation_key: linhaFechada?.snapshot?.operation_key });
    check("repetir a mesma chave devolve o fechamento gravado (replayed)", repetido.ok && repetido.data.replayed === true && repetido.data.id === linhaFechada?.id, j(repetido));

    console.log("\nC150: o cálculo do retrato falha: o fechamento é desfeito");
    const mesFalha = M.textoDoMes(M.somarMeses(atual, -3));
    const chaveFalha = chave("falha");
    const dbQueFalha = noMeioDoRetrato(async () => {
      throw new Error("retrato forçado a falhar");
    });
    let lancou: unknown = null;
    try {
      await Fe.fecharMesEconomicoAction(dbQueFalha, dono, { company_id: empB.id, month: mesFalha, operation_key: chaveFalha });
    } catch (e) {
      lancou = e;
    }
    check("a falha do retrato volta a quem fechou", lancou instanceof Error && /forçado/.test(lancou.message), String(lancou));
    const linhasFalha = (await P.emporioPeriodClose.findMany({ where: { tenant_id: t.id, company_id: empB.id, month: mesFalha, kind: "economico" } })) as Dado[];
    check("nenhum fechamento vigente ficou", linhasFalha.every((x) => x.reopened_at !== null));
    check("o desfeito está registrado: reaberto com o motivo 'retrato falhou'", linhasFalha.length === 1 && linhasFalha[0].reopen_reason === "retrato falhou", j(linhasFalha.map((x) => x.reopen_reason)));
    const novaTentativa = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empB.id, month: mesFalha, operation_key: chaveFalha });
    check("repetir a mesma chave depois da falha fecha o mês (a chave não ficou presa à linha desfeita)", novaTentativa.ok && novaTentativa.data.replayed === false, j(novaTentativa));

    console.log("\nC150: o retrato falha E o desfazer também falha");
    const mesDuplaFalha = M.textoDoMes(M.somarMeses(atual, -4));
    let transacaoQuebrada = false;
    const dbDuplaFalha = new Proxy(
      noMeioDoRetrato(async () => {
        transacaoQuebrada = true;
        throw new Error("retrato forçado a falhar");
      }),
      {
        get(alvo, prop) {
          if (prop === "$transaction" && transacaoQuebrada) {
            return async () => {
              throw new Error("transação forçada a falhar");
            };
          }
          const v = alvo[prop];
          return typeof v === "function" ? v.bind(alvo) : v;
        },
      },
    ) as Dado;
    const dupla: Dado = await Fe.fecharMesEconomicoAction(dbDuplaFalha, dono, { company_id: empB.id, month: mesDuplaFalha });
    check(
      "a recusa diz que o fechamento não pôde ser desfeito: 500 RETRATO_FALHOU",
      dupla?.ok === false && dupla.code === "RETRATO_FALHOU" && dupla.status === 500 && /não pôde ser desfeito/.test(dupla.message),
      j(dupla),
    );
    const linhaDupla = (await P.emporioPeriodClose.findFirst({ where: { tenant_id: t.id, company_id: empB.id, month: mesDuplaFalha, kind: "economico" } })) as Dado;
    check("e a linha segue vigente com o retrato pendente (o mês está protegido até alguém reabrir)", linhaDupla?.reopened_at === null && linhaDupla?.snapshot?.retrato_pendente === true, j(linhaDupla));

    console.log("\nC150: retrato pendente abandonado (o processo morreu) não prende o mês");
    const mesAbandonado = M.textoDoMes(M.somarMeses(atual, -5));
    const chaveAbandonada = chave("abandonada");
    const pendenteVelha = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empB.id, month: mesAbandonado, kind: "economico", closed_at: new Date(Date.now() - 5 * 60_000), snapshot: { retrato_pendente: true, operation_key: chaveAbandonada } },
    });
    const refeito: Dado = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empB.id, month: mesAbandonado, operation_key: chaveAbandonada });
    check("fechar de novo com a chave, com a pendente de 5 minutos atrás: ok, fechamento novo", refeito.ok && refeito.data.replayed === false && refeito.data.id !== pendenteVelha.id, j(refeito));
    const velhaDepois = (await P.emporioPeriodClose.findFirst({ where: { id: pendenteVelha.id } })) as Dado;
    check("a linha velha ficou reaberta com o motivo 'o retrato não terminou'", velhaDepois?.reopened_at !== null && velhaDepois?.reopen_reason === "o retrato não terminou", j(velhaDepois));
    const novaLinha = (await P.emporioPeriodClose.findFirst({ where: { tenant_id: t.id, company_id: empB.id, month: mesAbandonado, kind: "economico", reopened_at: null } })) as Dado;
    check("e o retrato da linha nova está completo", novaLinha?.snapshot?.formato === 1 && !novaLinha?.snapshot?.retrato_pendente, j(Object.keys(novaLinha?.snapshot ?? {})));

    const mesAbandonado2 = M.textoDoMes(M.somarMeses(atual, -6));
    const pendenteVelha2 = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empB.id, month: mesAbandonado2, kind: "economico", closed_at: new Date(Date.now() - 5 * 60_000), snapshot: { retrato_pendente: true } },
    });
    const refeito2: Dado = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empB.id, month: mesAbandonado2 });
    check("o mesmo SEM chave: ok, e a linha velha fica reaberta", refeito2.ok && refeito2.data.id !== pendenteVelha2.id && (await P.emporioPeriodClose.findFirst({ where: { id: pendenteVelha2.id } }))?.reopen_reason === "o retrato não terminou", j(refeito2));

    const mesRecente = M.textoDoMes(M.somarMeses(atual, -7));
    const pendenteNova = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empB.id, month: mesRecente, kind: "economico", closed_at: new Date(), snapshot: { retrato_pendente: true } },
    });
    const inicio = Date.now();
    const recente: Dado = await Fe.fecharMesEconomicoAction(db, dono, { company_id: empB.id, month: mesRecente });
    check("pendente de agora: espera até 3 s e responde 409 'em andamento'", recente?.ok === false && recente.status === 409 && /em andamento/.test(recente.message) && Date.now() - inicio >= 2500, `${j(recente)} ${Date.now() - inicio}ms`);
    check("e a linha recente segue vigente", (await P.emporioPeriodClose.findFirst({ where: { id: pendenteNova.id } }))?.reopened_at === null);

  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M192 (Módulo 39, Empório): a guarda da receita passou." : `\n❌ M192 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
