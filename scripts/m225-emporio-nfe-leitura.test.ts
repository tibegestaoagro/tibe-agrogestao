/**
 * M225: Módulo 39 (Empório), Onda B1: o leitor puro da NF-e recebida (sem banco).
 * Roda: `npm run test:m225`
 *
 * 1 chave; 2 forma do arquivo; 3 estrutura; 4 leitura completa; 5 protocolo e modelo;
 * 6 chave contra os dados; 7 valores; 8 emitente por CPF; 9 tamanho dos textos.
 */
import { chaveValida, digitoDaChave, formatarChave, partesDaChave } from "../src/lib/emporio/nfe/chave";
import { conferirForma, extrairNfe, lerEstrutura, type NfeLida } from "../src/lib/emporio/nfe/ler-nfe";
import { DIGEST_FIXO, cnpjDeTeste, cpfDeTeste, montarNfeXml, type OpcoesNfe } from "./_nfe-de-teste";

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
const DEST = cnpjDeTeste("55667788");

function base(over: Partial<OpcoesNfe> = {}): OpcoesNfe {
  return {
    emitente: {
      cnpj: EMIT,
      nome: "Fornecedor Ficticio Ltda",
      ie: "123456789",
      endereco: { logradouro: "Rua do Teste", numero: "10", bairro: "Centro", cidade: "Cidade Ficticia", uf: "SP", cep: "01000000" },
    },
    destinatario: { cnpj: DEST },
    itens: [{ valor: 10000 }],
    ...over,
  };
}

/** Do XML até a leitura: devolve o resultado de extrairNfe. */
function ler(xml: string, digest = DIGEST_FIXO) {
  const f = conferirForma({ file_name: "nota.xml", content: xml });
  if (!f.ok) return f;
  const e = lerEstrutura(f.data);
  if (!e.ok) return e;
  return extrairNfe(e.data.infNFe, e.data.protNFe, digest);
}
const codigo = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.code as string));

console.log("🌱 M225: Módulo 39 (Empório), Onda B1: o leitor da nota\n");

// 1. chave
console.log("1. chave");
{
  const { chave } = montarNfeXml(base());
  check("chave montada é válida", chaveValida(chave));
  const adulterada = `${chave.slice(0, 10)}${(Number(chave[10]) + 1) % 10}${chave.slice(11)}`;
  check("trocar um número a invalida", !chaveValida(adulterada));
  check("43 caracteres não é chave", !chaveValida(chave.slice(0, 43)));
  // Resto 0 e resto 1 da soma dão dígito 0 (os dois), e o resto 2 em diante dá 11 menos o resto.
  const restoDe = (c43: string) => {
    let soma = 0;
    let peso = 2;
    for (let i = c43.length - 1; i >= 0; i--) {
      soma += Number(c43[i]) * peso;
      peso = peso === 9 ? 2 : peso + 1;
    }
    return soma % 11;
  };
  const porResto = new Map<number, string>();
  for (let k = 0; k < 400 && porResto.size < 3; k++) {
    const c43 = String(k).padStart(6, "0").padEnd(43, "7");
    const r = restoDe(c43);
    if ((r === 0 || r === 1 || r === 5) && !porResto.has(r)) porResto.set(r, c43);
  }
  check("achou chaves de resto 0, 1 e 5", porResto.size === 3, j(Array.from(porResto.keys())));
  check("resto 0 dá dígito 0", digitoDaChave(porResto.get(0)!) === 0);
  check("resto 1 dá dígito 0", digitoDaChave(porResto.get(1)!) === 0);
  check("resto 5 dá dígito 6 (11 menos 5)", digitoDaChave(porResto.get(5)!) === 6);
  const alfa = "AB12CD34000199"; // CNPJ alfanumérico de teste (14 posições)
  const c43 = `352611${alfa}55001000000042187654321`;
  const alfaChave = `${c43}${digitoDaChave(c43)}`;
  check("chave com CNPJ alfanumérico e dígito pela regra é válida", c43.length === 43 && chaveValida(alfaChave), alfaChave);
  const p = partesDaChave(chave);
  check("partesDaChave", p.cUF === "35" && p.aamm === "2611" && p.cnpj === EMIT && p.modelo === "55" && p.serie === "001" && p.numero === "000001234" && p.cDV === chave[43]);
  check("formatarChave em grupos de 4", formatarChave(chave).split(" ").length === 11 && formatarChave(chave).replace(/ /g, "") === chave);
}

