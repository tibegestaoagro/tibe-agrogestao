import type { Prisma } from "@/generated/prisma/client";
import { scoped } from "@/lib/prisma";

/**
 * Meu Empório, F6b (Q134): o Histórico. Só de acréscimo: toda escrita do
 * Empório e da Equipe grava UMA linha aqui, na mesma transação da mudança.
 * Este arquivo tem o catálogo fixo das ações, o registro e os formatadores das
 * frases; a leitura está em `actions/emporio-historico.ts`.
 */

/** O catálogo FIXO: chave gravada no banco, rótulo que a tela mostra. */
export const ACOES_DO_HISTORICO = {
  "estabelecimento.criar": "Criou uma loja",
  "estabelecimento.editar": "Editou uma loja",
  "estabelecimento.arquivar": "Arquivou uma loja",
  "vinculos.definir": "Definiu quem trabalha numa loja",
  "produto.criar": "Cadastrou um produto",
  "produto.editar": "Editou um produto",
  "produto.arquivar": "Arquivou um produto",
  "produto.lojas": "Mudou as lojas de um produto",
  "produto.segmentos": "Mudou os segmentos de um produto",
  "segmento.criar": "Criou um segmento",
  "segmento.editar": "Renomeou um segmento",
  "segmento.arquivar": "Arquivou um segmento",
  "segmento.reativar": "Reativou um segmento",
  "categoria.criar": "Criou uma categoria",
  "categoria.editar": "Renomeou uma categoria",
  "categoria.arquivar": "Arquivou uma categoria",
  "categoria.reativar": "Reativou uma categoria",
  "produto.converter_unidade": "Converteu a unidade de um produto",
  "apresentacao.criar": "Criou uma apresentação",
  "apresentacao.editar": "Editou uma apresentação",
  "apresentacao.arquivar": "Arquivou uma apresentação",
  "preco.definir": "Mudou um preço",
  "configuracoes.balcao": "Mudou os atalhos do balcão ou as etiquetas",
  "compra.criar": "Lançou uma compra",
  "compra.receber": "Recebeu uma compra",
  "compra.cancelar": "Cancelou uma compra",
  "estoque.implantar": "Informou o estoque inicial",
  "estoque.contar": "Contou o estoque",
  "estoque.perda": "Registrou uma perda",
  "estoque.uso": "Registrou uso de material",
  "estoque.limites": "Definiu os limites de estoque",
  "estoque.reposicao": "Mandou itens para a lista de reposição",
  "transferencia.enviar": "Enviou uma transferência",
  "transferencia.receber": "Recebeu uma transferência",
  "transferencia.resolver": "Resolveu a diferença de uma transferência",
  "transferencia.cancelar": "Cancelou uma transferência",
  "producao.receita": "Definiu uma composição",
  "producao.produzir": "Registrou uma produção",
  "producao.cancelar": "Cancelou uma produção",
  "venda.criar": "Registrou uma venda",
  "venda.cancelar": "Cancelou uma venda",
  "venda.editar": "Editou uma venda",
  "venda.devolver": "Registrou uma devolução",
  "venda.trocar": "Registrou uma troca",
  "venda.pedido_para_entrega": "Mudou o pedido para entrega de uma venda",
  "orcamento.criar": "Salvou um orçamento",
  "orcamento.editar": "Editou um orçamento",
  "orcamento.cancelar": "Cancelou um orçamento",
  "fiado.receber": "Recebeu um fiado",
  "fiado.limite": "Mudou o limite de fiado de um cliente",
  "fiado.prazo": "Mudou o prazo de fiado",
  "fiado.liberar": "Liberou o crédito de um cliente bloqueado",
  "fiado.cobrar": "Cobrou um fiado atrasado",
  "fiado.acordo": "Acordo de fiado",
  "fiado.acordo.desfazer": "Acordo de fiado desfeito",
  "pagamento.pedir": "Pedido de aprovação de pagamento",
  "pagamento.aprovar": "Pagamento aprovado",
  "pagamento.recusar": "Pagamento recusado",
  "pagamento.vencer": "Pedido de pagamento vencido",
  "conciliacao.carimbar": "Conferência com o banco",
  "conciliacao.descarimbar": "Conferência desfeita",
  "conciliacao.carimbar_lote": "Conferência de várias linhas com o banco",
  "conciliacao.descarimbar_lote": "Conferência de várias linhas desfeita",
  "conciliacao.saldo_informado": "Informou o saldo do banco",
  "conciliacao.importar": "Importou um extrato do banco",
  "conciliacao.conta_do_arquivo": "Ligou uma conta ao identificador do extrato do banco",
  "conciliacao.casar": "Casou uma linha do extrato com um lançamento",
  "conciliacao.desfazer_par": "Desfez o par de uma linha do extrato",
  "conciliacao.ignorar": "Ignorou uma linha do extrato",
  "conciliacao.desfazer_ignorada": "Voltou a aberta uma linha ignorada do extrato",
  "financeiro.data_corrigida": "Data do lançamento corrigida",
  "cartao.conferir": "Conferiu uma parcela de cartão",
  "cartao.conferir_dia": "Conferiu o cartão de um dia",
  "cartao.desfazer_conferencia": "Desfez a conferência de uma parcela de cartão",
  "cartao.estorno_conferida": "Estorno da parcela conferida",
  "caixa.transferir": "Transferiu dinheiro",
  "caixa.estornar_transferencia": "Estornou uma transferência",
  "entre_empresas.transferir": "Transferiu dinheiro entre empresas",
  "entre_empresas.estornar_transferencia": "Estornou uma transferência entre empresas",
  "entre_empresas.devolver": "Devolveu dinheiro entre empresas",
  "entre_empresas.estornar_devolucao": "Estornou uma devolução entre empresas",
  "caixa.conferir": "Conferiu a gaveta",
  "caixa.saldo_inicial": "Informou o saldo inicial do caixa",
  // Sem tela: gravada pelo suporte ao apagar um saldo inicial a pedido do usuário (19/11/2026).
  "caixa.saldo_inicial_removido": "Saldo inicial removido pelo suporte",
  // Sem tela: gravada por `scripts/zerar-financeiro-conta.ts` (19/11/2026).
  "suporte.financeiro_zerado": "Financeiro zerado pelo suporte",
  "caixa.criar": "Criou um caixa",
  "caixa.abrir": "Abriu o caixa",
  "caixa.sangria": "Fez uma sangria",
  "caixa.desfazer_sangria": "Desfez uma sangria",
  "caixa.transferir_gaveta": "Passou dinheiro de uma gaveta para outra",
  "caixa.encerrar": "Encerrou o caixa",
  "caixa.confirmar_entrega": "Confirmou o dinheiro recebido",
  "cheque.depositar": "Depositou um cheque",
  "cheque.compensar": "Compensou um cheque",
  "cheque.devolvido": "Marcou um cheque como devolvido",
  "cheque.completar": "Completou ou corrigiu um cheque",
  "cheque.receber": "Recebeu um cheque no fiado",
  "cheque.devolvido_ao_cliente": "Devolveu um cheque ao cliente",
  "cheque.devolvido_temporario": "Registrou a devolução temporária de um cheque",
  "cheque.repassar": "Repassou um cheque a um fornecedor",
  "cheque.repassado_voltou": "Registrou a devolução de um cheque repassado",
  "boleto.pagar": "Marcou um boleto como pago",
  "boleto.fiado": "Mandou um boleto para o fiado",
  "cartao.regra": "Mudou uma regra de cartão",
  "cartao.regra_remover": "Removeu uma regra de cartão",
  "cartao.adquirente.criar": "Cadastrou uma adquirente",
  "cartao.adquirente.editar": "Editou uma adquirente",
  "cartao.antecipar": "Antecipou recebíveis do cartão",
  "cartao.receber_venda": "Recebeu uma venda no cartão com a taxa da antecipação",
  "cartao.antecipacao.desfazer": "Desfez uma antecipação de recebíveis",
  "cartao.adquirente.arquivar": "Arquivou uma adquirente",
  "cartao.adquirente.reativar": "Reativou uma adquirente",
  "cartao.taxa.criar": "Criou uma taxa de cartão",
  "cartao.taxa.renovar": "Mudou uma taxa de cartão por nova vigência",
  "cartao.taxa.editar": "Editou uma taxa de cartão",
  "cartao.taxa.remover": "Removeu ou encerrou uma taxa de cartão",
  "forma.criar": "Criou uma forma de pagamento",
  "forma.editar": "Editou uma forma de pagamento",
  "forma.arquivar": "Arquivou uma forma de pagamento",
  "forma.reativar": "Reativou uma forma de pagamento",
  "despesa.fixa": "Mexeu numa despesa fixa",
  "despesa.fixa.recalcular": "Recalculou o mês de uma despesa fixa",
  "despesa.fixa.valor": "Mudou o valor de uma despesa fixa a partir de um mês",
  "despesa.fixa.valor_aplicar": "Aplicou o novo valor a uma conta de despesa fixa",
  "despesa.regra_variavel": "Mexeu numa regra de despesa variável",
  "despesa.corrigir": "Corrigiu uma despesa",
  "despesa.pagar": "Pagou despesas",
  "baixa.estornar": "Estornou uma baixa",
  "baixa.estornar_liquidacao": "Estornou uma liquidação",
  "liquidacao.lote": "Liquidou um lote",
  "despesa.avulsa.criar": "Criou uma conta avulsa",
  "despesa.adiar": "Adiou o vencimento de uma conta",
  "despesa.cancelar": "Conta arquivada",
  "despesa.desarquivar": "Conta voltou do arquivo",
  "conta.transportadora": "Definiu a transportadora de um frete",
  "conta.destinatario": "Mudou o destinatário de uma conta",
  "conta.editada": "Editou uma conta avulsa",
  "encontro.compensar": "Fez um encontro de contas",
  "encontro.estornar": "Estornou um encontro de contas",
  "encontro.compensar_entre_empresas": "Fez um encontro de contas entre empresas",
  "encontro.estornar_entre_empresas": "Estornou um encontro de contas entre empresas",
  "titulo.prever": "Previu a liquidação de um título",
  "encargos.regra": "Mudou uma regra de juros e multa",
  "encargos.regra_removida": "Removeu uma exceção de juros e multa",
  "encargos.dispensa": "Cobrou menos juros ou multa que o calculado",
  "receber.avulsa.criar": "Criou uma conta a receber avulsa",
  "receber.avulsa.cancelar": "Conta arquivada",
  "receber.avulsa.desarquivar": "Conta voltou do arquivo",
  "lancamento.direto.criar": "Fez um lançamento direto",
  "lancamento.direto.estornar": "Estornou um lançamento direto",
  "conta_bancaria.criar": "Criou uma conta bancária",
  "conta_bancaria.editar": "Editou uma conta bancária",
  "conta_bancaria.pix": "Definiu a conta do Pix",
  "limite_bancario.criar": "Definiu o limite de uma conta bancária",
  "limite_bancario.editar": "Mudou o limite de uma conta bancária",
  "limite_bancario.encerrar": "Encerrou o limite de uma conta bancária",
  "empresa.criar": "Criou uma empresa",
  "empresa.editar": "Editou uma empresa",
  "empresa.arquivar": "Arquivou uma empresa",
  "centro_de_custo.criar": "Criou um centro de custo",
  "centro_de_custo.editar": "Editou um centro de custo",
  "centro_de_custo.mover": "Moveu um centro de custo",
  "centro_de_custo.importar": "Importou centros de custo de uma planilha",
  "centro_de_custo.ordenar": "Mudou a ordem dos centros de custo",
  "centro_de_custo.inativar": "Inativou um centro de custo",
  "centro_de_custo.reativar": "Reativou um centro de custo",
  "centro_de_custo.classificar": "Classificou um centro de custo",
  "lancamento.reclassificar": "Mudou o centro de custo de um lançamento",
  "lancamento.excecao": "Abriu exceção na classificação de um lançamento",
  "lancamento.excecao_limpar": "Desfez a exceção na classificação de um lançamento",
  "primeiros_passos.concluir": "Marcou um primeiro passo",
  "cliente.cadastrar": "Cadastrou um cliente",
  "cliente.completar": "Completou o cadastro de um cliente",
  "cliente.editar": "Editou um cliente",
  "cliente.arquivar": "Arquivou um cliente",
  "cliente.desarquivar": "Desarquivou um cliente",
  "fornecedor.cadastrar": "Cadastrou um fornecedor",
  "fornecedor.editar": "Editou um fornecedor",
  "fornecedor.arquivar": "Arquivou um fornecedor",
  "fornecedor.desarquivar": "Desarquivou um fornecedor",
  "nota.importar": "Importou uma nota recebida",
  "nota.importar_assinatura_nao_oficial": "Importou uma nota recebida aceitando a assinatura não oficial",
  "nota.descartar": "Descartou uma nota recebida",
  "nota.lancar": "Lançou uma nota recebida",
  "nota.criar_produto": "Criou um produto pela nota recebida",
  "nota.voltar_pendente": "Voltou uma nota recebida para pendente",
  "nota.recusada_certificado": "Recusou uma nota pelo certificado de quem a emitiu",
  "nota.importar_sem_assinatura": "Importou uma nota recebida aceitando o XML sem a assinatura do fornecedor",
  "nota.digitar": "Digitou uma nota recebida a partir da nota impressa",
  "nota.anotar": "Mudou a anotação de uma nota recebida",
  "nota.trocar_xml": "Trocou a cópia da nota pelo XML original",
  "franqueado.cadastrar": "Cadastrou um franqueado",
  "franqueado.editar": "Editou um franqueado",
  "franqueado.arquivar": "Arquivou um franqueado",
  "franqueado.desarquivar": "Desarquivou um franqueado",
  "franqueado.pagar": "Pagou o crédito de um franqueado",
  "vendedor.cadastrar": "Cadastrou um vendedor",
  "vendedor.editar": "Editou um vendedor",
  "vendedor.arquivar": "Arquivou um vendedor",
  "vendedor.desarquivar": "Desarquivou um vendedor",
  "vendedor.pagar": "Pagou a comissão de um vendedor",
  "vendedor.cancelar_pagamento": "Cancelou o pagamento da comissão de um vendedor",
  "equipe.cadastrar": "Cadastrou alguém na equipe",
  "equipe.alterar": "Alterou alguém da equipe",
  // Antes da Q190 (06/11/2026), tirar zerava a função; as linhas antigas ficam com este rótulo.
  "equipe.tirar": "Tirou alguém do Empório",
  "equipe.desativar": "Desativou alguém da equipe",
  "equipe.reativar": "Reativou alguém da equipe",
  "desconto.autorizar": "Autorizou um desconto com PIN",
  "pin.definir": "Definiu o PIN de autorização",
  "equipe.pin_apagar": "Apagou o PIN de alguém da equipe",
  "equipe.permissoes_fechamento": "Mudou quem fecha e reabre o mês",
  "fechamento.fechar": "Fechou o mês de uma empresa",
  "fechamento.reabrir": "Reabriu o mês de uma empresa",
  "fechamento.desfazer_falhou": "Um fechamento ficou sem retrato e precisa ser reaberto",
  "configuracoes.editar": "Editou as configurações do Empório",
  "configuracoes.logo": "Mexeu no logo do Empório",
  "maquina.criar": "Cadastrou uma máquina usada",
  "maquina.editar": "Editou uma máquina usada",
  "maquina.situacao": "Mudou a situação de uma máquina usada",
  "maquina.arquivar": "Arquivou uma máquina usada",
  "maquina.entrada.corrigir": "Corrigiu a entrada de uma máquina usada",
  "maquina.custo.lancar": "Lançou um custo numa máquina usada",
  "maquina.custo.ligar": "Ligou uma conta a uma máquina usada",
  "maquina.custo.desfazer": "Desfez um custo de máquina usada",
  "maquina.anexo.enviar": "Anexou um arquivo a uma máquina usada",
  "maquina.anexo.apagar": "Apagou um anexo de máquina usada",
} as const;

