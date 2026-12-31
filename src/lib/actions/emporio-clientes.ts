import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { ok, fail, type ActionResult } from "@/lib/actions/types";
import type { EmporioCustomer, Prisma } from "@/generated/prisma/client";
import { lojasDoAtor, type Ator } from "@/lib/actions/emporio-catalogo";
import { temEncargosOuDesconto } from "@/lib/emporio/baixas";
import { formatarNumero } from "@/lib/emporio/numeracao";
import { hojeEmBrasilia } from "@/lib/emporio/cartao";
import { fimDeHojeEmBrasilia } from "@/lib/emporio/data-da-baixa";
import { ehDataCalendario, inicioDoDiaEmSaoPaulo } from "@/lib/dia-calendario";
import { entradasAbertas, listarFiadoAction } from "@/lib/actions/emporio-caixa";
import { CATEGORIA_VENDAS } from "@/lib/actions/emporio-vendas";
import type { RecebimentoView } from "@/lib/actions/emporio-financeiro";
import { lerTermo, ondeBuscaCliente, paginaValida, type ResultadoDaBusca } from "@/lib/emporio/busca-de-cadastro";
import { clienteEscolhidoDe, type ClienteDaBusca } from "@/lib/emporio/cliente-escolhido";
import { CONSUMIDOR_FINAL, conferirCadastro, type CadastroDoContato } from "@/lib/contatos/cadastro";
import {
  enderecoCompleto, enderecoDeEntregaDe, enderecoPrincipalDe, faltaNoCadastro, recusaDocumentoRepetido,
  type EnderecoDoPedido,
} from "@/lib/emporio/cliente-cadastro";
import { faltaNoClienteParaEntrega, linhaDoEndereco } from "@/lib/emporio/pedido-para-entrega";
import { exigir, exigirUma } from "@/lib/emporio/papel";
import { diferencas, registrarNoHistorico } from "@/lib/emporio/historico";

/**
 * O cliente do Empório (`EmporioCustomer`), separado dos Contatos da fazenda.
 * O formato dos campos é de `conferirCadastro`; o que é obrigatório por tipo é
 * de `faltaNoCadastro` (PF: nome e telefone; PJ: mais CNPJ e endereço principal).
 * O "Consumidor final" é o cliente fixo de quem não quer se identificar.
 */

export type ClienteInput = CadastroDoContato & { name?: string | null; notes?: string | null };

export type ClienteView = {
  id: string;
  name: string;
  person_kind: "pf" | "pj" | null;
  document: string | null;
  phone: string | null;
  state_registration: string | null;
  birth_date: string | null;
  responsible_name: string | null;
  address_zip: string | null;
  address_street: string | null;
  address_number: string | null;
  address_complement: string | null;
  address_district: string | null;
  city: string | null;
  address_state: string | null;
  delivery_zip: string | null;
  delivery_street: string | null;
  delivery_number: string | null;
  delivery_complement: string | null;
  delivery_district: string | null;
  delivery_city: string | null;
  delivery_state: string | null;
  notes: string | null;
  archived: boolean;
  /** Falta algo do que `faltaNoCadastro` exige para o tipo (o migrado só com nome, por exemplo). */
  incomplete: boolean;
  /** O Consumidor final: fixo, não edita nem arquiva. */
  fixed: boolean;
};

export const RECUSA_CONSUMIDOR_FINAL = "O Consumidor final é fixo e não pode ser editado nem arquivado.";
const NAO_ACHADO = () => fail("NOT_FOUND", "Cliente não encontrado.", 404);

/** Os campos do cadastro que a edição trata como "ausente = mantém, nulo = limpa". */
const CAMPOS = [
  "name", "person_kind", "document", "phone", "state_registration", "birth_date", "responsible_name",
  "address_zip", "address_street", "address_number", "address_complement", "address_district", "city", "address_state",
  "delivery_zip", "delivery_street", "delivery_number", "delivery_complement", "delivery_district", "delivery_city",
  "delivery_state",
] as const;

const ROTULOS: Record<string, string> = {
  name: "Nome",
  phone: "Telefone",
  city: "Cidade",
  notes: "Observações",
  person_kind: "Tipo de pessoa",
  document: "CPF/CNPJ",
  state_registration: "Inscrição estadual",
  birth_date: "Nascimento",
  responsible_name: "Responsável",
  address_zip: "CEP",
  address_street: "Rua",
  address_number: "Número",
  address_complement: "Complemento",
  address_district: "Bairro",
  address_state: "UF",
  delivery_zip: "CEP de entrega",
  delivery_street: "Rua de entrega",
  delivery_number: "Número de entrega",
  delivery_complement: "Complemento de entrega",
  delivery_district: "Bairro de entrega",
  delivery_city: "Cidade de entrega",
  delivery_state: "UF de entrega",
};

// O Histórico não se apaga: dado pessoal entra só como "informado".
const mascarar = (v: unknown) => (v ? "informado" : null);
const PESSOAIS = { document: mascarar, phone: mascarar, birth_date: mascarar };

const ehUnico = (e: unknown) => (e as { code?: unknown })?.code === "P2002";
const textoOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export function serializarCliente(c: EmporioCustomer): ClienteView {
  const view: Omit<ClienteView, "incomplete"> = {
    id: c.id,
    name: c.name,
    person_kind: c.person_kind,
    document: c.document,
    phone: c.phone,
    state_registration: c.state_registration,
    birth_date: c.birth_date ? c.birth_date.toISOString().slice(0, 10) : null,
    responsible_name: c.responsible_name,
    address_zip: c.address_zip,
    address_street: c.address_street,
    address_number: c.address_number,
    address_complement: c.address_complement,
    address_district: c.address_district,
    city: c.city,
    address_state: c.address_state,
    delivery_zip: c.delivery_zip,
    delivery_street: c.delivery_street,
    delivery_number: c.delivery_number,
    delivery_complement: c.delivery_complement,
    delivery_district: c.delivery_district,
    delivery_city: c.delivery_city,
    delivery_state: c.delivery_state,
    notes: c.notes,
    archived: c.archived_at !== null,
    fixed: c.system_key !== null,
  };
  return { ...view, incomplete: faltaNoCadastro({ ...view, system_key: c.system_key }) !== null };
}

