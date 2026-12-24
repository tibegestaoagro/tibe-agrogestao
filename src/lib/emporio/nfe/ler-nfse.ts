import { DOMParser } from "@xmldom/xmldom";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { cnpjValido, cpfValido, normalizarCnpj } from "@/lib/contatos/cadastro";
import { C14N_10, C14N_EXC, C14N_EXC_COMENTARIOS, conferirAssinatura } from "./assinatura";
import { carregarPacoteIcp, conferirCertificadoDaNfse } from "./certificado";
import { chaveNfseValida, partesDaChaveNfse } from "./chave";
import { NS_DSIG, conferirForma, type NfeLida } from "./ler-nfe";

/**
 * Leitor da NFS-e do padrão nacional (Q573 a Q579), irmão do `lerCte`: sem banco, sem rede. Diferenças
 * deliberadas: não há protocolo (quem prova a nota é a assinatura do sistema nacional, a de fora) e a
 * assinatura de dentro, a do prestador na DPS, não é conferida, porque a de fora cobre os bytes dela.
 */

export const NS_NFSE = "http://www.sped.fazenda.gov.br/nfse";

const CANONICALIZACOES: ReadonlySet<string> = new Set([C14N_10, C14N_EXC, C14N_EXC_COMENTARIOS]);

/** A coluna do número é inteira de 32 bits (Q577). */
const MAIOR_NUMERO = 2_147_483_647;

export type NfseLida = {
  /** 50 caracteres */
  chave: string;
  /** `nNFSe` */
  numero: number;
  /** `serie` da DPS */
  serie: number;
  /** `nDFSe` */
  documento_nacional: string | null;
  /** `dhEmi` da DPS */
  emitida_em: Date;
  /** `dhProc` */
  autorizada_em: Date;
  /** `dCompet`, AAAA-MM-DD */
  competencia: string | null;
  /** o prestador; `ie` sempre nulo e a cidade vem de `xLocEmi` */
  emitente: NfeLida["emitente"];
  /** quem tomou o serviço */
  tomador: { documento: string; tipo: "cnpj" | "cpf"; nome: string | null };
  /** `cTribNac` */
  codigo_do_servico: string;
  /** `xTribNac`, até 60 */
  natureza: string | null;
  /** `xDescServ` inteira */
  descricao: string;
  /** `vServ`, em CENTAVOS inteiros */
  valor_servico: number;
  /** `vLiq`, em CENTAVOS inteiros */
  valor_liquido: number;
  /** `xInfComp` */
  informacoes: string | null;
};

export type NfseAssinada = NfseLida & {
  certificado_emissor: string;
  /** false quando a cadeia não fecha na ICP-Brasil e o aceite foi dado */
  assinatura_oficial: boolean;
  origem: "xml_assinado";
};

// ---------------------------------------------------------------------------
// Qual leitor chamar
// ---------------------------------------------------------------------------

