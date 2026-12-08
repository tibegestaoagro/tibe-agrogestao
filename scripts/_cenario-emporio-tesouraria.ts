import "./_env-local";
import { limparTaxasDeCenario } from "./_cartao-cenario";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { soltarDespesaFixa } from "./_cenario-despesa-fixa";
import { centroDeDespesaDeTeste } from "./_emporio-centro";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { CPF_DE_TESTE } from "./_emporio-cheque";

/**
 * Monta, no banco LOCAL, o cenario da tesouraria do Meu Emporio (Documento Mestre, Entrega 4a) para o roteiro
 * `scripts/navegador/emporio-tesouraria.py`. Nao e suite.
 *
 * Na conta do seed, com o prefixo "Tes ", duas EMPRESAS novas (alem da que o seed ja tem, sem dinheiro de teste):
 *   - "Tes Alfa": a "Tes Alfa Loja" (turno aberto, uma conta a pagar de R$ 70,00 vencendo hoje, um cheque de R$ 60,00
 *     do cliente "Tes Alfa Cliente") e tres contas: "Tes Alfa Banco 1" (R$ 1.000,00), "Tes Alfa Banco 2" (R$ 500,00)
 *     e "Tes Alfa Banco 3" (zerada). Transferencias ja feitas, todas na Alfa:
 *       A1 para A2 R$ 200,00 (a INTERNA do extrato junto);
 *       A1 para a gerencia R$ 110,00 e a gerencia para A2 R$ 110,00 (a gerencia fica SEM dinheiro: o estorno da
 *       primeira e recusado, INSUFFICIENT_CASH), com a observacao "R5 gerencia";
 *       A1 para A3 R$ 150,00 e A3 para A1 R$ 150,00 (A3 fica SEM saldo: o estorno da primeira pede confirmacao),
 *       com a observacao "R5 conta".
 *   - "Tes Beta": a "Tes Beta Loja" (turno aberto, conta a pagar de R$ 30,00 hoje, cheque de R$ 40,00 do cliente
 *     "Tes Beta Cliente") e a "Tes Beta Banco" (R$ 800,00) com LIMITE de R$ 2.000,00 vigente.
 *
 * Apaga antes o que rodadas anteriores criaram. Idempotente. `--limpar` so apaga. So banco local:
 * `exigirBancoLocal()` barra o resto. Rode `--limpar` ao fim: com mais de uma empresa, outros roteiros mudam de tela.
 */
exigirBancoLocal();

const PREFIXO = "Tes ";
const DIA = 86_400_000;