export type AcaoDoHistorico = keyof typeof ACOES_DO_HISTORICO;

export const rotuloDaAcao = (action: string): string =>
  (ACOES_DO_HISTORICO as Record<string, string>)[action] ?? action;

export type MudancaDoHistorico = { campo: string; antes: unknown; depois: unknown };

/** Quem fez: o ator da action. */
export type AtorHistorico = { id: string };

/** O `tx` da transação da action, ou o próprio `db` quando ela não abre uma. */
type ClientHistorico = {
  emporioAuditLog: { create: (args: { data: Prisma.EmporioAuditLogUncheckedCreateInput }) => PromiseLike<unknown> };
};

export type EntradaDoHistorico = {
  action: AcaoDoHistorico;
  establishment_id?: string | null;
  target_type: string;
  target_id?: string | null;
  summary: string;
  changes?: MudancaDoHistorico[];
};

/** Só faz o `create`. A atomicidade é de quem chama: passe o `tx`. */
export async function registrarNoHistorico(
  tx: ClientHistorico,
  ator: AtorHistorico,
  entrada: EntradaDoHistorico,
): Promise<void> {
  await tx.emporioAuditLog.create({
    data: scoped({
      user_id: ator.id,
      establishment_id: entrada.establishment_id ?? null,
      action: entrada.action,
      target_type: entrada.target_type,
      target_id: entrada.target_id ?? null,
      summary: entrada.summary,
      ...(entrada.changes && entrada.changes.length > 0
        ? { changes: entrada.changes as unknown as Prisma.InputJsonValue }
        : {}),
    }),
  });
}

