"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { AvisoDeSaldoNegativo, lerSaldoNegativo, type SaldoNegativo } from "./saldo-negativo";

// Ordem visual. Os nomes são os da API (`POST finance/intercompany/repayments`).
const ORDEM = ["from_bank_account_id", "to_bank_account_id", "amount", "occurred_on"] as const;
type Campo = (typeof ORDEM)[number];

export type ContaDaDevolucao = { id: string; name: string; balance: number };

/** Texto de um número em reais para o campo de valor, no formato brasileiro de duas casas ("2500,00"), como nos outros campos de dinheiro do Empório. */
const paraCampo = (n: number) => n.toFixed(2).replace(".", ",");

/**
 * Devolver (parte de) um empréstimo entre empresas: o dinheiro anda da conta de quem deve para a de quem emprestou e
 * as duas baixas (a pagar e o espelho a receber) nascem juntas. A data é a do dinheiro (padrão: hoje, nunca futura:
 * o servidor recusa, no campo `occurred_on`). Um painel por título, por isso o prefixo.
 */
export function DevolverEntreEmpresasForm({
  tituloId,
  descricao,
  aberto,
  hoje,
  contasDeQuemDeve,
  contasDeQuemRecebe,
}: {
  tituloId: string;
  descricao: string;
  /** O que ainda falta devolver neste título (o servidor confere o teto). */
  aberto: number;
  /** Hoje em Brasília, AAAA-MM-DD. */
  hoje: string;
  /** Contas da empresa que deve (de onde sai o dinheiro). */
  contasDeQuemDeve: ContaDaDevolucao[];
  /** Contas da empresa que emprestou (para onde ele vai). */
  contasDeQuemRecebe: ContaDaDevolucao[];
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `devolver-${tituloId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [de, setDe] = useState("");
  const [para, setPara] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState("");
  const [saldoNegativo, setSaldoNegativo] = useState<SaldoNegativo | null>(null);

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!de) novos.from_bank_account_id = "Diga de qual conta sai o dinheiro.";
    if (!para) novos.to_bank_account_id = "Diga para qual conta vai o dinheiro.";
    const n = lerNumeroBr(valor);
    if (n === null || n <= 0) novos.amount = "O valor da devolução deve ser maior que zero.";
    if (!data) novos.occurred_on = "Informe a data da devolução.";
    if (Object.keys(novos).length > 0 || n === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    const assinatura = JSON.stringify([tituloId, de, para, n, data]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost("/api/v1/emporio/finance/intercompany/repayments", {
      operation_key: chave.current.key,
      payable_entry_id: tituloId,
      amount: n,
      from_bank_account_id: de,
      to_bank_account_id: para,
      occurred_on: data,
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
    chave.current = null;
    setSaldoNegativo(null);
    aviso.sucesso(`Devolvido ${reaisBr(n)}.`);
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Devolver
        </Button>
      }
      title="Devolver entre empresas"
      description={`${descricao}. Ainda falta devolver ${reaisBr(aberto)}.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setDe(contasDeQuemDeve.length === 1 ? contasDeQuemDeve[0].id : "");
          setPara(contasDeQuemRecebe.length === 1 ? contasDeQuemRecebe[0].id : "");
          setValor(paraCampo(aberto));
          setData(hoje);
          setSaldoNegativo(null);
          chave.current = null;
        } else {
          err.limparTudo();
        }
      }}
      onSubmit={submit}
      submitLabel={saldoNegativo ? "Confirmar mesmo assim" : "Devolver"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {saldoNegativo && <AvisoDeSaldoNegativo saldo={saldoNegativo} depoisDe="devolução" />}

      <Field label="Conta de saída (de quem deve)" required id={err.idDe("from_bank_account_id")} error={err.erros.from_bank_account_id}>
        {({ id, ...aria }) => (
          <Select
            value={de}
            onValueChange={(v) => {
              setDe(v);
              setSaldoNegativo(null);
              err.limparCampo("from_bank_account_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a conta de saída" />
            </SelectTrigger>
            <SelectContent>
              {contasDeQuemDeve.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} ({reaisBr(c.balance)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Conta de entrada (de quem emprestou)" required id={err.idDe("to_bank_account_id")} error={err.erros.to_bank_account_id}>
        {({ id, ...aria }) => (
          <Select
            value={para}
            onValueChange={(v) => {
              setPara(v);
              err.limparCampo("to_bank_account_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha a conta de entrada" />
            </SelectTrigger>
            <SelectContent>
              {contasDeQuemRecebe.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Valor (R$)" required id={err.idDe("amount")} error={err.erros.amount} hint="Pode ser parte do que falta.">
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              setSaldoNegativo(null);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <Field label="Data da devolução" required id={err.idDe("occurred_on")} error={err.erros.occurred_on} hint="Hoje, ou um dia que já passou. Não pode ser data futura.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            max={hoje}
            value={data}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("occurred_on");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
