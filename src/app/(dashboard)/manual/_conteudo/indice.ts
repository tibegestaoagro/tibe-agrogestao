/** O que existe no manual, em ordem. Metadados só: o texto de cada parte mora em `conteudos.tsx`. */

export type GrupoDoCapitulo = "Por função" | "Por tarefa" | "Consulta";

export type Parte = {
  slug: string;
  titulo: string;
  grupo: GrupoDoCapitulo;
  resumo: string;
  /** Palavras que o leitor procura e que não aparecem no título nem no resumo (ex.: estorno, desfazer). */
  palavras?: string[];
};

export const BASE_DO_EMPORIO = "/manual/emporio";

export const PARTES_DO_EMPORIO: Parte[] = [
  { slug: "dono", titulo: "Sou o Dono", grupo: "Por função", resumo: "Montar as lojas, a Equipe e acompanhar o resultado." },
  { slug: "gestor", titulo: "Sou Gestor", grupo: "Por função", resumo: "Comandar a sua loja: preço, estoque, caixa, despesas e estatísticas." },
  { slug: "vendedor", titulo: "Sou Vendedor", grupo: "Por função", resumo: "Vender e orçar no balcão, receber fiado e cuidar do caixa." },
  { slug: "caixa-papel", titulo: "Sou Caixa", grupo: "Por função", resumo: "Abrir o caixa, receber do cliente, fazer sangria e encerrar o turno." },
  { slug: "primeiros-passos", titulo: "Primeiros passos", grupo: "Por tarefa", resumo: "O que fazer antes da primeira venda." },
  { slug: "configuracoes", titulo: "Configurações e impressão", grupo: "Por tarefa", resumo: "Cabeçalho da loja, logo, caixas, validade do orçamento e o papel da venda.", palavras: ["forma de pagamento", "formas de pagamento", "link de pagamento", "taxa do cartão", "parcelado", "Mercado Livre", "Mercado Pago", "maquininha", "loja principal", "pedir confirmação"] },
  { slug: "equipe", titulo: "Montar a Equipe", grupo: "Por tarefa", resumo: "Cadastrar Gestores, Vendedores e Caixas e ligar permissões." },
  { slug: "produtos", titulo: "Cadastrar produto", grupo: "Por tarefa", resumo: "Saca, fardo, metro, granel, marca, código e espécie.", palavras: ["categorias de produto", "renomear categoria"] },
  { slug: "tipo-de-produto", titulo: "Tipo de produto e material de uso e consumo", grupo: "Por tarefa", resumo: "Venda, matéria-prima e uso e consumo: cadastrar o material, dar entrada pela nota, registrar o uso e ver o gasto.", palavras: ["insumo", "material", "matéria-prima", "uso e consumo", "registrar uso", "papel", "limpeza", "copo", "sacola", "compras deste material"] },
  { slug: "preco", titulo: "Preço por loja", grupo: "Por tarefa", resumo: "Cada loja com o seu preço, sem surpresa." },
  { slug: "compras", titulo: "Comprar e receber", grupo: "Por tarefa", resumo: "Lançar a compra e dar entrada no estoque." },
  { slug: "notas-recebidas", titulo: "Notas recebidas (XML)", grupo: "Por tarefa", resumo: "Importar o XML da nota (NF-e, CT-e e nota de serviço), lançar a nota impressa, conferir, lançar como compra ou despesa, guardar transportadora e anotação, e bipar a nota que chegou.", palavras: ["nota impressa", "digitar nota", "lançar nota impressa", "não conferida", "sem assinatura", "site de consulta", "remontado", "nota avulsa", "transportadora", "anotação", "XML", "NF-e", "DANFE", "chave de acesso", "bipar", "leitor de código de barras", "FSist", "lançar nota", "descartar nota", "bonificação", "CFOP", "lote", "vários XML", "CT-e", "frete", "conhecimento de frete", "NFS-e", "nota de serviço", "prestação de serviço", "corrigir lançamento", "uso e consumo", "matéria-prima"] },
  { slug: "fornecedores", titulo: "Fornecedores", grupo: "Por tarefa", resumo: "De quem a loja compra, e as propriedades do dono que abastecem a loja.", palavras: ["contas pagas", "pesquisar fornecedor"] },
  { slug: "franqueados", titulo: "Franqueados", grupo: "Por tarefa", resumo: "Cadastrar o franqueado, lançar o crédito na venda e pagar o que ele acumulou." },
  { slug: "vendedores", titulo: "Vendedores e comissão", grupo: "Por tarefa", resumo: "Cadastrar o vendedor e o percentual, vender com vendedor e pagar a comissão.", palavras: ["comissão", "percentual"] },
  { slug: "estoque", titulo: "Estoque", grupo: "Por tarefa", resumo: "Contagem, perda, mínimo e máximo, precisa repor." },
  { slug: "maquinas-usadas", titulo: "Gestão de Máquinas", grupo: "Por tarefa", resumo: "A ficha de cada máquina: a compra, a reforma, o custo somado, a venda e a máquina recebida como parte do pagamento.", palavras: ["gestão de máquinas", "máquinas usadas", "máquina usada", "trator", "colheitadeira", "plantadeira", "pulverizador", "implemento", "reforma", "oficina", "peça na máquina", "MAQ", "custo da máquina", "margem da máquina", "troca de máquina", "parte do pagamento", "já era nossa", "aguardando a nota", "foto da máquina"] },
  { slug: "transferencias", titulo: "Transferir entre lojas", grupo: "Por tarefa", resumo: "Enviar, receber e resolver diferença." },
  { slug: "vender", titulo: "Vender no balcão", grupo: "Por tarefa", resumo: "Cliente, vendedor, pagamento, desconto e o papel da venda.", palavras: ["forma de pagamento", "link de pagamento", "taxa do cartão", "parcelado", "Mercado Livre", "maquininha", "acréscimo", "aumentar o preço", "subir o preço", "cobrar mais caro"] },
  { slug: "clientes", titulo: "Clientes", grupo: "Por tarefa", resumo: "Cadastrar o cliente da loja e ver o que ele já comprou." },
  { slug: "orcamento", titulo: "Orçamento", grupo: "Por tarefa", resumo: "Salvar, imprimir, achar e faturar um orçamento.", palavras: ["acréscimo", "aumentar o preço", "preço orçado"] },
  { slug: "entrega", titulo: "Pedido para entrega e romaneio", grupo: "Por tarefa", resumo: "Marcar a entrega, mudar depois de fechada e imprimir o romaneio sem preço." },
  { slug: "devolver", titulo: "Devolver, trocar e cancelar", grupo: "Por tarefa", resumo: "Quando o cliente volta atrás." },
  { slug: "fiado", titulo: "Fiado e receber fiado", grupo: "Por tarefa", resumo: "Vender para pagar depois, com limite e bloqueio por atraso, cobrar pelo WhatsApp e fazer acordo em parcelas.", palavras: ["estorno", "estornar", "desfazer", "estornar recebimento", "desfazer recebimento"] },
  { slug: "caixa", titulo: "Caixa", grupo: "Por tarefa", resumo: "Abrir e encerrar o turno, sangria, malote, banco, cartão e cheques.", palavras: ["extrato", "estornar transferência", "estorno de transferência", "agendado", "saldo futuro", "com agendados", "sangria", "depósito", "depositar", "confirmar sangria", "malote", "passar troco", "outra gaveta", "transferir gaveta", "passar para outra gaveta", "abas do caixa", "aba contas", "aba gavetas", "desfazer sangria", "filtrar por loja", "lojas desta conta"] },
  { slug: "dinheiro", titulo: "Financeiro", grupo: "Por tarefa", resumo: "Hoje, A receber, Aprovações e conferir com o banco.", palavras: ["arquivar", "excluir", "apagar", "lançamento errado", "arquivadas", "taxa da antecipação", "recebido com taxa", "antecipação", "cartão recebido", "imprimir contas", "relatório do dia", "subtotal por loja", "contas por loja", "dinheiro", "financeiro"] },
  { slug: "a-pagar", titulo: "A pagar e despesas", grupo: "Por tarefa", resumo: "Pagar a conta da compra, despesas fixas e Vendeu, Pagou.", palavras: ["estorno", "estornar", "desfazer", "pagamento errado", "desfazer pagamento", "data futura", "agendar", "contas pagas", "pesquisar fornecedor", "folha", "destinatário", "gerência", "pagar com a gerência", "dinheiro da gerência", "arquivar", "excluir", "apagar", "lançamento errado", "arquivadas", "imprimir contas", "relatório do dia", "subtotal por loja", "contas por loja"] },
  { slug: "centros-de-custo", titulo: "Centros de custo", grupo: "Por tarefa", resumo: "A árvore onde cada despesa é classificada: criar subcentros, mover, ordenar e reclassificar.", palavras: ["subcentro", "novo centro", "voltar ao nome original", "nó de sistema", "finalidade"] },
  { slug: "estatisticas", titulo: "Estatísticas", grupo: "Por tarefa", resumo: "Visão geral, vendas, financeiro, resultado, itens, estoque, DRE, equilíbrio e relatórios para imprimir." },
  { slug: "itens", titulo: "Itens", grupo: "Por tarefa", resumo: "O resultado de cada produto ou categoria: markup, margem, contribuição e reposição." },
  { slug: "dre", titulo: "DRE", grupo: "Por tarefa", resumo: "Da venda ao lucro líquido, em competência ou em caixa, com a origem de cada valor e a comparação entre períodos." },
  { slug: "equilibrio", titulo: "Equilíbrio", grupo: "Por tarefa", resumo: "Quanto vender no mês para cobrir as despesas fixas, com complemento, objetivo de lucro e venda por dia." },
  { slug: "estoque-a-custo", titulo: "Estoque a custo", grupo: "Por tarefa", resumo: "O valor do estoque, os índices sobre ele, a cobertura em dias e os produtos sem vendas." },
  { slug: "historico", titulo: "Histórico", grupo: "Por tarefa", resumo: "Quem fez cada coisa e quando." },
  { slug: "glossario", titulo: "Glossário", grupo: "Consulta", resumo: "As palavras do sistema, explicadas." },
  { slug: "perguntas", titulo: "Perguntas frequentes", grupo: "Consulta", resumo: "Por que o sistema recusou, e o que fazer." },
];

