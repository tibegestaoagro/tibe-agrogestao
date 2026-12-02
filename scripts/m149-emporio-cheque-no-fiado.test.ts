import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M149: Módulo 39 (Empório), Documento Mestre, Entrega 3 (cheques), Tarefa 3: o cheque no recebimento do fiado
 * (RF-FIN-007, C25, R1, R4).
 * Roda: `npm run test:m149`
 *
 * O que está sob prova passa pelas ROTAS (Request construído com token); as fixtures usam action e prisma.
 *
 * Seção 1: um cheque quita o título sem movimento de caixa; o cheque nasce sem venda, ligado à liquidação.
 * Seção 2: cheque mais dinheiro: só o dinheiro entra na gaveta. Dois cheques. Cheque em vários títulos (R1).
 * Seção 3: cheque incompleto grava "A completar" (Q413); recusas da linha.
 * Seção 4: estorno da liquidação (C25): na carteira devolve ao cliente; depositado recusa CHECK_LEFT_WALLET.
 * Seção 5: estorno individual de baixa com cheque recusa CHECK_IN_PAYMENT (R4).
 * Seção 6: compensar credita o banco uma vez; devolvido pelo banco devolve a dívida (todas as baixas, R1).
 * Seção 7: a chave repetida não cria outro cheque; o lote leva o cheque pelo mesmo caminho.
 * Seção 8: ficha_do_cliente: o cheque do fiado (sem venda) aparece na ficha e nos recebimentos, na situação dele.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M149: Módulo 39 (Empório), Entrega 3: o cheque no recebimento do fiado\n");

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
const chave = (p: string) => `m149-${p}-${stamp}-${(seq += 1)}`;
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const emDias = (k: number) => new Date(new Date(`${hojeStr}T12:00:00Z`).getTime() + k * DIA).toISOString().slice(0, 10);

