import "./_env-local";
import { limparTaxasDeCenario } from "./_cartao-cenario";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { arquivarEmpresasDeCenario } from "./_cenario-emporio-empresas";
import { soltarDespesaFixa } from "./_cenario-despesa-fixa";
import { centroDeDespesaDeTeste } from "./_emporio-centro";
import { setTenantFeatureAction } from "@/lib/actions/platform-features";

/**
 * Monta, no banco LOCAL, o cenario do fluxo de caixa por dia e dos recorrentes do Meu Emporio (Documento Mestre,
 * Entrega 4b) para o roteiro `scripts/navegador/emporio-fluxo-e-recorrentes.py`. Nao e suite.
 *
 * Na conta do seed, com o prefixo "Fx ", duas empresas (a segunda existe para a primeira ter um recorte de verdade):
 *   - "Fx Alfa": "Fx Alfa Loja" (80 m2), "Fx Alfa Banco 1" (R$ 5.000,00) e "Fx Alfa Banco 2" (R$ 2.000,00), os dois
 *     saldos iniciais datados de 6 dias atras (o saldo de ONTEM so existe com historico);
 *   - "Fx Beta": "Fx Beta Banco" (R$ 3.000,00), fora do recorte da Alfa.
 *   Movimentos de HOJE, todos nas contas: entrada de R$ 120,00 no Alfa 1 (implantacao), a conta paga "Fx Conta Paga" de
 *   R$ 250,00 (saida externa), Alfa 1 para Alfa 2 R$ 300,00 e Alfa 2 para Alfa 1 R$ 50,00 (as duas internas, que o fluxo da Alfa
 *   NAO mostra) e a "Fx Internet" de R$ 200,00 do mes, paga hoje pelo Alfa 1. Liquido de hoje na Alfa: menos R$ 330,00.
 *   - Contas a pagar avulsas na Alfa Loja: R$ 800,00 daqui a 3 dias e R$ 9.000,00 daqui a 10 (o saldo fica negativo a
 *     partir do dia 10 e segue assim: dezenas de dias criticos).
 *   - "Fx Internet": despesa fixa manual de R$ 200,00 (100% da Alfa Loja, dia 20, 12 meses gerados, a do mes ja paga):
 *     a unica com baixa, para a "nao alterada" do Mudar valor.
 *   - O dono (owner@example.com) enxerga tudo.
 *
 * Apaga antes o que rodadas anteriores criaram, inclusive os modelos "Fx " que o roteiro cadastra pela tela. Idempotente.
 * `--limpar` so apaga (rode ao fim: com mais de uma empresa, outros roteiros mudam de tela). So banco local:
 * `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const PREFIXO = "Fx ";
const DIA = 86_400_000;

const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (dia: string, n: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA).toISOString().slice(0, 10);
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00Z`);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function limpar(tenant_id: string) {
  const empresas = (await prisma.emporioCompany.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((e) => e.id);
  const lojas = (await prisma.establishment.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((l) => l.id);
  const contas = (await prisma.bankAccount.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const modelos = (await prisma.fixedExpenseTemplate.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((m) => m.id);
  const ocorrencias = await prisma.fixedExpenseOccurrence.findMany({ where: { tenant_id, template_id: { in: modelos } }, select: { financial_entry_id: true } });
  const entradasDasFixas = ocorrencias.map((o) => o.financial_entry_id);
  const lancamentos = (
    await prisma.financialEntry.findMany({
      where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { id: { in: entradasDasFixas } }, { emporio_manual_description: { startsWith: PREFIXO } }] },
      select: { id: true },
    })
  ).map((l) => l.id);
  const baixas = await prisma.financialPayment.findMany({ where: { tenant_id, entry_id: { in: lancamentos } }, select: { settlement_id: true } });
  const liquidacoes = [...new Set(baixas.map((b) => b.settlement_id).filter((x): x is string => !!x))];
  const ondeHaDinheiro = [{ establishment_id: { in: lojas } }, { manager_establishment_id: { in: lojas } }, { bank_account_id: { in: contas } }];
  const movimentos = await prisma.cashMovement.findMany({ where: { tenant_id, OR: ondeHaDinheiro }, select: { cash_transfer_id: true } });
  const transferencias = [...new Set(movimentos.map((m) => m.cash_transfer_id).filter((x): x is string => !!x))];

  await prisma.emporioAuditLog.deleteMany({
    where: { tenant_id, OR: [{ target_id: { in: [...lancamentos, ...modelos, ...lojas, ...contas, ...empresas, ...liquidacoes, ...transferencias] } }, { establishment_id: { in: lojas } }] },
  });
  await prisma.emporioPaymentRequest.deleteMany({ where: { tenant_id, entry_ids: { hasSome: lancamentos } } });
  await prisma.cashMovement.deleteMany({ where: { tenant_id, OR: ondeHaDinheiro } });
  await prisma.cashTransfer.deleteMany({ where: { tenant_id, id: { in: transferencias } } });
  await prisma.fixedExpenseOccurrence.deleteMany({ where: { tenant_id, template_id: { in: modelos } } });
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos }, reverses_payment_id: { not: null } } });
  await prisma.financialPayment.deleteMany({ where: { tenant_id, entry_id: { in: lancamentos } } });
  await prisma.emporioSettlement.deleteMany({ where: { tenant_id, id: { in: liquidacoes } } });
  await soltarDespesaFixa(prisma, { tenant_id, lojas, lancamentos });
  await prisma.financialEntry.deleteMany({ where: { tenant_id, id: { in: lancamentos } } });
  await prisma.fixedExpenseAmountChange.deleteMany({ where: { tenant_id, template_id: { in: modelos } } });
  await prisma.fixedExpenseSplit.deleteMany({ where: { tenant_id, template_id: { in: modelos } } });
  await prisma.fixedExpenseTemplate.deleteMany({ where: { tenant_id, id: { in: modelos } } });
  await prisma.cashRegister.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.stockLimit.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await prisma.userEstablishment.deleteMany({ where: { tenant_id, establishment_id: { in: lojas } } });
  await limparTaxasDeCenario(prisma, { tenant_id, establishment_ids: lojas });
  await prisma.establishment.deleteMany({ where: { tenant_id, id: { in: lojas } } });
  await prisma.bankAccount.deleteMany({ where: { tenant_id, id: { in: contas } } });
  await prisma.emporioCompany.deleteMany({ where: { tenant_id, id: { in: empresas } } });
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
  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);
  await prisma.emporioSettings.upsert({
    where: { tenant_id },
    update: { payment_approval_limit: null },
    create: { tenant_id, payment_approval_limit: null },
  });

  const emp = await import("@/lib/actions/emporio-empresas");
  const cat = await import("@/lib/actions/emporio-catalogo");
  const cx = await import("@/lib/actions/emporio-caixa");
  const desp = await import("@/lib/actions/emporio-despesas");
  const db = prismaForTenant(tenant_id);
  const dono = { id: owner.id, role: owner.role };
  const aClassificar = await centroDeDespesaDeTeste(db);

  const alfa = (exigir(await emp.criarEmpresaAction(db, dono, { name: `${PREFIXO}Alfa` }), "empresa alfa") as { id: string }).id;
  const beta = (exigir(await emp.criarEmpresaAction(db, dono, { name: `${PREFIXO}Beta` }), "empresa beta") as { id: string }).id;
  const loja = (exigir(await cat.criarEstabelecimentoAction(db, dono, { name: `${PREFIXO}Alfa Loja`, company_id: alfa, area_m2: 80, employees_count: 2 } as never), "loja") as { id: string }).id;

  const seisDiasAtras = new Date(`${somaDias(hojeStr, -6)}T15:00:00Z`);
  const conta = async (nome: string, company_id: string, saldo: number) => {
    const id = (exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}${nome}`, bank: "Banco Fx", pix_all_establishments: true, company_id } as never), "conta") as { id: string }).id;
    exigir(await cx.saldoInicialCaixaAction(db, dono, { bank_account_id: id, amount: saldo, occurred_at: seisDiasAtras }), `saldo inicial de ${nome}`);
    return id;
  };
  const a1 = await conta("Alfa Banco 1", alfa, 5000);
  const a2 = await conta("Alfa Banco 2", alfa, 2000);
  const b1 = await conta("Beta Banco", beta, 3000);
  // Garante a data do saldo inicial (o que a action nao respeitar, o cenario corrige): o saldo de ontem depende dele.
  await prisma.cashMovement.updateMany({ where: { tenant_id, bank_account_id: { in: [a1, a2, b1] }, origin: "implantacao" }, data: { occurred_at: seisDiasAtras } });

  let seq = 0;
  const transferir = async (de: string, para: string, amount: number, notes: string) =>
    exigir(
      await cx.transferirCaixaAction(db, dono, { operation_key: `cenario-fx-${Date.now()}-${(seq += 1)}`, from: { bank_account_id: de }, to: { bank_account_id: para }, amount, notes } as never),
      `transferencia de ${amount}`,
    );
  // Entrada externa de hoje (R$ 120,00, uma implantacao na data de agora) e saida externa de hoje (R$ 250,00, conta paga).
  // Transferir entre empresas nao existe: o que sai do recorte da Alfa sai como conta paga, o que entra, como implantacao.
  await prisma.cashMovement.create({
    data: { tenant_id, bank_account_id: a1, direction: "entrada", amount: 120, origin: "implantacao", occurred_at: new Date(), notes: "Fx entrada de hoje" },
  });
  exigir(
    await desp.criarContaAvulsaAction(db, dono, {
      emporio_other_name: "Fornecedor de teste",
      cost_center_id: aClassificar,
      establishment_id: loja,
      description: "Fx Conta Paga",
      amount: 250,
      due_date: diaUtc(hojeStr),
      status: "paid",
      paid_at: new Date(),
      from: { bank_account_id: a1 },
    } as never),
    "conta paga hoje",
  );
  await transferir(a1, a2, 300, "Fx interna ida");
  await transferir(a2, a1, 50, "Fx interna volta");

  for (const [descricao, valor, dias] of [
    ["Fx Conta A", 800, 3],
    ["Fx Conta B", 9000, 10],
  ] as const) {
    exigir(
      await desp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste",
        cost_center_id: aClassificar,
        establishment_id: loja,
        description: descricao,
        amount: valor,
        due_date: diaUtc(somaDias(hojeStr, dias)),
        status: "pending",
      }),
      descricao,
    );
  }

  // A despesa fixa manual: 100% da Alfa Loja. A do mes e paga hoje pelo Alfa Banco 1 (a unica com baixa).
  const internet = exigir(
    await desp.criarDespesaFixaAction(db, dono, {
      other_name: "Fornecedor de teste",
      name: `${PREFIXO}Internet`,
      amount: 200,
      due_day: 20,
      split_kind: "percentual",
      splits: [{ establishment_id: loja, value: 100 }],
      cost_center_id: aClassificar,
    }),
    "despesa fixa Internet",
  ) as { id: string };
  const doMes = await prisma.fixedExpenseOccurrence.findFirst({
    where: { tenant_id, template_id: internet.id },
    orderBy: { period: "asc" },
    select: { financial_entry_id: true },
  });
  if (!doMes) throw new Error("A despesa fixa nao gerou ocorrencia.");
  exigir(
    await desp.pagarDespesasAction(db, dono, { operation_key: `cenario-fx-pagar-${Date.now()}`, entry_ids: [doMes.financial_entry_id], from: { bank_account_id: a1 } } as never),
    "pagamento da Internet do mes",
  );
  // O pagamento nasce com a data de agora, que e hoje: nada a corrigir.

  console.log("Conta do seed:", tenant_id, "(hoje:", hojeStr + ")");
  console.log("Alfa:", alfa, "Beta:", beta, "Loja:", loja, "Contas:", a1, a2, b1, "Internet:", internet.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
