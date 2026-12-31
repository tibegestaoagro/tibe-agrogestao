import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M284: Módulo 39 (Empório), ajustes de 29/12, o Administrativo lança e não paga (Q627).
 *
 *   npx tsx scripts/m284-emporio-administrativo.test.ts
 *
 * 1: o que faz. 2: não paga. 3: o que não faz. 4: a conta que é dele. 5: desfazer e cancelar.
 * 6: as chaves. 7: contatos e Meu Dia. 8: os outros papéis como antes.
 */

import { chaveDeTeste, limparMundo, montarMundo, novaMaquina, type AtorDeTeste } from "./_maquina-de-teste";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";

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

const passou = (r: Dado) => r?.ok === true;
const barrado = (r: Dado) => r?.ok === false && r.status === 403;
const recusaExata = (r: Dado, message: string, field?: string) => barrado(r) && r.message === message && (field === undefined || r.field === field);

const PAGAR_A_PRAZO = "Quem dá entrada não paga. Lance a prazo: a conta vai para o A pagar.";
const PAGAR_PENDENTE = "Quem dá entrada não paga. Lance a conta como pendente.";
const SO_EDITA = "Você só edita a conta que lançou e que ainda não tem pagamento.";
const SO_ARQUIVA = "Você só arquiva a conta que lançou e que ainda não tem pagamento.";
const SO_DESFAZ = "Você só desfaz o lançamento que fez e que ainda não tem pagamento.";
const SO_CANCELA = "Você só cancela a compra que lançou e que ainda não tem pagamento.";
const SO_LIGA = "Você só liga a conta que lançou e que ainda não tem pagamento.";
const SO_DESLIGA = "Você só desliga a conta que lançou e que ainda não tem pagamento.";

