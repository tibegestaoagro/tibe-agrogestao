import type { Prisma } from "@/generated/prisma/client";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { exigir } from "@/lib/emporio/papel";
import { decToNum } from "@/lib/serialize";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { entradasAbertas, lerDataDaBaixaDoAtor } from "@/lib/actions/emporio-caixa";
import { contasAPagarParaEncontro } from "@/lib/actions/emporio-despesas";
import { CATEGORIA_VENDAS } from "@/lib/actions/emporio-vendas";
import { CATEGORIA_ENTRE_EMPRESAS_PAGAR, CATEGORIA_ENTRE_EMPRESAS_RECEBER } from "@/lib/actions/emporio-entre-empresas";
import { estornarBaixaSemDinheiroNaTransacao } from "@/lib/actions/emporio-estornos";
import { CATEGORIA_ACORDO } from "@/lib/emporio/acordo";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import { ehConsumidorFinal } from "@/lib/emporio/cliente-cadastro";
import { conferirLados, documentoComparavel, type ParteDoTitulo } from "@/lib/emporio/encontro";
import { dinheiro, registrarNoHistorico } from "@/lib/emporio/historico";
import { formatarNumero, proximoNumero } from "@/lib/emporio/numeracao";
import { pagoLiquido, situacaoDoTitulo } from "@/lib/emporio/baixas";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { contaEmAprovacao } from "@/lib/emporio/pedido-pagamento";
import { runSerializableTenantTransaction, type TenantTransactionClient } from "@/lib/financial";
import { escritaComDataDeHoje, guardaDoPeriodo } from "@/lib/emporio/fechamento";

/**
 * Meu Empório, Entrega 4c-2 (RF-FIN-019 e 020, C80, C81, C84): a leitura do encontro de contas entre o cliente que
 * também é fornecedor. Os pares casam pelo documento (CPF ou CNPJ, sem máscara), e cada lado traz os títulos que
 * aceitam a compensação. Só Dono e Financeiro (Q416). Validação em TypeScript puro: o caminho do agente não passa
 * pelo Zod da rota.
 */

export type TituloDoEncontro = {
  entry_id: string;
  origin: "venda" | "acordo" | "avulsa" | "compra" | "frete";
  label: string;
  establishment_name: string;
  /** AAAA-MM-DD em Brasília. */
  issued_on: string;
  due_date: string | null;
  amount: number;
  open: number;
};

export type ParParaEncontro = {
  customer: { id: string; name: string };
  supplier: { id: string; name: string };
  document: string;
  receivable_open: number;
  payable_open: number;
};

const diaBr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
const oQue = "fazer o encontro de contas";

type Lojas = { ids: string[]; nomes: Map<string, string> };

/** Confere o papel e a empresa (404 em `company_id`) e devolve as lojas dela. */
async function lojasDaEmpresa(db: TenantPrismaClient, ator: Ator, companyId: unknown): Promise<ActionResult<Lojas>> {
  const neg = await exigir(db, ator, "encontro_de_contas", oQue);
  if (neg) return neg;
  if (typeof companyId !== "string" || !companyId.trim()) {
    return fail("VALIDATION_ERROR", "Escolha a empresa.", 422, "company_id");
  }
  const empresa = await db.emporioCompany.findFirst({ where: { id: companyId }, select: { id: true } });
  if (!empresa) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  const lojas = await db.establishment.findMany({ where: { company_id: empresa.id }, select: { id: true, name: true } });
  return ok({ ids: lojas.map((l) => l.id), nomes: new Map(lojas.map((l) => [l.id, l.name])) });
}

/** O cliente e o fornecedor existem na conta e casam pelo documento (C80). Aceita o client da conta ou o `tx`. */
async function acharPar(
  db: TenantPrismaClient,
  customerId: string,
  supplierId: string,
): Promise<
  ActionResult<{
    cliente: { id: string; name: string; document: string | null; system_key: string | null };
    fornecedor: { id: string; name: string; document: string | null };
  }>
> {
  const cliente = await db.emporioCustomer.findFirst({ where: { id: customerId }, select: { id: true, name: true, document: true, system_key: true } });
  if (!cliente) return fail("NOT_FOUND", "Cliente não encontrado.", 404, "customer_id");
  const fornecedor = await db.emporioSupplier.findFirst({ where: { id: supplierId }, select: { id: true, name: true, document: true } });
  if (!fornecedor) return fail("NOT_FOUND", "Fornecedor não encontrado.", 404, "supplier_id");
  const docCliente = documentoComparavel(cliente.document);
  if (ehConsumidorFinal(cliente) || !docCliente || docCliente !== documentoComparavel(fornecedor.document)) {
    return fail(
      "DOCUMENTOS_DIFERENTES",
      "O encontro de contas só vale para o mesmo CPF ou CNPJ: cliente e fornecedor precisam ter o mesmo documento cadastrado.",
      422,
      "supplier_id",
    );
  }
  return ok({ cliente, fornecedor });
}

