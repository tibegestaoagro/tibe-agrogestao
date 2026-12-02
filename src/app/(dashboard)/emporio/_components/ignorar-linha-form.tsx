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

const ORDEM = ["reason"] as const;

/** Ignorar uma linha do banco que o Tibé não lança (uma tarifa, por exemplo), dizendo por quê. Nada é criado. */
export function IgnorarLinhaForm({ contaId, linhaId, resumo }: { contaId: string; linhaId: string; resumo: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `ignorar-${linhaId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");

  async function submit() {
    const texto = motivo.trim();
    if (texto.length < 3) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga o motivo, com pelo menos 3 letras." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/bank-accounts/${contaId}/statement-lines/${linhaId}/ignore`, { reason: texto });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Linha ignorada.");
    setOpen(false);
    setMotivo("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Ignorar
        </Button>
      }
      title="Ignorar linha do banco"
      description={`${resumo}. Ela sai da lista de abertas e o motivo fica registrado. Dá para desfazer depois.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Ignorar a linha"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason} hint="Por exemplo: tarifa que o Tibé não lança.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={300}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
