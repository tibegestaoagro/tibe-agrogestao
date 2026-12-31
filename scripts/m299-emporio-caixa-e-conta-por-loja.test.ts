import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M299: Módulo 39 (Meu Empório), reunião de 29/12 (Q697 a Q699): o Caixa abre numa loja e a conta
 * bancária diz em quais lojas aparece. Escrita da spec e do plano (D8, D10, D11, D12, D15).
 *
 *   npx tsx scripts/m299-emporio-caixa-e-conta-por-loja.test.ts
 *
 * h: lojaDoCaixa (pura). a, b: a conta e as lojas. c: recusas. d: Caixa e Hoje com loja.
 * e: transferências. f: projeção e posição. g: a conta não se perde. i: loja principal.
 */

import { limparMundo, montarMundo, type AtorDeTeste } from "./_maquina-de-teste";

let falhas = 0;
let falhasNaSecao = 0;
let feitasNaSecao = 0;
const placar: string[] = [];
function check(nome: string, cond: boolean, detalhe?: unknown) {
  feitasNaSecao += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    falhasNaSecao += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 500)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resposta = { status: number; data: Dado; error: Dado };

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  falhasNaSecao = 0;
  feitasNaSecao = 0;
  let quebrou = false;
  try {
    await fn();
  } catch (e) {
    quebrou = true;
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 6).join(" | ") : String(e));
  }
  placar.push(`${nome}: ${feitasNaSecao - falhasNaSecao}/${feitasNaSecao}${quebrou ? " (interrompida)" : ""}`);
}

const ROTA = "@/app/api/v1/emporio";
const DIA = 86_400_000;

const MARQUE_UMA = "Marque pelo menos uma loja, ou escolha Todas as lojas.";
const SO_DA_EMPRESA = "Só dá para marcar loja ativa da empresa desta conta.";
const LOJA_ATIVA = "Escolha uma loja ativa.";
const NOTA_REDE = "A conta bancária é da rede inteira e só entra em Todas as lojas.";
const NOTA_SO_DA_LOJA = "Só as contas marcadas apenas para esta loja entram aqui. As outras são da rede e entram em Todas as lojas.";

