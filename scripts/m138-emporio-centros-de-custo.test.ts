import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";

exigirBancoLocal();

/**
 * M138: Módulo 39 (Empório), Documento Mestre, Entrega 1: centros de custo (action e rotas).
 * Roda: `npm run test:m138`
 *
 * Tudo pelas ROTAS (Request construído, token pela rota de autenticação).
 * Seção 1: a árvore (ordem, contagens).
 * Seção 2: criar, editar (o código não muda), HAS_ENTRIES, nó de sistema como pai.
 * Seção 3: mover (leva os filhos, fim dos irmãos, CYCLE, PARENT_INACTIVE, TYPE_MISMATCH, SYSTEM_NODE).
 * Seção 4: ordenar (grava, repetição não muda, lista velha recusa ORDER_STALE).
 * Seção 5: inativar e reativar.
 * Seção 6: classificar (vigente hoje, folha de despesa).
 * Seção 7: lançamentos do centro (60, 50 + 10, cancelados, data decrescente).
 * Seção 8: `exigirFolhaAtiva`.
 * Seção 9: permissão, isolamento entre contas e Histórico.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🌳 M138: Módulo 39 (Empório), Documento Mestre, Entrega 1: centros de custo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

async function main() {
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const R = {
    lista: () => import("@/app/api/v1/emporio/cost-centers/route"),
    um: () => import("@/app/api/v1/emporio/cost-centers/[id]/route"),
    mover: () => import("@/app/api/v1/emporio/cost-centers/[id]/move/route"),
    ativo: () => import("@/app/api/v1/emporio/cost-centers/[id]/active/route"),
    classif: () => import("@/app/api/v1/emporio/cost-centers/[id]/classification/route"),
    lancs: () => import("@/app/api/v1/emporio/cost-centers/[id]/entries/route"),
    ordem: () => import("@/app/api/v1/emporio/cost-centers/order/route"),
  };

  try {
    const M = await mundo(prisma, prismaForTenant, runSerializableTenantTransaction, E, "A");
    const O = M.tok.owner;
    const arvore = async (q = "") => (await chamar(O, R.lista, "GET", `emporio/cost-centers${q}`)).corpo.data as Dado[];
    const porNome = (l: Dado[], nome: string) => l.find((c) => c.name === nome) as Dado;
    const noBanco = (id: string) => prisma.emporioCostCenter.findUniqueOrThrow({ where: { id } });
    const criar = (name: string, parent_id: string, extra: Dado = {}) =>
      chamar(O, R.lista, "POST", "emporio/cost-centers", { name, parent_id, ...extra });
    const mover = (id: string, parent_id: string) => chamar(O, R.mover, "POST", "emporio/cost-centers/x/move", { parent_id }, id);
    const ativar = (id: string, active: boolean, tok = O) => chamar(tok, R.ativo, "PUT", "emporio/cost-centers/x/active", { active }, id);

    console.log("Seção 1: a árvore");
    const l0 = await arvore();
    const raizD = porNome(l0, "Despesas");
    const raizR = porNome(l0, "Receitas");
    check("a conta nova tem a árvore: 17 nós, 2 raízes", l0.length === 17 && l0.filter((c) => c.parent_id === null).length === 2, String(l0.length));
    check(
      "ordem de árvore: Despesas, os 10 filhos, depois Receitas e os 5 filhos",
      l0[0].code === 1 && l0[1].code === 3 && l0[8].code === 10 && l0[9].code === 16 && l0[10].code === 17 && l0[11].code === 2 && l0[12].code === 11 && l0[15].code === 14 && l0[16].code === 15,
      l0.map((c) => c.code).join(","),
    );
    check("contagens da view: raiz com 10 filhos e não é folha; nó de sistema é folha", raizD.children_count === 10 && raizD.is_leaf === false && l0[1].is_leaf === true && l0[1].entries_count === 0 && l0[1].classification === null, j(raizD));
    check("a view traz os campos do contrato", ["id", "code", "name", "description", "parent_id", "sort_order", "type", "system_key", "active", "children_count", "entries_count", "is_leaf", "classification"].every((k) => k in l0[1]));

    console.log("\nSeção 2: criar, editar, lançamentos no pai, nó de sistema como pai");
    const maiorAntes = (await prisma.emporioCostCenter.aggregate({ where: { tenant_id: M.tenantId }, _max: { code: true } }))._max.code as number;
    const cFixas = await criar("Fixas", raizD.id, { description: "Todo mês" });
    check("criar sob Despesas: 201, code = maior + 1, sort_order no fim, type despesa", cFixas.status === 201 && cFixas.corpo.data.code === maiorAntes + 1 && cFixas.corpo.data.sort_order === 11 && cFixas.corpo.data.type === "despesa" && cFixas.corpo.data.description === "Todo mês", `${cFixas.status} ${j(cFixas.corpo)}`);
    const idFixas = cFixas.corpo.data.id as string;
    const cAluguel = await criar("Aluguel", idFixas);
    const cCond = await criar("Condomínio", idFixas);
    const cLoja = await criar("Aluguel loja 1", cAluguel.corpo.data.id);
    const cVar = await criar("Variáveis", raizD.id);
    const cEmb = await criar("Embalagem", cVar.corpo.data.id);
    const cInativa = await criar("Gaveta inativa", raizD.id);
    const cMkt = await criar("Marketing", raizD.id);
    const idAluguel = cAluguel.corpo.data.id as string;
    const idCond = cCond.corpo.data.id as string;
    const idLoja = cLoja.corpo.data.id as string;
    const idVar = cVar.corpo.data.id as string;
    const idEmb = cEmb.corpo.data.id as string;
    const idInativa = cInativa.corpo.data.id as string;
    const idMkt = cMkt.corpo.data.id as string;
    check("os códigos seguem a conta: 16, 17, 18, ... sem repetir", [cAluguel, cCond, cLoja, cVar, cEmb, cInativa, cMkt].every((c, i) => c.status === 201 && c.corpo.data.code === maiorAntes + 2 + i), [cAluguel, cCond].map((c) => c.corpo.data?.code).join(","));
    check("a recusa de criar sem nome: 422 no campo name", erroDe(await criar("  ", raizD.id), 422, "name"));
    check("criar sem parent_id (raiz nova não existe): 422 no campo parent_id", erroDe(await chamar(O, R.lista, "POST", "emporio/cost-centers", { name: "Raiz nova" }), 422, "parent_id"));
    check("pai que não existe: 422 no campo parent_id", erroDe(await criar("X", "nao-existe"), 422, "parent_id"));
    check("criar sob nó de sistema: 409 SYSTEM_NODE", erroDe(await criar("Filho de sistema", l0[1].id), 409, "parent_id", "SYSTEM_NODE"));
    const filhoDeReceita = await criar("Canal online", raizR.id);
    check("criar sob Receitas herda o tipo receita", filhoDeReceita.status === 201 && filhoDeReceita.corpo.data.type === "receita", j(filhoDeReceita.corpo));

    const edita = await chamar(O, R.um, "PATCH", "emporio/cost-centers/x", { name: "Despesas fixas", code: 999, description: null }, idFixas);
    const fixasDepois = await noBanco(idFixas);
    check("editar nome: 200, nome novo, descrição limpa", edita.status === 200 && edita.corpo.data.name === "Despesas fixas" && edita.corpo.data.description === null, `${edita.status} ${j(edita.corpo)}`);
    check("PATCH com `code` no corpo é ignorado: o código segue o mesmo", fixasDepois.code === maiorAntes + 1 && edita.corpo.data.code === maiorAntes + 1, String(fixasDepois.code));
    check("editar sem nome: 422 no campo name", erroDe(await chamar(O, R.um, "PATCH", "emporio/cost-centers/x", { name: "" }, idFixas), 422, "name"));

    await prisma.financialEntry.createMany({
      data: [1, 2, 3].map((n) => ({ tenant_id: M.tenantId, entry_type: "expense" as const, category: "Embalagem", amount: 10 * n, emporio_cost_center_id: idEmb })),
    });
    const comLanc = await criar("Sacolas", idEmb);
    check("criar filho sob folha com 3 lançamentos: 409 HAS_ENTRIES com o número", erroDe(comLanc, 409, "parent_id", "HAS_ENTRIES") && comLanc.corpo.error.message === "Este subcentro tem 3 lançamentos. Mova-os antes de criar um subcentro dentro dele.", `${comLanc.status} ${j(comLanc.corpo)}`);
    check("a recusa não criou nada", (await prisma.emporioCostCenter.count({ where: { tenant_id: M.tenantId, name: "Sacolas" } })) === 0);
    const lEmb = porNome(await arvore(), "Embalagem");
    check("entries_count da folha = 3", lEmb.entries_count === 3, String(lEmb.entries_count));

    // Folha que é o padrão de uma despesa fixa ativa, sem lançamento nenhum: não pode ganhar filho.
    const cPadrao = await criar("Padrão da fixa", idVar);
    const idPadrao = cPadrao.corpo.data.id as string;
    const cSolto = await criar("Solto para mover", idVar);
    const idSolto = cSolto.corpo.data.id as string;
    const modelo = await prisma.fixedExpenseTemplate.create({
      data: { tenant_id: M.tenantId, name: "Fixa de teste", category: "Aluguel", amount: 100, due_day: 5, split_kind: "percentual", starts_on: new Date("2026-01-01"), cost_center_id: idPadrao },
    });
    const filhoDoPadrao = await criar("Filho do padrão", idPadrao);
    check("criar filho sob folha que é padrão de despesa fixa: 409 HAS_DEFAULTS", erroDe(filhoDoPadrao, 409, "parent_id", "HAS_DEFAULTS"), `${filhoDoPadrao.status} ${j(filhoDoPadrao.corpo)}`);
    check("a recusa do padrão não criou nada", (await prisma.emporioCostCenter.count({ where: { tenant_id: M.tenantId, name: "Filho do padrão" } })) === 0);
    check("mover para dentro de folha que é padrão de despesa fixa: 409 HAS_DEFAULTS", erroDe(await mover(idSolto, idPadrao), 409, "parent_id", "HAS_DEFAULTS"));
    await prisma.fixedExpenseTemplate.update({ where: { id: modelo.id }, data: { cost_center_id: null } });
    const filhoLivre = await criar("Filho do padrão", idPadrao);
    check("trocado o padrão, criar o filho passa: 201", filhoLivre.status === 201, `${filhoLivre.status} ${j(filhoLivre.corpo)}`);
    const moveLivre = await mover(idSolto, idPadrao);
    check("trocado o padrão, mover para dentro passa: 200", moveLivre.status === 200, `${moveLivre.status} ${j(moveLivre.corpo)}`);

    console.log("\nSeção 3: mover");
    const irmaosFim = (await arvore()).filter((c) => c.parent_id === idVar);
    const maxIrmaos = irmaosFim.reduce((m, c) => Math.max(m, c.sort_order), 0);
    const mv = await mover(idFixas, idVar);
    const lMv = await arvore();
    const filhosDeFixas = lMv.filter((c) => c.parent_id === idFixas).map((c) => c.id).sort();
    check("mover Fixas para dentro de Variáveis: 200 e vai ao fim dos irmãos", mv.status === 200 && mv.corpo.data.parent_id === idVar && mv.corpo.data.sort_order === maxIrmaos + 1, `${mv.status} ${j(mv.corpo)}`);
    check("os filhos e netos vão junto", j(filhosDeFixas) === j([idAluguel, idCond].sort()) && lMv.find((c) => c.id === idLoja)?.parent_id === idAluguel);
    check("o código não mudou ao mover", (await noBanco(idFixas)).code === maiorAntes + 1);
    check("mover para dentro de um neto: 409 CYCLE", erroDe(await mover(idVar, idLoja), 409, "parent_id", "CYCLE"));
    check("mover para dentro de si mesmo: 409 CYCLE", erroDe(await mover(idFixas, idFixas), 409, "parent_id", "CYCLE"));
    await ativar(idInativa, false);
    check("mover para pai inativo: 409 PARENT_INACTIVE", erroDe(await mover(idCond, idInativa), 409, "parent_id", "PARENT_INACTIVE"));
    check("mover despesa para a raiz Receitas: 409 TYPE_MISMATCH", erroDe(await mover(idCond, raizR.id), 409, "parent_id", "TYPE_MISMATCH"));
    check("mover para dentro de folha com lançamento: 409 HAS_ENTRIES", erroDe(await mover(idCond, idEmb), 409, "parent_id", "HAS_ENTRIES"));
    // C64 (Entrega 4c-1b): o nó de sistema pode ir para dentro de um grupo; o que segue recusado é outro nó de sistema como destino.
    check("mover nó de sistema para dentro de outro nó de sistema: 409 SYSTEM_NODE", erroDe(await mover(l0[1].id, l0[2].id), 409, "parent_id", "SYSTEM_NODE"));
    check("mover a raiz: 409 SYSTEM_NODE", erroDe(await mover(raizD.id, idVar), 409, "parent_id", "SYSTEM_NODE"));
    const volta = await mover(l0[1].id, raizD.id);
    check("nó de sistema pode ir para o fim da própria raiz: 200", volta.status === 200 && volta.corpo.data.parent_id === raizD.id, `${volta.status} ${j(volta.corpo)}`);
    check("as recusas não mudaram a árvore", (await noBanco(idCond)).parent_id === idFixas && (await noBanco(idVar)).parent_id === raizD.id);

    console.log("\nSeção 4: ordenar");
    const filhosAtivos = (await arvore()).filter((c) => c.parent_id === raizD.id);
    const idsAtuais = filhosAtivos.map((c) => c.id);
    const invertida = [...idsAtuais].reverse();
    const ord = (ids: string[], key: string) => chamar(O, R.ordem, "PUT", "emporio/cost-centers/order", { parent_id: raizD.id, ids, operation_key: key });
    const o1 = await ord(invertida, `m138-${stamp}-1`);
    const gravada = (await arvore()).filter((c) => c.parent_id === raizD.id).map((c) => c.id);
    check("ordenar com a lista atual: 200 e a ordem foi gravada", o1.status === 200 && j(gravada) === j(invertida), `${o1.status} ${j(o1.corpo).slice(0, 200)}`);
    const antesRepetir = await prisma.emporioCostCenter.findMany({ where: { parent_id: raizD.id }, orderBy: { id: "asc" }, select: { id: true, sort_order: true, updated_at: true } });
    const o1b = await ord(invertida, `m138-${stamp}-1`);
    const depoisRepetir = await prisma.emporioCostCenter.findMany({ where: { parent_id: raizD.id }, orderBy: { id: "asc" }, select: { id: true, sort_order: true, updated_at: true } });
    check("repetir com a mesma operation_key: 200 e nada é regravado", o1b.status === 200 && j(antesRepetir) === j(depoisRepetir), `${o1b.status}`);
    check("a repetição não gravou outra linha no Histórico", (await prisma.emporioAuditLog.count({ where: { tenant_id: M.tenantId, action: "centro_de_custo.ordenar" } })) === 1);
    const velha = await ord(invertida.slice(1), `m138-${stamp}-2`);
    const aposVelha = (await arvore()).filter((c) => c.parent_id === raizD.id).map((c) => c.id);
    check("lista desatualizada (um irmão a menos): 409 ORDER_STALE no campo ids", erroDe(velha, 409, "ids", "ORDER_STALE") && velha.corpo.error.message === "A ordem mudou em outra tela. Recarregue.", `${velha.status} ${j(velha.corpo)}`);
    check("a ordem gravada não mudou depois da recusa", j(aposVelha) === j(invertida));
    check("lista com id repetido ou estranho: 409 ORDER_STALE", erroDe(await ord([...invertida.slice(1), idCond], `m138-${stamp}-3`), 409, "ids", "ORDER_STALE"));
    check("sem operation_key: 422 no campo operation_key", erroDe(await chamar(O, R.ordem, "PUT", "emporio/cost-centers/order", { parent_id: raizD.id, ids: invertida }), 422, "operation_key"));

    console.log("\nSeção 5: inativar e reativar");
    const ina = await ativar(idFixas, false);
    const banco5 = await prisma.emporioCostCenter.findMany({ where: { id: { in: [idFixas, idAluguel, idCond, idLoja] } }, select: { active: true } });
    check("inativar o pai inativa os filhos e netos", ina.status === 200 && ina.corpo.data.active === false && banco5.every((c) => !c.active), `${ina.status} ${j(banco5)}`);
    check("a lista esconde os inativos, e incluir_inativos=1 traz", !(await arvore()).some((c) => c.id === idCond) && (await arvore("?incluir_inativos=1")).some((c) => c.id === idCond));
    check("reativar filho com pai inativo: 409 PARENT_INACTIVE", erroDe(await ativar(idAluguel, true), 409, "active", "PARENT_INACTIVE"));
    const rea = await ativar(idFixas, true);
    check("reativar o pai: 200 (os filhos seguem inativos até alguém reativar)", rea.status === 200 && rea.corpo.data.active === true && !(await noBanco(idCond)).active);
    check("agora o filho reativa: 200", (await ativar(idAluguel, true)).status === 200 && (await noBanco(idAluguel)).active);
    check("inativar nó de sistema: 409 SYSTEM_NODE", erroDe(await ativar(l0[12].id, false), 409, "active", "SYSTEM_NODE"));
    check("inativar raiz: 409 SYSTEM_NODE", erroDe(await ativar(raizD.id, false), 409, "active", "SYSTEM_NODE"));
    // O nome do nó de sistema e das raízes não se troca (21/12/2026): a Da Mata tinha renomeado os nós como grupos.
    const editarSis = (corpo: Dado, id = l0[12].id) => chamar(O, R.um, "PATCH", "emporio/cost-centers/x", corpo, id);
    const ren = await editarSis({ name: "Vendas da loja" });
    check(
      "renomear nó de sistema: 409 SYSTEM_NAME_LOCKED no campo name, e o nome fica",
      erroDe(ren, 409, "name", "SYSTEM_NAME_LOCKED") && (await noBanco(l0[12].id)).name === "Vendas",
      `${ren.status} ${j(ren.corpo)}`,
    );
    check("renomear a raiz: 409 SYSTEM_NAME_LOCKED", erroDe(await editarSis({ name: "Saídas" }, raizD.id), 409, "name", "SYSTEM_NAME_LOCKED") && (await noBanco(raizD.id)).name === "Despesas");
    const soCodigo = await editarSis({ name: "Vendas", code_label: "2.1.1", description: "Vendas do balcão" });
    check(
      "no nó de sistema, código e descrição seguem editáveis (o formulário manda o nome atual junto)",
      soCodigo.status === 200 && soCodigo.corpo.data.name === "Vendas" && soCodigo.corpo.data.code_label === "2.1.1" && soCodigo.corpo.data.description === "Vendas do balcão",
      `${soCodigo.status} ${j(soCodigo.corpo)}`,
    );
    // O nó renomeado antes da trava (o estado da Da Mata em 17/12): o nome atual passa, outro não, o original sim.
    await prisma.emporioCostCenter.update({ where: { id: l0[12].id }, data: { name: "Receitas operacionais" } });
    const mesmoNome = await editarSis({ name: "Receitas operacionais", description: null });
    check("nó já renomeado: mandar o nome atual de volta passa (só a descrição muda)", mesmoNome.status === 200 && mesmoNome.corpo.data.description === null, `${mesmoNome.status} ${j(mesmoNome.corpo)}`);
    const outroNome = await editarSis({ name: "Outra coisa" });
    check(
      "nó já renomeado: outro nome é recusado, e a frase diz para qual nome ele pode voltar",
      erroDe(outroNome, 409, "name", "SYSTEM_NAME_LOCKED") && /só pode voltar a Vendas\./.test(outroNome.corpo.error?.message ?? ""),
      j(outroNome.corpo),
    );
    const voltaAoOriginal = await editarSis({ name: "Vendas" });
    check("nó já renomeado: voltar ao nome original passa", voltaAoOriginal.status === 200 && voltaAoOriginal.corpo.data.name === "Vendas" && voltaAoOriginal.corpo.data.system_key === "vendas" && voltaAoOriginal.corpo.data.code === 11, `${voltaAoOriginal.status} ${j(voltaAoOriginal.corpo)}`);
    check("`active` que não é booleano: 422 no campo active", erroDe(await chamar(O, R.ativo, "PUT", "emporio/cost-centers/x/active", { active: "sim" }, idAluguel), 422, "active"));

    console.log("\nSeção 6: classificar");
    const iso = (d: number) => new Date(Date.now() + d * DIA).toISOString().slice(0, 10);
    const classif = (id: string, corpo: Dado) => chamar(O, R.classif, "PUT", "emporio/cost-centers/x/classification", corpo, id);
    const c1 = await classif(idCond, { valid_from: iso(-30), behavior: "fixo", nature: "operacional", recurring: true, cash: true });
    check("classificar com vigência passada: 200 e a view mostra a vigente", c1.status === 200 && c1.corpo.data.classification?.behavior === "fixo" && c1.corpo.data.classification?.valid_from === iso(-30), `${c1.status} ${j(c1.corpo)}`);
    await classif(idCond, { valid_from: iso(-5), behavior: "variavel", nature: "financeira", recurring: false, cash: false });
    const c3 = await classif(idCond, { valid_from: iso(30), behavior: "fixo" });
    check("com uma vigência futura, a view segue mostrando a vigente HOJE", c3.status === 200 && c3.corpo.data.classification?.valid_from === iso(-5) && c3.corpo.data.classification?.behavior === "variavel" && c3.corpo.data.classification?.nature === "financeira" && c3.corpo.data.classification?.recurring === false, `${c3.status} ${j(c3.corpo.data?.classification)}`);
    await classif(idCond, { valid_from: iso(-5), behavior: "fixo" });
    const linhasClass = await prisma.emporioCostCenterClassification.findMany({ where: { cost_center_id: idCond }, orderBy: { valid_from: "asc" } });
    check("repetir a mesma data atualiza a linha (3 vigências, não 4)", linhasClass.length === 3 && linhasClass[1].behavior === "fixo" && linhasClass[1].nature === null, String(linhasClass.length));
    check("a classificação grava quem classificou", linhasClass.every((c) => c.created_by_user_id === M.ownerAtor.id));
    check("classificar nó com filhos: 409 NOT_A_LEAF no campo cost_center_id", erroDe(await classif(idFixas, { valid_from: iso(-1), behavior: "fixo" }), 409, "cost_center_id", "NOT_A_LEAF"));
    check("classificar centro de receita: 409 TYPE_MISMATCH", erroDe(await classif(l0[12].id, { valid_from: iso(-1), behavior: "fixo" }), 409, "cost_center_id", "TYPE_MISMATCH"));
    check("data inválida: 422 no campo valid_from", erroDe(await classif(idCond, { valid_from: "2026-02-31", behavior: "fixo" }), 422, "valid_from"));
    check("comportamento inválido: 422 no campo behavior", erroDe(await classif(idCond, { valid_from: iso(-1), behavior: "talvez" }), 422, "behavior"));

    console.log("\nSeção 7: lançamentos do centro");
    const base = Date.now();
    await prisma.financialEntry.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({
        tenant_id: M.tenantId,
        entry_type: "expense" as const,
        category: "Marketing",
        amount: 5 + i,
        due_date: new Date(base - i * DIA),
        status: i === 7 || i === 41 ? ("cancelled" as const) : ("pending" as const),
        emporio_cost_center_id: idMkt,
      })),
    });
    const p1 = await chamar(O, R.lancs, "GET", "emporio/cost-centers/x/entries", undefined, idMkt);
    check("página 1: 50 lançamentos e um cursor", p1.status === 200 && p1.corpo.data.items.length === 50 && typeof p1.corpo.data.next_cursor === "string", `${p1.status} ${p1.corpo.data?.items?.length}`);
    const p2 = await chamar(O, R.lancs, "GET", `emporio/cost-centers/x/entries?cursor=${p1.corpo.data.next_cursor}`, undefined, idMkt);
    check("página 2: os 10 restantes e sem cursor", p2.status === 200 && p2.corpo.data.items.length === 10 && p2.corpo.data.next_cursor === null, `${p2.status} ${p2.corpo.data?.items?.length}`);
    const todas = [...p1.corpo.data.items, ...p2.corpo.data.items] as Dado[];
    check("60 lançamentos, sem repetir", new Set(todas.map((e) => e.id)).size === 60);
    check("data decrescente de ponta a ponta", todas.every((e, i) => i === 0 || Date.parse(todas[i - 1].due_date) >= Date.parse(e.due_date)));
    check("os 2 cancelados aparecem", todas.filter((e) => e.status === "cancelled").length === 2);
    check("os itens trazem valor numérico e datas ISO", typeof todas[0].amount === "number" && typeof todas[0].due_date === "string" && typeof todas[0].created_at === "string");
    check("cursor de outro centro: 422 no campo cursor", erroDe(await chamar(O, R.lancs, "GET", `emporio/cost-centers/x/entries?cursor=${todas[0].id}`, undefined, idEmb), 422, "cursor"));
    check("entries_count da folha na árvore = 60 (inclui cancelados)", porNome(await arvore(), "Marketing").entries_count === 60);
    check("centro que não existe: 404", (await chamar(O, R.lancs, "GET", "emporio/cost-centers/x/entries", undefined, "nao-existe")).status === 404);

    console.log("\nSeção 7b: lançamentos do centro por papel (dinheiro das lojas)");
    const centroLojas = await chamar(O, R.lista, "POST", "emporio/cost-centers", { name: "Por loja", parent_id: raizD.id });
    const idLojas = centroLojas.corpo.data.id as string;
    const lanc = (establishment_id: string | null, category: string) => ({
      tenant_id: M.tenantId, entry_type: "expense" as const, category, amount: 10, due_date: new Date(base), status: "pending" as const, emporio_cost_center_id: idLojas, establishment_id,
    });
    await prisma.financialEntry.createMany({
      data: [lanc(M.lojaId, "L1a"), lanc(M.lojaId, "L1b"), lanc(M.loja2Id, "L2"), lanc(null, "Sem loja")],
    });
    const verCats = async (tok: string) => {
      const r = await chamar(tok, R.lancs, "GET", "emporio/cost-centers/x/entries", undefined, idLojas);
      return { status: r.status, cats: ((r.corpo.data?.items ?? []) as Dado[]).map((e) => e.category).sort() };
    };
    const dono = await verCats(O);
    check("Dono vê os 4 lançamentos (todas as lojas e o sem loja)", dono.status === 200 && dono.cats.join() === "L1a,L1b,L2,Sem loja", j(dono));
    const fin = await verCats(M.tok.financeiro);
    check("Financeiro vê os 4 lançamentos", fin.status === 200 && fin.cats.length === 4, j(fin));
    const gest = await verCats(M.tok.gestor);
    check("Gestor da loja 1 vê só os da loja 1 (sem os da loja 2 nem o sem loja)", gest.status === 200 && gest.cats.join() === "L1a,L1b", j(gest));
    check("Vendedor não lê os lançamentos: 403", (await verCats(M.tok.vendedor)).status === 403);
    check("Caixa não lê os lançamentos do centro por loja: 403", (await verCats(M.tok.caixa)).status === 403);
    check("entries_count na árvore segue o total (4), mesmo para o Gestor", ((await chamar(M.tok.gestor, R.lista, "GET", "emporio/cost-centers")).corpo.data as Dado[]).find((c) => c.id === idLojas)?.entries_count === 4);

    // C37: a lista do subcentro traz a descrição digitada, além da categoria.
    const centroDesc = await criar("Com descrição", raizD.id);
    const idDesc = centroDesc.corpo.data.id as string;
    const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
    const avulsa = await criarContaAvulsaAction(prismaForTenant(M.tenantId), M.ownerAtor, {
      cost_center_id: idDesc, establishment_id: M.lojaId, description: "Panfleto da feira", amount: 10, due_date: new Date(), status: "pending", emporio_other_name: "Fulano",
    });
    check("(fixture C37) a conta avulsa nasceu", avulsa.ok, j(avulsa));
    const comDesc = (await chamar(O, R.lancs, "GET", "emporio/cost-centers/x/entries", undefined, idDesc)).corpo.data?.items as Dado[];
    check("C37: a conta avulsa vem com description igual à descrição digitada", comDesc?.[0]?.description === "Panfleto da feira", j(comDesc));
    const semDesc = (await chamar(O, R.lancs, "GET", "emporio/cost-centers/x/entries", undefined, idLojas)).corpo.data?.items as Dado[];
    check("C37: lançamento sem descrição manual vem com description null", semDesc?.length === 4 && semDesc.every((e) => e.description === null), j(semDesc?.[0]));

    console.log("\nSeção 8: exigirFolhaAtiva (a regra INV-CC-01 para quem lança)");
    const { exigirFolhaAtiva } = await import("@/lib/actions/emporio-centros-de-custo");
    const dbA = prismaForTenant(M.tenantId);
    const folha = (id: string, tipo: "despesa" | "receita") => runSerializableTenantTransaction(dbA, (tx: Dado) => exigirFolhaAtiva(tx, id, tipo));
    check("folha ativa do tipo certo: nulo", (await folha(idMkt, "despesa")) === null);
    const rPai = await folha(idFixas, "despesa");
    check("nó com filhos: NOT_A_LEAF no campo cost_center_id", rPai?.ok === false && rPai.code === "NOT_A_LEAF" && rPai.field === "cost_center_id", j(rPai));
    const rRaiz = await folha(raizD.id, "despesa");
    check("a raiz também é NOT_A_LEAF", rRaiz?.ok === false && rRaiz.code === "NOT_A_LEAF");
    const rTipo = await folha(idMkt, "receita");
    check("tipo errado: TYPE_MISMATCH", rTipo?.ok === false && rTipo.code === "TYPE_MISMATCH" && rTipo.field === "cost_center_id", j(rTipo));
    const rInativo = await folha(idInativa, "despesa");
    check("centro inativo: recusa no campo cost_center_id", rInativo?.ok === false && rInativo.field === "cost_center_id" && rInativo.code === "COST_CENTER_INACTIVE", j(rInativo));
    const rNada = await folha("nao-existe", "despesa");
    check("centro que não existe: 422 no campo cost_center_id", rNada?.ok === false && rNada.status === 422 && rNada.field === "cost_center_id", j(rNada));

    console.log("\nSeção 9: permissão, isolamento e Histórico");
    check("Gestor lê a árvore: 200", (await chamar(M.tok.gestor, R.lista, "GET", "emporio/cost-centers")).status === 200);
    check("Gestor não cria: 403", (await chamar(M.tok.gestor, R.lista, "POST", "emporio/cost-centers", { name: "Do gestor", parent_id: raizD.id })).status === 403);
    check("Gestor não inativa: 403", (await ativar(idMkt, false, M.tok.gestor)).status === 403);
    check("Gestor não move: 403", (await chamar(M.tok.gestor, R.mover, "POST", "emporio/cost-centers/x/move", { parent_id: idVar }, idMkt)).status === 403);
    check("Caixa não lê a árvore: 403", (await chamar(M.tok.caixa, R.lista, "GET", "emporio/cost-centers")).status === 403);
    check("Caixa não lê os lançamentos: 403", (await chamar(M.tok.caixa, R.lancs, "GET", "emporio/cost-centers/x/entries", undefined, idMkt)).status === 403);
    check("Financeiro lê e escreve: 201", (await chamar(M.tok.financeiro, R.lista, "POST", "emporio/cost-centers", { name: "Do financeiro", parent_id: raizD.id })).status === 201);
    check("o Gestor não mexeu em nada", (await noBanco(idMkt)).active === true && (await prisma.emporioCostCenter.count({ where: { tenant_id: M.tenantId, name: "Do gestor" } })) === 0);

    const B = await mundo(prisma, prismaForTenant, runSerializableTenantTransaction, E, "B");
    const listaB = (await chamar(B.tok.owner, R.lista, "GET", "emporio/cost-centers")).corpo.data as Dado[];
    check("outra conta tem a árvore dela, sem nenhum id da A", listaB.length === 17 && !listaB.some((c) => c.id === idMkt || c.id === raizD.id));
    check("outra conta edita centro da A: 404", (await chamar(B.tok.owner, R.um, "PATCH", "emporio/cost-centers/x", { name: "Invasor" }, idMkt)).status === 404);
    check("outra conta move centro da A: 404", (await chamar(B.tok.owner, R.mover, "POST", "emporio/cost-centers/x/move", { parent_id: listaB[0].id }, idMkt)).status === 404);
    check("outra conta inativa centro da A: 404", (await ativar(idMkt, false, B.tok.owner)).status === 404);
    check("outra conta classifica centro da A: 404", (await chamar(B.tok.owner, R.classif, "PUT", "emporio/cost-centers/x/classification", { valid_from: iso(-1), behavior: "fixo" }, idCond)).status === 404);
    check("outra conta lê lançamentos de centro da A: 404", (await chamar(B.tok.owner, R.lancs, "GET", "emporio/cost-centers/x/entries", undefined, idMkt)).status === 404);
    check("outra conta cria dentro de pai da A: 422 no campo parent_id", erroDe(await chamar(B.tok.owner, R.lista, "POST", "emporio/cost-centers", { name: "Invasor", parent_id: raizD.id }), 422, "parent_id"));
    check("o centro da A segue intacto", (await noBanco(idMkt)).name === "Marketing");

    console.log("\nSeção 10: a conta já estruturada ganha o nó das máquinas usadas quando alguém pede");
    const chave = "estoque_maquinas_usadas";
    await prisma.emporioCostCenter.deleteMany({ where: { tenant_id: B.tenantId, system_key: chave } });
    const dbB = prismaForTenant(B.tenantId);
    const pedir = () => runSerializableTenantTransaction(dbB, (tx: Dado) => E.idDoCentroDeSistema(tx, chave));
    const primeiro = await pedir();
    const segundo = await pedir();
    const nascidos = await prisma.emporioCostCenter.findMany({ where: { tenant_id: B.tenantId, system_key: chave } });
    const raizDeB = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: B.tenantId, parent_id: null, type: "despesa" } });
    check("o nó nasce uma vez só em duas chamadas, com o mesmo id", nascidos.length === 1 && primeiro === segundo && nascidos[0]?.id === primeiro, j(nascidos));
    check("sob a raiz de despesa, com o nome de fábrica", nascidos[0]?.parent_id === raizDeB.id && nascidos[0]?.type === "despesa" && nascidos[0]?.name === "Estoque de máquinas usadas", j(nascidos));

    const acoes = await prisma.emporioAuditLog.findMany({ where: { tenant_id: M.tenantId, action: { startsWith: "centro_de_custo." } }, select: { action: true } });
    const nomes = new Set(acoes.map((a) => a.action));
    check(
      "toda escrita gravou no Histórico (criar, editar, mover, ordenar, inativar, reativar, classificar)",
      ["criar", "editar", "mover", "ordenar", "inativar", "reativar", "classificar"].every((k) => nomes.has(`centro_de_custo.${k}`)),
      [...nomes].join(","),
    );
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M138 (Módulo 39, Empório): centros de custo passaram." : `\n❌ M138 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

function j(x: unknown) {
  return JSON.stringify(x);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const SENHA = "SenhaForte#2026";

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
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

/** Uma conta com a estrutura pronta, dono, gestor, financeiro e caixa com token. */
async function mundo(prisma: Dado, prismaForTenant: Dado, runSerializableTenantTransaction: Dado, E: Dado, rotulo: string) {
  const { papelFinanceiro } = await import("./_emporio-papel");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const t = await prisma.tenant.create({
    data: { name: `M138 ${rotulo} ${stamp}`, document: `M138${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.establishment.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: `Loja ${rotulo}` } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  await runSerializableTenantTransaction(prismaForTenant(t.id), (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
  const loja = await prisma.establishment.findFirstOrThrow({ where: { tenant_id: t.id } });
  const mk = async (suf: string, role: "OWNER" | "OPERADOR", extra: Dado = {}) =>
    prisma.user.create({
      data: { tenant_id: t.id, name: `M138 ${suf}`, email: `m138-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra },
    });
  const owner = await mk("own", "OWNER");
  const gestor = await mk("gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const financeiro = await mk("fin", "OPERADOR", papelFinanceiro());
  const caixa = await mk("caixa", "OPERADOR", { emporio_role: "caixa", emporio_keys: [] });
  const vendedor = await mk("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });
  const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: `Loja ${rotulo} 2` } });
  for (const u of [gestor, caixa, vendedor]) {
    await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: u.id, establishment_id: loja.id } });
  }
  const token = async (u: { email: string }) =>
    String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
  return {
    tenantId: t.id as string,
    ownerAtor: { id: owner.id as string, role: "OWNER" as const },
    lojaId: loja.id as string,
    loja2Id: loja2.id as string,
    tok: { owner: await token(owner), gestor: await token(gestor), financeiro: await token(financeiro), caixa: await token(caixa), vendedor: await token(vendedor) },
  };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
