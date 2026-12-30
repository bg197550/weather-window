import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL("../preview/assets/" + f, import.meta.url), "utf8");
const common = read("common.js");
const pick = (name) => common.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0];
const s = { Date, Math, Number };
vm.createContext(s);
vm.runInContext(["cToF", "kmhToMph", "compass", "ago", "escapeHTML"].map(pick).join("\n") + read("stations.js") + ";this.S=Stations", s);
const now = Date.now(), st = { id: "X", name: "Top", ft: 9000 };
const ob = (min, v) => ({ properties: { timestamp: new Date(now - min * 60000).toISOString(), ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "object" ? x : { value: x }])) } });

test("blank readings fall back to the last good one, and the row keeps that age", () => {
  const r = s.S.read(st, { features: [ob(20, { temperature: null, windSpeed: null }), ob(35, { temperature: -5, windSpeed: 32.2, windDirection: 180 })] }, now);
  assert.equal(r.temp, 23); assert.equal(r.wind, 20); assert.equal(r.dir, 180);
  assert.equal(Math.round((now - r.time) / 60000), 35);
});
test("gust is the strongest in the last hour of reports", () => {
  const r = s.S.read(st, { features: [ob(10, { temperature: 0, windGust: 16 }), ob(40, { windGust: 64.4 }), ob(80, { windGust: 120 })] }, now);
  assert.equal(r.gust, 40);
});
test("readings over 3 hours old or rejected by NWS are not shown", () => {
  assert.equal(s.S.read(st, { features: [ob(190, { temperature: 0 })] }, now).time, null);
  assert.equal(s.S.read(st, { features: [ob(5, { temperature: { value: 60, qualityControl: "X" } })] }, now).temp, null);
  assert.equal(s.S.read(st, null, now).time, null);
});
test("headline names an inversion only when higher ground is clearly warmer", () => {
  const rows = (a, b) => [{ name: "Top", ft: 9000, temp: b, gust: 41 }, { name: "Base", ft: 7000, temp: a, gust: null }];
  assert.match(s.S.headline(rows(10, 20)), /^Inversion: 20° at Top, 10° lower down at Base/);
  assert.equal(s.S.headline(rows(31, 21)), "31° at Base, 21° at Top · gusts to 41 mph at Top");
  assert.doesNotMatch(s.S.headline(rows(20, 21)), /Inversion/);
});
test("table lists summit first and names stations that are not reporting", () => {
  const row = (name, ft, time) => ({ id: "ID" + ft, name, ft, time, temp: 20, wind: 0, dir: null, gust: null });
  const h = s.S.html([row("Low", 7000, now), row("High", 9000, now), row("Gone", 8000, null)], "12/40/-111");
  assert.ok(h.indexOf("High") < h.indexOf(">Low")); assert.match(h, /Not reporting: <a [^>]*>Gone<\/a>/);
  for (const id of ["ID7000", "ID8000", "ID9000"]) assert.ok(h.includes(`/station-plot/${id}/plots/temperature?`)); assert.match(h, /Calm/);
});
test("every Utah ski area has stations and its own links", () => {
  for (const id of ["deer-valley", "park-city-mountain", "canyons-resort", "alta", "snowbird", "solitude", "brighton", "snowbasin"]) {
    assert.ok(s.S.has(id), id);
    assert.match(s.S.mapLink(id), /station-plot\?.*#map=1[\d.]+\/4[\d.]+\/-111/);
  }
  assert.ok(!s.S.has("snyderville"));
});
test("headline leaves out readings over an hour behind the newest", () => {
  const r = (name, ft, temp, min) => ({ name, ft, temp, gust: null, time: now - min * 60000 });
  assert.equal(s.S.headline([r("Old", 11000, 5, 150), r("Top", 9000, 20, 20), r("Base", 8000, 25, 30)]), "25° at Base, 20° at Top");
});
test("stations at nearly the same height are not called an inversion", () => {
  const r = (name, ft, temp) => ({ name, ft, temp, gust: null, time: now });
  assert.doesNotMatch(s.S.headline([r("A", 8729, 30), r("B", 8693, 23)]), /Inversion/);
});
