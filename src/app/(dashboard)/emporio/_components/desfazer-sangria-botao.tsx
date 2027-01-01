"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";

/** Q703: desfaz a sangria errada. Pergunta antes, e a recusa do servidor vai para o aviso com a frase dela. */
export function DesfazerSangriaBotao({
  entregaId,
  valor,
  caixaNome,
}: {
  entregaId: string;
  valor: number;
  caixaNome: string;
}) {
  const router = useRouter();
  const aviso = useAviso();

  async function desfazer() {
    const res = await apiPost(`/api/v1/emporio/cash/handovers/${entregaId}/undo`);
    if (!res.ok) {
      aviso.erro(res.message);
      // A tela pode estar velha (turno encerrado, sangria já confirmada): lê de novo.
      router.refresh();
      return;
    }
    aviso.sucesso(`Sangria desfeita. ${reaisBr(valor)} de volta na gaveta.`);
    router.refresh();
  }

  return (
    <ConfirmDialog
      gatilho={
        <Button type="button" variant="outline" size="sm" aria-label={`Desfazer a sangria de ${reaisBr(valor)}`}>
          Desfazer
        </Button>
      }
      titulo="Desfazer sangria"
      descricao={`Desfazer a sangria de ${reaisBr(valor)}? O dinheiro volta para a gaveta do ${caixaNome}.`}
      rotuloConfirmar="Desfazer"
      aoConfirmar={desfazer}
    />
  );
}
