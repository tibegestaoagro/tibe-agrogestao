import "./_env-local";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { exigirBancoLocal } from "./_banco-local";
import { EMPORIO_KEYS, pode, type AcaoEmporio, type PapelContexto, type PapelEmporio } from "@/lib/emporio/papel";
import { PAGINAS_DO_EMPORIO, veAPagina } from "@/lib/emporio/paginas";
import { vendedoresDaLoja } from "@/lib/emporio/vendedores";

exigirBancoLocal();

/**
 * M283: Módulo 39 (Empório), ajustes de 29/12: a função Administrativo no núcleo de permissões (Q624 a Q631).
 * Roda: `npx tsx scripts/m283-emporio-papel-administrativo.test.ts`
 *
 * 1: `pode()` do Administrativo é lista fechada. 2: os outros papéis não mudaram. 3: as páginas.
 * 4: a matriz das rotas GET. 5 a 7: a Equipe, as rotas dela, o papel lido do banco e as recusas.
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

console.log("🗂️ M283: Módulo 39 (Empório): a função Administrativo\n");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

const FRASE_FUNCAO = "Escolha a função: gerente geral, financeiro, fiscal, administrativo, gestor, vendedor ou caixa.";
const FRASE_CHAVES = "Só o vendedor e o administrativo recebem chaves. O caixa não tem chaves.";

function ctx(papel: string, lojas: string[] | null, chaves: string[] = []): PapelContexto {
  return { papel: papel as PapelEmporio, lojas: lojas ? new Set(lojas) : null, chaves: new Set(chaves), soDaLoja: papel !== "dono" };
}

/** Toda `AcaoEmporio`, na ordem dos bits da tabela congelada; o tipo obriga a lista a ficar completa. */
const MAPA_DAS_ACOES: Record<AcaoEmporio, true> = {
  conta: true, gestor_da_loja: true, vendedor_da_loja: true, fora_do_caixa: true, fatura_na_loja: true, dinheiro: true,
  notas: true, acordo: true, entre_empresas: true, encontro_de_contas: true, encargos: true, lancar_conta: true,
  entrada_fiscal: true, consulta_fiscal: true, ve_caixa_e_fiado: true,
  "chave:devolver_trocar": true, "chave:lancar_compra": true, "chave:contagem": true, "chave:perda": true,
  "chave:estoque_inicial": true, "chave:producao": true, "chave:depositar_cheque": true, "chave:cadastrar_produto": true,
  // Q670, Q672: entram no fim, para os 23 primeiros bits da tabela congelada não saírem do lugar.
  ve_valores_da_venda: true, ve_comissao: true,
  // Q721: também no fim, pelo mesmo motivo.
  "chave:registrar_uso": true,
};
const TODAS = Object.keys(MAPA_DAS_ACOES) as AcaoEmporio[];
const OITO = [
  "notas", "fora_do_caixa", "lancar_conta", "entrada_fiscal", "consulta_fiscal",
  "vendedor_da_loja", "fatura_na_loja", "ve_caixa_e_fiado",
];

/**
 * Respostas de `pode()` tiradas do `papel.ts` de antes do Administrativo. Cada linha: sem loja, loja do ator ("L") e
 * loja alheia ("X"). Não se atualiza para fazer passar: mudar um bit é mudar o que um papel antigo pode.
 */
const CONGELADA: { nome: string; c: PapelContexto; bits: [string, string, string] }[] = [
  { nome: "dono", c: ctx("dono", null), bits: ["11111111111100111111111111", "11111111111100111111111111", "11111111111100111111111111"] },
  { nome: "gerente_geral", c: ctx("gerente_geral", null), bits: ["11111110000100111111111111", "11111110000100111111111111", "11111110000100111111111111"] },
  { nome: "financeiro", c: ctx("financeiro", null), bits: ["00010111111100100000000110", "00010111111100100000000110", "00010111111100100000000110"] },
  { nome: "gestor", c: ctx("gestor", ["L"]), bits: ["01111000000100111111111111", "01111000000100111111111111", "00010000000000100000000010"] },
  { nome: "vendedor", c: ctx("vendedor", ["L"]), bits: ["00111000000000100000000000", "00111000000000100000000000", "00010000000000100000000000"] },
  { nome: "vendedor com perda", c: ctx("vendedor", ["L"], ["perda"]), bits: ["00111000000000100010000000", "00111000000000100010000000", "00010000000000100000000000"] },
  { nome: "caixa", c: ctx("caixa", ["L"]), bits: ["00101000000000100000000000", "00101000000000100000000000", "00000000000000100000000000"] },
  { nome: "fiscal", c: ctx("fiscal", null), bits: ["00010010000111000000000000", "00010010000111000000000000", "00010010000111000000000000"] },
];
const LOJAS = [undefined, "L", "X"];
const ADM = ctx("administrativo", null);

