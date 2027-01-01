import type { EmporioMachineCostKind, EmporioMachineStage, EmporioMachineType } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { isSerializableConflict, runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { AbortarCompra, contaAPagarDoPlano, gravarCompraNaTx, planejarCompra, type CompraInput } from "@/lib/actions/emporio-compras";
import { avisarFinanceiroDeContaLancada } from "@/lib/emporio/aviso-de-conta-lancada";
import { exigir, lancaSemPagar, papelDoEmporio, recusarCaixa } from "@/lib/emporio/papel";
import { dinheiro, diferencas, registrarNoHistorico } from "@/lib/emporio/historico";
import { semEfeitoNoPeriodo } from "@/lib/emporio/fechamento";
import { diaDoInstante, hojeEmBrasilia } from "@/lib/emporio/datas";
import { formatarNumero, proximoNumero } from "@/lib/emporio/numeracao";
import { valorDaLinha } from "@/lib/emporio/custo-da-maquina";
import {
  carregarFichas,
  contasForaDoAlcance,
  gruposDoDesfazer,
  linhaDeCusto,
  resumirFicha,
  somaDasContas,
  type FichaCompleta,
} from "@/lib/emporio/maquina";
import { decToNum, isoOrNull } from "@/lib/serialize";

/**
 * Meu Empório, máquinas usadas: a ficha, as três formas de entrada e a leitura.
 * A máquina é um `EmporioProduct` de unidade única com ficha; o custo nunca é
 * gravado (é a soma das origens). Validação em TypeScript puro.
 */

export const CATEGORIA_MAQUINAS = "Máquinas usadas";

const TIPOS: Record<EmporioMachineType, string> = {
  trator: "Trator",
  colheitadeira: "Colheitadeira",
  plantadeira: "Plantadeira",
  pulverizador: "Pulverizador",
  implemento: "Implemento",
  outro: "Máquina",
};
const STAGES: readonly EmporioMachineStage[] = ["em_reforma", "disponivel"];

export type MaquinaLinhaView = {
  id: string;
  code: string;
  name: string;
  machine_type: string;
  establishment_id: string;
  establishment_name: string;
  stage: "em_reforma" | "disponivel" | "vendida";
  entry_state: "recebida" | "compra_pendente" | "aguardando_nota";
  entry_date: string | null;
  days_in_stock: number | null;
  cost_total: number;
  price: number | null;
  cost_above_price: boolean;
};

export type CustoView = {
  id: string;
  kind: EmporioMachineCostKind;
  description: string;
  occurred_at: string;
  amount: number | null;
  origin: "estoque" | "conta" | "conta_ligada";
  stock_movement_id: string | null;
  financial_entry_id: string | null;
  entry_status: string | null;
  canceled_at: string | null;
  can_undo: boolean;
  /** Quando desfazer esta linha leva outras junto (parcelas da mesma nota): quantas saem, contando ela, e a soma. */
  undo_group: { count: number; total: number } | null;
};

export type MaquinaView = MaquinaLinhaView & {
  emporio_product_id: string;
  presentation_id: string;
  brand: string;
  model: string;
  year: number | null;
  serial: string | null;
  hour_meter: number | null;
  notes: string | null;
  archived_at: string | null;
  entry: { mode: "purchase" | "owned"; purchase_id: string | null; cost: number | null } | null;
  costs: CustoView[];
  cost_acquisition: number | null;
  cost_repair: number;
  sale: { id: string; number: number; sold_at: string; price: number; cost: number; margin: number } | null;
  attachments: { id: string; file_name: string; mime_type: string; size_bytes: number; created_at: string }[];
};

export type CompraDaMaquinaInput = {
  supplier_id?: string | null;
  purchased_at: Date;
  received: boolean;
  freight?: number | null;
  item_total: number;
  payment?: CompraInput["payment"];
  confirmar_saldo_negativo?: boolean;
};

export type CriarMaquinaInput = {
  operation_key: string;
  establishment_id: string;
  machine_type: string;
  brand: string;
  model: string;
  year?: number | null;
  serial?: string | null;
  hour_meter?: number | null;
  stage?: string | null;
  notes?: string | null;
  price?: number | null;
  entry_mode: "purchase" | "awaiting_invoice" | "owned";
  /** "AAAA-MM-DD" (só em `owned`). */
  entry_date?: string | null;
  entry_cost?: number | null;
  purchase?: CompraDaMaquinaInput | null;
};

export type EditarMaquinaInput = Partial<
  Pick<
    CriarMaquinaInput,
    "machine_type" | "brand" | "model" | "year" | "serial" | "hour_meter" | "stage" | "notes" | "price" | "entry_date" | "entry_cost"
  >
>;

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

const centavos = (v: number) => Math.round(v * 100);
const dia = (d: Date) => d.toISOString().slice(0, 10);

async function precosDasFichas(db: TenantPrismaClient, fichas: FichaCompleta[]): Promise<Map<string, number | null>> {
  const precos = await db.presentationPrice.findMany({
    where: { presentation_id: { in: fichas.flatMap((f) => f.emporio_product.presentations.map((p) => p.id)) } },
    select: { establishment_id: true, presentation_id: true, price: true },
  });
  return new Map(
    fichas.map((f) => {
      const p = precos.find(
        (x) => x.establishment_id === f.establishment_id && x.presentation_id === f.emporio_product.presentations[0]?.id,
      );
      return [f.id, decToNum(p?.price)];
    }),
  );
}

function dataDaEntrada(f: FichaCompleta): string | null {
  const movimento = f.emporio_product.product.movements[0];
  if (!movimento) return null;
  return movimento.movement_type === "implantacao" && f.entry_date ? dia(f.entry_date) : diaDoInstante(movimento.occurred_at);
}

function linhaView(f: FichaCompleta, price: number | null): MaquinaLinhaView {
  const r = resumirFicha(f);
  const movimento = f.emporio_product.product.movements[0] ?? null;
  const venda = f.emporio_product.sale_items[0]?.sale ?? null;
  const entryDate = dataDaEntrada(f);
  const ate = venda ? diaDoInstante(venda.sold_at) : hojeEmBrasilia();
  const pendente = f.emporio_product.purchase_items.some((i) => !i.purchase.received_at);
  return {
    id: f.id,
    code: f.code,
    name: r.name,
    machine_type: f.machine_type,
    establishment_id: f.establishment_id,
    establishment_name: r.establishment_name,
    stage: venda ? "vendida" : f.stage,
    entry_state: movimento ? "recebida" : pendente ? "compra_pendente" : "aguardando_nota",
    entry_date: entryDate,
    days_in_stock: entryDate ? Math.max(0, Math.round((Date.parse(ate) - Date.parse(entryDate)) / 86_400_000)) : null,
    cost_total: r.custo.total,
    price,
    cost_above_price: price !== null && r.custo.total > price,
  };
}

/** `fora`: as contas que quem lê não pode desfazer nem desligar (Q627), de `contasForaDoAlcance`. */
function detalheView(
  f: FichaCompleta,
  price: number | null,
  saemJunto: Awaited<ReturnType<typeof gruposDoDesfazer>>,
  fora: Set<string>,
): MaquinaView {
  const custo = resumirFicha(f).custo;
  const movimento = f.emporio_product.product.movements[0] ?? null;
  const compra =
    f.emporio_product.purchase_items.find((i) => i.purchase_id === movimento?.purchase_id) ?? f.emporio_product.purchase_items[0] ?? null;
  const item = f.emporio_product.sale_items[0] ?? null;

  let entry: MaquinaView["entry"] = null;
  if (movimento?.movement_type === "implantacao") {
    entry = { mode: "owned", purchase_id: null, cost: custo.aquisicao };
  } else if (movimento || compra) {
    entry = { mode: "purchase", purchase_id: movimento?.purchase_id ?? compra?.purchase_id ?? null, cost: custo.aquisicao };
  }

  let sale: MaquinaView["sale"] = null;
  if (item) {
    const precoVendido = decToNum(item.total) ?? 0;
    const custoVendido = centavos((decToNum(item.unit_cost) ?? 0) * (decToNum(item.base_qty) ?? 0)) / 100;
    sale = {
      id: item.sale_id,
      number: item.sale.number,
      sold_at: item.sale.sold_at.toISOString(),
      price: precoVendido,
      cost: custoVendido,
      margin: (centavos(precoVendido) - centavos(custoVendido)) / 100,
    };
  }

  return {
    ...linhaView(f, price),
    emporio_product_id: f.emporio_product_id,
    presentation_id: f.emporio_product.presentations[0]?.id ?? "",
    brand: f.brand,
    model: f.model,
    year: f.year,
    serial: f.serial,
    hour_meter: decToNum(f.hour_meter),
    notes: f.notes,
    archived_at: isoOrNull(f.archived_at),
    entry,
    costs: f.costs.map((l) => {
      const origin = l.stock_movement_id ? "estoque" : l.linked ? "conta_ligada" : "conta";
      const grupo = saemJunto(l);
      return {
        id: l.id,
        kind: l.kind,
        description: l.description,
        occurred_at: dia(l.occurred_at),
        amount: valorDaLinha(linhaDeCusto(l)),
        origin,
        stock_movement_id: l.stock_movement_id,
        financial_entry_id: l.financial_entry_id,
        entry_status: l.financial_entry?.status ?? null,
        canceled_at: isoOrNull(l.canceled_at),
        // Conta criada pela ficha e já paga precisa do estorno no A pagar antes.
        can_undo:
          !item &&
          !l.canceled_at &&
          !(origin === "conta" && l.financial_entry?.status === "paid") &&
          !grupo.some((g) => g.financial_entry_id !== null && fora.has(g.financial_entry_id)),
        undo_group: grupo.length > 1 ? { count: grupo.length, total: somaDasContas(grupo) } : null,
      };
    }),
    cost_acquisition: custo.aquisicao,
    cost_repair: custo.reforma,
    sale,
    attachments: f.attachments.map((a) => ({
      id: a.id,
      file_name: a.file_name,
      mime_type: a.mime_type,
      size_bytes: a.size_bytes,
      created_at: a.created_at.toISOString(),
    })),
  };
}

const NAO_ACHADA = () => fail("NOT_FOUND", "Máquina não encontrada.", 404);
/** Conflito de serialização que sobrou depois das repetições: quem chamou tenta de novo. */
export const CONFLITO = () => fail("CONFLITO", "Outra operação estava em andamento. Tente de novo.", 409);
const LOJA_NAO_ACHADA = () => fail("NOT_FOUND", "Loja não encontrada.", 404, "establishment_id");

async function viewDaMaquina(db: TenantPrismaClient, ator: Ator, id: string): Promise<MaquinaView | null> {
  const [f] = await carregarFichas(db as unknown as Parameters<typeof carregarFichas>[0], { id });
  const visiveis = await lojasDoAtor(db, ator);
  if (!f || (visiveis && !visiveis.has(f.establishment_id))) return null;
  const saemJunto = await gruposDoDesfazer(db as unknown as Parameters<typeof gruposDoDesfazer>[0], f.costs);
  const fora = lancaSemPagar(await papelDoEmporio(db, ator))
    ? await contasForaDoAlcance(
        db as unknown as Parameters<typeof contasForaDoAlcance>[0],
        ator.id,
        f.costs.flatMap((c) => (c.financial_entry_id ? [c.financial_entry_id] : [])),
      )
    : new Set<string>();
  return detalheView(f, (await precosDasFichas(db, [f])).get(f.id) ?? null, saemJunto, fora);
}

export async function lerMaquinaAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<MaquinaView>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver as máquinas usadas");
  if (foraDoCaixa) return foraDoCaixa;
  const v = await viewDaMaquina(db, ator, id);
  return v ? ok(v) : NAO_ACHADA();
}

