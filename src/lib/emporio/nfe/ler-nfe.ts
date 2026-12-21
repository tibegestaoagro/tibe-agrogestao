import { DOMParser } from "@xmldom/xmldom";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { cnpjValido, cpfValido, normalizarCnpj } from "@/lib/contatos/cadastro";
import { conferirAssinatura } from "./assinatura";
import { carregarPacoteIcp, conferirCertificado } from "./certificado";
import { chaveValida, partesDaChave } from "./chave";

/**
 * Leitor da NF-e 4.00 recebida (sem banco, sem rede): forma do arquivo, estrutura,
 * assinatura XMLDSig, protocolo, chave de acesso, valores e o certificado de quem
 * assinou. `lerNfe` é a função de ponta.
 */

export const NS_NFE = "http://www.portalfiscal.inf.br/nfe";
export const NS_DSIG = "http://www.w3.org/2000/09/xmldsig#";

export type ItemLido = {
  numero: number;
  codigo: string;
  descricao: string;
  ean: string | null;
  ncm: string | null;
  cfop: string;
  unidade: string;
  quantidade: string;
  valor_unitario: string;
  valor: number;
  frete: number;
  seguro: number;
  desconto: number;
  outras: number;
  ipi: number;
  icms_st: number;
  /** `prod/indTot`: false quando o valor do item não compõe o total da nota (bonificação fora do vNF) */
  em_total: boolean;
};

/** Quem paga o frete (`transp/modFrete`). Declarado aqui porque o leitor é puro: espelha o enum do banco. */
export type FretePorConta =
  | "emitente"
  | "destinatario"
  | "terceiros"
  | "proprio_emitente"
  | "proprio_destinatario"
  | "sem_frete";

export type TransportadoraLida = {
  nome: string | null;
  documento: string | null;
  frete: FretePorConta | null;
};

export type NfeLida = {
  /** `ide/natOp`, até 60 caracteres */
  natureza_operacao: string | null;
  transportadora: TransportadoraLida;
  /** `infAdic/infAdFisco` e `infAdic/infCpl`, nessa ordem, unidos por quebra de linha, até 5000 */
  informacoes_complementares: string | null;
  chave: string;
  numero: number;
  serie: number;
  emitida_em: Date;
  autorizada_em: Date | null;
  protocolo: string;
  digest: string;
  emitente: {
    /** CNPJ (14 caracteres) ou CPF (11 dígitos), conforme `tipo` */
    documento: string;
    tipo: "cnpj" | "cpf";
    nome: string;
    ie: string | null;
    endereco: {
      logradouro: string | null;
      numero: string | null;
      complemento: string | null;
      bairro: string | null;
      cidade: string | null;
      uf: string | null;
      cep: string | null;
    };
  };
  destinatario_cnpj: string;
  totais: {
    produtos: number;
    frete: number;
    seguro: number;
    desconto: number;
    outras: number;
    ipi: number;
    icms_st: number;
    nota: number;
  };
  itens: ItemLido[];
  duplicatas: { numero: string; vencimento: string; valor: number }[];
};

const MAX_BYTES = 1_048_576;

// ---------------------------------------------------------------------------
// Forma do arquivo
// ---------------------------------------------------------------------------

export function conferirForma(input: { file_name: string; content: string }): ActionResult<string> {
  const nome = typeof input.file_name === "string" ? input.file_name.trim() : "";
  if (!nome || nome.length > 200 || !/\.xml$/i.test(nome)) {
    return fail("NFE_NAO_XML", "Envie um arquivo .xml.", 422, "file_name");
  }
  const texto = typeof input.content === "string" ? input.content : "";
  if (Buffer.byteLength(texto, "utf8") > MAX_BYTES) {
    return fail("FILE_TOO_LARGE", "O arquivo passa de 1 MB. Uma NF-e tem bem menos que isso.", 422, "file");
  }
  const semBom = texto.replace(/^\uFEFF/, "");
  if (/<!DOCTYPE|<!ENTITY/i.test(semBom)) {
    return fail(
      "NFE_DTD",
      "Este arquivo tem uma declaração que o Tibé não aceita (DOCTYPE ou ENTITY). Envie o XML da nota como veio do fornecedor.",
      422,
      "file",
    );
  }
  return ok(semBom);
}

