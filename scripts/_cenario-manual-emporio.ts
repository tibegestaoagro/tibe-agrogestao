import "./_env-local";
import { prisma } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { limparForaDaDemonstracao, CONTA_DA_DEMONSTRACAO } from "./_limpar-conta-do-seed";

/**
 * Prepara, no banco LOCAL, as sessoes do roteiro `scripts/navegador/manual-emporio.py`.
 * Nao e suite, e nao monta a demonstracao: ela vem de
 * `npm run cenario:emporio-demo` (ver o cabecalho do roteiro).
 *
 * Os cenarios da F6b e do caixa com turno deixam a conta do seed no plano
 * "grupo" (5 assentos) e DESATIVAM todo usuario fora deles, inclusive a equipe
 * da demonstracao, cujas sessoes o manual usa. Aqui a equipe da demonstracao
 * volta a ser a ativa: o Dono e as quatro pessoas dela ocupam os 5 assentos, e
 * os demais ficam desativados, como aqueles cenarios fazem.
 *
 * Tambem tira da conta o que OUTROS cenarios deixaram (lojas e clientes que a
 * demonstracao nao tem): os cenarios `_cenario-emporio-*` usam a mesma conta do
 * seed, e as telas do manual cresciam alem da altura das figuras. Ver
 * `_limpar-conta-do-seed.ts`.
 *
 * Idempotente. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const EQUIPE_DA_DEMONSTRACAO = [
  "gerente.demo.emporio@example.com",
  "gestor.demo.emporio@example.com",
  "vendedor.centro.demo.emporio@example.com",
  // A Juliana: o email ficou o de vendedora, mas ela e o Caixa da Rodovia.
  // Aqui so se liga e desliga `active`: a funcao e as lojas sao do cenario.
  "vendedor.rodovia.demo.emporio@example.com",
];

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
  if (!owner) throw new Error("O seed nao tem owner@example.com: rode npm run db:seed.");
  const tenant_id = owner.tenant_id;

  const equipe = await prisma.user.findMany({ where: { tenant_id, email: { in: EQUIPE_DA_DEMONSTRACAO } }, select: { id: true, email: true } });
  const faltam = EQUIPE_DA_DEMONSTRACAO.filter((e) => !equipe.some((u) => u.email === e));
  if (faltam.length > 0) {
    throw new Error(`A demonstracao nao esta montada (faltam ${faltam.join(", ")}): rode npm run cenario:emporio-demo -- --conta ${tenant_id} --confirmar`);
  }

  const limpo = await limparForaDaDemonstracao(tenant_id);
  console.log(`Sujeira de outros cenarios apagada: ${limpo.lojas} lojas, ${limpo.clientes} clientes, ${limpo.contas} contas bancarias (${limpo.linhas} linhas).`);

  // Onda 5a: o Vender oferece o cartao pela forma de pagamento. A figura do pagamento precisa de uma forma ligada (cartao)
  // e outra "Outro" (marketplace), na conta da demonstracao. Idempotente pelo nome.
  const { prismaForTenant } = await import("@/lib/prisma");
  const formas = await import("@/lib/actions/emporio-formas-pagamento");
  const db = prismaForTenant(tenant_id);
  const ator = { id: owner.id, role: owner.role };
  const conta = await prisma.bankAccount.findFirst({ where: { tenant_id, name: CONTA_DA_DEMONSTRACAO } });
  if (!conta) throw new Error(`A conta "${CONTA_DA_DEMONSTRACAO}" da demonstracao nao existe: rode npm run cenario:emporio-demo.`);
  for (const f of [
    { name: "Cielo", kind: "credito" as const, parcelado: true, fees: [{ installments: 1, fee_pct: 3.5 }, { installments: 2, fee_pct: 4.5 }, { installments: 3, fee_pct: 4.5 }] },
    { name: "Mercado Pago", kind: "outro" as const, parcelado: false, fees: [{ installments: 1, fee_pct: 4.5 }] },
  ]) {
    const existe = await prisma.emporioPaymentMethod.findFirst({ where: { tenant_id, name: f.name } });
    if (existe?.enabled && existe.bank_account_id === conta.id) continue;
    const entrada = {
      name: f.name,
      kind: f.kind,
      bank_account_id: conta.id,
      days: 30,
      installments_enabled: f.parcelado,
      all_establishments: true,
      establishment_ids: [],
      enabled: true,
      fees: f.fees,
    };
    // A forma inicial (desligada, sem conta) que a tela de Configuracoes criou: liga em vez de criar outra.
    const r = existe ? await formas.editarFormaAction(db, ator, existe.id, entrada) : await formas.criarFormaAction(db, ator, entrada);
    if (!r.ok) throw new Error(`forma ${f.name}: ${r.message}`);
  }

  const mantidos = [owner.id, ...equipe.map((u) => u.id)];
  await prisma.user.updateMany({ where: { tenant_id, id: { notIn: mantidos } }, data: { active: false } });
  await prisma.user.updateMany({ where: { tenant_id, id: { in: mantidos } }, data: { active: true } });

  console.log("Conta do seed:", tenant_id, "| ativos: o Dono e a equipe da demonstracao");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
