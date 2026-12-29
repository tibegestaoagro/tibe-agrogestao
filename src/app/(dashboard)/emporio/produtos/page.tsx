import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import {
  listarProdutosEmporioAction,
  listarCandidatosAction,
  listarEstabelecimentosAction,
  podeMudarLojasDoProduto,
  EMPORIO_SPECIES,
  type EmporioProductView,
} from "@/lib/actions/emporio-catalogo";
import { ensureProductCategories, listProductCategories } from "@/lib/actions/products";
import { getBillingAccess } from "@/lib/billing-access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import { ProdutoNovoForm, ProdutoDaFazendaForm } from "../_components/produto-novo-form";
import { nomeComConteudo } from "../_components/formato";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { BarraDeFiltros } from "../_components/barra-de-filtros";
import { Paginacao } from "../_components/paginacao";
import { PaginacaoDaUrl } from "../_components/paginacao-da-url";
import { lerPaginacaoDaUrl } from "../_components/paginacao-opcoes";
import { ProdutosTabela } from "./_components/produtos-tabela";
import { fatiarPagina } from "@/lib/emporio/dinheiro-telas";

const CLASSE_SELECT =
  "flex min-h-11 w-full rounded-lg border border-borda-campo bg-superficie px-3 py-1 text-base shadow-sm sm:h-9 sm:min-h-0 sm:text-sm";

/** A coluna "Lojas" (Q645, D4). */
function textoDasLojas({ all_stores, stores }: EmporioProductView): string {
  if (all_stores) return "Todas";
  if (stores.length === 0) return "Nenhuma";
  if (stores.length <= 2) return stores.map((l) => l.name).join(", ");
  return `${stores.length} lojas`;
}

