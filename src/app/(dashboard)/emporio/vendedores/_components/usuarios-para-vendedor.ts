import type { TenantPrismaClient } from "@/lib/prisma";

/** Os usuários que podem ser ligados a um vendedor: os ativos da equipe do Empório e o Dono. A trava de um vendedor por usuário é do servidor. */
export async function usuariosParaVendedor(db: TenantPrismaClient): Promise<{ id: string; name: string }[]> {
  return db.user.findMany({
    where: { active: true, OR: [{ emporio_role: { not: null } }, { role: "OWNER" }] },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}
