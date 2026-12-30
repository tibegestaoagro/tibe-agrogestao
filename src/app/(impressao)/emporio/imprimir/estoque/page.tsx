import { notFound } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { segmentoDaUrl } from "@/lib/emporio/segmentos-do-produto";
import { saldoDaLojaAction, estoqueConsolidadoAction } from "@/lib/actions/emporio-estoque";
import { listarSegmentosAction } from "@/lib/actions/emporio-segmentos";
import { EstoqueA4 } from "@/components/emporio/impresso/estoque-a4";
import { BotaoImprimir } from "@/components/emporio/impresso/botao-imprimir";

export const metadata = { title: "Imprimir estoque a custo" };

/**
 * `/emporio/imprimir/estoque?loja=&segmento=`: a leitura da aba Tudo do Estoque, sem paginação,
 * para quem abre Estatísticas (D1, D2). Nunca imprime sozinha.
 */
export default async function ImprimirEstoquePage({
  searchParams,
}: {
  searchParams: Promise<{ loja?: string; segmento?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const q = await searchParams;
  const db = await getTenantDb();
  if (!veAPagina(await papelDoEmporio(db, user), "/emporio/estatisticas")) notFound();

  // Sem `loja` na URL é "Todas": o cookie do topo não vale aqui.
  const { lojas, loja } = await lerLojaDoTopo(db, user, q.loja);
  const lojaAtual =
    q.loja && loja ? (lojas.find((l) => l.id === loja) ?? null) : lojas.length === 1 ? lojas[0] : null;

  const segmentosRes = await listarSegmentosAction(db, user, { incluir_arquivados: true });
  if (!segmentosRes.ok) notFound();
  const segmentos = segmentosRes.data;
  const filtro = segmentos.length > 0 ? q.segmento || undefined : undefined;
  const opts = { segment_id: segmentoDaUrl(filtro) };

  const res = lojaAtual
    ? await saldoDaLojaAction(db, user, lojaAtual.id, opts)
    : await estoqueConsolidadoAction(db, user, opts);
  if (!res.ok) notFound();

  const escolhido = segmentos.find((s) => s.id === filtro);
  const nome = escolhido ? `${escolhido.name}${escolhido.archived ? " (arquivado)" : ""}` : "fora da lista";
  const linhaDoSegmento =
    segmentos.length === 0
      ? null
      : !filtro
        ? "Todos os segmentos"
        : `Segmento: ${filtro === "sem" ? "sem segmento" : nome}`;

  return (
    <main className="p-3 print:p-0">
      <div className="flex justify-center pb-3 print:hidden">
        <BotaoImprimir />
      </div>
      <EstoqueA4
        linhas={res.data}
        segmento={linhaDoSegmento}
        vazio={
          !filtro
            ? "Sem estoque lançado."
            : filtro === "sem"
              ? "Nenhum produto sem segmento."
              : "Nenhum produto com esse segmento."
        }
        loja={lojaAtual ? lojaAtual.name : "Todas as minhas lojas"}
        emitidoEm={hojeEmBrasilia()}
      />
    </main>
  );
}
