/** O aviso da lista, que mistura os três documentos. */
export const AVISO_DO_CANCELAMENTO_NA_LISTA =
  "O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois. Na dúvida, consulte a chave no portal da NF-e, do CT-e ou da NFS-e.";

/** O aviso fixo do detalhe: a assinatura e a autorização são conferidas, o cancelamento posterior não. */
const AVISO_DO_CANCELAMENTO =
  "O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois. Na dúvida, consulte a chave no portal da NF-e.";

/**
 * O mesmo aviso na ficha de UMA nota, dito do jeito que vale para a origem dela: a nota sem assinatura só teve a
 * autorização conferida, e a digitada nem isso (o texto geral diria uma conferência que não aconteceu).
 */
export function avisoDoCancelamentoDa(
  origin: "xml_assinado" | "xml_sem_assinatura" | "digitada",
  documento: "nfe" | "cte" | "nfse" = "nfe",
): string {
  // Q689: a nota de serviço digitada não passa pela Receita; quem a emite é a prefeitura.
  if (origin === "digitada" && documento === "nfse") {
    return "O Tibé não conferiu esta nota com a prefeitura e não sabe se ela foi cancelada. Na dúvida, consulte a nota no portal da NFS-e ou no site da prefeitura.";
  }
  const texto = textoDoCancelamento(origin);
  if (documento === "cte") return texto.replace("portal da NF-e", "portal do CT-e");
  return documento === "nfse" ? texto.replace("portal da NF-e", "portal nacional da NFS-e") : texto;
}

function textoDoCancelamento(origin: "xml_assinado" | "xml_sem_assinatura" | "digitada"): string {
  if (origin === "xml_sem_assinatura") {
    return "O Tibé confere a autorização da nota, mas não sabe se ela foi cancelada depois. Na dúvida, consulte a chave no portal da NF-e.";
  }
  if (origin === "digitada") {
    return "O Tibé não conferiu esta nota com a Receita e não sabe se ela foi cancelada. Na dúvida, consulte a chave no portal da NF-e.";
  }
  return AVISO_DO_CANCELAMENTO;
}

/** Q551: a chave bipada não está no Tibé. */
export const BIPAR_SEM_ITENS = "O código de barras traz só o número da nota, e não os itens.";

/** Os textos dos painéis de bipar a chave, nas Notas recebidas e em Compras. */
export const BIPAR_CHAVE_VAZIA = "Bipe ou digite a chave de acesso.";
export const BIPAR_DICA_DA_CHAVE = "São 44 caracteres. Pode digitar com espaços, como vêm impressos na nota.";
/** Q689: o Bipar das Notas recebidas aceita também a chave da NFS-e; o de Compras não. */
export const BIPAR_DICA_DAS_NOTAS =
  "São 44 caracteres, ou 50 na nota de serviço. Pode digitar com espaços, como vêm impressos na nota.";
export const BIPAR_SEM_VALORES = "A chave traz só a identificação da nota, e não os valores.";

/** A lista de empresas só tem as com CNPJ; vazia, a frase diz o caminho. */
export const SEM_EMPRESA_COM_CNPJ =
  "Nenhuma empresa desta conta tem CNPJ cadastrado. Para lançar notas, o dono ou o gerente geral precisa cadastrar o CNPJ em Configurações > Empresas.";

export const SITUACAO_DA_NOTA: Record<string, { rotulo: string; variante: "amber" | "green" | "gray" }> = {
  pendente: { rotulo: "Pendente", variante: "amber" },
  lancada: { rotulo: "Lançada", variante: "green" },
  descartada: { rotulo: "Descartada", variante: "gray" },
};

const LANCADA_COMO: Record<string, string> = {
  compra: "Lançada: Compra",
  despesa: "Lançada: Despesa",
  compra_e_despesa: "Lançada: Compra e despesa",
};

/** O rótulo da situação; a lançada diz o que gerou (bonificação conta como compra). */
export function rotuloDaSituacao(status: string, lancadaComo: string | null): string {
  if (status === "lancada" && lancadaComo && LANCADA_COMO[lancadaComo]) return LANCADA_COMO[lancadaComo];
  return SITUACAO_DA_NOTA[status]?.rotulo ?? status;
}

