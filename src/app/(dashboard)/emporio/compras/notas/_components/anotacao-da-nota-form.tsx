"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch } from "@/lib/client-api";

const ORDEM = ["notes"] as const;

const CLASSE_TEXTAREA =
  "flex min-h-20 w-full rounded-lg border border-borda-campo bg-superficie px-3 py-2 text-base shadow-sm " +
  "transition-colors placeholder:text-texto-discreto sm:text-sm " +
  "focus-visible:outline-none focus-visible:border-primaria-tinta focus-visible:ring-2 focus-visible:ring-primaria-tinta/40";

/** A anotação da própria empresa sobre a nota. Vale em qualquer situação: pendente, lançada ou descartada. */
export function AnotacaoDaNotaForm({ notaId, anotacao }: { notaId: string; anotacao: string | null }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "anotacao-da-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [texto, setTexto] = useState(anotacao ?? "");

  async function submit() {
    err.limparTudo();
    setLoading(true);
    const res = await apiPatch(`/api/v1/emporio/received-invoices/${notaId}`, { notes: texto.trim() || null });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(texto.trim() ? "Anotação guardada." : "Anotação apagada.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" size="sm" variant="outline">
          Editar anotação
        </Button>
      }
      title="Editar anotação"
      description="Uma anotação sua sobre esta nota. Ela não aparece no XML nem na nota impressa. Deixe em branco para apagar."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setTexto(anotacao ?? "");
          err.limparTudo();
        }
      }}
      onSubmit={submit}
      submitLabel="Guardar a anotação"
      submitPendingLabel="Guardando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Anotação" id={err.idDe("notes")} error={err.erros.notes} hint="Até 2000 caracteres.">
        {({ id, ...aria }) => (
          <textarea
            id={id}
            {...aria}
            rows={6}
            maxLength={2000}
            autoFocus
            className={CLASSE_TEXTAREA}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              err.limparCampo("notes");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
