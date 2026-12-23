import "./_env-local";
import { limparTaxasDeCenario } from "./_cartao-cenario";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { arquivarEmpresasDeCenario } from "./_cenario-emporio-empresas";
import { soltarDespesaFixa } from "./_cenario-despesa-fixa";
import { centroDeDespesaDeTeste } from "./_emporio-centro";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { papelFinanceiro } from "./_emporio-papel";

/**
 * Monta, no banco LOCAL, o cenario da conta a receber manual, do lancamento direto, da previsao e do pedido de
 * pagamento por conta do Meu Emporio (Documento Mestre, Entrega 2b-2) para o roteiro
 * `scripts/navegador/emporio-titulos-e-previsao.py`. Nao e suite.
 *
 * Na conta do seed, com o prefixo "Tp ", sem mexer em configuracao da conta:
 *   - "Tp Loja 1" com o turno do Caixa 1 aberto (a gaveta);
 *   - a conta "Tp Banco" SEM saldo (PIX padrao da loja: a saida direta dela pede confirmacao do saldo negativo) e a
 *     conta "Tp Banco 2" com R$ 5.000,00 (de onde saem os pagamentos pedidos);
 *   - o cliente "Tp Devedor" com um fiado de R$ 80,00 vencido ha 20 dias (o titulo atrasado da previsao) e o
 *     cliente "Tp Cliente", sem divida (recebe a conta a receber manual);
 *   - dois pedidos de pagamento PENDENTES do Gestor (teto de R$ 500,00): "Tp Conta A" (R$ 1.000,00, dinheiro R$ 400,00
 *     com desconto de R$ 600,00 "Acordo") e "Tp Conta B" (R$ 1.000,00, pagamento parcial de R$ 700,00);
 *   - tp-financeiro@teste.local (Financeiro) e tp-gestor@teste.local (Gestor da Loja 1, sem o papel
 *     "dinheiro").
 *
 * Apaga antes o que rodadas anteriores criaram. Idempotente. `--limpar` so apaga. So banco local:
 * `exigirBancoLocal()` barra o resto. Os usuarios ficam na conta: sao inofensivos e o upsert os reaproveita.
 */
exigirBancoLocal();

