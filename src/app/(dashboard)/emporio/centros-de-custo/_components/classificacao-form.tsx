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
import type { CentroView } from "@/lib/actions/emporio-centros-de-custo";
import { ConfirmarDescarte } from "./confirmar-descarte";

const ORDEM = ["valid_from", "behavior", "nature", "recurring", "cash"] as const;
type Campo = (typeof ORDEM)[number];

/** O Select do Radix não aceita valor vazio: este é o "não definido". */
const NENHUM = "__nenhum__";

const deBooleano = (v: boolean | null | undefined) => (v === null || v === undefined ? NENHUM : v ? "sim" : "nao");
const paraBooleano = (v: string): boolean | null => (v === NENHUM ? null : v === "sim");

/**
 * A classificação econômica de um subcentro de despesa, com vigência: mudar cria
 * uma vigência nova a partir da data escolhida, e o passado continua lendo a dele.
 */
export function ClassificacaoForm({ centro, hoje }: { centro: CentroView; hoje: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `classificar-${centro.id}`);
  const atual = centro.classification;
  const inicial = () => ({
    desde: hoje,
    comportamento: atual?.behavior ?? NENHUM,
    natureza: atual?.nature ?? NENHUM,
    recorrente: deBooleano(atual?.recurring),
    desembolso: deBooleano(atual?.cash),
  });
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pedindo, setPedindo] = useState(false);
  const [f, setF] = useState(inicial);
  const set = (p: Partial<ReturnType<typeof inicial>>) => setF((a) => ({ ...a, ...p }));
  const base = inicial();
  const sujo = (Object.keys(base) as (keyof typeof base)[]).some((k) => f[k] !== base[k]);

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!f.desde) novos.valid_from = "Informe a partir de quando vale.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPut(`/api/v1/emporio/cost-centers/${centro.id}/classification`, {
      valid_from: f.desde,
      behavior: f.comportamento === NENHUM ? null : f.comportamento,
      nature: f.natureza === NENHUM ? null : f.natureza,
      recurring: paraBooleano(f.recorrente),
      cash: paraBooleano(f.desembolso),
    });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Classificação salva.");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <FormSheet
        trigger={
          <Button variant="outline" size="sm">
            Classificação
          </Button>
        }
        title="Classificação do subcentro"
        description={`${centro.name}: o lançamento usa a classificação vigente na data dele. Mudar vale daqui em diante.`}
        open={open}
        onOpenChange={(o) => {
          if (!o && sujo) {
            setPedindo(true);
            return;
          }
          setOpen(o);
          if (o) setF(inicial());
          else err.limparTudo();
        }}
        onSubmit={submit}
        submitLabel="Salvar classificação"
        pending={pending}
        error={err.global}
        focarCampoId={err.focarCampoId}
        tentativa={err.tentativa}
      >
        <Field label="Vale a partir de" required id={err.idDe("valid_from")} error={err.erros.valid_from}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              value={f.desde}
              onChange={(e) => {
                set({ desde: e.target.value });
                err.limparCampo("valid_from");
              }}
            />
          )}
        </Field>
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
                <SelectItem value={NENHUM}>Não definido</SelectItem>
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
                <SelectItem value={NENHUM}>Não definida</SelectItem>
                <SelectItem value="operacional">Operacional</SelectItem>
                <SelectItem value="financeira">Financeira</SelectItem>
                <SelectItem value="tributaria_resultado">Tributária sobre resultado</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Recorrente" id={err.idDe("recurring")} error={err.erros.recurring}>
          {({ id, ...aria }) => (
            <Select
              value={f.recorrente}
              onValueChange={(v) => {
                set({ recorrente: v });
                err.limparCampo("recurring");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NENHUM}>Não definido</SelectItem>
                <SelectItem value="sim">Sim</SelectItem>
                <SelectItem value="nao">Não</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field
          label="Com desembolso"
          id={err.idDe("cash")}
          error={err.erros.cash}
          hint="Não: despesa sem saída de dinheiro, como a depreciação."
        >
          {({ id, ...aria }) => (
            <Select
              value={f.desembolso}
              onValueChange={(v) => {
                set({ desembolso: v });
                err.limparCampo("cash");
              }}
            >
              <SelectTrigger id={id} {...aria}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NENHUM}>Não definido</SelectItem>
                <SelectItem value="sim">Sim</SelectItem>
                <SelectItem value="nao">Não</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
      </FormSheet>
      <ConfirmarDescarte
        aberto={pedindo}
        aoContinuar={() => setPedindo(false)}
        aoDescartar={() => {
          setPedindo(false);
          setOpen(false);
          setF(inicial());
          err.limparTudo();
        }}
      />
    </>
  );
}
