import "./_env-local";
import { createHash } from "node:crypto";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M231: Módulo 39 (Empório), Onda B1, revisão: a nota cuja cadeia não fecha na ICP-Brasil (cópia do FSist)
 * aceita com aviso, e a NF-e emitida por CPF. Roda: `npm run test:m231` (precisa do `openssl` e do Redis local).
 *
 * Tudo pela ROTA, com XML, certificados, CNPJ e CPF inventados.
 * 1 recusa pela cadeia; 2 o aceite grava a marca e o Histórico; 3 os cinco itens do Review Focus
 * (alterada, papel sem permissão, vencida e outro CNPJ, chave do CPF, nota repetida);
 * 4 emitente CPF; 5 lista e detalhe.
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

console.log("🧾 M231: Módulo 39 (Empório), Onda B1: nota do FSist com aceite e nota emitida por CPF\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];
const EMIT = cnpjDeTeste("11223344");
const OUTRA = cnpjDeTeste("99887766");
const DEST = cnpjDeTeste("55667788");
const CPF = cpfDeTeste("123456789");
const CPF_OUTRO = cpfDeTeste("987654321");
const FRASE_DA_PERMISSAO = "Só o financeiro, o gerente geral e o dono podem cuidar das notas recebidas.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, code?: string, field?: string) =>
  r.status === status && (code === undefined || r.corpo?.error?.code === code) && (field === undefined || r.corpo?.error?.field === field);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST", url: string, corpo?: unknown, params?: Record<string, string>): Promise<Resp> {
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
  const E = await import("@/lib/emporio/estrutura");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    lista: () => import("@/app/api/v1/emporio/received-invoices/route"),
    um: () => import("@/app/api/v1/emporio/received-invoices/[id]/route"),
  };

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA, CPF, CPF_OUTRO);
  const userIds: string[] = [];

  try {
    instalarPkiDeTeste(pki);

    const nota = (numero: number, folha: Folha, over: Partial<OpcoesNfe> = {}): string =>
      montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens: [{ valor: 10000 }],
        assinar: assinarCom(folha),
        ...over,
      }).xml;
    const notaCpf = (numero: number, folha: Folha, over: Partial<OpcoesNfe> = {}) =>
      nota(numero, folha, { emitente: { cpf: CPF, nome: "Produtor Ficticio" }, ...over });

    const t = await prisma.tenant.create({
      data: { name: `M231 ${stamp}`, document: `M231${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M231", document: DEST } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));

    const mkUser = async (nome: string, emporioRole?: "gerente_geral" | "financeiro" | "gestor" | "vendedor" | "caixa") => {
      const u = await prisma.user.create({
        data: {
          tenant_id: t.id, name: `M231 ${nome}`, email: `m231-${nome}-${stamp}@teste.local`, password_hash: hash,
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

    const dono = await mkUser("dono");
    const fin = await mkUser("fin", "financeiro");
    const gestor = await mkUser("gestor", "gestor");
    const vendedor = await mkUser("vend", "vendedor");
    const caixa = await mkUser("caixa", "caixa");
    const tk = { dono: await token(dono.email), fin: await token(fin.email), gestor: await token(gestor.email), vend: await token(vendedor.email), caixa: await token(caixa.email) };
    for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);

    const importar = (tok: string, xml: string, aceitar?: unknown) =>
      chamar(tok, R.lista, "POST", "emporio/received-invoices", { file_name: "nota.xml", content: xml, ...(aceitar === undefined ? {} : { aceitar_assinatura_nao_oficial: aceitar }) });
    const notas = () => P.emporioReceivedInvoice.count({ where: { tenant_id: t.id } });

    // ------------------------------------------------------------------ 1
    console.log("1. cadeia fora da ICP-Brasil sem o aceite");
    const fsist = nota(2001, pki.foraDoPacote);
    const r1 = await importar(tk.dono, fsist);
    check("422 NFE_ASSINATURA_NAO_OFICIAL em file, com details.emissor e pode_aceitar", erroDe(r1, 422, "NFE_ASSINATURA_NAO_OFICIAL", "file") && r1.corpo.error.details?.pode_aceitar === true && String(r1.corpo.error.details?.emissor).includes("EMPRESA DE TESTE fora"), j(r1.corpo));
    check("quem assinou é o titular (CN do subject), não a AC emissora", !String(r1.corpo.error?.details?.emissor).includes("AC Fora do Pacote") && !String(r1.corpo.error?.message).includes("AC Fora do Pacote") && String(r1.corpo.error?.message).includes("EMPRESA DE TESTE fora"), j(r1.corpo));
    check("a mensagem diz que falta a assinatura original e pede o XML ao fornecedor", r1.corpo.error?.message.includes("assinatura original do fornecedor") && r1.corpo.error.message.includes("Peça o XML ao fornecedor"), r1.corpo.error?.message);
    check("nada gravado", (await notas()) === 0);
    const rStr = await importar(tk.dono, fsist, "true");
    check("aceite que não é booleano (a palavra true): 422 de validação, nada gravado", rStr.status === 422 && rStr.corpo.error?.code === "VALIDATION_ERROR" && (await notas()) === 0, j(rStr.corpo));
    const rFalso = await importar(tk.dono, fsist, false);
    check("aceite false: a mesma recusa", erroDe(rFalso, 422, "NFE_ASSINATURA_NAO_OFICIAL"), j(rFalso.corpo));
    const shaFsist = createHash("sha256").update(fsist, "utf8").digest("hex");
    const recusadas = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "nota.recusada_certificado" } })) as Dado[];
    check("as duas recusas sem aceite foram ao Histórico, com titular, autoridade e o SHA-256 inteiro", recusadas.length === 2 && recusadas.every((h) => h.summary.includes("EMPRESA DE TESTE fora") && h.summary.includes("AC Fora do Pacote") && h.summary.includes(`arquivo ${shaFsist})`)), j(recusadas.map((h) => h.summary)));
    check("details.autoridade da recusa não vem vazio", typeof r1.corpo.error?.details?.autoridade === "string" && r1.corpo.error.details.autoridade.includes("AC Fora do Pacote"), j(r1.corpo));

    // ------------------------------------------------------------------ 2
    console.log("\n2. o aceite grava a marca, quem aceitou e o Histórico");
    const r2 = await importar(tk.fin, fsist, true);
    const n2 = r2.corpo.data;
    check("201 com signature_official false, o emissor e quem aceitou", r2.status === 201 && n2?.signature_official === false && String(n2.signature_issuer).includes("EMPRESA DE TESTE fora") && n2.signature_accepted_by?.id === fin.id, j(r2.corpo).slice(0, 300));
    const gravada = await P.emporioReceivedInvoice.findFirst({ where: { id: n2?.id } });
    check("no banco: signature_official false, signature_issuer e signature_accepted_by_id", gravada?.signature_official === false && String(gravada.signature_issuer).includes("EMPRESA DE TESTE fora") && gravada.signature_accepted_by_id === fin.id);
    const hist = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: n2?.id } })) as Dado[];
    check("Histórico com ação própria, o emissor e a chave", hist.length === 1 && hist[0].action === "nota.importar_assinatura_nao_oficial" && hist[0].user_id === fin.id && hist[0].summary.includes("EMPRESA DE TESTE fora") && hist[0].summary.replace(/ /g, "").includes(n2.access_key), j(hist.map((h) => [h.action, h.summary])));
    check("com o aceite, nenhuma linha nova nota.recusada_certificado", (await P.emporioAuditLog.count({ where: { tenant_id: t.id, action: "nota.recusada_certificado" } })) === 2);
    const { rotuloDaAcao } = await import("@/lib/emporio/historico");
    check("o rótulo do Histórico é próprio", rotuloDaAcao("nota.importar_assinatura_nao_oficial") === "Importou uma nota recebida aceitando a assinatura não oficial", rotuloDaAcao("nota.importar_assinatura_nao_oficial"));

    const boa = nota(2002, pki.emitente);
    const r2b = await importar(tk.dono, boa, true);
    check("cadeia oficial com o aceite mandado: segue oficial, sem quem aceitou", r2b.status === 201 && r2b.corpo.data.signature_official === true && r2b.corpo.data.signature_issuer === null && r2b.corpo.data.signature_accepted_by === null, j(r2b.corpo).slice(0, 300));
    const h2b = await P.emporioAuditLog.findFirst({ where: { tenant_id: t.id, target_id: r2b.corpo.data?.id } });
    check("e o Histórico é o nota.importar de sempre", h2b?.action === "nota.importar");

    // ------------------------------------------------------------------ 3
    console.log("\n3. o Review Focus");
    const antes = await notas();
    const nota3 = nota(2003, pki.foraDoPacote);
    const adu = nota3.replace("<vProd>100.00</vProd>", "<vProd>1.00</vProd>");
    const r3a = await importar(tk.dono, adu, true);
    check("1) XML do FSist com um valor trocado depois de assinado: NFE_ASSINATURA, mesmo com o aceite", adu !== nota3 && erroDe(r3a, 422, "NFE_ASSINATURA", "file"), j(r3a.corpo));
    for (const [papel, tok] of [["gestor", tk.gestor], ["vendedor", tk.vend], ["caixa", tk.caixa]] as const) {
      const rp = await importar(tok, nota3, true);
      check(`2) ${papel} com o aceite: 403 com a frase da permissão`, erroDe(rp, 403, "FORBIDDEN") && rp.corpo.error.message === FRASE_DA_PERMISSAO, j(rp.corpo));
    }
    const r3c1 = await importar(tk.dono, nota(2004, pki.vencida), true);
    const r3c2 = await importar(tk.dono, nota(2005, pki.outraEmpresa), true);
    check("3) cadeia oficial com certificado vencido e com o aceite: NFE_CERTIFICADO_VENCIDO", erroDe(r3c1, 422, "NFE_CERTIFICADO_VENCIDO", "file"), j(r3c1.corpo));
    check("3) cadeia oficial de outro CNPJ e com o aceite: NFE_CERTIFICADO_OUTRO", erroDe(r3c2, 422, "NFE_CERTIFICADO_OUTRO", "file"), j(r3c2.corpo));
    const semZeros = notaCpf(2006, pki.cpfEmitente, { documentoNaChave: `${CPF}000` });
    const outroCpf = notaCpf(2007, pki.cpfEmitente, { documentoNaChave: CPF_OUTRO.padStart(14, "0") });
    const r3d1 = await importar(tk.dono, semZeros);
    const r3d2 = await importar(tk.dono, outroCpf);
    check("4) nota de CPF com a chave sem os zeros à esquerda: NFE_CHAVE", erroDe(r3d1, 422, "NFE_CHAVE", "file"), j(r3d1.corpo));
    check("4) nota de CPF com a chave de outro CPF: NFE_CHAVE", erroDe(r3d2, 422, "NFE_CHAVE", "file"), j(r3d2.corpo));
    check("nenhuma das recusas gravou nota", (await notas()) === antes);
    const r3e1 = await importar(tk.dono, fsist, true);
    const r3e2 = await importar(tk.fin, fsist);
    check("5) a mesma nota do FSist de novo, com aceite: 409 NFE_REPETIDA com details.id", erroDe(r3e1, 409, "NFE_REPETIDA", "file") && r3e1.corpo.error.details?.id === n2.id, j(r3e1.corpo));
    check("5) sem o aceite a recusa é a da cadeia (a conferência da assinatura vem antes da repetida)", erroDe(r3e2, 422, "NFE_ASSINATURA_NAO_OFICIAL"), j(r3e2.corpo));
    check("nada foi duplicado", (await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id, access_key: n2.access_key } })) === 1);

    // ------------------------------------------------------------------ 4
    console.log("\n4. emitente CPF");
    const r4 = await importar(tk.dono, notaCpf(2010, pki.cpfEmitente));
    const n4 = r4.corpo.data;
    check("e-CPF do mesmo CPF: 201 e emitter_document é o CPF", r4.status === 201 && n4?.emitter_document === CPF && n4.signature_official === true, j(r4.corpo).slice(0, 300));
    const forn = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: CPF } })) as Dado[];
    check("fornecedor criado com o CPF, pessoa física, e a nota aponta para ele", forn.length === 1 && forn[0].person_kind === "pf" && forn[0].kind === "externo" && n4.supplier.id === forn[0].id, j(forn));
    const r4b = await importar(tk.dono, notaCpf(2011, pki.cpfEmitente));
    check("segunda nota do mesmo CPF reaproveita o fornecedor", r4b.status === 201 && r4b.corpo.data.supplier.id === forn[0].id && (await P.emporioSupplier.count({ where: { tenant_id: t.id, document: CPF } })) === 1, j(r4b.corpo).slice(0, 200));
    const r4c = await importar(tk.dono, notaCpf(2012, pki.cpfOutro));
    check("e-CPF de outro CPF: NFE_CERTIFICADO_OUTRO", erroDe(r4c, 422, "NFE_CERTIFICADO_OUTRO", "file"), j(r4c.corpo));
    const r4d = await importar(tk.dono, notaCpf(2013, pki.sefaz));
    check("nota avulsa assinada pela Secretaria da Fazenda: 201", r4d.status === 201 && r4d.corpo.data.emitter_document === CPF, j(r4d.corpo).slice(0, 300));
    const r4e = await importar(tk.dono, notaCpf(2014, pki.foraDoPacote));
    check("nota de CPF com cadeia fora da ICP-Brasil: pede o aceite", erroDe(r4e, 422, "NFE_ASSINATURA_NAO_OFICIAL", "file"), j(r4e.corpo));
    const r4f = await importar(tk.dono, notaCpf(2014, pki.foraDoPacote), true);
    check("e com o aceite importa, marcada como não oficial", r4f.status === 201 && r4f.corpo.data.signature_official === false, j(r4f.corpo).slice(0, 300));

    // ------------------------------------------------------------------ 4b
    console.log("\n4b. a regra da Secretaria da Fazenda olha só o CN, e só de pessoa jurídica");
    for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    const rOrgao = await importar(tk.dono, notaCpf(2020, pki.fazendaSoNoOrgao));
    check("e-CNPJ com Secretaria e Fazenda só em O= e OU= (CN comum) não assina nota de CPF: NFE_CERTIFICADO_OUTRO", erroDe(rOrgao, 422, "NFE_CERTIFICADO_OUTRO", "file"), j(rOrgao.corpo));
    const rCpfSefaz = await importar(tk.dono, notaCpf(2021, pki.cpfComSefazNoCn));
    check("e-CPF com SEFAZ no CN não é a Secretaria (e o CPF não é o do emitente): NFE_CERTIFICADO_OUTRO", erroDe(rCpfSefaz, 422, "NFE_CERTIFICADO_OUTRO", "file"), j(rCpfSefaz.corpo));
    const rSefazOk = await importar(tk.dono, notaCpf(2022, pki.sefaz));
    check("o caso válido (e-CNPJ da Secretaria, CN com SECRETARIA e FAZENDA) segue passando", rSefazOk.status === 201 && rSefazOk.corpo.data.signature_official === true, j(rSefazOk.corpo).slice(0, 300));
    const { certificadoDaSefaz } = await import("@/lib/emporio/nfe/certificado");
    const { X509Certificate } = await import("node:crypto");
    check("certificadoDaSefaz: só o CN do titular, com CNPJ", certificadoDaSefaz(new X509Certificate(pki.sefaz.certPem)) && !certificadoDaSefaz(new X509Certificate(pki.fazendaSoNoOrgao.certPem)) && !certificadoDaSefaz(new X509Certificate(pki.cpfComSefazNoCn.certPem)));

    console.log("\n4c. o nome de quem assinou: titular sem CN e CN muito longo");
    const rSemCn = await importar(tk.dono, nota(2023, pki.semCn));
    check("titular sem CN: o subject inteiro em uma linha", erroDe(rSemCn, 422, "NFE_ASSINATURA_NAO_OFICIAL") && rSemCn.corpo.error.details?.emissor === "O=Titular Sem CN de Teste" && rSemCn.corpo.error.message.includes("assinado por O=Titular Sem CN de Teste,"), j(rSemCn.corpo));
    const completo = new X509Certificate(pki.cnLongo.certPem).subject.split("\n").join(", ");
    check("o subject longo tem mais de 120 caracteres (preparo)", completo.length > 120, String(completo.length));
    const rLongo = await importar(tk.dono, nota(2024, pki.cnLongo));
    const emissorLongo = String(rLongo.corpo.error?.details?.emissor);
    check("subject longo sem CN: cortado em 120 com reticências, na mensagem também", erroDe(rLongo, 422, "NFE_ASSINATURA_NAO_OFICIAL") && emissorLongo.length === 120 && emissorLongo.endsWith("…") && completo.startsWith(emissorLongo.slice(0, 119)) && rLongo.corpo.error.message.includes(emissorLongo) && !rLongo.corpo.error.message.includes(completo), `${emissorLongo.length}: ${emissorLongo}`);
    const rLongoOk = await importar(tk.dono, nota(2024, pki.cnLongo), true);
    const histLongo = await P.emporioAuditLog.findFirst({ where: { tenant_id: t.id, target_id: rLongoOk.corpo.data?.id } });
    check("aceito: signature_issuer com 120 e o Histórico cita o nome cortado", rLongoOk.status === 201 && rLongoOk.corpo.data.signature_issuer === emissorLongo && String(histLongo?.summary).includes(emissorLongo) && !String(histLongo?.summary).includes(completo), j(rLongoOk.corpo).slice(0, 300));

    // ------------------------------------------------------------------ 5
    console.log("\n5. lista e detalhe");
    const lista = await chamar(tk.dono, R.lista, "GET", "emporio/received-invoices");
    const linha = lista.corpo.data?.find((x: Dado) => x.id === n2.id);
    check("a lista traz signature_official, signature_issuer e quem aceitou", lista.status === 200 && linha?.signature_official === false && String(linha.signature_issuer).includes("EMPRESA DE TESTE fora") && linha.signature_accepted_by?.id === fin.id && linha.signature_accepted_by?.name === fin.name, j(linha));
    const oficial = lista.corpo.data?.find((x: Dado) => x.id === r2b.corpo.data.id);
    check("a oficial vem com true e nulos", oficial?.signature_official === true && oficial.signature_issuer === null && oficial.signature_accepted_by === null);
    const det = await chamar(tk.dono, R.um, "GET", `emporio/received-invoices/${n2.id}`, undefined, { id: n2.id });
    check("o detalhe também, e nunca leva o XML", det.status === 200 && det.corpo.data.signature_official === false && det.corpo.data.signature_accepted_by?.id === fin.id && !JSON.stringify(det.corpo).includes("<nfeProc"), j(det.corpo).slice(0, 300));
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
        await prisma.tenant.delete({ where: { id } });
        check("limpeza: o tenant apaga com as notas dentro", (await prisma.emporioReceivedInvoice.count({ where: { tenant_id: id } })) === 0);
      } catch (e) {
        check("limpeza: o tenant apaga com as notas dentro", false, (e as Error).message.slice(0, 160));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M231 completo" : `\n❌ M231: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
