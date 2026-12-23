import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M267: máquinas usadas do Empório, miniatura da foto (`?size=thumb`).
 * Armazém FALSO, como na m250: a suíte nunca fala com a Vercel. As imagens são geradas aqui, pelo sharp.
 * Roda: `npm run test:m267` (precisa do Redis local).
 */

import sharp from "sharp";
import { limparMundo, montarMundo, novaMaquina } from "./_maquina-de-teste";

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

const arquivos = new Map<string, { mime_type: string; bytes: Uint8Array }>();
/** Liga um stream que morre no meio, como uma conexão que cai depois da resposta do Blob. */
let cortaNoMeio = false;
const falso = {
  async conferir(pathname: string) {
    const a = arquivos.get(pathname);
    return a ? { mime_type: a.mime_type, size_bytes: a.bytes.byteLength } : null;
  },
  async ler(pathname: string) {
    const a = arquivos.get(pathname);
    if (!a) return null;
    if (cortaNoMeio) {
      return new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(a.bytes.slice(0, 10));
          c.error(new Error("conexão caiu"));
        },
      });
    }
    return new Blob([a.bytes as Uint8Array<ArrayBuffer>]).stream();
  },
  async apagar(pathname: string) {
    arquivos.delete(pathname);
  },
};

const lisa = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#336699" } });

