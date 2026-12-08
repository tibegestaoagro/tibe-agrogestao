"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";

/**
 * Traz a conta arquivada de volta para a lista. Sem formulário: a recusa do servidor (conta que não está
 * arquivada, compra ou venda cancelada, período fechado) vai para o aviso, porque não há campo onde ela caiba.
 */
export function VoltarDoArquivoBotao({ lado, entryId }: { lado: "pagar" | "receber"; entryId: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const [pending, setPending] = useState(false);

  async function voltar() {
    setPending(true);
    const res = await apiPost(`/api/v1/emporio/${lado === "pagar" ? "payables" : "receivables"}/${entryId}/unarchive`);
    setPending(false);
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso("Conta de volta na lista.");
    router.refresh();
  }

  return (
    <Button variant="outline" size="sm" onClick={voltar} disabled={pending}>
      {pending ? "..." : "Voltar para a lista"}
    </Button>
  );
}
