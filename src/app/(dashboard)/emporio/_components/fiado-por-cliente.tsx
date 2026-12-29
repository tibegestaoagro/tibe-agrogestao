"use client";

import { useState } from "react";
import Link from "next/link";
import type { FiadoClienteView } from "@/lib/actions/emporio-caixa";
import { clienteBateComABusca } from "@/lib/emporio/dinheiro-telas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { NomeDoCliente } from "./amarras";
import { noRecorte, valorDoFiadoNoRecorte } from "./recorte";
import { ReceberFiadoForm } from "./receber-fiado-form";
import { ReceberEmLoteForm } from "./receber-em-lote-form";
import type { CaixaDaLoja } from "./caixas-da-loja";
import { PreverForm, type TituloPrevisivel } from "./prever-form";
import { CancelarContaAReceberForm, type TituloCancelavel } from "./cancelar-conta-a-receber-form";

/** O que identifica uma parcela de conta a receber manual de cliente dentro do fiado dele. */
export type ManualDoFiado = { rotulo: string; installments: number };

const DATA_UTC = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const DATA_BR = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * O fiado por cliente, com busca, das duas portas (a página Fiado e a aba Fiado do A receber).
 * Quem chama decide a permissão de receber e o "só PIX"; a busca filtra enquanto se digita.
 */
