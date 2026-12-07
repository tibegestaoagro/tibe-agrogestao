"use client";

import Link from "next/link";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { BASE_DO_EMPORIO, GRUPOS, PARTES_DO_EMPORIO, partesQueBatem } from "../_conteudo/indice";

/** Filtra as partes do capítulo pelo título, pelo resumo e pelas palavras de busca (estorno, desfazer), sem servidor. */
export function BuscaDePartes() {
  const [termo, setTermo] = useState("");
  const achadas = partesQueBatem(termo, PARTES_DO_EMPORIO);

  return (
    <div className="space-y-4">
      <Input
        type="search"
        value={termo}
        onChange={(e) => setTermo(e.target.value)}
        placeholder="Buscar no capítulo: fiado, gaveta, saca..."
        aria-label="Buscar no capítulo pelo título"
      />
      {achadas.length === 0 ? (
        <EmptyState titulo="Nada com esse nome">Tente outra palavra, como &quot;venda&quot; ou &quot;estoque&quot;.</EmptyState>
      ) : (
        GRUPOS.map((g) => {
          const doGrupo = achadas.filter((p) => p.grupo === g);
          if (doGrupo.length === 0) return null;
          return (
            <section key={g}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-texto-discreto">{g}</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {doGrupo.map((p) => (
                  <li key={p.slug}>
                    <Link
                      href={`${BASE_DO_EMPORIO}/${p.slug}`}
                      className="block h-full rounded-lg border border-borda bg-superficie p-4 hover:border-borda-forte"
                    >
                      <span className="font-medium text-texto">{p.titulo}</span>
                      <span className="mt-1 block text-sm text-texto-secundario">{p.resumo}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
