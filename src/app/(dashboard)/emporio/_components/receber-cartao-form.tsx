"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CartaoAReceberView } from "@/lib/actions/emporio-financeiro";
import { apiPost } from "@/lib/client-api";
import { hojeEmBrasilia } from "@/lib/emporio/datas";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";

/** Ordem VISUAL, com o nome que a API usa. */
const ORDEM = ["received_on", "fee_amount"] as const;
type Campo = (typeof ORDEM)[number];

const cent = (n: number) => Math.round(Number((n * 100).toPrecision(12)));

/**
 * "Recebido com taxa" (C198): recebe a venda inteira de uma vez, com a taxa da antecipação
 * que a adquirente cobrou. O servidor decide quais parcelas entram (as abertas da venda);
 * o painel só mostra as que a lista traz.
 */
export function ReceberCartaoForm({
  vendaId,
  vendaNumero,
  parcelasAbertas,
}: {
  vendaId: string;
  vendaNumero: number;
  parcelasAbertas: CartaoAReceberView[];
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `receber-${vendaId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dia, setDia] = useState(hojeEmBrasilia());
  const [taxa, setTaxa] = useState("");

  const liquidoCent = parcelasAbertas.reduce((s, p) => s + cent(p.effective_net), 0);
  const taxaN = lerNumeroBr(taxa);
  const ficaCent = liquidoCent - cent(taxaN ?? 0);

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!dia) novos.received_on = "Informe a data do recebimento (AAAA-MM-DD).";
    const taxaValida = taxaN !== null && taxaN >= 0 ? taxaN : null;
    if (taxaValida === null) novos.fee_amount = "Informe a taxa da antecipação, zero ou mais.";
    if (novos.received_on || taxaValida === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/sales/${vendaId}/card-receipt`, {
      received_on: dia,
      fee_amount: taxaValida,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Recebimento registrado.");
    setOpen(false);
    setTaxa("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Recebido com taxa
        </Button>
      }
      title="Recebido com taxa"
      description="Registre o recebimento da venda no cartão com a taxa que a adquirente cobrou pela antecipação."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setDia(hojeEmBrasilia());
          setTaxa("");
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Registrar recebimento"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <div className="space-y-1 rounded-md border border-borda px-3 py-2 text-sm text-texto">
        <p className="font-medium">Venda nº {vendaNumero}</p>
        <ul className="text-texto-secundario">
          {parcelasAbertas.map((p) => (
            <li key={p.id}>
              Parcela {p.installment}/{p.installments}: {reaisBr(p.effective_net)}
            </li>
          ))}
        </ul>
        <p>
          Total líquido: <strong>{reaisBr(liquidoCent / 100)}</strong>
        </p>
      </div>

      <Field label="Data do recebimento" required id={err.idDe("received_on")} error={err.erros.received_on}>
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            type="date"
            value={dia}
            max={hojeEmBrasilia()}
            onChange={(e) => {
              setDia(e.target.value);
              err.limparCampo("received_on");
            }}
          />
        )}
      </Field>

      <Field label="Taxa da antecipação (R$)" required id={err.idDe("fee_amount")} error={err.erros.fee_amount}>
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={taxa}
            onValueChange={(v) => {
              setTaxa(v);
              err.limparCampo("fee_amount");
            }}
          />
        )}
      </Field>

      <p className="rounded-md border border-borda px-3 py-2 text-sm text-texto">
        Fica recebido: <strong>{reaisBr(ficaCent / 100)}</strong>
      </p>
    </FormSheet>
  );
}
