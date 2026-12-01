import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M150: Módulo 39 (Empório), Documento Mestre, Entrega 3 (cheques), Tarefa 5: o repasse do cheque ao fornecedor e a
 * devolução do cheque repassado (RF-FIN-027, 028, C26, C27, R3).
 * Roda: `npm run test:m150`
 *
 * O que está sob prova passa pelas ROTAS (Request construído com token); as fixtures usam action e prisma.
 *
 * Seção 1: o teste D do documento (cheque do fiado repassado, sem crédito bancário) e a devolução do repassado.
 * Seção 2: cheque mais dinheiro na mesma conta; cheque com valor dito; recusa de pagar a mais e de cheque maior.
 * Seção 3: recusas do cheque (incompleto, outra empresa, fora da carteira) e do lote (R3). Nada é gravado.
 * Seção 4: o repassado sai da carteira e da projeção; a view traz fornecedor e data.
 * Seção 5: a devolução do repassado reabre a conta e a dívida sem movimento; o segundo pedido recusa.
 * Seção 6: o pedido de aprovação guarda os cheques, a aprovação revalida.
 * Seção 7: o estorno genérico da baixa paga com cheque repassado recusa CHECK_IN_PAYMENT.
 * Seção 8: cancelar e editar venda: reapresentado volta ao cliente, repassado recusa; devolução do repassado de venda.
 * Seção 9: a repetição da chave não repassa de novo, e outro cheque com a mesma chave é conflito.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M150: Módulo 39 (Empório), Entrega 3: repasse do cheque ao fornecedor\n");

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
const chave = (p: string) => `m150-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const emDias = (k: number) => new Date(new Date(`${hojeStr}T12:00:00Z`).getTime() + k * DIA).toISOString().slice(0, 10);
const CPF = "529.982.247-25";
const centav = (x: unknown) => Math.round(Number(x ?? 0) * 100);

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

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Rc = await import("@/lib/actions/emporio-receber");
  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { completarEmitenteDeTeste } = await import("./_emporio-cheque");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    aprovar: () => import("@/app/api/v1/emporio/finance/payment-requests/[id]/approve/route"),
    estornarLiq: () => import("@/app/api/v1/emporio/settlements/[id]/reverse/route"),
    estornarBaixa: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
    checks: () => import("@/app/api/v1/emporio/checks/route"),
    voltouDoFornecedor: () => import("@/app/api/v1/emporio/checks/[id]/supplier-return/route"),
    projection: () => import("@/app/api/v1/emporio/finance/projection/route"),
    sales: () => import("@/app/api/v1/emporio/sales/route"),
    cancel: () => import("@/app/api/v1/emporio/sales/[id]/cancel/route"),
    replace: () => import("@/app/api/v1/emporio/sales/[id]/replace/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M150 ${stamp}`, document: `M150${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M150" } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M150" } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M150", company_id: empresa1.id } });
    const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M150", company_id: empresa2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M150 ${suf}`, email: `m150-${suf}-${stamp}@teste.local`, password_hash: hash, ...extra } });
    const ownerRow = await mkU("own", { role: "OWNER" });
    const gestU = await mkU("gest", { role: "OPERADOR", emporio_role: "gestor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestU.id, establishment_id: loja.id } });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tokDe = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await tokDe(ownerRow);
    const tokGest = await tokDe(gestU);
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const limite = (v: number | null) => P.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: v } });
    const cat = await db.productCategory.create({ data: scoped({ name: `M150 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M150 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const contaR = await Cx.criarContaAction(db, ator, { name: `M150 B1 ${stamp}`, bank: "Banco B1", company_id: empresa1.id } as Dado);
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const B1 = contaR.data.id as string;
    await prisma.bankAccount.update({ where: { id: B1 }, data: { company_id: empresa1.id } });
    const saldoIni = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: B1, amount: 50000 });
    if (!saldoIni.ok) throw new Error(`saldo inicial: ${j(saldoIni)}`);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const reg = caixa.id as string;
    await abrirTurnoDeTeste(db, ator, loja.id);
    const centro = await centroDeDespesaDeTeste(db);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const fornecedor = await P.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: `M150 Casa do Adubo ${stamp}` } });
    const hoje = new Date(`${hojeStr}T00:00:00.000Z`);

    // ------------------------------------------------------------------ apoio
    const saldoConta = async (id: string) => (await Cx.saldosDasContas(db)).get(id) ?? 0;
    const statusDe = async (id: string) => (await prisma.financialEntry.findUnique({ where: { id } }))?.status;
    const doCheque = async (id: string): Promise<Dado> => (await P.emporioCheck.findUnique({ where: { id } })) ?? {};
    const baixasDe = (entryId: string): Promise<Dado[]> => P.financialPayment.findMany({ where: { entry_id: entryId }, orderBy: { created_at: "asc" } });
    const movimentosDeBaixas = (ids: string[]) => P.cashMovement.count({ where: { financial_payment_id: { in: ids } } });
    const totalDeMovimentos = () => P.cashMovement.count({ where: { tenant_id: t.id } });
    const cheque = (extra: Dado = {}) => ({
      number: `${(seq += 1)}`, bank: "Sicredi", agency: "0001", account: "12345-6", holder_name: "Emitente M150", holder_document: CPF, good_for: emDias(10), ...extra,
    });
    const pagarCom = (tk: string, corpo: Dado) => chamar(tk, R.pagar, "POST", "emporio/payables/pay", corpo);
    const pagar = (corpo: Dado) => pagarCom(tok, corpo);
    const aprovar = (pedidoId: string) => chamar(tok, R.aprovar, "POST", `emporio/finance/payment-requests/${pedidoId}/approve`, {}, pedidoId);
    const repassarVoltou = (id: string, corpo: Dado = { reason: "Sem fundos" }) =>
      chamar(tok, R.voltouDoFornecedor, "POST", `emporio/checks/${id}/supplier-return`, corpo, id);

    const despesa = async (valor: number, comFornecedor = true) => {
      const r = await criarContaAvulsaAction(db, ator, {
        cost_center_id: centro, establishment_id: loja.id, description: `M150 despesa ${(seq += 1)}`, amount: valor, due_date: new Date(), status: "pending",
        ...(comFornecedor ? { emporio_supplier_id: fornecedor.id } : { emporio_other_name: "Fulano" }),
      });
      if (!r.ok) throw new Error(`despesa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const novoCliente = async (rotulo: string) => (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M150 ${rotulo} ${stamp}` } })).id as string;
    /** Um cheque do fiado: o título do cliente quita com ele, e o cheque fica na carteira. */
    const fiadoComCheque = async (valor: number, extra: Dado = {}) => {
      const clienteId = await novoCliente(`c${(seq += 1)}`);
      const rt = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: loja.id, cost_center_id: receita, description: `Contrato ${(seq += 1)}`, amount: valor,
        issued_on: hoje, customer_id: clienteId, parcelas: [{ amount: valor, due_date: new Date(hoje.getTime() + 5 * DIA) }],
      } as Dado);
      if (!rt.ok) throw new Error(`titulo: ${j(rt)}`);
      const tituloId = rt.data.entries[0].id as string;
      const r = await chamar(tok, R.receber, "POST", "emporio/receivables/receive", {
        establishment_id: loja.id, operation_key: chave("fiado"), customer_id: clienteId, linhas: [{ method: "cheque", amount: valor, check: cheque(extra) }],
      });
      if (r.status !== 201) throw new Error(`fiado com cheque: ${r.status} ${j(r.corpo)}`);
      return { id: r.corpo.data.check_ids[0] as string, clienteId, tituloId };
    };
    /** Uma venda com cheque (preço 10 o quilo): o cheque nasce "A completar", e o emitente é completado direto. */
    const vendaComCheque = async (valor: number, extra: Dado = {}) => {
      const cli = await novoCliente(`v${(seq += 1)}`);
      const resp = await chamar(tok, R.sales, "POST", "emporio/sales", {
        operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: reg, customer_id: cli,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
        payments: [{ kind: "cheque", amount: valor, check: { number: `${(seq += 1)}`, bank: "Sicredi", holder_name: "Emitente M150", good_for: emDias(10), ...extra } }],
      });
      if (resp.status !== 201) throw new Error(`venda: ${resp.status} ${j(resp.corpo)}`);
      const c = await P.emporioCheck.findFirst({ where: { sale_id: resp.corpo.data.id } });
      await completarEmitenteDeTeste(P, c.id);
      return { saleId: resp.corpo.data.id as string, id: c.id as string };
    };

    // ------------------------------------------------------------------ seção 1
    console.log("1. teste D: o cheque do fiado repassado ao fornecedor, sem crédito bancário");
    const a = await fiadoComCheque(500);
    const dA = await despesa(500);
    const saldo0 = await saldoConta(B1);
    const movs0 = await totalDeMovimentos();
    const pA = await pagar({ entry_ids: [dA], check_ids: [a.id], from: { bank_account_id: B1 }, operation_key: chave("D") });
    check("teste_D_cheque_do_fiado_repassado_sem_credito_bancario: 201", pA.status === 201 && pA.corpo?.data?.waiting_approval === false, `${pA.status} ${j(pA.corpo)}`);
    const chA = await doCheque(a.id);
    check("o cheque está repassado, com o fornecedor, a data e a baixa", chA.status === "repassado" && chA.supplier_id === fornecedor.id &&
      chA.passed_at !== null && chA.passed_payment_id !== null, j(chA));
    check("a despesa ficou paga", (await statusDe(dA)) === "paid");
    const bxA = await baixasDe(dA);
    check("a baixa da despesa é do cheque, de 500, e é a passed_payment_id", bxA.length === 1 && bxA[0].method === "cheque" && centav(bxA[0].amount) === 50000 && bxA[0].id === chA.passed_payment_id, j(bxA));
    check("nenhum CashMovement nasceu (nem na baixa, nem na conta, nem na gaveta)", (await totalDeMovimentos()) === movs0 && (await movimentosDeBaixas(bxA.map((b) => b.id))) === 0);
    check("o saldo da conta bancária não mudou", (await saldoConta(B1)) === saldo0, `${saldo0} -> ${await saldoConta(B1)}`);
    check("a dívida do cliente segue quitada", (await statusDe(a.tituloId)) === "paid");
    const pg0 = (pA.corpo?.data?.payments ?? [])[0];
    check("a resposta traz a baixa do cheque (check_id, dinheiro zero) e total zero", pg0?.check_id === a.id && pg0?.cash_amount === 0 && pA.corpo?.data?.total === 0, j(pA.corpo?.data));
    check("o Histórico do cheque registra o repasse", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, target_id: a.id, action: "cheque.repassar" } })) === 1);

    const vA = await repassarVoltou(a.id, { reason: "Fornecedor devolveu" });
    check("devolução definitiva do repassado: 200", vA.status === 200 && vA.corpo?.data?.status === "devolvido", `${vA.status} ${j(vA.corpo)}`);
    check("restaura as obrigações: a despesa volta a aberta e o cliente deve de novo", (await statusDe(dA)) === "pending" && (await statusDe(a.tituloId)) === "pending");
    check("sem duplicar movimento: nenhum CashMovement novo, saldo igual", (await totalDeMovimentos()) === movs0 && (await saldoConta(B1)) === saldo0);
    const chA2 = await doCheque(a.id);
    check("o cheque guarda fornecedor e baixa para a auditoria, com motivo", chA2.status === "devolvido" && chA2.supplier_id === fornecedor.id &&
      chA2.passed_payment_id === chA.passed_payment_id && chA2.return_reason === "Fornecedor devolveu" && chA2.returned_at !== null, j(chA2));
    const bxA2 = await baixasDe(dA);
    check("a baixa do fornecedor foi estornada (negativa), não apagada", bxA2.length === 2 && bxA2[0].reversed_at !== null && centav(bxA2[1].amount) === -50000, j(bxA2));

    // ------------------------------------------------------------------ seção 2
    console.log("\n2. cheque mais dinheiro; valor dito; pagar a mais; cheque maior que a conta");
    const b = await fiadoComCheque(400);
    const dB = await despesa(1000);
    const saldoB0 = await saldoConta(B1);
    const pB = await pagar({ entry_ids: [dB], check_ids: [b.id], from: { bank_account_id: B1 } });
    check("repasse_mais_dinheiro_na_mesma_conta: 201", pB.status === 201, `${pB.status} ${j(pB.corpo)}`);
    check("a despesa quitou, e só os 600 saíram da conta", (await statusDe(dB)) === "paid" && saldoB0 - (await saldoConta(B1)) === 60000, `${saldoB0} -> ${await saldoConta(B1)}`);
    const bxB = await baixasDe(dB);
    const doCheqB = bxB.filter((x) => x.method === "cheque");
    check("duas baixas: 600 com movimento, 400 do cheque sem movimento", bxB.length === 2 && doCheqB.length === 1 && centav(doCheqB[0].amount) === 40000 &&
      (await movimentosDeBaixas([doCheqB[0].id])) === 0 && (await movimentosDeBaixas(bxB.filter((x) => x.method !== "cheque").map((x) => x.id))) === 1, j(bxB));
    check("a resposta: total de dinheiro 600, principal 1.000", pB.corpo?.data?.total === 600 && pB.corpo?.data?.principal_total === 1000, j(pB.corpo?.data));

    const c2 = await fiadoComCheque(400);
    const dC = await despesa(1000);
    const pC = await pagar({ entry_ids: [dC], check_ids: [c2.id], from: { bank_account_id: B1 }, valores: [{ entry_id: dC, amount: 300 }] });
    check("com valor dito o cheque se soma ao dinheiro: 201, a conta fica pendente com 300 em aberto", pC.status === 201 && (await statusDe(dC)) === "pending" &&
      pC.corpo?.data?.payments?.some((x: Dado) => x.balance === 300), `${pC.status} ${j(pC.corpo)}`);
    const c3 = await fiadoComCheque(400);
    const dD = await despesa(1000);
    const pD = await pagar({ entry_ids: [dD], check_ids: [c3.id], from: { bank_account_id: B1 }, valores: [{ entry_id: dD, amount: 700 }] });
    check("dinheiro e cheque juntos passam do aberto: 422 AMOUNT_EXCEEDS_OPEN", erroDe(pD, 422, "valores", "AMOUNT_EXCEEDS_OPEN"), `${pD.status} ${j(pD.corpo?.error)}`);
    check("e nada mudou: cheque na carteira, despesa sem baixa", (await doCheque(c3.id)).status === "recebido" && (await baixasDe(dD)).length === 0);

    const c4 = await fiadoComCheque(500);
    const dE = await despesa(300);
    const pE = await pagar({ entry_ids: [dE], check_ids: [c4.id], from: { bank_account_id: B1 } });
    check("cheque_maior_que_a_conta_recusa_CHECK_EXCEEDS_PAYMENT: 422 em check_ids", erroDe(pE, 422, "check_ids", "CHECK_EXCEEDS_PAYMENT"), `${pE.status} ${j(pE.corpo?.error)}`);
    check("e nada mudou", (await doCheque(c4.id)).status === "recebido" && (await baixasDe(dE)).length === 0 && (await statusDe(dE)) === "pending");

    // ------------------------------------------------------------------ seção 3
    console.log("\n3. recusas do cheque e do lote (nada é gravado)");
    const inc = await fiadoComCheque(100);
    await P.emporioCheck.update({ where: { id: inc.id }, data: { holder_document: null } });
    const dF = await despesa(100);
    const pF = await pagar({ entry_ids: [dF], check_ids: [inc.id], from: { bank_account_id: B1 } });
    check("cheque_incompleto_nao_repassa: 409 CHEQUE_INCOMPLETO em check_ids, e a mensagem diz o campo", erroDe(pF, 409, "check_ids", "CHEQUE_INCOMPLETO") &&
      String(pF.corpo?.error?.message).includes("CPF ou CNPJ"), `${pF.status} ${j(pF.corpo?.error)}`);
    check("e o cheque segue na carteira, sem baixa", (await doCheque(inc.id)).status === "recebido" && (await baixasDe(dF)).length === 0);

    const fora = await fiadoComCheque(100);
    await P.emporioCheck.update({ where: { id: fora.id }, data: { establishment_id: loja2.id } });
    const dG = await despesa(100);
    const pG = await pagar({ entry_ids: [dG], check_ids: [fora.id], from: { bank_account_id: B1 } });
    check("cheque_de_outra_empresa_recusa_EMPRESAS_DIFERENTES: 409 em check_ids", erroDe(pG, 409, "check_ids", "EMPRESAS_DIFERENTES"), `${pG.status} ${j(pG.corpo?.error)}`);

    const dep = await fiadoComCheque(100);
    await P.emporioCheck.update({ where: { id: dep.id }, data: { status: "depositado" } });
    const pH = await pagar({ entry_ids: [dG], check_ids: [dep.id], from: { bank_account_id: B1 } });
    check("cheque depositado recusa 409 CHECK_STATUS em check_ids", erroDe(pH, 409, "check_ids", "CHECK_STATUS"), `${pH.status} ${j(pH.corpo?.error)}`);
    const pI = await pagar({ entry_ids: [dG], check_ids: ["nao-existe"], from: { bank_account_id: B1 } });
    check("cheque que não existe recusa 404 em check_ids", erroDe(pI, 404, "check_ids"), `${pI.status} ${j(pI.corpo?.error)}`);
    const rep = await fiadoComCheque(100);
    const pJ = await pagar({ entry_ids: [dG], check_ids: [rep.id, rep.id], from: { bank_account_id: B1 } });
    check("id repetido recusa 422 em check_ids", erroDe(pJ, 422, "check_ids"), `${pJ.status} ${j(pJ.corpo?.error)}`);

    const lote1 = await despesa(100);
    const lote2 = await despesa(100);
    const pK = await pagar({ entry_ids: [lote1, lote2], check_ids: [rep.id], from: { bank_account_id: B1 } });
    check("lote_com_cheque_recusa_CHECK_SINGLE_ENTRY: 422 em check_ids", erroDe(pK, 422, "check_ids", "CHECK_SINGLE_ENTRY"), `${pK.status} ${j(pK.corpo?.error)}`);
    check("e nada mudou: as duas contas pendentes, o cheque na carteira", (await statusDe(lote1)) === "pending" && (await statusDe(lote2)) === "pending" &&
      (await doCheque(rep.id)).status === "recebido");

    // ------------------------------------------------------------------ seção 4
    console.log("\n4. o repassado sai da carteira e da projeção");
    const semanaDe = (fluxo: Dado, d: string) => (fluxo.corpo?.data?.weeks ?? []).find((s: Dado) => s.de <= d && d <= s.ate);
    const pr1 = await fiadoComCheque(77, { good_for: emDias(5) });
    const dP = await despesa(77, false);
    const f0 = await chamar(tok, R.projection, "GET", "emporio/finance/projection?days=90");
    const carteira0 = await Cx.lerCaixaAction(db, ator);
    const naCarteira0 = carteira0.ok && carteira0.data.checks.some((c) => c.id === pr1.id);
    const pL = await pagar({ entry_ids: [dP], check_ids: [pr1.id], from: { bank_account_id: B1 } });
    const f1 = await chamar(tok, R.projection, "GET", "emporio/finance/projection?days=90");
    const carteira1 = await Cx.lerCaixaAction(db, ator);
    const c0 = semanaDe(f0, emDias(5))?.receivables?.checks;
    const c1 = semanaDe(f1, emDias(5))?.receivables?.checks;
    check("repassado_sai_da_carteira_e_da_projecao: o repasse deu 201 e o cheque estava na carteira antes", pL.status === 201 && naCarteira0, `${pL.status} ${j(pL.corpo?.error)}`);
    check("a carteira não mostra mais o cheque", carteira1.ok && !carteira1.data.checks.some((c) => c.id === pr1.id));
    check("a semana da previsão perde 77 nas entradas", f1.status === 200 && Math.round((c0 - c1) * 100) === 7700, `${c0} -> ${c1}`);
    const lista = await chamar(tok, R.checks, "GET", "emporio/checks?status=repassado");
    const visto = (lista.corpo?.data ?? []).find((c: Dado) => c.id === pr1.id);
    check("a lista por status repassado traz o cheque, sem fornecedor (despesa de Outros) e com a data do repasse", lista.status === 200 &&
      visto?.supplier_id === null && visto?.supplier_name === null && typeof visto?.passed_at === "string" && visto?.represent_count === 0 && visto?.represented_at === null, `${lista.status} ${j(visto)}`);
    const pr2 = await fiadoComCheque(30);
    const dQ = await despesa(30);
    await pagar({ entry_ids: [dQ], check_ids: [pr2.id], from: { bank_account_id: B1 } });
    const lista2 = await chamar(tok, R.checks, "GET", "emporio/checks?status=repassado");
    const visto2 = (lista2.corpo?.data ?? []).find((c: Dado) => c.id === pr2.id);
    check("com fornecedor na despesa, a view traz supplier_id e supplier_name", visto2?.supplier_id === fornecedor.id && visto2?.supplier_name === fornecedor.name, j(visto2));
    const semStatus = await chamar(tok, R.checks, "GET", "emporio/checks?status=repassado_errado");
    check("status inexistente segue recusando 422", erroDe(semStatus, 422, "status"));

    // ------------------------------------------------------------------ seção 5
    console.log("\n5. a devolução do repassado, a segunda vez e o estado errado");
    const naoRep = await fiadoComCheque(50);
    const vNao = await repassarVoltou(naoRep.id);
    check("cheque que não está repassado recusa 409 CHECK_STATUS", erroDe(vNao, 409, undefined, "CHECK_STATUS"), `${vNao.status} ${j(vNao.corpo?.error)}`);
    const s5 = await fiadoComCheque(200);
    const d5 = await despesa(200);
    await pagar({ entry_ids: [d5], check_ids: [s5.id], from: { bank_account_id: B1 } });
    const semMotivo = await repassarVoltou(s5.id, {});
    check("sem motivo recusa 422 em reason", erroDe(semMotivo, 422, "reason"), `${semMotivo.status} ${j(semMotivo.corpo?.error)}`);
    check("e o cheque segue repassado", (await doCheque(s5.id)).status === "repassado");
    const movs5 = await totalDeMovimentos();
    const v5 = await repassarVoltou(s5.id, { reason: "Devolvido" });
    check("devolucao_do_repassado_reabre_a_conta_e_a_divida_sem_movimento: 200", v5.status === 200 && (await statusDe(d5)) === "pending" && (await statusDe(s5.tituloId)) === "pending" &&
      (await totalDeMovimentos()) === movs5, `${v5.status} ${j(v5.corpo?.error)}`);
    const v5b = await repassarVoltou(s5.id, { reason: "Devolvido" });
    check("devolucao_do_repassado_duas_vezes_recusa: 409 CHECK_STATUS", erroDe(v5b, 409, undefined, "CHECK_STATUS"), `${v5b.status} ${j(v5b.corpo?.error)}`);
    check("e a segunda vez não estornou nada de novo", (await baixasDe(d5)).length === 2 && (await baixasDe(s5.tituloId)).length === 2);
    const depoisDeVoltar = await pagar({ entry_ids: [d5], check_ids: [s5.id], from: { bank_account_id: B1 } });
    check("o cheque devolvido não se repassa de novo: 409 CHECK_STATUS", erroDe(depoisDeVoltar, 409, "check_ids", "CHECK_STATUS"), `${depoisDeVoltar.status} ${j(depoisDeVoltar.corpo?.error)}`);

    // ------------------------------------------------------------------ seção 6
    console.log("\n6. pedido de aprovação com cheques");
    await limite(500);
    const s6 = await fiadoComCheque(700);
    const d6 = await despesa(1000);
    const p6 = await pagarCom(tokGest, { entry_ids: [d6], check_ids: [s6.id], from: { bank_account_id: B1 } });
    check("acima do teto, quem não é da conta pede aprovação: 201 waiting_approval", p6.status === 201 && p6.corpo?.data?.waiting_approval === true, `${p6.status} ${j(p6.corpo)}`);
    const ped6 = await P.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: d6 } }, orderBy: { created_at: "desc" } });
    check("pedido_de_aprovacao_guarda_os_cheques: pay_input.check_ids", Array.isArray(ped6?.pay_input?.check_ids) && ped6.pay_input.check_ids[0] === s6.id, j(ped6?.pay_input));
    check("o cheque segue na carteira enquanto o pedido espera", (await doCheque(s6.id)).status === "recebido");
    const ap6 = ped6 ? await aprovar(ped6.id) : ({ status: 0, corpo: {} } as Resp);
    check("a aprovação paga: 200, o cheque repassado, a conta paga", ap6.status === 200 && (await doCheque(s6.id)).status === "repassado" && (await statusDe(d6)) === "paid", `${ap6.status} ${j(ap6.corpo?.error)}`);
    const bx6 = await baixasDe(d6);
    check("a baixa do cheque sem movimento e 300 do dinheiro", bx6.length === 2 && (await movimentosDeBaixas(bx6.filter((x) => x.method === "cheque").map((x) => x.id))) === 0, j(bx6.map((x) => x.amount)));

    const s6b = await fiadoComCheque(700);
    const d6b = await despesa(1000);
    await pagarCom(tokGest, { entry_ids: [d6b], check_ids: [s6b.id], from: { bank_account_id: B1 } });
    const ped6b = await P.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: d6b } }, orderBy: { created_at: "desc" } });
    await P.emporioCheck.update({ where: { id: s6b.id }, data: { status: "depositado" } });
    const ap6b = ped6b ? await aprovar(ped6b.id) : ({ status: 0, corpo: {} } as Resp);
    check("o cheque mudou no meio: a aprovação revalida e recusa 409 CHECK_STATUS", erroDe(ap6b, 409, "check_ids", "CHECK_STATUS"), `${ap6b.status} ${j(ap6b.corpo?.error)}`);
    const ped6c = await P.emporioPaymentRequest.findUnique({ where: { id: ped6b.id } });
    check("o pedido segue pendente, a conta sem baixa, o cheque como estava", ped6c.status === "pendente" && (await baixasDe(d6b)).length === 0 && (await doCheque(s6b.id)).status === "depositado");
    await limite(null);

    // ------------------------------------------------------------------ seção 7
    console.log("\n7. o estorno genérico da baixa paga com cheque repassado");
    const s7 = await fiadoComCheque(400);
    const d7 = await despesa(1000);
    const p7 = await pagar({ entry_ids: [d7], check_ids: [s7.id], from: { bank_account_id: B1 } });
    const baixaCheque7 = (await baixasDe(d7)).find((x) => x.method === "cheque");
    const liq7 = p7.corpo?.data?.settlement_id as string;
    const est7 = await chamar(tok, R.estornarBaixa, "POST", `emporio/payments/${baixaCheque7.id}/reverse`, { reason: "Teste", operation_key: chave("est") }, baixaCheque7.id);
    check("estorno_generico_da_baixa_do_fornecedor_com_cheque_recusa: 409 CHECK_IN_PAYMENT", erroDe(est7, 409, undefined, "CHECK_IN_PAYMENT") &&
      String(est7.corpo?.error?.message).includes("devolução do cheque repassado"), `${est7.status} ${j(est7.corpo?.error)}`);
    const estLiq = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${liq7}/reverse`, { reason: "Teste", operation_key: chave("estliq") }, liq7);
    check("o estorno da liquidação inteira também recusa 409 CHECK_IN_PAYMENT", erroDe(estLiq, 409, undefined, "CHECK_IN_PAYMENT"), `${estLiq.status} ${j(estLiq.corpo?.error)}`);
    check("e nada mudou: cheque repassado, despesa paga", (await doCheque(s7.id)).status === "repassado" && (await statusDe(d7)) === "paid" && (await baixasDe(d7)).length === 2);
    const v7 = await repassarVoltou(s7.id, { reason: "Devolvido" });
    check("o caminho é a devolução do repassado: 200, despesa de 1.000 reaberta com a parte em dinheiro ainda baixada", v7.status === 200 && (await statusDe(d7)) === "pending", `${v7.status} ${j(v7.corpo?.error)}`);
    const dinheiro7 = (await baixasDe(d7)).find((x) => x.method !== "cheque" && centav(x.amount) > 0);
    const estCash = await chamar(tok, R.estornarBaixa, "POST", `emporio/payments/${dinheiro7.id}/reverse`, { reason: "Teste", operation_key: chave("est2") }, dinheiro7.id);
    check("a baixa em dinheiro da mesma liquidação segue estornável: 201", estCash.status === 201, `${estCash.status} ${j(estCash.corpo?.error)}`);

    // ------------------------------------------------------------------ seção 8
    console.log("\n8. cancelar e editar a venda com cheque reapresentado ou repassado");
    const cancelar = (saleId: string) => chamar(tok, R.cancel, "POST", `emporio/sales/${saleId}/cancel`, { reason: "teste M150" }, saleId);
    const vRe = await vendaComCheque(100);
    await P.emporioCheck.update({ where: { id: vRe.id }, data: { status: "reapresentado", represent_count: 1, represented_at: new Date() } });
    const cRe = await cancelar(vRe.saleId);
    check("cancelar_venda_com_cheque_reapresentado_devolve_ao_cliente: 2xx", cRe.status >= 200 && cRe.status < 300, `${cRe.status} ${j(cRe.corpo?.error)}`);
    check("o reapresentado voltou ao cliente", (await doCheque(vRe.id)).status === "devolvido_ao_cliente");

    const vRp = await vendaComCheque(100);
    const dRp = await despesa(100);
    const pRp = await pagar({ entry_ids: [dRp], check_ids: [vRp.id], from: { bank_account_id: B1 } });
    check("o cheque de venda também se repassa: 201", pRp.status === 201 && (await doCheque(vRp.id)).status === "repassado", `${pRp.status} ${j(pRp.corpo?.error)}`);
    const cRp = await cancelar(vRp.saleId);
    check("cancelar_venda_com_cheque_repassado_recusa: 409 SALE_HAS_DEPOSITED_CHECK, e cita o repassado", erroDe(cRp, 409, undefined, "SALE_HAS_DEPOSITED_CHECK") &&
      String(cRp.corpo?.error?.message).includes("repassado"), `${cRp.status} ${j(cRp.corpo?.error)}`);
    check("a venda segue concluída e o cheque repassado", (await P.emporioSale.findUnique({ where: { id: vRp.saleId } })).status === "concluida" && (await doCheque(vRp.id)).status === "repassado");

    const corpoReplace = (cli: string, valor: number) => ({
      operation_key: chave("edicao"), establishment_id: loja.id, cash_register_id: reg, customer_id: cli,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
      payments: [{ kind: "cheque", amount: valor, check: { number: `${(seq += 1)}`, bank: "Sicredi", holder_name: "Emitente M150", good_for: emDias(12) } }], reason: "teste M150",
    });
    const vEdRp = await vendaComCheque(100);
    const dEd = await despesa(100);
    await pagar({ entry_ids: [dEd], check_ids: [vEdRp.id], from: { bank_account_id: B1 } });
    const clienteEd = (await P.emporioSale.findUnique({ where: { id: vEdRp.saleId } })).customer_id as string;
    const eRp = await chamar(tok, R.replace, "POST", `emporio/sales/${vEdRp.saleId}/replace`, corpoReplace(clienteEd, 100), vEdRp.saleId);
    check("editar a venda com cheque repassado recusa 409 SALE_HAS_DEPOSITED_CHECK", erroDe(eRp, 409, undefined, "SALE_HAS_DEPOSITED_CHECK"), `${eRp.status} ${j(eRp.corpo?.error)}`);
    const vEdRe = await vendaComCheque(100);
    await P.emporioCheck.update({ where: { id: vEdRe.id }, data: { status: "reapresentado", represent_count: 1 } });
    const clienteEd2 = (await P.emporioSale.findUnique({ where: { id: vEdRe.saleId } })).customer_id as string;
    const eRe = await chamar(tok, R.replace, "POST", `emporio/sales/${vEdRe.saleId}/replace`, corpoReplace(clienteEd2, 100), vEdRe.saleId);
    check("editar a venda com cheque reapresentado devolve o antigo ao cliente e grava a nova: 2xx", eRe.status >= 200 && eRe.status < 300 &&
      (await doCheque(vEdRe.id)).status === "devolvido_ao_cliente", `${eRe.status} ${j(eRe.corpo?.error)}`);

    // devolução do repassado de um cheque de venda: a dívida da venda volta
    const vDev = await vendaComCheque(100);
    const dDev = await despesa(100);
    await pagar({ entry_ids: [dDev], check_ids: [vDev.id], from: { bank_account_id: B1 } });
    const chDev = await doCheque(vDev.id);
    const entradaDaVenda = (await P.financialPayment.findUnique({ where: { id: chDev.financial_payment_id } })).entry_id as string;
    const antesDev = await statusDe(entradaDaVenda);
    const movsDev = await totalDeMovimentos();
    const rDev = await repassarVoltou(vDev.id, { reason: "Devolvido pelo fornecedor" });
    check("devolução do repassado de cheque de venda: 200, a despesa reaberta, a conta da venda reaberta, sem movimento", rDev.status === 200 && antesDev === "paid" &&
      (await statusDe(dDev)) === "pending" && (await statusDe(entradaDaVenda)) === "pending" && (await totalDeMovimentos()) === movsDev, `${rDev.status} ${j(rDev.corpo?.error)} ${antesDev}`);

    // ------------------------------------------------------------------ seção 9
    console.log("\n9. a repetição da chave");
    const s9 = await fiadoComCheque(250);
    const d9 = await despesa(250);
    const k9 = chave("rep");
    const p9 = await pagar({ entry_ids: [d9], check_ids: [s9.id], from: { bank_account_id: B1 }, operation_key: k9 });
    const baixas9 = (await baixasDe(d9)).length;
    const p9b = await pagar({ entry_ids: [d9], check_ids: [s9.id], from: { bank_account_id: B1 }, operation_key: k9 });
    check("repetir a chave não repassa de novo: 201 com replayed, a mesma liquidação e nenhuma baixa nova", p9.status === 201 && p9b.status === 201 && p9b.corpo?.data?.replayed === true &&
      p9b.corpo?.data?.settlement_id === p9.corpo?.data?.settlement_id && (await baixasDe(d9)).length === baixas9, `${p9.status} ${p9b.status} ${j(p9b.corpo)}`);
    check("o replay devolve o cheque como baixa de dinheiro zero", (p9b.corpo?.data?.payments ?? [])[0]?.check_id === s9.id && p9b.corpo?.data?.total === 0, j(p9b.corpo?.data));
    const outro = await fiadoComCheque(250);
    const p9c = await pagar({ entry_ids: [d9], check_ids: [outro.id], from: { bank_account_id: B1 }, operation_key: k9 });
    check("a mesma chave com outro cheque é conflito: 409 CONFLICT", erroDe(p9c, 409, "operation_key", "CONFLICT"), `${p9c.status} ${j(p9c.corpo?.error)}`);
    check("e o outro cheque segue na carteira", (await doCheque(outro.id)).status === "recebido");

    // ------------------------------------------------------------------ seção 10
    console.log("\n10. pagamento coberto só por cheque dispensa a origem do dinheiro (R3)");
    const saldo10 = await saldoConta(B1);
    const s10 = await fiadoComCheque(300);
    const d10 = await despesa(300);
    const p10 = await pagar({ entry_ids: [d10], check_ids: [s10.id] });
    check("so_cheque_sem_from_paga: 201, cheque repassado, despesa paga, total zero", p10.status === 201 && (await doCheque(s10.id)).status === "repassado" &&
      (await statusDe(d10)) === "paid" && p10.corpo?.data?.total === 0, `${p10.status} ${j(p10.corpo)}`);
    check("sem movimento e sem mexer em saldo", (await saldoConta(B1)) === saldo10 && (await movimentosDeBaixas((await baixasDe(d10)).map((x) => x.id))) === 0);
    check("o Histórico da conta paga diz que foi só com cheque", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, target_id: d10, action: "despesa.pagar" } })) === 1);

    // Fecha o turno da loja: a gaveta sem turno aberto não deixa de pagar quando não há dinheiro a tirar dela.
    await P.cashSession.updateMany({ where: { tenant_id: t.id, open_register_id: { not: null } }, data: { open_register_id: null, closed_at: new Date() } });
    const s10b = await fiadoComCheque(200);
    const d10b = await despesa(200);
    const p10b = await pagar({ entry_ids: [d10b], check_ids: [s10b.id], from: { establishment_id: loja.id } });
    check("so_cheque_com_gaveta_sem_turno_aberto_paga: 201 sem CASH_CLOSED", p10b.status === 201 && (await doCheque(s10b.id)).status === "repassado" && (await statusDe(d10b)) === "paid",
      `${p10b.status} ${j(p10b.corpo?.error)}`);
    const s10c = await fiadoComCheque(150);
    const d10c = await despesa(300);
    const p10c = await pagar({ entry_ids: [d10c], check_ids: [s10c.id], from: { establishment_id: loja.id } });
    check("com dinheiro maior que zero a gaveta sem turno segue recusando (CASH_CLOSED ou CASH_REGISTER_REQUIRED)", p10c.status !== 201 &&
      ["CASH_CLOSED", "CASH_REGISTER_REQUIRED"].includes(p10c.corpo?.error?.code), `${p10c.status} ${j(p10c.corpo?.error)}`);
    const p10d = await pagar({ entry_ids: [d10c], check_ids: [s10c.id] });
    check("com dinheiro maior que zero e sem origem: 422 em from", erroDe(p10d, 422, "from"), `${p10d.status} ${j(p10d.corpo?.error)}`);
    check("e nada mudou: cheque na carteira, conta sem baixa", (await doCheque(s10c.id)).status === "recebido" && (await baixasDe(d10c)).length === 0);

    const contaB2 = await Cx.criarContaAction(db, ator, { name: `M150 B2 ${stamp}`, bank: "Banco B2", company_id: empresa2.id } as Dado);
    if (!contaB2.ok) throw new Error(`conta B2: ${j(contaB2)}`);
    await prisma.bankAccount.update({ where: { id: contaB2.data.id }, data: { company_id: empresa2.id } });
    const s10e = await fiadoComCheque(120);
    const d10e = await despesa(120);
    const p10e = await pagar({ entry_ids: [d10e], check_ids: [s10e.id], from: { bank_account_id: contaB2.data.id } });
    check("so_cheque_com_conta_de_outra_empresa_nao_recusa: 201, a conta não é tocada", p10e.status === 201 && (await doCheque(s10e.id)).status === "repassado" &&
      (await statusDe(d10e)) === "paid", `${p10e.status} ${j(p10e.corpo?.error)}`);

    await limite(500);
    const s10f = await fiadoComCheque(1000);
    const d10f = await despesa(1000);
    const p10f = await pagarCom(tokGest, { entry_ids: [d10f], check_ids: [s10f.id] });
    check("pedido_de_aprovacao_so_com_cheque_sem_from: 201 waiting_approval", p10f.status === 201 && p10f.corpo?.data?.waiting_approval === true, `${p10f.status} ${j(p10f.corpo)}`);
    const ped10 = await P.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: d10f } }, orderBy: { created_at: "desc" } });
    check("o pedido guarda os cheques e fica sem origem", ped10?.pay_input?.check_ids?.[0] === s10f.id && ped10.establishment_id === null && ped10.bank_account_id === null, j(ped10));
    const { viewDoPedidoDePagamento } = await import("@/lib/emporio/pedido-pagamento");
    const vp10 = ped10 ? await viewDoPedidoDePagamento(db, ped10.id) : null;
    check("pedido_de_aprovacao_so_com_cheque_mostra_o_valor_do_cheque: a view traz pay_input.check_total 1000 e total segue 0",
      vp10?.pay_input?.check_total === 1000 && vp10.total === 0, j(vp10?.pay_input));
    const h10 = ped10 ? await P.emporioAuditLog.findFirst({ where: { tenant_id: t.id, target_id: ped10.id, action: "pagamento.pedir" } }) : null;
    check("pedido_de_aprovacao_so_com_cheque_mostra_o_valor_do_cheque: o Histórico diz o dinheiro e o cheque",
      /R\$\s0,00 em dinheiro e R\$\s1\.000,00 em cheque/.test(h10?.summary ?? ""), h10?.summary);
    const ap10 = ped10 ? await aprovar(ped10.id) : ({ status: 0, corpo: {} } as Resp);
    check("a aprovação paga só com o cheque: 200, repassado, conta paga", ap10.status === 200 && (await doCheque(s10f.id)).status === "repassado" && (await statusDe(d10f)) === "paid",
      `${ap10.status} ${j(ap10.corpo?.error)}`);
    await limite(null);
  } finally {
    const { prisma: pr } = await import("@/lib/prisma");
    for (const id of tenantIds) await pr.tenant.delete({ where: { id } }).catch(() => undefined);
  }

  if (falhas > 0) {
    console.log(`\n❌ M150: ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M150: tudo certo");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