export async function listarParesParaEncontroAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id: string },
): Promise<ActionResult<{ pairs: ParParaEncontro[] }>> {
  const l = await lojasDaEmpresa(db, ator, input?.company_id);
  if (!l.ok) return l;
  const lojas = l.data;
  if (lojas.ids.length === 0) return ok({ pairs: [] });

  const aReceber = new Map<string, number>();
  for (const e of await entradasAbertas(db, { establishment_id: { in: lojas.ids }, emporio_customer_id: { not: null } })) {
    const id = e.emporio_customer_id as string;
    aReceber.set(id, (aReceber.get(id) ?? 0) + e.open_cent);
  }
  const aPagar = new Map<string, number>();
  for (const { view } of await contasAPagarParaEncontro(db, lojas.ids)) {
    const id = view.supplier_id as string;
    aPagar.set(id, (aPagar.get(id) ?? 0) + Math.round(view.open_amount * 100));
  }
  if (aReceber.size === 0 || aPagar.size === 0) return ok({ pairs: [] });

  const clientes = await db.emporioCustomer.findMany({
    where: { id: { in: [...aReceber.keys()] } },
    select: { id: true, name: true, document: true, system_key: true },
  });
  const fornecedores = await db.emporioSupplier.findMany({
    where: { id: { in: [...aPagar.keys()] } },
    select: { id: true, name: true, document: true },
  });
  const fornecedorPorDocumento = new Map<string, typeof fornecedores>();
  for (const f of fornecedores) {
    const doc = documentoComparavel(f.document);
    if (!doc) continue;
    fornecedorPorDocumento.set(doc, [...(fornecedorPorDocumento.get(doc) ?? []), f]);
  }
  const pairs: ParParaEncontro[] = [];
  for (const c of clientes) {
    if (ehConsumidorFinal(c)) continue;
    const doc = documentoComparavel(c.document);
    if (!doc) continue;
    for (const f of fornecedorPorDocumento.get(doc) ?? []) {
      pairs.push({
        customer: { id: c.id, name: c.name },
        supplier: { id: f.id, name: f.name },
        document: doc,
        receivable_open: (aReceber.get(c.id) ?? 0) / 100,
        payable_open: (aPagar.get(f.id) ?? 0) / 100,
      });
    }
  }
  pairs.sort((a, b) => a.customer.name.localeCompare(b.customer.name, "pt-BR") || a.supplier.name.localeCompare(b.supplier.name, "pt-BR"));
  return ok({ pairs });
}

/** O rótulo do título a receber, o mesmo da leitura e das recusas por título. */
function rotuloDoReceber(e: {
  sale_number: number | null;
  installment_label: string | null;
  manual_description: string | null;
  category: string | null;
}): string {
  return e.sale_number !== null ? `Venda nº ${e.sale_number}` : (e.installment_label ?? e.manual_description ?? e.category ?? "Título a receber");
}

/** O rótulo do título a pagar, o mesmo da leitura e das recusas por título. */
function rotuloDoPagar(v: { origin: string; sale_number: number | null; supplier_name: string | null; name: string }): string {
  if (v.origin === "frete") return v.sale_number !== null ? `Frete da venda nº ${v.sale_number}` : "Frete de entrega";
  if (v.origin === "compra") return `Compra de ${v.supplier_name ?? "fornecedor"}`;
  return v.name;
}

export async function lerTitulosParaEncontroAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: { company_id: string; customer_id: string; supplier_id: string },
): Promise<ActionResult<{ receivables: TituloDoEncontro[]; payables: TituloDoEncontro[] }>> {
  const l = await lojasDaEmpresa(db, ator, input?.company_id);
  if (!l.ok) return l;
  const lojas = l.data;
  if (typeof input.customer_id !== "string" || !input.customer_id.trim()) {
    return fail("VALIDATION_ERROR", "Escolha o cliente.", 422, "customer_id");
  }
  if (typeof input.supplier_id !== "string" || !input.supplier_id.trim()) {
    return fail("VALIDATION_ERROR", "Escolha o fornecedor.", 422, "supplier_id");
  }
  const par = await acharPar(db, input.customer_id, input.supplier_id);
  if (!par.ok) return par;
  const { cliente, fornecedor } = par.data;

  const receivables: TituloDoEncontro[] = (
    await entradasAbertas(db, { establishment_id: { in: lojas.ids }, emporio_customer_id: cliente.id })
  ).map((e) => ({
    entry_id: e.id,
    origin: e.category === CATEGORIA_VENDAS && !e.agreement_id ? "venda" : e.category === CATEGORIA_ACORDO ? "acordo" : "avulsa",
    label: rotuloDoReceber(e),
    establishment_name: lojas.nomes.get(e.establishment_id ?? "") ?? "",
    issued_on: diaBr.format(e.sold_at),
    due_date: e.effective_due_date.toISOString().slice(0, 10),
    amount: decToNum(e.amount) ?? 0,
    open: e.open_cent / 100,
  }));

  const payables: TituloDoEncontro[] = (await contasAPagarParaEncontro(db, lojas.ids, [fornecedor.id])).map(({ view: v, issued_on }) => ({
    entry_id: v.entry_id,
    origin: v.origin as "avulsa" | "compra" | "frete",
    label: rotuloDoPagar(v),
    establishment_name: v.establishment_name ?? "",
    issued_on,
    due_date: v.due_date,
    amount: v.amount,
    open: v.open_amount,
  }));

  return ok({ receivables, payables });
}

// ---------------------------------------------------------------------------------------------------------------------
// Task 3 (C79, C83 a C86, C91): compensar, estornar, listar e a trava dos cancelamentos
// ---------------------------------------------------------------------------------------------------------------------

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

class RecusaEncontro extends Error {
  constructor(public recusa: ActionResult<never>) {
    super("recusa de encontro");
  }
}

/** A chave já gravou um encontro (visto dentro da transação): quem chama devolve o gravado. */
class JaGravado extends Error {}

function ehErroUnico(e: unknown): boolean {
  return (e as { code?: unknown })?.code === "P2002";
}

export { encontroVivoDosTitulos, recusaTemEncontro } from "@/lib/emporio/encontro-trava";

export type CompensarClienteFornecedorInput = {
  operation_key: string;
  company_id: string;
  customer_id: string;
  supplier_id: string;
  receivables: { entry_id: string; amount: number }[];
  payables: { entry_id: string; amount: number }[];
  occurred_on?: string;
  notes?: string | null;
};

