import { NAO_E_MAQUINA } from "@/lib/emporio/maquina";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import {
  lerProdutoEmporioAction,
  listarEstabelecimentosAction,
  podeMudarLojasDoProduto,
  EMPORIO_SPECIES,
  EMPORIO_SPECIES_LABELS,
} from "@/lib/actions/emporio-catalogo";
import { listarSegmentosAction } from "@/lib/actions/emporio-segmentos";
import { saldoDoProdutoAction } from "@/lib/actions/emporio-estoque";
import { lerComprasDoMaterialAction } from "@/lib/actions/emporio-material";
import { lerComposicaoAction, listarProducoesAction } from "@/lib/actions/emporio-producao";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { Paginacao, paginaDaUrl } from "../../_components/paginacao";
import { ArquivarBotao } from "../../_components/arquivar-botao";
import { NomeProdutoForm } from "../../_components/nome-produto-form";
import { DadosComerciaisForm } from "../../_components/dados-comerciais-form";
import { NAO_E_USO_E_CONSUMO, NOME_DO_TIPO } from "@/lib/emporio/tipo-do-produto";
import { LojasDoProdutoForm } from "../../_components/lojas-do-produto-form";
import { ApresentacaoForm } from "../../_components/apresentacao-form";
import { PrecoForm, AplicarSugeridoBotao } from "../../_components/preco-form";
import { ImplantarForm, ContagemForm, PerdaForm, UsoForm, LimitesForm } from "../../_components/estoque-forms";
import { ConverterUnidadeForm } from "../../_components/converter-unidade-form";
import { ComposicaoForm } from "../../_components/composicao-form";
import { ProduzirForm, CancelarProducaoForm } from "../../_components/producao-forms";
import {
  UNIDADE_BASE_ROTULO,
  UNIDADE_BASE_SUFIXO,
  rotuloCustoBase,
  nomeComConteudo,
  textoConteudo,
  numeroBr,
  pctBr,
  ORIGEM_DO_CUSTO_AVISO,
} from "../../_components/formato";

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

const POR_PAGINA_PRODUCOES = 20;

