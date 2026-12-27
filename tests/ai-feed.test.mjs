import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/* The AI feed (scripts/build-ai-feed.mjs) from a small page capture: readable files, every model, carry-over. */
const script = new URL("../scripts/build-ai-feed.mjs", import.meta.url).pathname;
const built = "2026-12-27T12:00:00.000Z";
const NOW = "2026-12-27T13:00:00.000Z";
function outlook() {
  const n = 41,
    h = Array.from({ length: n }, (_, k) => k * 3),
    times = h.map((x) => new Date(Date.parse(built) - 7 * 3600000 + x * 3600000).toISOString().slice(0, 16));
  const ramp = (rate) => h.map((x) => (x < 24 ? 0 : (x - 24) * rate));
  const det = (label, rate) => ({ label, cum: ramp(rate), water: ramp(rate / 12) });
  return {
    v: 3, name: "Snyderville", slug: "snyderville", section: "utah", ski: false, elev: 6450, tz: "America/Denver", built, times, h,
    mid: ramp(0.2), water: ramp(0.2 / 12),
    members: [...Array.from({ length: 5 }, (_, k) => ({ fam: "GEFS", cum: ramp(0.1 + k * 0.05) })), ...Array.from({ length: 5 }, (_, k) => ({ fam: "ECMWF ENS", cum: ramp(0.15 + k * 0.05) }))],
    dets: [det("ECMWF", 0.25), det("GFS", 0.1), det("ICON", 0.2), det("GEM", 0.3), det("HRRR", 0.2), det("NBM", 0.15)],
    blocks: [{ a: 24, b: 30, chance: 0.9, med: 5200, type: "snow" }],
    segments: [{ date: "2026-12-28", half: "day", mid: 2, lo: 1, hi: 4, src: "nws" }],
    totals: { 5: { mid: 16, lo: 10, hi: 26 }, 10: { mid: 20, lo: 12, hi: 30 } },
    nws: { endIndex: 120, cell: "SLC/100,150", updated: built, nwsIn: 16, ensIn: 12, scale: 1.3 },
  };
}
function capture(dir, withForecast = true) {
  for (const d of ["places", "discussions", "pages"]) mkdirSync(join(dir, d), { recursive: true });
  const point = { label: "Town", lat: 40.6957, lon: -111.5442, where: "Town", office: "SLC", grid: "SLC/100,150", gridElevFt: 6500, issued: built, periods: withForecast ? [{ name: "Today", start: built, day: true, temp: 31, unit: "F", short: "Snow Likely", pop: 70, text: "Snow likely, mainly after noon. New snow accumulation of 2 to 4 inches." }] : [], hourly: [{ start: built, temp: 30, pop: 60, short: "Snow" }] };
  writeFileSync(join(dir, "places", "snyderville.json"), JSON.stringify({ name: "Snyderville", slug: "snyderville", section: "utah", mountain: false, points: [[40.6957, -111.5442, "Town"]], capturedAt: NOW, pages: withForecast ? { forecast: "NWS forecast Today Snow likely", insights: "Forecast story · Snyderville" } : { forecast: "", insights: "" }, status: {}, data: { points: [point], alerts: [{ event: "Winter Weather Advisory", headline: "Winter Weather Advisory until Monday" }], daily: [], outlook: outlook(), insights: { storms: [{ start: built, end: NOW, models: [{ name: "GFS", liquid: 0.3, snow: 3 }], ensembles: [{ name: "GEFS", liquid: 0.25, snow: 2.5 }], nbm: { liquid: 0.2, snow: 2 }, hrrr: null, nws: { snow: 3, liquid: 0.3 } }] } } }));
  writeFileSync(join(dir, "discussions", "SLC.json"), JSON.stringify(withForecast ? { office: "SLC", issued: built, text: "AREA FORECAST DISCUSSION\n.KEY MESSAGES..." } : { office: "SLC", error: "500" }));
  writeFileSync(join(dir, "pages", "long-range.txt"), "Long range outlook text for the next two weeks, from NOAA CPC.\n");
}
const run = (data, cap) => execFileSync("node", [script, data, ...(cap ? [cap] : [])], { env: { ...process.env, FEED_NOW: NOW } }).toString();

test("a captured town gets readable and structured files with every model and its discussion", () => {
  const data = mkdtempSync(join(tmpdir(), "feed-")),
    cap = mkdtempSync(join(tmpdir(), "cap-"));
  capture(cap);
  run(data, cap);
  const md = readFileSync(join(data, "ai/locations/snyderville.md"), "utf8");
  assert.match(md, /Winter Weather Advisory/);
  assert.match(md, /Today: Snow likely, mainly after noon\. New snow accumulation of 2 to 4 inches\. \(precip 70%\)/);
  for (const m of ["ECMWF", "GFS", "ICON", "GEM", "HRRR", "NBM"]) assert.match(md, new RegExp(`- ${m}: [\\d.]+ in snow`));
  assert.match(md, /GEFS ensemble \(5 runs\)/);
  assert.match(md, /ECMWF ENS ensemble \(5 runs\)/);
  assert.match(md, /Storms \(from Insights\)/);
  assert.match(md, /NBM 0\.2 in water/);
  assert.match(md, /ai\/discussions\/SLC\.txt/);
  assert.match(readFileSync(join(data, "ai/discussions/SLC.txt"), "utf8"), /^NWS Area Forecast Discussion · SLC · issued/);
  const L = JSON.parse(readFileSync(join(data, "ai/locations/snyderville.json"), "utf8"));
  assert.equal(L.location.type, "town");
  assert.deepEqual(L.carriedOver, {});
  const five = L.models.windows.find((w) => w.label === "next 5 days");
  assert.ok(five.models.find((m) => m.name === "GEM").snow > five.models.find((m) => m.name === "GFS").snow);
  assert.ok(five.models.every((m) => m.snowTiming?.from));
  const idx = JSON.parse(readFileSync(join(data, "ai/index.json"), "utf8"));
  assert.equal(idx.capturedAt, NOW);
  assert.equal(idx.locations[0].id, "snyderville");
  assert.match(readFileSync(join(data, "ai/summary.md"), "utf8"), /## Snyderville — Winter Weather Advisory/);
  assert.ok(existsSync(join(data, "ai/pages/long-range.txt")));
});

test("a run that couldn't read the NWS keeps the last good copy, labeled; a run without a capture changes nothing it can't see", () => {
  const data = mkdtempSync(join(tmpdir(), "feed-"));
  const a = mkdtempSync(join(tmpdir(), "cap-")),
    b = mkdtempSync(join(tmpdir(), "cap-"));
  capture(a);
  run(data, a);
  capture(b, false);
  run(data, b);
  let L = JSON.parse(readFileSync(join(data, "ai/locations/snyderville.json"), "utf8"));
  assert.equal(L.nws.points[0].periods[0].name, "Today");
  assert.equal(L.carriedOver.nws, NOW);
  assert.match(readFileSync(join(data, "ai/locations/snyderville.md"), "utf8"), /Note: nws could not be read this run/);
  assert.match(readFileSync(join(data, "ai/discussions/SLC.txt"), "utf8"), /carried over/);
  run(data, null);
  L = JSON.parse(readFileSync(join(data, "ai/locations/snyderville.json"), "utf8"));
  assert.equal(L.nws.points[0].periods[0].name, "Today");
  assert.equal(L.capturedAt, NOW);
  assert.ok(L.models === null || L.models.windows); // a town's models come only from a capture
});
