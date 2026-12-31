import type { PrismaClient } from "@/generated/prisma/client";

/**
 * As empresas que os cenarios de navegador criam NA CONTA DO SEED. Se uma fica ativa (roteiro que morreu no meio),
 * a conta passa a ter duas empresas e o cenario seguinte recusa criar loja ("Escolha a empresa."). Cada cenario da
 * conta do seed chama isto no comeco. So por nome exato: empresa que nao esta na lista nao e tocada.
 */
const NOMES = ["Pro Empresa", "Fx Alfa", "Fx Beta", "Tes Alfa", "Tes Beta", "Conc Empresa", "Conc Fechada"];

/** Arquiva as empresas de cenario e as lojas e contas delas. Nao apaga: o `--limpar` do dono segue apagando. */
export async function arquivarEmpresasDeCenario(prisma: PrismaClient, tenant_id: string): Promise<void> {
  const ids = (await prisma.emporioCompany.findMany({ where: { tenant_id, name: { in: NOMES } }, select: { id: true } })).map((e) => e.id);
  if (ids.length === 0) return;
  const onde = { tenant_id, company_id: { in: ids }, archived_at: null };
  const agora = { archived_at: new Date() };
  await prisma.establishment.updateMany({ where: onde, data: agora });
  await prisma.bankAccount.updateMany({ where: onde, data: agora });
  await prisma.emporioCompany.updateMany({ where: { tenant_id, id: { in: ids }, archived_at: null }, data: agora });
}
