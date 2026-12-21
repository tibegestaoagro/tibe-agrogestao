/**
 * M241: Módulo 39 (Empório), Notas recebidas, F2b: a lógica PURA da nota digitada (Q515, Q519).
 * Roda: `npm run test:m241` (sem banco, sem openssl).
 *
 * Escrita da spec e do contrato do plano (Costura 1 e tarefa B4), sem ler a implementação.
 * 1 lerChaveDigitada; 2 ufDaChave; 3 ratear; 4 montarNotaDigitada: rateio e total;
 * 5 conferências (total, parcelas, datas); 6 recusas dentro de item e parcela; 7 supplier_code;
 * 8 transportadora e anotação (Q519): opcionais, nunca recusam por falta.
 *
 * Nomes que o contrato do plano fixa e esta suíte usa no retorno de `montarNotaDigitada` (em
 * centavos): `items[i].freight_cent|discount_cent|other_cent|supplier_code`, `installments`, `total_invoice_cent`.
 */
import { digitoDaChave, formatarChave } from "../src/lib/emporio/nfe/chave";
import { lerChaveDigitada, montarNotaDigitada, ratear, ufDaChave } from "../src/lib/emporio/nfe/digitada";
import { cnpjDeTeste, cpfDeTeste, montarNfeXml } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);

console.log("🧾 M241: Módulo 39 (Empório), Notas recebidas, F2b: a nota digitada, lógica pura\n");

const EMIT = cnpjDeTeste("11223344");
const DEST = cnpjDeTeste("55667788");
const CPF = cpfDeTeste("123456789");

