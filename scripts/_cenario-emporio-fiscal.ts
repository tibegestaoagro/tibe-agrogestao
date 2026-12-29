import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario das funcoes Fiscal (Q606 a Q614) e Administrativo (Q624 a Q631) para os roteiros
 * `emporio-fiscal.py` e `emporio-administrativo.py` e para as duas matrizes. Nao e suite.
 *
 * Conta NOVA a cada rodada (emails fc-*@teste.local): Dono, Fiscal, Financeiro, Gestor, Vendedor e Administrativo; duas
 * lojas; uma venda e um orcamento; contas, compras e notas (todas inventadas). Os ids vao para <tmp>/tibe-fc/dados.json.
 * Os saldos (`SALDOS`) nao se repetem em nenhum outro valor: o roteiro os procura na tela do Administrativo.
 * So banco local: `exigirBancoLocal()`.
 */
exigirBancoLocal();

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const stamp = Date.now().toString(36);
const EMAILS = {
  dono: "fc-dono@teste.local",
  fiscal: "fc-fiscal@teste.local",
  fin: "fc-fin@teste.local",
  gestor: "fc-gestor@teste.local",
  vendedor: "fc-vendedor@teste.local",
  adm: "fc-adm@teste.local",
  admSemChaves: "fc-adm-sem-chaves@teste.local",
};
const SALDOS = { gavetaDoVendedor: 1234.56, gavetaLivre: 333.33, gavetaLoja2: 2468.13, gerencia: 987.65, conta: 4321.09 };
const PASTA = path.join(tmpdir(), "tibe-fc");

