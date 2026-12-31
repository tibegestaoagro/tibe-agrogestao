/**
 * Nota impressa lançada à mão (Notas recebidas, F2b): a lógica pura. Sem banco e sem import de servidor,
 * porque a tela usa as mesmas funções no navegador (a chave lida ao lado do campo, o rateio ao vivo).
 * A action revalida tudo aqui em TypeScript puro: o caminho do agente do WhatsApp não passa pelo Zod da rota.
 */
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { cnpjValido, cpfValido, normalizarCnpj } from "@/lib/contatos/cadastro";
import { chaveNfseValida, chaveValida, normalizarChave, partesDaChave, partesDaChaveNfse } from "./chave";
import type { NfeLida } from "./ler-nfe";

export type FretePagoPor =
  | "emitente"
  | "destinatario"
  | "terceiros"
  | "proprio_emitente"
  | "proprio_destinatario"
  | "sem_frete";

export const FRETE_PAGO_POR: readonly FretePagoPor[] = [
  "emitente",
  "destinatario",
  "terceiros",
  "proprio_emitente",
  "proprio_destinatario",
  "sem_frete",
];

export type ChaveDigitada = {
  chave: string;
  uf_codigo: string;
  aamm: string;
  /** Na nota avulsa, é o CNPJ do órgão que emitiu (a Fazenda), não o de quem vendeu. */
  emitente: { documento: string; tipo: "cnpj" | "cpf" };
  modelo: string;
  serie: number;
  numero: number;
  /** Séries 890 a 899: nota avulsa, emitida pelo fisco. Quem vendeu vem em `emitter_document`. */
  avulsa: boolean;
};

export type ItemDigitado = {
  code?: string | null;
  description: string;
  cfop: string;
  unit: string;
  quantity: number;
  unit_price: number;
  amount: number;
  ncm?: string | null;
  ean?: string | null;
};

export type ParcelaDigitada = {
  number?: string | null;
  due_date: string;
  amount: number;
};

export type NotaDigitadaEntrada = {
  access_key: string;
  issued_on: string;
  operation_nature?: string | null;
  items: ItemDigitado[];
  freight?: number | null;
  discount?: number | null;
  other_expenses?: number | null;
  total_invoice?: number | null;
  installments?: ParcelaDigitada[] | null;
  carrier_name?: string | null;
  carrier_document?: string | null;
  freight_payer?: string | null;
  notes?: string | null;
  /** Só na nota avulsa (séries 890 a 899), e lá obrigatório: o CNPJ ou CPF de quem vendeu. */
  emitter_document?: string | null;
};

export type ItemDigitadoPronto = {
  /** Posição na nota, a partir de 1. */
  item_number: number;
  supplier_code: string;
  description: string;
  cfop: string;
  unit: string;
  quantity: number;
  unit_price: number;
  amount_cent: number;
  freight_cent: number;
  discount_cent: number;
  other_cent: number;
  ncm: string | null;
  ean: string | null;
};

export type ParcelaDigitadaPronta = {
  number: string;
  due_date: string;
  amount_cent: number;
};

export type NotaDigitadaPronta = {
  chave: ChaveDigitada;
  /** Quem vendeu: o da chave, ou, na nota avulsa, o informado em `emitter_document`. É o fornecedor. */
  emitente: { documento: string; tipo: "cnpj" | "cpf" };
  issued_on: string;
  operation_nature: string | null;
  items: ItemDigitadoPronto[];
  freight_cent: number;
  discount_cent: number;
  other_cent: number;
  total_invoice_cent: number;
  installments: ParcelaDigitadaPronta[];
  carrier_name: string | null;
  /** Só dígitos (CNPJ de 14 ou CPF de 11), ou nulo. */
  carrier_document: string | null;
  freight_payer: FretePagoPor | null;
  notes: string | null;
};

