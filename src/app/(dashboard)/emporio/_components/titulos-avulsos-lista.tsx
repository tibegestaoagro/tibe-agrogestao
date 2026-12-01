"use client";

import type { TituloAvulsoAReceberView } from "@/lib/actions/emporio-financeiro";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CancelarContaAReceberForm } from "./cancelar-conta-a-receber-form";
import { PreverForm } from "./prever-form";
import { ReceberOutroForm } from "./receber-outro-form";
import type { CaixaDaLoja } from "./caixas-da-loja";

/** "Parcela 2/3" quando o grupo tem mais de uma; conta de parcela única não leva rótulo. */
export function rotuloDaParcela(t: Pick<TituloAvulsoAReceberView, "installment_no" | "installments">): string | null {
  return t.installments > 1 && t.installment_no !== null ? `Parcela ${t.installment_no}/${t.installments}` : null;
}

/**
 * As contas a receber manuais de quem não é cliente cadastrado ("outro"). Cada linha: a parcela, o devedor, o
 * vencimento com a previsão ao lado, e as ações (Receber, Prever, Cancelar conta). O título de cliente
 * aparece no fiado dele, não aqui.
 */
export function TitulosAvulsosLista({
  titulos,
  previsoes,
  hoje,
  caixas,
  usuarioId,
  soPix,
  podeReceber,
  podePrever,
  podeCancelar,
}: {
  titulos: TituloAvulsoAReceberView[];
  /** AAAA-MM-DD por título, quando houver previsão. */
  previsoes: Record<string, string | null>;
  hoje: string;
  caixas: CaixaDaLoja[];
  usuarioId: string;
  soPix: boolean;
  podeReceber: boolean;
  podePrever: boolean;
  podeCancelar: boolean;
}) {
  if (titulos.length === 0) return null;
  const total = titulos.reduce((s, t) => s + Math.round(t.open * 100), 0) / 100;
  return (
    <section className="space-y-3" aria-labelledby="titulo-avulsas">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 id="titulo-avulsas" className="text-lg font-semibold text-texto">
          Contas a receber avulsas
        </h2>
        <span className="text-sm text-texto-secundario">
          De quem não é cliente cadastrado: {reaisBr(total)} em {titulos.length} {titulos.length === 1 ? "conta" : "contas"}.
        </span>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Quem deve</TableHead>
            <TableHead>Vence</TableHead>
            <TableHead>Em aberto</TableHead>
            <TableHead>Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {titulos.map((t) => {
            const parcela = rotuloDaParcela(t);
            const previsao = previsoes[t.entry_id] ?? null;
            const nome = t.other_name ?? t.description ?? "Conta a receber";
            const rotulo = [parcela ?? "Parcela única", t.document].filter(Boolean).join(", ");
            return (
              <TableRow key={t.entry_id} data-titulo-avulso={t.entry_id}>
                <TableCell className="font-medium text-texto">
                  {nome}
                  {parcela && (
                    <Badge variant="gray" className="ml-2">
                      {parcela}
                    </Badge>
                  )}
                  <span className="block text-xs font-normal text-texto-secundario">
                    {[t.description, t.document ? `Documento ${t.document}` : null].filter(Boolean).join(", ")}
                  </span>
                </TableCell>
                <TableCell>
                  {t.due_date ? dataBr(t.due_date) : "-"}
                  {t.overdue && (
                    <Badge variant="red" className="ml-2">
                      Vencida
                    </Badge>
                  )}
                  {previsao && <span className="block text-xs text-texto-secundario">Previsto {dataBr(previsao)}</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap">{reaisBr(t.open)}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-2">
                    {podeReceber && t.establishment_id && (
                      <ReceberOutroForm
                        entryId={t.entry_id}
                        nome={nome}
                        abertoCent={Math.round(t.open * 100)}
                        lojaId={t.establishment_id}
                        caixas={soPix ? [] : caixas}
                        usuarioId={usuarioId}
                        soPix={soPix}
                      />
                    )}
                    {podePrever && (
                      <PreverForm
                        id={t.entry_id}
                        nome={nome}
                        hoje={hoje}
                        titulos={[{ entry_id: t.entry_id, rotulo, open: t.open, previsao }]}
                      />
                    )}
                    {podeCancelar && t.open === t.amount && (
                      <CancelarContaAReceberForm
                        id={t.entry_id}
                        nome={nome}
                        titulos={[{ entry_id: t.entry_id, rotulo, open: t.open, installments: t.installments }]}
                      />
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
}
