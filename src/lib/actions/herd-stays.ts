import type {
  HerdChargeType,
  HerdMovementType,
  HerdOwner,
  HerdSituation,
  HerdStayType,
} from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { createLinkedEntry, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { recordMovementInTx, type HerdPositionKey } from "@/lib/actions/herd-ledger";
import { isValidCategory } from "@/lib/herd/categories";
import { decToNum } from "@/lib/serialize";
import {
  donoDaEstadia,
  permiteEncerramento,
  situacaoDaEstadia,
  tipoDeEnvio,
} from "@/lib/herd/stay-rules";
import { ok, fail, type ActionResult } from "@/lib/actions/types";

/**
 * As estadias temporárias do rebanho (Módulo 30, fase 2). Ver
 * `2026-08-27-modulo-30-fase-2-design.md` (no histórico do git).
 *
 * A estadia guarda a IDENTIDADE e os atributos do episódio; a quantidade
 * continua sendo a soma das movimentações que apontam para ela (invariante 2),
 * e "aberta" é `saldo > 0`, nunca um campo.
 *
 * Nada de cálculo de cobrança: `charge_type` é informação do acordo, e o valor
 * lançado é o que o produtor digitou. O documento do cliente não define a
 * fórmula, e fórmula inventada gera dinheiro errado em silêncio.
 */

export type OpenStayInput = {
  type: HerdStayType;
  property_id: string;
  category_id: string;
  quantity: number;
  /** Pasto de origem (ou de destino, quando o animal é de terceiro). */
  pasture_id?: string | null;
  counterparty_name?: string | null;
  location_name?: string | null;
  city?: string | null;
  started_at?: Date | null;
  expected_end_at?: Date | null;
  charge_type?: HerdChargeType | null;
  charge_value?: number | null;
  /** Vencimento da conta gerada. Sem ele, vale o retorno previsto, e depois hoje. */
  due_date?: Date | null;
  reason?: string | null;
  notes?: string | null;
  recorded_by_user_id?: string | null;
  /**
   * Fase 3 (confinamento, `2026-08-31-confinamento-fase-3-do-modulo-30.md` (no histórico do git)).
   * Aponta para o `ConfinementSite` cadastrado. Opcional: os outros quatro
   * tipos de estadia não têm site cadastrado, e continuam sem ele.
   */
  confinement_site_id?: string | null;
};

export type HerdStayRecord = {
  id: string;
  type: HerdStayType;
  property_id: string;
  counterparty_name: string | null;
  started_at: Date;
  quantity: number;
  financial_entry_id: string | null;
  confinement_site_id: string | null;
};

/**
 * Despesa para quem cobra do produtor, receita para quem paga a ele.
 *
 * O documento é explícito nos dois sentidos: pasto de terceiros e boitel
 * "geram despesa ou conta a pagar"; animais de terceiros na fazenda "geram
 * receita ou conta a receber". Desaparecimento não gera nada: não há acordo
 * nem contraparte.
 */
const COBRANCA: Partial<
  Record<
    HerdStayType,
    { entry_type: "expense" | "income"; category: string; related_module: "rebanho" | "confinamento" }
  >
> = {
  pasto_terceiro: { entry_type: "expense", category: "Arrendamento de pasto", related_module: "rebanho" },
  /**
   * Boitel É confinamento em instalação de terceiro (§15 do documento do
   * cliente, `docs/area-funcional-confinamento/Área Funcional Confinamento.docx` (no histórico do git)):
   * a cobrança dele é custo da área Confinamento, não do Rebanho. Mudado em
   * 31/08; vale só para lançamento NOVO, de propósito: as contas de boitel já
   * gravadas em produção antes desta data continuam em "rebanho", e essa
   * divisão histórica é conhecida e deliberada, não um esquecimento.
   */
  boitel: { entry_type: "expense", category: "Boitel", related_module: "confinamento" },
  evento: { entry_type: "expense", category: "Leilão e feira", related_module: "rebanho" },
  terceiro_na_fazenda: { entry_type: "income", category: "Aluguel de pasto", related_module: "rebanho" },
  /**
   * Confinamento próprio (fase 3 do Módulo 30). `related_module` PRÓPRIO, e
   * não "rebanho" reaproveitado, como o comentário do enum no schema explica:
   * o custo do lote confinado (§13, §24 da spec) precisa ser somável separado
   * do resto do rebanho.
   */
  confinamento: { entry_type: "expense", category: "Confinamento", related_module: "confinamento" },
};

export async function openStay(
  db: TenantPrismaClient,
  input: OpenStayInput,
): Promise<ActionResult<HerdStayRecord>> {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    return fail(
      "VALIDATION_ERROR",
      "A quantidade deve ser um número inteiro maior que zero.",
      422,
      "quantity",
    );
  }
  if (!isValidCategory(input.category_id)) {
    return fail("INVALID_CATEGORY", "Categoria inválida.", 422, "category_id");
  }
  if (input.charge_value != null && input.charge_value <= 0) {
    return fail(
      "VALIDATION_ERROR",
      "O valor combinado precisa ser maior que zero.",
      422,
      "charge_value",
    );
  }

  return runSerializableTenantTransaction(db, (tx) => abrirEstadiaNaTransacao(db, tx, input)).catch(
    (erro: unknown) => {
      if (erro instanceof EstadiaRecusada) {
        return fail(erro.code, erro.message, 422, erro.field);
      }
      throw erro;
    },
  );
}

