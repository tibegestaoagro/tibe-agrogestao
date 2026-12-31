import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M296: Módulo 39 (Empório), decisões de 31/12, item C4 (Q689): a NFS-e bipada abre um formulário curto.
 * Roda: `npm run test:m296` (precisa do `openssl` no PATH e do Redis local: gera a PKI de teste na hora).
 *
 * Escrita da spec (2026-12-31-emporio-decisoes-31-12-design.md) e do plano C, sem ler a implementação.
 * A função pura e a rota novas entram de modo tolerante: enquanto não existirem, cada conferência reprova.
 *
 * 1 a chave no texto lido; 2 a chave sem nota; 3 digitar; 4 Lançar; 5 o XML depois; 6 as recusas;
 * 7 pessoa física, prefeitura e limites; 8 Lançar nota impressa; 9 papel e isolamento.
 */

import { cnpjDeTeste, cpfDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste } from "./_nfe-de-teste";
import { assinarNfse, chaveNfseDeTeste, montarNfseXml, PRESTADOR_DE_TESTE, TOMADOR_DE_TESTE } from "./_nfse-de-teste";
import * as moduloDaChave from "../src/lib/emporio/nfe/chave";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🛠️ M296: Módulo 39 (Empório), Q689: a NFS-e bipada abre um formulário curto\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const PRESTADOR = PRESTADOR_DE_TESTE.cnpj;
const EMPRESA_CNPJ = TOMADOR_DE_TESTE.cnpj;
const tenantIds: string[] = [];
const FRASE_IMPRESSA = "Nota de serviço não se lança aqui. Use Bipar nota, em Notas recebidas.";
const FRASE_FUTURA = "A data de emissão não pode ser futura.";
const FRASE_LIQUIDO = "O valor líquido precisa ser maior que zero.";
const ROTA_SERVICO = "@/app/api/v1/emporio/received-invoices/manual-service/route";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown): string => JSON.stringify(x) ?? "undefined";
const n = (x: unknown) => Number(x);
const erroDe = (r: Resp, status: number, code?: string, field?: string) =>
  r.status === status && (code === undefined || r.corpo?.error?.code === code) && (field === undefined || r.corpo?.error?.field === field);

const chaveDe = (numero: string, over: { inscricao?: string; tipo?: "1" | "2"; ambGer?: string } = {}) =>
  chaveNfseDeTeste({ inscricao: (over.inscricao ?? PRESTADOR).padStart(14, "0"), tipo: over.tipo ?? "2", numero, ambGer: over.ambGer });
const comDigitoErrado = (c: string) => `${c.slice(0, 49)}${(Number(c[49]) + 1) % 10}`;

function partePura() {
  console.log("1. a chave no texto lido (chaveDeNfseNoTexto)");
  const fn = (moduloDaChave as Dado).chaveDeNfseNoTexto as ((t: string) => string | null) | undefined;
  check("a função existe em src/lib/emporio/nfe/chave.ts", typeof fn === "function");
  const ler = (t: string): string | null => (typeof fn === "function" ? fn(t) : "FUNCAO_AUSENTE");
  const a = chaveDe("101");
  const b = chaveDe("102");
  const caso = (nome: string, texto: string, esperado: string | null) => {
    const r = ler(texto);
    check(nome, r === esperado, j(r));
  };
  caso("a chave pura", a, a);
  caso("dentro de um endereço", `https://exemplo.invalid/consulta?chave=${a}`, a);
  caso("uma válida e uma com dígito errado: vale a válida", `${comDigitoErrado(a)} ${b}`, b);
  caso("51 dígitos seguidos (um a mais no fim): null", `${a}7`, null);
  caso("51 dígitos seguidos (um a mais no começo): null", `7${a}`, null);
  caso("49 dígitos: null", a.slice(0, 49), null);
  caso("dígito verificador errado: null", comDigitoErrado(a), null);
  caso("duas chaves válidas: null", `${a} e ${b}`, null);
  caso("texto sem dígitos: null", "consulta da nota de servico", null);
}