// ---------------------------------------------------------------------------
// Frases
// ---------------------------------------------------------------------------

/** "R$ 120,00", com espaço comum (o do Intl é inseparável e atrapalha a busca). */
export const dinheiro = (n: number): string =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");

/** Quantidade com a unidade: "2,5 kg". Sem unidade, só o número. */
export function quantidade(n: number, unidade?: string | null): string {
  const t = n.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  return unidade ? `${t} ${unidade}` : t;
}

export const itens = (n: number): string => `${n} ${n === 1 ? "item" : "itens"}`;

/** "na Loja Centro", ou vazio quando a escrita não é de uma loja. */
export const naLoja = (nome?: string | null): string => (nome ? ` na ${nome}` : "");

/** Compara antes e depois (valores simples, listas e nulos). */
function igual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * `[{ campo, antes, depois }]` só com o que mudou. `campos` mapeia a chave do
 * objeto para o rótulo legível ("Preço"); `formatar` opcional converte o valor
 * para a frase (dinheiro, por exemplo).
 */
export function diferencas(
  antes: Record<string, unknown>,
  depois: Record<string, unknown>,
  campos: Record<string, string>,
  formatar: Record<string, (v: unknown) => unknown> = {},
): MudancaDoHistorico[] {
  const saida: MudancaDoHistorico[] = [];
  for (const [chave, rotulo] of Object.entries(campos)) {
    if (!(chave in depois)) continue;
    const a = antes[chave];
    const d = depois[chave];
    if (igual(a, d)) continue;
    const f = formatar[chave];
    saida.push({ campo: rotulo, antes: f ? f(a) : (a ?? null), depois: f ? f(d) : (d ?? null) });
  }
  return saida;
}

