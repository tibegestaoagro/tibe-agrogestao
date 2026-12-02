"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Carregando } from "@/components/ui/carregando";
import { EmptyState } from "@/components/ui/empty-state";
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiGet, apiPost } from "@/lib/client-api";
import { lerNumeroBr, reaisBr } from "@/lib/numero-br";
import type { MudancaDeValorComOcorrencias, OcorrenciaDaMudancaView } from "@/lib/actions/emporio-despesas";
import { paraCampo } from "./formato";
import { mesBr } from "./meses";

// Ordem visual, de cima para baixo. Os nomes são os da API (`fixed-expenses/:id/amount-changes`).
const ORDEM = ["amount", "effective_from", "reason"] as const;
type Campo = (typeof ORDEM)[number];

const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/**
 * "Mudar valor" e "Mudanças" de uma despesa fixa (C41). Registrar a mudança não mexe em conta nenhuma: ao registrar, o
 * painel das mudanças abre com as contas abertas afetadas, e cada uma se confirma com "Aplicar". A conta com baixa
 * (pagamento ou recebimento) nunca muda.
 */
export function DespesaFixaValor({
  despesaId,
  nome,
  kind,
  valorAtual,
  mesesDeVigencia,
  mesAtual,
}: {
  despesaId: string;
  nome: string;
  kind: "pagar" | "receber";
  valorAtual: number;
  /** "AAAA-MM" e o nome do mês, do mês atual em diante (a vigência nunca olha para trás). */
  mesesDeVigencia: { valor: string; rotulo: string }[];
  /** "AAAA-MM" do mês corrente em Brasília. */
  mesAtual: string;
}) {
  const [painel, setPainel] = useState(false);
  return (
    <>
      <MudarValorForm
        despesaId={despesaId}
        nome={nome}
        valorAtual={valorAtual}
        mesesDeVigencia={mesesDeVigencia}
        mesAtual={mesAtual}
        aoRegistrar={() => setPainel(true)}
      />
      <MudancasDoModelo despesaId={despesaId} nome={nome} kind={kind} open={painel} onOpenChange={setPainel} />
    </>
  );
}

