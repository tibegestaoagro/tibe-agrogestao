import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lancamentosDoCentroAction, listarArvoreAction } from "@/lib/actions/emporio-centros-de-custo";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { LancamentosDoCentro } from "../_components/lancamentos-do-centro";
import { rotuloComNumero } from "@/lib/emporio/centros";

/** O detalhe de um subcentro: os lançamentos dele, cancelados inclusive (INV-CC-05). */
export default async function CentroDeCustoPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/centros-de-custo")) redirect("/emporio");

  const arvore = await listarArvoreAction(db, user, { incluir_inativos: true });
  if (!arvore.ok) {
    return (
      <div className="space-y-6">
        <CabecalhoDaTela titulo="Centro de custo" caminho={[{ rotulo: "Centros de custo", href: "/emporio/centros-de-custo" }]} />
        <EmptyState titulo="Não foi possível ler o centro de custo">{arvore.message}</EmptyState>
      </div>
    );
  }
  const centro = arvore.data.find((c) => c.id === id);
  if (!centro) notFound();

  const caminho: string[] = [];
  const porId = new Map(arvore.data.map((c) => [c.id, c]));
  for (let atual = centro.parent_id ? porId.get(centro.parent_id) : undefined, i = 0; atual && i < 20; i += 1) {
    caminho.unshift(atual.name);
    atual = atual.parent_id ? porId.get(atual.parent_id) : undefined;
  }

  const [res, lojasDb] = await Promise.all([
    lancamentosDoCentroAction(db, user, id),
    db.establishment.findMany({ select: { id: true, name: true } }),
  ]);
  const lojas = Object.fromEntries(lojasDb.map((l) => [l.id, l.name]));

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={rotuloComNumero(centro)}
        caminho={[{ rotulo: "Centros de custo", href: "/emporio/centros-de-custo" }]}
      >
        <span className="flex flex-wrap items-center gap-2">
          {caminho.length > 0 ? caminho.join(" > ") : centro.type === "despesa" ? "Despesas" : "Receitas"}
          {!centro.active && <Badge variant="gray">Inativo</Badge>}
        </span>
      </CabecalhoDaTela>

      {!centro.is_leaf ? (
        <EmptyState titulo="Este centro tem subcentros">
          Só os subcentros recebem lançamentos. Volte à árvore e abra um deles.
        </EmptyState>
      ) : !res.ok ? (
        <EmptyState titulo="Não foi possível ler os lançamentos">{res.message}</EmptyState>
      ) : res.data.items.length === 0 ? (
        <EmptyState titulo="Nenhum lançamento neste subcentro">
          Os lançamentos aparecem aqui, inclusive os cancelados, assim que algum for classificado nele.
        </EmptyState>
      ) : (
        <LancamentosDoCentro centroId={id} inicial={res.data} lojas={lojas} />
      )}
    </div>
  );
}
