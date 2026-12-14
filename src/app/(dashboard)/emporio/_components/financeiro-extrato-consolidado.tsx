import type { ExtratoConsolidadoView, PosicaoView } from "@/lib/actions/emporio-financeiro";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { FAIXA_DAQUI_PARA_FRENTE, ROTULO_AGENDADO, textoDoCartao, textoDoDepois } from "./financeiro-extrato";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";

const ROTULO_DO_LUGAR = { gaveta: "Gaveta", gerencia: "Com a gerência", conta: "Conta" } as const;
const ROTULO_DA_CONTRAPARTE = { cliente: "Cliente", fornecedor: "Fornecedor" } as const;

/** O máximo que o servidor aceita num extrato junto (`MAXIMO_DE_LUGARES_DO_EXTRATO`). */
const MAXIMO = 10;

/**
 * Escolher vários lugares para um extrato só. É um formulário GET (a página server relê, sem JavaScript): as
 * caixas marcadas viram `?lugares=conta:ID,gaveta:ID`, e o resto do que a tela mantém na URL segue em campos
 * escondidos. Um lugar só abre o extrato simples, com a conferência com o banco.
 */
export function JuntarLugaresForm({
  posicoes,
  marcados,
  caminho,
  preservar,
}: {
  posicoes: PosicaoView[];
  /** Os lugares marcados agora, no formato `tipo:id`. */
  marcados: string[];
  caminho: string;
  /** O que a tela mantém na URL (empresa, loja, período, páginas). */
  preservar: Record<string, string | undefined>;
}) {
  if (posicoes.length < 2) return null;
  return (
    <details open={marcados.length > 1} className="rounded-lg border border-borda bg-superficie p-4">
      <summary className="cursor-pointer text-sm font-medium text-texto">Juntar vários lugares num extrato só</summary>
      <form method="get" action={caminho} className="mt-3 space-y-3">
        {Object.entries(preservar).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
        <fieldset className="grid gap-1 sm:grid-cols-2">
          <legend className="mb-1 text-sm text-texto-secundario">Escolha de 2 a {MAXIMO} lugares.</legend>
          {posicoes.map((p) => {
            const valor = `${p.kind}:${p.id}`;
            const id = `juntar-${p.kind}-${p.id}`;
            return (
              <div key={valor} className="flex min-h-11 items-center gap-2 sm:min-h-9">
                <input
                  id={id}
                  type="checkbox"
                  name="lugares"
                  value={valor}
                  defaultChecked={marcados.includes(valor)}
                  className="h-4 w-4 accent-primaria"
                />
                <Label htmlFor={id} className="font-normal">
                  {p.name} <span className="text-texto-secundario">({ROTULO_DO_LUGAR[p.kind]})</span>
                </Label>
              </div>
            );
          })}
        </fieldset>
        <Button type="submit" variant="outline" size="sm">
          Ver o extrato junto
        </Button>
      </form>
    </details>
  );
}

function Total({ rotulo, valor, destaque = false }: { rotulo: string; valor: number; destaque?: boolean }) {
  return (
    <p className="text-texto-secundario">
      {rotulo}: <strong className={destaque ? "text-perigo-tinta" : "text-texto"}>{reaisBr(valor)}</strong>
    </p>
  );
}

/**
 * O extrato de vários lugares: as linhas mescladas por data e hora, com o lugar, a contraparte (cliente ou
 * fornecedor) e o saldo corrido do conjunto. A transferência entre dois lugares do próprio extrato aparece nas
 * duas pontas, marcada "Interna", e não entra nas entradas e saídas externas.
 */
export function ExtratoConsolidado({ extrato }: { extrato: ExtratoConsolidadoView }) {
  const { totals } = extrato;
  return (
    <div className="space-y-3">
      <p className="text-sm text-texto-secundario">
        Lugares:{" "}
        <strong className="text-texto">
          {extrato.places.map((p) => `${p.name} (${ROTULO_DO_LUGAR[p.kind]})`).join(", ")}
        </strong>
      </p>
      <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
        <Total rotulo="Saldo de abertura" valor={extrato.opening_balance} />
        <Total rotulo="Entradas externas" valor={totals.inflow_external} />
        <Total rotulo="Saídas externas" valor={totals.outflow_external} />
        <Total rotulo="Transferências internas" valor={totals.internal} />
        <Total rotulo="Saldo de fechamento" valor={extrato.closing_balance} destaque={extrato.closing_balance < 0} />
      </div>
      <p className="text-xs text-texto-secundario">
        A transferência entre dois lugares deste extrato aparece nas duas pontas, como interna, e fica fora das entradas
        e saídas: o saldo de cada lugar continua certo e o do conjunto não muda.
      </p>
      {extrato.balance_with_scheduled !== null && (
        <p className="text-sm text-texto-secundario">
          Com agendados: <strong className="text-texto">{reaisBr(extrato.balance_with_scheduled)}</strong>
        </p>
      )}
      {extrato.lines.length === 0 && extrato.projected.length === 0 ? (
        <EmptyState titulo="Nada neste período">Sem movimentos nem parcelas de cartão entre as datas escolhidas.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Lugar</TableHead>
              <TableHead>O quê</TableHead>
              <TableHead>Contraparte</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Saldo corrido</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {extrato.lines.map((l) => {
              const entrada = l.direction === "entrada";
              return (
                <TableRow key={`${l.place.kind}-${l.place.id}-${l.kind}-${l.id}`}>
                  <TableCell>{dataBr(l.occurred_on)}</TableCell>
                  <TableCell className="text-sm">
                    {l.place.name}
                    <span className="block text-xs text-texto-secundario">{ROTULO_DO_LUGAR[l.place.kind]}</span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {l.description}
                    {l.internal && (
                      <Badge variant="blue" className="ml-2">
                        Interna
                      </Badge>
                    )}
                    {l.establishment_name && (
                      <span className="block text-xs text-texto-secundario">{l.establishment_name}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {l.counterparty ? (
                      <>
                        {l.counterparty.name}
                        <span className="block text-xs text-texto-secundario">
                          {ROTULO_DA_CONTRAPARTE[l.counterparty.kind]}
                        </span>
                      </>
                    ) : (
                      "-"
                    )}
                  </TableCell>
                  <TableCell
                    className={cn(l.internal ? "text-texto-secundario" : entrada ? "text-sucesso-tinta" : "text-perigo-tinta")}
                  >
                    {entrada ? "+" : "-"} {reaisBr(l.amount)}
                  </TableCell>
                  <TableCell className={l.negative_balance ? "font-semibold text-perigo-tinta" : undefined}>
                    {reaisBr(l.running_balance)}
                    {l.negative_balance && (
                      <Badge variant="red" className="ml-2">
                        Negativo
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {extrato.projected.length > 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="py-2 text-xs font-semibold uppercase tracking-wide text-texto-discreto">
                  {FAIXA_DAQUI_PARA_FRENTE}
                </TableCell>
              </TableRow>
            )}
            {extrato.projected.map((p, i) => {
              if (p.kind === "depois") {
                return (
                  <TableRow key={`projetado-depois-${i}`}>
                    <TableCell />
                    <TableCell className="text-sm">Todas as contas</TableCell>
                    <TableCell className="text-sm text-texto-secundario">{textoDoDepois(p.count, p.after)}</TableCell>
                    <TableCell />
                    <TableCell className={p.amount >= 0 ? "text-sucesso-tinta" : "text-perigo-tinta"}>
                      {p.amount >= 0 ? "+" : "-"} {reaisBr(Math.abs(p.amount))}
                    </TableCell>
                    <TableCell className="text-texto-secundario">{reaisBr(p.running_balance)}</TableCell>
                  </TableRow>
                );
              }
              if (p.kind === "cartao") {
                return (
                  <TableRow key={`projetado-cartao-${p.place.id}-${p.date}`}>
                    <TableCell>{dataBr(p.date)}</TableCell>
                    <TableCell className="text-sm">{p.place.name}</TableCell>
                    <TableCell className="text-sm">
                      {textoDoCartao(p.count)}
                      <Badge variant="gray" className="ml-2">
                        {ROTULO_AGENDADO}
                      </Badge>
                    </TableCell>
                    <TableCell />
                    <TableCell className="text-sucesso-tinta">+ {reaisBr(p.amount)}</TableCell>
                    <TableCell className="text-texto-secundario">{reaisBr(p.running_balance)}</TableCell>
                  </TableRow>
                );
              }
              const l = p.line;
              return (
                <TableRow key={`projetado-${l.place.id}-${l.kind}-${l.id}`}>
                  <TableCell>{dataBr(l.occurred_on)}</TableCell>
                  <TableCell className="text-sm">{l.place.name}</TableCell>
                  <TableCell className="text-sm">
                    {l.description}
                    <Badge variant="gray" className="ml-2">
                      {ROTULO_AGENDADO}
                    </Badge>
                    {l.establishment_name && (
                      <span className="block text-xs text-texto-secundario">{l.establishment_name}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{l.counterparty ? l.counterparty.name : "-"}</TableCell>
                  <TableCell className={l.direction === "entrada" ? "text-sucesso-tinta" : "text-perigo-tinta"}>
                    {l.direction === "entrada" ? "+" : "-"} {reaisBr(l.amount)}
                  </TableCell>
                  <TableCell className="text-texto-secundario">{reaisBr(p.running_balance)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
