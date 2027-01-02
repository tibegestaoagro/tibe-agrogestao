import { notFound, redirect } from "next/navigation";
import { perRequestCache } from "@/lib/per-request-cache";
import { prismaForTenant } from "@/lib/prisma";
import { apiError } from "@/lib/api";
import { getSessionUser, type SessionUser } from "@/lib/tenant-context";

/**
 * Liberação por conta de recursos em rollout (Módulo 39, Q4 da spec). Só a
 * Plataforma liga um recurso (`TenantFeature`); o cliente nunca ativa sozinho.
 * Um recurso aparece para um usuário quando:
 *   1. existe `TenantFeature` habilitada para o tenant;
 *   2. a lista de usuários da feature está vazia (conta inteira) OU o usuário
 *      está nela (não vale para `emporio`: ali manda a função, Q119);
 *   3. para `emporio`, o `TenantProfile` `emporio` do tenant está ativo e o
 *      usuário é OWNER ou tem `emporio_role`.
 *
 * `emporio_mudou` é o contrário de uma liberação: ligada, fecha o `emporio` da
 * conta, que passou ao sistema próprio, e mostra o endereço novo. Não desative
 * o perfil nem desligue `emporio` para isso: conta só de Empório ficaria sem
 * perfil ativo e cairia em /onboarding.
 */
export const FEATURE_KEYS = ["emporio", "emporio_mudou"] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const ENDERECO_DO_EMPORIO_NOVO = "https://emporio.tibeassistente.com.br";

export function isFeatureKey(k: string): k is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(k);
}

/** O Empório desta conta já está no sistema próprio, e aqui ficou fechado. */
export const emporioMudou = perRequestCache(async function emporioMudou(tenantId: string): Promise<boolean> {
  const marca = await prismaForTenant(tenantId).tenantFeature.findFirst({
    where: { feature_key: "emporio_mudou", enabled: true },
    select: { id: true },
  });
  return !!marca;
});

/** Memoizado por request; a chave é só de strings. */
export const isFeatureVisibleForUser = perRequestCache(async function isFeatureVisibleForUser(
  tenantId: string,
  userId: string,
  key: FeatureKey,
): Promise<boolean> {
  const db = prismaForTenant(tenantId);
  const feature = await db.tenantFeature.findFirst({
    where: { feature_key: key, enabled: true },
    select: { id: true },
  });
  if (!feature) return false;

  if (key !== "emporio") {
    const restritos = await db.tenantFeatureUser.findMany({
      where: { tenant_feature_id: feature.id },
      select: { user_id: true },
    });
    if (restritos.length > 0 && !restritos.some((r) => r.user_id === userId)) return false;
  }

  if (key === "emporio") {
    if (await emporioMudou(tenantId)) return false;
    const u = await db.user.findFirst({
      where: { id: userId, active: true },
      select: { role: true, emporio_role: true },
    });
    if (!u || (u.role !== "OWNER" && !u.emporio_role)) return false;
    const perfil = await db.tenantProfile.findFirst({
      where: { profile_type: "emporio", active: true },
      select: { id: true },
    });
    if (!perfil) return false;
  }
  return true;
});

/**
 * `{ error }` com 404 quando o recurso não é visível, como se a rota não existisse. Com o Empório
 * mudado é 403 com o endereço novo: a tela que já estava aberta mostra isso ao tentar salvar.
 */
export async function requireFeatureApi(
  user: SessionUser,
  key: FeatureKey,
): Promise<{ error: ReturnType<typeof apiError> } | null> {
  if (await isFeatureVisibleForUser(user.tenant_id, user.id, key)) return null;
  if (key === "emporio" && (await emporioMudou(user.tenant_id))) {
    return {
      error: apiError("EMPORIO_MUDOU", `Nada foi salvo: o Meu Empório mudou de endereço. Use ${ENDERECO_DO_EMPORIO_NOVO}`, 403),
    };
  }
  return { error: apiError("NOT_FOUND", "Recurso não encontrado", 404) };
}

/** Para páginas: 404 do Next quando o recurso não é visível para a sessão. */
export async function requireFeaturePage(key: FeatureKey): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user || !(await isFeatureVisibleForUser(user.tenant_id, user.id, key))) {
    if (user && key === "emporio" && (await emporioMudou(user.tenant_id))) redirect("/emporio-mudou");
    notFound();
  }
  return user;
}