/**
 * O corpo de `openStay`, para quem já está numa transação: tirar cabeças de um
 * lote e pô-las noutro confinamento (dívida 2.8) precisa ser uma escrita só.
 * Recusa lançando `EstadiaRecusada`; as validações de entrada ficam com
 * `openStay`.
 */
async function abrirEstadiaNaTransacao(
  db: TenantPrismaClient,
  tx: TenantTransactionClient,
  input: OpenStayInput,
): Promise<ActionResult<HerdStayRecord>> {
  const situacao = situacaoDaEstadia(input.type);
  const dono = donoDaEstadia(input.type);
  const started_at = input.started_at ?? new Date();
  const stay = await tx.herdStay.create({
    data: scoped({
      type: input.type,
      property_id: input.property_id,
      counterparty_name: input.counterparty_name ?? null,
      location_name: input.location_name ?? null,
      city: input.city ?? null,
      started_at,
      expected_end_at: input.expected_end_at ?? null,
      charge_type: input.charge_type ?? null,
      charge_value: input.charge_value ?? null,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
      recorded_by_user_id: input.recorded_by_user_id ?? null,
      confinement_site_id: input.confinement_site_id ?? null,
    }),
  });

  // A posição de onde as cabeças saem, e a de onde elas passam a estar.
  // Animal de terceiro é ENTRADA: não sai de lugar nenhum, porque não estava
  // aqui. Nos outros, ele sai de `presente`/`proprio`, que é onde estava.
  const daFazenda: HerdPositionKey = {
    category_id: input.category_id,
    property_id: input.property_id,
    pasture_id: input.pasture_id ?? null,
    situation: "presente",
    owner: "proprio",
  };
  const naEstadia: HerdPositionKey = {
    category_id: input.category_id,
    property_id: input.property_id,
    // Quem está em pasto de terceiro, boitel ou evento não ocupa pasto NOSSO,
    // e quem desapareceu saiu da quantidade disponível do pasto. O animal de
    // terceiro é o único que fica num pasto daqui.
    pasture_id: input.type === "terceiro_na_fazenda" ? input.pasture_id ?? null : null,
    situation: situacao,
    owner: dono,
  };

  const ehEntrada = input.type === "terceiro_na_fazenda";
  const movimento = await recordMovementInTx(db, tx, {
    movement_type: tipoDeEnvio(input.type),
    quantity: input.quantity,
    from: ehEntrada ? null : daFazenda,
    to: naEstadia,
    reason: input.reason ?? null,
    notes: input.notes ?? null,
    occurred_at: started_at,
    recorded_by_user_id: input.recorded_by_user_id ?? null,
    stay_id: stay.id,
  });

  // A recusa do movimento (saldo insuficiente, propriedade inexistente) tem
  // que derrubar a estadia junto: estadia sem movimento é saldo mentindo.
  // Devolver o erro AQUI não desfaz a transação sozinho, então o `throw` é
  // deliberado, e o `catch` de fora traduz de volta.
  if (!movimento.ok) throw new EstadiaRecusada(movimento.code, movimento.message, movimento.field);

  const cobranca = COBRANCA[input.type];
  let financial_entry_id: string | null = null;
  if (cobranca && input.charge_value != null) {
    const entry = await createLinkedEntry(tx, {
      entry_type: cobranca.entry_type,
      category: cobranca.category,
      amount: input.charge_value,
      related_module: cobranca.related_module,
      related_id: stay.id,
      occurred_at: started_at,
      status: "pending",
      due_date: input.due_date ?? input.expected_end_at ?? started_at,
      property_id: input.property_id,
    });
    financial_entry_id = entry.id;
  }

  return ok({
    id: stay.id,
    type: stay.type,
    property_id: stay.property_id,
    counterparty_name: stay.counterparty_name,
    started_at: stay.started_at,
    quantity: input.quantity,
    financial_entry_id,
    confinement_site_id: stay.confinement_site_id,
  });
}

