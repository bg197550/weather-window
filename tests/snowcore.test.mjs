import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const SnowCore = require("../assets/snowcore.js");

test("summit is the basis for ski areas; towns use ground level", () => {
  const alta = SnowCore.placeFor({ name: "Alta" }, "utah");
  assert.equal(alta.elev, 10550);
  assert.equal(alta.ski, true);
  const big = SnowCore.placeFor({ name: "Big Sky Resort", p: [[45.27, -111.42]], ski: { base: 6816, summit: 11162 } }, "utah");
  assert.equal(big.elev, 11162);
  const town = SnowCore.placeFor({ name: "Boston", p: [[42.36, -71.06, "City"]] }, "ne");
  assert.equal(town.town, true);
  assert.equal(town.elev, undefined);
});
test("snow counts only below the snow level, half within the mix band", () => {
  assert.equal(SnowCore.snowShare(9000, 10550), 1);
  assert.equal(SnowCore.snowShare(11000, 10550), 0);
  assert.equal(SnowCore.snowShare(10550, 10550), 0.5);
  assert.equal(SnowCore.snowShare(null, 10550, 30), 1);
  assert.equal(Math.round(SnowCore.snowRatio(32)), 8);
});
function inputs() {
  const time = Array.from({ length: 72 }, (_, i) => new Date(Date.UTC(2026, 10, 12, 0) + i * 3600000).toISOString().slice(0, 16));
  const hourly = { time };
  for (let m = 0; m < 10; m++) {
    const sfx = (m ? `_member${String(m).padStart(2, "0")}` : "") + "_ecmwf_ifs025_ensemble";
    hourly["precipitation" + sfx] = time.map((_, i) => (i > 30 && i < 40 ? 0.02 * (1 + m / 10) : 0));
    hourly["temperature_2m" + sfx] = time.map(() => 20);
    hourly["cloud_cover" + sfx] = time.map(() => 80);
    hourly["temperature_700hPa" + sfx] = time.map(() => 14);
    hourly["geopotential_height_700hPa" + sfx] = time.map(() => 10000);
  }
  return { ens: { timezone: "America/Denver", utc_offset_seconds: -25200, hourly_units: { "geopotential_height_700hPa_ecmwf_ifs025_ensemble": "ft" }, hourly }, g05: null, det: null };
}
test("NWS sets the middle while it lasts; runs are scaled to it", () => {
  const pl = SnowCore.placeFor({ name: "Alta" }, "utah");
  const inp = inputs();
  const start = Date.UTC(2026, 10, 12, 7); // midnight in Denver
  inp.nws = { elevM: 3100, snow: [{ validTime: new Date(start + 30 * 3600000).toISOString().replace(".000Z", "+00:00") + "/PT12H", value: 254 }, { validTime: new Date(start + 42 * 3600000).toISOString().replace(".000Z", "+00:00") + "/PT12H", value: 0 }] };
  const o = SnowCore.build(pl, inp, start + 3600000 * 2);
  assert.ok(o.nws && o.nws.endIndex > 30);
  assert.ok(Math.abs(o.mid[o.nws.endIndex] - 10) < 0.01, "NWS total is the middle");
  const w = o.totals[5];
  assert.ok(w.lo <= w.mid && w.mid <= w.hi);
  const ms = o.members.map((m) => m.cum[o.nws.endIndex]).sort((a, b) => a - b);
  assert.ok(Math.abs(SnowCore.quant(ms, 0.5) - 10) < 0.6, "scaled runs center on NWS");
});
test("without NWS the middle is the ensemble median", () => {
  const pl = SnowCore.placeFor({ name: "Alta" }, "utah");
  const o = SnowCore.build(pl, inputs(), Date.UTC(2026, 10, 12, 9));
  const ms = o.members.map((m) => m.cum[60]).sort((a, b) => a - b);
  assert.ok(Math.abs(o.mid[60] - SnowCore.quant(ms, 0.5)) < 0.02);
});
test("after the NWS days the ensemble median carries the mountain's terrain correction", () => {
  const pl = SnowCore.placeFor({ name: "Alta" }, "utah");
  const inp = inputs();
  // Two storms: one inside the NWS days (hours 8–18), one after (hours 31–39, from inputs()).
  for (const k of Object.keys(inp.ens.hourly)) if (k.startsWith("precipitation")) inp.ens.hourly[k] = inp.ens.hourly[k].map((v, i) => (i > 8 && i < 18 ? 0.05 : v));
  const start = Date.UTC(2026, 10, 12, 7);
  const iso = (h) => new Date(start + h * 3600000).toISOString().replace(".000Z", "+00:00");
  const plain = SnowCore.build(pl, { ...inp, nws: null }, start); // raw ensemble, no correction
  const ensFirst = plain.members.map((m) => m.cum[24]).sort((a, b) => a - b);
  const e1 = SnowCore.quant(ensFirst, 0.5); // ensemble median over the NWS day
  // NWS says twice the ensemble over its day.
  inp.nws = { elevM: 3100, snow: [{ validTime: `${iso(0)}/PT24H`, value: 2 * e1 * 25.4 }] };
  const o = SnowCore.build(pl, inp, start);
  const want = SnowCore.carryRatio(2 * e1, e1, null);
  assert.ok(want > 1.2 && want < 2, "this run's ratio counts, shrunk toward 1 by how little snow it rests on");
  assert.equal(o.carry, Math.round(want * 100) / 100);
  const after = (x) => x.mid[60] - x.mid[24];
  assert.ok(Math.abs(after(o) - after(plain) * want) < 0.05, "storm after the NWS days is scaled by the correction");
  // A trusted long-run ratio pulls the correction toward it.
  const long = SnowCore.build(pl, inp, start, { ratio: { r: 3, w: 1 } });
  assert.ok(long.carry > o.carry);
});
test("terrain correction: little snow means little correction; history alone works without NWS", () => {
  assert.equal(SnowCore.carryRatio(0.2, 0.1, null), 1);
  assert.equal(SnowCore.carryRatio(null, null, null), 1);
  assert.ok(Math.abs(SnowCore.carryRatio(null, null, { r: 2, w: 0.5 }) - Math.SQRT2) < 1e-9);
  assert.ok(SnowCore.carryRatio(3, 6.8, null) < 0.7 && SnowCore.carryRatio(9.2, 5.8, null) > 1.3);
});