export async function listarMaquinasAction(
  db: TenantPrismaClient,
  ator: Ator,
  opts: { establishment_id?: string; stage?: string } = {},
): Promise<ActionResult<{ machines: MaquinaLinhaView[]; summary: { count: number; capital: number } }>> {
  const foraDoCaixa = await recusarCaixa(db, ator, "ver as máquinas usadas");
  if (foraDoCaixa) return foraDoCaixa;
  if (opts.stage && !["em_reforma", "disponivel", "vendida"].includes(opts.stage)) {
    return fail("VALIDATION_ERROR", "Situação inválida.", 422, "stage");
  }
  const visiveis = await lojasDoAtor(db, ator);
  if (opts.establishment_id && visiveis && !visiveis.has(opts.establishment_id)) return LOJA_NAO_ACHADA();
  const fichas = await carregarFichas(db as unknown as Parameters<typeof carregarFichas>[0], {
    archived_at: null,
    ...(opts.establishment_id
      ? { establishment_id: opts.establishment_id }
      : visiveis
        ? { establishment_id: { in: [...visiveis] } }
        : {}),
  });
  const precos = await precosDasFichas(db, fichas);
  const linhas = fichas.map((f) => linhaView(f, precos.get(f.id) ?? null));
  // O resumo é o que está no pátio: não muda com o filtro de situação.
  const noPatio = linhas.filter((m) => m.stage !== "vendida");
  return ok({
    machines: opts.stage ? linhas.filter((m) => m.stage === opts.stage) : linhas,
    summary: { count: noPatio.length, capital: noPatio.reduce((s, m) => s + centavos(m.cost_total), 0) / 100 },
  });
}