export type DestinoDeEncerramento = {
  movement_type: HerdMovementType;
  quantity: number;
  /** Só para venda: gera a receita dos vendidos. */
  value?: number | null;
  /**
   * Só para `retorno_estadia`: o pasto em que as cabeças voltam a ficar.
   *
   * É por destino, e não por chamada, porque um encerramento pode mandar parte
   * para um pasto e parte para venda. Ausente grava nulo, que era o único
   * comportamento possível até 31/08.
   */
  pasture_id?: string | null;
  /**
   * Só para `retorno_estadia`: a fazenda para onde as cabeças voltam (§17,
   * "transferência para outra fazenda"). Ausente, vale a fazenda da abertura,
   * que era o único destino possível até 14/09/2026.
   */
  property_id?: string | null;
  /** Só para `ajuste` ("outro destino"): para onde foram. Obrigatório. */
  reason?: string | null;
  /** Só para `venda`: o comprador (§19), por id ou pelo nome dito. */
  contact_id?: string | null;
  contact_name?: string | null;
  pago?: boolean;
  due_date?: Date | null;
  /**
   * Só para `retorno_estadia`: as cabeças seguem para OUTRO confinamento, e um
   * lote novo abre lá na mesma transação. A contagem de dias recomeça.
   */
  confinement_site_id?: string | null;
  /** Só para `retorno_estadia`: as cabeças seguem para leilão ou feira (remessa do Módulo 31). */
  evento?: { event_name: string; event_type?: string | null; organizer_name?: string | null } | null;
};

export type CloseStayInput = {
  destinos: DestinoDeEncerramento[];
  occurred_at?: Date | null;
  recorded_by_user_id?: string | null;
};

/**
 * O saldo ABERTO de uma estadia: o que entrou nela menos o que já saiu.
 *
 * Derivado das movimentações que apontam para ela, nunca gravado. É o mesmo
 * princípio do saldo do rebanho, aplicado ao episódio: assim não existe um
 * campo que possa divergir da realidade.
 */
export function saldoAberto(
  movimentos: {
    quantity: number;
    from_situation: HerdSituation | null;
    from_owner: HerdOwner | null;
    to_situation: HerdSituation | null;
    to_owner: HerdOwner | null;
  }[],
  situacao: HerdSituation,
  dono: HerdOwner,
): number {
  return movimentos.reduce((total, m) => {
    const entra = m.to_situation === situacao && m.to_owner === dono;
    const sai = m.from_situation === situacao && m.from_owner === dono;
    return total + (entra ? m.quantity : 0) - (sai ? m.quantity : 0);
  }, 0);
}

