import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M250: máquinas usadas do Empório, anexos da ficha (fotos e PDF no Blob privado).
 * Armazém FALSO: a suíte nunca fala com a Vercel. O token de envio é assinado localmente com uma chave inventada.
 * Roda: `npm run test:m250` (precisa do Redis local).
 */

import { chaveDeTeste, limparMundo, montarMundo, novaMaquina, type MundoDeMaquina } from "./_maquina-de-teste";
import { abrirTurnoDeTeste } from "./_emporio-turno";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 300)}`}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dado = any;

async function rodar(nome: string, fn: () => Promise<void>) {
  console.log(`\n${nome}`);
  try {
    await fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? (e.stack ?? e.message).split("\n").slice(0, 5).join(" | ") : String(e));
  }
}

const recusa = (r: Dado, code: string, field?: string, status?: number) =>
  !r.ok && r.code === code && (field === undefined || r.field === field) && (status === undefined || r.status === status);

const MB = 1024 * 1024;
const CHAVE_FALSA = "vercel_blob_rw_lojadeteste_chaveinventada";
const FRASE_DESLIGADOS = "Os anexos estão desligados nesta conta: falta configurar o armazenamento.";
/** O que nenhuma resposta (fora a do token) pode carregar. */
const vaza = (r: unknown) => /blob\.vercel-storage\.com|pathname|emporio\//.test(JSON.stringify(r));

/** O armazém falso: o que o navegador "enviou" fica em `arquivos`. */
const arquivos = new Map<string, { mime_type: string; bytes: Uint8Array }>();
const apagados: string[] = [];
let quebrado = false;
const cai = () => {
  if (quebrado) throw new Error("rede caiu: https://loja.private.blob.vercel-storage.com/segredo");
};
const falso = {
  async conferir(pathname: string) {
    cai();
    const a = arquivos.get(pathname);
    return a ? { mime_type: a.mime_type, size_bytes: a.bytes.byteLength } : null;
  },
  async ler(pathname: string) {
    cai();
    const a = arquivos.get(pathname);
    return a ? new Blob([a.bytes as Uint8Array<ArrayBuffer>]).stream() : null;
  },
  async apagar(pathname: string) {
    cai();
    apagados.push(pathname);
    arquivos.delete(pathname);
  },
};
const enviar = (pathname: string, mime_type = "image/jpeg", tamanho = 3) =>
  arquivos.set(pathname, { mime_type, bytes: new Uint8Array(tamanho).fill(7) });

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  process.env.BLOB_READ_WRITE_TOKEN = CHAVE_FALSA;
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const M = await import("@/lib/actions/emporio-maquinas-usadas");
  const X = (await import("@/lib/actions/emporio-maquinas-anexos")) as Dado;
  const V = (await import("@/lib/actions/emporio-vendas")) as Dado;
  const { getPayloadFromClientToken } = await import("@vercel/blob/client");
  // O adaptador de verdade, guardado antes da troca: a seção 10 o exercita com a rede desligada.
  const real = { ...X.armazemDoBlob };
  // As rotas usam o armazém padrão: troca os métodos dele, para nada sair da máquina.
  Object.assign(X.armazemDoBlob, falso);

  const ids: string[] = [];
  try {
    const A = await montarMundo("G");
    ids.push(A.tenantId);
    const B = await montarMundo("H");
    ids.push(B.tenantId);
    const owner = A.owner;

    const maquina = async (w: MundoDeMaquina = A, extra: Dado = {}) => {
      const r = (await novaMaquina(w, extra)) as Dado;
      if (!r.ok) throw new Error(`máquina: ${JSON.stringify(r)}`);
      return r.data as Dado;
    };
    const ler = async (id: string) => ((await M.lerMaquinaAction(A.db, owner, id)) as Dado).data;
    const pedir = (machineId: string, extra: Dado = {}, ator = owner, w = A) =>
      X.autorizarEnvioAction(w.db, ator, machineId, { file_name: "foto.jpg", mime_type: "image/jpeg", size_bytes: 3, ...extra });
    const confirmar = (machineId: string, pathname: string, extra: Dado = {}, ator = owner, w = A) =>
      X.confirmarAnexoAction(w.db, ator, machineId, { pathname, file_name: "foto.jpg", ...extra }, falso);
    const abrir = (machineId: string, anexoId: string, ator = owner, w = A) => X.lerAnexoAction(w.db, ator, machineId, anexoId, falso);
    const apagar = (machineId: string, anexoId: string, ator = owner, w = A) => X.apagarAnexoAction(w.db, ator, machineId, anexoId, falso);
    /** O caminho completo: pede o token, "envia" e confirma. */
    const anexar = async (machineId: string, file_name = "foto.jpg", mime = "image/jpeg") => {
      const t = await pedir(machineId, { file_name, mime_type: mime });
      if (!t.ok) throw new Error(`token: ${JSON.stringify(t)}`);
      enviar(t.data.pathname, mime);
      const c = await confirmar(machineId, t.data.pathname, { file_name });
      if (!c.ok) throw new Error(`confirmar: ${JSON.stringify(c)}`);
      return { id: c.data.id as string, pathname: t.data.pathname as string };
    };
    const linhas = (machineId: string) => P.emporioUsedMachineAttachment.findMany({ where: { machine_id: machineId } });
    const noHistorico = (machineId: string, action: string) => P.emporioAuditLog.count({ where: { target_id: machineId, action } });

    await rodar("1. O token de envio", async () => {
      check("anexos ligados com a chave", X.anexosLigados() === true);
      const m = await maquina();
      const antes = Date.now();
      const r = await pedir(m.id);
      check("emite", r.ok, r);
      const caminho = new RegExp(`^emporio/${A.tenantId}/${m.id}/[0-9a-f-]{36}$`);
      check("caminho montado no servidor: emporio/conta/máquina/uuid", caminho.test(r.data?.pathname ?? ""), r.data);
      const p = getPayloadFromClientToken(r.data.client_token) as Dado;
      check(
        "o token vale só para o caminho, o tipo e 10 MB, sem sobrescrita nem sufixo",
        p.pathname === r.data.pathname && JSON.stringify(p.allowedContentTypes) === '["image/jpeg"]' && p.maximumSizeInBytes === 10 * MB && p.allowOverwrite === false && p.addRandomSuffix === false,
        p,
      );
      check("e expira em 15 minutos", p.validUntil >= antes + 15 * 60_000 && p.validUntil <= Date.now() + 15 * 60_000, p.validUntil - antes);
      check("dois pedidos, dois caminhos", (await pedir(m.id)).data.pathname !== r.data.pathname);
      for (const mime of ["image/png", "image/webp", "application/pdf"]) check(`aceita ${mime}`, (await pedir(m.id, { mime_type: mime })).ok);
      const html = await pedir(m.id, { mime_type: "text/html" });
      check("text/html recusado", recusa(html, "VALIDATION_ERROR", "mime_type", 422), html);
      check("10 MB exatos passam", (await pedir(m.id, { size_bytes: 10 * MB })).ok);
      const onze = await pedir(m.id, { size_bytes: 11 * MB });
      check("11 MB recusado", recusa(onze, "VALIDATION_ERROR", "size_bytes", 422), onze);
      const vazio = await pedir(m.id, { size_bytes: 0 });
      check("arquivo vazio recusado", recusa(vazio, "VALIDATION_ERROR", "size_bytes"), vazio);
      const semNome = await pedir(m.id, { file_name: "   " });
      check("sem nome", recusa(semNome, "VALIDATION_ERROR", "file_name"), semNome);
      const longo = await pedir(m.id, { file_name: "a".repeat(201) });
      check("nome com 201 caracteres", recusa(longo, "VALIDATION_ERROR", "file_name"), longo);
      const vend = await pedir(m.id, {}, A.vendSemChave);
      check("vendedor sem a chave: 403", recusa(vend, "FORBIDDEN", undefined, 403), vend);
      check("vendedor com a chave pede", (await pedir(m.id, {}, A.vendComChave)).ok);
      check("pedir token não grava anexo", (await linhas(m.id)).length === 0);
    });

    await rodar("2. Confirmar", async () => {
      const m = await maquina();
      const t = await pedir(m.id);
      const antesDeEnviar = await confirmar(m.id, t.data.pathname);
      check("sem o arquivo no Blob, recusa", recusa(antesDeEnviar, "ATTACHMENT_NOT_SENT", "pathname", 404), antesDeEnviar);
      enviar(t.data.pathname, "image/png", 1234);
      const r = await confirmar(m.id, t.data.pathname, { file_name: "  Nota\r\nfiscal.png " });
      check("confirma, com tipo e tamanho lidos no Blob", r.ok && r.data.mime_type === "image/png" && r.data.size_bytes === 1234, r);
      check("nome sem caractere de controle", r.data?.file_name === "Notafiscal.png", r.data);
      check("a resposta não carrega o caminho", !vaza(r), r);
      const de_novo = await confirmar(m.id, t.data.pathname);
      check("confirmar de novo devolve o mesmo anexo", de_novo.ok && de_novo.data.id === r.data.id && de_novo.data.file_name === "Notafiscal.png", de_novo);
      check("uma linha só, uma linha só no Histórico", (await linhas(m.id)).length === 1 && (await noHistorico(m.id, "maquina.anexo.enviar")) === 1);
      const ficha = await ler(m.id);
      check("a ficha lista o anexo sem caminho", ficha.attachments.length === 1 && ficha.attachments[0].id === r.data.id && !vaza(ficha), ficha.attachments);

      const par = await pedir(m.id);
      enviar(par.data.pathname);
      const [p1, p2] = await Promise.all([confirmar(m.id, par.data.pathname), confirmar(m.id, par.data.pathname)]);
      check("duas confirmações ao mesmo tempo: o mesmo anexo", p1.ok && p2.ok && p1.data.id === p2.data.id && (await linhas(m.id)).length === 2, [p1, p2]);
    });

    await rodar("2b. Caractere invisível no nome", async () => {
      const m = await maquina();
      const t = await pedir(m.id);
      enviar(t.data.pathname);
      const r = await confirmar(m.id, t.data.pathname, { file_name: `nota${String.fromCodePoint(0x202e)}gpj.exe${String.fromCodePoint(0x200b)}` });
      check("sem U+202E nem U+200B", r.ok && r.data.file_name === "notagpj.exe", r);
    });

    await rodar("3. O caminho tem de ser desta conta e desta máquina", async () => {
      const m = await maquina();
      const outra = await maquina();
      const mb = await maquina(B);
      const deOutra = (await pedir(outra.id)).data.pathname as string;
      const deB = (await pedir(mb.id, {}, B.owner, B)).data.pathname as string;
      const meu = (await pedir(m.id)).data.pathname as string;
      const uuid = meu.split("/").at(-1);
      for (const [nome, caminho] of [
        ["de outra máquina", deOutra],
        ["de outra conta", deB],
        ["da conta B com a máquina de A", `emporio/${B.tenantId}/${m.id}/${uuid}`],
        ["com subpasta depois do prefixo", `emporio/${A.tenantId}/${m.id}/../${outra.id}/${uuid}`],
        ["sem uuid", `emporio/${A.tenantId}/${m.id}/qualquer.jpg`],
        ["com sobra depois do uuid", `${meu}.exe`],
      ]) {
        enviar(caminho);
        const r = await confirmar(m.id, caminho);
        check(`caminho ${nome}: recusado`, recusa(r, "VALIDATION_ERROR", "pathname", 422), r);
        check(`caminho ${nome}: nada é apagado do Blob`, arquivos.has(caminho));
      }
      check("nenhuma linha", (await linhas(m.id)).length === 0);
    });

    await rodar("4. O que está no Blob é que vale", async () => {
      const m = await maquina();
      for (const [nome, mime, tamanho, campo] of [
        ["text/html", "text/html", 10, "mime_type"],
        ["11 MB", "image/jpeg", 11 * MB, "size_bytes"],
        ["vazio", "image/jpeg", 0, "size_bytes"],
      ] as const) {
        const t = await pedir(m.id);
        enviar(t.data.pathname, mime, tamanho);
        const r = await confirmar(m.id, t.data.pathname);
        check(`no Blob ${nome}: recusa`, recusa(r, "VALIDATION_ERROR", campo, 422), r);
        check(`no Blob ${nome}: apagado do Blob`, apagados.includes(t.data.pathname) && !arquivos.has(t.data.pathname));
      }
      check("nenhuma linha", (await linhas(m.id)).length === 0);
    });

    await rodar("5. Ler e apagar", async () => {
      const m = await maquina();
      const outra = await maquina();
      const a = await anexar(m.id, "laudo.pdf", "application/pdf");
      arquivos.get(a.pathname)!.mime_type = "text/html";
      const l = await abrir(m.id, a.id);
      check("lê, com o tipo GRAVADO mesmo que o Blob diga outro", l.ok && l.data.mime_type === "application/pdf" && l.data.file_name === "laudo.pdf", l.ok ? l.data.mime_type : l);
      check("o conteúdo é o do Blob", l.ok && new Uint8Array(await new Response(l.data.stream).arrayBuffer()).join() === "7,7,7");
      check("quem vê a ficha lê, mesmo sem a chave", (await abrir(m.id, a.id, A.vendSemChave)).ok);
      const semChave = await apagar(m.id, a.id, A.vendSemChave);
      check("mas não apaga: 403", recusa(semChave, "FORBIDDEN", undefined, 403), semChave);

      const lerX = await abrir(outra.id, a.id);
      const apagarX = await apagar(outra.id, a.id);
      check("anexo de uma máquina pedido por outra: 404", recusa(lerX, "NOT_FOUND", undefined, 404) && recusa(apagarX, "NOT_FOUND", undefined, 404), [lerX, apagarX]);

      const mb = await maquina(B);
      for (const [nome, id] of [["na máquina de A", m.id], ["na máquina dele", mb.id]]) {
        const lerB = await abrir(id, a.id, B.owner, B);
        const apagarB = await apagar(id, a.id, B.owner, B);
        check(`conta B ${nome}: 404 ao ler e apagar`, recusa(lerB, "NOT_FOUND", undefined, 404) && recusa(apagarB, "NOT_FOUND", undefined, 404), [lerB, apagarB]);
      }
      const pedirB = await pedir(m.id, {}, B.owner, B);
      const confirmarB = await confirmar(m.id, a.pathname, {}, B.owner, B);
      check("conta B não pede token nem confirma", recusa(pedirB, "NOT_FOUND", undefined, 404) && recusa(confirmarB, "NOT_FOUND", undefined, 404), [pedirB, confirmarB]);
      check("nada disso mexeu no arquivo", arquivos.has(a.pathname) && (await ler(m.id)).attachments.length === 1);

      const r = await apagar(m.id, a.id);
      check("apaga", r.ok && r.data.id === a.id && !vaza(r), r);
      check("o armazém recebe apagar", apagados.includes(a.pathname));
      check("some da ficha", (await ler(m.id)).attachments.length === 0);
      const linha = (await linhas(m.id))[0];
      check("a linha fica marcada, com Histórico", linha.deleted_at !== null && (await noHistorico(m.id, "maquina.anexo.apagar")) === 1);
      const de_novo = await apagar(m.id, a.id);
      check("apagar de novo: 404", recusa(de_novo, "NOT_FOUND", undefined, 404), de_novo);
      check("ler o apagado: 404", recusa(await abrir(m.id, a.id), "NOT_FOUND", undefined, 404));
      enviar(a.pathname);
      const volta = await confirmar(m.id, a.pathname);
      check("confirmar o caminho de um apagado não ressuscita", recusa(volta, "ATTACHMENT_DELETED", "pathname", 409) && (await ler(m.id)).attachments.length === 0, volta);

      const sumido = await anexar(m.id);
      arquivos.delete(sumido.pathname);
      const s = await abrir(m.id, sumido.id);
      check("arquivo que sumiu do Blob: 404 com frase", recusa(s, "ATTACHMENT_FILE_MISSING", undefined, 404) && /armazenamento/.test(s.message), s);
    });

    await rodar("6. O Blob fora do ar", async () => {
      const m = await maquina();
      const a = await anexar(m.id);
      const t = await pedir(m.id);
      enviar(t.data.pathname);
      const console_ = console.error;
      const escrito: string[] = [];
      console.error = (...x: unknown[]) => void escrito.push(x.join(" "));
      quebrado = true;
      try {
        const c = await confirmar(m.id, t.data.pathname);
        const l = await abrir(m.id, a.id);
        check("confirmar e ler: 502, não 500", recusa(c, "ATTACHMENTS_UNAVAILABLE", undefined, 502) && recusa(l, "ATTACHMENTS_UNAVAILABLE", undefined, 502), [c, l]);
        const d = await apagar(m.id, a.id);
        check("apagar vale mesmo com o Blob fora", d.ok && (await ler(m.id)).attachments.length === 0, d);
      } finally {
        quebrado = false;
        console.error = console_;
      }
      check("a falha vai ao console sem URL, caminho nem chave", escrito.length === 3 && !escrito.some((e) => vaza(e) || e.includes(CHAVE_FALSA) || e.includes("segredo")), escrito);
    });

    await rodar("7. Vendida anexa e apaga; arquivada não recebe", async () => {
      const m = await maquina(A, { price: 60000, stage: "disponivel" });
      const antiga = await anexar(m.id);
      await abrirTurnoDeTeste(A.db, owner, A.L1);
      const apresentacao = (await P.productPresentation.findFirst({ where: { emporio_product_id: m.emporio_product_id } })).id;
      const venda = await V.venderAction(A.db, owner, {
        operation_key: chaveDeTeste("vd"),
        establishment_id: A.L1,
        customer_id: A.clienteId,
        items: [{ emporio_product_id: m.emporio_product_id, presentation_id: apresentacao, quantity: 1, unit_price: 60000 }],
        payments: [{ kind: "fiado", amount: 60000 }],
      });
      check("vende", venda.ok && (await ler(m.id)).stage === "vendida", venda);
      const nova = await anexar(m.id, "recibo.pdf", "application/pdf");
      check("anexa depois da venda", (await ler(m.id)).attachments.some((x: Dado) => x.id === nova.id));
      check("apaga depois da venda", (await apagar(m.id, antiga.id)).ok);

      const morta = await maquina(A, { entry_mode: "awaiting_invoice", entry_date: undefined, entry_cost: undefined });
      const velho = await anexar(morta.id);
      const pendente = (await pedir(morta.id)).data.pathname as string;
      enviar(pendente);
      const arq = await M.arquivarMaquinaAction(A.db, owner, morta.id);
      if (!arq.ok) throw new Error(`arquivar: ${JSON.stringify(arq)}`);
      const t = await pedir(morta.id);
      const c = await confirmar(morta.id, pendente);
      check("arquivada: nem token nem confirmação", recusa(t, "MACHINE_ARCHIVED", undefined, 409) && recusa(c, "MACHINE_ARCHIVED", undefined, 409), [t, c]);
      check("arquivada: lê e apaga o que já tinha", (await abrir(morta.id, velho.id)).ok && (await apagar(morta.id, velho.id)).ok);
    });

    await rodar("8. Sem o token do Blob", async () => {
      const m = await maquina();
      const a = await anexar(m.id);
      delete process.env.BLOB_READ_WRITE_TOKEN;
      try {
        check("anexos desligados", X.anexosLigados() === false);
        const lida = await M.lerMaquinaAction(A.db, owner, m.id);
        check("a ficha lê normal", lida.ok && (lida as Dado).data.attachments.length === 1, lida);
        for (const [nome, r] of [
          ["token", await pedir(m.id)],
          ["confirmação", await confirmar(m.id, a.pathname)],
          ["leitura", await abrir(m.id, a.id)],
          ["apagar", await apagar(m.id, a.id)],
        ] as const) {
          check(`${nome}: 503 ATTACHMENTS_OFF com a frase`, recusa(r, "ATTACHMENTS_OFF", undefined, 503) && (r as Dado).message === FRASE_DESLIGADOS, r);
        }
        check("nada mudou", (await linhas(m.id))[0].deleted_at === null && arquivos.has(a.pathname));
      } finally {
        process.env.BLOB_READ_WRITE_TOKEN = CHAVE_FALSA;
      }
    });

    await rodar("9. Rotas", async () => {
      const { withBearer } = await import("./_escopo-de-requisicao");
      const bcrypt = (await import("bcryptjs")).default;
      const rotaTok = await import("@/app/api/v1/auth/token/route");
      const senha = "SenhaDeTeste1!";
      const token = async (userId: string) => {
        const u = await P.user.update({ where: { id: userId }, data: { password_hash: await bcrypt.hash(senha, 4) } });
        const res = await rotaTok.POST(
          new Request("http://localhost/api/v1/auth/token", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: u.email, password: senha }),
          }),
        );
        return String(((await res.json()) as Dado)?.data?.access_token ?? "");
      };
      const tokA = await token(owner.id);
      const tokB = await token(B.owner.id);

      const R = {
        token: () => import("@/app/api/v1/emporio/used-machines/[id]/attachments/token/route"),
        confirma: () => import("@/app/api/v1/emporio/used-machines/[id]/attachments/route"),
        anexo: () => import("@/app/api/v1/emporio/used-machines/[id]/attachments/[attachmentId]/route"),
      };
      const chamar = async (tok: string | null, rota: () => Promise<Dado>, metodo: "GET" | "POST" | "DELETE", params: Dado, corpo?: unknown) => {
        const mod = await rota();
        const req = new Request("http://localhost/api/v1/emporio/used-machines/x/attachments", {
          method: metodo,
          headers: { "content-type": "application/json" },
          ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        });
        const res: Response = await withBearer(tok, (): Promise<Response> => mod[metodo](req, { params: Promise.resolve(params) }));
        const json = res.headers.get("content-type")?.includes("application/json");
        return { status: res.status, headers: res.headers, corpo: (json ? await res.json() : await res.text()) as Dado };
      };
      const erro = (r: Dado, status: number, field?: string, code?: string) =>
        r.status === status && (field === undefined || r.corpo?.error?.field === field) && (code === undefined || r.corpo?.error?.code === code);

      const m = await maquina();
      const pedidoBom = { file_name: 'Laudo "final" da máquina.pdf', mime_type: "application/pdf", size_bytes: 3 };
      const t = await chamar(tokA, R.token, "POST", { id: m.id }, pedidoBom);
      check("POST token: client_token e pathname", t.status === 200 && !!t.corpo.data.client_token && t.corpo.data.pathname.startsWith(`emporio/${A.tenantId}/${m.id}/`), t.corpo);
      const semTipo = await chamar(tokA, R.token, "POST", { id: m.id }, { ...pedidoBom, mime_type: undefined });
      check("sem mime_type: 422 no campo, em português", erro(semTipo, 422, "mime_type") && /foto|PDF/i.test(semTipo.corpo.error.message), semTipo.corpo);
      const texto = await chamar(tokA, R.token, "POST", { id: m.id }, { ...pedidoBom, size_bytes: "3" });
      check("size_bytes em texto: 422 no campo", erro(texto, 422, "size_bytes"), texto.corpo);

      enviar(t.corpo.data.pathname, "application/pdf");
      const c = await chamar(tokA, R.confirma, "POST", { id: m.id }, { pathname: t.corpo.data.pathname, file_name: pedidoBom.file_name });
      check("POST confirma: 201, sem caminho nem URL", c.status === 201 && !!c.corpo.data.id && !vaza(c.corpo), c.corpo);
      const semCaminho = await chamar(tokA, R.confirma, "POST", { id: m.id }, { file_name: "x.pdf" });
      check("sem pathname: 422", semCaminho.status === 422, semCaminho.corpo);
      const id = c.corpo.data?.id as string;
      const p = { id: m.id, attachmentId: id };

      const g = await chamar(tokA, R.anexo, "GET", p);
      check("GET transmite o arquivo", g.status === 200 && g.corpo === String.fromCharCode(7, 7, 7), g.corpo);
      check(
        "cabeçalhos: privado, nosniff e o tipo gravado",
        g.headers.get("cache-control") === "private, no-store" && g.headers.get("x-content-type-options") === "nosniff" && g.headers.get("content-type") === "application/pdf",
        [...g.headers],
      );
      const disposicao = g.headers.get("content-disposition") ?? "";
      check(
        "Content-Disposition inline, nome codificado, sem injeção",
        disposicao === `inline; filename="Laudo _final_ da m_quina.pdf"; filename*=UTF-8''Laudo%20%22final%22%20da%20m%C3%A1quina.pdf`,
        disposicao,
      );
      const rec = await chamar(tokA, R.token, "POST", { id: m.id }, pedidoBom);
      enviar(rec.corpo.data.pathname, "application/pdf");
      const estranho = await chamar(tokA, R.confirma, "POST", { id: m.id }, { pathname: rec.corpo.data.pathname, file_name: "it's (1)*.pdf\r\nSet-Cookie: x=1" });
      const g2 = await chamar(tokA, R.anexo, "GET", { id: m.id, attachmentId: estranho.corpo.data.id });
      const d2 = g2.headers.get("content-disposition") ?? "";
      check("quebra de linha, aspas simples, parênteses e asterisco não escapam do cabeçalho", g2.status === 200 && !g2.headers.get("set-cookie") && /^inline; filename="[A-Za-z0-9._ -]*"; filename\*=UTF-8''[A-Za-z0-9._~%!-]*$/.test(d2), d2);

      check("sem sessão: 401", (await chamar(null, R.anexo, "GET", p)).status === 401);
      const lerB = await chamar(tokB, R.anexo, "GET", p);
      const delB = await chamar(tokB, R.anexo, "DELETE", p);
      const tokenB = await chamar(tokB, R.token, "POST", { id: m.id }, pedidoBom);
      const confB = await chamar(tokB, R.confirma, "POST", { id: m.id }, { pathname: t.corpo.data.pathname, file_name: "x.pdf" });
      check("conta B: 404 nas quatro rotas", [lerB, delB, tokenB, confB].every((r) => r.status === 404), [lerB.status, delB.status, tokenB.status, confB.status]);

      const del = await chamar(tokA, R.anexo, "DELETE", p);
      check("DELETE: { id }", del.status === 200 && del.corpo.data.id === id && !vaza(del.corpo), del.corpo);
      check("depois, GET e DELETE dão 404", (await chamar(tokA, R.anexo, "GET", p)).status === 404 && (await chamar(tokA, R.anexo, "DELETE", p)).status === 404);

      delete process.env.BLOB_READ_WRITE_TOKEN;
      try {
        const off = await chamar(tokA, R.token, "POST", { id: m.id }, pedidoBom);
        check("rota sem a chave: 503 ATTACHMENTS_OFF", erro(off, 503, undefined, "ATTACHMENTS_OFF") && off.corpo.error.message === FRASE_DESLIGADOS, off.corpo);
      } finally {
        process.env.BLOB_READ_WRITE_TOKEN = CHAVE_FALSA;
      }
    });
    const dorme = (ms: number) => new Promise<"pendurado">((ok) => setTimeout(() => ok("pendurado"), ms));
    /** O erro (ou o valor) da chamada, ou "pendurado" se ela não sair no tempo do teste. */
    const saida = (p: Promise<unknown>) => Promise.race([p.then((v) => ({ valor: v }), (e: unknown) => ({ erro: (e as Error).constructor.name })), dorme(1500)]);

    await rodar("10. O prazo de cada chamada", async () => {
      check("o prazo de produção é de 8 segundos", X.prazoDoBlob.ms === 8000, X.prazoDoBlob);
      let sinal: AbortSignal | undefined;
      const nunca = await saida(X.comPrazo((s: AbortSignal) => ((sinal = s), new Promise(() => {})), 40));
      check("chamada que nunca termina sai no prazo", JSON.stringify(nunca) === '{"erro":"PrazoDoBlobEstourado"}', nunca);
      check("e o sinal é abortado", sinal?.aborted === true);

      const antes = await saida(X.comPrazo(async (s: AbortSignal) => ((sinal = s), "pronto"), 40));
      await dorme(120);
      check("a que termina antes devolve, e o sinal não é abortado depois", JSON.stringify(antes) === '{"valor":"pronto"}' && sinal?.aborted === false, [antes, sinal?.aborted]);

      let soltas = 0;
      const conta = () => void (soltas += 1);
      process.on("unhandledRejection", conta);
      const tarde = await saida(X.comPrazo(() => new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error("tarde")), 90)), 30));
      await dorme(200);
      process.off("unhandledRejection", conta);
      check("a que rejeita depois do prazo não vira rejeição sem dono", JSON.stringify(tarde) === '{"erro":"PrazoDoBlobEstourado"}' && soltas === 0, [tarde, soltas]);
    });

    await rodar("11. O adaptador do Blob, com a rede desligada", async () => {
      const { MockAgent, getGlobalDispatcher, setGlobalDispatcher } = await import("undici");
      const antigo = getGlobalDispatcher();
      const rede = new MockAgent();
      rede.disableNetConnect();
      setGlobalDispatcher(rede);
      const api = rede.get("https://vercel.com");
      const loja = rede.get("https://lojadeteste.private.blob.vercel-storage.com");
      const daApi = (method: string) => ({ method, path: (p: string) => p.startsWith("/api/blob") });
      const json = { headers: { "content-type": "application/json" } };
      const falha = (code: string) => ({ error: { code, message: code } });
      try {
        api.intercept(daApi("GET")).reply(404, falha("not_found"), json);
        const nada = await saida(real.conferir("emporio/a/b/c"));
        check("BlobNotFoundError vira null", JSON.stringify(nada) === '{"valor":null}', nada);
        api.intercept(daApi("GET")).reply(200, { contentType: "image/png", size: 1234, uploadedAt: new Date().toISOString() }, json);
        const achado = await saida(real.conferir("emporio/a/b/c"));
        check("o que o Blob diz sai como mime_type e size_bytes", JSON.stringify(achado) === '{"valor":{"mime_type":"image/png","size_bytes":1234}}', achado);
        loja.intercept({ path: (p: string) => p.startsWith("/emporio/") }).reply(200, "abc");
        const lido = await real.ler("emporio/a/b/c");
        await dorme(50);
        check("ler devolve o stream inteiro", !!lido && (await new Response(lido).text()) === "abc");

        X.prazoDoBlob.ms = 150;
        api.intercept(daApi("GET")).reply(200, {}, json).delay(4000);
        loja.intercept({ path: (p: string) => p.startsWith("/emporio/") }).reply(200, "abc").delay(4000);
        api.intercept(daApi("POST")).reply(503, falha("service_unavailable"), json).persist();
        const prazo = '{"erro":"PrazoDoBlobEstourado"}';
        const c = await saida(real.conferir("emporio/a/b/c"));
        check("conferir respeita o prazo", JSON.stringify(c) === prazo, c);
        const l = await saida(real.ler("emporio/a/b/c"));
        check("ler respeita o prazo", JSON.stringify(l) === prazo, l);
        const a = await saida(real.apagar("emporio/a/b/c"));
        check("apagar respeita o prazo mesmo na espera entre as tentativas", JSON.stringify(a) === prazo, a);
      } finally {
        X.prazoDoBlob.ms = 8000;
        setGlobalDispatcher(antigo);
      }
    });
  } finally {
    for (const id of ids.reverse()) await limparMundo(id);
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M250: anexos das máquinas usadas passou." : `\n❌ M250: ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
