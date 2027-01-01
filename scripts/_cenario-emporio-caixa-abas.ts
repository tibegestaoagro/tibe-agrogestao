import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario do roteiro `scripts/navegador/emporio-caixa-abas.py` (ajustes do financeiro, Onda 6:
 * o Caixa em abas). Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "CA Grupo", sem encostar na conta do seed (duas empresas ativas na conta do
 * seed derrubariam os cenarios antigos em "Escolha a empresa"):
 *   duas empresas: "CA Empresa A" (a padrao, renomeada) e "CA Empresa B";
 *   uma loja da empresa A, "CA Loja", com o Caixa 1 aberto (R$ 300,00 na gaveta) e uma sangria de R$ 40,00 para a
 *   conta "CA Banco", pendente (entrega aguardando confirmacao);
 *   contas: "CA Banco" (A, com 25 movimentos de entrada, para o Movimentos passar de 20 e ter a pagina 2) e "CA Banco B" (B);
 *   ca-dono (Dono), ca-gestor (Gestor da loja), ca-vendedor (Vendedor da loja) e ca-fin (Financeiro, sem loja).
 *
 * `--mais-lojas`: o roteiro chama no meio, para a segunda parte (Q697, Q698). Na mesma conta, cria "CA Loja Dois" (com
 * a confirmacao ligada, o turno ENCERRADO e uma sangria de R$ 25,00 aguardando), "CA Loja Velha" (arquivada), a conta
 * "CA So Dois" (recebe PIX em todas, mas "Lojas desta conta" e so a Dois), um produto com preco nas duas lojas e uma
 * nota de mercadoria pendente. Grava os ids em %TEMP%/tibe-ca/dados.json. `--principal-velha`: poe a arquivada como
 * loja principal. `--contas-de-uma-loja`: marca só para a "CA Loja" toda conta sem loja.
 *
 * `--limpar`: so libera os emails. Tenant nao se apaga (varias tabelas apontam com Restrict). So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAILS = {
  dono: "ca-dono@teste.local",
  gestor: "ca-gestor@teste.local",
  vendedor: "ca-vendedor@teste.local",
  fin: "ca-fin@teste.local",
};
const SENHA_INUTIL = "sem-senha-o-cookie-vem-do-script";

const DADOS = path.join(tmpdir(), "tibe-ca", "dados.json");

