import { notFound, redirect } from "next/navigation";
import { requireFeaturePage } from "@/lib/features";
import { getTenantDb } from "@/lib/tenant-context";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { veAPagina } from "@/lib/emporio/paginas";
import { dataBr, hojeEmBrasilia } from "@/lib/emporio/datas";
import { decToNum } from "@/lib/serialize";
import { reaisBr } from "@/lib/numero-br";
import { dinheiroDaBaixa, encargosDaBaixa, pagoLiquido, rotuloDoLugar, situacaoDoTitulo, temEncargosOuDesconto } from "@/lib/emporio/baixas";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EstornarBaixaForm, EstornarLiquidacaoForm } from "../../../_components/estornar-baixa-form";
import { EstornarDiretoForm } from "../../../_components/estornar-direto-form";
import { CabecalhoDaTela } from "../../../_components/cabecalho-da-tela";
import { ReclassificarForm } from "../../../_components/reclassificar-form";
import { MudarDestinatarioForm } from "../../../_components/mudar-destinatario-form";
import { ExcecaoForm, LimparExcecaoBotao } from "../../../_components/excecao-form";
import { rotuloComNumero } from "@/lib/emporio/centros";
import { lerPreviaDeEncargosAction, listarRegrasDeEncargoAction, type RegraView } from "@/lib/actions/emporio-encargos";
import { ExcecaoDeEncargoForm } from "../../../_components/excecao-de-encargo-form";

