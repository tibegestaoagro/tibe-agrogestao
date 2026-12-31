import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M242: Módulo 39 (Empório), Notas recebidas, F2b: o XML sem assinatura aceito, a nota digitada,
 * a origem da nota, o isolamento e a transportadora e a anotação (Q512, Q515, Q519).
 * Roda: `npm run test:m242` (precisa do `openssl` no PATH e do Redis local: gera a PKI de teste na hora).
 *
 * Escrita da spec e do contrato do plano (Costura 1, tarefas B3, B5 e B6), sem ler a implementação.
 * Tudo que é HTTP passa pela ROTA (Request construído com token); lançar e descartar de outra conta
 * passam pela action. XML e CNPJ só inventados.
 *
 * 1 o XML sem assinatura: sem aceite, com aceite, o aceite só vale com true; 2 natOp e origem da nota
 * assinada; 3 a nota digitada; 4 as recusas da digitada; 5 chave única entre as três origens;
 * 6 seguir pelo Lançar (digitada x XML equivalente); 7 papéis; 8 isolamento entre contas;
 * 9 o corpo com tenant_id; 10 notas antigas; 11 Q519: transportadora e anotação nos XMLs e na digitada;
 * 12 Q519: a rota PATCH da anotação; 13 nota avulsa digitada (o fornecedor sai do emitter_document);
 * 14 Q656: o NCM do item pela rota manual.
 */

import { assinarCom, cnpjDeTeste, cpfDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeRemontadaXml, montarNfeXml, type OpcoesNfe } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M242: Módulo 39 (Empório), Notas recebidas, F2b: XML sem assinatura aceito, nota digitada, origem, isolamento, transportadora e anotação\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const EMIT = cnpjDeTeste("11223344");
const OUTRA = cnpjDeTeste("99887766");
const DEST = cnpjDeTeste("55667788");
const DEST_B = cnpjDeTeste("77665544");
const DIG = cnpjDeTeste("30000001");
const DIG_EXISTENTE = cnpjDeTeste("30000002");
const DIG_SEM_NOME = cnpjDeTeste("30000003");
const DIG_DE_B = cnpjDeTeste("30000004");
// O XML do Lançar é assinado com o certificado de teste do EMIT (a PKI só tem EMIT e OUTRA).
const EMIT_LANCAR = EMIT;
const ORGAO_AVULSA = cnpjDeTeste("77001122");
const VENDEDOR_AVULSA = cnpjDeTeste("77001144");
const CNPJ_TRANSP = cnpjDeTeste("44332211");
const FRASE_DA_PERMISSAO = "Só o financeiro, o gerente geral e o dono podem cuidar das notas recebidas.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, code?: string, field?: string) =>
  r.status === status && (code === undefined || r.corpo?.error?.code === code) && (field === undefined || r.corpo?.error?.field === field);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const soma = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

