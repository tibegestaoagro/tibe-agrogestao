import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M158: Módulo 39 (Empório), Documento Mestre, Entrega 5, Task 2: o leitor de OFX e a importação (C44 a C46, C50).
 * Roda: `npm run test:m158`
 *
 * O leitor é função pura e é provado sem banco. A importação passa pela ROTA (Request construído com token).
 * Os arquivos são fictícios, em `scripts/fixtures/ofx/`.
 */

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🏦 M158: Módulo 39 (Empório), Entrega 5: leitor de OFX e importação do extrato\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, field?: string, code?: string) =>
  r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

async function chamar(tok: string, rota: () => Promise<Dado>, metodo: "GET" | "POST", url: string, corpo?: unknown, params?: Record<string, string>): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await rota();
  const req = new Request(`http://localhost/api/v1/${url}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const res = await withBearer(tok, (): Promise<Response> => m[metodo](req, params ? { params: Promise.resolve(params) } : undefined));
  const texto = await res.text();
  let json: Dado = {};
  try {
    json = JSON.parse(texto);
  } catch {
    // sem corpo JSON
  }
  return { status: res.status, corpo: json };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const E = await import("@/lib/emporio/estrutura");
  const { lerOfx } = await import("@/lib/emporio/ofx");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const hash = await bcrypt.hash(SENHA, 4);
  const P = prisma as Dado;
  const R = { importacoes: () => import("@/app/api/v1/emporio/bank-accounts/[id]/statement-imports/route") };
  const arq = (nome: string) => readFileSync(join(process.cwd(), "scripts", "fixtures", "ofx", nome), "utf8");

  try {
    // ------------------------------------------------------------------ o leitor (sem banco)
    console.log("1. o leitor");
    const sgml = lerOfx(arq("bradesco-sgml.ofx"));
    check(
      "le_ofx_1x_sgml: formato, conta, período, saldo e 8 transações",
      sgml.ok &&
        sgml.data.format === "ofx1" &&
        sgml.data.account.acctId === "0000999-9" &&
        sgml.data.account.bankId === "237" &&
        sgml.data.period?.start === "2026-11-01" &&
        sgml.data.period?.end === "2026-11-15" &&
        sgml.data.ledger?.balance === 3820.25 &&
        sgml.data.ledger?.on === "2026-11-15" &&
        sgml.data.transactions.length === 8,
      j(sgml).slice(0, 300),
    );
    const t0 = sgml.ok ? sgml.data.transactions[0] : null;
    check("a primeira transação: FITID, dia, valor com sinal, tipo e descrição", t0?.fitid === "20261103001" && t0.postedOn === "2026-11-03" && t0.amount === 1500 && t0.trnType === "CREDIT" && t0.description === "TED RECEBIDA CLIENTE EXEMPLO A", j(t0));
    check("o débito vem negativo", sgml.ok && sgml.data.transactions[1].amount === -320.5);

    const xml = lerOfx(arq("bb-xml.ofx"));
    check(
      "le_ofx_2x_xml: formato, conta, 6 transações e saldo",
      xml.ok && xml.data.format === "ofx2" && xml.data.account.acctId === "98765-4" && xml.data.account.bankId === "001" && xml.data.transactions.length === 6 && xml.data.ledger?.balance === 1784.7,
      j(xml).slice(0, 300),
    );
    check(
      "NAME e MEMO se juntam, e a entidade &amp; é decodificada",
      xml.ok && xml.data.transactions[0].description === "PIX RECEBIDO - CLIENTE EXEMPLO D" && xml.data.transactions[3].description === "TED RECEBIDA - EMPRESA EXEMPLO E & CIA",
      j(xml.ok ? xml.data.transactions.map((t) => t.description) : xml),
    );

    const virgula = sgml.ok ? sgml.data.transactions[2] : null;
    check("valor_com_virgula_e_data_em_brasilia: 89,90 vale 89.9", virgula?.amount === 89.9, j(virgula));
    check("a data 20261112235959[-3:BRT] fica em 12/11 (o dia escrito, sem virar UTC)", sgml.ok && sgml.data.transactions[6].postedOn === "2026-11-12", j(sgml.ok ? sgml.data.transactions[6] : null));
    const mini = (trn: string) => `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>1</ACCTID></BANKACCTFROM><BANKTRANLIST>${trn}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const stmt = (data: string, valor: string) => `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>${data}<TRNAMT>${valor}<FITID>X1</STMTTRN>`;
    const semFuso = lerOfx(mini(stmt("20261105", "1.234,56")));
    check("data só com o dia, sem hora nem fuso, e milhar com ponto mais decimal com vírgula", semFuso.ok && semFuso.data.transactions[0].postedOn === "2026-11-05" && semFuso.data.transactions[0].amount === 1234.56, j(semFuso));
    const gmt = lerOfx(mini(stmt("20261101000000.000[0:GMT]", "-10.5")));
    check("hora com milésimos e fuso GMT: vale o dia escrito", gmt.ok && gmt.data.transactions[0].postedOn === "2026-11-01" && gmt.data.transactions[0].amount === -10.5, j(gmt));
    const data31 = lerOfx(mini(stmt("20261131", "1.00")));
    check("dia inexistente (31 de novembro) recusa o arquivo", !data31.ok && data31.status === 422 && data31.field === "file", j(data31));

    const mal = lerOfx(arq("malformado.ofx"));
    check("malformado: uma linha com valor inválido recusa o arquivo inteiro, 422 em file", !mal.ok && mal.status === 422 && mal.field === "file" && /MAL0002/.test(mal.message), j(mal));
    const semConta = lerOfx(mini(stmt("20261105", "1.00")).replace("<BANKACCTFROM><ACCTID>1</ACCTID></BANKACCTFROM>", ""));
    check("sem BANKACCTFROM recusa: 'sem a identificação da conta'", !semConta.ok && /sem a identificação da conta/.test(semConta.message) && semConta.field === "file", j(semConta));
    const semTrn = lerOfx(mini(""));
    check("sem nenhuma transação recusa", !semTrn.ok && semTrn.status === 422, j(semTrn));
    const semFitid = lerOfx(mini("<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261105<TRNAMT>1.00</STMTTRN>"));
    check("sem FITID recusa", !semFitid.ok && /FITID/.test(semFitid.message), j(semFitid));
    const fitidDuplo = lerOfx(mini(stmt("20261105", "1.00") + stmt("20261106", "2.00")));
    check("FITID repetido dentro do arquivo recusa", !fitidDuplo.ok && /mais de uma vez/.test(fitidDuplo.message), j(fitidDuplo));
    const longo = "L".repeat(255);
    const fitidCorte = lerOfx(mini(stmt("20261105", "1.00").replace("X1", `${longo}A`) + stmt("20261106", "2.00").replace("X1", `${longo}B`)));
    check("FITIDs que só diferem depois do 255º caractere colidem no corte: recusa 422 em file", !fitidCorte.ok && fitidCorte.status === 422 && fitidCorte.field === "file" && /mais de uma vez/.test(fitidCorte.message), j(fitidCorte));
    const lixo = lerOfx("isto nao e um ofx");
    check("texto qualquer recusa", !lixo.ok && lixo.status === 422);
    for (const bruto of ["1.234", "10.005", "10,500", "1.234,567"]) {
      const r = lerOfx(mini(stmt("20261105", bruto)));
      check(`mais_de_2_casas_recusa_o_arquivo: TRNAMT ${bruto} vira 422 em file, com a frase das casas`, !r.ok && r.status === 422 && r.field === "file" && /2 casas decimais/.test(r.message), j(r));
    }
    const saldoCasas = lerOfx(mini(stmt("20261105", "1.00")).replace("</BANKTRANLIST>", "</BANKTRANLIST><LEDGERBAL><BALAMT>3.820,255<DTASOF>20261105</LEDGERBAL>"));
    check("saldo com mais de 2 casas também recusa o arquivo", !saldoCasas.ok && saldoCasas.field === "file" && /2 casas decimais/.test(saldoCasas.message), j(saldoCasas));
    const duasCasas = lerOfx(mini(stmt("20261105", "1.5") + stmt("20261105", "-0,07").replace("X1", "X2")));
    check("1 e 2 casas continuam valendo", duasCasas.ok && duasCasas.data.transactions[0].amount === 1.5 && duasCasas.data.transactions[1].amount === -0.07, j(duasCasas));
    // O OFX real do Bradesco (02/12/2026) grava <DTASOF>00000000: data zerada é "sem data", não data inválida.
    const comSaldo = (dtasof: string, periodo: boolean) =>
      lerOfx(
        mini(stmt("20261105", "1.00"))
          .replace("<BANKTRANLIST>", periodo ? "<BANKTRANLIST><DTSTART>20261101<DTEND>20261105" : "<BANKTRANLIST>")
          .replace("</BANKTRANLIST>", `</BANKTRANLIST><LEDGERBAL><BALAMT>3.820,25<DTASOF>${dtasof}</LEDGERBAL>`),
      );
    const zeradaComPeriodo = comSaldo("00000000", true);
    check("DTASOF 00000000 (Bradesco) com período: o saldo vale no fim do período", zeradaComPeriodo.ok && zeradaComPeriodo.data.ledger?.on === "2026-11-05" && zeradaComPeriodo.data.ledger?.balance === 3820.25, j(zeradaComPeriodo));
    const zeradaSemPeriodo = comSaldo("00000000", false);
    check("DTASOF 00000000 sem período: o arquivo entra e o saldo, sem dia, fica de fora", zeradaSemPeriodo.ok && zeradaSemPeriodo.data.ledger === null && zeradaSemPeriodo.data.transactions.length === 1, j(zeradaSemPeriodo));
    const saldoDia31 = comSaldo("20261131", true);
    check("DTASOF de dia inexistente continua recusando o arquivo", !saldoDia31.ok && saldoDia31.field === "file" && /DTASOF/.test(saldoDia31.message), j(saldoDia31));

    // ------------------------------------------------------------------ o mundo
    const mkTenant = async (nome: string) => {
      const t = await prisma.tenant.create({
        data: { name: `M158 ${nome} ${stamp}`, document: `M158${nome}${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
      });
      tenantIds.push(t.id);
      await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
      await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
      return t;
    };
    const t = await mkTenant("A");
    const tB = await mkTenant("B");
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M158" } });
    const empresaB = await prisma.emporioCompany.create({ data: { tenant_id: tB.id, name: "Empresa B M158" } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const ownerRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M158 own", email: `m158-own-${stamp}@teste.local`, password_hash: hash, role: "OWNER" },
    });
    const caixaRow = await prisma.user.create({
      data: { tenant_id: t.id, name: "M158 cx", email: `m158-cx-${stamp}@teste.local`, password_hash: hash, role: "OPERADOR", emporio_role: "caixa" },
    });
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");
    const tok = await token(ownerRow.email);
    const tokCaixa = await token(caixaRow.email);

    const mkConta = (n: string) => prisma.bankAccount.create({ data: { tenant_id: t.id, name: `M158 ${n} ${stamp}`, company_id: empresa.id } });
    const contaBrad = await mkConta("Bradesco");
    const contaBB = await mkConta("BB");
    const contaB = await prisma.bankAccount.create({ data: { tenant_id: tB.id, name: `M158 conta B ${stamp}`, company_id: empresaB.id } });

    const importar = (tk: string, conta: string, nome: string, content: string) =>
      chamar(tk, R.importacoes, "POST", `emporio/bank-accounts/${conta}/statement-imports`, { file_name: nome, content }, { id: conta });
    const listar = (conta: string) => chamar(tok, R.importacoes, "GET", `emporio/bank-accounts/${conta}/statement-imports`, undefined, { id: conta });
    const contar = async () => ({
      mov: await P.cashMovement.count({ where: { tenant_id: t.id } }),
      lanc: await P.financialEntry.count({ where: { tenant_id: t.id } }),
      pag: await P.financialPayment.count({ where: { tenant_id: t.id } }),
    });
    const antes = await contar();

    // ------------------------------------------------------------------ a importação
    console.log("\n2. a primeira importação");
    const r1 = await importar(tok, contaBrad.id, "extrato-1.ofx", arq("bradesco-sgml.ofx"));
    check("importa o SGML: 201, 8 novas e 0 repetidas, formato ofx1, período e saldo", r1.status === 201 && r1.corpo.data?.new_lines === 8 && r1.corpo.data.repeated_lines === 0 && r1.corpo.data.format === "ofx1" && r1.corpo.data.period_start === "2026-11-01" && r1.corpo.data.period_end === "2026-11-15" && r1.corpo.data.bank_balance === 3820.25 && r1.corpo.data.bank_balance_on === "2026-11-15", j(r1.corpo));
    const linhas = (await P.emporioBankStatementLine.findMany({ where: { bank_account_id: contaBrad.id } })) as Dado[];
    check("as 8 linhas ficam abertas, com o valor com sinal e o tenant certo", linhas.length === 8 && linhas.every((l) => l.status === "aberta" && l.tenant_id === t.id) && Number(linhas.find((l) => l.fitid === "20261104001")?.amount) === -320.5, String(linhas.length));
    const contaGravada = await P.bankAccount.findUnique({ where: { id: contaBrad.id } });
    check("primeira_importacao_grava_a_conta: ofx_account_ref = BANKID:ACCTID", contaGravada.ofx_account_ref === "237:0000999-9", String(contaGravada.ofx_account_ref));
    const hist1 = (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, action: { in: ["conciliacao.importar", "conciliacao.conta_do_arquivo"] } } })) as Dado[];
    check("o Histórico registra a importação e a ligação da conta", hist1.some((h) => h.action === "conciliacao.importar") && hist1.some((h) => h.action === "conciliacao.conta_do_arquivo"), j(hist1.map((h) => h.action)));

    // Conflito de serialização que sobra depois das tentativas: não dá para provocar o real, então o db falha por construção.
    const { importarOfxAction } = await import("@/lib/actions/emporio-conciliacao");
    const dbConflito = new Proxy(prismaForTenant(t.id) as object, {
      get: (alvo, chave, rec) => (chave === "$transaction" ? async () => { throw Object.assign(new Error("conflito"), { code: "P2034" }); } : Reflect.get(alvo, chave, rec)),
    }) as unknown as ReturnType<typeof prismaForTenant>;
    const rConf = await importarOfxAction(dbConflito, { id: ownerRow.id, role: "OWNER" }, contaBB.id, { file_name: "conflito.ofx", content: arq("bradesco-sgml.ofx") });
    check("importar_conflito_de_serializacao: 409 IMPORT_CONFLICT em file, nunca 500", !rConf.ok && rConf.status === 409 && rConf.code === "IMPORT_CONFLICT" && rConf.field === "file", j(rConf));

    console.log("\n3. saldo informado");
    const checks = (await P.emporioBankBalanceCheck.findMany({ where: { bank_account_id: contaBrad.id } })) as Dado[];
    check(
      "saldo_do_ofx_vira_saldo_informado: origem ofx, 3820,25 em 15/11, ligado à importação",
      checks.length === 1 && checks[0].source === "ofx" && Number(checks[0].bank_balance) === 3820.25 && checks[0].balance_on.toISOString().slice(0, 10) === "2026-11-15" && checks[0].import_id === r1.corpo.data.id,
      j(checks),
    );

    console.log("\n4. o mesmo arquivo e o arquivo que repete");
    const r2 = await importar(tok, contaBrad.id, "extrato-1-de-novo.ofx", arq("bradesco-sgml.ofx"));
    check("mesmo_arquivo_duas_vezes_recusa_IMPORT_REPEATED: 409 em file", erroDe(r2, 409, "file", "IMPORT_REPEATED"), j(r2.corpo));
    const r2b = await importar(tok, contaBrad.id, "extrato-1-crlf.ofx", arq("bradesco-sgml.ofx").replace(/\n/g, "\r\n"));
    check("o mesmo conteúdo com finais de linha de Windows também é repetido", erroDe(r2b, 409, undefined, "IMPORT_REPEATED"), j(r2b.corpo));
    check("a recusa não mexeu em nada: 8 linhas, 1 importação, 1 saldo", (await P.emporioBankStatementLine.count({ where: { bank_account_id: contaBrad.id } })) === 8 && (await P.emporioBankStatementImport.count({ where: { bank_account_id: contaBrad.id } })) === 1 && (await P.emporioBankBalanceCheck.count({ where: { bank_account_id: contaBrad.id } })) === 1);

    const r3 = await importar(tok, contaBrad.id, "extrato-2.ofx", arq("bradesco-sgml-continuacao.ofx"));
    check("outro_arquivo_com_repetidas_importa_so_as_novas: 4 novas e 3 repetidas", r3.status === 201 && r3.corpo.data?.new_lines === 4 && r3.corpo.data.repeated_lines === 3, j(r3.corpo));
    check("a conta ficou com 12 linhas (8 mais 4), sem duplicar", (await P.emporioBankStatementLine.count({ where: { bank_account_id: contaBrad.id } })) === 12);
    check("as 3 repetidas continuam ligadas à primeira importação", (await P.emporioBankStatementLine.count({ where: { bank_account_id: contaBrad.id, import_id: r1.corpo.data.id } })) === 8);
    check("o segundo arquivo traz o saldo dele: 2 saldos informados", (await P.emporioBankBalanceCheck.count({ where: { bank_account_id: contaBrad.id } })) === 2);

    console.log("\n5. outra conta e arquivo ruim");
    const rOutra = await importar(tok, contaBrad.id, "outra.ofx", arq("outra-conta.ofx"));
    check("outra conta recusa: 422 OFX_OTHER_ACCOUNT em file", erroDe(rOutra, 422, "file", "OFX_OTHER_ACCOUNT"), j(rOutra.corpo));
    check("nada foi importado do arquivo de outra conta", (await P.emporioBankStatementLine.count({ where: { fitid: "OUTRA0001" } })) === 0);
    const rBB = await importar(tok, contaBB.id, "bb.ofx", arq("bb-xml.ofx"));
    check("a conta BB (sem identificador) aceita o XML e grava 001:98765-4", rBB.status === 201 && rBB.corpo.data.new_lines === 6 && rBB.corpo.data.format === "ofx2" && (await P.bankAccount.findUnique({ where: { id: contaBB.id } })).ofx_account_ref === "001:98765-4", j(rBB.corpo));
    const rBBcomBrad = await importar(tok, contaBB.id, "brad.ofx", arq("bradesco-sgml.ofx"));
    check("o arquivo do Bradesco na conta do BB também recusa OFX_OTHER_ACCOUNT", erroDe(rBBcomBrad, 422, "file", "OFX_OTHER_ACCOUNT"), j(rBBcomBrad.corpo));
    const contaC = await mkConta("sem marcação");
    const rMal = await importar(tok, contaC.id, "malformado.ofx", arq("malformado.ofx"));
    check("malformado_recusa_sem_importar_nada: 422 em file, e a conta nem ganhou identificador", erroDe(rMal, 422, "file") && (await P.emporioBankStatementLine.count({ where: { bank_account_id: contaC.id } })) === 0 && (await P.emporioBankStatementImport.count({ where: { bank_account_id: contaC.id } })) === 0 && (await P.bankAccount.findUnique({ where: { id: contaC.id } })).ofx_account_ref === null, j(rMal.corpo));

    const contaRace = await mkConta("corrida");
    const [rc1, rc2] = await Promise.all([
      importar(tok, contaRace.id, "corrida-1.ofx", arq("bradesco-sgml.ofx")),
      importar(tok, contaRace.id, "corrida-2.ofx", arq("bradesco-sgml.ofx")),
    ]);
    const stRace = [rc1.status, rc2.status].sort();
    check("dois_envios_simultaneos_do_mesmo_arquivo: um 201 e um 409 IMPORT_REPEATED, nunca 500", stRace[0] === 201 && stRace[1] === 409 && [rc1, rc2].some((r) => erroDe(r, 409, "file", "IMPORT_REPEATED")), j([rc1.corpo, rc2.corpo]).slice(0, 300));
    check("e a conta ficou com uma importação e 8 linhas", (await P.emporioBankStatementImport.count({ where: { bank_account_id: contaRace.id } })) === 1 && (await P.emporioBankStatementLine.count({ where: { bank_account_id: contaRace.id } })) === 8);

    console.log("\n6. tamanho, validação e permissão");
    const grande = await importar(tok, contaC.id, "grande.ofx", `${arq("bradesco-sgml.ofx")}\n<!-- ${"x".repeat(2 * 1024 * 1024)} -->`);
    check("acima_de_2mb_recusa: 422 FILE_TOO_LARGE em file", erroDe(grande, 422, "file", "FILE_TOO_LARGE"), j(grande.corpo).slice(0, 200));
    const semNome = await chamar(tok, R.importacoes, "POST", `emporio/bank-accounts/${contaC.id}/statement-imports`, { content: "x" }, { id: contaC.id });
    check("sem nome de arquivo: 422 em file_name", erroDe(semNome, 422, "file_name"), j(semNome.corpo));
    const semConteudo = await chamar(tok, R.importacoes, "POST", `emporio/bank-accounts/${contaC.id}/statement-imports`, { file_name: "a.ofx" }, { id: contaC.id });
    check("sem conteúdo: 422 em content (o Zod) ", erroDe(semConteudo, 422, "content"), j(semConteudo.corpo));
    const vazio = await importar(tok, contaC.id, "a.ofx", "   ");
    check("conteúdo em branco: 422 em file", erroDe(vazio, 422, "file"), j(vazio.corpo));
    const doCaixa = await importar(tokCaixa, contaC.id, "caixa.ofx", arq("outra-conta.ofx"));
    check("o Caixa não importa: 403", doCaixa.status === 403, j(doCaixa.corpo));
    const doCaixaLista = await chamar(tokCaixa, R.importacoes, "GET", `emporio/bank-accounts/${contaBrad.id}/statement-imports`, undefined, { id: contaBrad.id });
    check("o Caixa também não lista: 403", doCaixaLista.status === 403, j(doCaixaLista.corpo));

    console.log("\n7. outro tenant e listagem");
    const alheia = await importar(tok, contaB.id, "x.ofx", arq("outra-conta.ofx"));
    check("conta_de_outro_tenant_404 no POST, em bank_account_id", erroDe(alheia, 404, "bank_account_id"), j(alheia.corpo));
    const alheiaLista = await listar(contaB.id);
    check("conta de outro tenant: 404 também na listagem", erroDe(alheiaLista, 404, "bank_account_id"), j(alheiaLista.corpo));
    check("nada gravado na conta do outro tenant", (await P.emporioBankStatementLine.count({ where: { bank_account_id: contaB.id } })) === 0 && (await P.bankAccount.findUnique({ where: { id: contaB.id } })).ofx_account_ref === null);
    const inexistente = await importar(tok, "id-que-nao-existe", "x.ofx", arq("outra-conta.ofx"));
    check("conta inexistente: 404", erroDe(inexistente, 404, "bank_account_id"), j(inexistente.corpo));
    const lista = await listar(contaBrad.id);
    check("listar: 2 importações, a mais recente (a continuação) primeiro", lista.status === 200 && lista.corpo.data.length === 2 && lista.corpo.data[0].id === r3.corpo.data.id && lista.corpo.data[1].id === r1.corpo.data.id, j(lista.corpo).slice(0, 300));
    check("a listagem não vaza a conta do BB", lista.corpo.data.every((i: Dado) => i.bank_account_id === contaBrad.id));

    console.log("\n8. importar não cria lançamento");
    const depois = await contar();
    check("nao_cria_lancamento_nem_movimento: CashMovement, FinancialEntry e FinancialPayment intactos", depois.mov === antes.mov && depois.lanc === antes.lanc && depois.pag === antes.pag, `${j(antes)} -> ${j(depois)}`);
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

  console.log(falhas === 0 ? "\n✅ M158 completo" : `\n❌ M158: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
