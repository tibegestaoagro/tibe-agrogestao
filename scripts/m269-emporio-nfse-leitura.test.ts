/**
 * M269: Módulo 39 (Empório), Q573 a Q579: o leitor puro da NFS-e do padrão nacional (sem banco).
 * Roda: `npm run test:m269` (precisa do `openssl` no PATH: gera a PKI de teste na hora).
 *
 * 1 pareceNfse; 2 leitura feliz; 3 recusas dos dados; 4 assinatura e certificado; 5 troca do trecho
 * assinado; 6 forma do arquivo; 7 pessoa física, BOM e descrição longa; 8 a NF-e e o CT-e não afrouxam.
 */
import { X509Certificate } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import { C14N_10, C14N_EXC, C14N_EXC_COMENTARIOS, conferirAssinatura } from "../src/lib/emporio/nfe/assinatura";
import { certificadoDoSistemaNacionalDaNfse } from "../src/lib/emporio/nfe/certificado";
import { lerCte } from "../src/lib/emporio/nfe/ler-cte";
import { NS_DSIG, lerNfe } from "../src/lib/emporio/nfe/ler-nfe";
import { NS_NFSE, lerNfse, pareceNfse } from "../src/lib/emporio/nfe/ler-nfse";
import { montarCteXml } from "./_cte-de-teste";
import {
  DIGEST_FIXO,
  cnpjDeTeste,
  cpfDeTeste,
  criarPkiDeTeste,
  desinstalarPkiDeTeste,
  folhaDoPacote,
  instalarPkiDeTeste,
  limparPkiDeTeste,
  montarNfeXml,
  type Folha,
} from "./_nfe-de-teste";
import { PRESTADOR_DE_TESTE, TOMADOR_DE_TESTE, assinarElemento, assinarNfse, chaveNfseDeTeste, montarNfseXml, type OpcoesNfse } from "./_nfse-de-teste";

const j = (x: unknown) => JSON.stringify(x);
let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const EMIT = PRESTADOR_DE_TESTE.cnpj;
const OUTRO = cnpjDeTeste("99887766");
const FRASE_Q574 = "Esta nota de serviço não foi assinada pelo sistema nacional da NFS-e.";
const FRASE_Q575 =
  "Esta nota foi gerada pelo sistema da prefeitura. O Tibé ainda lê só a nota do sistema nacional: lance como despesa avulsa em A pagar.";

const ler = (content: string, opcoes?: { aceitarAssinaturaNaoOficial?: boolean }, file_name = "nota.xml") => lerNfse({ file_name, content }, opcoes);
const codigo = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.code as string));

/** Confere o código, o 422, o campo e que a frase não fala de NF-e, CT-e nem fornecedor. */
function recusa(nome: string, content: string, code: string, trecho?: string, opcoes?: { aceitarAssinaturaNaoOficial?: boolean }) {
  const r = ler(content, opcoes);
  if (r.ok) return check(`${nome}: ${code}`, false, "aceitou");
  check(
    `${nome}: ${code}`,
    r.code === code && r.status === 422 && r.field === "file" && !/NF-e|CT-e|fornecedor/i.test(r.message) && (!trecho || r.message.includes(trecho)),
    `${r.code} (${r.field}): ${r.message}`,
  );
}

