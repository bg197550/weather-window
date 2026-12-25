import test from "node:test";
import assert from "node:assert/strict";
import { fromOutlook, fromNWS, blendDays, sync } from "../scripts/sync-us-snow.mjs";

const dates = ["2026-12-24", "2026-12-25", "2026-12-26"];
const built = "2026-12-24T13:00:00.000Z"; // 6am in Utah
const now = Date.parse(built) + 3600000;
const resort = { region: "utah", name: "Alta", state: "UT", days: [9, 9, 9], rain: [0, 0, 0], total: 27, low: 20, high: 30 };
/* Snow falls evenly, 1″ per half day, in the middle; one run gets half as much and one twice as much. */
function file(over = {}) {
  const h = Array.from({ length: 33 }, (_, i) => i * 3),
    cum = (f) => h.map((x) => (x / 12) * f);
  const segments = Array.from({ length: 8 }, (_, i) => ({ date: `2026-12-${24 + (i >> 1)}`, half: i % 2 ? "night" : "day", a: i * 12, b: i * 12 + 12, mid: 1 }));
  return { built, times: ["2026-12-24T06:00"], h, mid: cum(1), members: [{ cum: cum(0.5) }, { cum: cum(1) }, { cum: cum(2) }], segments, ...over };
}

test("uses the outlook's days and likely range over the map's dates only", () => {
  const r = fromOutlook(resort, file(), dates, now);
  assert.deepEqual(r.days, [2, 2, 2]);
  assert.equal(r.total, 6);
  assert.ok(r.low >= 3 && r.low < 6 && r.high > 6 && r.high <= 12);
  assert.equal(r.src, "range");
});
test("a map that starts a day earlier keeps that day's number", () => {
  const r = fromOutlook(resort, file(), ["2026-12-23", "2026-12-24", "2026-12-25"], now);
  assert.deepEqual(r.days, [9, 2, 2]);
  assert.equal(r.total, 13);
  assert.ok(r.low >= 9 && r.low <= 13 && r.high >= 13);
});
test("snow before 6am counts toward the first day", () => {
  const f = file({ times: ["2026-12-24T01:00"] });
  f.segments = [{ date: "2026-12-23", half: "night", a: 0, b: 5, mid: 0.5 }, ...f.segments];
  assert.deepEqual(fromOutlook(resort, f, dates, now).days, [2.5, 2, 2]);
});
test("an old or short outlook is not used", () => {
  assert.equal(fromOutlook(resort, file(), dates, now + 13 * 3600000), null);
  assert.equal(fromOutlook(resort, file(), [...dates, "2026-12-27", "2026-12-28"], now), null);
});
const MT = "America/Denver";
test("NWS periods split into 6am–6am days", () => {
  const p = [
    { validTime: "2026-12-25T07:00:00+00:00/PT12H", value: 25.4 }, // midnight–noon Dec 25: half before 6am
    { validTime: "2026-12-25T19:00:00+00:00/P1DT18H", value: 0 },
  ];
  const r = fromNWS(resort, p, dates, MT, now);
  assert.deepEqual(r.days, [0.5, 0.5, 0]);
  assert.equal(r.low, null);
  assert.equal(r.nwsThrough, "2026-12-26");
});
test("days after the NWS grid ends use the model average, and a second run gives the same answer", () => {
  // Grid ends 6pm Dec 25: half of that day and all of the 26th come from the models (9″ a day).
  const p = [{ validTime: "2026-12-24T13:00:00+00:00/P1DT12H", value: 0 }];
  const a = fromNWS(resort, p, dates, MT, now);
  assert.deepEqual(a.days, [0, 4.5, 9]);
  assert.equal(a.nwsThrough, "2026-12-25");
  assert.deepEqual(fromNWS(a, p, dates, MT, now).days, a.days);
});
test("the National Blend fills those days when it is there", () => {
  const p = [{ validTime: "2026-12-24T13:00:00+00:00/P1DT12H", value: 0 }];
  const r = fromNWS({ ...resort, nbm: [0, 2, 3] }, p, dates, MT, now);
  assert.deepEqual(r.days, [0, 1, 3]);
  assert.equal(r.rest, "nbm");
  assert.deepEqual(fromNWS(r, p, dates, MT, now).days, r.days);
});
test("National Blend hours become 6am–6am days in inches", () => {
  const t0 = Date.parse("2026-12-24T00:00:00Z");
  const time = Array.from({ length: 96 }, (_, i) => new Date(t0 + i * 3600000).toISOString().slice(0, 16));
  // 2.54 cm in the hour ending 6am Dec 25 (still the 24th's day) and in the next hour.
  const snowfall = time.map((t) => (t === "2026-12-25T13:00" || t === "2026-12-25T14:00" ? 2.54 : 0));
  assert.deepEqual(blendDays({ time, snowfall }, "cm", dates, MT), [1, 1, 0]);
  assert.equal(blendDays({ time: time.slice(0, 60), snowfall }, "cm", dates, MT), null);
});
test("an NWS grid with under a day left is not used", () => {
  assert.equal(fromNWS(resort, [{ validTime: "2026-12-24T13:00:00+00:00/PT12H", value: 5 }], dates, MT, now), null);
  assert.equal(fromNWS(resort, [], dates, MT, now), null);
});
test("sync leaves Canada alone, survives a failure, and rewrites the headline", async () => {
  const other = { ...resort, region: "wcanada", name: "Whistler Blackcomb", days: [1, 0, 0], total: 1, low: 0, high: 2 };
  const data = { dates, regions: [{ key: "utah", name: "Utah" }, { key: "wcanada", name: "Western Canada" }], resorts: [resort, { ...resort, name: "Brian Head", total: 3, days: [1, 1, 1] }, other], headline: "old" };
  const d = await sync(data, () => file(), async () => { throw Error("down"); }, now);
  assert.equal(d.resorts[0].total, 6);
  assert.equal(d.resorts[1].total, 3);
  assert.deepEqual(d.resorts[2], other);
  assert.match(d.headline, /Utah, up to 6″ at Alta/);
});
test("every US ski area on the map has a source", async () => {
  const { readFileSync } = await import("node:fs");
  const { FROM_OUTLOOK, FROM_NWS } = await import("../scripts/sync-us-snow.mjs");
  const src = readFileSync(new URL("../scripts/update-us-snow.mjs", import.meta.url), "utf8");
  const names = [...src.matchAll(/\["([^"]+)", "([A-Z]{2})", -?\d/g)].filter((m) => !["BC", "AB"].includes(m[2])).map((m) => m[1]);
  assert.ok(names.length >= 55);
  assert.deepEqual(names.filter((n) => !FROM_OUTLOOK[n] && !FROM_NWS[n]), []);
});
