import "./_env-local";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { exigirBancoLocal } from "./_banco-local";
import { EMPORIO_KEYS, pode, type AcaoEmporio, type PapelContexto, type PapelEmporio } from "@/lib/emporio/papel";
import { PAGINAS_DO_EMPORIO, veAPagina } from "@/lib/emporio/paginas";

exigirBancoLocal();

/**
 * M275: Módulo 39 (Empório), ajustes de 28/12, Entrega A: a função Fiscal no núcleo de permissões (Q606 a Q614).
 * Roda: `npx tsx scripts/m275-emporio-papel-fiscal.test.ts`
 *
 * 1: `pode()` do Fiscal é lista fechada. 2: os outros papéis não mudaram. 3: as páginas.
 * 4: a matriz das rotas GET cobre o disco. 5: as recusas irmãs de `recusarCaixa`. 6: a Equipe.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}
const j = (x: unknown) => JSON.stringify(x);

console.log("🧾 M275: Empório: a função Fiscal\n");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

const FRASE_FUNCAO = "Escolha a função: gerente geral, financeiro, fiscal, administrativo, gestor, vendedor ou caixa.";

function ctx(papel: string, lojas: string[] | null, chaves: string[] = []): PapelContexto {
  return { papel: papel as PapelEmporio, lojas: lojas ? new Set(lojas) : null, chaves: new Set(chaves), soDaLoja: papel !== "dono" };
}

const FISCAL = ctx("fiscal", null);
const DO_FISCAL = ["notas", "fora_do_caixa", "lancar_conta", "entrada_fiscal", "consulta_fiscal"];

/** As ações que existiam antes do Fiscal, na ordem dos bits da tabela congelada. */
const ANTIGAS = [
  "conta", "gestor_da_loja", "vendedor_da_loja", "fora_do_caixa", "fatura_na_loja", "dinheiro", "notas", "acordo",
  "entre_empresas", "encontro_de_contas", "encargos",
  "chave:devolver_trocar", "chave:lancar_compra", "chave:contagem", "chave:perda", "chave:estoque_inicial",
  "chave:producao", "chave:depositar_cheque", "chave:cadastrar_produto",
] as AcaoEmporio[];

const NOVAS = ["lancar_conta", "entrada_fiscal", "consulta_fiscal", "ve_caixa_e_fiado"] as AcaoEmporio[];

/**
 * Respostas de `pode()` tiradas do `papel.ts` de antes do Fiscal. Cada linha: sem loja, loja do ator ("L") e loja
 * alheia ("X"). Não se atualiza para fazer passar: mudar um bit é mudar o que um papel antigo pode.
 */
const CONGELADA: { nome: string; c: PapelContexto; bits: [string, string, string] }[] = [
  { nome: "dono", c: ctx("dono", null), bits: ["1111111111111111111", "1111111111111111111", "1111111111111111111"] },
  { nome: "gerente_geral", c: ctx("gerente_geral", null), bits: ["1111111000011111111", "1111111000011111111", "1111111000011111111"] },
  { nome: "financeiro", c: ctx("financeiro", null), bits: ["0001011111100000000", "0001011111100000000", "0001011111100000000"] },
  { nome: "gestor", c: ctx("gestor", ["L"]), bits: ["0111100000011111111", "0111100000011111111", "0001000000000000000"] },
  { nome: "vendedor", c: ctx("vendedor", ["L"]), bits: ["0011100000000000000", "0011100000000000000", "0001000000000000000"] },
  { nome: "vendedor com perda", c: ctx("vendedor", ["L"], ["perda"]), bits: ["0011100000000010000", "0011100000000010000", "0001000000000000000"] },
  { nome: "caixa", c: ctx("caixa", ["L"]), bits: ["0010100000000000000", "0010100000000000000", "0000000000000000000"] },
];
const LOJAS = [undefined, "L", "X"];

