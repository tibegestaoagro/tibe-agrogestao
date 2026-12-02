"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";

const ORDEM = ["file"] as const;

/** O tamanho que o servidor aceita (2 MiB). Conferir aqui evita mandar o que ele vai recusar. */
const MAXIMO_EM_BYTES = 2 * 1024 * 1024;

type Resultado = {
  file_name: string;
  new_lines: number;
  repeated_lines: number;
  bank_balance: number | null;
  bank_balance_on: string | null;
};

/**
 * Lê o arquivo com o charset que o próprio cabeçalho do OFX declara: `CHARSET:1252` (e o
 * ISO-8859-1, que na prática é o mesmo) é windows-1252, e o resto é UTF-8. O Tibé não guarda o
 * arquivo: o texto vai no corpo JSON.
 */
async function lerOfx(arquivo: File): Promise<string> {
  const bytes = await arquivo.arrayBuffer();
  const cabecalho = new TextDecoder("latin1").decode(bytes.slice(0, 1024));
  const charset = /CHARSET:\s*([A-Za-z0-9-]+)/i.exec(cabecalho)?.[1]?.toLowerCase() ?? "";
  const codificacao = charset === "1252" || charset === "windows-1252" || charset === "iso-8859-1" ? "windows-1252" : "utf-8";
  return new TextDecoder(codificacao).decode(bytes);
}

/** Importar o extrato OFX do banco para a conta: escolher o arquivo, enviar o texto e mostrar o que entrou. */
export function ImportarOfxForm({ contaId, contaNome }: { contaId: string; contaNome: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "importar-ofx");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  async function submit() {
    setResultado(null);
    if (!arquivo) {
      err.setGlobal(null);
      err.reprovar({ file: "Escolha o arquivo OFX do banco." });
      return;
    }
    if (arquivo.size > MAXIMO_EM_BYTES) {
      err.setGlobal(null);
      err.reprovar({ file: "O arquivo passa de 2 MB. Peça ao banco um período menor." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    let texto: string;
    try {
      texto = await lerOfx(arquivo);
    } catch {
      setLoading(false);
      err.setGlobal(null);
      err.reprovar({ file: "Não consegui ler o arquivo. Baixe o OFX de novo no banco." });
      return;
    }
    const res = await apiPost<Resultado>(`/api/v1/emporio/bank-accounts/${contaId}/statement-imports`, {
      file_name: arquivo.name,
      content: texto,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    setResultado(res.data);
    aviso.sucesso(`${res.data.new_lines} linhas novas importadas.`);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button size="sm">Importar extrato (OFX)</Button>}
      title="Importar extrato do banco"
      description={`O arquivo OFX da conta ${contaNome}. O Tibé guarda só as linhas e o resumo, nunca o arquivo, e não cria lançamento nenhum.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          err.limparTudo();
          setArquivo(null);
          setResultado(null);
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
        label="Arquivo do banco"
        required
        id={err.idDe("file")}
        error={err.erros.file}
        hint="Arquivo .ofx baixado no internet banking, de até 2 MB. Importar o mesmo arquivo duas vezes é recusado."
      >
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="file"
            accept=".ofx,.OFX"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              setResultado(null);
              err.limparCampo("file");
            }}
          />
        )}
      </Field>
      {resultado && (
        <div role="status" className="space-y-1 rounded-md bg-sucesso-suave px-3 py-2 text-sm text-sucesso-tinta">
          <p className="font-medium">{resultado.file_name} importado.</p>
          <p>
            {resultado.new_lines} {resultado.new_lines === 1 ? "linha nova" : "linhas novas"}, {resultado.repeated_lines}{" "}
            {resultado.repeated_lines === 1 ? "repetida (já importada antes)" : "repetidas (já importadas antes)"}.
          </p>
          {resultado.bank_balance !== null && resultado.bank_balance_on && (
            <p>
              Saldo do banco em {dataBr(resultado.bank_balance_on)}: <strong>{reaisBr(resultado.bank_balance)}</strong>
            </p>
          )}
        </div>
      )}
    </FormSheet>
  );
}
