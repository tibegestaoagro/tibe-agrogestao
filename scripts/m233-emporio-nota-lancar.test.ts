import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M233: Módulo 39 (Empório), Onda B2: lançar a nota recebida e voltar a nota lançada.
 * Roda: `npm run test:m233` (precisa do `openssl` e do Redis local).
 *
 * 1 mercadoria a prazo; 2 despesa à vista da conta (sem saldo, depois com a confirmação); 3 nota mista com 3 duplicatas;
 * 4 bonificação; 5 o vínculo na segunda nota; 6 recusas; 7 dois lançamentos ao mesmo tempo; 8 papéis e isolamento;
 * 9 mista à vista da conta; 10 voltar a nota lançada.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M233: Módulo 39 (Empório), Onda B2: lançar a nota recebida e voltar a nota lançada\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223355");
const OUTRA = cnpjDeTeste("99887755");
const DEST = cnpjDeTeste("55667799");
const DEST2 = cnpjDeTeste("55667711");
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const E = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const notas = await import("@/lib/actions/emporio-notas");
  const compras = await import("@/lib/actions/emporio-compras");
  const despesas = await import("@/lib/actions/emporio-despesas");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M233 ${rotulo} ${stamp}`, document: `M233${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      return { t, db };
    };
    const mkUser = async (tenantId: string, nome: string, emporioRole?: string, role: "OWNER" | "OPERADOR" = "OPERADOR") => {
      const u = await prisma.user.create({
        data: { tenant_id: tenantId, name: `M233 ${nome}`, email: `m233-${nome}-${stamp}@teste.local`, password_hash: "sem-senha", role, ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}) },
      });
      usuarios.push(u.id);
      return { id: u.id as string, role: u.role as Dado };
    };

    const { t, db } = await mkTenant("a");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M233", document: DEST } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa dois M233", document: DEST2 } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M233", company_id: empresa.id } });
    const lojaDeOutra = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja da outra M233", company_id: empresa2.id } });
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta M233", bank: "Banco M233" } });
    const ator = await mkUser(t.id, "dono", undefined, "OWNER");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedor.id, establishment_id: loja.id } });
    await resetLoginRateLimit("emporio-nfe", ator.id);
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M233" } });
    const mkProduto = async (nome: string) => {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      return r.data.id as string;
    };
    const pA = await mkProduto("Produto A M233");
    const pB = await mkProduto("Produto B M233");
    const pC = await mkProduto("Produto C M233");

    let seq = 4000;
    const importar = async (itens: ItemDeTeste[], extra: { duplicatas?: { numero: string; vencimento: string; valor: number }[] } = {}) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M233 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens,
        ...extra,
        assinar: assinarCom(pki.emitente),
      }).xml;
      const r = (await notas.importarNotaAction(db, ator, { file_name: `n${numero}.xml`, content: xml })) as Dado;
      if (!r.ok) throw new Error(`importar ${numero}: ${j(r)}`);
      return r.data as Dado;
    };
    type Spec = [number, "mercadoria" | "despesa" | "bonificacao", string?];
    const its = (...specs: Spec[]) =>
      specs.map(([item_number, destination, produto]) => ({ item_number, destination, ...(produto ? { emporio_product_id: produto } : {}) }));
    const prazo = (...parcelas: [string, number][]) => ({ kind: "parcelas" as const, installments: parcelas.map(([d, amount]) => ({ due_date: dia(d), amount })) });
    const lancar = async (nota: Dado, over: Dado = {}) =>
      (await notas.lancarNotaAction(db, ator, nota.id, { establishment_id: loja.id, purchased_at: hoje, received: true, items: [], ...over })) as Dado;
    const soma = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. nota só de mercadoria, a prazo pelas duplicatas");
    const n1 = await importar(
      [
        { codigo: "C-M1", cfop: "1102", valor: 10000, frete: 500, quantidade: "10.0000", valor_unitario: "10.00" },
        { codigo: "C-M2", cfop: "1102", valor: 5000, quantidade: "5.0000", valor_unitario: "10.00" },
      ],
      { duplicatas: [{ numero: "001", vencimento: "2027-01-10", valor: 7750 }, { numero: "002", vencimento: "2027-02-10", valor: 7750 }] },
    );
    const l1 = await lancar(n1, { items: its([1, "mercadoria", pA], [2, "mercadoria", pB]), payment: prazo(["2027-01-10", 77.5], ["2027-02-10", 77.5]) });
    check("lançou", l1.ok === true, j(l1));
    const compra1 = l1.data?.launch?.purchase;
    check("nota Lançada, como compra, na loja escolhida", l1.data?.status === "lancada" && l1.data.launched_as === "compra" && l1.data.launch.establishment.id === loja.id, j(l1.data?.launch));
    check("a compra vale a nota (155,00) e chegou", compra1?.total === 155 && !!compra1.received_at && compra1.canceled_at === null, j(compra1));
    const itens1 = await P.emporioPurchaseItem.findMany({ where: { purchase_id: compra1?.id }, orderBy: { created_at: "asc" } });
    const porProduto = (id: string) => itens1.find((i: Dado) => i.emporio_product_id === id);
    check("o frete do item é o do XML (5,00 e 0,00) e o valor sem o frete", Number(porProduto(pA)?.freight_share) === 5 && Number(porProduto(pA)?.item_total) === 100 && Number(porProduto(pB)?.freight_share) === 0 && Number(porProduto(pB)?.item_total) === 50, j(itens1));
    check("custo unitário: (100 + 5) / 10 e 50 / 5", Number(porProduto(pA)?.unit_cost) === 10.5 && Number(porProduto(pB)?.unit_cost) === 10, j(itens1.map((i: Dado) => i.unit_cost)));
    const est1 = await P.stockMovement.findMany({ where: { purchase_id: compra1?.id } });
    check("o estoque entrou (a mercadoria chegou)", est1.length === 2 && est1.every((m: Dado) => m.movement_type === "compra" && m.canceled_at === null), String(est1.length));
    const e1 = l1.data?.launch?.entries ?? [];
    check("duas contas da compra, com os vencimentos das duplicatas", e1.length === 2 && e1.every((e: Dado) => e.amount === 77.5 && e.status === "pending") && e1[0].due_date.startsWith("2027-01-10") && e1[1].due_date.startsWith("2027-02-10"), j(e1));
    check("a ligação guarda as duas contas", (await P.emporioReceivedInvoiceEntry.count({ where: { invoice_id: n1.id } })) === 2);
    const i1 = l1.data?.items?.find((i: Dado) => i.item_number === 1);
    check("o item lançado traz o que ficou gravado e nenhuma sugestão", i1?.chosen?.destination === "mercadoria" && i1.chosen.product?.id === pA && i1.suggestion === null, j(i1?.chosen));
    const lista = (await notas.listarNotasAction(db, ator, { status: "lancada" })) as Dado;
    check("a lista traz launched_as", lista.data?.linhas?.find((x: Dado) => x.id === n1.id)?.launched_as === "compra", j(lista.data?.linhas?.map((x: Dado) => x.launched_as)));
    check("o histórico guarda nota.lancar", !!(await P.emporioAuditLog.findFirst({ where: { action: "nota.lancar", target_id: n1.id } })));

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. nota só de despesa, à vista da conta bancária");
    const n2 = await importar([{ codigo: "C-D1", cfop: "1653", valor: 8000 }]);
    const base2 = { items: its([1, "despesa"]), cost_center_id: centro, payment: { kind: "a_vista" as const, paid_from: { bank_account_id: conta.id } } };
    const l2a = await lancar(n2, base2);
    check("conta sem saldo: SALDO_NEGATIVO_CONFIRMAR, no campo da origem", l2a.ok === false && l2a.code === "SALDO_NEGATIVO_CONFIRMAR" && l2a.field === "paid_from", j(l2a));
    check("e nada foi gravado (a nota continua pendente)", (await P.emporioReceivedInvoice.findFirst({ where: { id: n2.id } })).status === "pendente" && (await P.emporioReceivedInvoiceEntry.count({ where: { invoice_id: n2.id } })) === 0);
    const l2 = await lancar(n2, { ...base2, confirmar_saldo_negativo: true });
    check("o reenvio com a confirmação grava", l2.ok === true, j(l2));
    const c2 = l2.data?.launch?.entries ?? [];
    check("uma conta paga, com a descrição \"NF <n>\" e sem compra", c2.length === 1 && c2[0].status === "paid" && c2[0].amount === 80 && c2[0].description === `NF ${n2.number}` && l2.data.launch.purchase === null && l2.data.launched_as === "despesa", j(l2.data?.launch));
    const fe2 = await P.financialEntry.findFirst({ where: { id: c2[0]?.id } });
    check("a conta tem a folha escolhida e o fornecedor da nota", fe2?.emporio_cost_center_id === centro && fe2.emporio_supplier_id === n2.supplier.id, j([fe2?.emporio_cost_center_id, fe2?.emporio_supplier_id]));
    check("o dinheiro saiu da conta", (await P.cashMovement.count({ where: { bank_account_id: conta.id } })) === 1);

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. nota mista com 3 duplicatas");
    const n3 = await importar(
      [{ codigo: "C-M3", cfop: "1102", valor: 60000 }, { codigo: "C-D3", cfop: "1653", valor: 40000 }],
      { duplicatas: [{ numero: "1", vencimento: "2027-03-10", valor: 33333 }, { numero: "2", vencimento: "2027-04-10", valor: 33333 }, { numero: "3", vencimento: "2027-05-10", valor: 33334 }] },
    );
    const l3 = await lancar(n3, { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: prazo(["2027-03-10", 333.33], ["2027-04-10", 333.33], ["2027-05-10", 333.34]) });
    check("lançou como compra e despesa", l3.ok === true && l3.data.launched_as === "compra_e_despesa", j(l3));
    const e3 = l3.data?.launch?.entries ?? [];
    const deDespesa = e3.filter((e: Dado) => String(e.description).startsWith("NF "));
    const deCompra = e3.filter((e: Dado) => !String(e.description).startsWith("NF "));
    check("3 contas da compra e 3 da despesa", deCompra.length === 3 && deDespesa.length === 3, `${deCompra.length}/${deDespesa.length}`);
    check("a compra soma 600,00 e a despesa 400,00", soma(deCompra.map((e: Dado) => e.amount)) === 600 && soma(deDespesa.map((e: Dado) => e.amount)) === 400, j(e3.map((e: Dado) => e.amount)));
    const porVenc = (v: string) => soma(e3.filter((e: Dado) => String(e.due_date).startsWith(v)).map((e: Dado) => e.amount));
    check("a soma da compra e da despesa fecha cada duplicata", porVenc("2027-03-10") === 333.33 && porVenc("2027-04-10") === 333.33 && porVenc("2027-05-10") === 333.34, j([porVenc("2027-03-10"), porVenc("2027-04-10"), porVenc("2027-05-10")]));
    check("a descrição da despesa traz a parcela", deDespesa.some((e: Dado) => e.description === `NF ${n3.number}, parcela 2 de 3`), j(deDespesa.map((e: Dado) => e.description)));
    check("a compra tem a forma parcelada", (await P.emporioPurchase.findFirst({ where: { id: l3.data?.launch?.purchase?.id } })).payment_kind === "parcelada");

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. bonificação");
    const n4 = await importar([
      { codigo: "C-M4", cfop: "1102", valor: 10000 },
      { codigo: "C-B4", cfop: "2910", valor: 2000, quantidade: "4.0000", valor_unitario: "5.00", indTot: "0" },
    ]);
    const l4 = await lancar(n4, { items: its([1, "mercadoria", pA], [2, "bonificacao", pC]), payment: prazo(["2027-06-10", 100]) });
    check("lançou, e a bonificação conta como compra", l4.ok === true && l4.data.launched_as === "compra" && l4.data.launch.purchase.total === 100, j(l4));
    const est4 = await P.stockMovement.findFirst({ where: { purchase_id: l4.data?.launch?.purchase?.id, product_id: (await P.emporioProduct.findFirst({ where: { id: pC } })).product_id } });
    check("a bonificação entrou no estoque com custo zero", Number(est4?.quantity) === 4 && Number(est4.unit_cost) === 0, j(est4));
    check("e fora do dinheiro: uma conta de 100,00", l4.data?.launch?.entries?.length === 1 && l4.data.launch.entries[0].amount === 100);
    const n4b = await importar([{ codigo: "C-B4b", cfop: "2910", valor: 2000 }]);
    const l4b = await lancar(n4b, { items: its([1, "bonificacao", pC]) });
    check("nota só de bonificação lança sem pagamento, sem conta", l4b.ok === true && l4b.data.launch.entries.length === 0 && l4b.data.launch.purchase.total === 0, j(l4b));
    const n4c = await importar([{ codigo: "C-B4c", cfop: "2910", valor: 2000 }]);
    const l4c = await lancar(n4c, { items: its([1, "bonificacao", pC]), payment: prazo(["2027-06-10", 20]) });
    check("pagamento onde não há o que pagar é recusado, no campo payment", l4c.ok === false && l4c.field === "payment", j(l4c));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. a segunda nota do mesmo fornecedor vem com o vínculo");
    const n5 = await importar([{ codigo: "C-M1", cfop: "5102", valor: 1000 }, { codigo: "C-D1", cfop: "5102", valor: 1000 }]);
    const lida5 = (await notas.lerNotaAction(db, ator, n5.id)) as Dado;
    const s1 = lida5.data?.items?.[0]?.suggestion;
    const s2 = lida5.data?.items?.[1]?.suggestion;
    check("o item de mercadoria vem ligado ao produto", s1?.source === "vinculo" && s1.destination === "mercadoria" && s1.emporio_product_id === pA, j(s1));
    check("o item de despesa vem com a folha", s2?.source === "vinculo" && s2.destination === "despesa" && s2.cost_center_id === centro, j(s2));
    await P.emporioReceivedInvoice.update({ where: { id: n5.id }, data: { status: "descartada", discard_reason: "teste" } });

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. recusas");
    const n6 = await importar([{ codigo: "C-M6", cfop: "1102", valor: 10000 }, { codigo: "C-D6", cfop: "1653", valor: 5000 }]);
    const ok6 = { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: prazo(["2027-07-10", 150]) };
    const r1 = await lancar(n6, { ...ok6, payment: prazo(["2027-07-10", 100]) });
    check("parcelas que não fecham: campo installments, com os dois valores", r1.ok === false && r1.field === "installments" && r1.message.includes("100,00") && r1.message.includes("150,00"), j(r1));
    const r2 = await lancar(n6, { ...ok6, items: its([1, "mercadoria"], [2, "despesa"]) });
    check("item sem produto: campo items", r2.ok === false && r2.field === "items" && r2.message.startsWith("Ligue o item 1 ("), j(r2));
    const r3 = await lancar(n6, { ...ok6, cost_center_id: null });
    check("despesa sem folha: campo cost_center_id", r3.ok === false && r3.field === "cost_center_id" && r3.message === "Escolha o centro de custo da despesa.", j(r3));
    const r4 = await lancar(n6, { ...ok6, establishment_id: lojaDeOutra.id });
    check("loja de outra empresa: campo establishment_id", r4.ok === false && r4.field === "establishment_id" && r4.message === "Esta loja não é da empresa da nota.", j(r4));
    const r5 = await lancar(n6, { ...ok6, items: its([1, "mercadoria", pA]) });
    check("item que falta na lista: campo items", r5.ok === false && r5.field === "items", j(r5));
    const r6 = await lancar(n6, { ...ok6, payment: undefined });
    check("sem pagamento onde há o que pagar: campo payment", r6.ok === false && r6.field === "payment", j(r6));
    check("nenhuma recusa gravou nada", (await P.emporioReceivedInvoice.findFirst({ where: { id: n6.id } })).status === "pendente");
    const r7 = await lancar(n1, { items: its([1, "mercadoria", pA], [2, "mercadoria", pB]), payment: prazo(["2027-01-10", 155]) });
    check("nota já lançada: NFE_SITUACAO com a frase fixa", r7.ok === false && r7.code === "NFE_SITUACAO" && r7.message === "Só uma nota pendente pode ser lançada.", j(r7));
    const n7 = await importar([{ codigo: "C-Q7", cfop: "1102", valor: 1500, quantidade: "1.5000", valor_unitario: "10.00" }]);
    const r8 = await lancar(n7, { items: its([1, "mercadoria", pA]), payment: prazo(["2027-07-10", 15]) });
    check("quantidade que não fecha na unidade: campo items, com a frase", r8.ok === false && r8.field === "items" && r8.message.includes("só aceita quantidade inteira") && r8.message.startsWith("O item 1 dá 1,5 na unidade-base"), j(r8));
    const n8 = await importar([{ codigo: "C-B8", cfop: "2910", valor: 2000 }]);
    await P.emporioReceivedInvoice.update({ where: { id: n8.id }, data: { total_invoice: 20.05 } });
    const r9 = await lancar(n8, { items: its([1, "bonificacao", pC]) });
    check("tudo bonificação com diferença a pagar: campo items", r9.ok === false && r9.field === "items" && r9.message.includes("todos os itens estão como bonificação") && r9.message.includes("0,05"), j(r9));
    const n9 = await importar([{ codigo: "C-M9", cfop: "1102", valor: 10 }, { codigo: "C-B9", cfop: "2910", valor: 500 }]);
    await P.emporioReceivedInvoice.update({ where: { id: n9.id }, data: { total_invoice: 0.5 } });
    const r10 = await lancar(n9, { items: its([1, "mercadoria", pA], [2, "bonificacao", pC]), payment: prazo(["2027-07-10", 0.5]) });
    check("valor negativo: campo items, com o número do item", r10.ok === false && r10.field === "items" && r10.message.startsWith("Os valores desta nota não fecham com o total: o item 1 ficaria com valor negativo."), j(r10));
    const nF = await importar([{ codigo: "C-F9", cfop: "1102", valor: 500, frete: 1000 }]);
    await P.emporioReceivedInvoice.update({ where: { id: nF.id }, data: { total_invoice: 5 } });
    const rF = await lancar(nF, { items: its([1, "mercadoria", pA]), payment: prazo(["2027-07-10", 5]) });
    check(
      "valor positivo mas menor que o frete: a recusa da nota, campo items, com o número do item",
      rF.ok === false && rF.field === "items" && rF.message === "Os valores desta nota não fecham com o total: o item 1 ficaria com valor negativo. Confira a nota com o fornecedor.",
      j(rF),
    );
    check(
      "e nada foi gravado",
      (await P.emporioReceivedInvoice.findFirst({ where: { id: nF.id } })).status === "pendente" &&
        (await P.emporioPurchase.count({ where: { operation_key: { startsWith: `nota-${nF.id}-` } } })) === 0 &&
        (await P.emporioReceivedInvoiceEntry.count({ where: { invoice_id: nF.id } })) === 0,
    );
    const n10 = await importar([{ codigo: "C-M10", cfop: "1102", valor: 10000 }]);
    const r11 = await lancar(n10, { items: its([1, "mercadoria", pA]), payment: { kind: "a_vista", paid_from: { establishment_id: loja.id } } });
    check("à vista da gaveta sem turno aberto: CASH_CLOSED, a regra de hoje (campo cash_register_id)", r11.ok === false && r11.code === "CASH_CLOSED" && r11.field === "cash_register_id", j(r11));
    check("e nada foi gravado", (await P.emporioReceivedInvoice.findFirst({ where: { id: n10.id } })).status === "pendente" && (await P.emporioPurchase.count({ where: { operation_key: { startsWith: `nota-${n10.id}-` } } })) === 0 && (await P.emporioReceivedInvoiceEntry.count({ where: { invoice_id: n10.id } })) === 0);
    const r12 = await lancar(n6, { ...ok6, cost_center_id: "folha-que-nao-existe" });
    check("folha que não existe: campo cost_center_id", r12.ok === false && r12.field === "cost_center_id" && r12.code === "VALIDATION_ERROR", j(r12));
    // O pai nasce aqui, com um filho: o teste não depende do plano de contas que o tenant ganhou.
    const pai = await P.emporioCostCenter.create({ data: { tenant_id: t.id, code: 9001, name: "Pai M233", sort_order: 0, type: "despesa" } });
    await P.emporioCostCenter.create({ data: { tenant_id: t.id, code: 9002, name: "Filho M233", sort_order: 0, type: "despesa", parent_id: pai.id } });
    const r13 = await lancar(n6, { ...ok6, cost_center_id: pai.id });
    check("centro com subcentros (não é folha): campo cost_center_id", r13.ok === false && r13.field === "cost_center_id" && r13.code === "NOT_A_LEAF", j(r13));
    const nZero = await importar([{ codigo: "C-MZ", cfop: "1102", valor: 10000 }, { codigo: "C-DZ", cfop: "1653", valor: 0 }]);
    const rZero = await lancar(nZero, { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: "folha-que-nao-existe", payment: prazo(["2027-07-10", 100]) });
    check("despesa que dá zero com folha que não existe: campo cost_center_id (a folha vale sem conta)", rZero.ok === false && rZero.field === "cost_center_id" && rZero.code === "VALIDATION_ERROR", j(rZero));
    check("e a nota segue pendente", (await P.emporioReceivedInvoice.findFirst({ where: { id: nZero.id } })).status === "pendente");
    await P.emporioSupplier.update({ where: { id: n6.supplier.id }, data: { kind: "propriedade" } });
    const r14 = await lancar(n6, ok6);
    await P.emporioSupplier.update({ where: { id: n6.supplier.id }, data: { kind: "externo" } });
    check("fornecedor que é propriedade do Dono: campo items", r14.ok === false && r14.field === "items" && r14.message === "Esta nota é de uma propriedade do Dono: lance pela tela de Compras.", j(r14));

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. dois lançamentos ao mesmo tempo");
    const n11 = await importar([{ codigo: "C-M11", cfop: "1102", valor: 10000 }]);
    const par = await Promise.all([0, 1].map(() => lancar(n11, { items: its([1, "mercadoria", pA]), payment: prazo(["2027-08-10", 100]) })));
    check("um só passa", par.filter((r) => r.ok).length === 1, j(par.map((r) => r.ok || r.code)));
    check("uma compra só", (await P.emporioPurchase.count({ where: { operation_key: { startsWith: `nota-${n11.id}-` } } })) === 1);
    check("o outro leva a recusa da situação", par.some((r) => !r.ok && r.code === "NFE_SITUACAO"), j(par.map((r) => r.ok || r.code)));

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. papéis e isolamento");
    const n12 = await importar([{ codigo: "C-M12", cfop: "1102", valor: 10000 }]);
    const corpo12 = { items: its([1, "mercadoria", pA]), payment: prazo(["2027-09-10", 100]) };
    for (const [rotulo, quem] of [["Gestor da loja", gestor], ["Vendedor", vendedor]] as const) {
      const r = (await notas.lancarNotaAction(db, quem, n12.id, { establishment_id: loja.id, purchased_at: hoje, received: true, ...corpo12 })) as Dado;
      check(`${rotulo} recebe 403`, r.ok === false && r.status === 403, j(r));
    }
    const outro = await mkTenant("b");
    const donoB = await mkUser(outro.t.id, "donob", undefined, "OWNER");
    const rB = (await notas.lancarNotaAction(outro.db, donoB, n12.id, { establishment_id: loja.id, purchased_at: hoje, received: true, ...corpo12 })) as Dado;
    check("outro tenant não lança a nota (404)", rB.ok === false && rB.status === 404, j(rB));
    const lB = (await notas.lerNotaAction(outro.db, donoB, n12.id)) as Dado;
    check("nem lê (404)", lB.ok === false && lB.status === 404);
    check("e a nota segue pendente", (await P.emporioReceivedInvoice.findFirst({ where: { id: n12.id } })).status === "pendente");

    // 9 -------------------------------------------------------------------------------------------------------
    console.log("\n9. nota mista à vista da conta: a compra e a despesa saem da mesma origem");
    const n13 = await importar([{ codigo: "C-M13", cfop: "1102", valor: 6000 }, { codigo: "C-D13", cfop: "1653", valor: 4000 }]);
    const base13 = { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: { kind: "a_vista" as const, paid_from: { bank_account_id: conta.id } } };
    const antes = await P.cashMovement.count({ where: { bank_account_id: conta.id } });
    const l13a = await lancar(n13, base13);
    check("sem a confirmação: SALDO_NEGATIVO_CONFIRMAR e nada gravado", l13a.ok === false && l13a.code === "SALDO_NEGATIVO_CONFIRMAR" && (await P.cashMovement.count({ where: { bank_account_id: conta.id } })) === antes, j(l13a));
    const l13 = await lancar(n13, { ...base13, confirmar_saldo_negativo: true });
    check("com a confirmação grava as duas contas pagas", l13.ok === true && l13.data.launch.entries.length === 2 && l13.data.launch.entries.every((e: Dado) => e.status === "paid"), j(l13));
    check("duas saídas na mesma conta (60,00 e 40,00)", (await P.cashMovement.count({ where: { bank_account_id: conta.id } })) === antes + 2);

    // 11 ------------------------------------------------------------------------------------------------------
    console.log("\n11. saldo da conta e da gaveta (a compra e a despesa saem da mesma origem)");
    const conta60 = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta 60 M233", bank: "Banco M233" } });
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: conta60.id, direction: "entrada", amount: 60, origin: "implantacao", occurred_at: new Date(Date.now() - DIA), created_by_user_id: ator.id },
    });
    const gravado = async (nota: Dado) => ({
      pendente: (await P.emporioReceivedInvoice.findFirst({ where: { id: nota.id } })).status === "pendente",
      compras: await P.emporioPurchase.count({ where: { operation_key: { startsWith: `nota-${nota.id}-` } } }),
      ligacoes: await P.emporioReceivedInvoiceEntry.count({ where: { invoice_id: nota.id } }),
    });
    const lancamentosDoTenant = () => P.financialEntry.count({ where: { tenant_id: t.id } });
    const n14 = await importar([{ codigo: "C-M14", cfop: "1102", valor: 6000 }, { codigo: "C-D14", cfop: "1653", valor: 4000 }]);
    const base14 = { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: { kind: "a_vista" as const, paid_from: { bank_account_id: conta60.id } } };
    const mov60 = () => P.cashMovement.count({ where: { bank_account_id: conta60.id } });
    const lancAntes = await lancamentosDoTenant();
    const l14a = await lancar(n14, base14);
    const g14 = await gravado(n14);
    check("saldo 60 cobre a compra (60) mas não as duas partes (100): SALDO_NEGATIVO_CONFIRMAR em paid_from", l14a.ok === false && l14a.code === "SALDO_NEGATIVO_CONFIRMAR" && l14a.field === "paid_from", j(l14a));
    check("nota pendente, nenhuma compra, nenhuma conta, nenhum movimento novo", g14.pendente && g14.compras === 0 && g14.ligacoes === 0 && (await lancamentosDoTenant()) === lancAntes && (await mov60()) === 1, j(g14));
    const l14 = await lancar(n14, { ...base14, confirmar_saldo_negativo: true });
    check("o reenvio com a confirmação grava as duas saídas", l14.ok === true && (await mov60()) === 3 && l14.data.launch.entries.every((e: Dado) => e.status === "paid"), j(l14.ok === true ? l14.data.launch.entries : l14));

    const caixa = await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const n15 = await importar([{ codigo: "C-M15", cfop: "1102", valor: 6000 }, { codigo: "C-D15", cfop: "1653", valor: 4000 }]);
    const base15 = { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: { kind: "a_vista" as const, paid_from: { establishment_id: loja.id } } };
    await prisma.cashSession.create({
      data: {
        tenant_id: t.id, establishment_id: loja.id, cash_register_id: caixa.id, open_register_id: caixa.id, operation_key: `m233-turno-${stamp}`,
        opened_by_user_id: ator.id, opened_at: new Date(), opening_expected: 0, opening_counted: 0,
      },
    });
    const sessao = await P.cashSession.findFirst({ where: { cash_register_id: caixa.id } });
    await prisma.cashMovement.create({
      data: {
        tenant_id: t.id, establishment_id: loja.id, cash_register_id: caixa.id, cash_session_id: sessao.id, direction: "entrada", amount: 130,
        origin: "implantacao", occurred_at: new Date(Date.now() - 1000), created_by_user_id: ator.id,
      },
    });
    const saldoGaveta = async () => {
      const ms = await P.cashMovement.findMany({ where: { cash_register_id: caixa.id } });
      return Math.round(ms.reduce((s: number, m: Dado) => s + (m.direction === "entrada" ? 1 : -1) * Number(m.amount), 0) * 100) / 100;
    };
    const lancAntesG = await lancamentosDoTenant();
    const l15a = await lancar(n15, { ...base15, items: its([1, "mercadoria", pA], [2, "despesa"]), payment: { kind: "a_vista", paid_from: { establishment_id: loja.id } } });
    check("gaveta com turno aberto e saldo 130: grava a compra (60) e a despesa (40) saindo da gaveta", l15a.ok === true && l15a.data.launch.entries.length === 2 && l15a.data.launch.entries.every((e: Dado) => e.status === "paid"), j(l15a));
    const saidas = await P.cashMovement.findMany({ where: { cash_register_id: caixa.id, direction: "saida" } });
    check("as duas saídas estão no caixa e no turno", saidas.length === 2 && saidas.every((m: Dado) => m.cash_session_id === sessao.id && m.establishment_id === loja.id) && soma(saidas.map((m: Dado) => Number(m.amount))) === 100, j(saidas.map((m: Dado) => [m.amount, m.origin])));
    check("o saldo da gaveta caiu para 30,00", (await saldoGaveta()) === 30, String(await saldoGaveta()));
    check("e foram 2 contas novas", (await lancamentosDoTenant()) === lancAntesG + 2);

    const n16 = await importar([{ codigo: "C-M16", cfop: "1102", valor: 4000 }]);
    const l16 = await lancar(n16, { items: its([1, "mercadoria", pA]), payment: { kind: "a_vista", paid_from: { establishment_id: loja.id } } });
    const g16 = await gravado(n16);
    check("gaveta com 30,00 e compra de 40,00: INSUFFICIENT_CASH em paid_from", l16.ok === false && l16.code === "INSUFFICIENT_CASH" && l16.field === "paid_from", j(l16));
    check("e nada foi gravado", g16.pendente && g16.compras === 0 && g16.ligacoes === 0 && (await saldoGaveta()) === 30);
    const n17 = await importar([{ codigo: "C-M17", cfop: "1102", valor: 2000 }, { codigo: "C-D17", cfop: "1653", valor: 2000 }]);
    const l17 = await lancar(n17, { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: { kind: "a_vista", paid_from: { establishment_id: loja.id } } });
    const g17 = await gravado(n17);
    check("gaveta com 30,00 cobre a compra (20) mas não a despesa (20): recusa e a compra é desfeita", l17.ok === false && g17.pendente && g17.compras === 0 && g17.ligacoes === 0 && (await saldoGaveta()) === 30, j(l17));

    // 12 ------------------------------------------------------------------------------------------------------
    console.log("\n12. o handler da rota");
    const bcrypt = (await import("bcryptjs")).default;
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const { withBearer } = await import("./_escopo-de-requisicao");
    const rotaDono = await prisma.user.create({
      data: { tenant_id: t.id, name: "M233 rota", email: `m233-rota-${stamp}@teste.local`, password_hash: await bcrypt.hash("Senha-m233-teste", 4), role: "OWNER" },
    });
    usuarios.push(rotaDono.id);
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: rotaDono.email, password: "Senha-m233-teste" }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const rota = await import("@/app/api/v1/emporio/received-invoices/[id]/launch/route");
    const n18 = await importar([{ codigo: "C-M18", cfop: "1102", valor: 1000 }]);
    const chamar = async (corpo: unknown) => {
      const req = new Request(`http://localhost/api/v1/emporio/received-invoices/${n18.id}/launch`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo),
      });
      const res = await withBearer(tok, (): Promise<Response> => rota.POST(req, { params: Promise.resolve({ id: n18.id }) }));
      return { status: res.status, corpo: (await res.json()) as Dado };
    };
    const corpoBom = { establishment_id: loja.id, purchased_at: "2026-12-14", received: true, items: [{ item_number: 1, destination: "mercadoria", emporio_product_id: pA }], payment: { kind: "parcelas", installments: [{ due_date: "2027-01-10", amount: 10 }] } };
    const z1 = await chamar({ ...corpoBom, purchased_at: "14/12/2026" });
    check("data em formato errado: 422, em português, campo purchased_at", z1.status === 422 && z1.corpo.error.field === "purchased_at" && z1.corpo.error.message === "Informe uma data válida.", j(z1));
    const z2 = await chamar({ ...corpoBom, payment: { kind: "cartao" } });
    check("payment.kind inválido: 422, em português, campo payment.kind", z2.status === 422 && z2.corpo.error.field === "payment.kind" && /à vista ou em parcelas/.test(z2.corpo.error.message), j(z2));
    const z3 = await chamar({ ...corpoBom, items: [{ item_number: 1, destination: "outro" }] });
    check("destino inválido: 422 com a frase em português", z3.status === 422 && z3.corpo.error.message === "Escolha o destino do item.", j(z3));
    check("nenhuma recusa lançou a nota", (await gravado(n18)).pendente);
    const z4 = await chamar(corpoBom);
    check("o corpo certo lança (200)", z4.status === 200 && z4.corpo.data.status === "lancada" && z4.corpo.data.launched_as === "compra", j(z4).slice(0, 300));

    // 10 ------------------------------------------------------------------------------------------------------
    console.log("\n10. voltar a nota lançada");
    const v1 = (await notas.voltarNotaParaPendenteAction(db, ator, n1.id)) as Dado;
    check("com a compra viva: NFE_GEROU_ATIVO com a frase fixa", v1.ok === false && v1.code === "NFE_GEROU_ATIVO" && v1.message === "Para voltar esta nota, cancele antes a compra e arquive as contas que ela gerou.", j(v1));
    check("e can_reopen é falso", ((await notas.lerNotaAction(db, ator, n1.id)) as Dado).data.launch.can_reopen === false);
    const c1 = (await compras.cancelarCompraAction(db, ator, compra1.id, { reason: "teste" })) as Dado;
    check("cancelar a compra", c1.ok === true, j(c1));
    check("agora can_reopen é verdadeiro", ((await notas.lerNotaAction(db, ator, n1.id)) as Dado).data.launch.can_reopen === true);
    const v2 = (await notas.voltarNotaParaPendenteAction(db, ator, n1.id)) as Dado;
    check("volta para pendente, sem ligação", v2.ok === true && v2.data.status === "pendente" && v2.data.launch === null && v2.data.launched_as === null, j(v2));
    const crua = await P.emporioReceivedInvoice.findFirst({ where: { id: n1.id }, include: { items: true } });
    check("sem compra, loja, quem lançou nem ligação", crua.purchase_id === null && crua.establishment_id === null && crua.launched_by_id === null && (await P.emporioReceivedInvoiceEntry.count({ where: { invoice_id: n1.id } })) === 0);
    check("os itens perdem o destino e a ligação", crua.items.every((i: Dado) => i.destination === null && i.emporio_product_id === null));
    check("o vínculo do fornecedor fica", (await P.emporioSupplierItemLink.count({ where: { supplier_id: n1.supplier.id, supplier_code: "C-M1" } })) === 1);
    const re = await lancar(n1, { items: its([1, "mercadoria", pA], [2, "mercadoria", pB]), payment: prazo(["2027-01-10", 77.5], ["2027-02-10", 77.5]) });
    check("lança de novo", re.ok === true && re.data.launch.purchase.id !== compra1.id, j(re));

    const v3 = (await notas.voltarNotaParaPendenteAction(db, ator, n3.id)) as Dado;
    check("nota mista: a compra viva recusa", v3.ok === false && v3.code === "NFE_GEROU_ATIVO");
    await compras.cancelarCompraAction(db, ator, l3.data.launch.purchase.id, { reason: "teste" });
    const v3b = (await notas.voltarNotaParaPendenteAction(db, ator, n3.id)) as Dado;
    check("compra cancelada mas conta da despesa ativa ainda recusa", v3b.ok === false && v3b.code === "NFE_GEROU_ATIVO", j(v3b));
    for (const e of deDespesa) {
      const c = (await despesas.cancelarContaAction(db, ator, { entry_id: e.id, reason: "teste" })) as Dado;
      if (!c.ok) check("cancelar a conta da despesa", false, j(c));
    }
    const v3c = (await notas.voltarNotaParaPendenteAction(db, ator, n3.id)) as Dado;
    check("com tudo cancelado, volta", v3c.ok === true && v3c.data.status === "pendente", j(v3c));
    const v0 = (await notas.voltarNotaParaPendenteAction(db, ator, n6.id)) as Dado;
    check("nota pendente não volta (NFE_SITUACAO)", v0.ok === false && v0.code === "NFE_SITUACAO");

    // 15 ------------------------------------------------------------------------------------------------------
    console.log("\nFech. despesa à vista com a data da compra em período fechado: a recusa vai para purchased_at");
    const M = await import("@/lib/emporio/mes");
    const atual = M.mesAtualEmBrasilia();
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const nFech = await importar([{ codigo: "C-D15", cfop: "1653", valor: 5000 }]);
    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empresa.id, month: mesPassado, kind: "financeiro", closed_at: new Date(), snapshot: {} } });
    const lFech = await lancar(nFech, {
      purchased_at: dia(`${mesPassado}-${String(ultimoDia).padStart(2, "0")}`),
      items: its([1, "despesa"]),
      cost_center_id: centro,
      payment: { kind: "a_vista" as const, paid_from: { bank_account_id: conta.id } },
      confirmar_saldo_negativo: true,
    });
    check("PERIODO_FECHADO embaixo de Data da compra (purchased_at)", lFech.ok === false && lFech.code === "PERIODO_FECHADO" && lFech.field === "purchased_at", j(lFech));
    check("e a nota segue pendente, sem conta", (await gravado(nFech)).pendente && (await gravado(nFech)).ligacoes === 0);

    // 16 ------------------------------------------------------------------------------------------------------
    console.log("\nArq. nota de fornecedor arquivado: a recusa diz o que fazer, antes de qualquer outra");
    const nArq = await importar([{ codigo: "C-M16", cfop: "1102", valor: 6000 }]);
    const ativo16 = ((await notas.lerNotaAction(db, ator, nArq.id)) as Dado).data?.supplier?.archived;
    await P.emporioSupplier.update({ where: { id: nArq.supplier.id }, data: { archived_at: new Date() } });
    const contagem16 = async () => ({
      compras: await P.emporioPurchase.count({ where: { tenant_id: t.id } }),
      contas: await P.financialEntry.count({ where: { tenant_id: t.id } }),
      estoque: await P.stockMovement.count({ where: { tenant_id: t.id } }),
      ligacoes: await P.emporioReceivedInvoiceEntry.count({ where: { tenant_id: t.id } }),
    });
    const antes16 = await contagem16();
    const lArq = await lancar(nArq, { items: its([1, "mercadoria", pA]), payment: prazo([hojeEmBrasilia(), 60]) });
    check(
      "422 FORNECEDOR_ARQUIVADO, sem field, com a frase exata",
      lArq.ok === false && lArq.code === "FORNECEDOR_ARQUIVADO" && lArq.status === 422 && lArq.field === undefined &&
        lArq.message === "O fornecedor Fornecedor Ficticio M233 Ltda está arquivado: desarquive em Fornecedores para lançar esta nota.",
      j(lArq),
    );
    const lSemLoja = (await notas.lancarNotaAction(db, ator, nArq.id, { items: [] } as Dado)) as Dado;
    check("vem antes das outras conferências (sem loja, a recusa é a do fornecedor)", lSemLoja.ok === false && lSemLoja.code === "FORNECEDOR_ARQUIVADO", j(lSemLoja));
    check("nenhuma compra, conta, movimento de estoque nem vínculo nasceu", j(await contagem16()) === j(antes16), j({ antes16, depois: await contagem16() }));
    const vArq = (await notas.lerNotaAction(db, ator, nArq.id)) as Dado;
    check("a view da nota traz supplier.archived true", vArq.ok === true && vArq.data.supplier.archived === true, j(vArq.data?.supplier));
    check("e antes de arquivar a view dizia archived false", ativo16 === false, j(ativo16));
  } finally {
    try {
      const { resetLoginRateLimit } = await import("@/lib/rate-limit");
      for (const u of usuarios) await resetLoginRateLimit("emporio-nfe", u);
    } catch {
      // Redis fora: o limite expira sozinho
    }
    for (const id of tenantIds) {
      try {
        // FKs NoAction: vínculos, ligações e notas antes de compra, conta e produto
        await prisma.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
        check("limpeza: o tenant apaga", (await prisma.emporioReceivedInvoice.count({ where: { tenant_id: id } })) === 0);
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 200));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M233 completo" : `\n❌ M233: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