const PREFIXO = "Tp ";
const SENHA_INUTIL = "sem-senha"; // hash que nenhuma senha produz: a sessao vem do cookie
const EMAILS = { financeiro: "tp-financeiro@teste.local", gestor: "tp-gestor@teste.local" };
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
  const usuarios = (await prisma.user.findMany({ where: { tenant_id, email: { in: Object.values(EMAILS) } }, select: { id: true } })).map((u) => u.id);
  // A descricao com o prefixo alcanca as contas de rodadas antigas que ficaram sem loja e sem cliente
  // (a lista de avulsas mostrava a "Tp Mensalidade" repetida por causa delas).
  const lancamentos = (
    await prisma.financialEntry.findMany({
      where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { related_id: { in: vendas } }, { emporio_customer_id: { in: clientes } }, { emporio_manual_description: { startsWith: PREFIXO } }] },
      select: { id: true },
    })
  ).map((l) => l.id);
  const baixas = await prisma.financialPayment.findMany({ where: { tenant_id, entry_id: { in: lancamentos } }, select: { settlement_id: true } });
  const liquidacoes = [...new Set(baixas.map((b) => b.settlement_id).filter((x): x is string => !!x))];
  const pedidos = (
    await prisma.emporioPaymentRequest.findMany({
      where: { tenant_id, OR: [{ requested_by_user_id: { in: usuarios } }, { entry_ids: { hasSome: lancamentos } }] },
      select: { id: true },
    })
  ).map((p) => p.id);
  const ondeHaDinheiro = [{ establishment_id: { in: lojas } }, { manager_establishment_id: { in: lojas } }, { bank_account_id: { in: contas } }, { sale_id: { in: vendas } }];
  const movimentos = await prisma.cashMovement.findMany({ where: { tenant_id, OR: ondeHaDinheiro }, select: { cash_transfer_id: true } });
  const transferencias = [...new Set(movimentos.map((m) => m.cash_transfer_id).filter((x): x is string => !!x))];

  const produtos = (await prisma.product.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((p) => p.id);
  const emporio = (await prisma.emporioProduct.findMany({ where: { tenant_id, product_id: { in: produtos } }, select: { id: true } })).map((p) => p.id);

  await prisma.emporioAuditLog.deleteMany({
    where: { tenant_id, OR: [{ target_id: { in: [...clientes, ...vendas, ...lancamentos, ...lojas, ...contas, ...pedidos, ...liquidacoes] } }, { establishment_id: { in: lojas } }] },
  });
  await prisma.emporioPaymentRequest.deleteMany({ where: { tenant_id, id: { in: pedidos } } });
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
  await arquivarEmpresasDeCenario(prisma, tenant_id);
  if (process.argv.includes("--limpar")) {
    console.log("Limpo o prefixo", JSON.stringify(PREFIXO), "na conta", tenant_id);
    await prisma.$disconnect();
    return;
  }

  await prisma.tenant.update({ where: { id: tenant_id }, data: { plan: "grupo" } });
  const { setTenantFeatureAction } = await import("@/lib/actions/platform-features");
  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);

  // Teto de R$ 500,00 para o pedido de pagamento; sem bloqueio de fiado que atrapalhe a venda vencida de montagem.
  await prisma.emporioSettings.upsert({
    where: { tenant_id },
    update: { fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: 500 },
    create: { tenant_id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: 500 },
  });

  await usuario(tenant_id, EMAILS.financeiro, "Tp Financeiro", papelFinanceiro());
  const gestor = await usuario(tenant_id, EMAILS.gestor, "Tp Gestor", { emporio_role: "gestor", emporio_only: false });

  const cat = await import("@/lib/actions/emporio-catalogo");
  const cx = await import("@/lib/actions/emporio-caixa");
  const desp = await import("@/lib/actions/emporio-despesas");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const est = await import("@/lib/actions/emporio-estoque");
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
  exigir(await est.implantarEstoqueAction(db, dono, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");

  // "Tp Banco": sem saldo inicial, o PIX padrao da loja. "Tp Banco 2": R$ 5.000,00.
  const conta = (
    exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}Banco`, bank: "Banco Tp", pix_all_establishments: true, company_id } as never), "conta") as { id: string }
  ).id;
  exigir(await cx.definirContaPixAction(db, dono, loja, { bank_account_id: conta }), "conta PIX padrao da loja");
  const conta2 = (exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}Banco 2`, bank: "Banco Tp 2", company_id } as never), "conta 2") as { id: string }).id;
  exigir(await cx.saldoInicialCaixaAction(db, dono, { bank_account_id: conta2, amount: 5000 }), "saldo inicial da conta 2");
  const turno = await abrirTurnoDeTeste(db, dono, loja);

  // O titulo atrasado da previsao: fiado de R$ 80,00 vendido ha 25 dias, vencido ha 20.
  const devedor = await prisma.emporioCustomer.create({ data: { tenant_id, name: `${PREFIXO}Devedor`, person_kind: "pf", phone: "34990000201" } as never });
  await prisma.emporioCustomer.create({ data: { tenant_id, name: `${PREFIXO}Cliente`, person_kind: "pf", phone: "34990000202" } as never });
  exigir(
    await vendas.venderAction(db, dono, {
      operation_key: `cenario-tp-${Date.now()}`,
      establishment_id: loja,
      cash_register_id: turno.cash_register_id,
      customer_id: devedor.id,
      sold_at: new Date(Date.now() - 25 * DIA),
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 8 }],
      payments: [{ amount: 80, kind: "fiado", due_date: somaDias(hojeStr, -20) }],
    } as never),
    "venda fiado vencida do Devedor",
  );

  // Dois pedidos de pagamento pendentes do Gestor (acima do teto de R$ 500,00), pagos de "Tp Banco 2".
  const aClassificar = await centroDeDespesaDeTeste(db);
  const gestorAtor = { id: gestor.id, role: gestor.role };
  for (const [nome, valores] of [
    ["Conta A", [{ amount: 400, discount: 600, discount_reason: "Acordo" }]],
    ["Conta B", [{ amount: 700 }]],
  ] as const) {
    const criada = exigir(
      await desp.criarContaAvulsaAction(db, dono, {
        cost_center_id: aClassificar,
        establishment_id: loja,
        description: `${PREFIXO}${nome}`,
        amount: 1000,
        due_date: somaDias(hojeStr, 15),
        status: "pending",
        emporio_other_name: "Fornecedor Tp",
      } as never),
      nome,
    ) as { entry: { entry_id: string } };
    const entry_id = criada.entry.entry_id;
    const pedido = exigir(
      await desp.pagarDespesasAction(db, gestorAtor, {
        entry_ids: [entry_id],
        from: { bank_account_id: conta2 },
        valores: valores.map((v) => ({ entry_id, ...v })),
      } as never),
      `pedido de pagamento de ${nome}`,
    ) as { waiting_approval?: boolean };
    if (!pedido.waiting_approval) throw new Error(`${nome}: o pagamento do Gestor nao virou pedido (teto de R$ 500,00).`);
  }

  console.log("Conta do seed:", tenant_id, "(hoje:", hojeStr + ")");
  console.log("Loja:", loja, "Tp Banco:", conta, "Tp Banco 2:", conta2, "Financeiro:", EMAILS.financeiro, "Gestor:", EMAILS.gestor);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
