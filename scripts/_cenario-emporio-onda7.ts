import "./_env-local";
import { prisma, prismaForTenant, scoped } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { taxaPadraoDeCenario } from "./_cartao-cenario";
import { papelDeFixture } from "./_emporio-papel";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario da Onda 7 dos ajustes do financeiro do Emporio (Q478, adquirente com taxa antiga,
 * ajuda do subcentro, cheque no campo, Q479) para o roteiro `scripts/navegador/emporio-onda7.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "O7 Grupo" (dono o7-dono@teste.local), com a loja "O7 Loja":
 *   Q478: a conta "O7 Banco" com R$ 1.000,00 de saldo e um pagamento JA agendado de R$ 700,00 (daqui a 2 dias): o
 *     "Com agendados" e R$ 300,00. A conta a pagar "O7 Aluguel" de R$ 400,00 e o que o roteiro agenda para amanha.
 *   Adquirente: "Maquininha" (com taxa antiga vigente, nenhuma forma ligada) e "O7 Maq ligada" (com a forma "O7 Debito").
 *   Cheque: a devedora "O7 Ana" com o titulo O7-A1 de R$ 100,00 (por titulo e por cliente) e uma conta PIX "O7 Pix".
 *   Q479: a venda de R$ 300,00 em 3x na forma "O7 Rede antiga", cujo parcelado foi desligado depois da venda; a forma
 *     "O7 Rede nova" (parcela em 3x) tambem existe.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email do dono da rodada anterior e trocado
 * (`o7-old-...`). So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "o7-dono@teste.local";

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `o7-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email o7-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const F: Dado = await import("@/lib/actions/emporio-formas-pagamento");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const V: Dado = await import("@/lib/actions/emporio-vendas");
  const X: Dado = await import("@/lib/actions/emporio-caixa");
  const Dp: Dado = await import("@/lib/actions/emporio-despesas");
  const Rc: Dado = await import("@/lib/actions/emporio-receber");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");

  const t = await prisma.tenant.create({
    data: { name: `O7 Grupo ${stamp}`, document: `O7${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "O7 Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER", ...papelDeFixture("OWNER") },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });
  const ator = { id: dono.id as string, role: "OWNER" as const };

  const L1 = (await C.criarEstabelecimentoAction(db, ator, { name: "O7 Loja", kind: "ponto_venda" })).data;
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await abrirTurnoDeTeste(db, ator, L1.id);
  const banco = (await X.criarContaAction(db, ator, { name: "O7 Banco", bank: "Banco", company_id: empresa.id })).data;
  // As parcelas de cartao futuras caem aqui, fora da O7 Banco, para nao mexer no "Com agendados" dela.
  const bancoCartao = (await X.criarContaAction(db, ator, { name: "O7 Conta cartao", bank: "Banco", company_id: empresa.id })).data;
  const pix = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "O7 Pix", company_id: empresa.id, receives_pix: true } });
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 1000, origin: "implantacao", occurred_at: new Date(Date.now() - 2 * DIA) } });

  const folha = async (type: "despesa" | "receita") => {
    const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type, parent_id: null } });
    return prisma.emporioCostCenter.create({
      data: { tenant_id: t.id, code: type === "despesa" ? 9001 : 9002, name: `O7 Folha ${type}`, parent_id: raiz.id, sort_order: 99, type },
    });
  };
  const centroDespesa = (await folha("despesa")).id;
  const centroReceita = (await folha("receita")).id;
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const hoje = hojeEmBrasilia();
  const dia = (n: number) => new Date(hoje.getTime() + n * DIA);

  // Q478: um pagamento ja agendado de R$ 700,00 e a conta de R$ 400,00 que o roteiro vai agendar.
  const avulsa = async (descricao: string, valor: number, nome: string) => {
    const r = (await Dp.criarContaAvulsaAction(db, ator, {
      establishment_id: L1.id, description: descricao, amount: valor, due_date: dia(4), status: "pending", cost_center_id: centroDespesa, emporio_other_name: nome,
    })) as Dado;
    if (!r.ok) throw new Error(`conta ${descricao}: ${r.message}`);
    return r.data.entry.entry_id as string;
  };
  const agendada = await avulsa("O7 Fornecedor agendado", 700, "Fornecedor Agendado O7");
  const pg = (await Dp.pagarDespesasAction(db, ator, { entry_ids: [agendada], from: { bank_account_id: banco.id }, paid_at: new Date(Date.now() + 2 * DIA) })) as Dado;
  if (!pg.ok) throw new Error(`pagamento agendado: ${pg.message}`);
  await avulsa("O7 Aluguel", 400, "Locador O7");

  // Adquirente com taxa antiga vigente e nenhuma forma ligada ("Maquininha"); outra com forma ligada.
  await taxaPadraoDeCenario(prisma as Dado, { tenant_id: t.id, establishment_id: L1.id, kind: "credito_vista", fee_pct: 3.3, days: 30, bank_account_id: bancoCartao.id });
  const adqLigada = await db.cardAcquirer.create({ data: { name: "O7 Maq ligada", updated_by_user_id: dono.id } });
  const fDebito = await F.criarFormaAction(db, ator, {
    name: "O7 Debito", kind: "debito", acquirer_id: adqLigada.id, bank_account_id: bancoCartao.id, days: 1, installments_enabled: false,
    all_establishments: true, establishment_ids: [] as string[], enabled: true, fees: [{ installments: 1, fee_pct: 1, fee_fixed: 0 }],
  });
  if (!fDebito.ok) throw new Error(`forma O7 Debito: ${fDebito.message}`);

  // Cheque: a devedora com um titulo.
  const ana = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "O7 Ana", person_kind: "pf", phone: "34990000701" } as never });
  const titulo = (await Rc.criarContaAReceberAction(db, ator, {
    establishment_id: L1.id, customer_id: ana.id, cost_center_id: centroReceita, description: "O7 Titulo A", amount: 100, issued_on: new Date(),
    document: "O7-A1", parcelas: [{ amount: 100, due_date: dia(10) }],
  } as never)) as Dado;
  if (!titulo.ok) throw new Error(`titulo: ${titulo.message}`);

  // Q479: a venda em 3x cuja forma perdeu o parcelado.
  const cat = await db.productCategory.create({ data: scoped({ name: "O7 categoria" }) });
  const prod = (await C.criarProdutoEmporioAction(db, ator, { name: "O7 Produto", category_id: cat.id, base_unit: "quilograma" })).data;
  const pres = (await C.criarApresentacaoAction(db, ator, prod.id, { name: "Quilo", base_qty: 1, is_sealed_package: false })).data;
  await C.definirPrecoAction(db, ator, { establishment_id: L1.id, presentation_id: pres.id, price: 10 });
  await E.implantarEstoqueAction(db, ator, { establishment_id: L1.id, emporio_product_id: prod.id, sealed: [], loose_qty: 100000, unit_cost: 4 });
  const cf = (await garantirConsumidorFinal(db)).id as string;
  const credito = (nome: string) =>
    F.criarFormaAction(db, ator, {
      name: nome, kind: "credito", acquirer_id: null, bank_account_id: bancoCartao.id, days: 30, installments_enabled: true,
      all_establishments: true, establishment_ids: [] as string[], enabled: true,
      fees: [{ installments: 1, fee_pct: 2.5, fee_fixed: 0 }, { installments: 2, fee_pct: 3, fee_fixed: 0 }, { installments: 3, fee_pct: 4, fee_fixed: 0 }],
    });
  const fVelha = (await credito("O7 Rede antiga")).data;
  const fNova = await credito("O7 Rede nova");
  if (!fNova.ok) throw new Error(`forma nova: ${fNova.message}`);
  const venda = await V.venderAction(db, ator, {
    operation_key: `o7-v-${stamp}`, establishment_id: L1.id, customer_id: cf,
    items: [{ emporio_product_id: prod.id, presentation_id: pres.id, quantity: 30 }],
    payments: [{ kind: "forma", payment_method_id: fVelha.id, amount: 300, installments: 3 }],
  });
  if (!venda.ok) throw new Error(`venda 3x: ${JSON.stringify(venda)}`);
  const desliga = await F.editarFormaAction(db, ator, fVelha.id, {
    name: fVelha.name, kind: fVelha.kind, acquirer_id: fVelha.acquirer_id, bank_account_id: fVelha.bank_account_id, days: fVelha.days,
    installments_enabled: false, all_establishments: true, establishment_ids: [], enabled: true, fees: fVelha.fees,
  });
  if (!desliga.ok) throw new Error(`desligar o parcelado: ${desliga.message}`);

  console.log("Conta:", t.id, "Loja:", L1.id, "Banco:", banco.id, "Pix:", pix.id, "Venda:", venda.data.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
