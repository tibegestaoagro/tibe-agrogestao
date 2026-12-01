import { exigirBancoLocal } from "./_banco-local";

/**
 * Apoio de suítes e cenários do Meu Empório (Documento Mestre, Entrega 1): a conta avulsa agora exige
 * `cost_center_id`. Devolve o id de "A classificar" (folha de despesa de sistema) da conta do client,
 * criando a estrutura do Empório se ainda não existir. Não é suíte.
 */
export async function centroDeDespesaDeTeste(db: import("@/lib/prisma").TenantPrismaClient): Promise<string> {
  exigirBancoLocal();
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  return runSerializableTenantTransaction(db, (tx) => idDoCentroDeSistema(tx, "a_classificar"));
}