function secao1() {
  console.log("1. O Fiscal é lista fechada");
  const todas: AcaoEmporio[] = [...ANTIGAS, ...NOVAS, ...EMPORIO_KEYS.map((k) => `chave:${k.id}` as AcaoEmporio)];
  for (const loja of [undefined, "L"]) {
    const passam = [...new Set(todas)].filter((a) => pode(FISCAL, a, loja)).sort();
    check(`passa exatamente nas cinco (loja ${loja ?? "nenhuma"})`, j(passam) === j([...DO_FISCAL].sort()), j(passam));
  }
  check("com chaves gravadas, continua sem nenhuma", EMPORIO_KEYS.every((k) => !pode(ctx("fiscal", null, [k.id]), `chave:${k.id}`)));
}

function secao2() {
  console.log("\n2. Os outros papéis");
  for (const linha of CONGELADA) {
    const saiu = LOJAS.map((loja) => ANTIGAS.map((a) => (pode(linha.c, a, loja) ? "1" : "0")).join(""));
    check(`${linha.nome}: nenhuma ação antiga mudou`, j(saiu) === j(linha.bits), j(saiu));
    check(`${linha.nome}: sem entrada_fiscal nem consulta_fiscal`,
      LOJAS.every((l) => !pode(linha.c, "entrada_fiscal" as AcaoEmporio, l) && !pode(linha.c, "consulta_fiscal" as AcaoEmporio, l)));
    check(`${linha.nome}: ve_caixa_e_fiado`, LOJAS.every((l) => pode(linha.c, "ve_caixa_e_fiado" as AcaoEmporio, l)));
  }
  const lanca = (nome: string, loja?: string) => pode(CONGELADA.find((x) => x.nome === nome)!.c, "lancar_conta" as AcaoEmporio, loja);
  for (const n of ["dono", "gerente_geral", "financeiro", "gestor"]) check(`${n} lança conta`, lanca(n) && lanca(n, "L"));
  check("o Gestor não lança conta em loja alheia", !lanca("gestor", "X"));
  for (const n of ["vendedor", "vendedor com perda", "caixa"]) check(`${n} não lança conta`, LOJAS.every((l) => !lanca(n, l)));
}

function secao3() {
  console.log("\n3. As páginas");
  const abre = [
    "/emporio", "/emporio/vendas", "/emporio/orcamentos", "/emporio/produtos", "/emporio/estoque", "/emporio/maquinas-usadas",
    "/emporio/compras", "/emporio/compras/notas", "/emporio/fornecedores", "/emporio/franqueados", "/emporio/vendedores",
    "/emporio/transferencias", "/emporio/estabelecimentos", "/emporio/financeiro/pagar",
  ];
  const visiveis = PAGINAS_DO_EMPORIO.map((p) => p.href).filter((h) => veAPagina(FISCAL, h)).sort();
  check("o Fiscal abre exatamente estas páginas", j(visiveis) === j([...abre].sort()), j(visiveis));
  for (const linha of CONGELADA) {
    check(`${linha.nome}: Fiado e Caixa seguem abertos`, veAPagina(linha.c, "/emporio/fiado") && veAPagina(linha.c, "/emporio/caixa"));
  }
}

async function secao4() {
  console.log("\n4. A matriz das rotas GET");
  const base = join(process.cwd(), "src/app/api/v1/emporio");
  const noDisco: string[] = [];
  const andar = (dir: string, rel: string[]) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) andar(join(dir, e.name), [...rel, e.name]);
      else if (e.name === "route.ts" && /export\s+(const|async\s+function|function)\s+GET\b/.test(readFileSync(join(dir, e.name), "utf8"))) {
        noDisco.push(rel.join("/"));
      }
    }
  };
  andar(base, []);
  const arquivo = join(process.cwd(), "scripts/_fiscal-matriz.ts");
  const matriz: Record<string, string> = existsSync(arquivo) ? ((await import("./_fiscal-matriz")) as Dado).ROTAS_GET_DO_FISCAL : {};
  const sobra = Object.keys(matriz).filter((k) => !noDisco.includes(k));
  const falta = noDisco.filter((k) => !(k in matriz));
  check(`toda rota GET está na matriz (${noDisco.length} no disco)`, falta.length === 0, `faltam: ${j(falta)}`);
  check("a matriz não tem rota que não existe", sobra.length === 0, `sobram: ${j(sobra)}`);
  check("cada entrada é libera ou recusa", Object.values(matriz).every((v) => v === "libera" || v === "recusa"));
}

