import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M171: Módulo 39 (Empório), Documento Mestre, Entrega 4c-3, Task 3: juros e multa automáticos ao RECEBER (C97 a C99, C102).
 * Roda: `npm run test:m171`
 *
 * Os três caminhos de baixa (receberFiadoAction no formato antigo, receberPorLinhas e liquidarEmLoteAction) passam pelo
 * conferente. Desligado grava o que sempre gravou; ligado, os encargos entram sozinhos e saem do dinheiro antes do principal.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💸 M171: Módulo 39 (Empório), Entrega 4c-3: juros e multa ao receber\n");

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
const chave = (p: string) => `m171-${p}-${stamp}-${(seq += 1)}`;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { papelFinanceiro, vincularTodas } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Lote = await import("@/lib/actions/emporio-lote");
  const Est = await import("@/lib/actions/emporio-estornos");
  const Enc = await import("@/lib/actions/emporio-encontro");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const hash = await bcrypt.hash(SENHA, 4);

  try {
    const t = await prisma.tenant.create({
      data: { name: `M171 A ${stamp}`, document: `M171A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const emp1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Matriz M171" } });
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 1 M171", company_id: emp1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M171 ${suf}`, email: `m171-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const finRow = await mkUser("fin", "OPERADOR", { ...papelFinanceiro(), emporio_keys: [] });
    const cxRow = await mkUser("cx", "OPERADOR", { emporio_role: "caixa", emporio_only: true, emporio_keys: [] });
    await vincularTodas(prisma as Dado, t.id, [cxRow.id], [loja1.id]);
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const fin = { id: finRow.id as string, role: "OPERADOR" as const };
    const caixa = { id: cxRow.id as string, role: "OPERADOR" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokCx = await token(cxRow.email);

    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const diaIso = (k: number) => diaBr(somaDias(k));

    const contaR = await Cx.criarContaAction(db, dono, { name: `M171 Banco ${stamp}`, bank: "Banco M171" });
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const conta = contaR.data.id as string;
    const pixR = await Cx.definirContaPixAction(db, dono, loja1.id, { bank_account_id: conta });
    if (!pixR.ok) throw new Error(`pix: ${j(pixR)}`);

    const cliente = (nome: string, document: string | null = null) =>
      prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M171 ${nome}`, phone: "(65) 99999-1234", document } });
    const aReceber = async (cli: Dado, valor: number, vencDias: number) => {
      const r = await Rc.criarContaAReceberAction(db, dono, {
        establishment_id: loja1.id, cost_center_id: receita, description: "Título M171", amount: valor,
        issued_on: new Date(`${diaIso(Math.min(0, vencDias))}T00:00:00.000Z`),
        parcelas: [{ amount: valor, due_date: new Date(`${diaIso(vencDias)}T00:00:00.000Z`) }], customer_id: cli.id,
      } as Dado);
      if (!r.ok) throw new Error(`conta a receber: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const baixas = (entryId: string) => prisma.financialPayment.findMany({ where: { entry_id: entryId, amount: { gt: 0 } }, orderBy: { created_at: "asc" } });
    const dinheiroDe = async (paymentId: string) => {
      const ms = await prisma.cashMovement.findMany({ where: { financial_payment_id: paymentId } });
      return ms.reduce((s, m) => s + Math.round(Number(m.amount) * 100), 0) / 100;
    };
    const regraEmpresa = (active: boolean, fine = 0, juros = 0, grace = 0) =>
      prisma.emporioChargeRule.upsert({
        where: { tenant_id_company_id_side: { tenant_id: t.id, company_id: emp1.id, side: "receber" } },
        update: { active, fine_pct: fine, interest_month_pct: juros, grace_days: grace },
        create: { tenant_id: t.id, company_id: emp1.id, side: "receber", active, fine_pct: fine, interest_month_pct: juros, grace_days: grace },
      });
    const camposNulos = (p: Dado) =>
      p.interest_calculated_amount === null && p.fine_calculated_amount === null && p.charges_rule_source === null && p.charges_days_late === null && p.charges_waiver_reason === null;

    const receberAntigo = (ator: Dado, corpo: Dado) =>
      Cx.receberFiadoAction(db, ator, { operation_key: chave("ant"), establishment_id: loja1.id, kind: "pix", bank_account_id: conta, ...corpo } as Dado);
    const receberLinhas = (ator: Dado, cli: Dado, linhas: Dado[]) =>
      Cx.receberPorLinhas(db, ator, { operation_key: chave("lin"), establishment_id: loja1.id, customer_id: cli.id, linhas } as Dado);
    const lote = (ator: Dado, linhas: Dado[]) =>
      Lote.liquidarEmLoteAction(db, ator, { kind: "receber", operation_key: chave("lot"), establishment_id: loja1.id, linhas } as Dado);

    // ------------------------------------------------------------------ Seção 1: desligado não muda nada
    for (const [fase, ligar] of [["sem regra", false], ["regra da empresa desligada", true]] as const) {
      console.log(`\nSeção 1 (${fase}): fiado vencido há 40 dias, pelos três caminhos`);
      if (ligar) await regraEmpresa(false, 2, 1, 0);
      const c1 = await cliente(`D1 ${fase}`);
      const c2 = await cliente(`D2 ${fase}`);
      const c3 = await cliente(`D3 ${fase}`);
      const t1 = await aReceber(c1, 1000, -40);
      const t2 = await aReceber(c2, 1000, -40);
      const t3 = await aReceber(c3, 1000, -40);
      const r1 = await receberAntigo(dono, { customer_id: c1.id, amount: 1000, entry_id: t1 });
      const r2 = await receberLinhas(dono, c2, [{ entry_id: t2, method: "pix", amount: 1000, bank_account_id: conta }]);
      const r3 = await lote(dono, [{ customer_id: c3.id, entry_id: t3, method: "pix", amount: 1000, bank_account_id: conta }]);
      check(`${fase}: as três baixas passam`, r1.ok && r2.ok && r3.ok, j([r1, r2, r3].filter((r) => !r.ok)));
      for (const [nome, id] of [["receberFiadoAction", t1], ["receberPorLinhas", t2], ["liquidarEmLoteAction", t3]] as const) {
        const [p, ...resto] = await baixas(id);
        check(`${fase}, ${nome}: uma baixa de 1.000,00, juros e multa nulos e os campos da C93 nulos`,
          !!p && resto.length === 0 && num(p.amount) === 1000 && p.interest_amount === null && p.fine_amount === null && camposNulos(p), j(p));
        check(`${fase}, ${nome}: o dinheiro movido é 1.000,00`, !!p && (await dinheiroDe(p.id)) === 1000);
      }
    }

    // ------------------------------------------------------------------ Seção 2: ligado, parcial seguido de parcial
    console.log("\nSeção 2: empresa com multa 2%, juros 1% e carência 0");
    await regraEmpresa(true, 2, 1, 0);
    const cP = await cliente("Parcial");
    const tP = await aReceber(cP, 1000, -10);
    const p1 = await receberAntigo(caixa, { customer_id: cP.id, amount: 409.33, entry_id: tP });
    check("o caixa recebe 409,33 sem mandar juros nem multa", p1.ok, j(p1));
    const [b1] = await baixas(tP);
    check("principal 400,00, multa 8,00 e juros 1,33", !!b1 && num(b1.amount) === 400 && num(b1.fine_amount) === 8 && num(b1.interest_amount) === 1.33, j(b1));
    check("os campos da C93: calculado 8,00 e 1,33, origem empresa, 10 dias, sem dispensa",
      !!b1 && num(b1.fine_calculated_amount) === 8 && num(b1.interest_calculated_amount) === 1.33 && b1.charges_rule_source === "empresa" && b1.charges_days_late === 10 && b1.charges_waiver_reason === null, j(b1));
    check("o dinheiro movido é 409,33", !!b1 && (await dinheiroDe(b1.id)) === 409.33);
    check("a conta segue aberta (falta 600,00)", (await prisma.financialEntry.findUnique({ where: { id: tP } }))?.status === "pending");

    // O mesmo título 30 dias mais velho: a segunda baixa conta 40 dias de atraso.
    await prisma.financialEntry.update({ where: { id: tP }, data: { due_date: new Date(`${diaIso(-40)}T00:00:00.000Z`) } });
    const p2 = await receberAntigo(caixa, { customer_id: cP.id, amount: 620, entry_id: tP });
    check("o restante com 40 dias, dinheiro 620,00", p2.ok, j(p2));
    const bs = await baixas(tP);
    const b2 = bs[1];
    check("principal 600,00, multa 12,00 e juros 8,00, 40 dias",
      !!b2 && num(b2.amount) === 600 && num(b2.fine_amount) === 12 && num(b2.interest_amount) === 8 && b2.charges_days_late === 40, j(b2));
    check("o dinheiro movido da segunda é 620,00", !!b2 && (await dinheiroDe(b2.id)) === 620);
    const multaTotal = bs.reduce((s, b) => s + Math.round(Number(b.fine_amount) * 100), 0) / 100;
    check("a multa total das duas baixas é 20,00 (2% do principal total) e o título quitou",
      multaTotal === 20 && (await prisma.financialEntry.findUnique({ where: { id: tP } }))?.status === "paid", String(multaTotal));

    // ------------------------------------------------------------------ Seção 3: dispensa
    console.log("\nSeção 3: dispensa de juros e multa");
    const cD = await cliente("Dispensa");
    const tD = await aReceber(cD, 1000, -40);
    const antes = await prisma.financialPayment.count({ where: { tenant_id: t.id } });
    const dCx = await receberAntigo(caixa, { customer_id: cD.id, amount: 100, entry_id: tD, valores: [{ entry_id: tD, interest: 0 }] });
    check("o caixa manda interest 0: CHARGES_WAIVER_NOT_ALLOWED 403 em interest", !dCx.ok && dCx.status === 403 && dCx.code === "CHARGES_WAIVER_NOT_ALLOWED" && dCx.field === "interest", j(dCx));
    check("nada foi gravado", (await prisma.financialPayment.count({ where: { tenant_id: t.id } })) === antes);
    const dSem = await receberAntigo(fin, { customer_id: cD.id, amount: 100, entry_id: tD, valores: [{ entry_id: tD, interest: 0 }] });
    check("o financeiro manda interest 0 sem motivo: CHARGES_WAIVER_REASON_REQUIRED 422 em charges_waiver_reason",
      !dSem.ok && dSem.status === 422 && dSem.code === "CHARGES_WAIVER_REASON_REQUIRED" && dSem.field === "charges_waiver_reason", j(dSem));
    check("ainda nada gravado", (await prisma.financialPayment.count({ where: { tenant_id: t.id } })) === antes);
    const dOk = await receberAntigo(fin, { customer_id: cD.id, amount: 100, entry_id: tD, valores: [{ entry_id: tD, interest: 0, charges_waiver_reason: "Cliente antigo" }] });
    check("com motivo passa", dOk.ok, j(dOk));
    const [bD] = await baixas(tD);
    check("grava charges_waiver_reason, juros aplicado nulo, juros calculado maior que zero e a multa automática",
      !!bD && bD.charges_waiver_reason === "Cliente antigo" && bD.interest_amount === null && Number(bD.interest_calculated_amount) > 0 &&
        Number(bD.fine_amount) > 0 && num(bD.fine_amount) === num(bD.fine_calculated_amount), j(bD));
    const hist = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "encargos.dispensa", target_id: tD } });
    check("o Histórico tem encargos.dispensa, uma vez, com o motivo", hist.length === 1 && hist[0].summary.includes("Cliente antigo"), j(hist));
    const dLinha = await receberLinhas(caixa, cD, [{ entry_id: tD, method: "pix", amount: 50, bank_account_id: conta, fine: 0 }]);
    check("por linha: o caixa manda fine 0 e recebe a mesma recusa em fine", !dLinha.ok && dLinha.code === "CHARGES_WAIVER_NOT_ALLOWED" && dLinha.field === "fine", j(dLinha));

    // ------------------------------------------------------------------ Seção 4: distribuição sem entry_id
    console.log("\nSeção 4: dinheiro distribuído do mais antigo ao mais novo");
    const cX = await cliente("Distribuição 1");
    const xA = await aReceber(cX, 500, -40);
    const xB = await aReceber(cX, 500, -20);
    const xC = await aReceber(cX, 500, 10);
    const dist1 = await receberLinhas(caixa, cX, [{ method: "pix", amount: 1000, bank_account_id: conta }]);
    check("1.000,00 sem entry_id passa", dist1.ok, j(dist1));
    const [pA] = await baixas(xA);
    const [pB] = await baixas(xB);
    check("o título mais antigo quita com os encargos dele: principal 500, multa 10,00, juros 6,67",
      !!pA && num(pA.amount) === 500 && num(pA.fine_amount) === 10 && num(pA.interest_amount) === 6.67, j(pA));
    const principalB = Math.round(Number(pB?.amount) * 100);
    const multaB = Math.round(Number(pB?.fine_amount) * 100);
    check("o segundo leva o dinheiro que sobrou (483,33): principal parcial, multa de 2% do principal dele",
      !!pB && principalB > 0 && principalB < 50000 && multaB === Math.round((principalB * 2) / 100), j(pB));
    const dinA = await dinheiroDe(pA.id);
    const dinB = await dinheiroDe(pB.id);
    check("os encargos saíram do dinheiro antes do principal: o dinheiro das duas baixas soma 1.000,00", Math.round((dinA + dinB) * 100) === 100000, `${dinA} + ${dinB}`);
    check("o título a vencer não recebeu nada", (await baixas(xC)).length === 0);

    const cY = await cliente("Distribuição 2");
    const yA = await aReceber(cY, 500, -40);
    const yB = await aReceber(cY, 500, -20);
    const yC = await aReceber(cY, 500, 10);
    const dist2 = await receberLinhas(caixa, cY, [{ method: "pix", amount: 1530, bank_account_id: conta }]);
    check("1.530,00 quita os três", dist2.ok, j(dist2));
    const [qA] = await baixas(yA);
    const [qB] = await baixas(yB);
    const [qC] = await baixas(yC);
    check("A: 500 + multa 10,00 + juros 6,67", !!qA && num(qA.amount) === 500 && num(qA.fine_amount) === 10 && num(qA.interest_amount) === 6.67, j(qA));
    check("B: 500 + multa 10,00 + juros 3,33", !!qB && num(qB.amount) === 500 && num(qB.fine_amount) === 10 && num(qB.interest_amount) === 3.33, j(qB));
    check("C (a vencer): 500, sem encargo e campos da C93 nulos", !!qC && num(qC.amount) === 500 && qC.fine_amount === null && qC.interest_amount === null && camposNulos(qC), j(qC));
    check("o dinheiro total das três baixas é 1.530,00",
      Math.round(((await dinheiroDe(qA.id)) + (await dinheiroDe(qB.id)) + (await dinheiroDe(qC.id))) * 100) === 153000);

    // ------------------------------------------------------------------ Seção 5: carência
    console.log("\nSeção 5: carência");
    const cG = await cliente("Carência");
    const tG = await aReceber(cG, 1000, -10);
    await prisma.emporioChargeRule.create({ data: { tenant_id: t.id, entry_id: tG, side: "receber", active: true, fine_pct: 2, interest_month_pct: 1, grace_days: 15 } });
    const rG = await receberAntigo(caixa, { customer_id: cG.id, amount: 1000, entry_id: tG });
    const [pG] = await baixas(tG);
    check("dentro da carência: sem encargo e campos da C93 nulos (nada de calculado 0)",
      rG.ok && !!pG && num(pG.amount) === 1000 && pG.fine_amount === null && pG.interest_amount === null && camposNulos(pG), j(pG));

    // ------------------------------------------------------------------ Seção 6: estorno e nova baixa
    console.log("\nSeção 6: estorno e nova baixa");
    const cE = await cliente("Estorno");
    const tE = await aReceber(cE, 1000, -10);
    const e1 = await receberAntigo(caixa, { customer_id: cE.id, amount: 1023.33, entry_id: tE });
    check("a baixa de 10 dias: principal 1.000,00, multa 20,00, juros 3,33", e1.ok, j(e1));
    const [be1] = await baixas(tE);
    check("os encargos da primeira: multa 20,00, juros 3,33, 10 dias", !!be1 && num(be1.fine_amount) === 20 && num(be1.interest_amount) === 3.33 && be1.charges_days_late === 10, j(be1));
    const est = await Est.estornarLiquidacaoAction(db, dono, (e1.ok ? e1.data.settlement_id : null) ?? "", { operation_key: chave("est"), reason: "Valor errado" });
    check("estorna a liquidação", est.ok, j(est));
    check("o título reabre", (await prisma.financialEntry.findUnique({ where: { id: tE } }))?.status === "pending");
    // Mais tarde: a data de hoje fica 30 dias mais longe do vencimento (o vencimento recua).
    await prisma.financialEntry.update({ where: { id: tE }, data: { due_date: new Date(`${diaIso(-40)}T00:00:00.000Z`) } });
    const e2 = await receberAntigo(caixa, { customer_id: cE.id, amount: 1033.33, entry_id: tE });
    check("receber de novo, 40 dias depois do vencimento", e2.ok, j(e2));
    const novas = (await baixas(tE)).filter((b) => b.id !== be1.id);
    check("a nova baixa calcula sobre a data nova: 40 dias, multa 20,00 e juros 13,33",
      novas.length === 1 && novas[0].charges_days_late === 40 && num(novas[0].fine_amount) === 20 && num(novas[0].interest_amount) === 13.33, j(novas));

    // ------------------------------------------------------------------ Seção 7: pela rota
    console.log("\nSeção 7: pela rota (juros e multa omitidos seguem omitidos)");
    const rotaReceber = await import("@/app/api/v1/emporio/receivables/receive/route");
    const postar = async (tok: string, corpo: unknown) => {
      const req = new Request("http://localhost/api/v1/emporio/receivables/receive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const res = await withBearer(tok, (): Promise<Response> => rotaReceber.POST(req));
      return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
    };
    const cR = await cliente("Rota");
    const tR = await aReceber(cR, 1000, -10);
    const zero = await postar(tokCx, { operation_key: chave("rota0"), establishment_id: loja1.id, customer_id: cR.id, linhas: [{ entry_id: tR, method: "pix", amount: 100, bank_account_id: conta, interest: 0 }] });
    check("a rota repassa interest 0 e o caixa recebe 403 CHARGES_WAIVER_NOT_ALLOWED em interest",
      zero.status === 403 && zero.corpo?.error?.code === "CHARGES_WAIVER_NOT_ALLOWED" && zero.corpo?.error?.field === "interest", j(zero));
    const omitido = await postar(tokCx, { operation_key: chave("rota1"), establishment_id: loja1.id, customer_id: cR.id, linhas: [{ entry_id: tR, method: "pix", amount: 409.33, bank_account_id: conta }] });
    check("a rota com juros e multa omitidos passa e cobra os automáticos", omitido.status === 201, j(omitido));
    const [bR] = await baixas(tR);
    check("a baixa da rota: principal 400,00, multa 8,00, juros 1,33", !!bR && num(bR.amount) === 400 && num(bR.fine_amount) === 8 && num(bR.interest_amount) === 1.33, j(bR));

    // ------------------------------------------------------------------ Seção 8: encontro de contas
    console.log("\nSeção 8: encontro de contas segue sem encargo (C79)");
    const cN = await cliente("Encontro", "12345678909");
    const fN = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "M171 Encontro ME", document: "12345678909" } });
    const tN = await aReceber(cN, 100, -40);
    const pagN = await Dp.criarContaAvulsaAction(db, dono, {
      establishment_id: loja1.id, description: "Conta M171", amount: 100, due_date: new Date(`${diaIso(-40)}T00:00:00.000Z`), status: "pending",
      emporio_supplier_id: fN.id, cost_center_id: despesa,
    });
    if (!pagN.ok) throw new Error(`conta avulsa: ${j(pagN)}`);
    const enc = await Enc.compensarClienteFornecedorAction(db, dono, {
      operation_key: chave("enc"), company_id: emp1.id, customer_id: cN.id, supplier_id: fN.id,
      receivables: [{ entry_id: tN, amount: 100 }], payables: [{ entry_id: pagN.data.entry.entry_id, amount: 100 }],
    });
    check("o encontro de 100,00 passa com a regra ligada e o título vencido há 40 dias", enc.ok, j(enc));
    const [bN] = await baixas(tN);
    check("a baixa do encontro: 100,00, sem juros, sem multa e campos da C93 nulos", !!bN && num(bN.amount) === 100 && bN.fine_amount === null && bN.interest_amount === null && camposNulos(bN), j(bN));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }
  console.log(falhas === 0 ? "\n✅ M171 passou" : `\n❌ M171: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
