import { X509Certificate } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { PACOTE_ICP_BRASIL } from "./icp-brasil";

/**
 * Quem assinou a nota: o certificado precisa fechar cadeia com o pacote público da
 * ICP-Brasil (texto versionado dentro do código, nenhuma busca pela rede), valer na
 * data da emissão e ser da mesma empresa (raiz de 8 caracteres do CNPJ) do emitente.
 */

const ARQUIVO_TESTE = ".tibe-icp-teste.pem";
const MAX_NIVEIS = 6;

let pacoteEmCache: X509Certificate[] | null = null;

function lerPem(texto: string): X509Certificate[] {
  const blocos = texto.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
  return blocos.map((b) => new X509Certificate(b));
}

/**
 * O pacote real vem da constante gerada por `npm run icp:atualizar` (sem leitura de disco,
 * para ir junto no bundle) e fica em cache; o arquivo de teste (só fora de produção) é
 * relido a cada chamada, porque o roteiro o troca com o servidor de pé.
 */
export function carregarPacoteIcp(): X509Certificate[] {
  if (!pacoteEmCache) pacoteEmCache = lerPem(PACOTE_ICP_BRASIL);
  if (process.env.NODE_ENV === "production") return pacoteEmCache;
  const teste = path.join(process.cwd(), ARQUIVO_TESTE);
  return existsSync(teste) ? [...pacoteEmCache, ...lerPem(readFileSync(teste, "utf8"))] : pacoteEmCache;
}

// ---------------------------------------------------------------------------
// CNPJ dentro do certificado
// ---------------------------------------------------------------------------

const OID_SAN = Buffer.from([0x55, 0x1d, 0x11]); // 2.5.29.17
const OID_CNPJ_ICP = Buffer.from([0x60, 0x4c, 0x01, 0x03, 0x03]); // 2.16.76.1.3.3

type Tlv = { tag: number; ini: number; fim: number };

/** Um TLV DER em `pos`, dentro de [pos, limite). */
function tlv(b: Buffer, pos: number, limite: number): Tlv | null {
  if (pos + 2 > limite) return null;
  const tag = b[pos];
  const primeiro = b[pos + 1];
  let len = primeiro;
  let cab = 2;
  if (primeiro >= 0x80) {
    const n = primeiro & 0x7f;
    if (n < 1 || n > 3 || pos + 2 + n > limite) return null;
    len = 0;
    for (let i = 0; i < n; i += 1) len = len * 256 + b[pos + 2 + i];
    cab = 2 + n;
  }
  const ini = pos + cab;
  const fim = ini + len;
  return fim > limite ? null : { tag, ini, fim };
}

function filhosDer(b: Buffer, pai: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let pos = pai.ini; pos < pai.fim; ) {
    const t = tlv(b, pos, pai.fim);
    if (!t) return out;
    out.push(t);
    pos = t.fim;
  }
  return out;
}

/** O valor (OCTET STRING) da extensão SubjectAltName, achada pela estrutura do certificado. */
function valorDoSan(b: Buffer): Tlv | null {
  const cert = tlv(b, 0, b.length);
  if (!cert) return null;
  const tbs = filhosDer(b, cert)[0];
  if (!tbs) return null;
  const exts = filhosDer(b, tbs).find((t) => t.tag === 0xa3);
  const lista = exts ? filhosDer(b, exts)[0] : null;
  if (!lista) return null;
  for (const ext of filhosDer(b, lista)) {
    const [oid, ...resto] = filhosDer(b, ext);
    if (oid?.tag !== 0x06 || !b.subarray(oid.ini, oid.fim).equals(OID_SAN)) continue;
    const valor = resto.find((t) => t.tag === 0x04);
    return valor ?? null;
  }
  return null;
}

/**
 * Se o otherName 2.16.76.1.3.3 existe no SubjectAltName, o resultado vem SÓ dele (valor
 * ilegível dá null, nunca cai no CN). O CN `NOME:<14>` só vale quando esse OID não existe.
 */
