import Link from "next/link";
import type { PagamentoView } from "@/lib/actions/emporio-despesas";
import { dataBr, hojeEmBrasilia } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NomeDoFornecedor } from "./amarras";
import { EstornarDiretoForm } from "./estornar-direto-form";

const ORIGEM_ROTULO: Record<PagamentoView["origin"], string> = {
  vendeu_pagou: "Vendeu, Pagou",
  despesa_fixa: "Despesa fixa",
  compra: "Compra",
  frete: "Frete de entrega",
  avulsa: "Avulsa",
};

/** "Pago no período" do A pagar: do mais recente ao mais antigo, como o servidor devolve. */
export function PagosLista({
  itens,
  periodo,
  diretos = [],
  podeEstornarDireto = false,
}: {
  itens: PagamentoView[];
  periodo: string;
  /** Os lançamentos (entry_id) que são lançamento direto: levam o selo e o Estornar próprio. */
  diretos?: string[];
  /** Só quem tem o papel dinheiro estorna lançamento direto. */
  podeEstornarDireto?: boolean;
}) {
  const ehDireto = new Set(diretos);
  const hoje = hojeEmBrasilia();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">Pago no período</h2>
      <p className="text-sm text-texto-secundario">{periodo}</p>
      {itens.length === 0 ? (
        <EmptyState titulo="Nada pago neste período">As contas pagas entre as datas escolhidas aparecem aqui.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Conta</TableHead>
              <TableHead>Fornecedor</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead>Saiu de</TableHead>
              <TableHead>Valor</TableHead>
              {podeEstornarDireto && diretos.length > 0 && <TableHead>Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {itens.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  {dataBr(p.paid_on)}
                  {p.paid_on > hoje && (
                    <Badge variant="amber" className="ml-2">
                      Agendado
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="font-medium text-texto">
                  <Link
                    href={`/emporio/financeiro/lancamentos/${p.entry_id}?voltar=${encodeURIComponent("/emporio/financeiro/pagar")}`}
                    className="text-texto-marca hover:underline"
                  >
                    {p.name}
                  </Link>
                  {ehDireto.has(p.entry_id) && (
                    <Badge variant="blue" className="ml-2">
                      Lançamento direto
                    </Badge>
                  )}
                  {p.is_reversal && (
                    <Badge variant="red" className="ml-2">
                      Estorno
                    </Badge>
                  )}
                  {p.reversed && (
                    <Badge variant="gray" className="ml-2">
                      Estornada
                    </Badge>
                  )}
                  {p.is_reversal && p.reason && (
                    <span className="block text-xs font-normal text-texto-secundario">Motivo: {p.reason}</span>
                  )}
                </TableCell>
                <TableCell>
                  <NomeDoFornecedor id={p.supplier_id} nome={p.supplier_name} />
                </TableCell>
                <TableCell>
                  {ORIGEM_ROTULO[p.origin]}
                  {p.establishment_name ? `, ${p.establishment_name}` : ""}
                </TableCell>
                <TableCell>{p.source_label}</TableCell>
                <TableCell>{reaisBr(p.amount)}</TableCell>
                {podeEstornarDireto && diretos.length > 0 && (
                  <TableCell>
                    {ehDireto.has(p.entry_id) && !p.is_reversal && !p.reversed ? (
                      <EstornarDiretoForm id={p.entry_id} descricao={p.name} valor={p.amount} />
                    ) : (
                      "-"
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
