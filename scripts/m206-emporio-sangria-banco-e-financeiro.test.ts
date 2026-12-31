import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M206: Módulo 39 (Empório), ajustes do financeiro, Onda 4, Task 2: a sangria com destino numa conta
 * bancária (C177, C178) e o Financeiro confirmando a sangria e o malote (C179).
 * Roda: `npm run test:m206`
 *
 * Direto nas actions e na rota `withdrawals`.
 *
 * Seção 1: sangria sem conta (igual a hoje: a entrada da confirmação vai para a gerência).
 * Seção 2: sangria com conta da empresa (a gaveta cai, a conta só sobe na confirmação; diferença; Histórico).
 * Seção 3: as três recusas de conta, cada uma com o seu field, e a gaveta intacta.
 * Seção 4: duas confirmações em paralelo (uma grava, a outra recebe HANDOVER_ALREADY_CONFIRMED).
 * Seção 5: o Financeiro sem vínculo de loja (lista de duas lojas, confirma malote, aviso do Meu Dia); o Caixa leva 403.
 * Seção 6: a repetição da sangria devolve a mesma entrega, com o mesmo destino.
 * Seção 7: a rota withdrawals aceita bank_account_id e devolve o destino.
 * Seção 8: isolamento entre tenants.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏦 M206: Módulo 39 (Empório), Onda 4: sangria para o banco e o Financeiro confirma\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];
