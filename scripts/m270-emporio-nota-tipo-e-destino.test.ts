import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M270: Módulo 39 (Empório), Q571 e Q581 a Q583: o tipo do documento nas notas recebidas e o destino fixo.
 * Roda: `npm run test:m270` (precisa do `openssl` no PATH e do Redis local).
 *
 * 1 document_kind e as frases; 2 sugestão fixa no CT-e e na NFS-e; 3 o Lançar recusa outro destino;
 * 4 CT-e lançado antes desta entrega; 5 a chave de 50 no Bipar e na Nota digitada.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";
import { assinarCte, montarCteXml } from "./_cte-de-teste";
import { digitoDaChave } from "../src/lib/emporio/nfe/chave";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M270: Módulo 39 (Empório): tipo do documento nas notas e destino fixo no CT-e e na NFS-e\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223370");
const OUTRA_CA = cnpjDeTeste("99887770");
const DEST = cnpjDeTeste("55667770");
const PRESTADOR = cnpjDeTeste("22334470");
const FRASE_CTE = "No CT-e o destino é sempre Prestação de serviço de transporte.";
const FRASE_NFSE = "Na NFS-e o destino é sempre Prestação de serviço.";
const FRASE_BIPAR = "Esta é a chave de uma nota de serviço (NFS-e). Importe o XML dela em Importar XML.";
/** Q689 (D8): a frase de "Lançar nota impressa"; o Bipar da compra fica como estava (D12). */
const FRASE_IMPRESSA = "Nota de serviço não se lança aqui. Use Bipar nota, em Notas recebidas.";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Chave de 50 inventada: município, ambiente, tipo de inscrição, inscrição (14), número (13), AAMM, código, dígito. */
function chaveDeNfse(inscricao: string, numero: number): string {
  const c49 = `35000002${"2"}${inscricao}${String(numero).padStart(13, "0")}2612${"123456789"}`;
  return `${c49}${digitoDaChave(c49)}`;
}

