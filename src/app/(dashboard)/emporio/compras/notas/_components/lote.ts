/** Lógica pura do envio de vários XMLs de uma vez (sem React, sem servidor). */

export const MAXIMO_EM_BYTES = 1024 * 1024;
export const MAXIMO_DE_ARQUIVOS = 100;

export type SituacaoDoArquivo = "esperando" | "importada" | "repetida" | "nao_oficial" | "recusada" | "nao_enviada";
export type LinhaDoLote = {
  nome: string;
  situacao: SituacaoDoArquivo;
  mensagem?: string;
  notaId?: string;
  podeAceitar?: boolean;
};
/** O mesmo formato que `apiPost` devolve (src/lib/client-api.ts). */
export type RespostaDaImportacao =
  | { ok: true; data: { id: string } }
  | { ok: false; code: string; message: string; field?: string; details?: Record<string, unknown> };

export function recusaLocal(arquivo: { name: string; size: number }): string | null {
  if (!arquivo.name.toLowerCase().endsWith(".xml")) return "Não é um arquivo .xml.";
  if (arquivo.size > MAXIMO_EM_BYTES) return "O arquivo passa de 1 MB. Uma NF-e tem bem menos que isso.";
  return null;
}

export function recusaDoLote(quantidade: number): string | null {
  if (quantidade === 0) return "Escolha o arquivo XML da nota.";
  if (quantidade > MAXIMO_DE_ARQUIVOS) return `Escolha até ${MAXIMO_DE_ARQUIVOS} arquivos por vez. Você escolheu ${quantidade}.`;
  return null;
}

export function linhaDaResposta(nome: string, res: RespostaDaImportacao): LinhaDoLote {
  if (res.ok) return { nome, situacao: "importada", notaId: res.data.id };
  if (res.code === "NFE_REPETIDA") {
    const id = res.details?.id;
    return { nome, situacao: "repetida", mensagem: res.message, notaId: typeof id === "string" ? id : undefined };
  }
  if (res.code === "NFE_ASSINATURA_NAO_OFICIAL") {
    return { nome, situacao: "nao_oficial", mensagem: res.message, podeAceitar: res.details?.pode_aceitar === true };
  }
  return { nome, situacao: "recusada", mensagem: res.message };
}

export function aceitaveis(linhas: LinhaDoLote[]): number[] {
  const indices: number[] = [];
  linhas.forEach((linha, i) => {
    if (linha.situacao === "nao_oficial" && linha.podeAceitar) indices.push(i);
  });
  return indices;
}

const ROTULOS: { situacao: SituacaoDoArquivo; um: string; varios: string }[] = [
  { situacao: "importada", um: "importada", varios: "importadas" },
  { situacao: "repetida", um: "já estava no Tibé", varios: "já estavam no Tibé" },
  { situacao: "nao_oficial", um: "com assinatura não oficial", varios: "com assinatura não oficial" },
  { situacao: "recusada", um: "recusada", varios: "recusadas" },
  { situacao: "nao_enviada", um: "não enviada", varios: "não enviadas" },
];

export function resumoDoLote(linhas: LinhaDoLote[]): string {
  const partes: string[] = [];
  for (const { situacao, um, varios } of ROTULOS) {
    const n = linhas.filter((l) => l.situacao === situacao).length;
    if (n > 0) partes.push(`${n} ${n === 1 ? um : varios}`);
  }
  return partes.join(", ");
}

/** O código que a linha recebe quando o envio lança (rede caída), para `motivoDaInterrupcao`. */
export const FALHA_DE_REDE = "FALHA_DE_REDE";

/** Por que parar o lote, dados os códigos dos envios feitos até agora, na ordem; null para seguir. */
export function motivoDaInterrupcao(codigos: string[]): string | null {
  if (codigos[codigos.length - 1] === "UNAUTHORIZED") {
    return "Sua sessão expirou. Entre de novo e envie os arquivos que ficaram como Não enviada.";
  }
  if (codigos.length >= 3 && codigos.slice(-3).every((c) => c === FALHA_DE_REDE)) {
    return "Sem conexão com o Tibé. Confira a internet e envie de novo os arquivos que ficaram como Não enviada.";
  }
  return null;
}

/** O código que o servidor devolve na 31ª importação da pessoa em 10 minutos. Não para o lote: entra na fila. */
export const LIMITE_ATINGIDO = "RATE_LIMITED";
/** Entre uma tentativa e outra enquanto o limite não libera. */
export const ESPERA_DA_FILA_MS = 60_000;

/**
 * Envia um arquivo; se o servidor responder RATE_LIMITED, chama aoEsperar(ateQuando) e tenta de novo depois de
 * ESPERA_DA_FILA_MS, quantas vezes precisar. Devolve a primeira resposta que não for RATE_LIMITED, ou null se
 * deveParar() estiver verdadeiro depois de uma espera. Cada espera é UMA chamada dormir(ESPERA_DA_FILA_MS).
 */
export async function enviarComFila(
  enviar: () => Promise<RespostaDaImportacao>,
  aoEsperar: (ateQuando: Date) => void,
  deveParar: () => boolean,
  dormir: (ms: number) => Promise<void>,
  agora: () => number,
): Promise<RespostaDaImportacao | null> {
  for (;;) {
    const res = await enviar();
    if (res.ok || res.code !== LIMITE_ATINGIDO) return res;
    // O Parar chegou com o envio no ar: não há o que esperar.
    if (deveParar()) return null;
    aoEsperar(new Date(agora() + ESPERA_DA_FILA_MS));
    await dormir(ESPERA_DA_FILA_MS);
    if (deveParar()) return null;
  }
}

export async function enviarEmSequencia(
  total: number,
  enviarUm: (i: number) => Promise<void>,
  deveParar: () => boolean,
): Promise<number> {
  let chamados = 0;
  for (let i = 0; i < total; i++) {
    if (i > 0 && deveParar()) break;
    chamados += 1;
    try {
      await enviarUm(i);
    } catch {
      // um arquivo que falha não interrompe os seguintes
    }
  }
  return chamados;
}