export type EncontroGravado = { offset_id: string; number: number; amount: number; replayed: boolean };

function lerPartes(v: unknown, field: string): ActionResult<ParteDoTitulo[]> {
  if (!Array.isArray(v)) return fail("VALIDATION_ERROR", "Escolha ao menos um título.", 422, field);
  const partes: ParteDoTitulo[] = [];
  for (const x of v as { entry_id?: unknown; amount?: unknown }[]) {
    const id = texto(x?.entry_id);
    if (!id || typeof x.amount !== "number" || !Number.isFinite(x.amount)) {
      return fail("VALIDATION_ERROR", "Cada título precisa do código e do valor da parte.", 422, field);
    }
    // Fração de centavo (10,004) seria arredondada em silêncio: recusa em vez de gravar outro valor.
    if (!Number.isInteger(Number((x.amount * 100).toPrecision(12)))) {
      return fail("VALIDATION_ERROR", "Informe o valor em reais e centavos.", 422, field);
    }
    partes.push({ entry_id: id, cent: centavos(x.amount) });
  }
  return ok(partes);
}

/** O rótulo de um título que saiu do conjunto elegível (pago, cancelado ou de outro): lido do banco, sem depender da leitura. */
async function rotuloDoTitulo(tx: object, entryId: string): Promise<string> {
  const leitor = tx as Prisma.TransactionClient;
  const e = await leitor.financialEntry.findFirst({
    where: { id: entryId },
    select: { category: true, related_id: true, emporio_manual_description: true },
  });
  if (!e) return "título";
  const venda =
    e.related_id && (e.category === CATEGORIA_VENDAS || e.category === CATEGORIA_FRETE)
      ? await leitor.emporioSale.findFirst({ where: { id: e.related_id }, select: { number: true } })
      : null;
  if (e.category === CATEGORIA_VENDAS && venda) return `Venda nº ${venda.number}`;
  if (e.category === CATEGORIA_FRETE) return venda ? `Frete da venda nº ${venda.number}` : "Frete de entrega";
  return e.emporio_manual_description ?? e.category ?? "título";
}

async function indisponivel(
  tx: object,
  field: string,
  entryId: string,
  quem = "do cliente e do fornecedor escolhidos",
): Promise<RecusaEncontro> {
  return new RecusaEncontro(
    fail(
      "TITULO_INDISPONIVEL",
      `O título "${await rotuloDoTitulo(tx, entryId)}" mudou desde que você abriu o encontro (foi recebido, pago, cancelado ou não é ${quem}): abra o encontro de novo.`,
      409,
      field,
      { entry_id: entryId },
    ),
  );
}

type BaixaDoEncontro = ParteDoTitulo & { valor: number };

/**
 * O núcleo da gravação, comum aos dois tipos: o encontro com o número, as duas liquidações (`receber` e `pagar`) e uma
 * baixa do principal por item, sem `CashMovement`. Quem chama já conferiu tudo; aqui só se grava, dentro da transação dele.
 */
async function gravarEncontroNaTx(
  tx: TenantTransactionClient,
  ator: Ator,
  p: {
    kind: "cliente_fornecedor" | "entre_empresas";
    companyId: string;
    counterpartyCompanyId?: string;
    customerId?: string;
    supplierId?: string;
    chave: string;
    instante: Date;
    notas: string | null;
    totalCent: number;
    receber: BaixaDoEncontro[];
    pagar: BaixaDoEncontro[];
  },
) {
  const numero = await proximoNumero(tx, "encontro");
  const offset = await tx.emporioOffset.create({
    data: scoped({
      number: numero,
      kind: p.kind,
      company_id: p.companyId,
      counterparty_company_id: p.counterpartyCompanyId ?? null,
      customer_id: p.customerId ?? null,
      supplier_id: p.supplierId ?? null,
      amount: p.totalCent / 100,
      occurred_at: p.instante,
      notes: p.notas,
      operation_key: p.chave,
      created_by_user_id: ator.id,
    }),
  });
  for (const lado of ["receber", "pagar"] as const) {
    const liquidacao = await tx.emporioSettlement.create({
      data: scoped({
        kind: lado,
        occurred_at: p.instante,
        operation_key: `encontro:${p.chave}:${lado}`,
        created_by_user_id: ator.id,
        notes: p.notas,
        offset_id: offset.id,
      }),
    });
    for (const b of lado === "receber" ? p.receber : p.pagar) {
      const antes = await tx.financialPayment.findMany({ where: { entry_id: b.entry_id }, select: { amount: true } });
      await tx.financialPayment.create({
        data: scoped({
          entry_id: b.entry_id,
          amount: b.cent / 100,
          paid_at: p.instante,
          settlement_id: liquidacao.id,
          created_by_user_id: ator.id,
        }),
      });
      if (situacaoDoTitulo(b.valor, pagoLiquido(antes) + b.cent / 100) === "liquidada") {
        await tx.financialEntry.update({ where: { id: b.entry_id }, data: { status: "paid", paid_at: p.instante } });
      }
    }
  }
  return { offset, numero };
}

/**
 * C79, C83: compensa o a receber do cliente contra o a pagar do fornecedor (mesmo CPF ou CNPJ), sem dinheiro. Grava o
 * encontro, duas liquidações e uma baixa do principal por título, sem `CashMovement`. A action não divide nada: confere
 * as partes (Σ receber = Σ pagar > 0) e RELÊ a elegibilidade e o aberto de cada título dentro da transação.
 */
