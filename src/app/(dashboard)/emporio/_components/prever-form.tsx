"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiPut } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";

const ORDEM = ["entry_id", "expected_on", "reason"] as const;
type Campo = (typeof ORDEM)[number];

/** Um título aberto que a pessoa pode prever: o rótulo diz qual é (parcela, venda, conta). */
export type TituloPrevisivel = {
  entry_id: string;
  rotulo: string;
  open: number;
  /** AAAA-MM-DD; nulo sem previsão. */
  previsao: string | null;
};

const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/**
 * Prever quando o título deve ser liquidado (RF-FIN-031): só o fluxo projetado lê a previsão, o vencimento
 * não muda. Com mais de um título, a pessoa escolhe qual. "Limpar previsão" também pede motivo (C20).
 * `id` distingue painéis irmãos na mesma página (um por linha).
 */
export function PreverForm({
  id,
  nome,
  titulos,
  hoje,
}: {
  id: string;
  nome: string;
  titulos: TituloPrevisivel[];
  /** AAAA-MM-DD em Brasília: a previsão não vai ao passado. */
  hoje: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `prever-${id}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [escolhido, setEscolhido] = useState(titulos[0]?.entry_id ?? "");
  const [data, setData] = useState("");
  const [motivo, setMotivo] = useState("");
  const [limpar, setLimpar] = useState(false);
  const titulo = titulos.find((t) => t.entry_id === escolhido) ?? titulos[0] ?? null;

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!titulo) novos.entry_id = "Escolha a conta.";
    if (!limpar && !data) novos.expected_on = "Informe a data prevista.";
    else if (!limpar && data < hoje) novos.expected_on = "A previsão não pode ser antes de hoje.";
    if (!motivo.trim()) novos.reason = limpar ? "Diga por que a previsão sai." : "Diga o motivo da previsão.";
    if (Object.keys(novos).length > 0 || !titulo) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPut(`/api/v1/emporio/entries/${titulo.entry_id}/expected-on`, {
      expected_on: limpar ? null : data,
      reason: motivo.trim(),
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(limpar ? "Previsão limpa." : `Previsto para ${dataBr(data)}.`);
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Prever
        </Button>
      }
      title="Prever a liquidação"
      description={`${nome}: diga quando a conta deve ser liquidada. O vencimento não muda; só o fluxo projetado usa a previsão.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          const primeiro = titulos[0];
          setEscolhido(primeiro?.entry_id ?? "");
          setData(primeiro?.previsao ?? "");
          setMotivo("");
          setLimpar(false);
        } else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel={limpar ? "Limpar previsão" : "Salvar previsão"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Conta" id={err.idDe("entry_id")} error={err.erros.entry_id}>
        {({ id: campoId, ...aria }) =>
          titulos.length > 1 ? (
            <Select
              value={titulo?.entry_id ?? ""}
              onValueChange={(v) => {
                setEscolhido(v);
                setData(titulos.find((t) => t.entry_id === v)?.previsao ?? "");
                setLimpar(false);
                err.limparCampo("entry_id");
              }}
            >
              <SelectTrigger id={campoId} {...aria}>
                <SelectValue placeholder="Escolha a conta" />
              </SelectTrigger>
              <SelectContent>
                {titulos.map((t) => (
                  <SelectItem key={t.entry_id} value={t.entry_id}>
                    {t.rotulo}, {reaisBr(t.open)}
                    {t.previsao ? `, previsto ${dataBr(t.previsao)}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p id={campoId} tabIndex={-1} {...aria} className="text-base text-texto">
              {titulo ? `${titulo.rotulo}, ${reaisBr(titulo.open)}` : "Nenhuma conta aberta."}
            </p>
          )
        }
      </Field>

      {!limpar && (
        <Field label="Data prevista" required id={err.idDe("expected_on")} error={err.erros.expected_on}>
          {({ id: campoId, ...aria }) => (
            <Input
              id={campoId}
              {...aria}
              type="date"
              min={hoje}
              value={data}
              onChange={(e) => {
                setData(e.target.value);
                err.limparCampo("expected_on");
              }}
            />
          )}
        </Field>
      )}

      <Field
        label={limpar ? "Motivo de limpar a previsão" : "Motivo"}
        required
        id={err.idDe("reason")}
        error={err.erros.reason}
      >
        {({ id: campoId, ...aria }) => (
          <Input
            id={campoId}
            {...aria}
            maxLength={300}
            value={motivo}
            placeholder={limpar ? "Ex: o cliente não confirmou a data" : "Ex: o cliente combinou o pagamento"}
            onChange={(e) => {
              setMotivo(e.target.value);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>

      {titulo?.previsao && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setLimpar((v) => !v);
              err.limparCampo("expected_on");
            }}
          >
            {limpar ? "Voltar a prever" : "Limpar previsão"}
          </Button>
        </div>
      )}
    </FormSheet>
  );
}