/**
 * A estadia já teve encerramento? Qualquer movimento que TIRE cabeças dela
 * conta: venda, retorno, morte.
 *
 * Mora aqui, e não dentro de `cancelStay`, porque a missão 3 do Módulo 31
 * precisa da mesma decisão ao cancelar a negociação que criou a remessa. Em
 * dois lugares, uma das cópias envelhece, e a que envelhecesse deixaria
 * desfazer um negócio cujas cabeças já foram vendidas.
 */
export function estadiaJaEncerrada(
  movimentos: { from_situation: HerdSituation | null; from_owner: HerdOwner | null }[],
  situacao: HerdSituation,
  dono: HerdOwner,
): boolean {
  return movimentos.some((m) => m.from_situation === situacao && m.from_owner === dono);
}

/**
 * Encerra uma estadia, total ou parcialmente.
 *
 * Dois documentos do cliente se contradiziam aqui: o das estadias (fase 2)
 * pede que "a soma dessas destinações deverá corresponder à quantidade
 * enviada" (só fecharia exigindo o total); o do Confinamento §20 dá o
 * exemplo oposto ("lote de 40, saem 15 para venda, 25 permanecem no lote").
 * Decisão do usuário em 31/08: o do Confinamento vence. Informar menos que o
 * saldo aberto é aceito, e a estadia segue aberta com o restante; informar mais
 * continua recusado. É o que evita que vender 15 de 40 obrigue fechar o lote e
 * reabrir outro com 25, zerando a contagem de dias do §8 para cabeças que nunca
 * saíram do curral.
 *
 * ⚠️ Vale para os tipos que passam por AQUI, e a remessa de evento não passa.
 * Ela é encerrada por `closeEventConsignment` (`event-consignments.ts`), que
 * tem a própria cópia da regra e **continua exigindo soma exata**, de
 * propósito: lá o encerramento fecha o envelope comercial da negociação, e não
 * só a posição no rebanho. A versão anterior deste comentário dizia "para todos
 * os tipos de estadia" e estava larga demais; corrigido no mesmo dia, depois
 * que um julgamento independente apontou a divergência.
 */
