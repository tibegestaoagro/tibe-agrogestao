import Link from "next/link";
import { notFound } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { listarSegmentosAction } from "@/lib/actions/emporio-segmentos";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { SegmentoForm } from "../../_components/segmento-form";
import { SegmentosLista } from "../../_components/segmentos-lista";

/** Meu Empório, cadastro de segmentos do produto: só quem mexe no cadastro (D8). */
export default async function SegmentosPage({ searchParams }: { searchParams: Promise<{ arquivados?: string }> }) {
  const user = await requireFeaturePage("emporio");
  const mostrarArquivados = (await searchParams).arquivados === "1";

  const db = await getTenantDb();
  if (!pode(await papelDoEmporio(db, user), "gestor_da_loja")) notFound();

  const res = await listarSegmentosAction(db, user, { incluir_arquivados: mostrarArquivados });
  let soArquivados = false;
  if (res.ok && res.data.length === 0 && !mostrarArquivados) {
    const todos = await listarSegmentosAction(db, user, { incluir_arquivados: true });
    soArquivados = todos.ok && todos.data.length > 0;
  }

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Segmentos"
        caminho={[{ rotulo: "Produtos", href: "/emporio/produtos" }]}
        acoes={<SegmentoForm trigger={<Button>Novo segmento</Button>} />}
      >
        O segmento agrupa produtos para filtrar a lista e o estoque. Ele não esconde produto de ninguém.
      </CabecalhoDaTela>

      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={mostrarArquivados ? "/emporio/produtos/segmentos" : "/emporio/produtos/segmentos?arquivados=1"}>
            {mostrarArquivados ? "Ocultar arquivados" : "Mostrar arquivados"}
          </Link>
        </Button>
      </div>

      {!res.ok ? (
        <EmptyState titulo="Não foi possível ler os segmentos">{res.message}</EmptyState>
      ) : soArquivados ? (
        <EmptyState titulo="Nenhum segmento ativo.">Os arquivados aparecem em Mostrar arquivados.</EmptyState>
      ) : res.data.length === 0 ? (
        <EmptyState titulo="Nenhum segmento cadastrado ainda." />
      ) : (
        <SegmentosLista segmentos={res.data} />
      )}
    </div>
  );
}