async function main() {
  partePura();

  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const E = await import("@/lib/emporio/estrutura");
  const notas = await import("@/lib/actions/emporio-notas");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(cnpjDeTeste("12129600"), cnpjDeTeste("34349600"));
  const userIds: string[] = [];
  const hojeStr = hojeEmBrasilia();
  const hoje = new Date(`${hojeStr}T00:00:00.000Z`);
  const amanha = new Date(hoje.getTime() + DIA).toISOString().slice(0, 10);

  try {
    instalarPkiDeTeste(pki);
    const hash = await bcrypt.hash(SENHA, 4);

    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M296 ${rotulo} ${stamp}`, document: `M296${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      await runSerializableTenantTransaction(prismaForTenant(t.id) as Dado, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const db = prismaForTenant(t.id) as Dado;
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M296", document: EMPRESA_CNPJ } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M296", company_id: empresa.id } });
    const empresaArq = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa Arquivada M296", document: cnpjDeTeste("66559600"), archived_at: new Date() } });
    const empresaSemCnpj = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa Sem CNPJ M296", document: null } });

    const mkUser = async (tenantId: string, nome: string, emporioRole?: string) => {
      const u = await prisma.user.create({
        data: {
          tenant_id: tenantId, name: `M296 ${nome}`, email: `m296-${nome}-${stamp}@teste.local`, password_hash: hash,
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
    const dono = await mkUser(t.id, "dono");
    const donoB = await mkUser(tB.id, "donob");
    const fin = await mkUser(t.id, "fin", "financeiro");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    const operadorCaixa = await mkUser(t.id, "caixa", "caixa");
    const ator = { id: dono.id as string, role: dono.role as Dado };
    const tk = {
      dono: await token(dono.email), donoB: await token(donoB.email), fin: await token(fin.email),
      gestor: await token(gestor.email), vend: await token(vendedor.email), caixa: await token(operadorCaixa.email),
    };
    const zerarLimites = async () => {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    };

    const responder = async (tok: string, metodo: () => Promise<Response>): Promise<Resp> => {
      await zerarLimites();
      const res = await withBearer(tok, metodo);
      return { status: res.status, corpo: await res.json().catch(() => ({})) };
    };
    const pedido = (url: string, corpo: unknown) =>
      new Request(`http://localhost/api/v1/emporio/${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    /** A rota nova: enquanto o arquivo não existir, devolve status 0 e a conferência reprova. */
    const digitar = async (corpo: Dado, tok = tk.dono): Promise<Resp> => {
      let rota: Dado;
      try {
        rota = await import(ROTA_SERVICO);
      } catch {
        return { status: 0, corpo: { rota_ausente: "POST /api/v1/emporio/received-invoices/manual-service" } };
      }
      return responder(tok, () => rota.POST(pedido("received-invoices/manual-service", corpo)));
    };
    const porChave = async (chave: string, tok = tk.dono) => {
      const rota = (await import("@/app/api/v1/emporio/received-invoices/by-key/[chave]/route")) as Dado;
      return responder(tok, () => rota.GET(new Request(`http://localhost/api/v1/emporio/received-invoices/by-key/${chave}`), { params: Promise.resolve({ chave }) }));
    };
    const impressa = async (corpo: Dado) => {
      const rota = (await import("@/app/api/v1/emporio/received-invoices/manual/route")) as Dado;
      return responder(tk.dono, () => rota.POST(pedido("received-invoices/manual", corpo)));
    };
    const importarXml = async (xml: string) => {
      const rota = (await import("@/app/api/v1/emporio/received-invoices/route")) as Dado;
      return responder(tk.dono, () => rota.POST(pedido("received-invoices", { file_name: "nfse.xml", content: xml })));
    };
    const corpoDe = (chave: string, over: Dado = {}): Dado => ({
      access_key: chave,
      company_id: empresa.id,
      supplier_name: "Prestador Bipado M296",
      issued_on: "2026-11-10",
      description: "Servico inventado de manutencao",
      service_amount: 500,
      deductions: 42.35,
      due_on: "2027-01-20",
      notes: "Anotacao inventada",
      ...over,
    });
    const linha = (access_key: string) => P.emporioReceivedInvoice.findFirst({ where: { tenant_id: t.id, access_key } }) as Promise<Dado>;
    const contar = async () => ({
      notas: await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id } }),
      fornecedores: await P.emporioSupplier.count({ where: { tenant_id: t.id } }),
    });

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. a chave de 50 sem nota");
    const CHAVE = chaveDe("101");
    const semNota = await porChave(CHAVE);
    check("GET by-key de chave de 50 sem nota: 404 NOTA_NAO_ENCONTRADA", erroDe(semNota, 404, "NOTA_NAO_ENCONTRADA"), j(semNota));
    const ruimGet = await porChave(comDigitoErrado(CHAVE));
    check("(controle) GET by-key com dígito errado: 422 CHAVE_INVALIDA", erroDe(ruimGet, 422, "CHAVE_INVALIDA"), j(ruimGet));

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. digitar a NFS-e");
    const r = await digitar(corpoDe(CHAVE));
    const id = r.corpo?.data?.id as string | undefined;
    check("POST manual-service completo: 201", r.status === 201 && !!id, j(r).slice(0, 400));
    check("a view diz pendente, digitada, nfse", r.corpo?.data?.status === "pendente" && r.corpo.data.origin === "digitada" && r.corpo.data.document_kind === "nfse", j(r.corpo?.data).slice(0, 400));
    const l = await linha(CHAVE);
    check("no banco: digitada, pendente, série 0, número 101", l?.origin === "digitada" && l.status === "pendente" && l.series === 0 && l.number === 101, j(l && [l.origin, l.status, l.series, l.number]));
    check("sem XML, sha256, arquivo nem protocolo", !!l && l.xml === null && l.sha256 === null && l.file_name === null && l.protocol === null, j(l && [l.sha256, l.file_name, l.protocol]));
    check("empresa, emitente (o CNPJ da chave), destinatário e anotação", l?.company_id === empresa.id && l.emitter_document === PRESTADOR && l.emitter_name === "Prestador Bipado M296" && l.recipient_document === EMPRESA_CNPJ && l.notes === "Anotacao inventada", j(l && [l.emitter_document, l.emitter_name, l.recipient_document, l.notes]));
    check("totais: produtos 500,00, desconto 42,35, nota 457,65", !!l && n(l.total_products) === 500 && n(l.total_discount) === 42.35 && n(l.total_invoice) === 457.65 && n(l.total_freight) === 0 && n(l.total_other) === 0, j(l && [l.total_products, l.total_discount, l.total_invoice]));
    const itens = l ? ((await P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: l.id } })) as Dado[]) : [];
    check("um item só, de código SERVICO, com a descrição e o valor do serviço", itens.length === 1 && itens[0].supplier_code === "SERVICO" && itens[0].description === "Servico inventado de manutencao" && n(itens[0].amount) === 500, j(itens));
    const parcelas = l ? ((await P.emporioReceivedInvoiceInstallment.findMany({ where: { invoice_id: l.id } })) as Dado[]) : [];
    check("uma parcela no vencimento (due_on), pelo líquido", parcelas.length === 1 && new Date(parcelas[0].due_date).toISOString().startsWith("2027-01-20") && n(parcelas[0].amount) === 457.65, j(parcelas));
    const forn = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: PRESTADOR } })) as Dado[];
    check("o prestador virou fornecedor (pj)", forn.length === 1 && forn[0].person_kind === "pj" && forn[0].name === "Prestador Bipado M296", j(forn));
    const hist = id ? ((await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "nota.digitar", target_id: id } })) as Dado[]) : [];
    check("Histórico: uma linha nota.digitar", hist.length === 1, j(hist.map((h) => h.summary)));
    const depois = await porChave(CHAVE);
    check("GET by-key da mesma chave: 200 com id e status", depois.status === 200 && depois.corpo?.data?.id === id && !!id && depois.corpo.data.status === "pendente", j(depois));
    const deNovo = await digitar(corpoDe(CHAVE));
    check("POST manual-service de novo: 409 NFE_REPETIDA em access_key, com details.id", erroDe(deNovo, 409, "NFE_REPETIDA", "access_key") && !!id && deNovo.corpo.error.details?.id === id, j(deNovo));

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. Lançar a nota digitada");
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const antesL = { compras: await P.emporioPurchase.count({ where: { tenant_id: t.id } }), estoque: await P.stockMovement.count({ where: { tenant_id: t.id } }) };
    const lanc = id
      ? ((await notas.lancarNotaAction(db, ator, id, {
          establishment_id: loja.id, purchased_at: hoje, received: true, cost_center_id: centro,
          items: [{ item_number: 1, destination: "despesa" }],
          payment: { kind: "parcelas", installments: [{ due_date: new Date("2027-01-20T00:00:00Z"), amount: 457.65 }] },
        } as Dado)) as Dado)
      : null;
    check("lança como despesa", lanc?.ok === true && lanc.data.launched_as === "despesa", j(lanc).slice(0, 400));
    const itemL = id ? await P.emporioReceivedInvoiceItem.findFirst({ where: { invoice_id: id } }) : null;
    check("o item fica com a classe servico", itemL?.consumption_class === "servico", j(itemL));
    const ligacoes = id ? ((await P.emporioReceivedInvoiceEntry.findMany({ where: { invoice_id: id }, include: { financial_entry: true } })) as Dado[]) : [];
    check("uma conta a pagar pelo líquido (457,65)", ligacoes.length === 1 && n(ligacoes[0].financial_entry.amount) === 457.65 && ligacoes[0].financial_entry.status === "pending", j(ligacoes.map((x) => x.financial_entry)));
    check(
      "lançada, e nada no estoque nem em compras",
      lanc?.ok === true && (await P.stockMovement.count({ where: { tenant_id: t.id } })) === antesL.estoque && (await P.emporioPurchase.count({ where: { tenant_id: t.id } })) === antesL.compras,
    );

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. o XML da mesma NFS-e, depois (D12)");
    const x = montarNfseXml({ numero: 101 });
    check("(fixture) o XML tem a mesma chave", x.chave === CHAVE, x.chave);
    const rXml = await importarXml(assinarNfse(pki.nfse)(x.xml));
    check("importar o XML: 409 NFE_REPETIDA", erroDe(rXml, 409, "NFE_REPETIDA", "file"), j(rXml).slice(0, 300));

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. as recusas, sem gravar nada");
    const antes6 = await contar();
    let seq = 600;
    const nova = () => chaveDe(String((seq += 1)), { inscricao: cnpjDeTeste("77119600") });
    const recusa = async (nome: string, corpo: Dado, status: number, code: string | undefined, field: string, frase?: string) => {
      const resp = await digitar(corpo);
      check(nome, erroDe(resp, status, code, field) && (frase === undefined || resp.corpo.error.message === frase), j(resp).slice(0, 300));
    };
    await recusa("chave com dígito errado: 422 CHAVE_INVALIDA", corpoDe(comDigitoErrado(nova())), 422, "CHAVE_INVALIDA", "access_key");
    await recusa("número 2147483648: 422 NFSE_NUMERO", corpoDe(chaveDe("2147483648", { inscricao: cnpjDeTeste("77119600") })), 422, "NFSE_NUMERO", "access_key");
    await recusa("data futura: 422 em issued_on", corpoDe(nova(), { issued_on: "2099-11-10" }), 422, "VALIDATION_ERROR", "issued_on", FRASE_FUTURA);
    await recusa("amanhã também é futura", corpoDe(nova(), { issued_on: amanha }), 422, "VALIDATION_ERROR", "issued_on", FRASE_FUTURA);
    await recusa("líquido zero: 422 em service_amount", corpoDe(nova(), { service_amount: 100, deductions: 100 }), 422, "VALIDATION_ERROR", "service_amount", FRASE_LIQUIDO);
    await recusa("líquido negativo: 422 em service_amount", corpoDe(nova(), { service_amount: 100, deductions: 150 }), 422, "VALIDATION_ERROR", "service_amount", FRASE_LIQUIDO);
    await recusa("empresa arquivada: 422 em company_id", corpoDe(nova(), { company_id: empresaArq.id }), 422, undefined, "company_id");
    const semCnpj = await digitar(corpoDe(nova(), { company_id: empresaSemCnpj.id }));
    check("empresa sem CNPJ: 422 em company_id, falando do CNPJ", erroDe(semCnpj, 422, undefined, "company_id") && String(semCnpj.corpo.error.message).includes("CNPJ"), j(semCnpj));
    const depois6 = await contar();
    // Sem a rota, "nada gravado" passaria à toa.
    check("com a rota de pé, nenhuma recusa gravou nota nem fornecedor", semCnpj.status !== 0 && j(depois6) === j(antes6), j([semCnpj.status, antes6, depois6]));

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. pessoa física, prefeitura, limites e opcionais");
    const cpf = cpfDeTeste("333444555");
    const chavePf = chaveDe("701", { inscricao: cpf, tipo: "1" });
    const semNomeCorpo = corpoDe(chavePf);
    delete semNomeCorpo.supplier_name;
    const pfSem = await digitar(semNomeCorpo);
    check("prestador pessoa física novo sem nome: 422 em supplier_name", erroDe(pfSem, 422, undefined, "supplier_name"), j(pfSem));
    check("e nada gravado", pfSem.status !== 0 && !(await linha(chavePf)), j(pfSem.status));
    const pfCom = await digitar(corpoDe(chavePf, { supplier_name: "Prestadora Pessoa Fisica M296" }));
    const fornPf = (await P.emporioSupplier.findFirst({ where: { tenant_id: t.id, document: cpf } })) as Dado;
    check("com nome: 201, fornecedor criado com o CPF", pfCom.status === 201 && fornPf?.person_kind === "pf" && fornPf.name === "Prestadora Pessoa Fisica M296", j([pfCom.status, fornPf]));
    check("e o emitente da nota é o CPF", (await linha(chavePf))?.emitter_document === cpf, j((await linha(chavePf))?.emitter_document));
    const chavePref = chaveDe("702", { ambGer: "1" });
    const semNomeExistente = corpoDe(chavePref);
    delete semNomeExistente.supplier_name;
    const pref = await digitar(semNomeExistente);
    check("chave de prefeitura (ambGer 1), prestador já cadastrado e sem nome: 201", pref.status === 201, j(pref).slice(0, 300));
    const chaveMin = chaveDe("703");
    const minimo = corpoDe(chaveMin, { issued_on: hojeStr });
    delete minimo.deductions;
    delete minimo.due_on;
    delete minimo.notes;
    const rMin = await digitar(minimo);
    const lMin = await linha(chaveMin);
    check("sem descontos, vencimento e anotação, emitida hoje (mês diferente do da chave): 201", rMin.status === 201, j(rMin).slice(0, 300));
    check("líquido igual ao serviço (500,00), sem parcela", !!lMin && n(lMin.total_invoice) === 500 && n(lMin.total_discount) === 0 && (await P.emporioReceivedInvoiceInstallment.count({ where: { invoice_id: lMin.id } })) === 0, j(lMin && [lMin.total_invoice, lMin.total_discount]));
    const rMax = await digitar(corpoDe(chaveDe("2147483647")));
    check("número 2147483647 passa: 201", rMax.status === 201, j(rMax).slice(0, 300));

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. Lançar nota impressa com a chave de 50 (D8)");
    const rImp = await impressa({
      access_key: chaveDe("801"), company_id: empresa.id, supplier_name: "Prestador Bipado M296", issued_on: "2026-11-10",
      items: [{ description: "Item inventado", cfop: "5102", unit: "UN", quantity: 1, unit_price: 10, amount: 10 }],
    });
    check("(controle) 422 CHAVE_DE_NFSE em access_key", erroDe(rImp, 422, "CHAVE_DE_NFSE", "access_key"), j(rImp));
    check("com a frase que aponta o Bipar nota", rImp.corpo?.error?.message === FRASE_IMPRESSA, j(rImp.corpo?.error?.message));

    // 9 -------------------------------------------------------------------------------------------------------
    console.log("\n9. papel e isolamento");
    const chavePapel = chaveDe("901");
    for (const [papel, tok] of [["Gestor", tk.gestor], ["Vendedor", tk.vend], ["Caixa", tk.caixa]] as const) {
      const resp = await digitar(corpoDe(chavePapel), tok);
      check(`${papel}: 403 FORBIDDEN na rota nova`, erroDe(resp, 403, "FORBIDDEN"), j(resp));
    }
    const semSessao = await digitar(corpoDe(chavePapel), "");
    check("sem sessão: 401", semSessao.status === 401, j(semSessao));
    check("com a rota de pé, as recusas não gravaram", semSessao.status !== 0 && !(await linha(chavePapel)), j(semSessao.status));
    const doFin = await digitar(corpoDe(chavePapel), tk.fin);
    check("Financeiro (com notas): 201", doFin.status === 201, j(doFin).slice(0, 300));
    const chaveOutro = chaveDe("902");
    const outro = await digitar(corpoDe(chaveOutro), tk.donoB);
    check("conta B com a empresa de A: 404 em company_id", erroDe(outro, 404, "NOT_FOUND", "company_id"), j(outro));
    check("e nada gravado em nenhuma das contas", outro.status !== 0 && (await P.emporioReceivedInvoice.count({ where: { access_key: chaveOutro } })) === 0, j(outro.status));
    const getB = await porChave(CHAVE, tk.donoB);
    check("conta B bipando a chave da nota de A: 404 NOTA_NAO_ENCONTRADA", erroDe(getB, 404, "NOTA_NAO_ENCONTRADA"), j(getB));
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
    try {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    } catch {
      // Redis fora: o limite expira sozinho
    }
    for (const id of tenantIds) {
      try {
        // FKs NoAction: vínculos, ligações e notas antes de conta e produto
        await prisma.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 300));
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M296 verde" : `\n❌ M296: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
