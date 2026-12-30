"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Carregando } from "@/components/ui/carregando";
import { useErrosDeFormulario } from "@/components/ui/use-erros-de-formulario";
import { useAviso } from "@/components/ui/toast";
import { apiGet, apiPost } from "@/lib/client-api";
import { reaisBr } from "@/lib/numero-br";
import type { LugarDoRetrato, RetratoDoFechamento } from "@/lib/actions/emporio-fechamentos";

const ROTULO_DO_LUGAR: Record<LugarDoRetrato["kind"], string> = { conta: "Conta", gaveta: "Gaveta", gerencia: "Com a gerência" };

// Ordem visual. `month` é o nome do campo na API: MES_NAO_TERMINOU e JA_FECHADO caem embaixo dele.
const ORDEM = ["month"] as const;

/**
 * Fecha o financeiro de um mês de uma empresa: abre a prévia (o retrato que será gravado, sem gravar nada),
 * mostra o resumo e as pendências, e a pessoa confirma. As pendências avisam, não impedem. Um painel por linha,
 * por isso o prefixo de id.
 */
export function FecharMesForm({
  companyId,
  companyName,
  month,
  mesTexto,
}: {
  companyId: string;
  companyName: string;
  month: string;
  /** "novembro de 2026", calculado no servidor. */
  mesTexto: string;
}) {
  const router = useRouter();
  const aviso = useAviso();
  const err = useErrosDeFormulario(ORDEM, `fechar-${companyId}-${month}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [previa, setPrevia] = useState<RetratoDoFechamento | null>(null);
  const [falhaDaPrevia, setFalhaDaPrevia] = useState<string | null>(null);
  const [chave, setChave] = useState("");

  async function lerPrevia() {
    setCarregando(true);
    setPrevia(null);
    setFalhaDaPrevia(null);
    const res = await apiGet<RetratoDoFechamento>(
      `/api/v1/emporio/finance/period-closes/preview?company_id=${encodeURIComponent(companyId)}&month=${encodeURIComponent(month)}`,
    );
    setCarregando(false);
    if (!res.ok) {
      setFalhaDaPrevia(res.message);
      return;
    }
    setPrevia(res.data);
  }

  async function submit() {
    err.limparTudo();
    setLoading(true);
    const res = await apiPost<{ id: string }>("/api/v1/emporio/finance/period-closes", {
      company_id: companyId,
      month,
      operation_key: chave,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Financeiro de ${mesTexto} fechado.`);
    setOpen(false);
    router.refresh();
  }

  const p = previa?.pendencias;
  const semPendencia =
    !!p && p.unreconciled.count === 0 && p.balance_checks.every((b) => b.difference === 0) && p.checks_not_cleared.count === 0 && p.cards_to_credit.count === 0;

  return (
    <FormSheet
      trigger={
        <Button size="sm" aria-label={`Fechar o financeiro de ${mesTexto}`}>
          Fechar o financeiro
        </Button>
      }
      title={`Fechar o financeiro de ${mesTexto}`}
      description={`${companyName}. Depois de fechado, nenhuma baixa, pagamento ou lançamento com data desse mês entra nesta empresa. Dá para reabrir, com um motivo.`}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setChave(crypto.randomUUID());
          void lerPrevia();
        }
        if (!o) err.limparTudo();
      }}
      onSubmit={submit}
      submitLabel="Fechar o mês"
      submitPendingLabel={loading ? "Fechando..." : carregando ? "Montando a prévia..." : "Prévia indisponível"}
      // Só confirma com a prévia na tela: o FormSheet não tem prop de desabilitar, então "pending" cobre o que falta (carregando, falhou).
      pending={loading || !previa}
      error={err.global}
      focarCampoId={err.focarCampoId}
      tentativa={err.tentativa}
    >
      <Field label="Mês a fechar" id={err.idDe("month")} error={err.erros.month}>
        {({ id, ...aria }) => <Input id={id} {...aria} readOnly value={mesTexto} />}
      </Field>

      {carregando && <Carregando linhas={3} />}
      {falhaDaPrevia && (
        <p role="alert" className="rounded-md bg-perigo-suave px-3 py-2 text-sm text-perigo-tinta">
          Não consegui montar a prévia: {falhaDaPrevia.replace(/[. ]+$/, "")}. Feche e abra o painel de novo para tentar outra vez.
        </p>
      )}

      {previa && p && (
        <>
          <section className="space-y-2" aria-label="Resumo do mês">
            <h3 className="text-sm font-semibold text-texto">Resumo do mês</h3>
            {previa.summary.places.length === 0 ? (
              <p className="text-sm text-texto-secundario">Nenhuma conta, gaveta ou gerência teve movimento nem saldo neste mês.</p>
            ) : (
              <ul className="space-y-2">
                {previa.summary.places.map((l) => (
                  <li key={`${l.kind}-${l.id}`} className="rounded-md border border-borda px-3 py-2 text-sm">
                    <p className="font-medium text-texto">
                      {ROTULO_DO_LUGAR[l.kind]}: {l.name}
                    </p>
                    <dl className="mt-1 grid grid-cols-2 gap-x-3 text-texto-secundario">
                      <dt>Saldo no início</dt>
                      <dd className="text-right">{reaisBr(l.opening_balance)}</dd>
                      <dt>Entradas</dt>
                      <dd className="text-right">{reaisBr(l.inflow)}</dd>
                      <dt>Saídas</dt>
                      <dd className="text-right">{reaisBr(l.outflow)}</dd>
                      <dt className="font-medium text-texto">Saldo no fim</dt>
                      <dd className="text-right font-medium text-texto">{reaisBr(l.closing_balance)}</dd>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2" aria-label="Pendências do mês">
            <h3 className="text-sm font-semibold text-texto">Pendências</h3>
            {semPendencia ? (
              <p className="text-sm text-texto-secundario">Nenhuma pendência neste mês.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5 text-sm text-atencao-tinta">
                {p.unreconciled.count > 0 && (
                  <li>
                    {p.unreconciled.count === 1 ? "1 movimento sem conciliar" : `${p.unreconciled.count} movimentos sem conciliar`}, somando {reaisBr(p.unreconciled.total)}.
                  </li>
                )}
                {p.balance_checks
                  .filter((b) => b.difference !== 0)
                  .map((b) => (
                    <li key={b.bank_account_id}>
                      {b.bank_account_name}: o último saldo informado do banco difere do sistema em {reaisBr(b.difference)}.
                    </li>
                  ))}
                {p.checks_not_cleared.count > 0 && (
                  <li>
                    {p.checks_not_cleared.count === 1 ? "1 cheque recebido e não compensado" : `${p.checks_not_cleared.count} cheques recebidos e não compensados`}, somando {reaisBr(p.checks_not_cleared.total)}.
                  </li>
                )}
                {p.cards_to_credit.count > 0 && (
                  <li>
                    {p.cards_to_credit.count === 1 ? "1 parcela de cartão a creditar neste mês" : `${p.cards_to_credit.count} parcelas de cartão a creditar neste mês`}, somando {reaisBr(p.cards_to_credit.total)}.
                  </li>
                )}
              </ul>
            )}
            <p className="text-xs text-texto-discreto">As pendências avisam, mas não impedem o fechamento.</p>
          </section>
        </>
      )}
    </FormSheet>
  );
}
