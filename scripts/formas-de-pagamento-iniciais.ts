/**
 * Converte as taxas de cartão de hoje (`CardFeeRate`) em formas de pagamento
 * (`EmporioPaymentMethod`), Onda 5a, C191.
 *
 * Padrão é ENSAIO: só lê e imprime o que seria criado. `--gravar` escreve, numa
 * transação por conta. Rodar duas vezes não cria nada novo (`seed_key`). Depois de
 * gravar, chama `garantirFormasIniciais` (Cielo, Mercado Pago e Mercado Livre
 * desligadas; a "Stone" só nasce onde não há taxa da Stone).
 *
 * Nenhuma venda antiga muda: a conversão só cria formas, não toca em `CardFeeRate`.
 *
 * Uso:
 *   npx tsx scripts/formas-de-pagamento-iniciais.ts                 ensaio, todas as contas com taxa
 *   ... --conta=<tenant_id>                                          limita a uma conta (repetível)
 *   ... --parcelado-desligado=<tenant_id>                            a forma de crédito dessa conta nasce com o parcelado
 *                                                                    desligado e as taxas 2x a 12x copiadas (repetível)
 *   ... --gravar                                                     escreve
 *   Em produção a URL vai inline e é preciso `--producao`.
 */
import "./_env-local";
import { scoped, type TenantPrismaClient } from "@/lib/prisma";
import { decToNum } from "@/lib/serialize";
import { hojeEmBrasilia, resolverTaxa, type Bandeira, type LinhaDeTaxa } from "@/lib/emporio/cartao";
import { garantirFormasIniciais } from "@/lib/actions/emporio-formas-pagamento";

type Familia = "debito" | "credito";
type Tabela = { installments: number; fee_pct: number; fee_fixed: number }[];

export type OpcoesDaConversao = { gravar: boolean; contas?: string[]; parceladoDesligado: string[] };

export type FormaDaConversao = {
  /** `criar`: nasce (ou nasceria, no ensaio); `ja_existe`: o `seed_key` já está na conta. */
  acao: "criar" | "ja_existe";
  name: string;
  kind: "debito" | "credito";
  adquirente: string;
  lojas: string[];
  conta: string;
  days: number;
  installments_enabled: boolean;
  tabela: Tabela;
  seed_key: string;
};

export type RelatorioDaConversao = {
  gravou: boolean;
  contas: {
    tenant_id: string;
    nome: string;
    formas: FormaDaConversao[];
    avisos: string[];
    /** Nomes das formas iniciais que `garantirFormasIniciais` criou (só com `gravar`). */
    iniciais: string[];
  }[];
};

const dia = (d: Date) => d.toISOString().slice(0, 10);

/** Os sete números de parcelas que a forma de crédito guarda: 1x e 2x a 12x. */
const PARCELAS_DO_CREDITO = Array.from({ length: 12 }, (_, i) => i + 1);

type Planejada = Omit<FormaDaConversao, "acao" | "name"> & { acquirer_id: string; bank_account_id: string; loja_ids: string[]; familia: Familia };

