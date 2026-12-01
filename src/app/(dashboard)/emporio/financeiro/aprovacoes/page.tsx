import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { listarPedidosDePagamentoAction } from "@/lib/actions/emporio-aprovacoes";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { FinanceiroAprovacoes, type GuardadoDoPedido, type ValorGuardado } from "../../_components/financeiro-aprovacoes";
import { Paginacao, paginaDaUrl } from "../../_components/paginacao";
import { PaginacaoDaUrl } from "../../_components/paginacao-da-url";
import { TAMANHOS_DE_PAGINA, lerPaginacaoDaUrl } from "../../_components/paginacao-opcoes";
import { cn } from "@/lib/utils";

const FILTROS = [
  { valor: "pendente", rotulo: "Esperando" },
  { valor: "decididos", rotulo: "Decididos" },
] as const;

/** Financeiro, "Aprovações": os pagamentos acima do teto que esperam o Dono ou o Gerente geral. */
export default async function FinanceiroAprovacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; before?: string; before_id?: string; pagina?: string; por_pagina?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { status: statusDaUrl = "", before = "", before_id: beforeId = "", pagina, por_pagina: porPaginaDaUrl } = await searchParams;
  // Só o tamanho: a fila de pendentes é sempre do mais antigo, e "Decididos" anda por cursor.
  const { porPagina } = lerPaginacaoDaUrl({ por_pagina: porPaginaDaUrl });
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/financeiro")) redirect("/emporio");

  const status = statusDaUrl === "decididos" ? "decididos" : "pendente";
  const res = await listarPedidosDePagamentoAction(
    db,
    user,
    status === "pendente"
      ? { status: "pendente", page: paginaDaUrl(pagina), per_page: porPagina }
      : { status: "decididos", before: before || undefined, before_id: (before && beforeId) || undefined },
  );
  const pedidos = res.ok ? res.data.linhas : [];
  // O que cada pedido guardou por conta (valor parcial, desconto, encargos, origens): a view não traz, o banco sim.
  const comGuardado = pedidos.length
    ? await db.emporioPaymentRequest.findMany({ where: { id: { in: pedidos.map((x) => x.id) } }, select: { id: true, pay_input: true } })
    : [];
  const guardados: Record<string, GuardadoDoPedido> = {};
  for (const g of comGuardado) {
    const bruto = g.pay_input;
    if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) continue;
    const o = bruto as { valores?: unknown; origens?: unknown };
    const valores = Array.isArray(o.valores) ? (o.valores as ValorGuardado[]) : [];
    const origens = Array.isArray(o.origens) ? o.origens.length : 0;
    if (valores.length > 0 || origens > 0) guardados[g.id] = { valores, origens };
  }
  // O cursor leva a data e o id do último: dois decididos no mesmo instante não se perdem na emenda.
  const ultimoPedido = res.ok && pedidos.length === res.data.per_page ? pedidos[pedidos.length - 1] : null;
  const ultimo = ultimoPedido?.decided_at ?? null;

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Aprovações"
        caminho={[{ rotulo: "Dinheiro", href: "/emporio/financeiro" }]}
        ajuda="Pagamentos acima do teto da conta."
      >
        Aprovar paga naquele momento; recusar exige um motivo.
      </CabecalhoDaTela>

      <nav aria-label="Filtrar pedidos" className="flex flex-wrap gap-2">
        {FILTROS.map((f) => (
          <Link
            key={f.valor}
            href={`/emporio/financeiro/aprovacoes?status=${f.valor}`}
            aria-current={f.valor === status ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria sm:min-h-9",
              f.valor === status
                ? "border-primaria bg-primaria text-sobre-primaria"
                : "border-borda bg-superficie text-texto hover:border-borda-forte",
            )}
          >
            {f.rotulo}
          </Link>
        ))}
      </nav>

      {status === "pendente" && (
        <PaginacaoDaUrl porPagina={porPagina} chavePorPagina="por_pagina" chavePagina="pagina" />
      )}
      {res.ok ? (
        <FinanceiroAprovacoes
          pedidos={pedidos}
          guardados={guardados}
          podeDecidir={pode(papel, "conta")}
          decididos={status === "decididos"}
        />
      ) : (
        <EmptyState titulo="Não foi possível ler os pedidos">{res.message}</EmptyState>
      )}
      {status === "pendente" && res.ok && (
        <Paginacao
          page={res.data.page}
          perPage={res.data.per_page}
          total={res.data.total}
          hrefDe={(n) =>
            `/emporio/financeiro/aprovacoes?status=pendente${porPagina !== TAMANHOS_DE_PAGINA[0] ? `&por_pagina=${porPagina}` : ""}${n > 1 ? `&pagina=${n}` : ""}`
          }
        />
      )}
      {status === "decididos" && ultimo && ultimoPedido ? (
        <Link
          href={`/emporio/financeiro/aprovacoes?status=decididos&before=${encodeURIComponent(ultimo)}&before_id=${encodeURIComponent(ultimoPedido.id)}`}
          className="inline-flex min-h-11 items-center text-sm font-medium text-primaria hover:underline"
        >
          Ver mais antigos
        </Link>
      ) : null}
    </div>
  );
}
