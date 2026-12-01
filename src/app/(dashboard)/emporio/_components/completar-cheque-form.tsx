"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPatch } from "@/lib/client-api";
import { mascararDocumentoDoEmitente } from "./cheque-campos";

// A ordem visual, que é também a ordem dos obrigatórios do servidor (`campoFaltante`), mais a observação.
const ORDEM = ["bank", "agency", "account", "number", "holder_name", "holder_document", "good_for", "notes"] as const;
type Campo = (typeof ORDEM)[number];

export type ChequeParaCompletar = {
  id: string;
  number: string | null;
  bank: string | null;
  agency: string | null;
  account: string | null;
  good_for: string | null;
  holder_name: string;
  holder_document: string | null;
  notes: string | null;
  incomplete: boolean;
};

/**
 * Completar (cheque que entrou sem algum dado obrigatório) ou corrigir (cheque
 * completo, ainda na carteira). Pré-preenche com o que o cheque já tem e envia
 * só o que mudou. O servidor não deixa apagar o que já está preenchido (só a
 * observação pode sair).
 */
export function CompletarChequeForm({ cheque }: { cheque: ChequeParaCompletar }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `completa-${cheque.id}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inicial: Record<Campo, string> = {
    bank: cheque.bank ?? "",
    agency: cheque.agency ?? "",
    account: cheque.account ?? "",
    number: cheque.number ?? "",
    holder_name: cheque.holder_name,
    holder_document: mascararDocumentoDoEmitente(cheque.holder_document ?? ""),
    good_for: cheque.good_for ? cheque.good_for.slice(0, 10) : "",
    notes: cheque.notes ?? "",
  };
  const [valores, setValores] = useState<Record<Campo, string>>(inicial);

  const acao = cheque.incomplete ? "Completar" : "Corrigir";

  function mudar(campo: Campo, valor: string) {
    setValores((v) => ({ ...v, [campo]: valor }));
    err.limparCampo(campo);
  }

  async function submit() {
    const corpo: Partial<Record<Campo, string>> = {};
    for (const campo of ORDEM) {
      const novo = valores[campo].trim();
      if (novo !== inicial[campo].trim()) corpo[campo] = novo;
    }
    if (Object.keys(corpo).length === 0) {
      err.setGlobal(null);
      err.reprovar({ bank: "Informe ao menos um dado do cheque." });
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPatch(`/api/v1/emporio/checks/${cheque.id}`, corpo);
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(cheque.incomplete ? "Cheque atualizado." : "Cheque corrigido.");
    setOpen(false);
    router.refresh();
  }

  const texto = (campo: Campo, rotulo: string, extra: { inputMode?: "numeric"; mascara?: (v: string) => string; hint?: string; maxLength?: number } = {}) => (
    <Field label={rotulo} id={err.idDe(campo)} error={err.erros[campo]} hint={extra.hint}>
      {({ id, ...aria }) => (
        <Input
          id={id}
          {...aria}
          inputMode={extra.inputMode}
          autoComplete="off"
          maxLength={extra.maxLength}
          value={valores[campo]}
          onChange={(e) => mudar(campo, extra.mascara ? extra.mascara(e.target.value) : e.target.value)}
        />
      )}
    </Field>
  );

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          {acao}
        </Button>
      }
      title={`${acao} o cheque`}
      description={
        cheque.incomplete
          ? "Preencha o que já tiver. O cheque só pode ser depositado ou repassado com banco, agência, conta, número, emitente, CPF ou CNPJ do emitente e bom para."
          : "Troque o que estiver errado. Não dá para apagar um dado, só trocar por outro."
      }
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setValores(inicial);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Salvar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {texto("bank", "Banco")}
      {texto("agency", "Agência")}
      {texto("account", "Conta")}
      {texto("number", "Número do cheque", { inputMode: "numeric" })}
      {texto("holder_name", "Em nome de (emitente)", { hint: "Quem assinou o cheque, que pode não ser o cliente." })}
      {texto("holder_document", "CPF ou CNPJ do emitente", { inputMode: "numeric", mascara: mascararDocumentoDoEmitente })}
      <Field label="Bom para (data)" id={err.idDe("good_for")} error={err.erros.good_for}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={valores.good_for}
            onChange={(e) => mudar("good_for", e.target.value)}
          />
        )}
      </Field>
      {texto("notes", "Observação (opcional)", { maxLength: 500 })}
    </FormSheet>
  );
}
