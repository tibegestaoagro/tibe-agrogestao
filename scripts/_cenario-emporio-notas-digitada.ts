import "./_env-local";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { digitoDaChave } from "@/lib/emporio/nfe/chave";
import { exigirBancoLocal } from "./_banco-local";
import { vincularTodas } from "./_emporio-papel";
import {
  assinarCom,
  cnpjDeTeste,
  criarPkiDeTeste,
  desinstalarPkiDoServidor,
  instalarPkiDoServidor,
  montarNfeRemontadaXml,
  montarNfeXml,
} from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario da nota impressa digitada, do XML sem assinatura e da transportadora e anotacao
 * (F2b, Q519) para o roteiro `scripts/navegador/emporio-notas-digitada.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "ND Grupo" (prefixo nd-): uma empresa ativa com CNPJ de teste (a que
 * recebe as notas), uma loja ("ND Loja Norte"), o produto "Parafuso ND", e quatro usuarios: Financeiro (nd-fin), Dono
 * (nd-dono), Gerente geral (nd-ger) e Vendedor da Norte (nd-vend). Nenhuma nota e criada: o roteiro digita e importa
 * tudo pelas telas.
 *
 * Escreve em `<tmp>/tibe-ndig/`: `chaves.json` (chaves de 44 digitos validas, INVENTADAS, e os CNPJ de teste),
 * `unica/remontada-transporte.xml` (XML remontado, sem Signature, com transp e infAdic) e `lote/` com um XML remontado,
 * um assinado e dois de outro CNPJ. Instala a PKI de teste em `.tibe-icp-teste.pem` na raiz do repo (no .gitignore).
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): os emails da rodada anterior sao trocados (`nd-old-...`).
 * `--limpar` so libera os emails e remove o pacote de teste. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const PASTA = path.join(tmpdir(), "tibe-ndig");
const EMAILS = {
  fin: "nd-fin@teste.local",
  dono: "nd-dono@teste.local",
  ger: "nd-ger@teste.local",
  vend: "nd-vend@teste.local",
};

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function liberarEmails() {
  for (const email of Object.values(EMAILS)) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `nd-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
}