function secao1(Papel: Dado) {
  console.log("1. O Administrativo é lista fechada");
  const lista = Papel.ACOES_DO_ADMINISTRATIVO as Set<string> | undefined;
  check("ACOES_DO_ADMINISTRATIVO são as oito", j([...(lista ?? [])].sort()) === j([...OITO].sort()), j([...(lista ?? [])]));
  for (const loja of LOJAS) {
    const passam = TODAS.filter((a) => pode(ADM, a, loja)).sort();
    check(`sem chaves passa exatamente nas oito (loja ${loja ?? "nenhuma"})`, j(passam) === j([...OITO].sort()), j(passam));
  }
  const comChave = ctx("administrativo", null, ["contagem"]);
  const chaves = EMPORIO_KEYS.filter((k) => pode(comChave, `chave:${k.id}`)).map((k) => k.id);
  check("com a chave contagem, só ela passa", j(chaves) === j(["contagem"]), j(chaves));

  const papeis = ["dono", "gerente_geral", "gestor", "vendedor", "caixa", "financeiro", "fiscal", "administrativo"];
  const quem = (f: unknown) => (typeof f === "function" ? papeis.filter((p) => (f as (c: PapelContexto) => boolean)(ctx(p, null))) : null);
  check("lancaSemPagar: fiscal e administrativo", j(quem(Papel.lancaSemPagar)) === j(["fiscal", "administrativo"]), j(quem(Papel.lancaSemPagar)));
  check("soOProprioTurno: só administrativo", j(quem(Papel.soOProprioTurno)) === j(["administrativo"]), j(quem(Papel.soOProprioTurno)));
}

function secao2() {
  console.log("\n2. Os outros papéis");
  for (const linha of CONGELADA) {
    const saiu = LOJAS.map((loja) => TODAS.map((a) => (pode(linha.c, a, loja) ? "1" : "0")).join(""));
    check(`${linha.nome}: nenhuma ação mudou`, j(saiu) === j(linha.bits), j(saiu));
  }
}

function secao3() {
  console.log("\n3. As páginas");
  const abre = [
    "/emporio", "/emporio/vender", "/emporio/vendas", "/emporio/orcamentos", "/emporio/fiado", "/emporio/clientes",
    "/emporio/caixa", "/emporio/produtos", "/emporio/estoque", "/emporio/maquinas-usadas", "/emporio/compras",
    "/emporio/compras/notas", "/emporio/fornecedores", "/emporio/franqueados", "/emporio/vendedores",
    "/emporio/transferencias", "/emporio/financeiro/pagar", "/emporio/estabelecimentos",
  ];
  const fecha = [
    "/emporio/financeiro", "/emporio/financeiro/encontro-de-contas", "/emporio/financeiro/fechamentos",
    "/emporio/centros-de-custo", "/emporio/estatisticas", "/emporio/equipe", "/emporio/historico", "/emporio/configuracoes",
  ];
  const todas = PAGINAS_DO_EMPORIO.map((p) => p.href);
  check("abre + fecha cobrem as páginas", j([...abre, ...fecha].sort()) === j([...todas].sort()), j(todas));
  const visiveis = todas.filter((h) => veAPagina(ADM, h)).sort();
  check("o Administrativo abre exatamente estas páginas", j(visiveis) === j([...abre].sort()), j(visiveis));
}

