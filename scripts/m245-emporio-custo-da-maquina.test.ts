/**
 * M245: Módulo 39 (Empório), máquinas usadas: o custo acumulado é a soma das origens.
 * Roda: `npm run test:m245` (sem banco).
 *
 * 1 valorDaLinha: cada linha em 2 casas, e o que foi desfeito ou cancelado não conta;
 * 2 custoDaMaquina: aquisição, reforma e total somados em centavos.
 */
import { custoDaMaquina, valorDaLinha, type LinhaDeCusto } from "../src/lib/emporio/custo-da-maquina";

let falhas = 0;
function check(nome: string, cond: boolean, detalhe?: string) {
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    console.log(`  ❌ ${nome}${detalhe ? ` -> ${detalhe}` : ""}`);
  }
}

console.log("🚜 M245: Módulo 39 (Empório), custo acumulado da máquina, lógica pura\n");

const linha = (x: Partial<LinhaDeCusto>): LinhaDeCusto => ({ canceled_at: null, movimento: null, conta: null, ...x });
const conta = (amount: number, status = "pending") => linha({ conta: { amount, status } });
const peca = (quantity: number, unit_cost: number | null, canceled_at: Date | null = null) =>
  linha({ movimento: { quantity, unit_cost, canceled_at } });
const dia = new Date("2026-12-01T12:00:00Z");

console.log("1. cada linha");
check("conta paga vale o valor dela", valorDaLinha(conta(1200, "paid")) === 1200);
check("peça arredonda a 2 casas", valorDaLinha(peca(3, 33.3333)) === 100, String(valorDaLinha(peca(3, 33.3333))));
check("peça sem custo vale 0", valorDaLinha(peca(2, null)) === 0, String(valorDaLinha(peca(2, null))));
check("linha desfeita não soma", valorDaLinha({ ...conta(10), canceled_at: dia }) === null);
check("conta cancelada não soma", valorDaLinha(conta(10, "cancelled")) === null);
check("movimentação cancelada não soma", valorDaLinha(peca(1, 10, dia)) === null);

check("meio centavo sobe na linha", valorDaLinha(peca(0.5, 2.01)) === 1.01, String(valorDaLinha(peca(0.5, 2.01))));
const semOrigem = (() => {
  try {
    return `devolveu ${valorDaLinha(linha({}))}`;
  } catch (e) {
    return (e as Error).message;
  }
})();
check("linha sem origem lança erro", semOrigem.includes("sem origem"), semOrigem);
check("linha sem origem, mas desfeita, só não soma", valorDaLinha(linha({ canceled_at: dia })) === null);

console.log("\n2. o acumulado");
const meio = custoDaMaquina({ quantity: 1, unit_cost: 1.005 }, []);
check("meio centavo sobe na aquisição", meio.aquisicao === 1.01, String(meio.aquisicao));
const c = custoDaMaquina({ quantity: 1, unit_cost: 50800 }, [conta(1200, "paid"), conta(300.1), peca(3, 33.3333)]);
check("compra com frete", c.aquisicao === 50800);
check("reforma: 1200 + 300,10 + 100,00", c.reforma === 1600.1, String(c.reforma));
check("total", c.total === 52400.1, String(c.total));
check("0,10 + 0,20 sem deriva", custoDaMaquina(null, [conta(0.1), conta(0.2)]).reforma === 0.3);
// cada linha é 0,333 -> 0,33: somar antes de arredondar daria 1,00
const tercos = custoDaMaquina(null, [peca(1, 0.333), peca(1, 0.333), peca(1, 0.333)]);
check("arredonda por linha, antes de somar", tercos.reforma === 0.99, String(tercos.reforma));
check("o que não conta fica fora da soma", custoDaMaquina(null, [conta(10, "cancelled"), peca(1, 10, dia), conta(5)]).reforma === 5);
const semEntrada = custoDaMaquina(null, [conta(5)]);
check("sem entrada: aquisição nula, total é a reforma", semEntrada.aquisicao === null && semEntrada.total === 5);
const semCusto = custoDaMaquina({ quantity: 1, unit_cost: null }, [conta(5)]);
check("entrada sem custo: aquisição nula, total é a reforma", semCusto.aquisicao === null && semCusto.total === 5);
check("a aquisição arredonda a 2 casas", custoDaMaquina({ quantity: 3, unit_cost: 33.3333 }, []).aquisicao === 100);

if (falhas > 0) {
  console.log(`\n❌ ${falhas} falha(s)`);
  process.exit(1);
}
console.log("\n✅ M245 passou");