export async function closeStay(
  db: TenantPrismaClient,
  stayId: string,
  input: CloseStayInput,
): Promise<ActionResult<{ id: string; encerrada: boolean; saldo_aberto: number }>> {
  const destinos = input.destinos.filter((d) => d.quantity > 0);
  if (destinos.length === 0) {
    return fail("VALIDATION_ERROR", "Informe ao menos um destino.", 422, "quantity");
  }
  if (destinos.some((d) => !Number.isInteger(d.quantity) || d.quantity <= 0)) {
    return fail("VALIDATION_ERROR", "Cada destino precisa de uma quantidade inteira.", 422, "quantity");
  }

  const stay = await db.herdStay.findFirst({ where: { id: stayId } });
  if (!stay) return fail("NOT_FOUND", "Estadia não encontrada.", 404);
  if (stay.canceled_at) {
    return fail("ESTADIA_CANCELADA", "Esta estadia foi cancelada e não pode ser encerrada.", 422);
  }

  const situacao = situacaoDaEstadia(stay.type);
  const dono = donoDaEstadia(stay.type);

  for (const destino of destinos) {
    if (!permiteEncerramento(stay.type, destino.movement_type)) {
      return fail(
        "ENCERRAMENTO_NAO_PERMITIDO",
        `Este tipo de estadia não permite ${destino.movement_type}.`,
        422,
        "movement_type",
      );
    }
  }

  for (const destino of destinos) {
    if (destino.movement_type === "ajuste" && !destino.reason?.trim()) {
      return fail("VALIDATION_ERROR", "Diga para onde os animais foram.", 422, "reason");
    }
    // Recusa em vez de ignorar: "mandei para o leilão" gravado como volta ao
    // pasto seria o produtor achando que anotou uma coisa e tendo anotado outra.
    if (
      destino.movement_type !== "retorno_estadia" &&
      (destino.property_id || destino.confinement_site_id || destino.evento)
    ) {
      return fail("VALIDATION_ERROR", "Fazenda, confinamento e leilão de destino só valem para quem sai vivo do lote.", 422, "movement_type");
    }
    if (destino.confinement_site_id && destino.evento) {
      return fail("VALIDATION_ERROR", "Escolha um destino só para este grupo de animais.", 422, "movement_type");
    }
    if (destino.evento && !destino.evento.event_name?.trim()) {
      return fail("VALIDATION_ERROR", "Informe o nome do leilão ou da feira.", 422, "event_name");
    }
  }

  const occurred_at = input.occurred_at ?? new Date();
  // Import dinâmico: `negotiations.ts` e `event-consignments.ts` já importam
  // este arquivo, e o import estático fecharia o ciclo.
  const { venderDaEstadiaNaTransacao, AbortarNegociacao } = await import("@/lib/actions/negotiations");
  const { abrirRemessaNaTransacao } = await import("@/lib/actions/event-consignments");

  return runSerializableTenantTransaction(db, async (tx) => {
    const movimentos = await tx.herdMovement.findMany({
      where: { stay_id: stayId, canceled_at: null },
      select: {
        quantity: true,
        from_situation: true,
        from_owner: true,
        to_situation: true,
        to_owner: true,
        to_category_id: true,
        to_property_id: true,
      },
    });

    const aberto = saldoAberto(movimentos, situacao, dono);
    const informado = destinos.reduce((s, d) => s + d.quantity, 0);
    if (informado > aberto) {
      throw new EstadiaRecusada(
        "DESTINOS_NAO_BATEM",
        `A soma dos destinos (${informado}) não pode ser maior que o que está na estadia (${aberto}).`,
        "quantity",
      );
    }

    // A categoria e a fazenda vêm do DESTINO do movimento de abertura, que é o
    // único lado sempre preenchido (a entrada de terceiro não tem origem).
    // Encerrar não é hora de escolher categoria de novo: deixar escolher
    // abriria caminho para as cabeças voltarem numa categoria diferente da que
    // saiu, e o saldo fecharia mentindo.
    const abertura = movimentos.find((m) => m.to_situation === situacao && m.to_owner === dono);
    if (!abertura?.to_category_id || !abertura.to_property_id) {
      throw new EstadiaRecusada("ESTADIA_SEM_ABERTURA", "Esta estadia não tem movimentação de abertura.", undefined);
    }
    const category_id = abertura.to_category_id;
    const property_id = abertura.to_property_id;

    const naEstadia: HerdPositionKey = {
      category_id,
      property_id,
      pasture_id: null,
      situation: situacao,
      owner: dono,
    };
    for (const destino of destinos) {
      /**
       * O pasto de volta é POR DESTINO, e por isso esta posição é montada
       * dentro do laço.
       *
       * Até 31/08 ela ficava fora, com `pasture_id: null` fixo, e o §18 do
       * documento do Confinamento pede o contrário: "serão vinculados ao pasto
       * informado". O produtor tirava 10 bois "para o Pasto da Sede", a tela e
       * o agente confirmavam citando o pasto, e as cabeças voltavam sem pasto
       * nenhum: ele tinha que transferir depois para onde já havia dito que
       * tinha colocado. Decisão do usuário em 31/08, e vale para os seis tipos
       * de estadia, porque este é o mesmo caminho de código para todos.
       *
       * Venda e morte ignoram o pasto por construção, não por checagem: elas
       * não entram em `volta`, então `to` vai nulo e o campo não é lido. E o
       * pasto de outra propriedade já é recusado por `validatePosition`
       * (`herd-ledger.ts`), por onde toda posição de destino passa: uma segunda
       * validação aqui seria a mesma regra em dois lugares, divergindo na
       * primeira vez que uma delas mudasse.
       */
      /*
       * Outro confinamento (dívida 2.8): as cabeças voltam à fazenda DELE e
       * entram num lote novo lá, na mesma transação. Passar por `presente` é o
       * que mantém cada lote com o próprio saldo e o próprio custo; o instante
       * é o mesmo, então nenhum relatório as vê fora do confinamento.
       */
      const siteDestino = destino.confinement_site_id
        ? await tx.confinementSite.findFirst({ where: { id: destino.confinement_site_id } })
        : null;
      if (destino.confinement_site_id) {
        if (!siteDestino || siteDestino.archived_at) {
          throw new EstadiaRecusada("INVALID_CONFINEMENT_SITE", "Confinamento de destino inválido.", "confinement_site_id");
        }
        if (siteDestino.id === stay.confinement_site_id) {
          throw new EstadiaRecusada(
            "MESMO_CONFINAMENTO",
            "Os animais já estão neste confinamento. Escolha outro.",
            "confinement_site_id",
          );
        }
      }
      const seguem = siteDestino !== null || destino.evento != null;

      const naFazenda: HerdPositionKey = {
        category_id,
        // §17, "transferência para outra fazenda". `validatePosition` recusa a
        // fazenda inexistente e o pasto de outra fazenda.
        property_id: siteDestino?.property_id ?? destino.property_id ?? property_id,
        // Quem só passa pela fazenda a caminho de outro lugar não ocupa pasto.
        pasture_id: seguem ? null : (destino.pasture_id ?? null),
        situation: "presente",
        owner: dono === "terceiro" ? "terceiro" : "proprio",
      };

      if (destino.movement_type === "venda") {
        // §19: a venda é registrada em Negociações, com comprador e receita.
        try {
          await venderDaEstadiaNaTransacao(db, tx, {
            from: naEstadia,
            quantity: destino.quantity,
            stay_id: stayId,
            amount: destino.value ?? null,
            contact_id: destino.contact_id ?? null,
            contact_name: destino.contact_name ?? null,
            pago: destino.pago ?? false,
            due_date: destino.due_date ?? null,
            occurred_at,
            recorded_by_user_id: input.recorded_by_user_id ?? null,
          });
        } catch (erro) {
          if (erro instanceof AbortarNegociacao) {
            throw new EstadiaRecusada(erro.falha.code, erro.falha.message, erro.falha.field);
          }
          throw erro;
        }
        continue;
      }

      const volta = destino.movement_type === "retorno_estadia";
      const movimento = await recordMovementInTx(db, tx, {
        movement_type: destino.movement_type,
        quantity: destino.quantity,
        from: naEstadia,
        to: volta ? naFazenda : null,
        value: destino.value ?? null,
        reason: destino.movement_type === "ajuste" ? destino.reason!.trim() : null,
        occurred_at,
        recorded_by_user_id: input.recorded_by_user_id ?? null,
        stay_id: stayId,
      });
      if (!movimento.ok) {
        throw new EstadiaRecusada(movimento.code, movimento.message, movimento.field);
      }
      if (!volta) continue;

      if (siteDestino) {
        const novo = await abrirEstadiaNaTransacao(db, tx, {
          type: siteDestino.type === "boitel" ? "boitel" : "confinamento",
          property_id: naFazenda.property_id,
          category_id,
          quantity: destino.quantity,
          pasture_id: null,
          counterparty_name: siteDestino.type === "boitel" ? siteDestino.counterparty_name : null,
          location_name: siteDestino.name,
          city: siteDestino.city,
          started_at: occurred_at,
          recorded_by_user_id: input.recorded_by_user_id ?? null,
          confinement_site_id: siteDestino.id,
        });
        if (!novo.ok) throw new EstadiaRecusada(novo.code, novo.message, novo.field);
      } else if (destino.evento) {
        try {
          await abrirRemessaNaTransacao(db, tx, {
            property_id: naFazenda.property_id,
            category_id,
            quantity: destino.quantity,
            pasture_id: null,
            event_name: destino.evento.event_name.trim(),
            event_type: destino.evento.event_type ?? null,
            organizer_name: destino.evento.organizer_name ?? null,
            occurred_at,
            recorded_by_user_id: input.recorded_by_user_id ?? null,
          });
        } catch (erro) {
          if (erro instanceof AbortarNegociacao) {
            throw new EstadiaRecusada(erro.falha.code, erro.falha.message, erro.falha.field);
          }
          throw erro;
        }
      }
    }

    const restante = aberto - informado;
    return ok({ id: stayId, encerrada: restante === 0, saldo_aberto: restante });
  }).catch((erro: unknown) => {
    if (erro instanceof EstadiaRecusada) {
      return fail(erro.code, erro.message, 422, erro.field);
    }
    throw erro;
  });
}