function paraBanco(dados: CadastroDoContato): Record<string, unknown> {
  const { birth_date, ...resto } = dados;
  return {
    ...resto,
    ...(birth_date !== undefined
      ? { birth_date: birth_date ? new Date(`${birth_date}T00:00:00.000Z`) : null }
      : {}),
  };
}

/** Os campos que `faltaNoCadastro` lê, a partir dos dados conferidos (ausente vira nulo). */
function paraConferir(d: CadastroDoContato) {
  return {
    name: d.name ?? null,
    person_kind: d.person_kind ?? null,
    phone: d.phone ?? null,
    document: d.document ?? null,
    address_zip: d.address_zip ?? null,
    address_street: d.address_street ?? null,
    address_number: d.address_number ?? null,
    address_complement: d.address_complement ?? null,
    address_district: d.address_district ?? null,
    city: d.city ?? null,
    address_state: d.address_state ?? null,
  };
}

/**
 * Quem já usa o documento entre os clientes da conta. Conta os arquivados: o
 * índice único não os ignora, e a recusa precisa dizer onde o cliente está.
 */
async function documentoRepetido(
  db: TenantPrismaClient,
  documento: string,
  selfId: string | null,
): Promise<ActionResult<never> | null> {
  const c = await db.emporioCustomer.findFirst({
    where: { document: documento, ...(selfId ? { id: { not: selfId } } : {}) },
    select: { name: true, archived_at: true },
  });
  return c ? recusaDocumentoRepetido("cliente", { name: c.name, archived: c.archived_at !== null }, documento) : null;
}

export async function cadastrarClienteAction(
  db: TenantPrismaClient,
  ator: Ator,
  input: ClienteInput,
): Promise<ActionResult<ClienteView>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "cadastrar um cliente");
  if (neg) return neg;

  const conf = conferirCadastro(input);
  if (!conf.ok) return fail("VALIDATION_ERROR", conf.message, 422, conf.field);
  const falta = faltaNoCadastro(paraConferir(conf.dados));
  if (falta) return fail("VALIDATION_ERROR", falta.message, 422, falta.field);
  const documento = conf.dados.document ?? null;

  if (documento) {
    const rep = await documentoRepetido(db, documento, null);
    if (rep) return rep;
  }

  try {
    const cliente = await db.$transaction(async (tx) => {
      const criado = await tx.emporioCustomer.create({
        data: scoped({
          ...paraBanco(conf.dados),
          name: conf.dados.name as string,
          notes: textoOuNulo(input.notes),
        }) as Prisma.EmporioCustomerUncheckedCreateInput,
      });
      await registrarNoHistorico(tx, ator, {
        action: "cliente.cadastrar",
        target_type: "cliente",
        target_id: criado.id,
        summary: `Cadastrou o cliente ${criado.name}`,
      });
      return criado;
    });
    return ok(serializarCliente(cliente));
  } catch (e) {
    // Dois balcões com o mesmo documento ao mesmo tempo: o índice único decide.
    if (documento && ehUnico(e)) {
      const rep = await documentoRepetido(db, documento, null);
      if (rep) return rep;
    }
    throw e;
  }
}

/**
 * Edita o cadastro (inclusive o do cliente migrado, só com nome). Mescla o
 * guardado com o que veio (ausente = mantém, nulo = limpa) e confere o
 * RESULTADO: formato e o que o tipo exige. Só se grava o cadastro completo.
 */
export async function editarClienteAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  input: Partial<ClienteInput>,
): Promise<ActionResult<ClienteView>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "editar um cliente");
  if (neg) return neg;

  const atual = await db.emporioCustomer.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADO();
  if (atual.system_key) return fail("VALIDATION_ERROR", RECUSA_CONSUMIDOR_FINAL, 422);
  if (atual.archived_at) {
    return fail("VALIDATION_ERROR", "Esse cliente está arquivado: desarquive em Clientes antes de editar.", 422);
  }

  const guardado = serializarCliente(atual) as unknown as Record<string, string | null>;
  const entrada = input as unknown as Record<string, string | null | undefined>;
  const mesclado: Record<string, string | null> = {};
  for (const k of CAMPOS) mesclado[k] = k in entrada ? (entrada[k] ?? null) : guardado[k];

  const conf = conferirCadastro(mesclado as CadastroDoContato);
  if (!conf.ok) return fail("VALIDATION_ERROR", conf.message, 422, conf.field);
  const falta = faltaNoCadastro(paraConferir(conf.dados));
  if (falta) return fail("VALIDATION_ERROR", falta.message, 422, falta.field);
  const documento = conf.dados.document ?? null;

  if (documento) {
    const rep = await documentoRepetido(db, documento, id);
    if (rep) return rep;
  }

  const dados: Record<string, unknown> = { ...paraBanco(conf.dados) };
  if ("notes" in entrada) dados.notes = textoOuNulo(entrada.notes);

  try {
    const cliente = await db.$transaction(async (tx) => {
      const novo = await tx.emporioCustomer.update({ where: { id }, data: dados as Prisma.EmporioCustomerUncheckedUpdateInput });
      await registrarNoHistorico(tx, ator, {
        action: "cliente.editar",
        target_type: "cliente",
        target_id: id,
        summary: `Editou o cliente ${novo.name}`,
        changes: diferencas(guardado, serializarCliente(novo) as unknown as Record<string, unknown>, ROTULOS, PESSOAIS),
      });
      return novo;
    });
    return ok(serializarCliente(cliente));
  } catch (e) {
    if (documento && ehUnico(e)) {
      const rep = await documentoRepetido(db, documento, id);
      if (rep) return rep;
    }
    throw e;
  }
}

