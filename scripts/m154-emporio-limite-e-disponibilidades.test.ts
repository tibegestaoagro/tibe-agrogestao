import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M154: Módulo 39 (Empório), Documento Mestre, Entrega 4a, Tarefa 5: o limite bancário (C34), as disponibilidades
 * (C35) e a lista de transferências.
 * Roda: `npm run test:m154`
 *
 * O que está sob prova passa pelas ROTAS (Request construído com token); as fixtures usam prisma. O saldo é sempre a
 * soma dos movimentos: o "usado" nunca é gravado, e o teste confere que nenhuma coluna de saldo existe no limite.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏦 M154: Módulo 39 (Empório), Entrega 4a: limite bancário, disponibilidades e lista de transferências\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado; texto: string; tipo: string };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);
let seq = 0;
const chave = (p: string) => `m154-${p}-${stamp}-${(seq += 1)}`;
const sp = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
const hojeStr = sp.format(new Date());
const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH", url: string, corpo?: unknown, params?: Record<string, string>): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, params ? { params: Promise.resolve(params) } : undefined));
  const texto = await res.text();
  let json: Dado = {};
  try {
    json = JSON.parse(texto);
  } catch {
    // CSV
  }
  return { status: res.status, corpo: json, texto, tipo: res.headers.get("content-type") ?? "" };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = {
    limites: () => import("@/app/api/v1/emporio/bank-accounts/[id]/limits/route"),
    limite: () => import("@/app/api/v1/emporio/bank-accounts/[id]/limits/[limitId]/route"),
    disponibilidades: () => import("@/app/api/v1/emporio/finance/availability/route"),
    transferir: () => import("@/app/api/v1/emporio/cash/transfers/route"),
    estornar: () => import("@/app/api/v1/emporio/cash/transfers/[id]/reverse/route"),
    direto: () => import("@/app/api/v1/emporio/direct-entries/route"),
  };

  try {
    // ------------------------------------------------------------------ mundo
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M154 ${nome} ${stamp}`, document: `M154${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const empresa1 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 1 M154" } });
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M154" } });
    const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M154" } });
    const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja A M154", company_id: empresa1.id } });
    const lojaX = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja X M154", company_id: empresa2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M154 own", email: `m154-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, ...extra } });
    const mkConta = async (n: string, empresaId: string, saldo: number) => {
      const c = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M154 ${n} ${stamp}`, company_id: empresaId } });
      if (saldo > 0) await mov({ bank_account_id: c.id, direction: "entrada", amount: saldo, origin: "implantacao", occurred_at: new Date() });
      if (saldo < 0) await mov({ bank_account_id: c.id, direction: "saida", amount: -saldo, origin: "pagamento_despesa", occurred_at: new Date() });
      return c;
    };
    const somar = async (onde: Dado) => {
      const ms = (await P.cashMovement.findMany({ where: onde })) as Dado[];
      return ms.reduce((s, m) => s + (m.direction === "entrada" ? 1 : -1) * Math.round(Number(m.amount) * 100), 0) / 100;
    };
    const saldoConta = (id: string) => somar({ bank_account_id: id });
    const contarMov = () => P.cashMovement.count({ where: { tenant_id: t.id } });

    const limites = (conta: string) => chamar(tok, R.limites, "GET", `emporio/bank-accounts/${conta}/limits`, undefined, { id: conta });
    const criarLimite = (conta: string, corpo: Dado) => chamar(tok, R.limites, "POST", `emporio/bank-accounts/${conta}/limits`, corpo, { id: conta });
    const mudarLimite = (conta: string, id: string, corpo: Dado) => chamar(tok, R.limite, "PATCH", `emporio/bank-accounts/${conta}/limits/${id}`, corpo, { id: conta, limitId: id });
    const disponibilidades = (qs = "") => chamar(tok, R.disponibilidades, "GET", `emporio/finance/availability${qs}`);

    const contaL = await mkConta("conta L", empresa1.id, 0);
    const outroTenantConta = await prisma.bankAccount.create({ data: { tenant_id: tB.id, name: `M154 conta B ${stamp}`, company_id: empresaB.id } });

    // ------------------------------------------------------------------ seção 1: o limite
    console.log("1. o limite bancário");
    const l1 = await criarLimite(contaL.id, { amount: 1000, starts_on: somarDias(hojeStr, -60), ends_on: somarDias(hojeStr, -31), monthly_rate: 8.5, notes: "Cheque especial antigo" });
    check("limite criado: 201, com valor, vigência, taxa e status encerrado", l1.status === 201 && l1.corpo?.data?.amount === 1000 && l1.corpo.data.monthly_rate === 8.5 && l1.corpo.data.status === "encerrado", j(l1.corpo));
    const sobre1 = await criarLimite(contaL.id, { amount: 500, starts_on: somarDias(hojeStr, -40), ends_on: somarDias(hojeStr, -20) });
    check("limite_sobreposto_recusa_LIMIT_OVERLAP: o intervalo cruza o anterior: 409 em starts_on", erroDe(sobre1, 409, "starts_on", "LIMIT_OVERLAP"), j(sobre1.corpo));
    const colado = await criarLimite(contaL.id, { amount: 300, starts_on: somarDias(hojeStr, -31) });
    check("começar no último dia do anterior também cruza", erroDe(colado, 409, "starts_on", "LIMIT_OVERLAP"), j(colado.corpo));
    const l2 = await criarLimite(contaL.id, { amount: 2000, starts_on: somarDias(hojeStr, -30) });
    check("o dia seguinte ao fim do anterior vale; sem fim é um intervalo aberto, vigente", l2.status === 201 && l2.corpo?.data?.ends_on === null && l2.corpo.data.status === "vigente", j(l2.corpo));
    const futuroCruza = await criarLimite(contaL.id, { amount: 50, starts_on: somarDias(hojeStr, 90), ends_on: somarDias(hojeStr, 120) });
    check("um limite sem fim cobre o futuro: criar outro adiante recusa LIMIT_OVERLAP", erroDe(futuroCruza, 409, "starts_on", "LIMIT_OVERLAP"), j(futuroCruza.corpo));
    const semValor = await criarLimite(contaL.id, { amount: 0, starts_on: somarDias(hojeStr, 200) });
    check("valor zero recusa 422 em amount", erroDe(semValor, 422, "amount"), j(semValor.corpo));
    const fimAntes = await criarLimite(contaL.id, { amount: 10, starts_on: somarDias(hojeStr, 200), ends_on: somarDias(hojeStr, 190) });
    check("fim antes do início recusa 422 em ends_on", erroDe(fimAntes, 422, "ends_on"), j(fimAntes.corpo));
    const semInicio = await criarLimite(contaL.id, { amount: 10 });
    check("sem início recusa 422 em starts_on", erroDe(semInicio, 422, "starts_on"), j(semInicio.corpo));

    const lista = await limites(contaL.id);
    check("listar: o vigente primeiro, depois o encerrado", lista.status === 200 && lista.corpo.data.length === 2 && lista.corpo.data[0].id === l2.corpo.data.id && lista.corpo.data[1].status === "encerrado", j(lista.corpo));

    const editou = await mudarLimite(contaL.id, l2.corpo.data.id, { amount: 2500, notes: "Renegociado" });
    check("editar o valor e a observação: 200", editou.status === 200 && editou.corpo.data.amount === 2500 && editou.corpo.data.notes === "Renegociado", j(editou.corpo));
    const editaSobre = await mudarLimite(contaL.id, l2.corpo.data.id, { starts_on: somarDias(hojeStr, -45) });
    check("editar a vigência para cruzar o outro limite recusa LIMIT_OVERLAP", erroDe(editaSobre, 409, "starts_on", "LIMIT_OVERLAP"), j(editaSobre.corpo));
    const encerrou = await mudarLimite(contaL.id, l2.corpo.data.id, { encerrar: true });
    check("encerrar sem data: o fim é hoje e o limite segue na lista", encerrou.status === 200 && encerrou.corpo.data.ends_on === hojeStr && encerrou.corpo.data.status === "vigente", j(encerrou.corpo));
    const encerrarComCampo = await mudarLimite(contaL.id, l2.corpo.data.id, { encerrar: true, amount: 1 });
    check("encerrar misturado com outro campo recusa 422 em encerrar", erroDe(encerrarComCampo, 422, "encerrar"), j(encerrarComCampo.corpo));
    const l3 = await criarLimite(contaL.id, { amount: 700, starts_on: somarDias(hojeStr, 1) });
    check("depois de encerrado hoje, um novo a partir de amanhã vale (futuro)", l3.status === 201 && l3.corpo.data.status === "futuro", j(l3.corpo));
    const encerraFuturo = await mudarLimite(contaL.id, l3.corpo.data.id, { encerrar: true });
    check(
      "encerrar um limite que ainda não começou recusa 422 em ends_on dizendo para mudar a data de início",
      erroDe(encerraFuturo, 422, "ends_on") && /ainda não começou/.test(encerraFuturo.corpo?.error?.message ?? "") && /data de início/.test(encerraFuturo.corpo?.error?.message ?? ""),
      j(encerraFuturo.corpo),
    );
    const fimNoPassado = await mudarLimite(contaL.id, l2.corpo.data.id, { encerrar: true, ends_on: somarDias(hojeStr, -100) });
    check("encerrar com fim antes do início recusa 422 em ends_on", erroDe(fimNoPassado, 422, "ends_on"), j(fimNoPassado.corpo));
    check("não existe apagar: a rota do limite não tem DELETE", !("DELETE" in (await R.limite())));

    // tenant
    const alheia = await limites(outroTenantConta.id);
    const alheiaPost = await criarLimite(outroTenantConta.id, { amount: 10, starts_on: hojeStr });
    const naoExiste = await limites("nao-existe");
    check("limite_de_conta_de_outro_tenant_404: GET e POST na conta de outro tenant e conta inexistente: 404 em bank_account_id", erroDe(alheia, 404, "bank_account_id") && erroDe(alheiaPost, 404, "bank_account_id") && erroDe(naoExiste, 404, "bank_account_id"), j([alheia.corpo, alheiaPost.corpo]));
    const limiteDeOutra = await mudarLimite(outroTenantConta.id, l2.corpo.data.id, { amount: 1 });
    const limiteTrocado = await mudarLimite(contaL.id, "nao-existe", { amount: 1 });
    check("PATCH com a conta de outro tenant ou com o limite de outra conta: 404", limiteDeOutra.status === 404 && limiteTrocado.status === 404, j([limiteDeOutra.status, limiteTrocado.status]));
    check("nada foi gravado na conta de outro tenant", (await P.emporioBankLimit.count({ where: { bank_account_id: outroTenantConta.id } })) === 0);
    check("o limite não guarda saldo nem 'usado': só valor, vigência, taxa e observação", !Object.keys((await P.emporioBankLimit.findFirst({ where: { id: l2.corpo.data.id } })) ?? {}).some((c) => /used|usado|balance|saldo/i.test(c)));

    // histórico
    const h = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_type: "limite_bancario" } })) as Dado[];
    const acoes = (id: string) => h.filter((x) => x.target_id === id).map((x) => x.action);
    check(
      "historico_do_limite: criar, editar e encerrar têm cada um a sua linha",
      acoes(l2.corpo.data.id).includes("limite_bancario.criar") && acoes(l2.corpo.data.id).includes("limite_bancario.editar") && acoes(l2.corpo.data.id).includes("limite_bancario.encerrar"),
      j(h.map((x) => [x.action, x.target_id])),
    );
    const linhaEditar = h.find((x) => x.action === "limite_bancario.editar");
    check("a linha de editar traz o que mudou (valor e observação)", Array.isArray(linhaEditar?.changes) && linhaEditar.changes.some((c: Dado) => c.campo === "Valor" && c.antes === 2000 && c.depois === 2500), j(linhaEditar?.changes));
    check("e as recusas não deixaram linha (3 limites criados, 1 editado, 1 encerrado = 5 linhas)", h.length === 5, String(h.length));

    // ------------------------------------------------------------------ seção 2: as disponibilidades
    console.log("\n2. as disponibilidades");
    // Empresa 1: A +500, B -30 (limite 100), C -150 (limite 100), D -20 (nunca teve), E -20 (limite vencido), F +10 (limite 50),
    //            G -10 (só tem limite futuro), gerência da loja A +300.  Empresa 2: H +70, I -40.
    const cA = await mkConta("A", empresa1.id, 500);
    const cB = await mkConta("B", empresa1.id, -30);
    const cC = await mkConta("C", empresa1.id, -150);
    const cD = await mkConta("D", empresa1.id, -20);
    const cE = await mkConta("E", empresa1.id, -20);
    const cF = await mkConta("F", empresa1.id, 10);
    const cG = await mkConta("G", empresa1.id, -10);
    const cH = await mkConta("H", empresa2.id, 70);
    const cI = await mkConta("I", empresa2.id, -40);
    await mov({ manager_establishment_id: lojaA.id, direction: "entrada", amount: 300, origin: "implantacao", occurred_at: new Date() });
    const dar = (conta: string, amount: number, starts_on: string, ends_on?: string) => criarLimite(conta, { amount, starts_on, ...(ends_on ? { ends_on } : {}) });
    await dar(cB.id, 100, somarDias(hojeStr, -10));
    await dar(cC.id, 100, somarDias(hojeStr, -10), somarDias(hojeStr, 10));
    await dar(cE.id, 100, somarDias(hojeStr, -50), somarDias(hojeStr, -5));
    await dar(cF.id, 50, hojeStr);
    await dar(cG.id, 100, somarDias(hojeStr, 5));
    // As contas L (da seção 1): saldo zero, com o limite de amanhã. Entra na conta como "ok".

    const d = await disponibilidades();
    check("200 e a data de hoje", d.status === 200 && d.corpo?.data?.today === hojeStr, j(d.corpo).slice(0, 200));
    const lugares = (d.corpo?.data?.companies ?? []).flatMap((c: Dado) => c.places) as Dado[];
    const de = (id: string) => lugares.find((p) => p.id === id && p.kind === "conta");
    check(
      "disponivel_e_proprio_mais_limite: conta B (-30, limite 100): usado 30, disponível 70",
      de(cB.id)?.own === -30 && de(cB.id)?.limit === 100 && de(cB.id)?.used === 30 && de(cB.id)?.available === 70 && de(cB.id)?.situation === "usando_limite",
      j(de(cB.id)),
    );
    check("conta positiva com limite (F, +10, limite 50): ok, usado 0, disponível 60", de(cF.id)?.situation === "ok" && de(cF.id)?.used === 0 && de(cF.id)?.available === 60, j(de(cF.id)));
    check("conta positiva sem limite (A, +500): ok, limite nulo, disponível 500", de(cA.id)?.situation === "ok" && de(cA.id)?.limit === null && de(cA.id)?.available === 500, j(de(cA.id)));
    check("situacao_excedido: conta C (-150, limite 100): excedido, usado 150, disponível -50", de(cC.id)?.situation === "excedido" && de(cC.id)?.used === 150 && de(cC.id)?.available === -50, j(de(cC.id)));
    check("negativo sem nunca ter tido limite (D): excedido com limite nulo", de(cD.id)?.situation === "excedido" && de(cD.id)?.limit === null && de(cD.id)?.available === -20, j(de(cD.id)));
    check("situacao_limite_vencido: conta E (-20, limite que acabou): limite_vencido, sem limite vigente", de(cE.id)?.situation === "limite_vencido" && de(cE.id)?.limit === null, j(de(cE.id)));
    check("negativo com só um limite FUTURO (G) ainda é excedido: o limite que vai começar não conta como 'já teve'", de(cG.id)?.situation === "excedido" && de(cG.id)?.limit === null, j(de(cG.id)));
    const gerencia = lugares.find((p) => p.kind === "gerencia" && p.id === lojaA.id);
    check("a gerência vem como lugar: próprio 300, sem limite, ok", gerencia?.own === 300 && gerencia?.limit === null && gerencia?.situation === "ok", j(gerencia));
    check("a gaveta vem como lugar: zero, ok", lugares.some((p) => p.kind === "gaveta" && p.id === lojaA.id && p.own === 0 && p.situation === "ok"));

    const emp = (id: string) => (d.corpo?.data?.companies ?? []).find((c: Dado) => c.company_id === id) as Dado;
    // Empresa 1: positivos 500 + 10 + 300 + zero das contas L e dos lugares sem saldo = 810; negativos -30-150-20-20-10 = -230.
    check(
      "subtotais_por_empresa_e_negativos_separados: empresa 1: positivos 810, negativos -230, líquido 580",
      emp(empresa1.id)?.positive_total === 810 && emp(empresa1.id)?.negative_total === -230 && emp(empresa1.id)?.net_total === 580,
      j([emp(empresa1.id)?.positive_total, emp(empresa1.id)?.negative_total, emp(empresa1.id)?.net_total]),
    );
    check("empresa 1: limites 2750 (100 + 100 + 50 + os 2500 da conta L, que encerra hoje), usado 230 e disponível 3330 (580 + 2750)", emp(empresa1.id)?.limit_total === 2750 && emp(empresa1.id)?.used_total === 230 && emp(empresa1.id)?.available_total === 3330, j([emp(empresa1.id)?.limit_total, emp(empresa1.id)?.used_total, emp(empresa1.id)?.available_total]));
    check("empresa 2: positivos 70, negativos -40, líquido 30", emp(empresa2.id)?.positive_total === 70 && emp(empresa2.id)?.negative_total === -40 && emp(empresa2.id)?.net_total === 30, j(emp(empresa2.id)));
    const c = d.corpo?.data?.consolidated;
    check("consolidado: positivos 880, negativos -270, líquido 610, somados de empresas separadas", c?.positive_total === 880 && c?.negative_total === -270 && c?.net_total === 610, j(c));
    check(
      "consolidado leva a frase literal quando há mais de uma empresa",
      c?.note === "Soma de empresas diferentes: o dinheiro de uma não está livre para a outra.",
      j(c?.note),
    );
    check("o positivo de uma empresa não cobre o negativo da outra: positivos e negativos nunca se anulam no consolidado", c?.positive_total !== c?.net_total && c?.negative_total < 0);

    const so2 = await disponibilidades(`?company_id=${empresa2.id}`);
    const ls2 = (so2.corpo?.data?.companies ?? []) as Dado[];
    check(
      "filtro_de_empresa_nas_disponibilidades: só a empresa 2, sem a frase, e o consolidado é o dela",
      so2.status === 200 && ls2.length === 1 && ls2[0].company_id === empresa2.id && so2.corpo.data.consolidated.note === null && so2.corpo.data.consolidated.net_total === 30 && so2.corpo.data.consolidated.positive_total === 70,
      j(so2.corpo?.data?.consolidated),
    );
    check("com a empresa 2, nenhum lugar da empresa 1 aparece", ls2[0].places.every((p: Dado) => [cH.id, cI.id, lojaX.id].includes(p.id)), j(ls2[0].places.map((p: Dado) => p.name)));
    const deOutroTenant = await disponibilidades(`?company_id=${empresaB.id}`);
    const inexistente = await disponibilidades("?company_id=nao-existe");
    check("empresa de outro tenant ou inexistente: 404 em company_id", erroDe(deOutroTenant, 404, "company_id") && erroDe(inexistente, 404, "company_id"), j([deOutroTenant.corpo, inexistente.corpo]));

    const csv = await disponibilidades("?format=csv");
    check(
      "CSV: text/csv, cabeçalho em português, uma linha por lugar, subtotais e a frase do consolidado",
      csv.status === 200 && csv.tipo.startsWith("text/csv") && csv.texto.includes("Disponível") && csv.texto.includes("Limite excedido") && csv.texto.includes("Soma dos negativos") && csv.texto.includes("Soma de empresas diferentes"),
      csv.texto.slice(0, 300),
    );

    // A fronteira: -own == limite ainda é "dentro do limite" (trocar <= por < passaria o resto da suíte).
    const cFront = await mkConta("fronteira", empresa2.id, -100);
    await dar(cFront.id, 100, somarDias(hojeStr, -1));
    const dFront = await disponibilidades(`?company_id=${empresa2.id}`);
    const pFront = ((dFront.corpo?.data?.companies ?? []) as Dado[]).flatMap((x) => x.places).find((p: Dado) => p.id === cFront.id);
    check(
      "fronteira_do_limite: conta com -100 e limite 100 é usando_limite, usado 100, disponível 0",
      pFront?.situation === "usando_limite" && pFront?.used === 100 && pFront?.available === 0 && pFront?.own === -100 && pFront?.limit === 100,
      j(pFront),
    );

    // ------------------------------------------------------------------ seção 3: o limite nunca bloqueia
    console.log("\n3. o limite nunca bloqueia");
    const transferir = (corpo: Dado) => chamar(tok, R.transferir, "POST", "emporio/cash/transfers", corpo);
    const estornar = (id: string, corpo: Dado) => chamar(tok, R.estornar, "POST", `emporio/cash/transfers/${id}/reverse`, corpo, { id });
    const antes = await contarMov();
    // C está excedida (-150, limite 100) e B usa o limite (-30): ambas continuam pedindo só a confirmação do Q402.
    const t1 = await transferir({ operation_key: chave("n1"), from: { bank_account_id: cC.id }, to: { bank_account_id: cA.id }, amount: 10 });
    check("limite_nunca_bloqueia_pagamento_nem_transferencia: transferir de conta excedida pede só SALDO_NEGATIVO_CONFIRMAR", erroDe(t1, 409, "amount", "SALDO_NEGATIVO_CONFIRMAR"), j(t1.corpo));
    check("e a recusa não grava nada", (await contarMov()) === antes);
    const k2 = chave("n2");
    const t2 = await transferir({ operation_key: k2, from: { bank_account_id: cC.id }, to: { bank_account_id: cA.id }, amount: 10, confirmar_saldo_negativo: true });
    check("com a confirmação a transferência segue, mesmo com o limite estourado, e a conta vai a -160", t2.status === 201 && (await saldoConta(cC.id)) === -160, j(t2.corpo));
    const pag1 = await chamar(tok, R.direto, "POST", "emporio/direct-entries", {
      operation_key: chave("n3"), nature: "saida", establishment_id: lojaA.id, occurred_on: hojeStr, amount: 10, description: "Pagamento com limite estourado",
      cost_center_id: centro, other_name: "Fornecedor de teste", place: { bank_account_id: cC.id },
    });
    check("pagamento de conta excedida pede só SALDO_NEGATIVO_CONFIRMAR", erroDe(pag1, 409, "amount", "SALDO_NEGATIVO_CONFIRMAR") || erroDe(pag1, 409, undefined, "SALDO_NEGATIVO_CONFIRMAR"), j(pag1.corpo));
    const pag2 = await chamar(tok, R.direto, "POST", "emporio/direct-entries", {
      operation_key: chave("n4"), nature: "saida", establishment_id: lojaA.id, occurred_on: hojeStr, amount: 10, description: "Pagamento com limite estourado",
      cost_center_id: centro, other_name: "Fornecedor de teste", place: { bank_account_id: cC.id }, confirmar_saldo_negativo: true,
    });
    check("com a confirmação o pagamento segue e a conta vai a -170", pag2.status === 201 && (await saldoConta(cC.id)) === -170, j(pag2.corpo));
    const de2 = await disponibilidades();
    const c2 = ((de2.corpo?.data?.companies ?? []) as Dado[]).flatMap((x) => x.places).find((p: Dado) => p.id === cC.id);
    check("as disponibilidades acompanham: C com usado 170 e disponível -70, calculados das movimentações", c2?.used === 170 && c2?.available === -70, j(c2));
    const estT2 = await estornar(t2.corpo?.data?.id, { operation_key: chave("n5"), reason: "Teste do limite", confirmar_saldo_negativo: true });
    check("estornar a transferência de conta excedida também só pede a confirmação (aqui o destino A tem saldo: segue)", estT2.status === 201, j(estT2.corpo));

    // ------------------------------------------------------------------ seção 4: a lista de transferências
    console.log("\n4. a lista de transferências");
    const listar = (qs: string) => chamar(tok, R.transferir, "GET", `emporio/cash/transfers${qs}`);
    const periodo = `de=${hojeStr}&ate=${hojeStr}`;
    const cJ = await mkConta("J", empresa2.id, 400);
    const cK = await mkConta("K", empresa2.id, 0);
    const tj = await transferir({ operation_key: chave("l1"), from: { bank_account_id: cJ.id }, to: { bank_account_id: cK.id }, amount: 50, fee_amount: 2, fee_establishment_id: lojaX.id, receipt_ref: "COMP-L1" });
    const tj2 = await transferir({ operation_key: chave("l2"), from: { bank_account_id: cJ.id }, to: { bank_account_id: cK.id }, amount: 20 });
    check("fixture: duas transferências da empresa 2", tj.status === 201 && tj2.status === 201, j([tj.corpo, tj2.corpo]));
    const ej = await estornar(tj.corpo?.data?.id, { operation_key: chave("l3"), reason: "Valor errado" });
    check("fixture: a primeira é estornada", ej.status === 201, j(ej.corpo));

    const todas = await listar(`?${periodo}`);
    const itens = (todas.corpo?.data ?? []) as Dado[];
    const itemJ = itens.find((i) => i.id === tj.corpo.data.id);
    check("lista: 200 e as transferências do dia, da mais recente para a mais antiga", todas.status === 200 && itens.length === 3 && itens.every((x, i) => i === 0 || itens[i - 1].created_at >= x.created_at), j(todas.corpo).slice(0, 200));
    check(
      "o item traz data, origem, destino, valor, tarifa, comprovante e quem fez",
      itemJ?.occurred_on === hojeStr && itemJ?.from_name === cJ.name && itemJ?.to_name === cK.name && itemJ?.amount === 50 && itemJ?.fee_amount === 2 && itemJ?.receipt_ref === "COMP-L1" && itemJ?.created_by_user_id === ownerRow.id && itemJ?.created_by_name === "M154 own",
      j(itemJ),
    );
    check("a estornada vem marcada, com data, motivo e quem estornou", itemJ?.reversed === true && !!itemJ?.reversed_at && itemJ?.reversed_reason === "Valor errado" && itemJ?.reversed_by_user_id === ownerRow.id, j(itemJ));
    const itemNaoEstornado = itens.find((i) => i.id === tj2.corpo.data.id);
    check("a não estornada vem com reversed falso e sem data", itemNaoEstornado?.reversed === false && itemNaoEstornado?.reversed_at === null && itemNaoEstornado?.fee_amount === null, j(itemNaoEstornado));

    const daEmpresa2 = await listar(`?${periodo}&company_id=${empresa2.id}`);
    const ids2 = ((daEmpresa2.corpo?.data ?? []) as Dado[]).map((i) => i.id);
    const daEmpresa1 = await listar(`?${periodo}&company_id=${empresa1.id}`);
    const ids1 = ((daEmpresa1.corpo?.data ?? []) as Dado[]).map((i) => i.id);
    check(
      "filtro de empresa na lista: a empresa 2 tem as duas dela e nenhuma da empresa 1; a empresa 1 não tem as da 2",
      ids2.length === 2 && ids2.includes(tj.corpo.data.id) && ids2.includes(tj2.corpo.data.id) && !ids1.includes(tj.corpo.data.id) && ids1.includes(t2.corpo.data.id),
      j([ids2.length, ids1.length]),
    );
    const futuro = await listar(`?de=${somarDias(hojeStr, 5)}&ate=${somarDias(hojeStr, 6)}`);
    check("período sem transferência: lista vazia", futuro.status === 200 && futuro.corpo.data.length === 0, j(futuro.corpo));
    const semDe = await listar(`?ate=${hojeStr}`);
    const invertido = await listar(`?de=${hojeStr}&ate=${somarDias(hojeStr, -1)}`);
    const longo = await listar(`?de=${somarDias(hojeStr, -100)}&ate=${hojeStr}`);
    check("sem de: 422 em de; ate antes de de: 422 em ate; mais de 92 dias: 422 em ate", erroDe(semDe, 422, "de") && erroDe(invertido, 422, "ate") && erroDe(longo, 422, "ate"), j([semDe.corpo, invertido.corpo, longo.corpo]));
    const empresaAlheia = await listar(`?${periodo}&company_id=${empresaB.id}`);
    check("empresa de outro tenant: 404 em company_id", erroDe(empresaAlheia, 404, "company_id"), j(empresaAlheia.corpo));
    check("nada da lista aparece para outro tenant (a lista vem do client escopado)", itens.every((i) => i.from.bank_account_id !== outroTenantConta.id && i.to.bank_account_id !== outroTenantConta.id));

    // ------------------------------------------------------------------ seção 5: papéis com alcance menor
    console.log("");
    console.log("5. papéis com alcance menor");
    const tokDe = async (u: { email: string }) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const mkU = (suf: string, extra: Dado) =>
      prisma.user.create({ data: { tenant_id: t.id, name: `M154 ${suf}`, email: `m154-${suf}-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", ...extra } });
    const gestorU = await mkU("gest", { emporio_role: "gestor", emporio_keys: [] });
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: gestorU.id, establishment_id: lojaA.id } });
    const finU = await mkU("fin", { emporio_role: "financeiro", emporio_keys: [] });
    const tokGestor = await tokDe(gestorU);
    const tokFin = await tokDe(finU);
    const gestorAtor = { id: gestorU.id as string, role: "OPERADOR" as const };

    await mov({ manager_establishment_id: lojaX.id, direction: "entrada", amount: 100, origin: "implantacao", occurred_at: new Date() });
    const tGerA = await transferir({ operation_key: chave("p1"), from: { manager_establishment_id: lojaA.id }, to: { bank_account_id: cA.id }, amount: 5 });
    const tGerX = await transferir({ operation_key: chave("p2"), from: { manager_establishment_id: lojaX.id }, to: { bank_account_id: cH.id }, amount: 5 });
    const tContas = await transferir({ operation_key: chave("p3"), from: { bank_account_id: cA.id }, to: { bank_account_id: cF.id }, amount: 5 });
    check("fixture: gerência da loja A, gerência da loja X e conta para conta", tGerA.status === 201 && tGerX.status === 201 && tContas.status === 201, j([tGerA.corpo, tGerX.corpo, tContas.corpo]));
    const idsDe = (r: Resp) => ((r.corpo?.data ?? []) as Dado[]).map((i) => i.id);
    const doGestor = await chamar(tokGestor, R.transferir, "GET", `emporio/cash/transfers?${periodo}`);
    check(
      "gestor_da_loja_ve_so_a_gerencia_da_loja_dele: a transferência da gerência A aparece; a da gerência X e a que sai de conta não",
      doGestor.status === 200 && idsDe(doGestor).length === 1 && idsDe(doGestor)[0] === tGerA.corpo.data.id,
      j([doGestor.status, idsDe(doGestor).length]),
    );
    const doFin = await chamar(tokFin, R.transferir, "GET", `emporio/cash/transfers?${periodo}`);
    const idsFin = idsDe(doFin);
    const itemFin = (id: string) => ((doFin.corpo?.data ?? []) as Dado[]).find((i) => i.id === id);
    check(
      "financeiro_ve_a_transferencia_que_sai_de_conta: vê as duas gerências e a de conta, como o extrato dele, sem poder estornar nenhuma",
      doFin.status === 200 && idsFin.includes(tGerA.corpo.data.id) && idsFin.includes(tGerX.corpo.data.id) && idsFin.includes(tContas.corpo.data.id) &&
        itemFin(tContas.corpo.data.id)?.can_reverse === false,
      j([doFin.status, idsFin.length, itemFin(tContas.corpo.data.id)?.can_reverse]),
    );
    const estornoFin = await chamar(tokFin, R.estornar, "POST", `emporio/cash/transfers/${tContas.corpo.data.id}/reverse`, { operation_key: chave("p4"), reason: "Teste" }, { id: tContas.corpo.data.id });
    check("financeiro_tentando_estornar_recebe_a_recusa_de_permissao_de_hoje: 403", estornoFin.status === 403, j([estornoFin.status, estornoFin.corpo]));
    const doDono = idsDe(await listar(`?${periodo}`));
    check("o Dono vê todas, inclusive a que sai de conta", doDono.includes(tContas.corpo.data.id) && doDono.includes(tGerA.corpo.data.id) && doDono.includes(tGerX.corpo.data.id));
    const listaDono = await listar(`?${periodo}`);
    check(
      "o Dono tem can_reverse verdadeiro em todas as que vê",
      ((listaDono.corpo?.data ?? []) as Dado[]).length > 0 && ((listaDono.corpo?.data ?? []) as Dado[]).every((i) => i.reversed === true || i.can_reverse === true),
      j(((listaDono.corpo?.data ?? []) as Dado[]).map((i) => [i.can_reverse, i.reversed])),
    );

    const dispGestor = await chamar(tokGestor, R.disponibilidades, "GET", "emporio/finance/availability");
    check("gestor_nao_ve_disponibilidades: 403 (o dinheiro das contas é de quem cuida do dinheiro)", dispGestor.status === 403, `${dispGestor.status}`);
    const dispFin = await chamar(tokFin, R.disponibilidades, "GET", "emporio/finance/availability");
    const nLugares = (r: Resp) => ((r.corpo?.data?.companies ?? []) as Dado[]).flatMap((x) => x.places).length;
    check("financeiro vê as disponibilidades de todas as lojas e contas, como o Dono", dispFin.status === 200 && nLugares(dispFin) === nLugares(await disponibilidades()) && nLugares(dispFin) > 0, `${nLugares(dispFin)}`);
    // Quem tem "dinheiro" (Dono, Gerente geral, Financeiro) vê todas as lojas: não existe papel com dinheiro e alcance parcial.
    const Disp = await import("@/lib/actions/emporio-relatorios-financeiro");
    const dispAcao = await Disp.lerDisponibilidadesAction(db, gestorAtor, {});
    check("a action recusa o gestor com 403 também (a regra não é só da rota)", !dispAcao.ok && dispAcao.status === 403, j(dispAcao));

    // O teto vale sobre o que o papel VÊ, não sobre o que existe.
    const Caixa = await import("@/lib/actions/emporio-caixa");
    const de0 = new Date(`${hojeStr}T00:00:00Z`);
    const donoAtor = { id: ownerRow.id as string, role: "OWNER" as const };
    const totalDono = (await Caixa.listarTransferenciasAction(db, donoAtor, { de: de0, ate: de0 })) as Dado;
    const cortado = (await Caixa.listarTransferenciasAction(db, donoAtor, { de: de0, ate: de0, teto: totalDono.data.length - 1 })) as Dado;
    check(
      "teto_da_lista: acima do teto recusa 422 em ate, sem truncar em silêncio",
      !cortado.ok && cortado.status === 422 && cortado.field === "ate" && cortado.message === "Muitas transferências no período: reduza o intervalo.",
      j(cortado),
    );
    const noLimite = (await Caixa.listarTransferenciasAction(db, donoAtor, { de: de0, ate: de0, teto: totalDono.data.length })) as Dado;
    check("com o teto igual ao total visível, a lista vem inteira", noLimite.ok && noLimite.data.length === totalDono.data.length, j(noLimite).slice(0, 120));
    const gestorComTeto1 = (await Caixa.listarTransferenciasAction(db, gestorAtor, { de: de0, ate: de0, teto: 1 })) as Dado;
    check(
      "o teto conta só o que o gestor vê: com teto 1 e 1 linha visível (entre várias que existem) a lista vem, sem perder a dele",
      gestorComTeto1.ok && gestorComTeto1.data.length === 1 && gestorComTeto1.data[0].id === tGerA.corpo.data.id,
      j(gestorComTeto1).slice(0, 160),
    );
  } finally {
    const { prisma } = await import("@/lib/prisma");
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M154 completo" : `\n❌ M154: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
