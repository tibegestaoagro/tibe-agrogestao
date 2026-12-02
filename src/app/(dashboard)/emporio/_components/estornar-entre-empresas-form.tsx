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
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";

// Ordem visual. O nome é o da API (`.../transfers/:id/reverse` e `.../repayments/:id/reverse`).
const ORDEM = ["reason"] as const;
const MOTIVO_MAX = 300;

/**
 * Estorna uma transferência entre empresas (cancela os títulos, se houve; a action recusa com `TEM_DEVOLUCAO` se já
 * houve devolução) ou uma devolução (o dinheiro volta e os dois títulos reabrem). O destino perde o valor: conta
 * sem saldo pede confirmação, e o reenvio usa a MESMA chave. Um painel por linha, por isso o prefixo.
 */
export function EstornarEntreEmpresasForm({
  tipo,
  transferenciaId,
  descricao,
}: {
  tipo: "transferencia" | "devolucao";
  transferenciaId: string;
  descricao: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `estornar-entre-empresas-${transferenciaId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [chave, setChave] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);
  const ehDevolucao = tipo === "devolucao";

  async function submit() {
    if (!motivo.trim()) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga o motivo do estorno." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const caminho = ehDevolucao ? "repayments" : "transfers";
    const res = await apiPost(`/api/v1/emporio/finance/intercompany/${caminho}/${encodeURIComponent(transferenciaId)}/reverse`, {
      reason: motivo.trim(),
      operation_key: chave,
      confirmar_saldo_negativo: saldoNegativo !== null,
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    aviso.sucesso(ehDevolucao ? "Devolução estornada." : "Transferência estornada.");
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
      title={ehDevolucao ? "Estornar a devolução" : "Estornar a transferência"}
      description={
        ehDevolucao
          ? `${descricao}. O dinheiro volta à empresa que devolveu e os dois títulos reabrem.`
          : `${descricao}. O dinheiro volta à conta de onde saiu e os títulos dessa transferência (se houve) são cancelados. Se já houve devolução, estorne a devolução primeiro.`
      }
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setMotivo("");
          setChave(crypto.randomUUID());
          setSaldoNegativo(null);
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Estornar"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} depoisDe="estorno" />}

      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={motivo}
            maxLength={MOTIVO_MAX}
            onChange={(e) => {
              setMotivo(e.target.value);
              setSaldoNegativo(null);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
