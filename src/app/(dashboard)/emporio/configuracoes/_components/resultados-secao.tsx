import type { CalendarioView, FeriadoView, RegimeView, SafraView } from "@/lib/actions/emporio-configuracoes-resultado";
import type { EscopoDoCustoView } from "@/lib/actions/emporio-custo-escopo";
import { EmptyState } from "@/components/ui/empty-state";
import { CustoMedioSecao } from "./custo-medio-secao";
import { DIAS_COMERCIAIS_PADRAO, LIMITE_ABC_A_PADRAO, LIMITE_ABC_B_PADRAO } from "@/lib/actions/emporio-configuracoes-resultado";
import { ResultadosRegimeForm } from "./resultados-regime-form";
import { NOME_DO_REGIME } from "./resultados-nomes";
import { ResultadosCalendarioForm } from "./resultados-calendario-form";
import { ResultadosFeriadoForm } from "./resultados-feriado-form";
import { ResultadosSafraForm } from "./resultados-safra-form";
import { ResultadosRemoverBotao } from "./resultados-remover-botao";

/** O que a tela diz de todo valor que ainda é o neutro de fábrica (C127). */
export const A_DEFINIR = "a definir com a Agromax";

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const NOME_DO_DIA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const pctTexto = (n: number) => `${String(n).replace(".", ",")}%`;

