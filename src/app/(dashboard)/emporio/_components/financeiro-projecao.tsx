import Link from "next/link";
import type { FluxoDeCaixaView } from "@/lib/actions/emporio-projecao";
import { AGRUPAMENTOS_DO_FLUXO, type AgrupamentoDoFluxo } from "@/lib/emporio/projecao";
import { reaisBr } from "@/lib/numero-br";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { SemVencimentoBloco } from "./financeiro-relatorios";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";

const ROTULO_DO_AGRUPAMENTO: Record<AgrupamentoDoFluxo, string> = {
  dia: "Dia",
  semana: "Semana",
  mes: "Mês",
  trimestre: "Trimestre",
  semestre: "Semestre",
  ano: "Ano",
};

/** Quantos dias críticos a faixa lista: o resto vira "e mais N" (o período vai até 400 dias). */
const CRITICOS_VISIVEIS = 12;

const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const ddmm = (iso: string) => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");

/** Os botões-link de agrupamento: quem chama monta o endereço de cada um (preservando período e empresa), e o atual fica marcado. */
export function FluxoAgrupamentos({
  agrupar,
  hrefDe,
}: {
  agrupar: AgrupamentoDoFluxo;
  hrefDe: (agrupar: AgrupamentoDoFluxo) => string;
}) {
  return (
    <nav aria-label="Agrupamento do fluxo de caixa" className="flex flex-wrap gap-2">
      {AGRUPAMENTOS_DO_FLUXO.map((a) => (
        <Link
          key={a}
          href={hrefDe(a)}
          aria-current={a === agrupar ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria sm:min-h-9",
            a === agrupar
              ? "border-primaria bg-primaria text-sobre-primaria"
              : "border-borda bg-superficie text-texto hover:border-borda-forte",
          )}
        >
          {ROTULO_DO_AGRUPAMENTO[a]}
        </Link>
      ))}
    </nav>
  );
}

/** O saldo em reais, com a palavra "negativo" ao lado quando for o caso (a cor sozinha não basta). */
function Saldo({ valor }: { valor: number }) {
  return (
    <span className={cn("whitespace-nowrap", valor < 0 && "font-semibold text-perigo-tinta")}>
      {reaisBr(valor)}
      {valor < 0 && <span className="ml-1 text-xs font-medium">(negativo)</span>}
    </span>
  );
}

/** O fluxo de caixa por grupo; a linha dos grupos com saldo negativo em algum dia fica destacada. */
export function FluxoDeCaixaTabela({ fluxo }: { fluxo: FluxoDeCaixaView }) {
  if (fluxo.groups.length === 0) {
    return <EmptyState titulo="Nada para mostrar">Não há dias no período escolhido.</EmptyState>;
  }
  const criticos = fluxo.critical_dates;
  return (
    <div className="space-y-3">
      <p className="text-sm text-texto">
        Saldo inicial (antes de {dmy(fluxo.from)}): <strong>{reaisBr(fluxo.opening_balance)}</strong>. Saldo final (em {dmy(fluxo.to)}):{" "}
        <strong>{reaisBr(fluxo.closing_balance)}</strong>.
      </p>
      {criticos.length > 0 && (
        <section
          data-testid="dias-criticos"
          aria-labelledby="titulo-dias-criticos"
          className="space-y-2 rounded-lg border border-perigo-tinta/30 bg-perigo-suave p-5"
        >
          <h3 id="titulo-dias-criticos" className="text-base font-semibold text-perigo-tinta">
            {criticos.length === 1 ? "1 dia com saldo negativo" : `${criticos.length} dias com saldo negativo`}
          </h3>
          <ul className="space-y-1 text-sm text-perigo-tinta">
            {criticos.slice(0, CRITICOS_VISIVEIS).map((c) => (
              <li key={c.date} className="flex justify-between gap-3">
                <span>{dmy(c.date)}</span>
                <span className="shrink-0 font-medium">{reaisBr(c.closing_balance)}</span>
              </li>
            ))}
          </ul>
          {criticos.length > CRITICOS_VISIVEIS && (
            <p className="text-sm text-perigo-tinta">e mais {criticos.length - CRITICOS_VISIVEIS}. Agrupe por mês para ver o quadro todo.</p>
          )}
        </section>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{ROTULO_DO_AGRUPAMENTO[fluxo.group_by]}</TableHead>
            <TableHead>Entradas</TableHead>
            <TableHead>Saídas</TableHead>
            <TableHead>Saldo inicial</TableHead>
            <TableHead>Saldo final</TableHead>
            <TableHead>Menor saldo</TableHead>
            <TableHead>Maior saldo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fluxo.groups.map((g) => {
            const critico = g.min.balance < 0;
            return (
              <TableRow key={`${g.from}-${g.to}`} className={cn(critico && "bg-perigo-suave")} data-critico={critico ? "sim" : undefined}>
                <TableCell className="whitespace-nowrap">
                  {g.label}
                  {g.from !== g.to && (
                    <span className="block text-xs font-normal text-texto-secundario">
                      de {ddmm(g.from)} a {ddmm(g.to)}
                    </span>
                  )}
                  {critico && (
                    <>
                      {" "}
                      <Badge variant="red">saldo negativo</Badge>
                    </>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">{reaisBr(g.inflow)}</TableCell>
                <TableCell className="whitespace-nowrap">{reaisBr(g.outflow)}</TableCell>
                <TableCell>
                  <Saldo valor={g.opening_balance} />
                </TableCell>
                <TableCell className="font-semibold">
                  <Saldo valor={g.closing_balance} />
                </TableCell>
                <TableCell>
                  <Saldo valor={g.min.balance} />
                  <span className="block text-xs font-normal text-texto-secundario">em {dmy(g.min.date)}</span>
                </TableCell>
                <TableCell>
                  <Saldo valor={g.max.balance} />
                  <span className="block text-xs font-normal text-texto-secundario">em {dmy(g.max.date)}</span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {fluxo.overdue.count > 0 && (
        <section
          data-testid="atrasados-sem-previsao"
          aria-labelledby="titulo-atrasados"
          className="space-y-2 rounded-lg border border-atencao-tinta/30 bg-atencao-suave p-5"
        >
          <h3 id="titulo-atrasados" className="text-base font-semibold text-atencao-tinta">
            Atrasados sem previsão
          </h3>
          <p className="text-sm text-atencao-tinta">
            {fluxo.overdue.count} {fluxo.overdue.count === 1 ? "conta" : "contas"} com a data já passada: a receber{" "}
            <span className="whitespace-nowrap font-medium">{reaisBr(fluxo.overdue.receivables)}</span>, a pagar{" "}
            <span className="whitespace-nowrap font-medium">{reaisBr(fluxo.overdue.payables)}</span>. Ficam fora dos dias e do saldo
            projetado. Use Prever na conta para ela voltar ao dia certo.
          </p>
        </section>
      )}
      <SemVencimentoBloco r={fluxo.without_due} />
      {fluxo.notes.length > 0 && (
        <ul className="space-y-1 text-sm text-texto-secundario">
          {fluxo.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
