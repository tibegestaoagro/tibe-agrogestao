import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M260: Módulo 39 (Empório), Q549: o CT-e entra pelo mesmo Importar e vira nota pendente.
 * Roda: `npx tsx scripts/m260-emporio-cte-importar.test.ts` (precisa do `openssl` no PATH e do Redis local).
 *
 * 1 tomador em cada papel; 2 tomador de fora, CPF, loja e empresa arquivada; 3 repetido; 4 assinatura não oficial;
 * 5 papéis e outro tenant; 6 NF-e pela mesma rota; 7 lançar e lembrar o centro; 8 aviso de frete de venda.
 */

import {
  assinarCom,
  cnpjDeTeste,
  cpfDeTeste,
  criarPkiDeTeste,
  desinstalarPkiDeTeste,
  instalarPkiDeTeste,
  limparPkiDeTeste,
  montarNfeXml,
  type Folha,
} from "./_nfe-de-teste";
import { assinarCte, montarCteXml, type OpcoesCte } from "./_cte-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🚚 M260: Módulo 39 (Empório), Q549: importar o CT-e\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const TRANSP = cnpjDeTeste("12121260");
const OUTRA_TRANSP = cnpjDeTeste("34343460");
const NOVA_TRANSP = cnpjDeTeste("56565660");
const DEST = cnpjDeTeste("55667760");
const LOJA_CNPJ = cnpjDeTeste("77889960");
const ARQ = cnpjDeTeste("90909060");
const FORA = cnpjDeTeste("31313160");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, code: string, field?: string) =>
  r.status === status && r.corpo?.error?.code === code && (field === undefined || r.corpo?.error?.field === field);

