"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiDelete, apiPut } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";
import type { RegraView } from "@/lib/actions/emporio-encargos";
import { paraCampo } from "./formato";
import { resumoDaRegra } from "./encargos-da-baixa";

/** Ordem VISUAL, com os nomes que a API usa. `active` é a escolha entre as três opções. */
const ORDEM = ["active", "fine_pct", "interest_month_pct", "grace_days"] as const;
type Campo = (typeof ORDEM)[number];

type Escolha = "segue" | "isento" | "propria";

/** O alvo da exceção: um cliente, um fornecedor ou um título (a empresa tem a própria seção nas Configurações). */
export type AlvoDaExcecao = { customer_id: string } | { supplier_id: string } | { entry_id: string };

const OPCOES: { valor: Escolha; rotulo: string; ajuda: string }[] = [
  { valor: "segue", rotulo: "Segue a empresa", ajuda: "Vale a regra da empresa. Se ela estiver desligada, não se cobra nada." },
  { valor: "isento", rotulo: "Isento", ajuda: "Nunca se cobra juros nem multa, mesmo com a regra da empresa ligada." },
  { valor: "propria", rotulo: "Regra própria", ajuda: "Multa, juros e carência só desta ficha." },
];

const escolhaDe = (r: RegraView | null): Escolha => (!r ? "segue" : r.active ? "propria" : "isento");

function situacaoDaExcecao(r: RegraView | null): string {
  if (!r) return "Segue a empresa.";
  if (!r.active) return "Isento: nunca se cobra juros nem multa.";
  return `Regra própria. ${resumoDaRegra(r).replace(/^Ligado\. /, "")}`;
}

/**
 * "Juros e multa" na ficha do cliente, na do fornecedor e no detalhe do lançamento (C103): a exceção à regra da empresa.
 * Três escolhas. Só o dono e o financeiro mudam (a página decide quem vê a seção; o servidor confere de novo).
 */
export function ExcecaoDeEncargoForm({ alvo, regra, quem }: { alvo: AlvoDaExcecao; regra: RegraView | null; quem: string }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `excecao-${Object.values(alvo)[0]}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inicial = () => ({
    escolha: escolhaDe(regra),
    multa: regra?.active ? paraCampo(regra.fine_pct) : "",
    juros: regra?.active ? paraCampo(regra.interest_month_pct) : "",
    carencia: regra?.active ? String(regra.grace_days) : "0",
  });
  const [v, setV] = useState(inicial);

  function mudar<K extends keyof ReturnType<typeof inicial>>(chave: K, valor: ReturnType<typeof inicial>[K], campo: Campo) {
    setV((atual) => ({ ...atual, [chave]: valor }));
    err.limparCampo(campo);
  }

  async function submit() {
    if (v.escolha === "segue") {
      // Sem exceção gravada, não há o que remover: seguir a empresa já é o que acontece.
      if (!regra) {
        setOpen(false);
        return;
      }
      err.limparTudo();
      setLoading(true);
      const res = await apiDelete(`/api/v1/emporio/finance/charge-rules?${new URLSearchParams(alvo).toString()}`);
      setLoading(false);
      if (!res.ok) {
        err.doServidor(res);
        return;
      }
      aviso.sucesso("Voltou a seguir a regra da empresa.");
      setOpen(false);
      router.refresh();
      return;
    }

    const novos: Partial<Record<Campo, string>> = {};
    let multa = 0;
    let juros = 0;
    let carencia = 0;
    if (v.escolha === "propria") {
      const m = v.multa.trim() === "" ? 0 : lerNumeroBr(v.multa);
      const j = v.juros.trim() === "" ? 0 : lerNumeroBr(v.juros);
      const c = v.carencia.trim() === "" ? 0 : lerNumeroBr(v.carencia);
      if (m === null || m < 0 || m > 100) novos.fine_pct = "A multa deve ficar entre 0% e 100%.";
      if (j === null || j < 0 || j > 100) novos.interest_month_pct = "Os juros devem ficar entre 0% e 100% ao mês.";
      if (c === null || !Number.isInteger(c) || c < 0 || c > 365) novos.grace_days = "A carência é um número inteiro de dias, de 0 a 365.";
      if (Object.keys(novos).length > 0 || m === null || j === null || c === null) {
        err.setGlobal(null);
        err.reprovar(novos);
        return;
      }
      multa = m;
      juros = j;
      carencia = c;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPut("/api/v1/emporio/finance/charge-rules", {
      ...alvo,
      active: v.escolha === "propria",
      fine_pct: multa,
      interest_month_pct: juros,
      grace_days: carencia,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(v.escolha === "isento" ? "Isento de juros e multa." : "Regra própria gravada.");
    setOpen(false);
    router.refresh();
  }

  return (
    <section aria-label="Juros e multa" className="space-y-2 rounded-lg border border-borda p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-texto">Juros e multa</h2>
          <p className="text-texto-secundario" data-excecao-de-encargo>
            {situacaoDaExcecao(regra)}
          </p>
        </div>
        <FormSheet
          trigger={
            <Button type="button" variant="outline" size="sm">
              Mudar juros e multa
            </Button>
          }
          title="Juros e multa"
          description={`Exceção à regra da empresa para ${quem}.`}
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
          <Field label="O que vale aqui" id={err.idDe("active")} error={err.erros.active}>
            {({ id, ...aria }) => (
              <div id={id} tabIndex={-1} {...aria} role="radiogroup" className="space-y-2 focus-visible:outline-none">
                {OPCOES.map((o) => (
                  <label key={o.valor} className="flex min-h-11 items-start gap-2 text-sm text-texto sm:min-h-0">
                    <input
                      type="radio"
                      name={err.idDe("active")}
                      value={o.valor}
                      checked={v.escolha === o.valor}
                      onChange={() => mudar("escolha", o.valor, "active")}
                      className="mt-1 h-4 w-4 border-borda text-primaria-tinta focus:ring-primaria"
                    />
                    <span>
                      {o.rotulo}
                      <span className="block text-xs text-texto-secundario">{o.ajuda}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Field>

          {v.escolha === "propria" && (
            <>
              <Field label="Multa (%)" id={err.idDe("fine_pct")} error={err.erros.fine_pct} hint="Cobrada uma vez sobre o valor pago. Ex: 2 para 2%.">
                {({ id, ...aria }) => (
                  <MoneyInput id={id} {...aria} kind="quantidade" unit="%" value={v.multa} onValueChange={(x) => mudar("multa", x, "fine_pct")} />
                )}
              </Field>
              <Field
                label="Juros (% ao mês)"
                id={err.idDe("interest_month_pct")}
                error={err.erros.interest_month_pct}
                hint="Juros simples por dia de atraso (mês de 30 dias). Ex: 1 para 1% ao mês."
              >
                {({ id, ...aria }) => (
                  <MoneyInput
                    id={id}
                    {...aria}
                    kind="quantidade"
                    unit="% ao mês"
                    value={v.juros}
                    onValueChange={(x) => mudar("juros", x, "interest_month_pct")}
                  />
                )}
              </Field>
              <Field
                label="Carência (dias)"
                id={err.idDe("grace_days")}
                error={err.erros.grace_days}
                hint="Tolerância: até esse atraso não se cobra nada."
              >
                {({ id, ...aria }) => (
                  <MoneyInput
                    id={id}
                    {...aria}
                    kind="quantidade"
                    unit="dias"
                    value={v.carencia}
                    onValueChange={(x) => mudar("carencia", x, "grace_days")}
                  />
                )}
              </Field>
            </>
          )}
        </FormSheet>
      </div>
    </section>
  );
}
