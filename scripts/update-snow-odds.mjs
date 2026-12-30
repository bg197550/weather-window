/* NWS snow odds: reads the grids behind NOAA's Probabilistic Precipitation Portal (www.wpc.ncep.noaa.gov/Prob_Precip/).
   Usage: node scripts/update-snow-odds.mjs <outDir> [previous snow-odds.json]
   Writes <outDir>/snow-odds.json (odds and amounts at every dashboard ski area) and
   <outDir>/snow-odds/<region>-<hours>.json (low, expected and high snowfall for the map).
   The portal has no documented API, so this is all or nothing: if a file is missing or renamed the job fails and the last
   good data stays published. Each grid covers the whole country (about 3–17 MB); only the rows crossing a region are read. */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const SnowCore = createRequire(import.meta.url)("../assets/snowcore.js");

const UA = "WeatherWindow/1.0 (github.com/bg197550/weather-window)";
const BASE = "https://www.wpc.ncep.noaa.gov/Prob_Precip/";
const R = 6378137;
/* bbox: west, south, east, north. step: grid cells averaged per map cell. */
export const REGIONS = {
  utah: { bbox: [-112.35, 40.2, -110.9, 41.5], step: 1 },
  ne: { bbox: [-73.7, 41.7, -69.9, 45.3], step: 2 },
};
const UTAH = ["park-city-mountain", "deer-valley", "canyons-resort", "alta", "snowbird", "solitude", "brighton", "snowbasin"];
const NE = ["stratton-mountain", "killington", "stowe", "gunstock", "bromley", "jay-peak", "loon", "sunday-river", "sugarloaf", "wachusett", "ski-sundown", "mohawk-mountain"];
export const HOURS = [24, 48, 72];
const AMOUNTS = { low: "ip0p10", expected: "ipndfd", high: "ip0p90" };
const ODDS = { 4: "ige4p00", 8: "ige8p00", 12: "ige12p0", 18: "ige18p0" };
let bytes = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* Downloads go through curl (HTTP/2): Node's fetch is cut off partway through partial reads from this server. */
const run = promisify(execFile);
async function request(url, { head = false, range = null, tries = 5 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const args = ["-sS", "--http2", "--connect-timeout", "20", "--max-time", "120", "-A", UA, "-w", "%{stderr}%{http_code}"];
      if (head) args.push("-I");
      if (range) args.push("-r", range);
      const { stdout, stderr } = await run("curl", [...args, url], { encoding: "buffer", maxBuffer: 64e6 });
      const status = +stderr.toString().slice(-3);
      if (status === 404 || (status >= 200 && status < 300)) return { ok: status !== 404, status, body: stdout };
      throw Error(`HTTP ${status}`);
    } catch (e) {
      if (attempt >= tries) throw Error(`${url}: ${String(e.stderr || e.message).trim()}`);
      await sleep(3000 * attempt);
    }
  }
}
/* Bytes from..to of a file. If partial reads fail or the server ignores them, the whole file is read once instead. */
export function rangeReader(url, ask = request) {
  let whole = null;
  return async (from, to) => {
    if (!whole) {
      let r = null;
      try {
        r = await ask(url, { range: `${from}-${to}`, tries: 2 });
      } catch (e) {
        console.log(`Partial read failed, reading the whole file (${e.message})`);
        r = await ask(url);
      }
      if (!r.ok) throw Error(`${url}: HTTP ${r.status}`);
      bytes += r.body.length;
      if (r.status === 206) return r.body;
      whole = r.body;
    }
    return whole.subarray(from, to + 1);
  };
}

const x3857 = (lon) => (lon * Math.PI * R) / 180;
const y3857 = (lat) => Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * R;
export const lonOf = (x) => (x / R) * (180 / Math.PI);
export const latOf = (y) => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI);

