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
import { apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";

const ORDEM = ["entry_id", "reason"] as const;
type Campo = (typeof ORDEM)[number];

/** Uma parcela de conta a receber manual que ainda se cancela (sem baixa). */
export type TituloCancelavel = {
  entry_id: string;
  /** Ex: "Parcela 2/3, NF 123". */
  rotulo: string;
  open: number;
  /** Quantas parcelas o grupo tem; com mais de uma, o painel oferece cancelar o grupo todo. */
  installments: number;
};

/**
 * Cancela uma conta a receber manual, com motivo. Parcela com baixa registrada o servidor recusa. Num grupo de
 * várias parcelas, a pessoa pode cancelar só esta ou também as outras que seguem abertas e sem baixa.
 */
export function CancelarContaAReceberForm({ id, nome, titulos }: { id: string; nome: string; titulos: TituloCancelavel[] }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `cancelar-receber-${id}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [escolhido, setEscolhido] = useState(titulos[0]?.entry_id ?? "");
  const [motivo, setMotivo] = useState("");
  const [grupo, setGrupo] = useState(false);
  const titulo = titulos.find((t) => t.entry_id === escolhido) ?? titulos[0] ?? null;

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!titulo) novos.entry_id = "Escolha a conta.";
    if (!motivo.trim()) novos.reason = "Diga o motivo do cancelamento.";
    if (Object.keys(novos).length > 0 || !titulo) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setLoading(true);
    const res = await apiPost<{ cancelled_ids: string[]; kept_ids: string[] }>(
      `/api/v1/emporio/receivables/${titulo.entry_id}/cancel`,
      { reason: motivo.trim(), whole_group: grupo && titulo.installments > 1 },
    );
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    const n = res.data?.cancelled_ids.length ?? 1;
    const ficou = res.data?.kept_ids.length ?? 0;
    aviso.sucesso(
      `${n === 1 ? "Conta cancelada" : `${n} parcelas canceladas`}${ficou > 0 ? `. ${ficou} ficou aberta (já tem baixa).` : "."}`,
    );
    setOpen(false);
    setMotivo("");
    setGrupo(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Cancelar conta
        </Button>
      }
      title="Cancelar a conta a receber"
      description={`${nome}: a conta deixa de ser cobrada. Só vale para parcela sem recebimento. Nada é apagado.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setEscolhido(titulos[0]?.entry_id ?? "");
          setMotivo("");
          setGrupo(false);
        } else err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Cancelar conta"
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
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p id={campoId} tabIndex={-1} {...aria} className="text-base text-texto">
              {titulo ? `${titulo.rotulo}, ${reaisBr(titulo.open)}` : "Nenhuma conta."}
            </p>
          )
        }
      </Field>

      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason}>
        {({ id: campoId, ...aria }) => (
          <Input
            id={campoId}
            {...aria}
            maxLength={300}
            value={motivo}
            placeholder="Ex: contrato desfeito"
            onChange={(e) => {
              setMotivo(e.target.value);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>

      {titulo && titulo.installments > 1 && (
        <label className="flex items-start gap-2 text-sm text-texto">
          <input
            type="checkbox"
            checked={grupo}
            onChange={(e) => setGrupo(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
          />
          Cancelar também as outras parcelas deste grupo que seguem abertas e sem recebimento
        </label>
      )}
    </FormSheet>
  );
}
