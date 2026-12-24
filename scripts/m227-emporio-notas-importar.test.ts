import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M227: Módulo 39 (Empório), Onda B1, Task 4: importar, listar, ler, descartar e voltar as notas recebidas.
 * Roda: `npm run test:m227` (precisa do `openssl` no PATH e do Redis local: gera a PKI de teste na hora).
 *
 * Tudo passa pela ROTA (Request construído com token). As notas são inventadas e assinadas com a PKI de teste.
 * 1 importar; 2 papéis; 3 outro tenant; 4 fornecedor existente e arquivado; 5 outro CNPJ e empresa arquivada;
 * 6 nota repetida; 7 certificado e assinatura; 8 descartar e voltar; 9 corrida; 10 limite de envios;
 * 11 Content-Length; 12 filtros da lista.
 */

import {
  assinarCom,
  cnpjDeTeste,
  criarPkiDeTeste,
  desinstalarPkiDeTeste,
  instalarPkiDeTeste,
  limparPkiDeTeste,
  montarNfeXml,
  type Folha,
  type OpcoesNfe,
} from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M227: Módulo 39 (Empório), Onda B1: notas recebidas (importar, listar, ler, descartar, voltar)\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const EMIT = cnpjDeTeste("11223344");
const OUTRA = cnpjDeTeste("99887766");
const DEST = cnpjDeTeste("55667788");
const OUTRO_DEST = cnpjDeTeste("77665544");
const FRASE_DA_PERMISSAO = "Só o financeiro, o gerente geral e o dono podem cuidar das notas recebidas.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, code?: string, field?: string) =>
  r.status === status && (code === undefined || r.corpo?.error?.code === code) && (field === undefined || r.corpo?.error?.field === field);