async function planejar(db: TenantPrismaClient, opcoes: OpcoesDaConversao, tenantId: string, avisos: string[]) {
  const hoje = dia(hojeEmBrasilia());
  const rows = await db.cardFeeRate.findMany({ include: { acquirer: { select: { name: true, archived_at: true } } } });
  const lojas = new Map((await db.establishment.findMany({ select: { id: true, name: true } })).map((l) => [l.id, l.name]));
  const contas = new Map((await db.bankAccount.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]));

  const nomes = new Map<string, string>();
  const linhasDaLoja = new Map<string, LinhaDeTaxa[]>();
  for (const r of rows) {
    if (r.acquirer.archived_at) continue;
    const l: LinhaDeTaxa = {
      id: r.id,
      acquirer_id: r.acquirer_id,
      brand: r.brand as LinhaDeTaxa["brand"],
      kind: r.kind as LinhaDeTaxa["kind"],
      installments_from: r.installments_from,
      installments_to: r.installments_to,
      fee_pct: decToNum(r.fee_pct) ?? 0,
      fee_fixed: decToNum(r.fee_fixed) ?? 0,
      days: r.days,
      bank_account_id: r.bank_account_id,
      valid_from: dia(r.valid_from),
      valid_to: r.valid_to ? dia(r.valid_to) : null,
    };
    // Só as vigentes hoje: encerrada e futura não viram forma.
    if (l.valid_from > hoje || (l.valid_to !== null && l.valid_to < hoje)) continue;
    nomes.set(r.acquirer_id, r.acquirer.name);
    (linhasDaLoja.get(r.establishment_id) ?? linhasDaLoja.set(r.establishment_id, []).get(r.establishment_id)!).push(l);
  }

  const grupos = new Map<string, Planejada>();
  for (const [lojaId, doLoja] of [...linhasDaLoja.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const lojaNome = lojas.get(lojaId) ?? lojaId;
    for (const acquirerId of [...new Set(doLoja.map((l) => l.acquirer_id))].sort()) {
      const adquirente = nomes.get(acquirerId) ?? acquirerId;
      for (const familia of ["debito", "credito"] as Familia[]) {
        const pontos = familia === "debito" ? [1] : PARCELAS_DO_CREDITO;
        const escolhidas: { n: number; linha: LinhaDeTaxa }[] = [];
        for (const nParc of pontos) {
          const kind: LinhaDeTaxa["kind"] = familia === "debito" ? "debito" : nParc === 1 ? "credito_vista" : "credito_parcelado";
          let linha = resolverTaxa(doLoja, { acquirer_id: acquirerId, brand: "visa_master" as Bandeira, kind, installments: nParc, dia: hoje });
          if (!linha) {
            const cobre = doLoja.filter((l) => l.acquirer_id === acquirerId && l.kind === kind && nParc >= l.installments_from && nParc <= l.installments_to);
            if (cobre.length > 0) {
              linha = cobre.reduce((a, b) => (b.fee_pct > a.fee_pct ? b : a));
              avisos.push(
                `${adquirente} (${lojaNome}), ${familia === "debito" ? "débito" : `crédito ${nParc}x`}: sem linha Visa/Master nem "qualquer bandeira"; usei a de maior taxa (${linha.brand}, ${linha.fee_pct}%).`,
              );
            }
          }
          if (linha) escolhidas.push({ n: nParc, linha });
        }
        if (escolhidas.length === 0) continue;
        const primeira = escolhidas[0].linha;
        const rotuloFamilia = familia === "debito" ? "débito" : "crédito";
        const prazoDiferente = escolhidas.filter((e) => e.linha.days !== primeira.days);
        if (prazoDiferente.length > 0) {
          avisos.push(
            `${adquirente} (${lojaNome}), ${rotuloFamilia}: prazo diferente em ${prazoDiferente.map((e) => `${e.n}x (${e.linha.days} dias)`).join(", ")}; usei ${primeira.days} dias, o da primeira linha.`,
          );
        }
        const contaDiferente = escolhidas.filter((e) => e.linha.bank_account_id !== primeira.bank_account_id);
        if (contaDiferente.length > 0) {
          avisos.push(`${adquirente} (${lojaNome}), ${rotuloFamilia}: conta diferente em ${contaDiferente.map((e) => `${e.n}x`).join(", ")}; usei a da primeira linha.`);
        }
        const tabela: Tabela = escolhidas.map((e) => ({ installments: e.n, fee_pct: e.linha.fee_pct, fee_fixed: e.linha.fee_fixed }));
        if (familia === "credito" && !escolhidas.some((e) => e.n === 1)) {
          avisos.push(`${adquirente} (${lojaNome}), crédito: sem taxa à vista (1x); a forma nasce sem a linha de 1x.`);
        }
        const parcelado = familia === "credito" && tabela.some((t) => t.installments >= 2) && !opcoes.parceladoDesligado.includes(tenantId);
        const chave = [acquirerId, familia, primeira.bank_account_id, primeira.days, parcelado, JSON.stringify(tabela)].join("|");
        const g = grupos.get(chave);
        if (g) {
          g.loja_ids.push(lojaId);
          g.lojas.push(lojaNome);
        } else {
          grupos.set(chave, {
            familia,
            kind: familia,
            adquirente,
            acquirer_id: acquirerId,
            bank_account_id: primeira.bank_account_id,
            conta: contas.get(primeira.bank_account_id) ?? primeira.bank_account_id,
            days: primeira.days,
            installments_enabled: parcelado,
            tabela,
            loja_ids: [lojaId],
            lojas: [lojaNome],
            seed_key: "",
          });
        }
      }
    }
  }
  const planejadas = [...grupos.values()];
  for (const g of planejadas) {
    g.loja_ids.sort();
    g.lojas.sort((a, b) => a.localeCompare(b, "pt-BR"));
    g.seed_key = `conversao:${g.acquirer_id}:${g.familia}:${g.loja_ids.join(",")}`;
  }
  return planejadas;
}

