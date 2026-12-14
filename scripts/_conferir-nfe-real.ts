/**
 * Prova com uma NF-e REAL, na máquina, fora do git: lê o XML do disco e diz, trava por trava,
 * "passou" ou o código da recusa. Nunca imprime CNPJ, nome, chave, valor nem o emissor do
 * certificado (o repositório é público e o terminal pode ser copiado).
 *
 * Uso: npx tsx scripts/_conferir-nfe-real.ts <arquivo.xml>
 */
import { readFileSync } from "node:fs";
import { DOMParser } from "@xmldom/xmldom";
import { conferirAssinatura } from "../src/lib/emporio/nfe/assinatura";
import { carregarPacoteIcp, conferirCertificado } from "../src/lib/emporio/nfe/certificado";
import { NS_NFE, conferirForma, extrairNfe, lerEstrutura } from "../src/lib/emporio/nfe/ler-nfe";

function linha(trava: string, r: { ok: boolean } & Record<string, unknown>): boolean {
  console.log(`${trava.padEnd(34)} ${r.ok ? "passou" : `RECUSADA (${r.code as string})`}`);
  return r.ok;
}

function main() {
  const arquivo = process.argv[2];
  if (!arquivo) {
    console.error("Uso: npx tsx scripts/_conferir-nfe-real.ts <arquivo.xml>");
    process.exit(2);
  }
  const content = readFileSync(arquivo, "utf8");
  const nome = /\.xml$/i.test(arquivo) ? "nota.xml" : "nota.txt";

  const forma = conferirForma({ file_name: nome, content });
  if (!linha("forma do arquivo", forma) || !forma.ok) return process.exit(1);
  const est = lerEstrutura(forma.data);
  if (!linha("estrutura (nfeProc, NFe, protNFe)", est) || !est.ok) return process.exit(1);
  const { infNFe, signature, protNFe } = est.data;

  const ass = conferirAssinatura(forma.data, signature, infNFe.getAttribute("Id") ?? "");
  if (!linha("assinatura XMLDSig", ass) || !ass.ok) return process.exit(1);

  const assinado = new DOMParser().parseFromString(ass.data.assinado, "text/xml").documentElement as unknown as Element;
  const ehInfNFe = assinado?.localName === "infNFe" && assinado.namespaceURI === NS_NFE;
  console.log(`${"trecho assinado é o infNFe".padEnd(34)} ${ehInfNFe ? "passou" : "RECUSADA"}`);
  if (!ehInfNFe) return process.exit(1);

  const nota = extrairNfe(assinado, protNFe, ass.data.digest);
  if (!linha("protocolo, chave e valores", nota) || !nota.ok) return process.exit(1);

  const pacote = carregarPacoteIcp();
  const cert = conferirCertificado(ass.data.certPem, nota.data.emitida_em, nota.data.emitente.documento, pacote);
  if (!linha(`certificado (cadeia, validade, CNPJ; pacote de ${pacote.length})`, cert)) return process.exit(1);

  console.log("\nA nota passou em todas as travas.");
}

main();
