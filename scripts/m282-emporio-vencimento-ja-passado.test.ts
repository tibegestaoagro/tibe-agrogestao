import { vencimentosJaPassados } from "@/lib/emporio/mes";

/**
 * Despesa fixa do Meu Empório (Módulo 39): o aviso de que a conta já nasce vencida.
 * Sem banco: `vencimentosJaPassados` é puro.
 *
 *   npm run test:m282
 */

let falhas = 0;
function confere(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok    " : "FALHOU"} ${nome}${ok ? "" : `: ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

const hoje = new Date("2026-12-29T00:00:00.000Z");
const dez = { ano: 2026, mes: 12 };
const dias = (inicio: { ano: number; mes: number }, dia: number, quando = hoje) =>
  vencimentosJaPassados(inicio, dia, quando).map((d) => d.toISOString().slice(0, 10));

confere("o dia de ontem já passou", dias(dez, 28), ["2026-12-28"]);
confere("vence hoje não é vencida", dias(dez, 29), []);
confere("o dia de amanhã ainda vence", dias(dez, 30), []);
confere("começa no mês que vem: nada nasce vencido", dias({ ano: 2027, mes: 1 }, 1), []);
confere("começa três meses atrás: uma por mês, e a de dezembro ainda vence", dias({ ano: 2026, mes: 9 }, 30), [
  "2026-09-30",
  "2026-10-30",
  "2026-11-30",
]);
confere("começa três meses atrás com o dia já passado: as quatro", dias({ ano: 2026, mes: 9 }, 10).length, 4);
confere("mês curto: o dia 31 vence no último dia de fevereiro", dias({ ano: 2027, mes: 2 }, 31, new Date("2027-03-05T00:00:00.000Z")), [
  "2027-02-28",
]);
confere("virada do ano: dezembro visto de janeiro", dias(dez, 2, new Date("2027-01-04T00:00:00.000Z")), ["2026-12-02", "2027-01-02"]);

console.log(falhas === 0 ? "Tudo certo." : `${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
