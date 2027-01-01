import "./_env-local";
import { prisma } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { limparForaDaDemonstracao, CONTA_DA_DEMONSTRACAO } from "./_limpar-conta-do-seed";

/**
 * Prepara, no banco LOCAL, as sessoes do roteiro `scripts/navegador/manual-emporio.py`.
 * Nao e suite, e nao monta a demonstracao: ela vem de
 * `npm run cenario:emporio-demo` (ver o cabecalho do roteiro).
 *
 * Os cenarios da F6b e do caixa com turno deixam a conta do seed no plano
 * "grupo" (5 assentos) e DESATIVAM todo usuario fora deles, inclusive a equipe
 * da demonstracao, cujas sessoes o manual usa. Aqui a equipe da demonstracao
 * volta a ser a ativa: o Dono e as quatro pessoas dela ocupam os 5 assentos, e
 * os demais ficam desativados, como aqueles cenarios fazem.
 *
 * Tambem tira da conta o que OUTROS cenarios deixaram (lojas e clientes que a
 * demonstracao nao tem): os cenarios `_cenario-emporio-*` usam a mesma conta do
 * seed, e as telas do manual cresciam alem da altura das figuras. Ver
 * `_limpar-conta-do-seed.ts`.
 *
 * Idempotente. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const EQUIPE_DA_DEMONSTRACAO = [
  "gerente.demo.emporio@example.com",
  "gestor.demo.emporio@example.com",
  "vendedor.centro.demo.emporio@example.com",
  // A Juliana: o email ficou o de vendedora, mas ela e o Caixa da Rodovia.
  // Aqui so se liga e desliga `active`: a funcao e as lojas sao do cenario.
  "vendedor.rodovia.demo.emporio@example.com",
];

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com: rode npm run db:seed.");
  const tenant_id = owner.tenant_id;

  const equipe = await prisma.user.findMany({ where: { tenant_id, email: { in: EQUIPE_DA_DEMONSTRACAO } }, select: { id: true, email: true } });
  const faltam = EQUIPE_DA_DEMONSTRACAO.filter((e) => !equipe.some((u) => u.email === e));
  if (faltam.length > 0) {
    throw new Error(`A demonstracao nao esta montada (faltam ${faltam.join(", ")}): rode npm run cenario:emporio-demo -- --conta ${tenant_id} --confirmar`);
  }

  const limpo = await limparForaDaDemonstracao(tenant_id);
  console.log(`Sujeira de outros cenarios apagada: ${limpo.lojas} lojas, ${limpo.clientes} clientes, ${limpo.contas} contas bancarias (${limpo.linhas} linhas).`);

  // A figura 'caixa-entregas' mostra a loja que pede confirmacao (a chave nasce desligada, Q695).
  await prisma.establishment.updateMany({ where: { tenant_id, name: "Loja da Rodovia" }, data: { handover_confirmation_required: true } });

  // Sem entrega pendente a secao 'Aguardando o gerente' some: com a chave ligada, uma sangria de hoje fica esperando.
  const rodovia = await prisma.establishment.findFirstOrThrow({ where: { tenant_id, name: "Loja da Rodovia" } });
  const pendente = await prisma.cashHandover.findFirst({ where: { tenant_id, establishment_id: rodovia.id, confirmed_at: null, undone_at: null } });
  if (!pendente) {
    const aberto = await prisma.cashSession.findFirstOrThrow({ where: { tenant_id, establishment_id: rodovia.id, open_register_id: { not: null } } });
    const { sangriaAction } = await import("@/lib/actions/emporio-turno");
    const { prismaForTenant: escopado } = await import("@/lib/prisma");
    const r = await sangriaAction(escopado(tenant_id), { id: owner.id, role: owner.role }, aberto.id, {
      operation_key: `manual-emporio-sangria-pendente-${Date.now().toString(36)}`,
      amount: 100,
      notes: "Sangria do meio do dia",
    });
    if (!r.ok) throw new Error(`sangria pendente: ${r.message}`);
  }

  // Fornecedores que outros cenarios deixaram empurram os da demonstracao para fora da figura: arquivados.
  await prisma.emporioSupplier.updateMany({
    where: {
      tenant_id,
      archived_at: null,
      name: { notIn: ["Nutrisul Rações e Suplementos", "Vet Campo Medicamentos Veterinários", "Ferragens e Cordoalhas Planalto", "Agropecuária Vale Verde Distribuidora", "Fazenda Boa Vista"] },
    },
    data: { archived_at: new Date() },
  });

  // Onda 5a: o Vender oferece o cartao pela forma de pagamento. A figura do pagamento precisa de uma forma ligada (cartao)
  // e outra "Outro" (marketplace), na conta da demonstracao. Idempotente pelo nome.
  const { prismaForTenant } = await import("@/lib/prisma");
  const formas = await import("@/lib/actions/emporio-formas-pagamento");
  const db = prismaForTenant(tenant_id);
  const ator = { id: owner.id, role: owner.role };
  const conta = await prisma.bankAccount.findFirst({ where: { tenant_id, name: CONTA_DA_DEMONSTRACAO } });
  if (!conta) throw new Error(`A conta "${CONTA_DA_DEMONSTRACAO}" da demonstracao nao existe: rode npm run cenario:emporio-demo.`);
  for (const f of [
    { name: "Cielo", kind: "credito" as const, parcelado: true, fees: [{ installments: 1, fee_pct: 3.5 }, { installments: 2, fee_pct: 4.5 }, { installments: 3, fee_pct: 4.5 }] },
    { name: "Mercado Pago", kind: "outro" as const, parcelado: false, fees: [{ installments: 1, fee_pct: 4.5 }] },
  ]) {
    const existe = await prisma.emporioPaymentMethod.findFirst({ where: { tenant_id, name: f.name } });
    if (existe?.enabled && existe.bank_account_id === conta.id) continue;
    const entrada = {
      name: f.name,
      kind: f.kind,
      bank_account_id: conta.id,
      days: 30,
      installments_enabled: f.parcelado,
      all_establishments: true,
      establishment_ids: [],
      enabled: true,
      fees: f.fees,
    };
    // A forma inicial (desligada, sem conta) que a tela de Configuracoes criou: liga em vez de criar outra.
    const r = existe ? await formas.editarFormaAction(db, ator, existe.id, entrada) : await formas.criarFormaAction(db, ator, entrada);
    if (!r.ok) throw new Error(`forma ${f.name}: ${r.message}`);
  }

  const mantidos = [owner.id, ...equipe.map((u) => u.id)];
  await prisma.user.updateMany({ where: { tenant_id, id: { notIn: mantidos } }, data: { active: false } });
  await prisma.user.updateMany({ where: { tenant_id, id: { in: mantidos } }, data: { active: true } });

  console.log("Conta do seed:", tenant_id, "| ativos: o Dono e a equipe da demonstracao");
  await montarMaquinas();
  await prisma.$disconnect();
}

/**
 * As figuras das maquinas usadas moram numa conta propria (mm-dono@teste.local):
 * na do seed, a compra e a oficina da maquina entrariam nas telas do A pagar e
 * mudariam as outras figuras. Tudo inventado. Idempotente: so monta de novo se
 * a ultima maquina nao existir.
 */
