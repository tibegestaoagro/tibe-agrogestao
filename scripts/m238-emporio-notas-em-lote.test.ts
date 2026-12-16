/**
 * M238: Módulo 39 (Empório), Notas recebidas: a lógica pura do envio de vários XMLs de uma vez.
 * Roda: `npm run test:m238` (sem banco)
 */
import {
  aceitaveis,
  FALHA_DE_REDE,
  ESPERA_DA_FILA_MS,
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

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

const MB = 1024 * 1024;
const FRASE_1MB = "O arquivo passa de 1 MB. Uma NF-e tem bem menos que isso.";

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

  console.log("aceitaveis");
  const l = (situacao: SituacaoDoArquivo, podeAceitar?: boolean): LinhaDoLote => ({ nome: "x.xml", situacao, podeAceitar });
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

  console.log(falhas === 0 ? "\n✅ M238 verde" : `\n❌ M238: ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
}

main();
