import type { TenantPrismaClient } from "@/lib/prisma";
import type { Ator } from "@/lib/actions/emporio-catalogo";
import { listarEmpresasAction } from "@/lib/actions/emporio-empresas";

/** As lojas da empresa escolhida (`null` quando nenhuma: o recorte "todas"), para o `lojas` das listas. */
export async function lojasDaEmpresaDaUrl(db: TenantPrismaClient, empresa: string): Promise<Set<string> | null> {
  if (!empresa) return null;
  const lojas = await db.establishment.findMany({ where: { company_id: empresa }, select: { id: true } });
  return new Set(lojas.map((l) => l.id));
}

/**
 * As empresas ativas da conta e a que a URL escolheu (`?empresa=`). Uma empresa que a conta não tem, ou uma
 * pessoa sem acesso à lista, vira "" (todas): quem chama manda `company_id` só quando há valor.
 */
export async function lerEmpresaDaUrl(
  db: TenantPrismaClient,
  ator: Ator,
  daUrl: string | string[] | undefined,
): Promise<{ empresas: { id: string; name: string }[]; empresa: string }> {
  const res = await listarEmpresasAction(db, ator);
  const empresas = res.ok ? res.data.map((e) => ({ id: e.id, name: e.name })) : [];
  const pedida = Array.isArray(daUrl) ? daUrl[0] : daUrl;
  return { empresas, empresa: empresas.some((e) => e.id === pedida) ? (pedida as string) : "" };
}
