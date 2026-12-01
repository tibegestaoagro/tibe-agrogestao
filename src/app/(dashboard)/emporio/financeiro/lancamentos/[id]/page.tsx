import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { dataBr } from "@/lib/emporio/datas";
import { decToNum } from "@/lib/serialize";
import { reaisBr } from "@/lib/numero-br";
import { Badge } from "@/components/ui/badge";
import { CabecalhoDaTela } from "../../../_components/cabecalho-da-tela";
import { ReclassificarForm } from "../../../_components/reclassificar-form";
import { ExcecaoForm, LimparExcecaoBotao } from "../../../_components/excecao-form";

const STATUS: Record<string, { rotulo: string; variant: "gray" | "amber" | "green" | "red" }> = {
  pending: { rotulo: "Pendente", variant: "amber" },
  paid: { rotulo: "Pago", variant: "green" },
  cancelled: { rotulo: "Cancelado", variant: "gray" },
};
const COMPORTAMENTO = { fixo: "Fixo", variavel: "Variável" } as const;
const NATUREZA = { operacional: "Operacional", financeira: "Financeira" } as const;
const simNao = (v: boolean | null) => (v === null ? "Do subcentro" : v ? "Sim" : "Não");

/** Só caminho interno do Empório vale como volta: nada de endereço de fora nem `//`. */
function voltarSeguro(v: string | undefined): string | null {
  if (!v || !v.startsWith("/emporio/") || v.startsWith("//") || v.includes("\\")) return null;
  return v;
}

/**
 * Um lançamento do Empório com o subcentro dele. Quem cuida do dinheiro reclassifica e abre
 * a exceção de classificação (despesa); os demais papéis leem. `?voltar=` leva de volta ao
 * lugar de onde a pessoa veio (a tela do subcentro, por exemplo).
 */
export default async function LancamentoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ voltar?: string }>;
}) {
  const user = await requireFeaturePage("emporio");
  const { id } = await params;
  const { voltar: voltarDaUrl } = await searchParams;
  const db = await getTenantDb();
  const papel = await papelDoEmporio(db, user);
  if (!veAPagina(papel, "/emporio/financeiro/pagar")) redirect("/emporio");

  const e = await db.financialEntry.findFirst({ where: { id, emporio_cost_center_id: { not: null } } });
  if (!e || !e.emporio_cost_center_id) notFound();
  // Quem só vê as próprias lojas não abre o lançamento de outra.
  if (papel.lojas && (!e.establishment_id || !papel.lojas.has(e.establishment_id))) notFound();

  const [centro, loja, autor] = await Promise.all([
    db.emporioCostCenter.findFirst({
      where: { id: e.emporio_cost_center_id },
      select: { id: true, code: true, name: true, type: true },
    }),
    e.establishment_id
      ? db.establishment.findFirst({ where: { id: e.establishment_id }, select: { name: true } })
      : Promise.resolve(null),
    e.emporio_override_by_user_id
      ? db.user.findFirst({ where: { id: e.emporio_override_by_user_id }, select: { name: true } })
      : Promise.resolve(null),
  ]);
  if (!centro) notFound();

  const voltar = voltarSeguro(voltarDaUrl);
  const despesa = e.entry_type === "expense";
  const nome = e.category ?? (despesa ? "Despesa" : "Receita");
  const podeEscrever = pode(papel, "dinheiro");
  const temExcecao =
    e.emporio_override_at !== null &&
    (e.emporio_override_behavior !== null ||
      e.emporio_override_nature !== null ||
      e.emporio_override_recurring !== null ||
      e.emporio_override_cash !== null);
  const status = STATUS[e.status] ?? { rotulo: e.status, variant: "gray" as const };

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={nome}
        caminho={
          voltar
            ? [{ rotulo: voltar.startsWith("/emporio/centros-de-custo") ? "Centro de custo" : "Voltar", href: voltar }]
            : [{ rotulo: "Centros de custo", href: "/emporio/centros-de-custo" }]
        }
        acoes={
          podeEscrever && (
            <div className="flex flex-wrap gap-2">
              <ReclassificarForm
                entryId={e.id}
                nome={nome}
                centroAtualId={centro.id}
                tipo={despesa ? "despesa" : "receita"}
              />
            </div>
          )
        }
      >
        {despesa ? "Despesa" : "Receita"}, {centro.code} {centro.name}
      </CabecalhoDaTela>

      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-texto-secundario">Valor</dt>
          <dd className="font-medium text-texto">{reaisBr(decToNum(e.amount) ?? 0)}</dd>
        </div>
        <div>
          <dt className="text-sm text-texto-secundario">Situação</dt>
          <dd>
            <Badge variant={status.variant}>{status.rotulo}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-sm text-texto-secundario">Vencimento</dt>
          <dd className="text-texto">{e.due_date ? dataBr(e.due_date.toISOString()) : "Sem vencimento"}</dd>
        </div>
        <div>
          <dt className="text-sm text-texto-secundario">Pago em</dt>
          <dd className="text-texto">{e.paid_at ? dataBr(e.paid_at.toISOString()) : "Ainda não"}</dd>
        </div>
        <div>
          <dt className="text-sm text-texto-secundario">Loja</dt>
          <dd className="text-texto">{loja?.name ?? "Sem loja"}</dd>
        </div>
        {e.notes && (
          <div className="sm:col-span-2">
            <dt className="text-sm text-texto-secundario">Observação</dt>
            <dd className="whitespace-pre-line break-words text-texto">{e.notes}</dd>
          </div>
        )}
      </dl>

      {despesa && (
        <section className="space-y-3" aria-labelledby="titulo-excecao">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="titulo-excecao" className="text-lg font-semibold text-texto">
              Exceção de classificação
            </h2>
            {podeEscrever && (
              <div className="flex flex-wrap gap-2">
                <ExcecaoForm
                  entryId={e.id}
                  atual={
                    temExcecao
                      ? {
                          behavior: e.emporio_override_behavior,
                          nature: e.emporio_override_nature,
                          recurring: e.emporio_override_recurring,
                          cash: e.emporio_override_cash,
                          reason: e.emporio_override_reason,
                        }
                      : null
                  }
                />
                {temExcecao && <LimparExcecaoBotao entryId={e.id} />}
              </div>
            )}
          </div>
          {temExcecao ? (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-texto-secundario">Comportamento</dt>
                <dd className="text-texto">
                  {e.emporio_override_behavior ? COMPORTAMENTO[e.emporio_override_behavior] : "Do subcentro"}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-texto-secundario">Natureza</dt>
                <dd className="text-texto">
                  {e.emporio_override_nature ? NATUREZA[e.emporio_override_nature] : "Do subcentro"}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-texto-secundario">Recorrente</dt>
                <dd className="text-texto">{simNao(e.emporio_override_recurring)}</dd>
              </div>
              <div>
                <dt className="text-sm text-texto-secundario">Com desembolso</dt>
                <dd className="text-texto">{simNao(e.emporio_override_cash)}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-sm text-texto-secundario">Motivo</dt>
                <dd className="break-words text-texto">{e.emporio_override_reason}</dd>
              </div>
              <div className="sm:col-span-2 text-sm text-texto-secundario">
                Por {autor?.name ?? "usuário removido"}
                {e.emporio_override_at ? `, em ${dataBr(e.emporio_override_at.toISOString())}` : ""}.
              </div>
            </dl>
          ) : (
            <p className="text-sm text-texto-secundario">Sem exceção: vale a classificação do subcentro.</p>
          )}
        </section>
      )}
    </div>
  );
}
