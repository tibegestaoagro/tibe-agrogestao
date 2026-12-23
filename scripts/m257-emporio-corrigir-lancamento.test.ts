import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M257: Módulo 39 (Empório), Q548: "Corrigir lançamento" da nota recebida (desfaz o que o lançamento gerou e devolve
 * a nota para pendente). Roda: `npx tsx scripts/m257-emporio-corrigir-lancamento.test.ts` (openssl e Redis local).
 *
 * 1 despesa em parcelas; 2 mercadoria com frete; 3 mista e relançar; 4 parte já cancelada à mão; 5 papéis e
 * isolamento; 6 recusas, cada uma sem mudar nada; 7 a rota; 8 estoque negativo.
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

console.log("↩️  M257: Módulo 39 (Empório), Q548: corrigir o lançamento da nota recebida\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223357");
const OUTRA = cnpjDeTeste("99887757");
const DEST = cnpjDeTeste("55667757");
const SENHA = "senha-de-teste-m257";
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
  const Rc = await import("@/lib/actions/emporio-receber");
  const Enc = await import("@/lib/actions/emporio-encontro");
  const Maq = await import("@/lib/actions/emporio-maquinas-usadas");
  const MaqC = await import("@/lib/actions/emporio-maquinas-custos");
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
        data: { name: `M257 ${rotulo} ${stamp}`, document: `M257${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
        data: { tenant_id: tenantId, name: `M257 ${nome}`, email: `m257-${nome}-${stamp}@teste.local`, password_hash: senhaHash, role, ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}) },
      });
      usuarios.push(u.id);
      return { id: u.id as string, role: u.role as Dado, email: u.email as string };
    };

    const { t, db } = await mkTenant("a");
    const B = await mkTenant("b");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M257", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M257", company_id: empresa.id } });
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta M257", bank: "Banco M257" } });
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
    const ator = await mkUser(t.id, "dono", undefined, "OWNER");
    const atorB = await mkUser(B.t.id, "donob", undefined, "OWNER");
    const financeiro = await mkUser(t.id, "fin", "financeiro");
    const gerente = await mkUser(t.id, "ger", "gerente_geral");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vendedor.id, establishment_id: loja.id } });
    await resetLoginRateLimit("emporio-nfe", ator.id);
    await abrirTurnoDeTeste(db, ator, loja.id);
    const centroDe = async (chave: string) =>
      (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, chave as Dado))) as string;
    const centro = await centroDe("a_classificar");
    const receita = await centroDe("receitas_a_classificar");

    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M257" } });
    const mkProduto = async (nome: string) => {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      return r.data.id as string;
    };
    const pA = await mkProduto("Produto A M257");
    const pB = await mkProduto("Produto B M257");

    let seq = 7000;
    const importar = async (itens: ItemDeTeste[]) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M257 Ltda", ie: "123456789" },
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
    const desfazer = async (nota: Dado, quem: Dado = ator, reason: string | undefined = "lançada errada", onde: Dado = db) =>
      (await D.desfazerLancamentoDaNotaAction(onde, quem, nota.id, { reason })) as Dado;

    const soDespesa = async (vence = "2027-03-10", codigo = "C-D") => {
      const nota = await importar([{ codigo, cfop: "1653", valor: 9000 }]);
      return lancar(nota, { items: its([1, "despesa"]), cost_center_id: centro, payment: prazo([vence, 90]) });
    };
    const soMercadoria = async (vence = "2027-03-10", produto = pA) => {
      const nota = await importar([{ codigo: "C-M", cfop: "1102", valor: 10000, frete: 500, quantidade: "10.0000", valor_unitario: "10.00" }]);
      return lancar(nota, { items: its([1, "mercadoria", produto]), payment: prazo([vence, 105]) });
    };

    const estoque = async () => {
      const movs = await P.stockMovement.findMany({ where: { tenant_id: t.id, canceled_at: null }, select: { quantity: true, movement_type: true } });
      return movs.map((m: Dado) => `${m.movement_type}:${Number(m.quantity)}`).sort().join(",");
    };
    /** Tudo o que o desfazer poderia mexer: se uma recusa muda uma linha disto, ela vazou. */
    const retrato = async (notaId: string) =>
      j({
        nota: await P.emporioReceivedInvoice.findFirst({ where: { id: notaId }, select: { status: true, establishment_id: true, purchase_id: true, launched_at: true } }),
        itens: await P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: notaId }, select: { destination: true, cost_center_id: true }, orderBy: { item_number: "asc" } }),
        ligacoes: await P.emporioReceivedInvoiceEntry.count({ where: { invoice_id: notaId } }),
        contas: await P.financialEntry.findMany({ where: { tenant_id: t.id }, select: { id: true, status: true, emporio_archived_at: true }, orderBy: { id: "asc" } }),
        compras: await P.emporioPurchase.findMany({ where: { tenant_id: t.id }, select: { id: true, canceled_at: true }, orderBy: { id: "asc" } }),
        estoque: await estoque(),
        historico: await P.emporioAuditLog.count({ where: { tenant_id: t.id } }),
      });
    const recusaSemMudar = async (nome: string, nota: Dado, esperado: { code: string; status: number; contem?: string }, quem: Dado = ator) => {
      const antes = await retrato(nota.id);
      const r = await desfazer(nota, quem);
      check(
        `${nome}: ${esperado.status} ${esperado.code}`,
        r.ok === false && r.code === esperado.code && r.status === esperado.status && (!esperado.contem || r.message.includes(esperado.contem)),
        j(r),
      );
      check(`${nome}: nada mudou`, antes === (await retrato(nota.id)));
    };
    // Os itens guardam a escolha (é o que volta preenchido); todo o resto do lançamento sai.
    const pendenteELimpa = async (nota: Dado) => {
      const n = await P.emporioReceivedInvoice.findFirst({ where: { id: nota.id }, include: { items: true, entries: true } });
      return (
        n.status === "pendente" && n.purchase_id === null && n.establishment_id === null && n.launched_at === null && n.launched_by_id === null &&
        n.entries.length === 0 &&
        n.items.every((i: Dado) => i.destination !== null)
      );
    };
    const contasDe = async (ids: string[]) => P.financialEntry.findMany({ where: { id: { in: ids } } });

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. nota só de despesa, em três parcelas");
    const n1i = await importar([{ codigo: "C-D1", cfop: "1653", valor: 30000 }]);
    const n1 = await lancar(n1i, { items: its([1, "despesa"]), cost_center_id: centro, payment: prazo(["2027-03-10", 100], ["2027-04-10", 100], ["2027-05-10", 100]) });
    const ids1 = n1.launch.entries.map((e: Dado) => e.id);
    const r1 = await desfazer(n1, ator, "  centro errado  ");
    check("desfez e devolveu a view pendente", r1.ok === true && r1.data.status === "pendente" && r1.data.launch === null, j(r1));
    check("a nota ficou pendente e limpa", await pendenteELimpa(n1));
    const c1 = await contasDe(ids1);
    check("as três contas canceladas e arquivadas com o motivo", c1.length === 3 && c1.every((c: Dado) => c.status === "cancelled" && !!c.emporio_archived_at && c.notes?.includes("centro errado")), j(c1.map((c: Dado) => [c.status, c.notes])));
    check("a sugestão volta preenchida com a escolha do item", r1.data?.items?.[0]?.suggestion?.source === "correcao" && r1.data.items[0].suggestion.cost_center_id === centro, j(r1.data?.items?.[0]?.suggestion));
    const h1 = await P.emporioAuditLog.findFirst({ where: { action: "nota.voltar_pendente", target_id: n1.id } });
    check("o Histórico da nota guarda o motivo", !!h1 && h1.summary.includes("Motivo: centro errado"), h1?.summary);
    check("e os passos registram os deles", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "despesa.cancelar", target_id: { in: ids1 } } })) === 3);

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. nota só de mercadoria, com frete");
    const estoqueAntes = await estoque();
    const n2 = await soMercadoria();
    check("o estoque tinha entrado", (await estoque()) !== estoqueAntes);
    const r2 = await desfazer(n2);
    check("desfez", r2.ok === true && r2.data.status === "pendente", j(r2));
    check("o saldo de estoque é o de antes", (await estoque()) === estoqueAntes, await estoque());
    const compra2 = await P.emporioPurchase.findFirst({ where: { id: n2.launch.purchase.id } });
    check("a compra (com o frete) foi cancelada com o motivo", !!compra2.canceled_at && compra2.canceled_reason === "lançada errada" && Number(compra2.freight) === 5);
    check("a conta da compra foi cancelada", (await contasDe(n2.launch.entries.map((e: Dado) => e.id))).every((c: Dado) => c.status === "cancelled"));

    // 2b ------------------------------------------------------------------------------------------------------
    console.log("\n2b. o mesmo código pago e de brinde na mesma nota: corrigir devolve cada item como estava");
    const nb = await lancar(
      await importar([{ codigo: "C-DUPLO", cfop: "5101", valor: 10000 }, { codigo: "C-DUPLO", cfop: "5910", valor: 1000 }]),
      { items: its([1, "mercadoria", pA], [2, "bonificacao", pA]), payment: prazo(["2027-03-10", 100]) },
    );
    const rb = await desfazer(nb);
    const destinosDe = (d: Dado) => (d?.items ?? []).map((i: Dado) => i.suggestion?.destination);
    check("volta mercadoria e bonificação, e não duas bonificações", j(destinosDe(rb.data)) === j(["mercadoria", "bonificacao"]), j(destinosDe(rb.data)));
    check("com o produto de cada um", rb.data?.items?.every((i: Dado) => i.suggestion?.emporio_product_id === pA), j(rb.data?.items?.map((i: Dado) => i.suggestion)));
    const seguinte = await importar([{ codigo: "C-DUPLO", cfop: "5101", valor: 5000 }, { codigo: "C-DUPLO", cfop: "5910", valor: 500 }]);
    check("a nota seguinte também: o item pago não herda o brinde", j(destinosDe(seguinte)) === j(["mercadoria", "bonificacao"]), j(destinosDe(seguinte)));

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. nota mista: desfaz e lança de novo");
    const n3i = await importar([{ codigo: "C-M3", cfop: "1102", valor: 60000 }, { codigo: "C-D3", cfop: "1653", valor: 40000 }]);
    const corpo3 = { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: prazo(["2027-03-10", 500], ["2027-04-10", 500]) };
    const n3 = await lancar(n3i, corpo3);
    const antes3 = await estoque();
    const r3 = await desfazer(n3, gerente);
    check("o Gerente geral desfaz", r3.ok === true && (await pendenteELimpa(n3)), j(r3));
    check("as quatro contas canceladas", (await contasDe(n3.launch.entries.map((e: Dado) => e.id))).every((c: Dado) => c.status === "cancelled"));
    check("o estoque saiu", (await estoque()) !== antes3);
    const de_novo = await lancar(n3i, corpo3);
    check("lança de novo, com compra e despesa novas", de_novo.status === "lancada" && de_novo.launched_as === "compra_e_despesa" && de_novo.launch.purchase.id !== n3.launch.purchase.id && de_novo.launch.entries.length === 4);
    check("o estoque volta ao mesmo saldo", (await estoque()) === antes3);

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. parte já cancelada à mão");
    const n4i = await importar([{ codigo: "C-M4", cfop: "1102", valor: 60000 }, { codigo: "C-D4", cfop: "1653", valor: 40000 }]);
    const n4 = await lancar(n4i, { items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: prazo(["2027-03-10", 500], ["2027-04-10", 500]) });
    const despesa4 = n4.launch.entries.filter((e: Dado) => e.description.startsWith("NF "));
    const mao = (await despesas.cancelarContaAction(db, ator, { entry_id: despesa4[0].id, reason: "à mão" })) as Dado;
    const mao2 = (await compras.cancelarCompraAction(db, ator, n4.launch.purchase.id, { reason: "à mão" })) as Dado;
    check("uma conta e a compra canceladas à mão", mao.ok === true && mao2.ok === true, j([mao, mao2]));
    const r4 = await desfazer(n4, financeiro);
    check("sem compra viva, o Financeiro desfaz o resto", r4.ok === true && (await pendenteELimpa(n4)), j(r4));
    const c4 = await contasDe(despesa4.map((e: Dado) => e.id));
    check("a que já estava cancelada ficou como estava", c4.find((c: Dado) => c.id === despesa4[0].id)?.notes?.includes("à mão") && c4.every((c: Dado) => c.status === "cancelled"), j(c4.map((c: Dado) => c.notes)));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. papéis e isolamento");
    const n5 = await soMercadoria();
    await recusaSemMudar("Financeiro, nota com compra", n5, { code: "FORBIDDEN", status: 403, contem: "gestor da loja" }, financeiro);
    await recusaSemMudar("Gestor", n5, { code: "FORBIDDEN", status: 403 }, gestor);
    await recusaSemMudar("Vendedor", n5, { code: "FORBIDDEN", status: 403 }, vendedor);
    const antes5 = await retrato(n5.id);
    const rB = await desfazer(n5, atorB, "x", B.db);
    check("outro tenant: 404 e nada muda", rB.ok === false && rB.status === 404 && antes5 === (await retrato(n5.id)), j(rB));
    const n5d = await soDespesa();
    const r5d = await desfazer(n5d, financeiro);
    check("Financeiro desfaz a nota só de despesa", r5d.ok === true, j(r5d));

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. recusas, cada uma sem mudar nada");
    const semMotivo = await desfazer(n5, ator, "   ");
    check("motivo vazio: 422 no campo reason", semMotivo.ok === false && semMotivo.status === 422 && semMotivo.field === "reason", j(semMotivo));
    await recusaSemMudar("nota pendente", n5d, { code: "NFE_SITUACAO", status: 422 });
    await P.emporioReceivedInvoice.update({ where: { id: n5d.id }, data: { status: "descartada" } });
    await recusaSemMudar("nota descartada", n5d, { code: "NFE_SITUACAO", status: 422 });

    const nVista = await lancar(await importar([{ codigo: "C-V", cfop: "1102", valor: 2000 }]), {
      items: its([1, "mercadoria", pA]),
      payment: { kind: "a_vista", paid_from: { bank_account_id: conta.id } },
      confirmar_saldo_negativo: true,
    });
    // Q557: o pagamento do ato volta junto, mas só com o total que a tela mostrou (a m261 prova o caminho inteiro).
    await recusaSemMudar("à vista, sem confirmar o total que volta", nVista, { code: "REFUND_CHANGED", status: 409, contem: "R$" });
    const nPaga = await soDespesa();
    const contaPaga = nPaga.launch.entries[0].id;
    // Q556: até um minuto depois da conta, a baixa é do próprio lançamento.
    await prisma.financialEntry.update({ where: { id: contaPaga }, data: { created_at: new Date(Date.now() - 120_000) } });
    const pg = (await despesas.pagarDespesasAction(db, ator, { entry_ids: [contaPaga], from: { bank_account_id: conta.id }, confirmar_saldo_negativo: true } as Dado)) as Dado;
    if (!pg.ok) throw new Error(`pagar: ${j(pg)}`);
    await recusaSemMudar("despesa paga depois", nPaga, { code: "ENTRY_HAS_PAYMENTS", status: 409, contem: "Estorne o pagamento" });
    // Q550: a lista das pagas só oferece "Estornar" onde o lançamento estorna.
    const pagas = (await despesas.resumoDoAPagarAction(db, ator, { de: "2020-01-01", ate: "2030-12-31" })) as Dado;
    const linhaDe = (id: string) => pagas.data.paid_items.find((i: Dado) => i.entry_id === id);
    check("a despesa paga se estorna", linhaDe(contaPaga)?.reversible === true, j(linhaDe(contaPaga)));
    const daCompraPaga = pagas.data.paid_items.filter((i: Dado) => i.origin === "compra");
    check("a compra paga no ato também (Q554)", daCompraPaga.length > 0 && daCompraPaga.every((i: Dado) => i.reversible === true), j(daCompraPaga));

    const nAprov = await soDespesa();
    const pedido = await prisma.emporioPaymentRequest.create({
      data: { tenant_id: t.id, requested_by_user_id: ator.id, entry_ids: [nAprov.launch.entries[0].id], total: 90, status: "pendente" },
    });
    await recusaSemMudar("conta em aprovação", nAprov, { code: "CONTA_EM_APROVACAO", status: 409, contem: `NF ${nAprov.number}` });
    await prisma.emporioPaymentRequest.delete({ where: { id: pedido.id } });

    const nEnc = await soDespesa("2027-03-11", "C-ENC");
    const fornecedor = await prisma.emporioSupplier.findFirstOrThrow({ where: { tenant_id: t.id, document: EMIT } });
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M257 Cliente", phone: "(65) 99999-1234", document: EMIT } });
    const receber = (await Rc.criarContaAReceberAction(db, ator, {
      establishment_id: loja.id, cost_center_id: receita, description: "Serviço", amount: 90, issued_on: hoje,
      parcelas: [{ amount: 90, due_date: hoje }], customer_id: cliente.id,
    } as Dado)) as Dado;
    if (!receber.ok) throw new Error(`conta a receber: ${j(receber)}`);
    const enc = (await Enc.compensarClienteFornecedorAction(db, ator, {
      operation_key: `enc-${stamp}`, company_id: empresa.id, customer_id: cliente.id, supplier_id: fornecedor.id,
      receivables: [{ entry_id: receber.data.entries[0].id, amount: 90 }],
      payables: [{ entry_id: nEnc.launch.entries[0].id, amount: 90 }],
    } as Dado)) as Dado;
    if (!enc.ok) throw new Error(`encontro: ${j(enc)}`);
    await recusaSemMudar("encontro de contas", nEnc, { code: "TEM_ENCONTRO", status: 409, contem: "encontro de contas" });

    const fecharMes = (month: string) =>
      prisma.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: empresa.id, month, kind: "economico", closed_at: new Date(), snapshot: {} } });
    // Mercadoria: o cancelar compra não olha o período, então é esta que prova a conferência do desfazer.
    const nMesM = await soMercadoria("2025-02-10");
    const nMesD = await soDespesa("2025-02-12");
    const fechado = await fecharMes("2025-02");
    await recusaSemMudar("mês fechado, mercadoria", nMesM, { code: "PERIODO_FECHADO", status: 409, contem: "fevereiro de 2025" });
    await recusaSemMudar("mês fechado, despesa", nMesD, { code: "PERIODO_FECHADO", status: 409, contem: `NF ${nMesD.number}` });
    await prisma.emporioPeriodClose.delete({ where: { id: fechado.id } });
    // Mista com a despesa num mês fechado: a compra é a primeira a sair, e não pode sair.
    const nMix = await lancar(await importar([{ codigo: "C-M6", cfop: "1102", valor: 60000 }, { codigo: "C-D6", cfop: "1653", valor: 40000 }]), {
      items: its([1, "mercadoria", pA], [2, "despesa"]), cost_center_id: centro, payment: prazo(["2027-03-10", 500], ["2025-03-10", 500]),
    });
    const fechado3 = await fecharMes("2025-03");
    await recusaSemMudar("mês fechado numa parcela só", nMix, { code: "PERIODO_FECHADO", status: 409 });
    await prisma.emporioPeriodClose.delete({ where: { id: fechado3.id } });

    const maquina = async (extra: Dado) => {
      const r = (await Maq.criarMaquinaAction(db, ator, {
        operation_key: `maq-${stamp}-${++seq}`, establishment_id: loja.id, machine_type: "trator", brand: "MF", model: "275", year: 2010,
        entry_mode: "owned", entry_date: "2026-01-15", entry_cost: 100, ...extra,
      } as Dado)) as Dado;
      if (!r.ok) throw new Error(`máquina: ${j(r)}`);
      return r.data as Dado;
    };
    const nLig = await soDespesa("2027-03-13", "C-LIG");
    const m1 = await maquina({});
    const lig = (await MaqC.ligarContaAction(db, ator, m1.id, { kind: "pneu", financial_entry_id: nLig.launch.entries[0].id, occurred_at: hoje } as Dado)) as Dado;
    if (!lig.ok) throw new Error(`ligar: ${j(lig)}`);
    await recusaSemMudar("conta ligada a máquina usada", nLig, { code: "ENTRY_IN_MACHINE", status: 409, contem: m1.code });

    const m2 = await maquina({ entry_mode: "awaiting_invoice", entry_date: undefined, entry_cost: undefined, stage: "disponivel", price: 500 });
    const nMaq = await lancar(await importar([{ codigo: "C-MAQ", cfop: "1102", valor: 30000 }]), {
      items: its([1, "mercadoria", m2.emporio_product_id]), payment: prazo(["2027-03-10", 300]),
    });
    const pres = await prisma.productPresentation.findFirstOrThrow({ where: { tenant_id: t.id, emporio_product_id: m2.emporio_product_id, archived_at: null } });
    const comprador = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M257 Comprador", phone: "(65) 99999-0000", document: "90000000001" } });
    const venda = (await V.venderAction(db, ator, {
      operation_key: `vd-${stamp}`, establishment_id: loja.id, customer_id: comprador.id,
      items: [{ emporio_product_id: m2.emporio_product_id, presentation_id: pres.id, quantity: 1, unit_price: 500 }],
      payments: [{ kind: "fiado", amount: 500 }],
    } as Dado)) as Dado;
    if (!venda.ok) throw new Error(`venda: ${j(venda)}`);
    await recusaSemMudar("máquina da nota já vendida", nMaq, { code: "MACHINE_SOLD", status: 409, contem: m2.code });

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. a rota");
    const { withBearer } = await import("./_escopo-de-requisicao");
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const rota = await import("@/app/api/v1/emporio/received-invoices/[id]/undo-launch/route");
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ator.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const chamar = async (id: string, corpo: unknown) => {
      const req = new Request(`http://localhost/api/v1/emporio/received-invoices/${id}/undo-launch`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo),
      });
      const res = await withBearer(tok, (): Promise<Response> => rota.POST(req, { params: Promise.resolve({ id }) }));
      return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
    };
    const sem = await chamar(n5.id, {});
    check("sem reason: 422 no campo reason", sem.status === 422 && sem.corpo.error?.field === "reason", j(sem));
    const com = await chamar(n5.id, { reason: "pela rota" });
    check("com reason: 200 e a nota pendente", com.status === 200 && com.corpo.data?.status === "pendente", j(com));

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. estoque que ficaria negativo: segue o cancelar compra, que não recusa");
    const n8 = await soMercadoria("2027-03-10", pB);
    const presB = await prisma.productPresentation.findFirst({ where: { tenant_id: t.id, emporio_product_id: pB, archived_at: null } });
    const presBId =
      presB?.id ??
      ((await cat.criarApresentacaoAction(db, ator, pB, { name: "Peça", base_qty: 1, is_sealed_package: false })) as Dado).data.id;
    const v8 = (await V.venderAction(db, ator, {
      operation_key: `vd8-${stamp}`, establishment_id: loja.id, customer_id: comprador.id,
      items: [{ emporio_product_id: pB, presentation_id: presBId, quantity: 8, unit_price: 20 }],
      payments: [{ kind: "fiado", amount: 160 }],
    } as Dado)) as Dado;
    // Sem preço cadastrado a venda pode recusar; então a saída é gravada direto.
    if (!v8.ok) {
      const ep = await prisma.emporioProduct.findFirstOrThrow({ where: { id: pB } });
      await prisma.stockMovement.create({ data: { tenant_id: t.id, product_id: ep.product_id, establishment_id: loja.id, movement_type: "perda", quantity: 8, occurred_at: new Date() } });
    }
    const r8 = await desfazer(n8);
    check("desfaz mesmo com mercadoria já saída", r8.ok === true, j(r8));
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

  console.log(falhas === 0 ? "\n✅ M257 completo" : `\n❌ M257: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