// 2. forma
console.log("2. conferirForma");
{
  const ok1 = conferirForma({ file_name: "nota.XML", content: "<a/>" });
  check("nota.XML passa", ok1.ok);
  const txt = conferirForma({ file_name: "nota.txt", content: "<a/>" });
  check("nota.txt dá NFE_NAO_XML no campo file_name", !txt.ok && txt.code === "NFE_NAO_XML" && txt.field === "file_name");
  const nomeLongo = conferirForma({ file_name: `${"a".repeat(200)}.xml`, content: "<a/>" });
  check("nome com mais de 200 caracteres recusa", !nomeLongo.ok && nomeLongo.code === "NFE_NAO_XML");
  const grande = conferirForma({ file_name: "n.xml", content: "a".repeat(1_048_577) });
  check("1.048.577 bytes dá FILE_TOO_LARGE", !grande.ok && grande.code === "FILE_TOO_LARGE");
  const limite = conferirForma({ file_name: "n.xml", content: "a".repeat(1_048_576) });
  check("1.048.576 bytes passa", limite.ok);
  check("<!doctype minúsculo dá NFE_DTD", codigo(conferirForma({ file_name: "n.xml", content: "<!doctype x><a/>" })) === "NFE_DTD");
  check("<!DOCTYPE depois de comentário dá NFE_DTD", codigo(conferirForma({ file_name: "n.xml", content: "<!-- c --><!DOCTYPE x><a/>" })) === "NFE_DTD");
  check("<!ENTITY dá NFE_DTD", codigo(conferirForma({ file_name: "n.xml", content: '<a><!ENTITY x "y"></a>' })) === "NFE_DTD");
  const bom = conferirForma({ file_name: "n.xml", content: "\uFEFF<a/>" });
  check("BOM é tirado", bom.ok && bom.data === "<a/>");
}

// 3. estrutura
console.log("3. lerEstrutura");
{
  check("texto que não é XML dá NFE_ILEGIVEL", codigo(lerEstrutura("isto nao e xml")) === "NFE_ILEGIVEL");
  check("XML mal fechado dá NFE_ILEGIVEL", codigo(lerEstrutura("<a><b></a>")) === "NFE_ILEGIVEL");
  const { xml } = montarNfeXml(base());
  const semProc = xml.replace(/<nfeProc[^>]*>/, "").replace("</nfeProc>", "").replace(/<protNFe[\s\S]*<\/protNFe>/, "");
  check("NFe sem nfeProc dá NFE_SEM_PROTOCOLO", codigo(lerEstrutura(semProc)) === "NFE_SEM_PROTOCOLO");
  const inf = xml.match(/<infNFe[\s\S]*<\/infNFe>/)![0];
  check("dois infNFe dá NFE_SEM_PROTOCOLO", codigo(lerEstrutura(xml.replace("</NFe>", `${inf}</NFe>`))) === "NFE_SEM_PROTOCOLO");
  check("sem protNFe dá NFE_SEM_PROTOCOLO", codigo(lerEstrutura(xml.replace(/<protNFe[\s\S]*<\/protNFe>/, ""))) === "NFE_SEM_PROTOCOLO");
  const semSig = lerEstrutura(xml.replace(/<Signature[\s\S]*<\/Signature>/, ""));
  check("sem Signature (com protNFe) dá NFE_SEM_ASSINATURA, 422, campo file", !semSig.ok && semSig.code === "NFE_SEM_ASSINATURA" && semSig.status === 422 && semSig.field === "file", codigo(semSig));
  check("sem Signature e sem protNFe dá NFE_SEM_PROTOCOLO (a falta de protocolo vence)", codigo(lerEstrutura(xml.replace(/<Signature[\s\S]*<\/Signature>/, "").replace(/<protNFe[\s\S]*<\/protNFe>/, ""))) === "NFE_SEM_PROTOCOLO");
  check("nota íntegra é lida", lerEstrutura(xml).ok);
  const sig = xml.match(/<Signature[\s\S]*<\/Signature>/)![0];
  check("Signature também dentro de protNFe passa", lerEstrutura(xml.replace("</protNFe>", `${sig}</protNFe>`)).ok);
  check("dois Signature filhos de NFe continua NFE_SEM_PROTOCOLO", codigo(lerEstrutura(xml.replace("</NFe>", `${sig}</NFe>`))) === "NFE_SEM_PROTOCOLO");
}

