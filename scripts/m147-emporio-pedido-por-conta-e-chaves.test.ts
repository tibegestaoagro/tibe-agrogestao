import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M147: Módulo 39 (Empório), Documento Mestre, Entrega 2b-2, Tarefa 10 (servidor): o pedido de pagamento por conta
 * (dívida 5.34) e as chaves da liquidação (dívidas 5.34 e 5.35).
 * Roda: `npm run test:m147`
 *
 * Tudo pelas ROTAS (Request construído com token); os dados de apoio por action ou prisma.
 *
 * Seção 1: Review Focus 5: o pedido com parcial e desconto, aprovado, paga exatamente o que ficou guardado.
 * Seção 2: a aprovação recusa, sem gravar nada, se o aberto mudou e o valor guardado não cabe mais.
 * Seção 3: o pedido antigo (sem `pay_input`) aprova como antes; `PARCIAL_PEDE_CONTA` não existe mais.
 * Seção 4: a mesma chave em pagar e em receber não dá 500 (prefixo `pagar:` e `receber:`).
 * Seção 5: a repetição de pagar compara por inteiro (valores, origem, inclusive sem movimento).
 * Seção 6: a repetição de receber compara o valor por título.
 * Seção 7 (`q402_compra_e_repasse`, Tarefa 11): compra e repasse a franqueado por CONTA pedem confirmação do saldo
 * negativo (Q402); pela gaveta seguem recusando com `INSUFFICIENT_CASH`.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M147: Módulo 39 (Empório), Entrega 2b-2: pedido de pagamento por conta e chaves da liquidação\n");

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
const chave = (p: string) => `m147-${p}-${stamp}-${(seq += 1)}`;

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
  const { readFileSync } = await import("node:fs");
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Cx = await import("@/lib/actions/emporio-caixa");
  const V = await import("@/lib/actions/emporio-vendas");
  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { saldosDasContas } = await import("@/lib/actions/emporio-caixa");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    aprovar: () => import("@/app/api/v1/emporio/finance/payment-requests/[id]/approve/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M147 A ${stamp}`, document: `M147A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = { id: await empresaDeTeste(t.id) };
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M147", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M147 ${suf}`, email: `m147-${suf}-${stamp}@teste.local`, password_hash: hash, ...extra } });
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
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const limite = (v: number | null) => prisma.emporioSettings.update({ where: { tenant_id: t.id }, data: { payment_approval_limit: v } });
    const cat = await db.productCategory.create({ data: scoped({ name: `M147 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M147 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const mkConta = async (nome: string, empresa: string, saldo: number) => {
      const r = await Cx.criarContaAction(db, ator, { name: `M147 ${nome} ${stamp}`, bank: `Banco ${nome}`, company_id: empresa } as Dado);
      if (!r.ok) throw new Error(`conta: ${j(r)}`);
      await prisma.bankAccount.update({ where: { id: r.data.id }, data: { company_id: empresa } });
      const s = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: r.data.id, amount: saldo });
      if (!s.ok) throw new Error(`saldo inicial: ${j(s)}`);
      return r.data.id as string;
    };
    const B1 = await mkConta("B1", empresa1.id, 50000);
    const B3 = await mkConta("B3", empresa1.id, 50000);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const reg = caixa.id as string;
    await abrirTurnoDeTeste(db, ator, loja.id);
    const centro = await centroDeDespesaDeTeste(db);

    const saldoConta = async (id: string) => (await saldosDasContas(db)).get(id) ?? 0;
    const baixas = (entryId: string) => prisma.financialPayment.findMany({ where: { entry_id: entryId }, orderBy: { created_at: "asc" } });
    const centav = (x: unknown) => Math.round(Number(x ?? 0) * 100);
    const somaPrincipal = async (entryId: string) => (await baixas(entryId)).reduce((s, b) => s + centav(b.amount), 0);
    const somaDesconto = async (entryId: string) => (await baixas(entryId)).reduce((s, b) => s + centav(b.discount_amount), 0);
    const status = async (entryId: string) => (await prisma.financialEntry.findUnique({ where: { id: entryId } }))?.status;
    const liquidacoes = (k: string) => prisma.emporioSettlement.findMany({ where: { tenant_id: t.id, operation_key: { in: [k, `pagar:${k}`, `receber:${k}`] } } });

    const titulo = async (valor: number, descricao: string) => {
      const r = await criarContaAvulsaAction(db, ator, {
        cost_center_id: centro, establishment_id: loja.id, description: descricao, amount: valor, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
      });
      if (!r.ok) throw new Error(`titulo: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const fiadoDe = async (cliente: { id: string }, valor: number) => {
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: reg, customer_id: cliente.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
        payments: [{ kind: "fiado", amount: valor, due_date: new Date(Date.now() + 5 * DIA) }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const vendaId = (r.data as Dado).id as string;
      return (await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_module: "emporio", related_id: vendaId, entry_type: "income" } }))!;
    };
    const novoCliente = (nome: string) => prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M147 ${nome}` } });
    const pagarCom = (tk: string, corpo: Dado) => chamar(tk, R.pagar, "POST", "emporio/payables/pay", corpo);
    const pagar = (corpo: Dado) => pagarCom(tok, corpo);
    const receber = (corpo: Dado) => chamar(tok, R.receber, "POST", "emporio/receivables/receive", { establishment_id: loja.id, ...corpo });
    const aprovar = (pedidoId: string) => chamar(tok, R.aprovar, "POST", `emporio/finance/payment-requests/${pedidoId}/approve`, {}, pedidoId);
    const pedidoDe = (entryId: string) => prisma.emporioPaymentRequest.findFirst({ where: { tenant_id: t.id, entry_ids: { has: entryId } }, orderBy: { created_at: "desc" } });

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: o pedido com parcial e desconto, aprovado, paga exatamente o que ficou guardado");
    await limite(500);
    const P1 = await titulo(1000, `M147 P1 ${stamp}`);
    const b0 = await saldoConta(B1);
    const p1 = await pagarCom(tokGest, { entry_ids: [P1], from: { bank_account_id: B1 }, valores: [{ entry_id: P1, amount: 400, discount: 600, discount_reason: "Acordo" }] });
    check("pedido_parcial_com_desconto: quem não é da conta abre o pedido (201, waiting_approval)", p1.status === 201 && p1.corpo.data?.waiting_approval === true, `${p1.status} ${j(p1.corpo)}`);
    const ped1 = await pedidoDe(P1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guardado = ped1?.pay_input as any;
    check("o pedido guarda os valores (parcial e desconto) em pay_input, e o total é o dinheiro", Number(ped1?.total) === 400 && guardado?.valores?.[0]?.discount === 600 && guardado?.valores?.[0]?.amount === 400 && guardado?.valores?.[0]?.discount_reason === "Acordo", j(ped1));
    const Ap = await import("@/lib/actions/emporio-aprovacoes");
    const viewDoPedido = async (id: string): Promise<Dado> => {
      const l = await Ap.listarPedidosDePagamentoAction(db, ator, { status: "pendente" });
      return l.ok ? l.data.linhas.find((x: Dado) => x.id === id) : undefined;
    };
    const vp1 = await viewDoPedido(String(ped1?.id));
    check("view_do_pedido_traz_pay_input: valores tipados e serializados (400 com desconto 600 e o motivo), sem origens",
      vp1?.pay_input?.valores?.length === 1 && vp1.pay_input.valores[0].entry_id === P1 && vp1.pay_input.valores[0].amount === 400 &&
      vp1.pay_input.valores[0].discount === 600 && vp1.pay_input.valores[0].discount_reason === "Acordo" && vp1.pay_input.valores[0].interest === null &&
      Array.isArray(vp1.pay_input.origens) && vp1.pay_input.origens.length === 0, j(vp1?.pay_input));
    check("nada foi pago ainda", (await baixas(P1)).length === 0 && (await saldoConta(B1)) === b0);
    const a1 = await aprovar(String(ped1?.id));
    check("aprovado: 201", a1.status === 200 || a1.status === 201, `${a1.status} ${j(a1.corpo)}`);
    check("pagou exatamente o guardado: principal 1.000 com desconto 600, e a conta quitou", (await somaPrincipal(P1)) === 100000 && (await somaDesconto(P1)) === 60000 && (await status(P1)) === "paid", j(await baixas(P1)));
    check("o dinheiro que saiu da conta bancária foi 400", (await saldoConta(B1)) === b0 - 40000, `${b0} ${await saldoConta(B1)}`);
    check("o pedido ficou aprovado", (await pedidoDe(P1))?.status === "aprovado");

    const P2 = await titulo(1000, `M147 P2 ${stamp}`);
    const p2 = await pagarCom(tokGest, { entry_ids: [P2], from: { bank_account_id: B1 }, valores: [{ entry_id: P2, amount: 700 }] });
    check("parcial sem desconto acima do teto: abre o pedido", p2.status === 201 && p2.corpo.data?.waiting_approval === true, `${p2.status} ${j(p2.corpo)}`);
    const a2 = await aprovar(String((await pedidoDe(P2))?.id));
    check("aprovado paga só os 700, e a conta segue pendente com 300 em aberto", (a2.status === 200 || a2.status === 201) && (await somaPrincipal(P2)) === 70000 && (await status(P2)) === "pending", `${a2.status} ${j(a2.corpo)}`);

    const P3 = await titulo(800, `M147 P3 ${stamp}`);
    const bA = await saldoConta(B1);
    const bB = await saldoConta(B3);
    const p3 = await pagarCom(tokGest, {
      entry_ids: [P3],
      origens: [{ from: { bank_account_id: B1 }, amount: 300 }, { from: { bank_account_id: B3 }, amount: 500 }],
    });
    check("duas origens acima do teto: abre o pedido (sem recusa PARCIAL_PEDE_CONTA)", p3.status === 201 && p3.corpo.data?.waiting_approval === true, `${p3.status} ${j(p3.corpo)}`);
    const vp3 = await viewDoPedido(String((await pedidoDe(P3))?.id));
    check("a view do pedido de duas origens traz pay_input.origens (conta e valor de cada uma)",
      vp3?.pay_input?.origens?.length === 2 && vp3.pay_input.origens.some((o: Dado) => o.bank_account_id === B1 && o.amount === 300 && o.establishment_id === null) &&
      vp3.pay_input.origens.some((o: Dado) => o.bank_account_id === B3 && o.amount === 500), j(vp3?.pay_input));
    const a3 = await aprovar(String((await pedidoDe(P3))?.id));
    check("aprovado paga 300 de uma conta e 500 da outra", (a3.status === 200 || a3.status === 201) && (await saldoConta(B1)) === bA - 30000 && (await saldoConta(B3)) === bB - 50000 && (await status(P3)) === "paid", `${a3.status} ${j(a3.corpo)}`);

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: o aberto mudou e o valor guardado não cabe mais");
    const P4 = await titulo(1000, `M147 P4 ${stamp}`);
    const p4 = await pagarCom(tokGest, { entry_ids: [P4], from: { bank_account_id: B1 }, valores: [{ entry_id: P4, amount: 900 }] });
    check("pedido de 900 sobre 1.000 aberto", p4.status === 201 && p4.corpo.data?.waiting_approval === true, `${p4.status} ${j(p4.corpo)}`);
    await prisma.financialPayment.create({ data: { tenant_id: t.id, entry_id: P4, amount: 500, paid_at: new Date(), method: "outro" } });
    const ped4 = await pedidoDe(P4);
    const bP = await saldoConta(B1);
    const nBaixas = (await baixas(P4)).length;
    const a4 = await aprovar(String(ped4?.id));
    check("aprovação_recusa_se_o_aberto_mudou: 409 PEDIDO_DESATUALIZADO", erroDe(a4, 409, "request_id", "PEDIDO_DESATUALIZADO"), `${a4.status} ${j(a4.corpo)}`);
    check("não gravou nada: mesmas baixas, mesmo saldo, pedido ainda pendente", (await baixas(P4)).length === nBaixas && (await saldoConta(B1)) === bP && (await pedidoDe(P4))?.status === "pendente");
    check("e o pedido guarda a falha para quem abrir a lista", !!(await pedidoDe(P4))?.last_failure);
    // Só "o valor passa do aberto" vira PEDIDO_DESATUALIZADO: outra recusa do campo `valores` passa como é.
    const P8 = await titulo(1000, `M147 P8 ${stamp}`);
    const p8 = await pagarCom(tokGest, { entry_ids: [P8], from: { bank_account_id: B1 }, valores: [{ entry_id: P8, amount: 900 }] });
    check("(fixture) pedido de 900 sobre 1.000 aberto para o teste da conta repetida", p8.status === 201 && p8.corpo.data?.waiting_approval === true, `${p8.status} ${j(p8.corpo)}`);
    const ped8 = await pedidoDe(P8);
    await prisma.emporioPaymentRequest.update({
      where: { id: String(ped8?.id) },
      data: { pay_input: { valores: [{ entry_id: P8, amount: 400 }, { entry_id: P8, amount: 400 }] } },
    });
    const a8 = await aprovar(String(ped8?.id));
    check("aprovacao_so_mapeia_o_aberto_que_mudou: a conta repetida nos valores segue 422 VALIDATION_ERROR em valores, e nao vira PEDIDO_DESATUALIZADO",
      erroDe(a8, 422, "valores", "VALIDATION_ERROR"), `${a8.status} ${j(a8.corpo)}`);
    check("e não pagou nada", (await baixas(P8)).length === 0 && (await pedidoDe(P8))?.status === "pendente");

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: o pedido antigo aprova como antes; PARCIAL_PEDE_CONTA não existe mais");
    const P5 = await titulo(1000, `M147 P5 ${stamp}`);
    const antigo = await prisma.emporioPaymentRequest.create({
      data: { tenant_id: t.id, requested_by_user_id: gestU.id, entry_ids: [P5], bank_account_id: B1, total: 1000, status: "pendente" },
    });
    check("o pedido antigo tem pay_input nulo", antigo.pay_input === null);
    const a5 = await aprovar(antigo.id);
    check("pedido_antigo_sem_pay_input_aprova_como_antes: paga o aberto inteiro", (a5.status === 200 || a5.status === 201) && (await somaPrincipal(P5)) === 100000 && (await status(P5)) === "paid", `${a5.status} ${j(a5.corpo)}`);
    const P6 = await titulo(1000, `M147 P6 ${stamp}`);
    const p6 = await pagarCom(tokGest, { entry_ids: [P6], from: { bank_account_id: B1 } });
    check("pagar o inteiro acima do teto sem valores nem origens abre o pedido sem pay_input", p6.status === 201 && p6.corpo.data?.waiting_approval === true && (await pedidoDe(P6))?.pay_input === null, `${p6.status} ${j(p6.corpo)}`);
    const vp6 = await viewDoPedido(String((await pedidoDe(P6))?.id));
    check("pedido sem valores nem origens: a view traz pay_input nulo", !!vp6 && vp6.pay_input === null, j(vp6));
    const a6 = await aprovar(String((await pedidoDe(P6))?.id));
    check("e aprova como antes", (a6.status === 200 || a6.status === 201) && (await status(P6)) === "paid", `${a6.status} ${j(a6.corpo)}`);
    const fonte = readFileSync("src/lib/actions/emporio-despesas.ts", "utf8");
    check("nao_existe_mais_PARCIAL_PEDE_CONTA: o código não tem mais o código de recusa", !fonte.includes("PARCIAL_PEDE_CONTA"));
    await limite(null);

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: a mesma chave em pagar e em receber");
    const cliente4 = await novoCliente("Chave");
    const fi4 = await fiadoDe(cliente4, 100);
    const k4 = chave("igual");
    const r4 = await receber({ customer_id: cliente4.id, linhas: [{ method: "pix", bank_account_id: B1, amount: 100, entry_id: fi4.id }], operation_key: k4 });
    check("receber com a chave: 201", r4.status === 201, `${r4.status} ${j(r4.corpo)}`);
    const T4 = await titulo(50, `M147 T4 ${stamp}`);
    const g4 = await pagar({ entry_ids: [T4], from: { bank_account_id: B1 }, operation_key: k4 });
    check("mesma_chave_em_pagar_e_receber_nao_da_500: pagar com a mesma chave: 201", g4.status === 201 && g4.corpo.data?.replayed !== true, `${g4.status} ${j(g4.corpo)}`);
    const l4 = await liquidacoes(k4);
    check("duas liquidações, com a chave prefixada pelo tipo", l4.length === 2 && l4.some((l) => l.operation_key === `receber:${k4}` && l.kind === "receber") && l4.some((l) => l.operation_key === `pagar:${k4}` && l.kind === "pagar"), j(l4.map((l) => [l.kind, l.operation_key])));
    const rr = await receber({ customer_id: cliente4.id, linhas: [{ method: "pix", bank_account_id: B1, amount: 100, entry_id: fi4.id }], operation_key: k4 });
    const gg = await pagar({ entry_ids: [T4], from: { bank_account_id: B1 }, operation_key: k4 });
    check("repetir cada uma devolve a sua, sem 500 e sem gravar de novo", rr.status === 200 && rr.corpo.data?.settlement_id === r4.corpo.data?.settlement_id && gg.status === 201 && gg.corpo.data?.replayed === true && (await liquidacoes(k4)).length === 2, `${rr.status} ${gg.status}`);
    const k4b = chave("igual");
    const T4b = await titulo(50, `M147 T4b ${stamp}`);
    const g4b = await pagar({ entry_ids: [T4b], from: { bank_account_id: B1 }, operation_key: k4b });
    const cliente4b = await novoCliente("Chave b");
    const fi4b = await fiadoDe(cliente4b, 100);
    const r4b = await receber({ customer_id: cliente4b.id, linhas: [{ method: "pix", bank_account_id: B1, amount: 100, entry_id: fi4b.id }], operation_key: k4b });
    // Janela de migração: uma baixa gravada pelo código antigo entre migrar e publicar guarda a chave CRUA. A repetição dela tem de achá-la.
    const kAnt = chave("antiga");
    const TAnt = await titulo(100, `M147 TAnt ${stamp}`);
    const gAnt = await pagar({ entry_ids: [TAnt], from: { bank_account_id: B1 }, operation_key: kAnt });
    check("(fixture) pagar 100 com a chave: 201", gAnt.status === 201, `${gAnt.status} ${j(gAnt.corpo)}`);
    await prisma.emporioSettlement.updateMany({ where: { tenant_id: t.id, operation_key: `pagar:${kAnt}` }, data: { operation_key: kAnt } });
    const bAnt = await saldoConta(B1);
    const gAntR = await pagar({ entry_ids: [TAnt], from: { bank_account_id: B1 }, operation_key: kAnt });
    check("replay_acha_chave_antiga_sem_prefixo (pagar): devolve o gravado, sem pagar duas vezes", gAntR.status === 201 && gAntR.corpo.data?.replayed === true &&
      gAntR.corpo.data?.settlement_id === gAnt.corpo.data?.settlement_id && (await baixas(TAnt)).length === 1 && (await saldoConta(B1)) === bAnt, `${gAntR.status} ${j(gAntR.corpo)}`);
    const clienteAnt = await novoCliente("Chave antiga");
    const fiAnt = await fiadoDe(clienteAnt, 100);
    const kAntR = chave("antiga");
    const rAnt = await receber({ customer_id: clienteAnt.id, linhas: [{ method: "pix", bank_account_id: B1, amount: 100, entry_id: fiAnt.id }], operation_key: kAntR });
    check("(fixture) receber 100 com a chave: 201", rAnt.status === 201, `${rAnt.status} ${j(rAnt.corpo)}`);
    await prisma.emporioSettlement.updateMany({ where: { tenant_id: t.id, operation_key: `receber:${kAntR}` }, data: { operation_key: kAntR } });
    const bAntR = await saldoConta(B1);
    const rAntR = await receber({ customer_id: clienteAnt.id, linhas: [{ method: "pix", bank_account_id: B1, amount: 100, entry_id: fiAnt.id }], operation_key: kAntR });
    check("replay_acha_chave_antiga_sem_prefixo (receber): devolve o gravado, sem receber duas vezes", rAntR.status === 200 && rAntR.corpo.data?.settlement_id === rAnt.corpo.data?.settlement_id &&
      (await baixas(fiAnt.id)).length === 1 && (await saldoConta(B1)) === bAntR, `${rAntR.status} ${j(rAntR.corpo)}`);
    check("na ordem contrária (pagar, depois receber) também não dá 500", g4b.status === 201 && r4b.status === 201 && r4b.corpo.data?.replayed !== true, `${g4b.status} ${r4b.status} ${j(r4b.corpo)}`);

    // ------------------------------------------------------------------ Seção 5
    console.log("\nSeção 5: a repetição de pagar compara por inteiro");
    const T5 = await titulo(100, `M147 T5 ${stamp}`);
    const k5 = chave("pg");
    const parcial = { entry_ids: [T5], from: { bank_account_id: B1 }, valores: [{ entry_id: T5, amount: 40 }], operation_key: k5 };
    const g5 = await pagar(parcial);
    check("pagar 40 de 100: 201", g5.status === 201 && g5.corpo.data?.payments?.[0]?.balance === 60, `${g5.status} ${j(g5.corpo)}`);
    const g5r = await pagar(parcial);
    check("replay_identico_devolve_o_gravado: mesma resposta, replayed, sem baixa nova", g5r.status === 201 && g5r.corpo.data?.replayed === true && g5r.corpo.data?.settlement_id === g5.corpo.data?.settlement_id && (await baixas(T5)).length === 1, `${g5r.status} ${j(g5r.corpo)}`);
    const g5s = await pagar({ entry_ids: [T5], from: { bank_account_id: B1 }, operation_key: k5 });
    check("replay_pagar_sem_valores_409: a mesma chave sem valores é outro pedido", erroDe(g5s, 409, "operation_key", "CONFLICT"), `${g5s.status} ${j(g5s.corpo)}`);
    check("e não pagou nada a mais", (await baixas(T5)).length === 1 && (await somaPrincipal(T5)) === 4000);

    const T6 = await titulo(100, `M147 T6 ${stamp}`);
    const k6 = chave("pg");
    const g6 = await pagar({ entry_ids: [T6], from: { bank_account_id: B1 }, operation_key: k6 });
    check("pagar o inteiro: 201", g6.status === 201, `${g6.status} ${j(g6.corpo)}`);
    const g6r = await pagar({ entry_ids: [T6], from: { bank_account_id: B1 }, operation_key: k6 });
    check("replay_identico (sem valores): devolve o gravado", g6r.status === 201 && g6r.corpo.data?.replayed === true, `${g6r.status} ${j(g6r.corpo)}`);
    const g6o = await pagar({ entry_ids: [T6], from: { bank_account_id: B3 }, operation_key: k6 });
    check("replay_pagar_outra_origem_409: outra conta de saída", erroDe(g6o, 409, "operation_key", "CONFLICT"), `${g6o.status} ${j(g6o.corpo)}`);

    const T7 = await titulo(100, `M147 T7 ${stamp}`);
    const k7 = chave("pg");
    const quitaComDesconto = { entry_ids: [T7], from: { bank_account_id: B1 }, valores: [{ entry_id: T7, amount: 0, discount: 100, discount_reason: "Perdoou" }], operation_key: k7 };
    const g7 = await pagar(quitaComDesconto);
    check("desconto que quita (dinheiro zero): 201 e sem movimento de caixa", g7.status === 201 && (await status(T7)) === "paid" && g7.corpo.data?.total === 0, `${g7.status} ${j(g7.corpo)}`);
    const g7r = await pagar(quitaComDesconto);
    check("replay_identico sem movimento: devolve o gravado", g7r.status === 201 && g7r.corpo.data?.replayed === true, `${g7r.status} ${j(g7r.corpo)}`);
    const g7o = await pagar({ ...quitaComDesconto, from: { bank_account_id: B3 } });
    check("replay_pagar_outra_origem_409 também quando não houve movimento", erroDe(g7o, 409, "operation_key", "CONFLICT"), `${g7o.status} ${j(g7o.corpo)}`);

    // ------------------------------------------------------------------ Seção 6
    console.log("\nSeção 6: a repetição de receber compara o valor por título");
    const cliente6 = await novoCliente("Dois títulos");
    const f1 = await fiadoDe(cliente6, 100);
    const f2 = await fiadoDe(cliente6, 100);
    const k6r = chave("rc");
    const linhas = (a: number, b: number) => [
      { method: "pix", bank_account_id: B1, amount: a, entry_id: f1.id },
      { method: "pix", bank_account_id: B1, amount: b, entry_id: f2.id },
    ];
    const rc1 = await receber({ customer_id: cliente6.id, linhas: linhas(30, 70), operation_key: k6r });
    check("receber 30 do primeiro título e 70 do segundo: 201", rc1.status === 201 && rc1.corpo.data?.cash_amount === 100, `${rc1.status} ${j(rc1.corpo)}`);
    const rc2 = await receber({ customer_id: cliente6.id, linhas: linhas(70, 30), operation_key: k6r });
    check("replay_receber_outro_valor_por_titulo_409: mesmo total, valores trocados entre os títulos", erroDe(rc2, 409, "operation_key", "CONFLICT"), `${rc2.status} ${j(rc2.corpo)}`);
    const rc3 = await receber({ customer_id: cliente6.id, linhas: linhas(30, 70), operation_key: k6r });
    check("replay_identico: os mesmos valores devolvem o gravado", rc3.status === 200 && rc3.corpo.data?.settlement_id === rc1.corpo.data?.settlement_id, `${rc3.status} ${j(rc3.corpo)}`);
    check("uma liquidação só, e o aberto de cada título é o do primeiro recebimento", (await liquidacoes(k6r)).length === 1 && (await somaPrincipal(f1.id)) === 3000 && (await somaPrincipal(f2.id)) === 7000);

    // ------------------------------------------------------------------ Seção 7 (Tarefa 11)
    console.log("\nSeção 7: q402_compra_e_repasse (aviso de saldo negativo na compra e no repasse, só em conta)");
    const Compras = await import("@/lib/actions/emporio-compras");
    const Franq = await import("@/lib/actions/emporio-franqueados");
    const rotaCompras = () => import("@/app/api/v1/emporio/purchases/route");
    const rotaRepasse = () => import("@/app/api/v1/emporio/franchisees/[id]/payments/route");
    const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja 2 M147", company_id: empresa1.id } });
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja2.id, number: 1 } });
    await abrirTurnoDeTeste(db, ator, loja2.id);
    const contaPobre = await mkConta("Pobre", empresa1.id, 30);
    const itensCompra = [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 10, item_total: 100 }];
    const compraAction = (extra: Dado) =>
      Compras.criarCompraAction(db, ator, {
        operation_key: chave("compra"), establishment_id: loja.id, purchased_at: new Date(), received: false, freight: 0, items: itensCompra, ...extra,
      } as Dado);
    const comprasGravadas = () => prisma.emporioPurchase.count({ where: { tenant_id: t.id } });

    const nC0 = await comprasGravadas();
    const c1 = await compraAction({ payment: { kind: "a_vista", paid_from: { bank_account_id: contaPobre } } });
    check(
      "compra_por_conta_sem_saldo_pede_confirmacao: 409 SALDO_NEGATIVO_CONFIRMAR em paid_from, com os dois números",
      !c1.ok && c1.code === "SALDO_NEGATIVO_CONFIRMAR" && c1.status === 409 && c1.field === "paid_from" && c1.details?.saldo_atual === 30 && c1.details?.saldo_resultante === -70,
      j(c1),
    );
    check("e não gravou compra nem moveu a conta", (await comprasGravadas()) === nC0 && (await saldoConta(contaPobre)) === 3000);
    const kC = chave("compra");
    const c2 = await compraAction({ operation_key: kC, confirmar_saldo_negativo: true, payment: { kind: "a_vista", paid_from: { bank_account_id: contaPobre } } });
    check(
      "compra_por_conta_com_confirmacao_segue_e_saldo_fica_negativo: a compra grava e a conta fica em -70",
      c2.ok && (await comprasGravadas()) === nC0 + 1 && (await saldoConta(contaPobre)) === -7000,
      `${j(c2)} ${await saldoConta(contaPobre)}`,
    );
    const nC1 = await comprasGravadas();
    const c3 = await compraAction({ payment: { kind: "a_vista", paid_from: { establishment_id: loja2.id } } , establishment_id: loja2.id });
    check(
      "compra_pela_gaveta_sem_saldo_recusa: INSUFFICIENT_CASH em paid_from, mesmo com confirmação",
      !c3.ok && c3.code === "INSUFFICIENT_CASH" && c3.status === 409 && c3.field === "paid_from" && (await comprasGravadas()) === nC1,
      j(c3),
    );
    const c3b = await compraAction({ confirmar_saldo_negativo: true, establishment_id: loja2.id, payment: { kind: "a_vista", paid_from: { establishment_id: loja2.id } } });
    check("a confirmação não abre a gaveta: segue INSUFFICIENT_CASH", !c3b.ok && c3b.code === "INSUFFICIENT_CASH", j(c3b));
    const corpoCompra = (extra: Dado) => ({
      operation_key: chave("compra"), establishment_id: loja.id, purchased_at: new Date().toISOString(), received: false, freight: 0, items: itensCompra,
      payment: { kind: "a_vista", paid_from: { bank_account_id: contaPobre } }, ...extra,
    });
    const rc7 = await chamar(tok, rotaCompras, "POST", "emporio/purchases", corpoCompra({}));
    check(
      "rota da compra: 409 SALDO_NEGATIVO_CONFIRMAR com error.details",
      erroDe(rc7, 409, "paid_from", "SALDO_NEGATIVO_CONFIRMAR") && rc7.corpo.error?.details?.saldo_atual === -70 && rc7.corpo.error?.details?.saldo_resultante === -170,
      `${rc7.status} ${j(rc7.corpo)}`,
    );
    const rc7b = await chamar(tok, rotaCompras, "POST", "emporio/purchases", corpoCompra({ confirmar_saldo_negativo: true }));
    check("rota da compra: reenviada com confirmar_saldo_negativo, 201", rc7b.status === 201, `${rc7b.status} ${j(rc7b.corpo)}`);

    const franq = await Franq.cadastrarFranqueadoAction(db, ator, { name: `M147 Franq ${stamp}`, phone: "11999990000" } as Dado);
    if (!franq.ok) throw new Error(`franqueado: ${j(franq)}`);
    const clienteF = await novoCliente("Franqueado");
    const vf = await V.venderAction(db, ator, {
      operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: reg, customer_id: clienteF.id,
      items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: 20 }],
      payments: [{ kind: "dinheiro", amount: 250 }], franchisee_id: franq.data.id, franchisee_credit: 50,
    } as Dado);
    if (!vf.ok) throw new Error(`venda do franqueado: ${j(vf)}`);
    const contaCurta = await mkConta("Curta", empresa1.id, 20);
    const repasseAction = (extra: Dado) =>
      Franq.pagarFranqueadoAction(db, ator, franq.data.id, { operation_key: chave("repasse"), amount: 30, ...extra } as Dado);
    const repassesGravados = () => prisma.emporioFranchiseePayment.count({ where: { tenant_id: t.id } });
    const nR0 = await repassesGravados();
    const rp1 = await repasseAction({ paid_from: { bank_account_id: contaCurta } });
    check(
      "repasse_por_conta_sem_saldo_pede_confirmacao: 409 SALDO_NEGATIVO_CONFIRMAR em paid_from, com os dois números",
      !rp1.ok && rp1.code === "SALDO_NEGATIVO_CONFIRMAR" && rp1.status === 409 && rp1.field === "paid_from" && rp1.details?.saldo_atual === 20 && rp1.details?.saldo_resultante === -10,
      j(rp1),
    );
    check("e não gravou repasse nem moveu a conta", (await repassesGravados()) === nR0 && (await saldoConta(contaCurta)) === 2000);
    const rp2 = await repasseAction({ confirmar_saldo_negativo: true, paid_from: { bank_account_id: contaCurta } });
    check("repasse por conta com confirmação segue e a conta fica em -10", rp2.ok && (await saldoConta(contaCurta)) === -1000, `${j(rp2)} ${await saldoConta(contaCurta)}`);
    const rp3 = await repasseAction({ amount: 5, paid_from: { establishment_id: loja2.id } });
    check(
      "repasse_pela_gaveta_sem_saldo_recusa: INSUFFICIENT_CASH em paid_from",
      !rp3.ok && rp3.code === "INSUFFICIENT_CASH" && rp3.status === 409 && rp3.field === "paid_from",
      j(rp3),
    );
    const rp3b = await repasseAction({ amount: 5, confirmar_saldo_negativo: true, paid_from: { establishment_id: loja2.id } });
    check("a confirmação não abre a gaveta do repasse", !rp3b.ok && rp3b.code === "INSUFFICIENT_CASH", j(rp3b));
    const rotaRep = (extra: Dado) =>
      chamar(tok, rotaRepasse, "POST", `emporio/franchisees/${franq.data.id}/payments`, { operation_key: chave("repasse"), amount: 10, paid_from: { bank_account_id: contaCurta }, ...extra }, franq.data.id);
    const rr7 = await rotaRep({});
    check(
      "rota do repasse: 409 SALDO_NEGATIVO_CONFIRMAR com error.details",
      erroDe(rr7, 409, "paid_from", "SALDO_NEGATIVO_CONFIRMAR") && rr7.corpo.error?.details?.saldo_atual === -10 && rr7.corpo.error?.details?.saldo_resultante === -20,
      `${rr7.status} ${j(rr7.corpo)}`,
    );
    const rr7b = await rotaRep({ confirmar_saldo_negativo: true });
    check("rota do repasse: reenviada com confirmar_saldo_negativo, 201", rr7b.status === 201, `${rr7b.status} ${j(rr7b.corpo)}`);

    // Lista de compras (delega a criarCompraAction): a mesma recusa e o mesmo reenvio, pela rota.
    const rotaLista = () => import("@/app/api/v1/shopping-items/[id]/purchase/route");
    const contaLista = await mkConta("Lista", empresa1.id, 10);
    const novoItem = (desc: string) =>
      prisma.shoppingItem.create({
        data: { tenant_id: t.id, description: desc, product_id: prod.data.product_id, quantity: 5, unit: "quilograma", establishment_id: loja.id },
      });
    const item7 = await novoItem(`M147 lista ${stamp}`);
    const corpoLista = (extra: Dado) => ({ amount: 100, paid_from: { bank_account_id: contaLista }, ...extra });
    const lc1 = await chamar(tok, rotaLista, "POST", `shopping-items/${item7.id}/purchase`, corpoLista({}), item7.id);
    check(
      "lista_de_compras_por_conta_sem_saldo_pede_confirmacao: 409 SALDO_NEGATIVO_CONFIRMAR com details, item segue pendente",
      erroDe(lc1, 409, "paid_from", "SALDO_NEGATIVO_CONFIRMAR") && lc1.corpo.error?.details?.saldo_atual === 10 && lc1.corpo.error?.details?.saldo_resultante === -90
        && (await prisma.shoppingItem.findUnique({ where: { id: item7.id } }))?.status === "pendente" && (await saldoConta(contaLista)) === 1000,
      `${lc1.status} ${j(lc1.corpo)}`,
    );
    const lc2 = await chamar(tok, rotaLista, "POST", `shopping-items/${item7.id}/purchase`, corpoLista({ confirmar_saldo_negativo: true }), item7.id);
    check(
      "lista_de_compras_com_confirmacao_segue: 201, item comprado e a conta fica em -90",
      lc2.status === 201 && (await prisma.shoppingItem.findUnique({ where: { id: item7.id } }))?.status === "comprado" && (await saldoConta(contaLista)) === -9000,
      `${lc2.status} ${j(lc2.corpo)} ${await saldoConta(contaLista)}`,
    );
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M147 (Módulo 39, Empório): pedido por conta e chaves da liquidação passaram." : `\n❌ M147 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