export type HerdStayListItem = {
  id: string;
  type: HerdStayType;
  property_id: string;
  counterparty_name: string | null;
  location_name: string | null;
  /** De qual negociação a estadia nasceu. Só a remessa de evento tem. */
  negotiation_id: string | null;
  started_at: Date;
  expected_end_at: Date | null;
  charge_type: HerdChargeType | null;
  charge_value: number | null;
  /** O que ainda está na estadia. Derivado, nunca gravado. */
  saldo_aberto: number;
  /** Aberta é `saldo_aberto > 0`. Não existe campo dizendo isso. */
  aberta: boolean;
  canceled_at: Date | null;
};

/**
 * Lista as estadias com o saldo aberto de cada uma.
 *
 * O saldo sai das movimentações, numa consulta só para todas as estadias: uma
 * por estadia viraria N+1 na tela que mais importa desta frente.
 */
export async function listStays(
  db: TenantPrismaClient,
  filtro: { property_id?: string; type?: HerdStayType; apenas_abertas?: boolean } = {},
): Promise<ActionResult<HerdStayListItem[]>> {
  const stays = await db.herdStay.findMany({
    where: {
      ...(filtro.property_id ? { property_id: filtro.property_id } : {}),
      ...(filtro.type ? { type: filtro.type } : {}),
    },
    orderBy: { started_at: "desc" },
  });
  if (stays.length === 0) return ok([]);

  const movimentos = await db.herdMovement.findMany({
    where: { stay_id: { in: stays.map((s) => s.id) }, canceled_at: null },
    select: {
      stay_id: true,
      quantity: true,
      from_situation: true,
      from_owner: true,
      to_situation: true,
      to_owner: true,
    },
  });

  const porEstadia = new Map<string, typeof movimentos>();
  for (const m of movimentos) {
    if (!m.stay_id) continue;
    const lista = porEstadia.get(m.stay_id) ?? [];
    lista.push(m);
    porEstadia.set(m.stay_id, lista);
  }

  const itens = stays.map((stay) => {
    const aberto = saldoAberto(
      porEstadia.get(stay.id) ?? [],
      situacaoDaEstadia(stay.type),
      donoDaEstadia(stay.type),
    );
    return {
      id: stay.id,
      type: stay.type,
      property_id: stay.property_id,
      counterparty_name: stay.counterparty_name,
      location_name: stay.location_name,
      negotiation_id: stay.negotiation_id,
      started_at: stay.started_at,
      expected_end_at: stay.expected_end_at,
      charge_type: stay.charge_type,
      charge_value: decToNum(stay.charge_value),
      saldo_aberto: aberto,
      aberta: aberto > 0 && stay.canceled_at === null,
      canceled_at: stay.canceled_at,
    };
  });

  return ok(filtro.apenas_abertas ? itens.filter((i) => i.aberta) : itens);
}

