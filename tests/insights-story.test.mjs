import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
/* Insights' storm finding and "Beyond the snow" lines, run outside the browser. */
const src = readFileSync(new URL("../assets/insights.js", import.meta.url), "utf8");
const body = src.slice(src.indexOf("(() => {") + 8, src.lastIndexOf("})();"));
function context() {
  const s = { Date, Intl, Number, Math, Map, Set, URL, console, window: {}, regionZone: (x) => (x === "ne" ? "America/New_York" : "America/Denver") };
  vm.createContext(s);
  vm.runInContext(body + "\n;globalThis.__f = { findStorms, stormTrack, patternRegimes, TRACK_PTS };", s);
  return s.__f;
}
const H = 3600e3;
/* Hourly model data starting at the top of the current hour, with one value per model per hour. */
function det(hours, fn) {
  const t0 = Math.floor(Date.now() / H) * H;
  const time = Array.from({ length: hours }, (_, i) => new Date(t0 + i * H).toISOString().slice(0, 16));
  const hourly = { time };
  for (const id of ["gfs_seamless", "ecmwf_ifs025", "gem_seamless", "icon_seamless"])
    for (const v of ["precipitation", "temperature_2m", "wind_speed_10m"]) hourly[`${v}_${id}`] = time.map((_, i) => fn(id, v, i));
  return { hourly };
}
test("storms one model keeps wet in between are merged; a drier gap is kept with its wettest model", () => {
  const { findStorms } = context();
  // Two wet spells (hours 24–36 and 60–72); between them GFS alone keeps snowing lightly.
  const wetGap = det(120, (id, v, i) => (v !== "precipitation" ? 20 : (i >= 24 && i < 36) || (i >= 60 && i < 72) ? 0.05 : i >= 36 && i < 60 && id === "gfs_seamless" ? 0.012 : 0));
  const one = findStorms(wetGap);
  assert.equal(one.length, 1);
  assert.equal(one[0].merged.name, "GFS");
  const dryGap = det(120, (id, v, i) => (v !== "precipitation" ? 20 : (i >= 24 && i < 36) || (i >= 60 && i < 72) ? 0.05 : i >= 36 && i < 60 && id === "gfs_seamless" ? 0.002 : 0));
  const two = findStorms(dryGap);
  assert.equal(two.length, 2);
  assert.equal(two[1].gap.name, "GFS");
  assert.ok(two[1].gap.inches > 0.03 && two[1].gap.inches < 0.06);
});
/* Regional data shaped like Open-Meteo's multi-point response: fn(pointIndex, modelId, variable, hour). */
function regional(fn, n = 10) {
  const t0 = Math.floor(Date.now() / H) * H;
  const time = Array.from({ length: 240 }, (_, i) => new Date(t0 + i * H).toISOString().slice(0, 16));
  const ids = ["gfs_seamless", "ecmwf_ifs025", "gem_seamless", "icon_seamless", "ncep_hrrr_conus"];
  const pt = (k) => {
    const hourly = { time };
    for (const id of ids)
      for (const v of ["precipitation", "geopotential_height_500hPa", "wind_direction_500hPa", "wind_speed_500hPa"])
        hourly[`${v}_${id}`] = time.map((_, i) => (id === "ncep_hrrr_conus" && i > 48 ? null : fn(k, id, v, i)));
    return { hourly };
  };
  return { key: "utah", track: Array.from({ length: n }, (_, k) => pt(k)), pattern: [0, 1, 2].map((k) => pt(100 + k)) };
}
test("storm track: heaviest point per model, core position, trough depth and HRRR coverage", () => {
  const { stormTrack } = context();
  const t0 = Math.floor(Date.now() / H) * H;
  // ECMWF snows hardest on the Tetons (index 1), GFS on the Cottonwoods (index 4); GFS digs 80 m deeper.
  const reg = regional((k, id, v, i) => {
    if (v === "precipitation") return i >= 30 && i < 54 ? (id === "ecmwf_ifs025" ? (k === 1 ? 0.03 : 0.005) : id === "gfs_seamless" ? (k === 4 ? 0.03 : 0.01) : 0.01) : 0;
    if (v === "geopotential_height_500hPa") return id === "gfs_seamless" ? 5400 : 5480;
    return v === "wind_direction_500hPa" ? 300 : 50;
  });
  const tr = stormTrack(reg, { lat: 40.65, lon: -111.5 }, t0 + 30 * H, t0 + 54 * H);
  const m = Object.fromEntries(tr.models.map((x) => [x.name, x]));
  assert.equal(m.ECMWF.top, "the Tetons");
  assert.equal(m.GFS.top, "the Cottonwoods");
  assert.ok(m.ECMWF.cLat > m.GFS.cLat);
  assert.equal(m.ECMWF.zMin - m.GFS.zMin, 80);
  // Each model's amount here comes from the nearest transect point (the Park City side).
  assert.ok(Math.abs(m.GFS.liq - 0.24) < 1e-9 && Math.abs(m.ECMWF.liq - 0.12) < 1e-9);
  assert.ok(tr.hrrr && tr.hrrr.cover > 0.7 && tr.hrrr.cover < 0.9);
  assert.equal(tr.regions.length, 10);
});
test("pattern regimes: ridge offshore with northwest flow, then a trough, then a ridge overhead", () => {
  const { patternRegimes } = context();
  const reg = regional((k, id, v, i) => {
    const day = Math.floor(i / 24);
    if (v === "geopotential_height_500hPa") {
      const [W, C, E] = day < 4 ? [5700, 5600, 5520] : day < 6 ? [5550, 5420, 5560] : [5600, 5720, 5600];
      return k === 100 ? W : k === 101 ? C : E;
    }
    if (v === "wind_direction_500hPa") return 315;
    return v === "wind_speed_500hPa" ? 50 : 0;
  });
  const p = patternRegimes(reg, "utah");
  const seq = p.regimes.map((r) => r.cls);
  // A local day straddling a change can read as weak west flow in between.
  assert.deepEqual([...new Set(seq.filter((x) => x !== "zonal"))], ["nw", "trough", "ridge"]);
  assert.ok(p.ridgeDays >= 3);
});
test("storms under 12 hours apart are joined into one", () => {
  const s = { Date, Intl, Number, Math, Map, Set, URL, console, window: {}, regionZone: () => "America/Denver" };
  vm.createContext(s);
  vm.runInContext(body + "\n;globalThis.__j = joinClose;", s);
  const t = Date.parse("2026-12-11T18:00:00Z");
  const j = s.__j([
    { start: t, end: t + 10 * H, total: 0.2 },
    { start: t + 18 * H, end: t + 30 * H, total: 0.15 },
    { start: t + 60 * H, end: t + 70 * H, total: 0.1 },
  ]);
  assert.equal(j.length, 2);
  assert.equal(j[0].end, t + 30 * H);
  assert.ok(Math.abs(j[0].total - 0.35) < 1e-9);
});

