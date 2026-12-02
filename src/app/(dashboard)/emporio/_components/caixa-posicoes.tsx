import type { TenantPrismaClient } from "@/lib/prisma";
import { pode, type PapelContexto } from "@/lib/emporio/papel";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { listarEstabelecimentosAction, type Ator } from "@/lib/actions/emporio-catalogo";
import {
  lerExtratoAction,
  lerExtratoConsolidadoAction,
  lerResumoHojeAction,
  MAXIMO_DE_LUGARES_DO_EXTRATO,
} from "@/lib/actions/emporio-financeiro";
import { EmptyState } from "@/components/ui/empty-state";
import { ExtratoDoLugar, ExtratoPeriodo, PosicoesTabela } from "./financeiro-extrato";
import { ExtratoConsolidado, JuntarLugaresForm } from "./financeiro-extrato-consolidado";
import { RelatorioAcoes, consulta } from "./relatorio-acoes";
import { idDoClientePadrao } from "./cliente-padrao";
import { LojaFiltro } from "./loja-filtro";

const DIA_MS = 86_400_000;
const CAMINHO = "/emporio/caixa";
// Ida e volta: `2026-02-31` passa pelo regex e o V8 rola para março, então a data volta diferente.
export const ehData = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** O período da URL (`de` e `ate`, os últimos 30 dias até hoje quando faltam): o mesmo para o extrato e para a lista de transferências. */
export function periodoDaUrl(q: { de?: string; ate?: string }, hoje: string): { de: string; ate: string } {
  const ate = ehData(q.ate) ? q.ate : hoje;
  const de = ehData(q.de) ? q.de : new Date(Date.parse(`${ate}T00:00:00Z`) - 29 * DIA_MS).toISOString().slice(0, 10);
  return { de, ate };
}

export type FiltrosDaPosicao = {
  loja?: string;
  lugar?: string;
  /** Vários lugares juntos: `tipo:id,tipo:id` (ou o campo repetido, quando vem do formulário). */
  lugares?: string | string[];
  conta?: string;
  de?: string;
  ate?: string;
  carimbo?: string;
  empresa?: string;
};

/**
 * "Saldo de cada lugar", dentro do Caixa: as posições (gavetas, gerências e contas) e, com
 * `?lugar=<tipo>:<id>`, o extrato do período. `paginas` são os parâmetros de página do resto do
 * Caixa (`pagina_ent`, `pagina_mov`...): os links desta seção os mantêm, para abrir um extrato
 * sem perder a página em que a pessoa estava.
 */
