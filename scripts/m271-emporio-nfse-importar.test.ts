import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M271: Módulo 39 (Empório), Q577 a Q580: a nota de serviço (NFS-e) entra pelo mesmo Importar e vira nota pendente.
 * Roda: `npm run test:m271` (precisa do `openssl` no PATH e do Redis local).
 *
 * 1 o que é gravado; 2 repetida e tomador de fora; 3 retenção; 4 pessoa física, BOM e descrição longa;
 * 5 assinatura não oficial; 6 permissão e a action sem a rota; 7 a rota escolhe o leitor pela raiz;
 * 8 lançar, desfazer e descartar.
 */

import { cnpjDeTeste, cpfDeTeste, criarPkiDeTeste, desinstalarPkiDeTeste, instalarPkiDeTeste, limparPkiDeTeste, type Folha } from "./_nfe-de-teste";
import { assinarCte, montarCteXml } from "./_cte-de-teste";
import { assinarNfse, montarNfseXml, PRESTADOR_DE_TESTE, TOMADOR_DE_TESTE, type OpcoesNfse } from "./_nfse-de-teste";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🛠️ M271: Módulo 39 (Empório), Q577 a Q580: importar a NFS-e pelo XML\n");

const DIA = 86_400_000;
const stamp = Date.now().toString(36);
const SENHA = "SenhaForte#2026";
const PRESTADOR = PRESTADOR_DE_TESTE.cnpj;
const TOMADOR = TOMADOR_DE_TESTE.cnpj;
const TRANSP = cnpjDeTeste("12121271");
const OUTRA_CA = cnpjDeTeste("34343471");
const FORA = cnpjDeTeste("31313171");
const tenantIds: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;
type Resp = { status: number; corpo: Dado };
const j = (x: unknown) => JSON.stringify(x);
const erroDe = (r: Resp, status: number, code: string, field?: string) =>
  r.status === status && r.corpo?.error?.code === code && (field === undefined || r.corpo?.error?.field === field);

