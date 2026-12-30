"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput, lerValorDoCampo } from "@/components/ui/money-input";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";

// Ordem visual. Os nomes são os da API (`amount`, `reason`, `occurred_on`).
const ORDEM_BAIXA = ["amount", "reason", "occurred_on"] as const;
const ORDEM_LIQUIDACAO = ["reason", "occurred_on"] as const;

const MOTIVO_MAX = 300;

type Resposta = { replayed?: boolean };

/**
 * Estorna uma baixa, inteira ou em parte: o dinheiro volta, a baixa original fica e entra uma negativa
 * ao lado dela. Quem pode escolher a data da baixa escolhe a do estorno (só passada); os demais estornam hoje.
 * Um painel por linha, por isso o prefixo de id.
 */
export function EstornarBaixaForm({
  paymentId,
  descricao,
  restante,
  hoje,
  podeMudarData,
  soInteira = false,
}: {
  /** A baixa teve desconto ou encargos: só se estorna do restante inteiro (o servidor recusa o parcial). */
  soInteira?: boolean;
  paymentId: string;
  /** "Pagamento de R$ 100,00 em 01/12/2026": o que se está estornando. */
  descricao: string;
  /** O que ainda pode voltar desta baixa, em reais. */
  restante: number;
  /** "AAAA-MM-DD" de hoje em Brasília, calculado no servidor. */
  hoje: string;
  podeMudarData: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM_BAIXA, `estornar-${paymentId}`);
  const padrao = restante.toFixed(2).replace(".", ",");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [valor, setValor] = useState(padrao);
  const [motivo, setMotivo] = useState("");
  const [data, setData] = useState(hoje);
  const [chave, setChave] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);

  async function submit() {
    const novos: Partial<Record<(typeof ORDEM_BAIXA)[number], string>> = {};
    const v = lerValorDoCampo(valor);
    if (v === null || v <= 0) novos.amount = "Informe quanto estornar.";
    else if (Math.round(v * 100) > Math.round(restante * 100)) novos.amount = `O valor passa do que ainda pode voltar (${reaisBr(restante)}).`;
    if (!motivo.trim()) novos.reason = "Diga o motivo do estorno.";
    if (podeMudarData && !data) novos.occurred_on = "Informe a data do estorno.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost<Resposta>(`/api/v1/emporio/payments/${encodeURIComponent(paymentId)}/reverse`, {
      amount: v,
      reason: motivo.trim(),
      occurred_on: podeMudarData && data !== hoje ? data : undefined,
      operation_key: chave,
      confirmar_saldo_negativo: saldoNegativo !== null,
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Baixa estornada.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Estornar
        </Button>
      }
      title="Estornar a baixa"
      description={`${descricao}. O dinheiro volta ao caixa de onde saiu, e a baixa original continua no histórico.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setValor(padrao);
          setMotivo("");
          setData(hoje);
          setChave(crypto.randomUUID());
          setSaldoNegativo(null);
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Estornar"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} depoisDe="estorno" />}

      <Field
        label="Valor a estornar"
        required
        id={err.idDe("amount")}
        error={err.erros.amount}
        hint={soInteira ? "Esta baixa teve desconto ou encargos: só se estorna inteira." : undefined}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            readOnly={soInteira}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              setSaldoNegativo(null);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={motivo}
            maxLength={MOTIVO_MAX}
            onChange={(e) => {
              setMotivo(e.target.value);
              setSaldoNegativo(null);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>

      {podeMudarData && (
        <Field label="Data do estorno" required id={err.idDe("occurred_on")} error={err.erros.occurred_on}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              value={data}
              max={hoje}
              onChange={(e) => {
                setData(e.target.value);
                setSaldoNegativo(null);
                err.limparCampo("occurred_on");
              }}
            />
          )}
        </Field>
      )}
    </FormSheet>
  );
}

/** Estorna a liquidação inteira: todas as baixas dela de uma vez, pelo que ainda falta voltar de cada uma. */
export function EstornarLiquidacaoForm({
  settlementId,
  quantas,
  hoje,
  podeMudarData,
}: {
  settlementId: string;
  /** Quantas baixas a liquidação reúne (só se oferece com mais de uma). */
  quantas: number;
  hoje: string;
  podeMudarData: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM_LIQUIDACAO, `estornar-liquidacao-${settlementId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [data, setData] = useState(hoje);
  const [chave, setChave] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);

  async function submit() {
    const novos: Partial<Record<(typeof ORDEM_LIQUIDACAO)[number], string>> = {};
    if (!motivo.trim()) novos.reason = "Diga o motivo do estorno.";
    if (podeMudarData && !data) novos.occurred_on = "Informe a data do estorno.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost<Resposta>(`/api/v1/emporio/settlements/${encodeURIComponent(settlementId)}/reverse`, {
      reason: motivo.trim(),
      occurred_on: podeMudarData && data !== hoje ? data : undefined,
      operation_key: chave,
      confirmar_saldo_negativo: saldoNegativo !== null,
    });
    setLoading(false);
    if (!res.ok) {
      const saldo = lerSaldoNegativo(res);
      if (saldo) {
        setSaldoNegativo(saldo);
        return;
      }
      setSaldoNegativo(null);
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Liquidação estornada.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Estornar liquidação
        </Button>
      }
      title="Estornar a liquidação"
      description={`As ${quantas} baixas pagas juntas voltam de uma vez, cada uma pelo que ainda falta estornar.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setMotivo("");
          setData(hoje);
          setChave(crypto.randomUUID());
          setSaldoNegativo(null);
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Estornar liquidação"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} depoisDe="estorno" />}

      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={motivo}
            maxLength={MOTIVO_MAX}
            onChange={(e) => {
              setMotivo(e.target.value);
              setSaldoNegativo(null);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>

      {podeMudarData && (
        <Field label="Data do estorno" required id={err.idDe("occurred_on")} error={err.erros.occurred_on}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              value={data}
              max={hoje}
              onChange={(e) => {
                setData(e.target.value);
                setSaldoNegativo(null);
                err.limparCampo("occurred_on");
              }}
            />
          )}
        </Field>
      )}
    </FormSheet>
  );
}
