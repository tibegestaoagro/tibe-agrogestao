import type { TenantPrismaClient } from "@/lib/prisma";
import { reaisBr } from "@/lib/numero-br";
import { lerResultadoPorItemAction, type ItemDoResultadoView, type ResultadoPorItemView } from "@/lib/actions/emporio-itens";
import type { DreGap } from "@/lib/emporio/dre";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BotaoImprimir } from "@/components/emporio/impresso/botao-imprimir";
import { ItensExportar } from "./itens-exportar";
import { ItensFiltro } from "./itens-filtro";
import type { FiltroDeItens } from "./itens-endereco";
import { UNIDADE_BASE_SUFIXO, numeroBr, pctBr } from "./formato";

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const reais4 = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const semaforo = (n: number) => (n < 0 ? "text-perigo-tinta" : "");

function Valor({ n, nulo = "sem base" }: { n: number | null; nulo?: string }) {
  return n === null ? <span className="font-normal italic text-texto-secundario">{nulo}</span> : <>{reaisBr(n)}</>;
}

function Pct({ n }: { n: number | null }) {
  return n === null ? <span className="font-normal italic text-texto-secundario">sem base</span> : <>{pctBr(n)}</>;
}

/**
 * A aba Itens das Estatísticas (C134): o resultado por produto ou por categoria no período do filtro do topo.
 * Lacunas no topo; o que falta fica escrito ("não informado", "sem base"), nunca R$ 0,00. A busca por nome vai ao servidor
 * (`product_search`), então o total, as participações e o CSV saem só dos itens filtrados, nos dois agrupamentos.
 */
export async function EstatisticasItens({
  db,
  user,
  de,
  ate,
  loja,
  empresa,
  filtro,
  seletorDeEmpresa,
}: {
  db: TenantPrismaClient;
  user: Parameters<typeof lerResultadoPorItemAction>[1];
  de: string;
  ate: string;
  /** Vazio: todas as lojas ao alcance. */
  loja: string;
  /** Vazio: todas as empresas. Só vale sem loja. */
  empresa: string;
  filtro: FiltroDeItens;
  seletorDeEmpresa: React.ReactNode;
}) {
  const res = await lerResultadoPorItemAction(db, user, {
    from: de,
    to: ate,
    group_by: filtro.agrupar,
    ...(loja ? { establishment_id: loja } : empresa ? { company_id: empresa } : {}),
    ...(filtro.busca ? { product_search: filtro.busca } : {}),
    ...(filtro.categoria ? { category_id: filtro.categoria } : {}),
    ...(filtro.marca ? { brand: filtro.marca } : {}),
    ...(filtro.fornecedor ? { supplier_id: filtro.fornecedor } : {}),
    ...(filtro.vendedor ? { seller_id: filtro.vendedor } : {}),
    ...(filtro.cliente ? { customer_id: filtro.cliente } : {}),
  });
  if (!res.ok) return <EmptyState titulo="Não foi possível calcular os itens">{res.message}</EmptyState>;
  const view = res.data;

  const itens = view.itens;
  const porProduto = view.group_by === "produto";
  const titulo = `Resultado por ${porProduto ? "produto" : "categoria"}, ${dataBr(view.periodo.from)} a ${dataBr(view.periodo.to)}`;

  return (
    <div className="space-y-5">
      {seletorDeEmpresa}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-texto" data-itens-titulo>
          {titulo}
        </h2>
        <div className="flex flex-wrap gap-2 print:hidden">
          <BotaoImprimir />
          <ItensExportar view={view} nomeDoArquivo={`itens-${view.group_by}-${view.periodo.from}-${view.periodo.to}.csv`} />
        </div>
      </div>

      <ItensFiltro atual={filtro} opcoes={view.opcoes} />
      <Lacunas gaps={view.gaps} />

      {itens.length === 0 ? (
        <EmptyState titulo="Nenhuma venda nos itens escolhidos">Mude o período ou os filtros para ver os itens.</EmptyState>
      ) : (
        <Tabela view={view} itens={itens} />
      )}

      {view.sem_deducoes && (
        <p className="text-sm text-texto-secundario" data-itens-legenda>
          Linhas com a marca &quot;sem a dedução&quot; foram calculadas sem a dedução sobre a venda, que ainda não está informada. Informe a
          dedução em Configurações, na seção Resultados.
        </p>
      )}
      <p className="text-sm text-texto-secundario">
        A despesa variável do item é só a da venda (Vendeu, Pagou, taxa do cartão, frete pago ligado à venda, comissão do vendedor e crédito de
        franqueado das vendas antigas), repartida pelo valor dos itens da venda. Na devolução, a parte da comissão e do crédito volta. A
        reposição é o custo da última compra e nunca se soma ao custo congelado da venda.
      </p>
    </div>
  );
}

