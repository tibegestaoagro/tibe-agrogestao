import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M203: Módulo 39 (Empório), ajustes do financeiro, Onda 3, Task 2: arquivar a conta (o antigo Cancelar) e trazê-la de
 * volta, no A pagar e no A receber (C168, C169, C170).
 * Roda: `npm run test:m203`
 *
 * Prova: o arquivar grava a marca e a nota `Arquivada: `; a lista `archived` (A pagar) e a de arquivadas do A receber;
 * o desarquivar (volta a pending, sem a marca, com a nota `Voltou do arquivo.`); as recusas (não arquivada, compra e venda
 * cancelada, permissão, mês fechado, outro tenant); a despesa fixa (a ocorrência arquivada não volta sozinha, nem pela
 * geração do mês nem pela edição do rateio; depois de desarquivada deixa de ser "à mão"); a cancelada pelo sistema não
 * é arquivada; e a conta antiga migrada (nota `Cancelada: ` com a marca) aparece e volta.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🗄️ M203: Módulo 39 (Empório), Onda 3: arquivar a conta e trazer de volta\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
let seq = 0;
const diaUtc = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction, createLinkedEntry } = await import("@/lib/financial");
  const { papelDeFixture } = await import("./_emporio-papel");
  const E = await import("@/lib/emporio/estrutura");
  const M = await import("@/lib/emporio/mes");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Rc = await import("@/lib/actions/emporio-receber");
  const Dp = await import("@/lib/actions/emporio-despesas");
  const { CATEGORIA_FRETE } = await import("@/lib/emporio/frete");
  const { juntarNota } = await import("@/lib/emporio/arquivo-de-conta");
  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;

  try {
    const atual = M.mesAtualEmBrasilia();
    const mesAtualTxt = M.textoDoMes(atual);
    const mesPassado = M.textoDoMes(M.somarMeses(atual, -1));
    const ultimoDia = new Date(Date.UTC(atual.ano, atual.mes - 1, 0)).getUTCDate();
    const diaDoMesPassado = `${mesPassado}-${String(ultimoDia).padStart(2, "0")}`;

    const montarTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M203${rotulo} ${stamp}`, document: `M203${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      await P.emporioSettings.upsert({
        where: { tenant_id: t.id },
        create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
        update: {},
      });
      const emp = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa ${rotulo} ${stamp}` } });
      const u = await prisma.user.create({
        data: { tenant_id: t.id, name: `M203 own ${rotulo}`, email: `m203-own-${rotulo}-${stamp}@teste.local`, password_hash: hash, role: "OWNER", ...papelDeFixture("OWNER") },
      });
      const dono = { id: u.id as string, role: "OWNER" as const };
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      const l = await Cat.criarEstabelecimentoAction(db, dono, { name: `Loja ${rotulo} ${stamp}`, company_id: emp.id } as Dado);
      if (!l.ok) throw new Error(`loja: ${j(l)}`);
      return { t, emp, dono, db, loja: l.data.id as string };
    };

    const A = await montarTenant("A");
    const B = await montarTenant("B");
    const { t, db, dono, loja: lojaA } = A;
    const lojaA2Res = await Cat.criarEstabelecimentoAction(db, dono, { name: `Loja A2 ${stamp}`, company_id: A.emp.id } as Dado);
    if (!lojaA2Res.ok) throw new Error(`loja A2: ${j(lojaA2Res)}`);
    const lojaA2 = lojaA2Res.data.id as string;

    const mkPapel = async (papel: string, emporioRole: string, lojas: string[]) => {
      const u = await prisma.user.create({
        data: { tenant_id: t.id, name: `M203 ${papel}`, email: `m203-${papel}-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", emporio_role: emporioRole as Dado, emporio_keys: [] },
      });
      for (const l of lojas) await prisma.userEstablishment.create({ data: { tenant_id: t.id, user_id: u.id, establishment_id: l } });
      return { id: u.id as string, role: "OPERADOR" as const };
    };
    const gestor = await mkPapel("gestor", "gestor", [lojaA]);
    const vendedor = await mkPapel("vendedor", "vendedor", [lojaA]);

    const centro = async (tx: Dado, chave: string) => (await E.idDoCentroDeSistema(tx, chave as Dado)) as string;
    const despesa = await runSerializableTenantTransaction(db, (tx: Dado) => centro(tx, "a_classificar"));
    const receita = await runSerializableTenantTransaction(db, (tx: Dado) => centro(tx, "receitas_a_classificar"));

    const avulsa = async (loja: string, vencimento: string, valor = 100) => {
      const r = await Dp.criarContaAvulsaAction(db, dono, {
        emporio_other_name: "Fornecedor de teste", establishment_id: loja, description: `Conta M203 ${(seq += 1)}`, amount: valor,
        due_date: diaUtc(vencimento), status: "pending", cost_center_id: despesa,
      } as Dado);
      if (!r.ok) throw new Error(`avulsa: ${j(r)}`);
      return r.data.entry.entry_id as string;
    };
    const aReceber = async (parcelas: { amount: number; due_date: string }[]) => {
      const r = await Rc.criarContaAReceberAction(db, dono, {
        establishment_id: lojaA, other_name: "Cliente M203", cost_center_id: receita, description: `Receber M203 ${(seq += 1)}`,
        amount: parcelas.reduce((s, p) => s + p.amount, 0), issued_on: diaUtc(`${mesPassado}-01`),
        parcelas: parcelas.map((p) => ({ amount: p.amount, due_date: diaUtc(p.due_date) })),
      } as Dado);
      if (!r.ok) throw new Error(`receber: ${j(r)}`);
      return r.data.entries.map((e: Dado) => e.id as string);
    };
    const entrada = (id: string) => P.financialEntry.findFirst({ where: { id } }) as Promise<Dado>;
    const idsDoArquivo = async () => {
      const r = await Dp.listarContasAPagarAction(db, dono, { status: "archived", limit: 500 });
      return r.ok ? (r.data as Dado[]) : [];
    };
    const naLista = async (status: "pending" | "archived" | "cancelled" | "all", id: string) => {
      const r = await Dp.listarContasAPagarAction(db, dono, { status, limit: 500 });
      return r.ok && (r.data as Dado[]).some((c) => c.entry_id === id);
    };
    const receberArquivadas = async (ator: Dado = dono, filtro: Dado = {}) => {
      const r = await Rc.listarContasAReceberArquivadasAction(db, ator, filtro);
      return r.ok ? (r.data as Dado[]) : [];
    };

    // ------------------------------------------------------------------ 1. arquivar e voltar (A pagar, avulsa)
    console.log("1. A pagar: arquivar e voltar");
    const e1 = await avulsa(lojaA, `${mesAtualTxt}-28`);
    const sem = await Dp.cancelarContaAction(db, dono, { entry_id: e1, reason: "  " });
    check("arquivar sem motivo: 422 em reason", sem.ok === false && sem.status === 422 && sem.field === "reason", j(sem));
    const ar1 = await Dp.cancelarContaAction(db, dono, { entry_id: e1, reason: "Lançada em dobro" });
    check("arquivar devolve a view com archived_at e archive_reason", ar1.ok && !!(ar1.data as Dado).archived_at && (ar1.data as Dado).archive_reason === "Lançada em dobro" && (ar1.data as Dado).status === "cancelled", j(ar1));
    const l1 = await entrada(e1);
    check("grava status cancelled, a marca e a nota Arquivada: ", l1.status === "cancelled" && l1.emporio_archived_at instanceof Date && l1.notes === "Arquivada: Lançada em dobro", j([l1.status, l1.emporio_archived_at, l1.notes]));
    check("sai da lista padrão (pending)", !(await naLista("pending", e1)));
    check("aparece em archived", await naLista("archived", e1));
    check("o status cancelled de hoje não mudou: ela segue ali", await naLista("cancelled", e1));
    check("o archived traz o motivo", (await idsDoArquivo()).find((c) => c.entry_id === e1)?.archive_reason === "Lançada em dobro");
    const e1b = await avulsa(lojaA, `${mesAtualTxt}-27`);
    await new Promise((r) => setTimeout(r, 15));
    await Dp.cancelarContaAction(db, dono, { entry_id: e1b, reason: "Outra" });
    const ordem = (await idsDoArquivo()).map((c) => c.entry_id as string);
    check("archived vem da mais recente para a mais antiga", ordem.indexOf(e1b) >= 0 && ordem.indexOf(e1b) < ordem.indexOf(e1), j(ordem));
    const dupla = await Dp.cancelarContaAction(db, dono, { entry_id: e1, reason: "de novo" });
    check("arquivar de novo: 409 ENTRY_CANCELED (recusa de antes)", dupla.ok === false && dupla.code === "ENTRY_CANCELED" && dupla.status === 409, j(dupla));

    const dv1 = await Dp.desarquivarContaAction(db, dono, e1);
    const l1b = await entrada(e1);
    check("desarquivar devolve pending, sem marca na view", dv1.ok && (dv1.data as Dado).status === "pending" && (dv1.data as Dado).archived_at === null && (dv1.data as Dado).archive_reason === null, j(dv1));
    check("grava pending, tira a marca e acrescenta a nota Voltou do arquivo.", l1b.status === "pending" && l1b.emporio_archived_at === null && l1b.notes === "Arquivada: Lançada em dobro | Voltou do arquivo.", j([l1b.status, l1b.notes]));
    check("volta para a lista padrão e sai de archived", (await naLista("pending", e1)) && !(await naLista("archived", e1)));
    const dv1b = await Dp.desarquivarContaAction(db, dono, e1);
    check("desarquivar a que já voltou: 422 ENTRY_NOT_ARCHIVED", dv1b.ok === false && dv1b.code === "ENTRY_NOT_ARCHIVED" && dv1b.status === 422 && dv1b.message === "Esta conta não está arquivada.", j(dv1b));
    const re = await Dp.cancelarContaAction(db, dono, { entry_id: e1, reason: "Segunda vez" });
    check("arquivar a que voltou funciona e a nota acumula", re.ok && (await entrada(e1)).notes === "Arquivada: Lançada em dobro | Voltou do arquivo. | Arquivada: Segunda vez", j(re));
    check("o motivo lido é o da última nota", (await idsDoArquivo()).find((c) => c.entry_id === e1)?.archive_reason === "Segunda vez");

    const ePend = await avulsa(lojaA, `${mesAtualTxt}-26`);
    const dvPend = await Dp.desarquivarContaAction(db, dono, ePend);
    check("desarquivar conta pendente comum: 422 ENTRY_NOT_ARCHIVED", dvPend.ok === false && dvPend.code === "ENTRY_NOT_ARCHIVED" && dvPend.status === 422, j(dvPend));

    // C29: a barra vertical separa as notas, então a do texto novo vira "/".
    const juntada = juntarNota("x", "a | b");
    check("C29: juntarNota troca a barra vertical da nota nova por /", juntada === "x | a / b", j(juntada));
    const eBarra = await avulsa(lojaA, `${mesAtualTxt}-23`);
    const arBarra = await Dp.cancelarContaAction(db, dono, { entry_id: eBarra, reason: "a | b" });
    check("C29: arquivar com o motivo a | b devolve archive_reason a / b", arBarra.ok && (arBarra.data as Dado).archive_reason === "a / b", j(arBarra.ok ? (arBarra.data as Dado).archive_reason : arBarra));

    // ------------------------------------------------------------------ 2. permissão e isolamento
    console.log("\n2. Permissão e isolamento");
    const dvGestor = await Dp.desarquivarContaAction(db, gestor, e1);
    check("o papel que não arquiva (gestor no A pagar) recebe 403 no desarquivar", dvGestor.ok === false && dvGestor.status === 403, j(dvGestor));
    check("e a conta seguiu arquivada", (await entrada(e1)).emporio_archived_at instanceof Date);
    const dvOutro = await Dp.desarquivarContaAction(B.db, B.dono, e1);
    check("a conta de outro tenant dá 404", dvOutro.ok === false && dvOutro.status === 404, j(dvOutro));
    const dvSemId = await Dp.desarquivarContaAction(db, dono, "nao-existe");
    check("id que não existe: 404", dvSemId.ok === false && dvSemId.status === 404, j(dvSemId));
    const arqOutro = await Dp.listarContasAPagarAction(B.db, B.dono, { status: "archived" });
    check("a lista archived do outro tenant não vê a conta", arqOutro.ok && !(arqOutro.data as Dado[]).some((c) => c.entry_id === e1), j(arqOutro));

    // ------------------------------------------------------------------ 3. cancelada pelo sistema, compra e venda
    console.log("\n3. Cancelada pelo sistema, compra e venda cancelada");
    const eSis = await avulsa(lojaA, `${mesAtualTxt}-25`);
    await P.financialEntry.update({ where: { id: eSis }, data: { status: "cancelled", notes: "Conta cancelada pelo sistema" } });
    check("a cancelada pelo sistema não aparece em archived", !(await naLista("archived", eSis)));
    const dvSis = await Dp.desarquivarContaAction(db, dono, eSis);
    check("e o desarquivar dela recusa ENTRY_NOT_ARCHIVED", dvSis.ok === false && dvSis.code === "ENTRY_NOT_ARCHIVED" && dvSis.status === 422, j(dvSis));

    const compra = await P.emporioPurchase.create({ data: { tenant_id: t.id, establishment_id: lojaA, operation_key: `m203-c-${stamp}`, purchased_at: new Date() } });
    const contaDaCompra = await runSerializableTenantTransaction(db, (tx: Dado) =>
      createLinkedEntry(tx, {
        entry_type: "expense", category: "Compra de mercadoria", amount: 80, related_module: "emporio", related_id: compra.id, occurred_at: new Date(),
        status: "pending", due_date: diaUtc(`${mesAtualTxt}-20`), establishment_id: lojaA, emporio_other_name: "Fornecedor X", emporio_cost_center_id: despesa,
      } as Dado),
    );
    const idCompra = (contaDaCompra as Dado).id as string;
    const arCompra = await Dp.cancelarContaAction(db, dono, { entry_id: idCompra, reason: "Compra errada" });
    check("a conta de uma compra viva arquiva", arCompra.ok, j(arCompra));
    const dvCompraViva = await Dp.desarquivarContaAction(db, dono, idCompra);
    check("e volta enquanto a compra está viva", dvCompraViva.ok, j(dvCompraViva));
    await Dp.cancelarContaAction(db, dono, { entry_id: idCompra, reason: "Compra errada de novo" });
    await P.emporioPurchase.update({ where: { id: compra.id }, data: { canceled_at: new Date(), canceled_reason: "Teste" } });
    const dvCompra = await Dp.desarquivarContaAction(db, dono, idCompra);
    check("compra arquivada e depois cancelada: o desarquivar recusa", dvCompra.ok === false && dvCompra.status === 422 && dvCompra.message === "A compra desta conta foi cancelada: a conta não volta." && dvCompra.field === undefined, j(dvCompra));
    check("e a conta seguiu arquivada", (await entrada(idCompra)).emporio_archived_at instanceof Date);

    const venda = await P.emporioSale.create({ data: { tenant_id: t.id, establishment_id: lojaA, operation_key: `m203-v-${stamp}`, number: 9001, sold_at: new Date(), net_amount: 100 } });
    const contaDoFrete = await runSerializableTenantTransaction(db, (tx: Dado) =>
      createLinkedEntry(tx, {
        entry_type: "expense", category: CATEGORIA_FRETE, amount: 20, related_module: "emporio", related_id: venda.id, occurred_at: new Date(),
        status: "pending", due_date: diaUtc(`${mesAtualTxt}-20`), establishment_id: lojaA, emporio_cost_center_id: despesa,
      } as Dado),
    );
    const idFrete = (contaDoFrete as Dado).id as string;
    const arFrete = await Dp.cancelarContaAction(db, dono, { entry_id: idFrete, reason: "Frete errado" });
    check("a conta de frete arquiva", arFrete.ok, j(arFrete));
    await P.emporioSale.update({ where: { id: venda.id }, data: { canceled_at: new Date(), status: "cancelada" } });
    const dvFrete = await Dp.desarquivarContaAction(db, dono, idFrete);
    check("frete arquivado e a venda cancelada: o desarquivar recusa", dvFrete.ok === false && dvFrete.status === 422 && dvFrete.message === "A venda desta conta foi cancelada: a conta não volta.", j(dvFrete));

    // ------------------------------------------------------------------ 4. despesa fixa
    console.log("\n4. Despesa fixa");
    const fx = await Dp.criarDespesaFixaAction(db, dono, {
      other_name: "Fornecedor de teste", name: `Aluguel M203 ${(seq += 1)}`, amount: 150, due_day: 10, split_kind: "valor",
      splits: [{ establishment_id: lojaA, value: 100 }, { establishment_id: lojaA2, value: 50 }], starts_on: diaUtc(`${mesAtualTxt}-01`), cost_center_id: despesa,
    } as Dado);
    if (!fx.ok) throw new Error(`fixa: ${j(fx)}`);
    const fxId = (fx.data as Dado).id as string;
    const ocs = async () => (await P.fixedExpenseOccurrence.findMany({ where: { template_id: fxId } })) as Dado[];
    const ocA = (await ocs()).find((o) => o.establishment_id === lojaA) as Dado;
    const ocA2 = (await ocs()).find((o) => o.establishment_id === lojaA2) as Dado;
    check("a despesa fixa nasceu com uma ocorrência por loja", !!ocA && !!ocA2);
    const contasDoModelo = () => P.fixedExpenseOccurrence.count({ where: { template_id: fxId, period: diaUtc(`${mesAtualTxt}-01`) } }) as Promise<number>;
    const entradasAntes = (await P.financialEntry.count({ where: { tenant_id: t.id } })) as number;

    const arFx = await Dp.cancelarContaAction(db, dono, { entry_id: ocA.financial_entry_id, reason: "Mês sem aluguel" });
    check("arquivar a conta do mês da despesa fixa", arFx.ok, j(arFx));
    const nasceram = await Dp.garantirOcorrenciasDoMes(db, dono);
    check("chamar a geração do mês de novo: nenhuma conta nova nasce", nasceram === 0 && (await contasDoModelo()) === 2 && (await P.financialEntry.count({ where: { tenant_id: t.id } })) === entradasAntes, j([nasceram, await contasDoModelo()]));
    check("e a arquivada segue arquivada", (await entrada(ocA.financial_entry_id)).status === "cancelled");

    // A edição do rateio mexe no valor e não a faz voltar sozinha.
    const ed = await Dp.editarDespesaFixaAction(db, dono, fxId, { amount: 190, splits: [{ establishment_id: lojaA, value: 130 }, { establishment_id: lojaA2, value: 60 }] } as Dado);
    check("editar o rateio da despesa fixa passa", ed.ok, j(ed));
    const depoisEd = await entrada(ocA.financial_entry_id);
    check("a ocorrência arquivada continua cancelada, com a marca e o valor de antes", depoisEd.status === "cancelled" && depoisEd.emporio_archived_at instanceof Date && Number(depoisEd.amount) === 100, j([depoisEd.status, depoisEd.amount]));
    check("a irmã não arquivada recebeu o valor novo", Number((await entrada(ocA2.financial_entry_id)).amount) === 60);

    const dvFx = await Dp.desarquivarContaAction(db, dono, ocA.financial_entry_id);
    check("desarquivar a conta do mês: volta pendente", dvFx.ok && (await entrada(ocA.financial_entry_id)).status === "pending", j(dvFx));
    check("e o mês segue com as duas contas", (await contasDoModelo()) === 2);

    // Depois de desarquivada, deixa de ser "à mão": a loja sai do rateio, a conta cancela pelo rateio, e a volta ao rateio a refaz.
    const sai = await Dp.editarDespesaFixaAction(db, dono, fxId, { amount: 60, splits: [{ establishment_id: lojaA2, value: 60 }] } as Dado);
    const tiradaDoRateio = await entrada(ocA.financial_entry_id);
    check("a loja sai do rateio: a conta desarquivada cancela pelo rateio, sem a marca", sai.ok && tiradaDoRateio.status === "cancelled" && tiradaDoRateio.emporio_archived_at === null, j([sai.ok, tiradaDoRateio.status, tiradaDoRateio.emporio_archived_at]));
    const volta = await Dp.editarDespesaFixaAction(db, dono, fxId, { amount: 160, splits: [{ establishment_id: lojaA, value: 100 }, { establishment_id: lojaA2, value: 60 }] } as Dado);
    const voltouAoRateio = await entrada(ocA.financial_entry_id);
    check("a loja volta ao rateio: a conta volta pendente (não é mais lida como cancelada à mão)", volta.ok && voltouAoRateio.status === "pending", j([volta.ok, voltouAoRateio.status, voltouAoRateio.notes]));
    const arqNaoFixa = await Dp.desarquivarContaAction(db, dono, ocA.financial_entry_id);
    check("e ela, viva sem marca, recusa o desarquivar", arqNaoFixa.ok === false && arqNaoFixa.code === "ENTRY_NOT_ARCHIVED", j(arqNaoFixa));

    // Despesa fixa de rateio automático: o mês tem UMA conta por loja (único modelo, loja, mês), e o Recalcular pula a arquivada.
    console.log("\n4b. Despesa fixa automática: a arquivada não vira conta nova, nem pela geração nem pelo Recalcular");
    const auto = await Dp.criarDespesaFixaAction(db, dono, {
      other_name: "Fornecedor de teste", name: `Energia M203 ${(seq += 1)}`, amount: 300, due_day: 12, split_kind: "faturamento", cost_center_id: despesa,
    } as Dado);
    if (!auto.ok) throw new Error(`fixa automatica: ${j(auto)}`);
    const autoId = (auto.data as Dado).id as string;
    const doMesAuto = async () => (await P.fixedExpenseOccurrence.findMany({ where: { template_id: autoId, period: diaUtc(`${mesAtualTxt}-01`) } })) as Dado[];
    const antesAuto = await doMesAuto();
    const alvoAuto = antesAuto[0];
    check("a automática nasceu com contas no mês", antesAuto.length >= 1, j(antesAuto.length));
    const arAuto = await Dp.cancelarContaAction(db, dono, { entry_id: alvoAuto.financial_entry_id, reason: "Sem energia neste mês" });
    check("arquivar a conta do mês da automática", arAuto.ok, j(arAuto));
    await Dp.garantirOcorrenciasDoMes(db, dono);
    const rcAuto = await Dp.recalcularMesDaDespesaFixaAction(db, dono, autoId, { month: mesAtualTxt });
    check("o Recalcular do mês passa", rcAuto.ok, j(rcAuto));
    const depoisAuto = await doMesAuto();
    const arquivadaAuto = await entrada(alvoAuto.financial_entry_id);
    check("o mês segue com as mesmas ocorrências, e a da arquivada aponta para a mesma conta", depoisAuto.length === antesAuto.length && depoisAuto.find((o) => o.id === alvoAuto.id)?.financial_entry_id === alvoAuto.financial_entry_id, j([antesAuto.length, depoisAuto.length]));
    check("a arquivada segue arquivada, sem nota de recalculada, e nenhuma conta nova nasceu para a loja dela", arquivadaAuto.status === "cancelled" && arquivadaAuto.emporio_archived_at instanceof Date && arquivadaAuto.notes === "Arquivada: Sem energia neste mês", j([arquivadaAuto.status, arquivadaAuto.notes]));
    const contasDaLojaAuto = (await P.financialEntry.count({ where: { related_module: "emporio", related_id: autoId, establishment_id: alvoAuto.establishment_id, due_date: arquivadaAuto.due_date } })) as number;
    check("a loja da arquivada tem UMA conta no mês (a arquivada)", contasDaLojaAuto === 1, j(contasDaLojaAuto));
    const dvAuto = await Dp.desarquivarContaAction(db, dono, alvoAuto.financial_entry_id);
    const voltouAuto = await entrada(alvoAuto.financial_entry_id);
    check("desarquivar: a conta volta pending e o mês segue com uma conta só para a loja", dvAuto.ok && voltouAuto.status === "pending" && voltouAuto.emporio_archived_at === null && (await doMesAuto()).filter((o) => o.establishment_id === alvoAuto.establishment_id).length === 1, j(dvAuto));

    // ------------------------------------------------------------------ 5. conta antiga migrada
    console.log("\n5. A conta antiga migrada (nota Cancelada: com a marca)");
    const eAntiga = await avulsa(lojaA, `${mesAtualTxt}-24`);
    await P.financialEntry.update({ where: { id: eAntiga }, data: { status: "cancelled", notes: "Cancelada: lançada em dobro", emporio_archived_at: new Date() } });
    const arq = await idsDoArquivo();
    check("aparece nas Arquivadas com o motivo lido da nota antiga", arq.find((c) => c.entry_id === eAntiga)?.archive_reason === "lançada em dobro", j(arq.find((c) => c.entry_id === eAntiga)));
    const dvAntiga = await Dp.desarquivarContaAction(db, dono, eAntiga);
    check("e volta para a lista", dvAntiga.ok && (await naLista("pending", eAntiga)) && (await entrada(eAntiga)).notes === "Cancelada: lançada em dobro | Voltou do arquivo.", j(dvAntiga));

    // ------------------------------------------------------------------ 6. A receber
    console.log("\n6. A receber");
    const [p1, p2, p3] = await aReceber([
      { amount: 100, due_date: `${mesAtualTxt}-20` },
      { amount: 100, due_date: `${mesAtualTxt}-27` },
      { amount: 100, due_date: `${mesAtualTxt}-28` },
    ]);
    const arG = await Rc.cancelarContaAReceberAction(db, dono, { entry_id: p1, reason: "Contrato desfeito", whole_group: true });
    const dArG = arG.ok ? (arG.data as Dado) : null;
    check("arquivar com whole_group: as três, e a resposta traz archived_at", !!dArG && dArG.cancelled_ids.length === 3 && typeof dArG.archived_at === "string", j(arG));
    const lp1 = await entrada(p1);
    check("grava a marca e a nota Arquivada: em cada parcela", lp1.emporio_archived_at instanceof Date && lp1.notes === "Arquivada: Contrato desfeito" && (await entrada(p3)).emporio_archived_at instanceof Date, j([lp1.notes]));
    const arqR = await receberArquivadas();
    check("a lista de arquivadas do A receber traz as três com o motivo", [p1, p2, p3].every((id) => arqR.some((c) => c.entry_id === id && c.archive_reason === "Contrato desfeito" && typeof c.archived_at === "string")), j(arqR.length));
    const dvR = await Rc.desarquivarContaAReceberAction(db, dono, p2);
    check("desarquivar UMA parcela devolve pending", dvR.ok && (dvR.data as Dado).status === "pending" && (dvR.data as Dado).archived_at === null, j(dvR));
    const [q1, q2, q3] = [await entrada(p1), await entrada(p2), await entrada(p3)];
    check("só ela volta: pending, sem marca, com a nota Voltou do arquivo.", q2.status === "pending" && q2.emporio_archived_at === null && q2.notes === "Arquivada: Contrato desfeito | Voltou do arquivo.", j([q2.status, q2.notes]));
    check("as irmãs seguem arquivadas", q1.status === "cancelled" && q1.emporio_archived_at instanceof Date && q3.status === "cancelled" && q3.emporio_archived_at instanceof Date);
    const arqR2 = await receberArquivadas();
    check("a que voltou sai das arquivadas e as irmãs ficam", !arqR2.some((c) => c.entry_id === p2) && arqR2.some((c) => c.entry_id === p1) && arqR2.some((c) => c.entry_id === p3));
    const dvR2 = await Rc.desarquivarContaAReceberAction(db, dono, p2);
    check("desarquivar a parcela que não está arquivada: 422 ENTRY_NOT_ARCHIVED", dvR2.ok === false && dvR2.code === "ENTRY_NOT_ARCHIVED" && dvR2.status === 422, j(dvR2));
    const dvRVend = await Rc.desarquivarContaAReceberAction(db, vendedor, p1);
    check("o papel que não arquiva (vendedor) recebe 403 no desarquivar do A receber", dvRVend.ok === false && dvRVend.status === 403, j(dvRVend));
    const dvROutro = await Rc.desarquivarContaAReceberAction(B.db, B.dono, p1);
    check("a parcela de outro tenant dá 404", dvROutro.ok === false && dvROutro.status === 404, j(dvROutro));
    const arqROutro = await receberArquivadas(B.dono);
    check("a lista de arquivadas do outro tenant não a vê", !arqROutro.some((c) => c.entry_id === p1));
    const arqRVend = await Rc.listarContasAReceberArquivadasAction(db, vendedor, {});
    check("a lista de arquivadas segue a permissão do A receber (vendedor: 403)", arqRVend.ok === false && arqRVend.status === 403, j(arqRVend));
    const arqRLojaOutra = await receberArquivadas(dono, { lojas: new Set([lojaA2]) });
    check("o recorte de lojas (empresa) filtra a lista", arqRLojaOutra.length === 0, j(arqRLojaOutra.length));
    const arqRLojaFora = await Rc.listarContasAReceberArquivadasAction(db, dono, { establishment_id: lojaA, lojas: new Set([lojaA2]) });
    check("loja fora do recorte: 404", arqRLojaFora.ok === false && arqRLojaFora.status === 404, j(arqRLojaFora));
    const sistemaR = (await aReceber([{ amount: 50, due_date: `${mesAtualTxt}-28` }]))[0];
    await P.financialEntry.update({ where: { id: sistemaR }, data: { status: "cancelled", notes: "Cancelada pelo sistema" } });
    const dvSisR = await Rc.desarquivarContaAReceberAction(db, dono, sistemaR);
    check("a cancelada pelo sistema no A receber recusa ENTRY_NOT_ARCHIVED e não lista", dvSisR.ok === false && dvSisR.code === "ENTRY_NOT_ARCHIVED" && !(await receberArquivadas()).some((c) => c.entry_id === sistemaR), j(dvSisR));

    // ------------------------------------------------------------------ 7. mês fechado e Histórico
    console.log("\n7. Mês fechado e Histórico");
    const eFech = await avulsa(lojaA, diaDoMesPassado);
    const arFech = await Dp.cancelarContaAction(db, dono, { entry_id: eFech, reason: "Antes de fechar" });
    const [rFech] = await aReceber([{ amount: 70, due_date: diaDoMesPassado }]);
    const arRFech = await Rc.cancelarContaAReceberAction(db, dono, { entry_id: rFech, reason: "Antes de fechar" });
    check("as duas contas do mês passado arquivam antes do fechamento", arFech.ok && arRFech.ok, j([arFech, arRFech]));
    await P.emporioPeriodClose.create({ data: { tenant_id: t.id, company_id: A.emp.id, month: mesPassado, kind: "economico", closed_at: new Date(), snapshot: {} } });
    const dvFech = await Dp.desarquivarContaAction(db, dono, eFech);
    check("A pagar: o desarquivar em mês fechado recusa PERIODO_FECHADO como o arquivar", dvFech.ok === false && dvFech.code === "PERIODO_FECHADO" && dvFech.status === 409, j(dvFech));
    check("e a conta seguiu arquivada", (await entrada(eFech)).emporio_archived_at instanceof Date);
    const dvRFech = await Rc.desarquivarContaAReceberAction(db, dono, rFech);
    check("A receber: idem", dvRFech.ok === false && dvRFech.code === "PERIODO_FECHADO" && dvRFech.status === 409, j(dvRFech));

    const rotulos = await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: { in: ["despesa.cancelar", "despesa.desarquivar", "receber.avulsa.cancelar", "receber.avulsa.desarquivar"] } }, select: { action: true, summary: true } });
    const por = (a: string) => rotulos.filter((r: Dado) => r.action === a);
    check("o Histórico registra os quatro caminhos", por("despesa.cancelar").length > 0 && por("despesa.desarquivar").length > 0 && por("receber.avulsa.cancelar").length > 0 && por("receber.avulsa.desarquivar").length > 0);
    check("a frase de arquivar começa com Arquivou", por("despesa.cancelar").every((r: Dado) => r.summary.startsWith("Arquivou ")) && por("receber.avulsa.cancelar").every((r: Dado) => r.summary.startsWith("Arquivou ")), j(por("despesa.cancelar")[0]));
    const H = await import("@/lib/emporio/historico");
    const acoes = H.ACOES_DO_HISTORICO as Record<string, string>;
    check("os rótulos: Conta arquivada e Conta voltou do arquivo", acoes["despesa.cancelar"] === "Conta arquivada" && acoes["receber.avulsa.cancelar"] === "Conta arquivada" && acoes["despesa.desarquivar"] === "Conta voltou do arquivo" && acoes["receber.avulsa.desarquivar"] === "Conta voltou do arquivo", j([acoes["despesa.cancelar"], acoes["despesa.desarquivar"]]));

    // ------------------------------------------------------------------ 8. o Recalcular e as partes das outras lojas
    console.log("\n8. Recalcular o mês com uma conta arquivada: as outras lojas ficam com a parte delas (Q682)");
    const C = await montarTenant("C");
    const lojas = [C.loja];
    for (const n of [2, 3]) {
      const l = await Cat.criarEstabelecimentoAction(C.db, C.dono, { name: `Loja C${n} ${stamp}`, company_id: C.emp.id } as Dado);
      if (!l.ok) throw new Error(`loja C${n}: ${j(l)}`);
      lojas.push(l.data.id as string);
    }
    // A base é a área: 50, 30 e 20 m2 dão 500, 300 e 200 dos 1.000.
    for (const [i, area] of [50, 30, 20].entries()) await P.establishment.update({ where: { id: lojas[i] }, data: { area_m2: area } });
    const despesaC = await runSerializableTenantTransaction(C.db, (tx: Dado) => centro(tx, "a_classificar"));
    const mil = await Dp.criarDespesaFixaAction(C.db, C.dono, {
      other_name: "Fornecedor de teste", name: `Rateio M203 ${(seq += 1)}`, amount: 1000, due_day: 12, split_kind: "area", cost_center_id: despesaC,
    } as Dado);
    if (!mil.ok) throw new Error(`fixa por area: ${j(mil)}`);
    const milId = (mil.data as Dado).id as string;
    const partes = async () => {
      const os = (await P.fixedExpenseOccurrence.findMany({ where: { template_id: milId, period: diaUtc(`${mesAtualTxt}-01`) } })) as Dado[];
      const saida = [];
      for (const lojaId of lojas) {
        const doLugar = os.filter((o) => o.establishment_id === lojaId);
        const e = doLugar[0] ? await entrada(doLugar[0].financial_entry_id) : null;
        saida.push({ n: doLugar.length, id: e?.id as string, status: e?.status as string, valor: Number(e?.amount), arquivada: !!e?.emporio_archived_at });
      }
      return saida;
    };
    const antesR = await partes();
    check("o mês nasce com 500, 300 e 200", antesR.map((p) => p.valor).join() === "500,300,200", j(antesR));
    const arR = await Dp.cancelarContaAction(C.db, C.dono, { entry_id: antesR[1].id, reason: "Loja sem a conta neste mês" });
    check("arquivar a conta de 300", arR.ok, j(arR));
    // Uma conta ativa sai do valor certo: sem isso, um Recalcular que não faz nada passaria.
    await P.financialEntry.update({ where: { id: antesR[0].id }, data: { amount: 111 } });
    check("(preparo) a conta ativa de 500 foi alterada para 111", (await partes())[0].valor === 111);
    const rcR = await Dp.recalcularMesDaDespesaFixaAction(C.db, C.dono, milId, { month: mesAtualTxt });
    check("recalcular passa", rcR.ok, j(rcR));
    const depoisR = await partes();
    check("a de 300 continua cancelada e não é recriada", depoisR[1].id === antesR[1].id && depoisR[1].status === "cancelled" && depoisR[1].arquivada && depoisR[1].n === 1 && depoisR[1].valor === 300, j(depoisR[1]));
    check("as outras duas ficam com 500 e 200", depoisR[0].status === "pending" && depoisR[0].valor === 500 && depoisR[2].status === "pending" && depoisR[2].valor === 200, j(depoisR));
    const ativas = (await P.financialEntry.findMany({ where: { tenant_id: C.t.id, related_id: milId, status: { not: "cancelled" } } })) as Dado[];
    check("a soma das ativas é 700", ativas.length === 2 && ativas.reduce((s: number, e: Dado) => s + Number(e.amount), 0) === 700, j(ativas.map((e: Dado) => e.amount)));
  } finally {
    for (const id of tenantIds) {
      await (prisma as Dado).tenant.delete({ where: { id } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
}

main()
  .then(() => {
    console.log(falhas === 0 ? "\n✅ M203 verde" : `\n❌ M203: ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
