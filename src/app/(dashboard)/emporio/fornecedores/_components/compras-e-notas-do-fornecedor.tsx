import Link from "next/link";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import type { TenantPrismaClient } from "@/lib/prisma";
import {
  listarComprasENotasDoFornecedorAction,
  type LinhaDoHistoricoDoFornecedor,
} from "@/lib/actions/emporio-fornecedor-ficha";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { destinoFixoDoDocumento } from "../../compras/notas/_components/nota-lancamento";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const SITUACAO: Record<LinhaDoHistoricoDoFornecedor["situacao"], { rotulo: string; variante: "amber" | "green" | "gray" | "blue" }> = {
  pendente: { rotulo: "Pendente", variante: "amber" },
  recebida: { rotulo: "Recebida", variante: "green" },
  cancelada: { rotulo: "Cancelada", variante: "gray" },
  despesa: { rotulo: "Uso e consumo ou despesa", variante: "blue" },
  falta_lancar: { rotulo: "Falta lançar", variante: "amber" },
};

/** "Últimas compras e notas" da ficha: as compras e as notas que não viraram compra, da mais recente à mais antiga. */
export async function ComprasENotasDoFornecedor({
  db,
  user,
  fornecedorId,
}: {
  db: TenantPrismaClient;
  user: Ator;
  fornecedorId: string;
}) {
  const res = await listarComprasENotasDoFornecedorAction(db, user, fornecedorId);

  return (
    <section className="space-y-3" aria-label="Últimas compras e notas">
      <h2 className="text-lg font-semibold text-texto">Últimas compras e notas</h2>
      {!res.ok ? (
        <EmptyState titulo="Não foi possível ler as compras e notas">{res.message}</EmptyState>
      ) : res.data.length === 0 ? (
        <EmptyState titulo="Nenhuma compra ou nota ainda">As compras e notas deste fornecedor aparecem aqui.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Nota</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Itens</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Situação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {res.data.map((l) => {
              const s = SITUACAO[l.situacao];
              return (
                <TableRow key={l.id}>
                  <TableCell>{dataBr(l.date)}</TableCell>
                  <TableCell>
                    {!l.nota ? (
                      "-"
                    ) : l.abre_a_nota ? (
                      <Link href={`/emporio/compras/notas/${l.nota.id}`} className="font-medium text-texto-marca hover:underline">
                        {l.nota.nome}
                      </Link>
                    ) : (
                      l.nota.nome
                    )}
                  </TableCell>
                  <TableCell className="font-medium text-texto">{l.establishment_name ?? "-"}</TableCell>
                  <TableCell className="max-w-xs text-sm">
                    {l.itens.join("; ")}
                    {l.mais_itens > 0 && <span className="text-texto-secundario"> e mais {l.mais_itens}</span>}
                  </TableCell>
                  <TableCell>{reaisBr(l.total)}</TableCell>
                  <TableCell>
                    <Badge variant={s.variante}>
                      {(l.situacao === "despesa" && l.nota && destinoFixoDoDocumento(l.nota.tipo)) || s.rotulo}
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
