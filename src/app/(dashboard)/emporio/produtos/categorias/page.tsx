import Link from "next/link";
import { notFound } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { listarCategoriasAction } from "@/lib/actions/emporio-categorias";
import { ensureProductCategories } from "@/lib/actions/products";
import { getBillingAccess } from "@/lib/billing-access";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { CategoriaForm } from "../../_components/categoria-form";
import { CategoriasLista } from "../../_components/categorias-lista";

/** Meu Empório, cadastro de categorias de produto (Q700): a mesma porta do cadastro de produto. */
export default async function CategoriasPage({ searchParams }: { searchParams: Promise<{ arquivadas?: string }> }) {
  const user = await requireFeaturePage("emporio");
  const mostrarArquivadas = (await searchParams).arquivadas === "1";

  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!pode(papel, "chave:cadastrar_produto") && !pode(papel, "entrada_fiscal")) notFound();

  // Como em Produtos: as categorias iniciais nascem na primeira visita.
  if ((await getBillingAccess(user.tenant_id)) === "full") await ensureProductCategories(db);

  const res = await listarCategoriasAction(db, user, { incluir_arquivadas: mostrarArquivadas });
  let soArquivadas = false;
  if (res.ok && res.data.length === 0 && !mostrarArquivadas) {
    const todas = await listarCategoriasAction(db, user, { incluir_arquivadas: true });
    soArquivadas = todas.ok && todas.data.length > 0;
  }

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Categorias"
        caminho={[{ rotulo: "Produtos", href: "/emporio/produtos" }]}
        acoes={<CategoriaForm trigger={<Button>Nova categoria</Button>} />}
      >
        As categorias valem para a conta inteira: são as mesmas do Estoque da fazenda e da Lista de compra.
      </CabecalhoDaTela>

      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={mostrarArquivadas ? "/emporio/produtos/categorias" : "/emporio/produtos/categorias?arquivadas=1"}>
            {mostrarArquivadas ? "Ocultar arquivadas" : "Mostrar arquivadas"}
          </Link>
        </Button>
      </div>

      {!res.ok ? (
        <EmptyState titulo="Não foi possível ler as categorias">{res.message}</EmptyState>
      ) : soArquivadas ? (
        <EmptyState titulo="Nenhuma categoria ativa.">As arquivadas aparecem em Mostrar arquivadas.</EmptyState>
      ) : res.data.length === 0 ? (
        <EmptyState titulo="Nenhuma categoria cadastrada ainda." />
      ) : (
        <CategoriasLista categorias={res.data} />
      )}
    </div>
  );
}
