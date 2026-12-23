import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M261: Módulo 39 (Empório), Q554 a Q562: "Cancelar compra" e "Corrigir lançamento" desfazem também o pagamento feito
 * no próprio lançamento, e o Estornar vale para a compra paga no ato.
 * Roda: `npx tsx scripts/m261-emporio-desfazer-a-vista.test.ts` (openssl e Redis local).
 *
 * 1 compra da conta; 2 total ausente ou diferente; 3 gaveta; 4 entrada com parcelas; 5 datas; 6 Estornar solto;
 * 7 conferida com o banco e compra antiga; 8 máquina; 9 papéis e isolamento; 10 dois ao mesmo tempo; 11 a nota;
 * 12 as rotas.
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

console.log("↩️  M261: Módulo 39 (Empório), Q554 a Q562: corrigir e cancelar o que foi pago à vista\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223361");
const OUTRA = cnpjDeTeste("99887761");
const DEST = cnpjDeTeste("55667761");
const SENHA = "senha-de-teste-m261";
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
  const D = await import("@/lib/actions/emporio-notas-desfazer");
  const compras = await import("@/lib/actions/emporio-compras");
  const despesas = await import("@/lib/actions/emporio-despesas");
  const Maq = await import("@/lib/actions/emporio-maquinas-usadas");
  const V = await import("@/lib/actions/emporio-vendas");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const senhaHash = await bcrypt.hash(SENHA, 4);
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M261 ${rotulo} ${stamp}`, document: `M261${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
        data: { tenant_id: tenantId, name: `M261 ${nome}`, email: `m261-${nome}-${stamp}@teste.local`, password_hash: senhaHash, role, ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}) },
      });
      usuarios.push(u.id);
      return { id: u.id as string, role: u.role as Dado, email: u.email as string };
    };

    const { t, db } = await mkTenant("a");
    const B = await mkTenant("b");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M261", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M261", company_id: empresa.id } });
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta M261", bank: "Banco M261" } });
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const ator = await mkUser(t.id, "dono", undefined, "OWNER");
    const atorB = await mkUser(B.t.id, "donob", undefined, "OWNER");
    const financeiro = await mkUser(t.id, "fin", "financeiro");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedor.id, establishment_id: loja.id } });
    await resetLoginRateLimit("emporio-nfe", ator.id);
    await abrirTurnoDeTeste(db, ator, loja.id);
    const centroDe = async (chave: string) =>
      (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, chave as Dado))) as string;
    const centro = await centroDe("a_classificar");

    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M261" } });
    const mkProduto = async (nome: string) => {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      return r.data.id as string;
    };
    const pA = await mkProduto("Produto A M261");

    let seq = 7000;
    const importar = async (itens: ItemDeTeste[]) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M261 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens,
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
    const lancar = async (nota: Dado, over: Dado) => {
      const r = (await notas.lancarNotaAction(db, ator, nota.id, { establishment_id: loja.id, purchased_at: hoje, received: true, items: [], ...over })) as Dado;
      if (!r.ok) throw new Error(`lançar ${nota.number}: ${j(r)}`);
      return r.data as Dado;
    };
    const caixaLib = await import("@/lib/actions/emporio-caixa");
    const estornos = await import("@/lib/actions/emporio-estornos");
    const isoDe = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
    const hojeIso = hojeEmBrasilia();

    const saldoDaConta = async () => (await caixaLib.saldosParaConferir(db)).get(conta.id)?.com_agendados ?? 0;
    const caixa1 = await prisma.cashRegister.findFirstOrThrow({ where: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const saldoDaGaveta = () => caixaLib.saldoDoCaixa(db, caixa1.id);
    const estoque = async () => {
      const movs = await P.stockMovement.findMany({ where: { tenant_id: t.id, canceled_at: null }, select: { quantity: true, movement_type: true } });
      return movs.map((m: Dado) => `${m.movement_type}:${Number(m.quantity)}`).sort().join(",");
    };
    const daConta = { bank_account_id: conta.id };
    // A tela de Compras manda o meio-dia do dia escolhido.
    const compradaHoje = new Date(hoje.getTime() + 15 * 3_600_000);
    const comprar = async (over: Dado = {}) => {
      const r = (await compras.criarCompraAction(db, ator, {
        operation_key: `m261-${stamp}-${++seq}`, establishment_id: loja.id, purchased_at: compradaHoje, received: true,
        items: [{ emporio_product_id: pA, quantity: 10, item_total: 100 }],
        payment: { kind: "a_vista", paid_from: daConta }, confirmar_saldo_negativo: true, ...over,
      } as Dado)) as Dado;
      if (!r.ok) throw new Error(`comprar: ${j(r)}`);
      return r.data as Dado;
    };
    const cancelar = async (id: string, refund_total?: number, quem: Dado = ator, onde: Dado = db) =>
      (await compras.cancelarCompraAction(onde, quem, id, { reason: "lançada errada", ...(refund_total === undefined ? {} : { refund_total }) })) as Dado;
    const previa = async (id: string, quem: Dado = ator, onde: Dado = db) => (await compras.lerPreviaDoCancelamentoAction(onde, quem, id)) as Dado;
    const contasDaCompra = (id: string) => P.financialEntry.findMany({ where: { tenant_id: t.id, related_id: id }, include: { payments: { include: { cash_movements: true } } }, orderBy: { created_at: "asc" } });
    const retrato = async () =>
      j({
        contas: await P.financialEntry.findMany({ where: { tenant_id: t.id }, select: { id: true, status: true }, orderBy: { id: "asc" } }),
        baixas: await P.financialPayment.count({ where: { tenant_id: t.id } }),
        movimentos: await P.cashMovement.count({ where: { tenant_id: t.id } }),
        compras: await P.emporioPurchase.findMany({ where: { tenant_id: t.id }, select: { id: true, canceled_at: true }, orderBy: { id: "asc" } }),
        notas: await P.emporioReceivedInvoice.findMany({ where: { tenant_id: t.id }, select: { id: true, status: true }, orderBy: { id: "asc" } }),
        estoque: await estoque(),
        historico: await P.emporioAuditLog.count({ where: { tenant_id: t.id } }),
      });
    const recusaSemMudar = async (nome: string, agir: () => Promise<Dado>, code: string, status = 409) => {
      const antes = await retrato();
      const r = await agir();
      check(`${nome}: ${status} ${code}`, r.ok === false && r.code === code && r.status === status, j(r));
      check(`${nome}: nada mudou`, antes === (await retrato()));
      return r;
    };

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. compra à vista, paga da conta");
    const saldo1 = await saldoDaConta();
    const estoque1 = await estoque();
    const c1 = await comprar();
    check("o dinheiro saiu", (await saldoDaConta()) === saldo1 - 10000, String(await saldoDaConta()));
    const p1 = await previa(c1.id);
    check(
      "a prévia diz quanto, para onde e quando",
      p1.ok === true && p1.data.refund_total === 100 && p1.data.refunds.length === 1 && p1.data.refunds[0].amount === 100 &&
        p1.data.refunds[0].place.kind === "conta" && p1.data.refunds[0].place.name === "Conta M261" && p1.data.refunds[0].occurred_on === hojeIso && /^\d{4}-\d{2}-\d{2}$/.test(p1.data.refunds[0].occurred_on),
      j(p1),
    );
    const r1 = await cancelar(c1.id, 100);
    check("cancelou", r1.ok === true && r1.data.status === "cancelada", j(r1));
    check("o saldo da conta é o de antes", (await saldoDaConta()) === saldo1);
    check("o estoque é o de antes", (await estoque()) === estoque1);
    const e1 = await contasDaCompra(c1.id);
    check("a conta ficou cancelada", e1.length === 1 && e1[0].status === "cancelled", j(e1.map((e: Dado) => e.status)));
    const movs1 = e1[0].payments.flatMap((p: Dado) => p.cash_movements);
    check(
      "nada foi apagado: a baixa e a volta, a saída e a entrada",
      e1[0].payments.length === 2 && movs1.length === 2 && movs1.some((m: Dado) => m.origin === "pagamento_compra" && m.direction === "saida") && movs1.some((m: Dado) => m.origin === "estorno_baixa" && m.direction === "entrada"),
      j(movs1.map((m: Dado) => [m.origin, m.direction])),
    );
    const h1 = await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, OR: [{ target_id: c1.id }, { target_id: e1[0].id }] }, select: { action: true, summary: true } });
    check("o Histórico tem o estorno e o cancelamento, com o motivo", ["baixa.estornar", "compra.cancelar"].every((a) => h1.some((x: Dado) => x.action === a && x.summary.includes("lançada errada"))), j(h1));

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. o total que a tela mostrou");
    const c2 = await comprar();
    const semTotal = await recusaSemMudar("sem o total", () => cancelar(c2.id), "REFUND_CHANGED");
    check("a recusa traz o total certo", semTotal.details?.refund_total === 100 && semTotal.message.includes("100,00"), j(semTotal));
    await recusaSemMudar("total diferente", () => cancelar(c2.id, 99.99), "REFUND_CHANGED");
    check("com o certo, cancela", (await cancelar(c2.id, 100)).ok === true);
    const c2p = await comprar({ payment: { kind: "a_prazo", due_date: dia("2027-03-10") } });
    const p2p = await previa(c2p.id);
    check("a prazo: prévia vazia", p2p.ok === true && p2p.data.refund_total === 0 && p2p.data.refunds.length === 0, j(p2p));
    check("a prazo: cancela sem mandar total, como antes", (await cancelar(c2p.id)).ok === true);

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. paga da gaveta");
    const gaveta0 = await saldoDaGaveta();
    if (gaveta0 < 30000) {
      await prisma.cashMovement.create({ data: { tenant_id: t.id, establishment_id: loja.id, cash_register_id: caixa1.id, direction: "entrada", amount: 300, origin: "implantacao", occurred_at: new Date(Date.now() - 60_000), created_by_user_id: ator.id } });
    }
    const gaveta = await saldoDaGaveta();
    const c3 = await comprar({ payment: { kind: "a_vista", paid_from: { establishment_id: loja.id } } });
    const p3 = await previa(c3.id);
    check("a prévia diz a gaveta da loja, hoje", p3.data?.refunds?.[0]?.place.kind === "gaveta" && p3.data.refunds[0].place.name === "Loja M261" && p3.data.refunds[0].occurred_on === hojeIso, j(p3));
    const turno = await prisma.cashSession.findFirstOrThrow({ where: { tenant_id: t.id, open_register_id: caixa1.id } });
    await prisma.cashSession.update({ where: { id: turno.id }, data: { open_register_id: null } });
    await recusaSemMudar("sem caixa aberto", () => cancelar(c3.id, 100), "CASH_CLOSED");
    await prisma.cashSession.update({ where: { id: turno.id }, data: { open_register_id: caixa1.id } });
    const r3 = await cancelar(c3.id, 100);
    const amanha = new Date(compradaHoje.getTime() + 86_400_000);
    const c3f = await comprar({ purchased_at: amanha, payment: { kind: "a_vista", paid_from: { establishment_id: loja.id } } });
    const p3f = await previa(c3f.id);
    check("data futura: a volta cai no dia da saída, e não antes dela", p3f.data?.refunds?.[0]?.occurred_on === isoDe(amanha), j(p3f));
    const r3f = await cancelar(c3f.id, 100);
    check("data futura: cancela", r3f.ok === true, j(r3f));
    check("com o caixa aberto, cancela e o dinheiro volta para a gaveta", r3.ok === true && (await saldoDaGaveta()) === gaveta, j([r3.ok, await saldoDaGaveta(), gaveta]));
    const volta3 = await P.cashMovement.findFirst({ where: { tenant_id: t.id, origin: "estorno_baixa", cash_register_id: caixa1.id }, orderBy: { created_at: "desc" } });
    check("a volta cai no turno aberto", volta3?.cash_session_id === turno.id, j(volta3));

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. entrada à vista e parcelas");
    const comEntrada = () => comprar({ payment: { kind: "parcelada", down_payment: 40, installments: [{ due_date: dia("2027-03-10"), amount: 60 }], paid_from: daConta } });
    const saldo4 = await saldoDaConta();
    const c4 = await comEntrada();
    const p4 = await previa(c4.id);
    check("volta só a entrada", p4.data?.refund_total === 40, j(p4));
    check("cancela tudo", (await cancelar(c4.id, 40)).ok === true && (await saldoDaConta()) === saldo4 && (await contasDaCompra(c4.id)).every((e: Dado) => e.status === "cancelled"));
    const c4b = await comEntrada();
    const parcela = (await contasDaCompra(c4b.id)).find((e: Dado) => e.status === "pending");
    const pg4 = (await despesas.pagarDespesasAction(db, ator, { entry_ids: [parcela.id], from: daConta, confirmar_saldo_negativo: true } as Dado)) as Dado;
    if (!pg4.ok) throw new Error(`pagar parcela: ${j(pg4)}`);
    await recusaSemMudar("parcela paga depois, pelo A pagar", () => cancelar(c4b.id, 40), "PURCHASE_HAS_PAYMENT");

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. a data da volta");
    const antiga = await comprar({ purchased_at: dia("2026-02-10") });
    const diaDaSaida = async (id: string) => isoDe((await contasDaCompra(id))[0].payments[0].paid_at);
    const p5 = await previa(antiga.id);
    check("da conta, o dia do pagamento", p5.data?.refunds?.[0]?.occurred_on === (await diaDaSaida(antiga.id)) && p5.data.refunds[0].occurred_on.startsWith("2026-02"), j(p5));
    const mesFechado = await prisma.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empresa.id, month: "2026-02", kind: "financeiro", closed_at: new Date(), snapshot: {} } });
    const p5f = await previa(antiga.id);
    check("mês fechado: hoje", p5f.data?.refunds?.[0]?.occurred_on === hojeIso, j(p5f));
    const r5 = await cancelar(antiga.id, 100);
    const neg5 = (await contasDaCompra(antiga.id))[0].payments.find((p: Dado) => Number(p.amount) < 0);
    check("e cancela com a volta de hoje", r5.ok === true && isoDe(neg5.paid_at) === hojeIso, j(r5));
    await prisma.emporioPeriodClose.delete({ where: { id: mesFechado.id } });
    const saldo5 = await saldoDaConta();
    const futura = await comprar({ purchased_at: new Date(hoje.getTime() + 5 * DIA), received: false });
    const p5a = await previa(futura.id);
    check("agendada: o dia do pagamento, e não hoje", p5a.data?.refunds?.[0]?.occurred_on > hojeIso, j(p5a));
    check("agendada: cancela e o saldo com agendados volta", (await cancelar(futura.id, 100)).ok === true && (await saldoDaConta()) === saldo5);

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. o Estornar solto na compra paga no ato");
    const c6 = await comprar();
    const e6 = (await contasDaCompra(c6.id))[0];
    const linhaDaPaga = async () => {
      const r = (await despesas.resumoDoAPagarAction(db, ator, { de: "2020-01-01", ate: "2030-12-31" })) as Dado;
      return r.data.paid_items.find((i: Dado) => i.entry_id === e6.id && !i.is_reversal);
    };
    check("a aba Pagas oferece o Estornar", (await linhaDaPaga())?.reversible === true, j(await linhaDaPaga()));
    const est6 = (await estornos.estornarBaixaAction(db, ator, e6.payments[0].id, { reason: "era a prazo", operation_key: `est6-${stamp}` })) as Dado;
    check("estorna", est6.ok === true && est6.data.total === 100, j(est6));
    const depois6 = (await contasDaCompra(c6.id))[0];
    check("a conta volta para o A pagar e a compra segue viva", depois6.status === "pending" && (await P.emporioPurchase.findFirst({ where: { id: c6.id } })).canceled_at === null);
    check("depois, não oferece mais", (await linhaDaPaga())?.reversible === false);
    const p6 = await previa(c6.id);
    check("já estornada: nada a devolver de novo", p6.data?.refund_total === 0, j(p6));
    const saldo6 = await saldoDaConta();
    check("e cancela sem mexer no dinheiro", (await cancelar(c6.id, 0)).ok === true && (await saldoDaConta()) === saldo6);

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. conferida com o banco, e compra antiga sem saída de caixa");
    const c7 = await comprar();
    const mov7 = (await contasDaCompra(c7.id))[0].payments[0].cash_movements[0];
    await prisma.cashMovement.update({ where: { id: mov7.id }, data: { reconciled_at: new Date(), reconciled_by_user_id: ator.id } });
    await recusaSemMudar("conferida", () => cancelar(c7.id, 100), "PAYMENT_RECONCILED");
    await prisma.cashMovement.update({ where: { id: mov7.id }, data: { reconciled_at: null, reconciled_by_user_id: null } });
    check("desfeita a conferência, cancela", (await cancelar(c7.id, 100)).ok === true);
    const c7b = await comprar();
    await prisma.cashMovement.deleteMany({ where: { id: (await contasDaCompra(c7b.id))[0].payments[0].cash_movements[0].id } });
    await recusaSemMudar("sem saída registrada", () => cancelar(c7b.id, 0), "PURCHASE_PAYMENT_UNTRACKED");

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. máquina usada comprada à vista");
    const maquina = async () => {
      const r = (await Maq.criarMaquinaAction(db, ator, {
        operation_key: `maq-${stamp}-${++seq}`, establishment_id: loja.id, machine_type: "trator", brand: "MF", model: "275", year: 2010,
        entry_mode: "awaiting_invoice", stage: "disponivel", price: 500,
      } as Dado)) as Dado;
      if (!r.ok) throw new Error(`máquina: ${j(r)}`);
      return r.data as Dado;
    };
    const comprarMaquina = (m: Dado) => comprar({ items: [{ emporio_product_id: m.emporio_product_id, quantity: 1, item_total: 300 }] });
    const m1 = await maquina();
    const saldo8 = await saldoDaConta();
    const c8 = await comprarMaquina(m1);
    check("não vendida: cancela e o dinheiro volta", (await cancelar(c8.id, 300)).ok === true && (await saldoDaConta()) === saldo8);
    const m2 = await maquina();
    const c8v = await comprarMaquina(m2);
    const pres = await prisma.productPresentation.findFirstOrThrow({ where: { tenant_id: t.id, emporio_product_id: m2.emporio_product_id, archived_at: null } });
    const comprador = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M261 Comprador", phone: "(65) 99999-0000", document: "90000000001" } });
    const venda = (await V.venderAction(db, ator, {
      operation_key: `vd-${stamp}`, establishment_id: loja.id, customer_id: comprador.id,
      items: [{ emporio_product_id: m2.emporio_product_id, presentation_id: pres.id, quantity: 1, unit_price: 500 }],
      payments: [{ kind: "fiado", amount: 500 }],
    } as Dado)) as Dado;
    if (!venda.ok) throw new Error(`venda: ${j(venda)}`);
    await recusaSemMudar("vendida", () => cancelar(c8v.id, 300), "MACHINE_SOLD");

    // 9 -------------------------------------------------------------------------------------------------------
    console.log("\n9. papéis e isolamento");
    const c9 = await comprar();
    await recusaSemMudar("Vendedor", () => cancelar(c9.id, 100, vendedor), "FORBIDDEN", 403);
    check("Vendedor não lê a prévia", (await previa(c9.id, vendedor)).status === 403);
    await recusaSemMudar("outra conta", () => cancelar(c9.id, 100, atorB, B.db), "NOT_FOUND", 404);
    check("outra conta não lê a prévia", (await previa(c9.id, atorB, B.db)).status === 404);
    const p9 = await previa(c9.id, gestor);
    check("o Gestor da loja lê a prévia e cancela", p9.ok === true && (await cancelar(c9.id, 100, gestor)).ok === true, j(p9));

    // 10 ------------------------------------------------------------------------------------------------------
    console.log("\n10. dois cancelamentos ao mesmo tempo");
    const saldo10 = await saldoDaConta();
    const c10 = await comprar();
    const dois = await Promise.all([cancelar(c10.id, 100), cancelar(c10.id, 100)]);
    check("um passa e o outro recusa", dois.filter((r) => r.ok).length === 1, j(dois.map((r) => [r.ok, r.code])));
    check("e o dinheiro volta uma vez só", (await saldoDaConta()) === saldo10 && (await contasDaCompra(c10.id))[0].payments.length === 2);

    // 11 ------------------------------------------------------------------------------------------------------
    console.log("\n11. a nota lançada à vista");
    const corrigir = async (nota: Dado, refund_total?: number, quem: Dado = ator) =>
      (await D.desfazerLancamentoDaNotaAction(db, quem, nota.id, { reason: "centro errado", ...(refund_total === undefined ? {} : { refund_total }) })) as Dado;
    const previaDaNota = async (nota: Dado, quem: Dado = ator, onde: Dado = db) => (await D.lerPreviaDaCorrecaoAction(onde, quem, nota.id)) as Dado;
    const vista = { kind: "a_vista" as const, paid_from: daConta };
    const saldo11 = await saldoDaConta();
    const estoque11 = await estoque();

    const nMi = await importar([{ codigo: "C-VM", cfop: "1102", valor: 10000 }]);
    const nM = await lancar(nMi, { items: its([1, "mercadoria", pA]), payment: vista, confirmar_saldo_negativo: true });
    const pM = await previaDaNota(nM);
    check("mercadoria: a prévia", pM.ok === true && pM.data.refund_total === 100 && pM.data.refunds.length === 1, j(pM));
    // A tela manda só o dia: ele não pode escorregar para a véspera em Brasília.
    check("o dinheiro sai e volta no dia escolhido, e não na véspera", pM.data?.refunds?.[0]?.occurred_on === hojeIso, j(pM));
    await recusaSemMudar("mercadoria, sem o total", () => corrigir(nM), "REFUND_CHANGED");
    const rM = await corrigir(nM, 100);
    check("mercadoria: volta para pendente com a escolha", rM.ok === true && rM.data.status === "pendente" && rM.data.items[0].suggestion?.destination === "mercadoria", j(rM));
    check("saldo e estoque de antes", (await saldoDaConta()) === saldo11 && (await estoque()) === estoque11);

    const nD = await lancar(await importar([{ codigo: "C-VD", cfop: "1653", valor: 9000 }]), { items: its([1, "despesa"]), cost_center_id: centro, payment: vista, confirmar_saldo_negativo: true });
    const rD = await corrigir(nD, 90, financeiro);
    check("só despesa: o Financeiro corrige num passo", rD.ok === true && (await saldoDaConta()) === saldo11, j(rD));

    const nXi = await importar([{ codigo: "C-VX", cfop: "1102", valor: 6000 }, { codigo: "C-VY", cfop: "1653", valor: 4000 }]);
    const corpoX = { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: vista, confirmar_saldo_negativo: true };
    const nX = await lancar(nXi, corpoX);
    const pX = await previaDaNota(nX);
    check("mista: uma linha só, com a soma", pX.data?.refunds?.length === 1 && pX.data.refund_total === 100 && pX.data.refunds[0].amount === 100, j(pX));
    const rX = await corrigir(nX, 100);
    check("mista: corrige e o saldo é o de antes", rX.ok === true && (await saldoDaConta()) === saldo11, j(rX));
    const outro = await centroDe("impostos_a_pagar").catch(() => centro);
    const deNovo = await lancar(nXi, { ...corpoX, cost_center_id: outro ?? centro });
    check("lança de novo, e o dinheiro sai uma vez só", deNovo.status === "lancada" && (await saldoDaConta()) === saldo11 - 10000, String(await saldoDaConta()));

    const fechado = await prisma.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empresa.id, month: hojeIso.slice(0, 7), kind: "economico", closed_at: new Date(), snapshot: {} } });
    await recusaSemMudar("resultado do mês fechado: o dinheiro não volta", () => corrigir(nX, 100), "PERIODO_FECHADO");
    await prisma.emporioPeriodClose.delete({ where: { id: fechado.id } });

    const nPi = await importar([{ codigo: "C-VP", cfop: "1653", valor: 9000 }]);
    const nP = await lancar(nPi, { items: its([1, "despesa"]), cost_center_id: centro, payment: prazo(["2027-03-10", 90]) });
    // A conta nasceu há dois minutos: é o pagamento feito depois, pelo A pagar.
    await prisma.financialEntry.update({ where: { id: nP.launch.entries[0].id }, data: { created_at: new Date(Date.now() - 120_000) } });
    const pgP = (await despesas.pagarDespesasAction(db, ator, { entry_ids: [nP.launch.entries[0].id], from: daConta, confirmar_saldo_negativo: true } as Dado)) as Dado;
    if (!pgP.ok) throw new Error(`pagar: ${j(pgP)}`);
    check("paga depois: a prévia não promete a volta", (await previaDaNota(nP)).data?.refund_total === 0);
    await recusaSemMudar("paga depois", () => corrigir(nP, 0), "ENTRY_HAS_PAYMENTS");
    check("outra conta não lê a prévia da nota", (await previaDaNota(nP, atorB, B.db)).status === 404);
    check("Vendedor não lê a prévia da nota", (await previaDaNota(nP, vendedor)).status === 403);

    // 12 ------------------------------------------------------------------------------------------------------
    console.log("\n12. as rotas");
    const { withBearer } = await import("./_escopo-de-requisicao");
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const rCancel = await import("@/app/api/v1/emporio/purchases/[id]/cancel/route");
    const rPrevia = await import("@/app/api/v1/emporio/purchases/[id]/undo-preview/route");
    const rPreviaNota = await import("@/app/api/v1/emporio/received-invoices/[id]/undo-preview/route");
    const rUndo = await import("@/app/api/v1/emporio/received-invoices/[id]/undo-launch/route");
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ator.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const chamar = async (handler: Dado, method: "GET" | "POST", id: string, corpo?: unknown) => {
      const req = new Request(`http://localhost/api/v1/emporio/x/${id}`, {
        method, ...(corpo === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }),
      });
      const res = await withBearer(tok, (): Promise<Response> => handler(req, { params: Promise.resolve({ id }) }));
      return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
    };
    const c12 = await comprar();
    const g12 = await chamar(rPrevia.GET, "GET", c12.id);
    check("GET da compra: 200 com o total", g12.status === 200 && g12.corpo.data?.refund_total === 100, j(g12));
    const s12 = await chamar(rCancel.POST, "POST", c12.id, { reason: "x" });
    check("cancelar sem o total: 409 com o total em details", s12.status === 409 && s12.corpo.error?.code === "REFUND_CHANGED" && s12.corpo.error?.details?.refund_total === 100, j(s12));
    const ruim = await chamar(rCancel.POST, "POST", c12.id, { reason: "x", refund_total: "cem" });
    check("total que não é número: 422 no campo", ruim.status === 422 && ruim.corpo.error?.field === "refund_total", j(ruim));
    check("cancelar com o total: 200", (await chamar(rCancel.POST, "POST", c12.id, { reason: "x", refund_total: 100 })).status === 200);
    const gN = await chamar(rPreviaNota.GET, "GET", nX.id);
    check("GET da nota: 200 com o total", gN.status === 200 && gN.corpo.data?.refund_total === 100, j(gN));
    const uN = await chamar(rUndo.POST, "POST", nX.id, { reason: "x", refund_total: 100 });
    check("corrigir pela rota: 200 e pendente", uN.status === 200 && uN.corpo.data?.status === "pendente", j(uN));
  } finally {
    try {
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
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 300));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M261 completo" : `\n❌ M261: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