async function chamar(
  tok: string,
  rota: () => Promise<Dado>,
  metodo: "GET" | "POST",
  url: string,
  corpo?: unknown,
  params?: Record<string, string>,
  cabecalhos: Record<string, string> = {},
): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json", ...cabecalhos },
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
  const { diaIsoEmBrasilia } = await import("@/lib/dia-calendario");
  const { formatarDocumento } = await import("@/lib/contatos/cadastro");
  const E = await import("@/lib/emporio/estrutura");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    lista: () => import("@/app/api/v1/emporio/received-invoices/route"),
    um: () => import("@/app/api/v1/emporio/received-invoices/[id]/route"),
    descartar: () => import("@/app/api/v1/emporio/received-invoices/[id]/discard/route"),
    voltar: () => import("@/app/api/v1/emporio/received-invoices/[id]/reopen/route"),
  };

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  const userIds: string[] = [];

  try {
    instalarPkiDeTeste(pki);

    const nota = (numero: number, over: Partial<OpcoesNfe> = {}, folha: Folha = pki.emitente): string =>
      montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio Ltda", ie: "123456789", endereco: { logradouro: "Rua Inventada", numero: "10", bairro: "Centro", cidade: "Cidade Exemplo", uf: "SP", cep: "01001000" } },
        destinatario: { cnpj: DEST },
        numero,
        itens: [{ valor: 10000 }, { valor: 2550, quantidade: "3.0000", valor_unitario: "8.5000" }, { valor: 500 }],
        duplicatas: [
          { numero: "001", vencimento: "2026-12-10", valor: 6525 },
          { numero: "002", vencimento: "2027-01-10", valor: 6525 },
        ],
        assinar: assinarCom(folha),
        ...over,
      }).xml;

    // ------------------------------------------------------------------ o mundo
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M227 ${nome} ${stamp}`, document: `M227${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const mkUser = async (tenantId: string, nome: string, emporioRole?: "gerente_geral" | "financeiro" | "gestor" | "vendedor" | "caixa") => {
      const u = await prisma.user.create({
        data: {
          tenant_id: tenantId, name: `M227 ${nome}`, email: `m227-${nome}-${stamp}@teste.local`, password_hash: hash,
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
    const tC = await mkTenant("C");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M227", document: DEST } });
    const empresaArq = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa Arquivada M227", document: OUTRO_DEST, archived_at: new Date() } });
    await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M227", document: DEST } });
    await prisma.emporioCompany.create({ data: { tenant_id: tC.id, name: "Empresa C M227", document: DEST } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const dono = await mkUser(t.id, "dono");
    const gerente = await mkUser(t.id, "gerente", "gerente_geral");
    const financeiro = await mkUser(t.id, "fin", "financeiro");
    const gestor = await mkUser(t.id, "gestor", "gestor");
    const vendedor = await mkUser(t.id, "vend", "vendedor");
    const caixa = await mkUser(t.id, "caixa", "caixa");
    const donoB = await mkUser(tB.id, "donob");
    const donoC = await mkUser(tC.id, "donoc");
    const limitador = await mkUser(t.id, "limit", "financeiro");
    const tk = {
      dono: await token(dono.email), gerente: await token(gerente.email), fin: await token(financeiro.email),
      gestor: await token(gestor.email), vend: await token(vendedor.email), caixa: await token(caixa.email),
      donoB: await token(donoB.email), donoC: await token(donoC.email), limit: await token(limitador.email),
    };
    const zerarLimites = async () => {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    };
    await zerarLimites();

    const importar = (tok: string, xml: string, nome = "nota.xml") =>
      chamar(tok, R.lista, "POST", "emporio/received-invoices", { file_name: nome, content: xml });
    const listar = (tok: string, qs = "") => chamar(tok, R.lista, "GET", `emporio/received-invoices${qs}`);
    const ler = (tok: string, id: string) => chamar(tok, R.um, "GET", `emporio/received-invoices/${id}`, undefined, { id });
    const descartar = (tok: string, id: string, reason?: string) =>
      chamar(tok, R.descartar, "POST", `emporio/received-invoices/${id}/discard`, reason === undefined ? {} : { reason }, { id });
    const voltar = (tok: string, id: string) => chamar(tok, R.voltar, "POST", `emporio/received-invoices/${id}/reopen`, undefined, { id });
    const contar = async () => ({
      compras: await P.emporioPurchase.count({ where: { tenant_id: t.id } }),
      estoque: await P.stockMovement.count({ where: { tenant_id: t.id } }),
      lanc: await P.financialEntry.count({ where: { tenant_id: t.id } }),
    });
    const antes = await contar();

    // ------------------------------------------------------------------ 1
    console.log("1. o dono importa uma nota para a empresa da conta");
    const xml1 = nota(1001);
    const r1 = await importar(tk.dono, xml1, "nota-1001.xml");
    const n1 = r1.corpo.data;
    check("201, pendente, com 3 itens e 2 duplicatas", r1.status === 201 && n1?.status === "pendente" && n1.items?.length === 3 && n1.installments?.length === 2, j(r1.corpo).slice(0, 300));
    check("valores em reais: total 131,... e item 2 com 3 x 8,5", n1?.total_invoice === 130.5 && n1.items[1].quantity === 3 && n1.items[1].unit_price === 8.5 && n1.items[1].amount === 25.5, j(n1?.items?.[1]));
    check("duplicatas com o dia e o valor", n1?.installments[0].due_date === "2026-12-10" && n1.installments[0].amount === 65.25, j(n1?.installments));
    check("a view carrega origin xml_assinado (nota por XML assinado)", n1?.origin === "xml_assinado", String(n1?.origin));
    check("a view nunca leva o XML nem o hash", !("xml" in (n1 ?? {})) && !JSON.stringify(r1.corpo).includes("<nfeProc"));
    check("quem importou e a empresa", n1?.imported_by?.id === dono.id && n1.company?.id === empresa.id && n1.discarded_by === null, j(n1?.imported_by));
    const forn = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: EMIT } })) as Dado[];
    check("fornecedor novo: externo, pj, com o CNPJ, a IE e o endereço da nota", forn.length === 1 && forn[0].kind === "externo" && forn[0].person_kind === "pj" && forn[0].state_registration === "123456789" && forn[0].address_street === "Rua Inventada" && forn[0].address_state === "SP", j(forn));
    check("a nota aponta para esse fornecedor", n1?.supplier?.id === forn[0]?.id && n1.emitter_document === EMIT);
    const hist = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: n1?.id } })) as Dado[];
    check("histórico nota.importar com a chave e o SHA-256 inteiro", hist.some((h) => h.action === "nota.importar" && h.summary.includes(`NF 1001 de Fornecedor Ficticio Ltda`) && h.summary.replace(/ /g, "").includes(n1.access_key) && /arquivo [0-9a-f]{64}\)/.test(h.summary)), j(hist.map((h) => h.summary)));
    check("histórico fornecedor.cadastrar pela nota", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "fornecedor.cadastrar", summary: "Cadastrou o fornecedor Fornecedor Ficticio Ltda pela nota 1001" } })) === 1);
    const depois = await contar();
    check("nenhuma compra, movimento de estoque nem lançamento nova", j(antes) === j(depois), j({ antes, depois }));
    const xmlGravado = await P.emporioReceivedInvoice.findFirst({ where: { id: n1.id } });
    check("o XML fica guardado como veio", xmlGravado?.xml === xml1);

    // ------------------------------------------------------------------ 2
    console.log("\n2. quem pode");
    const rg = await importar(tk.gerente, nota(1002, { dhEmi: "2026-10-05T10:00:00-03:00" }));
    const rf = await importar(tk.fin, nota(1003, { dhEmi: "2026-09-01T10:00:00-03:00" }));
    check("gerente geral importa (201)", rg.status === 201, j(rg.corpo).slice(0, 200));
    check("financeiro importa (201)", rf.status === 201, j(rf.corpo).slice(0, 200));
    for (const [papel, tok] of [["gestor", tk.gestor], ["vendedor", tk.vend], ["caixa", tk.caixa]] as const) {
      const rs = [
        await importar(tok, nota(1900)),
        await listar(tok),
        await ler(tok, n1.id),
        await descartar(tok, n1.id, "motivo qualquer"),
        await voltar(tok, n1.id),
      ];
      check(`${papel}: 403 com a frase da permissão em importar, listar, ler, descartar e voltar`, rs.every((r) => erroDe(r, 403, "FORBIDDEN") && r.corpo.error.message === FRASE_DA_PERMISSAO), j(rs.map((r) => [r.status, r.corpo?.error?.message])));
    }
    check("a nota não mudou com as recusas", (await P.emporioReceivedInvoice.findFirst({ where: { id: n1.id } })).status === "pendente");

    // ------------------------------------------------------------------ 3
    console.log("\n3. outro tenant");
    const idsDe = [n1.id];
    const rB = [await ler(tk.donoB, n1.id), await descartar(tk.donoB, n1.id, "tentando de outro tenant"), await voltar(tk.donoB, n1.id)];
    check("tenant B lê, descarta e volta a nota do A: 404", rB.every((r) => erroDe(r, 404, "NOT_FOUND")), j(rB.map((r) => r.status)));
    const lB = await listar(tk.donoB);
    check("a lista do tenant B não a mostra", lB.status === 200 && lB.corpo.data.length === 0 && lB.corpo.meta.total === 0 && !idsDe.some((i) => JSON.stringify(lB.corpo).includes(i)));
    check("a nota de A segue pendente", (await P.emporioReceivedInvoice.findFirst({ where: { id: n1.id } })).status === "pendente");

    // ------------------------------------------------------------------ 4
    console.log("\n4. fornecedor existente e fornecedor arquivado");
    check("as notas do gerente e do financeiro usaram o fornecedor existente", (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: EMIT } })) === 1 && rg.corpo.data.supplier.id === n1.supplier.id && rf.corpo.data.supplier.id === n1.supplier.id);
    check("e não gravaram outro 'fornecedor.cadastrar'", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "fornecedor.cadastrar" } })) === 1);
    await P.emporioSupplier.update({ where: { id: n1.supplier.id }, data: { archived_at: new Date() } });
    const rArq = await importar(tk.dono, nota(1004, { dhEmi: "2026-08-01T10:00:00-03:00" }));
    const fornDepois = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: EMIT } })) as Dado[];
    check("com o fornecedor arquivado a nota se liga a ele, sem criar outro e sem desarquivar", rArq.status === 201 && fornDepois.length === 1 && fornDepois[0].archived_at !== null && rArq.corpo.data.supplier.id === n1.supplier.id, j(rArq.corpo).slice(0, 200));

    // ------------------------------------------------------------------ 5
    console.log("\n5. CNPJ de destino");
    const rOutro = await importar(tk.dono, nota(1005, { destinatario: { cnpj: cnpjDeTeste("33221100") } }));
    const fmt = (d: string) => formatarDocumento(d);
    const CNPJ_ERRADO = cnpjDeTeste("33221100");
    const FIM_COM_EMPRESAS = "Se o CNPJ de alguma estiver errado, corrija em Configurações > Empresas.";
    check(
      "CNPJ que não é de empresa da conta: 422 NFE_OUTRO_CNPJ com o CNPJ formatado e a lista das empresas da conta (só as não arquivadas)",
      erroDe(rOutro, 422, "NFE_OUTRO_CNPJ", "file") &&
        rOutro.corpo.error.message === `Esta nota é para o CNPJ ${fmt(CNPJ_ERRADO)}, que não é de nenhuma empresa desta conta. Empresas da conta: ${empresa.name} (${fmt(DEST)}). ${FIM_COM_EMPRESAS}`,
      j(rOutro.corpo),
    );
    check(
      "details.empresas: nome e CNPJ sem máscara da empresa do cenário; a arquivada fica fora",
      j(rOutro.corpo.error?.details?.empresas) === j([{ nome: empresa.name, documento: DEST }]) && !j(rOutro.corpo).includes(empresaArq.name),
      j(rOutro.corpo.error?.details),
    );
    // Conta com empresa sem CNPJ, e outra com CNPJ, fora de ordem de criação: a lista sai em ordem alfabética
    const tD = await mkTenant("D");
    const empD2 = await prisma.emporioCompany.create({ data: { tenant_id: tD.id, name: "Zeta M227 sem CNPJ", document: null } });
    const empD1 = await prisma.emporioCompany.create({ data: { tenant_id: tD.id, name: "Alfa M227", document: OUTRO_DEST } });
    await prisma.emporioCompany.create({ data: { tenant_id: tD.id, name: "Beta M227 arquivada", document: cnpjDeTeste("44332211"), archived_at: new Date() } });
    await runSerializableTenantTransaction(prismaForTenant(tD.id) as Dado, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const donoD = await mkUser(tD.id, "donod");
    const rEmpSemCnpj = await importar(await token(donoD.email), nota(1010, { destinatario: { cnpj: CNPJ_ERRADO } }));
    check(
      "empresa sem CNPJ cadastrado entra na lista como '(sem CNPJ)', em ordem alfabética de nome",
      erroDe(rEmpSemCnpj, 422, "NFE_OUTRO_CNPJ", "file") &&
        rEmpSemCnpj.corpo.error.message === `Esta nota é para o CNPJ ${fmt(CNPJ_ERRADO)}, que não é de nenhuma empresa desta conta. Empresas da conta: ${empD1.name} (${fmt(OUTRO_DEST)}), ${empD2.name} (sem CNPJ). ${FIM_COM_EMPRESAS}`,
      j(rEmpSemCnpj.corpo),
    );
    check(
      "details.empresas: documento null para a sem CNPJ, 14 caracteres para a outra",
      j(rEmpSemCnpj.corpo.error?.details?.empresas) === j([{ nome: empD1.name, documento: OUTRO_DEST }, { nome: empD2.name, documento: null }]) && OUTRO_DEST.length === 14,
      j(rEmpSemCnpj.corpo.error?.details),
    );
    // Empresa com CNPJ alfanumérico da Receita: a lista mostra o CNPJ, e não "(sem CNPJ)"
    const tN = await mkTenant("N");
    const empN = await prisma.emporioCompany.create({ data: { tenant_id: tN.id, name: "Alfanum M227", document: "12ABC34501DE35" } });
    await runSerializableTenantTransaction(prismaForTenant(tN.id) as Dado, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const rAlfa = await importar(await token((await mkUser(tN.id, "donon")).email), nota(1011, { destinatario: { cnpj: CNPJ_ERRADO } }));
    check(
      "empresa com CNPJ alfanumérico entra na lista com o CNPJ formatado, e não como '(sem CNPJ)'",
      erroDe(rAlfa, 422, "NFE_OUTRO_CNPJ", "file") && rAlfa.corpo.error.message.includes(`${empN.name} (12.ABC.345/01DE-35)`) && j(rAlfa.corpo.error?.details?.empresas) === j([{ nome: empN.name, documento: "12ABC34501DE35" }]),
      j(rAlfa.corpo),
    );
    // Conta sem empresa nenhuma
    // (sem garantirEstruturaDoEmporio: ele cria uma empresa-padrão quando a conta não tem nenhuma)
    const tE = await mkTenant("E");
    const donoE = await mkUser(tE.id, "donoe");
    const rSemEmpresa = await importar(await token(donoE.email), nota(1011, { destinatario: { cnpj: CNPJ_ERRADO } }));
    check(
      "conta sem empresa: a mensagem manda cadastrar em Configurações > Empresas, e a lista é vazia",
      erroDe(rSemEmpresa, 422, "NFE_OUTRO_CNPJ", "file") &&
        rSemEmpresa.corpo.error.message === `Esta nota é para o CNPJ ${fmt(CNPJ_ERRADO)}, que não é de nenhuma empresa desta conta. A conta ainda não tem empresa cadastrada: cadastre em Configurações > Empresas.` &&
        j(rSemEmpresa.corpo.error?.details?.empresas) === "[]",
      j(rSemEmpresa.corpo),
    );
    // Conta com 10 empresas: o texto cita 8, o details leva as 10
    const tF = await mkTenant("F");
    for (let i = 1; i <= 10; i++) await prisma.emporioCompany.create({ data: { tenant_id: tF.id, name: `Emp ${String(i).padStart(2, "0")} M227`, document: cnpjDeTeste(`1000${String(i).padStart(4, "0")}`) } });
    await runSerializableTenantTransaction(prismaForTenant(tF.id) as Dado, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const donoF = await mkUser(tF.id, "donof");
    const rMuitas = await importar(await token(donoF.email), nota(1012, { destinatario: { cnpj: CNPJ_ERRADO } }));
    const msgMuitas: string = rMuitas.corpo.error?.message ?? "";
    check(
      "10 empresas: o texto cita as 8 primeiras e 'e mais 2'; o details leva as 10 em ordem",
      erroDe(rMuitas, 422, "NFE_OUTRO_CNPJ", "file") &&
        msgMuitas.includes("Emp 01 M227") && msgMuitas.includes("Emp 08 M227") && !msgMuitas.includes("Emp 09 M227") && !msgMuitas.includes("Emp 10 M227") && msgMuitas.includes(" e mais 2") &&
        Array.isArray(rMuitas.corpo.error?.details?.empresas) && rMuitas.corpo.error.details.empresas.length === 10 && rMuitas.corpo.error.details.empresas[9].nome === "Emp 10 M227",
      j(rMuitas.corpo).slice(0, 500),
    );
    // Isolamento: a lista nunca traz empresa de outra conta
    check("a lista da conta A não traz empresa das contas D, E e F", !j(rOutro.corpo).includes("M227 sem CNPJ") && !j(rOutro.corpo).includes("Alfa M227") && !j(rOutro.corpo).includes("Emp 01"));
    const rEmpArq = await importar(tk.dono, nota(1006, { destinatario: { cnpj: OUTRO_DEST } }));
    check("empresa arquivada: 422 NFE_EMPRESA_ARQUIVADA com o nome", erroDe(rEmpArq, 422, "NFE_EMPRESA_ARQUIVADA", "file") && rEmpArq.corpo.error.message === `Esta nota é para a empresa ${empresaArq.name}, que está arquivada.`, j(rEmpArq.corpo));
    check("nenhuma das duas gravou nota", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: { in: [1005, 1006] } } })) === 0);

    // ------------------------------------------------------------------ 5b (Q518)
    console.log("\n5b. o CNPJ da nota é o de uma LOJA da conta");
    const tG = await mkTenant("G");
    const C_LOJA1 = cnpjDeTeste("20000001");
    const C_LOJA2 = cnpjDeTeste("20000002");
    const C_LOJA_ARQ = cnpjDeTeste("20000003");
    const C_LOJA_VARIAS = cnpjDeTeste("20000004");
    const C_EMPRESA_G1 = cnpjDeTeste("20000005");
    const C_LOJA_H = cnpjDeTeste("20000006");
    const C_LOJA_EMPRESA_ARQ = cnpjDeTeste("20000007");
    const empG1 = await prisma.emporioCompany.create({ data: { tenant_id: tG.id, name: "Empresa G1 M227", document: C_EMPRESA_G1 } });
    const empG2 = await prisma.emporioCompany.create({ data: { tenant_id: tG.id, name: "Empresa G2 M227", document: cnpjDeTeste("20000008") } });
    const empG3 = await prisma.emporioCompany.create({ data: { tenant_id: tG.id, name: "Empresa G3 arquivada M227", document: cnpjDeTeste("20000009"), archived_at: new Date() } });
    const mkLoja = (tenantId: string, companyId: string, name: string, document: string | null, archived = false) =>
      prisma.establishment.create({ data: { tenant_id: tenantId, company_id: companyId, name, document, ...(archived ? { archived_at: new Date() } : {}) } });
    const lojaUm = await mkLoja(tG.id, empG1.id, "Loja Um M227", C_LOJA1);
    const lojaDois = await mkLoja(tG.id, empG1.id, "Loja Dois M227", C_LOJA2);
    const lojaDoisB = await mkLoja(tG.id, empG1.id, "Loja Dois B M227", C_LOJA2);
    await mkLoja(tG.id, empG1.id, "Loja Arquivada M227", C_LOJA_ARQ, true);
    const lojaV1 = await mkLoja(tG.id, empG1.id, "Loja V1 M227", C_LOJA_VARIAS);
    const lojaV2 = await mkLoja(tG.id, empG2.id, "Loja V2 M227", C_LOJA_VARIAS);
    // Uma loja com o CNPJ de uma EMPRESA da conta: a empresa vem primeiro
    await mkLoja(tG.id, empG2.id, "Loja com CNPJ da G1 M227", C_EMPRESA_G1);
    await mkLoja(tG.id, empG3.id, "Loja da empresa arquivada M227", C_LOJA_EMPRESA_ARQ);
    // Outra conta com uma loja de CNPJ próprio: nunca vale para a conta G
    const tH = await mkTenant("H");
    const empH = await prisma.emporioCompany.create({ data: { tenant_id: tH.id, name: "Empresa H M227", document: cnpjDeTeste("20000010") } });
    await mkLoja(tH.id, empH.id, "Loja da outra conta M227", C_LOJA_H);
    await runSerializableTenantTransaction(prismaForTenant(tG.id) as Dado, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const donoG = await mkUser(tG.id, "donog");
    const tkG = await token(donoG.email);

    const rLoja = await importar(tkG, nota(1020, { destinatario: { cnpj: C_LOJA1 } }));
    check("CNPJ de uma loja: 201, pendente, na empresa da loja", rLoja.status === 201 && rLoja.corpo.data?.status === "pendente" && rLoja.corpo.data.company?.id === empG1.id, j(rLoja.corpo).slice(0, 300));
    check("a view já traz a loja sugerida para o Lançar", rLoja.corpo.data?.suggested_establishment_id === lojaUm.id, j(rLoja.corpo.data?.suggested_establishment_id));
    const lidaLoja = await chamar(tkG, R.um, "GET", `emporio/received-invoices/${rLoja.corpo.data?.id}`, undefined, { id: String(rLoja.corpo.data?.id) });
    check("ler a nota devolve a mesma loja sugerida, e a nota não é lançada", lidaLoja.corpo.data?.suggested_establishment_id === lojaUm.id && lidaLoja.corpo.data.launch === null && lidaLoja.corpo.data.status === "pendente");
    const cruaLoja = await P.emporioReceivedInvoice.findFirst({ where: { id: rLoja.corpo.data?.id } });
    check("no banco: loja guardada, sem compra, sem quem lançou, sem data de lançamento", cruaLoja.establishment_id === lojaUm.id && cruaLoja.purchase_id === null && cruaLoja.launched_by_id === null && cruaLoja.launched_at === null);
    check("a nota da empresa pelo CNPJ da empresa continua sem loja sugerida", n1.suggested_establishment_id === null);

    const rDuas = await importar(tkG, nota(1021, { destinatario: { cnpj: C_LOJA2 } }));
    check("duas lojas ativas da mesma empresa: entra na empresa, sem loja escolhida", rDuas.status === 201 && rDuas.corpo.data?.company?.id === empG1.id && rDuas.corpo.data.suggested_establishment_id === null && lojaDois.id !== lojaDoisB.id, j(rDuas.corpo).slice(0, 300));

    const rArqLoja = await importar(tkG, nota(1022, { destinatario: { cnpj: C_LOJA_ARQ } }));
    check("loja arquivada não conta: 422 NFE_OUTRO_CNPJ", erroDe(rArqLoja, 422, "NFE_OUTRO_CNPJ", "file"), j(rArqLoja.corpo));

    const rVarias = await importar(tkG, nota(1023, { destinatario: { cnpj: C_LOJA_VARIAS } }));
    check(
      "lojas de empresas diferentes com o mesmo CNPJ: 422 NFE_CNPJ_EM_VARIAS_EMPRESAS em file, dizendo quais lojas",
      erroDe(rVarias, 422, "NFE_CNPJ_EM_VARIAS_EMPRESAS", "file") &&
        rVarias.corpo.error.message ===
          `Esta nota é para o CNPJ ${fmt(C_LOJA_VARIAS)}, que está em lojas de empresas diferentes: ${lojaV1.name} (${empG1.name}), ${lojaV2.name} (${empG2.name}). Deixe esse CNPJ em uma só empresa, corrigindo em Lojas, e envie de novo.` &&
        j(rVarias.corpo.error.details?.lojas) === j([{ nome: lojaV1.name, empresa: empG1.name }, { nome: lojaV2.name, empresa: empG2.name }]),
      j(rVarias.corpo),
    );

    const rEmpresaPrimeiro = await importar(tkG, nota(1024, { destinatario: { cnpj: C_EMPRESA_G1 } }));
    check("o CNPJ da empresa vence o de uma loja: entra na G1, sem loja sugerida", rEmpresaPrimeiro.status === 201 && rEmpresaPrimeiro.corpo.data.company.id === empG1.id && rEmpresaPrimeiro.corpo.data.suggested_establishment_id === null, j(rEmpresaPrimeiro.corpo).slice(0, 300));

    // A empresa com o mesmo CNPJ de uma loja DELA (a matriz, depois de a conta corrigir o CNPJ da empresa): a nota
    // entra na empresa e a loja continua sugerida. Conta própria, para não mudar as listas da conta G acima.
    const tM = await mkTenant("M");
    const C_EMPRESA_M1 = cnpjDeTeste("20000011");
    const C_EMPRESA_M2 = cnpjDeTeste("20000012");
    const empM1 = await prisma.emporioCompany.create({ data: { tenant_id: tM.id, name: "Empresa M1 M227", document: C_EMPRESA_M1 } });
    const lojaMatrizM1 = await mkLoja(tM.id, empM1.id, "Loja Matriz M1 M227", C_EMPRESA_M1);
    await mkLoja(tM.id, empM1.id, "Loja Filial M1 M227", cnpjDeTeste("20000013"));
    await mkLoja(tM.id, empM1.id, "Loja Matriz M1 arquivada M227", C_EMPRESA_M1, true);
    const empM2 = await prisma.emporioCompany.create({ data: { tenant_id: tM.id, name: "Empresa M2 M227", document: C_EMPRESA_M2 } });
    await mkLoja(tM.id, empM2.id, "Loja M2 A M227", C_EMPRESA_M2);
    await mkLoja(tM.id, empM2.id, "Loja M2 B M227", C_EMPRESA_M2);
    await runSerializableTenantTransaction(prismaForTenant(tM.id) as Dado, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const tkM = await token((await mkUser(tM.id, "donom")).email);
    const rMatriz = await importar(tkM, nota(1025, { destinatario: { cnpj: C_EMPRESA_M1 } }));
    check("empresa e uma loja ativa DELA com o mesmo CNPJ: entra na empresa, com essa loja sugerida (a arquivada não conta)", rMatriz.status === 201 && rMatriz.corpo.data?.company?.id === empM1.id && rMatriz.corpo.data.suggested_establishment_id === lojaMatrizM1.id, j(rMatriz.corpo).slice(0, 300));
    const rM2 = await importar(tkM, nota(1026, { destinatario: { cnpj: C_EMPRESA_M2 } }));
    check("empresa e DUAS lojas ativas dela com o mesmo CNPJ: entra na empresa, sem loja escolhida", rM2.status === 201 && rM2.corpo.data?.company?.id === empM2.id && rM2.corpo.data.suggested_establishment_id === null, j(rM2.corpo).slice(0, 300));

    const rEmpArqLoja = await importar(tkG, nota(1025, { destinatario: { cnpj: C_LOJA_EMPRESA_ARQ } }));
    check("loja de empresa arquivada: vale a recusa NFE_EMPRESA_ARQUIVADA", erroDe(rEmpArqLoja, 422, "NFE_EMPRESA_ARQUIVADA", "file") && rEmpArqLoja.corpo.error.message === `Esta nota é para a empresa ${empG3.name}, que está arquivada.`, j(rEmpArqLoja.corpo));

    const rOutraConta = await importar(tkG, nota(1026, { destinatario: { cnpj: C_LOJA_H } }));
    check("loja de OUTRA conta com o CNPJ da nota: não entra (422 NFE_OUTRO_CNPJ) e a recusa não cita a loja de lá", erroDe(rOutraConta, 422, "NFE_OUTRO_CNPJ", "file") && !j(rOutraConta.corpo).includes("Loja da outra conta M227") && !j(rOutraConta.corpo).includes("Empresa H M227"), j(rOutraConta.corpo));
    check("e nenhuma dessas recusas gravou nota", (await P.emporioReceivedInvoice.count({ where: { tenant_id: tG.id, number: { in: [1022, 1023, 1025, 1026] } } })) === 0);

    const lojasDaRecusa = rOutraConta.corpo.error?.details?.lojas as { nome: string; documento: string }[] | undefined;
    check(
      "details.lojas: só lojas ativas com CNPJ, em ordem de nome, com o CNPJ sem máscara (a arquivada, a sem CNPJ e as de outra conta ficam fora)",
      Array.isArray(lojasDaRecusa) &&
        j(lojasDaRecusa.map((l) => l.nome).sort()) === j(["Loja Dois B M227", "Loja Dois M227", "Loja Um M227", "Loja V1 M227", "Loja V2 M227", "Loja da empresa arquivada M227", "Loja com CNPJ da G1 M227"].sort()) &&
        lojasDaRecusa.findIndex((l) => l.nome === "Loja Dois B M227") < lojasDaRecusa.findIndex((l) => l.nome === "Loja Dois M227") &&
        lojasDaRecusa.every((l) => /^[0-9A-Z]{14}$/.test(l.documento)),
      j(lojasDaRecusa),
    );
    const msgLojas: string = rOutraConta.corpo.error?.message ?? "";
    check(
      "a mensagem cita as empresas e depois as lojas com CNPJ, e manda corrigir em Empresas ou em Lojas",
      msgLojas.includes(" Empresas da conta: ") && msgLojas.includes(" Lojas com CNPJ: ") && msgLojas.includes(`Loja Dois B M227 (${fmt(C_LOJA2)})`) && msgLojas.endsWith("Se algum estiver errado, corrija em Configurações > Empresas ou em Lojas."),
      msgLojas,
    );

    // Conta com 10 lojas com CNPJ: o texto cita 8, o details leva as 10
    const tI = await mkTenant("I");
    const empI = await prisma.emporioCompany.create({ data: { tenant_id: tI.id, name: "Empresa I M227", document: cnpjDeTeste("20000011") } });
    for (let i = 1; i <= 10; i++) await mkLoja(tI.id, empI.id, `Loja ${String(i).padStart(2, "0")} M227`, cnpjDeTeste(`2100${String(i).padStart(4, "0")}`));
    await runSerializableTenantTransaction(prismaForTenant(tI.id) as Dado, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const donoI = await mkUser(tI.id, "donoi");
    const rMuitasLojas = await importar(await token(donoI.email), nota(1027, { destinatario: { cnpj: CNPJ_ERRADO } }));
    const msgMuitasLojas: string = rMuitasLojas.corpo.error?.message ?? "";
    check(
      "10 lojas: o texto cita as 8 primeiras e 'e mais 2'; o details leva as 10",
      erroDe(rMuitasLojas, 422, "NFE_OUTRO_CNPJ", "file") &&
        msgMuitasLojas.includes("Loja 01 M227") && msgMuitasLojas.includes("Loja 08 M227") && !msgMuitasLojas.includes("Loja 09 M227") && msgMuitasLojas.includes(" e mais 2") &&
        rMuitasLojas.corpo.error.details.lojas.length === 10,
      msgMuitasLojas,
    );

    // ------------------------------------------------------------------ 6
    console.log("\n6. a mesma nota de novo");
    const hoje = diaIsoEmBrasilia(new Date()).split("-").reverse().slice(0, 2).join("/");
    const rRep = await importar(tk.dono, xml1, "de-novo.xml");
    check("409 NFE_REPETIDA com a data, 'situação Pendente' e details.id", erroDe(rRep, 409, "NFE_REPETIDA", "file") && rRep.corpo.error.message === `Esta nota já foi recebida em ${hoje}, situação Pendente.` && rRep.corpo.error.details?.id === n1.id, j(rRep.corpo));
    check("nada foi duplicado", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, access_key: n1.access_key } })) === 1);
    const rDesc0 = await descartar(tk.dono, n1.id, "Compra feita por outro fornecedor");
    check("descartada (preparo)", rDesc0.status === 200, j(rDesc0.corpo));
    const rRep2 = await importar(tk.dono, xml1, "de-novo-2.xml");
    check("depois de descartada: 'situação Descartada'", erroDe(rRep2, 409, "NFE_REPETIDA") && rRep2.corpo.error.message === `Esta nota já foi recebida em ${hoje}, situação Descartada.`, j(rRep2.corpo));

    // ------------------------------------------------------------------ 7
    console.log("\n7. certificado e assinatura");
    const histAntes = await P.emporioAuditLog.count({ where: { tenant_id: t.id } });
    const rCert = await importar(tk.dono, nota(1007, {}, pki.foraDoPacote));
    check("certificado de autoridade fora do pacote: 422 NFE_ASSINATURA_NAO_OFICIAL em file, com emissor e pode_aceitar", erroDe(rCert, 422, "NFE_ASSINATURA_NAO_OFICIAL", "file") && rCert.corpo.error.details?.pode_aceitar === true && String(rCert.corpo.error.details?.emissor).includes("EMPRESA DE TESTE fora"), j(rCert.corpo));
    check("a recusa pela cadeia grava uma única linha nota.recusada_certificado no histórico", (await P.emporioAuditLog.count({ where: { tenant_id: t.id } })) === histAntes + 1 && (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "nota.recusada_certificado" } })) >= 1);
    const boa = nota(1008);
    const adulterada = boa.replace("<vProd>100.00</vProd>", "<vProd>1.00</vProd>");
    const histMeio = await P.emporioAuditLog.count({ where: { tenant_id: t.id } });
    const rAss = await importar(tk.dono, adulterada);
    check("nota alterada: 422 NFE_ASSINATURA", adulterada !== boa && erroDe(rAss, 422, "NFE_ASSINATURA", "file"), j(rAss.corpo));
    check("a assinatura recusada não grava nada no histórico", (await P.emporioAuditLog.count({ where: { tenant_id: t.id } })) === histMeio && histMeio === histAntes + 1);
    check("nenhuma das duas virou nota", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, number: { in: [1007, 1008] } } })) === 0);

    // ------------------------------------------------------------------ 8
    console.log("\n8. descartar e voltar");
    const rSem = await descartar(tk.dono, rg.corpo.data.id);
    check("descartar sem motivo: 422 no campo reason, com a frase", erroDe(rSem, 422, undefined, "reason") && rSem.corpo.error.message === "Diga por que a nota não gera nada aqui.", j(rSem.corpo));
    const rBranco = await descartar(tk.dono, rg.corpo.data.id, "   ");
    check("motivo em branco também", erroDe(rBranco, 422, undefined, "reason"));
    const rCurto = await descartar(tk.dono, rg.corpo.data.id, "ab");
    check("motivo de 2 caracteres: 422 em reason", erroDe(rCurto, 422, undefined, "reason"));
    const rLongo = await descartar(tk.dono, rg.corpo.data.id, "x".repeat(501));
    check("motivo de 501 caracteres: 422 em reason", erroDe(rLongo, 422, undefined, "reason"));
    check("a nota seguiu pendente", (await P.emporioReceivedInvoice.findFirst({ where: { id: rg.corpo.data.id } })).status === "pendente");
    const rD = await descartar(tk.gerente, rg.corpo.data.id, "Duplicada com outra nota");
    check("com motivo: descartada, com quem e quando", rD.status === 200 && rD.corpo.data.status === "descartada" && rD.corpo.data.discard_reason === "Duplicada com outra nota" && rD.corpo.data.discarded_by?.id === gerente.id && typeof rD.corpo.data.discarded_at === "string", j(rD.corpo).slice(0, 300));
    const hD = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "nota.descartar", target_id: rg.corpo.data.id } })) as Dado[];
    check("histórico nota.descartar com o motivo", hD.length === 1 && hD[0].summary.startsWith("Descartou a NF 1002 de Fornecedor Ficticio Ltda (chave ") && hD[0].summary.endsWith("): Duplicada com outra nota"), j(hD.map((h) => h.summary)));
    const rD2 = await descartar(tk.gerente, rg.corpo.data.id, "Outra vez");
    check("descartar de novo: 422", rD2.status === 422 && rD2.corpo.error.code === "NFE_SITUACAO", j(rD2.corpo));
    const rV0 = await voltar(tk.gerente, rf.corpo.data.id);
    check("voltar uma nota pendente: 422", rV0.status === 422 && rV0.corpo.error.code === "NFE_SITUACAO", j(rV0.corpo));
    const rV = await voltar(tk.fin, rg.corpo.data.id);
    check("voltar: pendente, motivo e autoria limpos", rV.status === 200 && rV.corpo.data.status === "pendente" && rV.corpo.data.discard_reason === null && rV.corpo.data.discarded_by === null && rV.corpo.data.discarded_at === null, j(rV.corpo).slice(0, 300));
    const hV = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "nota.voltar_pendente", target_id: rg.corpo.data.id } })) as Dado[];
    check("histórico nota.voltar_pendente", hV.length === 1 && hV[0].user_id === financeiro.id && hV[0].summary.startsWith("Voltou a NF 1002 de Fornecedor Ficticio Ltda para pendente (chave "), j(hV.map((h) => h.summary)));
    const rUm = await ler(tk.fin, rg.corpo.data.id);
    check("ler devolve a nota completa, sem o XML", rUm.status === 200 && rUm.corpo.data.items.length === 3 && !("xml" in rUm.corpo.data) && rUm.corpo.data.file_name === "nota.xml", j(rUm.corpo).slice(0, 200));
    const rNada = await ler(tk.dono, "nao-existe");
    check("nota inexistente: 404", erroDe(rNada, 404, "NOT_FOUND"));
    check("nenhuma escrita desta parte mexeu em dinheiro", j(await contar()) === j(antes));

    // ------------------------------------------------------------------ 9
    console.log("\n9. duas importações da mesma nota ao mesmo tempo");
    const xmlC = nota(2001);
    const [c1, c2] = await Promise.all([importar(tk.donoC, xmlC), importar(tk.donoC, xmlC)]);
    const st = [c1.status, c2.status].sort();
    check("uma 201 e uma 409 NFE_REPETIDA, nunca 500 (fornecedor novo)", st[0] === 201 && st[1] === 409 && [c1, c2].some((r) => erroDe(r, 409, "NFE_REPETIDA")), j([c1.corpo, c2.corpo]).slice(0, 400));
    check("ficou uma nota e um fornecedor", (await P.emporioReceivedInvoice.count({ where: { tenant_id: tC.id } })) === 1 && (await P.emporioSupplier.count({ where: { tenant_id: tC.id } })) === 1);
    const xmlD = nota(2002);
    const xmlE = nota(2003);
    const [d1, d2] = await Promise.all([importar(tk.donoB, xmlD), importar(tk.donoB, xmlE)]);
    check("duas notas diferentes do mesmo fornecedor novo, em paralelo: as duas entram", d1.status === 201 && d2.status === 201, j([d1.corpo, d2.corpo]).slice(0, 400));
    check("com um fornecedor só", (await P.emporioSupplier.count({ where: { tenant_id: tB.id, document: EMIT } })) === 1);

    // ------------------------------------------------------------------ 10
    console.log("\n10. limite de envios");
    await resetLoginRateLimit("emporio-nfe", limitador.id);
    const tentativas: Resp[] = [];
    for (let i = 0; i < 30; i++) tentativas.push(await importar(tk.limit, "nao e xml", "lixo.txt"));
    check("as 30 primeiras tentativas passam pelo leitor (422 NFE_NAO_XML)", tentativas.every((r) => erroDe(r, 422, "NFE_NAO_XML", "file_name")), j(tentativas.map((r) => r.status)));
    const r31 = await importar(tk.limit, "nao e xml", "lixo.txt");
    check("a 31ª: 429 RATE_LIMITED", erroDe(r31, 429, "RATE_LIMITED") && r31.corpo.error.message === "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo.", j(r31.corpo));
    const r31b = await importar(tk.limit, nota(2100));
    check("e uma nota boa também é barrada", erroDe(r31b, 429, "RATE_LIMITED"));
    await resetLoginRateLimit("emporio-nfe", limitador.id);

    // ------------------------------------------------------------------ 11
    console.log("\n11. Content-Length");
    const rGrande = await chamar(tk.dono, R.lista, "POST", "emporio/received-invoices", { file_name: "x.xml", content: "x" }, undefined, { "content-length": "2000001" });
    check("2.000.001 bytes: 422 FILE_TOO_LARGE em file, sem ler o corpo", erroDe(rGrande, 422, "FILE_TOO_LARGE", "file") && rGrande.corpo.error.message === "O arquivo passa de 1 MB. Uma nota tem bem menos que isso.", j(rGrande.corpo));
    // Corpo em fluxo, sem content-length: o teto vale contado enquanto lê.
    {
      const { withBearer } = await import("./_escopo-de-requisicao");
      const m = await R.lista();
      const bloco = new Uint8Array(100_000).fill(120);
      let enviados = 0;
      const corpoEmFluxo = new ReadableStream<Uint8Array>({
        pull(ctrl) {
          if (enviados >= 2_000_001) return ctrl.close();
          const n = Math.min(bloco.length, 2_000_001 - enviados);
          ctrl.enqueue(bloco.subarray(0, n));
          enviados += n;
        },
      });
      const req = new Request("http://localhost/api/v1/emporio/received-invoices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: corpoEmFluxo,
        duplex: "half",
      } as RequestInit);
      check("o Request de teste não leva content-length", req.headers.get("content-length") === null);
      const res = await withBearer(tk.dono, (): Promise<Response> => m.POST(req));
      const corpo = await res.json().catch(() => ({}));
      check("2.000.001 bytes sem content-length: 422 FILE_TOO_LARGE em file", erroDe({ status: res.status, corpo }, 422, "FILE_TOO_LARGE", "file"), j({ status: res.status, corpo }));
    }
    const rJustoSemLer =await chamar(tk.dono, R.lista, "POST", "emporio/received-invoices", { content: "x" });
    check("sem file_name: 422 do Zod no campo", erroDe(rJustoSemLer, 422, undefined, "file_name"), j(rJustoSemLer.corpo));

    // ------------------------------------------------------------------ 12
    console.log("\n12. filtros da lista");
    // Em A: 1001 (descartada, 10/11), 1002 (pendente, 05/10), 1003 (pendente, 01/09), 1004 (pendente, 01/08).
    const todas = await listar(tk.dono);
    check("sem filtro: as 4 notas de A, da emissão mais recente para a mais antiga", todas.status === 200 && todas.corpo.meta.total === 4 && todas.corpo.data.map((x: Dado) => x.number).join() === "1001,1002,1003,1004", j(todas.corpo.data.map((x: Dado) => x.number)));
    check("a linha é o resumo, sem itens nem XML", !("items" in todas.corpo.data[0]) && !JSON.stringify(todas.corpo).includes("<nfeProc") && todas.corpo.data[0].supplier.name === "Fornecedor Ficticio Ltda" && todas.corpo.data[0].company.id === empresa.id);
    const asc = await listar(tk.dono, "?order=asc");
    check("order=asc inverte", asc.corpo.data.map((x: Dado) => x.number).join() === "1004,1003,1002,1001");
    const stP = await listar(tk.dono, "?status=pendente");
    check("status=pendente: 3 notas", stP.corpo.meta.total === 3 && stP.corpo.data.every((x: Dado) => x.status === "pendente"));
    const stD = await listar(tk.dono, "?status=descartada");
    check("status=descartada: a 1001, com o motivo", stD.corpo.meta.total === 1 && stD.corpo.data[0].number === 1001 && stD.corpo.data[0].discard_reason === "Compra feita por outro fornecedor");
    const stRuim = await listar(tk.dono, "?status=qualquer");
    check("status inválido: 422 em status", erroDe(stRuim, 422, undefined, "status"));
    const fEmp = await listar(tk.dono, `?company_id=${empresa.id}`);
    const fEmpOutra = await listar(tk.dono, `?company_id=${empresaArq.id}`);
    check("company_id: todas na empresa da conta, nenhuma na outra", fEmp.corpo.meta.total === 4 && fEmpOutra.corpo.meta.total === 0);
    const fForn = await listar(tk.dono, `?supplier_id=${n1.supplier.id}`);
    const fFornOutro = await listar(tk.dono, "?supplier_id=outro");
    check("supplier_id: todas do fornecedor, nenhuma de outro", fForn.corpo.meta.total === 4 && fFornOutro.corpo.meta.total === 0);
    const fPer = await listar(tk.dono, "?issued_from=2026-09-01&issued_to=2026-10-05");
    check("issued_from e issued_to são inclusivos: 01/09 e 05/10", fPer.corpo.meta.total === 2 && fPer.corpo.data.map((x: Dado) => x.number).join() === "1002,1003", j(fPer.corpo.data.map((x: Dado) => x.number)));
    const fDe = await listar(tk.dono, "?issued_from=2026-11-01");
    check("só issued_from: a 1001", fDe.corpo.meta.total === 1 && fDe.corpo.data[0].number === 1001);
    const fAte = await listar(tk.dono, "?issued_to=2026-08-31");
    check("só issued_to: a 1004", fAte.corpo.meta.total === 1 && fAte.corpo.data[0].number === 1004);
    const fRuim = await listar(tk.dono, "?issued_from=2026-02-31");
    check("data inexistente: 422 em issued_from", erroDe(fRuim, 422, undefined, "issued_from"));
    const pag = await listar(tk.dono, "?per_page=20&page=1");
    check("a paginação diz total, page e per_page", pag.corpo.meta.total === 4 && pag.corpo.meta.page === 1 && pag.corpo.meta.per_page === 20);
    const pagRuim = await listar(tk.dono, "?per_page=7");
    check("per_page fora da lista: 422", pagRuim.status === 422);
  } finally {
    const { prisma } = await import("@/lib/prisma");
    try {
      const { resetLoginRateLimit } = await import("@/lib/rate-limit");
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    } catch {
      // Redis fora: o limite expira sozinho em 10 minutos
    }
    for (const id of tenantIds) {
      try {
        // A FK da nota para a empresa e o fornecedor é NoAction: o tenant cai de uma vez, com as notas dentro.
        const notasAntes = await prisma.emporioReceivedInvoice.count({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
        const sobraram = await prisma.emporioReceivedInvoice.count({ where: { tenant_id: id } });
        check(`limpeza: o tenant com ${notasAntes} nota(s) apaga sem deleteMany e nada sobra`, sobraram === 0);
      } catch (e) {
        check("limpeza: o tenant com notas apaga sem deleteMany", false, (e as Error).message.slice(0, 160));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M227 completo" : `\n❌ M227: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