test("southwest flow with a trough to the west isn't called high pressure overhead", () => {
  const { patternRegimes } = context();
  const reg = regional((k, id, v) => (v === "geopotential_height_500hPa" ? (k === 100 ? 5500 : k === 101 ? 5680 : 5700) : v === "wind_direction_500hPa" ? 225 : v === "wind_speed_500hPa" ? 60 : 0));
  assert.deepEqual([...patternRegimes(reg, "utah").regimes.map((r) => r.cls)], ["sw"]);
});

test("day rows: snow and level by local day, storms tagged, sources on one scale", () => {
  const s = { Date, Intl, Number, Math, Map, Set, URL, console, window: {}, regionZone: () => "America/Denver", escapeHTML: (x) => String(x) };
  vm.createContext(s);
  vm.runInContext(body + "\n;globalThis.__d = { dayRows, sourceRows };", s);
  const now = Date.parse("2026-12-29T16:00:00Z"), day = 24 * H;
  const o = {
    ski: true, base: 6530, summit: 9570, elev: 9570, tz: "America/Denver", built: "2026-12-29T13:00:00Z",
    segments: [{ date: "2026-12-29", mid: 0, temp: 28 }, { date: "2026-12-30", mid: 2, temp: 25 }, { date: "2026-12-30", mid: 3, temp: 20 }],
    blocks: [{ a: 24, b: 30, liq: 0.1, med: 5900 }, { a: 30, b: 36, liq: 0.2, med: 7000 }, { a: 36, b: 40, liq: 0, med: 8500 }],
  };
  const { list } = s.__d.dayRows(o, null, [{ start: now + day, end: now + day + 10 * H }], "utah", now);
  assert.equal(list.length, 2);
  assert.equal(list[1].snow, 5);
  assert.equal(list[1].level, 7000); // the dry block's 8,500 ft doesn't count
  assert.equal(list[1].high, 25);
  assert.deepEqual([...list[0].storms, ...list[1].storms], [1]);
  const src = s.__d.sourceRows({ snowy: true, models: [{ name: "GFS", snow: 21 }] }, { official: { nws: { snow: 16 }, nbm: { snow: 33, cover: 1 } } });
  assert.deepEqual([...src.map((r) => `${r.name} ${r.v}`)], ["NWS forecast 16", "National Blend 33", "GFS 21"]);
});
