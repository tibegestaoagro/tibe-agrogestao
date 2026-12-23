import { randomUUID } from "node:crypto";
import { BlobNotFoundError, del, get, head } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { isSerializableConflict, runSerializableTenantTransaction } from "@/lib/financial";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { CONFLITO, lerMaquinaAction, type MaquinaView } from "@/lib/actions/emporio-maquinas-usadas";
import { acesso } from "@/lib/actions/emporio-maquinas-custos";
import { registrarNoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { limparNomeDoAnexo, recusaDoArquivo, recusaDoNome, TAMANHO_MAXIMO_DO_ANEXO } from "@/lib/emporio/anexos-regras";
import { reduzirFoto } from "@/lib/emporio/miniatura";

/**
 * Meu Empório, máquinas usadas: fotos e documentos da ficha, num Blob Store PRIVADO da Vercel.
 * O navegador envia direto para o Blob (a função da Vercel aceita 4,5 MB por requisição), com um token
 * que o servidor restringe a um caminho que ele mesmo montou; depois a tela confirma, e só então o anexo
 * é gravado. O caminho nunca aparece na ficha e a leitura passa sempre pelo Tibé.
 */

export type AnexoView = MaquinaView["attachments"][number];

/** O que a action precisa do Blob. A suíte troca por um falso. `null` = o arquivo não existe. */
export type ArmazemDeAnexos = {
  conferir(pathname: string): Promise<{ mime_type: string; size_bytes: number } | null>;
  ler(pathname: string): Promise<ReadableStream<Uint8Array> | null>;
  apagar(pathname: string): Promise<void>;
};

const chaveDoBlob = () => process.env.BLOB_READ_WRITE_TOKEN?.trim() || undefined;

/** Quanto cada chamada ao Blob pode levar. Objeto, para a suíte encurtar sem esperar. */
export const prazoDoBlob = { ms: 8000 };

class PrazoDoBlobEstourado extends Error {}

/**
 * O pacote repete `head` e `del` até 10 vezes, com espera crescente, e não olha o sinal enquanto espera: só
 * abortar não solta a resposta. Por isso a corrida com o relógio (ela sai no prazo) E o aborto (as tentativas
 * param). A promessa que perde a corrida fica tratada pelo próprio `Promise.race`.
 * O relógio é limpo assim que a chamada responde: o stream do `ler` já entregue nunca é cortado.
 */
export async function comPrazo<T>(chamada: (sinal: AbortSignal) => Promise<T>, ms = prazoDoBlob.ms): Promise<T> {
  const controle = new AbortController();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const estouro = new Promise<never>((_, rejeitar) => {
    relogio = setTimeout(() => {
      // Rejeita antes de abortar: quem responde é o prazo, não o erro de aborto do pacote.
      rejeitar(new PrazoDoBlobEstourado());
      controle.abort();
    }, ms);
  });
  try {
    return await Promise.race([chamada(controle.signal), estouro]);
  } finally {
    clearTimeout(relogio);
  }
}

export const armazemDoBlob: ArmazemDeAnexos = {
  async conferir(pathname) {
    try {
      const h = await comPrazo((abortSignal) => head(pathname, { token: chaveDoBlob(), abortSignal }));
      return { mime_type: h.contentType, size_bytes: h.size };
    } catch (err) {
      if (err instanceof BlobNotFoundError) return null;
      throw err;
    }
  },
  async ler(pathname) {
    const r = await comPrazo((abortSignal) => get(pathname, { access: "private", useCache: false, token: chaveDoBlob(), abortSignal }));
    return r?.statusCode === 200 ? r.stream : null;
  },
  async apagar(pathname) {
    await comPrazo((abortSignal) => del(pathname, { token: chaveDoBlob(), abortSignal }));
  },
};

export const anexosLigados = (): boolean => chaveDoBlob() !== undefined;

const PRAZO_DO_ENVIO_MS = 15 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DESLIGADOS = () =>
  fail("ATTACHMENTS_OFF", "Os anexos estão desligados nesta conta: falta configurar o armazenamento.", 503);
const INDISPONIVEL = () => fail("ATTACHMENTS_UNAVAILABLE", "Não consegui falar com o armazenamento dos anexos. Tente de novo.", 502);
const ARQUIVADA = () => fail("MACHINE_ARCHIVED", "Essa máquina está arquivada.", 409);
const APAGADO = () => fail("ATTACHMENT_DELETED", "Este anexo foi apagado. Envie o arquivo de novo.", 409, "pathname");
const SEM_ANEXO = () => fail("NOT_FOUND", "Anexo não encontrado.", 404);
const recusaCampo = (field: string, message: string) => fail("VALIDATION_ERROR", message, 422, field);

/** Sem a mensagem do erro: a do Blob pode trazer o caminho ou a URL. */
const anotarFalha = (onde: string, err: unknown) =>
  console.error(`anexos de máquina: falha ao ${onde} (${err instanceof Error ? err.constructor.name : typeof err})`);

/** `emporio/{tenant}/{machine}/`, com o tenant lido da própria ficha. */
async function prefixoDaMaquina(db: TenantPrismaClient, machineId: string): Promise<string> {
  const m = await db.emporioUsedMachine.findFirstOrThrow({ where: { id: machineId }, select: { tenant_id: true } });
  return `emporio/${m.tenant_id}/${machineId}/`;
}

function lerNome(v: unknown): ActionResult<string> {
  const nome = limparNomeDoAnexo(v);
  const r = recusaDoNome(nome);
  return r ? recusaCampo(r.field, r.message) : ok(nome);
}

function recusaDeArquivo(mime: unknown, tamanho: unknown) {
  const r = recusaDoArquivo(mime, tamanho);
  return r ? recusaCampo(r.field, r.message) : null;
}

const anexoView = (a: { id: string; file_name: string; mime_type: string; size_bytes: number; created_at: Date }): AnexoView => ({
  id: a.id,
  file_name: a.file_name,
  mime_type: a.mime_type,
  size_bytes: a.size_bytes,
  created_at: a.created_at.toISOString(),
});

export type PedidoDeEnvio = { file_name: string; mime_type: string; size_bytes: number };

/** Não grava nada: só assina (localmente, sem rede) a licença de enviar UM arquivo para o caminho montado aqui. */
export async function autorizarEnvioAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  input: PedidoDeEnvio,
): Promise<ActionResult<{ client_token: string; pathname: string }>> {
  const atual = await acesso(db, ator, machineId, "anexar arquivo à máquina");
  if (!atual.ok) return atual;
  if (!anexosLigados()) return DESLIGADOS();
  if (atual.data.archived_at) return ARQUIVADA();
  const nome = lerNome(input?.file_name);
  if (!nome.ok) return nome;
  const recusa = recusaDeArquivo(input.mime_type, input.size_bytes);
  if (recusa) return recusa;

  const pathname = `${await prefixoDaMaquina(db, machineId)}${randomUUID()}`;
  try {
    const client_token = await generateClientTokenFromReadWriteToken({
      token: chaveDoBlob(),
      pathname,
      allowedContentTypes: [input.mime_type],
      maximumSizeInBytes: TAMANHO_MAXIMO_DO_ANEXO,
      validUntil: Date.now() + PRAZO_DO_ENVIO_MS,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    return ok({ client_token, pathname });
  } catch (err) {
    anotarFalha("autorizar o envio", err);
    return INDISPONIVEL();
  }
}

export async function confirmarAnexoAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  input: { pathname: string; file_name: string },
  armazem: ArmazemDeAnexos = armazemDoBlob,
): Promise<ActionResult<AnexoView>> {
  semEfeitoNoPeriodo("anexo de arquivo não move dinheiro nem resultado");
  const atual = await acesso(db, ator, machineId, "anexar arquivo à máquina");
  if (!atual.ok) return atual;
  if (!anexosLigados()) return DESLIGADOS();
  const nome = lerNome(input?.file_name);
  if (!nome.ok) return nome;

  const pathname = typeof input.pathname === "string" ? input.pathname : "";
  const prefixo = await prefixoDaMaquina(db, machineId);
  // O formato inteiro: o prefixo desta conta e desta máquina e, depois dele, só o uuid.
  if (!pathname.startsWith(prefixo) || !UUID.test(pathname.slice(prefixo.length))) {
    return recusaCampo("pathname", "Este arquivo não é desta máquina.");
  }

  const gravado = () => db.emporioUsedMachineAttachment.findFirst({ where: { pathname, machine_id: machineId } });
  const repetido = async (): Promise<ActionResult<AnexoView> | null> => {
    const a = await gravado();
    if (!a) return null;
    return a.deleted_at ? APAGADO() : ok(anexoView(a));
  };
  const antes = await repetido();
  if (antes) return antes;
  if (atual.data.archived_at) return ARQUIVADA();

  let arquivo: Awaited<ReturnType<ArmazemDeAnexos["conferir"]>>;
  try {
    arquivo = await armazem.conferir(pathname);
  } catch (err) {
    anotarFalha("conferir o arquivo", err);
    return INDISPONIVEL();
  }
  if (!arquivo) return fail("ATTACHMENT_NOT_SENT", "O arquivo não chegou ao armazenamento. Envie de novo.", 404, "pathname");
  // Quem vale é o que está no Blob, não o que a tela declarou ao pedir o token.
  const recusa = recusaDeArquivo(arquivo.mime_type, arquivo.size_bytes);
  if (recusa) {
    await armazem.apagar(pathname).catch((err) => anotarFalha("apagar o arquivo recusado", err));
    return recusa;
  }

  const dados = { file_name: nome.data, mime_type: arquivo.mime_type, size_bytes: arquivo.size_bytes };
  try {
    return await runSerializableTenantTransaction(db, async (tx): Promise<ActionResult<AnexoView>> => {
      const ficha = await tx.emporioUsedMachine.findFirstOrThrow({
        where: { id: machineId },
        select: { code: true, establishment_id: true, archived_at: true },
      });
      if (ficha.archived_at) return ARQUIVADA();
      const novo = await tx.emporioUsedMachineAttachment.create({
        data: scoped({ machine_id: machineId, pathname, uploaded_by_user_id: ator.id, ...dados }),
      });
      await registrarNoHistorico(tx, ator, {
        action: "maquina.anexo.enviar",
        establishment_id: ficha.establishment_id,
        target_type: "maquina",
        target_id: machineId,
        summary: `Anexou à máquina ${ficha.code} o arquivo ${dados.file_name}`,
      });
      return ok(anexoView(novo));
    });
  } catch (err) {
    const unico = (err as { code?: unknown })?.code === "P2002";
    if (!unico && !isSerializableConflict(err)) throw err;
    // Duas confirmações em paralelo: a perdedora devolve o anexo que a outra gravou.
    const igual = await repetido();
    if (igual) return igual;
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
}

export type ArquivoDoAnexo = {
  file_name: string;
  mime_type: string;
  stream: ReadableStream<Uint8Array>;
  /** Saiu reduzido. Sem isto, é o arquivo inteiro, mesmo que a miniatura tenha sido pedida. */
  miniatura?: true;
};

export async function lerAnexoAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  attachmentId: string,
  armazem: ArmazemDeAnexos = armazemDoBlob,
  opcoes: { miniatura?: boolean } = {},
): Promise<ActionResult<ArquivoDoAnexo>> {
  // A mesma permissão de ler a ficha.
  const atual = await lerMaquinaAction(db, ator, machineId);
  if (!atual.ok) return atual;
  if (!anexosLigados()) return DESLIGADOS();
  const a = await db.emporioUsedMachineAttachment.findFirst({ where: { id: attachmentId, machine_id: machineId, deleted_at: null } });
  if (!a) return SEM_ANEXO();
  try {
    const stream = await armazem.ler(a.pathname);
    if (!stream) return fail("ATTACHMENT_FILE_MISSING", "O arquivo deste anexo não está mais no armazenamento.", 404);
    const inteiro = { file_name: a.file_name, mime_type: a.mime_type };
    if (!opcoes.miniatura || !a.mime_type.startsWith("image/")) return ok({ ...inteiro, stream });
    // Os bytes ficam guardados: se a redução falhar, o original sai deles (o stream já foi gasto). Aqui o
    // prazo vale para o download inteiro, e o sinal cancela o stream.
    const bytes = Buffer.from(
      await comPrazo((signal) => new Response(stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal })).arrayBuffer()),
    );
    const reduzida = await reduzirFoto(bytes);
    if (!reduzida) return ok({ ...inteiro, stream: new Blob([bytes]).stream() });
    return ok({ file_name: `${a.file_name}.webp`, mime_type: "image/webp", stream: new Blob([reduzida]).stream(), miniatura: true });
  } catch (err) {
    anotarFalha("ler o arquivo", err);
    return INDISPONIVEL();
  }
}

