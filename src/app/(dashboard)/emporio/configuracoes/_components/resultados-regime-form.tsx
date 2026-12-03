"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPut } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";
import { paraCampo } from "../../_components/formato";
import { NOME_DO_REGIME } from "./resultados-nomes";

/** Ordem VISUAL, com os nomes que a API usa. */
const ORDEM = ["valid_from", "regime", "sales_deduction_pct"] as const;
type Campo = (typeof ORDEM)[number];

/**
 * O regime de impostos e a dedução sobre a venda de uma empresa, a partir de um mês (C121). A data é sempre o dia 1 do
 * mês escolhido: a DRE lê o regime pelo primeiro dia de cada mês, então uma data no meio do mês só valeria a partir do
 * mês seguinte. Escolher o mês deixa isso à vista, sem armadilha. Já existindo uma vigência nesse mês, ela é corrigida.
 */
export function ResultadosRegimeForm({
  empresa,
  meses,
  mesDeHoje,
  vigente,
}: {
  empresa: { id: string; name: string };
  /** Os meses que o campo oferece, em ordem cronológica. */
  meses: { valor: string; rotulo: string }[];
  mesDeHoje: string;
  /** O que vale hoje para a empresa, para o painel abrir com esses valores. */
  vigente: { regime: string; sales_deduction_pct: number | null } | null;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `regime-${empresa.id}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inicial = () => ({
    mes: mesDeHoje,
    regime: vigente?.regime ?? "nao_informado",
    pct: paraCampo(vigente?.sales_deduction_pct ?? null),
  });
  const [v, setV] = useState(inicial);

  function mudar<K extends keyof ReturnType<typeof inicial>>(chave: K, valor: ReturnType<typeof inicial>[K], campo: Campo) {
    setV((atual) => ({ ...atual, [chave]: valor }));
    err.limparCampo(campo);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const pct = v.pct.trim() === "" ? null : lerNumeroBr(v.pct);
    if (!v.mes) novos.valid_from = "Escolha o mês em que a regra começa a valer.";
    if (!NOME_DO_REGIME[v.regime]) novos.regime = "Escolha o regime de impostos.";
    if (v.pct.trim() !== "" && (pct === null || pct < 0 || pct > 100)) novos.sales_deduction_pct = "A dedução deve ficar entre 0% e 100%.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPut("/api/v1/emporio/settings/tax-regimes", {
      company_id: empresa.id,
      valid_from: `${v.mes}-01`,
      regime: v.regime,
      sales_deduction_pct: pct,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Regime e dedução salvos.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="outline" size="sm" aria-label={`Definir regime e dedução de ${empresa.name}`}>
          Definir
        </Button>
      }
      title="Regime e dedução"
      description={`${empresa.name}. A regra vale a partir do primeiro dia do mês escolhido, para este mês e os seguintes, até a próxima vigência.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setV(inicial());
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Salvar"
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field
        label="Vale a partir de"
        required
        id={err.idDe("valid_from")}
        error={err.erros.valid_from}
        hint="Sempre o dia 1 do mês. Se já houver uma regra começando nesse mês, ela é corrigida."
      >
        {({ id, ...aria }) => (
          <Select value={v.mes} onValueChange={(x) => mudar("mes", x, "valid_from")}>
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meses.map((m) => (
                <SelectItem key={m.valor} value={m.valor}>
                  {m.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Regime de impostos" required id={err.idDe("regime")} error={err.erros.regime}>
        {({ id, ...aria }) => (
          <Select value={v.regime} onValueChange={(x) => mudar("regime", x, "regime")}>
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(NOME_DO_REGIME).map(([valor, rotulo]) => (
                <SelectItem key={valor} value={valor}>
                  {rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label="Dedução sobre a venda (%)"
        id={err.idDe("sales_deduction_pct")}
        error={err.erros.sales_deduction_pct}
        hint="O percentual de imposto que sai do valor vendido. Vazio, não informado: a DRE avisa e calcula sem a dedução. Ex: 5 para 5%."
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="%"
            placeholder="Não informado"
            value={v.pct}
            onValueChange={(x) => mudar("pct", x, "sales_deduction_pct")}
          />
        )}
      </Field>
    </FormSheet>
  );
}
