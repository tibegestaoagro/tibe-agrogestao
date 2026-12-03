"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { useAviso } from "@/components/ui/toast";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiPut } from "@/lib/client-api";
import { lerNumeroBr } from "@/lib/numero-br";
import type { RegraView } from "@/lib/actions/emporio-encargos";
import { paraCampo } from "../../_components/formato";
import { resumoDaRegra } from "../../_components/encargos-da-baixa";

/** Ordem VISUAL, com os nomes que a API usa. */
const ORDEM = ["active", "fine_pct", "interest_month_pct", "grace_days"] as const;
type Campo = (typeof ORDEM)[number];

type Lado = "receber" | "pagar";
type Empresa = { id: string; name: string };

const ROTULO_DO_LADO: Record<Lado, string> = { receber: "Ao receber", pagar: "Ao pagar" };


/**
 * Liga, desliga e define a regra de juros e multa de uma empresa, num lado (receber ou pagar). Nenhum valor nasce
 * gravado (Q405): a regra só passa a valer quando o dono ou o financeiro a liga aqui, com os três números.
 */
function RegraDaEmpresaForm({ empresa, lado, regra }: { empresa: Empresa; lado: Lado; regra: RegraView | null }) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `juros-${empresa.id}-${lado}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inicial = () => ({
    ligado: regra?.active ?? false,
    multa: regra ? paraCampo(regra.fine_pct) : "",
    juros: regra ? paraCampo(regra.interest_month_pct) : "",
    carencia: regra ? String(regra.grace_days) : "0",
  });
  const [v, setV] = useState(inicial);

  function mudar<K extends keyof ReturnType<typeof inicial>>(chave: K, valor: ReturnType<typeof inicial>[K], campo: Campo) {
    setV((atual) => ({ ...atual, [chave]: valor }));
    err.limparCampo(campo);
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const multa = v.multa.trim() === "" ? 0 : lerNumeroBr(v.multa);
    const juros = v.juros.trim() === "" ? 0 : lerNumeroBr(v.juros);
    const carencia = v.carencia.trim() === "" ? 0 : lerNumeroBr(v.carencia);
    if (multa === null || multa < 0 || multa > 100) novos.fine_pct = "A multa deve ficar entre 0% e 100%.";
    if (juros === null || juros < 0 || juros > 100) novos.interest_month_pct = "Os juros devem ficar entre 0% e 100% ao mês.";
    if (carencia === null || !Number.isInteger(carencia) || carencia < 0 || carencia > 365) {
      novos.grace_days = "A carência é um número inteiro de dias, de 0 a 365.";
    }
    if (Object.keys(novos).length > 0 || multa === null || juros === null || carencia === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPut("/api/v1/emporio/finance/charge-rules", {
      company_id: empresa.id,
      side: lado,
      active: v.ligado,
      fine_pct: multa,
      interest_month_pct: juros,
      grace_days: carencia,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(v.ligado ? "Juros e multa ligados." : "Juros e multa desligados.");
    setOpen(false);
    router.refresh();
  }

  return (
    <FormSheet
      trigger={
        <Button type="button" variant="outline" size="sm" aria-label={`Mudar juros e multa de ${empresa.name}, ${ROTULO_DO_LADO[lado].toLowerCase()}`}>
          Mudar
        </Button>
      }
      title={`Juros e multa: ${ROTULO_DO_LADO[lado].toLowerCase()}`}
      description={`${empresa.name}. Vale para os títulos vencidos desta empresa, no dia da baixa. Cada título pode ter uma exceção na ficha do cliente ou do fornecedor.`}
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
      <Field label="Ligado" id={err.idDe("active")} error={err.erros.active}>
        {({ id, ...aria }) => (
          <label className="flex items-center gap-2 text-sm text-texto-secundario">
            <input
              id={id}
              {...aria}
              type="checkbox"
              checked={v.ligado}
              onChange={(e) => mudar("ligado", e.target.checked, "active")}
              className="h-4 w-4 rounded border-borda text-primaria-tinta focus:ring-primaria"
            />
            Cobrar juros e multa automaticamente nos títulos vencidos
          </label>
        )}
      </Field>

      <Field label="Multa (%)" id={err.idDe("fine_pct")} error={err.erros.fine_pct} hint="Cobrada uma vez sobre o valor que está sendo pago. Ex: 2 para 2%.">
        {({ id, ...aria }) => (
          <MoneyInput id={id} {...aria} kind="quantidade" unit="%" value={v.multa} onValueChange={(x) => mudar("multa", x, "fine_pct")} />
        )}
      </Field>

      <Field
        label="Juros (% ao mês)"
        id={err.idDe("interest_month_pct")}
        error={err.erros.interest_month_pct}
        hint="Juros simples, contados por dia de atraso (mês de 30 dias). Ex: 1 para 1% ao mês."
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
        hint="Tolerância: até esse atraso não se cobra nada. Passou dela, os juros contam desde o vencimento."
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
    </FormSheet>
  );
}

/**
 * "Juros e multa" nas Configurações (C103): por empresa, dois blocos (ao receber e ao pagar). Só o dono e o financeiro
 * veem e mudam (a página decide quem vê a seção; o servidor confere de novo).
 */
export function JurosEMultaSecao({ empresas, regras }: { empresas: Empresa[]; regras: RegraView[] }) {
  const daEmpresa = (empresaId: string, lado: Lado) => regras.find((r) => r.company_id === empresaId && r.side === lado) ?? null;
  return (
    <section id="juros-e-multa" className="scroll-mt-4 space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-texto">Juros e multa</h2>
        <p className="text-sm text-texto-secundario">
          Cobrados sozinhos quando um título vencido é recebido ou pago. Cada cliente, fornecedor ou título pode ter uma exceção na própria ficha.
        </p>
      </div>
      {empresas.length === 0 ? (
        <EmptyState titulo="Nenhuma empresa cadastrada">A empresa nasce com a primeira loja.</EmptyState>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {empresas.map((e) => (
            <article key={e.id} className="space-y-3 rounded-lg border border-borda bg-superficie p-4" aria-label={`Juros e multa de ${e.name}`}>
              <h3 className="font-medium text-texto">{e.name}</h3>
              {(["receber", "pagar"] as const).map((lado) => {
                const regra = daEmpresa(e.id, lado);
                return (
                  <div key={lado} className="flex flex-wrap items-start justify-between gap-2 border-t border-borda pt-3" data-regra={`${e.id}:${lado}`}>
                    <div className="space-y-0.5">
                      <h4 className="text-sm font-medium text-texto">{ROTULO_DO_LADO[lado]}</h4>
                      <p className="text-sm text-texto-secundario">{resumoDaRegra(regra)}</p>
                    </div>
                    <RegraDaEmpresaForm empresa={e} lado={lado} regra={regra} />
                  </div>
                );
              })}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
