import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M137: Módulo 39 (Empório), Documento Mestre, Entrega 1: empresa e centros de custo.
 * Roda: `npm run test:m137`
 *
 * Seção 1: a estrutura nasce no primeiro uso de uma conta nova, igual ao preenchimento da migração
 *          (nomes, códigos, ordem, contador), e idempotente.
 * Seção 2: duas chamadas simultâneas não duplicam (transação serializável e read committed).
 * Seção 3: o mapa (categoria, tipo) para o centro de sistema, e `empresaUnica`.
 * Seção 4: apagar a conta com centros e lançamento apontando para um centro funciona (FK Restrict).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏢 M137: Módulo 39 (Empório), Documento Mestre, Entrega 1: empresa e centros de custo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

const NOMES_ESPERADOS: [number, string, string, number][] = [
  [3, "mercadorias", "Mercadorias para revenda", 1],
  [4, "frete", "Frete de entrega", 2],
  [5, "taxas_cartao", "Taxas de cartão", 3],
  [6, "antecipacao", "Antecipação de recebíveis", 4],
  [7, "diferenca_caixa_falta", "Diferença de caixa (falta)", 5],
  [8, "devolucoes", "Devoluções de vendas", 6],
  [9, "tarifas_bancarias", "Tarifas bancárias", 7],
  [10, "a_classificar", "A classificar", 8],
  [11, "vendas", "Vendas", 1],
  [12, "acordo", "Acordo de fiado", 2],
  [13, "diferenca_caixa_sobra", "Diferença de caixa (sobra)", 3],
  [14, "receitas_a_classificar", "Receitas a classificar", 4],
];

