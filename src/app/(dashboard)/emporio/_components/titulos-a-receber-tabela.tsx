"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";

export type ColunaDaTabela<L, C extends string = string> = {
  chave: C;
  rotulo: string;
  /** Com `true`, o cabeçalho vira botão que ordena (crescente e decrescente). */
  ordenavel?: boolean;
  /** Classe da coluna (alinhamento, e `hidden md:table-cell` para sumir no celular). */
  className?: string;
  render: (linha: L) => ReactNode;
};

export type OrdemDaTabela<C extends string = string> = { coluna: C; sentido: "asc" | "desc" };

/**
 * A tabela de títulos, sem regra de negócio: recebe as linhas já montadas e ordenadas, as colunas, a seleção e o rodapé.
 * Serve ao "A receber por título" e, na 4c-2, ao "A pagar por título". `selecionados` nulo tira a caixa de marcar.
 */
export function TitulosTabela<L extends { entry_id: string }, C extends string = string>({
  linhas,
  colunas,
  ordem,
  aoOrdenar,
  selecionados = null,
  aoMarcar,
  aoMarcarTodos,
  rotuloDaLinha,
  rodape,
}: {
  linhas: L[];
  colunas: ColunaDaTabela<L, C>[];
  ordem?: OrdemDaTabela<C>;
  aoOrdenar?: (coluna: C) => void;
  selecionados?: Set<string> | null;
  aoMarcar?: (entryId: string, marcado: boolean) => void;
  aoMarcarTodos?: (marcado: boolean) => void;
  /** O nome acessível da caixa de marcar de cada linha ("Marcar venda nº 12 de Ana"). */
  rotuloDaLinha: (linha: L) => string;
  rodape?: ReactNode;
}) {
  const todos = selecionados !== null && linhas.length > 0 && linhas.every((l) => selecionados.has(l.entry_id));
  return (
    <div className="space-y-2">
      <Table>
        <TableHeader>
          <TableRow>
            {selecionados !== null && (
              <TableHead className="w-10">
                <input
                  type="checkbox"
                  aria-label="Marcar todos os títulos da lista"
                  checked={todos}
                  onChange={(e) => aoMarcarTodos?.(e.target.checked)}
                  className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
                />
              </TableHead>
            )}
            {colunas.map((c) => {
              const ativa = ordem?.coluna === c.chave;
              return (
                <TableHead
                  key={c.chave}
                  className={c.className}
                  aria-sort={ativa ? (ordem?.sentido === "asc" ? "ascending" : "descending") : undefined}
                >
                  {c.ordenavel && aoOrdenar ? (
                    <button
                      type="button"
                      onClick={() => aoOrdenar(c.chave)}
                      className={cn(
                        "inline-flex items-center gap-1 whitespace-nowrap font-medium hover:text-texto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria",
                        ativa && "text-texto",
                      )}
                    >
                      {c.rotulo}
                      <span aria-hidden="true">{ativa ? (ordem?.sentido === "asc" ? "▲" : "▼") : ""}</span>
                    </button>
                  ) : (
                    c.rotulo
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((l) => (
            <TableRow key={l.entry_id}>
              {selecionados !== null && (
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={rotuloDaLinha(l)}
                    checked={selecionados.has(l.entry_id)}
                    onChange={(e) => aoMarcar?.(l.entry_id, e.target.checked)}
                    className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
                  />
                </TableCell>
              )}
              {colunas.map((c) => (
                <TableCell key={c.chave} className={c.className}>
                  {c.render(l)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rodape}
    </div>
  );
}
