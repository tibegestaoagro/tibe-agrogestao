"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAviso } from "@/components/ui/toast";
import { apiDelete, apiPost } from "@/lib/client-api";

const URL_DO_CARIMBO = "/api/v1/emporio/finance/statement/reconcile";
const NOME_DA_MARCA = "carimbo-lote";
const MAXIMO_DO_LOTE = 200;

/**
 * A caixinha de uma linha de movimento do extrato. A tabela é renderizada no servidor, então a
 * seleção mora no DOM (campos `name="carimbo-lote"`) e a barra a lê na hora de enviar: não há
 * estado de React compartilhado entre as linhas e a barra.
 */
export function CarimboLoteMarca({ id, rotulo }: { id: string; rotulo: string }) {
  return (
    <input
      type="checkbox"
      name={NOME_DA_MARCA}
      value={id}
      aria-label={rotulo}
      className="size-5 sm:size-4"
    />
  );
}

function marcadas(): string[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="${NOME_DA_MARCA}"]:checked`)).map((c) => c.value);
}

/** Carimbar e tirar o carimbo das linhas marcadas, de uma vez (até 200). Se uma linha não vale, o servidor recusa o lote inteiro. */
export function CarimboLoteBarra() {
  const router = useRouter();
  const aviso = useAviso();
  const [quantas, setQuantas] = useState(0);
  const [pending, setPending] = useState(false);
  const [recusa, setRecusa] = useState<string | null>(null);

  useEffect(() => {
    const atualizar = (e: Event) => {
      if ((e.target as HTMLElement | null)?.getAttribute?.("name") === NOME_DA_MARCA) setQuantas(marcadas().length);
    };
    document.addEventListener("change", atualizar);
    return () => document.removeEventListener("change", atualizar);
  }, []);

  function marcarTodas(marcar: boolean) {
    for (const c of document.querySelectorAll<HTMLInputElement>(`input[name="${NOME_DA_MARCA}"]`)) c.checked = marcar;
    setQuantas(marcadas().length);
  }

  async function enviar(carimbar: boolean) {
    const ids = marcadas();
    if (ids.length === 0) return;
    if (ids.length > MAXIMO_DO_LOTE) {
      setRecusa(`O lote vai até ${MAXIMO_DO_LOTE} linhas: desmarque ${ids.length - MAXIMO_DO_LOTE}.`);
      return;
    }
    setRecusa(null);
    setPending(true);
    const res = carimbar ? await apiPost<{ count: number }>(URL_DO_CARIMBO, { ids }) : await apiDelete<{ count: number }>(URL_DO_CARIMBO, { ids });
    setPending(false);
    if (!res.ok) {
      setRecusa(res.message);
      aviso.erro(res.message);
      return;
    }
    const n = res.data.count;
    aviso.sucesso(
      carimbar
        ? `${n} ${n === 1 ? "linha conferida" : "linhas conferidas"}.`
        : `${n} ${n === 1 ? "conferência desfeita" : "conferências desfeitas"}.`,
    );
    // O DOM da tabela sobrevive ao refresh: sem desmarcar, o próximo envio levaria as marcas antigas.
    marcarTodas(false);
    router.refresh();
  }

  return (
    <div className="space-y-2 rounded-md border border-borda bg-superficie p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-texto" aria-live="polite">
          {quantas === 0 ? "Nenhuma linha marcada" : quantas === 1 ? "1 linha marcada" : `${quantas} linhas marcadas`}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => marcarTodas(true)} disabled={pending}>
          Marcar todas
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => marcarTodas(false)} disabled={pending || quantas === 0}>
          Limpar
        </Button>
        <Button type="button" size="sm" onClick={() => enviar(true)} disabled={pending || quantas === 0}>
          {pending ? "..." : "Marcar como conferidas"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => enviar(false)} disabled={pending || quantas === 0}>
          Desfazer a conferência das marcadas
        </Button>
      </div>
      <p className="text-xs text-texto-secundario">
        O lote vale para movimentos da conta, até {MAXIMO_DO_LOTE} de uma vez. A parcela de cartão não entra: ela se confere
        pela conferência de cartão. O que você confere aqui fica como Conferido à mão.
      </p>
      {recusa && (
        <p role="alert" className="text-sm text-perigo-tinta">
          {recusa}
        </p>
      )}
    </div>
  );
}
