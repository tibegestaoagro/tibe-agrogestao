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
import { reaisBr } from "@/lib/numero-br";

const ORDEM = ["reason"] as const;

/**
 * Cancela um pagamento de comissão (Q494). Nada é apagado: o dinheiro volta ao caixa de onde saiu e o saldo do
 * vendedor volta a ser calculado sem o pagamento. O motivo é opcional.
 */
export function CancelarPagamentoForm({
  vendedorId,
  pagamentoId,
  valor,
}: {
  vendedorId: string;
  pagamentoId: string;
  valor: number;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `cancelar-pagamento-${pagamentoId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");

  function mudarAberto(o: boolean) {
    setOpen(o);
    err.limparTudo();
    if (o) setMotivo("");
  }

  async function submit() {
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/sellers/${vendedorId}/payments/${pagamentoId}/cancel`, {
      ...(motivo.trim() ? { reason: motivo.trim() } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Pagamento cancelado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="ghost" size="sm">
          Cancelar
        </Button>
      }
      title="Cancelar pagamento"
      description={`O pagamento de ${reaisBr(valor)} volta para o caixa de onde saiu, e a comissão volta a ficar a pagar.`}
      open={open}
      onOpenChange={mudarAberto}
      onSubmit={submit}
      submitLabel="Cancelar pagamento"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Motivo" id={err.idDe("reason")} error={err.erros.reason} hint="Opcional.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            autoComplete="off"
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
