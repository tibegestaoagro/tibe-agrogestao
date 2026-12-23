/**
 * Ajudante de teste do CT-e (Q549). Monta XML INVENTADO: o repositório é público, então nenhum
 * CNPJ, nome ou documento reais entram aqui. A PKI de teste é a de `_nfe-de-teste.ts`.
 */
import { SignedXml } from "xml-crypto";
import { digitoDaChave } from "../src/lib/emporio/nfe/chave";
import { DIGEST_FIXO, cnpjDeTeste, type Folha } from "./_nfe-de-teste";

export type ParteDoCte = { cnpj?: string; cpf?: string; nome: string };

export type OpcoesCte = {
  emitente: { cnpj: string; nome: string };
  remetente?: ParteDoCte | null;
  expedidor?: ParteDoCte | null;
  recebedor?: ParteDoCte | null;
  destinatario?: ParteDoCte | null;
  /** `ide/toma3/toma` (0 a 3); padrão "0". Ignorado quando há `toma4` ou `semTomador`. */
  toma?: string;
  toma4?: ParteDoCte;
  semTomador?: boolean;
  /** texto cru de `vTPrest`; null tira o elemento */
  vTPrest?: string | null;
  chavesNfe?: string[];
  observacoes?: string;
  mod?: string;
  tpCTe?: string;
  tpAmb?: string;
  cStat?: string;
  versao?: string;
  numero?: number;
  serie?: number;
  dhEmi?: string;
  /** texto das 14 posições do documento na chave (só para provar a recusa) */
  documentoNaChave?: string;
  digVal?: string;
  chCTeProtocolo?: string;
  assinar?: (xml: string) => string;
};

const NS = "http://www.portalfiscal.inf.br/cte";
const pad = (n: number | string, w: number) => String(n).padStart(w, "0");

function parte(tag: string, p: ParteDoCte | null | undefined, antes = ""): string {
  if (!p) return "";
  const doc = p.cpf ? `<CPF>${p.cpf}</CPF>` : p.cnpj ? `<CNPJ>${p.cnpj}</CNPJ>` : "";
  return `<${tag}>${antes}${doc}<xNome>${p.nome}</xNome></${tag}>`;
}

export function partesPadrao(): Required<Pick<OpcoesCte, "remetente" | "expedidor" | "recebedor" | "destinatario">> {
  return {
    remetente: { cnpj: cnpjDeTeste("10101010"), nome: "Remetente Inventado Ltda" },
    expedidor: { cnpj: cnpjDeTeste("20202020"), nome: "Expedidor Inventado Ltda" },
    recebedor: { cnpj: cnpjDeTeste("30303030"), nome: "Recebedor Inventado Ltda" },
    destinatario: { cnpj: cnpjDeTeste("40404040"), nome: "Destinatario Inventado Ltda" },
  };
}

