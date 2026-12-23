import Link from "next/link";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import type { TenantPrismaClient } from "@/lib/prisma";
import { resumoDoAPagarAction } from "@/lib/actions/emporio-despesas";
import { ehDataCalendario, somarDiasCalendario } from "@/lib/dia-calendario";
import { dataBr, hojeEmBrasilia } from "@/lib/emporio/datas";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { emOrdem } from "@/lib/emporio/periodo";
import { EmptyState } from "@/components/ui/empty-state";
import { PagosLista } from "../../_components/pagos-lista";
import { PeriodoFiltro, enderecoComPeriodo } from "../../_components/periodo-filtro";

const DIAS_PADRAO = 90;

/** O período da ficha: `de` e `ate` válidos da URL, senão os últimos 90 dias (só esta seção abre assim). */
export function periodoDaFicha(de: string | undefined, ate: string | undefined, hoje: string): { de: string; ate: string } {
  if (ehDataCalendario(de) && ehDataCalendario(ate)) return emOrdem(de, ate);
  return { de: somarDiasCalendario(hoje, -DIAS_PADRAO), ate: hoje };
}

/**
 * "Contas pagas" da ficha do fornecedor: as mesmas colunas do Pago do A pagar, com o total, filtradas
 * por este fornecedor. Sem loja do topo: vale o que o usuário enxerga em todas as lojas, porque o
 * fornecedor é da conta e não de uma loja.
 */
export async function ContasPagasDoFornecedor({
  db,
  user,
  fornecedorId,
  nome,
  de,
  ate,
}: {
  db: TenantPrismaClient;
  user: Ator;
  fornecedorId: string;
  nome: string;
  de?: string;
  ate?: string;
}) {
  const caminho = `/emporio/fornecedores/${fornecedorId}`;
  const periodo = periodoDaFicha(de, ate, hojeEmBrasilia());
  const res = await resumoDoAPagarAction(db, user, { de: periodo.de, ate: periodo.ate, supplier_id: fornecedorId });
  const podeEstornar = pode(await papelDoEmporio(db, user), "dinheiro");
  const verNoAPagar = enderecoComPeriodo(
    "/emporio/financeiro/pagar",
    { ver: "pago", quem: nome },
    periodo.de,
    periodo.ate,
  );

  const filtro = <PeriodoFiltro caminho={caminho} de={periodo.de} ate={periodo.ate} idBase="ficha-contas-pagas" />;

  return (
    <section className="space-y-3" aria-label="Contas pagas">
      {res.ok ? (
        <PagosLista
          titulo="Contas pagas"
          itens={res.data.paid_items}
          periodo={`De ${dataBr(periodo.de)} a ${dataBr(periodo.ate)}.`}
          caminho={caminho}
          comBusca={false}
          podeEstornar={podeEstornar}
          filtro={filtro}
          totalFiltrado={res.data.paid_filtered_total}
        />
      ) : (
        <>
          {filtro}
          <EmptyState titulo="Não foi possível ler as contas pagas">{res.message}</EmptyState>
        </>
      )}
      <Link href={verNoAPagar} className="inline-flex min-h-11 items-center text-sm text-texto-marca hover:underline sm:min-h-9">
        Ver no A pagar
      </Link>
    </section>
  );
}
