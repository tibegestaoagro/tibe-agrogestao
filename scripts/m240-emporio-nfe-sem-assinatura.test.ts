/**
 * M240: Módulo 39 (Empório), Notas recebidas, F2a e F2b: o XML sem assinatura (remontado por site de
 * consulta) é uma recusa PRÓPRIA (`NFE_SEM_ASSINATURA`), distinta da falta de protocolo; na F2b ele
 * passa a ser lido quando o usuário aceita (`aceitarSemAssinatura`), e o leitor devolve natOp,
 * transportadora e informações complementares (Q512, Q519).
 * Roda: `npm run test:m240` (precisa do `openssl` no PATH: gera a PKI de teste na hora; sem banco).
 *
 * 1 o remontado, com e sem o aceite das não oficiais; 2 a falta de protocolo vence; 3 o que
 * continua como estava (assinado, não oficial, dois Signature); 4 o remontado COM o aceite é lido;
 * 5 as recusas que o aceite não apaga; 6 o atalho não vale no XML assinado e os dois aceites são
 * independentes; 7 transportadora e informações complementares (Q519, nunca recusam); 8 natOp.
 */
import { digitoDaChave } from "../src/lib/emporio/nfe/chave";
import { lerNfe } from "../src/lib/emporio/nfe/ler-nfe";
import {
  assinarCom,
  cnpjDeTeste,
  cpfDeTeste,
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
const ler = (xml: string, opcoes?: { aceitarAssinaturaNaoOficial?: boolean; aceitarSemAssinatura?: boolean }) => lerNfe({ file_name: "nota.xml", content: xml }, opcoes);
const codigo = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.code as string));