export function montarCteXml(op: OpcoesCte): { xml: string; chave: string } {
  const mod = op.mod ?? "57";
  const serie = op.serie ?? 1;
  const numero = op.numero ?? 123;
  const dhEmi = op.dhEmi ?? "2026-11-10T10:30:00-03:00";
  const versao = op.versao ?? "4.00";
  const cCT = "87654321";
  const base43 = `35${dhEmi.slice(2, 4)}${dhEmi.slice(5, 7)}${op.documentoNaChave ?? op.emitente.cnpj}${pad(mod, 2)}${pad(serie, 3)}${pad(numero, 9)}1${cCT}`;
  const cDV = digitoDaChave(base43);
  const chave = `${base43}${cDV}`;
  const p = { ...partesPadrao(), ...op };

  const tomador = op.semTomador ? "" : op.toma4 ? parte("toma4", op.toma4, "<toma>4</toma>") : `<toma3><toma>${op.toma ?? "0"}</toma></toma3>`;
  const vTPrest = op.vTPrest === undefined ? "350.75" : op.vTPrest;
  const chaves = op.chavesNfe ?? [];

  const infCte =
    `<infCte Id="CTe${chave}" versao="${versao}">` +
    `<ide><cUF>35</cUF><cCT>${cCT}</cCT><CFOP>5353</CFOP><natOp>PRESTACAO DE TRANSPORTE</natOp><mod>${mod}</mod><serie>${serie}</serie><nCT>${numero}</nCT>` +
    `<dhEmi>${dhEmi}</dhEmi><tpEmis>1</tpEmis><cDV>${cDV}</cDV><tpAmb>${op.tpAmb ?? "1"}</tpAmb><tpCTe>${op.tpCTe ?? "0"}</tpCTe>` +
    `<xMunIni>Cidade Alfa</xMunIni><UFIni>SP</UFIni><xMunFim>Cidade Beta</xMunFim><UFFim>MG</UFFim>${tomador}</ide>` +
    (op.observacoes === undefined ? "" : `<compl><xObs>${op.observacoes}</xObs></compl>`) +
    `<emit><CNPJ>${op.emitente.cnpj}</CNPJ><IE>123456789</IE><xNome>${op.emitente.nome}</xNome>` +
    `<enderEmit><xLgr>Rua Inventada</xLgr><nro>7</nro><xBairro>Centro</xBairro><xMun>Cidade Alfa</xMun><CEP>01000000</CEP><UF>SP</UF></enderEmit></emit>` +
    parte("rem", p.remetente) +
    parte("exped", p.expedidor) +
    parte("receb", p.recebedor) +
    parte("dest", p.destinatario) +
    `<vPrest>${vTPrest === null ? "" : `<vTPrest>${vTPrest}</vTPrest>`}<vRec>350.75</vRec></vPrest>` +
    `<infCTeNorm><infDoc>${chaves.map((c) => `<infNFe><chave>${c}</chave></infNFe>`).join("")}</infDoc></infCTeNorm>` +
    `</infCte>`;

  const supl = `<infCTeSupl><qrCodCTe>https://exemplo.invalid/qr</qrCodCTe></infCTeSupl>`;
  const signature =
    `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#CTe${chave}">` +
    `<DigestValue>${DIGEST_FIXO}</DigestValue></Reference></SignedInfo><SignatureValue>AAAA</SignatureValue></Signature>`;
  const prot =
    `<protCTe versao="4.00"><infProt><tpAmb>${op.tpAmb ?? "1"}</tpAmb><chCTe>${op.chCTeProtocolo ?? chave}</chCTe>` +
    `<dhRecbto>2026-11-10T10:31:00-03:00</dhRecbto><nProt>135260000000002</nProt><digVal>${op.digVal ?? DIGEST_FIXO}</digVal>` +
    `<cStat>${op.cStat ?? "100"}</cStat></infProt></protCTe>`;

  const xml = `<?xml version="1.0" encoding="UTF-8"?><cteProc xmlns="${NS}" versao="${versao}"><CTe>${infCte}${supl}${signature}</CTe>${prot}</cteProc>`;
  return { xml: op.assinar ? op.assinar(xml) : xml, chave };
}

/** Assina o `infCte` como o CT-e manda (rsa-sha1, sha1, c14n 2001) e acerta o `digVal` do protocolo de teste. */
export function assinarCte(folha: Folha): (xml: string) => string {
  return (xml) => {
    const semAssinatura = xml.replace(/<Signature [\s\S]*?<\/Signature>/, "");
    const sx = new SignedXml({
      privateKey: folha.keyPem,
      publicCert: folha.certPem,
      signatureAlgorithm: "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
      canonicalizationAlgorithm: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
      getKeyInfoContent: SignedXml.getKeyInfoContent,
    });
    sx.addReference({
      xpath: "//*[local-name(.)='infCte']",
      transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"],
      digestAlgorithm: "http://www.w3.org/2000/09/xmldsig#sha1",
    });
    sx.computeSignature(semAssinatura, { location: { reference: "//*[local-name(.)='CTe']", action: "append" } });
    const assinado = sx.getSignedXml();
    const digest = /<DigestValue>([^<]+)<\/DigestValue>/.exec(assinado)![1];
    return assinado.replace(`<digVal>${DIGEST_FIXO}</digVal>`, `<digVal>${digest}</digVal>`);
  };
}
