import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario das formas de pagamento configuraveis (Onda 5a) para o roteiro
 * `scripts/navegador/emporio-formas-de-pagamento.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "FP Grupo", sem encostar na conta do seed:
 *   uma empresa (a padrao), a loja "FP Loja" com o turno do Caixa 1 aberto, o produto "FP Racao" (Quilo, R$ 20,00,
 *   100 kg), as contas "FP Banco" e "FP Banco Dois";
 *   a forma "FP Antecipa" (credito, parcelado, 1x 3% e 2x 4%, ligada) numa maquininha de mesmo nome que antecipa
 *   sozinha (2% ao mes, 1 dia util), para o aviso "Antecipado: cai em ...";
 *   a forma "FP Sem Avista" (credito, parcelado, so a taxa de 2x: a de 1x e apagada direto no banco, porque a action a
 *   exige), para o aviso "nao tem taxa para 1x";
 *   fp-vendedor@teste.local (Vendedor) e fp-caixa@teste.local (Caixa), os dois da FP Loja;
 *   uma venda ANTIGA no cartao (caminho da taxa por adquirente), para a edicao `?editar=`;
 *   fp-dono@teste.local (Dono), fp-fin@teste.local (Financeiro) e fp-gestor@teste.local (Gestor da FP Loja).
 *
 * Q687: a empresa "FP Empresa B" com a "FP Conta B"; maquininhas com conta (nome comprido, conta arquivada, e a
 * "FP Maq Empresa" cuja forma "FP Forma Empresa" (desligada) recebe noutra conta).
 *
 * As formas iniciais (Cielo, Stone, Mercado Pago, Mercado Livre) nascem sozinhas quando a tela de Configuracoes abre.
 * `--limpar`: so libera os emails. Tenant nao se apaga (varias tabelas apontam com Restrict). So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAILS = { dono: "fp-dono@teste.local", fin: "fp-fin@teste.local", gestor: "fp-gestor@teste.local", vendedor: "fp-vendedor@teste.local", caixa: "fp-caixa@teste.local" };

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  for (const email of Object.values(EMAILS)) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) await prisma.user.update({ where: { id: u.id }, data: { email: `fp-old-${stamp}-${u.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails fp-dono, fp-fin, fp-gestor, fp-vendedor e fp-caixa liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `FP Grupo ${stamp}`, document: `FP${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const hash = "sem-senha-o-cookie-vem-do-script";
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "FP Dono", email: EMAILS.dono, password_hash: hash, role: "OWNER" } });
  await prisma.user.create({
    data: { tenant_id: t.id, name: "FP Financeiro", email: EMAILS.fin, password_hash: hash, role: "OPERADOR", emporio_role: "financeiro", emporio_only: true },
  });
  const gestor = await prisma.user.create({
    data: { tenant_id: t.id, name: "FP Gestor", email: EMAILS.gestor, password_hash: hash, role: "OPERADOR", emporio_role: "gestor", emporio_only: true, emporio_keys: [] },
  });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const ator = { id: dono.id, role: dono.role };
  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const caixa = await import("@/lib/actions/emporio-caixa");
  const cartoes = await import("@/lib/actions/emporio-cartoes");
  const formas = await import("@/lib/actions/emporio-formas-pagamento");
  const vendas = await import("@/lib/actions/emporio-vendas");

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "FP Categoria" } });
  const loja = exigir(await cat.criarEstabelecimentoAction(db, ator, { name: "FP Loja", company_id: empresa.id, max_discount_pct: 10 } as never), "loja") as { id: string };
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: "FP Racao", category_id: categoria.id, base_unit: "quilograma" } as never), "racao") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja.id, presentation_id: quilo, price: 20 }), "preco");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: racao, sealed: [], loose_qty: 100, unit_cost: 10 } as never), "estoque");

  const banco = exigir(await caixa.criarContaAction(db, ator, { name: "FP Banco", bank: "Sicoob" }), "conta") as { id: string };
  exigir(await caixa.criarContaAction(db, ator, { name: "FP Banco Dois", bank: "Sicoob" }), "conta dois");
  exigir(await caixa.definirContaPixAction(db, ator, loja.id, { bank_account_id: banco.id }), "conta pix");
  exigir(await caixa.saldoInicialCaixaAction(db, ator, { establishment_id: loja.id, amount: 200 } as never), "saldo inicial");
  const turno = await abrirTurnoDeTeste(db, ator, loja.id);

  // A maquininha que antecipa sozinha, e a forma que a usa.
  const antecipa = await prisma.cardAcquirer.create({
    data: {
      tenant_id: t.id,
      name: "FP Antecipa",
      auto_anticipation_enabled: true,
      auto_anticipation_pct_month: 2,
      auto_anticipation_business_days: 1,
      auto_anticipation_since: new Date("2020-01-01T00:00:00Z"),
      updated_by_user_id: dono.id,
    },
  });
  exigir(
    await formas.criarFormaAction(db, ator, {
      name: "FP Antecipa",
      kind: "credito",
      acquirer_id: antecipa.id,
      bank_account_id: banco.id,
      days: 30,
      installments_enabled: true,
      all_establishments: true,
      establishment_ids: [],
      enabled: true,
      fees: [
        { installments: 1, fee_pct: 3 },
        { installments: 2, fee_pct: 4 },
      ],
    }),
    "forma FP Antecipa",
  );

  for (const [email, name, emporio_role] of [[EMAILS.vendedor, "FP Vendedor", "vendedor"], [EMAILS.caixa, "FP Caixa", "caixa"]] as const) {
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name, email, password_hash: hash, role: "OPERADOR", emporio_role, emporio_only: true, emporio_keys: [] },
    });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: u.id, establishment_id: loja.id } });
  }

  // A action exige a taxa de 1x: o roteiro precisa de uma quantidade sem taxa, e a apaga por baixo.
  const semAvista = exigir(
    await formas.criarFormaAction(db, ator, {
      name: "FP Sem Avista",
      kind: "credito",
      acquirer_id: null,
      bank_account_id: banco.id,
      days: 30,
      installments_enabled: true,
      all_establishments: true,
      establishment_ids: [],
      enabled: true,
      fees: [
        { installments: 1, fee_pct: 3 },
        { installments: 2, fee_pct: 4 },
      ],
    }),
    "forma FP Sem Avista",
  ) as { id: string };
  await prisma.emporioPaymentMethodFee.deleteMany({ where: { tenant_id: t.id, method_id: semAvista.id, installments: 1 } });

  // C23: uma forma desligada cuja conta de destino foi arquivada depois.
  const velha = exigir(await caixa.criarContaAction(db, ator, { name: "FP Conta Velha", bank: "Sicoob" }), "conta velha") as { id: string };
  exigir(
    await formas.criarFormaAction(db, ator, {
      name: "FP Conta Velha",
      kind: "debito",
      acquirer_id: null,
      bank_account_id: velha.id,
      days: 1,
      installments_enabled: false,
      all_establishments: true,
      establishment_ids: [],
      enabled: false,
      fees: [{ installments: 1, fee_pct: 1 }],
    }),
    "forma FP Conta Velha",
  );
  exigir(await caixa.editarContaAction(db, ator, velha.id, { archived: true }), "arquivar conta velha");
  // Uma venda ANTIGA no cartao (taxa por adquirente), para editar com `?editar=`.
  const stone = exigir(await cartoes.criarAdquirenteAction(db, ator, { name: "STONE FP" }), "adquirente antiga") as { id: string };
  exigir(
    await cartoes.criarTaxaAction(db, ator, {
      establishment_id: loja.id,
      acquirer_id: stone.id,
      brand: "visa_master",
      kind: "credito_parcelado",
      installments_from: 2,
      installments_to: 12,
      fee_pct: 3.5,
      days: 30,
      bank_account_id: banco.id,
      valid_from: new Date(`${new Date(Date.now() - 10 * DIA).toISOString().slice(0, 10)}T12:00:00Z`),
      valid_to: null,
    } as never),
    "taxa antiga",
  );
  const maria = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: "FP Maria" } });
  const antiga = exigir(
    await vendas.venderAction(db, ator, {
      operation_key: `cenario-fp-antiga-${stamp}`,
      establishment_id: loja.id,
      cash_register_id: turno.cash_register_id,
      customer_id: maria.id,
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 5 }],
      payments: [{ kind: "credito_parcelado", amount: 100, installments: 2, brand: "visa_master", acquirer_id: stone.id }],
    } as never),
    "venda antiga",
  ) as { id: string };

  // Q687: a segunda empresa (sem loja aqui: o roteiro a cria no fim, senao as formas "todas as lojas" seriam recusadas),
  // as contas e as maquininhas com conta. Nomes compridos para a lista a 390 px.
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "FP Empresa A Agropecuaria do Norte" } });
  const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "FP Empresa B" } });
  const conta = async (name: string, company_id: string) =>
    (exigir(await caixa.criarContaAction(db, ator, { name, bank: "Sicoob", company_id, receives_pix: false }), name) as { id: string }).id;
  await conta("FP Conta B", empresaB.id);
  const contaDaMaq = await conta("FP Conta Maq", empresa.id);
  const contaLonga = await conta("FP Conta de recebimento das maquininhas da matriz e das filiais", empresa.id);
  const aposentada = await conta("FP Conta Aposentada", empresa.id);
  const maquininha = (name: string, bank_account_id: string) =>
    prisma.cardAcquirer.create({ data: { tenant_id: t.id, name, bank_account_id, updated_by_user_id: dono.id } });
  await maquininha("FP Maquininha das filiais de ração e sementes", contaLonga);
  await maquininha("FP Maq Aposentada", aposentada);
  exigir(await caixa.editarContaAction(db, ator, aposentada, { archived: true }), "arquivar conta aposentada");
  // A maquininha recebe numa conta e a forma dela em outra, da mesma empresa: mudar a empresa da primeira separaria as duas.
  const maqEmpresa = await maquininha("FP Maq Empresa", contaDaMaq);
  const contaDois = await prisma.bankAccount.findFirstOrThrow({ where: { tenant_id: t.id, name: "FP Banco Dois" } });
  exigir(
    await formas.criarFormaAction(db, ator, {
      name: "FP Forma Empresa",
      kind: "debito",
      acquirer_id: maqEmpresa.id,
      bank_account_id: contaDois.id,
      days: 1,
      installments_enabled: false,
      all_establishments: true,
      establishment_ids: [],
      enabled: false,
      fees: [{ installments: 1, fee_pct: 1 }],
    }),
    "forma FP Forma Empresa",
  );

  console.log("Conta:", t.id, "Loja:", loja.id, "Antiga:", antiga.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
