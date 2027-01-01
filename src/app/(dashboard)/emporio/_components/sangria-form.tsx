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
import type { EntregaView, GavetaDeDestinoView } from "@/lib/actions/emporio-turno";
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";

// Ordem visual, de cima para baixo. O destino é `bank_account_id` (ou `to_session_id`, na outra gaveta).
const ORDEM = ["amount", "bank_account_id", "notes"] as const;
type Campo = (typeof ORDEM)[number];

/** Valor do seletor que quer dizer "a gerência da loja" (sem conta bancária). */
const GERENCIA = "gerencia";
const GAVETA = "gaveta:";

/**
 * Sangria: tira dinheiro do caixa durante o turno e leva à gerência, a uma conta da empresa ou a outra
 * gaveta aberta (Q696). Por baixo são as duas operações de sempre, cada uma na sua rota.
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
  const [gavetas, setGavetas] = useState<GavetaDeDestinoView[] | null>(null);
  const [falhaDeGavetas, setFalhaDeGavetas] = useState(false);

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
          setDestino((d) => (d === GERENCIA || d.startsWith(GAVETA) || res.data.some((c) => c.id === d) ? d : GERENCIA));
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

  // Os turnos abertos dos outros caixas da empresa. Gaveta que fechou não pode continuar escolhida.
  useEffect(() => {
    if (!open) return;
    let vivo = true;
    const semGaveta = () => {
      setFalhaDeGavetas(true);
      setDestino((d) => (d.startsWith(GAVETA) ? GERENCIA : d));
    };
    apiGet<GavetaDeDestinoView[]>(`/api/v1/emporio/cash/sessions/${turnoId}/drawer-targets`)
      .then((res) => {
        if (!vivo) return;
        if (res.ok) {
          setGavetas(res.data);
          setDestino((d) =>
            !d.startsWith(GAVETA) || res.data.some((g) => GAVETA + g.session_id === d) ? d : GERENCIA,
          );
        } else semGaveta();
      })
      .catch(() => {
        if (vivo) semGaveta();
      });
    return () => {
      vivo = false;
    };
  }, [open, turnoId]);

  async function submit() {
    const n = lerNumeroBr(valor);
    if (n === null || n <= 0) {
      err.setGlobal(null);
      err.reprovar({ amount: "O valor da sangria deve ser maior que zero." } satisfies Partial<Record<Campo, string>>);
      return;
    }

    err.limparTudo();
    const gaveta = destino.startsWith(GAVETA) ? destino.slice(GAVETA.length) : null;
    const assinatura = JSON.stringify([turnoId, n, obs.trim(), destino]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const comum = { operation_key: chave.current.key, amount: n, notes: obs.trim() || null };
    const res = gaveta
      ? await apiPost(`/api/v1/emporio/cash/sessions/${turnoId}/drawer-transfers`, { ...comum, to_session_id: gaveta })
      : await apiPost<EntregaView>(`/api/v1/emporio/cash/sessions/${turnoId}/withdrawals`, {
          ...comum,
          ...(destino !== GERENCIA ? { bank_account_id: destino } : {}),
        });
    setLoading(false);
    if (!res.ok) {
      // A recusa da gaveta de destino cai no mesmo campo "Para onde vai".
      err.doServidor(res.field === "to_session_id" ? { ...res, field: "bank_account_id" } : res);
      return;
    }
    chave.current = null;
    if (gaveta) aviso.sucesso(`${reaisBr(n)} passados para outra gaveta.`);
    else if ((res.data as EntregaView).status === "confirmed") aviso.sucesso(`Sangria de ${reaisBr(n)} feita.`);
    else aviso.sucesso(`Sangria de ${reaisBr(n)} feita. Aguarda confirmação.`);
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
      description="Tire dinheiro do caixa e leve à gerência, ao banco ou a outra gaveta."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          // O destino não sobrevive ao fechar: passagem entre gavetas não se desfaz.
          setDestino(GERENCIA);
          setFalhaDeContas(false);
          setFalhaDeGavetas(false);
          setGavetas(null);
        }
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
        hint={
          falhaDeContas
            ? "Não foi possível ler as contas: por enquanto elas não aparecem."
            : falhaDeGavetas
              ? "Não foi possível ler as gavetas: por enquanto elas não aparecem."
              : undefined
        }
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
              {(gavetas ?? []).map((g) => (
                <SelectItem key={g.session_id} value={GAVETA + g.session_id}>
                  {`Outra gaveta: Caixa ${g.register_number}, ${g.establishment_name}`}
                </SelectItem>
              ))}
              {gavetas !== null && gavetas.length === 0 && (
                <SelectItem value="sem-gaveta" disabled>
                  Outra gaveta: nenhuma com o turno aberto
                </SelectItem>
              )}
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
