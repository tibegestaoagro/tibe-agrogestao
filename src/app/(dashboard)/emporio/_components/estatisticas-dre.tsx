import Link from "next/link";
import type { TenantPrismaClient } from "@/lib/prisma";
import { reaisBr } from "@/lib/numero-br";
import { lerComparacaoDaDreAction, lerDreAction, lerOrigemDaLinhaDaDreAction, type ComparacaoView, type OrigemDaDreView } from "@/lib/actions/emporio-dre";
import { LINHAS_DE_CAIXA, type DreLine, type DreView } from "@/lib/emporio/dre";
import type { LinhaComparada } from "@/lib/emporio/dre-comparacao";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BotaoImprimir } from "@/components/emporio/impresso/botao-imprimir";
import { DreExportar } from "./dre-exportar";
import { enderecoDaDre, type FiltroDaDre } from "./dre-endereco";
import { mesBr } from "./meses";
import { pctBr } from "./formato";

/** C127: a nota que explica por que a DRE e o quadro da aba Resultado diferem. */
export const NOTA_DA_DRE = "A DRE conta todas as despesas pelo subcentro. O quadro da aba Resultado conta só as despesas fixas, por isso os resultados diferem.";

/** As linhas de competência que têm uma lista de origem (as outras são resultado calculado). */
const LINHAS_COM_ORIGEM_DE_COMPETENCIA = new Set([
  "valor_bruto",
  "descontos",
  "devolucoes",
  "valor_vendido",
  "receita_liquida",
  "cmv",
  "despesas_variaveis",
  "outras_receitas",
  "receitas_sem_classificacao",
  "perdas",
  "despesas_fixas",
  "sem_classificacao",
  "depreciacao",
  "resultado_financeiro",
  "tributos",
]);

/** Linhas que fecham uma conta: em negrito, para o olho achar os resultados. */
const LINHAS_DE_RESULTADO = new Set([
  "valor_vendido",
  "receita_liquida",
  "lucro_bruto",
  "contribuicao",
  "ebitda",
  "resultado_operacional",
  "antes_dos_tributos",
  "lucro_liquido",
  "resultado_caixa",
]);

const NUMERO_PP = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const ESCOPO_POR_EXTENSO = { consolidada: "consolidada", empresa: "da empresa", loja: "da loja" } as const;

const NOME_DO_TIPO: Record<string, string> = {
  venda: "Venda",
  devolucao: "Devolução",
  lancamento: "Lançamento",
  conferencia: "Conferência de caixa",
  entrega: "Entrega de dinheiro",
  perda: "Perda",
  transferencia: "Transferência",
  movimento: "Movimento de dinheiro",
  cartao: "Cartão",
};

/**
 * A aba DRE das Estatísticas (C127): as linhas da DRE do escopo e do período escolhidos, em competência ou em caixa.
 * Lacunas no topo; valor sem informação escrito "não informado", nunca R$ 0,00; despesas que abrem nos subcentros;
 * cada valor abre a lista da origem embaixo (`origem` na URL, lida aqui pelo servidor, sem chamada do navegador).
 */
