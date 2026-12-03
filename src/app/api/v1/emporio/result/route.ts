import { z } from "zod";
import { apiErroDeZod } from "@/lib/api";
import { withApi } from "@/lib/route";
import { resultadoDaLojaAction } from "@/lib/actions/emporio-resultado";
import { guardEmporio, respostaDaAction } from "@/lib/emporio/rota";

/** GET /api/v1/emporio/result  ?establishment_id=(id|all) &month=AAAA-MM &company_id=  o Resultado da Loja do mês (ou de todas, com `all`, e então só de uma empresa, com `company_id`), calculado na leitura: só OWNER e ADMIN. */

const schema = z.object({
  company_id: z.string({ error: "Escolha a empresa." }).optional(),
});

async function GETHandler(request: Request) {
  const g = await guardEmporio("read");
  if ("error" in g) return g.error;
  const sp = new URL(request.url).searchParams;
  const parsed = schema.safeParse({ company_id: sp.get("company_id") ?? undefined });
  if (!parsed.success) return apiErroDeZod(parsed.error);
  return respostaDaAction(
    await resultadoDaLojaAction(g.db, g.user, {
      establishment_id: sp.get("establishment_id") ?? "",
      month: sp.get("month") ?? "",
      company_id: parsed.data.company_id,
    }),
  );
}

export const GET = withApi(GETHandler);