/** "segunda a sexta" quando os dias são seguidos, senão a lista ("segunda, quarta e sexta"). Começa na segunda. */
function diasPorExtenso(dias: number[]): string {
  const naSemana = [...dias].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const posicoes = naSemana.map((d) => (d + 6) % 7);
  const seguidos = posicoes.length >= 3 && posicoes.every((p, i) => i === 0 || p === posicoes[i - 1] + 1);
  if (seguidos) return `${NOME_DO_DIA[naSemana[0]]} a ${NOME_DO_DIA[naSemana[naSemana.length - 1]]}`;
  const nomes = naSemana.map((d) => NOME_DO_DIA[d]);
  return nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/** Uma vigência gravada como "não informado" e sem dedução é o neutro da C127: não é regra vigente. */
const ehNeutra = (v: { regime: string; sales_deduction_pct: number | null }) => v.regime === "nao_informado" && v.sales_deduction_pct === null;

function textoDaVigencia(v: { regime: string; sales_deduction_pct: number | null }): string {
  if (ehNeutra(v)) return A_DEFINIR;
  const regime = NOME_DO_REGIME[v.regime] ?? v.regime;
  return `${regime}, ${v.sales_deduction_pct === null ? "dedução não informada" : `dedução de ${pctTexto(v.sales_deduction_pct)}`}`;
}

/**
 * Configurações > Resultados (C127, Entrega 7a): regime de impostos e dedução por empresa (com as vigências), dias
 * comerciais, feriados, safras e limites da curva ABC. Só o Dono e o Financeiro veem e mudam (a página decide quem vê
 * a seção; o servidor confere de novo). Valor que ainda é o neutro mostra "a definir com a Agromax".
 */
export function ResultadosSecao({
  empresas,
  regimes,
  calendario,
  feriados,
  safras,
  lojas,
  meses,
  mesDeHoje,
  custo,
  podeTrocarCusto,
}: {
  empresas: { id: string; name: string }[];
  regimes: RegimeView[];
  calendario: CalendarioView | null;
  feriados: FeriadoView[];
  safras: SafraView[];
  lojas: { id: string; name: string }[];
  meses: { valor: string; rotulo: string }[];
  mesDeHoje: string;
  custo: EscopoDoCustoView | null;
  podeTrocarCusto: boolean;
}) {
  // A DRE lê o regime pelo primeiro dia do mês: vale a vigência de maior início que já começou no dia 1 deste mês.
  const primeiroDoMes = `${mesDeHoje}-01`;
  const vigenteDe = (empresaId: string) =>
    regimes.filter((r) => r.company_id === empresaId && r.valid_from <= primeiroDoMes).sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1))[0] ?? null;

  return (
    <section id="resultados" className="scroll-mt-4 space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-texto">Resultados</h2>
        <p className="text-sm text-texto-secundario">
          O que a DRE e as telas de resultado precisam saber da empresa. O que ainda não foi combinado fica como &quot;{A_DEFINIR}&quot;.
        </p>
      </div>

      <div className="space-y-3">
        <h3 className="text-base font-medium text-texto">Regime de impostos e dedução</h3>
        {empresas.length === 0 ? (
          <EmptyState titulo="Nenhuma empresa cadastrada">A empresa nasce com a primeira loja.</EmptyState>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {empresas.map((e) => {
              const vigente = vigenteDe(e.id);
              const lista = regimes.filter((r) => r.company_id === e.id).sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1));
              return (
                <article key={e.id} className="space-y-3 rounded-lg border border-borda bg-superficie p-4" aria-label={`Regime de ${e.name}`} data-regime-da-empresa={e.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <h4 className="font-medium text-texto">{e.name}</h4>
                      <p className="text-sm text-texto-secundario" data-vigente>
                        {vigente && !ehNeutra(vigente) ? `Vale hoje: ${textoDaVigencia(vigente)}.` : `Regime e dedução: ${A_DEFINIR}.`}
                      </p>
                    </div>
                    <ResultadosRegimeForm empresa={e} meses={meses} mesDeHoje={mesDeHoje} vigente={vigente} />
                  </div>
                  {lista.length > 0 && (
                    <div className="border-t border-borda pt-3">
                      <h5 className="text-xs font-medium text-texto-secundario">Vigências</h5>
                      <ul className="mt-1 space-y-1">
                        {lista.map((r) => (
                          <li key={r.id} className="flex flex-wrap justify-between gap-x-3 text-sm text-texto" data-vigencia={r.valid_from}>
                            <span>A partir de {dataBr(r.valid_from)}</span>
                            <span className="text-texto-secundario">{textoDaVigencia(r)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h3 className="text-base font-medium text-texto">Dias comerciais e curva ABC</h3>
          {calendario && <ResultadosCalendarioForm dias={calendario.commercial_weekdays} limiteA={calendario.abc_limit_a} limiteB={calendario.abc_limit_b} />}
        </div>
        {calendario ? (
          <dl className="grid gap-3 sm:grid-cols-2" data-calendario>
            <div>
              <dt className="text-xs text-texto-secundario">Dias comerciais</dt>
              <dd className="text-sm text-texto">
                {diasPorExtenso(calendario.commercial_weekdays)}
                {calendario.commercial_weekdays.join(",") === DIAS_COMERCIAIS_PADRAO.join(",") && <span className="text-texto-secundario"> ({A_DEFINIR})</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-texto-secundario">Limites da curva ABC</dt>
              <dd className="text-sm text-texto">
                Classe A até {calendario.abc_limit_a}%, classe B até {calendario.abc_limit_b}%
                {calendario.abc_limit_a === LIMITE_ABC_A_PADRAO && calendario.abc_limit_b === LIMITE_ABC_B_PADRAO && (
                  <span className="text-texto-secundario"> ({A_DEFINIR})</span>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          <EmptyState titulo="Não consegui ler os dias comerciais">Recarregue a página.</EmptyState>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h3 className="text-base font-medium text-texto">Feriados</h3>
          <ResultadosFeriadoForm lojas={lojas} />
        </div>
        {feriados.length === 0 ? (
          <p className="text-sm text-texto-secundario" data-feriados-vazio>
            Nenhum feriado cadastrado ({A_DEFINIR}).
          </p>
        ) : (
          <ul className="divide-y divide-borda rounded-lg border border-borda bg-superficie" data-feriados>
            {feriados.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm" data-feriado={f.name}>
                <span className="text-texto">
                  {dataBr(f.date)}: {f.name}
                  <span className="text-texto-secundario"> ({f.establishment_name ?? "todas as lojas"})</span>
                </span>
                <ResultadosRemoverBotao url={`/api/v1/emporio/settings/holidays/${f.id}`} nome={f.name} tipo="feriado" />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h3 className="text-base font-medium text-texto">Safras</h3>
          <ResultadosSafraForm />
        </div>
        {safras.length === 0 ? (
          <p className="text-sm text-texto-secundario" data-safras-vazio>
            Nenhuma safra cadastrada ({A_DEFINIR}).
          </p>
        ) : (
          <ul className="divide-y divide-borda rounded-lg border border-borda bg-superficie" data-safras>
            {safras.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm" data-safra={s.name}>
                <span className="text-texto">
                  {s.name}
                  <span className="text-texto-secundario">
                    {" "}
                    ({dataBr(s.starts_on)} a {dataBr(s.ends_on)})
                  </span>
                </span>
                <ResultadosRemoverBotao url={`/api/v1/emporio/settings/harvests/${s.id}`} nome={s.name} tipo="safra" />
              </li>
            ))}
          </ul>
        )}
      </div>

      <CustoMedioSecao custo={custo} totalDeEmpresas={empresas.length} podeTrocar={podeTrocarCusto} />
    </section>
  );
}
