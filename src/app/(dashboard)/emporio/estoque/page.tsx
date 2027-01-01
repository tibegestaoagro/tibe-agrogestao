import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import {
  saldoDaLojaAction,
  estoqueConsolidadoAction,
  precisaReporAction,
} from "@/lib/actions/emporio-estoque";
import { listarSegmentosAction } from "@/lib/actions/emporio-segmentos";
import { segmentoDaUrl, fraseDoVazioDoSegmento } from "@/lib/emporio/segmentos-do-produto";
import { resumirValorEmEstoque, frasesDoQueFicaFora, notaDoValor } from "@/lib/emporio/estoque-a-custo";
import { veAPagina } from "@/lib/emporio/paginas";
import { delegates } from "@/lib/prisma-delegates";
import { lerEscopoDoCusto } from "@/lib/emporio/custos-da-loja";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { AbasDaTela } from "../_components/abas-da-tela";
import { BarraDeFiltros } from "../_components/barra-de-filtros";
import { Paginacao } from "../_components/paginacao";
import { PaginacaoDaUrl } from "../_components/paginacao-da-url";
import { lerPaginacaoDaUrl } from "../_components/paginacao-opcoes";
import { abaDoEstoque, fatiarPagina } from "@/lib/emporio/dinheiro-telas";
import { EncaminharBotao } from "../_components/encaminhar-botao";
import { SegmentoFiltro } from "../_components/segmento-filtro";
import { BotaoImprimirLista } from "../_components/botao-imprimir-lista";
import { UNIDADE_BASE_SUFIXO, numeroBr, textoLacrado, ORIGEM_DO_CUSTO_AVISO } from "../_components/formato";

/**
 * Estoque do Meu Empório (F2a, Q60 a Q71). A loja vem do seletor do topo
 * (`lerLojaDoTopo`: URL, depois cookie), então a página continua sendo server.
 * O saldo nunca é lido de um campo: as actions somam as movimentações.
 */
