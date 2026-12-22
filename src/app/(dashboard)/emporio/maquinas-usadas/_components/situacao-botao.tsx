"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAviso } from "@/components/ui/toast";
import { apiPatch, apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";

/** Mudar a situação (em reforma ou disponível) e arquivar o cadastro feito por engano. */

export function SituacaoBotao({ maquinaId, situacao }: { maquinaId: string; situacao: "em_reforma" | "disponivel" }) {
  const router = useRouter();
  const aviso = useAviso();
  const [pending, setPending] = useState(false);
  const nova = situacao === "em_reforma" ? "disponivel" : "em_reforma";

  async function mudar() {
    setPending(true);
    const res = await apiPatch(`/api/v1/emporio/used-machines/${maquinaId}`, { stage: nova });
    setPending(false);
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso(nova === "disponivel" ? "Máquina disponível para venda." : "Máquina de volta para a reforma.");
    router.refresh();
  }

  return (
    <Button size="sm" variant={nova === "disponivel" ? "default" : "outline"} onClick={mudar} disabled={pending}>
      {pending ? "Aguarde..." : nova === "disponivel" ? "Marcar como disponível" : "Voltar para reforma"}
    </Button>
  );
}

export function ArquivarMaquinaBotao({
  maquinaId,
  nome,
  entradaInformada,
}: {
  maquinaId: string;
  nome: string;
  /** O custo da entrada "já era nossa", que o arquivamento cancela; null quando não há entrada. */
  entradaInformada: number | null;
}) {
  const router = useRouter();
  const aviso = useAviso();

  async function arquivar() {
    const res = await apiPost(`/api/v1/emporio/used-machines/${maquinaId}/archive`, {});
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso("Máquina arquivada.");
    router.push("/emporio/maquinas-usadas");
    router.refresh();
  }

  return (
    <ConfirmDialog
      gatilho={
        <Button size="sm" variant="ghost">
          Arquivar
        </Button>
      }
      titulo="Arquivar máquina"
      descricao={`${nome} sai da lista e do Vender. ${
        entradaInformada === null ? "" : `A entrada informada, de ${reaisBr(entradaInformada)}, também é cancelada. `
      }Use só quando o cadastro foi feito por engano.`}
      rotuloConfirmar="Arquivar máquina"
      aoConfirmar={arquivar}
    />
  );
}