export type ClienteLinha = Pick<ClienteView, "id" | "name" | "person_kind" | "document" | "phone" | "incomplete" | "fixed" | "archived">;

export type ClienteFichaView = ClienteView & {
  /**
   * `em_aberto`: fiado, cheques em carteira e boletos abertos; `vencido`: a parte disso com data antes de hoje;
   * `recebido`: tudo o que o cliente já pagou (ver `leituraFinanceiraDoCliente`). Todos nas lojas que o ator vê.
   */
  resumo: {
    total_comprado: number;
    ultima_compra_em: string | null;
    vendas_ativas: number;
    em_aberto: number;
    vencido: number;
    recebido: number;
    /** Q386: quanto do `recebido` é crédito do franqueado (vendas não canceladas da regra do crédito cobrado, líquido das devoluções). Zero sem crédito. */
    credito_franqueado: number;
  };
  vendas: {
    id: string;
    numero: string;
    sold_at: string;
    loja: string;
    situacao: "ativa" | "cancelada" | "trocada" | "devolvida";
    total: number;
    formas: string[];
    vendedor: string | null;
    itens: { produto: string; apresentacao: string | null; quantity: number; total: number }[];
  }[];
  orcamentos: { id: string; numero: string; created_at: string; loja: string; valor: number; situacao: "aberto" | "vencido" | "faturado" }[];
};

const POR_PAGINA_PADRAO = 50;
const POR_PAGINA_MAXIMO = 100;
const VENDAS_NA_FICHA = 100;
const ORCAMENTOS_NA_FICHA = 50;

/**
 * A lista de clientes: o Consumidor final primeiro, depois por nome. `q` casa o
 * nome sem acento; sem `arquivados`, só os ativos.
 */
export async function listarClientesAction(
  db: TenantPrismaClient,
  ator: Ator,
  f: { q?: string; arquivados?: boolean; pagina?: number; por_pagina?: number },
): Promise<ActionResult<{ itens: ClienteLinha[]; total: number; pagina: number; por_pagina: number; poucos_digitos: boolean }>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "dinheiro"], "ver os clientes");
  if (neg) return neg;

  const porPagina = Math.min(POR_PAGINA_MAXIMO, Math.max(1, Math.floor(Number(f.por_pagina) || POR_PAGINA_PADRAO)));
  const pagina = paginaValida(f.pagina);
  const termo = lerTermo(f.q);
  if (termo.modo === "poucos_digitos") return ok({ itens: [], total: 0, pagina, por_pagina: porPagina, poucos_digitos: true });
  const where: Prisma.EmporioCustomerWhereInput = {
    ...(f.arquivados ? {} : { archived_at: null }),
    ...ondeBuscaCliente(termo),
  };

  const total = await db.emporioCustomer.count({ where });
  // O Consumidor final (um por conta) abre a primeira página; os demais seguem por nome.
  const fixos = pagina === 1 ? await db.emporioCustomer.findMany({ where: { ...where, system_key: { not: null } }, orderBy: { name: "asc" } }) : [];
  const jaFixos = (await db.emporioCustomer.count({ where: { ...where, system_key: { not: null } } }));
  const pular = pagina === 1 ? 0 : (pagina - 1) * porPagina - jaFixos;
  const resto = await db.emporioCustomer.findMany({
    where: { ...where, system_key: null },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: pular,
    take: porPagina - fixos.length,
  });
  const itens = [...fixos, ...resto].map((c) => {
    const v = serializarCliente(c);
    return {
      id: v.id, name: v.name, person_kind: v.person_kind, document: v.document, phone: v.phone,
      incomplete: v.incomplete, fixed: v.fixed, archived: v.archived,
    };
  });
  return ok({ itens, total, pagina, por_pagina: porPagina, poucos_digitos: false });
}

const BUSCA_POR_PAGINA_PADRAO = 20;
const BUSCA_POR_PAGINA_MAXIMO = 50;

/**
 * A busca do balcão: ativos, sem o Consumidor final (a tela o fixa no topo), por nome, CPF/CNPJ ou
 * telefone, com a última compra de cada um nas lojas do ator. Por `id`, ignora `q` e devolve 0 ou 1
 * ativo, o Consumidor final inclusive.
 */