export async function CaixaPosicoes({
  db,
  user,
  papel,
  q,
  empresa = "",
  paginas = {},
}: {
  db: TenantPrismaClient;
  user: Ator;
  papel: PapelContexto;
  q: FiltrosDaPosicao;
  /** A empresa escolhida na página ("" = todas): vai ao servidor como `company_id`, que recorta os números. */
  empresa?: string;
  paginas?: Record<string, string | undefined>;
}) {
  const lojasRes = await listarEstabelecimentosAction(db, user);
  // Com empresa escolhida, só as lojas dela: a de outra empresa o servidor recusaria (404).
  const lojas = lojasRes.ok
    ? lojasRes.data.filter((l) => !empresa || l.company_id === empresa).map((l) => ({ id: l.id, name: l.name }))
    : [];
  const loja = lojas.some((l) => l.id === q.loja) ? (q.loja as string) : "";
  const companyId = empresa || undefined;
  const resumo = await lerResumoHojeAction(db, user, { establishment_id: loja || undefined, company_id: companyId });
  const posicoes = resumo.ok ? resumo.data.positions : [];

  // `?conta=<id>` segue valendo como `conta:<id>` (links antigos). Um lugar que não está na lista é ignorado.
  // Dois ou mais lugares abrem o extrato junto; um só (do formulário "Juntar") volta ao extrato simples.
  const pedidosJuntos = [
    ...new Set(
      (Array.isArray(q.lugares) ? q.lugares : q.lugares ? [q.lugares] : [])
        .flatMap((s) => s.split(","))
        .map((s) => s.trim())
        .filter((k) => posicoes.some((p) => `${p.kind}:${p.id}` === k)),
    ),
  ].slice(0, MAXIMO_DE_LUGARES_DO_EXTRATO);
  const juntos = pedidosJuntos.length >= 2 ? pedidosJuntos : [];
  const pedido = juntos.length > 0 ? "" : pedidosJuntos[0] || q.lugar || (q.conta ? `conta:${q.conta}` : "");
  const lugarEscolhido = posicoes.find((p) => `${p.kind}:${p.id}` === pedido);
  const lugar = lugarEscolhido ? pedido : "";
  const hoje = hojeEmBrasilia();
  const { de, ate } = periodoDaUrl(q, hoje);
  const ehConta = lugarEscolhido?.kind === "conta";
  // O filtro por origem do carimbo (Entrega 5, C49): `sem`, `manual` ou `ofx`; outro valor na URL vale como sem filtro.
  const origemDoCarimbo: "" | "sem" | "manual" | "ofx" =
    ehConta && (q.carimbo === "sem" || q.carimbo === "manual" || q.carimbo === "ofx") ? q.carimbo : "";
  const extrato = lugarEscolhido
    ? await lerExtratoAction(db, user, {
        lugar: { kind: lugarEscolhido.kind, id: lugarEscolhido.id },
        de: new Date(`${de}T00:00:00Z`),
        ate: new Date(`${ate}T00:00:00Z`),
        origem_carimbo: origemDoCarimbo || undefined,
        company_id: companyId,
      })
    : null;
  const consolidado =
    juntos.length > 0
      ? await lerExtratoConsolidadoAction(db, user, {
          lugares: juntos.map((k) => ({ kind: k.slice(0, k.indexOf(":")) as "conta" | "gaveta" | "gerencia", id: k.slice(k.indexOf(":") + 1) })),
          de: new Date(`${de}T00:00:00Z`),
          ate: new Date(`${ate}T00:00:00Z`),
          company_id: companyId,
        })
      : null;
  // As duas saídas do extrato (planilha da rota e folha A4) valem para o mesmo recorte que a tela mostra.
  const lugaresDoExtrato = juntos.length > 0 ? juntos : lugarEscolhido ? [pedido] : [];
  const csvDoExtrato = `/api/v1/emporio/finance/statement${consulta({ places: lugaresDoExtrato.join(","), de, ate, company_id: companyId, format: "csv" })}`;
  const imprimirOExtrato = `/emporio/imprimir/relatorio/extrato${consulta({ lugares: lugaresDoExtrato.join(","), de, ate, empresa: companyId })}`;
  const preservarNaJuncao: Record<string, string | undefined> = {
    ...paginas,
    loja: loja || undefined,
    de: q.de && ehData(q.de) ? q.de : undefined,
    ate: q.ate && ehData(q.ate) ? q.ate : undefined,
  };

  function enderecoDoExtrato(kind: string, id: string): string {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(paginas)) if (v) p.set(k, v);
    if (loja) p.set("loja", loja);
    p.set("lugar", `${kind}:${id}`);
    if (q.de && ehData(q.de)) p.set("de", q.de);
    if (q.ate && ehData(q.ate)) p.set("ate", q.ate);
    if (kind === "conta" && (q.carimbo === "sem" || q.carimbo === "manual" || q.carimbo === "ofx")) p.set("carimbo", q.carimbo);
    return `${CAMINHO}?${p.toString()}`;
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-texto">Saldo de cada lugar</h2>
      <p className="text-sm text-texto-secundario">
        O saldo de cada lugar é a soma dos movimentos. Escolha uma gaveta, a gerência ou uma conta para ver o extrato do
        período.
      </p>
      <LojaFiltro lojas={lojas} loja={loja} caminho={CAMINHO} preservar={paginas} />

      {resumo.ok ? (
        <PosicoesTabela
          posicoes={posicoes}
          total={resumo.data.total_balance}
          lugarAtual={lugar}
          enderecoDoExtrato={enderecoDoExtrato}
        />
      ) : (
        <EmptyState titulo="Não foi possível ler as posições">{resumo.message}</EmptyState>
      )}

      <JuntarLugaresForm posicoes={posicoes} marcados={juntos} caminho={CAMINHO} preservar={preservarNaJuncao} />

      {(lugarEscolhido || consolidado) && (
        <div className="space-y-3">
          <h3 className="text-base font-semibold text-texto">
            {consolidado ? `Extrato de ${juntos.length} lugares` : `Extrato: ${lugarEscolhido?.name}`}
          </h3>
          <ExtratoPeriodo
            loja={loja}
            lugar={lugar}
            lugares={juntos.join(",")}
            de={de}
            ate={ate}
            mostrarFiltroCarimbo={ehConta}
            origemDoCarimbo={origemDoCarimbo}
            preservar={paginas}
          />
          {(consolidado ? consolidado.ok : extrato?.ok) && <RelatorioAcoes csvHref={csvDoExtrato} imprimirHref={imprimirOExtrato} />}
          {consolidado ? (
            consolidado.ok ? (
              <ExtratoConsolidado extrato={consolidado.data} />
            ) : (
              <p role="alert" className="text-sm text-perigo-tinta">
                {consolidado.message}
              </p>
            )
          ) : extrato && extrato.ok ? (
            <ExtratoDoLugar
              extrato={extrato.data}
              hoje={hoje}
              podeCarimbar={pode(papel, "dinheiro")}
              origemFiltrada={origemDoCarimbo}
              padraoId={await idDoClientePadrao(db)}
            />
          ) : (
            <p role="alert" className="text-sm text-perigo-tinta">
              {extrato ? extrato.message : ""}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
