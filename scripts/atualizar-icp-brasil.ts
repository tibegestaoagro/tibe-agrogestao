/**
 * Baixa o pacote público de certificados das autoridades da ICP-Brasil (ITI) e
 * regrava `src/lib/emporio/nfe/icp-brasil.ts` (constante com o PEM inteiro), dizendo quantos entraram, saíram e ficaram.
 * Roda: `npm run icp:atualizar`. É o único lugar que fala com a rede: a importação da
 * nota lê só o arquivo.
 */
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const URL_PACOTE = "https://acraiz.icpbrasil.gov.br/credenciadas/CertificadosAC-ICP-Brasil/ACcompactado.zip";
const DESTINO = path.join(process.cwd(), "src/lib/emporio/nfe/icp-brasil.ts");
const LIMITE_ZIP = 20 * 1024 * 1024;

function arquivosDe(dir: string): string[] {
  const out: string[] = [];
  for (const nome of readdirSync(dir)) {
    const p = path.join(dir, nome);
    if (statSync(p).isDirectory()) out.push(...arquivosDe(p));
    else out.push(p);
  }
  return out;
}

function extrair(zip: string, para: string): void {
  // No Windows, o bsdtar do sistema abre zip, mas o tar do Git Bash (GNU) vem antes no PATH e não abre.
  // No Linux, o tar do GNU também não abre: cai no unzip.
  const tentativas: [string, string[]][] = [];
  if (process.platform === "win32" && process.env.SystemRoot) {
    tentativas.push([path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", zip, "-C", para]]);
  }
  tentativas.push(["tar", ["-xf", zip, "-C", para]], ["unzip", ["-o", "-q", zip, "-d", para]]);
  for (const [cmd, args] of tentativas) {
    try {
      execFileSync(cmd, args, { stdio: "pipe" });
      if (readdirSync(para).length > 0) return;
    } catch {
      // tenta a próxima
    }
  }
  throw new Error("Não foi possível abrir o zip: precisa do tar do Windows (bsdtar) ou do unzip.");
}

/** O arquivo pode ser PEM (com um ou vários certificados) ou DER. */
function certificadosDe(arquivo: string): X509Certificate[] {
  const bruto = readFileSync(arquivo);
  const texto = bruto.toString("latin1");
  const blocos = texto.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  try {
    if (blocos) return blocos.map((b) => new X509Certificate(b));
    return [new X509Certificate(bruto)];
  } catch {
    return [];
  }
}

function lerPemAtual(): X509Certificate[] {
  if (!existsSync(DESTINO)) return [];
  const blocos = readFileSync(DESTINO, "utf8").match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
  return blocos.map((b) => new X509Certificate(b));
}

async function main() {
  const res = await fetch(URL_PACOTE);
  if (!res.ok) throw new Error(`Download falhou: HTTP ${res.status}`);
  const zipBytes = Buffer.from(await res.arrayBuffer());
  if (zipBytes.length > LIMITE_ZIP || zipBytes.length < 1000) throw new Error(`Tamanho inesperado do pacote: ${zipBytes.length} bytes`);

  const base = mkdtempSync(path.join(tmpdir(), "tibe-icp-"));
  const pastaZip = path.join(base, "zip");
  const pastaOut = path.join(base, "conteudo");
  mkdirSync(pastaZip);
  mkdirSync(pastaOut);
  try {
    const zip = path.join(pastaZip, "pacote.zip");
    writeFileSync(zip, zipBytes);
    extrair(zip, pastaOut);

    const novos = new Map<string, X509Certificate>();
    for (const arq of arquivosDe(pastaOut)) {
      for (const c of certificadosDe(arq)) novos.set(c.fingerprint256, c);
    }
    if (novos.size < 50) throw new Error(`Só ${novos.size} certificados lidos do pacote: algo mudou no formato, nada foi gravado.`);

    const atuais = new Map(lerPemAtual().map((c) => [c.fingerprint256, c] as const));
    const antes = new Set(atuais.keys());
    const depois = new Set(novos.keys());
    const entraramFp = [...depois].filter((f) => !antes.has(f));
    const sairamFp = [...antes].filter((f) => !depois.has(f));
    const entraram = entraramFp.length;
    const sairam = sairamFp.length;
    const ficaram = [...depois].filter((f) => antes.has(f)).length;
    const sujeito = (c: X509Certificate) => c.subject.replace(/\n/g, ", ");
    for (const f of entraramFp) console.log(`  entrou: ${sujeito(novos.get(f)!)}`);
    for (const f of sairamFp) console.log(`  saiu: ${sujeito(atuais.get(f)!)}`);

    const ordenados = [...novos.values()].sort((a, b) => a.subject.localeCompare(b.subject) || a.fingerprint256.localeCompare(b.fingerprint256));
    const pem = ordenados.map((c) => c.toString().trim()).join("\n\n") + "\n";
    const fonte =
      "// GERADO por `npm run icp:atualizar` (scripts/atualizar-icp-brasil.ts): não edite à mão.\n" +
      "// Pacote público de autoridades da ICP-Brasil (ITI). Fica no código, e não num arquivo lido do\n" +
      "// disco, para ir junto no bundle da Vercel.\n" +
      `export const PACOTE_ICP_BRASIL = \`${pem}\`;\n`;
    writeFileSync(DESTINO, fonte);
    console.log(`icp-brasil.ts: ${ordenados.length} certificados (entraram ${entraram}, saíram ${sairam}, ficaram ${ficaram}).`);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