/**
 * Cancela a estadia inteira: as cabeças voltam para onde estavam e o dinheiro
 * pendente para de contar.
 *
 * Cancelar NÃO apaga, aqui como no resto do projeto: a estadia e as
 * movimentações continuam no histórico, marcadas, e param de contar no saldo.
 *
 * Recusa estadia que já teve encerramento, e isso é deliberado: desfazer um
 * encerramento parcial exigiria decidir o que fazer com o que já foi vendido,
 * e essa decisão é do produtor, não nossa. O caminho é cancelar a movimentação
 * de encerramento primeiro.
 */
export async function cancelStay(
  db: TenantPrismaClient,
  stayId: string,
  input: { reason?: string | null; canceled_by_user_id?: string | null } = {},
): Promise<ActionResult<{ id: string }>> {
  const stay = await db.herdStay.findFirst({ where: { id: stayId } });
  if (!stay) return fail("NOT_FOUND", "Estadia não encontrada.", 404);
  if (stay.canceled_at) return fail("ESTADIA_JA_CANCELADA", "Esta estadia já foi cancelada.", 422);

  const situacao = situacaoDaEstadia(stay.type);
  const dono = donoDaEstadia(stay.type);

  return runSerializableTenantTransaction(db, async (tx) => {
    const movimentos = await tx.herdMovement.findMany({
      where: { stay_id: stayId, canceled_at: null },
    });

    if (estadiaJaEncerrada(movimentos, situacao, dono)) {
      throw new EstadiaRecusada(
        "ESTADIA_JA_ENCERRADA",
        "Esta estadia já tem encerramento registrado. Cancele a movimentação de encerramento antes.",
      );
    }

    const agora = new Date();
    await tx.herdMovement.updateMany({
      where: { stay_id: stayId, canceled_at: null },
      data: { canceled_at: agora, canceled_reason: input.reason ?? "Estadia cancelada" },
    });

    // O dinheiro segue o mesmo tratamento do `cancelMovement`: pendente é
    // apagado, porque nunca virou dinheiro; pago ganha estorno datado de hoje,
    // porque o dinheiro saiu de verdade e o fluxo de caixa precisa ver a volta.
    //
    // A busca é por `related_id` SOZINHO, sem citar módulo nenhum. Até 31/08
    // ela filtrava por `related_module: "rebanho"` fixo, e a conta do
    // confinamento (que nasce em "confinamento") nunca era encontrada: ficava
    // `pending` para sempre depois do cancelamento, pesando na DRE e gerando
    // alerta de vencimento.
    //
    // Derivar o módulo do `COBRANCA` do tipo da estadia NÃO resolve, e foi
    // tentado: o mapa muda com o tempo (boitel saiu de "rebanho" hoje), e a
    // conta gravada ontem guarda o valor de ontem. Toda vez que o mapa mudar,
    // o cancelamento perderia as contas antigas daquele tipo.
    //
    // `related_id` é o id da estadia, um cuid, e a única coisa que nasce com
    // ele é a cobrança da própria estadia. Não há o que filtrar a mais.
    const contas = await tx.financialEntry.findMany({
      where: { related_id: stayId },
    });
    for (const conta of contas) {
      // ⚠️ Pendente não quer dizer intocada desde a fase 35.1: conta
      // PARCIALMENTE paga também é `pending`, e apagá-la levaria junto os
      // pagamentos dela por cascata, sumindo com o registro de dinheiro que
      // já saiu. Quem tem pagamento vai para o estorno, abaixo.
      const jaPago = Number(
        (
          await tx.financialPayment.aggregate({
            where: { entry_id: conta.id },
            _sum: { amount: true },
          })
        )._sum.amount ?? 0,
      );
      if (conta.status === "pending" && jaPago === 0) {
        await tx.financialEntry.delete({ where: { id: conta.id } });
      } else {
        await createLinkedEntry(tx, {
          entry_type: conta.entry_type === "income" ? "expense" : "income",
          category: "Estorno de estadia do rebanho",
          amount: decToNum(conta.amount) ?? 0,
          related_module: conta.related_module,
          related_id: stayId,
          occurred_at: agora,
          property_id: stay.property_id,
        });
      }
    }

    await tx.herdStay.update({
      where: { id: stayId },
      data: {
        canceled_at: agora,
        canceled_reason: input.reason ?? null,
        canceled_by_user_id: input.canceled_by_user_id ?? null,
      },
    });

    return ok({ id: stayId });
  }).catch((erro: unknown) => {
    if (erro instanceof EstadiaRecusada) {
      return fail(erro.code, erro.message, 422, erro.field);
    }
    throw erro;
  });
}

/**
 * Recusa de negócio de dentro da transação.
 *
 * Existe porque devolver `fail()` de dentro do `$transaction` CONFIRMA a
 * transação: é a armadilha que a seção 6 da spec do Módulo 31 documenta, e que
 * aqui deixaria a estadia gravada sem a movimentação dela.
 */
class EstadiaRecusada extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "EstadiaRecusada";
  }
}
