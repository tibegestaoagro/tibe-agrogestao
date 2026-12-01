import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M143: Módulo 39 (Empório), Documento Mestre, Entrega 2b: vários meios e contas, e liquidação em lote (servidor).
 * Roda: `npm run test:m143`
 *
 * Tudo pelas ROTAS (Request construído com token); os dados de apoio por action ou prisma.
 *
 * Seção 1: Review Focus 3: duas pessoas e dois meios (dinheiro e PIX) numa liquidação e numa transação só.
 * Seção 2: a linha que falha não grava nada; a soma das linhas tem de bater com o total (TOTAL_MISMATCH).
 * Seção 3: um cliente com dois meios no recebimento de sempre (`linhas`), e o formato antigo segue valendo.
 * Seção 4: estornar a liquidação desfaz todas as linhas.
 * Seção 5: empresa (Entrega 1) em cada linha e a chave repetida.
 * Seção 6: pagar por várias origens (gaveta e conta): soma, saldo da gaveta, confirmação da conta, estorno.
 * Seção 7: lote de pagar (vários fornecedores numa liquidação).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M143: Módulo 39 (Empório), Documento Mestre, Entrega 2b: vários meios e lote\n");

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
const chave = (p: string) => `m143-${p}-${stamp}-${(seq += 1)}`;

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
  const V = await import("@/lib/actions/emporio-vendas");
  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { saldosDasContas, saldoDoCaixa } = await import("@/lib/actions/emporio-caixa");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);

  const R = {
    pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
    receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    lote: () => import("@/app/api/v1/emporio/settlements/route"),
    estornarLiq: () => import("@/app/api/v1/emporio/settlements/[id]/reverse/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M143 A ${stamp}`, document: `M143A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M143" } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M143" } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M143", company_id: empresa1.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M143 own", email: `m143-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: { fiado_block_after_days: 365, fiado_default_limit: null, payment_approval_limit: null },
    });
    const cat = await db.productCategory.create({ data: scoped({ name: `M143 categoria ${stamp}` }) });
    const prod = await Cat.criarProdutoEmporioAction(db, ator, { name: `M143 Ração ${stamp}`, category_id: cat.id, base_unit: "quilograma" });
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const pres = await Cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Quilo", base_qty: 1, is_sealed_package: false });
    if (!pres.ok) throw new Error(`apresentação: ${j(pres)}`);
    const pr = await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: pres.data.id, price: 10 });
    if (!pr.ok) throw new Error(`preço: ${j(pr)}`);
    const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const contaR = await Cx.criarContaAction(db, ator, { name: `M143 Conta ${stamp}`, bank: "Banco M143", company_id: empresa1.id } as Dado);
    if (!contaR.ok) throw new Error(`conta: ${j(contaR)}`);
    const B1 = contaR.data.id as string;
    const conta2R = await Cx.criarContaAction(db, ator, { name: `M143 Conta 2 ${stamp}`, bank: "Banco M143 B", company_id: empresa2.id } as Dado);
    if (!conta2R.ok) throw new Error(`conta 2: ${j(conta2R)}`);
    const B2 = conta2R.data.id as string;
    await prisma.bankAccount.update({ where: { id: B1 }, data: { company_id: empresa1.id } });
    await prisma.bankAccount.update({ where: { id: B2 }, data: { company_id: empresa2.id } });
    const sb = await Cx.saldoInicialCaixaAction(db, ator, { bank_account_id: B1, amount: 5000 });
    if (!sb.ok) throw new Error(`saldo inicial: ${j(sb)}`);
    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const reg = caixa.id as string;
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, establishment_id: loja.id, cash_register_id: reg, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
    });
    await abrirTurnoDeTeste(db, ator, loja.id);
    const centro = await centroDeDespesaDeTeste(db);

    const saldoConta = async (id: string) => (await saldosDasContas(db)).get(id) ?? 0;
    const pagoPrincipal = async (entryId: string) =>
      Number((await prisma.financialPayment.aggregate({ where: { entry_id: entryId }, _sum: { amount: true } }))._sum.amount ?? 0);
    const status = async (entryId: string) => (await prisma.financialEntry.findUnique({ where: { id: entryId } }))?.status;

    const fiado = async (nome: string, valor: number) => {
      const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `M143 ${nome}` } });
      const r = await V.venderAction(db, ator, {
        operation_key: chave("venda"), establishment_id: loja.id, cash_register_id: reg, customer_id: cliente.id,
        items: [{ emporio_product_id: prod.data.id, presentation_id: pres.data.id, quantity: valor / 10 }],
        payments: [{ kind: "fiado", amount: valor, due_date: new Date(Date.now() + 5 * DIA) }],
      } as Dado);
      if (!r.ok) throw new Error(`venda de preparação: ${j(r)}`);
      const vendaId = (r.data as Dado).id as string;
      const entry = await prisma.financialEntry.findFirst({ where: { tenant_id: t.id, related_module: "emporio", related_id: vendaId, entry_type: "income" } });
      return { cliente, vendaId, entry: entry as NonNullable<typeof entry> };
    };
    const lote = (corpo: Dado) => chamar(tok, R.lote, "POST", "emporio/settlements", corpo);
    const receber = (corpo: Dado) => chamar(tok, R.receber, "POST", "emporio/receivables/receive", { establishment_id: loja.id, ...corpo });
    const pagar = (corpo: Dado) => chamar(tok, R.pagar, "POST", "emporio/payables/pay", corpo);
    const estornarLiq = (id: string, corpo: Dado) => chamar(tok, R.estornarLiq, "POST", `emporio/settlements/${id}/reverse`, corpo, id);
    const titulo = async (valor: number, descricao: string) => {
      const r = await criarContaAvulsaAction(db, ator, {
        cost_center_id: centro, establishment_id: loja.id, description: descricao, amount: valor, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
      });
      if (!r.ok) throw new Error(`titulo: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };

    // ------------------------------------------------------------------ Seção 1
    console.log("Seção 1: duas pessoas e dois meios, uma liquidação, uma transação");
    const A = await fiado("Ana", 100);
    const B = await fiado("Beto", 100);
    const g0 = await saldoDoCaixa(db, reg);
    const b0 = await saldoConta(B1);
    const k1 = chave("lote");
    const l1 = await lote({
      kind: "receber", operation_key: k1, establishment_id: loja.id, total: 200,
      linhas: [
        { customer_id: A.cliente.id, method: "dinheiro", amount: 100 },
        { customer_id: B.cliente.id, method: "pix", amount: 100, bank_account_id: B1 },
      ],
    });
    check("o lote de receber: 201", l1.status === 201, `${l1.status} ${j(l1.corpo)}`);
    const sid1 = String(l1.corpo.data?.settlement_id);
    check("a resposta é de um settlement_id só e traz as duas partes com meio e cliente", !!l1.corpo.data?.settlement_id && l1.corpo.data?.parts?.length === 2 &&
      l1.corpo.data.parts.some((p: Dado) => p.method === "dinheiro" && p.customer_id === A.cliente.id) &&
      l1.corpo.data.parts.some((p: Dado) => p.method === "pix" && p.customer_id === B.cliente.id) && l1.corpo.data?.kind === "misto" && l1.corpo.data?.cash_amount === 200, j(l1.corpo.data));
    check("uma liquidação só com essa chave, e as duas baixas nela", (await prisma.emporioSettlement.count({ where: { operation_key: `receber:${k1}` } })) === 1 &&
      (await prisma.financialPayment.count({ where: { settlement_id: sid1 } })) === 2);
    check("as duas contas quitaram", (await status(A.entry.id)) === "paid" && (await status(B.entry.id)) === "paid");
    check("a gaveta ganhou 100 e a conta bancária ganhou 100", (await saldoDoCaixa(db, reg)) === g0 + 10000 && (await saldoConta(B1)) === b0 + 10000, `${g0} ${await saldoDoCaixa(db, reg)}`);
    check("o Histórico registrou uma linha por cliente", (await prisma.emporioAuditLog.count({ where: { tenant_id: t.id, action: "fiado.receber", target_id: { in: [A.cliente.id, B.cliente.id] } } })) === 2);

    // ------------------------------------------------------------------ Seção 2
    console.log("\nSeção 2: a linha que falha não grava nada; a soma tem de bater");
    const C = await fiado("Cida", 100);
    const D = await fiado("Davi", 50);
    const gA = await saldoDoCaixa(db, reg);
    const bA = await saldoConta(B1);
    const k2 = chave("lote");
    const l2 = await lote({
      kind: "receber", operation_key: k2, establishment_id: loja.id,
      linhas: [
        { customer_id: C.cliente.id, method: "dinheiro", amount: 100 },
        { customer_id: D.cliente.id, method: "pix", amount: 80, bank_account_id: B1 },
      ],
    });
    check("a segunda linha passa do devido: 422 no campo linhas", erroDe(l2, 422, "linhas"), `${l2.status} ${j(l2.corpo)}`);
    check(
      "a primeira linha, que estava certa, não gravou: sem baixa, sem liquidação, sem movimento",
      (await pagoPrincipal(C.entry.id)) === 0 && (await prisma.emporioSettlement.count({ where: { operation_key: `receber:${k2}` } })) === 0 &&
        (await saldoDoCaixa(db, reg)) === gA && (await saldoConta(B1)) === bA && (await status(C.entry.id)) === "pending",
    );
    const l2b = await lote({
      kind: "receber", operation_key: chave("lote"), establishment_id: loja.id, total: 150,
      linhas: [{ customer_id: C.cliente.id, method: "dinheiro", amount: 100 }],
    });
    check("o total (150) não bate com a soma das linhas (100): 422 TOTAL_MISMATCH no campo linhas", erroDe(l2b, 422, "linhas", "TOTAL_MISMATCH"), `${l2b.status} ${j(l2b.corpo)}`);
    check("a recusa do total não gravou nada", (await pagoPrincipal(C.entry.id)) === 0 && (await saldoDoCaixa(db, reg)) === gA);
    const cheque = await lote({
      kind: "receber", operation_key: chave("lote"), establishment_id: loja.id,
      linhas: [{ customer_id: C.cliente.id, method: "boleto", amount: 10 }],
    });
    check("meio fora da lista no lote (boleto): recusa no campo linhas (o cheque é aceito desde a Entrega 3, ver m149)", erroDe(cheque, 422, "linhas") && (await pagoPrincipal(C.entry.id)) === 0, `${cheque.status} ${j(cheque.corpo)}`);

    // ------------------------------------------------------------------ Seção 3
    console.log("\nSeção 3: um cliente, dois meios; o formato antigo segue valendo");
    const Ec = await fiado("Edu", 100);
    const gE = await saldoDoCaixa(db, reg);
    const bE = await saldoConta(B1);
    const mm = await receber({
      operation_key: chave("r"), customer_id: Ec.cliente.id, amount: 100,
      linhas: [{ method: "dinheiro", amount: 40 }, { method: "pix", amount: 60, bank_account_id: B1 }],
    });
    check("receber com `linhas` (40 em dinheiro e 60 em PIX): 201, meio misto", mm.status === 201 && mm.corpo.data?.kind === "misto" && mm.corpo.data?.cash_amount === 100, `${mm.status} ${j(mm.corpo)}`);
    check("a conta quitou com duas baixas (40 e 60), uma por linha", (await status(Ec.entry.id)) === "paid" && (await prisma.financialPayment.count({ where: { entry_id: Ec.entry.id } })) === 2);
    check("a gaveta ganhou 40 e a conta ganhou 60", (await saldoDoCaixa(db, reg)) === gE + 4000 && (await saldoConta(B1)) === bE + 6000);
    const mmTotal = await receber({
      operation_key: chave("r"), customer_id: C.cliente.id, amount: 70,
      linhas: [{ method: "dinheiro", amount: 40 }, { method: "pix", amount: 20, bank_account_id: B1 }],
    });
    check("amount (70) diferente da soma das linhas (60): 422 TOTAL_MISMATCH no campo linhas", erroDe(mmTotal, 422, "linhas", "TOTAL_MISMATCH"), `${mmTotal.status} ${j(mmTotal.corpo)}`);
    const antigo = await receber({ operation_key: chave("r"), customer_id: C.cliente.id, amount: 30, kind: "pix", bank_account_id: B1 });
    check("o formato antigo (kind e amount, sem linhas) segue valendo", antigo.status === 201 && antigo.corpo.data?.kind === "pix" && antigo.corpo.data?.amount === 30, `${antigo.status} ${j(antigo.corpo)}`);
    const comDesconto = await receber({
      operation_key: chave("r"), customer_id: C.cliente.id,
      linhas: [{ entry_id: C.entry.id, method: "pix", amount: 50, bank_account_id: B1, discount: 20, discount_reason: "Acordo" }],
    });
    check(
      "uma linha com desconto: principal 70 (50 de dinheiro mais 20 de desconto), dinheiro 50",
      comDesconto.status === 201 && comDesconto.corpo.data?.principal_amount === 70 && comDesconto.corpo.data?.cash_amount === 50 && (await status(C.entry.id)) === "paid",
      `${comDesconto.status} ${j(comDesconto.corpo)}`,
    );
    const descSemConta = await receber({
      operation_key: chave("r"), customer_id: D.cliente.id,
      linhas: [{ method: "pix", amount: 10, bank_account_id: B1, discount: 5 }],
    });
    check("desconto sem entry_id na linha: 422 no campo linhas", erroDe(descSemConta, 422, "linhas"), `${descSemConta.status} ${j(descSemConta.corpo)}`);

    // ------------------------------------------------------------------ Seção 4
    console.log("\nSeção 4: estornar a liquidação desfaz todas as linhas");
    const gAntesEst = await saldoDoCaixa(db, reg);
    const bAntesEst = await saldoConta(B1);
    const es = await estornarLiq(sid1, { operation_key: chave("e"), reason: "Lote lançado errado" });
    check("estornar a liquidação do lote: 201 com duas reversões", es.status === 201 && es.corpo.data?.reversals?.length === 2, `${es.status} ${j(es.corpo)}`);
    check("as duas contas voltaram a pendente com 100 a receber", (await status(A.entry.id)) === "pending" && (await status(B.entry.id)) === "pending" &&
      (await pagoPrincipal(A.entry.id)) === 0 && (await pagoPrincipal(B.entry.id)) === 0);
    check("a gaveta devolveu 100 e a conta devolveu 100", (await saldoDoCaixa(db, reg)) === gAntesEst - 10000 && (await saldoConta(B1)) === bAntesEst - 10000);

    // ------------------------------------------------------------------ Seção 5
    console.log("\nSeção 5: empresa em cada linha, e a chave repetida");
    const gEmp = await saldoDoCaixa(db, reg);
    const outra = await lote({
      kind: "receber", operation_key: chave("lote"), establishment_id: loja.id,
      linhas: [
        { customer_id: A.cliente.id, method: "dinheiro", amount: 10 },
        { customer_id: B.cliente.id, method: "pix", amount: 10, bank_account_id: B2 },
      ],
    });
    check("PIX numa conta de outra empresa: recusa EMPRESAS_DIFERENTES no campo linhas", erroDe(outra, 409, "linhas", "EMPRESAS_DIFERENTES") || erroDe(outra, 422, "linhas"), `${outra.status} ${j(outra.corpo)}`);
    check("a linha de dinheiro, que estava certa, não gravou", (await pagoPrincipal(A.entry.id)) === 0 && (await saldoDoCaixa(db, reg)) === gEmp);
    const kRep = chave("lote");
    const corpoRep = {
      kind: "receber", operation_key: kRep, establishment_id: loja.id,
      linhas: [{ customer_id: A.cliente.id, method: "dinheiro", amount: 30 }, { customer_id: B.cliente.id, method: "pix", amount: 20, bank_account_id: B1 }],
    };
    const rep1 = await lote(corpoRep);
    const rep2 = await lote(corpoRep);
    check(
      "a mesma chave com o mesmo conteúdo devolve a liquidação gravada (200), sem gravar de novo",
      rep1.status === 201 && rep2.status === 200 && rep2.corpo.data?.settlement_id === rep1.corpo.data?.settlement_id && (await prisma.financialPayment.count({ where: { settlement_id: String(rep1.corpo.data?.settlement_id) } })) === 2,
      `${rep1.status} ${rep2.status} ${j(rep2.corpo)}`,
    );
    const rep3 = await lote({ ...corpoRep, linhas: [{ customer_id: A.cliente.id, method: "dinheiro", amount: 31 }, corpoRep.linhas[1]] });
    check("a mesma chave com outro conteúdo: 409 CONFLICT", erroDe(rep3, 409, "operation_key", "CONFLICT"), `${rep3.status} ${j(rep3.corpo)}`);
    const rep4 = await lote({ ...corpoRep, linhas: [corpoRep.linhas[1], corpoRep.linhas[0]] });
    check("a mesma chave com as linhas em outra ordem repete (200, mesma liquidação)", rep4.status === 200 && rep4.corpo.data?.settlement_id === rep1.corpo.data?.settlement_id, `${rep4.status} ${j(rep4.corpo)}`);
    const rep5 = await lote({ ...corpoRep, linhas: [{ ...corpoRep.linhas[0], method: "pix", bank_account_id: B1 }, corpoRep.linhas[1]] });
    check("a mesma chave com outro meio na linha: 409 CONFLICT", erroDe(rep5, 409, "operation_key", "CONFLICT"), `${rep5.status} ${j(rep5.corpo)}`);
    const rep6 = await lote({ ...corpoRep, linhas: [corpoRep.linhas[0], { ...corpoRep.linhas[1], bank_account_id: B2 }] });
    check("a mesma chave com outra conta no PIX: 409 CONFLICT", erroDe(rep6, 409, "operation_key", "CONFLICT"), `${rep6.status} ${j(rep6.corpo)}`);
    const rep7 = await lote({ ...corpoRep, linhas: [corpoRep.linhas[0], { ...corpoRep.linhas[1], customer_id: D.cliente.id }] });
    check("a mesma chave com outro cliente na linha: 409 CONFLICT", erroDe(rep7, 409, "operation_key", "CONFLICT"), `${rep7.status} ${j(rep7.corpo)}`);
    const rep8 = await receber({ operation_key: kRep, customer_id: A.cliente.id, amount: 50, linhas: [{ method: "dinheiro", amount: 30 }, { method: "pix", amount: 20, bank_account_id: B1 }] });
    check("o receber por `linhas` com a chave do lote e só um cliente: 409 CONFLICT", erroDe(rep8, 409, "operation_key", "CONFLICT"), `${rep8.status} ${j(rep8.corpo)}`);

    // ------------------------------------------------------------------ Seção 6
    console.log("\nSeção 6: pagar por várias origens (gaveta e conta)");
    const T1 = await titulo(300, `M143 T1 ${stamp}`);
    const T2 = await titulo(200, `M143 T2 ${stamp}`);
    const gP = await saldoDoCaixa(db, reg);
    const bP = await saldoConta(B1);
    const kp = chave("pagar");
    const p1 = await pagar({
      entry_ids: [T1, T2], operation_key: kp, cash_register_id: reg,
      origens: [{ from: { establishment_id: loja.id }, amount: 200 }, { from: { bank_account_id: B1 }, amount: 300 }],
    });
    check("pagar 500 por duas origens (200 da gaveta e 300 da conta): 201", p1.status === 201 && p1.corpo.data?.waiting_approval === false, `${p1.status} ${j(p1.corpo)}`);
    check("uma liquidação só e as duas contas quitadas", !!p1.corpo.data?.settlement_id && (await status(T1)) === "paid" && (await status(T2)) === "paid" && p1.corpo.data?.total === 500, j(p1.corpo.data));
    check("a gaveta pagou 200 e a conta pagou 300", (await saldoDoCaixa(db, reg)) === gP - 20000 && (await saldoConta(B1)) === bP - 30000);
    check("a conta de 300 foi repartida em duas baixas (200 e 100), a de 200 numa (200)", (await prisma.financialPayment.count({ where: { entry_id: T1 } })) === 2 && (await prisma.financialPayment.count({ where: { entry_id: T2 } })) === 1);
    check("a resposta traz as origens", p1.corpo.data?.origens?.length === 2, j(p1.corpo.data?.origens));
    const p1r = await pagar({
      entry_ids: [T1, T2], operation_key: kp, cash_register_id: reg,
      origens: [{ from: { establishment_id: loja.id }, amount: 200 }, { from: { bank_account_id: B1 }, amount: 300 }],
    });
    check("repetir a chave devolve o mesmo pagamento, sem pagar de novo", p1r.status === 201 && p1r.corpo.data?.settlement_id === p1.corpo.data?.settlement_id && (await saldoConta(B1)) === bP - 30000, `${p1r.status} ${j(p1r.corpo)}`);
    check("a resposta da chave repetida traz as origens gravadas (200 na gaveta e 300 na conta)", p1r.corpo.data?.origens?.length === 2 &&
      p1r.corpo.data.origens.some((o: Dado) => o.establishment_id === loja.id && o.amount === 200) &&
      p1r.corpo.data.origens.some((o: Dado) => o.bank_account_id === B1 && o.amount === 300), j(p1r.corpo.data?.origens));
    const p1o = await pagar({
      entry_ids: [T1, T2], operation_key: kp, cash_register_id: reg,
      origens: [{ from: { bank_account_id: B1 }, amount: 300 }, { from: { establishment_id: loja.id }, amount: 200 }],
    });
    check("as origens em outra ordem repetem (mesma liquidação)", p1o.status === 201 && p1o.corpo.data?.settlement_id === p1.corpo.data?.settlement_id, `${p1o.status} ${j(p1o.corpo)}`);
    const p1v = await pagar({
      entry_ids: [T1, T2], operation_key: kp, cash_register_id: reg,
      origens: [{ from: { establishment_id: loja.id }, amount: 100 }, { from: { bank_account_id: B1 }, amount: 400 }],
    });
    check("a mesma chave com os valores das origens trocados: 409 CONFLICT", erroDe(p1v, 409, "operation_key", "CONFLICT"), `${p1v.status} ${j(p1v.corpo)}`);
    const p1d = await pagar({ entry_ids: [T1, T2], operation_key: kp, origens: [{ from: { bank_account_id: B2 }, amount: 500 }] });
    check("a mesma chave com outra origem: 409 CONFLICT", erroDe(p1d, 409, "operation_key", "CONFLICT"), `${p1d.status} ${j(p1d.corpo)}`);
    const p1f = await pagar({ entry_ids: [T1, T2], operation_key: kp, from: { bank_account_id: B1 } });
    check("a mesma chave com `from` único (o gravado tem duas origens): 409 CONFLICT", erroDe(p1f, 409, "operation_key", "CONFLICT"), `${p1f.status} ${j(p1f.corpo)}`);
    const eP = await estornarLiq(String(p1.corpo.data?.settlement_id), { operation_key: chave("e"), reason: "Pagamento duplicado" });
    check("estornar a liquidação devolve a gaveta e a conta, e reabre as duas contas", eP.status === 201 && (await saldoDoCaixa(db, reg)) === gP && (await saldoConta(B1)) === bP &&
      (await status(T1)) === "pending" && (await status(T2)) === "pending", `${eP.status} ${j(eP.corpo)}`);

    const T3 = await titulo(500, `M143 T3 ${stamp}`);
    const soma = await pagar({
      entry_ids: [T3], cash_register_id: reg,
      origens: [{ from: { establishment_id: loja.id }, amount: 100 }, { from: { bank_account_id: B1 }, amount: 300 }],
    });
    check("origens que somam 400 para uma conta de 500: 422 TOTAL_MISMATCH no campo origens", erroDe(soma, 422, "origens", "TOTAL_MISMATCH"), `${soma.status} ${j(soma.corpo)}`);
    const T4 = await titulo(6000, `M143 T4 ${stamp}`);
    const semGaveta = await pagar({
      entry_ids: [T4], cash_register_id: reg,
      origens: [{ from: { establishment_id: loja.id }, amount: 5000 }, { from: { bank_account_id: B1 }, amount: 1000 }],
    });
    check("5.000 da gaveta sem saldo: 409 INSUFFICIENT_CASH no campo origens, nada gravado", erroDe(semGaveta, 409, "origens", "INSUFFICIENT_CASH") && (await pagoPrincipal(T4)) === 0 && (await saldoConta(B1)) === bP, `${semGaveta.status} ${j(semGaveta.corpo)}`);
    const T5 = await titulo(9000, `M143 T5 ${stamp}`);
    const conf = { entry_ids: [T5], origens: [{ from: { bank_account_id: B1 }, amount: 4000 }, { from: { bank_account_id: B2 }, amount: 5000 }] };
    const empPag = await pagar(conf);
    check("uma origem de outra empresa: recusa EMPRESAS_DIFERENTES no campo origens", erroDe(empPag, 409, "origens", "EMPRESAS_DIFERENTES") || erroDe(empPag, 422, "origens"), `${empPag.status} ${j(empPag.corpo)}`);
    const T6 = await titulo(9000, `M143 T6 ${stamp}`);
    const sem = await pagar({ entry_ids: [T6], origens: [{ from: { bank_account_id: B1 }, amount: 9000 }] });
    check("a conta que ficaria negativa pede confirmação: 409 SALDO_NEGATIVO_CONFIRMAR no campo origens", erroDe(sem, 409, "origens", "SALDO_NEGATIVO_CONFIRMAR") && (await pagoPrincipal(T6)) === 0, `${sem.status} ${j(sem.corpo)}`);
    const com = await pagar({ entry_ids: [T6], confirmar_saldo_negativo: true, origens: [{ from: { bank_account_id: B1 }, amount: 9000 }] });
    check("reenviar com confirmar_saldo_negativo paga e a conta fica negativa", com.status === 201 && (await saldoConta(B1)) === bP - 900000 && (await saldoConta(B1)) < 0, `${com.status} ${j(com.corpo)}`);
    const antigoPagar = await pagar({ entry_ids: [T3], from: { bank_account_id: B1 }, confirmar_saldo_negativo: true });
    check("o formato antigo (from, sem origens) segue valendo", antigoPagar.status === 201 && (await status(T3)) === "paid", `${antigoPagar.status} ${j(antigoPagar.corpo)}`);

    // ------------------------------------------------------------------ Seção 7
    console.log("\nSeção 7: lote de pagar (vários fornecedores numa liquidação)");
    const T7 = await titulo(100, `M143 T7 ${stamp}`);
    const T8 = await titulo(150, `M143 T8 ${stamp}`);
    const lp = await lote({ kind: "pagar", entry_ids: [T7, T8], from: { bank_account_id: B1 }, confirmar_saldo_negativo: true, operation_key: chave("lp") });
    check("o lote de pagar: 201 numa liquidação só, com as duas contas quitadas", lp.status === 201 && lp.corpo.data?.kind === "pagar" && !!lp.corpo.data?.settlement_id && lp.corpo.data?.total === 250 &&
      (await status(T7)) === "paid" && (await status(T8)) === "paid", `${lp.status} ${j(lp.corpo)}`);
    const lpe = await estornarLiq(String(lp.corpo.data?.settlement_id), { operation_key: chave("e"), reason: "Lote de pagar errado" });
    check("estornar essa liquidação reabre as duas contas", lpe.status === 201 && (await status(T7)) === "pending" && (await status(T8)) === "pending", `${lpe.status} ${j(lpe.corpo)}`);
    const semKind = await lote({ operation_key: chave("x") });
    check("sem `kind`: 422 de validação", semKind.status === 422, `${semKind.status} ${j(semKind.corpo)}`);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M143 (Módulo 39, Empório): vários meios e lote passaram." : `\n❌ M143 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
