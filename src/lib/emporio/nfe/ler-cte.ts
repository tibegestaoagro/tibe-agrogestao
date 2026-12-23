import { DOMParser } from "@xmldom/xmldom";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { cnpjValido, cpfValido, normalizarCnpj } from "@/lib/contatos/cadastro";
import { conferirAssinatura } from "./assinatura";
import { carregarPacoteIcp, conferirCertificado } from "./certificado";
import { chaveValida, partesDaChave } from "./chave";
import { NS_DSIG, conferirForma, type NfeLida } from "./ler-nfe";

/**
 * Leitor do CT-e 4.00 modelo 57 (Q549), irmão do `lerNfe`: sem banco, sem rede, mesmas
 * conferências (forma, estrutura, assinatura XMLDSig, protocolo, chave, certificado).
 * Diferença deliberada: XML sem assinatura é recusado sem oferecer aceite.
 */

export const NS_CTE = "http://www.portalfiscal.inf.br/cte";

export type PapelDoTomador = "remetente" | "expedidor" | "recebedor" | "destinatario" | "outro";

export type CteLido = {
  chave: string;
  numero: number;
  serie: number;
  emitida_em: Date;
  autorizada_em: Date | null;
  protocolo: string;
  digest: string;
  natureza_operacao: string | null;
  cfop: string;
  /** a transportadora */
  emitente: NfeLida["emitente"];
  /** quem paga o frete */
  tomador: { documento: string; tipo: "cnpj" | "cpf"; nome: string | null; papel: PapelDoTomador };
  remetente_nome: string | null;
  destinatario_nome: string | null;
  /** "Cidade/UF" */
  municipio_origem: string | null;
  municipio_destino: string | null;
  /** `vPrest/vTPrest`, em CENTAVOS inteiros, a mesma unidade dos valores de `NfeLida` */
  valor_total: number;
  chaves_nfe: string[];
  observacoes: string | null;
};

export type CteAssinado = CteLido & {
  certificado_emissor: string;
  /** false quando a cadeia não fecha na ICP-Brasil e o aceite foi dado */
  assinatura_oficial: boolean;
  origem: "xml_assinado";
};

// ---------------------------------------------------------------------------
// Qual leitor chamar
// ---------------------------------------------------------------------------

const RAIZES_CTE = new Set(["cteProc", "cteOSProc", "cteSimpProc", "CTe", "CTeOS", "CTeSimp"]);

/** Pula o que vem antes da raiz (declaração, comentário, DOCTYPE) sem regex com volta atrás. */
function abreRaiz(xml: string): string | null {
  let pos = 0;
  for (;;) {
    pos = xml.indexOf("<", pos);
    if (pos < 0) return null;
    let fecho: string;
    if (xml.startsWith("<?", pos)) fecho = "?>";
    else if (xml.startsWith("<!--", pos)) fecho = "-->";
    else if (xml.startsWith("<!", pos)) {
      // DOCTYPE com subconjunto interno tem ">" no meio: quem o recusa é o leitor, aqui só se passa por cima.
      const maior = xml.indexOf(">", pos);
      const colchete = xml.indexOf("[", pos);
      fecho = colchete >= 0 && colchete < maior ? "]>" : ">";
    } else {
      const fim = xml.indexOf(">", pos);
      return fim < 0 ? null : xml.slice(pos + 1, fim);
    }
    const fim = xml.indexOf(fecho, pos + 2);
    if (fim < 0) return null;
    pos = fim + fecho.length;
  }
}

/** true quando a raiz do XML é do CT-e: quem importa decide por ela qual leitor chamar. Nunca lança. */
export function pareceCte(xml: string): boolean {
  if (typeof xml !== "string") return false;
  const raiz = abreRaiz(xml);
  if (raiz === null) return false;
  const nome = raiz.split(/[\s/]/, 1)[0];
  const local = nome.slice(nome.indexOf(":") + 1);
  return RAIZES_CTE.has(local) || raiz.includes(`"${NS_CTE}"`) || raiz.includes(`'${NS_CTE}'`);
}

