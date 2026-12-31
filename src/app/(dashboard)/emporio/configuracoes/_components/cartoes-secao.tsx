import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { AdquirenteView, TaxaView } from "@/lib/actions/emporio-cartoes";
import { AdquirenteArquivarBotao, AdquirenteForm, type ContaDaMaquininha } from "./adquirente-form";
import { TaxasCartaoLista } from "./taxas-cartao-lista";
import { dataBr } from "@/lib/emporio/datas";

/** A configuração da adquirente numa linha: "Dia útil · devolve a taxa · automática 2,5% a.m. desde 01/11/2026". */
function resumoDaConfig(a: AdquirenteView): string {
  const partes = [
    a.business_day_rule === "proximo_dia_util" ? "Dia útil" : "Dias corridos",
    a.refunds_mdr_on_cancel ? "devolve a taxa" : "não devolve a taxa",
  ];
  if (a.auto_anticipation_enabled && a.auto_anticipation_pct_month !== null && a.auto_anticipation_since) {
    const pct = String(a.auto_anticipation_pct_month).replace(".", ",");
    partes.push(`automática ${pct}% a.m. desde ${dataBr(a.auto_anticipation_since)}`);
  }
  return partes.join(" · ");
}

/** Q687: conta e empresa sugeridas; quem não vê conta recebe os nomes nulos. */
function contaDeRecebimento(a: AdquirenteView, contas: ContaDaMaquininha[]): string | null {
  if (!a.bank_account_id) return "Sem conta de recebimento";
  const arquivada = contas.some((c) => c.id === a.bank_account_id && c.arquivada);
  const nome = a.bank_account_name && arquivada ? `${a.bank_account_name} (arquivada)` : a.bank_account_name;
  const partes = [nome, a.company_name].filter(Boolean);
  return partes.length > 0 ? `Conta de recebimento: ${partes.join(" · ")}` : null;
}

/**
 * "Cartões: adquirentes e taxas" (Q250 a Q253, Q258). As adquirentes são da
 * conta: Dono e Gerente geral criam, renomeiam e arquivam. As taxas antigas por
 * loja são só consulta: a taxa nova nasce nas formas de pagamento.
 */
export function CartoesSecao({
  adquirentes,
  taxas,
  lojas,
  contas,
  podeEditarConta,
}: {
  adquirentes: AdquirenteView[];
  taxas: TaxaView[];
  lojas: { id: string; name: string }[];
  contas: ContaDaMaquininha[];
  podeEditarConta: boolean;
}) {
  return (
    <section id="cartoes" className="scroll-mt-4 space-y-4">
      <h2 className="text-lg font-semibold text-texto">Cartões: adquirentes e taxas</h2>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-medium text-texto">Adquirentes</h3>
          {podeEditarConta && <AdquirenteForm contas={contas} />}
        </div>
        {adquirentes.length === 0 ? (
          <EmptyState titulo="Nenhuma adquirente cadastrada">
            Cadastre a empresa da maquininha (Cielo, Stone, Rede) para definir as taxas.
            {!podeEditarConta && " Só o dono ou o gerente geral cadastra."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-borda rounded-lg border border-borda bg-superficie">
            {adquirentes.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1 break-words">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-texto">{a.name}</span>
                    <Badge variant={a.archived_at ? "gray" : "green"}>{a.archived_at ? "Arquivada" : "Ativa"}</Badge>
                    <span className="text-sm text-texto-secundario">
                      {a.rates_count === 1 ? "1 taxa" : `${a.rates_count} taxas`}
                    </span>
                  </div>
                  <p className="text-sm text-texto-secundario">{resumoDaConfig(a)}</p>
                  <p className="text-sm text-texto-secundario">{contaDeRecebimento(a, contas)}</p>
                </div>
                {podeEditarConta && (
                  <div className="flex flex-wrap gap-2">
                    <AdquirenteForm adquirente={a} contas={contas} />
                    <AdquirenteArquivarBotao id={a.id} arquivada={!!a.archived_at} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-medium text-texto">Taxas antigas (só consulta)</h3>
        <TaxasCartaoLista taxas={taxas} lojas={lojas} />
      </div>
    </section>
  );
}
