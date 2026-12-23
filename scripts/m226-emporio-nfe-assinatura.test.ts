/**
 * M226: Módulo 39 (Empório), Onda B1: assinatura XMLDSig e certificado ICP-Brasil da NF-e.
 * Roda: `npm run test:m226` (precisa do `openssl` no PATH: gera a PKI de teste na hora).
 *
 * 1 nota assinada pela folha do emitente; 2 valor trocado depois de assinar; 3 autoridade fora
 * do pacote; 4 folha vencida; 5 folha de outra empresa; 6 Reference e KeyInfo; 7 signature
 * wrapping; 8 sem o certificado de teste e em produção; 8b o caminho do certificado de teste (Q570); 9 o pacote real; 10 CNPJ no certificado;
 * 11 cadeia fora da ICP-Brasil e o aceite; 12 emitente CPF (e-CPF e Secretaria da Fazenda).
 */
import { X509Certificate } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import { conferirAssinatura } from "../src/lib/emporio/nfe/assinatura";
import { carregarPacoteIcp, certificadoDaSefaz, conferirCertificado, cnpjDoCertificado, cpfDoCertificado } from "../src/lib/emporio/nfe/certificado";
import { NS_DSIG, NS_NFE, lerNfe, lerEstrutura } from "../src/lib/emporio/nfe/ler-nfe";
import {
  assinarCom,
  cnpjDeTeste,
  criarPkiDeTeste,
  desinstalarPkiDeTeste,
  instalarPkiDeTeste,
  intermediariaAntigaVencida,
  limparPkiDeTeste,
  montarNfeXml,
  type Folha,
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

function nota(f: Folha, over: Partial<OpcoesNfe> = {}): string {
  return montarNfeXml({
    emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio Ltda", ie: "123456789" },
    destinatario: { cnpj: DEST },
    itens: [{ valor: 10000 }],
    assinar: assinarCom(f),
    ...over,
  }).xml;
}
const ler = (xml: string) => lerNfe({ file_name: "nota.xml", content: xml });
const codigo = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.code as string));