test("snow level: cold air at a low summit means snow, even when 700 mb alone says rain", () => {
  // Stowe in a nor'easter: 25°F at 3,625 ft, 23°F at 700 mb (10,000 ft). 700 mb alone puts freezing near 7,500 ft.
  assert.ok(SnowCore.freezingFt(23, 10000) > 7000);
  assert.ok(SnowCore.freezingBetween(23, 10000, 25, 3625) < 3625);
  // Above freezing at the summit: the level sits between the two readings.
  const f = SnowCore.freezingBetween(20, 10000, 40, 3625);
  assert.ok(f > 3625 && f < 10000);
  // Warm air aloft over cold ground stays rain or ice, never snow; high Utah summits keep the 700 mb estimate.
  assert.ok(SnowCore.freezingBetween(36, 10000, 28, 3625) > 10000);
  assert.equal(SnowCore.freezingBetween(14, 10000, 20, 10550), SnowCore.freezingFt(14, 10000));
});
function long(place, section, nwsOf) {
  const n = 15 * 24, t0 = Date.UTC(2026, 11, 26, 0);
  const time = Array.from({ length: n }, (_, i) => new Date(t0 + i * 3600000).toISOString().slice(0, 16));
  const hourly = { time };
  for (let m = 0; m < 20; m++) {
    const sfx = (m ? `_member${String(m).padStart(2, "0")}` : "") + "_ecmwf_ifs025_ensemble";
    // Half the runs stop at day 11, as the real ones do.
    hourly["precipitation" + sfx] = time.map((_, i) => (m % 2 && i > 264 ? null : (i > 50 && i < 74) || (i > 150 && i < 170) ? 0.04 * (0.6 + m / 20) : 0));
    hourly["temperature_2m" + sfx] = time.map(() => 24);
    hourly["cloud_cover" + sfx] = time.map(() => 80);
    hourly["temperature_700hPa" + sfx] = time.map(() => 22);
    hourly["geopotential_height_700hPa" + sfx] = time.map(() => 10000);
  }
  const det = { time, precipitation_gfs_seamless: time.map((_, i) => (i > 50 && i < 74 ? 0.05 : 0)), temperature_2m_gfs_seamless: time.map(() => 24), freezing_level_height_gfs_seamless: time.map(() => 1500) };
  const off = section === "ne" ? 5 : 7, start = t0 + off * 3600000;
  const iso = (h) => new Date(start + h * 3600000).toISOString().replace(".000Z", "+00:00");
  const inp = { ens: { timezone: SnowCore.TZ[section], utc_offset_seconds: -off * 3600, hourly_units: { geopotential_height_700hPa: "ft" }, hourly }, g05: null, det: { hourly_units: { freezing_level_height: "ft" }, hourly: det }, nws: nwsOf ? { elevM: 1000, ...nwsOf(iso) } : null };
  return SnowCore.build(SnowCore.placeFor({ name: place }, section), inp, start + 9 * 3600000);
}
const storm = (iso) => ({ snow: [{ validTime: `${iso(48)}/PT24H`, value: 254 }], water: [{ validTime: `${iso(48)}/PT24H`, value: 25.4 }], temp: [{ validTime: `${iso(0)}/PT72H`, value: -10 }] });
test("a New England storm: the runs, the snow level and NWS tell the same story", () => {
  const o = long("Stowe", "ne", storm);
  const t = o.totals[5];
  assert.ok(t.lo > 3 && t.hi > t.mid, `likely ${t.lo}-${t.hi} brackets ${t.mid}`);
  assert.ok(o.blocks.filter((b) => b.chance > 0.5).every((b) => b.type === "snow"));
  assert.equal(SnowCore.disagreement(t), "");
});
test("totals are the sum of the day cards, never shrink, and carry water that fits the snow", () => {
  const o = long("Stowe", "ne", storm);
  for (const d of [5, 10]) {
    const dates = [...new Set(o.segments.map((s) => s.date))].slice(0, d);
    const cards = o.segments.filter((s) => dates.includes(s.date)).reduce((x, s) => x + s.mid, 0);
    assert.ok(Math.abs(cards - o.totals[d].mid) < 0.6, `${d} days: cards ${cards}, total ${o.totals[d].mid}`);
    assert.equal(o.totals[d].through, dates.at(-1));
  }
  assert.ok(o.mid.every((v, i) => !i || v >= o.mid[i - 1]));
  for (const k of ["mid", "lo", "hi"]) assert.ok(o.totals[5][k] <= o.totals[10][k] && o.totals[10][k] <= o.totals[15][k]);
  const built = Date.parse(o.built);
  assert.ok(Math.abs(SnowCore.windowWater(o, built, built + 80 * 3600000) - 1) < 0.05, "NWS water while its grid lasts");
  assert.equal(o.segments[0].temp, 14, "temperatures follow NWS");
});
test("single models: one number per model for any window or day", () => {
  const o = long("Stowe", "ne", storm);
  const built = Date.parse(o.built);
  const [w] = SnowCore.modelWindow(o, built, built + 90 * 3600000);
  const days = ["2026-12-28", "2026-12-29"].map((d) => SnowCore.modelDay(o, d)[0]);
  assert.equal(w.name, "GFS");
  assert.ok(w.snow > 5 && Math.abs(days.reduce((t, d) => t + d.snow, 0) - w.snow) < 0.1);
});
test("a forecast outside nearly every run says so", () => {
  assert.match(SnowCore.disagreement({ mid: 12, runsLo: 0, runsHi: 1 }), /snowier than 9 in 10 model runs here, which top out near 1\.0″/);
  assert.equal(SnowCore.disagreement({ mid: 12, runsLo: 6, runsHi: 18 }), "");
});