const CPF = "529.982.247-25";

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, id?: string): Promise<Resp> {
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
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const Rc = await import("@/lib/actions/emporio-receber");
  const { papelDeFixture, vincularTodas } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  const R = {
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    lote: () => import("@/app/api/v1/emporio/settlements/route"),
    estornarLiq: () => import("@/app/api/v1/emporio/settlements/[id]/reverse/route"),
    estornarBaixa: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
    checks: () => import("@/app/api/v1/emporio/checks/route"),
    deposit: () => import("@/app/api/v1/emporio/checks/[id]/deposit/route"),
    clear: () => import("@/app/api/v1/emporio/checks/[id]/clear/route"),
    voltou: () => import("@/app/api/v1/emporio/checks/[id]/return/route"),
    temporaria: () => import("@/app/api/v1/emporio/checks/[id]/temporary-return/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M149 ${stamp}`, document: `M149${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    const empresa1 = { id: await empresaDeTeste(t.id) };
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M149", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M149 own", email: `m149-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
    });
    await vincularTodas(prisma, t.id, [], [loja.id]);
    const ator = { id: u.id as string, role: "OWNER" as const };
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const contaR = await Cx.criarContaAction(db, ator, { name: `M149 Conta ${stamp}`, bank: "Banco M149", company_id: empresa1.id } as Dado);
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const B1 = contaR.data.id as string;
    await prisma.bankAccount.update({ where: { id: B1 }, data: { company_id: empresa1.id } });
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    await abrirTurnoDeTeste(db, ator, loja.id);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const hoje = new Date(`${hojeStr}T00:00:00.000Z`);
    const mais = (n: number) => new Date(hoje.getTime() + n * DIA);

    const novoCliente = async (rotulo: string) => (await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `M149 ${rotulo} ${stamp}` } })).id as string;
    /** Títulos de um cliente (um por valor), vencendo em ordem. */
    const titulos = async (clienteId: string, valores: number[]) => {
      const r = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: loja.id, cost_center_id: receita, description: `Contrato ${(seq += 1)}`, amount: valores.reduce((s, v) => s + v, 0),
        issued_on: hoje, customer_id: clienteId, parcelas: valores.map((v, i) => ({ amount: v, due_date: mais(5 + i * 30) })),
      } as Dado);
      if (!r.ok) throw new Error(`criar: ${j(r)}`);
      return r.data.entries.map((e: Dado) => e.id as string);
    };
    const receberRota = (corpo: Dado) => chamar(tok, R.receber, "POST", "emporio/receivables/receive", { establishment_id: loja.id, ...corpo });
    const statusDe = async (id: string) => (await prisma.financialEntry.findUnique({ where: { id } }))?.status;
    const cheque = (extra: Dado = {}) => ({
      number: `${(seq += 1)}`, bank: "Sicredi", agency: "0001", account: "12345-6", holder_name: "Emitente M149", holder_document: CPF, good_for: emDias(10), ...extra,
    });
    const doCheque = async (id: string): Promise<Dado> => (id ? await P.emporioCheck.findUnique({ where: { id } }) : null) ?? {};
    const baixasDoCheque = async (id: string): Promise<Dado[]> => (id ? await P.financialPayment.findMany({ where: { emporio_check_id: id }, orderBy: { created_at: "asc" } }) : []);
    const movimentosDasBaixas = (ids: string[]) => P.cashMovement.count({ where: { financial_payment_id: { in: ids } } });
    const saldoConta = async (id: string) => (await Cx.saldosDasContas(db)).get(id) ?? 0;
    const depositar = (id: string) => chamar(tok, R.deposit, "POST", `emporio/checks/${id}/deposit`, { bank_account_id: B1 }, id);

    // ------------------------------------------------------------------ seção 1
    console.log("1. um cheque quita o título sem movimento");
    const c1 = await novoCliente("c1");
    const [e1] = await titulos(c1, [1000]);
    const k1 = chave("um");
    const r1 = await receberRota({ operation_key: k1, customer_id: c1, linhas: [{ method: "cheque", amount: 1000, check: cheque() }] });
    check("fiado_com_um_cheque_quita_sem_movimento: 201", r1.status === 201, `${r1.status} ${j(r1.corpo)}`);
    check("o título ficou pago", (await statusDe(e1)) === "paid");
    const ids1: string[] = r1.corpo?.data?.check_ids ?? [];
    check("a resposta traz um check_id", ids1.length === 1, j(r1.corpo?.data));
    const ch1 = ids1[0] ? await doCheque(ids1[0]) : null;
    check("o cheque nasce sem venda, na liquidação, do cliente, recebido, de 1.000", !!ch1 && ch1.sale_id === null && ch1.sale_payment_id === null && ch1.financial_payment_id === null &&
      ch1.settlement_id === r1.corpo?.data?.settlement_id && ch1.customer_id === c1 && ch1.establishment_id === loja.id && Number(ch1.amount) === 1000 && ch1.status === "recebido", j(ch1));
    check("o cheque guarda os dados do emitente", !!ch1 && ch1.holder_name === "Emitente M149" && ch1.holder_document === "52998224725" && ch1.agency === "0001" && ch1.account === "12345-6" && ch1.bank === "Sicredi");
    const bx1 = ids1[0] ? await baixasDoCheque(ids1[0]) : [];
    check("a baixa leva emporio_check_id e o meio cheque", bx1.length === 1 && bx1[0].method === "cheque" && Number(bx1[0].amount) === 1000, j(bx1));
    check("nenhum CashMovement nasce da baixa do cheque", (await movimentosDasBaixas(bx1.map((b) => b.id))) === 0);
    check("o Histórico do cheque está gravado", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, target_id: ids1[0], target_type: "cheque" } })) >= 1);

    // ------------------------------------------------------------------ seção 2
    console.log("\n2. cheque com dinheiro, dois cheques e cheque em vários títulos");
    const c2 = await novoCliente("c2");
    const [e2] = await titulos(c2, [1000]);
    const gaveta0 = await P.cashMovement.count({ where: { tenant_id: t.id, origin: "recebimento_fiado" } });
    const r2 = await receberRota({
      operation_key: chave("misto"), customer_id: c2,
      linhas: [{ method: "dinheiro", amount: 300 }, { method: "cheque", amount: 700, check: cheque() }],
    });
    check("cheque e dinheiro na mesma liquidação: 201", r2.status === 201, `${r2.status} ${j(r2.corpo)}`);
    const movs2: Dado[] = await P.cashMovement.findMany({ where: { tenant_id: t.id, origin: "recebimento_fiado" } });
    check("fiado_com_cheque_e_dinheiro_so_o_dinheiro_entra_na_gaveta: um movimento só, de 300, na gaveta", movs2.length === gaveta0 + 1 &&
      movs2.some((m) => Number(m.amount) === 300 && m.establishment_id === loja.id) && !movs2.some((m) => Number(m.amount) === 700), j(movs2.map((m) => m.amount)));
    check("a dívida quitou", (await statusDe(e2)) === "paid");

    const c3 = await novoCliente("c3");
    const e3 = await titulos(c3, [400, 600]);
    const r3 = await receberRota({
      operation_key: chave("dois"), customer_id: c3,
      linhas: [{ method: "cheque", amount: 400, check: cheque({ number: "A1" }) }, { method: "cheque", amount: 600, check: cheque({ number: "A2" }) }],
    });
    check("dois_cheques_na_mesma_liquidacao: 201 com dois check_ids", r3.status === 201 && (r3.corpo?.data?.check_ids ?? []).length === 2, `${r3.status} ${j(r3.corpo)}`);
    const dois: Dado[] = await P.emporioCheck.findMany({ where: { settlement_id: r3.corpo?.data?.settlement_id }, orderBy: { number: "asc" } });
    check("dois cheques na mesma liquidação, de 400 e 600", dois.length === 2 && Number(dois[0].amount) === 400 && Number(dois[1].amount) === 600, j(dois.map((d) => d.amount)));
    check("os dois títulos quitaram", (await statusDe(e3[0])) === "paid" && (await statusDe(e3[1])) === "paid");

    // ------------------------------------------------------------------ seção 3
    console.log("\n3. cheque incompleto e recusas da linha");
    const c4 = await novoCliente("c4");
    const [e4] = await titulos(c4, [500]);
    const r4 = await receberRota({ operation_key: chave("inc"), customer_id: c4, linhas: [{ method: "cheque", amount: 500, check: { number: "999" } }] });
    check("cheque_incompleto_no_fiado_grava_a_completar: 201", r4.status === 201, `${r4.status} ${j(r4.corpo)}`);
    const id4: string = r4.corpo?.data?.check_ids?.[0];
    const ch4 = id4 ? await doCheque(id4) : null;
    check("sem emitente: holder_name vazio, nunca o nome do cliente", !!ch4 && ch4.holder_name === "", j(ch4));
    const lista = await chamar(tok, R.checks, "GET", "emporio/checks");
    check("aparece A completar na carteira", (lista.corpo?.data ?? []).find((c: Dado) => c.id === id4)?.incomplete === true);
    const dep4 = id4 ? await depositar(id4) : ({ status: 0, corpo: {} } as Resp);
    check("e não deposita (409 CHEQUE_INCOMPLETO)", erroDe(dep4, 409, undefined, "CHEQUE_INCOMPLETO"), `${dep4.status} ${j(dep4.corpo?.error)}`);
    check("o título quitou mesmo assim", (await statusDe(e4)) === "paid");

    const c5 = await novoCliente("c5");
    await titulos(c5, [500]);
    const semCli = await receberRota({ operation_key: chave("sc"), linhas: [{ method: "cheque", amount: 100, entry_id: (await P.financialEntry.findFirst({ where: { emporio_customer_id: c5 } })).id, check: cheque() }] });
    check("cheque de linha sem cliente recusa 422 em linhas", erroDe(semCli, 422, "linhas", "VALIDATION_ERROR"), `${semCli.status} ${j(semCli.corpo?.error)}`);
    const docRuim = await receberRota({ operation_key: chave("dr"), customer_id: c5, linhas: [{ method: "cheque", amount: 100, check: cheque({ holder_document: "529.982.247-26" }) }] });
    check("CPF inválido do emitente recusa 422 em linhas", erroDe(docRuim, 422, "linhas"), `${docRuim.status} ${j(docRuim.corpo?.error)}`);
    const passa = await receberRota({ operation_key: chave("ps"), customer_id: c5, linhas: [{ method: "cheque", amount: 900, check: cheque() }] });
    check("cheque maior que a dívida recusa 422 em linhas", erroDe(passa, 422, "linhas"), `${passa.status} ${j(passa.corpo?.error)}`);
    check("nenhuma recusa deixou cheque", (await P.emporioCheck.count({ where: { customer_id: c5 } })) === 0);

    // ------------------------------------------------------------------ seção 4
    console.log("\n4. estorno da liquidação (C25)");
    const c6 = await novoCliente("c6");
    const [e6] = await titulos(c6, [1000]);
    const r6 = await receberRota({ operation_key: chave("n6"), customer_id: c6, linhas: [{ method: "cheque", amount: 1000, check: cheque() }] });
    const id6: string = r6.corpo?.data?.check_ids?.[0];
    const est6 = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${r6.corpo?.data?.settlement_id}/reverse`, { operation_key: chave("e6"), reason: "Cliente desistiu" }, String(r6.corpo?.data?.settlement_id));
    check("estornar_liquidacao_com_cheque_na_carteira_devolve_ao_cliente: 201", est6.status === 201, `${est6.status} ${j(est6.corpo)}`);
    const ch6 = id6 ? await doCheque(id6) : null;
    check("o cheque foi para devolvido_ao_cliente, com data e motivo", !!ch6 && ch6.status === "devolvido_ao_cliente" && ch6.returned_at !== null && ch6.return_reason === "Cliente desistiu", j(ch6));
    check("a dívida voltou", (await statusDe(e6)) === "pending");
    check("o Histórico do cheque registra a devolução", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, target_id: id6, action: "cheque.devolvido_ao_cliente" } })) === 1);

    const c7 = await novoCliente("c7");
    const [e7] = await titulos(c7, [1000]);
    const r7 = await receberRota({ operation_key: chave("n7"), customer_id: c7, linhas: [{ method: "cheque", amount: 1000, check: cheque() }] });
    const id7: string = r7.corpo?.data?.check_ids?.[0];
    const dep7 = await depositar(id7);
    check("o cheque completo deposita", dep7.status === 200, `${dep7.status} ${j(dep7.corpo?.error)}`);
    const est7 = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${r7.corpo?.data?.settlement_id}/reverse`, { operation_key: chave("e7"), reason: "Engano" }, String(r7.corpo?.data?.settlement_id));
    check("estornar_liquidacao_com_cheque_depositado_recusa_CHECK_LEFT_WALLET: 409", erroDe(est7, 409, undefined, "CHECK_LEFT_WALLET"), `${est7.status} ${j(est7.corpo?.error)}`);
    check("nada mudou: título pago, cheque depositado, sem estorno", (await statusDe(e7)) === "paid" && (await doCheque(id7)).status === "depositado" &&
      (await baixasDoCheque(id7)).length === 1);

    // Task 4: o cheque reapresentado (depois da devolução temporária) ainda está na carteira: a liquidação estorna.
    const c7b = await novoCliente("c7b");
    const [e7b] = await titulos(c7b, [700]);
    const r7b = await receberRota({ operation_key: chave("n7b"), customer_id: c7b, linhas: [{ method: "cheque", amount: 700, check: cheque() }] });
    const id7b: string = r7b.corpo?.data?.check_ids?.[0];
    await depositar(id7b);
    const tmp7b = await chamar(tok, R.temporaria, "POST", `emporio/checks/${id7b}/temporary-return`, { reason: "Sem fundos, reapresentar", good_for: emDias(15) }, id7b);
    check("o cheque do fiado vai para reapresentado", tmp7b.status === 200 && (await doCheque(id7b)).status === "reapresentado", `${tmp7b.status} ${j(tmp7b.corpo?.error)}`);
    const est7b = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${r7b.corpo?.data?.settlement_id}/reverse`, { operation_key: chave("e7b"), reason: "Cliente desistiu" }, String(r7b.corpo?.data?.settlement_id));
    check("estornar_liquidacao_com_cheque_reapresentado_devolve_ao_cliente: 201", est7b.status === 201, `${est7b.status} ${j(est7b.corpo)}`);
    const ch7b = await doCheque(id7b);
    check("o cheque reapresentado foi para devolvido_ao_cliente, com o motivo", ch7b.status === "devolvido_ao_cliente" && ch7b.return_reason === "Cliente desistiu", j(ch7b));
    check("a dívida voltou", (await statusDe(e7b)) === "pending");

    // ------------------------------------------------------------------ seção 5
    console.log("\n5. estorno individual de baixa com cheque (R4)");
    const c8 = await novoCliente("c8");
    const [e8] = await titulos(c8, [800]);
    const r8 = await receberRota({ operation_key: chave("n8"), customer_id: c8, linhas: [{ method: "cheque", amount: 800, check: cheque() }] });
    const id8: string = r8.corpo?.data?.check_ids?.[0];
    const bx8 = await baixasDoCheque(id8);
    const ind = await chamar(tok, R.estornarBaixa, "POST", `emporio/payments/${bx8[0]?.id}/reverse`, { operation_key: chave("i8"), reason: "Parte" }, bx8[0]?.id);
    check("estorno_individual_de_baixa_com_cheque_recusa_CHECK_IN_PAYMENT: 409", erroDe(ind, 409, undefined, "CHECK_IN_PAYMENT"), `${ind.status} ${j(ind.corpo?.error)}`);
    check("e nada foi estornado", (await baixasDoCheque(id8)).length === 1 && (await statusDe(e8)) === "paid");

    // Liquidação mista (dinheiro 300 + cheque 700) cujo cheque já voltou.
    const c8b = await novoCliente("c8b");
    const [e8b] = await titulos(c8b, [1000]);
    const r8b = await receberRota({
      operation_key: chave("n8b"), customer_id: c8b,
      linhas: [{ method: "dinheiro", amount: 300 }, { method: "cheque", amount: 700, check: cheque() }],
    });
    const id8b: string = r8b.corpo?.data?.check_ids?.[0];
    await depositar(id8b);
    const vol8b = await chamar(tok, R.voltou, "POST", `emporio/checks/${id8b}/return`, { reason: "Sem fundos" }, id8b);
    check("o cheque da liquidação mista voltou", vol8b.status === 200 && (await statusDe(e8b)) === "pending", `${vol8b.status} ${j(vol8b.corpo?.error)}`);
    // Achado do juiz 2: a premissa "a liquidação recusa PAYMENT_ALREADY_REVERSED" não se confirma. A liquidação só estorna as baixas
    // vivas, então depois do cheque voltar ela estorna a parte em dinheiro e segue (nada a recusar, nada a trocar de mensagem).
    const est8b = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${r8b.corpo?.data?.settlement_id}/reverse`, { operation_key: chave("e8b"), reason: "Engano" }, String(r8b.corpo?.data?.settlement_id));
    const inversos: Dado[] = await P.cashMovement.findMany({ where: { tenant_id: t.id, reverses_movement_id: { not: null } }, orderBy: { created_at: "desc" } });
    check("estornar_liquidacao_mista_depois_do_cheque_voltar_estorna_so_o_dinheiro: 201, um inverso de 300 na gaveta", est8b.status === 201 && Number(inversos[0]?.amount) === 300, `${est8b.status} ${j(est8b.corpo?.error)}`);
    const est8c = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${r8b.corpo?.data?.settlement_id}/reverse`, { operation_key: chave("e8c"), reason: "De novo" }, String(r8b.corpo?.data?.settlement_id));
    check("e repetir a liquidação inteira recusa 409 PAYMENT_ALREADY_REVERSED", erroDe(est8c, 409, undefined, "PAYMENT_ALREADY_REVERSED"), `${est8c.status} ${j(est8c.corpo?.error)}`);

    // ------------------------------------------------------------------ seção 6
    console.log("\n6. compensar e devolvido pelo banco");
    const b0 = await saldoConta(B1);
    const clr = await chamar(tok, R.clear, "POST", `emporio/checks/${id7}/clear`, {}, id7);
    check("compensar_cheque_do_fiado_credita_o_banco_uma_vez: 200", clr.status === 200, `${clr.status} ${j(clr.corpo?.error)}`);
    const movC: Dado[] = await P.cashMovement.findMany({ where: { check_id: id7, origin: "cheque_compensado" } });
    check("um movimento cheque_compensado, sem venda, de 1.000", movC.length === 1 && movC[0].sale_id === null && Number(movC[0].amount) === 1000, j(movC));
    check("o banco ganhou 1.000", (await saldoConta(B1)) === b0 + 100000, `${await saldoConta(B1)} ${b0}`);
    const clr2 = await chamar(tok, R.clear, "POST", `emporio/checks/${id7}/clear`, {}, id7);
    check("compensar de novo recusa 409 e não duplica", clr2.status === 409 && (await P.cashMovement.count({ where: { check_id: id7 } })) === 1, `${clr2.status}`);

    const c9 = await novoCliente("c9");
    const [e9] = await titulos(c9, [1000]);
    const r9 = await receberRota({ operation_key: chave("n9"), customer_id: c9, linhas: [{ method: "cheque", amount: 1000, check: cheque() }] });
    const id9: string = r9.corpo?.data?.check_ids?.[0];
    await depositar(id9);
    const b9 = await saldoConta(B1);
    const vol = await chamar(tok, R.voltou, "POST", `emporio/checks/${id9}/return`, { reason: "Sem fundos" }, id9);
    check("cheque_do_fiado_voltou_definitivo_devolve_a_divida: 200", vol.status === 200, `${vol.status} ${j(vol.corpo?.error)}`);
    const bx9 = await baixasDoCheque(id9);
    check("a baixa fica com reversed_at e ganha uma negativa (nada apagado)", bx9.length === 1 && bx9[0].reversed_at !== null &&
      (await P.financialPayment.count({ where: { reverses_payment_id: bx9[0].id } })) === 1);
    check("o título voltou a pendente e o banco não mexeu", (await statusDe(e9)) === "pending" && (await saldoConta(B1)) === b9);
    check("o cheque ficou devolvido", (await doCheque(id9)).status === "devolvido");

    const c10 = await novoCliente("c10");
    const e10 = await titulos(c10, [1000, 1000, 1000]);
    const r10 = await receberRota({ operation_key: chave("n10"), customer_id: c10, linhas: [{ method: "cheque", amount: 2500, check: cheque() }] });
    const id10: string = r10.corpo?.data?.check_ids?.[0];
    const bx10 = id10 ? await baixasDoCheque(id10) : [];
    check("o cheque de 2.500 gerou três baixas (1.000, 1.000, 500), todas com o cheque", bx10.length === 3 && j(bx10.map((b) => Number(b.amount))) === j([1000, 1000, 500]), j(bx10.map((b) => b.amount)));
    check("um cheque só", !!id10 && (await P.emporioCheck.count({ where: { settlement_id: r10.corpo?.data?.settlement_id } })) === 1);
    await depositar(id10);
    const vol10 = await chamar(tok, R.voltou, "POST", `emporio/checks/${id10}/return`, { reason: "Sustado" }, id10);
    check("cheque_do_fiado_em_varios_titulos_voltou_estorna_todas_as_baixas: 200", vol10.status === 200, `${vol10.status} ${j(vol10.corpo?.error)}`);
    const bx10b = await baixasDoCheque(id10);
    check("as três baixas estornadas, uma negativa para cada", bx10b.every((b) => b.reversed_at !== null) &&
      (await P.financialPayment.count({ where: { reverses_payment_id: { in: bx10b.map((b) => b.id) } } })) === 3);
    const st10 = await Promise.all(e10.map(statusDe));
    check("os três títulos voltaram a pendente", st10.every((s) => s === "pending"), j(st10));

    // ------------------------------------------------------------------ seção 7
    console.log("\n7. repetição da chave e lote");
    const antes = await P.emporioCheck.count({ where: { tenant_id: t.id } });
    const rep = await receberRota({ operation_key: k1, customer_id: c1, linhas: [{ method: "cheque", amount: 1000, check: cheque() }] });
    check("repeticao_da_chave_nao_cria_outro_cheque: a resposta é a mesma (200, replay)", rep.status === 200 && j(rep.corpo?.data?.check_ids) === j(ids1) && rep.corpo?.data?.settlement_id === r1.corpo?.data?.settlement_id, `${rep.status} ${j(rep.corpo)}`);
    check("e nenhum cheque novo nasceu", (await P.emporioCheck.count({ where: { tenant_id: t.id } })) === antes);

    const c11 = await novoCliente("c11");
    const [e11] = await titulos(c11, [600]);
    const lote = await chamar(tok, R.lote, "POST", "emporio/settlements", {
      kind: "receber", operation_key: chave("lote"), establishment_id: loja.id,
      linhas: [{ customer_id: c11, method: "cheque", amount: 600, check: cheque() }],
    });
    check("o lote leva o cheque pelo mesmo caminho: 201 com um cheque ligado à liquidação", lote.status === 201 && (lote.corpo?.data?.check_ids ?? []).length === 1 && (await statusDe(e11)) === "paid", `${lote.status} ${j(lote.corpo)}`);

    // ------------------------------------------------------------------ seção 8
    console.log("\n8. ficha_do_cliente: o cheque do fiado (sem venda) na ficha e nos recebimentos");
    const fichaRota = () => import("@/app/api/v1/emporio/customers/[id]/route");
    const recibosRota = () => import("@/app/api/v1/emporio/customers/[id]/receipts/route");
    const ficha = async (cli: string) => {
      const f = await chamar(tok, fichaRota, "GET", `emporio/customers/${cli}`, undefined, cli);
      const r = await chamar(tok, recibosRota, "GET", `emporio/customers/${cli}/receipts`, undefined, cli);
      return { resumo: (f.corpo?.data?.resumo ?? {}) as Dado, itens: (r.corpo?.data?.items ?? []) as Dado[], status: [f.status, r.status] };
    };
    const doTipo = (itens: Dado[], kind: string) => itens.filter((i) => i.kind === kind);

    const fa = await novoCliente("f-a");
    await titulos(fa, [100]);
    const ra = await receberRota({ operation_key: chave("fa"), customer_id: fa, linhas: [{ method: "cheque", amount: 100, check: cheque() }] });
    const ida: string = ra.corpo?.data?.check_ids?.[0];
    const sa = await ficha(fa);
    const chA = doTipo(sa.itens, "cheque");
    check("fiado_so_em_cheque_aparece_na_ficha: um item de cheque de 100, sem venda, em carteira", chA.length === 1 && chA[0].id === ida &&
      chA[0].sale_id === null && chA[0].check_status === "recebido" && chA[0].amount === 100, j(sa));
    check("cheque_do_fiado_em_carteira_conta_no_em_aberto_e_nao_no_recebido: em_aberto 100, recebido 0", sa.resumo.em_aberto === 100 && sa.resumo.recebido === 0, j(sa.resumo));

    await depositar(ida);
    await chamar(tok, R.clear, "POST", `emporio/checks/${ida}/clear`, {}, ida);
    const sa2 = await ficha(fa);
    check("cheque_do_fiado_compensado_soma_no_recebido_uma_vez: recebido 100, em_aberto 0, um item só", sa2.resumo.recebido === 100 && sa2.resumo.em_aberto === 0 &&
      sa2.itens.length === 1 && sa2.itens[0].check_status === "compensado", j({ r: sa2.resumo, n: sa2.itens.length }));

    const fc = await novoCliente("f-c");
    await titulos(fc, [100]);
    const rc = await receberRota({
      operation_key: chave("fc"), customer_id: fc,
      linhas: [{ method: "dinheiro", amount: 40 }, { method: "cheque", amount: 60, check: cheque() }],
    });
    const sc = await ficha(fc);
    check("fiado_dinheiro_mais_cheque_lista_as_duas_partes: fiado 40 e cheque 60", rc.status === 201 && doTipo(sc.itens, "fiado").length === 1 && doTipo(sc.itens, "fiado")[0].amount === 40 &&
      doTipo(sc.itens, "cheque").length === 1 && doTipo(sc.itens, "cheque")[0].amount === 60, j(sc.itens.map((i) => [i.kind, i.amount])));
    check("o recebido é só o dinheiro (40) e o cheque em carteira está no em_aberto (60)", sc.resumo.recebido === 40 && sc.resumo.em_aberto === 60, j(sc.resumo));

    const fd = await novoCliente("f-d");
    await titulos(fd, [100]);
    const rd = await receberRota({ operation_key: chave("fd"), customer_id: fd, linhas: [{ method: "cheque", amount: 100, check: cheque() }] });
    const idd: string = rd.corpo?.data?.check_ids?.[0];
    const estd = await chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${rd.corpo?.data?.settlement_id}/reverse`, { operation_key: chave("ed"), reason: "Engano" }, String(rd.corpo?.data?.settlement_id));
    const sd = await ficha(fd);
    const chD = doTipo(sd.itens, "cheque");
    check("cheque_do_fiado_devolvido_ao_cliente_aparece_e_nao_soma: item na situação nova, recebido 0", estd.status === 201 && chD.length === 1 && chD[0].id === idd &&
      chD[0].check_status === "devolvido_ao_cliente" && sd.resumo.recebido === 0, j({ s: estd.status, itens: sd.itens.map((i) => [i.kind, i.check_status]), r: sd.resumo }));
    check("e o cheque devolvido não conta no em_aberto: só a dívida de volta (100)", sd.resumo.em_aberto === 100, j(sd.resumo));
  } finally {
    const { prisma: pr } = await import("@/lib/prisma");
    for (const id of tenantIds) await pr.tenant.delete({ where: { id } }).catch(() => undefined);
  }

  if (falhas > 0) {
    console.log(`\n❌ M149: ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M149: tudo certo");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
