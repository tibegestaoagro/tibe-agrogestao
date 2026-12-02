import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M152: Módulo 39 (Empório), Documento Mestre, Entrega 4a, Tarefa 3: o extrato de vários lugares e o CSV (C30, C31).
 * Roda: `npm run test:m152`
 *
 * O que está sob prova passa pela ROTA `finance/statement` (Request construído com token); as fixtures usam
 * action e prisma. O extrato antigo (um lugar) é lido pela action, para a comparação número por número.
 *
 * Mundo: conta 1 (saldo 1000), conta 2 (500) e a gerência da loja 1 (300) antes do período; conta 3 fica fora do extrato.
 * No período: despesa de 100 paga pela conta 1 (fornecedor), fiado de 40 recebido na conta 2 (cliente), transferência
 * de 200 da conta 1 para a gerência (interna) e transferência de 50 da conta 2 para a conta 3 (fora do extrato).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧾 M152: Módulo 39 (Empório), Entrega 4a: o extrato de vários lugares\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado; texto: string; headers: Headers };
const j = (x: unknown) => JSON.stringify(x);
const hojeStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const hojeDia = new Date(`${hojeStr}T00:00:00.000Z`);
const diaTxt = (n: number) => new Date(hojeDia.getTime() - n * DIA).toISOString().slice(0, 10);
/** 12h de São Paulo do dia `hoje - n`. */
const aoMeioDia = (n: number) => new Date(hojeDia.getTime() - n * DIA + 15 * 3_600_000);

