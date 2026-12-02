"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { LinhaDoExtratoView } from "@/lib/actions/emporio-conciliacao";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { aplicarErroDoServidor } from "@/lib/erros-de-formulario";
import { reaisBr } from "@/lib/numero-br";
import { dataBr } from "@/lib/emporio/datas";

const ROTULO_DO_ALVO = { movimento: "Movimento", cartao: "Parcela de cartão" } as const;

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

const quando = (iso: string | null) => (iso ? DATA_HORA.format(new Date(iso)) : "");

/**
 * As linhas do banco já casadas ou ignoradas, com o par (ou o motivo), quem fez e quando, e o
 * "Desfazer". Desfazer devolve a linha a aberta; o carimbo do movimento só sai se veio do extrato do
 * banco (o manual nunca sai por aqui). A recusa do servidor vai ao rodapé da lista e a lista é relida.
 */
export function ConciliacaoFeitas({
  contaId,
  linhas,
  situacao,
}: {
  contaId: string;
  linhas: LinhaDoExtratoView[];
  situacao: "casada" | "ignorada";
}) {
  const router = useRouter();
  const aviso = useAviso();
  const [pendente, setPendente] = useState<string | null>(null);
  const [rodape, setRodape] = useState<string | null>(null);

  async function desfazer(l: LinhaDoExtratoView) {
    setRodape(null);
    setPendente(l.id);
    const res = await apiPost(`/api/v1/emporio/bank-accounts/${contaId}/statement-lines/${l.id}/undo`);
    setPendente(null);
    if (!res.ok) {
      setRodape(aplicarErroDoServidor(res, [] as const).global);
      router.refresh();
      return;
    }
    aviso.sucesso(situacao === "casada" ? "Par desfeito: a linha voltou a aberta." : "A linha voltou a aberta.");
    router.refresh();
  }

  if (linhas.length === 0) {
    return (
      <EmptyState titulo={situacao === "casada" ? "Nenhuma linha casada" : "Nenhuma linha ignorada"}>
        {situacao === "casada"
          ? "As linhas que você confirmar aparecem aqui, com o par, para poder desfazer."
          : "As linhas que você ignorar aparecem aqui, com o motivo, para poder desfazer."}
      </EmptyState>
    );
  }

  return (
    <div className="space-y-3">
      {rodape && (
        <p role="alert" className="rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
          {rodape}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Linha do banco</TableHead>
            <TableHead>Valor</TableHead>
            <TableHead>{situacao === "casada" ? "Par no Tibé" : "Motivo"}</TableHead>
            <TableHead>Quem e quando</TableHead>
            <TableHead>Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((l) => {
            const entrada = l.amount >= 0;
            const feito = situacao === "casada" ? l.match : l.ignored;
            const por = situacao === "casada" ? l.match?.matched_by : l.ignored?.ignored_by;
            const em = situacao === "casada" ? l.match?.matched_at : l.ignored?.ignored_at;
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
                  {situacao === "casada" && l.match ? (
                    <>
                      {dataBr(l.match.date)}: {l.match.description}
                      <span className="block text-xs text-texto-secundario">
                        {ROTULO_DO_ALVO[l.match.kind]}, {reaisBr(l.match.amount)}
                      </span>
                    </>
                  ) : situacao === "ignorada" && l.ignored ? (
                    <>
                      <Badge variant="gray">Ignorada</Badge>
                      <span className="mt-1 block">{l.ignored.reason ?? "(sem motivo)"}</span>
                    </>
                  ) : (
                    "-"
                  )}
                </TableCell>
                <TableCell className="text-sm">
                  {feito ? (
                    <>
                      {por ?? "-"}
                      <span className="block text-xs text-texto-secundario">{quando(em ?? null)}</span>
                    </>
                  ) : (
                    "-"
                  )}
                </TableCell>
                <TableCell>
                  <Button variant="outline" size="sm" onClick={() => desfazer(l)} disabled={pendente !== null}>
                    {pendente === l.id ? "..." : "Desfazer"}
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
