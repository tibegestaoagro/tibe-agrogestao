/**
 * M238: Módulo 39 (Empório), Notas recebidas: a lógica pura do envio de vários XMLs de uma vez.
 * Roda: `npm run test:m238` (sem banco)
 */
import {
  aceitaveis,
  aceitaveisSemAssinatura,
  FALHA_DE_REDE,
  ESPERA_DA_FILA_MS,
  empresasDoLote,
  lojasDoLote,
  LIMITE_ATINGIDO,
  enviarComFila,
  enviarEmSequencia,
  linhaDaResposta,
  motivoDaInterrupcao,
  recusaDoLote,
  recusaLocal,
  resumoDoLote,
  type LinhaDoLote,
  type RespostaDaImportacao,
  type SituacaoDoArquivo,
} from "../src/app/(dashboard)/emporio/compras/notas/_components/lote";
import { PARTES_DO_EMPORIO, partesQueBatem } from "../src/app/(dashboard)/manual/_conteudo/indice";
import { apiPost } from "../src/lib/client-api";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const MB = 1024 * 1024;
const FRASE_1MB = "O arquivo passa de 1 MB. Uma nota fiscal tem bem menos que isso.";

async function main() {
  console.log("📦 M238: Módulo 39 (Empório): envio de vários XMLs de uma vez\n");

  console.log("recusaLocal");
  check("nota.XML pequena segue", recusaLocal({ name: "nota.XML", size: 10 }) === null);
  check("pdf é recusado", recusaLocal({ name: "danfe.pdf", size: 10 }) === "Não é um arquivo .xml.");
  check("exatamente 1 MB segue", recusaLocal({ name: "a.xml", size: MB }) === null);
  check("1 MB + 1 é recusado", recusaLocal({ name: "a.xml", size: MB + 1 }) === FRASE_1MB);

  console.log("recusaDoLote");
  check("0 pede o arquivo", recusaDoLote(0) === "Escolha o arquivo XML da nota.");
  check("101 passa do limite", recusaDoLote(101) === "Escolha até 100 arquivos por vez. Você escolheu 101.");
  check("1 segue", recusaDoLote(1) === null);
  check("100 segue", recusaDoLote(100) === null);

  console.log("linhaDaResposta");
  const imp = linhaDaResposta("a.xml", { ok: true, data: { id: "n1" } });
  check("importada", JSON.stringify(imp) === JSON.stringify({ nome: "a.xml", situacao: "importada", notaId: "n1" }), JSON.stringify(imp));
  const rep = linhaDaResposta("b.xml", { ok: false, code: "NFE_REPETIDA", message: "Já importada.", details: { id: "n9" } });
  check("repetida", rep.situacao === "repetida" && rep.notaId === "n9" && rep.mensagem === "Já importada.", JSON.stringify(rep));
  const no1 = linhaDaResposta("c.xml", { ok: false, code: "NFE_ASSINATURA_NAO_OFICIAL", message: "m", details: { pode_aceitar: true } });
  check("nao_oficial que pode aceitar", no1.situacao === "nao_oficial" && no1.podeAceitar === true, JSON.stringify(no1));
  const no2 = linhaDaResposta("d.xml", { ok: false, code: "NFE_ASSINATURA_NAO_OFICIAL", message: "m" });
  check("nao_oficial que não pode aceitar", no2.situacao === "nao_oficial" && no2.podeAceitar === false, JSON.stringify(no2));
  for (const code of ["NFE_OUTRO_CNPJ", "NFE_ASSINATURA", "NETWORK_ERROR"]) {
    const r = linhaDaResposta("e.xml", { ok: false, code, message: `msg ${code}` });
    check(`${code} é recusada`, r.situacao === "recusada" && r.mensagem === `msg ${code}`, JSON.stringify(r));
  }

  console.log("troca da cópia pelo XML original (Q688)");
  {
    const troc = linhaDaResposta("t.xml", { ok: true, data: { id: "n7", replaced_original: true } });
    check(
      "200 com replaced_original: linha trocada (não importada), com o atalho para a nota",
      JSON.stringify(troc) === JSON.stringify({ nome: "t.xml", situacao: "trocada", notaId: "n7" }),
      JSON.stringify(troc),
    );
    const FRASE_DIFERENTE = "O XML original não bate com a cópia guardada. A nota não foi trocada.";
    const dif = linhaDaResposta("u.xml", {
      ok: false,
      code: "NFE_ORIGINAL_DIFERENTE",
      message: FRASE_DIFERENTE,
      field: "file",
      details: { id: "n8", differences: ["items[3].amount"] },
    });
    check("NFE_ORIGINAL_DIFERENTE: linha de erro com a mensagem do servidor", dif.situacao === "recusada" && dif.mensagem === FRASE_DIFERENTE, JSON.stringify(dif));
    check("com o atalho para a nota de details.id", dif.notaId === "n8", JSON.stringify(dif));
    check("sem aceite a oferecer", !dif.podeAceitar && JSON.stringify([aceitaveis([dif]), aceitaveisSemAssinatura([dif])]) === "[[],[]]", JSON.stringify(dif));
    const uma = resumoDoLote([troc]);
    check("resumo: 1 trocada pela original", uma === "1 trocada pela original", uma);
    const duas = resumoDoLote([troc, troc]);
    check("resumo: 2 trocadas pela original", duas === "2 trocadas pela original", duas);
    const misto = resumoDoLote([linhaDaResposta("a.xml", { ok: true, data: { id: "n1" } }), troc, dif]);
    check("a trocada não conta como importada", misto === "1 importada, 1 trocada pela original, 1 recusada", misto);
  }

  console.log("NFE_SEM_ASSINATURA (F2a): recusada com a mensagem do servidor, nunca aceitável");
  const FRASE_SEM_ASSINATURA = "Este arquivo não é o XML original do fornecedor: falta a assinatura da nota.";
  const sa = linhaDaResposta("f.xml", { ok: false, code: "NFE_SEM_ASSINATURA", message: FRASE_SEM_ASSINATURA, field: "file" });
  check(
    "recusada, com a mensagem do servidor",
    sa.situacao === "recusada" && sa.mensagem === FRASE_SEM_ASSINATURA,
    JSON.stringify(sa),
  );
  check("sem podeAceitar", !sa.podeAceitar, JSON.stringify(sa));
  {
    const so = (xs: LinhaDoLote[]) => JSON.stringify(aceitaveis(xs));
    const base: LinhaDoLote[] = [
      { nome: "ok.xml", situacao: "importada" },
      linhaDaResposta("no.xml", { ok: false, code: "NFE_ASSINATURA_NAO_OFICIAL", message: "m", details: { pode_aceitar: true } }),
    ];
    const comSem = [...base, sa];
    check("a não oficial é aceitável (controle)", so(base) === "[1]", so(base));
    check("a linha sem assinatura não entra em aceitaveis", so(comSem) === "[1]", so(comSem));
    check("só a sem assinatura: nada aceitável", so([sa]) === "[]", so([sa]));
    // prova do lado ausente: tirar a linha nao_oficial muda o resultado, tirar a recusada não
    check("sem a linha nao_oficial, o resultado muda", so([base[0], sa]) === "[]", so([base[0], sa]));
  }

  console.log("NFE_SEM_ASSINATURA (F2b): com pode_aceitar vira nao_conferida");
  const nc = linhaDaResposta("nc.xml", { ok: false, code: "NFE_SEM_ASSINATURA", message: FRASE_SEM_ASSINATURA, details: { pode_aceitar: true } });
  check("situacao nao_conferida com podeAceitar", nc.situacao === "nao_conferida" && nc.podeAceitar === true, JSON.stringify(nc));
  check("leva a mensagem do servidor", nc.mensagem === FRASE_SEM_ASSINATURA, JSON.stringify(nc));
  for (const [rotulo, details] of [
    ["pode_aceitar false", { pode_aceitar: false }],
    ["pode_aceitar string", { pode_aceitar: "true" }],
    ["pode_aceitar 1", { pode_aceitar: 1 }],
    ["details vazio", {}],
    ["details nulo", null],
  ] as Array<[string, unknown]>) {
    const r = linhaDaResposta("nc2.xml", { ok: false, code: "NFE_SEM_ASSINATURA", message: "m", details: details as never });
    check(`sem aceite verdadeiro (${rotulo}): continua recusada, sem podeAceitar`, r.situacao === "recusada" && !r.podeAceitar, JSON.stringify(r));
  }
  {
    const outra = linhaDaResposta("o.xml", { ok: false, code: "NFE_ASSINATURA", message: "m", details: { pode_aceitar: true } });
    check("pode_aceitar em outro código não vira nao_conferida", outra.situacao === "recusada", JSON.stringify(outra));
    const lc = (xs: LinhaDoLote[]) => JSON.stringify(aceitaveisSemAssinatura(xs));
    const lo = (xs: LinhaDoLote[]) => JSON.stringify(aceitaveis(xs));
    const no = linhaDaResposta("no.xml", { ok: false, code: "NFE_ASSINATURA_NAO_OFICIAL", message: "m", details: { pode_aceitar: true } });
    const misto: LinhaDoLote[] = [{ nome: "ok.xml", situacao: "importada" }, no, nc, sa, nc];
    check("aceitaveisSemAssinatura devolve só as nao_conferida (índices 2 e 4)", lc(misto) === "[2,4]", lc(misto));
    check("aceitaveis não inclui as nao_conferida (só o índice 1)", lo(misto) === "[1]", lo(misto));
    check("nao_conferida sem podeAceitar não é aceitável", lc([{ nome: "x.xml", situacao: "nao_conferida" }]) === "[]");
    check("a nao_oficial não entra em aceitaveisSemAssinatura", lc([no]) === "[]", lc([no]));
    check("lista vazia: nada", lc([]) === "[]" && lo([]) === "[]");
  }

  console.log("NFE_OUTRO_CNPJ (F2a): lista de empresas do details");
  const EMP = [
    { nome: "Da Mata Sementes", documento: "11222333000181" },
    { nome: "Outra Empresa", documento: null },
  ];
  const oc = linhaDaResposta("g.xml", {
    ok: false,
    code: "NFE_OUTRO_CNPJ",
    message: "Esta nota é para o CNPJ 99.888.777/0001-61, que não é de nenhuma empresa desta conta. Empresas da conta: ...",
    field: "file",
    details: { empresas: EMP },
  });
  check("recusada", oc.situacao === "recusada", JSON.stringify(oc));
  check("sem podeAceitar", !oc.podeAceitar, JSON.stringify(oc));
  check("empresas preenchida com as duas", JSON.stringify(oc.empresas) === JSON.stringify(EMP), JSON.stringify(oc.empresas));
  check("tem mensagem (não vazia)", typeof oc.mensagem === "string" && oc.mensagem.length > 0, String(oc.mensagem));
  check(
    "a mensagem do lote não repete a lista de empresas",
    !String(oc.mensagem).includes("Da Mata Sementes") && !String(oc.mensagem).includes("Outra Empresa"),
    String(oc.mensagem),
  );
  const malformados: Array<[string, unknown]> = [
    ["lista de números", { empresas: [1, 2, 3] }],
    ["empresas ausente", { outra: 1 }],
    ["empresas não é lista", { empresas: "x" }],
    ["objetos sem nome", { empresas: [{ documento: "1" }] }],
    ["details nulo", null],
  ];
  for (const [rotulo, details] of malformados) {
    let r: LinhaDoLote | null = null;
    let erro = "";
    try {
      r = linhaDaResposta("h.xml", {
        ok: false,
        code: "NFE_OUTRO_CNPJ",
        message: "Esta nota é para o CNPJ 99.888.777/0001-61, que não é de nenhuma empresa desta conta.",
        details: details as never,
      });
    } catch (e) {
      erro = String(e);
    }
    check(
      `details malformado (${rotulo}): recusada, sem empresas, sem exceção`,
      r !== null && r.situacao === "recusada" && (r.empresas === undefined || r.empresas.length === 0),
      erro || JSON.stringify(r),
    );
  }

  console.log("empresasDoLote");
  const comEmpresas = (empresas: { nome: string; documento: string | null }[]): LinhaDoLote => ({
    nome: "x.xml",
    situacao: "recusada",
    empresas,
  });
  check("lista vazia devolve []", JSON.stringify(empresasDoLote([])) === "[]");
  check("linhas sem empresas devolvem []", JSON.stringify(empresasDoLote([{ nome: "x.xml", situacao: "importada" }])) === "[]");
  const dois = empresasDoLote([comEmpresas(EMP), comEmpresas(EMP)]);
  check("duas linhas com as mesmas empresas: uma só vez cada", JSON.stringify(dois) === JSON.stringify(EMP), JSON.stringify(dois));
  const mistas = empresasDoLote([
    comEmpresas([EMP[1]]),
    { nome: "y.xml", situacao: "importada" },
    comEmpresas([EMP[0], EMP[1], { nome: "Terceira", documento: "55666777000100" }]),
  ]);
  check(
    "união na ordem em que aparecem, sem repetir",
    JSON.stringify(mistas.map((e) => e.nome)) === JSON.stringify(["Outra Empresa", "Da Mata Sementes", "Terceira"]),
    JSON.stringify(mistas),
  );
  const homonimas = empresasDoLote([
    comEmpresas([{ nome: "Filial", documento: "11222333000181" }, { nome: "Filial", documento: null }]),
  ]);
  check("mesmo nome com documentos diferentes não se funde", homonimas.length === 2, JSON.stringify(homonimas));

  console.log("NFE_OUTRO_CNPJ (Q518): lojas com CNPJ no details");
  const LOJAS = [
    { nome: "Loja Centro", documento: "20000001000143" },
    { nome: "Loja Norte", documento: "20000002000198" },
  ];
  const MSG_COM_LOJAS =
    "Esta nota é para o CNPJ 99.888.777/0001-61, que não é de nenhuma empresa desta conta. Empresas da conta: Da Mata Sementes (11.222.333/0001-81). Lojas com CNPJ: Loja Centro (20.000.001/0001-43), Loja Norte (20.000.002/0001-98). Se algum estiver errado, corrija em Configurações > Empresas ou em Lojas.";
  const ocl = linhaDaResposta("i.xml", { ok: false, code: "NFE_OUTRO_CNPJ", message: MSG_COM_LOJAS, field: "file", details: { empresas: EMP, lojas: LOJAS } });
  check("lojas preenchida com as duas", JSON.stringify(ocl.lojas) === JSON.stringify(LOJAS), JSON.stringify(ocl.lojas));
  check(
    "a linha curta ainda extrai o CNPJ da mensagem nova, sem repetir empresas nem lojas",
    ocl.mensagem === "Nota para o CNPJ 99.888.777/0001-61, que não é de nenhuma empresa desta conta.",
    String(ocl.mensagem),
  );
  const semLojas = linhaDaResposta("j.xml", { ok: false, code: "NFE_OUTRO_CNPJ", message: "m", details: { empresas: EMP } });
  check("resposta antiga, sem details.lojas: recusada, sem lojas e sem exceção", semLojas.situacao === "recusada" && semLojas.lojas === undefined, JSON.stringify(semLojas));
  const MSG_SEM_EMPRESA = "Esta nota é para o CNPJ 99.888.777/0001-61, que não é de nenhuma empresa desta conta. A conta ainda não tem empresa cadastrada: cadastre em Configurações > Empresas.";
  const semEmpresa = linhaDaResposta("s.xml", { ok: false, code: "NFE_OUTRO_CNPJ", message: MSG_SEM_EMPRESA, field: "file", details: { empresas: [], lojas: [] } });
  check("conta sem empresa nem loja: a linha guarda a frase inteira, com o caminho para cadastrar (o aviso acima não aparece)", semEmpresa.situacao === "recusada" && semEmpresa.mensagem === MSG_SEM_EMPRESA, JSON.stringify(semEmpresa));
  for (const [rotulo, details] of [
    ["lojas não é lista", { lojas: "x" }],
    ["lista de números", { lojas: [1, 2] }],
    ["objetos sem nome", { lojas: [{ documento: "1" }] }],
    ["details nulo", null],
  ] as Array<[string, unknown]>) {
    let r: LinhaDoLote | null = null;
    let erro = "";
    try {
      r = linhaDaResposta("k.xml", { ok: false, code: "NFE_OUTRO_CNPJ", message: "m", details: details as never });
    } catch (e) {
      erro = String(e);
    }
    check(`details.lojas malformado (${rotulo}): recusada, sem lojas, sem exceção`, r !== null && r.situacao === "recusada" && (r.lojas === undefined || r.lojas.length === 0), erro || JSON.stringify(r));
  }
  const umaLinha = (lojas: { nome: string; documento: string | null }[]): LinhaDoLote => ({ nome: "x.xml", situacao: "recusada", lojas });
  check("lojasDoLote vazio devolve []", JSON.stringify(lojasDoLote([])) === "[]" && JSON.stringify(lojasDoLote([{ nome: "x.xml", situacao: "importada" }])) === "[]");
  const duasLojas = lojasDoLote([umaLinha(LOJAS), umaLinha(LOJAS)]);
  check("duas linhas com as mesmas lojas: uma só vez cada", JSON.stringify(duasLojas) === JSON.stringify(LOJAS), JSON.stringify(duasLojas));
  check("lojasDoLote não mistura com as empresas", JSON.stringify(lojasDoLote([comEmpresas(EMP)])) === "[]" && JSON.stringify(empresasDoLote([umaLinha(LOJAS)])) === "[]");

  console.log("aceitaveis");
  const l =(situacao: SituacaoDoArquivo, podeAceitar?: boolean): LinhaDoLote => ({ nome: "x.xml", situacao, podeAceitar });
  const lista = [l("importada"), l("nao_oficial", true), l("recusada"), l("nao_oficial", false), l("nao_oficial", true)];
  check("índices 1 e 4", JSON.stringify(aceitaveis(lista)) === "[1,4]", JSON.stringify(aceitaveis(lista)));

  console.log("resumoDoLote");
  const varias = (s: SituacaoDoArquivo, n: number) => Array.from({ length: n }, () => l(s));
  const r1 = resumoDoLote([...varias("importada", 3), ...varias("repetida", 2), ...varias("nao_oficial", 2), ...varias("recusada", 3)]);
  check("resumo completo", r1 === "3 importadas, 2 já estavam no Tibé, 2 com assinatura não oficial, 3 recusadas", r1);
  const r2 = resumoDoLote([l("importada"), l("nao_enviada"), l("esperando")]);
  check("singular e sem esperando", r2 === "1 importada, 1 não enviada", r2);
  const r3 = resumoDoLote([l("repetida"), ...varias("nao_enviada", 2)]);
  check("1 já estava / 2 não enviadas", r3 === "1 já estava no Tibé, 2 não enviadas", r3);

  const r4 = resumoDoLote([...varias("nao_oficial", 1), ...varias("nao_conferida", 1)]);
  check("uma não oficial e uma não conferida, nessa ordem", r4 === "1 com assinatura não oficial, 1 não conferida", r4);
  const r5 = resumoDoLote([...varias("importada", 1), ...varias("nao_oficial", 2), ...varias("nao_conferida", 3), ...varias("recusada", 1)]);
  check("plural da não conferida entre a não oficial e a recusada", r5 === "1 importada, 2 com assinatura não oficial, 3 não conferidas, 1 recusada", r5);
  const r6 = resumoDoLote([...varias("nao_conferida", 2)]);
  check("só não conferidas", r6 === "2 não conferidas", r6);

  console.log("motivoDaInterrupcao");
  const SESSAO = "Sua sessão expirou. Entre de novo e envie os arquivos que ficaram como Não enviada.";
  const REDE = "Sem conexão com o Tibé. Confira a internet e envie de novo os arquivos que ficaram como Não enviada.";
  check("sessão expirada no último envio para", motivoDaInterrupcao(["OK", "UNAUTHORIZED"]) === SESSAO);
  check("três falhas de rede seguidas param", motivoDaInterrupcao([FALHA_DE_REDE, FALHA_DE_REDE, FALHA_DE_REDE]) === REDE);
  check("duas falhas de rede seguidas seguem", motivoDaInterrupcao([FALHA_DE_REDE, FALHA_DE_REDE]) === null);
  check(
    "falha de rede intercalada com sucesso segue",
    motivoDaInterrupcao([FALHA_DE_REDE, "OK", FALHA_DE_REDE, FALHA_DE_REDE]) === null,
  );
  check("nenhum envio ainda segue", motivoDaInterrupcao([]) === null);

  console.log("enviarEmSequencia");
  async function rodar(total: number, deveParar: (chamadas: number[]) => boolean, lancaEm?: number) {
    const chamadas: number[] = [];
    let emAndamento = false;
    let sobreposto = false;
    const devolvido = await enviarEmSequencia(
      total,
      async (i) => {
        if (emAndamento) sobreposto = true;
        emAndamento = true;
        chamadas.push(i);
        await new Promise((r) => setTimeout(r, 5));
        emAndamento = false;
        if (i === lancaEm) throw new Error("falha de rede");
      },
      () => deveParar(chamadas),
    );
    return { chamadas, sobreposto, devolvido };
  }
  const a = await rodar(3, () => false);
  check("chama 0, 1, 2 em ordem", a.chamadas.join(",") === "0,1,2" && a.devolvido === 3, a.chamadas.join(","));
  check("nunca dois ao mesmo tempo", !a.sobreposto);
  const b = await rodar(3, (c) => c.length >= 1);
  check("para depois do índice 0 e devolve 1", b.chamadas.join(",") === "0" && b.devolvido === 1, `${b.chamadas.join(",")} / ${b.devolvido}`);
  const c = await rodar(3, () => false, 1);
  check("exceção no 1 não impede o 2", c.chamadas.join(",") === "0,1,2" && c.devolvido === 3, `${c.chamadas.join(",")} / ${c.devolvido}`);

  console.log("enviarComFila");
  const LIMITE: RespostaDaImportacao = { ok: false, code: LIMITE_ATINGIDO, message: "Muitos envios em pouco tempo." };
  const OK: RespostaDaImportacao = { ok: true, data: { id: "n1" } };
  check("a constante e a espera", LIMITE_ATINGIDO === "RATE_LIMITED" && ESPERA_DA_FILA_MS === 60_000);
  {
    const respostas = [LIMITE, LIMITE, OK];
    let envios = 0;
    const esperas: number[] = [];
    const dormidas: number[] = [];
    const res = await enviarComFila(
      async () => respostas[envios++],
      (ate) => esperas.push(ate.getTime()),
      () => false,
      async (ms) => {
        dormidas.push(ms);
      },
      () => 1_000,
    );
    check("duas recusas e depois ok devolve o ok", res !== null && res.ok === true);
    check("enviou 3 vezes", envios === 3, String(envios));
    check("avisou 2 esperas com agora + 60 s", esperas.length === 2 && esperas.every((t) => t === 1_000 + 60_000), esperas.join(","));
    check("cada espera é um dormir(60000)", dormidas.length === 2 && dormidas.every((ms) => ms === 60_000), dormidas.join(","));
  }
  {
    let envios = 0;
    let parar = false;
    const res = await enviarComFila(
      async () => {
        envios += 1;
        return LIMITE;
      },
      () => {},
      () => parar,
      async () => {
        parar = true;
      },
      () => 0,
    );
    check("parar durante a espera devolve null", res === null);
    check("sem nova chamada depois do parar", envios === 1, String(envios));
  }
  {
    let envios = 0;
    let esperou = false;
    const res = await enviarComFila(
      async () => {
        envios += 1;
        return LIMITE;
      },
      () => {
        esperou = true;
      },
      () => true,
      async () => {
        esperou = true;
      },
      () => 0,
    );
    check("Parar já ligado quando vem o limite: null, sem aoEsperar nem dormir", res === null && envios === 1 && !esperou);
  }
  {
    let envios = 0;
    let esperou = false;
    const repetida: RespostaDaImportacao = { ok: false, code: "NFE_REPETIDA", message: "Já importada." };
    const res = await enviarComFila(
      async () => {
        envios += 1;
        return repetida;
      },
      () => {
        esperou = true;
      },
      () => false,
      async () => {
        esperou = true;
      },
      () => 0,
    );
    check("NFE_REPETIDA volta na hora, sem espera", res === repetida && envios === 1 && !esperou);
  }
  check(
    "RATE_LIMITED não interrompe o lote",
    motivoDaInterrupcao([LIMITE_ATINGIDO, LIMITE_ATINGIDO, LIMITE_ATINGIDO]) === null,
  );

  console.log("busca do Manual");
  for (const termo of ["lote", "vários XML"]) {
    const s = partesQueBatem(termo, PARTES_DO_EMPORIO).map((p) => p.slug);
    check(`"${termo}" traz notas-recebidas`, s.includes("notas-recebidas"), s.join(","));
  }

  console.log("429 sem corpo do Tibé (C05, Q665)");
  {
    const original = globalThis.fetch;
    const responder = async (status: number, corpo: unknown) => {
      globalThis.fetch = (async () => new Response(corpo === null ? null : JSON.stringify(corpo), { status })) as typeof fetch;
      return apiPost("/api/v1/emporio/fiscal-notes/import", {});
    };
    try {
      const sem = await responder(429, null);
      check(
        "C05: 429 sem corpo vira RATE_LIMITED com a frase do servidor",
        sem.ok === false && sem.code === "RATE_LIMITED" && sem.message === "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo.",
        JSON.stringify(sem),
      );
      const com = await responder(429, { error: { code: "OUTRO", message: "Frase do servidor" } });
      check(
        "C05: 429 com corpo do Tibé não muda",
        com.ok === false && com.code === "OUTRO" && com.message === "Frase do servidor",
        JSON.stringify(com),
      );
      const erro = await responder(500, null);
      check(
        "C05: 500 sem corpo continua ERROR e Erro inesperado",
        erro.ok === false && erro.code === "ERROR" && erro.message === "Erro inesperado",
        JSON.stringify(erro),
      );
    } finally {
      globalThis.fetch = original;
    }
  }

  console.log(falhas === 0 ? "\n✅ M238 verde" : `\n❌ M238: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main();
