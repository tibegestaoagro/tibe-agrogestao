import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M277: Módulo 39 (Empório), ajustes de 28/12, Q597 a Q600 e Q610: editar a conta avulsa pura.
 * `editarContaAvulsaAction` e `PATCH /api/v1/emporio/payables/:id`.
 *
 *   npx tsx scripts/m277-emporio-conta-editar.test.ts
 */

import { chaveDeTeste, limparMundo, montarMundo, novaMaquina, type AtorDeTeste } from "./_maquina-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 400)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 6).join(" | ") : String(e));
  }
}

const recusa = (r: Dado, code: string, field: string, status?: number) =>
  !r.ok && r.code === code && r.field === field && (status === undefined || r.status === status);

const NAO_EDITAVEL = "Esta conta se corrige na origem: a nota, a compra, a máquina ou a despesa fixa.";
const data = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
/** Mês fechado pela suíte: fixo e no passado. */
const FECHADO = "2025-05";

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const Desp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Cx = await import("@/lib/actions/emporio-caixa");
  const C = (await import("@/lib/actions/emporio-maquinas-custos")) as Dado;
  const especificador = "@/lib/actions/emporio-conta-editar";
  const Ed = (await import(especificador)) as Dado;
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { vincularTodas } = await import("./_emporio-papel");
  const bcrypt = (await import("bcryptjs")).default;

  const ids: string[] = [];
  try {
    const A = await montarMundo("E");
    ids.push(A.tenantId);
    const owner = A.owner;
    const stamp = Date.now().toString(36);
    const SENHA = "SenhaForte#2026";
    const financeiroU = await prisma.user.create({
      data: { tenant_id: A.tenantId, name: "M277 fin", email: `m277-fin-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", emporio_role: "financeiro" },
    });
    const financeiro: AtorDeTeste = { id: financeiroU.id, role: "OPERADOR" };
    await vincularTodas(P, A.tenantId, [financeiro.id], [A.L1]);

    const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
    const centro1 = (await runSerializableTenantTransaction(A.db, (tx: Dado) => idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const outros = await P.emporioCostCenter.findMany({
      where: { tenant_id: A.tenantId, type: "despesa", active: true, id: { not: centro1 }, children: { none: {} } },
      orderBy: { code: "asc" },
    });
    const centro2 = outros.find((c: Dado) => c.system_key !== "estoque_maquinas_usadas").id as string;
    const banco = await Cx.criarContaAction(A.db, owner, { name: "Banco M277", company_id: loja.company_id });
    if (!banco.ok) throw new Error(`banco: ${JSON.stringify(banco)}`);

    let seq = 0;
    const criar = async (extra: Dado = {}, ator: AtorDeTeste = owner) => {
      const r = (await Desp.criarContaAvulsaAction(A.db, ator, {
        establishment_id: A.L1,
        description: `Conta ${++seq}`,
        amount: 100,
        due_date: data("2027-03-10"),
        status: "pending",
        emporio_supplier_id: A.fornecedorId,
        cost_center_id: centro1,
        ...extra,
      })) as Dado;
      if (!r.ok) throw new Error(`avulsa: ${JSON.stringify(r)}`);
      return r.data.entry as Dado;
    };
    const paga = () => criar({ status: "paid", paid_at: new Date(), from: { bank_account_id: banco.data.id }, confirmar_saldo_negativo: true });
    const editar = (id: string, input: Dado, ator: AtorDeTeste = owner) => Ed.editarContaAvulsaAction(A.db, ator, id, input) as Promise<Dado>;
    const linha = (id: string) => P.financialEntry.findUnique({ where: { id } }) as Promise<Dado>;
    const hist = (id: string) => P.emporioAuditLog.findMany({ where: { tenant_id: A.tenantId, action: "conta.editada", target_id: id } }) as Promise<Dado[]>;
    const foto = async (id: string) => {
      const l = await linha(id);
      return JSON.stringify([l.emporio_manual_description, l.emporio_supplier_id, l.emporio_other_name, l.emporio_cost_center_id, l.due_date, Number(l.amount), l.status]);
    };
    /** O corpo que a tela manda: os cinco campos com o estado atual. */
    const atual = async (id: string) => {
      const l = await linha(id);
      return {
        description: l.emporio_manual_description,
        supplier_id: l.emporio_supplier_id,
        other_name: l.emporio_other_name,
        cost_center_id: l.emporio_cost_center_id,
        due_date: l.due_date,
        amount: Number(l.amount),
      };
    };

    await rodar("1. quem lançou e a edição dos cinco campos", async () => {
      const conta = await criar();
      check("a conta criada grava o autor", (await linha(conta.entry_id)).created_by_user_id === owner.id && conta.created_by_user_id === owner.id, conta);
      check("a avulsa é pura", conta.pure_manual === true, conta);
      const r = await editar(conta.entry_id, {
        description: "  Frete do trator  ",
        supplier_id: null,
        other_name: "João Mecânico",
        cost_center_id: centro2,
        due_date: data("2027-04-15"),
        amount: 250.5,
      });
      const l = await linha(conta.entry_id);
      check(
        "os cinco mudam",
        r.ok && l.emporio_manual_description === "Frete do trator" && l.emporio_supplier_id === null && l.emporio_other_name === "João Mecânico" &&
          l.emporio_cost_center_id === centro2 && l.due_date.toISOString().startsWith("2027-04-15") && Number(l.amount) === 250.5,
        [r, l],
      );
      check("a resposta é a conta atualizada", r.ok && r.data.name === "Frete do trator" && r.data.amount === 250.5 && r.data.supplier_name === "João Mecânico" && r.data.pure_manual === true, r);
      const h = await hist(conta.entry_id);
      check("uma linha conta.editada com cinco mudanças", h.length === 1 && h[0].changes.length === 5, h);
      check(
        "cada mudança tem campo, antes e depois",
        h.length === 1 && h[0].changes.every((c: Dado) => c.campo && "antes" in c && "depois" in c) && h[0].changes.some((c: Dado) => c.campo === "Descrição" && c.depois === "Frete do trator"),
        h,
      );
      const igual = await editar(conta.entry_id, await atual(conta.entry_id));
      check("corpo igual ao estado atual: devolve a conta", igual.ok && igual.data.entry_id === conta.entry_id, igual);
      check("e não grava linha nova", (await hist(conta.entry_id)).length === 1);
    });

    await rodar("2. conta paga: só descrição e destinatário passam", async () => {
      const id = (await paga()).entry_id;
      const r = await editar(id, { description: "Nome novo", supplier_id: null, other_name: "Outra pessoa" });
      const l = await linha(id);
      check("descrição e destinatário mudam", r.ok && l.emporio_manual_description === "Nome novo" && l.emporio_other_name === "Outra pessoa" && l.status === "paid", r);
      const antes = await foto(id);
      const valor = await editar(id, { description: "Não grava", amount: 999 });
      check("valor recusa no campo dele", recusa(valor, "ENTRY_PAID", "amount"), valor);
      const venc = await editar(id, { description: "Não grava", due_date: data("2027-06-01") });
      check("vencimento recusa no campo dele", recusa(venc, "NOT_PENDING", "due_date"), venc);
      check("nada do pedido recusado é gravado", (await foto(id)) === antes && (await hist(id)).length === 1, await linha(id));

      const mes = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7);
      const fech = await P.emporioPeriodClose.create({
        data: { tenant_id: A.tenantId, company_id: loja.company_id, month: mes, kind: "financeiro", closed_at: new Date(), snapshot: {} },
      });
      const sub = await editar(id, { description: "Não grava", cost_center_id: centro2 });
      check("subcentro com o mês da baixa fechado recusa no campo dele", recusa(sub, "PERIODO_FECHADO", "cost_center_id"), sub);
      check("e desfaz a descrição junto", (await foto(id)) === antes, await linha(id));
      await P.emporioPeriodClose.delete({ where: { id: fech.id } });
    });

    await rodar("3. mês do vencimento fechado: só a descrição", async () => {
      const id = (await criar({ due_date: data(`${FECHADO}-10`) })).entry_id;
      const fech = await P.emporioPeriodClose.create({
        data: { tenant_id: A.tenantId, company_id: loja.company_id, month: FECHADO, kind: "economico", closed_at: new Date(), snapshot: {} },
      });
      const antes = await foto(id);
      for (const [nome, input, field] of [
        ["vencimento", { due_date: data("2027-06-01") }, "due_date"],
        ["valor", { amount: 130 }, "amount"],
        ["subcentro", { cost_center_id: centro2 }, "cost_center_id"],
      ] as const) {
        const r = await editar(id, { description: "Não grava", ...input });
        check(`${nome} recusa pela guarda do período`, recusa(r, "PERIODO_FECHADO", field), r);
      }
      check("nada foi gravado", (await foto(id)) === antes, await linha(id));
      const ok = await editar(id, { ...(await atual(id)), description: "Passa" });
      check("a descrição passa, mesmo com o formulário inteiro", ok.ok && (await linha(id)).emporio_manual_description === "Passa", ok);
      await P.emporioPeriodClose.delete({ where: { id: fech.id } });
    });

    await rodar("4. o que não é avulsa pura", async () => {
      const daNota = (await criar()).entry_id;
      const nota = await P.emporioReceivedInvoice.create({
        data: {
          tenant_id: A.tenantId, company_id: loja.company_id, supplier_id: A.fornecedorId, access_key: "0".repeat(44), number: 1, series: 1,
          issued_at: new Date(), emitter_document: "00000000000000", emitter_name: "Fornecedor Ficticio", recipient_document: "00000000000000",
          total_products: 1, total_freight: 0, total_insurance: 0, total_discount: 0, total_other: 0, total_ipi: 0, total_icms_st: 0, total_invoice: 1,
          imported_by_id: owner.id,
        },
      });
      await P.emporioReceivedInvoiceEntry.create({ data: { tenant_id: A.tenantId, invoice_id: nota.id, financial_entry_id: daNota } });

      const maq = (await novaMaquina(A)) as Dado;
      if (!maq.ok) throw new Error(`máquina: ${JSON.stringify(maq)}`);
      const custo = (await C.lancarCustoAction(A.db, owner, maq.data.id, {
        operation_key: chaveDeTeste("sv"), kind: "servico", description: "Retífica", supplier_id: A.fornecedorId, amount: 300, due_date: data("2027-03-10"),
      })) as Dado;
      if (!custo.ok) throw new Error(`custo: ${JSON.stringify(custo)}`);
      const daMaquina = (await P.emporioUsedMachineCost.findFirst({ where: { machine_id: maq.data.id, financial_entry_id: { not: null } } })).financial_entry_id as string;

      const direta = (await criar()).entry_id;
      await P.financialEntry.update({ where: { id: direta }, data: { emporio_direct: true } });

      const lista = (await Desp.listarContasAPagarAction(A.db, owner, { status: "pending" })) as Dado;
      const pura = (id: string) => lista.data.find((c: Dado) => c.entry_id === id)?.pure_manual;
      for (const [nome, id] of [["de nota", daNota], ["de máquina", daMaquina]] as const) {
        check(`a conta ${nome} vem com pure_manual falso`, pura(id) === false, lista.data?.find((c: Dado) => c.entry_id === id));
        const antes = await foto(id);
        const r = await editar(id, { description: "Não grava" });
        check(`a conta ${nome}: NOT_EDITABLE`, !r.ok && r.code === "NOT_EDITABLE" && r.status === 422 && r.message === NAO_EDITAVEL, r);
        check(`a conta ${nome} fica como estava`, (await foto(id)) === antes);
      }
      const rd = await editar(direta, { description: "Não grava" });
      check("o lançamento direto: NOT_EDITABLE", !rd.ok && rd.code === "NOT_EDITABLE", rd);
    });

    await rodar("5. permissão por campo", async () => {
      const id = (await criar()).entry_id;
      const tela = await atual(id);
      const g = await editar(id, { ...tela, description: "Do gestor", amount: 80 }, A.gestor);
      check("Gestor muda descrição e valor, mandando o formulário inteiro", g.ok && g.data.name === "Do gestor" && g.data.amount === 80, g);
      for (const [nome, input, field] of [
        ["vencimento", { due_date: data("2027-07-01") }, "due_date"],
        ["subcentro", { cost_center_id: centro2 }, "cost_center_id"],
        ["destinatário (nome)", { supplier_id: null, other_name: "Alguém" }, "other_name"],
      ] as const) {
        const antes = await foto(id);
        const r = await editar(id, { description: "Não grava", ...input }, A.gestor);
        check(`Gestor recusado em ${nome}`, recusa(r, "FORBIDDEN", field, 403), r);
        check(`e nada gravado (${nome})`, (await foto(id)) === antes);
      }
      const outro = await P.emporioSupplier.create({ data: { tenant_id: A.tenantId, name: "Outro M277", kind: "externo" } });
      const gs = await editar(id, { supplier_id: outro.id }, A.gestor);
      check("Gestor recusado em destinatário (fornecedor)", recusa(gs, "FORBIDDEN", "supplier_id", 403), gs);

      const f = await editar(id, { description: "Do financeiro", supplier_id: outro.id, cost_center_id: centro2, due_date: data("2027-07-01"), amount: 90 }, financeiro);
      check("Financeiro muda os cinco, destinatário inclusive", f.ok && f.data.supplier_id === outro.id && f.data.amount === 90 && f.data.due_date === "2027-07-01", f);
      const antiga = (await Desp.mudarDestinatarioAction(A.db, financeiro, id, { supplier_id: A.fornecedorId })) as Dado;
      check("a action antiga de destinatário continua recusando o Financeiro", !antiga.ok && antiga.status === 403, antiga);

      for (const [nome, input, field] of [
        ["descrição", { description: "x" }, "description"],
        ["destinatário", { other_name: "x", supplier_id: null }, "other_name"],
        ["subcentro", { cost_center_id: centro1 }, "cost_center_id"],
        ["vencimento", { due_date: data("2027-08-01") }, "due_date"],
        ["valor", { amount: 5 }, "amount"],
      ] as const) {
        const r = await editar(id, input, A.vendComChave);
        check(`Vendedor recusado em ${nome}`, recusa(r, "FORBIDDEN", field, 403), r);
      }
      const nada = await editar(id, await atual(id), A.vendComChave);
      check("Vendedor recusado mesmo sem mudança", !nada.ok && nada.status === 403, nada);
    });

    await rodar("6. validação sem o Zod da rota", async () => {
      const id = (await criar()).entry_id;
      const antes = await foto(id);
      for (const [nome, input, code, field] of [
        ["descrição vazia", { description: "  " }, "VALIDATION_ERROR", "description"],
        ["valor zero", { amount: 0 }, "VALIDATION_ERROR", "amount"],
        ["vencimento inválido", { due_date: new Date("x") }, "VALIDATION_ERROR", "due_date"],
        ["subcentro vazio", { cost_center_id: "" }, "VALIDATION_ERROR", "cost_center_id"],
        ["sem destinatário", { supplier_id: null, other_name: null }, "VALIDATION_ERROR", "supplier_id"],
        ["os dois destinatários", { supplier_id: A.fornecedorId, other_name: "x" }, "VALIDATION_ERROR", "supplier_id"],
        ["fornecedor inexistente", { supplier_id: "nao-existe" }, "NOT_FOUND", "supplier_id"],
      ] as const) {
        const r = await editar(id, input);
        check(`${nome} recusa`, recusa(r, code, field), r);
      }
      check("nada gravado", (await foto(id)) === antes);
      const semConta = await editar("nao-existe", { description: "x" });
      check("conta inexistente: 404", recusa(semConta, "NOT_FOUND", "entry_id", 404), semConta);
    });

    await rodar("7. a rota", async () => {
      await prisma.user.update({ where: { id: owner.id }, data: { password_hash: await bcrypt.hash(SENHA, 4) } });
      const u = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
      const rotaTok = await import("@/app/api/v1/auth/token/route");
      const { withBearer } = await import("./_escopo-de-requisicao");
      const rota = await import("@/app/api/v1/emporio/payables/[id]/route");
      const resTok = await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }));
      const tok = String(((await resTok.json()) as Dado)?.data?.access_token ?? "");
      const patch = async (id: string, corpo: Dado) => {
        const res = await withBearer(tok, (): Promise<Response> =>
          rota.PATCH(new Request("http://localhost/api/v1/emporio/payables/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }), { params: Promise.resolve({ id }) }),
        );
        return { status: res.status, corpo: JSON.parse(await res.text()) as Dado };
      };

      const fixa = (await Desp.criarDespesaFixaAction(A.db, owner, {
        name: "Aluguel", amount: 500, due_day: 10, split_kind: "percentual", splits: [{ establishment_id: A.L1, value: 100 }], supplier_id: A.fornecedorId,
      })) as Dado;
      if (!fixa.ok) throw new Error(`fixa: ${JSON.stringify(fixa)}`);
      const daFixa = (await P.financialEntry.findFirst({ where: { tenant_id: A.tenantId, fixed_occurrence: { isNot: null } }, orderBy: { due_date: "desc" } })) as Dado;
      const r1 = await patch(daFixa.id, { amount: 620 });
      check("PATCH só com amount na despesa fixa segue como antes", r1.status === 200 && r1.corpo.data.amount === 620 && r1.corpo.data.origin === "despesa_fixa", r1);
      check("e não grava conta.editada", (await hist(daFixa.id)).length === 0);
      const r2 = await patch(daFixa.id, { amount: 630, description: "x" });
      check("PATCH com outro campo na despesa fixa: 422 NOT_EDITABLE", r2.status === 422 && r2.corpo.error?.code === "NOT_EDITABLE" && Number((await linha(daFixa.id)).amount) === 620, r2);

      const id = (await criar()).entry_id;
      const r3 = await patch(id, { description: "Pela rota", other_name: "Fulano", supplier_id: null, cost_center_id: centro2, due_date: "2027-09-20", amount: 77 });
      const l = await linha(id);
      check(
        "PATCH com os campos grava tudo",
        r3.status === 200 && l.emporio_manual_description === "Pela rota" && l.emporio_other_name === "Fulano" && l.emporio_cost_center_id === centro2 &&
          l.due_date.toISOString().startsWith("2027-09-20") && Number(l.amount) === 77,
        [r3, l],
      );
      const r4 = await patch(id, { due_date: "2027-13-40" });
      check("data inválida na rota recusa no campo", r4.status >= 400 && r4.corpo.error?.field === "due_date", r4);
      const r5 = await patch(id, {});
      check(
        "corpo vazio recusa no valor, como antes",
        r5.status === 422 && r5.corpo.error?.code === "VALIDATION_ERROR" && r5.corpo.error?.field === "amount" && r5.corpo.error?.message === "Informe o valor da conta.",
        r5,
      );
    });

    await rodar("8. conta arquivada não se edita", async () => {
      const id = (await criar()).entry_id;
      const c = (await Desp.cancelarContaAction(A.db, owner, { entry_id: id, reason: "Duplicada" })) as Dado;
      if (!c.ok) throw new Error(`cancelar: ${JSON.stringify(c)}`);
      const antes = await foto(id);
      for (const [nome, input, field] of [
        ["descrição", { description: "Não grava" }, "description"],
        ["destinatário", { supplier_id: null, other_name: "Alguém" }, "other_name"],
        ["subcentro", { cost_center_id: centro2 }, "cost_center_id"],
      ] as const) {
        const r = await editar(id, input);
        check(`arquivada recusa ${nome}`, recusa(r, "ENTRY_CANCELED", field, 409) && r.message === "Essa conta foi cancelada.", r);
      }
      check("nada gravado", (await foto(id)) === antes && (await hist(id)).length === 0, await linha(id));
    });

    await rodar("9. o lado nulo do destinatário que já é nulo não é mudança", async () => {
      const comNome = (await criar({ emporio_supplier_id: null, emporio_other_name: "Fulano" })).entry_id;
      const antesNome = await foto(comNome);
      const r1 = await editar(comNome, { supplier_id: null });
      check("supplier_id nulo numa conta de Outros: nada muda", r1.ok && (await foto(comNome)) === antesNome && (await hist(comNome)).length === 0, r1);
      const comFornecedor = (await criar()).entry_id;
      const antesForn = await foto(comFornecedor);
      const r2 = await editar(comFornecedor, { other_name: null });
      check("other_name nulo numa conta de fornecedor: nada muda", r2.ok && (await foto(comFornecedor)) === antesForn && (await hist(comFornecedor)).length === 0, r2);
      const r3 = await editar(comFornecedor, { supplier_id: null });
      check("tirar o único destinatário continua recusando", recusa(r3, "VALIDATION_ERROR", "supplier_id", 422), r3);
    });

    await rodar("10. mover o vencimento para um mês fechado", async () => {
      const id = (await criar()).entry_id;
      const fech = await P.emporioPeriodClose.create({
        data: { tenant_id: A.tenantId, company_id: loja.company_id, month: FECHADO, kind: "economico", closed_at: new Date(), snapshot: {} },
      });
      const antes = await foto(id);
      const r1 = await editar(id, { due_date: data(`${FECHADO}-10`) });
      check("de mês aberto para fechado recusa no vencimento", recusa(r1, "PERIODO_FECHADO", "due_date"), r1);
      check("nada muda", (await foto(id)) === antes, await linha(id));
      const r2 = await editar(id, { due_date: data(`${FECHADO}-10`), cost_center_id: centro2, amount: 140 });
      check("com subcentro e valor no mesmo pedido, recusa no vencimento", recusa(r2, "PERIODO_FECHADO", "due_date"), r2);
      check("tudo desfeito", (await foto(id)) === antes && (await hist(id)).length === 0, await linha(id));
      await P.emporioPeriodClose.delete({ where: { id: fech.id } });
    });

    await rodar("11. conta parcialmente paga", async () => {
      const id = (await criar()).entry_id;
      const pg = (await Desp.pagarDespesasAction(A.db, owner, {
        entry_ids: [id], paid_at: new Date(), from: { bank_account_id: banco.data.id }, valores: [{ entry_id: id, amount: 40 }], confirmar_saldo_negativo: true,
      })) as Dado;
      if (!pg.ok) throw new Error(`parcial: ${JSON.stringify(pg)}`);
      check("(preparo) segue pendente, com baixa", (await linha(id)).status === "pending" && (await P.financialPayment.count({ where: { entry_id: id } })) === 1);
      const antes = await foto(id);
      const valor = await editar(id, { description: "Não grava", amount: 130 });
      check("valor recusa", recusa(valor, "ENTRY_PAID", "amount", 409) && (await foto(id)) === antes, valor);
      const desc = await editar(id, { description: "Parcial renomeada" });
      check("descrição passa", desc.ok && (await linha(id)).emporio_manual_description === "Parcial renomeada", desc);
    });
  } finally {
    for (const id of ids) await limparMundo(id);
  }
}

main()
  .catch((e) => {
    falhas += 1;
    console.error(e);
  })
  .finally(() => {
    console.log(falhas === 0 ? "\n✅ M277 passou" : `\n❌ M277: ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  });
