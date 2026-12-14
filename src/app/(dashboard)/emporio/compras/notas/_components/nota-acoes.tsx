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

/** Descartar a nota pendente: o motivo é obrigatório e fica no histórico. Nada é apagado. */
export function DescartarNotaForm({ notaId }: { notaId: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "descartar-nota");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");

  async function submit() {
    if (!motivo.trim()) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga por que a nota não gera nada aqui." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/received-invoices/${notaId}/discard`, { reason: motivo.trim() });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Nota descartada.");
    setOpen(false);
    setMotivo("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Descartar
        </Button>
      }
      title="Descartar nota"
      description="A nota fica guardada como descartada, com o motivo, e pode voltar para pendente depois."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Descartar nota"
      submitPendingLabel="Descartando..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              err.limparCampo("reason");
            }}
            placeholder="Ex: nota de uma compra que não fizemos"
          />
        )}
      </Field>
    </FormSheet>
  );
}

/** Voltar a nota descartada para pendente: sem formulário, a recusa vai para o aviso. */
export function VoltarNotaBotao({ notaId }: { notaId: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const [pending, setPending] = useState(false);

  async function voltar() {
    setPending(true);
    const res = await apiPost(`/api/v1/emporio/received-invoices/${notaId}/reopen`, {});
    setPending(false);
    if (res.ok) {
      aviso.sucesso("A nota voltou para pendente.");
      router.refresh();
    } else aviso.erro(res.message);
  }

  return (
    <Button variant="outline" size="sm" onClick={voltar} disabled={pending}>
      {pending ? "..." : "Voltar para pendente"}
    </Button>
  );
}
