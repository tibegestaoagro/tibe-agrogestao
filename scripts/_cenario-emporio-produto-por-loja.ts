import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario do produto por loja (Q638 a Q648) para o roteiro `emporio-produto-por-loja.py`.
 * Conta NOVA a cada rodada (emails pl-*@teste.local): Dono, Gestor so da Matriz e Gestor so do Deposito; lojas Matriz, Filial e Deposito.
 * Os ids vao para <tmp>/tibe-pl/dados.json. So banco local: `exigirBancoLocal()`.
 */
exigirBancoLocal();

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const stamp = Date.now().toString(36);
const EMAILS = { dono: "pl-dono@teste.local", gestor: "pl-gestor@teste.local", deposito: "pl-deposito@teste.local" };
const PASTA = path.join(tmpdir(), "tibe-pl");
const EAN = "7891000100103";

function exigir(r: Dado, oQue: string): Dado {
  if (!r.ok) throw new Error(`${oQue}: ${JSON.stringify(r)}`);
  return r.data;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  for (const email of Object.values(EMAILS)) {
    const antigo = await P.user.findUnique({ where: { email } });
    if (antigo) await P.user.update({ where: { id: antigo.id }, data: { email: `pl-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }

  const { vincularTodas } = await import("./_emporio-papel");
  const Cat: Dado = await import("@/lib/actions/emporio-catalogo");
  const Est: Dado = await import("@/lib/actions/emporio-estoque");
  const Orc: Dado = await import("@/lib/actions/emporio-orcamentos");
  const Vendas: Dado = await import("@/lib/actions/emporio-vendas");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");

  const t = await P.tenant.create({
    data: { name: `PL Grupo ${stamp}`, document: `PL${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * 86_400_000) },
  });
  await P.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await P.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const usuario = async (email: string, name: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) => {
    const u = await P.user.create({ data: { tenant_id: t.id, name, email, password_hash: "sem-senha-o-cookie-vem-do-script", role, ...extra } });
    return { id: u.id as string, role };
  };
  const owner = await usuario(EMAILS.dono, "PL Dono", "OWNER");
  const gestor = await usuario(EMAILS.gestor, "PL Gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });

  const db = prismaForTenant(t.id) as Dado;
  const loja = async (name: string) => exigir(await Cat.criarEstabelecimentoAction(db, owner, { name }), name).id as string;
  const M = await loja("PL Matriz");
  const F = await loja("PL Filial");
  const D = await loja("PL Deposito");
  await vincularTodas(P, t.id, [gestor.id], [M]);
  // C09: Gestor so do Deposito, onde o passo 14 do roteiro deixa nenhum produto valendo.
  const soDeposito = await usuario(EMAILS.deposito, "PL So Deposito", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  await vincularTodas(P, t.id, [soDeposito.id], [D]);

  const cliente = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: "PL Cliente", person_kind: "pf", phone: "11999990000" } });
  const categoria = await db.productCategory.create({ data: scoped({ name: "PL Insumos" }) });

  const produto = async (name: string, store_ids: string[] | null = null) =>
    exigir(await Cat.criarProdutoEmporioAction(db, owner, { name, category_id: categoria.id, base_unit: "unidade", store_ids }), name).id as string;
  // Apresentacao "Unidade" com o preco nas lojas dadas.
  const vendavel = async (id: string, lojas: string[], preco: number, barcode?: string) => {
    const a = exigir(
      await Cat.criarApresentacaoAction(db, owner, id, { name: "Unidade", base_qty: 1, is_sealed_package: false, barcode }),
      "apresentacao",
    ).id as string;
    for (const establishment_id of lojas) {
      exigir(await Cat.definirPrecoAction(db, owner, { establishment_id, presentation_id: a, price: preco }), "preco");
    }
    return a;
  };

  // Restrito a Matriz, com preco nas DUAS lojas: na Filial so a lista de lojas o esconde.
  const soMatriz = await produto("PL Racao So Matriz", [M]);
  const soMatrizApres = await vendavel(soMatriz, [M, F], 40, EAN);
  // Preco diferente na Filial: trocar a loja com o item no carrinho tem de mostrar o dela (Q646).
  exigir(await Cat.definirPrecoAction(db, owner, { establishment_id: F, presentation_id: soMatrizApres, price: 43 }), "preco filial");
  const comSaldo = await produto("PL Com Saldo na Filial");
  exigir(
    await Est.implantarEstoqueAction(db, owner, { establishment_id: F, emporio_product_id: comSaldo, sealed: [], loose_qty: 7, unit_cost: 10 }),
    "saldo",
  );
  const soFilial = await produto("PL Aviso So Filial", [F]);
  await vendavel(soFilial, [F], 12);
  const todas = await produto("PL Balde Todas");
  const duas = await produto("PL Duas Lojas", [M, F]);
  const tres = await produto("PL Tres Lojas", [M, F, D]);
  const orcado = await produto("PL Orcado");
  const orcadoApres = await vendavel(orcado, [M, F], 25);
  const lote: string[] = [];
  for (let i = 1; i <= 25; i += 1) {
    const id = await produto(`PL Lote ${String(i).padStart(2, "0")}`);
    lote.push(id);
    if (i <= 2) await vendavel(id, [M, F], 5);
  }

  const saldoDuas = await produto("PL Saldo Duas");
  for (const [establishment_id, loose_qty] of [[M, 2], [F, 3]] as const) {
    exigir(
      await Est.implantarEstoqueAction(db, owner, { establishment_id, emporio_product_id: saldoDuas, sealed: [], loose_qty, unit_cost: 10 }),
      "saldo em duas lojas",
    );
  }
  // Uma venda da Matriz, para a troca; o produto dela nao tem preco na Filial.
  const troca = await produto("PL Troca Matriz", [M]);
  const trocaApres = await vendavel(troca, [M], 30);
  exigir(
    await Est.implantarEstoqueAction(db, owner, { establishment_id: M, emporio_product_id: troca, sealed: [], loose_qty: 10, unit_cost: 10 }),
    "saldo da troca",
  );
  await abrirTurnoDeTeste(db, owner, M);
  const venda = exigir(
    await Vendas.venderAction(db, owner, {
      operation_key: `pl-venda-${stamp}`, establishment_id: M, customer_id: cliente.id,
      items: [{ emporio_product_id: troca, presentation_id: trocaApres, quantity: 1, unit_price: 30 }],
      payments: [{ kind: "dinheiro", amount: 30 }],
    }),
    "venda",
  );

  const orcamento = exigir(
    await Orc.salvarOrcamentoAction(db, owner, {
      operation_key: `pl-orc-${stamp}`, establishment_id: F, customer_id: cliente.id,
      items: [{ emporio_product_id: orcado, presentation_id: orcadoApres, quantity: 2 }],
    }),
    "orcamento",
  );

  mkdirSync(PASTA, { recursive: true });
  writeFileSync(
    path.join(PASTA, "dados.json"),
    JSON.stringify({
      tenant: t.id, matriz: M, filial: F, deposito: D, ean: EAN, soMatriz, comSaldo, soFilial, todas, duas, tres, orcado, lote,
      orcamento: orcamento.id, saldoDuas, troca, venda: venda.id,
    }),
  );
  console.log("Conta:", t.id, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