export async function buscarClientesAction(
  db: TenantPrismaClient,
  ator: Ator,
  f: { q?: string; id?: string; pagina?: number; por_pagina?: number },
): Promise<ActionResult<ResultadoDaBusca<ClienteDaBusca>>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "dinheiro"], "buscar um cliente");
  if (neg) return neg;

  const porPagina = Math.min(BUSCA_POR_PAGINA_MAXIMO, Math.max(1, Math.floor(Number(f.por_pagina) || BUSCA_POR_PAGINA_PADRAO)));
  const pagina = paginaValida(f.pagina);

  let linhas: EmporioCustomer[];
  let total: number;
  if (f.id) {
    linhas = await db.emporioCustomer.findMany({ where: { id: f.id, archived_at: null } });
    total = linhas.length;
  } else {
    const termo = lerTermo(f.q);
    if (termo.modo === "poucos_digitos") return ok({ itens: [], total: 0, pagina, por_pagina: porPagina, poucos_digitos: true });
    const where: Prisma.EmporioCustomerWhereInput = { archived_at: null, system_key: null, ...ondeBuscaCliente(termo) };
    total = await db.emporioCustomer.count({ where });
    linhas = await db.emporioCustomer.findMany({
      where,
      orderBy: [{ name_busca: "asc" }, { id: "asc" }],
      skip: (pagina - 1) * porPagina,
      take: porPagina,
    });
  }

  const ultimas = await ultimaCompraDosClientes(db, ator, linhas.map((c) => c.id));
  const itens: ClienteDaBusca[] = linhas.map((c) => ({
    ...clienteEscolhidoDe(serializarCliente(c)),
    ultima_compra: ultimas.get(c.id) ?? null,
  }));
  return ok({ itens, total, pagina: f.id ? 1 : pagina, por_pagina: porPagina, poucos_digitos: false });
}

/** Duas consultas para a página inteira: a data mais recente de cada cliente, depois as vendas desses pares. */
async function ultimaCompraDosClientes(
  db: TenantPrismaClient,
  ator: Ator,
  ids: string[],
): Promise<Map<string, { em: string; valor: number }>> {
  const resultado = new Map<string, { em: string; valor: number }>();
  if (ids.length === 0) return resultado;
  const visiveis = await lojasDoAtor(db, ator);
  const base = { status: "concluida" as const, ...(visiveis ? { establishment_id: { in: [...visiveis] } } : {}) };
  const maximas = await db.emporioSale.groupBy({
    by: ["customer_id"],
    where: { customer_id: { in: ids }, ...base },
    _max: { sold_at: true },
  });
  const pares = maximas.flatMap((m: { customer_id: string | null; _max: { sold_at: Date | null } }) =>
    m.customer_id && m._max.sold_at ? [{ customer_id: m.customer_id, sold_at: m._max.sold_at }] : [],
  );
  if (pares.length === 0) return resultado;
  const vendas = await db.emporioSale.findMany({
    where: { ...base, OR: pares },
    select: { customer_id: true, sold_at: true, net_amount: true },
    orderBy: { id: "desc" },
  });
  for (const v of vendas) {
    if (v.customer_id && !resultado.has(v.customer_id)) {
      resultado.set(v.customer_id, { em: v.sold_at.toISOString(), valor: Number(v.net_amount) });
    }
  }
  return resultado;
}

/** Lê um cliente: o cadastro e o histórico de compras (vendas e orçamentos das lojas do ator). */
export async function lerClienteAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
): Promise<ActionResult<ClienteFichaView>> {
  return lerFicha(db, ator, id, VENDAS_NA_FICHA);
}

export type OpcaoDeEndereco = { endereco: EnderecoDoPedido; linha: string | null; completo: boolean };
export type OpcoesDeEntregaView = {
  customer_id: string;
  fixed: boolean;
  falta_no_cliente: { code: string; message: string } | null;
  principal: OpcaoDeEndereco;
  cadastro_entrega: OpcaoDeEndereco | null;
};

/** O que a tela do pedido para entrega oferece: o endereço principal, o de entrega do cadastro (se houver) e o que falta no cliente. */
export async function lerOpcoesDeEntregaDoClienteAction(
  db: TenantPrismaClient,
  ator: Ator,
  customerId: string,
): Promise<ActionResult<OpcoesDeEntregaView>> {
  const neg = await exigir(db, ator, "vendedor_da_loja", "ver o endereço de entrega de um cliente");
  if (neg) return neg;
  const id = typeof customerId === "string" ? customerId.trim() : "";
  const c = id ? await db.emporioCustomer.findFirst({ where: { id } }) : null;
  if (!c) return NAO_ACHADO();

  const opcao = (e: EnderecoDoPedido): OpcaoDeEndereco => ({ endereco: e, linha: linhaDoEndereco(e), completo: enderecoCompleto(e) });
  const entrega = enderecoDeEntregaDe(c);
  const falta = faltaNoClienteParaEntrega(c);
  return ok({
    customer_id: c.id,
    fixed: c.system_key === CONSUMIDOR_FINAL.system_key,
    falta_no_cliente: falta ? { code: falta.code, message: falta.message } : null,
    principal: opcao(enderecoPrincipalDe(c)),
    cadastro_entrega: entrega ? opcao(entrega) : null,
  });
}

const centavos = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const diaIso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * O lado financeiro do cliente (Q347), nas lojas que o ator vê.
 *
 * Em aberto: fiado aberto (o saldo de cada lançamento, parcelas de acordo inclusive), cheques em
 * carteira (recebido ou depositado) e boletos abertos. Vencido: a parte disso com data antes de hoje,
 * SEM o que tem recebimento agendado (data de hoje em diante): dívida já vencida com recebimento
 * agendado sai do Vencido e fica só no Em aberto, com o selo Agendado (Q385).
 * Recebido: os pagamentos da venda em dinheiro, PIX e cartão (na data da venda), os recebimentos de
 * fiado, os boletos pagos e os cheques compensados; cheque em carteira ou devolvido não conta, venda
 * cancelada não conta, e a devolução em dinheiro abate. `itens` é a lista dos recebimentos (o cheque
 * entra em qualquer situação, mas só o compensado soma).
 */
