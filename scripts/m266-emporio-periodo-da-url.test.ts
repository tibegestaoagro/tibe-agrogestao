/**
 * M266: Módulo 39 (Meu Empório), o período "Escolher" na URL (Q568).
 * Roda: `npx tsx scripts/m266-emporio-periodo-da-url.test.ts` (suíte pura, sem banco).
 *
 * Datas invertidas na URL (link salvo nos favoritos) são postas em ordem na tela; uma só, ou
 * inválida, continua valendo Este mês; a API (`conferirPeriodo`) continua recusando invertidas.
 */
import { conferirPeriodo, periodoDaUrl } from "@/lib/emporio/periodo";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: unknown) {
  if (cond) {
    console.log(`  ✅ ${nome}`);
  } else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)}`}`);
  }
}

const hoje = new Date("2026-11-18T00:00:00Z");
const eh = (p: { de: string; ate: string }, de: string, ate: string) => p.de === de && p.ate === ate;
const esteMes = (p: { de: string; ate: string }) => eh(p, "2026-11-01", "2026-11-30");

console.log("🧾 M266: Módulo 39 (Meu Empório), o período Escolher na URL (Q568)\n");

const invertidas = periodoDaUrl({ de: "2026-11-09", ate: "2026-11-03" }, hoje);
check("invertidas são postas em ordem: 03/11 a 09/11", eh(invertidas, "2026-11-03", "2026-11-09"), invertidas);

const virada = periodoDaUrl({ de: "2027-01-02", ate: "2026-12-30" }, hoje);
check("invertidas cruzando o ano também: 30/12/2026 a 02/01/2027", eh(virada, "2026-12-30", "2027-01-02"), virada);

const emOrdem = periodoDaUrl({ de: "2026-11-03", ate: "2026-11-09" }, hoje);
check("em ordem vale como veio", eh(emOrdem, "2026-11-03", "2026-11-09"), emOrdem);

const mesmoDia = periodoDaUrl({ de: "2026-11-05", ate: "2026-11-05" }, hoje);
check("o mesmo dia vale como veio", eh(mesmoDia, "2026-11-05", "2026-11-05"), mesmoDia);

check("sem nenhuma: Este mês", esteMes(periodoDaUrl({}, hoje)));
check("só a inicial: Este mês", esteMes(periodoDaUrl({ de: "2026-10-03" }, hoje)));
check("só a final: Este mês", esteMes(periodoDaUrl({ ate: "2026-10-09" }, hoje)));
check("inicial inválida: Este mês", esteMes(periodoDaUrl({ de: "banana", ate: "2026-11-09" }, hoje)));
check("final impossível (2026-02-31): Este mês", esteMes(periodoDaUrl({ de: "2026-03-05", ate: "2026-02-31" }, hoje)));

const recusa = conferirPeriodo("2026-11-09", "2026-11-03", hoje);
check(
  "a API continua recusando invertidas, com o campo `ate`",
  !recusa.ok && recusa.code === "VALIDATION_ERROR" && recusa.status === 422 && recusa.field === "ate",
  recusa,
);

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