// ---------------------------------------------------------------------------
// Validação
// ---------------------------------------------------------------------------

type Dados = {
  machine_type: EmporioMachineType;
  brand: string;
  model: string;
  year: number | null;
  serial: string | null;
  hour_meter: number | null;
  stage: EmporioMachineStage;
  notes: string | null;
};

const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const recusaCampo = (field: string, message: string) => fail("VALIDATION_ERROR", message, 422, field);

// O teto é o que cabe na coluna, já contado o arredondamento do banco: passar dele estoura como P2020.
/** `Decimal(12,2)`, em centavos: preço, valor e frete da compra. O custo da entrada fica no mesmo limite. */
const MAXIMO_EM_CENTAVOS = 999_999_999_999;
/** `Decimal(12,1)`, em décimos de hora. */
const MAXIMO_DO_HORIMETRO = 999_999_999_999;
const naoCabe = (v: unknown) => typeof v === "number" && centavos(v) > MAXIMO_EM_CENTAVOS;

function validarDados(d: { [k in keyof Dados]?: unknown }): ActionResult<Dados> {
  if (typeof d.machine_type !== "string" || !Object.hasOwn(TIPOS, d.machine_type)) {
    return recusaCampo("machine_type", "Escolha o tipo da máquina.");
  }
  const brand = texto(d.brand);
  if (!brand) return recusaCampo("brand", "Informe a marca.");
  const model = texto(d.model);
  if (!model) return recusaCampo("model", "Informe o modelo.");
  const year = d.year ?? null;
  const anoMaximo = Number(hojeEmBrasilia().slice(0, 4)) + 1;
  if (year !== null && (typeof year !== "number" || !Number.isInteger(year) || year < 1900 || year > anoMaximo)) {
    return recusaCampo("year", `O ano deve ficar entre 1900 e ${anoMaximo}.`);
  }
  const horas = d.hour_meter ?? null;
  if (horas !== null && (typeof horas !== "number" || !Number.isFinite(horas) || horas < 0)) {
    return recusaCampo("hour_meter", "O horímetro não pode ser negativo.");
  }
  if (horas !== null && Math.round(horas * 10) > MAXIMO_DO_HORIMETRO) {
    return recusaCampo("hour_meter", "O horímetro é grande demais. Confira se não é o número de série.");
  }
  const stage = (d.stage ?? "em_reforma") as EmporioMachineStage;
  if (!STAGES.includes(stage)) return recusaCampo("stage", "Escolha a situação: em reforma ou disponível.");
  return ok({
    machine_type: d.machine_type as EmporioMachineType,
    brand,
    model,
    year,
    serial: texto(d.serial),
    hour_meter: horas,
    stage,
    notes: texto(d.notes),
  });
}

