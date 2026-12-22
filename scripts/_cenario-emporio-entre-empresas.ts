import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario da tela "Entre empresas" do Meu Emporio (Entrega 4c-1, Task 5b) para o roteiro
 * `scripts/navegador/emporio-entre-empresas.py`. Nao e suite.
 *
 * Cria DUAS contas (tenants) novas a cada rodada, para o roteiro nunca depender de estado antigo:
 *
 *   "EE Grupo" (dono ee-grupo@teste.local): duas empresas, cada uma com UMA loja so (e e por isso que a tarifa nao
 *     pergunta a loja) e uma conta bancaria:
 *       "EE Origem"  com a loja "EE Loja Origem"  e a conta "EE Banco Origem"  (saldo R$ 50.000,00)
 *       "EE Destino" com a loja "EE Loja Destino" e a conta "EE Banco Destino" (saldo R$ 200,00)
 *   "EE Solo" (dono ee-solo@teste.local): uma empresa so ("EE Unica"), com uma conta. O link Entre empresas nao aparece.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o que sobrou de rodadas anteriores tem o email trocado
 * (`ee-old-...`), e os emails fixos passam para a conta nova. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const PARA_O_MANUAL = process.argv.includes("--nomes-do-manual");
// Com a marca, os nomes saem como numa conta de verdade (as figuras do manual); sem ela, ficam com o prefixo EE do roteiro.
const N = PARA_O_MANUAL
  ? { origem: "Sementes Matriz", lojaOrigem: "Loja Matriz", bancoOrigem: "Banco Matriz", destino: "Insumos Filial", lojaDestino: "Loja Filial", bancoDestino: "Banco Filial" }
  : { origem: "EE Origem", lojaOrigem: "EE Loja Origem", bancoOrigem: "EE Banco Origem", destino: "EE Destino", lojaDestino: "EE Loja Destino", bancoDestino: "EE Banco Destino" };
const SEMENTE = { tenant: "EE Grupo", solo: "EE Solo" } as const;
const EMAILS = { grupo: "ee-grupo@teste.local", solo: "ee-solo@teste.local" } as const;

async function aposentarAnteriores() {
  for (const email of Object.values(EMAILS)) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) await prisma.user.update({ where: { id: u.id }, data: { email: `ee-old-${stamp}-${u.id.slice(-6)}@teste.local` } });
  }
}

async function main() {
  await aposentarAnteriores();
  if (process.argv.includes("--limpar")) {
    console.log("Emails ee-grupo e ee-solo liberados (as contas antigas ficam no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");

  const mkTenant = async (nome: string, email: string) => {
    const t = await prisma.tenant.create({
      data: { name: `${nome} ${stamp}`, document: `EE${nome.slice(3, 4)}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
    });
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    await prisma.user.create({ data: { tenant_id: t.id, name: `${nome} Dono`, email, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
    const db = prismaForTenant(t.id);
    await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
    await prisma.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });
    return t;
  };

  // A estrutura do Emporio ja criou a primeira empresa (com o nome da conta): a primeira chamada de cada conta a RENOMEIA,
  // para a conta do solo ficar com UMA empresa so e a do grupo com DUAS.
  const empresaComConta = async (tenant_id: string, empresa: string, loja: string, conta: string, saldo: number, renomear = false) => {
    const padrao = renomear ? await prisma.emporioCompany.findFirst({ where: { tenant_id }, orderBy: { created_at: "asc" } }) : null;
    const e = padrao
      ? await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: empresa } })
      : await prisma.emporioCompany.create({ data: { tenant_id, name: empresa } });
    await prisma.establishment.create({ data: { tenant_id, name: loja, company_id: e.id } });
    const c = await prisma.bankAccount.create({ data: { tenant_id, name: conta, company_id: e.id } });
    if (saldo > 0) {
      await prisma.cashMovement.create({
        data: { tenant_id, bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: new Date() },
      });
    }
    return { empresa: e.id, conta: c.id };
  };

  const grupo = await mkTenant(SEMENTE.tenant, EMAILS.grupo);
  const origem = await empresaComConta(grupo.id, N.origem, N.lojaOrigem, N.bancoOrigem, 50000, true);
  const destino = await empresaComConta(grupo.id, N.destino, N.lojaDestino, N.bancoDestino, 200);
  // Controles do Review Focus 3: uma conta a pagar e uma a receber COMUNS na loja da Origem. Sem elas, "o titulo entre
  // empresas nao aparece em A pagar nem em A receber" passaria com a tela vazia, e a exclusao desligada nao reprovaria.
  const donoGrupo = await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.grupo } });
  const lojaOrigem = await prisma.establishment.findFirstOrThrow({ where: { tenant_id: grupo.id, name: N.lojaOrigem } });
  // As raizes "Despesas" e "Receitas" ja tem filhos de sistema; a folha de controle nasce aqui, abaixo de cada raiz.
  const folha = async (type: "despesa" | "receita") => {
    const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: grupo.id, type, parent_id: null } });
    const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: grupo.id }, _max: { code: true } });
    return prisma.emporioCostCenter.create({
      data: { tenant_id: grupo.id, code: (maior._max.code ?? 0) + 1, name: `EE Controle ${type}`, parent_id: raiz.id, sort_order: 99, type },
    });
  };
  const dbGrupo = prismaForTenant(grupo.id);
  const ator = { id: donoGrupo.id, role: donoGrupo.role };
  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { criarContaAReceberAction } = await import("@/lib/actions/emporio-receber");
  const venc = new Date(Date.now() + 15 * DIA);
  const pagar = await criarContaAvulsaAction(dbGrupo, ator, {
    establishment_id: lojaOrigem.id,
    description: "Controle EE aluguel",
    amount: 123.45,
    due_date: new Date(`${venc.toISOString().slice(0, 10)}T00:00:00Z`),
    status: "pending",
    emporio_other_name: "Locador EE",
    cost_center_id: (await folha("despesa")).id,
  } as never);
  if (!pagar.ok) throw new Error(`conta a pagar de controle: ${pagar.message}`);
  const receber = await criarContaAReceberAction(dbGrupo, ator, {
    establishment_id: lojaOrigem.id,
    other_name: "Devedor EE",
    cost_center_id: (await folha("receita")).id,
    description: "Controle EE aluguel recebido",
    amount: 234.56,
    issued_on: new Date(),
    parcelas: [{ amount: 234.56, due_date: new Date(`${venc.toISOString().slice(0, 10)}T00:00:00Z`) }],
  } as never);
  if (!receber.ok) throw new Error(`conta a receber de controle: ${receber.message}`);

  // Controle do Financeiro da fazenda: um lancamento comum, sem loja e sem empresa.
  await prisma.financialEntry.create({
    data: {
      tenant_id: grupo.id,
      entry_type: "expense",
      category: "Controle fazenda EE",
      amount: 345.67,
      related_module: "geral",
      due_date: new Date(Date.now() + 20 * DIA),
      status: "pending",
      notes: "Controle fazenda EE",
    },
  });

  const solo = await mkTenant(SEMENTE.solo, EMAILS.solo);
  const unica = await empresaComConta(solo.id, "EE Unica", "EE Loja Unica", "EE Banco Unica", 1000, true);

  console.log("Grupo:", grupo.id, "Origem:", origem, "Destino:", destino);
  console.log("Solo:", solo.id, "Unica:", unica);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