async function leituraFinanceiraDoCliente(
  db: TenantPrismaClient,
  ator: Ator,
  customerId: string,
): Promise<{ emAbertoCent: number; vencidoCent: number; recebidoCent: number; itens: RecebimentoView[]; vendasEmAberto: Set<string> }> {
  const visiveis = await lojasDoAtor(db, ator);
  const daLoja = visiveis ? { establishment_id: { in: [...visiveis] } } : {};
  const hoje = hojeEmBrasilia();
  const fimDeHoje = fimDeHojeEmBrasilia();
  const agendado = (quando: Date | null) => quando !== null && quando.getTime() >= fimDeHoje.getTime();
  const nome = { select: { name: true } };
  const vendaViva = { status: "concluida" as const };

  const fiado = await listarFiadoAction(db, ator, { customer_id: customerId });
  const [cheques, boletos, pagamentos, fiados, devolucoes, estornos] = await Promise.all([
    db.emporioCheck.findMany({
      // O cheque do fiado não tem venda (sale_id nulo): entra; o da venda cancelada continua de fora.
      where: { customer_id: customerId, OR: [{ sale: vendaViva }, { sale_id: null }], ...daLoja },
      include: { establishment: nome, sale: { select: { number: true } } },
    }),
    db.emporioBoleto.findMany({
      where: { customer_id: customerId, status: { in: ["aberto", "pago"] }, sale: vendaViva, ...daLoja },
      include: { establishment: nome, sale: { select: { number: true } } },
    }),
    db.emporioSalePayment.findMany({
      where: {
        kind: { in: ["dinheiro", "pix", "debito", "credito_vista", "credito_parcelado"] },
        sale: { customer_id: customerId, ...vendaViva, ...daLoja },
      },
      include: { sale: { select: { id: true, number: true, sold_at: true, establishment_id: true, establishment: nome } } },
    }),
    db.cashMovement.findMany({
      where: {
        origin: "recebimento_fiado",
        direction: "entrada",
        financial_payment: { entry: { emporio_customer_id: customerId, ...daLoja } },
        OR: [{ sale_id: null }, { sale: vendaViva }],
      },
      include: {
        sale: { select: { number: true } },
        financial_payment: {
          select: {
            id: true,
            settlement_id: true,
            reversed_at: true,
            amount: true,
            interest_amount: true,
            fine_amount: true,
            other_charges_amount: true,
            discount_amount: true,
            reversals: { select: { amount: true } },
            entry: { select: { establishment_id: true, establishment: nome } },
          },
        },
      },
    }),
    db.emporioSaleReturn.findMany({
      where: { refund_kind: "dinheiro", sale: { customer_id: customerId, ...vendaViva, ...daLoja } },
      include: { sale: { select: { number: true, establishment_id: true, establishment: nome, franchisee_credit_charged: true } } },
    }),
    // Entrega 2a: o estorno de um recebimento de fiado devolve o dinheiro (saída) e abate do Recebido.
    db.cashMovement.findMany({
      where: {
        origin: "estorno_baixa",
        direction: "saida",
        financial_payment: { entry: { emporio_customer_id: customerId, ...daLoja } },
        OR: [{ sale_id: null }, { sale: vendaViva }],
      },
      include: {
        sale: { select: { number: true } },
        financial_payment: { select: { entry: { select: { establishment_id: true, establishment: nome } } } },
      },
    }),
  ]);
  // Quantas baixas cada liquidação de recebimento reúne (a de uma só não oferece "Estornar liquidação").
  const idsDeLiquidacao = [...new Set(fiados.flatMap((m) => (m.financial_payment?.settlement_id ? [m.financial_payment.settlement_id] : [])))];
  const baixasPorLiquidacao = new Map(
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

  const doCliente = { customer_id: customerId };
  const itens: RecebimentoView[] = [
    ...pagamentos.map((p): RecebimentoView => ({
      id: p.id,
      kind: p.kind === "dinheiro" ? "dinheiro" : p.kind === "pix" ? "pix" : "cartao",
      occurred_on: diaIso(inicioDoDiaEmSaoPaulo(p.sale.sold_at)),
      ...doCliente,
      customer_name: null,
      sale_id: p.sale.id,
      sale_number: p.sale.number,
      establishment_id: p.sale.establishment_id,
      establishment_name: p.sale.establishment.name,
      amount: Number(p.amount),
      entry_amount: Number(p.amount),
      scheduled: false,
    })),
    ...fiados.map((m): RecebimentoView => {
      const e = m.financial_payment?.entry;
      return {
        id: m.id,
        kind: "fiado",
        occurred_on: diaIso(inicioDoDiaEmSaoPaulo(m.occurred_at)),
        ...doCliente,
        customer_name: null,
        sale_id: m.sale_id,
        sale_number: m.sale?.number ?? null,
        establishment_id: e?.establishment_id ?? null,
        establishment_name: e?.establishment?.name ?? null,
        amount: Number(m.amount),
        entry_amount: Number(m.amount),
        scheduled: agendado(m.occurred_at),
        payment_id: m.financial_payment?.id,
        reversible: m.financial_payment
          ? (centavos(Number(m.financial_payment.amount)) +
              m.financial_payment.reversals.reduce((s, r) => s + centavos(Number(r.amount)), 0)) /
            100
          : 0,
        reversal_must_be_whole: m.financial_payment ? temEncargosOuDesconto(m.financial_payment) : false,
        discount_amount: centavos(Number(m.financial_payment?.discount_amount ?? 0)) / 100,
        charges_amount:
          (centavos(Number(m.financial_payment?.interest_amount ?? 0)) +
            centavos(Number(m.financial_payment?.fine_amount ?? 0)) +
            centavos(Number(m.financial_payment?.other_charges_amount ?? 0))) /
          100,
        settlement_id: m.financial_payment?.settlement_id ?? null,
        settlement_count: m.financial_payment?.settlement_id ? (baixasPorLiquidacao.get(m.financial_payment.settlement_id) ?? 1) : 1,
        reversed: m.financial_payment?.reversed_at != null,
      };
    }),
    ...estornos.map((m): RecebimentoView => {
      const e = m.financial_payment?.entry;
      return {
        id: m.id,
        kind: "estorno",
        occurred_on: diaIso(inicioDoDiaEmSaoPaulo(m.occurred_at)),
        ...doCliente,
        customer_name: null,
        sale_id: m.sale_id,
        sale_number: m.sale?.number ?? null,
        establishment_id: e?.establishment_id ?? null,
        establishment_name: e?.establishment?.name ?? null,
        // Linha negativa, como a devolução: a lista soma o mesmo que o cartão Recebido.
        amount: -Number(m.amount),
        entry_amount: -Number(m.amount),
        scheduled: agendado(m.occurred_at),
        reason: m.notes,
      };
    }),
    ...boletos
      .filter((b) => b.status === "pago" && b.paid_on)
      .map((b): RecebimentoView => ({
        id: b.id,
        kind: "boleto",
        occurred_on: diaIso(b.paid_on as Date),
        ...doCliente,
        customer_name: null,
        sale_id: b.sale_id,
        sale_number: b.sale.number,
        establishment_id: b.establishment_id,
        establishment_name: b.establishment.name,
        amount: Number(b.paid_amount ?? b.amount),
        entry_amount: Number(b.paid_amount ?? b.amount),
        // O dia em que o dinheiro caiu (`paid_on`, o mesmo da linha) decide; `paid_at` é o instante do registro.
        scheduled: b.paid_on ? b.paid_on.getTime() > hoje.getTime() : agendado(b.paid_at),
      })),
    ...cheques.map((c): RecebimentoView => ({
      id: c.id,
      kind: "cheque",
      occurred_on: diaIso(inicioDoDiaEmSaoPaulo(c.cleared_at ?? c.returned_at ?? c.deposited_at ?? c.created_at)),
      ...doCliente,
      customer_name: null,
      sale_id: c.sale_id,
      sale_number: c.sale?.number ?? null,
      establishment_id: c.establishment_id,
      establishment_name: c.establishment.name,
      amount: Number(c.amount),
      entry_amount: Number(c.amount),
      check_status: c.status,
      scheduled: c.status === "compensado" && agendado(c.cleared_at),
    })),
    // A devolução em dinheiro entra como linha negativa, para a lista somar o mesmo que o cartão Recebido.
    ...devolucoes.map((d): RecebimentoView => ({
      id: d.id,
      kind: "devolucao",
      occurred_on: diaIso(inicioDoDiaEmSaoPaulo(d.returned_at)),
      ...doCliente,
      customer_name: null,
      sale_id: d.sale_id,
      sale_number: d.sale.number,
      establishment_id: d.sale.establishment_id,
      establishment_name: d.sale.establishment.name,
      // Venda da regra do crédito cobrado (Q504): o cliente recebe o item mais a parte do crédito do franqueado (Q379).
      // Venda da Q490 (crédito pago pela loja): só o valor dos itens. A devolução herda a regra da venda.
      amount: -(centavos(Number(d.amount)) + (d.sale.franchisee_credit_charged ? centavos(Number(d.franchisee_credit)) : 0)) / 100,
      entry_amount: -(centavos(Number(d.amount)) + (d.sale.franchisee_credit_charged ? centavos(Number(d.franchisee_credit)) : 0)) / 100,
      scheduled: false,
    })),
  ];
  itens.sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.id.localeCompare(a.id));

  const recebidoCent = itens
    .filter((i) => !i.scheduled && (i.kind !== "cheque" || i.check_status === "compensado"))
    .reduce((s, i) => s + centavos(i.amount), 0);

  const hojeIso = diaIso(hoje);
  const doFiado = fiado.ok ? fiado.data[0] : undefined;
  const carteira = cheques.filter((c) => c.status === "recebido" || c.status === "reapresentado" || c.status === "depositado");
  const abertos = boletos.filter((b) => b.status === "aberto");
  // Q375: o recebimento com data futura ainda não caiu: segue no Em aberto até o dia chegar. O fiado
  // agendado já saiu do `owed` (a conta quita na gravação), e o cheque e o boleto saíram da carteira.
  const agendadoCent = itens.filter((i) => i.scheduled).reduce((s, i) => s + centavos(i.amount), 0);
  const emAbertoCent =
    agendadoCent +
    centavos(doFiado?.owed ?? 0) +
    carteira.reduce((s, c) => s + centavos(Number(c.amount)), 0) +
    abertos.reduce((s, b) => s + centavos(Number(b.amount)), 0);
  const vencidoCent =
    centavos(doFiado?.overdue_amount ?? 0) +
    carteira.filter((c) => c.good_for !== null && diaIso(c.good_for) < hojeIso).reduce((s, c) => s + centavos(Number(c.amount)), 0) +
    abertos.filter((b) => diaIso(b.due_on) < hojeIso).reduce((s, b) => s + centavos(Number(b.amount)), 0);
  // As vendas com algo na mesma noção de "em aberto" acima: fiado com saldo, cheque em carteira, boleto
  // aberto e recebimento agendado (Q375/Q385). Serve à Q386: o crédito do franqueado só entra no Recebido
  // quando nada da venda está em aberto.
  const vendasEmAberto = new Set<string>();
  for (const e of doFiado?.entries ?? []) if (e.sale_id && e.open > 0) vendasEmAberto.add(e.sale_id);
  for (const c of carteira) if (c.sale_id) vendasEmAberto.add(c.sale_id);
  for (const b of abertos) vendasEmAberto.add(b.sale_id);
  for (const i of itens) if (i.scheduled && i.sale_id) vendasEmAberto.add(i.sale_id);
  return { emAbertoCent, vencidoCent, recebidoCent, itens, vendasEmAberto };
}