/** As rotas que o Vendedor recebe e o Fiscal não, medidas em 29/12. */
const SO_DELE = [
  "boletos", "cash","cash/counts", "cash/registers", "cash/sessions",
  "cash/sessions/[id]", "cash/sessions/[id]/drawer-targets", "cash/sessions/[id]/report", "checks", "customers",
  "customers/[id]", "customers/[id]/agreements", "customers/[id]/credit", "customers/[id]/delivery-options",
  "customers/[id]/receipts", "customers/search", "establishments/[id]/authorizers", "establishments/[id]/payment-methods", "establishments/[id]/pix-accounts",
  "establishments/[id]/sellers", "finance/charges", "products/[id]/convert-unit", "receivables", "settings",
  "settings/calendar", "settings/harvests", "settings/holidays", "settings/tax-regimes", "used-machines/[id]/linkable-entries",
];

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
  const arquivo = join(process.cwd(), "scripts/_administrativo-matriz.ts");
  const matriz: Record<string, string> = existsSync(arquivo) ? ((await import("./_administrativo-matriz")) as Dado).ROTAS_GET_DO_ADMINISTRATIVO : {};
  const fiscal = ((await import("./_fiscal-matriz")) as Dado).ROTAS_GET_DO_FISCAL as Record<string, string>;
  const sobra = Object.keys(matriz).filter((k) => !noDisco.includes(k));
  const falta = noDisco.filter((k) => !(k in matriz));
  check(`toda rota GET está na matriz (${noDisco.length} no disco)`, falta.length === 0, `faltam: ${j(falta)}`);
  check("a matriz não tem rota que não existe", sobra.length === 0, `sobram: ${j(sobra)}`);
  check("cada entrada é libera ou recusa", Object.values(matriz).every((v) => v === "libera" || v === "recusa"));
  const perdidas = Object.keys(fiscal).filter((k) => fiscal[k] === "libera" && matriz[k] !== "libera");
  check("o que o Fiscal recebe, ele recebe", perdidas.length === 0, j(perdidas));
  const diferem = Object.keys(matriz).filter((k) => matriz[k] !== fiscal[k]).sort();
  check("difere do Fiscal exatamente nas 29 (Q673)", j(diferem) === j([...SO_DELE].sort()), j(diferem));
  const liberadas = Object.values(matriz).filter((v) => v === "libera").length;
  const recusadas = Object.values(matriz).filter((v) => v === "recusa").length;
  check("78 liberadas e 51 recusadas (Q673, mais as categorias da Q700 e as compras do material da Q723)", liberadas === 78 && recusadas === 51, `${liberadas} e ${recusadas}`);
}

const tenantIds: string[] = [];