export const SITUACAO_DA_CONTA: Record<string, string> = {
  pending: "A pagar",
  paid: "Paga",
  cancelled: "Cancelada",
};

/** Os selos da origem da nota (a lista e a ficha). A "Assinatura não oficial" segue só para o XML assinado. */
export const SELO_NAO_CONFERIDA = "Não conferida";
export const SELO_DIGITADA = "Digitada";
export const SELO_ASSINATURA_NAO_OFICIAL = "Assinatura não oficial";

/** O aviso da ficha para as origens novas. O nome de quem aceitou entra no fim, montado pela ficha. */
export const AVISO_DA_NOTA_NAO_CONFERIDA =
  "Esta nota entrou sem a assinatura do fornecedor: o XML foi remontado por um site de consulta. O Tibé conferiu a chave e o protocolo da Receita, mas não consegue provar que o arquivo não foi alterado.";
export const AVISO_DA_NOTA_DIGITADA =
  "Esta nota foi digitada a partir da nota impressa. O Tibé não a conferiu com o XML da Receita: confira os valores com o DANFE antes de lançar.";
/** Q689: a nota de serviço digitada não tem DANFE. */
export const AVISO_DA_NFSE_DIGITADA =
  "Esta nota de serviço foi digitada à mão. O Tibé não a conferiu com o XML: confira os valores com a NFS-e antes de lançar.";

/** O aceite do XML sem assinatura, no painel de importar (um arquivo e lote). */
export const DICA_DO_ARQUIVO_XML =
  "Um ou vários arquivos .xml (até 100 por vez), de até 1 MB cada. Aceita NF-e, CT-e e NFS-e (nota de serviço). A NF-e e o CT-e precisam da autorização da Receita. NF-e remontada por site de consulta entra como nota não conferida.";
export const ACEITE_SEM_ASSINATURA_AVISO =
  "Este XML foi remontado por um site de consulta e não traz a assinatura do fornecedor. O Tibé confere a chave e o protocolo da Receita, mas não consegue provar que o arquivo não foi alterado. Se você confia nele, pode aceitar mesmo assim.";
export const ACEITE_SEM_ASSINATURA_ROTULO = "Aceitar sem a assinatura";
export const ACEITE_SEM_ASSINATURA_TITULO = "Aceitar nota sem a assinatura do fornecedor?";
export const ACEITE_SEM_ASSINATURA_DESCRICAO =
  "A nota fica marcada como “Não conferida” na lista e na ficha, e o Histórico guarda que foi você quem aceitou. O Tibé continua conferindo a chave, o protocolo, os valores e o destinatário.";
export const ACEITE_DO_LOTE_SEM_ASSINATURA_AVISO =
  "Estes arquivos foram remontados por um site de consulta e não trazem a assinatura do fornecedor. Se você confia neles, pode aceitar todos de uma vez. Cada nota fica marcada como não conferida.";
export const ACEITE_DO_LOTE_SEM_ASSINATURA_TITULO = "Aceitar as notas sem a assinatura do fornecedor?";
export const ACEITE_DO_LOTE_SEM_ASSINATURA_DESCRICAO =
  "Cada nota fica marcada como “Não conferida” na lista e na ficha, e o Histórico guarda que foi você quem aceitou. O Tibé continua conferindo a chave, o protocolo, os valores e o destinatário.";

/** Quem paga o frete (Q519), na ordem do `modFrete` do XML. */
export const ROTULO_DO_FRETE: Record<
  "emitente" | "destinatario" | "terceiros" | "proprio_emitente" | "proprio_destinatario" | "sem_frete",
  string
> = {
  emitente: "Por conta do emitente (CIF)",
  destinatario: "Por conta do destinatário (FOB)",
  terceiros: "Por conta de terceiros",
  proprio_emitente: "Transporte próprio do emitente",
  proprio_destinatario: "Transporte próprio do destinatário",
  sem_frete: "Sem frete",
};