export async function compensarClienteFornecedorAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CompensarClienteFornecedorInput,
): Promise<ActionResult<EncontroGravado>> {
  const neg = await exigir(db, ator, "encontro_de_contas", oQue);
  if (neg) return neg;
  const chave = texto(input?.operation_key);
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  const companyId = texto(input?.company_id);
  if (!companyId) return fail("VALIDATION_ERROR", "Escolha a empresa.", 422, "company_id");
  if (!texto(input?.customer_id)) return fail("VALIDATION_ERROR", "Escolha o cliente.", 422, "customer_id");
  if (!texto(input?.supplier_id)) return fail("VALIDATION_ERROR", "Escolha o fornecedor.", 422, "supplier_id");
  const rec = lerPartes(input.receivables, "receivables");
  if (!rec.ok) return rec;
  const pag = lerPartes(input.payables, "payables");
  if (!pag.ok) return pag;
  const conferencia = conferirLados(rec.data, pag.data);
  if (conferencia) return fail("VALIDATION_ERROR", conferencia.message, 422, conferencia.field);
  const notas = input.notes === undefined || input.notes === null ? null : texto(input.notes) || null;
  if (notas && notas.length > 500) return fail("VALIDATION_ERROR", "A observação deve ter até 500 caracteres.", 422, "notes");
  const totalCent = rec.data.reduce((s, p) => s + p.cent, 0);

  const gravado = async (): Promise<ActionResult<EncontroGravado> | null> => {
    const o = await db.emporioOffset.findFirst({
      where: { operation_key: chave },
      include: { settlements: { include: { payments: { where: { amount: { gt: 0 } }, select: { entry_id: true, amount: true } } } } },
    });
    if (!o) return null;
    const dele = o.settlements.flatMap((s) => s.payments.map((p) => `${p.entry_id}:${centavos(decToNum(p.amount) ?? 0)}`)).sort();
    const pedido = [...rec.data, ...pag.data].map((p) => `${p.entry_id}:${p.cent}`).sort();
    const igual =
      o.kind === "cliente_fornecedor" &&
      o.company_id === companyId &&
      o.customer_id === input.customer_id &&
      o.supplier_id === input.supplier_id &&
      dele.length === pedido.length &&
      dele.every((x, i) => x === pedido[i]);
    if (!igual) return fail("CONFLICT", "Essa chave de operação já foi usada em outra operação.", 409, "operation_key");
    return ok({ offset_id: o.id, number: o.number, amount: decToNum(o.amount) ?? 0, replayed: true });
  };
  const repetida = await gravado();
  if (repetida) return repetida;

  const l = await lojasDaEmpresa(db, ator, companyId);
  if (!l.ok) return l;
  const lojas = l.data;
  const par = await acharPar(db, input.customer_id, input.supplier_id);
  if (!par.ok) return par;
  const { cliente, fornecedor } = par.data;
  const data = await lerDataDaBaixaDoAtor(db, ator, input.occurred_on ?? null, "occurred_on");
  if (!data.ok) return data;
  if (data.data.dia.getTime() > hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "O encontro de contas não pode ter data futura.", 422, "occurred_on");
  }
  const instante = data.data.instante(new Date());
  const diaDoEncontro = data.data.dia.toISOString().slice(0, 10);

  try {
    const r = await runSerializableTenantTransaction(db, async (tx) => {
      const t = tx as unknown as TenantPrismaClient;
      if (await tx.emporioOffset.findFirst({ where: { operation_key: chave }, select: { id: true } })) throw new JaGravado();

      // C107: as baixas do encontro caem em `occurred_on`; mês fechado da empresa recusa antes de gravar.
      const fechado = await guardaDoPeriodo(tx, [{ companyId, data: instante, tipo: "financeiro", field: "occurred_on" }]);
      if (!fechado.ok) throw new RecusaEncontro(fechado);

      // Review Focus 3: a elegibilidade e o aberto vêm do banco agora, nunca da tela.
      const abertosReceber = new Map(
        (
          await entradasAbertas(t, {
            establishment_id: { in: lojas.ids },
            emporio_customer_id: cliente.id,
            id: { in: rec.data.map((p) => p.entry_id) },
          })
        ).map((e) => [e.id, e]),
      );
      const abertosPagar = new Map(
        (await contasAPagarParaEncontro(t, lojas.ids, [fornecedor.id])).map((x) => [x.view.entry_id, x]),
      );
      const emissoes: string[] = [];
      const valorDoTitulo = new Map<string, number>();
      for (const p of rec.data) {
        const e = abertosReceber.get(p.entry_id);
        if (!e) throw await indisponivel(tx, "receivables", p.entry_id);
        if (p.cent > e.open_cent) {
          throw new RecusaEncontro(
            fail(
              "AMOUNT_EXCEEDS_OPEN",
              `A parte do título "${rotuloDoReceber(e)}" passa do que falta: faltam ${dinheiro(e.open_cent / 100)}.`,
              422,
              "receivables",
              { entry_id: p.entry_id },
            ),
          );
        }
        emissoes.push(diaBr.format(e.sold_at));
        valorDoTitulo.set(p.entry_id, decToNum(e.amount) ?? 0);
      }
      for (const p of pag.data) {
        const x = abertosPagar.get(p.entry_id);
        if (!x) {
          if (await contaEmAprovacao(tx, [p.entry_id])) {
            throw new RecusaEncontro(
              fail(
                "CONTA_EM_APROVACAO",
                `O título "${await rotuloDoTitulo(tx, p.entry_id)}" está esperando aprovação de pagamento.`,
                409,
                "payables",
                { entry_id: p.entry_id },
              ),
            );
          }
          throw await indisponivel(tx, "payables", p.entry_id);
        }
        const aberto = centavos(x.view.open_amount);
        if (p.cent > aberto) {
          throw new RecusaEncontro(
            fail(
              "AMOUNT_EXCEEDS_OPEN",
              `A parte do título "${rotuloDoPagar(x.view)}" passa do que falta: faltam ${dinheiro(aberto / 100)}.`,
              422,
              "payables",
              { entry_id: p.entry_id },
            ),
          );
        }
        emissoes.push(x.issued_on);
        valorDoTitulo.set(p.entry_id, x.view.amount);
      }
      // C83: nunca antes da emissão do título mais novo do encontro.
      const piso = [...emissoes].sort().at(-1) as string;
      if (diaDoEncontro < piso) {
        const [a, m, d] = piso.split("-");
        throw new RecusaEncontro(
          fail("VALIDATION_ERROR", `O encontro não pode ter data anterior à emissão do título mais novo (${d}/${m}/${a}).`, 422, "occurred_on"),
        );
      }

      const { offset, numero } = await gravarEncontroNaTx(tx, ator, {
        kind: "cliente_fornecedor",
        companyId,
        customerId: cliente.id,
        supplierId: fornecedor.id,
        chave,
        instante,
        notas,
        totalCent,
        receber: rec.data.map((p) => ({ ...p, valor: valorDoTitulo.get(p.entry_id) ?? 0 })),
        pagar: pag.data.map((p) => ({ ...p, valor: valorDoTitulo.get(p.entry_id) ?? 0 })),
      });
      const empresa = await tx.emporioCompany.findFirst({ where: { id: companyId }, select: { name: true } });
      await registrarNoHistorico(tx, ator, {
        action: "encontro.compensar",
        target_type: "encontro",
        target_id: offset.id,
        summary: `Encontro de contas nº ${formatarNumero(numero)} da ${empresa?.name ?? "empresa"} com ${cliente.name} (cliente) e ${fornecedor.name} (fornecedor): ${dinheiro(totalCent / 100)} em ${rec.data.length} título(s) a receber e ${pag.data.length} a pagar`,
      });
      return { offset_id: offset.id, number: numero, amount: totalCent / 100, replayed: false };
    });
    return ok(r);
  } catch (err) {
    if (err instanceof RecusaEncontro) return err.recusa;
    if (err instanceof JaGravado || ehErroUnico(err)) {
      const igual = await gravado();
      if (igual) return igual;
    }
    throw err;
  }
}