async function main() {
  console.log("🧾 M240: Módulo 39 (Empório), Notas recebidas, F2a e F2b: XML sem assinatura, aceite, transportadora e natOp\n");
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
      check("details traz pode_aceitar: true (F2b: o aceite existe)", !sem.ok && sem.details?.pode_aceitar === true, JSON.stringify(!sem.ok && sem.details));
      check("a mensagem fala do XML original e do site de consulta", !sem.ok && sem.message.includes("assinatura") && sem.message.includes("site de consulta") && sem.message.includes("fornecedor"), !sem.ok ? sem.message : "");
      const com = ler(remontado, { aceitarAssinaturaNaoOficial: true });
      check("com o aceite das não oficiais: continua NFE_SEM_ASSINATURA, 422, campo file", !com.ok && com.code === "NFE_SEM_ASSINATURA" && com.status === 422 && com.field === "file", codigo(com));
      check("o aceite não oficial não libera o remontado: o details segue oferecendo o aceite certo", !com.ok && com.details?.pode_aceitar === true);
      const aceiteFalso = ler(remontado, { aceitarAssinaturaNaoOficial: false });
      check("com aceite explicitamente false: o mesmo", codigo(aceiteFalso) === "NFE_SEM_ASSINATURA");
    }

    console.log("\n2. sem protNFe, a falta de protocolo vence");
    {
      const semProt = remontado.replace(/<protNFe[\s\S]*<\/protNFe>/, "");
      check("o remontado sem protNFe é de fato diferente", semProt !== remontado && !semProt.includes("<protNFe"));
      check("sem protNFe: NFE_SEM_PROTOCOLO", codigo(ler(semProt)) === "NFE_SEM_PROTOCOLO", codigo(ler(semProt)));
      check("sem protNFe, mesmo com o aceite: NFE_SEM_PROTOCOLO", codigo(ler(semProt, { aceitarAssinaturaNaoOficial: true })) === "NFE_SEM_PROTOCOLO");
      check("sem protNFe, mesmo com o aceite do sem assinatura: NFE_SEM_PROTOCOLO", codigo(ler(semProt, { aceitarSemAssinatura: true })) === "NFE_SEM_PROTOCOLO", codigo(ler(semProt, { aceitarSemAssinatura: true })));
      check("sem protNFe, NFE_SEM_PROTOCOLO não oferece aceite", (() => { const r = ler(semProt, { aceitarSemAssinatura: true }); return !r.ok && r.details?.pode_aceitar !== true; })());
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

    const aceita = (xml: string) => ler(xml, { aceitarSemAssinatura: true });
    const NATOP = "Compra para comercializacao inventada";

    console.log("\n4. o remontado COM o aceite de sem assinatura é lido (F2b, Q512)");
    {
      const { xml: rem } = montarNfeRemontadaXml(op({ natOp: NATOP }));
      const r = aceita(rem);
      check("é lido (ok)", r.ok, codigo(r));
      check("origem xml_sem_assinatura", r.ok && r.data.origem === "xml_sem_assinatura", r.ok ? r.data.origem : codigo(r));
      check("assinatura_oficial é false", r.ok && r.data.assinatura_oficial === false);
      check("certificado_emissor é null (não há certificado)", r.ok && r.data.certificado_emissor === null);
      check("2 itens, numerados pelo elemento nItem (1 e 2)", r.ok && r.data.itens.length === 2 && r.data.itens[0].numero === 1 && r.data.itens[1].numero === 2, r.ok ? JSON.stringify(r.data.itens.map((i) => i.numero)) : "");
      check("item 1: valor 10000; item 2: 3 x 8,5 = 2550", r.ok && r.data.itens[0].valor === 10000 && r.data.itens[1].valor === 2550 && r.data.itens[1].quantidade === "3.0000" && r.data.itens[1].valor_unitario === "8.5000");
      check("totais batem: produtos 12550 e nota 12550", r.ok && r.data.totais.produtos === 12550 && r.data.totais.nota === 12550, r.ok ? JSON.stringify(r.data.totais) : "");
      check("emitente e destinatário", r.ok && r.data.emitente.documento === EMIT && r.data.emitente.nome === "Fornecedor Ficticio Ltda" && r.data.destinatario_cnpj === DEST);
      check("o natOp do XML vem em natureza_operacao", r.ok && r.data.natureza_operacao === NATOP, r.ok ? String(r.data.natureza_operacao) : "");
      const comDup = aceita(montarNfeRemontadaXml(op({ duplicatas: [{ numero: "001", vencimento: "2026-12-10", valor: 12550 }] })).xml);
      check("as duplicatas do remontado também vêm", comDup.ok && comDup.data.duplicatas.length === 1 && comDup.data.duplicatas[0].valor === 12550, codigo(comDup));
      const aceiteFalso = ler(rem, { aceitarSemAssinatura: false });
      check("aceite explicitamente false: continua NFE_SEM_ASSINATURA com pode_aceitar", !aceiteFalso.ok && aceiteFalso.code === "NFE_SEM_ASSINATURA" && aceiteFalso.details?.pode_aceitar === true);
    }

    console.log("\n5. as recusas que o aceite NÃO apaga (o protocolo e a chave seguem exigidos)");
    {
      const outraChave = `${"1".repeat(43)}${digitoDaChave("1".repeat(43))}`;
      const base = montarNfeRemontadaXml(op()).xml;
      check("chNFe do protocolo diferente da chave: NFE_PROTOCOLO_OUTRA", codigo(aceita(montarNfeRemontadaXml(op({ chNFeProtocolo: outraChave })).xml)) === "NFE_PROTOCOLO_OUTRA", codigo(aceita(montarNfeRemontadaXml(op({ chNFeProtocolo: outraChave })).xml)));
      check("cStat 110: NFE_NAO_AUTORIZADA", codigo(aceita(montarNfeRemontadaXml(op({ cStat: "110" })).xml)) === "NFE_NAO_AUTORIZADA");
      check("cStat 150 (autorizada fora de prazo) passa", aceita(montarNfeRemontadaXml(op({ cStat: "150" })).xml).ok);
      check("chave que não confere com os campos (nNF mudado): NFE_CHAVE", codigo(aceita(base.replace("<nNF>1234</nNF>", "<nNF>1235</nNF>"))) === "NFE_CHAVE", codigo(aceita(base.replace("<nNF>1234</nNF>", "<nNF>1235</nNF>"))));
      check("dhEmi em outro mês: NFE_CHAVE", codigo(aceita(base.replace("2026-11-10T10:30:00-03:00", "2026-12-10T10:30:00-03:00"))) === "NFE_CHAVE");
      check("homologação (tpAmb 2): NFE_HOMOLOGACAO", codigo(aceita(montarNfeRemontadaXml(op({ tpAmb: "2" })).xml)) === "NFE_HOMOLOGACAO");
      check("modelo 65: NFE_MODELO", codigo(aceita(montarNfeRemontadaXml(op({ mod: "65" })).xml)) === "NFE_MODELO");
      const semProt = base.replace(/<protNFe[\s\S]*<\/protNFe>/, "");
      check("sem protNFe: NFE_SEM_PROTOCOLO", codigo(aceita(semProt)) === "NFE_SEM_PROTOCOLO");
      const dois = base.replace("</NFe>", `${/<infNFe>[\s\S]*<\/infNFe>/.exec(base)![0]}</NFe>`);
      check("dois infNFe: NFE_SEM_PROTOCOLO", codigo(aceita(dois)) === "NFE_SEM_PROTOCOLO", codigo(aceita(dois)));
      const semNProt = base.replace(/<nProt>[^<]*<\/nProt>/, "");
      check("sem o número do protocolo: recusa (o protocolo é o que dá fé à nota)", !aceita(semNProt).ok);
    }

    console.log("\n6. o atalho NÃO vale no XML assinado, e os dois aceites são independentes");
    {
      const assinada = montarNfeXml({ ...op(), assinar: assinarCom(pki.emitente) }).xml;
      const idElemento = assinada.replace(/<infNFe Id="(NFe\d{44})" versao="4.00">/, "<infNFe><Id>$1</Id><versao>4.00</versao>");
      const nItemElemento = assinada.replace(/<det nItem="(\d+)">/g, "<det><nItem>$1</nItem>");
      check("as deformações de fato mudaram o XML", idElemento !== assinada && nItemElemento !== assinada && idElemento.includes("<Id>NFe") && nItemElemento.includes("<det><nItem>1</nItem>"));
      check("assinada com Id como elemento: recusada, com e sem o aceite", !ler(idElemento).ok && !ler(idElemento, { aceitarSemAssinatura: true }).ok, codigo(ler(idElemento, { aceitarSemAssinatura: true })));
      check("assinada com nItem como elemento: recusada, com e sem o aceite", !ler(nItemElemento).ok && !ler(nItemElemento, { aceitarSemAssinatura: true }).ok, codigo(ler(nItemElemento, { aceitarSemAssinatura: true })));
      check("o aceite do sem assinatura não vira origem xml_sem_assinatura numa nota com Signature", (() => {
        const r = ler(assinada, { aceitarSemAssinatura: true });
        return r.ok && r.data.origem === "xml_assinado" && r.data.assinatura_oficial === true && typeof r.data.certificado_emissor === "string";
      })());
      const digestTroca = assinada.replace(/<digVal>[^<]*<\/digVal>/, "<digVal>outro=</digVal>");
      check("assinada com digVal diferente: NFE_PROTOCOLO_OUTRA, mesmo com o aceite (digVal segue exigido no assinado)", codigo(ler(digestTroca, { aceitarSemAssinatura: true })) === "NFE_PROTOCOLO_OUTRA", codigo(ler(digestTroca, { aceitarSemAssinatura: true })));
      const semDigVal = assinada.replace(/<digVal>[^<]*<\/digVal>/, "");
      check("assinada sem digVal: recusada, mesmo com o aceite", !ler(semDigVal, { aceitarSemAssinatura: true }).ok);

      const naoOficial = montarNfeXml({ ...op(), assinar: assinarCom(pki.foraDoPacote) }).xml;
      const r1 = ler(naoOficial, { aceitarSemAssinatura: true });
      check("o aceite do sem assinatura NÃO libera a assinatura não oficial", !r1.ok && r1.code === "NFE_ASSINATURA_NAO_OFICIAL" && r1.details?.pode_aceitar === true, codigo(r1));
      const r2 = ler(remontado, { aceitarAssinaturaNaoOficial: true });
      check("e o aceite da não oficial NÃO libera o sem assinatura (o inverso)", !r2.ok && r2.code === "NFE_SEM_ASSINATURA");
      const r3 = ler(remontado, { aceitarAssinaturaNaoOficial: true, aceitarSemAssinatura: true });
      check("os dois aceites juntos leem o remontado como sem assinatura", r3.ok && r3.data.origem === "xml_sem_assinatura" && r3.data.assinatura_oficial === false, codigo(r3));
    }

    console.log("\n7. transportadora e informações complementares (Q519): nos dois modos, e nunca recusam");
    {
      const CNPJ_TRANSP = cnpjDeTeste("44332211");
      const comTransp = { modFrete: "1", nome: "Transportadora Inventada Ltda", cnpj: CNPJ_TRANSP };
      const assinado = (over: Partial<OpcoesNfe>) => ler(montarNfeXml({ ...op(over), assinar: assinarCom(pki.emitente) }).xml);
      const semAss = (over: Partial<OpcoesNfe>) => aceita(montarNfeRemontadaXml(op(over)).xml);
      for (const [rotulo, lerModo] of [["assinado", assinado], ["sem assinatura", semAss]] as const) {
        const r = lerModo({ transportadora: comTransp, infAdFisco: "Texto do fisco inventado", infCpl: "Complemento inventado" });
        check(`${rotulo}: nome, CNPJ e frete (modFrete 1 = destinatario)`, r.ok && r.data.transportadora.nome === "Transportadora Inventada Ltda" && r.data.transportadora.documento === CNPJ_TRANSP && r.data.transportadora.frete === "destinatario", r.ok ? JSON.stringify(r.data.transportadora) : codigo(r));
        check(`${rotulo}: informações complementares = infAdFisco, quebra de linha, infCpl`, r.ok && r.data.informacoes_complementares === "Texto do fisco inventado\nComplemento inventado", r.ok ? JSON.stringify(r.data.informacoes_complementares) : "");
        const soCpl = lerModo({ infCpl: "So o complemento" });
        check(`${rotulo}: só infCpl: sem quebra de linha sobrando`, soCpl.ok && soCpl.data.informacoes_complementares === "So o complemento", soCpl.ok ? JSON.stringify(soCpl.data.informacoes_complementares) : codigo(soCpl));
        const soFisco = lerModo({ infAdFisco: "So o fisco" });
        check(`${rotulo}: só infAdFisco`, soFisco.ok && soFisco.data.informacoes_complementares === "So o fisco", soFisco.ok ? JSON.stringify(soFisco.data.informacoes_complementares) : codigo(soFisco));
        const cpf = cpfDeTeste("111222333");
        const comCpf = lerModo({ transportadora: { modFrete: "0", nome: "Autonomo Inventado", cpf } });
        check(`${rotulo}: transportador pessoa física (CPF) e modFrete 0 = emitente`, comCpf.ok && comCpf.data.transportadora.documento === cpf && comCpf.data.transportadora.frete === "emitente", comCpf.ok ? JSON.stringify(comCpf.data.transportadora) : codigo(comCpf));
        const tabela: [string, string][] = [["2", "terceiros"], ["3", "proprio_emitente"], ["4", "proprio_destinatario"], ["9", "sem_frete"]];
        check(`${rotulo}: modFrete 2, 3, 4 e 9 viram terceiros, proprio_emitente, proprio_destinatario e sem_frete`, tabela.every(([cod, esperado]) => {
          const q = lerModo({ transportadora: { modFrete: cod } });
          return q.ok && q.data.transportadora.frete === esperado;
        }));
        const desconhecido = lerModo({ transportadora: { modFrete: "7", nome: "Transp Inventada", cnpj: CNPJ_TRANSP } });
        check(`${rotulo}: modFrete desconhecido (7): frete null, sem recusa, nome e CNPJ mantidos`, desconhecido.ok && desconhecido.data.transportadora.frete === null && desconhecido.data.transportadora.nome === "Transp Inventada" && desconhecido.data.transportadora.documento === CNPJ_TRANSP, codigo(desconhecido));
        const invalido = lerModo({ transportadora: { modFrete: "0", nome: "Transp Inventada", cnpj: "12345678000100" } });
        check(`${rotulo}: CNPJ da transportadora inválido: documento null, sem recusa, resto mantido`, invalido.ok && invalido.data.transportadora.documento === null && invalido.data.transportadora.nome === "Transp Inventada" && invalido.data.transportadora.frete === "emitente", invalido.ok ? JSON.stringify(invalido.data.transportadora) : codigo(invalido));
        const cpfInvalido = lerModo({ transportadora: { modFrete: "0", cpf: "11111111111" } });
        check(`${rotulo}: CPF da transportadora inválido: documento null, sem recusa`, cpfInvalido.ok && cpfInvalido.data.transportadora.documento === null, codigo(cpfInvalido));
        const vazios = lerModo({ transportadora: { modFrete: "", nome: "" }, infAdFisco: "", infCpl: "" });
        check(`${rotulo}: elementos vazios viram null, sem recusa`, vazios.ok && vazios.data.transportadora.nome === null && vazios.data.transportadora.frete === null && vazios.data.informacoes_complementares === null, vazios.ok ? JSON.stringify([vazios.data.transportadora, vazios.data.informacoes_complementares]) : codigo(vazios));
        const longo = lerModo({ transportadora: { modFrete: "0", nome: "T".repeat(90) } });
        check(`${rotulo}: nome da transportadora com 90 caracteres sai com 60`, longo.ok && longo.data.transportadora.nome?.length === 60, longo.ok ? String(longo.data.transportadora.nome?.length) : codigo(longo));
      }
      // lado ausente: sem transp, o leitor entrega nulos e lê normalmente
      const semBloco = assinado({});
      check("assinado sem transp nem infAdic: lido, tudo null", semBloco.ok && semBloco.data.transportadora.nome === null && semBloco.data.transportadora.documento === null && semBloco.data.transportadora.frete === null && semBloco.data.informacoes_complementares === null, semBloco.ok ? JSON.stringify([semBloco.data.transportadora, semBloco.data.informacoes_complementares]) : codigo(semBloco));
      const remPadrao = aceita(remontado);
      check("remontado padrão (sem transp, com o infAdic fixo): transportadora toda null e o infCpl vem", remPadrao.ok && remPadrao.data.transportadora.nome === null && remPadrao.data.transportadora.frete === null && remPadrao.data.informacoes_complementares === "Informacao inventada", remPadrao.ok ? JSON.stringify([remPadrao.data.transportadora, remPadrao.data.informacoes_complementares]) : codigo(remPadrao));
    }

    console.log("\n8. natOp (F2b): nos dois modos, até 60 caracteres, ausente vira null");
    {
      const comNat = ler(montarNfeXml({ ...op({ natOp: NATOP }), assinar: assinarCom(pki.emitente) }).xml);
      check("assinada com natOp: natureza_operacao = natOp", comNat.ok && comNat.data.natureza_operacao === NATOP, codigo(comNat));
      const semNat = ler(montarNfeXml({ ...op(), assinar: assinarCom(pki.emitente) }).xml);
      check("assinada sem natOp: natureza_operacao null, sem recusa", semNat.ok && semNat.data.natureza_operacao === null, codigo(semNat));
      const longo = ler(montarNfeXml({ ...op({ natOp: "N".repeat(80) }), assinar: assinarCom(pki.emitente) }).xml);
      check("natOp de 80 caracteres sai com 60", longo.ok && longo.data.natureza_operacao?.length === 60, longo.ok ? String(longo.data.natureza_operacao?.length) : codigo(longo));
      const remSem = aceita(montarNfeRemontadaXml(op()).xml);
      check("remontado sem natOp: null", remSem.ok && remSem.data.natureza_operacao === null, codigo(remSem));
    }

    console.log("\n9. nota avulsa: nas séries 890 a 899 a chave leva o CNPJ do órgão (avulsa/CNPJ), não o do emit");
    {
      const ORGAO = cnpjDeTeste("77001122");
      const avulsa = (over: Partial<OpcoesNfe> = {}) => op({ serie: 890, documentoNaChave: ORGAO, avulsaCnpj: ORGAO, ...over });
      const a1 = ler(montarNfeXml({ ...avulsa(), assinar: assinarCom(pki.emitente) }).xml);
      check("(a) assinada, série 890, avulsa/CNPJ = CNPJ da chave, emit diferente: é lida", a1.ok, codigo(a1));
      check("(a) o emitente devolvido é o do emit, não o da chave", a1.ok && a1.data.emitente.documento === EMIT && a1.data.emitente.documento !== ORGAO, a1.ok ? a1.data.emitente.documento : "");
      const a2 = aceita(montarNfeRemontadaXml(avulsa()).xml);
      check("(a) sem assinatura (com o aceite), série 890: é lida", a2.ok, codigo(a2));
      check("(a) sem assinatura: o emitente é o do emit", a2.ok && a2.data.emitente.documento === EMIT && a2.data.origem === "xml_sem_assinatura", a2.ok ? a2.data.emitente.documento : "");
      const a3 = ler(montarNfeXml({ ...avulsa({ serie: 899 }), assinar: assinarCom(pki.emitente) }).xml);
      check("a faixa vai até a série 899", a3.ok, codigo(a3));
      const b1 = ler(montarNfeXml({ ...op({ serie: 890, documentoNaChave: ORGAO }), assinar: assinarCom(pki.emitente) }).xml);
      check("(b) lado ausente, assinada: série 890 SEM o grupo avulsa e emit diferente da chave: NFE_CHAVE", codigo(b1) === "NFE_CHAVE", codigo(b1));
      const b2 = aceita(montarNfeRemontadaXml(op({ serie: 890, documentoNaChave: ORGAO })).xml);
      check("(b) lado ausente, sem assinatura: NFE_CHAVE", codigo(b2) === "NFE_CHAVE", codigo(b2));
      const c1 = ler(montarNfeXml({ ...avulsa({ serie: 1 }), assinar: assinarCom(pki.emitente) }).xml);
      check("(c) lado ausente, assinada: série 1 COM avulsa igual à chave e emit diferente: NFE_CHAVE", codigo(c1) === "NFE_CHAVE", codigo(c1));
      const c2 = aceita(montarNfeRemontadaXml(avulsa({ serie: 1 })).xml);
      check("(c) lado ausente, sem assinatura: NFE_CHAVE", codigo(c2) === "NFE_CHAVE", codigo(c2));
      const d1 = ler(montarNfeXml({ ...avulsa({ serie: 900 }), assinar: assinarCom(pki.emitente) }).xml);
      check("série 900 (fora da faixa) com avulsa igual à chave: NFE_CHAVE", codigo(d1) === "NFE_CHAVE", codigo(d1));
      const e1 = ler(montarNfeXml({ ...avulsa({ avulsaCnpj: cnpjDeTeste("77001133") }), assinar: assinarCom(pki.emitente) }).xml);
      check("série 890 com avulsa/CNPJ DIFERENTE da chave: NFE_CHAVE", codigo(e1) === "NFE_CHAVE", codigo(e1));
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
