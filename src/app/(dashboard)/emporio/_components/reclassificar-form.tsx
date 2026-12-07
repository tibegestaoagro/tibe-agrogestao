"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { SeletorDeCentro } from "@/components/emporio/seletor-de-centro";
import { apiPatch } from "@/lib/client-api";

const ORDEM = ["cost_center_id"] as const;

/** Troca o subcentro de um lançamento já existente. Um painel por linha: o prefixo leva o id do lançamento. */
export function ReclassificarForm({
  entryId,
  nome,
  centroAtualId,
  tipo,
}: {
  entryId: string;
  nome: string;
  centroAtualId: string | null;
  tipo: "despesa" | "receita";
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `reclassificar-${entryId}`);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [centro, setCentro] = useState<string>(centroAtualId ?? "");

  async function submit() {
    if (!centro) {
      err.setGlobal(null);
      err.reprovar({ cost_center_id: "Escolha o subcentro." });
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPatch(`/api/v1/emporio/payables/${entryId}/cost-center`, { cost_center_id: centro });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Subcentro do lançamento atualizado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Reclassificar
        </Button>
      }
      title="Reclassificar o lançamento"
      description={`${nome}: escolha o subcentro certo. O valor e a data não mudam.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setCentro(centroAtualId ?? "");
        else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Reclassificar"
      pending={pending}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field
        label="Subcentro"
        hint="Onde o lançamento é classificado: é ele que diz de que gasto ou receita se trata no resultado."
        required
        id={err.idDe("cost_center_id")} error={err.erros.cost_center_id}>
        {({ id, ...aria }) => (
          <SeletorDeCentro
            tipo={tipo}
            value={centro || null}
            id={id}
            ariaProps={aria}
            onChange={(v) => {
              setCentro(v);
              err.limparCampo("cost_center_id");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