// ---------------------------------------------------------------------------
// Estrutura
// ---------------------------------------------------------------------------

const ilegivel = () => fail("NFE_ILEGIVEL", "Não foi possível ler este arquivo como XML.", 422, "file");
const semProtocolo = () =>
  fail("NFE_SEM_PROTOCOLO", "Este arquivo não é o XML de uma NF-e autorizada: falta o protocolo da Receita.", 422, "file");

const semAssinatura = () =>
  fail(
    "NFE_SEM_ASSINATURA",
    "Este arquivo não é o XML original do fornecedor: falta a assinatura da nota, o que acontece quando o XML é remontado por um site de consulta. Peça ao fornecedor o arquivo XML que ele enviou.",
    422,
    "file",
    { pode_aceitar: true },
  );

export type Estrutura = { doc: Document; infNFe: Element; signature: Element; protNFe: Element };
export type EstruturaBase = { doc: Document; infNFe: Element; protNFe: Element; signatures: Element[] };

/**
 * Forma e raiz (e o protNFe) sem exigir a assinatura. `signatures` leva só as filhas diretas de NFe
 * (a Sefaz também assina o protNFe, e essa fica de fora). Quem decide o que fazer com 0 ou 2 é o chamador.
 */
export function lerEstruturaBase(xml: string): ActionResult<EstruturaBase> {
  let doc: Document;
  let erro = false;
  try {
    const parser = new DOMParser({
      errorHandler: {
        // o xmldom aceita tag mal fechada como simples aviso: XML bem formado não gera nenhum
        warning: () => {
          erro = true;
        },
        error: () => {
          erro = true;
        },
        fatalError: () => {
          erro = true;
        },
      },
    });
    doc = parser.parseFromString(xml, "text/xml") as unknown as Document;
  } catch {
    return ilegivel();
  }
  const raiz = doc?.documentElement;
  if (erro || !raiz) return ilegivel();

  if (raiz.localName !== "nfeProc" || raiz.namespaceURI !== NS_NFE) return semProtocolo();

  const nfes = Array.from(doc.getElementsByTagNameNS(NS_NFE, "NFe"));
  const infs = Array.from(doc.getElementsByTagNameNS(NS_NFE, "infNFe"));
  const prots = Array.from(doc.getElementsByTagNameNS(NS_NFE, "protNFe"));
  if (nfes.length !== 1 || infs.length !== 1 || prots.length !== 1) return semProtocolo();

  const [nfe] = nfes;
  // Só a assinatura filha direta de NFe conta: a Sefaz também assina o protNFe, e essa fica de fora.
  const signatures = Array.from(doc.getElementsByTagNameNS(NS_DSIG, "Signature")).filter((s) => s.parentNode === nfe);
  const [infNFe] = infs;
  const [protNFe] = prots;
  if (nfe.parentNode !== raiz || protNFe.parentNode !== raiz) return semProtocolo();
  if (infNFe.parentNode !== nfe) return semProtocolo();

  return ok({ doc, infNFe, protNFe, signatures });
}

export function lerEstrutura(xml: string): ActionResult<Estrutura> {
  const base = lerEstruturaBase(xml);
  if (!base.ok) return base;
  const { doc, infNFe, protNFe, signatures } = base.data;
  // Sem assinatura: só quando o resto está em ordem (protocolo incluído). Mais de uma segue sendo forma inválida.
  if (signatures.length === 0) return semAssinatura();
  if (signatures.length > 1) return semProtocolo();
  return ok({ doc, infNFe, signature: signatures[0], protNFe });
}

// ---------------------------------------------------------------------------
// Leitura de elementos
// ---------------------------------------------------------------------------

function filhos(el: Element | null, nome: string): Element[] {
  const out: Element[] = [];
  if (!el) return out;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).localName === nome && (n as Element).namespaceURI === NS_NFE) {
      out.push(n as Element);
    }
  }
  return out;
}

function filho(el: Element | null | undefined, ...caminho: string[]): Element | null {
  let atual: Element | null | undefined = el;
  for (const nome of caminho) {
    if (!atual) return null;
    atual = filhos(atual, nome)[0] ?? null;
  }
  return atual ?? null;
}

