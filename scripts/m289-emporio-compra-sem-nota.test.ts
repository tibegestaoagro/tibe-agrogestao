import "./_env-local";
import { exigirBancoLocal } from "./_banco-local";

exigirBancoLocal();

/**
 * M289: Módulo 39 (Empório), compra sem nota e nota impressa em Compras (Q653 a Q660), escrita da spec.
 * Roda: `npm run test:m289`
 *
 * Sem banco: função pura e leitura de fonte. Cada seção leva o nome da tarefa dona.
 */

import { readFileSync } from "node:fs";
import { montarListaImpressa } from "@/lib/emporio/contas-por-loja";
import * as Paginas from "@/lib/emporio/paginas";
import type { PapelContexto } from "@/lib/emporio/papel";

let falhas = 0;
let falhasNaSecao = 0;
let feitasNaSecao = 0;
const placar: string[] = [];
function check(nome: string, cond: boolean, detalhe?: unknown) {
  feitasNaSecao += 1;
  if (cond) console.log(`  ✅ ${nome}`);
  else {
    falhas += 1;
    falhasNaSecao += 1;
    console.log(`  ❌ ${nome}${detalhe === undefined ? "" : ` -> ${JSON.stringify(detalhe)?.slice(0, 600)}`}`);
  }
}

function secao(nome: string, fn: () => void) {
  console.log(`\n${nome}`);
  falhasNaSecao = 0;
  feitasNaSecao = 0;
  try {
    fn();
  } catch (e) {
    check(`a seção "${nome}" quebrou`, false, e instanceof Error ? e.message : String(e));
  }
  placar.push(`${nome}: ${feitasNaSecao - falhasNaSecao}/${feitasNaSecao}`);
}

const fonte = (caminho: string) => readFileSync(new URL(`../src/${caminho}`, import.meta.url), "utf8");

/** Um `check` por literal: `tem` é `includes`, `naoTem` é `!includes`. */
function noFonte(caminho: string, tem: string[], naoTem: string[] = []) {
  const texto = fonte(caminho);
  const arquivo = caminho.split("/").slice(-2).join("/");
  for (const t of tem) check(`${arquivo} tem ${t}`, texto.includes(t));
  for (const t of naoTem) check(`${arquivo} não tem ${t}`, !texto.includes(t));
}

console.log("M289: Módulo 39 (Empório), compra sem nota e nota impressa em Compras (Q653 a Q660)");

secao("Seção 1 (T3): quem abre cada folha", () => {
  // Leitura frouxa: a ausência da função reprova aqui, sem matar as outras seções.
  const veAFolha = (Paginas as Record<string, unknown>).veAFolha as
    | ((c: PapelContexto, tipo: string, ehEstatistica: boolean) => boolean)
    | undefined;
  check("veAFolha existe", typeof veAFolha === "function");
  if (typeof veAFolha !== "function") return;

  const ctx = (papel: PapelContexto["papel"], lojas: string[] | null = null): PapelContexto => ({
    papel,
    lojas: lojas ? new Set(lojas) : null,
    chaves: new Set(),
    soDaLoja: papel !== "dono",
  });
  const abre = (c: PapelContexto) => ({
    pagar: veAFolha(c, "contas-a-pagar", false),
    receber: veAFolha(c, "contas-a-receber", false),
    fluxo: veAFolha(c, "fluxo", false),
    curva: veAFolha(c, "curva-abc", true),
  });
  const folhas = (pagar: boolean, receber: boolean, fluxo: boolean, curva: boolean) => ({ pagar, receber, fluxo, curva });
  const tudo = folhas(true, true, true, true);
  const soPagar = folhas(true, false, false, false);
  const nada = folhas(false, false, false, false);

  const esperado: [string, PapelContexto, ReturnType<typeof folhas>][] = [
    ["dono", ctx("dono"), tudo],
    ["gerente_geral", ctx("gerente_geral"), tudo],
    ["financeiro", ctx("financeiro"), tudo],
    ["gestor (loja L1)", ctx("gestor", ["L1"]), folhas(true, false, false, true)],
    ["fiscal", ctx("fiscal"), soPagar],
    ["administrativo", ctx("administrativo"), soPagar],
    ["vendedor (loja L1)", ctx("vendedor", ["L1"]), nada],
    ["caixa (loja L1)", ctx("caixa", ["L1"]), nada],
    ["sem papel", ctx(null), nada],
  ];
  for (const [nome, c, quer] of esperado) {
    const veio = abre(c);
    check(`${nome}: ${JSON.stringify(quer)}`, JSON.stringify(veio) === JSON.stringify(quer), veio);
  }
});