const nomeDaMaquina = (d: Dados, code: string) =>
  `${TIPOS[d.machine_type]} ${d.brand} ${d.model}${d.year ? ` ${d.year}` : ""} (${code})`;

function validarPreco(price: unknown): ActionResult<number | null> {
  if (price === null) return ok(null);
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0) return recusaCampo("price", "O preço não pode ser negativo.");
  if (naoCabe(price)) return recusaCampo("price", "O preço é grande demais. Confira os zeros.");
  return ok(centavos(price) / 100);
}

/** Preço é do gestor da loja; a recusa sai no campo. */
async function recusaDePreco(db: TenantPrismaClient, ator: Ator, lojaId: string) {
  const neg = await exigir(db, ator, "gestor_da_loja", "definir o preço", lojaId);
  return neg && !neg.ok ? fail(neg.code, neg.message, neg.status, "price") : null;
}

function validarEntrada(cost: unknown, date: unknown): ActionResult<{ cost: number; date: string }> {
  if (typeof cost !== "number" || !Number.isFinite(cost) || !(centavos(cost) > 0)) {
    return recusaCampo("entry_cost", "Informe quanto a máquina custou.");
  }
  if (naoCabe(cost)) return recusaCampo("entry_cost", "O custo é grande demais. Confira os zeros.");
  const d = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00.000Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || dia(d) !== date) return recusaCampo("entry_date", "Informe a data da compra.");
  if (date > hojeEmBrasilia()) return recusaCampo("entry_date", "A data da compra não pode ser futura.");
  return ok({ cost: centavos(cost) / 100, date });
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

async function categoriaDeMaquinas(tx: TenantTransactionClient): Promise<string> {
  const igual = { equals: CATEGORIA_MAQUINAS, mode: "insensitive" as const };
  const where = { name: igual };
  // Q700: a renomeada continua sendo a dela, pelo nome de origem.
  const achada =
    (await tx.productCategory.findFirst({ where: { origin_name: igual }, select: { id: true } })) ??
    (await tx.productCategory.findFirst({ where, select: { id: true } }));
  if (achada) return achada.id;
  await tx.productCategory.createMany({ data: [scoped({ name: CATEGORIA_MAQUINAS })], skipDuplicates: true });
  return (await tx.productCategory.findFirstOrThrow({ where, select: { id: true } })).id;
}

