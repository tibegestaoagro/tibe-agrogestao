"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import type { TurnoGravadoView, TurnoLidoView } from "@/lib/actions/emporio-turno";
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { cent } from "./venda-estado";

// Ordem visual, de cima para baixo. Os nomes são os da API (`POST cash/sessions/:id/close`).
const ORDEM = ["counted", "justification", "malote_amount"] as const;
type Campo = (typeof ORDEM)[number];

/**
 * Encerrar o turno: conta o caixa, diz o que vai no malote, e o resto fica de
 * troco para o próximo turno (calculado na tela, antes de enviar). Depois de
 * encerrado o painel continua aberto com os links do relatório: a página só
 * atualiza quando o painel fecha, porque o caixa volta a "fechado" e este
 * componente deixa de existir.
 */
export function EncerrarTurnoForm({
  turnoId,
  caixaId,
  caixaNome,
  esperadoCent,
  pedeConfirmacao,
}: {
  turnoId: string;
  caixaId: string;
  caixaNome: string;
  esperadoCent: number;
  /** Q695: a loja pede a confirmação de quem recebe o malote. */
  pedeConfirmacao: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `encerrar-${caixaId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [encerrado, setEncerrado] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [contado, setContado] = useState("");
  const [motivo, setMotivo] = useState("");
  const [malote, setMalote] = useState("");
  const [pendentes, setPendentes] = useState(0);
  const abertura = useRef(0);

  // Q680: a página do caixa não traz a contagem; sem resposta não há aviso e o fechamento segue.
  async function buscarPendentes() {
    const desta = abertura.current;
    try {
      const res = await apiGet<TurnoLidoView>(`/api/v1/emporio/cash/sessions/${turnoId}`);
      // Resposta de uma abertura que já fechou é descartada.
      if (res.ok && desta === abertura.current) setPendentes(res.data.pending_payment_requests);
    } catch {
      // Sem sinal não há aviso: ele é só apoio, o fechamento não depende dele.
    }
  }

  const n = lerNumeroBr(contado);
  const m = malote.trim() ? lerNumeroBr(malote) : 0;
  const diffCent = n === null || n < 0 ? null : cent(n) - esperadoCent;
  const trocoCent = n === null || m === null || n < 0 || m < 0 ? null : cent(n) - cent(m);

  async function submit() {
    if (encerrado) {
      setOpen(false);
      router.refresh();
      return;
    }
    const novos: Partial<Record<Campo, string>> = {};
    if (n === null || n < 0) novos.counted = "Informe quanto há no caixa (zero ou mais).";
    else if (diffCent !== 0 && !motivo.trim()) {
      novos.justification = `O caixa tem ${(diffCent ?? 0) > 0 ? "sobra" : "falta"} de ${reaisBr(Math.abs(diffCent ?? 0) / 100)}: diga o motivo.`;
    }
    if (m === null || m < 0) novos.malote_amount = "Informe o malote (zero ou mais) ou deixe em branco.";
    else if (n !== null && n >= 0 && m > n) novos.malote_amount = "O malote não pode passar do que foi contado.";
    if (Object.keys(novos).length > 0 || n === null || m === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    const assinatura = JSON.stringify([turnoId, n, m, motivo.trim()]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost<TurnoGravadoView>(`/api/v1/emporio/cash/sessions/${turnoId}/close`, {
      operation_key: chave.current.key,
      counted: n,
      justification: motivo.trim() || null,
      malote_amount: m,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    chave.current = null;
    const vencidos = res.data.expired_payment_requests;
    const cancelados =
      vencidos === 1
        ? " 1 pedido de pagamento foi cancelado e a conta voltou ao A pagar."
        : vencidos > 1
          ? ` ${vencidos} pedidos de pagamento foram cancelados e as contas voltaram ao A pagar.`
          : "";
    aviso.sucesso(`${caixaNome} encerrado.${cancelados}`);
    setEncerrado(true);
  }

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          Encerrar
        </Button>
      }
      title={`Encerrar o ${caixaNome}`}
      description={encerrado ? undefined : "Conte o caixa, separe o malote e deixe o troco para o próximo turno."}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        abertura.current += 1;
        if (o && !encerrado) void buscarPendentes();
        if (!o) {
          setPendentes(0);
          err.limparTudo();
          if (encerrado) router.refresh();
        }
      }}
      onSubmit={submit}
      submitLabel={encerrado ? "Concluir" : "Encerrar o turno"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {encerrado ? (
        <div className="space-y-3">
          <p className="text-sm text-texto">Turno encerrado. O relatório do fechamento:</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a href={`/emporio/imprimir/turno/${turnoId}?formato=a4`} target="_blank" rel="noopener noreferrer">
                Relatório A4
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`/emporio/imprimir/turno/${turnoId}?formato=cupom`} target="_blank" rel="noopener noreferrer">
                Relatório na bobina
              </a>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {pendentes > 0 && (
            <p role="status" className="rounded-md bg-atencao-suave px-3 py-2 text-sm text-atencao-tinta">
              {pendentes === 1
                ? "Há 1 pedido de pagamento desta gaveta aguardando aprovação. Ao fechar, ele é cancelado e a conta volta ao A pagar."
                : `Há ${pendentes} pedido(s) de pagamento desta gaveta aguardando aprovação. Ao fechar, eles são cancelados e as contas voltam ao A pagar.`}
            </p>
          )}

          <p className="text-sm text-texto-secundario">
            O sistema espera <strong className="text-texto">{reaisBr(esperadoCent / 100)}</strong> no caixa.
          </p>

          <Field label="Valor contado (R$)" required id={err.idDe("counted")} error={err.erros.counted}>
            {({ id, ...aria }) => (
              <MoneyInput
                id={id}
                {...aria}
                value={contado}
                onValueChange={(v) => {
                  setContado(v);
                  err.limparCampo("counted");
                  err.limparCampo("justification");
                  err.limparCampo("malote_amount");
                }}
              />
            )}
          </Field>

          <p className="text-sm" aria-live="polite">
            {diffCent === null ? (
              <span className="text-texto-secundario">Digite o valor contado para ver a diferença.</span>
            ) : diffCent === 0 ? (
              <span className="text-sucesso-tinta">O dinheiro bate com o esperado.</span>
            ) : (
              <span className={diffCent > 0 ? "text-atencao-tinta" : "text-perigo-tinta"}>
                {diffCent > 0 ? "Sobra" : "Falta"} de {reaisBr(Math.abs(diffCent) / 100)}.
              </span>
            )}
          </p>

          <Field
            label="Motivo da diferença"
            required={diffCent !== null && diffCent !== 0}
            id={err.idDe("justification")}
            error={err.erros.justification}
            hint="Obrigatório quando o contado não bate com o esperado."
          >
            {({ id, ...aria }) => (
              <Input
                id={id}
                {...aria}
                value={motivo}
                onChange={(e) => {
                  setMotivo(e.target.value);
                  err.limparCampo("justification");
                }}
                placeholder="Ex: troco dado a mais"
              />
            )}
          </Field>

          <Field
            label="Malote (R$)"
            id={err.idDe("malote_amount")}
            error={err.erros.malote_amount}
            hint={
              pedeConfirmacao
                ? "O que vai para o gerente. Em branco, nada vai: tudo fica de troco. O malote fica aguardando até alguém confirmar o valor recebido."
                : "O que vai para o gerente. Em branco, nada vai: tudo fica de troco."
            }
          >
            {({ id, ...aria }) => (
              <MoneyInput
                id={id}
                {...aria}
                value={malote}
                onValueChange={(v) => {
                  setMalote(v);
                  err.limparCampo("malote_amount");
                }}
              />
            )}
          </Field>

          <p className="text-sm" aria-live="polite">
            {trocoCent === null ? (
              <span className="text-texto-secundario">Digite o contado e o malote para ver o troco que fica.</span>
            ) : trocoCent < 0 ? (
              <span className="text-perigo-tinta">O malote passa do que foi contado.</span>
            ) : (
              <span className="text-texto">
                Troco que fica no caixa: <strong>{reaisBr(trocoCent / 100)}</strong>
              </span>
            )}
          </p>
        </>
      )}
    </FormSheet>
  );
}