export type CompensarEntreEmpresasInput = {
  operation_key: string;
  company_id: string;
  counterparty_company_id: string;
  receivables: { entry_id: string; amount: number }[];
  payables: { entry_id: string; amount: number }[];
  occurred_on?: string;
  notes?: string | null;
};

/**
 * C87 (RF-FIN-019): compensa, sem dinheiro, os títulos a receber da empresa contra os a pagar dela com a mesma outra
 * empresa do grupo. Cada baixa num título repete no espelho (a outra empresa), com o mesmo valor e a mesma data; na
 * liquidação `receber` vão as baixas dos a receber e dos espelhos dos a pagar, e na `pagar` o inverso. Relê tudo dentro
 * da transação. O piso da data é a emissão do título mais novo entre os títulos e os espelhos (C83).
 */
export async function compensarEntreEmpresasAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: CompensarEntreEmpresasInput,
): Promise<ActionResult<EncontroGravado>> {
  const neg = await exigir(db, ator, "encontro_de_contas", oQue);
  if (neg) return neg;
  const chave = texto(input?.operation_key);
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  const companyId = texto(input?.company_id);
  if (!companyId) return fail("VALIDATION_ERROR", "Escolha a empresa.", 422, "company_id");
  const contraId = texto(input?.counterparty_company_id);
  if (!contraId) return fail("VALIDATION_ERROR", "Escolha a outra empresa do grupo.", 422, "counterparty_company_id");
  if (contraId === companyId) {
    return fail("VALIDATION_ERROR", "O encontro entre empresas precisa de duas empresas diferentes.", 422, "counterparty_company_id");
  }
  const rec = lerPartes(input.receivables, "receivables");
  if (!rec.ok) return rec;
  const pag = lerPartes(input.payables, "payables");
  if (!pag.ok) return pag;
  const conferencia = conferirLados(rec.data, pag.data);
  if (conferencia) return fail("VALIDATION_ERROR", conferencia.message, 422, conferencia.field);
  const notas = input.notes === undefined || input.notes === null ? null : texto(input.notes) || null;
  if (notas && notas.length > 500) return fail("VALIDATION_ERROR", "A observação deve ter até 500 caracteres.", 422, "notes");
  const totalCent = rec.data.reduce((s, p) => s + p.cent, 0);

  const gravado = async (): Promise<ActionResult<EncontroGravado> | null> => {
    const o = await db.emporioOffset.findFirst({
      where: { operation_key: chave },
      include: { settlements: { include: { payments: { where: { amount: { gt: 0 } }, select: { entry_id: true, amount: true } } } } },
    });
    if (!o) return null;
    const dele = new Set(o.settlements.flatMap((s) => s.payments.map((p) => `${p.entry_id}:${centavos(decToNum(p.amount) ?? 0)}`)));
    const pedido = [...rec.data, ...pag.data].map((p) => `${p.entry_id}:${p.cent}`);
    // Cada parte pedida tem de estar gravada, e o resto são os espelhos (um por parte).
    const igual =
      o.kind === "entre_empresas" &&
      o.company_id === companyId &&
      o.counterparty_company_id === contraId &&
      pedido.every((x) => dele.has(x)) &&
      dele.size === pedido.length * 2;
    if (!igual) return fail("CONFLICT", "Essa chave de operação já foi usada em outra operação.", 409, "operation_key");
    return ok({ offset_id: o.id, number: o.number, amount: decToNum(o.amount) ?? 0, replayed: true });
  };
  const repetida = await gravado();
  if (repetida) return repetida;

  const empresa = await db.emporioCompany.findFirst({ where: { id: companyId }, select: { id: true, name: true } });
  if (!empresa) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "company_id");
  const contra = await db.emporioCompany.findFirst({ where: { id: contraId }, select: { id: true, name: true } });
  if (!contra) return fail("NOT_FOUND", "Empresa não encontrada.", 404, "counterparty_company_id");
  const data = await lerDataDaBaixaDoAtor(db, ator, input.occurred_on ?? null, "occurred_on");
  if (!data.ok) return data;
  if (data.data.dia.getTime() > hojeEmBrasilia().getTime()) {
    return fail("VALIDATION_ERROR", "O encontro de contas não pode ter data futura.", 422, "occurred_on");
  }
  const instante = data.data.instante(new Date());
  const diaDoEncontro = data.data.dia.toISOString().slice(0, 10);
  const quem = "entre as duas empresas escolhidas";

  try {
    const r = await runSerializableTenantTransaction(db, async (tx) => {
      if (await tx.emporioOffset.findFirst({ where: { operation_key: chave }, select: { id: true } })) throw new JaGravado();

      // C107: as baixas caem em `occurred_on` nas DUAS empresas (cada título tem o espelho na outra).
      const fechado = await guardaDoPeriodo(
        tx,
        [companyId, contraId].map((empresaId) => ({ companyId: empresaId, data: instante, tipo: "financeiro" as const, field: "occurred_on" })),
      );
      if (!fechado.ok) throw new RecusaEncontro(fechado);

      const campos = {
        id: true,
        entry_type: true,
        category: true,
        status: true,
        amount: true,
        created_at: true,
        emporio_company_id: true,
        emporio_counterparty_company_id: true,
        emporio_mirror_entry_id: true,
        payments: { select: { amount: true } },
      } as const;
      const titulos = new Map(
        (await tx.financialEntry.findMany({ where: { id: { in: [...rec.data, ...pag.data].map((p) => p.entry_id) } }, select: campos })).map((e) => [e.id, e]),
      );
      const emissoes: string[] = [];
      const abertoDe = (e: { amount: unknown; payments: { amount: unknown }[] }) =>
        centavos(decToNum(e.amount) ?? 0) - centavos(pagoLiquido(e.payments as { amount: never }[]));

      type Item = { parte: ParteDoTitulo; titulo: NonNullable<ReturnType<typeof titulos.get>>; espelho: NonNullable<ReturnType<typeof titulos.get>> };
      const conferir = async (partes: ParteDoTitulo[], lado: "receivables" | "payables"): Promise<Item[]> => {
        const itens: Item[] = [];
        const tipo = lado === "receivables" ? "income" : "expense";
        const categoria = lado === "receivables" ? CATEGORIA_ENTRE_EMPRESAS_RECEBER : CATEGORIA_ENTRE_EMPRESAS_PAGAR;
        for (const p of partes) {
          const e = titulos.get(p.entry_id);
          if (
            !e ||
            e.entry_type !== tipo ||
            e.category !== categoria ||
            e.status !== "pending" ||
            e.emporio_company_id !== companyId ||
            e.emporio_counterparty_company_id !== contraId ||
            !e.emporio_mirror_entry_id ||
            abertoDe(e) <= 0
          ) {
            throw await indisponivel(tx, lado, p.entry_id, quem);
          }
          const aberto = abertoDe(e);
          if (p.cent > aberto) {
            throw new RecusaEncontro(
              fail(
                "AMOUNT_EXCEEDS_OPEN",
                `A parte do título "${await rotuloDoTitulo(tx, p.entry_id)}" passa do que falta: faltam ${dinheiro(aberto / 100)}.`,
                422,
                lado,
                { entry_id: p.entry_id },
              ),
            );
          }
          const esp = await tx.financialEntry.findFirst({ where: { id: e.emporio_mirror_entry_id }, select: campos });
          if (
            !esp ||
            esp.status !== "pending" ||
            esp.entry_type === tipo ||
            esp.emporio_company_id !== contraId ||
            esp.emporio_counterparty_company_id !== companyId ||
            esp.emporio_mirror_entry_id !== e.id ||
            abertoDe(esp) < p.cent
          ) {
            throw await indisponivel(tx, lado, p.entry_id, quem);
          }
          emissoes.push(diaBr.format(e.created_at), diaBr.format(esp.created_at));
          itens.push({ parte: p, titulo: e, espelho: esp });
        }
        return itens;
      };
      const itensReceber = await conferir(rec.data, "receivables");
      const itensPagar = await conferir(pag.data, "payables");

      // C83: nunca antes da emissão do título mais novo do encontro, contando os espelhos.
      const piso = [...emissoes].sort().at(-1) as string;
      if (diaDoEncontro < piso) {
        const [a, m, d] = piso.split("-");
        throw new RecusaEncontro(
          fail("VALIDATION_ERROR", `O encontro não pode ter data anterior à emissão do título mais novo (${d}/${m}/${a}).`, 422, "occurred_on"),
        );
      }

      const baixa = (e: { amount: unknown; id: string }, cent: number): BaixaDoEncontro => ({
        entry_id: e.id,
        cent,
        valor: decToNum(e.amount) ?? 0,
      });
      const { offset, numero } = await gravarEncontroNaTx(tx, ator, {
        kind: "entre_empresas",
        companyId,
        counterpartyCompanyId: contraId,
        chave,
        instante,
        notas,
        totalCent,
        receber: [...itensReceber.map((i) => baixa(i.titulo, i.parte.cent)), ...itensPagar.map((i) => baixa(i.espelho, i.parte.cent))],
        pagar: [...itensPagar.map((i) => baixa(i.titulo, i.parte.cent)), ...itensReceber.map((i) => baixa(i.espelho, i.parte.cent))],
      });
      await registrarNoHistorico(tx, ator, {
        action: "encontro.compensar_entre_empresas",
        target_type: "encontro",
        target_id: offset.id,
        summary: `Encontro de contas nº ${formatarNumero(numero)} entre ${empresa.name} e ${contra.name}: ${dinheiro(totalCent / 100)} em ${rec.data.length} título(s) a receber e ${pag.data.length} a pagar de ${empresa.name}, com os espelhos de ${contra.name}`,
      });
      return { offset_id: offset.id, number: numero, amount: totalCent / 100, replayed: false };
    });
    return ok(r);
  } catch (err) {
    if (err instanceof RecusaEncontro) return err.recusa;
    if (err instanceof JaGravado || ehErroUnico(err)) {
      const igual = await gravado();
      if (igual) return igual;
    }
    throw err;
  }
}