/** O próximo `MAQ-nnnnnn`, pulando código que alguém já digitou à mão num produto. */
async function proximoCodigo(tx: TenantTransactionClient): Promise<string> {
  for (;;) {
    const code = `MAQ-${formatarNumero(await proximoNumero(tx, "maquina"))}`;
    if (!(await tx.emporioProduct.findFirst({ where: { internal_code: code }, select: { id: true } }))) return code;
  }
}

function entradaPropria(productId: string, lojaId: string, cost: number, atorId: string) {
  return scoped({
    product_id: productId,
    establishment_id: lojaId,
    movement_type: "implantacao" as const,
    quantity: 1,
    occurred_at: new Date(),
    unit_cost: cost,
    notes: "Máquina que já era nossa",
    recorded_by_user_id: atorId,
  });
}

export async function criarMaquinaAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CriarMaquinaInput,
): Promise<ActionResult<MaquinaView & { replayed: boolean }>> {
  semEfeitoNoPeriodo(
    "o dinheiro da compra passa pela guarda dentro de gravarCompraNaTx; a entrada 'já era nossa' é só estoque, com data de hoje",
  );
  const neg = await exigir(db, ator, "chave:lancar_compra", "cadastrar máquina usada");
  if (neg) return neg;
  const chave = String(input?.operation_key ?? "").trim();
  if (!chave) return recusaCampo("operation_key", "Falta a chave da operação.");

  const resposta = async (id: string, replayed: boolean): Promise<ActionResult<MaquinaView & { replayed: boolean }>> => {
    const v = await viewDaMaquina(db, ator, id);
    return v ? ok({ ...v, replayed }) : NAO_ACHADA();
  };
  const gravada = () => db.emporioUsedMachine.findFirst({ where: { operation_key: chave }, select: { id: true } });

  const repetida = await gravada();
  if (repetida) return resposta(repetida.id, true);

  const visiveis = await lojasDoAtor(db, ator);
  const lojaId = String(input.establishment_id ?? "");
  if (!lojaId) return recusaCampo("establishment_id", "Escolha a loja da máquina.");
  if (visiveis && !visiveis.has(lojaId)) return LOJA_NAO_ACHADA();
  const loja = await db.establishment.findFirst({ where: { id: lojaId }, select: { id: true, name: true, archived_at: true } });
  if (!loja) return LOJA_NAO_ACHADA();
  if (loja.archived_at) return recusaCampo("establishment_id", "Essa loja está arquivada.");
  const negLoja = await exigir(db, ator, "chave:lancar_compra", "cadastrar máquina usada", loja.id);
  if (negLoja) return negLoja;

  const validado = validarDados(input);
  if (!validado.ok) return validado;
  const dados = validado.data;

  let price: number | null = null;
  if (input.price != null) {
    const semPapel = await recusaDePreco(db, ator, loja.id);
    if (semPapel) return semPapel;
    const p = validarPreco(input.price);
    if (!p.ok) return p;
    price = p.data;
  }

  const modo = input.entry_mode;
  if (modo !== "purchase" && modo !== "awaiting_invoice" && modo !== "owned") {
    return recusaCampo("entry_mode", "Diga como a máquina entrou: compra agora, aguardando a nota ou já era nossa.");
  }
  let propria: { cost: number; date: string } | null = null;
  if (modo === "owned") {
    const v = validarEntrada(input.entry_cost, input.entry_date);
    if (!v.ok) return v;
    propria = v.data;
  }
  const compra = modo === "purchase" ? input.purchase : null;
  if (modo === "purchase") {
    if (!compra) return recusaCampo("purchase", "Informe os dados da compra.");
    if (!compra.supplier_id) return recusaCampo("supplier_id", "Escolha o fornecedor da máquina.");
    if (naoCabe(compra.item_total)) return recusaCampo("item_total", "O valor da máquina é grande demais. Confira os zeros.");
    if (naoCabe(compra.freight)) return recusaCampo("freight", "O frete é grande demais. Confira os zeros.");
    // O custo unitário da entrada é o valor mais o frete: a soma também precisa caber.
    if (naoCabe((compra.item_total || 0) + (compra.freight || 0))) {
      return recusaCampo("freight", "O valor da máquina mais o frete é grande demais. Confira os zeros.");
    }
  }

  let aPagar: ReturnType<typeof contaAPagarDoPlano> = null;
  try {
    const feita = await runSerializableTenantTransaction(
      db,
      async (tx) => {
        aPagar = null; // A transação pode ser repetida.
        // Repetida depois de um conflito: a outra requisição já gravou.
        const ja = await tx.emporioUsedMachine.findFirst({ where: { operation_key: chave }, select: { id: true } });
        if (ja) return { id: ja.id, replayed: true };

        const categoryId = await categoriaDeMaquinas(tx);
        const code = await proximoCodigo(tx);
        const nome = nomeDaMaquina(dados, code);
        const produto = await tx.product.create({
          data: scoped({ name: nome, category_id: categoryId, unit: "unidade", brand: dados.brand }),
        });
        const ep = await tx.emporioProduct.create({
          data: scoped({
            product_id: produto.id,
            base_unit: "unidade",
            internal_code: code,
            created_in_emporio: true,
            created_by_user_id: ator.id,
            updated_by_user_id: ator.id,
          }),
        });
        const apresentacao = await tx.productPresentation.create({
          data: scoped({
            emporio_product_id: ep.id,
            name: "Unidade",
            base_qty: 1,
            is_sealed_package: false,
            created_by_user_id: ator.id,
            updated_by_user_id: ator.id,
          }),
        });
        const ficha = await tx.emporioUsedMachine.create({
          data: scoped({
            ...dados,
            emporio_product_id: ep.id,
            establishment_id: loja.id,
            code,
            operation_key: chave,
            entry_date: propria ? new Date(`${propria.date}T00:00:00.000Z`) : null,
            created_by_user_id: ator.id,
            updated_by_user_id: ator.id,
          }),
        });
        if (price !== null) {
          await tx.presentationPrice.create({
            data: scoped({ establishment_id: loja.id, presentation_id: apresentacao.id, price, updated_by_user_id: ator.id }),
          });
        }
        if (propria) {
          await tx.stockMovement.create({ data: entradaPropria(produto.id, loja.id, propria.cost, ator.id) });
        }
        if (compra) {
          const plano = await planejarCompra(tx as unknown as TenantPrismaClient, ator, {
            operation_key: `maquina-${chave}`,
            establishment_id: loja.id,
            supplier_id: compra.supplier_id,
            purchased_at: compra.purchased_at,
            received: compra.received,
            freight: compra.freight,
            items: [{ emporio_product_id: ep.id, presentation_id: apresentacao.id, quantity: 1, item_total: compra.item_total }],
            payment: compra.payment,
            confirmar_saldo_negativo: compra.confirmar_saldo_negativo,
          });
          if (!plano.ok) throw new AbortarCompra(plano);
          await gravarCompraNaTx(tx, ator, plano.data);
          aPagar = contaAPagarDoPlano(plano.data);
        }
        await registrarNoHistorico(tx, ator, {
          action: "maquina.criar",
          establishment_id: loja.id,
          target_type: "maquina",
          target_id: ficha.id,
          summary: `Cadastrou a máquina ${nome} na ${loja.name}${propria ? `, que já era nossa, por ${dinheiro(propria.cost)}` : ""}`,
          changes: price === null ? undefined : [{ campo: "Preço", antes: null, depois: dinheiro(price) }],
        });
        return { id: ficha.id, replayed: false };
      },
      undefined,
      { timeout: 15_000 },
    );
    if (aPagar) await avisarFinanceiroDeContaLancada(db, ator, aPagar);
    return resposta(feita.id, feita.replayed);
  } catch (err) {
    const unico = (err as { code?: unknown })?.code === "P2002";
    if (!(err instanceof AbortarCompra) && !unico && !isSerializableConflict(err)) throw err;
    // Duas requisições com a mesma chave ao mesmo tempo: a perdedora devolve a gravada.
    const igual = await gravada();
    if (igual) return resposta(igual.id, true);
    if (err instanceof AbortarCompra) {
      const r = err.recusa;
      // No cadastro da máquina o item é o único, e o campo dele se chama item_total.
      return !r.ok && r.field === "items" ? { ...r, field: "item_total" } : r;
    }
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
}

/** Aborta a transação da ficha com uma recusa de negócio. */
export class RecusaDaMaquina extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("máquina: recusa");
  }
}

