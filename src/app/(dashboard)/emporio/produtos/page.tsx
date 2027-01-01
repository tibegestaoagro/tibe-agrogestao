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
import { listarSegmentosAction, podeMarcarSegmentos } from "@/lib/actions/emporio-segmentos";
import { segmentoDaUrl } from "@/lib/emporio/segmentos-do-produto";
import { NOME_DO_TIPO, TIPOS_DO_PRODUTO } from "@/lib/emporio/tipo-do-produto";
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
import { SegmentoFiltro } from "../_components/segmento-filtro";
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

/** A coluna "Segmentos"; nulo = sem segmento. */
function textoDosSegmentos({ segments }: EmporioProductView): string | null {
  return segments.map((s) => (s.archived ? `${s.name} (arquivado)` : s.name)).join(", ") || null;
}

export default async function ProdutosEmporioPage({
  searchParams,
}: {
  searchParams: Promise<{
    arquivados?: string;
    q?: string;
    species?: string;
    loja?: string;
    segmento?: string;
    tipo?: string;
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
  // Tipo desconhecido na URL vale como "Todos".
  const tipo = TIPOS_DO_PRODUTO.find((t) => t === params.tipo);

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

  const [lojasRes, podeMudarLojas, segmentosRes, marcaSegmentos] = await Promise.all([
    listarEstabelecimentosAction(db, user),
    podeMudarLojasDoProduto(db, user),
    listarSegmentosAction(db, user, { incluir_arquivados: true }),
    podeMarcarSegmentos(db, user),
  ]);
  // D5: sem segmento nenhum na conta não há filtro nem coluna; para marcar, pelo menos um ativo.
  const segmentos = segmentosRes.ok ? segmentosRes.data : [];
  const temSegmento = segmentos.length > 0;
  const paraMarcar = marcaSegmentos
    ? segmentos.filter((s) => !s.archived).map((s) => ({ id: s.id, name: s.name }))
    : [];
  const segmento = temSegmento ? (params.segmento ?? "") : "";
  const segmentId = segmentoDaUrl(segmento);
  const gestor = pode(papel, "gestor_da_loja");
  const lojas = lojasRes.ok ? lojasRes.data.map((l) => ({ id: l.id, name: l.name })) : [];
  // Loja da URL fora do alcance vale como "Todas as lojas".
  const loja = lojas.some((l) => l.id === params.loja) ? (params.loja as string) : "";

  const [res, candidatosRes, categorias, apresentacoes] = await Promise.all([
    listarProdutosEmporioAction(db, user, {
      incluir_arquivados: mostrarArquivados,
      ...(busca ? { q: busca } : {}),
      ...(species ? { species } : {}),
      ...(loja ? { establishment_id: loja } : {}),
      ...(segmentId ? { segment_id: segmentId } : {}),
      ...(tipo ? { kind: tipo } : {}),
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

  // Mudar arquivados, busca, espécie, loja, segmento ou tipo larga a `pagina`: a lista é outra.
  function endereco({ arquivo = mostrarArquivados, semBusca = false, n = 1 } = {}): string {
    const p = new URLSearchParams();
    if (busca && !semBusca) p.set("q", busca);
    if (species && !semBusca) p.set("species", species);
    if (loja) p.set("loja", loja);
    if (segmento && !semBusca) p.set("segmento", segmento);
    if (tipo && !semBusca) p.set("tipo", tipo);
    if (arquivo) p.set("arquivados", "1");
    if (porPagina !== 20) p.set("por_pagina", String(porPagina));
    if (n > 1) p.set("pagina", String(n));
    const texto = p.toString();
    return texto ? `/emporio/produtos?${texto}` : "/emporio/produtos";
  }

  const semResultado = filtrando || loja !== "" || segmento !== "" || !!tipo;
  const vazio = (
    <EmptyState titulo={semResultado ? "Nenhum produto encontrado" : "Nenhum produto no Empório"}>
      {filtrando
        ? "Nenhum produto bate com a busca. Tente outro nome, código ou espécie."
        : segmento === "sem"
          ? `Nenhum produto sem segmento${loja ? " na loja escolhida" : ""}.`
          : segmento
            ? `Nenhum produto com esse segmento${loja ? " na loja escolhida" : ""}.`
            : tipo
              ? `Nenhum produto do tipo ${NOME_DO_TIPO[tipo]}${loja ? " na loja escolhida" : ""}.`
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
          (podeEscrever || gestor) && (
            <div className="flex flex-wrap gap-2">
              {gestor && (
                <Button asChild variant="outline">
                  <Link href="/emporio/produtos/segmentos">Segmentos</Link>
                </Button>
              )}
              {podeEscrever && (
                <>
                  <Button asChild variant="outline">
                    <Link href="/emporio/produtos/categorias">Categorias</Link>
                  </Button>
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
                    segmentos={paraMarcar}
                    nomesDoTipo={NOME_DO_TIPO}
                  />
                </>
              )}
            </div>
          )
        }
      />

      {/* Formulário comum (GET): a busca vive na URL e a página server relê. */}
      <form method="get" action="/emporio/produtos">
        {mostrarArquivados && <input type="hidden" name="arquivados" value="1" />}
        {porPagina !== 20 && <input type="hidden" name="por_pagina" value={porPagina} />}
        {segmento && <input type="hidden" name="segmento" value={segmento} />}
        <BarraDeFiltros
          busca={
            <div className="space-y-1">
              <Label htmlFor="busca-q">Buscar</Label>
              <Input key={busca} id="busca-q" name="q" defaultValue={busca} placeholder="Nome, marca, fabricante ou código" />
            </div>
          }
          filtros={
            <>
              <div className="w-full space-y-1 sm:w-48">
                <Label htmlFor="busca-species">Espécie</Label>
                <select key={species} id="busca-species" name="species" defaultValue={species} className={CLASSE_SELECT}>
                  <option value="">Todas</option>
                  {EMPORIO_SPECIES.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-full space-y-1 sm:w-48">
                <Label htmlFor="busca-tipo">Tipo</Label>
                <select key={tipo ?? ""} id="busca-tipo" name="tipo" defaultValue={tipo ?? ""} className={CLASSE_SELECT}>
                  <option value="">Todos</option>
                  {TIPOS_DO_PRODUTO.map((t) => (
                    <option key={t} value={t}>
                      {NOME_DO_TIPO[t]}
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
              {temSegmento && (
                <div className="w-full space-y-1 sm:w-52">
                  <Label htmlFor="filtro-segmento">Segmento</Label>
                  <SegmentoFiltro segmentos={segmentos} segmento={segmento} />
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
        key={JSON.stringify([busca, species, loja, segmento, tipo, mostrarArquivados])}
        linhas={fatia.linhas.map((p) => ({
          id: p.id,
          name: p.name,
          selo_do_tipo: p.kind === "venda" ? null : NOME_DO_TIPO[p.kind],
          arquivado: p.archived_at != null,
          brand: p.brand,
          internal_code: p.internal_code,
          category_name: p.category_name,
          unidade: nomeComConteudo(p.base_unit, p.content_qty, p.content_unit),
          apresentacoes: qtdApresentacoes.get(p.id) ?? 0,
          lojas: textoDasLojas(p),
          segmentos: textoDosSegmentos(p),
        }))}
        idsDoFiltro={todos.map((p) => p.id)}
        lojas={lojas}
        podeMudarLojas={podeMudarLojas && lojas.length > 0}
        segmentosParaMarcar={paraMarcar}
        colunaSegmentos={temSegmento}
        vazio={vazio}
      />

      {todos.length > 0 && (
        <Paginacao page={fatia.pagina} perPage={porPagina} total={fatia.total} hrefDe={(n) => endereco({ n })} />
      )}
    </div>
  );
}
