import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M172: Módulo 39 (Empório), Documento Mestre, Entrega 4c-3, Task 4: juros e multa automáticos ao PAGAR (C97 a C99, C102).
 * Roda: `npm run test:m172`
 *
 * Os caminhos de pagamento (pagarDespesasAction, o lote `settlements` e o pedido aprovado) passam por
 * `executarPagamentoDeContas`. Desligado grava o que sempre gravou; ligado, os encargos entram sozinhos e saem do
 * dinheiro antes do principal. O pedido de aprovação calcula na data da execução.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💸 M172: Módulo 39 (Empório), Entrega 4c-3: juros e multa ao pagar\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const somaDias = (k: number) => new Date(Date.now() + k * DIA);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
let seq = 0;
const chave = (p: string) => `m172-${p}-${stamp}-${(seq += 1)}`;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelFinanceiro } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Ap = await import("@/lib/actions/emporio-aprovacoes");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const hash = await bcrypt.hash(SENHA, 4);

  try {
    const t = await prisma.tenant.create({
      data: { name: `M172 A ${stamp}`, document: `M172A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M172" } });
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M172", company_id: emp1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M172 ${suf}`, email: `m172-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const finRow = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const gestRow = await mkUser("gest", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestRow.id, establishment_id: loja1.id } });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const fin = { id: finRow.id as string, role: "OPERADOR" as const };
    const gestor = { id: gestRow.id as string, role: "OPERADOR" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokFin = await token(finRow.email);
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { payment_approval_limit: null },
    });
    const limite = (v: number | null) => prisma.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: v } });

    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const diaIso = (k: number) => diaBr(somaDias(k));

    const contaR = await Cx.criarContaAction(db, dono, { name: `M172 Banco ${stamp}`, bank: "Banco M172", company_id: emp1.id } as Dado);
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const conta = contaR.data.id as string;
    await prisma.bankAccount.update({ where: { id: conta }, data: { company_id: emp1.id } });
    const sal = await Cx.saldoInicialCaixaAction(db, dono, { bank_account_id: conta, amount: 1_000_000 });
    if (!sal.ok) throw new Error(`saldo inicial: ${j(sal)}`);

    const fornecedor = (nome: string) => prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: `M172 ${nome}` } });
    const aPagar = async (forn: Dado, valor: number, vencDias: number) => {
      const r = await Dp.criarContaAvulsaAction(db, dono, {
        establishment_id: loja1.id, description: "Conta M172", amount: valor, due_date: new Date(`${diaIso(vencDias)}T00:00:00.000Z`), status: "pending",
        emporio_supplier_id: forn.id, cost_center_id: despesa,
      });
      if (!r.ok) throw new Error(`conta avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const baixas = (entryId: string) => prisma.financialPayment.findMany({ where: { entry_id: entryId, amount: { gt: 0 } }, orderBy: { created_at: "asc" } });
    const dinheiroDe = async (paymentId: string) => {
      const ms = await prisma.cashMovement.findMany({ where: { financial_payment_id: paymentId } });
      return ms.reduce((s, m) => s + Math.round(Number(m.amount) * 100), 0) / 100;
    };
    const status = async (id: string) => (await prisma.financialEntry.findUnique({ where: { id } }))?.status;
    const regra = (alvo: Dado, active: boolean, fine = 0, juros = 0, grace = 0) =>
      prisma.emporioChargeRule.create({
        data: { tenant_id: t.id, active, fine_pct: fine, interest_month_pct: juros, grace_days: grace, ...alvo },
      });
    const regraEmpresaPagar = (active: boolean, fine: number, juros: number, grace = 0) =>
      prisma.emporioChargeRule.upsert({
        where: { tenant_id_company_id_side: { tenant_id: t.id, company_id: emp1.id, side: "pagar" } },
        update: { active, fine_pct: fine, interest_month_pct: juros, grace_days: grace },
        create: { tenant_id: t.id, company_id: emp1.id, side: "pagar", active, fine_pct: fine, interest_month_pct: juros, grace_days: grace },
      });
    const camposNulos = (p: Dado) =>
      p.interest_calculated_amount === null && p.fine_calculated_amount === null && p.charges_rule_source === null && p.charges_days_late === null && p.charges_waiver_reason === null;
    const pagar = (ator: Dado, entryIds: string[], extra: Dado = {}) =>
      Dp.pagarDespesasAction(db, ator, { entry_ids: entryIds, from: { bank_account_id: conta }, ...extra } as Dado);
    const post = async (rota: () => Promise<Dado>, url: string, tk: string, corpo: unknown) => {
      const m = await rota();
      const req = new Request(`http://localhost/api/v1/${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const res = await withBearer(tk, (): Promise<Response> => m.POST(req));
      return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
    };

    const forn = await fornecedor("Fornecedor");

    // ------------------------------------------------------------------ Seção 1: desligado não muda nada
    for (const [fase, ligar] of [["sem regra", false], ["regra da empresa desligada", true]] as const) {
      console.log(`\nSeção 1 (${fase}): conta avulsa vencida há 40 dias`);
      if (ligar) await regraEmpresaPagar(false, 2, 1, 0);
      const c = await aPagar(forn, 1000, -40);
      const r = await pagar(fin, [c]);
      check(`${fase}: o financeiro paga`, r.ok, j(r));
      const [p, ...resto] = await baixas(c);
      check(`${fase}: uma baixa de 1.000,00, juros e multa nulos e os campos da C93 nulos`,
        !!p && resto.length === 0 && num(p.amount) === 1000 && p.interest_amount === null && p.fine_amount === null && camposNulos(p), j(p));
      check(`${fase}: o dinheiro movido é 1.000,00 e a conta quitou`, !!p && (await dinheiroDe(p.id)) === 1000 && (await status(c)) === "paid");
    }

    // ------------------------------------------------------------------ Seção 2: a regra do lado receber não vale ao pagar
    console.log("\nSeção 2: a regra do lado receber da empresa não vale ao pagar");
    await prisma.emporioChargeRule.deleteMany({ where: { tenant_id: t.id, company_id: emp1.id, side: "pagar" } });
    await regra({ company_id: emp1.id, side: "receber" }, true, 2, 1, 0);
    const cLado = await aPagar(forn, 1000, -15);
    const rLado = await pagar(fin, [cLado]);
    const [pLado] = await baixas(cLado);
    check("só com a regra de receber ligada, a conta a pagar vencida há 15 dias paga como hoje",
      rLado.ok && !!pLado && num(pLado.amount) === 1000 && pLado.fine_amount === null && pLado.interest_amount === null && camposNulos(pLado), j(pLado));

    // ------------------------------------------------------------------ Seção 3: ligado pela empresa
    console.log("\nSeção 3: empresa, lado pagar, multa 2% e juros 1% ao mês");
    await regraEmpresaPagar(true, 2, 1, 0);
    const cEmp = await aPagar(forn, 1000, -15);
    const rEmp = await pagar(fin, [cEmp]);
    check("o financeiro paga sem mandar encargos", rEmp.ok, j(rEmp));
    const [pEmp] = await baixas(cEmp);
    check("principal 1.000,00, multa 20,00 e juros 5,00",
      !!pEmp && num(pEmp.amount) === 1000 && num(pEmp.fine_amount) === 20 && num(pEmp.interest_amount) === 5, j(pEmp));
    check("os campos da C93: calculado 20,00 e 5,00, origem empresa, 15 dias, sem dispensa",
      !!pEmp && num(pEmp.fine_calculated_amount) === 20 && num(pEmp.interest_calculated_amount) === 5 && pEmp.charges_rule_source === "empresa" && pEmp.charges_days_late === 15 && pEmp.charges_waiver_reason === null, j(pEmp));
    check("o dinheiro movido é 1.025,00 e a conta quitou", !!pEmp && (await dinheiroDe(pEmp.id)) === 1025 && (await status(cEmp)) === "paid");
    if (rEmp.ok && !rEmp.data.waiting_approval) {
      const v = rEmp.data;
      check("a resposta traz os encargos: principal 1.000,00, encargos 25,00, total 1.025,00", v.principal_total === 1000 && v.charges_total === 25 && v.total === 1025, j(v));
    }

    console.log("\nSeção 3b: parcial com dinheiro 409,33 (o dinheiro cobre os encargos antes do principal)");
    const cPar = await aPagar(forn, 1000, -10);
    const rPar = await pagar(fin, [cPar], { valores: [{ entry_id: cPar, amount: 409.33 }] });
    check("paga 409,33 sem mandar encargos", rPar.ok, j(rPar));
    const [pPar] = await baixas(cPar);
    check("principal 400,00, multa 8,00 e juros 1,33, 10 dias",
      !!pPar && num(pPar.amount) === 400 && num(pPar.fine_amount) === 8 && num(pPar.interest_amount) === 1.33 && pPar.charges_days_late === 10, j(pPar));
    check("o dinheiro movido é 409,33 e a conta segue aberta", !!pPar && (await dinheiroDe(pPar.id)) === 409.33 && (await status(cPar)) === "pending");

    // ------------------------------------------------------------------ Seção 4: a regra do fornecedor vence
    console.log("\nSeção 4: a regra do fornecedor vence a da empresa");
    const fornP = await fornecedor("Fornecedor com regra");
    await regra({ supplier_id: fornP.id, side: "pagar" }, true, 5, 3, 0);
    const cF = await aPagar(fornP, 1000, -15);
    const rF = await pagar(fin, [cF]);
    const [pF] = await baixas(cF);
    check("multa 50,00 e juros 15,00, origem fornecedor",
      rF.ok && !!pF && num(pF.fine_amount) === 50 && num(pF.interest_amount) === 15 && pF.charges_rule_source === "fornecedor", j(pF));

    // ------------------------------------------------------------------ Seção 5: dispensa
    console.log("\nSeção 5: dispensa de juros e multa");
    const cD = await aPagar(forn, 1000, -15);
    const antes = await prisma.financialPayment.count({ where: { tenant_id: t.id } });
    const dSem = await pagar(fin, [cD], { valores: [{ entry_id: cD, amount: 100, fine: 0 }] });
    check("multa 0 sem motivo: CHARGES_WAIVER_REASON_REQUIRED 422 em charges_waiver_reason",
      !dSem.ok && dSem.status === 422 && dSem.code === "CHARGES_WAIVER_REASON_REQUIRED" && dSem.field === "charges_waiver_reason", j(dSem));
    check("nada foi gravado", (await prisma.financialPayment.count({ where: { tenant_id: t.id } })) === antes);
    const dOk = await pagar(fin, [cD], { valores: [{ entry_id: cD, amount: 100, fine: 0, charges_waiver_reason: "Fornecedor antigo" }] });
    check("com motivo passa", dOk.ok, j(dOk));
    const [pD] = await baixas(cD);
    check("grava o motivo, multa aplicada nula, multa calculada maior que zero e os juros automáticos",
      !!pD && pD.charges_waiver_reason === "Fornecedor antigo" && pD.fine_amount === null && Number(pD.fine_calculated_amount) > 0 &&
        Number(pD.interest_amount) > 0 && num(pD.interest_amount) === num(pD.interest_calculated_amount), j(pD));
    const hist = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "encargos.dispensa", target_id: cD } });
    check("o Histórico tem encargos.dispensa, uma vez, com o motivo", hist.length === 1 && hist[0].summary.includes("Fornecedor antigo"), j(hist));

    const cDono = await aPagar(forn, 1000, -15);
    const dDono = await pagar(dono, [cDono], { valores: [{ entry_id: cDono, amount: 100, fine: 0, charges_waiver_reason: "Dono dispensa" }] });
    check("o dono (gestão) cobra menos multa, com motivo, e passa", dDono.ok, j(dDono));
    const [pDono] = await baixas(cDono);
    check("grava o motivo, multa aplicada nula e a calculada maior que zero",
      !!pDono && pDono.charges_waiver_reason === "Dono dispensa" && pDono.fine_amount === null && Number(pDono.fine_calculated_amount) > 0, j(pDono));
    check("e o Histórico tem encargos.dispensa", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "encargos.dispensa", target_id: cDono } })) === 1);

    // ------------------------------------------------------------------ Seção 6: pedido de aprovação
    console.log("\nSeção 6: pedido de aprovação, calculado na data da execução");
    await limite(500);
    const cPed = await aPagar(forn, 1000, -2);
    const pedido = await pagar(gestor, [cPed]);
    check("o gestor da loja pede pagamento acima do teto: vira pedido", pedido.ok && pedido.data.waiting_approval === true, j(pedido));
    const ped = await prisma.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: cPed } }, orderBy: { created_at: "desc" } });
    check("o pedido guarda o aberto (1.000,00), sem encargos", Number(ped?.total) === 1000, j(ped));
    check("nada foi pago ainda", (await baixas(cPed)).length === 0);
    // Passam 5 dias até a aprovação: o vencimento recua.
    await prisma.financialEntry.update({ where: { id: cPed }, data: { due_date: new Date(`${diaIso(-7)}T00:00:00.000Z`) } });
    const apr = await Ap.aprovarPedidoDePagamentoAction(db, dono, String(ped?.id));
    check("o dono aprova", apr.ok, j(apr));
    check("a resposta traz o que saiu: 1.022,33 com juros 2,33 e multa 20,00 (o pedido era de 1.000,00)",
      apr.ok && apr.data.total === 1000 && apr.data.paid?.cash_amount === 1022.33 && apr.data.paid?.interest === 2.33 && apr.data.paid?.fine === 20, j(apr));
    const histAp = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "pagamento.aprovar", target_id: String(ped?.id) } });
    check("o Histórico pagamento.aprovar diz o pedido, o que saiu e os encargos",
      histAp.length === 1 && histAp[0].summary.includes("R$ 1.000,00") && histAp[0].summary.includes("R$ 1.022,33") && histAp[0].summary.includes("juros R$ 2,33") && histAp[0].summary.includes("multa R$ 20,00"), j(histAp));
    const [pPed] = await baixas(cPed);
    check("a baixa calcula na data da execução: 7 dias, multa 20,00 e juros 2,33",
      !!pPed && pPed.charges_days_late === 7 && num(pPed.fine_amount) === 20 && num(pPed.interest_amount) === 2.33 && pPed.charges_rule_source === "empresa", j(pPed));
    check("o dinheiro movido é 1.022,33 e a conta quitou", !!pPed && (await dinheiroDe(pPed.id)) === 1022.33 && (await status(cPed)) === "paid");

    const cPed2 = await aPagar(forn, 1000, -2);
    const pedido2 = await pagar(gestor, [cPed2], { valores: [{ entry_id: cPed2, amount: 600, fine: 0, charges_waiver_reason: "Acordo" }] });
    check("pedido com multa 0 e motivo", pedido2.ok && pedido2.data.waiting_approval === true, j(pedido2));
    const ped2 = await prisma.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: cPed2 } }, orderBy: { created_at: "desc" } });
    const apr2 = await Ap.aprovarPedidoDePagamentoAction(db, dono, String(ped2?.id));
    check("aprovado: o motivo guardado vale na execução", apr2.ok, j(apr2));
    const [pPed2] = await baixas(cPed2);
    check("a multa aplicada é nula, a calculada existe e o motivo foi gravado",
      !!pPed2 && pPed2.fine_amount === null && Number(pPed2.fine_calculated_amount) > 0 && pPed2.charges_waiver_reason === "Acordo", j(pPed2));
    await limite(null);

    // ------------------------------------------------------------------ Seção 7: fora da regra
    console.log("\nSeção 7: contas fora da regra seguem sem encargo");
    const cDir = await aPagar(forn, 300, -15);
    await prisma.financialEntry.update({ where: { id: cDir }, data: { emporio_direct: true } });
    const rDir = await pagar(fin, [cDir]);
    const [pDir] = await baixas(cDir);
    check("conta de cartão (emporio_direct): paga 300,00 sem encargo e campos da C93 nulos",
      rDir.ok && !!pDir && num(pDir.amount) === 300 && pDir.fine_amount === null && pDir.interest_amount === null && camposNulos(pDir), j(pDir));
    const emp2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Filial M172" } });
    const cEnt = await aPagar(forn, 300, -15);
    await prisma.financialEntry.update({ where: { id: cEnt }, data: { establishment_id: null, emporio_company_id: emp1.id, emporio_counterparty_company_id: emp2.id } });
    const rEnt = await pagar(fin, [cEnt]);
    const [pEnt] = await baixas(cEnt);
    check("conta entre empresas: a C55 recusa 409 TITULO_ENTRE_EMPRESAS e nada é gravado", !rEnt.ok && rEnt.status === 409 && rEnt.code === "TITULO_ENTRE_EMPRESAS" && !pEnt, j([rEnt, pEnt]));

    // ------------------------------------------------------------------ Seção 8: pelas rotas e o lote
    console.log("\nSeção 8: pelas rotas (payables/pay e settlements)");
    const rotaPay = () => import("@/app/api/v1/emporio/payables/pay/route");
    const rotaLote = () => import("@/app/api/v1/emporio/settlements/route");
    const cR1 = await aPagar(forn, 1000, -15);
    const rr1 = await post(rotaPay, "emporio/payables/pay", tokFin, { entry_ids: [cR1], from: { bank_account_id: conta }, valores: [{ entry_id: cR1, amount: 100, fine: 0, charges_waiver_reason: "Pela rota" }] });
    check("a rota repassa charges_waiver_reason e a multa 0 passa", rr1.status === 201, j(rr1));
    const [pR1] = await baixas(cR1);
    check("a baixa da rota grava o motivo e deixa a multa aplicada nula", !!pR1 && pR1.charges_waiver_reason === "Pela rota" && pR1.fine_amount === null, j(pR1));
    const cR2 = await aPagar(forn, 1000, -15);
    const rr2 = await post(rotaPay, "emporio/payables/pay", tokFin, { entry_ids: [cR2], from: { bank_account_id: conta }, valores: [{ entry_id: cR2, amount: 409.33 }] });
    check("a rota com juros e multa omitidos paga e cobra os automáticos", rr2.status === 201, j(rr2));
    const [pR2] = await baixas(cR2);
    check("principal 399,34, multa 7,99 e juros 2,00 (15 dias), e o dinheiro de 409,33 cobre os encargos antes do principal",
      !!pR2 && num(pR2.amount) === 399.34 && num(pR2.fine_amount) === 7.99 && num(pR2.interest_amount) === 2 && (await dinheiroDe(pR2.id)) === 409.33, j(pR2));
    const cL1 = await aPagar(forn, 1000, -15);
    const cL2 = await aPagar(forn, 500, -30);
    const rl = await post(rotaLote, "emporio/settlements", tokFin, { kind: "pagar", operation_key: chave("lote"), entry_ids: [cL1, cL2], from: { bank_account_id: conta } });
    check("o lote paga as duas contas sem mandar encargos", rl.status === 201, j(rl));
    const [pL1] = await baixas(cL1);
    const [pL2] = await baixas(cL2);
    check("cada conta leva os encargos dela: 1.000,00 (15 dias) com 20,00 e 5,00, e 500,00 (30 dias) com 10,00 e 5,00",
      !!pL1 && !!pL2 && num(pL1.fine_amount) === 20 && num(pL1.interest_amount) === 5 && num(pL2.fine_amount) === 10 && num(pL2.interest_amount) === 5, j([pL1, pL2]));
    const cL3 = await aPagar(forn, 1000, -15);
    const rl3 = await post(rotaLote, "emporio/settlements", tokFin, {
      kind: "pagar", operation_key: chave("lote"), entry_ids: [cL3], from: { bank_account_id: conta },
      valores: [{ entry_id: cL3, amount: 100, interest: 0, charges_waiver_reason: "Lote" }],
    });
    check("o lote repassa charges_waiver_reason", rl3.status === 201, j(rl3));
    const [pL3] = await baixas(cL3);
    check("a baixa do lote grava o motivo", !!pL3 && pL3.charges_waiver_reason === "Lote" && pL3.interest_amount === null, j(pL3));

    // ------------------------------------------------------------------ Seção 9: conta que nasce paga
    console.log("\nSeção 9: conta avulsa criada já paga não ganha encargo automático");
    const nasce = await Dp.criarContaAvulsaAction(db, dono, {
      establishment_id: loja1.id, description: "Conta já paga M172", amount: 200, due_date: new Date(`${diaIso(-30)}T00:00:00.000Z`), status: "paid",
      paid_at: new Date(), from: { bank_account_id: conta }, emporio_supplier_id: forn.id, cost_center_id: despesa,
    } as Dado);
    check("criada paga", nasce.ok, j(nasce));
    if (nasce.ok) {
      const [pN] = await baixas(nasce.data.entry.entry_id);
      check("a baixa é de 200,00, sem encargo e campos da C93 nulos", !!pN && num(pN.amount) === 200 && pN.fine_amount === null && camposNulos(pN), j(pN));
    }

    // ------------------------------------------------------------------ Seção 10: a chave repetida
    console.log("\nSeção 10: repetir a chave devolve a liquidação com encargo automático, sem pagar de novo");
    const cK1 = await aPagar(forn, 1000, -15);
    const k1 = chave("k1");
    const k1a: Dado = await pagar(fin, [cK1], { operation_key: k1 });
    const k1b: Dado = await pagar(fin, [cK1], { operation_key: k1 });
    check("sem valores: a repetição é o replay da mesma liquidação", k1a.ok && k1b.ok && k1b.data.replayed === true && k1b.data.settlement_id === k1a.data.settlement_id, j(k1b));
    check("e só há uma baixa", (await baixas(cK1)).length === 1);
    const cK2 = await aPagar(forn, 1000, -15);
    const k2 = chave("k2");
    const k2a = await pagar(fin, [cK2], { operation_key: k2, valores: [{ entry_id: cK2, amount: 409.33 }] });
    const k2b: Dado = await pagar(fin, [cK2], { operation_key: k2, valores: [{ entry_id: cK2, amount: 409.33 }] });
    check("com valores: a repetição é o replay", k2a.ok && k2b.ok && k2b.data.replayed === true && (await baixas(cK2)).length === 1, j(k2b));
    const k2c = await pagar(fin, [cK2], { operation_key: k2, valores: [{ entry_id: cK2, amount: 300 }] });
    check("outro valor com a mesma chave segue sendo CONFLICT", !k2c.ok && k2c.code === "CONFLICT", j(k2c));

    // ------------------------------------------------------------------ Seção 11: o teto pelo total que sai
    console.log("\nSeção 11: teto de 500,00 sobre o total que sai, com juros e multa da regra (Q678, Q679)");
    const conta2R = await Cx.criarContaAction(db, dono, { name: `M172 Banco 2 ${stamp}`, bank: "Banco M172", company_id: emp1.id } as Dado);
    if (!conta2R.ok) throw new Error(`conta 2: ${j(conta2R)}`);
    const conta2 = conta2R.data.id as string;
    await prisma.bankAccount.update({ where: { id: conta2 }, data: { company_id: emp1.id } });
    const sal2 = await Cx.saldoInicialCaixaAction(db, dono, { bank_account_id: conta2, amount: 10_000 });
    if (!sal2.ok) throw new Error(`saldo inicial 2: ${j(sal2)}`);
    // R$ 20,00 de encargo nos dois títulos: multa de 5% sobre 400,00; sobre 490,00, multa 19,60 mais juros 0,40 (2 dias).
    const fornM = await fornecedor("Multa de 20 em 400");
    await regra({ supplier_id: fornM.id, side: "pagar" }, true, 5, 0, 0);
    const fornE = await fornecedor("Encargo de 20 em 490");
    await regra({ supplier_id: fornE.id, side: "pagar" }, true, 4, 1.225, 0);
    await limite(500);
    const pedidosDe = (id: string) => prisma.emporioPaymentRequest.findMany({ where: { tenant_id: t.id, entry_ids: { has: id } } });
    const dinheiroDaConta = async (id: string) => {
      let cent = 0;
      for (const p of await baixas(id)) cent += Math.round((await dinheiroDe(p.id)) * 100);
      return cent / 100;
    };

    const cT1 = await aPagar(fornM, 400, -2);
    const t1 = await pagar(fin, [cT1], { valores: [{ entry_id: cT1, amount: 420 }] });
    check("teto, vencido 400 pago pela tela com 420: paga direto", t1.ok && t1.data.waiting_approval === false, j(t1));
    const [pT1] = await baixas(cT1);
    check("teto, vencido 400: baixa com multa 20,00, dinheiro 420,00, conta paga e nenhum pedido",
      !!pT1 && num(pT1.fine_amount) === 20 && (await dinheiroDaConta(cT1)) === 420 && (await status(cT1)) === "paid" && (await pedidosDe(cT1)).length === 0, j(pT1 ?? null));

    const cT2 = await aPagar(fornE, 490, -2);
    const t2 = await Dp.pagarDespesasAction(db, fin, {
      entry_ids: [cT2], valores: [{ entry_id: cT2, amount: 510 }],
      origens: [{ from: { bank_account_id: conta }, amount: 300 }, { from: { bank_account_id: conta2 }, amount: 210 }],
    } as Dado);
    check("teto, vencido 490 com valores de 510: vira pedido", t2.ok && t2.data.waiting_approval === true, j(t2));
    const [ped2T] = await pedidosDe(cT2);
    const origensT = ((ped2T?.pay_input as Dado)?.origens ?? []) as Dado[];
    check("teto, vencido 490 com valores: o pedido grava total 510,00 e as origens somam 510,00",
      Number(ped2T?.total) === 510 && origensT.reduce((s, o) => s + Math.round(Number(o.amount) * 100), 0) === 51000, j(ped2T ?? null));
    const aprT2 = ped2T ? await Ap.aprovarPedidoDePagamentoAction(db, dono, ped2T.id) : null;
    check("teto, vencido 490 com valores: aprovado no mesmo dia pelo dono, paga 510,00",
      !!aprT2 && aprT2.ok && aprT2.data.paid?.cash_amount === 510 && (await dinheiroDaConta(cT2)) === 510 && (await status(cT2)) === "paid", j(aprT2));

    const cT3 = await aPagar(fornE, 490, -2);
    const t3 = await pagar(fin, [cT3]);
    check("teto, vencido 490 sem valores: vira pedido", t3.ok && t3.data.waiting_approval === true, j(t3));
    const [ped3T] = await pedidosDe(cT3);
    check("teto, vencido 490 sem valores: o pedido grava total 490,00, sem o encargo (Q679)", Number(ped3T?.total) === 490, j(ped3T ?? null));
    const aprT3 = ped3T ? await Ap.aprovarPedidoDePagamentoAction(db, dono, ped3T.id) : null;
    check("teto, vencido 490 sem valores: aprovado no mesmo dia, paga 510,00",
      !!aprT3 && aprT3.ok && aprT3.data.paid?.cash_amount === 510 && (await dinheiroDaConta(cT3)) === 510, j(aprT3));

    const cT4 = await aPagar(fornE, 490, 10);
    const t4 = await pagar(fin, [cT4]);
    check("teto, em dia 490 sem encargo: paga direto, como antes",
      t4.ok && t4.data.waiting_approval === false && (await dinheiroDaConta(cT4)) === 490 && (await pedidosDe(cT4)).length === 0, j(t4));
    await limite(null);

    // ------------------------------------------------------------------ Seção 12: o pedido que quita paga os juros do dia (Q693, D12)
    console.log("\nSeção 12: pedido com juros automáticos aprovado em outro dia (Q693), teto 500,00, multa 4% e juros 1,225% ao mês");
    // Contas à mão, principal 490,00. Multa = 490 x 4% = 19,60.
    // No dia do pedido a conta venceu há 2 dias: juros = 490 x 1,225% / 30 x 2 = 0,40016..., 0,40. Para quitar: 510,00.
    // No "dia seguinte" (vencimento recuado um dia) são 3 dias: juros = 490 x 1,225% / 30 x 3 = 0,60025, 0,60. Para quitar: 510,20.
    await limite(500);
    const tokDono = await token(ownerRow.email);
    const rotaPedidos = () => import("@/app/api/v1/emporio/finance/payment-requests/route");
    const lerPedido = async (id: string, situacao = "pendente"): Promise<Dado> => {
      const m: Dado = await rotaPedidos();
      const req = new Request(`http://localhost/api/v1/emporio/finance/payment-requests?status=${situacao}`);
      const res = await withBearer(tokDono, (): Promise<Response> => m.GET(req));
      const corpo = (await res.json().catch(() => ({}))) as Dado;
      return Array.isArray(corpo?.data) ? corpo.data.find((x: Dado) => x.id === id) : undefined;
    };
    const pedirConta = async (nome: string, extra: (id: string) => Dado) => {
      const c = await aPagar(fornE, 490, -2);
      const r = await Dp.pagarDespesasAction(db, fin, { entry_ids: [c], from: { bank_account_id: conta }, ...extra(c) } as Dado);
      check(`${nome}: vira pedido`, r.ok && r.data.waiting_approval === true, j(r));
      const [p] = await pedidosDe(c);
      if (!p) throw new Error(`${nome}: pedido não criado: ${j(r)}`);
      return { c, id: p.id as string, p: p as Dado };
    };
    const envelhecer = (id: string) => prisma.financialEntry.update({ where: { id }, data: { due_date: new Date(`${diaIso(-3)}T00:00:00.000Z`) } });
    const aprovar = (id: string) => Ap.aprovarPedidoDePagamentoAction(db, dono, id);
    const cent = (v: unknown) => Math.round(Number(v ?? 0) * 100);
    const somas = async (id: string) => {
      const bs = await baixas(id);
      const soma = (f: (b: Dado) => unknown) => bs.reduce((s: number, b: Dado) => s + cent(f(b)), 0) / 100;
      return { n: bs.length, principal: soma((b) => b.amount), multa: soma((b) => b.fine_amount), juros: soma((b) => b.interest_amount), desconto: soma((b) => b.discount_amount) };
    };
    const movimentosDoPagamento = async (id: string) => {
      const ids = (await baixas(id)).map((b) => b.id);
      return prisma.cashMovement.findMany({ where: { tenant_id: t.id, financial_payment_id: { in: ids } } });
    };
    const saiuDe = (ms: Dado[], contaId: string) => ms.filter((m) => m.bank_account_id === contaId).reduce((s, m) => s + cent(m.amount), 0) / 100;
    const quitouCom = async (id: string, total: number, multa: number, juros: number) => {
      const s = await somas(id);
      const dinheiro = await dinheiroDaConta(id);
      const st = await status(id);
      return { ok: s.principal === 490 && s.desconto === 0 && s.multa === multa && s.juros === juros && dinheiro === total && st === "paid", detalhe: j({ ...s, dinheiro, st }) };
    };

    console.log("12a. quitar, aprovado no dia seguinte");
    const qa = await pedirConta("12a", (c) => ({ valores: [{ entry_id: c, amount: 510 }] }));
    check("12a: o pedido grava total 510,00", Number(qa.p.total) === 510, j(qa.p));
    await envelhecer(qa.c);
    const va = await lerPedido(qa.id);
    check("12a: a leitura traz total_today 510,20 e o total segue 510,00", va?.total_today === 510.2 && va?.total === 510, j(va ?? null));
    const apA = await aprovar(qa.id);
    check("12a: aprovado, a resposta diz paid.cash_amount 510,20", apA.ok && apA.data.paid?.cash_amount === 510.2, j(apA));
    const qA = await quitouCom(qa.c, 510.2, 19.6, 0.6);
    check("12a: saiu 510,20 (principal 490,00, multa 19,60, juros 0,60) e a conta não ficou com nada em aberto", qA.ok, qA.detalhe);
    const va2 = await lerPedido(qa.id, "decididos");
    check("12a: depois de decidido, total_today é nulo e o total segue 510,00", !!va2 && va2.total_today === null && va2.total === 510, j(va2 ?? null));

    console.log("12b. quitar, aprovado no mesmo dia");
    const qb = await pedirConta("12b", (c) => ({ valores: [{ entry_id: c, amount: 510 }] }));
    const vb = await lerPedido(qb.id);
    check("12b: total_today é igual ao total, 510,00", vb?.total_today === 510 && vb?.total === 510, j(vb ?? null));
    const apB = await aprovar(qb.id);
    const qB = await quitouCom(qb.c, 510, 19.6, 0.4);
    check("12b: aprovado no mesmo dia paga o total, 510,00, e quita", apB.ok && apB.data.paid?.cash_amount === 510 && qB.ok, `${j(apB)} ${qB.detalhe}`);

    console.log("12c. pedido parcial");
    // Dinheiro 505,00 (acima do teto, abaixo dos 510,00 de quitar). Com 3 dias na aprovação:
    // principal 485,01, multa 4% = 19,40, juros 485,01 x 1,225% / 30 x 3 = 0,59. Soma 505,00; sobra 4,99 em aberto.
    const qc = await pedirConta("12c", (c) => ({ valores: [{ entry_id: c, amount: 505 }] }));
    await envelhecer(qc.c);
    const vc = await lerPedido(qc.id);
    check("12c: parcial tem total_today nulo", !!vc && vc.total_today === null, j(vc ?? null));
    const apC = await aprovar(qc.id);
    const sC = await somas(qc.c);
    check("12c: paga exatamente os 505,00 guardados (principal 485,01, multa 19,40, juros 0,59) e a conta segue aberta",
      apC.ok && apC.data.paid?.cash_amount === 505 && (await dinheiroDaConta(qc.c)) === 505 && sC.principal === 485.01 && sC.multa === 19.4 && sC.juros === 0.59 && (await status(qc.c)) === "pending",
      j([apC, sC]));

    console.log("12d. juros e multa digitados");
    // Digitados: multa 25,00 e juros 5,00 (acima do calculado, sem dispensa): quitar = 490 + 25 + 5 = 520,00.
    const qd = await pedirConta("12d", (c) => ({ valores: [{ entry_id: c, amount: 520, fine: 25, interest: 5 }] }));
    await envelhecer(qd.c);
    const vd = await lerPedido(qd.id);
    check("12d: digitado tem total_today nulo", !!vd && vd.total_today === null, j(vd ?? null));
    const apD = await aprovar(qd.id);
    const qD = await quitouCom(qd.c, 520, 25, 5);
    check("12d: paga os valores guardados, 520,00 (multa 25,00 e juros 5,00)", apD.ok && apD.data.paid?.cash_amount === 520 && qD.ok, `${j(apD)} ${qD.detalhe}`);

    // Só a multa digitada (25,00), juros automáticos: quitar no dia = 490 + 25 + 0,40 = 515,40. Não é marcado.
    // Com 3 dias: principal 489,80 + multa 25,00 + juros 489,80 x 1,225% / 30 x 3 = 0,60 = 515,40; sobra 0,20.
    const qd2 = await pedirConta("12d2", (c) => ({ valores: [{ entry_id: c, amount: 515.4, fine: 25 }] }));
    await envelhecer(qd2.c);
    const vd2 = await lerPedido(qd2.id);
    check("12d2: só a multa digitada também tem total_today nulo", !!vd2 && vd2.total_today === null, j(vd2 ?? null));
    const apD2 = await aprovar(qd2.id);
    const sD2 = await somas(qd2.c);
    check("12d2: paga os 515,40 guardados (principal 489,80, multa 25,00, juros 0,60)",
      apD2.ok && apD2.data.paid?.cash_amount === 515.4 && (await dinheiroDaConta(qd2.c)) === 515.4 && sD2.principal === 489.8 && sD2.multa === 25 && sD2.juros === 0.6,
      j([apD2, sD2]));

    console.log("12e. o aberto mudou depois do pedido");
    const qe = await pedirConta("12e", (c) => ({ valores: [{ entry_id: c, amount: 510 }] }));
    await prisma.financialEntry.update({ where: { id: qe.c }, data: { amount: 500 } });
    const movAntes = await prisma.cashMovement.count({ where: { tenant_id: t.id } });
    const apE = await aprovar(qe.id);
    check("12e: recusa 409 PEDIDO_DESATUALIZADO em request_id", !apE.ok && apE.status === 409 && apE.code === "PEDIDO_DESATUALIZADO" && apE.field === "request_id", j(apE));
    const pE = await prisma.emporioPaymentRequest.findUnique({ where: { id: qe.id } });
    check("12e: nada foi gravado (sem baixa, sem movimento de caixa, conta e pedido pendentes)",
      (await baixas(qe.c)).length === 0 && (await prisma.cashMovement.count({ where: { tenant_id: t.id } })) === movAntes && (await status(qe.c)) === "pending" && pE?.status === "pendente",
      j(pE));

    console.log("12f. duas origens");
    const qf = await pedirConta("12f", (c) => ({
      from: undefined, valores: [{ entry_id: c, amount: 510 }],
      origens: [{ from: { bank_account_id: conta }, amount: 300 }, { from: { bank_account_id: conta2 }, amount: 210 }],
    }));
    await envelhecer(qf.c);
    const vf = await lerPedido(qf.id);
    check("12f: a leitura traz total_today 510,20", vf?.total_today === 510.2 && vf?.total === 510, j(vf ?? null));
    const apF = await aprovar(qf.id);
    check("12f: aprovado, paid.cash_amount 510,20", apF.ok && apF.data.paid?.cash_amount === 510.2, j(apF));
    const msF = await movimentosDoPagamento(qf.c);
    check("12f: a primeira origem leva a diferença (300,20) e a segunda fica com o guardado (210,00)",
      saiuDe(msF, conta) === 300.2 && saiuDe(msF, conta2) === 210, j([saiuDe(msF, conta), saiuDe(msF, conta2)]));
    const qF = await quitouCom(qf.c, 510.2, 19.6, 0.6);
    check("12f: a conta não ficou com nada em aberto", qF.ok, qF.detalhe);

    console.log("12g. pedido sem a marca (antigo): valores de quitar só com entry_id e amount");
    // Paga os 510,00 guardados. Com 3 dias: principal 489,81 + multa 19,59 + juros 0,60 = 510,00; sobra 0,19.
    const qg = await pedirConta("12g", (c) => ({ valores: [{ entry_id: c, amount: 510 }] }));
    await prisma.emporioPaymentRequest.update({
      where: { id: qg.id },
      data: { pay_input: { ...((qg.p.pay_input ?? {}) as Dado), valores: [{ entry_id: qg.c, amount: 510 }] } },
    });
    await envelhecer(qg.c);
    const vg = await lerPedido(qg.id);
    check("12g: sem a marca, total_today é nulo", !!vg && vg.total_today === null, j(vg ?? null));
    const apG = await aprovar(qg.id);
    const sG = await somas(qg.c);
    check("12g: paga o valor guardado, 510,00 (principal 489,81, multa 19,59, juros 0,60), como antes",
      apG.ok && apG.data.paid?.cash_amount === 510 && (await dinheiroDaConta(qg.c)) === 510 && sG.principal === 489.81 && sG.multa === 19.59 && sG.juros === 0.6 && (await status(qg.c)) === "pending",
      j([apG, sG]));

    console.log("12h. item marcado com outros encargos 30,00 e desconto 10,00");
    // No dia do pedido: 490 + 19,60 + 0,40 + 30 - 10 = 530,00. Com 3 dias: 490 + 19,60 + 0,60 + 30 - 10 = 530,20.
    const qh = await pedirConta("12h", (c) => ({
      valores: [{ entry_id: c, amount: 530, other_charges: 30, discount: 10, discount_reason: "Acordo 12h" }],
    }));
    check("12h: o pedido grava total 530,00", Number(qh.p.total) === 530, j(qh.p));
    await envelhecer(qh.c);
    const vh = await lerPedido(qh.id);
    check("12h: a leitura traz total_today 530,20", vh?.total_today === 530.2 && vh?.total === 530, j(vh ?? null));
    const apH = await aprovar(qh.id);
    const sH = await somas(qh.c);
    const outrosH = (await baixas(qh.c)).reduce((s: number, b: Dado) => s + cent(b.other_charges_amount), 0) / 100;
    check("12h: aprovado paga 530,20 (principal 490,00, multa 19,60, juros 0,60, outros 30,00, desconto 10,00) e quita",
      apH.ok && apH.data.paid?.cash_amount === 530.2 && (await dinheiroDaConta(qh.c)) === 530.2 && sH.principal === 490 && sH.multa === 19.6 && sH.juros === 0.6 &&
        outrosH === 30 && sH.desconto === 10 && (await status(qh.c)) === "paid",
      j([apH, sH, outrosH]));

    console.log("12i. item marcado pago em parte com cheque recebido");
    // Cheque de 200,00 do fiado. O cheque quita principal sem encargo (o repasse, anterior à D12, cobra juros e multa só
    // sobre o principal que sai em dinheiro): principal em dinheiro = 490 - 200 = 290.
    // No dia do pedido: 290 + multa 4% (11,60) + juros 290 x 1,225% / 30 x 2 = 0,2368, 0,24 = 301,84.
    // Com 3 dias: juros 290 x 1,225% / 30 x 3 = 0,35525, 0,36; o dinheiro é 301,96 e o cheque continua valendo 200,00.
    // Teto 400,00: o principal (dinheiro mais cheque, 490,00) passa dele; o dinheiro sozinho não passaria.
    const Rc = await import("@/lib/actions/emporio-receber");
    const rotaReceber = () => import("@/app/api/v1/emporio/receivables/receive/route");
    const { abrirTurnoDeTeste } = await import("./_emporio-turno");
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja1.id, number: 1 } });
    await abrirTurnoDeTeste(db, dono, loja1.id);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M172 cliente ${stamp}` } });
    const titulo = await Rc.criarContaAReceberAction(db, dono, {
      establishment_id: loja1.id, cost_center_id: receita, description: "Título M172", amount: 200,
      issued_on: new Date(`${diaIso(0)}T00:00:00.000Z`), customer_id: cliente.id,
      parcelas: [{ amount: 200, due_date: new Date(`${diaIso(5)}T00:00:00.000Z`) }],
    } as Dado);
    if (!titulo.ok) throw new Error(`título: ${j(titulo)}`);
    const recebido = await post(rotaReceber, "emporio/receivables/receive", tokDono, {
      establishment_id: loja1.id, operation_key: chave("fiado"), customer_id: cliente.id,
      linhas: [{
        method: "cheque", amount: 200,
        check: { number: "1721", bank: "Banco M172", agency: "0001", account: "12345-6", holder_name: "Emitente M172", holder_document: "529.982.247-25", good_for: diaIso(10) },
      }],
    });
    const chequeId = recebido.corpo?.data?.check_ids?.[0] as string | undefined;
    if (!chequeId) throw new Error(`cheque: ${recebido.status} ${j(recebido.corpo)}`);
    await limite(400);
    const qi = await pedirConta("12i", (c) => ({ check_ids: [chequeId], valores: [{ entry_id: c, amount: 301.84 }] }));
    check("12i: o pedido grava total 301,84 (o dinheiro)", Number(qi.p.total) === 301.84, j(qi.p));
    await envelhecer(qi.c);
    const vi = await lerPedido(qi.id);
    check("12i: a leitura traz total_today 301,96", vi?.total_today === 301.96 && vi?.total === 301.84, j(vi ?? null));
    const apI = await aprovar(qi.id);
    check("12i: aprovado, paid.cash_amount 301,96", apI.ok && apI.data.paid?.cash_amount === 301.96, j(apI));
    const sI = await somas(qi.c);
    const doCheque = (await baixas(qi.c)).filter((b) => b.method === "cheque");
    const valeuCheque = doCheque.reduce((s: number, b: Dado) => s + cent(b.amount) + cent(b.fine_amount) + cent(b.interest_amount) + cent(b.other_charges_amount) - cent(b.discount_amount), 0) / 100;
    const ch = await prisma.emporioCheck.findUnique({ where: { id: chequeId } });
    check("12i: o cheque sai pelo valor guardado (200,00) e fica repassado",
      valeuCheque === 200 && Number(ch?.amount) === 200 && ch?.status === "repassado", j([doCheque, ch]));
    check("12i: o dinheiro leva os juros do dia (301,96; principal 490,00, multa 11,60, juros 0,36) e a conta quita",
      (await dinheiroDaConta(qi.c)) === 301.96 && sI.principal === 490 && sI.multa === 11.6 && sI.juros === 0.36 && (await status(qi.c)) === "paid",
      j(sI));
    await limite(500);

    console.log("12j. só os juros digitados");
    // Juros 5,00 digitados (acima do calculado), multa do sistema: 490 + 19,60 + 5 = 514,60. A multa não cresce com o atraso.
    const qj = await pedirConta("12j", (c) => ({ valores: [{ entry_id: c, amount: 514.6, interest: 5 }] }));
    await envelhecer(qj.c);
    const vj = await lerPedido(qj.id);
    check("12j: só os juros digitados tem total_today nulo", !!vj && vj.total_today === null && vj.total === 514.6, j(vj ?? null));
    const apJ = await aprovar(qj.id);
    const qJ = await quitouCom(qj.c, 514.6, 19.6, 5);
    check("12j: paga os valores guardados, 514,60 (multa 19,60 e juros 5,00)", apJ.ok && apJ.data.paid?.cash_amount === 514.6 && qJ.ok, `${j(apJ)} ${qJ.detalhe}`);

    console.log("12k. o total do dia fica menor que o guardado por mais do que a primeira origem");
    // Pedido de 510,00 (490 + 19,60 + 0,40). Com a regra do fornecedor desligada, a conta pede 490,00: diferença de -20,00,
    // que entra na primeira origem. Com origens 10 + 500 a primeira ficaria em -10,00: recusa.
    // Controle, origens 500 + 10: a primeira fica em 480,00, a segunda em 10,00, total 490,00.
    await limite(500);
    const regraDoFornE = (active: boolean) =>
      prisma.emporioChargeRule.updateMany({ where: { tenant_id: t.id, supplier_id: fornE.id, side: "pagar" }, data: { active } });
    const pedirDuas = (nome: string, primeira: number, segunda: number) =>
      pedirConta(nome, (c) => ({
        from: undefined, valores: [{ entry_id: c, amount: 510 }],
        origens: [{ from: { bank_account_id: conta }, amount: primeira }, { from: { bank_account_id: conta2 }, amount: segunda }],
      }));
    const qk = await pedirDuas("12k", 10, 500);
    const qk2 = await pedirDuas("12k controle", 500, 10);
    await regraDoFornE(false);
    try {
      const vk = await lerPedido(qk.id);
      check("12k: a leitura traz total_today nulo e o total segue 510,00", !!vk && vk.total_today === null && vk.total === 510, j(vk ?? null));
      const movK = await prisma.cashMovement.count({ where: { tenant_id: t.id } });
      const apK = await aprovar(qk.id);
      check("12k: aprovar recusa 409 PEDIDO_DESATUALIZADO em request_id",
        !apK.ok && apK.status === 409 && apK.code === "PEDIDO_DESATUALIZADO" && apK.field === "request_id", j(apK));
      const pK = await prisma.emporioPaymentRequest.findUnique({ where: { id: qk.id } });
      check("12k: nada foi gravado (sem baixa, sem movimento de caixa, conta e pedido pendentes)",
        (await baixas(qk.c)).length === 0 && (await prisma.cashMovement.count({ where: { tenant_id: t.id } })) === movK &&
          (await status(qk.c)) === "pending" && pK?.status === "pendente",
        j(pK));

      const vk2 = await lerPedido(qk2.id);
      check("12k controle: total_today 490,00", vk2?.total_today === 490 && vk2?.total === 510, j(vk2 ?? null));
      const apK2 = await aprovar(qk2.id);
      const msK = await movimentosDoPagamento(qk2.c);
      const sK = await somas(qk2.c);
      check("12k controle: paga 490,00 (480,00 da primeira origem e 10,00 da segunda) e quita",
        apK2.ok && apK2.data.paid?.cash_amount === 490 && saiuDe(msK, conta) === 480 && saiuDe(msK, conta2) === 10 &&
          sK.principal === 490 && sK.multa === 0 && sK.juros === 0 && (await status(qk2.c)) === "paid",
        j([apK2, saiuDe(msK, conta), saiuDe(msK, conta2), sK]));
    } finally {
      await regraDoFornE(true);
    }
    await limite(null);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }
  console.log(falhas === 0 ? "\n✅ M172 passou" : `\n❌ M172: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
