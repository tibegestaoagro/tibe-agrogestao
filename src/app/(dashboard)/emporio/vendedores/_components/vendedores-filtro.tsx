"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BarraDeFiltros } from "../../_components/barra-de-filtros";

/** Filtro da lista de vendedores: busca e "mostrar arquivados" vivem na URL, e a página server relê. */
export function VendedoresFiltro({ q, arquivados }: { q: string; arquivados: boolean }) {
  const router = useRouter();
  const [texto, setTexto] = useState(q);
  // C14: ao voltar no navegador o `q` muda sem remontar, e a caixa acompanha.
  const [anterior, setAnterior] = useState(q);
  if (q !== anterior) {
    setAnterior(q);
    setTexto(q);
  }

  function ir(novoTexto: string, novosArquivados: boolean) {
    const p = new URLSearchParams();
    if (novoTexto.trim()) p.set("q", novoTexto.trim());
    if (novosArquivados) p.set("arquivados", "1");
    const s = p.toString();
    router.push(s ? `/emporio/vendedores?${s}` : "/emporio/vendedores");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        ir(texto, arquivados);
      }}
    >
      <BarraDeFiltros
        busca={
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <Input
                aria-label="Buscar vendedor"
                placeholder="Nome, telefone ou CPF/CNPJ"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              Buscar
            </Button>
          </div>
        }
        filtros={
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-texto">
            <input
              type="checkbox"
              className="size-5 shrink-0 rounded border-borda-forte accent-primaria-tinta"
              checked={arquivados}
              onChange={(e) => ir(texto, e.target.checked)}
            />
            Mostrar arquivados
          </label>
        }
      />
    </form>
  );
}