function exigir<T>(r: { ok: boolean; data?: T }, oQue: string): T {
  if (!r.ok) throw new Error(`${oQue}: ${JSON.stringify(r)}`);
  return r.data as T;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function maisLojas() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const cat: any = await import("@/lib/actions/emporio-catalogo");
  const caixaActions: any = await import("@/lib/actions/emporio-caixa");
  const turnoActions: any = await import("@/lib/actions/emporio-turno");
  const notas: any = await import("@/lib/actions/emporio-notas");
  const nfe = await import("./_nfe-de-teste");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");

  const dono = await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.dono } });
  const t = dono.tenant_id;
  const db = prismaForTenant(t);
  const ator = { id: dono.id, role: dono.role };
  const loja = await prisma.establishment.findFirstOrThrow({ where: { tenant_id: t, name: "CA Loja" } });
  const empresa = loja.company_id as string;

  const dois = exigir<{ id: string }>(await cat.criarEstabelecimentoAction(db, ator, { name: "CA Loja Dois", company_id: empresa }), "loja dois").id;
  await prisma.establishment.update({ where: { id: dois }, data: { handover_confirmation_required: true } });
  const velha = exigir<{ id: string }>(await cat.criarEstabelecimentoAction(db, ator, { name: "CA Loja Velha", company_id: empresa }), "loja velha").id;
  await prisma.establishment.update({ where: { id: velha }, data: { archived_at: new Date() } });

  const registro = await prisma.cashRegister.findFirstOrThrow({ where: { tenant_id: t, establishment_id: dois, number: 1 } });
  exigir(await caixaActions.saldoInicialCaixaAction(db, ator, { cash_register_id: registro.id, amount: 100 }), "saldo inicial");
  const turno = await abrirTurnoDeTeste(db, ator, dois);
  exigir(await turnoActions.sangriaAction(db, ator, turno.id, { operation_key: `ca-dois-${stamp}`, amount: 25 }), "sangria dois");
  exigir(await turnoActions.encerrarTurnoAction(db, ator, turno.id, { operation_key: `ca-dois-fim-${stamp}`, counted: 75, malote_amount: 0 }), "encerrar dois");

  const so = exigir<{ id: string }>(
    await caixaActions.criarContaAction(db, ator, { name: "CA So Dois", company_id: empresa, receives_pix: true, pix_all_establishments: true, store_ids: [dois] }),
    "conta so dois",
  ).id;

  const categoria =
    (await prisma.productCategory.findFirst({ where: { tenant_id: t, archived_at: null } })) ??
    (await prisma.productCategory.create({ data: { tenant_id: t, name: "CA Categoria" } }));
  const produto = exigir<{ id: string }>(await cat.criarProdutoEmporioAction(db, ator, { name: "CA Produto", category_id: categoria.id, base_unit: "quilograma" }), "produto").id;
  const apresentacao = exigir<{ id: string }>(await cat.criarApresentacaoAction(db, ator, produto, { name: "Quilo", base_qty: 1, is_sealed_package: false }), "apresentacao").id;
  for (const id of [loja.id, dois]) exigir(await cat.definirPrecoAction(db, ator, { establishment_id: id, presentation_id: apresentacao, price: 20 }), "preco");

  const emitente = nfe.cnpjDeTeste("12345678");
  const destino = nfe.cnpjDeTeste("23456789");
  await prisma.emporioCompany.update({ where: { id: empresa }, data: { document: destino } });
  nfe.desinstalarPkiDeTeste();
  const pki = nfe.criarPkiDeTeste(emitente, nfe.cnpjDeTeste("99887781"));
  nfe.instalarPkiDeTeste(pki);
  await resetLoginRateLimit("emporio-nfe", dono.id);
  const xml = nfe.montarNfeXml({
    emitente: { cnpj: emitente, nome: "Fornecedor Ficticio CA Ltda", ie: "123456789" },
    destinatario: { cnpj: destino },
    numero: 9001,
    itens: [{ codigo: "CA-9001", cfop: "5102", descricao: "Item da nota CA", valor: 5000, quantidade: "1.0000" }],
    assinar: nfe.assinarCom(pki.emitente),
  }).xml;
  const nota = exigir<{ id: string }>(await notas.importarNotaAction(db, ator, { file_name: "ca-9001.xml", content: xml }), "nota").id;
  nfe.desinstalarPkiDeTeste();

  const alheia = await prisma.establishment.findFirstOrThrow({ where: { tenant_id: { not: t }, archived_at: null }, select: { id: true, name: true } });
  mkdirSync(path.dirname(DADOS), { recursive: true });
  writeFileSync(DADOS, JSON.stringify({ loja: loja.id, dois, velha, alheia: alheia.id, alheiaNome: alheia.name, soDois: so, nota }));
  console.log("Mais lojas criadas.");
  await prisma.$disconnect();
  process.exit(0);
}

/** A tela recusa escolher loja arquivada: a principal que foi arquivada depois so se monta por escrita direta. */
async function principalVelha() {
  const dono = await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.dono } });
  const velha = await prisma.establishment.findFirstOrThrow({ where: { tenant_id: dono.tenant_id, name: "CA Loja Velha" } });
  await prisma.emporioSettings.update({ where: { tenant_id: dono.tenant_id }, data: { main_establishment_id: velha.id } });
  console.log("A principal agora e a loja arquivada.");
  await prisma.$disconnect();
  process.exit(0);
}

