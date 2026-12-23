/**
 * M256: Módulo 39 (Empório), Q549: o leitor puro do CT-e (sem banco).
 * Roda: `npx tsx scripts/m256-emporio-cte-leitura.test.ts` (precisa do `openssl` no PATH).
 *
 * 1 pareceCte; 2 leitura feliz por papel do tomador; 3 recusas; 4 assinatura, protocolo e
 * certificado; 5 forma do arquivo.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lerCte, pareceCte } from "../src/lib/emporio/nfe/ler-cte";
import { assinarCte, montarCteXml, partesPadrao, type OpcoesCte } from "./_cte-de-teste";
import {
  cnpjDeTeste,
  cpfDeTeste,
  criarPkiDeTeste,
  instalarPkiDeTeste,
  limparPkiDeTeste,
  montarNfeXml,
  type Folha,
} from "./_nfe-de-teste";

const j = (x: unknown) => JSON.stringify(x);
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
const PARTES = partesPadrao();

const ler = (content: string, opcoes?: { aceitarAssinaturaNaoOficial?: boolean }, file_name = "cte.xml") =>
  lerCte({ file_name, content }, opcoes);

/** Confere o código, o campo e que a frase fala de CT-e, nunca de nota. */
function recusa(nome: string, content: string, code: string, trecho?: string) {
  const r = ler(content);
  if (r.ok) return check(`${nome}: ${code}`, false, "aceitou");
  const campo = code === "NFE_NAO_XML" ? "file_name" : "file";
  check(
    `${nome}: ${code}`,
    r.code === code && r.status === 422 && r.field === campo && !/\bnota\b|NF-?e\b|fornecedor/i.test(r.message) && (!trecho || r.message.includes(trecho)),
    `${r.code} (${r.field}): ${r.message}`,
  );
}

