import { fail, ok, type ActionResult } from "@/lib/actions/types";

/**
 * Meu Empório, Entrega 5 (C46): o leitor de OFX. Função pura, sem banco: recebe o texto do arquivo e devolve a
 * conta, o período, o saldo final e as transações, ou recusa o ARQUIVO INTEIRO (422, campo `file`). Nunca devolve
 * metade: uma linha inválida derruba o arquivo, para o usuário corrigir ou pedir outro ao banco.
 *
 * Aceita OFX 1.x (SGML: cabeçalho `OFXHEADER`, tags de valor sem fechamento) e 2.x (XML). O texto chega já
 * decodificado (o JSON entrega string): acento em USASCII/1252 só se perde se o cliente decodificou errado, e isso
 * não afeta nenhum campo que o leitor usa para casar (FITID, data, valor).
 *
 * Datas (`AAAAMMDD[HHMMSS[.XXX]][[-3:BRT]]`): vale o dia ESCRITO no arquivo, no fuso que o arquivo informa (sem
 * fuso, é o dia local do banco). Não converte para outro fuso: um banco que escreve 20261101000000[0:GMT] quer
 * dizer "1 de novembro", e converter para Brasília o empurraria para 31 de outubro.
 */

export type OfxTransacao = {
  fitid: string;
  /** Dia `AAAA-MM-DD`. */
  postedOn: string;
  /** Com sinal (crédito positivo, débito negativo), em reais com 2 casas. */
  amount: number;
  trnType: string | null;
  description: string | null;
};

export type OfxLido = {
  format: "ofx1" | "ofx2";
  account: { acctId: string; bankId: string | null };
  period: { start: string; end: string } | null;
  ledger: { balance: number; on: string } | null;
  transactions: OfxTransacao[];
};

const recusa = (mensagem: string) => fail("INVALID_OFX", mensagem, 422, "file");

type Evento = { fecha: boolean; tag: string; texto: string };

function decodificar(s: string): string {
  return s
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Cada tag vira um evento, com o texto que vem logo depois dela (vazio nos agregados). */
function eventos(corpo: string): Evento[] {
  const re = /<(\/?)([A-Za-z0-9_.]+)\s*>([^<]*)/g;
  const lista: Evento[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(corpo)) !== null) {
    lista.push({ fecha: m[1] === "/", tag: m[2].toUpperCase(), texto: decodificar(m[3]) });
  }
  return lista;
}

function dataDoOfx(bruto: string | undefined): string | null {
  if (!bruto) return null;
  const m = /^(\d{4})(\d{2})(\d{2})(?:\d{2}(?:\d{2}(?:\d{2})?)?)?(?:\.\d+)?(?:\[[^\]]*\])?$/.exec(bruto.trim());
  if (!m) return null;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/**
 * Ponto ou vírgula como decimal; com os dois, o último é o decimal e o outro é milhar. Mais de 2 casas decimais
 * devolve `"casas"`: `1.234` pode ser 1,234 ou 1234, e arredondar em silêncio erraria o dinheiro do cliente.
 */
