import type { BaixaDeEncontroView, RecebimentoView } from "@/lib/actions/emporio-financeiro";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NomeDoCliente, VendaLink } from "./amarras";
import { EstornarDiretoForm } from "./estornar-direto-form";

export const FORMA_DO_RECEBIMENTO: Record<RecebimentoView["kind"], string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  cartao: "Cartão",
  fiado: "Fiado",
  cheque: "Cheque",
  boleto: "Boleto",
  devolucao: "Devolução em dinheiro",
  estorno: "Estorno de recebimento",
};

/** "Recebido no período" do A receber: do mais recente ao mais antigo, como o servidor devolve. */
export function RecebidosLista({
  itens,
  padraoId,
  periodo,
  podeEstornarDireto = false,
  encontros = [],
}: {
  itens: RecebimentoView[];
  /** As baixas de encontro de contas do período: dizem o número do encontro e ficam fora dos totais (não são dinheiro). */
  encontros?: BaixaDeEncontroView[];
  padraoId: string | null;
  periodo: string;
  /** Só quem tem o papel dinheiro estorna lançamento direto. */
  podeEstornarDireto?: boolean;
}) {
  const comAcoes = podeEstornarDireto && itens.some((r) => r.direct);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">Recebido no período</h2>
      <p className="text-sm text-texto-secundario">{periodo}</p>
      {itens.length === 0 ? (
        <EmptyState titulo="Nada recebido neste período">
          Fiado recebido, lançamentos diretos, cheques compensados, boletos pagos e parcelas de cartão que caíram aparecem aqui.
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Venda</TableHead>
              <TableHead>Forma</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Valor</TableHead>
              {comAcoes && <TableHead>Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {itens.map((r) => (
              <TableRow key={`${r.kind}-${r.id}`}>
                <TableCell>{dataBr(r.occurred_on)}</TableCell>
                <TableCell>
                  {r.direct && !r.customer_id ? (
                    (r.customer_name ?? "-")
                  ) : (
                    <NomeDoCliente id={r.customer_id} nome={r.customer_name} padraoId={padraoId} />
                  )}
                </TableCell>
                <TableCell>{r.sale_id ? <VendaLink id={r.sale_id} numero={r.sale_number} /> : "-"}</TableCell>
                <TableCell>
                  {r.direct ? <Badge variant="blue">Lançamento direto</Badge> : FORMA_DO_RECEBIMENTO[r.kind]}
                </TableCell>
                <TableCell>{r.establishment_name ?? "-"}</TableCell>
                <TableCell>{reaisBr(r.amount)}</TableCell>
                {comAcoes && (
                  <TableCell>
                    {r.direct && r.entry_id ? (
                      <EstornarDiretoForm id={r.entry_id} descricao={r.customer_name ?? "Lançamento direto"} valor={r.amount} />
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
      {encontros.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-base font-semibold text-texto">Baixas por encontro de contas</h3>
          <p className="text-sm text-texto-secundario">Não são dinheiro recebido: abateram o título contra o que a empresa deve, e ficam fora dos totais.</p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Loja</TableHead>
                <TableHead>Valor</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {encontros.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>{dataBr(b.occurred_on)}</TableCell>
                  <TableCell>
                    <NomeDoCliente id={b.customer_id} nome={b.customer_name} padraoId={padraoId} />
                  </TableCell>
                  <TableCell>
                    {b.source_label}
                    {b.is_reversal && (
                      <Badge variant="red" className="ml-2">
                        Estorno
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{b.establishment_name ?? "-"}</TableCell>
                  <TableCell>{reaisBr(b.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
