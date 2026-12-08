import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M175: Módulo 39 (Empório), Documento Mestre, Entrega 6a, Task 4: a guarda do período nas escritas de pagar, estornos,
 * encontro de contas, entre empresas, lançamento direto, lote, previsão e aprovações (C107, C108), e o efeito
 * ECONÔMICO das despesas (o `due_date` antigo e o novo).
 * Roda: `npm run test:m175`
 *
 * Fecha o financeiro do mês passado (pelo relógio, nunca um mês fixo) da empresa A e prova, caminho por caminho, que a
 * escrita com data nesse mês recusa PERIODO_FECHADO no campo da data sem gravar nada, que a mesma escrita com a data de
 * hoje passa, e que o estorno de uma baixa do mês fechado passa e grava no mês aberto. Depois fecha o ECONÔMICO do mês
 * passado e prova adiar, corrigir, cancelar, criar e a despesa fixa. As suítes antigas provam o resto: sem fechamento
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

console.log("🔒 M175: Módulo 39 (Empório), Entrega 6a: guarda do período nas escritas de pagar, estorno, encontro e lançamento direto\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m175-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string) => new Date(`${dia}T15:00:00.000Z`);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

/** A recusa da guarda: 409 PERIODO_FECHADO no campo dado. */
const fechada = (r: Dado, field: string) => r?.ok === false && r.code === "PERIODO_FECHADO" && r.status === 409 && r.field === field;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Ld = await import("@/lib/actions/emporio-lancamento-direto");
  const Es = await import("@/lib/actions/emporio-estornos");
  const Enc = await import("@/lib/actions/emporio-encontro");
  const Ee = await import("@/lib/actions/emporio-entre-empresas");
  const Ap = await import("@/lib/actions/emporio-aprovacoes");
  const Lote = await import("@/lib/actions/emporio-lote");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    // ------------------------------------------------------------------ o mundo
    const atual = M.mesAtualEmBrasilia();
    const mesAtualTxt = M.textoDoMes(atual);
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDoMesPassado = `${mesPassado}-${String(ultimoDia).padStart(2, "0")}`;
    const instanteDoMesPassado = meioDia(diaDoMesPassado);

    const t = await prisma.tenant.create({
      data: { name: `M175 ${stamp}`, document: `M175${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empA = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "AGROMAX M175" } });
    const empB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M175" } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M175 own", email: `m175-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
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
    const lojaB = await mkLoja("Loja B", empB.id);
    const mkConta = async (nome: string, empresa: string) => {
      const c = await Cx.criarContaAction(db, dono, { name: `${nome} ${stamp}`, company_id: empresa });
      if (!c.ok) throw new Error(`conta ${nome}: ${j(c)}`);
      return c.data.id as string;
    };
    const contaA = await mkConta("Conta A", empA.id);
    const contaB = await mkConta("Conta B", empB.id);
    for (const conta of [contaA, contaB]) {
      await P.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: conta, direction: "entrada", origin: "implantacao", amount: 100000, occurred_at: new Date(`${atual.ano - 1}-01-10T15:00:00.000Z`) } });
    }
    const gestorU = await prisma.user.create({
      data: { tenant_id: t.id, name: "M175 gest", email: `m175-gest-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] },
    });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorU.id, establishment_id: lojaA } });
    const gestor = { id: gestorU.id as string, role: "OPERADOR" as const };

    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    const avulsa = async (loja: string, vencimento: string, valor = 100, extra: Dado = {}) => {
      const r = await Dp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: extra.emporio_supplier_id ? undefined : "Fornecedor de teste",
        establishment_id: loja, description: `Conta M175 ${(seq += 1)}`, amount: valor, due_date: diaUtc(vencimento), status: "pending", cost_center_id: despesa, ...extra,
      } as Dado);
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const baixasDe = (entryId: string) => P.financialPayment.count({ where: { entry_id: entryId, amount: { gt: 0 } } }) as Promise<number>;
    const entrada = (id: string) => P.financialEntry.findFirst({ where: { id } }) as Promise<Dado>;
    const movsDe = (where: Dado) => P.cashMovement.count({ where: { tenant_id: t.id, ...where } }) as Promise<number>;
    const pagar = (ids: string[], extra: Dado = {}, ator: Dado = dono) =>
      Dp.pagarDespesasAction(db, ator, { entry_ids: ids, from: { bank_account_id: contaA }, ...extra } as Dado);

    const fechamentoA = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "financeiro", closed_at: new Date(), snapshot: {} },
    });
    const reabrirA = () => P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: new Date(), reopen_reason: "preparo do teste" } });
    const refecharA = () => P.emporioPeriodClose.update({ where: { id: fechamentoA.id }, data: { reopened_at: null, reopen_reason: null } });

    // ------------------------------------------------------------------ seção 1: pagar contas
    console.log("Seção 1: pagar contas (pagarDespesasAction) e criar conta avulsa já paga");
    const p1 = await avulsa(lojaA, hojeStr);
    const r1 = await pagar([p1], { paid_at: instanteDoMesPassado });
    check("pagar conta com paid_at no mês fechado: PERIODO_FECHADO em paid_at", fechada(r1, "paid_at"), j(r1));
    check("e não gravou baixa, liquidação nem movimento", (await baixasDe(p1)) === 0 && (await movsDe({ origin: "pagamento_despesa", bank_account_id: contaA })) === 0 && (await P.emporioSettlement.count({ where: { tenant_id: t.id } })) === 0);
    const r1b = await pagar([p1]);
    check("o mesmo pagamento com a data de hoje passa", r1b.ok && (await baixasDe(p1)) === 1, j(r1b));

    const velha = await avulsa(lojaA, diaDoMesPassado);
    const r1c = await pagar([velha]);
    check("liquidar hoje um título vencido no mês fechado passa: o efeito é a data da baixa, não o vencimento", r1c.ok && (await baixasDe(velha)) === 1, j(r1c));

    const p2 = await avulsa(lojaB, hojeStr);
    const r2 = await pagar([p2], { paid_at: instanteDoMesPassado, from: { bank_account_id: contaB } });
    check("empresa B (mês aberto) paga com a data do mês passado: passa", r2.ok && (await baixasDe(p2)) === 1, j(r2));

    const entradasAntes = await P.financialEntry.count({ where: { tenant_id: t.id } });
    const av1 = await Dp.criarContaAvulsaAction(db, dono, {
      emporio_other_name: "Fornecedor de teste",
      establishment_id: lojaA, description: "Já nasce paga", amount: 50, due_date: diaUtc(hojeStr), status: "paid", paid_at: instanteDoMesPassado,
      from: { bank_account_id: contaA }, cost_center_id: despesa,
    } as Dado);
    check("criar avulsa já paga com paid_at no mês fechado: PERIODO_FECHADO em paid_at", fechada(av1, "paid_at"), j(av1));
    check("e a conta avulsa nem chegou a nascer", (await P.financialEntry.count({ where: { tenant_id: t.id } })) === entradasAntes);
    const av2 = await Dp.criarContaAvulsaAction(db, dono, {
      emporio_other_name: "Fornecedor de teste",
      establishment_id: lojaA, description: "Já nasce paga hoje", amount: 50, due_date: diaUtc(hojeStr), status: "paid", paid_at: new Date(),
      from: { bank_account_id: contaA }, cost_center_id: despesa,
    } as Dado);
    check("a mesma avulsa já paga, com a data de hoje, passa", av2.ok, j(av2));

    // ------------------------------------------------------------------ seção 2: lote
    console.log("\nSeção 2: liquidar em lote (kind pagar)");
    const l1 = await avulsa(lojaA, hojeStr);
    const lt1 = await Lote.liquidarEmLoteAction(db, dono, { kind: "pagar", entry_ids: [l1], from: { bank_account_id: contaA }, paid_at: instanteDoMesPassado } as Dado);
    check("lote (pagar) com paid_at no mês fechado: PERIODO_FECHADO em paid_at", fechada(lt1, "paid_at"), j(lt1));
    check("e não gravou baixa", (await baixasDe(l1)) === 0);
    const lt2 = await Lote.liquidarEmLoteAction(db, dono, { kind: "pagar", entry_ids: [l1], from: { bank_account_id: contaA } } as Dado);
    check("o mesmo lote com a data de hoje passa", lt2.ok && (await baixasDe(l1)) === 1, j(lt2));

    // ------------------------------------------------------------------ seção 3: lançamento direto
    console.log("\nSeção 3: lançamento direto");
    const ld = (nature: "entrada" | "saida", extra: Dado = {}) =>
      Ld.lancarDiretoAction(db, dono, {
        operation_key: chave("ld"), nature, establishment_id: lojaA, occurred_on: hojeStr, amount: 10, description: `Direto ${(seq += 1)}`,
        cost_center_id: nature === "entrada" ? receita : despesa, ...(nature === "saida" ? { other_name: "Fornecedor de teste" } : {}), place: { bank_account_id: contaA }, ...extra,
      } as Dado);
    const diretos = () => P.financialEntry.count({ where: { tenant_id: t.id, emporio_direct: true } }) as Promise<number>;
    const d0 = await diretos();
    const ld1 = await ld("saida", { occurred_on: diaDoMesPassado });
    check("lançamento direto (saída) com occurred_on no mês fechado: PERIODO_FECHADO em occurred_on", fechada(ld1, "occurred_on"), j(ld1));
    const ld2 = await ld("entrada", { occurred_on: diaDoMesPassado });
    check("lançamento direto (entrada) com occurred_on no mês fechado: PERIODO_FECHADO em occurred_on", fechada(ld2, "occurred_on"), j(ld2));
    check("e nenhum lançamento nasceu", (await diretos()) === d0);
    const ld3 = await ld("saida");
    check("a saída direta com a data de hoje passa", ld3.ok, j(ld3));
    const ld4 = await ld("entrada");
    check("a entrada direta com a data de hoje passa", ld4.ok, j(ld4));
    const ld5 = await ld("saida", { establishment_id: lojaB, place: { bank_account_id: contaB }, occurred_on: diaDoMesPassado });
    check("empresa B lança saída direta com a data do mês passado: passa", ld5.ok, j(ld5));

    // ------------------------------------------------------------------ seção 4: estorno
    console.log("\nSeção 4: estornar uma baixa de mês fechado (§6.7)");
    await reabrirA();
    const eNov = await avulsa(lojaA, diaDoMesPassado, 100, { status: "paid", paid_at: instanteDoMesPassado, from: { bank_account_id: contaA } });
    const eNov2 = await avulsa(lojaA, diaDoMesPassado, 100, { status: "paid", paid_at: instanteDoMesPassado, from: { bank_account_id: contaA } });
    const dirNov = await ld("saida", { occurred_on: diaDoMesPassado, amount: 20 });
    check("com o mês reaberto, as baixas e o lançamento direto de novembro nascem", dirNov.ok, j(dirNov));
    await refecharA();
    const baixaNov = (await P.financialPayment.findFirst({ where: { entry_id: eNov, amount: { gt: 0 } } })) as Dado;
    const baixaNov2 = (await P.financialPayment.findFirst({ where: { entry_id: eNov2, amount: { gt: 0 } } })) as Dado;
    const es1 = await Es.estornarBaixaAction(db, dono, baixaNov.id, { reason: "Estorno de baixa de mês fechado", operation_key: chave("es") });
    check("estornar a baixa de novembro com novembro fechado passa", es1.ok, j(es1));
    const estorno = (await P.financialPayment.findFirst({ where: { reverses_payment_id: baixaNov.id } })) as Dado;
    const primeiroDoMes = diaUtc(`${mesAtualTxt}-01`);
    check("e o estorno ficou no mês aberto (paid_at do estorno em dezembro, o mês corrente)", !!estorno && estorno.paid_at.getTime() >= primeiroDoMes.getTime(), j(estorno));
    const baixaDepois = (await P.financialPayment.findFirst({ where: { id: baixaNov.id } })) as Dado;
    check("a baixa original de novembro não foi tocada (mesmo paid_at)", baixaDepois.paid_at.getTime() === baixaNov.paid_at.getTime());
    const movEstorno = (await P.cashMovement.findFirst({ where: { financial_payment_id: estorno?.id } })) as Dado;
    check("o movimento inverso também grava no mês aberto", !!movEstorno && movEstorno.occurred_at.getTime() >= primeiroDoMes.getTime());
    const es2 = await Es.estornarBaixaAction(db, dono, baixaNov2.id, { reason: "Com data de novembro", operation_key: chave("es2"), occurred_on: diaDoMesPassado });
    check("estornar com occurred_on no mês fechado: PERIODO_FECHADO em occurred_on", fechada(es2, "occurred_on"), j(es2));
    check("e a baixa segue sem estorno", (await P.financialPayment.count({ where: { reverses_payment_id: baixaNov2.id } })) === 0);
    const liqNov = (await P.financialPayment.findFirst({ where: { id: baixaNov2.id } })) as Dado;
    const es3 = await Es.estornarLiquidacaoAction(db, dono, liqNov.settlement_id, { reason: "Liquidação de novembro", operation_key: chave("es3") });
    check("estornar a liquidação de novembro (data de hoje) passa", es3.ok, j(es3));

    // ------------------------------------------------------------------ seção 5: encontro de contas
    console.log("\nSeção 5: encontro de contas");
    const cli = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M175 Ana", phone: "(65) 99999-1234", document: "123.456.789-09" } });
    const forn = await P.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "M175 Ana ME", document: "12345678909" } });
    const receber = async (loja: string, valor: number) => {
      const r = await Rc.criarContaAReceberAction(db, dono, {
        establishment_id: loja, cost_center_id: receita, description: "Título M175", amount: valor, issued_on: diaUtc(hojeStr),
        parcelas: [{ amount: valor, due_date: diaUtc(hojeStr) }], customer_id: cli.id,
      } as Dado);
      if (!r.ok) throw new Error(`título: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const tReceber = await receber(lojaA, 100);
    const tPagar = await avulsa(lojaA, hojeStr, 100, { emporio_supplier_id: forn.id });
    const compensar = (extra: Dado = {}) =>
      Enc.compensarClienteFornecedorAction(db, dono, {
        operation_key: chave("enc"), company_id: empA.id, customer_id: cli.id, supplier_id: forn.id,
        receivables: [{ entry_id: tReceber, amount: 100 }], payables: [{ entry_id: tPagar, amount: 100 }], ...extra,
      });
    const en1 = await compensar({ occurred_on: diaDoMesPassado });
    check("encontro de contas com occurred_on no mês fechado: PERIODO_FECHADO em occurred_on", fechada(en1, "occurred_on"), j(en1));
    check("e não gravou encontro nem baixa", (await P.emporioOffset.count({ where: { tenant_id: t.id } })) === 0 && (await baixasDe(tReceber)) === 0 && (await baixasDe(tPagar)) === 0);
    const en2 = await compensar();
    check("o mesmo encontro com a data de hoje passa", en2.ok && (await baixasDe(tReceber)) === 1, j(en2));
    const en3 = en2.ok ? await Enc.estornarEncontroAction(db, dono, (en2.data as Dado).offset_id, { operation_key: chave("een"), reason: "Estorno do encontro" }) : en2;
    check("estornar o encontro (estornos de hoje) passa", en3.ok, j(en3));

    // ------------------------------------------------------------------ seção 6: entre empresas
    console.log("\nSeção 6: entre empresas (transferir, devolver, estornar)");
    const emp = await Ee.transferirEntreEmpresasAction(db, dono, {
      operation_key: chave("emp"), from_bank_account_id: contaA, to_bank_account_id: contaB, amount: 200, obrigacao_de_devolver: true,
      parcelas: [{ due_date: hojeStr, amount: 200 }],
    });
    check("transferir entre empresas (sempre de hoje) passa com o mês fechado", emp.ok, j(emp));
    const aPagarB = emp.ok ? (emp.data.payable_ids[0] as string) : "";
    const dev = (extra: Dado = {}) =>
      Ee.devolverEntreEmpresasAction(db, dono, {
        operation_key: chave("dev"), payable_entry_id: aPagarB, amount: 50, from_bank_account_id: contaB, to_bank_account_id: contaA, ...extra,
      });
    const dv1 = await dev({ occurred_on: diaDoMesPassado });
    check("devolução entre empresas com occurred_on no mês fechado: PERIODO_FECHADO em occurred_on", fechada(dv1, "occurred_on"), j(dv1));
    check("e não gravou baixa nenhuma no título a pagar", (await baixasDe(aPagarB)) === 0);
    const dv2 = await dev();
    check("a mesma devolução com a data de hoje passa", dv2.ok && (await baixasDe(aPagarB)) === 1, j(dv2));
    const dv3 = dv2.ok ? await Ee.estornarDevolucaoEntreEmpresasAction(db, dono, (dv2.data as Dado).transfer_id, { operation_key: chave("edv"), reason: "Estorno da devolução" }) : dv2;
    check("estornar a devolução (estornos de hoje) passa", dv3.ok, j(dv3));
    const et = emp.ok ? await Ee.estornarTransferenciaEntreEmpresasAction(db, dono, (emp.data as Dado).transfer_id, { operation_key: chave("etr"), reason: "Estorno do empréstimo" }) : emp;
    check("estornar a transferência entre empresas (de hoje) passa", et.ok, j(et));

    // ------------------------------------------------------------------ seção 7: aprovação
    console.log("\nSeção 7: pedido de pagamento aprovado");
    await P.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: 50 } });
    const ap1 = await avulsa(lojaA, diaDoMesPassado, 60);
    const pedido = await pagar([ap1], {}, gestor);
    check("o Gestor acima do teto gera um pedido de pagamento (nada pago ainda)", pedido.ok && pedido.data.waiting_approval === true && (await baixasDe(ap1)) === 0, j(pedido));
    if (pedido.ok && pedido.data.waiting_approval) {
      const aprovado = await Ap.aprovarPedidoDePagamentoAction(db, dono, pedido.data.request.id);
      check("aprovar o pedido de uma conta vencida em novembro executa com a data de hoje e passa", aprovado.ok && (await baixasDe(ap1)) === 1, j(aprovado));
      const baixaAp = (await P.financialPayment.findFirst({ where: { entry_id: ap1, amount: { gt: 0 } } })) as Dado;
      check("e a baixa do pedido caiu no mês aberto", !!baixaAp && baixaAp.paid_at.getTime() >= primeiroDoMes.getTime());
    }
    const ap2 = await avulsa(lojaA, hojeStr, 60);
    const pedido2 = await pagar([ap2], {}, gestor);
    if (pedido2.ok && pedido2.data.waiting_approval) {
      const recusado = await Ap.recusarPedidoDePagamentoAction(db, dono, pedido2.data.request.id, { reason: "Não agora" });
      check("recusar um pedido não precisa de data e passa", recusado.ok, j(recusado));
    } else check("o segundo pedido de pagamento nasceu", false, j(pedido2));
    await P.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: null } });

    // ------------------------------------------------------------------ seção 8: previsão
    console.log("\nSeção 8: previsão de liquidação");
    const pv = await avulsa(lojaA, diaDoMesPassado, 100);
    const { preverLiquidacaoAction } = await import("@/lib/actions/emporio-previsao");
    const pv1 = await preverLiquidacaoAction(db, dono, { entry_id: pv, expected_on: diaUtc(hojeStr), reason: "Vai pagar hoje" });
    check("prever a liquidação de um título vencido em mês fechado passa (só move o fluxo projetado)", pv1.ok, j(pv1));

    // ------------------------------------------------------------------ seção 9: o econômico
    console.log("\nSeção 9: o resultado (econômico) fechado: adiar, corrigir, cancelar, criar e a despesa fixa");
    const eVencida = await avulsa(lojaA, diaDoMesPassado, 100);
    const eDezembro = await avulsa(lojaA, hojeStr, 100);
    const eCorrigir = await avulsa(lojaA, diaDoMesPassado, 100);
    const eCancelar = await avulsa(lojaA, diaDoMesPassado, 100);
    const eDeB = await avulsa(lojaB, diaDoMesPassado, 100);
    const dirNovId = dirNov.ok ? (dirNov.data as Dado).entry_id : "";
    // Correção 1 (item 3): uma despesa fixa que começa no mês passado, com uma mudança de valor registrada, ainda sem
    // aplicar. Nasce antes de o resultado fechar (depois, criar uma fixa em novembro recusa).
    const fixaVig = await Dp.criarDespesaFixaAction(db, dono, {
      other_name: "Fornecedor de teste",
      name: `Aluguel vigente M175 ${(seq += 1)}`, amount: 100, due_day: 10, split_kind: "valor", splits: [{ establishment_id: lojaA, value: 100 }],
      starts_on: diaUtc(`${mesPassado}-01`), cost_center_id: despesa,
    } as Dado);
    const fixaVigId = fixaVig.ok ? ((fixaVig.data as Dado).id as string) : "";
    const mv = await Dp.mudarValorDaDespesaFixaAction(db, dono, fixaVigId, { amount: 150, effective_from: `${mesPassado}-01`, reason: "Reajuste M175" });
    check("a despesa fixa de novembro e a mudança de valor nascem antes do fechamento do resultado", fixaVig.ok && mv.ok, j({ fixaVig, mv }));
    const ocNov = (await P.fixedExpenseOccurrence.findFirst({ where: { template_id: fixaVigId, period: diaUtc(`${mesPassado}-01`) } })) as Dado;
    const ocAtual = (await P.fixedExpenseOccurrence.findFirst({ where: { template_id: fixaVigId, period: diaUtc(`${mesAtualTxt}-01`) } })) as Dado;
    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empA.id, month: mesPassado, kind: "economico", closed_at: new Date(), snapshot: {} } });

    const ad1 = await Dp.adiarVencimentoContaAction(db, dono, { entry_id: eVencida, due_date: diaUtc(hojeStr) });
    check("adiar uma conta vencida em mês de resultado fechado: PERIODO_FECHADO em due_date", fechada(ad1, "due_date"), j(ad1));
    check("e o vencimento não mudou", (await entrada(eVencida)).due_date.toISOString().slice(0, 10) === diaDoMesPassado);
    const ad2 = await Dp.adiarVencimentoContaAction(db, dono, { entry_id: eDezembro, due_date: diaUtc(diaDoMesPassado) });
    check("adiar uma conta do mês aberto PARA o mês fechado: PERIODO_FECHADO em due_date", fechada(ad2, "due_date"), j(ad2));
    check("e o vencimento seguiu em hoje", (await entrada(eDezembro)).due_date.toISOString().slice(0, 10) === hojeStr);
    const ad3 = await Dp.adiarVencimentoContaAction(db, dono, { entry_id: eDezembro, due_date: diaUtc(`${mesAtualTxt}-28`) });
    check("adiar dentro do mês aberto passa", ad3.ok && (await entrada(eDezembro)).due_date.toISOString().slice(0, 10) === `${mesAtualTxt}-28`, j(ad3));
    const ad4 = await Dp.adiarVencimentoContaAction(db, dono, { entry_id: eDeB, due_date: diaUtc(hojeStr) });
    check("empresa B (resultado aberto) adia a conta vencida em novembro: passa", ad4.ok, j(ad4));

    const co1 = await Dp.corrigirDespesaAction(db, dono, eCorrigir, { amount: 150 });
    check("corrigir o valor de uma despesa de mês de resultado fechado: PERIODO_FECHADO em amount", fechada(co1, "amount"), j(co1));
    check("e o valor não mudou", Number((await entrada(eCorrigir)).amount) === 100);
    const ca1 = await Dp.cancelarContaAction(db, dono, { entry_id: eCancelar, reason: "Teste" });
    check("cancelar uma despesa de mês de resultado fechado: PERIODO_FECHADO em entry_id", fechada(ca1, "entry_id"), j(ca1));
    check("e a conta segue pendente", (await entrada(eCancelar)).status === "pending");

    const nAntes = await P.financialEntry.count({ where: { tenant_id: t.id } });
    const nova1 = await Dp.criarContaAvulsaAction(db, dono, {
      emporio_other_name: "Fornecedor de teste",
      establishment_id: lojaA, description: "Despesa no mês fechado", amount: 30, due_date: diaUtc(diaDoMesPassado), status: "pending", cost_center_id: despesa,
    } as Dado);
    check("criar avulsa com due_date em mês de resultado fechado: PERIODO_FECHADO em due_date", fechada(nova1, "due_date"), j(nova1));
    check("e a conta não nasceu", (await P.financialEntry.count({ where: { tenant_id: t.id } })) === nAntes);
    const nova2 = await Dp.criarContaAvulsaAction(db, dono, {
      emporio_other_name: "Fornecedor de teste",
      establishment_id: lojaA, description: "Despesa no mês aberto", amount: 30, due_date: diaUtc(hojeStr), status: "pending", cost_center_id: despesa,
    } as Dado);
    check("criar avulsa com due_date no mês aberto passa", nova2.ok, j(nova2));

    const fixa = (inicio: string) =>
      Dp.criarDespesaFixaAction(db, dono, {
        other_name: "Fornecedor de teste",
        name: `Aluguel M175 ${(seq += 1)}`, amount: 100, due_day: 10, split_kind: "valor", splits: [{ establishment_id: lojaA, value: 100 }],
        starts_on: diaUtc(`${inicio}-01`), cost_center_id: despesa,
      } as Dado);
    const modelosAntes = await P.fixedExpenseTemplate.count({ where: { tenant_id: t.id } });
    const fx1 = await fixa(mesPassado);
    check("criar despesa fixa que começa em mês de resultado fechado: PERIODO_FECHADO em starts_on", fechada(fx1, "starts_on"), j(fx1));
    check("e o modelo não nasceu", (await P.fixedExpenseTemplate.count({ where: { tenant_id: t.id } })) === modelosAntes);
    const fx2 = await fixa(mesAtualTxt);
    check("criar despesa fixa a partir do mês aberto passa", fx2.ok, j(fx2));

    const esD = await Ld.estornarLancamentoDiretoAction(db, dono, { entry_id: dirNovId, reason: "Despesa direta de novembro", operation_key: chave("esd") });
    check("estornar o lançamento direto (saída) cuja despesa vence em mês de resultado fechado: PERIODO_FECHADO em entry_id", fechada(esD, "entry_id"), j(esD));
    check("e o lançamento segue de pé", (await entrada(dirNovId)).status !== "cancelled");

    const pEco = await pagar([eVencida]);
    check("com só o resultado fechado, pagar hoje a conta vencida em novembro passa (os tipos são independentes)", pEco.ok, j(pEco));

    // Correção 1, item 3: aplicar o valor vigente numa conta pendente de novembro, com o resultado de novembro fechado.
    const av = await Dp.aplicarValorVigenteAction(db, dono, fixaVigId, { occurrence_id: ocNov?.id });
    check("aplicar o valor vigente à conta pendente de novembro (resultado fechado): PERIODO_FECHADO em occurrence_id", fechada(av, "occurrence_id"), j(av));
    const contaNov = (await entrada(ocNov?.financial_entry_id)) as Dado;
    check("e o valor da conta de novembro não mudou", Number(contaNov.amount) === 100, j(contaNov));
    const avOk = await Dp.aplicarValorVigenteAction(db, dono, fixaVigId, { occurrence_id: ocAtual?.id });
    check("aplicar o valor vigente à conta do mês aberto passa", avOk.ok && Number((await entrada(ocAtual?.financial_entry_id)).amount) === 150, j(avOk));

    // ------------------------------------------------------------------ seção 10: encontro entre empresas e a empresa que não fechou
    console.log("\nSeção 10 (Correção 1): encontro entre empresas, devolução e encontro da empresa que não fechou");
    const emprestimo = async (de: string, para: string, valor: number) => {
      const r = await Ee.transferirEntreEmpresasAction(db, dono, {
        operation_key: chave("emp10"), from_bank_account_id: de, to_bank_account_id: para, amount: valor, obrigacao_de_devolver: true,
        parcelas: [{ due_date: hojeStr, amount: valor }],
      });
      if (!r.ok) throw new Error(`empréstimo: ${j(r)}`);
      return r.data;
    };
    const emp1 = await emprestimo(contaA, contaB, 200);
    const emp2 = await emprestimo(contaB, contaA, 200);
    const aReceberA = emp1.receivable_ids[0] as string;
    const aPagarA = emp2.payable_ids[0] as string;
    const compensarEE = (extra: Dado = {}) =>
      Enc.compensarEntreEmpresasAction(db, dono, {
        operation_key: chave("ee"), company_id: empA.id, counterparty_company_id: empB.id,
        receivables: [{ entry_id: aReceberA, amount: 100 }], payables: [{ entry_id: aPagarA, amount: 100 }], ...extra,
      });
    const offsets = () => P.emporioOffset.count({ where: { tenant_id: t.id, kind: "entre_empresas" } }) as Promise<number>;
    const o0 = await offsets();
    const ee1 = await compensarEE({ occurred_on: diaDoMesPassado });
    check("encontro entre empresas com o mês fechado só na A (a que pede): PERIODO_FECHADO em occurred_on", fechada(ee1, "occurred_on"), j(ee1));
    await reabrirA();
    const fechamentoB = await P.emporioPeriodClose.create({
      data: { tenant_id: t.id, company_id: empB.id, month: mesPassado, kind: "financeiro", closed_at: new Date(), snapshot: {} },
    });
    const ee2 = await compensarEE({ occurred_on: diaDoMesPassado });
    check("encontro entre empresas com o mês fechado só na B (a contraparte): PERIODO_FECHADO em occurred_on", fechada(ee2, "occurred_on"), j(ee2));
    await P.emporioPeriodClose.update({ where: { id: fechamentoB.id }, data: { reopened_at: new Date(), reopen_reason: "fim do caso" } });
    await refecharA();
    check("e nenhum encontro nem baixa foi gravado nos dois casos", (await offsets()) === o0 && (await baixasDe(aReceberA)) === 0 && (await baixasDe(aPagarA)) === 0);
    const ee3 = await compensarEE();
    check("o mesmo encontro com a data de hoje (mês aberto) passa", ee3.ok && (await baixasDe(aReceberA)) === 1, j(ee3));

    // A empresa B (e C) seguem livres com o mês fechado só na A.
    const cliB = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "M175 Bia", phone: "(65) 99999-1234", document: "987.654.321-00" } });
    const fornB = await P.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "M175 Bia ME", document: "98765432100" } });
    const recB = await Rc.criarContaAReceberAction(db, dono, {
      establishment_id: lojaB, cost_center_id: receita, description: "Título B M175", amount: 100, issued_on: diaUtc(hojeStr),
      parcelas: [{ amount: 100, due_date: diaUtc(hojeStr) }], customer_id: cliB.id,
    } as Dado);
    if (!recB.ok) throw new Error(`título B: ${j(recB)}`);
    const tRecB = recB.data.entries[0].id as string;
    const tPagB = await avulsa(lojaB, hojeStr, 100, { emporio_supplier_id: fornB.id });
    // A emissão de um título é o created_at: volta dois meses para a data de novembro não ser anterior a ela.
    for (const id of [tRecB, tPagB]) await P.financialEntry.update({ where: { id }, data: { created_at: meioDia(`${M.textoDoMes(M.somarMeses(atual, -2))}-10`) } });
    const encB = await Enc.compensarClienteFornecedorAction(db, dono, {
      operation_key: chave("encB"), company_id: empB.id, customer_id: cliB.id, supplier_id: fornB.id,
      receivables: [{ entry_id: tRecB, amount: 100 }], payables: [{ entry_id: tPagB, amount: 100 }], occurred_on: diaDoMesPassado,
    });
    check("empresa B (mês aberto) faz encontro com a data do mês passado, com o mês fechado só na A: passa", encB.ok && (await baixasDe(tRecB)) === 1, j(encB));

    const empC = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Terceira M175" } });
    const contaC = await mkConta("Conta C", empC.id);
    const emp3 = await emprestimo(contaB, contaC, 100);
    await P.cashTransfer.update({ where: { id: emp3.transfer_id }, data: { created_at: meioDia(`${M.textoDoMes(M.somarMeses(atual, -2))}-10`) } });
    const devBC = await Ee.devolverEntreEmpresasAction(db, dono, {
      operation_key: chave("devBC"), payable_entry_id: emp3.payable_ids[0] as string, amount: 50, from_bank_account_id: contaC, to_bank_account_id: contaB,
      occurred_on: diaDoMesPassado,
    });
    check("devolução entre B e C com a data do mês passado, com o mês fechado só na A: passa", devBC.ok && (await baixasDe(emp3.payable_ids[0] as string)) === 1, j(devBC));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M175 (Módulo 39, Empório): a guarda do período em pagar, estorno, encontro e lançamento direto passou." : `\n❌ M175 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