export function FiadoPorCliente({
  clientes,
  ver,
  hoje,
  padraoId,
  lojas,
  caixas,
  usuarioId,
  soPix,
  podeReceber,
  podeMudarData,
  podeDarDesconto = true,
  manuais = {},
  previsoes = {},
  podePrever = false,
  podeCancelar = false,
  semVazio = false,
}: {
  /** As parcelas de conta a receber manual (por lançamento): o fiado mostra "Parcela 2/3" nelas e as deixa cancelar. */
  manuais?: Record<string, ManualDoFiado>;
  /** AAAA-MM-DD por lançamento, quando houver previsão de liquidação. */
  previsoes?: Record<string, string | null>;
  /** Gestor da loja, Financeiro, Gerente geral e Dono: o servidor confere de novo. */
  podePrever?: boolean;
  podeCancelar?: boolean;
  /** Q412: só a gestão dá desconto; Vendedor e Caixa recebem sem a opção. */
  podeDarDesconto?: boolean;
  clientes: FiadoClienteView[];
  /** O recorte do cartão do A receber (`?ver=`); a página Fiado não tem. */
  ver: "vencido" | "hoje" | "a_vencer" | null;
  /** Hoje em Brasília (AAAA-MM-DD), a régua do recorte. */
  hoje: string;
  /** O cliente padrão, que não vira link. */
  padraoId: string | null;
  lojas: { id: string; name: string }[];
  caixas: CaixaDaLoja[];
  usuarioId: string;
  /** Quem não passa em `vendedor_da_loja` (o Financeiro) recebe só por PIX, na conta. */
  soPix: boolean;
  podeReceber: boolean;
  podeMudarData: boolean;
  /** A tela que mostra as contas avulsas logo abaixo passa true: sem cliente devendo, não diz "ninguém deve nada". */
  semVazio?: boolean;
}) {
  const [busca, setBusca] = useState("");
  // Lote (C14): clientes marcados para receber numa liquidação só.
  const [marcados, setMarcados] = useState<Set<string>>(new Set());

  // Com recorte, a data da linha é o vencimento mais antigo DENTRO do recorte (lançamento sem data fica com a geral).
  const vencimentoDaLinha = (c: FiadoClienteView): string | null => {
    if (!ver) return c.oldest_due_date;
    const datas = c.entries
      .filter((e) => e.open > 0 && e.due_date !== null && noRecorte(ver, hoje, e.due_date))
      .map((e) => (e.due_date as string).slice(0, 10))
      .sort();
    return datas[0] ?? c.oldest_due_date;
  };

  const previsiveisDe = (c: FiadoClienteView): TituloPrevisivel[] =>
    c.entries
      .filter((e) => e.open > 0)
      .map((e) => ({
        entry_id: e.entry_id,
        rotulo: manuais[e.entry_id]?.rotulo ?? (e.due_date ? `Fiado com vencimento em ${DATA_UTC.format(new Date(`${e.due_date.slice(0, 10)}T00:00:00Z`))}` : "Fiado sem vencimento"),
        open: e.open,
        previsao: previsoes[e.entry_id] ?? null,
      }));
  // Só a parcela manual sem nada recebido se cancela (o servidor confere de novo).
  const cancelaveisDe = (c: FiadoClienteView): TituloCancelavel[] =>
    c.entries
      .filter((e) => manuais[e.entry_id] && e.open > 0 && e.paid === 0)
      .map((e) => ({ entry_id: e.entry_id, rotulo: manuais[e.entry_id].rotulo, open: e.open, installments: manuais[e.entry_id].installments }));

  const doRecorte = ver ? clientes.filter((c) => valorDoFiadoNoRecorte(c, ver) > 0) : clientes;
  const fiado = doRecorte.filter((c) => clienteBateComABusca(c, busca));
  const selecionados = fiado.filter((c) => marcados.has(c.customer_id));
  const total = fiado.reduce((s, c) => s + Math.round(valorDoFiadoNoRecorte(c, ver) * 100), 0) / 100;

  if (doRecorte.length === 0) {
    if (semVazio) return null;
    return (
      <EmptyState titulo={ver ? "Nenhum fiado neste recorte" : "Ninguém deve nada no momento"}>
        {ver
          ? "Nenhum cliente tem fiado com essa data. Use Ver tudo para voltar."
          : "As vendas no fiado aparecem aqui, por cliente, até serem recebidas."}
      </EmptyState>
    );
  }

  return (
    <div className="space-y-3">
      {soPix && (
        <p className="text-sm text-texto-secundario">
          O recebimento aqui é por PIX, na conta da loja. O dinheiro em espécie é recebido no caixa da loja.
        </p>
      )}
      <div className="max-w-sm space-y-1">
        <Label htmlFor="busca-fiado">Buscar cliente</Label>
        <Input
          id="busca-fiado"
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          aria-describedby="busca-fiado-ajuda"
          autoComplete="off"
        />
        <p id="busca-fiado-ajuda" className="text-xs text-texto-secundario">
          Nome, CPF ou telefone
        </p>
      </div>

      {fiado.length === 0 ? (
        <EmptyState compacto titulo="Nenhum cliente com essa busca." />
      ) : (
        <>
          <p className="text-sm text-texto">
            {ver ? "Total neste recorte" : "Total em aberto"}: <strong>{reaisBr(total)}</strong> em {fiado.length}{" "}
            {fiado.length === 1 ? "cliente" : "clientes"}.
          </p>
          {podeReceber && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-texto">
                <input
                  type="checkbox"
                  checked={selecionados.length === fiado.length}
                  onChange={(e) => setMarcados(e.target.checked ? new Set(fiado.map((c) => c.customer_id)) : new Set())}
                  className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
                />
                Marcar todos
              </label>
              <ReceberEmLoteForm
                clientes={selecionados.map((c) => ({ id: c.customer_id, nome: c.customer_name, devidoCent: Math.round(c.owed * 100) }))}
                lojas={lojas}
                caixas={soPix ? [] : caixas}
                usuarioId={usuarioId}
                soPix={soPix}
                podeMudarData={podeMudarData}
                aoReceber={() => setMarcados(new Set())}
              />
            </div>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                {podeReceber && (
                  <TableHead className="w-10">
                    <span className="sr-only">Marcar</span>
                  </TableHead>
                )}
                <TableHead>Cliente</TableHead>
                <TableHead>Deve</TableHead>
                <TableHead className="hidden md:table-cell">Venda mais antiga</TableHead>
                <TableHead className="hidden md:table-cell">Vencimento</TableHead>
                <TableHead className="hidden md:table-cell">Vendas</TableHead>
                {podeReceber && <TableHead>Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {fiado.map((c) => {
                const d = vencimentoDaLinha(c);
                const vence = d ? DATA_UTC.format(new Date(d.length === 10 ? `${d}T00:00:00Z` : d)) : null;
                // Q621: abaixo de `md` o vencimento e as previsões aparecem na célula "Deve".
                const previstos = c.entries
                  .filter((e) => e.open > 0 && previsoes[e.entry_id])
                  .map((e) => (
                    <span key={e.entry_id} className="block text-xs text-texto-secundario">
                      Previsto {DATA_UTC.format(new Date(`${previsoes[e.entry_id]}T00:00:00Z`))} ({reaisBr(e.open)})
                    </span>
                  ));
                return (
                  <TableRow key={c.customer_id}>
                    {podeReceber && (
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Marcar ${c.customer_name}`}
                          checked={marcados.has(c.customer_id)}
                          onChange={(e) =>
                            setMarcados((a) => {
                              const n = new Set(a);
                              if (e.target.checked) n.add(c.customer_id);
                              else n.delete(c.customer_id);
                              return n;
                            })
                          }
                          className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
                        />
                      </TableCell>
                    )}
                    <TableCell className="font-medium text-texto">
                      <NomeDoCliente id={c.customer_id} nome={c.customer_name} padraoId={padraoId} />
                      {c.phone && <span className="block text-xs font-normal text-texto-secundario">{c.phone}</span>}
                      {c.entries
                        .filter((e) => e.open > 0 && manuais[e.entry_id])
                        .map((e) => (
                          <span key={e.entry_id} className="block text-xs font-normal text-texto-secundario">
                            {manuais[e.entry_id].rotulo}: {reaisBr(e.open)}
                          </span>
                        ))}
                    </TableCell>
                    <TableCell>
                      <span className="block md:inline">{reaisBr(c.owed)}</span>
                      {c.overdue_amount > 0 && (
                        <Badge variant="red" className="mt-1 md:ml-2 md:mt-0">
                          Vencido {reaisBr(c.overdue_amount)}
                        </Badge>
                      )}
                      {ver === "hoje" && (
                        <Badge variant="amber" className="mt-1 md:ml-2 md:mt-0">
                          Vence hoje {reaisBr(c.due_today_amount)}
                        </Badge>
                      )}
                      {ver === "a_vencer" && (
                        <Badge variant="blue" className="mt-1 md:ml-2 md:mt-0">
                          A vencer {reaisBr(c.upcoming_amount)}
                        </Badge>
                      )}
                      <div className="md:hidden">
                        {vence && <span className="block text-xs text-texto-secundario">vence {vence}</span>}
                        {previstos}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{c.oldest_sale_at ? DATA_BR.format(new Date(c.oldest_sale_at)) : "-"}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      {vence ?? "-"}
                      {previstos}
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">
                      <div className="flex flex-wrap gap-x-3">
                        {c.entries.map((e) =>
                          e.sale_id ? (
                            <Link
                              key={e.entry_id}
                              href={`/emporio/vendas/${e.sale_id}`}
                              className="font-medium text-texto-marca hover:underline"
                            >
                              {reaisBr(e.open)}
                            </Link>
                          ) : (
                            <span key={e.entry_id}>{reaisBr(e.open)}</span>
                          ),
                        )}
                      </div>
                    </TableCell>
                    {podeReceber && (
                      <TableCell>
                        <div className="flex flex-wrap gap-2">
                        <ReceberFiadoForm
                          contatoId={c.customer_id}
                          contatoNome={c.customer_name}
                          devidoCent={Math.round(c.owed * 100)}
                          lojas={lojas}
                          caixas={soPix ? [] : caixas}
                          usuarioId={usuarioId}
                          soPix={soPix}
                          podeMudarData={podeMudarData}
                          podeDarDesconto={podeDarDesconto}
                          titulos={c.entries.filter((e) => e.open > 0).map((e) => ({ entry_id: e.entry_id, open: e.open, due_date: e.due_date }))}
                        />
                        {podePrever && (
                          <PreverForm id={c.customer_id} nome={c.customer_name} hoje={hoje} titulos={previsiveisDe(c)} />
                        )}
                        {podeCancelar && cancelaveisDe(c).length > 0 && (
                          <CancelarContaAReceberForm id={c.customer_id} nome={c.customer_name} titulos={cancelaveisDe(c)} />
                        )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  );
}