// ---------------------------------------------------------------------------
// Recusas
// ---------------------------------------------------------------------------

const recusar = (code: string, mensagem: string) => fail(code, mensagem, 422, "file");

const ilegivel = () => recusar("CTE_ILEGIVEL", "Não foi possível ler este arquivo como XML.");
const semProtocolo = () =>
  recusar("CTE_SEM_PROTOCOLO", "Este arquivo não é o XML de um CT-e autorizado: falta o protocolo da Receita.");
const ctOs = () =>
  recusar("CTE_OS", "Este arquivo é um CT-e OS (outros serviços), que o Tibé ainda não importa. Lance o valor como despesa.");
const versao = () => recusar("CTE_VERSAO", "Este CT-e não é da versão 4.00, a única que o Tibé lê.");
const semTomador = () =>
  recusar("CTE_SEM_TOMADOR", "Este CT-e não diz quem paga o frete (o tomador do serviço) com um CNPJ ou CPF válido.");

const TIPOS_RECUSADOS: Record<string, string> = {
  "1": "complementar",
  "2": "de anulação",
  "3": "de substituição",
  "5": "simplificado",
  "6": "de substituição simplificado",
};
const tipoRecusado = (nome: string | undefined) =>
  recusar(
    "CTE_TIPO",
    `Este CT-e é ${nome ?? "de um tipo diferente do normal"}. O Tibé importa apenas o CT-e normal.`,
  );

/** As funções compartilhadas com a NF-e falam em "nota": na borda do CT-e a frase é trocada, o código fica. */
function traduzir<T>(r: ActionResult<T>): ActionResult<T> {
  if (r.ok) return r;
  const mensagens: Record<string, string> = {
    FILE_TOO_LARGE: "O arquivo passa de 1 MB. Um CT-e tem bem menos que isso.",
    NFE_DTD:
      "Este arquivo tem uma declaração que o Tibé não aceita (DOCTYPE ou ENTITY). Envie o XML do CT-e como veio da transportadora.",
    NFE_ASSINATURA: "A assinatura do CT-e não confere: o arquivo foi alterado depois de emitido.",
    NFE_CERTIFICADO: "Não foi possível confirmar o certificado de quem emitiu este CT-e. Avise o suporte.",
    NFE_ASSINATURA_NAO_OFICIAL: `Este XML não traz a assinatura original da transportadora: foi assinado por ${String(r.details?.emissor ?? "outro emissor")}, que não é da ICP-Brasil. Peça o XML à transportadora.`,
    NFE_CERTIFICADO_VENCIDO: "O certificado que assinou este CT-e não valia na data da emissão.",
    NFE_CERTIFICADO_OUTRO: "Este CT-e foi assinado com o certificado de outra empresa, não da transportadora.",
  };
  return { ...r, message: mensagens[r.code] ?? r.message };
}

// ---------------------------------------------------------------------------
// Estrutura
// ---------------------------------------------------------------------------

type Estrutura = { infCte: Element; signature: Element; protCTe: Element };

