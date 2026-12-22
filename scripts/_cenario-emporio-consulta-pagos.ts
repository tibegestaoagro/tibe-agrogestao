import "./_env-local";
import { prisma, prismaForTenant } from "@/lib/prisma";
import { runSerializableTenantTransaction, createLinkedEntry } from "@/lib/financial";
import { CATEGORIA_FRETE } from "@/lib/emporio/frete";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, o cenario da consulta de pagos e recebidos do Emporio (ajustes do financeiro, Onda 2, Task 8)
 * para o roteiro `scripts/navegador/emporio-consulta-pagos.py`. Nao e suite.
 *
 * Cria uma conta (tenant) NOVA a cada rodada, "CP Grupo" (dono cp-dono@teste.local), com duas empresas:
 *   "CP Matriz": lojas "CP Loja A" e "CP Loja B", conta "CP Banco Matriz" (R$ 10.000,00);
 *   "CP Filial": loja "CP Loja F", conta "CP Banco Filial" (R$ 5.000,00).
 *
 * A pagar (todas pagas hoje, pela action):
 *   fornecedor "José Álvaro Materiais" (com acento, para provar a busca sem acento): "CP Cimento" 120 e "CP Areia" 80 na
 *   Loja A, "CP Tijolo" 500 pago so 200 (parcial) na Loja A, "CP Parafuso" 40 na Loja B, "CP Cimento Filial" 30 na Loja F;
 *   Outros "Maria da Conceição": "CP Folha de pagamento" 800 na Loja A;
 *   Outros "Companhia de Energia": "CP Luz Filial" 90 na Loja F;
 *   "CP Conta antiga" 70 na Loja A, paga e SEM destinatario (criada com Outros e zerada no banco: a action nao cria mais assim);
 *   "CP Conta cancelada" 55, SEM destinatario, cancelada;
 *   uma conta de compra ("CP Compra de mercadoria") e uma de frete (categoria "Frete de entrega"), abertas, que nao mudam de destinatario;
 *   despesa fixa "CP Aluguel fixo" (Outros "Locador Fixo") e despesa fixa antiga "CP Fixa antiga" SEM destinatario no modelo.
 * A receber (todos recebidos hoje, pela action): cliente "Clara Açúcar" (com acento) com titulo de 500 recebido em 200 e 100
 *   na Loja A; "Zé da Padaria" (Outros) 120 na Loja A; "Cliente da Filial" 60 na Loja F.
 *
 * Tenant nao se apaga (varias tabelas apontam com Restrict): o email do dono da rodada anterior e trocado
 * (`cp-old-...`), e o fixo passa para a conta nova. So banco local: `exigirBancoLocal()` barra o resto.
 */
exigirBancoLocal();

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMAIL = "cp-dono@teste.local";

