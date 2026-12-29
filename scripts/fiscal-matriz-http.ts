import "./_env-local";
import { prisma } from "@/lib/prisma";
import { exigirBancoLocal } from "./_banco-local";
import { ROTAS_GET_DO_ADMINISTRATIVO } from "./_administrativo-matriz";
import { ROTAS_GET_DO_FISCAL } from "./_fiscal-matriz";
import { emitirCookieTenant } from "./_sessao-cookie";

/**
 * A matriz do Fiscal (Q613, Q614) ou do Administrativo (Q631) por HTTP: cada GET de `/api/v1/emporio` com o cookie da
 * pessoa, uma chamada por vez. `recusa` tem de responder 403; `libera`, qualquer coisa menos 401, 403 e 500. Sai com 1
 * se divergir.
 *
 *   TIBE_BASE=http://localhost:3005 npm run fiscal:matriz -- [email]
 *   TIBE_BASE=http://localhost:3005 npm run administrativo:matriz -- [email]
 *
 * Rota `recusa` que exige filtro valida a consulta antes do papel e responde 422 sem ele: essas são repetidas com o
 * filtro de CONSULTA (ids que não existem), e a tabela mostra as duas respostas.
 *
 * O usuário padrão é o do `_cenario-emporio-fiscal.ts`. Precisa do `next dev` de pé, no mesmo banco local.
 */
exigirBancoLocal();

const BASE = process.env.TIBE_BASE ?? "http://localhost:3000";
const ADM = process.argv[2] === "--papel=administrativo";
const PAPEL = ADM
  ? { titulo: "Administrativo", matriz: ROTAS_GET_DO_ADMINISTRATIVO, email: "fc-adm@teste.local" }
  : { titulo: "Fiscal", matriz: ROTAS_GET_DO_FISCAL, email: "fc-fiscal@teste.local" };
const EMAIL = process.argv[ADM ? 3 : 2] ?? PAPEL.email;

const PERIODO = "de=2027-01-01&ate=2027-01-31";
const DIAS = "from=2027-01-01&to=2027-01-31";
const DRE = "scope=consolidada&regime=competencia&from=2027-01&to=2027-01";
const X = "nao-existe";
const CONSULTA: Record<string, string> = {
  "cash/transfers": PERIODO,
  "finance/cash-flow": PERIODO,
  "finance/charges": `entry_ids=${X}&date=2027-01-01`,
  "finance/offsets/candidates": `company_id=${X}`,
  "finance/offsets/titles": `company_id=${X}&customer_id=${X}&supplier_id=${X}`,
  "finance/period-closes/preview": `company_id=${X}&month=2027-01`,
  "finance/statement": `kind=conta&bank_account_id=${X}&${PERIODO}`,
  "reports/abc": `kind=products&measure=revenue&${DIAS}`,
  "result/break-even": "scope=consolidada&month=2027-01",
  "result/dre": DRE,
  "result/dre/comparison": `${DRE}&compare=periodo_anterior`,
  "result/dre/origin": `${DRE}&line=perdas`,
  "result/items": DIAS,
  "result/stock": DIAS,
};

async function main() {
  const cookie = await emitirCookieTenant(EMAIL);
  await prisma.$disconnect();
  const buscar = async (caminho: string) => {
    const r = await fetch(`${BASE}${caminho}`, {
      headers: { cookie: `${cookie.nome}=${cookie.valor}` },
      redirect: "manual",
      signal: AbortSignal.timeout(240000),
    });
    const corpo = (await r.json().catch(() => null)) as { error?: { code?: string; message?: string } | string; message?: string; code?: string } | null;
    const erro = corpo && typeof corpo.error === "object" ? corpo.error : corpo;
    return { status: r.status, frase: [erro?.code, erro?.message].filter(Boolean).join(" ") };
  };

  let divergencias = 0;
  const rotas = Object.entries(PAPEL.matriz);
  console.log(`Matriz do ${PAPEL.titulo} em ${BASE}, ${rotas.length} rotas, usuario ${EMAIL}\n`);
  for (const [rota, esperado] of rotas) {
    const caminho = `/api/v1/emporio${rota ? `/${rota}` : ""}`.replace(/\[[^\]]+\]/g, "nao-existe");
    let r = await buscar(caminho);
    let semFiltro = "";
    if (esperado === "recusa" && r.status === 422 && CONSULTA[rota]) {
      semFiltro = `  [sem filtro: 422 ${r.frase}]`;
      r = await buscar(`${caminho}?${CONSULTA[rota]}`);
    }
    const certo = esperado === "recusa" ? r.status === 403 : ![401, 403, 500].includes(r.status) && r.status < 500 && (r.status < 300 || r.status >= 400);
    if (!certo) divergencias += 1;
    console.log(`${certo ? "ok    " : "DIVERGE"} ${esperado.padEnd(6)} ${r.status}  ${caminho}${r.status >= 400 ? `  ${r.frase}` : ""}${semFiltro}`);
  }
  const contagem = (v: string) => rotas.filter(([, e]) => e === v).length;
  console.log(`\n${contagem("recusa")} recusadas, ${contagem("libera")} liberadas, ${divergencias} divergencia(s).`);
  process.exit(divergencias === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
