import Link from "next/link";
import type { ExtratoView, PosicaoView } from "@/lib/actions/emporio-financeiro";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";

import { AjudaDaTela } from "./ajuda-da-tela";
import { CarimboBotao } from "./carimbo-botao";
import { CarimboLoteBarra, CarimboLoteMarca } from "./carimbo-lote";
import { CorrigirDataBotao } from "./corrigir-data-botao";
import { NomeDoCliente, VendaLink } from "./amarras";
import { PeriodoFiltro, enderecoComPeriodo } from "./periodo-filtro";

/** O instante do carimbo como "dd/mm" no dia de Brasília (o ISO vem em UTC). */
function diaMesEmBrasilia(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(
    new Date(iso),
  );
}

const TEXTO_COM_AGENDADOS =
  "Soma o que já está lançado com data futura e as parcelas do cartão que ainda vão cair. As linhas aparecem no fim do extrato, depois de Daqui para frente.";

export const FAIXA_DAQUI_PARA_FRENTE = "Daqui para frente";
export const ROTULO_AGENDADO = "Agendado";

/** "Cartão: 3 parcelas" (singular para 1), a linha do dia entre os agendados. */
export const textoDoCartao = (n: number) => `Cartão: ${n} ${n === 1 ? "parcela" : "parcelas"}`;

/** O resumo do que fica depois do fim do período: "Mais 3 agendados depois de 31/12". */
export const textoDoDepois = (n: number, apos: string) =>
  `Mais ${n} ${n === 1 ? "agendado" : "agendados"} depois de ${dataBr(apos).slice(0, 5)}`;

const ROTULO_DO_LUGAR = { gaveta: "Gaveta", gerencia: "Com a gerência", conta: "Conta" } as const;

type OrigemDoFiltro = "" | "sem" | "manual" | "ofx";

const FILTROS_DE_ORIGEM: { valor: OrigemDoFiltro; rotulo: string }[] = [
  { valor: "", rotulo: "Todas as linhas" },
  { valor: "sem", rotulo: "Não conferidas" },
  { valor: "manual", rotulo: "Conferido à mão" },
  { valor: "ofx", rotulo: "Conferido pelo OFX" },
];

