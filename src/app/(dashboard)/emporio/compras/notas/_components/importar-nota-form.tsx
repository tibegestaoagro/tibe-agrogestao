"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { formatarDocumento } from "@/lib/contatos/cadastro";
import {
  MAXIMO_EM_BYTES,
  FALHA_DE_REDE,
  aceitaveis,
  aceitaveisSemAssinatura,
  empresasDoLote,
  lojasDoLote,
  enviarComFila,
  enviarEmSequencia,
  linhaDaResposta,
  motivoDaInterrupcao,
  recusaDoLote,
  recusaLocal,
  resumoDoLote,
  type LinhaDoLote,
  type SituacaoDoArquivo,
} from "./lote";
import {
  ACEITE_DO_LOTE_SEM_ASSINATURA_AVISO,
  ACEITE_DO_LOTE_SEM_ASSINATURA_DESCRICAO,
  ACEITE_DO_LOTE_SEM_ASSINATURA_TITULO,
  ACEITE_SEM_ASSINATURA_AVISO,
  ACEITE_SEM_ASSINATURA_DESCRICAO,
  ACEITE_SEM_ASSINATURA_ROTULO,
  ACEITE_SEM_ASSINATURA_TITULO,
  DICA_DO_ARQUIVO_XML,
  SELO_NAO_CONFERIDA,
} from "./notas-textos";

/** Qual aceite o envio leva: o das assinaturas não oficiais, o do XML sem assinatura, ou nenhum. Um não libera o outro. */
type ModoDeAceite = "nao_oficial" | "sem_assinatura" | null;

/** O campo do corpo de cada aceite: só `true` de verdade vale no servidor. */
function camposDoAceite(modo: ModoDeAceite): Record<string, true> {
  if (modo === "nao_oficial") return { aceitar_assinatura_nao_oficial: true };
  if (modo === "sem_assinatura") return { aceitar_sem_assinatura: true };
  return {};
}

const ORDEM = ["file"] as const;

/** A seção Empresas fica nesta página (âncora `id="empresas"` em empresas-secao.tsx). */
const CAMINHO_DAS_EMPRESAS = "/emporio/configuracoes#empresas";
/** A tela de Lojas (cada loja pode ter o próprio CNPJ, e a nota vale por ele também). */
const CAMINHO_DAS_LOJAS = "/emporio/estabelecimentos";

const ETIQUETAS: Record<SituacaoDoArquivo, { texto: string; classe: string }> = {
  importada: { texto: "Importada", classe: "bg-sucesso-suave text-sucesso-tinta" },
  trocada: { texto: "Trocada pela original", classe: "bg-sucesso-suave text-sucesso-tinta" },
  repetida: { texto: "Já estava no Tibé", classe: "bg-info-suave text-info-tinta" },
  nao_oficial: { texto: "Assinatura não oficial", classe: "bg-atencao-suave text-atencao-tinta ring-1 ring-inset ring-atencao-tinta" },
  nao_conferida: { texto: SELO_NAO_CONFERIDA, classe: "bg-atencao-suave text-atencao-tinta" },
  recusada: { texto: "Recusada", classe: "bg-perigo-suave text-perigo-tinta" },
  nao_enviada: { texto: "Não enviada", classe: "bg-superficie-afundada text-texto-secundario" },
  esperando: { texto: "Esperando", classe: "bg-superficie-afundada text-texto-secundario" },
};

const FALHA_INESPERADA = "Não foi possível enviar este arquivo.";
const FALHA_DE_LEITURA = "Não foi possível ler este arquivo como XML.";

type Fase = "ocioso" | "enviando" | "aceitando";