/**
 * Os recebimentos do cliente, do mais recente ao mais antigo, nas lojas que o ator vê. `before` é o dia
 * (AAAA-MM-DD) de corte: só vêm os de antes dele. `next_before` é o dia do último item mais o id dele
 * (AAAA-MM-DD_id), para a página seguinte não perder os do mesmo dia; nulo quando não há mais.
 */
export async function listarRecebimentosDoClienteAction(
  db: TenantPrismaClient,
  ator: Ator,
  customerId: string,
  opts: { before?: string; limit?: number } = {},
): Promise<ActionResult<{ items: RecebimentoView[]; next_before: string | null }>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "dinheiro"], "ver os recebimentos de um cliente");
  if (neg) return neg;
  // O cursor é o dia (AAAA-MM-DD) ou o dia mais o id do último item (AAAA-MM-DD_id), que desempata o mesmo dia.
  const antes = typeof opts?.before === "string" && opts.before ? opts.before : null;
  const [antesDia, antesId] = antes ? antes.split("_") : [null, null];
  if (antes && (!ehDataCalendario(antesDia as string) || antes.split("_").length > 2)) {
    return fail("VALIDATION_ERROR", "Informe uma data válida (AAAA-MM-DD).", 422, "before");
  }
  const limite = opts?.limit;
  if (limite !== undefined && limite !== null && !(Number.isInteger(limite) && limite >= 1 && limite <= 100)) {
    return fail("VALIDATION_ERROR", "O limite é um número inteiro de 1 a 100.", 422, "limit");
  }
  const id = typeof customerId === "string" ? customerId.trim() : "";
  const c = id ? await db.emporioCustomer.findFirst({ where: { id }, select: { id: true, name: true } }) : null;
  if (!c) return NAO_ACHADO();

  const { itens } = await leituraFinanceiraDoCliente(db, ator, c.id);
  // A lista já vem em (dia, id) decrescente: o corte é "depois do cursor" nessa mesma ordem.
  const restantes = antesDia
    ? itens.filter((i) => i.occurred_on < antesDia || (typeof antesId === "string" && i.occurred_on === antesDia && i.id < antesId))
    : itens;
  // C32, A7: só o fiado tem baixa com encargos; as outras linhas saem com false e zero.
  const pagina = restantes
    .slice(0, limite ?? 20)
    .map((i) => ({ reversal_must_be_whole: false, discount_amount: 0, charges_amount: 0, ...i, customer_name: c.name }));
  const ultimo = pagina[pagina.length - 1];
  return ok({
    items: pagina,
    next_before: restantes.length > pagina.length && ultimo ? `${ultimo.occurred_on}_${ultimo.id}` : null,
  });
}