async function main() {
  console.log("🌱 M226: Módulo 39 (Empório), Onda B1: assinatura e certificado\n");
  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRO);
  try {
    instalarPkiDeTeste(pki);

    console.log("1. nota assinada pela folha do emitente");
    const boa = nota(pki.emitente);
    {
      const r = ler(boa);
      check("aceita", r.ok, r.ok ? undefined : `${r.code}: ${r.message}`);
      if (r.ok) {
        check("certificado_emissor é o da intermediária de teste", r.data.certificado_emissor!.includes("AC Intermediaria de Teste Tibe"), r.data.certificado_emissor ?? "");
        check("o valor lido é o da nota", r.data.totais.nota === 10000 && r.data.emitente.documento === EMIT && r.data.assinatura_oficial === true);
      }
    }

    console.log("\n2. valor trocado depois de assinado");
    {
      const adulterada = boa.replace("<vProd>100.00</vProd>", "<vProd>1.00</vProd>");
      check("a troca aconteceu", adulterada !== boa);
      check("vProd do item trocado: NFE_ASSINATURA", codigo(ler(adulterada)) === "NFE_ASSINATURA");
      const total = boa.replace("<vNF>100.00</vNF>", "<vNF>1.00</vNF>");
      check("vNF trocado: NFE_ASSINATURA", total !== boa && codigo(ler(total)) === "NFE_ASSINATURA");
    }

    console.log("\n3. autoridade fora do pacote");
    {
      const r = ler(nota(pki.foraDoPacote));
      check("NFE_ASSINATURA_NAO_OFICIAL", codigo(r) === "NFE_ASSINATURA_NAO_OFICIAL", codigo(r));
      check("traz o emissor em details", !r.ok && typeof r.details?.emissor === "string" && String(r.details.emissor).includes("EMPRESA DE TESTE fora"));
    }

    console.log("\n4. folha vencida na data da emissão");
    check("NFE_CERTIFICADO_VENCIDO", codigo(ler(nota(pki.vencida))) === "NFE_CERTIFICADO_VENCIDO");

    console.log("\n4b. intermediária renovada com a mesma chave e o mesmo sujeito (uma vencida, outra válida na data)");
    {
      // A vencida vem ANTES no pacote: sem preferir a que vale na data, a primeira que fecha cadeia dá VENCIDO falso.
      instalarPkiDeTeste(pki, intermediariaAntigaVencida(pki));
      const r = ler(boa);
      check("a nota é aceita pela intermediária que vale na data", r.ok, r.ok ? undefined : `${r.code}: ${r.message}`);
      check("a folha vencida continua vencida", codigo(ler(nota(pki.vencida))) === "NFE_CERTIFICADO_VENCIDO");
      instalarPkiDeTeste(pki);
    }

    console.log("\n5. folha válida de outra empresa");
    check("NFE_CERTIFICADO_OUTRO", codigo(ler(nota(pki.outraEmpresa))) === "NFE_CERTIFICADO_OUTRO");

    console.log("\n6. Reference e KeyInfo");
    {
      const outroId = boa.replace(/URI="#NFe(\d{44})"/, 'URI="#NFeOutro"');
      check("Reference para outro Id: NFE_ASSINATURA", outroId !== boa && codigo(ler(outroId)) === "NFE_ASSINATURA");
      const cert = /<X509Certificate>([^<]+)<\/X509Certificate>/.exec(boa)![1];
      const dois = boa.replace("</X509Data>", `<X509Certificate>${cert}</X509Certificate></X509Data>`);
      check("KeyInfo com dois certificados: NFE_ASSINATURA", dois !== boa && codigo(ler(dois)) === "NFE_ASSINATURA");
      const semKey = boa.replace(/<KeyInfo>[\s\S]*?<\/KeyInfo>/, "");
      check("sem KeyInfo: NFE_ASSINATURA", semKey !== boa && codigo(ler(semKey)) === "NFE_ASSINATURA");
      const md5 = boa.replace("xmldsig#rsa-sha1", "xmldsig-more#rsa-md5");
      check("algoritmo de assinatura fora da lista: NFE_ASSINATURA", md5 !== boa && codigo(ler(md5)) === "NFE_ASSINATURA");
    }

    console.log("\n7. signature wrapping");
    {
      // O infNFe assinado vai para dentro de um elemento extra; um infNFe falso, com o mesmo Id
      // e outro vNF, fica no lugar.
      const real = /<infNFe [\s\S]*?<\/infNFe>/.exec(boa)![0];
      const falso = real.replace("<vNF>100.00</vNF>", "<vNF>1.00</vNF>");
      const embrulhada = boa.replace(real, `${falso}<Extra>${real}</Extra>`);
      check("montagem do ataque", embrulhada.includes("<Extra>") && embrulhada.includes("<vNF>1.00</vNF>"));
      const r = ler(embrulhada);
      check("lerNfe recusa (a estrutura já exige um único infNFe)", !r.ok, r.ok ? `aceitou com vNF ${r.data.totais.nota}` : undefined);
      check("nunca com o valor do falso", !r.ok || r.data.totais.nota === 10000);

      // Segunda defesa, sem a trava da estrutura: a assinatura sozinha, sobre o documento do ataque.
      const doc = new DOMParser().parseFromString(embrulhada, "text/xml");
      const nfe = doc.getElementsByTagNameNS(NS_NFE, "NFe")[0];
      const sig = Array.from(doc.getElementsByTagNameNS(NS_DSIG, "Signature")).find((s) => s.parentNode === nfe) as unknown as Element;
      const id = /Id="(NFe\d{44})"/.exec(real)![1];
      const a = conferirAssinatura(embrulhada, sig, id);
      console.log(`     conferirAssinatura sozinha sobre o ataque: ${a.ok ? "aceitou" : `recusou com ${a.code}`}`);
      check(
        "sozinha: recusa ou devolve só o trecho assinado (vNF 100.00)",
        !a.ok || (a.data.assinado.includes("<vNF>100.00</vNF>") && !a.data.assinado.includes("<vNF>1.00</vNF>")),
      );
      // A mesma nota sem ataque confere: a prova acima não é falso negativo.
      const est = lerEstrutura(boa);
      check("a nota sem ataque confere na mesma função", est.ok && conferirAssinatura(boa, est.data.signature, id).ok);
    }

    console.log("\n8. sem o certificado de teste e em produção");
    {
      desinstalarPkiDeTeste();
      const r = ler(boa);
      check("sem o certificado de teste: NFE_ASSINATURA_NAO_OFICIAL", codigo(r) === "NFE_ASSINATURA_NAO_OFICIAL", codigo(r));
      instalarPkiDeTeste(pki);
      check("com o certificado de volta: aceita", ler(boa).ok);
      const env = process.env as Record<string, string | undefined>;
      const antes = env.NODE_ENV;
      env.NODE_ENV = "production";
      try {
        check("NODE_ENV=production ignora o certificado instalado: NFE_ASSINATURA_NAO_OFICIAL", codigo(ler(boa)) === "NFE_ASSINATURA_NAO_OFICIAL");
      } finally {
        if (antes === undefined) delete env.NODE_ENV;
        else env.NODE_ENV = antes;
      }
    }

    console.log("\n8b. o caminho do certificado de teste (variável e arquivo fixo)");
    {
      const env = process.env as Record<string, string | undefined>;
      const fixo = path.join(process.cwd(), ".tibe-icp-teste.pem");
      // O arquivo fixo pode ser o de um cenário em uso no `next dev`: volta como estava.
      const fixoAntes = existsSync(fixo) ? readFileSync(fixo) : null;
      const pem = `${pki.raizPem}\n${pki.intermediariaPem}\n`;
      const outroCaminho = path.join(pki.dir, "pacote-pela-variavel.pem");
      const varAntes = env.TIBE_ICP_TESTE;
      const nodeAntes = env.NODE_ENV;
      const emProducao = (): string => {
        env.NODE_ENV = "production";
        try {
          return codigo(ler(boa));
        } finally {
          if (nodeAntes === undefined) delete env.NODE_ENV;
          else env.NODE_ENV = nodeAntes;
        }
      };
      try {
        rmSync(fixo, { force: true });
        writeFileSync(outroCaminho, pem);
        env.TIBE_ICP_TESTE = outroCaminho;
        check("fora de produção, o certificado da variável é aceito", ler(boa).ok);
        const pelaVariavel = emProducao();
        check("NODE_ENV=production com a variável definida: NFE_ASSINATURA_NAO_OFICIAL", pelaVariavel === "NFE_ASSINATURA_NAO_OFICIAL", pelaVariavel);

        delete env.TIBE_ICP_TESTE;
        writeFileSync(fixo, pem);
        check("sem a variável, o arquivo fixo é lido", ler(boa).ok);
        const peloFixo = emProducao();
        check("NODE_ENV=production com o arquivo fixo: NFE_ASSINATURA_NAO_OFICIAL", peloFixo === "NFE_ASSINATURA_NAO_OFICIAL", peloFixo);

        writeFileSync(fixo, "arquivo de um cenario\n");
        instalarPkiDeTeste(pki);
        const proprio = env.TIBE_ICP_TESTE ?? "";
        check("a suíte instala um arquivo só dela (com o pid)", path.basename(proprio) === `.tibe-icp-teste-${process.pid}.pem` && existsSync(proprio), proprio);
        check("com o arquivo próprio, a nota é aceita", ler(boa).ok);
        desinstalarPkiDeTeste();
        check("desinstalar apaga o próprio e limpa a variável", proprio !== "" && !existsSync(proprio) && env.TIBE_ICP_TESTE === undefined);
        check("o arquivo fixo fica como estava", existsSync(fixo) && readFileSync(fixo, "utf8") === "arquivo de um cenario\n");
      } finally {
        if (varAntes === undefined) delete env.TIBE_ICP_TESTE;
        else env.TIBE_ICP_TESTE = varAntes;
        if (fixoAntes === null) rmSync(fixo, { force: true });
        else writeFileSync(fixo, fixoAntes);
        instalarPkiDeTeste(pki);
      }
    }

    console.log("\n9. o pacote real");
    {
      desinstalarPkiDeTeste();
      const pacote = carregarPacoteIcp();
      check("mais de 50 certificados", pacote.length > 50, String(pacote.length));
      check("todos são X509Certificate", pacote.every((c) => c instanceof X509Certificate));
    }

    console.log("\n10. o CNPJ dentro do certificado");
    {
      check("otherName 2.16.76.1.3.3 do emitente", cnpjDoCertificado(new X509Certificate(pki.emitente.certPem)) === EMIT);
      check("otherName da outra empresa", cnpjDoCertificado(new X509Certificate(pki.outraEmpresa.certPem)) === OUTRO);
      check("certificado sem CNPJ (a raiz) dá null", cnpjDoCertificado(new X509Certificate(pki.raizPem)) === null);

      instalarPkiDeTeste(pki);
      // (a) otherName com o CNPJ do emitente e CN terminando em outro CNPJ: vale o otherName.
      check("otherName=A e CN=...:B dá A", cnpjDoCertificado(new X509Certificate(pki.otherNameVence.certPem)) === EMIT);
      const a = ler(nota(pki.otherNameVence));
      check("lerNfe aceita a nota do emitente A assinada com ele", a.ok, codigo(a));
      // (b) otherName ilegível (5 caracteres) e CN com o CNPJ do emitente: nunca cai no CN.
      check("otherName ilegível e CN=...:B dá null", cnpjDoCertificado(new X509Certificate(pki.otherNameIlegivel.certPem)) === null);
      const b = ler(nota(pki.otherNameIlegivel));
      check("lerNfe da nota do emitente B assinada com ele: NFE_CERTIFICADO_OUTRO", codigo(b) === "NFE_CERTIFICADO_OUTRO", codigo(b));
    }

    console.log("\n11. cadeia fora da ICP-Brasil (cópia do FSist) e o aceite");
    {
      const aceita = { aceitarAssinaturaNaoOficial: true };
      const fsist = nota(pki.foraDoPacote);
      const sem = ler(fsist);
      check("sem o aceite: NFE_ASSINATURA_NAO_OFICIAL com emissor e pode_aceitar", !sem.ok && sem.code === "NFE_ASSINATURA_NAO_OFICIAL" && sem.details?.pode_aceitar === true && String(sem.details?.emissor).includes("EMPRESA DE TESTE fora"), codigo(sem));
      check("a mensagem cita quem assinou", !sem.ok && sem.message.includes("EMPRESA DE TESTE fora"));
      const com = lerNfe({ file_name: "nota.xml", content: fsist }, aceita);
      check("com o aceite: lê, assinatura_oficial false e emissor", com.ok && com.data.assinatura_oficial === false && com.data.certificado_emissor!.includes("EMPRESA DE TESTE fora"), codigo(com));
      const adulterada = fsist.replace("<vProd>100.00</vProd>", "<vProd>1.00</vProd>");
      const rAdu = lerNfe({ file_name: "nota.xml", content: adulterada }, aceita);
      check("valor trocado depois de assinado, mesmo com o aceite: NFE_ASSINATURA", adulterada !== fsist && codigo(rAdu) === "NFE_ASSINATURA", codigo(rAdu));
      const rVenc = lerNfe({ file_name: "nota.xml", content: nota(pki.vencida) }, aceita);
      check("cadeia oficial com certificado vencido, mesmo com o aceite: NFE_CERTIFICADO_VENCIDO", codigo(rVenc) === "NFE_CERTIFICADO_VENCIDO", codigo(rVenc));
      const rOutra = lerNfe({ file_name: "nota.xml", content: nota(pki.outraEmpresa) }, aceita);
      check("cadeia oficial de outro CNPJ, mesmo com o aceite: NFE_CERTIFICADO_OUTRO", codigo(rOutra) === "NFE_CERTIFICADO_OUTRO", codigo(rOutra));
      const rOk = lerNfe({ file_name: "nota.xml", content: boa }, aceita);
      check("cadeia oficial boa com o aceite: segue oficial", rOk.ok && rOk.data.assinatura_oficial === true);
    }

    console.log("\n11b. certificado ilegível (a assinatura falha antes numa nota inteira: chama a conferência direto)");
    {
      const ilegivel = conferirCertificado("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----", new Date("2026-11-10T13:30:00Z"), EMIT, carregarPacoteIcp());
      check("PEM inválido: NFE_CERTIFICADO com 'Avise o suporte', mesmo com o aceite", !ilegivel.ok && ilegivel.code === "NFE_CERTIFICADO" && ilegivel.message.includes("Avise o suporte"), codigo(ilegivel));
      const comAceite = conferirCertificado("lixo", new Date("2026-11-10T13:30:00Z"), EMIT, carregarPacoteIcp(), true);
      check("com o aceite continua NFE_CERTIFICADO", codigo(comAceite) === "NFE_CERTIFICADO", codigo(comAceite));
    }

    console.log("\n12. emitente CPF");
    {
      const CPF = pki.cpfEmitente.cnpj;
      const emitenteCpf = { cpf: CPF, nome: "Produtor Ficticio" };
      const rCpf = ler(nota(pki.cpfEmitente, { emitente: emitenteCpf }));
      check("e-CPF do mesmo CPF: aceita, tipo cpf", rCpf.ok && rCpf.data.emitente.documento === CPF && rCpf.data.emitente.tipo === "cpf", codigo(rCpf));
      check("cpfDoCertificado lê o CPF depois do nascimento", cpfDoCertificado(new X509Certificate(pki.cpfEmitente.certPem)) === CPF);
      const rOutro = ler(nota(pki.cpfOutro, { emitente: emitenteCpf }));
      check("e-CPF de outro CPF: NFE_CERTIFICADO_OUTRO", codigo(rOutro) === "NFE_CERTIFICADO_OUTRO", codigo(rOutro));
      const rCnpj = ler(nota(pki.emitente, { emitente: emitenteCpf }));
      check("certificado e-CNPJ para nota de CPF: NFE_CERTIFICADO_OUTRO", codigo(rCnpj) === "NFE_CERTIFICADO_OUTRO", codigo(rCnpj));
      const rSefaz = ler(nota(pki.sefaz, { emitente: emitenteCpf }));
      check("nota avulsa assinada pela Secretaria da Fazenda (cadeia oficial): aceita", rSefaz.ok && rSefaz.data.assinatura_oficial === true, codigo(rSefaz));
      check("certificadoDaSefaz: só o titular da Fazenda", certificadoDaSefaz(new X509Certificate(pki.sefaz.certPem)) && !certificadoDaSefaz(new X509Certificate(pki.emitente.certPem)) && !certificadoDaSefaz(new X509Certificate(pki.cpfOutro.certPem)));
      const rSefazFora = ler(nota(pki.foraDoPacote, { emitente: emitenteCpf }));
      check("a Sefaz só vale com cadeia oficial: fora do pacote pede o aceite", codigo(rSefazFora) === "NFE_ASSINATURA_NAO_OFICIAL", codigo(rSefazFora));
      const rSefazCnpj = ler(nota(pki.sefaz));
      check("certificado da Fazenda não vale para emitente CNPJ: NFE_CERTIFICADO_OUTRO", codigo(rSefazCnpj) === "NFE_CERTIFICADO_OUTRO", codigo(rSefazCnpj));
    }
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M226 passou" : `\n❌ M226: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  desinstalarPkiDeTeste();
  console.error(e);
  process.exit(1);
});
