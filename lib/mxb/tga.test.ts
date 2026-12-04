import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeTga, encodePng, tgaToPng } from "./tga.ts";

function makeUncompressedTga(w: number, h: number, rgba: number[]) {
  const header = Buffer.alloc(18);
  header[2] = 2; // uncompressed true-color
  header.writeUInt16LE(w, 12);
  header.writeUInt16LE(h, 14);
  header[16] = 32;
  header[17] = 0x20; // top origin
  const pixels = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    pixels[o] = rgba[o + 2]; // B
    pixels[o + 1] = rgba[o + 1]; // G
    pixels[o + 2] = rgba[o]; // R
    pixels[o + 3] = rgba[o + 3]; // A
  }
  return Buffer.concat([header, pixels]);
}

test("TGA round-trip encodes a PNG signature", () => {
  const rgba = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
  const tga = makeUncompressedTga(2, 2, rgba);
  const img = decodeTga(tga);
  assert.equal(img.width, 2);
  assert.equal(img.height, 2);
  assert.equal(img.rgba[0], 255);
  assert.equal(img.rgba[1], 0);
  const png = encodePng(img);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const oneShot = tgaToPng(tga);
  assert.ok(oneShot.length > 40);
});