function lerEstruturaCte(xml: string): ActionResult<Estrutura> {
  let doc: Document;
  let erro = false;
  const marcar = () => {
    erro = true;
  };
  try {
    const parser = new DOMParser({ errorHandler: { warning: marcar, error: marcar, fatalError: marcar } });
    doc = parser.parseFromString(xml, "text/xml") as unknown as Document;
  } catch {
    return ilegivel();
  }
  const raiz = doc?.documentElement;
  if (erro || !raiz) return ilegivel();

  if (raiz.namespaceURI !== NS_CTE) return semProtocolo();
  // O CT-e OS e o simplificado têm raiz e elementos próprios: sem isto a recusa diria "falta o protocolo".
  if (raiz.localName === "cteOSProc" || raiz.localName === "CTeOS") return ctOs();
  if (raiz.localName === "cteSimpProc" || raiz.localName === "CTeSimp") return tipoRecusado("simplificado");
  if (raiz.localName !== "cteProc") return semProtocolo();
  if (raiz.getAttribute("versao") !== "4.00") return versao();

  const ctes = Array.from(doc.getElementsByTagNameNS(NS_CTE, "CTe"));
  const infs = Array.from(doc.getElementsByTagNameNS(NS_CTE, "infCte"));
  const prots = Array.from(doc.getElementsByTagNameNS(NS_CTE, "protCTe"));
  if (ctes.length !== 1 || infs.length !== 1 || prots.length !== 1) return semProtocolo();
  const [cte] = ctes;
  const [infCte] = infs;
  const [protCTe] = prots;
  if (cte.parentNode !== raiz || protCTe.parentNode !== raiz || infCte.parentNode !== cte) return semProtocolo();

  // Só a assinatura filha direta de CTe conta.
  const signatures = Array.from(doc.getElementsByTagNameNS(NS_DSIG, "Signature")).filter((s) => s.parentNode === cte);
  if (signatures.length === 0) {
    return recusar(
      "CTE_SEM_ASSINATURA",
      "Este arquivo não é o XML original da transportadora: falta a assinatura do CT-e, o que acontece quando o XML é remontado por um site de consulta. Peça à transportadora o arquivo XML que ela enviou.",
    );
  }
  if (signatures.length > 1) return semProtocolo();
  return ok({ infCte, signature: signatures[0], protCTe });
}

// ---------------------------------------------------------------------------
// Leitura de elementos
// ---------------------------------------------------------------------------

function filhos(el: Element | null, nome: string): Element[] {
  const out: Element[] = [];
  if (!el) return out;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).localName === nome && (n as Element).namespaceURI === NS_CTE) {
      out.push(n as Element);
    }
  }
  return out;
}

function filho(el: Element | null, ...caminho: string[]): Element | null {
  let atual = el;
  for (const nome of caminho) {
    if (!atual) return null;
    atual = filhos(atual, nome)[0] ?? null;
  }
  return atual;
}

function texto(el: Element | null, ...caminho: string[]): string | null {
  const alvo = filho(el, ...caminho);
  if (!alvo) return null;
  const t = (alvo.textContent ?? "").trim();
  return t === "" ? null : t;
}

class ValorInvalido extends Error {
  constructor(public tag: string) {
    super(tag);
  }
}

function exigir(el: Element | null, tag: string): string {
  const t = texto(el, tag);
  if (t === null) throw new ValorInvalido(tag);
  return t;
}

function dataHora(s: string, tag: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(s);
  if (!m) throw new ValorInvalido(tag);
  // o Date aceita 30 de fevereiro e rola para março: o dia precisa voltar igual
  const dia = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (dia.getUTCMonth() !== Number(m[2]) - 1 || dia.getUTCDate() !== Number(m[3])) throw new ValorInvalido(tag);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new ValorInvalido(tag);
  return d;
}

const ou = (t: string | null, max: number): string | null => (t === null ? null : t.slice(0, max));

/** CNPJ ou CPF do bloco, um só e com dígito verificador certo; senão null. */
function documentoDe(el: Element | null): { documento: string; tipo: "cnpj" | "cpf" } | null {
  const cnpj = texto(el, "CNPJ");
  const cpf = texto(el, "CPF");
  if (cnpj !== null && cpf === null) {
    const d = normalizarCnpj(cnpj);
    return cnpjValido(d) ? { documento: d, tipo: "cnpj" } : null;
  }
  if (cpf !== null && cnpj === null) {
    const d = cpf.replace(/\D/g, "");
    return cpfValido(d) ? { documento: d, tipo: "cpf" } : null;
  }
  return null;
}

/** `toma3/toma` aponta para um dos blocos do próprio CT-e; `toma4` traz o tomador inteiro. */
const BLOCO_DO_TOMA3: Record<string, { bloco: string; papel: PapelDoTomador }> = {
  "0": { bloco: "rem", papel: "remetente" },
  "1": { bloco: "exped", papel: "expedidor" },
  "2": { bloco: "receb", papel: "recebedor" },
  "3": { bloco: "dest", papel: "destinatario" },
};