/** Chave de 44 digitos com o digito verificador certo: UF 35, AAMM, documento, modelo 55, serie, numero, tpEmis 1 e cNF. */
function chave(aamm: string, documento: string, serie: number, numero: number): string {
  const base43 = `35${aamm}${documento}55${String(serie).padStart(3, "0")}${String(numero).padStart(9, "0")}1${"12345678"}`;
  return `${base43}${digitoDaChave(base43)}`;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  await liberarEmails();
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Emails nd liberados e pacote de teste removido (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    process.exit(0);
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");

  const EMIT = cnpjDeTeste("11223355"); // fornecedor das notas por XML
  const OUTRA = cnpjDeTeste("99887755"); // outro titular de certificado (a PKI pede dois)
  const DEST = cnpjDeTeste("55667755"); // a empresa da conta
  const OUTRO_DEST = cnpjDeTeste("77665533"); // CNPJ que nao e de nenhuma empresa da conta
  const F1 = cnpjDeTeste("22334455"); // fornecedor novo da nota digitada
  const FAZENDA = cnpjDeTeste("44556655"); // o CNPJ da Fazenda que a chave da nota avulsa traz
  const F3 = cnpjDeTeste("33445566"); // quem vendeu na nota avulsa
  const CARRIER = cnpjDeTeste("66778855"); // transportadora

  const t = await prisma.tenant.create({
    data: { name: `ND Grupo ${stamp}`, document: `ND${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const mk = (name: string, email: string, extra: Dado) =>
    prisma.user.create({ data: { tenant_id: t.id, name, email, password_hash: "sem-senha-o-cookie-vem-do-script", ...extra } });
  const fin = await mk("ND Financeiro", EMAILS.fin, { role: "OPERADOR", emporio_role: "financeiro" });
  const dono = await mk("ND Dono", EMAILS.dono, { role: "OWNER" });
  const ger = await mk("ND Gerente", EMAILS.ger, { role: "ADMIN", emporio_role: "gerente_geral" });
  const vend = await mk("ND Vendedor", EMAILS.vend, { role: "OPERADOR", emporio_role: "vendedor" });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };

  // A estrutura do Emporio ja cria a empresa padrao da conta: e ela que recebe o nome e o CNPJ de teste (uma empresa so).
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "ND Empresa", document: DEST } });
  const ativas = await prisma.emporioCompany.count({ where: { tenant_id: t.id, archived_at: null } });
  if (ativas !== 1) throw new Error(`esperava 1 empresa ativa, ha ${ativas}`);
  const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "ND Loja Norte", company_id: empresa.id } });
  await vincularTodas(prisma as never, t.id, [fin.id, vend.id, ger.id], [loja.id]);

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria ND" } });
  const rp = await C.criarProdutoEmporioAction(db, ator, { name: "Parafuso ND", category_id: categoria.id, base_unit: "unidade" });
  if (!rp.ok) throw new Error(`produto: ${JSON.stringify(rp)}`);

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  instalarPkiDoServidor(pki);

  rmSync(PASTA, { recursive: true, force: true });
  mkdirSync(path.join(PASTA, "unica"), { recursive: true });
  mkdirSync(path.join(PASTA, "lote"), { recursive: true });

  const chaves = {
    k1: chave("2612", F1, 1, 8001),
    k2: chave("2612", F1, 1, 8002),
    k3: chave("2612", FAZENDA, 895, 8003),
    k9: chave("2612", F1, 1, 8009),
    k11: chave("2612", F1, 1, 8011),
    f1: F1,
    f3: F3,
    fazenda: FAZENDA,
    transportadora: CARRIER,
    empresa: DEST,
  };
  writeFileSync(path.join(PASTA, "chaves.json"), JSON.stringify(chaves));

  const emitente = { cnpj: EMIT, nome: "Fornecedor Ficticio ND Ltda", ie: "123456789" };
  // Um XML remontado por site de consulta (sem Signature), com a transportadora e a informacao complementar (Q519).
  writeFileSync(
    path.join(PASTA, "unica", "remontada-transporte.xml"),
    montarNfeRemontadaXml({
      emitente,
      destinatario: { cnpj: DEST },
      numero: 8101,
      itens: [{ codigo: "RX-1", cfop: "1102", descricao: "Item remontado ND", valor: 4000 }],
      transportadora: { modFrete: "1", nome: "Transportadora Remontada ND", cnpj: CARRIER },
      infCpl: "Entrega combinada com o motorista ND",
    }).xml,
  );
  // O lote: um remontado, um assinado e dois de outro CNPJ (assinados, para a recusa ser a do CNPJ e nao a da assinatura).
  writeFileSync(
    path.join(PASTA, "lote", "remontada-lote.xml"),
    montarNfeRemontadaXml({ emitente, destinatario: { cnpj: DEST }, numero: 8201, itens: [{ codigo: "RL-1", cfop: "1102", descricao: "Item remontado do lote ND", valor: 5000 }] }).xml,
  );
  writeFileSync(
    path.join(PASTA, "lote", "assinada-lote.xml"),
    montarNfeXml({ emitente, destinatario: { cnpj: DEST }, numero: 8202, itens: [{ codigo: "AL-1", cfop: "1102", descricao: "Item assinado do lote ND", valor: 6000 }], assinar: assinarCom(pki.emitente) }).xml,
  );
  for (const [nome, numero] of [["outro-cnpj-a", 8203], ["outro-cnpj-b", 8204]] as const) {
    writeFileSync(
      path.join(PASTA, "lote", `${nome}.xml`),
      montarNfeXml({ emitente, destinatario: { cnpj: OUTRO_DEST }, numero, itens: [{ codigo: "OC-1", cfop: "1102", descricao: "Item de outro CNPJ ND", valor: 7000 }], assinar: assinarCom(pki.emitente) }).xml,
    );
  }

  console.log("Conta:", t.id, "Empresa:", empresa.id, "CNPJ da empresa:", DEST, "Loja:", loja.id);
  console.log("Arquivos em:", PASTA);
  await prisma.$disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
