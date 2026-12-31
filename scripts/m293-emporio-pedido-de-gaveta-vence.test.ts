import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M293: Módulo 39 (Empório), decisões de 31/12, item B2 (Q680): o pedido de pagamento pela gaveta vence quando o
 * caixa fecha. Roda: `npm run test:m293`
 *
 * Loja com os caixas C1 e C2 abertos e uma conta bancária, teto de R$ 100,00; o Gestor pede quatro pagamentos acima
 * dele: P1 pela gaveta de C1, P2 pela de C2, P3 pela conta bancária, P4 dividido entre a gaveta de C1 e a conta.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🗄️ M293: Módulo 39 (Empório), o pedido de pagamento pela gaveta vence com o caixa\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const MOTIVO = "O caixa do pedido foi fechado antes da aprovação.";
const ASSUNTO = "Pedido de pagamento cancelado: o caixa foi fechado";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const chave = (p: string) => `m293-${p}-${stamp}-${(seq += 1)}`;

// O envio de email nunca sai da máquina: o transporte é trocado, e pode passar a lançar.
const enviados: { to: string; subject: string }[] = [];
let emailFalha = false;
let tentativasComFalha = 0;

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
  process.env.EMAIL_PROVIDER = "gmail_smtp";
  process.env.GMAIL_SMTP_USER = "m293@teste.local";
  process.env.GMAIL_SMTP_APP_PASSWORD = "sem-envio";
  const transporte = () => ({
    sendMail: async (m: { to: string; subject: string }) => {
      if (emailFalha) {
        tentativasComFalha += 1;
        throw new Error("M293: envio forçado a falhar");
      }
      enviados.push({ to: m.to, subject: m.subject });
    },
  });
  // O nodemailer tem uma cópia por sistema de módulos, e `src/` usa a do `require`: troca nas duas.
  const { createRequire } = await import("node:module");
  const doRequire = createRequire(`${process.cwd()}/package.json`)("nodemailer") as Dado;
  const doImport = (await import("nodemailer")).default as Dado;
  for (const n of [doRequire, doRequire.default, doImport]) if (n) n.createTransport = transporte;

  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    turno: () => import("@/app/api/v1/emporio/cash/sessions/[id]/route"),
    fechar: () => import("@/app/api/v1/emporio/cash/sessions/[id]/close/route"),
    pedidos: () => import("@/app/api/v1/emporio/finance/payment-requests/route"),
    aprovar: () => import("@/app/api/v1/emporio/finance/payment-requests/[id]/approve/route"),
    recusar: () => import("@/app/api/v1/emporio/finance/payment-requests/[id]/reject/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M293 ${stamp}`, document: `M293${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M293" } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M293", company_id: empresa.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkUser = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M293 ${suf}`, email: `m293-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
    const ownerRow = await mkUser("own", "OWNER");
    const gestRow = await mkUser("gest", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestRow.id, establishment_id: loja.id } });
    const dono = { id: ownerRow.id as string, role: "OWNER" as const };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tokDono = await token(ownerRow.email);
    const tokGest = await token(gestRow.email);
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: 100 },
      update: { payment_approval_limit: 100 },
    });
    const contaR = await Cx.criarContaAction(db, dono, { name: `M293 Banco ${stamp}`, bank: "Banco M293", company_id: empresa.id } as Dado);
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const banco = contaR.data.id as string;
    await prisma.bankAccount.update({ where: { id: banco }, data: { company_id: empresa.id } });
    const sb = await Cx.saldoInicialCaixaAction(db, dono, { bank_account_id: banco, amount: 100_000 });
    if (!sb.ok) throw new Error(`saldo inicial: ${j(sb)}`);
    const r1 = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const r2 = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 2 } });
    const turno1 = await abrirTurnoDeTeste(db, dono, loja.id, undefined, { cash_register_id: r1.id });
    const turno2 = await abrirTurnoDeTeste(db, dono, loja.id, undefined, { cash_register_id: r2.id });

    const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "M293 Fornecedor" } });
    const vencimento = new Date(Date.now() + 10 * DIA).toISOString().slice(0, 10);
    const conta = async (valor: number) => {
      const r = await Dp.criarContaAvulsaAction(db, dono, {
        establishment_id: loja.id, description: `Conta M293 ${(seq += 1)}`, amount: valor, due_date: new Date(`${vencimento}T00:00:00.000Z`), status: "pending",
        emporio_supplier_id: fornecedor.id, cost_center_id: despesa,
      } as Dado);
      if (!r.ok) throw new Error(`conta avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const pedir = async (nome: string, valor: number, corpo: Dado) => {
      const entry = await conta(valor);
      const r = await chamar(tokGest, R.pagar, "POST", "emporio/payables/pay", { entry_ids: [entry], operation_key: chave(nome), ...corpo });
      const p = await P.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: entry } } });
      if (!p) throw new Error(`pedido ${nome}: ${r.status} ${j(r.corpo)}`);
      return { id: p.id as string, entry };
    };
    const gaveta = { establishment_id: loja.id };
    const bancoFrom = { bank_account_id: banco };
    // P0: pela gaveta de C1 e já decidido antes do fechamento, que não pode mexer nele.
    const p0 = await pedir("p0", 300, { from: gaveta, cash_register_id: r1.id });
    const rc0 = await chamar(tokDono, R.recusar, "POST", `emporio/finance/payment-requests/${p0.id}/reject`, { reason: "Recusado antes de fechar" }, p0.id);
    const p0Antes = await P.emporioPaymentRequest.findFirst({ where: { id: p0.id } });
    check("(preparo) P0, da gaveta de C1, recusado antes do fechamento", rc0.status === 200 && p0Antes.status === "recusado", `${rc0.status} ${j(rc0.corpo)}`);
    const p1 = await pedir("p1", 300, { from: gaveta, cash_register_id: r1.id });
    const p2 = await pedir("p2", 300, { from: gaveta, cash_register_id: r2.id });
    const p3 = await pedir("p3", 300, { from: bancoFrom });
    const p4 = await pedir("p4", 300, { origens: [{ from: gaveta, amount: 150, cash_register_id: r1.id }, { from: bancoFrom, amount: 150 }] });

    const pedidoDe = (id: string) => P.emporioPaymentRequest.findFirst({ where: { id } }) as Promise<Dado>;
    const vencimentosNoHistorico = async () =>
      (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "pagamento.vencer" }, select: { target_id: true } })) as Dado[];
    const emailsDoVencimento = () => enviados.filter((e) => e.to === gestRow.email && e.subject === ASSUNTO).length;
    const fechar = (turnoId: string, k: string) =>
      chamar(tokGest, R.fechar, "POST", `emporio/cash/sessions/${turnoId}/close`, { operation_key: k, counted: 0, malote_amount: 0 }, turnoId);

    // Sem isto o dublê poderia estar fora do caminho, e os emails irem para o SMTP de verdade.
    check("(preparo) o envio de email passa pelo dublê da suíte", enviados.some((e) => e.to === ownerRow.email), j(enviados));
    check("(preparo) os quatro pedidos nascem pendentes",
      (await Promise.all([p1, p2, p3, p4].map((p) => pedidoDe(p.id)))).every((p) => p.status === "pendente"));

    // ------------------------------------------------------------------ 1
    console.log("1. A leitura do turno conta os pedidos da gaveta");
    const lido = await chamar(tokGest, R.turno, "GET", `emporio/cash/sessions/${turno1.id}`, undefined, turno1.id);
    const lidoData = (lido.corpo?.data ?? {}) as Record<string, unknown>;
    check("leitura do turno de C1: pending_payment_requests é 2 (P1 e P4)", lido.status === 200 && lidoData.pending_payment_requests === 2,
      `${lido.status} pending_payment_requests=${j(lidoData.pending_payment_requests ?? "ausente")}`);

    // ------------------------------------------------------------------ 2
    console.log("\n2. Encerrar C1 vence os pedidos da gaveta dele");
    const chaveC1 = chave("fecha-c1");
    const f1 = await fechar(turno1.id, chaveC1);
    const f1Data = (f1.corpo?.data ?? {}) as Record<string, unknown>;
    check("(continua) encerrar C1 responde 200", f1.status === 200, `${f1.status} ${j(f1.corpo)}`);
    check("o fechamento de C1 informa expired_payment_requests 2", f1Data.expired_payment_requests === 2, `expired_payment_requests=${j(f1Data.expired_payment_requests ?? "ausente")}`);
    const depois1 = await pedidoDe(p1.id);
    const depois4 = await pedidoDe(p4.id);
    check("P1 fica vencido, com o motivo e decided_at", depois1.status === "vencido" && depois1.reason === MOTIVO && !!depois1.decided_at, j([depois1.status, depois1.reason, depois1.decided_at]));
    check("P4, com uma origem na gaveta de C1, fica vencido inteiro, com o motivo e decided_at", depois4.status === "vencido" && depois4.reason === MOTIVO && !!depois4.decided_at,
      j([depois4.status, depois4.reason, depois4.decided_at]));
    check("(continua) P2 (gaveta de C2) e P3 (conta bancária) seguem pendentes",
      (await pedidoDe(p2.id)).status === "pendente" && (await pedidoDe(p3.id)).status === "pendente");
    const p0Depois = await pedidoDe(p0.id);
    check("(continua) o já recusado P0 não muda: status, motivo e decided_at",
      p0Depois.status === "recusado" && p0Depois.reason === p0Antes.reason && p0Depois.decided_at?.toISOString() === p0Antes.decided_at?.toISOString(),
      j([p0Depois.status, p0Depois.reason, p0Depois.decided_at]));
    const hist = await vencimentosNoHistorico();
    check("o Histórico tem uma linha pagamento.vencer por pedido vencido (P1 e P4)",
      hist.length === 2 && [p1.id, p4.id].every((id) => hist.filter((h) => h.target_id === id).length === 1), j(hist));
    const { ACOES_DO_HISTORICO } = await import("@/lib/emporio/historico");
    check('o rótulo da ação nova é "Pedido de pagamento vencido"', (ACOES_DO_HISTORICO as Record<string, string>)["pagamento.vencer"] === "Pedido de pagamento vencido",
      j((ACOES_DO_HISTORICO as Record<string, string>)["pagamento.vencer"] ?? "ausente"));
    check("quem pediu recebe o email do pedido cancelado, com o assunto da decisão", emailsDoVencimento() >= 1, j(enviados.map((e) => [e.to, e.subject])));

    // ------------------------------------------------------------------ 3
    console.log("\n3. As contas voltam ao A pagar");
    for (const [nome, p] of [["P1", p1], ["P4", p4]] as const) {
      const r = await chamar(tokGest, R.pagar, "POST", "emporio/payables/pay", { entry_ids: [p.entry], from: bancoFrom, valores: [{ entry_id: p.entry, amount: 50 }] });
      check(`a conta de ${nome} volta a poder ser paga (50,00 abaixo do teto, pela conta bancária)`, r.status === 201 && r.corpo?.data?.waiting_approval === false,
        `${r.status} ${j(r.corpo)}`);
    }

    // ------------------------------------------------------------------ 4
    console.log("\n4. Vencido não se decide, e aparece no filtro");
    const ap = await chamar(tokDono, R.aprovar, "POST", `emporio/finance/payment-requests/${p1.id}/approve`, {}, p1.id);
    check("aprovar o vencido P1: 409 PEDIDO_NAO_PENDENTE", ap.status === 409 && ap.corpo?.error?.code === "PEDIDO_NAO_PENDENTE", `${ap.status} ${j(ap.corpo)}`);
    const rc = await chamar(tokDono, R.recusar, "POST", `emporio/finance/payment-requests/${p4.id}/reject`, { reason: "Teste da recusa" }, p4.id);
    check("recusar o vencido P4: 409 PEDIDO_NAO_PENDENTE", rc.status === 409 && rc.corpo?.error?.code === "PEDIDO_NAO_PENDENTE", `${rc.status} ${j(rc.corpo)}`);
    const lista = await chamar(tokDono, R.pedidos, "GET", "emporio/finance/payment-requests?status=vencido");
    const ids = Array.isArray(lista.corpo?.data) ? (lista.corpo.data as Dado[]).map((x) => x.id) : [];
    check("GET payment-requests?status=vencido lista P1 e P4, e só eles", lista.status === 200 && ids.length === 2 && ids.includes(p1.id) && ids.includes(p4.id), `${lista.status} ${j(lista.corpo).slice(0, 300)}`);
    const decididos = await chamar(tokDono, R.pedidos, "GET", "emporio/finance/payment-requests?status=decididos");
    const idsDecididos = Array.isArray(decididos.corpo?.data) ? (decididos.corpo.data as Dado[]).filter((x) => x.status === "vencido").map((x) => x.id) : [];
    check("os vencidos entram nos decididos", idsDecididos.includes(p1.id) && idsDecididos.includes(p4.id), `${decididos.status} ${j(idsDecididos)}`);

    // ------------------------------------------------------------------ 5
    console.log("\n5. Repetir o fechamento com a mesma chave não vence nada a mais");
    const antesDecidido = (await pedidoDe(p1.id)).decided_at?.toISOString() ?? null;
    const emailsAntes = emailsDoVencimento();
    const f1b = await fechar(turno1.id, chaveC1);
    const f1bData = (f1b.corpo?.data ?? {}) as Record<string, unknown>;
    check("(continua) a repetição responde 200 com o mesmo turno", f1b.status === 200 && f1bData.id === f1Data.id && f1bData.closed_at === f1Data.closed_at, `${f1b.status} ${j(f1b.corpo).slice(0, 200)}`);
    check("a repetição devolve o mesmo expired_payment_requests (2)", f1bData.expired_payment_requests === 2, `expired_payment_requests=${j(f1bData.expired_payment_requests ?? "ausente")}`);
    check("e nada mais vence nem avisa: 2 linhas no Histórico, mesmo decided_at, mesmo número de emails",
      (await vencimentosNoHistorico()).length === 2 && ((await pedidoDe(p1.id)).decided_at?.toISOString() ?? null) === antesDecidido && antesDecidido !== null && emailsDoVencimento() === emailsAntes,
      j([(await vencimentosNoHistorico()).length, antesDecidido, emailsAntes, emailsDoVencimento()]));

    // ------------------------------------------------------------------ 6
    console.log("\n6. O email que falha não derruba o fechamento");
    emailFalha = true;
    const f2 = await fechar(turno2.id, chave("fecha-c2"));
    emailFalha = false;
    const f2Data = (f2.corpo?.data ?? {}) as Record<string, unknown>;
    check("(continua) encerrar C2 com o envio de email falhando responde 200", f2.status === 200, `${f2.status} ${j(f2.corpo)}`);
    check("o envio foi tentado e falhou", tentativasComFalha >= 1, String(tentativasComFalha));
    check("e P2 fica vencido mesmo assim", (await pedidoDe(p2.id)).status === "vencido" && f2Data.expired_payment_requests === 1,
      j([(await pedidoDe(p2.id)).status, f2Data.expired_payment_requests ?? "ausente"]));
    check("(continua) P3, pela conta bancária, segue pendente", (await pedidoDe(p3.id)).status === "pendente");
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M293 passou" : `\n❌ M293: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