/** Toda conta sem loja marcada passa a ser só da CA Loja: nenhuma loja fica com conta de várias (Q697). */
async function contasDeUmaLoja() {
  const dono = await prisma.user.findUniqueOrThrow({ where: { email: EMAILS.dono } });
  const t = dono.tenant_id;
  const loja = await prisma.establishment.findFirstOrThrow({ where: { tenant_id: t, name: "CA Loja" } });
  const soltas = await prisma.bankAccount.findMany({ where: { tenant_id: t, stores: { none: {} } }, select: { id: true } });
  await prisma.emporioBankAccountStore.createMany({
    data: soltas.map((c) => ({ tenant_id: t, bank_account_id: c.id, establishment_id: loja.id })),
  });
  console.log("Contas de uma loja so:", soltas.length);
  await prisma.$disconnect();
  process.exit(0);
}

async function main() {
  if (process.argv.includes("--contas-de-uma-loja")) return contasDeUmaLoja();
  if (process.argv.includes("--mais-lojas")) return maisLojas();
  if (process.argv.includes("--principal-velha")) return principalVelha();
  for (const email of Object.values(EMAILS)) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) await prisma.user.update({ where: { id: u.id }, data: { email: `ca-old-${stamp}-${u.id.slice(-6)}@teste.local` } });
  }
  if (process.argv.includes("--limpar")) {
    console.log("Emails ca-* liberados (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `CA Grupo ${stamp}`, document: `CA${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "CA Dono", email: EMAILS.dono, password_hash: SENHA_INUTIL, role: "OWNER" } });
  const base = { tenant_id: t.id, password_hash: SENHA_INUTIL, role: "OPERADOR" as const, emporio_keys: [] as string[] };
  const gestor = await prisma.user.create({ data: { ...base, name: "CA Gestor", email: EMAILS.gestor, emporio_role: "gestor", emporio_only: false } });
  const vendedor = await prisma.user.create({ data: { ...base, name: "CA Vendedor", email: EMAILS.vendedor, emporio_role: "vendedor", emporio_only: false } });
  await prisma.user.create({ data: { ...base, name: "CA Financeiro", email: EMAILS.fin, emporio_role: "financeiro", emporio_only: true } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const empresaA = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: "CA Empresa A" } });
  const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "CA Empresa B" } });

  const cat = await import("@/lib/actions/emporio-catalogo");
  const caixaActions = await import("@/lib/actions/emporio-caixa");
  const turnoActions = await import("@/lib/actions/emporio-turno");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const ator = { id: dono.id, role: dono.role };
  const r = await cat.criarEstabelecimentoAction(db, ator, { name: "CA Loja", company_id: empresaA.id } as never);
  if (!r.ok) throw new Error(`loja: ${r.message}`);
  const loja = (r.data as { id: string }).id;
  // D21: a sangria deste cenario espera a confirmacao (a chave nasce desligada, Q695).
  await prisma.establishment.update({ where: { id: loja }, data: { handover_confirmation_required: true } });
  await prisma.userEstablishment.createMany({ data: [gestor, vendedor].map((u) => ({ tenant_id: t.id, user_id: u.id, establishment_id: loja })) });
  const registro = await prisma.cashRegister.findFirstOrThrow({ where: { tenant_id: t.id, establishment_id: loja, number: 1 } });
  const s = await caixaActions.saldoInicialCaixaAction(db, ator, { cash_register_id: registro.id, amount: 300 });
  if (!s.ok) throw new Error(`saldo inicial: ${s.message}`);
  const turno = await abrirTurnoDeTeste(db, ator, loja);
  const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "CA Banco", company_id: empresaA.id, receives_pix: false } });
  const sg = await turnoActions.sangriaAction(db, ator, turno.id, { operation_key: `ca-sangria-${stamp}`, amount: 40, bank_account_id: banco.id });
  if (!sg.ok) throw new Error(`sangria: ${sg.message}`);
  await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "CA Banco B", company_id: empresaB.id, receives_pix: false } });
  for (let i = 1; i <= 25; i++) {
    await prisma.cashMovement.create({
      data: { tenant_id: t.id, bank_account_id: banco.id, direction: "entrada", amount: 10 + i, origin: "implantacao", occurred_at: new Date(Date.now() - DIA - i * 60_000), notes: `CA mov ${i}` },
    });
  }

  console.log("Conta:", t.id, "Loja:", loja);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
