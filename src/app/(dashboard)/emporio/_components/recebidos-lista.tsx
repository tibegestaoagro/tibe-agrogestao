import type { BaixaDeEncontroView, RecebimentoView } from "@/lib/actions/emporio-financeiro";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NomeDoCliente, VendaLink } from "./amarras";
import { EstornarDiretoForm } from "./estornar-direto-form";
import { enderecoComPeriodo } from "./periodo-filtro";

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
  caminho,
  preservar = {},
  quem = "",
  totalFiltrado,
}: {
  itens: RecebimentoView[];
  /** A rota da tela: o formulário de busca é GET para ela. */
  caminho: string;
  /** O que a tela já filtra (empresa, período, ver...): volta como campo escondido, para a busca não perdê-lo. */
  preservar?: Record<string, string | undefined>;
  /** O que foi buscado (vazio = sem filtro). */
  quem?: string;
  /** Soma das linhas filtradas, como o servidor devolve. */
  totalFiltrado: number;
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
      <form method="get" action={caminho} className="grid gap-3 sm:max-w-xl sm:grid-cols-[1fr_auto_auto] sm:items-end">
        {Object.entries(preservar).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
        <div className="space-y-1">
          <Label htmlFor="busca-quem-recebido">Cliente ou pessoa</Label>
          <Input id="busca-quem-recebido" type="search" name="quem" defaultValue={quem} placeholder="Nome de quem pagou" />
        </div>
        <Button type="submit" variant="outline">
          Buscar
        </Button>
        {quem && (
          <Link
            href={enderecoComPeriodo(caminho, preservar, "", "")}
            className="inline-flex min-h-11 items-center text-sm text-texto-marca hover:underline sm:min-h-9"
          >
            Limpar
          </Link>
        )}
      </form>
      {quem && <p className="text-sm font-medium text-texto">Total recebido no filtro: {reaisBr(totalFiltrado)}</p>}
      {itens.length === 0 ? (
        quem ? (
          <EmptyState titulo="Nada recebido para essa busca">Ninguém com esse nome pagou neste período. Confira a grafia ou limpe a busca.</EmptyState>
        ) : (
          <EmptyState titulo="Nada recebido neste período">
            Fiado recebido, lançamentos diretos, cheques compensados, boletos pagos e parcelas de cartão que caíram aparecem aqui.
          </EmptyState>
        )
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Cliente ou pessoa</TableHead>
              <TableHead>Venda</TableHead>
              <TableHead>Forma</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Valor da conta</TableHead>
              <TableHead>Recebido</TableHead>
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
                <TableCell>{reaisBr(r.entry_amount)}</TableCell>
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
