import "./_env-local";
import { limparTaxasDeCenario } from "./_cartao-cenario";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { soltarDespesaFixa } from "./_cenario-despesa-fixa";
import { centroDeDespesaDeTeste } from "./_emporio-centro";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { papelFinanceiro } from "./_emporio-papel";

/**
 * Monta, no banco LOCAL, o cenario da baixa parcial e do estorno do Meu Emporio (Documento Mestre, Entrega 2a)
 * para o roteiro `scripts/navegador/emporio-estorno.py`. Nao e suite.
 *
 * Na conta do seed, com o prefixo "Et ", sem mexer em configuracao da conta:
 *   - "Et Loja 1" com o turno do Caixa 1 aberto e a empresa ativa mais antiga da conta (se houver mais de uma);
 *   - a conta "Et Banco" com saldo inicial de R$ 300,00 (de onde o Financeiro paga);
 *   - as contas a pagar "Et Despesa" (R$ 100,00) e "Et Despesa Grande" (R$ 1.000,00), ambas em "A classificar";
 *   - FIADO: "Et Maria" deve R$ 100,00 (venda no fiado), e ja pagou os R$ 100,00 em DINHEIRO na gaveta da loja:
 *     o roteiro estorna parte do recebimento e cancela a venda, e a gaveta tem de voltar uma vez so;
 *   - et-financeiro@teste.local (Financeiro) e et-gestor@teste.local (Gestor da Loja 1);
 *   - A7: "Et Joana" (baixa com desconto) e "Et Rita" (baixa com juros R$ 2,00 e multa R$ 1,00).
 *
 * Apaga antes o que rodadas anteriores criaram. Idempotente. `--limpar` so apaga. So banco local:
 * `exigirBancoLocal()` barra o resto. Os dois usuarios ficam na conta: sao inofensivos e o upsert os reaproveita.
 */
exigirBancoLocal();

const PREFIXO = "Et ";
const SENHA_INUTIL = "sem-senha"; // hash que nenhuma senha produz: a sessao vem do cookie
const EMAILS = { financeiro: "et-financeiro@teste.local", gestor: "et-gestor@teste.local" };
const DIA = 86_400_000;

const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (dia: string, n: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function limpar(tenant_id: string) {
  const lojas = (await prisma.establishment.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((l) => l.id);
  const contas = (await prisma.bankAccount.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const vendas = (await prisma.emporioSale.findMany({ where: { tenant_id, establishment_id: { in: lojas } }, select: { id: true } })).map((v) => v.id);
  const clientes = (await prisma.emporioCustomer.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const lancamentos = (
    // A conta avulsa "Et ..." que ficou sem loja (a loja de uma rodada antiga saiu) tambem sai: sem isso o roteiro achava a velha.
    await prisma.financialEntry.findMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { related_id: { in: vendas } }, { emporio_manual_description: { startsWith: PREFIXO } }] }, select: { id: true } })
  ).map((l) => l.id);
  const baixas = await prisma.financialPayment.findMany({ where: { tenant_id, entry_id: { in: lancamentos } }, select: { settlement_id: true } });
  const liquidacoes = [...new Set(baixas.map((b) => b.settlement_id).filter((x): x is string => !!x))];
  const ondeHaDinheiro = [{ establishment_id: { in: lojas } }, { manager_establishment_id: { in: lojas } }, { bank_account_id: { in: contas } }, { sale_id: { in: vendas } }];
  const movimentos = await prisma.cashMovement.findMany({ where: { tenant_id, OR: ondeHaDinheiro }, select: { cash_transfer_id: true } });
  const transferencias = [...new Set(movimentos.map((m) => m.cash_transfer_id).filter((x): x is string => !!x))];

  const produtos = (await prisma.product.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((p) => p.id);
  const emporio = (await prisma.emporioProduct.findMany({ where: { tenant_id, product_id: { in: produtos } }, select: { id: true } })).map((p) => p.id);

  await prisma.emporioAuditLog.deleteMany({
    where: { tenant_id, OR: [{ target_id: { in: [...clientes, ...vendas, ...lancamentos, ...lojas, ...contas] } }, { establishment_id: { in: lojas } }] },
  });
  await prisma.cashMovement.deleteMany({ where: { tenant_id, OR: ondeHaDinheiro } });
  await prisma.cashTransfer.deleteMany({ where: { tenant_id, id: { in: transferencias } } });
  await prisma.cashCount.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.stockMovement.deleteMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { product_id: { in: produtos } }] } });
  await prisma.cardReceivable.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.emporioSalePayment.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  // O estorno aponta para a baixa (Restrict): as negativas saem primeiro.
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos }, reverses_payment_id: { not: null } } });
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos } } });
  await prisma.emporioSettlement.deleteMany({ where: { tenant_id, id: { in: liquidacoes } } });
  await soltarDespesaFixa(prisma, { tenant_id, lojas, lancamentos });
  await prisma.financialEntry.deleteMany({ where: { tenant_id, id: { in: lancamentos } } });
  await prisma.emporioSaleItem.deleteMany({ where: { tenant_id, sale_id: { in: vendas } } });
  await prisma.emporioSale.deleteMany({ where: { tenant_id, id: { in: vendas } } });
  await prisma.emporioCustomer.deleteMany({ where: { tenant_id, id: { in: clientes } } });
  await prisma.cashHandover.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashSession.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.cashRegister.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.stockLimit.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.presentationPrice.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.productPresentation.deleteMany({ where: { tenant_id, emporio_product_id: { in: emporio } } });
  await prisma.emporioProduct.deleteMany({ where: { tenant_id, id: { in: emporio } } });
  await prisma.product.deleteMany({ where: { tenant_id, id: { in: produtos } } });
  await prisma.userEstablishment.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await limparTaxasDeCenario(prisma, { tenant_id, establishment_ids: lojas });
  await prisma.establishment.deleteMany({ where: { tenant_id, id: { in: lojas } } });
  await prisma.bankAccount.deleteMany({ where: { tenant_id, id: { in: contas } } });
}