async function montarMaquinas() {
  const EMAIL = "mm-dono@teste.local";
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) {
    const completa = await prisma.emporioUsedMachine.findFirst({
      where: { tenant_id: antigo.tenant_id, operation_key: `manual-maq-3-${antigo.tenant_id}` },
    });
    if (completa) return console.log("Conta das maquinas do manual: ja montada");
    await prisma.user.update({ where: { id: antigo.id }, data: { email: `mm-old-${Date.now().toString(36)}@teste.local` } });
  }

  const { prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Maq = await import("@/lib/actions/emporio-maquinas-usadas");
  const Custos = await import("@/lib/actions/emporio-maquinas-custos");
  function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, oQue: string): T {
    if (!r.ok) throw new Error(`${oQue}: ${r.message}`);
    return r.data;
  }

  const stamp = Date.now().toString(36);
  const t = await prisma.tenant.create({
    data: { name: "Casa do Campo Modelo", document: `MM${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 3650 * 86_400_000) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "Carlos Andrade", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id);
  const ator = { id: dono.id, role: "OWNER" as const };
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const loja = exigir(await Cat.criarEstabelecimentoAction(db, ator, { name: "Loja Centro", company_id: empresa.id }), "loja");
  const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "Sítio Boa Vista", person_kind: "pf" } });
  const oficina = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "Oficina do Vale", person_kind: "pj" } });
  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Peças" } });
  const filtro = exigir(await Cat.criarProdutoEmporioAction(db, ator, { name: "Filtro de óleo", category_id: categoria.id, base_unit: "unidade" }), "peca");
  exigir(await Cat.criarApresentacaoAction(db, ator, filtro.id, { name: "Unidade", base_qty: 1, is_sealed_package: false }), "apresentacao da peca");
  exigir(await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: filtro.id, sealed: [], loose_qty: 10, unit_cost: 80 }), "estoque da peca");

  const hoje = hojeEmBrasilia();
  const meioDia = (dias: number) => new Date(new Date(`${hoje}T12:00:00-03:00`).getTime() + dias * 86_400_000);
  const trator = exigir(
    await Maq.criarMaquinaAction(db, ator, {
      operation_key: `manual-maq-1-${t.id}`,
      establishment_id: loja.id,
      machine_type: "trator",
      brand: "Massey",
      model: "MF 275",
      year: 2010,
      hour_meter: 4200,
      price: 98000,
      entry_mode: "purchase",
      purchase: { supplier_id: fornecedor.id, purchased_at: meioDia(0), received: true, freight: 1500, item_total: 72000, payment: { kind: "a_prazo", due_date: meioDia(30) } },
    }),
    "trator",
  );
  exigir(await Custos.lancarCustoAction(db, ator, trator.id, { operation_key: `manual-custo-1-${t.id}`, kind: "peca_estoque", product_id: filtro.id, quantity: 2 }), "peca na maquina");
  for (const [n, kind, description, amount] of [
    [2, "servico", "Revisão do motor", 4800],
    [3, "pintura", "Pintura geral", 2600],
  ] as const) {
    exigir(
      await Custos.lancarCustoAction(db, ator, trator.id, {
        operation_key: `manual-custo-${n}-${t.id}`,
        kind,
        description,
        supplier_id: oficina.id,
        amount,
        due_date: meioDia(20),
      }),
      description,
    );
  }
  exigir(
    await Maq.criarMaquinaAction(db, ator, {
      operation_key: `manual-maq-2-${t.id}`,
      establishment_id: loja.id,
      machine_type: "plantadeira",
      brand: "Jan",
      model: "Lancer 7",
      year: 2014,
      stage: "disponivel",
      price: 38000,
      entry_mode: "owned",
      entry_date: meioDia(-90).toISOString().slice(0, 10),
      entry_cost: 27500,
    }),
    "plantadeira",
  );
  exigir(
    await Maq.criarMaquinaAction(db, ator, {
      operation_key: `manual-maq-3-${t.id}`,
      establishment_id: loja.id,
      machine_type: "implemento",
      brand: "Baldan",
      model: "Grade 14 discos",
      entry_mode: "awaiting_invoice",
    }),
    "grade",
  );
  console.log("Conta das maquinas do manual:", t.id);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