async function main() {
  console.log("🌱 M256: Módulo 39 (Empório), Q549: o leitor do CT-e\n");
  const arquivoIcp = path.join(process.cwd(), ".tibe-icp-teste.pem");
  // O arquivo é dividido com as outras suítes da NF-e: o que já estava nele volta no fim.
  const antes = existsSync(arquivoIcp) ? readFileSync(arquivoIcp, "utf8") : null;
  const pki = criarPkiDeTeste(EMIT, OUTRO);
  try {
    instalarPkiDeTeste(pki, antes ?? "");
    const base = (over: Partial<OpcoesCte> = {}, folha: Folha = pki.emitente): OpcoesCte => ({
      emitente: { cnpj: EMIT, nome: "Transportadora Inventada Ltda" },
      assinar: assinarCte(folha),
      ...over,
    });
    const xml = (over: Partial<OpcoesCte> = {}, folha?: Folha) => montarCteXml(base(over, folha)).xml;
    const chaveNfe = montarNfeXml({ emitente: { cnpj: OUTRO, nome: "Loja Inventada" }, destinatario: { cnpj: EMIT }, itens: [{ valor: 100 }] }).chave;

    console.log("1. pareceCte");
    {
      const nfe = montarNfeXml({ emitente: { cnpj: EMIT, nome: "X" }, destinatario: { cnpj: OUTRO }, itens: [{ valor: 100 }] }).xml;
      check("CT-e é CT-e", pareceCte(xml()));
      check("com BOM e comentário antes da raiz", pareceCte(`\uFEFF<?xml version="1.0"?>\n<!-- a --> <!-- b -->\n<cteProc xmlns="http://www.portalfiscal.inf.br/cte"/>`));
      check("com DOCTYPE, segue para o leitor de CT-e recusar", pareceCte('<!DOCTYPE x [<!ENTITY a "b">]><cteProc/>'));
      check("raiz com prefixo", pareceCte('<c:CTe xmlns:c="http://www.portalfiscal.inf.br/cte"/>'));
      check("NF-e não é", !pareceCte(nfe));
      check("lixo não é", !pareceCte("isto nao e xml") && !pareceCte("<") && !pareceCte("<!-- sem fim") && !pareceCte("<html><body/></html>"));
      check("vazio e não texto não são", !pareceCte("") && !pareceCte(undefined as unknown as string));
    }

    console.log("\n2. leitura feliz");
    {
      const { xml: x, chave } = montarCteXml(base({ chavesNfe: [chaveNfe, chaveNfe], observacoes: "Entregar pela manha" }));
      const r = ler(x);
      check("aceita", r.ok, r.ok ? undefined : `${r.code}: ${r.message}`);
      if (r.ok) {
        const d = r.data;
        check("chave, número, série, protocolo", d.chave === chave && d.numero === 123 && d.serie === 1 && d.protocolo === "135260000000002" && d.digest.length > 10);
        check("datas", d.emitida_em.toISOString() === "2026-11-10T13:30:00.000Z" && d.autorizada_em?.toISOString() === "2026-11-10T13:31:00.000Z");
        check("natureza e CFOP", d.natureza_operacao === "PRESTACAO DE TRANSPORTE" && d.cfop === "5353");
        check("emitente", d.emitente.documento === EMIT && d.emitente.tipo === "cnpj" && d.emitente.endereco.cidade === "Cidade Alfa", j(d.emitente));
        check("valor em centavos", d.valor_total === 35075, String(d.valor_total));
        check("municípios e nomes", d.municipio_origem === "Cidade Alfa/SP" && d.municipio_destino === "Cidade Beta/MG" && d.remetente_nome === PARTES.remetente!.nome && d.destinatario_nome === PARTES.destinatario!.nome);
        check("chaves de NF-e sem repetir", j(d.chaves_nfe) === j([chaveNfe]), j(d.chaves_nfe));
        check("observações", d.observacoes === "Entregar pela manha");
        check("certificado", d.assinatura_oficial && d.origem === "xml_assinado" && d.certificado_emissor.includes("AC Intermediaria de Teste Tibe"));
      }
      const semExtras = ler(xml({ cStat: "150" }));
      check("cStat 150, sem observações nem NF-e", semExtras.ok && semExtras.data.observacoes === null && semExtras.data.chaves_nfe.length === 0);
    }
    const papeis = [
      ["0", "remetente", PARTES.remetente!],
      ["1", "expedidor", PARTES.expedidor!],
      ["2", "recebedor", PARTES.recebedor!],
      ["3", "destinatario", PARTES.destinatario!],
    ] as const;
    for (const [toma, papel, p] of papeis) {
      const r = ler(xml({ toma }));
      check(`tomador ${papel}`, r.ok && j(r.data.tomador) === j({ documento: p.cnpj, tipo: "cnpj", nome: p.nome, papel }), j(r.ok ? r.data.tomador : r));
    }
    {
      const cpf = cpfDeTeste("111222333");
      const r = ler(xml({ toma4: { cpf, nome: "Terceiro Inventado" } }));
      check("tomador outro (toma4, CPF)", r.ok && j(r.data.tomador) === j({ documento: cpf, tipo: "cpf", nome: "Terceiro Inventado", papel: "outro" }), j(r.ok ? r.data.tomador : r));
      const c = ler(xml({ toma4: { cnpj: OUTRO, nome: "Terceiro Ltda" } }));
      check("tomador outro (toma4, CNPJ)", c.ok && c.data.tomador.documento === OUTRO && c.data.tomador.papel === "outro");
    }

    console.log("\n3. recusas");
    recusa("modelo 67", xml({ mod: "67" }), "CTE_OS");
    recusa("raiz cteOSProc", '<cteOSProc xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00"/>', "CTE_OS");
    recusa("modelo 64", xml({ mod: "64" }), "CTE_MODELO");
    recusa("complementar", xml({ tpCTe: "1" }), "CTE_TIPO", "complementar");
    recusa("anulação", xml({ tpCTe: "2" }), "CTE_TIPO", "anulação");
    recusa("substituição", xml({ tpCTe: "3" }), "CTE_TIPO", "substituição");
    recusa("raiz cteSimpProc", '<cteSimpProc xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00"/>', "CTE_TIPO", "simplificado");
    recusa("denegado", xml({ cStat: "110" }), "CTE_NAO_AUTORIZADO");
    recusa("homologação", xml({ tpAmb: "2" }), "CTE_HOMOLOGACAO");
    recusa("sem protCTe", xml().replace(/<protCTe[\s\S]*<\/protCTe>/, ""), "CTE_SEM_PROTOCOLO");
    recusa("CTe solto, sem cteProc", /<CTe>[\s\S]*<\/CTe>/.exec(xml())![0].replace("<CTe>", '<CTe xmlns="http://www.portalfiscal.inf.br/cte">'), "CTE_SEM_PROTOCOLO");
    recusa("versão 3.00", xml({ versao: "3.00" }), "CTE_VERSAO");
    recusa("infCte 3.00 dentro de cteProc 4.00", xml({ versao: "3.00" }).replace('cte" versao="3.00"', 'cte" versao="4.00"'), "CTE_VERSAO");
    recusa("sem toma", xml({ semTomador: true }), "CTE_SEM_TOMADOR");
    recusa("toma3 aponta para bloco ausente", xml({ toma: "1", expedidor: null }), "CTE_SEM_TOMADOR");
    recusa("toma4 sem documento", xml({ toma4: { nome: "Sem Documento" } }), "CTE_SEM_TOMADOR");
    recusa("toma fora de 0 a 3", xml({ toma: "9" }), "CTE_SEM_TOMADOR");
    recusa("sem vTPrest", xml({ vTPrest: null }), "CTE_VALOR");
    recusa("vTPrest zero", xml({ vTPrest: "0.00" }), "CTE_VALOR");
    recusa("vTPrest negativo", xml({ vTPrest: "-1.00" }), "CTE_VALOR");
    recusa("data impossível", xml({ dhEmi: "2026-02-30T10:00:00-03:00" }), "CTE_VALOR", "dhEmi");

    console.log("\n4. assinatura, protocolo e certificado");
    {
      const boa = xml();
      const adulterada = boa.replace("<vTPrest>350.75</vTPrest>", "<vTPrest>1.00</vTPrest>");
      check("a troca aconteceu", adulterada !== boa);
      recusa("valor trocado depois de assinar", adulterada, "NFE_ASSINATURA");
      recusa("sem assinatura", boa.replace(/<Signature [\s\S]*?<\/Signature>/, ""), "CTE_SEM_ASSINATURA");
      const sem = ler(boa.replace(/<Signature [\s\S]*?<\/Signature>/, ""), { aceitarAssinaturaNaoOficial: true });
      check("sem assinatura não oferece aceite", !sem.ok && sem.details === undefined, j(sem));
      recusa("digest do protocolo diferente", boa.replace(/<digVal>[^<]*<\/digVal>/, "<digVal>b3V0cm8tZGlnZXN0LWRlLXRlc3Rl</digVal>"), "CTE_PROTOCOLO_OUTRA");
      recusa("protocolo de outra chave", xml({ chCTeProtocolo: montarCteXml(base({ numero: 999 })).chave }), "CTE_PROTOCOLO_OUTRA");
      recusa("chave de outro documento", xml({ documentoNaChave: OUTRO }), "CTE_CHAVE");
      recusa("certificado de outra empresa", xml({}, pki.outraEmpresa), "NFE_CERTIFICADO_OUTRO");
      recusa("certificado vencido", xml({}, pki.vencida), "NFE_CERTIFICADO_VENCIDO");
      const fora = xml({}, pki.foraDoPacote);
      recusa("fora da ICP-Brasil", fora, "NFE_ASSINATURA_NAO_OFICIAL");
      const aceito = ler(fora, { aceitarAssinaturaNaoOficial: true });
      check("com aceite, entra marcada como não oficial", aceito.ok && aceito.data.assinatura_oficial === false);
    }

    console.log("\n5. forma do arquivo");
    {
      const nomeRuim = ler(xml(), undefined, "cte.pdf");
      check("nome sem .xml", !nomeRuim.ok && nomeRuim.code === "NFE_NAO_XML" && nomeRuim.field === "file_name");
      recusa("DOCTYPE", `<!DOCTYPE x>${xml()}`, "NFE_DTD");
      recusa("maior que 1 MB", `${xml()}<!--${"a".repeat(1_100_000)}-->`, "FILE_TOO_LARGE");
      recusa("XML quebrado", "<cteProc><CTe></cteProc>", "CTE_ILEGIVEL");
    }
  } finally {
    if (antes === null) rmSync(arquivoIcp, { force: true });
    else writeFileSync(arquivoIcp, antes);
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M256 passou" : `\n❌ M256: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