const UF_POR_CODIGO: Record<string, string> = {
  "11": "Rondônia",
  "12": "Acre",
  "13": "Amazonas",
  "14": "Roraima",
  "15": "Pará",
  "16": "Amapá",
  "17": "Tocantins",
  "21": "Maranhão",
  "22": "Piauí",
  "23": "Ceará",
  "24": "Rio Grande do Norte",
  "25": "Paraíba",
  "26": "Pernambuco",
  "27": "Alagoas",
  "28": "Sergipe",
  "29": "Bahia",
  "31": "Minas Gerais",
  "32": "Espírito Santo",
  "33": "Rio de Janeiro",
  "35": "São Paulo",
  "41": "Paraná",
  "42": "Santa Catarina",
  "43": "Rio Grande do Sul",
  "50": "Mato Grosso do Sul",
  "51": "Mato Grosso",
  "52": "Goiás",
  "53": "Distrito Federal",
};

/** Nome da UF pelo código do IBGE da chave (11 a 53), ou `null` se o código não existe. */
export function ufDaChave(codigo: string): string | null {
  return UF_POR_CODIGO[codigo] ?? null;
}

/** Q581: o Bipar da compra não aceita NFS-e, mas diz por onde ela entra. */
export const FRASE_CHAVE_DE_NFSE = "Esta é a chave de uma nota de serviço (NFS-e). Importe o XML dela em Importar XML.";
/** Q689: a nota de serviço digitada entra pelo Bipar nota, não pela nota impressa. */
const FRASE_CHAVE_DE_NFSE_IMPRESSA = "Nota de serviço não se lança aqui. Use Bipar nota, em Notas recebidas.";

/** Lê e confere a chave colada ou digitada: dígito, modelo 55, emitente CNPJ ou CPF (produtor rural). */
export function lerChaveDigitada(entrada: string): ActionResult<ChaveDigitada> {
  const chave = normalizarChave(entrada);
  if (chaveNfseValida(chave)) return fail("CHAVE_DE_NFSE", FRASE_CHAVE_DE_NFSE_IMPRESSA, 422, "access_key");
  if (!chaveValida(chave)) {
    return fail("CHAVE_INVALIDA", "Este código não é uma chave de NF-e.", 422, "access_key");
  }
  const p = partesDaChave(chave);
  if (p.modelo !== "55") {
    return fail(
      "NFE_MODELO",
      "Esta chave não é de uma NF-e modelo 55. Só notas de compra para a empresa (modelo 55) entram aqui.",
      422,
      "access_key",
    );
  }
  let emitente: ChaveDigitada["emitente"];
  if (cnpjValido(p.cnpj)) {
    emitente = { documento: p.cnpj, tipo: "cnpj" };
  } else if (p.cnpj.startsWith("000") && cpfValido(p.cnpj.slice(3))) {
    emitente = { documento: p.cnpj.slice(3), tipo: "cpf" };
  } else {
    return fail("CHAVE_INVALIDA", "O CNPJ ou CPF de quem emitiu, dentro da chave, não é válido.", 422, "access_key");
  }
  if (!/^\d+$/.test(p.serie) || !/^\d+$/.test(p.numero)) {
    return fail("CHAVE_INVALIDA", "Este código não é uma chave de NF-e.", 422, "access_key");
  }
  return ok({
    chave,
    uf_codigo: p.cUF,
    aamm: p.aamm,
    emitente,
    modelo: p.modelo,
    serie: Number(p.serie),
    numero: Number(p.numero),
    avulsa: Number(p.serie) >= 890 && Number(p.serie) <= 899,
  });
}

/**
 * Divide `totalCent` na proporção dos pesos, em centavos inteiros, e a soma é exata. Os centavos que sobram do
 * arredondamento vão, um a um, aos itens com a maior fração (no empate, o de trás primeiro). Assim um item de peso
 * zero nunca recebe centavo, e nenhuma parte passa do arredondamento para cima da sua parte exata: com o desconto
 * de R$ 0,02 sobre itens de R$ 10,00, R$ 10,00, R$ 10,00 e R$ 0,00, o último não fica negativo.
 * Pesos todos zero rateiam por igual (o resto vai para o último). Lista vazia devolve lista vazia.
 */
