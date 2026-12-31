import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario da conciliacao bancaria do Meu Emporio (Documento Mestre, Entrega 5, Task 5b) para o
 * roteiro `scripts/navegador/emporio-conciliacao.py`. Nao e suite.
 *
 * Na conta do seed, com o prefixo "Conc ", uma empresa ("Conc Empresa") e duas contas:
 *
 *   "Conc Banco" (a do OFX `scripts/fixtures/ofx/bradesco-sgml.ofx`, ACCTID 0000999-9). Movimentos sem carimbo, por Prisma:
 *     +1.500,00 em 03/11 (casa com a TED, forte)        -320,50 em 05/11 (1 dia depois, forte)
 *     +89,90 em 05/11 (forte)                           -1.200,00 em 08/11 e em 09/11 (dois iguais: NAO e forte)
 *     +2.310,75 em 10/11 (forte)                        -75,01 em 12/11 (centavo a mais que a linha de -75,00: NUNCA sugerido)
 *     +430,00 em 15/11 (forte)
 *     +980,00 em 19/11 e -210,00 em 18/11 (casam com as linhas novas do arquivo de continuacao)
 *   E um par que so a tela de Casadas enxerga: a linha do banco de +80,00 (20/10, FITID PREMANUAL01) casada com um
 *   movimento de +80,00 que tem carimbo MANUAL (desfazer nao pode tirar). Esse estado nao nasce pela tela (confirmar recusa
 *   movimento ja carimbado), por isso e montado aqui, como a m159 faz.
 *   O saldo do sistema em 15/11 e R$ 1.615,14 (o OFX diz R$ 3.820,25).
 *
 *   "Conc Lote": quatro entradas sem carimbo (10, 20, 30 e 40 reais) em 10/11, para o carimbo em lote do extrato.
 *
 *   "Conc Antiga", de uma segunda empresa ("Conc Fechada") com outubro de 2026 FECHADO no financeiro: recebe o OFX
 *   `mes-fechado.ofx`, com saldo em 15/10, que entra sem gravar o saldo (Q683). Empresa a parte para o fechamento nao
 *   travar as outras duas contas.
 *
 * Apaga antes o que rodadas anteriores criaram. Idempotente. `--limpar` so apaga. So banco local:
 * `exigirBancoLocal()` barra o resto. Rode `npm run navegador -- --limpar` e este cenario com `--limpar` ao fim:
 * com mais de uma empresa, outros roteiros mudam de tela.
 */
exigirBancoLocal();

const PREFIXO = "Conc ";

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

const meioDia = (dia: string) => new Date(`${dia}T12:00:00Z`);