async function main() {
  console.log("🌱 M269: Módulo 39 (Empório), Q573 a Q579: o leitor da NFS-e nacional\n");
  const pki = criarPkiDeTeste(EMIT, OUTRO);
  try {
    instalarPkiDeTeste(pki);
    const xml = (op: OpcoesNfse = {}, folha: Folha = pki.nfse, canonicalizacao?: string) => assinarNfse(folha, { canonicalizacao })(montarNfseXml(op).xml);
    const boa = xml();
    const aceite = { aceitarAssinaturaNaoOficial: true };

    console.log("1. pareceNfse");
    {
      const nfe = montarNfeXml({ emitente: { cnpj: EMIT, nome: "X" }, destinatario: { cnpj: OUTRO }, itens: [{ valor: 100 }] }).xml;
      const cte = montarCteXml({ emitente: { cnpj: EMIT, nome: "X" } }).xml;
      check("a fabricada é NFS-e", pareceNfse(boa));
      check("com BOM e comentário antes da raiz", pareceNfse(`\uFEFF<?xml version="1.0"?>\n<!-- <a> -->\n<NFSe xmlns="${NS_NFSE}"/>`));
      check("raiz com prefixo", pareceNfse(`<n:NFSe xmlns:n="${NS_NFSE}"></n:NFSe>`));
      check("com DOCTYPE, segue para o leitor de NFS-e recusar", pareceNfse(`<!DOCTYPE x [<!ENTITY a "b">]>${boa.replace(/^<\?xml[^>]*\?>/, "")}`));
      check("nfeProc não é", !pareceNfse(nfe));
      check("cteProc não é", !pareceNfse(cte));
      check("NFSe de outro namespace não é", !pareceNfse('<NFSe xmlns="http://www.abrasf.org.br/nfse.xsd"/>') && !pareceNfse("<NFSe/>"));
      check("NFSe sem prefixo, com o namespace só num prefixo, não é", !pareceNfse(`<NFSe xmlns:n="${NS_NFSE}"/>`));
      check("outra raiz no namespace da NFS-e não é", !pareceNfse(`<DPS xmlns="${NS_NFSE}"/>`));
      check("texto solto não é", !pareceNfse("isto nao e xml") && !pareceNfse("<") && !pareceNfse("<!-- sem fim") && !pareceNfse("") && !pareceNfse("<NFSe xmlns=>"));
      check("o que não é texto não é, e não lança", !pareceNfse(undefined as unknown as string));
    }

    console.log("\n2. leitura feliz");
    {
      const { chave } = montarNfseXml();
      const r = ler(boa);
      check("aceita", r.ok, r.ok ? undefined : `${r.code}: ${r.message}`);
      if (r.ok) {
        const d = r.data;
        check("chave de 50, número, série e nDFSe", d.chave === chave && d.chave.length === 50 && d.numero === 1234 && d.serie === 900 && d.documento_nacional === "5550001");
        check("valores em centavos", d.valor_servico === 48000 && d.valor_liquido === 48000, `${d.valor_servico} ${d.valor_liquido}`);
        check("datas e competência", d.emitida_em.toISOString() === "2026-11-10T13:30:00.000Z" && d.autorizada_em.toISOString() === "2026-11-10T13:31:00.000Z" && d.competencia === "2026-11-01");
        check(
          "emitente",
          j(d.emitente) ===
            j({ documento: EMIT, tipo: "cnpj", nome: PRESTADOR_DE_TESTE.nome, ie: null, endereco: { logradouro: "Rua Inventada", numero: "7", complemento: null, bairro: "Centro", cidade: "Cidade Alfa", uf: "SP", cep: "01000000" } }),
          j(d.emitente),
        );
        check("tomador", j(d.tomador) === j({ documento: TOMADOR_DE_TESTE.cnpj, tipo: "cnpj", nome: TOMADOR_DE_TESTE.nome }), j(d.tomador));
        check("código, natureza, descrição e informações", d.codigo_do_servico === "140101" && d.natureza === "Servico inventado de manutencao" && d.descricao === "Manutencao inventada de sistema" && d.informacoes === "Informacao inventada");
        check("assinatura oficial e origem", d.assinatura_oficial && d.origem === "xml_assinado" && d.certificado_emissor.includes("AC Intermediaria de Teste Tibe"));
      }
      const retida = ler(xml({ servico: "1000.00", liquido: "938.50" }));
      check("com retenção: valor_liquido 93850", retida.ok && retida.data.valor_servico === 100000 && retida.data.valor_liquido === 93850, codigo(retida));
      const extra = ler(xml({ extra: "<IBSCBS><x>1</x></IBSCBS>" }));
      check("grupo desconhecido é ignorado", extra.ok, codigo(extra));
      const maior = ler(xml({ numero: "2147483647" }));
      check("o maior número que cabe na coluna entra", maior.ok && maior.data.numero === 2147483647, codigo(maior));
      for (const [nome, c] of [["c14n 1.0", C14N_10], ["exc-c14n sem comentários", C14N_EXC]]) {
        const rc = ler(xml({}, pki.nfse, c));
        check(`assinada com ${nome}: aceita`, rc.ok, codigo(rc));
      }
      // A do prestador, dentro da DPS, existe na nota real e não é conferida (Q573): aqui nem é uma assinatura de verdade.
      const deDentro = montarNfseXml().xml.replace("</infDPS></DPS>", `</infDPS><Signature xmlns="${NS_DSIG}"><SignatureValue>AAAA</SignatureValue></Signature></DPS>`);
      const rd = ler(assinarNfse(pki.nfse)(deDentro));
      check("com a assinatura do prestador na DPS: aceita, sem conferi-la", rd.ok && deDentro.includes("<Signature"), codigo(rd));
    }

    console.log("\n3. recusas dos dados");
    {
      const { chave } = montarNfseXml();
      recusa("nota de teste", xml({ tpAmb: "2" }), "NFSE_TESTE");
      recusa("gerada pela prefeitura", xml({ ambGer: "1" }), "NFSE_PREFEITURA", FRASE_Q575);
      recusa("situação 101", xml({ cStat: "101" }), "NFSE_SITUACAO", "101");
      recusa("chave com dígito errado", xml({ chave: `${chave.slice(0, 49)}${(Number(chave[49]) + 1) % 10}` }), "NFSE_CHAVE");
      recusa("chave com outra inscrição", xml({ chave: chaveNfseDeTeste({ inscricao: OUTRO, tipo: "2", numero: "1234" }) }), "NFSE_CHAVE");
      recusa("chave com outro número", xml({ chave: chaveNfseDeTeste({ inscricao: EMIT, tipo: "2", numero: "1235" }) }), "NFSE_CHAVE");
      recusa("sem tomador", xml({ tomador: null }), "NFSE_SEM_TOMADOR");
      recusa("tomador sem documento", xml({ tomador: { nome: "Sem Documento" } }), "NFSE_SEM_TOMADOR");
      recusa("tomador com CNPJ inválido", xml({ tomador: { cnpj: "11111111111111" } }), "NFSE_SEM_TOMADOR");
      recusa("número acima da coluna", xml({ numero: "2147483648" }), "NFSE_NUMERO");
      recusa("série com letra", xml({ serie: "A1" }), "NFSE_NUMERO");
      recusa("emitente com CNPJ inválido", xml({ emitente: { cnpj: `${EMIT.slice(0, 13)}${(Number(EMIT[13]) + 1) % 10}` } }), "NFSE_EMITENTE");
      recusa("emitente sem nome", xml({ emitente: { cnpj: EMIT, nome: " " } }), "NFSE_EMITENTE");
      recusa("líquido maior que o serviço", xml({ servico: "480.00", liquido: "480.01" }), "NFSE_VALOR");
      recusa("líquido zero", xml({ liquido: "0.00" }), "NFSE_VALOR");
      recusa("líquido negativo", xml({ liquido: "-1.00" }), "NFSE_VALOR", "vLiq");
      recusa("valor ilegível", xml({ servico: "480,00", liquido: "480.00" }), "NFSE_VALOR", "vServ");
    }

    console.log("\n4. assinatura e certificado");
    {
      const adulterada = boa.replace("<vLiq>480.00</vLiq>", "<vLiq>480.01</vLiq>");
      check("a troca aconteceu", adulterada !== boa);
      recusa("um caractere trocado depois de assinar", adulterada, "NFE_ASSINATURA");
      recusa("o mesmo, com o aceite", adulterada, "NFE_ASSINATURA", undefined, aceite);
      const naDps = boa.replace("<vServ>480.00</vServ>", "<vServ>980.00</vServ>");
      check("a troca na DPS aconteceu", naDps !== boa);
      recusa("valor trocado dentro da DPS", naDps, "NFE_ASSINATURA");
      const semAssinatura = montarNfseXml().xml;
      recusa("sem Signature", semAssinatura, "NFSE_SEM_ASSINATURA");
      const semCom = ler(semAssinatura, aceite);
      check("sem Signature não oferece aceite, nem com ele", !semCom.ok && semCom.code === "NFSE_SEM_ASSINATURA" && semCom.details === undefined, j(semCom));
      const soDentro = assinarElemento(pki.emitente, { elemento: "infDPS", pai: "DPS", canonicalizacao: C14N_10 })(semAssinatura);
      recusa("só com a assinatura do prestador, a de dentro", soDentro, "NFSE_SEM_ASSINATURA");
      const assinatura = /<Signature [\s\S]*<\/Signature>/.exec(boa)![0];
      recusa("duas Signature na raiz", boa.replace("</NFSe>", `${assinatura}</NFSe>`), "NFSE_ESTRUTURA");
      recusa("Signature do infDPS posta na raiz", assinarElemento(pki.nfse, { elemento: "infDPS", pai: "NFSe", canonicalizacao: C14N_EXC_COMENTARIOS })(semAssinatura), "NFE_ASSINATURA");

      recusa("e-CNPJ válido do pacote", xml({}, pki.emitente), "NFE_CERTIFICADO_OUTRO", FRASE_Q574);
      recusa("e-CNPJ válido do pacote, com o aceite", xml({}, pki.emitente), "NFE_CERTIFICADO_OUTRO", FRASE_Q574, aceite);
      const vencida = folhaDoPacote(pki, "nfsevencida", "APP00000.PRODUCAO.NFSE.GOV.BR", [], "20200101000000Z", "20210101000000Z");
      recusa("titular certo e certificado vencido no dhProc", xml({}, vencida), "NFE_CERTIFICADO_VENCIDO", undefined, aceite);

      const fora = xml({}, pki.nfseFora);
      const r = ler(fora);
      check("fora do pacote: NFE_ASSINATURA_NAO_OFICIAL com pode_aceitar", !r.ok && r.code === "NFE_ASSINATURA_NAO_OFICIAL" && r.field === "file" && r.details?.pode_aceitar === true, j(r));
      const com = ler(fora, aceite);
      check("com o aceite, entra como não oficial", com.ok && com.data.assinatura_oficial === false, codigo(com));

      const sistema = (f: Folha) => certificadoDoSistemaNacionalDaNfse(new X509Certificate(f.certPem));
      check("titular do sistema nacional", sistema(pki.nfse) && !sistema(pki.emitente) && !sistema(pki.semCn));
      check("em minúscula também vale", sistema(folhaDoPacote(pki, "minuscula", "app1.nfse.gov.br")));
      const impostores: [string, string, string[]][] = [
        ["sem o ponto antes", "FALSANFSE.GOV.BR", []],
        ["com o domínio no meio", "APP.NFSE.GOV.BR.EMPRESA.COM", []],
        ["com o domínio só no O=", "EMPRESA COMUM", ["O=APP.NFSE.GOV.BR"]],
        ["razão social que termina no domínio", "EMPRESA COMUM APP.NFSE.GOV.BR", []],
      ];
      impostores.forEach(([nome, cn, dn], i) => {
        const f = folhaDoPacote(pki, `impostor${i}`, cn, dn);
        check(`titular ${nome} não é do sistema nacional`, !sistema(f), new X509Certificate(f.certPem).subject);
      });
      // O Node escreve o RDN composto numa linha só: o CN não termina no domínio, o OU é que termina.
      const composto = { subject: "CN=EMPRESA + OU=APP.NFSE.GOV.BR" } as X509Certificate;
      const doisCn = { subject: "CN=EMPRESA\nCN=APP.NFSE.GOV.BR" } as X509Certificate;
      check("RDN composto e dois CN não são", !certificadoDoSistemaNacionalDaNfse(composto) && !certificadoDoSistemaNacionalDaNfse(doisCn));
    }

    console.log("\n5. troca do trecho assinado (nenhum dado sai do que não foi assinado)");
    {
      const real = /<infNFSe [\s\S]*<\/infNFSe>/.exec(boa)![0];
      const falso = real.replace("<vLiq>480.00</vLiq>", "<vLiq>1.00</vLiq>");
      check("a montagem trocou o valor", falso !== real);
      const outroId = falso.replace(/Id="NFS\d{50}"/, `Id="NFS${chaveNfseDeTeste({ inscricao: EMIT, tipo: "2", numero: "9" })}"`);
      const ataques: [string, string][] = [
        ["segundo infNFSe com o mesmo Id, antes", boa.replace(real, `${falso}${real}`)],
        ["segundo infNFSe com o mesmo Id, depois", boa.replace(real, `${real}${falso}`)],
        ["falso no lugar e o assinado embrulhado", boa.replace(real, `${falso}<Extra>${real}</Extra>`)],
        ["segundo infNFSe com outro Id, antes", boa.replace(real, `${outroId}${real}`)],
        ["segundo infNFSe em outro namespace", boa.replace(real, `<x:infNFSe xmlns:x="urn:x"/>${real}`)],
        ["o assinado fora do lugar, dentro de outro elemento", boa.replace(real, `<Extra>${real}</Extra>`)],
        ["o mesmo Id em outro elemento", boa.replace(real, `${real}<Extra Id="${/Id="(NFS\d{50})"/.exec(real)![1]}"/>`)],
        ["o mesmo valor num atributo com prefixo", boa.replace(real, `${real}<Extra xmlns:w="urn:w" w:qualquer="${/Id="(NFS\d{50})"/.exec(real)![1]}"/>`)],
      ];
      for (const [nome, ataque] of ataques) {
        check(`montagem: ${nome}`, ataque !== boa);
        recusa(nome, ataque, "NFSE_ESTRUTURA");
      }

      // Segunda defesa, sem a trava da estrutura: a assinatura sozinha nunca devolve o falso.
      for (const [nome, ataque] of ataques.slice(0, 4)) {
        const doc = new DOMParser().parseFromString(ataque, "text/xml");
        const sig = Array.from(doc.getElementsByTagNameNS(NS_DSIG, "Signature"))[0] as unknown as Element;
        const a = conferirAssinatura(ataque, sig, /Id="(NFS\d{50})"/.exec(real)![1], new Set([C14N_10, C14N_EXC, C14N_EXC_COMENTARIOS]));
        check(`assinatura sozinha: ${nome}`, !a.ok || (a.data.assinado.includes("<vLiq>480.00</vLiq>") && !a.data.assinado.includes("<vLiq>1.00</vLiq>")));
      }

      // O que está fora do infNFSe não é assinado: pode entrar, mas nunca vira dado.
      const solto = ler(boa.replace(real, `<emit><CNPJ>${OUTRO}</CNPJ><xNome>Impostor</xNome></emit><valores><vLiq>1.00</vLiq></valores>${real}`));
      check("blocos soltos na raiz não viram dado", solto.ok && solto.data.emitente.documento === EMIT && solto.data.valor_liquido === 48000, solto.ok ? String(solto.data.valor_liquido) : solto.code);

      // Prefixo: a nota inteira com `n:` vale igual, e o mesmo nome em outro namespace não é lido.
      const comPrefixo = montarNfseXml().xml.replace(/<(\/?)([A-Za-z])/g, "<$1n:$2").replace("xmlns=", "xmlns:n=");
      const rp = ler(assinarNfse(pki.nfse)(comPrefixo));
      check("nota com prefixo de namespace: aceita", rp.ok && rp.data.valor_liquido === 48000, codigo(rp));
      const estranho = ler(xml({ extra: `<x:valores xmlns:x="urn:x"><x:vLiq>1.00</x:vLiq></x:valores>` }));
      check("valores de outro namespace não são lidos", estranho.ok && estranho.data.valor_liquido === 48000, codigo(estranho));
    }

    console.log("\n6. forma do arquivo");
    {
      const nomeRuim = ler(boa, undefined, "nota.pdf");
      check("nome sem .xml: NFE_NAO_XML em file_name, como na NF-e e no CT-e", !nomeRuim.ok && nomeRuim.code === "NFE_NAO_XML" && nomeRuim.field === "file_name");
      recusa("DOCTYPE no começo", `<!DOCTYPE x>${boa}`, "NFE_DTD");
      recusa("maior que 1 MB", `${boa}<!--${"a".repeat(1_100_000)}-->`, "FILE_TOO_LARGE");
      recusa("XML quebrado", "<NFSe><infNFSe></NFSe>", "NFSE_ILEGIVEL");
      recusa("raiz de outro namespace", '<NFSe xmlns="http://www.abrasf.org.br/nfse.xsd"/>', "NFSE_ESTRUTURA");
      recusa("infNFSe sem Id", `<NFSe xmlns="${NS_NFSE}"><infNFSe/></NFSe>`, "NFSE_ESTRUTURA");
    }

    console.log("\n7. pessoa física, BOM e descrição longa");
    {
      const cpf = cpfDeTeste("111222333");
      const r = ler(xml({ emitente: { cpf, nome: "Prestador Pessoa Fisica" } }));
      check("prestador com CPF: aceita, tipo cpf", r.ok && r.data.emitente.tipo === "cpf" && r.data.emitente.documento === cpf, codigo(r));
      const t = ler(xml({ tomador: { cpf, nome: "Tomador Pessoa Fisica" } }));
      check("tomador com CPF: aceita, tipo cpf", t.ok && t.data.tomador.tipo === "cpf" && t.data.tomador.documento === cpf, codigo(t));
      check("BOM no começo do arquivo: aceita", ler(`\uFEFF${boa}`).ok);
      const linha = "Servico inventado de manutencao, linha longa.\n";
      const descricao = `${linha.repeat(50).slice(0, 1999)}.`;
      const longa = ler(xml({ descricao }));
      check("descrição de 2.000 caracteres com quebra de linha volta inteira", descricao.length === 2000 && longa.ok && longa.data.descricao === descricao, codigo(longa));
    }

    console.log("\n8. a NF-e e o CT-e não afrouxam");
    {
      const digest = (x: string) => x.replace(`<digVal>${DIGEST_FIXO}</digVal>`, `<digVal>${/<DigestValue>([^<]+)<\/DigestValue>/.exec(x)![1]}</digVal>`);
      const semSignature = (x: string) => x.replace(/<Signature [\s\S]*?<\/Signature>/, "");
      const cte = semSignature(montarCteXml({ emitente: { cnpj: EMIT, nome: "Transportadora Inventada" } }).xml);
      const nfe = semSignature(montarNfeXml({ emitente: { cnpj: EMIT, nome: "Loja Inventada" }, destinatario: { cnpj: OUTRO }, itens: [{ valor: 100 }] }).xml);
      const assinar = (x: string, elemento: string, pai: string, canonicalizacao: string, transform?: string) =>
        digest(assinarElemento(pki.emitente, { elemento, pai, canonicalizacao, transform })(x));
      const casos: [string, string, string | undefined, string][] = [
        ["c14n 1.0 (o controle)", C14N_10, undefined, "OK"],
        ["exc-c14n com comentários", C14N_EXC_COMENTARIOS, undefined, "NFE_ASSINATURA"],
        ["exc-c14n", C14N_EXC, undefined, "NFE_ASSINATURA"],
        ["exc-c14n só no Transform", C14N_10, C14N_EXC, "NFE_ASSINATURA"],
        ["exc-c14n só no SignedInfo", C14N_EXC, C14N_10, "NFE_ASSINATURA"],
      ];
      for (const [nome, canon, transform, esperado] of casos) {
        const c = codigo(lerCte({ file_name: "cte.xml", content: assinar(cte, "infCte", "CTe", canon, transform) }));
        check(`CT-e com ${nome}: ${esperado}`, c === esperado, c);
        const n = codigo(lerNfe({ file_name: "nota.xml", content: assinar(nfe, "infNFe", "NFe", canon, transform) }));
        check(`NF-e com ${nome}: ${esperado}`, n === esperado, n);
      }
    }
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M269 passou" : `\n❌ M269: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