// 4. leitura completa
console.log("4. extrairNfe de uma nota com 3 itens e 2 duplicatas");
{
  const op = base({
    itens: [
      { valor: 10000, quantidade: "2.0000", valor_unitario: "50.00", ean: "7891234567895", ncm: "31010000" },
      { valor: 25050, frete: 1000, desconto: 500, descricao: "Item com frete", unidade: "KG", quantidade: "10.5000", valor_unitario: "23.8571428571" },
      { valor: 8000, ipi: 400, icms_st: 150, descricao: "Item com IPI" },
    ],
    duplicatas: [
      { numero: "001/1", vencimento: "2026-12-10", valor: 20000 },
      { numero: "001/2", vencimento: "2027-01-10", valor: 23100 },
    ],
  });
  const { xml, chave } = montarNfeXml(op);
  const r = ler(xml);
  check("leu", r.ok, r.ok ? "" : JSON.stringify(r));
  if (r.ok) {
    const n: NfeLida = r.data;
    check("chave, número e série", n.chave === chave && n.numero === 1234 && n.serie === 1);
    check("emitida_em e autorizada_em", n.emitida_em.toISOString() === "2026-11-10T13:30:00.000Z" && n.autorizada_em?.toISOString() === "2026-11-10T13:31:00.000Z");
    check("protocolo e digest", n.protocolo === "135260000000001" && n.digest === DIGEST_FIXO);
    check("emitente", n.emitente.documento === EMIT && n.emitente.tipo === "cnpj" && n.emitente.nome === "Fornecedor Ficticio Ltda" && n.emitente.ie === "123456789");
    check("endereço", n.emitente.endereco.logradouro === "Rua do Teste" && n.emitente.endereco.uf === "SP" && n.emitente.endereco.cep === "01000000" && n.emitente.endereco.complemento === null);
    check("destinatário", n.destinatario_cnpj === DEST);
    check(
      "totais em centavos",
      n.totais.produtos === 43050 && n.totais.frete === 1000 && n.totais.desconto === 500 && n.totais.ipi === 400 && n.totais.icms_st === 150 && n.totais.nota === 44100 && n.totais.seguro === 0 && n.totais.outras === 0,
      JSON.stringify(n.totais),
    );
    check("3 itens numerados", n.itens.length === 3 && n.itens.map((i) => i.numero).join() === "1,2,3");
    check("item 1: EAN e quantidade como vieram", n.itens[0].ean === "7891234567895" && n.itens[0].quantidade === "2.0000" && n.itens[0].valor_unitario === "50.00" && n.itens[0].valor === 10000);
    check("item 2: frete, desconto, unidade, vUnCom longo", n.itens[1].frete === 1000 && n.itens[1].desconto === 500 && n.itens[1].unidade === "KG" && n.itens[1].valor_unitario === "23.8571428571");
    check("item 2: SEM GTIN vira nulo", n.itens[1].ean === null);
    check("item 3: IPI e ICMS ST", n.itens[2].ipi === 400 && n.itens[2].icms_st === 150 && n.itens[0].ipi === 0);
    check("duplicatas", n.duplicatas.length === 2 && n.duplicatas[0].numero === "001/1" && n.duplicatas[0].vencimento === "2026-12-10" && n.duplicatas[1].valor === 23100);
  }
  check("sem cobr, as duplicatas são [] (dup solto dentro de infNFe não conta)", (() => {
    const x = montarNfeXml(base({ duplicatas: [{ numero: "1", vencimento: "2026-12-10", valor: 10000 }] })).xml.replace("<cobr>", "").replace("</cobr>", "");
    const q = ler(x);
    return q.ok && q.data.duplicatas.length === 0;
  })());
  check("cEAN vazio vira nulo", (() => {
    const x = montarNfeXml(base()).xml.replace("<cEAN>SEM GTIN</cEAN>", "<cEAN></cEAN>");
    const q = ler(x);
    return q.ok && q.data.itens[0].ean === null;
  })());
}

