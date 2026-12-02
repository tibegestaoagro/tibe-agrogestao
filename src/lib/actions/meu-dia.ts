import type { TenantPrismaClient } from "@/lib/prisma";
import { decToNum } from "@/lib/serialize";
import { diasAte, inicioDoDiaEmSaoPaulo } from "@/lib/dia-calendario";
import { listStays } from "@/lib/actions/herd-stays";
import { getPositions } from "@/lib/actions/herd-ledger";
import { summarizePositions } from "@/lib/herd/summary";
import { reaisBr } from "@/lib/numero-br";
import { SO_DA_FAZENDA } from "@/lib/financial-area";
import { ROTULO_ESTOQUE, ROTULO_LEITE, ROTULO_REBANHO } from "@/lib/rotulos-de-movimento";

/**
 * Módulo 38, Meu Dia: as três seções (§30 a §32), lidas AO VIVO.
 *
 * Decisão 21: consulta no request, como o `/dashboard` já fazia. O §61 é
 * explícito que o Meu Dia "não deverá criar bases paralelas": uma conta a
 * pagar continua sendo do Financeiro, e esta função só a apresenta.
 * Materializar daria a cada módulo um segundo lugar para escrever, e no dia em
 * que os dois divergirem a tela MENTE, que é o pior defeito possível numa
 * tela cuja única promessa é mostrar a verdade do dia.
 *
 * ⚠️ **As fontes são só as que já guardam data no banco** (decisão 38.1):
 * financeiro, tarefas, vacinas, serviços agendados, estadias com saída
 * prevista, e o alerta de estoque baixo. Retirada de negociação, coleta de
 * leite e troca de óleo ficam fora porque não têm campo de data, e criá-los
 * para encher uma tela seria a cauda balançando o cachorro.
 */

export type OrigemDoItem =
  | "tarefa"
  | "pagar"
  | "receber"
  | "vacina"
  | "servico"
  | "estadia"
  | "estoque"
  | "emporio_pagar"
  | "emporio_fiado"
  | "emporio_turno"
  | "emporio_entrega"
  | "emporio_equipe";

export type ItemDoDia = {
  /** `origem:id`, estável entre renderizações. */
  chave: string;
  origem: OrigemDoItem;
  titulo: string;
  /** Data de calendário; nula só em tarefa sem data e em alerta de estoque. */
  data: Date | null;
  /** "HH:MM", só tarefa tem. É o que sobe o item na ordem do §50. */
  horario: string | null;
  /** Saldo AINDA devido, e não o valor original, para conta parcialmente paga. */
  valor: number | null;
  urgente: boolean;
  /** Negativo quando passou, zero hoje, positivo quando vem. Nulo sem data. */
  dias: number | null;
  fazenda: string | null;
  href: string;
  /** Presente só em tarefa: é o que a tela usa para concluir e adiar. */
  task_id?: string;
};

export type MeuDia = {
  atencao: ItemDoDia[];
  hoje: ItemDoDia[];
  proximos: ItemDoDia[];
  semData: ItemDoDia[];
};

/** §32: "amanhã" e "próximos 7 dias". Mais que isso é calendário, e o §33 o tira do centro. */
export const JANELA_DE_PROXIMOS_DIAS = 7;

/**
 * Lê as seis fontes e devolve os itens CRUS, ainda sem seção.
 *
 * Separada de `classificar` para a suíte poder provar a regra das seções com
 * itens montados à mão, sem banco.
 *
 * ⚠️ **Item sem fazenda aparece em TODAS as fazendas.** É o oposto do que a
 * tela do Financeiro faz desde a 35.1, que esconde o lançamento sem fazenda e
 * conta quantos ficaram de fora. Aqui esconder seria pior: o Meu Dia é a tela
 * que diz "você não esqueceu nada", e uma conta que some porque ninguém
 * preencheu a fazenda é justamente a conta esquecida.
 */