async function novoTenant(rotulo: string, document: string) {
  const { prisma } = await import("@/lib/prisma");
  const t = await prisma.tenant.create({
    data: { name: `M137 ${rotulo} ${stamp}`, document, plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja ${rotulo}` } });
  return t;
}

async function main() {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { proximoNumero } = await import("@/lib/emporio/numeracao");
  const E = await import("@/lib/emporio/estrutura");

  try {
    console.log("Seção 1: a estrutura nasce no primeiro uso");
    const cnpj = String(Date.now()).padStart(14, "0").slice(-14);
    const t1 = await novoTenant("A", cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"));
    const db1 = prismaForTenant(t1.id);
    // Conta bancária criada antes da estrutura (company_id nulo).
    await prisma.bankAccount.create({ data: { tenant_id: t1.id, name: "Banco A" } });

    const r1 = await runSerializableTenantTransaction(db1, (tx) => E.garantirEstruturaDoEmporio(tx));
    const empresas = await prisma.emporioCompany.findMany({ where: { tenant_id: t1.id } });
    const centros = await prisma.emporioCostCenter.findMany({ where: { tenant_id: t1.id }, orderBy: { code: "asc" } });
    const deSistema = centros.filter((c) => c.system_key !== null);
    check("estrutura nasce no primeiro uso", empresas.length === 1 && deSistema.length === 12 && centros.length === 14, `empresas=${empresas.length} centros=${centros.length}`);
    check("empresa: nome do tenant e CNPJ só com dígitos", empresas[0]?.name === t1.name && empresas[0]?.document === cnpj, j(empresas[0]));
    const raizes = centros.filter((c) => c.parent_id === null);
    check(
      "raízes Despesas (1) e Receitas (2)",
      raizes.length === 2 && raizes[0].code === 1 && raizes[0].name === "Despesas" && raizes[0].type === "despesa" && raizes[1].code === 2 && raizes[1].name === "Receitas" && raizes[1].type === "receita",
    );
    const raizDe = (tipo: string) => raizes.find((r) => r.type === tipo)?.id;
    const nosOk = NOMES_ESPERADOS.every(([code, chave, nome, ordem]) => {
      const c = centros.find((x) => x.code === code);
      return c && c.system_key === chave && c.name === nome && c.sort_order === ordem && c.parent_id === raizDe(c.type) && c.active;
    });
    check("12 nós de sistema com os nomes, códigos 3 a 14 e ordem da migração", nosOk);
    check("devolução do mapa: id de cada chave", Object.keys(r1.centros).length === 12 && deSistema.every((c) => r1.centros[c.system_key!] === c.id));
    const lojas = await prisma.establishment.findMany({ where: { tenant_id: t1.id } });
    const contas = await prisma.bankAccount.findMany({ where: { tenant_id: t1.id } });
    check("loja e conta bancária apontam para a empresa", lojas.every((l) => l.company_id === r1.companyId) && contas.length === 1 && contas[0].company_id === r1.companyId);
    const contador = await prisma.emporioCounter.findFirst({ where: { tenant_id: t1.id, key: "centro_de_custo" } });
    check("contador centro_de_custo = 14", contador?.value === 14, String(contador?.value));
    const proximo = await runSerializableTenantTransaction(db1, (tx) => proximoNumero(tx, "centro_de_custo"));
    check("proximoNumero(centro_de_custo) devolve 15", proximo === 15, String(proximo));

    const r1b = await runSerializableTenantTransaction(db1, (tx) => E.garantirEstruturaDoEmporio(tx));
    const depois = await prisma.emporioCostCenter.count({ where: { tenant_id: t1.id } });
    check("segunda chamada é idempotente (mesmos ids, nada novo)", r1b.companyId === r1.companyId && depois === 14 && Object.entries(r1.centros).every(([k, v]) => r1b.centros[k as keyof typeof r1.centros] === v));
    const contadorDepois = await prisma.emporioCounter.findFirst({ where: { tenant_id: t1.id, key: "centro_de_custo" } });
    check("idempotência não mexe no contador", contadorDepois?.value === 15, String(contadorDepois?.value));
    const idVendas = await runSerializableTenantTransaction(db1, (tx) => E.idDoCentroDeSistema(tx, "vendas"));
    check("idDoCentroDeSistema acha o nó existente", idVendas === r1.centros.vendas);

    const tSemCnpj = await novoTenant("B", `M137B${stamp}`);
    const rb = await runSerializableTenantTransaction(prismaForTenant(tSemCnpj.id), (tx) => E.garantirEstruturaDoEmporio(tx));
    const empB = await prisma.emporioCompany.findUnique({ where: { id: rb.companyId } });
    check("documento do tenant que não é CNPJ vira null", empB?.document === null, j(empB));
    const idViaAtalho = await runSerializableTenantTransaction(prismaForTenant(tSemCnpj.id), (tx) => E.idDoCentroDeSistema(tx, "frete"));
    check("idDoCentroDeSistema numa conta já estruturada devolve o centro", idViaAtalho === rb.centros.frete);

    console.log("\nSeção 2: duas chamadas simultâneas não duplicam");
    const tC = await novoTenant("C", `M137C${stamp}`);
    const dbC = prismaForTenant(tC.id);
    const [c1, c2] = await Promise.all([
      runSerializableTenantTransaction(dbC, (tx) => E.garantirEstruturaDoEmporio(tx)),
      runSerializableTenantTransaction(dbC, (tx) => E.garantirEstruturaDoEmporio(tx)),
    ]);
    const empC = await prisma.emporioCompany.count({ where: { tenant_id: tC.id } });
    const cenC = await prisma.emporioCostCenter.count({ where: { tenant_id: tC.id } });
    check("duas chamadas simultâneas (serializable) não duplicam", empC === 1 && cenC === 14 && c1.companyId === c2.companyId, `empresas=${empC} centros=${cenC}`);

    const tD = await novoTenant("D", `M137D${stamp}`);
    const dbD = prismaForTenant(tD.id);
    const [d1, d2] = await Promise.all([
      dbD.$transaction((tx) => E.garantirEstruturaDoEmporio(tx as unknown as Parameters<typeof E.garantirEstruturaDoEmporio>[0])),
      dbD.$transaction((tx) => E.garantirEstruturaDoEmporio(tx as unknown as Parameters<typeof E.garantirEstruturaDoEmporio>[0])),
    ]);
    const empD = await prisma.emporioCompany.count({ where: { tenant_id: tD.id } });
    const cenD = await prisma.emporioCostCenter.count({ where: { tenant_id: tD.id } });
    check("duas chamadas simultâneas (read committed) não duplicam", empD === 1 && cenD === 14 && d1.companyId === d2.companyId, `empresas=${empD} centros=${cenD}`);

    console.log("\nSeção 3: mapa e empresa única");
    check(
      "chaveDeSistemaPara",
      E.chaveDeSistemaPara("Taxas de cartão", "expense") === "taxas_cartao" &&
        E.chaveDeSistemaPara("Diferença de caixa", "income") === "diferenca_caixa_sobra" &&
        E.chaveDeSistemaPara("Diferença de caixa", "expense") === "diferenca_caixa_falta" &&
        E.chaveDeSistemaPara("Vendas do Empório", "income") === "vendas" &&
        E.chaveDeSistemaPara("Vendas do Empório", "expense") === "a_classificar" &&
        E.chaveDeSistemaPara("Conta avulsa", "expense") === "a_classificar" &&
        E.chaveDeSistemaPara(null, "income") === "receitas_a_classificar",
    );
    const unica = await runSerializableTenantTransaction(db1, (tx) => E.empresaUnica(tx));
    check("empresaUnica com uma empresa devolve o id", unica === r1.companyId);
    await prisma.emporioCompany.create({ data: { tenant_id: t1.id, name: "Segunda empresa" } });
    const duas = await runSerializableTenantTransaction(db1, (tx) => E.empresaUnica(tx));
    check("empresaUnica com duas empresas devolve null", duas === null);

    console.log("\nSeção 4: apagar a conta com lançamento ligado a um centro");
    await prisma.financialEntry.create({
      data: { tenant_id: t1.id, entry_type: "expense", category: "Taxas de cartão", amount: 10, related_module: "emporio", emporio_cost_center_id: r1.centros.taxas_cartao },
    });
    let erro: string | null = null;
    try {
      await prisma.tenant.delete({ where: { id: t1.id } });
    } catch (e) {
      erro = e instanceof Error ? e.message : String(e);
    }
    check("apagar o tenant com empresa, centros e lançamento com centro funciona", erro === null, erro?.slice(0, 300));
    if (erro === null) tenantIds.splice(tenantIds.indexOf(t1.id), 1);
    void scoped;
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M137 (Módulo 39, Empório): empresa e centros passaram." : `\n❌ M137 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

function j(x: unknown) {
  return JSON.stringify(x);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
