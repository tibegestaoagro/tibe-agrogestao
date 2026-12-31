import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { listarArvoreAction } from "@/lib/actions/emporio-centros-de-custo";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { Arvore } from "./_components/arvore";
import { ImportarPlanilha } from "./_components/importar-planilha";

/**
 * Centros de custo (Documento Mestre, Entrega 1): a árvore de Despesas e Receitas.
 * Abre para Dono, Gerente geral, Financeiro e Gestor; escrever é do dinheiro (Dono, Gerente geral, Financeiro).
 */
export default async function CentrosDeCustoPage() {
  const user = await requireFeaturePage("emporio");
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/centros-de-custo")) redirect("/emporio");
  const podeEscrever = pode(papel, "dinheiro");

  const res = await listarArvoreAction(db, user, { incluir_inativos: true });

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Centros de custo"
        caminho={pode(papel, "dinheiro") ? [{ rotulo: "Financeiro", href: "/emporio/financeiro" }] : undefined}
        ajuda="Onde cada despesa e cada receita é classificada. Só os subcentros (as folhas da árvore) recebem lançamentos."
      >
        {podeEscrever
          ? "Escolha um centro para criar subcentros, editar, mover, inativar ou classificar, ou use Novo centro para criar em qualquer lugar."
          : "Só leitura: quem cuida do dinheiro muda a árvore."}
      </CabecalhoDaTela>

      {podeEscrever && (
        <div className="flex justify-end">
          <ImportarPlanilha inicioDoMes={`${hojeEmBrasilia().slice(0, 8)}01`} />
        </div>
      )}

      {res.ok ? (
        <Arvore centros={res.data} podeEscrever={podeEscrever} hoje={hojeEmBrasilia()} usuarioId={user.id} />
      ) : (
        <EmptyState titulo="Não foi possível ler os centros de custo">{res.message}</EmptyState>
      )}
    </div>
  );
}