const STATUS: Record<string, { rotulo: string; variant: "gray" | "amber" | "green" | "red" }> = {
  pending: { rotulo: "Pendente", variant: "amber" },
  paid: { rotulo: "Pago", variant: "green" },
  cancelled: { rotulo: "Cancelado", variant: "gray" },
};
const COMPORTAMENTO = { fixo: "Fixo", variavel: "Variável" } as const;
const NATUREZA = { operacional: "Operacional", financeira: "Financeira", tributaria_resultado: "Tributária sobre resultado" } as const;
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

  const e = await db.financialEntry.findFirst({
    where: { id, emporio_cost_center_id: { not: null } },
    include: { emporio_supplier: { select: { name: true } }, fixed_occurrence: { select: { id: true } } },
  });
  if (!e || !e.emporio_cost_center_id) notFound();
  // Q613: a receita mostra o recebimento do cliente, que o Fiscal não vê.
  if (e.entry_type !== "expense" && !pode(papel, "ve_caixa_e_fiado")) redirect("/emporio");
  // Quem só vê as próprias lojas não abre o lançamento de outra.
  if (papel.lojas && (!e.establishment_id || !papel.lojas.has(e.establishment_id))) notFound();

  const [centro, loja, autor] = await Promise.all([
    db.emporioCostCenter.findFirst({
      where: { id: e.emporio_cost_center_id },
      select: { id: true, code: true, code_label: true, name: true, type: true },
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
  // Mesma permissão do "Informar transportadora" (`conta`). Compra, frete e Vendeu, Pagou têm o destinatário vindo de
  // outro lugar e o servidor os recusa: só a conta avulsa (inclui o lançamento direto de saída) e a de despesa fixa.
  const destinatario = e.emporio_supplier?.name ?? e.emporio_other_name ?? null;
  const podeMudarDestinatario = despesa && pode(papel, "conta") && e.status !== "cancelled" && (e.emporio_manual || e.fixed_occurrence !== null);
  const temExcecao =
    e.emporio_override_at !== null &&
    (e.emporio_override_behavior !== null ||
      e.emporio_override_nature !== null ||
      e.emporio_override_recurring !== null ||
      e.emporio_override_cash !== null);
  const status = STATUS[e.status] ?? { rotulo: e.status, variant: "gray" as const };

  // As baixas e os estornos do lançamento, do mais antigo ao mais novo (a negativa fica ao lado da original).
  const baixas = await db.financialPayment.findMany({
    where: { entry_id: e.id },
    orderBy: [{ paid_at: "asc" }, { created_at: "asc" }],
    include: { reversals: { select: { amount: true } }, passed_checks: { select: { id: true } } },
  });
  const valorDoLancamento = decToNum(e.amount) ?? 0;
  const pago = pagoLiquido(baixas);
  const situacao = situacaoDoTitulo(valorDoLancamento, pago);
  const nomeDe = { select: { name: true } } as const;
  const movimentos = baixas.length
    ? await db.cashMovement.findMany({
        where: { financial_payment_id: { in: baixas.map((b) => b.id) } },
        select: { financial_payment_id: true, origin: true, establishment: nomeDe, manager_establishment: nomeDe, bank_account: nomeDe },
      })
    : [];
  // Só a baixa que mexeu em caixa (pagamento de despesa ou de compra, recebimento de fiado) se estorna por aqui.
  const comDinheiro = new Set(
    movimentos
      .filter((m) => ["pagamento_despesa", "pagamento_compra", "recebimento_fiado"].includes(m.origin))
      .map((m) => m.financial_payment_id),
  );
  // De onde o dinheiro saiu, ou para onde voltou (Q586.9): a mesma frase da aba Pagas.
  const lugarDaBaixa = new Map(movimentos.map((m) => [m.financial_payment_id, rotuloDoLugar(m)]));
  const hoje = hojeEmBrasilia();
  // Juros e multa: a exceção deste título, só para dono e financeiro e só se o título aceita encargo (C95). A prévia diz
  // isso em `elegivel`, qualquer que seja a regra da empresa (a do título vale mesmo com ela desligada, C94). Título que já tem exceção gravada mostra a seção de qualquer jeito,
  // para a pessoa poder desfazê-la. O servidor recusa o resto (CHARGE_RULE_ENTRY_NOT_ELIGIBLE).
  let excecaoDeEncargo: RegraView | null = null;
  let mostrarEncargo = false;
  if (pode(papel, "encargos") && e.status === "pending") {
    const [regrasRes, previaRes] = await Promise.all([
      listarRegrasDeEncargoAction(db, user),
      lerPreviaDeEncargosAction(db, user, { entry_ids: [e.id], date: hoje }),
    ]);
    excecaoDeEncargo = regrasRes.ok ? (regrasRes.data.rules.find((r) => r.entry_id === e.id) ?? null) : null;
    mostrarEncargo = regrasRes.ok && (excecaoDeEncargo !== null || (previaRes.ok && previaRes.data.charges[0]?.elegivel === true));
  }
  // C18: o lançamento direto se estorna inteiro, pelo painel próprio; a baixa dele não tem o Estornar comum.
  const baixaViva = baixas.find((b) => b.reverses_payment_id === null && b.reversed_at === null);
  const podeEstornarDireto = podeEscrever && e.emporio_direct && e.status !== "cancelled" && !!baixaViva;
  const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
  // A liquidação pode reunir contas de outros lançamentos: conta as baixas dela inteira, não só as daqui.
  const idsDeLiquidacao = [...new Set(baixas.flatMap((b) => (b.settlement_id && !b.reverses_payment_id ? [b.settlement_id] : [])))];
  const vivasPorLiquidacao = new Map(
    idsDeLiquidacao.length
      ? (
          await db.financialPayment.groupBy({
            by: ["settlement_id"],
            where: { settlement_id: { in: idsDeLiquidacao }, reverses_payment_id: null },
            _count: { _all: true },
          })
        ).flatMap((g) => (g.settlement_id ? [[g.settlement_id, g._count._all] as const] : []))
      : [],
  );
  const porId = new Map(baixas.map((b) => [b.id, b]));
  // Baixa paga com cheque no fiado carrega `emporio_check_id` (R1) e não moveu dinheiro: a coluna Dinheiro diz "Cheque"
  // em vez de mostrar o valor do cheque como se fosse caixa. A baixa da despesa paga com cheque repassado se reconhece
  // pelo elo inverso `EmporioCheck.passed_payment_id` (`passed_checks`); o estorno dela herda o rótulo da baixa estornada.
  const baixaComCheque = (b: { emporio_check_id: string | null; passed_checks: { id: string }[] } | undefined) =>
    b !== undefined && (b.emporio_check_id !== null || b.passed_checks.length > 0);
  const comCheque = (b: { id: string; emporio_check_id: string | null; reverses_payment_id: string | null; passed_checks: { id: string }[] }) =>
    baixaComCheque(b) || (b.reverses_payment_id !== null && baixaComCheque(porId.get(b.reverses_payment_id)));

  return (
    <div className="space-y-6">
      <CabecalhoDaTela
        titulo={nome}
        caminho={
          voltar
            ? [{ rotulo: voltar.startsWith("/emporio/centros-de-custo") ? "Centro de custo" : "Voltar", href: voltar }]
            : veAPagina(papel, "/emporio/centros-de-custo")
              ? [{ rotulo: "Centros de custo", href: "/emporio/centros-de-custo" }]
              : [{ rotulo: "A pagar", href: "/emporio/financeiro/pagar" }]
        }
        acoes={
          (podeEscrever || podeMudarDestinatario) && (
            <div className="flex flex-wrap gap-2">
              {podeMudarDestinatario && <MudarDestinatarioForm entryId={e.id} nome={nome} atual={destinatario} />}
              {podeEscrever && podeEstornarDireto && <EstornarDiretoForm id={e.id} descricao={nome} valor={valorDoLancamento} />}
              {podeEscrever && (
                <ReclassificarForm
                  entryId={e.id}
                  nome={nome}
                  centroAtualId={centro.id}
                  tipo={despesa ? "despesa" : "receita"}
                />
              )}
            </div>
          )
        }
      >
        {despesa ? "Despesa" : "Receita"}, {rotuloComNumero(centro)}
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
            {e.emporio_direct && (
              <Badge variant="blue" className="ml-2">
                Lançamento direto
              </Badge>
            )}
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
        {despesa && (
          <div>
            <dt className="text-sm text-texto-secundario">Destinatário</dt>
            <dd className="break-words text-texto">{destinatario ?? "Sem destinatário"}</dd>
          </div>
        )}
        {e.notes && (
          <div className="sm:col-span-2">
            <dt className="text-sm text-texto-secundario">Observação</dt>
            <dd className="whitespace-pre-line break-words text-texto">{e.notes}</dd>
          </div>
        )}
      </dl>

      {mostrarEncargo && <ExcecaoDeEncargoForm alvo={{ entry_id: e.id }} regra={excecaoDeEncargo} quem={`este título (${nome})`} />}

      {baixas.length > 0 && (
        <section className="space-y-3" aria-labelledby="titulo-baixas">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="titulo-baixas" className="text-lg font-semibold text-texto">
              Baixas
            </h2>
            <Badge variant={situacao === "liquidada" ? "green" : situacao === "parcial" ? "amber" : "gray"}>
              {situacao === "liquidada" ? "Liquidada" : situacao === "parcial" ? "Parcial" : "Aberta"}
            </Badge>
            <span className="text-sm text-texto-secundario">
              Pago {reaisBr(pago)} de {reaisBr(valorDoLancamento)}
            </span>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Baixa</TableHead>
                <TableHead>Conta abatida</TableHead>
                <TableHead>Desconto e encargos</TableHead>
                <TableHead>Dinheiro</TableHead>
                {podeEscrever && <TableHead>Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {baixas.map((b) => {
                const valor = decToNum(b.amount) ?? 0;
                const ehEstorno = b.reverses_payment_id !== null;
                const jaVoltou = b.reversals.reduce((s, r) => s - centavos(decToNum(r.amount) ?? 0), 0);
                const restante = (centavos(valor) - jaVoltou) / 100;
                const quantas = b.settlement_id ? (vivasPorLiquidacao.get(b.settlement_id) ?? 0) : 0;
                const ajuste = encargosDaBaixa(b);
                // O estorno de uma baixa com encargos grava os mesmos com o sinal trocado: o que importa é haver algum.
                const comAjuste = temEncargosOuDesconto(b) || Math.abs(ajuste.interest + ajuste.fine + ajuste.other_charges + ajuste.discount) > 0;
                const encargos = ajuste.interest + ajuste.fine + ajuste.other_charges;
                // C18: o lançamento direto não se estorna pela baixa (a ação recusa): o painel dele fica no cabeçalho.
                const podeEstornar = podeEscrever && !e.emporio_direct && !ehEstorno && comDinheiro.has(b.id) && restante > 0;
                return (
                  <TableRow key={b.id}>
                    <TableCell>{dataBr(b.paid_at.toISOString())}</TableCell>
                    <TableCell>
                      {ehEstorno ? (
                        <>
                          <Badge variant="red">Estorno</Badge>
                          {b.reverses_payment_id && porId.get(b.reverses_payment_id) && (
                            <span className="ml-2 text-xs text-texto-secundario">
                              da baixa de {dataBr((porId.get(b.reverses_payment_id) as { paid_at: Date }).paid_at.toISOString())}
                            </span>
                          )}
                          {b.reversal_reason && (
                            <span className="block text-xs font-normal text-texto-secundario">Motivo: {b.reversal_reason}</span>
                          )}
                        </>
                      ) : (
                        <>
                          Baixa
                          {b.reversed_at && (
                            <Badge variant="gray" className="ml-2">
                              Estornada
                            </Badge>
                          )}
                        </>
                      )}
                    </TableCell>
                    <TableCell className={ehEstorno ? "text-perigo-tinta" : undefined}>{reaisBr(valor)}</TableCell>
                    <TableCell className="text-sm">
                      {comAjuste ? (
                        <>
                          {encargos !== 0 && (
                            <span className="block whitespace-nowrap">
                              Encargos {reaisBr(encargos)}
                              <span className="block text-xs text-texto-secundario">
                                {[
                                  ajuste.interest !== 0 && `juros ${reaisBr(ajuste.interest)}`,
                                  ajuste.fine !== 0 && `multa ${reaisBr(ajuste.fine)}`,
                                  ajuste.other_charges !== 0 && `outros ${reaisBr(ajuste.other_charges)}`,
                                ]
                                  .filter(Boolean)
                                  .join(", ")}
                              </span>
                            </span>
                          )}
                          {ajuste.discount !== 0 && <span className="block whitespace-nowrap">Desconto {reaisBr(ajuste.discount)}</span>}
                        </>
                      ) : (
                        "-"
                      )}
                    </TableCell>
                    <TableCell className={ehEstorno ? "whitespace-nowrap text-perigo-tinta" : "whitespace-nowrap"}>
                      {comCheque(b) ? "Cheque" : reaisBr(dinheiroDaBaixa(b))}
                      {lugarDaBaixa.has(b.id) && (
                        <span className="block whitespace-normal text-xs text-texto-secundario">{lugarDaBaixa.get(b.id)}</span>
                      )}
                    </TableCell>
                    {podeEscrever && (
                      <TableCell>
                        {podeEstornar ? (
                          <div className="flex flex-wrap gap-2">
                            <EstornarBaixaForm
                              paymentId={b.id}
                              descricao={`Baixa de ${reaisBr(valor)} em ${dataBr(b.paid_at.toISOString())}`}
                              restante={restante}
                              hoje={hoje}
                              podeMudarData={podeEscrever}
                              soInteira={comAjuste}
                            />
                            {b.settlement_id && quantas > 1 && (
                              <EstornarLiquidacaoForm
                                settlementId={b.settlement_id}
                                quantas={quantas}
                                hoje={hoje}
                                podeMudarData={podeEscrever}
                              />
                            )}
                          </div>
                        ) : (
                          "-"
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </section>
      )}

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
