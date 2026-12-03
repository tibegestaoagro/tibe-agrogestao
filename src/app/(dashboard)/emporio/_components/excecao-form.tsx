"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPut } from "@/lib/client-api";

/** Ordem visual, com os nomes da API (`classification-override`). */
const ORDEM = ["behavior", "nature", "recurring", "cash", "reason"] as const;
type Campo = (typeof ORDEM)[number];

/** O Select do Radix não aceita valor vazio: este é o "usar a do subcentro". */
const HERDA = "__herda__";

export type ExcecaoAtual = {
  behavior: "fixo" | "variavel" | null;
  nature: "operacional" | "financeira" | "tributaria_resultado" | null;
  recurring: boolean | null;
  cash: boolean | null;
  reason: string | null;
};

const deBooleano = (v: boolean | null | undefined) => (v === null || v === undefined ? HERDA : v ? "sim" : "nao");
const paraBooleano = (v: string): boolean | null => (v === HERDA ? null : v === "sim");

/**
 * A exceção individual de classificação de uma despesa (DC-41054): muda os quatro
 * itens só neste lançamento, com motivo. O padrão do subcentro fica como está.
 * Cada gravação regrava os quatro: o que fica em "Usar a do subcentro" herda.
 */
export function ExcecaoForm({ entryId, atual }: { entryId: string; atual: ExcecaoAtual | null }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `excecao-${entryId}`);
  const inicial = () => ({
    comportamento: atual?.behavior ?? HERDA,
    natureza: atual?.nature ?? HERDA,
    recorrente: deBooleano(atual?.recurring),
    desembolso: deBooleano(atual?.cash),
    motivo: atual?.reason ?? "",
  });
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [f, setF] = useState(inicial);
  const set = (p: Partial<ReturnType<typeof inicial>>) => setF((a) => ({ ...a, ...p }));

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const nenhum = f.comportamento === HERDA && f.natureza === HERDA && f.recorrente === HERDA && f.desembolso === HERDA;
    if (nenhum) novos.behavior = "Mude ao menos um dos quatro itens da classificação.";
    if (!f.motivo.trim()) novos.reason = "Diga o motivo da exceção.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPut(`/api/v1/emporio/payables/${entryId}/classification-override`, {
      behavior: f.comportamento === HERDA ? null : f.comportamento,
      nature: f.natureza === HERDA ? null : f.natureza,
      recurring: paraBooleano(f.recorrente),
      cash: paraBooleano(f.desembolso),
      reason: f.motivo.trim(),
    });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Exceção salva neste lançamento.");
    setOpen(false);
    router.refresh();
  }

  const opcaoSimNao = (valor: string, aoMudar: (v: string) => void, campo: Campo, id: string, aria: object) => (
    <Select
      value={valor}
      onValueChange={(v) => {
        aoMudar(v);
        err.limparCampo(campo);
      }}
    >
      <SelectTrigger id={id} {...aria}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={HERDA}>Usar a do subcentro</SelectItem>
        <SelectItem value="sim">Sim</SelectItem>
        <SelectItem value="nao">Não</SelectItem>
      </SelectContent>
    </Select>
  );

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          {atual ? "Editar exceção" : "Abrir exceção"}
        </Button>
      }
      title="Exceção de classificação"
      description="Vale só para este lançamento. A classificação do subcentro não muda."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setF(inicial());
        else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Salvar exceção"
      pending={pending}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Comportamento" id={err.idDe("behavior")} error={err.erros.behavior}>
        {({ id, ...aria }) => (
          <Select
            value={f.comportamento}
            onValueChange={(v) => {
              set({ comportamento: v });
              err.limparCampo("behavior");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={HERDA}>Usar a do subcentro</SelectItem>
              <SelectItem value="fixo">Fixo</SelectItem>
              <SelectItem value="variavel">Variável</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label="Natureza" id={err.idDe("nature")} error={err.erros.nature}>
        {({ id, ...aria }) => (
          <Select
            value={f.natureza}
            onValueChange={(v) => {
              set({ natureza: v });
              err.limparCampo("nature");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={HERDA}>Usar a do subcentro</SelectItem>
              <SelectItem value="operacional">Operacional</SelectItem>
              <SelectItem value="financeira">Financeira</SelectItem>
              <SelectItem value="tributaria_resultado">Tributária sobre resultado</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label="Recorrente" id={err.idDe("recurring")} error={err.erros.recurring}>
        {({ id, ...aria }) => opcaoSimNao(f.recorrente, (v) => set({ recorrente: v }), "recurring", id, aria)}
      </Field>
      <Field label="Com desembolso" id={err.idDe("cash")} error={err.erros.cash}>
        {({ id, ...aria }) => opcaoSimNao(f.desembolso, (v) => set({ desembolso: v }), "cash", id, aria)}
      </Field>
      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason} hint="Fica registrado com quem fez e quando.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={500}
            value={f.motivo}
            onChange={(e) => {
              set({ motivo: e.target.value });
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}

/** Volta o lançamento à classificação do subcentro. Não pede motivo. */
export function LimparExcecaoBotao({ entryId }: { entryId: string }) {
  const router = useRouter();
  const aviso = useAviso();

  async function limpar() {
    const res = await apiPut(`/api/v1/emporio/payables/${entryId}/classification-override`, { limpar: true });
    if (!res.ok) {
      aviso.erro(res.message);
      return;
    }
    aviso.sucesso("Exceção removida: vale a classificação do subcentro.");
    router.refresh();
  }

  return (
    <ConfirmDialog
      gatilho={
        <Button variant="outline" size="sm">
          Remover exceção
        </Button>
      }
      titulo="Remover a exceção?"
      descricao="O lançamento volta a usar a classificação do subcentro."
      rotuloConfirmar="Remover exceção"
      destrutivo={false}
      aoConfirmar={limpar}
    />
  );
}
