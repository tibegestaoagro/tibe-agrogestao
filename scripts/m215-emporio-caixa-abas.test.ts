import "./_env-local";
import { papelDeFixture } from "./_emporio-papel";
import { exigirBancoLocal } from "./_banco-local";
import { abrirTurnoDeTeste } from "./_emporio-turno";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";
import {
  abaDoCaixa,
  abasDoCaixa,
  enderecoDaTelaNova,
  enderecoDoCaixa,
  ROTULO_DA_ABA_DO_CAIXA,
  type AbaDoCaixa,
} from "@/lib/emporio/dinheiro-telas";

exigirBancoLocal();

/**
 * Meu Empório, ajustes do financeiro, Onda 6 (Tarefa 1): as abas do Caixa
 * (funções puras, C200 e C201), o endereço de cada aba (C202) e os links de
 * outras telas que passam a dizer a aba (C203). Roda: `npm run test:m215`
 */

let falhas = 0;
let total = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  total += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}
const j = (x: unknown) => JSON.stringify(x);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

console.log("🗂️  M215: abas do Caixa, puras, e os links que dizem a aba\n");

function puras() {
  console.log("1. Funções puras");
  const cinco: AbaDoCaixa[] = ["gavetas", "contas", "receber", "transferencias", "movimentos"];
  const tres: AbaDoCaixa[] = ["gavetas", "receber", "movimentos"];
  check("sem contas e sem transferência: três abas", j(abasDoCaixa({ veContas: false, transfere: false })) === j(tres), j(abasDoCaixa({ veContas: false, transfere: false })));
  check("com os dois: as cinco, na ordem da C200", j(abasDoCaixa({ veContas: true, transfere: true })) === j(cinco));
  check("só contas: sem Transferências", j(abasDoCaixa({ veContas: true, transfere: false })) === j(["gavetas", "contas", "receber", "movimentos"]));
  check("só transferência: sem Contas", j(abasDoCaixa({ veContas: false, transfere: true })) === j(["gavetas", "receber", "transferencias", "movimentos"]));
  check(
    "os rótulos",
    j(ROTULO_DA_ABA_DO_CAIXA) ===
      j({ gavetas: "Gavetas", contas: "Contas", receber: "A receber", transferencias: "Transferências", movimentos: "Movimentos" }),
  );
  check("sem aba na URL, quem cuida do dinheiro abre em Contas", abaDoCaixa(undefined, cinco, true) === "contas");
  check("sem aba na URL, os outros abrem em Gavetas", abaDoCaixa(undefined, cinco, false) === "gavetas");
  check("aba escondida (contas) cai em Gavetas, mesmo para quem cuida do dinheiro", abaDoCaixa("contas", tres, true) === "gavetas");
  check("sem Contas visível, quem cuida do dinheiro abre em Gavetas", abaDoCaixa(undefined, tres, true) === "gavetas");
  check("aba inválida cai em Gavetas", abaDoCaixa("xyz", cinco, false) === "gavetas");
  check("aba visível vale", abaDoCaixa("movimentos", cinco, true) === "movimentos");
  check("enderecoDoCaixa simples", enderecoDoCaixa("gavetas") === "/emporio/caixa?aba=gavetas", enderecoDoCaixa("gavetas"));
  const e = enderecoDoCaixa("contas", { empresa: "e1", loja: "", de: "2026-12-01", ate: undefined });
  check("enderecoDoCaixa leva os extras não vazios, na ordem", e === "/emporio/caixa?aba=contas&empresa=e1&de=2026-12-01", e);
  const semConta = enderecoDaTelaNova("/emporio/financeiro/caixa", {});
  check("o endereço antigo sem conta abre em Contas", semConta === "/emporio/caixa?aba=contas", semConta);
  const comConta = enderecoDaTelaNova("/emporio/financeiro/caixa", { conta: "c1" });
  check("o endereço antigo com conta leva lugar=conta:c1 (a página manda ao extrato)", comConta.includes("lugar=conta%3Ac1"), comConta);
  const comLoja = enderecoDaTelaNova("/emporio/financeiro/caixa", { loja: "l1", de: "2026-12-01" });
  check("o endereço antigo sem conta preserva loja e período", comLoja === "/emporio/caixa?aba=contas&loja=l1&de=2026-12-01", comLoja);
}