/**
 * Endereços de partes que fundiram: o slug antigo redireciona para o novo, com a âncora quando há.
 * Link guardado em favorito ou impresso continua achando a seção.
 */
export const PARTES_ANTIGAS: Record<string, string> = {
  "financeiro-das-lojas": "dinheiro",
  despesas: "a-pagar",
  resultado: "estatisticas#resultado",
  relatorios: "estatisticas#vendas",
};

export const GRUPOS: GrupoDoCapitulo[] = ["Por função", "Por tarefa", "Consulta"];

/** Página extra, fora da sequência anterior/próximo. */
export const GUIA_DO_VENDEDOR = {
  href: `${BASE_DO_EMPORIO}/vendedor-imprimir`,
  titulo: "Guia do Vendedor para imprimir",
  resumo: "Uma folha A4 com o essencial do balcão.",
};

export type CapituloDoSistema = {
  slug: string;
  titulo: string;
  resumo: string;
  /** Sem `href` o capítulo ainda não existe e aparece como "em breve". */
  href?: string;
};

export const CAPITULOS_DO_MANUAL: CapituloDoSistema[] = [
  { slug: "emporio", titulo: "Meu Empório", resumo: "Lojas, produtos, estoque, balcão, caixa e resultado.", href: BASE_DO_EMPORIO },
  { slug: "fazenda", titulo: "Minha Fazenda", resumo: "Pastos, rebanho e lavoura." },
  { slug: "financeiro", titulo: "Financeiro", resumo: "Contas a pagar e a receber." },
  { slug: "whatsapp", titulo: "Agente no WhatsApp", resumo: "Registrar pelo celular, por conversa." },
];

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** As partes cujo título, resumo ou palavras de busca contêm o termo (sem acento, sem maiúscula). Termo vazio traz todas. */
export function partesQueBatem(termo: string, partes: Parte[]): Parte[] {
  const alvo = normalizar(termo.trim());
  if (!alvo) return partes;
  return partes.filter(
    (p) =>
      normalizar(p.titulo).includes(alvo) ||
      normalizar(p.resumo).includes(alvo) ||
      (p.palavras ?? []).some((w) => normalizar(w).includes(alvo)),
  );
}

export function vizinhasDe(slug: string): { anterior: Parte | null; proxima: Parte | null } {
  const i = PARTES_DO_EMPORIO.findIndex((p) => p.slug === slug);
  return {
    anterior: i > 0 ? PARTES_DO_EMPORIO[i - 1] : null,
    proxima: i >= 0 && i < PARTES_DO_EMPORIO.length - 1 ? PARTES_DO_EMPORIO[i + 1] : null,
  };
}