async function chamar(
  tok: string,
  rota: () => Promise<Dado>,
  metodo: "GET" | "POST",
  url: string,
  corpo?: unknown,
  params?: Record<string, string>,
): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, params ? { params: Promise.resolve(params) } : undefined));
  const texto = await res.text();
  let json: Dado = {};
  try {
    json = JSON.parse(texto);
  } catch {
    // sem corpo JSON
  }
  return { status: res.status, corpo: json };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const { formatarDocumento } = await import("@/lib/contatos/cadastro");
  const { formatarChave } = await import("@/lib/emporio/nfe/chave");
  const E = await import("@/lib/emporio/estrutura");
  const notas = await import("@/lib/actions/emporio-notas");
  const cte = await import("@/lib/actions/emporio-notas-cte");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const despesas = await import("@/lib/actions/emporio-despesas");
  const V = await import("@/lib/actions/emporio-vendas");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const P = prisma as Dado;
  const R = {
    lista: () => import("@/app/api/v1/emporio/received-invoices/route"),
    um: () => import("@/app/api/v1/emporio/received-invoices/[id]/route"),
  };

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(TRANSP, OUTRA_TRANSP);
  const pkiNova = criarPkiDeTeste(NOVA_TRANSP, OUTRA_TRANSP);
  const userIds: string[] = [];
  const hoje = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);

  try {
    // As duas transportadoras: a segunda PKI entra inteira no mesmo arquivo, antes da intermediária da primeira.
    instalarPkiDeTeste(pki, `${pkiNova.raizPem}\n${pkiNova.intermediariaPem}`);
    const hash = await bcrypt.hash(SENHA, 4);

    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M260 ${nome} ${stamp}`, document: `M260${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      return { t, db };
    };
    const mkUser = async (tenantId: string, nome: string, emporioRole?: string) => {
      const u = await prisma.user.create({
        data: {
          tenant_id: tenantId, name: `M260 ${nome}`, email: `m260-${nome}-${stamp}@teste.local`, password_hash: hash,
          role: emporioRole ? "OPERADOR" : "OWNER", ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}),
        },
      });
      userIds.push(u.id);
      return u;
    };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");

    const { t, db } = await mkTenant("A");
    const B = await mkTenant("B");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M260", document: DEST } });
    await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Arquivada M260", document: ARQ, archived_at: new Date() } });
    await prisma.emporioCompany.create({ data: { tenant_id: B.t.id, name: "Empresa B M260", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M260", company_id: empresa.id, document: LOJA_CNPJ } });
    const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta M260", bank: "Banco M260" } });
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });

    const dono = await mkUser(t.id, "dono");
    const fin = await mkUser(t.id, "fin", "financeiro");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    const donoB = await mkUser(B.t.id, "donob");
    const ator = { id: dono.id, role: dono.role as Dado, email: dono.email };
    const atorDe = (u: Dado) => ({ id: u.id as string, role: u.role as Dado, email: u.email as string });
    const tk = { dono: await token(dono.email), fin: await token(fin.email), gestor: await token(gestor.email), vend: await token(vendedor.email), donoB: await token(donoB.email) };
    const zerarLimites = async () => {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    };
    await zerarLimites();

    let seq = 100;
    const montar = (over: Partial<OpcoesCte> = {}, folha: Folha = pki.emitente, emitente = { cnpj: TRANSP, nome: "Transportadora Inventada Ltda" }) => {
      seq += 1;
      return { numero: over.numero ?? seq, ...montarCteXml({ emitente, numero: seq, toma4: { cnpj: DEST, nome: "Tomadora Inventada" }, assinar: assinarCte(folha), ...over }) };
    };
    const enviar = async (tok: string, xml: string, extra: Dado = {}) => {
      await zerarLimites();
      return chamar(tok, R.lista, "POST", "emporio/received-invoices", { file_name: "cte.xml", content: xml, ...extra });
    };
    const historico = async (where: Dado) => (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, ...where } })) as Dado[];
    const contar = async () => ({
      notas: await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id } }),
      fornecedores: await P.emporioSupplier.count({ where: { tenant_id: t.id } }),
      lanc: await P.financialEntry.count({ where: { tenant_id: t.id } }),
    });

    // ------------------------------------------------------------------ 1
    console.log("1. o tomador, em cada papel");
    const conta = { cnpj: DEST, nome: "Da Conta Ltda" };
    const chaveNfe = montarNfeXml({
      emitente: { cnpj: TRANSP, nome: "X", ie: "1" }, destinatario: { cnpj: DEST }, numero: 1, itens: [{ valor: 100 }],
    }).chave;
    const primeiro = montar({ toma: "0", toma4: undefined, remetente: conta, chavesNfe: [chaveNfe], observacoes: "Entrega inventada" });
    const antes = await contar();
    const r1 = await enviar(tk.dono, primeiro.xml);
    const n1 = r1.corpo.data;
    check("remetente tomador: 201, pendente, da empresa", r1.status === 201 && n1?.status === "pendente" && n1.company?.id === empresa.id && n1.origin === "xml_assinado", j(r1.corpo).slice(0, 400));
    check("um item: Frete, CT-e N, FRETE-CTE, UN, 1 x 350,75", n1?.items?.length === 1 && n1.items[0].description === `Frete, CT-e ${primeiro.numero}` && n1.items[0].supplier_code === "FRETE-CTE" && n1.items[0].unit === "UN" && n1.items[0].quantity === 1 && n1.items[0].amount === 350.75 && n1.items[0].unit_price === 350.75 && n1.items[0].cfop === "5353" && n1.items[0].in_total === true && n1.items[0].ncm === null && n1.items[0].ean === null, j(n1?.items));
    check("totais: produtos = nota = 350,75, resto zero, sem parcelas", n1?.totals.products === 350.75 && n1.totals.invoice === 350.75 && n1.total_invoice === 350.75 && n1.totals.freight === 0 && n1.totals.ipi === 0 && n1.installments.length === 0, j(n1?.totals));
    check("sem transportadora e sem quem paga o frete; natureza do CT-e", n1?.carrier_name === null && n1.carrier_document === null && n1.freight_payer === null && n1.operation_nature === "PRESTACAO DE TRANSPORTE", j(n1));
    const info = String(n1?.additional_info ?? "");
    check("informações: tomador, partes, trajeto, NF-e e observação", ["Tomador do frete: Da Conta Ltda (remetente)", "Remetente: Da Conta Ltda", "Destinatário: Destinatario Inventado Ltda", "Origem: Cidade Alfa/SP", "Destino: Cidade Beta/MG", `NF-e transportada: ${formatarChave(chaveNfe)}`, "Observações: Entrega inventada"].every((l) => info.includes(l)), info);
    const h1 = await historico({ target_id: n1?.id });
    check("histórico nota.importar com CT-e N, chave e arquivo, sem NF N", h1.some((h) => h.action === "nota.importar" && h.summary.startsWith(`Importou o CT-e ${primeiro.numero} de Transportadora Inventada Ltda (chave `) && /arquivo [0-9a-f]{64}\)/.test(h.summary) && !h.summary.includes("NF ")), j(h1.map((h) => h.summary)));
    const forn = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: TRANSP } })) as Dado[];
    check("a transportadora virou fornecedor", forn.length === 1 && n1?.supplier?.id === forn[0].id && forn[0].name === "Transportadora Inventada Ltda", j(forn));
    check("um fornecedor, uma nota, nenhum lançamento", (await contar()).lanc === antes.lanc && (await contar()).notas === antes.notas + 1);

    for (const [papel, over] of [
      ["expedidor", { toma: "1", toma4: undefined, expedidor: conta }],
      ["recebedor", { toma: "2", toma4: undefined, recebedor: conta }],
      ["destinatário", { toma: "3", toma4: undefined, destinatario: conta }],
      ["outro", {}],
    ] as [string, Partial<OpcoesCte>][]) {
      const r = await enviar(tk.fin, montar(over).xml);
      check(`tomador ${papel}: 201 e o papel nas informações`, r.status === 201 && String(r.corpo.data?.additional_info).includes(`(${papel})`), j(r.corpo).slice(0, 300));
    }
    check("a transportadora já cadastrada não se repete", (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: TRANSP } })) === 1);

    // ------------------------------------------------------------------ 2
    console.log("\n2. tomador de fora, CPF, loja e empresa arquivada");
    const antes2 = await contar();
    const rFora = await enviar(tk.dono, montar({ toma4: { cnpj: FORA, nome: "Outra" } }).xml);
    check("CNPJ de fora: 422 NFE_OUTRO_CNPJ, 'Quem paga este frete', com as listas", erroDe(rFora, 422, "NFE_OUTRO_CNPJ", "file") && rFora.corpo.error.message.startsWith(`Quem paga este frete é o CNPJ ${formatarDocumento(FORA)}, que não é de nenhuma empresa desta conta.`) && rFora.corpo.error.message.includes("Empresa M260") && rFora.corpo.error.message.includes("Loja M260") && rFora.corpo.error.details?.empresas?.length >= 1, j(rFora.corpo));
    const cpf = cpfDeTeste("111222333");
    const rCpf = await enviar(tk.dono, montar({ toma4: { cpf, nome: "Pessoa Inventada" } }).xml);
    check("CPF: 422 NFE_OUTRO_CNPJ dizendo CPF", erroDe(rCpf, 422, "NFE_OUTRO_CNPJ", "file") && rCpf.corpo.error.message.startsWith(`Quem paga este frete é o CPF ${formatarDocumento(cpf)}, que não é`), j(rCpf.corpo));
    const rArq = await enviar(tk.dono, montar({ toma4: { cnpj: ARQ, nome: "Arq" } }).xml);
    check("empresa arquivada: 422 NFE_EMPRESA_ARQUIVADA", erroDe(rArq, 422, "NFE_EMPRESA_ARQUIVADA", "file") && rArq.corpo.error.message === "Quem paga este frete é a empresa Arquivada M260, que está arquivada.", j(rArq.corpo));
    check("as recusas não criam nota nem fornecedor", j(await contar()) === j(antes2));
    const rLoja = await enviar(tk.dono, montar({ toma4: { cnpj: LOJA_CNPJ, nome: "A Loja" } }).xml);
    check("CNPJ de loja: 201, empresa dela e a loja sugerida", rLoja.status === 201 && rLoja.corpo.data.company.id === empresa.id && rLoja.corpo.data.suggested_establishment_id === loja.id, j(rLoja.corpo).slice(0, 300));

    // ------------------------------------------------------------------ 3
    console.log("\n3. repetido");
    const rRep = await enviar(tk.dono, primeiro.xml);
    check("409 NFE_REPETIDA com o id da primeira", erroDe(rRep, 409, "NFE_REPETIDA", "file") && rRep.corpo.error.details?.id === n1?.id, j(rRep.corpo));

    // ------------------------------------------------------------------ 4
    console.log("\n4. assinatura não oficial e sem assinatura");
    const naoOficial = montar({}, pki.foraDoPacote);
    const antes4 = await contar();
    const rNao = await enviar(tk.dono, naoOficial.xml);
    check("sem aceite: 422 NFE_ASSINATURA_NAO_OFICIAL falando em CT-e/transportadora", erroDe(rNao, 422, "NFE_ASSINATURA_NAO_OFICIAL", "file") && rNao.corpo.error.message.includes("transportadora") && !!rNao.corpo.error.details?.emissor, j(rNao.corpo));
    check("não grava nota", (await contar()).notas === antes4.notas);
    const hRec = await historico({ action: "nota.recusada_certificado" });
    check("a recusa vai para o Histórico como CT-e", hRec.length === 1 && hRec[0].summary.startsWith("Recusou um CT-e assinado fora da ICP-Brasil (titular ") && !hRec[0].summary.includes("NF "), j(hRec.map((h) => h.summary)));
    const rTexto = await enviar(tk.dono, naoOficial.xml, { aceitar_sem_assinatura: true });
    check("aceitar_sem_assinatura não serve para o CT-e não oficial", erroDe(rTexto, 422, "NFE_ASSINATURA_NAO_OFICIAL"), j(rTexto.corpo));
    const rStr = await cte.importarCteAction(db, ator, { file_name: "c.xml", content: naoOficial.xml, aceitar_assinatura_nao_oficial: "true" as unknown as boolean });
    check("na action, o aceite só vale com true de verdade", !rStr.ok && rStr.code === "NFE_ASSINATURA_NAO_OFICIAL", j(rStr));
    const rSim = await enviar(tk.fin, naoOficial.xml, { aceitar_assinatura_nao_oficial: true });
    check("com aceite: 201, não oficial, com emissor e quem aceitou", rSim.status === 201 && rSim.corpo.data.signature_official === false && !!rSim.corpo.data.signature_issuer && rSim.corpo.data.signature_accepted_by?.id === fin.id, j(rSim.corpo).slice(0, 400));
    const hSim = await historico({ target_id: rSim.corpo.data?.id });
    check("histórico do aceite", hSim.some((h) => h.action === "nota.importar_assinatura_nao_oficial" && h.summary.startsWith(`Importou o CT-e ${naoOficial.numero} de `) && h.summary.includes("aceitando a assinatura não oficial de ")), j(hSim.map((h) => h.summary)));
    const semAss = montar().xml.replace(/<Signature [\s\S]*?<\/Signature>/, "");
    const rSem = await enviar(tk.dono, semAss, { aceitar_sem_assinatura: true, aceitar_assinatura_nao_oficial: true });
    check("sem assinatura: 422 CTE_SEM_ASSINATURA mesmo com os dois aceites", erroDe(rSem, 422, "CTE_SEM_ASSINATURA", "file"), j(rSem.corpo));

    // ------------------------------------------------------------------ 5
    console.log("\n5. papéis e outro tenant");
    const xml5 = montar().xml;
    check("gestor: 403", (await enviar(tk.gestor, xml5)).status === 403);
    check("vendedor: 403", (await enviar(tk.vend, xml5)).status === 403);
    const rGestor = await cte.importarCteAction(db, atorDe(gestor), { file_name: "c.xml", content: xml5 });
    check("na action, o gestor é recusado", !rGestor.ok && rGestor.status === 403, j(rGestor));
    const rLer = await chamar(tk.donoB, R.um, "GET", `emporio/received-invoices/${n1?.id}`, undefined, { id: n1?.id });
    check("outro tenant lendo: 404", rLer.status === 404, j(rLer.corpo));
    const rAvisoB = await cte.lerFreteJaLancadoAction(B.db, atorDe(donoB), n1?.id);
    check("outro tenant no aviso: 404", !rAvisoB.ok && rAvisoB.status === 404, j(rAvisoB));
    const rAvisoG = await cte.lerFreteJaLancadoAction(db, atorDe(gestor), n1?.id);
    check("gestor no aviso: 403", !rAvisoG.ok && rAvisoG.status === 403, j(rAvisoG));
    const lida = await notas.lerNotaAction(db, ator, n1?.id);
    check("lerNotaAction: pendente, com sugestão do CFOP (despesa)", lida.ok && lida.data.status === "pendente" && lida.data.items[0].suggestion?.destination === "despesa" && lida.data.items[0].suggestion?.cost_center_id === null, j(lida).slice(0, 400));

    await P.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: n1?.id }, data: { cfop: "6932" } });
    const foraDaTabela = await notas.lerNotaAction(db, ator, n1?.id);
    const sugFora = foraDaTabela.ok ? foraDaTabela.data.items[0].suggestion : null;
    check("CT-e com CFOP fora da tabela (6932): ainda é Outra despesa (Q549)", sugFora?.destination === "despesa" && sugFora.consumption_class === null && sugFora.asks_consumption_class === false, j(sugFora));

    // ------------------------------------------------------------------ 6
    console.log("\n6. NF-e pela mesma rota");
    const nfe = montarNfeXml({
      emitente: { cnpj: TRANSP, nome: "Transportadora Inventada Ltda", ie: "123456789" }, destinatario: { cnpj: DEST }, numero: 8801,
      itens: [{ valor: 1000 }], assinar: assinarCom(pki.emitente),
    }).xml;
    const rNfe = await enviar(tk.dono, nfe);
    check("NF-e: 201, item normal", rNfe.status === 201 && rNfe.corpo.data.number === 8801 && rNfe.corpo.data.items[0].supplier_code !== "FRETE-CTE", j(rNfe.corpo).slice(0, 300));

    // ------------------------------------------------------------------ 7
    console.log("\n7. lançar e lembrar o centro");
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const nova = { cnpj: NOVA_TRANSP, nome: "Transportadora Nova Inventada" };
    const c1 = montar({}, pkiNova.emitente, nova);
    const rC1 = await enviar(tk.dono, c1.xml);
    check("transportadora nova: 201 e fornecedor criado", rC1.status === 201 && (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: NOVA_TRANSP } })) === 1, j(rC1.corpo).slice(0, 300));
    const lanc = await notas.lancarNotaAction(db, ator, rC1.corpo.data?.id, {
      establishment_id: loja.id, purchased_at: hoje, received: true, cost_center_id: centro,
      items: [{ item_number: 1, destination: "despesa" }],
      payment: { kind: "parcelas", installments: [{ due_date: new Date("2027-03-10T00:00:00Z"), amount: 350.75 }] },
    } as Dado);
    check("lançado como despesa, uma conta de 350,75", lanc.ok && lanc.data.launched_as === "despesa" && lanc.data.launch?.entries.length === 1 && lanc.data.launch.entries[0].amount === 350.75, j(lanc).slice(0, 500));
    const rC2 = await enviar(tk.dono, montar({}, pkiNova.emitente, nova).xml);
    const sug = rC2.corpo.data?.items?.[0]?.suggestion;
    check("o segundo CT-e da mesma transportadora já vem com o centro", sug?.source === "vinculo" && sug.destination === "despesa" && sug.cost_center_id === centro, j(sug));

    // ------------------------------------------------------------------ 8
    console.log("\n8. aviso de frete já lançado por uma venda");
    const aviso = async (quem = ator, id = rC2.corpo.data?.id) => cte.lerFreteJaLancadoAction(db, quem, id);
    const vazio = await aviso();
    check("sem venda: lista vazia", vazio.ok && vazio.data.length === 0, j(vazio));
    await abrirTurnoDeTeste(db, ator, loja.id);
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M260" } });
    const prod = (await cat.criarProdutoEmporioAction(db, ator, { name: "Produto M260", category_id: categoria.id, base_unit: "unidade" })) as Dado;
    const ap = (await cat.criarApresentacaoAction(db, ator, prod.data.id, { name: "Peça", base_qty: 1, is_sealed_package: false })) as Dado;
    const preco = (await cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: ap.data.id, price: 100 })) as Dado;
    if (!preco.ok) throw new Error(`preço: ${j(preco)}`);
    const E2 = await import("@/lib/actions/emporio-estoque");
    const imp = (await E2.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 10, unit_cost: 10 })) as Dado;
    if (!imp.ok) throw new Error(`implantar: ${j(imp)}`);
    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "M260 Comprador", phone: "(65) 99999-0000", document: "90000000002" } });
    const venda = (await V.venderAction(db, ator, {
      operation_key: `vd-${stamp}`, establishment_id: loja.id, customer_id: cliente.id, freight_amount: 40,
      items: [{ emporio_product_id: prod.data.id, presentation_id: ap.data.id, quantity: 1, unit_price: 100 }],
      payments: [{ kind: "pix", amount: 140, bank_account_id: banco.id }],
    } as Dado)) as Dado;
    check("a venda com frete saiu", venda.ok, j(venda));
    const contaFrete = (await P.financialEntry.findFirst({ where: { tenant_id: t.id, related_id: venda.data?.id, category: "Frete de entrega" } })) as Dado;
    const semTransp = await aviso();
    check("conta sem transportadora informada não aparece", semTransp.ok && semTransp.data.length === 0, j(semTransp));
    const fornecedorNovo = rC2.corpo.data?.supplier?.id;
    const def = await despesas.definirTransportadoraDoFreteAction(db, ator, contaFrete.id, { operation_key: `tr-${stamp}`, supplier_id: fornecedorNovo });
    check("transportadora informada na conta", def.ok, j(def));
    const com = await aviso();
    check("o aviso traz a conta, o valor, o vencimento e o número da venda", com.ok && com.data.length === 1 && com.data[0].entry_id === contaFrete.id && com.data[0].amount === 40 && !!com.data[0].due_date && com.data[0].sale_number === venda.data.number && com.data[0].description === "Frete de entrega", j(com));
    const outraNota = await aviso(ator, rSim.corpo.data?.id);
    check("CT-e de outra transportadora: vazio", outraNota.ok && outraNota.data.length === 0, j(outraNota));
    await prisma.financialEntry.update({ where: { id: contaFrete.id }, data: { emporio_supplier_id: rNfe.corpo.data.supplier.id } });
    const daNfe = await aviso(ator, rNfe.corpo.data.id);
    check("nota que é NF-e: vazio", daNfe.ok && daNfe.data.length === 0, j(daNfe));
    await prisma.financialEntry.update({ where: { id: contaFrete.id }, data: { emporio_supplier_id: fornecedorNovo, status: "cancelled" } });
    const cancelada = await aviso();
    check("conta cancelada não aparece", cancelada.ok && cancelada.data.length === 0, j(cancelada));
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
    limparPkiDeTeste(pkiNova);
    for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    for (const id of tenantIds) {
      try {
        // FKs NoAction: vínculos e notas antes de conta e produto
        await prisma.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch {
        check("limpeza: o tenant apaga", false, id);
      }
    }
  }

  console.log(falhas === 0 ? "\n✅ M260 passou" : `\n❌ M260: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
