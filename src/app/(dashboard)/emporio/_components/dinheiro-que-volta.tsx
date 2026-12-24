"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Carregando } from "@/components/ui/carregando";
import { apiGet } from "@/lib/client-api";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import type { PreviaDoDesfazer } from "@/lib/emporio/desfazer-pagamento";

/** Q557: a prévia do que volta ao cancelar a compra ou corrigir a nota. Quem abre o painel chama `carregar`. */
export function useVoltas(url: string) {
  const [previa, setPrevia] = useState<PreviaDoDesfazer | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function carregar() {
    setPrevia(null);
    setErro(null);
    // Sem rede o fetch lança, e o painel ficaria carregando para sempre.
    const res = await apiGet<PreviaDoDesfazer>(url).catch(() => null);
    if (res?.ok) setPrevia(res.data);
    else setErro(res?.message ?? "Sem conexão com o Tibé.");
  }

  return { previa, erro, carregar };
}

/** O bloco "Dinheiro que volta"; some quando nada foi pago no lançamento. */
export function DinheiroQueVolta({ previa, erro, carregar }: ReturnType<typeof useVoltas>) {
  if (erro !== null) {
    return (
      <div role="alert" className="space-y-2 rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
        <p>{erro}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void carregar()}>
          Tentar de novo
        </Button>
      </div>
    );
  }
  if (!previa) return <Carregando linhas={1} />;
  if (previa.refunds.length === 0) return null;
  return (
    <section aria-label="Dinheiro que volta" className="rounded-md border border-borda px-3 py-2 text-sm">
      <h3 className="font-semibold text-texto">Dinheiro que volta</h3>
      <ul className="mt-1 space-y-1">
        {previa.refunds.map((r) => (
          <li key={`${r.place.kind}-${r.place.id}-${r.occurred_on}`} className="text-texto-secundario">
            <span className="font-medium text-texto">{reaisBr(r.amount)}</span>{" "}
            {r.place.kind === "conta" ? `para a conta ${r.place.name}` : `para a ${r.place.kind === "gerencia" ? "gerência" : "gaveta"} da ${r.place.name}`}, em {dataBr(r.occurred_on)}
          </li>
        ))}
      </ul>
    </section>
  );
}
