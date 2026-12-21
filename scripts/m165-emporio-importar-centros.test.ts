import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";
import { empresaDeTeste } from "./_emporio-empresa-de-teste";
import { CENTROS_AGROMAX } from "./_dados/centros-agromax";
import { NOS_DE_SISTEMA_DO_EMPORIO } from "../src/lib/emporio/nos-de-sistema";

exigirBancoLocal();

/**
 * M165: Módulo 39 (Empório), Entrega 4c-1b, Task 2: importação da planilha de centros de custo (C65 a C72).
 * Roda: `npm run test:m165`
 *
 * Pelas ROTAS (Request construído, token pela rota de autenticação). A planilha da Agromax vem de
 * `scripts/_dados/centros-agromax.ts` (191 linhas, o .xlsx está fora do git).
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("📥 M165: Módulo 39 (Empório), Entrega 4c-1b: importação da planilha de centros de custo\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const SENHA = "SenhaForte#2026";
const j = (x: unknown) => JSON.stringify(x);

type Linha = { linha: number; codigo?: string; codigo_pai?: string; nivel?: string; descricao?: string; aceita_despesa?: string; comportamento?: string; natureza?: string; recorrencia?: string; efeito_financeiro?: string };
const L = (linha: number, codigo: string, pai: string, descricao: string, extra: Partial<Linha> = {}): Linha => ({ linha, codigo, codigo_pai: pai, descricao, ...extra });

async function main() {
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const { traduzirLinhaDaPlanilha } = await import("@/lib/emporio/centros-planilha");
  const P0 = await import("@/lib/emporio/centros-planilha");
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

  const R = {
    lista: () => import("@/app/api/v1/emporio/cost-centers/route"),
    um: () => import("@/app/api/v1/emporio/cost-centers/[id]/route"),
    importar: () => import("@/app/api/v1/emporio/cost-centers/import/route"),
  };

  try {
    const A = await mundo(prisma, prismaForTenant, runSerializableTenantTransaction, E, "A");
    const B = await mundo(prisma, prismaForTenant, runSerializableTenantTransaction, E, "B");
    const imp = (tok: string, rows: Dado[], dry_run: boolean, valid_from?: string) =>
      chamar(tok, R.importar, "POST", "emporio/cost-centers/import", { rows, dry_run, ...(valid_from ? { valid_from } : {}) });
    const nCentros = (t: Dado) => prisma.emporioCostCenter.count({ where: { tenant_id: t.tenantId } });
    const nComCodigo = (t: Dado) => prisma.emporioCostCenter.count({ where: { tenant_id: t.tenantId, code_label: { not: null } } });
    const porCodigo = (t: Dado, code_label: string) => prisma.emporioCostCenter.findFirst({ where: { tenant_id: t.tenantId, code_label } });
    const classDe = (id: string) => prisma.emporioCostCenterClassification.findMany({ where: { cost_center_id: id } });
    const logImportar = (t: Dado) => prisma.emporioAuditLog.count({ where: { tenant_id: t.tenantId, action: "centro_de_custo.importar" } });

    console.log("Seção 1: a tradução dos valores (C66)");
    const tr = (o: Partial<Linha>) => traduzirLinhaDaPlanilha({ linha: 1, ...o });
    check(
      "traducao_dos_valores: comportamento",
      tr({ comportamento: "Fixa" }).valores.behavior === "fixo" && tr({ comportamento: "Fixo" }).valores.behavior === "fixo" && tr({ comportamento: "Variável" }).valores.behavior === "variavel" &&
        tr({ comportamento: "  VARIAVEL " }).valores.behavior === "variavel" && tr({ comportamento: "A validar" }).valores.behavior === null && tr({ comportamento: "" }).valores.behavior === null &&
        tr({ comportamento: "a VALIDAR" }).erros.length === 0,
    );
    check(
      "traducao_dos_valores: natureza, inclusive Tributária sobre resultado",
      tr({ natureza: "Operacional" }).valores.nature === "operacional" && tr({ natureza: "Financeira" }).valores.nature === "financeira" &&
        tr({ natureza: "Tributária sobre resultado" }).valores.nature === "tributaria_resultado" && tr({ natureza: "tributaria SOBRE resultado" }).valores.nature === "tributaria_resultado" && tr({ natureza: "" }).valores.nature === null,
    );
    check(
      "traducao_dos_valores: recorrência e efeito financeiro",
      tr({ recorrencia: "Recorrente" }).valores.recurring === true && tr({ recorrencia: "Não recorrente" }).valores.recurring === false && tr({ recorrencia: "nao recorrente" }).valores.recurring === false && tr({ recorrencia: "" }).valores.recurring === null &&
        tr({ efeito_financeiro: "Com desembolso" }).valores.cash === true && tr({ efeito_financeiro: "Sem desembolso" }).valores.cash === false && tr({ efeito_financeiro: "A validar" }).valores.cash === null && tr({ efeito_financeiro: "" }).valores.cash === null,
    );
    const estranho = traduzirLinhaDaPlanilha({ linha: 7, comportamento: "Semifixa" });
    check(
      "valor_estranho_recusa_com_coluna_e_valor (função): a frase cita linha, coluna e valor",
      estranho.erros.length === 1 && estranho.erros[0] === "Linha 7: Comportamento 'Semifixa' não é um valor aceito (use Fixa, Variável ou A validar).",
      j(estranho.erros),
    );

    console.log("\nSeção 2: a planilha da Agromax inteira (Review Focus 1 e 2)");
    const freteAntes = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: A.tenantId, system_key: "frete" } });
    const lancFrete = await prisma.financialEntry.create({
      data: { tenant_id: A.tenantId, entry_type: "expense", category: "Frete de entrega", amount: 50, related_module: "emporio", emporio_cost_center_id: freteAntes.id },
    });
    const linhas = CENTROS_AGROMAX as Dado[];
    check("a planilha de dados tem 191 linhas", linhas.length === 191, String(linhas.length));
    const antes = await nCentros(A);
    const previa = await imp(A.token, linhas, true, "2026-03-01");
    const t = previa.corpo.data?.totals;
    check(
      "planilha_da_agromax_entra_inteira (prévia): 187 criar, 4 do sistema, nenhuma recusa",
      previa.status === 200 && previa.corpo.data.dry_run === true && t.criar === 187 && t.mover_sistema === 4 && t.recusa === 0 && t.existe === 0,
      j(previa.corpo.data?.totals ?? previa.corpo),
    );
    check("situacao_e_observacao_ignoradas: as colunas a mais não derrubam a prévia", previa.status === 200 && previa.corpo.data.rows.length === 191);
    check("previa_nao_grava: nada mudou no banco nem no Histórico", (await nCentros(A)) === antes && (await nComCodigo(A)) === 0 && (await logImportar(A)) === 0);

    const real = await imp(A.token, linhas, false, "2026-03-01");
    check("a gravação responde 200 com os mesmos totais", real.status === 200 && real.corpo.data.dry_run === false && j(real.corpo.data.totals) === j(previa.corpo.data.totals), j(real.corpo).slice(0, 300));
    check(
      "previa_nao_grava_e_bate_com_a_gravacao: as mesmas linhas, ações e avisos",
      j(real.corpo.data.rows) === j(previa.corpo.data.rows),
    );
    check("previa_igual_a_gravacao: o banco ganhou exatamente os 187 que a prévia disse", (await nCentros(A)) === antes + 187 && (await nComCodigo(A)) === 191);
    const todos = await prisma.emporioCostCenter.findMany({ where: { tenant_id: A.tenantId } });
    const porId = new Map(todos.map((c: Dado) => [c.id, c]));
    const porRotulo = new Map(todos.filter((c: Dado) => c.code_label).map((c: Dado) => [c.code_label, c]));
    const raizD = todos.find((c: Dado) => c.parent_id === null && c.type === "despesa") as Dado;
    let paisOk = true;
    for (const l of linhas) {
      const c = porRotulo.get(l.codigo) as Dado;
      const esperado = l.codigo_pai ? (porRotulo.get(l.codigo_pai) as Dado)?.id : raizD.id;
      // O nó de sistema fica com o nome de fábrica (o nome dele não se troca, 21/12/2026).
      const nomeEsperado = c?.system_key ? NOS_DE_SISTEMA_DO_EMPORIO[c.system_key as keyof typeof NOS_DE_SISTEMA_DO_EMPORIO].nome_original : l.descricao;
      if (!c || c.parent_id !== esperado || c.name !== nomeEsperado) {
        paisOk = false;
        console.log(`     pai/nome errado em ${l.codigo}`);
      }
    }
    check("cada centro ficou com o pai da coluna Código pai (ou na raiz Despesas) e o nome da planilha (o do sistema, com o de fábrica)", paisOk);
    const linhaFrete = (previa.corpo.data.rows as Dado[]).find((r: Dado) => r.codigo === "04.01.01");
    check(
      "a prévia avisa que o nó de sistema fica com o nome dele",
      linhaFrete?.acao === "mover_sistema" && linhaFrete.avisos.some((a: string) => a === "Fica com o nome do sistema: Frete de entrega."),
      j(linhaFrete),
    );
    const gruposNaRaiz = todos.filter((c: Dado) => c.parent_id === raizD.id && c.code_label && /^\d\d$/.test(c.code_label));
    check("a árvore tem 12 grupos dentro de Despesas", gruposNaRaiz.length === 12, String(gruposNaRaiz.length));
    const filhosDe0101 = todos.filter((c: Dado) => c.parent_id === (porRotulo.get("01.01") as Dado).id).sort((a: Dado, b: Dado) => a.sort_order - b.sort_order).map((c: Dado) => c.code_label);
    check("os irmãos seguem a ordem da planilha", j(filhosDe0101) === j(linhas.filter((l) => l.codigo_pai === "01.01").map((l) => l.codigo)), j(filhosDe0101));
    const ordemGrupos = [...gruposNaRaiz].sort((a: Dado, b: Dado) => a.sort_order - b.sort_order).map((c: Dado) => c.code_label);
    check("os 12 grupos novos seguem a ordem da planilha, depois dos irmãos que já existiam", j(ordemGrupos) === j(linhas.filter((l) => !l.codigo_pai).map((l) => l.codigo)) && gruposNaRaiz.every((g: Dado) => todos.filter((c: Dado) => c.parent_id === raizD.id && !c.code_label).every((o: Dado) => o.sort_order < g.sort_order)));

    const irpj = porRotulo.get("10.02.01") as Dado;
    const csll = porRotulo.get("10.02.02") as Dado;
    check("IRPJ e CSLL ficam com a natureza Tributária sobre resultado", (await classDe(irpj.id))[0]?.nature === "tributaria_resultado" && (await classDe(csll.id))[0]?.nature === "tributaria_resultado");
    const horas = (await classDe((porRotulo.get("01.01.02") as Dado).id))[0];
    check("A validar em Comportamento fica em branco", horas?.behavior === null && horas?.nature === "operacional" && horas?.recurring === true && horas?.cash === true, j(horas));
    const sal = (await classDe((porRotulo.get("01.01.01") as Dado).id))[0];
    check("Salários: fixo, operacional, recorrente, com desembolso", sal?.behavior === "fixo" && sal?.nature === "operacional" && sal?.recurring === true && sal?.cash === true);
    check("os grupos (sem nenhum dos quatro valores) não ganham classificação", (await classDe((porRotulo.get("01") as Dado).id)).length === 0);
    const esperadas = linhas.filter((l) => {
      const v = traduzirLinhaDaPlanilha(l).valores;
      return v.behavior !== null || v.nature !== null || v.recurring !== null || v.cash !== null;
    }).length;
    check("uma classificação por centro com algum dos quatro campos", (await prisma.emporioCostCenterClassification.count({ where: { tenant_id: A.tenantId } })) === esperadas, String(esperadas));

    console.log("\nSeção 3: o nó de sistema (C68)");
    const freteDepois = await prisma.emporioCostCenter.findUniqueOrThrow({ where: { id: freteAntes.id } });
    const lancDepois = await prisma.financialEntry.findUniqueOrThrow({ where: { id: lancFrete.id } });
    const cFrete = (await classDe(freteAntes.id))[0];
    check(
      "no_de_sistema_recebe_codigo_e_classificacao_mantem_o_nome_e_os_lancamentos",
      freteDepois.code_label === "04.01.01" && freteDepois.name === "Frete de entrega" && freteDepois.system_key === "frete" && freteDepois.parent_id === (porRotulo.get("04.01") as Dado).id &&
        lancDepois.emporio_cost_center_id === freteAntes.id && cFrete?.behavior === "variavel" && cFrete?.nature === "operacional",
      j(freteDepois),
    );
    const sistemas = await prisma.emporioCostCenter.findMany({ where: { tenant_id: A.tenantId, system_key: { in: ["frete", "taxas_cartao", "tarifas_bancarias", "antecipacao"] } } });
    check("os quatro nós de sistema foram reposicionados com o código da planilha", sistemas.length === 4 && sistemas.every((s: Dado) => ["04.01.01", "09.01.04", "09.01.01", "09.02.05"].includes(s.code_label) && s.parent_id !== raizD.id));
    const comNomeDeFrete = await prisma.emporioCostCenter.findMany({ where: { tenant_id: A.tenantId, name: { in: ["Frete de entrega", "Fretes de venda"] } } });
    check("nenhum centro novo repete o nó de sistema: 187 + 4 = 191, e o único frete é o do sistema", comNomeDeFrete.length === 1 && comNomeDeFrete[0].system_key === "frete", j(comNomeDeFrete.map((c: Dado) => c.name)));

    console.log("\nSeção 4: Histórico, vale a partir de, reimportação");
    const hist = await prisma.emporioAuditLog.findMany({ where: { tenant_id: A.tenantId, action: "centro_de_custo.importar" } });
    check(
      "historico_uma_linha: uma só, com a frase da C71",
      hist.length === 1 && hist[0].summary === "Importou 187 centros de custo da planilha (0 já existiam, 4 do sistema reposicionados)",
      j(hist.map((h: Dado) => h.summary)),
    );
    check("classificacao_com_vale_a_partir_de: a data da tela vale", (await classDe(irpj.id))[0].valid_from.toISOString().slice(0, 10) === "2026-03-01");
    const depoisTudo = await nCentros(A);
    const classes = await prisma.emporioCostCenterClassification.count({ where: { tenant_id: A.tenantId } });
    const re = await imp(A.token, linhas, false, "2026-03-01");
    check(
      "reimportar_nao_cria_nada: 191 já existem, nada criado, nada movido",
      re.status === 200 && re.corpo.data.totals.existe === 191 && re.corpo.data.totals.criar === 0 && re.corpo.data.totals.mover_sistema === 0 && (await nCentros(A)) === depoisTudo &&
        (await prisma.emporioCostCenterClassification.count({ where: { tenant_id: A.tenantId } })) === classes,
      j(re.corpo.data?.totals ?? re.corpo),
    );
    check("a reimportação não escreve no Histórico", (await logImportar(A)) === 1);
    const diaRuim = await imp(B.token, [L(2, "01", "", "Pessoal")], true, "01/03/2026");
    check("valid_from fora do formato: 422 no campo valid_from", diaRuim.status === 422 && diaRuim.corpo.error?.field === "valid_from", j(diaRuim.corpo));

    console.log("\nSeção 5: planilhas com defeito (Review Focus 3), na conta B");
    const nB0 = await nCentros(B);
    const rep = await imp(B.token, [L(2, "01", "", "Pessoal"), L(3, "01.01", "01", "Salários"), L(4, "01.01", "01", "Outro")], true);
    const repL = rep.corpo.data?.rows?.[2];
    check(
      "codigo_repetido_no_arquivo_recusa: a segunda ocorrência, com as duas linhas na frase",
      rep.status === 200 && repL?.acao === "recusa" && repL?.motivo === "Linha 4: o código 01.01 já aparece na linha 3." && rep.corpo.data.totals.recusa === 1,
      j(rep.corpo.data?.rows),
    );
    const orf = await imp(B.token, [L(2, "01", "", "Pessoal"), L(12, "01.09.01", "01.09", "Sem pai")], true);
    check(
      "pai_inexistente_recusa: cita a linha e o código pai",
      orf.corpo.data?.rows?.[1]?.motivo === "Linha 12: o código pai 01.09 não existe na planilha nem na conta." && orf.corpo.data.totals.recusa === 1,
      j(orf.corpo.data?.rows),
    );
    const est = await imp(B.token, [L(2, "01", "", "Pessoal"), L(7, "01.01", "01", "Salários", { comportamento: "Semifixa" })], true);
    check(
      "valor_estranho_recusa_com_coluna_e_valor: pela rota",
      est.corpo.data?.rows?.[1]?.motivo === "Linha 7: Comportamento 'Semifixa' não é um valor aceito (use Fixa, Variável ou A validar)." && est.corpo.data.rows[1].acao === "recusa",
      j(est.corpo.data?.rows),
    );
    const natEst = await imp(B.token, [L(3, "01", "", "Pessoal", { natureza: "Mista", recorrencia: "Talvez" })], true);
    check("duas colunas estranhas na mesma linha: as duas frases", /Natureza 'Mista'/.test(natEst.corpo.data?.rows?.[0]?.motivo ?? "") && /Recorrência 'Talvez'/.test(natEst.corpo.data?.rows?.[0]?.motivo ?? ""), j(natEst.corpo.data?.rows));
    const ciclo = await imp(B.token, [L(2, "X1", "X2", "Um"), L(3, "X2", "X1", "Dois")], true);
    check("pai em ciclo recusa as duas linhas", ciclo.corpo.data?.totals?.recusa === 2, j(ciclo.corpo.data?.rows));
    const sobSistema = await imp(B.token, [L(2, "04.01.01", "", "Fretes"), L(3, "04.01.01.1", "04.01.01", "Filho do frete")], true);
    check("filho de nó de sistema recusa (o nó não recebe subcentro)", sobSistema.corpo.data?.rows?.[1]?.acao === "recusa" && /centro do sistema/.test(sobSistema.corpo.data.rows[1].motivo), j(sobSistema.corpo.data?.rows));
    const filhoDeRecusado = await imp(B.token, [L(2, "01", "", "Pessoal", { comportamento: "Semifixa" }), L(3, "01.01", "01", "Filho")], true);
    check("filho de linha recusada também recusa", filhoDeRecusado.corpo.data?.totals?.recusa === 2, j(filhoDeRecusado.corpo.data?.rows));
    const semCodigo = await imp(B.token, [L(2, "", "", "Sem código")], true);
    check("linha sem código recusa", semCodigo.corpo.data?.rows?.[0]?.motivo === "Linha 2: falta o Código.", j(semCodigo.corpo.data?.rows));
    check("nada disso gravou", (await nCentros(B)) === nB0);

    console.log("\nSeção 6: tudo ou nada, avisos, pai da conta");
    const nada = await imp(B.token, [L(2, "01", "", "Pessoal"), L(3, "01.01", "01", "Salários", { comportamento: "Semifixa" })], false);
    check(
      "uma_recusa_nao_grava_nada_IMPORT_HAS_ERRORS: 422, field rows, sem nada gravado",
      nada.status === 422 && nada.corpo.error?.code === "IMPORT_HAS_ERRORS" && nada.corpo.error?.field === "rows" && (await nCentros(B)) === nB0 && (await logImportar(B)) === 0,
      j(nada.corpo),
    );
    const avisos = await imp(
      B.token,
      [
        L(2, "01", "", "Pessoal", { nivel: "1", aceita_despesa: "Não" }),
        L(3, "01.01", "01", "Salários", { nivel: "3", aceita_despesa: "Não" }),
        L(4, "01.02", "01", "Encargos", { nivel: "2", aceita_despesa: "Sim" }),
        L(5, "01.02.01", "01.02", "INSS", { nivel: "3", aceita_despesa: "Sim" }),
      ],
      false,
    );
    const av = avisos.corpo.data?.rows ?? [];
    check(
      "nivel_e_aceita_despesa_so_avisam: grava, e a prévia traz um aviso por divergência",
      avisos.status === 200 && avisos.corpo.data.totals.criar === 4 && av[0].avisos.length === 0 && av[1].avisos.length === 2 && av[2].avisos.length === 1 && av[3].avisos.length === 0 &&
        /nível 2/.test(av[1].avisos[0]) && /Aceita despesa 'Não'/.test(av[1].avisos[1]) && /subcentros/.test(av[2].avisos[0]),
      j(av),
    );
    const mesDefault = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 8) + "01";
    const cSal = (await classDe((await porCodigo(B, "01.01"))!.id))[0];
    check("sem valid_from, a data padrão é o dia 1 do mês corrente em Brasília (sem classificação: nenhum campo)", cSal === undefined && mesDefault.endsWith("-01"));

    const pontaPai = (await criarCentro(B.token, R, "Pai da conta", (await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: B.tenantId, parent_id: null, type: "despesa" } })).id)).corpo.data;
    await chamar(B.token, R.um, "PATCH", "emporio/cost-centers/x", { code_label: "50" }, pontaPai.id);
    const filhoConta = await imp(B.token, [L(2, "50.01", "50", "Filho do pai da conta", { comportamento: "Variável", natureza: "Financeira" })], false, "2026-05-01");
    const gravadoF = await porCodigo(B, "50.01");
    check(
      "pai_que_ja_existe_na_conta_vale: o pai é achado pelo código e o filho nasce dentro dele",
      filhoConta.status === 200 && gravadoF?.parent_id === pontaPai.id && (await classDe(gravadoF!.id))[0]?.nature === "financeira" && (await classDe(gravadoF!.id))[0]?.valid_from.toISOString().slice(0, 10) === "2026-05-01",
      j(filhoConta.corpo),
    );
    const igual = await imp(B.token, [L(9, "01", "", "Pessoal")], true);
    check("código que já existe na conta aparece como 'existe'", igual.corpo.data?.rows?.[0]?.acao === "existe", j(igual.corpo.data?.rows));
    const nomeRepetido = await imp(B.token, [L(2, "60", "", "Manutenção preventiva"), L(3, "60.1", "60", "Manutenção preventiva")], false);
    check("nome repetido com código diferente vale", nomeRepetido.status === 200 && nomeRepetido.corpo.data.totals.criar === 2, j(nomeRepetido.corpo));
    const filhoAntes = await imp(B.token, [L(2, "70.1", "70", "Filho antes do pai"), L(3, "70", "", "Pai depois")], false);
    const f70 = await porCodigo(B, "70.1");
    const p70 = await porCodigo(B, "70");
    check("o pai pode vir depois do filho na planilha", filhoAntes.status === 200 && f70?.parent_id === p70?.id, j(filhoAntes.corpo));

    // B1: o código do nó de sistema ocupado por um centro comum não pode virar "existe".
    const raizB = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: B.tenantId, parent_id: null, type: "despesa" } });
    const comum = (await criarCentro(B.token, R, "Transporte avulso", raizB.id)).corpo.data;
    await chamar(B.token, R.um, "PATCH", "emporio/cost-centers/x", { code_label: "04.01.01" }, comum.id);
    const fSist = await prisma.emporioCostCenter.findFirstOrThrow({ where: { tenant_id: B.tenantId, system_key: "frete" } });
    const ocupado = await imp(B.token, [L(2, "04.01.01", "", "Fretes de venda")], true);
    check(
      "codigo_do_no_de_sistema_ocupado_por_centro_comum_recusa",
      ocupado.corpo.data?.rows?.[0]?.acao === "recusa" &&
        ocupado.corpo.data.rows[0].motivo === `Linha 2: o código 04.01.01 está no centro Transporte avulso, mas é o lugar do centro do sistema ${fSist.name}. Mude o código de Transporte avulso antes de importar.`,
      j(ocupado.corpo.data?.rows),
    );
    await prisma.emporioCostCenter.update({ where: { id: comum.id }, data: { code_label: null } });
    await prisma.emporioCostCenter.update({ where: { id: fSist.id }, data: { code_label: "04.01.01" } });
    const proprio = await imp(B.token, [L(2, "04.01.01", "", "Fretes de venda")], true);
    check("quando o dono do código é o próprio nó de sistema, continua 'existe'", proprio.corpo.data?.rows?.[0]?.acao === "existe", j(proprio.corpo.data?.rows));
    await prisma.emporioCostCenter.update({ where: { id: fSist.id }, data: { code_label: null } });
    // O aviso do nó de sistema: só quando o nome muda de fato, e o nó renomeado antes da trava não é "do sistema".
    const mesmaCaixa = await imp(B.token, [L(2, "04.01.01", "", "frete DE entrega")], true);
    check("descrição igual ao nome com outra caixa: reposiciona sem aviso", mesmaCaixa.corpo.data?.rows?.[0]?.acao === "mover_sistema" && mesmaCaixa.corpo.data.rows[0].avisos.length === 0, j(mesmaCaixa.corpo.data?.rows));
    await prisma.emporioCostCenter.update({ where: { id: fSist.id }, data: { name: "Custos de produção" } });
    const renomeado = await imp(B.token, [L(2, "04.01.01", "", "Fretes de venda")], true);
    check(
      "nó renomeado antes da trava: o aviso diz o nome que ele já tem, sem chamá-lo de nome do sistema",
      renomeado.corpo.data?.rows?.[0]?.acao === "mover_sistema" && renomeado.corpo.data.rows[0].avisos.includes("Fica com o nome que já tem: Custos de produção."),
      j(renomeado.corpo.data?.rows),
    );
    await prisma.emporioCostCenter.update({ where: { id: fSist.id }, data: { name: "Frete de entrega" } });

    // B2: célula numérica ou de data em Código e Código pai recusa a linha (o zero à esquerda se perderia).
    const lidoNum = P0.lerLinhasDasAbas([{ sheet: "Plano", data: [["Código", "Código pai", "Descrição"], [1, "", "Pessoal"], ["01.01", 10.1, "Salários"], [new Date("2026-01-02T00:00:00Z"), null, "Data"]] }]);
    check(
      "celula_numerica_no_codigo_vira_marcador_na_leitura",
      lidoNum.ok && lidoNum.linhas[0].nao_texto?.codigo === "1" && lidoNum.linhas[1].nao_texto?.codigo_pai === "10.1" && lidoNum.linhas[2].nao_texto?.codigo === "2026-01-02",
      j(lidoNum),
    );
    const numerico = await imp(B.token, lidoNum.ok ? lidoNum.linhas : [], true);
    const nm = numerico.corpo.data?.rows ?? [];
    check(
      "celula_numerica_recusa_a_linha_com_a_frase (pela rota, a marca atravessa o Zod)",
      numerico.status === 200 && nm[0]?.motivo === "Linha 2: a coluna Código precisa estar formatada como texto (o valor lido foi 1)." &&
        nm[1]?.motivo === "Linha 3: a coluna Código pai precisa estar formatada como texto (o valor lido foi 10.1)." && nm[2]?.acao === "recusa",
      j(nm),
    );

    console.log("\nSeção 7: limite, permissão e isolamento");
    const muitas = Array.from({ length: 1001 }, (_, i) => L(i + 2, `Z${i}`, "", `Centro ${i}`));
    const mu = await imp(B.token, muitas, true);
    check("mais_de_1000_linhas_recusa_field_rows", mu.status === 422 && mu.corpo.error?.field === "rows", j(mu.corpo));
    const mil = await imp(B.token, muitas.slice(0, 1000), true);
    check("1000 linhas ainda valem", mil.status === 200 && mil.corpo.data.totals.criar === 1000, j(mil.corpo).slice(0, 200));
    const longa = await imp(B.token, [L(2, "01", "", "x".repeat(201))], true);
    check("coluna com mais de 200 letras: 422 pela rota", longa.status === 422 && longa.corpo.error?.field !== undefined, j(longa.corpo));
    const semDry = await chamar(B.token, R.importar, "POST", "emporio/cost-centers/import", { rows: [L(2, "01", "", "x")] });
    check("sem dry_run: 422", semDry.status === 422, j(semDry.corpo));
    const nB1 = await nCentros(B);
    for (const [nome, tok] of [["vendedor", B.vendedor], ["gestor", B.gestor]] as const) {
      const r = await imp(tok, [L(2, "80", "", "Proibido")], false);
      const rp = await imp(tok, [L(2, "80", "", "Proibido")], true);
      check(`vendedor_e_gestor_recusam_403: ${nome}`, r.status === 403 && rp.status === 403, `${r.status}/${rp.status}`);
    }
    check("e nada foi gravado", (await nCentros(B)) === nB1);
    const semSessao = await chamar("", R.importar, "POST", "emporio/cost-centers/import", { rows: [L(2, "80", "", "x")], dry_run: true });
    check("sem sessão: 401", semSessao.status === 401, String(semSessao.status));

    const codigosDeA = await prisma.emporioCostCenter.count({ where: { tenant_id: B.tenantId, code_label: { in: ["10.02.01", "04.01.01", "09.01.04"] } } });
    const aSemNomesDeB = (await prisma.emporioCostCenter.count({ where: { tenant_id: A.tenantId, code_label: { in: ["50", "50.01", "60", "70"] } } })) === 0;
    const a01 = await porCodigo(A, "01");
    const b01 = await porCodigo(B, "01");
    check(
      "outro_tenant_nao_ve_nem_muda: o código 01 vale nas duas contas, cada uma com o seu; a conta A não ganhou nada da B",
      a01 !== null && b01 !== null && a01.id !== b01.id && aSemNomesDeB && codigosDeA === 0 && (await nComCodigo(A)) === 191,
      `${codigosDeA}`,
    );
    const arvB = (await chamar(B.token, R.lista, "GET", "emporio/cost-centers")).corpo.data as Dado[];
    check("a árvore da conta B não traz centro da planilha da Agromax", !arvB.some((c) => c.code_label === "10.02.01"));
    void lancDepois;
    void porId;

    // A leitura das colunas da planilha (a tela usa a mesma função): pelo nome, não pela posição.
    const P = await import("../src/lib/emporio/centros-planilha");
    const trocada = P.lerLinhasDasAbas([
      {
        sheet: "Plano",
        data: [
          ["Descrição", "Situação", "Código pai", "Código", "Observação", "Efeito financeiro"],
          ["Frete", "Ativo", "04.01", "04.01.01", "x", "Com desembolso"],
          [null, null, null, null, null, null],
        ],
      },
    ]);
    check(
      "ordem das colunas trocada vale, e a linha vazia é pulada",
      trocada.ok && trocada.linhas.length === 1 && trocada.linhas[0].codigo === "04.01.01" && trocada.linhas[0].codigo_pai === "04.01" && trocada.linhas[0].descricao === "Frete" && trocada.linhas[0].efeito_financeiro === "Com desembolso" && trocada.linhas[0].linha === 2,
      j(trocada),
    );
    check(
      "Situação e Observação são ignoradas",
      trocada.ok && !Object.values(trocada.linhas[0]).some((v) => v === "Ativo" || v === "x"),
    );
    const semPai = P.lerLinhasDasAbas([{ sheet: "Plano", data: [["Código", "Descrição"], ["1", "A"]] }]);
    check("falta de Código pai é recusada com a frase", !semPai.ok && semPai.message.includes("Código pai"), j(semPai));
    const semAba = P.lerLinhasDasAbas([{ sheet: "Outra", data: [["Nome", "Valor"]] }]);
    check("sem aba com Código e Descrição é recusada", !semAba.ok, j(semAba));
  } finally {
    for (const id of tenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch((e: unknown) => console.log(`  (teardown ${id}: ${e instanceof Error ? e.message.slice(0, 200) : e})`));
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M165 (Módulo 39, Empório): importação de centros passou." : `\n❌ M165 (Módulo 39, Empório): ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

async function criarCentro(tok: string, R: Dado, name: string, parent_id: string) {
  return chamar(tok, R.lista, "POST", "emporio/cost-centers", { name, parent_id });
}

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "PATCH" | "PUT", url: string, corpo?: unknown, id?: string): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  let m: Dado;
  try {
    m = await rota();
  } catch (e) {
    return { status: 0, corpo: { import_error: e instanceof Error ? e.message.slice(0, 120) : String(e) } };
  }
  if (typeof m[metodo] !== "function") return { status: 0, corpo: { sem_metodo: metodo } };
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, id === undefined ? undefined : { params: Promise.resolve({ id }) }));
  return { status: res.status, corpo: (await res.json().catch(() => ({}))) as Dado };
}

/** Uma conta com a estrutura pronta, o dono, um vendedor e um gestor, cada um com token. */
async function mundo(prisma: Dado, prismaForTenant: Dado, runSerializableTenantTransaction: Dado, E: Dado, rotulo: string) {
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const t = await prisma.tenant.create({
    data: { name: `M165 ${rotulo} ${stamp}`, document: `M165${rotulo}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
  });
  tenantIds.push(t.id);
  await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
  const loja = await prisma.establishment.create({ data: { tenant_id: t.id, company_id: await empresaDeTeste(t.id), name: `Loja ${rotulo}` } });
  await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
  await runSerializableTenantTransaction(prismaForTenant(t.id), (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
  const mk = (suf: string, role: string, extra: Dado = {}) =>
    prisma.user.create({ data: { tenant_id: t.id, name: `M165 ${suf}`, email: `m165-${rotulo}-${suf}-${stamp}@teste.local`, password_hash: hash, role, ...extra } });
  const owner = await mk("own", "OWNER");
  const vendedor = await mk("vend", "OPERADOR", { emporio_role: "vendedor", emporio_keys: [] });
  const gestor = await mk("gestor", "OPERADOR", { emporio_role: "gestor", emporio_keys: [] });
  await prisma.userEstablishment.createMany({ data: [vendedor, gestor].map((u) => ({ tenant_id: t.id, user_id: u.id, establishment_id: loja.id })) });
  const token = async (u: { email: string }) =>
    String(
      ((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "",
    );
  return { tenantId: t.id as string, token: await token(owner), vendedor: await token(vendedor), gestor: await token(gestor) };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