function lerTomador(infCte: Element): CteLido["tomador"] | null {
  const ide = filho(infCte, "ide");
  const toma3 = filho(ide, "toma3");
  const toma4 = filho(ide, "toma4");
  let bloco: Element | null = null;
  let papel: PapelDoTomador = "outro";
  if (toma3 && !toma4) {
    const alvo = BLOCO_DO_TOMA3[texto(toma3, "toma") ?? ""];
    if (!alvo) return null;
    bloco = filho(infCte, alvo.bloco);
    papel = alvo.papel;
  } else if (toma4 && !toma3) {
    if (texto(toma4, "toma") !== "4") return null;
    bloco = toma4;
  }
  const doc = documentoDe(bloco);
  return doc ? { ...doc, nome: ou(texto(bloco, "xNome"), 60), papel } : null;
}

function municipio(ide: Element | null, cidade: string, uf: string): string | null {
  const c = texto(ide, cidade);
  const u = texto(ide, uf);
  return c === null || u === null ? null : `${c.slice(0, 60)}/${u.slice(0, 2)}`;
}

// ---------------------------------------------------------------------------
// Extração (sobre o trecho assinado)
// ---------------------------------------------------------------------------

function extrair(infCte: Element, protCTe: Element, digestDaAssinatura: string): ActionResult<CteLido> {
  if (infCte.getAttribute("versao") !== "4.00") return versao();

  const ide = filho(infCte, "ide");
  const emit = filho(infCte, "emit");
  const infProt = filho(protCTe, "infProt");
  if (!ide || !emit || !infProt) throw new ValorInvalido(!ide ? "ide" : !emit ? "emit" : "infProt");

  const mod = exigir(ide, "mod");
  if (mod === "67") return ctOs();
  if (mod !== "57") return recusar("CTE_MODELO", "Este arquivo não é um CT-e modelo 57.");

  if (exigir(ide, "tpAmb") !== "1") {
    return recusar("CTE_HOMOLOGACAO", "Este CT-e é de homologação (teste da Receita) e não vale.");
  }
  const tpCTe = exigir(ide, "tpCTe");
  if (tpCTe !== "0") return tipoRecusado(TIPOS_RECUSADOS[tpCTe]);

  const cStat = exigir(infProt, "cStat");
  if (cStat !== "100" && cStat !== "150") {
    return recusar("CTE_NAO_AUTORIZADO", "Este CT-e não tem a autorização da Receita.");
  }

  const erroChave = () => recusar("CTE_CHAVE", "A chave de acesso do CT-e não confere com os dados dele.");
  const id = infCte.getAttribute("Id") ?? "";
  if (!id.startsWith("CTe")) return erroChave();
  const chave = id.slice(3);

  const digVal = texto(infProt, "digVal");
  if (texto(infProt, "chCTe") !== chave || digVal === null || digVal !== digestDaAssinatura.trim()) {
    return recusar("CTE_PROTOCOLO_OUTRA", "O protocolo da Receita neste arquivo não é deste CT-e.");
  }
  if (!chaveValida(chave)) return erroChave();

  const dhEmiTxt = exigir(ide, "dhEmi");
  const emitida_em = dataHora(dhEmiTxt, "dhEmi");
  const nCT = exigir(ide, "nCT");
  const serie = exigir(ide, "serie");
  if (!/^\d{1,9}$/.test(nCT)) throw new ValorInvalido("nCT");
  if (!/^\d{1,3}$/.test(serie)) throw new ValorInvalido("serie");

  const emitenteDoc = documentoDe(emit);
  if (!emitenteDoc) throw new ValorInvalido("emit/CNPJ");

  const p = partesDaChave(chave);
  const confere =
    p.cUF === exigir(ide, "cUF") &&
    p.aamm === `${dhEmiTxt.slice(2, 4)}${dhEmiTxt.slice(5, 7)}` &&
    p.cnpj === emitenteDoc.documento.padStart(14, "0") &&
    p.modelo === mod &&
    Number(p.serie) === Number(serie) &&
    Number(p.numero) === Number(nCT) &&
    p.tpEmis === exigir(ide, "tpEmis") &&
    p.cNF === exigir(ide, "cCT") &&
    p.cDV === exigir(ide, "cDV");
  if (!confere) return erroChave();

  const tomador = lerTomador(infCte);
  if (!tomador) return semTomador();

  const vTPrest = texto(filho(infCte, "vPrest"), "vTPrest");
  const valor = vTPrest !== null && /^\d{1,13}(\.\d{1,2})?$/.test(vTPrest) ? Math.round(Number(vTPrest) * 100) : 0;
  if (valor <= 0) return recusar("CTE_VALOR", "Este CT-e não traz um valor total do serviço maior que zero.");

  const dhRecbto = texto(infProt, "dhRecbto");
  const ender = filho(emit, "enderEmit");
  const chaves = filhos(filho(infCte, "infCTeNorm", "infDoc"), "infNFe")
    .map((n) => texto(n, "chave"))
    .filter((c): c is string => c !== null && chaveValida(c));

  return ok({
    chave,
    numero: Number(nCT),
    serie: Number(serie),
    emitida_em,
    autorizada_em: dhRecbto === null ? null : dataHora(dhRecbto, "dhRecbto"),
    protocolo: exigir(infProt, "nProt"),
    digest: digVal,
    natureza_operacao: ou(texto(ide, "natOp"), 60),
    cfop: exigir(ide, "CFOP"),
    emitente: {
      ...emitenteDoc,
      nome: exigir(emit, "xNome").slice(0, 60),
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
    tomador,
    remetente_nome: ou(texto(filho(infCte, "rem"), "xNome"), 60),
    destinatario_nome: ou(texto(filho(infCte, "dest"), "xNome"), 60),
    municipio_origem: municipio(ide, "xMunIni", "UFIni"),
    municipio_destino: municipio(ide, "xMunFim", "UFFim"),
    valor_total: valor,
    chaves_nfe: [...new Set(chaves)],
    observacoes: ou(texto(filho(infCte, "compl"), "xObs"), 5000),
  });
}

// ---------------------------------------------------------------------------
// Função de ponta
// ---------------------------------------------------------------------------

export function lerCte(
  input: { file_name: string; content: string },
  opcoes: { aceitarAssinaturaNaoOficial?: boolean } = {},
): ActionResult<CteAssinado> {
  const forma = conferirForma(input);
  if (!forma.ok) return traduzir(forma);
  const est = lerEstruturaCte(forma.data);
  if (!est.ok) return est;
  const { infCte, signature, protCTe } = est.data;

  const ass = conferirAssinatura(forma.data, signature, infCte.getAttribute("Id") ?? "");
  if (!ass.ok) return traduzir(ass);

  // Os dados saem do trecho assinado, nunca do documento de fora (signature wrapping).
  let assinado: Element | null = null;
  try {
    assinado = new DOMParser().parseFromString(ass.data.assinado, "text/xml").documentElement as unknown as Element | null;
  } catch {
    assinado = null;
  }
  if (!assinado || assinado.localName !== "infCte" || assinado.namespaceURI !== NS_CTE) {
    return recusar("NFE_ASSINATURA", "A assinatura do CT-e não confere: o arquivo foi alterado depois de emitido.");
  }

  let lido: ActionResult<CteLido>;
  try {
    lido = extrair(assinado, protCTe, ass.data.digest);
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e;
    return recusar("CTE_VALOR", `O CT-e tem um valor que o Tibé não consegue ler (${e.tag}).`);
  }
  if (!lido.ok) return lido;

  const cert = conferirCertificado(
    ass.data.certPem,
    lido.data.emitida_em,
    lido.data.emitente.documento,
    carregarPacoteIcp(),
    opcoes.aceitarAssinaturaNaoOficial === true,
  );
  if (!cert.ok) return traduzir(cert);
  return ok({
    ...lido.data,
    certificado_emissor: cert.data.emissor,
    assinatura_oficial: cert.data.oficial,
    origem: "xml_assinado",
  });
}