export async function apagarAnexoAction(
  db: TenantPrismaClient,
  ator: Ator,
  machineId: string,
  attachmentId: string,
  armazem: ArmazemDeAnexos = armazemDoBlob,
): Promise<ActionResult<{ id: string }>> {
  semEfeitoNoPeriodo("anexo de arquivo não move dinheiro nem resultado");
  const atual = await acesso(db, ator, machineId, "apagar anexo da máquina");
  if (!atual.ok) return atual;
  if (!anexosLigados()) return DESLIGADOS();

  let pathname: string | null;
  try {
    pathname = await runSerializableTenantTransaction(db, async (tx) => {
      const a = await tx.emporioUsedMachineAttachment.findFirst({
        where: { id: attachmentId, machine_id: machineId, deleted_at: null },
        select: { id: true, pathname: true, file_name: true },
      });
      if (!a) return null;
      await tx.emporioUsedMachineAttachment.update({ where: { id: a.id }, data: { deleted_at: new Date() } });
      await registrarNoHistorico(tx, ator, {
        action: "maquina.anexo.apagar",
        establishment_id: atual.data.establishment_id,
        target_type: "maquina",
        target_id: machineId,
        summary: `Apagou da máquina ${atual.data.code} o arquivo ${a.file_name}`,
      });
      return a.pathname;
    });
  } catch (err) {
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
  if (pathname === null) return SEM_ANEXO();
  // Para o usuário o anexo já saiu; a sobra no Blob só fica registrada.
  await armazem.apagar(pathname).catch((err) => anotarFalha(`apagar do armazenamento o anexo ${attachmentId}`, err));
  return ok({ id: attachmentId });
}