export async function lerItensDoDia(
  db: TenantPrismaClient,
  opts: { property_id?: string | null; agora?: Date } = {},
): Promise<ItemDoDia[]> {
  const agora = opts.agora ?? new Date();
  const limite = new Date(agora.getTime() + (JANELA_DE_PROXIMOS_DIAS + 1) * 86_400_000);
  const porFazenda = opts.property_id
    ? { OR: [{ property_id: opts.property_id }, { property_id: null }] }
    : {};

  const [tarefas, contas, vacinas, servicos, estadias, alertasDeEstoque] = await Promise.all([
    db.task.findMany({
      where: { status: "pending", ...porFazenda },
      include: { property: { select: { name: true } }, worker: { select: { name: true } } },
    }),
    /*
     * Tudo o que está pendente até o fim da janela, sem piso: o vencido de
     * três meses atrás é exatamente o que "Atenção" existe para mostrar.
     */
    db.financialEntry.findMany({
      // Módulo 39 (Q108, Q113): conta do Empório não é da fazenda; quem a vê lê `itensDoEmporioNoDia`.
      where: { status: "pending", due_date: { lte: limite }, ...SO_DA_FAZENDA, ...porFazenda },
      include: {
        property: { select: { name: true } },
        contact: { select: { name: true } },
        payments: { select: { amount: true } },
      },
    }),
    /*
     * Com piso em HOJE, ao contrário das contas: a spec põe vacina em "Hoje" e
     * "Próximos dias", nunca em "Atenção". Medido no banco de dev em 14/09:
     * sem o piso, 83 vacinas entravam como atrasadas, uma delas de 220 dias, e
     * a seção inteira virava ruído (§45).
     */
    db.animalVaccination.findMany({
      where: {
        next_due_at: { gte: inicioDoDiaEmSaoPaulo(agora), lte: limite },
        ...(opts.property_id ? { batch: { property_id: opts.property_id } } : {}),
      },
      include: {
        vaccine: { select: { name: true } },
        batch: { select: { ear_tag: true, property: { select: { name: true } } } },
      },
    }),
    db.serviceJob.findMany({
      where: {
        status: "agendado",
        occurred_at: { gte: inicioDoDiaEmSaoPaulo(agora), lte: limite },
        ...(opts.property_id ? { property_id: opts.property_id } : {}),
      },
      include: { property: { select: { name: true } } },
    }),
    listStays(db, { apenas_abertas: true, ...(opts.property_id ? { property_id: opts.property_id } : {}) }),
    /*
     * §15: o alerta, e não uma segunda varredura do saldo. Decisão 27 do
     * Módulo 36: dois lugares decidindo o que é estoque baixo divergem.
     */
    db.alert.findMany({
      where: { alert_type: "low_stock", status: "pending" },
      select: { id: true, message: true },
    }),
  ]);

  const itens: ItemDoDia[] = [];

  for (const t of tarefas) {
    itens.push({
      chave: `tarefa:${t.id}`,
      origem: "tarefa",
      titulo: t.worker?.name || t.assignee ? `${t.worker?.name ?? t.assignee}: ${t.title}` : t.title,
      data: t.due_date,
      horario: t.due_date ? t.due_time : null,
      valor: null,
      urgente: t.priority === "urgente",
      dias: t.due_date ? diasAte(t.due_date, agora) : null,
      fazenda: t.property?.name ?? null,
      href: "/meu-dia",
      task_id: t.id,
    });
  }

  for (const c of contas) {
    if (!c.due_date) continue;
    const valor = decToNum(c.amount) ?? 0;
    const pago = c.payments.reduce((soma, p) => soma + (decToNum(p.amount) ?? 0), 0);
    const saldo = Math.max(0, Math.round((valor - pago) * 100) / 100);
    const receber = c.entry_type === "income";
    /*
     * Com contato, a frase é a do §4: "Pagar João", "Receber de Pedro". SEM
     * contato, a categoria não pode ocupar o lugar da pessoa: a primeira
     * versão escrevia "Pagar Outros" e "Receber de Serviço - Transporte de
     * carga", lidos na tela em 14/09. Aí a conta se apresenta pelo que é.
     */
    const titulo = c.contact?.name
      ? receber
        ? `Receber de ${c.contact.name}`
        : `Pagar ${c.contact.name}`
      : `${receber ? "A receber" : "Conta a pagar"}: ${c.category ?? "sem categoria"}`;
    itens.push({
      chave: `${receber ? "receber" : "pagar"}:${c.id}`,
      origem: receber ? "receber" : "pagar",
      titulo,
      data: c.due_date,
      horario: null,
      valor: saldo,
      urgente: false,
      dias: diasAte(c.due_date, agora),
      fazenda: c.property?.name ?? null,
      href: "/financeiro",
    });
  }

  /*
   * ⚠️ **Cada aplicação guarda a SUA próxima dose, e a reaplicação não apaga a
   * antiga.** Aplicada em 01/09 com próxima em 20/09, e reaplicada em 10/09
   * com próxima em março: a linha de 01/09 continua dizendo 20/09, e sem este
   * filtro o Meu Dia mandaria vacinar um animal que já foi vacinado.
   *
   * A mais recente é buscada entre TODAS as aplicações do par, e não só entre
   * as da janela: a reaplicação costuma ter a próxima dose FORA dela.
   * Medido em 14/09 no banco de dev: 12 das 83 vacinas vencidas já tinham sido
   * reaplicadas.
   */
  const ultimaAplicacao = new Map<string, number>();
  if (vacinas.length > 0) {
    const maximos = await db.animalVaccination.groupBy({
      by: ["batch_id", "vaccine_id"],
      where: {
        batch_id: { in: [...new Set(vacinas.map((v) => v.batch_id))] },
        vaccine_id: { in: [...new Set(vacinas.map((v) => v.vaccine_id))] },
      },
      _max: { applied_at: true },
    });
    for (const m of maximos) {
      if (m._max.applied_at) ultimaAplicacao.set(`${m.batch_id}:${m.vaccine_id}`, m._max.applied_at.getTime());
    }
  }

  for (const v of vacinas) {
    if (!v.next_due_at) continue;
    const ultima = ultimaAplicacao.get(`${v.batch_id}:${v.vaccine_id}`);
    if (ultima !== undefined && v.applied_at.getTime() < ultima) continue;
    itens.push({
      chave: `vacina:${v.id}`,
      origem: "vacina",
      titulo: `Vacinar ${v.batch?.ear_tag ? `o brinco ${v.batch.ear_tag}` : "o lote"}: ${v.vaccine?.name ?? "vacina"}`,
      data: v.next_due_at,
      horario: null,
      valor: null,
      urgente: false,
      dias: diasAte(v.next_due_at, agora),
      fazenda: v.batch?.property?.name ?? null,
      href: "/rebanho",
    });
  }

  for (const s of servicos) {
    itens.push({
      chave: `servico:${s.id}`,
      origem: "servico",
      titulo: s.description,
      data: s.occurred_at,
      horario: null,
      valor: null,
      urgente: false,
      dias: diasAte(s.occurred_at, agora),
      fazenda: s.property?.name ?? null,
      href: "/servicos",
    });
  }

  if (estadias.ok) {
    for (const e of estadias.data) {
      /* Como a vacina e o serviço: saída prevista é compromisso, e a que já
         passou sem encerramento é assunto da tela do Confinamento, onde o lote
         pode ser encerrado. Aqui ela só viraria mais uma linha de Atenção. */
      if (!e.expected_end_at || diasAte(e.expected_end_at, agora) < 0) continue;
      itens.push({
        chave: `estadia:${e.id}`,
        origem: "estadia",
        titulo: `Saída prevista: ${e.location_name ?? e.counterparty_name ?? "lote"} (${e.saldo_aberto} cabeças)`,
        data: e.expected_end_at,
        horario: null,
        valor: null,
        urgente: false,
        dias: diasAte(e.expected_end_at, agora),
        fazenda: null,
        href: "/confinamento",
      });
    }
  }

  for (const a of alertasDeEstoque) {
    itens.push({
      chave: `estoque:${a.id}`,
      origem: "estoque",
      titulo: a.message,
      data: null,
      horario: null,
      valor: null,
      urgente: true,
      dias: null,
      fazenda: null,
      href: "/estoque",
    });
  }

  return itens;
}

