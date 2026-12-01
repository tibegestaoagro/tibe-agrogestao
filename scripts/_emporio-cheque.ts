/**
 * Fixture de cheque para as suítes do Empório (Entrega 3, C22 a C24, Q413): o cheque só é depositado, repassado
 * ou reapresentado quando os obrigatórios estão todos preenchidos. Quem monta um cheque pela venda (que grava
 * incompleto) completa os dados do emitente por aqui, direto no banco, sem afrouxar a regra.
 */

/** CPF e CNPJ válidos (dígito verificador conferido), só dígitos. */
export const CPF_DE_TESTE = "52998224725";
export const CNPJ_DE_TESTE = "11222333000181";

/** Os campos do emitente que a venda não grava. */
export const DADOS_DO_EMITENTE = { agency: "0001", account: "12345-6", holder_document: CPF_DE_TESTE } as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PrismaCru = any;

/** Completa agência, conta e CPF do emitente de um cheque que ainda não os tem. Devolve o cheque. */
export async function completarEmitenteDeTeste(prisma: PrismaCru, chequeId: string): Promise<unknown> {
  const c = await prisma.emporioCheck.findUnique({ where: { id: chequeId } });
  if (!c) throw new Error(`cheque ${chequeId} não existe`);
  return prisma.emporioCheck.update({
    where: { id: chequeId },
    data: {
      agency: c.agency ?? DADOS_DO_EMITENTE.agency,
      account: c.account ?? DADOS_DO_EMITENTE.account,
      holder_document: c.holder_document ?? DADOS_DO_EMITENTE.holder_document,
    },
  });
}

/** Completa o emitente de todos os cheques de um tenant que ainda não os têm. */
export async function completarEmitentesDoTenant(prisma: PrismaCru, tenantId: string): Promise<void> {
  const lista = await prisma.emporioCheck.findMany({ where: { tenant_id: tenantId }, select: { id: true } });
  for (const c of lista) await completarEmitenteDeTeste(prisma, c.id);
}
