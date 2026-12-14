/**
 * Ajudante de teste da NF-e recebida (Onda B1). Monta XML INVENTADO: o repositório é
 * público, então nenhum CNPJ, nome ou nota reais entram aqui. A assinatura verdadeira
 * vem do parâmetro `assinar` (a Tarefa 3 fornece); sem ele, o XML leva um `Signature`
 * de forma válida com `DigestValue` fixo, só para as travas do leitor.
 */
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
  /** devolve o XML final (a Task 3 assina aqui) */
  assinar?: (xml: string) => string;
  /** sobrescritas para provar recusas */
  digVal?: string;
  chNFeProtocolo?: string;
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
  const base43 = `35${dhEmi.slice(2, 4)}${dhEmi.slice(5, 7)}${cnpjEmit || "00000000000000"}${pad(mod, 2)}${pad(serie, 3)}${pad(numero, 9)}${tpEmis}${cNF}`;
  const cDV = digitoDaChave(base43);
  const chave = `${base43}${cDV}`;

  const soma = (k: keyof ItemDeTeste) => op.itens.reduce((a, i) => a + ((i[k] as number | undefined) ?? 0), 0);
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
        `${optc("vFrete", it.frete)}${optc("vSeg", it.seguro)}${optc("vDesc", it.desconto)}${optc("vOutro", it.outras)}` +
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

  const emitDoc = op.emitente.cpf ? `<CPF>${op.emitente.cpf}</CPF>` : `<CNPJ>${cnpjEmit}</CNPJ>`;

  const infNFe =
    `<infNFe Id="NFe${chave}" versao="4.00">` +
    `<ide><cUF>35</cUF><cNF>${cNF}</cNF><mod>${mod}</mod><serie>${serie}</serie><nNF>${numero}</nNF><dhEmi>${dhEmi}</dhEmi>` +
    `<tpEmis>${tpEmis}</tpEmis><cDV>${cDV}</cDV><tpAmb>${op.tpAmb ?? "1"}</tpAmb></ide>` +
    `<emit>${emitDoc}<xNome>${op.emitente.nome}</xNome>` +
    `<enderEmit>${opt("xLgr", e.logradouro)}${opt("nro", e.numero)}${opt("xCpl", e.complemento)}${opt("xBairro", e.bairro)}${opt("xMun", e.cidade)}${opt("UF", e.uf)}${opt("CEP", e.cep)}</enderEmit>` +
    `${opt("IE", op.emitente.ie)}</emit>` +
    `<dest><CNPJ>${op.destinatario.cnpj}</CNPJ><xNome>Destinatario de teste</xNome></dest>` +
    `${dets}` +
    `<total><ICMSTot><vProd>${din(produtos)}</vProd><vFrete>${din(frete)}</vFrete><vSeg>${din(seguro)}</vSeg><vDesc>${din(desconto)}</vDesc>` +
    `<vOutro>${din(outras)}</vOutro><vIPI>${din(ipi)}</vIPI><vST>${din(st)}</vST><vNF>${din(nota)}</vNF></ICMSTot></total>` +
    `${cobr}</infNFe>`;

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
