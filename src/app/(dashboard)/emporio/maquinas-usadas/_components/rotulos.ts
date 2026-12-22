/**
 * Rótulos das máquinas usadas. Arquivo sem "use client" de propósito: a lista e
 * a ficha (server) e os painéis (client) leem os mesmos nomes.
 */

export const TIPO_ROTULO: Record<string, string> = {
  trator: "Trator",
  colheitadeira: "Colheitadeira",
  plantadeira: "Plantadeira",
  pulverizador: "Pulverizador",
  implemento: "Implemento",
  outro: "Outra máquina",
};

export const SITUACAO: Record<string, { rotulo: string; variante: "amber" | "green" | "gray" }> = {
  em_reforma: { rotulo: "Em reforma", variante: "amber" },
  disponivel: { rotulo: "Disponível", variante: "green" },
  vendida: { rotulo: "Vendida", variante: "gray" },
};

export const CUSTO_ROTULO: Record<string, string> = {
  peca_estoque: "Peça do estoque",
  peca_comprada: "Peça comprada",
  servico: "Serviço de oficina",
  pneu: "Pneu",
  pintura: "Pintura",
  outro: "Outro",
};

/** O que falta na entrada, para a lista e a ficha. Recebida não precisa de aviso. */
export const ENTRADA_PENDENTE: Record<string, string> = {
  compra_pendente: "Compra a receber",
  aguardando_nota: "Aguardando a nota",
};

/** "2026-01-15" (ou instante de coluna de data) vira "15/01/2026", sem fuso. */
export const diaBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