async function secoesComBanco() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const Papel: Dado = await import("@/lib/emporio/papel");
  const Fixtures: Dado = await import("./_emporio-papel");
  const Funcao: Dado = await import("@/app/(dashboard)/emporio/equipe/_components/funcao");
  const Eq = await import("@/lib/actions/emporio-equipe");
  const bcrypt = (await import("bcryptjs")).default;
  const { withBearer } = await import("./_escopo-de-requisicao");
  const stamp = Date.now().toString(36);
  const SENHA = "SenhaForte#2026";

  try {
    const t = await prisma.tenant.create({
      data: { name: `M283 ${stamp}`, document: `M283${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 86_400_000) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M283 ${stamp}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M283", company_id: empresa.id } });
    const db = prismaForTenant(t.id) as Dado;
    const hash = await bcrypt.hash(SENHA, 4);
    const donoU = await prisma.user.create({
      data: { tenant_id: t.id, name: "M283 Dono", email: `m283-dono-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const dono = { id: donoU.id as string, role: "OWNER" as const };
    const cadastrar = (sufixo: string, dados: Record<string, unknown>) =>
      Eq.cadastrarMembroAction(db, dono, { name: `M283 ${sufixo}`, email: `m283-${sufixo}-${stamp}@teste.local`, ...dados } as Dado);
    const ler = (id: string) => prisma.user.findFirst({ where: { id, tenant_id: t.id } });
    const vinculos = (id: string) => prisma.userEstablishment.count({ where: { user_id: id } });

    console.log("\n5. A Equipe cadastra e altera o Administrativo");
    const cad = await cadastrar("adm", { emporio_role: "administrativo", emporio_keys: ["contagem", "perda"] });
    check("cadastra sem loja, com duas chaves", cad.ok, j(cad));
    const admId = cad.ok ? cad.data.id : "";
    const lista = await Eq.listarEquipeAction(db, dono);
    const view = lista.ok ? lista.data.users.find((u) => u.id === admId) : undefined;
    check("a leitura devolve as duas chaves, só do Empório, sem loja",
      (view?.emporio_role as string) === "administrativo" && j([...(view?.emporio_keys ?? [])].sort()) === j(["contagem", "perda"])
        && view?.emporio_only === true && view.role === "OPERADOR" && view.establishment_ids.length === 0, j(view));

    const caixa = await cadastrar("cx", { emporio_role: "caixa", establishment_ids: [loja.id], emporio_keys: ["perda"] });
    check("caixa com chave: 422 com a frase nova", !caixa.ok && caixa.status === 422 && caixa.field === "emporio_keys" && caixa.message === FRASE_CHAVES, j(caixa));
    const invalida = await cadastrar("inv", { emporio_role: "contador" });
    check("função inválida: a frase lista o administrativo", !invalida.ok && invalida.field === "emporio_role" && invalida.message === FRASE_FUNCAO, j(invalida));

    const mantem = await Eq.alterarMembroAction(db, dono, admId, {});
    check("edição sem reenviar mantém as chaves", mantem.ok && (await ler(admId))?.emporio_keys.length === 2, j(mantem));
    const viraFiscal = await Eq.alterarMembroAction(db, dono, admId, { emporio_role: "fiscal" });
    const comoFiscal = await ler(admId);
    check("administrativo vira fiscal: chaves vazias", viraFiscal.ok && comoFiscal?.emporio_keys.length === 0, j(comoFiscal));

    const vend = await cadastrar("vend", { emporio_role: "vendedor", establishment_ids: [loja.id], emporio_keys: ["perda"] });
    const vendId = vend.ok ? vend.data.id : "";
    const virou = await Eq.alterarMembroAction(db, dono, vendId, { emporio_role: "administrativo" });
    const depois = await ler(vendId);
    check("vendedor vira administrativo: sem vínculo de loja",
      virou.ok && depois?.emporio_only === true && (await vinculos(vendId)) === 0, `${j(virou)} ${j(depois)}`);
    check("vendedor vira administrativo sem reenviar: chaves zeradas", depois?.emporio_keys.length === 0, j(depois));
    const outra = await db.establishment.findFirst({ where: { id: loja.id }, select: { id: true } });
    const daLoja = await vendedoresDaLoja(db, outra?.id ?? "");
    check("o administrativo está entre os vendedores de qualquer loja, sem vínculo", daLoja.some((v) => v.id === vendId), j(daLoja));
    const volta = await Eq.alterarMembroAction(db, dono, vendId, { emporio_role: "vendedor", establishment_ids: [loja.id], emporio_keys: ["perda"] });
    const reenvia = await Eq.alterarMembroAction(db, dono, vendId, { emporio_role: "administrativo", emporio_keys: ["perda", "contagem"] });
    check("vendedor vira administrativo reenviando: chaves do pedido",
      volta.ok && reenvia.ok && j([...((await ler(vendId))?.emporio_keys ?? [])].sort()) === j(["contagem", "perda"]), `${j(volta)} ${j(reenvia)}`);
    const viraCaixa = await Eq.alterarMembroAction(db, dono, vendId, { emporio_role: "caixa", establishment_ids: [loja.id] });
    check("administrativo vira caixa: chaves vazias", viraCaixa.ok && (await ler(vendId))?.emporio_keys.length === 0, j(viraCaixa));
    const hist = await prisma.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: admId } });
    check("o Histórico chama a função de administrativo", hist.some((h) => h.summary.endsWith("como administrativo")), j(hist.map((h) => h.summary)));

    console.log("\n6. As rotas da Equipe e a tela");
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
    const p = await pedir("POST", "emporio/team", { name: "M283 Rota", email: `m283-rota-${stamp}@teste.local`, emporio_role: "administrativo" }, (r) => rTeam.POST(r));
    check("POST /emporio/team com administrativo: 201", p.status === 201, `${p.status} ${j(p.corpo)}`);
    const pa = await pedir("PATCH", `emporio/team/${admId}`, { emporio_role: "administrativo" }, (r) => rUm.PATCH(r, { params: Promise.resolve({ userId: admId }) }));
    check("PATCH /emporio/team/:id com administrativo: 200", pa.status === 200, `${pa.status} ${j(pa.corpo)}`);
    const pi = await pedir("POST", "emporio/team", { name: "M283 Rota inv", email: `m283-ri-${stamp}@teste.local`, emporio_role: "contador" }, (r) => rTeam.POST(r));
    check("rota: a frase de função inválida lista o administrativo", pi.status === 422 && pi.corpo?.error?.message === FRASE_FUNCAO, `${pi.status} ${j(pi.corpo)}`);
    check("rótulo, todas as lojas e descrição",
      Funcao.FUNCAO_ROTULO.administrativo === "Administrativo" && Funcao.FUNCAO_DE_TODAS_AS_LOJAS.includes("administrativo")
        && Funcao.FUNCAO_DESCRICAO.administrativo === "Vende, faz orçamento, dá entrada em notas e compras, lança contas a pagar, consulta o fiado e opera o caixa da loja. Não paga contas e não vê saldos de banco, o dinheiro da gerência nem relatórios.",
      j(Funcao.FUNCAO_DESCRICAO.administrativo));

    console.log("\n7. O papel lido do banco e as recusas");
    await prisma.user.update({ where: { id: admId }, data: { emporio_keys: ["contagem"] } });
    const ator = { id: admId, role: "OPERADOR" as const };
    const c = (await Papel.papelDoEmporio(db, ator)) as PapelContexto;
    check("carregarPapel: todas as lojas, com as chaves, só da loja",
      (c.papel as string) === "administrativo" && c.lojas === null && j([...c.chaves]) === j(["contagem"]) && c.soDaLoja === true,
      j({ ...c, chaves: [...c.chaves] }));
    const fx = Fixtures.papelAdministrativo?.(["perda"]);
    check("papelAdministrativo()", j(fx) === j({ emporio_role: "administrativo", emporio_only: true, emporio_keys: ["perda"] }), j(fx));
    check("papelAdministrativo() sem chaves", j(Fixtures.papelAdministrativo?.().emporio_keys) === "[]");

    const vendOutro = await cadastrar("vend2", { emporio_role: "vendedor", establishment_ids: [loja.id] });
    const fisc = await cadastrar("fisc", { emporio_role: "fiscal" });
    const atorFiscal = { id: fisc.ok ? fisc.data.id : "", role: "OPERADOR" as const };
    const atorVend = { id: vendOutro.ok ? vendOutro.data.id : "", role: "OPERADOR" as const };

    const la = await Papel.recusarListaFechada?.(db, ator, "os contatos");
    check("recusarListaFechada: administrativo", la?.code === "FORBIDDEN" && la.status === 403 && la.message === "O acesso administrativo não inclui os contatos.", j(la));
    const lf = await Papel.recusarListaFechada?.(db, atorFiscal, "os contatos");
    check("recusarListaFechada: fiscal", lf?.code === "FORBIDDEN" && lf.status === 403 && lf.message === "O acesso fiscal não inclui os contatos.", j(lf));
    check("recusarListaFechada: os demais passam",
      !!Papel.recusarListaFechada && (await Papel.recusarListaFechada(db, atorVend, "x")) === null && (await Papel.recusarListaFechada(db, dono, "x")) === null);
    check("recusarFiscal não recusa o administrativo", (await Papel.recusarFiscal(db, ator, "o caixa")) === null);

    const ap = await Papel.recusarPagamentoDeQuemLanca?.(db, ator, "a_prazo", "paid_now");
    check("recusarPagamentoDeQuemLanca a prazo",
      ap?.code === "FORBIDDEN" && ap.status === 403 && ap.field === "paid_now" && ap.message === "Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar.", j(ap));
    const pe = await Papel.recusarPagamentoDeQuemLanca?.(db, ator, "pendente", "status");
    check("recusarPagamentoDeQuemLanca pendente",
      pe?.code === "FORBIDDEN" && pe.status === 403 && pe.field === "status" && pe.message === "Quem dá entrada não paga. Lance a conta como pendente.", j(pe));
    check("Vendedor e Dono não são recusados no pagamento",
      !!Papel.recusarPagamentoDeQuemLanca && (await Papel.recusarPagamentoDeQuemLanca(db, atorVend, "a_prazo", "x")) === null
        && (await Papel.recusarPagamentoDeQuemLanca(db, dono, "a_prazo", "x")) === null);
  } finally {
    for (const id of tenantIds) await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.warn("limpeza:", e instanceof Error ? e.message.slice(0, 200) : e));
    await prisma.$disconnect();
  }
}

async function main() {
  secao1(await import("@/lib/emporio/papel"));
  secao2();
  secao3();
  await secao4();
  await secoesComBanco();
  console.log(falhas === 0 ? "\n✅ M283 (Módulo 39): tudo certo" : `\n❌ M283 (Módulo 39): ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
