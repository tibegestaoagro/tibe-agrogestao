"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { apiGet } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import type { LancamentoDoCentroView } from "@/lib/actions/emporio-centros-de-custo";

type Pagina = { items: LancamentoDoCentroView[]; next_cursor: string | null };

const STATUS: Record<string, { rotulo: string; variant: "gray" | "amber" | "green" }> = {
  pending: { rotulo: "Pendente", variant: "amber" },
  paid: { rotulo: "Pago", variant: "green" },
  cancelled: { rotulo: "Cancelado", variant: "gray" },
};

const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/**
 * Os lançamentos de um subcentro, cancelados inclusive, do mais novo para o mais
 * antigo, 50 por vez. Cada linha abre o lançamento na mesma aba, com `voltar`
 * apontando para esta tela (INV-CC-05).
 */
export function LancamentosDoCentro({
  centroId,
  inicial,
  lojas,
}: {
  centroId: string;
  inicial: Pagina;
  lojas: Record<string, string>;
}) {
  const [itens, setItens] = useState(inicial.items);
  const [cursor, setCursor] = useState(inicial.next_cursor);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const voltar = encodeURIComponent(`/emporio/centros-de-custo/${centroId}`);

  async function carregarMais() {
    if (!cursor) return;
    setCarregando(true);
    setErro(null);
    try {
      const res = await apiGet<Pagina>(`/api/v1/emporio/cost-centers/${centroId}/entries?cursor=${encodeURIComponent(cursor)}`);
      if (!res.ok) {
        setErro(res.message);
        return;
      }
      setItens((a) => [...a, ...res.data.items]);
      setCursor(res.data.next_cursor);
    } catch {
      setErro("Não foi possível carregar agora. Confira a conexão.");
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Lançamento</TableHead>
            <TableHead>Vence</TableHead>
            <TableHead>Valor</TableHead>
            <TableHead>Situação</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {itens.map((l) => {
            const s = STATUS[l.status] ?? { rotulo: l.status, variant: "gray" as const };
            return (
              <TableRow key={l.id}>
                <TableCell className="font-medium text-texto">
                  <Link
                    href={`/emporio/financeiro/lancamentos/${l.id}?voltar=${voltar}`}
                    className="text-primaria-tinta hover:underline"
                  >
                    {l.description ?? l.category ?? (l.entry_type === "expense" ? "Despesa" : "Receita")}
                  </Link>
                  <span className="block text-xs font-normal text-texto-secundario">
                    {/* C37: com descrição no título, a categoria desce para cá. */}
                    {l.description && l.category ? `${l.category}, ` : ""}
                    {l.entry_type === "expense" ? "Despesa" : "Receita"}
                    {l.establishment_id && lojas[l.establishment_id] ? `, ${lojas[l.establishment_id]}` : ""}
                  </span>
                </TableCell>
                <TableCell>{l.due_date ? dataBr(l.due_date) : "-"}</TableCell>
                <TableCell>{reaisBr(l.amount)}</TableCell>
                <TableCell>
                  <Badge variant={s.variant}>{s.rotulo}</Badge>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {erro && (
        <p role="alert" className="rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
          {erro}
        </p>
      )}
      {cursor && (
        <Button type="button" variant="outline" className="w-full" onClick={() => void carregarMais()} disabled={carregando}>
          {carregando ? "Carregando..." : "Carregar mais"}
        </Button>
      )}
    </div>
  );
}