let seq = 0;
const k = (p: string) => `m206-${stamp}-${p}-${(seq += 1)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const rec = (r: Dado, code: string, status: number, field?: string) =>
  !!r && !r.ok && r.code === code && r.status === status && (field === undefined || r.field === field);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Tu: Dado = await import("@/lib/actions/emporio-turno");
  const { itensDoEmporioNoDia } = await import("@/lib/actions/emporio-meu-dia");
  const { CATEGORIA_DIFERENCA_CAIXA } = await import("@/lib/emporio/cartao");
  const { papelFinanceiro, vincularTodas } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { signAccessToken } = await import("@/lib/auth-token");
  const { withBearer } = await import("./_escopo-de-requisicao");

  async function novoTenant(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M206 ${rotulo} ${stamp}`, document: `M206${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M206 ${rotulo} ${stamp}` } });
    const outra = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Outra M206 ${rotulo} ${stamp}` } });
    // D21 (Q695): esta suíte supõe a entrega aguardando; a chave da loja nasce desligada.
    const mkLoja = async (nome: string) => {
      const l = await prisma.establishment.create({ data: { tenant_id: t.id, name: `${nome} M206 ${rotulo} ${stamp}`, company_id: empresa.id, handover_confirmation_required: true } });
      const r = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: l.id, number: 1 } });
      await prisma.cashMovement.create({
        data: { tenant_id: t.id, establishment_id: l.id, cash_register_id: r.id, direction: "entrada", origin: "implantacao", amount: 1000, occurred_at: new Date(Date.now() - DIA) },
      });
      return l;
    };
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const l1 = await mkLoja("L1");
    const l2 = await mkLoja("L2");
    const mkUser = (nome: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M206 ${nome}`, email: `m206-${rotulo}-${nome}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...extra } });
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: `M206 ${rotulo}`, email: `m206-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    const fin = await mkUser("fin", papelFinanceiro());
    const caixa = await mkUser("caixa", { emporio_role: "caixa" });
    const gestor = await mkUser("gestor", { emporio_role: "gestor" });
    await vincularTodas(prisma as Dado, t.id, [caixa.id, gestor.id], [l1.id]);
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Conta M206 ${rotulo}`, bank: "Banco M206" } });
    const contaArq = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Arquivada M206 ${rotulo}`, bank: "Banco M206", archived_at: new Date() } });
    const contaOutra = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: outra.id, name: `De outra M206 ${rotulo}`, bank: "Banco M206" } });
    const ator = (u: Dado, role: Dado = "OPERADOR") => ({ id: u.id as string, role });
    return {
      t, db, l1, l2, conta, contaArq, contaOutra,
      owner: ator(owner, "OWNER"), fin: ator(fin), caixa: ator(caixa), gestor: ator(gestor), ownerId: owner.id as string,
    };
  }

  const gaveta = async (X: Dado, loja: Dado) => {
    const r = await X.db.cashRegister.findFirst({ where: { establishment_id: loja.id, number: 1 } });
    return Cx.saldoDoCaixa(X.db, r.id) as Promise<number>;
  };
  const contaSaldo = async (X: Dado) => ((await Cx.saldosDasContas(X.db)) as Map<string, number>).get(X.conta.id) ?? 0;
  const gerencia = (X: Dado, loja: Dado) => Cx.saldoDaGerencia(X.db, loja.id) as Promise<number>;

  try {
    const A = await novoTenant("a");
    const B = await novoTenant("b");
    const T1 = (await abrirTurnoDeTeste(A.db, A.owner, A.l1.id)).id;

    console.log("Seção 1: sangria sem conta, igual a hoje");
    const g0 = await gaveta(A, A.l1);
    const s1 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("s1"), amount: 100 });
    check("sangria sem conta: ok, sem destino", s1.ok && s1.data.bank_account_id === null && s1.data.bank_account_name === null, j(s1));
    check("a gaveta cai 100", (await gaveta(A, A.l1)) === g0 - 10000);
    const ger0 = await gerencia(A, A.l1);
    const c1 = await Tu.confirmarEntregaAction(A.db, A.owner, s1.data?.id, { operation_key: k("c1"), received_amount: 100 });
    check("confirmar 100: ok", c1.ok, j(c1));
    check("a gerência sobe 100 e a conta não muda", (await gerencia(A, A.l1)) === ger0 + 10000 && (await contaSaldo(A)) === 0);

    console.log("Seção 2: sangria com conta da empresa da loja");
    const gA = await gaveta(A, A.l1);
    const s2 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("s2"), amount: 100, bank_account_id: A.conta.id });
    check("sangria com conta: ok, com o destino", s2.ok && s2.data.bank_account_id === A.conta.id && s2.data.bank_account_name === A.conta.name, j(s2));
    check("a gaveta cai na hora (100)", (await gaveta(A, A.l1)) === gA - 10000);
    check("a conta não muda antes da confirmação", (await contaSaldo(A)) === 0);
    const hist = await A.db.emporioAuditLog.findFirst({ where: { action: "caixa.sangria", target_id: s2.data?.id } });
    check("o Histórico diz o destino", !!hist && hist.summary.endsWith(`da ${A.l1.name} para a conta ${A.conta.name}`), j(hist?.summary));
    const histSem = await A.db.emporioAuditLog.findFirst({ where: { action: "caixa.sangria", target_id: s1.data?.id } });
    check("sem conta, o Histórico segue a frase de hoje", !!histSem && !histSem.summary.includes("para a conta") && histSem.summary.endsWith(`da ${A.l1.name}`), j(histSem?.summary));
    const gerAntes = await gerencia(A, A.l1);
    const c2 = await Tu.confirmarEntregaAction(A.db, A.owner, s2.data?.id, { operation_key: k("c2"), received_amount: 100 });
    check("confirmar 100 de 100: ok", c2.ok && c2.data.bank_account_name === A.conta.name, j(c2));
    check("a conta sobe 100", (await contaSaldo(A)) === 10000, String(await contaSaldo(A)));
    check("a gerência não muda", (await gerencia(A, A.l1)) === gerAntes);
    const mov = await A.db.cashMovement.findMany({ where: { cash_handover_id: s2.data?.id, direction: "entrada" } });
    check("a entrada é origin sangria, só na conta", mov.length === 1 && mov[0].origin === "sangria" && mov[0].bank_account_id === A.conta.id && mov[0].manager_establishment_id === null && mov[0].establishment_id === null, j(mov));
    const histC = await A.db.emporioAuditLog.findFirst({ where: { action: "caixa.confirmar_entrega", target_id: s2.data?.id } });
    check("o Histórico da confirmação diz a conta", !!histC && histC.summary.includes(` na conta ${A.conta.name}`), j(histC?.summary));

    const s3 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("s3"), amount: 100, bank_account_id: A.conta.id });
    const semMotivo = await Tu.confirmarEntregaAction(A.db, A.owner, s3.data?.id, { operation_key: k("c3"), received_amount: 95 });
    check("confirmar 95 de 100 sem motivo: recusa em notes", rec(semMotivo, "VALIDATION_ERROR", 422, "notes"), j(semMotivo));
    check("a conta não mexeu com a recusa", (await contaSaldo(A)) === 10000);
    const c3 = await Tu.confirmarEntregaAction(A.db, A.fin, s3.data?.id, { operation_key: k("c3"), received_amount: 95, notes: "faltou uma nota de 5" });
    check("com motivo, o Financeiro confirma", c3.ok && c3.data.difference === -5, j(c3));
    check("a conta sobe 95", (await contaSaldo(A)) === 10000 + 9500, String(await contaSaldo(A)));
    const dif = await A.db.financialEntry.findMany({ where: { related_id: s3.data?.id, category: CATEGORIA_DIFERENCA_CAIXA } });
    check("nasce a diferença de R$ 5 (despesa)", dif.length === 1 && Number(dif[0].amount) === 5 && dif[0].entry_type === "expense", j(dif));

    console.log("Seção 3: as três recusas de conta");
    const entregasAntes = await A.db.cashHandover.count();
    const gB = await gaveta(A, A.l1);
    const intacta = async () => (await gaveta(A, A.l1)) === gB && (await A.db.cashHandover.count()) === entregasAntes;
    const r404 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("r404"), amount: 10, bank_account_id: "conta-que-nao-existe" });
    check("conta não achada: 404 NOT_FOUND em bank_account_id", rec(r404, "NOT_FOUND", 404, "bank_account_id"), j(r404));
    check("gaveta e entregas intactas (404)", await intacta());
    const rArq = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("rarq"), amount: 10, bank_account_id: A.contaArq.id });
    check("conta arquivada: 422 em bank_account_id, com a frase do plano", rec(rArq, "VALIDATION_ERROR", 422, "bank_account_id") && rArq.message === "Esta conta está arquivada: escolha outra.", j(rArq));
    check("gaveta e entregas intactas (arquivada)", await intacta());
    const rOut = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("rout"), amount: 10, bank_account_id: A.contaOutra.id });
    check(
      "conta de outra empresa: 409 EMPRESAS_DIFERENTES em bank_account_id, com a frase do plano",
      rec(rOut, "EMPRESAS_DIFERENTES", 409, "bank_account_id") && rOut.message === "A conta é de outra empresa: escolha uma conta da empresa desta loja.",
      j(rOut),
    );
    check("gaveta e entregas intactas (outra empresa)", await intacta());
    const rBranco = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("rbranco"), amount: 10, bank_account_id: "  " });
    check("conta em branco vale como sem conta (vai à gerência)", rBranco.ok && rBranco.data.bank_account_id === null, j(rBranco));
    await Tu.confirmarEntregaAction(A.db, A.owner, rBranco.data?.id, { operation_key: k("cbranco"), received_amount: 10 });

    console.log("Seção 4: duas confirmações em paralelo");
    const s4 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("s4"), amount: 50, bank_account_id: A.conta.id });
    const antesPar = await contaSaldo(A);
    const [p1, p2] = await Promise.all([
      Tu.confirmarEntregaAction(A.db, A.owner, s4.data?.id, { operation_key: k("par"), received_amount: 50 }),
      Tu.confirmarEntregaAction(A.db, A.fin, s4.data?.id, { operation_key: k("par"), received_amount: 50 }),
    ]);
    const oks = [p1, p2].filter((r) => r.ok);
    const recusadas = [p1, p2].filter((r) => !r.ok);
    check("uma grava e a outra recebe HANDOVER_ALREADY_CONFIRMED", oks.length === 1 && recusadas.length === 1 && rec(recusadas[0], "HANDOVER_ALREADY_CONFIRMED", 409), j([p1, p2]));
    const entradas = await A.db.cashMovement.count({ where: { cash_handover_id: s4.data?.id, direction: "entrada" } });
    check("há uma só entrada na conta, e ela subiu 50", entradas === 1 && (await contaSaldo(A)) === antesPar + 5000, `${entradas} ${await contaSaldo(A)}`);

    console.log("Seção 5: o Financeiro sem vínculo de loja");
    const T2 = (await abrirTurnoDeTeste(A.db, A.owner, A.l2.id)).id;
    const sL1 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: k("sl1"), amount: 20 });
    const sL2 = await Tu.sangriaAction(A.db, A.owner, T2, { operation_key: k("sl2"), amount: 30 });
    const lFin = await Tu.listarEntregasAction(A.db, A.fin, { status: "pending" });
    const idsFin = lFin.ok ? lFin.data.linhas.map((e: Dado) => e.id) : [];
    check("o Financeiro lista as pendentes das duas lojas", lFin.ok && idsFin.includes(sL1.data?.id) && idsFin.includes(sL2.data?.id), j(lFin));
    const lGes = await Tu.listarEntregasAction(A.db, A.gestor, { status: "pending" });
    check(
      "o Gestor da L1 segue vendo só a L1",
      lGes.ok && lGes.data.linhas.length > 0 && lGes.data.linhas.every((e: Dado) => e.establishment_id === A.l1.id) && lGes.data.linhas.some((e: Dado) => e.id === sL1.data?.id),
      j(lGes),
    );
    const enc = await Tu.encerrarTurnoAction(A.db, A.owner, T2, { operation_key: k("enc"), counted: 980, malote_amount: 500, justification: "teste" });
    check("encerra o turno da L2 com malote", enc.ok, j(enc));
    const malote = await A.db.cashHandover.findFirst({ where: { cash_session_id: T2, kind: "malote" } });
    const dia = await itensDoEmporioNoDia(A.db, A.fin);
    check(
      "o Meu Dia do Financeiro avisa a entrega aguardando, nas duas lojas",
      dia.some((i: Dado) => i.chave === `emporio_entrega:${A.l1.id}`) && dia.some((i: Dado) => i.chave === `emporio_entrega:${A.l2.id}`),
      j(dia.map((i: Dado) => i.chave)),
    );
    const gerL2 = await gerencia(A, A.l2);
    const cMal = await Tu.confirmarEntregaAction(A.db, A.fin, malote?.id, { operation_key: k("cmal"), received_amount: 500 });
    check("o Financeiro confirma o malote", cMal.ok, j(cMal));
    check("o malote entra na gerência da L2 (sem conta, igual a hoje)", (await gerencia(A, A.l2)) === gerL2 + 50000);
    const cCx = await Tu.confirmarEntregaAction(A.db, A.caixa, sL1.data?.id, { operation_key: k("ccx"), received_amount: 20 });
    check("o Caixa não confirma: 403", rec(cCx, "FORBIDDEN", 403), j(cCx));
    const lCx = await Tu.listarEntregasAction(A.db, A.caixa, {});
    check("o Caixa não lista: 403", rec(lCx, "FORBIDDEN", 403), j(lCx));
    const stillPending = await A.db.cashHandover.findFirst({ where: { id: sL1.data?.id } });
    check("a entrega do Caixa recusado segue pendente", stillPending?.confirmed_at === null);

    console.log("Seção 6: a repetição devolve a mesma entrega, com o mesmo destino");
    const chaveRep = k("rep");
    const r1 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: chaveRep, amount: 15, bank_account_id: A.conta.id });
    const r2 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: chaveRep, amount: 15, bank_account_id: A.conta.id });
    check("a repetição devolve a mesma entrega e o mesmo destino", r1.ok && r2.ok && r2.data.replayed === true && r2.data.id === r1.data.id && r2.data.bank_account_id === A.conta.id && r2.data.bank_account_name === A.conta.name, j([r1, r2]));
    const r3 = await Tu.sangriaAction(A.db, A.owner, T1, { operation_key: chaveRep, amount: 15 });
    check("repetir sem a conta devolve a entrega original, com o destino original", r3.ok && r3.data.id === r1.data.id && r3.data.bank_account_id === A.conta.id, j(r3));
    check("a repetição não sangrou duas vezes", (await A.db.cashHandover.count({ where: { operation_key: chaveRep } })) === 1);

    console.log("Seção 7: a rota withdrawals");
    type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
    const mod = (await import("@/app/api/v1/emporio/cash/sessions/[id]/withdrawals/route")) as unknown as Record<string, Handler>;
    const tok = signAccessToken(A.ownerId);
    const chamar = async (corpo: Dado) => {
      const res = await withBearer(tok, () =>
        mod.POST(new Request(`http://localhost/api/v1/emporio/cash/sessions/${T1}/withdrawals`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }), {
          params: Promise.resolve({ id: T1 }),
        }),
      );
      return { status: res.status, json: (await res.json().catch(() => null)) as Dado };
    };
    const rt = await chamar({ operation_key: k("rota"), amount: 5, bank_account_id: A.conta.id });
    check("a rota aceita bank_account_id e devolve o destino (201)", rt.status === 201 && rt.json?.data?.bank_account_id === A.conta.id && rt.json?.data?.bank_account_name === A.conta.name, j(rt));
    const rtOut = await chamar({ operation_key: k("rota2"), amount: 5, bank_account_id: A.contaOutra.id });
    check("a rota devolve 409 EMPRESAS_DIFERENTES com o field", rtOut.status === 409 && rtOut.json?.error?.code === "EMPRESAS_DIFERENTES" && rtOut.json?.error?.field === "bank_account_id", j(rtOut));
    const rtSem = await chamar({ operation_key: k("rota3"), amount: 5 });
    check("a rota sem a conta segue igual (destino nulo)", rtSem.status === 201 && rtSem.json?.data?.bank_account_id === null, j(rtSem));

    console.log("Seção 8: isolamento");
    const TB = (await abrirTurnoDeTeste(B.db, B.owner, B.l1.id)).id;
    const cruzada = await Tu.sangriaAction(B.db, B.owner, TB, { operation_key: k("cruz"), amount: 10, bank_account_id: A.conta.id });
    check("conta de outro tenant: 404 em bank_account_id", rec(cruzada, "NOT_FOUND", 404, "bank_account_id"), j(cruzada));
    const lB = await Tu.listarEntregasAction(B.db, B.fin, {});
    check("o Financeiro do B não vê as entregas do A", lB.ok && lB.data.linhas.length === 0, j(lB));
  } finally {
    // CashHandover.bank_account_id é Restrict: as entregas (e os movimentos delas) saem antes das contas.
    for (const id of tenantIds) {
      await prisma.cashMovement.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.cashHandover.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e) => console.log(`limpeza: ${String(e).slice(0, 200)}`));
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M206 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
