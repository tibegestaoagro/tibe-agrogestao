import "./_env-local";
import { prisma } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Leitura do banco LOCAL para o roteiro `scripts/navegador/emporio-cheques.py` (nao e suite, nao escreve): conta os
 * movimentos de dinheiro e as baixas do cenario "Ck " para provar que o cheque nao inventa nem duplica movimento.
 * Imprime uma linha `JSON:{...}` com:
 *   - movimentos: quantos CashMovement a loja e a conta "Ck Banco" tem, e a soma liquida (entrada menos saida);
 *   - baixas: por descricao da conta (ou venda do cliente), quantas baixas ha, quantas sao estorno e a soma liquida.
 */
exigirBancoLocal();

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com.");
  const tenant_id = owner.tenant_id;
  const lojas = (await prisma.establishment.findMany({ where: { tenant_id, name: { startsWith: "Ck " } }, select: { id: true } })).map((l) => l.id);
  const contas = (await prisma.bankAccount.findMany({ where: { tenant_id, name: { startsWith: "Ck " } }, select: { id: true } })).map((c) => c.id);

  const mov = await prisma.cashMovement.findMany({
    where: { tenant_id, OR: [{ establishment_id: { in: lojas } }, { bank_account_id: { in: contas } }] },
    select: { amount: true, direction: true, origin: true, bank_account_id: true },
  });
  const liquido = (l: { amount: unknown; direction: string }[]) => l.reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * Number(m.amount), 0);
  const banco = mov.filter((m) => m.bank_account_id && contas.includes(m.bank_account_id));
  const gaveta = mov.filter((m) => !m.bank_account_id);

  const entradas = await prisma.financialEntry.findMany({
    where: { tenant_id, OR: [{ establishment_id: { in: lojas } }] },
    select: { emporio_manual_description: true, emporio_customer_id: true, payments: { select: { amount: true, reverses_payment_id: true } } },
  });
  const clientes = await prisma.emporioCustomer.findMany({ where: { tenant_id, name: { startsWith: "Ck " } }, select: { id: true, name: true } });
  const nomes = new Map(clientes.map((c) => [c.id, c.name]));
  const baixas: Record<string, { total: number; estornos: number; liquido: number }> = {};
  for (const e of entradas) {
    const ps = e.payments;
    const nome = e.emporio_manual_description ?? (e.emporio_customer_id ? (nomes.get(e.emporio_customer_id) ?? "cliente") : "?");
    baixas[nome] = {
      total: ps.length,
      estornos: ps.filter((p) => p.reverses_payment_id).length,
      liquido: ps.reduce((s, p) => s + Number(p.amount), 0),
    };
  }
  console.log("JSON:" + JSON.stringify({ movimentos: { banco: { n: banco.length, liquido: liquido(banco) }, gaveta: { n: gaveta.length, liquido: liquido(gaveta) } }, baixas }));
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
