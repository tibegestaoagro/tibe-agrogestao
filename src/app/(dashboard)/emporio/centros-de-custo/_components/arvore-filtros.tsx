"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type Situacao = "ativos" | "inativos" | "todos";

const SITUACOES: { valor: Situacao; rotulo: string }[] = [
  { valor: "ativos", rotulo: "Ativos" },
  { valor: "inativos", rotulo: "Inativos" },
  { valor: "todos", rotulo: "Todos" },
];

/**
 * A pesquisa e a situação da árvore, mais os botões que a tela põe ao lado
 * (`children`). `fixa` cola a barra no topo quando a árvore passa de uma tela.
 */
export function ArvoreFiltros({
  termo,
  onTermo,
  situacao,
  onSituacao,
  fixa,
  children,
}: {
  termo: string;
  onTermo: (t: string) => void;
  situacao: Situacao;
  onSituacao: (s: Situacao) => void;
  fixa: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      id="controles-da-arvore"
      className={cn("space-y-3 pb-3", fixa && "sticky top-0 z-10 bg-superficie-afundada pt-2")}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-60 space-y-1">
          <label htmlFor="pesquisa-da-arvore" className="text-sm font-medium text-texto">
            Pesquisar
          </label>
          <Input
            id="pesquisa-da-arvore"
            type="search"
            autoComplete="off"
            placeholder="Código ou nome"
            value={termo}
            onChange={(e) => onTermo(e.target.value)}
          />
        </div>
        <div role="group" aria-label="Situação" className="flex gap-1">
          {SITUACOES.map((s) => (
            <button
              key={s.valor}
              type="button"
              aria-pressed={situacao === s.valor}
              onClick={() => onSituacao(s.valor)}
              className={cn(
                "min-h-11 rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria-tinta sm:min-h-9",
                situacao === s.valor
                  ? "border-primaria-tinta bg-primaria-suave font-medium text-primaria-tinta"
                  : "border-borda bg-superficie text-texto-secundario hover:border-borda-forte",
              )}
            >
              {s.rotulo}
            </button>
          ))}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
