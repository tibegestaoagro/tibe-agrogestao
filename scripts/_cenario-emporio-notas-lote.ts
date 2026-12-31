import "./_env-local";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { vincularTodas } from "./_emporio-papel";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeRemontadaXml, montarNfeXml } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario do envio de varios XMLs de uma vez em Notas recebidas, para o roteiro
 * `scripts/navegador/emporio-notas-lote.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "NL Grupo" (prefixo nl-), com UMA empresa ativa cujo CNPJ de teste e o
 * destinatario das notas boas, uma loja e um usuario Financeiro (nl-fin@teste.local, "NL Financeiro"). Instala a PKI de
 * teste em `.tibe-icp-teste.pem` na raiz do repo (no .gitignore). Escreve XML INVENTADOS em `<tmp>/tibe-nlote/`:
 *   lote/   nota-sozinha, nota-1, nota-2, nota-3, nota-1-copia (igual a nota-1), nota-outro-cnpj, nao-oficial-1,
 *           nao-oficial-2, nao-oficial-3, nao-oficial-4, nao-oficial-alterada (a 1 com o valor trocado depois de
 *           assinada), danfe.pdf e danfe-2.pdf (texto qualquer)
 *   muitos/ x-001.xml a x-101.xml, com `<a/>` (para a recusa de mais de 100 arquivos)
 *   troca/  para cada nota, a copia sem assinatura (`copia-x`) e o original assinado (`orig-x`, `dif-x` com valor
 *           diferente), mais ids.json (loja, centro e produto para lancar). Quem troca e um segundo Financeiro
 *           (nl-fin2@teste.local), para o limite de envios comecar do zero.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email da rodada anterior e trocado (`nl-old-...`).
 * `--limpar` so libera o email e remove o pacote de teste. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_FIN = "nl-fin@teste.local";
const EMAIL_FIN2 = "nl-fin2@teste.local";
const PASTA = path.join(tmpdir(), "tibe-nlote");

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function liberarEmails() {
  for (const email of [EMAIL_FIN, EMAIL_FIN2]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `nl-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  await liberarEmails();
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Email nl liberado e pacote de teste removido (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio, idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");

  const EMIT = cnpjDeTeste("11223344");
  const OUTRA = cnpjDeTeste("99887766");
  const DEST = cnpjDeTeste("55667788");
  const OUTRO_DEST = cnpjDeTeste("77665544");

  const t = await prisma.tenant.create({
    data: { name: `NL Grupo ${stamp}`, document: `NL${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const fin = await prisma.user.create({
    data: { tenant_id: t.id, name: "NL Financeiro", email: EMAIL_FIN, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "financeiro" },
  });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "NL Dono", email: `nl-old-dono-${stamp}@teste.local`, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  const loja = (await C.criarEstabelecimentoAction(db, ator, { name: "NL Loja", kind: "ponto_venda" })).data;
  const fin2 = await prisma.user.create({
    data: { tenant_id: t.id, name: "NL Financeiro Dois", email: EMAIL_FIN2, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "financeiro" },
  });
  await vincularTodas(prisma as never, t.id, [fin.id, fin2.id], [loja.id]);

  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "NL Empresa", document: DEST } });
  const ativas = await prisma.emporioCompany.count({ where: { tenant_id: t.id, archived_at: null } });
  if (ativas !== 1) throw new Error(`esperava 1 empresa ativa, ha ${ativas}`);

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  instalarPkiDoServidor(pki);

  const emitente = { cnpj: EMIT, nome: "Fornecedor Ficticio NL Ltda" };
  const nota = (numero: number, valor: number, descricao: string, oficial: boolean, destCnpj = DEST) =>
    montarNfeXml({
      emitente,
      destinatario: { cnpj: destCnpj },
      numero,
      itens: [{ valor, descricao }],
      assinar: assinarCom(oficial ? pki.emitente : pki.foraDoPacote),
    }).xml;

  const sozinha = nota(6000, 1111, "Item sozinho NL", true);
  const n1 = nota(6001, 2222, "Item um NL", true);
  const n2 = nota(6002, 3333, "Item dois NL", true);
  const n3 = nota(6003, 4444, "Item tres NL", true);
  const outroCnpj = nota(6004, 5555, "Item outro CNPJ NL", true, OUTRO_DEST);
  const no1 = nota(6101, 7777, "Item nao oficial um NL", false);
  const no2 = nota(6102, 8888, "Item nao oficial dois NL", false);
  const no3 = nota(6103, 9999, "Item nao oficial tres NL", false);
  const no4 = nota(6104, 1212, "Item nao oficial quatro NL", false);
  const noAlterada = no1.replace("<vProd>77.77</vProd>", "<vProd>1.00</vProd>");
  if (noAlterada === no1) throw new Error("a nota nao oficial alterada ficou igual");

  rmSync(PASTA, { recursive: true, force: true });
  const lote = path.join(PASTA, "lote");
  const muitos = path.join(PASTA, "muitos");
  mkdirSync(lote, { recursive: true });
  mkdirSync(muitos, { recursive: true });
  writeFileSync(path.join(lote, "nota-sozinha.xml"), sozinha);
  writeFileSync(path.join(lote, "nota-1.xml"), n1);
  writeFileSync(path.join(lote, "nota-2.xml"), n2);
  writeFileSync(path.join(lote, "nota-3.xml"), n3);
  writeFileSync(path.join(lote, "nota-1-copia.xml"), n1);
  writeFileSync(path.join(lote, "nota-outro-cnpj.xml"), outroCnpj);
  writeFileSync(path.join(lote, "nao-oficial-1.xml"), no1);
  writeFileSync(path.join(lote, "nao-oficial-2.xml"), no2);
  writeFileSync(path.join(lote, "nao-oficial-alterada.xml"), noAlterada);
  writeFileSync(path.join(lote, "nao-oficial-3.xml"), no3);
  writeFileSync(path.join(lote, "nao-oficial-4.xml"), no4);
  writeFileSync(path.join(lote, "danfe.pdf"), "Isto nao e um XML, so um texto qualquer no lugar do DANFE.");
  writeFileSync(path.join(lote, "danfe-2.pdf"), "Outro texto qualquer, para o lote em que nenhum arquivo e XML.");
  for (let i = 1; i <= 101; i++) writeFileSync(path.join(muitos, `x-${String(i).padStart(3, "0")}.xml`), "<a/>");

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "NL Categoria" } });
  const produto = await C.criarProdutoEmporioAction(db, ator, { name: "NL Produto da troca", category_id: categoria.id, base_unit: "unidade" });
  if (!produto.ok) throw new Error(`produto: ${JSON.stringify(produto)}`);
  const centro = await runSerializableTenantTransaction(db, (tx: Dado) => idDoCentroDeSistema(tx, "a_classificar"));

  const troca = path.join(PASTA, "troca");
  mkdirSync(troca, { recursive: true });
  // a: pendente; b: original diferente; c: lancada; d: descartada; e: original nao oficial; f, g, h: o lote.
  const letras = ["a", "b", "c", "d", "e", "f", "g", "h"];
  letras.forEach((letra, i) => {
    const numero = 6201 + i;
    const opcoes = (valor: number) => ({
      emitente,
      destinatario: { cnpj: DEST },
      numero,
      itens: [{ valor, descricao: `Item da troca ${letra} NL` }],
      duplicatas: [{ numero: "001", vencimento: "2027-03-10", valor }],
    });
    const valor = 10000 + i * 100;
    writeFileSync(path.join(troca, `copia-${letra}.xml`), montarNfeRemontadaXml(opcoes(valor)).xml);
    const folha = letra === "e" ? pki.foraDoPacote : pki.emitente;
    writeFileSync(path.join(troca, `orig-${letra}.xml`), montarNfeXml({ ...opcoes(valor), assinar: assinarCom(folha) }).xml);
    writeFileSync(path.join(troca, `dif-${letra}.xml`), montarNfeXml({ ...opcoes(valor + 500), assinar: assinarCom(pki.emitente) }).xml);
  });
  writeFileSync(path.join(troca, "ids.json"), JSON.stringify({ loja: loja.id, centro, produto: produto.data.id }));

  console.log("Conta:", t.id, "Empresa:", empresa.id, "CNPJ destinatario:", DEST, "Outro CNPJ:", OUTRO_DEST);
  console.log("XML em:", PASTA, "(lote/ com 13 arquivos, muitos/ com 101)");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
