"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiGet } from "@/lib/client-api";
import { normalizarChave, tipoDoDocumento } from "@/lib/emporio/nfe/chave";
import { ImportarNotaForm } from "./importar-nota-form";
import { NotaDigitadaForm } from "./nota-digitada-form";
import { BIPAR_CHAVE_VAZIA, BIPAR_DICA_DA_CHAVE, BIPAR_SEM_ITENS } from "./notas-textos";

const ORDEM = ["chave"] as const;

/** Bipar a chave do DANFE e abrir a nota. O leitor digita a chave e manda Enter, que envia o formulário. */
export function BiparNotaForm({ empresas }: { empresas: { id: string; name: string; document: string | null }[] }) {
  const router = useRouter();
  const err = useErrosDeFormulario(ORDEM, "bipar-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [chave, setChave] = useState("");
  /** Q551: a chave que o Tibé não tem. */
  const [semNota, setSemNota] = useState("");
  /** Só a última busca, com o painel aberto, navega: fechar ou digitar invalida a que está no ar. */
  const busca = useRef(0);

  async function submit() {
    if (!chave.trim()) {
      err.setGlobal(null);
      err.reprovar({ chave: BIPAR_CHAVE_VAZIA });
      return;
    }
    err.limparTudo();
    setSemNota("");
    const minha = ++busca.current;
    setLoading(true);
    const res = await apiGet<{ id: string; status: string }>(
      `/api/v1/emporio/received-invoices/by-key/${encodeURIComponent(chave.trim())}`,
    );
    if (minha !== busca.current) return;
    setLoading(false);
    if (!res.ok) {
      if (res.code === "NOTA_NAO_ENCONTRADA") setSemNota(normalizarChave(chave));
      err.doServidor(res);
      return;
    }
    setOpen(false);
    setChave("");
    router.push(`/emporio/compras/notas/${res.data.id}`);
  }

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          Bipar
        </Button>
      }
      title="Bipar a nota"
      description="Bipe o código de barras do DANFE, ou digite a chave de acesso."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          busca.current++;
          setLoading(false);
          err.limparTudo();
          setChave("");
          setSemNota("");
        }
      }}
      onSubmit={submit}
      submitLabel="Abrir a nota"
      submitPendingLabel="Procurando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Chave de acesso" required id={err.idDe("chave")} error={err.erros.chave} hint={BIPAR_DICA_DA_CHAVE}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={chave}
            autoFocus
            autoComplete="off"
            inputMode="text"
            onChange={(e) => {
              setChave(e.target.value);
              busca.current++;
              setLoading(false);
              setSemNota("");
              err.limparCampo("chave");
            }}
          />
        )}
      </Field>

      {semNota && (
        <div className="space-y-2">
          <p className="text-sm text-texto-secundario">{BIPAR_SEM_ITENS}</p>
          <div className="flex flex-wrap gap-2">
            <ImportarNotaForm />
            {/* O CT-e e a NFS-e só entram pelo XML: a nota digitada é sempre NF-e. */}
            {tipoDoDocumento(semNota) === "nfe" && (
              <NotaDigitadaForm key={semNota} empresas={empresas} chaveInicial={semNota} abreSozinho={false} rotulo="Digitar esta nota" />
            )}
          </div>
        </div>
      )}
    </FormSheet>
  );
}
