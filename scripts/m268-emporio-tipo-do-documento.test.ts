/**
 * M268: Módulo 39 (Meu Empório), o tipo do documento pelo tamanho da chave (Q571, Q572).
 * Roda: `npx tsx scripts/m268-emporio-tipo-do-documento.test.ts` (suíte pura, sem banco).
 *
 * 50 caracteres é NFS-e; 44 com modelo 57 é CT-e; o resto é NF-e. O caso que discrimina é a chave de 50
 * com "57" nas posições 21 e 22, que caem dentro da inscrição do prestador. Todas as chaves são fabricadas.
 */
import { chaveNfseValida, digitoDaChave, partesDaChaveNfse, tipoDoDocumento } from "@/lib/emporio/nfe/chave";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) {
    console.log(`  ✅ ${nome}`);
  } else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)}`}`);
  }
}

const comDigito = (base: string) => base + digitoDaChave(base);

/** cUF, AAMM, CNPJ, modelo, série, número, tpEmis, cNF. */
const chave44 = (modelo: string) => comDigito(`35` + `2612` + `11222333000181` + modelo + `001` + `000000123` + `1` + `00000042`);

const partes = {
  municipio: "3550308",
  ambGer: "2",
  tipoInscricao: "2",
  inscricao: "11222333000181",
  numero: "0000000000123",
  aamm: "2612",
  codigo: "000000042",
};
const chave50 = (troca: Partial<typeof partes> = {}) => {
  const p = { ...partes, ...troca };
  return comDigito(p.municipio + p.ambGer + p.tipoInscricao + p.inscricao + p.numero + p.aamm + p.codigo);
};

console.log("🧾 M268: Módulo 39 (Meu Empório), o tipo do documento pelo tamanho da chave (Q571, Q572)\n");

const nfe = chave44("55");
const cte = chave44("57");
const nfse = chave50();
check("as chaves fabricadas têm 44, 44 e 50", nfe.length === 44 && cte.length === 44 && nfse.length === 50);

check("44 com modelo 55 é NF-e", tipoDoDocumento(nfe) === "nfe", tipoDoDocumento(nfe));
check("44 com modelo 57 é CT-e", tipoDoDocumento(cte) === "cte", tipoDoDocumento(cte));
check("50 é NFS-e", tipoDoDocumento(nfse) === "nfse", tipoDoDocumento(nfse));

const com57 = chave50({ inscricao: "12345678000579" });
check("a chave do caso discriminante tem 57 nas posições 21 e 22", com57.slice(20, 22) === "57", com57.slice(20, 22));
check("50 com 57 nas posições 21 e 22 continua NFS-e", tipoDoDocumento(com57) === "nfse", tipoDoDocumento(com57));

check("vazia é NF-e, sem lançar", tipoDoDocumento("") === "nfe");
check("texto solto é NF-e, sem lançar", tipoDoDocumento("abc") === "nfe");
check("43 caracteres com modelo 57 é NF-e, sem lançar", tipoDoDocumento(cte.slice(0, 43)) === "nfe");

check("a chave de 50 fabricada é válida", chaveNfseValida(nfse));
const digitoTrocado = nfse.slice(0, 49) + ((Number(nfse[49]) + 1) % 10);
check("dígito trocado não vale", !chaveNfseValida(digitoTrocado));
check("tamanho 44 não vale", !chaveNfseValida(nfe));
check("letra no município não vale, mesmo com o dígito certo", !chaveNfseValida(chave50({ municipio: "35A0308" })));
check("minúscula na inscrição não vale, mesmo com o dígito certo", !chaveNfseValida(chave50({ inscricao: "12abc345000188" })));
check("inscrição alfanumérica em maiúscula com o dígito certo vale", chaveNfseValida(chave50({ inscricao: "12ABC345000188" })));

const lidas = partesDaChaveNfse(nfse);
const esperadas = { ...partes, dv: nfse.slice(49) };
for (const [nome, valor] of Object.entries(esperadas)) {
  const lido = lidas[nome as keyof typeof lidas];
  check(`partes: ${nome} com ${valor.length} caracteres`, lido === valor, lido);
}
check("são oito trechos", Object.keys(lidas).length === 8, Object.keys(lidas));

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