export function ratear(totalCent: number, pesosCent: number[]): number[] {
  const n = pesosCent.length;
  if (n === 0) return [];
  const total = BigInt(Math.round(totalCent));
  const pesos = pesosCent.map((p) => BigInt(Math.round(p)));
  const somaPesos = pesos.reduce((a, p) => a + p, BigInt(0));
  if (somaPesos === BigInt(0)) {
    const partes = Array.from({ length: n }, () => total / BigInt(n));
    partes[n - 1] = total - (total / BigInt(n)) * BigInt(n - 1);
    return partes.map(Number);
  }
  const partes = pesos.map((p) => (total * p) / somaPesos);
  const fracoes = pesos.map((p) => (total * p) % somaPesos);
  let sobra = total - partes.reduce((a, p) => a + p, BigInt(0));
  const ordem = Array.from({ length: n }, (_, i) => i).sort((a, b) =>
    fracoes[a] === fracoes[b] ? b - a : fracoes[b] > fracoes[a] ? 1 : -1,
  );
  const passo = sobra < BigInt(0) ? BigInt(-1) : BigInt(1);
  for (let k = 0; sobra !== BigInt(0) && k < n; k++) {
    partes[ordem[k]] += passo;
    sobra -= passo;
  }
  partes[n - 1] += sobra;
  return partes.map(Number);
}

const MOEDA_TOL = 1e-6;

function paraCentavos(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const c = Math.round(v * 100);
  if (Math.abs(v * 100 - c) > MOEDA_TOL * Math.max(1, Math.abs(c))) return null;
  return c;
}

function casasAte(v: number, casas: number): boolean {
  const f = 10 ** casas;
  return Math.abs(v * f - Math.round(v * f)) <= MOEDA_TOL * Math.max(1, Math.abs(v * f));
}

