import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M164: Módulo 39 (Empório), Entrega 4c-1b, Task 1: código de texto do centro de custo (C62), natureza
 * "Tributária sobre resultado" (C63) e nó de sistema que mora dentro de um grupo (C64).
 * Roda: `npm run test:m164`
 *
 * Tudo pelas ROTAS (Request construído, token pela rota de autenticação).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏷️ M164: Módulo 39 (Empório), Entrega 4c-1b: código do centro, natureza nova, nó de sistema que se move\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const SENHA = "SenhaForte#2026";
const j = (x: unknown) => JSON.stringify(x);

async function main() {
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const { rotuloDoCentro } = await import("@/lib/emporio/centros");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const R = {
    lista: () => import("@/app/api/v1/emporio/cost-centers/route"),
    um: () => import("@/app/api/v1/emporio/cost-centers/[id]/route"),
    mover: () => import("@/app/api/v1/emporio/cost-centers/[id]/move/route"),
    ativo: () => import("@/app/api/v1/emporio/cost-centers/[id]/active/route"),
    classif: () => import("@/app/api/v1/emporio/cost-centers/[id]/classification/route"),
    excecao: () => import("@/app/api/v1/emporio/payables/[id]/classification-override/route"),
  };

  try {
    const A = await mundo(prisma, prismaForTenant, runSerializableTenantTransaction, E, "A");
    const B = await mundo(prisma, prismaForTenant, runSerializableTenantTransaction, E, "B");
    const O = A.token;
    const arvore = async (tok = O) => (await chamar(tok, R.lista, "GET", "emporio/cost-centers")).corpo.data as Dado[];
    const porNome = (l: Dado[], nome: string) => l.find((c) => c.name === nome) as Dado;
    const criar = (name: string, parent_id: string, tok = O) => chamar(tok, R.lista, "POST", "emporio/cost-centers", { name, parent_id });
    const editar = (id: string, corpo: Dado, tok = O) => chamar(tok, R.um, "PATCH", "emporio/cost-centers/x", corpo, id);
    const mover = (id: string, parent_id: string) => chamar(O, R.mover, "POST", "emporio/cost-centers/x/move", { parent_id }, id);

    const l0 = await arvore();
    const raizD = porNome(l0, "Despesas");
    const frete = porNome(l0, "Frete de entrega");
    const tarifas = porNome(l0, "Tarifas bancárias");
    check("conta sem código: nenhum centro tem code_label", l0.every((c) => c.code_label === null));

    console.log("Seção 1: o código (C62)");
    const g1 = (await criar("Pessoal", raizD.id)).corpo.data;
    const g2 = (await criar("Salários", g1.id)).corpo.data;
    const ed1 = await editar(g2.id, { code_label: "  01.01.03  " });
    check("codigo_grava_e_aparece_na_arvore: grava sem espaço nas pontas e a árvore devolve", ed1.status === 200 && ed1.corpo.data.code_label === "01.01.03" && porNome(await arvore(), "Salários").code_label === "01.01.03", j(ed1.corpo));
    check("o número automático não mudou", ed1.corpo.data.code === g2.code);
    check("o Histórico mostra a mudança do código", (await prisma.emporioAuditLog.count({ where: { tenant_id: A.tenantId, action: "centro_de_custo.editar", target_id: g2.id } })) === 1);
    const rep = await editar(g1.id, { code_label: "01.01.03" });
    check(
      "codigo_repetido_na_conta_recusa_CODE_TAKEN_field_code_label",
      rep.status === 409 && rep.corpo.error?.code === "CODE_TAKEN" && rep.corpo.error?.field === "code_label" && rep.corpo.error?.message === "Já existe um centro de custo com o código 01.01.03.",
      j(rep.corpo),
    );
    check("o repetido não gravou", (await prisma.emporioCostCenter.findUniqueOrThrow({ where: { id: g1.id } })).code_label === null);
    const mesmo = await editar(g2.id, { code_label: "01.01.03", name: "Salários e encargos" });
    check("regravar o próprio código no mesmo centro vale", mesmo.status === 200, j(mesmo.corpo));
    const longo = await editar(g1.id, { code_label: "X".repeat(21) });
    check("código com 21 caracteres: 422 no campo code_label", longo.status === 422 && longo.corpo.error?.field === "code_label" && longo.corpo.error?.message === "O código tem no máximo 20 caracteres.", j(longo.corpo));
    check("código com 20 caracteres vale", (await editar(g1.id, { code_label: "Y".repeat(20) })).status === 200);
    const vazio = await editar(g1.id, { code_label: "   " });
    check("codigo_vazio_grava_nulo", vazio.status === 200 && vazio.corpo.data.code_label === null, j(vazio.corpo));
    const vazio2 = await editar(g2.id, { code_label: null });
    check("null também limpa, e dois centros sem código convivem", vazio2.status === 200 && vazio2.corpo.data.code_label === null && (await prisma.emporioCostCenter.count({ where: { tenant_id: A.tenantId, code_label: null } })) > 2);
    await editar(g2.id, { code_label: "01.01.03" });

    const lB = await arvore(B.token);
    const idB = porNome(lB, "Despesas").id as string;
    const filhoB = (await criar("Outro Pessoal", idB, B.token)).corpo.data;
    const edB = await editar(filhoB.id, { code_label: "01.01.03" }, B.token);
    check("codigo_igual_em_outro_tenant_vale", edB.status === 200 && edB.corpo.data.code_label === "01.01.03", j(edB.corpo));

    check(
      "conta_sem_codigo_mostra_o_rotulo_de_hoje",
      rotuloDoCentro({ code_label: null, name: "Frete de entrega" }) === "Frete de entrega" && rotuloDoCentro({ code_label: "04.01.01", name: "Frete" }) === "04.01.01 Frete",
    );

    const { rotuloComNumero } = await import("@/lib/emporio/centros");
    check(
      "onde a tela mostrava número e nome: sem código fica igual a hoje, com código vira o rótulo",
      rotuloComNumero({ code: 15, code_label: null, name: "Aluguel" }) === "15 Aluguel" && rotuloComNumero({ code: 15, code_label: "06.01", name: "Aluguel" }) === "06.01 Aluguel",
    );

    console.log("\nSeção 2: natureza tributária sobre resultado (C63)");
    const folhaImposto = (await criar("IRPJ", g1.id)).corpo.data;
    // O dia de Brasília: das 21h à meia-noite o dia UTC já é o seguinte, e a classificação ainda não valeria.
    const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const cls = await chamar(O, R.classif, "PUT", "emporio/cost-centers/x/classification", { valid_from: hoje, nature: "tributaria_resultado" }, folhaImposto.id);
    check("a classificação aceita a natureza nova e a view devolve", cls.status === 200 && cls.corpo.data.classification?.nature === "tributaria_resultado", j(cls.corpo));
    const ruim = await chamar(O, R.classif, "PUT", "emporio/cost-centers/x/classification", { valid_from: hoje, nature: "outra" }, folhaImposto.id);
    check("natureza desconhecida: 422 no campo nature", ruim.status === 422 && ruim.corpo.error?.field === "nature", j(ruim.corpo));
    const lanc = await prisma.financialEntry.create({
      data: { tenant_id: A.tenantId, entry_type: "expense", category: "Imposto", amount: 100, related_module: "emporio", emporio_cost_center_id: folhaImposto.id },
    });
    const exc = await chamar(O, R.excecao, "PUT", "emporio/payables/x/classification-override", { nature: "tributaria_resultado", reason: "IRPJ do trimestre" }, lanc.id);
    const gravado = await prisma.financialEntry.findUniqueOrThrow({ where: { id: lanc.id } });
    check(
      "natureza_tributaria_resultado_na_classificacao_e_na_excecao",
      exc.status === 200 && exc.corpo.data.nature === "tributaria_resultado" && gravado.emporio_override_nature === "tributaria_resultado",
      j(exc.corpo),
    );

    console.log("\nSeção 3: nó de sistema dentro de um grupo (C64)");
    const logistica = (await criar("Logística", raizD.id)).corpo.data;
    const gasto = await prisma.financialEntry.create({
      data: { tenant_id: A.tenantId, entry_type: "expense", category: "Frete de entrega", amount: 50, related_module: "emporio", emporio_cost_center_id: frete.id },
    });
    const m1 = await mover(frete.id, logistica.id);
    const freteDepois = await prisma.emporioCostCenter.findUniqueOrThrow({ where: { id: frete.id } });
    const gastoDepois = await prisma.financialEntry.findUniqueOrThrow({ where: { id: gasto.id } });
    check(
      "no_de_sistema_move_para_dentro_de_um_grupo_e_os_lancamentos_seguem",
      m1.status === 200 && freteDepois.parent_id === logistica.id && freteDepois.system_key === "frete" && gastoDepois.emporio_cost_center_id === frete.id,
      j(m1.corpo),
    );
    const idDoSistema = await runSerializableTenantTransaction(prismaForTenant(A.tenantId), (tx: Dado) => E.idDoCentroDeSistema(tx, "frete"));
    check("quem lança pelo system_key ainda acha o nó movido", idDoSistema === frete.id);
    const volta = await mover(frete.id, raizD.id);
    check("o nó de sistema volta para a raiz", volta.status === 200 && volta.corpo.data.parent_id === raizD.id, j(volta.corpo));
    await mover(frete.id, logistica.id);
    const inat = await chamar(O, R.ativo, "PUT", "emporio/cost-centers/x/active", { active: false }, frete.id);
    check("no_de_sistema_continua_sem_inativar_e_sem_receber_subcentro: não inativa, mesmo dentro do grupo", inat.status === 409 && inat.corpo.error?.code === "SYSTEM_NODE", j(inat.corpo));
    const inatGrupo = await chamar(O, R.ativo, "PUT", "emporio/cost-centers/x/active", { active: false }, logistica.id);
    const grupoDepois = await prisma.emporioCostCenter.findUniqueOrThrow({ where: { id: logistica.id } });
    const freteAtivo = await prisma.emporioCostCenter.findUniqueOrThrow({ where: { id: frete.id } });
    check(
      "inativar o grupo que contém um nó de sistema recusa SYSTEM_NODE no campo active, sem gravar nada",
      inatGrupo.status === 409 && inatGrupo.corpo.error?.code === "SYSTEM_NODE" && inatGrupo.corpo.error?.field === "active" &&
        inatGrupo.corpo.error?.message === "Dentro deste centro está o centro do sistema Frete de entrega: mova-o para fora antes de inativar." &&
        grupoDepois.active === true && freteAtivo.active === true,
      j(inatGrupo.corpo),
    );
    const filho = await criar("Filho do frete", frete.id);
    check("e não recebe subcentro", filho.status === 409 && filho.corpo.error?.code === "SYSTEM_NODE" && filho.corpo.error?.field === "parent_id", j(filho.corpo));
    const paraSistema = await mover(tarifas.id, frete.id);
    check("mover um nó de sistema para dentro de outro: 409 SYSTEM_NODE", paraSistema.status === 409 && paraSistema.corpo.error?.code === "SYSTEM_NODE", j(paraSistema.corpo));
    const receita = porNome(await arvore(), "Receitas");
    const tipo = await mover(frete.id, receita.id);
    check("o tipo continua valendo: despesa não vai para Receitas", tipo.status === 409 && tipo.corpo.error?.code === "TYPE_MISMATCH", j(tipo.corpo));
    const raiz = await mover(raizD.id, logistica.id);
    check("raiz_continua_sem_mover", raiz.status === 409 && raiz.corpo.error?.code === "SYSTEM_NODE", j(raiz.corpo));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M164 (Módulo 39, Empório): código do centro, natureza nova e nó de sistema passaram." : `\n❌ M164 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH" | "PUT", url: string, corpo?: unknown, id?: string): Promise<Resp> {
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

/** Uma conta com a estrutura pronta e o dono com token. */
async function mundo(prisma: Dado, prismaForTenant: Dado, runSerializableTenantTransaction: Dado, E: Dado, rotulo: string) {
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const t = await prisma.tenant.create({
    data: { name: `M164 ${rotulo} ${stamp}`, document: `M164${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.establishment.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: `Loja ${rotulo}` } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  await runSerializableTenantTransaction(prismaForTenant(t.id), (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
  const owner = await prisma.user.create({
    data: { tenant_id: t.id, name: `M164 own`, email: `m164-${rotulo}-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
  });
  const token = String(
    ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "",
  );
  return { tenantId: t.id as string, token };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