/**
 * Distribui os itens nas seções. Função PURA, e é ela que decide o que é
 * "Atenção".
 *
 * ⚠️ **"Atenção" recebe só o que JÁ passou, e não o que vence hoje** (§31: "o
 * TIBÉ deverá evitar usar Atenção para situações normais"). Conta que vence
 * hoje é compromisso de hoje; conta que venceu ontem é problema. Misturar as
 * duas faz o produtor ignorar a seção inteira na segunda semana.
 *
 * O alerta de estoque baixo não tem data e vai para "Atenção" por natureza: o
 * §31 lista "estoque crítico" entre os exemplos.
 */
export type RegistroDoDia = {
  chave: string;
  quando: Date;
  texto: string;
  href: string;
};

/**
 * "O que aconteceu hoje?" (§53), lido das movimentações que as áreas JÁ
 * registraram.
 *
 * Decisão 26: união por data, sem tabela de log. Uma tabela traria a pergunta
 * sem boa resposta: o que acontece com a linha quando a movimentação de origem
 * é cancelada. Aqui a resposta é automática, porque a linha cancelada
 * simplesmente não é lida.
 *
 * ⚠️ **A janela é o dia de SÃO PAULO em instantes, e não o dia UTC.** Estas
 * datas são instantes de verdade (a hora em que o produtor registrou), ao
 * contrário do `due_date` da tarefa, que é data de calendário. O Brasil não
 * tem horário de verão desde 2019, e o fuso fica fixo em três horas.
 *
 * Tarefa concluída entra pelo `completed_at` desde 14/09/2026. Antes era o
 * `updated_at`, e editar o título de uma concluída a punha no histórico de hoje.
 */
