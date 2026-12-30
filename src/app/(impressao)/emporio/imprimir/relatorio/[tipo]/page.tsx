import { notFound } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio } from "@/lib/emporio/papel";
import { veAFolha } from "@/lib/emporio/paginas";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { dataCalendario, ehDataCalendario, somarDiasCalendario } from "@/lib/dia-calendario";
import { listarEstabelecimentosAction } from "@/lib/actions/emporio-catalogo";
import {
  lerAReceberPorIdadeAction,
  lerAPagarPorVencimentoAction,
  lerPosicaoPorLugarAction,
  lerDisponibilidadesAction,
} from "@/lib/actions/emporio-relatorios-financeiro";
import { lerFluxoProjetadoAction, lerFluxoDeCaixaAction } from "@/lib/actions/emporio-projecao";
import { AGRUPAMENTOS_DO_FLUXO, type AgrupamentoDoFluxo } from "@/lib/emporio/projecao";
import { lerExtratoConsolidadoAction, MAXIMO_DE_LUGARES_DO_EXTRATO } from "@/lib/actions/emporio-financeiro";
import { listarEmpresasAction } from "@/lib/actions/emporio-empresas";
import {
  RelatorioFinanceiroA4,
  TITULO_DO_RELATORIO,
  type DadosDoRelatorio,
} from "@/components/emporio/impresso/relatorio-financeiro-a4";
import { BotaoImprimir } from "@/components/emporio/impresso/botao-imprimir";
import {
  RelatorioEstatisticasA4,
  TITULO_DA_ESTATISTICA,
  type DadosDaEstatistica,
} from "@/components/emporio/impresso/relatorio-estatisticas-a4";
import { relatorioDeVendasAction, curvaAbcAction, podeVerLucroAction } from "@/lib/actions/emporio-relatorios";
import { MEDIDA_DO_SERVIDOR, medidaDaUrl } from "@/components/emporio/curva-medida";
import { resultadoPorLojaAction } from "@/lib/actions/emporio-resultado";
import { periodoDasEstatisticas } from "@/lib/emporio/estatisticas";
import { hojeEmBrasilia as hojeEmBrasiliaData } from "@/lib/emporio/cartao";
import { lerMes, mesAtualEmBrasilia, primeiroDia, textoDoMes } from "@/lib/emporio/mes";

import { listarContasAPagarAction, resumoDoAPagarAction, TETO_DE_CONTAS_A_PAGAR } from "@/lib/actions/emporio-despesas";
import { listarContasAReceberAction } from "@/lib/actions/emporio-financeiro";
import { listarArvoreAction } from "@/lib/actions/emporio-centros-de-custo";
import { lerEmpresaDaUrl, lojasDaEmpresaDaUrl } from "@/app/(dashboard)/emporio/_components/empresa-da-url";
import { noRecorte, verDoPagar, verDoReceber } from "@/app/(dashboard)/emporio/_components/recorte";
import { periodoDaUrl } from "@/lib/emporio/periodo";
import { contasDasPrimeirasLinhas } from "@/lib/emporio/dinheiro-telas";
import { montarLinhasDeTitulos, ordenarTitulos } from "@/lib/emporio/titulos-a-receber";
import {
  LIMITE_PADRAO_DE_CONTAS_A_PAGAR,
  linhasDasContasAPagar,
  linhasDasContasPagas,
  linhasDosTitulosAReceber,
  montarListaImpressa,
  periodoDasContas,
  soAsMarcadas,
  vencimentoDoPeriodo,
  doFornecedorOuPessoa,
} from "@/lib/emporio/contas-por-loja";

export const metadata = { title: "Imprimir relatório" };

const dmy = (iso: string) => iso.split("-").reverse().join("/");
const ROTULO_DO_AGRUPAR: Record<AgrupamentoDoFluxo, string> = {
  dia: "dia",
  semana: "semana",
  mes: "mês",
  trimestre: "trimestre",
  semestre: "semestre",
  ano: "ano",
};

/**
 * `/emporio/imprimir/relatorio/<tipo>?loja=&de=&ate=&dias=`: a mesma leitura das
 * telas do Financeiro, com o mesmo acesso, numa folha A4. Nunca imprime sozinha.
 */