/**
 * Planeja (e, com `gravar`, cria) as formas de cada conta. Usa o client escopado de
 * cada conta (`prismaForTenant`), então roda no banco que a `DATABASE_URL` aponta.
 */
export async function converterTaxasEmFormas(opcoes: OpcoesDaConversao): Promise<RelatorioDaConversao> {
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const ids =
    opcoes.contas && opcoes.contas.length > 0
      ? opcoes.contas
      : (await prisma.cardFeeRate.groupBy({ by: ["tenant_id"] })).map((g) => g.tenant_id);
  const relatorio: RelatorioDaConversao = { gravou: opcoes.gravar, contas: [] };

  for (const tenantId of [...new Set(ids)].sort()) {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    if (!tenant) throw new Error(`conta não encontrada: ${tenantId}`);
    const db = prismaForTenant(tenantId);
    const avisos: string[] = [];
    const planejadas = await planejar(db, opcoes, tenantId, avisos);

    const existentes = await db.emporioPaymentMethod.findMany({ select: { name: true, seed_key: true } });
    const jaTem = new Set(existentes.map((f) => f.seed_key).filter((s): s is string => !!s));
    const minusculo = (s: string) => s.toLocaleLowerCase("pt-BR");
    const ocupados = new Set(existentes.map((f) => minusculo(f.name)));

    const base = (g: Planejada) => `${g.adquirente} ${g.familia === "debito" ? "débito" : "crédito"}`;
    const repetidos = new Map<string, number>();
    for (const g of planejadas) repetidos.set(minusculo(base(g)), (repetidos.get(minusculo(base(g))) ?? 0) + 1);

    const formas: FormaDaConversao[] = [];
    const aGravar: { forma: FormaDaConversao; g: Planejada }[] = [];
    for (const g of planejadas) {
      const { familia: _f, acquirer_id: _a, bank_account_id: _b, loja_ids: _l, ...resto } = g;
      void _f; void _a; void _b; void _l;
      if (jaTem.has(g.seed_key)) {
        formas.push({ ...resto, acao: "ja_existe", name: existentes.find((e) => e.seed_key === g.seed_key)?.name ?? base(g) });
        continue;
      }
      let nome = base(g);
      if ((repetidos.get(minusculo(nome)) ?? 0) > 1 || ocupados.has(minusculo(nome))) nome = `${nome} (${g.lojas.join(", ")})`;
      if (ocupados.has(minusculo(nome))) {
        // Menor saída quando até o nome com as lojas já existe: sufixo numérico.
        let k = 2;
        while (ocupados.has(minusculo(`${nome} ${k}`))) k += 1;
        avisos.push(`O nome "${nome}" já existe na conta; a forma recebeu o sufixo ${k}.`);
        nome = `${nome} ${k}`;
      }
      ocupados.add(minusculo(nome));
      const forma: FormaDaConversao = { ...resto, acao: "criar", name: nome };
      formas.push(forma);
      aGravar.push({ forma, g });
    }

    let iniciais: string[] = [];
    if (opcoes.gravar) {
      await db.$transaction(
        async (tx) => {
          for (const { forma, g } of aGravar) {
            const m = await tx.emporioPaymentMethod.create({
              data: scoped({
                name: forma.name,
                kind: forma.kind,
                acquirer_id: g.acquirer_id,
                bank_account_id: g.bank_account_id,
                days: g.days,
                installments_enabled: g.installments_enabled,
                all_establishments: false,
                enabled: true,
                seed_key: g.seed_key,
              }),
            });
            await tx.emporioPaymentMethodFee.createMany({
              data: g.tabela.map((t) => scoped({ method_id: m.id, installments: t.installments, fee_pct: t.fee_pct, fee_fixed: t.fee_fixed })),
            });
            await tx.emporioPaymentMethodEstablishment.createMany({
              data: g.loja_ids.map((id) => scoped({ method_id: m.id, establishment_id: id })),
            });
          }
        },
        { timeout: 60_000 },
      );
      const antes = new Set((await db.emporioPaymentMethod.findMany({ select: { name: true } })).map((f) => f.name));
      await garantirFormasIniciais(db);
      iniciais = (await db.emporioPaymentMethod.findMany({ select: { name: true } })).map((f) => f.name).filter((nm) => !antes.has(nm)).sort();
    }
    relatorio.contas.push({ tenant_id: tenantId, nome: tenant.name, formas, avisos, iniciais });
  }
  return relatorio;
}

