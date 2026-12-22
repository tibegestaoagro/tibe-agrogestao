/**
 * Montagem das suítes das máquinas usadas (m246 em diante). Quem importa já
 * carregou `./_env-local` e chamou `exigirBancoLocal()`.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Role = "OWNER" | "ADMIN" | "OPERADOR" | "VISUALIZADOR";
export type AtorDeTeste = { id: string; role: Role };

export type MundoDeMaquina = {
  tenantId: string;
  db: Dado;
  owner: AtorDeTeste;
  gestor: AtorDeTeste;
  vendComChave: AtorDeTeste;
  vendSemChave: AtorDeTeste;
  L1: string;
  /** A loja que permite estoque negativo. */
  L2: string;
  fornecedorId: string;
  clienteId: string;
  /** Produto comum: saldo 10 em cada loja, a R$ 25,00. `p` é a apresentação "Unidade". */
  produto: { e: string; p: string; productId: string };
};

const DIA = 86_400_000;

export async function montarMundo(rotulo: string): Promise<MundoDeMaquina> {
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Est = await import("@/lib/actions/emporio-estoque");
  const { vincularTodas } = await import("./_emporio-papel");
  const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

  const t = await prisma.tenant.create({
    data: { name: `MAQ ${rotulo} ${stamp}`, document: `MQ${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });

  const mk = async (suf: string, role: Role, extra: Dado = {}): Promise<AtorDeTeste> => {
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: `MAQ ${suf}`, email: `maq-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: "x", role, ...extra },
    });
    return { id: u.id, role };
  };
  const owner = await mk("own", "OWNER");
  const gestor = await mk("gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  const vendComChave = await mk("vcom", "OPERADOR", { emporio_role: "vendedor", emporio_keys: ["lancar_compra"] });
  const vendSemChave = await mk("vsem", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });

  const db = prismaForTenant(t.id) as Dado;
  const loja = async (n: number) => {
    const r = await Cat.criarEstabelecimentoAction(db, owner, { name: `MAQ ${rotulo} Loja ${n}` });
    if (!r.ok) throw new Error(`loja: ${JSON.stringify(r)}`);
    return r.data.id as string;
  };
  const L1 = await loja(1);
  const L2 = await loja(2);
  await prisma.establishment.update({ where: { id: L2 }, data: { allow_negative_stock: true } });
  await vincularTodas(prisma as Dado, t.id, [gestor.id, vendComChave.id, vendSemChave.id], [L1]);

  const fornecedor = await prisma.emporioSupplier.create({ data: { tenant_id: t.id, name: `MAQ Fornecedor ${rotulo}`, kind: "externo" } as Dado });
  const cliente = await prisma.emporioCustomer.create({ data: { tenant_id: t.id, name: `MAQ Cliente ${rotulo}`, person_kind: "pf", phone: "11999990000" } as Dado });

  const categoria = await db.productCategory.create({ data: scoped({ name: `MAQ Peças ${stamp}` }) });
  const prod = await Cat.criarProdutoEmporioAction(db, owner, { name: `MAQ Filtro ${rotulo}`, category_id: categoria.id, base_unit: "unidade" });
  if (!prod.ok) throw new Error(`produto: ${JSON.stringify(prod)}`);
  const apres = await Cat.criarApresentacaoAction(db, owner, prod.data.id, { name: "Unidade", base_qty: 1, is_sealed_package: false });
  if (!apres.ok) throw new Error(`apresentação: ${JSON.stringify(apres)}`);
  for (const establishment_id of [L1, L2]) {
    const r = await Est.implantarEstoqueAction(db, owner, { establishment_id, emporio_product_id: prod.data.id, sealed: [], loose_qty: 10, unit_cost: 25 });
    if (!r.ok) throw new Error(`implantar: ${JSON.stringify(r)}`);
  }

  return {
    tenantId: t.id, db, owner, gestor, vendComChave, vendSemChave, L1, L2,
    fornecedorId: fornecedor.id, clienteId: cliente.id,
    produto: { e: prod.data.id, p: apres.data.id, productId: prod.data.product_id },
  };
}

let seq = 0;
export const chaveDeTeste = (prefixo: string) => `${prefixo}-${Date.now().toString(36)}-${(seq += 1)}`;

/** Máquina "que já era nossa", de R$ 30.000, na loja 1, cadastrada pelo dono. `extra` troca qualquer campo. */
export async function novaMaquina(mundo: MundoDeMaquina, extra: Dado = {}, ator: AtorDeTeste = mundo.owner) {
  const M = await import("@/lib/actions/emporio-maquinas-usadas");
  return M.criarMaquinaAction(mundo.db, ator, {
    operation_key: chaveDeTeste("maq"),
    establishment_id: mundo.L1,
    machine_type: "trator",
    brand: "MF",
    model: "275",
    year: 2010,
    entry_mode: "owned",
    entry_date: "2026-01-15",
    entry_cost: 30000,
    ...extra,
  });
}

export async function limparMundo(tenantId: string): Promise<void> {
  const { prisma } = await import("@/lib/prisma");
  await prisma.tenant.delete({ where: { id: tenantId } }).catch((e: unknown) =>
    console.log(`  (teardown ${tenantId}: ${e instanceof Error ? e.message.slice(0, 200) : e})`),
  );
}