// 5. protocolo e modelo
console.log("5. modelo, ambiente e protocolo");
{
  check("mod 65 dá NFE_MODELO", codigo(ler(montarNfeXml(base({ mod: "65" })).xml)) === "NFE_MODELO");
  check("tpAmb 2 dá NFE_HOMOLOGACAO", codigo(ler(montarNfeXml(base({ tpAmb: "2" })).xml)) === "NFE_HOMOLOGACAO");
  check("cStat 110 dá NFE_NAO_AUTORIZADA", codigo(ler(montarNfeXml(base({ cStat: "110" })).xml)) === "NFE_NAO_AUTORIZADA");
  check("cStat 150 passa", ler(montarNfeXml(base({ cStat: "150" })).xml).ok);
  check("digVal diferente dá NFE_PROTOCOLO_OUTRA", codigo(ler(montarNfeXml(base({ digVal: "outro=" })).xml)) === "NFE_PROTOCOLO_OUTRA");
  check("digest da assinatura diferente dá NFE_PROTOCOLO_OUTRA", codigo(ler(montarNfeXml(base()).xml, "diferente=")) === "NFE_PROTOCOLO_OUTRA");
  const outraChave = `${"1".repeat(43)}${digitoDaChave("1".repeat(43))}`;
  check("chNFe diferente dá NFE_PROTOCOLO_OUTRA", codigo(ler(montarNfeXml(base({ chNFeProtocolo: outraChave })).xml)) === "NFE_PROTOCOLO_OUTRA");
}

// 6. chave contra os dados
console.log("6. chave contra os dados");
{
  const { xml } = montarNfeXml(base());
  check("nNF mudado sem mudar a chave dá NFE_CHAVE", codigo(ler(xml.replace("<nNF>1234</nNF>", "<nNF>1235</nNF>"))) === "NFE_CHAVE");
  check("dhEmi em outro mês dá NFE_CHAVE", codigo(ler(xml.replace("2026-11-10T10:30:00-03:00", "2026-12-10T10:30:00-03:00"))) === "NFE_CHAVE");
  check("cNF mudado dá NFE_CHAVE", codigo(ler(xml.replace("<cNF>12345678</cNF>", "<cNF>12345679</cNF>"))) === "NFE_CHAVE");
  check("Id com dígito errado dá NFE_CHAVE", (() => {
    const chave = xml.match(/Id="NFe(\d{44})"/)![1];
    const ruim = chave.slice(0, 43) + ((Number(chave[43]) + 1) % 10);
    return codigo(ler(xml.replaceAll(chave, ruim))) === "NFE_CHAVE";
  })());
  // Um campo por vez: troca só a parte da chave (Id e chNFe seguem coerentes, DV recalculado),
  // e o ide fica como estava. Se ide/mod fosse diferente de 55 cairia em NFE_MODELO antes, por
  // isso o mod é testado mudando o mod DA CHAVE (posições 20 a 21).
  const chaveOriginal = xml.match(/Id="NFe(\d{44})"/)![1];
  const comChave = (mudar: (c43: string) => string) => {
    const c43 = mudar(chaveOriginal.slice(0, 43));
    const dv = digitoDaChave(c43);
    // o cDV do ide acompanha o novo dígito, senão ele mesmo causaria a divergência
    return xml.replaceAll(chaveOriginal, `${c43}${dv}`).replace(`<cDV>${chaveOriginal[43]}</cDV>`, `<cDV>${dv}</cDV>`);
  };
  const troca = (c43: string, de: number, ate: number, por: string) => c43.slice(0, de) + por + c43.slice(ate);
  check("só o cUF da chave diverge: NFE_CHAVE", codigo(ler(comChave((c) => troca(c, 0, 2, "41")))) === "NFE_CHAVE");
  check("só o CNPJ da chave diverge: NFE_CHAVE", codigo(ler(comChave((c) => troca(c, 6, 20, cnpjDeTeste("99887766"))))) === "NFE_CHAVE");
  check("só o mod da chave diverge: NFE_CHAVE", codigo(ler(comChave((c) => troca(c, 20, 22, "56")))) === "NFE_CHAVE");
  check("só a série da chave diverge: NFE_CHAVE", codigo(ler(comChave((c) => troca(c, 22, 25, "002")))) === "NFE_CHAVE");
  check("só o tpEmis da chave diverge: NFE_CHAVE", codigo(ler(comChave((c) => troca(c, 34, 35, "2")))) === "NFE_CHAVE");
  const cDVReal = chaveOriginal[43];
  const outroDV = String((Number(cDVReal) + 1) % 10);
  check(
    "só o cDV do ide diverge da chave: NFE_CHAVE",
    codigo(ler(xml.replace(`<cDV>${cDVReal}</cDV>`, `<cDV>${outroDV}</cDV>`))) === "NFE_CHAVE",
  );
  check("Id sem o prefixo NFe dá NFE_CHAVE (não NFE_PROTOCOLO_OUTRA)", codigo(ler(xml.replace(`Id="NFe${chaveOriginal}"`, `Id="${chaveOriginal}"`))) === "NFE_CHAVE");
  check("mês de dhEmi vale como escrito, antes do fuso", ler(montarNfeXml(base({ dhEmi: "2026-11-30T23:30:00-03:00" })).xml).ok);
}