/** A ficha com o limite de vendas listadas à vista: o resumo NUNCA depende dele (vale para todas as vendas). */
export async function lerFicha(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  limiteDeVendas: number,
): Promise<ActionResult<ClienteFichaView>> {
  const neg = await exigirUma(db, ator, ["vendedor_da_loja", "dinheiro"], "ver um cliente");
  if (neg) return neg;
  const c = await db.emporioCustomer.findFirst({ where: { id } });
  if (!c) return NAO_ACHADO();

  const visiveis = await lojasDoAtor(db, ator);
  const daLoja = visiveis ? { establishment_id: { in: [...visiveis] } } : {};

  const vendas = await db.emporioSale.findMany({
    where: { customer_id: id, ...daLoja },
    orderBy: [{ sold_at: "desc" }, { id: "desc" }],
    take: limiteDeVendas,
    include: {
      establishment: { select: { name: true } },
      seller: { select: { name: true } },
      payments: { select: { kind: true }, orderBy: { created_at: "asc" } },
      items: { include: { emporio_product: { select: { product: { select: { name: true } } } }, presentation: { select: { name: true } } } },
      returns: { select: { amount: true, exchange_sale: { select: { id: true } } } },
    },
  });
  const orcamentos = await db.emporioQuote.findMany({
    where: { customer_id: id, ...daLoja },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    take: ORCAMENTOS_NA_FICHA,
    include: { establishment: { select: { name: true } } },
  });
  // O resumo vale para TODAS as vendas do cliente nas lojas visíveis, não só as listadas.
  const concluidas = { customer_id: id, status: "concluida" as const, ...daLoja };
  const vendido = await db.emporioSale.aggregate({ where: concluidas, _sum: { net_amount: true }, _max: { sold_at: true } });
  const devolvido = await db.emporioSaleReturn.aggregate({ where: { sale: concluidas }, _sum: { amount: true } });
  const ativas = await db.emporioSale.count({ where: { ...concluidas, returns: { none: {} } } });

  const linhas: ClienteFichaView["vendas"] = vendas.map((v) => {
    const situacao: ClienteFichaView["vendas"][number]["situacao"] =
      v.status === "cancelada" ? "cancelada"
        : v.returns.some((r) => r.exchange_sale) ? "trocada"
          : v.returns.length > 0 ? "devolvida"
            : "ativa";
    return {
      id: v.id,
      numero: formatarNumero(v.number),
      sold_at: v.sold_at.toISOString(),
      loja: v.establishment.name,
      situacao,
      total: Number(v.net_amount),
      formas: [...new Set(v.payments.map((p) => p.kind as string))],
      vendedor: v.seller?.name ?? null,
      itens: v.items.map((i) => ({
        produto: i.emporio_product.product.name,
        apresentacao: i.presentation.name ?? null,
        quantity: Number(i.quantity),
        total: Number(i.total),
      })),
    };
  });

  const hojeMs = hojeEmBrasilia().getTime();
  const financeiro = await leituraFinanceiraDoCliente(db, ator, id);
  // Q386: o crédito do franqueado que está dentro do Recebido: o das vendas concluídas da regra do crédito cobrado (Q504) sem nada em aberto
  // (fiado, boleto, cheque ou agendado), menos o que foi devolvido dessas mesmas vendas.
  const comCredito = await db.emporioSale.findMany({ where: { ...concluidas, franchisee_credit: { gt: 0 }, franchisee_credit_charged: true }, select: { id: true, franchisee_credit: true } });
  const semAbertoDireto = comCredito.filter((v) => !financeiro.vendasEmAberto.has(v.id));
  // Fiado reunido num acordo: a conta da venda fica cancelada com `agreement_id`, e a dívida mora nas
  // parcelas. A venda segue em aberto enquanto o acordo tiver parcela não quitada (o mesmo `entradasAbertas`
  // do Em aberto da ficha).
  const origens = semAbertoDireto.length
    ? await db.financialEntry.findMany({
        where: {
          related_module: "emporio",
          entry_type: "income",
          category: CATEGORIA_VENDAS,
          agreement_id: { not: null },
          related_id: { in: semAbertoDireto.map((v) => v.id) },
        },
        select: { related_id: true, agreement_id: true },
      })
    : [];
  const parcelasAbertas = origens.length
    ? await entradasAbertas(db, { agreement_id: { in: [...new Set(origens.map((o) => o.agreement_id as string))] } })
    : [];
  const acordosAbertos = new Set(parcelasAbertas.map((p) => p.agreement_id));
  const vendasNoAcordoAberto = new Set(origens.filter((o) => acordosAbertos.has(o.agreement_id)).map((o) => o.related_id));
  const quitadas = semAbertoDireto.filter((v) => !vendasNoAcordoAberto.has(v.id));
  const devolucoesDelas = quitadas.length
    ? await db.emporioSaleReturn.aggregate({ where: { sale_id: { in: quitadas.map((v) => v.id) } }, _sum: { franchisee_credit: true } })
    : null;
  const creditoCent = Math.max(
    0,
    quitadas.reduce((s, v) => s + centavos(Number(v.franchisee_credit)), 0) - centavos(Number(devolucoesDelas?._sum.franchisee_credit ?? 0)),
  );
  return ok({
    ...serializarCliente(c),
    resumo: {
      total_comprado: Math.round((Number(vendido._sum.net_amount ?? 0) - Number(devolvido._sum.amount ?? 0)) * 100) / 100,
      ultima_compra_em: vendido._max.sold_at?.toISOString() ?? null,
      vendas_ativas: ativas,
      em_aberto: financeiro.emAbertoCent / 100,
      vencido: financeiro.vencidoCent / 100,
      recebido: financeiro.recebidoCent / 100,
      credito_franqueado: creditoCent / 100,
    },
    vendas: linhas,
    orcamentos: orcamentos.map((q) => ({
      id: q.id,
      numero: formatarNumero(q.number),
      created_at: q.created_at.toISOString(),
      loja: q.establishment.name,
      valor: Number(q.net_amount),
      situacao: q.sale_id ? "faturado" : hojeMs > q.valid_until.getTime() ? "vencido" : "aberto",
    })),
  });
}

