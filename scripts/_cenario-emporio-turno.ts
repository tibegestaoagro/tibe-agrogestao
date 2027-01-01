import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { soltarDespesaFixa } from "./_cenario-despesa-fixa";
import { setTenantFeatureAction } from "@/lib/actions/platform-features";

/**
 * Monta, no banco LOCAL, o cenario da entrega 2 do Meu Emporio (Modulo 39,
 * caixa com turno) para o roteiro `scripts/navegador/emporio-turno.py`. Nao e
 * suite.
 *
 * Na conta do seed, com o prefixo "Turno ":
 *   - o recurso ligado para a conta inteira;
 *   - duas lojas, "Turno Loja 1" e "Turno Loja 2", e o produto "Turno Ração"
 *     com 100 kg em cada uma e preco a R$ 20,00 o quilo;
 *   - o troco inicial de cada loja (R$ 100,00 no Caixa 1) entra pelo saldo
 *     inicial, lancado pelo Dono antes de qualquer turno (dinheiro nunca
 *     nasce como receita); NENHUM turno fica aberto;
 *   - turno-caixa@teste.local (Caixa da Loja 1, cadastrado pela Equipe),
 *     turno-gestor1@teste.local (Gestor da Loja 1),
 *     turno-vendedor1@teste.local (Vendedor das Lojas 1 e 2) e
 *     turno-vendedor2@teste.local (Vendedor da Loja 2). A Loja 2 NAO tem
 *     Caixa, entao ali qualquer vendedor da loja encerra o turno de outro;
 *   - o teto sem aprovacao em R$ 30,00 (o roteiro o desliga no fim) e duas
 *     contas a pagar da Loja 1: "Turno Conta" (R$ 40,00, vira pedido pela
 *     gaveta) e "Turno Atraso" (R$ 29,00, vencida: so passa do teto com a
 *     multa, Q678). O pedido nasce no roteiro, com o turno ja aberto;
 *   - a conta bancaria "Turno Banco" e duas vencidas com regra de juros e multa
 *     propria da conta (2% e 30% ao mes): "Turno Juros" (R$ 100,00) e "Turno
 *     Controle" (R$ 60,00), para o pedido pago com os juros do dia (Q693).
 *
 * `--recuar` recua em um dia o vencimento da "Turno Juros" (o "dia seguinte"
 * sem esperar) e `--restaurar-teto` so desliga o teto; nenhum dos dois recria nada.
 *
 * Os assentos: o plano "grupo" tem 5. Dono, gestor, dois vendedores e o Caixa
 * ocupam todos; os demais usuarios da conta do seed ficam desativados.
 *
 * Apaga antes o que rodadas anteriores criaram. Idempotente. So banco local:
 * `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const PREFIXO = "Turno ";
const SENHA_INUTIL = "sem-senha"; // hash que nenhuma senha produz: a sessao vem do cookie
const EMAILS = {
  caixa: "turno-caixa@teste.local",
  gestor1: "turno-gestor1@teste.local",
  vendedor1: "turno-vendedor1@teste.local",
  vendedor2: "turno-vendedor2@teste.local",
};

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function limpar(tenant_id: string) {
  const lojas = (await prisma.establishment.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((l) => l.id);
  const produtos = (await prisma.product.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((p) => p.id);
  const emporio = (await prisma.emporioProduct.findMany({ where: { tenant_id, product_id: { in: produtos } }, select: { id: true } })).map((p) => p.id);
  const vendas = (await prisma.emporioSale.findMany({ where: { tenant_id, establishment_id: { in: lojas } }, select: { id: true } })).map((v) => v.id);
  const lancamentos = (
    await prisma.financialEntry.findMany({
      // A conta que perdeu a loja (SetNull) ainda segura o centro de custo: entra pelo centro.
      where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { related_id: { in: vendas } }, { emporio_cost_center: { name: { startsWith: PREFIXO } } }] },
      select: { id: true },
    })
  ).map((l) => l.id);

  // O pedido pendente e o teto sao da conta do seed inteira: nao podem sobrar de uma rodada.
  await prisma.emporioPaymentRequest.deleteMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { entry_ids: { hasSome: lancamentos } }] } });
  // Os 25 pedidos pendentes do cenario de paginacao (2019, R$ 700 a 724) sobram na conta do seed e empurram o pedido
  // deste roteiro para a pagina 2 das Aprovacoes.
  await prisma.emporioPaymentRequest.deleteMany({ where: { tenant_id, created_at: { lt: new Date(Date.UTC(2020, 0, 1)) }, total: { gte: 700, lte: 724 } } });
  await prisma.emporioSettings.updateMany({ where: { tenant_id }, data: { payment_approval_limit: null } });

  const bancos = (await prisma.bankAccount.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  await prisma.cashMovement.deleteMany({
    where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { manager_establishment_id: { in: lojas } }, { bank_account_id: { in: bancos } }] },
  });
  await prisma.cashCount.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.stockMovement.deleteMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { product_id: { in: produtos } }] } });
  await prisma.emporioSalePayment.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos } } });
  await soltarDespesaFixa(prisma, { tenant_id, lojas, lancamentos });
  await prisma.financialEntry.deleteMany({ where: { tenant_id, id: { in: lancamentos } } });
  await prisma.emporioSaleItem.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.emporioSale.deleteMany({ where: { tenant_id, id: { in: vendas } } });
  await prisma.cashHandover.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashSession.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashRegister.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.stockLimit.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.presentationPrice.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.productPresentation.deleteMany({ where: { tenant_id, emporio_product_id: { in: emporio } } });
  await prisma.emporioProduct.deleteMany({ where: { tenant_id, id: { in: emporio } } });
  await prisma.product.deleteMany({ where: { tenant_id, id: { in: produtos } } });
  await prisma.userEstablishment.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  // O rateio e a ocorrência de despesa fixa seguram a loja (Restrict); ver a dívida 2.68.
  await prisma.fixedExpenseSplit.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.fixedExpenseOccurrence.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.establishment.deleteMany({ where: { tenant_id, id: { in: lojas } } });
  await prisma.emporioSeller.deleteMany({ where: { tenant_id, name: { startsWith: PREFIXO } } });
  await prisma.emporioSupplier.deleteMany({ where: { tenant_id, name: { startsWith: PREFIXO } } });
  await prisma.emporioCostCenter.deleteMany({ where: { tenant_id, name: { startsWith: PREFIXO } } });
  await prisma.bankAccount.deleteMany({ where: { tenant_id, id: { in: bancos } } });

  // O Caixa e cadastrado pela Equipe a cada rodada: o email antigo sai do caminho.
  const antigo = await prisma.user.findUnique({ where: { email: EMAILS.caixa } });
  if (antigo) {
    try {
      await prisma.userEstablishment.deleteMany({ where: { tenant_id, user_id: antigo.id } });
      await prisma.user.delete({ where: { id: antigo.id } });
    } catch {
      await prisma.user.update({ where: { id: antigo.id }, data: { active: false, email: `turno-antigo-${antigo.id}@teste.local` } });
    }
  }
}

async function usuario(tenant_id: string, email: string, name: string, role: "ADMIN" | "OPERADOR", emporio_role: "gestor" | "vendedor") {
  const dados = { active: true, role, tenant_id, emporio_role, emporio_only: false, emporio_keys: [] as string[] };
  return prisma.user.upsert({
    where: { email },
    update: dados,
    create: { ...dados, email, name, password_hash: SENHA_INUTIL },
  });
}

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com: rode npm run db:seed.");
  const tenant_id = owner.tenant_id;

  if (process.argv.includes("--restaurar-teto")) {
    await prisma.emporioSettings.updateMany({ where: { tenant_id }, data: { payment_approval_limit: null } });
    await prisma.$disconnect();
    return;
  }
  if (process.argv.includes("--recuar")) {
    const conta = await prisma.financialEntry.findFirstOrThrow({ where: { tenant_id, emporio_manual_description: `${PREFIXO}Juros` } });
    if (!conta.due_date) throw new Error("A conta de juros nao tem vencimento.");
    await prisma.financialEntry.update({ where: { id: conta.id }, data: { due_date: new Date(conta.due_date.getTime() - 86_400_000) } });
    await prisma.$disconnect();
    return;
  }

  await limpar(tenant_id);

  const gestor1 = await usuario(tenant_id, EMAILS.gestor1, "Turno Gestor Loja 1", "OPERADOR", "gestor");
  const vendedor1 = await usuario(tenant_id, EMAILS.vendedor1, "Turno Vendedor Lojas 1 e 2", "OPERADOR", "vendedor");
  const vendedor2 = await usuario(tenant_id, EMAILS.vendedor2, "Turno Vendedor Loja 2", "OPERADOR", "vendedor");
  // O campo Vendedor do balcao lista o cadastro de Vendedores, nao os usuarios.
  await prisma.emporioSeller.create({ data: { tenant_id, name: "Turno Vendedor Lojas 1 e 2", user_id: vendedor1.id } });

  // Assentos: o dono e os tres de cima; sobra um para o Caixa, cadastrado pela Equipe.
  await prisma.tenant.update({ where: { id: tenant_id }, data: { plan: "grupo" } });
  await prisma.user.updateMany({ where: { tenant_id, id: { notIn: [owner.id, gestor1.id, vendedor1.id, vendedor2.id] } }, data: { active: false } });

  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);

  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const caixaActions = await import("@/lib/actions/emporio-caixa");
  const equipe = await import("@/lib/actions/emporio-equipe");
  const db = prismaForTenant(tenant_id);
  const dono = { id: owner.id, role: owner.role };

  const categoria = await prisma.productCategory.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { name: "asc" } });
  if (!categoria) throw new Error("A conta do seed nao tem categoria de produto: abra o Estoque uma vez.");

  // A empresa vai dita: com outra empresa de cenario ativa na conta, a action recusa a loja sem empresa.
  const empresaPadrao = (await prisma.emporioCompany.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { created_at: "asc" }, select: { id: true } }))?.id ?? null;
  const loja1 = exigir(await cat.criarEstabelecimentoAction(db, dono, { name: `${PREFIXO}Loja 1`, company_id: empresaPadrao } as never), "loja 1") as { id: string };
  const loja2 = exigir(await cat.criarEstabelecimentoAction(db, dono, { name: `${PREFIXO}Loja 2`, company_id: empresaPadrao } as never), "loja 2") as { id: string };
  // D21: o roteiro confirma a sangria e o malote na Loja 1, entao ela pede a confirmacao (nasce desligada, Q695).
  await prisma.establishment.update({ where: { id: loja1.id }, data: { handover_confirmation_required: true } });
  await prisma.userEstablishment.createMany({
    data: [
      { tenant_id, user_id: gestor1.id, establishment_id: loja1.id },
      { tenant_id, user_id: vendedor1.id, establishment_id: loja1.id },
      { tenant_id, user_id: vendedor1.id, establishment_id: loja2.id },
      { tenant_id, user_id: vendedor2.id, establishment_id: loja2.id },
    ],
  });

  const caixa = exigir(
    await equipe.cadastrarMembroAction(db, dono, {
      name: "Turno Caixa Loja 1",
      email: EMAILS.caixa,
      emporio_role: "caixa",
      establishment_ids: [loja1.id],
    }),
    "cadastro do caixa",
  );
  if (!caixa.id) throw new Error("O cadastro do Caixa nao devolveu o id.");

  const racao = (
    exigir(await cat.criarProdutoEmporioAction(db, dono, { name: `${PREFIXO}Ração`, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }
  ).id;
  const quilo = (
    exigir(await cat.criarApresentacaoAction(db, dono, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }
  ).id;
  for (const loja of [loja1, loja2]) {
    exigir(await cat.definirPrecoAction(db, dono, { establishment_id: loja.id, presentation_id: quilo, price: 20 }), "preco");
    exigir(
      await est.implantarEstoqueAction(db, dono, { establishment_id: loja.id, emporio_product_id: racao, sealed: [], loose_qty: 100, unit_cost: 10 } as never),
      "estoque",
    );
    // O troco da loja: saldo inicial do Caixa 1, lancado pelo Dono antes de qualquer turno.
    const registro = await prisma.cashRegister.findFirst({ where: { tenant_id, establishment_id: loja.id, number: 1 } });
    if (!registro) throw new Error(`A loja ${loja.id} nasceu sem o Caixa 1.`);
    exigir(await caixaActions.saldoInicialCaixaAction(db, dono, { cash_register_id: registro.id, amount: 100 }), "saldo inicial do caixa");
  }

  // As contas a pagar da Loja 1 e o teto. As contas nascem antes do teto (ele nao vale para o Dono).
  const despesas = await import("@/lib/actions/emporio-despesas");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const raiz = await prisma.emporioCostCenter.findFirst({ where: { tenant_id, type: "despesa", parent_id: null } });
  if (!raiz) throw new Error("A conta do seed nao tem centro de custo de despesa.");
  const centro = await prisma.emporioCostCenter.create({
    data: { tenant_id, code: 9301, name: `${PREFIXO}Despesa`, parent_id: raiz.id, sort_order: 99, type: "despesa" },
  });
  const encargos = await import("@/lib/actions/emporio-encargos");
  const { company_id } = await prisma.establishment.findUniqueOrThrow({ where: { id: loja1.id }, select: { company_id: true } });
  const banco = await prisma.bankAccount.create({ data: { tenant_id, name: `${PREFIXO}Banco`, company_id, receives_pix: false } });
  await prisma.cashMovement.create({
    data: { tenant_id, bank_account_id: banco.id, direction: "entrada", amount: 1000, origin: "implantacao", occurred_at: new Date() },
  });
  for (const [descricao, fornecedor, valor, dias, comRegra] of [
    [`${PREFIXO}Conta`, `${PREFIXO}Fornecedor`, 40, 3, false],
    [`${PREFIXO}Atraso`, `${PREFIXO}Atrasado Ltda`, 29, -10, false],
    [`${PREFIXO}Juros`, `${PREFIXO}Juros Ltda`, 100, -10, true],
    [`${PREFIXO}Controle`, `${PREFIXO}Controle Ltda`, 60, -10, true],
  ] as const) {
    const forn = await prisma.emporioSupplier.create({ data: { tenant_id, kind: "externo", name: fornecedor, person_kind: "pj" } });
    const criada = exigir(
      await despesas.criarContaAvulsaAction(db, dono, {
        establishment_id: loja1.id,
        description: descricao,
        amount: valor,
        due_date: new Date(hojeEmBrasilia().getTime() + dias * 86_400_000),
        status: "pending",
        cost_center_id: centro.id,
        emporio_supplier_id: forn.id,
      } as never),
      descricao,
    ) as { entry: { entry_id: string } };
    // A regra e so desta conta (nao muda as outras da conta do seed) e some junto com ela.
    if (comRegra) {
      exigir(
        await encargos.gravarRegraDeEncargoAction(db, dono, { entry_id: criada.entry.entry_id, active: true, fine_pct: 2, interest_month_pct: 30, grace_days: 0 } as never),
        `regra de ${descricao}`,
      );
    }
  }
  await prisma.emporioSettings.upsert({
    where: { tenant_id },
    create: { tenant_id, fiado_due_days: 30, fiado_block_after_days: 365, payment_approval_limit: 30 },
    update: { payment_approval_limit: 30 },
  });

  console.log("Conta do seed:", tenant_id);
  console.log("Lojas:", loja1.id, loja2.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