export default async function ProdutoEmporioPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pagina_prod?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const { pagina_prod: paginaProdDaUrl } = await searchParams;

  const db = await getTenantDb();
  // O Caixa não abre esta tela: só vende, recebe fiado e opera o caixa.
  if ((await papelDoEmporio(db, user)).papel === "caixa") redirect("/emporio");
  // F6b: cada botão decide pelo papel do Empório. Produto e apresentação são por chave
  // (valem para todas as lojas); composição e percentuais são da conta; preço, limites e
  // cancelar produção são do Gestor; estoque inicial, contagem, perda e produção são por chave.
  const papel = await papelDoEmporio(db, user);
  // Q607: o Fiscal cadastra e edita; arquivar e converter unidade seguem só com a chave.
  const podeChave = pode(papel, "chave:cadastrar_produto");
  const podeEscrever = podeChave || pode(papel, "entrada_fiscal");
  const ehConta = pode(papel, "conta");
  const ehGestor = pode(papel, "gestor_da_loja");
  // A máquina usada não tem página de produto: tudo dela é na ficha.
  const ficha = await db.emporioUsedMachine.findFirst({ where: { emporio_product_id: id }, select: { id: true } });
  if (ficha) redirect(`/emporio/maquinas-usadas/${ficha.id}`);
  const res = await lerProdutoEmporioAction(db, user, id);
  if (!res.ok) notFound();
  const p = res.data;
  // Q719, Q720: o material da loja não tem preço, custo, perda nem produção.
  const usoEConsumo = p.kind === "uso_consumo";
  // Q723: Vendedor e Caixa recebem recusa, e o quadro não aparece.
  const comprasRes = usoEConsumo ? await lerComprasDoMaterialAction(db, user, id) : null;
  const compras = comprasRes?.ok ? comprasRes.data : null;

  const sufixo = UNIDADE_BASE_SUFIXO[p.base_unit] ?? p.base_unit;
  const conteudo =
    p.content_qty != null && p.content_unit ? { qty: p.content_qty, unit: p.content_unit } : null;
  const especiesLista = EMPORIO_SPECIES.map((e) => ({ id: e.id, label: e.label }));
  const ativas = p.presentations.filter((a) => !a.archived_at);
  const nomeApresentacao = new Map(p.presentations.map((a) => [a.id, a.name]));
  // D5: conta sem segmento nenhum (nem arquivado) não vê o item na ficha.
  const segmentosRes = await listarSegmentosAction(db, user, { incluir_arquivados: true });
  const segmentosDaConta = segmentosRes.ok ? segmentosRes.data : [];

  // Q647: quem pode mudar enxerga todas as lojas, então a lista dele é a da conta.
  const podeMudarLojas = await podeMudarLojasDoProduto(db, user);
  const lojasRes = podeMudarLojas ? await listarEstabelecimentosAction(db, user) : null;
  const lojasDaConta = lojasRes?.ok ? lojasRes.data.map((l) => ({ id: l.id, name: l.name })) : [];
  // Q641: por que um produto restrito fica sem loja para mostrar (nulo: vale em todas).
  const motivoSemLoja = p.all_stores
    ? null
    : p.stores.length === 0
      ? "As lojas marcadas estão arquivadas. Este produto não aparece em nenhuma loja."
      : "Este produto não é das lojas que você acessa.";

  // Estoque por loja: as actions somam as movimentações (o saldo não é gravado).
  const estoqueRes = await saldoDoProdutoAction(db, user, id);
  const lojasEstoque = estoqueRes.ok ? estoqueRes.data.stores : [];
  // Q323: um campo por TAMANHO, montado das apresentações fechadas ATIVAS (não do saldo: tamanho
  // sem movimento também precisa aparecer). O id é o da mais antiga do tamanho, a mesma regra do servidor.
  const fechadasAtivas = await db.productPresentation.findMany({
    where: { emporio_product_id: p.id, archived_at: null, is_sealed_package: true },
    select: { id: true, name: true, base_qty: true },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
  const porTamanho = new Map<number, { id: string; nomes: string[] }>();
  for (const a of fechadasAtivas) {
    const tam = Number(a.base_qty);
    const g = porTamanho.get(tam);
    if (g) g.nomes.push(a.name);
    else porTamanho.set(tam, { id: a.id, nomes: [a.name] });
  }
  const tamanhosFechados = [...porTamanho.values()].map((g) => ({ id: g.id, name: g.nomes.join(" / ") }));
  const implantacoes = await db.stockMovement.findMany({
    where: { product_id: p.product_id, movement_type: "implantacao", canceled_at: null },
    select: { establishment_id: true },
    distinct: ["establishment_id"],
  });
  const comImplantacao = new Set(implantacoes.map((m) => m.establishment_id));
  const produtoEstoque = {
    id: p.id,
    base_unit: p.base_unit,
    separa: p.track_sealed_efetivo,
    // Q323: um campo por TAMANHO. O id é o da fechada ativa mais antiga do tamanho, o mesmo que o servidor devolve.
    fechadas: tamanhosFechados,
    usoEConsumo,
  };
  const chaveDaSaida = usoEConsumo ? "registrar_uso" : "perda";
  const podeConverter =
    podeChave &&
    !p.archived_at &&
    (p.base_unit === "saca" || p.base_unit === "fardo") &&
    conteudo !== null;

  // Composição (F2b): a receita, os candidatos a componente e as produções do produto.
  const composicaoRes = await lerComposicaoAction(db, user, id);
  const composicao = composicaoRes.ok ? composicaoRes.data : null;
  const producoesRes = await listarProducoesAction(db, user, {
    emporio_product_id: id,
    page: paginaDaUrl(paginaProdDaUrl),
    per_page: POR_PAGINA_PRODUCOES,
  });
  const producoes = producoesRes.ok ? producoesRes.data.linhas : [];
  const hrefDaProducao = (n: number) => (n > 1 ? `/emporio/produtos/${id}?pagina_prod=${n}` : `/emporio/produtos/${id}`);
  const candidatos = ehConta && !usoEConsumo
    ? (
        await db.emporioProduct.findMany({
          where: { ...NAO_E_MAQUINA, ...NAO_E_USO_E_CONSUMO, archived_at: null, id: { not: id } },
          select: { id: true, base_unit: true, product: { select: { name: true } } },
        })
      )
        .map((c) => ({ id: c.id, name: c.product.name, base_unit: c.base_unit }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    : [];
  const produtoProducao = {
    id: p.id,
    name: p.name,
    base_unit: p.base_unit,
    separa: p.track_sealed_efetivo,
    fechadas: produtoEstoque.fechadas,
  };

  return (
    <div className="space-y-8">
      <CabecalhoDaTela
        titulo={p.name}
        caminho={[{ rotulo: "Produtos", href: "/emporio/produtos" }]}
        acoes={
          podeEscrever && (
            <div className="flex flex-wrap gap-2">
              <NomeProdutoForm produtoId={p.id} nome={p.name} />
              {podeConverter && conteudo && (
                <ConverterUnidadeForm produtoId={p.id} baseUnit={p.base_unit} conteudoUnit={conteudo.unit} />
              )}
              {podeChave && (
                <ArquivarBotao
                  url={`/api/v1/emporio/products/${p.id}/archive`}
                  arquivado={!!p.archived_at}
                  rotulo="Arquivar produto"
                />
              )}
            </div>
          )
        }
      >
        {conteudo && <span>{nomeComConteudo(p.base_unit, conteudo.qty, conteudo.unit)}. </span>}
        {p.category_name}, {usoEConsumo ? "contado" : "vendido"} por{" "}
        {(UNIDADE_BASE_ROTULO[p.base_unit] ?? p.base_unit).toLowerCase()}
        {p.kind !== "venda" && (
          <Badge variant="gray" className="ml-2 align-middle">
            {NOME_DO_TIPO[p.kind]}
          </Badge>
        )}
        {p.archived_at && (
          <Badge variant="gray" className="ml-2 align-middle">
            Arquivado
          </Badge>
        )}
      </CabecalhoDaTela>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Dados comerciais</h2>
          {podeEscrever && (
            <DadosComerciaisForm
              nomesDoTipo={NOME_DO_TIPO}
              produto={p}
              podeExcecao={ehConta}
              especiesLista={especiesLista}
              segmentos={segmentosDaConta.filter((s) => !s.archived).map((s) => ({ id: s.id, name: s.name }))}
            />
          )}
        </div>
        <dl className="grid gap-3 rounded-lg border border-borda bg-superficie p-4 text-sm sm:grid-cols-2">
          <Item rotulo="Marca" valor={p.brand ?? "-"} />
          <Item rotulo="Fabricante" valor={p.manufacturer ?? "-"} />
          <Item rotulo="Código interno" valor={p.internal_code ?? "-"} />
          {!usoEConsumo && (
            <Item
              rotulo="Espécie"
              valor={p.species.length === 0 ? "-" : p.species.map((e) => EMPORIO_SPECIES_LABELS[e] ?? e).join(", ")}
            />
          )}
          {segmentosDaConta.length > 0 && (
            <Item
              rotulo="Segmentos"
              valor={
                p.segments.map((s) => (s.archived ? `${s.name} (arquivado)` : s.name)).join(", ") || "Sem segmento"
              }
            />
          )}
          <div>
            <dt className="text-texto-secundario">Lojas deste produto</dt>
            <dd className="flex flex-wrap items-center gap-2 font-medium text-texto">
              <span>
                {p.all_stores ? "Todas as lojas" : p.stores.map((l) => l.name).join(", ") || "Nenhuma"}
              </span>
              {podeMudarLojas && (lojasDaConta.length > 0 || !p.all_stores) && (
                <LojasDoProdutoForm
                  produtoIds={[p.id]}
                  nomeDoProduto={p.name}
                  inicial={p.all_stores ? null : p.stores.map((l) => l.id)}
                  lojas={lojasDaConta}
                  trigger={
                    <Button variant="outline" size="sm" aria-label="Editar lojas deste produto">
                      Editar
                    </Button>
                  }
                />
              )}
            </dd>
            {podeEscrever && !podeMudarLojas && (
              <dd className="text-xs text-texto-secundario">Só quem enxerga todas as lojas muda as lojas de um produto.</dd>
            )}
          </div>
          {conteudo && (
            <Item rotulo="Conteúdo" valor={`${textoConteudo(conteudo.qty, conteudo.unit)} por ${(UNIDADE_BASE_ROTULO[p.base_unit] ?? p.base_unit).toLowerCase()}`} />
          )}
          {!usoEConsumo && (
            <>
              <Item
                rotulo={rotuloCustoBase(p.base_unit)}
                valor={p.reference_cost == null ? "Não informado" : reaisBr(p.reference_cost)}
              />
              <Item
                rotulo="Lacrado e avulso"
                valor={
                  p.track_sealed === null
                    ? `Automático (${p.track_sealed_efetivo ? "ligado" : "desligado"})`
                    : p.track_sealed
                      ? "Ligado"
                      : "Desligado"
                }
              />
            </>
          )}
          <Item rotulo="Lote" valor={p.track_lot ? "Controlado" : "Não controlado"} />
          <Item rotulo="Validade" valor={p.track_expiry ? "Controlada" : "Não controlada"} />
          {ehGestor && !usoEConsumo && (
            <>
              <Item rotulo="Despesas do produto" valor={p.expense_pct == null ? "Padrão da loja" : pctBr(p.expense_pct)} />
              <Item rotulo="Lucro do produto" valor={p.profit_pct == null ? "Padrão da loja" : pctBr(p.profit_pct)} />
            </>
          )}
        </dl>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Apresentações</h2>
          {podeEscrever && (
            <ApresentacaoForm produtoId={p.id} baseUnit={p.base_unit} conteudo={conteudo} usoEConsumo={usoEConsumo} />
          )}
        </div>
        {p.presentations.length === 0 ? (
          <EmptyState titulo="Nenhuma apresentação">
            {usoEConsumo
              ? "Cadastre as embalagens em que o material é comprado, como a caixa e o pacote."
              : "Cadastre as formas em que o produto é vendido, como o saco fechado e o quilo avulso."}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Vale</TableHead>
                <TableHead>Embalagem</TableHead>
                {podeEscrever && <TableHead>Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.presentations.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium text-texto">
                    {a.name}
                    {a.archived_at && (
                      <Badge variant="gray" className="ml-2">
                        Arquivada
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {numeroBr(a.base_qty)} {sufixo}
                    {a.content_equivalent != null && conteudo && (
                      <span className="block text-xs text-texto-secundario">
                        {textoConteudo(a.content_equivalent, conteudo.unit)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {a.is_sealed_package ? "Fechada" : "Avulsa"}
                    {a.purchase_only && (
                      <Badge variant="gray" className="ml-2">
                        Só para compra
                      </Badge>
                    )}
                  </TableCell>
                  {podeEscrever && (
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        <ApresentacaoForm
                          produtoId={p.id}
                          baseUnit={p.base_unit}
                          conteudo={conteudo}
                          apresentacao={a}
                          usoEConsumo={usoEConsumo}
                        />
                        {podeChave && (
                          <ArquivarBotao
                            url={`/api/v1/emporio/presentations/${a.id}/archive`}
                            arquivado={!!a.archived_at}
                          />
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      {!usoEConsumo && (
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-texto">Composição</h2>
          {ehConta && (
            <ComposicaoForm
              produtoId={p.id}
              baseUnit={p.base_unit}
              composicao={composicao}
              componentes={candidatos}
            />
          )}
        </div>
        {composicao === null ? (
          <EmptyState titulo="Sem composição">
            Cadastre a receita se este produto é feito na loja a partir de outros produtos.
          </EmptyState>
        ) : (
          <div className="space-y-3 rounded-lg border border-borda bg-superficie p-4 text-sm">
            <p className="text-texto">
              Receita para{" "}
              <strong>
                {numeroBr(composicao.reference_qty)} {sufixo}
              </strong>
              {composicao.yield_pct === null ? "" : `, com rendimento de ${pctBr(composicao.yield_pct)}`}
            </p>
            <ul className="divide-y divide-borda">
              {composicao.items.map((c) => (
                <li key={c.component_emporio_product_id} className="flex justify-between gap-3 py-1.5">
                  <span className="text-texto">{c.name}</span>
                  <span className="font-medium text-texto">
                    {numeroBr(c.quantity)} {UNIDADE_BASE_SUFIXO[c.base_unit] ?? c.base_unit}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Estoque por loja</h2>
        {lojasEstoque.length === 0 ? (
          motivoSemLoja ? (
            <EmptyState titulo={motivoSemLoja} />
          ) : (
            <EmptyState
              titulo="Nenhuma loja cadastrada"
              acao={
                <Link href="/emporio/estabelecimentos" className="text-sm font-medium text-texto-marca hover:underline">
                  Ir para Lojas
                </Link>
              }
            >
              Cadastre uma loja para controlar o estoque deste produto.
            </EmptyState>
          )
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {lojasEstoque.map((l) => {
              const loja = {
                id: l.establishment_id,
                name: l.establishment_name,
                lacrado: Object.fromEntries(l.sealed.map((s) => [s.presentation_id, s.packages])),
                avulso: l.loose_qty,
                min_qty: l.min_qty,
                max_qty: l.max_qty,
              };
              const lacrado = l.sealed.filter((s) => s.packages !== 0);
              return (
                <div key={l.establishment_id} className="space-y-3 rounded-lg border border-borda bg-superficie p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium text-texto">
                      {l.establishment_name}
                      {l.needs_restock && (
                        <Badge variant="amber" className="ml-2">
                          repor
                        </Badge>
                      )}
                      {l.outside_product_stores && (
                        <Badge variant="amber" className="ml-2 whitespace-nowrap">
                          Fora das lojas do produto
                        </Badge>
                      )}
                    </h3>
                    <span className="text-lg font-semibold text-texto">
                      {numeroBr(l.total_qty)} {sufixo}
                    </span>
                  </div>
                  <dl className="grid gap-2 text-sm sm:grid-cols-2">
                    {p.track_sealed_efetivo && (
                      <>
                        <Item
                          rotulo="Lacrado"
                          valor={
                            lacrado.length === 0
                              ? "-"
                              : lacrado.map((s) => `${numeroBr(s.packages)} × ${s.name}`).join(", ")
                          }
                        />
                        <Item rotulo="Avulso" valor={`${numeroBr(l.loose_qty)} ${sufixo}`} />
                      </>
                    )}
                    {!usoEConsumo && (
                      <Item
                        rotulo={rotuloCustoBase(p.base_unit)}
                        valor={l.average_cost == null ? "-" : `${reaisBr(l.average_cost)}${l.estimated ? " (estimado)" : ""}`}
                      />
                    )}
                    <Item rotulo="Mínimo" valor={l.min_qty == null ? "-" : `${numeroBr(l.min_qty)} ${sufixo}`} />
                    <Item rotulo="Máximo" valor={l.max_qty == null ? "-" : `${numeroBr(l.max_qty)} ${sufixo}`} />
                  </dl>
                  {(["estoque_inicial", "contagem", chaveDaSaida, "producao"] as const).some((k) =>
                    pode(papel, `chave:${k}`, l.establishment_id),
                  ) || pode(papel, "gestor_da_loja", l.establishment_id) ? (
                    <div className="flex flex-wrap gap-2">
                      {!comImplantacao.has(l.establishment_id) && pode(papel, "chave:estoque_inicial", l.establishment_id) && (
                        <ImplantarForm loja={loja} produto={produtoEstoque} />
                      )}
                      {pode(papel, "chave:contagem", l.establishment_id) && (
                        <ContagemForm loja={loja} produto={produtoEstoque} />
                      )}
                      {pode(papel, `chave:${chaveDaSaida}`, l.establishment_id) &&
                        (usoEConsumo ? (
                          <UsoForm loja={loja} produto={produtoEstoque} />
                        ) : (
                          <PerdaForm loja={loja} produto={produtoEstoque} />
                        ))}
                      {pode(papel, "gestor_da_loja", l.establishment_id) && (
                        <LimitesForm loja={loja} produto={produtoEstoque} />
                      )}
                      {!usoEConsumo && composicao !== null && pode(papel, "chave:producao", l.establishment_id) && (
                        <ProduzirForm
                          loja={{ id: loja.id, name: loja.name }}
                          produto={produtoProducao}
                          composicao={composicao}
                        />
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        {podeMudarLojas && !p.all_stores && lojasEstoque.length > 0 && (
          <p className="text-sm text-texto-secundario">
            Para lançar estoque em outra loja, inclua a loja em Lojas deste produto.
          </p>
        )}
      </section>

      {producoes.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-texto">Produções</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Loja</TableHead>
                <TableHead>Quantidade</TableHead>
                <TableHead>Custo</TableHead>
                <TableHead>Situação</TableHead>
                {ehGestor && <TableHead>Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {producoes.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{DATA.format(new Date(r.created_at))}</TableCell>
                  <TableCell className="font-medium text-texto">{r.establishment_name}</TableCell>
                  <TableCell>
                    {numeroBr(r.produced_qty)} {sufixo}
                  </TableCell>
                  <TableCell>
                    {r.unit_cost == null ? "sem custo" : `${reaisBr(r.unit_cost)} por ${sufixo}`}
                    {r.estimated && (
                      <Badge variant="amber" className="ml-1">
                        estimado
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.status === "ativa" ? "green" : "gray"}>
                      {r.status === "ativa" ? "Ativa" : "Cancelada"}
                    </Badge>
                    {r.canceled_reason && (
                      <span className="block text-xs text-texto-secundario">{r.canceled_reason}</span>
                    )}
                  </TableCell>
                  {ehGestor && (
                    <TableCell>{r.status === "ativa" && <CancelarProducaoForm producaoId={r.id} />}</TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {producoesRes.ok && (
            <Paginacao
              page={producoesRes.data.page}
              perPage={producoesRes.data.per_page}
              total={producoesRes.data.total}
              hrefDe={hrefDaProducao}
            />
          )}
        </section>
      )}

      {compras && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-texto">Compras deste material</h2>
          {compras.lines.length === 0 ? (
            <EmptyState titulo="Nenhuma nota ligada a este material ainda." />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Fornecedor</TableHead>
                    <TableHead>Quantidade</TableHead>
                    <TableHead>Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {compras.lines.map((c, i) => (
                    <TableRow key={`${c.invoice_id}:${i}`}>
                      <TableCell>{dataBr(c.date)}</TableCell>
                      <TableCell className="font-medium text-texto">{c.supplier_name}</TableCell>
                      <TableCell>
                        {numeroBr(c.quantity)} {UNIDADE_BASE_SUFIXO[c.unit] ?? c.unit}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{reaisBr(c.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-sm font-semibold text-texto">
                Total dos últimos 12 meses: {reaisBr(compras.total_12m)}
              </p>
            </>
          )}
        </section>
      )}

      {!usoEConsumo && (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Preço por loja</h2>
        {p.prices.length === 0 ? (
          ativas.length > 0 && motivoSemLoja ? (
            <EmptyState titulo={motivoSemLoja} />
          ) : (
            <EmptyState
              titulo={ativas.length === 0 ? "Sem apresentação ativa" : "Nenhuma loja cadastrada"}
              acao={
                ativas.length === 0 ? undefined : (
                  <Link href="/emporio/estabelecimentos" className="text-sm font-medium text-texto-marca hover:underline">
                    Ir para Lojas
                  </Link>
                )
              }
            >
              {ativas.length === 0
                ? "Cadastre uma apresentação para poder formar preço."
                : "Cadastre uma loja para formar o preço deste produto."}
            </EmptyState>
          )
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Loja</TableHead>
                <TableHead>Apresentação</TableHead>
                <TableHead>Custo</TableHead>
                <TableHead>Despesas</TableHead>
                <TableHead>Lucro</TableHead>
                <TableHead>Sugerido</TableHead>
                <TableHead>Preço</TableHead>
                {ehGestor && <TableHead>Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.prices.map((r) => {
                const nome = nomeApresentacao.get(r.presentation_id) ?? "";
                return (
                  <TableRow key={`${r.establishment_id}:${r.presentation_id}`}>
                    <TableCell className="font-medium text-texto">{r.establishment_name}</TableCell>
                    <TableCell>{nome}</TableCell>
                    <TableCell>
                      {/* O custo único do produto, o mesmo que o sugerido usa (Q299); `cost` é só o de referência digitado. */}
                      {r.suggested_cost == null ? "sem custo" : reaisBr(r.suggested_cost)}
                      {r.suggested_cost_source && ORIGEM_DO_CUSTO_AVISO[r.suggested_cost_source] && (
                        <span className="block text-xs text-texto-secundario">
                          {ORIGEM_DO_CUSTO_AVISO[r.suggested_cost_source]}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {pctBr(r.expense_pct_efetivo)}
                      {r.expense_pct != null && <Excecao />}
                    </TableCell>
                    <TableCell>
                      {pctBr(r.profit_pct_efetivo)}
                      {r.profit_pct != null && <Excecao />}
                    </TableCell>
                    <TableCell>{r.suggested_price == null ? "-" : reaisBr(r.suggested_price)}</TableCell>
                    <TableCell>
                      {r.price == null ? (
                        <span className="text-texto-secundario">sem preço</span>
                      ) : (
                        <span className="font-medium text-texto">{reaisBr(r.price)}</span>
                      )}
                    </TableCell>
                    {ehGestor && (
                      <TableCell>
                        {pode(papel, "gestor_da_loja", r.establishment_id) && (
                          <div className="flex flex-wrap gap-2">
                            {r.price == null && <AplicarSugeridoBotao preco={r} />}
                            <PrecoForm preco={r} titulo={`${r.establishment_name}, ${nome}`} />
                          </div>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
      )}
    </div>
  );
}

function Item({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-texto-secundario">{rotulo}</dt>
      <dd className="font-medium text-texto">{valor}</dd>
    </div>
  );
}

function Excecao() {
  return (
    <Badge variant="amber" className="ml-1">
      exceção
    </Badge>
  );
}