async function comBanco() {
  console.log("\n2. Links de outras telas (banco local)");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant, scoped } = await import("@/lib/prisma");
  const Cat = await import("@/lib/actions/emporio-catalogo");
  const Tu: Dado = await import("@/lib/actions/emporio-turno");
  const MD: Dado = await import("@/lib/actions/emporio-meu-dia");
  const Ini: Dado = await import("@/lib/actions/emporio-inicio");
  const PP: Dado = await import("@/lib/actions/emporio-primeiros-passos");
  const stamp = Date.now();
  const tenantIds: string[] = [];
  try {
    const t = await prisma.tenant.create({
      data: { name: `M215 ${stamp}`, document: `M215${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 86_400_000) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const u = await prisma.user.create({
      data: { tenant_id: t.id, name: "M215", email: `m215-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const owner = { id: u.id, role: "OWNER" as const, email: u.email };
    const db = prismaForTenant(t.id);
    const loja = await Cat.criarEstabelecimentoAction(db, owner, { name: "M215 Loja" });
    if (!loja.ok) throw new Error(`loja: ${j(loja)}`);
    const lojaId: string = loja.data.id;
    // D21 (Q695): esta suíte supõe a entrega aguardando; a chave da loja nasce desligada.
    await prisma.establishment.updateMany({ where: { id: lojaId }, data: { handover_confirmation_required: true } });
    const caixa = await db.cashRegister.findFirst({ where: { establishment_id: lojaId, number: 1 } });
    if (!caixa) throw new Error("sem caixa 1");
    await db.cashMovement.create({
      data: scoped({ establishment_id: lojaId, cash_register_id: caixa.id, direction: "entrada", origin: "implantacao", occurred_at: new Date(), amount: 100 }),
    });
    const turno = await abrirTurnoDeTeste(db, owner, lojaId);
    const sg = await Tu.sangriaAction(db, owner, turno.id, { operation_key: `m215-sangria-${stamp}`, amount: 30 });
    check("a sangria pendente foi criada", sg.ok === true, j(sg));
    await prisma.cashSession.update({ where: { id: turno.id }, data: { opened_at: new Date(Date.now() - 26 * 3_600_000) } });

    const itens: Dado[] = await MD.itensDoEmporioNoDia(db, owner);
    const turnoItem = itens.find((i) => i.chave === `emporio_turno:${turno.id}`);
    const entregaItem = itens.find((i) => i.chave === `emporio_entrega:${lojaId}`);
    check("Meu Dia: caixa aberto desde outro dia leva a Gavetas", turnoItem?.href === enderecoDoCaixa("gavetas", {}, lojaId), j(turnoItem));
    check("Meu Dia: dinheiro aguardando o gerente leva a Gavetas", entregaItem?.href === enderecoDoCaixa("gavetas", {}, lojaId), j(entregaItem));

    const ini: Dado = await Ini.lerInicioAction(db, owner);
    const aviso = ini.ok ? ini.data.avisos.find((a: Dado) => a.chave === "caixa_de_ontem") : undefined;
    check("Início: o aviso 'caixa de ontem' leva a Gavetas", aviso?.href === enderecoDoCaixa("gavetas", {}, lojaId), j(ini.ok ? ini.data.avisos : ini));

    // Linha sem conferir numa conta arquivada: o aviso existe, mas não há posição de conta para apontar o extrato.
    const contaVelha = await db.bankAccount.create({ data: scoped({ company_id: await empresaDeTeste(t.id), name: "M215 Banco velho" }) });
    await db.cashMovement.create({ data: scoped({ bank_account_id: contaVelha.id, direction: "entrada", origin: "implantacao", amount: 20, occurred_at: new Date() }) });
    await db.bankAccount.update({ where: { id: contaVelha.id }, data: { archived_at: new Date() } });
    const ini2: Dado = await Ini.lerInicioAction(db, owner);
    const conferir = ini2.ok ? ini2.data.avisos.find((a: Dado) => a.chave === "conferir_banco") : undefined;
    check("Início sem filtro: 'conferir com o banco' sem conta leva a Contas em todas as lojas", conferir?.href === enderecoDoCaixa("contas", {}, "todas"), j(ini2.ok ? ini2.data.avisos : ini2));
    const ini2L: Dado = await Ini.lerInicioAction(db, owner, { establishment_id: lojaId });
    const conferirL = ini2L.ok ? ini2L.data.avisos.find((a: Dado) => a.chave === "conferir_banco") : undefined;
    check("Início com a loja filtrada: 'conferir com o banco' leva essa loja", conferirL?.href === enderecoDoCaixa("contas", {}, lojaId), j(ini2L.ok ? ini2L.data.avisos : ini2L));

    const pp: Dado = await PP.primeirosPassosAction(db, owner);
    const passos: Dado[] = pp.ok ? JSON.parse(j(pp.data)).establishments?.flatMap((l: Dado) => l.steps) ?? [] : [];
    const href = (k: string) => passos.find((p) => p.key === k)?.href;
    check("Primeiros passos: saldo_caixa leva a Gavetas", href("saldo_caixa") === enderecoDoCaixa("gavetas", {}, lojaId), j(pp.ok ? pp.data : pp));
    check("Primeiros passos: conta_pix leva a Gavetas", href("conta_pix") === enderecoDoCaixa("gavetas", {}, lojaId), j(passos.map((p) => p.key)));
    // Q697: só a SEGUNDA loja tem caixa de ontem e entrega aguardando; o link leva ela, nunca a primeira.
    const t2 = await prisma.tenant.create({
      data: { name: `M215 duas ${stamp}`, document: `M215B${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + 86_400_000) },
    });
    tenantIds.push(t2.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t2.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t2.id, feature_key: "emporio", enabled: true } });
    const u2 = await prisma.user.create({
      data: { tenant_id: t2.id, name: "M215 duas", email: `m215-duas-${stamp}@teste.local`, password_hash: "x", role: "OWNER", ...papelDeFixture("OWNER") },
    });
    const dono2 = { id: u2.id, role: "OWNER" as const, email: u2.email };
    const db2 = prismaForTenant(t2.id);
    const primeira = await Cat.criarEstabelecimentoAction(db2, dono2, { name: "M215 Primeira" });
    const segunda = await Cat.criarEstabelecimentoAction(db2, dono2, { name: "M215 Segunda" });
    if (!primeira.ok || !segunda.ok) throw new Error(`lojas: ${j([primeira, segunda])}`);
    const s2: string = segunda.data.id;
    await prisma.establishment.updateMany({ where: { id: s2 }, data: { handover_confirmation_required: true } });
    const caixa2 = await db2.cashRegister.findFirst({ where: { establishment_id: s2, number: 1 } });
    if (!caixa2) throw new Error("sem caixa 1 na segunda loja");
    await db2.cashMovement.create({
      data: scoped({ establishment_id: s2, cash_register_id: caixa2.id, direction: "entrada", origin: "implantacao", occurred_at: new Date(), amount: 100 }),
    });
    const turno2 = await abrirTurnoDeTeste(db2, dono2, s2);
    const sg2 = await Tu.sangriaAction(db2, dono2, turno2.id, { operation_key: `m215-sangria2-${stamp}`, amount: 30 });
    check("duas lojas: a sangria da segunda aguarda", sg2.ok === true && sg2.data.status === "pending", j(sg2));
    await prisma.cashSession.update({ where: { id: turno2.id }, data: { opened_at: new Date(Date.now() - 26 * 3_600_000) } });
    const daSegunda = enderecoDoCaixa("gavetas", {}, s2);
    const itens2: Dado[] = await MD.itensDoEmporioNoDia(db2, dono2);
    const doTurno2 = itens2.find((i) => i.chave === `emporio_turno:${turno2.id}`);
    const daEntrega2 = itens2.find((i) => i.chave === `emporio_entrega:${s2}`);
    check("duas lojas: o caixa de ontem no Meu Dia leva a segunda", doTurno2?.href === daSegunda, j(doTurno2));
    check("duas lojas: a entrega aguardando no Meu Dia leva a segunda", daEntrega2?.href === daSegunda, j(daEntrega2));
    const ini3: Dado = await Ini.lerInicioAction(db2, dono2);
    const aviso3 = ini3.ok ? ini3.data.avisos.find((a: Dado) => a.chave === "caixa_de_ontem") : undefined;
    check("duas lojas: o aviso do Início, sem filtro, leva a segunda", aviso3?.href === daSegunda, j(ini3.ok ? ini3.data.avisos : ini3));
  } finally {
    for (const tenantId of tenantIds) {
      const modelos = [
        "emporioAuditLog", "cashMovement", "cashTransfer", "cashCount", "emporioSalePayment", "emporioSaleItem", "emporioSale", "cashHandover", "cashSession",
        "cashRegister", "emporioCounter", "emporioSettings", "financialEntry", "userEstablishment", "establishment", "bankAccount", "contact",
        "user", "tenantProfile", "tenantFeature",
      ];
      for (const m of modelos) {
        try {
          await (prisma as Dado)[m]?.deleteMany({ where: { tenant_id: tenantId } });
        } catch {
          // modelo ausente nesta versão do schema: segue
        }
      }
      await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => undefined);
      const sobrou = await prisma.tenant.count({ where: { id: tenantId } });
      check("a limpeza não deixou o tenant para trás", sobrou === 0, String(sobrou));
    }
    await prisma.$disconnect();
  }
}

puras();
comBanco()
  .catch((e) => {
    falhas += 1;
    console.log(`  ❌ a suíte quebrou: ${e instanceof Error ? e.message : String(e)}`);
  })
  .finally(() => {
    console.log(falhas === 0 ? `\n✅ M215 verde (${total} checagens)` : `\n❌ M215: ${falhas} falha(s) em ${total} checagens`);
    process.exit(falhas === 0 ? 0 : 1);
  });
