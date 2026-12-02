"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAviso } from "@/components/ui/toast";
import { apiDelete, apiPost } from "@/lib/client-api";

const URL_DO_CARIMBO = "/api/v1/emporio/finance/statement/reconcile";

/**
 * Conferir com o banco, e desfazer a conferência, de uma linha do extrato da conta.
 * Sem formulário: a recusa (linha já conferida, ainda não conferida, fora de conta) vai
 * para o aviso.
 */
export function CarimboBotao({
  kind,
  id,
  carimbadoEm,
  origem = null,
}: {
  kind: "movimento" | "cartao";
  id: string;
  /** "dd/mm" já formatado pelo servidor, ou null quando a linha não tem carimbo. */
  carimbadoEm: string | null;
  /** De onde veio o carimbo: à mão ou pelo extrato do banco (o carimbo antigo, sem origem, já chega como manual). */
  origem?: "manual" | "ofx" | null;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const [pending, setPending] = useState(false);
  const carimbado = carimbadoEm !== null;

  async function alternar() {
    setPending(true);
    const res = carimbado ? await apiDelete(URL_DO_CARIMBO, { kind, id }) : await apiPost(URL_DO_CARIMBO, { kind, id });
    setPending(false);
    if (res.ok) router.refresh();
    else aviso.erro(res.message);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {carimbado && (
        <span className="text-xs text-texto-secundario">
          Conferido em {carimbadoEm}
          {origem && (origem === "ofx" ? ", pelo extrato do banco" : ", à mão")}
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={alternar}
        disabled={pending}
        className="min-h-11 sm:min-h-0"
      >
        {pending ? "..." : carimbado ? "Desfazer a conferência" : "Conferir com o banco"}
      </Button>
    </div>
  );
}
