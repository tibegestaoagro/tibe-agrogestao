import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lojasDoAtor } from "@/lib/actions/emporio-catalogo";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { AGRUPAMENTOS_DO_FLUXO, type AgrupamentoDoFluxo } from "@/lib/emporio/projecao";
import { lerEmpresaDaUrl } from "../_components/empresa-da-url";
import {
  abaDaEstatistica,
  atalhosDasEstatisticas,
  mesDoPeriodo,
  periodoDaDre,
  periodoDasEstatisticas,
  periodoPegaMaisDeUmMes,
} from "@/lib/emporio/estatisticas";
import { EmptyState } from "@/components/ui/empty-state";
import { CabecalhoDaTela } from "../_components/cabecalho-da-tela";
import { AbasDaTela } from "../_components/abas-da-tela";
import { EstatisticasFiltro } from "../_components/estatisticas-filtro";
import { EstatisticasVendas } from "../_components/estatisticas-vendas";
import { EstatisticasDinheiro } from "../_components/estatisticas-dinheiro";
import { EstatisticasResultado } from "../_components/estatisticas-resultado";
import { EstatisticasImprimir } from "../_components/estatisticas-imprimir";
import { EstatisticasVisaoGeral } from "../_components/estatisticas-visao-geral";
import { EstatisticasDre } from "../_components/estatisticas-dre";
import { EstatisticasItens } from "../_components/estatisticas-itens";
import { EstatisticasEstoque } from "../_components/estatisticas-estoque";
import type { FiltroDeItens } from "../_components/itens-endereco";
import { DreFiltro } from "../_components/dre-filtro";
import { EmpresaFiltro } from "../_components/empresa-filtro";
import { opcoesDeMes } from "../_components/meses";
import { COMPARACOES_DA_DRE, type ComparacaoDaDreEscolhida, type EscopoDaDre, type FiltroDaDre } from "../_components/dre-endereco";
import { EstatisticasEquilibrio } from "../_components/estatisticas-equilibrio";
import { EquilibrioFiltro } from "../_components/equilibrio-filtro";
import type { FiltroDoEquilibrio } from "../_components/equilibrio-endereco";
import { listarSafrasAction } from "@/lib/actions/emporio-configuracoes-resultado";
import { lerMes, textoDoMes } from "@/lib/emporio/mes";

type Parametros = Record<string, string | string[] | undefined>;
const um = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

/**
 * Estatísticas: Vendas, Dinheiro e Resultado num lugar só, com um filtro de período e loja no topo.
 * Só a aba aberta busca dados. Vendas e Resultado são do Gestor da loja para cima; Dinheiro, de quem vê o dinheiro.
 */
