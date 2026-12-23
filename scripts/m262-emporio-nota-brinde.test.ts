import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M262: Módulo 39 (Empório), Q563 e Q564: o item fora do total da nota (o brinde) nunca entra no a pagar.
 * Roda: `npx tsx scripts/m262-emporio-nota-brinde.test.ts` (precisa do `openssl` e do Redis local).
 *
 * 1 cálculo e "Aplicar a todos"; 2 uso e consumo à vista; 3 a prazo; 4 matéria-prima e mercadoria recusadas;
 * 5 bonificação entra no estoque; 6 nota só com brindes.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";
import { calcularLancamento } from "../src/lib/emporio/nfe/lancamento";
import { aplicarATodos, type LinhaDoItem } from "../src/app/(dashboard)/emporio/compras/notas/_components/nota-lancamento";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🎁 M262: Módulo 39 (Empório): o brinde fora do total da nota\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223362");
const OUTRA_CA = cnpjDeTeste("99887762");
const DEST = cnpjDeTeste("55667762");
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Um item de R$ 100,00 no total e um brinde de R$ 30,00 fora dele. */
const PAGO: ItemDeTeste = { codigo: "PAGO", valor: 10000 };
const BRINDE: ItemDeTeste = { codigo: "BRINDE", valor: 3000, indTot: "0" };

function partePura() {
  console.log("1. o cálculo e o Aplicar a todos");
  const z = { freight: 0, insurance: 0, other: 0, ipi: 0, icms_st: 0, discount: 0 };
  const items = [
    { item_number: 1, amount: 100, ...z, in_total: true },
    { item_number: 2, amount: 30, ...z, in_total: false },
  ];
  const despesa = calcularLancamento({ total_invoice: 100, items }, new Map([[1, "despesa" as const], [2, "despesa" as const]]));
  check("brinde como despesa vale zero", despesa.a_pagar_cent === 10000 && despesa.despesa_cent === 10000 && despesa.itens[1].valor_cent === 0, j(despesa));
  const ajuste = calcularLancamento({ total_invoice: 100.07, items }, new Map([[1, "despesa" as const], [2, "despesa" as const]]));
  check("a diferença da nota não cai no brinde", ajuste.a_pagar_cent === 10007 && ajuste.itens[1].valor_cent === 0, j(ajuste));

  const linha = (produto: string): LinhaDoItem => ({ escolha: "", classe: "", produto, apresentacao: "base" });
  const linhas = { 1: linha("p1"), 2: linha("p2"), 3: linha("p3") };
  const fora = new Set([2]);
  for (const escolha of ["materia_prima", "mercadoria"] as const) {
    const r = aplicarATodos({ ...linhas, 1: { ...linhas[1], escolha } }, 1, fora);
    check(
      `aplicar ${escolha}: o brinde fica em Bonificação e guarda o produto`,
      r[1].escolha === escolha && r[2].escolha === "bonificacao" && r[2].classe === "" && r[2].produto === "p2" && r[3].escolha === escolha,
      j(r),
    );
  }
  const uso = aplicarATodos({ ...linhas, 1: { ...linhas[1], escolha: "uso_consumo", classe: "st" } }, 1, fora);
  check("aplicar uso e consumo: copia escolha e classe no brinde", uso[2].escolha === "uso_consumo" && uso[2].classe === "st", j(uso));
}

