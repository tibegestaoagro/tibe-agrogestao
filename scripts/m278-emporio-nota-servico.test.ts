import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M278: Módulo 39 (Empório), Q601 a Q603: o destino Prestação de serviço na nota e a Bonificação só com motivo.
 * Roda: `npx tsx scripts/m278-emporio-nota-servico.test.ts` (precisa do `openssl` e do Redis local).
 *
 * 1 funções puras; 2 NF-e de serviço; 3 recusas e a rota; 4 CT-e; 5 Bonificação sem motivo.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";
import { assinarCte, montarCteXml } from "./_cte-de-teste";
import * as destino from "../src/lib/emporio/nfe/destino";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🛠️ M278: Módulo 39 (Empório): prestação de serviço na nota e bonificação com motivo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223378");
const OUTRA_CA = cnpjDeTeste("99887778");
const DEST = cnpjDeTeste("55667778");
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const recusaBonificacao = (r: Dado, indice: number, numero: number) =>
  r.ok === false && r.status === 422 && r.field === `items.${indice}.destination` && r.message === `O item ${numero} não é bonificação: escolha outro destino.`;

function partePura() {
  console.log("1. funções puras (Q601, Q603)");
  const D = destino as Dado;
  check("o nome da classe servico", D.NOME_DO_CONSUMO.servico === "PRESTAÇÃO DE SERVIÇO", j(D.NOME_DO_CONSUMO));
  check("Uso e consumo continua com as duas classes", j(D.CLASSES_DE_USO_E_CONSUMO) === j(["tributado", "st"]), j(D.CLASSES_DE_USO_E_CONSUMO));
  check("serviço não tem CFOP de entrada sugerido", D.cfopDeEntradaSugerido("5102", "servico") === null, j(D.cfopDeEntradaSugerido("5102", "servico")));

  const cabe = (over: Dado) => D.cabeBonificacao?.({ cfop: "5102", in_total: true, sugerido: null, gravado: null, ...over });
  check("CFOP 5910, 6910 e 1.910 cabem", ["5910", "6910", "1.910"].every((cfop) => cabe({ cfop }) === true));
  check("fora do total cabe", cabe({ in_total: false }) === true);
  check("sugestão ou gravado bonificação cabe", cabe({ sugerido: "bonificacao" }) === true && cabe({ gravado: "bonificacao" }) === true);
  check("5102 dentro do total não cabe", cabe({}) === false && cabe({ sugerido: "mercadoria", gravado: "despesa" }) === false);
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
  const cteAcoes = await import("@/lib/actions/emporio-notas-cte");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const t = await prisma.tenant.create({
      data: { name: `M278 ${stamp}`, document: `M278${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M278", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M278", company_id: empresa.id } });
    const bcrypt = (await import("bcryptjs")).default;
    const dono = await prisma.user.create({
      data: { tenant_id: t.id, name: "M278 dono", email: `m278-dono-${stamp}@teste.local`, password_hash: await bcrypt.hash("Senha-m278-teste", 4), role: "OWNER" },
    });
    usuarios.push(dono.id);
    await resetLoginRateLimit("emporio-nfe", dono.id);
    const ator = { id: dono.id, role: dono.role };
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M278" } });
    const produto = (await cat.criarProdutoEmporioAction(db, ator, { name: "Produto M278", category_id: categoria.id, base_unit: "unidade" })) as Dado;
    if (!produto.ok) throw new Error(`produto: ${j(produto)}`);
    const pid = produto.data.id as string;

    const importarXml = async (nome: string, xml: string) => {
      await resetLoginRateLimit("emporio-nfe", dono.id);
      const r = (await notas.importarNotaAction(db, ator, { file_name: nome, content: xml })) as Dado;
      if (!r.ok) throw new Error(`importar ${nome}: ${j(r)}`);
      return r.data as Dado;
    };
    let seq = 7800;
    const importar = (itens: ItemDeTeste[]) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M278 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens,
        assinar: assinarCom(pki.emitente),
      }).xml;
      return importarXml(`n${numero}.xml`, xml);
    };
    const ler = async (id: string) => ((await notas.lerNotaAction(db, ator, id)) as Dado).data;
    const prazo = (valor: number) => ({ kind: "parcelas" as const, installments: [{ due_date: dia("2027-03-10"), amount: valor }] });
    const lancar = async (nota: Dado, items: Dado[], over: Dado = {}) =>
      (await notas.lancarNotaAction(db, ator, nota.id, { establishment_id: loja.id, purchased_at: hoje, received: true, items, ...over })) as Dado;
    const itemDe = async (notaId: string, item_number = 1) =>
      P.emporioReceivedInvoiceItem.findFirst({ where: { invoice_id: notaId, item_number } });

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. NF-e com item de serviço (Q601)");
    const nServ = await importar([{ codigo: "S1", cfop: "5102", valor: 1000 }]);
    const antes = { compras: await P.emporioPurchase.count({ where: { tenant_id: t.id } }), estoque: await P.stockMovement.count({ where: { tenant_id: t.id } }) };
    const lServ = await lancar(nServ, [{ item_number: 1, destination: "despesa", consumption_class: "servico" }], { cost_center_id: centro, payment: prazo(10) });
    check("lançou como despesa", lServ.ok === true && lServ.data.launched_as === "despesa", j(lServ));
    check("chosen traz a classe servico", lServ.data?.items[0].chosen.consumption_class === "servico", j(lServ.data?.items));
    const gServ = await itemDe(nServ.id);
    check("o item grava despesa com servico", gServ.destination === "despesa" && gServ.consumption_class === "servico" && gServ.emporio_product_id === null, j(gServ));
    check(
      "sem linha de compra e sem estoque",
      (await P.emporioPurchase.count({ where: { tenant_id: t.id } })) === antes.compras && (await P.stockMovement.count({ where: { tenant_id: t.id } })) === antes.estoque,
    );
    const contas = await P.financialEntry.findMany({ where: { tenant_id: t.id, id: { in: (lServ.data?.launch?.entries ?? []).map((e: Dado) => e.id) } } });
    check("a conta a pagar nasce no centro de custo da despesa", contas.length === 1 && contas[0].emporio_cost_center_id === centro && contas[0].status === "pending", j(contas));
    const link = await P.emporioSupplierItemLink.findFirst({ where: { tenant_id: t.id, supplier_code: "S1" } });
    check("o vínculo do fornecedor lembra servico", link?.destination === "despesa" && link.consumption_class === "servico", j(link));
    const nServ2 = await importar([{ codigo: "S1", cfop: "5102", valor: 1000 }]);
    const s = nServ2.items[0].suggestion;
    check("a próxima nota do mesmo item sugere servico", s?.destination === "despesa" && s.consumption_class === "servico" && s.asks_consumption_class === false && s.source === "vinculo", j(s));

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. recusas e a rota");
    for (const d of ["mercadoria", "materia_prima"]) {
      const r = await lancar(nServ2, [{ item_number: 1, destination: d, emporio_product_id: pid, consumption_class: "servico" }], { payment: prazo(10) });
      check(`servico com destino ${d}: 422`, r.ok === false && r.status === 422 && r.field === "items", j(r));
    }
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const { withBearer } = await import("./_escopo-de-requisicao");
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: dono.email, password: "Senha-m278-teste" }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    const rotaLancar = await import("@/app/api/v1/emporio/received-invoices/[id]/launch/route");
    const chamar = async (notaId: string, classe: string) => {
      const corpo = {
        establishment_id: loja.id, purchased_at: hojeEmBrasilia(), received: true, cost_center_id: centro,
        items: [{ item_number: 1, destination: "despesa", consumption_class: classe }],
        payment: { kind: "parcelas", installments: [{ due_date: "2027-03-10", amount: 10 }] },
      };
      const req = new Request("http://localhost/api/v1/emporio/received-invoices/x/launch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const res = await withBearer(tok, (): Promise<Response> => rotaLancar.POST(req, { params: Promise.resolve({ id: notaId }) }));
      return { status: res.status, corpo: (await res.json()) as Dado };
    };
    const q1 = await chamar(nServ2.id, "isento");
    check("rota: classe desconhecida diz as três", q1.status === 422 && q1.corpo.error.message === "Escolha Tributado, ST ou Prestação de serviço.", j(q1));
    const q2 = await chamar(nServ2.id, "servico");
    check("rota: servico atravessa o schema", q2.status === 200 && q2.corpo.data.items[0].chosen.consumption_class === "servico", j(q2).slice(0, 300));

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. CT-e (Q602)");
    const xmlCte = montarCteXml({ emitente: { cnpj: EMIT, nome: "Transportadora Inventada M278" }, numero: 778, toma4: { cnpj: DEST, nome: "Tomadora Inventada" }, assinar: assinarCte(pki.emitente) }).xml;
    await resetLoginRateLimit("emporio-nfe", dono.id);
    const rImp = (await cteAcoes.importarCteAction(db, ator, { file_name: "cte.xml", content: xmlCte })) as Dado;
    if (!rImp.ok) throw new Error(`importar CT-e: ${j(rImp)}`);
    const cte = rImp.data as Dado;
    const total = cte.total_invoice as number;
    for (const classe of ["servico", "tributado"]) {
      const r = await lancar(cte, [{ item_number: 1, destination: "despesa", consumption_class: classe }], { cost_center_id: centro, payment: prazo(total) });
      check(`classe ${classe} vinda do corpo segue recusada no CT-e`, r.ok === false && r.status === 422 && r.field === "items.0.destination", j(r));
    }
    const lCte = await lancar(cte, [{ item_number: 1, destination: "despesa" }], { cost_center_id: centro, payment: prazo(total) });
    check("o CT-e lança", lCte.ok === true, j(lCte));
    check("o item do CT-e grava servico", (await itemDe(cte.id)).consumption_class === "servico", j(await itemDe(cte.id)));
    // O lançado antes desta entrega: gravado à mão, a leitura é a de sempre.
    await P.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: cte.id }, data: { consumption_class: "nao_se_aplica" } });
    const antigo = await ler(cte.id);
    check(
      "o CT-e antigo lê como antes: despesa sem classe",
      antigo.items[0].chosen.destination === "despesa" && antigo.items[0].chosen.consumption_class === null,
      j(antigo.items[0].chosen),
    );

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. Bonificação só com motivo (Q603)");
    const bonif = { destination: "bonificacao", emporio_product_id: pid };
    const nB = await importar([{ codigo: "B1", cfop: "5102", valor: 1000 }, { codigo: "B2", cfop: "5102", valor: 1000 }]);
    const rB = await lancar(nB, [{ item_number: 1, destination: "mercadoria", emporio_product_id: pid }, { item_number: 2, ...bonif }], { payment: prazo(10) });
    check("5102 dentro do total como bonificação: 422 no item", recusaBonificacao(rB, 1, 2), j(rB));
    check("e a nota continua pendente", (await ler(nB.id)).status === "pendente");

    const n910 = await importar([{ codigo: "B3", cfop: "5102", valor: 1000 }, { codigo: "B4", cfop: "5910", valor: 100 }]);
    const r910 = await lancar(n910, [{ item_number: 1, destination: "mercadoria", emporio_product_id: pid }, { item_number: 2, ...bonif }], { payment: prazo(10) });
    check("CFOP 5910 aceita bonificação", r910.ok === true, j(r910));

    // O gravado é o do servidor: a nota corrigida que já tinha bonificação no item continua podendo.
    const nG = await importar([{ codigo: "B5", cfop: "5102", valor: 1000 }, { codigo: "B6", cfop: "5102", valor: 100 }]);
    await P.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: nG.id, item_number: 2 }, data: { destination: "bonificacao", emporio_product_id: pid } });
    const rG = await lancar(nG, [{ item_number: 1, destination: "mercadoria", emporio_product_id: pid }, { item_number: 2, ...bonif }], { payment: prazo(10) });
    check("gravado bonificação aceita", rG.ok === true, j(rG));

    // A sugestão pelo vínculo, num CFOP fora da tabela.
    await P.emporioSupplierItemLink.create({ data: { tenant_id: t.id, supplier_id: nServ.supplier.id, supplier_code: "B8", destination: "bonificacao", emporio_product_id: pid } });
    const nSug = await importar([{ codigo: "B7", cfop: "5102", valor: 1000 }, { codigo: "B8", cfop: "5949", valor: 100 }]);
    check("o vínculo sugere bonificação", nSug.items[1].suggestion?.destination === "bonificacao", j(nSug.items[1].suggestion));
    const rSug = await lancar(nSug, [{ item_number: 1, destination: "mercadoria", emporio_product_id: pid }, { item_number: 2, ...bonif }], { payment: prazo(10) });
    check("sugestão bonificação aceita", rSug.ok === true, j(rSug));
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

  console.log(falhas === 0 ? "\n✅ M278 completo" : `\n❌ M278: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
