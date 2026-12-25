import test from "node:test";
import assert from "node:assert/strict";
import { fromOutlook, fromNWS, sync } from "../scripts/sync-us-snow.mjs";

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
test("NWS periods split into 6am–6am days; a grid that ends early is not used", () => {
  const p = [
    { validTime: "2026-12-25T07:00:00+00:00/PT12H", value: 25.4 }, // midnight–noon Dec 25: half before 6am
    { validTime: "2026-12-25T19:00:00+00:00/P1DT18H", value: 0 },
  ];
  const r = fromNWS(resort, p, dates, now);
  assert.deepEqual(r.days, [0.5, 0.5, 0]);
  assert.equal(r.low, null);
  assert.equal(fromNWS(resort, p.slice(0, 1), dates, now), null);
});
test("sync changes Utah only, survives a failure, and rewrites the headline", async () => {
  const other = { ...resort, region: "colorado", name: "Vail", days: [1, 0, 0], total: 1, low: 0, high: 2 };
  const data = { dates, regions: [{ key: "utah", name: "Utah" }, { key: "colorado", name: "Colorado" }], resorts: [resort, { ...resort, name: "Brian Head", total: 3, days: [1, 1, 1] }, other], headline: "old" };
  const d = await sync(data, () => file(), async () => { throw Error("down"); }, now);
  assert.equal(d.resorts[0].total, 6);
  assert.equal(d.resorts[1].total, 3);
  assert.deepEqual(d.resorts[2], other);
  assert.match(d.headline, /Utah, up to 6″ at Alta/);
});