async function main() {
  (globalThis as unknown as { AsyncLocalStorage: unknown }).AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_lojadeteste_chaveinventada";
  const { prisma } = await import("@/lib/prisma");
  const P = prisma as Dado;
  const X = (await import("@/lib/actions/emporio-maquinas-anexos")) as Dado;
  Object.assign(X.armazemDoBlob, falso);
  const { withBearer } = await import("./_escopo-de-requisicao");
  const bcrypt = (await import("bcryptjs")).default;
  const rotaTok = await import("@/app/api/v1/auth/token/route");
  const rota = await import("@/app/api/v1/emporio/used-machines/[id]/attachments/[attachmentId]/route");

  const ids: string[] = [];
  try {
    const A = await montarMundo("G");
    ids.push(A.tenantId);
    const B = await montarMundo("H");
    ids.push(B.tenantId);

    const token = async (userId: string) => {
      const senha = "SenhaDeTeste1!";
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
    const tokA = await token(A.owner.id);
    const tokB = await token(B.owner.id);
    const tokVend = await token(A.vendSemChave.id);

    const m = (await novaMaquina(A)) as Dado;
    if (!m.ok) throw new Error(`máquina: ${JSON.stringify(m)}`);
    const machineId = m.data.id as string;

    const anexar = async (file_name: string, mime_type: string, bytes: Uint8Array) => {
      const t = await X.autorizarEnvioAction(A.db, A.owner, machineId, { file_name, mime_type, size_bytes: bytes.byteLength });
      if (!t.ok) throw new Error(`token: ${JSON.stringify(t)}`);
      arquivos.set(t.data.pathname, { mime_type, bytes });
      const c = await X.confirmarAnexoAction(A.db, A.owner, machineId, { pathname: t.data.pathname, file_name }, falso);
      if (!c.ok) throw new Error(`confirmar: ${JSON.stringify(c)}`);
      return c.data.id as string;
    };

    const pedir = async (anexoId: string, busca = "?size=thumb", tok: string | null = tokA) => {
      const req = new Request(`http://localhost/api/v1/emporio/used-machines/${machineId}/attachments/${anexoId}${busca}`);
      const res: Response = await withBearer(tok, (): Promise<Response> => rota.GET(req, { params: Promise.resolve({ id: machineId, attachmentId: anexoId }) }));
      return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
    };
    type Resposta = Awaited<ReturnType<typeof pedir>>;
    const medidas = async (r: Resposta) => {
      const d = await sharp(r.bytes).metadata();
      return `${d.format} ${d.width}x${d.height}`;
    };
    const inteiro = (r: Resposta, bytes: Uint8Array, mime: string) =>
      r.status === 200 && r.bytes.equals(Buffer.from(bytes)) && r.headers.get("content-type") === mime && r.headers.get("cache-control") === "private, no-store";

    // Como foto de verdade: manchas grandes (sobrevivem à redução) e grão fino (só pesa no original).
    const ruido = (width: number, height: number, sigma: number) =>
      sharp({ create: { width, height, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma } } })
        .png()
        .toBuffer();
    const manchas = await sharp(await ruido(160, 120, 60)).resize(4000, 3000).png().toBuffer();
    const grande = await sharp(manchas)
      .composite([{ input: await ruido(4000, 3000, 25), blend: "soft-light" }])
      .jpeg({ quality: 90 })
      .toBuffer();
    const deitada = await lisa(2000, 1000).jpeg().toBuffer();

    await rodar("1. A foto reduzida", async () => {
      const id = await anexar("foto.jpg", "image/jpeg", deitada);
      const r = await pedir(id);
      check("2000x1000 vira WebP 320x160", r.status === 200 && (await medidas(r)) === "webp 320x160", [r.status, await medidas(r)]);
      check(
        "cabeçalhos: WebP, guardado um dia só neste navegador, nosniff e nome .webp",
        r.headers.get("content-type") === "image/webp" &&
          r.headers.get("cache-control") === "private, max-age=86400" &&
          r.headers.get("x-content-type-options") === "nosniff" &&
          (r.headers.get("content-disposition") ?? "").includes('filename="foto.jpg.webp"'),
        [...r.headers],
      );
      check("sem size, o arquivo inteiro como sempre", inteiro(await pedir(id, ""), deitada, "image/jpeg"));
      check("size com outro valor é como ausente", inteiro(await pedir(id, "?size=grande"), deitada, "image/jpeg"));
      check("quem vê a ficha vê a miniatura, mesmo sem a chave", (await pedir(id, "?size=thumb", tokVend)).status === 200);
      check("outra conta: 404", (await pedir(id, "?size=thumb", tokB)).status === 404);
      check("sem sessão: 401", (await pedir(id, "?size=thumb", null)).status === 401);

      const pesada = await pedir(await anexar("grande.jpg", "image/jpeg", grande));
      console.log(`     original ${grande.byteLength} bytes, miniatura ${pesada.bytes.byteLength} bytes`);
      check("foto pesada sai muito menor", pesada.status === 200 && pesada.bytes.byteLength * 20 < grande.byteLength, [pesada.bytes.byteLength, grande.byteLength]);
    });

    await rodar("2. A foto girada pela câmera sai em pé", async () => {
      // Gravada deitada (esquerda vermelha, direita azul) com "girar 90 graus" no EXIF: em pé, o vermelho fica em cima.
      const vermelho = await sharp({ create: { width: 500, height: 500, channels: 3, background: "#ff0000" } }).png().toBuffer();
      const girada = await sharp({ create: { width: 1000, height: 500, channels: 3, background: "#0000ff" } })
        .composite([{ input: vermelho, left: 0, top: 0 }])
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer();
      const r = await pedir(await anexar("girada.jpg", "image/jpeg", girada));
      check("sai 160x320", (await medidas(r)) === "webp 160x320", await medidas(r));
      const { data, info } = await sharp(r.bytes).raw().toBuffer({ resolveWithObject: true });
      const cor = (y: number) => {
        const i = (y * info.width + Math.floor(info.width / 2)) * info.channels;
        return data[i] > data[i + 2] ? "vermelho" : "azul";
      };
      check("vermelho em cima, azul embaixo", cor(20) === "vermelho" && cor(info.height - 20) === "azul", [cor(20), cor(info.height - 20)]);
    });

    await rodar("3. Formatos e tamanhos", async () => {
      const png = await pedir(await anexar("a.png", "image/png", await lisa(900, 900).png().toBuffer()));
      check("PNG vira WebP 320x320", (await medidas(png)) === "webp 320x320", await medidas(png));
      const miuda = await pedir(await anexar("m.webp", "image/webp", await lisa(100, 50).webp().toBuffer()));
      check("foto menor que 320 não é ampliada", (await medidas(miuda)) === "webp 100x50", await medidas(miuda));
      const celular = await pedir(await anexar("50mp.jpg", "image/jpeg", await lisa(8192, 6144).jpeg().toBuffer()));
      check("foto de 50 megapixels passa", (await medidas(celular)) === "webp 320x240", await medidas(celular));
    });

    await rodar("4. O que não dá para reduzir volta inteiro", async () => {
      const pdf = Buffer.from("%PDF-1.4\n% laudo de teste\n%%EOF\n");
      check("PDF", inteiro(await pedir(await anexar("laudo.pdf", "application/pdf", pdf)), pdf, "application/pdf"));
      const lixo = Buffer.alloc(2048, 7);
      check("bytes quebrados", inteiro(await pedir(await anexar("lixo.jpg", "image/jpeg", lixo)), lixo, "image/jpeg"));
      const cortada = grande.subarray(0, Math.floor(grande.byteLength / 3));
      check("foto cortada no meio do arquivo", inteiro(await pedir(await anexar("cortada.jpg", "image/jpeg", cortada)), cortada, "image/jpeg"));
      const absurda = await lisa(9000, 8000).png().toBuffer();
      check("imagem de 72 megapixels nem é aberta", inteiro(await pedir(await anexar("absurda.png", "image/png", absurda)), absurda, "image/png"));
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"/>');
      check("o que se diz JPEG e é SVG não é desenhado", inteiro(await pedir(await anexar("desenho.jpg", "image/jpeg", svg)), svg, "image/jpeg"));
    });

    await rodar("5. Conexão que cai no meio", async () => {
      const id = await anexar("foto.jpg", "image/jpeg", deitada);
      const console_ = console.error;
      console.error = () => {};
      cortaNoMeio = true;
      try {
        const r = await pedir(id);
        check("502, não 500 nem foto pela metade", r.status === 502, r.status);
      } finally {
        cortaNoMeio = false;
        console.error = console_;
      }
    });
  } finally {
    for (const id of ids.reverse()) await limparMundo(id);
    await prisma.$disconnect();
  }

  console.log(falhas === 0 ? "\n✅ M267: miniatura da foto da máquina passou." : `\n❌ M267: ${falhas} afirmação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
