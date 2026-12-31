import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-fechamento.py` (Entrega 6a do Meu Emporio:
 * fechamento financeiro do mes por empresa). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada ("FE Conta"), dono fe-dono@teste.local e financeiro fe-fin@teste.local
 * (com as quatro permissoes de fechar e reabrir, o padrao), com UMA empresa e NENHUM fechamento:
 *
 *   empresa "FE Empresa", loja "FE Loja" (turno aberto) e conta "FE Banco" (PIX padrao da loja)
 *   a FE Banco recebe R$ 1.000,00 de entrada no dia 10 do MES PASSADO, sem conferir: a previa do fechamento mostra o
 *   saldo e a pendencia "movimento sem conciliar"
 *   a gerencia da FE Loja recebe R$ 300,00 no dia 12 do mes passado: a previa mostra "Com a gerência: FE Loja" (Q587)
 *   o cliente "FE Maria" com um fiado de R$ 200,00, vendido no dia 5 do mes passado e vencido no dia 5 deste mes
 *   o cliente "FE Joao" com um fiado de R$ 100,00, vendido no dia 6 do mes passado (a venda que o roteiro tenta
 *   cancelar com o resultado do mes passado fechado, Entrega 6b)
 *
 * O "mes passado" vem do relogio (dia de hoje em Brasilia), porque so se fecha mes que ja terminou.
 *
 * Tambem cria dois Gestores SEM loja (fe-gestor e fe-gestor2): o roteiro cria as lojas extras e os liga pela API so no
 * fim (C39), para elas nao mudarem o que os passos anteriores veem. Com `--nomes-do-manual` eles nao existem.
 *
 * So banco local: `exigirBancoLocal()` barra o resto, e nada aqui toca a conta Da Mata. `--limpar` so libera os emails.
 * Com `--nomes-do-manual` os nomes saem como numa conta de verdade.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "fe-dono@teste.local";
const EMAIL_FIN = "fe-fin@teste.local";
const EMAILS_GESTORES = ["fe-gestor@teste.local", "fe-gestor2@teste.local"];
const N = process.argv.includes("--nomes-do-manual")
  ? { empresa: "Sementes Matriz", loja: "Loja Matriz", banco: "Banco Matriz", maria: "Maria Souza", joao: "João Lima", produto: "Ração", dono: "Paulo Mendes", fin: "Carla Nunes" }
  : { empresa: "FE Empresa", loja: "FE Loja", banco: "FE Banco", maria: "FE Maria", joao: "FE Joao", produto: "FE Racao", dono: "FE Dono", fin: "FE Financeiro" };
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const [anoHoje, mesHoje] = hojeStr.split("-").map(Number);
const mesPassado = mesHoje === 1 ? `${anoHoje - 1}-12` : `${anoHoje}-${String(mesHoje - 1).padStart(2, "0")}`;
const diaDoMesPassado = (d: number) => `${mesPassado}-${String(d).padStart(2, "0")}`;

function exigir<T>(r: { ok: true; data: T } | { ok: false; message: string }, o_que: string): T {
  if (!r.ok) throw new Error(`${o_que}: ${r.message}`);
  return r.data;
}

async function main() {
  for (const email of [EMAIL_DONO, EMAIL_FIN, ...EMAILS_GESTORES]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `fe-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails fe-dono, fe-fin e os dos Gestores liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }

  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `FE Conta ${stamp}`, document: `FE${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: N.dono, email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  await prisma.user.create({
    data: { tenant_id: t.id, name: N.fin, email: EMAIL_FIN, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "financeiro", emporio_only: true },
  });
  if (!process.argv.includes("--nomes-do-manual")) {
    for (const [i, email] of EMAILS_GESTORES.entries()) {
      await prisma.user.create({
        data: { tenant_id: t.id, name: `FE Gestor ${i + 1}`, email, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "gestor" },
      });
    }
  }
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });
  const ator = { id: dono.id, role: dono.role };

  const cat = await import("@/lib/actions/emporio-catalogo");
  const est = await import("@/lib/actions/emporio-estoque");
  const cx = await import("@/lib/actions/emporio-caixa");
  const vendas = await import("@/lib/actions/emporio-vendas");

  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const empresa = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: N.empresa } });
  const loja = (exigir(await cat.criarEstabelecimentoAction(db, ator, { name: N.loja, company_id: empresa.id } as never), "loja") as { id: string }).id;
  const banco = (
    exigir(await cx.criarContaAction(db, ator, { name: N.banco, bank: "Banco FE", pix_all_establishments: true, company_id: empresa.id } as never), "conta") as { id: string }
  ).id;
  exigir(await cx.definirContaPixAction(db, ator, loja, { bank_account_id: banco }), "conta PIX padrao da loja");
  await prisma.cashMovement.create({
    data: { tenant_id: t.id, bank_account_id: banco, direction: "entrada", amount: 1000, origin: "implantacao", occurred_at: new Date(`${diaDoMesPassado(10)}T15:00:00Z`) },
  });
  // Q587: a gerencia da loja recebe R$ 300,00 no dia 12 do mes passado, para a previa mostrar o cartao dela.
  await prisma.cashMovement.create({
    data: { tenant_id: t.id, manager_establishment_id: loja, direction: "entrada", amount: 300, origin: "implantacao", occurred_at: new Date(`${diaDoMesPassado(12)}T15:00:00Z`) },
  });

  const categoria =await prisma.productCategory.create({ data: { tenant_id: t.id, name: "FE Categoria" } });
  const racao = (exigir(await cat.criarProdutoEmporioAction(db, ator, { name: N.produto, category_id: categoria.id, base_unit: "quilograma" } as never), "produto") as { id: string }).id;
  const quilo = (exigir(await cat.criarApresentacaoAction(db, ator, racao, { name: "Quilo", base_qty: 1, is_sealed_package: false } as never), "quilo") as { id: string }).id;
  exigir(await cat.definirPrecoAction(db, ator, { establishment_id: loja, presentation_id: quilo, price: 10 }), "preco");
  exigir(await est.implantarEstoqueAction(db, ator, { establishment_id: loja, emporio_product_id: racao, sealed: [], loose_qty: 100000, unit_cost: 4 } as never), "estoque");
  const turno = await abrirTurnoDeTeste(db, ator, loja);

  const maria = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: N.maria, person_kind: "pf", phone: "34990000601" } as never });
  exigir(
    await vendas.venderAction(db, ator, {
      operation_key: `cenario-fe-maria-${stamp}`,
      establishment_id: loja,
      cash_register_id: turno.cash_register_id,
      customer_id: maria.id,
      sold_at: new Date(`${diaDoMesPassado(5)}T15:00:00Z`),
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 20 }],
      payments: [{ amount: 200, kind: "fiado", due_date: new Date(`${hojeStr.slice(0, 7)}-05T12:00:00.000Z`) }],
    } as never),
    "venda no fiado",
  );

  // A venda que o roteiro tenta cancelar depois de fechar o resultado do mes passado (Entrega 6b): um fiado sem recebimento
  // nenhum, para a unica razao de recusa ser o mes fechado.
  const joao = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: N.joao, person_kind: "pf", phone: "34990000602" } as never });
  exigir(
    await vendas.venderAction(db, ator, {
      operation_key: `cenario-fe-joao-${stamp}`,
      establishment_id: loja,
      cash_register_id: turno.cash_register_id,
      customer_id: joao.id,
      sold_at: new Date(`${diaDoMesPassado(6)}T15:00:00Z`),
      items: [{ emporio_product_id: racao, presentation_id: quilo, quantity: 10 }],
      payments: [{ amount: 100, kind: "fiado", due_date: new Date(`${hojeStr.slice(0, 7)}-06T12:00:00.000Z`) }],
    } as never),
    "venda no fiado do Joao",
  );

  console.log("Conta:", t.id, "Empresa:", empresa.id, "Loja:", loja, "Mes passado:", mesPassado, "(hoje:", hojeStr + ")");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
