"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { apiGet, apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import type { ContaParaLigarView } from "@/lib/actions/emporio-maquinas-custos";
import { diaBr } from "./rotulos";
import { SelectTipoDeCusto } from "./select-tipo-de-custo";

/** Uma conta que já entrou pelas Notas recebidas ou pelo A pagar passa a ser custo desta máquina. */

const ORDEM = ["financial_entry_id", "kind", "description", "occurred_at"] as const;
type Campo = (typeof ORDEM)[number];

export function LigarContaForm({ maquinaId, hoje }: { maquinaId: string; hoje: string }) {
  const router = useRouter();
  const err = useErrosDeFormulario(ORDEM, "ligar");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState("");
  const [contas, setContas] = useState<ContaParaLigarView[] | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [escolhida, setEscolhida] = useState<ContaParaLigarView | null>(null);
  const [tipo, setTipo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [data, setData] = useState(hoje);

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    // A espera curta evita uma busca por tecla.
    const t = setTimeout(async () => {
      const q = busca.trim();
      const res = await apiGet<ContaParaLigarView[]>(
        `/api/v1/emporio/used-machines/${maquinaId}/linkable-entries${q ? `?q=${encodeURIComponent(q)}` : ""}`,
      );
      if (!vivo) return;
      setFalha(res.ok ? null : res.message);
      setContas(res.ok ? res.data : []);
    }, 300);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [open, busca, maquinaId]);

  function reiniciar() {
    setBusca("");
    setContas(null);
    setEscolhida(null);
    setTipo("");
    setDescricao("");
    setData(hoje);
    err.limparTudo();
  }

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    if (!escolhida) novos.financial_entry_id = "Escolha a conta.";
    if (!tipo) novos.kind = "Escolha o que é este custo.";
    if (!data) novos.occurred_at = "Informe a data.";
    if (Object.keys(novos).length > 0) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }

    err.limparTudo();
    setLoading(true);
    const res = await apiPost(`/api/v1/emporio/used-machines/${maquinaId}/costs`, {
      kind: tipo,
      financial_entry_id: escolhida?.id,
      description: descricao.trim() || null,
      occurred_at: `${data}T12:00:00-03:00`,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    setOpen(false);
    reiniciar();
    router.refresh();
  }

  return (
    <FormSheet
      trigger={<Button variant="outline">Ligar conta já lançada</Button>}
      title="Ligar conta já lançada"
      description="Para a peça ou o serviço que já entrou pelas Notas recebidas ou pelo A pagar. A conta deixa de ser despesa do mês e vira custo da máquina."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reiniciar();
      }}
      onSubmit={submit}
      submitLabel={escolhida && escolhida.installments_count > 1 ? `Ligar as ${escolhida.installments_count} parcelas` : "Ligar conta"}
      pending={loading}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      {/* `relative`: prende o campo escondido do Select, que solto estica o painel inteiro. */}
      <div className="relative space-y-4">
        <Field label="Conta" required id={err.idDe("financial_entry_id")} error={err.erros.financial_entry_id}>
          {({ id, ...aria }) => (
            <div id={id} tabIndex={-1} {...aria} className="space-y-2">
              <Input
                type="search"
                aria-label="Buscar conta"
                placeholder="Buscar por fornecedor, número ou valor"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                // Enter na busca não pode ligar a conta que está marcada.
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              />
              {contas === null && <p className="text-sm text-texto-secundario">Buscando...</p>}
              {falha && (
                <p role="alert" className="text-sm text-perigo-tinta">
                  {falha}
                </p>
              )}
              {contas?.length === 0 && !falha && (
                <p className="text-sm text-texto-secundario">
                  Nenhuma conta para ligar. Só aparecem contas avulsas desta loja: compra de mercadoria e despesa fixa não entram.
                </p>
              )}
              <div role="radiogroup" aria-label="Contas" className="max-h-72 space-y-2 overflow-y-auto">
                {contas?.map((c) => (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${
                      escolhida?.id === c.id ? "border-primaria bg-superficie-afundada" : "border-borda bg-superficie"
                    }`}
                  >
                    <input
                      type="radio"
                      name="conta-para-ligar"
                      checked={escolhida?.id === c.id}
                      onChange={() => {
                        setEscolhida(c);
                        err.limparCampo("financial_entry_id");
                      }}
                      className="mt-1 size-4 accent-primaria"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="break-words font-medium text-texto">{c.description}</span>
                        <span className="whitespace-nowrap font-semibold text-texto">{reaisBr(c.amount)}</span>
                      </span>
                      <span className="block text-texto-secundario">
                        {[c.supplier_name, c.due_date ? `vence ${diaBr(c.due_date)}` : null, c.status === "paid" ? "paga" : "em aberto"]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                      {c.installments_count > 1 && (
                        <span className="block text-atencao-tinta">
                          Nota com {c.installments_count} parcelas, total {reaisBr(c.installments_total)}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
              {contas?.length === 50 && (
                <p className="text-xs text-texto-secundario">Mostrando 50 contas. Use a busca para achar outra.</p>
              )}
            </div>
          )}
        </Field>

        {escolhida && (
          <div role="status" className="space-y-1 rounded-lg border border-borda bg-superficie-afundada px-3 py-2 text-sm text-texto">
            {/* A busca pode ter tirado a conta da lista: o resumo diz qual vai ser ligada. */}
            <p className="break-words font-medium">
              Conta escolhida: {[escolhida.description, escolhida.supplier_name, reaisBr(escolhida.amount)].filter(Boolean).join(", ")}.
            </p>
            <p>
              {escolhida.installments_count > 1
                ? `Vão juntas ${escolhida.installments_count} parcelas da mesma nota. Entram no custo da máquina: ${reaisBr(escolhida.installments_total)}.`
                : `Entra no custo da máquina: ${reaisBr(escolhida.amount)}.`}
            </p>
          </div>
        )}

        <Field label="O que é" required id={err.idDe("kind")} error={err.erros.kind}>
          {({ id, ...aria }) => (
            <SelectTipoDeCusto
              id={id}
              {...aria}
              valor={tipo}
              onEscolher={(v) => {
                setTipo(v);
                err.limparCampo("kind");
              }}
            />
          )}
        </Field>

        <Field
          label="Descrição na ficha"
          id={err.idDe("description")}
          error={err.erros.description}
          hint="Sem descrição, vale a da conta."
        >
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              value={descricao}
              onChange={(e) => {
                setDescricao(e.target.value);
                err.limparCampo("description");
              }}
            />
          )}
        </Field>

        <Field label="Data do custo" required id={err.idDe("occurred_at")} error={err.erros.occurred_at}>
          {({ id, ...aria }) => (
            <Input
              id={id}
              {...aria}
              type="date"
              max={hoje}
              value={data}
              onChange={(e) => {
                setData(e.target.value);
                err.limparCampo("occurred_at");
              }}
            />
          )}
        </Field>
      </div>
    </FormSheet>
  );
}
