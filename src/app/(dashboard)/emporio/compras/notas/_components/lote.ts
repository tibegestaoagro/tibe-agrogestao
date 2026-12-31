/** Lógica pura do envio de vários XMLs de uma vez (sem React, sem servidor). */

export const MAXIMO_EM_BYTES = 1024 * 1024;
export const MAXIMO_DE_ARQUIVOS = 100;

export type SituacaoDoArquivo = "esperando" | "importada" | "trocada" | "repetida" | "nao_oficial" | "nao_conferida" | "recusada" | "nao_enviada";
export type LinhaDoLote = {
  nome: string;
  situacao: SituacaoDoArquivo;
  mensagem?: string;
  notaId?: string;
  podeAceitar?: boolean;
  /** Só na recusa de CNPJ: as empresas da conta, para o painel mostrar a lista uma vez (não uma por linha). */
  empresas?: EmpresaDaConta[];
  /** O mesmo para as lojas ativas com CNPJ (Q518): a nota também vale pelo CNPJ da loja. */
  lojas?: EmpresaDaConta[];
};
export type EmpresaDaConta = { nome: string; documento: string | null };
/** O mesmo formato que `apiPost` devolve (src/lib/client-api.ts). */
export type RespostaDaImportacao =
  | { ok: true; data: { id: string; replaced_original?: true } }
  | { ok: false; code: string; message: string; field?: string; details?: Record<string, unknown> };

export function recusaLocal(arquivo: { name: string; size: number }): string | null {
  if (!arquivo.name.toLowerCase().endsWith(".xml")) return "Não é um arquivo .xml.";
  if (arquivo.size > MAXIMO_EM_BYTES) return "O arquivo passa de 1 MB. Uma nota fiscal tem bem menos que isso.";
  return null;
}

export function recusaDoLote(quantidade: number): string | null {
  if (quantidade === 0) return "Escolha o arquivo XML da nota.";
  if (quantidade > MAXIMO_DE_ARQUIVOS) return `Escolha até ${MAXIMO_DE_ARQUIVOS} arquivos por vez. Você escolheu ${quantidade}.`;
  return null;
}

export function linhaDaResposta(nome: string, res: RespostaDaImportacao): LinhaDoLote {
  // Q688: a nota já existia como cópia e o XML original tomou o lugar dela.
  if (res.ok) return { nome, situacao: res.data.replaced_original ? "trocada" : "importada", notaId: res.data.id };
  if (res.code === "NFE_REPETIDA") {
    const id = res.details?.id;
    return { nome, situacao: "repetida", mensagem: res.message, notaId: typeof id === "string" ? id : undefined };
  }
  if (res.code === "NFE_ORIGINAL_DIFERENTE") {
    const id = res.details?.id;
    return { nome, situacao: "recusada", mensagem: res.message, notaId: typeof id === "string" ? id : undefined };
  }
  if (res.code === "NFE_ASSINATURA_NAO_OFICIAL") {
    return { nome, situacao: "nao_oficial", mensagem: res.message, podeAceitar: res.details?.pode_aceitar === true };
  }
  // Sem `pode_aceitar` (a F2a) a recusa fica como está: só o servidor diz se o aceite existe.
  if (res.code === "NFE_SEM_ASSINATURA" && res.details?.pode_aceitar === true) {
    return { nome, situacao: "nao_conferida", mensagem: res.message, podeAceitar: true };
  }
  if (res.code === "NFE_OUTRO_CNPJ") {
    const empresas = empresasDosDetalhes(res.details?.empresas);
    const lojas = empresasDosDetalhes(res.details?.lojas);
    return {
      nome,
      situacao: "recusada",
      // Sem empresa nem loja para listar, o aviso acima da lista não aparece: a linha fica com a frase inteira, que
      // diz para cadastrar a empresa.
      mensagem: empresas.length > 0 || lojas.length > 0 ? mensagemCurtaDoCnpj(res.message) : res.message,
      ...(empresas.length > 0 ? { empresas } : {}),
      ...(lojas.length > 0 ? { lojas } : {}),
    };
  }
  return { nome, situacao: "recusada", mensagem: res.message };
}

/** Lista de `details.empresas` e de `details.lojas` do servidor (mesmo formato: nome e documento); formato fora do contrato é ignorado, nunca lança. */
function empresasDosDetalhes(valor: unknown): EmpresaDaConta[] {
  if (!Array.isArray(valor)) return [];
  const lista: EmpresaDaConta[] = [];
  for (const item of valor) {
    if (!item || typeof item !== "object") continue;
    const { nome, documento } = item as { nome?: unknown; documento?: unknown };
    if (typeof nome !== "string") continue;
    lista.push({ nome, documento: typeof documento === "string" ? documento : null });
  }
  return lista;
}

/**
 * A linha do lote leva só a primeira frase da recusa de CNPJ ("Nota para o CNPJ ..., que não é de nenhuma empresa
 * desta conta."): a lista de empresas aparece uma vez no painel. O CNPJ vem da mensagem do servidor, não é montado aqui.
 */
function mensagemCurtaDoCnpj(mensagem: string): string {
  const achado = /CNPJ ([^,]+), que não é de nenhuma empresa desta conta\./.exec(mensagem);
  return achado ? `Nota para o CNPJ ${achado[1]}, que não é de nenhuma empresa desta conta.` : mensagem;
}

/** A união das empresas das linhas recusadas por CNPJ, sem repetir (documento + nome), na ordem em que aparecem. */
export function empresasDoLote(linhas: LinhaDoLote[]): EmpresaDaConta[] {
  return uniaoDoLote(linhas, "empresas");
}

/** O mesmo para as lojas com CNPJ (Q518). */
export function lojasDoLote(linhas: LinhaDoLote[]): EmpresaDaConta[] {
  return uniaoDoLote(linhas, "lojas");
}

function uniaoDoLote(linhas: LinhaDoLote[], campo: "empresas" | "lojas"): EmpresaDaConta[] {
  const vistas = new Set<string>();
  const uniao: EmpresaDaConta[] = [];
  for (const linha of linhas) {
    for (const empresa of linha[campo] ?? []) {
      const chave = `${empresa.documento ?? ""}|${empresa.nome}`;
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      uniao.push(empresa);
    }
  }
  return uniao;
}

export function aceitaveis(linhas: LinhaDoLote[]): number[] {
  const indices: number[] = [];
  linhas.forEach((linha, i) => {
    if (linha.situacao === "nao_oficial" && linha.podeAceitar) indices.push(i);
  });
  return indices;
}

/** Os arquivos remontados por site de consulta que o servidor deixa aceitar sem a assinatura (aceite separado do das não oficiais). */
export function aceitaveisSemAssinatura(linhas: LinhaDoLote[]): number[] {
  const indices: number[] = [];
  linhas.forEach((linha, i) => {
    if (linha.situacao === "nao_conferida" && linha.podeAceitar) indices.push(i);
  });
  return indices;
}

const ROTULOS:{ situacao: SituacaoDoArquivo; um: string; varios: string }[] = [
  { situacao: "importada", um: "importada", varios: "importadas" },
  { situacao: "trocada", um: "trocada pela original", varios: "trocadas pela original" },
  { situacao: "repetida", um: "já estava no Tibé", varios: "já estavam no Tibé" },
  { situacao: "nao_oficial", um: "com assinatura não oficial", varios: "com assinatura não oficial" },
  { situacao: "nao_conferida", um: "não conferida", varios: "não conferidas" },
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