export type EstornarEncontroInput ={ operation_key: string; reason: string };

/**
 * C85 (e a ruling 1 da Task 3): estorna todas as baixas vivas das liquidações do encontro, sem olhar o tipo (as dos
 * espelhos entre empresas estão nas mesmas liquidações), pelo caminho sem dinheiro, e marca o encontro como estornado.
 * Serve os dois tipos. Chave repetida devolve o mesmo estorno.
 */
export async function estornarEncontroAction(
  db: TenantPrismaClient,
  ator: Ator,
  offsetId: string,
  input: EstornarEncontroInput,
): Promise<ActionResult<{ offset_id: string; replayed: boolean }>> {
  const neg = await exigir(db, ator, "encontro_de_contas", oQue);
  if (neg) return neg;
  const motivo = texto(input?.reason);
  if (!motivo) return fail("REASON_REQUIRED", "Diga o motivo do estorno.", 422, "reason");
  if (motivo.length > 300) return fail("VALIDATION_ERROR", "O motivo deve ter até 300 caracteres.", 422, "reason");
  const chave = texto(input?.operation_key);
  if (!chave) return fail("VALIDATION_ERROR", "Falta a chave da operação.", 422, "operation_key");
  escritaComDataDeHoje(); // os estornos das baixas gravam na data de hoje (guarda financeira em `executarEstornos`, e também a do resultado no mês do estorno quando a baixa desfaz juros, multa ou desconto, C148); as baixas originais não são tocadas (§6.7)
  const alvo = typeof offsetId === "string" && offsetId ? await db.emporioOffset.findFirst({ where: { id: offsetId }, select: { id: true, reversed_at: true } }) : null;
  if (!alvo) return fail("NOT_FOUND", "Encontro de contas não encontrado.", 404, "id");

  const prefixo = `estorno:encontro:${chave}:`;
  const repetida = async (): Promise<ActionResult<{ offset_id: string; replayed: boolean }> | null> => {
    // O estorno grava `<prefixo><id da baixa estornada>`; o `startsWith` só afunila, e a igualdade exata tira a chave
    // `a:b` de quem pede `a` (o prefixo de uma é pedaço da outra).
    const candidatas = await db.emporioSettlement.findMany({
      where: { operation_key: { startsWith: prefixo } },
      select: {
        operation_key: true,
        payments: { select: { reverses_payment_id: true, reverses_payment: { select: { settlement: { select: { offset_id: true } } } } } },
      },
    });
    const l = candidatas.find((c) => c.payments.some((p) => p.reverses_payment_id !== null && c.operation_key === `${prefixo}${p.reverses_payment_id}`));
    if (!l) return null;
    const daqui = l.payments.every((p) => p.reverses_payment?.settlement?.offset_id === alvo.id);
    return daqui
      ? ok({ offset_id: alvo.id, replayed: true })
      : fail("CONFLICT", "Essa chave de operação já foi usada em outro estorno.", 409, "operation_key");
  };
  const igual = await repetida();
  if (igual) return igual;
  if (alvo.reversed_at) return fail("ALREADY_REVERSED", "Esse encontro de contas já foi estornado.", 409);

  try {
    await runSerializableTenantTransaction(db, async (tx) => {
      const o = await tx.emporioOffset.findFirst({
        where: { id: alvo.id },
        select: { id: true, number: true, kind: true, amount: true, reversed_at: true },
      });
      if (!o) throw new RecusaEncontro(fail("NOT_FOUND", "Encontro de contas não encontrado.", 404, "id"));
      if (o.reversed_at) throw new RecusaEncontro(fail("ALREADY_REVERSED", "Esse encontro de contas já foi estornado.", 409));
      const baixas = await tx.financialPayment.findMany({
        where: { settlement: { offset_id: o.id }, amount: { gt: 0 } },
        select: { id: true, amount: true, reversals: { select: { amount: true } } },
        orderBy: { created_at: "asc" },
      });
      const vivas = baixas.filter(
        (b) => centavos(decToNum(b.amount) ?? 0) + b.reversals.reduce((s, r) => s + centavos(decToNum(r.amount) ?? 0), 0) > 0,
      );
      for (const b of vivas) {
        const r = await estornarBaixaSemDinheiroNaTransacao(tx, ator, b.id, motivo, `encontro:${chave}:${b.id}`);
        if (!r.ok) throw new RecusaEncontro(r);
      }
      const marcado = await tx.emporioOffset.updateMany({
        where: { id: o.id, reversed_at: null },
        data: { reversed_at: new Date(), reversal_reason: motivo, reversed_by_user_id: ator.id },
      });
      if (marcado.count === 0) throw new RecusaEncontro(fail("ALREADY_REVERSED", "Esse encontro de contas já foi estornado.", 409));
      await registrarNoHistorico(tx, ator, {
        action: o.kind === "entre_empresas" ? "encontro.estornar_entre_empresas" : "encontro.estornar",
        target_type: "encontro",
        target_id: o.id,
        summary: `Estornou o encontro de contas nº ${formatarNumero(o.number)} de ${dinheiro(decToNum(o.amount) ?? 0)}, reabrindo ${vivas.length} baixa(s): ${motivo}`,
      });
    });
    return ok({ offset_id: alvo.id, replayed: false });
  } catch (err) {
    // O perdedor da corrida com a mesma chave: o encontro já estornado é dessa chave, então é replay, não recusa.
    if (err instanceof RecusaEncontro && !err.recusa.ok && err.recusa.code === "ALREADY_REVERSED") {
      const outra = await repetida();
      if (outra) return outra;
    }
    if (err instanceof RecusaEncontro) return err.recusa;
    if (ehErroUnico(err)) {
      const outra = await repetida();
      if (outra) return outra;
    }
    throw err;
  }
}

