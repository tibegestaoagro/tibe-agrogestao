import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M140: Módulo 39 (Empório), Documento Mestre, Entrega 2a: baixa parcial, liquidação, estorno e saldo negativo (servidor).
 * Roda: `npm run test:m140`
 *
 * Tudo pelas ROTAS (Request construído com token), os dados de apoio por action ou prisma.
 *
 * Seção 1: título de 1.000 pago em 400 (parcial) e 600 (liquidada); valor acima do aberto; chave repetida do pagar.
 * Seção 2: estorno parcial (300), teto, estorno inteiro (`reversed_at`), estorno do resto, baixa já estornada.
 * Seção 3: clique duplo (mesma chave, em série e em paralelo), chave de outra operação, estorno sem motivo.
 * Seção 4: liquidação de duas contas estornada de uma vez.
 * Seção 5: recebimento de fiado em dinheiro estornado (dívida volta, gaveta devolve) e a gaveta sem saldo.
 * Seção 6: saldo negativo da conta bancária (pagar, transferir, estornar), e a gaveta segue com INSUFFICIENT_CASH.
 * Seção 7: permissão (Gestor e Vendedor 403), outro tenant 404, baixa da fazenda, invariantes do banco.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💸 M140: Módulo 39 (Empório), Documento Mestre, Entrega 2a: baixa parcial, liquidação, estorno e saldo negativo\n");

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
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const { criarContaAvulsaAction, listarContasAPagarAction } = await import("@/lib/actions/emporio-despesas");
  const { saldoDoCaixa, saldosDasContas } = await import("@/lib/actions/emporio-caixa");
  const { papelFinanceiro } = await import("./_emporio-papel");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    transferir: () => import("@/app/api/v1/emporio/cash/transfers/route"),
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    contas: () => import("@/app/api/v1/emporio/bank-accounts/route"),
    avulsa: () => import("@/app/api/v1/emporio/payables/route"),
    estornar: () => import("@/app/api/v1/emporio/payments/[id]/reverse/route"),
    estornarLiq: () => import("@/app/api/v1/emporio/settlements/[id]/reverse/route"),
  };

  async function mundo(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M140 ${rotulo} ${stamp}`, document: `M140${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: `Loja ${rotulo}` } });
    const db = prismaForTenant(t.id);
    const { companyId } = await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mk = (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
      prisma.user.create({
        data: { tenant_id: t.id, name: `M140 ${suf}`, email: `m140-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra },
      });
    const owner = await mk("own", "OWNER");
    const gestor = await mk("gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
    const vendedor = await mk("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });
    const financeiro = await mk("fin", "OPERADOR", papelFinanceiro());
    for (const u of [gestor, vendedor]) {
      await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: u.id, establishment_id: loja.id } });
    }
    const token = async (u: { email: string }) =>
      String(
        ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
        }))).json()) as Dado)?.data?.access_token ?? "",
      );
    return {
      tenantId: t.id as string,
      companyId: companyId as string,
      loja: loja.id as string,
      db,
      ator: { id: owner.id as string, role: "OWNER" as const },
      tok: { owner: await token(owner), gestor: await token(gestor), vendedor: await token(vendedor), financeiro: await token(financeiro) },
    };
  }

  try {
    const T = await mundo("A");
    const db = T.db;
    const centro = await centroDeDespesaDeTeste(db);

    const mkConta = async (name: string, inicial: number) => {
      const r = await chamar(T.tok.owner, R.contas, "POST", "emporio/bank-accounts", { name, company_id: T.companyId });
      const id = String(r.corpo.data?.id ?? "");
      if (inicial > 0) {
        await prisma.cashMovement.create({
          data: { tenant_id: T.tenantId, bank_account_id: id, direction: "entrada", origin: "implantacao", amount: inicial, occurred_at: new Date() },
        });
      }
      return id;
    };
    const saldoConta = async (id: string) => (await saldosDasContas(db)).get(id) ?? 0;
    const titulo = async (valor: number, descricao: string) => {
      const r = await criarContaAvulsaAction(db, T.ator, {
        cost_center_id: centro, establishment_id: T.loja, description: descricao, amount: valor, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
      });
      if (!r.ok) throw new Error(`titulo: ${j(r)}`);
      return r.data.entry.entry_id;
    };
    const conta = async (id: string) => {
      const l = await listarContasAPagarAction(db, T.ator, { status: "all", limit: 500 });
      if (!l.ok) throw new Error(j(l));
      return l.data.find((c) => c.entry_id === id)!;
    };
    const pagar = (corpo: Dado) => chamar(T.tok.owner, R.pagar, "POST", "emporio/payables/pay", corpo);
    const estornar = (tok: string, paymentId: string, corpo: Dado) => chamar(tok, R.estornar, "POST", `emporio/payments/${paymentId}/reverse`, corpo, paymentId);
    const estornarLiq = (tok: string, id: string, corpo: Dado) => chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${id}/reverse`, corpo, id);

    const B1 = await mkConta("Conta 1", 10000);

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: baixa parcial e liquidada");
    const E1 = await titulo(1000, "Aluguel parcelado");
    const p1 = await pagar({ entry_ids: [E1], from: { bank_account_id: B1 }, valores: [{ entry_id: E1, amount: 400 }], operation_key: `m140-${stamp}-p1` });
    const pg1 = p1.corpo.data?.payments?.[0];
    check("pagar 400 de 1.000: 201, parcial, falta 600", p1.status === 201 && pg1?.amount === 400 && pg1?.situation === "parcial" && pg1?.balance === 600, `${p1.status} ${j(p1.corpo)}`);
    const c1 = await conta(E1);
    check("a lista traz pago 400, saldo 600 e situação parcial; a conta segue pendente", c1.paid_amount === 400 && c1.open_amount === 600 && c1.situation === "parcial" && c1.status === "pending", j(c1));
    const liq1 = await prisma.emporioSettlement.findFirst({ where: { id: String(p1.corpo.data?.settlement_id) } });
    const baixa1 = await prisma.financialPayment.findFirst({ where: { id: String(pg1?.financial_payment_id) } });
    check("a baixa está ligada a uma liquidação do tipo pagar", liq1?.kind === "pagar" && baixa1?.settlement_id === liq1.id, j({ liq1, baixa1 }));
    check("o saldo da conta caiu 400", (await saldoConta(B1)) === 960000, String(await saldoConta(B1)));
    const p1b = await pagar({ entry_ids: [E1], from: { bank_account_id: B1 }, valores: [{ entry_id: E1, amount: 400 }], operation_key: `m140-${stamp}-p1` });
    check(
      "chave repetida do pagar: devolve a mesma liquidação, sem pagar de novo",
      p1b.corpo.data?.settlement_id === p1.corpo.data?.settlement_id && (await prisma.financialPayment.count({ where: { entry_id: E1 } })) === 1 && (await saldoConta(B1)) === 960000,
      j(p1b.corpo),
    );
    const p1c = await pagar({ entry_ids: [E1], from: { bank_account_id: B1 }, valores: [{ entry_id: E1, amount: 100 }], operation_key: `m140-${stamp}-p1` });
    check("mesma chave do pagar com OUTRO valor: 409 CONFLICT em operation_key", erroDe(p1c, 409, "operation_key", "CONFLICT"), `${p1c.status} ${j(p1c.corpo)}`);
    const Eoutra = await titulo(50, "Conta de outra chave");
    const p1d = await pagar({ entry_ids: [Eoutra], from: { bank_account_id: B1 }, operation_key: `m140-${stamp}-p1` });
    check("mesma chave do pagar com OUTRA conta: 409 CONFLICT em operation_key, e nada foi pago", erroDe(p1d, 409, "operation_key", "CONFLICT") && (await prisma.financialPayment.count({ where: { entry_id: Eoutra } })) === 0 && (await prisma.financialPayment.count({ where: { entry_id: E1 } })) === 1, `${p1d.status} ${j(p1d.corpo)}`);
    const p2 = await pagar({ entry_ids: [E1], from: { bank_account_id: B1 } });
    const pg2 = p2.corpo.data?.payments?.[0];
    check("pagar sem valores quita o aberto (600): liquidada", p2.status === 201 && pg2?.amount === 600 && pg2?.situation === "liquidada" && pg2?.balance === 0, `${p2.status} ${j(p2.corpo)}`);
    check("a conta ficou paga", (await conta(E1)).status === "paid" && (await conta(E1)).situation === "liquidada");
    const E2 = await titulo(100, "Conta pequena");
    const acima = await pagar({ entry_ids: [E2], from: { bank_account_id: B1 }, valores: [{ entry_id: E2, amount: 150 }] });
    check("valor acima do aberto: 422 AMOUNT_EXCEEDS_OPEN no campo valores", erroDe(acima, 422, "valores", "AMOUNT_EXCEEDS_OPEN"), `${acima.status} ${j(acima.corpo)}`);
    check("a recusa não gravou baixa", (await prisma.financialPayment.count({ where: { entry_id: E2 } })) === 0);

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: estorno parcial, teto e estorno inteiro");
    const idP1 = String(pg1.financial_payment_id);
    const idP2 = String(pg2.financial_payment_id);
    const e300 = await estornar(T.tok.owner, idP2, { operation_key: `m140-${stamp}-e300`, reason: "Pagou a mais", amount: 300 });
    check("estornar 300 da segunda baixa: 201", e300.status === 201 && e300.corpo.data?.total === 300 && e300.corpo.data?.reversals?.[0]?.fully_reversed === false, `${e300.status} ${j(e300.corpo)}`);
    const c2 = await conta(E1);
    check("saldo 300, parcial, pago 700, de volta a pendente", c2.open_amount === 300 && c2.paid_amount === 700 && c2.situation === "parcial" && c2.status === "pending", j(c2));
    const movP2 = await prisma.cashMovement.findFirst({ where: { financial_payment_id: idP2 } });
    const negP2 = await prisma.financialPayment.findFirst({ where: { reverses_payment_id: idP2 } });
    const movEstorno = await prisma.cashMovement.findFirst({ where: { origin: "estorno_baixa", reverses_movement_id: movP2?.id } });
    check("extrato: a saída de 600 e a entrada de 300 do estorno, hoje, na mesma conta", movP2?.direction === "saida" && Number(movP2.amount) === 600 && movEstorno?.direction === "entrada" && Number(movEstorno.amount) === 300 && movEstorno.bank_account_id === B1 && movEstorno.financial_payment_id === negP2?.id && movEstorno.occurred_at.getTime() > Date.now() - 60_000, j({ movP2, movEstorno }));
    check("a baixa negativa vale -300, com motivo", Number(negP2?.amount) === -300 && negP2?.reversal_reason === "Pagou a mais");
    check("a original NÃO foi marcada (estorno parcial)", (await prisma.financialPayment.findUnique({ where: { id: idP2 } }))?.reversed_at === null);
    check("o saldo da conta voltou 300 (de 9.000 para 9.300)", (await saldoConta(B1)) === 930000, String(await saldoConta(B1)));
    const alem = await estornar(T.tok.owner, idP2, { operation_key: `m140-${stamp}-alem`, reason: "De novo", amount: 400 });
    check("estornar além do teto (400 de 300 restantes): 422 AMOUNT_EXCEEDS_REVERSIBLE no campo amount", erroDe(alem, 422, "amount", "AMOUNT_EXCEEDS_REVERSIBLE"), `${alem.status} ${j(alem.corpo)}`);
    const eP1 = await estornar(T.tok.owner, idP1, { operation_key: `m140-${stamp}-eP1`, reason: "Pagamento errado" });
    check("estornar a primeira inteira (400): 201 e a original ganha reversed_at", eP1.status === 201 && eP1.corpo.data?.reversals?.[0]?.fully_reversed === true && (await prisma.financialPayment.findUnique({ where: { id: idP1 } }))?.reversed_at !== null, `${eP1.status} ${j(eP1.corpo)}`);
    const c3 = await conta(E1);
    check("pago líquido 300, saldo 700, parcial", c3.paid_amount === 300 && c3.open_amount === 700 && c3.situation === "parcial", j(c3));
    const eResto = await estornar(T.tok.owner, idP2, { operation_key: `m140-${stamp}-eresto`, reason: "Resto" });
    check("sem amount estorna o que falta (300): a segunda ganha reversed_at", eResto.status === 201 && eResto.corpo.data?.total === 300 && (await prisma.financialPayment.findUnique({ where: { id: idP2 } }))?.reversed_at !== null, `${eResto.status} ${j(eResto.corpo)}`);
    const c4 = await conta(E1);
    check("a conta voltou a aberta: pago 0, saldo 1.000", c4.paid_amount === 0 && c4.open_amount === 1000 && c4.situation === "aberta" && c4.status === "pending", j(c4));
    check("o saldo da conta voltou ao início (10.000)", (await saldoConta(B1)) === 1000000, String(await saldoConta(B1)));
    const jaTodo = await estornar(T.tok.owner, idP2, { operation_key: `m140-${stamp}-ja`, reason: "Outra vez" });
    check("estornar de novo a baixa zerada: 409 PAYMENT_ALREADY_REVERSED", erroDe(jaTodo, 409, undefined, "PAYMENT_ALREADY_REVERSED"), `${jaTodo.status} ${j(jaTodo.corpo)}`);
    const jaP1 = await estornar(T.tok.owner, idP1, { operation_key: `m140-${stamp}-ja1`, reason: "Outra vez" });
    check("o mesmo para a primeira baixa", erroDe(jaP1, 409, undefined, "PAYMENT_ALREADY_REVERSED"), `${jaP1.status} ${j(jaP1.corpo)}`);
    const emEstorno = await estornar(T.tok.owner, String(negP2?.id), { operation_key: `m140-${stamp}-neg`, reason: "Estornar o estorno" });
    check("estornar uma baixa negativa: 422 PAYMENT_IS_REVERSAL", erroDe(emEstorno, 422, undefined, "PAYMENT_IS_REVERSAL"), `${emEstorno.status} ${j(emEstorno.corpo)}`);
    const hist = await prisma.emporioAuditLog.count({ where: { tenant_id: T.tenantId, action: "baixa.estornar" } });
    check("cada estorno gravou no Histórico (3)", hist === 3, String(hist));

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: clique duplo e motivo");
    const E3 = await titulo(500, "Conta do clique duplo");
    const p3 = await pagar({ entry_ids: [E3], from: { bank_account_id: B1 } });
    const idP3 = String(p3.corpo.data?.payments?.[0]?.financial_payment_id);
    const k = `m140-${stamp}-dup`;
    const d1 = await estornar(T.tok.owner, idP3, { operation_key: k, reason: "Clique duplo", amount: 200 });
    const d2 = await estornar(T.tok.owner, idP3, { operation_key: k, reason: "Clique duplo", amount: 200 });
    check("mesma chave em série: 201 e depois 200 com o mesmo estorno", d1.status === 201 && d2.status === 200 && d2.corpo.data?.settlement_id === d1.corpo.data?.settlement_id, `${d1.status} ${d2.status}`);
    check("só um estorno foi gravado", (await prisma.financialPayment.count({ where: { reverses_payment_id: idP3 } })) === 1 && (await prisma.cashMovement.count({ where: { origin: "estorno_baixa", reverses_movement_id: (await prisma.cashMovement.findFirst({ where: { financial_payment_id: idP3 } }))?.id } })) === 1);
    const outraBaixa = await estornar(T.tok.owner, idP2, { operation_key: k, reason: "Chave de outro", amount: 1 });
    check("a chave de um estorno usada em outra baixa: 409 CONFLICT em operation_key", erroDe(outraBaixa, 409, "operation_key", "CONFLICT"), `${outraBaixa.status} ${j(outraBaixa.corpo)}`);
    const E3b = await titulo(100, "Clique duplo paralelo");
    const p3b = await pagar({ entry_ids: [E3b], from: { bank_account_id: B1 } });
    const idP3b = String(p3b.corpo.data?.payments?.[0]?.financial_payment_id);
    const kp = `m140-${stamp}-par`;
    const [pa, pb] = await Promise.all([
      estornar(T.tok.owner, idP3b, { operation_key: kp, reason: "Paralelo" }),
      estornar(T.tok.owner, idP3b, { operation_key: kp, reason: "Paralelo" }),
    ]);
    check("duas chamadas simultâneas com a mesma chave: as duas respondem bem", [pa.status, pb.status].every((s) => s === 200 || s === 201), `${pa.status} ${pb.status} ${j(pa.corpo)} ${j(pb.corpo)}`);
    check("e só um estorno existe", (await prisma.financialPayment.count({ where: { reverses_payment_id: idP3b } })) === 1);
    // Corrida do teto: dois estornos parciais de 300 sobre uma baixa de 400, com chaves DIFERENTES.
    const E3c = await titulo(400, "Corrida do teto");
    const p3c = await pagar({ entry_ids: [E3c], from: { bank_account_id: B1 } });
    const idP3c = String(p3c.corpo.data?.payments?.[0]?.financial_payment_id);
    const [ca, cb] = await Promise.all([
      estornar(T.tok.owner, idP3c, { operation_key: `m140-${stamp}-teto-a`, reason: "Corrida A", amount: 300 }),
      estornar(T.tok.owner, idP3c, { operation_key: `m140-${stamp}-teto-b`, reason: "Corrida B", amount: 300 }),
    ]);
    const statusCorrida = [ca.status, cb.status].sort();
    check(
      "dois estornos de 300 em paralelo sobre uma baixa de 400: um 201 e um 422 AMOUNT_EXCEEDS_REVERSIBLE (nenhum 500)",
      statusCorrida[0] === 201 && statusCorrida[1] === 422 && [ca, cb].some((r) => erroDe(r, 422, "amount", "AMOUNT_EXCEEDS_REVERSIBLE")),
      `${ca.status} ${cb.status} ${j(ca.corpo).slice(0, 200)} ${j(cb.corpo).slice(0, 200)}`,
    );
    const somaEstornos = (await prisma.financialPayment.aggregate({ where: { reverses_payment_id: idP3c }, _sum: { amount: true } }))._sum.amount?.toNumber() ?? 0;
    check("a soma dos estornos da baixa no banco é no máximo 400 (aqui, exatamente 300)", Math.abs(somaEstornos) <= 400 && somaEstornos === -300, String(somaEstornos));
    const semMotivo = await estornar(T.tok.owner, idP3, { operation_key: `m140-${stamp}-sm`, reason: "   ", amount: 100 });
    check("estorno sem motivo: 422 REASON_REQUIRED no campo reason", erroDe(semMotivo, 422, "reason", "REASON_REQUIRED"), `${semMotivo.status} ${j(semMotivo.corpo)}`);
    const semMotivo2 = await estornar(T.tok.owner, idP3, { operation_key: `m140-${stamp}-sm2`, amount: 100 });
    check("e sem o campo reason também", erroDe(semMotivo2, 422, "reason", "REASON_REQUIRED"), `${semMotivo2.status} ${j(semMotivo2.corpo)}`);
    check("a recusa não gravou nada", (await prisma.financialPayment.count({ where: { reverses_payment_id: idP3 } })) === 1);

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: liquidação de duas contas estornada de uma vez");
    const E4 = await titulo(200, "Conta da liquidação 1");
    const E5 = await titulo(300, "Conta da liquidação 2");
    const antes = await saldoConta(B1);
    const pl = await pagar({ entry_ids: [E4, E5], from: { bank_account_id: B1 }, operation_key: `m140-${stamp}-liq` });
    const idLiq = String(pl.corpo.data?.settlement_id);
    check("pagar as duas juntas: 201 com uma liquidação e duas baixas", pl.status === 201 && pl.corpo.data?.payments?.length === 2 && (await prisma.financialPayment.count({ where: { settlement_id: idLiq } })) === 2, `${pl.status} ${j(pl.corpo)}`);
    check("o saldo caiu 500", (await saldoConta(B1)) === antes - 50000);
    const el = await estornarLiq(T.tok.owner, idLiq, { operation_key: `m140-${stamp}-eliq`, reason: "Liquidação errada" });
    check("estornar a liquidação: 201 com dois estornos de 200 e 300", el.status === 201 && el.corpo.data?.reversals?.length === 2 && el.corpo.data?.total === 500, `${el.status} ${j(el.corpo)}`);
    check("as duas contas voltaram a abertas e pendentes", (await conta(E4)).situation === "aberta" && (await conta(E5)).situation === "aberta" && (await conta(E4)).status === "pending" && (await conta(E5)).status === "pending");
    check("o saldo voltou", (await saldoConta(B1)) === antes);
    check("as duas originais ganharam reversed_at", (await prisma.financialPayment.count({ where: { settlement_id: idLiq, reversed_at: { not: null } } })) === 2);
    const elRep = await estornarLiq(T.tok.owner, idLiq, { operation_key: `m140-${stamp}-eliq`, reason: "Liquidação errada" });
    check("a mesma chave: 200 com o mesmo estorno, nada novo", elRep.status === 200 && elRep.corpo.data?.settlement_id === el.corpo.data?.settlement_id && (await saldoConta(B1)) === antes, `${elRep.status}`);
    const elOutra = await estornarLiq(T.tok.owner, idLiq, { operation_key: `m140-${stamp}-eliq2`, reason: "Outra vez" });
    check("outra chave: 409 PAYMENT_ALREADY_REVERSED", erroDe(elOutra, 409, undefined, "PAYMENT_ALREADY_REVERSED"), `${elOutra.status} ${j(elOutra.corpo)}`);
    const idLiqEstorno = String(el.corpo.data?.settlement_id);
    const elDoEstorno = await estornarLiq(T.tok.owner, idLiqEstorno, { operation_key: `m140-${stamp}-eliq3`, reason: "Estornar o estorno" });
    check("estornar a liquidação de um estorno: 422 NOT_REVERSIBLE", erroDe(elDoEstorno, 422, undefined, "NOT_REVERSIBLE"), `${elDoEstorno.status} ${j(elDoEstorno.corpo)}`);
    const elSemMotivo = await estornarLiq(T.tok.owner, idLiq, { operation_key: `m140-${stamp}-eliq4` });
    check("liquidação sem motivo: 422 REASON_REQUIRED no campo reason", erroDe(elSemMotivo, 422, "reason", "REASON_REQUIRED"), `${elSemMotivo.status} ${j(elSemMotivo.corpo)}`);

    // ------------------------------------------------------------------ Seção 5
    console.log("\nSeção 5: recebimento de fiado em dinheiro estornado");
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: T.tenantId, establishment_id: T.loja, number: 1 } });
    await prisma.cashMovement.create({
      data: { tenant_id: T.tenantId, establishment_id: T.loja, cash_register_id: caixa.id, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
    });
    const turno = await abrirTurnoDeTeste(db as Dado, T.ator, T.loja);
    const novoFiado = async (nome: string, valor: number, n: number) => {
      const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: T.tenantId, name: nome } });
      const venda = await prisma.emporioSale.create({
        data: { tenant_id: T.tenantId, establishment_id: T.loja, operation_key: `m140-venda-${stamp}-${n}`, number: n, customer_id: cliente.id, sold_at: new Date(), net_amount: valor },
      });
      const e = await prisma.financialEntry.create({
        data: {
          tenant_id: T.tenantId, entry_type: "income", category: "Vendas do Empório", amount: valor, related_module: "emporio",
          related_id: venda.id, status: "pending", establishment_id: T.loja, emporio_customer_id: cliente.id,
        },
      });
      return { cliente, entry: e };
    };
    const receber = (cliente: string, corpo: Dado) =>
      chamar(T.tok.owner, R.receber, "POST", "emporio/receivables/receive", { customer_id: cliente, establishment_id: T.loja, ...corpo });
    const f1 = await novoFiado("Cliente do fiado", 100, 1);
    const g0 = await saldoDoCaixa(db, caixa.id);
    const r1 = await receber(f1.cliente.id, { operation_key: `m140-${stamp}-r1`, amount: 100, kind: "dinheiro", cash_register_id: caixa.id });
    const idR1 = String(r1.corpo.data?.parts?.[0]?.financial_payment_id);
    check("receber 100 em dinheiro: 201, com liquidação do tipo receber", r1.status === 201 && (await prisma.emporioSettlement.findFirst({ where: { id: String(r1.corpo.data?.settlement_id) } }))?.kind === "receber", `${r1.status} ${j(r1.corpo)}`);
    check("a gaveta ganhou 100 e a dívida zerou", (await saldoDoCaixa(db, caixa.id)) === g0 + 10000 && (await prisma.financialEntry.findUnique({ where: { id: f1.entry.id } }))?.status === "paid");
    const er1 = await estornar(T.tok.owner, idR1, { operation_key: `m140-${stamp}-er1`, reason: "Cliente não pagou" });
    check("estornar o recebimento: 201", er1.status === 201 && er1.corpo.data?.reversals?.[0]?.situation === "aberta" && er1.corpo.data?.reversals?.[0]?.balance === 100, `${er1.status} ${j(er1.corpo)}`);
    check("a dívida voltou (pendente, pago líquido 0)", (await prisma.financialEntry.findUnique({ where: { id: f1.entry.id } }))?.status === "pending" && (await prisma.financialPayment.aggregate({ where: { entry_id: f1.entry.id }, _sum: { amount: true } }))._sum.amount?.toNumber() === 0);
    check("a gaveta devolveu os 100", (await saldoDoCaixa(db, caixa.id)) === g0);
    const movR1 = await prisma.cashMovement.findFirst({ where: { financial_payment_id: idR1 } });
    const movEr1 = await prisma.cashMovement.findFirst({ where: { origin: "estorno_baixa", reverses_movement_id: movR1?.id } });
    check("o inverso é uma saída no mesmo caixa e turno", movEr1?.direction === "saida" && movEr1.establishment_id === T.loja && movEr1.cash_register_id === caixa.id && movEr1.cash_session_id === turno.id && Number(movEr1.amount) === 100, j(movEr1));
    // Recebe de novo e esvazia a gaveta: o estorno que tira dinheiro dela sem saldo recusa.
    const r2 = await receber(f1.cliente.id, { operation_key: `m140-${stamp}-r2`, amount: 100, kind: "dinheiro", cash_register_id: caixa.id });
    const idR2 = String(r2.corpo.data?.parts?.[0]?.financial_payment_id);
    const sobra = await saldoDoCaixa(db, caixa.id);
    await prisma.cashMovement.create({
      data: { tenant_id: T.tenantId, establishment_id: T.loja, cash_register_id: caixa.id, cash_session_id: turno.id, direction: "saida", origin: "sangria", amount: sobra / 100, occurred_at: new Date() },
    });
    const erSem = await estornar(T.tok.owner, idR2, { operation_key: `m140-${stamp}-er2`, reason: "Sem dinheiro na gaveta" });
    check("estornar recebimento em dinheiro com a gaveta vazia: 409 INSUFFICIENT_CASH", erroDe(erSem, 409, "amount", "INSUFFICIENT_CASH"), `${erSem.status} ${j(erSem.corpo)}`);
    check("a recusa não gravou estorno", (await prisma.financialPayment.count({ where: { reverses_payment_id: idR2 } })) === 0);
    const E6 = await titulo(50, "Despesa pela gaveta vazia");
    const gavSem = await pagar({ entry_ids: [E6], from: { establishment_id: T.loja }, cash_register_id: caixa.id });
    check("pagar pela gaveta sem saldo segue 409 INSUFFICIENT_CASH no campo from (nunca SALDO_NEGATIVO)", erroDe(gavSem, 409, "from", "INSUFFICIENT_CASH"), `${gavSem.status} ${j(gavSem.corpo)}`);

    // ------------------------------------------------------------------ Seção 6
    console.log("\nSeção 6: saldo negativo na conta bancária");
    const B2 = await mkConta("Conta 2", 100);
    const E7 = await titulo(300, "Conta maior que o saldo");
    const neg = await pagar({ entry_ids: [E7], from: { bank_account_id: B2 } });
    check(
      "pagar 300 com saldo 100: 409 SALDO_NEGATIVO_CONFIRMAR com saldo_atual 100 e saldo_resultante -200",
      erroDe(neg, 409, "from", "SALDO_NEGATIVO_CONFIRMAR") && neg.corpo.error?.details?.saldo_atual === 100 && neg.corpo.error?.details?.saldo_resultante === -200,
      `${neg.status} ${j(neg.corpo)}`,
    );
    check("a recusa não gravou baixa nem saída", (await prisma.financialPayment.count({ where: { entry_id: E7 } })) === 0 && (await saldoConta(B2)) === 10000);
    const conf = await pagar({ entry_ids: [E7], from: { bank_account_id: B2 }, confirmar_saldo_negativo: true });
    check("com confirmar_saldo_negativo: 201 e o saldo fica -200", conf.status === 201 && (await saldoConta(B2)) === -20000, `${conf.status} ${j(conf.corpo)}`);
    const tr = (corpo: Dado) =>
      chamar(T.tok.owner, R.transferir, "POST", "emporio/cash/transfers", { from: { bank_account_id: B2 }, to: { bank_account_id: B1 }, amount: 50, ...corpo });
    const trNeg = await tr({ operation_key: `m140-${stamp}-t1` });
    check(
      "transferir de conta já negativa: 409 SALDO_NEGATIVO_CONFIRMAR com -200 e -250",
      erroDe(trNeg, 409, "amount", "SALDO_NEGATIVO_CONFIRMAR") && trNeg.corpo.error?.details?.saldo_atual === -200 && trNeg.corpo.error?.details?.saldo_resultante === -250,
      `${trNeg.status} ${j(trNeg.corpo)}`,
    );
    const trOk = await tr({ operation_key: `m140-${stamp}-t1`, confirmar_saldo_negativo: true });
    check("com a confirmação a transferência sai: 201 e a conta fica em -250", trOk.status === 201 && (await saldoConta(B2)) === -25000, `${trOk.status} ${j(trOk.corpo)}`);
    // Conta avulsa já paga por conta bancária sem saldo: a rota aceita a confirmação.
    const avulsa = (corpo: Dado) =>
      chamar(T.tok.owner, R.avulsa, "POST", "emporio/payables", {
        establishment_id: T.loja, description: "Avulsa com conta negativa", amount: 40, due_date: new Date().toISOString(), status: "paid",
        paid_at: new Date().toISOString(), from: { bank_account_id: B2 }, cost_center_id: centro, emporio_other_name: "Fulano", ...corpo,
      });
    const avNeg = await avulsa({});
    check(
      "conta avulsa paga por conta sem saldo: 409 SALDO_NEGATIVO_CONFIRMAR com -250 e -290",
      erroDe(avNeg, 409, "from", "SALDO_NEGATIVO_CONFIRMAR") && avNeg.corpo.error?.details?.saldo_atual === -250 && avNeg.corpo.error?.details?.saldo_resultante === -290,
      `${avNeg.status} ${j(avNeg.corpo)}`,
    );
    check("a recusa não criou a conta avulsa", (await prisma.financialEntry.count({ where: { tenant_id: T.tenantId, emporio_manual_description: "Avulsa com conta negativa" } })) === 0);
    const avOk = await avulsa({ confirmar_saldo_negativo: true });
    check("com a confirmação a avulsa é gravada paga e a conta fica em -290", avOk.status === 201 && avOk.corpo.data?.entry?.status === "paid" && (await saldoConta(B2)) === -29000, `${avOk.status} ${j(avOk.corpo)}`);
    // A gerência segue com INSUFFICIENT_CASH.
    const trGer = await chamar(T.tok.owner, R.transferir, "POST", "emporio/cash/transfers", {
      operation_key: `m140-${stamp}-t2`, from: { manager_establishment_id: T.loja }, to: { bank_account_id: B1 }, amount: 50, confirmar_saldo_negativo: true,
    });
    check("sair da gerência sem saldo segue 409 INSUFFICIENT_CASH, mesmo com a confirmação", erroDe(trGer, 409, "amount", "INSUFFICIENT_CASH"), `${trGer.status} ${j(trGer.corpo)}`);

    // O estorno que tira de conta: PIX recebido, gasto, e depois estornado.
    const B3 = await mkConta("Conta PIX", 0);
    const f2 = await novoFiado("Cliente do PIX", 100, 2);
    const r3 = await receber(f2.cliente.id, { operation_key: `m140-${stamp}-r3`, amount: 100, kind: "pix", bank_account_id: B3 });
    const idR3 = String(r3.corpo.data?.parts?.[0]?.financial_payment_id);
    check("receber 100 por PIX na conta: 201 e saldo 100", r3.status === 201 && (await saldoConta(B3)) === 10000, `${r3.status} ${j(r3.corpo)}`);
    const gasta = await chamar(T.tok.owner, R.transferir, "POST", "emporio/cash/transfers", {
      operation_key: `m140-${stamp}-t3`, from: { bank_account_id: B3 }, to: { bank_account_id: B1 }, amount: 100,
    });
    check("a conta é esvaziada por transferência", gasta.status === 201 && (await saldoConta(B3)) === 0, `${gasta.status} ${j(gasta.corpo)}`);
    const erNeg = await estornar(T.tok.owner, idR3, { operation_key: `m140-${stamp}-er3`, reason: "PIX não caiu" });
    check(
      "estornar o PIX com a conta zerada: 409 SALDO_NEGATIVO_CONFIRMAR com 0 e -100",
      erroDe(erNeg, 409, "amount", "SALDO_NEGATIVO_CONFIRMAR") && erNeg.corpo.error?.details?.saldo_atual === 0 && erNeg.corpo.error?.details?.saldo_resultante === -100,
      `${erNeg.status} ${j(erNeg.corpo)}`,
    );
    const erConf = await estornar(T.tok.owner, idR3, { operation_key: `m140-${stamp}-er3`, reason: "PIX não caiu", confirmar_saldo_negativo: true });
    check("com a confirmação o estorno sai e a conta fica em -100", erConf.status === 201 && (await saldoConta(B3)) === -10000, `${erConf.status} ${j(erConf.corpo)}`);

    // ------------------------------------------------------------------ Seção 7
    console.log("\nSeção 7: permissão, isolamento, fazenda e invariantes");
    const E8 = await titulo(80, "Conta para a permissão");
    const p8 = await pagar({ entry_ids: [E8], from: { bank_account_id: B1 } });
    const idP8 = String(p8.corpo.data?.payments?.[0]?.financial_payment_id);
    const idLiq8 = String(p8.corpo.data?.settlement_id);
    const gestorTenta = await estornar(T.tok.gestor, idP8, { operation_key: `m140-${stamp}-g1`, reason: "Gestor" });
    check("Gestor não estorna baixa: 403", gestorTenta.status === 403, `${gestorTenta.status} ${j(gestorTenta.corpo)}`);
    const vendTenta = await estornar(T.tok.vendedor, idP8, { operation_key: `m140-${stamp}-v1`, reason: "Vendedor" });
    check("Vendedor não estorna baixa: 403", vendTenta.status === 403, `${vendTenta.status} ${j(vendTenta.corpo)}`);
    const gestorLiq = await estornarLiq(T.tok.gestor, idLiq8, { operation_key: `m140-${stamp}-g2`, reason: "Gestor" });
    const vendLiq = await estornarLiq(T.tok.vendedor, idLiq8, { operation_key: `m140-${stamp}-v2`, reason: "Vendedor" });
    check("nem a liquidação: 403 para os dois", gestorLiq.status === 403 && vendLiq.status === 403, `${gestorLiq.status} ${vendLiq.status}`);
    check("nada foi estornado", (await prisma.financialPayment.count({ where: { reverses_payment_id: idP8 } })) === 0);
    const finOk = await estornar(T.tok.financeiro, idP8, { operation_key: `m140-${stamp}-f1`, reason: "Financeiro pode" });
    check("o Financeiro estorna: 201", finOk.status === 201, `${finOk.status} ${j(finOk.corpo)}`);

    const G = await mundo("B");
    const fora = await estornar(G.tok.owner, idP2, { operation_key: `m140-${stamp}-o1`, reason: "Invasor" });
    const foraLiq = await estornarLiq(G.tok.owner, idLiq8, { operation_key: `m140-${stamp}-o2`, reason: "Invasor" });
    check("outro tenant estorna baixa de A: 404", fora.status === 404, `${fora.status} ${j(fora.corpo)}`);
    check("outro tenant estorna liquidação de A: 404", foraLiq.status === 404, `${foraLiq.status} ${j(foraLiq.corpo)}`);

    const fazenda = await prisma.financialEntry.create({
      data: { tenant_id: T.tenantId, entry_type: "expense", category: "Insumo", amount: 40, related_module: "geral", status: "paid" },
    });
    const baixaFazenda = await prisma.financialPayment.create({ data: { tenant_id: T.tenantId, entry_id: fazenda.id, amount: 40, paid_at: new Date() } });
    const daFazenda = await estornar(T.tok.owner, baixaFazenda.id, { operation_key: `m140-${stamp}-fz`, reason: "Fazenda" });
    check("baixa da fazenda: 422 NOT_EMPORIO", erroDe(daFazenda, 422, undefined, "NOT_EMPORIO"), `${daFazenda.status} ${j(daFazenda.corpo)}`);
    check("a baixa da fazenda não ganhou estorno", (await prisma.financialPayment.count({ where: { reverses_payment_id: baixaFazenda.id } })) === 0);

    const negativas = await prisma.financialPayment.findMany({
      where: { tenant_id: T.tenantId, reverses_payment_id: { not: null } },
      include: { reverses_payment: { include: { entry: true } } },
    });
    check(
      "invariante: toda baixa de estorno é negativa e aponta para uma baixa positiva de lançamento do Empório",
      negativas.length > 0 && negativas.every((n) => Number(n.amount) < 0 && Number(n.reverses_payment?.amount) > 0 && n.reverses_payment?.entry.related_module === "emporio"),
      String(negativas.length),
    );
    check(
      "invariante: nenhuma baixa do tenant é zero, e só o estorno é negativo",
      (await prisma.financialPayment.count({ where: { tenant_id: T.tenantId, amount: 0 } })) === 0 &&
        (await prisma.financialPayment.count({ where: { tenant_id: T.tenantId, amount: { lt: 0 }, reverses_payment_id: null } })) === 0,
    );
    const movs = await prisma.cashMovement.findMany({ where: { tenant_id: T.tenantId, origin: "estorno_baixa" } });
    check("invariante: todo movimento de estorno é positivo e aponta para o original", movs.length > 0 && movs.every((m) => Number(m.amount) > 0 && m.reverses_movement_id !== null), String(movs.length));
    // Nenhuma baixa estornada foi apagada: toda original continua no banco com a sua negativa.
    check("nenhuma baixa foi apagada: as originais seguem no banco", (await prisma.financialPayment.count({ where: { id: { in: [idP1, idP2, idP3] } } })) === 3);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M140 (Módulo 39, Empório): baixa parcial, liquidação, estorno e saldo negativo passaram." : `\n❌ M140 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