/** `lojaOk` abre a rota ao só da loja, e o Fiscal é um deles: fora de `/emporio` cada método pede veredito. */
async function secao4b() {
  console.log("\n4b. As rotas da loja fora do Empório");
  const base = join(process.cwd(), "src/app/api/v1");
  const noDisco: string[] = [];
  const semMetodo: string[] = [];
  const disfarcadas: string[] = [];
  const andar = (dir: string, rel: string[]) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (rel.length > 0 || e.name !== "emporio") andar(join(dir, e.name), [...rel, e.name]);
        continue;
      }
      if (e.name !== "route.ts") continue;
      const fonte = readFileSync(join(dir, e.name), "utf8");
      const total = fonte.match(/lojaOk:\s*true/g)?.length ?? 0;
      // `lojaOk` vindo de variável e `guard("emporio")` fora da pasta abrem a rota sem passar pela lista.
      const soCodigo = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      if (/lojaOk(?!:\s*(true|false)\b)/.test(soCodigo) || /guard\(\s*["'`]emporio/.test(soCodigo)) disfarcadas.push(rel.join("/"));
      let achadas = 0;
      for (const bloco of fonte.split(/^(?=(?:export\s+)?async function )/m)) {
        const metodo = /^(?:export\s+)?async function (GET|POST|PUT|PATCH|DELETE)(?:Handler)?\b/.exec(bloco)?.[1];
        const n = bloco.match(/lojaOk:\s*true/g)?.length ?? 0;
        if (metodo && n > 0) {
          noDisco.push(`${metodo} ${rel.join("/")}`);
          achadas += n;
        }
      }
      if (achadas !== total) semMetodo.push(rel.join("/"));
    }
  };
  andar(base, []);
  const matriz = ((await import("./_fiscal-matriz")) as Dado).ROTAS_DA_LOJA_FORA_DO_EMPORIO ?? {};
  const falta = noDisco.filter((k) => !(k in matriz));
  const sobra = Object.keys(matriz).filter((k) => !noDisco.includes(k));
  check(`todo método com lojaOk tem veredito (${noDisco.length} no disco)`, falta.length === 0, `faltam: ${j(falta)}`);
  check("a lista não tem método que não existe", sobra.length === 0, `sobram: ${j(sobra)}`);
  check("todo lojaOk está dentro de um handler reconhecido", semMetodo.length === 0, j(semMetodo));
  check("nenhuma rota abre à loja por variável ou por guard(\"emporio\")", disfarcadas.length === 0, j(disfarcadas));
  const ficha = readFileSync(join(process.cwd(), "src/app/(dashboard)/emporio/financeiro/lancamentos/[id]/page.tsx"), "utf8");
  check(
    "a ficha do lançamento de receita volta ao Início para quem não vê o fiado (Q613)",
    ficha.includes('if (e.entry_type !== "expense" && !pode(papel, "ve_caixa_e_fiado")) redirect("/emporio");'),
  );
}