async function chamar(tok: string, corpo: unknown): Promise<Resp> {
  const { withBearer } = await import("./_escopo-de-requisicao");
  const m = await import("@/app/api/v1/emporio/received-invoices/route");
  const req = new Request("http://localhost/api/v1/emporio/received-invoices", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const res = await withBearer(tok, (): Promise<Response> => m.POST(req));
  return { status: res.status, corpo: await res.json().catch(() => ({})) };
}

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  const { prisma, prismaForTenant } = await import("@/lib/prisma");
  const { runSerializableTenantTransaction } = await import("@/lib/financial");
  const { resetLoginRateLimit } = await import("@/lib/rate-limit");
  const { hojeEmBrasilia } = await import("@/lib/emporio/datas");
  const { formatarChave } = await import("@/lib/emporio/nfe/chave");
  const { reaisBr } = await import("@/lib/numero-br");
  const E = await import("@/lib/emporio/estrutura");
  const notas = await import("@/lib/actions/emporio-notas");
  const nfse = await import("@/lib/actions/emporio-notas-nfse");
  const { desfazerLancamentoDaNotaAction } = await import("@/lib/actions/emporio-notas-desfazer");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const P = prisma as Dado;

  desinstalarPkiDeTeste();
  const pki = criarPkiDeTeste(TRANSP, OUTRA_CA);
  const userIds: string[] = [];
  const hoje = new Date(`${hojeEmBrasilia()}T00:00:00.000Z`);

  try {
    instalarPkiDeTeste(pki);
    const hash = await bcrypt.hash(SENHA, 4);

    const t = await prisma.tenant.create({
      data: { name: `M271 ${stamp}`, document: `M271${stamp}`.slice(0, 14), plan: "grupo", status: "trial", trial_ends_at: new Date(Date.now() + DIA) },
    });
    tenantIds.push(t.id);
    await prisma.tenantProfile.create({ data: { tenant_id: t.id, profile_type: "emporio", active: true } });
    await prisma.tenantFeature.create({ data: { tenant_id: t.id, feature_key: "emporio", enabled: true } });
    const db = prismaForTenant(t.id) as Dado;
    await runSerializableTenantTransaction(db, (tx: Dado) => E.garantirEstruturaDoEmporio(tx));
    const empresa = await prisma.emporioCompany.create({ data: { tenant_id: t.id, name: "Empresa M271", document: TOMADOR } });
    const loja = await prisma.establishment.create({ data: { tenant_id: t.id, name: "Loja M271", company_id: empresa.id } });
    const banco = await prisma.bankAccount.create({ data: { tenant_id: t.id, company_id: empresa.id, name: "Conta M271", bank: "Banco M271" } });

    const mkUser = async (nome: string, emporioRole?: string) => {
      const u = await prisma.user.create({
        data: {
          tenant_id: t.id, name: `M271 ${nome}`, email: `m271-${nome}-${stamp}@teste.local`, password_hash: hash,
          role: emporioRole ? "OPERADOR" : "OWNER", ...(emporioRole ? { emporio_role: emporioRole as Dado } : {}),
        },
      });
      userIds.push(u.id);
      return u;
    };
    const token = async (email: string) =>
      String(((await (await rotaTok.POST(new Request("http://localhost/api/v1/auth/token", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: SENHA }),
      }))).json()) as Dado)?.data?.access_token ?? "");

    const dono = await mkUser("dono");
    const gestor = await mkUser("gestor", "gestor");
    const atorDe = (u: Dado) => ({ id: u.id as string, role: u.role as Dado, email: u.email as string });
    const ator = atorDe(dono);
    const tk = { dono: await token(dono.email), gestor: await token(gestor.email) };
    const zerarLimites = async () => {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    };

    let seq = 2000;
    const montar = (over: OpcoesNfse = {}, folha: Folha = pki.nfse) => {
      seq += 1;
      const numero = Number(over.numero ?? seq);
      const { xml, chave } = montarNfseXml({ numero, ...over });
      return { numero, chave, xml: assinarNfse(folha)(xml) };
    };
    const importar = async (xml: string, extra: Dado = {}, quem = ator) => {
      await zerarLimites();
      return (await nfse.importarNfseAction(db, quem, { file_name: "nfse.xml", content: xml, ...extra })) as Dado;
    };
    const enviar = async (tok: string, xml: string, extra: Dado = {}) => {
      await zerarLimites();
      return chamar(tok, { file_name: "nfse.xml", content: xml, ...extra });
    };
    const historico = async (where: Dado) => (await P.emporioAuditLog.findMany({ where: { tenant_id: t.id, ...where } })) as Dado[];
    const contar = async () => ({
      notas: await P.emporioReceivedInvoice.count({ where: { tenant_id: t.id } }),
      fornecedores: await P.emporioSupplier.count({ where: { tenant_id: t.id } }),
      lanc: await P.financialEntry.count({ where: { tenant_id: t.id } }),
    });

    // 1 -------------------------------------------------------------------------------------------------------
    console.log("1. o que é gravado (Q577 a Q579)");
    const primeira = montar();
    const antes = await contar();
    const r1 = await importar(primeira.xml);
    const n1 = r1.ok ? r1.data : null;
    check("pendente, nfse, chave de 50, xml assinado", n1?.status === "pendente" && n1.document_kind === "nfse" && n1.access_key === primeira.chave && primeira.chave.length === 50 && n1.origin === "xml_assinado" && n1.signature_official === true, j(r1).slice(0, 500));
    check("número, série e protocolo (nDFSe)", n1?.number === primeira.numero && n1.series === 900 && n1.protocol === "5550001", j([n1?.number, n1?.series, n1?.protocol]));
    check("emissão da DPS e autorização do dhProc", n1?.issued_at === "2026-11-10T13:30:00.000Z" && n1.authorized_at === "2026-11-10T13:31:00.000Z", j([n1?.issued_at, n1?.authorized_at]));
    check("a empresa é a do tomador, sem loja sugerida", n1?.company.id === empresa.id && n1.suggested_establishment_id === null, j(n1?.company));
    check("totais: 480, sem desconto, resto zero", n1?.totals.invoice === 480 && n1.total_invoice === 480 && n1.totals.products === 480 && n1.totals.discount === 0 && n1.totals.freight === 0 && n1.totals.insurance === 0 && n1.totals.other === 0 && n1.totals.ipi === 0 && n1.totals.icms_st === 0, j(n1?.totals));
    const i1 = n1?.items?.[0];
    check("um item SERVICO-140101", n1?.items.length === 1 && i1.item_number === 1 && i1.supplier_code === "SERVICO-140101" && i1.description === "Manutencao inventada de sistema" && i1.unit === "UN" && i1.quantity === 1 && i1.unit_price === 480 && i1.amount === 480 && i1.discount === 0 && i1.cfop === "" && i1.ncm === null && i1.ean === null && i1.in_total === true, j(n1?.items));
    check("sem parcelas, transportadora nem frete; natureza do xTribNac", n1?.installments.length === 0 && n1.carrier_name === null && n1.carrier_document === null && n1.freight_payer === null && n1.operation_nature === "Servico inventado de manutencao", j(n1));
    const infoEsperada = ["Manutencao inventada de sistema", "Competência: 01/11/2026", `Valor do serviço: ${reaisBr(480)}`, `Valor líquido: ${reaisBr(480)}`, "Informacao inventada"].join("\n");
    check("informações, uma por linha, sem falar em retenção", n1?.additional_info === infoEsperada, j(n1?.additional_info));
    const forn = (await P.emporioSupplier.findMany({ where: { tenant_id: t.id, document: PRESTADOR } })) as Dado[];
    check("o prestador virou fornecedor", forn.length === 1 && n1?.supplier.id === forn[0].id && forn[0].name === PRESTADOR_DE_TESTE.nome && forn[0].person_kind === "pj", j(forn));
    const h1 = await historico({ target_id: n1?.id });
    check("histórico nota.importar com NFS-e, chave e arquivo", h1.length === 1 && h1[0].action === "nota.importar" && h1[0].summary.startsWith(`Importou a NFS-e ${primeira.numero} de ${PRESTADOR_DE_TESTE.nome} (chave ${formatarChave(primeira.chave)}, arquivo `) && /arquivo [0-9a-f]{64}\)$/.test(h1[0].summary), j(h1.map((h) => h.summary)));
    check("não cria lançamento", (await contar()).lanc === antes.lanc && (await contar()).notas === antes.notas + 1);

    // 2 -------------------------------------------------------------------------------------------------------
    console.log("\n2. repetida e tomador de fora da conta");
    const rRep = await importar(primeira.xml);
    check("a mesma de novo: 409 NFE_REPETIDA com o id", !rRep.ok && rRep.status === 409 && rRep.code === "NFE_REPETIDA" && rRep.field === "file" && rRep.details?.id === n1?.id, j(rRep));
    const antes2 = await contar();
    const rFora = await importar(montar({ tomador: { cnpj: FORA, nome: "Outra Inventada" } }).xml);
    check("tomador de fora: NFE_OUTRO_CNPJ, 'Quem tomou este serviço é'", !rFora.ok && rFora.code === "NFE_OUTRO_CNPJ" && rFora.field === "file" && rFora.message.startsWith("Quem tomou este serviço é o CNPJ "), j(rFora));
    const rCpf = await importar(montar({ tomador: { cpf: cpfDeTeste("111222333"), nome: "Pessoa Inventada" } }).xml);
    check("tomador pessoa física: a recusa diz CPF", !rCpf.ok && rCpf.code === "NFE_OUTRO_CNPJ" && rCpf.message.startsWith("Quem tomou este serviço é o CPF "), j(rCpf));
    check("as recusas não criam nota nem fornecedor", j(await contar()) === j(antes2));

    // 3 -------------------------------------------------------------------------------------------------------
    console.log("\n3. com retenção: o a pagar é o líquido");
    const rRet = await importar(montar({ servico: "1000.00", liquido: "938.50" }).xml);
    const ret = rRet.ok ? rRet.data : null;
    check("totais: produtos 1000, desconto 61,50, nota 938,50", ret?.totals.products === 1000 && ret.totals.discount === 61.5 && ret.totals.invoice === 938.5, j(ret?.totals ?? rRet));
    check("o item leva o valor do serviço e o desconto", ret?.items[0].amount === 1000 && ret.items[0].unit_price === 1000 && ret.items[0].discount === 61.5, j(ret?.items));
    const infoRet = String(ret?.additional_info ?? "");
    check(
      "informações: descontos, a frase das retenções e o líquido",
      infoRet.includes(`Descontos e retenções: ${reaisBr(61.5)}. O Tibé lança o valor líquido a pagar ao prestador. Se houver imposto retido, a guia dele se lança à parte, em A pagar.\nValor líquido: ${reaisBr(938.5)}`),
      infoRet,
    );

    // 4 -------------------------------------------------------------------------------------------------------
    console.log("\n4. pessoa física, BOM e descrição de 2.000 caracteres (Foco 6)");
    const linha = "Servico inventado   de manutencao, linha longa.\n";
    const descricao = `${linha.repeat(50).slice(0, 1999)}.`;
    const cpf = cpfDeTeste("222333444");
    const longa = montar({ emitente: { cpf, nome: "Prestador Pessoa Fisica" }, descricao });
    const rLonga = await importar(`\uFEFF${longa.xml}`);
    const lg = rLonga.ok ? rLonga.data : null;
    check("importa a de pessoa física com BOM", lg?.status === "pendente" && lg.emitter_document === cpf, j(rLonga).slice(0, 400));
    const d = String(lg?.items[0].description ?? "");
    const emUmaLinha = descricao.replace(/\s+/g, " ");
    check("item em uma linha, espaços colapsados, até 120", d.length > 100 && d.length <= 120 && !/[\r\n]/.test(d) && !d.includes("  ") && emUmaLinha.startsWith(d), j([d.length, d]));
    const infoLonga = String(lg?.additional_info ?? "");
    check("informações com a descrição inteira e até 5.000", infoLonga.startsWith(`${descricao}\nCompetência: `) && infoLonga.length <= 5000, String(infoLonga.length));
    const fornPf = (await P.emporioSupplier.findFirst({ where: { tenant_id: t.id, document: cpf } })) as Dado;
    check("fornecedor pessoa física", fornPf?.person_kind === "pf", j(fornPf));

    // 5 -------------------------------------------------------------------------------------------------------
    console.log("\n5. assinatura não oficial");
    const naoOficial = montar({}, pki.nfseFora);
    const antes5 = await contar();
    const rNao = await enviar(tk.dono, naoOficial.xml);
    check("sem aceite: 422 com pode_aceitar, emissor e autoridade em details", erroDe(rNao, 422, "NFE_ASSINATURA_NAO_OFICIAL", "file") && rNao.corpo.error.details?.pode_aceitar === true && !!rNao.corpo.error.details.emissor && !!rNao.corpo.error.details.autoridade, j(rNao.corpo));
    check("não grava nota", j(await contar()) === j(antes5));
    const hRec = await historico({ action: "nota.recusada_certificado" });
    check("a recusa vai para o Histórico como NFS-e", hRec.length === 1 && hRec[0].summary.startsWith("Recusou uma NFS-e assinada fora da ICP-Brasil (titular ") && /arquivo [0-9a-f]{64}\)$/.test(hRec[0].summary), j(hRec.map((h) => h.summary)));
    const rTexto = await enviar(tk.dono, naoOficial.xml, { aceitar_sem_assinatura: true });
    check("aceitar_sem_assinatura não serve", erroDe(rTexto, 422, "NFE_ASSINATURA_NAO_OFICIAL"), j(rTexto.corpo));
    const rStr = await importar(naoOficial.xml, { aceitar_assinatura_nao_oficial: "true" });
    check("na action, o aceite só vale com true de verdade", !rStr.ok && rStr.code === "NFE_ASSINATURA_NAO_OFICIAL", j(rStr));
    const rSim = await enviar(tk.dono, naoOficial.xml, { aceitar_assinatura_nao_oficial: true });
    check("com aceite: 201, não oficial, com emissor e quem aceitou", rSim.status === 201 && rSim.corpo.data.signature_official === false && !!rSim.corpo.data.signature_issuer && rSim.corpo.data.signature_accepted_by?.id === dono.id, j(rSim.corpo).slice(0, 400));
    const hSim = await historico({ target_id: rSim.corpo.data?.id });
    check("histórico do aceite", hSim.some((h) => h.action === "nota.importar_assinatura_nao_oficial" && h.summary.startsWith(`Importou a NFS-e ${naoOficial.numero} de `) && h.summary.includes("aceitando a assinatura não oficial de ")), j(hSim.map((h) => h.summary)));
    const semAss = montar().xml.replace(/<Signature [\s\S]*?<\/Signature>/, "");
    const rSem = await enviar(tk.dono, semAss, { aceitar_sem_assinatura: true, aceitar_assinatura_nao_oficial: true });
    check("sem assinatura: 422 NFSE_SEM_ASSINATURA mesmo com os dois aceites", erroDe(rSem, 422, "NFSE_SEM_ASSINATURA", "file"), j(rSem.corpo));

    // 6 -------------------------------------------------------------------------------------------------------
    console.log("\n6. permissão das notas");
    const xml6 = montar().xml;
    const antes6 = await contar();
    const rGestor = await importar(xml6, {}, atorDe(gestor));
    check("na action, o gestor é recusado", !rGestor.ok && rGestor.status === 403 && rGestor.message.includes("cuidar das notas recebidas"), j(rGestor));
    check("pela rota, 403", (await enviar(tk.gestor, xml6)).status === 403);
    check("e nada é gravado", j(await contar()) === j(antes6));

    // 7 -------------------------------------------------------------------------------------------------------
    console.log("\n7. a rota escolhe o leitor pela raiz (Q580)");
    const rRota = await enviar(tk.dono, montar().xml);
    check("NFS-e pela rota: 201 e nfse", rRota.status === 201 && rRota.corpo.data.document_kind === "nfse", j(rRota.corpo).slice(0, 400));
    // Declaração sobrando na raiz (a canonicalização exclusiva a ignora): a NFS-e é testada antes do CT-e.
    const comCte = montar().xml.replace("<NFSe ", '<NFSe xmlns:c="http://www.portalfiscal.inf.br/cte" ');
    const rCom = await enviar(tk.dono, comCte);
    check("NFS-e que também declara o namespace do CT-e: continua NFS-e", rCom.status === 201 && rCom.corpo.data.document_kind === "nfse", j(rCom.corpo).slice(0, 400));
    const xmlCte = montarCteXml({
      emitente: { cnpj: TRANSP, nome: "Transportadora Inventada M271" }, numero: 910,
      toma4: { cnpj: TOMADOR, nome: "Tomadora Inventada" }, assinar: assinarCte(pki.emitente),
    }).xml;
    const rCte = await enviar(tk.dono, xmlCte);
    check("o CT-e na mesma rota continua cte", rCte.status === 201 && rCte.corpo.data.document_kind === "cte", j(rCte.corpo).slice(0, 400));
    const rGrande = await enviar(tk.dono, "a".repeat(2_100_000));
    check("corpo grande demais: a frase não fala só em NF-e", erroDe(rGrande, 422, "FILE_TOO_LARGE", "file") && !rGrande.corpo.error.message.includes("NF-e"), j(rGrande.corpo));

    // 8 -------------------------------------------------------------------------------------------------------
    console.log("\n8. lançar, desfazer e descartar");
    const centro = (await runSerializableTenantTransaction(db, (tx: Dado) => E.idDoCentroDeSistema(tx, "a_classificar"))) as string;
    const lancar = async (id: string, payment: Dado) =>
      (await notas.lancarNotaAction(db, ator, id, {
        establishment_id: loja.id, purchased_at: hoje, received: true, cost_center_id: centro,
        items: [{ item_number: 1, destination: "despesa" }],
        payment, confirmar_saldo_negativo: true,
      } as Dado)) as Dado;
    const contasDaNota = async (invoice_id: string) =>
      (
        (await P.emporioReceivedInvoiceEntry.findMany({
          where: { tenant_id: t.id, invoice_id },
          include: { financial_entry: { include: { payments: { include: { cash_movements: true } } } } },
        })) as Dado[]
      ).map((e) => e.financial_entry);

    const aPrazo = await lancar(n1?.id, { kind: "parcelas", installments: [{ due_date: new Date("2027-03-10T00:00:00Z"), amount: 480 }] });
    const contas = await contasDaNota(n1?.id);
    check("a prazo: lançada como despesa", aPrazo.ok && aPrazo.data.launched_as === "despesa", j(aPrazo).slice(0, 500));
    check("uma conta a pagar de 480 no fornecedor", contas.length === 1 && Number(contas[0].amount) === 480 && contas[0].status === "pending" && contas[0].emporio_supplier_id === forn[0]?.id, j(contas));
    const item = await P.emporioReceivedInvoiceItem.findFirst({ where: { invoice_id: n1?.id } });
    check("o item fica com consumption_class nao_se_aplica", item?.consumption_class === "nao_se_aplica", j(item));
    const volta = (await desfazerLancamentoDaNotaAction(db, ator, n1?.id, { reason: "teste" })) as Dado;
    check("desfazer volta a pendente", volta.ok && volta.data.status === "pendente", j(volta).slice(0, 400));

    const aVista = await lancar(n1?.id, { kind: "a_vista", paid_from: { bank_account_id: banco.id } });
    const pagas = (await contasDaNota(n1?.id)).filter((c) => c.status !== "cancelled");
    const movimentos = pagas.flatMap((c) => c.payments.flatMap((p: Dado) => p.cash_movements));
    check("à vista: conta paga", aVista.ok && pagas.length === 1 && pagas[0].status === "paid" && Number(pagas[0].amount) === 480, j([aVista.ok ? "ok" : aVista, pagas]));
    check("um movimento de saída de 480 na conta bancária", movimentos.length === 1 && movimentos[0].direction === "saida" && Number(movimentos[0].amount) === 480 && movimentos[0].bank_account_id === banco.id, j(movimentos));

    // Com retenção, o que se deve ao prestador é o líquido (Q579).
    const lancRet = await lancar(ret?.id, { kind: "parcelas", installments: [{ due_date: new Date("2027-03-10T00:00:00Z"), amount: 938.5 }] });
    const contasRet = await contasDaNota(ret?.id);
    check("com retenção: a conta a pagar nasce com o líquido, 938,50", lancRet.ok && contasRet.length === 1 && Number(contasRet[0].amount) === 938.5, j([lancRet.ok ? "ok" : lancRet, contasRet]));

    const outra = await importar(montar().xml);
    const desc = (await notas.descartarNotaAction(db, ator, outra.data?.id, { reason: "teste de descarte" })) as Dado;
    check("descartar funciona", desc.ok && desc.data.status === "descartada", j(desc).slice(0, 400));
  } finally {
    desinstalarPkiDeTeste();
    limparPkiDeTeste(pki);
    try {
      for (const id of userIds) await resetLoginRateLimit("emporio-nfe", id);
    } catch {
      // Redis fora: o limite expira sozinho
    }
    for (const id of tenantIds) {
      try {
        // FKs NoAction: vínculos, ligações e notas antes de conta e produto
        await prisma.emporioSupplierItemLink.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoiceEntry.deleteMany({ where: { tenant_id: id } });
        await prisma.emporioReceivedInvoice.deleteMany({ where: { tenant_id: id } });
        await prisma.tenant.delete({ where: { id } });
      } catch (e) {
        check("limpeza: o tenant apaga", false, (e as Error).message.slice(0, 200));
      }
    }
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M271 passou" : `\n❌ M271: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