test("single models sit on the same scale as the likely range", () => {
  // NWS has about half of what the runs and the GFS have.
  const o = long("Stowe", "ne", (iso) => ({ snow: [{ validTime: `${iso(48)}/PT24H`, value: 127 }] }));
  const built = Date.parse(o.built), to = built + o.nws.endIndex * 3600000;
  const [m] = SnowCore.modelWindow(o, built, to), w = SnowCore.windowSnow(o, built, to);
  assert.ok(o.nws.scale < 0.75 && m.raw > w.hi, "unadjusted, it would sit above the range");
  assert.ok(Math.abs(m.snow - m.raw * o.nws.scale) < 0.1);
  assert.ok(m.snow >= w.lo && m.snow <= w.hi, `${m.snow} in ${w.lo}-${w.hi}`);
  const v = SnowCore.versus(o);
  assert.ok(Math.abs(v.nws - 5) < 0.1 && v.runs > 7);
  assert.match(SnowCore.versusText(o), /NWS has 5\.0″ and the typical model run has/);
  assert.deepEqual(SnowCore.modelCum(o, { label: "NBM", cum: [0, 9] }), [0, 9]);
});

test("models are never scaled up", () => {
  const o = long("Alta", "utah", (iso) => ({ snow: [{ validTime: `${iso(48)}/PT24H`, value: 700 }] }));
  assert.ok(o.nws.scale > 1.4);
  const built = Date.parse(o.built);
  const [m] = SnowCore.modelWindow(o, built, built + 90 * 3600000);
  assert.ok(Math.abs(m.snow - m.raw) < 0.05);
});

