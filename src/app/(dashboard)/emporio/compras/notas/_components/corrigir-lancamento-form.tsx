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
import { DinheiroQueVolta, useVoltas } from "../../../_components/dinheiro-que-volta";

const ORDEM = ["reason"] as const;

/**
 * Q548: desfaz o que o lançamento gerou e devolve a nota para pendente. O impedimento (conta paga, mês fechado...) vem do
 * servidor, que não muda nada quando recusa, e aparece no rodapé do painel.
 */
export function CorrigirLancamentoForm({ notaId }: { notaId: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "corrigir-lancamento");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");
  const voltas = useVoltas(`/api/v1/emporio/received-invoices/${notaId}/undo-preview`);
  // A prévia da nota traz, além do dinheiro, as entradas de material que saem (Q714).
  const entradas = (voltas.previa as { material_entries?: number } | null)?.material_entries ?? 0;

  async function submit() {
    if (!motivo.trim()) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga o motivo da correção." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/received-invoices/${notaId}/undo-launch`, {
      reason: motivo.trim(),
      refund_total: voltas.previa?.refund_total,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      if (res.code === "REFUND_CHANGED") void voltas.carregar();
      return;
    }
    aviso.sucesso(
      voltas.previa?.refund_total
        ? "Lançamento desfeito e dinheiro devolvido. A nota está pendente: confira e lance de novo."
        : "Lançamento desfeito. A nota está pendente: confira e lance de novo.",
    );
    setOpen(false);
    setMotivo("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Corrigir lançamento
        </Button>
      }
      title="Corrigir lançamento"
      description="O Tibé desfaz as contas, a compra e o estoque que esta nota gerou, e a nota volta para pendente com as suas escolhas já preenchidas."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void voltas.carregar();
        else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Desfazer e corrigir"
      submitPendingLabel={loading ? "Desfazendo..." : "Desfazer e corrigir"}
      // Só confirma com a prévia na tela: o total dela vai junto (Q557).
      pending={loading || !voltas.previa}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <DinheiroQueVolta {...voltas} />
      {entradas > 0 && (
        <p className="text-sm text-texto-secundario">
          {entradas === 1
            ? "1 entrada de material de uso e consumo sai do estoque."
            : `${entradas} entradas de material de uso e consumo saem do estoque.`}
        </p>
      )}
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
            placeholder="Ex: centro de custo errado"
          />
        )}
      </Field>
    </FormSheet>
  );
}
