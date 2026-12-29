import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { lerLojaDoTopo } from "@/lib/emporio/loja-do-topo-servidor";
import { caixasDoAtor, listarChequesAction } from "@/lib/actions/emporio-caixa";
import { listarAntecipacoesAction } from "@/lib/actions/emporio-antecipacao";
import { listarContasAReceberAction } from "@/lib/actions/emporio-financeiro";
import { listarContasAReceberArquivadasAction } from "@/lib/actions/emporio-receber";
import { ContasArquivadas } from "../../_components/contas-arquivadas";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { dataBr, hojeEmBrasilia as hojeIsoEmBrasilia } from "@/lib/emporio/datas";
import { periodoDaUrl } from "@/lib/emporio/periodo";
import { abaDoReceber } from "@/lib/emporio/dinheiro-telas";
import { FAIXAS_DE_COBRANCA, listarCobrancaAction, type FaixaDeCobranca } from "@/lib/actions/emporio-credito";
import { reaisBr } from "@/lib/numero-br";
import { EmptyState } from "@/components/ui/empty-state";
import { idDoClientePadrao } from "../../_components/cliente-padrao";
import { Paginacao, paginaDaUrl } from "../../_components/paginacao";
import { PeriodoFiltro } from "../../_components/periodo-filtro";
import { EmpresaFiltro } from "../../_components/empresa-filtro";
import { lerEmpresaDaUrl, lojasDaEmpresaDaUrl } from "../../_components/empresa-da-url";
import { RecebidosLista } from "../../_components/recebidos-lista";
import { totalDaAbaCartoes, valorDoFiadoNoRecorte, verDoReceber } from "../../_components/recorte";
import { ResumoFaixa } from "../../_components/resumo-faixa";
import { paraCaixasDaLoja } from "../../_components/caixas-da-loja";
import { CabecalhoDaTela } from "../../_components/cabecalho-da-tela";
import { AbasDaTela } from "../../_components/abas-da-tela";
import { FaixaFiltro, FinanceiroCobranca } from "../../_components/financeiro-cobranca";
import { FinanceiroReceber, recortarReceber, SITUACOES_DO_CHEQUE } from "../../_components/financeiro-receber";

const CAMINHO = "/emporio/financeiro/receber";

