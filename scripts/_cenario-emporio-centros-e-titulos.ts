import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-centros-e-titulos.py` (Entrega 4c-1b do
 * Meu Emporio: importar a planilha de centros e receber por titulo). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, para a importacao sempre partir da arvore de fabrica e o roteiro nunca
 * depender de estado antigo (tenant nao se apaga: o email da rodada anterior e trocado por `ct-old-...`).
 *
 * A conta "CT Conta" (dono ct-dono@teste.local) tem uma loja ("CT Loja") com turno aberto e o cliente "CT Cliente"
 * com TRES titulos abertos e um quarto sem cliente:
 *   - venda ANTIGA no fiado:  R$ 50,00 (5 kg a R$ 10,00), vendida ha 10 dias, vencida ha 3 dias;
 *   - venda NOVA no fiado:    R$ 30,00 (3 kg), vendida ha 2 dias, vence daqui a 20 dias;
 *   - conta avulsa do cliente: R$ 40,00 ("CT Aluguel do cliente"), vence daqui a 15 dias;
 *   - conta avulsa SEM cliente: R$ 25,00 ("CT Avulso sem cliente", devedor "CT Fulano"), vence daqui a 12 dias.
 * Com `--nomes-do-manual` os nomes saem como numa conta de verdade (as figuras do manual).
 * Em aberto: R$ 145,00 no total. As vendas saem pela `venderAction`, como na tela: o numero da venda e de verdade.
 *
 * So banco local: `exigirBancoLocal()` barra o resto. `--limpar` so libera o email.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "ct-dono@teste.local";
const N = process.argv.includes("--nomes-do-manual")
  ? { loja: "Loja Centro", cliente: "Maria Souza", produto: "Ração", aluguel: "Aluguel do pasto", avulso: "Venda de bezerro a prazo", fulano: "José Pereira", receita: "Receitas diversas", dono: "Paulo Mendes" }
  : { loja: "CT Loja", cliente: "CT Cliente", produto: "CT Racao", aluguel: "CT Aluguel do cliente", avulso: "CT Avulso sem cliente", fulano: "CT Fulano", receita: "CT Receita avulsa", dono: "CT Dono" };
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (dia: string, n: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA);
const diaUtc = (n: number) => new Date(`${somaDias(hojeStr, n).toISOString().slice(0, 10)}T00:00:00Z`);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `ct-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email ct-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `CT Conta ${stamp}`, document: `CT${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: N.dono, email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });
  const ator = { id: dono.id, role: dono.role };

  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const { criarContaAReceberAction } = await import("@/lib/actions/emporio-receber");

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "CT Categoria" } });
  const empresa = await prisma.emporioCompany.findFirst({ where: { tenant_id: t.id, archived_at: null }, orderBy: { created_at: "asc" }, select: { id: true } });
  const company_id = empresa?.id ?? null;

  const loja = (exigir(await cat.criarEstabelecimentoAction(db, ator, { name: N.loja, company_id } as never), "loja") as { id: string }).id;
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: N.produto, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");
  const turno = await abrirTurnoDeTeste(db, ator, loja);

  const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: N.cliente, person_kind: "pf", phone: "34990000301" } as never });

  const vender = async (quantidade: number, vendidaHa: number, venceEm: number, chave: string) =>
    exigir(
      await vendas.venderAction(db, ator, {
        operation_key: `cenario-ct-${chave}-${stamp}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id: cliente.id,
        sold_at: new Date(Date.now() - vendidaHa * DIA),
        items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: quantidade }],
        payments: [{ amount: quantidade * 10, kind: "fiado", due_date: somaDias(hojeStr, venceEm) }],
      } as never),
      `venda ${chave}`,
    );
  // A ANTIGA primeiro: o numero dela e o menor, e e o que o recebimento "mais antigo primeiro" atingiria.
  await vender(5, 10, -3, "antiga");
  await vender(3, 2, 20, "nova");

  const receita = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "receita", parent_id: null } });
  const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: t.id }, _max: { code: true } });
  const folha = await prisma.emporioCostCenter.create({
    data: { tenant_id: t.id, code: (maior._max.code ?? 0) + 1, name: N.receita, parent_id: receita.id, sort_order: 99, type: "receita" },
  });
  exigir(
    await criarContaAReceberAction(db, ator, {
      establishment_id: loja,
      customer_id: cliente.id,
      cost_center_id: folha.id,
      description: N.aluguel,
      amount: 40,
      issued_on: new Date(),
      parcelas: [{ amount: 40, due_date: diaUtc(15) }],
    } as never),
    "conta avulsa do cliente",
  );
  exigir(
    await criarContaAReceberAction(db, ator, {
      establishment_id: loja,
      other_name: N.fulano,
      cost_center_id: folha.id,
      description: N.avulso,
      amount: 25,
      issued_on: new Date(),
      parcelas: [{ amount: 25, due_date: diaUtc(12) }],
    } as never),
    "conta avulsa sem cliente",
  );

  console.log("Conta:", t.id, "Loja:", loja, "Cliente:", cliente.id, "(hoje:", hojeStr + ")");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