/** Escolher o período do extrato (`PeriodoFiltro`, na URL) e, na conta, o filtro por origem da conferência (o carimbo, no código). */
export function ExtratoPeriodo({
  loja,
  lugar,
  lugares = "",
  de,
  ate,
  mostrarFiltroCarimbo = false,
  origemDoCarimbo = "",
  preservar = {},
}: {
  loja: string;
  lugar: string;
  /** Vários lugares juntos (`tipo:id,tipo:id`), quando o extrato é o consolidado. */
  lugares?: string;
  de: string;
  ate: string;
  mostrarFiltroCarimbo?: boolean;
  origemDoCarimbo?: OrigemDoFiltro;
  /** O que mais a tela mantém na URL (as páginas do resto do Caixa). */
  preservar?: Record<string, string | undefined>;
}) {
  const caminho = "/emporio/caixa/extrato";
  const base = { ...preservar, loja, lugar, lugares: lugares || undefined, carimbo: origemDoCarimbo || undefined };
  return (
    <div className="space-y-3">
      <PeriodoFiltro caminho={caminho} de={de} ate={ate} extras={base} />
      {mostrarFiltroCarimbo && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar pela conferência">
          {FILTROS_DE_ORIGEM.map((f) => (
            <Button key={f.valor || "todas"} asChild variant={origemDoCarimbo === f.valor ? "default" : "outline"} size="sm">
              <a
                href={enderecoComPeriodo(caminho, { ...base, carimbo: f.valor || undefined }, de, ate)}
                aria-current={origemDoCarimbo === f.valor ? "true" : undefined}
              >
                {f.rotulo}
              </a>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A tabela das posições de caixa; cada lugar (gaveta, gerência e conta) leva ao seu extrato. */
export function PosicoesTabela({
  posicoes,
  total,
  lugarAtual,
  enderecoDoExtrato,
}: {
  posicoes: PosicaoView[];
  total: number;
  lugarAtual: string;
  enderecoDoExtrato: (kind: PosicaoView["kind"], id: string) => string;
}) {
  if (posicoes.length === 0) {
    return <EmptyState titulo="Nenhum lugar com dinheiro ainda">Gavetas, gerências e contas bancárias aparecem aqui.</EmptyState>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Lugar</TableHead>
          <TableHead>Saldo</TableHead>
          <TableHead>
            <span className="inline-flex items-center gap-2">
              Com agendados
              <AjudaDaTela rotulo="Sobre o saldo com agendados">{TEXTO_COM_AGENDADOS}</AjudaDaTela>
            </span>
          </TableHead>
          <TableHead>Extrato</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {posicoes.map((p) => {
          const aberto = lugarAtual === `${p.kind}:${p.id}`;
          return (
            <TableRow key={`${p.kind}-${p.id}`}>
              <TableCell className="font-medium text-texto">
                {p.name}
                <span className="block text-xs font-normal text-texto-secundario">{ROTULO_DO_LUGAR[p.kind]}</span>
              </TableCell>
              <TableCell>{reaisBr(p.balance)}</TableCell>
              <TableCell
                className={
                  p.balance_with_scheduled !== null && p.balance_with_scheduled !== p.balance
                    ? "font-semibold text-texto"
                    : "text-texto-secundario"
                }
              >
                {p.balance_with_scheduled === null ? "-" : reaisBr(p.balance_with_scheduled)}
              </TableCell>
              <TableCell>
                <Button asChild variant={aberto ? "default" : "outline"} size="sm">
                  <a href={enderecoDoExtrato(p.kind, p.id)}>{aberto ? "Aberto abaixo" : "Ver extrato"}</a>
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
        <TableRow>
          <TableCell className="font-semibold text-texto">Total</TableCell>
          <TableCell className="font-semibold text-texto">{reaisBr(total)}</TableCell>
          <TableCell />
          <TableCell />
        </TableRow>
      </TableBody>
    </Table>
  );
}

/** O extrato de um lugar: movimentos (e, na conta, parcelas de cartão) como linhas iguais, com saldo de abertura e de fechamento. */
export function ExtratoDoLugar({
  extrato,
  hoje,
  podeCarimbar = false,
  origemFiltrada = "",
  padraoId = null,
  ate,
  loja,
}: {
  extrato: ExtratoView;
  hoje: string;
  /** O fim do período: o fechamento só é o saldo de hoje quando o período vai até hoje (ou além). */
  ate?: string;
  podeCarimbar?: boolean;
  /** O filtro por origem do carimbo ligado na URL: os saldos seguem sendo os do extrato inteiro. */
  origemFiltrada?: OrigemDoFiltro;
  /** O cliente padrão, que não vira link. */
  padraoId?: string | null;
  /** A loja da URL ("todas" inclusive): o link da conciliação a leva adiante. */
  loja?: string;
}) {
  const ehConta = extrato.place.kind === "conta";
  const comCarimbo = ehConta && podeCarimbar;
  // Lote e Conferência só existem com carimbo; o resto (Data, O quê, Loja, Valor, Saldo) é fixo.
  const colunas = comCarimbo ? 7 : 5;
  return (
    <div className="space-y-3">
      <p className="text-sm text-texto-secundario">
        {ROTULO_DO_LUGAR[extrato.place.kind]}: <strong className="text-texto">{extrato.place.name}</strong>
        {extrato.account?.bank && <> (banco {extrato.account.bank})</>}
      </p>
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <p className="text-texto-secundario">
          Saldo de abertura: <strong className="text-texto">{reaisBr(extrato.opening_balance)}</strong>
        </p>
        <p className="text-texto-secundario">
          Saldo de fechamento: <strong className="text-texto">{reaisBr(extrato.closing_balance)}</strong>
        </p>
      </div>
      {extrato.balance_with_scheduled !== null && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-texto-secundario">
          {ate !== undefined && ate >= hoje && (
            <span>
              Saldo hoje: <strong className="text-texto">{reaisBr(extrato.closing_balance)}</strong> ·
            </span>
          )}
          <span>
            Com agendados: <strong className="text-texto">{reaisBr(extrato.balance_with_scheduled)}</strong>
          </span>
          <AjudaDaTela rotulo="Sobre o saldo com agendados">{TEXTO_COM_AGENDADOS}</AjudaDaTela>
        </p>
      )}
      {origemFiltrada !== "" && (
        <p role="status" className="rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">
          Filtro ligado ({FILTROS_DE_ORIGEM.find((f) => f.valor === origemFiltrada)?.rotulo.toLowerCase()}): as linhas
          abaixo são só as desse grupo. Os saldos de abertura e de fechamento e o valor a conferir são os do extrato
          inteiro.
        </p>
      )}
      {comCarimbo && (
        <Button asChild variant="outline" size="sm">
          <Link href={`/emporio/caixa/conciliacao?conta=${extrato.place.id}${loja ? `&loja=${encodeURIComponent(loja)}` : ""}`}>Conciliar com o extrato do banco</Link>
        </Button>
      )}
      {ehConta && (
        <p className="text-sm text-texto-secundario">
          A conferir no período:{" "}
          <strong className="text-texto">
            {reaisBr(extrato.unreconciled_total)} em {extrato.unreconciled_count}{" "}
            {extrato.unreconciled_count === 1 ? "linha" : "linhas"}
          </strong>
        </p>
      )}
      {comCarimbo && extrato.lines.some((l) => l.kind === "movimento") && <CarimboLoteBarra />}
      {extrato.lines.length === 0 && extrato.projected.length === 0 ? (
        <EmptyState titulo="Nada neste período">
          {origemFiltrada !== ""
            ? "Nenhuma linha desse grupo entre as datas escolhidas."
            : "Sem movimentos nem parcelas de cartão entre as datas escolhidas."}
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {comCarimbo && <TableHead className="w-10">Lote</TableHead>}
              <TableHead>Data</TableHead>
              <TableHead>O quê</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Saldo</TableHead>
              {comCarimbo && (
                <TableHead>
                  <span className="inline-flex items-center gap-2">
                    Conferência
                    <AjudaDaTela manual="/manual/emporio/dinheiro#conferir-com-o-banco" rotulo="Sobre a conferência com o banco">
                      Compare cada linha com o extrato do banco e clique em Conferir com o banco. O que não bate é PIX que não caiu ou valor lançado com erro.
                    </AjudaDaTela>
                  </span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {extrato.lines.map((l) => {
              const entrada = l.direction === "entrada";
              return (
                <TableRow key={`${l.kind}-${l.id}`}>
                  {comCarimbo && (
                    <TableCell>
                      {/* A parcela de cartão se confere pela conferência de cartão: fica fora do lote. */}
                      {l.kind === "movimento" ? (
                        <CarimboLoteMarca id={l.id} rotulo={`Marcar ${l.description} de ${dataBr(l.occurred_on)} para o lote`} />
                      ) : null}
                    </TableCell>
                  )}
                  <TableCell>{dataBr(l.occurred_on)}</TableCell>
                  <TableCell className={l.origin === "ajuste_cartao" ? "pl-6 text-sm text-texto-secundario" : "text-sm"}>
                    {l.counterparty ? `${l.description} · ${l.counterparty}` : l.description}
                    {l.kind === "cartao" && l.occurred_on > hoje && (
                      <Badge variant="gray" className="ml-2">
                        A cair
                      </Badge>
                    )}
                    {(l.customer_name || l.sale_number) && (
                      <div className="text-xs text-texto-secundario">
                        {l.customer_name && <NomeDoCliente id={l.customer_id} nome={l.customer_name} padraoId={padraoId} />}
                        {l.customer_name && l.sale_number ? ", " : ""}
                        {l.sale_number ? <VendaLink id={l.sale_id} numero={l.sale_number} minusculo /> : null}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{l.establishment_name ?? "-"}</TableCell>
                  <TableCell className={entrada ? "text-sucesso-tinta" : "text-perigo-tinta"}>
                    {entrada ? "+" : "-"} {reaisBr(l.amount)}
                    {l.kind === "cartao" && l.confirmed_net != null && (
                      <span className="block text-xs font-normal text-texto-secundario">
                        conferido {reaisBr(l.confirmed_net)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell
                    className={l.running_balance !== undefined && l.running_balance < 0 ? "text-perigo-tinta" : "text-texto"}
                  >
                    {l.running_balance === undefined ? "-" : reaisBr(l.running_balance)}
                  </TableCell>
                  {comCarimbo && (
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <CarimboBotao
                          kind={l.kind}
                          id={l.id}
                          carimbadoEm={l.reconciled_at ? diaMesEmBrasilia(l.reconciled_at) : null}
                          origem={l.reconciled_source}
                        />
                        {l.kind === "movimento" && l.origin === "venda" && !l.reconciled_at && (
                          <CorrigirDataBotao id={l.id} diaAtual={l.occurred_on} />
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {extrato.projected.length > 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={colunas} className="py-2 text-xs font-semibold uppercase tracking-wide text-texto-discreto">
                  {FAIXA_DAQUI_PARA_FRENTE}
                </TableCell>
              </TableRow>
            )}
            {extrato.projected.map((p, i) => {
              if (p.kind === "depois") {
                return (
                  <TableRow key={`projetado-depois-${i}`}>
                    {comCarimbo && <TableCell />}
                    <TableCell />
                    <TableCell className="text-sm text-texto-secundario">{textoDoDepois(p.count, p.after)}</TableCell>
                    <TableCell />
                    <TableCell className={p.amount >= 0 ? "text-sucesso-tinta" : "text-perigo-tinta"}>
                      {p.amount >= 0 ? "+" : "-"} {reaisBr(Math.abs(p.amount))}
                    </TableCell>
                    <TableCell className="text-texto-secundario">{reaisBr(p.running_balance)}</TableCell>
                    {comCarimbo && <TableCell />}
                  </TableRow>
                );
              }
              if (p.kind === "cartao") {
                return (
                  <TableRow key={`projetado-cartao-${p.date}`}>
                    {comCarimbo && <TableCell />}
                    <TableCell>{dataBr(p.date)}</TableCell>
                    <TableCell className="text-sm">
                      {textoDoCartao(p.count)}
                      <Badge variant="gray" className="ml-2">
                        {ROTULO_AGENDADO}
                      </Badge>
                    </TableCell>
                    <TableCell />
                    <TableCell className="text-sucesso-tinta">+ {reaisBr(p.amount)}</TableCell>
                    <TableCell className="text-texto-secundario">{reaisBr(p.running_balance)}</TableCell>
                    {comCarimbo && <TableCell />}
                  </TableRow>
                );
              }
              const l = p.line;
              const entrada = l.direction === "entrada";
              return (
                <TableRow key={`projetado-${l.id}`}>
                  {comCarimbo && <TableCell />}
                  <TableCell>{dataBr(l.occurred_on)}</TableCell>
                  <TableCell className="text-sm">
                    {l.counterparty ? `${l.description} · ${l.counterparty}` : l.description}
                    <Badge variant="gray" className="ml-2">
                      {ROTULO_AGENDADO}
                    </Badge>
                  </TableCell>
                  <TableCell>{l.establishment_name ?? "-"}</TableCell>
                  <TableCell className={entrada ? "text-sucesso-tinta" : "text-perigo-tinta"}>
                    {entrada ? "+" : "-"} {reaisBr(l.amount)}
                  </TableCell>
                  <TableCell className="text-texto-secundario">{reaisBr(p.running_balance)}</TableCell>
                  {comCarimbo && (
                    <TableCell>
                      {l.kind === "movimento" && l.origin === "venda" && !l.reconciled_at && (
                        <CorrigirDataBotao id={l.id} diaAtual={l.occurred_on} />
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