/** O caminho do painel para o alvo, quando existe tela. */
export function linkDoAlvo(targetType: string, targetId: string | null): string | null {
  switch (targetType) {
    case "venda":
      return targetId ? `/emporio/vendas/${targetId}` : null;
    case "orcamento":
      return targetId ? `/emporio/orcamentos/${targetId}` : null;
    case "produto":
      return targetId ? `/emporio/produtos/${targetId}` : null;
    case "segmento":
      return "/emporio/produtos/segmentos";
    case "categoria":
      return "/emporio/produtos/categorias";
    case "maquina":
      return targetId ? `/emporio/maquinas-usadas/${targetId}` : null;
    case "compra":
      return "/emporio/compras";
    case "transferencia":
      return "/emporio/transferencias";
    // As linhas antigas apontam para o contato; a migração preserva o id no cliente.
    case "cliente":
    case "contato":
      return targetId ? `/emporio/clientes/${targetId}` : null;
    case "nota":
      return targetId ? `/emporio/compras/notas/${targetId}` : null;
    case "fornecedor":
      return targetId ? `/emporio/fornecedores/${targetId}` : null;
    case "pedido_pagamento":
      return "/emporio/financeiro/aprovacoes";
    case "conta":
    case "conta_bancaria":
      return targetId ? `/emporio/caixa?lugar=conta:${targetId}` : null;
    default:
      return null;
  }
}