/* A small GeoTIFF reader for these files: one band, 32-bit float, in strips, deflate or uncompressed. */
export async function openTiff(read) {
  const head = await read(0, 65535);
  const le = head.toString("latin1", 0, 2) === "II";
  const u16 = (b, o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (b, o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  if (u16(head, 2) !== 42) throw Error("Not a classic TIFF");
  const at = async (o, n) => (o + n <= head.length ? head.subarray(o, o + n) : read(o, o + n - 1));
  const ifd = u32(head, 4);
  const count = u16(await at(ifd, 2), 0);
  const dir = await at(ifd + 2, count * 12);
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };
  const tags = {};
  for (let i = 0; i < count; i++) {
    const p = i * 12,
      type = u16(dir, p + 2),
      n = u32(dir, p + 4);
    if (SIZE[type]) tags[u16(dir, p)] = { type, n, inline: dir.subarray(p + 8, p + 12), off: u32(dir, p + 8) };
  }
  const get = async (id) => {
    const t = tags[id];
    if (!t) return null;
    const len = SIZE[t.type] * t.n;
    const b = len <= 4 ? t.inline : await at(t.off, len);
    if (t.type === 2) return b.toString("latin1", 0, t.n).replace(/\0+$/, "");
    const one = { 1: (o) => b[o], 3: (o) => u16(b, o), 4: (o) => u32(b, o), 12: (o) => (le ? b.readDoubleLE(o) : b.readDoubleBE(o)) }[t.type];
    return Array.from({ length: t.n }, (_, i) => one(i * SIZE[t.type]));
  };
  const first = async (id, d) => (await get(id))?.[0] ?? d;
  const width = await first(256),
    height = await first(257),
    bits = await first(258),
    comp = await first(259, 1),
    spp = await first(277, 1),
    rps = Math.min(await first(278, height), height),
    pred = await first(317, 1),
    fmt = await first(339, 1);
  if (bits !== 32 || fmt !== 3 || spp !== 1 || ![1, 8, 32946].includes(comp) || ![1, 3].includes(pred) || !tags[273])
    throw Error(`Unexpected grid format (bits ${bits}, format ${fmt}, bands ${spp}, compression ${comp}, predictor ${pred})`);
  const [offs, lens, scale, tie] = [await get(273), await get(279), await get(33550), await get(33922)];
  if (!scale || !tie) throw Error("Grid has no map position");
  const nodata = parseFloat(await get(42113));
  const x0 = tie[3] - tie[0] * scale[0],
    y0 = tie[4] + tie[1] * scale[1];
  // The portal's grids are in Web Mercator metres; anything else would put the snow in the wrong place.
  if (scale[0] < 100 || scale[0] > 20000 || Math.abs(x0) < 1e6) throw Error("Grid is not in Web Mercator");

  function decode(buf, rows) {
    const raw = comp === 1 ? buf : inflateSync(buf);
    const vals = new Float32Array(width * rows);
    const row = Buffer.alloc(width * 4);
    for (let r = 0; r < rows; r++) {
      const src = raw.subarray(r * width * 4, (r + 1) * width * 4);
      if (src.length < width * 4) throw Error("Short strip");
      if (pred === 3) {
        // Floating-point predictor: byte differences, then byte planes with the most significant first.
        const acc = Buffer.from(src);
        for (let i = 1; i < acc.length; i++) acc[i] = (acc[i] + acc[i - 1]) & 255;
        for (let i = 0; i < width; i++) for (let k = 0; k < 4; k++) row[i * 4 + k] = acc[k * width + i];
        for (let i = 0; i < width; i++) vals[r * width + i] = row.readFloatBE(i * 4);
      } else for (let i = 0; i < width; i++) vals[r * width + i] = le ? src.readFloatLE(i * 4) : src.readFloatBE(i * 4);
    }
    return vals;
  }
  /* Values for columns c0..c1-1 and rows r0..r1-1; no data becomes NaN. */
  async function window(c0, r0, c1, r1) {
    if (c0 < 0 || r0 < 0 || c1 > width || r1 > height) throw Error("Region is outside the grid");
    const s0 = Math.floor(r0 / rps),
      s1 = Math.floor((r1 - 1) / rps);
    let from = Infinity,
      to = 0;
    for (let s = s0; s <= s1; s++) {
      from = Math.min(from, offs[s]);
      to = Math.max(to, offs[s] + lens[s]);
    }
    const block = await read(from, to - 1);
    const out = new Float32Array((c1 - c0) * (r1 - r0));
    for (let s = s0; s <= s1; s++) {
      const rows = Math.min(rps, height - s * rps);
      const v = decode(block.subarray(offs[s] - from, offs[s] - from + lens[s]), rows);
      for (let r = 0; r < rows; r++) {
        const y = s * rps + r;
        if (y < r0 || y >= r1) continue;
        for (let c = c0; c < c1; c++) {
          const a = v[r * width + c];
          out[(y - r0) * (c1 - c0) + c - c0] = a === nodata || !(a >= 0 && a < 1000) ? NaN : a;
        }
      }
    }
    return out;
  }
  return { width, height, x0, y0, dx: scale[0], dy: scale[1], window };
}

/* The grid window covering a region, with whole map cells. */
export function windowFor(t, { bbox: [w, s, e, n], step }) {
  const c0 = Math.floor((x3857(w) - t.x0) / t.dx),
    r0 = Math.floor((t.y0 - y3857(n)) / t.dy);
  const cols = Math.ceil((x3857(e) - t.x0) / t.dx - c0),
    rows = Math.ceil((t.y0 - y3857(s)) / t.dy - r0);
  return { c0, r0, c1: c0 + Math.ceil(cols / step) * step, r1: r0 + Math.ceil(rows / step) * step };
}
export function cellOf(t, lat, lon) {
  return [Math.floor((x3857(lon) - t.x0) / t.dx), Math.floor((t.y0 - y3857(lat)) / t.dy)];
}
/* One byte per map cell: round(28·√inches), so small amounts keep fine steps and 80″ still fits. 255 = no data. */
export function pack(vals, cols, rows, step) {
  const w = cols / step,
    h = rows / step,
    out = Buffer.alloc(w * h);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      let sum = 0,
        n = 0;
      for (let i = 0; i < step; i++)
        for (let j = 0; j < step; j++) {
          const v = vals[(r * step + i) * cols + c * step + j];
          if (Number.isFinite(v)) (sum += v), n++;
        }
      out[r * w + c] = n ? Math.min(254, Math.round(28 * Math.sqrt(sum / n))) : 255;
    }
  return out.toString("base64");
}