function dataValida(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Texto opcional: ausente, nulo, vazio ou só espaço vira `null`; não texto ou longo demais recusa no campo. */
function textoOpcional(v: unknown, campo: string, max: number, rotulo: string): ActionResult<string | null> {
  if (v === undefined || v === null) return ok(null);
  if (typeof v !== "string") return fail("VALIDATION_ERROR", `${rotulo} precisa ser um texto.`, 422, campo);
  const t = v.trim();
  if (!t) return ok(null);
  if (t.length > max) return fail("VALIDATION_ERROR", `${rotulo} aceita no máximo ${max} caracteres.`, 422, campo);
  return ok(t);
}

function valorOpcional(v: unknown, campo: string, rotulo: string): ActionResult<number> {
  if (v === undefined || v === null) return ok(0);
  const c = paraCentavos(v);
  if (c === null) return fail("VALIDATION_ERROR", `${rotulo} precisa ser um valor em reais, com até 2 casas.`, 422, campo);
  if (c < 0) return fail("VALIDATION_ERROR", `${rotulo} não pode ser negativo.`, 422, campo);
  return ok(c);
}

function codigoDoItem(code: string | null, descricao: string): string {
  if (code) return code;
  // Plano F2b, costura 1: "D:" + a descrição normalizada cortada em 57 caracteres.
  return `D:${descricao.toUpperCase().replace(/\s+/g, " ").trim().slice(0, 57).trimEnd()}`;
}

function itemPronto(it: ItemDigitado, i: number): ActionResult<Omit<ItemDigitadoPronto, "freight_cent" | "discount_cent" | "other_cent">> {
  const rotulo = `Item ${i + 1}: `;
  const recusa = (msg: string) => fail("VALIDATION_ERROR", `${rotulo}${msg}`, 422, "items");
  if (typeof it !== "object" || it === null) return recusa("dados inválidos.");
  const descricao = typeof it.description === "string" ? it.description.trim().replace(/\s+/g, " ") : "";
  if (!descricao) return recusa("informe a descrição.");
  if (descricao.length > 120) return recusa("a descrição aceita no máximo 120 caracteres.");
  const code = typeof it.code === "string" ? it.code.trim() : "";
  if (code.length > 60) return recusa("o código aceita no máximo 60 caracteres.");
  const cfop = typeof it.cfop === "string" ? it.cfop.trim() : "";
  if (!/^\d{4}$/.test(cfop)) return recusa("o CFOP tem 4 números.");
  const unit = typeof it.unit === "string" ? it.unit.trim() : "";
  if (!unit) return recusa("informe a unidade.");
  if (unit.length > 6) return recusa("a unidade aceita no máximo 6 caracteres.");
  if (typeof it.quantity !== "number" || !Number.isFinite(it.quantity) || it.quantity <= 0) {
    return recusa("a quantidade precisa ser maior que zero.");
  }
  if (!casasAte(it.quantity, 4)) return recusa("a quantidade aceita no máximo 4 casas decimais.");
  if (typeof it.unit_price !== "number" || !Number.isFinite(it.unit_price) || it.unit_price < 0) {
    return recusa("o preço unitário não pode ser negativo.");
  }
  if (!casasAte(it.unit_price, 10)) return recusa("o preço unitário aceita no máximo 10 casas decimais.");
  const cent = paraCentavos(it.amount);
  if (cent === null) return recusa("o valor do item precisa ser em reais, com até 2 casas.");
  if (cent < 0) return recusa("o valor do item não pode ser negativo.");
  const ncm = typeof it.ncm === "string" ? it.ncm.replace(/[\s.]/g, "") : "";
  if (ncm && !/^\d{8}$/.test(ncm)) return recusa("o NCM tem 8 números.");
  const ean = typeof it.ean === "string" ? it.ean.replace(/\s/g, "") : "";
  if (ean && !/^\d{8,14}$/.test(ean)) return recusa("o código de barras tem de 8 a 14 números.");
  return ok({
    item_number: i + 1,
    supplier_code: codigoDoItem(code || null, descricao),
    description: descricao,
    cfop,
    unit,
    quantity: it.quantity,
    unit_price: it.unit_price,
    amount_cent: cent,
    ncm: ncm || null,
    ean: ean || null,
  });
}

function transportadora(
  entrada: NotaDigitadaEntrada,
): ActionResult<{ carrier_name: string | null; carrier_document: string | null; freight_payer: FretePagoPor | null }> {
  const nome = textoOpcional(entrada.carrier_name, "carrier_name", 60, "O nome da transportadora");
  if (!nome.ok) return nome;

  let documento: string | null = null;
  const bruto = entrada.carrier_document;
  if (bruto !== undefined && bruto !== null) {
    if (typeof bruto !== "string") {
      return fail("VALIDATION_ERROR", "Este CNPJ ou CPF não é válido.", 422, "carrier_document");
    }
    const limpo = normalizarCnpj(bruto);
    if (limpo) {
      if (/^\d{11}$/.test(limpo) && cpfValido(limpo)) documento = limpo;
      else if (limpo.length === 14 && cnpjValido(limpo)) documento = limpo;
      else return fail("VALIDATION_ERROR", "Este CNPJ ou CPF não é válido.", 422, "carrier_document");
    }
  }

  let frete: FretePagoPor | null = null;
  const f = entrada.freight_payer;
  if (f !== undefined && f !== null) {
    const t = typeof f === "string" ? f.trim() : null;
    if (t === null) return fail("VALIDATION_ERROR", "Escolha uma das opções de frete.", 422, "freight_payer");
    if (t) {
      const achado = FRETE_PAGO_POR.find((v) => v === t);
      if (!achado) return fail("VALIDATION_ERROR", "Escolha uma das opções de frete.", 422, "freight_payer");
      frete = achado;
    }
  }
  return ok({ carrier_name: nome.data, carrier_document: documento, freight_payer: frete });
}

/**
 * Valida e normaliza a nota impressa digitada. `hojeIso` (AAAA-MM-DD, de Brasília) é injetado para a função
 * continuar pura. Devolve centavos, com frete, desconto e outras do cabeçalho já rateados entre os itens.
 */
export function montarNotaDigitada(entrada: NotaDigitadaEntrada, hojeIso: string): ActionResult<NotaDigitadaPronta> {
  const chave = lerChaveDigitada(typeof entrada.access_key === "string" ? entrada.access_key : "");
  if (!chave.ok) return chave;

  const issued = typeof entrada.issued_on === "string" ? entrada.issued_on.trim() : "";
  if (!dataValida(issued)) {
    return fail("VALIDATION_ERROR", "Informe a data de emissão da nota (dia, mês e ano).", 422, "issued_on");
  }
  if (issued > hojeIso) {
    return fail("VALIDATION_ERROR", "A data de emissão não pode ser no futuro.", 422, "issued_on");
  }
  if (issued.slice(2, 4) + issued.slice(5, 7) !== chave.data.aamm) {
    return fail(
      "VALIDATION_ERROR",
      `O mês e o ano da emissão não batem com a chave (a chave diz ${chave.data.aamm.slice(2)}/20${chave.data.aamm.slice(0, 2)}).`,
      422,
      "issued_on",
    );
  }

  const natureza = textoOpcional(entrada.operation_nature, "operation_nature", 60, "A natureza da operação");
  if (!natureza.ok) return natureza;

  if (!Array.isArray(entrada.items) || entrada.items.length === 0) {
    return fail("VALIDATION_ERROR", "Informe ao menos um item da nota.", 422, "items");
  }
  if (entrada.items.length > 200) {
    return fail("VALIDATION_ERROR", "Uma nota aceita no máximo 200 itens.", 422, "items");
  }
  const itens: Omit<ItemDigitadoPronto, "freight_cent" | "discount_cent" | "other_cent">[] = [];
  for (let i = 0; i < entrada.items.length; i++) {
    const r = itemPronto(entrada.items[i], i);
    if (!r.ok) return r;
    itens.push(r.data);
  }

  const frete = valorOpcional(entrada.freight, "freight", "O frete");
  if (!frete.ok) return frete;
  const desconto = valorOpcional(entrada.discount, "discount", "O desconto");
  if (!desconto.ok) return desconto;
  const outras = valorOpcional(entrada.other_expenses, "other_expenses", "As outras despesas");
  if (!outras.ok) return outras;

  const somaItens = itens.reduce((a, it) => a + it.amount_cent, 0);
  const total = somaItens + frete.data + outras.data - desconto.data;
  if (total < 0) {
    return fail("VALIDATION_ERROR", "O desconto não pode ser maior que o valor da nota.", 422, "discount");
  }

  if (entrada.total_invoice !== undefined && entrada.total_invoice !== null) {
    const informado = paraCentavos(entrada.total_invoice);
    if (informado === null || informado < 0) {
      return fail("VALIDATION_ERROR", "O total da nota precisa ser um valor em reais, com até 2 casas.", 422, "total_invoice");
    }
    if (informado !== total) {
      return fail(
        "NFE_TOTAL_DIVERGENTE",
        `O total impresso na nota (${brl(informado)}) não bate com a conta dos itens, frete, outras despesas e desconto (${brl(total)}). Confira os valores digitados.`,
        422,
        "total_invoice",
      );
    }
  }

  const pesos = itens.map((it) => it.amount_cent);
  const rFrete = ratear(frete.data, pesos);
  const rDesc = ratear(desconto.data, pesos);
  const rOutras = ratear(outras.data, pesos);
  const itensProntos: ItemDigitadoPronto[] = itens.map((it, i) => ({
    ...it,
    freight_cent: rFrete[i],
    discount_cent: rDesc[i],
    other_cent: rOutras[i],
  }));

  const parcelas: ParcelaDigitadaPronta[] = [];
  if (entrada.installments !== undefined && entrada.installments !== null) {
    if (!Array.isArray(entrada.installments)) {
      return fail("VALIDATION_ERROR", "As parcelas precisam ser uma lista.", 422, "installments");
    }
    if (entrada.installments.length > 120) {
      return fail("VALIDATION_ERROR", "Uma nota aceita no máximo 120 parcelas.", 422, "installments");
    }
    for (let i = 0; i < entrada.installments.length; i++) {
      const p = entrada.installments[i];
      const recusa = (msg: string) => fail("VALIDATION_ERROR", `Parcela ${i + 1}: ${msg}`, 422, "installments");
      if (typeof p !== "object" || p === null) return recusa("dados inválidos.");
      const venc = typeof p.due_date === "string" ? p.due_date.trim() : "";
      if (!dataValida(venc)) return recusa("informe o vencimento (dia, mês e ano).");
      const cent = paraCentavos(p.amount);
      if (cent === null) return recusa("o valor precisa ser em reais, com até 2 casas.");
      if (cent <= 0) return recusa("o valor precisa ser maior que zero.");
      const num = typeof p.number === "string" ? p.number.trim() : "";
      if (num.length > 60) return recusa("o número aceita no máximo 60 caracteres.");
      parcelas.push({ number: num || String(i + 1).padStart(3, "0"), due_date: venc, amount_cent: cent });
    }
    if (parcelas.length > 0) {
      const somaParcelas = parcelas.reduce((a, p) => a + p.amount_cent, 0);
      if (somaParcelas !== total) {
        return fail(
          "NFE_PARCELAS_DIVERGENTES",
          `As parcelas somam ${brl(somaParcelas)}, e a nota vale ${brl(total)}. Ajuste os valores ou os vencimentos.`,
          422,
          "installments",
        );
      }
    }
  }

  const transp = transportadora(entrada);
  if (!transp.ok) return transp;
  const notas = textoOpcional(entrada.notes, "notes", 2000, "A anotação");
  if (!notas.ok) return notas;

  // Nota avulsa: a chave traz o CNPJ da Fazenda; quem vendeu é informado à parte.
  let emitente = chave.data.emitente;
  if (chave.data.avulsa) {
    const doc = typeof entrada.emitter_document === "string" ? normalizarCnpj(entrada.emitter_document) : "";
    if (doc.length === 14 && cnpjValido(doc)) emitente = { documento: doc, tipo: "cnpj" };
    else if (doc.length === 11 && cpfValido(doc)) emitente = { documento: doc, tipo: "cpf" };
    else {
      return fail(
        "VALIDATION_ERROR",
        "Esta é uma nota avulsa (série 890 a 899): a chave traz o CNPJ da Fazenda, não o de quem vendeu. Informe o CNPJ ou CPF de quem vendeu, como está no quadro do emitente da nota.",
        422,
        "emitter_document",
      );
    }
  }

  return ok({
    chave: chave.data,
    emitente,
    issued_on: issued,
    operation_nature: natureza.data,
    items: itensProntos,
    freight_cent: frete.data,
    discount_cent: desconto.data,
    other_cent: outras.data,
    total_invoice_cent: total,
    installments: parcelas,
    carrier_name: transp.data.carrier_name,
    carrier_document: transp.data.carrier_document,
    freight_payer: transp.data.freight_payer,
    notes: notas.data,
  });
}

export type NfseDigitadaEntrada = {
  access_key: string;
  issued_on: string;
  description: string;
  service_amount: number;
  deductions?: number | null;
  due_on?: string | null;
  notes?: string | null;
};

export type NfseDigitadaPronta = {
  chave: string;
  numero: number;
  serie: 0;
  emitente: { documento: string; tipo: "cnpj" | "cpf" };
  issued_on: string;
  descricao: string;
  /** em centavos */
  valor_servico: number;
  valor_liquido: number;
  totals: { produtos: number; frete: number; seguro: number; desconto: number; outras: number; ipi: number; icms_st: number; nota: number };
  items: NfeLida["itens"];
  installments: NfeLida["duplicatas"];
  notes: string | null;
};

/** O maior número que a coluna da nota guarda. */
const MAIOR_NUMERO_DE_NOTA = 2147483647;

/** A NFS-e digitada (Q689), no formato que a gravação da nota recebe. `hojeIso` é de Brasília. */
export function montarNfseDigitada(entrada: NfseDigitadaEntrada, hojeIso: string): ActionResult<NfseDigitadaPronta> {
  const chave = normalizarChave(typeof entrada.access_key === "string" ? entrada.access_key : "");
  const chaveRuim = () => fail("CHAVE_INVALIDA", "Este código não é uma chave de nota de serviço (NFS-e).", 422, "access_key");
  if (!chaveNfseValida(chave)) return chaveRuim();
  const p = partesDaChaveNfse(chave);
  const emitente: NfseDigitadaPronta["emitente"] =
    p.tipoInscricao === "1" ? { documento: p.inscricao.slice(3), tipo: "cpf" } : { documento: p.inscricao, tipo: "cnpj" };
  if (!(emitente.tipo === "cpf" ? cpfValido(emitente.documento) : cnpjValido(emitente.documento))) {
    return fail("CHAVE_INVALIDA", "O CNPJ ou CPF de quem prestou o serviço, dentro da chave, não é válido.", 422, "access_key");
  }
  const numero = Number(p.numero);
  if (numero > MAIOR_NUMERO_DE_NOTA) {
    return fail("NFSE_NUMERO", "O número desta nota de serviço é maior do que o Tibé consegue guardar.", 422, "access_key");
  }

  const issued = typeof entrada.issued_on === "string" ? entrada.issued_on.trim() : "";
  if (!dataValida(issued)) {
    return fail("VALIDATION_ERROR", "Informe a data de emissão da nota (dia, mês e ano).", 422, "issued_on");
  }
  if (issued > hojeIso) return fail("VALIDATION_ERROR", "A data de emissão não pode ser futura.", 422, "issued_on");

  const descricao = textoOpcional(entrada.description, "description", 2000, "A descrição");
  if (!descricao.ok) return descricao;
  if (!descricao.data) return fail("VALIDATION_ERROR", "Informe a descrição do serviço.", 422, "description");

  const servico = paraCentavos(entrada.service_amount);
  if (servico === null) {
    return fail("VALIDATION_ERROR", "O valor do serviço precisa ser um valor em reais, com até 2 casas.", 422, "service_amount");
  }
  const descontos = valorOpcional(entrada.deductions, "deductions", "Descontos e retenções");
  if (!descontos.ok) return descontos;
  const liquido = servico - descontos.data;
  if (liquido <= 0) return fail("VALIDATION_ERROR", "O valor líquido precisa ser maior que zero.", 422, "service_amount");

  const venc = textoOpcional(entrada.due_on, "due_on", 10, "O vencimento");
  if (!venc.ok) return venc;
  if (venc.data && !dataValida(venc.data)) {
    return fail("VALIDATION_ERROR", "Informe o vencimento (dia, mês e ano).", 422, "due_on");
  }
  const notas = textoOpcional(entrada.notes, "notes", 2000, "A anotação");
  if (!notas.ok) return notas;

  return ok({
    chave,
    numero,
    serie: 0,
    emitente,
    issued_on: issued,
    descricao: descricao.data,
    valor_servico: servico,
    valor_liquido: liquido,
    totals: { produtos: servico, frete: 0, seguro: 0, desconto: descontos.data, outras: 0, ipi: 0, icms_st: 0, nota: liquido },
    items: [
      {
        numero: 1,
        codigo: "SERVICO",
        descricao: descricao.data.replace(/\s+/g, " ").slice(0, 120).trim(),
        ean: null,
        ncm: null,
        cfop: "",
        unidade: "UN",
        quantidade: "1",
        valor_unitario: (servico / 100).toFixed(2),
        valor: servico,
        frete: 0,
        seguro: 0,
        desconto: descontos.data,
        outras: 0,
        ipi: 0,
        icms_st: 0,
        em_total: true,
      },
    ],
    installments: venc.data ? [{ numero: "001", vencimento: venc.data, valor: liquido }] : [],
    notes: notas.data,
  });
}

function brl(cent: number): string {
  const abs = Math.abs(cent);
  const inteiro = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${cent < 0 ? "-" : ""}R$ ${inteiro},${String(abs % 100).padStart(2, "0")}`;
}