export async function historicoDoDia(
  db: TenantPrismaClient,
  opts: { dia?: Date; property_id?: string | null } = {},
): Promise<RegistroDoDia[]> {
  const TRES_HORAS = 3 * 3_600_000;
  const inicio = new Date(inicioDoDiaEmSaoPaulo(opts.dia ?? new Date()).getTime() + TRES_HORAS);
  const fim = new Date(inicio.getTime() + 86_400_000);
  const periodo = { gte: inicio, lt: fim };
  const fazenda = opts.property_id ?? null;

  const [rebanho, estoque, pagamentos, leite, servicos, tarefas] = await Promise.all([
    db.herdMovement.findMany({
      where: {
        canceled_at: null,
        occurred_at: periodo,
        ...(fazenda ? { OR: [{ from_property_id: fazenda }, { to_property_id: fazenda }] } : {}),
      },
      select: { id: true, movement_type: true, quantity: true, occurred_at: true },
    }),
    db.stockMovement.findMany({
      // Sem fazenda, só estoque de fazenda: o do Meu Empório (property_id nulo) não entra.
      where: { canceled_at: null, occurred_at: periodo, property_id: fazenda ?? { not: null } },
      select: {
        id: true,
        movement_type: true,
        quantity: true,
        occurred_at: true,
        product: { select: { name: true, unit: true } },
      },
    }),
    db.financialPayment.findMany({
      where: {
        paid_at: periodo,
        /* F5 (Q108): o pagamento do Empório não é história da fazenda. */
        entry: { ...SO_DA_FAZENDA, ...(fazenda ? { OR: [{ property_id: fazenda }, { property_id: null }] } : {}) },
      },
      select: {
        id: true,
        amount: true,
        paid_at: true,
        entry: { select: { entry_type: true, category: true, contact: { select: { name: true } } } },
      },
    }),
    db.milkMovement.findMany({
      where: { canceled_at: null, occurred_at: periodo },
      select: { id: true, movement_type: true, liters: true, occurred_at: true },
    }),
    db.serviceJobLog.findMany({
      where: {
        canceled_at: null,
        occurred_at: periodo,
        ...(fazenda ? { service_job: { property_id: fazenda } } : {}),
      },
      select: { id: true, occurred_at: true, service_job: { select: { description: true } } },
    }),
    db.task.findMany({
      where: {
        status: "completed",
        completed_at: periodo,
        ...(fazenda ? { OR: [{ property_id: fazenda }, { property_id: null }] } : {}),
      },
      select: { id: true, title: true, completed_at: true },
    }),
  ]);

  const registros: RegistroDoDia[] = [
    ...rebanho.map((m) => ({
      chave: `rebanho:${m.id}`,
      quando: m.occurred_at,
      texto: `${ROTULO_REBANHO[m.movement_type]}: ${m.quantity} ${m.quantity === 1 ? "animal" : "animais"}`,
      href: "/rebanho",
    })),
    ...estoque.map((m) => ({
      chave: `estoque:${m.id}`,
      quando: m.occurred_at,
      texto: `${ROTULO_ESTOQUE[m.movement_type]} ${Math.abs(decToNum(m.quantity) ?? 0).toLocaleString("pt-BR")} ${m.product.unit} de ${m.product.name}`,
      href: "/estoque",
    })),
    ...pagamentos.map((p) => {
      const receber = p.entry.entry_type === "income";
      const quem = p.entry.contact?.name ?? p.entry.category ?? "sem categoria";
      return {
        chave: `pagamento:${p.id}`,
        quando: p.paid_at,
        texto: `${receber ? "Recebido" : "Pago"}: ${reaisBr(decToNum(p.amount) ?? 0)}, ${quem}`,
        href: "/financeiro",
      };
    }),
    ...leite.map((m) => ({
      chave: `leite:${m.id}`,
      quando: m.occurred_at,
      texto: `${ROTULO_LEITE[m.movement_type]}: ${(decToNum(m.liters) ?? 0).toLocaleString("pt-BR")} litros`,
      href: "/leite",
    })),
    ...servicos.map((s) => ({
      chave: `servico:${s.id}`,
      quando: s.occurred_at,
      texto: `Serviço registrado: ${s.service_job.description}`,
      href: "/servicos",
    })),
    ...tarefas.map((t) => ({
      chave: `concluida:${t.id}`,
      quando: t.completed_at!,
      texto: `Concluída: ${t.title}`,
      href: "/meu-dia",
    })),
  ];

  /* Do mais recente para o mais antigo: "o que aconteceu" se lê de cima. */
  return registros.sort((a, b) => b.quando.getTime() - a.quando.getTime());
}

