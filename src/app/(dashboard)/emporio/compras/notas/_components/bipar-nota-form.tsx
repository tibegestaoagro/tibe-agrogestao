"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiGet } from "@/lib/client-api";
import { BIPAR_CHAVE_VAZIA, BIPAR_DICA_DA_CHAVE } from "./notas-textos";

const ORDEM = ["chave"] as const;

/** Bipar a chave do DANFE e abrir a nota. O leitor digita a chave e manda Enter, que envia o formulário. */
export function BiparNotaForm() {
  const router = useRouter();
  const err = useErrosDeFormulario(ORDEM, "bipar-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [chave, setChave] = useState("");
  /** Só a última busca, com o painel aberto, navega: fechar ou digitar invalida a que está no ar. */
  const busca = useRef(0);

  async function submit() {
    if (!chave.trim()) {
      err.setGlobal(null);
      err.reprovar({ chave: BIPAR_CHAVE_VAZIA });
      return;
    }
    err.limparTudo();
    const minha = ++busca.current;
    setLoading(true);
    const res = await apiGet<{ id: string; status: string }>(
      `/api/v1/emporio/received-invoices/by-key/${encodeURIComponent(chave.trim())}`,
    );
    if (minha !== busca.current) return;
    setLoading(false);
    if (!res.ok) {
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
              err.limparCampo("chave");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
