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
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";

const ORDEM = ["balance_on", "bank_balance", "notes"] as const;

/** Lançar o saldo que o banco mostra numa data. Só informa: nada é ajustado, e a diferença aparece no histórico. */
export function SaldoInformadoForm({ contaId, contaNome, hoje }: { contaId: string; contaNome: string; hoje: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "saldo-informado");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(hoje);
  const [saldo, setSaldo] = useState("");
  const [observacao, setObservacao] = useState("");

  async function submit() {
    const n = lerNumeroBr(saldo);
    const novos: Partial<Record<(typeof ORDEM)[number], string>> = {};
    if (!data) novos.balance_on = "Informe a data do saldo.";
    if (n === null) novos.bank_balance = "Informe o saldo que o banco mostra, pode ser negativo.";
    if (Object.keys(novos).length > 0 || n === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/bank-accounts/${contaId}/balance-checks`, {
      balance_on: data,
      bank_balance: n,
      ...(observacao.trim() ? { notes: observacao.trim() } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Saldo informado lançado.");
    setOpen(false);
    setSaldo("");
    setObservacao("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Informar saldo do banco
        </Button>
      }
      title="Informar saldo do banco"
      description={`O saldo que o banco mostra para ${contaNome} numa data. O Tibé compara com o dele e mostra a diferença. Nada é ajustado sozinho.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Lançar saldo informado"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Data do saldo" required id={err.idDe("balance_on")} error={err.erros.balance_on}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            max={hoje}
            value={data}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("balance_on");
            }}
          />
        )}
      </Field>
      <Field label="Saldo no banco (R$)" required id={err.idDe("bank_balance")} error={err.erros.bank_balance}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={saldo}
            onValueChange={(v) => {
              setSaldo(v);
              err.limparCampo("bank_balance");
            }}
          />
        )}
      </Field>
      <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional. Por exemplo: extrato do aplicativo.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={300}
            value={observacao}
            onChange={(e) => {
              setObservacao(e.target.value);
              err.limparCampo("notes");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
