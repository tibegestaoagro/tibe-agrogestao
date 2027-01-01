"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAviso } from "@/components/ui/toast";
import type { CategoriaView } from "@/lib/actions/emporio-categorias";
import { apiPatch } from "@/lib/client-api";
import { CategoriaForm } from "./categoria-form";

export function CategoriasLista({ categorias }: { categorias: CategoriaView[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Categoria</TableHead>
          <TableHead>Produtos</TableHead>
          <TableHead>Ações</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {categorias.map((c) => (
          <Linha key={c.id} categoria={c} />
        ))}
      </TableBody>
    </Table>
  );
}

function Linha({ categoria }: { categoria: CategoriaView }) {
  const router = useRouter();
  const aviso = useAviso();
  const [pending, setPending] = useState(false);
  const n = categoria.products_count;

  async function arquivar(archived: boolean) {
    setPending(true);
    const res = await apiPatch(`/api/v1/emporio/product-categories/${categoria.id}`, { archived }).catch(() => ({
      ok: false as const,
      message: "Sem conexão. Tente de novo.",
    }));
    setPending(false);
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso(archived ? "Categoria arquivada." : "Categoria reativada.");
    router.refresh();
  }

  return (
    <TableRow>
      <TableCell className="font-medium text-texto">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-words">{categoria.name}</span>
          {categoria.archived && <Badge variant="gray">Arquivada</Badge>}
        </div>
      </TableCell>
      <TableCell>{n === 1 ? "1 produto" : `${n} produtos`}</TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-2">
          <CategoriaForm
            categoria={categoria}
            trigger={
              <Button variant="outline" size="sm" aria-label={`Renomear ${categoria.name}`}>
                Renomear
              </Button>
            }
          />
          {categoria.archived ? (
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              aria-label={`Reativar ${categoria.name}`}
              onClick={() => arquivar(false)}
            >
              {pending ? "..." : "Reativar"}
            </Button>
          ) : (
            // Q700: a categoria de máquinas é renomeada, mas não arquivada.
            !categoria.system && (
              <ConfirmDialog
                gatilho={
                  <Button variant="outline" size="sm" disabled={pending} aria-label={`Arquivar ${categoria.name}`}>
                    Arquivar
                  </Button>
                }
                titulo={`Arquivar ${categoria.name}?`}
                descricao={
                  n === 0
                    ? "Ela some das escolhas. Nenhum produto a usa."
                    : n === 1
                      ? "Ela some das escolhas. O produto que a usa continua com ela."
                      : `Ela some das escolhas. Os ${n} produtos que a usam continuam com ela.`
                }
                rotuloConfirmar="Arquivar"
                destrutivo={false}
                aoConfirmar={() => arquivar(true)}
              />
            )
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
