import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M201: Módulo 39 (Empório), ajustes do financeiro, Onda 2, Tarefa 4: "Pago no período" e "Recebido no período"
 * filtram por quem recebeu ou pagou, com o valor da conta ao lado do valor pago e o total do filtro (C163).
 * Roda: `npm run test:m201`
 *
 * Seção 1: A pagar. Folha com Outros, duas baixas parciais, estorno, "joão" por "joao", supplier_id exato,
 *          sem filtro igual ao de antes, mudar o destinatário do modelo não mexe no mês pago.
 * Seção 2: A receber. quem acha o cliente e o nome de Outros do título, entry_amount, total do filtro, sem filtro.
 * Seção 3: rotas (query), valor inválido e isolamento.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🔎 M201: Empório, ajustes do financeiro: consulta de pagos e recebidos\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Rc = (await import("@/lib/actions/emporio-receber")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Fin = (await import("@/lib/actions/emporio-financeiro")) as Dado;
  const Est = (await import("@/lib/actions/emporio-estornos")) as Dado;
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const { empresaDeTeste } = await import("./_emporio-empresa-de-teste");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const rotaPagar = await import("@/app/api/v1/emporio/payables/summary/route");
  const rotaReceber = await import("@/app/api/v1/emporio/finance/receivables/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    const mkMundo = async (rot: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M201 ${rot} ${stamp}`, document: `M201${rot}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      await P.emporioSettings.upsert({
        where: { tenant_id: t.id },
        create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
        update: {},
      });
      const empresa = await empresaDeTeste(t.id);
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      const despesa = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
      const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
      const owner = await prisma.user.create({ data: { tenant_id: t.id, name: `M201 own ${rot}`, email: `m201-own-${rot}-${stamp}@teste.local`, password_hash: hash, role: "OWNER" } });
      const ator = { id: owner.id as string, role: "OWNER" as const };
      const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
      const loja = await P.establishment.create({ data: { tenant_id: t.id, name: `Loja M201 ${rot}`, company_id: empresa } });
      const cr = await Cx.criarContaAction(db, ator, { name: `Conta ${rot} ${stamp}`, bank: "Banco M201", company_id: empresa });
      if (!cr.ok) throw new Error(`conta: ${j(cr)}`);
      const conta = cr.data.id as string;
      await P.bankAccount.update({ where: { id: conta }, data: { company_id: empresa } });
      const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: conta, amount: 20000 });
      if (!sb.ok) throw new Error(`saldo: ${j(sb)}`);
      return { t, db, tok, ator, loja, conta, despesa, receita };
    };
    const A = await mkMundo("A");
    const B = await mkMundo("B");

    const hoje = hojeEmBrasilia() as Date;
    const hojeIso = hoje.toISOString().slice(0, 10);
    const de = `${hojeIso.slice(0, 8)}01`;
    let seq = 0;
    const fornecedor = (nome: string) => P.emporioSupplier.create({ data: { tenant_id: A.t.id, name: nome, kind: "externo" } });
    const avulsa = async (valor: number, destino: Dado) => {
      const r = (await Dp.criarContaAvulsaAction(A.db, A.ator, {
        establishment_id: A.loja.id, description: `Conta ${++seq}`, amount: valor, due_date: new Date(hoje.getTime() + 3 * DIA),
        status: "pending", cost_center_id: A.despesa, ...destino,
      })) as Dado;
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const pagar = async (id: string, valor?: number) => {
      const r = (await Dp.pagarDespesasAction(A.db, A.ator, {
        // Sem `paid_at`, como a tela manda "hoje": a meia-noite UTC ainda é a véspera em Brasília.
        entry_ids: [id], from: { bank_account_id: A.conta }, ...(valor ? { valores: [{ entry_id: id, amount: valor }] } : {}),
      })) as Dado;
      if (!r.ok) throw new Error(`pagar: ${j(r)}`);
    };
    const resumo = async (opts: Dado = {}) => {
      const r = (await Dp.resumoDoAPagarAction(A.db, A.ator, { de, ate: hojeIso, ...opts })) as Dado;
      if (!r.ok) throw new Error(`resumo: ${j(r)}`);
      return r.data as Dado;
    };

    // ---------------------------------------------------------------- 1
    console.log("1) A pagar");
    const joao = await fornecedor("João Silva");
    const joaoParecido = await fornecedor("João Silva Junior");
    const idJoao = await avulsa(300, { emporio_supplier_id: joao.id });
    await pagar(idJoao);
    const idJoaoP = await avulsa(70, { emporio_supplier_id: joaoParecido.id });
    await pagar(idJoaoP);

    const fx = (await Dp.criarDespesaFixaAction(A.db, A.ator, {
      name: "Folha Maria", kind: "pagar", cost_center_id: A.despesa, amount: 800, due_day: 20, split_kind: "percentual",
      splits: [{ establishment_id: A.loja.id, value: 100 }], other_name: "Maria Souza",
    })) as Dado;
    if (!fx.ok) throw new Error(`fixa: ${j(fx)}`);
    const occ = (await P.fixedExpenseOccurrence.findFirst({ where: { template_id: fx.data.id } })) as Dado;
    await pagar(occ.financial_entry_id);
    const mudou = await P.fixedExpenseTemplate.update({ where: { id: fx.data.id }, data: { other_name: "Outra Pessoa" } });
    check("(preparo) o modelo mudou de destinatário", mudou.other_name === "Outra Pessoa");

    const rMaria = await resumo({ quem: "maria" });
    const linhaMaria = rMaria.paid_items.filter((i: Dado) => i.entry_id === occ.financial_entry_id);
    check("quem=maria acha a linha da folha com o nome de Outros, valor da conta e pago",
      rMaria.paid_items.length === 1 && linhaMaria.length === 1 && linhaMaria[0].payee_name === "Maria Souza" && linhaMaria[0].entry_amount === 800 && linhaMaria[0].amount === 800, j(rMaria.paid_items));
    check("mudar o destinatário do modelo não altera o mês já pago", (await P.financialEntry.findUnique({ where: { id: occ.financial_entry_id } })).emporio_other_name === "Maria Souza");
    check("o total do filtro é a soma das linhas", rMaria.paid_filtered_total === 800, String(rMaria.paid_filtered_total));

    const rAcento = await resumo({ quem: "JOAO" });
    check("quem=JOAO (sem acento, maiúscula) acha João Silva", rAcento.paid_items.some((i: Dado) => i.entry_id === idJoao && i.payee_name === "João Silva"), j(rAcento.paid_items.map((i: Dado) => i.payee_name)));
    const rAcento2 = await resumo({ quem: "joão silva" });
    check("quem=joão silva (com acento) também acha", rAcento2.paid_items.some((i: Dado) => i.entry_id === idJoao));
    const rNada = await resumo({ quem: "ninguem assim" });
    check("quem sem correspondência: lista vazia e total 0", rNada.paid_items.length === 0 && rNada.paid_filtered_total === 0, j(rNada.paid_items));

    const rExato = await resumo({ supplier_id: joao.id });
    check("supplier_id exato não traz o fornecedor de nome parecido",
      rExato.paid_items.length === 1 && rExato.paid_items[0].entry_id === idJoao && rExato.paid_filtered_total === 300, j(rExato.paid_items.map((i: Dado) => i.payee_name)));
    const rContem = await resumo({ quem: "joao silva" });
    check("quem por 'contém' traz os dois Joões (a diferença para o id exato)", rContem.paid_items.length === 2 && rContem.paid_filtered_total === 370, String(rContem.paid_filtered_total));
    const rInvalido = await resumo({ supplier_id: "nao-existe" });
    check("supplier_id inválido: lista vazia, não é erro", rInvalido.paid_items.length === 0 && rInvalido.paid_filtered_total === 0);

    // conta de 1.000 paga em duas vezes de 500
    const forn2 = await fornecedor("Duas Vezes Ltda");
    const idDuas = await avulsa(1000, { emporio_supplier_id: forn2.id });
    await pagar(idDuas, 500);
    await pagar(idDuas, 500);
    const rDuas = await resumo({ supplier_id: forn2.id });
    check("duas baixas de 500: duas linhas, cada uma com valor da conta 1000 e pago 500, total do filtro 1000",
      rDuas.paid_items.length === 2 && rDuas.paid_items.every((i: Dado) => i.entry_amount === 1000 && i.amount === 500) && rDuas.paid_filtered_total === 1000, j(rDuas.paid_items));

    // estorno
    const forn3 = await fornecedor("Estorno Ltda");
    const idEst = await avulsa(200, { emporio_supplier_id: forn3.id });
    await pagar(idEst);
    const baixa = (await P.financialPayment.findFirst({ where: { entry_id: idEst } })) as Dado;
    const est = (await Est.estornarBaixaAction(A.db, A.ator, baixa.id, { operation_key: `m201-est-${stamp}`, reason: "Teste M201", amount: 50 })) as Dado;
    check("(preparo) estorno parcial de 50 gravado", est.ok === true, j(est).slice(0, 300));
    const rEst = await resumo({ supplier_id: forn3.id });
    const neg = rEst.paid_items.filter((i: Dado) => i.is_reversal);
    check("o estorno aparece como linha negativa e o total do filtro desconta",
      rEst.paid_items.length === 2 && neg.length === 1 && neg[0].amount === -50 && rEst.paid_filtered_total === 150, j(rEst.paid_items.map((i: Dado) => [i.is_reversal, i.amount])));

    // sem filtro igual ao de antes
    const semFiltro = await resumo();
    const total = semFiltro.paid_items.reduce((s: number, i: Dado) => s + Math.round(i.amount * 100), 0) / 100;
    check("sem filtro: paid_items traz as 7 linhas (6 baixas e 1 estorno) e o total do filtro é a soma da lista",
      semFiltro.paid_items.length === 7 && semFiltro.paid_filtered_total === total, `${semFiltro.paid_items.length} ${semFiltro.paid_filtered_total} ${total}`);
    const comFiltro = await resumo({ quem: "maria" });
    check("com quem, summary.paid.total é a soma das baixas daquele nome", comFiltro.summary.paid.total === 800, j(comFiltro.summary.paid));
    const comFornecedor = await resumo({ supplier_id: joao.id });
    check("com supplier_id o summary não muda", j(comFornecedor.summary) === j(semFiltro.summary));
    check("summary.paid.count segue contando só as baixas do previsto (fora diretos e encontros)",
      semFiltro.summary.paid.count === semFiltro.paid_items.filter((i: Dado) => !i.direct && (i.offset_number ?? null) === null).length);

    // ---------------------------------------------------------------- 2
    console.log("\n2) A receber");
    const cliente = (nome: string) =>
      P.emporioCustomer.create({ data: { tenant_id: A.t.id, name: nome, phone: "(65) 99999-1234", document: `9701${String(++seq).padStart(7, "0")}` } });
    const ana = await cliente("Ana Cliente");
    const anaParecida = await cliente("Ana Cliente Dois");
    const titulo = async (valor: number, destino: Dado) => {
      const r = (await Rc.criarContaAReceberAction(A.db, A.ator, {
        establishment_id: A.loja.id, cost_center_id: A.receita, description: `Titulo ${++seq}`, amount: valor, issued_on: hoje,
        parcelas: [{ amount: valor, due_date: new Date(hoje.getTime() + 5 * DIA) }], ...destino,
      })) as Dado;
      if (!r.ok) throw new Error(`titulo: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const receber = async (cli: Dado | null, id: string, valor: number) => {
      const r = (await Cx.receberPorLinhas(A.db, A.ator, {
        operation_key: `m201-r-${stamp}-${++seq}`, establishment_id: A.loja.id,
        linhas: [{ ...(cli ? { customer_id: cli.id } : {}), entry_id: id, method: "transferencia", amount: valor, bank_account_id: A.conta }],
      })) as Dado;
      if (!r.ok) throw new Error(`receber: ${j(r)}`);
    };
    const tAna = await titulo(500, { customer_id: ana.id });
    await receber(ana, tAna, 200);
    await receber(ana, tAna, 100);
    const tAna2 = await titulo(90, { customer_id: anaParecida.id });
    await receber(anaParecida, tAna2, 90);
    const tOutros = await titulo(120, { other_name: "Zé da Padaria" });
    await receber(null, tOutros, 120);

    const recebidos = async (opts: Dado = {}) => {
      const r = (await Fin.listarContasAReceberAction(A.db, A.ator, { de, ate: hojeIso, ...opts })) as Dado;
      if (!r.ok) throw new Error(`receber lista: ${j(r)}`);
      return r.data as Dado;
    };
    const rAna = await recebidos({ quem: "ana" });
    check("quem=ana acha os recebimentos dos dois clientes Ana (contém)", rAna.received_items.length === 3 && rAna.received_filtered_total === 390, j(rAna.received_items.map((i: Dado) => [i.customer_name, i.amount])));
    const rAnaExata = await recebidos({ customer_id: ana.id });
    check("customer_id exato: só os dois recebimentos da Ana, cada um com entry_amount do título (500)",
      rAnaExata.received_items.length === 2 && rAnaExata.received_items.every((i: Dado) => i.entry_amount === 500) && rAnaExata.received_filtered_total === 300, j(rAnaExata.received_items.map((i: Dado) => [i.amount, i.entry_amount])));
    const rZe = await recebidos({ quem: "ze da padaria" });
    check("quem acha o nome de Outros do título, sem acento, com entry_amount do título",
      rZe.received_items.length === 1 && rZe.received_items[0].customer_name === "Zé da Padaria" && rZe.received_items[0].entry_amount === 120 && rZe.received_filtered_total === 120, j(rZe.received_items));
    const rSem = await recebidos();
    const somaSem = rSem.received_items.reduce((s: number, i: Dado) => s + Math.round(i.amount * 100), 0) / 100;
    check("sem filtro: todas as linhas, total do filtro é a soma da lista e o summary é o mesmo",
      rSem.received_items.length === 4 && rSem.received_filtered_total === somaSem && j((await recebidos({ quem: "ana" })).summary) === j(rSem.summary), j(rSem.received_items.length));
    const rInv = await recebidos({ customer_id: "nao-existe" });
    check("customer_id inválido: lista vazia, não é erro", rInv.received_items.length === 0 && rInv.received_filtered_total === 0);

    // ---------------------------------------------------------------- 3
    console.log("\n3) rotas e isolamento");
    const get = async (rota: Dado, url: string, tok: string) => {
      const res = await withBearer(tok, (): Promise<Response> => rota.GET(new Request(url)));
      return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
    };
    const q = `de=${de}&ate=${hojeIso}`;
    const rp = await get(rotaPagar, `http://localhost/api/v1/emporio/payables/summary?${q}&quem=maria`, A.tok);
    check("rota payables/summary aceita quem e devolve paid_filtered_total", rp.status === 200 && rp.corpo?.data?.paid_items?.length === 1 && rp.corpo?.data?.paid_filtered_total === 800, j(rp).slice(0, 300));
    const rps = await get(rotaPagar, `http://localhost/api/v1/emporio/payables/summary?${q}&supplier_id=${joao.id}`, A.tok);
    check("rota payables/summary aceita supplier_id", rps.status === 200 && rps.corpo?.data?.paid_items?.length === 1, j(rps).slice(0, 300));
    const rr = await get(rotaReceber, `http://localhost/api/v1/emporio/finance/receivables?${q}&quem=padaria`, A.tok);
    check("rota receivables aceita quem e devolve received_filtered_total", rr.status === 200 && rr.corpo?.data?.received_items?.length === 1 && rr.corpo?.data?.received_filtered_total === 120, j(rr).slice(0, 300));
    const rrc = await get(rotaReceber, `http://localhost/api/v1/emporio/finance/receivables?${q}&customer_id=${ana.id}`, A.tok);
    check("rota receivables aceita customer_id", rrc.status === 200 && rrc.corpo?.data?.received_items?.length === 2, j(rrc).slice(0, 300));

    const bp = await get(rotaPagar, `http://localhost/api/v1/emporio/payables/summary?${q}&quem=maria`, B.tok);
    check("isolamento: o outro tenant não vê a folha da Maria", bp.status === 200 && bp.corpo?.data?.paid_items?.length === 0 && bp.corpo?.data?.paid_filtered_total === 0, j(bp).slice(0, 300));
    const bpj = await get(rotaPagar, `http://localhost/api/v1/emporio/payables/summary?${q}&supplier_id=${joao.id}`, B.tok);
    check("isolamento: supplier_id de outro tenant não acha nada", bpj.status === 200 && bpj.corpo?.data?.paid_items?.length === 0, j(bpj).slice(0, 300));
    const br = await get(rotaReceber, `http://localhost/api/v1/emporio/finance/receivables?${q}&customer_id=${ana.id}`, B.tok);
    check("isolamento: customer_id de outro tenant não acha nada", br.status === 200 && br.corpo?.data?.received_items?.length === 0, j(br).slice(0, 300));
    const sem = await withBearer(null, (): Promise<Response> => rotaPagar.GET(new Request(`http://localhost/api/v1/emporio/payables/summary?${q}`)));
    check("sem sessão: 401", sem.status === 401, String(sem.status));
  } finally {
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M201 completo" : `\n❌ M201: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
