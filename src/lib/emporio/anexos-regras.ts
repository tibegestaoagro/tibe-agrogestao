/**
 * Limites e recusas dos anexos das máquinas usadas. Puro, sem import de servidor nem do SDK do Blob:
 * a action confere com ele, e a tela usa o mesmo para recusar antes de gastar a internet de quem envia.
 */

export const TIPOS_DE_ANEXO = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MEGAS = 10;
export const TAMANHO_MAXIMO_DO_ANEXO = MEGAS * 1024 * 1024;
const NOME_MAXIMO = 200;

export const LIMITES_DO_ANEXO = `Fotos (JPEG, PNG ou WEBP) ou PDF, até ${MEGAS} MB cada.`;

export type RecusaDeAnexo = { field: "file_name" | "mime_type" | "size_bytes"; message: string };

/** O nome que aparece na ficha e no download: sem caractere de controle, de formatação (o U+202E inverte a exibição) nem meio caractere solto. */
export const limparNomeDoAnexo = (v: unknown): string =>
  typeof v === "string" ? v.replace(/[\p{Cc}\p{Cf}\p{Surrogate}]/gu, "").trim() : "";

/** Recebe o nome já limpo. */
export function recusaDoNome(nome: string): RecusaDeAnexo | null {
  if (!nome) return { field: "file_name", message: "Informe o nome do arquivo." };
  return nome.length > NOME_MAXIMO ? { field: "file_name", message: `O nome do arquivo tem no máximo ${NOME_MAXIMO} caracteres.` } : null;
}

export function recusaDoArquivo(mime: unknown, tamanho: unknown): RecusaDeAnexo | null {
  if (typeof mime !== "string" || !TIPOS_DE_ANEXO.includes(mime)) {
    return { field: "mime_type", message: "Envie uma foto (JPEG, PNG ou WEBP) ou um PDF." };
  }
  if (typeof tamanho !== "number" || !Number.isInteger(tamanho) || tamanho <= 0) {
    return { field: "size_bytes", message: "O arquivo está vazio." };
  }
  return tamanho > TAMANHO_MAXIMO_DO_ANEXO ? { field: "size_bytes", message: `O arquivo passa de ${MEGAS} MB.` } : null;
}
