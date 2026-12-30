import Link from "next/link";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import type { TenantPrismaClient } from "@/lib/prisma";
import { lerAPagarDoFornecedorAction } from "@/lib/actions/emporio-fornecedor-ficha";
import { dataBr, hojeEmBrasilia } from "@/lib/emporio/datas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** "A pagar" da ficha: tudo o que está em aberto com este fornecedor, sem filtro de período. */
export async function APagarDoFornecedor({
  db,
  user,
  fornecedorId,
  nome,
}: {
  db: TenantPrismaClient;
  user: Ator;
  fornecedorId: string;
  /** Vai no "Ver no A pagar" como a busca "Fornecedor ou pessoa". */
  nome: string;
}) {
  const res = await lerAPagarDoFornecedorAction(db, user, fornecedorId);
  const hoje = hojeEmBrasilia();
  const { lojas, loja } = await lerLojaDoTopo(db, user);
  // C16: o nome da loja é único no tenant, e é o que a conta traz.
  const nomeDaLoja = lojas.find((l) => l.id === loja)?.name;
  const temContaForaDaLoja = res.ok && !!nomeDaLoja && res.data.contas.some((c) => c.establishment_name !== nomeDaLoja);

  return (
    <section className="space-y-3" aria-label="A pagar">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-texto">A pagar</h2>
        {res.ok && res.data.contas.length > 0 && (
          <p className="text-sm text-texto-secundario">
            Total em aberto: <span className="font-semibold text-texto">{reaisBr(res.data.total)}</span>
          </p>
        )}
      </div>
      {!res.ok ? (
        <EmptyState titulo="Não foi possível ler as contas a pagar">{res.message}</EmptyState>
      ) : res.data.contas.length === 0 ? (
        <EmptyState titulo="Nada a pagar">As contas em aberto deste fornecedor aparecem aqui.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Conta</TableHead>
              <TableHead>Vence</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Saldo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {res.data.contas.map((c) => (
              <TableRow key={c.entry_id}>
                <TableCell className="font-medium text-texto">{c.conta}</TableCell>
                <TableCell>
                  {c.due_date ? dataBr(c.due_date) : "-"}
                  {c.due_date !== null && c.due_date < hoje && (
                    <Badge variant="red" className="ml-2">
                      Vencida
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{c.establishment_name ?? "-"}</TableCell>
                <TableCell>{reaisBr(c.open_amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {temContaForaDaLoja && (
        <p className="text-sm text-texto-secundario">
          {`Este total soma todas as lojas. O A pagar mostra só a loja escolhida no topo (${nomeDaLoja}). Para ver tudo lá, escolha todas as lojas no topo.`}
        </p>
      )}
      <Link href={`/emporio/financeiro/pagar?${new URLSearchParams({ quem: nome }).toString()}`} className="inline-flex min-h-11 items-center text-sm text-texto-marca hover:underline sm:min-h-9">
        Ver no A pagar
      </Link>
    </section>
  );
}