async function limpar(tenant_id: string) {
  const empresas = (await prisma.emporioCompany.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((e) => e.id);
  const contas = (await prisma.bankAccount.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } })).map((c) => c.id);
  const movimentos = (await prisma.cashMovement.findMany({ where: { tenant_id, bank_account_id: { in: contas } }, select: { id: true } })).map((m) => m.id);
  const linhas = (await prisma.emporioBankStatementLine.findMany({ where: { tenant_id, bank_account_id: { in: contas } }, select: { id: true } })).map((l) => l.id);
  const importacoes = (await prisma.emporioBankStatementImport.findMany({ where: { tenant_id, bank_account_id: { in: contas } }, select: { id: true } })).map((i) => i.id);

  await prisma.emporioAuditLog.deleteMany({ where: { tenant_id, target_id: { in: [...contas, ...movimentos, ...linhas, ...importacoes, ...empresas] } } });
  await prisma.emporioBankBalanceCheck.deleteMany({ where: { tenant_id, bank_account_id: { in: contas } } });
  await prisma.emporioBankStatementLine.deleteMany({ where: { tenant_id, bank_account_id: { in: contas } } });
  await prisma.emporioBankStatementImport.deleteMany({ where: { tenant_id, bank_account_id: { in: contas } } });
  await prisma.cashMovement.deleteMany({ where: { tenant_id, bank_account_id: { in: contas } } });
  await prisma.bankAccount.deleteMany({ where: { tenant_id, id: { in: contas } } });
  await prisma.emporioPeriodClose.deleteMany({ where: { tenant_id, company_id: { in: empresas } } });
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
  const cx = await import("@/lib/actions/emporio-caixa");
  const db = prismaForTenant(tenant_id);
  const dono = { id: owner.id, role: owner.role };

  const company_id = (exigir(await emp.criarEmpresaAction(db, dono, { name: `${PREFIXO}Empresa` }), "empresa") as { id: string }).id;
  const conta = async (nome: string) =>
    (exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}${nome}`, bank: "Banco Conc", pix_all_establishments: true, company_id } as never), "conta") as { id: string }).id;
  const banco = await conta("Banco");
  const lote = await conta("Lote");

  const mov = async (conta_id: string, direcao: "entrada" | "saida", valor: number, dia: string, extra: Record<string, unknown> = {}) =>
    (
      await prisma.cashMovement.create({
        data: { tenant_id, bank_account_id: conta_id, direction: direcao, amount: valor, origin: "lancamento_direto", occurred_at: meioDia(dia), created_by_user_id: owner.id, ...extra },
      })
    ).id;

  await mov(banco, "entrada", 1500, "2026-11-03");
  await mov(banco, "saida", 320.5, "2026-11-05");
  await mov(banco, "entrada", 89.9, "2026-11-05");
  await mov(banco, "saida", 1200, "2026-11-08");
  await mov(banco, "saida", 1200, "2026-11-09");
  await mov(banco, "entrada", 2310.75, "2026-11-10");
  await mov(banco, "saida", 75.01, "2026-11-12");
  await mov(banco, "entrada", 430, "2026-11-15");
  await mov(banco, "saida", 210, "2026-11-18");
  await mov(banco, "entrada", 980, "2026-11-19");

  // O par de carimbo manual: so por Prisma (a tela nao chega nesse estado).
  const movManual = await mov(banco, "entrada", 80, "2026-10-20", { reconciled_at: new Date(), reconciled_by_user_id: owner.id, reconciled_source: "manual" });
  const importacao = await prisma.emporioBankStatementImport.create({
    data: { tenant_id, bank_account_id: banco, file_name: "cenario-manual.ofx", sha256: `conc-cenario-${Date.now()}`, format: "ofx1", new_lines: 1, repeated_lines: 0, created_by_user_id: owner.id },
  });
  await prisma.emporioBankStatementLine.create({
    data: {
      tenant_id,
      import_id: importacao.id,
      bank_account_id: banco,
      fitid: "PREMANUAL01",
      posted_on: new Date("2026-10-20T00:00:00Z"),
      amount: 80,
      // Sem a palavra carimbo: o passo 8c do roteiro reprova qualquer "carimb" no texto da conciliação (dívida 5.40).
      description: "PIX RECEBIDO CONFERIDO A MAO",
      status: "casada",
      cash_movement_id: movManual,
      matched_by_user_id: owner.id,
      matched_at: new Date(),
    },
  });

  for (const valor of [10, 20, 30, 40]) await mov(lote, "entrada", valor, "2026-11-10");

  const fechada = (exigir(await emp.criarEmpresaAction(db, dono, { name: `${PREFIXO}Fechada` }), "empresa fechada") as { id: string }).id;
  exigir(await cx.criarContaAction(db, dono, { name: `${PREFIXO}Antiga`, bank: "Banco Conc", pix_all_establishments: true, company_id: fechada } as never), "conta antiga");
  const { fecharMesFinanceiroAction } = await import("@/lib/actions/emporio-fechamentos");
  exigir(await fecharMesFinanceiroAction(db, dono, { company_id: fechada, month: "2026-10" }), "fechar outubro");

  console.log("Conta do seed:", tenant_id);
  console.log("Empresa:", company_id, "Banco:", banco, "Lote:", lote);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