export default async function EstatisticasPage({ searchParams }: { searchParams: Promise<Parametros> }) {
  const user = await requireFeaturePage("emporio");
  const sp = await searchParams;

  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/estatisticas")) redirect("/emporio");

  const aba = abaDaEstatistica(um(sp.aba), pode(papel, "dinheiro"));
  const hoje = hojeEmBrasilia();
  const periodo = periodoDasEstatisticas({ de: um(sp.de) || undefined, ate: um(sp.ate) || undefined }, hoje);
  const periodoNaUrl = !periodo.invalido && (um(sp.de) !== "" || um(sp.ate) !== "");

  // A loja do topo (a da URL, a do cookie ou "" = Todas as minhas lojas), sempre ao alcance de quem olha.
  const { lojas, loja } = await lerLojaDoTopo(db, user, um(sp.loja));

  const agruparPedido = um(sp.agrupar);
  const agrupar: AgrupamentoDoFluxo = (AGRUPAMENTOS_DO_FLUXO as readonly string[]).includes(agruparPedido)
    ? (agruparPedido as AgrupamentoDoFluxo)
    : "dia";
  const abc = um(sp.abc);
  const medida = um(sp.medida);
  const filtroDosItens: FiltroDeItens = {
    agrupar: um(sp.agrupar) === "categoria" ? "categoria" : "produto",
    categoria: um(sp.categoria),
    marca: um(sp.marca),
    fornecedor: um(sp.fornecedor),
    vendedor: um(sp.vendedor),
    cliente: um(sp.cliente),
    busca: um(sp.busca).trim(),
  };
  const manter =
    aba === "dinheiro"
      ? { agrupar: agruparPedido, empresa: um(sp.empresa) }
      : aba === "vendas"
        ? { abc, medida }
        : aba === "imprimir"
          ? { medida }
          : aba === "itens"
            ? {
                empresa: um(sp.empresa),
                agrupar: filtroDosItens.agrupar === "categoria" ? "categoria" : "",
                categoria: filtroDosItens.categoria,
                marca: filtroDosItens.marca,
                fornecedor: filtroDosItens.fornecedor,
                vendedor: filtroDosItens.vendedor,
                cliente: filtroDosItens.cliente,
                busca: filtroDosItens.busca,
              }
            : aba === "estoque"
              ? { empresa: um(sp.empresa) }
              : {};

  const hrefDaAba = (valor: string) => {
    const q = new URLSearchParams({ aba: valor });
    if (periodoNaUrl) {
      q.set("de", periodo.de);
      q.set("ate", periodo.ate);
    }
    // A medida da Curva ABC passa entre Vendas e Relatórios para imprimir, que imprime a mesma curva.
    if (medida && (valor === "vendas" || valor === "imprimir")) q.set("medida", medida);
    return `/emporio/estatisticas?${q.toString()}`;
  };
  const abas = [
    { valor: "geral", rotulo: "Visão geral" },
    { valor: "vendas", rotulo: "Vendas" },
    ...(pode(papel, "dinheiro") ? [{ valor: "dinheiro", rotulo: "Financeiro" }] : []),
    { valor: "resultado", rotulo: "Resultado" },
    { valor: "itens", rotulo: "Itens" },
    { valor: "estoque", rotulo: "Estoque" },
    { valor: "dre", rotulo: "DRE" },
    { valor: "equilibrio", rotulo: "Equilíbrio" },
    { valor: "imprimir", rotulo: "Relatórios para imprimir" },
  ].map((a) => ({ ...a, href: hrefDaAba(a.valor) }));

  // Um ator com uma loja só no alcance vê o resultado detalhado dela, sem escolher.
  const lojaDoResultado = loja || (lojas.length === 1 ? lojas[0].id : "");

  // A empresa da URL só vale se a conta a tem; o fluxo de caixa a manda ao servidor como `company_id`.
  const alcanceTotal = (await lojasDoAtor(db, user)) === null;
  const { empresas: empresasDaConta, empresa } =
    aba === "dinheiro" || aba === "dre" || aba === "equilibrio" || ((aba === "resultado" || aba === "itens" || aba === "estoque") && alcanceTotal)
      ? await lerEmpresaDaUrl(db, user, sp.empresa)
      : { empresas: [], empresa: "" };

  // A aba DRE tem filtro próprio: escopo, meses e regime. Quem alcança só algumas lojas só vê a DRE de loja.
  const periodoDre = periodoDaDre(
    { mesDe: um(sp.mes_de) || undefined, mesAte: um(sp.mes_ate) || undefined, de: periodoNaUrl ? periodo.de : undefined, ate: periodoNaUrl ? periodo.ate : undefined },
    hoje,
  );
  const escoposDaDre: EscopoDaDre[] = alcanceTotal ? ["consolidada", "empresa", "loja"] : ["loja"];
  const escopoDaDre = (escoposDaDre as string[]).includes(um(sp.escopo)) ? (um(sp.escopo) as EscopoDaDre) : escoposDaDre[0];
  // As safras só são lidas na aba DRE (atalho do filtro e "Comparar com Safra"); a recusa de leitura deixa a lista vazia.
  const safras = aba === "dre" ? await listarSafrasAction(db, user) : null;
  const safrasDaDre = safras?.ok ? safras.data : [];
  const comparar = (COMPARACOES_DA_DRE as readonly string[]).includes(um(sp.comparar))
    ? (um(sp.comparar) as ComparacaoDaDreEscolhida)
    : "";
  // "Outra empresa ou loja" só existe para quem alcança todas as lojas, como os escopos da DRE.
  const compararComEscopo = comparar === "escopo" && alcanceTotal;
  const compEscopo = um(sp.comp_escopo) === "empresa" ? "empresa" : "loja";
  const opcoesDoOutroEscopo = compEscopo === "empresa" ? empresasDaConta : lojas;
  const filtroDaDre: FiltroDaDre = {
    escopo: escopoDaDre,
    empresa: empresa || empresasDaConta[0]?.id || "",
    loja: lojas.some((l) => l.id === um(sp.dre_loja)) ? um(sp.dre_loja) : loja || lojas[0]?.id || "",
    mesDe: periodoDre.de,
    mesAte: periodoDre.ate,
    regime: um(sp.regime) === "caixa" ? "caixa" : "competencia",
    comparar: comparar === "escopo" && !compararComEscopo ? "" : comparar,
    compDe: lerMes(um(sp.comp_de)) ? um(sp.comp_de) : periodoDre.de,
    compAte: lerMes(um(sp.comp_ate)) ? um(sp.comp_ate) : periodoDre.ate,
    safra: safrasDaDre.some((s) => s.id === um(sp.safra)) ? um(sp.safra) : (safrasDaDre[0]?.id ?? ""),
    compEscopo,
    compId: opcoesDoOutroEscopo.some((o) => o.id === um(sp.comp_id)) ? um(sp.comp_id) : (opcoesDoOutroEscopo[0]?.id ?? ""),
  };
  const mesesDaDre = (() => {
    const esteMes = lerMes(hoje.toISOString().slice(0, 7));
    if (!esteMes) return [];
    const distancia = (aaaaMm: string) => (Number(aaaaMm.slice(0, 4)) - esteMes.ano) * 12 + Number(aaaaMm.slice(5, 7)) - esteMes.mes;
    return opcoesDeMes(esteMes, Math.max(35, -distancia(periodoDre.de)), Math.max(0, distancia(periodoDre.ate)));
  })();

  // A aba Equilíbrio: um mês só (o da URL, senão o de hoje) e o escopo da DRE; complemento e objetivo vivem na URL.
  const mesDoEquilibrio = (() => {
    const m = lerMes(um(sp.mes));
    return m ? textoDoMes(m) : hoje.toISOString().slice(0, 7);
  })();
  const filtroDoEquilibrio: FiltroDoEquilibrio = {
    escopo: filtroDaDre.escopo,
    empresa: filtroDaDre.empresa,
    loja: filtroDaDre.loja,
    mes: mesDoEquilibrio,
    complemento: um(sp.complemento).trim(),
    objetivo: um(sp.objetivo).trim(),
    objetivoPct: um(sp.objetivo_pct).trim(),
  };
  const mesesDoEquilibrio = (() => {
    const esteMes = lerMes(hoje.toISOString().slice(0, 7));
    if (!esteMes) return [];
    const distancia = (Number(mesDoEquilibrio.slice(0, 4)) - esteMes.ano) * 12 + Number(mesDoEquilibrio.slice(5, 7)) - esteMes.mes;
    return opcoesDeMes(esteMes, Math.max(35, -distancia), Math.max(0, distancia));
  })();

  let conteudo: React.ReactNode;
  if (lojas.length === 0) {
    conteudo = <EmptyState titulo="Nenhuma loja disponível">Cadastre uma loja em Lojas para ver as estatísticas.</EmptyState>;
  } else if (aba === "vendas") {
    conteudo = <EstatisticasVendas db={db} user={user} de={periodo.de} ate={periodo.ate} loja={loja} abc={abc} medida={medida} />;
  } else if (aba === "dinheiro") {
    conteudo = (
      <EstatisticasDinheiro
        db={db}
        user={user}
        hoje={hoje.toISOString().slice(0, 10)}
        de={periodo.de}
        ate={periodo.ate}
        periodoNaUrl={periodoNaUrl}
        loja={loja}
        agrupar={agrupar}
        empresas={empresasDaConta}
        empresa={empresa}
      />
    );
  } else if (aba === "resultado") {
    conteudo = (
      <EstatisticasResultado
        db={db}
        user={user}
        mes={mesDoPeriodo(periodo.ate)}
        loja={lojaDoResultado}
        alcanceTotal={alcanceTotal}
        maisDeUmMes={periodoPegaMaisDeUmMes(periodo.de, periodo.ate)}
        empresa={lojaDoResultado ? "" : empresa}
        seletorDeEmpresa={
          alcanceTotal && !lojaDoResultado ? (
            <EmpresaFiltro
              empresas={empresasDaConta}
              empresa={empresa}
              caminho="/emporio/estatisticas"
              preservar={{ aba: "resultado", ...(periodoNaUrl ? { de: periodo.de, ate: periodo.ate } : {}) }}
            />
          ) : null
        }
      />
    );
  } else if (aba === "itens") {
    conteudo = (
      <EstatisticasItens
        db={db}
        user={user}
        de={periodo.de}
        ate={periodo.ate}
        loja={loja}
        empresa={loja ? "" : empresa}
        filtro={{ ...filtroDosItens, de: periodo.de, ate: periodo.ate, empresa: loja ? "" : empresa }}
        seletorDeEmpresa={
          alcanceTotal && !loja ? (
            <EmpresaFiltro
              empresas={empresasDaConta}
              empresa={empresa}
              caminho="/emporio/estatisticas"
              preservar={{ aba: "itens", ...(periodoNaUrl ? { de: periodo.de, ate: periodo.ate } : {}) }}
            />
          ) : null
        }
      />
    );
  } else if (aba === "estoque") {
    conteudo = (
      <EstatisticasEstoque
        db={db}
        user={user}
        de={periodo.de}
        ate={periodo.ate}
        loja={loja}
        empresa={loja ? "" : empresa}
        seletorDeEmpresa={
          alcanceTotal && !loja ? (
            <EmpresaFiltro
              empresas={empresasDaConta}
              empresa={empresa}
              caminho="/emporio/estatisticas"
              preservar={{ aba: "estoque", ...(periodoNaUrl ? { de: periodo.de, ate: periodo.ate } : {}) }}
            />
          ) : null
        }
      />
    );
  } else if (aba === "dre") {
    conteudo = (
      <EstatisticasDre
        db={db}
        user={user}
        filtro={filtroDaDre}
        nomeDoEscopo={
          filtroDaDre.escopo === "empresa"
            ? (empresasDaConta.find((e) => e.id === filtroDaDre.empresa)?.name ?? "")
            : filtroDaDre.escopo === "loja"
              ? (lojas.find((l) => l.id === filtroDaDre.loja)?.name ?? "")
              : ""
        }
        origem={um(sp.origem)}
        centro={um(sp.centro)}
      />
    );
  } else if (aba === "equilibrio") {
    conteudo = (
      <EstatisticasEquilibrio
        db={db}
        user={user}
        filtro={filtroDoEquilibrio}
        nomeDoEscopo={
          filtroDoEquilibrio.escopo === "empresa"
            ? (empresasDaConta.find((e) => e.id === filtroDoEquilibrio.empresa)?.name ?? "")
            : filtroDoEquilibrio.escopo === "loja"
              ? (lojas.find((l) => l.id === filtroDoEquilibrio.loja)?.name ?? "")
              : ""
        }
      />
    );
  } else if (aba === "geral") {
    conteudo = (
      <EstatisticasVisaoGeral
        db={db}
        user={user}
        hoje={hoje.toISOString().slice(0, 10)}
        de={periodo.de}
        ate={periodo.ate}
        loja={loja}
        lojaDoResultado={lojaDoResultado}
        alcanceTotal={alcanceTotal}
        podeDinheiro={pode(papel, "dinheiro")}
        hrefDaAba={hrefDaAba}
      />
    );
  } else {
    conteudo = (
      <EstatisticasImprimir
        db={db}
        user={user}
        hoje={hoje.toISOString().slice(0, 10)}
        de={periodo.de}
        ate={periodo.ate}
        loja={loja}
        medida={medida}
        podeDinheiro={pode(papel, "dinheiro")}
      />
    );
  }

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="Estatísticas"
        ajuda="Os números da loja num lugar só: vendas, dinheiro e resultado, no período que você escolher aqui e na loja do seletor lá em cima."
      />
      {aba === "dre" ? (
        <DreFiltro
          escopos={escoposDaDre}
          empresas={empresasDaConta}
          lojas={lojas}
          meses={mesesDaDre}
          atual={filtroDaDre}
          invalido={periodoDre.invalido}
          safras={safrasDaDre}
        />
      ) : aba === "equilibrio" ? (
        <EquilibrioFiltro escopos={escoposDaDre} empresas={empresasDaConta} lojas={lojas} meses={mesesDoEquilibrio} atual={filtroDoEquilibrio} />
      ) : (
        <EstatisticasFiltro
          aba={aba}
          de={periodo.de}
          ate={periodo.ate}
          atalhos={atalhosDasEstatisticas(hoje)}
          invalido={periodo.invalido}
          manter={manter}
        />
      )}
      <div className={aba === "dre" ? "print:hidden" : undefined}>
        <AbasDaTela rotulo="Abas das Estatísticas" abas={abas} atual={aba} />
      </div>
      {conteudo}
    </div>
  );
}
