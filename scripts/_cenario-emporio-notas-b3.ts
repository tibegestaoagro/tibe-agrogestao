import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario da Onda B3 do Emporio (bipar a nota no escritorio e na loja) para o roteiro
 * `scripts/navegador/emporio-notas-b3.py`. Nao e suite.
 *
 * Cria uma conta NOVA a cada rodada ("NB3 Grupo", prefixo nb3-): uma empresa com DUAS lojas (Norte e Sul), um
 * Financeiro (nb3-fin), um Vendedor da Norte (nb3-vend) e um Vendedor da Sul (nb3-outra), e cinco notas
 * importadas pela propria action (XML inventados, assinados por certificado de teste; nenhuma nota real):
 *   7001 pendente (R$ 1.234,56)        7002 lancada com compra pendente na Norte (R$ 77,77)
 *   7003 lancada so como despesa       7004 descartada
 *   7005 lancada com compra pendente na Norte (para a corrida do "Receber agora" clicado depois de outro terminal)
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): os emails da rodada anterior sao trocados.
 * `--limpar` so libera os emails e remove o pacote de teste. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const MANUAL = process.argv.includes("--nomes-do-manual");
const EMAIL_DONO = "nb3-dono@teste.local";
const EMAILS = ["nb3-fin@teste.local", "nb3-vend@teste.local", "nb3-outra@teste.local", ...(MANUAL ? [EMAIL_DONO] : [])];
// Com --nomes-do-manual (as figuras do Manual) os nomes saem como numa conta de verdade, o Dono tem email fixo e a
// nota 7001 traz dois itens (uma mercadoria e uma bonificacao). Sem a marca nada muda: o roteiro de validacao confere os nomes.
const NOMES = MANUAL
  ? { fornecedor: "Agropecuária Vale Verde Ltda", empresa: "Rações Boa Safra", norte: "Loja Centro", sul: "Loja da Rodovia", produto: "Ração Postura 25 kg", categoria: "Alimentação animal", dono: "Paulo Mendes", fin: "Carla Nunes", vend: "Rafael Souza", outra: "Juliana Prado" }
  : { fornecedor: "Fornecedor Ficticio NB3 Ltda", empresa: "NB3 Empresa", norte: "NB3 Loja Norte", sul: "NB3 Loja Sul", produto: "Parafuso NB3", categoria: "Categoria NB3", dono: "NB3 Dono", fin: "NB3 Financeiro", vend: "NB3 Vendedor Norte", outra: "NB3 Vendedor Sul" };

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function liberarEmails() {
  for (const email of EMAILS) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `nb3-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  await liberarEmails();
  if (process.argv.includes("--limpar")) {
    desinstalarPkiDoServidor();
    console.log("Emails nb3 liberados e pacote de teste removido (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    process.exit(0);
  }
  const { garantirEstruturaDoEmporio, idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const N: Dado = await import("@/lib/actions/emporio-notas");

  const EMIT = cnpjDeTeste("11223388");
  const OUTRA = cnpjDeTeste("99887788");
  const DEST = cnpjDeTeste("55667788");

  const t = await prisma.tenant.create({
    data: { name: `NB3 Grupo ${stamp}`, document: `NB3${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const mk = (name: string, email: string, extra: Dado) =>
    prisma.user.create({ data: { tenant_id: t.id, name, email, password_hash: "sem-senha-o-cookie-vem-do-script", ...extra } });
  const fin = await mk(NOMES.fin, EMAILS[0], { role: "OPERADOR", emporio_role: "financeiro" });
  const vend = await mk(NOMES.vend, EMAILS[1], { role: "OPERADOR", emporio_role: "vendedor" });
  const outra = await mk(NOMES.outra, EMAILS[2], { role: "OPERADOR", emporio_role: "vendedor" });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: NOMES.dono, email: MANUAL ? EMAIL_DONO : `nb3-dono-${stamp}@teste.local`, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  await resetLoginRateLimit("emporio-nfe", dono.id);

  const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: NOMES.empresa, document: DEST } });
  const lojaNorte = await prisma.establishment.create({ data: { tenant_id: t.id, name: NOMES.norte, company_id: empresa.id } });
  const lojaSul = await prisma.establishment.create({ data: { tenant_id: t.id, name: NOMES.sul, company_id: empresa.id } });
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vend.id, establishment_id: lojaNorte.id } });
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: outra.id, establishment_id: lojaSul.id } });
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: fin.id, establishment_id: lojaNorte.id } });
  const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => idDoCentroDeSistema(tx, "a_classificar"))) as string;

  const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: NOMES.categoria } });
  // Com --nomes-do-manual a racao e vendida em saca de 25 kg (a tela diz "40 sacas") e o comedouro e outro produto.
  const rp = await C.criarProdutoEmporioAction(
    db,
    ator,
    MANUAL
      ? { name: NOMES.produto, category_id: categoria.id, base_unit: "saca", content_qty: 25, content_unit: "quilograma" }
      : { name: NOMES.produto, category_id: categoria.id, base_unit: "unidade" },
  );
  if (!rp.ok) throw new Error(`produto: ${JSON.stringify(rp)}`);
  const produto = rp.data.id as string;
  if (MANUAL) {
    const rc = await C.criarProdutoEmporioAction(db, ator, { name: "Comedouro Plástico 5 kg", category_id: categoria.id, base_unit: "unidade" });
    if (!rc.ok) throw new Error(`comedouro: ${JSON.stringify(rc)}`);
  }

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, OUTRA);
  instalarPkiDoServidor(pki);
  const importar = async (numero: number, itens: ItemDeTeste[]) => {
    const xml = montarNfeXml({
      emitente: { cnpj: EMIT, nome: NOMES.fornecedor, ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens,
      assinar: assinarCom(pki.emitente),
    }).xml;
    const r = await N.importarNotaAction(db, ator, { file_name: `nb3-${numero}.xml`, content: xml });
    if (!r.ok) throw new Error(`importar ${numero}: ${JSON.stringify(r)}`);
    return r.data;
  };
  const hoje = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);
  const lancar = async (nota: Dado, items: Dado[], extra: Dado) => {
    const r = await N.lancarNotaAction(db, ator, nota.id, { establishment_id: lojaNorte.id, purchased_at: hoje, received: false, items, ...extra });
    if (!r.ok) throw new Error(`lancar ${nota.number}: ${JSON.stringify(r)}`);
  };
  const parcela = (amount: number) => ({ payment: { kind: "parcelas", installments: [{ due_date: new Date("2027-01-10T00:00:00.000Z"), amount }] } });

  const n1 = await importar(
    7001,
    MANUAL
      ? [
          { codigo: "RP-25", cfop: "1102", descricao: "Ração Postura 25 kg (Safra Cheia)", unidade: "SC", quantidade: "40.0000", valor_unitario: "28.9000", valor: 115600 },
          { codigo: "CP-01", cfop: "1910", descricao: "Comedouro Plástico 5 kg (bonificação)", unidade: "UN", quantidade: "10.0000", valor_unitario: "7.8560", valor: 7856 },
        ]
      : [{ codigo: "P-1", cfop: "1102", descricao: "Item pendente NB3", valor: 123456 }],
  );
  const n2 = await importar(7002, [{ codigo: "P-2", cfop: "1102", descricao: "Item da compra NB3", valor: 7777 }]);
  await lancar(n2, [{ item_number: 1, destination: "mercadoria", emporio_product_id: produto }], parcela(77.77));
  const n3 = await importar(7003, [{ codigo: "P-3", cfop: "1653", descricao: "Combustivel NB3", valor: 3333 }]);
  await lancar(n3, [{ item_number: 1, destination: "despesa" }], { cost_center_id: centro, ...parcela(33.33) });
  const n4 = await importar(7004, [{ codigo: "P-4", cfop: "1102", descricao: "Item descartado NB3", valor: 4444 }]);
  const dd = await N.descartarNotaAction(db, ator, n4.id, { reason: MANUAL ? "Transferência entre as nossas empresas" : "teste" });
  if (!dd.ok) throw new Error(`descartar: ${JSON.stringify(dd)}`);
  const n5 = await importar(7005, [{ codigo: "P-5", cfop: "1102", descricao: "Item da corrida NB3", valor: 5555 }]);
  await lancar(n5, [{ item_number: 1, destination: "mercadoria", emporio_product_id: produto }], parcela(55.55));

  console.log("Conta:", t.id, "Empresa:", empresa.id, "Lojas:", lojaNorte.id, lojaSul.id);
  console.log("Notas:", `7001=${n1.id}`, `7002=${n2.id}`, `7003=${n3.id}`, `7004=${n4.id}`, `7005=${n5.id}`);
  await prisma.$disconnect();
  // O limite de login abre uma conexao com o Redis que mantem o processo vivo: o runner espera o fim.
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