function Lacunas({ gaps }: { gaps: DreGap[] }) {
  if (gaps.length === 0) return null;
  return (
    <section aria-label="Lacunas dos itens" className="rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-4 text-sm text-atencao-tinta" data-itens-lacunas>
      <h3 className="font-semibold">O que falta para estes itens ficarem completos</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {gaps.map((g, i) => (
          <li key={`${g.key}-${i}`}>
            {g.message}
            {g.key === "variaveis_nao_rateadas" && g.total !== undefined && ` (${reaisBr(g.total)})`}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tabela({ view, itens }: { view: ResultadoPorItemView; itens: ItemDoResultadoView[] }) {
  const porProduto = view.group_by === "produto";
  return (
    <section aria-label="Itens do período">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{porProduto ? "Produto" : "Categoria"}</TableHead>
            <TableHead className="text-right">Quantidade</TableHead>
            <TableHead className="text-right">Preço médio</TableHead>
            <TableHead className="text-right">Desconto</TableHead>
            <TableHead className="text-right">Vendido</TableHead>
            <TableHead className="text-right">Deduções</TableHead>
            <TableHead className="text-right">Receita líquida</TableHead>
            <TableHead className="text-right">CMV</TableHead>
            <TableHead className="text-right">Despesa variável</TableHead>
            <TableHead className="text-right">Markup</TableHead>
            <TableHead className="text-right">Lucro bruto</TableHead>
            <TableHead className="text-right">Contribuição</TableHead>
            <TableHead className="text-right">Margem bruta</TableHead>
            <TableHead className="text-right">Margem de contribuição</TableHead>
            <TableHead className="text-right">% do vendido</TableHead>
            <TableHead className="text-right">% do lucro bruto</TableHead>
            <TableHead className="text-right">% da contribuição</TableHead>
            {porProduto && <TableHead>Custo congelado e reposição</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {itens.map((i) => (
            <Linha key={i.id} g={i} nome={i.name || "(sem nome)"} unidade={porProduto ? (UNIDADE_BASE_SUFIXO[i.base_unit ?? ""] ?? i.base_unit ?? "") : ""} item={i} porProduto={porProduto} />
          ))}
          <Linha g={view.total} nome="Total" unidade="" item={null} porProduto={porProduto} total />
        </TableBody>
      </Table>
    </section>
  );
}

function Linha({
  g,
  nome,
  unidade,
  item,
  porProduto,
  total = false,
}: {
  g: ResultadoPorItemView["total"];
  nome: string;
  unidade: string;
  item: ItemDoResultadoView | null;
  porProduto: boolean;
  total?: boolean;
}) {
  const peso = total ? "font-semibold" : "";
  const celula = `whitespace-nowrap text-right align-top ${peso}`;
  return (
    <TableRow data-item={total ? "total" : g.key} className={total ? "border-t-2 border-borda-forte" : undefined}>
      <TableCell className={`align-top font-medium text-texto ${peso}`} data-nome>
        {nome}
        {g.custo_estimado && (
          <Badge variant="amber" className="ml-2 align-middle">
            custo estimado
          </Badge>
        )}
        {g.custo_ausente && (
          <Badge variant="amber" className="ml-2 align-middle">
            sem custo
          </Badge>
        )}
      </TableCell>
      <TableCell className={celula} data-col="quantidade">
        {numeroBr(g.quantity)} {unidade}
      </TableCell>
      <TableCell className={celula} data-col="preco_medio">
        <Valor n={g.preco_medio} />
      </TableCell>
      <TableCell className={celula} data-col="desconto">
        {reaisBr(g.desconto)}
      </TableCell>
      <TableCell className={celula} data-col="vendido">
        {reaisBr(g.vendido)}
      </TableCell>
      <TableCell className={celula} data-col="deducoes">
        <Valor n={g.deducoes} nulo="não informado" />
      </TableCell>
      <TableCell className={celula} data-col="receita_liquida">
        {reaisBr(g.receita_liquida)}
        {g.sem_deducoes && (
          <Badge variant="amber" className="ml-2 align-middle" data-sem-deducoes>
            sem a dedução
          </Badge>
        )}
      </TableCell>
      <TableCell className={celula} data-col="cmv">
        {reaisBr(g.cmv)}
      </TableCell>
      <TableCell className={celula} data-col="variavel">
        {reaisBr(g.variavel)}
      </TableCell>
      <TableCell className={celula} data-col="markup">
        <Pct n={g.markup_pct} />
      </TableCell>
      <TableCell className={`${celula} ${semaforo(g.lucro_bruto)}`} data-col="lucro_bruto">
        {reaisBr(g.lucro_bruto)}
      </TableCell>
      <TableCell className={`${celula} ${semaforo(g.contribuicao)}`} data-col="contribuicao">
        {reaisBr(g.contribuicao)}
      </TableCell>
      <TableCell className={celula} data-col="margem_bruta">
        <Pct n={g.margem_bruta_pct} />
      </TableCell>
      <TableCell className={celula} data-col="margem_contribuicao">
        <Pct n={g.margem_contribuicao_pct} />
      </TableCell>
      <TableCell className={celula} data-col="part_vendido">
        <Pct n={g.part_vendido_pct} />
      </TableCell>
      <TableCell className={celula} data-col="part_lucro_bruto">
        <Pct n={g.part_lucro_bruto_pct} />
      </TableCell>
      <TableCell className={celula} data-col="part_contribuicao">
        <Pct n={g.part_contribuicao_pct} />
      </TableCell>
      {porProduto && (
        <TableCell className="min-w-64 align-top text-sm text-texto-secundario" data-col="reposicao">
          {item && (
            <>
              <span data-custo-congelado>
                Custo congelado: {item.unit_cost_frozen == null ? <span className="italic">não informado</span> : reais4(item.unit_cost_frozen)}
              </span>
              <br />
              <span data-reposicao>
                {item.replacement
                  ? `Última compra em ${dataBr(item.replacement.date)}, ${reais4(item.replacement.unit_cost)}${item.replacement.supplier_name ? `, ${item.replacement.supplier_name}` : ""}`
                  : "Sem compra registrada"}
              </span>
            </>
          )}
        </TableCell>
      )}
    </TableRow>
  );
}
