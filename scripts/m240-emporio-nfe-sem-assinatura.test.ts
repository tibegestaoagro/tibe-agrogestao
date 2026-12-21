/**
 * M240: Módulo 39 (Empório), Notas recebidas, F2a: o XML sem assinatura (remontado por site de
 * consulta) é uma recusa PRÓPRIA (`NFE_SEM_ASSINATURA`), distinta da falta de protocolo.
 * Roda: `npm run test:m240` (precisa do `openssl` no PATH: gera a PKI de teste na hora; sem banco).
 *
 * 1 o remontado, com e sem o aceite das não oficiais; 2 a falta de protocolo vence; 3 o que
 * continua como estava (assinado, não oficial, dois Signature).
 */
import { lerNfe } from "../src/lib/emporio/nfe/ler-nfe";
import {
  assinarCom,
  cnpjDeTeste,
  criarPkiDeTeste,
  desinstalarPkiDeTeste,
  instalarPkiDeTeste,
  limparPkiDeTeste,
  montarNfeRemontadaXml,
  montarNfeXml,
  type OpcoesNfe,
} from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const EMIT = cnpjDeTeste("11223344");
const OUTRO = cnpjDeTeste("99887766");
const DEST = cnpjDeTeste("55667788");

function op(over: Partial<OpcoesNfe> = {}): OpcoesNfe {
  return {
    emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio Ltda", ie: "123456789" },
    destinatario: { cnpj: DEST },
    itens: [{ valor: 10000 }, { valor: 2550, quantidade: "3.0000", valor_unitario: "8.5000" }],
    ...over,
  };
}
const ler = (xml: string, opcoes?: { aceitarAssinaturaNaoOficial?: boolean }) => lerNfe({ file_name: "nota.xml", content: xml }, opcoes);
const codigo = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.code as string));

