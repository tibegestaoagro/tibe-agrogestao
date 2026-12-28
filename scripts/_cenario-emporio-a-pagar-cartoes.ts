import "./_env-local";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { exigirBancoLocal } from "./_banco-local";

/**
 * Monta, no banco LOCAL, as contas dos cartoes do A pagar (Q592 a Q596) para o roteiro
 * `scripts/navegador/emporio-a-pagar-cartoes.py`. Nao e suite.
 *
 * Conta NOVA a cada rodada (ct-dono@teste.local): duas lojas, dois fornecedores, dois subcentros, contas pendentes
 * vencidas, de hoje, futura e sem vencimento, e tres pagas. A lista do que foi criado vai para
 * <tmp>/tibe-ct/contas.json: o roteiro calcula dela os numeros esperados, sem ler os do app.
 * Uma segunda conta (ct-muitas@teste.local) tem mais contas vencidas que o limite da lista, sem atrapalhar a primeira.
 */
exigirBancoLocal();

type Dado = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const stamp = Date.now().toString(36);
const EMAIL = "ct-dono@teste.local";
const EMAIL_MUITAS = "ct-muitas@teste.local";
const PASTA = path.join(tmpdir(), "tibe-ct");
const DIA = 86_400_000;

function exigir(r: Dado, oQue: string): Dado {
  if (!r.ok) throw new Error(`${oQue}: ${JSON.stringify(r)}`);
  return r.data;
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const antigo = await P.user.findUnique({ where: { email: EMAIL } });
  if (antigo) await P.user.update({ where: { id: antigo.id }, data: { email: `ct-old-${stamp}@teste.local` } });
  const antigoMuitas = await P.user.findUnique({ where: { email: EMAIL_MUITAS } });
  if (antigoMuitas) await P.user.update({ where: { id: antigoMuitas.id }, data: { email: `ct-muitas-old-${stamp}@teste.local` } });

  const { montarMundo } = await import("./_maquina-de-teste");
  const { hojeEmBrasilia } = await import("@/lib/emporio/cartao");
  const Cx: Dado = await import("@/lib/actions/emporio-caixa");
  const Desp: Dado = await import("@/lib/actions/emporio-despesas");

  const m = await montarMundo("CT");
  const { db, tenantId: T, owner } = m;
  await P.tenant.update({ where: { id: T }, data: { name: `CT Grupo ${stamp}`, trial_ends_at: new Date(Date.now() + 30 * DIA) } });
  await P.establishment.update({ where: { id: m.L1 }, data: { name: "CT Matriz" } });
  await P.establishment.update({ where: { id: m.L2 }, data: { name: "CT Filial" } });
  await P.emporioSupplier.update({ where: { id: m.fornecedorId }, data: { name: "CT Alfa" } });
  const beta = await P.emporioSupplier.create({ data: { tenant_id: T, name: "CT Beta", kind: "externo" } });
  await P.user.update({ where: { id: owner.id }, data: { email: EMAIL, name: "CT Dono" } });

  const raiz = await P.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: T, type: "despesa", parent_id: null } });
  const centros: Record<string, string> = {};
  for (const [i, name] of ["CT Aluguel", "CT Limpeza"].entries()) {
    centros[name] = (await P.emporioCostCenter.create({ data: { tenant_id: T, code: 9001 + i, name, parent_id: raiz.id, sort_order: 98 + i, type: "despesa" } })).id;
  }
  const loja = await P.establishment.findUnique({ where: { id: m.L1 } });
  const banco = exigir(await Cx.criarContaAction(db, owner, { name: "CT Banco", company_id: loja.company_id }), "banco");
  await P.cashMovement.create({ data: { tenant_id: T, bank_account_id: banco.id, direction: "entrada", amount: 50000, origin: "implantacao", occurred_at: new Date(Date.now() - 200 * DIA) } });

  const hoje = hojeEmBrasilia();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const meio = (s: string) => new Date(`${s}T15:00:00.000Z`);
  const mais = (dias: number) => iso(new Date(hoje.getTime() + dias * DIA));
  const mesPassado = (dia: number) => iso(new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - 1, dia)));

  const contas: Dado[] = [];
  const criar = async (nome: string, valor: number, vence: string | null, fornecedor: "CT Alfa" | "CT Beta", centro: string, lojaNome: string, pagaEm: string | null = null) => {
    const r = exigir(
      await Desp.criarContaAvulsaAction(db, owner, {
        establishment_id: lojaNome === "CT Matriz" ? m.L1 : m.L2, description: nome, amount: valor, due_date: meio(vence ?? mais(40)),
        status: "pending", cost_center_id: centros[centro], emporio_supplier_id: fornecedor === "CT Alfa" ? m.fornecedorId : beta.id,
      }),
      nome,
    );
    const linha = await P.financialEntry.findFirstOrThrow({ where: { tenant_id: T, emporio_manual_description: nome }, select: { id: true } });
    if (vence === null) await P.financialEntry.update({ where: { id: linha.id }, data: { due_date: null } });
    if (pagaEm) {
      exigir(
        await Desp.pagarDespesasAction(db, owner, { entry_ids: [linha.id], paid_at: meio(pagaEm), from: { bank_account_id: banco.id }, confirmar_saldo_negativo: true }),
        `pagar ${nome}`,
      );
    }
    void r;
    contas.push({ nome, valor, vence, fornecedor, centro, loja: lojaNome, paga_em: pagaEm });
  };

  await criar("CT Antiga", 100, mais(-100), "CT Alfa", "CT Aluguel", "CT Matriz");
  await criar("CT Novembro Alfa", 200, mesPassado(10), "CT Alfa", "CT Limpeza", "CT Matriz");
  await criar("CT Novembro Beta", 40, mesPassado(15), "CT Beta", "CT Aluguel", "CT Filial");
  await criar("CT Recente", 25, mais(-10), "CT Alfa", "CT Aluguel", "CT Matriz");
  await criar("CT De Hoje", 70, mais(0), "CT Beta", "CT Limpeza", "CT Matriz");
  await criar("CT Futura", 300, mais(20), "CT Alfa", "CT Aluguel", "CT Filial");
  await criar("CT Sem Data", 15, null, "CT Beta", "CT Aluguel", "CT Matriz");
  await criar("CT Paga Novembro", 500, mesPassado(18), "CT Alfa", "CT Aluguel", "CT Matriz", mesPassado(20));
  await criar("CT Paga Hoje Beta", 60, mais(0), "CT Beta", "CT Limpeza", "CT Filial", mais(0));
  await criar("CT Paga Hoje Alfa", 80, mais(0), "CT Alfa", "CT Aluguel", "CT Matriz", mais(0));

  // Mais vencidas que o limite da lista (200), em lote: uma conta pela action serve de molde para as outras.
  const n = await montarMundo("CM");
  await P.tenant.update({ where: { id: n.tenantId }, data: { name: `CT Muitas ${stamp}`, trial_ends_at: new Date(Date.now() + 30 * DIA) } });
  await P.establishment.update({ where: { id: n.L1 }, data: { name: "CM Loja" } });
  await P.user.update({ where: { id: n.owner.id }, data: { email: EMAIL_MUITAS, name: "CM Dono" } });
  const raizN = await P.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: n.tenantId, type: "despesa", parent_id: null } });
  const centroN = await P.emporioCostCenter.create({ data: { tenant_id: n.tenantId, code: 9001, name: "CM Despesa", parent_id: raizN.id, sort_order: 98, type: "despesa" } });
  exigir(
    await Desp.criarContaAvulsaAction(n.db, n.owner, {
      establishment_id: n.L1, description: "CM Molde", amount: 10, due_date: meio(mais(-30)), status: "pending", cost_center_id: centroN.id,
      emporio_supplier_id: n.fornecedorId,
    }),
    "molde",
  );
  const { id: _id, created_at: _c, updated_at: _u, ...molde } = await P.financialEntry.findFirstOrThrow({ where: { tenant_id: n.tenantId, emporio_manual_description: "CM Molde" } });
  const muitas: Dado[] = [];
  const linhas: Dado[] = [];
  for (const [grupo, quantas, valor, dias] of [["Vencida", 204, 10, -30], ["Futura", 3, 7, 25]] as const) {
    for (let i = 1; i <= quantas; i += 1) {
      const nome = `CM ${grupo} ${String(i).padStart(3, "0")}`;
      muitas.push({ nome, valor, grupo });
      linhas.push({ ...molde, emporio_manual_description: nome, amount: valor, due_date: meio(mais(dias)) });
    }
  }
  await P.financialEntry.createMany({ data: linhas });
  muitas.push({ nome: "CM Molde", valor: 10, grupo: "Vencida" });

  mkdirSync(PASTA, { recursive: true });
  writeFileSync(path.join(PASTA, "contas.json"), JSON.stringify({ hoje: iso(hoje), contas, centros, muitas }));
  console.log("Conta:", T, "Arquivos em:", PASTA);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
