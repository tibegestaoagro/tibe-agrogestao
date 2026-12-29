import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M286: Módulo 39 (Empório), ajustes de 29/12, o Financeiro é avisado da conta lançada e a lista diz quem lançou (Q630).
 *
 *   npx tsx scripts/m286-emporio-aviso-de-conta-lancada.test.ts
 *
 * 1: o aviso em si. 2: pelas actions (avulsa, compra, nota). 3: ficha de máquina. 4: quem lançou.
 */

import { chaveDeTeste, limparMundo, montarMundo, type AtorDeTeste } from "./_maquina-de-teste";
import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 600)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 6).join(" | ") : String(e));
  }
}

type Chamada = { para: Dado; conteudo: Dado; urgencia: string };
const data = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const EMIT = cnpjDeTeste("11223386");
const OUTRA_CA = cnpjDeTeste("99887786");
const DEST = cnpjDeTeste("55667786");

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  // O `notify` de verdade continua rodando: a espia só anota o que as actions pediram para avisar.
  const chamadas: Chamada[] = [];
  const caminho = require.resolve("../src/lib/notify");
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- o cache do require é o que se troca
  const original = require(caminho);
  require.cache[caminho]!.exports = {
    ...original,
    notify: async (para: Dado, conteudo: Dado, urgencia: string) => {
      chamadas.push({ para, conteudo, urgencia });
      return original.notify(para, conteudo, urgencia);
    },
  };

  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const acao = async (nome: string) => (await import(`@/lib/actions/emporio-${nome}`)) as Dado;
  const [Cx, Cat, Compras, Desp, Maq, Custos, Notas] = await Promise.all(
    ["caixa", "catalogo", "compras", "despesas", "maquinas-usadas", "maquinas-custos", "notas"].map(acao),
  );
  const { avisarFinanceiroDeContaLancada: avisar } = (await import("@/lib/emporio/aviso-de-conta-lancada")) as Dado;
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { idDoCentroDeSistema } = await import("@/lib/emporio/estrutura");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { dinheiro: reais } = await import("@/lib/emporio/historico");
  const { papelFiscal, papelFinanceiro, papelAdministrativo, TODAS_AS_CHAVES } = await import("./_emporio-papel");

  const ids: string[] = [];
  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  try {
    instalarPkiDeTeste(pki);
    const A = await montarMundo("AVI");
    ids.push(A.tenantId);
    const { owner, gestor, db } = A;
    const stamp = Date.now().toString(36);
    const mkUser = async (suf: string, extra: Dado): Promise<AtorDeTeste> => {
      const u = await P.user.create({
        data: { tenant_id: A.tenantId, name: `M286 ${suf}`, email: `m286-${suf}-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...extra },
      });
      return { id: u.id, role: "OPERADOR" };
    };
    const fin1 = await mkUser("fin1", papelFinanceiro());
    const fin2 = await mkUser("fin2", papelFinanceiro());
    const finFora = await mkUser("finfora", { ...papelFinanceiro(), active: false });
    const adm = await mkUser("adm", papelAdministrativo([...TODAS_AS_CHAVES]));
    const fiscal = await mkUser("fiscal", papelFiscal());
    const gerente = await mkUser("gerente", { emporio_role: "gerente_geral", emporio_only: true });
    const DOIS = [fin1.id, fin2.id].sort();
    // Financeiro ativo de outra conta: todo `DOIS` abaixo prova que ele fica de fora.
    const B = await montarMundo("AVO");
    ids.push(B.tenantId);
    await P.user.create({
      data: { tenant_id: B.tenantId, name: "M286 vizinho", email: `m286-viz-${stamp}@teste.local`, password_hash: "x", role: "OPERADOR", ...papelFinanceiro() },
    });

    const loja = await P.establishment.findUnique({ where: { id: A.L1 } });
    await P.emporioCompany.update({ where: { id: loja.company_id }, data: { document: DEST } });
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const banco = await Cx.criarContaAction(db, owner, { name: "Banco M286", company_id: loja.company_id });
    if (!banco.ok) throw new Error(`banco: ${JSON.stringify(banco)}`);
    const saldo = (await Cx.saldoInicialCaixaAction(db, owner, { bank_account_id: banco.data.id, amount: 100000 })) as Dado;
    if (!saldo.ok) throw new Error("saldo inicial");
    const hoje = data(new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()));
    const preco = (await Cat.definirPrecoAction(db, owner, { establishment_id: A.L1, presentation_id: A.produto.p, price: 40 })) as Dado;
    if (!preco.ok) throw new Error(`preço: ${JSON.stringify(preco)}`);

    const conta = (ator: AtorDeTeste, extra: Dado = {}) =>
      Desp.criarContaAvulsaAction(db, ator, {
        establishment_id: A.L1, description: "Frete do trator", amount: 1234.5, due_date: data("2027-03-10"), status: "pending",
        emporio_supplier_id: A.fornecedorId, cost_center_id: centro, ...extra,
      }) as Promise<Dado>;
    const compra = (ator: AtorDeTeste, payment: Dado, chave = chaveDeTeste("m286")) =>
      Compras.criarCompraAction(db, ator, {
        operation_key: chave, establishment_id: A.L1, supplier_id: A.fornecedorId, purchased_at: hoje, received: false,
        items: [{ emporio_product_id: A.produto.e, presentation_id: A.produto.p, quantity: 2, item_total: 50 }],
        payment,
      }) as Promise<Dado>;
    /** Uma chamada para cada Financeiro ativo, todas com a mesma frase. */
    const avisouOsDois = (frase: string) =>
      chamadas.length === 2 &&
      JSON.stringify(chamadas.map((c) => c.para.user_id).sort()) === JSON.stringify(DOIS) &&
      chamadas.every((c) => c.conteudo.pushBody === frase);
    const nomeFornecedor = "MAQ Fornecedor AVI";

    await rodar("1. o aviso", async () => {
      const guardadas: Chamada[] = [];
      const enviar = async (para: Dado, conteudo: Dado, urgencia: string) => {
        guardadas.push({ para, conteudo, urgencia });
      };
      const dados = { descricao: "Frete do trator", total: 1234.5, parcelas: 1 };

      await avisar(db, adm, dados, enviar);
      check("um por Financeiro ativo, o desativado fora", JSON.stringify(guardadas.map((c) => c.para.user_id).sort()) === JSON.stringify(DOIS) && !guardadas.some((c) => c.para.user_id === finFora.id), guardadas);
      const frase = `M286 adm lançou ${reais(1234.5)} a pagar: Frete do trator`;
      const c = guardadas[0];
      check(
        "digest, sem email, textos e endereço",
        !!c && c.urgencia === "digest" && c.conteudo.email === undefined && c.conteudo.pushTitle === "Conta a pagar lançada" &&
          c.conteudo.pushBody === frase && c.conteudo.pushUrl === "/emporio/financeiro/pagar" &&
          c.conteudo.whatsappText.startsWith(frase) && /https?:\/\/[^ ]+\/emporio\/financeiro\/pagar$/.test(c.conteudo.whatsappText),
        c,
      );

      guardadas.length = 0;
      await avisar(db, adm, { ...dados, parcelas: 3 }, enviar);
      check("em parcelas, diz quantas", guardadas[0]?.conteudo.pushBody === `${frase} em 3 parcelas`, guardadas[0]);

      for (const [quem, ator] of [["Financeiro", fin1], ["Dono", owner], ["Gerente geral", gerente]] as const) {
        guardadas.length = 0;
        await avisar(db, ator, dados, enviar);
        check(`${quem} lança e ninguém é avisado`, guardadas.length === 0, guardadas);
      }
      for (const [quem, ator] of [["Gestor", gestor], ["Vendedor com a chave", A.vendComChave], ["Fiscal", fiscal]] as const) {
        guardadas.length = 0;
        await avisar(db, ator, dados, enviar);
        check(`${quem} lança e os dois são avisados`, guardadas.length === 2, guardadas);
      }

      let tentativas = 0;
      let lancou = false;
      try {
        await avisar(db, adm, dados, async () => {
          tentativas += 1;
          throw new Error("envio quebrado");
        });
        await avisar({ user: { findFirst: async () => { throw new Error("banco fora"); } } }, adm, dados, enviar);
      } catch {
        lancou = true;
      }
      check("envio ou banco quebrado não derruba, e tenta o segundo", !lancou && tentativas === 2, { lancou, tentativas });

      let iniciados = 0;
      const travado = () => {
        iniciados += 1;
        return new Promise<void>(() => {});
      };
      const inicio = Date.now();
      const voltou = await Promise.race([
        avisar(db, adm, dados, travado, 300).then(() => true),
        new Promise((r) => setTimeout(() => r(false), 3000)),
      ]);
      check("envio que nunca responde não prende o lançamento, e os dois são tentados", voltou === true && iniciados === 2, { voltou, iniciados, ms: Date.now() - inicio });
    });

    await rodar("2. pelas actions", async () => {
      chamadas.length = 0;
      const a = await conta(adm);
      check("conta avulsa pendente do Administrativo avisa", a.ok && avisouOsDois(`M286 adm lançou ${reais(1234.5)} a pagar: Frete do trator`), chamadas);

      chamadas.length = 0;
      const doFin = await conta(fin1);
      const paga = await conta(gestor, { status: "paid", paid_at: hoje, from: { bank_account_id: banco.data.id }, confirmar_saldo_negativo: true });
      check("conta do Financeiro e conta paga pelo Gestor não avisam", doFin.ok && paga.ok && chamadas.length === 0, { doFin, paga, chamadas });

      chamadas.length = 0;
      const chave = chaveDeTeste("m286");
      const aPrazo = { kind: "a_prazo", due_date: data("2027-03-15") };
      const c1 = await compra(adm, aPrazo, chave);
      check("compra a prazo avisa com o fornecedor", c1.ok && avisouOsDois(`M286 adm lançou ${reais(50)} a pagar: ${nomeFornecedor}`), { c1, chamadas });
      chamadas.length = 0;
      const c2 = await compra(adm, aPrazo, chave);
      check("repetir a operation_key devolve a mesma e não avisa", c2.ok && c2.data.replayed === true && c2.data.id === c1.data.id && chamadas.length === 0, { c2, chamadas });

      chamadas.length = 0;
      const entrada = await compra(gestor, {
        kind: "parcelada", down_payment: 10, installments: [{ due_date: data("2027-03-10"), amount: 40 }], paid_from: { bank_account_id: banco.data.id },
      });
      check("compra com entrada avisa só o que ficou a pagar", entrada.ok && avisouOsDois(`MAQ gestor lançou ${reais(40)} a pagar: ${nomeFornecedor}`), { entrada, chamadas });

      chamadas.length = 0;
      const aVista = await compra(gestor, { kind: "a_vista", paid_from: { bank_account_id: banco.data.id } });
      check("compra à vista não avisa", aVista.ok && chamadas.length === 0, { aVista, chamadas });

      const importar = async (numero: number, itens: number) => {
        const xml = montarNfeXml({
          emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M286 Ltda", ie: "123456789" },
          destinatario: { cnpj: DEST },
          numero,
          itens: Array.from({ length: itens }, (_, i) => ({ codigo: `S${numero}${i}`, cfop: "5102", valor: 1000, quantidade: "2.0000" })),
          assinar: assinarCom(pki.emitente),
        }).xml;
        await resetLoginRateLimit("emporio-nfe", adm.id);
        const r = (await Notas.importarNotaAction(db, adm, { file_name: `n${numero}.xml`, content: xml })) as Dado;
        if (!r.ok) throw new Error(`importar: ${JSON.stringify(r)}`);
        return r;
      };
      const nota = await importar(8601, 1);
      const lancar = () =>
        Notas.lancarNotaAction(db, adm, nota.data.id, {
          establishment_id: A.L1, purchased_at: hoje, received: true,
          items: [{ item_number: 1, destination: "mercadoria", emporio_product_id: A.produto.e, presentation_id: A.produto.p }],
          payment: {
            kind: "parcelas",
            installments: [
              { due_date: data("2027-03-10"), amount: 3 },
              { due_date: data("2027-04-10"), amount: 3 },
              { due_date: data("2027-05-10"), amount: 4 },
            ],
          },
        }) as Promise<Dado>;
      chamadas.length = 0;
      const l = await lancar();
      check(
        "nota em três parcelas: um aviso por Financeiro, com o total",
        l.ok && chamadas.length === 2 && chamadas.every((c) => c.conteudo.pushBody.startsWith(`M286 adm lançou ${reais(10)} a pagar: `) && c.conteudo.pushBody.endsWith(" em 3 parcelas") && c.conteudo.pushBody.includes("Fornecedor Ficticio M286")),
        { l, chamadas },
      );
      chamadas.length = 0;
      const de_novo = await lancar();
      check("lançar a mesma nota de novo não avisa", !de_novo.ok && chamadas.length === 0, { de_novo, chamadas });

      const mista = await importar(8602, 2);
      chamadas.length = 0;
      const lm = (await Notas.lancarNotaAction(db, adm, mista.data.id, {
        establishment_id: A.L1, purchased_at: hoje, received: true, cost_center_id: centro,
        items: [
          { item_number: 1, destination: "mercadoria", emporio_product_id: A.produto.e, presentation_id: A.produto.p },
          { item_number: 2, destination: "despesa", consumption_class: null },
        ],
        payment: { kind: "parcelas", installments: [{ due_date: data("2027-03-10"), amount: 12 }, { due_date: data("2027-04-10"), amount: 8 }] },
      })) as Dado;
      check(
        "nota com mercadoria e despesa: um aviso só, com a soma das duas",
        lm.ok && chamadas.length === 2 && chamadas.every((c) => c.conteudo.pushBody.startsWith(`M286 adm lançou ${reais(20)} a pagar: `) && c.conteudo.pushBody.endsWith(" em 2 parcelas")),
        { lm, chamadas },
      );
    });

    await rodar("3. a ficha de máquina", async () => {
      const chave = chaveDeTeste("maq");
      const criar = () =>
        Maq.criarMaquinaAction(db, adm, {
          operation_key: chave, establishment_id: A.L1, machine_type: "trator", brand: "MF", model: "275", year: 2010,
          entry_mode: "purchase",
          purchase: { supplier_id: A.fornecedorId, purchased_at: hoje, received: true, item_total: 30000, payment: { kind: "a_prazo", due_date: data("2027-03-15") } },
        }) as Promise<Dado>;
      chamadas.length = 0;
      const m = await criar();
      check("máquina comprada a prazo avisa", m.ok && avisouOsDois(`M286 adm lançou ${reais(30000)} a pagar: ${nomeFornecedor}`), { m, chamadas });
      chamadas.length = 0;
      const m2 = await criar();
      check("repetir a máquina não avisa", m2.ok && m2.data.replayed === true && chamadas.length === 0, { m2, chamadas });
      if (!m.ok) return;

      const chaveCusto = chaveDeTeste("sv");
      const custo = () =>
        Custos.lancarCustoAction(db, adm, m.data.id, {
          operation_key: chaveCusto, kind: "servico", description: "Retífica do motor", supplier_id: A.fornecedorId, amount: 1200, due_date: hoje,
        }) as Promise<Dado>;
      chamadas.length = 0;
      const s = await custo();
      check("serviço na ficha avisa", s.ok && avisouOsDois(`M286 adm lançou ${reais(1200)} a pagar: Retífica do motor`), { s, chamadas });
      chamadas.length = 0;
      const s2 = await custo();
      check("repetir o custo não avisa", s2.ok && chamadas.length === 0, { s2, chamadas });

      chamadas.length = 0;
      const peca = (await Custos.lancarCustoAction(db, adm, m.data.id, {
        operation_key: chaveDeTeste("pc"), kind: "peca_estoque", product_id: A.produto.e, quantity: 1,
      })) as Dado;
      check("peça do estoque não cria conta e não avisa", peca.ok && chamadas.length === 0, { peca, chamadas });
    });

    await rodar("4. a lista diz quem lançou", async () => {
      const semAutor = await conta(owner, { description: "Sem autor" });
      const doAdm = await conta(adm, { description: "Do Administrativo" });
      if (!semAutor.ok || !doAdm.ok) throw new Error(`contas: ${JSON.stringify([semAutor, doAdm])}`);
      await P.financialEntry.update({ where: { id: semAutor.data.entry.entry_id }, data: { created_by_user_id: null } });
      const lista = (await Desp.listarContasAPagarAction(db, fin1, { limit: 200 })) as Dado;
      const nome = (id: string) => lista.data.find((c: Dado) => c.entry_id === id)?.created_by_name;
      check("nome de quem lançou", nome(doAdm.data.entry.entry_id) === "M286 adm", nome(doAdm.data.entry.entry_id));
      check("sem autor dá nulo", nome(semAutor.data.entry.entry_id) === null, nome(semAutor.data.entry.entry_id));

      const daCompra = (id: string) => lista.data.filter((c: Dado) => c.purchase_id === id).map((c: Dado) => c.created_by_name) as (string | null)[];
      const doPapel = await P.emporioPurchase.findMany({ where: { tenant_id: A.tenantId, created_by_user_id: adm.id, canceled_at: null }, select: { id: true } });
      const daNota = await P.emporioReceivedInvoice.findMany({ where: { tenant_id: A.tenantId, status: "lancada", purchase_id: { not: null } }, select: { purchase_id: true } });
      const nomes = (doPapel as Dado[]).flatMap((c) => daCompra(c.id));
      check("compra: nome de quem lançou em todas as parcelas", nomes.length > 0 && nomes.every((n) => n === "M286 adm"), nomes);
      const nomesDaNota = (daNota as Dado[]).flatMap((n) => daCompra(n.purchase_id));
      check("nota de mercadoria: nome de quem lançou em todas as parcelas", nomesDaNota.length >= 5 && nomesDaNota.every((n) => n === "M286 adm"), nomesDaNota);
      check("compra do Gestor leva o nome do Gestor", lista.data.some((c: Dado) => c.origin === "compra" && c.created_by_name === "MAQ gestor"));
    });
  } finally {
    desinstalarPkiDeTeste();
    for (const id of ids) await limparMundo(id);
  }
}

main()
  .catch((e) => {
    console.error(e);
    falhas += 1;
  })
  .finally(() => {
    console.log(falhas === 0 ? "\nM286 (Módulo 39): tudo passou" : `\nM286 (Módulo 39): ${falhas} falha(s)`);
    process.exit(falhas === 0 ? 0 : 1);
  });
