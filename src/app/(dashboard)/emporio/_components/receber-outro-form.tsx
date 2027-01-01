"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import { centavosParaCampo, type ContaPixDaLoja } from "./venda-estado";
import { ContaPixSelect } from "./venda-campos";
import { CaixaDaOperacao } from "./caixa-da-operacao";
import { abertosDaLoja, caixaInicial, type CaixaDaLoja } from "./caixas-da-loja";

// Ordem visual. `linhas` é a forma de pagamento (a API recebe uma linha com o meio e o valor).
const ORDEM = ["entry_id", "amount", "linhas", "bank_account_id", "cash_register_id"] as const;
type Campo = (typeof ORDEM)[number];

const cent = (v: number) => Math.round(v * 100);

/**
 * Receber o título de um devedor "outro" (nome livre, sem cadastro de cliente): não tem ficha, então o
 * recebimento nasce aqui, na linha do A receber. Vai pela rota de recebimento com `linhas`, sem `customer_id`.
 * O valor pode ser parcial; o saldo continua aberto.
 */
export function ReceberOutroForm({
  entryId,
  nome,
  abertoCent,
  lojaId,
  caixas,
  usuarioId,
  soPix,
}: {
  entryId: string;
  /** Quem deve, para o título do painel. */
  nome: string;
  abertoCent: number;
  /** A loja do título: o dinheiro entra nela. */
  lojaId: string;
  caixas: CaixaDaLoja[];
  usuarioId: string;
  /** Quem não passa em `vendedor_da_loja` (o Financeiro) recebe só por PIX, na conta. */
  soPix: boolean;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `receber-outro-${entryId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [valor, setValor] = useState(centavosParaCampo(abertoCent));
  const [forma, setForma] = useState<"dinheiro" | "pix">(soPix ? "pix" : "dinheiro");
  const [contaEscolhida, setContaEscolhida] = useState("");
  const [caixa, setCaixa] = useState("");
  const [lidas, setLidas] = useState<ContaPixDaLoja[] | null>(null);
  useEffect(() => {
    if (!open || forma !== "pix") return;
    let vivo = true;
    void apiGet<ContaPixDaLoja[]>(`/api/v1/emporio/establishments/${encodeURIComponent(lojaId)}/pix-accounts`).then((res) => {
      if (vivo && res.ok) setLidas(res.data);
    });
    return () => {
      vivo = false;
    };
  }, [open, forma, lojaId]);
  const contaPadrao = lidas ? ((lidas.find((c) => c.is_store_default) ?? (lidas.length === 1 ? lidas[0] : undefined))?.id ?? "") : "";
  const contaDoPix = lidas ? (lidas.some((c) => c.id === contaEscolhida) ? contaEscolhida : contaPadrao) : "";
  const abertos = abertosDaLoja(caixas, lojaId);
  const caixaEscolhido = abertos.some((c) => c.id === caixa) ? caixa : caixaInicial(abertos, usuarioId);
  const mostrarCaixa = forma === "dinheiro" && (abertos.length !== 1 || !!err.erros.cash_register_id);

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const n = lerNumeroBr(valor);
    if (n === null || n <= 0) novos.amount = "Informe o valor recebido, maior que zero.";
    else if (cent(n) > abertoCent) novos.amount = `O valor passa do que falta (${reaisBr(abertoCent / 100)}).`;
    if (forma === "pix" && lidas && !contaDoPix) {
      novos.bank_account_id = lidas.length === 0 ? "Nenhuma conta PIX liberada para esta loja." : "Escolha a conta do PIX.";
    }
    if (forma === "dinheiro" && abertos.length > 1 && !caixaEscolhido) novos.cash_register_id = "Escolha o caixa que recebe.";
    if (Object.keys(novos).length > 0 || n === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    const contaDaApi = forma === "pix" && contaDoPix ? contaDoPix : null;
    const linha = { entry_id: entryId, method: forma, amount: n, ...(contaDaApi ? { bank_account_id: contaDaApi } : {}) };
    const assinatura = JSON.stringify([entryId, linha, caixaEscolhido]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost("/api/v1/emporio/receivables/receive", {
      operation_key: chave.current.key,
      establishment_id: lojaId,
      amount: n,
      linhas: [linha],
      cash_register_id: forma === "dinheiro" && caixaEscolhido ? caixaEscolhido : null,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    chave.current = null;
    aviso.sucesso(`Recebido ${reaisBr(n)} de ${nome}.`);
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button size="sm">Receber</Button>}
      title="Receber conta"
      description="O valor pode ser parcial: o que sobrar segue em aberto."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setValor(centavosParaCampo(abertoCent));
        else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Registrar recebimento"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Quem deve" id={err.idDe("entry_id")} error={err.erros.entry_id}>
        {({ id, ...aria }) => (
          <p id={id} tabIndex={-1} {...aria} className="text-base font-medium text-texto">
            {nome} <span className="text-sm font-normal text-texto-secundario">deve {reaisBr(abertoCent / 100)}</span>
          </p>
        )}
      </Field>

      <Field label="Valor recebido (R$)" required id={err.idDe("amount")} error={err.erros.amount}>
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

      <Field label="Como pagou" required id={err.idDe("linhas")} error={err.erros.linhas}>
        {({ id, ...aria }) => (
          <Select
            value={forma}
            onValueChange={(v) => {
              if (v !== "dinheiro" && v !== "pix") return;
              setForma(v);
              err.limparCampo("linhas");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!soPix && <SelectItem value="dinheiro">Dinheiro (entra na gaveta da loja)</SelectItem>}
              <SelectItem value="pix">PIX (entra na conta PIX da loja)</SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      {forma === "pix" && lidas !== null && (
        <Field label="Conta do PIX" id={err.idDe("bank_account_id")} error={err.erros.bank_account_id}>
          {({ id, ...aria }) => (
            <ContaPixSelect
              id={id}
              aria={aria}
              contas={lidas}
              carregadas
              valor={contaDoPix}
              aoMudar={(c) => {
                setContaEscolhida(c);
                err.limparCampo("bank_account_id");
              }}
            />
          )}
        </Field>
      )}

      {mostrarCaixa && (
        <Field label="Caixa que recebe" required={abertos.length > 1} id={err.idDe("cash_register_id")} error={err.erros.cash_register_id}>
          {({ id, ...aria }) => (
            <CaixaDaOperacao
              lojaId={lojaId}
              id={id}
              aria={aria}
              abertos={abertos}
              valor={caixaEscolhido}
              aoMudar={(v) => {
                setCaixa(v);
                err.limparCampo("cash_register_id");
              }}
            />
          )}
        </Field>
      )}
    </FormSheet>
  );
}
