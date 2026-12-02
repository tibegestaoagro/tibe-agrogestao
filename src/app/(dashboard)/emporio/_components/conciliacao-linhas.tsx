"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CandidatoView, LinhaDoExtratoView as LinhaSugeridaView } from "@/lib/actions/emporio-conciliacao";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";
import { IgnorarLinhaForm } from "./ignorar-linha-form";

const MAXIMO_DE_PARES = 500;
const ROTULO_DO_ALVO = { movimento: "Movimento", cartao: "Parcela de cartão" } as const;

function distancia(dias: number): string {
  if (dias === 0) return "mesmo dia";
  return dias === 1 ? "1 dia de diferença" : `${dias} dias de diferença`;
}

/**
 * As linhas abertas do extrato do banco, cada uma com o que o Tibé sugere ao lado. Confirmar liga a
 * linha ao movimento (ou à parcela) e carimba o lado do Tibé com a origem do extrato do banco: não
 * cria lançamento. A recusa do lote (par ruim, par que mudou) aparece aqui em cima e a lista é relida.
 */
export function ConciliacaoLinhas({ contaId, linhas }: { contaId: string; linhas: LinhaSugeridaView[] }) {
  const router = useRouter();
  const aviso = useAviso();
  const [pending, setPending] = useState(false);
  const [recusa, setRecusa] = useState<string | null>(null);
  // As fortes que a tela mostra (o período filtra a lista): o lote sai delas, nunca de um recálculo na conta inteira.
  const fortes = linhas.filter((l) => l.strong && l.candidates.length === 1).slice(0, MAXIMO_DE_PARES);
  const urlDeConfirmar = `/api/v1/emporio/bank-accounts/${contaId}/statement-lines/confirm`;

  async function enviar(corpo: Record<string, unknown>, sucesso: (n: number) => string) {
    setRecusa(null);
    setPending(true);
    const res = await apiPost<{ confirmed: number }>(urlDeConfirmar, corpo);
    setPending(false);
    if (res.ok) {
      aviso.sucesso(sucesso(res.data.confirmed));
      router.refresh();
      return;
    }
    // INVALID_PAIR e PAIR_CONFLICT trazem `details.line_id`: diz qual linha do banco travou o lote.
    const lid = typeof res.details?.line_id === "string" ? res.details.line_id : null;
    const culpada = lid ? linhas.find((l) => l.id === lid) : undefined;
    setRecusa(
      culpada
        ? `${res.message} (linha de ${dataBr(culpada.posted_on)}, ${reaisBr(Math.abs(culpada.amount))}). Nada foi confirmado.`
        : res.message,
    );
    aviso.erro(res.message);
    router.refresh();
  }

  const parDe = (linha: LinhaSugeridaView, c: CandidatoView) => ({
    line_id: linha.id,
    ...(c.kind === "movimento" ? { cash_movement_id: c.id } : { card_receivable_id: c.id }),
  });

  function confirmarUm(linha: LinhaSugeridaView, c: CandidatoView) {
    return enviar({ pairs: [parDe(linha, c)] }, () => "Par confirmado.");
  }

  if (linhas.length === 0) {
    return (
      <EmptyState titulo="Nenhuma linha do banco aberta">
        Importe um extrato OFX para começar, ou mude o período. As linhas já casadas ou ignoradas não aparecem aqui.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          onClick={() => enviar({ pairs: fortes.map((l) => parDe(l, l.candidates[0])) }, (n) => `${n} ${n === 1 ? "par confirmado" : "pares confirmados"}.`)}
          disabled={pending || fortes.length === 0}
        >
          {pending ? "..." : `Confirmar as fortes (${fortes.length})`}
        </Button>
        <p className="text-xs text-texto-secundario">
          Forte é a linha com um candidato só, de mesmo valor e até 3 dias de distância, que nenhuma outra linha disputa.
        </p>
      </div>
      {recusa && (
        <p role="alert" className="rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
          {recusa}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Linha do banco</TableHead>
            <TableHead>Valor</TableHead>
            <TableHead>Sugestão do Tibé</TableHead>
            <TableHead>Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((l) => {
            const entrada = l.amount >= 0;
            return (
              <TableRow key={l.id}>
                <TableCell className="text-sm">
                  {dataBr(l.posted_on)}
                  <span className="block text-texto">{l.description ?? "(sem descrição)"}</span>
                </TableCell>
                <TableCell className={entrada ? "text-sucesso-tinta" : "text-perigo-tinta"}>
                  {entrada ? "+" : "-"} {reaisBr(Math.abs(l.amount))}
                </TableCell>
                <TableCell className="text-sm">
                  {l.candidates.length === 0 ? (
                    <span className="text-texto-secundario">Nada no Tibé com esse valor e essa data.</span>
                  ) : (
                    <ul className="space-y-2">
                      {l.candidates.map((c) => (
                        <li key={`${c.kind}-${c.id}`} className="flex flex-wrap items-center gap-2">
                          <span>
                            {dataBr(c.date)}: {c.description}
                            <span className="block text-xs text-texto-secundario">
                              {ROTULO_DO_ALVO[c.kind]}, {reaisBr(c.amount)}, {distancia(c.days_apart)}
                            </span>
                          </span>
                          {l.strong && <Badge variant="green">Forte</Badge>}
                          <Button variant="outline" size="sm" onClick={() => confirmarUm(l, c)} disabled={pending}>
                            Confirmar
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </TableCell>
                <TableCell>
                  <IgnorarLinhaForm
                    contaId={contaId}
                    linhaId={l.id}
                    resumo={`${dataBr(l.posted_on)}, ${l.description ?? "sem descrição"}, ${reaisBr(Math.abs(l.amount))}`}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
