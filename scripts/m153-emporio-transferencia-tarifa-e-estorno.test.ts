import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M153: Módulo 39 (Empório), Documento Mestre, Entrega 4a, Tarefa 4: a transferência com tarifa, comprovante e estorno
 * (C32, C33, C36, rulings R2 e R3).
 * Roda: `npm run test:m153`
 *
 * O que está sob prova passa pelas ROTAS `cash/transfers` e `cash/transfers/[id]/reverse` (Request construído com
 * token); as fixtures usam action e prisma. O saldo é sempre a soma dos movimentos, lida direto do banco.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏦 M153: Módulo 39 (Empório), Entrega 4a: transferência com tarifa, comprovante e estorno\n");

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
const chave = (p: string) => `m153-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

async function postar(tok: string, rota: () => Promise<Dado>, url: string, corpo: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function lerGet(tok: string, rota: () => Promise<Dado>, url: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const res = await withBearer(tok, (): Promise<Response> => m.GET(new Request(`http://localhost/api/v1/${url}`, { method: "GET" })));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    transferir: () => import("@/app/api/v1/emporio/cash/transfers/route"),
    estornar: () => import("@/app/api/v1/emporio/cash/transfers/[id]/reverse/route"),
    extrato: () => import("@/app/api/v1/emporio/finance/statement/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M153 A ${stamp}`, document: `M153A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M153" } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M153" } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M153", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const noTarifas = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "tarifas_bancarias"))) as string;
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M153 own", email: `m153-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, ...extra } });
    const mkConta = async (n: string, empresaId: string, saldo: number, quando: Date = new Date()) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M153 ${n} ${stamp}`, company_id: empresaId } });
      if (saldo > 0) await mov({ bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: quando });
      return c;
    };
    const somar = async (onde: Dado) => {
      const ms = (await P.cashMovement.findMany({ where: onde })) as Dado[];
      return ms.reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * Math.round(Number(m.amount) * 100), 0) / 100;
    };
    const saldoConta = (id: string) => somar({ bank_account_id: id });
    const saldoGer = (id: string) => somar({ manager_establishment_id: id });
    const contarMov = () => P.cashMovement.count({ where: { tenant_id: t.id } });

    const conta1 = await mkConta("conta 1", empresa1.id, 1000);
    const conta2 = await mkConta("conta 2", empresa1.id, 0);
    const conta3 = await mkConta("conta 3", empresa1.id, 100);
    const conta4 = await mkConta("conta 4", empresa1.id, 0);
    await mov({ manager_establishment_id: lojaA.id, direction: "entrada", amount: 300, origin: "implantacao", occurred_at: new Date() });

    const transferir = (corpo: Dado) => postar(tok, R.transferir, "emporio/cash/transfers", corpo);
    const estornar = (id: string, corpo: Dado) => postar(tok, R.estornar, `emporio/cash/transfers/${id}/reverse`, corpo, id);

    // ------------------------------------------------------------------ seção 1: a tarifa
    console.log("1. a tarifa");
    const k1 = chave("t1");
    const t1 = await transferir({ operation_key: k1, from: { bank_account_id: conta1.id }, to: { bank_account_id: conta2.id }, amount: 100, fee_amount: 5, receipt_ref: "COMP-0001" });
    check("transferência com tarifa: 201", t1.status === 201, j(t1.corpo));
    const tr1 = t1.corpo?.data;
    const feeId = tr1?.fee_entry_id as string;
    const fee = feeId ? await P.financialEntry.findFirst({ where: { id: feeId } }) : null;
    check(
      "tarifa_vira_despesa_paga_no_no_de_tarifas: despesa paga de 5 no nó tarifas_bancarias, na loja da empresa da conta",
      !!fee && fee.entry_type === "expense" && fee.status === "paid" && Number(fee.amount) === 5 && fee.emporio_cost_center_id === noTarifas && fee.establishment_id === lojaA.id,
      j(fee),
    );
    const ligada = await P.cashTransfer.findFirst({ where: { id: tr1?.id } });
    check("a transferência guarda fee_entry_id", ligada?.fee_entry_id === feeId && !!feeId);
    const baixaFee = feeId ? await P.financialPayment.findMany({ where: { entry_id: feeId } }) : [];
    const movFee = baixaFee.length ? await P.cashMovement.findMany({ where: { financial_payment_id: { in: baixaFee.map((b: Dado) => b.id) } } }) : [];
    check("a tarifa saiu da conta de origem (um movimento de saída de 5)", movFee.length === 1 && movFee[0].direction === "saida" && Number(movFee[0].amount) === 5 && movFee[0].bank_account_id === conta1.id, j(movFee));
    check("saldos: origem 1000-100-5 = 895, destino 100", (await saldoConta(conta1.id)) === 895 && (await saldoConta(conta2.id)) === 100, `${await saldoConta(conta1.id)} ${await saldoConta(conta2.id)}`);
    check("a view mostra a tarifa", tr1?.fee_amount === 5, j(tr1));

    const gerencia = await transferir({ operation_key: chave("tg"), from: { manager_establishment_id: lojaA.id }, to: { bank_account_id: conta2.id }, amount: 10, fee_amount: 1 });
    check("tarifa_de_origem_gaveta_recusa_field_fee_amount: origem gerência com tarifa recusa 422 em fee_amount", erroDe(gerencia, 422, "fee_amount"), j(gerencia.corpo));
    check("e nada foi gravado", (await saldoGer(lojaA.id)) === 300);
    const negativa = await transferir({ operation_key: chave("tn"), from: { bank_account_id: conta1.id }, to: { bank_account_id: conta2.id }, amount: 10, fee_amount: -2 });
    check("tarifa negativa recusa 422 em fee_amount", erroDe(negativa, 422, "fee_amount"), j(negativa.corpo));

    // saldo negativo olha valor mais tarifa
    const antes3 = await contarMov();
    const k3 = chave("t3");
    const t3a = await transferir({ operation_key: k3, from: { bank_account_id: conta3.id }, to: { bank_account_id: conta2.id }, amount: 98, fee_amount: 5 });
    check(
      "saldo_negativo_olha_valor_mais_tarifa: 98 cabe em 100, mas 98+5 não: pede confirmação com o saldo resultante -3",
      erroDe(t3a, 409, "amount", "SALDO_NEGATIVO_CONFIRMAR") && t3a.corpo?.error?.details?.saldo_resultante === -3,
      j(t3a.corpo),
    );
    check("nada gravado sem a confirmação", (await contarMov()) === antes3 && (await saldoConta(conta3.id)) === 100);
    const t3b = await transferir({ operation_key: k3, from: { bank_account_id: conta3.id }, to: { bank_account_id: conta2.id }, amount: 98, fee_amount: 5, confirmar_saldo_negativo: true });
    check("com a confirmação segue, e a conta fica em -3", t3b.status === 201 && (await saldoConta(conta3.id)) === -3, j(t3b.corpo));

    // ------------------------------------------------------------------ seção 2: a tarifa em empresa com várias lojas
    console.log("\n2. a loja da tarifa");
    const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja B M153", company_id: empresa1.id } });
    const lojaX = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja X M153", company_id: empresa2.id } });
    const antes2 = await contarMov();
    const semLoja = await transferir({ operation_key: chave("tl"), from: { bank_account_id: conta1.id }, to: { bank_account_id: conta2.id }, amount: 10, fee_amount: 1 });
    check("tarifa_com_varias_lojas_sem_loja_recusa_field_fee_establishment_id", erroDe(semLoja, 422, "fee_establishment_id"), j(semLoja.corpo));
    check("e nada foi gravado", (await contarMov()) === antes2);
    const outraEmp = await transferir({ operation_key: chave("tx"), from: { bank_account_id: conta1.id }, to: { bank_account_id: conta2.id }, amount: 10, fee_amount: 1, fee_establishment_id: lojaX.id });
    check("tarifa_de_loja_de_outra_empresa_recusa: EMPRESAS_DIFERENTES em fee_establishment_id", erroDe(outraEmp, 409, "fee_establishment_id", "EMPRESAS_DIFERENTES"), j(outraEmp.corpo));
    const comLoja = await transferir({ operation_key: chave("tb"), from: { bank_account_id: conta1.id }, to: { bank_account_id: conta2.id }, amount: 10, fee_amount: 1, fee_establishment_id: lojaB.id });
    const feeB = comLoja.corpo?.data?.fee_entry_id ? await P.financialEntry.findFirst({ where: { id: comLoja.corpo.data.fee_entry_id } }) : null;
    check("com a loja informada, a tarifa vai para ela", comLoja.status === 201 && feeB?.establishment_id === lojaB.id, j(comLoja.corpo));

    // ------------------------------------------------------------------ seção 3: o comprovante
    console.log("\n3. o comprovante");
    check("comprovante_aparece_na_transferencia: na resposta", tr1?.receipt_ref === "COMP-0001", j(tr1));
    const rep1 = await transferir({ operation_key: k1, from: { bank_account_id: conta1.id }, to: { bank_account_id: conta2.id }, amount: 100, fee_amount: 5, receipt_ref: "COMP-0001" });
    check("na repetição da chave também (200)", rep1.status === 200 && rep1.corpo?.data?.receipt_ref === "COMP-0001" && rep1.corpo?.data?.fee_amount === 5, j(rep1.corpo));
    check("e gravado", ligada?.receipt_ref === "COMP-0001");
    const longo = await transferir({ operation_key: chave("tc"), from: { bank_account_id: conta1.id }, to: { bank_account_id: conta2.id }, amount: 1, receipt_ref: "x".repeat(61) });
    check("comprovante de mais de 60 caracteres recusa 422 em receipt_ref", erroDe(longo, 422, "receipt_ref"), j(longo.corpo));

    // ------------------------------------------------------------------ seção 4: o estorno
    console.log("\n4. o estorno");
    const semMotivo = await estornar(tr1.id, { operation_key: chave("e0") });
    check("estorno_sem_motivo_recusa: 422 em reason", erroDe(semMotivo, 422, "reason"), j(semMotivo.corpo));
    const kE = chave("e1");
    const antesE = await contarMov();
    const e1 = await estornar(tr1.id, { operation_key: kE, reason: "Valor errado" });
    check("estorno: 201", e1.status === 201, j(e1.corpo));
    check(
      "estorno_volta_os_saldos_exatos: o destino devolveu os 100 (sobram os 98 de uma e os 10 de outra) e a origem recuperou os 105",
      (await saldoConta(conta2.id)) === 108 && (await saldoConta(conta1.id)) === 989,
      `${await saldoConta(conta2.id)} ${await saldoConta(conta1.id)}`,
    );
    const movsEstorno = await P.cashMovement.findMany({ where: { cash_transfer_id: tr1.id } });
    const inversos = movsEstorno.filter((m: Dado) => (m.notes ?? "").startsWith("Estorno da transferência: Valor errado"));
    check("os dois movimentos inversos levam a nota e a origem transferencia", inversos.length === 2 && inversos.every((m: Dado) => m.origin === "transferencia"), j(movsEstorno.map((m: Dado) => [m.direction, m.notes])));
    check(
      "o inverso da origem é entrada de 100 na conta 1 e o do destino é saída de 100 na conta 2",
      inversos.some((m: Dado) => m.bank_account_id === conta1.id && m.direction === "entrada" && Number(m.amount) === 100) &&
        inversos.some((m: Dado) => m.bank_account_id === conta2.id && m.direction === "saida" && Number(m.amount) === 100),
    );
    const feeDepois = await P.financialEntry.findFirst({ where: { id: feeId } });
    const baixasDepois = await P.financialPayment.findMany({ where: { entry_id: feeId } });
    check(
      "estorno_estorna_a_tarifa_uma_vez: despesa cancelada, uma baixa positiva e uma negativa",
      feeDepois?.status === "cancelled" && baixasDepois.filter((b: Dado) => Number(b.amount) > 0).length === 1 && baixasDepois.filter((b: Dado) => Number(b.amount) < 0).length === 1,
      j(baixasDepois.map((b: Dado) => Number(b.amount))),
    );
    // O saldo exato da conta 1: 1000 - (100+5 estornado) - (10+1 da loja B) = 989.
    check("saldo exato da conta 1: 1000 - 11 (a transferência da loja B) = 989", (await saldoConta(conta1.id)) === 989, String(await saldoConta(conta1.id)));
    check("o movimento do estorno e o da tarifa estornada somam 105 de volta à origem (movimentos novos: 3)", (await contarMov()) - antesE === 3, String((await contarMov()) - antesE));
    const gravado = await P.cashTransfer.findFirst({ where: { id: tr1.id } });
    check(
      "a transferência guarda reversed_at, reversed_reason, reversed_by_user_id e reversed_operation_key",
      !!gravado?.reversed_at && gravado.reversed_reason === "Valor errado" && gravado.reversed_by_user_id === ownerRow.id && gravado.reversed_operation_key === kE,
      j(gravado),
    );
    check("a view da resposta mostra o estorno", e1.corpo?.data?.reversed_at && e1.corpo?.data?.reversed_reason === "Valor errado", j(e1.corpo));

    const antesR = await contarMov();
    const repE = await estornar(tr1.id, { operation_key: kE, reason: "Valor errado" });
    check("repeticao_da_chave_do_estorno_devolve_o_mesmo: 200 e o mesmo estorno", repE.status === 200 && repE.corpo?.data?.id === tr1.id && repE.corpo?.data?.reversed_at === e1.corpo?.data?.reversed_at, j(repE.corpo));
    check("e nada novo gravado", (await contarMov()) === antesR);
    const segundo = await estornar(tr1.id, { operation_key: chave("e2"), reason: "De novo" });
    check("segundo_estorno_recusa_TRANSFER_ALREADY_REVERSED: 409", erroDe(segundo, 409, undefined, "TRANSFER_ALREADY_REVERSED"), j(segundo.corpo));
    const inexistente = await estornar("nao-existe", { operation_key: chave("e3"), reason: "x" });
    check("transferência inexistente: 404", inexistente.status === 404, j(inexistente.corpo));

    // ------------------------------------------------------------------ seção 5: o destino sem dinheiro
    console.log("\n5. o destino sem dinheiro");
    const tg = await transferir({ operation_key: chave("g1"), from: { bank_account_id: conta1.id }, to: { manager_establishment_id: lojaB.id }, amount: 50 });
    check("conta para a gerência da loja B: 201", tg.status === 201, j(tg.corpo));
    const dreno = await transferir({ operation_key: chave("g2"), from: { manager_establishment_id: lojaB.id }, to: { bank_account_id: conta2.id }, amount: 50 });
    check("a gerência é esvaziada: 201", dreno.status === 201 && (await saldoGer(lojaB.id)) === 0, j(dreno.corpo));
    const antesG = await contarMov();
    const eg = await estornar(tg.corpo.data.id, { operation_key: chave("g3"), reason: "Foi engano" });
    check("estorno_com_gaveta_destino_sem_dinheiro_recusa_e_nao_grava: 409 INSUFFICIENT_CASH", erroDe(eg, 409, undefined, "INSUFFICIENT_CASH"), j(eg.corpo));
    const aindaViva = await P.cashTransfer.findFirst({ where: { id: tg.corpo.data.id } });
    check("nenhum movimento novo e a transferência segue sem estorno", (await contarMov()) === antesG && aindaViva?.reversed_at === null);

    console.log("\n6. conta de destino sem saldo");
    const tc = await transferir({ operation_key: chave("c1"), from: { bank_account_id: conta1.id }, to: { bank_account_id: conta4.id }, amount: 100 });
    const gasta = await transferir({ operation_key: chave("c2"), from: { bank_account_id: conta4.id }, to: { bank_account_id: conta2.id }, amount: 100 });
    check("fixture: a conta 4 recebe e gasta tudo", tc.status === 201 && gasta.status === 201 && (await saldoConta(conta4.id)) === 0, `${tc.status} ${gasta.status}`);
    const antesC = await contarMov();
    const kC = chave("c3");
    const ec = await estornar(tc.corpo.data.id, { operation_key: kC, reason: "Conta errada" });
    check(
      "estorno_com_conta_destino_sem_saldo_pede_confirmacao: 409 SALDO_NEGATIVO_CONFIRMAR com os detalhes",
      erroDe(ec, 409, undefined, "SALDO_NEGATIVO_CONFIRMAR") && ec.corpo?.error?.details?.saldo_atual === 0 && ec.corpo?.error?.details?.saldo_resultante === -100,
      j(ec.corpo),
    );
    check("nada gravado enquanto não confirma", (await contarMov()) === antesC);
    const ec2 = await estornar(tc.corpo.data.id, { operation_key: kC, reason: "Conta errada", confirmar_saldo_negativo: true });
    check("reenviado com a confirmação, segue e a conta fica em -100", ec2.status === 201 && (await saldoConta(conta4.id)) === -100, j(ec2.corpo));

    // ------------------------------------------------------------------ seção 7: o histórico
    console.log("\n7. o Histórico");
    const hTransf = await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: tr1.id } });
    check(
      "historico_da_transferencia_e_do_estorno: a transferência e o estorno têm cada um a sua linha",
      hTransf.some((h: Dado) => h.action === "caixa.transferir") && hTransf.some((h: Dado) => h.action === "caixa.estornar_transferencia" && (h.summary as string).includes("Valor errado")),
      j(hTransf.map((h: Dado) => [h.action, h.summary])),
    );
    const hTarifa = await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: feeId } });
    check("a tarifa tem o Histórico da criação e do estorno", hTarifa.some((h: Dado) => h.action === "despesa.avulsa.criar") && hTarifa.some((h: Dado) => h.action === "baixa.estornar"), j(hTarifa.map((h: Dado) => h.action)));

    // ------------------------------------------------------------------ seção 8: o extrato consolidado
    console.log("\n8. o estorno no mesmo período fecha o extrato consolidado");
    // O saldo de abertura é de dias atrás: o período do extrato é só hoje, e só o que acontece nele conta.
    const contaP = await mkConta("conta P", empresa1.id, 1000, new Date(Date.now() - 3 * DIA));
    const contaQ = await mkConta("conta Q", empresa1.id, 0);
    const lugares = `conta:${contaP.id},conta:${contaQ.id}`;
    const extrato = () => lerGet(tok, R.extrato, `emporio/finance/statement?de=${hojeStr}&ate=${hojeStr}&places=${lugares}`);
    // Sem tarifa: as quatro linhas são internas e os totais externos são zero.
    const s1 = await transferir({ operation_key: chave("x1"), from: { bank_account_id: contaP.id }, to: { bank_account_id: contaQ.id }, amount: 200 });
    const s1e = await estornar(s1.corpo?.data?.id, { operation_key: chave("x2"), reason: "Desfeita" });
    const ex1 = await extrato();
    const ls1 = (ex1.corpo?.data?.lines ?? []) as Dado[];
    check("fixture: transferência e estorno gravados", s1.status === 201 && s1e.status === 201, `${s1.status} ${s1e.status}`);
    check(
      "estorno_no_mesmo_periodo_fecha_o_extrato_consolidado (sem tarifa): 4 linhas internas, externos zero, final igual ao inicial",
      ls1.length === 4 && ls1.every((l) => l.internal === true) && ex1.corpo.data.totals.inflow_external === 0 && ex1.corpo.data.totals.outflow_external === 0 &&
        ex1.corpo.data.closing_balance === ex1.corpo.data.opening_balance,
      j(ex1.corpo?.data?.totals),
    );
    // Com tarifa: as quatro da transferência seguem internas; a tarifa e o estorno dela são externos, e se anulam.
    const s2 = await transferir({ operation_key: chave("x3"), from: { bank_account_id: contaP.id }, to: { bank_account_id: contaQ.id }, amount: 200, fee_amount: 7, fee_establishment_id: lojaA.id });
    const s2e = await estornar(s2.corpo?.data?.id, { operation_key: chave("x4"), reason: "Desfeita com tarifa" });
    const ex2 = await extrato();
    const ls2 = (ex2.corpo?.data?.lines ?? []) as Dado[];
    const ligadas = ls2.filter((l) => l.origin === "transferencia");
    check("fixture: com tarifa, gravados", s2.status === 201 && s2e.status === 201, `${s2.status} ${s2e.status}`);
    check(
      "estorno_no_mesmo_periodo_fecha_o_extrato_consolidado (com tarifa): 8 linhas de transferência internas, e saldo final igual ao inicial",
      ligadas.length === 8 && ligadas.every((l) => l.internal === true) && ex2.corpo.data.closing_balance === ex2.corpo.data.opening_balance,
      `${ligadas.length} ${ex2.corpo?.data?.closing_balance} ${ex2.corpo?.data?.opening_balance}`,
    );
    check(
      "a tarifa (7) e o estorno dela (7) são as únicas linhas externas e se anulam",
      ls2.filter((l) => !l.internal).length === 2 && ex2.corpo.data.totals.inflow_external === 7 && ex2.corpo.data.totals.outflow_external === 7,
      j(ex2.corpo?.data?.totals),
    );

    check(
      "transferencia_estornada_na_janela_da_internal_zero: R$ 200 transferidos e estornados (e de novo com tarifa) dão internal 0",
      ex1.corpo.data.totals.internal === 0 && ex2.corpo.data.totals.internal === 0,
      `${ex1.corpo?.data?.totals?.internal} ${ex2.corpo?.data?.totals?.internal}`,
    );
    const s3 = await transferir({ operation_key: chave("x5"), from: { bank_account_id: contaP.id }, to: { bank_account_id: contaQ.id }, amount: 50 });
    const ex3 = await extrato();
    check("transferencia_sem_estorno_segue_dando_o_valor_dela: internal 50 (as estornadas continuam zerando)", s3.status === 201 && ex3.corpo?.data?.totals?.internal === 50, j(ex3.corpo?.data?.totals));

    // ------------------------------------------------------------------ seção 9: estorno duplo e teto de aprovação
    console.log("\n9. dois estornos ao mesmo tempo, e a tarifa acima do teto");
    const contaR = await mkConta("conta R", empresa1.id, 1000);
    const contaS = await mkConta("conta S", empresa1.id, 500);
    const sr = await transferir({ operation_key: chave("r1"), from: { bank_account_id: contaR.id }, to: { bank_account_id: contaS.id }, amount: 100 });
    check("fixture: transferência R para S", sr.status === 201, j(sr.corpo));
    const antesCorrida = await contarMov();
    const [ra, rb] = await Promise.all([
      estornar(sr.corpo?.data?.id, { operation_key: chave("r2"), reason: "Corrida A" }),
      estornar(sr.corpo?.data?.id, { operation_key: chave("r3"), reason: "Corrida B" }),
    ]);
    const vencedores = [ra, rb].filter((r) => r.status === 201);
    const perdedores = [ra, rb].filter((r) => erroDe(r, 409, undefined, "TRANSFER_ALREADY_REVERSED"));
    check("estorno_duplo_simultaneo: um vence (201) e o outro recebe 409 TRANSFER_ALREADY_REVERSED", vencedores.length === 1 && perdedores.length === 1, j([ra.status, rb.status, ra.corpo?.error, rb.corpo?.error]));
    check("só um par de movimentos inversos foi gravado e os saldos voltaram", (await contarMov()) - antesCorrida === 2 && (await saldoConta(contaR.id)) === 1000 && (await saldoConta(contaS.id)) === 500, `${(await contarMov()) - antesCorrida} ${await saldoConta(contaR.id)} ${await saldoConta(contaS.id)}`);

    // Quem transfere saindo de conta tem a permissão "conta", e quem a tem não passa pelo teto de aprovação: a recusa
    // PAGAMENTO_PEDE_APROVACAO não é alcançável pela transferência (o texto dela fala da tarifa, por garantia).
    await P.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: 1 } });
    const acima = await transferir({ operation_key: chave("a1"), from: { bank_account_id: contaR.id }, to: { bank_account_id: contaS.id }, amount: 10, fee_amount: 5, fee_establishment_id: lojaA.id });
    check("tarifa_acima_do_teto: quem transfere de conta (Dono) não é barrado pelo teto: 201 com a tarifa paga", acima.status === 201 && acima.corpo?.data?.fee_amount === 5, j(acima.corpo));
    await P.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: null } });
  } finally {
    const { prisma } = await import("@/lib/prisma");
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M153 completo" : `\n❌ M153: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
