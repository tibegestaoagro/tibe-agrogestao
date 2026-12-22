"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FormSheet } from "@/components/ui/form-sheet";
import { apiDelete } from "@/lib/client-api";

/**
 * Desfazer um custo. A confirmação é um painel, e não o diálogo curto, porque a
 * recusa do servidor (conta já paga, mês fechado) precisa ficar inteira na tela.
 */
export function DesfazerCustoBotao({
  maquinaId,
  custoId,
  descricao,
  consequencia,
}: {
  maquinaId: string;
  custoId: string;
  /** O que está sendo desfeito, com o valor. */
  descricao: string;
  /** O que acontece com a origem. */
  consequencia: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function submit() {
    setErro(null);
    setLoading(true);
    const res = await apiDelete(`/api/v1/emporio/used-machines/${maquinaId}/costs/${custoId}`);
    setLoading(false);
    if (!res.ok) {
      setErro(res.message);
      return;
    }
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="ghost" size="sm" className="min-h-9" aria-label={`Desfazer ${descricao}`}>
          Desfazer
        </Button>
      }
      title="Desfazer custo"
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setErro(null);
      }}
      onSubmit={submit}
      submitLabel="Desfazer custo"
      submitPendingLabel="Desfazendo..."
      pending={loading}
      error={erro}
    >
      <p className="font-medium text-texto">{descricao}</p>
      <p className="text-sm text-texto-secundario">{consequencia}</p>
    </FormSheet>
  );
}