/** Lê a ficha dentro da transação de escrita: fora do alcance é 404, vendida não muda. */
export async function fichaParaEscrita(tx: TenantTransactionClient, id: string, visiveis: Set<string> | null): Promise<FichaCompleta> {
  const [f] = await carregarFichas(tx, { id });
  if (!f || (visiveis && !visiveis.has(f.establishment_id))) throw new RecusaDaMaquina(NAO_ACHADA());
  if (f.emporio_product.sale_items.length > 0) {
    throw new RecusaDaMaquina(fail("MACHINE_SOLD", "Esta máquina já foi vendida: o custo dela está fechado.", 409));
  }
  if (f.archived_at) throw new RecusaDaMaquina(fail("MACHINE_ARCHIVED", "Essa máquina está arquivada.", 409));
  return f;
}

export async function editarMaquinaAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: EditarMaquinaInput,
): Promise<ActionResult<MaquinaView>> {
  semEfeitoNoPeriodo("a ficha e a entrada 'já era nossa' não movem dinheiro; a movimentação corrigida é de hoje");
  const neg = await exigir(db, ator, "chave:lancar_compra", "editar máquina usada");
  if (neg) return neg;
  const atual = await viewDaMaquina(db, ator, id);
  if (!atual) return NAO_ACHADA();
  const negLoja = await exigir(db, ator, "chave:lancar_compra", "editar máquina usada", atual.establishment_id);
  if (negLoja) return negLoja;

  // undefined não mexe; null remove.
  let price: number | null | undefined;
  if (input.price !== undefined && input.price !== atual.price) {
    const semPapel = await recusaDePreco(db, ator, atual.establishment_id);
    if (semPapel) return semPapel;
    const p = validarPreco(input.price);
    if (!p.ok) return p;
    price = p.data;
  }
  const visiveis = await lojasDoAtor(db, ator);

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const f = await fichaParaEscrita(tx, id, visiveis);
      const antes: Dados = {
        machine_type: f.machine_type,
        brand: f.brand,
        model: f.model,
        year: f.year,
        serial: f.serial,
        hour_meter: decToNum(f.hour_meter),
        stage: f.stage,
        notes: f.notes,
      };
      const pedido = Object.fromEntries(Object.entries(input).filter(([k, v]) => k in antes && v !== undefined));
      const validado = validarDados({ ...antes, ...pedido, ...(input.stage === null ? { stage: f.stage } : {}) });
      if (!validado.ok) throw new RecusaDaMaquina(validado);
      const dados = validado.data;

      let novaData: Date | undefined;
      let novoCusto: number | undefined;
      if (input.entry_cost != null || input.entry_date != null) {
        const movimento = f.emporio_product.product.movements[0];
        if (movimento?.movement_type !== "implantacao") {
          // A tela devolve o que leu: só valor diferente é tentativa de corrigir.
          const lido = resumirFicha(f).custo.aquisicao;
          const mudouCusto = input.entry_cost != null && (lido === null || centavos(input.entry_cost) !== centavos(lido));
          if (mudouCusto || (input.entry_date != null && input.entry_date !== dataDaEntrada(f))) {
            throw new RecusaDaMaquina(
              recusaCampo(
                mudouCusto ? "entry_cost" : "entry_date",
                "Só a entrada de máquina que já era nossa se corrige pela ficha. Na compra, corrija pela compra.",
              ),
            );
          }
        } else {
          const custoAtual = decToNum(movimento.unit_cost) ?? 0;
          const dataAtual = f.entry_date ? dia(f.entry_date) : null;
          const v = validarEntrada(input.entry_cost ?? custoAtual, input.entry_date ?? dataAtual);
          if (!v.ok) throw new RecusaDaMaquina(v);
          if (v.data.date !== dataAtual) novaData = new Date(`${v.data.date}T00:00:00.000Z`);
          if (centavos(v.data.cost) !== centavos(custoAtual)) {
            novoCusto = v.data.cost;
            await tx.stockMovement.update({
              where: { id: movimento.id },
              data: { canceled_at: new Date(), canceled_reason: "Correção da entrada da máquina" },
            });
            await tx.stockMovement.create({
              data: entradaPropria(f.emporio_product.product_id, f.establishment_id, v.data.cost, ator.id),
            });
          }
          if (novoCusto !== undefined || novaData) {
            await registrarNoHistorico(tx, ator, {
              action: "maquina.entrada.corrigir",
              establishment_id: f.establishment_id,
              target_type: "maquina",
              target_id: f.id,
              summary: `Corrigiu a entrada da máquina ${f.code}`,
              changes: diferencas(
                { custo: custoAtual, data: dataAtual },
                { custo: v.data.cost, data: v.data.date },
                { custo: "Custo da entrada", data: "Data da compra" },
                { custo: (x) => dinheiro(x as number) },
              ),
            });
          }
        }
      }

      const nome = nomeDaMaquina(dados, f.code);
      await tx.emporioUsedMachine.update({
        where: { id: f.id },
        data: { ...dados, ...(novaData ? { entry_date: novaData } : {}), updated_by_user_id: ator.id },
      });
      if (nome !== f.emporio_product.product.name || dados.brand !== f.brand) {
        await tx.product.update({ where: { id: f.emporio_product.product_id }, data: { name: nome, brand: dados.brand } });
      }

      const mudancas = diferencas(
        { ...antes, price: atual.price },
        { ...dados, price: price === undefined ? atual.price : price },
        {
          machine_type: "Tipo",
          brand: "Marca",
          model: "Modelo",
          year: "Ano",
          serial: "Série ou chassi",
          hour_meter: "Horímetro",
          notes: "Observação",
          price: "Preço",
        },
        { price: (x) => (x == null ? null : dinheiro(x as number)) },
      );
      if (price !== undefined) {
        const presentation_id = f.emporio_product.presentations[0].id;
        await tx.presentationPrice.upsert({
          where: { establishment_id_presentation_id: { establishment_id: f.establishment_id, presentation_id } },
          create: scoped({ establishment_id: f.establishment_id, presentation_id, price, updated_by_user_id: ator.id }),
          update: { price, updated_by_user_id: ator.id },
        });
      }
      if (mudancas.length > 0) {
        await registrarNoHistorico(tx, ator, {
          action: "maquina.editar",
          establishment_id: f.establishment_id,
          target_type: "maquina",
          target_id: f.id,
          summary: `Editou a máquina ${nome}`,
          changes: mudancas,
        });
      }
      if (dados.stage !== f.stage) {
        const rotulo = (s: EmporioMachineStage) => (s === "disponivel" ? "Disponível" : "Em reforma");
        await registrarNoHistorico(tx, ator, {
          action: "maquina.situacao",
          establishment_id: f.establishment_id,
          target_type: "maquina",
          target_id: f.id,
          summary: `Mudou a máquina ${f.code} para ${rotulo(dados.stage)}`,
          changes: [{ campo: "Situação", antes: rotulo(f.stage), depois: rotulo(dados.stage) }],
        });
      }
    });
  } catch (err) {
    if (err instanceof RecusaDaMaquina) return err.recusa;
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
  return lerMaquinaAction(db, ator, id);
}

