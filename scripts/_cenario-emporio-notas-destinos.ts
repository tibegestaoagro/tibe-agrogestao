import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { assinarCte, montarCteXml } from "./_cte-de-teste";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario dos ajustes de 23/12 nas notas (Q542 a Q551) para o roteiro
 * `scripts/navegador/emporio-notas-destinos.py`. Nao e suite.
 *
 * Conta NOVA a cada rodada ("ND Grupo", prefixo nd-): uma empresa, uma loja, o Dono (nd-dono@teste.local), dois centros
 * de despesa, um produto comum e duas notas pendentes:
 *   7001: 11 itens de CFOP 6102 (o caso da Laiza: tudo Uso e consumo de uma vez), sem duplicata
 *   7002: 2 itens, para lancar como Materia-prima (um deles cria o insumo pela nota)
 * Escreve em <tmp>/tibe-nd/ o XML do CT-e (cte.xml) e as chaves que ninguem importou (chaves.json).
 * `--limpar` libera o email e remove o pacote de teste. So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "nd-dono@teste.local";
const PASTA = path.join(tmpdir(), "tibe-nd");

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  // Foco 5: poe o item de um CT-e ja lancado como ele ficava antes dos ajustes de 24/12 ("Uso e consumo", Tributado).
  const legado = process.argv.indexOf("--legado");
  if (legado > 0) {
    const r = await prisma.emporioReceivedInvoiceItem.updateMany({
      where: { invoice_id: process.argv[legado + 1] },
      data: { destination: "despesa", consumption_class: "tributado" },
    });
    console.log("Itens postos como antes:", r.count);
    process.exit(r.count > 0 ? 0 : 1);
  }
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL_DONO } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `nd-old-${stamp}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Email nd liberado e pacote de teste removido.");
    process.exit(0);
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const N: Dado = await import("@/lib/actions/emporio-notas");

  const EMIT = cnpjDeTeste("11223377");
  const TRANSP = cnpjDeTeste("99887777");
  const DEST = cnpjDeTeste("55667777");

  const t = await prisma.tenant.create({
    data: { name: `ND Grupo ${stamp}`, document: `ND${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "ND Dono", email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  await resetLoginRateLimit("emporio-nfe", dono.id);

  await C.criarEstabelecimentoAction(db, ator, { name: "ND Loja", kind: "ponto_venda" });
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "ND Empresa", document: DEST } });

  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: t.id }, _max: { code: true } });
  for (const [idx, name] of ["Centro errado ND", "Centro certo ND"].entries()) {
    await prisma.emporioCostCenter.create({
      data: { tenant_id: t.id, code: (maior._max.code ?? 0) + 1 + idx, name, parent_id: raiz.id, sort_order: 98 + idx, type: "despesa" },
    });
  }

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria ND" } });
  for (const name of ["Óleo hidráulico ND", "Graxa ND"]) {
    const r = await C.criarProdutoEmporioAction(db, ator, { name, category_id: categoria.id, base_unit: "unidade" });
    if (!r.ok) throw new Error(`produto ${name}: ${JSON.stringify(r)}`);
  }

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, TRANSP);
  instalarPkiDoServidor(pki);
  const xmlDaNota = (numero: number, itens: ItemDeTeste[]) =>
    montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio ND Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens,
      assinar: assinarCom(pki.emitente),
    });
  const importar = async (numero: number, itens: ItemDeTeste[]) => {
    const r = await N.importarNotaAction(db, ator, { file_name: `nd-${numero}.xml`, content: xmlDaNota(numero, itens).xml });
    if (!r.ok) throw new Error(`importar ${numero}: ${JSON.stringify(r)}`);
    return r.data.id as string;
  };
  const n1 = await importar(
    7001,
    Array.from({ length: 11 }, (_, i) => ({ codigo: `UC-${i + 1}`, cfop: "6102", descricao: `Peca de uso ND ${i + 1}`, valor: 1000 })),
  );
  const n2 = await importar(7002, [
    { codigo: "MP-1", cfop: "5101", descricao: "Oleo a granel ND", valor: 3000 },
    { codigo: "MP-2", cfop: "5101", descricao: "Embalagem vazia ND", valor: 2000 },
  ]);

  const n3 = await importar(7003, [
    { codigo: "BR-1", cfop: "5949", descricao: "Item pago ND", valor: 10000 },
    { codigo: "BR-2", cfop: "5949", descricao: "Brinde fora do total ND", valor: 3000, indTot: "0" },
  ]);

  const cte = montarCteXml({
    emitente: { cnpj: TRANSP, nome: "Transportadora Ficticia ND Ltda" },
    destinatario: { cnpj: DEST, nome: "ND Empresa" },
    toma: "3",
    numero: 456,
    observacoes: "Frete de teste ND",
    assinar: assinarCte(pki.outraEmpresa),
  });
  mkdirSync(PASTA, { recursive: true });
  writeFileSync(path.join(PASTA, "cte.xml"), cte.xml);
  writeFileSync(
    path.join(PASTA, "chaves.json"),
    JSON.stringify({ nfe: xmlDaNota(7999, [{ codigo: "X", valor: 100 }]).chave, cte: cte.chave }),
  );
  console.log("Conta:", t.id, "Notas:", `7001=${n1}`, `7002=${n2}`, `7003=${n3}`, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
