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

// Ordem visual. O nome é o da API (`POST cash/transfers/:id/reverse`).
const ORDEM = ["reason"] as const;
const MOTIVO_MAX = 300;

/**
 * Estorna a transferência inteira: os dois movimentos voltam e, se houve tarifa, ela também. O destino perde o
 * valor: conta sem saldo pede confirmação (`SALDO_NEGATIVO_CONFIRMAR`, reenvio com a MESMA chave), e gerência sem
 * saldo recusa (`INSUFFICIENT_CASH`, que não é aviso: vai para o rodapé do painel, como as demais recusas sem campo). Um painel por linha, por isso o prefixo.
 */
export function EstornarTransferenciaForm({ transferenciaId, descricao }: { transferenciaId: string; descricao: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `estornar-transferencia-${transferenciaId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [chave, setChave] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);

  async function submit() {
    if (!motivo.trim()) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga o motivo do estorno." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/cash/transfers/${encodeURIComponent(transferenciaId)}/reverse`, {
      reason: motivo.trim(),
      operation_key: chave,
      confirmar_saldo_negativo: saldoNegativo !== null,
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        // Nada foi estornado: o aviso pede a confirmação e o reenvio usa a mesma chave.
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Transferência estornada.");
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
      title="Estornar a transferência"
      description={`${descricao}. O dinheiro volta ao lugar de onde saiu, a tarifa (se houve) também, e a transferência original continua no histórico.`}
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