async function chamar(
  tok: string,
  rota: () => Promise<Dado>,
  metodo: "GET" | "POST" | "PATCH",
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
  const E = await import("@/lib/emporio/estrutura");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const notas = await import("@/lib/actions/emporio-notas");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    lista: () => import("@/app/api/v1/emporio/received-invoices/route"),
    manual: () => import("@/app/api/v1/emporio/received-invoices/manual/route"),
    um: () => import("@/app/api/v1/emporio/received-invoices/[id]/route"),
    descartar: () => import("@/app/api/v1/emporio/received-invoices/[id]/discard/route"),
  };

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const userIds: string[] = [];

  try {
    instalarPkiDeTeste(pki);

    const base = (numero: number, over: Partial<OpcoesNfe> = {}): OpcoesNfe => ({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M242 Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens: [{ valor: 10000 }, { valor: 2550, quantidade: "3.0000", valor_unitario: "8.5000" }],
      duplicatas: [
        { numero: "001", vencimento: "2027-01-10", valor: 6275 },
        { numero: "002", vencimento: "2027-02-10", valor: 6275 },
      ],
      ...over,
    });
    const assinada = (numero: number, over: Partial<OpcoesNfe> = {}) => montarNfeXml({ ...base(numero, over), assinar: assinarCom(pki.emitente) });
    const remontada = (numero: number, over: Partial<OpcoesNfe> = {}) => montarNfeRemontadaXml(base(numero, over));
    const chaveDe = (emit: string, numero: number) => montarNfeXml({ ...base(numero), emitente: { cnpj: emit, nome: "x" } }).chave;

    // ------------------------------------------------------------------ o mundo
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M242 ${nome} ${stamp}`, document: `M242${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const mkUser = async (tenantId: string, nome: string, emporioRole?: "gerente_geral" | "financeiro" | "gestor" | "vendedor" | "caixa") => {
      const u = await prisma.user.create({
        data: {
          tenant_id: tenantId, name: `M242 ${nome}`, email: `m242-${nome}-${stamp}@teste.local`, password_hash: hash,
          role: emporioRole ? "OPERADOR" : "OWNER", ...(emporioRole ? { emporio_role: emporioRole } : {}),
        },
      });
      userIds.push(u.id);
      return u;
    };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");

    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M242", document: DEST } });
    const empresaArq = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa Arquivada M242", document: cnpjDeTeste("66554433"), archived_at: new Date() } });
    const empresaSemCnpj = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa Sem CNPJ M242", document: null } });
    const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M242", document: DEST_B } });
    const db = prismaForTenant(t.id) as Dado;
    const dbB = prismaForTenant(tB.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    await runSerializableTenantTransaction(dbB, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M242", company_id: empresa.id } });

    const dono = await mkUser(t.id, "dono");
    const gerente = await mkUser(t.id, "gerente", "gerente_geral");
    const financeiro = await mkUser(t.id, "fin", "financeiro");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    const caixa = await mkUser(t.id, "caixa", "caixa");
    const donoB = await mkUser(tB.id, "donob");
    const tk = {
      dono: await token(dono.email), gerente: await token(gerente.email), fin: await token(financeiro.email),
      vend: await token(vendedor.email), caixa: await token(caixa.email), donoB: await token(donoB.email),
    };
    const ator = { id: dono.id as string, role: dono.role as Dado };
    const atorB = { id: donoB.id as string, role: donoB.role as Dado };
    const zerarLimites = async () => {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    };
    await zerarLimites();

    const importar = (tok: string, xml: string, extra: Dado = {}) =>
      chamar(tok, R.lista, "POST", "emporio/received-invoices", { file_name: "nota.xml", content: xml, ...extra });
    const digitar = (tok: string, corpo: Dado) => chamar(tok, R.manual, "POST", "emporio/received-invoices/manual", corpo);
    const ler = (tok: string, id: string) => chamar(tok, R.um, "GET", `emporio/received-invoices/${id}`, undefined, { id });
    const anotar = (tok: string, id: string, corpo: Dado) => chamar(tok, R.um, "PATCH", `emporio/received-invoices/${id}`, corpo, { id });
    const descartar = (tok: string, id: string, reason: string) =>
      chamar(tok, R.descartar, "POST", `emporio/received-invoices/${id}/discard`, { reason }, { id });
    const linha = (id: string) => P.emporioReceivedInvoice.findFirst({ where: { id } }) as Promise<Dado>;
    const historico = (id: string) => P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: id } }) as Promise<Dado[]>;
    const contar = async () => ({
      compras: await P.emporioPurchase.count({ where: { tenant_id: t.id } }),
      estoque: await P.stockMovement.count({ where: { tenant_id: t.id } }),
      lanc: await P.financialEntry.count({ where: { tenant_id: t.id } }),
    });
    const itensDigitados = () => [
      { code: "SEM-01", description: "Semente de milho inventada", cfop: "5102", unit: "SC", quantity: 10, unit_price: 10, amount: 100 },
      { description: "Adubo inventado", cfop: "5102", unit: "KG", quantity: 4, unit_price: 50, amount: 200 },
      { description: "Calcario inventado", cfop: "5102", unit: "TN", quantity: 3, unit_price: 100, amount: 300 },
    ];
    const corpoDigitado = (numero: number, over: Dado = {}, emit = DIG): Dado => ({
      access_key: chaveDe(emit, numero),
      company_id: empresa.id,
      supplier_name: "Fornecedor Digitado M242",
      issued_on: "2026-11-10",
      items: itensDigitados(),
      ...over,
    });
    const antes = await contar();

    // ------------------------------------------------------------------ 1
    console.log("1. o XML sem assinatura: recusado sem aceite, aceito com o aceite, e o aceite só vale com true");
    const rem1 = remontada(3001, { natOp: "Compra para comercializacao inventada" });
    const semAceite = await importar(tk.dono, rem1.xml);
    check("sem aceite: 422 NFE_SEM_ASSINATURA no campo file, com details.pode_aceitar true", erroDe(semAceite, 422, "NFE_SEM_ASSINATURA", "file") && semAceite.corpo.error.details?.pode_aceitar === true, j(semAceite.corpo));
    check("e nada foi gravado (nem nota, nem fornecedor)", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 3001 } })) === 0 && (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: EMIT } })) === 0);
    const comString = await importar(tk.dono, rem1.xml, { aceitar_sem_assinatura: "true" });
    check("com aceitar_sem_assinatura: \"true\" (texto): continua recusado (422), nada gravado", comString.status === 422 && ["NFE_SEM_ASSINATURA", "VALIDATION_ERROR"].includes(comString.corpo?.error?.code) && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 3001 } })) === 0, j(comString.corpo));
    const comUm = await importar(tk.dono, rem1.xml, { aceitar_sem_assinatura: 1 });
    check("com aceitar_sem_assinatura: 1 (número): continua recusado, nada gravado", comUm.status === 422 && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 3001 } })) === 0, j(comUm.corpo));
    const viaAction = (await notas.importarNotaAction(db, ator, { file_name: "n.xml", content: rem1.xml, aceitar_sem_assinatura: "true" } as Dado)) as Dado;
    check("pela action (o agente do WhatsApp não passa pelo Zod): \"true\" em texto não vale, NFE_SEM_ASSINATURA", viaAction.ok === false && viaAction.code === "NFE_SEM_ASSINATURA" && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 3001 } })) === 0, j(viaAction));
    const viaActionFalse = (await notas.importarNotaAction(db, ator, { file_name: "n.xml", content: rem1.xml, aceitar_sem_assinatura: false } as Dado)) as Dado;
    check("pela action com false: NFE_SEM_ASSINATURA", viaActionFalse.ok === false && viaActionFalse.code === "NFE_SEM_ASSINATURA");
    const semHist = await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "nota.importar_sem_assinatura" } });
    check("recusa não vai ao Histórico", semHist === 0);

    const r1 = await importar(tk.dono, rem1.xml, { aceitar_sem_assinatura: true });
    const n1 = r1.corpo.data;
    check("com aceitar_sem_assinatura: true: 201, pendente", r1.status === 201 && n1?.status === "pendente", j(r1.corpo).slice(0, 300));
    check("origin xml_sem_assinatura na view, com protocolo e arquivo preenchidos", n1?.origin === "xml_sem_assinatura" && typeof n1.protocol === "string" && n1.protocol.length > 0 && n1.file_name === "nota.xml", j([n1?.origin, n1?.protocol, n1?.file_name]));
    check("a view traz o natOp em operation_nature", n1?.operation_nature === "Compra para comercializacao inventada", String(n1?.operation_nature));
    check("a view nunca leva o XML nem o hash", !("xml" in (n1 ?? {})) && !("sha256" in (n1 ?? {})) && !j(r1.corpo).includes("<nfeProc"));
    check("itens (2) e duplicatas (2) vieram do XML sem assinatura", n1?.items?.length === 2 && n1.installments?.length === 2 && n1.total_invoice === 125.5, j(n1?.total_invoice));
    const L1 = await linha(n1.id);
    check("no banco: origin xml_sem_assinatura, signature_official false, sem emissor do certificado", L1.origin === "xml_sem_assinatura" && L1.signature_official === false && L1.signature_issuer === null, j([L1.origin, L1.signature_official, L1.signature_issuer]));
    check("signature_accepted_by_id é quem aceitou (o ator)", L1.signature_accepted_by_id === dono.id, String(L1.signature_accepted_by_id));
    check("o XML fica guardado como veio, com o sha256 de 64 posições", L1.xml === rem1.xml && /^[0-9a-f]{64}$/.test(L1.sha256 ?? ""), String(L1.sha256));
    check("operation_nature gravado no banco", L1.operation_nature === "Compra para comercializacao inventada");
    const h1 = await historico(n1.id);
    check("Histórico nota.importar_sem_assinatura com a NF, o fornecedor, a chave e o sha256 inteiro", h1.some((h) => h.action === "nota.importar_sem_assinatura" && h.summary.includes("NF 3001 de Fornecedor Ficticio M242 Ltda") && h.summary.includes(L1.sha256) && h.summary.replace(/ /g, "").includes(L1.access_key)), j(h1.map((h) => [h.action, h.summary])));
    check("e NÃO grava a ação nota.importar comum", !h1.some((h) => h.action === "nota.importar"));
    const forn = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: EMIT } })) as Dado[];
    check("fornecedor novo criado pelo remontado: externo, com o CNPJ", forn.length === 1 && forn[0].kind === "externo" && n1?.supplier?.id === forn[0].id, j(forn.map((f) => f.kind)));
    const rRepetida = await importar(tk.dono, rem1.xml, { aceitar_sem_assinatura: true });
    check("o mesmo arquivo de novo: 409 NFE_REPETIDA no campo file, com o id da nota", erroDe(rRepetida, 409, "NFE_REPETIDA", "file") && rRepetida.corpo.error.details?.id === n1.id, j(rRepetida.corpo));
    const rAssinadaDaMesma = await importar(tk.dono, assinada(3001, { natOp: "Compra para comercializacao inventada" }).xml);
    check(
      "a MESMA nota, agora com assinatura: a cópia é trocada pela original, 200 com replaced_original (Q688)",
      rAssinadaDaMesma.status === 200 && rAssinadaDaMesma.corpo.data?.replaced_original === true && rAssinadaDaMesma.corpo.data.id === n1.id && (await linha(n1.id)).origin === "xml_assinado",
      j(rAssinadaDaMesma.corpo).slice(0, 300),
    );
    // Uma cópia que fica sem assinatura: a lista da seção 10 confere as três origens.
    check("(prepara) outra nota sem assinatura, que não é trocada", (await importar(tk.dono, remontada(3007).xml, { aceitar_sem_assinatura: true })).status === 201);
    const semProt = await importar(tk.dono, remontada(3002).xml.replace(/<protNFe[\s\S]*<\/protNFe>/, ""), { aceitar_sem_assinatura: true });
    check("sem protNFe, mesmo com o aceite: 422 NFE_SEM_PROTOCOLO, nada gravado", erroDe(semProt, 422, "NFE_SEM_PROTOCOLO", "file") && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 3002 } })) === 0, j(semProt.corpo));
    const outraChave = await importar(tk.dono, remontada(3002).xml.replace("<nNF>3002</nNF>", "<nNF>3003</nNF>"), { aceitar_sem_assinatura: true });
    check("chave que não confere, mesmo com o aceite: 422 NFE_CHAVE, nada gravado", erroDe(outraChave, 422, "NFE_CHAVE", "file"), j(outraChave.corpo));
    const homolog = await importar(tk.dono, remontada(3002, { tpAmb: "2" }).xml, { aceitar_sem_assinatura: true });
    check("homologação, mesmo com o aceite: 422 NFE_HOMOLOGACAO", erroDe(homolog, 422, "NFE_HOMOLOGACAO", "file"), j(homolog.corpo));
    const vendedorAceita = await importar(tk.vend, remontada(3004).xml, { aceitar_sem_assinatura: true });
    check("o vendedor não aceita nada: 403 com a frase da permissão", erroDe(vendedorAceita, 403, "FORBIDDEN") && vendedorAceita.corpo.error.message === FRASE_DA_PERMISSAO && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 3004 } })) === 0, j(vendedorAceita.corpo));
    const naoOficial = await importar(tk.dono, montarNfeXml({ ...base(3005), assinar: assinarCom(pki.foraDoPacote) }).xml, { aceitar_sem_assinatura: true });
    check("o aceite do sem assinatura não libera a assinatura NÃO OFICIAL: 422 NFE_ASSINATURA_NAO_OFICIAL", erroDe(naoOficial, 422, "NFE_ASSINATURA_NAO_OFICIAL", "file") && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 3005 } })) === 0, j(naoOficial.corpo));
    const semAssComAceiteNaoOficial = await importar(tk.dono, remontada(3006).xml, { aceitar_assinatura_nao_oficial: true });
    check("e o aceite da não oficial não libera o sem assinatura (o inverso)", erroDe(semAssComAceiteNaoOficial, 422, "NFE_SEM_ASSINATURA", "file"), j(semAssComAceiteNaoOficial.corpo));
    check("nenhuma compra, movimento de estoque nem lançamento nasceu", j(antes) === j(await contar()));

    // ------------------------------------------------------------------ 2
    console.log("\n2. a nota assinada guarda a origem e o natOp");
    await zerarLimites();
    const xmlA = assinada(3010, { natOp: "Venda de producao inventada" });
    const rA = await importar(tk.dono, xmlA.xml);
    const nA = rA.corpo.data;
    check("assinada: 201 com origin xml_assinado e o natOp em operation_nature", rA.status === 201 && nA?.origin === "xml_assinado" && nA.operation_nature === "Venda de producao inventada", j(rA.corpo).slice(0, 300));
    const LA = await linha(nA.id);
    // O emissor só é guardado quando a assinatura NÃO é oficial (regra anterior à F2b, mantida).
    check("no banco: origin xml_assinado, assinatura oficial, ninguém aceitou, sem emissor guardado", LA.origin === "xml_assinado" && LA.signature_official === true && LA.signature_accepted_by_id === null && LA.signature_issuer === null, j([LA.origin, LA.signature_official, LA.signature_accepted_by_id, LA.signature_issuer]));
    check("protocol, file_name, sha256 e xml preenchidos", !!LA.protocol && !!LA.file_name && /^[0-9a-f]{64}$/.test(LA.sha256 ?? "") && LA.xml === xmlA.xml);
    const hA = await historico(nA.id);
    check("Histórico segue nota.importar (não a do sem assinatura)", hA.some((h) => h.action === "nota.importar") && !hA.some((h) => h.action === "nota.importar_sem_assinatura"));
    const rSemNat = await importar(tk.dono, assinada(3011).xml);
    check("assinada sem natOp: operation_nature null, sem recusa", rSemNat.status === 201 && rSemNat.corpo.data.operation_nature === null && (await linha(rSemNat.corpo.data.id)).operation_nature === null, j(rSemNat.corpo).slice(0, 200));

    // ------------------------------------------------------------------ 3
    console.log("\n3. a nota digitada: criação");
    await P.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "Fornecedor Existente M242", person_kind: "pj", document: DIG_EXISTENTE } });
    const numDig = 5001;
    const corpo3 = corpoDigitado(numDig, { freight: 10, discount: 5, other_expenses: 1, total_invoice: 606, operation_nature: "Compra inventada", installments: [{ due_date: "2027-01-10", amount: 300 }, { due_date: "2027-02-10", amount: 306 }] });
    const r3 = await digitar(tk.dono, corpo3);
    const n3 = r3.corpo.data;
    check("201, pendente, origin digitada", r3.status === 201 && n3?.status === "pendente" && n3.origin === "digitada", j(r3.corpo).slice(0, 400));
    check("a view traz protocol e file_name nulos", n3?.protocol === null && n3?.file_name === null, j([n3?.protocol, n3?.file_name]));
    check("a view nunca leva o XML nem o hash", !("xml" in (n3 ?? {})) && !("sha256" in (n3 ?? {})));
    check("a view traz operation_nature, o total calculado e a empresa", n3?.operation_nature === "Compra inventada" && n3.total_invoice === 606 && n3.company?.id === empresa.id, j([n3?.operation_nature, n3?.total_invoice]));
    check("3 itens e 2 parcelas", n3?.items?.length === 3 && n3.installments?.length === 2, j([n3?.items?.length, n3?.installments?.length]));
    const L3 = await linha(n3.id);
    check("no banco: sem protocolo, arquivo, sha256, XML nem data de autorização", L3.protocol === null && L3.file_name === null && L3.sha256 === null && L3.xml === null && L3.authorized_at === null, j([L3.protocol, L3.file_name, L3.sha256, L3.xml, L3.authorized_at]));
    check("no banco: origin digitada, assinatura não oficial, sem emissor nem quem aceitou", L3.origin === "digitada" && L3.signature_official === false && L3.signature_issuer === null && L3.signature_accepted_by_id === null, j([L3.origin, L3.signature_official]));
    check("número e série da chave, empresa, destinatário e quem digitou", L3.number === numDig && L3.series === 1 && L3.company_id === empresa.id && L3.recipient_document === DEST && L3.imported_by_id === dono.id, j([L3.number, L3.series, L3.recipient_document]));
    check("o emitente é o CNPJ da chave e o nome é o do fornecedor", L3.emitter_document === DIG && L3.emitter_name === "Fornecedor Digitado M242", j([L3.emitter_document, L3.emitter_name]));
    check("issued_at é a data digitada às 12:00 de Brasília", new Date(L3.issued_at).toISOString() === "2026-11-10T15:00:00.000Z", new Date(L3.issued_at).toISOString());
    check("a chave gravada é a do corpo (44 dígitos)", L3.access_key === corpo3.access_key && L3.access_key.length === 44);
    check("totais: produtos 600, frete 10, desconto 5, outras 1, nota 606", Number(L3.total_products) === 600 && Number(L3.total_freight) === 10 && Number(L3.total_discount) === 5 && Number(L3.total_other) === 1 && Number(L3.total_invoice) === 606, j([L3.total_products, L3.total_freight, L3.total_discount, L3.total_other, L3.total_invoice]));
    const it3 = (await P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: n3.id }, orderBy: { item_number: "asc" } })) as Dado[];
    check("itens numerados 1, 2, 3, com a unidade, o CFOP e o valor", it3.map((x) => x.item_number).join() === "1,2,3" && it3[0].unit === "SC" && it3[1].cfop === "5102" && Number(it3[2].amount) === 300 && it3[0].in_total === true, j(it3.map((x) => x.item_number)));
    check("rateio do frete entre os itens: soma 10,00 e proporcional (o de 300 leva mais que o de 100)", soma(it3.map((x) => Number(x.freight))) === 10 && Number(it3[2].freight) > Number(it3[0].freight), j(it3.map((x) => Number(x.freight))));
    check("rateio do desconto (5,00) e das outras despesas (1,00)", soma(it3.map((x) => Number(x.discount))) === 5 && soma(it3.map((x) => Number(x.other))) === 1, j(it3.map((x) => [Number(x.discount), Number(x.other)])));
    check("supplier_code: o code informado, ou D: + a descrição em maiúscula", it3[0].supplier_code === "SEM-01" && it3[1].supplier_code === "D:ADUBO INVENTADO" && it3[2].supplier_code === "D:CALCARIO INVENTADO", j(it3.map((x) => x.supplier_code)));
    const pa3 = (await P.emporioReceivedInvoiceInstallment.findMany({ where: { invoice_id: n3.id }, orderBy: { number: "asc" } })) as Dado[];
    check("parcelas gravadas: 001 e 002, com os vencimentos e os valores", pa3.length === 2 && pa3[0].number === "001" && pa3[1].number === "002" && Number(pa3[0].amount) === 300 && Number(pa3[1].amount) === 306 && new Date(pa3[0].due_date).toISOString().startsWith("2027-01-10"), j(pa3.map((x) => [x.number, Number(x.amount)])));
    const f3 = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: DIG } })) as Dado[];
    check("fornecedor novo (com supplier_name): externo, com o CNPJ da chave e o nome digitado", f3.length === 1 && f3[0].kind === "externo" && f3[0].name === "Fornecedor Digitado M242" && n3?.supplier?.id === f3[0].id, j(f3.map((x) => [x.kind, x.name])));
    const h3 = await historico(n3.id);
    check("Histórico nota.digitar: \"Digitou a NF 5001 de ...\", com a chave e \"a partir da nota impressa\"", h3.some((h) => h.action === "nota.digitar" && h.summary.startsWith(`Digitou a NF ${numDig} de Fornecedor Digitado M242`) && h.summary.replace(/ /g, "").includes(L3.access_key) && h.summary.includes("a partir da nota impressa")), j(h3.map((h) => [h.action, h.summary])));
    check("e fornecedor.cadastrar do fornecedor novo", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "fornecedor.cadastrar", summary: { contains: "Fornecedor Digitado M242" } } })) === 1);
    check("nenhuma compra, estoque nem lançamento nasceu (a digitada fica pendente)", j(antes) === j(await contar()));
    const lida = await ler(tk.dono, n3.id);
    check("GET da nota digitada: origin digitada, protocol e file_name nulos", lida.status === 200 && lida.corpo.data.origin === "digitada" && lida.corpo.data.protocol === null && lida.corpo.data.file_name === null, j(lida.corpo).slice(0, 200));

    const rExiste = await digitar(tk.dono, corpoDigitado(5002, { supplier_name: "Nome Que Deve Ser Ignorado" }, DIG_EXISTENTE));
    const fExiste = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: DIG_EXISTENTE } })) as Dado[];
    check("fornecedor existente por CNPJ: reaproveitado, sem criar outro e sem trocar o nome", rExiste.status === 201 && fExiste.length === 1 && fExiste[0].name === "Fornecedor Existente M242" && rExiste.corpo.data.supplier.id === fExiste[0].id, j(rExiste.corpo).slice(0, 300));
    check("e o emitter_name da nota é o do fornecedor existente", (await linha(rExiste.corpo.data.id)).emitter_name === "Fornecedor Existente M242");
    const rExisteSemNome = await digitar(tk.dono, (() => { const c = corpoDigitado(5003, {}, DIG_EXISTENTE); delete c.supplier_name; return c; })());
    check("fornecedor existente: supplier_name pode faltar (201)", rExisteSemNome.status === 201, j(rExisteSemNome.corpo).slice(0, 300));
    check("fornecedor existente não grava outro fornecedor.cadastrar", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "fornecedor.cadastrar", summary: { contains: "Fornecedor Existente M242" } } })) === 0);

    // ------------------------------------------------------------------ 4
    console.log("\n4. as recusas da digitada");
    const semNome = await digitar(tk.dono, (() => { const c = corpoDigitado(5010, {}, DIG_SEM_NOME); delete c.supplier_name; return c; })());
    check("fornecedor novo sem nome: 422 no campo supplier_name, com a frase", erroDe(semNome, 422, undefined, "supplier_name") && semNome.corpo.error.message === "Informe o nome do fornecedor: este CNPJ ainda não está em Fornecedores.", j(semNome.corpo));
    check("e nada foi gravado (nem nota, nem fornecedor)", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 5010 } })) === 0 && (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: DIG_SEM_NOME } })) === 0);
    const nomeVazio = await digitar(tk.dono, corpoDigitado(5010, { supplier_name: "   " }, DIG_SEM_NOME));
    check("supplier_name só com espaços vale como vazio: 422 supplier_name", erroDe(nomeVazio, 422, undefined, "supplier_name"), j(nomeVazio.corpo));
    const dv = chaveDe(DIG, 5011);
    const chaveRuim = await digitar(tk.dono, corpoDigitado(5011, { access_key: dv.slice(0, 43) + ((Number(dv[43]) + 1) % 10) }));
    check("chave com dígito errado: 422 CHAVE_INVALIDA no campo access_key", erroDe(chaveRuim, 422, "CHAVE_INVALIDA", "access_key"), j(chaveRuim.corpo));
    const m65 = await digitar(tk.dono, corpoDigitado(5012, { access_key: montarNfeXml({ ...base(5012), mod: "65" }).chave }));
    check("modelo 65: 422 NFE_MODELO no campo access_key", erroDe(m65, 422, "NFE_MODELO", "access_key"), j(m65.corpo));
    const arq = await digitar(tk.dono, corpoDigitado(5013, { company_id: empresaArq.id }));
    check("empresa arquivada: 422 no campo company_id", erroDe(arq, 422, undefined, "company_id"), j(arq.corpo));
    const semCnpj = await digitar(tk.dono, corpoDigitado(5014, { company_id: empresaSemCnpj.id }));
    check("empresa sem CNPJ: 422 no campo company_id, com a frase", erroDe(semCnpj, 422, undefined, "company_id") && semCnpj.corpo.error.message === "Cadastre o CNPJ da empresa em Configurações > Empresas para lançar notas dela.", j(semCnpj.corpo));
    const deOutra = await digitar(tk.dono, corpoDigitado(5015, { company_id: empresaB.id }));
    check("empresa de OUTRA conta: 404 NOT_FOUND no campo company_id (nunca vaza)", erroDe(deOutra, 404, "NOT_FOUND", "company_id") && !j(deOutra.corpo).includes(empresaB.name), j(deOutra.corpo));
    const inexistente = await digitar(tk.dono, corpoDigitado(5016, { company_id: "nao-existe" }));
    check("empresa inexistente: 404 no campo company_id", erroDe(inexistente, 404, "NOT_FOUND", "company_id"), j(inexistente.corpo));
    const totalErrado = await digitar(tk.dono, corpoDigitado(5017, { total_invoice: 1 }));
    check("total_invoice que não bate: 422 NFE_TOTAL_DIVERGENTE no campo total_invoice", erroDe(totalErrado, 422, "NFE_TOTAL_DIVERGENTE", "total_invoice"), j(totalErrado.corpo));
    const parcelasErradas = await digitar(tk.dono, corpoDigitado(5018, { installments: [{ due_date: "2027-01-10", amount: 100 }] }));
    check("parcelas que não somam: 422 NFE_PARCELAS_DIVERGENTES no campo installments", erroDe(parcelasErradas, 422, "NFE_PARCELAS_DIVERGENTES", "installments"), j(parcelasErradas.corpo));
    const futura = await digitar(tk.dono, corpoDigitado(5019, { issued_on: "2099-11-10" }));
    check("data futura: 422 no campo issued_on", erroDe(futura, 422, undefined, "issued_on"), j(futura.corpo));
    const outroMes = await digitar(tk.dono, corpoDigitado(5019, { issued_on: "2026-10-10" }));
    check("mês diferente do da chave: 422 no campo issued_on", erroDe(outroMes, 422, undefined, "issued_on"), j(outroMes.corpo));
    const semItens = await digitar(tk.dono, corpoDigitado(5019, { items: [] }));
    check("sem itens: 422 no campo items", erroDe(semItens, 422, undefined, "items"), j(semItens.corpo));
    const itemRuim = await digitar(tk.dono, corpoDigitado(5019, { items: [itensDigitados()[0], { ...itensDigitados()[1], quantity: 0 }] }));
    check("quantidade 0 no item 2: 422 no campo items, \"Item 2: ...\"", erroDe(itemRuim, 422, undefined, "items") && String(itemRuim.corpo.error.message).startsWith("Item 2: "), j(itemRuim.corpo));
    check("nenhuma das recusas gravou nota", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: { gte: 5010, lte: 5019 } } })) === 0);
    const semData = await digitar(tk.dono, (() => { const c = corpoDigitado(5019); delete c.issued_on; return c; })());
    check("sem issued_on: 422 no campo issued_on", erroDe(semData, 422, undefined, "issued_on"), j(semData.corpo));
    const semEmpresa = await digitar(tk.dono, (() => { const c = corpoDigitado(5019); delete c.company_id; return c; })());
    check("sem company_id: 422 no campo company_id", erroDe(semEmpresa, 422, undefined, "company_id"), j(semEmpresa.corpo));

    // ------------------------------------------------------------------ 5
    console.log("\n5. chave única na conta, entre as três origens");
    const repetida = await digitar(tk.dono, corpo3);
    check("a mesma digitada de novo: 409 NFE_REPETIDA no campo access_key, com o id", erroDe(repetida, 409, "NFE_REPETIDA", "access_key") && repetida.corpo.error.details?.id === n3.id, j(repetida.corpo));
    check("só uma nota com essa chave", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, access_key: corpo3.access_key } })) === 1);
    const contraXml = await digitar(tk.dono, corpoDigitado(3010, { issued_on: "2026-11-10", company_id: empresa.id }, EMIT));
    check("digitar a chave de uma nota já importada por XML assinado: 409 NFE_REPETIDA, campo access_key, id da importada", erroDe(contraXml, 409, "NFE_REPETIDA", "access_key") && contraXml.corpo.error.details?.id === nA.id, j(contraXml.corpo));
    const contraSemAss = await digitar(tk.dono, corpoDigitado(3001, { issued_on: "2026-11-10" }, EMIT));
    check("digitar a chave de uma importada sem assinatura: 409 NFE_REPETIDA", erroDe(contraSemAss, 409, "NFE_REPETIDA", "access_key") && contraSemAss.corpo.error.details?.id === n1.id, j(contraSemAss.corpo));
    const digitaPrimeiro = await digitar(tk.dono, corpoDigitado(3020, { supplier_name: "Fornecedor Ficticio M242 Ltda" }, EMIT));
    check("(prepara) a digitada da NF 3020 entra", digitaPrimeiro.status === 201, j(digitaPrimeiro.corpo).slice(0, 200));
    const depoisXml = await importar(tk.dono, assinada(3020).xml);
    check("e o XML assinado da mesma nota depois: 409 NFE_REPETIDA (a digitada trava o XML), com o id da digitada", erroDe(depoisXml, 409, "NFE_REPETIDA", "file") && depoisXml.corpo.error.details?.id === digitaPrimeiro.corpo.data?.id, j(depoisXml.corpo));
    const depoisSemAss = await importar(tk.dono, remontada(3020).xml, { aceitar_sem_assinatura: true });
    check("e o XML sem assinatura da mesma nota: 409 NFE_REPETIDA", erroDe(depoisSemAss, 409, "NFE_REPETIDA", "file"), j(depoisSemAss.corpo));
    const doisAoMesmoTempo = await Promise.all([digitar(tk.dono, corpoDigitado(5030)), digitar(tk.dono, corpoDigitado(5030))]);
    const status2 = doisAoMesmoTempo.map((x) => x.status).sort();
    check("duas digitações da mesma chave ao mesmo tempo: uma 201 e uma 409, e só uma nota", status2.join() === "201,409" && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 5030 } })) === 1, j(doisAoMesmoTempo.map((x) => [x.status, x.corpo?.error?.code])));

    // ------------------------------------------------------------------ 6
    console.log("\n6. seguir pelo Lançar: a digitada vale o mesmo que o XML equivalente");
    await zerarLimites();
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M242" } });
    const mkProduto = async (nome: string) => {
      const r = (await cat.criarProdutoEmporioAction(db, ator, { name: nome, category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      return r.data.id as string;
    };
    const pA = await mkProduto("Produto A M242");
    const pB = await mkProduto("Produto B M242");
    const hoje = dia(hojeEmBrasilia());
    // XML equivalente: 2 itens, frete de 5,00 já rateado como o servidor rateia (333 + 167 centavos)
    const xmlL = montarNfeXml({
      ...base(6001),
      emitente: { cnpj: EMIT_LANCAR, nome: "Fornecedor Lancar M242 Ltda", ie: "123456789" },
      itens: [
        { codigo: "L-1", cfop: "1102", valor: 10000, frete: 333, quantidade: "10.0000", valor_unitario: "10.00" },
        { codigo: "L-2", cfop: "1102", valor: 5000, frete: 167, quantidade: "5.0000", valor_unitario: "10.00" },
      ],
      duplicatas: undefined,
      assinar: assinarCom(pki.emitente),
    });
    const rl1 = await importar(tk.dono, xmlL.xml);
    check("(prepara) o XML equivalente entra", rl1.status === 201 && rl1.corpo.data.total_invoice === 155, j(rl1.corpo).slice(0, 200));
    const rl2 = await digitar(tk.dono, {
      access_key: chaveDe(EMIT_LANCAR, 6002),
      company_id: empresa.id,
      supplier_name: "Nao usado, o fornecedor ja existe",
      issued_on: "2026-11-10",
      freight: 5,
      items: [
        { code: "L-1", description: "Produto de teste 1", cfop: "1102", unit: "UN", quantity: 10, unit_price: 10, amount: 100 },
        { code: "L-2", description: "Produto de teste 2", cfop: "1102", unit: "UN", quantity: 5, unit_price: 10, amount: 50 },
      ],
    });
    check("(prepara) a digitada equivalente entra, com o mesmo fornecedor e total 155,00", rl2.status === 201 && rl2.corpo.data.total_invoice === 155 && rl2.corpo.data.supplier.id === rl1.corpo.data.supplier.id, j(rl2.corpo).slice(0, 200));
    const its = () => [{ item_number: 1, destination: "mercadoria", emporio_product_id: pA }, { item_number: 2, destination: "mercadoria", emporio_product_id: pB }];
    const pagamento = () => ({ kind: "parcelas" as const, installments: [{ due_date: dia("2027-01-10"), amount: 77.5 }, { due_date: dia("2027-02-10"), amount: 77.5 }] });
    const lancar = async (id: string) => (await notas.lancarNotaAction(db, ator, id, { establishment_id: loja.id, purchased_at: hoje, received: true, items: its(), payment: pagamento() } as Dado)) as Dado;
    const lx = await lancar(rl1.corpo.data.id);
    const ld = await lancar(rl2.corpo.data.id);
    check("o XML lança (compra)", lx.ok === true && lx.data.launched_as === "compra", j(lx).slice(0, 300));
    check("a digitada lança (compra)", ld.ok === true && ld.data.launched_as === "compra", j(ld).slice(0, 300));
    check("a compra vale a mesma coisa (155,00) nas duas", lx.data?.launch?.purchase?.total === 155 && ld.data?.launch?.purchase?.total === 155, j([lx.data?.launch?.purchase?.total, ld.data?.launch?.purchase?.total]));
    const linhasCompra = async (id: string) => ((await P.emporioPurchaseItem.findMany({ where: { purchase_id: id } })) as Dado[]).map((i) => [i.emporio_product_id, Number(i.freight_share), Number(i.item_total), Number(i.unit_cost)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const cx = await linhasCompra(lx.data?.launch?.purchase?.id);
    const cd = await linhasCompra(ld.data?.launch?.purchase?.id);
    check("os itens da compra são iguais (produto, frete do item, valor e custo unitário)", cx.length === 2 && j(cx) === j(cd), j({ cx, cd }));
    check("o frete do item vem do rateio: 3,33 e 1,67", j(cd.map((x) => x[1]).sort()) === j([1.67, 3.33]), j(cd));
    const ex = (lx.data?.launch?.entries ?? []).map((e: Dado) => [e.amount, String(e.due_date).slice(0, 10)]);
    const ed = (ld.data?.launch?.entries ?? []).map((e: Dado) => [e.amount, String(e.due_date).slice(0, 10)]);
    check("as contas a pagar são iguais (2 de 77,50, nos mesmos vencimentos)", ex.length === 2 && j(ex) === j(ed), j({ ex, ed }));
    const estX = await P.stockMovement.count({ where: { purchase_id: lx.data?.launch?.purchase?.id } });
    const estD = await P.stockMovement.count({ where: { purchase_id: ld.data?.launch?.purchase?.id } });
    check("o estoque entrou igual (2 movimentos em cada)", estX === 2 && estD === 2, j([estX, estD]));
    const hl = await historico(rl2.corpo.data.id);
    const lancou = hl.find((h) => h.action === "nota.lancar");
    check("o Histórico do lançar da digitada existe e NÃO traz \"arquivo )\" nem hash", !!lancou && !lancou.summary.includes("arquivo )") && !/arquivo [0-9a-f]{8}/.test(lancou.summary) && !lancou.summary.includes("undefined") && !lancou.summary.includes("null"), j(lancou?.summary));
    const hlx = await historico(rl1.corpo.data.id);
    check("e o da nota por XML segue com o arquivo (o texto de antes não mudou)", /arquivo [0-9a-f]{64}\)/.test(hlx.find((h) => h.action === "nota.lancar")?.summary ?? ""), j(hlx.find((h) => h.action === "nota.lancar")?.summary));
    // descartar e voltar também não quebram em nota digitada
    const dg = await digitar(tk.dono, corpoDigitado(5040));
    const dd = await descartar(tk.dono, dg.corpo.data.id, "digitada por engano");
    const hd = await historico(dg.corpo.data.id);
    check("descartar a digitada: 200, e o Histórico não traz \"arquivo )\"", dd.status === 200 && dd.corpo.data.status === "descartada" && hd.filter((h) => h.action.startsWith("nota.descartar")).every((h) => !h.summary.includes("arquivo )") && !h.summary.includes("undefined")), j([dd.status, hd.map((h) => h.summary)]));
    const reabrir = (await notas.voltarNotaParaPendenteAction(db, ator, dg.corpo.data.id)) as Dado;
    const hv = await historico(dg.corpo.data.id);
    check("voltar a digitada para pendente: ok, sem \"arquivo )\" no Histórico", reabrir.ok === true && hv.every((h) => !h.summary.includes("arquivo )") && !h.summary.includes("undefined")), j(reabrir).slice(0, 200));

    // ------------------------------------------------------------------ 7
    console.log("\n7. quem pode digitar");
    const corpoPapel = (n: number) => corpoDigitado(n, { supplier_name: "Fornecedor Papel M242" }, cnpjDeTeste(`4000${String(n).slice(-4)}`));
    for (const [papel, tok] of [["vendedor da loja", tk.vend], ["caixa", tk.caixa]] as const) {
      const r = await digitar(tok, corpoPapel(5100));
      check(`${papel}: 403 FORBIDDEN com a frase da permissão`, erroDe(r, 403, "FORBIDDEN") && r.corpo.error.message === FRASE_DA_PERMISSAO, j(r.corpo));
    }
    check("as recusas não gravaram nada", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 5100 } })) === 0);
    for (const [papel, tok, n] of [["financeiro", tk.fin, 5101], ["gerente geral", tk.gerente, 5102], ["dono", tk.dono, 5103]] as const) {
      const r = await digitar(tok, corpoPapel(n));
      check(`${papel}: 201`, r.status === 201, j(r.corpo).slice(0, 200));
    }
    const semToken = await digitar("", corpoPapel(5104));
    check("sem sessão: 401", semToken.status === 401, String(semToken.status));

    // ------------------------------------------------------------------ 8
    console.log("\n8. isolamento: a conta B não lê, não descarta, não lança, não anota, e não reaproveita nada da conta A");
    const alvo = n3.id as string;
    const rLerB = await ler(tk.donoB, alvo);
    const rDescB = await descartar(tk.donoB, alvo, "tentando de outra conta");
    const rLancB = (await notas.lancarNotaAction(dbB, atorB, alvo, { establishment_id: loja.id, purchased_at: hoje, received: true, items: [] } as Dado)) as Dado;
    const rAnotB = await anotar(tk.donoB, alvo, { notes: "invasão" });
    check("B lê a digitada de A: 404", erroDe(rLerB, 404, "NOT_FOUND"), j(rLerB.corpo));
    check("B descarta a digitada de A: 404", erroDe(rDescB, 404, "NOT_FOUND"), j(rDescB.corpo));
    check("B lança a digitada de A (pela action): NOT_FOUND", rLancB.ok === false && rLancB.code === "NOT_FOUND", j(rLancB));
    check("B anota a digitada de A: 404", erroDe(rAnotB, 404, "NOT_FOUND"), j(rAnotB.corpo));
    const LA3 = await linha(alvo);
    check("a nota de A segue pendente, sem anotação e sem compra", LA3.status === "pendente" && LA3.notes === null && LA3.purchase_id === null, j([LA3.status, LA3.notes]));
    const lB = await chamar(tk.donoB, R.lista, "GET", "emporio/received-invoices");
    check("a lista de B é vazia", lB.status === 200 && lB.corpo.meta.total === 0 && !j(lB.corpo).includes(alvo));
    await P.emporioSupplier.create({ data: { tenant_id: tB.id, kind: "externo", name: "Fornecedor da Conta B", person_kind: "pj", document: DIG_DE_B } });
    const semNomeComDeB = await digitar(tk.dono, (() => { const c = corpoDigitado(5200, {}, DIG_DE_B); delete c.supplier_name; return c; })());
    check("fornecedor da conta B com o mesmo CNPJ NÃO é reaproveitado: sem nome, A recusa em supplier_name", erroDe(semNomeComDeB, 422, undefined, "supplier_name"), j(semNomeComDeB.corpo));
    const comNomeComDeB = await digitar(tk.dono, corpoDigitado(5200, { supplier_name: "Fornecedor Novo na Conta A" }, DIG_DE_B));
    const fA = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: DIG_DE_B } })) as Dado[];
    const fB = (await P.emporioSupplier.findMany({ where: { tenant_id: tB.id, document: DIG_DE_B } })) as Dado[];
    check("com nome: A cria o SEU fornecedor, B segue com o dele, intacto", comNomeComDeB.status === 201 && fA.length === 1 && fB.length === 1 && fA[0].id !== fB[0].id && fB[0].name === "Fornecedor da Conta B", j([fA.map((x) => x.name), fB.map((x) => x.name)]));
    check("a nota de A aponta para o fornecedor de A", comNomeComDeB.corpo.data?.supplier?.id === fA[0]?.id);
    const donoBdigita = await digitar(tk.donoB, { ...corpoDigitado(5201, {}, DIG), company_id: empresa.id });
    check("B digitando com a empresa de A: 404 no campo company_id", erroDe(donoBdigita, 404, "NOT_FOUND", "company_id"), j(donoBdigita.corpo));
    const mesmaChaveEmB = await digitar(tk.donoB, { ...corpo3, company_id: empresaB.id, supplier_name: "Fornecedor Digitado B" });
    check("a MESMA chave que A já tem entra em B (a unicidade é por conta)", mesmaChaveEmB.status === 201 && (await P.emporioReceivedInvoice.count({ where: { access_key: corpo3.access_key } })) === 2, j(mesmaChaveEmB.corpo).slice(0, 200));

    // ------------------------------------------------------------------ 9
    console.log("\n9. tenant_id no corpo nunca vale");
    const comTenant = await digitar(tk.dono, { ...corpoDigitado(5300, { supplier_name: "Fornecedor Tenant M242" }, cnpjDeTeste("30000009")), tenant_id: tB.id });
    const lt = comTenant.status === 201 ? await linha(comTenant.corpo.data.id) : null;
    check("o corpo com tenant_id de outra conta: a nota é gravada na conta de quem chamou", comTenant.status === 201 && lt?.tenant_id === t.id, j([comTenant.status, lt?.tenant_id]));
    check("e a conta B não ganhou nada", (await P.emporioReceivedInvoice.count({ where: { tenant_id: tB.id, number: 5300 } })) === 0 && !j(comTenant.corpo).includes(tB.id));

    // ------------------------------------------------------------------ 10
    console.log("\n10. notas antigas: o padrão do banco é xml_assinado, com tudo preenchido");
    const forn0 = (await P.emporioSupplier.findFirst({ where: { tenant_id: t.id, document: EMIT } })) as Dado;
    const antiga = (await P.emporioReceivedInvoice.create({
      data: {
        tenant_id: t.id, company_id: empresa.id, supplier_id: forn0.id, access_key: chaveDe(EMIT, 7001), number: 7001, series: 1,
        issued_at: new Date("2026-11-10T13:30:00Z"), authorized_at: new Date("2026-11-10T13:31:00Z"), protocol: "135260000000001",
        emitter_document: EMIT, emitter_name: "Fornecedor Antigo", recipient_document: DEST, total_products: 10, total_freight: 0, total_insurance: 0,
        total_discount: 0, total_other: 0, total_ipi: 0, total_icms_st: 0, total_invoice: 10, imported_by_id: dono.id,
        file_name: "antiga.xml", sha256: "a".repeat(64), xml: "<nfeProc/>",
      },
    })) as Dado;
    check("uma nota criada SEM informar origin sai xml_assinado (o default do banco)", antiga.origin === "xml_assinado", String(antiga.origin));
    check("e com os campos do XML preenchidos, a natureza e a Q519 nulas", antiga.xml === "<nfeProc/>" && antiga.sha256 === "a".repeat(64) && antiga.protocol === "135260000000001" && antiga.file_name === "antiga.xml" && antiga.operation_nature === null && antiga.carrier_name === null && antiga.carrier_document === null && antiga.freight_payer === null && antiga.additional_info === null && antiga.notes === null, j(antiga).slice(0, 300));
    const vAntiga = await ler(tk.dono, antiga.id);
    check("a view da antiga: origin xml_assinado, protocol e file_name preenchidos, operation_nature nulo", vAntiga.status === 200 && vAntiga.corpo.data.origin === "xml_assinado" && vAntiga.corpo.data.protocol === "135260000000001" && vAntiga.corpo.data.file_name === "antiga.xml" && vAntiga.corpo.data.operation_nature === null, j(vAntiga.corpo).slice(0, 300));
    const todasXml = (await P.emporioReceivedInvoice.findMany({ where: { tenant_id: t.id, origin: "xml_assinado" } })) as Dado[];
    check("toda nota xml_assinado da conta tem xml, sha256, protocol e file_name", todasXml.length >= 3 && todasXml.every((x) => !!x.xml && !!x.sha256 && !!x.protocol && !!x.file_name), String(todasXml.length));
    const todasDigitadas = (await P.emporioReceivedInvoice.findMany({ where: { tenant_id: t.id, origin: "digitada" } })) as Dado[];
    check("e toda digitada tem os quatro nulos", todasDigitadas.length >= 5 && todasDigitadas.every((x) => x.xml === null && x.sha256 === null && x.protocol === null && x.file_name === null), String(todasDigitadas.length));
    const lista = await chamar(tk.dono, R.lista, "GET", "emporio/received-invoices?per_page=100");
    const porOrigem = (o: string) => (lista.corpo.data as Dado[]).filter((x) => x.origin === o).length;
    check("a lista traz origin em cada linha: xml_assinado, xml_sem_assinatura e digitada", lista.status === 200 && (lista.corpo.data as Dado[]).every((x) => typeof x.origin === "string") && porOrigem("xml_assinado") >= 3 && porOrigem("xml_sem_assinatura") >= 1 && porOrigem("digitada") >= 5, j(["xml_assinado", "xml_sem_assinatura", "digitada"].map(porOrigem)));

    // ------------------------------------------------------------------ 11
    console.log("\n11. Q519: transportadora e informações complementares (todos opcionais)");
    await zerarLimites();
    const quatroNulos = (x: Dado) => x.carrier_name === null && x.carrier_document === null && x.freight_payer === null && x.notes === null;
    check("a digitada da seção 3 (SEM nenhum dos quatro) foi guardada, e a view e o banco os trazem nulos", quatroNulos(n3) && n3.additional_info === null && quatroNulos(L3) && L3.additional_info === null, j([n3.carrier_name, n3.freight_payer, n3.notes]));
    const comTudo = await digitar(tk.dono, corpoDigitado(5400, { carrier_name: "Transportadora Inventada M242", carrier_document: `${CNPJ_TRANSP.slice(0, 2)}.${CNPJ_TRANSP.slice(2, 5)}.${CNPJ_TRANSP.slice(5, 8)}/${CNPJ_TRANSP.slice(8, 12)}-${CNPJ_TRANSP.slice(12)}`, freight_payer: "destinatario", notes: "Conferir o lacre na chegada" }));
    const Lt = comTudo.status === 201 ? await linha(comTudo.corpo.data.id) : null;
    check("com os quatro: 201, gravados (o CNPJ só com dígitos)", comTudo.status === 201 && Lt?.carrier_name === "Transportadora Inventada M242" && Lt.carrier_document === CNPJ_TRANSP && Lt.freight_payer === "destinatario" && Lt.notes === "Conferir o lacre na chegada", j(comTudo.corpo).slice(0, 300));
    check("a view traz os quatro, e additional_info nulo (só XML)", comTudo.corpo.data?.carrier_name === "Transportadora Inventada M242" && comTudo.corpo.data.carrier_document === CNPJ_TRANSP && comTudo.corpo.data.freight_payer === "destinatario" && comTudo.corpo.data.notes === "Conferir o lacre na chegada" && comTudo.corpo.data.additional_info === null);
    const tentaAdic = await digitar(tk.dono, corpoDigitado(5401, { additional_info: "texto que não deve entrar" }));
    check("additional_info no corpo da digitada é ignorado (só XML)", tentaAdic.status === 201 && (await linha(tentaAdic.corpo.data.id)).additional_info === null, j(tentaAdic.corpo).slice(0, 200));
    const CPF_T = cpfDeTeste("111222333");
    const cpfT2 = await digitar(tk.dono, corpoDigitado(5403, { carrier_name: "Autonomo Inventado", carrier_document: CPF_T }));
    check("CPF de transportador autônomo válido: 201, guardado com 11 dígitos", cpfT2.status === 201 && (await linha(cpfT2.corpo.data.id)).carrier_document === CPF_T, j(cpfT2.corpo).slice(0, 200));
    const docRuim = await digitar(tk.dono, corpoDigitado(5404, { carrier_document: "12345678000100" }));
    check("carrier_document inválido: 422 no campo carrier_document, com a frase, nada gravado", erroDe(docRuim, 422, undefined, "carrier_document") && docRuim.corpo.error.message === "Este CNPJ ou CPF não é válido." && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 5404 } })) === 0, j(docRuim.corpo));
    const payerRuim = await digitar(tk.dono, corpoDigitado(5405, { freight_payer: "ninguem" }));
    check("freight_payer fora do enum: 422 no campo freight_payer, nada gravado", erroDe(payerRuim, 422, undefined, "freight_payer") && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 5405 } })) === 0, j(payerRuim.corpo));
    const nomeLongo = await digitar(tk.dono, corpoDigitado(5406, { carrier_name: "T".repeat(61) }));
    check("carrier_name com 61 caracteres: 422 no campo carrier_name", erroDe(nomeLongo, 422, undefined, "carrier_name"), j(nomeLongo.corpo));
    const notesLongo = await digitar(tk.dono, corpoDigitado(5407, { notes: "n".repeat(2001) }));
    check("notes com 2001 caracteres: 422 no campo notes", erroDe(notesLongo, 422, undefined, "notes"), j(notesLongo.corpo));
    const vazios = await digitar(tk.dono, corpoDigitado(5408, { carrier_name: "   ", carrier_document: "", freight_payer: null, notes: "  " }));
    const Lv = vazios.status === 201 ? await linha(vazios.corpo.data.id) : null;
    check("vazio, só espaços e null viram null (201)", vazios.status === 201 && !!Lv && quatroNulos(Lv), j(vazios.corpo).slice(0, 200));
    const todosEnum = ["emitente", "destinatario", "terceiros", "proprio_emitente", "proprio_destinatario", "sem_frete"];
    let enumOk = true;
    for (const [i, v] of todosEnum.entries()) {
      const rr = await digitar(tk.dono, corpoDigitado(5410 + i, { freight_payer: v }));
      if (rr.status !== 201 || (await linha(rr.corpo.data.id)).freight_payer !== v) enumOk = false;
    }
    check("os seis valores de freight_payer são aceitos e gravados", enumOk);

    // XML com transp e infAdic
    const transp = { modFrete: "2", nome: "Transportadora XML Inventada", cnpj: CNPJ_TRANSP };
    const rXmlT = await importar(tk.dono, assinada(3100, { transportadora: transp, infAdFisco: "Texto do fisco inventado", infCpl: "Complemento inventado" }).xml);
    const LxT = rXmlT.status === 201 ? await linha(rXmlT.corpo.data.id) : null;
    check("XML assinado com transp e infAdic: 201, transportadora, frete e additional_info gravados", rXmlT.status === 201 && LxT?.carrier_name === "Transportadora XML Inventada" && LxT.carrier_document === CNPJ_TRANSP && LxT.freight_payer === "terceiros" && LxT.additional_info === "Texto do fisco inventado\nComplemento inventado" && LxT.notes === null, j(rXmlT.corpo).slice(0, 300));
    check("a view traz os cinco campos", rXmlT.corpo.data?.carrier_name === "Transportadora XML Inventada" && rXmlT.corpo.data.freight_payer === "terceiros" && rXmlT.corpo.data.additional_info === "Texto do fisco inventado\nComplemento inventado" && rXmlT.corpo.data.notes === null);
    const rXmlS = await importar(tk.dono, remontada(3101, { transportadora: { modFrete: "1", nome: "Transportadora Remontada", cnpj: CNPJ_TRANSP }, infCpl: "Complemento do remontado" }).xml, { aceitar_sem_assinatura: true });
    const LxS = rXmlS.status === 201 ? await linha(rXmlS.corpo.data.id) : null;
    check("XML sem assinatura aceito, com transp e infAdic: gravados também", rXmlS.status === 201 && LxS?.origin === "xml_sem_assinatura" && LxS.carrier_name === "Transportadora Remontada" && LxS.freight_payer === "destinatario" && LxS.additional_info === "Complemento do remontado", j(rXmlS.corpo).slice(0, 300));
    const rXmlSem = await importar(tk.dono, assinada(3102).xml);
    const LxSem = rXmlSem.status === 201 ? await linha(rXmlSem.corpo.data.id) : null;
    check("XML SEM transp nem infAdic: importado sem recusa, tudo nulo", rXmlSem.status === 201 && !!LxSem && quatroNulos(LxSem) && LxSem.additional_info === null, j(rXmlSem.corpo).slice(0, 300));
    const rXmlRuim = await importar(tk.dono, assinada(3103, { transportadora: { modFrete: "7", nome: "Transp Estranha", cnpj: "12345678000100" } }).xml);
    const LxRuim = rXmlRuim.status === 201 ? await linha(rXmlRuim.corpo.data.id) : null;
    check("modFrete desconhecido e CNPJ inválido no XML: importado sem recusa, frete e documento nulos, nome mantido", rXmlRuim.status === 201 && LxRuim?.freight_payer === null && LxRuim.carrier_document === null && LxRuim.carrier_name === "Transp Estranha", j(rXmlRuim.corpo).slice(0, 300));
    const rXmlSemNada = await importar(tk.dono, remontada(3104).xml, { aceitar_sem_assinatura: true });
    const LxSN = rXmlSemNada.status === 201 ? await linha(rXmlSemNada.corpo.data.id) : null;
    check("remontado sem transp: transportadora nula, e o infCpl padrão do sintético vira additional_info", rXmlSemNada.status === 201 && !!LxSN && LxSN.carrier_name === null && LxSN.freight_payer === null && LxSN.additional_info === "Informacao inventada", j(rXmlSemNada.corpo).slice(0, 300));

    // ------------------------------------------------------------------ 12
    console.log("\n12. Q519: PATCH /received-invoices/[id], a anotação da própria empresa");
    const pendente = await digitar(tk.dono, corpoDigitado(5500, { supplier_name: "Fornecedor Anotar M242" }, cnpjDeTeste("30000010")));
    const idP = pendente.corpo.data.id as string;
    const a1 = await anotar(tk.dono, idP, { notes: "Primeira anotação" });
    check("nota pendente: grava a anotação (200, na view)", a1.status === 200 && a1.corpo.data.notes === "Primeira anotação" && (await linha(idP)).notes === "Primeira anotação", j(a1.corpo).slice(0, 200));
    check("a anotação não muda a situação nem os outros campos", a1.corpo.data.status === "pendente" && a1.corpo.data.total_invoice === 600 && a1.corpo.data.origin === "digitada");
    const a2 = await anotar(tk.dono, idP, { notes: "  Segunda, com espaços nas pontas  " });
    check("troca a anotação (aparada)", a2.status === 200 && a2.corpo.data.notes === "Segunda, com espaços nas pontas" && (await linha(idP)).notes === "Segunda, com espaços nas pontas", j(a2.corpo.data?.notes));
    const a3 = await anotar(tk.dono, idP, { notes: null });
    check("apaga com null", a3.status === 200 && a3.corpo.data.notes === null && (await linha(idP)).notes === null, j(a3.corpo).slice(0, 200));
    await anotar(tk.dono, idP, { notes: "Voltou" });
    const a4 = await anotar(tk.dono, idP, { notes: "" });
    check("apaga com texto vazio", a4.status === 200 && a4.corpo.data.notes === null && (await linha(idP)).notes === null);
    await anotar(tk.dono, idP, { notes: "Voltou de novo" });
    const a5 = await anotar(tk.dono, idP, { notes: "   " });
    check("apaga com só espaços", a5.status === 200 && a5.corpo.data.notes === null && (await linha(idP)).notes === null);
    const hP = await historico(idP);
    const anot = hP.filter((h) => h.action === "nota.anotar");
    // Sete mudanças: a1, a2, a3 (apaga), "Voltou", a4 (apaga), "Voltou de novo", a5 (apaga).
    check("Histórico nota.anotar a cada mudança (7)", anot.length === 7, String(anot.length));
    check("resumo \"Anotou na NF 5500 de Fornecedor Anotar M242\" e, ao apagar, \"Apagou a anotação da NF 5500 de ...\"", anot.some((h) => h.summary === "Anotou na NF 5500 de Fornecedor Anotar M242") && anot.some((h) => h.summary === "Apagou a anotação da NF 5500 de Fornecedor Anotar M242"), j(anot.map((h) => h.summary)));
    const n2000 = await anotar(tk.dono, idP, { notes: "n".repeat(2000) });
    check("2000 caracteres passam", n2000.status === 200 && (await linha(idP)).notes?.length === 2000, String(n2000.status));
    const n2001 = await anotar(tk.dono, idP, { notes: "n".repeat(2001) });
    check("2001 caracteres: 422 no campo notes", erroDe(n2001, 422, undefined, "notes"), j(n2001.corpo));
    check("e a anotação de 2000 segue gravada (a recusa não apagou)", (await linha(idP)).notes?.length === 2000);
    const n2001Action = (await notas.anotarNotaAction(db, ator, idP, { notes: "n".repeat(2001) })) as Dado;
    check("pela action: 422 no campo notes, com a frase", n2001Action.ok === false && n2001Action.status === 422 && n2001Action.field === "notes" && n2001Action.message === "A anotação passa de 2000 caracteres.", j(n2001Action));
    const nLancada = await anotar(tk.dono, rl1.corpo.data.id, { notes: "Conferida com o pedido" });
    check("nota LANÇADA também aceita anotação (e segue lançada, com a compra)", nLancada.status === 200 && nLancada.corpo.data.notes === "Conferida com o pedido" && nLancada.corpo.data.status === "lancada" && (await linha(rl1.corpo.data.id)).purchase_id !== null, j(nLancada.corpo).slice(0, 200));
    const paraDescartar = await digitar(tk.dono, corpoDigitado(5501, { supplier_name: "Fornecedor Descartar M242" }, cnpjDeTeste("30000011")));
    await descartar(tk.dono, paraDescartar.corpo.data.id, "não é nossa");
    const nDescartada = await anotar(tk.dono, paraDescartar.corpo.data.id, { notes: "Não é nossa: o fornecedor mandou para o CNPJ errado" });
    check("nota DESCARTADA também aceita anotação (e segue descartada)", nDescartada.status === 200 && nDescartada.corpo.data.notes === "Não é nossa: o fornecedor mandou para o CNPJ errado" && nDescartada.corpo.data.status === "descartada", j(nDescartada.corpo).slice(0, 200));
    const nXml = await anotar(tk.dono, nA.id, { notes: "Anotação na nota por XML" });
    check("nota importada por XML também aceita", nXml.status === 200 && nXml.corpo.data.notes === "Anotação na nota por XML" && nXml.corpo.data.origin === "xml_assinado");
    for (const [papel, tok] of [["vendedor da loja", tk.vend], ["caixa", tk.caixa]] as const) {
      const r = await anotar(tok, idP, { notes: "quero anotar" });
      check(`${papel}: 403 com a frase da permissão`, erroDe(r, 403, "FORBIDDEN") && r.corpo.error.message === FRASE_DA_PERMISSAO, j(r.corpo));
    }
    check("e a anotação não mudou", (await linha(idP)).notes?.length === 2000);
    for (const [papel, tok] of [["financeiro", tk.fin], ["gerente geral", tk.gerente]] as const) {
      const r = await anotar(tok, idP, { notes: `Anotação do ${papel}` });
      check(`${papel} anota (200)`, r.status === 200 && r.corpo.data.notes === `Anotação do ${papel}`, j(r.corpo).slice(0, 200));
    }
    const bAnota = await anotar(tk.donoB, idP, { notes: "invasão" });
    check("a conta B anota a nota da conta A: 404 NOT_FOUND, e a anotação de A não mudou", erroDe(bAnota, 404, "NOT_FOUND") && (await linha(idP)).notes === "Anotação do gerente geral", j(bAnota.corpo));
    const inexistenteP = await anotar(tk.dono, "nao-existe", { notes: "x" });
    check("nota que não existe: 404", erroDe(inexistenteP, 404, "NOT_FOUND"), j(inexistenteP.corpo));
    const tipoErrado = await anotar(tk.dono, idP, { notes: 123 });
    check("notes que não é texto nem null: 422 no campo notes", erroDe(tipoErrado, 422, undefined, "notes"), j(tipoErrado.corpo));
    const semToken2 = await anotar("", idP, { notes: "x" });
    check("sem sessão: 401", semToken2.status === 401, String(semToken2.status));
    const get = await ler(tk.dono, idP);
    check("o GET da nota traz a anotação (e a rota [id] segue com o GET)", get.status === 200 && get.corpo.data.notes === "Anotação do gerente geral", j(get.corpo).slice(0, 200));
    check("nenhuma compra além das duas da seção 6", (await P.emporioPurchase.count({ where: { tenant_id: t.id } })) === 2);

    // ------------------------------------------------------------------ 13
    console.log("\n13. nota avulsa digitada: a chave traz o CNPJ do órgão, o fornecedor sai do emitter_document");
    const chaveAvulsa = (numero: number) => montarNfeXml({ ...base(numero), serie: 890, documentoNaChave: ORGAO_AVULSA }).chave;
    const corpoAvulsa = (numero: number, over: Dado = {}): Dado => ({ ...corpoDigitado(numero), access_key: chaveAvulsa(numero), supplier_name: "Vendedor da Avulsa M242", ...over });
    const semEmitente = await digitar(tk.dono, corpoAvulsa(8001));
    check("avulsa sem emitter_document: 422 no campo emitter_document", erroDe(semEmitente, 422, undefined, "emitter_document"), j(semEmitente.corpo));
    check("e nenhum fornecedor foi criado com o CNPJ do órgão da chave", (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: ORGAO_AVULSA } })) === 0 && (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 8001 } })) === 0);
    const invalidoAv = await digitar(tk.dono, corpoAvulsa(8001, { emitter_document: "12345678000100" }));
    check("avulsa com emitter_document inválido: 422 no campo emitter_document", erroDe(invalidoAv, 422, undefined, "emitter_document"), j(invalidoAv.corpo));
    const okAv = await digitar(tk.dono, corpoAvulsa(8001, { emitter_document: VENDEDOR_AVULSA }));
    check("avulsa com o emitter_document válido: 201", okAv.status === 201 && okAv.corpo.data.origin === "digitada", j(okAv.corpo).slice(0, 300));
    const LAv = okAv.status === 201 ? await linha(okAv.corpo.data.id) : null;
    check("a nota guarda o emitente de quem vendeu (emitter_document), não o do órgão", LAv?.emitter_document === VENDEDOR_AVULSA && LAv.emitter_name === "Vendedor da Avulsa M242" && LAv.series === 890, j([LAv?.emitter_document, LAv?.emitter_name, LAv?.series]));
    const fAv = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: VENDEDOR_AVULSA } })) as Dado[];
    check("o fornecedor criado tem o CNPJ do emitter_document", fAv.length === 1 && fAv[0].name === "Vendedor da Avulsa M242" && okAv.corpo.data?.supplier?.id === fAv[0].id, j(fAv.map((x) => x.name)));
    check("NUNCA existe fornecedor com o CNPJ da chave (o do órgão), nesta conta nem em outra", (await P.emporioSupplier.count({ where: { document: ORGAO_AVULSA, tenant_id: { in: [t.id, tB.id] } } })) === 0);
    const okAv2 = await digitar(tk.dono, corpoAvulsa(8002, { emitter_document: VENDEDOR_AVULSA, supplier_name: undefined }));
    check("segunda avulsa do mesmo vendedor: reaproveita o fornecedor (sem supplier_name)", okAv2.status === 201 && okAv2.corpo.data.supplier.id === fAv[0]?.id && (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: VENDEDOR_AVULSA } })) === 1, j(okAv2.corpo).slice(0, 300));
    const cpfAv = cpfDeTeste("222333444");
    const okAvCpf = await digitar(tk.dono, corpoAvulsa(8003, { emitter_document: cpfAv, supplier_name: "Produtor da Avulsa M242" }));
    check("avulsa de produtor rural (CPF no emitter_document): 201, fornecedor com o CPF", okAvCpf.status === 201 && (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: cpfAv } })) === 1, j(okAvCpf.corpo).slice(0, 300));
    const comumIgnora = await digitar(tk.dono, corpoDigitado(8004, { emitter_document: VENDEDOR_AVULSA, supplier_name: "Quem Vende de Verdade M242" }));
    const LComum = comumIgnora.status === 201 ? await linha(comumIgnora.corpo.data.id) : null;
    check("fora da avulsa (série 1), emitter_document é ignorado: o fornecedor é o da chave", comumIgnora.status === 201 && LComum?.emitter_document === DIG, j([comumIgnora.status, LComum?.emitter_document]));

    // ------------------------------------------------------------------ 14
    console.log("\n14. Q656: o NCM do item pela rota manual");
    await zerarLimites();
    const comNcm = (numero: number, ncm?: string) =>
      digitar(tk.dono, corpoDigitado(numero, { items: [{ ...itensDigitados()[0], ...(ncm === undefined ? {} : { ncm }) }] }));
    for (const [rotulo, numero, ncm, guardado] of [
      ["8 números", 8101, "10059010", "10059010"],
      ["com os pontos, como vem impresso", 8102, "1005.90.10", "10059010"],
      ["sem ncm", 8103, undefined, null],
    ] as const) {
      const r = await comNcm(numero, ncm);
      const item = r.status === 201 ? ((await P.emporioReceivedInvoiceItem.findFirst({ where: { invoice_id: r.corpo.data.id } })) as Dado) : null;
      check(`NCM ${rotulo}: 201 e o item guarda ${guardado}`, r.status === 201 && item?.ncm === guardado, j([r.status, item?.ncm, r.corpo?.error]));
    }
    const ncmCurto = await comNcm(8104, "1234567");
    check(
      "NCM de 7 números: 422 no campo items, \"o NCM tem 8 números.\"",
      erroDe(ncmCurto, 422, undefined, "items") && String(ncmCurto.corpo.error.message).endsWith("o NCM tem 8 números."),
      j(ncmCurto.corpo),
    );
    check("o NCM recusado não grava nota", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: 8104 } })) === 0);
  } finally {
    const { prisma } = await import("@/lib/prisma");
    try {
      const { resetLoginRateLimit } = await import("@/lib/rate-limit");
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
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

  console.log(falhas === 0 ? "\n✅ M242 completo" : `\n❌ M242: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