export default async function ImprimirRelatorioPage({
  params,
  searchParams,
}: {
  params: Promise<{ tipo: string }>;
  searchParams: Promise<{ loja?: string; de?: string; ate?: string; dias?: string; agrupar?: string; medida?: string; mes?: string; lugares?: string; empresa?: string; aba?: string; centro?: string; ver?: string; quem?: string; ids?: string | string[] }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { tipo } = await params;
  const ehEstatistica = tipo in TITULO_DA_ESTATISTICA;
  if (!ehEstatistica && !(tipo in TITULO_DO_RELATORIO)) notFound();
  const q = await searchParams;

  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAFolha(papel, tipo, ehEstatistica)) notFound();

  const lojasRes = await listarEstabelecimentosAction(db, user);
  const lojas = lojasRes.ok ? lojasRes.data.map((l) => ({ id: l.id, name: l.name })) : [];
  const lojaEscolhida = lojas.find((l) => l.id === q.loja);
  const estab = lojaEscolhida?.id;

  const hoje = hojeEmBrasilia();

  if (ehEstatistica) {
    const lojaTexto = lojaEscolhida ? lojaEscolhida.name : "Todas as minhas lojas";
    let dadosE: DadosDaEstatistica;
    let periodoE: string;
    if (tipo === "resultado") {
      const mes = lerMes(q.mes) ?? mesAtualEmBrasilia();
      const res = await resultadoPorLojaAction(db, user, { month: textoDoMes(mes), establishment_id: estab });
      if (!res.ok) notFound();
      dadosE = { tipo: "resultado", r: res.data };
      periodoE = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(primeiroDia(mes));
    } else {
      const p = periodoDasEstatisticas({ de: q.de, ate: q.ate }, hojeEmBrasiliaData());
      const periodoTexto = `${dmy(p.de)} a ${dmy(p.ate)}`;
      periodoE = periodoTexto;
      if (tipo === "curva-abc") {
        const medida = medidaDaUrl(q.medida, await podeVerLucroAction(db, user));
        const res = await curvaAbcAction(db, user, {
          from: p.de,
          to: p.ate,
          establishment_id: estab,
          kind: "products",
          measure: MEDIDA_DO_SERVIDOR[medida],
        });
        if (!res.ok) notFound();
        dadosE = { tipo: "curva-abc", r: res.data };
      } else {
        const res = await relatorioDeVendasAction(db, user, { from: p.de, to: p.ate, establishment_id: estab });
        if (!res.ok) notFound();
        dadosE = tipo === "vendedores" ? { tipo: "vendedores", r: res.data.por_vendedor } : { tipo: "parados", r: res.data.parados };
      }
    }
    return (
      <main className="p-3 print:p-0">
        <div className="flex justify-center pb-3 print:hidden">
          <BotaoImprimir />
        </div>
        <RelatorioEstatisticasA4 d={dadosE} loja={lojaTexto} periodo={periodoE} emitidoEm={hoje} />
      </main>
    );
  }

  const deUrl = ehDataCalendario(q.de) ? q.de : "";
  const ateUrl = ehDataCalendario(q.ate) ? q.ate : "";
  let dados: DadosDoRelatorio;
  let periodo: string | null = null;

  // Entrega 4a: a empresa escolhida na tela (`?empresa=`) vai ao servidor como `company_id`; sem acesso à lista ou desconhecida, vale "todas".
  const empresasRes = tipo === "extrato" || tipo === "disponibilidades" || tipo === "fluxo" ? await listarEmpresasAction(db, user) : null;
  const empresaEscolhida = empresasRes && empresasRes.ok ? empresasRes.data.find((e) => e.id === q.empresa) : undefined;
  const recorteTexto = empresaEscolhida ? empresaEscolhida.name : "Todas as empresas";

  // Q526: a lista de contas da tela do A pagar ou do A receber. A loja e a empresa valem como na tela (a loja de
  // outra empresa não vale), e quem decide o que a pessoa vê é a mesma action da página.
  let lojaDaFolha: string | null = null;

  if (tipo === "contas-a-pagar" || tipo === "contas-a-receber") {
    const { empresas, empresa } = await lerEmpresaDaUrl(db, user, q.empresa);
    const lojasDaEmpresa = await lojasDaEmpresaDaUrl(db, empresa);
    const lojaId = estab && !(lojasDaEmpresa && !lojasDaEmpresa.has(estab)) ? estab : undefined;
    // Q657: quem não alcança todas as lojas lê só as dele.
    const todasAsLojas = papel.lojas === null ? "Todas as lojas" : "Todas as minhas lojas";
    lojaDaFolha = lojaId ? (lojaEscolhida?.name ?? todasAsLojas) : todasAsLojas;
    const partes: string[] = [];
    if (tipo === "contas-a-pagar") {
      const ehPagas = q.aba === "pagas" || q.ver === "pago";
      if (ehPagas) {
        const p = periodoDaUrl({ de: q.de, ate: q.ate }, hojeEmBrasiliaData());
        const res = await resumoDoAPagarAction(db, user, {
          establishment_id: lojaId,
          lojas: lojasDaEmpresa,
          de: p.de,
          ate: p.ate,
          quem: (q.quem ?? "").trim() || undefined,
          cost_center_id: q.centro || undefined,
        });
        if (!res.ok) notFound();
        partes.push(`Pagas de ${dmy(p.de)} a ${dmy(p.ate)}`);
        if ((q.quem ?? "").trim()) partes.push(`Quem recebeu: ${(q.quem ?? "").trim()}`);
        dados = {
          tipo,
          r: montarListaImpressa(linhasDasContasPagas(res.data.paid_items), {
            agrupar: !lojaId,
            rotuloDaData: "Pago em",
            rotuloDoValor: "Pago",
          }),
        };
      } else {
        const ver = verDoPagar(q.ver);
        const periodoDaLista = periodoDasContas(q);
        const quem = (q.quem ?? "").trim();
        const limite = TETO_DE_CONTAS_A_PAGAR;
        const res = await listarContasAPagarAction(db, user, {
          limit: limite,
          status: "pending",
          establishment_id: lojaId,
          lojas: lojasDaEmpresa,
          cost_center_id: q.centro || undefined,
          ...vencimentoDoPeriodo(periodoDaLista),
        });
        if (!res.ok) notFound();
        const daTela = ver && ver !== "pago" ? res.data.filter((c) => noRecorte(ver, hoje, c.due_date)) : res.data;
        // Q650: sem busca, sem cartão e sem marcadas, a folha sai com as contas das mesmas linhas da tela.
        const corte = !quem && !ver && q.ids === undefined ? contasDasPrimeirasLinhas(daTela, LIMITE_PADRAO_DE_CONTAS_A_PAGAR) : null;
        const contas = corte ? corte.contas : soAsMarcadas(doFornecedorOuPessoa(daTela, quem), q.ids);
        partes.push(`Em aberto em ${dmy(hoje)}`);
        if (periodoDaLista) partes.push(`Vencimento de ${dmy(periodoDaLista.de)} a ${dmy(periodoDaLista.ate)}`);
        if (quem) partes.push(`Fornecedor ou pessoa: ${quem}`);
        if (q.ids !== undefined) partes.push(contas.length === 1 ? "Só a 1 conta marcada" : `Só as ${contas.length} contas marcadas`);
        if (ver && ver !== "pago") partes.push({ vencida: "Só as vencidas", hoje: "Só as que vencem hoje", a_vencer: "Só as a vencer" }[ver]);
        dados = {
          tipo,
          r: montarListaImpressa(linhasDasContasAPagar(contas, hoje), {
            agrupar: !lojaId,
            rotuloDaData: "Vencimento",
            rotuloDoValor: "Saldo",
            // A folha avisa no teto da leitura ou no corte por linha.
            // Na folha só das marcadas nada foi cortado: saiu o que a pessoa escolheu na tela.
            cortada: q.ids === undefined && (res.data.length >= limite || !!corte?.cortada),
            limiteDoCorte: corte?.cortada ? LIMITE_PADRAO_DE_CONTAS_A_PAGAR : limite,
            unidadeDoCorte: corte?.cortada ? "linhas" : "contas",
          }),
        };
      }
      // Q595: o subcentro recorta as pendentes e as pagas.
      if (q.centro) {
        const arvore = await listarArvoreAction(db, user, { incluir_inativos: true });
        const centro = arvore.ok ? arvore.data.find((c) => c.id === q.centro) : undefined;
        if (centro) partes.push(`Subcentro: ${centro.code_label ?? centro.code} ${centro.name}`);
      }
    } else {
      const res = await listarContasAReceberAction(db, user, { establishment_id: lojaId, lojas: lojasDaEmpresa });
      if (!res.ok) notFound();
      const ver = verDoReceber(q.ver);
      const verRecorte = ver === "recebido" ? null : ver;
      const titulos = ordenarTitulos(montarLinhasDeTitulos(res.data.fiado, res.data.manual_titles, hoje, verRecorte), "vencimento", "asc");
      const nomes = new Map(lojas.map((l) => [l.id, l.name]));
      partes.push(`Em aberto em ${dmy(hoje)}`);
      if (verRecorte) partes.push({ vencido: "Só os vencidos", hoje: "Só os que vencem hoje", a_vencer: "Só os a vencer" }[verRecorte]);
      dados = {
        tipo,
        r: montarListaImpressa(linhasDosTitulosAReceber(titulos, (id) => nomes.get(id) ?? null), {
          agrupar: !lojaId,
          rotuloDaData: "Vencimento",
          rotuloDoValor: "Saldo",
        }),
      };
    }
    const empresaEscolhida = empresas.find((e) => e.id === empresa);
    if (empresaEscolhida) partes.push(`Empresa: ${empresaEscolhida.name}`);
    periodo = partes.join(" · ");
  } else if (tipo === "a-receber") {
    const res = await lerAReceberPorIdadeAction(db, user, { establishment_id: estab });
    if (res.ok) dados = { tipo, r: res.data };
    else notFound();
  } else if (tipo === "a-pagar") {
    const de = deUrl || hoje;
    const ate = ateUrl || somarDiasCalendario(de, 30);
    const res = await lerAPagarPorVencimentoAction(db, user, { establishment_id: estab, de: dataCalendario(de), ate: dataCalendario(ate) });
    if (!res.ok) notFound();
    dados = { tipo, r: res.data };
    periodo = `Vencimentos de ${dmy(de)} a ${dmy(ate)}`;
  } else if (tipo === "posicao") {
    const ate = ateUrl || hoje;
    const de = deUrl || somarDiasCalendario(ate, -29);
    const res = await lerPosicaoPorLugarAction(db, user, { establishment_id: estab, de: dataCalendario(de), ate: dataCalendario(ate) });
    if (!res.ok) notFound();
    dados = { tipo, r: res.data };
    periodo = `Movimento de ${dmy(de)} a ${dmy(ate)}`;
  } else if (tipo === "extrato") {
    const ate = ateUrl || hoje;
    const de = deUrl || somarDiasCalendario(ate, -29);
    const lugares = (q.lugares ?? "")
      .split(",")
      .map((k) => k.trim())
      .filter((k) => /^(conta|gaveta|gerencia):.+$/.test(k))
      .slice(0, MAXIMO_DE_LUGARES_DO_EXTRATO)
      .map((k) => ({ kind: k.slice(0, k.indexOf(":")) as "conta" | "gaveta" | "gerencia", id: k.slice(k.indexOf(":") + 1) }));
    if (lugares.length === 0) notFound();
    const res = await lerExtratoConsolidadoAction(db, user, {
      lugares,
      de: dataCalendario(de),
      ate: dataCalendario(ate),
      company_id: empresaEscolhida?.id,
    });
    if (!res.ok) notFound();
    dados = { tipo, r: res.data };
    periodo = `Extrato de ${dmy(de)} a ${dmy(ate)}`;
  } else if (tipo === "disponibilidades") {
    const res = await lerDisponibilidadesAction(db, user, { company_id: empresaEscolhida?.id });
    if (!res.ok) notFound();
    dados = { tipo, r: res.data };
    periodo = `Posição de ${dmy(hoje)}`;
  } else if (tipo === "fluxo") {
    const periodo4b = periodoDasEstatisticas({ de: q.de, ate: q.ate }, hojeEmBrasiliaData());
    const agrupar: AgrupamentoDoFluxo = (AGRUPAMENTOS_DO_FLUXO as readonly string[]).includes(q.agrupar ?? "")
      ? (q.agrupar as AgrupamentoDoFluxo)
      : "dia";
    const res = await lerFluxoDeCaixaAction(db, user, {
      de: periodo4b.de,
      ate: periodo4b.ate,
      agrupar,
      company_id: empresaEscolhida?.id,
    });
    if (!res.ok) notFound();
    dados = { tipo, r: res.data };
    periodo = `Fluxo de ${dmy(periodo4b.de)} a ${dmy(periodo4b.ate)}, por ${ROTULO_DO_AGRUPAR[agrupar]}`;
  } else {
    const dias = q.dias === "60" ? 60 : q.dias === "90" ? 90 : 30;
    const res = await lerFluxoProjetadoAction(db, user, { establishment_id: estab, days: dias });
    if (!res.ok) notFound();
    dados = { tipo: "projecao", r: res.data };
    periodo = `Próximos ${dias} dias`;
  }

  return (
    <main className="p-3 print:p-0">
      <div className="flex justify-center pb-3 print:hidden">
        <BotaoImprimir />
      </div>
      <RelatorioFinanceiroA4
        d={dados}
        loja={
          lojaDaFolha ??
          (tipo === "extrato" || tipo === "disponibilidades" || tipo === "fluxo" ? recorteTexto : lojaEscolhida ? lojaEscolhida.name : "Todas as lojas")
        }
        periodo={periodo}
        emitidoEm={hoje}
      />
    </main>
  );
}
