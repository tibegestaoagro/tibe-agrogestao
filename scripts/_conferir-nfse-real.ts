/**
 * Prova com uma NFS-e REAL, na máquina, fora do git: lê o XML do disco, passa por `lerNfse` e diz,
 * trava por trava, "passou" ou o código da recusa. Nunca imprime CNPJ, nome, chave, valor, titular
 * de certificado nem a frase da recusa (ela pode citar quem assinou).
 *
 * Uso: npx tsx scripts/_conferir-nfse-real.ts <arquivo.xml>
 */
import { readFileSync } from "node:fs";
import { lerNfse, pareceNfse } from "../src/lib/emporio/nfe/ler-nfse";

/** Na ordem em que `lerNfse` as aplica: a recusa de uma prova que as de cima passaram. */
const TRAVAS: [string, string[]][] = [
  ["forma do arquivo", ["NFE_NAO_XML", "FILE_TOO_LARGE", "NFE_DTD"]],
  ["XML legível", ["NFSE_ILEGIVEL"]],
  ["estrutura e Id único", ["NFSE_ESTRUTURA"]],
  ["assinatura presente", ["NFSE_SEM_ASSINATURA"]],
  ["assinatura XMLDSig e trecho", ["NFE_ASSINATURA"]],
  ["chave de acesso", ["NFSE_CHAVE"]],
  ["ambiente de produção", ["NFSE_TESTE"]],
  ["gerada pelo sistema nacional", ["NFSE_PREFEITURA"]],
  ["situação 100", ["NFSE_SITUACAO"]],
  ["número e série", ["NFSE_NUMERO"]],
  ["emitente", ["NFSE_EMITENTE"]],
  ["tomador", ["NFSE_SEM_TOMADOR"]],
  ["valores e campos obrigatórios", ["NFSE_VALOR"]],
  ["certificado legível", ["NFE_CERTIFICADO"]],
  ["cadeia ICP-Brasil", ["NFE_ASSINATURA_NAO_OFICIAL"]],
  ["certificado válido na data", ["NFE_CERTIFICADO_VENCIDO"]],
  ["titular do sistema nacional", ["NFE_CERTIFICADO_OUTRO"]],
];

function main() {
  const arquivo = process.argv[2];
  if (!arquivo) {
    console.error("Uso: npx tsx scripts/_conferir-nfse-real.ts <arquivo.xml>");
    process.exit(2);
  }
  const content = readFileSync(arquivo, "utf8");
  const linha = (trava: string, resultado: string) => console.log(`${trava.padEnd(32)} ${resultado}`);

  const parece = pareceNfse(content);
  linha("raiz reconhecida (pareceNfse)", parece ? "passou" : "RECUSADA");

  const r = lerNfse({ file_name: /\.xml$/i.test(arquivo) ? "nota.xml" : "nota.txt", content });
  const parou = r.ok ? TRAVAS.length : TRAVAS.findIndex(([, codigos]) => codigos.includes(r.code));
  if (!r.ok && parou < 0) {
    linha("trava desconhecida", `RECUSADA (${r.code})`);
    process.exit(1);
  }
  for (const [trava] of TRAVAS.slice(0, parou)) linha(trava, "passou");
  if (!r.ok) {
    linha(TRAVAS[parou][0], `RECUSADA (${r.code})`);
    process.exit(1);
  }
  linha("assinatura oficial", r.data.assinatura_oficial ? "passou" : "RECUSADA");
  if (!parece || !r.data.assinatura_oficial) process.exit(1);
  console.log("\nA nota de serviço passou em todas as travas.");
}

main();