/** Uma chave boa: o ajudante calcula o dígito. Emissão em 2026-11 (AAMM 2611), UF 35, modelo 55. */
const chaveDe = (over: Record<string, unknown> = {}) => montarNfeXml({ emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio Ltda" }, destinatario: { cnpj: DEST }, itens: [{ valor: 100 }], ...over }).chave;
const CHAVE = chaveDe();
const HOJE = "2026-12-21";

const item = (over: Dado = {}) => ({ description: "Semente de milho", cfop: "5102", unit: "SC", quantity: 10, unit_price: 10, amount: 100, ...over });
const entrada = (over: Dado = {}): Dado => ({
  access_key: CHAVE,
  issued_on: "2026-11-10",
  items: [item({ description: "Item A", amount: 100 }), item({ description: "Item B", quantity: 4, unit_price: 50, amount: 200 }), item({ description: "Item C", quantity: 3, unit_price: 100, amount: 300 })],
  ...over,
});
const montar = (over: Dado = {}, hoje = HOJE) => montarNotaDigitada(entrada(over), hoje) as Dado;
const soma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------------------------------------
console.log("1. lerChaveDigitada");
{
  const r = lerChaveDigitada(CHAVE) as Dado;
  check("chave boa: ok, com a chave, o emitente CNPJ, o modelo 55, a série e o número", r.ok && r.data.chave === CHAVE && r.data.emitente.documento === EMIT && r.data.emitente.tipo === "cnpj" && String(r.data.modelo) === "55" && Number(r.data.serie) === 1 && Number(r.data.numero) === 1234, j(r));
  check("uf_codigo 35 e aamm 2611", r.ok && r.data.uf_codigo === "35" && r.data.aamm === "2611", j(r.data));
  const colada = lerChaveDigitada(formatarChave(CHAVE)) as Dado;
  check("aceita a chave com espaços (como vem impressa)", colada.ok && colada.data.chave === CHAVE, j(colada));
  const comLixo = lerChaveDigitada(`  ${formatarChave(CHAVE)}\n`) as Dado;
  check("aceita espaços e quebra de linha nas pontas", comLixo.ok && comLixo.data.chave === CHAVE);
  const errada = lerChaveDigitada(CHAVE.slice(0, 43) + ((Number(CHAVE[43]) + 1) % 10)) as Dado;
  check("dígito verificador errado: CHAVE_INVALIDA no campo access_key", !errada.ok && errada.code === "CHAVE_INVALIDA" && errada.field === "access_key", j(errada));
  check("a mensagem da chave inválida", !errada.ok && errada.message === "Este código não é uma chave de NF-e.", errada.message);
  const curta = lerChaveDigitada(CHAVE.slice(0, 40)) as Dado;
  check("chave curta: CHAVE_INVALIDA", !curta.ok && curta.code === "CHAVE_INVALIDA" && curta.field === "access_key");
  const vazia = lerChaveDigitada("") as Dado;
  check("vazia: CHAVE_INVALIDA", !vazia.ok && vazia.code === "CHAVE_INVALIDA");
  const m65 = lerChaveDigitada(chaveDe({ mod: "65" })) as Dado;
  check("modelo 65 (NFC-e): NFE_MODELO no campo access_key", !m65.ok && m65.code === "NFE_MODELO" && m65.field === "access_key", j(m65));
  // CNPJ alfanumérico: o formato novo traz letras nas posições do documento; a chave digitada é só de dígitos
  const alfa = CHAVE.slice(0, 6) + "AB12CD340001" + CHAVE.slice(18);
  const rAlfa = lerChaveDigitada(alfa) as Dado;
  check("letras no lugar do CNPJ: recusada (CHAVE_INVALIDA)", !rAlfa.ok && rAlfa.code === "CHAVE_INVALIDA", j(rAlfa));
  const chaveCpf = montarNfeXml({ emitente: { cpf: CPF, nome: "Produtor Ficticio" }, destinatario: { cnpj: DEST }, itens: [{ valor: 100 }] }).chave;
  const rCpf = lerChaveDigitada(chaveCpf) as Dado;
  check("chave de produtor rural (000 + CPF): emitente é CPF de 11 dígitos", rCpf.ok && rCpf.data.emitente.tipo === "cpf" && rCpf.data.emitente.documento === CPF, j(rCpf));
  check("e a chave de CNPJ segue sendo CNPJ de 14", r.ok && r.data.emitente.documento.length === 14);
  const semDocValido = (() => {
    const c43 = `352611${"12345678000100"}55${"001"}${"000001234"}1${"12345678"}`;
    return lerChaveDigitada(`${c43}${digitoDaChave(c43)}`) as Dado;
  })();
  check("14 posições que não são CNPJ válido nem 000 + CPF: recusada", !semDocValido.ok, j(semDocValido));
}

// ---------------------------------------------------------------------------------------------
console.log("\n2. ufDaChave (tabela do IBGE)");
{
  check("31 é Minas Gerais", ufDaChave("31") === "Minas Gerais", String(ufDaChave("31")));
  check("35 é São Paulo", ufDaChave("35") === "São Paulo", String(ufDaChave("35")));
  check("53 é Distrito Federal", ufDaChave("53") === "Distrito Federal", String(ufDaChave("53")));
  check("11 (o primeiro) devolve um nome", typeof ufDaChave("11") === "string" && (ufDaChave("11") ?? "").length > 0);
  check("código desconhecido (99) devolve null", ufDaChave("99") === null);
  check("código desconhecido (00) devolve null", ufDaChave("00") === null);
  check("vazio devolve null", ufDaChave("") === null);
}

// ---------------------------------------------------------------------------------------------
console.log("\n3. ratear (centavos inteiros, sobra para a maior fração, soma exata)");
{
  const a = ratear(100, [1, 1, 1]);
  check("100 em 3 pesos iguais: soma 100, inteiros, no empate a sobra vai ao último", soma(a) === 100 && a.every(Number.isInteger) && a[0] === 33 && a[1] === 33 && a[2] === 34, j(a));
  const b = ratear(1000, [100, 200, 700]);
  check("proporcional exato: 100, 200, 700", j(b) === j([100, 200, 700]), j(b));
  const c = ratear(700, [1000, 2000, 3000]);
  check("700 sobre 1000/2000/3000: soma exata, inteiros, cada parte a menos de 1 centavo do exato", soma(c) === 700 && c.every(Number.isInteger) && Math.abs(c[0] - 116.67) < 1.01 && Math.abs(c[1] - 233.33) < 1.01, j(c));
  const d = ratear(100, [0, 0, 0]);
  check("pesos todos zero: rateia por igual, resto no último", soma(d) === 100 && d[0] === 33 && d[1] === 33 && d[2] === 34, j(d));
  const e = ratear(0, [100, 200]);
  check("total zero: tudo zero", j(e) === j([0, 0]), j(e));
  const f = ratear(500, [12345]);
  check("um peso só leva tudo", j(f) === j([500]), j(f));
  const g = ratear(1, [1, 1, 1]);
  check("1 centavo em 3: soma 1, ninguém negativo", soma(g) === 1 && g.every((x) => x >= 0), j(g));
  const h = ratear(1000, [0, 500, 0]);
  check("peso zero recebe zero: tudo no item de peso", j(h) === j([0, 1000, 0]), j(h));
  const z = ratear(2, [1000, 1000, 1000, 0]);
  check("desconto de 2 centavos com um item de R$ 0,00 no fim: o item zero não recebe centavo (não fica negativo)", soma(z) === 2 && z[3] === 0 && z.every((x, i) => x <= [1000, 1000, 1000, 0][i]), j(z));
  const y = ratear(3, [1000, 1, 0]);
  check("a sobra vai à maior fração, não ao último por posição: [3, 0, 0]", j(y) === j([3, 0, 0]), j(y));
  const k = ratear(99999, [333, 333, 334, 1, 7]);
  check("cinco pesos quebrados: soma exata e inteiros", soma(k) === 99999 && k.every(Number.isInteger) && k.every((x) => x >= 0), j(k));
}

// ---------------------------------------------------------------------------------------------
console.log("\n4. montarNotaDigitada: rateio do cabeçalho entre 3 itens e o total calculado");
{
  const r = montar({ freight: 10, discount: 5, other_expenses: 1 });
  check("monta (ok)", r.ok === true, j(r));
  const it = r.data?.items ?? [];
  check("3 itens", it.length === 3, String(it.length));
  check("frete: soma dos itens = 1000 centavos", soma(it.map((x: Dado) => x.freight_cent)) === 1000, j(it.map((x: Dado) => x.freight_cent)));
  check("desconto: soma dos itens = 500 centavos", soma(it.map((x: Dado) => x.discount_cent)) === 500, j(it.map((x: Dado) => x.discount_cent)));
  check("outras despesas: soma dos itens = 100 centavos", soma(it.map((x: Dado) => x.other_cent)) === 100, j(it.map((x: Dado) => x.other_cent)));
  check("proporcional ao valor do item: o de 300 leva o triplo (±1 centavo) do de 100", Math.abs(it[2]?.freight_cent - 3 * it[0]?.freight_cent) <= 3 && it[0]?.freight_cent > 0 && it[0]?.freight_cent < it[1]?.freight_cent && it[1]?.freight_cent < it[2]?.freight_cent, j(it.map((x: Dado) => x.freight_cent)));
  check("total_invoice_cent = produtos 600,00 + frete 10,00 + outras 1,00 - desconto 5,00 = 606,00", r.data?.total_invoice_cent === 60600, String(r.data?.total_invoice_cent));
  const sem = montar();
  check("sem cabeçalho (frete, desconto e outras ausentes = 0): itens com 0 e total 600,00", sem.ok && sem.data.items.every((x: Dado) => x.freight_cent === 0 && x.discount_cent === 0 && x.other_cent === 0) && sem.data.total_invoice_cent === 60000, j(sem.data));
  const so = montar({ freight: 10 });
  check("só frete: desconto e outras ficam 0 em todos os itens", so.ok && so.data.items.every((x: Dado) => x.discount_cent === 0 && x.other_cent === 0) && soma(so.data.items.map((x: Dado) => x.freight_cent)) === 1000 && so.data.total_invoice_cent === 61000, j(so.data));
  check("desconto de 0 e frete 0 explícitos são aceitos", montar({ freight: 0, discount: 0, other_expenses: 0 }).ok === true);
  check("frete negativo: recusa no campo freight", (() => { const q = montar({ freight: -1 }); return !q.ok && q.field === "freight"; })());
  check("desconto negativo: recusa no campo discount", (() => { const q = montar({ discount: -1 }); return !q.ok && q.field === "discount"; })());
  check("outras negativo: recusa no campo other_expenses", (() => { const q = montar({ other_expenses: -1 }); return !q.ok && q.field === "other_expenses"; })());
}

// ---------------------------------------------------------------------------------------------
console.log("\n5. conferências: total, parcelas, datas");
{
  const ok = montar({ freight: 10, discount: 5, other_expenses: 1, total_invoice: 606 });
  check("total_invoice igual ao calculado: passa", ok.ok === true, j(ok));
  const dv = montar({ freight: 10, discount: 5, other_expenses: 1, total_invoice: 605.99 });
  check("total_invoice diferente: NFE_TOTAL_DIVERGENTE no campo total_invoice (422)", !dv.ok && dv.code === "NFE_TOTAL_DIVERGENTE" && dv.field === "total_invoice" && dv.status === 422, j(dv));
  check("sem total_invoice, nada a conferir", montar({ freight: 10 }).ok === true);

  const parcelasOk = montar({ installments: [{ due_date: "2027-01-10", amount: 300 }, { due_date: "2027-02-10", amount: 300 }] });
  check("parcelas que somam o total (600): passa, com 2 parcelas", parcelasOk.ok && parcelasOk.data.installments.length === 2, j(parcelasOk));
  const numeradas = parcelasOk.ok ? parcelasOk.data.installments.map((p: Dado) => p.number) : [];
  check("sem number, as parcelas são 001 e 002", j(numeradas) === j(["001", "002"]), j(numeradas));
  const pd = montar({ installments: [{ due_date: "2027-01-10", amount: 300 }, { due_date: "2027-02-10", amount: 299 }] });
  check("parcelas que não somam o total: NFE_PARCELAS_DIVERGENTES no campo installments (422)", !pd.ok && pd.code === "NFE_PARCELAS_DIVERGENTES" && pd.field === "installments" && pd.status === 422, j(pd));
  const comCab = montar({ freight: 10, discount: 5, other_expenses: 1, installments: [{ due_date: "2027-01-10", amount: 606 }] });
  check("as parcelas conferem com o total COM o cabeçalho (606), não com a soma dos itens", comCab.ok === true, j(comCab));
  check("lista vazia de parcelas quer dizer sem duplicatas", (() => { const q = montar({ installments: [] }); return q.ok && q.data.installments.length === 0; })());
  check("sem a lista de parcelas: também sem duplicatas", (() => { const q = montar(); return q.ok && q.data.installments.length === 0; })());

  const futura = montar({ issued_on: "2026-11-10" }, "2026-11-05");
  check("data de emissão futura: recusa no campo issued_on", !futura.ok && futura.field === "issued_on", j(futura));
  check("emitida hoje passa (não é futura)", montar({ issued_on: "2026-11-10" }, "2026-11-10").ok === true);
  const outroMes = montar({ issued_on: "2026-10-10" });
  check("mês diferente do AAMM da chave: recusa no campo issued_on", !outroMes.ok && outroMes.field === "issued_on", j(outroMes));
  const outroAno = montar({ issued_on: "2025-11-10" });
  check("ano diferente do AAMM da chave: recusa no campo issued_on", !outroAno.ok && outroAno.field === "issued_on", j(outroAno));
  const inexistente = montar({ issued_on: "2026-11-31" });
  check("dia que não existe (31 de novembro): recusa no campo issued_on", !inexistente.ok && inexistente.field === "issued_on", j(inexistente));
  const formato = montar({ issued_on: "10/11/2026" });
  check("formato fora de AAAA-MM-DD: recusa no campo issued_on", !formato.ok && formato.field === "issued_on", j(formato));
  const semData = montar({ issued_on: undefined });
  check("sem a data: recusa no campo issued_on", !semData.ok && semData.field === "issued_on", j(semData));

  const chaveRuim = montar({ access_key: "123" });
  check("chave ruim no corpo: CHAVE_INVALIDA", !chaveRuim.ok && chaveRuim.code === "CHAVE_INVALIDA" && chaveRuim.field === "access_key", j(chaveRuim));
}

// ---------------------------------------------------------------------------------------------
console.log("\n6. erro dentro de item ou parcela: no campo da lista, com o prefixo \"Item N: \" / \"Parcela N: \"");
{
  const semItens = montar({ items: [] });
  check("sem itens: recusa no campo items", !semItens.ok && semItens.field === "items", j(semItens));
  const mais = montar({ items: Array.from({ length: 201 }, (_, i) => item({ description: `Item ${i + 1}`, amount: 1, quantity: 1, unit_price: 1 })) });
  check("201 itens: recusa no campo items", !mais.ok && mais.field === "items", j(mais));
  const duzentos = montar({ items: Array.from({ length: 200 }, (_, i) => item({ description: `Item ${i + 1}`, amount: 1, quantity: 1, unit_price: 1 })) });
  check("200 itens passam (o teto é 200)", duzentos.ok === true, j(duzentos));
  const semDesc = montar({ items: [item(), item({ description: "" })] });
  check("item 2 sem descrição: campo items, mensagem começa com \"Item 2: \"", !semDesc.ok && semDesc.field === "items" && String(semDesc.message).startsWith("Item 2: "), j(semDesc));
  const qtd = montar({ items: [item({ quantity: 0 })] });
  check("quantidade 0: campo items, \"Item 1: \"", !qtd.ok && qtd.field === "items" && String(qtd.message).startsWith("Item 1: "), j(qtd));
  const cfop = montar({ items: [item(), item(), item({ cfop: "510" })] });
  check("CFOP com 3 dígitos: campo items, \"Item 3: \"", !cfop.ok && cfop.field === "items" && String(cfop.message).startsWith("Item 3: "), j(cfop));
  const negativo = montar({ items: [item({ amount: -1 })] });
  check("valor do item negativo: campo items, \"Item 1: \"", !negativo.ok && negativo.field === "items" && String(negativo.message).startsWith("Item 1: "), j(negativo));
  const ncm = montar({ items: [item({ ncm: "123" })] });
  check("NCM com menos de 8 dígitos: campo items", !ncm.ok && ncm.field === "items" && String(ncm.message).startsWith("Item 1: "), j(ncm));
  const ncmOk = montar({ items: [item({ ncm: "10059010", ean: "7891234567895", code: "MILHO-01" })] });
  check("NCM de 8 dígitos, EAN e código do fornecedor passam", ncmOk.ok === true, j(ncmOk));
  const unid = montar({ items: [item({ unit: "UNIDADEGRANDE" })] });
  check("unidade com mais de 6 caracteres: campo items", !unid.ok && unid.field === "items", j(unid));
  const parc0 = montar({ installments: [{ due_date: "2027-01-10", amount: 0 }, { due_date: "2027-02-10", amount: 600 }] });
  check("parcela de valor 0: campo installments, \"Parcela 1: \"", !parc0.ok && parc0.field === "installments" && String(parc0.message).startsWith("Parcela 1: "), j(parc0));
  const parcData = montar({ installments: [{ due_date: "2027-01-10", amount: 300 }, { due_date: "amanhã", amount: 300 }] });
  check("parcela com data ruim: campo installments, \"Parcela 2: \"", !parcData.ok && parcData.field === "installments" && String(parcData.message).startsWith("Parcela 2: "), j(parcData));
  const parcNum = montar({ installments: [{ number: "A/1", due_date: "2027-01-10", amount: 300 }, { number: "A/2", due_date: "2027-02-10", amount: 300 }] });
  check("parcela com number informado mantém o number", parcNum.ok && parcNum.data.installments[0].number === "A/1" && parcNum.data.installments[1].number === "A/2", j(parcNum));
}

// ---------------------------------------------------------------------------------------------
console.log("\n7. supplier_code: o código do fornecedor, ou o derivado da descrição (nunca o número do item)");
{
  const code = (descricao: string, cod?: string) => {
    const r = montar({ items: [item({ description: descricao, ...(cod === undefined ? {} : { code: cod }) })] });
    return r.ok ? (r.data.items[0].supplier_code as string) : `ERRO ${j(r)}`;
  };
  const a = code("Semente de Milho");
  check("sem code: começa com \"D:\" e traz a descrição em maiúscula", a === "D:SEMENTE DE MILHO", a);
  check("a mesma descrição em caixa diferente e com espaços repetidos: o MESMO código", code("  semente   DE milho ") === a, code("  semente   DE milho "));
  check("descrições diferentes: códigos diferentes", code("Semente de Soja") !== a);
  check("o código nunca é o número do item", !/^D:\d$/.test(a) && a !== "1");
  const longa = code("A".repeat(100));
  check("descrição longa: o código sai com \"D:\" + 57 caracteres (59 no total)", longa.length === 59 && longa === `D:${"A".repeat(57)}`, `${longa.length} ${longa}`);
  check("com code informado, vale o code", code("Semente de Milho", "MILHO-01") === "MILHO-01", code("Semente de Milho", "MILHO-01"));
  check("code só com espaços cai na descrição", code("Semente de Milho", "   ") === a, code("Semente de Milho", "   "));
  const doisItens = montar({ items: [item({ description: "Produto X" }), item({ description: "Produto Y" })] });
  check("dois produtos diferentes na mesma nota: supplier_code diferentes", doisItens.ok && doisItens.data.items[0].supplier_code !== doisItens.data.items[1].supplier_code, j(doisItens.data?.items?.map((x: Dado) => x.supplier_code)));
}

// ---------------------------------------------------------------------------------------------
console.log("\n8. transportadora e anotação (Q519): todos opcionais");
{
  const base = montar();
  check("sem NENHUM dos quatro opcionais: monta (nada é obrigatório)", base.ok === true, j(base));
  const nulos = montar({ carrier_name: null, carrier_document: null, freight_payer: null, notes: null });
  check("os quatro como null: monta", nulos.ok === true, j(nulos));
  const vazios = montar({ carrier_name: "", carrier_document: "", freight_payer: "", notes: "" });
  check("os quatro como texto vazio: monta (vazio é ausente)", vazios.ok === true, j(vazios));
  const espacos = montar({ carrier_name: "   ", carrier_document: "  ", notes: "  \n " });
  check("só espaços: monta (vira ausente)", espacos.ok === true, j(espacos));
  const CNPJ_T = cnpjDeTeste("44332211");
  const mascara = `${CNPJ_T.slice(0, 2)}.${CNPJ_T.slice(2, 5)}.${CNPJ_T.slice(5, 8)}/${CNPJ_T.slice(8, 12)}-${CNPJ_T.slice(12)}`;
  const cheios = montar({ carrier_name: "Transportadora Inventada", carrier_document: mascara, freight_payer: "destinatario", notes: "Conferir na chegada" });
  check("com todos preenchidos (CNPJ com máscara): monta", cheios.ok === true, j(cheios));
  const cpfT = montar({ carrier_name: "Autonomo", carrier_document: CPF, freight_payer: "emitente" });
  check("CPF de transportador autônomo: monta", cpfT.ok === true, j(cpfT));
  const docRuim = montar({ carrier_document: "12345678000100" });
  check("carrier_document inválido: recusa no campo carrier_document", !docRuim.ok && docRuim.field === "carrier_document", j(docRuim));
  check("a mensagem do documento inválido", !docRuim.ok && docRuim.message === "Este CNPJ ou CPF não é válido.", docRuim.message);
  const docCurto = montar({ carrier_document: "123" });
  check("carrier_document com tamanho errado: recusa no campo carrier_document", !docCurto.ok && docCurto.field === "carrier_document", j(docCurto));
  const fora = montar({ freight_payer: "ninguem" });
  check("freight_payer fora do enum: recusa no campo freight_payer", !fora.ok && fora.field === "freight_payer", j(fora));
  check("os seis valores do enum de frete são aceitos", ["emitente", "destinatario", "terceiros", "proprio_emitente", "proprio_destinatario", "sem_frete"].every((v) => montar({ freight_payer: v }).ok === true));
  const nome60 = montar({ carrier_name: "T".repeat(60) });
  const nome61 = montar({ carrier_name: "T".repeat(61) });
  check("carrier_name com 60 passa e com 61 recusa no campo carrier_name", nome60.ok === true && !nome61.ok && nome61.field === "carrier_name", j(nome61));
  const n2000 = montar({ notes: "n".repeat(2000) });
  const n2001 = montar({ notes: "n".repeat(2001) });
  check("notes com 2000 passa e com 2001 recusa no campo notes", n2000.ok === true && !n2001.ok && n2001.field === "notes", j(n2001));
}

// ---------------------------------------------------------------------------------------------
console.log("\n9. nota avulsa (séries 890 a 899): a chave traz o CNPJ do órgão, o fornecedor vem do emitter_document");
{
  const ORGAO = cnpjDeTeste("77001122");
  const VENDEDOR = cnpjDeTeste("77001144");
  const chaveAvulsa = (serie: number) => montarNfeXml({ emitente: { cnpj: EMIT, nome: "x" }, destinatario: { cnpj: DEST }, itens: [{ valor: 100 }], serie, documentoNaChave: ORGAO }).chave;
  const CA = chaveAvulsa(890);
  const l890 = lerChaveDigitada(CA) as Dado;
  check("série 890: avulsa true", l890.ok && l890.data.avulsa === true, j(l890));
  check("série 899: avulsa true", (lerChaveDigitada(chaveAvulsa(899)) as Dado).data?.avulsa === true);
  check("série 889: avulsa false", (lerChaveDigitada(chaveAvulsa(889)) as Dado).data?.avulsa === false);
  check("série 900: avulsa false", (lerChaveDigitada(chaveAvulsa(900)) as Dado).data?.avulsa === false);
  check("a chave comum (série 1): avulsa false", (lerChaveDigitada(CHAVE) as Dado).data?.avulsa === false);

  const av = (over: Dado = {}) => montar({ access_key: CA, ...over });
  const semDoc = av();
  check("avulsa SEM emitter_document: 422 no campo emitter_document", !semDoc.ok && semDoc.field === "emitter_document" && semDoc.status === 422, j(semDoc));
  const vazio = av({ emitter_document: "  " });
  check("avulsa com emitter_document só espaços: 422 emitter_document", !vazio.ok && vazio.field === "emitter_document", j(vazio));
  const invalido = av({ emitter_document: "12345678000100" });
  check("avulsa com CNPJ inválido: 422 emitter_document", !invalido.ok && invalido.field === "emitter_document" && invalido.status === 422, j(invalido));
  const curto = av({ emitter_document: "123" });
  check("avulsa com documento de tamanho errado: 422 emitter_document", !curto.ok && curto.field === "emitter_document", j(curto));
  const cnpjOk = av({ emitter_document: VENDEDOR });
  check("avulsa com CNPJ válido: ok, e o emitente é o informado (não o da chave)", cnpjOk.ok && cnpjOk.data.emitente.documento === VENDEDOR && cnpjOk.data.emitente.tipo === "cnpj" && cnpjOk.data.emitente.documento !== ORGAO, j(cnpjOk.data?.emitente));
  const mascara = `${VENDEDOR.slice(0, 2)}.${VENDEDOR.slice(2, 5)}.${VENDEDOR.slice(5, 8)}/${VENDEDOR.slice(8, 12)}-${VENDEDOR.slice(12)}`;
  const comMascara = av({ emitter_document: mascara });
  check("avulsa com CNPJ com máscara: o emitente sai só com dígitos", comMascara.ok && comMascara.data.emitente.documento === VENDEDOR, j(comMascara.data?.emitente));
  const alfa = av({ emitter_document: "12.abc.345/01de-35" });
  check("avulsa com CNPJ alfanumérico da Receita (com máscara e minúsculas): ok, emitente em maiúsculas", alfa.ok && alfa.data.emitente.documento === "12ABC34501DE35" && alfa.data.emitente.tipo === "cnpj", j(alfa.ok ? alfa.data.emitente : alfa));
  const cpfOk = av({ emitter_document: CPF });
  check("avulsa com CPF válido (produtor): ok, emitente CPF igual ao informado", cpfOk.ok && cpfOk.data.emitente.documento === CPF && cpfOk.data.emitente.tipo === "cpf", j(cpfOk.data?.emitente));
  const comum = montar({ emitter_document: VENDEDOR });
  check("fora da avulsa, emitter_document é ignorado e o emitente é o da chave", comum.ok && comum.data.emitente.documento === EMIT && comum.data.emitente.tipo === "cnpj", j(comum.data?.emitente));
  const comumInvalido = montar({ emitter_document: "lixo" });
  check("fora da avulsa, até um emitter_document inválido é ignorado (não recusa)", comumInvalido.ok === true, j(comumInvalido));
  const comumSem = montar();
  check("fora da avulsa, sem emitter_document: o emitente é o da chave", comumSem.ok && comumSem.data.emitente.documento === EMIT, j(comumSem.data?.emitente));
}

console.log(falhas === 0 ? "\n✅ M241 passou" : `\n❌ M241: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
