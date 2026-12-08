"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";

// Ordem visual, de cima para baixo. Os nomes são os da API (`POST cash/sessions/:id/withdrawals`).
const ORDEM = ["amount", "bank_account_id", "notes"] as const;
type Campo = (typeof ORDEM)[number];

/** Valor do seletor que quer dizer "a gerência da loja" (sem conta bancária). */
const GERENCIA = "gerencia";

/**
 * Sangria: tira dinheiro do caixa durante o turno e deixa numa entrega que
 * espera confirmação. Vai para a gerência da loja ou direto para uma conta
 * bancária da empresa; só vira saldo lá quando a entrega é confirmada.
 */
export function SangriaForm({
  turnoId,
  lojaId,
  caixaId,
  caixaNome,
  saldoCent,
}: {
  turnoId: string;
  lojaId: string;
  caixaId: string;
  caixaNome: string;
  saldoCent: number;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `sangria-${caixaId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [valor, setValor] = useState("");
  const [obs, setObs] = useState("");
  const [destino, setDestino] = useState(GERENCIA);
  const [contas, setContas] = useState<{ id: string; name: string }[]>([]);
  const [falhaDeContas, setFalhaDeContas] = useState(false);

  // As contas ativas da empresa da loja, lidas ao abrir o painel (o servidor decide o que vale).
  useEffect(() => {
    if (!open) return;
    let vivo = true;
    apiGet<{ id: string; name: string }[]>(
      `/api/v1/emporio/bank-accounts?establishment_id=${encodeURIComponent(lojaId)}`,
    )
      .then((res) => {
        if (!vivo) return;
        if (res.ok) {
          setContas(res.data);
          // A conta escolhida antes pode ter saído da lista (arquivada): volta para a gerência.
          setDestino((d) => (d === GERENCIA || res.data.some((c) => c.id === d) ? d : GERENCIA));
        } else {
          setFalhaDeContas(true);
        }
      })
      .catch(() => {
        if (vivo) setFalhaDeContas(true);
      });
    return () => {
      vivo = false;
    };
  }, [open, lojaId]);

  async function submit() {
    const n = lerNumeroBr(valor);
    if (n === null || n <= 0) {
      err.setGlobal(null);
      err.reprovar({ amount: "O valor da sangria deve ser maior que zero." } satisfies Partial<Record<Campo, string>>);
      return;
    }

    err.limparTudo();
    const assinatura = JSON.stringify([turnoId, n, obs.trim(), destino]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/cash/sessions/${turnoId}/withdrawals`, {
      operation_key: chave.current.key,
      amount: n,
      notes: obs.trim() || null,
      ...(destino !== GERENCIA ? { bank_account_id: destino } : {}),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    chave.current = null;
    aviso.sucesso(`Sangria de ${reaisBr(n)} feita. Aguarda confirmação.`);
    setOpen(false);
    setValor("");
    setObs("");
    setDestino(GERENCIA);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          Sangria
        </Button>
      }
      title={`Sangria do ${caixaNome}`}
      description="Tire o excesso de dinheiro do caixa e leve à gerência ou ao banco."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setFalhaDeContas(false);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Registrar sangria"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <p className="text-sm text-texto-secundario">
        O caixa tem <strong className="text-texto">{reaisBr(saldoCent / 100)}</strong>.
      </p>

      <Field label="Valor retirado (R$)" required id={err.idDe("amount")} error={err.erros.amount}>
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

      <Field
        label="Para onde vai"
        id={err.idDe("bank_account_id")}
        error={err.erros.bank_account_id}
        hint={falhaDeContas ? "Não foi possível ler as contas: por enquanto só a gerência." : undefined}
      >
        {({ id, ...aria }) => (
          <Select
            value={destino}
            onValueChange={(v) => {
              setDestino(v);
              err.limparCampo("bank_account_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={GERENCIA}>Gerência da loja</SelectItem>
              {contas.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional. Ex: notas de 100.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            value={obs}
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
