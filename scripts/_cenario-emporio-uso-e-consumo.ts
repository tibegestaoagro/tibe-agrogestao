import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction } from "@/lib/financial";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDoServidor, instalarPkiDoServidor, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";

/**
 * Monta, no banco LOCAL, o cenario do tipo de produto (venda, materia-prima, uso e consumo) para os roteiros
 * `scripts/navegador/emporio-uso-e-consumo.py` e `emporio-tipo-de-produto.py`. Nao e suite.
 *
 * Conta NOVA a cada rodada ("UC Grupo", prefixo uc-): Dono (uc-dono@teste.local), Vendedor sem chave na UC Loja A
 * (uc-vend@teste.local), lojas "UC Loja A" e "UC Loja B", um segmento (sem ele o Estoque nao mostra total em R$) e:
 *   "UC Racao": venda, preco e estoque com custo na Loja A (da o total em R$ de "Tudo")
 *   "UC Vendido": venda, ja vendido (a troca para Uso e consumo e recusada)
 *   "UC Muda": venda sem historico
 *   "UC Materia" e "UC MP 01..22": materia-prima (filtro Tipo com mais de uma pagina)
 *   "UC Copo": era venda, esta ligado a um item da Lista da Loja A e virou uso e consumo
 *   "UC Sacola": era venda, tem regra "vendeu, pagou" ARQUIVADA e virou uso e consumo
 * Notas pendentes do mesmo fornecedor (NF 8001 a 8004):
 *   8001: "Papel sulfite UC" (MAT-1, 2 un, R$ 50,00) e "Detergente UC" (MAT-2, R$ 30,00)
 *   8002: "Papel sulfite UC" (MAT-1) de novo, para a sugestao
 *   8003: "Copo descartavel UC" (MAT-3, quantidade 1,5)
 *   8004: "Sabao UC" (MAT-4), para lancar sem material
 * So banco local.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL_DONO = "uc-dono@teste.local";
const EMAIL_VEND = "uc-vend@teste.local";

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function exigir<T>(r: Dado, oque: string): T {
  if (!r.ok) throw new Error(`${oque}: ${JSON.stringify(r)}`);
  return r.data as T;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  for (const email of [EMAIL_DONO, EMAIL_VEND]) {
    const antigo = await prisma.user.findUnique({ where: { email } });
    if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `uc-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const C: Dado = await import("@/lib/actions/emporio-catalogo");
  const E: Dado = await import("@/lib/actions/emporio-estoque");
  const N: Dado = await import("@/lib/actions/emporio-notas");
  const S: Dado = await import("@/lib/actions/emporio-segmentos");
  const D: Dado = await import("@/lib/actions/emporio-despesas");
  const L: Dado = await import("@/lib/actions/shopping-items");

  const EMIT = cnpjDeTeste("22334488");
  const DEST = cnpjDeTeste("66778899");

  const t = await prisma.tenant.create({
    data: { name: `UC Grupo ${stamp}`, document: `UC${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({
    data: { tenant_id: t.id, name: "UC Dono", email: EMAIL_DONO, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" },
  });
  const db = prismaForTenant(t.id) as Dado;
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  const ator = { id: dono.id as string, role: "OWNER" as const };
  await resetLoginRateLimit("emporio-nfe", dono.id);

  const lojaA = exigir<Dado>(await C.criarEstabelecimentoAction(db, ator, { name: "UC Loja A", kind: "ponto_venda" }), "loja A");
  const lojaB = exigir<Dado>(await C.criarEstabelecimentoAction(db, ator, { name: "UC Loja B", kind: "ponto_venda" }), "loja B");
  const empresa = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  await prisma.emporioCompany.update({ where: { id: empresa.id }, data: { name: "UC Empresa", document: DEST } });
  const vend = await prisma.user.create({
    data: { tenant_id: t.id, name: "UC Vendedor", email: EMAIL_VEND, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", emporio_role: "vendedor", emporio_keys: [] },
  });
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: vend.id, establishment_id: lojaA.id } });

  const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type: "despesa", parent_id: null } });
  const maior = await prisma.emporioCostCenter.aggregate({ where: { tenant_id: t.id }, _max: { code: true } });
  await prisma.emporioCostCenter.create({
    data: { tenant_id: t.id, code: (maior._max.code ?? 0) + 1, name: "Despesa UC", parent_id: raiz.id, sort_order: 99, type: "despesa" },
  });
  await abrirTurnoDeTeste(db, ator, lojaA.id);
  const cat = await db.productCategory.create({ data: { tenant_id: t.id, name: "UC Categoria" } });
  exigir(await S.criarSegmentoAction(db, ator, { name: "UC Segmento" }), "segmento");

  const produto = async (name: string, base_unit: string, kind: string) =>
    exigir<Dado>(await C.criarProdutoEmporioAction(db, ator, { name, category_id: cat.id, base_unit, kind }), `produto ${name}`);
  const embalagem = async (id: string, name: string, base_qty: number, extra: Record<string, unknown> = {}) =>
    exigir<Dado>(await C.criarApresentacaoAction(db, ator, id, { name, base_qty, is_sealed_package: false, ...extra }), `embalagem ${name}`);

  const racao = await produto("UC Racao", "quilograma", "venda");
  const kg = await embalagem(racao.id, "Quilo", 1);
  exigir(await C.definirPrecoAction(db, ator, { establishment_id: lojaA.id, presentation_id: kg.id, price: 10 }), "preco");
  exigir(await E.implantarEstoqueAction(db, ator, { establishment_id: lojaA.id, emporio_product_id: racao.id, base_unit: "quilograma", loose_qty: 100, unit_cost: 5 }), "estoque racao");

  const vendido = await produto("UC Vendido", "unidade", "venda");
  const un = await embalagem(vendido.id, "Unidade", 1);
  const venda = await prisma.emporioSale.create({ data: { tenant_id: t.id, establishment_id: lojaA.id, operation_key: `uc-v-${stamp}`, number: 1, sold_at: new Date(), net_amount: 7 } });
  await prisma.emporioSaleItem.create({
    data: { tenant_id: t.id, sale_id: venda.id, emporio_product_id: vendido.id, presentation_id: un.id, quantity: 1, base_qty: 1, unit_price: 7, total: 7 },
  });

  await produto("UC Muda", "unidade", "venda");
  await produto("UC Materia", "quilograma", "materia_prima");
  for (let i = 1; i <= 22; i++) await produto(`UC MP ${String(i).padStart(2, "0")}`, "unidade", "materia_prima");

  // "UC Copo": item da Lista da loja ligado a ele, depois ele vira material.
  const copo = await produto("UC Copo", "unidade", "venda");
  const copoBase = await prisma.emporioProduct.findUniqueOrThrow({ where: { id: copo.id }, select: { product_id: true } });
  exigir(
    await L.criarItemAction(db, { description: "UC copo da lista", establishment_id: lojaA.id, product_id: copoBase.product_id, quantity: 10, unit: "unidade" }, { ator }),
    "item da lista",
  );
  exigir(await C.editarProdutoEmporioAction(db, ator, copo.id, { kind: "uso_consumo" }), "copo vira material");

  // "UC Sacola": regra "vendeu, pagou" arquivada, depois ela vira material.
  const sacola = await produto("UC Sacola", "unidade", "venda");
  const regra = exigir<Dado>(
    await D.criarRegraVariavelAction(db, ator, { establishment_id: lojaA.id, name: "UC Regra sacola", kind: "embalagem", value: 1, packaging_emporio_product_id: sacola.id }),
    "regra",
  );
  exigir(await D.editarRegraVariavelAction(db, ator, regra.id, { archived: true }), "arquivar regra");
  exigir(await C.editarProdutoEmporioAction(db, ator, sacola.id, { kind: "uso_consumo" }), "sacola vira material");

  desinstalarPkiDoServidor();
  const pki = criarPkiDeTeste(EMIT, cnpjDeTeste("88776655"));
  instalarPkiDoServidor(pki);
  const importar = async (numero: number, itens: ItemDeTeste[]) => {
    const xml = montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio UC Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens,
      assinar: assinarCom(pki.emitente),
    }).xml;
    return exigir<Dado>(await N.importarNotaAction(db, ator, { file_name: `uc-${numero}.xml`, content: xml }), `importar ${numero}`).id as string;
  };
  const papel = { codigo: "MAT-1", cfop: "6102", descricao: "Papel sulfite UC", quantidade: "2.0000", valor_unitario: "25.00", valor: 5000 };
  await importar(8001, [papel, { codigo: "MAT-2", cfop: "6102", descricao: "Detergente UC", valor: 3000 }]);
  await importar(8002, [papel]);
  await importar(8003, [{ codigo: "MAT-3", cfop: "6102", descricao: "Copo descartavel UC", quantidade: "1.5000", valor_unitario: "10.00", valor: 1500 }]);
  await importar(8004, [{ codigo: "MAT-4", cfop: "6102", descricao: "Sabao UC", valor: 900 }]);

  console.log("Conta:", t.id, "Lojas:", lojaA.id, lojaB.id, "Regra:", regra.id);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
