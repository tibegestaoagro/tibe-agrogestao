import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M304: Módulo 39 (Empório), tipo de produto, Q717 a Q723 e Q726: uso, contagem e estoque do material.
 * Roda: `npm run test:m304` (precisa do `openssl` e do Redis local). Escrita da spec e do plano (D7 a D9, D11).
 *
 * 1 registrar uso; 2 recusas; 3 papel; 4 contagem; 5 estoque inicial; 6 saldo por tipo;
 * 7 compras do material; 8 corrida; 9 o dinheiro não muda.
 */

import { assinarCom, cnpjDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, montarNfeXml } from "./_nfe-de-teste";
import { vincularTodas } from "./_emporio-papel";
import { abrirTurnoDeTeste } from "./_emporio-turno";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🧻 M304: Módulo 39 (Empório): uso, contagem e estoque do material de uso e consumo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const EMIT = cnpjDeTeste("11223304");
const OUTRA_CA = cnpjDeTeste("99887704");
const DEST = cnpjDeTeste("55667704");
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
const j = (x: unknown) => JSON.stringify(x)?.slice(0, 500);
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
  const Est: Dado = await import("@/lib/actions/emporio-estoque");
  const Res: Dado = await import("@/lib/actions/emporio-estoque-resultado");
  const Quadro: Dado = await import("@/lib/actions/emporio-resultado");
  const Dre: Dado = await import("@/lib/actions/emporio-dre");
  const Esc: Dado = await import("@/lib/actions/emporio-custo-escopo");
  const Eq: Dado = await import("@/lib/actions/emporio-equipe");
  const Vendas: Dado = await import("@/lib/actions/emporio-vendas");
  const Caixa: Dado = await import("@/lib/actions/emporio-caixa");
  const { garantirConsumidorFinal } = await import("@/lib/actions/emporio-clientes");
  const { withBearer } = await import("./_escopo-de-requisicao");
  const P = prisma as Dado;

  // caminho em variável: módulo que ainda não existe reprova só a própria seção
  const carregar = async (caminho: string): Promise<Dado> => {
    try {
      return await import(caminho);
    } catch {
      return null;
    }
  };
  const Mat = await carregar("@/lib/actions/emporio-material");
  const rotaUso = await carregar("@/app/api/v1/emporio/stock/usage/route");
  const rotaPerda = await carregar("@/app/api/v1/emporio/stock/loss/route");
  const rotaCompras = await carregar("@/app/api/v1/emporio/products/[id]/material-purchases/route");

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
  const lista = (d: Dado): Dado[] => (Array.isArray(d) ? d : (d?.lines ?? d?.linhas ?? []));

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(EMIT, OUTRA_CA);
  const usuarios: string[] = [];
  const hoje = hojeEmBrasilia();
  const mes = hoje.slice(0, 7);
  const VENCE = new Date(new Date(`${hoje}T00:00:00.000Z`).getTime() + 60 * DIA);
  // datas relativas a hoje: a janela de 12 meses e a ordem não podem vencer com o calendário
  const mesesAtras = (n: number) => {
    const [a, m] = hoje.split("-").map(Number);
    return new Date(Date.UTC(a, m - 1 - n, 15, 12)).toISOString().slice(0, 10);
  };

  try {
    instalarPkiDeTeste(pki);
    const t = await prisma.tenant.create({
      data: { name: `M304 ${stamp}`, document: `M304${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M304", document: DEST } });
    // a loja nasce pela action, que cria o caixa (o turno da venda precisa dele)
    const mkLoja = async (name: string, extra: Dado = {}) => {
      const dono0 = await prisma.user.findFirst({ where: { tenant_id: t.id } });
      const ator0 = { id: (dono0?.id ?? "fixture") as string, role: "OWNER" as const };
      const r = await cat.criarEstabelecimentoAction(db, ator0, { name, kind: "ponto_venda", company_id: empresa.id });
      if (!r.ok) throw new Error(`loja ${name}: ${j(r)}`);
      await P.establishment.update({ where: { id: r.data.id }, data: { company_id: empresa.id, ...extra } });
      return r.data.id as string;
    };
    const categoria = await prisma.productCategory.create({ data: { tenant_id: t.id, name: "Categoria M304" } });
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;

    const bcrypt = (await import("bcryptjs")).default;
    const hash = await bcrypt.hash("Senha-m304-teste", 4);
    const mkUsuario = async (rotulo: string, dados: Dado) => {
      const u = await P.user.create({
        data: { tenant_id: t.id, name: `M304 ${rotulo}`, email: `m304-${rotulo}-${stamp}@teste.local`, password_hash: hash, ...dados },
      });
      usuarios.push(u.id);
      return { id: u.id as string, role: u.role as "OWNER" | "OPERADOR", email: u.email as string };
    };
    const emp = (emporio_role: string, emporio_keys: string[] = []) => ({ role: "OPERADOR", emporio_only: true, emporio_role, emporio_keys });
    const dono = await mkUsuario("dono", { role: "OWNER" });
    const L1 = await mkLoja("Loja Um M304");
    const L2 = await mkLoja("Loja Dois M304", { allow_negative_stock: true });
    const gerente = await mkUsuario("gerente", emp("gerente_geral"));
    const gestor = await mkUsuario("gestor", emp("gestor"));
    const vendSem = await mkUsuario("vend-sem", emp("vendedor", ["contagem", "perda"]));
    const vendCom = await mkUsuario("vend-com", emp("vendedor", ["registrar_uso"]));
    const admCom = await mkUsuario("adm-com", emp("administrativo", ["registrar_uso"]));
    const admSem = await mkUsuario("adm-sem", emp("administrativo"));
    // chave gravada direto: quem recusa é o papel
    const caixa = await mkUsuario("caixa", emp("caixa", ["registrar_uso"]));
    const financeiro = await mkUsuario("fin", emp("financeiro", ["registrar_uso"]));
    const fiscal = await mkUsuario("fiscal", emp("fiscal", ["registrar_uso"]));
    await vincularTodas(P, t.id, [gestor.id, vendSem.id, vendCom.id, caixa.id], [L1]);

    // outra conta, com um material e uma mercadoria: nada dela pode ser usado nem lido daqui
    const outra = await prisma.tenant.create({
      data: { name: `M304 outra ${stamp}`, document: `M304B${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(outra.id);
    await prisma.tenantProfile.create({ data: { tenant_id: outra.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: outra.id, feature_key: "emporio", enabled: true } });
    const dbOutra = prismaForTenant(outra.id) as Dado;
    await runSerializableTenantTransaction(dbOutra, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const catOutra = await prisma.productCategory.create({ data: { tenant_id: outra.id, name: "Categoria M304 outra" } });
    const donoOutra = await mkUsuario("outra", { role: "OWNER", tenant_id: outra.id });
    const daOutra = async (name: string, kind: "venda" | "uso_consumo") => {
      const r = await cat.criarProdutoEmporioAction(dbOutra, donoOutra, { name, category_id: catOutra.id, base_unit: "unidade" });
      if (!r.ok) throw new Error(`produto ${name}: ${j(r)}`);
      await P.emporioProduct.update({ where: { id: r.data.id }, data: { kind, is_supply: kind !== "venda" } });
      const g = await P.emporioProduct.findFirst({ where: { id: r.data.id } });
      return { id: r.data.id as string, product_id: g.product_id as string, name };
    };
    const matOutra = await daOutra("Material de outra conta M304", "uso_consumo");
    const vendaOutra = await daOutra("Revenda de outra conta M304", "venda");

    let np = 0;
    /** `tipo` é gravado direto no banco: a fixture não depende do catálogo (T3). */
    const mkProduto = async (rotulo: string, tipo: "venda" | "materia_prima" | "uso_consumo", base_unit = "unidade") => {
      const name = `${rotulo} M304 ${(np += 1)}`;
      const r = await cat.criarProdutoEmporioAction(db, dono, { name, category_id: categoria.id, base_unit });
      if (!r.ok) throw new Error(`produto ${name}: ${j(r)}`);
      await P.emporioProduct.update({ where: { id: r.data.id }, data: { kind: tipo, is_supply: tipo !== "venda" } });
      const gravado = await P.emporioProduct.findFirst({ where: { id: r.data.id } });
      return { id: r.data.id as string, product_id: gravado.product_id as string, name };
    };
    type Prod = Awaited<ReturnType<typeof mkProduto>>;

    const movs = async (prod: Prod, loja = L1) =>
      (await P.stockMovement.findMany({ where: { tenant_id: t.id, product_id: prod.product_id, establishment_id: loja, canceled_at: null }, orderBy: { created_at: "asc" } })) as Dado[];
    const ENTRA = new Set(["implantacao", "compra", "ajuste"]);
    // o ajuste grava a diferença sem sinal: o sentido vem do saldo de antes e de depois
    const delta = (m: Dado) =>
      m.previous_balance !== null && m.corrected_balance !== null
        ? num(m.corrected_balance) - num(m.previous_balance)
        : (ENTRA.has(m.movement_type) ? 1 : -1) * num(m.quantity);
    const saldo = async (prod: Prod, loja = L1) =>
      Math.round((await movs(prod, loja)).reduce((s, m) => s + delta(m), 0) * 1000) / 1000;
    const abastecer = (prod: Prod, q: number, loja = L1) =>
      P.stockMovement.create({ data: { tenant_id: t.id, product_id: prod.product_id, establishment_id: loja, movement_type: "implantacao", quantity: q, occurred_at: new Date() } });
    const usar = (ator: Dado, prod: Prod, quantity: number, extra: Dado = {}) =>
      agir(Est, "registrarUsoAction", db, ator, { establishment_id: L1, emporio_product_id: prod.id, base_unit: "unidade", quantity, ...extra });
    const contarEstoque = (prod: Prod, loose_qty: number, reason = "conferência") =>
      agir(Est, "registrarContagemAction", db, dono, { establishment_id: L1, emporio_product_id: prod.id, loose_qty, reason });

    // mercadoria com valor, custo e uma venda: sem isso, "o dinheiro não mudou" compararia zeros
    const V = await mkProduto("Revenda", "venda");
    const MP = await mkProduto("Materia", "materia_prima");
    const ap = await cat.criarApresentacaoAction(db, dono, V.id, { name: "Unidade", base_qty: 1, is_sealed_package: false });
    if (!ap.ok) throw new Error(`apresentação: ${j(ap)}`);
    await cat.definirPrecoAction(db, dono, { establishment_id: L1, presentation_id: ap.data.id, price: 10 });
    for (const p of [V, MP]) {
      const r = await Est.implantarEstoqueAction(db, dono, { establishment_id: L1, emporio_product_id: p.id, sealed: [], loose_qty: 100, unit_cost: 4 });
      if (!r.ok) throw new Error(`implantar: ${j(r)}`);
    }
    await abrirTurnoDeTeste(db, dono as Dado, L1);
    const conta = await Caixa.criarContaAction(db, dono, { name: "Conta M304", bank: "Banco", company_id: empresa.id });
    if (!conta.ok) throw new Error(`conta: ${j(conta)}`);
    const consumidor = (await garantirConsumidorFinal(db)).id as string;
    const venda = await Vendas.venderAction(db, dono, {
      operation_key: `m304-v-${stamp}`,
      establishment_id: L1,
      customer_id: consumidor,
      items: [{ emporio_product_id: V.id, presentation_id: ap.data.id, quantity: 5 }],
      payments: [{ kind: "dinheiro", amount: 50 }],
    });
    if (!venda.ok) throw new Error(`venda: ${j(venda)}`);

    /** Todas as leituras de dinheiro da mesma loja, número por número (Review Focus 5). */
    const dinheiro = async () => {
      const leituras: [string, Dado][] = [
        ["saldo da loja", await agir(Est, "saldoDaLojaAction", db, dono, L1)],
        ["estoque consolidado", await agir(Est, "estoqueConsolidadoAction", db, dono)],
        ["Estoque e resultado", await agir(Res, "lerEstoqueDoPeriodoAction", db, dono, { from: hoje, to: hoje })],
        ["quadro do Resultado", await agir(Quadro, "resultadoDaLojaAction", db, dono, { establishment_id: L1, month: mes })],
        ["DRE competência", await agir(Dre, "lerDreAction", db, dono, { scope: "consolidada", regime: "competencia", from: mes, to: mes })],
        ["DRE caixa", await agir(Dre, "lerDreAction", db, dono, { scope: "consolidada", regime: "caixa", from: mes, to: mes })],
        ["prévia do custo", await agir(Esc, "lerEscopoDoCustoAction", db, dono)],
      ];
      return leituras.map(([nome, r]) => {
        if (!r.ok) throw new Error(`${nome}: ${j(r)}`);
        return [nome, JSON.stringify(r.data)] as const;
      });
    };
    const diferentes = (a: readonly (readonly [string, string])[], b: readonly (readonly [string, string])[]) =>
      a.filter(([, v], i) => v !== b[i][1]).map(([n]) => n);
    const dinheiroAntes = await dinheiro();
    check("(fixture) as leituras de dinheiro são estáveis", diferentes(dinheiroAntes, await dinheiro()).length === 0);

    const token = async (email: string) => {
      const rotaTok = await import("@/app/api/v1/auth/token/route");
      const res = await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "Senha-m304-teste" }),
      }));
      return String(((await res.json()) as Dado)?.data?.access_token ?? "");
    };
    const tokDono = await token(dono.email);
    const post = async (rota: Dado, corpo: unknown, tok = tokDono) => {
      if (!rota?.POST) return { status: 0, corpo: { rota_ausente: true } as Dado };
      const req = new Request("http://localhost/api/v1/emporio/stock/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
      const res = await withBearer(tok, (): Promise<Response> => rota.POST(req));
      return { status: res.status, corpo: (await res.json()) as Dado };
    };

    // 1 -------------------------------------------------------------------------------------------------------
    await secao("1. registrar uso baixa o saldo, sem custo, e vai para o Histórico (Q717)", async () => {
      const M = await mkProduto("Papel", "uso_consumo");
      await abastecer(M, 10);
      const r = await usar(dono, M, 3, { notes: "limpeza do balcao" });
      check("devolve a linha de saldo: 7, do tipo uso_consumo", r.ok === true && r.data?.total_qty === 7 && r.data.kind === "uso_consumo", j(r));
      const m = (await movs(M)).filter((x) => x.movement_type === "utilizacao");
      check("grava uma utilizacao de 3", m.length === 1 && num(m[0].quantity) === 3 && (await saldo(M)) === 7, j(m));
      check(
        "sem custo, sem estado de embalagem e sem embalagem, por quem registrou",
        m.length === 1 && m[0].unit_cost === null && m[0].package_state === null && m[0].presentation_id === null && m[0].recorded_by_user_id === dono.id && m[0].notes === "limpeza do balcao",
        j(m[0]),
      );
      check("com a data de agora", m.length === 1 && Math.abs(m[0].occurred_at.getTime() - Date.now()) < 5 * 60_000, j(m[0]?.occurred_at));
      const h = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: "estoque.uso" } })) as Dado[];
      const frase = String(h[0]?.summary ?? "");
      check(
        "o Histórico diz a quantidade, o material, a loja e a observação",
        h.length === 1 && frase.startsWith("Registrou uso de 3") && frase.includes(`de ${M.name} na Loja Um M304`) && frase.endsWith(": limpeza do balcao"),
        frase,
      );

      const perda = await post(rotaPerda, { establishment_id: L1, emporio_product_id: V.id, base_unit: "unidade", quantity: 1, reason: "avaria" });
      const uso = await post(rotaUso, { establishment_id: L1, emporio_product_id: M.id, base_unit: "unidade", quantity: 2 });
      check("POST stock/usage responde como a perda, com a linha de saldo", uso.status === perda.status && uso.corpo.data?.total_qty === 5, j([perda.status, uso]));
      const ruim = await post(rotaUso, { establishment_id: L1, emporio_product_id: M.id, base_unit: "unidade", quantity: 0 });
      check("pela rota, quantidade zero: 422 em quantity", ruim.status === 422 && ruim.corpo.error?.field === "quantity", j(ruim));
    });

    // 2 -------------------------------------------------------------------------------------------------------
    await secao("2. as recusas do uso (Q717, Review Focus 7)", async () => {
      const M = await mkProduto("Copo", "uso_consumo");
      const ML = await mkProduto("Alcool", "uso_consumo", "litro");
      await abastecer(M, 2);
      await abastecer(ML, 5);
      for (const [rotulo, prod] of [["produto de venda", V], ["matéria-prima", MP]] as const) {
        const antes = (await movs(prod)).length;
        const r = await usar(dono, prod, 1);
        check(
          `${rotulo}: 422 NAO_E_USO_E_CONSUMO no produto`,
          r.ok === false && r.status === 422 && r.code === "NAO_E_USO_E_CONSUMO" && r.field === "emporio_product_id" &&
            r.message === "Registrar uso é só para material de uso e consumo. Para este produto, use Registrar perda.",
          j(r),
        );
        check(`${rotulo}: nada gravado`, r.code === "NAO_E_USO_E_CONSUMO" && (await movs(prod)).length === antes);
      }
      for (const q of [0, -1, 1.5]) {
        const r = await usar(dono, M, q);
        check(`quantidade ${q} em unidade: 422 em quantity, sem gravar`, r.ok === false && r.status === 422 && r.field === "quantity" && (await saldo(M)) === 2, j(r));
      }
      const litro = await usar(dono, ML, 1.5, { base_unit: "litro" });
      check("em litro, 1,5 passa", litro.ok === true && (await saldo(ML)) === 3.5, j(litro));
      const falta = await usar(dono, M, 5);
      check(
        "saldo insuficiente: 409 com o que há e o que se pede",
        falta.ok === false && falta.status === 409 && falta.code === "INSUFFICIENT_STOCK" && falta.field === "quantity" &&
          /^Saldo insuficiente para esse uso: há 2( [^\d]+?)? e o uso é de 5( [^\d]+?)?\.$/.test(String(falta.message)),
        j(falta),
      );
      check("e o saldo segue 2", falta.code === "INSUFFICIENT_STOCK" && (await saldo(M)) === 2);
      const negativa = await usar(dono, M, 5, { establishment_id: L2 });
      check("loja que permite estoque negativo aceita e fica -5", negativa.ok === true && (await saldo(M, L2)) === -5, j(negativa));

      const longa = await usar(dono, M, 1, { notes: "a".repeat(201) });
      check("observação de 201 caracteres: 422 em notes", longa.ok === false && longa.status === 422 && longa.field === "notes", j(longa));
      const exata = await usar(dono, M, 1, { notes: "a".repeat(200) });
      check("com 200 passa", exata.ok === true, j(exata));

      const unidadeErrada = await usar(dono, M, 1, { base_unit: "litro" });
      const controle = await agir(Est, "registrarPerdaAction", db, dono, { establishment_id: L1, emporio_product_id: V.id, quantity: 1, reason: "avaria", base_unit: "litro" });
      const resumo = (r: Dado) => JSON.stringify([r.ok, r.status, r.code, r.field]);
      check("unidade da tela diferente: a mesma recusa da perda", controle.ok === false && resumo(unidadeErrada) === resumo(controle), j([controle, unidadeErrada]));
    });

    await secao("2b. material de outra conta e material arquivado", async () => {
      const antes = await P.stockMovement.count({ where: { tenant_id: { in: [t.id, outra.id] } } });
      const perda = await agir(Est, "registrarPerdaAction", db, dono, { establishment_id: L1, emporio_product_id: vendaOutra.id, quantity: 1, reason: "avaria" });
      const uso = await usar(dono, matOutra, 1);
      check(
        "material de outra conta: a recusa que a perda dá a produto alheio, sem gravar",
        perda.ok === false && uso.ok === false && uso.status === perda.status && uso.code === perda.code &&
          (await P.stockMovement.count({ where: { tenant_id: { in: [t.id, outra.id] } } })) === antes,
        j([perda, uso]),
      );
      // D7 não diz o que o uso faz com material arquivado: o resultado é só mostrado
      const M = await mkProduto("Arquivado", "uso_consumo");
      await abastecer(M, 3);
      const arq = await agir(cat, "arquivarProdutoEmporioAction", db, dono, M.id, true);
      const r = await usar(dono, M, 1);
      console.log(`  (sem regra) uso de material arquivado: arquivar ${arq.ok ? "ok" : arq.code}; uso ${r.ok ? "aceito" : `recusado: ${r.status} ${r.code} ${r.message}`}; saldo ${await saldo(M)}`);
    });

    // 3 -------------------------------------------------------------------------------------------------------
    await secao("3. quem registra o uso (Q721, Review Focus 6)", async () => {
      const M = await mkProduto("Sabao", "uso_consumo");
      await abastecer(M, 20);
      for (const [nome, ator] of [["Dono", dono], ["Gerente geral", gerente], ["Gestor na loja dele", gestor], ["Vendedor com a chave", vendCom], ["Administrativo com a chave", admCom]] as const) {
        const r = await usar(ator, M, 1);
        check(`${nome}: passa`, r.ok === true, j(r));
      }
      for (const [nome, ator] of [["Vendedor sem a chave", vendSem], ["Administrativo sem a chave", admSem], ["Caixa", caixa], ["Financeiro", financeiro], ["Fiscal", fiscal]] as const) {
        const r = await usar(ator, M, 1);
        check(`${nome}: 403`, r.ok === false && r.status === 403, j(r));
      }
      const foraDaLoja = await usar(gestor, M, 1, { establishment_id: L2 });
      check("Gestor em loja que não é dele: recusado", foraDaLoja.ok === false && [403, 404].includes(foraDaLoja.status), j(foraDaLoja));
      check("só os cinco que podem baixaram o saldo (20 - 5)", (await saldo(M)) === 15, j(await saldo(M)));

      const r = await agir(Eq, "alterarMembroAction", db, dono, vendSem.id, { emporio_role: "vendedor", establishment_ids: [L1], emporio_keys: ["registrar_uso"] });
      const u = await P.user.findFirst({ where: { id: vendSem.id } });
      check("a Equipe grava a chave registrar_uso", r.ok === true && u.emporio_keys.includes("registrar_uso"), j(r));
    });

    // 4 -------------------------------------------------------------------------------------------------------
    await secao("4. contagem (Q718)", async () => {
      const M = await mkProduto("Pano", "uso_consumo");
      await abastecer(M, 10);
      // um custo velho no estoque não pode passar para a contagem
      await P.stockMovement.updateMany({ where: { tenant_id: t.id, product_id: M.product_id }, data: { unit_cost: 7 } });
      const menos = await contarEstoque(M, 6, "acabou");
      const u = (await movs(M)).filter((m) => m.movement_type === "utilizacao");
      check("para menos: utilizacao de 4 com o motivo", menos.ok === true && u.length === 1 && num(u[0].quantity) === 4 && u[0].notes === "Contagem: acabou", j([menos, u]));
      check(
        "sem saldo de antes e de depois, sem custo, e o saldo é o contado",
        u.length === 1 && u[0].previous_balance === null && u[0].corrected_balance === null && u[0].unit_cost === null && (await saldo(M)) === 6,
        j(u[0]),
      );
      check("nenhum ajuste na contagem para menos", menos.ok === true && (await movs(M)).every((m) => m.movement_type !== "ajuste"));
      const mais = await contarEstoque(M, 9, "achou uma caixa");
      const a = (await movs(M)).filter((m) => m.movement_type === "ajuste");
      check("para mais: continua ajuste, de 6 para 9", mais.ok === true && a.length === 1 && num(a[0].quantity) === 3 && num(a[0].previous_balance) === 6 && num(a[0].corrected_balance) === 9, j(a));

      check("o ajuste para mais não leva custo", mais.ok === true && a.length === 1 && a[0].unit_cost === null, j(a.map((x) => x.unit_cost)));

      for (const [rotulo, tipo] of [["venda", "venda"], ["matéria-prima", "materia_prima"]] as const) {
        const X = await mkProduto("Contado", tipo);
        await abastecer(X, 10);
        const r1 = await contarEstoque(X, 6);
        const r2 = await contarEstoque(X, 9);
        const tipos = (await movs(X)).map((m) => m.movement_type).join(",");
        check(`${rotulo}: ajuste nos dois sentidos, como antes`, r1.ok === true && r2.ok === true && tipos === "implantacao,ajuste,ajuste", j([tipos, r1.message, r2.message]));
      }
    });

    // 5 -------------------------------------------------------------------------------------------------------
    await secao("5. estoque inicial do material não grava custo (Q726)", async () => {
      const M = await mkProduto("Balde", "uso_consumo");
      const r = await agir(Est, "implantarEstoqueAction", db, dono, { establishment_id: L1, emporio_product_id: M.id, sealed: [], loose_qty: 8, unit_cost: 9 });
      const m = await movs(M);
      check("entra a quantidade, com custo nulo mesmo enviado", r.ok === true && m.length === 1 && num(m[0].quantity) === 8 && m[0].unit_cost === null, j([r, m]));
      const semCusto = await mkProduto("Rodo", "uso_consumo");
      const r2 = await agir(Est, "implantarEstoqueAction", db, dono, { establishment_id: L1, emporio_product_id: semCusto.id, sealed: [], loose_qty: 2 });
      check("e sem custo nenhum também passa", r2.ok === true && (await saldo(semCusto)) === 2, j(r2));
    });

    // 6 -------------------------------------------------------------------------------------------------------
    await secao("6. o estoque que cada leitura devolve (Q720)", async () => {
      const M = await mkProduto("Vassoura", "uso_consumo");
      await abastecer(M, 4);
      // um custo velho no movimento não pode virar valor
      await P.stockMovement.updateMany({ where: { tenant_id: t.id, product_id: M.product_id }, data: { unit_cost: 7 } });
      const ids = (r: Dado) => lista(r.data).map((l) => l.emporio_product_id);
      const leituras: [string, (o?: Dado) => Promise<Dado>][] = [
        ["saldo da loja", (o) => agir(Est, "saldoDaLojaAction", db, dono, L1, ...(o ? [o] : []))],
        ["consolidado", (o) => agir(Est, "estoqueConsolidadoAction", db, dono, ...(o ? [o] : []))],
      ];
      for (const [nome, ler] of leituras) {
        const padrao = await ler();
        check(`${nome} sem tipo: traz a mercadoria e a matéria-prima, e nenhum material`, padrao.ok === true && ids(padrao).includes(V.id) && ids(padrao).includes(MP.id) && !ids(padrao).includes(M.id), j(ids(padrao)));
        const comValor = await ler({ tipo: "com_valor" });
        check(`${nome} com tipo com_valor: igual ao padrão`, comValor.ok === true && !ids(comValor).includes(M.id) && JSON.stringify(comValor.data) === JSON.stringify(padrao.data));
        const uso = await ler({ tipo: "uso_consumo" });
        const linha = lista(uso.data).find((l) => l.emporio_product_id === M.id);
        check(`${nome} com uso_consumo: só material`, uso.ok === true && !!linha && !ids(uso).includes(V.id) && !ids(uso).includes(MP.id) && lista(uso.data).every((l) => l.kind === "uso_consumo"), j(lista(uso.data).map((l) => l.kind)));
        check(
          `${nome}: saldo 4, sem custo, sem valor e sem contar como "sem custo"`,
          linha?.total_qty === 4 && linha.average_cost == null && linha.stock_value == null && !linha.no_cost_stores,
          j(linha),
        );
        const kinds = lista(padrao.data).filter((l) => l.emporio_product_id === V.id || l.emporio_product_id === MP.id).map((l) => l.kind);
        check(`${nome}: a linha dos outros diz o tipo`, kinds.includes("venda") && kinds.includes("materia_prima"), j(kinds));
      }
    });

    await secao("6b. mínimo e máximo do material (Q713, Q720)", async () => {
      const Baixo = await mkProduto("Abaixo do minimo", "uso_consumo");
      const Cheio = await mkProduto("Acima do minimo", "uso_consumo");
      const Controle = await mkProduto("Materia abaixo", "materia_prima");
      await abastecer(Baixo, 4);
      await abastecer(Cheio, 15);
      await abastecer(Controle, 4);
      for (const p of [Baixo, Cheio, Controle]) {
        const r = await agir(Est, "definirLimitesAction", db, dono, { establishment_id: L1, emporio_product_id: p.id, min_qty: 10, max_qty: 20 });
        check(`define mínimo e máximo de ${p.name}`, r.ok === true, j(r));
      }
      const uso = await agir(Est, "saldoDaLojaAction", db, dono, L1, { tipo: "uso_consumo" });
      const de = (p: Prod) => lista(uso.data).find((l) => l.emporio_product_id === p.id);
      const b = de(Baixo);
      const c = de(Cheio);
      const so = lista(uso.data).length > 0 && lista(uso.data).every((l) => l.kind === "uso_consumo");
      check("abaixo do mínimo: traz min, max e o sinal", so && b?.min_qty === 10 && b.max_qty === 20 && b.needs_restock === true, j([so, b]));
      check("acima do mínimo: sem o sinal", so && c?.min_qty === 10 && c.needs_restock === false, j([so, c]));
      const repor = await agir(Est, "precisaReporAction", db, dono);
      const ids = lista(repor.data).map((l) => l.emporio_product_id);
      check("Precisa repor traz a matéria-prima e nenhum material", repor.ok === true && ids.includes(Controle.id) && !ids.includes(Baixo.id), j([repor.ok, ids.includes(Controle.id), ids.includes(Baixo.id)]));
    });

    // 7 -------------------------------------------------------------------------------------------------------
    await secao("7. Compras deste material (Q723)", async () => {
      const M = await mkProduto("Toner", "uso_consumo");
      const Muitas = await mkProduto("Etiqueta", "uso_consumo");
      const Nunca = await mkProduto("Sem nota", "uso_consumo");
      const doisDias = new Date(new Date(`${hoje}T12:00:00.000Z`).getTime() - 2 * DIA).toISOString().slice(0, 10);

      let seq = 3040;
      /** Lança como despesa comum (já existe hoje) e liga o item ao material direto no banco. */
      const nota = async (op: { prod: Prod; valores: number[]; loja?: string; emitida?: string; movimento?: string; voltada?: boolean; embalagem?: string; entrou?: number }) => {
        const numero = ++seq;
        const xml = montarNfeXml({
          emitente: { cnpj: EMIT, nome: "Fornecedor Ficticio M304 Ltda", ie: "123456789" },
          destinatario: { cnpj: DEST },
          numero,
          dhEmi: `${op.emitida ?? mesesAtras(2)}T10:30:00-03:00`,
          itens: op.valores.map((valor, i) => ({ codigo: `N${numero}-${i}`, cfop: "5102", valor, quantidade: "3.0000" })),
          assinar: assinarCom(pki.emitente),
        }).xml;
        await resetLoginRateLimit("emporio-nfe", dono.id);
        const imp = await notas.importarNotaAction(db, dono, { file_name: `n${numero}.xml`, content: xml });
        if (!imp.ok) throw new Error(`importar ${numero}: ${j(imp)}`);
        const total = op.valores.reduce((a, b) => a + b, 0) / 100;
        const l = await notas.lancarNotaAction(db, dono, imp.data.id, {
          establishment_id: op.loja ?? L1,
          purchased_at: new Date(`${hoje}T00:00:00.000Z`),
          received: true,
          items: op.valores.map((_, i) => ({ item_number: i + 1, destination: "despesa", consumption_class: "tributado" })),
          cost_center_id: centro,
          payment: { kind: "parcelas", installments: [{ due_date: VENCE, amount: total }] },
        });
        if (!l.ok) throw new Error(`lançar ${numero}: ${j(l)}`);
        await P.emporioReceivedInvoiceItem.updateMany({ where: { invoice_id: imp.data.id }, data: { emporio_product_id: op.prod.id, presentation_id: op.embalagem ?? null } });
        if (op.voltada) await P.emporioReceivedInvoice.update({ where: { id: imp.data.id }, data: { status: "pendente" } });
        if (op.movimento) {
          const itens = (await P.emporioReceivedInvoiceItem.findMany({ where: { invoice_id: imp.data.id } })) as Dado[];
          for (const item of itens) {
            await P.stockMovement.create({
              data: {
                tenant_id: t.id, product_id: op.prod.product_id, establishment_id: op.loja ?? L1, movement_type: "compra",
                quantity: op.entrou ?? 3, occurred_at: new Date(`${op.movimento}T12:00:00.000Z`), received_invoice_item_id: item.id,
              },
            });
          }
        }
        return imp.data.id as string;
      };

      const idA = await nota({ prod: M, valores: [1010], movimento: doisDias });
      const idB = await nota({ prod: M, valores: [2020], emitida: mesesAtras(5) });
      const idC = await nota({ prod: M, valores: [3030], loja: L2, movimento: mesesAtras(11) });
      await nota({ prod: M, valores: [9900], emitida: mesesAtras(13), movimento: mesesAtras(13) });
      await nota({ prod: M, valores: [5500], voltada: true });
      await nota({ prod: Muitas, valores: Array.from({ length: 52 }, () => 100), movimento: doisDias });

      const ler = (ator: Dado, id: string) => agir(Mat, "lerComprasDoMaterialAction", db, ator, id);
      const r = await ler(dono, M.id);
      const linhas: Dado[] = r.data?.lines ?? [];
      check("traz as três notas dos últimos 12 meses, a mais nova primeiro", r.ok === true && linhas.map((l) => l.invoice_id).join() === [idA, idB, idC].join(), j(r));
      check("a de 13 meses e a que voltou para pendente ficam fora, e o total é 60,60", r.data?.total_12m === 60.6, j(r.data?.total_12m ?? r));
      check(
        "a data é a da entrada; sem entrada, a da emissão",
        linhas.map((l) => String(l.date).slice(0, 10)).join() === [doisDias, mesesAtras(5), mesesAtras(11)].join(),
        j(linhas.map((l) => l.date)),
      );
      check(
        "cada linha tem fornecedor, quantidade, unidade e valor",
        linhas.length === 3 && linhas.every((l) => l.supplier_name === "Fornecedor Ficticio M304 Ltda" && l.quantity === 3 && l.unit === "unidade") &&
          linhas.map((l) => l.amount).join() === "10.1,20.2,30.3",
        j(linhas),
      );
      const Galao = await mkProduto("Desinfetante", "uso_consumo", "litro");
      const emb = (await P.productPresentation.create({
        data: { tenant_id: t.id, emporio_product_id: Galao.id, name: "Caixa com 12", base_qty: 12, purchase_only: true },
      })) as { id: string };
      const comEntrada = await nota({ prod: Galao, valores: [100], embalagem: emb.id, movimento: doisDias, entrou: 36 });
      const semEntrada = await nota({ prod: Galao, valores: [100], embalagem: emb.id });
      const semEmbalagem = await nota({ prod: Galao, valores: [100] });
      const rg = await ler(dono, Galao.id);
      for (const [nome, id, qtd] of [
        ["com movimento de 36", comEntrada, 36],
        ["sem movimento: 3 x embalagem de 12", semEntrada, 36],
        ["sem movimento e sem embalagem: 3", semEmbalagem, 3],
      ] as const) {
        const x = (rg.data?.lines ?? []).find((l: Dado) => l.invoice_id === id);
        check(`litro, ${nome}: quantity ${qtd} e unit litro`, x?.quantity === qtd && x.unit === "litro", j(x ?? rg));
      }

      const alheio = await ler(dono, matOutra.id);
      check("Compras deste material de produto de outra conta: 404", alheio.ok === false && alheio.status === 404, j(alheio));

      const m = await ler(dono, Muitas.id);
      check("no máximo 50 linhas, e o total soma as 52", m.ok === true && m.data.lines.length === 50 && m.data.total_12m === 52, j([m.ok, m.data?.lines?.length, m.data?.total_12m, m.message]));
      const vazio = await ler(dono, Nunca.id);
      check("material sem nota: vazio e zero", vazio.ok === true && vazio.data.lines.length === 0 && vazio.data.total_12m === 0, j(vazio));

      for (const [nome, ator] of [["Gerente geral", gerente], ["Financeiro", financeiro], ["Fiscal", fiscal], ["Administrativo", admSem]] as const) {
        const x = await ler(ator, M.id);
        check(`${nome}: vê as três`, x.ok === true && x.data.total_12m === 60.6, j(x));
      }
      const g = await ler(gestor, M.id);
      check("Gestor: só as notas da loja dele (30,30)", g.ok === true && g.data.total_12m === 30.3 && g.data.lines.map((l: Dado) => l.invoice_id).join() === [idA, idB].join(), j(g));
      for (const [nome, ator] of [["Vendedor", vendSem], ["Vendedor com a chave de uso", vendCom], ["Caixa", caixa]] as const) {
        const x = await ler(ator, M.id);
        check(`${nome}: 403 e sem valores`, x.ok === false && x.status === 403 && x.data === undefined, j(x));
      }
      for (const [nome, prod] of [["venda", V], ["matéria-prima", MP]] as const) {
        const x = await ler(dono, prod.id);
        check(`produto de ${nome}: 404`, x.ok === false && x.status === 404, j(x));
      }

      const get = async (email: string) => {
        if (!rotaCompras?.GET) return { status: 0, corpo: { rota_ausente: true } as Dado };
        const tok = await token(email);
        const res = await withBearer(tok, (): Promise<Response> =>
          rotaCompras.GET(new Request(`http://localhost/api/v1/emporio/products/${M.id}/material-purchases`), { params: Promise.resolve({ id: M.id }) }),
        );
        return { status: res.status, corpo: (await res.json()) as Dado };
      };
      const gd = await get(dono.email);
      check("GET material-purchases: 200 com o total", gd.status === 200 && gd.corpo.data?.total_12m === 60.6, j(gd));
      const gv = await get(vendSem.email);
      check("GET pelo Vendedor: 403, sem dados", gv.status === 403 && gv.corpo.data == null, j(gv));
    });

    // 8 -------------------------------------------------------------------------------------------------------
    await secao("8. corrida (Review Focus 4)", async () => {
      for (let i = 0; i < 3; i += 1) {
        const M = await mkProduto("Corrida uso", "uso_consumo");
        await abastecer(M, 5);
        const rs = await Promise.all([usar(dono, M, 4), usar(gerente, M, 4)]);
        const ok = rs.filter((r) => r.ok === true).length;
        const recusado = rs.find((r) => r.ok !== true);
        check(
          `rodada ${i + 1}: dois usos de 4 com saldo 5: um entra, o outro é recusado, saldo 1`,
          ok === 1 && recusado?.code === "INSUFFICIENT_STOCK" && (await saldo(M)) === 1,
          j([rs.map((r) => r.code ?? "ok"), await saldo(M)]),
        );
      }
      for (let i = 0; i < 4; i += 1) {
        const M = await mkProduto("Corrida contagem", "uso_consumo");
        await abastecer(M, 10);
        const par = i % 2 === 0 ? [contarEstoque(M, 6), usar(gerente, M, 2)] : [usar(gerente, M, 2), contarEstoque(M, 6)];
        const rs = await Promise.all(par);
        const s = await saldo(M);
        check(
          `rodada ${i + 1}: contagem de 6 e uso de 2 juntos: saldo 6 ou 4, nunca outro`,
          rs.every((r) => r.ok === true) && (s === 6 || s === 4),
          j([rs.map((r) => r.code ?? "ok"), s]),
        );
      }
    });

    await secao("8b. primeiros passos: o material não conta no estoque inicial (Q720)", async () => {
      const Passos: Dado = await import("@/lib/actions/emporio-primeiros-passos");
      const passoDa = async (loja: string) => {
        const r = await agir(Passos, "primeirosPassosAction", db, dono);
        if (!r.ok) throw new Error(`primeiros passos: ${j(r)}`);
        return r.data.establishments.find((e: Dado) => e.establishment_id === loja).steps.find((s: Dado) => s.key === "estoque_inicial");
      };
      const implantar = async (loja: string, tipo: "venda" | "uso_consumo", unit_cost?: number) => {
        const p = await mkProduto("Passo", tipo);
        const r = await Est.implantarEstoqueAction(db, dono, { establishment_id: loja, emporio_product_id: p.id, sealed: [], loose_qty: 5, unit_cost });
        if (!r.ok) throw new Error(`implantar: ${j(r)}`);
      };

      const Mista = await mkLoja("Loja Mista M304");
      await implantar(Mista, "venda", 4);
      await implantar(Mista, "uso_consumo");
      const mista = await passoDa(Mista);
      check("mercadoria com custo e material: passo feito, sem aviso", mista.done === true && mista.detail === undefined, j(mista));

      const SoMaterial = await mkLoja("Loja Material M304");
      await implantar(SoMaterial, "uso_consumo");
      const so = await passoDa(SoMaterial);
      check("só material: passo pendente, sem aviso de custo", so.done === false && so.detail === undefined, j(so));

      const SemCusto = await mkLoja("Loja Sem Custo M304");
      await implantar(SemCusto, "venda");
      await implantar(SemCusto, "uso_consumo");
      const sem = await passoDa(SemCusto);
      check("mercadoria sem custo continua acusada", sem.done === false && sem.detail === "1 produto sem custo", j(sem));

      const DaFazenda = await mkLoja("Loja Fazenda M304");
      const solto = await P.product.create({ data: { tenant_id: t.id, name: "Produto da fazenda M304", unit: "unidade", category_id: categoria.id } });
      await P.stockMovement.create({ data: { tenant_id: t.id, product_id: solto.id, establishment_id: DaFazenda, movement_type: "implantacao", quantity: 1, occurred_at: new Date() } });
      const faz = await passoDa(DaFazenda);
      check("produto sem cadastro no Empório continua contando", faz.done === false && faz.detail === "1 produto sem custo", j(faz));
    });

    // 9 -------------------------------------------------------------------------------------------------------
    await secao("9. o dinheiro não muda com material com saldo na loja (Review Focus 5)", async () => {
      // as seções anteriores registraram uma perda de mercadoria: a base é relida sem o material
      await P.stockMovement.deleteMany({
        where: { tenant_id: t.id, product_id: { notIn: [V.product_id, MP.product_id] } },
      });
      const base = await dinheiro();
      const M = await mkProduto("Cera", "uso_consumo");
      const imp = await agir(Est, "implantarEstoqueAction", db, dono, { establishment_id: L1, emporio_product_id: M.id, sealed: [], loose_qty: 40, unit_cost: 9 });
      check("(fixture) material com saldo", imp.ok === true && (await saldo(M)) === 40, j(imp));
      const d1 = diferentes(base, await dinheiro());
      check("depois do estoque inicial: os mesmos números", imp.ok === true && d1.length === 0, j(d1));
      const u = await usar(dono, M, 5);
      const c = await contarEstoque(M, 30);
      const d2 = diferentes(base, await dinheiro());
      check("depois do uso e da contagem para menos: os mesmos números", u.ok === true && c.ok === true && (await saldo(M)) === 30 && d2.length === 0, j([u.message, c.message, d2]));
    });
  } finally {
    try {
      for (const u of usuarios) await resetLoginRateLimit("emporio-nfe", u);
    } catch {
      // Redis fora: o limite expira sozinho
    }
    for (const id of tenantIds) {
      try {
        const onde = { where: { tenant_id: id } };
        await prisma.emporioSupplierItemLink.deleteMany(onde);
        await prisma.emporioReceivedInvoiceEntry.deleteMany(onde);
        await prisma.stockMovement.deleteMany(onde);
        await prisma.emporioReceivedInvoice.deleteMany(onde);
        await prisma.cashMovement.deleteMany(onde);
        await prisma.cashCount.deleteMany(onde);
        await prisma.emporioSalePayment.deleteMany(onde);
        await prisma.emporioSaleItem.deleteMany(onde);
        await prisma.emporioSale.deleteMany(onde);
        await prisma.financialEntry.deleteMany(onde);
        await prisma.presentationPrice.deleteMany(onde);
        await prisma.productPresentation.deleteMany(onde);
        await prisma.userEstablishment.deleteMany(onde);
        await prisma.emporioProduct.deleteMany(onde);
        await prisma.product.deleteMany(onde);
        await prisma.establishment.deleteMany(onde);
        await prisma.bankAccount.deleteMany(onde);
        await prisma.emporioCustomer.deleteMany(onde);
        await prisma.productCategory.deleteMany(onde);
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(-300));
      }
    }
    await prisma.$disconnect();
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
  }

  console.log(falhas === 0 ? "\n✅ M304 completo" : `\n❌ M304: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
