/**
 * Ajudante de teste da NF-e recebida (Onda B1). Monta XML INVENTADO: o repositório é
 * público, então nenhum CNPJ, nome ou nota reais entram aqui. A assinatura verdadeira
 * vem do parâmetro `assinar` (a Tarefa 3 fornece); sem ele, o XML leva um `Signature`
 * de forma válida com `DigestValue` fixo, só para as travas do leitor.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SignedXml } from "xml-crypto";
import { digitoDaChave } from "../src/lib/emporio/nfe/chave";

export const DIGEST_FIXO = "ZGlnZXN0LWZpeG8tZGUtdGVzdGU=";

function dv(base: number[], pesos: number[]): number {
  const soma = base.reduce((a, d, i) => a + d * pesos[i], 0);
  const r = soma % 11;
  return r < 2 ? 0 : 11 - r;
}

/** Completa uma base de 8 caracteres [0-9A-Z] com a filial 0001 e os dois dígitos verificadores. */
export function cnpjDeTeste(base8: string): string {
  const doze = `${base8.toUpperCase()}0001`;
  const n = doze.split("").map((c) => c.charCodeAt(0) - 48);
  const d1 = dv(n, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dv([...n, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${doze}${d1}${d2}`;
}

/** Completa 9 dígitos com os dois verificadores do CPF. */
export function cpfDeTeste(base9: string): string {
  const n = base9.split("").map(Number);
  const d1 = dv(n, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dv([...n, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${base9}${d1}${d2}`;
}

export type ItemDeTeste = {
  codigo?: string;
  descricao?: string;
  ean?: string;
  ncm?: string;
  cfop?: string;
  unidade?: string;
  quantidade?: string;
  valor_unitario?: string;
  /** centavos */
  valor: number;
  frete?: number;
  seguro?: number;
  desconto?: number;
  outras?: number;
  ipi?: number;
  icms_st?: number;
  /** `indTot`: "0" tira o item do total da nota (o total do helper também o deixa de fora); padrão "1" */
  indTot?: string;
};

export type OpcoesNfe = {
  emitente: {
    cnpj?: string;
    cpf?: string;
    nome: string;
    ie?: string;
    endereco?: { logradouro?: string; numero?: string; complemento?: string; bairro?: string; cidade?: string; uf?: string; cep?: string };
  };
  destinatario: { cnpj: string };
  itens: ItemDeTeste[];
  duplicatas?: { numero: string; vencimento: string; valor: number }[];
  tpAmb?: string;
  cStat?: string;
  mod?: string;
  serie?: number;
  numero?: number;
  dhEmi?: string;
  tpEmis?: string;
  cNF?: string;
  /** só para provar a recusa: o texto que vai nas 14 posições do documento da chave (padrão: CNPJ, ou o CPF com zeros à esquerda) */
  documentoNaChave?: string;
  /** devolve o XML final (a Task 3 assina aqui) */
  assinar?: (xml: string) => string;
  /** sobrescritas para provar recusas */
  digVal?: string;
  chNFeProtocolo?: string;
  /** `ide/natOp` (natureza da operação); ausente = o elemento não existe */
  natOp?: string;
  /** Q519: `transp` (modo de frete e transportadora); ausente = o bloco `transp` não existe. Valores são texto cru, para provar o que o leitor tolera. */
  transportadora?: { modFrete?: string; nome?: string; cnpj?: string; cpf?: string };
  /** Q519: `infAdic/infAdFisco` e `infAdic/infCpl`; ambos ausentes = sem `infAdic` (na remontada, o `infAdic` fixo de sempre). */
  infAdFisco?: string;
  infCpl?: string;
  /** nota avulsa: `<avulsa><CNPJ>` (o órgão). Para a chave levar esse CNPJ, passe também `documentoNaChave` (e `serie` 890 a 899). Ausente = o grupo não existe em `montarNfeXml`. */
  avulsaCnpj?: string;
};

const NS = "http://www.portalfiscal.inf.br/nfe";
const pad = (n: number | string, w: number) => String(n).padStart(w, "0");
const din = (c: number) => `${Math.floor(c / 100)}.${pad(c % 100, 2)}`;
const opt = (tag: string, v: string | undefined) => (v === undefined ? "" : `<${tag}>${v}</${tag}>`);
const optc = (tag: string, c: number | undefined) => (c === undefined ? "" : `<${tag}>${din(c)}</${tag}>`);

export function montarNfeXml(op: OpcoesNfe): { xml: string; chave: string } {
  const mod = op.mod ?? "55";
  const serie = op.serie ?? 1;
  const numero = op.numero ?? 1234;
  const dhEmi = op.dhEmi ?? "2026-11-10T10:30:00-03:00";
  const tpEmis = op.tpEmis ?? "1";
  const cNF = op.cNF ?? "12345678";
  const cnpjEmit = op.emitente.cnpj ?? "";
  const base43 = `35${dhEmi.slice(2, 4)}${dhEmi.slice(5, 7)}${op.documentoNaChave ?? (cnpjEmit || pad(op.emitente.cpf ?? "", 14))}${pad(mod, 2)}${pad(serie, 3)}${pad(numero, 9)}${tpEmis}${cNF}`;
  const cDV = digitoDaChave(base43);
  const chave = `${base43}${cDV}`;

  const soma = (k: keyof ItemDeTeste) => op.itens.filter((i) => i.indTot !== "0").reduce((a, i) => a + ((i[k] as number | undefined) ?? 0), 0);
  const produtos = soma("valor");
  const frete = soma("frete");
  const seguro = soma("seguro");
  const desconto = soma("desconto");
  const outras = soma("outras");
  const ipi = soma("ipi");
  const st = soma("icms_st");
  const nota = produtos + frete + seguro + outras + ipi + st - desconto;

  const e = op.emitente.endereco ?? {};
  const dets = op.itens
    .map((it, idx) => {
      const ean = it.ean ?? "SEM GTIN";
      return (
        `<det nItem="${idx + 1}"><prod>` +
        `<cProd>${it.codigo ?? `P${idx + 1}`}</cProd><cEAN>${ean}</cEAN><xProd>${it.descricao ?? `Produto de teste ${idx + 1}`}</xProd>` +
        `<NCM>${it.ncm ?? "31010000"}</NCM><CFOP>${it.cfop ?? "5102"}</CFOP><uCom>${it.unidade ?? "UN"}</uCom>` +
        `<qCom>${it.quantidade ?? "1.0000"}</qCom><vUnCom>${it.valor_unitario ?? din(it.valor)}</vUnCom><vProd>${din(it.valor)}</vProd>` +
        `${optc("vFrete", it.frete)}${optc("vSeg", it.seguro)}${optc("vDesc", it.desconto)}${optc("vOutro", it.outras)}${opt("indTot", it.indTot)}` +
        `</prod><imposto>` +
        `<ICMS><ICMS10><orig>0</orig><CST>10</CST>${optc("vICMSST", it.icms_st)}</ICMS10></ICMS>` +
        (it.ipi !== undefined ? `<IPI><cEnq>999</cEnq><IPITrib><CST>50</CST>${optc("vIPI", it.ipi)}</IPITrib></IPI>` : "") +
        `</imposto></det>`
      );
    })
    .join("");

  const cobr = op.duplicatas?.length
    ? `<cobr>${op.duplicatas
        .map((d) => `<dup><nDup>${d.numero}</nDup><dVenc>${d.vencimento}</dVenc><vDup>${din(d.valor)}</vDup></dup>`)
        .join("")}</cobr>`
    : "";

  const tr = op.transportadora;
  const transp = tr
    ? `<transp>${opt("modFrete", tr.modFrete)}` +
      (tr.nome !== undefined || tr.cnpj !== undefined || tr.cpf !== undefined
        ? `<transporta>${opt("CNPJ", tr.cnpj)}${opt("CPF", tr.cpf)}${opt("xNome", tr.nome)}</transporta>`
        : "") +
      `</transp>`
    : "";
  const infAdic = op.infAdFisco !== undefined || op.infCpl !== undefined ? `<infAdic>${opt("infAdFisco", op.infAdFisco)}${opt("infCpl", op.infCpl)}</infAdic>` : "";

  const emitDoc = op.emitente.cpf ? `<CPF>${op.emitente.cpf}</CPF>` : `<CNPJ>${cnpjEmit}</CNPJ>`;

  const infNFe =
    `<infNFe Id="NFe${chave}" versao="4.00">` +
    `<ide><cUF>35</cUF><cNF>${cNF}</cNF>${opt("natOp", op.natOp)}<mod>${mod}</mod><serie>${serie}</serie><nNF>${numero}</nNF><dhEmi>${dhEmi}</dhEmi>` +
    `<tpEmis>${tpEmis}</tpEmis><cDV>${cDV}</cDV><tpAmb>${op.tpAmb ?? "1"}</tpAmb></ide>` +
    `<emit>${emitDoc}<xNome>${op.emitente.nome}</xNome>` +
    `<enderEmit>${opt("xLgr", e.logradouro)}${opt("nro", e.numero)}${opt("xCpl", e.complemento)}${opt("xBairro", e.bairro)}${opt("xMun", e.cidade)}${opt("UF", e.uf)}${opt("CEP", e.cep)}</enderEmit>` +
    `${opt("IE", op.emitente.ie)}</emit>` +
    `<dest><CNPJ>${op.destinatario.cnpj}</CNPJ><xNome>Destinatario de teste</xNome></dest>` +
    `${op.avulsaCnpj ? `<avulsa><CNPJ>${op.avulsaCnpj}</CNPJ><xOrgao>Orgao Ficticio</xOrgao></avulsa>` : ""}` +
    `${dets}` +
    `<total><ICMSTot><vProd>${din(produtos)}</vProd><vFrete>${din(frete)}</vFrete><vSeg>${din(seguro)}</vSeg><vDesc>${din(desconto)}</vDesc>` +
    `<vOutro>${din(outras)}</vOutro><vIPI>${din(ipi)}</vIPI><vST>${din(st)}</vST><vNF>${din(nota)}</vNF></ICMSTot></total>` +
    `${transp}${cobr}${infAdic}</infNFe>`;

  const signature =
    `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#NFe${chave}">` +
    `<DigestValue>${DIGEST_FIXO}</DigestValue></Reference></SignedInfo><SignatureValue>AAAA</SignatureValue></Signature>`;

  const prot =
    `<protNFe versao="4.00"><infProt><tpAmb>${op.tpAmb ?? "1"}</tpAmb><chNFe>${op.chNFeProtocolo ?? chave}</chNFe>` +
    `<dhRecbto>2026-11-10T10:31:00-03:00</dhRecbto><nProt>135260000000001</nProt><digVal>${op.digVal ?? DIGEST_FIXO}</digVal>` +
    `<cStat>${op.cStat ?? "100"}</cStat></infProt></protNFe>`;

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="${NS}" versao="4.00"><NFe>${infNFe}${signature}</NFe>${prot}</nfeProc>`;
  return { xml: op.assinar ? op.assinar(xml) : xml, chave };
}

/**
 * XML INVENTADO com a forma do arquivo remontado por site de consulta (sem `Signature`):
 * `protNFe` ANTES de `NFe`; `infNFe` sem os atributos `Id` e `versao` (viram elementos filhos);
 * `avulsa` e `infAdic` antes dos `det`; `det` sem o atributo `nItem` (vira elemento);
 * `emit` com `CRT`; `protNFe` sem `digVal`. Parte de `montarNfeXml`, então a chave, os itens e os
 * totais seguem as mesmas opções (`assinar` é ignorado: não há o que assinar).
 */
export function montarNfeRemontadaXml(op: OpcoesNfe): { xml: string; chave: string } {
  const { xml: base, chave } = montarNfeXml({ ...op, assinar: undefined });
  const inf = /<infNFe Id="NFe\d{44}" versao="4.00">([\s\S]*)<\/infNFe>/.exec(base)![1];
  const dets = /<det [\s\S]*<\/det>/.exec(inf)![0].replace(/<det nItem="(\d+)">/g, "<det><nItem>$1</nItem>");
  // `infAdic` do corpo (opções novas) sai do fim e vai para antes dos det, como o remontado traz; sem as opções, o fixo de sempre.
  const infAdicDoCorpo = /<infAdic>[\s\S]*?<\/infAdic>/.exec(inf)?.[0];
  const infAdicRemontado = infAdicDoCorpo ?? "<infAdic><infCpl>Informacao inventada</infCpl></infAdic>";
  // com `avulsaCnpj`, o grupo do corpo (com o CNPJ do órgão) é o que vale; sem ele, o fixo de sempre
  const avulsaDoCorpo = /<avulsa>[\s\S]*?<\/avulsa>/.exec(inf)?.[0];
  const avulsaRemontada = avulsaDoCorpo ?? "<avulsa><xOrgao>Orgao Ficticio</xOrgao></avulsa>";
  const semDets = inf
    .replace(/<infAdic>[\s\S]*?<\/infAdic>/, "")
    .replace(/<avulsa>[\s\S]*?<\/avulsa>/, "")
    .replace(/<det [\s\S]*<\/det>/, "")
    .replace("</dest>", `</dest>${avulsaRemontada}${infAdicRemontado}${dets}`);
  const comCrt = semDets.replace("</emit>", "<CRT>4</CRT></emit>");
  const infNFe = `<infNFe><Id>NFe${chave}</Id><versao>4.00</versao>${comCrt}</infNFe>`;
  const protNFe = /<protNFe[\s\S]*<\/protNFe>/.exec(base)![0].replace(/<digVal>[^<]*<\/digVal>/, "");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="${NS}" versao="4.00">${protNFe}<NFe>${infNFe}</NFe></nfeProc>`;
  return { xml, chave };
}

// ---------------------------------------------------------------------------
// PKI de teste (OpenSSL, pasta temporária, nenhuma chave vai para o git)
// ---------------------------------------------------------------------------

export type Folha = { certPem: string; keyPem: string; cnpj: string };
export type Pki = {
  dir: string;
  raizPem: string;
  intermediariaPem: string;
  /** certificado e-CNPJ válido do emitente, emitido pela intermediária */
  emitente: Folha;
  /** mesmo CNPJ, vencido em 2021 */
  vencida: Folha;
  /** válida, de outra empresa (raiz de CNPJ diferente) */
  outraEmpresa: Folha;
  /** do emitente, mas emitida por uma autoridade que não está no pacote */
  foraDoPacote: Folha;
  /** otherName com o CNPJ do emitente e CN terminando em outro CNPJ (o do otherName vale) */
  otherNameVence: Folha;
  /** otherName com valor ilegível (5 caracteres) e CN terminando no CNPJ do emitente (não pode cair no CN) */
  otherNameIlegivel: Folha;
  /** e-CPF válido (otherName 2.16.76.1.3.1: nascimento mais CPF) do CPF passado em `criarPkiDeTeste` */
  cpfEmitente: Folha;
  /** e-CPF válido de outro CPF */
  cpfOutro: Folha;
  /** e-CNPJ válido (CNPJ da Secretaria, no otherName) com o CN "SECRETARIA DA FAZENDA DO ESTADO DE TESTE" (nota avulsa) */
  sefaz: Folha;
  /** e-CNPJ válido de empresa comum: CN comum, mas O= e OU= com "Secretaria" e "Fazenda" */
  fazendaSoNoOrgao: Folha;
  /** e-CPF válido do `cpfOutro` com "SEFAZ" no CN (sem CNPJ: não é pessoa jurídica) */
  cpfComSefazNoCn: Folha;
  /** folha do pacote com o titular do sistema nacional da NFS-e (`cnpj` vazio) */
  nfse: Folha;
  /** o mesmo titular de `nfse`, emitida por uma autoridade que não está no pacote */
  nfseFora: Folha;
  /** fora do pacote, titular sem CN (só O=) */
  semCn: Folha;
  /** fora do pacote, sem CN e com o subject de mais de 120 caracteres em uma linha */
  cnLongo: Folha;
  /** o subject de `cnLongo` em uma linha, sem corte */
  cnLongoTexto: string;
  /** o `issuer` da folha do emitente (o que lerNfe devolve em certificado_emissor) */
  emissorIntermediaria: string;
};

export const CN_DA_NFSE = "APP00000.PRODUCAO.NFSE.GOV.BR";
const ARQUIVO_PKI_NO_REPO = ".tibe-icp-teste.pem";

function openssl(args: string[], cwd?: string): void {
  execFileSync("openssl", args, { stdio: "pipe", cwd });
}
const barra = (p: string) => p.replace(/\\/g, "/");

type Autoridade = { dir: string; certPath: string; keyPath: string };

function novaChave(arquivo: string): void {
  openssl(["genrsa", "-out", arquivo, "2048"]);
}

function autoridadeRaiz(dir: string, cn: string): Autoridade {
  mkdirSync(dir, { recursive: true });
  const keyPath = path.join(dir, "ca.key");
  const certPath = path.join(dir, "ca.pem");
  novaChave(keyPath);
  const cfg = path.join(dir, "raiz.cnf");
  writeFileSync(
    cfg,
    ["[req]", "distinguished_name=dn", "prompt=no", "x509_extensions=ext", "[dn]", `CN=${cn}`, "[ext]", "basicConstraints=critical,CA:true", "keyUsage=critical,keyCertSign,cRLSign", ""].join("\n"),
  );
  openssl(["req", "-x509", "-new", "-key", keyPath, "-sha256", "-days", "7000", "-config", cfg, "-out", certPath]);
  writeFileSync(path.join(dir, "index.txt"), "");
  writeFileSync(path.join(dir, "serial"), "01\n");
  return { dir, certPath, keyPath };
}

/** Emite um certificado com `openssl ca`, que aceita datas de validade no passado. */
function emitir(
  ca: Autoridade,
  nome: string,
  cn: string,
  ext: string[],
  inicio: string,
  fim: string,
  /** chave já existente a reaproveitar (renovação de certificado com a mesma chave) */
  chaveExistente?: string,
  /** campos do titular antes do CN (ex. `O=Empresa`); `cn` vazio emite um certificado sem CN */
  dnExtra: string[] = [],
): { certPem: string; keyPem: string; certPath: string; keyPath: string } {
  const keyPath = chaveExistente ?? path.join(ca.dir, `${nome}.key`);
  const csr = path.join(ca.dir, `${nome}.csr`);
  const certPath = path.join(ca.dir, `${nome}.pem`);
  if (!chaveExistente) novaChave(keyPath);
  const reqCfg = path.join(ca.dir, `${nome}-req.cnf`);
  writeFileSync(reqCfg, ["[req]", "distinguished_name=dn", "prompt=no", "[dn]", ...dnExtra, ...(cn ? [`CN=${cn}`] : []), ""].join("\n"));
  openssl(["req", "-new", "-key", keyPath, "-config", reqCfg, "-out", csr]);
  const caCfg = path.join(ca.dir, `${nome}-ca.cnf`);
  writeFileSync(
    caCfg,
    [
      "[ca]",
      "default_ca=CA_default",
      "[CA_default]",
      `dir=${barra(ca.dir)}`,
      "database=$dir/index.txt",
      "new_certs_dir=$dir",
      "serial=$dir/serial",
      "certificate=$dir/ca.pem",
      "private_key=$dir/ca.key",
      "default_md=sha256",
      "policy=pol",
      "unique_subject=no",
      "preserve=yes",
      "[pol]",
      "commonName=optional",
      "organizationName=optional",
      "organizationalUnitName=optional",
      "[ext]",
      ...ext,
      "",
    ].join("\n"),
  );
  openssl(["ca", "-batch", "-config", caCfg, "-in", csr, "-out", certPath, "-notext", "-startdate", inicio, "-enddate", fim, "-extensions", "ext"]);
  return { certPem: readFileSync(certPath, "utf8"), keyPem: readFileSync(keyPath, "utf8"), certPath, keyPath };
}

/** A intermediária é emitida pela raiz; devolve uma Autoridade que assina folhas. */
function autoridadeIntermediaria(raiz: Autoridade, dir: string, cn: string): Autoridade {
  const e = emitir(raiz, "intermediaria", cn, ["basicConstraints=critical,CA:true,pathlen:0", "keyUsage=critical,keyCertSign,cRLSign"], "20200101000000Z", "20450101000000Z");
  mkdirSync(dir, { recursive: true });
  const keyPath = path.join(dir, "ca.key");
  const certPath = path.join(dir, "ca.pem");
  writeFileSync(keyPath, e.keyPem);
  writeFileSync(certPath, e.certPem);
  writeFileSync(path.join(dir, "index.txt"), "");
  writeFileSync(path.join(dir, "serial"), "01\n");
  return { dir, certPath, keyPath };
}

/** `cnpj` vai no otherName; `cnNoCn` (se dado) vai no fim do CN no lugar dele. */
function folha(ca: Autoridade, nome: string, cnpj: string, inicio: string, fim: string, cnNoCn?: string): Folha {
  const e = emitir(
    ca,
    nome,
    `EMPRESA DE TESTE ${nome}:${cnNoCn ?? cnpj}`,
    ["basicConstraints=CA:FALSE", "keyUsage=digitalSignature,nonRepudiation", `subjectAltName=otherName:2.16.76.1.3.3;PRINTABLESTRING:${cnpj}`],
    inicio,
    fim,
  );
  return { certPem: e.certPem, keyPem: e.keyPem, cnpj };
}

/** e-CPF: otherName 2.16.76.1.3.1 (nascimento DDMMAAAA, CPF); `cpf` é o do titular. */
function folhaCpf(ca: Autoridade, nome: string, cpf: string, cn: string): Folha {
  const e = emitir(
    ca,
    nome,
    cn,
    ["basicConstraints=CA:FALSE", "keyUsage=digitalSignature,nonRepudiation", `subjectAltName=otherName:2.16.76.1.3.1;PRINTABLESTRING:01011980${cpf}`],
    "20250101000000Z",
    "20350101000000Z",
  );
  return { certPem: e.certPem, keyPem: e.keyPem, cnpj: cpf };
}

/** Raiz e intermediária de teste, folhas e-CNPJ válidas, vencida, de outra empresa e de autoridade fora do pacote; e-CPF e Sefaz. */
export function criarPkiDeTeste(
  cnpjEmitente: string,
  cnpjOutraEmpresa: string,
  cpfEmitente = cpfDeTeste("123456789"),
  cpfOutro = cpfDeTeste("987654321"),
): Pki {
  const dir = mkdtempSync(path.join(tmpdir(), "tibe-pki-"));
  const raiz = autoridadeRaiz(path.join(dir, "raiz"), "AC Raiz de Teste Tibe");
  const inter = autoridadeIntermediaria(raiz, path.join(dir, "inter"), "AC Intermediaria de Teste Tibe");
  const externa = autoridadeRaiz(path.join(dir, "externa"), "AC Fora do Pacote de Teste");

  const emitente = folha(inter, "emitente", cnpjEmitente, "20250101000000Z", "20350101000000Z");
  const vencida = folha(inter, "vencida", cnpjEmitente, "20200101000000Z", "20210101000000Z");
  const outraEmpresa = folha(inter, "outra", cnpjOutraEmpresa, "20250101000000Z", "20350101000000Z");
  const foraDoPacote = folha(externa, "fora", cnpjEmitente, "20250101000000Z", "20350101000000Z");
  const otherNameVence = folha(inter, "vence", cnpjEmitente, "20250101000000Z", "20350101000000Z", cnpjOutraEmpresa);
  const otherNameIlegivel = folha(inter, "ilegivel", "ABC12", "20250101000000Z", "20350101000000Z", cnpjEmitente);

  const cpfEmitenteFolha = folhaCpf(inter, "cpfemit", cpfEmitente, `PRODUTOR DE TESTE:${cpfEmitente}`);
  const cpfOutroFolha = folhaCpf(inter, "cpfoutro", cpfOutro, `OUTRO PRODUTOR DE TESTE:${cpfOutro}`);
  const extCnpj = (cnpj: string) => ["basicConstraints=CA:FALSE", "keyUsage=digitalSignature,nonRepudiation", `subjectAltName=otherName:2.16.76.1.3.3;PRINTABLESTRING:${cnpj}`];
  const cnpjSefaz = cnpjDeTeste("44556677");
  const sefazEmitida = emitir(inter, "sefaz", "SECRETARIA DA FAZENDA DO ESTADO DE TESTE", extCnpj(cnpjSefaz), "20250101000000Z", "20350101000000Z");
  const sefaz: Folha = { certPem: sefazEmitida.certPem, keyPem: sefazEmitida.keyPem, cnpj: cnpjSefaz };
  const cnpjComum = cnpjDeTeste("22334455");
  const orgao = emitir(inter, "fazendaorgao", "EMPRESA COMUM DE TESTE LTDA", extCnpj(cnpjComum), "20250101000000Z", "20350101000000Z", undefined, ["O=Secretaria da Fazenda Boa Vista", "OU=Secretaria Rural"]);
  const fazendaSoNoOrgao: Folha = { certPem: orgao.certPem, keyPem: orgao.keyPem, cnpj: cnpjComum };
  const cpfSefazNoCn = emitir(inter, "cpfsefaz", `PRODUTOR SEFAZ TESTE:${cpfOutro}`, ["basicConstraints=CA:FALSE", "keyUsage=digitalSignature,nonRepudiation", `subjectAltName=otherName:2.16.76.1.3.1;PRINTABLESTRING:01011980${cpfOutro}`], "20250101000000Z", "20350101000000Z");
  const cpfComSefazNoCn: Folha = { certPem: cpfSefazNoCn.certPem, keyPem: cpfSefazNoCn.keyPem, cnpj: cpfOutro };
  const extSimples = ["basicConstraints=CA:FALSE", "keyUsage=digitalSignature,nonRepudiation"];
  const folhaDaNfse = (ca: Autoridade, nome: string): Folha => {
    const e = emitir(ca, nome, CN_DA_NFSE, extSimples, "20250101000000Z", "20350101000000Z");
    return { certPem: e.certPem, keyPem: e.keyPem, cnpj: "" };
  };
  const nfse = folhaDaNfse(inter, "nfse");
  const nfseFora = folhaDaNfse(externa, "nfsefora");
  const semCnEmitida = emitir(externa, "semcn", "", extSimples, "20250101000000Z", "20350101000000Z", undefined, ["O=Titular Sem CN de Teste"]);
  const semCn: Folha = { certPem: semCnEmitida.certPem, keyPem: semCnEmitida.keyPem, cnpj: "" };
  // O CN do X.520 passa de 64 caracteres só com campo extra: sem CN, o nome longo vem do subject inteiro.
  const camposLongos = [`O=${"A".repeat(60)}`, `OU=${"B".repeat(60)}`, `OU=${"C".repeat(60)}`];
  const cnLongoTexto = camposLongos.join(", ");
  const longoEmitida = emitir(externa, "cnlongo", "", extSimples, "20250101000000Z", "20350101000000Z", undefined, camposLongos);
  const cnLongo: Folha = { certPem: longoEmitida.certPem, keyPem: longoEmitida.keyPem, cnpj: "" };

  const interPem = readFileSync(inter.certPath, "utf8");
  const emissorIntermediaria = execFileSync("openssl", ["x509", "-in", inter.certPath, "-noout", "-subject", "-nameopt", "RFC2253"], { stdio: "pipe" })
    .toString()
    .replace(/^subject=\s*/, "")
    .trim();
  return { dir, raizPem: readFileSync(raiz.certPath, "utf8"), intermediariaPem: interPem, emitente, vencida, outraEmpresa, foraDoPacote, otherNameVence, otherNameIlegivel, cpfEmitente: cpfEmitenteFolha, cpfOutro: cpfOutroFolha, sefaz, fazendaSoNoOrgao, cpfComSefazNoCn, nfse, nfseFora, semCn, cnLongo, cnLongoTexto, emissorIntermediaria };
}

/** Uma folha a mais da intermediária (dentro do pacote), com o titular e a validade que o teste quiser. */
export function folhaDoPacote(pki: Pki, nome: string, cn: string, dnExtra: string[] = [], inicio = "20250101000000Z", fim = "20350101000000Z"): Folha {
  const dir = path.join(pki.dir, "inter");
  const inter: Autoridade = { dir, certPath: path.join(dir, "ca.pem"), keyPath: path.join(dir, "ca.key") };
  const e = emitir(inter, nome, cn, ["basicConstraints=CA:FALSE", "keyUsage=digitalSignature,nonRepudiation"], inicio, fim, undefined, dnExtra);
  return { certPem: e.certPem, keyPem: e.keyPem, cnpj: "" };
}

/**
 * A intermediária de teste renovada ao contrário: o MESMO sujeito e a MESMA chave, mas com a validade
 * de 2020 a 2022 (vencida na data das notas de teste). Quem assinou a folha fecha cadeia com as duas.
 */
export function intermediariaAntigaVencida(pki: Pki): string {
  const raiz: Autoridade = { dir: path.join(pki.dir, "raiz"), certPath: path.join(pki.dir, "raiz", "ca.pem"), keyPath: path.join(pki.dir, "raiz", "ca.key") };
  const e = emitir(
    raiz,
    "intermediaria-antiga",
    "AC Intermediaria de Teste Tibe",
    ["basicConstraints=critical,CA:true,pathlen:0", "keyUsage=critical,keyCertSign,cRLSign"],
    "20200101000000Z",
    "20220101000000Z",
    path.join(pki.dir, "inter", "ca.key"),
  );
  return e.certPem;
}

export function limparPkiDeTeste(pki: Pki): void {
  rmSync(pki.dir, { recursive: true, force: true });
}

function pacotePem(pki: Pki, antesDaIntermediaria = ""): string {
  return `${pki.raizPem}\n${antesDaIntermediaria}\n${pki.intermediariaPem}\n`;
}

/**
 * Para as suítes: arquivo próprio do processo, apontado por `TIBE_ICP_TESTE`, para duas suítes
 * ao mesmo tempo não trocarem o certificado uma da outra nem apagarem o de um cenário.
 */
export function instalarPkiDeTeste(pki: Pki, antesDaIntermediaria = ""): void {
  const alvo = path.join(process.cwd(), `.tibe-icp-teste-${process.pid}.pem`);
  writeFileSync(alvo, pacotePem(pki, antesDaIntermediaria));
  process.env.TIBE_ICP_TESTE = alvo;
}

export function desinstalarPkiDeTeste(): void {
  rmSync(path.join(process.cwd(), `.tibe-icp-teste-${process.pid}.pem`), { force: true });
  delete process.env.TIBE_ICP_TESTE;
}

/** Para os cenários de navegador: o arquivo fixo que o `next dev`, outro processo, lê. */
export function instalarPkiDoServidor(pki: Pki): void {
  writeFileSync(path.join(process.cwd(), ARQUIVO_PKI_NO_REPO), pacotePem(pki));
}

export function desinstalarPkiDoServidor(): void {
  rmSync(path.join(process.cwd(), ARQUIVO_PKI_NO_REPO), { force: true });
}

/** Assina o `infNFe` como a NF-e manda (rsa-sha1, sha1, c14n 2001) e acerta o `digVal` do protocolo de teste. */
export function assinarCom(folhaDeTeste: Folha): (xml: string) => string {
  return (xml) => {
    const semAssinatura = xml.replace(/<Signature [\s\S]*?<\/Signature>/, "");
    const sx = new SignedXml({
      privateKey: folhaDeTeste.keyPem,
      publicCert: folhaDeTeste.certPem,
      signatureAlgorithm: "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
      canonicalizationAlgorithm: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
      getKeyInfoContent: SignedXml.getKeyInfoContent,
    });
    sx.addReference({
      xpath: "//*[local-name(.)='infNFe']",
      transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"],
      digestAlgorithm: "http://www.w3.org/2000/09/xmldsig#sha1",
    });
    sx.computeSignature(semAssinatura, { location: { reference: "//*[local-name(.)='NFe']", action: "append" } });
    const assinado = sx.getSignedXml();
    const digest = /<DigestValue>([^<]+)<\/DigestValue>/.exec(assinado)![1];
    return assinado.replace(`<digVal>${DIGEST_FIXO}</digVal>`, `<digVal>${digest}</digVal>`);
  };
}
