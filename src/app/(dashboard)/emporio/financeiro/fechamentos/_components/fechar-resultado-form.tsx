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
import type { RetratoEconomico } from "@/lib/actions/emporio-fechamentos";

// Ordem visual. `month` é o nome do campo na API: MES_NAO_TERMINOU e JA_FECHADO caem embaixo dele.
const ORDEM = ["month"] as const;

/**
 * Fecha o resultado (econômico) de um mês de uma empresa: abre a prévia (o retrato que será gravado, sem gravar nada),
 * mostra o resumo por loja e as pendências, e a pessoa confirma. As pendências avisam, não impedem. Um painel por
 * linha, por isso o prefixo de id (diferente do painel do financeiro, que vive na mesma linha).
 */
export function FecharResultadoForm({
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
  const err = useErrosDeFormulario(ORDEM, `fechar-resultado-${companyId}-${month}`);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [previa, setPrevia] = useState<RetratoEconomico | null>(null);
  const [falhaDaPrevia, setFalhaDaPrevia] = useState<string | null>(null);
  const [chave, setChave] = useState("");

  async function lerPrevia() {
    setCarregando(true);
    setPrevia(null);
    setFalhaDaPrevia(null);
    const res = await apiGet<RetratoEconomico>(
      `/api/v1/emporio/finance/period-closes/preview?company_id=${encodeURIComponent(companyId)}&month=${encodeURIComponent(month)}&kind=economico`,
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
      kind: "economico",
      operation_key: chave,
    });
    setLoading(false);
    if (!res.ok) {
      err.doServidor(res);
      return;
    }
    aviso.sucesso(`Resultado de ${mesTexto} fechado.`);
    setOpen(false);
    router.refresh();
  }

  const p = previa?.pendencias;
  const semPendencia = !!p && p.a_classificar.count === 0 && p.fixas_nao_pagas === 0 && p.itens_estimados === 0 && p.perdas_sem_custo === 0;

  return (
    <FormSheet
      trigger={
        <Button size="sm" variant="outline" aria-label={`Fechar o resultado de ${mesTexto}`}>
          Fechar o resultado
        </Button>
      }
      title={`Fechar o resultado de ${mesTexto}`}
      description={`${companyName}. Depois de fechado, o Resultado desse mês fica com o retrato de agora, e a escrita que o mudaria é recusada. Dá para reabrir, com um motivo.`}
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
      submitLabel="Fechar o resultado"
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
            {previa.resumo.lojas.length === 0 ? (
              <p className="text-sm text-texto-secundario">Esta empresa não tem loja ativa neste mês.</p>
            ) : (
              <ul className="space-y-2">
                {previa.resumo.lojas.map((l) => (
                  <li key={l.establishment_id} className="rounded-md border border-borda px-3 py-2 text-sm">
                    <p className="font-medium text-texto">Loja: {l.name}</p>
                    <Quadro r={l} />
                  </li>
                ))}
                {previa.resumo.lojas.length > 1 && (
                  <li className="rounded-md border border-borda-forte px-3 py-2 text-sm">
                    <p className="font-medium text-texto">Empresa toda</p>
                    <Quadro r={previa.resumo.total} />
                  </li>
                )}
              </ul>
            )}
          </section>

          <section className="space-y-2" aria-label="Pendências do mês">
            <h3 className="text-sm font-semibold text-texto">Pendências</h3>
            {semPendencia ? (
              <p className="text-sm text-texto-secundario">Nenhuma pendência neste mês.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5 text-sm text-atencao-tinta">
                {p.a_classificar.count > 0 && (
                  <li>
                    {p.a_classificar.count === 1 ? "1 despesa ainda sem subcentro (A classificar)" : `${p.a_classificar.count} despesas ainda sem subcentro (A classificar)`}, somando {reaisBr(p.a_classificar.total)}.
                  </li>
                )}
                {p.fixas_nao_pagas > 0 && <li>{p.fixas_nao_pagas === 1 ? "1 despesa fixa do mês ainda não paga." : `${p.fixas_nao_pagas} despesas fixas do mês ainda não pagas.`}</li>}
                {p.itens_estimados > 0 && <li>{p.itens_estimados === 1 ? "1 item vendido com custo estimado." : `${p.itens_estimados} itens vendidos com custo estimado.`}</li>}
                {p.perdas_sem_custo > 0 && <li>{p.perdas_sem_custo === 1 ? "1 perda sem custo registrado." : `${p.perdas_sem_custo} perdas sem custo registrado.`}</li>}
              </ul>
            )}
            <p className="text-xs text-texto-discreto">As pendências avisam, mas não impedem o fechamento.</p>
          </section>
        </>
      )}
    </FormSheet>
  );
}

function Quadro({ r }: { r: { sales: number; margin: number; fixed_expenses: number; losses: number; result: number } }) {
  return (
    <dl className="mt-1 grid grid-cols-2 gap-x-3 text-texto-secundario">
      <dt>Vendas</dt>
      <dd className="text-right">{reaisBr(r.sales)}</dd>
      <dt>Margem</dt>
      <dd className="text-right">{reaisBr(r.margin)}</dd>
      <dt>Despesas fixas</dt>
      <dd className="text-right">{reaisBr(r.fixed_expenses)}</dd>
      <dt>Perdas</dt>
      <dd className="text-right">{reaisBr(r.losses)}</dd>
      <dt className="font-medium text-texto">Resultado</dt>
      <dd className="text-right font-medium text-texto">{reaisBr(r.result)}</dd>
    </dl>
  );
}