export default async function ProdutosEmporioPage({
  searchParams,
}: {
  searchParams: Promise<{
    arquivados?: string;
    q?: string;
    species?: string;
    loja?: string;
    pagina?: string;
    por_pagina?: string;
  }>;
}) {
  const user = await requireFeaturePage("emporio");
  const params = await searchParams;
  const { arquivados, q = "", species = "" } = params;
  const { pagina, porPagina } = lerPaginacaoDaUrl(params);
  const mostrarArquivados = arquivados === "1";
  const busca = q.trim();
  const filtrando = busca !== "" || species !== "";

  const db = await getTenantDb();
  // O Caixa não abre esta tela: só vende, recebe fiado e opera o caixa.
  if ((await papelDoEmporio(db, user)).papel === "caixa") redirect("/emporio");
  // F6b: cadastrar e editar produto é por chave (Vendedor com a chave, Gestor para cima).
  const papel = await papelDoEmporio(db, user);
  const podeEscrever = pode(papel, "chave:cadastrar_produto") || pode(papel, "entrada_fiscal");

  // As categorias nascem na primeira visita de quem escreve, como no Estoque:
  // sem elas o painel de "Novo produto" abriria com a lista vazia.
  if (podeEscrever && (await getBillingAccess(user.tenant_id)) === "full") {
    await ensureProductCategories(db);
  }

  const [lojasRes, podeMudarLojas] = await Promise.all([
    listarEstabelecimentosAction(db, user),
    podeMudarLojasDoProduto(db, user),
  ]);
  const lojas = lojasRes.ok ? lojasRes.data.map((l) => ({ id: l.id, name: l.name })) : [];
  // Loja da URL fora do alcance vale como "Todas as lojas".
  const loja = lojas.some((l) => l.id === params.loja) ? (params.loja as string) : "";

  const [res, candidatosRes, categorias, apresentacoes] = await Promise.all([
    listarProdutosEmporioAction(db, user, {
      incluir_arquivados: mostrarArquivados,
      ...(busca ? { q: busca } : {}),
      ...(species ? { species } : {}),
      ...(loja ? { establishment_id: loja } : {}),
    }),
    podeEscrever ? listarCandidatosAction(db, user) : Promise.resolve(null),
    listProductCategories(db),
    db.productPresentation.findMany({
      where: { archived_at: null },
      select: { emporio_product_id: true },
    }),
  ]);
  const todos = res.ok ? res.data : [];
  const fatia = fatiarPagina(todos, pagina, porPagina);
  const candidatos = candidatosRes && candidatosRes.ok ? candidatosRes.data : [];

  const qtdApresentacoes = new Map<string, number>();
  for (const a of apresentacoes) {
    qtdApresentacoes.set(a.emporio_product_id, (qtdApresentacoes.get(a.emporio_product_id) ?? 0) + 1);
  }

  // Mudar arquivados, busca, espécie ou loja larga a `pagina`: a lista é outra.
  function endereco({ arquivo = mostrarArquivados, semBusca = false, n = 1 } = {}): string {
    const p = new URLSearchParams();
    if (busca && !semBusca) p.set("q", busca);
    if (species && !semBusca) p.set("species", species);
    if (loja) p.set("loja", loja);
    if (arquivo) p.set("arquivados", "1");
    if (porPagina !== 20) p.set("por_pagina", String(porPagina));
    if (n > 1) p.set("pagina", String(n));
    const texto = p.toString();
    return texto ? `/emporio/produtos?${texto}` : "/emporio/produtos";
  }

  const semResultado = filtrando || loja !== "";
  const vazio = (
    <EmptyState titulo={semResultado ? "Nenhum produto encontrado" : "Nenhum produto no Empório"}>
      {filtrando
        ? "Nenhum produto bate com a busca. Tente outro nome, código ou espécie."
        : loja
          ? "Nenhum produto vale na loja escolhida."
          : podeEscrever
            ? "Cadastre um produto novo ou use um que já existe na fazenda."
            : "Peça a um operador ou administrador para cadastrar os produtos."}
    </EmptyState>
  );

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Produtos"
        acoes={
          podeEscrever && (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="/emporio/produtos/etiquetas">Etiquetas</Link>
              </Button>
              <ProdutoDaFazendaForm
                candidatos={candidatos.map((c) => ({ id: c.id, name: c.name, category_name: c.category_name }))}
              />
              <ProdutoNovoForm
                categorias={categorias}
                especiesLista={EMPORIO_SPECIES.map((e) => ({ id: e.id, label: e.label }))}
                lojas={lojas}
                podeMudarLojas={podeMudarLojas}
              />
            </div>
          )
        }
      />

      {/* Formulário comum (GET): a busca vive na URL e a página server relê. */}
      <form method="get" action="/emporio/produtos">
        {mostrarArquivados && <input type="hidden" name="arquivados" value="1" />}
        {porPagina !== 20 && <input type="hidden" name="por_pagina" value={porPagina} />}
        <BarraDeFiltros
          busca={
            <div className="space-y-1">
              <Label htmlFor="busca-q">Buscar</Label>
              <Input id="busca-q" name="q" defaultValue={busca} placeholder="Nome, marca, fabricante ou código" />
            </div>
          }
          filtros={
            <>
              <div className="w-full space-y-1 sm:w-48">
                <Label htmlFor="busca-species">Espécie</Label>
                <select id="busca-species" name="species" defaultValue={species} className={CLASSE_SELECT}>
                  <option value="">Todas</option>
                  {EMPORIO_SPECIES.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.label}
                    </option>
                  ))}
                </select>
              </div>
              {lojas.length > 0 && (
                <div className="w-full space-y-1 sm:w-48">
                  <Label htmlFor="busca-loja">Loja</Label>
                  <select key={loja} id="busca-loja" name="loja" defaultValue={loja} className={CLASSE_SELECT}>
                    <option value="">Todas as lojas</option>
                    {lojas.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <Button type="submit" variant="outline">
                Buscar
              </Button>
            </>
          }
          ajustes={<PaginacaoDaUrl porPagina={porPagina} chavePorPagina="por_pagina" chavePagina="pagina" />}
        />
      </form>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={endereco({ arquivo: !mostrarArquivados })}>
            {mostrarArquivados ? "Ocultar arquivados" : "Mostrar arquivados"}
          </Link>
        </Button>
        {filtrando && (
          <Button asChild variant="ghost" size="sm">
            <Link href={endereco({ semBusca: true })}>Limpar busca</Link>
          </Button>
        )}
      </div>

      <ProdutosTabela
        key={JSON.stringify([busca, species, loja, mostrarArquivados])}
        linhas={fatia.linhas.map((p) => ({
          id: p.id,
          name: p.name,
          is_supply: p.is_supply,
          arquivado: p.archived_at != null,
          brand: p.brand,
          internal_code: p.internal_code,
          category_name: p.category_name,
          unidade: nomeComConteudo(p.base_unit, p.content_qty, p.content_unit),
          apresentacoes: qtdApresentacoes.get(p.id) ?? 0,
          lojas: textoDasLojas(p),
        }))}
        idsDoFiltro={todos.map((p) => p.id)}
        lojas={lojas}
        podeMarcar={podeMudarLojas && lojas.length > 0}
        vazio={vazio}
      />

      {todos.length > 0 && (
        <Paginacao page={fatia.pagina} perPage={porPagina} total={fatia.total} hrefDe={(n) => endereco({ n })} />
      )}
    </div>
  );
}
