// Leitura mínima de imagens PNG e JPEG: confere a assinatura (não confia só na extensão) e lê as dimensões.

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const isPng = (buf) => buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE);
export const isJpeg = (buf) => buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

/** Tipo real da imagem ('png' | 'jpeg') ou null */
export const imageKind = (buf) => (isPng(buf) ? 'png' : isJpeg(buf) ? 'jpeg' : null);

// Marcadores SOF (início de quadro) do JPEG, onde estão altura e largura; C4, C8 e CC não são SOF
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** { width, height } da imagem, ou null se não der para ler */
export function imageSize(buf) {
  if (isPng(buf)) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (!isJpeg(buf)) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buf[i + 1];
    if (marker === 0xff) {
      i += 1; // preenchimento
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // marcadores sem tamanho
      continue;
    }
    if (SOF.has(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}
