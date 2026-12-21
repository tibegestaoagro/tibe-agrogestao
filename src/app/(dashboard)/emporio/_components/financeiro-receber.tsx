import type { ReactNode } from "react";
import type { AntecipacaoView } from "@/lib/actions/emporio-antecipacao";
import type { AReceberView, TituloAvulsoAReceberView } from "@/lib/actions/emporio-financeiro";
import { pode, type PapelContexto } from "@/lib/emporio/papel";
import { chequeIncompleto } from "@/lib/emporio/cheque";
import Link from "next/link";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import type { ChequeView } from "@/lib/actions/emporio-caixa";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { NomeDoCliente, VendaLink } from "./amarras";
import { noRecorte, valorDoFiadoNoRecorte } from "./recorte";
import { BoletosLista } from "./boletos-lista";
import { CartoesAReceber } from "./cartoes-a-receber";
import { ChequeAcoes } from "./cheque-acoes";
import { FiadoPorCliente, type ManualDoFiado } from "./fiado-por-cliente";
import { FiadoPorTitulo } from "./fiado-por-titulo";
import { montarLinhasDeTitulos } from "@/lib/emporio/titulos-a-receber";
import { ContaAReceberForm } from "./conta-a-receber-form";
import { TitulosAvulsosLista } from "./titulos-avulsos-lista";
import { rotuloDaParcela } from "./rotulo-da-parcela";
import type { CaixaDaLoja } from "./caixas-da-loja";
import { SituacaoDoCheque } from "./cheque-situacao";
import { AbasDaTela } from "./abas-da-tela";

/** O filtro de situação da aba Cheques (`?situacao=`). Vazio é a carteira inteira; `repassado` sai da carteira e vem da lista própria. */
export const SITUACOES_DO_CHEQUE = [
  { valor: "", rotulo: "Toda a carteira" },
  { valor: "recebido", rotulo: "Na carteira" },
  { valor: "reapresentado", rotulo: "Reapresentados" },
  { valor: "depositado", rotulo: "Depositados" },
  { valor: "repassado", rotulo: "Repassados" },
] as const;
export type SituacaoDoChequeNaUrl = (typeof SITUACOES_DO_CHEQUE)[number]["valor"];

type VerRecorte = "vencido" | "hoje" | "a_vencer" | null;
/** As abas do A receber que esta tela lista (a dos Vencidos é a Cobrança, feita por outro componente). */
export type AbaDaLista = "fiado" | "cheques" | "boletos" | "cartoes";

/**
 * O que cada aba lista naquele recorte. A página soma isto para o título da aba e a tela mostra
 * a mesma lista: os dois saem daqui, para o total sempre bater com as linhas.
 */
export function recortarReceber(dados: AReceberView & { manual_titles: TituloAvulsoAReceberView[] }, ver: VerRecorte, hoje: string, soACompletar: boolean) {
  const fiado = ver ? dados.fiado.filter((c) => valorDoFiadoNoRecorte(c, ver) > 0) : dados.fiado;
  const cheques = soACompletar
    ? dados.checks.filter(chequeIncompleto)
    : ver
      ? dados.checks.filter((c) => c.good_for !== null && noRecorte(ver, hoje, c.good_for))
      : dados.checks;
  const boletos = ver ? dados.boletos.filter((b) => noRecorte(ver, hoje, b.due_on)) : dados.boletos;
  // Vencido do cartão é a parcela atrasada; Hoje inclui o que já caiu e espera conferência.
  const cartoes = ver
    ? dados.cards.filter((p) =>
        ver === "vencido"
          ? p.status === "atrasada"
          : ver === "hoje"
            ? noRecorte("hoje", hoje, p.effective_on) || p.status === "a_conferir"
            : noRecorte(ver, hoje, p.effective_on),
      )
    : dados.cards;
  // O título de cliente já está no fiado; aqui só o de devedor "outro" (nome livre), que não tem ficha.
  const avulsos = dados.manual_titles.filter((t) => t.customer_id === null && (!ver || noRecorte(ver, hoje, t.due_date)));
  return { fiado, cheques, boletos, cartoes, avulsos };
}

