import { X509Certificate } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fail, ok, type ActionResult } from "@/lib/actions/types";

/**
 * Quem assinou a nota: o certificado precisa fechar cadeia com o pacote público da
 * ICP-Brasil (arquivo versionado, nenhuma busca pela rede), valer na data da emissão
 * e ser da mesma empresa (raiz de 8 caracteres do CNPJ) do emitente.
 */

const ARQUIVO_PACOTE = "src/lib/emporio/nfe/icp-brasil.pem";
const ARQUIVO_TESTE = ".tibe-icp-teste.pem";
const MAX_NIVEIS = 6;

let pacoteEmCache: X509Certificate[] | null = null;

function lerPem(arquivo: string): X509Certificate[] {
  const texto = readFileSync(arquivo, "utf8");
  const blocos = texto.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
  return blocos.map((b) => new X509Certificate(b));
}

/**
 * O pacote real fica em cache; o arquivo de teste (só fora de produção) é relido a
 * cada chamada, porque o roteiro o troca com o servidor de pé.
 */
export function carregarPacoteIcp(): X509Certificate[] {
  if (!pacoteEmCache) pacoteEmCache = lerPem(path.join(process.cwd(), ARQUIVO_PACOTE));
  if (process.env.NODE_ENV === "production") return pacoteEmCache;
  const teste = path.join(process.cwd(), ARQUIVO_TESTE);
  return existsSync(teste) ? [...pacoteEmCache, ...lerPem(teste)] : pacoteEmCache;
}

// ---------------------------------------------------------------------------
// CNPJ dentro do certificado
// ---------------------------------------------------------------------------

const OID_SAN = Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x11]);
const OID_CNPJ_ICP = Buffer.from([0x06, 0x05, 0x60, 0x4c, 0x01, 0x03, 0x03]);

/** Lê um comprimento DER a partir de `pos`; devolve o valor e quantos bytes ele ocupou. */
function comprimentoDer(b: Buffer, pos: number): { len: number; bytes: number } | null {
  const primeiro = b[pos];
  if (primeiro === undefined) return null;
  if (primeiro < 0x80) return { len: primeiro, bytes: 1 };
  const n = primeiro & 0x7f;
  if (n < 1 || n > 3 || pos + n >= b.length) return null;
  let len = 0;
  for (let i = 1; i <= n; i += 1) len = len * 256 + b[pos + i];
  return { len, bytes: 1 + n };
}

/** O primeiro texto (TLV) a partir de `pos`, entrando em marcas de contexto e sequências. */
function textoDer(b: Buffer, pos: number): string | null {
  for (let nivel = 0; nivel < 4; nivel += 1) {
    const tag = b[pos];
    const c = comprimentoDer(b, pos + 1);
    if (tag === undefined || !c) return null;
    const ini = pos + 1 + c.bytes;
    if (ini + c.len > b.length) return null;
    // OCTET STRING, UTF8String, PrintableString, IA5String
    if (tag === 0x04 || tag === 0x0c || tag === 0x13 || tag === 0x16) return b.subarray(ini, ini + c.len).toString("latin1");
    if (tag === 0xa0 || tag === 0x30) {
      pos = ini;
      continue;
    }
    return null;
  }
  return null;
}

export function cnpjDoCertificado(cert: X509Certificate): string | null {
  const raw = cert.raw;
  const san = raw.indexOf(OID_SAN);
  if (san >= 0) {
    const idx = raw.indexOf(OID_CNPJ_ICP, san);
    if (idx >= 0) {
      const t = textoDer(raw, idx + OID_CNPJ_ICP.length);
      if (t && /^[0-9A-Za-z]{14}$/.test(t.trim())) return t.trim().toUpperCase();
    }
  }
  const cn = /^CN=.*:([0-9A-Za-z]{14})\s*$/m.exec(cert.subject);
  return cn ? cn[1].toUpperCase() : null;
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

/** A cadeia da folha até uma raiz autoassinada do pacote (folha inclusa, raiz inclusa), ou null. */
function montarCadeia(atual: X509Certificate, pacote: X509Certificate[], acima: X509Certificate[]): X509Certificate[] | null {
  const ate = [...acima, atual];
  if (ate.length > MAX_NIVEIS) return null;
  if (autoassinado(atual)) {
    return pacote.some((p) => p.raw.equals(atual.raw)) ? ate : null;
  }
  for (const candidato of pacote) {
    if (candidato.raw.equals(atual.raw) || ate.some((x) => x.raw.equals(candidato.raw))) continue;
    if (!foiEmitidoPor(atual, candidato)) continue;
    const cadeia = montarCadeia(candidato, pacote, ate);
    if (cadeia) return cadeia;
  }
  return null;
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

  const cadeia = montarCadeia(folha, pacote, []);
  if (!cadeia) {
    return fail(
      "NFE_CERTIFICADO",
      "Não foi possível confirmar o certificado de quem emitiu esta nota. Avise o suporte.",
      422,
      "file",
      { emissor: folha.issuer },
    );
  }

  // A raiz fica de fora: as raízes antigas da ICP-Brasil já passaram da validade e continuam sendo a âncora.
  const t = emitidaEm.getTime();
  for (const c of cadeia.slice(0, -1)) {
    if (t < new Date(c.validFrom).getTime() || t > new Date(c.validTo).getTime()) {
      return fail("NFE_CERTIFICADO_VENCIDO", "O certificado que assinou esta nota não valia na data da emissão.", 422, "file");
    }
  }

  const cnpjCert = cnpjDoCertificado(folha);
  if (!cnpjCert || cnpjCert.slice(0, 8) !== cnpjEmitente.slice(0, 8).toUpperCase()) {
    return fail("NFE_CERTIFICADO_OUTRO", "Esta nota foi assinada com o certificado de outra empresa, não do emitente.", 422, "file");
  }

  return ok({ emissor: folha.issuer });
}
