import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M258: Módulo 39 (Empório), Q542 a Q544: os destinos do item da nota (Uso e consumo, Matéria-prima, Outra despesa).
 * Roda: `npm run test:m258` (precisa do `openssl` e do Redis local).
 *
 * 1 a tabela de CFOP; 2 matéria-prima no cálculo; 3 a ordem da sugestão; 4 a escolha volta na nota seguinte;
 * 5 matéria-prima com o mesmo saldo e custo da mercadoria; 6 nota mista com os cinco casos; 7 recusas;
 * 8 produto criado como insumo e as rotas; 9 document_kind e as frases do CT-e; 10 desfazer, voltar e relançar.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";
import { cfopDeEntradaSugerido, sugestaoPeloCfop } from "../src/lib/emporio/nfe/destino";
import { calcularLancamento } from "../src/lib/emporio/nfe/lancamento";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧴 M258: Módulo 39 (Empório): uso e consumo, matéria-prima e outra despesa na nota recebida\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223358");
const OUTRA_CA = cnpjDeTeste("99887758");
const DEST = cnpjDeTeste("55667758");
const EAN_REVENDA = "7891000100301";
const EAN_INSUMO = "7891000100400";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const soma = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

/** [destino, classe, pede a classe] */
type Esperado = ["mercadoria" | "despesa" | "bonificacao", "tributado" | "st" | null, boolean];