async function usuario(tenant_id: string, email: string, name: string, extra: Record<string, unknown>) {
  const dados = { active: true, role: "OPERADOR" as const, tenant_id, emporio_keys: [] as string[], ...extra };
  return prisma.user.upsert({ where: { email }, update: dados, create: { ...dados, email, name, password_hash: SENHA_INUTIL } });
}

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com: rode npm run db:seed.");
  const tenant_id = owner.tenant_id;

  await limpar(tenant_id);
  if (process.argv.includes("--limpar")) {
    console.log("Limpo o prefixo", JSON.stringify(PREFIXO), "na conta", tenant_id);
    await prisma.$disconnect();
    return;
  }

  await prisma.tenant.update({ where: { id: tenant_id }, data: { plan: "grupo" } });
  // Sem teto de aprovacao: outros cenarios gravam R$ 500,00 aqui, e o pagamento de R$ 1.000,00 viraria pedido.
  await prisma.emporioSettings.upsert({
    where: { tenant_id },
    update: { payment_approval_limit: null },
    create: { tenant_id, payment_approval_limit: null },
  });
  const { setTenantFeatureAction } = await import("@/lib/actions/platform-features");
  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);

  await usuario(tenant_id, EMAILS.financeiro, "Et Financeiro", papelFinanceiro());
  const gestor = await usuario(tenant_id, EMAILS.gestor, "Et Gestor", { emporio_role: "gestor", emporio_only: false });

  const cat = await import("@/lib/actions/emporio-catalogo");
  const cx = await import("@/lib/actions/emporio-caixa");
  const desp = await import("@/lib/actions/emporio-despesas");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const db = prismaForTenant(tenant_id);
  const dono = { id: owner.id, role: owner.role };

  const categoria = await prisma.productCategory.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { name: "asc" } });
  if (!categoria) throw new Error("A conta do seed nao tem categoria de produto: abra o Estoque uma vez.");
  // Com mais de uma empresa ativa, loja e conta nova pedem a empresa: usa a mais antiga. Sem empresa, o cadastro cuida.
  const empresa = await prisma.emporioCompany.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { created_at: "asc" }, select: { id: true } });
  const company_id = empresa?.id ?? null;

  const loja = (exigir(await cat.criarEstabelecimentoAction(db, dono, { name: `${PREFIXO}Loja 1`, company_id } as never), "loja") as { id: string }).id;
  await prisma.userEstablishment.createMany({ data: [{ tenant_id, user_id: gestor.id, establishment_id: loja }] });

  const racao = (exigir(await cat.criarProdutoEmporioAction(db, dono, { name: `${PREFIXO}Ração`, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, dono, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, dono, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
  const est = await import("@/lib/actions/emporio-estoque");
  exigir(await est.implantarEstoqueAction(db, dono, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");

  const conta = (
    exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}Banco`, bank: "Banco Et", pix_all_establishments: true, company_id } as never), "conta") as { id: string }
  ).id;
  exigir(await cx.saldoInicialCaixaAction(db, dono, { bank_account_id: conta, amount: 300 }), "saldo inicial da conta");
  const turno = await abrirTurnoDeTeste(db, dono, loja);

  const aClassificar = await centroDeDespesaDeTeste(db);
  for (const [nome, valor] of [["Despesa", 100], ["Despesa Grande", 1000]] as const) {
    exigir(
      await desp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        cost_center_id: aClassificar,
        establishment_id: loja,
        description: `${PREFIXO}${nome}`,
        amount: valor,
        due_date: somaDias(hojeStr, 15),
        status: "pending",
      }),
      nome,
    );
  }

  const maria = await prisma.emporioCustomer.create({ data: { tenant_id, name: `${PREFIXO}Maria`, person_kind: "pf", phone: "34990000093" } as never });
  exigir(
    await vendas.venderAction(db, dono, {
      operation_key: `cenario-et-${Date.now()}`,
      establishment_id: loja,
      cash_register_id: turno.cash_register_id,
      customer_id: maria.id,
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 10 }],
      payments: [{ amount: 100, kind: "fiado", due_date: somaDias(hojeStr, 5) }],
    } as never),
    "venda fiado",
  );
  exigir(
    await cx.receberFiadoAction(db, dono, {
      operation_key: `cenario-et-recebe-${Date.now()}`,
      customer_id: maria.id,
      establishment_id: loja,
      amount: 100,
      kind: "dinheiro",
      cash_register_id: turno.cash_register_id,
    } as never),
    "recebimento do fiado em dinheiro",
  );

  // C32 e C33: "Et Joana" deve R$ 50,00 e pagou R$ 45,00 por PIX com R$ 5,00 de desconto (baixa que so se estorna
  // inteira). A conta que recebeu fica zerada por uma transferencia: estornar essa baixa pede a confirmacao do saldo.
  const contaNova = async (nome: string) =>
    (exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}${nome}`, bank: "Banco Et", pix_all_establishments: true, company_id } as never), "conta") as { id: string }).id;
  const segunda = await contaNova("Segunda Conta");
  const terceira = await contaNova("Terceira Conta");
  const joana = await prisma.emporioCustomer.create({ data: { tenant_id, name: `${PREFIXO}Joana`, person_kind: "pf", phone: "34990000094" } as never });
  exigir(
    await vendas.venderAction(db, dono, {
      operation_key: `cenario-et-joana-${Date.now()}`,
      establishment_id: loja,
      cash_register_id: turno.cash_register_id,
      customer_id: joana.id,
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 5 }],
      payments: [{ amount: 50, kind: "fiado", due_date: somaDias(hojeStr, 5) }],
    } as never),
    "venda fiado da Joana",
  );
  const contaDaJoana = await prisma.financialEntry.findFirstOrThrow({ where: { tenant_id, emporio_customer_id: joana.id }, select: { id: true } });
  exigir(
    await cx.receberFiadoAction(db, dono, {
      operation_key: `cenario-et-recebe-joana-${Date.now()}`,
      customer_id: joana.id,
      establishment_id: loja,
      amount: 45,
      kind: "pix",
      bank_account_id: segunda,
      valores: [{ entry_id: contaDaJoana.id, discount: 5, discount_reason: "Desconto do cenario" }],
    } as never),
    "recebimento com desconto",
  );
  exigir(
    await cx.transferirCaixaAction(db, dono, { operation_key: `cenario-et-zera-${Date.now()}`, from: { bank_account_id: segunda }, to: { bank_account_id: terceira }, amount: 45, notes: "zera a conta que recebeu" } as never),
    "transferencia que zera a conta",
  );
  // A7: principal 50 mais encargos 3; o PIX vai para uma conta que o roteiro nao soma.
  const quarta = await contaNova("Quarta Conta");
  const rita = await prisma.emporioCustomer.create({ data: { tenant_id, name: `${PREFIXO}Rita`, person_kind: "pf", phone: "34990000095" } as never });
  exigir(
    await vendas.venderAction(db, dono, {
      operation_key: `cenario-et-rita-${Date.now()}`,
      establishment_id: loja,
      cash_register_id: turno.cash_register_id,
      customer_id: rita.id,
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 5 }],
      payments: [{ amount: 50, kind: "fiado", due_date: somaDias(hojeStr, 5) }],
    } as never),
    "venda fiado da Rita",
  );
  const contaDaRita = await prisma.financialEntry.findFirstOrThrow({ where: { tenant_id, emporio_customer_id: rita.id }, select: { id: true } });
  exigir(
    await cx.receberFiadoAction(db, dono, {
      operation_key: `cenario-et-recebe-rita-${Date.now()}`,
      customer_id: rita.id,
      establishment_id: loja,
      amount: 53,
      kind: "pix",
      bank_account_id: quarta,
      valores: [{ entry_id: contaDaRita.id, interest: 2, fine: 1 }],
    } as never),
    "recebimento com juros e multa",
  );
  console.log("Conta do seed:", tenant_id, "(hoje:", hojeStr + ")");
  console.log("Loja:", loja, "Conta:", conta, "Financeiro:", EMAILS.financeiro, "Gestor:", EMAILS.gestor);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
