"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAviso } from "@/components/ui/toast";
import { apiDelete } from "@/lib/client-api";

/** Remove um feriado ou uma safra. Pergunta antes, e a recusa do servidor vai para o aviso, nunca some. */
export function ResultadosRemoverBotao({ url, nome, tipo }: { url: string; nome: string; tipo: "feriado" | "safra" }) {
  const router = useRouter();
  const aviso = useAviso();

  async function remover() {
    const res = await apiDelete(url);
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso(tipo === "feriado" ? "Feriado removido." : "Safra removida.");
    router.refresh();
  }

  return (
    <ConfirmDialog
      gatilho={
        <Button type="button" variant="ghost" size="sm" aria-label={`Remover ${tipo} ${nome}`}>
          Remover
        </Button>
      }
      titulo={tipo === "feriado" ? "Remover o feriado?" : "Remover a safra?"}
      descricao={`${nome} sai da lista. ${tipo === "feriado" ? "O dia volta a contar como dia comercial." : "Nada que já foi vendido muda."}`}
      rotuloConfirmar={tipo === "feriado" ? "Remover feriado" : "Remover safra"}
      aoConfirmar={remover}
    />
  );
}