export type ResumoDaFazenda = {
  rebanhoProprio: number | null;
  aReceber: number;
  aPagar: number;
  listaDeCompra: number;
  comprasUrgentes: number;
  /** §47: só existe para quem produz leite. */
  leiteHoje: number | null;
  /** §47: só existe para quem usa confinamento. */
  confinados: number | null;
};

/**
 * O "Sua fazenda" do §46: poucos números, só os úteis.
 *
 * ⚠️ **O rebanho vem do LIVRO-RAZÃO, e não de `countActiveAnimals`.** O
 * invariante 2 diz que o saldo do rebanho nunca é gravado, e
 * `countActiveAnimals` soma `AnimalBatch.quantity`, que é campo. O `/dashboard`
 * e o resumo do WhatsApp ainda usam o campo; o Meu Dia não repete o engano.
 *
 * ⚠️ **"A receber" e "a pagar" são SALDO, com os pagamentos parciais
 * descontados** (fase 35.1). Somar o valor original diria ao produtor que ele
 * ainda deve o que já pagou pela metade.
 *
 * §47 e §60: leite e confinamento só aparecem para quem tem. O critério é
 * EXISTIR o dado, e não um perfil: `ProfileType` só conhece fazenda e
 * prestador, e um produtor de leite não se declara em lugar nenhum.
 */
export async function resumoDaFazenda(
  db: TenantPrismaClient,
  opts: { property_id?: string | null; temFazenda: boolean; agora?: Date },
): Promise<ResumoDaFazenda> {
  const agora = opts.agora ?? new Date();
  const hoje = inicioDoDiaEmSaoPaulo(agora);
  const amanha = new Date(hoje.getTime() + 86_400_000);
  const porFazenda = opts.property_id
    ? { OR: [{ property_id: opts.property_id }, { property_id: null }] }
    : {};

  const [posicoes, contas, itens, urgentes, leite, estadias, temLeite] = await Promise.all([
    opts.temFazenda
      ? getPositions(db, opts.property_id ? { property_id: opts.property_id } : {})
      : Promise.resolve(null),
    db.financialEntry.findMany({
      where: { status: "pending", ...SO_DA_FAZENDA, ...porFazenda },
      select: { entry_type: true, amount: true, payments: { select: { amount: true } } },
    }),
    db.shoppingItem.count({ where: { status: "pendente" } }),
    db.shoppingItem.count({ where: { status: "pendente", priority: "urgente" } }),
    opts.temFazenda
      ? db.milkProduction.aggregate({
          where: {
            recorded_at: { gte: hoje, lt: amanha },
            ...(opts.property_id ? { property_id: opts.property_id } : {}),
          },
          _sum: { liters: true },
        })
      : Promise.resolve(null),
    opts.temFazenda
      ? listStays(db, {
          type: "confinamento",
          apenas_abertas: true,
          ...(opts.property_id ? { property_id: opts.property_id } : {}),
        })
      : Promise.resolve(null),
    opts.temFazenda ? db.milkProduction.count({ take: 1 }) : Promise.resolve(0),
  ]);

  let aReceber = 0;
  let aPagar = 0;
  for (const c of contas) {
    const valor = decToNum(c.amount) ?? 0;
    const pago = c.payments.reduce((soma, p) => soma + (decToNum(p.amount) ?? 0), 0);
    const saldo = Math.max(0, valor - pago);
    if (c.entry_type === "income") aReceber += saldo;
    else aPagar += saldo;
  }

  const confinadas = estadias && estadias.ok ? estadias.data : [];

  return {
    rebanhoProprio: posicoes ? summarizePositions(posicoes).total : null,
    aReceber: Math.round(aReceber * 100) / 100,
    aPagar: Math.round(aPagar * 100) / 100,
    listaDeCompra: itens,
    comprasUrgentes: urgentes,
    leiteHoje: temLeite > 0 ? (decToNum(leite?._sum.liters) ?? 0) : null,
    confinados: confinadas.length > 0 ? confinadas.reduce((soma, e) => soma + e.saldo_aberto, 0) : null,
  };
}

