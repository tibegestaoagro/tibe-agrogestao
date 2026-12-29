import type { TenantPrismaClient } from "@/lib/prisma";
import { dinheiro } from "@/lib/emporio/historico";
import { papelDoEmporio, pode } from "@/lib/emporio/papel";
import { notify } from "@/lib/notify";

/**
 * Q630: quem lança conta a pagar sem passar em `dinheiro` faz o Financeiro ser avisado.
 * Chamar depois da transação, uma vez por lançamento. Nunca lança: a conta já está gravada.
 */
export async function avisarFinanceiroDeContaLancada(
  db: TenantPrismaClient,
  ator: { id: string },
  conta: { descricao: string; total: number; parcelas: number },
  enviar: typeof notify = notify,
): Promise<void> {
  try {
    if (pode(await papelDoEmporio(db, ator), "dinheiro")) return;
    const autor = await db.user.findFirst({ where: { id: ator.id }, select: { name: true } });
    const financeiros = await db.user.findMany({
      where: { active: true, emporio_role: "financeiro" },
      select: { id: true, tenant_id: true, phone: true, email: true },
    });
    const emParcelas = conta.parcelas > 1 ? ` em ${conta.parcelas} parcelas` : "";
    const frase = `${autor?.name ?? "Um usuário"} lançou ${dinheiro(conta.total)} a pagar: ${conta.descricao}${emParcelas}`;
    const base = (process.env.NEXTAUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    for (const u of financeiros) {
      // Um try por destinatário: a falha de um envio não cala os seguintes.
      try {
        await enviar(
          { tenant_id: u.tenant_id, user_id: u.id, phone: u.phone, email: u.email },
          {
            pushTitle: "Conta a pagar lançada",
            pushBody: frase,
            pushUrl: "/emporio/financeiro/pagar",
            whatsappText: `${frase}. ${base}/emporio/financeiro/pagar`,
          },
          "digest",
        );
      } catch (err) {
        console.warn("[emporio] não foi possível avisar um Financeiro da conta lançada", err);
      }
    }
  } catch (err) {
    console.warn("[emporio] não foi possível avisar o Financeiro da conta lançada", err);
  }
}