/** Importar o XML de uma NF-e recebida: um arquivo abre a nota; vários entram em lote, com a lista do que aconteceu. */
export function ImportarNotaForm({ veConfiguracoes = true }: {
  /** Falso esconde o atalho para as empresas, que moram nas Configurações. */
  veConfiguracoes?: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "importar-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [arquivos, setArquivos] = useState<File[]>([]);
  /** A nota já guardada que a recusa do arquivo único aponta (repetida, ou original que não bate com a cópia). */
  const [notaDaRecusaId, setNotaDaRecusaId] = useState<string | null>(null);

  /** O servidor recusou por assinatura não oficial e disse que quem importa pode aceitar mesmo assim. */
  const [podeAceitar, setPodeAceitar] = useState(false);
  /** O servidor recusou por falta de assinatura (XML remontado por site) e disse que quem importa pode aceitar. */
  const [podeAceitarSemAssinatura, setPodeAceitarSemAssinatura] = useState(false);
  /** O servidor recusou o arquivo único por CNPJ de fora da conta: a mensagem já traz a lista, o link leva às empresas. */
  const [outroCnpj, setOutroCnpj] = useState(false);

  // Modo lote
  const [fase, setFase] = useState<Fase>("ocioso");
  const [linhas, setLinhas] = useState<LinhaDoLote[]>([]);
  const [andamento, setAndamento] = useState("");
  const [chaveDoCampo, setChaveDoCampo] = useState(0);
  const linhasRef = useRef<LinhaDoLote[]>([]);
  const arquivosDoLoteRef = useRef<File[]>([]);
  const pararRef = useRef(false);
  const codigosRef = useRef<string[]>([]);
  const interrupcaoRef = useRef<string | null>(null);
  /** Termina na hora a espera da fila em andamento, para o Parar não esperar o minuto. */
  const acordarRef = useRef<(() => void) | null>(null);

  function dormirDaFila(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (pararRef.current) {
        resolve();
        return;
      }
      const fim = () => {
        window.clearTimeout(timer);
        acordarRef.current = null;
        resolve();
      };
      const timer = window.setTimeout(fim, ms);
      acordarRef.current = fim;
    });
  }

  function parar() {
    pararRef.current = true;
    acordarRef.current?.();
  }
  /** O anúncio de fim de envio, só para leitor de tela. */
  const [fim, setFim] = useState("");
  /** C06: quantos arquivos ficaram por aceitar quando a pessoa parou o aceite; null se não parou. */
  const [parado, setParado] = useState<number | null>(null);

  const ocupado = fase !== "ocioso";

  // Painel desmontado no meio da espera: o laço não segue postando.
  useEffect(
    () => () => {
      pararRef.current = true;
      acordarRef.current?.();
    },
    [],
  );

  useEffect(() => {
    if (!ocupado) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [ocupado]);

  function trocarLinhas(novas: LinhaDoLote[]) {
    linhasRef.current = novas;
    setLinhas(novas);
  }

  function trocarLinha(i: number, linha: LinhaDoLote) {
    const copia = [...linhasRef.current];
    copia[i] = linha;
    trocarLinhas(copia);
  }

  async function enviar(modo: ModoDeAceite) {
    const arquivo = arquivos[0] ?? null;
    if (!arquivo) {
      // Sem arquivo não há envio novo: a lista do lote anterior fica.
      err.setGlobal(null);
      err.reprovar({ file: "Escolha o arquivo XML da nota." });
      return;
    }
    setNotaDaRecusaId(null);
    trocarLinhas([]);
    setAndamento("");
    setFim("");
    setParado(null);
    if (!arquivo.name.toLowerCase().endsWith(".xml")) {
      err.setGlobal(null);
      err.reprovar({ file: "Envie um arquivo .xml." });
      return;
    }
    if (arquivo.size > MAXIMO_EM_BYTES) {
      err.setGlobal(null);
      err.reprovar({ file: "O arquivo passa de 1 MB. Uma nota fiscal tem bem menos que isso." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    let conteudo: string;
    try {
      conteudo = await arquivo.text();
    } catch {
      setLoading(false);
      err.setGlobal(null);
      err.reprovar({ file: FALHA_DE_LEITURA });
      return;
    }
    const res = await apiPost<{ id: string; replaced_original?: true }>("/api/v1/emporio/received-invoices", {
      file_name: arquivo.name,
      content: conteudo,
      ...camposDoAceite(modo),
    });
    setLoading(false);
    if (!res.ok) {
      // O servidor recusa o nome sem .xml em `file_name`; na tela o arquivo é um campo só.
      err.doServidor({
        ...res,
        field: res.field === "file_name" ? "file" : res.field,
        message: res.code === "UNAUTHORIZED" ? "Sua sessão expirou. Entre de novo e envie o arquivo." : res.message,
      });
      if ((res.code === "NFE_REPETIDA" || res.code === "NFE_ORIGINAL_DIFERENTE") && typeof res.details?.id === "string") {
        setNotaDaRecusaId(res.details.id);
      }
      // O bloco do aceite fica montado até a resposta: some só quando a nova recusa não oferece o aceite.
      setPodeAceitar(res.code === "NFE_ASSINATURA_NAO_OFICIAL" && res.details?.pode_aceitar === true);
      setPodeAceitarSemAssinatura(res.code === "NFE_SEM_ASSINATURA" && res.details?.pode_aceitar === true);
      setOutroCnpj(res.code === "NFE_OUTRO_CNPJ");
      return;
    }
    setPodeAceitar(false);
    setPodeAceitarSemAssinatura(false);
    setOutroCnpj(false);
    aviso.sucesso(res.data.replaced_original ? "A cópia foi trocada pelo XML original. O lançamento não mudou." : "Nota importada.");
    setOpen(false);
    setArquivos([]);
    router.push(`/emporio/compras/notas/${res.data.id}`);
    router.refresh();
  }

  /**
   * Lê o arquivo e o manda ao servidor; qualquer falha vira a linha recusada daquele arquivo, nunca uma exceção.
   * Devolve o código do envio ("OK", o `code` da recusa ou FALHA_DE_REDE) para decidir se o lote segue.
   */
  async function enviarArquivo(i: number, modo: ModoDeAceite, textoDoAndamento: string): Promise<string> {
    const arquivo = arquivosDoLoteRef.current[i];
    try {
      let conteudo: string;
      try {
        conteudo = await arquivo.text();
      } catch {
        trocarLinha(i, { nome: arquivo.name, situacao: "recusada", mensagem: FALHA_DE_LEITURA });
        return "FALHA_DE_LEITURA";
      }
      const res = await enviarComFila(
        () =>
          apiPost<{ id: string; replaced_original?: true }>("/api/v1/emporio/received-invoices", {
            file_name: arquivo.name,
            content: conteudo,
            ...camposDoAceite(modo),
          }),
        (ate) => {
          const hora = ate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
          setAndamento(`Limite de 30 envios a cada 10 minutos. A fila continua às ${hora}.`);
        },
        () => pararRef.current,
        async (ms) => {
          await dormirDaFila(ms);
          if (!pararRef.current) setAndamento(textoDoAndamento);
        },
        () => Date.now(),
      );
      // Parado na espera: a linha segue como estava e vira Não enviada no fim do lote.
      if (res === null) return "PARADO";
      trocarLinha(i, linhaDaResposta(arquivo.name, res));
      return res.ok ? "OK" : res.code;
    } catch {
      trocarLinha(i, { nome: arquivo.name, situacao: "recusada", mensagem: FALHA_INESPERADA });
      return FALHA_DE_REDE;
    }
  }

  /** Registra o código do envio e, se a sessão caiu ou a rede sumiu, para o lote como o botão Parar. */
  function registrarEnvio(codigo: string) {
    codigosRef.current.push(codigo);
    const motivo = motivoDaInterrupcao(codigosRef.current);
    if (motivo) {
      interrupcaoRef.current = motivo;
      pararRef.current = true;
    }
  }

  function terminarLote(anuncio: string) {
    setFase("ocioso");
    setAndamento("");
    setFim(`${anuncio}: ${resumoDoLote(linhasRef.current)}`);
    if (interrupcaoRef.current) err.setGlobal(interrupcaoRef.current);
    router.refresh();
  }

  async function enviarLote() {
    const recusa = recusaDoLote(arquivos.length);
    if (recusa) {
      err.setGlobal(null);
      err.reprovar({ file: recusa });
      return;
    }
    err.limparTudo();
    setNotaDaRecusaId(null);
    setPodeAceitar(false);
    setPodeAceitarSemAssinatura(false);
    setOutroCnpj(false);
    const lista = arquivos;
    arquivosDoLoteRef.current = lista;
    trocarLinhas(
      lista.map((a): LinhaDoLote => {
        const motivo = recusaLocal(a);
        return motivo ? { nome: a.name, situacao: "recusada", mensagem: motivo } : { nome: a.name, situacao: "esperando" };
      }),
    );
    const indices = linhasRef.current.flatMap((l, i) => (l.situacao === "esperando" ? [i] : []));
    // O campo volta a vazio: o resultado fica na lista, e escolher de novo começa outro lote.
    setArquivos([]);
    setChaveDoCampo((c) => c + 1);
    setParado(null);
    // Tudo recusado na tela: não há o que enviar, só a lista e o anúncio do fim (C07).
    if (indices.length === 0) {
      setFim(`Importação terminada: ${resumoDoLote(linhasRef.current)}`);
      return;
    }
    pararRef.current = false;
    codigosRef.current = [];
    interrupcaoRef.current = null;
    setFim("");
    setFase("enviando");
    setAndamento(`Importando 1 de ${indices.length}`);
    await enviarEmSequencia(
      indices.length,
      async (k) => {
        const texto = `Importando ${k + 1} de ${indices.length}`;
        setAndamento(texto);
        registrarEnvio(await enviarArquivo(indices[k], null, texto));
      },
      () => pararRef.current,
    );
    trocarLinhas(linhasRef.current.map((l) => (l.situacao === "esperando" ? { ...l, situacao: "nao_enviada" } : l)));
    terminarLote("Importação terminada");
  }

  async function aceitarEmLote(indices: number[], modo: Exclude<ModoDeAceite, null>) {
    if (indices.length === 0) return;
    pararRef.current = false;
    codigosRef.current = [];
    interrupcaoRef.current = null;
    err.setGlobal(null);
    setFim("");
    setParado(null);
    setFase("aceitando");
    setAndamento(`Aceitando 1 de ${indices.length}`);
    await enviarEmSequencia(
      indices.length,
      async (k) => {
        const texto = `Aceitando ${k + 1} de ${indices.length}`;
        setAndamento(texto);
        registrarEnvio(await enviarArquivo(indices[k], modo, texto));
      },
      () => pararRef.current,
    );
    // C06: a interrupção (sessão ou rede) já tem o aviso dela no rodapé.
    if (pararRef.current && !interrupcaoRef.current) {
      const restam = (modo === "nao_oficial" ? aceitaveis : aceitaveisSemAssinatura)(linhasRef.current).length;
      if (restam > 0) setParado(restam);
    }
    terminarLote("Aceite terminado");
  }

  /** O aceite das assinaturas não oficiais: só as linhas "Assinatura não oficial". */
  const aceitarAsNaoOficiais = () => aceitarEmLote(aceitaveis(linhasRef.current), "nao_oficial");
  /** O aceite do XML sem assinatura: só as linhas "Não conferida". Um aceite não libera o outro. */
  const aceitarSemAssinatura = () => aceitarEmLote(aceitaveisSemAssinatura(linhasRef.current), "sem_assinatura");

  const submit = () => (arquivos.length >= 2 ? enviarLote() : enviar(null));

  const quaisAceitar = aceitaveis(linhas);
  const nomesParaAceitar = quaisAceitar.map((i) => linhas[i].nome);
  const quaisSemAssinatura = aceitaveisSemAssinatura(linhas);
  const nomesSemAssinatura = quaisSemAssinatura.map((i) => linhas[i].nome);
  const rotuloAceitarSemAssinatura = quaisSemAssinatura.length === 1 ? "Aceitar a nota não conferida" : `Aceitar as ${quaisSemAssinatura.length} não conferidas`;
  const empresasDaConta = empresasDoLote(linhas);
  const lojasDaConta = lojasDoLote(linhas);
  const rotuloAceitar = quaisAceitar.length === 1 ? "Aceitar a nota não oficial" : `Aceitar as ${quaisAceitar.length} não oficiais`;

  return (
    <FormSheet
      trigger={<Button size="sm">Importar XML</Button>}
      title="Importar XML da nota"
      description="O XML da NF-e, como veio do fornecedor, do CT-e, como veio da transportadora, ou da NFS-e (nota de serviço), como veio do prestador. O Tibé guarda a nota como pendente e não cria compra, estoque nem conta a pagar."
      open={open}
      onOpenChange={(o) => {
        if (!o && ocupado) return;
        setOpen(o);
        if (!o) {
          err.limparTudo();
          setArquivos([]);
          setChaveDoCampo((c) => c + 1);
          setNotaDaRecusaId(null);
          setPodeAceitar(false);
          setPodeAceitarSemAssinatura(false);
          setOutroCnpj(false);
          trocarLinhas([]);
          setAndamento("");
          setFim("");
          setParado(null);
        }
      }}
      onSubmit={submit}
      submitLabel="Importar"
      submitPendingLabel="Importando..."
      pending={loading || ocupado}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field
        label="Arquivo XML da nota"
        required
        id={err.idDe("file")}
        error={err.erros.file}
        hint={DICA_DO_ARQUIVO_XML}
      >
        {({ id, ...aria }) => (
          <Input
            key={chaveDoCampo}
            id={id}
            {...aria}
            type="file"
            multiple
            accept=".xml,text/xml,application/xml"
            disabled={ocupado}
            onChange={(e) => {
              setArquivos(Array.from(e.target.files ?? []));
              trocarLinhas([]);
              setAndamento("");
              setFim("");
              setParado(null);
              setNotaDaRecusaId(null);
              setPodeAceitar(false);
              setPodeAceitarSemAssinatura(false);
              setOutroCnpj(false);
              err.limparCampo("file");
            }}
          />
        )}
      </Field>
      {podeAceitar && (
        <div className="space-y-2 rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
          <p>Se você confia neste arquivo, pode aceitar mesmo assim. A nota fica marcada como assinatura não oficial.</p>
          <ConfirmDialog
            gatilho={
              <Button type="button" variant="outline" size="sm">
                Aceitar mesmo assim
              </Button>
            }
            titulo="Aceitar nota com assinatura não oficial?"
            descricao="A nota fica marcada como “assinatura não oficial” na lista e no detalhe, e o Histórico guarda que foi você quem aceitou. O Tibé continua conferindo a chave, os valores e o destinatário."
            rotuloConfirmar="Aceitar mesmo assim"
            destrutivo={false}
            aoConfirmar={() => enviar("nao_oficial")}
          />
        </div>
      )}
      {podeAceitarSemAssinatura && (
        <div className="space-y-2 rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
          <p>{ACEITE_SEM_ASSINATURA_AVISO}</p>
          <ConfirmDialog
            gatilho={
              <Button type="button" variant="outline" size="sm">
                {ACEITE_SEM_ASSINATURA_ROTULO}
              </Button>
            }
            titulo={ACEITE_SEM_ASSINATURA_TITULO}
            descricao={ACEITE_SEM_ASSINATURA_DESCRICAO}
            rotuloConfirmar={ACEITE_SEM_ASSINATURA_ROTULO}
            destrutivo={false}
            aoConfirmar={() => enviar("sem_assinatura")}
          />
        </div>
      )}
      {outroCnpj && (
        <p className="flex flex-wrap gap-x-4 text-sm">
          {veConfiguracoes && (
            <Link href={CAMINHO_DAS_EMPRESAS} className="font-medium text-texto-marca hover:underline">
              Abrir as empresas
            </Link>
          )}
          <Link href={CAMINHO_DAS_LOJAS} className="font-medium text-texto-marca hover:underline">
            Abrir as lojas
          </Link>
        </p>
      )}
      {notaDaRecusaId && (
        <p className="text-sm">
          <Link href={`/emporio/compras/notas/${notaDaRecusaId}`} className="font-medium text-texto-marca hover:underline">
            Abrir a nota
          </Link>
        </p>
      )}
      <p aria-live="polite" className={ocupado ? "text-sm font-medium text-texto empty:sr-only" : "sr-only"}>
        {ocupado ? andamento : fim}
      </p>
      {(ocupado || linhas.length > 0) && (
        <div className="space-y-3">
          {fase === "enviando" && (
            <p className="text-sm text-texto-secundario">
              Não feche este painel até terminar. As notas já enviadas ficam no Tibé.
            </p>
          )}
          {ocupado && (
            <Button type="button" variant="outline" size="sm" onClick={parar}>
              Parar
            </Button>
          )}
          {!ocupado && linhas.length > 0 && <p className="text-sm text-texto-secundario">{resumoDoLote(linhas)}</p>}
          {!ocupado && parado !== null && (
            <p className="text-sm font-medium text-texto">
              {parado === 1 ? "Aceite parado. Falta 1 arquivo para aceitar." : `Aceite parado. Faltam ${parado} arquivos para aceitar.`}
            </p>
          )}
          {!ocupado && quaisAceitar.length > 0 && (
            <div className="space-y-2 rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
              <p>
                Se você confia nestes arquivos, pode aceitar todos de uma vez. Cada nota fica marcada como assinatura
                não oficial.
              </p>
              <ConfirmDialog
                gatilho={
                  <Button type="button" variant="outline" size="sm">
                    {rotuloAceitar}
                  </Button>
                }
                titulo="Aceitar as notas com assinatura não oficial?"
                descricao={`Arquivos: ${nomesParaAceitar.join(", ")}. Cada nota fica marcada como “assinatura não oficial” na lista e no detalhe, e o Histórico guarda que foi você quem aceitou. O Tibé continua conferindo a chave, os valores e o destinatário.`}
                rotuloConfirmar={rotuloAceitar}
                destrutivo={false}
                aoConfirmar={() => {
                  // Sem esperar: o diálogo fecha na hora e o botão Parar do painel fica ao alcance.
                  void aceitarAsNaoOficiais();
                }}
              />
            </div>
          )}
          {!ocupado && quaisSemAssinatura.length > 0 && (
            <div className="space-y-2 rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta">
              <p>{ACEITE_DO_LOTE_SEM_ASSINATURA_AVISO}</p>
              <ConfirmDialog
                gatilho={
                  <Button type="button" variant="outline" size="sm">
                    {rotuloAceitarSemAssinatura}
                  </Button>
                }
                titulo={ACEITE_DO_LOTE_SEM_ASSINATURA_TITULO}
                descricao={`Arquivos: ${nomesSemAssinatura.join(", ")}. ${ACEITE_DO_LOTE_SEM_ASSINATURA_DESCRICAO}`}
                rotuloConfirmar={rotuloAceitarSemAssinatura}
                destrutivo={false}
                aoConfirmar={() => {
                  // Sem esperar: o diálogo fecha na hora e o botão Parar do painel fica ao alcance.
                  void aceitarSemAssinatura();
                }}
              />
            </div>
          )}
          {(empresasDaConta.length > 0 || lojasDaConta.length > 0) && (
            <div
              data-lote="empresas-da-conta"
              className="space-y-2 rounded-lg bg-atencao-suave px-4 py-3 text-sm text-atencao-tinta"
            >
              <p>
                Estas são as empresas desta conta:{" "}
                {empresasDaConta
                  .map((e) => `${e.nome} (${e.documento ? formatarDocumento(e.documento) : "sem CNPJ"})`)
                  .join(", ")}
                .
                {lojasDaConta.length > 0 && (
                  <>
                    {" "}
                    Lojas com CNPJ:{" "}
                    {lojasDaConta.map((l) => `${l.nome} (${l.documento ? formatarDocumento(l.documento) : "sem CNPJ"})`).join(", ")}.
                  </>
                )}{" "}
                Se algum CNPJ estiver errado, corrija em Configurações &gt; Empresas ou em Lojas.
              </p>
              <p className="flex flex-wrap gap-x-4">
                {veConfiguracoes && (
                  <Link href={CAMINHO_DAS_EMPRESAS} className="font-medium underline">
                    Abrir as empresas
                  </Link>
                )}
                <Link href={CAMINHO_DAS_LOJAS} className="font-medium underline">
                  Abrir as lojas
                </Link>
              </p>
            </div>
          )}
          <ul data-lote="resultado" className="space-y-2">
            {linhas.map((linha, i) => {
              const etiqueta = ETIQUETAS[linha.situacao];
              return (
                <li
                  key={`${i}-${linha.nome}`}
                  data-situacao={linha.situacao}
                  className="space-y-1 rounded-lg border border-borda px-3 py-2 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-medium text-texto">{linha.nome}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${etiqueta.classe}`}>{etiqueta.texto}</span>
                  </div>
                  {linha.mensagem && linha.situacao !== "repetida" && (
                    <p className="text-texto-secundario">{linha.mensagem}</p>
                  )}
                  {linha.notaId && (
                    <Link
                      href={`/emporio/compras/notas/${linha.notaId}`}
                      className="font-medium text-texto-marca hover:underline"
                    >
                      Abrir a nota
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </FormSheet>
  );
}
