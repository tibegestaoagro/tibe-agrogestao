/**
 * M190: Módulo 39 (Empório), Documento Mestre, Entrega 7d: o custo médio por empresa (C141 a C145).
 * Roda: `npm run test:m190`
 *
 * Task 1: a parte pura (`custoMedioDaEmpresa`) e a chave `cost_scope` na coluna. A Task 2 acrescenta, abaixo, a
 * parte com banco (que chama `exigirBancoLocal()` só onde tocar o banco).
 */

import "./_env-local";
import { custoMedio, custoMedioDaEmpresa } from "@/lib/emporio/custo-medio";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}
const perto = (a: number | null, b: number, eps = 1e-9) => a !== null && Math.abs(a - b) < eps;

console.log("🔒 M190: Módulo 39 (Empório), Entrega 7d: o custo médio por empresa\n");

const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const em = (min: number) => new Date(T0 + min * 60_000);
type Mov = Parameters<typeof custoMedioDaEmpresa>[0][number];
type Transf = Parameters<typeof custoMedioDaEmpresa>[1];
let n = 0;
function mov(loja: string | null, tipo: string, quantity: number, min: number, extra: Partial<Mov> = {}): Mov {
  n += 1;
  return {
    movement_type: tipo,
    quantity,
    unit_cost: null,
    occurred_at: em(min),
    created_at: em(min + n / 1000),
    establishment_id: loja,
    transfer_id: null,
    ...extra,
  };
}
const SEM: Transf = new Map();