secao("Seção 2 (T2): a nota impressa na tela Compras", () => {
  noFonte(
    "app/(dashboard)/emporio/_components/compra-form.tsx",
    [
      "trigger={<Button>Compra sem nota</Button>}",
      'title="Compra sem nota"',
      'description="Para a compra que não tem nota fiscal. A mercadoria entra no estoque quando a compra é recebida."',
      "Tem nota com chave de 44 números? Feche este painel e use Bipar nota ou Lançar nota impressa. Talão sem chave se lança aqui. Nota de serviço entra em Notas recebidas, por Importar XML ou Bipar nota.",
      "Tem nota com chave de 44 números? Feche este painel e use Bipar nota; se ela ainda não chegou ao Tibé, peça ao escritório para lançá-la. Talão sem chave se lança aqui.",
      "focarCampoId={focoDoPainel}",
    ],
    ["Nova compra"],
  );
  noFonte("app/(dashboard)/emporio/page.tsx", ['rotulo: "Compra sem nota"', 'href: "/emporio/compras?nova=1"'], ["Nova compra"]);

  const compras = fonte("app/(dashboard)/emporio/compras/page.tsx");
  noFonte("app/(dashboard)/emporio/compras/page.tsx", ['{pode(papel, "notas") && <NotaDigitadaForm empresas={empresasComCnpj} />}']);
  const vezes = compras.split('podeCuidarDasNotas={pode(papel, "notas")}').length - 1;
  check('compras/page.tsx tem podeCuidarDasNotas={pode(papel, "notas")} duas vezes (Bipar e compra)', vezes === 2, vezes);
  const ordem = ["<BiparCompraForm", "<NotaDigitadaForm", "<CompraForm"].map((t) => compras.indexOf(t));
  check(
    "compras/page.tsx: <BiparCompraForm, depois <NotaDigitadaForm, depois <CompraForm",
    ordem[0] >= 0 && ordem[0] < ordem[1] && ordem[1] < ordem[2],
    ordem,
  );

  noFonte("app/(dashboard)/emporio/compras/notas/_components/nota-digitada-form.tsx", [
    '<Rotulo texto="NCM"',
    "o NCM tem 8 números.",
    "ncm:",
  ]);
});

secao("Seção 3 (T3): a folha e o PIN", () => {
  noFonte(
    "app/(impressao)/emporio/imprimir/relatorio/[tipo]/page.tsx",
    [
      "if (!veAFolha(papel, tipo, ehEstatistica)) notFound();",
      'const todasAsLojas = papel.lojas === null ? "Todas as lojas" : "Todas as minhas lojas";',
      "limiteDoCorte: corte?.cortada ? LIMITE_PADRAO_DE_CONTAS_A_PAGAR : limite,",
      'unidadeDoCorte: corte?.cortada ? "linhas" : "contas",',
    ],
    ["listaDoFiscal"],
  );
  noFonte(
    "components/emporio/impresso/relatorio-financeiro-a4.tsx",
    [
      "no limite de {r.limiteDoCorte} {r.unidadeDoCorte} e pode haver mais, então o total não é o devido. Filtre por loja ou por subcentro para ver o resto.",
    ],
    ["no limite de {r.quantidade} contas"],
  );
  noFonte("app/(dashboard)/emporio/_components/autorizacao-gestor.tsx", [
    "Não foi possível ler os gestores desta loja.",
    "Tentar de novo",
    'gestores === null && !falhaDeLeitura ? "Carregando..." : "Escolha o gestor"',
  ]);

  type Opcoes = Parameters<typeof montarListaImpressa>[1];
  const linhas = [1, 2, 3].map((n) => ({
    chave: `c${n}`,
    conta: `Conta ${n}`,
    detalhe: "",
    data: null,
    subcentro: null,
    situacao: "Aberta",
    valor: n,
    loja_id: "L1",
    loja_nome: "Loja 1",
  })) as unknown as Parameters<typeof montarListaImpressa>[0];
  const base = { agrupar: false, rotuloDaData: "Vencimento", rotuloDoValor: "Falta pagar" };
  const corte = (lista: unknown) => {
    const l = lista as { cortada?: boolean; limiteDoCorte?: number; unidadeDoCorte?: string };
    return { cortada: l.cortada, limiteDoCorte: l.limiteDoCorte, unidadeDoCorte: l.unidadeDoCorte };
  };
  const semOpcoes = corte(montarListaImpressa(linhas, base));
  check(
    'montarListaImpressa sem as opções novas: limiteDoCorte é a quantidade de linhas (3) e unidadeDoCorte é "contas"',
    semOpcoes.limiteDoCorte === 3 && semOpcoes.unidadeDoCorte === "contas",
    semOpcoes,
  );
  const comOpcoes = corte(
    montarListaImpressa(linhas, { ...base, cortada: true, limiteDoCorte: 200, unidadeDoCorte: "linhas" } as Opcoes),
  );
  check(
    'montarListaImpressa com cortada, limite 200 e unidade "linhas": devolve os três como vieram',
    comOpcoes.cortada === true && comOpcoes.limiteDoCorte === 200 && comOpcoes.unidadeDoCorte === "linhas",
    comOpcoes,
  );
});

