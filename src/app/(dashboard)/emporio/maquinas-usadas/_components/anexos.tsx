"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { put } from "@vercel/blob/client";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useAviso } from "@/components/ui/toast";
import { apiDelete, apiPost } from "@/lib/client-api";
import { LIMITES_DO_ANEXO, TIPOS_DE_ANEXO, limparNomeDoAnexo, recusaDoArquivo, recusaDoNome } from "@/lib/emporio/anexos-regras";
// Só o tipo: o módulo da action (com o SDK do servidor) não vai para o navegador.
import type { AnexoView } from "@/lib/actions/emporio-maquinas-anexos";

/**
 * Fotos e documentos da ficha. O arquivo vai do navegador direto para o armazenamento,
 * em três passos (pedir a licença, enviar, confirmar), um arquivo por vez.
 */

const PRAZO_DO_ENVIO_MS = 2 * 60 * 1000;
const SEM_CONEXAO = "Sem conexão. Confira a internet e tente de novo.";
/** Recusas que repetir a confirmação não resolve. */
const SEM_VOLTA = ["VALIDATION_ERROR", "ATTACHMENT_NOT_SENT", "ATTACHMENT_DELETED", "MACHINE_ARCHIVED", "FORBIDDEN", "NOT_FOUND"];

type Falha = {
  chave: string;
  nome: string;
  mensagem: string;
  /** Preenchido quando o arquivo já chegou ao armazenamento: falta só confirmar. */
  pathname?: string;
};

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