function exigir(r: Dado, oQue: string): Dado {
  if (!r.ok) throw new Error(`${oQue}: ${JSON.stringify(r)}`);
  return r.data;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  for (const email of Object.values(EMAILS)) {
    const antigo = await P.user.findUnique({ where: { email } });
    if (antigo) await P.user.update({ where: { id: antigo.id }, data: { email: `fc-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  }

  const { montarMundo, chaveDeTeste, novaMaquina } = await import("./_maquina-de-teste");
  const { papelAdministrativo, papelFiscal, papelFinanceiro, TODAS_AS_CHAVES, vincularTodas } = await import("./_emporio-papel");
  const Turno: Dado = await import("@/lib/actions/emporio-turno");
  const { abrirTurnoDeTeste } = await import("./_emporio-turno");
  const { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, montarNfeXml } = await import("./_nfe-de-teste");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const Cat: Dado = await import("@/lib/actions/emporio-catalogo");
  const Cx: Dado = await import("@/lib/actions/emporio-caixa");
  const Desp: Dado = await import("@/lib/actions/emporio-despesas");
  const Compras: Dado = await import("@/lib/actions/emporio-compras");
  const Notas: Dado = await import("@/lib/actions/emporio-notas");
  const Vendas: Dado = await import("@/lib/actions/emporio-vendas");
  const Orc: Dado = await import("@/lib/actions/emporio-orcamentos");
  const Vended: Dado = await import("@/lib/actions/emporio-vendedores");
  const Franq: Dado = await import("@/lib/actions/emporio-franqueados");

  const m = await montarMundo("FC");
  const { db } = m;
  const T = m.tenantId;
  await P.tenant.update({ where: { id: T }, data: { name: `FC Grupo ${stamp}`, trial_ends_at: new Date(Date.now() + 30 * 86_400_000) } });
  await P.establishment.update({ where: { id: m.L1 }, data: { name: "FC Matriz" } });
  await P.establishment.update({ where: { id: m.L2 }, data: { name: "FC Filial" } });
  await P.emporioSupplier.update({ where: { id: m.fornecedorId }, data: { name: "FC Fornecedor Alfa" } });
  await P.emporioCustomer.update({ where: { id: m.clienteId }, data: { name: "FC Cliente" } });
  await P.user.update({ where: { id: m.owner.id }, data: { email: EMAILS.dono, name: "FC Dono" } });
  await P.user.update({ where: { id: m.gestor.id }, data: { email: EMAILS.gestor, name: "FC Gestor" } });
  await P.user.update({ where: { id: m.vendComChave.id }, data: { email: EMAILS.vendedor, name: "FC Vendedor", emporio_keys: [...TODAS_AS_CHAVES] } });
  const novo = async (email: string, name: string, extra: Dado) => {
    const u = await P.user.create({ data: { tenant_id: T, name, email, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OPERADOR", ...extra } });
    return { id: u.id as string, role: "OPERADOR" as const };
  };
  const owner = m.owner;
  const fiscal = await novo(EMAILS.fiscal, "FC Fiscal", papelFiscal());
  const fin = await novo(EMAILS.fin, "FC Financeiro", papelFinanceiro());
  await vincularTodas(P, T, [m.gestor.id, m.vendComChave.id], [m.L1, m.L2]);
  const beta = await P.emporioSupplier.create({ data: { tenant_id: T, name: "FC Fornecedor Beta", kind: "externo" } });

  const DEST = cnpjDeTeste("55667781");
  const EMIT = cnpjDeTeste("11223381");
  const loja = await P.establishment.findUnique({ where: { id: m.L1 } });
  await P.emporioCompany.update({ where: { id: loja.company_id }, data: { name: "FC Empresa", document: DEST } });

  const raiz = await P.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: T, type: "despesa", parent_id: null } });
  const centros: string[] = [];
  for (const [i, name] of ["FC Aluguel", "FC Limpeza"].entries()) {
    const c = await P.emporioCostCenter.create({ data: { tenant_id: T, code: 9001 + i, name, parent_id: raiz.id, sort_order: 98 + i, type: "despesa" } });
    centros.push(c.id);
  }

  const banco = exigir(await Cx.criarContaAction(db, owner, { name: "FC Banco", company_id: loja.company_id }), "banco");
  await P.cashMovement.create({ data: { tenant_id: T, bank_account_id: banco.id, direction: "entrada", amount: 5000, origin: "implantacao", occurred_at: new Date() } });

  exigir(await Cat.definirPrecoAction(db, owner, { establishment_id: m.L1, presentation_id: m.produto.p, price: 40 }), "preco");
  await abrirTurnoDeTeste(db, owner, m.L1);
  const venda = exigir(
    await Vendas.venderAction(db, owner, {
      operation_key: chaveDeTeste("venda"), establishment_id: m.L1, customer_id: m.clienteId,
      items: [{ emporio_product_id: m.produto.e, presentation_id: m.produto.p, quantity: 1, unit_price: 40 }],
      payments: [{ kind: "dinheiro", amount: 40 }],
    }),
    "venda",
  );
  const orcamento = exigir(
    await Orc.salvarOrcamentoAction(db, owner, {
      operation_key: chaveDeTeste("orc"), establishment_id: m.L1, customer_id: m.clienteId,
      items: [{ emporio_product_id: m.produto.e, presentation_id: m.produto.p, quantity: 2 }],
    }),
    "orcamento",
  );
  const vendedorExterno = exigir(await Vended.cadastrarVendedorAction(db, owner, { name: "FC Vendedor de Campo" }), "vendedor");
  const franqueado = exigir(await Franq.cadastrarFranqueadoAction(db, owner, { name: "FC Franqueado", phone: "11999990001" }), "franqueado");
  const maquina = exigir(await novaMaquina(m), "maquina");

  // Contas avulsas: uma do Dono e uma que o Fiscal lancou (grava o autor).
  const em = (dias: number) => new Date(hojeEmBrasilia().getTime() + dias * 86_400_000 + 12 * 3_600_000);
  const conta = async (ator: Dado, description: string, amount: number) =>
    exigir(
      await Desp.criarContaAvulsaAction(db, ator, {
        establishment_id: m.L1, description, amount, due_date: em(5), status: "pending", emporio_supplier_id: m.fornecedorId, cost_center_id: centros[0],
      }),
      description,
    );
  await conta(owner, "FC Conta do Dono", 300);
  await conta(fiscal, "FC Conta do Fiscal", 200);
  await conta(owner, "FC Conta Beta", 120);

  // Fiado recebido em parte: a ficha da receita e fechada ao Fiscal, a da despesa abre.
  exigir(
    await Vendas.venderAction(db, owner, {
      operation_key: chaveDeTeste("fiado"), establishment_id: m.L1, customer_id: m.clienteId,
      items: [{ emporio_product_id: m.produto.e, presentation_id: m.produto.p, quantity: 3, unit_price: 40 }],
      payments: [{ kind: "fiado", amount: 120, due_date: em(20) }],
    }),
    "venda fiado",
  );
  exigir(
    await Cx.receberFiadoAction(db, owner, {
      operation_key: chaveDeTeste("recebe"), establishment_id: m.L1, customer_id: m.clienteId, amount: 37, kind: "pix", bank_account_id: banco.id,
    }),
    "receber parte do fiado",
  );
  const receita = await P.financialEntry.findFirstOrThrow({
    where: { tenant_id: T, entry_type: "income", status: "pending", emporio_customer_id: m.clienteId, emporio_cost_center_id: { not: null }, payments: { some: {} } },
    select: { id: true },
  });
  const despesa = await P.financialEntry.findFirstOrThrow({ where: { tenant_id: T, emporio_manual_description: "FC Conta do Dono" }, select: { id: true } });
  const contasVivas = async (ids: string[]) =>
    (await P.financialEntry.findMany({ where: { id: { in: ids }, status: "pending" }, select: { id: true }, orderBy: { due_date: "asc" } })).map((e: Dado) => e.id as string);
  // O valor parcial vai em `valores`: um `amount` solto e ignorado, e a conta seria quitada inteira.
  const pagarParte = async (entryId: string) => {
    exigir(
      await Desp.pagarDespesasAction(db, fin, {
        entry_ids: [entryId], paid_at: em(0), from: { bank_account_id: banco.id }, valores: [{ entry_id: entryId, amount: 1 }], confirmar_saldo_negativo: true,
      }),
      "pagar parte",
    );
    const depois = await P.financialEntry.findUniqueOrThrow({ where: { id: entryId }, select: { status: true } });
    if (depois.status !== "pending") throw new Error(`pagar parte: a conta ficou ${depois.status}, e tinha de seguir pendente`);
  };

  // Compras, cada uma com um total proprio para o roteiro achar a linha.
  const compra = async (ator: Dado, total: number, received: boolean) =>
    exigir(
      await Compras.criarCompraAction(db, ator, {
        operation_key: chaveDeTeste("fc"), establishment_id: m.L1, supplier_id: beta.id, purchased_at: em(0), received,
        items: [{ emporio_product_id: m.produto.e, presentation_id: m.produto.p, quantity: 1, item_total: total }],
        payment: { kind: "a_prazo", due_date: em(30) },
      }),
      `compra ${total}`,
    );
  await compra(fiscal, 51, true);
  const parcial = await compra(fiscal, 52, true);
  await compra(owner, 53, false);
  const daParcial = await P.financialEntry.findMany({ where: { tenant_id: T, related_module: "emporio", related_id: parcial.id }, select: { id: true } });
  await pagarParte((await contasVivas(daParcial.map((e: Dado) => e.id)))[0]);

  // Notas: importadas pelo Dono; lancadas conforme a situacao que o roteiro olha.
  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, cnpjDeTeste("99887781"));
  instalarPkiDeTeste(pki);
  await resetLoginRateLimit("emporio-nfe", owner.id);
  const notas: Record<string, string> = {};
  const importar = async (numero: number, valor: number, cfop = "5102", codigo = `FC-${numero}`) => {
    const xml = montarNfeXml({
      emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio FC Ltda", ie: "123456789" },
      destinatario: { cnpj: DEST },
      numero,
      itens: [{ codigo, cfop, descricao: `Item da nota ${numero}`, valor, quantidade: "1.0000" }],
      assinar: assinarCom(pki.emitente),
    }).xml;
    const n = exigir(await Notas.importarNotaAction(db, owner, { file_name: `fc-${numero}.xml`, content: xml }), `importar ${numero}`);
    notas[String(numero)] = n.id;
    return n.id as string;
  };
  const lancar = async (ator: Dado, id: string, valor: number) =>
    exigir(
      await Notas.lancarNotaAction(db, ator, id, {
        establishment_id: m.L1, purchased_at: em(0), received: true, items: [{ item_number: 1, destination: "despesa" }],
        cost_center_id: centros[1], payment: { kind: "parcelas", installments: [{ due_date: em(40), amount: valor / 100 }] },
      }),
      `lancar ${id}`,
    );
  const contasDaNota = async (id: string) => {
    const n = exigir(await Notas.lerNotaAction(db, owner, id), "ler nota");
    return n.launch.entries.map((e: Dado) => e.id ?? e.entry_id) as string[];
  };
  await importar(8001, 8000); // pendente: o Fiscal lanca pela tela
  await importar(8004, 8400, "5949"); // pendente e sem sugestao de classe
  await importar(8008, 8800, "5102", "FC-8001"); // mesmo codigo da 8001: depois dela, o vinculo sugere servico
  await lancar(fin, await importar(8002, 8200), 8200); // de outra pessoa, tudo arquivado: reabrivel
  for (const id of await contasDaNota(notas["8002"])) {
    exigir(await Desp.cancelarContaAction(db, fin, { entry_id: id, reason: "cenario" }), "arquivar conta da nota");
  }
  await lancar(fiscal, await importar(8003, 8300), 8300); // dele, com pagamento parcial
  await pagarParte((await contasVivas(await contasDaNota(notas["8003"])))[0]);
  await lancar(fiscal, await importar(8006, 8600), 8600); // dele, sem pagamento: pode corrigir
  await lancar(fin, await importar(8007, 8700), 8700); // de outra pessoa, conta viva
  exigir(await Notas.descartarNotaAction(db, owner, await importar(8005, 8500), { reason: "cenario" }), "descartar");

  // Administrativo (Q624 a Q628). Vem depois do que o `emporio-fiscal` usa, para nao mudar nada dele.
  await novo(EMAILS.adm, "FC Administrativo", papelAdministrativo([...TODAS_AS_CHAVES]));
  await novo(EMAILS.admSemChaves, "FC Adm Sem Chaves", papelAdministrativo([]));
  const vendedor = { id: m.vendComChave.id, role: "OPERADOR" as const };
  const caixa1 = await P.cashRegister.findFirstOrThrow({ where: { tenant_id: T, establishment_id: m.L1, number: 1 } });
  const caixa2 = exigir(await Turno.criarCaixaAction(db, owner, { establishment_id: m.L1 }), "caixa 2");
  const caixa3 = exigir(await Turno.criarCaixaAction(db, owner, { establishment_id: m.L1 }), "caixa 3");
  const caixaL2 = await P.cashRegister.findFirstOrThrow({ where: { tenant_id: T, establishment_id: m.L2, number: 1 } });
  const cofre = exigir(await Cx.criarContaAction(db, owner, { name: "FC Banco Cofre", company_id: loja.company_id }), "cofre");
  for (const onde of [
    { cash_register_id: caixa2.id, amount: SALDOS.gavetaDoVendedor },
    { cash_register_id: caixa3.id, amount: SALDOS.gavetaLivre },
    { cash_register_id: caixaL2.id, amount: SALDOS.gavetaLoja2 },
    { manager_establishment_id: m.L1, amount: SALDOS.gerencia },
    { bank_account_id: cofre.id, amount: SALDOS.conta },
  ]) {
    exigir(await Cx.saldoInicialCaixaAction(db, owner, onde), "saldo inicial");
  }
  // Uma forma de cartao nas lojas: o balcao do Administrativo le as formas da loja.
  const Formas: Dado = await import("@/lib/actions/emporio-formas-pagamento");
  const maquininha = await P.cardAcquirer.create({ data: { tenant_id: T, name: "FC Maquininha" } });
  exigir(
    await Formas.criarFormaAction(db, owner, {
      name: "FC Cartao Credito", kind: "credito", acquirer_id: maquininha.id, bank_account_id: banco.id, days: 30,
      installments_enabled: false, all_establishments: true, establishment_ids: [], enabled: true,
      fees: [{ installments: 1, fee_pct: 3 }],
    }),
    "forma de cartao",
  );

  const turnoVendedor = await abrirTurnoDeTeste(db, vendedor, m.L1, undefined, { cash_register_id: caixa2.id });
  exigir(
    await Vendas.venderAction(db, vendedor, {
      operation_key: chaveDeTeste("venda-vend"), establishment_id: m.L1, cash_register_id: caixa2.id, customer_id: m.clienteId,
      items: [{ emporio_product_id: m.produto.e, presentation_id: m.produto.p, quantity: 1, unit_price: 40 }],
      payments: [{ kind: "dinheiro", amount: 40 }],
    }),
    "venda do vendedor",
  );

  mkdirSync(PASTA, { recursive: true });
  writeFileSync(
    path.join(PASTA, "dados.json"),
    JSON.stringify({
      tenant: T, receita: receita.id, despesa: despesa.id, loja: m.L1, produto: m.produto.e, fornecedor: m.fornecedorId, centros, notas,
      venda: venda.id, orcamento: orcamento.id, vendedor: vendedorExterno.id, franqueado: franqueado.id, maquina: maquina.id,
      apresentacao: m.produto.p, loja2: m.L2, caixa1: caixa1.id, caixa2: caixa2.id, caixa3: caixa3.id, caixaL2: caixaL2.id,
      turnoVendedor: turnoVendedor.id, saldos: SALDOS,
    }),
  );
  desinstalarPkiDeTeste();
  console.log("Conta:", T, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