/**
 * Só para cadastro feito por engano: sem compra, sem custo ativo e não vendida.
 * A entrada "já era nossa" (implantação) é cancelada junto.
 */
export async function arquivarMaquinaAction(db: TenantPrismaClient, ator: Ator, id: string): Promise<ActionResult<MaquinaView>> {
  semEfeitoNoPeriodo(
    "cancela no máximo a entrada 'já era nossa', que é só estoque e se aceita em mês fechado: nada de dinheiro nem de resultado",
  );
  const neg = await exigir(db, ator, "chave:lancar_compra", "arquivar máquina usada");
  if (neg) return neg;
  const atual = await viewDaMaquina(db, ator, id);
  if (!atual) return NAO_ACHADA();
  const negLoja = await exigir(db, ator, "chave:lancar_compra", "arquivar máquina usada", atual.establishment_id);
  if (negLoja) return negLoja;
  const visiveis = await lojasDoAtor(db, ator);

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const f = await fichaParaEscrita(tx, id, visiveis);
      const entradas = f.emporio_product.product.movements;
      if (f.emporio_product.purchase_items.length > 0 || entradas.some((m) => m.movement_type !== "implantacao")) {
        throw new RecusaDaMaquina(
          fail("MACHINE_HAS_ENTRY", "Esta máquina tem compra lançada. Para arquivar, cancele a compra em Compras antes.", 409),
        );
      }
      // Toda linha não desfeita trava, mesmo sem valor: a conta arquivada pode voltar, e voltaria numa ficha arquivada.
      if (f.costs.some((l) => !l.canceled_at)) {
        throw new RecusaDaMaquina(fail("MACHINE_HAS_COST", "Esta máquina tem custo lançado. Desfaça os custos antes de arquivar.", 409));
      }
      const agora = new Date();
      // Sem cancelar a implantação, a máquina arquivada seguiria no saldo da loja.
      const custoDaEntrada = entradas.length > 0 ? resumirFicha(f).custo.aquisicao : null;
      if (entradas.length > 0) {
        await tx.stockMovement.updateMany({
          where: { id: { in: entradas.map((m) => m.id) }, canceled_at: null },
          data: { canceled_at: agora, canceled_reason: `Máquina ${f.code} arquivada` },
        });
      }
      await tx.emporioUsedMachine.update({ where: { id: f.id }, data: { archived_at: agora, updated_by_user_id: ator.id } });
      await tx.emporioProduct.update({ where: { id: f.emporio_product_id }, data: { archived_at: agora, updated_by_user_id: ator.id } });
      await registrarNoHistorico(tx, ator, {
        action: "maquina.arquivar",
        establishment_id: f.establishment_id,
        target_type: "maquina",
        target_id: f.id,
        summary: `Arquivou a máquina ${f.emporio_product.product.name}${
          custoDaEntrada === null ? "" : ` e cancelou a entrada dela, de ${dinheiro(custoDaEntrada)}`
        }`,
      });
    });
  } catch (err) {
    if (err instanceof RecusaDaMaquina) return err.recusa;
    if (isSerializableConflict(err)) return CONFLITO();
    throw err;
  }
  return lerMaquinaAction(db, ator, id);
}
