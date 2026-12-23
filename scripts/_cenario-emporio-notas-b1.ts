import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { vincularTodas } from "./_emporio-papel";
import { assinarCom, cnpjDeTeste, cpfDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeXml } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario da Onda B1 do Emporio (notas recebidas pelo XML da NF-e) para o roteiro
 * `scripts/navegador/emporio-notas-b1.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "NB1 Grupo" (prefixo nb1-), com UMA empresa ativa cujo CNPJ de teste e o
 * destinatario da nota boa, uma loja, um usuario Financeiro (nb1-fin@teste.local) e um Vendedor (nb1-vend@teste.local).
 * Cria a PKI de teste (OpenSSL, pasta temporaria) e instala o pacote em `.tibe-icp-teste.pem` na raiz do repo (no
 * .gitignore; o servidor de dev o le a cada importacao, fora de producao). Escreve tres XML INVENTADOS em
 * `<tmp>/tibe-nb1/`: nota-boa.xml, nota-alterada.xml (a mesma nota, alterada depois de assinada) e nota-outro-cnpj.xml.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): os emails da rodada anterior sao trocados (`nb1-old-...`).
 * `--limpar` so libera os emails e remove o pacote de teste. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_FIN = "nb1-fin@teste.local";
const EMAIL_VEND = "nb1-vend@teste.local";
const PASTA_XML = path.join(tmpdir(), "tibe-nb1");

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function liberarEmails() {
  for (const email of [EMAIL_FIN, EMAIL_VEND]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `nb1-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  await liberarEmails();
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Emails nb1 liberados e pacote de teste removido (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");

  const EMIT = cnpjDeTeste("11223344");
  const OUTRA = cnpjDeTeste("99887766");
  const DEST = cnpjDeTeste("55667788");
  const OUTRO_DEST = cnpjDeTeste("77665544");

  const t = await prisma.tenant.create({
    data: { name: `NB1 Grupo ${stamp}`, document: `NB1${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const fin = await prisma.user.create({
    data: { tenant_id: t.id, name: "NB1 Financeiro", email: EMAIL_FIN, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "financeiro" },
  });
  const vend = await prisma.user.create({
    data: { tenant_id: t.id, name: "NB1 Vendedor", email: EMAIL_VEND, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "vendedor" },
  });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "NB1 Dono", email: `nb1-old-dono-${stamp}@teste.local`, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  const loja = (await C.criarEstabelecimentoAction(db, ator, { name: "NB1 Loja", kind: "ponto_venda" })).data;
  await vincularTodas(prisma as never, t.id, [vend.id, fin.id], [loja.id]);

  // Uma empresa ativa so, com o CNPJ de teste que a nota boa usa como destinatario.
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "NB1 Empresa", document: DEST } });
  const ativas = await prisma.emporioCompany.count({ where: { tenant_id: t.id, archived_at: null } });
  if (ativas !== 1) throw new Error(`esperava 1 empresa ativa, ha ${ativas}`);

  // PKI de teste e os tres XML.
  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  instalarPkiDoServidor(pki);
  const nota = (destCnpj: string) =>
    montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio NB1 Ltda", ie: "123456789", endereco: { logradouro: "Rua Inventada", numero: "10", bairro: "Centro", cidade: "Cidade Exemplo", uf: "SP", cep: "01001000" } },
      destinatario: { cnpj: destCnpj },
      numero: 4321,
      itens: [
        { valor: 10000, descricao: "Racao de teste NB1" },
        { valor: 2550, descricao: "Vitamina de teste NB1", quantidade: "3.0000", valor_unitario: "8.5000" },
        { valor: 500, descricao: "Sal de teste NB1" },
      ],
      duplicatas: [
        { numero: "001", vencimento: "2026-12-10", valor: 6525 },
        { numero: "002", vencimento: "2027-01-10", valor: 6525 },
      ],
      assinar: assinarCom(pki.emitente),
    }).xml;
  const boa = nota(DEST);
  const alterada = boa.replace("<vProd>100.00</vProd>", "<vProd>1.00</vProd>");
  if (alterada === boa) throw new Error("a nota alterada ficou igual a boa");
  const outroCnpj = montarNfeXml({
    emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio NB1 Ltda" },
    destinatario: { cnpj: OUTRO_DEST },
    numero: 4322,
    itens: [{ valor: 5000 }],
    assinar: assinarCom(pki.emitente),
  }).xml;
  // Assinatura NAO oficial (certificado de autoridade fora do pacote, como o XML baixado do FSist): a recusa com aceite.
  const naoOficial = montarNfeXml({
    emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio NB1 Ltda" },
    destinatario: { cnpj: DEST },
    numero: 4400,
    itens: [{ valor: 7000, descricao: "Semente de teste NB1 nao oficial" }],
    assinar: assinarCom(pki.foraDoPacote),
  }).xml;
  // O mesmo, com o valor trocado depois de assinado: o aceite nao salva (NFE_ASSINATURA).
  const naoOficialAlterada = naoOficial.replace("<vProd>70.00</vProd>", "<vProd>1.00</vProd>");
  if (naoOficialAlterada === naoOficial) throw new Error("a nota nao oficial alterada ficou igual");
  // Nota emitida por CPF (produtor rural), com e-CPF do mesmo CPF.
  const cpfDoProdutor = cpfDeTeste("123456789");
  const porCpf = montarNfeXml({
    emitente: { cpf: cpfDoProdutor, nome: "Produtor Rural Ficticio NB1" },
    destinatario: { cnpj: DEST },
    numero: 4401,
    itens: [{ valor: 3000, descricao: "Milho de teste NB1 produtor" }],
    assinar: assinarCom(pki.cpfEmitente),
  }).xml;
  mkdirSync(PASTA_XML, { recursive: true });
  writeFileSync(path.join(PASTA_XML, "nota-nao-oficial.xml"), naoOficial);
  writeFileSync(path.join(PASTA_XML, "nota-nao-oficial-alterada.xml"), naoOficialAlterada);
  writeFileSync(path.join(PASTA_XML, "nota-cpf.xml"), porCpf);
  writeFileSync(path.join(PASTA_XML, "nota-boa.xml"), boa);
  writeFileSync(path.join(PASTA_XML, "nota-alterada.xml"), alterada);
  writeFileSync(path.join(PASTA_XML, "nota-outro-cnpj.xml"), outroCnpj);

  console.log("Conta:", t.id, "Empresa:", empresa.id, "CNPJ destinatario:", DEST, "Outro CNPJ:", OUTRO_DEST);
  console.log("XML em:", PASTA_XML, "(nota-boa.xml, nota-alterada.xml, nota-outro-cnpj.xml)");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
