import type { TenantPrismaClient } from "@/lib/prisma";
import { reaisBr } from "@/lib/numero-br";
import { delegates } from "@/lib/prisma-delegates";
import { lerEscopoDoCusto } from "@/lib/emporio/custos-da-loja";
import { lerEstoqueDoPeriodoAction, type EstoqueDoPeriodoView, type LinhaDeEstoqueView } from "@/lib/actions/emporio-estoque-resultado";
import type { TotalDeEstoque } from "@/lib/emporio/estoque-a-custo";
import type { DreGap } from "@/lib/emporio/dre";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BotaoImprimir } from "@/components/emporio/impresso/botao-imprimir";
import { UNIDADE_BASE_SUFIXO, numeroBr, pctBr } from "./formato";
import { TabelaDeParados } from "./tabela-de-parados";

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const reais4 = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const semaforo = (n: number) => (n < 0 ? "text-perigo-tinta" : "");
const vezes = (n: number) => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} vezes`;

function Ausente({ texto }: { texto: string }) {
  return <span className="font-normal italic text-texto-secundario">{texto}</span>;
}

function Pct({ n }: { n: number | null }) {
  return n === null ? <Ausente texto="sem base" /> : <>{pctBr(n)}</>;
}

function Vezes({ n }: { n: number | null }) {
  return n === null ? <Ausente texto="sem base" /> : <>{vezes(n)}</>;
}

/**
 * A aba Estoque das Estatísticas (C138, C139, C140): o estoque a custo com os índices sobre ele e a cobertura em dias,
 * e os produtos sem vendas. O saldo é o de HOJE; as vendas, o CMV e o lucro são do período do filtro do topo.
 * Saldo zerado, saldo negativo e custo ausente aparecem como selo, nunca como R$ 0,00 no valor (A17).
 */
export async function EstatisticasEstoque({
  db,
  user,
  de,
  ate,
  loja,
  empresa,
  seletorDeEmpresa,
}: {
  db: TenantPrismaClient;
  user: Parameters<typeof lerEstoqueDoPeriodoAction>[1];
  de: string;
  ate: string;
  /** Vazio: todas as lojas ao alcance. */
  loja: string;
  /** Vazio: todas as empresas. Só vale sem loja. */
  empresa: string;
  seletorDeEmpresa: React.ReactNode;
}) {
  const res = await lerEstoqueDoPeriodoAction(db, user, {
    from: de,
    to: ate,
    ...(loja ? { establishment_id: loja } : empresa ? { company_id: empresa } : {}),
  });
  if (!res.ok) return <EmptyState titulo="Não foi possível calcular o estoque">{res.message}</EmptyState>;
  const view = res.data;
  const varias = view.por_loja.length > 1;

  return (
    <div className="space-y-5">
      {seletorDeEmpresa}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-texto" data-estoque-titulo>
          Estoque a custo, {dataBr(view.periodo.from)} a {dataBr(view.periodo.to)}
        </h2>
        <div className="flex flex-wrap gap-2 print:hidden">
          <BotaoImprimir />
        </div>
      </div>

      <Lacunas gaps={view.gaps} />

      {view.linhas.length === 0 ? (
        <EmptyState titulo="Nenhum produto com estoque ou venda">O estoque aparece aqui quando houver saldo ou venda no período.</EmptyState>
      ) : (
        <>
          <Totais view={view} />
          <TabelaDeLinhas linhas={view.linhas} varias={varias} custoPorEmpresa={(await lerEscopoDoCusto(delegates(db))) === "empresa"} />
        </>
      )}

      <section aria-label="Sem vendas" className="space-y-3" data-estoque-sem-vendas>
        <h3 className="text-base font-semibold text-texto">Sem vendas</h3>
        <p className="text-sm text-texto-secundario">Têm preço na loja, estoque positivo hoje e não venderam nada no período.</p>
        {view.sem_vendas.length === 0 ? (
          <EmptyState compacto titulo="Nenhum produto sem vendas">Tudo o que tem preço e estoque vendeu pelo menos uma vez no período.</EmptyState>
        ) : (
          <TabelaDeParados itens={view.sem_vendas} varias={varias} rotulo="Produtos sem vendas" />
        )}
      </section>

      <p className="text-sm text-texto-secundario">
        O estoque é o de hoje, a custo médio; as vendas, o CMV e o lucro são do período. Os índices sobre o estoque dividem o resultado do período pelo valor do
        estoque de hoje. A cobertura diz em quantos dias o estoque de hoje acaba se as vendas seguirem na média do período: não é previsão nem sugestão de
        compra.
      </p>
    </div>
  );
}

function Lacunas({ gaps }: { gaps: DreGap[] }) {
  if (gaps.length === 0) return null;
  return (
    <section aria-label="Lacunas do estoque" className="rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-4 text-sm text-atencao-tinta" data-estoque-lacunas>
      <h3 className="font-semibold">O que falta para este estoque ficar completo</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {gaps.map((g, i) => (
          <li key={`${g.key}-${i}`}>{g.message}</li>
        ))}
      </ul>
    </section>
  );
}

function Contagens({ t }: { t: TotalDeEstoque }) {
  const partes = [
    t.zerados > 0 ? `${t.zerados} zerado${t.zerados === 1 ? "" : "s"}` : "",
    t.negativos > 0 ? `${t.negativos} negativo${t.negativos === 1 ? "" : "s"}` : "",
    t.custo_ausente > 0 ? `${t.custo_ausente} sem custo` : "",
  ].filter(Boolean);
  return partes.length === 0 ? <Ausente texto="nenhum" /> : <>{partes.join(", ")}</>;
}

function Totais({ view }: { view: EstoqueDoPeriodoView }) {
  const linhas: { chave: string; nome: string; t: TotalDeEstoque }[] = [
    ...(view.por_empresa.length > 1 ? view.por_empresa.map((e) => ({ chave: `empresa-${e.company_id}`, nome: `Empresa ${e.name}`, t: e })) : []),
    ...view.por_loja.map((l) => ({ chave: `loja-${l.establishment_id}`, nome: l.name, t: l })),
    { chave: "total", nome: "Total", t: view.total },
  ];
  return (
    <section aria-label="Totais do estoque" className="space-y-2" data-estoque-totais>
      <h3 className="text-base font-semibold text-texto">Estoque a custo</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Empresa ou loja</TableHead>
            <TableHead className="text-right">Valor do estoque</TableHead>
            <TableHead className="text-right">CMV</TableHead>
            <TableHead className="text-right">Lucro bruto</TableHead>
            <TableHead className="text-right">Contribuição</TableHead>
            <TableHead className="text-right">CMV sobre o estoque (vezes)</TableHead>
            <TableHead className="text-right">Lucro bruto sobre o estoque</TableHead>
            <TableHead className="text-right">Contribuição sobre o estoque</TableHead>
            <TableHead>Fora do valor</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map(({ chave, nome, t }) => {
            const peso = chave === "total" ? "font-semibold" : "";
            const celula = `whitespace-nowrap text-right ${peso}`;
            return (
              <TableRow key={chave} data-total={chave} className={chave === "total" ? "border-t-2 border-borda-forte" : undefined}>
                <TableCell className={`font-medium text-texto ${peso}`} data-nome>
                  {nome}
                </TableCell>
                <TableCell className={celula} data-col="valor">
                  {t.value === null ? <Ausente texto="sem valor de estoque" /> : reaisBr(t.value)}
                </TableCell>
                <TableCell className={celula} data-col="cmv">
                  {reaisBr(t.cmv)}
                </TableCell>
                <TableCell className={`${celula} ${semaforo(t.lucro_bruto)}`} data-col="lucro_bruto">
                  {reaisBr(t.lucro_bruto)}
                </TableCell>
                <TableCell className={`${celula} ${semaforo(t.contribuicao)}`} data-col="contribuicao">
                  {reaisBr(t.contribuicao)}
                </TableCell>
                <TableCell className={celula} data-col="cmv_sobre_estoque">
                  <Vezes n={t.cmv_sobre_estoque} />
                </TableCell>
                <TableCell className={celula} data-col="lucro_sobre_estoque">
                  <Pct n={t.lucro_bruto_sobre_estoque_pct} />
                </TableCell>
                <TableCell className={celula} data-col="contribuicao_sobre_estoque">
                  <Pct n={t.contribuicao_sobre_estoque_pct} />
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm text-texto-secundario" data-col="fora">
                  <Contagens t={t} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {linhas.some(({ t }) => t.cmv_fora_do_valor !== 0) && (
        <ul className="space-y-0.5 text-sm text-texto-secundario" data-cmv-fora>
          {linhas
            .filter(({ t }) => t.cmv_fora_do_valor !== 0)
            .map(({ chave, nome, t }) => (
              <li key={chave} data-cmv-fora-de={chave}>
                {nome}: CMV dessas linhas fora do total: {reaisBr(t.cmv_fora_do_valor)}
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}

function Selo({ l }: { l: LinhaDeEstoqueView }) {
  if (l.situacao === "negativo") return <Badge variant="red" data-selo="negativo">saldo negativo</Badge>;
  if (l.situacao === "custo_ausente") return <Badge variant="amber" data-selo="custo_ausente">sem custo</Badge>;
  if (l.situacao === "zerado") return <Badge variant="gray" data-selo="zerado">zerado</Badge>;
  return null;
}

function Cobertura({ l }: { l: LinhaDeEstoqueView }) {
  if (l.coverage_days !== null) return <>{numeroBr(l.coverage_days)} dias</>;
  if (l.sold_qty < 0) return <Ausente texto="sem base (devolução maior que a venda)" />;
  if (l.quantity > 0) return <Ausente texto="sem venda no período" />;
  return <Ausente texto="sem base" />;
}

function TabelaDeLinhas({ linhas, varias, custoPorEmpresa }: { linhas: LinhaDeEstoqueView[]; varias: boolean; custoPorEmpresa: boolean }) {
  return (
    <section aria-label="Estoque por produto" className="space-y-2" data-estoque-linhas>
      <h3 className="text-base font-semibold text-texto">Por produto</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Produto</TableHead>
            {varias && <TableHead>Loja</TableHead>}
            <TableHead className="text-right">Estoque</TableHead>
            <TableHead className="text-right">{custoPorEmpresa ? "Custo médio da empresa" : "Custo médio"}</TableHead>
            <TableHead className="text-right">Valor</TableHead>
            <TableHead className="text-right">CMV</TableHead>
            <TableHead className="text-right">CMV sobre o estoque (vezes)</TableHead>
            <TableHead className="text-right">Lucro bruto sobre o estoque</TableHead>
            <TableHead className="text-right">Contribuição sobre o estoque</TableHead>
            <TableHead className="text-right">Cobertura (dias)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((l) => {
            const celula = "whitespace-nowrap text-right";
            return (
              <TableRow key={`${l.establishment_id}:${l.emporio_product_id}`} data-estoque-linha={l.name} data-situacao={l.situacao}>
                <TableCell className="font-medium text-texto" data-nome>
                  {l.name}
                  {l.custo_estimado && (
                    <Badge variant="amber" className="ml-2 align-middle">
                      custo estimado
                    </Badge>
                  )}
                </TableCell>
                {varias && <TableCell>{l.establishment_name}</TableCell>}
                <TableCell className={`${celula} ${semaforo(l.quantity)}`} data-col="estoque">
                  {numeroBr(l.quantity)} {UNIDADE_BASE_SUFIXO[l.base_unit] ?? l.base_unit}
                </TableCell>
                <TableCell className={celula} data-col="custo">
                  {l.unit_cost === null ? <Ausente texto="sem custo" /> : reais4(l.unit_cost)}
                </TableCell>
                <TableCell className={celula} data-col="valor">
                  {l.situacao === "positivo" && l.value !== null ? reaisBr(l.value) : <Selo l={l} />}
                </TableCell>
                <TableCell className={celula} data-col="cmv">
                  {reaisBr(l.cmv)}
                </TableCell>
                <TableCell className={celula} data-col="cmv_sobre_estoque">
                  <Vezes n={l.cmv_sobre_estoque} />
                </TableCell>
                <TableCell className={celula} data-col="lucro_sobre_estoque">
                  <Pct n={l.lucro_bruto_sobre_estoque_pct} />
                </TableCell>
                <TableCell className={celula} data-col="contribuicao_sobre_estoque">
                  <Pct n={l.contribuicao_sobre_estoque_pct} />
                </TableCell>
                <TableCell className={celula} data-col="cobertura">
                  <Cobertura l={l} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
}
