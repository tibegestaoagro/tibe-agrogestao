import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { readJson } from "@/lib/api-guard";
import { withApi } from "@/lib/route";
import { editarMaquinaAction, lerMaquinaAction } from "@/lib/actions/emporio-maquinas-usadas";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/**
 * GET   /api/v1/emporio/used-machines/:id  a ficha com os custos, a venda e os anexos.
 * PATCH /api/v1/emporio/used-machines/:id  dados parciais (ausente não mexe); loja, forma de entrada e compra não mudam.
 */

const editarSchema = z.object({
  machine_type: z.string({ error: "Escolha o tipo da máquina." }).optional(),
  brand: z.string({ error: "Informe a marca." }).optional(),
  model: z.string({ error: "Informe o modelo." }).optional(),
  year: z.number({ error: "Informe o ano em números." }).nullish(),
  serial: z.string({ error: "Informe a série ou o chassi em texto." }).nullish(),
  hour_meter: z.number({ error: "Informe o horímetro em números." }).nullish(),
  stage: z.string({ error: "Escolha a situação: em reforma ou disponível." }).nullish(),
  notes: z.string({ error: "Informe a observação em texto." }).nullish(),
  price: z.number({ error: "Informe o preço em números." }).nullish(),
  entry_date: z.string({ error: "Informe a data da compra." }).nullish(),
  entry_cost: z.number({ error: "Informe quanto a máquina custou." }).nullish(),
});

type Props = { params: Promise<{ id: string }> };

async function GETHandler(_request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  return respostaDaAction(await lerMaquinaAction(g.db, g.user, id));
}

async function PATCHHandler(request: Request, props: Props) {
  const { id } = await props.params;
  const g = await guardEmporio("write");
  if ("error" in g) return g.error;

  const body = await readJson(request);
  if ("error" in body) return body.error;
  const parsed = editarSchema.safeParse(body.json);
  if (!parsed.success) return apiErroDeZod(parsed.error);

  return respostaDaAction(await editarMaquinaAction(g.db, g.user, id, parsed.data));
}

export const GET = withApi(GETHandler);
export const PATCH = withApi(PATCHHandler);
