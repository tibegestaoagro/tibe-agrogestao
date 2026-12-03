import type { EncontroView } from "@/lib/actions/emporio-encontro";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EstornarEncontroForm } from "./estornar-encontro-form";

const numero6 = (n: number) => String(n).padStart(6, "0");

/** Os encontros de contas já feitos: número, data, contraparte, valor e situação, com o estorno do encontro inteiro. */
export function EncontrosLista({ encontros }: { encontros: EncontroView[] }) {
  if (encontros.length === 0) {
    return (
      <EmptyState titulo="Nenhum encontro de contas feito">
        Quando o primeiro encontro for confirmado, ele aparece aqui com o número, e dá para estornar o encontro inteiro.
      </EmptyState>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Nº</TableHead>
          <TableHead>Data</TableHead>
          <TableHead>Contraparte</TableHead>
          <TableHead>Valor</TableHead>
          <TableHead>Situação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {encontros.map((e) => (
          <TableRow key={e.id}>
            <TableCell className="font-medium text-texto">{numero6(e.number)}</TableCell>
            <TableCell>{dataBr(e.occurred_on)}</TableCell>
            <TableCell className="text-sm">
              {e.counterparty_label}
              <span className="block text-xs text-texto-secundario">{e.company.name}</span>
              {e.notes && <span className="block text-xs text-texto-secundario">Referência: {e.notes}</span>}
            </TableCell>
            <TableCell>{reaisBr(e.amount)}</TableCell>
            <TableCell>
              {e.reversed ? (
                <div className="space-y-1">
                  <Badge variant="gray">Estornado</Badge>
                  {e.reversal_reason && <span className="block text-xs text-texto-secundario">Motivo: {e.reversal_reason}</span>}
                </div>
              ) : (
                <div className="space-y-1">
                  <Badge variant="green">Vigente</Badge>
                  <div>
                    <EstornarEncontroForm
                      encontroId={e.id}
                      descricao={`Encontro de contas nº ${numero6(e.number)} de ${reaisBr(e.amount)}, ${e.counterparty_label}, em ${dataBr(e.occurred_on)}`}
                    />
                  </div>
                </div>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