/** Sugestão fixa: despesa, sem classe, sem pergunta e sem produto. */
const fixa = (s: Dado) =>
  s?.destination === "despesa" && s.consumption_class === null && s.asks_consumption_class === false && s.emporio_product_id === null && s.presentation_id === null;

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const { formatarChave } = await import("@/lib/emporio/nfe/chave");
  const { lerChaveDigitada } = await import("@/lib/emporio/nfe/digitada");
  const E = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const notas = await import("@/lib/actions/emporio-notas");
  const cte = await import("@/lib/actions/emporio-notas-cte");
  const { desfazerLancamentoDaNotaAction } = await import("@/lib/actions/emporio-notas-desfazer");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  const usuarios: string[] = [];
  const hoje = dia(hojeEmBrasilia());

  try {
    instalarPkiDeTeste(pki);
    const t = await prisma.tenant.create({
      data: { name: `M270 ${stamp}`, document: `M270${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M270", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M270", company_id: empresa.id } });
    const dono = await prisma.user.create({
      data: { tenant_id: t.id, name: "M270 dono", email: `m270-dono-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    usuarios.push(dono.id);
    await resetLoginRateLimit("emporio-nfe", dono.id);
    const ator = { id: dono.id, role: dono.role };
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M270" } });
    const prod = (await cat.criarProdutoEmporioAction(db, ator, { name: "Produto M270", category_id: categoria.id, base_unit: "unidade" })) as Dado;
    if (!prod.ok) throw new Error(`produto: ${j(prod)}`);
    const prestador = await prisma.emporioSupplier.create({
      data: { tenant_id: t.id, kind: "externo", person_kind: "pj", name: "Prestador Inventado M270", document: PRESTADOR },
    });

    /** NFS-e gravada direto: a importação dela é de outra tarefa. */
    const gravarNfse = async (chave: string, numero: number) => {
      const id = (await runSerializableTenantTransaction(db, (tx: Dado) =>
        notas.gravarNotaNaTx(tx, ator, {
          company_id: empresa.id,
          establishment_id: null,
          supplier_id: prestador.id,
          origin: "xml_assinado",
          access_key: chave,
          number: numero,
          series: 1,
          issued_at: new Date("2026-12-10T12:00:00-03:00"),
          authorized_at: null,
          protocol: null,
          emitter_document: PRESTADOR,
          emitter_name: prestador.name,
          recipient_document: DEST,
          totals: { produtos: 10000, frete: 0, seguro: 0, desconto: 0, outras: 0, ipi: 0, icms_st: 0, nota: 10000 },
          signature_official: true,
          signature_issuer: null,
          signature_accepted_by_id: null,
          file_name: "nfse.xml",
          sha256: null,
          xml: null,
          operation_nature: null,
          carrier_name: null,
          carrier_document: null,
          freight_payer: null,
          additional_info: null,
          notes: null,
          items: [
            {
              numero: 1, codigo: "SERVICO-010101", descricao: "Servico inventado", ean: null, ncm: null, cfop: "", unidade: "UN",
              quantidade: "1", valor_unitario: "100.00", valor: 10000, frete: 0, seguro: 0, desconto: 0, outras: 0, ipi: 0, icms_st: 0, em_total: true,
            },
          ],
          installments: [],
          history: null,
        }),
      )) as string;
      return id;
    };
    const ler = async (id: string) => {
      const r = (await notas.lerNotaAction(db, ator, id)) as Dado;
      if (!r.ok) throw new Error(`ler ${id}: ${j(r)}`);
      return r.data as Dado;
    };
    const lancar = async (id: string, items: Dado[], valor: number) =>
      (await notas.lancarNotaAction(db, ator, id, {
        establishment_id: loja.id, purchased_at: hoje, received: true, items, cost_center_id: centro,
        payment: { kind: "parcelas", installments: [{ due_date: dia("2027-03-10"), amount: valor }] },
      })) as Dado;
    const recusaDoDestino = (r: Dado, frase: string) =>
      r.ok === false && r.status === 422 && r.code === "VALIDATION_ERROR" && r.field === "items.0.destination" && r.message === frase;

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. document_kind e as frases");
    const chaveNfse = chaveDeNfse(PRESTADOR, 10);
    const idNfse = await gravarNfse(chaveNfse, 10);
    // Foco 1: "57" nas posições 21 e 22, dentro da inscrição do prestador.
    const chave57 = chaveDeNfse("00000000000570", 11);
    const id57 = await gravarNfse(chave57, 11);
    check("a chave do Foco 1 tem 57 nas posições 21 e 22", chave57.length === 50 && chave57.slice(20, 22) === "57", chave57);

    let seq = 700;
    const importarCte = async () => {
      seq += 1;
      const xml = montarCteXml({
        emitente: { cnpj: EMIT, nome: "Transportadora Inventada M270" }, numero: seq,
        toma4: { cnpj: DEST, nome: "Tomadora Inventada" }, assinar: assinarCte(pki.emitente),
      }).xml;
      const r = (await cte.importarCteAction(db, ator, { file_name: `c${seq}.xml`, content: xml })) as Dado;
      if (!r.ok) throw new Error(`importar CT-e: ${j(r)}`);
      return r.data as Dado;
    };
    const cte1 = await importarCte();
    check("CT-e importado é cte", cte1.document_kind === "cte", String(cte1.document_kind));

    const nfseLida = await ler(idNfse);
    check("NFS-e é nfse na ficha", nfseLida.document_kind === "nfse", String(nfseLida.document_kind));
    check("com 57 na chave continua nfse na ficha", (await ler(id57)).document_kind === "nfse");
    const lista = (await notas.listarNotasAction(db, ator, { per_page: 100 })) as Dado;
    const naLista = (id: string) => lista.data.linhas.find((x: Dado) => x.id === id)?.document_kind;
    check("e na lista", naLista(idNfse) === "nfse" && naLista(id57) === "nfse" && naLista(cte1.id) === "cte", j(lista.data.linhas.map((x: Dado) => x.document_kind)));
    const doc = notas.documentoDaNota({ access_key: chave57, number: 11 });
    check(
      "documentoDaNota diz NFS-e, no feminino",
      j(doc) === j({ nome: "NFS-e 11", o: "a", do: "da", pelo: "pela", no: "na", lancado: "lançada", ele: "ela" }),
      j(doc),
    );

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. sugestão fixa no CT-e e na NFS-e");
    const vinculo = (supplier_id: string, supplier_code: string) =>
      P.emporioSupplierItemLink.create({
        data: { tenant_id: t.id, supplier_id, supplier_code, destination: "mercadoria", emporio_product_id: prod.data.id, cost_center_id: centro },
      });
    await vinculo(cte1.supplier.id, "FRETE-CTE");
    await vinculo(prestador.id, "SERVICO-010101");
    const sugCte = (await ler(cte1.id)).items[0].suggestion;
    check("CT-e com vínculo mercadoria: despesa, sem produto, com o centro", fixa(sugCte) && sugCte.cost_center_id === centro && sugCte.source === "vinculo", j(sugCte));
    await P.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: idNfse }, data: { cfop: "5102" } });
    const sugNfse = (await ler(idNfse)).items[0].suggestion;
    check("NFS-e com vínculo mercadoria e CFOP 5102: despesa, sem produto", fixa(sugNfse), j(sugNfse));
    await P.emporioSupplierItemLink.deleteMany({ where: { tenant_id: t.id } });
    const soCfop = (await ler(idNfse)).items[0].suggestion;
    check("NFS-e sem vínculo, só com CFOP 5102 (Uso e consumo): despesa sem classe", fixa(soCfop), j(soCfop));

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. o Lançar recusa outro destino");
    const comProduto = { item_number: 1, destination: "mercadoria", emporio_product_id: prod.data.id };
    const rMerc = await lancar(cte1.id, [comProduto], 350.75);
    check("CT-e como mercadoria: 422 em items.0.destination", recusaDoDestino(rMerc, FRASE_CTE), j(rMerc));
    const rClasse = await lancar(cte1.id, [{ item_number: 1, destination: "despesa", consumption_class: "tributado" }], 350.75);
    check("CT-e com classe tributado: 422 no mesmo campo", recusaDoDestino(rClasse, FRASE_CTE), j(rClasse));
    check("o CT-e continua pendente", (await ler(cte1.id)).status === "pendente");
    const rSem = await lancar(cte1.id, [{ item_number: 1, destination: "despesa" }], 350.75);
    const itemCte = await P.emporioReceivedInvoiceItem.findFirst({ where: { invoice_id: cte1.id } });
    check("CT-e com despesa sem classe: lança, e o item fica servico (Q602)", rSem.ok === true && itemCte.consumption_class === "servico", j([rSem, itemCte.consumption_class]));
    for (const destino of ["mercadoria", "materia_prima", "bonificacao"]) {
      const r = await lancar(idNfse, [{ ...comProduto, destination: destino }], 100);
      check(`NFS-e como ${destino}: 422 com a frase da NFS-e`, recusaDoDestino(r, FRASE_NFSE), j(r));
    }
    const rNfseClasse = await lancar(idNfse, [{ item_number: 1, destination: "despesa", consumption_class: "st" }], 100);
    check("NFS-e com classe st: 422", recusaDoDestino(rNfseClasse, FRASE_NFSE), j(rNfseClasse));
    const rNfse = await lancar(idNfse, [{ item_number: 1, destination: "despesa", consumption_class: null }], 100);
    check("NFS-e com despesa sem classe: lança, e a conta se chama NFS-e", rNfse.ok === true && rNfse.data.launch.entries[0].description === "NFS-e 10", j(rNfse));

    // A NF-e segue com os quatro destinos e as classes.
    const nfeXml = montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Transportadora Inventada M270", ie: "123456789" }, destinatario: { cnpj: DEST }, numero: 9701,
      // O item 6 vai como bonificação, que pede CFOP x910 (Q603).
      itens: [1, 2, 3, 4, 5, 6].map((i) => ({ codigo: `N${i}`, cfop: i === 6 ? "5910" : "5102", valor: 1000 })), assinar: assinarCom(pki.emitente),
    }).xml;
    const nfe = (await notas.importarNotaAction(db, ator, { file_name: "n.xml", content: nfeXml })) as Dado;
    if (!nfe.ok) throw new Error(`importar NF-e: ${j(nfe)}`);
    const rNfe = await lancar(
      nfe.data.id,
      [
        comProduto,
        { ...comProduto, item_number: 2, destination: "materia_prima" },
        { item_number: 3, destination: "despesa", consumption_class: "tributado" },
        { item_number: 4, destination: "despesa", consumption_class: "st" },
        { item_number: 5, destination: "despesa" },
        { ...comProduto, item_number: 6, destination: "bonificacao" },
      ],
      // 60,00 da nota menos a bonificação.
      50,
    );
    check("NF-e aceita os quatro destinos e as classes", rNfe.ok === true && rNfe.data.document_kind === "nfe", j(rNfe).slice(0, 400));

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. CT-e lançado antes desta entrega");
    await P.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: cte1.id }, data: { consumption_class: "tributado" } });
    await P.emporioSupplierItemLink.updateMany({ where: { tenant_id: t.id, supplier_code: "FRETE-CTE" }, data: { consumption_class: "tributado" } });
    const antigo = (await notas.lerNotaAction(db, ator, cte1.id)) as Dado;
    check("a página abre, com o que está gravado", antigo.ok === true && antigo.data.items[0].chosen.consumption_class === "tributado", j(antigo).slice(0, 400));
    const desfeita = (await desfazerLancamentoDaNotaAction(db, ator, cte1.id, { reason: "teste" })) as Dado;
    check("Corrigir lançamento traz a sugestão sem classe", desfeita.ok === true && fixa(desfeita.data.items[0].suggestion), j(desfeita).slice(0, 400));
    const deNovo = await lancar(cte1.id, [{ item_number: 1, destination: "despesa" }], 350.75);
    check("e lança de novo com despesa sem classe", deNovo.ok === true && deNovo.data.status === "lancada", j(deNovo).slice(0, 400));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. a chave de 50 no Bipar e na Nota digitada");
    const colada = formatarChave(chaveNfse);
    const ruim = `${chaveNfse.slice(0, 49)}${(Number(chaveNfse[49]) + 1) % 10}`;
    const ehNfse = (r: Dado, campo: string) =>
      r.ok === false && r.status === 422 && r.code === "CHAVE_DE_NFSE" && r.field === campo && r.message === FRASE_BIPAR;
    const ehRuim = (r: Dado, campo: string) => r.ok === false && r.status === 422 && r.code === "CHAVE_INVALIDA" && r.field === campo;
    const dig = lerChaveDigitada(colada);
    check(
      "Nota digitada: CHAVE_DE_NFSE em access_key, apontando o Bipar nota",
      dig.ok === false && dig.status === 422 && dig.code === "CHAVE_DE_NFSE" && dig.field === "access_key" && dig.message === FRASE_IMPRESSA,
      j(dig),
    );
    const digRuim = lerChaveDigitada(ruim);
    check("Nota digitada com dígito errado: chave inválida", ehRuim(digRuim, "access_key"), j(digRuim));
    const bipNota = await notas.buscarNotaPelaChaveAction(db, ator, colada);
    check("Bipar nota com a chave de uma nota que existe: acha a NFS-e (Q689)", bipNota.ok === true && (bipNota as Dado).data?.id === idNfse, j(bipNota));
    const bipNova = (await notas.buscarNotaPelaChaveAction(db, ator, chaveDeNfse(PRESTADOR, 999))) as Dado;
    check("Bipar nota com chave nova: 404 NOTA_NAO_ENCONTRADA", bipNova.ok === false && bipNova.status === 404 && bipNova.code === "NOTA_NAO_ENCONTRADA", j(bipNova));
    const bipCompra = await notas.buscarCompraPelaChaveAction(db, ator, colada);
    check("(controle) Bipar compra: CHAVE_DE_NFSE em chave", ehNfse(bipCompra, "chave"), j(bipCompra));
    const bipNotaRuim = await notas.buscarNotaPelaChaveAction(db, ator, ruim);
    const bipCompraRuim = await notas.buscarCompraPelaChaveAction(db, ator, ruim);
    check("Bipar com dígito errado: chave inválida nas duas", ehRuim(bipNotaRuim, "chave") && ehRuim(bipCompraRuim, "chave"), j([bipNotaRuim, bipCompraRuim]));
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

  console.log(falhas === 0 ? "\n✅ M270 completo" : `\n❌ M270: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
