import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { VoltarDoArquivoBotao } from "./voltar-do-arquivo-botao";

export type LinhaArquivada = {
  entry_id: string;
  conta: string;
  /** Linha pequena sob o nome (loja, cliente). */
  detalhe?: string | null;
  valor: number;
  vencimento: string | null;
  arquivada_em: string | null;
  motivo: string | null;
};

/** O instante ISO (UTC) como dia de Brasília: arquivar às 22h não pode aparecer no dia seguinte. */
const diaEmBrasilia = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/** As contas arquivadas de um lado (A pagar ou A receber), da mais recente para a mais antiga, cada uma com o botão de voltar. */
export function ContasArquivadas({
  lado,
  linhas,
  podeVoltar,
  hrefDaLista,
}: {
  lado: "pagar" | "receber";
  linhas: LinhaArquivada[];
  podeVoltar: boolean;
  /** O endereço da lista normal, com a empresa e a aba que a pessoa tinha. */
  hrefDaLista: string;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-texto">Contas arquivadas</h2>
        <Link href={hrefDaLista} className="text-sm font-medium text-texto-marca hover:underline">
          Voltar para as contas
        </Link>
      </div>
      {linhas.length === 0 ? (
        <EmptyState titulo="Nenhuma conta arquivada.">Quando você arquivar uma conta, ela aparece aqui.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Conta</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Vencimento</TableHead>
              <TableHead>Arquivada em</TableHead>
              <TableHead>Motivo</TableHead>
              {podeVoltar && <TableHead>Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => (
              <TableRow key={l.entry_id}>
                <TableCell className="font-medium text-texto">
                  {l.conta}
                  {l.detalhe && <span className="block text-xs font-normal text-texto-secundario">{l.detalhe}</span>}
                </TableCell>
                <TableCell>{reaisBr(l.valor)}</TableCell>
                <TableCell>{l.vencimento ? dataBr(l.vencimento) : "-"}</TableCell>
                <TableCell>{l.arquivada_em ? dataBr(diaEmBrasilia(l.arquivada_em)) : "-"}</TableCell>
                <TableCell>{l.motivo ?? "-"}</TableCell>
                {podeVoltar && (
                  <TableCell>
                    <VoltarDoArquivoBotao lado={lado} entryId={l.entry_id} />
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