export async function EstatisticasDre({
  db,
  user,
  filtro,
  nomeDoEscopo,
  origem,
  centro,
}: {
  db: TenantPrismaClient;
  user: Parameters<typeof lerDreAction>[1];
  filtro: FiltroDaDre;
  /** "Empresa X", "Loja Y" ou vazio na consolidada. */
  nomeDoEscopo: string;
  origem: string;
  centro: string;
}) {
  const id = filtro.escopo === "empresa" ? filtro.empresa : filtro.escopo === "loja" ? filtro.loja : undefined;
  const entrada = { scope: filtro.escopo, id, from: filtro.mesDe, to: filtro.mesAte, regime: filtro.regime };
  if (filtro.escopo !== "consolidada" && !id) {
    return <EmptyState titulo="Escolha o que a DRE mostra">Escolha {filtro.escopo === "empresa" ? "uma empresa" : "uma loja"} no filtro acima.</EmptyState>;
  }

  // Com "Comparar com", uma leitura só traz a base e o comparado. Se o servidor recusa a comparação (período livre
  // além de 12 meses, safra comprida demais), a recusa aparece no topo e a DRE da base segue sem comparação.
  let comparacao: ComparacaoView | null = null;
  let recusaDaComparacao: string | null = null;
  if (filtro.comparar) {
    const pedido = {
      ...entrada,
      compare: filtro.comparar,
      ...(filtro.comparar === "periodo" ? { compare_from: filtro.compDe, compare_to: filtro.compAte } : {}),
      ...(filtro.comparar === "safra" ? { harvest_id: filtro.safra } : {}),
      ...(filtro.comparar === "escopo" ? { compare_scope: filtro.compEscopo, compare_id: filtro.compId } : {}),
    };
    const rc = await lerComparacaoDaDreAction(db, user, pedido);
    if (rc.ok) comparacao = rc.data;
    else recusaDaComparacao = rc.message;
  }

  const res = comparacao ? ({ ok: true, data: comparacao.base } as const) : await lerDreAction(db, user, entrada);
  if (!res.ok) return <EmptyState titulo="Não foi possível calcular a DRE">{res.message}</EmptyState>;
  const view = res.data;
  const comparadas = new Map((comparacao?.linhas ?? []).map((l) => [l.key, l]));
  const pctDoComparado = (key: string): number | null => comparacao?.comparado.lines.find((l) => l.key === key)?.pct ?? null;
  const colunas = comparacao ? 7 : 3;

  const podeAbrir = (linha: string) =>
    filtro.regime === "caixa" ? (LINHAS_DE_CAIXA as readonly string[]).includes(linha) : LINHAS_COM_ORIGEM_DE_COMPETENCIA.has(linha);

  const origemLida = origem && podeAbrir(origem) ? await lerOrigemDaLinhaDaDreAction(db, user, { ...entrada, line: origem, ...(centro ? { cost_center_id: centro } : {}) }) : null;

  const periodo = filtro.mesDe === filtro.mesAte ? mesBr(filtro.mesDe) : `${mesBr(filtro.mesDe)} a ${mesBr(filtro.mesAte)}`;
  const titulo = `DRE ${filtro.regime === "caixa" ? "de caixa" : "de competência"} ${ESCOPO_POR_EXTENSO[filtro.escopo]}${nomeDoEscopo ? ` ${nomeDoEscopo}` : ""}, ${periodo}`;
  const entreEmpresas = view.lines.find((l) => l.key === "entre_empresas");
  const linhasDoResultado = view.lines.filter((l) => l.key !== "entre_empresas");
  const haMarcadas = view.lines.some((l) => l.sem_deducoes);
  const hrefDaLinha = (linha: string, centroId?: string) => enderecoDaDre(filtro, { linha, centro: centroId });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-texto" data-dre-titulo>
            {titulo}
          </h2>
          <p className="max-w-3xl text-sm text-texto-secundario" data-dre-nota>
            {NOTA_DA_DRE}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <BotaoImprimir />
          <DreExportar view={view} comparacao={comparacao ?? undefined} nomeDoArquivo={`dre-${filtro.regime}-${filtro.mesDe}-${filtro.mesAte}${comparacao ? "-comparada" : ""}.csv`} />
        </div>
      </div>

      {recusaDaComparacao && (
        <p role="alert" className="rounded-lg border border-perigo-tinta/30 bg-perigo-suave p-3 text-sm text-perigo-tinta" data-dre-comparacao-recusa>
          Não foi possível comparar: {recusaDaComparacao}
        </p>
      )}

      {comparacao && (
        <section aria-label="Comparação" className="space-y-2" data-dre-comparacao>
          <p className="text-sm font-medium text-texto" data-dre-comparado-rotulo>
            Comparado com {comparacao.comparado_rotulo}
          </p>
          {comparacao.avisos.length > 0 && (
            <ul className="list-disc space-y-1 rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-4 pl-8 text-sm text-atencao-tinta" data-dre-avisos>
              {comparacao.avisos.map((a) => (
                <li key={a.key} data-aviso={a.key}>
                  {a.message}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Lacunas view={view} />

      <section aria-label="Linhas da DRE">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Linha</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="text-right">{filtro.regime === "caixa" ? "% das entradas" : "% do valor vendido"}</TableHead>
              {comparacao && (
                <>
                  <TableHead className="text-right">Comparado</TableHead>
                  <TableHead className="text-right">Variação R$</TableHead>
                  <TableHead className="text-right">Variação %</TableHead>
                  <TableHead className="text-right">p.p.</TableHead>
                </>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhasDoResultado.map((l) => (
              <LinhaDaDre key={l.key} linha={l} abre={podeAbrir(l.key)} hrefDaLinha={hrefDaLinha} forte={LINHAS_DE_RESULTADO.has(l.key)} comp={comparacao ? comparadas.get(l.key) : undefined} pctComparado={pctDoComparado(l.key)} />
            ))}
            {entreEmpresas && (
              <>
                <TableRow className="border-t-2 border-borda-forte" data-separador="fora-do-resultado">
                  <TableCell colSpan={colunas} className="pt-4 text-xs font-medium uppercase tracking-wide text-texto-secundario">
                    Fora do resultado
                  </TableCell>
                </TableRow>
                <LinhaDaDre linha={entreEmpresas} abre={podeAbrir(entreEmpresas.key)} hrefDaLinha={hrefDaLinha} forte={false} comp={comparacao ? comparadas.get(entreEmpresas.key) : undefined} pctComparado={pctDoComparado(entreEmpresas.key)} />
              </>
            )}
          </TableBody>
        </Table>
      </section>

      {haMarcadas && (
        <p className="text-sm text-texto-secundario" data-dre-legenda>
          Linhas com a marca &quot;sem a dedução&quot; foram calculadas sem a dedução sobre a venda, que ainda não está informada. Informe a
          dedução em Configurações, na seção Resultados.
        </p>
      )}

      {view.markup.factor !== null && view.markup.pct !== null && (
        <p className="text-sm text-texto-secundario" data-dre-markup>
          Markup: fator {view.markup.factor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ({pctBr(view.markup.pct)} sobre o custo).
          {comparacao && comparacao.markup_var_pp !== null && ` Contra o comparado: ${pctBr(comparacao.markup_var_pp)} em pontos percentuais.`}
        </p>
      )}

      {origemLida && <Origem linha={view.lines.find((l) => l.key === origem)} origem={origemLida} centro={centro} hrefFechar={enderecoDaDre(filtro)} />}
    </div>
  );
}

function Lacunas({ view }: { view: DreView }) {
  if (view.gaps.length === 0) return null;
  return (
    <section aria-label="Lacunas da DRE" className="rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-4 text-sm text-atencao-tinta" data-dre-lacunas>
      <h3 className="font-semibold">O que falta para esta DRE ficar completa</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {view.gaps.map((g, i) => (
          <li key={`${g.key}-${i}`}>
            {g.message}
            {g.count !== undefined && ` (${g.count} ${g.count === 1 ? "item" : "itens"}${g.total !== undefined ? `, ${reaisBr(g.total)}` : ""})`}
          </li>
        ))}
      </ul>
    </section>
  );
}

function LinhaDaDre({
  linha,
  abre,
  hrefDaLinha,
  forte,
  comp,
  pctComparado,
}: {
  linha: DreLine;
  abre: boolean;
  hrefDaLinha: (linha: string, centro?: string) => string;
  forte: boolean;
  /** A linha comparada; ausente quando a tela não compara. */
  comp?: LinhaComparada;
  /** O percentual da mesma linha no período comparado: diz se a linha tem percentual quando só um lado o traz. */
  pctComparado: number | null;
}) {
  const naoInformado = <span className="font-normal italic text-texto-secundario">não informado</span>;
  const semBase = <span className="font-normal italic text-texto-secundario">sem base</span>;
  const subcentros = linha.cost_centers ?? [];
  const peso = forte ? "font-semibold" : "";
  const marca = linha.sem_deducoes && (
    <Badge variant="amber" className="ml-2 align-middle" data-sem-deducoes>
      sem a dedução
    </Badge>
  );
  return (
    <TableRow data-linha={linha.key}>
      <TableCell className={`align-top text-texto ${peso}`}>
        {subcentros.length > 0 ? (
          <details className="group">
            <summary className="cursor-pointer list-none rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="mr-1 inline-block text-texto-secundario transition-transform group-open:rotate-90">
                ›
              </span>
              {linha.label}
              {marca}
            </summary>
            <ul className="mt-2 space-y-1 border-l border-borda pl-3 font-normal" data-subcentros={linha.key}>
              {subcentros.map((c) => (
                <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm text-texto-secundario">
                  <span>{c.parent_name ? `${c.parent_name} › ${c.name}` : c.name}</span>
                  {abre ? (
                    <Link href={hrefDaLinha(linha.key, c.id)} className="font-medium text-primaria-tinta hover:underline" data-valor-do-centro={c.id}>
                      {reaisBr(c.amount)}
                    </Link>
                  ) : (
                    <span>{reaisBr(c.amount)}</span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <>
            {linha.label}
            {marca}
          </>
        )}
      </TableCell>
      <TableCell className={`whitespace-nowrap text-right align-top ${peso}`} data-valor>
        {linha.amount === null ? (
          <span className="font-normal italic text-texto-secundario">não informado</span>
        ) : abre ? (
          <Link href={hrefDaLinha(linha.key)} className="text-primaria-tinta hover:underline">
            {reaisBr(linha.amount)}
          </Link>
        ) : (
          <span className="text-texto">{reaisBr(linha.amount)}</span>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap text-right align-top text-texto-secundario" data-pct>
        {linha.pct === null ? "" : pctBr(linha.pct)}
      </TableCell>
      {comp && (
        <>
          <TableCell className={`whitespace-nowrap text-right align-top ${peso}`} data-comparado>
            {comp.comparado === null ? naoInformado : <span className="text-texto">{reaisBr(comp.comparado)}</span>}
          </TableCell>
          <TableCell className={`whitespace-nowrap text-right align-top ${peso}`} data-var-valor>
            {comp.var_valor === null ? naoInformado : <span className="text-texto">{reaisBr(comp.var_valor)}</span>}
          </TableCell>
          <TableCell className={`whitespace-nowrap text-right align-top ${peso}`} data-var-pct>
            {comp.var_pct !== null ? <span className="text-texto">{pctBr(comp.var_pct)}</span> : comp.var_valor === null ? naoInformado : semBase}
          </TableCell>
          <TableCell className="whitespace-nowrap text-right align-top text-texto-secundario" data-var-pp>
            {comp.var_pp !== null ? `${NUMERO_PP.format(comp.var_pp)} p.p.` : linha.pct !== null || pctComparado !== null ? naoInformado : ""}
          </TableCell>
        </>
      )}
    </TableRow>
  );
}

function Origem({ linha, origem, centro, hrefFechar }: { linha: DreLine | undefined; origem: Awaited<ReturnType<typeof lerOrigemDaLinhaDaDreAction>>; centro: string; hrefFechar: string }) {
  const nomeDoCentro = centro ? linha?.cost_centers?.find((c) => c.id === centro)?.name : undefined;
  const rotulo = `${linha?.label.replace(/^\((?:[-+]|\+\/-)\)\s*/, "") ?? "Linha"}${nomeDoCentro ? `: ${nomeDoCentro}` : ""}`;
  return (
    <section id="origem-da-dre" aria-label="Origem do valor" className="scroll-mt-4 space-y-3 rounded-lg border border-borda bg-superficie p-4" data-dre-origem={linha?.key}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-base font-semibold text-texto">Origem: {rotulo}</h3>
        <Link href={hrefFechar} className="text-sm font-medium text-primaria-tinta hover:underline print:hidden">
          Fechar a origem
        </Link>
      </div>
      {!origem.ok ? (
        <EmptyState titulo="Não foi possível abrir a origem" compacto>
          {origem.message}
        </EmptyState>
      ) : origem.data.items.length === 0 ? (
        <EmptyState titulo="Nada a listar" compacto>
          Esta linha não tem itens no período.
        </EmptyState>
      ) : (
        <OrigemTabela dados={origem.data} />
      )}
    </section>
  );
}

function OrigemTabela({ dados }: { dados: OrigemDaDreView }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-texto-secundario">
        {dados.truncated ? `Mostrando ${dados.items.length} de ${dados.total_count} itens.` : `${dados.total_count} ${dados.total_count === 1 ? "item" : "itens"}.`}
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Data</TableHead>
            <TableHead>O que é</TableHead>
            <TableHead className="text-right">Valor</TableHead>
            <TableHead className="print:hidden">
              <span className="sr-only">Abrir</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {dados.items.map((i) => (
            <TableRow key={`${i.kind}-${i.id}`} data-origem-item={i.kind}>
              <TableCell className="whitespace-nowrap">{dataBr(i.date)}</TableCell>
              <TableCell>
                <span className="text-texto-secundario">{NOME_DO_TIPO[i.kind] ?? i.kind}: </span>
                {i.description}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right">{reaisBr(i.amount)}</TableCell>
              <TableCell className="whitespace-nowrap text-right print:hidden">
                {i.href && (
                  <Link href={i.href} className="font-medium text-primaria-tinta hover:underline">
                    Abrir
                  </Link>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