/** O texto da tag da raiz, pulando declaração, comentário e DOCTYPE. A mesma varredura do `ler-cte.ts`. */
function abreRaiz(xml: string): string | null {
  let pos = 0;
  for (;;) {
    pos = xml.indexOf("<", pos);
    if (pos < 0) return null;
    let fecho: string;
    if (xml.startsWith("<?", pos)) fecho = "?>";
    else if (xml.startsWith("<!--", pos)) fecho = "-->";
    else if (xml.startsWith("<!", pos)) {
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

/** true quando a raiz é `NFSe` no namespace da NFS-e, com ou sem prefixo: quem importa decide por ela o leitor. Nunca lança. */
export function pareceNfse(xml: string): boolean {
  if (typeof xml !== "string") return false;
  const raiz = abreRaiz(xml);
  if (raiz === null) return false;
  try {
    const nada = () => {};
    const parser = new DOMParser({ errorHandler: { warning: nada, error: nada, fatalError: nada } });
    const el = parser.parseFromString(`<${raiz.replace(/\/$/, "")}/>`, "text/xml").documentElement;
    return el?.localName === "NFSe" && el.namespaceURI === NS_NFSE;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Recusas
// ---------------------------------------------------------------------------

const recusar = (code: string, mensagem: string) => fail(code, mensagem, 422, "file");

const ilegivel = () => recusar("NFSE_ILEGIVEL", "Não foi possível ler este arquivo como XML.");
const estrutura = () => recusar("NFSE_ESTRUTURA", "Este arquivo não é o XML de uma nota de serviço (NFS-e) do sistema nacional.");
const FRASE_ASSINATURA = "A assinatura da nota de serviço não confere: o arquivo foi alterado depois de emitido.";
const chaveRuim = () => recusar("NFSE_CHAVE", "A chave de acesso da nota de serviço não confere com os dados dela.");

/** As funções compartilhadas falam da NF-e: na borda da NFS-e a frase é trocada, o código fica. */
function traduzir<T>(r: ActionResult<T>): ActionResult<T> {
  if (r.ok) return r;
  const mensagens: Record<string, string> = {
    FILE_TOO_LARGE: "O arquivo passa de 1 MB. Uma nota de serviço tem bem menos que isso.",
    NFE_DTD:
      "Este arquivo tem uma declaração que o Tibé não aceita (DOCTYPE ou ENTITY). Envie o XML da nota de serviço como veio do prestador.",
    NFE_ASSINATURA: FRASE_ASSINATURA,
    NFE_CERTIFICADO: "Não foi possível confirmar o certificado de quem assinou esta nota de serviço. Avise o suporte.",
    NFE_ASSINATURA_NAO_OFICIAL: `Este XML não traz a assinatura do sistema nacional da NFS-e: foi assinado por ${String(r.details?.emissor ?? "outro emissor")}, que não é da ICP-Brasil. Peça o XML ao prestador do serviço.`,
    NFE_CERTIFICADO_VENCIDO: "O certificado que assinou esta nota de serviço não valia na data da emissão.",
  };
  return { ...r, message: mensagens[r.code] ?? r.message };
}

// ---------------------------------------------------------------------------
// Estrutura
// ---------------------------------------------------------------------------

function lerEstruturaNfse(xml: string): ActionResult<{ id: string; signature: Element }> {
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
  if (raiz.localName !== "NFSe" || raiz.namespaceURI !== NS_NFSE) return estrutura();

  // Em qualquer namespace: um `infNFSe` de fora do padrão no documento já é sinal de arquivo montado.
  const infs = Array.from(doc.getElementsByTagNameNS("*", "infNFSe"));
  if (infs.length !== 1 || infs[0].namespaceURI !== NS_NFSE || infs[0].parentNode !== raiz) return estrutura();
  const id = infs[0].getAttribute("Id") ?? "";
  if (!/^NFS[0-9A-Z]{50}$/.test(id)) return estrutura();

  // O Id aponta o que foi assinado: repetido, com qualquer nome de atributo, abriria a troca do trecho assinado.
  let vezes = 0;
  for (const el of Array.from(doc.getElementsByTagName("*"))) {
    for (let i = 0; i < el.attributes.length; i += 1) if (el.attributes[i].value === id) vezes += 1;
  }
  if (vezes !== 1) return estrutura();

  // Só a assinatura filha da raiz conta: a do prestador fica dentro da DPS.
  const signatures = Array.from(doc.getElementsByTagNameNS(NS_DSIG, "Signature")).filter((s) => s.parentNode === raiz);
  if (signatures.length === 0) {
    return recusar(
      "NFSE_SEM_ASSINATURA",
      "Este arquivo não é o XML original da nota de serviço: falta a assinatura do sistema nacional, o que acontece quando o XML é remontado por um site de consulta. Peça ao prestador o arquivo XML da nota.",
    );
  }
  if (signatures.length > 1) return estrutura();
  return ok({ id, signature: signatures[0] });
}

// ---------------------------------------------------------------------------
// Leitura de elementos
// ---------------------------------------------------------------------------

function filho(el: Element | null, ...caminho: string[]): Element | null {
  let atual = el;
  for (const nome of caminho) {
    let achado: Element | null = null;
    for (let n = atual?.firstChild ?? null; n && !achado; n = n.nextSibling) {
      if (n.nodeType === 1 && (n as Element).localName === nome && (n as Element).namespaceURI === NS_NFSE) achado = n as Element;
    }
    if (!achado) return null;
    atual = achado;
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

function dataValida(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  // o Date aceita 30 de fevereiro e rola para março: o dia precisa voltar igual
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function dataHora(el: Element | null, tag: string): Date {
  const s = exigir(el, tag);
  const m = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(s);
  if (!m || !dataValida(m[1])) throw new ValorInvalido(tag);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new ValorInvalido(tag);
  return d;
}

function centavos(el: Element | null, tag: string): number {
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(exigir(el, tag));
  if (!m) throw new ValorInvalido(tag);
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

const ou = (t: string | null, max: number): string | null => (t === null ? null : t.slice(0, max));

/** O CNPJ ou o CPF do bloco, um só, sem conferir o dígito; senão null. */
function documentoBruto(el: Element | null): { documento: string; tipo: "cnpj" | "cpf" } | null {
  const cnpj = texto(el, "CNPJ");
  const cpf = texto(el, "CPF");
  if (cnpj !== null && cpf === null) return { documento: normalizarCnpj(cnpj), tipo: "cnpj" };
  if (cpf !== null && cnpj === null) return { documento: cpf.replace(/\D/g, ""), tipo: "cpf" };
  return null;
}

function documentoDe(el: Element | null): { documento: string; tipo: "cnpj" | "cpf" } | null {
  const d = documentoBruto(el);
  if (!d) return null;
  return (d.tipo === "cnpj" ? cnpjValido(d.documento) : cpfValido(d.documento)) ? d : null;
}

// ---------------------------------------------------------------------------
// Extração (sobre o trecho assinado)
// ---------------------------------------------------------------------------

function extrair(inf: Element): ActionResult<NfseLida> {
  const infDPS = filho(inf, "DPS", "infDPS");
  const emit = filho(inf, "emit");
  if (!infDPS || !emit) throw new ValorInvalido(!infDPS ? "infDPS" : "emit");

  const chave = (inf.getAttribute("Id") ?? "").slice(3);
  const nNFSe = exigir(inf, "nNFSe");
  const inscricao = documentoBruto(emit);
  const p = partesDaChaveNfse(chave);
  if (
    !chaveNfseValida(chave) ||
    p.inscricao !== inscricao?.documento.padStart(14, "0") ||
    !/^\d{1,13}$/.test(nNFSe) ||
    p.numero !== nNFSe.padStart(13, "0")
  ) {
    return chaveRuim();
  }

  if (exigir(infDPS, "tpAmb") !== "1") {
    return recusar("NFSE_TESTE", "Esta nota de serviço é de teste (homologação) e não vale.");
  }
  if (exigir(inf, "ambGer") !== "2") {
    return recusar(
      "NFSE_PREFEITURA",
      "Esta nota foi gerada pelo sistema da prefeitura. O Tibé ainda lê só a nota do sistema nacional: lance como despesa avulsa em A pagar.",
    );
  }
  const cStat = exigir(inf, "cStat");
  if (cStat !== "100") {
    return recusar(
      "NFSE_SITUACAO",
      `Esta nota de serviço está na situação ${cStat.slice(0, 10)}. O Tibé importa só a nota gerada normalmente (situação 100).`,
    );
  }

  const numero = Number(nNFSe);
  if (numero > MAIOR_NUMERO) {
    return recusar("NFSE_NUMERO", "O número desta nota de serviço é maior do que o Tibé consegue guardar.");
  }
  const serie = exigir(infDPS, "serie");
  if (!/^\d{1,9}$/.test(serie)) {
    return recusar("NFSE_NUMERO", "A série desta nota de serviço não é um número que o Tibé consegue guardar.");
  }

  const emitenteDoc = documentoDe(emit);
  const nome = texto(emit, "xNome");
  if (!emitenteDoc || nome === null) {
    return recusar("NFSE_EMITENTE", "Esta nota de serviço não diz quem prestou o serviço com nome e um CNPJ ou CPF válido.");
  }

  const toma = filho(infDPS, "toma");
  const tomadorDoc = documentoDe(toma);
  if (!tomadorDoc) {
    return recusar("NFSE_SEM_TOMADOR", "Esta nota de serviço não diz quem tomou o serviço com um CNPJ ou CPF válido.");
  }

  const valor_servico = centavos(filho(infDPS, "valores", "vServPrest"), "vServ");
  const valor_liquido = centavos(filho(inf, "valores"), "vLiq");
  if (valor_liquido <= 0 || valor_liquido > valor_servico) {
    return recusar(
      "NFSE_VALOR",
      "O valor líquido desta nota de serviço precisa ser maior que zero e não pode passar do valor do serviço.",
    );
  }

  const ender = filho(emit, "enderNac");
  const cServ = filho(infDPS, "serv", "cServ");
  const dCompet = texto(infDPS, "dCompet");
  return ok({
    chave,
    numero,
    serie: Number(serie),
    documento_nacional: texto(inf, "nDFSe"),
    emitida_em: dataHora(infDPS, "dhEmi"),
    autorizada_em: dataHora(inf, "dhProc"),
    competencia: dCompet !== null && dataValida(dCompet) ? dCompet : null,
    emitente: {
      ...emitenteDoc,
      nome: nome.slice(0, 60),
      ie: null,
      endereco: {
        logradouro: ou(texto(ender, "xLgr"), 60),
        numero: ou(texto(ender, "nro"), 60),
        complemento: ou(texto(ender, "xCpl"), 60),
        bairro: ou(texto(ender, "xBairro"), 60),
        cidade: ou(texto(inf, "xLocEmi"), 60),
        uf: ou(texto(ender, "UF"), 2),
        cep: ou(texto(ender, "CEP"), 8),
      },
    },
    tomador: { ...tomadorDoc, nome: ou(texto(toma, "xNome"), 60) },
    codigo_do_servico: exigir(cServ, "cTribNac"),
    natureza: ou(texto(inf, "xTribNac"), 60),
    descricao: exigir(cServ, "xDescServ"),
    valor_servico,
    valor_liquido,
    informacoes: texto(infDPS, "serv", "infoCompl", "xInfComp"),
  });
}

// ---------------------------------------------------------------------------
// Função de ponta
// ---------------------------------------------------------------------------

export function lerNfse(
  input: { file_name: string; content: string },
  opcoes: { aceitarAssinaturaNaoOficial?: boolean } = {},
): ActionResult<NfseAssinada> {
  const forma = conferirForma(input);
  if (!forma.ok) return traduzir(forma);
  const est = lerEstruturaNfse(forma.data);
  if (!est.ok) return est;

  const ass = conferirAssinatura(forma.data, est.data.signature, est.data.id, CANONICALIZACOES);
  if (!ass.ok) return traduzir(ass);

  // Os dados saem do trecho assinado, nunca do documento de fora (signature wrapping).
  let assinado: Element | null = null;
  try {
    assinado = new DOMParser().parseFromString(ass.data.assinado, "text/xml").documentElement as unknown as Element | null;
  } catch {
    assinado = null;
  }
  if (!assinado || assinado.localName !== "infNFSe" || assinado.namespaceURI !== NS_NFSE) {
    return recusar("NFE_ASSINATURA", FRASE_ASSINATURA);
  }

  let lido: ActionResult<NfseLida>;
  try {
    lido = extrair(assinado);
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e;
    return recusar("NFSE_VALOR", `A nota de serviço tem um valor que o Tibé não consegue ler (${e.tag}).`);
  }
  if (!lido.ok) return lido;

  const cert = conferirCertificadoDaNfse(
    ass.data.certPem,
    lido.data.autorizada_em,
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
