import type { ReactNode } from "react";
import { ParteCaixa, ParteDono, ParteGestor, ParteVendedor } from "./partes-funcao";
import {
  ParteDeCompras,
  ParteDeEquipe,
  ParteDeEstoque,
  ParteDeNotasRecebidas,
  ParteDePreco,
  ParteDePrimeirosPassos,
  ParteDeProdutos,
  ParteDeTipoDeProduto,
  ParteDeTransferencias,
} from "./partes-tarefa-1";
import {
  ParteDeCaixa,
  ParteDeDevolver,
  ParteDeFiado,
  ParteDeHistorico,
  ParteDeVender,
} from "./partes-tarefa-2";
import {
  ParteDeClientes,
  ParteDeConfiguracoes,
  ParteDeEntrega,
  ParteDeFornecedores,
  ParteDeFranqueados,
  ParteDeOrcamento,
  ParteDeVendedores,
} from "./partes-tarefa-3";
import { ParteDeAPagar, ParteDeDinheiro, ParteDeDre, ParteDeEquilibrio, ParteDeEstatisticas, ParteDeEstoqueACusto, ParteDeItens } from "./partes-tarefa-4";
import { ParteDeCentrosDeCusto } from "./partes-tarefa-5";
import { ParteDeMaquinasUsadas } from "./partes-tarefa-6";
import { ParteDeGlossario, ParteDePerguntas } from "./partes-consulta";

/** O texto de cada parte, pelo `slug` de `indice.ts`. */
export const CONTEUDOS: Record<string, () => ReactNode> = {
  dono: ParteDono,
  gestor: ParteGestor,
  vendedor: ParteVendedor,
  "caixa-papel": ParteCaixa,
  "primeiros-passos": ParteDePrimeirosPassos,
  configuracoes: ParteDeConfiguracoes,
  equipe: ParteDeEquipe,
  produtos: ParteDeProdutos,
  "tipo-de-produto": ParteDeTipoDeProduto,
  preco: ParteDePreco,
  compras: ParteDeCompras,
  "notas-recebidas": ParteDeNotasRecebidas,
  fornecedores: ParteDeFornecedores,
  franqueados: ParteDeFranqueados,
  vendedores: ParteDeVendedores,
  estoque: ParteDeEstoque,
  "maquinas-usadas": ParteDeMaquinasUsadas,
  transferencias: ParteDeTransferencias,
  vender: ParteDeVender,
  clientes: ParteDeClientes,
  orcamento: ParteDeOrcamento,
  entrega: ParteDeEntrega,
  devolver: ParteDeDevolver,
  fiado: ParteDeFiado,
  caixa: ParteDeCaixa,
  dinheiro: ParteDeDinheiro,
  "a-pagar": ParteDeAPagar,
  "centros-de-custo": ParteDeCentrosDeCusto,
  estatisticas: ParteDeEstatisticas,
  itens: ParteDeItens,
  dre: ParteDeDre,
  equilibrio: ParteDeEquilibrio,
  "estoque-a-custo": ParteDeEstoqueACusto,
  historico: ParteDeHistorico,
  glossario: ParteDeGlossario,
  perguntas: ParteDePerguntas,
};