function texto(el: Element | null | undefined, ...caminho: string[]): string | null {
  const alvo = filho(el, ...caminho);
  if (!alvo) return null;
  const t = (alvo.textContent ?? "").trim();
  return t === "" ? null : t;
}

const REGEX_DINHEIRO = /^\d{1,13}(\.\d{1,2})?$/;
const REGEX_QTD = /^\d{1,11}(\.\d{1,4})?$/;
const REGEX_UNIT = /^\d{1,11}(\.\d{1,10})?$/;

function centavos(valor: string): number {
  const [int, dec = ""] = valor.split(".");
  return Number(int) * 100 + Number(dec.padEnd(2, "0"));
}

class ValorInvalido extends Error {
  constructor(public tag: string, public item?: number) {
    super(tag);
  }
}

function dinheiro(el: Element | null, tag: string, obrigatorio: boolean, item?: number): number {
  const t = texto(el, tag);
  if (t === null) {
    if (obrigatorio) throw new ValorInvalido(tag, item);
    return 0;
  }
  if (!REGEX_DINHEIRO.test(t)) throw new ValorInvalido(tag, item);
  return centavos(t);
}

function exigir(el: Element | null, tag: string, item?: number, ...caminho: string[]): string {
  const t = texto(el, ...caminho, tag);
  if (t === null) throw new ValorInvalido(tag, item);
  return t;
}

