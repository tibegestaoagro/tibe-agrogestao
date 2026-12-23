import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M253: Módulo 39 (Empório), a ficha do fornecedor: "A pagar" e "Últimas compras e notas".
 * Roda: `npm run test:m253` (precisa do `openssl` e do Redis local).
 *
 * 1 nota só de despesa aparece no histórico e nas contas a pagar; 2 nota mista aparece uma vez, como compra;
 * 3 saldo parcial; 4 nota pendente com a marca; 5 papel restrito a uma loja não vê a outra; 6 outro fornecedor e
 * outro tenant não vazam; 7 os vinte mais recentes e os três primeiros itens.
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

console.log("🧾 M253: Módulo 39 (Empório), a ficha do fornecedor\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11224466");
const OUTRA = cnpjDeTeste("99886644");
const DEST = cnpjDeTeste("55668822");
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
  const despesas = await import("@/lib/actions/emporio-despesas");
  const ficha = await import("@/lib/actions/emporio-fornecedor-ficha");

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M253 ${rotulo} ${stamp}`, document: `M253${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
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
        data: { tenant_id: tenantId, name: `M253 ${nome}`, email: `m253-${nome}-${stamp}@teste.local`, password_hash: "sem-senha", role, ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}) },
      });
      usuarios.push(u.id);
      return { id: u.id as string, role: u.role as Dado };
    };

    const { t, db } = await mkTenant("a");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M253", document: DEST } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M253", company_id: empresa.id } });
    const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja B M253", company_id: empresa.id } });
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta M253", bank: "Banco M253" } });
    const dono = await mkUser(t.id, "dono", undefined, "OWNER");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    const caixa = await mkUser(t.id, "caixa", "caixa");
    for (const u of [gestor, vendedor, caixa]) {
      await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: u.id, establishment_id: lojaA.id } });
    }
    await resetLoginRateLimit("emporio-nfe", dono.id);
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M253" } });
    const produto = (await cat.criarProdutoEmporioAction(db, dono, { name: "Produto M253", category_id: categoria.id, base_unit: "unidade" })) as Dado;
    if (!produto.ok) throw new Error(`produto: ${j(produto)}`);

    let seq = 7000;
    const importar = async (itens: ItemDeTeste[]) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M253 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens,
        assinar: assinarCom(pki.emitente),
      }).xml;
      const r = (await notas.importarNotaAction(db, dono, { file_name: `n${numero}.xml`, content: xml })) as Dado;
      if (!r.ok) throw new Error(`importar ${numero}: ${j(r)}`);
      return r.data as Dado;
    };
    const prazo = (...parcelas: [string, number][]) => ({ kind: "parcelas" as const, installments: parcelas.map(([d, amount]) => ({ due_date: dia(d), amount })) });
    const lancar = async (nota: Dado, over: Dado) => {
      const r = (await notas.lancarNotaAction(db, dono, nota.id, { establishment_id: lojaA.id, purchased_at: hoje, received: true, cost_center_id: centro, items: [], ...over })) as Dado;
      if (!r.ok) throw new Error(`lançar ${nota.number}: ${j(r)}`);
      return r.data as Dado;
    };
    const aPagar = async (ator: Dado, fornecedor: string, cliente: Dado = db) => (await ficha.lerAPagarDoFornecedorAction(cliente, ator, fornecedor)) as Dado;
    const historico = async (ator: Dado, fornecedor: string, cliente: Dado = db) => (await ficha.listarComprasENotasDoFornecedorAction(cliente, ator, fornecedor)) as Dado;

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. nota só de despesa, lançada na loja A");
    const nDespesa = await importar([1, 2, 3, 4, 5].map((i) => ({ codigo: `D-${i}`, cfop: "1653", valor: 2000, descricao: `Item de consumo ${i}` }) as ItemDeTeste));
    const fornecedor = nDespesa.supplier.id as string;
    await lancar(nDespesa, { items: [1, 2, 3, 4, 5].map((item_number) => ({ item_number, destination: "despesa" })), payment: prazo(["2027-03-10", 40], ["2027-01-10", 60]) });
    check("não criou compra nenhuma", (await prisma.emporioPurchase.count({ where: { tenant_id: t.id } })) === 0);
    const h1 = await historico(dono, fornecedor);
    const linha = h1.data?.[0];
    check("a nota de despesa está no histórico", h1.data?.length === 1 && linha.situacao === "despesa" && linha.nota?.number === nDespesa.number, j(h1));
    check("com a loja, o total da nota e o dia da emissão", linha?.establishment_name === lojaA.name && linha.total === 100 && /^\d{4}-\d{2}-\d{2}$/.test(linha.date), j(linha));
    check("três primeiros itens e mais 2", linha?.itens.length === 3 && linha.mais_itens === 2, j(linha));
    const p1 = await aPagar(dono, fornecedor);
    check("as duas contas dela estão em A pagar, da que vence primeiro", p1.data?.contas.length === 2 && p1.data.contas[0].due_date === "2027-01-10" && p1.data.contas[1].due_date === "2027-03-10", j(p1));
    check("com o total", p1.data?.total === 100, j(p1.data?.total));

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. nota mista, com compra");
    const nMista = await importar([
      { codigo: "M-1", cfop: "1102", valor: 30000 },
      { codigo: "M-2", cfop: "1653", valor: 5000 },
    ]);
    const lancada = await lancar(nMista, {
      items: [{ item_number: 1, destination: "mercadoria", emporio_product_id: produto.data.id }, { item_number: 2, destination: "despesa" }],
      payment: prazo(["2027-02-10", 350]),
    });
    const h2 = await historico(dono, fornecedor);
    const daMista = (h2.data ?? []).filter((l: Dado) => l.nota?.id === nMista.id);
    check("aparece uma vez só, como a compra, com o número da nota", daMista.length === 1 && daMista[0].id === lancada.launch.purchase.id && daMista[0].situacao === "recebida" && daMista[0].nota.number === nMista.number, j(daMista));
    check("duas linhas no histórico", h2.data?.length === 2, j(h2.data?.length));
    const p2 = await aPagar(dono, fornecedor);
    const daCompra = p2.data?.contas.find((c: Dado) => c.conta === `Compra, NF ${nMista.number}`);
    check("a conta da compra entra em A pagar, com o número da nota", daCompra?.open_amount === 300 && p2.data.contas.length === 4 && p2.data.total === 450, j(p2));

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. baixa parcial");
    const pago = (await despesas.pagarDespesasAction(db, dono, {
      entry_ids: [daCompra.entry_id],
      from: { bank_account_id: conta.id },
      valores: [{ entry_id: daCompra.entry_id, amount: 120 }],
      confirmar_saldo_negativo: true,
    })) as Dado;
    check("pagou 120 dos 300", pago.ok === true, j(pago));
    const p3 = await aPagar(dono, fornecedor);
    check("mostra o saldo em aberto (180), não o valor cheio", p3.data?.contas.find((c: Dado) => c.entry_id === daCompra.entry_id)?.open_amount === 180 && p3.data.total === 330, j(p3));

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. nota pendente");
    const nPendente = await importar([{ codigo: "P-1", cfop: "1102", valor: 700 }]);
    const h4 = await historico(dono, fornecedor);
    const pendente = h4.data?.find((l: Dado) => l.id === nPendente.id);
    check("a pendente aparece, marcada para lançar, sem conta", pendente?.situacao === "falta_lancar" && pendente.abre_a_nota === true && pendente.total === 7 && (await aPagar(dono, fornecedor)).data.contas.length === 4, j(pendente));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. quem só vê a loja A não vê a loja B");
    const nB = await importar([{ codigo: "B-1", cfop: "1653", valor: 9000 }]);
    await lancar(nB, { establishment_id: lojaB.id, items: [{ item_number: 1, destination: "despesa" }], payment: prazo(["2027-04-10", 90]) });
    const nBc = await importar([{ codigo: "B-2", cfop: "1102", valor: 8000 }]);
    const compraB = await lancar(nBc, { establishment_id: lojaB.id, items: [{ item_number: 1, destination: "mercadoria", emporio_product_id: produto.data.id }], payment: prazo(["2027-05-10", 80]) });
    const hDono = await historico(dono, fornecedor);
    check("o dono vê as duas lojas", hDono.data?.some((l: Dado) => l.id === nB.id) && hDono.data.some((l: Dado) => l.id === compraB.launch.purchase.id), j(hDono.data?.length));
    const hGestor = await historico(gestor, fornecedor);
    check("o gestor vê a despesa e a compra da loja dele", hGestor.data?.some((l: Dado) => l.id === nDespesa.id) && hGestor.data.some((l: Dado) => l.nota?.id === nMista.id), j(hGestor));
    check("e nada da loja B", hGestor.data?.length === 2 && hGestor.data.every((l: Dado) => l.establishment_name === lojaA.name), j(hGestor.data?.map((l: Dado) => [l.situacao, l.establishment_name])));
    check("o gestor não vê a pendente nem abre a nota", !hGestor.data?.some((l: Dado) => l.situacao === "falta_lancar") && hGestor.data?.every((l: Dado) => l.abre_a_nota === false), j(hGestor));
    const pDono = await aPagar(dono, fornecedor);
    const pGestor = await aPagar(gestor, fornecedor);
    check("A pagar: o dono soma as duas lojas, o gestor só a dele", pDono.data?.total === 500 && pGestor.data?.total === 330 && pGestor.data.contas.every((c: Dado) => c.establishment_name === lojaA.name), j([pDono.data?.total, pGestor.data]));
    const hVend = await historico(vendedor, fornecedor);
    check("o vendedor vê só a compra da loja dele (sem despesa e sem pendente)", hVend.data?.length === 1 && hVend.data[0].nota?.id === nMista.id, j(hVend));
    const pVend = await aPagar(vendedor, fornecedor);
    check("e não lê o A pagar", pVend.ok === false && pVend.status === 403, j(pVend));
    const hCaixa = await historico(caixa, fornecedor);
    check("o caixa não lê o histórico", hCaixa.ok === false && hCaixa.status === 403, j(hCaixa));

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. outro fornecedor e outro tenant");
    const outro = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "Outro Ficticio M253" } });
    const avulsa = (await despesas.criarContaAvulsaAction(db, dono, {
      establishment_id: lojaA.id, description: "Conta do outro", amount: 11, due_date: dia("2027-06-10"), status: "pending", emporio_supplier_id: outro.id, cost_center_id: centro,
    })) as Dado;
    check("a conta do outro fornecedor nasceu", avulsa.ok === true, j(avulsa));
    const pOutro = await aPagar(dono, outro.id);
    check("o outro vê só a dele, com a descrição", pOutro.data?.contas.length === 1 && pOutro.data.contas[0].conta === "Conta do outro" && pOutro.data.total === 11, j(pOutro));
    check("e a dele não entra no primeiro", (await aPagar(dono, fornecedor)).data.total === 500);
    const hOutro = await historico(dono, outro.id);
    check("o histórico do outro está vazio", hOutro.ok && hOutro.data.length === 0, j(hOutro));
    const hVazio = await historico(dono, "");
    check("sem fornecedor, não devolve tudo", hVazio.ok && hVazio.data.length === 0, j(hVazio));
    const b = await mkTenant("b");
    const donoB = await mkUser(b.t.id, "donob", undefined, "OWNER");
    const pB = await aPagar(donoB, fornecedor, b.db);
    const hB = await historico(donoB, fornecedor, b.db);
    check("outro tenant, com o mesmo id, não vê nada", pB.ok && pB.data.contas.length === 0 && hB.ok && hB.data.length === 0, j([pB, hB]));

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. as vinte mais recentes");
    const ultimas: string[] = [];
    for (let i = 0; i < 20; i++) {
      const n = await importar([{ codigo: `V-${i}`, cfop: "1102", valor: 100 }]);
      await prisma.emporioReceivedInvoice.update({ where: { id: n.id }, data: { issued_at: new Date(Date.UTC(2030, 0, i + 1, 15)) } });
      ultimas.push(n.id);
    }
    const h7 = await historico(dono, fornecedor);
    check("vinte linhas, da mais nova para a mais antiga", h7.data?.length === 20 && h7.data[0].id === ultimas[19] && h7.data[19].id === ultimas[0] && h7.data[0].date === "2030-01-20", j(h7.data?.map((l: Dado) => l.date)));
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
        check("limpeza: o tenant apaga", (await prisma.emporioReceivedInvoice.count({ where: { tenant_id: id } })) === 0);
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 200));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M253 completo" : `\n❌ M253: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
