import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do cliente editado na venda (Q701, Q702) para
 * `emporio-cliente-editado-na-venda.py`. Conta NOVA a cada rodada (ce-dono@teste.local): uma loja com o caixa
 * aberto, "CE Ração" a R$ 20,00, um vendedor, quatro clientes e dois orçamentos (um de cliente que depois
 * é arquivado). Os ids vao para <tmp>/tibe-cliente-editado/dados.json. So banco local: `exigirBancoLocal()`.
 */
exigirBancoLocal();

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const stamp = Date.now().toString(36);
const EMAIL = "ce-dono@teste.local";
const PASTA = path.join(tmpdir(), "tibe-cliente-editado");

function exigir(r: Dado, oQue: string): Dado {
  if (!r.ok) throw new Error(`${oQue}: ${JSON.stringify(r)}`);
  return r.data;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const antigo = await P.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await P.user.update({ where: { id: antigo.id }, data: { email: `ce-old-${stamp}@teste.local` } });

  const Cat: Dado = await import("@/lib/actions/emporio-catalogo");
  const Est: Dado = await import("@/lib/actions/emporio-estoque");
  const Cli: Dado = await import("@/lib/actions/emporio-clientes");
  const Vend: Dado = await import("@/lib/actions/emporio-vendedores");
  const Orc: Dado = await import("@/lib/actions/emporio-orcamentos");

  const t = await P.tenant.create({
    data: { name: `CE Grupo ${stamp}`, document: `CE${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * 86_400_000) },
  });
  await P.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await P.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const u = await P.user.create({ data: { tenant_id: t.id, name: "CE Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id) as Dado;
  const dono = { id: u.id as string, role: "OWNER" as const };

  const loja = exigir(await Cat.criarEstabelecimentoAction(db, dono, { name: "CE Loja" }), "loja").id as string;
  const categoria = await db.productCategory.create({ data: scoped({ name: "CE Insumos" }) });
  const produto = exigir(await Cat.criarProdutoEmporioAction(db, dono, { name: "CE Ração", category_id: categoria.id, base_unit: "unidade", store_ids: null }), "produto").id as string;
  const ap = exigir(await Cat.criarApresentacaoAction(db, dono, produto, { name: "Unidade", base_qty: 1, is_sealed_package: false }), "apresentacao").id as string;
  exigir(await Cat.definirPrecoAction(db, dono, { establishment_id: loja, presentation_id: ap, price: 20 }), "preco");
  exigir(await Est.implantarEstoqueAction(db, dono, { establishment_id: loja, emporio_product_id: produto, sealed: [], loose_qty: 100, unit_cost: 5 }), "saldo");
  exigir(await Vend.cadastrarVendedorAction(db, dono, { name: "CE Vendedor", commission_pct: 3 }), "vendedor");
  await abrirTurnoDeTeste(db, dono, loja);

  const cliente = async (name: string, document: string, phone: string) =>
    exigir(
      await Cli.cadastrarClienteAction(db, dono, {
        name, person_kind: "pf", document, phone,
        address_zip: "39400000", address_street: "Rua Velha", address_number: "10",
        address_district: "Centro", city: "Montes Claros", address_state: "MG",
      }),
      name,
    ).id as string;
  const maria = await cliente("CE Maria Compradora", "52998224725", "38999990001");
  await cliente("CE Pedro Vizinho", "11144477735", "38999990002");
  const orcado = await cliente("CE Olga Orçada", "12345678909", "38999990003");
  const sumido = await cliente("CE Saulo Arquivado", "93541134780", "38999990004");

  const orcamento = async (customer_id: string, chave: string) =>
    exigir(
      await Orc.salvarOrcamentoAction(db, dono, {
        operation_key: `cenario-cliente-editado-${chave}-${stamp}`,
        establishment_id: loja,
        customer_id,
        seller_id: null,
        items: [{ emporio_product_id: produto, presentation_id: ap, quantity: 1 }],
      }),
      `orcamento ${chave}`,
    ).id as string;
  const orcamentoDaOlga = await orcamento(orcado, "olga");
  const orcamentoDoSaulo = await orcamento(sumido, "saulo");
  exigir(await Cli.arquivarClienteAction(db, dono, sumido, true), "arquivar");

  mkdirSync(PASTA, { recursive: true });
  writeFileSync(path.join(PASTA, "dados.json"), JSON.stringify({ tenant: t.id, loja, maria, orcamentoDaOlga, orcamentoDoSaulo }));
  console.log("Conta:", t.id, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