export function cnpjDoCertificado(cert: X509Certificate): string | null {
  const raw = cert.raw;
  const san = valorDoSan(raw);
  if (san) {
    const nomes = tlv(raw, san.ini, san.fim);
    for (const nome of nomes ? filhosDer(raw, nomes) : []) {
      if (nome.tag !== 0xa0) continue;
      const [oid, valor] = filhosDer(raw, nome);
      if (oid?.tag !== 0x06 || !raw.subarray(oid.ini, oid.fim).equals(OID_CNPJ_ICP)) continue;
      const interno = valor && valor.tag === 0xa0 ? filhosDer(raw, valor)[0] : null;
      // OCTET STRING, UTF8String, PrintableString, IA5String
      if (!interno || ![0x04, 0x0c, 0x13, 0x16].includes(interno.tag)) return null;
      const texto = raw.subarray(interno.ini, interno.fim).toString("latin1");
      return /^[0-9A-Z]{14}$/.test(texto) ? texto : null;
    }
  }
  const cn = /^CN=.*:([0-9A-Z]{14})\s*$/m.exec(cert.subject);
  return cn ? cn[1] : null;
}

// ---------------------------------------------------------------------------
// Cadeia
// ---------------------------------------------------------------------------

function autoassinado(c: X509Certificate): boolean {
  try {
    return c.checkIssued(c) && c.verify(c.publicKey);
  } catch {
    return false;
  }
}

function foiEmitidoPor(c: X509Certificate, emissor: X509Certificate): boolean {
  try {
    return emissor.ca && c.checkIssued(emissor) && c.verify(emissor.publicKey);
  } catch {
    return false;
  }
}

/**
 * Todas as cadeias da folha até uma raiz autoassinada do pacote (folha inclusa, raiz inclusa). Pode haver mais
 * de uma: uma intermediária renovada com a mesma chave e o mesmo sujeito tem os dois certificados no pacote.
 */
function montarCadeias(atual: X509Certificate, pacote: X509Certificate[], acima: X509Certificate[]): X509Certificate[][] {
  const ate = [...acima, atual];
  if (ate.length > MAX_NIVEIS) return [];
  if (autoassinado(atual)) {
    return pacote.some((p) => p.raw.equals(atual.raw)) ? [ate] : [];
  }
  const cadeias: X509Certificate[][] = [];
  for (const candidato of pacote) {
    if (candidato.raw.equals(atual.raw) || ate.some((x) => x.raw.equals(candidato.raw))) continue;
    if (!foiEmitidoPor(atual, candidato)) continue;
    cadeias.push(...montarCadeias(candidato, pacote, ate));
  }
  return cadeias;
}

/** A raiz fica de fora: as raízes antigas da ICP-Brasil já passaram da validade e continuam sendo a âncora. */
function valeNaData(cadeia: X509Certificate[], t: number): boolean {
  return cadeia.slice(0, -1).every((c) => t >= new Date(c.validFrom).getTime() && t <= new Date(c.validTo).getTime());
}

export function conferirCertificado(
  certPem: string,
  emitidaEm: Date,
  cnpjEmitente: string,
  pacote: X509Certificate[],
): ActionResult<{ emissor: string }> {
  let folha: X509Certificate;
  try {
    folha = new X509Certificate(certPem);
  } catch {
    return fail("NFE_CERTIFICADO", "Não foi possível confirmar o certificado de quem emitiu esta nota. Avise o suporte.", 422, "file");
  }

  const cadeias = montarCadeias(folha, pacote, []);
  if (cadeias.length === 0) {
    return fail(
      "NFE_CERTIFICADO",
      "Não foi possível confirmar o certificado de quem emitiu esta nota. Avise o suporte.",
      422,
      "file",
      { emissor: folha.issuer },
    );
  }

  // Com mais de uma cadeia, basta uma valer na data da emissão: a outra é a intermediária antiga, já renovada.
  if (!cadeias.some((c) => valeNaData(c, emitidaEm.getTime()))) {
    return fail("NFE_CERTIFICADO_VENCIDO", "O certificado que assinou esta nota não valia na data da emissão.", 422, "file");
  }

  const cnpjCert = cnpjDoCertificado(folha);
  if (!cnpjCert || cnpjCert.slice(0, 8) !== cnpjEmitente.slice(0, 8).toUpperCase()) {
    return fail("NFE_CERTIFICADO_OUTRO", "Esta nota foi assinada com o certificado de outra empresa, não do emitente.", 422, "file");
  }

  return ok({ emissor: folha.issuer });
}
