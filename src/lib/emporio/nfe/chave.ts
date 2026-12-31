/**
 * Chave de acesso da NF-e e do CT-e (44 caracteres) e da NFS-e (50). Puro, sem banco.
 *
 * O que segue descreve a de 44.
 * Posições: cUF (2), AAMM (4), CNPJ (14, alfanumérico desde a IN RFB 2.229/2024),
 * modelo (2), série (3), número (9), tpEmis (1), cNF (8), cDV (1).
 * O dígito verificador é módulo 11, pesos 2 a 9 da direita para a esquerda, e cada
 * caractere vale o código ASCII menos 48 (os dígitos valem o próprio número).
 */

/** Dígito verificador de uma chave de 43 caracteres. Resto 0 ou 1 dá 0. */
export function digitoDaChave(chave43: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = chave43.length - 1; i >= 0; i--) {
    soma += (chave43.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export function chaveValida(chave: string): boolean {
  if (typeof chave !== "string" || !/^\d{6}[0-9A-Z]{14}\d{24}$/.test(chave)) return false;
  return digitoDaChave(chave.slice(0, 43)) === Number(chave[43]);
}

export type PartesDaChave = {
  cUF: string;
  aamm: string;
  cnpj: string;
  modelo: string;
  serie: string;
  numero: string;
  tpEmis: string;
  cNF: string;
  cDV: string;
};

export function partesDaChave(chave: string): PartesDaChave {
  return {
    cUF: chave.slice(0, 2),
    aamm: chave.slice(2, 6),
    cnpj: chave.slice(6, 20),
    modelo: chave.slice(20, 22),
    serie: chave.slice(22, 25),
    numero: chave.slice(25, 34),
    tpEmis: chave.slice(34, 35),
    cNF: chave.slice(35, 43),
    cDV: chave.slice(43, 44),
  };
}

export type TipoDoDocumento = "nfe" | "cte" | "nfse";

/**
 * 50 caracteres é NFS-e; 44 com modelo 57 é CT-e; o resto é NF-e. Nunca lança.
 * O tamanho vem primeiro: na chave de 50 as posições 21 e 22 caem dentro da inscrição do prestador (Q571).
 */
export function tipoDoDocumento(chave: string): TipoDoDocumento {
  if (chave.length === 50) return "nfse";
  if (chave.length === 44 && partesDaChave(chave).modelo === "57") return "cte";
  return "nfe";
}

/** A chave da NFS-e: formato próprio e o mesmo dígito verificador, sobre os 49 primeiros (Q572). */
export function chaveNfseValida(chave: string): boolean {
  if (typeof chave !== "string" || !/^\d{9}[0-9A-Z]{14}\d{27}$/.test(chave)) return false;
  return digitoDaChave(chave.slice(0, 49)) === Number(chave[49]);
}

/** Q689: a única chave de NFS-e num texto lido (o endereço do QR Code); nenhuma ou mais de uma dá null. */
export function chaveDeNfseNoTexto(texto: string): string | null {
  if (typeof texto !== "string") return null;
  const validas = (texto.match(/\d+/g) ?? []).filter((t) => t.length === 50 && chaveNfseValida(t));
  return validas.length === 1 ? validas[0] : null;
}

export type PartesDaChaveNfse = {
  municipio: string;
  ambGer: string;
  tipoInscricao: string;
  inscricao: string;
  /** O nNFSe com zeros à esquerda. */
  numero: string;
  aamm: string;
  codigo: string;
  dv: string;
};

export function partesDaChaveNfse(chave: string): PartesDaChaveNfse {
  return {
    municipio: chave.slice(0, 7),
    ambGer: chave.slice(7, 8),
    tipoInscricao: chave.slice(8, 9),
    inscricao: chave.slice(9, 23),
    numero: chave.slice(23, 36),
    aamm: chave.slice(36, 40),
    codigo: chave.slice(40, 49),
    dv: chave.slice(49, 50),
  };
}

/**
 * O que o leitor ou a digitação entrega vira a chave colada: sem espaço nem ponto e em maiúscula (o CNPJ
 * alfanumérico pode vir em minúscula). Não confere nada: quem busca confere com `chaveValida`.
 */
export function normalizarChave(entrada: string): string {
  return typeof entrada === "string" ? entrada.replace(/[\s.]/g, "").toUpperCase() : "";
}

/** O trecho da URL que chega à rota pode vir ainda codificado (`%20`): decodifica sem quebrar em `%` solto. */
export function chaveDaUrl(parametro: string): string {
  try {
    return decodeURIComponent(parametro);
  } catch {
    return parametro;
  }
}

/** Grupos de 4 separados por espaço, como a nota impressa mostra. */
export function formatarChave(chave: string): string {
  return chave.replace(/(.{4})(?=.)/g, "$1 ");
}
