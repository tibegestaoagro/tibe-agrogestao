"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPut } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";

/** Ordem VISUAL, com os nomes que a API usa. */
const ORDEM = ["commercial_weekdays", "abc_limit_a", "abc_limit_b"] as const;
type Campo = (typeof ORDEM)[number];

/** 0 = domingo, como a API. A tela começa na segunda, que é como o comércio conta a semana. */
const DIAS: { valor: number; rotulo: string }[] = [
  { valor: 1, rotulo: "Segunda" },
  { valor: 2, rotulo: "Terça" },
  { valor: 3, rotulo: "Quarta" },
  { valor: 4, rotulo: "Quinta" },
  { valor: 5, rotulo: "Sexta" },
  { valor: 6, rotulo: "Sábado" },
  { valor: 0, rotulo: "Domingo" },
];

/** Os dias comerciais da semana e os limites da curva ABC (A e B, em % acumulado das vendas). Servem às próximas telas de resultado. */
export function ResultadosCalendarioForm({ dias, limiteA, limiteB }: { dias: number[]; limiteA: number; limiteB: number }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, "calendario");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inicial = () => ({ dias, a: String(limiteA), b: String(limiteB) });
  const [v, setV] = useState(inicial);

  function alternar(dia: number, ligado: boolean) {
    setV((atual) => ({ ...atual, dias: ligado ? [...atual.dias, dia] : atual.dias.filter((d) => d !== dia) }));
    err.limparCampo("commercial_weekdays");
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const a = lerNumeroBr(v.a);
    const b = lerNumeroBr(v.b);
    if (v.dias.length === 0) novos.commercial_weekdays = "Escolha ao menos um dia da semana.";
    if (a === null || !Number.isInteger(a) || a < 1 || a > 99) novos.abc_limit_a = "O limite da classe A é um número inteiro de 1 a 99.";
    if (b === null || !Number.isInteger(b) || b < 1 || b > 99) novos.abc_limit_b = "O limite da classe B é um número inteiro de 1 a 99.";
    if (!novos.abc_limit_a && !novos.abc_limit_b && a !== null && b !== null && a >= b) {
      novos.abc_limit_b = "O limite da classe A deve ser menor que o da classe B.";
    }
    if (Object.keys(novos).length > 0 || a === null || b === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPut("/api/v1/emporio/settings/calendar", {
      commercial_weekdays: [...v.dias].sort((x, y) => x - y),
      abc_limit_a: a,
      abc_limit_b: b,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Dias comerciais e limites salvos.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="outline" size="sm">
          Mudar
        </Button>
      }
      title="Dias comerciais e curva ABC"
      description="Os dias em que a loja vende e onde a curva ABC separa as classes A, B e C."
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
      <Field label="Dias comerciais" required id={err.idDe("commercial_weekdays")} error={err.erros.commercial_weekdays}>
        {({ id, ...aria }) => (
          <div id={id} {...aria} role="group" aria-label="Dias comerciais" tabIndex={-1} className="flex flex-wrap gap-x-4 gap-y-2">
            {DIAS.map((d) => (
              <label key={d.valor} className="flex min-h-9 items-center gap-2 text-sm text-texto">
                <input
                  type="checkbox"
                  checked={v.dias.includes(d.valor)}
                  onChange={(e) => alternar(d.valor, e.target.checked)}
                  className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
                />
                {d.rotulo}
              </label>
            ))}
          </div>
        )}
      </Field>

      <Field
        label="Limite da classe A (%)"
        required
        id={err.idDe("abc_limit_a")}
        error={err.erros.abc_limit_a}
        hint="Os produtos que somam até este percentual das vendas são da classe A."
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="%"
            value={v.a}
            onValueChange={(x) => {
              setV((atual) => ({ ...atual, a: x }));
              err.limparCampo("abc_limit_a");
            }}
          />
        )}
      </Field>

      <Field
        label="Limite da classe B (%)"
        required
        id={err.idDe("abc_limit_b")}
        error={err.erros.abc_limit_b}
        hint="Até aqui é classe B; o resto é classe C. Maior que o limite da A e menor que 100."
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            kind="quantidade"
            unit="%"
            value={v.b}
            onValueChange={(x) => {
              setV((atual) => ({ ...atual, b: x }));
              err.limparCampo("abc_limit_b");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}
