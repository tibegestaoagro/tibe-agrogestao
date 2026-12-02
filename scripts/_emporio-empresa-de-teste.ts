import { exigirBancoLocal } from "./_banco-local";

/**
 * Apoio de suítes e cenários do Meu Empório (Documento Mestre, Entrega 1b): `company_id` é obrigatório na
 * loja e na conta bancária. Devolve o id da primeira empresa da conta, criando uma quando não existe.
 * Usa o client base (o tenant vem por argumento, são fixtures). Não é suíte.
 */
export async function empresaDeTeste(tenantId: string): Promise<string> {
  exigirBancoLocal();
  const { prisma } = await import("@/lib/prisma");
  const existente = await prisma.emporioCompany.findFirst({ where: { tenant_id: tenantId }, orderBy: { created_at: "asc" }, select: { id: true } });
  if (existente) return existente.id;
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } });
  return (await prisma.emporioCompany.create({ data: { tenant_id: tenantId, name: t.name }, select: { id: true } })).id;
}