function valorDoOfx(bruto: string | undefined): number | null | "casas" {
  if (!bruto) return null;
  let s = bruto.replace(/\s+/g, "");
  const virgula = s.lastIndexOf(",");
  const ponto = s.lastIndexOf(".");
  if (virgula >= 0 && ponto >= 0) {
    s = virgula > ponto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (virgula >= 0) {
    if (s.indexOf(",") !== virgula) return null;
    s = s.replace(",", ".");
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  if ((s.split(".")[1]?.length ?? 0) > 2) return "casas";
  const n = Number(s);
  if (!Number.isFinite(n) || Math.abs(n) > 9_999_999_999.99) return null;
  return Math.round(n * 100) / 100;
}

export function lerOfx(conteudo: string): ActionResult<OfxLido> {
  if (typeof conteudo !== "string" || !conteudo.trim()) return recusa("O arquivo OFX está vazio.");
  const texto = conteudo.replace(/^﻿/, "");
  const inicio = texto.search(/<OFX\s*>/i);
  if (inicio < 0) return recusa("O arquivo não parece um OFX: faltou a marca <OFX>.");
  const prefixo = texto.slice(0, inicio);
  const format: OfxLido["format"] = /<\?xml/i.test(prefixo) || /<\?OFX/i.test(prefixo) ? "ofx2" : "ofx1";

  const lista = eventos(texto.slice(inicio));

  const contas: { acctId: string; bankId: string | null }[] = [];
  let conta: { acctId: string; bankId: string | null } | null = null;
  const periodo: { start?: string; end?: string } = {};
  let saldoBruto: string | undefined;
  let saldoDia: string | undefined;
  let temSaldo = false;
  let dentroDoSaldo = false;
  let dentroDaLista = false;
  let atual: Record<string, string> | null = null;
  const brutas: Record<string, string>[] = [];

  const fecharAtual = () => {
    if (atual) brutas.push(atual);
    atual = null;
  };

  for (const e of lista) {
    if (e.tag === "BANKACCTFROM") {
      if (!e.fecha) conta = { acctId: "", bankId: null };
      else if (conta) {
        contas.push(conta);
        conta = null;
      }
      continue;
    }
    if (e.tag === "LEDGERBAL") {
      dentroDoSaldo = !e.fecha;
      if (!e.fecha) temSaldo = true;
      continue;
    }
    if (e.tag === "BANKTRANLIST") {
      dentroDaLista = !e.fecha;
      if (e.fecha) fecharAtual();
      continue;
    }
    if (e.tag === "STMTTRN") {
      fecharAtual();
      if (!e.fecha) atual = {};
      continue;
    }
    if (e.fecha || e.texto === "") continue;
    if (conta) {
      if (e.tag === "ACCTID") conta.acctId = e.texto;
      else if (e.tag === "BANKID") conta.bankId = e.texto;
    } else if (dentroDoSaldo) {
      if (e.tag === "BALAMT") saldoBruto = e.texto;
      else if (e.tag === "DTASOF") saldoDia = e.texto;
    } else if (atual) {
      if (["TRNTYPE", "DTPOSTED", "TRNAMT", "FITID", "NAME", "MEMO"].includes(e.tag) && !(e.tag in atual)) atual[e.tag] = e.texto;
    } else if (dentroDaLista) {
      if (e.tag === "DTSTART") periodo.start = e.texto;
      else if (e.tag === "DTEND") periodo.end = e.texto;
    }
  }
  fecharAtual();

  if (contas.length === 0 || !contas[0].acctId) return recusa("Arquivo OFX sem a identificação da conta.");
  if (contas.length > 1) return recusa("O arquivo traz mais de uma conta. Exporte um extrato por conta.");
  if (brutas.length === 0) return recusa("Arquivo OFX sem nenhuma transação.");

  const transacoes: OfxTransacao[] = [];
  const vistos = new Set<string>();
  for (let i = 0; i < brutas.length; i++) {
    const b = brutas[i];
    const n = i + 1;
    const fitid = (b.FITID ?? "").trim();
    if (!fitid) return recusa(`Transação ${n} do arquivo sem identificador (FITID).`);
    const postedOn = dataDoOfx(b.DTPOSTED);
    if (!postedOn) return recusa(`Transação ${fitid} com data inválida (${b.DTPOSTED ?? "ausente"}).`);
    const amount = valorDoOfx(b.TRNAMT);
    if (amount === "casas") return recusa(`Transação ${fitid} com valor de mais de 2 casas decimais (${b.TRNAMT}): o arquivo não está em reais com centavos. Nada foi importado.`);
    if (amount === null) return recusa(`Transação ${fitid} com valor inválido (${b.TRNAMT ?? "ausente"}).`);
    // A checagem vale para o que o banco de dados guarda (corte em 255): dois FITIDs que só diferem depois do corte colidiriam.
    const fitidGravado = fitid.slice(0, 255);
    if (vistos.has(fitidGravado)) return recusa(`O identificador ${fitid.slice(0, 40)} aparece mais de uma vez no arquivo.`);
    vistos.add(fitidGravado);
    const nome = b.NAME?.trim() || null;
    const memo = b.MEMO?.trim() || null;
    const descricao = nome && memo && nome !== memo ? `${nome} - ${memo}` : (nome ?? memo);
    transacoes.push({
      fitid: fitidGravado,
      postedOn,
      amount,
      trnType: b.TRNTYPE ? b.TRNTYPE.slice(0, 30) : null,
      description: descricao ? descricao.slice(0, 255) : null,
    });
  }

  let period: OfxLido["period"] = null;
  if (periodo.start || periodo.end) {
    const start = dataDoOfx(periodo.start);
    const end = dataDoOfx(periodo.end);
    if (!start || !end) return recusa("O período do arquivo (DTSTART e DTEND) está inválido.");
    period = { start, end };
  }

  let ledger: OfxLido["ledger"] = null;
  if (temSaldo && saldoBruto !== undefined) {
    const balance = valorDoOfx(saldoBruto);
    if (balance === "casas") return recusa(`Saldo do arquivo com mais de 2 casas decimais (${saldoBruto}). Nada foi importado.`);
    if (balance === null) return recusa(`Saldo do arquivo inválido (${saldoBruto}).`);
    // O Bradesco grava <DTASOF>00000000 (OFX real de 02/12/2026): data zerada é "sem data", como a marca ausente.
    // Sem data nem período, o saldo fica de fora: não há dia para compará-lo, e recusar o arquivo perderia as linhas.
    const diaDoSaldo = saldoDia !== undefined && !/^0+$/.test(saldoDia.trim()) ? saldoDia : undefined;
    if (diaDoSaldo === undefined && !period) {
      ledger = null;
    } else {
      const on = diaDoSaldo !== undefined ? dataDoOfx(diaDoSaldo) : (period?.end ?? null);
      if (!on) return recusa("A data do saldo do arquivo (DTASOF) está inválida.");
      ledger = { balance, on };
    }
  }

  return ok({ format, account: { acctId: contas[0].acctId, bankId: contas[0].bankId }, period, ledger, transactions: transacoes });
}
