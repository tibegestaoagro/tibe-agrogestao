import type { TenantPrismaClient } from "@/lib/prisma";
import { listarEstabelecimentosAction, type Ator } from "@/lib/actions/emporio-catalogo";
import { lerResumoHojeAction } from "@/lib/actions/emporio-financeiro";
import { emOrdem } from "@/lib/emporio/periodo";
import { EmptyState } from "@/components/ui/empty-state";
import { PosicoesTabela } from "./financeiro-extrato";
import { JuntarLugaresForm } from "./financeiro-extrato-consolidado";
import { LojaFiltro } from "./loja-filtro";

const DIA_MS = 86_400_000;
const CAMINHO = "/emporio/caixa";
const CAMINHO_DO_EXTRATO = "/emporio/caixa/extrato";
// Ida e volta: `2026-02-31` passa pelo regex e o V8 rola para março, então a data volta diferente.
export const ehData = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** O período da URL (`de` e `ate`, os últimos 30 dias até hoje quando faltam): o mesmo para o extrato e para a lista de transferências. */
export function periodoDaUrl(q: { de?: string; ate?: string }, hoje: string): { de: string; ate: string } {
  if (ehData(q.de) && ehData(q.ate)) return emOrdem(q.de, q.ate);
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
 * "Saldo de cada lugar", dentro do Caixa: as posições (gavetas, gerências e contas). O extrato
 * de um lugar (ou de vários juntos) abre em `/emporio/caixa/extrato`, página própria.
 */
export async function CaixaPosicoes({
  db,
  user,
  q,
  empresa = "",
  paginas = {},
}: {
  db: TenantPrismaClient;
  user: Ator;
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
  const resumo = await lerResumoHojeAction(db, user, { establishment_id: loja || undefined, company_id: empresa || undefined });
  const posicoes = resumo.ok ? resumo.data.positions : [];

  // O extrato abre em página própria: daqui só saem os links e o formulário de juntar, e levam a empresa, a loja e o período.
  const preservarNaJuncao: Record<string, string | undefined> = {
    empresa: empresa || undefined,
    loja: loja || undefined,
    de: q.de && ehData(q.de) ? q.de : undefined,
    ate: q.ate && ehData(q.ate) ? q.ate : undefined,
  };

  function enderecoDoExtrato(kind: string, id: string): string {
    const p = new URLSearchParams();
    if (empresa) p.set("empresa", empresa);
    if (loja) p.set("loja", loja);
    p.set("lugar", `${kind}:${id}`);
    if (q.de && ehData(q.de)) p.set("de", q.de);
    if (q.ate && ehData(q.ate)) p.set("ate", q.ate);
    return `${CAMINHO_DO_EXTRATO}?${p.toString()}`;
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
          lugarAtual=""
          enderecoDoExtrato={enderecoDoExtrato}
        />
      ) : (
        <EmptyState titulo="Não foi possível ler as posições">{resumo.message}</EmptyState>
      )}

      <JuntarLugaresForm posicoes={posicoes} marcados={[]} caminho={CAMINHO_DO_EXTRATO} preservar={preservarNaJuncao} />
    </section>
  );
}
