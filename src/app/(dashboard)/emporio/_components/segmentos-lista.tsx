"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAviso } from "@/components/ui/toast";
import type { SegmentView } from "@/lib/actions/emporio-segmentos";
import { apiPatch } from "@/lib/client-api";
import { SegmentoForm } from "./segmento-form";

export function SegmentosLista({ segmentos }: { segmentos: SegmentView[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Segmento</TableHead>
          <TableHead>Produtos</TableHead>
          <TableHead>Ações</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {segmentos.map((s) => (
          <Linha key={s.id} segmento={s} />
        ))}
      </TableBody>
    </Table>
  );
}

function Linha({ segmento }: { segmento: SegmentView }) {
  const router = useRouter();
  const aviso = useAviso();
  const [pending, setPending] = useState(false);

  async function arquivar(archived: boolean) {
    setPending(true);
    const res = await apiPatch(`/api/v1/emporio/segments/${segmento.id}`, { archived }).catch(() => ({
      ok: false as const,
      message: "Sem conexão. Tente de novo.",
    }));
    setPending(false);
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso(archived ? "Segmento arquivado." : "Segmento reativado.");
    router.refresh();
  }

  return (
    <TableRow>
      <TableCell className="font-medium text-texto">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-words">{segmento.name}</span>
          {segmento.archived && <Badge variant="gray" className="border border-borda">Arquivado</Badge>}
        </div>
      </TableCell>
      <TableCell>
        <Link
          href={`/emporio/produtos?segmento=${segmento.id}`}
          aria-label={`Ver os produtos de ${segmento.name}: ${segmento.product_count}`}
          className="inline-flex min-h-11 min-w-11 items-center font-medium text-primaria-tinta underline sm:min-h-0 sm:min-w-0"
        >
          {segmento.product_count}
        </Link>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-2">
          <SegmentoForm
            segmento={segmento}
            trigger={
              <Button variant="outline" size="sm" aria-label={`Renomear ${segmento.name}`}>
                Renomear
              </Button>
            }
          />
          {segmento.archived ? (
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              aria-label={`Reativar ${segmento.name}`}
              onClick={() => arquivar(false)}
            >
              {pending ? "..." : "Reativar"}
            </Button>
          ) : (
            <ConfirmDialog
              gatilho={
                <Button variant="outline" size="sm" disabled={pending} aria-label={`Arquivar ${segmento.name}`}>
                  Arquivar
                </Button>
              }
              titulo="Arquivar o segmento?"
              descricao="Ele some das escolhas e continua nos produtos que já o têm. Dá para reativar depois."
              rotuloConfirmar="Arquivar"
              destrutivo={false}
              aoConfirmar={() => arquivar(true)}
            />
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