function imprimir(rel: RelatorioDaConversao): void {
  for (const c of rel.contas) {
    console.log(`\n=== ${c.nome} (${c.tenant_id}) ===`);
    if (c.formas.length === 0) console.log("Nenhuma taxa vigente de adquirente ativa: nada a converter.");
    for (const f of c.formas) {
      const tabela = f.tabela.map((t) => `${t.installments}x ${t.fee_pct}%${t.fee_fixed > 0 ? ` + R$ ${t.fee_fixed}` : ""}`).join(", ");
      console.log(
        `${f.acao === "criar" ? (rel.gravou ? "CRIADA " : "CRIARIA") : "JÁ EXISTE"}  ${f.name} [${f.kind}]` +
          `\n    lojas: ${f.lojas.join(", ")}\n    conta: ${f.conta}, prazo: ${f.days} dia(s), parcelado: ${f.installments_enabled ? "ligado" : "desligado"}` +
          `\n    taxas: ${tabela}`,
      );
    }
    if (c.avisos.length > 0) console.log("Avisos:\n" + c.avisos.map((a) => `  - ${a}`).join("\n"));
    if (rel.gravou) console.log(`Formas iniciais criadas: ${c.iniciais.join(", ") || "nenhuma"}`);
  }
  if (!rel.gravou) console.log("\nEnsaio: nada foi gravado. Use --gravar para escrever. (As formas iniciais só são criadas ao gravar.)");
}

function valores(args: string[], nome: string): string[] {
  return args.filter((a) => a.startsWith(`--${nome}=`)).map((a) => a.slice(nome.length + 3)).filter(Boolean);
}

async function main() {
  const a = process.argv.slice(2);
  const url = process.env.DATABASE_URL ?? "";
  const local = /@(127\.0\.0\.1|localhost):/.test(url);
  if (!local && !a.includes("--producao")) {
    console.error("A URL não é a do banco local. Para produção, passe a URL inline e --producao.");
    process.exit(2);
  }
  const gravar = a.includes("--gravar");
  const rel = await converterTaxasEmFormas({
    gravar,
    contas: valores(a, "conta"),
    parceladoDesligado: valores(a, "parcelado-desligado"),
  });
  console.log(`Banco: ${local ? "LOCAL" : "PRODUÇÃO"} (${gravar ? "gravando" : "ensaio"})`);
  imprimir(rel);
  const { prisma } = await import("@/lib/prisma");
  await prisma.$disconnect();
}

if (/formas-de-pagamento-iniciais\.(ts|js)$/.test(process.argv[1] ?? "")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