/** Arquiva ou desarquiva. O arquivado sai das listas e das escolhas, mas a ficha e as vendas dele seguem. */
export async function arquivarClienteAction(
  db: TenantPrismaClient,
  ator: Ator,
  id: string,
  arquivado: boolean,
): Promise<ActionResult<ClienteView>> {
  const neg = await exigir(db, ator, "gestor_da_loja", "arquivar um cliente");
  if (neg) return neg;
  const atual = await db.emporioCustomer.findFirst({ where: { id } });
  if (!atual) return NAO_ACHADO();
  if (atual.system_key) return fail("VALIDATION_ERROR", RECUSA_CONSUMIDOR_FINAL, 422);

  const novo = await db.$transaction(async (tx) => {
    const r = await tx.emporioCustomer.update({ where: { id }, data: { archived_at: arquivado ? new Date() : null } });
    await registrarNoHistorico(tx, ator, {
      action: arquivado ? "cliente.arquivar" : "cliente.desarquivar",
      target_type: "cliente",
      target_id: id,
      summary: `${arquivado ? "Arquivou" : "Desarquivou"} o cliente ${r.name}`,
    });
    return r;
  });
  return ok(serializarCliente(novo));
}

/**
 * O cliente fixo "Consumidor final" da conta, criado na primeira vez. Não é
 * escrita do usuário (nome sem `Action`, fora do Histórico). Race-safe: o
 * índice único [tenant_id, system_key] decide, e quem perde a corrida relê.
 */
export async function garantirConsumidorFinal(db: TenantPrismaClient): Promise<{ id: string; name: string }> {
  const achar = () => db.emporioCustomer.findFirst({ where: { system_key: CONSUMIDOR_FINAL.system_key } });
  const existente = await achar();
  if (existente) return { id: existente.id, name: existente.name };
  try {
    const novo = await db.emporioCustomer.create({
      data: scoped({ name: CONSUMIDOR_FINAL.name, system_key: CONSUMIDOR_FINAL.system_key }) as Prisma.EmporioCustomerUncheckedCreateInput,
    });
    return { id: novo.id, name: novo.name };
  } catch (e) {
    if (!ehUnico(e)) throw e;
    const depois = await achar();
    if (!depois) throw e;
    return { id: depois.id, name: depois.name };
  }
}
