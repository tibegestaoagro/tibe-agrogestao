import type { CashMovementOrigin } from "@/generated/prisma/enums";
import type { TenantPrismaClient } from "@/lib/prisma";
import { ok, type ActionResult } from "@/lib/actions/types";
import { decToNum } from "@/lib/serialize";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { lerEstabelecimentoAction } from "@/lib/actions/emporio-catalogo";
import { lerConfiguracoesAction } from "@/lib/actions/emporio-configuracoes";
import { lerTurnoAction } from "@/lib/actions/emporio-turno";
import { formatarCep, formatarDocumento } from "@/lib/contatos/cadastro";
import { FORMA_ROTULO } from "@/app/(dashboard)/emporio/_components/venda-rotulos";

/**
 * Meu Empório, entrega 2: o relatório do encerramento do turno (A4 e bobina),
 * que vai junto com o malote. Só compõe leituras; nada é gravado. Quem pode ler
 * é quem pode ler o turno (`lerTurnoAction`): loja fora do vínculo e turno de
 * outra conta são 404.
 *
 * Dinheiro da gaveta é sempre o movimento COM `cash_register_id`: o PIX para a
 * conta bancária também carrega o turno, mas não passou pela gaveta.
 */

export type RelatorioTurno = {
  loja: { nome: string; documento: string | null; endereco: string | null; telefone: string | null };
  caixa: string;
  operador: string;
  encerrado_por: string | null;
  aberto_em: string;
  encerrado_em: string | null;
  /** O troco contado na abertura (já com o reforço da gerência, se houve). */
  troco_inicial: number;
  /** Quanto do troco inicial veio da gerência. */
  reforco: number;
  vendas_por_forma: { forma: string; valor: number }[];
  fiado_recebido: { forma: string; valor: number }[];
  /** Documento Mestre 2b-2 (C18, aditivo): as entradas diretas do turno, fora do fiado recebido. */
  lancamentos_diretos: { forma: string; valor: number }[];
  sangrias: { em: string; valor: number; confirmada: boolean; na_hora: boolean }[];
  /** Q703: fora de `sangrias`; `em` é a hora da sangria. Os dois movimentos dela se anulam no esperado. */
  sangrias_desfeitas: { em: string; valor: number }[];
  /** Onda 4 (C181, aditivo): o dinheiro que este turno passou para a gaveta de outro caixa, com a gaveta de destino. */
  gavetas_enviadas: { em: string; valor: number; gaveta: string }[];
  /** Onda 4 (C181, aditivo): o dinheiro que este turno recebeu de outra gaveta, com a gaveta de origem. */
  gavetas_recebidas: { em: string; valor: number; gaveta: string }[];
  /** Líquido dos ajustes das contagens livres do turno (a de abertura já está no troco inicial). */
  ajustes_conferencia: number;
  devolucoes_dinheiro: number;
  cancelamentos_dinheiro: number;
  despesas_dinheiro: number;
  /** Q566 (aditivo): compras pagas da gaveta. */
  compras_dinheiro: number;
  /** Q566 (aditivo): estornos de baixa na gaveta, entrada menos saída (pode ser negativo). */
  estornos_dinheiro: number;
  /** Q566 (aditivo): entrada menos saída de tudo que mexeu na gaveta e não tem linha própria no papel. */
  outros_dinheiro: number;
  esperado: number | null;
  contado: number | null;
  diferenca: number | null;
  justificativa: string | null;
  malote: number | null;
  /** Aditivo: o gerente já confirmou o malote. Nulo sem malote. */
  malote_confirmado: boolean | null;
  troco_que_ficou: number | null;
  largura_bobina: 80 | 58;
};

/**
 * Q566: o sentido em que cada origem já tem linha no papel; o resto vai para Outros. É uma lista, e nunca a
 * diferença para o esperado, que esconderia um movimento esquecido. Venda, sangria, reforço (troco inicial),
 * malote (destino) e conferência (ajustes) saem de outros registros. A transferência é decidida passagem a passagem.
 */
const COM_LINHA: Partial<Record<CashMovementOrigin, "entrada" | "saida" | "ambas">> = {
  venda: "entrada",
  recebimento_fiado: "entrada",
  lancamento_direto: "entrada",
  devolucao: "saida",
  cancelamento_venda: "saida",
  pagamento_despesa: "saida",
  pagamento_compra: "saida",
  estorno_baixa: "ambas",
  sangria: "ambas",
  reforco: "entrada",
  malote: "saida",
  conferencia: "ambas",
};

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const vazioParaNull = (s: string | null | undefined): string | null => {
  const t = (s ?? "").trim();
  return t ? t : null;
};

