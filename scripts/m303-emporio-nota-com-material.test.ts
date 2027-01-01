import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M303: Módulo 39 (Empório), tipo de produto, Q714 a Q716: a nota com material de uso e consumo.
 * Roda: `npm run test:m303` (precisa do `openssl` e do Redis local). Escrita da spec e do plano (D6).
 *
 * 1 sem produto nada muda; 2 com produto a quantidade entra; 3 sem ter chegado; 4 recusas de produto;
 * 5 CT-e, NFS-e e Outra despesa; 6 quantidade; 7 voltar para pendente; 8 corrigir lançamento;
 * 9 relançar com outro produto; 10 sugestão; 11 sugestão velha; 12 produto rápido; 13 o dinheiro.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml, type ItemDeTeste } from "./_nfe-de-teste";
import { assinarNfse, montarNfseXml } from "./_nfse-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📎 M303: Módulo 39 (Empório): a nota com material de uso e consumo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223303");
const OUTRA_CA = cnpjDeTeste("99887703");
const DEST = cnpjDeTeste("55667703");
const EAN_A2 = "7891000303017";
const EAN_MA = "7891000303024";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x)?.slice(0, 600);
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const num = (x: unknown) => Number(x);

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const E = await import("@/lib/emporio/estrutura");
  const cat: Dado = await import("@/lib/actions/emporio-catalogo");
  const notas: Dado = await import("@/lib/actions/emporio-notas");
  const desf: Dado = await import("@/lib/actions/emporio-notas-desfazer");
  const Est: Dado = await import("@/lib/actions/emporio-estoque");
  const Res: Dado = await import("@/lib/actions/emporio-estoque-resultado");
  const Quadro: Dado = await import("@/lib/actions/emporio-resultado");
  const Dre: Dado = await import("@/lib/actions/emporio-dre");
  const Esc: Dado = await import("@/lib/actions/emporio-custo-escopo");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  const usuarios: string[] = [];
  const hoje = hojeEmBrasilia();
  // cinco dias atrás: distingue "a data da compra" de "agora"
  const COMPRA = new Date(dia(hoje).getTime() - 5 * DIA);
  const VENCE = new Date(dia(hoje).getTime() + 60 * DIA);

  /** Chama a action sem derrubar a seção quando ela não existe ou estoura. */
  const agir = async (mod: Dado, nome: string, ...args: unknown[]): Promise<Dado> => {
    if (typeof mod?.[nome] !== "function") return { ok: false, status: 0, code: "SEM_FUNCAO", message: `${nome} não existe` };
    try {
      return await mod[nome](...args);
    } catch (e) {
      return { ok: false, status: 0, code: "EXCECAO", message: (e as Error).message.slice(-300) };
    }
  };
  const secao = async (titulo: string, fn: () => Promise<void>) => {
    console.log(`\n${titulo}`);
    try {
      await fn();
    } catch (e) {
      check(`a seção "${titulo}" chega ao fim`, false, (e as Error).message.slice(-500));
    }
  };

  try {
    instalarPkiDeTeste(pki);

    const mkTenant = async (rotulo: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M303 ${rotulo} ${stamp}`, document: `M303${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      const db = prismaForTenant(t.id) as Dado;
      await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
      const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M303" } });
      const bcrypt = (await import("bcryptjs")).default;
      const dono = await prisma.user.create({
        data: { tenant_id: t.id, name: "M303 dono", email: `m303-${rotulo}-${stamp}@teste.local`, password_hash: await bcrypt.hash("Senha-m303-teste", 4), role: "OWNER" },
      });
      usuarios.push(dono.id);
      return { t, db, categoria, dono, ator: { id: dono.id, role: dono.role } };
    };
    const A = await mkTenant("a");
    const B = await mkTenant("b");
    const { t, db, ator, categoria, dono } = A;
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M303", document: DEST } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M303", company_id: empresa.id } });
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    /** `tipo` é gravado direto no banco: a fixture não depende do catálogo (T3). */
    const mkProduto = async (onde: Dado, nome: string, tipo: "venda" | "materia_prima" | "uso_consumo", base_unit = "unidade") => {
      const r = await cat.criarProdutoEmporioAction(onde.db, onde.ator, { name: nome, category_id: onde.categoria.id, base_unit });
      if (!r.ok) throw new Error(`produto ${nome}: ${j(r)}`);
      await P.emporioProduct.update({ where: { id: r.data.id }, data: { kind: tipo, is_supply: tipo !== "venda" } });
      const gravado = await P.emporioProduct.findFirst({ where: { id: r.data.id } });
      return { id: r.data.id as string, product_id: gravado.product_id as string, name: nome };
    };
    type Prod = Awaited<ReturnType<typeof mkProduto>>;
    const mkEmb = (prod: Prod, name: string, base_qty: number, extra: Dado = {}) =>
      P.productPresentation.create({ data: { tenant_id: t.id, emporio_product_id: prod.id, name, base_qty, ...extra } }) as Promise<{ id: string }>;

    const MA = await mkProduto(A, "Papel M303", "uso_consumo");
    const MA2 = await mkProduto(A, "Detergente M303", "uso_consumo");
    const MB = await mkProduto(A, "Copo M303", "uso_consumo");
    const ML = await mkProduto(A, "Alcool M303", "uso_consumo", "litro");
    const MX = await mkProduto(A, "Material arquivado M303", "uso_consumo");
    const V = await mkProduto(A, "Revenda M303", "venda");
    const VX = await mkProduto(A, "Revenda arquivada M303", "venda");
    const MP = await mkProduto(A, "Materia M303", "materia_prima");
    const DeB = await mkProduto(B, "Material de outra conta M303", "uso_consumo");
    const pMA = await mkEmb(MA, "Pacote", 12, { purchase_only: true, barcode: EAN_MA });
    const pMA2 = await mkEmb(MA2, "Caixa", 6, { purchase_only: true, barcode: EAN_A2 });
    const pV = await mkEmb(V, "Unidade", 1);
    for (const p of [MX, VX]) {
      const r = await cat.arquivarProdutoEmporioAction(db, ator, p.id, true);
      if (!r.ok) throw new Error(`arquivar ${p.name}: ${j(r)}`);
    }

    let seq = 3030;
    const limite = () => resetLoginRateLimit("emporio-nfe", dono.id);
    const importarXml = async (xml: string, nome: string) => {
      await limite();
      const r = await notas.importarNotaAction(db, ator, { file_name: nome, content: xml });
      if (!r.ok) throw new Error(`importar ${nome}: ${j(r)}`);
      return r.data as Dado;
    };
    const importar = async (itens: ItemDeTeste[]) => {
      const numero = ++seq;
      const xml = montarNfeXml({
        emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M303 Ltda", ie: "123456789" },
        destinatario: { cnpj: DEST },
        numero,
        itens,
        dhEmi: `${COMPRA.toISOString().slice(0, 10)}T10:30:00-03:00`,
        assinar: assinarCom(pki.emitente),
      }).xml;
      return importarXml(xml, `n${numero}.xml`);
    };
    const linha = (codigo: string, extra: Partial<ItemDeTeste> = {}): ItemDeTeste => ({ codigo, cfop: "5102", valor: 1000, quantidade: "3.0000", ...extra });
    const total = (nota: Dado, items: Dado[]) => items.length * 10 + 0 * nota.number;
    const prazo = (valor: number) => ({ kind: "parcelas" as const, installments: [{ due_date: VENCE, amount: valor }] });
    const lancar = (nota: Dado, items: Dado[], over: Dado = {}) =>
      agir(notas, "lancarNotaAction", db, ator, nota.id, {
        establishment_id: loja.id,
        purchased_at: COMPRA,
        received: true,
        items,
        cost_center_id: centro,
        payment: prazo(total(nota, items)),
        ...over,
      });
    const desp = (n: number, prod?: Prod, emb?: { id: string }, extra: Dado = {}) => ({
      item_number: n,
      destination: "despesa",
      consumption_class: "tributado",
      ...(prod ? { emporio_product_id: prod.id } : {}),
      ...(emb ? { presentation_id: emb.id } : {}),
      ...extra,
    });

    const itensDe = (notaId: string) => P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: notaId }, orderBy: { item_number: "asc" } }) as Promise<Dado[]>;
    const movDe = async (notaId: string) => {
      const ids = (await itensDe(notaId)).map((i) => i.id);
      return (await P.stockMovement.findMany({ where: { tenant_id: t.id, received_invoice_item_id: { in: ids } }, orderBy: { created_at: "asc" } })) as Dado[];
    };
    const ativos = async (notaId: string) => (await movDe(notaId)).filter((m) => m.canceled_at === null);
    const ENTRA = new Set(["implantacao", "compra", "ajuste"]);
    const saldo = async (prod: Prod) => {
      const ms = (await P.stockMovement.findMany({ where: { tenant_id: t.id, product_id: prod.product_id, establishment_id: loja.id, canceled_at: null } })) as Dado[];
      return Math.round(ms.reduce((s, m) => s + (ENTRA.has(m.movement_type) ? 1 : -1) * num(m.quantity), 0) * 1000) / 1000;
    };
    const gastar = (prod: Prod, q: number) =>
      P.stockMovement.create({ data: { tenant_id: t.id, product_id: prod.product_id, establishment_id: loja.id, movement_type: "utilizacao", quantity: q, occurred_at: new Date() } });
    const contasDe = async (notaId: string, numero: unknown) => {
      const ls = (await P.emporioReceivedInvoiceEntry.findMany({ where: { invoice_id: notaId }, include: { financial_entry: true } })) as Dado[];
      return ls
        .map((l) => {
          const limpa = Object.fromEntries(
            Object.entries(l.financial_entry as Dado).filter(([k]) => k === "cost_center_id" || !/^id$|_id$|_at$/.test(k)),
          ) as Dado;
          return JSON.stringify(limpa).split(String(numero)).join("#");
        })
        .sort();
    };
    const historico = async (alvo: string) =>
      ((await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, target_id: alvo }, orderBy: { created_at: "asc" } })) as Dado[]).map((h) => String(h.summary));
    const ler = async (id: string) => (await notas.lerNotaAction(db, ator, id)).data as Dado;
    const estoqueEmDinheiro = async () => {
      const a = await Est.saldoDaLojaAction(db, ator, loja.id);
      const b = await Est.estoqueConsolidadoAction(db, ator);
      const c = await Res.lerEstoqueDoPeriodoAction(db, ator, { from: hoje, to: hoje });
      if (!a.ok || !b.ok || !c.ok) throw new Error(`leituras de estoque: ${j([a, b, c])}`);
      return JSON.stringify([a.data, b.data, c.data]);
    };

    const { withBearer } = await import("./_escopo-de-requisicao");
    let bearer = "";
    const token = async () => {
      if (bearer) return bearer;
      const rotaTok = await import("@/app/api/v1/auth/token/route");
      const res = await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: dono.email, password: "Senha-m303-teste" }),
      }));
      bearer = String(((await res.json()) as Dado)?.data?.access_token ?? "");
      return bearer;
    };

    // 1 -------------------------------------------------------------------------------------------------------
    await secao("1. linha de uso e consumo sem produto: tudo como hoje (controle)", async () => {
      const g1 = await importar([linha("S1")]);
      const g2 = await importar([linha("S2")]);
      const l1 = await lancar(g1, [desp(1)]);
      const l2 = await lancar(g2, [desp(1, undefined, undefined, { emporio_product_id: null, presentation_id: null })]);
      check("as gêmeas lançam", l1.ok === true && l2.ok === true, j([l1, l2]));
      const [i1] = await itensDe(g1.id);
      check("o item fica sem produto e sem embalagem", i1.emporio_product_id === null && i1.presentation_id === null && i1.destination === "despesa", j(i1));
      const v = await P.emporioSupplierItemLink.findFirst({ where: { tenant_id: t.id, supplier_code: "S1" } });
      check("o vínculo fica sem produto e sem embalagem", v?.emporio_product_id === null && v?.presentation_id === null, j(v));
      check("nenhuma entrada de estoque", (await movDe(g1.id)).length === 0);
    });

    // 2 -------------------------------------------------------------------------------------------------------
    await secao("2. com produto e embalagem: a quantidade entra no estoque (Q714)", async () => {
      const controle = await importar([linha("C1")]);
      const lc = await lancar(controle, [desp(1)]);
      const nota = await importar([linha("C2")]);
      const antes = await estoqueEmDinheiro();
      const comprasAntes = await P.emporioPurchase.count({ where: { tenant_id: t.id } });
      const l = await lancar(nota, [desp(1, MA, pMA)]);
      check("lançou com o produto na linha de despesa", l.ok === true && l.data?.launched_as === "despesa", j(l));
      const movs = await movDe(nota.id);
      const [item] = await itensDe(nota.id);
      check("um movimento só, ligado ao item da nota", movs.length === 1 && movs[0].received_invoice_item_id === item.id, j(movs));
      check("a nota só com material entra no estoque sem criar compra", movs.length === 1 && (await P.emporioPurchase.count({ where: { tenant_id: t.id } })) === comprasAntes);
      const m = movs[0] ?? {};
      check("é compra, na loja da nota, do produto escolhido", m.movement_type === "compra" && m.establishment_id === loja.id && m.product_id === MA.product_id, j(m));
      check("quantidade da nota vezes a embalagem: 3 x 12 = 36", num(m.quantity) === 36 && (await saldo(MA)) === 36, j([m.quantity, await saldo(MA)]));
      check("sem custo, sem estado de embalagem e sem embalagem", movs.length === 1 && m.unit_cost === null && m.package_state === null && m.presentation_id === null, j(m));
      check("na data da compra, e com quem lançou", m.occurred_at?.toISOString?.().slice(0, 10) === COMPRA.toISOString().slice(0, 10) && m.recorded_by_user_id === dono.id, j([m.occurred_at, m.recorded_by_user_id]));
      check("o item grava o produto e a embalagem", item.emporio_product_id === MA.id && item.presentation_id === pMA.id, j(item));
      const v = await P.emporioSupplierItemLink.findFirst({ where: { tenant_id: t.id, supplier_code: "C2" } });
      check("o vínculo do fornecedor também", v?.emporio_product_id === MA.id && v?.presentation_id === pMA.id && v?.destination === "despesa", j(v));
      const [c1, c2] = [await contasDe(controle.id, controle.number), await contasDe(nota.id, nota.number)];
      check("as contas são as mesmas da nota sem produto", lc.ok === true && l.ok === true && c1.length === 1 && j(c1) === j(c2), j([c1, c2]));
      const lida = await ler(nota.id);
      const ch = lida.items?.[0]?.chosen;
      check("a leitura devolve o produto e a embalagem, com os nomes", ch?.destination === "despesa" && ch.product?.id === MA.id && ch.product?.name === MA.name && ch.presentation?.name === "Pacote", j(ch));
      const resumo = (await historico(nota.id)).find((s) => s.startsWith("Lançou")) ?? "";
      const resumoC = (await historico(controle.id)).find((s) => s.startsWith("Lançou")) ?? "";
      check("o Histórico do lançamento diz que 1 material entrou no estoque", /\b1\b[^.;]*materia(l|is)/i.test(resumo) && /estoque/i.test(resumo) && !/materia(l|is)/i.test(resumoC), j([resumo, resumoC]));
      check("o valor do estoque e o Estoque e resultado não mudaram com a entrada", movs.length === 1 && (await estoqueEmDinheiro()) === antes);
    });

    await secao("2b. sem embalagem vale 1, e três casas", async () => {
      const nota = await importar([linha("C3", { quantidade: "5.0000" }), linha("C4", { quantidade: "1.2346" })]);
      const l = await lancar(nota, [desp(1, MB), desp(2, ML, undefined, { consumption_class: "st" })]);
      check("lançou com as duas linhas", l.ok === true, j(l));
      check("sem embalagem entra a quantidade da nota (5)", (await saldo(MB)) === 5, j(await saldo(MB)));
      check("litro: 1,2346 arredonda para 1,235 (classe ST também aceita)", (await saldo(ML)) === 1.235, j(await saldo(ML)));
    });

    // 3 -------------------------------------------------------------------------------------------------------
    await secao("3. a mercadoria não chegou: o material entra do mesmo jeito", async () => {
      const M = await mkProduto(A, "Pano M303", "uso_consumo");
      const nota = await importar([linha("N1")]);
      const l = await lancar(nota, [desp(1, M)], { received: false });
      check("com received false, entra 3", l.ok === true && (await saldo(M)) === 3 && (await ativos(nota.id)).length === 1, j([l.ok, l.message, await saldo(M)]));
    });

    // 4 -------------------------------------------------------------------------------------------------------
    await secao("4. recusas de produto, no campo do item e sem gravar nada (D6)", async () => {
      // uma nota por caso: se uma recusa falhar e lançar, as seguintes não herdam o "já lançada"
      let r0 = 0;
      const nova = (cfop?: string) => {
        r0 += 1;
        return importar([linha(`R${r0}a`), linha(`R${r0}b`, cfop ? { cfop } : {})]);
      };
      const contar = async (notaId: string) =>
        JSON.stringify([
          await P.stockMovement.count({ where: { tenant_id: t.id } }),
          await P.financialEntry.count({ where: { tenant_id: t.id } }),
          await P.emporioPurchase.count({ where: { tenant_id: t.id } }),
          (await ler(notaId)).status,
        ]);
      const recusa = async (nome: string, segundo: Dado, code: string, frase: string, cfop?: string) => {
        const nota = await nova(cfop);
        const antes = await contar(nota.id);
        const r = await lancar(nota, [desp(1), segundo], cfop ? { payment: prazo(10) } : {});
        check(
          nome,
          r.ok === false && r.status === 422 && r.code === code && r.field === "items.1.emporio_product_id" && r.message === frase,
          j(r),
        );
        check(`${nome}: nada gravado`, r.ok === false && (await contar(nota.id)) === antes, j([antes, await contar(nota.id)]));
      };
      for (const [rotulo, prod] of [["produto de venda", V], ["matéria-prima", MP]] as const) {
        await recusa(`${rotulo} numa linha de despesa`, desp(2, prod), "NAO_E_USO_E_CONSUMO", "O item 2: só material de uso e consumo pode ser ligado a uma despesa.");
      }
      for (const destino of ["mercadoria", "materia_prima", "bonificacao"]) {
        await recusa(
          `material numa linha de ${destino}`,
          { item_number: 2, destination: destino, emporio_product_id: MA.id },
          "PRODUTO_DE_USO_E_CONSUMO",
          `O item 2 aponta para ${MA.name}, que é material de uso e consumo. Escolha o destino Uso e consumo.`,
          // a linha de bonificação precisa do CFOP dela, e não vira conta a pagar
          destino === "bonificacao" ? "5910" : undefined,
        );
      }

      const gemea = async (nome: string, comMercadoria: Dado, comDespesa: Dado, trocas: [string, string][]) => {
        const nota = await nova();
        const c = await lancar(nota, [desp(1), comMercadoria]);
        const antes = await contar(nota.id);
        const r = await lancar(nota, [desp(1), comDespesa]);
        const norm = (x: Dado) => trocas.reduce((s, [a, b]) => s.split(a).join(b), JSON.stringify([x.status, x.code, x.field, x.message]));
        check(nome, c.ok === false && r.ok === false && norm(c) === norm(r), j([c, r]));
        check(`${nome}: nada gravado`, r.ok === false && (await contar(nota.id)) === antes, j([antes, await contar(nota.id)]));
      };
      const merc = (prod: Dado, emb?: { id: string }) => ({ item_number: 2, destination: "mercadoria", emporio_product_id: prod.id, ...(emb ? { presentation_id: emb.id } : {}) });
      await gemea("produto arquivado: a recusa da linha de mercadoria", merc(VX), desp(2, MX), [[VX.name, "#"], [MX.name, "#"]]);
      await gemea("produto de outra conta: a recusa da linha de mercadoria", merc({ id: DeB.id }), desp(2, DeB), []);
      await gemea("embalagem que não é do produto: a recusa da linha de mercadoria", merc(V, pMA), desp(2, MA, pV), [[V.name, "#"], [MA.name, "#"]]);
    });

    // 5 -------------------------------------------------------------------------------------------------------
    await secao("5. Outra despesa, CT-e e NFS-e não aceitam produto", async () => {
      const frase = (n: number) => `O item ${n}: só a linha de Uso e consumo aceita produto.`;
      const recusou = (r: Dado, i: number, n: number) =>
        r.ok === false && r.status === 422 && r.code === "NAO_E_USO_E_CONSUMO" && r.field === `items.${i}.emporio_product_id` && r.message === frase(n);

      const outra = await importar([linha("T1"), linha("T2")]);
      const r1 = await lancar(outra, [desp(1), desp(2, MA, undefined, { consumption_class: null })]);
      check("Outra despesa (sem classe) com produto: recusa no item 2", recusou(r1, 1, 2), j(r1));

      // com classe, o CT-e já é recusado pela regra do frete: só o sem classe chega à regra do produto
      const cte = await importar([linha("T3", { cfop: "5353" })]);
      const chave = String(cte.access_key);
      await P.emporioReceivedInvoice.update({ where: { id: cte.id }, data: { access_key: `${chave.slice(0, 20)}57${chave.slice(22)}` } });
      check("(fixture) é CT-e", (await ler(cte.id)).document_kind === "cte");
      const r2 = await lancar(cte, [desp(1, MA, undefined, { consumption_class: null })]);
      check("CT-e com produto: recusa", recusou(r2, 0, 1), j(r2));

      // pela rota, que é quem distingue a NFS-e da NF-e (como na m296)
      const nfse = montarNfseXml({ numero: 30301, tomador: { cnpj: DEST } });
      await limite();
      const rota = (await import("@/app/api/v1/emporio/received-invoices/route")) as Dado;
      const req = new Request("http://localhost/api/v1/emporio/received-invoices", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file_name: "nfse.xml", content: assinarNfse(pki.nfse)(nfse.xml) }),
      });
      const res = await withBearer(await token(), (): Promise<Response> => rota.POST(req));
      const importada = (await res.json()) as Dado;
      const servico = (await P.emporioReceivedInvoice.findFirst({ where: { tenant_id: t.id, access_key: nfse.chave } })) as Dado;
      if (!servico) throw new Error(`importar NFS-e: ${res.status} ${j(importada)}`);
      check("(fixture) é NFS-e", (await ler(servico.id)).document_kind === "nfse");
      const r3 = await lancar(servico, [desp(1, MA, undefined, { consumption_class: null })], { payment: prazo(480) });
      check("NFS-e com produto: recusa", recusou(r3, 0, 1), j(r3));
      const vivos = await Promise.all([outra, cte, servico].map(async (n) => (await ler(n.id)).status));
      check("as três continuam pendentes", vivos.every((s) => s === "pendente"), j(vivos));
    });

    // 6 -------------------------------------------------------------------------------------------------------
    await secao("6. quantidade quebrada em produto de unidade (Review Focus 7)", async () => {
      const M = await mkProduto(A, "Vassoura M303", "uso_consumo");
      const M6 = await mkProduto(A, "Rodo M303", "uso_consumo");
      const emb = await mkEmb(M6, "Duzia", 12, { purchase_only: true });
      const Vq = await mkProduto(A, "Revenda quebrada M303", "venda");
      const nota = await importar([linha("Q1"), linha("Q2", { quantidade: "2.5000" })]);
      const controle = await lancar(nota, [desp(1), { item_number: 2, destination: "mercadoria", emporio_product_id: Vq.id }]);
      const r = await lancar(nota, [desp(1, MA2), desp(2, M)]);
      const norm = (x: Dado) => JSON.stringify([x.status, x.code, x.field, x.message]).split(Vq.name).join("#").split(M.name).join("#");
      check("2,5 em unidade: a recusa de quantidade inteira da mercadoria", controle.ok === false && r.ok === false && norm(controle) === norm(r), j([controle, r]));
      check("e nada entrou, nem a linha boa", r.ok === false && (await movDe(nota.id)).length === 0 && (await ler(nota.id)).status === "pendente");
      const meia = await importar([linha("Q3", { quantidade: "0.5000" })]);
      const l = await lancar(meia, [desp(1, M6, emb)]);
      check("0,5 x embalagem de 12 = 6: a conta vem antes da regra de inteiro", l.ok === true && (await saldo(M6)) === 6, j([l, await saldo(M6)]));
    });

    // 7 -------------------------------------------------------------------------------------------------------
    await secao("7. voltar a nota para pendente cancela a entrada", async () => {
      const M = await mkProduto(A, "Sabao M303", "uso_consumo");
      const nota = await importar([linha("P1")]);
      const l = await lancar(nota, [desp(1, M)]);
      await gastar(M, 2);
      await P.financialEntry.updateMany({ where: { tenant_id: t.id, id: { in: (l.data?.launch?.entries ?? []).map((e: Dado) => e.id) } }, data: { status: "cancelled" } });
      const v = await agir(notas, "voltarNotaParaPendenteAction", db, ator, nota.id);
      const movs = await movDe(nota.id);
      check("voltou", l.ok === true && v.ok === true && (await ler(nota.id)).status === "pendente", j([l.ok, v]));
      check("a entrada fica cancelada, com o motivo", movs.length === 1 && movs[0].canceled_at !== null && movs[0].canceled_reason === "A nota voltou para pendente", j(movs));
      check("com o saldo já usado, fica negativo (-2)", movs.length === 1 && (await saldo(M)) === -2, j(await saldo(M)));
      const resumo = (await historico(nota.id)).find((s) => s.startsWith("Voltou")) ?? "";
      check("o Histórico diz que 1 entrada saiu", /\b1\b[^.;]*(entrada|materia)/i.test(resumo), resumo);
    });

    // 8 -------------------------------------------------------------------------------------------------------
    await secao("8. Corrigir lançamento: a prévia conta e a correção cancela", async () => {
      const M = await mkProduto(A, "Balde M303", "uso_consumo");
      const sem = await importar([linha("D0")]);
      await lancar(sem, [desp(1)]);
      const p0 = await agir(desf, "lerPreviaDaCorrecaoAction", db, ator, sem.id);
      check("nota sem produto: material_entries 0", p0.ok === true && p0.data.material_entries === 0, j(p0));
      const nota = await importar([linha("D1"), linha("D2", { quantidade: "4.0000" })]);
      const l = await lancar(nota, [desp(1, M), desp(2, M)]);
      check("o mesmo produto em duas linhas soma as duas (3 + 4)", l.ok === true && (await saldo(M)) === 7, j([l.ok, l.message, await saldo(M)]));
      const p2 = await agir(desf, "lerPreviaDaCorrecaoAction", db, ator, nota.id);
      check("prévia: material_entries 2", p2.ok === true && p2.data.material_entries === 2, j(p2));
      await gastar(M, 5);
      const d = await agir(desf, "desfazerLancamentoDaNotaAction", db, ator, nota.id, { reason: "teste" });
      const movs = await movDe(nota.id);
      check("corrigiu", d.ok === true && d.data?.status === "pendente", j(d));
      check("as duas entradas canceladas, com o motivo", movs.length === 2 && movs.every((m) => m.canceled_at !== null && m.canceled_reason === "A nota voltou para pendente"), j(movs));
      check("o saldo fica negativo (-5)", movs.length === 2 && (await saldo(M)) === -5, j(await saldo(M)));
      const resumo = (await historico(nota.id)).find((s) => s.startsWith("Corrigiu")) ?? "";
      check("o Histórico diz que 2 entradas saíram", /\b2\b[^.;]*(entrada|materia)/i.test(resumo), resumo);
    });

    // 9 -------------------------------------------------------------------------------------------------------
    await secao("9. relançar com outro produto (Review Focus 2)", async () => {
      const M1 = await mkProduto(A, "Toalha M303", "uso_consumo");
      const M2 = await mkProduto(A, "Guardanapo M303", "uso_consumo");
      const nota = await importar([linha("L1")]);
      const l1 = await lancar(nota, [desp(1, M1)]);
      await agir(desf, "desfazerLancamentoDaNotaAction", db, ator, nota.id, { reason: "teste" });
      const l2 = await lancar(nota, [desp(1, M2)]);
      const vivos = await ativos(nota.id);
      check("uma entrada ativa só, a do segundo", l1.ok === true && l2.ok === true && vivos.length === 1 && vivos[0].product_id === M2.product_id, j([l2.message, vivos]));
      check("o saldo do primeiro volta a 0 e o do segundo é 3", l2.ok === true && (await saldo(M1)) === 0 && (await saldo(M2)) === 3, j([await saldo(M1), await saldo(M2)]));
      const v = await P.emporioSupplierItemLink.findFirst({ where: { tenant_id: t.id, supplier_code: "L1" } });
      check("o vínculo fica com o segundo", v?.emporio_product_id === M2.id, j(v));
    });

    // 10 ------------------------------------------------------------------------------------------------------
    await secao("10. a sugestão: vínculo e EAN (Q715)", async () => {
      const M = await mkProduto(A, "Fita M303", "uso_consumo");
      const emb = await mkEmb(M, "Rolo", 2, { purchase_only: true });
      const n1 = await importar([linha("V1")]);
      const l = await lancar(n1, [desp(1, M, emb)]);
      const n2 = await importar([linha("V1")]);
      const s = n2.items[0].suggestion;
      check(
        "o vínculo devolve despesa, produto e embalagem",
        l.ok === true && s?.source === "vinculo" && s.destination === "despesa" && s.consumption_class === "tributado" && s.emporio_product_id === M.id && s.presentation_id === emb.id,
        j(s),
      );
      const porEan = await importar([linha("V2", { ean: EAN_A2 }), linha("V3", { ean: EAN_A2, cfop: "5405" })]);
      const [e1, e2] = porEan.items.map((i: Dado) => i.suggestion);
      check("EAN de material sugere Uso e consumo, produto e embalagem", e1?.source === "ean" && e1.destination === "despesa" && e1.emporio_product_id === MA2.id && e1.presentation_id === pMA2.id, j(e1));
      check("a classe segue o CFOP (5102 tributado, 5405 ST)", e1?.consumption_class === "tributado" && e2?.destination === "despesa" && e2.consumption_class === "st", j([e1, e2]));
    });

    // 11 ------------------------------------------------------------------------------------------------------
    await secao("11. sugestão velha: material arquivado ou que mudou de tipo (Review Focus 3)", async () => {
      const Ma = await mkProduto(A, "Lixa M303", "uso_consumo");
      const Mm = await mkProduto(A, "Estopa M303", "uso_consumo");
      const n1 = await importar([linha("W1"), linha("W2")]);
      const l = await lancar(n1, [desp(1, Ma), desp(2, Mm)]);
      const vinculos = await P.emporioSupplierItemLink.findMany({ where: { tenant_id: t.id, supplier_code: { in: ["W1", "W2"] } } });
      const vinculados = l.ok === true && vinculos.length === 2 && vinculos.every((v: Dado) => v.emporio_product_id);
      check("(fixture) os dois vínculos guardam o produto", vinculados, j(vinculos));
      const arq = await cat.arquivarProdutoEmporioAction(db, ator, Ma.id, true);
      check("(fixture) arquivou o material", arq.ok === true, j(arq));
      await P.emporioProduct.update({ where: { id: Mm.id }, data: { kind: "venda", is_supply: false } });
      const n2 = await importar([linha("W1"), linha("W2")]);
      const sug = n2.items.map((i: Dado) => i.suggestion);
      check("a nota seguinte abre sem sugerir o produto", vinculados && sug.every((s: Dado) => !s?.emporio_product_id && !s?.presentation_id), j(sug));
      const l2 = await lancar(n2, [desp(1), desp(2)]);
      check("e lança sem ele, sem entrada", vinculados && l2.ok === true && (await movDe(n2.id)).length === 0, j(l2));
    });

    // 12 ------------------------------------------------------------------------------------------------------
    await secao("12. o produto rápido da nota (Q716)", async () => {
      const nota = await importar([linha("Z1")]);
      const base = (name: string, extra: Dado) => ({ name, category_id: categoria.id, base_unit: "unidade", presentation: { name: `Pac ${name}`, base_qty: 10 }, ...extra });
      const ver = async (name: string) => {
        const p = await P.emporioProduct.findFirst({ where: { tenant_id: t.id, product: { name } }, include: { presentations: true } });
        return p as Dado;
      };
      const r = await agir(notas, "criarProdutoPelaNotaAction", db, ator, nota.id, base("Rapido uso M303", { kind: "uso_consumo" }));
      const p = await ver("Rapido uso M303");
      check("kind uso_consumo: nasce Uso e consumo, com is_supply verdadeiro", r.ok === true && p?.kind === "uso_consumo" && p.is_supply === true, j([r, p]));
      check("a embalagem criada junto nasce só para compra", p?.presentations?.length === 1 && p.presentations[0].purchase_only === true, j(p?.presentations));
      const rm = await agir(notas, "criarProdutoPelaNotaAction", db, ator, nota.id, base("Rapido materia M303", { kind: "materia_prima" }));
      const pm = await ver("Rapido materia M303");
      check("kind materia_prima: nasce matéria-prima, com embalagem comum", rm.ok === true && pm?.kind === "materia_prima" && pm.is_supply === true && pm.presentations[0]?.purchase_only === false, j([rm, pm]));

      const tok = await token();
      const chamar = async (rota: Dado, corpo: unknown, id: string) => {
        const req = new Request("http://localhost/api/v1/emporio/received-invoices/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
        const res = await withBearer(tok, (): Promise<Response> => rota.POST(req, { params: Promise.resolve({ id }) }));
        return { status: res.status, corpo: (await res.json()) as Dado };
      };
      const rotaProduto = await import("@/app/api/v1/emporio/received-invoices/[id]/products/route");
      const q = await chamar(rotaProduto, base("Rapido rota M303", { kind: "uso_consumo" }), nota.id);
      const pr = await ver("Rapido rota M303");
      check("a rota do produto rápido aceita kind", q.status === 201 && pr?.kind === "uso_consumo", j([q, pr?.kind]));

      const rotaLancar = await import("@/app/api/v1/emporio/received-invoices/[id]/launch/route");
      const ql = await chamar(
        rotaLancar,
        {
          establishment_id: loja.id,
          purchased_at: COMPRA.toISOString().slice(0, 10),
          received: true,
          items: [desp(1, MA, pMA)],
          cost_center_id: centro,
          payment: { kind: "parcelas", installments: [{ due_date: VENCE.toISOString().slice(0, 10), amount: 10 }] },
        },
        nota.id,
      );
      const movs = await movDe(nota.id);
      check("a rota de lançar leva o produto e a embalagem até o estoque", ql.status === 200 && movs.length === 1 && num(movs[0].quantity) === 36, j([ql.status, ql.corpo.error, movs]));
    });

    // 13 ------------------------------------------------------------------------------------------------------
    await secao("13. a entrada e a saída do material não mexem no dinheiro (Review Focus 5)", async () => {
      const imp = await Est.implantarEstoqueAction(db, ator, { establishment_id: loja.id, emporio_product_id: V.id, sealed: [], loose_qty: 10, unit_cost: 4 });
      check("(fixture) há mercadoria com valor na loja", imp.ok === true, j(imp));
      const M = await mkProduto(A, "Cera M303", "uso_consumo");
      const nota = await importar([linha("Y1")]);
      const antes = await estoqueEmDinheiro();
      const l = await lancar(nota, [desp(1, M)]);
      check("com saldo de material, o valor do estoque é número por número o de antes", l.ok === true && (await saldo(M)) === 3 && (await estoqueEmDinheiro()) === antes, j([l.ok, await saldo(M)]));
      const entrou = (await ativos(nota.id)).length === 1;
      await agir(desf, "desfazerLancamentoDaNotaAction", db, ator, nota.id, { reason: "teste" });
      check("e também depois de corrigir o lançamento", entrou && (await saldo(M)) === 0 && (await estoqueEmDinheiro()) === antes);
    });

    // 14 ------------------------------------------------------------------------------------------------------
    await secao("14. a DRE, o quadro e a prévia do custo iguais com e sem o material (Review Focus 5)", async () => {
      const M = await mkProduto(A, "Saponaceo M303", "uso_consumo");
      const nota = await importar([linha("Y2", { valor: 12345 })]);
      const de = COMPRA.toISOString().slice(0, 7);
      const ate = hoje.slice(0, 7);
      const ler3 = async () => {
        const leituras: [string, Dado][] = [
          ["quadro do Resultado", await agir(Quadro, "resultadoDaLojaAction", db, ator, { establishment_id: loja.id, month: de })],
          ["DRE competência", await agir(Dre, "lerDreAction", db, ator, { scope: "consolidada", regime: "competencia", from: de, to: ate })],
          ["DRE caixa", await agir(Dre, "lerDreAction", db, ator, { scope: "consolidada", regime: "caixa", from: de, to: ate })],
          ["prévia do custo", await agir(Esc, "lerEscopoDoCustoAction", db, ator)],
        ];
        return leituras.map(([nome, r]) => {
          if (!r.ok) throw new Error(`${nome}: ${j(r)}`);
          return [nome, JSON.stringify(r.data)] as const;
        });
      };
      const mudaram = (a: Awaited<ReturnType<typeof ler3>>, b: Awaited<ReturnType<typeof ler3>>) => a.filter(([, v], i) => v !== b[i][1]).map(([n]) => n);
      const pagar = { payment: { kind: "parcelas", installments: [{ due_date: COMPRA, amount: 123.45 }] } };
      const r0 = await ler3();
      const sem = await lancar(nota, [desp(1)], pagar);
      const r1 = await ler3();
      check("(fixture) a despesa da nota aparece nas leituras", sem.ok === true && mudaram(r0, r1).length > 0, j([sem.message, mudaram(r0, r1)]));
      await agir(desf, "desfazerLancamentoDaNotaAction", db, ator, nota.id, { reason: "teste" });
      const com = await lancar(nota, [desp(1, M)], pagar);
      const r2 = await ler3();
      const entrou = com.ok === true && (await ativos(nota.id)).length === 1;
      check("com o material, os mesmos números da nota sem ele", entrou && mudaram(r1, r2).length === 0, j([com.message, entrou, mudaram(r1, r2)]));
    });
    // 15 ------------------------------------------------------------------------------------------------------
    await secao("15. lançada hoje, a entrada leva o instante do lançamento (Q298)", async () => {
      const M = await mkProduto(A, "Esponja M303", "uso_consumo");
      const nota = await importar([linha("H1")]);
      const contagem = await Est.registrarContagemAction(db, ator, { establishment_id: loja.id, emporio_product_id: M.id, loose_qty: 5, reason: "teste" });
      const [contado] = (await P.stockMovement.findMany({ where: { tenant_id: t.id, product_id: M.product_id } })) as Dado[];
      check("(fixture) há uma contagem antes do lançamento", contagem.ok === true && !!contado, j(contagem));
      const l = await lancar(nota, [desp(1, M)], { purchased_at: dia(hoje) });
      const [m] = await ativos(nota.id);
      const quando = m?.occurred_at?.getTime?.() ?? NaN;
      check("a entrada não fica no futuro", l.ok === true && quando <= Date.now(), j([l.message, m?.occurred_at]));
      check("e fica depois da contagem feita antes dela", quando > contado?.occurred_at?.getTime?.(), j([contado?.occurred_at, m?.occurred_at]));
    });
    // 16 ------------------------------------------------------------------------------------------------------
    await secao("16. o material é relido na transação: mudou entre a conferência e a gravação (Q714)", async () => {
      const casos = [
        { rotulo: "virou venda", codigo: "J1", dados: { kind: "venda", is_supply: false }, code: "NAO_E_USO_E_CONSUMO", field: "items.0.emporio_product_id", frase: "O item 1: só material de uso e consumo pode ser ligado a uma despesa." },
        { rotulo: "foi arquivado", codigo: "J2", dados: { archived_at: new Date() }, code: "VALIDATION_ERROR", field: "items", frase: "Um dos produtos está arquivado." },
      ];
      for (const c of casos) {
        const M = await mkProduto(A, `Flanela M303 ${c.codigo}`, "uso_consumo");
        const nota = await importar([linha(c.codigo)]);
        let mudou = false;
        // A mudança entra depois das conferências e antes da primeira transação da action.
        const corrida = new Proxy(db as object, {
          get(alvo: Dado, prop) {
            const v = Reflect.get(alvo, prop);
            if (prop !== "$transaction") return typeof v === "function" ? v.bind(alvo) : v;
            return async (...args: Dado[]) => {
              if (!mudou) {
                mudou = true;
                await P.emporioProduct.update({ where: { id: M.id }, data: c.dados });
              }
              return alvo.$transaction(...args);
            };
          },
        }) as Dado;
        const r = await agir(notas, "lancarNotaAction", corrida, ator, nota.id, {
          establishment_id: loja.id,
          purchased_at: COMPRA,
          received: true,
          items: [desp(1, M)],
          cost_center_id: centro,
          payment: prazo(10),
        });
        check(`${c.rotulo} no meio: recusa do material, com o campo e a frase`, mudou && r.ok === false && r.code === c.code && r.field === c.field && r.message === c.frase, j([mudou, r]));
        const contas = await contasDe(nota.id, nota.number);
        check(`${c.rotulo} no meio: nada gravado e a nota segue pendente`, (await ler(nota.id)).status === "pendente" && (await movDe(nota.id)).length === 0 && contas.length === 0, j([(await movDe(nota.id)).length, contas.length]));
      }
    });
  } finally {
    try {
      for (const u of usuarios) await resetLoginRateLimit("emporio-nfe", u);
    } catch {
      // Redis fora: o limite expira sozinho
    }
    for (const id of tenantIds) {
      try {
        // FKs NoAction: vínculos, ligações e notas antes de compra, conta e produto
        await prisma.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.stockMovement.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(-300));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M303 completo" : `\n❌ M303: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