type Dado = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  const antigo = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await prisma.user.update({ where: { id: antigo.id }, data: { email: `cp-old-${stamp}-${antigo.id.slice(-6)}@teste.local` } });
  if (process.argv.includes("--limpar")) {
    console.log("Email cp-dono liberado (a conta antiga fica no banco de dev).");
    await prisma.$disconnect();
    return;
  }
  const { garantirEstruturaDoEmporio } = await import("@/lib/emporio/estrutura");
  const t = await prisma.tenant.create({
    data: { name: `CP Grupo ${stamp}`, document: `CP${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 30 * DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  const dono = await prisma.user.create({ data: { tenant_id: t.id, name: "CP Dono", email: EMAIL, password_hash: "sem-senha-o-cookie-vem-do-script", role: "OWNER" } });
  const db = prismaForTenant(t.id);
  await runSerializableTenantTransaction(db, (tx) => garantirEstruturaDoEmporio(tx as never));
  await prisma.emporioSettings.upsert({
    where: { tenant_id: t.id },
    create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
    update: {},
  });

  const padrao = await prisma.emporioCompany.findFirstOrThrow({ where: { tenant_id: t.id }, orderBy: { created_at: "asc" } });
  const matriz = await prisma.emporioCompany.update({ where: { id: padrao.id }, data: { name: "CP Matriz" } });
  const filial = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "CP Filial" } });
  const lojaA = await prisma.establishment.create({ data: { tenant_id: t.id, name: "CP Loja A", company_id: matriz.id } });
  const lojaB = await prisma.establishment.create({ data: { tenant_id: t.id, name: "CP Loja B", company_id: matriz.id } });
  const lojaF = await prisma.establishment.create({ data: { tenant_id: t.id, name: "CP Loja F", company_id: filial.id } });
  const bancoM = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "CP Banco Matriz", company_id: matriz.id, receives_pix: false } });
  const bancoF = await prisma.bankAccount.create({ data: { tenant_id: t.id, name: "CP Banco Filial", company_id: filial.id } });
  for (const [conta, valor] of [[bancoM.id, 10000], [bancoF.id, 5000]] as const) {
    await prisma.cashMovement.create({ data: { tenant_id: t.id, bank_account_id: conta, direction: "entrada", amount: valor, origin: "implantacao", occurred_at: new Date() } });
  }

  const folha = async (type: "despesa" | "receita") => {
    const raiz = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: t.id, type, parent_id: null } });
    return prisma.emporioCostCenter.create({
      data: { tenant_id: t.id, code: type === "despesa" ? 9001 : 9002, name: `CP Folha ${type}`, parent_id: raiz.id, sort_order: 99, type },
    });
  };
  const centroDespesa = (await folha("despesa")).id;
  const centroReceita = (await folha("receita")).id;

  const Dp = (await import("@/lib/actions/emporio-despesas")) as Dado;
  const Rc = (await import("@/lib/actions/emporio-receber")) as Dado;
  const Cx = (await import("@/lib/actions/emporio-caixa")) as Dado;
  const ator = { id: dono.id, role: dono.role };
  // O dia de Brasilia (o que o "Hoje" da tela usa): o dia UTC passa a frente depois das 21h e o pago caia fora do chip.
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const hoje = hojeEmBrasilia();
  const dia = (n: number) => new Date(hoje.getTime() + n * DIA);
  let seq = 0;

  const forn = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: "José Álvaro Materiais", person_kind: "pj" } });

  const avulsa = async (descricao: string, loja: string, valor: number, destino: Dado) => {
    const r = (await Dp.criarContaAvulsaAction(db, ator, {
      establishment_id: loja, description: descricao, amount: valor, due_date: dia(3), status: "pending", cost_center_id: centroDespesa, ...destino,
    })) as Dado;
    if (!r.ok) throw new Error(`conta ${descricao}: ${r.message}`);
    return r.data.entry.entry_id as string;
  };
  const pagar = async (id: string, banco: string, valor?: number) => {
    const r = (await Dp.pagarDespesasAction(db, ator, {
      // Sem `paid_at`: a action paga agora. Meia-noite UTC de hoje seria o dia anterior em Sao Paulo e cairia fora do chip "Hoje".
      entry_ids: [id], from: { bank_account_id: banco }, ...(valor ? { valores: [{ entry_id: id, amount: valor }] } : {}),
    })) as Dado;
    if (!r.ok) throw new Error(`pagar ${id}: ${r.message}`);
  };
  const semDestinatario = (id: string) => prisma.financialEntry.update({ where: { id }, data: { emporio_other_name: null, emporio_supplier_id: null } });

  await pagar(await avulsa("CP Cimento", lojaA.id, 120, { emporio_supplier_id: forn.id }), bancoM.id);
  await pagar(await avulsa("CP Areia", lojaA.id, 80, { emporio_supplier_id: forn.id }), bancoM.id);
  await pagar(await avulsa("CP Tijolo", lojaA.id, 500, { emporio_supplier_id: forn.id }), bancoM.id, 200);
  await pagar(await avulsa("CP Parafuso", lojaB.id, 40, { emporio_supplier_id: forn.id }), bancoM.id);
  await pagar(await avulsa("CP Cimento Filial", lojaF.id, 30, { emporio_supplier_id: forn.id }), bancoF.id);
  await pagar(await avulsa("CP Folha de pagamento", lojaA.id, 800, { emporio_other_name: "Maria da Conceição" }), bancoM.id);
  await pagar(await avulsa("CP Luz Filial", lojaF.id, 90, { emporio_other_name: "Companhia de Energia" }), bancoF.id);
  const antiga = await avulsa("CP Conta antiga", lojaA.id, 70, { emporio_other_name: "temp" });
  await pagar(antiga, bancoM.id);
  await semDestinatario(antiga);

  const cancelada = await avulsa("CP Conta cancelada", lojaA.id, 55, { emporio_other_name: "temp" });
  await semDestinatario(cancelada);
  const cn = (await Dp.cancelarContaAction(db, ator, { entry_id: cancelada, reason: "Cenario CP" })) as Dado;
  if (!cn.ok) throw new Error(`cancelar: ${cn.message}`);

  // Compra e frete: o destinatario vem de outro lugar, entao nao ha "Mudar destinatario".
  const compra = await prisma.emporioPurchase.create({ data: { tenant_id: t.id, establishment_id: lojaA.id, operation_key: `cp-c-${stamp}`, purchased_at: hoje, supplier_id: forn.id } });
  const eCompra = (await runSerializableTenantTransaction(db, (tx) =>
    createLinkedEntry(tx as never, { entry_type: "expense", category: "CP Compra de mercadoria", amount: 60, related_module: "emporio", related_id: compra.id, occurred_at: new Date(), status: "pending", due_date: dia(5), establishment_id: lojaA.id, emporio_supplier_id: forn.id } as never),
  )) as Dado;
  const venda = await prisma.emporioSale.create({ data: { tenant_id: t.id, establishment_id: lojaA.id, operation_key: `cp-v-${stamp}`, number: 1, sold_at: hoje, net_amount: 100, freight_amount: 20 } });
  const eFrete = (await runSerializableTenantTransaction(db, (tx) =>
    createLinkedEntry(tx as never, { entry_type: "expense", category: CATEGORIA_FRETE, amount: 20, related_module: "emporio", related_id: venda.id, occurred_at: new Date(), status: "pending", due_date: dia(5), establishment_id: lojaA.id } as never),
  )) as Dado;
  await prisma.financialEntry.updateMany({ where: { id: { in: [eCompra.id, eFrete.id] } }, data: { emporio_cost_center_id: centroDespesa } });

  const fixa = (await Dp.criarDespesaFixaAction(db, ator, {
    name: "CP Aluguel fixo", kind: "pagar", cost_center_id: centroDespesa, amount: 800, due_day: 20, split_kind: "percentual",
    splits: [{ establishment_id: lojaA.id, value: 100 }], other_name: "Locador Fixo",
  })) as Dado;
  if (!fixa.ok) throw new Error(`fixa: ${fixa.message}`);
  const antigaFixa = (await Dp.criarDespesaFixaAction(db, ator, {
    name: "CP Fixa antiga", kind: "pagar", cost_center_id: centroDespesa, amount: 300, due_day: 25, split_kind: "percentual",
    splits: [{ establishment_id: lojaA.id, value: 100 }], other_name: "temp",
  })) as Dado;
  if (!antigaFixa.ok) throw new Error(`fixa antiga: ${antigaFixa.message}`);
  await prisma.fixedExpenseTemplate.update({ where: { id: antigaFixa.data.id }, data: { other_name: null, supplier_id: null } });

  // A folha pela DESPESA FIXA (o caminho que o item 1 do Review Focus pede): o mes gerado e pago pela action, e depois o
  // destinatario do MODELO muda. O mes ja pago tem de continuar "Maria Souza".
  const folhaFixa = (await Dp.criarDespesaFixaAction(db, ator, {
    name: "CP Folha Maria", kind: "pagar", cost_center_id: centroDespesa, amount: 800, due_day: 20, split_kind: "percentual",
    splits: [{ establishment_id: lojaA.id, value: 100 }], other_name: "Maria Souza",
  })) as Dado;
  if (!folhaFixa.ok) throw new Error(`folha fixa: ${folhaFixa.message}`);
  const ocFolha = await prisma.fixedExpenseOccurrence.findFirstOrThrow({ where: { template_id: folhaFixa.data.id } });
  await pagar(ocFolha.financial_entry_id, bancoM.id);
  await prisma.fixedExpenseTemplate.update({ where: { id: folhaFixa.data.id }, data: { other_name: "Maria S. Oliveira" } });

  // A receber.
  const cliente = (nome: string, tel: string) => prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: nome, person_kind: "pf", phone: tel } as never });
  const clara = await cliente("Clara Açúcar", "34990000401");
  const filialCli = await cliente("Cliente da Filial", "34990000402");
  const titulo = async (valor: number, loja: string, destino: Dado) => {
    const r = (await Rc.criarContaAReceberAction(db, ator, {
      establishment_id: loja, cost_center_id: centroReceita, description: `CP Titulo ${++seq}`, amount: valor, issued_on: hoje,
      parcelas: [{ amount: valor, due_date: dia(5) }], ...destino,
    })) as Dado;
    if (!r.ok) throw new Error(`titulo: ${r.message}`);
    return r.data.entries[0].id as string;
  };
  const receber = async (cli: Dado | null, id: string, valor: number, loja: string, banco: string) => {
    const r = (await Cx.receberPorLinhas(db, ator, {
      operation_key: `cp-r-${stamp}-${++seq}`, establishment_id: loja,
      linhas: [{ ...(cli ? { customer_id: cli.id } : {}), entry_id: id, method: "transferencia", amount: valor, bank_account_id: banco }],
    })) as Dado;
    if (!r.ok) throw new Error(`receber: ${r.message}`);
  };
  const tClara = await titulo(500, lojaA.id, { customer_id: clara.id });
  await receber(clara, tClara, 200, lojaA.id, bancoM.id);
  await receber(clara, tClara, 100, lojaA.id, bancoM.id);
  await receber(null, await titulo(120, lojaA.id, { other_name: "Zé da Padaria" }), 120, lojaA.id, bancoM.id);
  await receber(filialCli, await titulo(60, lojaF.id, { customer_id: filialCli.id }), 60, lojaF.id, bancoF.id);

  console.log("Conta:", t.id, "Loja A:", lojaA.id, "Loja B:", lojaB.id, "Loja F:", lojaF.id, "Fornecedor:", forn.id);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