async function main() {
  console.log("🧾 M240: Módulo 39 (Empório), Notas recebidas, F2a: XML sem assinatura x sem protocolo\n");
  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRO);
  try {
    instalarPkiDeTeste(pki);

    const { xml: remontado } = montarNfeRemontadaXml(op());

    console.log("0. o XML sintético tem mesmo a forma do arquivo remontado");
    check("não tem Signature", !remontado.includes("<Signature"));
    check("protNFe vem antes de NFe", remontado.indexOf("<protNFe") > -1 && remontado.indexOf("<protNFe") < remontado.indexOf("<NFe>"));
    check("infNFe sem atributos, com Id e versao como elementos", remontado.includes("<infNFe><Id>NFe") && remontado.includes("<versao>4.00</versao>") && !/<infNFe\s+[A-Za-z]/.test(remontado));
    check("det sem atributo nItem, com <nItem>", !/<det\s+nItem=/.test(remontado) && remontado.includes("<det><nItem>1</nItem>"));
    check("avulsa e infAdic antes do primeiro det", remontado.indexOf("<avulsa>") < remontado.indexOf("<det>") && remontado.indexOf("<infAdic>") < remontado.indexOf("<det>"));
    check("emit com CRT 4 e protNFe sem digVal", remontado.includes("<CRT>4</CRT>") && !remontado.includes("digVal"));

    console.log("\n1. o remontado: NFE_SEM_ASSINATURA, com e sem o aceite das não oficiais");
    {
      const sem = ler(remontado);
      check("sem aceite: NFE_SEM_ASSINATURA, 422, campo file", !sem.ok && sem.code === "NFE_SEM_ASSINATURA" && sem.status === 422 && sem.field === "file", codigo(sem));
      check("nunca NFE_SEM_PROTOCOLO", codigo(sem) !== "NFE_SEM_PROTOCOLO");
      check("details é undefined nesta parte (F2a)", !sem.ok && sem.details === undefined, JSON.stringify(!sem.ok && sem.details));
      check("a mensagem fala do XML original e do site de consulta", !sem.ok && sem.message.includes("assinatura") && sem.message.includes("site de consulta") && sem.message.includes("fornecedor"), !sem.ok ? sem.message : "");
      const com = ler(remontado, { aceitarAssinaturaNaoOficial: true });
      check("com o aceite das não oficiais: continua NFE_SEM_ASSINATURA, 422, campo file", !com.ok && com.code === "NFE_SEM_ASSINATURA" && com.status === 422 && com.field === "file", codigo(com));
      check("o aceite não oficial não muda nem o details", !com.ok && com.details === undefined);
      const aceiteFalso = ler(remontado, { aceitarAssinaturaNaoOficial: false });
      check("com aceite explicitamente false: o mesmo", codigo(aceiteFalso) === "NFE_SEM_ASSINATURA");
    }

    console.log("\n2. sem protNFe, a falta de protocolo vence");
    {
      const semProt = remontado.replace(/<protNFe[\s\S]*<\/protNFe>/, "");
      check("o remontado sem protNFe é de fato diferente", semProt !== remontado && !semProt.includes("<protNFe"));
      check("sem protNFe: NFE_SEM_PROTOCOLO", codigo(ler(semProt)) === "NFE_SEM_PROTOCOLO", codigo(ler(semProt)));
      check("sem protNFe, mesmo com o aceite: NFE_SEM_PROTOCOLO", codigo(ler(semProt, { aceitarAssinaturaNaoOficial: true })) === "NFE_SEM_PROTOCOLO");
      // o ramo "sem Signature" não pode ser alcançável por XML que nem tem a forma de nfeProc
      const soNfe = remontado.replace(/<nfeProc[^>]*>/, "").replace("</nfeProc>", "").replace(/<protNFe[\s\S]*<\/protNFe>/, "");
      check("NFe solta, sem nfeProc: NFE_SEM_PROTOCOLO", codigo(ler(soNfe)) === "NFE_SEM_PROTOCOLO", codigo(ler(soNfe)));
      const dois = remontado.replace("</NFe>", `${/<infNFe>[\s\S]*<\/infNFe>/.exec(remontado)![0]}</NFe>`);
      check("dois infNFe: NFE_SEM_PROTOCOLO (a forma errada vence a falta de assinatura)", codigo(ler(dois)) === "NFE_SEM_PROTOCOLO", codigo(ler(dois)));
    }

    console.log("\n3. o que continua como estava");
    {
      const assinada = montarNfeXml({ ...op(), assinar: assinarCom(pki.emitente) }).xml;
      const r = ler(assinada);
      check("a nota assinada de verdade segue lida, oficial", r.ok && r.data.assinatura_oficial === true && r.data.totais.nota === 12550, codigo(r));

      const naoOficial = montarNfeXml({ ...op(), assinar: assinarCom(pki.foraDoPacote) }).xml;
      const sem = ler(naoOficial);
      check("assinatura fora da ICP sem aceite: NFE_ASSINATURA_NAO_OFICIAL com pode_aceitar", !sem.ok && sem.code === "NFE_ASSINATURA_NAO_OFICIAL" && sem.details?.pode_aceitar === true, codigo(sem));
      const com = ler(naoOficial, { aceitarAssinaturaNaoOficial: true });
      check("e com o aceite passa, não oficial", com.ok && com.data.assinatura_oficial === false, codigo(com));

      const sig = assinada.match(/<Signature[\s\S]*<\/Signature>/)![0];
      check("dois Signature continua NFE_SEM_PROTOCOLO", codigo(ler(assinada.replace("</NFe>", `${sig}</NFe>`))) === "NFE_SEM_PROTOCOLO");

      // lado ausente: tirar a assinatura da nota assinada vira SEM_ASSINATURA, e só isso a distingue
      const tirada = assinada.replace(/<Signature[\s\S]*<\/Signature>/, "");
      check("a mesma nota assinada, sem a Signature: NFE_SEM_ASSINATURA", codigo(ler(tirada)) === "NFE_SEM_ASSINATURA", codigo(ler(tirada)));
      check("e a assinada com a Signature NÃO cai nela", codigo(ler(assinada)) === "OK");
    }
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M240 passou" : `\n❌ M240: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  desinstalarPkiDeTeste();
  console.error(e);
  process.exit(1);
});
