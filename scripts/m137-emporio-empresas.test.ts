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
 * Seção 4: apagar a conta com centros e lançamento apontando para um centro funciona e a empresa com loja ou conta não se apaga direto (FK NoAction).
 * Tarefa 3 (pelas ROTAS, Request construído com token):
 * Seção 5: cadastro de empresa (CNPJ sem máscara, repetido, inválido, editar, Histórico).
 * Seção 6: empresa da loja e da conta (a única, COMPANY_REQUIRED, escolher, mover).
 * Seção 7: arquivar (COMPANY_HAS_ESTABLISHMENTS).
 * Seção 8: o dinheiro não atravessa empresas (pagar despesa, transferir, receber fiado por PIX).
  * Seção 9: permissão (Gestor e Financeiro não escrevem) e isolamento entre contas.
 * Seção 10: conta nova, sem empresa nem loja: a primeira loja e a primeira conta bancária nascem com empresa.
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
  [15, "entre_empresas_receber", "Entre empresas (a receber)", 5],
  [16, "entre_empresas_pagar", "Entre empresas (a pagar)", 9],
  [17, "estoque_maquinas_usadas", "Estoque de máquinas usadas", 10],
];

async function novoTenant(rotulo: string, document: string) {
  const { prisma } = await import("@/lib/prisma");
  const t = await prisma.tenant.create({
    data: { name: `M137 ${rotulo} ${stamp}`, document, plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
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
    // Conta sem loja nem empresa: a estrutura nasce mesmo assim (company_id é obrigatório, a empresa vem primeiro).
    const r1 = await runSerializableTenantTransaction(db1, (tx) => E.garantirEstruturaDoEmporio(tx));
    const empresas = await prisma.emporioCompany.findMany({ where: { tenant_id: t1.id } });
    const centros = await prisma.emporioCostCenter.findMany({ where: { tenant_id: t1.id }, orderBy: { code: "asc" } });
    const deSistema = centros.filter((c) => c.system_key !== null);
    check("estrutura nasce no primeiro uso", empresas.length === 1 && deSistema.length === 15 && centros.length === 17, `empresas=${empresas.length} centros=${centros.length}`);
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
    check("15 nós de sistema com os nomes, códigos 3 a 17 e ordem da migração", nosOk);
    check("devolução do mapa: id de cada chave", Object.keys(r1.centros).length === 15 && deSistema.every((c) => r1.centros[c.system_key!] === c.id));
    check("a estrutura nasce numa conta sem nenhuma loja", (await prisma.establishment.count({ where: { tenant_id: t1.id } })) === 0 && empresas[0]?.id === r1.companyId);
    // A numeração dos centros lê uma loja da conta (`proximoNumero`): daqui em diante a conta tem a primeira.
    await prisma.establishment.create({ data: { tenant_id: t1.id, company_id: r1.companyId, name: "Loja A" } });
    const contador = await prisma.emporioCounter.findFirst({ where: { tenant_id: t1.id, key: "centro_de_custo" } });
    check("contador centro_de_custo = 17", contador?.value === 17, String(contador?.value));
    const proximo = await runSerializableTenantTransaction(db1, (tx) => proximoNumero(tx, "centro_de_custo"));
    check("proximoNumero(centro_de_custo) devolve 18", proximo === 18, String(proximo));

    const r1b = await runSerializableTenantTransaction(db1, (tx) => E.garantirEstruturaDoEmporio(tx));
    const depois = await prisma.emporioCostCenter.count({ where: { tenant_id: t1.id } });
    check("segunda chamada é idempotente (mesmos ids, nada novo)", r1b.companyId === r1.companyId && depois === 17 && Object.entries(r1.centros).every(([k, v]) => r1b.centros[k as keyof typeof r1.centros] === v));
    const contadorDepois = await prisma.emporioCounter.findFirst({ where: { tenant_id: t1.id, key: "centro_de_custo" } });
    check("idempotência não mexe no contador", contadorDepois?.value === 18, String(contadorDepois?.value));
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
    check("duas chamadas simultâneas (serializable) não duplicam", empC === 1 && cenC === 17 && c1.companyId === c2.companyId, `empresas=${empC} centros=${cenC}`);

    const tD = await novoTenant("D", `M137D${stamp}`);
    const dbD = prismaForTenant(tD.id);
    const [d1, d2] = await Promise.all([
      dbD.$transaction((tx) => E.garantirEstruturaDoEmporio(tx as unknown as Parameters<typeof E.garantirEstruturaDoEmporio>[0])),
      dbD.$transaction((tx) => E.garantirEstruturaDoEmporio(tx as unknown as Parameters<typeof E.garantirEstruturaDoEmporio>[0])),
    ]);
    const empD = await prisma.emporioCompany.count({ where: { tenant_id: tD.id } });
    const cenD = await prisma.emporioCostCenter.count({ where: { tenant_id: tD.id } });
    check("duas chamadas simultâneas (read committed) não duplicam", empD === 1 && cenD === 17 && d1.companyId === d2.companyId, `empresas=${empD} centros=${cenD}`);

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
    await prisma.bankAccount.create({ data: { tenant_id: t1.id, company_id: r1.companyId, name: "Banco A" } });
    let direta: string | null = null;
    try {
      await prisma.emporioCompany.delete({ where: { id: r1.companyId } });
    } catch (e) {
      direta = e instanceof Error ? e.message : String(e);
    }
    check("apagar a empresa direto, com loja e conta apontando para ela, é recusado", direta !== null && (await prisma.emporioCompany.count({ where: { id: r1.companyId } })) === 1, String(direta).slice(0, 200));
    let erro: string | null = null;
    try {
      await prisma.tenant.delete({ where: { id: t1.id } });
    } catch (e) {
      erro = e instanceof Error ? e.message : String(e);
    }
    check("apagar o tenant com empresa, centros e lançamento com centro funciona", erro === null, erro?.slice(0, 300));
    const sobras = await Promise.all([
      prisma.emporioCompany.count({ where: { tenant_id: t1.id } }),
      prisma.establishment.count({ where: { tenant_id: t1.id } }),
      prisma.bankAccount.count({ where: { tenant_id: t1.id } }),
      prisma.emporioCostCenter.count({ where: { tenant_id: t1.id } }),
      prisma.financialEntry.count({ where: { tenant_id: t1.id } }),
    ]);
    check("apagar o tenant leva empresa, loja, conta, centros e lançamentos: não sobra nada", sobras.every((n) => n === 0), sobras.join(","));
    if (erro === null) tenantIds.splice(tenantIds.indexOf(t1.id), 1);
    void scoped;

    // ------------------------------------------------------------------ Tarefa 3: as ROTAS de empresa
    (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
    const R = {
      companies: () => import("@/app/api/v1/emporio/companies/route"),
      company: () => import("@/app/api/v1/emporio/companies/[id]/route"),
      companyArchive: () => import("@/app/api/v1/emporio/companies/[id]/archive/route"),
      lojas: () => import("@/app/api/v1/emporio/establishments/route"),
      loja: () => import("@/app/api/v1/emporio/establishments/[id]/route"),
      contas: () => import("@/app/api/v1/emporio/bank-accounts/route"),
      conta: () => import("@/app/api/v1/emporio/bank-accounts/[id]/route"),
      pagar: () => import("@/app/api/v1/emporio/payables/pay/route"),
      transferir: () => import("@/app/api/v1/emporio/cash/transfers/route"),
      receber: () => import("@/app/api/v1/emporio/receivables/receive/route"),
    };
    const M = await mundoDeRotas(prisma, prismaForTenant, runSerializableTenantTransaction, E, "E");

    console.log("\nSeção 5: cadastro de empresa pelas rotas");
    const lista0 = await chamar(M.tok.owner, R.companies, "GET", "emporio/companies");
    check("lista com a empresa da conta: 200 e uma empresa", lista0.status === 200 && lista0.corpo.data.length === 1 && lista0.corpo.data[0].id === M.companyA, `${lista0.status} ${j(lista0.corpo)}`);
    check("a view traz as contagens (1 loja, 0 contas)", lista0.corpo.data?.[0]?.establishments_count === 1 && lista0.corpo.data?.[0]?.bank_accounts_count === 0, j(lista0.corpo.data?.[0]));
    const CNPJ_B = "11.444.777/0001-61";
    const criaB = await chamar(M.tok.owner, R.companies, "POST", "emporio/companies", { name: "Empresa B", document: CNPJ_B });
    check("cria a segunda empresa: 201", criaB.status === 201 && criaB.corpo.data?.name === "Empresa B", `${criaB.status} ${j(criaB.corpo)}`);
    const idB = String(criaB.corpo.data?.id ?? "");
    const gravadaB = await prisma.emporioCompany.findUnique({ where: { id: idB } });
    check("CNPJ com máscara é guardado sem máscara", gravadaB?.document === "11444777000161" && criaB.corpo.data?.document === "11444777000161", j(gravadaB));
    const repetido = await chamar(M.tok.owner, R.companies, "POST", "emporio/companies", { name: "Outra", document: "11444777000161" });
    check("CNPJ repetido: 409 DUPLICATE_DOCUMENT no campo document", erroDe(repetido, 409, "document", "DUPLICATE_DOCUMENT"), `${repetido.status} ${j(repetido.corpo)}`);
    const invalido = await chamar(M.tok.owner, R.companies, "POST", "emporio/companies", { name: "Outra", document: "11.444.777/0001-62" });
    check("CNPJ inválido: 422 no campo document", erroDe(invalido, 422, "document"), `${invalido.status} ${j(invalido.corpo)}`);
    const semNome = await chamar(M.tok.owner, R.companies, "POST", "emporio/companies", { name: "  " });
    check("sem nome: 422 no campo name", erroDe(semNome, 422, "name"), `${semNome.status} ${j(semNome.corpo)}`);
    const edita = await chamar(M.tok.owner, R.company, "PATCH", "emporio/companies/x", { name: "Empresa B Ltda", document: null }, idB);
    check("editar nome e limpar o CNPJ: 200", edita.status === 200 && edita.corpo.data?.name === "Empresa B Ltda" && edita.corpo.data?.document === null, `${edita.status} ${j(edita.corpo)}`);
    await chamar(M.tok.owner, R.companies, "POST", "emporio/companies", { name: "Empresa C", document: "11.222.333/0001-81" });
    const editaRepetido = await chamar(M.tok.owner, R.company, "PATCH", "emporio/companies/x", { document: "11222333000181" }, idB);
    check("editar para o CNPJ de outra empresa: 409 DUPLICATE_DOCUMENT no campo document", erroDe(editaRepetido, 409, "document", "DUPLICATE_DOCUMENT"), `${editaRepetido.status} ${j(editaRepetido.corpo)}`);
    const historico = await prisma.emporioAuditLog.findMany({ where: { tenant_id: M.tenantId, action: { in: ["empresa.criar", "empresa.editar"] } } });
    check("criar e editar gravam no Histórico", historico.some((h) => h.action === "empresa.criar") && historico.some((h) => h.action === "empresa.editar"), j(historico.map((h) => h.action)));

    console.log("\nSeção 6: empresa da loja e da conta");
    const G = await mundoDeRotas(prisma, prismaForTenant, runSerializableTenantTransaction, E, "G");
    const lojaUma = await chamar(G.tok.owner, R.lojas, "POST", "emporio/establishments", { name: "Loja nova uma empresa" });
    check("com uma empresa, a loja sem company_id grava a única", lojaUma.status === 201 && lojaUma.corpo.data?.company_id === G.companyA, `${lojaUma.status} ${j(lojaUma.corpo)}`);
    const contaUma = await chamar(G.tok.owner, R.contas, "POST", "emporio/bank-accounts", { name: "Conta uma empresa" });
    check("com uma empresa, a conta sem company_id grava a única", contaUma.status === 201 && contaUma.corpo.data?.company_id === G.companyA, `${contaUma.status} ${j(contaUma.corpo)}`);
    const critB = await chamar(G.tok.owner, R.companies, "POST", "emporio/companies", { name: "Empresa B de G" });
    const idGB = String(critB.corpo.data?.id ?? "");
    const lojaDuas = await chamar(G.tok.owner, R.lojas, "POST", "emporio/establishments", { name: "Loja sem escolher" });
    check("com duas empresas, loja sem company_id: 422 COMPANY_REQUIRED no campo company_id", erroDe(lojaDuas, 422, "company_id", "COMPANY_REQUIRED"), `${lojaDuas.status} ${j(lojaDuas.corpo)}`);
    check("a recusa não deixou loja criada", (await prisma.establishment.count({ where: { tenant_id: G.tenantId, name: "Loja sem escolher" } })) === 0);
    const contaDuas = await chamar(G.tok.owner, R.contas, "POST", "emporio/bank-accounts", { name: "Conta sem escolher" });
    check("com duas empresas, conta sem company_id: 422 COMPANY_REQUIRED no campo company_id", erroDe(contaDuas, 422, "company_id", "COMPANY_REQUIRED"), `${contaDuas.status} ${j(contaDuas.corpo)}`);
    const lojaB = await chamar(G.tok.owner, R.lojas, "POST", "emporio/establishments", { name: "Loja da B", company_id: idGB });
    check("loja com company_id da empresa B grava a B", lojaB.status === 201 && lojaB.corpo.data?.company_id === idGB, `${lojaB.status} ${j(lojaB.corpo)}`);
    const contaB = await chamar(G.tok.owner, R.contas, "POST", "emporio/bank-accounts", { name: "Conta da B", company_id: idGB });
    check("conta com company_id da empresa B grava a B", contaB.status === 201 && contaB.corpo.data?.company_id === idGB, `${contaB.status} ${j(contaB.corpo)}`);
    const idLojaUma = String(lojaUma.corpo.data?.id ?? "");
    const move = await chamar(G.tok.owner, R.loja, "PATCH", "emporio/establishments/x", { company_id: idGB }, idLojaUma);
    check("mover a loja para a empresa B grava", move.status === 200 && move.corpo.data?.company_id === idGB, `${move.status} ${j(move.corpo)}`);
    const movida = await prisma.establishment.findUnique({ where: { id: idLojaUma } });
    check("a loja movida está na B no banco", movida?.company_id === idGB);
    const fantasma = await chamar(G.tok.owner, R.loja, "PATCH", "emporio/establishments/x", { company_id: "nao-existe" }, idLojaUma);
    check("company_id que não existe: 422 no campo company_id", erroDe(fantasma, 422, "company_id"), `${fantasma.status} ${j(fantasma.corpo)}`);
    const idContaUma = String(contaUma.corpo.data?.id ?? "");
    const moveConta = await chamar(G.tok.owner, R.conta, "PATCH", "emporio/bank-accounts/x", { company_id: idGB }, idContaUma);
    check("mover a conta para a empresa B grava", moveConta.status === 200 && moveConta.corpo.data?.company_id === idGB, `${moveConta.status} ${j(moveConta.corpo)}`);
    const lojaDoGestor = await chamar(G.tok.gestor, R.loja, "PATCH", "emporio/establishments/x", { company_id: G.companyA }, idLojaUma);
    check("Gestor não muda a empresa da loja: 403", lojaDoGestor.status === 403, `${lojaDoGestor.status} ${j(lojaDoGestor.corpo)}`);

    console.log("\nSeção 7: arquivar empresa");
    const arqComLoja = await chamar(M.tok.owner, R.companyArchive, "POST", "emporio/companies/x/archive", undefined, M.companyA);
    check("empresa com loja ativa: 409 COMPANY_HAS_ESTABLISHMENTS", erroDe(arqComLoja, 409, undefined, "COMPANY_HAS_ESTABLISHMENTS"), `${arqComLoja.status} ${j(arqComLoja.corpo)}`);
    const arqSemLoja = await chamar(M.tok.owner, R.companyArchive, "POST", "emporio/companies/x/archive", undefined, idB);
    check("empresa sem loja arquiva: 200 com archived_at", arqSemLoja.status === 200 && typeof arqSemLoja.corpo.data?.archived_at === "string", `${arqSemLoja.status} ${j(arqSemLoja.corpo)}`);
    const listaAtivas = await chamar(M.tok.owner, R.companies, "GET", "emporio/companies");
    const listaTodas = await chamar(M.tok.owner, R.companies, "GET", "emporio/companies?incluir_arquivados=1");
    check("a lista esconde a arquivada, e incluir_arquivados traz", listaAtivas.corpo.data?.length === 2 && listaTodas.corpo.data?.length === 3 && !listaAtivas.corpo.data.some((e: Dado) => e.id === idB), `${listaAtivas.corpo.data?.length} ${listaTodas.corpo.data?.length}`);
    const lojaEmArquivada = await chamar(M.tok.owner, R.lojas, "POST", "emporio/establishments", { name: "Loja na arquivada", company_id: idB });
    check("loja em empresa arquivada: 422 no campo company_id", erroDe(lojaEmArquivada, 422, "company_id"), `${lojaEmArquivada.status} ${j(lojaEmArquivada.corpo)}`);
    const historicoArq = await prisma.emporioAuditLog.count({ where: { tenant_id: M.tenantId, action: "empresa.arquivar" } });
    check("arquivar grava no Histórico", historicoArq === 1, String(historicoArq));
    const idC = String((listaAtivas.corpo.data as Dado[]).find((e) => e.id !== M.companyA)?.id ?? "");
    const arqC = await chamar(M.tok.owner, R.companyArchive, "POST", "emporio/companies/x/archive", undefined, idC);
    check("arquivar a empresa C (sobra a A ativa): 200", arqC.status === 200, `${arqC.status} ${j(arqC.corpo)}`);
    await prisma.establishment.updateMany({ where: { tenant_id: M.tenantId }, data: { archived_at: new Date() } });
    const arqUltima = await chamar(M.tok.owner, R.companyArchive, "POST", "emporio/companies/x/archive", undefined, M.companyA);
    check("arquivar a última empresa ativa: 409 COMPANY_LAST_ACTIVE", erroDe(arqUltima, 409, undefined, "COMPANY_LAST_ACTIVE") && arqUltima.corpo.error.message === "A conta precisa de ao menos uma empresa ativa.", `${arqUltima.status} ${j(arqUltima.corpo)}`);
    check("a última empresa segue ativa no banco", (await prisma.emporioCompany.findUnique({ where: { id: M.companyA } }))?.archived_at === null);

    console.log("\nSeção 8: o dinheiro não atravessa empresas");
    const H = await mundoDeRotas(prisma, prismaForTenant, runSerializableTenantTransaction, E, "H");
    const criaHB = await chamar(H.tok.owner, R.companies, "POST", "emporio/companies", { name: "Empresa B de H" });
    const idHB = String(criaHB.corpo.data?.id ?? "");
    const mkConta = async (name: string, company_id: string) => {
      const r = await chamar(H.tok.owner, R.contas, "POST", "emporio/bank-accounts", { name, company_id });
      await prisma.cashMovement.create({
        data: { tenant_id: H.tenantId, bank_account_id: String(r.corpo.data?.id), direction: "entrada", origin: "implantacao", amount: 1000, occurred_at: new Date() },
      });
      return String(r.corpo.data?.id ?? "");
    };
    const cA1 = await mkConta("Conta A1", H.companyA);
    const cA2 = await mkConta("Conta A2", H.companyA);
    const cB1 = await mkConta("Conta B1", idHB);
    const lojaA = H.loja;
    const dbH = prismaForTenant(H.tenantId);
    const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
    const despesa = async (descricao: string) => {
      const r = await criarContaAvulsaAction(dbH, H.ownerAtor, { cost_center_id: await (await import("./_emporio-centro")).centroDeDespesaDeTeste(dbH), establishment_id: lojaA, description: descricao, amount: 50, due_date: new Date(), status: "pending", emporio_other_name: "Fulano" });
      if (!r.ok) throw new Error(`despesa: ${j(r)}`);
      return r.data.entry.entry_id;
    };
    const desp1 = await despesa("Conta de luz");
    const paga = (entry: string, conta: string) => chamar(H.tok.owner, R.pagar, "POST", "emporio/payables/pay", { entry_ids: [entry], from: { bank_account_id: conta } });
    const pagaB = await paga(desp1, cB1);
    check("pagar despesa da loja da empresa A com conta da B: 409 EMPRESAS_DIFERENTES", erroDe(pagaB, 409, undefined, "EMPRESAS_DIFERENTES"), `${pagaB.status} ${j(pagaB.corpo)}`);
    check(
      "C38: pagar com conta de outra empresa diz para escolher uma conta da empresa da loja (code, status e campo iguais)",
      erroDe(pagaB, 409, "from", "EMPRESAS_DIFERENTES") && pagaB.corpo?.error?.message === "Esta conta é de outra empresa. Escolha uma conta da empresa desta loja.",
      `${pagaB.status} ${j(pagaB.corpo)}`,
    );
    check("a recusa não gravou pagamento", (await prisma.financialPayment.count({ where: { tenant_id: H.tenantId } })) === 0);
    const pagaA = await paga(desp1, cA1);
    check("pagar com conta da mesma empresa passa: 201", pagaA.status === 201, `${pagaA.status} ${j(pagaA.corpo)}`);

    const transf = (de: string, para: string) =>
      chamar(H.tok.owner, R.transferir, "POST", "emporio/cash/transfers", {
        operation_key: `m137-${stamp}-${de.slice(-4)}-${para.slice(-4)}`,
        from: { bank_account_id: de },
        to: { bank_account_id: para },
        amount: 10,
      });
    const trB = await transf(cA1, cB1);
    check("transferência entre contas de empresas diferentes: 409 EMPRESAS_DIFERENTES", erroDe(trB, 409, undefined, "EMPRESAS_DIFERENTES"), `${trB.status} ${j(trB.corpo)}`);
    const trB2 = await transf(cB1, cA2);
    check("e no sentido contrário também", erroDe(trB2, 409, undefined, "EMPRESAS_DIFERENTES"), `${trB2.status} ${j(trB2.corpo)}`);
    check("as recusas não moveram dinheiro", (await prisma.cashTransfer.count({ where: { tenant_id: H.tenantId } })) === 0);
    const trA = await transf(cA1, cA2);
    check("transferência entre contas da mesma empresa passa: 201", trA.status === 201, `${trA.status} ${j(trA.corpo)}`);

    const lojaBH = await chamar(H.tok.owner, R.lojas, "POST", "emporio/establishments", { name: "Loja da B de H", company_id: idHB });
    const lojaA2 = await chamar(H.tok.owner, R.lojas, "POST", "emporio/establishments", { name: "Loja A2 de H", company_id: H.companyA });
    // Pagar pela GAVETA da loja A: a despesa da loja da empresa B recusa, a da mesma empresa passa.
    const caixaA = await prisma.cashRegister.create({ data: { tenant_id: H.tenantId, establishment_id: lojaA, number: 1 } });
    await prisma.cashMovement.create({
      data: { tenant_id: H.tenantId, establishment_id: lojaA, cash_register_id: caixaA.id, direction: "entrada", origin: "implantacao", amount: 500, occurred_at: new Date() },
    });
    const { abrirTurnoDeTeste } = await import("./_emporio-turno");
    await abrirTurnoDeTeste(dbH as Dado, H.ownerAtor, lojaA);
    const despesaDa = async (loja: string, descricao: string) => {
      const r = await criarContaAvulsaAction(dbH, H.ownerAtor, { cost_center_id: await (await import("./_emporio-centro")).centroDeDespesaDeTeste(dbH), establishment_id: loja, description: descricao, amount: 20, due_date: new Date(), status: "pending", emporio_other_name: "Fulano" });
      if (!r.ok) throw new Error(`despesa: ${j(r)}`);
      return r.data.entry.entry_id;
    };
    const dDeB = await despesaDa(String(lojaBH.corpo.data?.id), "Despesa da loja da B");
    const dDeA2 = await despesaDa(String(lojaA2.corpo.data?.id), "Despesa da loja A2");
    const pagaGaveta = (entry: string) =>
      chamar(H.tok.owner, R.pagar, "POST", "emporio/payables/pay", { entry_ids: [entry], from: { establishment_id: lojaA }, cash_register_id: caixaA.id });
    const gavB = await pagaGaveta(dDeB);
    check("pagar despesa da loja da empresa B pela gaveta da loja da A: 409 EMPRESAS_DIFERENTES no campo from", erroDe(gavB, 409, "from", "EMPRESAS_DIFERENTES"), `${gavB.status} ${j(gavB.corpo)}`);
    check(
      "a recusa pela gaveta não gravou pagamento nem saída do caixa",
      (await prisma.financialPayment.count({ where: { tenant_id: H.tenantId, entry_id: dDeB } })) === 0 &&
        (await prisma.cashMovement.count({ where: { tenant_id: H.tenantId, origin: "pagamento_despesa", cash_register_id: caixaA.id } })) === 0,
    );
    check(
      "C38: pagar com o dinheiro de loja de outra empresa diz qual dinheiro escolher (code, status e campo iguais)",
      erroDe(gavB, 409, "from", "EMPRESAS_DIFERENTES") &&
        gavB.corpo?.error?.message === "Esta loja é de outra empresa. Escolha o dinheiro de uma loja da mesma empresa da conta que está pagando ou recebendo.",
      `${gavB.status} ${j(gavB.corpo)}`,
    );
    const gavA = await pagaGaveta(dDeA2);
    check("pagar despesa de loja da mesma empresa pela gaveta passa: 201", gavA.status === 201, `${gavA.status} ${j(gavA.corpo)}`);

    await prisma.cashMovement.create({
      data: { tenant_id: H.tenantId, manager_establishment_id: lojaA, direction: "entrada", origin: "implantacao", amount: 1000, occurred_at: new Date() },
    });
    const gerencia = (de: string, para: string, n: string) =>
      chamar(H.tok.owner, R.transferir, "POST", "emporio/cash/transfers", {
        operation_key: `m137-ger-${stamp}-${n}`, from: { manager_establishment_id: de }, to: { manager_establishment_id: para }, amount: 10,
      });
    const gerB = await gerencia(lojaA, String(lojaBH.corpo.data?.id), "b");
    check("gerência x gerência de empresas diferentes: 409 EMPRESAS_DIFERENTES", erroDe(gerB, 409, undefined, "EMPRESAS_DIFERENTES"), `${gerB.status} ${j(gerB.corpo)}`);
    const gerContaB = await chamar(H.tok.owner, R.transferir, "POST", "emporio/cash/transfers", {
      operation_key: `m137-ger-${stamp}-cb`, from: { manager_establishment_id: lojaA }, to: { bank_account_id: cB1 }, amount: 10,
    });
    check("gerência da loja A para conta da B: 409 EMPRESAS_DIFERENTES", erroDe(gerContaB, 409, undefined, "EMPRESAS_DIFERENTES"), `${gerContaB.status} ${j(gerContaB.corpo)}`);
    const gerA = await gerencia(lojaA, String(lojaA2.corpo.data?.id), "a");
    check("gerência x gerência da mesma empresa passa: 201", gerA.status === 201, `${gerA.status} ${j(gerA.corpo)}`);

    const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: H.tenantId, name: "Cliente H" } });
    const venda = await prisma.emporioSale.create({
      data: { tenant_id: H.tenantId, establishment_id: lojaA, operation_key: `m137-venda-${stamp}`, number: 1, customer_id: cliente.id, sold_at: new Date(), net_amount: 100 },
    });
    await prisma.financialEntry.create({
      data: {
        tenant_id: H.tenantId, entry_type: "income", category: "Vendas do Empório", amount: 100, related_module: "emporio",
        related_id: venda.id, status: "pending", establishment_id: lojaA, emporio_customer_id: cliente.id,
      },
    });
    const recebe = (conta: string, n: string) =>
      chamar(H.tok.owner, R.receber, "POST", "emporio/receivables/receive", {
        operation_key: `m137-rec-${stamp}-${n}`, customer_id: cliente.id, establishment_id: lojaA, amount: 10, kind: "pix", bank_account_id: conta,
      });
    const recB = await recebe(cB1, "b");
    check("fiado por PIX em conta de outra empresa: 409 EMPRESAS_DIFERENTES no campo bank_account_id", erroDe(recB, 409, "bank_account_id", "EMPRESAS_DIFERENTES"), `${recB.status} ${j(recB.corpo)}`);
    check("a recusa não gravou recebimento", (await prisma.cashMovement.count({ where: { tenant_id: H.tenantId, origin: "recebimento_fiado" } })) === 0);
    const recA = await recebe(cA1, "a");
    check("fiado por PIX em conta da mesma empresa passa: 201", recA.status === 201, `${recA.status} ${j(recA.corpo)}`);

    console.log("\nSeção 9: permissão e isolamento");
    const gestorCria = await chamar(H.tok.gestor, R.companies, "POST", "emporio/companies", { name: "Do gestor" });
    check("Gestor não cria empresa: 403", gestorCria.status === 403, `${gestorCria.status} ${j(gestorCria.corpo)}`);
    const finCria = await chamar(H.tok.financeiro, R.companies, "POST", "emporio/companies", { name: "Do financeiro" });
    check("Financeiro não cria empresa: 403", finCria.status === 403, `${finCria.status} ${j(finCria.corpo)}`);
    const finEdita = await chamar(H.tok.financeiro, R.company, "PATCH", "emporio/companies/x", { name: "Mudou" }, idHB);
    check("Financeiro não edita empresa: 403", finEdita.status === 403, `${finEdita.status} ${j(finEdita.corpo)}`);
    const finArquiva = await chamar(H.tok.financeiro, R.companyArchive, "POST", "emporio/companies/x/archive", undefined, idHB);
    check("Financeiro não arquiva empresa: 403", finArquiva.status === 403, `${finArquiva.status} ${j(finArquiva.corpo)}`);
    const finLe = await chamar(H.tok.financeiro, R.companies, "GET", "emporio/companies");
    check("Financeiro lê a lista: 200", finLe.status === 200 && finLe.corpo.data.length === 2, `${finLe.status} ${j(finLe.corpo)}`);
    const finMudaEmpresa = await chamar(H.tok.financeiro, R.conta, "PATCH", "emporio/bank-accounts/x", { company_id: idHB }, cA2);
    check("Financeiro não muda a empresa da conta: 403", finMudaEmpresa.status === 403, `${finMudaEmpresa.status} ${j(finMudaEmpresa.corpo)}`);
    check("a conta segue na empresa de antes", (await prisma.bankAccount.findUnique({ where: { id: cA2 } }))?.company_id === H.companyA);
    const finMudaNome = await chamar(H.tok.financeiro, R.conta, "PATCH", "emporio/bank-accounts/x", { name: "Conta A2 renomeada" }, cA2);
    check("Financeiro segue editando o resto da conta: 200", finMudaNome.status === 200 && finMudaNome.corpo.data?.name === "Conta A2 renomeada", `${finMudaNome.status} ${j(finMudaNome.corpo)}`);
    const finMesmaEmpresa = await chamar(H.tok.financeiro, R.conta, "PATCH", "emporio/bank-accounts/x", { company_id: H.companyA, bank: "Banco X" }, cA2);
    check("Financeiro reenviando a mesma empresa: 200", finMesmaEmpresa.status === 200, `${finMesmaEmpresa.status} ${j(finMesmaEmpresa.corpo)}`);
    const { papelDeFixture } = await import("./_emporio-papel");
    const bcryptG = (await import("bcryptjs")).default;
    const gerente = await prisma.user.create({
      data: { tenant_id: H.tenantId, name: "M137 gerente", email: `m137-H-ger-${stamp}@teste.local`, password_hash: await bcryptG.hash(SENHA, 4), role: "ADMIN", ...papelDeFixture("ADMIN") },
    });
    const rotaTokG = await import("@/app/api/v1/auth/token/route");
    const tokGerente = String(
      ((await (await rotaTokG.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: gerente.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const gerMuda = await chamar(tokGerente, R.conta, "PATCH", "emporio/bank-accounts/x", { company_id: idHB }, cA2);
    check("Gerente geral muda a empresa da conta: 200", gerMuda.status === 200 && gerMuda.corpo.data?.company_id === idHB, `${gerMuda.status} ${j(gerMuda.corpo)}`);
    const gestorLe = await chamar(H.tok.gestor, R.companies, "GET", "emporio/companies");
    check("Gestor não lê a lista: 403", gestorLe.status === 403, `${gestorLe.status} ${j(gestorLe.corpo)}`);
    const deFora = await chamar(G.tok.owner, R.companies, "GET", "emporio/companies?incluir_arquivados=1");
    check("outro tenant não vê as empresas de H", !j(deFora.corpo).includes(idHB) && !j(deFora.corpo).includes(H.companyA), j(deFora.corpo).slice(0, 200));
    const foraEdita = await chamar(G.tok.owner, R.company, "PATCH", "emporio/companies/x", { name: "Invasor" }, idHB);
    check("outro tenant edita empresa de H: 404", foraEdita.status === 404, `${foraEdita.status} ${j(foraEdita.corpo)}`);
    const foraArquiva = await chamar(G.tok.owner, R.companyArchive, "POST", "emporio/companies/x/archive", undefined, idHB);
    check("outro tenant arquiva empresa de H: 404", foraArquiva.status === 404, `${foraArquiva.status} ${j(foraArquiva.corpo)}`);
    const foraLoja = await chamar(G.tok.owner, R.lojas, "POST", "emporio/establishments", { name: "Loja invasora", company_id: idHB });
    check("outro tenant cria loja na empresa de H: 422 no campo company_id", erroDe(foraLoja, 422, "company_id"), `${foraLoja.status} ${j(foraLoja.corpo)}`);
    const intacta = await prisma.emporioCompany.findUnique({ where: { id: idHB } });
    check("a empresa de H segue intacta", intacta?.name === "Empresa B de H" && intacta.archived_at === null);

    console.log("\nSeção 10: conta nova, sem empresa nem loja (company_id é obrigatório)");
    for (const [rotuloN, primeiro] of [["N1", "loja"], ["N2", "conta"]] as const) {
      const N = await donoSemNada(prisma, rotuloN);
      const antes = await prisma.emporioCompany.count({ where: { tenant_id: N.tenantId } });
      check(`${rotuloN}: parte sem empresa, loja nem conta`, antes === 0 && (await prisma.establishment.count({ where: { tenant_id: N.tenantId } })) === 0);
      const r1 =
        primeiro === "loja"
          ? await chamar(N.tok, R.lojas, "POST", "emporio/establishments", { name: "Primeira loja" })
          : await chamar(N.tok, R.contas, "POST", "emporio/bank-accounts", { name: "Primeira conta" });
      const empresasN = await prisma.emporioCompany.findMany({ where: { tenant_id: N.tenantId } });
      check(`${rotuloN}: a primeira ${primeiro} nasce (201) com a empresa única criada`, r1.status === 201 && empresasN.length === 1 && r1.corpo.data?.company_id === empresasN[0].id, `${r1.status} ${j(r1.corpo)}`);
      const r2 =
        primeiro === "loja"
          ? await chamar(N.tok, R.contas, "POST", "emporio/bank-accounts", { name: "Primeira conta" })
          : await chamar(N.tok, R.lojas, "POST", "emporio/establishments", { name: "Primeira loja" });
      check(`${rotuloN}: a segunda (${primeiro === "loja" ? "conta" : "loja"}) usa a mesma empresa, sem criar outra`, r2.status === 201 && r2.corpo.data?.company_id === empresasN[0]?.id && (await prisma.emporioCompany.count({ where: { tenant_id: N.tenantId } })) === 1, `${r2.status} ${j(r2.corpo)}`);
      const banco = await prisma.bankAccount.findMany({ where: { tenant_id: N.tenantId } });
      const lojasN = await prisma.establishment.findMany({ where: { tenant_id: N.tenantId } });
      check(`${rotuloN}: no banco, loja e conta saem com empresa`, banco.length === 1 && lojasN.length === 1 && banco[0].company_id === empresasN[0]?.id && lojasN[0].company_id === empresasN[0]?.id);
      const centrosN = await prisma.emporioCostCenter.count({ where: { tenant_id: N.tenantId } });
      check(`${rotuloN}: a estrutura de centros nasce junto (17)`, centrosN === 17, String(centrosN));
    }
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const SENHA = "SenhaForte#2026";

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  let m: Dado;
  try {
    m = await rota();
  } catch (e) {
    return { status: 0, corpo: { import_error: e instanceof Error ? e.message.slice(0, 120) : String(e) } };
  }
  if (typeof m[metodo] !== "function") return { status: 0, corpo: { sem_metodo: metodo } };
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

/** Uma conta recém-nascida: só o dono (com token) e o recurso do Empório. Sem empresa, loja ou conta bancária. */
async function donoSemNada(prisma: Dado, rotulo: string) {
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const t = await novoTenant(`S${rotulo}`, `M137S${rotulo}${stamp}`.slice(0, 14));
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const u = await prisma.user.create({
    data: { tenant_id: t.id, name: `M137 ${rotulo}`, email: `m137-${rotulo}-${stamp}@teste.local`, password_hash: await bcrypt.hash(SENHA, 4), role: "OWNER" },
  });
  const tok = String(
    ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "",
  );
  return { tenantId: t.id as string, tok };
}

/** Uma conta com estrutura pronta (uma empresa, uma loja), dono, gestor e financeiro com token. */
async function mundoDeRotas(
  prisma: Dado,
  prismaForTenant: Dado,
  runSerializableTenantTransaction: Dado,
  E: Dado,
  rotulo: string,
) {
  const { papelFinanceiro } = await import("./_emporio-papel");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const t = await novoTenant(`R${rotulo}`, `M137R${rotulo}${stamp}`.slice(0, 14));
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const db = prismaForTenant(t.id);
  const { companyId } = await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
  const loja = await prisma.establishment.create({ data: { tenant_id: t.id, company_id: companyId, name: `Loja ${rotulo}` } });
  const mk = async (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
    prisma.user.create({
      data: { tenant_id: t.id, name: `M137 ${suf}`, email: `m137-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra },
    });
  const owner = await mk("own", "OWNER");
  const gestor = await mk("gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const financeiro = await mk("fin", "OPERADOR", papelFinanceiro());
  await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestor.id, establishment_id: loja.id } });
  const token = async (u: { email: string }) =>
    String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
  return {
    tenantId: t.id as string,
    companyA: companyId as string,
    loja: loja.id as string,
    ownerAtor: { id: owner.id as string, role: "OWNER" as const },
    tok: { owner: await token(owner), gestor: await token(gestor), financeiro: await token(financeiro) },
  };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
