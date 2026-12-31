import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { cnpjDeTeste, cpfDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor } from "./_nfe-de-teste";
import { PRESTADOR_DE_TESTE, TOMADOR_DE_TESTE, assinarNfse, chaveNfseDeTeste, montarNfseXml } from "./_nfse-de-teste";

/**
 * Monta, no banco LOCAL, o cenario da nota de servico (Q571 a Q584) para o roteiro
 * `scripts/navegador/emporio-notas-nfse.py`. Nao e suite.
 *
 * Conta NOVA a cada rodada ("NS Grupo", prefixo ns-): duas empresas (a primeira com o CNPJ do tomador inventado; a
 * segunda para o campo de empresa do formulario digitado nao vir preenchido), uma loja, o Dono
 * (ns-dono@teste.local), um centro de despesa e a conta "NS Banco". Escreve em <tmp>/tibe-nfse/ tres XML que o roteiro
 * importa pela tela (nfse.xml, retencao.xml e fora.xml, este assinado fora do pacote) e, em chaves.json, chaves de 50
 * que ninguem importou (prestador novo com CNPJ ou CPF, e o prestador ja cadastrado pela nfse.xml). `--limpar` libera o email e remove o pacote de teste. So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "ns-dono@teste.local";
const PASTA = path.join(tmpdir(), "tibe-nfse");

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL_DONO } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `ns-old-${stamp}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Email ns liberado e pacote de teste removido.");
    process.exit(0);
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");

  const t = await prisma.tenant.create({
    data: { name: `NS Grupo ${stamp}`, document: `NS${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "NS Dono", email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  await resetLoginRateLimit("emporio-nfe", dono.id);

  await C.criarEstabelecimentoAction(db, ator, { name: "NS Loja", kind: "ponto_venda" });
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "NS Empresa", document: TOMADOR_DE_TESTE.cnpj } });
  await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "NS Banco", company_id: empresa.id, receives_pix: false } });
  await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "NS Segunda Empresa", document: cnpjDeTeste("78787878") } });

  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: t.id }, _max: { code: true } });
  await prisma.emporioCostCenter.create({
    data: { tenant_id: t.id, code: (maior._max.code ?? 0) + 1, name: "Centro de servicos NS", parent_id: raiz.id, sort_order: 98, type: "despesa" },
  });

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(cnpjDeTeste("11223377"), cnpjDeTeste("99887777"));
  instalarPkiDoServidor(pki);

  mkdirSync(PASTA, { recursive: true });
  const gravar = (arquivo: string, conteudo: string) => writeFileSync(path.join(PASTA, arquivo), conteudo);
  const comum = montarNfseXml({ numero: 1234, servico: "480.00" });
  gravar("nfse.xml", assinarNfse(pki.nfse)(comum.xml));
  // Prestador pessoa fisica, BOM no comeco e descricao de 2.000 caracteres em varias linhas.
  const retida = montarNfseXml({
    numero: 1235,
    servico: "1000.00",
    liquido: "938.50",
    emitente: { cpf: cpfDeTeste("111222333"), nome: "Prestador Pessoa Inventada" },
    descricao: "Reforma inventada do galpao\n".repeat(72),
  });
  gravar("retencao.xml", `\uFEFF${assinarNfse(pki.nfse)(retida.xml)}`);
  const fora = montarNfseXml({ numero: 1236, servico: "120.00" });
  gravar("fora.xml", assinarNfse(pki.nfseFora)(fora.xml));
  const chave = (inscricao: string, numero: string, tipo: "1" | "2" = "2") => chaveNfseDeTeste({ inscricao, tipo, numero });
  gravar(
    "chaves.json",
    JSON.stringify({
      nfse: chave(cnpjDeTeste("56565656"), "7999"),
      endereco: chave(cnpjDeTeste("57575757"), "8001"),
      cpf: chave(`000${cpfDeTeste("444555666")}`, "8002", "1"),
      cadastrado: chave(PRESTADOR_DE_TESTE.cnpj, "8003"),
    }),
  );

  console.log("Conta:", t.id, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
