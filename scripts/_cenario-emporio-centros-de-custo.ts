import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { centroDeDespesaDeTeste } from "./_emporio-centro";
import { setTenantFeatureAction } from "@/lib/actions/platform-features";
import { dadosDoNoDeSistema } from "@/lib/emporio/nos-de-sistema";

/**
 * Monta, no banco LOCAL, o cenario dos centros de custo do Meu Emporio (Documento Mestre, Entrega 1)
 * para o roteiro `scripts/navegador/emporio-centros-de-custo.py`. Nao e suite.
 *
 * Com o prefixo "CC ", debaixo da raiz Despesas:
 *   - "CC Grupo", com os filhos "CC Filho A" (que tem o neto "CC Neto"), "CC Filho B" e "CC Filho C", nessa ordem;
 *   - a conta avulsa "CC Despesa Solta" (R$ 77,00) em "A classificar", para o roteiro reclassificar;
 *   - o usuario cc-vendedor@teste.local (Vendedor), que nao ve o item de menu.
 * O roteiro cria "CC Novo" dentro de "CC Grupo" e a conta "CC Conta Nova" nele.
 *
 * Re-executavel: antes de montar, apaga o que uma rodada anterior criou (lancamentos "CC ", centros "CC " do
 * mais fundo para o mais raso, e o que aponta para eles). So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const PREFIXO = "CC ";
const EMAIL_VENDEDOR = "cc-vendedor@teste.local";
const DIA = 86_400_000;

const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const meioDia = (dia: string, n = 0) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA);

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com: rode npm run db:seed.");
  const tenant_id = owner.tenant_id;

  await prisma.tenant.update({ where: { id: tenant_id }, data: { plan: "grupo" } });
  const ligado = await setTenantFeatureAction({ tenantId: tenant_id, key: "emporio", enabled: true, user_ids: [] });
  if (!ligado.ok) throw new Error(ligado.message);

  await prisma.user.upsert({
    where: { email: EMAIL_VENDEDOR },
    update: { active: true, role: "OPERADOR", tenant_id, emporio_role: "vendedor", emporio_keys: [], emporio_only: false },
    create: {
      email: EMAIL_VENDEDOR,
      name: "Vera Vendedora CC",
      password_hash: "sem-senha", // hash que nenhuma senha produz: a sessao vem do cookie
      active: true,
      role: "OPERADOR",
      tenant_id,
      emporio_role: "vendedor",
      emporio_keys: [],
      emporio_only: false,
    },
  });

  const db = prismaForTenant(tenant_id);
  const dono = { id: owner.id, role: owner.role };
  const centros = await import("@/lib/actions/emporio-centros-de-custo");
  const desp = await import("@/lib/actions/emporio-despesas");

  // --- Devolve os nos de sistema a raiz e ao nome de fabrica ------------------------------------------
  // O roteiro emporio-centros-f1 renomeia e move nos de sistema para dentro de grupos "CC ". Se ele for
  // interrompido, a limpeza abaixo apagaria o grupo com o no dentro e abortaria. Por isso, antes dela, todo no
  // com system_key volta ao nome original do mapa e a raiz do seu tipo (so se estiver fora do lugar).
  const raizes = await prisma.emporioCostCenter.findMany({ where: { tenant_id, parent_id: null, system_key: null }, select: { id: true, type: true } });
  const nosDeSistema = await prisma.emporioCostCenter.findMany({ where: { tenant_id, system_key: { not: null } }, select: { id: true, name: true, parent_id: true, system_key: true, type: true } });
  for (const no of nosDeSistema) {
    const dados = dadosDoNoDeSistema(no.system_key);
    const raizDoTipo = raizes.find((r) => r.type === no.type);
    if (!dados || !raizDoTipo) continue;
    const data: { name?: string; parent_id?: string } = {};
    if (no.name !== dados.nome_original) data.name = dados.nome_original;
    if (no.parent_id !== raizDoTipo.id) data.parent_id = raizDoTipo.id;
    if (Object.keys(data).length > 0) await prisma.emporioCostCenter.update({ where: { id: no.id }, data });
  }

  // --- Limpeza da rodada anterior -----------------------------------------------------------------
  // A despesa fixa "CC Fixa" (padrao do centro "CC Padrao") aponta para o centro com Restrict: sai antes.
  await prisma.fixedExpenseTemplate.deleteMany({ where: { tenant_id, name: { startsWith: PREFIXO } } });
  const antigos = await prisma.emporioCostCenter.findMany({ where: { tenant_id, name: { startsWith: PREFIXO } }, select: { id: true } });
  const idsAntigos = antigos.map((c) => c.id);
  const lancamentos = await prisma.financialEntry.findMany({
    where: { tenant_id, OR: [{ emporio_manual_description: { startsWith: PREFIXO } }, { emporio_cost_center_id: { in: idsAntigos } }] },
    select: { id: true },
  });
  const idsLancamentos = lancamentos.map((l) => l.id);
  if (idsLancamentos.length > 0) {
    await prisma.financialEntry.deleteMany({ where: { tenant_id, id: { in: idsLancamentos } } });
  }
  let restantes = [...idsAntigos];
  for (let volta = 0; restantes.length > 0 && volta < 10; volta += 1) {
    const comFilhos = new Set(
      (await prisma.emporioCostCenter.findMany({ where: { tenant_id, parent_id: { in: restantes } }, select: { parent_id: true } })).map((c) => c.parent_id),
    );
    const folhas = restantes.filter((id) => !comFilhos.has(id));
    if (folhas.length === 0) break;
    await prisma.emporioCostCenterClassification.deleteMany({ where: { tenant_id, cost_center_id: { in: folhas } } });
    await prisma.emporioCostCenter.deleteMany({ where: { tenant_id, id: { in: folhas } } });
    restantes = restantes.filter((id) => !folhas.includes(id));
  }
  if (restantes.length > 0) throw new Error("A limpeza deixou centros CC para tras.");

  // --- Montagem --------------------------------------------------------------------------------------
  const aClassificar = await centroDeDespesaDeTeste(db); // tambem garante a estrutura do Emporio
  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({
    where: { tenant_id, parent_id: null, system_key: null, type: "despesa" },
    select: { id: true },
  });
  const criar = async (name: string, parent_id: string) =>
    (exigir(await centros.criarCentroAction(db, dono, { name: `${PREFIXO}${name}`, parent_id }), name) as { id: string }).id;
  const grupo = await criar("Grupo", raiz.id);
  const filhoA = await criar("Filho A", grupo);
  await criar("Filho B", grupo);
  await criar("Filho C", grupo);
  await criar("Neto", filhoA);
  // Folha que e o padrao de uma despesa fixa ativa: o "Novo centro" dentro dela volta HAS_DEFAULTS no campo.
  const padrao = await criar("Padrao", raiz.id);
  await prisma.fixedExpenseTemplate.create({
    data: { tenant_id, name: `${PREFIXO}Fixa`, category: "Aluguel", amount: 100, due_day: 5, split_kind: "percentual", starts_on: new Date("2026-01-01"), cost_center_id: padrao },
  });

  const loja = await prisma.establishment.findFirstOrThrow({ where: { tenant_id, name: "Loja Centro" }, select: { id: true } });
  exigir(
    await desp.criarContaAvulsaAction(db, dono, {
      emporio_other_name: "Fornecedor de teste",
      cost_center_id: aClassificar,
      establishment_id: loja.id,
      description: `${PREFIXO}Despesa Solta`,
      amount: 77,
      due_date: meioDia(hojeStr, 15),
      status: "pending",
    }),
    "conta solta",
  );

  // --no-renomeado: o estado da Da Mata antes da trava de 21/12/2026, quando o nome de no de sistema ainda se
  // trocava. A API recusa esse renome hoje, entao ele so nasce direto no banco (roteiro emporio-centros-f1).
  if (process.argv.includes("--no-renomeado")) {
    const noAClassificar = nosDeSistema.find((n) => n.system_key === "a_classificar");
    if (!noAClassificar) throw new Error("A conta do seed nao tem o no a_classificar.");
    await prisma.emporioCostCenter.update({ where: { id: noAClassificar.id }, data: { name: "Despesas financeiras F1" } });
    console.log("No a_classificar renomeado direto no banco: Despesas financeiras F1");
  }

  console.log("Conta do seed:", tenant_id);
  console.log("Despesas > CC Grupo > [CC Filho A (CC Neto), CC Filho B, CC Filho C] | conta CC Despesa Solta (77,00) em A classificar");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