const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (dia: string, n: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA);
const dia = (dia_: string, n: number) => new Date(`${somaDias(dia_, n).toISOString().slice(0, 10)}T00:00:00Z`);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function limpar(tenant_id: string) {
  const empresas = (await prisma.emporioCompany.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((e) => e.id);
  const lojas = (await prisma.establishment.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((l) => l.id);
  const contas = (await prisma.bankAccount.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const vendas = (await prisma.emporioSale.findMany({ where: { tenant_id, establishment_id: { in: lojas } }, select: { id: true } })).map((v) => v.id);
  const clientes = (await prisma.emporioCustomer.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const cheques = (
    await prisma.emporioCheck.findMany({
      where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { customer_id: { in: clientes } }, { sale_id: { in: vendas } }] },
      select: { id: true },
    })
  ).map((c) => c.id);
  const lancamentos = (
    await prisma.financialEntry.findMany({ where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { related_id: { in: vendas } }, { emporio_manual_description: { startsWith: PREFIXO } }] }, select: { id: true } })
  ).map((l) => l.id);
  const baixas = await prisma.financialPayment.findMany({ where: { tenant_id, entry_id: { in: lancamentos } }, select: { settlement_id: true } });
  const liquidacoes = [...new Set(baixas.map((b) => b.settlement_id).filter((x): x is string => !!x))];
  const doCheque = await prisma.emporioCheck.findMany({ where: { tenant_id, id: { in: cheques }, settlement_id: { not: null } }, select: { settlement_id: true } });
  for (const c of doCheque) if (c.settlement_id && !liquidacoes.includes(c.settlement_id)) liquidacoes.push(c.settlement_id);
  const ondeHaDinheiro = [{ establishment_id: { in: lojas } }, { manager_establishment_id: { in: lojas } }, { bank_account_id: { in: contas } }, { sale_id: { in: vendas } }];
  const movimentos = await prisma.cashMovement.findMany({ where: { tenant_id, OR: ondeHaDinheiro }, select: { cash_transfer_id: true } });
  const transferencias = [...new Set(movimentos.map((m) => m.cash_transfer_id).filter((x): x is string => !!x))];
  const limites = (await prisma.emporioBankLimit.findMany({ where: { tenant_id, bank_account_id: { in: contas } }, select: { id: true } })).map((l) => l.id);
  const produtos = (await prisma.product.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((p) => p.id);
  const emporio = (await prisma.emporioProduct.findMany({ where: { tenant_id, product_id: { in: produtos } }, select: { id: true } })).map((p) => p.id);

  await prisma.emporioAuditLog.deleteMany({
    where: {
      tenant_id,
      OR: [{ target_id: { in: [...clientes, ...vendas, ...lancamentos, ...lojas, ...contas, ...cheques, ...empresas, ...limites, ...transferencias] } }, { establishment_id: { in: lojas } }],
    },
  });
  await prisma.cashMovement.deleteMany({ where: { tenant_id, OR: [...ondeHaDinheiro, { check_id: { in: cheques } }] } });
  await prisma.cashTransfer.deleteMany({ where: { tenant_id, id: { in: transferencias } } });
  await prisma.cashCount.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.emporioCheck.deleteMany({ where: { tenant_id, id: { in: cheques } } });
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
  await prisma.emporioBankLimit.deleteMany({ where: { tenant_id, bank_account_id: { in: contas } } });
  await prisma.bankAccount.deleteMany({ where: { tenant_id, id: { in: contas } } });
  await prisma.emporioCompany.deleteMany({ where: { tenant_id, id: { in: empresas } } });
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
  const { setTenantFeatureAction } = await import("@/lib/actions/platform-features");
  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);

  const emp = await import("@/lib/actions/emporio-empresas");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const cx = await import("@/lib/actions/emporio-caixa");
  const desp = await import("@/lib/actions/emporio-despesas");
  const vendas = await import("@/lib/actions/emporio-vendas");
  const lim = await import("@/lib/actions/emporio-limites");
  const db = prismaForTenant(tenant_id);
  const dono = { id: owner.id, role: owner.role };

  const categoria = await prisma.productCategory.findFirst({ where: { tenant_id, archived_at: null }, orderBy: { name: "asc" } });
  if (!categoria) throw new Error("A conta do seed nao tem categoria de produto: abra o Estoque uma vez.");
  const aClassificar = await centroDeDespesaDeTeste(db);

  let seq = 0;
  async function empresa(nome: string, opts: { conta_a_pagar: number; cheque: number }) {
    const company_id = (exigir(await emp.criarEmpresaAction(db, dono, { name: `${PREFIXO}${nome}` }), "empresa") as { id: string }).id;
    const loja = (exigir(await cat.criarEstabelecimentoAction(db, dono, { name: `${PREFIXO}${nome} Loja`, company_id } as never), "loja") as { id: string }).id;
    const racao = (exigir(await cat.criarProdutoEmporioAction(db, dono, { name: `${PREFIXO}${nome} Ração`, category_id: categoria!.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
    const quilo = (exigir(await cat.criarApresentacaoAction(db, dono, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
    exigir(await cat.definirPrecoAction(db, dono, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
    exigir(await est.implantarEstoqueAction(db, dono, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");
    const turno = await abrirTurnoDeTeste(db, dono, loja);

    exigir(
      await desp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        cost_center_id: aClassificar,
        establishment_id: loja,
        description: `${PREFIXO}${nome} Conta`,
        amount: opts.conta_a_pagar,
        due_date: dia(hojeStr, 0),
        status: "pending",
      }),
      "conta a pagar",
    );

    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id, name: `${PREFIXO}${nome} Cliente`, person_kind: "pf", phone: nome === "Alfa" ? "34990000401" : "34990000402" } as never });
    exigir(
      await vendas.venderAction(db, dono, {
        operation_key: `cenario-tes-${Date.now()}-${(seq += 1)}`,
        establishment_id: loja,
        cash_register_id: turno.cash_register_id,
        customer_id: cliente.id,
        items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: opts.cheque / 10 }],
        payments: [
          {
            amount: opts.cheque,
            kind: "cheque",
            check: { number: nome === "Alfa" ? "7001" : "7002", bank: "Sicoob", agency: "0001", account: "12345-6", holder_name: `${PREFIXO}${nome} Titular`, holder_document: CPF_DE_TESTE, good_for: dia(hojeStr, 3) },
          },
        ],
      } as never),
      "venda com cheque",
    );
    return { company_id, loja };
  }
  const conta = async (nome: string, company_id: string, saldo: number | null) => {
    const id = (exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}${nome}`, bank: "Banco Tes", pix_all_establishments: true, company_id } as never), "conta") as { id: string }).id;
    if (saldo) exigir(await cx.saldoInicialCaixaAction(db, dono, { bank_account_id: id, amount: saldo }), `saldo inicial de ${nome}`);
    return id;
  };
  const transferir = async (de: { bank_account_id?: string; manager_establishment_id?: string }, para: { bank_account_id?: string; manager_establishment_id?: string }, amount: number, notes: string | null) =>
    exigir(await cx.transferirCaixaAction(db, dono, { operation_key: `cenario-tes-t-${Date.now()}-${(seq += 1)}`, from: de, to: para, amount, notes } as never), `transferencia de ${amount}`);

  const alfa = await empresa("Alfa", { conta_a_pagar: 70, cheque: 60 });
  const a1 = await conta("Alfa Banco 1", alfa.company_id, 1000);
  const a2 = await conta("Alfa Banco 2", alfa.company_id, 500);
  const a3 = await conta("Alfa Banco 3", alfa.company_id, null);
  await transferir({ bank_account_id: a1 }, { bank_account_id: a2 }, 200, "interna A1 A2");
  await transferir({ bank_account_id: a1 }, { manager_establishment_id: alfa.loja }, 110, "R5 gerencia");
  await transferir({ manager_establishment_id: alfa.loja }, { bank_account_id: a2 }, 110, "R5 gerencia esvazia");
  await transferir({ bank_account_id: a1 }, { bank_account_id: a3 }, 150, "R5 conta");
  await transferir({ bank_account_id: a3 }, { bank_account_id: a1 }, 150, "R5 conta esvazia");

  const beta = await empresa("Beta", { conta_a_pagar: 30, cheque: 40 });
  const b1 = await conta("Beta Banco", beta.company_id, 800);
  exigir(await lim.criarLimiteAction(db, dono, b1, { amount: 2000, starts_on: dia(hojeStr, -1), ends_on: null, monthly_rate: null, notes: "Limite do cenario" } as never), "limite");

  console.log("Conta do seed:", tenant_id, "(hoje:", hojeStr + ")");
  console.log("Alfa:", alfa.company_id, "Beta:", beta.company_id, "Contas:", a1, a2, a3, b1);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
