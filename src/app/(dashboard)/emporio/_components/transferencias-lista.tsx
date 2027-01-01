import Link from "next/link";
import type { TransferenciaDaListaView } from "@/lib/actions/emporio-caixa";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { EstornarTransferenciaForm } from "./estornar-transferencia-form";

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});

/**
 * As transferências do período, da mais recente para a mais antiga: de onde para onde, o valor, a tarifa, o
 * comprovante e a situação (a estornada mostra quando e por quê). "Estornar" só aparece onde a pessoa pode: sair
 * de conta é do Dono e do Gerente geral; as outras, do Gestor da loja para cima. O servidor confere de novo.
 */
export function TransferenciasLista({
  transferencias,
  podeEstornarDeConta,
  podeEstornarDeGerencia,
  podeEntreEmpresas = false,
  loja,
}: {
  transferencias: TransferenciaDaListaView[];
  podeEstornarDeConta: boolean;
  podeEstornarDeGerencia: boolean;
  /** Dono e Financeiro: o motivo da transferência entre empresas aponta para a tela dela. */
  podeEntreEmpresas?: boolean;
  /** A loja da URL do Caixa ("todas" inclusive), para o link não trocar a loja de quem volta. */
  loja?: string;
}) {
  if (transferencias.length === 0) {
    return <EmptyState titulo="Nenhuma transferência neste período">As transferências feitas entre as datas escolhidas aparecem aqui.</EmptyState>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Data</TableHead>
          <TableHead>De, para</TableHead>
          <TableHead>Valor</TableHead>
          <TableHead>Tarifa</TableHead>
          <TableHead>Comprovante</TableHead>
          <TableHead>Situação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {transferencias.map((t) => {
          const pode = t.can_reverse && (t.from.bank_account_id ? podeEstornarDeConta : podeEstornarDeGerencia);
          return (
            <TableRow key={t.id}>
              <TableCell>
                {dataBr(t.occurred_on)}
                {t.created_by_name && <span className="block text-xs text-texto-secundario">{t.created_by_name}</span>}
              </TableCell>
              <TableCell className="text-sm">
                {t.from_name}
                <span className="block text-xs text-texto-secundario">para {t.to_name}</span>
                {t.notes && <span className="block text-xs text-texto-secundario">{t.notes}</span>}
              </TableCell>
              <TableCell>{reaisBr(t.amount)}</TableCell>
              <TableCell>{t.fee_amount ? reaisBr(t.fee_amount) : "-"}</TableCell>
              <TableCell className="text-sm">{t.receipt_ref ?? "-"}</TableCell>
              <TableCell>
                {t.reversed ? (
                  <div className="space-y-1">
                    <Badge variant="gray">Estornada</Badge>
                    {t.reversed_at && (
                      <span className="block text-xs text-texto-secundario">em {DATA_HORA.format(new Date(t.reversed_at))}</span>
                    )}
                    {t.reversed_reason && <span className="block text-xs text-texto-secundario">Motivo: {t.reversed_reason}</span>}
                  </div>
                ) : pode ? (
                  <EstornarTransferenciaForm
                    transferenciaId={t.id}
                    descricao={`Transferência de ${reaisBr(t.amount)}, de ${t.from_name} para ${t.to_name}, em ${dataBr(t.occurred_on)}`}
                  />
                ) : t.reverse_blocked_reason ? (
                  <div className="space-y-1">
                    <Badge variant="green">Feita</Badge>
                    <span className="block max-w-xs text-xs text-texto-secundario">{t.reverse_blocked_reason}</span>
                    {podeEntreEmpresas && (
                      <Link href={`/emporio/caixa/entre-empresas${loja ? `?loja=${encodeURIComponent(loja)}` : ""}`} className="block text-xs font-medium text-texto-marca hover:underline">
                        Abrir Entre empresas
                      </Link>
                    )}
                  </div>
                ) : (
                  <Badge variant="green">Feita</Badge>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
