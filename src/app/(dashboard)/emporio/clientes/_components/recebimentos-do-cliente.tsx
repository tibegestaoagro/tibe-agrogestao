"use client";

import { useState } from "react";
import type { RecebimentoView } from "@/lib/actions/emporio-financeiro";
import { apiGet } from "@/lib/client-api";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { VendaLink } from "../../_components/amarras";
import { EstornarBaixaForm, EstornarLiquidacaoForm } from "../../_components/estornar-baixa-form";
import { CHEQUE_SITUACAO_ROTULO } from "../../_components/venda-rotulos";

const FORMA: Record<RecebimentoView["kind"], string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  cartao: "Cartão",
  fiado: "Fiado",
  cheque: "Cheque",
  boleto: "Boleto",
  devolucao: "Devolução em dinheiro",
  estorno: "Estorno de recebimento",
};

type Pagina = { items: RecebimentoView[]; next_before: string | null };

/** A7: o que a baixa teve além do valor. Vazio sem desconto nem juros e multa. */
function complementoDaBaixa(r: RecebimentoView): string {
  const desconto = r.discount_amount ?? 0;
  const encargos = r.charges_amount ?? 0;
  if (encargos > 0) {
    const comDesconto = desconto > 0 ? `, com ${reaisBr(desconto)} de desconto` : "";
    return `sendo ${reaisBr(encargos)} de juros e multa${comDesconto}`;
  }
  return desconto > 0 ? `mais ${reaisBr(desconto)} de desconto` : "";
}

/** A frase do painel de estorno: o que se está estornando. */
function descricaoDaBaixa(r: RecebimentoView): string {
  const complemento = complementoDaBaixa(r);
  const valor = `Recebimento de ${reaisBr(r.amount)}`;
  return complemento ? `${valor}, ${complemento}, em ${dataBr(r.occurred_on)}` : `${valor} em ${dataBr(r.occurred_on)}`;
}

/**
 * Os recebimentos do cliente, do mais recente ao mais antigo (Q347). A página server traz os 20
 * primeiros; "Ver mais" pede a seguinte à rota (`before` é o `next_before` da anterior).
 */
export function RecebimentosDoCliente({
  customerId,
  iniciais,
  proximo,
  podeEstornar = false,
  hoje,
}: {
  customerId: string;
  iniciais: RecebimentoView[];
  proximo: string | null;
  /** Estornar exige `dinheiro` no servidor (e é esse mesmo papel que escolhe a data): a página decide e passa. */
  podeEstornar?: boolean;
  /** "AAAA-MM-DD" de hoje em Brasília. */
  hoje: string;
}) {
  // A lista é derivada da prop: o `router.refresh()` depois de um estorno traz `iniciais` novas, e as páginas
  // que "Ver mais" já pediu (mais antigas, de antes do estorno) são descartadas junto, para não mostrar dado velho.
  const [base, setBase] = useState(iniciais);
  const [mais, setMais] = useState<RecebimentoView[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  if (base !== iniciais) {
    setBase(iniciais);
    setMais([]);
    setCursor(undefined);
  }
  const itens = [...iniciais, ...mais];
  const antes = cursor === undefined ? proximo : cursor;
  const [carregando, setCarregando] = useState(false);
  const [recusa, setRecusa] = useState<string | null>(null);

  async function verMais() {
    if (!antes) return;
    setCarregando(true);
    const res = await apiGet<Pagina>(
      `/api/v1/emporio/customers/${encodeURIComponent(customerId)}/receipts?before=${encodeURIComponent(antes)}`,
    );
    setCarregando(false);
    if (!res.ok) {
      setRecusa(res.message);
      return;
    }
    setRecusa(null);
    setMais((atual) => [...atual, ...res.data.items]);
    setCursor(res.data.next_before);
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">Recebimentos</h2>
      {itens.length === 0 ? (
        <EmptyState titulo="Nenhum recebimento ainda">O que este cliente já pagou aparece aqui.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Venda</TableHead>
              <TableHead>Forma</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Valor</TableHead>
              {podeEstornar && <TableHead>Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {itens.map((r) => (
              <TableRow key={`${r.kind}-${r.id}`}>
                <TableCell>
                  {dataBr(r.occurred_on)}
                  {r.scheduled && (
                    <Badge variant="amber" className="ml-2">
                      Agendado
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  {r.sale_id ? (
                    <VendaLink id={r.sale_id} numero={r.sale_number} />
                  ) : r.kind === "cheque" ? (
                    "Recebimento de fiado"
                  ) : (
                    "-"
                  )}
                </TableCell>
                <TableCell>
                  {FORMA[r.kind]}
                  {r.reversed && (
                    <Badge variant="gray" className="ml-2">
                      Estornado
                    </Badge>
                  )}
                  {r.kind === "estorno" && r.reason && (
                    <span className="block text-xs text-texto-secundario">Motivo: {r.reason}</span>
                  )}
                  {r.kind === "cheque" && r.check_status && (
                    <Badge variant={r.check_status === "compensado" && !r.scheduled ? "green" : "amber"} className="ml-2">
                      {r.check_status === "compensado" && r.scheduled
                        ? `Compensa em ${dataBr(r.occurred_on).slice(0, 5)}`
                        : (CHEQUE_SITUACAO_ROTULO[r.check_status] ?? r.check_status)}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{r.establishment_name ?? "-"}</TableCell>
                <TableCell>
                  {r.scheduled || (r.kind === "cheque" && r.check_status !== "compensado") ? (
                    <span className="text-texto-secundario line-through" title="Não entra no Recebido">
                      {reaisBr(r.amount)}
                    </span>
                  ) : (
                    reaisBr(r.amount)
                  )}
                  {complementoDaBaixa(r) && (
                    <span className="block text-xs text-texto-secundario">{complementoDaBaixa(r)}</span>
                  )}
                </TableCell>
                {podeEstornar && (
                  <TableCell>
                    {r.kind === "fiado" && r.payment_id && (r.reversible ?? 0) > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        <EstornarBaixaForm
                          paymentId={r.payment_id}
                          descricao={descricaoDaBaixa(r)}
                          restante={r.reversible as number}
                          soInteira={r.reversal_must_be_whole}
                          hoje={hoje}
                          podeMudarData
                        />
                        {r.settlement_id && (r.settlement_count ?? 1) > 1 && (
                          <EstornarLiquidacaoForm
                            settlementId={r.settlement_id}
                            quantas={r.settlement_count as number}
                            hoje={hoje}
                            podeMudarData
                          />
                        )}
                      </div>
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
      {itens.some((r) => r.kind === "cheque" && r.check_status !== "compensado") && (
        <p className="text-xs text-texto-secundario">
          Cheque na carteira ou devolvido aparece riscado: só entra no Recebido depois de compensado.
        </p>
      )}
      {recusa && (
        <p role="alert" className="text-sm text-perigo-tinta">
          {recusa}
        </p>
      )}
      {antes && (
        <Button type="button" variant="outline" onClick={verMais} disabled={carregando}>
          {carregando ? "Carregando..." : "Ver mais"}
        </Button>
      )}
    </section>
  );
}
