"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPatch, apiPost } from "@/lib/client-api";

const ORDEM = ["name"] as const;

/** Cria o segmento, ou renomeia o `segmento` recebido. */
export function SegmentoForm({ segmento, trigger }: { segmento?: { id: string; name: string }; trigger: ReactNode }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [nome, setNome] = useState(segmento?.name ?? "");

  async function submit() {
    err.limparTudo();
    setLoading(true);
    const corpo = { name: nome };
    // A queda de rede rejeita o `fetch`: sem o `catch`, o painel ficaria em "Salvando...".
    const res = await (
      segmento ? apiPatch(`/api/v1/emporio/segments/${segmento.id}`, corpo) : apiPost("/api/v1/emporio/segments", corpo)
    ).catch(() => ({ ok: false as const, code: "REDE", message: "Sem conexão. Tente de novo.", field: undefined }));
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    setOpen(false);
    aviso.sucesso(segmento ? "Segmento renomeado." : "Segmento criado.");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={trigger}
      title={segmento ? "Renomear segmento" : "Novo segmento"}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setNome(segmento?.name ?? "");
          err.limparTudo();
        }
      }}
      onSubmit={submit}
      submitLabel="Salvar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Nome" required id="name" error={err.erros.name}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            autoComplete="off"
            value={nome}
            onChange={(e) => {
              setNome(e.target.value);
              err.limparCampo("name");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