/**
 * A ordem de importância do §50. Não é cronológica, e é a parte que o produtor
 * sente: "o Meu Dia não deverá simplesmente ordenar tudo cronologicamente".
 *
 * As seis faixas do documento, na ordem dele:
 *
 * 1. vencido ou atrasado;
 * 2. compromisso de hoje COM horário;
 * 3. pagamento e recebimento de hoje;
 * 4. tarefa urgente;
 * 5. demais tarefas de hoje;
 * 6. próximos compromissos.
 *
 * ⚠️ **O caso que discrimina é a faixa 2 contra a 4.** Tarefa urgente sem
 * horário perde para o veterinário comum das 14h, porque o documento põe
 * "compromissos de hoje com horário" antes de "tarefas urgentes". A intuição
 * diria o contrário, e é exatamente por isso que a regra mora numa função pura
 * com teste, e não numa ordenação escrita na consulta.
 *
 * Dentro da mesma faixa, desempata pela DATA e só depois pelo horário. A ordem
 * importa: horário primeiro poria "daqui a cinco dias às 8h" acima de "amanhã,
 * sem hora" em Próximos dias. Em Hoje todo item tem a mesma data, e aí o
 * horário decide sozinho; em Atenção, o mais atrasado sobe.
 */
export function faixaDeImportancia(item: ItemDoDia): number {
  if (item.origem === "estoque") return 1;
  if (item.dias !== null && item.dias < 0) return 1;
  if (item.dias === 0 && item.horario) return 2;
  if (
    item.dias === 0 &&
    (item.origem === "pagar" ||
      item.origem === "receber" ||
      item.origem === "emporio_pagar" ||
      item.origem === "emporio_fiado")
  ) {
    return 3;
  }
  if (item.urgente && (item.dias === null || item.dias <= 0)) return 4;
  if (item.dias === 0) return 5;
  return 6;
}

export function ordenarPorImportancia(itens: ItemDoDia[]): ItemDoDia[] {
  return [...itens].sort((a, b) => {
    const faixa = faixaDeImportancia(a) - faixaDeImportancia(b);
    if (faixa !== 0) return faixa;

    /* Sem data vai por último dentro da faixa: o que tem prazo espera menos. */
    const dias = (a.dias ?? Number.MAX_SAFE_INTEGER) - (b.dias ?? Number.MAX_SAFE_INTEGER);
    if (dias !== 0) return dias;

    return (a.horario ?? "99:99").localeCompare(b.horario ?? "99:99");
  });
}

export function classificar(itens: ItemDoDia[]): MeuDia {
  const dia: MeuDia = { atencao: [], hoje: [], proximos: [], semData: [] };

  for (const item of itens) {
    if (item.origem === "estoque") {
      dia.atencao.push(item);
    } else if (item.dias === null) {
      dia.semData.push(item);
    } else if (item.dias < 0) {
      dia.atencao.push(item);
    } else if (item.dias === 0) {
      dia.hoje.push(item);
    } else if (item.dias <= JANELA_DE_PROXIMOS_DIAS) {
      dia.proximos.push(item);
    }
  }

  /* Cada seção sai já na ordem do §50: a tela e o WhatsApp leem a mesma. */
  return {
    atencao: ordenarPorImportancia(dia.atencao),
    hoje: ordenarPorImportancia(dia.hoje),
    proximos: ordenarPorImportancia(dia.proximos),
    semData: ordenarPorImportancia(dia.semData),
  };
}
