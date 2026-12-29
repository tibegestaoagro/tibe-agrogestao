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

// Ordem visual, de cima para baixo. Os nomes são os da API (`POST cash/sessions/:id/drawer-transfers`).
const ORDEM = ["to_session_id", "amount", "notes"] as const;
type Campo = (typeof ORDEM)[number];

type Destino = { session_id: string; establishment_name: string; register_number: number };

/**
 * Passa dinheiro da gaveta deste turno para a de outro turno aberto da mesma
 * empresa. Não passa por entrega nem por confirmação: sai de uma gaveta e entra
 * na outra no mesmo ato, e não tem estorno (transfira de volta).
 */
export function PassarGavetaForm({
  turnoId,
  caixaId,
  caixaNome,
  saldoCent,
}: {
  turnoId: string;
  caixaId: string;
  caixaNome: string;
  saldoCent: number;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `gaveta-${caixaId}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const chave = useRef<{ assinatura: string; key: string } | null>(null);
  const [destinos, setDestinos] = useState<Destino[] | null>(null);
  const [falhaDeLeitura, setFalhaDeLeitura] = useState(false);
  const [para, setPara] = useState("");
  const [valor, setValor] = useState("");
  const [obs, setObs] = useState("");

  // Os turnos abertos dos outros caixas da empresa, lidos ao abrir o painel.
  useEffect(() => {
    if (!open) return;
    let vivo = true;
    apiGet<Destino[]>(`/api/v1/emporio/cash/sessions/${turnoId}/drawer-targets`)
      .then((res) => {
        if (!vivo) return;
        if (res.ok) setDestinos(res.data);
        else setFalhaDeLeitura(true);
      })
      .catch(() => {
        if (vivo) setFalhaDeLeitura(true);
      });
    return () => {
      vivo = false;
    };
  }, [open, turnoId]);

  const semDestino = !falhaDeLeitura && destinos !== null && destinos.length === 0;

  async function submit() {
    const n = lerNumeroBr(valor);
    const novos: Partial<Record<Campo, string>> = {};
    if (!para) novos.to_session_id = "Escolha a gaveta de destino.";
    if (n === null || n <= 0) novos.amount = "O valor da transferência deve ser maior que zero.";
    if (Object.keys(novos).length > 0 || n === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    const assinatura = JSON.stringify([turnoId, para, n, obs.trim()]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, key: crypto.randomUUID() };
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/cash/sessions/${turnoId}/drawer-transfers`, {
      operation_key: chave.current.key,
      to_session_id: para,
      amount: n,
      notes: obs.trim() || null,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    chave.current = null;
    aviso.sucesso(`${reaisBr(n)} passados para outra gaveta.`);
    setOpen(false);
    setPara("");
    setValor("");
    setObs("");
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline">
          Passar para outra gaveta
        </Button>
      }
      title={`Passar dinheiro do ${caixaNome}`}
      description="Leve dinheiro desta gaveta para outra gaveta aberta da mesma empresa."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          // Um destino que fechou desde a última vez não pode ficar visível nem escolhido.
          setDestinos(null);
          setPara("");
          setFalhaDeLeitura(false);
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Passar o dinheiro"
      submitPendingLabel={loading ? undefined : "Passar o dinheiro"}
      pending={loading || destinos === null || semDestino || falhaDeLeitura}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <p className="text-sm text-texto-secundario">
        O caixa tem <strong className="text-texto">{reaisBr(saldoCent / 100)}</strong>.
      </p>

      {semDestino && (
        <p className="text-sm text-texto-secundario">Nenhuma outra gaveta com o turno aberto nesta empresa.</p>
      )}

      {falhaDeLeitura && <p className="text-sm text-perigo-tinta">Não foi possível ler as gavetas. Tente de novo.</p>}

      <Field label="Para qual gaveta" required id={err.idDe("to_session_id")} error={err.erros.to_session_id}>
        {({ id, ...aria }) => (
          <Select
            value={para}
            disabled={destinos === null}
            onValueChange={(v) => {
              setPara(v);
              err.limparCampo("to_session_id");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue placeholder={destinos === null && !falhaDeLeitura ? "Carregando..." : "Escolha a gaveta"} />
            </SelectTrigger>
            <SelectContent>
              {(destinos ?? []).map((d) => (
                <SelectItem key={d.session_id} value={d.session_id}>
                  {`Caixa ${d.register_number} da ${d.establishment_name}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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

      <Field label="Observação" id={err.idDe("notes")} error={err.erros.notes} hint="Opcional.">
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