test("a warm layer near 5,000 ft over a cold low summit is sleet or rain, not snow", () => {
  const share = (elev, t850) => SnowCore.snowShare(SnowCore.freezingBetween(20, 10000, 28, elev, t850) - 1100, elev);
  assert.equal(share(2267, 37), 0, "Gunstock, 37°F at 850 mb");
  assert.equal(share(2267, 26), 1, "Gunstock, cold all the way up");
  assert.equal(share(3625, 20), 1, "Stowe");
  // Without 850 mb data, or at a high Utah summit, nothing changes.
  assert.equal(SnowCore.freezingBetween(20, 10000, 28, 2267, undefined), SnowCore.freezingBetween(20, 10000, 28, 2267));
  assert.equal(SnowCore.freezingBetween(14, 10000, 20, 10550, 40), SnowCore.freezingBetween(14, 10000, 20, 10550));
});
test("the consistency check passes good outlooks and catches the contradictions it is for", async () => {
  const { problems } = await import("../scripts/check-consistency.mjs");
  const o = long("Stowe", "ne", storm);
  assert.deepEqual(problems(o), []);
  const bad = structuredClone(o);
  bad.totals[5] = { ...bad.totals[5], mid: 40 };
  assert.ok(problems(bad).length >= 2);
});

test("the check catches neighbours built from different NWS issues", async () => {
  const { squareProblems } = await import("../scripts/check-consistency.mjs");
  const m = (name, nwsIn) => ({ name, built: "2026-12-26T18:50:00Z", nws: { cell: "SLC/107,165", nwsIn } });
  assert.equal(squareProblems([m("Alta", 24.6), m("Snowbird", 13.5)]).length, 1);
  assert.equal(squareProblems([m("Alta", 13.5), m("Snowbird", 13.5)]).length, 0);
});
