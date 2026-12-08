import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M209: Módulo 39 (Empório), ajustes do financeiro, Onda 5a, Task 2: o cadastro das formas de pagamento
 * configuráveis do Vender (C186), as formas iniciais desligadas (C187) e as rotas (C188).
 * Roda: `npm run test:m209`
 *
 * Direto nas actions e nas rotas `payment-methods`.
 *
 * Seção 1: criar uma forma de crédito completa; a adquirente nasce pelo nome ou é reaproveitada.
 * Seção 2: cada recusa da C186, com o seu field e o seu texto.
 * Seção 3: a loja de outra empresa que a conta (EMPRESAS_DIFERENTES).
 * Seção 4: editar a taxa, arquivar e reativar.
 * Seção 5: as formas iniciais (idempotência, Stone com taxa vigente).
 * Seção 6: permissão e Histórico.
 * Seção 7: as rotas e o isolamento entre tenants.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("💳 M209: Módulo 39 (Empório), Onda 5a: o cadastro das formas de pagamento\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x);
const rec = (r: Dado, code: string, status: number, field?: string, texto?: string) =>
  !!r && !r.ok && r.code === code && r.status === status && (field === undefined || r.field === field) && (texto === undefined || r.message === texto);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const F: Dado = await import("@/lib/actions/emporio-formas-pagamento");
  const { vincularTodas } = await import("./_emporio-papel");
  const { signAccessToken } = await import("@/lib/auth-token");
  const { withBearer } = await import("./_escopo-de-requisicao");

  async function novoTenant(rotulo: string) {
    const t = await prisma.tenant.create({
      data: { name: `M209 ${rotulo} ${stamp}`, document: `M209${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M209 ${rotulo} ${stamp}` } });
    const outra = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Outra M209 ${rotulo} ${stamp}` } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const l1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: `L1 M209 ${rotulo} ${stamp}`, company_id: empresa.id } });
    const l2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: `L2 M209 ${rotulo} ${stamp}`, company_id: empresa.id } });
    const lOutra = await prisma.establishment.create({ data: { tenant_id: t.id, name: `LOutra M209 ${rotulo} ${stamp}`, company_id: outra.id } });
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: `M209 ${rotulo}`, email: `m209-${rotulo}-${stamp}@teste.local`, password_hash: "x", role: "OWNER" },
    });
    const caixa = await prisma.user.create({
      data: { tenant_id: t.id, name: "M209 caixa", email: `m209-${rotulo}-caixa-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", emporio_role: "caixa" },
    });
    await vincularTodas(prisma as Dado, t.id, [caixa.id], [l1.id]);
    const conta = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Conta M209 ${rotulo}`, bank: "Banco M209" } });
    const contaArq = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: `Arq M209 ${rotulo}`, bank: "Banco M209", archived_at: new Date() } });
    const ator = (u: Dado, role: Dado = "OPERADOR") => ({ id: u.id as string, role });
    return { t, db, empresa, outra, l1, l2, lOutra, conta, contaArq, owner: ator(owner, "OWNER"), caixa: ator(caixa), ownerId: owner.id as string, caixaId: caixa.id as string };
  }

  const entrada = (X: Dado, nome: string, sobre: Dado = {}) => ({
    name: nome,
    kind: "credito",
    acquirer_id: null,
    bank_account_id: X.conta.id,
    days: 30,
    installments_enabled: true,
    all_establishments: true,
    establishment_ids: [] as string[],
    enabled: true,
    fees: [
      { installments: 1, fee_pct: 2.5, fee_fixed: 0 },
      { installments: 2, fee_pct: 3.5, fee_fixed: 0 },
      { installments: 3, fee_pct: 4.5, fee_fixed: 0.1 },
    ],
    ...sobre,
  });

  try {
    const A = await novoTenant("a");
    const B = await novoTenant("b");

    console.log("Seção 1: criar a forma de crédito");
    const c1 = await F.criarFormaAction(A.db, A.owner, entrada(A, "Rede Crédito"));
    check("criar crédito com conta, prazo 30, parcelado e 1x, 2x, 3x: ok", c1.ok, j(c1));
    const v = c1.data;
    check("a view traz os campos", v?.name === "Rede Crédito" && v.kind === "credito" && v.days === 30 && v.installments_enabled === true && v.all_establishments === true && v.enabled === true && v.archived_at === null && v.in_use === false, j(v));
    check("a conta de destino vem com o nome", v?.bank_account_id === A.conta.id && v.bank_account_name === A.conta.name, j(v));
    check("as três taxas vêm em ordem, com a fixa", v?.fees?.length === 3 && v.fees[0].installments === 1 && v.fees[0].fee_pct === 2.5 && v.fees[2].fee_fixed === 0.1 && v.fees[1].fee_pct === 3.5, j(v?.fees));
    check("a adquirente nasceu com o nome da forma", v?.acquirer_name === "Rede Crédito" && !!v.acquirer_id, j(v));
    const adq = await A.db.cardAcquirer.findFirst({ where: { id: v.acquirer_id } });
    check("a adquirente criada tem os padrões de hoje", adq?.business_day_rule === "proximo_dia_util" && adq.auto_anticipation_enabled === false, j(adq));

    const existente = await A.db.cardAcquirer.create({ data: { name: "Getnet", tenant_id: A.t.id } });
    const c2 = await F.criarFormaAction(A.db, A.owner, entrada(A, "GETNET", { kind: "debito", installments_enabled: false, fees: [{ installments: 1, fee_pct: 1.2, fee_fixed: 0 }] }));
    check("ligar sem adquirente com uma ativa de mesmo nome: usa a existente", c2.ok && c2.data.acquirer_id === existente.id, j(c2));
    check("não criou outra adquirente", (await A.db.cardAcquirer.count({ where: { name: { equals: "getnet", mode: "insensitive" } } })) === 1);

    const c3 = await F.criarFormaAction(A.db, A.owner, entrada(A, "Rascunho", { enabled: false, installments_enabled: false, bank_account_id: null, fees: [{ installments: 1, fee_pct: 0 }] }));
    check("forma desligada, sem conta e sem adquirente: ok", c3.ok && c3.data.enabled === false && c3.data.acquirer_id === null && c3.data.bank_account_id === null && c3.data.fees[0].fee_fixed === 0, j(c3));

    console.log("Seção 2: as recusas da C186");
    const r = (sobre: Dado) => F.criarFormaAction(A.db, A.owner, entrada(A, "Teste recusa", sobre));
    const um = [{ installments: 1, fee_pct: 1 }];
    check("nome vazio", rec(await F.criarFormaAction(A.db, A.owner, entrada(A, "  ")), "VALIDATION_ERROR", 422, "name", "Dê um nome à forma de pagamento."));
    check("nome repetido (sem diferença de maiúscula)", rec(await F.criarFormaAction(A.db, A.owner, entrada(A, "rede crédito")), "VALIDATION_ERROR", 409, "name", "Já existe uma forma com este nome."));
    check("tipo inválido", rec(await r({ kind: "pix" }), "VALIDATION_ERROR", 422, "kind", "Escolha o tipo: cartão de débito, cartão de crédito ou outro."));
    for (const d of [366, -1, 1.5, "30"]) {
      check(`prazo ${j(d)} recusa`, rec(await r({ days: d }), "VALIDATION_ERROR", 422, "days", "O prazo vai de 0 a 365 dias."));
    }
    check("prazo 0 e 365 passam", (await F.criarFormaAction(A.db, A.owner, entrada(A, "Prazo zero", { days: 0, enabled: false }))).ok && (await F.criarFormaAction(A.db, A.owner, entrada(A, "Prazo cheio", { days: 365, enabled: false }))).ok);
    check("ligar sem conta", rec(await r({ bank_account_id: null }), "VALIDATION_ERROR", 422, "bank_account_id", "Escolha a conta de destino antes de ligar a forma."));
    check("conta não achada: 404", rec(await r({ bank_account_id: "nao-existe" }), "NOT_FOUND", 404, "bank_account_id"));
    check("conta de outro tenant: 404", rec(await r({ bank_account_id: B.conta.id }), "NOT_FOUND", 404, "bank_account_id"));
    check("conta arquivada", rec(await r({ bank_account_id: A.contaArq.id }), "VALIDATION_ERROR", 422, "bank_account_id", "Esta conta está arquivada: escolha outra."));
    check("todas_lojas falso sem loja", rec(await r({ all_establishments: false, establishment_ids: [] }), "VALIDATION_ERROR", 422, "establishment_ids", "Escolha ao menos uma loja."));
    check("adquirente inexistente", rec(await r({ acquirer_id: "nao-existe" }), "VALIDATION_ERROR", 422, "acquirer_id", "Escolha uma maquininha ativa."));
    await A.db.cardAcquirer.update({ where: { id: existente.id }, data: { archived_at: new Date() } });
    check("adquirente arquivada", rec(await r({ acquirer_id: existente.id }), "VALIDATION_ERROR", 422, "acquirer_id", "Escolha uma maquininha ativa."));
    await A.db.cardAcquirer.update({ where: { id: existente.id }, data: { archived_at: null } });
    const taxa = "A taxa vai de 0% a 100%.";
    check("taxa acima de 100", rec(await r({ fees: [{ installments: 1, fee_pct: 100.5 }] }), "VALIDATION_ERROR", 422, "fees", taxa));
    check("taxa negativa", rec(await r({ fees: [{ installments: 1, fee_pct: -1 }] }), "VALIDATION_ERROR", 422, "fees", taxa));
    check("taxa fixa negativa", rec(await r({ fees: [{ installments: 1, fee_pct: 1, fee_fixed: -0.5 }] }), "VALIDATION_ERROR", 422, "fees", "A taxa fixa não pode ser negativa."));
    const parc = "Cada número de parcelas vai de 1 a 12 e aparece uma vez.";
    check("parcelas 13", rec(await r({ fees: [...um, { installments: 13, fee_pct: 1 }] }), "VALIDATION_ERROR", 422, "fees", parc));
    check("parcelas 0", rec(await r({ fees: [...um, { installments: 0, fee_pct: 1 }] }), "VALIDATION_ERROR", 422, "fees", parc));
    check("parcelas 1,5", rec(await r({ fees: [...um, { installments: 1.5, fee_pct: 1 }] }), "VALIDATION_ERROR", 422, "fees", parc));
    check("parcelas repetidas", rec(await r({ fees: [...um, { installments: 2, fee_pct: 1 }, { installments: 2, fee_pct: 2 }] }), "VALIDATION_ERROR", 422, "fees", parc));
    check("sem a linha 1x", rec(await r({ fees: [{ installments: 2, fee_pct: 1 }] }), "VALIDATION_ERROR", 422, "fees", "Preencha a taxa à vista (1x)."));
    check("sem nenhuma taxa", rec(await r({ fees: [] }), "VALIDATION_ERROR", 422, "fees", "Preencha a taxa à vista (1x)."));
    check("débito com linha acima de 1x", rec(await r({ kind: "debito", installments_enabled: false, fees: [...um, { installments: 2, fee_pct: 1 }] }), "VALIDATION_ERROR", 422, "fees", "O cartão de débito tem uma taxa só, sem parcelas."));
    check("parcelado ligado sem 2x a 12x", rec(await r({ installments_enabled: true, fees: um }), "VALIDATION_ERROR", 422, "fees", "Preencha a taxa de ao menos um número de parcelas, ou desligue o parcelado."));
    check("parcelado desligado com só 1x passa", (await r({ installments_enabled: false, fees: um, name: "Só à vista" })).ok);
    check("nenhuma recusa gravou forma", (await A.db.emporioPaymentMethod.count({ where: { name: "Teste recusa" } })) === 0);

    console.log("Seção 3: loja de outra empresa que a conta");
    const e1 = await r({ name: "Loja errada", all_establishments: false, establishment_ids: [A.l1.id, A.lOutra.id] });
    check("loja de outra empresa recusa EMPRESAS_DIFERENTES com o nome", rec(e1, "EMPRESAS_DIFERENTES", 409, "establishment_ids") && e1.message === `A loja ${A.lOutra.name} é de outra empresa que a conta.`, j(e1));
    const e2 = await F.criarFormaAction(A.db, A.owner, entrada(A, "Todas e outra", { all_establishments: true, establishment_ids: [A.lOutra.id] }));
    check("Todas as lojas com a escolha explícita de loja da empresa B: EMPRESAS_DIFERENTES", rec(e2, "EMPRESAS_DIFERENTES", 409, "establishment_ids"), j(e2));
    const e3 = await F.criarFormaAction(A.db, A.owner, entrada(A, "Duas lojas", { all_establishments: false, establishment_ids: [A.l1.id, A.l2.id] }));
    check("duas lojas da empresa da conta: ok", e3.ok && e3.data.all_establishments === false && e3.data.establishment_ids.length === 2, j(e3));
    check("loja de outro tenant: recusa", !(await F.criarFormaAction(A.db, A.owner, entrada(A, "Cruzada", { all_establishments: false, establishment_ids: [B.l1.id] }))).ok);

    console.log("Seção 4: editar, arquivar e reativar");
    const antes = c1.data;
    const ed = await F.editarFormaAction(A.db, A.owner, antes.id, entrada(A, "Rede Crédito", {
      acquirer_id: antes.acquirer_id,
      fees: [
        { installments: 1, fee_pct: 2.5, fee_fixed: 0 },
        { installments: 2, fee_pct: 3.9, fee_fixed: 0 },
        { installments: 3, fee_pct: 4.5, fee_fixed: 0.1 },
      ],
    }));
    check("editar a taxa 2x: ok", ed.ok, j(ed));
    check("a 2x tem a taxa nova e as outras ficam", ed.data?.fees?.length === 3 && ed.data.fees[1].fee_pct === 3.9 && ed.data.fees[0].fee_pct === 2.5 && ed.data.fees[2].fee_pct === 4.5 && ed.data.fees[2].fee_fixed === 0.1, j(ed.data?.fees));
    check("editar mantém o mesmo nome sem recusar (o nome é dela)", ed.ok && ed.data.name === "Rede Crédito");
    check("editar com nome de outra forma recusa", rec(await F.editarFormaAction(A.db, A.owner, antes.id, entrada(A, "Duas lojas")), "VALIDATION_ERROR", 409, "name"));
    check("editar forma inexistente: 404", rec(await F.editarFormaAction(A.db, A.owner, "nao-existe", entrada(A, "X")), "NOT_FOUND", 404));
    const editLojas = await F.editarFormaAction(A.db, A.owner, e3.data.id, entrada(A, "Duas lojas", { all_establishments: false, establishment_ids: [A.l2.id] }));
    check("trocar as lojas troca as linhas", editLojas.ok && editLojas.data.establishment_ids.length === 1 && editLojas.data.establishment_ids[0] === A.l2.id, j(editLojas));
    const editTodas = await F.editarFormaAction(A.db, A.owner, e3.data.id, entrada(A, "Duas lojas", { all_establishments: true }));
    check("voltar para Todas as lojas apaga as linhas", editTodas.ok && editTodas.data.establishment_ids.length === 0 && (await A.db.emporioPaymentMethodEstablishment.count({ where: { method_id: e3.data.id } })) === 0, j(editTodas));

    const venda = await F.criarFormaAction(A.db, A.owner, entrada(A, "Com venda"));
    const sale = await A.db.emporioSale.create({ data: { tenant_id: A.t.id, establishment_id: A.l1.id, operation_key: `m209-${stamp}`, number: 1, sold_at: new Date(), net_amount: 10 } });
    await A.db.emporioSalePayment.create({ data: { tenant_id: A.t.id, sale_id: sale.id, kind: "credito_vista", amount: 10, payment_method_id: venda.data.id } });
    const comVenda = await F.listarFormasAction(A.db, A.owner);
    check("in_use é verdadeiro na forma com pagamento", comVenda.ok && comVenda.data.find((f: Dado) => f.id === venda.data.id)?.in_use === true && comVenda.data.find((f: Dado) => f.id === antes.id)?.in_use === false);
    const troca = await F.editarFormaAction(A.db, A.owner, venda.data.id, entrada(A, "Com venda", { kind: "debito", installments_enabled: false, fees: um, acquirer_id: venda.data.acquirer_id }));
    check("tipo mudado numa forma com venda", rec(troca, "VALIDATION_ERROR", 409, "kind", "A forma já tem vendas: o tipo não muda. Crie outra forma."), j(troca));
    const mesmoTipo = await F.editarFormaAction(A.db, A.owner, venda.data.id, entrada(A, "Com venda", { acquirer_id: venda.data.acquirer_id, days: 45 }));
    check("a forma com venda edita o resto (mesmo tipo)", mesmoTipo.ok && mesmoTipo.data.days === 45, j(mesmoTipo));

    const arq = await F.arquivarFormaAction(A.db, A.owner, antes.id);
    check("arquivar: ok, com archived_at", arq.ok && typeof arq.data.archived_at === "string", j(arq));
    check("arquivada fica com o nome ocupado", rec(await F.criarFormaAction(A.db, A.owner, entrada(A, "REDE CRÉDITO")), "VALIDATION_ERROR", 409, "name"));
    const lista = await F.listarFormasAction(A.db, A.owner);
    check("a lista põe as arquivadas no fim", lista.ok && lista.data[lista.data.length - 1].id === antes.id && lista.data.slice(0, -1).every((f: Dado) => f.archived_at === null), j(lista.data?.map((f: Dado) => `${f.name}:${f.archived_at ? "A" : "-"}`)));
    const edArq = await F.editarFormaAction(A.db, A.owner, antes.id, entrada(A, "Rede Crédito", { acquirer_id: antes.acquirer_id, days: 99 }));
    check("editar forma arquivada: 422 sem field", rec(edArq, "VALIDATION_ERROR", 422, undefined, "A forma está arquivada: reative antes de editar.") && edArq.field === undefined, j(edArq));
    check("a forma arquivada não mudou", (await A.db.emporioPaymentMethod.findFirst({ where: { id: antes.id } }))?.days === 30);
    const rea = await F.reativarFormaAction(A.db, A.owner, antes.id);
    check("reativar com conta: volta ligada", rea.ok && rea.data.archived_at === null && rea.data.enabled === true, j(rea));
    await A.db.emporioPaymentMethod.update({ where: { id: c3.data.id }, data: { enabled: true, archived_at: new Date() } });
    const reaSem = await F.reativarFormaAction(A.db, A.owner, c3.data.id);
    check("reativar sem conta: volta desligada", reaSem.ok && reaSem.data.enabled === false && reaSem.data.archived_at === null, j(reaSem));
    check("arquivar e reativar de novo é idempotente", (await F.arquivarFormaAction(A.db, A.owner, c3.data.id)).ok && (await F.arquivarFormaAction(A.db, A.owner, c3.data.id)).ok && (await F.reativarFormaAction(A.db, A.owner, c3.data.id)).ok);
    check("arquivar forma inexistente: 404", rec(await F.arquivarFormaAction(A.db, A.owner, "nao-existe"), "NOT_FOUND", 404));

    console.log("Seção 4b: a maquininha de forma ligada não arquiva; a arquivada volta na edição");
    const Cart: Dado = await import("@/lib/actions/emporio-cartoes");
    const adqY = await A.db.cardAcquirer.create({ data: { name: `Maq Y ${stamp}`, updated_by_user_id: A.ownerId } });
    const umaTaxa = [{ installments: 1, fee_pct: 1, fee_fixed: 0 }];
    const formaY = await F.criarFormaAction(A.db, A.owner, entrada(A, `Forma Y ${stamp}`, { kind: "debito", installments_enabled: false, fees: umaTaxa, acquirer_id: adqY.id }));
    check("forma Y ligada com a maquininha Y", formaY.ok && formaY.data.acquirer_id === adqY.id, j(formaY));
    const arqLigada = await Cart.arquivarAdquirenteAction(A.db, A.owner, adqY.id);
    check(
      "arquivar maquininha de forma ligada: 409 sem field, com o nome da forma",
      rec(arqLigada, "VALIDATION_ERROR", 409, undefined, `Desligue ou troque a maquininha das formas Forma Y ${stamp} antes de arquivar.`) && arqLigada.field === undefined,
      j(arqLigada),
    );
    check("a maquininha segue ativa", (await A.db.cardAcquirer.findFirst({ where: { id: adqY.id } }))?.archived_at === null);
    const desligaY = await F.editarFormaAction(A.db, A.owner, formaY.data.id, entrada(A, `Forma Y ${stamp}`, { kind: "debito", installments_enabled: false, fees: umaTaxa, acquirer_id: adqY.id, enabled: false }));
    check("desligar a forma Y: ok", desligaY.ok && desligaY.data.enabled === false, j(desligaY));
    const arqDesligada = await Cart.arquivarAdquirenteAction(A.db, A.owner, adqY.id);
    check("com a forma desligada, a maquininha arquiva", arqDesligada.ok && typeof arqDesligada.data.archived_at === "string", j(arqDesligada));
    const nomesAntes = await A.db.cardAcquirer.count();
    const religaY = await F.editarFormaAction(A.db, A.owner, formaY.data.id, entrada(A, `Forma Y ${stamp}`, { kind: "debito", installments_enabled: false, fees: umaTaxa, acquirer_id: null, enabled: true }));
    check("ligar de novo: ok, com a MESMA maquininha reativada", religaY.ok && religaY.data.acquirer_id === adqY.id, j(religaY));
    check("a maquininha Y voltou a ativa e nenhuma nova nasceu", (await A.db.cardAcquirer.findFirst({ where: { id: adqY.id } }))?.archived_at === null && (await A.db.cardAcquirer.count()) === nomesAntes);
    check("a reativação está no Histórico", !!(await A.db.emporioAuditLog.findFirst({ where: { action: "cartao.adquirente.reativar", target_id: adqY.id } })));

    console.log("Seção 5: as formas iniciais");
    const C = await novoTenant("c");
    await F.garantirFormasIniciais(C.db);
    const ini = await C.db.emporioPaymentMethod.findMany({ include: { fees: true }, orderBy: { name: "asc" } });
    const esperado: Record<string, string> = { Cielo: "credito", Stone: "credito", "Mercado Pago": "outro", "Mercado Livre": "outro" };
    check("conta nova: cria as quatro", ini.length === 4 && Object.entries(esperado).every(([n, k]) => ini.find((f: Dado) => f.name === n && f.kind === k)), j(ini.map((f: Dado) => f.name)));
    check("todas desligadas, sem conta e sem adquirente, taxa 1x de 0% e prazo 1", ini.every((f: Dado) => !f.enabled && f.bank_account_id === null && f.acquirer_id === null && f.days === 1 && f.fees.length === 1 && f.fees[0].installments === 1 && Number(f.fees[0].fee_pct) === 0));
    check("as chaves iniciais", ["inicial:cielo", "inicial:stone", "inicial:mercado-pago", "inicial:mercado-livre"].every((s) => ini.some((f: Dado) => f.seed_key === s)));
    await F.garantirFormasIniciais(C.db);
    check("chamar de novo não cria nada", (await C.db.emporioPaymentMethod.count()) === 4);
    const lc = await F.listarFormasAction(C.db, C.owner);
    check("listar a conta nova devolve as quatro sem duplicar", lc.ok && lc.data.length === 4, j(lc.data?.length));

    const D = await novoTenant("d");
    const stone = await D.db.cardAcquirer.create({ data: { name: "Stone", tenant_id: D.t.id } });
    const hoje = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    await D.db.cardFeeRate.create({
      data: { tenant_id: D.t.id, establishment_id: D.l1.id, acquirer_id: stone.id, brand: "qualquer", kind: "debito", installments_from: 1, installments_to: 1, fee_pct: 1, days: 1, bank_account_id: D.conta.id, valid_from: new Date(hoje.getTime() - 30 * DIA) },
    });
    await F.garantirFormasIniciais(D.db);
    const nomesD = (await D.db.emporioPaymentMethod.findMany({ select: { name: true } })).map((f: Dado) => f.name).sort();
    check("adquirente Stone com taxa vigente: não cria a Stone, cria as outras três", !nomesD.includes("Stone") && nomesD.length === 3, j(nomesD));

    const Ee = await novoTenant("e");
    await Ee.db.cardAcquirer.create({ data: { name: "Cielo", tenant_id: Ee.t.id } });
    await F.garantirFormasIniciais(Ee.db);
    check("adquirente sem taxa vigente não impede a forma", (await Ee.db.emporioPaymentMethod.count({ where: { name: "Cielo" } })) === 1);

    const G = await novoTenant("g");
    await G.db.emporioPaymentMethod.create({ data: { tenant_id: G.t.id, name: "stone pix", kind: "outro" } });
    await F.garantirFormasIniciais(G.db);
    const nomesG = (await G.db.emporioPaymentMethod.findMany({ select: { name: true } })).map((f: Dado) => f.name);
    check("forma cujo nome começa por Stone: não cria a Stone", !nomesG.includes("Stone") && nomesG.length === 4, j(nomesG));

    const H = await novoTenant("h");
    await H.db.emporioPaymentMethod.create({ data: { tenant_id: H.t.id, name: "Cielo", kind: "debito" } });
    await H.db.emporioPaymentMethod.create({ data: { tenant_id: H.t.id, name: "MERCADO PAGO", kind: "outro" } });
    await F.garantirFormasIniciais(H.db);
    check("nome ocupado por outra forma: não cria e não falha", (await H.db.emporioPaymentMethod.count()) === 4, String(await H.db.emporioPaymentMethod.count()));

    console.log("Seção 5b: duas chamadas ao mesmo tempo numa conta nova");
    const I = await novoTenant("i");
    let excecao: unknown = null;
    await Promise.all([F.garantirFormasIniciais(I.db), F.garantirFormasIniciais(I.db)]).catch((e) => {
      excecao = e;
    });
    check("nenhuma exceção", excecao === null, String(excecao));
    const formasI = await I.db.emporioPaymentMethod.findMany({ include: { fees: true } });
    check("exatamente 4 formas", formasI.length === 4, String(formasI.length));
    check("exatamente 1 linha de taxa em cada", formasI.every((f: Dado) => f.fees.length === 1), j(formasI.map((f: Dado) => f.fees.length)));

    console.log("Seção 6: permissão e Histórico");
    const lCx = await F.listarFormasAction(A.db, A.caixa);
    check("o Caixa não lista: 403", rec(lCx, "FORBIDDEN", 403), j(lCx));
    const cCx = await F.criarFormaAction(A.db, A.caixa, entrada(A, "Do caixa"));
    check("o Caixa não cria: 403", rec(cCx, "FORBIDDEN", 403), j(cCx));
    check("o Caixa não edita nem arquiva", rec(await F.editarFormaAction(A.db, A.caixa, antes.id, entrada(A, "Rede Crédito")), "FORBIDDEN", 403) && rec(await F.arquivarFormaAction(A.db, A.caixa, antes.id), "FORBIDDEN", 403) && rec(await F.reativarFormaAction(A.db, A.caixa, antes.id), "FORBIDDEN", 403));
    check("a forma do Caixa recusado não nasceu", (await A.db.emporioPaymentMethod.count({ where: { name: "Do caixa" } })) === 0);

    const h = async (acao: string, alvo: string) => A.db.emporioAuditLog.findFirst({ where: { action: acao, target_id: alvo } });
    const hc = await h("forma.criar", antes.id);
    check("criar grava forma.criar com o resumo", !!hc && hc.summary === "Criou a forma de pagamento Rede Crédito", j(hc?.summary));
    const he = await h("forma.editar", antes.id);
    check("editar grava forma.editar com as mudanças", !!he && he.summary === "Editou a forma de pagamento Rede Crédito" && Array.isArray(he.changes) && (he.changes as Dado[]).length > 0, j(he));
    const ha = await h("forma.arquivar", antes.id);
    check("arquivar grava forma.arquivar", !!ha && ha.summary === "Arquivou a forma de pagamento Rede Crédito", j(ha?.summary));
    const hr = await h("forma.reativar", antes.id);
    check("reativar grava forma.reativar", !!hr && hr.summary === "Reativou a forma de pagamento Rede Crédito", j(hr?.summary));
    const ac = await A.db.emporioAuditLog.findFirst({ where: { action: "cartao.adquirente.criar", target_id: antes.acquirer_id } });
    check("a adquirente criada pela forma também fica no Histórico", !!ac);
    check("a recusa não deixou linha no Histórico", (await A.db.emporioAuditLog.count({ where: { action: "forma.criar", summary: { contains: "Teste recusa" } } })) === 0);

    console.log("Seção 7: as rotas e o isolamento");
    type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
    const colecao = (await import("@/app/api/v1/emporio/payment-methods/route")) as unknown as Record<string, Handler>;
    const item = (await import("@/app/api/v1/emporio/payment-methods/[id]/route")) as unknown as Record<string, Handler>;
    const arquivar = (await import("@/app/api/v1/emporio/payment-methods/[id]/archive/route")) as unknown as Record<string, Handler>;
    const reativar = (await import("@/app/api/v1/emporio/payment-methods/[id]/unarchive/route")) as unknown as Record<string, Handler>;
    const tokA = signAccessToken(A.ownerId);
    const tokCx = signAccessToken(A.caixaId);
    const tokB = signAccessToken(B.ownerId);
    const url = "http://localhost/api/v1/emporio/payment-methods";
    const chamar = async (tok: string, h: Handler, metodo: string, id: string, corpo?: Dado) => {
      const res = await withBearer(tok, () =>
        h(new Request(id ? `${url}/${id}` : url, { method: metodo, headers: { "content-type": "application/json" }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) }), { params: Promise.resolve({ id }) }),
      );
      return { status: res.status, json: (await res.json().catch(() => null)) as Dado };
    };
    const gA = await chamar(tokA, colecao.GET, "GET", "");
    check("GET lista as formas do tenant (200)", gA.status === 200 && Array.isArray(gA.json?.data) && gA.json.data.some((f: Dado) => f.id === antes.id), j(gA.status));
    const gCx = await chamar(tokCx, colecao.GET, "GET", "");
    check("GET do Caixa: 403", gCx.status === 403 && gCx.json?.error?.code === "FORBIDDEN", j(gCx));
    const pCx = await chamar(tokCx, colecao.POST, "POST", "", entrada(A, "Rota caixa"));
    check("POST do Caixa: 403", pCx.status === 403, j(pCx));
    const pA = await chamar(tokA, colecao.POST, "POST", "", entrada(A, "Rota crédito"));
    check("POST cria (201)", pA.status === 201 && pA.json?.data?.name === "Rota crédito" && pA.json.data.fees.length === 3, j(pA));
    const pRec = await chamar(tokA, colecao.POST, "POST", "", entrada(A, "Rota crédito"));
    check("POST com nome repetido: 409 com field name", pRec.status === 409 && pRec.json?.error?.field === "name", j(pRec));
    const pEmp = await chamar(tokA, colecao.POST, "POST", "", entrada(A, "Rota empresa", { all_establishments: false, establishment_ids: [A.lOutra.id] }));
    check("POST com loja de outra empresa: 409 EMPRESAS_DIFERENTES", pEmp.status === 409 && pEmp.json?.error?.code === "EMPRESAS_DIFERENTES" && pEmp.json.error.field === "establishment_ids", j(pEmp));
    const pTaxa = await chamar(tokA, colecao.POST, "POST", "", entrada(A, "Rota taxa", { fees: [{ installments: 1, fee_pct: 120 }] }));
    check("POST com taxa fora da faixa: 422 em fees", pTaxa.status === 422 && pTaxa.json?.error?.field === "fees", j(pTaxa));
    const pVazio = await chamar(tokA, colecao.POST, "POST", "", { kind: "credito" });
    check("POST sem nome pelo Zod: 422 com field name", pVazio.status === 422 && pVazio.json?.error?.field === "name", j(pVazio));
    const novoId = pA.json.data.id as string;
    const pa = await chamar(tokA, item.PATCH, "PATCH", novoId, entrada(A, "Rota crédito", { days: 10, acquirer_id: pA.json.data.acquirer_id }));
    check("PATCH edita (200)", pa.status === 200 && pa.json?.data?.days === 10, j(pa));
    const ar = await chamar(tokA, arquivar.POST, "POST", novoId);
    check("POST archive (200)", ar.status === 200 && typeof ar.json?.data?.archived_at === "string", j(ar));
    const un = await chamar(tokA, reativar.POST, "POST", novoId);
    check("POST unarchive (200)", un.status === 200 && un.json?.data?.archived_at === null, j(un));
    const gB = await chamar(tokB, colecao.GET, "GET", "");
    check("o tenant B lista só as suas (as quatro iniciais), sem a forma do A", gB.status === 200 && gB.json.data.length === 4 && !gB.json.data.some((f: Dado) => f.id === antes.id), j(gB.json?.data?.map((f: Dado) => f.name)));
    const bEdita = await chamar(tokB, item.PATCH, "PATCH", novoId, entrada(B, "Invasor"));
    check("o tenant B não edita a forma do A: 404", bEdita.status === 404, j(bEdita));
    const bArq = await chamar(tokB, arquivar.POST, "POST", novoId);
    check("o tenant B não arquiva a forma do A: 404", bArq.status === 404, j(bArq));
    check("a forma do A segue ativa", (await A.db.emporioPaymentMethod.findFirst({ where: { id: novoId } }))?.archived_at === null);
  } finally {
    for (const id of tenantIds) {
      await prisma.emporioSalePayment.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.emporioSale.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.cardFeeRate.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.emporioPaymentMethod.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.cardAcquirer.deleteMany({ where: { tenant_id: id } }).catch(() => undefined);
      await prisma.tenant.delete({ where: { id } }).catch((e) => console.log(`limpeza: ${String(e).slice(0, 200)}`));
    }
    await prisma.$disconnect();
  }

  if (falhas > 0) {
    console.log(`\n❌ ${falhas} falha(s)`);
    process.exit(1);
  }
  console.log("\n✅ M209 verde");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