function partePura() {
  console.log("1. a tabela de CFOP (Q543)");
  const M: Esperado = ["mercadoria", null, false];
  const T: Esperado = ["despesa", "tributado", false];
  const S: Esperado = ["despesa", "st", false];
  const O: Esperado = ["despesa", null, false];
  const B: Esperado = ["bonificacao", null, false];
  const tabela: [string[], Record<string, Esperado>][] = [
    [["1", "2"], { "101": M, "102": M, "118": M, "120": M, "122": M, "401": M, "403": M, "407": S, "556": T, "252": O, "253": O, "303": O, "653": O, "910": B }],
    [["5", "6"], {
      "101": T, "102": T, "401": S, "403": S, "405": S, "351": O, "352": O, "353": O, "354": O, "355": O, "356": O, "357": O,
      "359": O, "360": O, "653": O, "656": O, "667": O, "910": B,
    }],
  ];
  const erradas: string[] = [];
  let total = 0;
  for (const [frentes, linhas] of tabela) {
    for (const frente of frentes) {
      for (const [fim, esperado] of Object.entries(linhas)) {
        if (`${frente}${fim}` === "6405") continue;
        for (const cfop of [`${frente}${fim}`, `${frente}.${fim}`]) {
          total += 1;
          const r = sugestaoPeloCfop(cfop);
          if (!r || r.destino !== esperado[0] || r.classe !== esperado[1] || r.pede_classe !== esperado[2]) erradas.push(`${cfop}: ${j(r)}`);
        }
      }
    }
  }
  check(`os ${total} códigos da tabela, com e sem ponto`, erradas.length === 0, erradas.slice(0, 5).join("; "));
  for (const cfop of ["6405", "6.405"]) {
    const r = sugestaoPeloCfop(cfop);
    check(`${cfop} é Uso e consumo e pede a classe`, r?.destino === "despesa" && r.classe === null && r.pede_classe === true, j(r));
  }
  const conhecido = sugestaoPeloCfop("5.353");
  check("5.353 (frete) é Outra despesa", conhecido?.destino === "despesa" && conhecido.classe === null && !conhecido.pede_classe, j(conhecido));
  check("desconhecido, curto, vazio ou de outra frente: sem sugestão", ["5949", "1999", "510", "", "7102"].every((c) => sugestaoPeloCfop(c) === null));
  check(
    "Q544: CFOP de entrada sugerido",
    cfopDeEntradaSugerido("5102", "tributado") === "1.556" && cfopDeEntradaSugerido("6.405", "st") === "2.407" && cfopDeEntradaSugerido("5102", null) === null,
  );

  console.log("\n2. matéria-prima no cálculo");
  const z = { freight: 0, insurance: 0, other: 0, ipi: 0, icms_st: 0, discount: 0, in_total: true };
  const c = calcularLancamento(
    { total_invoice: 100, items: [{ item_number: 1, amount: 60, ...z }, { item_number: 2, amount: 40, ...z }] },
    new Map([[1, "materia_prima" as const], [2, "despesa" as const]]),
  );
  check("matéria-prima soma na compra", c.compra_cent === 6000 && c.despesa_cent === 4000 && c.a_pagar_cent === 10000, j(c));
  const neg = calcularLancamento({ total_invoice: 5, items: [{ item_number: 1, amount: 5, ...z, freight: 10 }] }, new Map([[1, "materia_prima" as const]]));
  check("valor menor que o frete também recusa na matéria-prima", neg.algum_valor_negativo === true && neg.primeiro_item_negativo === 1, j(neg));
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
  const { desfazerLancamentoDaNotaAction } = await import("@/lib/actions/emporio-notas-desfazer");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const t = await prisma.tenant.create({
      data: { name: `M258 ${stamp}`, document: `M258${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M258", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M258", company_id: empresa.id } });
    const bcrypt = (await import("bcryptjs")).default;
    const dono = await prisma.user.create({
      data: { tenant_id: t.id, name: "M258 dono", email: `m258-dono-${stamp}@teste.local`, password_hash: await bcrypt.hash("Senha-m258-teste", 4), role: "OWNER" },
    });
    usuarios.push(dono.id);
    await resetLoginRateLimit("emporio-nfe", dono.id);
    const ator = { id: dono.id, role: dono.role };
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M258" } });
    const mkProduto = async (nome: string, is_supply = false) => {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade", is_supply })) as Dado;
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      return r.data.id as string;
    };
    const pRevenda = await mkProduto("Revenda M258");
    const pInsumo = await mkProduto("Insumo M258", true);
    const pSemMarca = await mkProduto("Sem marca M258");
    const pGemeoA = await mkProduto("Gemeo revenda M258");
    const pGemeoB = await mkProduto("Gemeo materia M258", true);
    const mkEmb = (produto: string, barcode: string) =>
      P.productPresentation.create({ data: { tenant_id: t.id, emporio_product_id: produto, name: "Frasco", base_qty: 1, barcode } }) as Promise<{ id: string }>;
    const eRevenda = await mkEmb(pRevenda, EAN_REVENDA);
    await mkEmb(pInsumo, EAN_INSUMO);

    let seq = 5800;
    const importar = async (itens: ItemDeTeste[], extra: { duplicatas?: { numero: string; vencimento: string; valor: number }[] } = {}) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M258 Ltda", ie: "123456789" },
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
    const ler = async (id: string) => ((await notas.lerNotaAction(db, ator, id)) as Dado).data;
    const prazo = (valor: number) => ({ kind: "parcelas" as const, installments: [{ due_date: dia("2027-03-10"), amount: valor }] });
    const lancar = async (nota: Dado, items: Dado[], over: Dado = {}) =>
      (await notas.lancarNotaAction(db, ator, nota.id, { establishment_id: loja.id, purchased_at: hoje, received: true, items, ...over })) as Dado;
    const sug = (nota: Dado, n: number) => nota.items.find((i: Dado) => i.item_number === n)?.suggestion;
    const eh = (s: Dado, destino: string | null, classe: string | null, pede: boolean, fonte: string | null) =>
      s?.destination === destino && s.consumption_class === classe && s.asks_consumption_class === pede && s.source === fonte;

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. a ordem da sugestão");
    const nCfop = await importar([
      { codigo: "F1", cfop: "5102", valor: 100 },
      { codigo: "F2", cfop: "5405", valor: 100 },
      { codigo: "F3", cfop: "5656", valor: 100 },
      { codigo: "F4", cfop: "6405", valor: 100 },
      { codigo: "F5", cfop: "1102", valor: 100 },
      { codigo: "F6", cfop: "5910", valor: 100 },
      { codigo: "F7", cfop: "5949", valor: 100 },
      { codigo: "E1", cfop: "5102", ean: EAN_REVENDA, valor: 100 },
      { codigo: "E2", cfop: "5102", ean: EAN_INSUMO, valor: 100 },
      { codigo: "E3", cfop: "5910", ean: EAN_REVENDA, valor: 100 },
    ]);
    check("só CFOP 5.102: Uso e consumo Tributado", eh(sug(nCfop, 1), "despesa", "tributado", false, "cfop"), j(sug(nCfop, 1)));
    check("só CFOP 5.405: Uso e consumo ST", eh(sug(nCfop, 2), "despesa", "st", false, "cfop"), j(sug(nCfop, 2)));
    check("só CFOP 5.656: Outra despesa", eh(sug(nCfop, 3), "despesa", null, false, "cfop"), j(sug(nCfop, 3)));
    check("só CFOP 6.405: Uso e consumo que pede a classe", eh(sug(nCfop, 4), "despesa", null, true, "cfop"), j(sug(nCfop, 4)));
    check("só CFOP 1.102: mercadoria", eh(sug(nCfop, 5), "mercadoria", null, false, "cfop"), j(sug(nCfop, 5)));
    check("só CFOP 5.910: bonificação", eh(sug(nCfop, 6), "bonificacao", null, false, "cfop"), j(sug(nCfop, 6)));
    check("CFOP desconhecido: nada", eh(sug(nCfop, 7), null, null, false, null), j(sug(nCfop, 7)));
    check("código de barras vence o 5.102: mercadoria com o produto", eh(sug(nCfop, 8), "mercadoria", null, false, "ean") && sug(nCfop, 8).presentation_id === eRevenda.id, j(sug(nCfop, 8)));
    check("código de barras de insumo: matéria-prima", eh(sug(nCfop, 9), "materia_prima", null, false, "ean") && sug(nCfop, 9).emporio_product_id === pInsumo, j(sug(nCfop, 9)));
    check("código de barras com CFOP de bonificação: bonificação, com o produto", eh(sug(nCfop, 10), "bonificacao", null, false, "ean") && sug(nCfop, 10).emporio_product_id === pRevenda, j(sug(nCfop, 10)));

    const fornecedorId = nCfop.supplier.id as string;
    const vinculo = (supplier_code: string, destination: string, extra: Dado = {}) =>
      P.emporioSupplierItemLink.create({ data: { tenant_id: t.id, supplier_id: fornecedorId, supplier_code, destination, ...extra } });
    await vinculo("A1", "despesa"); // antigo, 5.102
    await vinculo("A2", "despesa"); // antigo, 5.405
    await vinculo("A3", "despesa"); // antigo, 5.656
    await vinculo("A4", "despesa"); // antigo, 6.405
    await vinculo("A5", "despesa"); // antigo, 1.102 (o CFOP não diz despesa)
    await vinculo("G1", "despesa", { consumption_class: "tributado" });
    await vinculo("G2", "despesa", { consumption_class: "nao_se_aplica" });
    await vinculo("G3", "mercadoria", { emporio_product_id: pSemMarca });
    const nVinc = await importar([
      { codigo: "A1", cfop: "5102", valor: 100 },
      { codigo: "A2", cfop: "5405", valor: 100 },
      { codigo: "A3", cfop: "5656", valor: 100 },
      { codigo: "A4", cfop: "6405", valor: 100 },
      { codigo: "A5", cfop: "1102", valor: 100 },
      { codigo: "G1", cfop: "5405", valor: 100 },
      { codigo: "G2", cfop: "5102", valor: 100 },
      { codigo: "G3", cfop: "5102", ean: EAN_INSUMO, valor: 100 },
    ]);
    check("vínculo antigo com 5.102 ganha Tributado", eh(sug(nVinc, 1), "despesa", "tributado", false, "vinculo"), j(sug(nVinc, 1)));
    check("vínculo antigo com 5.405 ganha ST", eh(sug(nVinc, 2), "despesa", "st", false, "vinculo"), j(sug(nVinc, 2)));
    check("vínculo antigo com 5.656 fica Outra despesa", eh(sug(nVinc, 3), "despesa", null, false, "vinculo"), j(sug(nVinc, 3)));
    check("vínculo antigo com 6.405 pede a classe", eh(sug(nVinc, 4), "despesa", null, true, "vinculo"), j(sug(nVinc, 4)));
    check("vínculo antigo com CFOP que não é despesa: Outra despesa", eh(sug(nVinc, 5), "despesa", null, false, "vinculo"), j(sug(nVinc, 5)));
    check("a classe gravada vale mais que o CFOP", eh(sug(nVinc, 6), "despesa", "tributado", false, "vinculo"), j(sug(nVinc, 6)));
    check("nao_se_aplica é Outra despesa, sem pedir", eh(sug(nVinc, 7), "despesa", null, false, "vinculo"), j(sug(nVinc, 7)));
    check("o vínculo vence o código de barras", eh(sug(nVinc, 8), "mercadoria", null, false, "vinculo") && sug(nVinc, 8).emporio_product_id === pSemMarca, j(sug(nVinc, 8)));

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. a Outra despesa escolhida num item 5.102 volta como Outra despesa");
    const nOutra1 = await importar([{ codigo: "O1", cfop: "5102", valor: 1000 }]);
    check("na primeira vez o CFOP diz Uso e consumo", eh(sug(nOutra1, 1), "despesa", "tributado", false, "cfop"), j(sug(nOutra1, 1)));
    const lOutra = await lancar(nOutra1, [{ item_number: 1, destination: "despesa" }], { cost_center_id: centro, payment: prazo(10) });
    check("lançou sem classe", lOutra.ok === true && lOutra.data.items[0].chosen.consumption_class === null, j(lOutra));
    const gItem = await P.emporioReceivedInvoiceItem.findFirst({ where: { invoice_id: nOutra1.id } });
    const gLink = await P.emporioSupplierItemLink.findFirst({ where: { supplier_id: fornecedorId, supplier_code: "O1" } });
    check("grava nao_se_aplica no item e no vínculo", gItem.consumption_class === "nao_se_aplica" && gLink.consumption_class === "nao_se_aplica", j([gItem.consumption_class, gLink.consumption_class]));
    const nOutra2 = await importar([{ codigo: "O1", cfop: "5102", valor: 1000 }]);
    check("na nota seguinte volta Outra despesa", eh(sug(nOutra2, 1), "despesa", null, false, "vinculo"), j(sug(nOutra2, 1)));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. matéria-prima com o mesmo saldo e custo da mercadoria");
    const gemeos = await importar([
      { codigo: "GA", cfop: "5102", valor: 10000, frete: 500, quantidade: "10.0000", valor_unitario: "10.00" },
      { codigo: "GB", cfop: "5102", valor: 10000, frete: 500, quantidade: "10.0000", valor_unitario: "10.00" },
    ]);
    const lG = await lancar(
      gemeos,
      [{ item_number: 1, destination: "mercadoria", emporio_product_id: pGemeoA }, { item_number: 2, destination: "materia_prima", emporio_product_id: pGemeoB }],
      { payment: prazo(210) },
    );
    check("lançou como compra", lG.ok === true && lG.data.launched_as === "compra", j(lG));
    const linhas = await P.emporioPurchaseItem.findMany({ where: { purchase_id: lG.data?.launch?.purchase?.id } });
    const lA = linhas.find((l: Dado) => l.emporio_product_id === pGemeoA);
    const lB = linhas.find((l: Dado) => l.emporio_product_id === pGemeoB);
    check(
      "mesmo valor, frete e custo unitário (10,50)",
      Number(lB?.item_total) === 100 && Number(lA?.item_total) === 100 && Number(lB?.freight_share) === 5 && Number(lB?.unit_cost) === 10.5 && Number(lA?.unit_cost) === 10.5,
      j(linhas),
    );
    const movs = await P.stockMovement.findMany({ where: { purchase_id: lG.data?.launch?.purchase?.id } });
    check("os dois entraram no estoque com a mesma quantidade", movs.length === 2 && movs.every((m: Dado) => Number(m.quantity) === 10), j(movs.map((m: Dado) => Number(m.quantity))));
    check("a compra vale a nota (210,00)", lG.data?.launch?.purchase?.total === 210, j(lG.data?.launch?.purchase));

    const nSoMp = await importar([{ codigo: "MP", cfop: "5102", valor: 1000 }]);
    const lSoMp = await lancar(nSoMp, [{ item_number: 1, destination: "materia_prima", emporio_product_id: pSemMarca }], { payment: prazo(10) });
    check("nota só de matéria-prima é compra", lSoMp.ok === true && lSoMp.data.launched_as === "compra" && lSoMp.data.launch.purchase.total === 10, j(lSoMp));
    check("e não muda o is_supply do produto que já existia", (await P.emporioProduct.findFirst({ where: { id: pSemMarca } })).is_supply === false);
    const listaMp = (await notas.listarNotasAction(db, ator, { status: "lancada" })) as Dado;
    check("a lista também diz compra", listaMp.data.linhas.find((x: Dado) => x.id === nSoMp.id)?.launched_as === "compra", j(listaMp.data.linhas.map((x: Dado) => x.launched_as)));

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. nota mista com os cinco casos");
    const mista = await importar([
      { codigo: "X1", cfop: "5102", valor: 1100 },
      { codigo: "X2", cfop: "5405", valor: 2200 },
      { codigo: "X3", cfop: "5656", valor: 3300 },
      { codigo: "X4", cfop: "5102", valor: 4400 },
      { codigo: "X5", cfop: "5102", valor: 5500 },
      { codigo: "X6", cfop: "5910", valor: 600 },
    ]);
    const cinco = [
      { item_number: 1, destination: "despesa", consumption_class: "tributado" },
      { item_number: 2, destination: "despesa", consumption_class: "st" },
      { item_number: 3, destination: "despesa", consumption_class: null },
      { item_number: 4, destination: "materia_prima", emporio_product_id: pInsumo },
      { item_number: 5, destination: "mercadoria", emporio_product_id: pRevenda },
      { item_number: 6, destination: "bonificacao", emporio_product_id: pRevenda },
    ];
    // vNF 171,00 = tudo; a bonificação (6,00) não se paga.
    const lM = await lancar(mista, cinco, { cost_center_id: centro, payment: prazo(165) });
    check("lançou como compra e despesa", lM.ok === true && lM.data.launched_as === "compra_e_despesa", j(lM));
    const contas = lM.data?.launch?.entries ?? [];
    check("as contas somam o total a pagar (165,00)", soma(contas.map((e: Dado) => e.amount)) === 165, j(contas.map((e: Dado) => [e.description, e.amount])));
    check(
      "despesa 66,00 e compra 99,00",
      soma(contas.filter((e: Dado) => String(e.description).startsWith("NF ")).map((e: Dado) => e.amount)) === 66 && lM.data?.launch?.purchase?.total === 99,
      j([contas, lM.data?.launch?.purchase]),
    );
    const escolha = (lM.data?.items ?? []).map((i: Dado) => `${i.chosen?.destination}:${i.chosen?.consumption_class}`).join(" ");
    check("chosen traz destino e classe", escolha === "despesa:tributado despesa:st despesa:null materia_prima:null mercadoria:null bonificacao:null", escolha);
    const gravadas = (await P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: mista.id }, orderBy: { item_number: "asc" } })).map((i: Dado) => i.consumption_class);
    check("no item: tributado, st, nao_se_aplica e nulo nos outros", j(gravadas) === j(["tributado", "st", "nao_se_aplica", null, null, null]), j(gravadas));
    const doVinculo = (await P.emporioSupplierItemLink.findMany({ where: { supplier_id: fornecedorId, supplier_code: { in: ["X1", "X2", "X3", "X4", "X5", "X6"] } }, orderBy: { supplier_code: "asc" } })).map((l: Dado) => l.consumption_class);
    check("e o vínculo guarda o mesmo", j(doVinculo) === j(gravadas), j(doVinculo));

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. recusas");
    const nR = await importar([{ codigo: "R1", cfop: "5102", valor: 1000 }]);
    for (const destino of ["mercadoria", "materia_prima", "bonificacao"]) {
      const r = await lancar(nR, [{ item_number: 1, destination: destino, emporio_product_id: pRevenda, consumption_class: "st" }], { payment: prazo(10) });
      check(`classe com destino ${destino}: 422 em items`, r.ok === false && r.status === 422 && r.field === "items", j(r));
    }
    const rInv = await lancar(nR, [{ item_number: 1, destination: "despesa", consumption_class: "nao_se_aplica" }], { cost_center_id: centro, payment: prazo(10) });
    check("classe que não é tributado nem st: 422 em items", rInv.ok === false && rInv.status === 422 && rInv.field === "items", j(rInv));
    check("nenhuma recusa lançou a nota", (await ler(nR.id)).status === "pendente");

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. produto criado como insumo, pelas rotas");
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const { withBearer } = await import("./_escopo-de-requisicao");
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: dono.email, password: "Senha-m258-teste" }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const rotaProduto = await import("@/app/api/v1/emporio/received-invoices/[id]/products/route");
    const rotaLancar = await import("@/app/api/v1/emporio/received-invoices/[id]/launch/route");
    const chamar = async (rota: Dado, corpo: unknown) => {
      const req = new Request("http://localhost/api/v1/emporio/received-invoices/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const res = await withBearer(tok, (): Promise<Response> => rota.POST(req, { params: Promise.resolve({ id: nR.id }) }));
      return { status: res.status, corpo: (await res.json()) as Dado };
    };
    const corpoProduto = (name: string, extra: Dado = {}) => ({ name, category_id: categoria.id, base_unit: "unidade", ...extra });
    const q1 = await chamar(rotaProduto, corpoProduto("Novo insumo M258", { is_supply: true }));
    check("is_supply true: nasce insumo", q1.status === 201 && (await P.emporioProduct.findFirst({ where: { id: q1.corpo.data?.product?.id } }))?.is_supply === true, j(q1));
    const q2 = await chamar(rotaProduto, corpoProduto("Novo revenda M258"));
    check("sem is_supply: nasce revenda", q2.status === 201 && (await P.emporioProduct.findFirst({ where: { id: q2.corpo.data?.product?.id } }))?.is_supply === false, j(q2));
    const q3 = await chamar(rotaProduto, corpoProduto("Novo errado M258", { is_supply: "sim" }));
    check("is_supply que não é booleano: 422", q3.status === 422 && q3.corpo.error.field === "is_supply", j(q3));
    const corpoLancar = (items: Dado[]) => ({ establishment_id: loja.id, purchased_at: hojeEmBrasilia(), received: true, items, cost_center_id: centro, payment: { kind: "parcelas", installments: [{ due_date: "2027-03-10", amount: 10 }] } });
    const q4 = await chamar(rotaLancar, corpoLancar([{ item_number: 1, destination: "despesa", consumption_class: "isento" }]));
    check("rota: classe desconhecida: 422", q4.status === 422, j(q4));
    const q5 = await chamar(rotaLancar, corpoLancar([{ item_number: 1, destination: "materia_prima", emporio_product_id: pInsumo, consumption_class: "st" }]));
    check("rota: classe no destino errado: 422 em items", q5.status === 422 && q5.corpo.error.field === "items", j(q5));
    const q6 = await chamar(rotaLancar, corpoLancar([{ item_number: 1, destination: "despesa", consumption_class: "st" }]));
    check("rota: a classe atravessa o schema", q6.status === 200 && q6.corpo.data.items[0].chosen.consumption_class === "st", j(q6).slice(0, 300));

    // 9 -------------------------------------------------------------------------------------------------------
    console.log("\n9. document_kind");
    const nCte = await importar([{ codigo: "K1", cfop: "5353", valor: 1000 }]);
    check("a NF-e é nfe", nCte.document_kind === "nfe", String(nCte.document_kind));
    const chave = String(nCte.access_key);
    await P.emporioReceivedInvoice.update({ where: { id: nCte.id }, data: { access_key: `${chave.slice(0, 20)}57${chave.slice(22)}` } });
    check("modelo 57 na chave é cte, na ficha", (await ler(nCte.id)).document_kind === "cte");
    const lista = (await notas.listarNotasAction(db, ator, { per_page: 100 })) as Dado;
    check(
      "e na lista",
      lista.data.linhas.find((x: Dado) => x.id === nCte.id)?.document_kind === "cte" && lista.data.linhas.find((x: Dado) => x.id === nR.id)?.document_kind === "nfe",
      j(lista.data.linhas.map((x: Dado) => x.document_kind)),
    );

    const lCte = await lancar(nCte, [{ item_number: 1, destination: "despesa" }], {
      cost_center_id: centro,
      payment: { kind: "parcelas", installments: [{ due_date: dia("2027-03-10"), amount: 4 }, { due_date: dia("2027-04-10"), amount: 6 }] },
    });
    const descricoes = (lCte.data?.launch?.entries ?? []).map((e: Dado) => e.description).join(" | ");
    check("a conta se chama CT-e, com a parcela", descricoes === `CT-e ${nCte.number}, parcela 1 de 2 | CT-e ${nCte.number}, parcela 2 de 2`, j([lCte.ok, descricoes]));
    await notas.anotarNotaAction(db, ator, nCte.id, { notes: "frete conferido" });
    await desfazerLancamentoDaNotaAction(db, ator, nCte.id, { reason: "teste" });
    await notas.descartarNotaAction(db, ator, nCte.id, { reason: "teste" });
    await notas.voltarNotaParaPendenteAction(db, ator, nCte.id);
    const frases = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: nCte.id }, select: { summary: true } })).map((h: Dado) => String(h.summary));
    for (const inicio of ["Lançou o CT-e", "Anotou no CT-e", "Corrigiu o lançamento do CT-e", "Descartou o CT-e", "Voltou o CT-e"]) {
      check(`o Histórico diz "${inicio} ${nCte.number}"`, frases.some((f: string) => f.startsWith(`${inicio} ${nCte.number} de `)), j(frases));
    }

    // 10 ------------------------------------------------------------------------------------------------------
    console.log("\n10. desfazer, voltar e relançar");
    const d = (await desfazerLancamentoDaNotaAction(db, ator, mista.id, { reason: "teste" })) as Dado;
    check("desfez", d.ok === true && d.data.status === "pendente", j(d));
    const limpos = await P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: mista.id } });
    check("os itens perdem destino e classe", limpos.every((i: Dado) => i.destination === null && i.consumption_class === null), j(limpos.map((i: Dado) => i.consumption_class)));
    const trazidas = (d.data?.items ?? []).map((i: Dado) => `${i.suggestion?.destination}:${i.suggestion?.consumption_class}:${i.suggestion?.asks_consumption_class}`).join(" ");
    // X5 e X6 têm o mesmo produto: o vínculo é por código do fornecedor, então cada um volta com o seu destino.
    check(
      "as escolhas voltam pelo vínculo",
      trazidas === "despesa:tributado:false despesa:st:false despesa:null:false materia_prima:null:false mercadoria:null:false bonificacao:null:false",
      trazidas,
    );
    const re = await lancar(mista, cinco, { cost_center_id: centro, payment: prazo(165) });
    check("lança de novo", re.ok === true && re.data.launched_as === "compra_e_despesa", j(re));

    await P.financialEntry.updateMany({ where: { tenant_id: t.id, id: { in: lOutra.data.launch.entries.map((e: Dado) => e.id) } }, data: { status: "cancelled" } });
    const v = (await notas.voltarNotaParaPendenteAction(db, ator, nOutra1.id)) as Dado;
    const vItem = await P.emporioReceivedInvoiceItem.findFirst({ where: { invoice_id: nOutra1.id } });
    check("voltar para pendente também limpa a classe", v.ok === true && vItem.consumption_class === null, j([v, vItem.consumption_class]));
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

  console.log(falhas === 0 ? "\n✅ M258 completo" : `\n❌ M258: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
