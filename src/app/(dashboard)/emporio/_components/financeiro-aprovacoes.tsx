"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PedidoDePagamentoView } from "@/lib/actions/emporio-aprovacoes";
import { apiPost } from "@/lib/client-api";
import { dataBr } from "@/lib/emporio/datas";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { NomeDoFornecedor } from "./amarras";
import { lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const STATUS: Record<PedidoDePagamentoView["status"], { rotulo: string; variante: "amber" | "green" | "red" | "gray" }> = {
  pendente: { rotulo: "Esperando", variante: "amber" },
  aprovado: { rotulo: "Aprovado", variante: "green" },
  recusado: { rotulo: "Recusado", variante: "red" },
  vencido: { rotulo: "Vencido", variante: "gray" },
};

const ORDEM_RECUSA = ["reason"] as const;

/** `total` é só o dinheiro: o cheque repassado vem à parte, em `pay_input.check_total`. */
function valorDoPedido(p: PedidoDePagamentoView): string {
  const cheque = p.pay_input?.check_total ?? 0;
  if (cheque <= 0) return reaisBr(p.total);
  return p.total > 0 ? `${reaisBr(p.total)} + ${reaisBr(cheque)} em cheque` : `${reaisBr(cheque)} em cheque`;
}

/** O que o pedido guardou para UMA conta (valor, desconto e encargos): a aprovação paga isso, salvo o item que quita com juros do sistema (Q693). */
export type ValorGuardado = {
  entry_id: string;
  amount: number;
  discount: number | null;
  discount_reason: string | null;
  interest: number | null;
  fine: number | null;
  other_charges: number | null;
};
/** Os valores guardados, por id do pedido. */
export type GuardadoDoPedido = { valores: ValorGuardado[] };

const SAI_DE = { gerencia: "Com a gerência", gaveta: "Sai de gaveta", conta: "Sai de conta" } as const;

/** De onde o dinheiro sai, na frase da confirmação: o aprovador lê a gerência e cada parte de um pedido dividido. */
function fraseDaConfirmacao(p: PedidoDePagamentoView): string {
  const deOnde = (l: { kind: string; name: string }) => (l.kind === "gerencia" ? `do dinheiro com a gerência de ${l.name}` : `de ${l.name}`);
  if (p.places.length === 0) return `O pagamento de ${valorDoPedido(p)} sai ${deOnde(p.from)} agora, com o saldo conferido na hora.`;
  const partes = p.places.map((l) => `${reaisBr(l.amount)} ${deOnde(l)}`);
  return `O pagamento de ${valorDoPedido(p)} sai agora, com o saldo conferido na hora: ${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}.`;
}

/** Q693: o pedido com o dinheiro de hoje, ou nulo se não mudou. A diferença entra na primeira origem, como na aprovação. */
function comValorDeHoje(p: PedidoDePagamentoView): PedidoDePagamentoView | null {
  if (p.total_today === null || p.total_today === p.total) return null;
  const difCent = Math.round(p.total_today * 100) - Math.round(p.total * 100);
  const places = p.places.map((l, i) => (i === 0 ? { ...l, amount: (Math.round(l.amount * 100) + difCent) / 100 } : l));
  return { ...p, total: p.total_today, places };
}

/** A linha embaixo da conta: o valor guardado, o desconto com o motivo e os encargos. Nada, se o pedido não guardou nada dela. */
function DetalheDoValor({ v, aberto }: { v: ValorGuardado; aberto: number }) {
  const ajustado = (v.discount ?? 0) > 0 || (v.interest ?? 0) > 0 || (v.fine ?? 0) > 0 || (v.other_charges ?? 0) > 0;
  const encargos = [
    (v.interest ?? 0) > 0 ? `juros ${reaisBr(v.interest as number)}` : null,
    (v.fine ?? 0) > 0 ? `multa ${reaisBr(v.fine as number)}` : null,
    (v.other_charges ?? 0) > 0 ? `outros ${reaisBr(v.other_charges as number)}` : null,
  ].filter(Boolean);
  return (
    <span className="block basis-full text-xs text-texto-secundario" data-valor-guardado={v.entry_id}>
      {ajustado ? "Dinheiro a pagar" : v.amount < aberto ? "Pagamento parcial" : "Valor a pagar"}: {reaisBr(v.amount)}
      {!ajustado && v.amount < aberto ? ` de ${reaisBr(aberto)}` : ""}
      {(v.discount ?? 0) > 0 && (
        <>
          . Desconto {reaisBr(v.discount as number)}
          {v.discount_reason ? ` (${v.discount_reason})` : ""}
        </>
      )}
      {encargos.length > 0 && <>. Encargos: {encargos.join(", ")}</>}
    </span>
  );
}

const CLASSE_TEXTAREA =
  "flex min-h-24 w-full rounded-lg border border-borda-campo bg-superficie px-3 py-2 text-base shadow-sm " +
  "transition-colors placeholder:text-texto-discreto sm:text-sm " +
  "focus-visible:outline-none focus-visible:border-primaria-tinta focus-visible:ring-2 focus-visible:ring-primaria-tinta/40";

function RecusarPainel({ pedido }: { pedido: PedidoDePagamentoView }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM_RECUSA, `recusar-${pedido.id}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");

  async function submit() {
    const texto = motivo.trim();
    if (texto.length < 3 || texto.length > 300) {
      err.setGlobal(null);
      err.reprovar({ reason: "Diga o motivo da recusa, de 3 a 300 caracteres." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/finance/payment-requests/${pedido.id}/reject`, { reason: texto });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Pagamento recusado.");
    setOpen(false);
    setMotivo("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="outline" size="sm">
          Recusar
        </Button>
      }
      title="Recusar pagamento"
      description={`${valorDoPedido(pedido)}, pedido de ${pedido.requested_by.name}. Quem pediu vê o motivo.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setMotivo("");
          err.limparTudo();
        }
      }}
      onSubmit={submit}
      submitLabel="Recusar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Motivo" required hint="De 3 a 300 caracteres. Fica no Histórico." id={err.idDe("reason")} error={err.erros.reason}>
        {({ id, ...aria }) => (
          <textarea
            id={id}
            {...aria}
            rows={3}
            className={CLASSE_TEXTAREA}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}

function AprovarBotao({ pedido }: { pedido: PedidoDePagamentoView }) {
  const router = useRouter();
  const aviso = useAviso();

  // Q402: conta bancária sem saldo. A recusa não grava nada; o botão passa a pedir a confirmação do saldo negativo.
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);

  async function aprovar() {
    const res = await apiPost<{ paid?: { cash_amount: number; interest: number; fine: number } }>(
      `/api/v1/emporio/finance/payment-requests/${pedido.id}/approve`,
      saldoNegativo ? { confirmar_saldo_negativo: true } : undefined,
    );
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        setSaldoNegativo(saldo);
        aviso.erro(res.message);
        return;
      }
      setSaldoNegativo(null);
      aviso.erro(res.message);
      // A falha fica gravada no pedido: recarregar a lista a mostra.
      router.refresh();
      return;
    }
    // C103: o pedido foi pedido com um total, mas a execução calcula juros e multa na data do pagamento. O que saiu de
    // fato pode passar do total, e quem aprovou precisa ler isso.
    const pago = res.data?.paid;
    if (pago && pago.cash_amount > pedido.total) {
      aviso.sucesso(
        `Pagamento aprovado e feito. Saíram ${reaisBr(pago.cash_amount)}: ${reaisBr(pago.interest)} de juros e ${reaisBr(pago.fine)} de multa pelo atraso.`,
      );
    } else {
      aviso.sucesso("Pagamento aprovado e feito.");
    }
    router.refresh();
  }

  if (saldoNegativo) {
    return (
      <ConfirmDialog
        gatilho={<Button size="sm">Confirmar mesmo assim</Button>}
        titulo="A conta vai ficar negativa"
        descricao={`Saldo atual ${reaisBr(saldoNegativo.atual)}. Depois deste pagamento: ${reaisBr(saldoNegativo.resultante)}.`}
        rotuloConfirmar="Aprovar e pagar mesmo assim"
        destrutivo={false}
        aoConfirmar={aprovar}
      />
    );
  }

  return (
    <ConfirmDialog
      gatilho={<Button size="sm">Aprovar</Button>}
      titulo="Aprovar e pagar?"
      descricao={fraseDaConfirmacao(comValorDeHoje(pedido) ?? pedido)}
      rotuloConfirmar="Aprovar e pagar"
      destrutivo={false}
      aoConfirmar={aprovar}
    />
  );
}

/** Os pedidos de pagamento acima do teto. Só quem é da conta (`podeDecidir`) vê Aprovar e Recusar. */
export function FinanceiroAprovacoes({
  pedidos,
  podeDecidir,
  decididos,
  guardados = {},
}: {
  /** Os valores por conta que cada pedido guardou (a página lê do banco: a view do pedido não os traz). */
  guardados?: Record<string, GuardadoDoPedido>;
  pedidos: PedidoDePagamentoView[];
  podeDecidir: boolean;
  decididos: boolean;
}) {
  if (pedidos.length === 0) {
    return decididos ? (
      <EmptyState titulo="Nenhum pedido decidido">Os pedidos aprovados, recusados e vencidos aparecem aqui.</EmptyState>
    ) : (
      <EmptyState titulo="Nada esperando aprovação">
        Quando alguém pagar acima do teto da conta, o pedido aparece aqui.
      </EmptyState>
    );
  }

  return (
    <ul className="space-y-3">
      {pedidos.map((p) => {
        const s = STATUS[p.status];
        const guardado = guardados[p.id];
        const deHoje = comValorDeHoje(p);
        return (
          <li key={p.id} className="rounded-lg border border-borda bg-superficie p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-texto">{valorDoPedido(p)}</p>
                <p className="text-sm text-texto-secundario">
                  {p.requested_by.name} pediu em {DATA_HORA.format(new Date(p.created_at))}
                </p>
                {p.places.length === 0 ? (
                  <p className="text-sm text-texto-secundario">
                    {SAI_DE[p.from.kind]}: {p.from.name}
                  </p>
                ) : (
                  p.places.map((l) => (
                    <p key={`${l.kind}:${l.id}`} className="text-sm text-texto-secundario">
                      {SAI_DE[l.kind]}: {l.name}, {reaisBr(l.amount)}
                    </p>
                  ))
                )}
              </div>
              <Badge variant={s.variante}>{s.rotulo}</Badge>
            </div>

            {deHoje && (
              <p className="mt-3 rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">
                Hoje este pagamento sai por {valorDoPedido(deHoje)}: os juros mudaram desde o pedido. Aprovar quita a conta com os juros de hoje.
              </p>
            )}

            <ul className="mt-3 divide-y divide-borda text-sm">
              {p.entries.map((e) => (
                <li key={e.entry_id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                  <span className="min-w-0 break-words text-texto">
                    {e.supplier_id ? (
                      <NomeDoFornecedor id={e.supplier_id} nome={e.supplier_or_category ?? e.description} />
                    ) : (
                      (e.supplier_or_category ?? e.description)
                    )}
                    {e.due_date ? `, vence ${dataBr(e.due_date)}` : ""}
                  </span>
                  <span className="shrink-0 text-texto">{reaisBr(e.amount)}</span>
                  {guardado?.valores.filter((v) => v.entry_id === e.entry_id).map((v) => (
                    <DetalheDoValor key={v.entry_id} v={v} aberto={e.amount} />
                  ))}
                </li>
              ))}
            </ul>

            {p.last_failure && (
              <p role="alert" className="mt-3 rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
                A última tentativa de pagar falhou: {p.last_failure}
              </p>
            )}

            {/* Q680: ninguém decidiu o pedido vencido; a linha mostra só o motivo. */}
            {p.status === "vencido" && (
              <p className="mt-3 text-sm text-texto-secundario">
                Vencido{p.decided_at ? ` em ${DATA_HORA.format(new Date(p.decided_at))}` : ""}
                {p.reason ? `. Motivo: ${p.reason}` : ""}
              </p>
            )}

            {(p.status === "aprovado" || p.status === "recusado") && (
              <p className="mt-3 text-sm text-texto-secundario">
                {p.status === "aprovado" ? "Aprovado" : "Recusado"} por {p.decided_by?.name ?? "alguém"}
                {p.decided_at ? ` em ${DATA_HORA.format(new Date(p.decided_at))}` : ""}
                {p.status === "recusado" && p.reason ? `. Motivo: ${p.reason}` : ""}
              </p>
            )}

            {podeDecidir && p.status === "pendente" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <AprovarBotao pedido={p} />
                <RecusarPainel pedido={p} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