/** Financeiro, "A receber": fiado por cliente, cheques em carteira e cartões por data. */
export default async function FinanceiroReceberPage({
  searchParams,
}: {
  searchParams: Promise<{
    loja?: string;
    ver?: string;
    cheques?: string;
    de?: string;
    ate?: string;
    pagina_ant?: string;
    aba?: string;
    faixa?: string;
    situacao?: string;
    modo?: string;
    empresa?: string;
    quem?: string;
  }>;
}) {
  const user = await requireFeaturePage("emporio");
  const {
    loja: lojaDaUrl = "",
    ver: verDaUrl,
    cheques: chequesDaUrl,
    de: deDaUrl,
    ate: ateDaUrl,
    pagina_ant: paginaAntDaUrl,
    aba: abaDaUrl,
    faixa: faixaDaUrl = "",
    situacao: situacaoDaUrl = "",
    modo: modoDaUrl,
    empresa: empresaDaUrl,
    quem: quemDaUrl,
  } = await searchParams;
  const quem = (quemDaUrl ?? "").trim();
  // C73: o A receber por título é a vista padrão do Fiado; `?modo=cliente` traz a por cliente.
  const modo = modoDaUrl === "cliente" ? "cliente" : "titulo";
  const situacao = SITUACOES_DO_CHEQUE.find((s) => s.valor === situacaoDaUrl)?.valor ?? "";
  const abaDaTela = abaDoReceber(abaDaUrl, chequesDaUrl);
  // `?ver=recebido` (links salvos, outras telas) abre a aba Recebidas; dentro dela, o recorte é sempre o do Recebido.
  const aba = verDaUrl === "recebido" ? "recebidas" : abaDaTela;
  const ver = aba === "recebidas" ? "recebido" : verDoReceber(verDaUrl);
  // Os links das outras abas nunca levam o `?ver=recebido`: ele as mandaria de volta para Recebidas.
  const verDosLinks = ver === "recebido" ? null : ver;
  const faixa = (FAIXAS_DE_COBRANCA as readonly string[]).includes(faixaDaUrl) ? (faixaDaUrl as FaixaDeCobranca) : "";
  // Filtro próprio (não é um valor do ?ver=): a faixa, o fiado e os cartões ficam como estão.
  const soACompletar = chequesDaUrl === "a_completar";
  // Sem `de` e `ate` válidos, o período é Este mês (o Recebido do cartão abre nele).
  const periodo = periodoDaUrl({ de: deDaUrl, ate: ateDaUrl }, hojeEmBrasilia());
  const hoje = hojeIsoEmBrasilia();
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/financeiro")) redirect("/emporio");

  const { lojas, loja: lojaDoTopo } = await lerLojaDoTopo(db, user, lojaDaUrl);
  const { empresas, empresa } = await lerEmpresaDaUrl(db, user, empresaDaUrl);
  const lojasDaEmpresa = await lojasDaEmpresaDaUrl(db, empresa);
  // Empresa e loja juntas valem como interseção: a loja do topo que é de outra empresa não vale (o servidor a recusaria).
  const lojaDeOutraEmpresa = !!(lojasDaEmpresa && lojaDoTopo && !lojasDaEmpresa.has(lojaDoTopo));
  const loja = lojaDeOutraEmpresa ? "" : lojaDoTopo;

  // C172: a visão Arquivadas (`?ver=arquivadas`) troca a tela inteira pela lista das contas arquivadas.
  const arquivadas = verDaUrl === "arquivadas";
  const podeGestao = pode(papel, "gestor_da_loja") || pode(papel, "dinheiro");
  const hrefDeArquivadas = (valor: boolean) => {
    const q = new URLSearchParams();
    if (valor) q.set("ver", "arquivadas");
    if (empresa) q.set("empresa", empresa);
    const qs = q.toString();
    return qs ? `${CAMINHO}?${qs}` : CAMINHO;
  };
  if (arquivadas) {
    const arquivadasRes = await listarContasAReceberArquivadasAction(db, user, { establishment_id: loja || undefined, lojas: lojasDaEmpresa });
    return (
      <div className="space-y-6">
        <CabecalhoDaTela
          titulo="A receber"
          caminho={[{ rotulo: "Dinheiro", href: "/emporio/financeiro" }]}
          ajuda="O que ainda vai entrar: fiado, contas a receber avulsas, cheques, boletos e parcelas de cartão."
        />
        {empresas.length > 1 && (
          <div className="space-y-2">
            <EmpresaFiltro empresas={empresas} empresa={empresa} caminho={CAMINHO} preservar={{ ver: "arquivadas" }} />
            {lojaDeOutraEmpresa && (
              <p className="text-sm text-texto-secundario">
                A loja escolhida no topo é de outra empresa, então esta tela mostra a empresa inteira. Troque a loja no topo para filtrar de novo.
              </p>
            )}
          </div>
        )}
        {arquivadasRes.ok ? (
          <ContasArquivadas
            lado="receber"
            podeVoltar={podeGestao}
            hrefDaLista={hrefDeArquivadas(false)}
            linhas={arquivadasRes.data.map((c) => ({
              entry_id: c.entry_id,
              conta: [c.customer_name ?? "Sem cliente", c.description].filter(Boolean).join(", "),
              detalhe: c.establishment_name,
              valor: c.amount,
              vencimento: c.due_date,
              arquivada_em: c.archived_at,
              motivo: c.archive_reason,
            }))}
          />
        ) : (
          <EmptyState titulo="Não foi possível ler as contas arquivadas">{arquivadasRes.message}</EmptyState>
        )}
      </div>
    );
  }

  const [dadosRes, cobrancaRes, antecipacoesRes, contasDoBanco, padraoId, repassadosRes] = await Promise.all([
    listarContasAReceberAction(db, user, {
      establishment_id: loja || undefined,
      lojas: lojasDaEmpresa,
      de: periodo.de,
      ate: periodo.ate,
      quem: ver === "recebido" ? quem : undefined,
    }),
    // A aba Vencidos (a antiga Cobrança) não usa o recorte; a leitura é barata e dá o total do título da aba.
    listarCobrancaAction(db, user, { establishment_id: loja || undefined, lojas: lojasDaEmpresa, faixa: faixa || undefined }),
    // Quem não antecipa recebe a recusa de permissão: a lista fica vazia, sem erro na tela.
    listarAntecipacoesAction(db, user, {
      establishment_id: loja || undefined,
      lojas: lojasDaEmpresa,
      page: paginaDaUrl(paginaAntDaUrl),
      per_page: 20,
    }),
    // Só id e nome, para escolher o destino ao depositar um cheque.
    db.bankAccount.findMany({ where: { archived_at: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    idDoClientePadrao(db),
    // Repassado já saiu da carteira: só se lê quando a aba Cheques pede essa situação.
    aba === "cheques" && situacao === "repassado"
      ? listarChequesAction(db, user, { establishment_id: loja || undefined, lojas: lojasDaEmpresa, status: "repassado" })
      : Promise.resolve(null),
  ]);
  // C19: a previsão de liquidação de cada título aberto da lista (vem nas views do fiado e dos títulos avulsos).
  const previsoes: Record<string, string | null> = dadosRes.ok
    ? Object.fromEntries([
        ...dadosRes.data.fiado.flatMap((c) => c.entries.map((e) => [e.entry_id, e.expected_on] as const)),
        ...dadosRes.data.manual_titles.map((t) => [t.entry_id, t.expected_on] as const),
      ])
    : {};
  // Quem recebe dinheiro em espécie precisa dos caixas abertos; o Financeiro só recebe PIX.
  const caixas = pode(papel, "vendedor_da_loja") ? paraCaixasDaLoja(await caixasDoAtor(db, user, lojas.map((l) => l.id))) : [];
  const lojasDoRecebimento = loja
    ? lojas.filter((l) => l.id === loja)
    : lojasDaEmpresa
      ? lojas.filter((l) => lojasDaEmpresa.has(l.id))
      : lojas;

  // Os demais parâmetros da tela seguem como vieram; só a página das antecipações muda.
  function hrefDaAntecipacao(n: number): string {
    const p = new URLSearchParams({ aba: "cartoes" });
    if (empresa) p.set("empresa", empresa);
    if (verDosLinks) p.set("ver", verDosLinks);
    if (deDaUrl) p.set("de", deDaUrl);
    if (ateDaUrl) p.set("ate", ateDaUrl);
    if (n > 1) p.set("pagina_ant", String(n));
    const texto = p.toString();
    return texto ? `${CAMINHO}?${texto}` : CAMINHO;
  }

  // O recorte da faixa filtra a aba aberta, e o título de cada aba soma o que ela lista (o mesmo recorte das listas).
  const verRecorte = ver === "recebido" ? null : ver;
  const recortado = dadosRes.ok ? recortarReceber(dadosRes.data, verRecorte, hoje, soACompletar && aba === "cheques") : null;
  const soma = (xs: number[]) => xs.reduce((t, x) => t + Math.round(x * 100), 0) / 100;
  const totais: Record<string, number | null> = {
    // A aba lista o fiado dos clientes e as contas avulsas de quem não é cliente: o título soma os dois.
    fiado: recortado
      ? soma([...recortado.fiado.map((c) => valorDoFiadoNoRecorte(c, verRecorte)), ...recortado.avulsos.map((t) => t.open)])
      : null,
    cheques: recortado ? soma(recortado.cheques.map((c) => c.amount)) : null,
    boletos: recortado ? soma(recortado.boletos.map((b) => b.amount)) : null,
    cartoes: recortado ? totalDaAbaCartoes(recortado.cartoes) : null,
    vencidos: cobrancaRes.ok ? soma(cobrancaRes.data.customers.map((c) => c.overdue_total)) : null,
  };
  // Q526: a folha A4 da vista por título relê com a mesma loja, empresa e recorte da tela.
  const paramsDaFolha = new URLSearchParams({ loja });
  if (empresa) paramsDaFolha.set("empresa", empresa);
  if (verRecorte) paramsDaFolha.set("ver", verRecorte);
  const hrefDeImpressao = `/emporio/imprimir/relatorio/contas-a-receber?${paramsDaFolha.toString()}`;
  const abaParam = aba === "fiado" ? undefined : aba;
  const hrefDaAba = (valor: string) => {
    const q = new URLSearchParams();
    if (valor !== "fiado") q.set("aba", valor);
    if (empresa) q.set("empresa", empresa);
    if (verDosLinks && valor !== "recebidas") q.set("ver", verDosLinks);
    if (deDaUrl) q.set("de", deDaUrl);
    if (ateDaUrl) q.set("ate", ateDaUrl);
    if (modo === "cliente") q.set("modo", "cliente");
    const qs = q.toString();
    return qs ? `${CAMINHO}?${qs}` : CAMINHO;
  };
  // Alterna a vista do Fiado e preserva o recorte e o período.
  const hrefDoModo = (valor: "titulo" | "cliente") => {
    const q = new URLSearchParams();
    if (empresa) q.set("empresa", empresa);
    if (verDosLinks) q.set("ver", verDosLinks);
    if (deDaUrl) q.set("de", deDaUrl);
    if (ateDaUrl) q.set("ate", ateDaUrl);
    if (valor === "cliente") q.set("modo", "cliente");
    const qs = q.toString();
    return qs ? `${CAMINHO}?${qs}` : CAMINHO;
  };
  const tituloDaAba = (valor: string, rotulo: string) =>
    totais[valor] === null ? rotulo : `${rotulo} ${reaisBr(totais[valor] as number)}`;
  const abas = (
    <AbasDaTela
      rotulo="Abas de A receber"
      atual={aba}
      abas={[
        { valor: "fiado", rotulo: tituloDaAba("fiado", "Fiado"), href: hrefDaAba("fiado") },
        { valor: "cheques", rotulo: tituloDaAba("cheques", "Cheques"), href: hrefDaAba("cheques") },
        { valor: "boletos", rotulo: tituloDaAba("boletos", "Boletos"), href: hrefDaAba("boletos") },
        { valor: "cartoes", rotulo: tituloDaAba("cartoes", "Cartões"), href: hrefDaAba("cartoes") },
        { valor: "vencidos", rotulo: tituloDaAba("vencidos", "Vencidos"), href: hrefDaAba("vencidos") },
        { valor: "recebidas", rotulo: "Recebidas", href: hrefDaAba("recebidas") },
      ]}
    />
  );

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo="A receber"
        caminho={[{ rotulo: "Dinheiro", href: "/emporio/financeiro" }]}
        ajuda="O que ainda vai entrar: fiado, contas a receber avulsas, cheques, boletos e parcelas de cartão."
      />

      {podeGestao && (
        <div className="flex justify-end">
          <Link href={hrefDeArquivadas(true)} className="text-sm font-medium text-texto-marca hover:underline">
            Arquivadas
          </Link>
        </div>
      )}

      {empresas.length > 1 && (
        <div className="space-y-2">
          <EmpresaFiltro
            empresas={empresas}
            empresa={empresa}
            caminho={CAMINHO}
            preservar={{ aba: abaParam, ver: verDosLinks ?? undefined, de: deDaUrl, ate: ateDaUrl, modo: modo === "cliente" ? "cliente" : undefined, quem: ver === "recebido" ? quem || undefined : undefined }}
          />
          {lojaDeOutraEmpresa && (
            <p className="text-sm text-texto-secundario">
              A loja escolhida no topo é de outra empresa, então esta tela mostra a empresa inteira. Troque a loja no topo para filtrar de novo.
            </p>
          )}
        </div>
      )}
      {dadosRes.ok && (
        <ResumoFaixa
          ativo={ver}
          caminho={CAMINHO}
          params={{ aba: aba === "recebidas" ? undefined : abaParam, faixa: faixa || undefined, de: periodo.de, ate: periodo.ate, modo: modo === "cliente" ? "cliente" : undefined, empresa: empresa || undefined }}
          cartoes={[
            { chave: "vencido", rotulo: "Vencido", ...dadosRes.data.summary.overdue, alerta: true },
            { chave: "hoje", rotulo: "Vence hoje", ...dadosRes.data.summary.due_today },
            { chave: "a_vencer", rotulo: "A vencer", ...dadosRes.data.summary.upcoming },
            {
              chave: "recebido",
              aba: "recebidas",
              rotulo: "Recebido no período",
              total: dadosRes.data.summary.received.total,
              count: dadosRes.data.summary.received.count,
              nota:
                [
                  dadosRes.data.summary.received.expected_pct === null
                    ? null
                    : `${dadosRes.data.summary.received.expected_pct}% do previsto`,
                  dadosRes.data.summary.received.direct.count > 0
                    ? `fora ${reaisBr(dadosRes.data.summary.received.direct.total)} em lançamento direto`
                    : null,
                ]
                  .filter(Boolean)
                  .join(", ") || undefined,
            },
          ]}
        />
      )}
      <PeriodoFiltro caminho={CAMINHO} de={periodo.de} ate={periodo.ate} extras={{ aba: abaParam, ver: verDosLinks ?? undefined, faixa: faixa || undefined, modo: modo === "cliente" ? "cliente" : undefined, empresa: empresa || undefined, quem: ver === "recebido" ? quem || undefined : undefined }} />

      {!dadosRes.ok ? (
        <EmptyState titulo="Não foi possível ler o que receber">{dadosRes.message}</EmptyState>
      ) : (
        <>
          {abas}
          {aba === "recebidas" ? (
            <RecebidosLista
              itens={dadosRes.data.received_items}
              encontros={dadosRes.data.offset_items}
              padraoId={padraoId}
              podeEstornarDireto={pode(papel, "dinheiro")}
              periodo={`De ${dataBr(periodo.de)} a ${dataBr(periodo.ate)}.`}
              caminho={CAMINHO}
              preservar={{ aba: "recebidas", de: periodo.de, ate: periodo.ate, empresa: empresa || undefined }}
              quem={quem}
              totalFiltrado={dadosRes.data.received_filtered_total}
            />
          ) : aba === "vencidos" ? (
            <div className="space-y-4">
              <FaixaFiltro faixa={faixa} ver={ver ?? ""} de={deDaUrl ?? ""} ate={ateDaUrl ?? ""} empresa={empresa} />
              {cobrancaRes.ok ? (
                <FinanceiroCobranca dados={cobrancaRes.data} loja={loja} />
              ) : (
                <EmptyState titulo="Não foi possível ler a cobrança">{cobrancaRes.message}</EmptyState>
              )}
            </div>
          ) : (
        <FinanceiroReceber
          aba={aba}
          ver={verDosLinks}
          soACompletar={soACompletar}
          loja={loja}
          empresa={empresa}
          hrefDeImpressao={hrefDeImpressao}
          hoje={hoje}
          padraoId={padraoId}
          previsoes={previsoes}
          situacao={situacao}
          modo={modo}
          hrefsDoModo={{ titulo: hrefDoModo("titulo"), cliente: hrefDoModo("cliente") }}
          repassados={repassadosRes?.ok ? repassadosRes.data : []}
          dados={dadosRes.data}
          papel={papel}
          lojas={lojasDoRecebimento}
          caixas={caixas}
          contasDoBanco={contasDoBanco}
          usuarioId={user.id}
          antecipacoes={antecipacoesRes.ok ? antecipacoesRes.data.linhas : []}
          paginacaoAntecipacoes={
            antecipacoesRes.ok ? (
              <Paginacao
                page={antecipacoesRes.data.page}
                perPage={antecipacoesRes.data.per_page}
                total={antecipacoesRes.data.total}
                hrefDe={hrefDaAntecipacao}
              />
            ) : null
          }
        />
          )}
        </>
      )}
    </div>
  );
}
