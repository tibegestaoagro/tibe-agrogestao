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

// Ordem visual. `reason` é o nome do campo na API.
const ORDEM = ["reason"] as const;
const MOTIVO_MAX = 300;

/** Reabre um mês fechado. O motivo é obrigatório e fica no Histórico. Um painel por linha, por isso o prefixo de id. */
export function ReabrirMesForm({
  closeId,
  mesTexto,
  tipo = "financeiro",
}: {
  closeId: string;
  mesTexto: string;
  /** O que se reabre: o financeiro ou o resultado (a rota é a mesma). */
  tipo?: "financeiro" | "economico";
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `reabrir-${closeId}`);
  const oQue = tipo === "economico" ? "o resultado" : "o financeiro";
  const oQueMaiusculo = tipo === "economico" ? "Resultado" : "Financeiro";
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [chave, setChave] = useState("");

  async function submit() {
    err.limparTudo();
    setLoading(true);
    const res = await apiPost<{ id: string }>(`/api/v1/emporio/finance/period-closes/${encodeURIComponent(closeId)}/reopen`, {
      reason: motivo.trim(),
      operation_key: chave,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`${oQueMaiusculo} de ${mesTexto} reaberto.`);
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm" aria-label={`Reabrir ${oQue} de ${mesTexto}`}>
          {tipo === "economico" ? "Reabrir o resultado" : "Reabrir"}
        </Button>
      }
      title={`Reabrir ${oQue} de ${mesTexto}`}
      description={
        tipo === "economico"
          ? "O Resultado desse mês volta a ser calculado na hora, e a escrita que o muda volta a valer. Fechar de novo grava um retrato novo, e o histórico guarda as duas linhas."
          : "A escrita com data desse mês volta a valer. Fechar de novo grava um retrato novo, e o histórico guarda as duas linhas."
      }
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
      submitLabel="Reabrir o mês"
      submitPendingLabel="Reabrindo..."
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason} hint="Por que o mês precisa voltar a ficar aberto? Até 300 caracteres.">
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
