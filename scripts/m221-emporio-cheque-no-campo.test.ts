import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M221: Módulo 39 (Empório), ajustes do financeiro, Onda 7, Task 5: a recusa de validação do cheque cai no campo
 * `check` (os campos do cheque), não em `linhas` (o "Valor a receber por título", longe do cheque). A recusa de
 * cheque sem cliente segue em `linhas`, porque é da linha.
 * Roda: `npm run test:m221`
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M221: Módulo 39 (Empório), Onda 7: a recusa do cheque no campo do cheque\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, field?: string) => r.status === status && (field === undefined || r.corpo?.error?.field === field);
let seq = 0;
const chave = (p: string) => `m221-${p}-${stamp}-${(seq += 1)}`;
const diaBr = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Rc = await import("@/lib/actions/emporio-receber");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rotaLote = await import("@/app/api/v1/emporio/settlements/route");

  try {
    const t = await prisma.tenant.create({
      data: { name: `M221 ${stamp}`, document: `M221${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: `Empresa M221 ${stamp}` } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: `Loja M221 ${stamp}`, company_id: empresa.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const owner = await prisma.user.create({
      data: { tenant_id: t.id, name: "M221 own", email: `m221-${stamp}@teste.local`, password_hash: await bcrypt.hash(SENHA, 4), role: "OWNER" },
    });
    const tok = String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
    const ator = { id: owner.id as string, role: "OWNER" as const };
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;
    const hoje = diaBr(new Date());
    const cli = await prisma.emporioCustomer.create({
      data: { tenant_id: t.id, name: "M221 Ana", phone: "(65) 99999-1234", document: "91000000001" },
    });
    const titulo = async (valor: number) => {
      const r = await Rc.criarContaAReceberAction(db, ator, {
        establishment_id: loja.id, cost_center_id: receita, description: `Conta ${valor}`, amount: valor, issued_on: new Date(`${hoje}T00:00:00.000Z`),
        customer_id: cli.id, parcelas: [{ amount: valor, due_date: new Date(`${hoje}T00:00:00.000Z`) }],
      });
      if (!r.ok) throw new Error(`conta a receber: ${j(r)}`);
      return r.data.entries[0].id as string;
    };
    const lote = async (corpo: Dado): Promise<Resp> => {
      const req = new Request("http://localhost/api/v1/emporio/settlements", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "receber", establishment_id: loja.id, ...corpo }),
      });
      const res = await withBearer(tok, (): Promise<Response> => rotaLote.POST(req));
      return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
    };

    const e1 = await titulo(100);
    const docRuim = await lote({
      operation_key: chave("doc"),
      linhas: [{ customer_id: cli.id, entry_id: e1, method: "cheque", amount: 100, check: { number: "1", holder_document: "529.982.247-26" } }],
    });
    check("CPF inválido do emitente: 422 em check", erroDe(docRuim, 422, "check"), `${docRuim.status} ${j(docRuim.corpo?.error)}`);

    const dataRuim = await lote({
      operation_key: chave("data"),
      linhas: [{ customer_id: cli.id, entry_id: e1, method: "cheque", amount: 100, check: { number: "1", good_for: "nao-e-data" } }],
    });
    check("bom para inválido: 422 em check", erroDe(dataRuim, 422), `${dataRuim.status} ${j(dataRuim.corpo?.error)}`);

    const semCliente = await lote({
      operation_key: chave("sc"),
      linhas: [{ entry_id: e1, method: "cheque", amount: 100, check: { number: "1" } }],
    });
    check("cheque sem cliente na linha segue em linhas", erroDe(semCliente, 422, "linhas"), `${semCliente.status} ${j(semCliente.corpo?.error)}`);
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M221 (Módulo 39, Empório): a recusa do cheque no campo passou." : `\n❌ M221 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
