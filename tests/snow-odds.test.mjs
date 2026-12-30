import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { rangeReader, openTiff, windowFor, cellOf, pack, endHours, lonOf, latOf } from "../scripts/update-snow-odds.mjs";

/* A small float32 GeoTIFF, one row per strip, deflate, with or without the floating-point predictor (like NOAA's). */
function tiff(w, h, val, pred) {
  const strips = [];
  for (let y = 0; y < h; y++) {
    const be = Buffer.alloc(w * 4), le = Buffer.alloc(w * 4);
    for (let x = 0; x < w; x++) be.writeFloatBE(val(x, y), x * 4), le.writeFloatLE(val(x, y), x * 4);
    let raw = le;
    if (pred === 3) {
      raw = Buffer.alloc(w * 4);
      for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) raw[k * w + x] = be[x * 4 + k];
      for (let i = raw.length - 1; i > 0; i--) raw[i] = (raw[i] - raw[i - 1]) & 255;
    }
    strips.push(deflateSync(raw));
  }
  const dbl = (a) => { const b = Buffer.alloc(a.length * 8); a.forEach((v, i) => b.writeDoubleLE(v, i * 8)); return b; };
  const lng = (a) => { const b = Buffer.alloc(a.length * 4); a.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
  const nEntries = 13, ifdLen = 2 + nEntries * 12 + 4;
  let at = 8 + ifdLen;
  const extra = [];
  const put = (b) => { const o = at; extra.push(b); at += b.length; return o; };
  const so = 8 + ifdLen; at += h * 4; const lens = put(lng(strips.map((s) => s.length)));
  const scale = put(dbl([1000, 1000, 0])), tie = put(dbl([0, 0, 0, -12600000, 5100000, 0])), nd = put(Buffer.from("-9999\0"));
  let o = at; const offs = strips.map((s) => { const p = o; o += s.length; return p; });
  const E = [[256, 4, 1, w], [257, 4, 1, h], [258, 3, 1, 32], [259, 3, 1, 8], [273, 4, h, so], [277, 3, 1, 1], [278, 4, 1, 1], [279, 4, h, lens], [317, 3, 1, pred], [339, 3, 1, 3], [33550, 12, 3, scale], [33922, 12, 6, tie], [42113, 2, 6, nd]];
  const ifd = Buffer.alloc(ifdLen); ifd.writeUInt16LE(nEntries, 0);
  E.forEach(([t, ty, n, v], i) => { const p = 2 + i * 12; ifd.writeUInt16LE(t, p); ifd.writeUInt16LE(ty, p + 2); ifd.writeUInt32LE(n, p + 4); ty === 3 ? ifd.writeUInt16LE(v, p + 8) : ifd.writeUInt32LE(v, p + 8); });
  const head = Buffer.alloc(8); head.write("II"); head.writeUInt16LE(42, 2); head.writeUInt32LE(8, 4);
  return Buffer.concat([head, ifd, lng(offs), ...extra, ...strips]);
}
for (const pred of [1, 3])
  test(`reads a window of a GeoTIFF (predictor ${pred})`, async () => {
    const file = tiff(300, 280, (x, y) => (x === 5 && y === 7 ? -9999 : x + y / 1000), pred);
    const t = await openTiff(async (a, b) => file.subarray(a, b + 1));
    const v = await t.window(4, 6, 8, 9);
    assert.equal(v.length, 12);
    assert.ok(Number.isNaN(v[5]));
    assert.ok(Math.abs(v[11] - 7.008) < 1e-4);
    const [c, r] = cellOf(t, latOf(5100000 - 10500), lonOf(-12600000 + 20500));
    assert.deepEqual([c, r], [20, 10]);
  });
test("map windows hold whole cells", () => {
  const w = windowFor({ x0: -13891219.96, y0: 6341223.36, dx: 1000, dy: 1000 }, { bbox: [-73.7, 41.7, -69.9, 45.3], step: 2 });
  assert.equal((w.c1 - w.c0) % 2, 0);
  assert.equal((w.r1 - w.r0) % 2, 0);
});
test("packed amounts survive the round trip", () => {
  const b = Buffer.from(pack(Float32Array.from([0, 1, 12, 40, NaN, 200]), 3, 2, 1), "base64");
  assert.equal(b[0], 0);
  assert.ok(Math.abs((b[2] / 28) ** 2 - 12) < 0.2);
  assert.ok(Math.abs((b[3] / 28) ** 2 - 40) < 0.3);
  assert.equal(b[4], 255);
  assert.equal(b[5], 254);
});
test("the first 72-hour period ends at 12z or 00z", () => {
  assert.deepEqual(endHours("2026123015"), [69, 81]);
  assert.deepEqual(endHours("2026123000"), [60, 72, 84]);
});
test("a failed partial read falls back to the whole file, once", async () => {
  const file = Buffer.from("0123456789");
  const asked = [];
  const read = rangeReader("x", async (_, o = {}) => {
    asked.push(o.range || "whole");
    if (o.range) throw Error("cut off");
    return { ok: true, status: 200, body: file };
  });
  assert.equal((await read(2, 4)).toString(), "234");
  assert.equal((await read(5, 6)).toString(), "56");
  assert.deepEqual(asked, ["2-4", "whole"]);
});
