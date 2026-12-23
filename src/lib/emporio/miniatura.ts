/** Miniatura de uma foto enviada por usuário. Não sabe de Blob nem de banco. */

export const LADO_DA_MINIATURA = 320;

/** Foto de celular chega a 50 ou 64 megapixels; acima disto a imagem nem é aberta, para não derrubar a função. */
const MAXIMO_DE_PIXELS = 65_000_000;

/**
 * Só as três fotos que a ficha aceita, pelo conteúdo: o tipo do anexo é o declarado por quem enviou, e o sharp
 * escolhe o leitor pelos bytes (desenharia um SVG que se diz JPEG).
 */
function ehFoto(b: Buffer): boolean {
  const jpeg = b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  const png = b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const webp = b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
  return jpeg || png || webp;
}

/** WebP com o lado maior de 320 px, já em pé. `null` = não deu para reduzir, e quem chama entrega o original. */
export async function reduzirFoto(original: Buffer): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!ehFoto(original)) return null;
  try {
    // Carregado só aqui: a rota do arquivo inteiro não depende da biblioteca nativa.
    const { default: sharp } = await import("sharp");
    // `error`: recusa arquivo cortado ou corrompido, mas tolera os avisos que foto de celular costuma trazer.
    const reduzida = await sharp(original, { limitInputPixels: MAXIMO_DE_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: LADO_DA_MINIATURA, height: LADO_DA_MINIATURA, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
    return new Uint8Array(reduzida);
  } catch (err) {
    // Sem o registro, a biblioteca que não carregasse na Vercel passaria despercebida: a tela segue igual, só mais pesada.
    console.error(`miniatura: falha ao reduzir (${err instanceof Error ? err.message.slice(0, 200) : typeof err})`);
    return null;
  }
}
