import type { ReactNode } from "react";
import Link from "next/link";
import type { PagamentoView } from "@/lib/actions/emporio-despesas";
import { dataBr, hojeEmBrasilia } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { agruparPorLoja } from "@/lib/emporio/contas-por-loja";
import { NomeDoFornecedor } from "./amarras";
import { EstornarDiretoForm } from "./estornar-direto-form";
import { enderecoComPeriodo } from "./periodo-filtro";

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
  podeEstornar = podeEstornarDireto,
  filtro,
  caminho,
  preservar = {},
  quem = "",
  totalFiltrado,
  comBusca = true,
  titulo = "Pago no período",
  porLoja = false,
}: {
  /** Q525: com "Loja: Todas", as baixas vêm em blocos por loja, com a soma do pago, e o total geral no fim. */
  porLoja?: boolean;
  itens: PagamentoView[];
  periodo: string;
  /** A rota da tela: o formulário de busca é GET para ela. */
  caminho: string;
  /** O que a tela já filtra (empresa, período, ver...): volta como campo escondido, para a busca não perdê-lo. */
  preservar?: Record<string, string | undefined>;
  /** O que foi buscado (vazio = sem filtro). */
  quem?: string;
  /** Soma das linhas filtradas, como o servidor devolve. */
  totalFiltrado: number;
  /** Os lançamentos (entry_id) que são lançamento direto: levam o selo e o Estornar próprio. */
  diretos?: string[];
  /** Só quem tem o papel dinheiro estorna lançamento direto. */
  podeEstornarDireto?: boolean;
  /** Q550: quem tem o papel dinheiro vê o link para estornar cada conta paga; o estorno acontece no lançamento. */
  podeEstornar?: boolean;
  /** O filtro de período, abaixo do título, quando a tela tem outras seções (a ficha do fornecedor). */
  filtro?: ReactNode;
  /** `false` esconde a busca por quem recebeu (a ficha do fornecedor já fixa o fornecedor) e mostra o total sempre. */
  comBusca?: boolean;
  titulo?: string;
}) {
  // A baixa só traz o nome da loja, e é ele que serve de chave do bloco.
  const agrupado = agruparPorLoja(itens, (p) => ({ id: null, nome: p.establishment_name }), (p) => p.amount);
  const secoes: { bloco: (typeof agrupado.blocos)[number] | null; itens: PagamentoView[] }[] = porLoja
    ? agrupado.blocos.map((b) => ({ bloco: b, itens: b.itens }))
    : [{ bloco: null, itens }];
  const colunas = 7 + (podeEstornarDireto && diretos.length > 0 ? 1 : 0);
  const ehDireto = new Set(diretos);
  const hoje = hojeEmBrasilia();
  const enderecoDoLancamento = (id: string) =>
    `/emporio/financeiro/lancamentos/${id}?voltar=${encodeURIComponent("/emporio/financeiro/pagar")}`;
  // Só onde o lançamento de fato oferece o estorno: baixa viva que saiu da gaveta ou da conta (encontro de contas,
  // cheque repassado e baixa sem dinheiro não se estornam ali). O direto que já tem o botão em Ações não repete.
  const rotuloDoEstorno = (p: PagamentoView): string | null => {
    if (!podeEstornar || p.is_reversal || p.reversed || p.offset_number != null) return null;
    if (podeEstornarDireto && ehDireto.has(p.entry_id)) return null;
    if (p.direct) return "Estornar";
    if (p.source_label === "Cheque repassado" || p.source_label === "Sem saída de caixa registrada") return null;
    // A compra paga no ato não se estorna pela baixa, e a linha não a distingue da compra paga depois.
    return p.origin === "compra" ? "Ver e estornar" : "Estornar";
  };
  const porEncontroCent = itens
    .filter((p) => p.offset_number != null)
    .reduce((s, p) => s + Math.round(p.amount * 100), 0);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">{titulo}</h2>
      {filtro}
      <p className="text-sm text-texto-secundario">{periodo}</p>
      {comBusca && (
        <form method="get" action={caminho} className="grid gap-3 sm:max-w-xl sm:grid-cols-[1fr_auto_auto] sm:items-end">
          {Object.entries(preservar).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
          <div className="space-y-1">
            <Label htmlFor="busca-quem-pago">Fornecedor ou pessoa</Label>
            <Input id="busca-quem-pago" type="search" name="quem" defaultValue={quem} placeholder="Nome de quem recebeu" />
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
      )}
      {(quem || !comBusca) && (
        <p className="text-sm font-medium text-texto">
          Total pago no filtro: {reaisBr(totalFiltrado)}
          {porEncontroCent > 0 && ` (${reaisBr(porEncontroCent / 100)} por encontro de contas)`}
        </p>
      )}
      {itens.length === 0 ? (
        quem ? (
          <EmptyState titulo="Nada pago para essa busca">Ninguém com esse nome recebeu neste período. Confira a grafia ou limpe a busca.</EmptyState>
        ) : (
          <EmptyState titulo="Nada pago neste período">As contas pagas entre as datas escolhidas aparecem aqui.</EmptyState>
        )
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Conta</TableHead>
              <TableHead>Fornecedor ou pessoa</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead>Saiu de</TableHead>
              <TableHead>Valor da conta</TableHead>
              <TableHead>Pago</TableHead>
              {podeEstornarDireto && diretos.length > 0 && <TableHead>Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {secoes.flatMap((sec) => [
              ...(sec.bloco
                ? [
                    <TableRow key={`loja-${sec.bloco.chave}`} className="bg-superficie-afundada hover:bg-superficie-afundada">
                      <TableCell colSpan={6} className="font-semibold text-texto">
                        {sec.bloco.nome} · {sec.bloco.itens.length} {sec.bloco.itens.length === 1 ? "pagamento" : "pagamentos"}
                      </TableCell>
                      <TableCell className="font-semibold text-texto">{reaisBr(sec.bloco.subtotal)}</TableCell>
                      {colunas > 7 && <TableCell />}
                    </TableRow>,
                  ]
                : []),
              ...sec.itens.map((p) => {
              const estornar = rotuloDoEstorno(p);
              return (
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
                  <Link href={enderecoDoLancamento(p.entry_id)} className="text-texto-marca hover:underline">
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
                  {p.offset_number != null && (
                    <Badge variant="gray" className="ml-2">
                      Encontro de contas nº {String(p.offset_number).padStart(6, "0")}
                    </Badge>
                  )}
                  {p.is_reversal && p.reason && (
                    <span className="block text-xs font-normal text-texto-secundario">Motivo: {p.reason}</span>
                  )}
                  {estornar && (
                    // O bloco é do span: no computador a célula deixa todo link em linha, colado no nome.
                    <span className="block">
                      <Link
                        href={enderecoDoLancamento(p.entry_id)}
                        aria-label={`${estornar} o pagamento de ${p.name}`}
                        className="inline-flex min-h-11 items-center text-sm font-normal text-texto-marca underline sm:min-h-7"
                      >
                        {estornar}
                      </Link>
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  {p.payee_name ? (
                    <NomeDoFornecedor id={p.supplier_id} nome={p.payee_name} />
                  ) : (
                    <span className="text-texto-secundario">Sem destinatário</span>
                  )}
                </TableCell>
                <TableCell>
                  {ORIGEM_ROTULO[p.origin]}
                  {p.establishment_name ? `, ${p.establishment_name}` : ""}
                </TableCell>
                <TableCell>{p.source_label}</TableCell>
                <TableCell>{reaisBr(p.entry_amount)}</TableCell>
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
              );
              }),
            ])}
            {porLoja && (
              <TableRow>
                <TableCell colSpan={6} className="font-semibold text-texto">
                  Total geral · {itens.length} {itens.length === 1 ? "pagamento" : "pagamentos"}
                </TableCell>
                <TableCell className="font-semibold text-texto">{reaisBr(agrupado.total)}</TableCell>
                {colunas > 7 && <TableCell />}
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