/** As quatro listas do "A receber", uma por aba: fiado por cliente, cheques em carteira, boletos e cartões por data. */
export function FinanceiroReceber({
  aba,
  dados,
  papel,
  lojas,
  caixas,
  contasDoBanco,
  usuarioId,
  antecipacoes,
  paginacaoAntecipacoes = null,
  ver = null,
  soACompletar = false,
  hoje,
  padraoId = null,
  loja = "",
  previsoes = {},
  situacao = "",
  repassados = [],
  modo = "titulo",
  hrefsDoModo = { titulo: "/emporio/financeiro/receber", cliente: "/emporio/financeiro/receber?modo=cliente" },
  empresa = "",
  hrefDeImpressao,
}: {
  /** Q526: o endereço da folha A4 da vista por título, montado pela página (que conhece os filtros). */
  hrefDeImpressao?: string;
  /** A empresa do filtro da tela (vazia: todas); os endereços de volta a levam adiante. */
  empresa?: string;
  /** C73: a vista da aba Fiado. Por título é a padrão; `?modo=cliente` traz a vista por cliente. */
  modo?: "titulo" | "cliente";
  /** Os endereços que alternam a vista, montados pela página (que conhece o período e o recorte). */
  hrefsDoModo?: { titulo: string; cliente: string };
  /** `?situacao=`: filtra a aba Cheques. */
  situacao?: SituacaoDoChequeNaUrl;
  /** Os cheques repassados a fornecedor (fora da carteira), lidos pela página só quando `situacao` é `repassado`. */
  repassados?: ChequeView[];
  /** AAAA-MM-DD por lançamento aberto, quando houver previsão de liquidação (a página lê do banco). */
  previsoes?: Record<string, string | null>;
  /** A aba aberta: só a lista dela é montada. */
  aba: AbaDaLista;
  /** A loja do filtro da tela (vazia: todas). */
  loja?: string;
  /** Frente A: o cartão ativo da faixa (`?ver=`), sem o "recebido", que troca a tela por outra lista. */
  ver?: VerRecorte;
  /** `?cheques=a_completar` (o "Ver os cheques" do Hoje): só a seção dos cheques, só os que faltam dados. Vence o `ver`. */
  soACompletar?: boolean;
  /** Hoje em Brasília (AAAA-MM-DD), a régua do recorte. */
  hoje: string;
  /** O cliente padrão, que não vira link. */
  padraoId?: string | null;
  antecipacoes: AntecipacaoView[];
  /** A barra de páginas das antecipações (montada na página server, que conhece a URL). */
  paginacaoAntecipacoes?: ReactNode;
  dados: AReceberView & { manual_titles: TituloAvulsoAReceberView[] };
  papel: PapelContexto;
  /** As lojas que o recebimento pode escolher (uma só quando a tela está filtrada). */
  lojas: { id: string; name: string }[];
  caixas: CaixaDaLoja[];
  contasDoBanco: { id: string; name: string }[];
  usuarioId: string;
}) {
  // Quem não passa em `vendedor_da_loja` (o Financeiro) recebe só por PIX, na conta.
  const soPix = !pode(papel, "vendedor_da_loja");
  const nomeDaLoja = new Map(lojas.map((l) => [l.id, l.name]));
  const { fiado, cheques: daCarteira, cartoes, avulsos } = recortarReceber(dados, ver, hoje, soACompletar);
  const cheques =
    situacao === "repassado" ? repassados : situacao ? daCarteira.filter((c) => c.status === situacao) : daCarteira;
  // Criar, prever e cancelar conta a receber manual: Gestor da loja, Financeiro, Gerente geral e Dono (o servidor confere de novo).
  const podeGestao = pode(papel, "gestor_da_loja") || pode(papel, "dinheiro");
  const manuais: Record<string, ManualDoFiado> = {};
  for (const t of dados.manual_titles) {
    if (t.customer_id === null) continue;
    manuais[t.entry_id] = {
      rotulo: [rotuloDaParcela(t) ?? "Conta a receber", t.document].filter(Boolean).join(", "),
      installments: t.installments,
    };
  }
  // O endereço de volta: a mesma aba Cheques, sem o filtro dos cheques (a loja vem do topo).
  const enderecoDeTudo = `/emporio/financeiro/receber?aba=cheques${empresa ? `&empresa=${encodeURIComponent(empresa)}` : ""}`;
  const trazAnteriores = ver === "hoje" && cartoes.some((p) => p.status === "a_conferir" && p.effective_on.slice(0, 10) < hoje);
  // Antecipar é de quem gere a loja da parcela ou cuida do dinheiro (o servidor confere de novo).
  const lojasQueAntecipam = [...new Set(dados.cards.map((c) => c.establishment_id))].filter(
    (id) => pode(papel, "dinheiro") || pode(papel, "gestor_da_loja", id),
  );

  return (
    <div className="space-y-8">
      {aba === "fiado" && podeGestao && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <ContaAReceberForm lojas={lojas} hoje={hoje} lojaInicial={loja} />
        </div>
      )}

      {aba === "fiado" && (
        <AbasDaTela
          rotulo="Vista do fiado"
          atual={modo}
          abas={[
            { valor: "titulo", rotulo: "Por título", href: hrefsDoModo.titulo },
            { valor: "cliente", rotulo: "Por cliente", href: hrefsDoModo.cliente },
          ]}
        />
      )}

      {aba === "fiado" && modo === "titulo" && (
        <FiadoPorTitulo
          linhas={montarLinhasDeTitulos(dados.fiado, dados.manual_titles, hoje, ver)}
          ver={ver}
          padraoId={padraoId}
          lojas={lojas}
          caixas={caixas}
          usuarioId={usuarioId}
          soPix={soPix}
          podeMudarData={pode(papel, "dinheiro")}
          podeDarDesconto={pode(papel, "gestor_da_loja") || pode(papel, "dinheiro")}
          porLoja={loja === ""}
          hrefDeImpressao={hrefDeImpressao}
        />
      )}

      {aba === "fiado" && modo === "cliente" && (
        <FiadoPorCliente
          clientes={fiado}
          ver={ver}
          hoje={hoje}
          padraoId={padraoId}
          lojas={lojas}
          caixas={caixas}
          usuarioId={usuarioId}
          soPix={soPix}
          podeReceber
          podeMudarData={pode(papel, "dinheiro")}
          podeDarDesconto={pode(papel, "gestor_da_loja") || pode(papel, "dinheiro")}
          manuais={manuais}
          previsoes={previsoes}
          podePrever={podeGestao}
          podeCancelar={podeGestao}
          semVazio={avulsos.length > 0}
        />
      )}

      {aba === "fiado" && modo === "cliente" && (
        <TitulosAvulsosLista
          titulos={avulsos}
          previsoes={previsoes}
          hoje={hoje}
          caixas={caixas}
          usuarioId={usuarioId}
          soPix={soPix}
          podeReceber
          podePrever={podeGestao}
          podeCancelar={podeGestao}
        />
      )}

      {aba === "cheques" && (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-texto">Cheques em carteira</h2>
        {soACompletar && (
          <p className="text-sm text-texto-secundario">
            Mostrando só os cheques a completar.{" "}
            <Link href={enderecoDeTudo} className="font-medium text-texto-marca hover:underline">
              Ver tudo o que receber
            </Link>
          </p>
        )}
        <AbasDaTela
          rotulo="Situação do cheque"
          atual={situacao || "todas"}
          abas={SITUACOES_DO_CHEQUE.map((s) => ({
            valor: s.valor || "todas",
            rotulo: s.rotulo,
            href: s.valor ? `${enderecoDeTudo}&situacao=${s.valor}` : enderecoDeTudo,
          }))}
        />
        {cheques.length === 0 ? (
          <EmptyState
            titulo={
              situacao === "repassado"
                ? "Nenhum cheque repassado"
                : situacao
                  ? "Nenhum cheque nesta situação"
                  : soACompletar
                    ? "Nenhum cheque a completar"
                    : ver
                      ? "Nenhum cheque neste recorte"
                      : "Nenhum cheque na carteira"
            }
          >
            {situacao === "repassado"
              ? "Os cheques entregues a fornecedores em pagamento de contas aparecem aqui."
              : situacao
                ? "Escolha outra situação para ver os demais."
                : soACompletar
              ? "Todos os cheques da carteira já têm os dados obrigatórios."
              : ver
                ? "Nenhum cheque tem bom para essa data. Use Ver tudo para voltar."
                : "Os cheques recebidos e ainda não compensados aparecem aqui, por data."}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cheque</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Bom para</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cheques.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium text-texto">
                    nº {c.number ?? "-"}
                    <span className="block text-xs font-normal text-texto-secundario">
                      {c.bank ?? "-"}, {nomeDaLoja.get(c.establishment_id) ?? "Loja"}
                    </span>
                  </TableCell>
                  <TableCell>
                    <NomeDoCliente id={c.customer_id} nome={c.customer_name} padraoId={padraoId} />
                    <span className="block text-xs text-texto-secundario">Em nome de {c.holder_name}</span>
                    <VendaLink id={c.sale_id} numero={c.sale_number} className="block text-xs" />
                  </TableCell>
                  <TableCell>{c.good_for ? dataBr(c.good_for) : "-"}</TableCell>
                  <TableCell>{reaisBr(c.amount)}</TableCell>
                  <TableCell className="space-y-1">
                    <SituacaoDoCheque c={c} />
                  </TableCell>
                  <TableCell>
                    <ChequeAcoes
                      chequeId={c.id}
                      cheque={c}
                      situacao={c.status}
                      contas={contasDoBanco}
                      podeCompletar={pode(papel, "dinheiro") || pode(papel, "gestor_da_loja", c.establishment_id)}
                      podeDepositar={pode(papel, "chave:depositar_cheque", c.establishment_id) || pode(papel, "dinheiro")}
                      ehAdmin={pode(papel, "gestor_da_loja", c.establishment_id) || pode(papel, "dinheiro")}
                      podeMudarData={pode(papel, "dinheiro")}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      )}

      {aba === "boletos" && (
        <>
          <BoletosLista
            iniciais={dados.boletos}
            loja={lojas.length === 1 ? lojas[0].id : ""}
            contas={contasDoBanco}
            ehDinheiro={pode(papel, "dinheiro")}
            lojasDoGestor={lojas.filter((l) => pode(papel, "gestor_da_loja", l.id)).map((l) => l.id)}
            recorte={ver ? { ver, hoje } : null}
            padraoId={padraoId}
          />
        </>
      )}

      {aba === "cartoes" && (
        <>
          <CartoesAReceber
            cards={cartoes}
            todasAsParcelas={dados.cards}
            antecipacoes={antecipacoes}
            paginacao={paginacaoAntecipacoes}
            lojasQueAntecipam={lojasQueAntecipam}
            padraoId={padraoId}
            semAtrasadoNoFiltro={ver === "vencido"}
            podeConferir={pode(papel, "dinheiro")}
            loja={loja}
            nota={trazAnteriores ? "Vence hoje mostra também as parcelas de dias anteriores que ainda esperam conferência." : null}
          />
        </>
      )}
    </div>
  );
}