async function main() {
  secao1();
  secao2();
  secao3();
  await secao4();
  await secao4b();
  await secoesComBanco();
  console.log(falhas === 0 ? "\n✅ M275: tudo certo" : `\n❌ M275: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

const tenantIds: string[] = [];

async function secoesComBanco() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const Papel: Dado = await import("@/lib/emporio/papel");
  const Fixtures: Dado = await import("./_emporio-papel");
  const Eq = await import("@/lib/actions/emporio-equipe");
  const bcrypt = (await import("bcryptjs")).default;
  const { withBearer } = await import("./_escopo-de-requisicao");
  const stamp = Date.now().toString(36);
  const SENHA = "SenhaForte#2026";

  try {
    const t = await prisma.tenant.create({
      data: { name: `M275 ${stamp}`, document: `M275${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 86_400_000) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M275 ${stamp}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M275", company_id: empresa.id } });
    const db = prismaForTenant(t.id) as Dado;
    const hash = await bcrypt.hash(SENHA, 4);
    const donoU = await prisma.user.create({
      data: { tenant_id: t.id, name: "M275 Dono", email: `m275-dono-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const dono = { id: donoU.id as string, role: "OWNER" as const };

    console.log("\n5. A Equipe cadastra e altera o Fiscal");
    const cad = await Eq.cadastrarMembroAction(db, dono, { name: "M275 Fiscal", email: `m275-fiscal-${stamp}@teste.local`, emporio_role: "fiscal" });
    check("cadastra sem loja", cad.ok, j(cad));
    const fiscalId = cad.ok ? cad.data.id : "";
    const gravado = await prisma.user.findFirst({ where: { id: fiscalId, tenant_id: t.id } });
    check("nasce fiscal, OPERADOR, só do Empório e sem chaves",
      gravado?.emporio_role === ("fiscal" as Dado) && gravado?.role === "OPERADOR" && gravado?.emporio_only === true && gravado?.emporio_keys.length === 0, j(gravado));
    check("sem vínculo de loja", (await prisma.userEstablishment.count({ where: { user_id: fiscalId } })) === 0);

    const comLoja = await Eq.cadastrarMembroAction(db, dono, {
      name: "M275 Fiscal com loja", email: `m275-fl-${stamp}@teste.local`, emporio_role: "fiscal", establishment_ids: [loja.id],
    });
    check("a loja mandada é ignorada", comLoja.ok && (await prisma.userEstablishment.count({ where: { user_id: comLoja.data.id } })) === 0, j(comLoja));
    const comChave = await Eq.cadastrarMembroAction(db, dono, {
      name: "M275 Fiscal com chave", email: `m275-fc-${stamp}@teste.local`, emporio_role: "fiscal", emporio_keys: ["perda"],
    });
    check("chave no Fiscal: 422 em emporio_keys", !comChave.ok && comChave.status === 422 && comChave.field === "emporio_keys", j(comChave));

    const invalida = await Eq.cadastrarMembroAction(db, dono, { name: "M275 Inv", email: `m275-inv-${stamp}@teste.local`, emporio_role: "contador" });
    check("função inválida: a frase lista o fiscal", !invalida.ok && invalida.field === "emporio_role" && invalida.message === FRASE_FUNCAO, j(invalida));

    const vend = await Eq.cadastrarMembroAction(db, dono, {
      name: "M275 Vend", email: `m275-vend-${stamp}@teste.local`, emporio_role: "vendedor", establishment_ids: [loja.id], emporio_keys: ["perda"],
    });
    const vendId = vend.ok ? vend.data.id : "";
    const virou = await Eq.alterarMembroAction(db, dono, vendId, { emporio_role: "fiscal" });
    const depois = await prisma.user.findFirst({ where: { id: vendId, tenant_id: t.id } });
    check("vendedor vira Fiscal: limpa lojas e chaves",
      virou.ok && depois?.emporio_only === true && depois.emporio_keys.length === 0
        && (await prisma.userEstablishment.count({ where: { user_id: vendId } })) === 0, `${j(virou)} ${j(depois)}`);
    const hist = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: fiscalId } }).catch(() => [] as Dado[]);
    check("o Histórico chama a função de fiscal", (hist as Dado[]).some((h) => String(h.summary).endsWith("como fiscal")), j(hist));

    console.log("\n6. As rotas da Equipe aceitam fiscal");
    const rotaTok = await import("@/app/api/v1/auth/token/route");
    const respToken = await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: donoU.email, password: SENHA }),
    }));
    const tok = String(((await respToken.json()) as Dado)?.data?.access_token ?? "");
    const pedir = async (metodo: "POST" | "PATCH", url: string, corpo: unknown, run: (r: Request) => Promise<Response>) => {
      const req = new Request(`http://localhost/api/v1/${url}`, { method: metodo, headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const res = await withBearer(tok, () => run(req));
      return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
    };
    const rTeam = await import("@/app/api/v1/emporio/team/route");
    const rUm = await import("@/app/api/v1/emporio/team/[userId]/route");
    const p = await pedir("POST", "emporio/team", { name: "M275 Rota", email: `m275-rota-${stamp}@teste.local`, emporio_role: "fiscal" }, (r) => rTeam.POST(r));
    check("POST /emporio/team com fiscal: 201", p.status === 201, `${p.status} ${j(p.corpo)}`);
    const pa = await pedir("PATCH", `emporio/team/${vendId}`, { emporio_role: "fiscal" }, (r) => rUm.PATCH(r, { params: Promise.resolve({ userId: vendId }) }));
    check("PATCH /emporio/team/:id com fiscal: 200", pa.status === 200, `${pa.status} ${j(pa.corpo)}`);
    const pi = await pedir("POST", "emporio/team", { name: "M275 Rota inv", email: `m275-ri-${stamp}@teste.local`, emporio_role: "contador" }, (r) => rTeam.POST(r));
    check("rota: a frase de função inválida lista o fiscal", pi.status === 422 && pi.corpo?.error?.message === FRASE_FUNCAO, `${pi.status} ${j(pi.corpo)}`);

    console.log("\n7. O papel lido do banco e as recusas");
    const ator = { id: fiscalId, role: "OPERADOR" as const };
    const c = (await Papel.papelDoEmporio(db, ator)) as PapelContexto;
    check("carregarPapel: fiscal em todas as lojas, sem chaves, só da loja",
      c.papel === ("fiscal" as PapelEmporio) && c.lojas === null && c.chaves.size === 0 && c.soDaLoja === true, j(c));
    const fx = Fixtures.papelFiscal?.();
    check("papelFiscal()", j(fx) === j({ emporio_role: "fiscal", emporio_only: true }), j(fx));

    const rf = await Papel.recusarFiscal?.(db, ator, "os boletos");
    check("recusarFiscal: 403 com a frase", rf?.code === "FORBIDDEN" && rf.status === 403 && rf.message === "O acesso fiscal não inclui os boletos.", j(rf));
    const ap = await Papel.recusarPagamentoDeQuemLanca?.(db, ator, "a_prazo", "paid_now");
    check("recusarPagamentoDeQuemLanca a prazo",
      ap?.code === "FORBIDDEN" && ap.status === 403 && ap.field === "paid_now" && ap.message === "Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar.", j(ap));
    const pe = await Papel.recusarPagamentoDeQuemLanca?.(db, ator, "pendente", "status");
    check("recusarPagamentoDeQuemLanca pendente",
      pe?.code === "FORBIDDEN" && pe.status === 403 && pe.field === "status" && pe.message === "Quem dá entrada não paga. Lance a conta como pendente.", j(pe));
    check("o Dono não é recusado por nenhuma das duas",
      !!Papel.recusarFiscal && (await Papel.recusarFiscal(db, dono, "x")) === null && (await Papel.recusarPagamentoDeQuemLanca(db, dono, "a_prazo", "x")) === null);
    const lc = Papel.recusaDe("lancar_conta");
    check("frase de lancar_conta", lc.message === "Seu acesso não permite lançar contas a pagar.", j(lc));
    for (const a of ["entrada_fiscal", "consulta_fiscal", "ve_caixa_e_fiado"]) {
      const r = Papel.recusaDe(a);
      check(`${a} tem frase própria`, r.message !== "Você não tem permissão para isso.", j(r));
    }
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.warn("limpeza:", e instanceof Error ? e.message.slice(0, 200) : e));
    await prisma.$disconnect();
  }
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
