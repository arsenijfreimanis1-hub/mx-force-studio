/**
 * Decode uncompressed / RLE TGA to RGBA, then encode a minimal PNG.
 * MX Bikes tracks often ship map.tga that browsers cannot show raw.
 */

import zlib from "node:zlib";

export type RgbaImage = {
  width: number;
  height: number;
  rgba: Buffer;
};

export function decodeTga(buf: Buffer): RgbaImage {
  if (buf.length < 18) throw new Error("TGA too short");
  const idLen = buf[0];
  const colorMapType = buf[1];
  const imageType = buf[2];
  const width = buf.readUInt16LE(12);
  const height = buf.readUInt16LE(14);
  const bpp = buf[16];
  const descriptor = buf[17];
  if (!width || !height) throw new Error("TGA empty");
  if (colorMapType !== 0) throw new Error("TGA color-mapped not supported");
  if (bpp !== 24 && bpp !== 32) throw new Error(`TGA bpp ${bpp} not supported`);

  let offset = 18 + idLen;
  const bytesPer = bpp / 8;
  const pixelCount = width * height;
  const rgba = Buffer.alloc(pixelCount * 4);
  const topOrigin = (descriptor & 0x20) !== 0;

  const writePixel = (i: number, b: number, g: number, r: number, a: number) => {
    const y = Math.floor(i / width);
    const x = i % width;
    const row = topOrigin ? y : height - 1 - y;
    const o = (row * width + x) * 4;
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = a;
  };

  if (imageType === 2) {
    for (let i = 0; i < pixelCount; i++) {
      const b = buf[offset++];
      const g = buf[offset++];
      const r = buf[offset++];
      const a = bytesPer === 4 ? buf[offset++] : 255;
      writePixel(i, b, g, r, a);
    }
  } else if (imageType === 10) {
    let i = 0;
    while (i < pixelCount) {
      const header = buf[offset++];
      const count = (header & 0x7f) + 1;
      if (header & 0x80) {
        const b = buf[offset++];
        const g = buf[offset++];
        const r = buf[offset++];
        const a = bytesPer === 4 ? buf[offset++] : 255;
        for (let k = 0; k < count && i < pixelCount; k++, i++) writePixel(i, b, g, r, a);
      } else {
        for (let k = 0; k < count && i < pixelCount; k++, i++) {
          const b = buf[offset++];
          const g = buf[offset++];
          const r = buf[offset++];
          const a = bytesPer === 4 ? buf[offset++] : 255;
          writePixel(i, b, g, r, a);
        }
      }
    }
  } else {
    throw new Error(`TGA type ${imageType} not supported`);
  }

  return { width, height, rgba };
}

function crc32(buf: Buffer) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
  }
  return ~c >>> 0;
}

function pngChunk(type: string, data: Buffer) {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

export function encodePng(img: RgbaImage): Buffer {
  const { width, height, rgba } = img;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function tgaToPng(buf: Buffer): Buffer {
  return encodePng(decodeTga(buf));
}