async function main() {
  partePura();

  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const E = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const notas = await import("@/lib/actions/emporio-notas");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const t = await prisma.tenant.create({
      data: { name: `M262 ${stamp}`, document: `M262${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M262", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M262", company_id: empresa.id } });
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta M262", bank: "Banco M262" } });
    const bcrypt = (await import("bcryptjs")).default;
    const dono = await prisma.user.create({
      data: { tenant_id: t.id, name: "M262 dono", email: `m262-dono-${stamp}@teste.local`, password_hash: await bcrypt.hash("senha-de-teste-m262", 4), role: "OWNER" },
    });
    usuarios.push(dono.id);
    await resetLoginRateLimit("emporio-nfe", dono.id);
    const ator = { id: dono.id, role: dono.role };
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M262" } });
    const mkProduto = async (nome: string) => {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      return r.data.id as string;
    };
    const pPago = await mkProduto("Pago M262");
    const pBrinde = await mkProduto("Brinde M262");

    let seq = 8200;
    const importar = async (itens: ItemDeTeste[], extra: { duplicatas?: { numero: string; vencimento: string; valor: number }[] } = {}) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M262 Ltda", ie: "123456789" },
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
    const lancar = async (nota: Dado, items: Dado[], over: Dado = {}) =>
      (await notas.lancarNotaAction(db, ator, nota.id, {
        establishment_id: loja.id, purchased_at: hoje, received: true, items, confirmar_saldo_negativo: true, ...over,
      })) as Dado;
    const vista = { kind: "a_vista" as const, paid_from: { bank_account_id: conta.id } };
    const uso = (item_number: number) => ({ item_number, destination: "despesa", consumption_class: "tributado" });
    const compra = (item_number: number, destination: string, produto: string) => ({ item_number, destination, emporio_product_id: produto });

    const centavosDe = (xs: { amount: unknown }[]) => xs.map((x) => Math.round(Number(x.amount) * 100)).sort((a, b) => a - b).join(",");
    const dinheiro = async () => ({
      contas: centavosDe(await P.financialEntry.findMany({ where: { tenant_id: t.id }, select: { amount: true } })),
      baixas: centavosDe(await P.financialPayment.findMany({ where: { tenant_id: t.id }, select: { amount: true } })),
      movimentos: centavosDe(await P.cashMovement.findMany({ where: { tenant_id: t.id }, select: { amount: true } })),
    });
    const retrato = async () =>
      j({
        ...(await dinheiro()),
        compras: await P.emporioPurchase.count({ where: { tenant_id: t.id } }),
        estoque: await P.stockMovement.count({ where: { tenant_id: t.id } }),
        notas: await P.emporioReceivedInvoice.findMany({ where: { tenant_id: t.id }, select: { id: true, status: true }, orderBy: { id: "asc" } }),
        historico: await P.emporioAuditLog.count({ where: { tenant_id: t.id } }),
      });
    /** O que um lançamento acrescentou de dinheiro: compara antes e depois. */
    const novos = (antes: string, depois: string) => {
      const sobra = depois ? depois.split(",") : [];
      for (const v of antes ? antes.split(",") : []) sobra.splice(sobra.indexOf(v), 1);
      return sobra.join(",");
    };
    const pagouCem = async (nome: string, agir: () => Promise<Dado>, pago: boolean) => {
      const antes = await dinheiro();
      const r = await agir();
      check(`${nome}: lança`, r.ok === true, j(r));
      const depois = await dinheiro();
      check(`${nome}: uma conta de R$ 100,00`, novos(antes.contas, depois.contas) === "10000", j([antes, depois]));
      const esperado = pago ? "10000" : "";
      check(
        `${nome}: ${pago ? "um pagamento de R$ 100,00" : "nenhum pagamento"}`,
        novos(antes.baixas, depois.baixas) === esperado && novos(antes.movimentos, depois.movimentos) === esperado,
        j([antes, depois]),
      );
    };

    console.log("\n2. os dois como uso e consumo, à vista");
    const n2 = await importar([PAGO, BRINDE]);
    check("o total da nota é R$ 100,00 e o brinde fica fora", n2.total_invoice === 100 && n2.items[1].in_total === false, j([n2.total_invoice, n2.items]));
    await pagouCem("uso e consumo à vista", () => lancar(n2, [uso(1), uso(2)], { cost_center_id: centro, payment: vista }), true);

    console.log("\n3. a prazo, com a parcela da nota");
    const n3 = await importar([PAGO, BRINDE], { duplicatas: [{ numero: "001", vencimento: "2027-03-10", valor: 10000 }] });
    const parcelas = { kind: "parcelas" as const, installments: n3.installments.map((p: Dado) => ({ due_date: new Date(p.due_date), amount: p.amount })) };
    await pagouCem("uso e consumo a prazo", () => lancar(n3, [uso(1), uso(2)], { cost_center_id: centro, payment: parcelas }), false);

    console.log("\n4. o brinde como matéria-prima ou mercadoria");
    const n4 = await importar([PAGO, BRINDE]);
    const frase = "O item 2 não entra no total da nota. Escolha Bonificação.";
    for (const destino of ["materia_prima", "mercadoria"]) {
      const antes = await retrato();
      const r = await lancar(n4, [compra(1, destino, pPago), compra(2, destino, pBrinde)], { payment: vista });
      check(
        `${destino}: 422 no destino do item`,
        r.ok === false && r.status === 422 && r.code === "VALIDATION_ERROR" && r.field === "items.1.destination" && r.message === frase,
        j(r),
      );
      check(`${destino}: nada gravado`, antes === (await retrato()));
    }
    const invertido = await lancar(n4, [compra(2, "mercadoria", pBrinde), compra(1, "mercadoria", pPago)], { payment: vista });
    check("o caminho segue a ordem do corpo enviado", invertido.field === "items.0.destination" && invertido.message === frase, j(invertido));

    console.log("\n5. o brinde como Bonificação");
    await pagouCem("bonificação", () => lancar(n4, [compra(1, "mercadoria", pPago), compra(2, "bonificacao", pBrinde)], { payment: vista }), true);
    const entrou = await P.stockMovement.findMany({ where: { tenant_id: t.id, canceled_at: null }, select: { quantity: true } });
    const daCompra = await P.emporioPurchaseItem.findMany({ where: { tenant_id: t.id, purchase: { canceled_at: null } }, select: { emporio_product_id: true, item_total: true } });
    const total = (p: string) => daCompra.filter((i: Dado) => i.emporio_product_id === p).map((i: Dado) => Number(i.item_total));
    check("o pago custa R$ 100,00 e o brinde, zero", j([total(pPago), total(pBrinde)]) === j([[100], [0]]), j(daCompra));
    check("os dois itens entraram no estoque", entrou.length === 2 && entrou.every((m: Dado) => Number(m.quantity) === 1), j(entrou));

    const mista = await importar([PAGO, BRINDE]);
    const lm = await lancar(mista, [compra(1, "mercadoria", pPago), uso(2)], { cost_center_id: centro, payment: vista });
    check("mercadoria com brinde em uso e consumo: a nota é só compra", lm.ok === true && lm.data.launched_as === "compra", j(lm));

    console.log("\n6. nota só com brindes, à vista");
    const soBrindes: ItemDeTeste[] = [{ ...PAGO, indTot: "0" }, BRINDE];
    for (const [nome, itens, over] of [
      ["uso e consumo", [uso(1), uso(2)], { cost_center_id: centro }],
      ["bonificação", [compra(1, "bonificacao", pPago), compra(2, "bonificacao", pBrinde)], {}],
    ] as [string, Dado[], Dado][]) {
      const nota = await importar(soBrindes);
      const antes = await retrato();
      const comPagamento = await lancar(nota, itens, { ...over, payment: vista });
      check(`${nome}: com pagamento à vista, 422 em payment`, comPagamento.ok === false && comPagamento.field === "payment", j(comPagamento));
      check(`${nome}: nada gravado`, antes === (await retrato()));
      const d0 = j(await dinheiro());
      const r = await lancar(nota, itens, over);
      check(`${nome}: sem pagamento, lança`, r.ok === true && r.data.status === "lancada" && r.data.launched_as === (nome === "bonificação" ? "compra" : "despesa"), j(r));
      check(`${nome}: nenhuma conta, pagamento ou movimento novo`, d0 === j(await dinheiro()), j([d0, await dinheiro()]));
    }

    console.log("\n7. a sugestão não propõe o que o servidor recusa");
    const EAN = "7891000100301";
    const embalagem = await P.productPresentation.create({ data: { tenant_id: t.id, emporio_product_id: pBrinde, name: "Frasco", base_qty: 1, barcode: EAN } });
    const ensina = await importar([{ codigo: "LEMBRA", valor: 5000 }, { codigo: "GASTO", valor: 1000 }]);
    const ensinada = await lancar(ensina, [compra(1, "materia_prima", pPago), uso(2)], { cost_center_id: centro, payment: vista });
    check("o vínculo foi gravado", ensinada.ok === true, j(ensinada));
    const n7 = await importar([
      { codigo: "LEMBRA", valor: 10000 },
      { codigo: "LEMBRA", valor: 3000, indTot: "0" },
      { codigo: "NOVO1", ean: EAN, valor: 10000 },
      { codigo: "NOVO2", ean: EAN, valor: 3000, indTot: "0" },
      { codigo: "GASTO", valor: 3000, indTot: "0" },
    ]);
    const sug = (n: number) => n7.items.find((i: Dado) => i.item_number === n).suggestion;
    check("vínculo, dentro do total: matéria-prima", sug(1).source === "vinculo" && sug(1).destination === "materia_prima", j(sug(1)));
    check(
      "vínculo, fora do total: bonificação, com o produto",
      sug(2).source === "vinculo" && sug(2).destination === "bonificacao" && sug(2).emporio_product_id === pPago,
      j(sug(2)),
    );
    check("código de barras, dentro do total: mercadoria", sug(3).source === "ean" && sug(3).destination === "mercadoria", j(sug(3)));
    check(
      "código de barras, fora do total: bonificação, com produto e embalagem",
      sug(4).source === "ean" && sug(4).destination === "bonificacao" && sug(4).emporio_product_id === pBrinde && sug(4).presentation_id === embalagem.id,
      j(sug(4)),
    );
    check("uso e consumo fora do total continua sugerido", sug(5).destination === "despesa" && sug(5).consumption_class === "tributado", j(sug(5)));
    // O mesmo código no item pago e no brinde: o vínculo fica com o pago, mesmo com um CFOP que não diz o destino.
    const FORA_DA_TABELA = { cfop: "5949" };
    const repetido = await importar([{ codigo: "REPETE", valor: 10000, ...FORA_DA_TABELA }, { codigo: "REPETE", valor: 3000, indTot: "0", ...FORA_DA_TABELA }]);
    const lancado = await lancar(repetido, [compra(1, "materia_prima", pPago), compra(2, "bonificacao", pPago)], { payment: vista });
    check("código repetido, pago e brinde: lança", lancado.ok === true, j(lancado));
    const soBrinde = await importar([{ codigo: "PAGA", valor: 10000 }, { codigo: "SOBRINDE", valor: 3000, indTot: "0", ...FORA_DA_TABELA }]);
    const lancado2 = await lancar(soBrinde, [compra(1, "mercadoria", pPago), compra(2, "bonificacao", pBrinde)], { payment: vista });
    check("código só do brinde: lança", lancado2.ok === true, j(lancado2));
    const seguinte = await importar([{ codigo: "REPETE", valor: 10000, ...FORA_DA_TABELA }, { codigo: "SOBRINDE", valor: 3000, ...FORA_DA_TABELA }]);
    check(
      "na nota seguinte o item pago não vem como Bonificação",
      seguinte.items[0].suggestion.destination === "materia_prima" && seguinte.items[1].suggestion.destination === "mercadoria",
      j(seguinte.items.map((i: Dado) => i.suggestion)),
    );

    // O brinde de verdade, dentro do total e com CFOP que não diz o destino: continua lembrado como Bonificação.
    const amostra = await importar([{ codigo: "PAGA", valor: 10000 }, { codigo: "AMOSTRA", valor: 3000, ...FORA_DA_TABELA }]);
    const lancado3 = await lancar(amostra, [compra(1, "mercadoria", pPago), compra(2, "bonificacao", pBrinde)], { payment: vista });
    check("amostra dentro do total: lança", lancado3.ok === true, j(lancado3));
    // O código já lembrado não muda por causa de um brinde fora do total em outra nota.
    const soltos = await importar([{ codigo: "PAGA", valor: 10000 }, { codigo: "REPETE", valor: 3000, indTot: "0", ...FORA_DA_TABELA }]);
    const lancado4 = await lancar(soltos, [compra(1, "mercadoria", pPago), compra(2, "bonificacao", pBrinde)], { payment: vista });
    check("brinde de código já lembrado: lança", lancado4.ok === true, j(lancado4));
    const depois = await importar([{ codigo: "AMOSTRA", valor: 3000, ...FORA_DA_TABELA }, { codigo: "REPETE", valor: 10000, ...FORA_DA_TABELA }]);
    check("a amostra dentro do total volta como Bonificação", depois.items[0].suggestion.destination === "bonificacao", j(depois.items[0].suggestion));
    check(
      "o código lembrado continua com o destino e o produto do item pago",
      depois.items[1].suggestion.destination === "materia_prima" && depois.items[1].suggestion.emporio_product_id === pPago,
      j(depois.items[1].suggestion),
    );

    const n7c = await importar([{ codigo: "SEM1", cfop: "1102", valor: 10000 }, { codigo: "SEM2", cfop: "1102", valor: 3000, indTot: "0" }]);
    check(
      "CFOP: dentro do total mercadoria, fora bonificação",
      n7c.items[0].suggestion.destination === "mercadoria" && n7c.items[1].suggestion.source === "cfop" && n7c.items[1].suggestion.destination === "bonificacao",
      j(n7c.items.map((i: Dado) => i.suggestion)),
    );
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

  console.log(falhas === 0 ? "\n✅ M262 completo" : `\n❌ M262: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
