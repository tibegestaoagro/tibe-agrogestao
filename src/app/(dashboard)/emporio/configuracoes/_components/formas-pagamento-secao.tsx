import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { FormaView } from "@/lib/actions/emporio-formas-pagamento";
import { FormaArquivarBotao, FormaPagamentoForm, type MaquininhaDaForma } from "./forma-pagamento-form";
import { TIPO_DA_FORMA_ROTULO } from "./forma-pagamento-rotulos";

/**
 * "Formas de pagamento" (C192): o que o Vender oferece. Quem cuida do dinheiro
 * ou da conta cria, edita e arquiva; a página só chega aqui para eles.
 */
export function FormasPagamentoSecao({
  formas,
  lojas,
  contas,
  adquirentes,
}: {
  formas: FormaView[];
  lojas: { id: string; name: string }[];
  contas: { id: string; name: string }[];
  adquirentes: MaquininhaDaForma[];
}) {
  const nomeDaLoja = (id: string) => lojas.find((l) => l.id === id)?.name ?? "Loja";
  const textoDasLojas = (f: FormaView) =>
    f.all_establishments ? "Todas as lojas" : f.establishment_ids.map(nomeDaLoja).join(", ") || "Nenhuma loja";

  return (
    <section id="formas-de-pagamento" className="scroll-mt-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-texto">Formas de pagamento</h2>
        <FormaPagamentoForm lojas={lojas} contas={contas} adquirentes={adquirentes} />
      </div>

      {formas.length === 0 ? (
        <EmptyState titulo="Nenhuma forma de pagamento">
          Cadastre as formas que o Vender oferece no cartão e nos links de pagamento.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-borda rounded-lg border border-borda bg-superficie">
          {formas.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-texto">{f.name}</span>
                  {f.archived_at ? (
                    <Badge variant="gray">Arquivada</Badge>
                  ) : (
                    <Badge variant={f.enabled ? "green" : "gray"}>{f.enabled ? "Ligada" : "Desligada"}</Badge>
                  )}
                </div>
                <p className="text-sm text-texto-secundario">
                  {[
                    TIPO_DA_FORMA_ROTULO[f.kind] ?? f.kind,
                    f.bank_account_name ?? "sem conta",
                    `${f.days} ${f.days === 1 ? "dia" : "dias"}`,
                    textoDasLojas(f),
                  ].join(" · ")}
                </p>
                {!f.archived_at && !f.enabled && !f.bank_account_id && (
                  <p className="text-sm text-texto-secundario">Escolha a conta de destino para ligar.</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {!f.archived_at && <FormaPagamentoForm forma={f} lojas={lojas} contas={contas} adquirentes={adquirentes} />}
                <FormaArquivarBotao id={f.id} arquivada={!!f.archived_at} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