const data = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const EMIT = cnpjDeTeste("11223384");
const OUTRA_CA = cnpjDeTeste("99887784");
const DEST = cnpjDeTeste("55667784");

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const acao = async (nome: string) => (await import(`@/lib/actions/emporio-${nome}`)) as Dado;
  const [Acordos, Cx, Cat, Cli, Compras, Conv, Desp, Editar, Encargos, Entre, Equipe, Est, Forn, Maq, Notas, Desfazer, Orc, Prod, Vendas, MeuDia] = await Promise.all(
    [
      "acordos", "caixa", "catalogo", "clientes", "compras", "conversao", "despesas", "conta-editar", "encargos", "entre-empresas",
      "equipe", "estoque", "fornecedores", "maquinas-usadas", "notas", "notas-desfazer", "orcamentos", "producao", "vendas", "meu-dia",
    ].map(acao),
  );
  const [Contatos, Custos] = [(await import("@/lib/actions/contacts")) as Dado, await acao("maquinas-custos")];
  const [Aprova, Centros, Direto, Estornos, Previsao] = await Promise.all(
    ["aprovacoes", "centros-de-custo", "lancamento-direto", "estornos", "previsao"].map(acao),
  );
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { vincularTodas, papelFiscal, papelFinanceiro, papelAdministrativo, TODAS_AS_CHAVES } = await import("./_emporio-papel");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");

  const ids: string[] = [];
  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  try {
    instalarPkiDeTeste(pki);
    const A = await montarMundo("ADM");
    ids.push(A.tenantId);
    const { owner, gestor, db } = A;
    const stamp = Date.now().toString(36);
    const mkUser = async (suf: string, extra: Dado): Promise<AtorDeTeste> => {
      const u = await P.user.create({
        data: { tenant_id: A.tenantId, name: `M284 ${suf}`, email: `m284-${suf}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...extra },
      });
      return { id: u.id, role: "OPERADOR" };
    };
    const fiscal = await mkUser("fiscal", papelFiscal());
    const financeiro = await mkUser("fin", papelFinanceiro());
    const adm = await mkUser("adm", papelAdministrativo());
    const admCom = await mkUser("admcom", papelAdministrativo([...TODAS_AS_CHAVES]));
    const doisAdm = [["sem chave", adm], ["com chaves", admCom]] as const;
    const vendedor = A.vendComChave;
    await P.user.update({ where: { id: vendedor.id }, data: { emporio_keys: [...TODAS_AS_CHAVES] } });
    await vincularTodas(P, A.tenantId, [gestor.id, vendedor.id], [A.L1, A.L2]);

    const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
    await P.emporioCompany.update({ where: { id: loja.company_id }, data: { document: DEST } });
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const banco = await Cx.criarContaAction(db, owner, { name: "Banco M284", company_id: loja.company_id });
    if (!banco.ok) throw new Error(`banco: ${JSON.stringify(banco)}`);
    const saldo = (await Cx.saldoInicialCaixaAction(db, owner, { bank_account_id: banco.data.id, amount: 100000 })) as Dado;
    if (!saldo.ok) throw new Error(`saldo: ${JSON.stringify(saldo)}`);
    const categoria = await P.productCategory.create({ data: { tenant_id: A.tenantId, name: `M284 ${stamp}` } });
    const hoje = data(new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()));

    let numero = 8400;
    const importar = async (ator: AtorDeTeste, valor = 1000) => {
      const n = ++numero;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M284 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero: n,
        itens: [{ codigo: `S${n}`, cfop: "5102", valor, quantidade: "2.0000" }],
        assinar: assinarCom(pki.emitente),
      }).xml;
      await resetLoginRateLimit("emporio-nfe", ator.id);
      const r = (await Notas.importarNotaAction(db, ator, { file_name: `n${n}.xml`, content: xml })) as Dado;
      if (!r.ok) throw new Error(`importar: ${JSON.stringify(r)}`);
      return r;
    };
    const lancar = (ator: AtorDeTeste, nota: Dado, payment: Dado, destino: "mercadoria" | "despesa" = "mercadoria") =>
      Notas.lancarNotaAction(db, ator, nota.id, {
        establishment_id: A.L1, purchased_at: hoje, received: true,
        items: [
          destino === "mercadoria"
            ? { item_number: 1, destination: destino, emporio_product_id: A.produto.e, presentation_id: A.produto.p }
            : { item_number: 1, destination: destino },
        ],
        ...(destino === "despesa" ? { cost_center_id: centro } : {}), payment,
      }) as Promise<Dado>;
    const parcelas = () => ({ kind: "parcelas", installments: [{ due_date: data("2027-03-10"), amount: 4 }, { due_date: data("2027-04-10"), amount: 6 }] });
    const compra = (ator: AtorDeTeste, payment: Dado) =>
      Compras.criarCompraAction(db, ator, {
        operation_key: chaveDeTeste("m284"), establishment_id: A.L1, supplier_id: A.fornecedorId, purchased_at: hoje, received: false,
        items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 2, item_total: 50 }],
        payment,
      }) as Promise<Dado>;
    const aPrazo = () => ({ kind: "a_prazo", due_date: data("2027-03-15") });
    const aVista = () => ({ kind: "a_vista", paid_from: { bank_account_id: banco.data.id } });
    const comEntrada = () => ({
      kind: "parcelada", down_payment: 10, installments: [{ due_date: data("2027-03-10"), amount: 40 }], paid_from: { bank_account_id: banco.data.id },
    });
    const conta = (ator: AtorDeTeste, extra: Dado = {}) =>
      Desp.criarContaAvulsaAction(db, ator, {
        establishment_id: A.L1, description: `Conta ${chaveDeTeste("c")}`, amount: 100, due_date: data("2027-03-10"), status: "pending",
        emporio_supplier_id: A.fornecedorId, cost_center_id: centro, ...extra,
      }) as Promise<Dado>;
    const idDaConta = async (ator: AtorDeTeste): Promise<string> => {
      const r = await conta(ator);
      if (!r.ok) throw new Error(`conta: ${JSON.stringify(r)}`);
      return r.data.entry.entry_id;
    };
    const pagarParte = async (entryId: string) => {
      const r = (await Desp.pagarDespesasAction(db, financeiro, {
        entry_ids: [entryId], paid_at: hoje, from: { bank_account_id: banco.data.id }, valores: [{ entry_id: entryId, amount: 1 }], confirmar_saldo_negativo: true,
      })) as Dado;
      if (!r.ok) throw new Error(`pagar: ${JSON.stringify(r)}`);
    };
    const quantas = (m: string) => P[m].count({ where: { tenant_id: A.tenantId } }) as Promise<number>;
    const quantosPagamentos = () => quantas("financialPayment");
    const retrato = async () =>
      JSON.stringify([
        await quantas("emporioPurchase"), await quantas("financialEntry"), await quantosPagamentos(), await quantas("cashMovement"), await quantas("stockMovement"),
      ]);

    for (const establishment_id of [A.L1, A.L2]) {
      const preco = (await Cat.definirPrecoAction(db, owner, { establishment_id, presentation_id: A.produto.p, price: 40 })) as Dado;
      if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);
    }
    const turno = await abrirTurnoDeTeste(db, adm, A.L1);
    const vender = (ator: AtorDeTeste, lojaId: string, reg: string, payments: Dado[]) =>
      Vendas.venderAction(db, ator, {
        operation_key: chaveDeTeste("venda"), establishment_id: lojaId, cash_register_id: reg, customer_id: A.clienteId,
        items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 1, unit_price: 40 }],
        payments,
      }) as Promise<Dado>;

    await rodar("1. o que o Administrativo faz", async () => {
      const v = await vender(adm, A.L1, turno.cash_register_id, [{ kind: "dinheiro", amount: 40 }]);
      check("venda à vista em dinheiro", passou(v), v);
      const orc = (await Orc.salvarOrcamentoAction(db, adm, {
        operation_key: chaveDeTeste("orc"), establishment_id: A.L1, customer_id: A.clienteId,
        items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 1, unit_price: 40 }],
      })) as Dado;
      check("orçamento", passou(orc), orc);
      const cli = (await Cli.cadastrarClienteAction(db, adm, { name: "Cliente do Administrativo", person_kind: "pf", phone: "11988887777" })) as Dado;
      check("cadastra cliente", passou(cli), cli);
      const fiado = await vender(adm, A.L1, turno.cash_register_id, [{ kind: "fiado", amount: 40 }]);
      check("cenário: venda a fiado", passou(fiado), fiado);
      const rec = (await Cx.receberFiadoAction(db, adm, {
        operation_key: chaveDeTeste("rec"), establishment_id: A.L1, customer_id: A.clienteId, kind: "dinheiro", amount: 10, cash_register_id: turno.cash_register_id,
      })) as Dado;
      check("recebe fiado", passou(rec), rec);

      const nota = await importar(adm);
      const l = await lancar(adm, nota.data, parcelas());
      check("importa e lança nota em parcelas", passou(l) && l.data.status === "lancada", l);
      const c = await compra(adm, aPrazo());
      check("compra a prazo", passou(c), c);
      check("recebe a compra", passou(await Compras.receberCompraAction(db, adm, c.data?.id ?? "-", {})));
      const forn = (await Forn.cadastrarFornecedorAction(db, adm, { kind: "externo", name: "Fornecedor do Administrativo" })) as Dado;
      check("cadastra fornecedor", passou(forn), forn);
      check("edita fornecedor", passou(await Forn.editarFornecedorAction(db, adm, forn.data?.id ?? "-", { name: "Fornecedor Corrigido" })));
      const prod = (await Cat.criarProdutoEmporioAction(db, adm, { name: "Produto do Administrativo", category_id: categoria.id, base_unit: "unidade" })) as Dado;
      check("cria produto", passou(prod), prod);
      check("edita produto", passou(await Cat.editarProdutoEmporioAction(db, adm, prod.data?.id ?? "-", { brand: "Marca" })));
      check("lista o A pagar", passou(await Desp.listarContasAPagarAction(db, adm)));

      const minha = await conta(adm);
      check("cria conta avulsa pendente", passou(minha), minha);
      const ed = (await Editar.editarContaAvulsaAction(db, adm, minha.data?.entry.entry_id ?? "-", { description: "Corrigida", amount: 120 })) as Dado;
      check("edita a conta que criou", passou(ed) && ed.data.amount === 120 && ed.data.name === "Corrigida", ed);
      const cv = (await Desp.corrigirDespesaAction(db, adm, minha.data?.entry.entry_id ?? "-", { amount: 130 })) as Dado;
      check("corrige o valor da que criou", passou(cv), cv);
      const arq = (await Desp.cancelarContaAction(db, adm, { entry_id: minha.data?.entry.entry_id ?? "-", reason: "erro" })) as Dado;
      check("arquiva a conta que criou", passou(arq), arq);

      for (const destino of ["mercadoria", "despesa"] as const) {
        const n = await importar(adm);
        await lancar(adm, n.data, parcelas(), destino);
        check(`prévia da própria nota (${destino})`, passou(await Desfazer.lerPreviaDaCorrecaoAction(db, adm, n.data.id)));
        const r = (await Desfazer.desfazerLancamentoDaNotaAction(db, adm, n.data.id, { reason: "errei", refund_total: 0 })) as Dado;
        check(`desfaz a nota que lançou (${destino})`, passou(r) && r.data.status === "pendente", r);
      }
      const n2 = await importar(adm);
      await Notas.descartarNotaAction(db, adm, n2.data.id, { reason: "duplicada" });
      check("volta a nota descartada", passou(await Notas.voltarNotaParaPendenteAction(db, adm, n2.data.id)));
      const c2 = await compra(adm, aPrazo());
      check("prévia da própria compra", passou(await Compras.lerPreviaDoCancelamentoAction(db, adm, c2.data?.id ?? "-")));
      const can = (await Compras.cancelarCompraAction(db, adm, c2.data?.id ?? "-", { reason: "errei", refund_total: 0 })) as Dado;
      check("cancela a compra que lançou", passou(can), can);
    });

    await rodar("2. o Administrativo não paga, com e sem chave", async () => {
      for (const [quem, ator] of doisAdm) {
        const nota = await importar(ator);
        const antes = await retrato();
        const paga = await conta(ator, { status: "paid", paid_at: hoje, from: { bank_account_id: banco.data.id } });
        check(`${quem}: conta avulsa paga recusa no status`, recusaExata(paga, PAGAR_PENDENTE, "status"), paga);
        for (const destino of ["mercadoria", "despesa"] as const) {
          const r = await lancar(ator, nota.data, aVista(), destino);
          check(`${quem}: nota à vista (${destino}) recusa no pagamento`, recusaExata(r, PAGAR_A_PRAZO, "payment"), r);
        }
        for (const [nome, pg] of [
          ["à vista", aVista()],
          ["com entrada", comEntrada()],
          ["paga pela gaveta", { kind: "a_vista", paid_from: { establishment_id: A.L1 } }],
        ] as const) {
          const r = await compra(ator, pg);
          check(`${quem}: compra ${nome} recusa no pagamento`, recusaExata(r, PAGAR_A_PRAZO, "payment"), r);
        }
        check(`${quem}: nada foi gravado`, (await retrato()) === antes, [antes, await retrato()]);
        check(`${quem}: a nota segue pendente`, (await P.emporioReceivedInvoice.findFirst({ where: { id: nota.data.id } })).status === "pendente");
      }
      const antes = await retrato();
      const maq = (await novaMaquina(
        A,
        {
          entry_mode: "purchase", entry_cost: undefined, entry_date: undefined,
          purchase: { supplier_id: A.fornecedorId, purchased_at: hoje, received: false, item_total: 500, payment: aVista() },
        },
        admCom,
      )) as Dado;
      check("máquina comprada à vista: recusa", recusaExata(maq, PAGAR_A_PRAZO), maq);
      check("a máquina recusada não gravou nada", (await retrato()) === antes);
    });

    await rodar("3. o que o Administrativo não faz", async () => {
      const x = "nao-existe";
      for (const [quem, ator] of doisAdm) {
        const escritas: [string, () => Promise<Dado>][] = [
          ["pagar conta", () => Desp.pagarDespesasAction(db, ator, { entry_ids: [x], paid_at: hoje, from: { bank_account_id: banco.data.id } })],
          ["desarquivar conta", () => Desp.desarquivarContaAction(db, ator, x)],
          ["criar despesa fixa", () => Desp.criarDespesaFixaAction(db, ator, {})],
          ["regra do Vendeu, Pagou", () => Desp.criarRegraVariavelAction(db, ator, {})],
          ["acordo de fiado", () => Acordos.fazerAcordoAction(db, ator, A.clienteId, {})],
          ["juros e multa", () => Encargos.gravarRegraDeEncargoAction(db, ator, {})],
          ["transferência entre empresas", () => Entre.transferirEntreEmpresasAction(db, ator, {})],
          ["pessoa na equipe", () => Equipe.cadastrarMembroAction(db, ator, { name: "X", email: "x@teste.local", emporio_role: "vendedor" })],
          ["saldo inicial de caixa", () => Cx.saldoInicialCaixaAction(db, ator, { establishment_id: A.L1, amount: 10 })],
          ["marcar boleto como pago", () => Cx.pagarBoletoAction(db, ator, x, { bank_account_id: banco.data.id })],
          ["definir preço", () => Cat.definirPrecoAction(db, ator, { establishment_id: A.L1, presentation_id: A.produto.p, price: 99 })],
          ["estornar pagamento", () => Estornos.estornarBaixaAction(db, ator, x, { operation_key: chaveDeTeste("e"), reason: "x" })],
          ["estornar liquidação", () => Estornos.estornarLiquidacaoAction(db, ator, x, { operation_key: chaveDeTeste("e"), reason: "x" })],
          ["adiar vencimento", () => Desp.adiarVencimentoContaAction(db, ator, { entry_id: x, due_date: data("2027-05-10") })],
          ["mudar o centro de um lançamento", () => Centros.reclassificarLancamentoAction(db, ator, x, { cost_center_id: centro })],
          ["prever a liquidação", () => Previsao.preverLiquidacaoAction(db, ator, { entry_id: x, expected_on: null })],
          ["lançamento direto", () => Direto.lancarDiretoAction(db, ator, {})],
          ["estornar lançamento direto", () => Direto.estornarLancamentoDiretoAction(db, ator, {})],
          ["aprovar pagamento", () => Aprova.aprovarPedidoDePagamentoAction(db, ator, x)],
          ["recusar pagamento", () => Aprova.recusarPedidoDePagamentoAction(db, ator, x, { reason: "x" })],
        ];
        for (const [nome, fn] of escritas) {
          const r = await fn();
          check(`${quem}, ${nome}: 403`, barrado(r), r);
        }
      }
      const antes = await retrato();
      const comPreco = (await novaMaquina(A, { price: 40000 }, admCom)) as Dado;
      check("máquina com preço: 403", barrado(comPreco), comPreco);
      const maq = (await novaMaquina(A, {}, admCom)) as Dado;
      check("cenário: máquina sem preço", passou(maq), maq);
      const preco = (await Maq.editarMaquinaAction(db, admCom, maq.data?.id ?? "-", { price: 40000 })) as Dado;
      check("definir preço de máquina: 403", barrado(preco), preco);
      check("a recusa do preço não criou conta", JSON.parse(await retrato())[1] === JSON.parse(antes)[1]);
    });

    await rodar("4. a conta que é dele", async () => {
      const doDono = await idDaConta(owner);
      const e1 = (await Editar.editarContaAvulsaAction(db, adm, doDono, { description: "Não grava" })) as Dado;
      check("editar a conta do Dono: 403", recusaExata(e1, SO_EDITA, "description"), e1);
      const v1 = (await Desp.corrigirDespesaAction(db, adm, doDono, { amount: 1 })) as Dado;
      check("valor da conta do Dono: 403", recusaExata(v1, SO_EDITA, "amount"), v1);
      const a1 = (await Desp.cancelarContaAction(db, adm, { entry_id: doDono, reason: "x" })) as Dado;
      check("arquivar a conta do Dono: 403", recusaExata(a1, SO_ARQUIVA), a1);
      const linha = await P.financialEntry.findUnique({ where: { id: doDono } });
      check("a conta do Dono não mudou", linha.status === "pending" && Number(linha.amount) === 100 && linha.emporio_manual_description !== "Não grava");

      const minha = await idDaConta(adm);
      await pagarParte(minha);
      const e2 = (await Editar.editarContaAvulsaAction(db, adm, minha, { description: "Não grava" })) as Dado;
      check("editar a própria depois de paga em parte: 403", recusaExata(e2, SO_EDITA), e2);
      const a2 = (await Desp.cancelarContaAction(db, adm, { entry_id: minha, reason: "x" })) as Dado;
      check("arquivar a própria paga em parte: 403", recusaExata(a2, SO_ARQUIVA), a2);
      const v2 = (await Desp.corrigirDespesaAction(db, adm, minha, { amount: 1 })) as Dado;
      check("valor da própria paga em parte: 403", recusaExata(v2, SO_EDITA, "amount"), v2);
    });

    await rodar("4b. a conta que nasceu na ficha da máquina", async () => {
      const maq = (await novaMaquina(A, {}, owner)) as Dado;
      const servico = async (ator: AtorDeTeste) => {
        const r = (await Custos.lancarCustoAction(db, ator, maq.data.id, {
          operation_key: chaveDeTeste("sv"), kind: "servico", description: "Retífica", supplier_id: A.fornecedorId, amount: 500, due_date: new Date(),
        })) as Dado;
        const linha = await P.emporioUsedMachineCost.findFirst({ where: { machine_id: maq.data.id, created_by_user_id: ator.id }, orderBy: { created_at: "desc" } });
        return { r, id: linha?.id ?? "-", conta: linha?.financial_entry_id ?? "-" };
      };
      const estado = async (id: string) => (await P.financialEntry.findUnique({ where: { id } }))?.status;
      const doDono = await servico(owner);
      const dele = await servico(admCom);
      check("cenário: as duas contas nasceram pendentes", (await estado(doDono.conta)) === "pending" && (await estado(dele.conta)) === "pending", { a: doDono.r, b: dele.r });
      const vista = (await Maq.lerMaquinaAction(db, admCom, maq.data.id)) as Dado;
      const oferece = (id: string) => vista.data?.costs.find((c: Dado) => c.id === id)?.can_undo;
      check("a ficha só oferece desfazer a dele", oferece(doDono.id) === false && oferece(dele.id) === true, { dono: oferece(doDono.id), dele: oferece(dele.id) });
      const alheia = (await Custos.desfazerCustoAction(db, admCom, maq.data.id, doDono.id)) as Dado;
      check("desfazer a conta que o Dono lançou na ficha: 403", recusaExata(alheia, SO_DESFAZ), alheia);
      check("a conta do Dono segue pendente", (await estado(doDono.conta)) === "pending");
      const propria = (await Custos.desfazerCustoAction(db, admCom, maq.data.id, dele.id)) as Dado;
      check("desfazer a que ele lançou: passa e cancela", passou(propria) && (await estado(dele.conta)) === "cancelled", propria);
      const peloDono = (await Custos.desfazerCustoAction(db, owner, maq.data.id, doDono.id)) as Dado;
      check("o Dono desfaz qualquer uma", passou(peloDono) && (await estado(doDono.conta)) === "cancelled", peloDono);
      const outra = await servico(owner);
      const peloVendedor = (await Custos.desfazerCustoAction(db, vendedor, maq.data.id, outra.id)) as Dado;
      check("o Vendedor com a chave desfaz a do Dono, como antes", passou(peloVendedor) && (await estado(outra.conta)) === "cancelled", peloVendedor);
    });

    await rodar("4c. ligar e desligar da máquina a conta que já existia", async () => {
      const maq = (await novaMaquina(A, {}, owner)) as Dado;
      const ligar = (ator: AtorDeTeste, id: string) =>
        Custos.ligarContaAction(db, ator, maq.data.id, { kind: "servico", financial_entry_id: id }) as Promise<Dado>;
      const desligar = async (ator: AtorDeTeste, id: string) => {
        const linha = await P.emporioUsedMachineCost.findFirst({ where: { financial_entry_id: id, canceled_at: null } });
        return (await Custos.desfazerCustoAction(db, ator, maq.data.id, linha?.id ?? "-")) as Dado;
      };
      const centroDe = async (id: string) => (await P.financialEntry.findUnique({ where: { id } })).emporio_cost_center_id as string;
      const podeDesfazer = async (ator: AtorDeTeste, id: string) =>
        ((await Maq.lerMaquinaAction(db, ator, maq.data.id)) as Dado).data?.costs.find((c: Dado) => c.financial_entry_id === id && !c.canceled_at)?.can_undo;

      const doDono = await idDaConta(owner);
      const minha = await idDaConta(admCom);
      const pagaEmParte = await idDaConta(admCom);
      await pagarParte(pagaEmParte);
      const nota = await importar(admCom);
      await lancar(admCom, nota.data, parcelas(), "despesa");
      const daNota = (await P.emporioReceivedInvoiceEntry.findMany({ where: { invoice_id: nota.data.id } })).map((e: Dado) => e.financial_entry_id) as string[];
      await pagarParte(daNota[0]);
      check("cenário: nota em duas parcelas, uma com pagamento", daNota.length === 2, daNota);

      const lista = (await Custos.listarContasParaLigarAction(db, admCom, maq.data.id)) as Dado;
      const oferecidas = new Set<string>(lista.data?.map((c: Dado) => c.id));
      check("a lista traz a dele sem pagamento", oferecidas.has(minha), lista);
      check("a lista não traz a do Dono, a paga em parte nem as parcelas da nota já paga", ![doDono, pagaEmParte, ...daNota].some((id) => oferecidas.has(id)), [...oferecidas]);

      for (const [nome, id] of [
        ["a conta do Dono", doDono],
        ["a própria paga em parte", pagaEmParte],
        ["a parcela livre da nota com outra já paga", daNota[1]],
      ] as const) {
        const r = await ligar(admCom, id);
        check(`ligar ${nome}: 403, e o centro não muda`, recusaExata(r, SO_LIGA, "financial_entry_id") && (await centroDe(id)) === centro, r);
      }

      const l = await ligar(admCom, minha);
      const naMaquina = await centroDe(minha);
      check("ligar a própria sem pagamento: passa e muda o centro", passou(l) && naMaquina !== centro, l);
      check("a ficha oferece desligar", (await podeDesfazer(admCom, minha)) === true);
      const d = await desligar(admCom, minha);
      check("desliga a própria, e o centro volta", passou(d) && (await centroDe(minha)) === centro, d);
      await ligar(admCom, minha);
      await pagarParte(minha);
      check("depois de paga em parte, a ficha não oferece desligar", (await podeDesfazer(admCom, minha)) === false);
      const dPaga = await desligar(admCom, minha);
      check("desligar a própria já paga em parte: 403, e o centro fica", recusaExata(dPaga, SO_DESLIGA) && (await centroDe(minha)) === naMaquina, dPaga);

      check("o Dono liga a dele", passou(await ligar(owner, doDono)));
      check("a ficha oferece desligar ao Dono e não ao Administrativo", (await podeDesfazer(owner, doDono)) === true && (await podeDesfazer(admCom, doDono)) === false);
      const dDono = await desligar(admCom, doDono);
      check("desligar a que o Dono lançou: 403, e o centro fica", recusaExata(dDono, SO_DESLIGA) && (await centroDe(doDono)) === naMaquina, dDono);
      const dVend = await desligar(vendedor, doDono);
      check("o Vendedor com a chave desliga a do Dono, como antes", passou(dVend) && (await centroDe(doDono)) === centro, dVend);
      const lVend = await ligar(vendedor, doDono);
      check("o Vendedor com a chave liga a do Dono, como antes", passou(lVend), lVend);
    });

    await rodar("5. desfazer e cancelar o que não pode", async () => {
      const compraDoDono = await compra(owner, aPrazo());
      const previa = (await Compras.lerPreviaDoCancelamentoAction(db, adm, compraDoDono.data?.id ?? "-")) as Dado;
      check("prévia de cancelar a compra do Dono: 403", recusaExata(previa, SO_CANCELA), previa);
      const corrigir = (id: string) => Desfazer.desfazerLancamentoDaNotaAction(db, adm, id, { reason: "errei", refund_total: 0 }) as Promise<Dado>;
      for (const destino of ["mercadoria", "despesa"] as const) {
        const deles = await importar(owner);
        await lancar(owner, deles.data, parcelas(), destino);
        const r = await corrigir(deles.data.id);
        check(`desfazer a nota do Dono (${destino}): 403`, recusaExata(r, SO_DESFAZ), r);
        const volta = (await Notas.voltarNotaParaPendenteAction(db, adm, deles.data.id)) as Dado;
        check(`voltar a nota do Dono (${destino}): 403`, recusaExata(volta, SO_DESFAZ), volta);

        const minha = await importar(adm);
        const l = await lancar(adm, minha.data, parcelas(), destino);
        if (!l.ok) throw new Error(`lançar: ${JSON.stringify(l)}`);
        const linha = (await P.emporioReceivedInvoice.findFirst({ where: { id: minha.data.id } })) as Dado;
        const ligada = await P.emporioReceivedInvoiceEntry.findFirst({ where: { invoice_id: minha.data.id } });
        const uma = ligada ? ligada.financial_entry_id : (await P.financialEntry.findFirst({ where: { related_id: linha.purchase_id } })).id;
        await pagarParte(uma);
        const antes = await quantosPagamentos();
        const r2 = await corrigir(minha.data.id);
        check(`desfazer a própria com parcela paga (${destino}): 403`, recusaExata(r2, SO_DESFAZ), r2);
        const prev = (await Desfazer.lerPreviaDaCorrecaoAction(db, adm, minha.data.id)) as Dado;
        check(`prévia com parcela paga (${destino}): 403`, recusaExata(prev, SO_DESFAZ), prev);
        check(`a baixa continua viva (${destino})`, (await quantosPagamentos()) === antes && (await P.financialPayment.count({ where: { entry_id: uma } })) === 1);
      }
      const doDono = await compra(owner, aPrazo());
      const r3 = (await Compras.cancelarCompraAction(db, adm, doDono.data.id, { reason: "x", refund_total: 0 })) as Dado;
      check("cancelar a compra do Dono: 403", recusaExata(r3, SO_CANCELA), r3);
      const paga = await compra(adm, aPrazo());
      await pagarParte((await P.financialEntry.findFirst({ where: { related_id: paga.data.id } })).id);
      const r4 = (await Compras.cancelarCompraAction(db, adm, paga.data.id, { reason: "x", refund_total: 0 })) as Dado;
      check("cancelar a própria compra paga em parte: 403", recusaExata(r4, SO_CANCELA), r4);
    });

    await rodar("6. as chaves", async () => {
      const turnoCom = await abrirTurnoDeTeste(db, admCom, A.L2);
      const venda = await vender(admCom, A.L2, turnoCom.cash_register_id, [{ kind: "dinheiro", amount: 40 }]);
      if (!venda.ok) throw new Error(`venda: ${JSON.stringify(venda)}`);
      const item = await P.emporioSaleItem.findFirst({ where: { sale_id: venda.data.id } });
      const devolver = (ator: AtorDeTeste) =>
        Vendas.devolverAction(db, ator, venda.data.id, {
          operation_key: chaveDeTeste("dev"), refund_kind: "dinheiro", cash_register_id: turnoCom.cash_register_id,
          items: [{ sale_item_id: item.id, quantity: 1 }],
        }) as Promise<Dado>;

      const comp = (await Cat.criarProdutoEmporioAction(db, owner, { name: "M284 Componente", category_id: categoria.id, base_unit: "unidade" })) as Dado;
      const final = (await Cat.criarProdutoEmporioAction(db, owner, { name: "M284 Final", category_id: categoria.id, base_unit: "unidade" })) as Dado;
      if (!comp.ok || !final.ok) throw new Error(`produtos: ${JSON.stringify([comp, final])}`);
      const impl = (await Est.implantarEstoqueAction(db, owner, { establishment_id: A.L1, emporio_product_id: comp.data.id, sealed: [], loose_qty: 10, unit_cost: 5 })) as Dado;
      const receita = (await Prod.definirComposicaoAction(db, owner, final.data.id, { reference_qty: 1, items: [{ component_emporio_product_id: comp.data.id, quantity: 1 }] })) as Dado;
      if (!impl.ok || !receita.ok) throw new Error(`composição: ${JSON.stringify([impl, receita])}`);
      const novo = (await Cat.criarProdutoEmporioAction(db, owner, { name: "M284 Sem estoque", category_id: categoria.id, base_unit: "unidade" })) as Dado;

      /** `passa`: o que se espera de quem tem a chave; recusa de negócio que não é 403 conta como passar. */
      const casos: [string, (ator: AtorDeTeste) => Promise<Dado>, (r: Dado) => boolean][] = [
        ["devolver", devolver, passou],
        ["contagem", (a) => Est.registrarContagemAction(db, a, { establishment_id: A.L1, emporio_product_id: A.produto.e, loose_qty: 20, reason: "conferência" }), passou],
        ["perda", (a) => Est.registrarPerdaAction(db, a, { establishment_id: A.L1, emporio_product_id: A.produto.e, quantity: 1, reason: "avaria" }), passou],
        ["estoque inicial", (a) => Est.implantarEstoqueAction(db, a, { establishment_id: A.L1, emporio_product_id: novo.data.id, sealed: [], loose_qty: 3, unit_cost: 1 }), passou],
        ["produção", (a) => Prod.produzirAction(db, a, { operation_key: chaveDeTeste("prod"), establishment_id: A.L1, emporio_product_id: final.data.id, produced_qty: 2 }), passou],
        ["depositar cheque", (a) => Cx.depositarChequeAction(db, a, "nao-existe", { bank_account_id: banco.data.id }), (r) => r.ok === false && r.status === 404],
        ["cadastrar máquina", (a) => novaMaquina(A, {}, a) as Promise<Dado>, passou],
        ["converter unidade", (a) => Conv.converterUnidadeAction(db, a, "nao-existe", { content_qty: 1 }), (r) => !barrado(r)],
      ];
      for (const [nome, fn, passa] of casos) {
        const sem = await fn(adm);
        check(`${nome}: sem chave, 403`, barrado(sem), sem);
        const com = await fn(admCom);
        check(`${nome}: com a chave, passa`, passa(com), com);
      }
    });

    await rodar("7. contatos e Meu Dia", async () => {
      const contato = await P.contact.create({ data: { tenant_id: A.tenantId, name: "Contato M284" } });
      for (const [quem, ator, rotulo] of [["Administrativo", adm, "administrativo"], ["Administrativo com chaves", admCom, "administrativo"], ["Fiscal", fiscal, "fiscal"]] as const) {
        const lista = (await Contatos.listContactsParaAtor(db, ator)) as Dado;
        check(`${quem}: lista de contatos`, recusaExata(lista, `O acesso ${rotulo} não inclui os contatos.`), lista);
        const ficha = (await Contatos.getContactDetail(db, contato.id, ator)) as Dado;
        check(`${quem}: ficha do contato`, recusaExata(ficha, `O acesso ${rotulo} não inclui a ficha do contato.`), ficha);
      }
      const SO_EMPORIO = "Seu acesso é só ao Empório.";
      for (const [quem, ator] of [["vendedor", vendedor], ["gestor", gestor], ["financeiro", financeiro]] as const) {
        const lista = (await Contatos.listContactsParaAtor(db, ator)) as Dado;
        const ficha = (await Contatos.getContactDetail(db, contato.id, ator)) as Dado;
        check(`Q674: ${quem}: não vê mais os contatos nem a ficha`, recusaExata(lista, SO_EMPORIO) && recusaExata(ficha, SO_EMPORIO), [lista, ficha]);
      }
      check("dono: segue vendo os contatos", passou(await Contatos.listContactsParaAtor(db, owner)) && passou(await Contatos.getContactDetail(db, contato.id, owner)));

      const agora = data("2027-03-09");
      const userDe = (a: AtorDeTeste) => ({ id: a.id, role: a.role, tenant_id: A.tenantId });
      const doDono = (await MeuDia.itensDoEmporioNoDia(db, owner, { agora })) as Dado[];
      check("cenário: o Dono tem item no dia", doDono.length > 0);
      for (const [quem, ator] of doisAdm) {
        const itens = (await MeuDia.itensDoEmporioNoDia(db, ator, { agora })) as Dado[];
        check(`${quem}: itensDoEmporioNoDia vazio`, itens.length === 0, itens);
        const completo = (await MeuDia.lerItensDoDiaCompleto(db, userDe(ator), { agora })) as Dado[];
        check(`${quem}: lerItensDoDiaCompleto vazio`, completo.length === 0, completo);
        const resumo = (await MeuDia.resumoDoEmporio(db, ator)) as Dado;
        check(
          `${quem}: resumo sem o A pagar`,
          typeof resumo?.sales_today === "number" && typeof resumo?.fiado_open === "number" && resumo?.payables_open === null,
          resumo,
        );
      }
      await P.tenantFeature.updateMany({ where: { tenant_id: A.tenantId, feature_key: "emporio" }, data: { enabled: false } });
      await P.financialEntry.create({
        data: { tenant_id: A.tenantId, entry_type: "expense", category: "Conta da fazenda", amount: 77, status: "pending", due_date: hoje },
      });
      const semRecurso = (await MeuDia.lerItensDoDiaCompleto(db, userDe(adm))) as Dado[];
      check("sem o recurso Empório: nada da fazenda para ele", semRecurso.length === 0, semRecurso);
      await P.tenantFeature.updateMany({ where: { tenant_id: A.tenantId, feature_key: "emporio" }, data: { enabled: true } });
    });

    await rodar("8. os outros papéis respondem como antes", async () => {
      const paga = () => ({ status: "paid", paid_at: hoje, from: { bank_account_id: banco.data.id } });
      const f = await conta(fiscal, paga());
      check("fiscal: conta paga recusa", recusaExata(f, PAGAR_PENDENTE, "status"), f);
      const fc = await compra(fiscal, comEntrada());
      check("fiscal: compra com entrada recusa", recusaExata(fc, PAGAR_A_PRAZO, "payment"), fc);
      check("fiscal: o resumo do Meu Dia não vem", (await MeuDia.resumoDoEmporio(db, fiscal)) === null);
      check("fiscal: sem item no dia", ((await MeuDia.itensDoEmporioNoDia(db, fiscal, { agora: data("2027-03-09") })) as Dado[]).length === 0);

      const pf = await conta(financeiro, paga());
      check("financeiro: conta paga passa", passou(pf), pf);
      const ff = await compra(financeiro, aPrazo());
      check("financeiro: segue sem lançar compra", barrado(ff), ff);
      const gc = await compra(gestor, comEntrada());
      check("gestor: compra com entrada passa", passou(gc), gc);
      const gp = await conta(gestor, paga());
      check("gestor: conta paga passa", passou(gp), gp);
      const vc = await compra(vendedor, aPrazo());
      check("vendedor: compra a prazo passa", passou(vc), vc);
      const vn = await conta(vendedor);
      check("vendedor: segue sem lançar conta", recusaExata(vn, "Só o gestor da loja pode mexer nas despesas da loja."), vn);

      const doDono = await compra(owner, aPrazo());
      const semVend = (await Compras.cancelarCompraAction(db, vendedor, doDono.data.id, { reason: "x", refund_total: 0 })) as Dado;
      check("vendedor: segue sem cancelar compra", recusaExata(semVend, "Só o gestor da loja pode cancelar uma compra."), semVend);
      check("gestor: cancela a compra do Dono", passou(await Compras.cancelarCompraAction(db, gestor, doDono.data.id, { reason: "x", refund_total: 0 })));
      const alheia = await idDaConta(owner);
      check("vendedor: segue sem editar conta", barrado(await Editar.editarContaAvulsaAction(db, vendedor, alheia, { description: "X" })));
      check("financeiro: edita conta alheia", passou(await Editar.editarContaAvulsaAction(db, financeiro, alheia, { description: "Do financeiro" })));
      check("gestor: segue sem arquivar", barrado(await Desp.cancelarContaAction(db, gestor, { entry_id: alheia, reason: "x" })));
      check("financeiro: arquiva conta alheia", passou(await Desp.cancelarContaAction(db, financeiro, { entry_id: alheia, reason: "x" })));

      const nota = await importar(owner);
      await lancar(owner, nota.data, parcelas(), "despesa");
      const fin = (await Desfazer.desfazerLancamentoDaNotaAction(db, financeiro, nota.data.id, { reason: "x", refund_total: 0 })) as Dado;
      check("financeiro: desfaz a nota do Dono", passou(fin), fin);
      const rg = (await MeuDia.resumoDoEmporio(db, gestor)) as Dado;
      const rv = (await MeuDia.resumoDoEmporio(db, vendedor)) as Dado;
      check("gestor vê o A pagar no resumo, o vendedor não", typeof rg?.payables_open === "number" && rv?.payables_open === null, [rg, rv]);
    });
  } finally {
    desinstalarPkiDeTeste();
    for (const id of ids) {
      // FKs NoAction: ligações e notas antes de compra, conta e produto.
      await P.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
      await P.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
      await P.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
      await limparMundo(id);
    }
  }

  console.log(falhas === 0 ? "\n✅ M284 passou (Módulo 39)" : `\n❌ M284 (Módulo 39): ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
