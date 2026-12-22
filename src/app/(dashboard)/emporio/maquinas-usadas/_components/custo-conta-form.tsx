"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPost } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";
import type { FornecedorEscolhido } from "@/lib/actions/emporio-fornecedores";
import { EscolherFornecedor } from "../../_components/escolher-fornecedor";
import { CUSTO_ROTULO } from "./rotulos";

/** Peça comprada direto ou serviço de fora: cria a conta a pagar e soma no custo da máquina. */

const ORDEM = ["kind", "supplier_id", "description", "amount", "due_date", "occurred_at"] as const;
type Campo = (typeof ORDEM)[number];

export function CustoContaForm({ maquinaId, hoje }: { maquinaId: string; hoje: string }) {
  const router = useRouter();
  const err = useErrosDeFormulario(ORDEM, "conta");
  const chave = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tipo, setTipo] = useState("");
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [vencimento, setVencimento] = useState("");
  const [data, setData] = useState(hoje);

  function reiniciar() {
    setTipo("");
    setFornecedor(null);
    setDescricao("");
    setValor("");
    setVencimento("");
    setData(hoje);
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!tipo) novos.kind = "Escolha o que é este custo.";
    if (!fornecedor) novos.supplier_id = "Escolha o fornecedor.";
    if (!descricao.trim()) novos.description = "Informe a descrição.";
    const amount = lerNumeroBr(valor);
    if (amount === null || amount <= 0) novos.amount = "Informe o valor.";
    if (!vencimento) novos.due_date = "Informe o vencimento.";
    if (!data) novos.occurred_at = "Informe a data.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/used-machines/${maquinaId}/costs`, {
      operation_key: (chave.current ??= crypto.randomUUID()),
      kind: tipo,
      supplier_id: fornecedor?.id,
      description: descricao.trim(),
      amount,
      due_date: `${vencimento}T12:00:00-03:00`,
      occurred_at: `${data}T12:00:00-03:00`,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    chave.current = null;
    setOpen(false);
    reiniciar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button variant="outline">Custo com conta a pagar</Button>}
      title="Lançar custo com conta a pagar"
      description="A conta entra no A pagar e soma no custo da máquina."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) chave.current ??= crypto.randomUUID();
        else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Lançar custo"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="O que é" required id={err.idDe("kind")} error={err.erros.kind}>
        {({ id, ...aria }) => (
          <Select
            value={tipo}
            onValueChange={(v) => {
              setTipo(v);
              err.limparCampo("kind");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(CUSTO_ROTULO)
                .filter(([k]) => k !== "peca_estoque")
                .map(([k, rotulo]) => (
                  <SelectItem key={k} value={k}>
                    {rotulo}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Fornecedor" required id={err.idDe("supplier_id")} error={err.erros.supplier_id}>
        {(campo) => (
          <EscolherFornecedor
            campo={campo}
            valor={fornecedor}
            onEscolher={(f) => {
              setFornecedor(f);
              err.limparCampo("supplier_id");
            }}
          />
        )}
      </Field>

      <Field label="Descrição" required id={err.idDe("description")} error={err.erros.description}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={descricao}
            placeholder="Ex: retífica do motor"
            onChange={(e) => {
              setDescricao(e.target.value);
              err.limparCampo("description");
            }}
          />
        )}
      </Field>

      <Field label="Valor (R$)" required id={err.idDe("amount")} error={err.erros.amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            onValueChange={(v) => {
              setValor(v);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <Field label="Vencimento" required id={err.idDe("due_date")} error={err.erros.due_date}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={vencimento}
            onChange={(e) => {
              setVencimento(e.target.value);
              err.limparCampo("due_date");
            }}
          />
        )}
      </Field>

      <Field label="Data do custo" required id={err.idDe("occurred_at")} error={err.erros.occurred_at}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            max={hoje}
            value={data}
            onChange={(e) => {
              setData(e.target.value);
              err.limparCampo("occurred_at");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