async function chamar(tok: string, rota: () => Promise<Dado>, url: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, { method: "GET" });
  const res = await withBearer(tok, (): Promise<Response> => m.GET(req));
  const texto = await res.text();
  let corpo: Dado = {};
  try {
    corpo = JSON.parse(texto);
  } catch {
    corpo = {};
  }
  return { status: res.status, corpo, texto, headers: res.headers };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const Rc = await import("@/lib/actions/emporio-receber");
  const { criarContaAvulsaAction } = await import("@/lib/actions/emporio-despesas");
  const { lerExtratoAction, lerExtratoConsolidadoAction } = await import("@/lib/actions/emporio-financeiro");
  const { centroDeDespesaDeTeste } = await import("./_emporio-centro");
  const { empresaDeTeste } = await import("./_emporio-empresa-de-teste");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = { statement: () => import("@/app/api/v1/emporio/finance/statement/route") };

  try {
    // ------------------------------------------------------------------ mundo
    const t = await prisma.tenant.create({
      data: { name: `M152 A ${stamp}`, document: `M152A${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const empresa1Id = await empresaDeTeste(t.id);
    const empresa2 = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa 2 M152" } });
    const loja1 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Um M152", company_id: empresa1Id } });
    const loja2 = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja Dois M152", company_id: empresa2.id } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M152 own", email: `m152-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const ator = { id: ownerRow.id as string, role: "OWNER" as const };
    const tok = String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: ownerRow.email, password: SENHA }),
    }))).json()) as Dado)?.data?.access_token ?? "");
    await P.emporioSettings.upsert({
      where: { tenant_id: t.id },
      create: { tenant_id: t.id, fiado_due_days: 30, fiado_block_after_days: 365, fiado_default_limit: null, fiado_collection_message: null, payment_approval_limit: null },
      update: {},
    });

    const mkConta = (n: number, company: string) =>
      prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M152 Conta ${n} ${stamp}`, company_id: company } });
    const conta1 = await mkConta(1, empresa1Id);
    const conta2 = await mkConta(2, empresa1Id);
    const conta3 = await mkConta(3, empresa1Id);
    const conta4 = await mkConta(4, empresa1Id);
    const contaOutra = await mkConta(5, empresa2.id);

    const mov = (extra: Dado) => P.cashMovement.create({ data: { tenant_id: t.id, ...extra } });
    await mov({ bank_account_id: conta1.id, direction: "entrada", amount: 1000, origin: "implantacao", occurred_at: aoMeioDia(20) });
    await mov({ bank_account_id: conta2.id, direction: "entrada", amount: 500, origin: "implantacao", occurred_at: aoMeioDia(20) });
    await mov({ manager_establishment_id: loja1.id, direction: "entrada", amount: 300, origin: "implantacao", occurred_at: aoMeioDia(20) });
    await mov({ bank_account_id: contaOutra.id, direction: "entrada", amount: 9000, origin: "implantacao", occurred_at: aoMeioDia(20) });

    const centro = await centroDeDespesaDeTeste(db);
    const receita = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "receitas_a_classificar"))) as string;

    // A despesa de 100 com fornecedor, paga pela conta 1.
    const forn = await P.emporioSupplier.create({ data: { tenant_id: t.id, kind: "externo", name: `Fornecedor M152 ${stamp}` } });
    const desp = await criarContaAvulsaAction(db, ator, {
      cost_center_id: centro, establishment_id: loja1.id, description: "M152 despesa", amount: 100, due_date: hojeDia, status: "pending",
      emporio_supplier_id: forn.id,
    } as Dado);
    if (!desp.ok) throw new Error(`despesa: ${j(desp)}`);
    const pagDesp = await P.financialPayment.create({ data: { tenant_id: t.id, entry_id: desp.data.entry.entry_id, amount: 100, paid_at: aoMeioDia(4) } });
    await mov({ bank_account_id: conta1.id, direction: "saida", amount: 100, origin: "pagamento_despesa", occurred_at: aoMeioDia(4), financial_payment_id: pagDesp.id });

    // O fiado de 40, recebido na conta 2.
    const cli = await P.emporioCustomer.create({ data: { tenant_id: t.id, name: `Cliente M152 ${stamp}` } });
    const rt = await Rc.criarContaAReceberAction(db, ator, {
      establishment_id: loja1.id, cost_center_id: receita, description: "Contrato M152", amount: 40,
      issued_on: new Date(hojeDia.getTime() - 20 * DIA), customer_id: cli.id,
      parcelas: [{ amount: 40, due_date: new Date(hojeDia.getTime() - 5 * DIA) }],
    } as Dado);
    if (!rt.ok) throw new Error(`fiado: ${j(rt)}`);
    const entradaFiado = await P.financialEntry.findFirst({ where: { emporio_customer_id: cli.id } });
    const pagFiado = await P.financialPayment.create({ data: { tenant_id: t.id, entry_id: entradaFiado.id, amount: 40, paid_at: aoMeioDia(3) } });
    await mov({ bank_account_id: conta2.id, direction: "entrada", amount: 40, origin: "recebimento_fiado", occurred_at: aoMeioDia(3), financial_payment_id: pagFiado.id });

    // A transferência de 200 da conta 1 para a gerência da loja 1 (as duas pontas no extrato).
    const transferencia = async (de: Dado, para: Dado, valor: number, quando: Date, chave: string) => {
      const tr = await P.cashTransfer.create({
        data: {
          tenant_id: t.id, operation_key: `m152-${chave}-${stamp}`, amount: valor,
          from_bank_account_id: de.bank_account_id ?? null, from_manager_establishment_id: de.manager_establishment_id ?? null,
          to_bank_account_id: para.bank_account_id ?? null, to_manager_establishment_id: para.manager_establishment_id ?? null,
        },
      });
      await mov({ ...de, direction: "saida", amount: valor, origin: "transferencia", occurred_at: quando, cash_transfer_id: tr.id });
      await mov({ ...para, direction: "entrada", amount: valor, origin: "transferencia", occurred_at: quando, cash_transfer_id: tr.id });
      return tr;
    };
    await transferencia({ bank_account_id: conta1.id }, { manager_establishment_id: loja1.id }, 200, aoMeioDia(2), "interna");
    await transferencia({ bank_account_id: conta2.id }, { bank_account_id: conta3.id }, 50, aoMeioDia(1), "fora");

    // A conta 4: só uma saída, para o saldo corrido negativo.
    await mov({ bank_account_id: conta4.id, direction: "saida", amount: 30, origin: "pagamento_despesa", occurred_at: aoMeioDia(2) });

    const de = diaTxt(5);
    const ate = diaTxt(1);
    const lugares = `conta:${conta1.id},conta:${conta2.id},gerencia:${loja1.id}`;
    const url = (extra: string) => `emporio/finance/statement?de=${de}&ate=${ate}${extra}`;
    const lin = (r: Resp) => (r.corpo?.data?.lines ?? []) as Dado[];
    const num = (r: Resp, caminho: string) => caminho.split(".").reduce((o: Dado, k) => o?.[k], r.corpo?.data);

    // ------------------------------------------------------------------ seção 1
    console.log("1. dois lugares somam o saldo inicial e o final");
    const r3 = await chamar(tok, R.statement, url(`&places=${lugares}`));
    check("dois_lugares_somam_saldo_inicial_e_final: 200", r3.status === 200, `${r3.status} ${r3.texto.slice(0, 300)}`);
    check("saldo inicial é a soma dos três lugares (1000+500+300)", num(r3, "opening_balance") === 1800, String(num(r3, "opening_balance")));
    check("saldo final: 1800 + 40 - 150 = 1690, e é a soma dos saldos de cada lugar", num(r3, "closing_balance") === 1690, String(num(r3, "closing_balance")));
    check("5 linhas: despesa, fiado, as duas pontas da interna e a ponta da conta 2 da transferência para fora", lin(r3).length === 5, String(lin(r3).length));
    const datas = lin(r3).map((l) => l.occurred_on);
    check("as linhas vêm em ordem de data", j(datas) === j([...datas].sort()), j(datas));
    check("cada linha leva o lugar", lin(r3).length > 0 && lin(r3).every((l) => l.place?.kind && l.place?.id && l.place?.name));

    // ------------------------------------------------------------------ seção 2
    console.log("\n2. transferência entre lugares do extrato fica fora dos totais");
    const internas = lin(r3).filter((l) => l.internal === true);
    check("transferencia_entre_lugares_do_extrato_fica_fora_dos_totais: aparece nas duas pontas, marcada interna", internas.length === 2 &&
      internas.some((l) => l.direction === "saida" && l.place.id === conta1.id) && internas.some((l) => l.direction === "entrada" && l.place.id === loja1.id), j(internas.map((l) => [l.direction, l.place.name])));
    check("entradas externas 40 (a interna não entra)", num(r3, "totals.inflow_external") === 40, j(num(r3, "totals")));
    check("saídas externas 150: a despesa (100) e a transferência para fora do extrato (50)", num(r3, "totals.outflow_external") === 150, j(num(r3, "totals")));
    check("internas 200, contada uma vez", num(r3, "totals.internal") === 200, j(num(r3, "totals")));
    check("saldo inicial + entradas externas - saídas externas = saldo final", num(r3, "opening_balance") + num(r3, "totals.inflow_external") - num(r3, "totals.outflow_external") === num(r3, "closing_balance"));
    check("as linhas que não são interna vêm com internal false", lin(r3).filter((l) => !l.internal).length === 3 &&lin(r3).filter((l) => !l.internal).every((l) => l.internal === false));

    console.log("\n3. transferência para lugar fora do extrato conta como saída");
    const fora = lin(r3).filter((l) => l.origin === "transferencia" && l.place.id === conta2.id);
    check("transferencia_para_lugar_fora_do_extrato_conta_como_saida: a ponta da conta 2 é saída de 50, externa", fora.length === 1 && fora[0].direction === "saida" && fora[0].amount === 50 && fora[0].internal === false, j(fora));
    const soConta1e3 = await chamar(tok, R.statement, url(`&places=conta:${conta2.id},conta:${conta3.id}`));
    check("com os dois lugares da transferência no extrato, ela vira interna e some dos totais externos", num(soConta1e3, "totals.internal") === 50 && num(soConta1e3, "totals.outflow_external") === 0 && num(soConta1e3, "totals.inflow_external") === 40, j(num(soConta1e3, "totals")));

    // ------------------------------------------------------------------ seção 4
    console.log("\n4. a contraparte: fornecedor da baixa e cliente do fiado");
    const dDesp = lin(r3).find((l) => l.origin === "pagamento_despesa");
    check("linha_de_conta_paga_mostra_o_fornecedor", dDesp?.counterparty?.kind === "fornecedor" && dDesp.counterparty.id === forn.id && dDesp.counterparty.name === forn.name, j(dDesp?.counterparty));
    const dFiado = lin(r3).find((l) => l.origin === "recebimento_fiado");
    check("linha_de_fiado_mostra_o_cliente", dFiado?.counterparty?.kind === "cliente" && dFiado.counterparty.id === cli.id && dFiado.counterparty.name === cli.name, j(dFiado?.counterparty));
    check("a linha sem contraparte vem com counterparty null", lin(r3).filter((l) => l.origin === "transferencia").length === 3 && lin(r3).filter((l) => l.origin === "transferencia").every((l) => l.counterparty === null));

    // ------------------------------------------------------------------ seção 5
    console.log("\n5. saldo corrido");
    const corridos = lin(r3).map((l) => l.running_balance);
    check("o saldo corrido da última linha é o saldo final", corridos[corridos.length - 1] === 1690, j(corridos));
    check("nenhuma linha do extrato de três lugares fica negativa (o par da interna não cria um falso negativo)", lin(r3).length > 0 && lin(r3).every((l) => l.negative_balance === false), j(corridos));
    const neg = await chamar(tok, R.statement, url(`&places=conta:${conta4.id}`));
    check("saldo_corrido_negativo_marcado: a saída de 30 sobre saldo 0 fica em -30 e marcada", lin(neg).length === 1 && lin(neg)[0].running_balance === -30 && lin(neg)[0].negative_balance === true, j(lin(neg)));

    // ------------------------------------------------------------------ seção 6
    console.log("\n6. limites e recusas");
    const onze = Array.from({ length: 11 }, (_, n) => `conta:c${n}`).join(",");
    const r11 = await chamar(tok, R.statement, url(`&places=${onze}`));
    check("mais_de_10_lugares_recusa_field_places: 422 com field places", r11.status === 422 && r11.corpo?.error?.field === "places", `${r11.status} ${r11.texto.slice(0, 200)}`);
    const repetido = await chamar(tok, R.statement, url(`&places=conta:${conta1.id},conta:${conta1.id}`));
    check("lugar repetido: 422 field places", repetido.status === 422 && repetido.corpo?.error?.field === "places", `${repetido.status} ${repetido.texto.slice(0, 200)}`);
    const dez = Array.from({ length: 10 }, () => 0).map((_, n) => (n === 0 ? `conta:${conta1.id}` : `conta:${conta2.id}x${n}`)).join(",");
    const r10 = await chamar(tok, R.statement, url(`&places=${dez}`));
    check("10 lugares passam da contagem (o primeiro inexistente do resto dá 404, não 422 de contagem)", r10.status === 404, `${r10.status} ${r10.texto.slice(0, 200)}`);
    const mal = await chamar(tok, R.statement, url(`&places=banana`));
    check("lugar mal escrito: 422 field places", mal.status === 422 && mal.corpo?.error?.field === "places", `${mal.status} ${mal.texto.slice(0, 200)}`);
    const comEmpresa = await chamar(tok, R.statement, url(`&places=conta:${conta1.id},conta:${contaOutra.id}&company_id=${empresa1Id}`));
    check("company_id: lugar de outra empresa é 404", comEmpresa.status === 404, `${comEmpresa.status} ${comEmpresa.texto.slice(0, 200)}`);
    const comEmpresaOk = await chamar(tok, R.statement, url(`&places=conta:${conta1.id},conta:${conta2.id}&company_id=${empresa1Id}`));
    check("company_id: lugares da empresa passam", comEmpresaOk.status === 200, `${comEmpresaOk.status} ${comEmpresaOk.texto.slice(0, 200)}`);

    // ------------------------------------------------------------------ seção 7
    console.log("\n7. um lugar só dá os mesmos números do extrato antigo");
    const antigo = await lerExtratoAction(db, ator, { lugar: { kind: "conta", id: conta1.id }, de: new Date(`${de}T00:00:00Z`), ate: new Date(`${ate}T00:00:00Z`) });
    const novo = await lerExtratoConsolidadoAction(db, ator, { lugares: [{ kind: "conta", id: conta1.id }], de: new Date(`${de}T00:00:00Z`), ate: new Date(`${ate}T00:00:00Z`) });
    if (!antigo.ok || !novo.ok) throw new Error(`extratos: ${j(antigo)} ${j(novo)}`);
    check("um_lugar_so_igual_ao_extrato_antigo: saldo inicial e final", novo.data.opening_balance === antigo.data.opening_balance && novo.data.closing_balance === antigo.data.closing_balance,
      `${novo.data.opening_balance}/${novo.data.closing_balance} x ${antigo.data.opening_balance}/${antigo.data.closing_balance}`);
    check("um_lugar_so_igual_ao_extrato_antigo: as mesmas linhas, na mesma ordem, com o mesmo valor", j(novo.data.lines.map((l: Dado) => [l.id, l.direction, l.amount])) === j(antigo.data.lines.map((l: Dado) => [l.id, l.direction, l.amount])));
    check("o extrato de um lugar sem `places` segue com o formato antigo (opening_balance, lines, place)", (await chamar(tok, R.statement, url(`&kind=conta&id=${conta1.id}`))).corpo?.data?.place?.id === conta1.id);

    // ------------------------------------------------------------------ seção 8
    console.log("\n8. o CSV");
    const csv = await chamar(tok, R.statement, url(`&places=${lugares}&format=csv`));
    check("csv: 200 com Content-Type text/csv", csv.status === 200 && (csv.headers.get("content-type") ?? "").startsWith("text/csv"), `${csv.status} ${csv.headers.get("content-type")}`);
    const linhasCsv = csv.texto.replace(/^﻿/, "").split("\r\n").filter((x) => x !== "");
    check("csv_tem_as_colunas_e_os_totais: o cabeçalho", linhasCsv[0] === "Data;Lugar;Descrição;Contraparte;Entrada;Saída;Saldo corrido;Interna", linhasCsv[0]);
    check("uma linha por linha do extrato (5), mais cinco de totais e saldos no fim", linhasCsv.length === 1 + 5 + 5, String(linhasCsv.length));
    check("dinheiro no formato brasileiro (vírgula decimal)", linhasCsv.some((x) => x.includes(";100,00;")) && linhasCsv.some((x) => x.includes(";40,00;")));
    check("a contraparte aparece no CSV", csv.texto.includes(forn.name) && csv.texto.includes(cli.name));
    check("a transferência interna vem marcada Sim nas duas pontas", linhasCsv.filter((x) => x.endsWith(";Sim")).length === 2, linhasCsv.join(" | "));
    const rotulo = (r: string) => linhasCsv.find((x) => x.split(";")[2] === r) ?? "";
    check("saldo inicial e saldo final no fim", rotulo("Saldo inicial").includes("1800,00") && rotulo("Saldo final").includes("1690,00"), linhasCsv.slice(-6).join(" | "));
    check("totais: entradas externas, saídas externas e internas", rotulo("Entradas externas").includes("40,00") && rotulo("Saídas externas").includes("150,00") && rotulo("Internas").includes("200,00"), linhasCsv.slice(-6).join(" | "));
    const csvUm = await chamar(tok, R.statement, url(`&kind=conta&id=${conta1.id}&format=csv`));
    check("format=csv com um lugar pelo formato antigo também baixa o CSV", csvUm.status === 200 && (csvUm.headers.get("content-type") ?? "").startsWith("text/csv"), `${csvUm.status}`);
    void loja2;
  } finally {
    const { prisma } = await import("@/lib/prisma");
    for (const id of tenantIds) {
      try {
        await prisma.tenant.delete({ where: { id } });
      } catch {
        // tabela com Restrict: a limpeza fica por conta do banco de dev
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M152 completo" : `\n❌ M152: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