// 7. valores
console.log("7. valores");
{
  const { xml } = montarNfeXml(base());
  const a = ler(xml.replace("<vProd>100.00</vProd><vFrete", "<vProd>12,50</vProd><vFrete"));
  check("vProd do total com vírgula dá NFE_VALOR com a tag", !a.ok && a.code === "NFE_VALOR" && a.message.includes("(vProd)"), JSON.stringify(a));
  const b = ler(xml.replace("<vProd>100.00</vProd></prod>", "<vProd>12,50</vProd></prod>"));
  check("vProd do item dá NFE_VALOR com tag e item", !b.ok && b.code === "NFE_VALOR" && b.message === "A nota tem um valor que o Tibé não consegue ler (vProd, item 1).", JSON.stringify(b));
  const c = ler(xml.replace("<qCom>1.0000</qCom>", "<qCom>1.12345</qCom>"));
  check("qCom com 5 casas dá NFE_VALOR (qCom, item 1)", !c.ok && c.code === "NFE_VALOR" && c.message.includes("(qCom, item 1)"));
  const d = ler(montarNfeXml(base({ duplicatas: [{ numero: "1", vencimento: "2026-02-30", valor: 10000 }] })).xml);
  check("dVenc 2026-02-30 dá NFE_VALOR (dVenc)", !d.ok && d.code === "NFE_VALOR" && d.message.includes("(dVenc)") && d.field === "file");
  const e = ler(xml.replace("<dhEmi>2026-11-10T10:30:00-03:00</dhEmi>", "<dhEmi>10/11/2026</dhEmi>"));
  check("dhEmi fora do formato dá NFE_VALOR", !e.ok && e.code === "NFE_VALOR");
  const f = ler(xml.replace("<vUnCom>100.00</vUnCom>", "<vUnCom>1.12345678901</vUnCom>"));
  check("vUnCom com 11 casas dá NFE_VALOR", !f.ok && f.code === "NFE_VALOR" && f.message.includes("vUnCom"));
}

// 8. emitente por CPF
console.log("8. emitente por CPF");
{
  const CPF = cpfDeTeste("123456789");
  const r = ler(montarNfeXml(base({ emitente: { cpf: CPF, nome: "Produtor Ficticio" } })).xml);
  check("CPF é lido: documento do CPF e tipo cpf", r.ok && r.data.emitente.documento === CPF && r.data.emitente.tipo === "cpf", codigo(r));
  const semZeros = ler(montarNfeXml(base({ emitente: { cpf: CPF, nome: "Produtor Ficticio" }, documentoNaChave: `${CPF}000` })).xml);
  check("chave com o CPF sem os zeros à esquerda: NFE_CHAVE", codigo(semZeros) === "NFE_CHAVE", codigo(semZeros));
  const outroCpf = ler(montarNfeXml(base({ emitente: { cpf: CPF, nome: "Produtor Ficticio" }, documentoNaChave: cpfDeTeste("987654321").padStart(14, "0") })).xml);
  check("chave com outro CPF: NFE_CHAVE", codigo(outroCpf) === "NFE_CHAVE", codigo(outroCpf));
  const invalido = ler(montarNfeXml(base({ emitente: { cpf: "12345678900", nome: "Produtor Ficticio" } })).xml);
  check("CPF com dígito errado: NFE_VALOR", codigo(invalido) === "NFE_VALOR", codigo(invalido));
}

// 9. tamanho dos textos
console.log("9. textos cortados no leiaute");
{
  const r = ler(montarNfeXml(base({ itens: [{ valor: 100, descricao: "X".repeat(200), codigo: "C".repeat(80), unidade: "UNIDADE" }] })).xml);
  check("xProd 200 sai com 120, cProd com 60, uCom com 6", r.ok && r.data.itens[0].descricao.length === 120 && r.data.itens[0].codigo.length === 60 && r.data.itens[0].unidade.length === 6);
  const n = ler(montarNfeXml(base({ emitente: { cnpj: EMIT, nome: "N".repeat(90) } })).xml);
  check("xNome sai com 60", n.ok && n.data.emitente.nome.length === 60);
}

if (falhas > 0) {
  console.log(`\n❌ ${falhas} falha(s)`);
  process.exit(1);
}
console.log("\n✅ M225 verde");