const cycleTime = (c) => Date.UTC(+c.slice(0, 4), +c.slice(4, 6) - 1, +c.slice(6, 8), +c.slice(8, 10));
/* Forecast hours that could end the first 72-hour period: 12z or 00z, 60 to 84 hours out, soonest first. */
export function endHours(cycle) {
  const h = +cycle.slice(8, 10);
  return Array.from({ length: 25 }, (_, i) => 60 + i).filter((f) => (h + f) % 12 === 0);
}
const fileFor = (cycle, hours, product, f) => `${BASE}hourly-data/co/${cycle}/geotiff/ppp_ndfd_co_pw${hours}${product}_${cycle}f${String(f).padStart(3, "0")}.geotiff`;

async function main() {
  const out = process.argv[2] || "out",
    prevPath = process.argv[3];
  let prev = null;
  try {
    if (prevPath && existsSync(prevPath)) prev = JSON.parse(readFileSync(prevPath, "utf8"));
  } catch {}
  const r = await request(`${BASE}current_cycle_co.js?t=${Date.now()}`);
  const cycle = r.ok ? r.body.toString().match(/\b20\d{8}\b/)?.[0] : null;
  if (!cycle) throw Error("NOAA's current run time was not found");
  if (prev?.cycle === cycle && prev.v === 1 && !process.env.FORCE) return console.log(`Already have NOAA run ${cycle}`);
  let end = null;
  for (const f of endHours(cycle))
    if ((await request(fileFor(cycle, 72, AMOUNTS.expected, f), { head: true })).ok) {
      end = f;
      break;
    }
  if (!end) throw Error(`No 72-hour snowfall grid for run ${cycle}`);
  const start = cycleTime(cycle) + (end - 72) * 3600000;
  const iso = (ms) => new Date(ms).toISOString();

  const doc = { v: 1, updated: iso(Date.now()), cycle, issued: iso(cycleTime(cycle)), start: iso(start), ends: {}, thresholds: Object.keys(ODDS).map(Number), places: {} };
  const maps = {};
  const mountains = Object.entries({ utah: UTAH, ne: NE }).flatMap(([region, ids]) => ids.map((id) => ({ id, region, ...SnowCore.placeFor({ name: id, slug: id }, region) })));
  for (const m of mountains) doc.places[m.id] = { region: m.region, lat: m.lat, lon: m.lon, summit: m.summit, at: {} };
  for (const hours of HOURS) {
    const f = end - (72 - hours);
    doc.ends[hours] = iso(cycleTime(cycle) + f * 3600000);
    for (const [key, product, odds] of [...Object.entries(AMOUNTS).map((x) => [...x, false]), ...Object.entries(ODDS).map((x) => [...x, true])]) {
      const t = await openTiff(rangeReader(fileFor(cycle, hours, product, f)));
      for (const [region, spec] of Object.entries(REGIONS)) {
        const w = windowFor(t, spec),
          cols = w.c1 - w.c0,
          rows = w.r1 - w.r0;
        const vals = await t.window(w.c0, w.r0, w.c1, w.r1);
        for (const m of mountains.filter((x) => x.region === region)) {
          const [c, y] = cellOf(t, m.lat, m.lon);
          const v = vals[(y - w.r0) * cols + c - w.c0];
          if (!Number.isFinite(v)) throw Error(`${m.id}: no value in ${product} ${hours} h`);
          if (odds && v > 1.001) throw Error(`${product}: odds above 100% (${v})`);
          const a = (doc.places[m.id].at[hours] ??= { odds: {} });
          if (odds) a.odds[key] = Math.round(v * 100);
          else a[key] = Math.round(v * 10) / 10;
        }
        if (odds) continue;
        const map = (maps[`${region}-${hours}`] ??= {
          v: 1, cycle, region, hours, start: doc.start, end: doc.ends[hours], width: cols / spec.step, height: rows / spec.step,
          bounds: [latOf(t.y0 - w.r1 * t.dy), lonOf(t.x0 + w.c0 * t.dx), latOf(t.y0 - w.r0 * t.dy), lonOf(t.x0 + w.c1 * t.dx)],
        });
        map[key] = pack(vals, cols, rows, spec.step);
      }
    }
  }
  // Odds can only fall as the amount rises; if they don't, the files no longer mean what this script thinks.
  for (const [id, p] of Object.entries(doc.places))
    for (const [h, a] of Object.entries(p.at)) if (a.odds[4] + 2 < a.odds[8] || a.odds[8] + 2 < a.odds[12] || a.odds[12] + 2 < a.odds[18] || a.low > a.high + 0.2) throw Error(`${id} ${h} h: odds or amounts out of order`);
  mkdirSync(`${out}/snow-odds`, { recursive: true });
  writeFileSync(`${out}/snow-odds.json`, JSON.stringify(doc));
  for (const [k, m] of Object.entries(maps)) writeFileSync(`${out}/snow-odds/${k}.json`, JSON.stringify(m));
  console.log(`NOAA run ${cycle}: ${doc.start} to ${doc.ends[72]}, ${(bytes / 1e6).toFixed(1)} MB read`);
  for (const id of ["deer-valley", "alta", "killington", "stowe"]) console.log(id, JSON.stringify(doc.places[id].at[72]));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
