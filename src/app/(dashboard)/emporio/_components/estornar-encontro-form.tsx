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

// Ordem visual. O nome é o da API (`finance/offsets/:id/reverse`).
const ORDEM = ["reason"] as const;
const MOTIVO_MAX = 300;

/** Estorna o encontro inteiro (Q420): todas as baixas dos dois lados reabrem. Não existe estorno por título. Um painel por linha. */
export function EstornarEncontroForm({ encontroId, descricao }: { encontroId: string; descricao: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `estornar-encontro-${encontroId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [chave, setChave] = useState("");

  async function submit() {
    if (!motivo.trim()) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga o motivo do estorno." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/finance/offsets/${encodeURIComponent(encontroId)}/reverse`, {
      reason: motivo.trim(),
      operation_key: chave,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Encontro de contas estornado: os títulos reabriram.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Estornar
        </Button>
      }
      title="Estornar o encontro de contas"
      description={`${descricao}. Todas as baixas dos dois lados são desfeitas e os títulos voltam a ficar em aberto. Nenhum dinheiro se move.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setMotivo("");
          setChave(crypto.randomUUID());
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Estornar o encontro"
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
            maxLength={MOTIVO_MAX}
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
