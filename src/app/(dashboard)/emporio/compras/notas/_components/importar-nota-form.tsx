"use client";

import { useState } from "react";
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

const ORDEM = ["file"] as const;

/** O tamanho que o servidor aceita (1 MB). Conferir aqui evita ler e mandar o que ele vai recusar. */
const MAXIMO_EM_BYTES = 1024 * 1024;

/** Importar o XML de uma NF-e recebida: escolher o arquivo, enviar o texto e ir para a nota. */
export function ImportarNotaForm() {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "importar-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [repetidaId, setRepetidaId] = useState<string | null>(null);

  /** O servidor recusou por assinatura não oficial e disse que quem importa pode aceitar mesmo assim. */
  const [podeAceitar, setPodeAceitar] = useState(false);

  async function enviar(aceitar: boolean) {
    setRepetidaId(null);
    if (!arquivo) {
      err.setGlobal(null);
      err.reprovar({ file: "Escolha o arquivo XML da nota." });
      return;
    }
    if (!arquivo.name.toLowerCase().endsWith(".xml")) {
      err.setGlobal(null);
      err.reprovar({ file: "Envie um arquivo .xml." });
      return;
    }
    if (arquivo.size > MAXIMO_EM_BYTES) {
      err.setGlobal(null);
      err.reprovar({ file: "O arquivo passa de 1 MB. Uma NF-e tem bem menos que isso." });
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
      err.reprovar({ file: "Não foi possível ler este arquivo como XML." });
      return;
    }
    const res = await apiPost<{ id: string }>("/api/v1/emporio/received-invoices", {
      file_name: arquivo.name,
      content: conteudo,
      ...(aceitar ? { aceitar_assinatura_nao_oficial: true } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      // O servidor recusa o nome sem .xml em `file_name`; na tela o arquivo é um campo só.
      err.doServidor({ ...res, field: res.field === "file_name" ? "file" : res.field });
      if (res.code === "NFE_REPETIDA" && typeof res.details?.id === "string") setRepetidaId(res.details.id);
      // O bloco do aceite fica montado até a resposta: some só quando a nova recusa não oferece o aceite.
      setPodeAceitar(res.code === "NFE_ASSINATURA_NAO_OFICIAL" && res.details?.pode_aceitar === true);
      return;
    }
    setPodeAceitar(false);
    aviso.sucesso("Nota importada.");
    setOpen(false);
    setArquivo(null);
    router.push(`/emporio/compras/notas/${res.data.id}`);
    router.refresh();
  }

  const submit = () => enviar(false);

  return (
    <FormSheet
      trigger={<Button size="sm">Importar XML</Button>}
      title="Importar XML da nota"
      description="O XML da NF-e como veio do fornecedor. O Tibé guarda a nota como pendente e não cria compra, estoque nem conta a pagar."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          err.limparTudo();
          setArquivo(null);
          setRepetidaId(null);
          setPodeAceitar(false);
        }
      }}
      onSubmit={submit}
      submitLabel="Importar"
      submitPendingLabel="Importando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field
        label="Arquivo XML da nota"
        required
        id={err.idDe("file")}
        error={err.erros.file}
        hint="Arquivo .xml de até 1 MB, com a autorização da Receita (o XML da NF-e autorizada)."
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="file"
            accept=".xml,text/xml,application/xml"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              setRepetidaId(null);
              setPodeAceitar(false);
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
            aoConfirmar={() => enviar(true)}
          />
        </div>
      )}
      {repetidaId && (
        <p className="text-sm">
          <Link href={`/emporio/compras/notas/${repetidaId}`} className="font-medium text-texto-marca hover:underline">
            Abrir a nota
          </Link>
        </p>
      )}
    </FormSheet>
  );
}