export type EncontroView = {
  id: string;
  number: number;
  kind: string;
  company: { id: string; name: string };
  counterparty_label: string;
  amount: number;
  occurred_on: string;
  notes: string | null;
  reversed: boolean;
  reversal_reason: string | null;
  items: { entry_id: string; side: "receber" | "pagar"; label: string; amount: number }[];
};

export type FiltroDeEncontros = { company_id?: string; kind?: "cliente_fornecedor" | "entre_empresas"; from?: string; to?: string };

const AAAA_MM_DD = /^\d{4}-\d{2}-\d{2}$/;

export async function listarEncontrosAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: FiltroDeEncontros = {},
): Promise<ActionResult<{ offsets: EncontroView[] }>> {
  const neg = await exigir(db, ator, "encontro_de_contas", oQue);
  if (neg) return neg;
  const where: Prisma.EmporioOffsetWhereInput = {};
  const companyId = texto(input?.company_id);
  if (companyId) where.OR = [{ company_id: companyId }, { counterparty_company_id: companyId }];
  if (input?.kind !== undefined && input.kind !== null) {
    if (input.kind !== "cliente_fornecedor" && input.kind !== "entre_empresas") {
      return fail("VALIDATION_ERROR", "Tipo de encontro inválido.", 422, "kind");
    }
    where.kind = input.kind;
  }
  for (const campo of ["from", "to"] as const) {
    const v = input?.[campo];
    if (v !== undefined && v !== null && v !== "" && (!AAAA_MM_DD.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)))) {
      return fail("VALIDATION_ERROR", "Informe a data como AAAA-MM-DD.", 422, campo);
    }
  }
  const de = input?.from ? new Date(`${input.from}T00:00:00-03:00`) : null;
  const ate = input?.to ? new Date(`${input.to}T23:59:59.999-03:00`) : null;
  if (de || ate) where.occurred_at = { ...(de ? { gte: de } : {}), ...(ate ? { lte: ate } : {}) };

  const offsets = await db.emporioOffset.findMany({
    where,
    orderBy: { number: "desc" },
    include: {
      company: { select: { id: true, name: true } },
      counterparty_company: { select: { name: true } },
      customer: { select: { name: true } },
      supplier: { select: { name: true } },
      settlements: {
        select: {
          kind: true,
          payments: {
            where: { amount: { gt: 0 } },
            orderBy: { created_at: "asc" },
            select: {
              amount: true,
              entry: { select: { id: true, category: true, related_id: true, emporio_manual_description: true } },
            },
          },
        },
      },
    },
  });
  const vendaIds = [
    ...new Set(
      offsets.flatMap((o) =>
        o.settlements.flatMap((s) =>
          s.payments.flatMap((p) =>
            p.entry.related_id && (p.entry.category === CATEGORIA_VENDAS || p.entry.category === CATEGORIA_FRETE) ? [p.entry.related_id] : [],
          ),
        ),
      ),
    ),
  ];
  const vendas = vendaIds.length ? await db.emporioSale.findMany({ where: { id: { in: vendaIds } }, select: { id: true, number: true } }) : [];
  const numeroDaVenda = new Map(vendas.map((v) => [v.id, v.number]));
  const rotulo = (e: { category: string | null; related_id: string | null; emporio_manual_description: string | null }): string => {
    const n = e.related_id ? numeroDaVenda.get(e.related_id) : undefined;
    if (e.category === CATEGORIA_VENDAS && n !== undefined) return `Venda nº ${n}`;
    if (e.category === CATEGORIA_FRETE) return n !== undefined ? `Frete da venda nº ${n}` : "Frete de entrega";
    if (e.category === CATEGORIA_ACORDO) return "Parcela de acordo";
    return e.emporio_manual_description ?? e.category ?? "Título";
  };
  return ok({
    offsets: offsets.map((o) => ({
      id: o.id,
      number: o.number,
      kind: o.kind,
      company: o.company,
      counterparty_label:
        o.kind === "cliente_fornecedor" ? `${o.customer?.name ?? "Cliente"} e ${o.supplier?.name ?? "fornecedor"}` : (o.counterparty_company?.name ?? "Empresa do grupo"),
      amount: decToNum(o.amount) ?? 0,
      occurred_on: diaBr.format(o.occurred_at),
      notes: o.notes,
      reversed: o.reversed_at !== null,
      reversal_reason: o.reversal_reason,
      items: o.settlements.flatMap((s) =>
        s.payments.map((p) => ({ entry_id: p.entry.id, side: s.kind, label: rotulo(p.entry), amount: decToNum(p.amount) ?? 0 })),
      ),
    })),
  });
}