function dataValida(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function dataHora(s: string, tag: string): Date {
  const m = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(s);
  if (!m || !dataValida(m[1])) throw new ValorInvalido(tag);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new ValorInvalido(tag);
  return d;
}

const ou = (t: string | null, max: number): string | null => (t === null ? null : t.slice(0, max));

const FRETE_POR_CODIGO: Record<string, FretePorConta> = {
  "0": "emitente",
  "1": "destinatario",
  "2": "terceiros",
  "3": "proprio_emitente",
  "4": "proprio_destinatario",
  "9": "sem_frete",
};

/** Transportadora e informações complementares (Q519): nada aqui recusa a nota, o que não serve vira null. */
function lerTransporte(infNFe: Element): { transportadora: TransportadoraLida; informacoes_complementares: string | null } {
  const transp = filho(infNFe, "transp");
  const transporta = filho(transp, "transporta");
  const codigo = texto(transp, "modFrete");
  const cnpjT = texto(transporta, "CNPJ");
  const cpfT = texto(transporta, "CPF");
  let documento: string | null = null;
  if (cnpjT !== null && cpfT === null) {
    const d = normalizarCnpj(cnpjT);
    documento = cnpjValido(d) ? d : null;
  } else if (cpfT !== null && cnpjT === null) {
    const d = cpfT.replace(/\D/g, "");
    documento = cpfValido(d) ? d : null;
  }
  const infAdic = filho(infNFe, "infAdic");
  const partes = [texto(infAdic, "infAdFisco"), texto(infAdic, "infCpl")].filter((t): t is string => t !== null);
  return {
    transportadora: {
      nome: ou(texto(transporta, "xNome"), 60),
      documento,
      frete: codigo === null ? null : (FRETE_POR_CODIGO[codigo] ?? null),
    },
    informacoes_complementares: partes.length === 0 ? null : partes.join("\n").slice(0, 5000),
  };
}

// ---------------------------------------------------------------------------
// Extração
// ---------------------------------------------------------------------------

/**
 * `digestDaAssinatura` nulo é o modo sem assinatura: `Id` e `nItem` podem vir como elemento e o `digVal`
 * não é comparado. Todo o resto (chave, protocolo, status, ambiente, modelo) segue exigido.
 */
export function extrairNfe(infNFe: Element, protNFe: Element, digestDaAssinatura: string | null): ActionResult<NfeLida> {
  const valorRuim = (e: ValorInvalido) =>
    fail(
      "NFE_VALOR",
      `A nota tem um valor que o Tibé não consegue ler (${e.tag}${e.item !== undefined ? `, item ${e.item}` : ""}).`,
      422,
      "file",
    );
  try {
    return extrair(infNFe, protNFe, digestDaAssinatura);
  } catch (e) {
    if (e instanceof ValorInvalido) return valorRuim(e);
    throw e;
  }
}

function extrair(infNFe: Element, protNFe: Element, digestDaAssinatura: string | null): ActionResult<NfeLida> {
  const semAssinar = digestDaAssinatura === null;
  const ide = filho(infNFe, "ide");
  const emit = filho(infNFe, "emit");
  const infProt = filho(protNFe, "infProt");
  if (!ide || !emit || !infProt) throw new ValorInvalido(!ide ? "ide" : !emit ? "emit" : "infProt");

  const mod = exigir(ide, "mod");
  if (mod !== "55") return fail("NFE_MODELO", "Este arquivo não é uma NF-e modelo 55.", 422, "file");

  if (exigir(ide, "tpAmb") !== "1") {
    return fail("NFE_HOMOLOGACAO", "Esta nota é de homologação (teste da Receita) e não vale.", 422, "file");
  }

  const cnpjBruto = texto(emit, "CNPJ");
  const cpfBruto = texto(emit, "CPF");
  if (cnpjBruto === null && cpfBruto === null) throw new ValorInvalido("emit/CNPJ");
  if (cnpjBruto !== null && cpfBruto !== null) throw new ValorInvalido("emit/CNPJ");

  const cStat = exigir(infProt, "cStat");
  if (cStat !== "100" && cStat !== "150") {
    return fail("NFE_NAO_AUTORIZADA", "Esta nota não tem a autorização da Receita.", 422, "file");
  }

  const idAtributo = infNFe.getAttribute("Id") ?? "";
  const id = idAtributo !== "" || !semAssinar ? idAtributo : (texto(infNFe, "Id") ?? "");
  const erroChave = () => fail("NFE_CHAVE", "A chave de acesso da nota não confere com os dados dela.", 422, "file");
  // Sem o prefixo "NFe" o Id nem é uma chave: é problema da chave, não do protocolo.
  if (!id.startsWith("NFe")) return erroChave();
  const chave = id.slice(3);

  const outraProtocolo = () => fail("NFE_PROTOCOLO_OUTRA", "O protocolo da Receita neste arquivo não é desta nota.", 422, "file");
  const digVal = texto(infProt, "digVal");
  if (texto(infProt, "chNFe") !== chave) return outraProtocolo();
  if (!semAssinar && (digVal === null || digVal !== digestDaAssinatura.trim())) return outraProtocolo();

  if (!chaveValida(chave)) return erroChave();

  const dhEmiTxt = exigir(ide, "dhEmi");
  const emitida_em = dataHora(dhEmiTxt, "dhEmi");
  const nNF = exigir(ide, "nNF");
  const serieTxt = exigir(ide, "serie");
  if (!/^\d{1,9}$/.test(nNF)) throw new ValorInvalido("nNF");
  if (!/^\d{1,3}$/.test(serieTxt)) throw new ValorInvalido("serie");

  const p = partesDaChave(chave);
  // Emitente CPF: a chave leva o CPF nas posições do CNPJ, completado com zeros à esquerda.
  const documento = cnpjBruto !== null ? normalizarCnpj(cnpjBruto) : (cpfBruto as string).replace(/\D/g, "");
  // Nota avulsa (séries 890 a 899, emitida pelo fisco, com o grupo <avulsa>): a chave leva o
  // CNPJ do órgão que emitiu (avulsa/CNPJ), e não o do emitente. Vale nos dois modos.
  const serieNum = Number(serieTxt);
  const avulsaCnpj = texto(filho(infNFe, "avulsa"), "CNPJ");
  const documentoDaChave =
    serieNum >= 890 && serieNum <= 899 && avulsaCnpj !== null
      ? normalizarCnpj(avulsaCnpj)
      : cnpjBruto !== null
        ? documento
        : documento.padStart(14, "0");
  const confere =
    p.cUF === exigir(ide, "cUF") &&
    p.aamm === `${dhEmiTxt.slice(2, 4)}${dhEmiTxt.slice(5, 7)}` &&
    p.cnpj === documentoDaChave &&
    p.modelo === mod &&
    Number(p.serie) === Number(serieTxt) &&
    Number(p.numero) === Number(nNF) &&
    p.tpEmis === exigir(ide, "tpEmis") &&
    p.cNF === exigir(ide, "cNF") &&
    p.cDV === exigir(ide, "cDV");
  if (!confere) return erroChave();

  if (cnpjBruto !== null ? !cnpjValido(documento) : !cpfValido(documento)) throw new ValorInvalido(cnpjBruto !== null ? "emit/CNPJ" : "emit/CPF");

  const nome = exigir(emit, "xNome").slice(0, 60);
  const ender = filho(emit, "enderEmit");
  const destCnpj = texto(filho(infNFe, "dest"), "CNPJ");
  if (destCnpj === null) throw new ValorInvalido("dest/CNPJ");
  const destinatario_cnpj = normalizarCnpj(destCnpj);
  if (!cnpjValido(destinatario_cnpj)) throw new ValorInvalido("dest/CNPJ");

  const dhRecbto = texto(infProt, "dhRecbto");
  const autorizada_em = dhRecbto === null ? null : dataHora(dhRecbto, "dhRecbto");
  const protocolo = exigir(infProt, "nProt");

  // Itens
  const itens: ItemLido[] = filhos(infNFe, "det").map((det) => {
    const numAtributo = det.getAttribute("nItem") ?? "";
    const numTxt = numAtributo !== "" || !semAssinar ? numAtributo : (texto(det, "nItem") ?? "");
    if (!/^\d{1,3}$/.test(numTxt) || Number(numTxt) < 1) throw new ValorInvalido("nItem");
    const n = Number(numTxt);
    const prod = filho(det, "prod");
    if (!prod) throw new ValorInvalido("prod", n);
    const quantidade = exigir(prod, "qCom", n);
    if (!REGEX_QTD.test(quantidade)) throw new ValorInvalido("qCom", n);
    const valor_unitario = exigir(prod, "vUnCom", n);
    if (!REGEX_UNIT.test(valor_unitario)) throw new ValorInvalido("vUnCom", n);
    const indTot = texto(prod, "indTot");
    if (indTot !== null && indTot !== "0" && indTot !== "1") throw new ValorInvalido("indTot", n);
    const emTotal = indTot !== "0";
    const ean = texto(prod, "cEAN");
    const icms = filho(det, "imposto", "ICMS");
    const icmsFilho = icms ? Array.from(icms.childNodes).find((c) => c.nodeType === 1) : undefined;
    return {
      numero: n,
      codigo: exigir(prod, "cProd", n).slice(0, 60),
      descricao: exigir(prod, "xProd", n).slice(0, 120),
      ean: ean === null || /^SEM GTIN$/i.test(ean) ? null : ean,
      ncm: texto(prod, "NCM"),
      cfop: exigir(prod, "CFOP", n),
      unidade: exigir(prod, "uCom", n).slice(0, 6),
      quantidade,
      valor_unitario,
      valor: dinheiro(prod, "vProd", true, n),
      frete: dinheiro(prod, "vFrete", false, n),
      seguro: dinheiro(prod, "vSeg", false, n),
      desconto: dinheiro(prod, "vDesc", false, n),
      outras: dinheiro(prod, "vOutro", false, n),
      ipi: dinheiro(filho(det, "imposto", "IPI", "IPITrib"), "vIPI", false, n),
      icms_st: dinheiro((icmsFilho as Element | undefined) ?? null, "vICMSST", false, n),
      em_total: emTotal,
    };
  });
  if (itens.length === 0) throw new ValorInvalido("det");

  // Totais
  const tot = filho(infNFe, "total", "ICMSTot");
  if (!tot) throw new ValorInvalido("ICMSTot");
  const totais = {
    produtos: dinheiro(tot, "vProd", true),
    frete: dinheiro(tot, "vFrete", false),
    seguro: dinheiro(tot, "vSeg", false),
    desconto: dinheiro(tot, "vDesc", false),
    outras: dinheiro(tot, "vOutro", false),
    ipi: dinheiro(tot, "vIPI", false),
    icms_st: dinheiro(tot, "vST", false),
    nota: dinheiro(tot, "vNF", true),
  };

  // Duplicatas
  const duplicatas = filhos(filho(infNFe, "cobr"), "dup").map((dup) => {
    const vencimento = exigir(dup, "dVenc");
    if (!dataValida(vencimento)) throw new ValorInvalido("dVenc");
    return {
      numero: exigir(dup, "nDup").slice(0, 60),
      vencimento,
      valor: dinheiro(dup, "vDup", true),
    };
  });

  return ok({
    natureza_operacao: ou(texto(ide, "natOp"), 60),
    ...lerTransporte(infNFe),
    chave,
    numero: Number(nNF),
    serie: Number(serieTxt),
    emitida_em,
    autorizada_em,
    protocolo,
    digest: digVal ?? "",
    emitente: {
      documento,
      tipo: cnpjBruto !== null ? "cnpj" : "cpf",
      nome,
      ie: texto(emit, "IE"),
      endereco: {
        logradouro: ou(texto(ender, "xLgr"), 60),
        numero: ou(texto(ender, "nro"), 60),
        complemento: ou(texto(ender, "xCpl"), 60),
        bairro: ou(texto(ender, "xBairro"), 60),
        cidade: ou(texto(ender, "xMun"), 60),
        uf: ou(texto(ender, "UF"), 2),
        cep: ou(texto(ender, "CEP"), 8),
      },
    },
    destinatario_cnpj,
    totais,
    itens,
    duplicatas,
  });
}

// ---------------------------------------------------------------------------
// Função de ponta
// ---------------------------------------------------------------------------

export type NfeAssinada = NfeLida & {
  /** nulo quando a nota veio sem assinatura */
  certificado_emissor: string | null;
  /** false quando a cadeia não fecha na ICP-Brasil e o aceite foi dado, e sempre false sem assinatura */
  assinatura_oficial: boolean;
  origem: "xml_assinado" | "xml_sem_assinatura";
};

/** Caminho do XML remontado (sem `Signature`): só com o aceite explícito, e o protocolo continua exigido. */
function lerSemAssinatura(xml: string): ActionResult<NfeAssinada> {
  const base = lerEstruturaBase(xml);
  if (!base.ok) return base;
  const { infNFe, protNFe, signatures } = base.data;
  if (signatures.length > 0) return semProtocolo();
  const nota = extrairNfe(infNFe, protNFe, null);
  if (!nota.ok) return nota;
  return ok({ ...nota.data, certificado_emissor: null, assinatura_oficial: false, origem: "xml_sem_assinatura" });
}

export function lerNfe(
  input: { file_name: string; content: string },
  opcoes: { aceitarAssinaturaNaoOficial?: boolean; aceitarSemAssinatura?: boolean } = {},
): ActionResult<NfeAssinada> {
  const forma = conferirForma(input);
  if (!forma.ok) return forma;
  const est = lerEstrutura(forma.data);
  if (!est.ok) {
    if (est.code === "NFE_SEM_ASSINATURA" && opcoes.aceitarSemAssinatura === true) return lerSemAssinatura(forma.data);
    return est;
  }
  const { infNFe, signature, protNFe } = est.data;

  const ass = conferirAssinatura(forma.data, signature, infNFe.getAttribute("Id") ?? "");
  if (!ass.ok) return ass;

  // Os dados saem do trecho assinado, nunca do documento de fora (signature wrapping).
  let assinado: Element | null = null;
  try {
    assinado = new DOMParser().parseFromString(ass.data.assinado, "text/xml").documentElement as unknown as Element | null;
  } catch {
    assinado = null;
  }
  if (!assinado || assinado.localName !== "infNFe" || assinado.namespaceURI !== NS_NFE) {
    return fail("NFE_ASSINATURA", "A assinatura da nota não confere: o arquivo foi alterado depois de emitido.", 422, "file");
  }

  const nota = extrairNfe(assinado, protNFe, ass.data.digest);
  if (!nota.ok) return nota;

  const cert = conferirCertificado(
    ass.data.certPem,
    nota.data.emitida_em,
    nota.data.emitente.documento,
    carregarPacoteIcp(),
    opcoes.aceitarAssinaturaNaoOficial === true,
  );
  if (!cert.ok) return cert;
  return ok({
    ...nota.data,
    certificado_emissor: cert.data.emissor,
    assinatura_oficial: cert.data.oficial,
    origem: "xml_assinado",
  });
}
