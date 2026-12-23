import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { vincularTodas } from "./_emporio-papel";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario da Onda B2 do Emporio (lancar a nota recebida) para o roteiro
 * `scripts/navegador/emporio-notas-b2.py`. Nao e suite.
 *
 * Cria uma conta NOVA a cada rodada ("NB2 Grupo", prefixo nb2-): uma empresa com DUAS lojas, um Financeiro
 * (nb2-fin@teste.local, quem lanca) e um Dono (nb2-dono@teste.local, quem cancela a compra), dois produtos
 * (um com a embalagem "Caixa com 600"), uma conta bancaria com R$ 50,00, uma folha de despesa e TRES notas
 * pendentes do mesmo fornecedor, importadas pela propria action (XML inventados, assinados por certificado de teste):
 *   5001: mercadoria em caixa (CFOP 5102), combustivel (5656), bonificado (5910), 2 duplicatas (CFOP de saida: e o que a nota real traz)
 *   5002: a mesma mercadoria (mesmo codigo do fornecedor) e outro combustivel, 1 duplicata
 *   5003: so combustivel de R$ 80,00, sem duplicata (para o a vista)
 *   5004: um item de CFOP 5949 com o codigo de barras do "Selo NB2" (sem destino pelo CFOP, produto pelo codigo)
 *   5005: nota pendente de um fornecedor que o cenario arquiva depois de importar
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): os emails da rodada anterior sao trocados.
 * `--limpar` so libera os emails e remove o pacote de teste. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
