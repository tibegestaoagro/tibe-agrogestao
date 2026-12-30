import Link from "next/link";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { listarVendasAction, lerResumoDasVendasAction } from "@/lib/actions/emporio-vendas";
import { periodoDeDatasEmSaoPaulo } from "@/lib/dia-calendario";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { periodoDaUrl } from "@/lib/emporio/periodo";
import { ORIGENS_DA_VENDA, ROTULO_DA_ORIGEM, type OrigemDaVenda } from "@/lib/emporio/frete";
import { formatarNumero } from "@/lib/emporio/numeracao";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { NomeDoCliente } from "../_components/amarras";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { idDoClientePadrao } from "../_components/cliente-padrao";
import { Paginacao } from "../_components/paginacao";
import { lerPaginacaoDaUrl } from "../_components/paginacao-opcoes";
import { PeriodoFiltro } from "../_components/periodo-filtro";
import { VendasFiltro } from "../_components/vendas-filtro";

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});

export default async function VendasPage({
  searchParams,
}: {
  searchParams: Promise<{
    loja?: string;
    situacao?: string;
    origin?: string;
    de?: string;
    ate?: string;
    pagina?: string;
    por_pagina?: string;
    ordem?: string;
  }>;
}) {
  const user = await requireFeaturePage("emporio");
  const params = await searchParams;
  const { situacao = "", origin = "" } = params;
  const { pagina, porPagina, ordem } = lerPaginacaoDaUrl(params);
  const filtroOrigem = (ORIGENS_DA_VENDA as readonly string[]).includes(origin) ? (origin as OrigemDaVenda) : undefined;
  const filtroSituacao: "concluida" | "cancelada" | undefined = situacao === "concluida" || situacao === "cancelada" ? situacao : undefined;

  // Sem `de` nem `ate`, não há período: a lista traz as vendas de qualquer data.
  const periodo = params.de || params.ate ? periodoDaUrl({ de: params.de, ate: params.ate }, hojeEmBrasilia()) : null;
  const instantes = periodoDeDatasEmSaoPaulo(periodo?.de, periodo?.ate);

  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  const podeVender = pode(papel, "vendedor_da_loja");
  const veClientes = veAPagina(papel, "/emporio/clientes");
  const padraoId = await idDoClientePadrao(db);
  const { loja } = await lerLojaDoTopo(db, user, params.loja);
  const filtro = { establishment_id: loja || undefined, status: filtroSituacao, origin: filtroOrigem, de: instantes.since, ate: instantes.until };
  const [vendasRes, resumoRes] = await Promise.all([
    listarVendasAction(db, user, { ...filtro, page: pagina, per_page: porPagina, order: ordem }),
    periodo && filtroSituacao !== "cancelada" ? lerResumoDasVendasAction(db, user, filtro) : null,
  ]);
  const resumo = resumoRes?.ok ? resumoRes.data : null;
  const vendas = vendasRes.ok ? vendasRes.data.linhas : [];

  function hrefDe(n: number): string {
    const p = new URLSearchParams();
    if (params.loja) p.set("loja", params.loja);
    if (periodo) {
      p.set("de", periodo.de);
      p.set("ate", periodo.ate);
    }
    if (filtroSituacao) p.set("situacao", filtroSituacao);
    if (filtroOrigem) p.set("origin", filtroOrigem);
    if (porPagina !== 20) p.set("por_pagina", String(porPagina));
    if (ordem !== "desc") p.set("ordem", ordem);
    if (n > 1) p.set("pagina", String(n));
    const texto = p.toString();
    return texto ? `/emporio/vendas?${texto}` : "/emporio/vendas";
  }

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Vendas"
        ajuda="As vendas do balcão, com cancelamento, devolução e troca."
        acoes={
          podeVender && (
            <Button asChild>
              <Link href="/emporio/vender">Vender</Link>
            </Button>
          )
        }
      />

      <PeriodoFiltro
        caminho="/emporio/vendas"
        de={periodo?.de ?? ""}
        ate={periodo?.ate ?? ""}
        rotuloVazio="Todas"
        extras={{
          loja: params.loja,
          situacao: filtroSituacao,
          origin: filtroOrigem,
          por_pagina: porPagina !== 20 ? String(porPagina) : undefined,
          ordem: ordem !== "desc" ? ordem : undefined,
        }}
      />
      <VendasFiltro
        loja={params.loja ?? ""}
        de={periodo?.de ?? ""}
        ate={periodo?.ate ?? ""}
        situacao={filtroSituacao ?? ""}
        origem={filtroOrigem ?? ""}
        porPagina={porPagina}
        ordem={ordem}
      />

      {papel.papel === "caixa" && <p className="text-sm text-texto-secundario">O Caixa vê só as vendas de hoje.</p>}

      {resumo && (
        <p className="text-sm text-texto-secundario">
          {resumo.quantidade === 1 ? "1 venda concluída" : `${resumo.quantidade} vendas concluídas`} no período, somando{" "}
          <span className="font-semibold text-texto">{reaisBr(resumo.total)}</span>
          {resumo.total_cobrado !== resumo.total && ` (${reaisBr(resumo.total_cobrado)} com frete e crédito do franqueado)`}.
        </p>
      )}

      {!vendasRes.ok ? (
        <p className="rounded-lg bg-superficie-afundada px-4 py-3 text-sm text-texto-secundario">{vendasRes.message}</p>
      ) : vendas.length === 0 ? (
        <EmptyState titulo={periodo ? "Nenhuma venda no período" : "Nenhuma venda encontrada"}>
          {periodo
            ? "Toque em Todas, no período, para voltar a ver as vendas de qualquer data."
            : filtroSituacao || filtroOrigem || loja
              ? "Mude o filtro para ver outras."
              : "As vendas feitas no balcão aparecem aqui."}
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Vendedor</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead>
                <span className="sr-only">Abrir</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {vendas.map((v) => {
              const provisorio = v.items.some((i) => i.cost_provisional);
              return (
                <TableRow key={v.id}>
                  <TableCell>
                    <Link href={`/emporio/vendas/${v.id}`} className="font-medium text-texto-marca hover:underline">
                      {formatarNumero(v.number)}
                    </Link>
                  </TableCell>
                  <TableCell>{DATA_HORA.format(new Date(v.sold_at))}</TableCell>
                  <TableCell className="font-medium text-texto">{v.establishment_name}</TableCell>
                  <TableCell>
                    <NomeDoCliente id={veClientes ? v.customer_id : null} nome={v.customer_name} padraoId={padraoId} />
                  </TableCell>
                  <TableCell>
                    {v.seller_name ?? "-"}
                    {!v.seller_name && v.sold_by_name && (
                      <span className="block text-xs text-texto-secundario">Registrada por {v.sold_by_name}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {reaisBr(v.net_amount)}
                    {(v.freight_amount > 0 || (v.franchisee_credit_charged && v.franchisee_credit > 0)) && (
                      <span className="block text-xs text-texto-secundario">
                        {[
                          v.freight_amount > 0 ? `Frete ${reaisBr(v.freight_amount)}` : null,
                          v.franchisee_credit_charged && v.franchisee_credit > 0
                            ? `Crédito do franqueado ${reaisBr(v.franchisee_credit)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                        , total {reaisBr(v.total_amount)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={v.status === "concluida" ? "green" : "gray"}>
                        {v.status === "concluida" ? "Concluída" : "Cancelada"}
                      </Badge>
                      {v.status === "concluida" && v.open_amount > 0 && (
                        <Badge variant="amber">Fiado em aberto {reaisBr(v.open_amount)}</Badge>
                      )}
                      {v.returns.length > 0 && <Badge variant="blue">Com devolução</Badge>}
                      {v.for_delivery && <Badge variant="default">Entrega</Badge>}
                      {v.origin === "ecommerce" && <Badge variant="blue">{ROTULO_DA_ORIGEM.ecommerce}</Badge>}
                      {provisorio && <Badge variant="amber">Custo provisório</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/emporio/vendas/${v.id}`}>Ver</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {vendasRes.ok && vendas.length > 0 && (
        <Paginacao page={vendasRes.data.page} perPage={vendasRes.data.per_page} total={vendasRes.data.total} hrefDe={hrefDe} />
      )}
    </div>
  );
}