function tamanho(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/**
 * O pacote repete o envio sozinho, com espera crescente, e só olha o sinal entre uma espera e outra.
 * Por isso o relógio faz as duas coisas: solta a tela no prazo e manda o pacote parar.
 */
async function enviarAoArmazem(arquivo: File, pathname: string, token: string): Promise<void> {
  const controle = new AbortController();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const estouro = new Promise<never>((_, rejeitar) => {
    relogio = setTimeout(() => {
      rejeitar(new Error("prazo"));
      controle.abort();
    }, PRAZO_DO_ENVIO_MS);
  });
  try {
    await Promise.race([
      put(pathname, arquivo, { access: "private", token, contentType: arquivo.type, abortSignal: controle.signal }),
      estouro,
    ]);
  } finally {
    clearTimeout(relogio);
  }
}

export function Anexos({
  maquinaId,
  anexos,
  ligados,
  podeMexer,
  arquivada,
}: {
  maquinaId: string;
  anexos: AnexoView[];
  /** O armazenamento está configurado (resolvido no servidor). */
  ligados: boolean;
  /** Tem a chave Lançar compra na loja da máquina. */
  podeMexer: boolean;
  arquivada: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const seletor = useRef<HTMLInputElement>(null);
  const [andamento, setAndamento] = useState<{ atual: number; total: number; nome: string } | null>(null);
  const [falhas, setFalhas] = useState<Falha[]>([]);
  const base = `/api/v1/emporio/used-machines/${maquinaId}/attachments`;
  // Na arquivada o servidor não recebe arquivo novo, mas ainda aceita apagar.
  const podeEnviar = ligados && podeMexer && !arquivada;
  const podeApagar = ligados && podeMexer;
  const ocupado = andamento !== null;

  /** Grava o anexo de um arquivo que já está no armazenamento. */
  async function confirmar(chave: string, nome: string, pathname: string): Promise<Falha | null> {
    try {
      const res = await apiPost(base, { pathname, file_name: nome });
      if (res.ok) return null;
      return { chave, nome, mensagem: res.message, pathname: SEM_VOLTA.includes(res.code) ? undefined : pathname };
    } catch {
      return { chave, nome, mensagem: SEM_CONEXAO, pathname };
    }
  }

  async function enviarUm(chave: string, arquivo: File): Promise<Falha | null> {
    const nome = arquivo.name;
    // A mesma conferência do servidor, antes de gastar a internet.
    const recusa = recusaDoNome(limparNomeDoAnexo(nome)) ?? recusaDoArquivo(arquivo.type, arquivo.size);
    if (recusa) return { chave, nome, mensagem: recusa.message };

    let licenca: { client_token: string; pathname: string };
    try {
      const res = await apiPost<{ client_token: string; pathname: string }>(`${base}/token`, {
        file_name: nome,
        mime_type: arquivo.type,
        size_bytes: arquivo.size,
      });
      if (!res.ok) return { chave, nome, mensagem: res.message };
      licenca = res.data;
    } catch {
      return { chave, nome, mensagem: SEM_CONEXAO };
    }

    try {
      await enviarAoArmazem(arquivo, licenca.pathname, licenca.client_token);
    } catch {
      // A mensagem do pacote vem em inglês e não ajuda quem está na loja.
      return { chave, nome, mensagem: "O envio não terminou. Confira a internet e escolha o arquivo de novo." };
    }
    return confirmar(chave, nome, licenca.pathname);
  }

  async function enviar(arquivos: File[]) {
    if (arquivos.length === 0) return;
    // O que já chegou ao armazenamento e só falta confirmar continua na lista.
    setFalhas((antes) => antes.filter((f) => f.pathname));
    let enviados = 0;
    for (const [i, arquivo] of arquivos.entries()) {
      setAndamento({ atual: i + 1, total: arquivos.length, nome: arquivo.name });
      const falha = await enviarUm(`${Date.now()}-${i}`, arquivo);
      if (falha) setFalhas((antes) => [...antes, falha]);
      else {
        enviados += 1;
        router.refresh();
      }
    }
    setAndamento(null);
    if (enviados > 0) aviso.sucesso(enviados === 1 ? "Arquivo enviado." : `${enviados} arquivos enviados.`);
    // Quem já saiu da tela não vê a lista de recusas: o aviso acompanha.
    const perdidos = arquivos.length - enviados;
    if (perdidos > 0) aviso.erro(perdidos === 1 ? "1 arquivo não foi enviado." : `${perdidos} arquivos não foram enviados.`);
  }

  async function tentarDeNovo(falha: Falha) {
    if (!falha.pathname) return;
    setAndamento({ atual: 1, total: 1, nome: falha.nome });
    const nova = await confirmar(falha.chave, falha.nome, falha.pathname);
    setAndamento(null);
    setFalhas((antes) => antes.flatMap((f) => (f.chave !== falha.chave ? [f] : nova ? [nova] : [])));
    if (nova) return;
    aviso.sucesso("Arquivo enviado.");
    router.refresh();
  }

  async function apagar(anexo: AnexoView) {
    try {
      const res = await apiDelete(`${base}/${anexo.id}`);
      if (!res.ok) {
        aviso.erro(res.message);
        // Já não existe (apagado em outro aparelho): a lista se atualiza e o item sai.
        if (res.code === "NOT_FOUND") router.refresh();
        return;
      }
    } catch {
      aviso.erro(SEM_CONEXAO);
      return;
    }
    aviso.sucesso("Arquivo apagado.");
    router.refresh();
  }

  const fotos = anexos.filter((a) => a.mime_type.startsWith("image/"));
  const documentos = anexos.filter((a) => !a.mime_type.startsWith("image/"));
  const botaoApagar = (a: AnexoView) =>
    podeApagar && (
      <ConfirmDialog
        gatilho={
          <Button variant="ghost" size="sm" className="min-h-9" aria-label={`Apagar ${a.file_name}`}>
            Apagar
          </Button>
        }
        titulo="Apagar arquivo"
        descricao={`O arquivo ${a.file_name} será apagado. Não tem volta.`}
        rotuloConfirmar="Apagar arquivo"
        aoConfirmar={() => apagar(a)}
      />
    );

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">Fotos e documentos</h2>
      {!ligados && (
        <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">
          Os anexos estão desligados nesta conta: falta configurar o armazenamento.
        </p>
      )}

      {podeEnviar && (
        <div className="space-y-1">
          <input
            ref={seletor}
            type="file"
            multiple
            accept={TIPOS_DE_ANEXO.join(",")}
            className="hidden"
            aria-label="Escolher fotos ou documentos"
            onChange={(e) => {
              const arquivos = Array.from(e.target.files ?? []);
              // Zerado para escolher o mesmo arquivo outra vez disparar o envio.
              e.target.value = "";
              void enviar(arquivos);
            }}
          />
          <Button variant="outline" size="sm" className="w-full sm:w-auto" disabled={ocupado} onClick={() => seletor.current?.click()}>
            Enviar fotos ou PDF
          </Button>
          <p className="text-xs text-texto-secundario">{LIMITES_DO_ANEXO}</p>
        </div>
      )}

      <p role="status" className={andamento ? "break-words text-sm font-medium text-texto" : "sr-only"}>
        {andamento ? `Enviando ${andamento.atual} de ${andamento.total}: ${andamento.nome}. Não feche a tela.` : ""}
      </p>

      {falhas.length > 0 && (
        <ul role="alert" className="space-y-2 rounded-lg border border-perigo-tinta/30 bg-perigo-suave p-4 text-sm text-perigo-tinta">
          {falhas.map((f) => (
            <li key={f.chave} className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 flex-1 basis-48 break-words">
                <span className="font-semibold">{f.nome}:</span> {f.mensagem}
              </p>
              {f.pathname && (
                <Button variant="outline" size="sm" disabled={ocupado} onClick={() => void tentarDeNovo(f)}>
                  Tentar de novo
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {anexos.length === 0 && ligados && <EmptyState titulo="Nenhuma foto ou documento ainda" />}

      {fotos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {fotos.map((a) => (
            <li key={a.id} className="flex flex-col rounded-lg border border-borda bg-superficie p-2">
              {ligados ? <Miniatura url={`${base}/${a.id}`} nome={a.file_name} /> : null}
              <p className="mt-2 break-all text-sm text-texto">{a.file_name}</p>
              <p className="text-xs text-texto-secundario">
                {tamanho(a.size_bytes)}, {DATA.format(new Date(a.created_at))}
              </p>
              <div className="mt-auto flex justify-end">{botaoApagar(a)}</div>
            </li>
          ))}
        </ul>
      )}

      {documentos.length > 0 && (
        <ul className="divide-y divide-borda rounded-lg border border-borda bg-superficie">
          {documentos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <div className="min-w-0 flex-1 basis-48">
                {ligados ? (
                  <a
                    href={`${base}/${a.id}`}
                    target="_blank"
                    rel="noopener"
                    className="break-all font-medium text-texto-marca hover:underline"
                  >
                    {a.file_name}
                  </a>
                ) : (
                  <p className="break-all font-medium text-texto">{a.file_name}</p>
                )}
                <p className="text-xs text-texto-secundario">
                  {tamanho(a.size_bytes)}, {DATA.format(new Date(a.created_at))}
                </p>
              </div>
              {botaoApagar(a)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A foto em miniatura; se não carregar, o nome no lugar dela (sem ícone quebrado). */
function Miniatura({ url, nome }: { url: string; nome: string }) {
  const imagem = useRef<HTMLImageElement>(null);
  const [falhou, setFalhou] = useState(false);
  // A falha pode acontecer antes de o React assumir a página, e aí o `onError` não dispara.
  useEffect(() => {
    const el = imagem.current;
    if (el?.complete && el.naturalWidth === 0) setFalhou(true);
  }, []);

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener"
      className="flex aspect-square items-center justify-center overflow-hidden rounded-md bg-superficie-afundada"
    >
      {falhou ? (
        <span className="break-all p-2 text-center text-xs text-texto-secundario">{nome}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imagem}
          src={`${url}?size=thumb`}
          alt={nome}
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setFalhou(true)}
        />
      )}
    </a>
  );
}
