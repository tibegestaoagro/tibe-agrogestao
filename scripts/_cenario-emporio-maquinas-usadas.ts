import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { vincularTodas } from "./_emporio-papel";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { cnpjDeTeste } from "./_nfe-de-teste";
import { digitoDaChave } from "@/lib/emporio/nfe/chave";

/**
 * Monta, no banco LOCAL, o cenario das maquinas usadas para o roteiro
 * `scripts/navegador/emporio-maquinas-usadas.py`. Nao e suite. Tudo inventado.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "MQ Grupo" (dono mq-dono@teste.local), com:
 *   - uma empresa so (com CNPJ de teste) e duas lojas, "MQ Loja" e "MQ Filial";
 *   - mq-vend@teste.local: Vendedor da "MQ Loja" com a chave Lancar compra (nao e gestor);
 *   - um vendedor no cadastro de Vendedores, o Caixa 1 da "MQ Loja" com turno aberto e uma conta bancaria;
 *   - as pecas "MQ Filtro" (10 un a R$ 80,00, a venda por R$ 120,00) e "MQ Graxa" (em saca de 40 kg, para converter);
 *   - a conta avulsa "MQ Pintura lancada" de R$ 900,00 (vence hoje), que entra na DRE ate ser ligada a maquina;
 *   - uma nota recebida ja lancada como despesa em 3 parcelas de R$ 300,00 (vencem nos meses seguintes);
 *   - uma nota PENDENTE de mercadoria, com a "MQ Loja" sugerida;
 *   - uma maquina aguardando a nota na "MQ Filial" (nao pode aparecer na nota da "MQ Loja");
 *   - o resultado do mes passado FECHADO.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): os emails da rodada anterior sao trocados.
 * `--limpar` so libera os emails. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "mq-dono@teste.local";
const EMAIL_VEND = "mq-vend@teste.local";

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function exigir(r: Dado, oQue: string): Dado {
  if (!r.ok) throw new Error(`${oQue}: ${r.message}`);
  return r.data;
}

async function main() {
  for (const email of [EMAIL_DONO, EMAIL_VEND]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `mq-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails mq liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const Cat: Dado = await import("@/lib/actions/emporio-catalogo");
  const Est: Dado = await import("@/lib/actions/emporio-estoque");
  const Caixa: Dado = await import("@/lib/actions/emporio-caixa");
  const Desp: Dado = await import("@/lib/actions/emporio-despesas");
  const Vend: Dado = await import("@/lib/actions/emporio-vendedores");
  const Digitada: Dado = await import("@/lib/actions/emporio-notas-digitada");
  const Notas: Dado = await import("@/lib/actions/emporio-notas");
  const Maq: Dado = await import("@/lib/actions/emporio-maquinas-usadas");
  const Fech: Dado = await import("@/lib/actions/emporio-fechamentos");

  const t = await prisma.tenant.create({
    data: { name: `MQ Grupo ${stamp}`, document: `MQ${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "MQ Dono", email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const vendUsuario = await prisma.user.create({
    data: { tenant_id: t.id, name: "MQ Vendedora", email: EMAIL_VEND, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "vendedor", emporio_keys: ["lancar_compra"] },
  });
  const db = prismaForTenant(t.id) as Dado;
  const ator = { id: dono.id, role: "OWNER" as const };
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "MQ Empresa", document: cnpjDeTeste("44556677") } });
  const loja = exigir(await Cat.criarEstabelecimentoAction(db, ator, { name: "MQ Loja", company_id: empresa.id }), "loja");
  const filial = exigir(await Cat.criarEstabelecimentoAction(db, ator, { name: "MQ Filial", company_id: empresa.id }), "filial");
  await vincularTodas(prisma as never, t.id, [vendUsuario.id], [loja.id]);
  exigir(await Vend.cadastrarVendedorAction(db, ator, { name: "MQ Atendente", commission_pct: null }), "vendedor");

  const caixa = await prisma.cashRegister.findFirstOrThrow({ where: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
  exigir(await Caixa.saldoInicialCaixaAction(db, ator, { cash_register_id: caixa.id, amount: 100 }), "saldo inicial do caixa");
  await abrirTurnoDeTeste(db, ator, loja.id);
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "MQ Banco", receives_pix: false } });
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 100000, origin: "implantacao", occurred_at: new Date() } });

  const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "MQ Fornecedor", person_kind: "pj" } });
  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: t.id }, _max: { code: true } });
  const folha = await prisma.emporioCostCenter.create({
    data: { tenant_id: t.id, code: (maior._max.code ?? 0) + 1, name: "MQ Oficina e pintura", parent_id: raiz.id, sort_order: 99, type: "despesa" },
  });

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "MQ Peças" } });
  const filtro = exigir(await Cat.criarProdutoEmporioAction(db, ator, { name: "MQ Filtro", category_id: categoria.id, base_unit: "unidade" }), "filtro");
  const filtroUn = exigir(await Cat.criarApresentacaoAction(db, ator, filtro.id, { name: "Unidade", base_qty: 1, is_sealed_package: false }), "apresentacao do filtro");
  exigir(await Cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: filtroUn.id, price: 120 }), "preco do filtro");
  exigir(await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: filtro.id, sealed: [], loose_qty: 10, unit_cost: 80 }), "estoque do filtro");
  const graxa = exigir(
    await Cat.criarProdutoEmporioAction(db, ator, { name: "MQ Graxa", category_id: categoria.id, base_unit: "saca", content_qty: 40, content_unit: "quilograma" }),
    "graxa",
  );
  exigir(await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: graxa.id, sealed: [], loose_qty: 10, unit_cost: 100 }), "estoque da graxa");

  const hoje: string = hojeEmBrasilia();
  const meioDia = (d: string) => new Date(`${d}T12:00:00-03:00`);
  const [ano, mes] = hoje.split("-").map(Number);
  /** O dia 10 do mes `n` meses depois (ou antes) do atual. */
  const dia10 = (n: number) => new Date(Date.UTC(ano, mes - 1 + n, 10)).toISOString().slice(0, 10);

  exigir(
    await Desp.criarContaAvulsaAction(db, ator, {
      establishment_id: loja.id,
      description: "MQ Pintura lancada",
      amount: 900,
      due_date: meioDia(hoje),
      status: "pending",
      cost_center_id: folha.id,
      emporio_supplier_id: fornecedor.id,
    }),
    "conta avulsa",
  );

  const cnpjDaOficina = cnpjDeTeste("77889900");
  const digitar = async (numero: number, nome: string, cfop: string, descricao: string, valor: number) => {
    const base = `35${hoje.slice(2, 4)}${hoje.slice(5, 7)}${cnpjDaOficina}55001${String(numero).padStart(9, "0")}1${String(numero).padStart(8, "1")}`;
    return exigir(
      await Digitada.digitarNotaAction(db, ator, {
        access_key: `${base}${digitoDaChave(base)}`,
        company_id: empresa.id,
        supplier_name: nome,
        issued_on: hoje,
        items: [{ description: descricao, cfop, unit: "UN", quantity: 1, unit_price: valor, amount: valor }],
      }),
      `nota ${numero}`,
    );
  };
  const notaDeServico = await digitar(8001, "MQ Oficina das Notas", "5933", "MQ Servico em tres vezes", 900);
  exigir(
    await Notas.lancarNotaAction(db, ator, notaDeServico.id, {
      establishment_id: loja.id,
      purchased_at: meioDia(hoje),
      received: true,
      items: [{ item_number: 1, destination: "despesa" }],
      cost_center_id: folha.id,
      payment: { kind: "parcelas", installments: [1, 2, 3].map((n) => ({ due_date: meioDia(dia10(n)), amount: 300 })) },
    }),
    "lancar a nota de servico",
  );
  const pendente = await digitar(8002, "MQ Oficina das Notas", "5102", "MQ Maquina da nota", 5000);
  await prisma.emporioReceivedInvoice.update({ where: { id: pendente.id }, data: { establishment_id: loja.id } });

  exigir(
    await Maq.criarMaquinaAction(db, ator, {
      operation_key: `mq-filial-${stamp}`,
      establishment_id: filial.id,
      machine_type: "implemento",
      brand: "Baldan",
      model: "Grade da Filial",
      entry_mode: "awaiting_invoice",
    }),
    "maquina da filial",
  );
  exigir(await Fech.fecharMesEconomicoAction(db, ator, { company_id: empresa.id, month: dia10(-1).slice(0, 7) }), "fechar o mes passado");

  console.log("Conta:", t.id, "| lojas:", loja.id, filial.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