function MudarValorForm({
  despesaId,
  nome,
  valorAtual,
  mesesDeVigencia,
  mesAtual,
  aoRegistrar,
}: {
  despesaId: string;
  nome: string;
  valorAtual: number;
  mesesDeVigencia: { valor: string; rotulo: string }[];
  mesAtual: string;
  aoRegistrar: () => void;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `valor-${despesaId}`);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [valor, setValor] = useState("");
  const [vigencia, setVigencia] = useState(mesAtual);
  const [motivo, setMotivo] = useState("");

  async function submit() {
    const novos: Partial<Record<Campo, string>> = {};
    const v = lerNumeroBr(valor);
    if (v === null || v <= 0) novos.amount = "O novo valor deve ser maior que zero.";
    if (!vigencia) novos.effective_from = "Escolha o mês em que o valor passa a valer.";
    if (!motivo.trim()) novos.reason = "Diga o motivo da mudança (por exemplo, o reajuste do contrato).";
    if (Object.keys(novos).length > 0 || v === null) {
      err.setGlobal(null);
      err.reprovar(novos);
      return;
    }
    err.limparTudo();
    setPending(true);
    const res = await apiPost(`/api/v1/emporio/fixed-expenses/${despesaId}/amount-changes`, {
      amount: v,
      effective_from: vigencia,
      reason: motivo.trim(),
    });
    setPending(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso("Mudança registrada. Confirme, uma a uma, as contas que já existem.");
    setOpen(false);
    setValor("");
    setMotivo("");
    router.refresh();
    aoRegistrar();
  }

  return (
    <FormSheet
      trigger={
        <Button variant="outline" size="sm">
          Mudar valor
        </Button>
      }
      title={`Mudar o valor de "${nome}"`}
      description="O novo valor vale a partir do mês escolhido, nas contas que ainda vão nascer. As contas que já existem só mudam quando você confirma cada uma."
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setVigencia(mesAtual);
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Registrar mudança"
      pending={pending}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field
        label="Novo valor por mês"
        required
        id={err.idDe("amount")}
        error={err.erros.amount}
        hint={`Hoje: ${reaisBr(valorAtual)}.`}
      >
        {({ id, ...aria }) => (
          <MoneyInput
            id={id}
            {...aria}
            value={valor}
            placeholder={paraCampo(valorAtual)}
            onValueChange={(v) => {
              setValor(v);
              err.limparCampo("amount");
            }}
          />
        )}
      </Field>

      <Field label="Vale a partir de" required id={err.idDe("effective_from")} error={err.erros.effective_from}>
        {({ id, ...aria }) => (
          <Select
            value={vigencia}
            onValueChange={(v) => {
              setVigencia(v);
              err.limparCampo("effective_from");
            }}
          >
            <SelectTrigger id={id} {...aria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {mesesDeVigencia.map((m) => (
                <SelectItem key={m.valor} value={m.valor}>
                  {m.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Motivo" required id={err.idDe("reason")} error={err.erros.reason} hint="Fica no histórico da despesa.">
        {({ id, ...aria }) => (
          <Input
            id={id}
            {...aria}
            maxLength={200}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              err.limparCampo("reason");
            }}
          />
        )}
      </Field>
    </FormSheet>
  );
}

/** O painel das mudanças de valor: cada uma com as contas que ela alcança e o "Aplicar" de cada conta aberta. */
function MudancasDoModelo({
  despesaId,
  nome,
  kind,
  open,
  onOpenChange,
}: {
  despesaId: string;
  nome: string;
  kind: "pagar" | "receber";
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const [lista, setLista] = useState<MudancaDeValorComOcorrencias[] | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [aplicando, setAplicando] = useState<string | null>(null);
  const semBaixa = kind === "receber" ? "não alterada: já tem recebimento" : "não alterada: já tem pagamento";

  // Muda a cada Aplicar: o efeito lê a lista de novo. Reabrir mostra a da vez anterior por um instante e troca pela atual.
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    apiGet<MudancaDeValorComOcorrencias[]>(`/api/v1/emporio/fixed-expenses/${despesaId}/amount-changes`)
      .then((res) => {
        if (!vivo) return;
        if (res.ok) {
          setFalha(null);
          setLista(res.data);
        } else setFalha(res.message);
      })
      .catch(() => {
        if (vivo) setFalha("Sem conexão com o servidor.");
      });
    return () => {
      vivo = false;
    };
  }, [open, despesaId, versao]);

  async function aplicar(o: OcorrenciaDaMudancaView) {
    setAplicando(o.occurrence_id);
    const res = await apiPost(`/api/v1/emporio/fixed-expenses/${despesaId}/amount-changes/apply`, { occurrence_id: o.occurrence_id });
    setAplicando(null);
    if (!res.ok) {
      aviso.erro(res.message);
      // A conta pode ter ganhado baixa por fora (409): a lista relê e a linha vira "não alterada".
      setVersao((n) => n + 1);
      return;
    }
    aviso.sucesso(`${o.establishment_name}, ${mesBr(o.period)}: valor atualizado.`);
    setVersao((n) => n + 1);
    router.refresh();
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          Mudanças de valor
        </Button>
      </SheetTrigger>
      <SheetContent title={`Mudanças de valor de ${nome}`}>
        <SheetHeader>
          <SheetTitle>Mudanças de valor</SheetTitle>
          <p className="text-sm text-texto-secundario">
            {nome}. Cada conta aberta se confirma com Aplicar. A que já tem {kind === "receber" ? "recebimento" : "pagamento"} nunca muda.
          </p>
        </SheetHeader>
        {falha ? (
          <p role="alert" className="rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
            {falha}
          </p>
        ) : lista === null ? (
          <Carregando linhas={3} />
        ) : lista.length === 0 ? (
          <EmptyState titulo="Nenhuma mudança de valor">Use Mudar valor quando o contrato for reajustado.</EmptyState>
        ) : (
          <ul className="space-y-4">
            {[...lista].reverse().map((m) => (
              <li key={m.id} className="space-y-2 rounded-lg border border-borda bg-superficie p-4">
                <p className="text-sm font-semibold text-texto">
                  A partir de {mesBr(m.effective_from)}: {reaisBr(m.amount)}
                </p>
                <p className="text-xs text-texto-secundario">Motivo: {m.reason}</p>
                {m.occurrences.length === 0 ? (
                  <p className="text-sm text-texto-secundario">Ainda não há conta gerada neste trecho. As próximas já nascem com o valor novo.</p>
                ) : (
                  <ul className="divide-y divide-borda">
                    {m.occurrences.map((o) => (
                      <li key={o.occurrence_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="text-texto">
                          {o.establishment_name}, {mesBr(o.period)}
                          {o.due_date && <span className="block text-xs text-texto-secundario">vence em {dmy(o.due_date)}</span>}
                        </span>
                        <span className="flex flex-wrap items-center gap-2">
                          {o.locked ? (
                            <>
                              <span className="whitespace-nowrap text-texto-secundario">{reaisBr(o.current_amount)}</span>
                              <Badge variant="gray">{semBaixa}</Badge>
                            </>
                          ) : o.needs_apply ? (
                            <>
                              <span className="whitespace-nowrap text-texto">
                                {reaisBr(o.current_amount)} para {reaisBr(o.new_amount)}
                              </span>
                              <Button size="sm" variant="outline" disabled={aplicando !== null} onClick={() => aplicar(o)}>
                                {aplicando === o.occurrence_id ? "..." : "Aplicar"}
                              </Button>
                            </>
                          ) : (
                            <>
                              <span className="whitespace-nowrap text-texto">{reaisBr(o.current_amount)}</span>
                              <Badge variant="green">já está com o valor novo</Badge>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
