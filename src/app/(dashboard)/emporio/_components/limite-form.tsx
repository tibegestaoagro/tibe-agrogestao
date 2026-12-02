"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPatch, apiPost } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";

// Ordem visual. Os nomes são os da API (`POST bank-accounts/:id/limits`).
const ORDEM = ["amount", "starts_on", "ends_on", "monthly_rate", "notes"] as const;
type Campo = (typeof ORDEM)[number];

const NOTA_MAX = 300;
const TAXA_MAX = 999.9999;

export type LimiteDaTela = {
  id: string;
  amount: number;
  starts_on: string;
  ends_on: string | null;
  monthly_rate: number | null;
  notes: string | null;
};

/** O número como o campo mostra: vírgula decimal, sem milhar. */
const comoCampo = (n: number) => String(n).replace(".", ",");

/**
 * Um limite bancário (cheque especial) da conta: novo ou, com `limite`, editar. Só informa: nada bloqueia pagamento
 * nem transferência por causa dele. Vigências da mesma conta não se sobrepõem (o servidor recusa em "Começa em").
 * Um painel por linha e um por conta, por isso o prefixo de id.
 */
export function LimiteForm({
  contaId,
  contaNome,
  limite,
}: {
  contaId: string;
  contaNome: string;
  limite?: LimiteDaTela;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const editando = !!limite;
  const err = useErrosDeFormulario(ORDEM, `limite-${contaId}-${limite?.id ?? "novo"}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [valor, setValor] = useState(limite ? comoCampo(limite.amount) : "");
  const [inicio, setInicio] = useState(limite?.starts_on ?? "");
  const [fim, setFim] = useState(limite?.ends_on ?? "");
  const [taxa, setTaxa] = useState(limite?.monthly_rate != null ? comoCampo(limite.monthly_rate) : "");
  const [obs, setObs] = useState(limite?.notes ?? "");

  function recarregar() {
    setValor(limite ? comoCampo(limite.amount) : "");
    setInicio(limite?.starts_on ?? "");
    setFim(limite?.ends_on ?? "");
    setTaxa(limite?.monthly_rate != null ? comoCampo(limite.monthly_rate) : "");
    setObs(limite?.notes ?? "");
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const v = lerNumeroBr(valor);
    if (v === null || v <= 0) novos.amount = "O limite deve ser maior que zero.";
    if (!inicio) novos.starts_on = "Informe quando o limite começa.";
    if (fim && inicio && fim < inicio) novos.ends_on = "O fim não pode ser antes do início.";
    const t = taxa.trim() ? lerNumeroBr(taxa) : null;
    if (taxa.trim() && (t === null || t < 0 || t > TAXA_MAX)) novos.monthly_rate = "A taxa deve ficar entre 0 e 999,9999.";
    if (Object.keys(novos).length > 0 || v === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    // Na edição, campo vazio vira `null` (limpa fim, taxa e observação); na criação, vazio é só ausente.
    const corpo = {
      amount: v,
      starts_on: inicio,
      ends_on: fim || (editando ? null : undefined),
      monthly_rate: t ?? (editando ? null : undefined),
      notes: obs.trim() || (editando ? null : undefined),
    };
    const base = `/api/v1/emporio/bank-accounts/${encodeURIComponent(contaId)}/limits`;
    const res = editando
      ? await apiPatch(`${base}/${encodeURIComponent(limite.id)}`, corpo)
      : await apiPost(base, corpo);
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(editando ? "Limite atualizado." : "Limite cadastrado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          {editando ? "Editar" : "Novo limite"}
        </Button>
      }
      title={editando ? "Editar o limite" : "Novo limite"}
      description={`Cheque especial da conta ${contaNome}. O limite só informa: não bloqueia pagamento nem transferência.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) recarregar();
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={editando ? "Salvar" : "Cadastrar"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Valor do limite (R$)" required id={err.idDe("amount")} error={err.erros.amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(x) => {
              setValor(x);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <Field label="Começa em" required id={err.idDe("starts_on")} error={err.erros.starts_on}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={inicio}
            onChange={(e) => {
              setInicio(e.target.value);
              err.limparCampo("starts_on");
            }}
          />
        )}
      </Field>

      <Field label="Termina em" id={err.idDe("ends_on")} error={err.erros.ends_on} hint="Opcional. Sem data, vale até ser encerrado.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={fim}
            onChange={(e) => {
              setFim(e.target.value);
              err.limparCampo("ends_on");
            }}
          />
        )}
      </Field>

      <Field label="Taxa ao mês (%)" id={err.idDe("monthly_rate")} error={err.erros.monthly_rate} hint="Opcional. Ex: 8,5.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            inputMode="decimal"
            value={taxa}
            onChange={(e) => {
              setTaxa(e.target.value);
              err.limparCampo("monthly_rate");
            }}
          />
        )}
      </Field>

      <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={obs}
            maxLength={NOTA_MAX}
            onChange={(e) => {
              setObs(e.target.value);
              err.limparCampo("notes");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}

const ORDEM_ENCERRAR = ["ends_on"] as const;

/**
 * Encerra o limite: sem data, o fim é hoje (Brasília); com data, a escolhida. É um painel (e não um botão solto)
 * para a recusa do servidor aparecer no rodapé ou embaixo da data, como nos outros formulários.
 */
export function EncerrarLimiteBotao({ contaId, limiteId }: { contaId: string; limiteId: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM_ENCERRAR, `encerrar-limite-${limiteId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fim, setFim] = useState("");

  async function submit() {
    err.limparTudo();
    setLoading(true);
    const res = await apiPatch(
      `/api/v1/emporio/bank-accounts/${encodeURIComponent(contaId)}/limits/${encodeURIComponent(limiteId)}`,
      { encerrar: true, ends_on: fim || undefined },
    );
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Limite encerrado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Encerrar
        </Button>
      }
      title="Encerrar o limite"
      description="O limite deixa de valer na data do fim. Ele continua na lista, com a situação Encerrado."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setFim("");
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Encerrar o limite"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Termina em" id={err.idDe("ends_on")} error={err.erros.ends_on} hint="Opcional. Sem data, termina hoje.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={fim}
            onChange={(e) => {
              setFim(e.target.value);
              err.limparCampo("ends_on");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