/** EAN-13 inventado com o digito verificador certo (a nota 5004 traz este codigo). */
const EAN_DO_SELO = "7891000100103";
const EMAIL_FIN = "nb2-fin@teste.local";
const EMAIL_DONO = "nb2-dono@teste.local";

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function liberarEmails() {
  for (const email of [EMAIL_FIN, EMAIL_DONO]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `nb2-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  await liberarEmails();
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Emails nb2 liberados e pacote de teste removido (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    process.exit(0);
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const N: Dado = await import("@/lib/actions/emporio-notas");

  const EMIT = cnpjDeTeste("11223366");
  const OUTRA = cnpjDeTeste("99887766");
  const DEST = cnpjDeTeste("55667766");

  const t = await prisma.tenant.create({
    data: { name: `NB2 Grupo ${stamp}`, document: `NB2${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const fin = await prisma.user.create({
    data: { tenant_id: t.id, name: "NB2 Financeiro", email: EMAIL_FIN, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "financeiro" },
  });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "NB2 Dono", email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  await resetLoginRateLimit("emporio-nfe", dono.id);

  const lojaNorte = (await C.criarEstabelecimentoAction(db, ator, { name: "NB2 Loja Norte", kind: "ponto_venda" })).data;
  const lojaSul = (await C.criarEstabelecimentoAction(db, ator, { name: "NB2 Loja Sul", kind: "ponto_venda" })).data;
  await vincularTodas(prisma as never, t.id, [fin.id], [lojaNorte.id, lojaSul.id]);

  // Uma empresa ativa so, com o CNPJ de teste que as notas usam como destinatario; as duas lojas sao dela.
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "NB2 Empresa", document: DEST } });
  const daEmpresa = await prisma.establishment.count({ where: { tenant_id: t.id, company_id: empresa.id } });
  if (daEmpresa !== 2) throw new Error(`esperava 2 lojas na empresa, ha ${daEmpresa}`);

  // A conta bancaria com R$ 50,00 (a nota 5003 de R$ 80,00 deixa o saldo negativo) e a folha de despesa.
  const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "NB2 Conta", bank: "Banco NB2" } });
  await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: conta.id, direction: "entrada", amount: 50, origin: "implantacao", occurred_at: new Date() } });
  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: t.id }, _max: { code: true } });
  await prisma.emporioCostCenter.create({
    data: { tenant_id: t.id, code: (maior._max.code ?? 0) + 1, name: "Frete de entrega NB2", parent_id: raiz.id, sort_order: 99, type: "despesa" },
  });

  // Dois produtos: o da mercadoria com a embalagem Caixa com 600, e o do brinde.
  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria NB2" } });
  const produto = async (name: string) => {
    const r = await C.criarProdutoEmporioAction(db, ator, { name, category_id: categoria.id, base_unit: "unidade" });
    if (!r.ok) throw new Error(`produto ${name}: ${JSON.stringify(r)}`);
    return r.data.id as string;
  };
  const parafuso = await produto("Parafuso NB2");
  await produto("Brinde NB2");
  const selo = await produto("Selo NB2");
  const embSelo = await C.criarApresentacaoAction(db, ator, selo, { name: "Selo com codigo", base_qty: 1, is_sealed_package: false, barcode: EAN_DO_SELO });
  if (!embSelo.ok) throw new Error(`embalagem do selo: ${JSON.stringify(embSelo)}`);
  const emb = await C.criarApresentacaoAction(db, ator, parafuso, { name: "Caixa com 600", base_qty: 600, is_sealed_package: false });
  if (!emb.ok) throw new Error(`embalagem: ${JSON.stringify(emb)}`);

  // As tres notas, importadas pela action (como o Financeiro faria pelo painel).
  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  instalarPkiDoServidor(pki);
  const importar = async (numero: number, itens: ItemDeTeste[], duplicatas?: { numero: string; vencimento: string; valor: number }[], doOutro = false) => {
    const xml = montarNfeXml({
      emitente: doOutro ? { cnpj: OUTRA, nome: "Fornecedor Arquivado NB2 Ltda", ie: "987654321" } : { cnpj: EMIT, nome: "Fornecedor Ficticio NB2 Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens,
      ...(duplicatas ? { duplicatas } : {}),
      assinar: assinarCom(doOutro ? pki.outraEmpresa : pki.emitente),
    }).xml;
    const r = await N.importarNotaAction(db, ator, { file_name: `nb2-${numero}.xml`, content: xml });
    if (!r.ok) throw new Error(`importar ${numero}: ${JSON.stringify(r)}`);
    return r.data;
  };
  const n1 = await importar(
    5001,
    [
      { codigo: "RC-600", cfop: "5102", descricao: "Parafuso em caixa NB2", unidade: "CX", quantidade: "2.0000", valor_unitario: "50.0000", valor: 10000 },
      { codigo: "CB-1", cfop: "5656", descricao: "Diesel NB2", unidade: "L", quantidade: "10.0000", valor_unitario: "4.0000", valor: 4000 },
      { codigo: "BR-1", cfop: "5910", descricao: "Brinde da campanha NB2", quantidade: "1.0000", valor_unitario: "10.0000", valor: 1000 },
    ],
    [
      { numero: "001", vencimento: "2027-01-10", valor: 7500 },
      { numero: "002", vencimento: "2027-02-10", valor: 7500 },
    ],
  );
  const n2 = await importar(
    5002,
    [
      { codigo: "RC-600", cfop: "1102", descricao: "Parafuso em caixa NB2", unidade: "CX", quantidade: "1.0000", valor_unitario: "50.0000", valor: 5000 },
      { codigo: "CB-2", cfop: "1653", descricao: "Gasolina NB2", quantidade: "5.0000", valor_unitario: "4.0000", valor: 2000 },
    ],
    [{ numero: "001", vencimento: "2027-03-10", valor: 7000 }],
  );
  const n3 = await importar(5003, [{ codigo: "CB-3", cfop: "1653", descricao: "Combustivel avulso NB2", valor: 8000 }]);

  // 5004: um item de CFOP 5949 (sem destino pelo CFOP) cujo codigo de barras e o do "Selo NB2" do catalogo.
  const n4 = await importar(5004, [{ codigo: "SL-1", cfop: "5949", descricao: "Selo avulso NB2", ean: EAN_DO_SELO, valor: 3000 }]);
  // 5005: nota pendente de um fornecedor que o cenario arquiva depois de importar.
  const n5 = await importar(5005, [{ codigo: "AR-1", cfop: "5656", descricao: "Item do arquivado NB2", valor: 2000 }], [{ numero: "001", vencimento: "2027-04-10", valor: 2000 }], true);
  const dono5 = await prisma.emporioReceivedInvoice.findFirstOrThrow({ where: { id: n5.id }, select: { supplier_id: true } });
  await prisma.emporioSupplier.update({ where: { id: dono5.supplier_id }, data: { archived_at: new Date() } });

  console.log("Conta:", t.id, "Empresa:", empresa.id, "Lojas:", lojaNorte.id, lojaSul.id);
  console.log("Notas:", `5001=${n1.id}`, `5002=${n2.id}`, `5003=${n3.id}`, `5004=${n4.id}`, `5005=${n5.id}`);
  await prisma.$disconnect();
  // O limite de login abre uma conexao com o Redis que mantem o processo vivo: o runner espera o fim.
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
