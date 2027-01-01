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
  await montarMateriais();
  await prisma.$disconnect();
  // O limite de login da importacao abre conexao com o Redis que segura o processo.
  process.exit(0);
}

/**
 * As figuras do material de uso e consumo moram numa conta propria (mu-dono e
 * mu-gestor): na do seed, o material mudaria as outras figuras. Tudo inventado.
 * A NF 9001 fica pendente para a figura do painel; so remonta se ela faltar.
 */
async function montarMateriais() {
  const EMAIL = "mu-dono@teste.local";
  const EMAIL_GESTOR = "mu-gestor@teste.local";
  const stamp = Date.now().toString(36);
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) {
    const completa = await prisma.emporioReceivedInvoice.findFirst({ where: { tenant_id: antigo.tenant_id, number: 9001, status: "pendente" } });
    if (completa) return console.log("Conta dos materiais do manual: ja montada");
  }
  for (const email of [EMAIL, EMAIL_GESTOR]) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) await prisma.user.update({ where: { id: u.id }, data: { email: `mu-old-${stamp}-${u.id.slice(-6)}@teste.local` } });
  }

  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeXml } = await import("./_nfe-de-teste");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const Notas = await import("@/lib/actions/emporio-notas");
  function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, oQue: string): T {
    if (!r.ok) throw new Error(`${oQue}: ${r.message}`);
    return r.data;
  }

  const EMIT = cnpjDeTeste("33445599");
  const DEST = cnpjDeTeste("44556699");
  const t = await prisma.tenant.create({
    data: { name: "Casa do Campo Modelo", document: `MU${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 3650 * 86_400_000) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const senha = "sem-senha-o-cookie-vem-do-script";
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "Carlos Andrade", email: EMAIL, password_hash: senha, role: "OWNER" } });
  const db = prismaForTenant(t.id);
  const ator = { id: dono.id, role: "OWNER" as const };
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "Casa do Campo", document: DEST } });
  const loja = exigir(await Cat.criarEstabelecimentoAction(db, ator, { name: "Loja Centro", company_id: empresa.id }), "loja");
  const gestor = await prisma.user.create({
    data: { tenant_id: t.id, name: "Marina Alves", email: EMAIL_GESTOR, password_hash: senha, role: "OPERADOR", emporio_role: "gestor" },
  });
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: t.id }, _max: { code: true } });
  const centro = await prisma.emporioCostCenter.create({
    data: { tenant_id: t.id, code: (maior._max.code ?? 0) + 1, name: "Material da loja", parent_id: raiz.id, sort_order: 99, type: "despesa" },
  });
  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Material de loja" } });

  const material = async (name: string, min_qty: number, max_qty: number) => {
    const p = exigir(await Cat.criarProdutoEmporioAction(db, ator, { name, category_id: categoria.id, base_unit: "unidade", kind: "uso_consumo" }), name);
    exigir(await Est.definirLimitesAction(db, ator, { establishment_id: loja.id, emporio_product_id: p.id, min_qty, max_qty }), `limites ${name}`);
    return p.id;
  };
  const papel = await material("Papel toalha", 12, 60);
  const fardo = exigir(await Cat.criarApresentacaoAction(db, ator, papel, { name: "Fardo com 12", base_qty: 12, is_sealed_package: false }), "fardo");
  const luva = await material("Luva de raspa", 10, 30);
  exigir(await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: luva, sealed: [], loose_qty: 4 }), "estoque da luva");
  const bobina = await material("Bobina para cupom", 6, 40);
  exigir(await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: bobina, sealed: [], loose_qty: 24 }), "estoque da bobina");

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, cnpjDeTeste("77665599"));
  instalarPkiDoServidor(pki);
  await resetLoginRateLimit("emporio-nfe", dono.id);
  const importar = async (numero: number, fardos: number, valor: number) => {
    const xml = montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Planalto Distribuidora Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens: [{ codigo: "PT-12", cfop: "6102", descricao: "Papel toalha (fardo)", unidade: "FD", quantidade: `${fardos}.0000`, valor_unitario: "60.00", valor }],
      assinar: assinarCom(pki.emitente),
    }).xml;
    return exigir(await Notas.importarNotaAction(db, ator, { file_name: `mu-${numero}.xml`, content: xml }), `importar ${numero}`);
  };
  const hoje = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);
  const lancada = await importar(9002, 2, 12000);
  exigir(
    await Notas.lancarNotaAction(db, ator, lancada.id, {
      establishment_id: loja.id,
      purchased_at: hoje,
      received: true,
      items: [{ item_number: 1, destination: "despesa", consumption_class: "tributado", emporio_product_id: papel, presentation_id: fardo.id }],
      cost_center_id: centro.id,
      payment: { kind: "parcelas", installments: [{ due_date: new Date(hoje.getTime() + 30 * 86_400_000), amount: 120 }] },
    }),
    "lancar 9002",
  );
  await importar(9001, 3, 18000);
  console.log("Conta dos materiais do manual:", t.id);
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