async function puras() {
  console.log("Propriedade: uma loja só, sem transferência, é igual a custoMedio");
  const seqs: Mov[][] = [
    [mov("A", "compra", 10, 1, { unit_cost: 10 }), mov("A", "venda", 4, 2), mov("A", "compra", 6, 3, { unit_cost: 20 })],
    [mov("A", "compra", 5, 1, { unit_cost: 8 }), mov("A", "perda", 2, 2), mov("A", "venda", 3, 3), mov("A", "compra", 4, 4)],
    [
      mov("A", "compra", 10, 1, { unit_cost: 10 }),
      mov("A", "ajuste", 0, 2, { previous_balance: 10, corrected_balance: 7 }),
      mov("A", "venda", 7, 3),
      mov("A", "compra", 2, 4, { unit_cost: 30 }),
    ],
  ];
  seqs.forEach((s, i) => {
    const a = custoMedio(s.map((m) => ({ ...m })));
    const b = custoMedioDaEmpresa(s.map((m) => ({ ...m })), SEM);
    check(`sequência ${i + 1}`, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} x ${JSON.stringify(b)}`);
  });

  console.log("\nA03: duas lojas, compras a 10 e 20, custo 15");
  {
    const r = custoMedioDaEmpresa([mov("MOC", "compra", 10, 1, { unit_cost: 10 }), mov("BLOCO", "compra", 10, 2, { unit_cost: 20 })], SEM);
    check("custo 15 e saldo 20", perto(r.custo_medio, 15) && r.saldo === 20, JSON.stringify(r));
  }

  console.log("\nFoco 2: trânsito conta na empresa");
  {
    const t: Transf = new Map([["T1", { interna: true, final: false, received_at: null }]]);
    const r = custoMedioDaEmpresa(
      [
        mov("MOC", "compra", 10, 1, { unit_cost: 10 }),
        mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T1", unit_cost: 10 }),
        mov("BLOCO", "compra", 5, 3, { unit_cost: 40 }),
      ],
      t,
    );
    check("custo 20, não 25", perto(r.custo_medio, 20), String(r.custo_medio));
    check("saldo 15 (5 em trânsito contam)", r.saldo === 15, String(r.saldo));
  }

  console.log("\nFoco 3: perda no caminho (enviados 5, recebidos 3)");
  {
    const movs = [
      mov("MOC", "compra", 10, 1, { unit_cost: 10 }),
      mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T1", unit_cost: 10 }),
      mov("BLOCO", "transferencia_entrada", 3, 10, { transfer_id: "T1", unit_cost: 10 }),
    ];
    const emTransito: Transf = new Map([["T1", { interna: true, final: false, received_at: null }]]);
    const final: Transf = new Map([["T1", { interna: true, final: true, received_at: em(10) }]]);
    const antes = custoMedioDaEmpresa(movs, emTransito);
    const depois = custoMedioDaEmpresa(movs, final);
    check("antes do recebimento: saldo 10", antes.saldo === 10, String(antes.saldo));
    check("recebida: saldo 8 (cai 2 no received_at)", depois.saldo === 8, String(depois.saldo));
    check("o custo não muda", perto(depois.custo_medio, 10), String(depois.custo_medio));
    const noEnvio = custoMedioDaEmpresa(
      [...movs, mov("MOC", "venda", 1, 5)],
      new Map([["T1", { interna: true, final: true, received_at: em(10) }]]),
    );
    check("venda no meio do trânsito e perda no recebimento: saldo final 7", noEnvio.saldo === 7, String(noEnvio.saldo));
  }

  console.log("\nFoco 3 (instante): a perda cai no received_at, não no envio");
  {
    const t: Transf = new Map([["T3", { interna: true, final: true, received_at: em(10) }]]);
    const r = custoMedioDaEmpresa(
      [
        mov("MOC", "compra", 10, 0, { unit_cost: 10 }),
        mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T3", unit_cost: 10 }),
        mov("BLOCO", "compra", 5, 5, { unit_cost: 40 }),
        mov("BLOCO", "transferencia_entrada", 3, 10, { transfer_id: "T3", unit_cost: 10 }),
      ],
      t,
    );
    // compra de 5 a 40 sobre saldo 10 (o trânsito conta): 20; a perda de 2 só sai depois: saldo 13.
    // Com a perda no envio, a compra pesaria sobre saldo 8 e o custo seria 280/13 (cerca de 21,54).
    check("custo 20 e saldo 13", perto(r.custo_medio, 20) && r.saldo === 13, JSON.stringify(r));
  }

  console.log("\nTransferência com outra empresa");
  {
    const t: Transf = new Map([["T9", { interna: false, final: true, received_at: em(10) }]]);
    const r = custoMedioDaEmpresa(
      [
        mov("X", "compra", 10, 1, { unit_cost: 10 }),
        mov("X", "transferencia_saida", 4, 2, { transfer_id: "T9", unit_cost: 10 }),
        mov("X", "transferencia_entrada", 4, 10, { transfer_id: "T9", unit_cost: 30 }),
      ],
      t,
    );
    // saída reduz 4 (saldo 6), entrada soma 4 a 30: (6*10 + 4*30) / 10 = 18
    check("entrada pelo unit_cost mexe no custo e a saída reduz o saldo", perto(r.custo_medio, 18) && r.saldo === 10, JSON.stringify(r));
  }

  console.log("\nEstorno nao_enviada de transferência interna");
  {
    const t: Transf = new Map([["T2", { interna: true, final: true, received_at: em(10) }]]);
    const movs = [
      mov("MOC", "compra", 10, 1, { unit_cost: 10 }),
      mov("MOC", "transferencia_saida", 5, 2, { transfer_id: "T2", unit_cost: 10 }),
      mov("BLOCO", "transferencia_entrada", 3, 10, { transfer_id: "T2", unit_cost: 10 }),
      mov("MOC", "transferencia_entrada", 2, 10, { transfer_id: "T2", unit_cost: 10 }),
    ];
    const r = custoMedioDaEmpresa(movs, t);
    check("não mexe em nada: saldo 10, custo 10, sem perdido", r.saldo === 10 && perto(r.custo_medio, 10), JSON.stringify(r));
  }

  console.log("\nultima_compra_custo");
  {
    const r = custoMedioDaEmpresa(
      [mov("A", "compra", 1, 1, { unit_cost: 10 }), mov("B", "compra", 1, 5, { unit_cost: 25 }), mov("A", "compra", 1, 3, { unit_cost: 12 })],
      SEM,
    );
    check("a compra mais recente de qualquer loja", r.ultima_compra_custo === 25, String(r.ultima_compra_custo));
  }

  console.log("\nCancelada não conta");
  {
    const r = custoMedioDaEmpresa(
      [mov("A", "compra", 10, 1, { unit_cost: 10 }), mov("B", "compra", 10, 2, { unit_cost: 50, canceled_at: em(3) })],
      SEM,
    );
    check("custo 10, saldo 10", perto(r.custo_medio, 10) && r.saldo === 10, JSON.stringify(r));
  }
}

async function chave() {
  // A coluna e a CHECK existem no banco local (a migração foi aplicada).
  const { exigirBancoLocal } = await import("./_banco-local");
  exigirBancoLocal();
  const { prisma } = await import("@/lib/prisma");
  console.log("\nA chave cost_scope (C141)");
  const col = await prisma.$queryRawUnsafe<{ column_default: string; is_nullable: string }[]>(
    `SELECT column_default, is_nullable FROM information_schema.columns WHERE table_name = 'EmporioSettings' AND column_name = 'cost_scope'`,
  );
  check("coluna existe, NOT NULL, padrão 'loja'", col.length === 1 && col[0].is_nullable === "NO" && /'loja'/.test(col[0].column_default), JSON.stringify(col));
  const chk = await prisma.$queryRawUnsafe<{ conname: string }[]>(
    `SELECT conname FROM pg_constraint WHERE conname = 'EmporioSettings_cost_scope'`,
  );
  check("CHECK EmporioSettings_cost_scope existe", chk.length === 1);
  await prisma.$disconnect();
}

async function main() {
  await puras();
  await chave();
  console.log(falhas === 0 ? "\n✅ M190 (Task 1): tudo verde" : `\n❌ M190: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