export async function lerRelatorioDoTurnoAction(
  db: TenantPrismaClient,
  ator: Ator,
  sessionId: string,
): Promise<ActionResult<RelatorioTurno>> {
  const turno = await lerTurnoAction(db, ator, sessionId);
  if (!turno.ok) return turno;
  const t = turno.data;
  const loja = await lerEstabelecimentoAction(db, ator, t.establishment_id);
  if (!loja.ok) return loja;
  const cfg = await lerConfiguracoesAction(db, ator);
  if (!cfg.ok) return cfg;
  const l = loja.data;

  // Vendas do turno por forma: toda venda entra (a cancelada também; o
  // cancelamento tem linha própria, para o esperado fechar).
  const pagamentos = await db.emporioSalePayment.groupBy({
    by: ["kind", "payment_method_id"],
    where: { sale: { cash_session_id: t.id } },
    _sum: { amount: true },
  });
  // O rótulo do boleto é local: o mapa da tela (`FORMA_ROTULO`) ainda não o tem.
  const rotulos: Record<string, string> = { ...FORMA_ROTULO, boleto: "Boleto" };
  const ordem = Object.keys(rotulos);
  const formaIds = [...new Set(pagamentos.map((p) => p.payment_method_id).filter((x): x is string => !!x))];
  const nomesDasFormas = new Map(
    formaIds.length ? (await db.emporioPaymentMethod.findMany({ where: { id: { in: formaIds } }, select: { id: true, name: true } })).map((f) => [f.id, f.name]) : [],
  );
  // Com forma, a linha leva o nome dela e soma o crédito à vista com o parcelado; sem forma, o rótulo do tipo.
  const porTipo = new Map<string, number>();
  const porForma = new Map<string, number>();
  for (const p of pagamentos) {
    const cent = centavos(decToNum(p._sum.amount) ?? 0);
    const nome = p.payment_method_id ? nomesDasFormas.get(p.payment_method_id) : undefined;
    if (nome) porForma.set(nome, (porForma.get(nome) ?? 0) + cent);
    else porTipo.set(p.kind as string, (porTipo.get(p.kind as string) ?? 0) + cent);
  }
  const vendas_por_forma = [
    ...[...porTipo.entries()]
      .filter(([, cent]) => cent !== 0)
      .sort((a, b) => ordem.indexOf(a[0]) - ordem.indexOf(b[0]))
      .map(([chave, cent]) => ({ forma: chave === "troca" ? "Valor da troca (crédito, não é dinheiro)" : (rotulos[chave] ?? chave), valor: cent / 100 })),
    ...[...porForma.entries()]
      .filter(([, cent]) => cent !== 0)
      .sort((a, b) => a[0].localeCompare(b[0], "pt-BR"))
      .map(([forma, cent]) => ({ forma, valor: cent / 100 })),
  ];

  const movs = await db.cashMovement.groupBy({
    by: ["origin", "direction", "cash_register_id"],
    where: { cash_session_id: t.id },
    _sum: { amount: true },
  });
  const soma = (origin: string, direction: "entrada" | "saida", gaveta: boolean) =>
    movs
      .filter((m) => m.origin === origin && m.direction === direction && (m.cash_register_id !== null) === gaveta)
      .reduce((s, m) => s + centavos(decToNum(m._sum.amount) ?? 0), 0);
  let outrosCent = movs
    .filter((m) => m.cash_register_id !== null && m.origin !== "transferencia" && COM_LINHA[m.origin] !== "ambas" && COM_LINHA[m.origin] !== m.direction)
    .reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * centavos(decToNum(m._sum.amount) ?? 0), 0);

  // Só as contagens livres: a de abertura já entrou no troco inicial e a de
  // encerramento é gravada depois do esperado ser calculado.
  const livres = await db.cashCount.findMany({ where: { cash_session_id: t.id, kind: "livre" }, select: { id: true } });
  const ajustes = livres.length
    ? await db.cashMovement.groupBy({
        by: ["direction"],
        where: { origin: "conferencia", cash_register_id: { not: null }, cash_count_id: { in: livres.map((c) => c.id) } },
        _sum: { amount: true },
      })
    : [];
  const ajustes_conferencia =
    ajustes.reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * centavos(decToNum(m._sum.amount) ?? 0), 0) / 100;

  const fiado_recebido: { forma: string; valor: number }[] = [];
  const fiadoDinheiro = soma("recebimento_fiado", "entrada", true);
  const fiadoPix = soma("recebimento_fiado", "entrada", false);
  if (fiadoDinheiro > 0) fiado_recebido.push({ forma: FORMA_ROTULO.dinheiro, valor: fiadoDinheiro / 100 });
  if (fiadoPix > 0) fiado_recebido.push({ forma: "Em conta (fora da gaveta)", valor: fiadoPix / 100 });
  const lancamentos_diretos: { forma: string; valor: number }[] = [];
  const diretoDinheiro = soma("lancamento_direto", "entrada", true);
  const diretoConta = soma("lancamento_direto", "entrada", false);
  if (diretoDinheiro > 0) lancamentos_diretos.push({ forma: FORMA_ROTULO.dinheiro, valor: diretoDinheiro / 100 });
  if (diretoConta > 0) lancamentos_diretos.push({ forma: "Em conta (fora da gaveta)", valor: diretoConta / 100 });

  // C181: o dinheiro que passou de uma gaveta para outra neste turno, com a outra gaveta (a conta do encerramento fecha).
  const passagens = await db.cashMovement.findMany({
    where: { cash_session_id: t.id, origin: "transferencia", cash_register_id: { not: null } },
    select: { direction: true, amount: true, occurred_at: true, cash_transfer_id: true },
    orderBy: { occurred_at: "asc" },
  });
  const gavetas_enviadas: { em: string; valor: number; gaveta: string }[] = [];
  const gavetas_recebidas: { em: string; valor: number; gaveta: string }[] = [];
  if (passagens.length > 0) {
    const transferencias = await db.cashTransfer.findMany({
      // Só passagem entre gavetas (as duas pontas são gaveta) tem linha: a antiga, gaveta para gerência, vai para Outros.
      where: { id: { in: passagens.flatMap((p) => (p.cash_transfer_id ? [p.cash_transfer_id] : [])) }, from_cash_register_id: { not: null }, to_cash_register_id: { not: null } },
      select: { id: true, from_cash_register_id: true, from_establishment_id: true, to_cash_register_id: true, to_establishment_id: true },
    });
    const caixaIds = [...new Set(transferencias.flatMap((x) => [x.from_cash_register_id, x.to_cash_register_id]).filter((x): x is string => !!x))];
    const lojaIds = [...new Set(transferencias.flatMap((x) => [x.from_establishment_id, x.to_establishment_id]).filter((x): x is string => !!x))];
    const caixas = new Map((await db.cashRegister.findMany({ where: { id: { in: caixaIds } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
    const lojas = new Map((await db.establishment.findMany({ where: { id: { in: lojaIds } }, select: { id: true, name: true } })).map((e) => [e.id, e.name]));
    const nomeDaGaveta = (caixaId: string | null, lojaId: string | null) => `Caixa ${caixas.get(caixaId ?? "") ?? "?"} da ${lojas.get(lojaId ?? "") ?? "loja"}`;
    for (const p of passagens) {
      const x = transferencias.find((y) => y.id === p.cash_transfer_id);
      if (!x) {
        outrosCent += (p.direction === "entrada" ? 1 : -1) * centavos(decToNum(p.amount) ?? 0);
        continue;
      }
      const enviada = p.direction === "saida";
      const linha = {
        em: p.occurred_at.toISOString(),
        valor: decToNum(p.amount) ?? 0,
        gaveta: enviada ? nomeDaGaveta(x.to_cash_register_id, x.to_establishment_id) : nomeDaGaveta(x.from_cash_register_id, x.from_establishment_id),
      };
      (enviada ? gavetas_enviadas : gavetas_recebidas).push(linha);
    }
  }

  const sangrias = t.handovers
    .filter((h) => h.kind === "sangria" && h.status !== "undone")
    .map((h) => ({ em: h.created_at, valor: h.amount, confirmada: h.status === "confirmed", na_hora: h.auto_confirmed }));
  const sangrias_desfeitas = t.handovers.filter((h) => h.status === "undone").map((h) => ({ em: h.created_at, valor: h.amount }));
  const malote = t.handovers.find((h) => h.kind === "malote") ?? null;

  const encerrado = t.status === "closed";
  const contagem = encerrado
    ? await db.cashCount.findFirst({ where: { cash_session_id: t.id, kind: "encerramento" }, select: { difference: true, justification: true } })
    : null;
  const contado = t.closing_counted;
  const maloteValor = encerrado ? (t.malote_amount ?? 0) : null;

  return ok({
    loja: {
      nome: l.name,
      documento: vazioParaNull(formatarDocumento(l.document)),
      endereco: [l.address, l.city, l.state, vazioParaNull(formatarCep(l.zip))]
        .map((p) => (p ?? "").trim())
        .filter((p) => p.length > 0)
        .join(", ") || null,
      telefone: vazioParaNull(l.phone),
    },
    caixa: t.nome,
    operador: t.opened_by.name,
    encerrado_por: t.closed_by?.name ?? null,
    aberto_em: t.opened_at,
    encerrado_em: t.closed_at,
    troco_inicial: t.opening_counted,
    reforco: t.reinforcement,
    vendas_por_forma,
    fiado_recebido,
    lancamentos_diretos,
    sangrias,
    sangrias_desfeitas,
    gavetas_enviadas,
    gavetas_recebidas,
    ajustes_conferencia,
    devolucoes_dinheiro: soma("devolucao", "saida", true) / 100,
    cancelamentos_dinheiro: soma("cancelamento_venda", "saida", true) / 100,
    despesas_dinheiro: soma("pagamento_despesa", "saida", true) / 100,
    compras_dinheiro: soma("pagamento_compra", "saida", true) / 100,
    estornos_dinheiro: (soma("estorno_baixa", "entrada", true) - soma("estorno_baixa", "saida", true)) / 100,
    outros_dinheiro: outrosCent / 100,
    esperado: t.closing_expected,
    contado,
    diferenca: contagem ? (decToNum(contagem.difference as never) ?? 0) : null,
    justificativa: contagem?.justification ?? null,
    malote: maloteValor,
    malote_confirmado: encerrado && malote ? malote.status === "confirmed" : null,
    troco_que_ficou: contado !== null && maloteValor !== null ? Math.round((centavos(contado) - centavos(maloteValor))) / 100 : null,
    largura_bobina: cfg.data.receipt_width,
  });
}
