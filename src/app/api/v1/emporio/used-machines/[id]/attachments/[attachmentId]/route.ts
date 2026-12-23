import { apiError } from "@/lib/api";
import { withApi } from "@/lib/route";
import { apagarAnexoAction, lerAnexoAction } from "@/lib/actions/emporio-maquinas-anexos";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET    /api/v1/emporio/used-machines/:id/attachments/:attachmentId  o arquivo, transmitido pelo Tibé.
 *        Com `?size=thumb`, a foto sai reduzida; se não der para reduzir, sai o arquivo inteiro.
 * DELETE /api/v1/emporio/used-machines/:id/attachments/:attachmentId  tira da ficha e apaga do Blob.
 */

type Props = { params: Promise<{ id: string; attachmentId: string }> };

/**
 * O nome vem de quem enviou: no `filename` só passa um conjunto fechado de caracteres, e o nome de verdade vai
 * codificado em `filename*`. Nada dele chega cru ao cabeçalho.
 */
function disposicao(nome: string): string {
  const simples = nome.replace(/[^A-Za-z0-9._ -]/g, "_");
  const codificado = encodeURIComponent(nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename="${simples}"; filename*=UTF-8''${codificado}`;
}

async function GETHandler(request: Request, props: Props) {
  const { id, attachmentId } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const miniatura = new URL(request.url).searchParams.get("size") === "thumb";
  const res = await lerAnexoAction(g.db, g.user, id, attachmentId, undefined, { miniatura });
  if (!res.ok) return apiError(res.code, res.message, res.status, res.field);
  return new Response(res.data.stream, {
    headers: {
      "Content-Type": res.data.mime_type,
      "Content-Disposition": disposicao(res.data.file_name),
      // A miniatura não muda (cada envio tem o seu id): a lista não a baixa de novo a cada visita.
      "Cache-Control": res.data.miniatura ? "private, max-age=86400" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function DELETEHandler(_request: Request, props: Props) {
  const { id, attachmentId } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;
  return respostaDaAction(await apagarAnexoAction(g.db, g.user, id, attachmentId));
}

export const GET = withApi(GETHandler);
export const DELETE = withApi(DELETEHandler);