secao("Seção 4 (T4): o boleto", () => {
  noFonte("lib/actions/emporio-caixa.ts", ["O valor pago é maior que o sistema aceita."], ["Math.round(digitado * 100) >= 1e14"]);
});

secao("Seção 5 (T5): o selo", () => {
  noFonte("components/ui/badge.tsx", [
    'default: "bg-superficie-afundada text-texto-marca ring-1 ring-inset ring-borda-forte"',
    'gray: "bg-superficie-afundada text-texto-secundario ring-1 ring-inset ring-borda-forte"',
  ]);
  noFonte(
    "app/(dashboard)/emporio/_components/segmentos-lista.tsx",
    ['<Badge variant="gray">Arquivado</Badge>'],
    ['border border-borda">Arquivado'],
  );
});

secao("Seção 6 (T6): o Manual", () => {
  noFonte(
    "app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx",
    [
      "<><strong>Estoque</strong>: Produtos, Estoque e Transferências.</>",
      "<><strong>Compras</strong>: Compras, Notas recebidas e Fornecedores.</>",
      "logo depois de Compras",
      "<strong>Compra sem nota</strong>",
      "com o CFOP e, se quiser, o NCM",
    ],
    [
      "Estoque, Compras, Transferências e Fornecedores",
      "Clique em nova compra",
      "no grupo <strong>Estoque</strong>, clique em <strong>Notas recebidas</strong>",
    ],
  );
  noFonte("app/(dashboard)/manual/_conteudo/partes-tarefa-6.tsx", ["logo depois do grupo Compras"], ["logo depois do grupo Estoque"]);
  noFonte("app/(dashboard)/manual/_conteudo/figuras.ts", ["Painel Compra sem nota"], ["Nova compra"]);
});

secao("Seção 7 (C01): quem cadastra o CNPJ que falta", () => {
  noFonte(
    "app/(dashboard)/emporio/compras/notas/_components/nota-digitada-form.tsx",
    [
      "Nenhuma empresa desta conta tem CNPJ cadastrado. Para lançar notas, o dono ou o gerente geral precisa cadastrar o CNPJ em Configurações > Empresas.",
    ],
    ["Cadastre o CNPJ em Configurações > Empresas para lançar notas."],
  );
  noFonte(
    "app/(dashboard)/manual/_conteudo/partes-tarefa-1.tsx",
    ["Peça ao dono ou ao gerente geral para cadastrar o CNPJ dela em Configurações > Empresas"],
    ["Cadastre o CNPJ dela em Configurações > Empresas"],
  );
});

console.log("\nPlacar:");
for (const linha of placar) console.log(`  ${linha}`);
console.log(falhas === 0 ? "\nM289 (Módulo 39, compra sem nota): tudo passou" : `\nM289 (Módulo 39, compra sem nota): ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