async function main() {
  console.log("🏬 M299: Meu Empório, reunião de 29/12: Caixa por loja e conta por loja");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  // ============================================================ h (pura, sem banco)
  await rodar("h. lojaDoCaixa: a loja em que o Caixa abre", async () => {
    const D = (await import("@/lib/emporio/dinheiro-telas")) as Dado;
    const duas = [{ id: "a" }, { id: "b" }];
    const uma = [{ id: "a" }];
    const casos: [string, string | undefined, { id: string }[], string | null, string][] = [
      ['"todas" vale todas, mesmo com principal', "todas", duas, "a", ""],
      ['"todas" com uma loja visível só', "todas", uma, null, ""],
      ["a loja da URL, visível, vence a principal", "b", duas, "a", "b"],
      ["sem URL, uma loja visível só: ela", undefined, uma, "b", "a"],
      ["sem URL, várias: a principal visível", undefined, duas, "b", "b"],
      ["sem URL, várias e sem principal: todas", undefined, duas, null, ""],
      ["sem URL, principal fora do alcance ou arquivada: todas", undefined, duas, "z", ""],
      ["URL torta: cai na principal", "zzz", duas, "b", "b"],
      ["URL torta sem principal: todas", "zzz", duas, null, ""],
      ["URL torta com uma loja visível só: ela", "zzz", uma, null, "a"],
      ["URL vazia: como se não viesse", "", duas, "a", "a"],
      ["nenhuma loja visível: todas", undefined, [], "a", ""],
    ];
    for (const [nome, daUrl, visiveis, principal, esperado] of casos) {
      const veio = typeof D.lojaDoCaixa === "function" ? D.lojaDoCaixa(daUrl, visiveis, principal) : "(lojaDoCaixa não existe)";
      check(nome, veio === esperado, { veio, esperado });
    }
  });

  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const Fin = (await import("@/lib/actions/emporio-financeiro")) as Dado;
  const Proj = (await import("@/lib/actions/emporio-projecao")) as Dado;
  const RelFin = (await import("@/lib/actions/emporio-relatorios-financeiro")) as Dado;
  const Cfg = (await import("@/lib/actions/emporio-configuracoes")) as Dado;
  const Cat = (await import("@/lib/actions/emporio-catalogo")) as Dado;
  const Vd = (await import("@/lib/actions/emporio-vendedores")) as Dado;
  const Ven = (await import("@/lib/actions/emporio-vendas")) as Dado;
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { emitirCookieTenant } = await import("./_sessao-cookie");
  const { withCookie } = await import("./_escopo-de-requisicao");

  const tenants: string[] = [];
  const stamp = Date.now().toString(36);
  let seq = 0;
  const k = (p: string) => `m299-${stamp}-${p}-${(seq += 1)}`;

  const cookies = new Map<string, string>();
  async function cookieDe(ator: AtorDeTeste) {
    const guardado = cookies.get(ator.id);
    if (guardado) return guardado;
    const u = await P.user.findUnique({ where: { id: ator.id } });
    const c = await emitirCookieTenant(u.email);
    const header = `${c.nome}=${c.valor}`;
    cookies.set(ator.id, header);
    return header;
  }
  async function chamar(ator: AtorDeTeste, rota: string, metodo: string, url: string, corpo?: unknown, id?: string): Promise<Resposta> {
    const modulo = (await import(`${ROTA}/${rota}/route`)) as Dado;
    const request = new Request(`http://localhost/api/v1/emporio/${url}`, {
      method: metodo,
      ...(corpo === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }),
    });
    const cookie = await cookieDe(ator);
    const res = (await withCookie(cookie, () => modulo[metodo](request, { params: Promise.resolve({ id: id ?? "" }) }))) as Response;
    const json = await res.json().catch(() => ({}));
    return { status: res.status, data: json.data, error: json.error };
  }

  /** Mundo com L1 e L2 de uma empresa, uma loja arquivada e uma loja de outra empresa. */
  async function mundo(rotulo: string) {
    const M = await montarMundo(rotulo);
    tenants.push(M.tenantId);
    const companyId = (await P.establishment.findUnique({ where: { id: M.L1 } })).company_id as string;
    const outra = (await P.emporioCompany.create({ data: { tenant_id: M.tenantId, name: `Outra empresa ${rotulo} ${stamp}` } })).id as string;
    const lojaDe = async (nome: string, company: string, extra: Dado = {}) => {
      const l = await P.establishment.create({ data: { tenant_id: M.tenantId, name: `${nome} ${rotulo}`, company_id: company, ...extra } });
      await P.cashRegister.create({ data: { tenant_id: M.tenantId, establishment_id: l.id, number: 1 } });
      return l.id as string;
    };
    const arquivada = await lojaDe("Loja arquivada", companyId, { archived_at: new Date() });
    const deOutraEmpresa = await lojaDe("Loja de outra empresa", outra);
    const nomeDe = async (id: string) => (await P.establishment.findUnique({ where: { id } })).name as string;
    const mov = (extra: Dado) =>
      P.cashMovement.create({ data: { tenant_id: M.tenantId, direction: "entrada", origin: "implantacao", occurred_at: new Date(Date.now() - 1000), ...extra } });
    /** Grava a lista direto na tabela: as leituras são julgadas sem depender de `store_ids` na escrita. */
    const restringir = async (contaId: string, lojas: string[]) => {
      await P.emporioBankAccountStore.deleteMany({ where: { bank_account_id: contaId } });
      await P.emporioBankAccountStore.createMany({ data: lojas.map((establishment_id) => ({ tenant_id: M.tenantId, bank_account_id: contaId, establishment_id })) });
    };
    const contaCrua = async (nome: string, company = companyId) =>
      (await P.bankAccount.create({ data: { tenant_id: M.tenantId, company_id: company, name: `${nome} ${rotulo}`, bank: "Banco M299" } })).id as string;
    return { ...M, companyId, outra, arquivada, deOutraEmpresa, nomeDe, mov, restringir, contaCrua };
  }

  const linhasDe = async (contaId: string) =>
    ((await P.emporioBankAccountStore.findMany({ where: { bank_account_id: contaId } })) as Dado[]).map((l) => l.establishment_id as string).sort().join(",");
  const listar = async (M: Dado, opts: Dado = {}) => {
    const r = await Cx.listarContasAction(M.db, M.owner, opts);
    if (!r.ok) throw new Error(`listarContas: ${JSON.stringify(r)}`);
    return r.data as Dado[];
  };
  const tem = (lista: Dado[], id: string) => lista.some((c) => (c.id ?? c.bank_account_id) === id);

  try {
    const A = await mundo("M299");
    const B = await mundo("M299B");
    const { db, owner, L1, L2 } = A;
    const [N1] = [await A.nomeDe(L1)];
    const criar = (input: Dado) => Cx.criarContaAction(db, owner, { bank: "Banco M299", company_id: A.companyId, ...input });
    let cTodas = "";
    let cL1 = "";

    // ============================================================ a
    await rodar("a. conta sem store_ids vale em todas", async () => {
      const r = await criar({ name: `M299 todas ${stamp}` });
      check("(controle) a conta é criada", r.ok === true, r);
      cTodas = r.data.id;
      check("a view diz all_stores true e stores vazio", r.data.all_stores === true && Array.isArray(r.data.stores) && r.data.stores.length === 0, r.data);
      check("(controle) aparece na lista da Loja 1", tem(await listar(A, { establishment_id: L1 }), cTodas));
      check("(controle) aparece na lista da Loja 2 e sem loja", tem(await listar(A, { establishment_id: L2 }), cTodas) && tem(await listar(A), cTodas));
    });

    // ============================================================ b
    await rodar("b. conta marcada para a Loja 1", async () => {
      const r = await criar({ name: `M299 só L1 ${stamp}`, store_ids: [L1] });
      cL1 = r.data?.id ?? "";
      check("a view diz all_stores false e a Loja 1 com nome", r.ok && r.data.all_stores === false && JSON.stringify(r.data.stores) === JSON.stringify([{ id: L1, name: N1 }]), r.data);
      check("gravou uma linha, a da Loja 1", (await linhasDe(cL1)) === L1, await linhasDe(cL1));
      const h = await db.emporioAuditLog.findFirst({ where: { action: "conta_bancaria.criar", target_id: cL1 } });
      check("o Histórico da criação cita a loja", !!h && h.summary.includes(N1), h?.summary);
      // A leitura não depende da escrita: a linha é garantida aqui.
      await A.restringir(cL1, [L1]);
      check("(controle) aparece na Loja 1", tem(await listar(A, { establishment_id: L1 }), cL1));
      check("some da Loja 2", !tem(await listar(A, { establishment_id: L2 }), cL1));
      check("(controle) aparece sem loja escolhida", tem(await listar(A), cL1));

      const edita = await Cx.editarContaAction(db, owner, cL1, { name: `M299 só L1 renomeada ${stamp}` });
      check("editar sem store_ids não mexe nas lojas", edita.ok && edita.data.all_stores === false && (await linhasDe(cL1)) === L1, edita);
      const todas = await Cx.editarContaAction(db, owner, cL1, { store_ids: null });
      check("store_ids nulo volta a todas", todas.ok && todas.data.all_stores === true && (await linhasDe(cL1)) === "", todas);
      const duas = await Cx.editarContaAction(db, owner, cL1, { store_ids: [L1, L2] });
      check("store_ids com duas lojas grava as duas", duas.ok && duas.data.all_stores === false && (await linhasDe(cL1)) === [L1, L2].sort().join(","), duas);
      const h2 = await db.emporioAuditLog.findMany({ where: { action: "conta_bancaria.editar", target_id: cL1 } });
      check("o Histórico da edição cita a Loja 1", (h2 as Dado[]).some((x) => x.summary.includes(N1)), (h2 as Dado[]).map((x) => x.summary));

      const rota = await chamar(owner, "bank-accounts", "POST", "bank-accounts", { name: `M299 pela rota ${stamp}`, bank: "Banco M299", company_id: A.companyId, store_ids: [L2] });
      check("a rota POST aceita store_ids", rota.status === 201 && rota.data?.all_stores === false && rota.data?.stores?.[0]?.id === L2, rota);
      const patch = await chamar(owner, "bank-accounts/[id]", "PATCH", `bank-accounts/${rota.data?.id}`, { store_ids: null }, rota.data?.id);
      check("a rota PATCH aceita store_ids nulo", patch.status === 200 && patch.data?.all_stores === true, patch);
      await A.restringir(cL1, [L1]);
    });

    // ============================================================ c
    await rodar("c. as recusas de store_ids", async () => {
      const alvo = await A.contaCrua("Alvo das recusas");
      await A.restringir(alvo, [L1]);
      const casos: [string, unknown, string][] = [
        ["lista vazia", [], MARQUE_UMA],
        ["loja de outra empresa", [A.deOutraEmpresa], SO_DA_EMPRESA],
        ["loja arquivada", [A.arquivada], SO_DA_EMPRESA],
        ["loja que não existe", ["loja-que-nao-existe"], SO_DA_EMPRESA],
        ["loja de outra conta do sistema", [B.L1], SO_DA_EMPRESA],
      ];
      for (const [nome, store_ids, frase] of casos) {
        const antes = await db.bankAccount.count();
        const c = await criar({ name: `M299 recusa ${nome} ${stamp}`, store_ids });
        check(`criar, ${nome}: 422 em store_ids, "${frase}", sem conta nova`, c.ok === false && c.status === 422 && c.field === "store_ids" && c.message === frase && (await db.bankAccount.count()) === antes, c);
        const e = await Cx.editarContaAction(db, owner, alvo, { store_ids });
        check(`editar, ${nome}: 422 em store_ids, sem mexer nas lojas`, e.ok === false && e.status === 422 && e.field === "store_ids" && e.message === frase && (await linhasDe(alvo)) === L1, e);
      }
      const troca = await Cx.editarContaAction(db, owner, alvo, { company_id: A.outra });
      check(`trocar a empresa sem mandar lojas novas: 422 em store_ids, "${SO_DA_EMPRESA}"`, troca.ok === false && troca.status === 422 && troca.field === "store_ids" && troca.message === SO_DA_EMPRESA, troca);
      check("a conta segue na empresa de antes", (await P.bankAccount.findUnique({ where: { id: alvo } })).company_id === A.companyId);
      const junto = await Cx.editarContaAction(db, owner, alvo, { company_id: A.outra, store_ids: [A.deOutraEmpresa] });
      check("trocar a empresa com a loja da empresa nova passa", junto.ok === true && (await linhasDe(alvo)) === A.deOutraEmpresa, junto);
    });

    // ============================================================ d
    await rodar("d. Caixa e Hoje com a loja escolhida", async () => {
      const soL1 = await A.contaCrua("Caixa só L1");
      const soL2 = await A.contaCrua("Caixa só L2");
      const dividida = await A.contaCrua("Caixa L1 e L2");
      const geral = await A.contaCrua("Caixa geral");
      await A.restringir(soL1, [L1]);
      await A.restringir(soL2, [L2]);
      await A.restringir(dividida, [L1, L2]);
      const reg1 = (await db.cashRegister.findFirst({ where: { establishment_id: L1, number: 1 } })).id;
      const m = {
        gaveta1: await A.mov({ establishment_id: L1, cash_register_id: reg1, amount: 1 }),
        gerencia1: await A.mov({ manager_establishment_id: L1, amount: 2 }),
        gerencia2: await A.mov({ manager_establishment_id: L2, amount: 3 }),
        soL1: await A.mov({ bank_account_id: soL1, amount: 4 }),
        soL2: await A.mov({ bank_account_id: soL2, amount: 5 }),
        dividida: await A.mov({ bank_account_id: dividida, amount: 6 }),
        geral: await A.mov({ bank_account_id: geral, amount: 7 }),
      };
      const ler = async (opts: Dado) => {
        const r = await Cx.lerCaixaAction(db, owner, { mov_page: 1, mov_per_page: 100, ...opts });
        if (!r.ok) throw new Error(`lerCaixa: ${JSON.stringify(r)}`);
        return r.data as Dado;
      };
      const v1 = await ler({ establishment_id: L1 });
      const v2 = await ler({ establishment_id: L2 });
      const vt = await ler({});
      check("contas da Loja 1: a dela, a dividida e a geral, sem a da Loja 2", tem(v1.accounts, soL1) && tem(v1.accounts, dividida) && tem(v1.accounts, geral) && !tem(v1.accounts, soL2), v1.accounts);
      check("contas da Loja 2: sem a marcada só para a Loja 1", !tem(v2.accounts, soL1) && tem(v2.accounts, soL2) && tem(v2.accounts, dividida), v2.accounts);
      check("(controle) sem loja, todas as contas", [soL1, soL2, dividida, geral].every((id) => tem(vt.accounts, id)), vt.accounts);
      const ids = new Set((v1.movements as Dado[]).map((x) => x.id));
      check("(controle) movimentos da Loja 1: a gaveta e a gerência dela", ids.has(m.gaveta1.id) && ids.has(m.gerencia1.id) && !ids.has(m.gerencia2.id), [...ids]);
      check("movimentos da Loja 1: a conta marcada só para ela", ids.has(m.soL1.id), v1.movements);
      check("(controle) movimentos da Loja 1: nem a conta compartilhada nem a geral", !ids.has(m.dividida.id) && !ids.has(m.geral.id) && !ids.has(m.soL2.id), v1.movements);
      const ids2 = new Set((v2.movements as Dado[]).map((x) => x.id));
      check("movimentos da Loja 2 não trazem a conta da Loja 1", !ids2.has(m.soL1.id) && ids2.has(m.soL2.id) && ids2.has(m.gerencia2.id), v2.movements);
      check("cada caixa da loja diz a chave de confirmação", v1.drawers.length > 0 && v1.drawers.every((d: Dado) => d.handover_confirmation_required === false), v1.drawers);
      await P.establishment.update({ where: { id: L2 }, data: { handover_confirmation_required: true } });
      const ligada = (await ler({})).drawers as Dado[];
      const chaveDe = (loja: string) => ligada.find((d) => d.establishment_id === loja)?.handover_confirmation_required;
      check("com a chave ligada na Loja 2, o caixa dela diz true e o da Loja 1 false", chaveDe(L2) === true && chaveDe(L1) === false, [chaveDe(L1), chaveDe(L2)]);
      await P.establishment.update({ where: { id: L2 }, data: { handover_confirmation_required: false } });

      const h = await Fin.lerResumoHojeAction(db, owner, { establishment_id: L2 });
      const contas = ((h.data?.positions ?? []) as Dado[]).filter((p) => p.kind === "conta");
      check("Hoje da Loja 2: só as contas que valem para ela", h.ok && !tem(contas, soL1) && tem(contas, soL2) && tem(contas, dividida) && tem(contas, geral), contas);
    });

    // ============================================================ e
    await rodar("e. transferências com a loja escolhida", async () => {
      const c2 = await A.contaCrua("Transf só L2");
      const c3 = await A.contaCrua("Transf só L2 bis");
      const c1 = await A.contaCrua("Transf só L1");
      const geral = await A.contaCrua("Transf geral");
      await A.restringir(c2, [L2]);
      await A.restringir(c3, [L2]);
      await A.restringir(c1, [L1]);
      await A.mov({ manager_establishment_id: L1, amount: 100 });
      await A.mov({ manager_establishment_id: L2, amount: 100 });
      for (const id of [c1, c2, geral]) await A.mov({ bank_account_id: id, amount: 100 });
      const transferir = async (from: Dado, to: Dado) => {
        const r = await Cx.transferirCaixaAction(db, owner, { operation_key: k("tr"), from, to, amount: 1 });
        if (!r.ok) throw new Error(`transferir: ${JSON.stringify(r)}`);
        return r.data.id as string;
      };
      const entreContasDaL2 = await transferir({ bank_account_id: c2 }, { bank_account_id: c3 });
      const daGerencia1 = await transferir({ manager_establishment_id: L1 }, { bank_account_id: c2 });
      const daGerencia2 = await transferir({ manager_establishment_id: L2 }, { bank_account_id: c3 });
      const daGeral = await transferir({ bank_account_id: geral }, { bank_account_id: c2 });
      const daContaDaL1 = await transferir({ bank_account_id: c1 }, { bank_account_id: c3 });
      // Ponta em gaveta é dado antigo ou passagem entre gavetas: plantada direto na tabela.
      const caixaDe = async (loja: string) => (await db.cashRegister.findFirst({ where: { establishment_id: loja, number: 1 } })).id as string;
      const plantar = async (data: Dado) =>
        (await P.cashTransfer.create({ data: { tenant_id: A.tenantId, operation_key: k("gav"), amount: 1, created_by_user_id: owner.id, ...data } })).id as string;
      const daGaveta1 = await plantar({ from_establishment_id: L1, from_cash_register_id: await caixaDe(L1), to_bank_account_id: c2 });
      const paraGaveta1 = await plantar({ from_bank_account_id: c3, to_establishment_id: L1, to_cash_register_id: await caixaDe(L1) });
      const daGaveta2 = await plantar({ from_establishment_id: L2, from_cash_register_id: await caixaDe(L2), to_bank_account_id: c3 });
      const dia = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);
      const lista = async (opts: Dado) => {
        const r = await Cx.listarTransferenciasAction(db, owner, { de: dia, ate: dia, ...opts });
        if (!r.ok) throw new Error(`transferências: ${JSON.stringify(r)}`);
        return new Set((r.data as Dado[]).map((t) => t.id as string));
      };
      const l1 = await lista({ establishment_id: L1 });
      const semLoja = await lista({});
      check("(controle) a lista sem loja tem as cinco", [entreContasDaL2, daGerencia1, daGerencia2, daGeral, daContaDaL1].every((id) => semLoja.has(id)), [...semLoja]);
      check("(controle) Loja 1: traz a da gerência dela, a da conta geral e a da conta dela", l1.has(daGerencia1) && l1.has(daGeral) && l1.has(daContaDaL1), [...l1]);
      check("Loja 1: não traz a transferência entre contas só da Loja 2", !l1.has(entreContasDaL2), [...l1]);
      check("Loja 1: não traz a da gerência da Loja 2 para a conta da Loja 2", !l1.has(daGerencia2), [...l1]);
      const l2 = await lista({ establishment_id: L2 });
      check("(controle) Loja 2: traz as que chegam nas contas dela, inclusive a vinda da gerência da Loja 1", l2.has(daGerencia1) && l2.has(entreContasDaL2) && l2.has(daGerencia2), [...l2]);
      check("(controle) Loja 1: traz a que sai da gaveta dela e a que entra na gaveta dela", l1.has(daGaveta1) && l1.has(paraGaveta1), [...l1]);
      check("Loja 1: não traz a da gaveta da Loja 2 para a conta da Loja 2", !l1.has(daGaveta2), [...l1]);
    });

    // ============================================================ f
    await rodar("f. projeção e posição por lugar, por loja", async () => {
      const F = await mundo("M299F");
      const geral = await F.contaCrua("Proj geral");
      const soL1 = await F.contaCrua("Proj só L1");
      const dividida = await F.contaCrua("Proj L1 e L2");
      const reg = (await F.db.cashRegister.findFirst({ where: { establishment_id: F.L1, number: 1 } })).id;
      await F.mov({ establishment_id: F.L1, cash_register_id: reg, amount: 10 });
      await F.mov({ manager_establishment_id: F.L1, amount: 20 });
      await F.mov({ bank_account_id: geral, amount: 100 });
      await F.mov({ bank_account_id: soL1, amount: 500 });
      await F.mov({ bank_account_id: dividida, amount: 70 });
      await F.restringir(dividida, [F.L1, F.L2]);
      const projecao = async (loja: string) => {
        const r = await Proj.lerFluxoProjetadoAction(F.db, F.owner, { establishment_id: loja, days: 30 });
        if (!r.ok) throw new Error(`projeção: ${JSON.stringify(r)}`);
        return r.data as Dado;
      };
      const de = new Date(Date.now() - DIA);
      const posicao = async (loja: string) => {
        const r = await RelFin.lerPosicaoPorLugarAction(F.db, F.owner, { establishment_id: loja, de, ate: new Date() });
        if (!r.ok) throw new Error(`posição: ${JSON.stringify(r)}`);
        return r.data as Dado;
      };
      const contas = (p: Dado) => (p.places as Dado[]).filter((x) => x.kind === "conta").map((x) => x.id as string).sort().join(",");

      const antes = await projecao(F.L1);
      check("(controle) sem conta só da loja: saldo de abertura 30, gaveta mais gerência", antes.opening_balance === 30, antes.opening_balance);
      check("(controle) e a nota de hoje", antes.notes.includes(NOTA_REDE), antes.notes);

      await F.restringir(soL1, [F.L1]);
      const v1 = await projecao(F.L1);
      check("a conta só da Loja 1 entra no saldo de abertura: 530", v1.opening_balance === 530, v1.opening_balance);
      check("a nota nova, no lugar da antiga", v1.notes.includes(NOTA_SO_DA_LOJA) && !v1.notes.includes(NOTA_REDE), v1.notes);
      const p1 = await posicao(F.L1);
      check("posição por lugar da Loja 1: só a conta marcada apenas para ela", contas(p1) === soL1, p1.places);
      check("e o total é 530", p1.total_balance === 530, p1.total_balance);
      const v2 = await projecao(F.L2);
      check("(controle) a Loja 2 não recebe a conta da Loja 1 nem a compartilhada", v2.opening_balance === 0 && v2.notes.includes(NOTA_REDE), [v2.opening_balance, v2.notes]);
      check("(controle) posição da Loja 2 sem conta", contas(await posicao(F.L2)) === "", await posicao(F.L2));

      await F.restringir(geral, [F.L1]);
      await F.restringir(dividida, [F.L1]);
      const v3 = await projecao(F.L1);
      check("todas as contas ativas só desta loja: as três entram (700)", v3.opening_balance === 700, v3.opening_balance);
      check("e nenhuma das duas notas de conta", !v3.notes.includes(NOTA_REDE) && !v3.notes.includes(NOTA_SO_DA_LOJA), v3.notes);
      // A posição por lugar não tem notas (PosicaoPorLugarView): a D12 só muda as contas que entram.
      const p3 = await posicao(F.L1);
      check("posição por lugar com todas as contas só desta loja: as três, total 700", contas(p3) === [geral, soL1, dividida].sort().join(",") && p3.total_balance === 700, p3);
    });

    // ============================================================ g
    await rodar("g. a conta não se perde", async () => {
      const velha = await A.contaCrua("Só de loja arquivada");
      await A.restringir(velha, [A.arquivada]);
      await A.mov({ bank_account_id: velha, amount: 9 });
      const todas = await listar(A);
      const view = todas.find((c) => c.id === velha);
      check("conta marcada só para loja arquivada segue em Todas as lojas, sem all_stores", !!view && view.all_stores === false, view);
      check("e não aparece na Loja 1", !tem(await listar(A, { establishment_id: L1 }), velha));
      const lida = await Cx.lerCaixaAction(db, owner, {});
      check("(controle) o Caixa em Todas as lojas a traz", lida.ok && tem(lida.data.accounts, velha), lida.data?.accounts);
      const e = await Cx.editarContaAction(db, owner, velha, { name: `M299 velha renomeada ${stamp}` });
      check("(controle) continua editável pelo nome", e.ok === true, e);

      // A venda de outra loja continua caindo na conta marcada só para a Loja 1.
      const alvo = await A.contaCrua("Recebe o Pix da Loja 2");
      await A.restringir(alvo, [L1]);
      await P.establishment.update({ where: { id: L2 }, data: { pix_bank_account_id: alvo } });
      const preco = await Cat.definirPrecoAction(db, owner, { establishment_id: L2, presentation_id: A.produto.p, price: 10 });
      if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);
      const vendedor = await Vd.cadastrarVendedorAction(db, owner, { name: `M299 Vendedor ${stamp}`, commission_pct: 0 });
      if (!vendedor.ok) throw new Error(`vendedor: ${JSON.stringify(vendedor)}`);
      const turno = await abrirTurnoDeTeste(db, owner, L2);
      const venda = await Ven.venderAction(db, owner, {
        operation_key: k("venda"), establishment_id: L2, customer_id: (await garantirConsumidorFinal(db)).id, cash_register_id: turno.cash_register_id,
        seller_id: vendedor.data.id, items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 1 }], payments: [{ kind: "pix", amount: 10 }],
      });
      const entrada = await db.cashMovement.findMany({ where: { bank_account_id: alvo } });
      check("(controle) o Pix da Loja 2 cai na conta marcada só para a Loja 1", venda.ok === true && entrada.length === 1 && Number(entrada[0].amount) === 10, [venda, entrada]);
    });

    // ============================================================ i
    await rodar("i. a loja principal", async () => {
      const inicial = await Cfg.salvarConfiguracoesAction(db, owner, { quote_validity_days: 11, quote_footer: "M299 rodapé", receipt_width: 58 });
      if (!inicial.ok) throw new Error(`configurações: ${JSON.stringify(inicial)}`);
      const patch = (main_establishment_id: string | null) => chamar(owner, "settings", "PATCH", "settings", { main_establishment_id });
      const ver = () => chamar(owner, "settings", "GET", "settings");
      const gravada = async () => (await P.emporioSettings.findUnique({ where: { tenant_id: A.tenantId } }))?.main_establishment_id ?? null;
      const outros = (d: Dado) => [d?.quote_validity_days, d?.quote_footer, d?.receipt_width, d?.sale_footer];

      const v0 = await ver();
      check("a view devolve os três campos, nulos de começo", v0.data?.main_establishment_id === null && v0.data?.main_establishment_name === null && v0.data?.main_establishment_archived === false, v0.data);
      const r = await patch(L2);
      check("PATCH só com main_establishment_id: 200", r.status === 200 && r.data?.main_establishment_id === L2, r);
      check("devolve o nome e arquivada false", r.data?.main_establishment_name === (await A.nomeDe(L2)) && r.data?.main_establishment_archived === false, r.data);
      check("gravou", (await gravada()) === L2, await gravada());
      check("gravou sem mexer nos outros campos", (await gravada()) === L2 && JSON.stringify(outros((await ver()).data)) === JSON.stringify(outros(inicial.data)), (await ver()).data);
      for (const [nome, id] of [["loja arquivada", A.arquivada], ["loja que não existe", "loja-que-nao-existe"], ["loja de outra conta do sistema", B.L1]] as const) {
        const nao = await patch(id);
        check(`${nome}: 422 VALIDATION_ERROR em main_establishment_id, "${LOJA_ATIVA}"`, nao.status === 422 && nao.error?.code === "VALIDATION_ERROR" && nao.error?.field === "main_establishment_id" && nao.error?.message === LOJA_ATIVA, nao);
        check(`${nome}: a principal não muda`, (await gravada()) === L2, await gravada());
      }
      const nulo = await patch(null);
      check("aceita nulo", nulo.status === 200 && nulo.data?.main_establishment_id === null && (await gravada()) === null, nulo);

      await P.emporioSettings.update({ where: { tenant_id: A.tenantId }, data: { main_establishment_id: L2 } });
      await P.establishment.update({ where: { id: L2 }, data: { archived_at: new Date() } });
      const arq = await ver();
      check("principal arquivada depois: a view avisa", arq.data?.main_establishment_id === L2 && arq.data?.main_establishment_archived === true, arq.data);
    });
  } finally {
    for (const id of tenants) {
      const w = { where: { tenant_id: id } };
      for (const m of ["emporioAuditLog", "cashMovement", "cashTransfer", "emporioSalePayment", "emporioSaleItem", "emporioSale", "cashHandover", "cashCount", "cashSession"]) {
        await P[m].deleteMany(w).catch(() => undefined);
      }
      await limparMundo(id);
    }
    await prisma.$disconnect();
  }

  console.log(`\nPlacar:\n  ${placar.join("\n  ")}`);
  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M299 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
