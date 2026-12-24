/**
 * Ajudante de teste da NFS-e nacional (Q573 a Q579). Monta XML INVENTADO: o repositório é público,
 * então nenhum CNPJ, nome ou nota reais entram aqui. A PKI de teste é a de `_nfe-de-teste.ts`.
 */
import { SignedXml } from "xml-crypto";
import { C14N_EXC_COMENTARIOS } from "../src/lib/emporio/nfe/assinatura";
import { digitoDaChave } from "../src/lib/emporio/nfe/chave";
import { cnpjDeTeste, type Folha } from "./_nfe-de-teste";

export type OpcoesNfse = {
  emitente?: { cnpj?: string; cpf?: string; nome?: string };
  /** null = a DPS sem o grupo `toma` */
  tomador?: { cnpj?: string; cpf?: string; nome?: string } | null;
  /** `nNFSe` */
  numero?: number | string;
  serie?: string;
  /** `vServ`, texto cru ("480.00") */
  servico?: string;
  /** `vLiq`, texto cru */
  liquido?: string;
  /** `cTribNac` */
  codigo?: string;
  /** `xDescServ`, já em XML */
  descricao?: string;
  tpAmb?: string;
  ambGer?: string;
  cStat?: string;
  /** força a chave do `Id` */
  chave?: string;
  /** XML cru a mais dentro de `infNFSe` */
  extra?: string;
};

const NS = "http://www.sped.fazenda.gov.br/nfse";

export const PRESTADOR_DE_TESTE = { cnpj: cnpjDeTeste("12121212"), nome: "Prestador Inventado Ltda" };
export const TOMADOR_DE_TESTE = { cnpj: cnpjDeTeste("34343434"), nome: "Tomador Inventado Ltda" };

/** Uma chave de 50 com o dígito certo; `inscricao` com 14 e `numero` com até 13 posições. */
export function chaveNfseDeTeste(op: { inscricao: string; tipo: "1" | "2"; numero: string; ambGer?: string }): string {
  const base = `3550308${op.ambGer ?? "2"}${op.tipo}${op.inscricao}${op.numero.padStart(13, "0")}2611123456789`;
  return `${base}${digitoDaChave(base)}`;
}

const documento = (p: { cnpj?: string; cpf?: string }) => (p.cpf ? `<CPF>${p.cpf}</CPF>` : p.cnpj ? `<CNPJ>${p.cnpj}</CNPJ>` : "");

export function montarNfseXml(op: OpcoesNfse = {}): { xml: string; chave: string } {
  const emit: NonNullable<OpcoesNfse["emitente"]> = op.emitente ?? PRESTADOR_DE_TESTE;
  const emitDoc = emit.cpf || emit.cnpj ? emit : { ...emit, cnpj: PRESTADOR_DE_TESTE.cnpj };
  const toma = op.tomador === undefined ? TOMADOR_DE_TESTE : op.tomador;
  const numero = String(op.numero ?? 1234);
  const servico = op.servico ?? "480.00";
  const ambGer = op.ambGer ?? "2";
  const chave =
    op.chave ??
    chaveNfseDeTeste({ inscricao: (emitDoc.cpf ?? emitDoc.cnpj ?? "").padStart(14, "0"), tipo: emitDoc.cpf ? "1" : "2", numero, ambGer });

  const dps =
    `<DPS versao="1.01"><infDPS Id="DPS355030820000000000000000001000000000000077"><tpAmb>${op.tpAmb ?? "1"}</tpAmb>` +
    `<dhEmi>2026-11-10T10:30:00-03:00</dhEmi><verAplic>Teste_1.0</verAplic><serie>${op.serie ?? "900"}</serie><nDPS>77</nDPS>` +
    `<dCompet>2026-11-01</dCompet><tpEmit>1</tpEmit><cLocEmi>3550308</cLocEmi>` +
    `<prest>${documento(emitDoc)}</prest>` +
    (toma ? `<toma>${documento(toma)}<xNome>${toma.nome ?? TOMADOR_DE_TESTE.nome}</xNome></toma>` : "") +
    `<serv><locPrest><cLocPrestacao>3550308</cLocPrestacao></locPrest>` +
    `<cServ><cTribNac>${op.codigo ?? "140101"}</cTribNac><xDescServ>${op.descricao ?? "Manutencao inventada de sistema"}</xDescServ></cServ>` +
    `<infoCompl><xInfComp>Informacao inventada</xInfComp></infoCompl></serv>` +
    `<valores><vServPrest><vServ>${servico}</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN></tribMun></trib></valores>` +
    `</infDPS></DPS>`;

  const infNFSe =
    `<infNFSe Id="NFS${chave}"><xLocEmi>Cidade Alfa</xLocEmi><xLocPrestacao>Cidade Alfa</xLocPrestacao><nNFSe>${numero}</nNFSe>` +
    `<xTribNac>Servico inventado de manutencao</xTribNac><verAplic>Teste_1.0</verAplic><ambGer>${ambGer}</ambGer><tpEmis>1</tpEmis>` +
    `<cStat>${op.cStat ?? "100"}</cStat><dhProc>2026-11-10T10:31:00-03:00</dhProc><nDFSe>5550001</nDFSe>` +
    `<emit>${documento(emitDoc)}<xNome>${emit.nome ?? PRESTADOR_DE_TESTE.nome}</xNome>` +
    `<enderNac><xLgr>Rua Inventada</xLgr><nro>7</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF><CEP>01000000</CEP></enderNac></emit>` +
    `<valores><vBC>${servico}</vBC><pAliqAplic>2.00</pAliqAplic><vISSQN>9.60</vISSQN><vLiq>${op.liquido ?? servico}</vLiq></valores>` +
    `${op.extra ?? ""}${dps}</infNFSe>`;

  return { xml: `<?xml version="1.0" encoding="UTF-8"?><NFSe versao="1.01" xmlns="${NS}">${infNFSe}</NFSe>`, chave };
}

/** Assina o `elemento` (nome local) e põe a `Signature` no fim do `pai`, com a canonicalização pedida nos dois lugares. */
export function assinarElemento(
  folha: Folha,
  op: { elemento: string; pai: string; canonicalizacao: string; /** só o `Transform`; padrão: a mesma */ transform?: string },
): (xml: string) => string {
  return (xml) => {
    const sx = new SignedXml({
      privateKey: folha.keyPem,
      publicCert: folha.certPem,
      signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
      canonicalizationAlgorithm: op.canonicalizacao as never,
      getKeyInfoContent: SignedXml.getKeyInfoContent,
    });
    sx.addReference({
      xpath: `//*[local-name(.)='${op.elemento}']`,
      transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", op.transform ?? op.canonicalizacao],
      digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    });
    sx.computeSignature(xml, { location: { reference: `//*[local-name(.)='${op.pai}']`, action: "append" } });
    return sx.getSignedXml();
  };
}

/** Assina o infNFSe como o sistema nacional: rsa-sha256 e C14N_EXC_COMENTARIOS por padrão. */
export function assinarNfse(folha: Folha, opcoes: { canonicalizacao?: string } = {}): (xml: string) => string {
  return assinarElemento(folha, { elemento: "infNFSe", pai: "NFSe", canonicalizacao: opcoes.canonicalizacao ?? C14N_EXC_COMENTARIOS });
}
