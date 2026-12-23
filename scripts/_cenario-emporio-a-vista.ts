import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeXml } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario do que foi pago a vista (Q554 a Q562) para o roteiro
 * `scripts/navegador/emporio-a-vista.py`. Nao e suite.
 *
 * Conta NOVA a cada rodada ("AV Grupo", prefixo av-): uma empresa, a "AV Loja" com o caixa aberto, a "Conta AV", o Dono
 * (av-dono@teste.local) e, ja lancados:
 *   nota 8001, a vista da Conta AV: um item de mercadoria (R$ 100,00) e um de despesa (R$ 50,00)
 *   compras: R$ 111,00 (a vista da conta), R$ 222,00 (a prazo), R$ 333,00 (a vista da gaveta), R$ 444,00 e R$ 555,00
 *   (a vista da conta)
 * Escreve em <tmp>/tibe-av/ids.json a baixa da compra de R$ 444,00, que nenhuma rota devolve.
 * `--limpar` libera o email e remove o pacote de teste. So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "av-dono@teste.local";
const PASTA = path.join(tmpdir(), "tibe-av");

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const exigirOk = (nome: string, r: Dado) => {
  if (!r.ok) throw new Error(`${nome}: ${JSON.stringify(r)}`);
  return r.data;
};

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL_DONO } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `av-old-${stamp}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Email av liberado e pacote de teste removido.");
    process.exit(0);
  }
  const { garantirEstruturaDoEmporio, idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const N: Dado = await import("@/lib/actions/emporio-notas");
  const K: Dado = await import("@/lib/actions/emporio-compras");

  const EMIT = cnpjDeTeste("22334455");
  const OUTRA = cnpjDeTeste("88776655");
  const DEST = cnpjDeTeste("66778899");

  const t = await prisma.tenant.create({
    data: { name: `AV Grupo ${stamp}`, document: `AV${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "AV Dono", email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  await resetLoginRateLimit("emporio-nfe", dono.id);

  exigirOk("loja", await C.criarEstabelecimentoAction(db, ator, { name: "AV Loja", kind: "ponto_venda" }));
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "AV Empresa", document: DEST } });
  const loja = await prisma.establishment.findFirstOrThrow({ where: { tenant_id: t.id, name: "AV Loja" } });
  const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta AV", bank: "Banco AV" } });
  if (!(await prisma.cashRegister.findFirst({ where: { establishment_id: loja.id, number: 1 } }))) {
    await prisma.cashRegister.create({ data: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
  }
  const caixa1 = await prisma.cashRegister.findFirstOrThrow({ where: { tenant_id: t.id, establishment_id: loja.id, number: 1 } });
  await prisma.cashMovement.create({
    data: { tenant_id: t.id, establishment_id: loja.id, cash_register_id: caixa1.id, direction: "entrada", amount: 1000, origin: "implantacao", occurred_at: new Date(Date.now() - 60_000), created_by_user_id: dono.id },
  });
  await abrirTurnoDeTeste(db, ator, loja.id);

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria AV" } });
  const produto = exigirOk("produto", await C.criarProdutoEmporioAction(db, ator, { name: "Produto AV", category_id: categoria.id, base_unit: "unidade" }));

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  instalarPkiDoServidor(pki);
  const xml = montarNfeXml({
    emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio AV Ltda", ie: "123456789" },
    destinatario: { cnpj: DEST },
    numero: 8001,
    itens: [
      { codigo: "AV-1", cfop: "5102", descricao: "Mercadoria AV", valor: 10000 },
      { codigo: "AV-2", cfop: "5102", descricao: "Material de uso AV", valor: 5000 },
    ],
    assinar: assinarCom(pki.emitente),
  }).xml;
  const nota = exigirOk("importar", await N.importarNotaAction(db, ator, { file_name: "av-8001.xml", content: xml }));
  desinstalarPkiDoServidor();

  const hoje = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);
  const aVista = { kind: "a_vista", paid_from: { bank_account_id: conta.id } };
  const centro = await runSerializableTenantTransaction(db, (tx) => idDoCentroDeSistema(tx as never, "a_classificar" as never));
  exigirOk(
    "lancar",
    await N.lancarNotaAction(db, ator, nota.id, {
      establishment_id: loja.id,
      purchased_at: hoje,
      received: true,
      items: [
        { item_number: 1, destination: "mercadoria", emporio_product_id: produto.id },
        { item_number: 2, destination: "despesa" },
      ],
      payment: aVista,
      cost_center_id: centro,
      confirmar_saldo_negativo: true,
    }),
  );

  const compras: [number, Dado][] = [
    [111, aVista],
    [222, { kind: "a_prazo", due_date: new Date(hoje.getTime() + 30 * DIA) }],
    [333, { kind: "a_vista", paid_from: { establishment_id: loja.id } }],
    [444, aVista],
    [555, aVista],
  ];
  for (const [total, payment] of compras) {
    exigirOk(
      `compra ${total}`,
      await K.criarCompraAction(db, ator, {
        operation_key: `av-${stamp}-${total}`,
        establishment_id: loja.id,
        purchased_at: new Date(hoje.getTime() + 15 * 3_600_000), // ao meio-dia, como a tela de Compras manda
        received: true,
        items: [{ emporio_product_id: produto.id, quantity: 1, item_total: total }],
        payment,
        confirmar_saldo_negativo: true,
      }),
    );
  }
  const baixa = await prisma.financialPayment.findFirstOrThrow({ where: { tenant_id: t.id, amount: 444 }, select: { id: true } });
  mkdirSync(PASTA, { recursive: true });
  writeFileSync(path.join(PASTA, "ids.json"), JSON.stringify({ baixa_444: baixa.id }));
  console.log("Conta:", t.id, "Nota 8001:", nota.id);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