export default async function EstoquePage({
  searchParams,
}: {
  searchParams: Promise<{ loja?: string; aba?: string; segmento?: string; pagina?: string; por_pagina?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const params = await searchParams;
  const { loja: lojaParam } = params;
  // Q720: a aba do material é só quantidade; `abaDoEstoque` segue valendo para as outras duas.
  const aba = params.aba === "uso-e-consumo" ? "uso-e-consumo" : abaDoEstoque(params.aba);
  const { pagina, porPagina } = lerPaginacaoDaUrl(params);

  const db = await getTenantDb();
  // O Caixa não abre esta tela: só vende, recebe fiado e opera o caixa.
  if ((await papelDoEmporio(db, user)).papel === "caixa") redirect("/emporio");
  // F6b (Q120): encaminhar à Lista é do Gestor para cima, mas quem é só da loja
  // não tem a Lista de Compra, então não encaminha para ela.
  const papel = await papelDoEmporio(db, user);
  const podeEncaminhar = pode(papel, "gestor_da_loja") && !papel.soDaLoja;
  // `?loja=__todas__` (e `todas`) vêm de link antigo e contam como link sem loja: vale a do topo
  // (o cookie). Mostrar "Todas" aqui deixaria a lista em desacordo com o botão do topo.
  const daUrl = lojaParam === "__todas__" || lojaParam === "todas" ? undefined : lojaParam;
  const { lojas, loja } = await lerLojaDoTopo(db, user, daUrl);

  // Sem loja no topo, uma loja só ao alcance é a loja (tela como sempre foi); várias, a visão somada.
  const lojaAtual = loja ? (lojas.find((l) => l.id === loja) ?? null) : lojas.length === 1 ? lojas[0] : null;
  const consolidado = lojas.length > 0 && !lojaAtual;
  // A chave do custo médio (C141): no modo empresa, a coluna de custo da loja é o custo da empresa (C145).
  const custoPorEmpresa = (await lerEscopoDoCusto(delegates(db))) === "empresa";

  // O filtro de segmento é só da aba Tudo (D16); conta sem segmento não vê nada novo (D5).
  const segmentosRes = aba === "tudo" ? await listarSegmentosAction(db, user, { incluir_arquivados: true }) : null;
  const segmentos = segmentosRes?.ok ? segmentosRes.data : [];
  const temSegmento = segmentos.length > 0;
  const filtro = temSegmento ? params.segmento || undefined : undefined;
  const opts = { segment_id: segmentoDaUrl(filtro) };
  const veValor = veAPagina(papel, "/emporio/estatisticas");
  const mostraValor = veValor && filtro !== undefined;

  // Cada aba carrega só o que mostra.
  const [saldoRes, consolidadoRes, reporRes, materialRes] = await Promise.all([
    aba === "tudo" && lojaAtual ? saldoDaLojaAction(db, user, lojaAtual.id, opts) : Promise.resolve(null),
    aba === "tudo" && consolidado
      ? estoqueConsolidadoAction(db, user, { ...opts, so_lojas_do_ator: mostraValor })
      : Promise.resolve(null),
    aba === "repor" ? precisaReporAction(db, user, lojaAtual ? { establishment_id: lojaAtual.id } : {}) : Promise.resolve(null),
    // Loja a loja mesmo em "Todas": o consolidado não traz mínimo nem máximo.
    aba === "uso-e-consumo"
      ? Promise.all(
          (lojaAtual ? [lojaAtual] : lojas).map((l) => saldoDaLojaAction(db, user, l.id, { tipo: "uso_consumo" })),
        )
      : Promise.resolve([]),
  ]);
  const lojasDoMaterial = lojaAtual ? [lojaAtual] : lojas;
  const falhasDoMaterial = materialRes.flatMap((r, i) =>
    r.ok ? [] : [{ id: lojasDoMaterial[i].id, loja: lojasDoMaterial[i].name, mensagem: r.message }],
  );
  const doMaterial = materialRes
    .flatMap((r) => (r.ok ? r.data : []))
    .sort(
      (a, b) =>
        a.product_name.localeCompare(b.product_name, "pt-BR") ||
        a.establishment_name.localeCompare(b.establishment_name, "pt-BR"),
    );
  const fatiaMaterial = fatiarPagina(doMaterial, pagina, porPagina);
  const fatiaLinhas = fatiarPagina(saldoRes?.ok ? saldoRes.data : [], pagina, porPagina);
  const fatiaConsolidadas = fatiarPagina(consolidadoRes?.ok ? consolidadoRes.data : [], pagina, porPagina);
  const fatiaRepor = fatiarPagina(reporRes?.ok ? reporRes.data : [], pagina, porPagina);
  const linhas = fatiaLinhas.linhas;
  const linhasConsolidadas = fatiaConsolidadas.linhas;
  const repor = fatiaRepor.linhas;
  // D15: o pé soma o filtro inteiro, antes de fatiar a página.
  const resumo = mostraValor
    ? resumirValorEmEstoque(lojaAtual ? (saldoRes?.ok ? saldoRes.data : []) : consolidadoRes?.ok ? consolidadoRes.data : [])
    : null;
  const vazioDoFiltro = filtro ? fraseDoVazioDoSegmento(filtro) : "";

  const daFolha = new URLSearchParams();
  if (lojaAtual) daFolha.set("loja", lojaAtual.id);
  if (filtro) daFolha.set("segmento", filtro);
  const consultaDaFolha = daFolha.toString();
  const hrefDaFolha = `/emporio/imprimir/estoque${consultaDaFolha ? `?${consultaDaFolha}` : ""}`;

  function hrefDe(n: number): string {
    const p = new URLSearchParams();
    if (aba !== "repor") p.set("aba", aba);
    if (filtro) p.set("segmento", filtro);
    if (porPagina !== 20) p.set("por_pagina", String(porPagina));
    if (n > 1) p.set("pagina", String(n));
    const texto = p.toString();
    return texto ? `/emporio/estoque?${texto}` : "/emporio/estoque";
  }
  // Trocar de aba larga a `pagina`; o tamanho da página fica. A loja é a do topo (cookie).
  function hrefAba(novaAba: string): string {
    const p = new URLSearchParams();
    if (novaAba !== "repor") {
      p.set("aba", novaAba);
      if (filtro) p.set("segmento", filtro);
    }
    if (porPagina !== 20) p.set("por_pagina", String(porPagina));
    const texto = p.toString();
    return texto ? `/emporio/estoque?${texto}` : "/emporio/estoque";
  }

  return (
    <div className="space-y-8">
      <CabecalhoDaTela
        titulo="Estoque"
        ajuda={
          aba === "uso-e-consumo"
            ? "O saldo de cada loja, só em quantidade. Para dar entrada, lance a nota com o destino Uso e consumo e escolha o Material."
            : "O saldo de cada loja, somado das entradas e saídas. Para dar entrada, registre uma compra."
        }
        acoes={temSegmento && veValor && lojas.length > 0 ? <BotaoImprimirLista href={hrefDaFolha} /> : undefined}
      />

      {lojas.length === 0 ? (
        <EmptyState
          titulo="Nenhuma loja cadastrada"
          acao={
            <Link href="/emporio/estabelecimentos" className="text-sm font-medium text-texto-marca hover:underline">
              Ir para Lojas
            </Link>
          }
        >
          Cadastre uma loja para controlar o estoque dela.
        </EmptyState>
      ) : (
        <>
          <AbasDaTela
            rotulo="Abas do Estoque"
            atual={aba}
            abas={[
              { valor: "repor", rotulo: "Precisa repor", href: hrefAba("repor") },
              { valor: "tudo", rotulo: "Tudo", href: hrefAba("tudo") },
              { valor: "uso-e-consumo", rotulo: "Uso e consumo", href: hrefAba("uso-e-consumo") },
            ]}
          />

          <BarraDeFiltros
            // No slot `busca` a linha ocupa a largura toda: em `filtros`, sozinho, ele encolhe no celular.
            busca={
              temSegmento ? (
                <div className="w-full space-y-1 sm:w-52 [&_button[role=combobox]]:w-full">
                  <Label htmlFor="filtro-segmento">Segmento</Label>
                  <SegmentoFiltro segmentos={segmentos} segmento={filtro ?? ""} />
                </div>
              ) : undefined
            }
            ajustes={<PaginacaoDaUrl porPagina={porPagina} chavePorPagina="por_pagina" chavePagina="pagina" />}
          />

          {aba === "repor" && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-texto">Precisa repor</h2>
            {fatiaRepor.total === 0 ? (
              <EmptyState titulo="Nada abaixo do mínimo">
                Defina o mínimo de cada produto na tela dele (Estoque por loja) para ser avisado aqui.
              </EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    {!lojaAtual && <TableHead>Loja</TableHead>}
                    <TableHead>Produto</TableHead>
                    <TableHead>Saldo</TableHead>
                    <TableHead>Mínimo</TableHead>
                    <TableHead>Sugestão</TableHead>
                    {podeEncaminhar && <TableHead>Ações</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {repor.map((r) => {
                    const sufixo = UNIDADE_BASE_SUFIXO[r.base_unit] ?? r.base_unit;
                    return (
                      <TableRow key={`${r.establishment_id}:${r.emporio_product_id}`}>
                        {!lojaAtual && <TableCell>{r.establishment_name}</TableCell>}
                        <TableCell className="font-medium text-texto">
                          <Link href={`/emporio/produtos/${r.emporio_product_id}`} className="hover:underline">
                            {r.product_name}
                          </Link>
                        </TableCell>
                        <TableCell>
                          {numeroBr(r.total_qty)} {sufixo}
                        </TableCell>
                        <TableCell>
                          {r.min_qty == null ? "-" : `${numeroBr(r.min_qty)} ${sufixo}`}
                        </TableCell>
                        <TableCell>
                          {r.suggested_qty == null ? (
                            <span className="text-texto-secundario">sem máximo</span>
                          ) : (
                            `${numeroBr(r.suggested_qty)} ${sufixo}`
                          )}
                        </TableCell>
                        {podeEncaminhar && (
                          <TableCell>
                            <EncaminharBotao
                              establishmentId={r.establishment_id}
                              produtoId={r.emporio_product_id}
                              baseUnit={r.base_unit}
                              sugestao={r.suggested_qty}
                              titulo={`${r.establishment_name}, ${r.product_name}`}
                            />
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            <Paginacao page={fatiaRepor.pagina} perPage={porPagina} total={fatiaRepor.total} hrefDe={hrefDe} />
          </section>
          )}

          {aba === "uso-e-consumo" && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-texto">{lojaAtual ? lojaAtual.name : "Todas as lojas"}</h2>
              {falhasDoMaterial.map((f) => (
                <p key={f.id} role="alert" className="text-sm text-perigo-tinta">
                  {f.loja}: {f.mensagem}
                </p>
              ))}
              {fatiaMaterial.total === 0 ? (
                falhasDoMaterial.length === 0 && <EmptyState titulo="Nenhum material de uso e consumo cadastrado." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Produto</TableHead>
                      <TableHead>Loja</TableHead>
                      <TableHead>Saldo</TableHead>
                      <TableHead>Mínimo</TableHead>
                      <TableHead>Máximo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fatiaMaterial.linhas.map((l) => {
                      const sufixo = UNIDADE_BASE_SUFIXO[l.base_unit] ?? l.base_unit;
                      return (
                        <TableRow key={`${l.establishment_id}:${l.emporio_product_id}`}>
                          <TableCell className="font-medium text-texto">
                            <Link href={`/emporio/produtos/${l.emporio_product_id}`} className="hover:underline">
                              {l.product_name}
                            </Link>
                            {l.needs_restock && (
                              <Badge variant="amber" className="ml-2 whitespace-nowrap">
                                Abaixo do mínimo
                              </Badge>
                            )}
                            {l.outside_product_stores && (
                              <Badge variant="amber" className="ml-2 whitespace-nowrap">
                                Fora das lojas do produto
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>{l.establishment_name}</TableCell>
                          <TableCell>
                            {numeroBr(l.total_qty)} {sufixo}
                          </TableCell>
                          <TableCell>{l.min_qty == null ? "-" : `${numeroBr(l.min_qty)} ${sufixo}`}</TableCell>
                          <TableCell>{l.max_qty == null ? "-" : `${numeroBr(l.max_qty)} ${sufixo}`}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
              <Paginacao page={fatiaMaterial.pagina} perPage={porPagina} total={fatiaMaterial.total} hrefDe={hrefDe} />
            </section>
          )}

          {aba === "tudo" && (consolidado ? (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-texto">
                {mostraValor ? "Todas as minhas lojas" : "Todas as lojas"}
              </h2>
              {fatiaConsolidadas.total === 0 ? (
                filtro ? (
                  <EmptyState titulo={vazioDoFiltro} />
                ) : (
                  <EmptyState titulo="Sem estoque lançado">
                    Registre uma compra ou lance o estoque inicial na tela do produto.
                  </EmptyState>
                )
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Produto</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead>Lacrado</TableHead>
                      <TableHead>Avulso</TableHead>
                      <TableHead>Custo médio</TableHead>
                      {mostraValor && <TableHead>Valor</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {linhasConsolidadas.map((c) => {
                      const sufixo = UNIDADE_BASE_SUFIXO[c.base_unit] ?? c.base_unit;
                      return (
                        <TableRow key={c.emporio_product_id}>
                          <TableCell className="font-medium text-texto">
                            <Link href={`/emporio/produtos/${c.emporio_product_id}`} className="hover:underline">
                              {c.product_name}
                            </Link>
                          </TableCell>
                          <TableCell>
                            {numeroBr(c.total_qty)} {sufixo}
                          </TableCell>
                          <TableCell>{textoLacrado(c.sealed)}</TableCell>
                          <TableCell>{`${numeroBr(c.loose_qty)} ${sufixo}`}</TableCell>
                          <TableCell>
                            {c.average_cost == null ? "-" : `${reaisBr(c.average_cost)} por ${sufixo}`}
                            {c.estimated && <EstimadoSelo />}
                          </TableCell>
                          {mostraValor && <CelulaDoValor valor={c.stock_value} nota={notaDoValor(c)} />}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
              {resumo && fatiaConsolidadas.total > 0 && <PeDoValor resumo={resumo} semSegmento={filtro === "sem"} />}
              <Paginacao page={fatiaConsolidadas.pagina} perPage={porPagina} total={fatiaConsolidadas.total} hrefDe={hrefDe} />
            </section>
          ) : (
            lojaAtual && (
              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-texto">{lojaAtual.name}</h2>
                {fatiaLinhas.total === 0 ? (
                  filtro ? (
                    <EmptyState titulo={vazioDoFiltro} />
                  ) : (
                    <EmptyState titulo="Sem estoque lançado nesta loja">
                      Registre uma compra, ou lance o estoque inicial na tela do produto. Se a loja não aparecer na tela
                      dele, inclua a loja em Lojas deste produto.
                    </EmptyState>
                  )
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Produto</TableHead>
                        <TableHead>Total</TableHead>
                        <TableHead>Lacrado</TableHead>
                        <TableHead>Avulso</TableHead>
                        <TableHead>{custoPorEmpresa ? "Custo médio da empresa" : "Custo"}</TableHead>
                        {mostraValor && <TableHead>Valor</TableHead>}
                        <TableHead>Mínimo</TableHead>
                        <TableHead>Máximo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {linhas.map((l) => {
                        const sufixo = UNIDADE_BASE_SUFIXO[l.base_unit] ?? l.base_unit;
                        return (
                          <TableRow key={l.emporio_product_id}>
                            <TableCell className="font-medium text-texto">
                              <Link href={`/emporio/produtos/${l.emporio_product_id}`} className="hover:underline">
                                {l.product_name}
                              </Link>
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
                            </TableCell>
                            <TableCell>
                              {numeroBr(l.total_qty)} {sufixo}
                            </TableCell>
                            <TableCell>{textoLacrado(l.sealed)}</TableCell>
                            <TableCell>{`${numeroBr(l.loose_qty)} ${sufixo}`}</TableCell>
                            <TableCell>
                              {/* Um custo só (Q299): o médio com estoque; sem estoque, a última compra. */}
                              {l.suggested_cost == null ? "-" : `${reaisBr(l.suggested_cost)} por ${sufixo}`}
                              {l.estimated && <EstimadoSelo />}
                              {l.suggested_cost_source && ORIGEM_DO_CUSTO_AVISO[l.suggested_cost_source] && (
                                <span className="block text-xs text-texto-secundario">
                                  {ORIGEM_DO_CUSTO_AVISO[l.suggested_cost_source]}
                                </span>
                              )}
                            </TableCell>
                            {mostraValor && <CelulaDoValor valor={l.stock_value} />}
                            <TableCell>{l.min_qty == null ? "-" : numeroBr(l.min_qty)}</TableCell>
                            <TableCell>{l.max_qty == null ? "-" : numeroBr(l.max_qty)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
                {resumo && fatiaLinhas.total > 0 && <PeDoValor resumo={resumo} semSegmento={filtro === "sem"} />}
                <Paginacao page={fatiaLinhas.pagina} perPage={porPagina} total={fatiaLinhas.total} hrefDe={hrefDe} />
              </section>
            )
          ))}
        </>
      )}
    </div>
  );
}

function CelulaDoValor({ valor, nota }: { valor: number | null; nota?: string | null }) {
  return (
    <TableCell>
      <span className="whitespace-nowrap">{valor == null ? "-" : reaisBr(valor)}</span>
      {nota && <span className="block min-w-40 text-xs text-texto-secundario">{nota}</span>}
    </TableCell>
  );
}

function PeDoValor({
  resumo,
  semSegmento,
}: {
  resumo: ReturnType<typeof resumirValorEmEstoque>;
  semSegmento: boolean;
}) {
  const de = semSegmento ? "dos produtos sem segmento" : "do segmento";
  const produtos = `${resumo.products} ${resumo.products === 1 ? "produto" : "produtos"}`;
  return (
    <div className="space-y-1 text-sm">
      <p className="font-semibold text-texto">
        Valor em estoque {de}, em {produtos}: {resumo.value === null ? "sem valor a somar" : reaisBr(resumo.value)}
      </p>
      {frasesDoQueFicaFora(resumo).map((f) => (
        <p key={f} className="text-texto-secundario">
          {f}
        </p>
      ))}
    </div>
  );
}

function EstimadoSelo() {
  return (
    <Badge variant="amber" className="ml-2">
      estimado
    </Badge>
  );
}
