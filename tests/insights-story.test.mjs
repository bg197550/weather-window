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
  vm.runInContext(body + "\n;globalThis.__f = { findStorms, impactsLines };", s);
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
test("beyond the snow: temperature swing, coldest night, wind and NWS fog", () => {
  const { impactsLines } = context();
  const d = det(200, (id, v, i) => {
    if (v === "precipitation") return 0;
    if (v === "wind_speed_10m") return i === 30 ? 28 : 8;
    const day = Math.floor(i / 24);
    const base = day === 2 ? 44 : day === 4 ? 18 : 30;
    return base + (id === "ecmwf_ifs025" && day === 4 ? -10 : 0) - 8 * Math.cos(((i % 24) / 24) * 2 * Math.PI);
  });
  const afd = { afd: { productText: "\n.DISCUSSION...High pressure holds.\n\nAreas of fog and low stratus remain in the Cache Valley through tomorrow.\n\n&&\n\n.AVIATION...Fog at KLGU.\n" } };
  const out = impactsLines({ det: d, afd }, "utah");
  assert.ok(out.some((x) => /^Highs (climb|fall) to about \d+°F \w+, then (drop|recover) to about \d+°F \w+\.$/.test(x)), out.join(" | "));
  assert.ok(out.some((x) => /^Coldest night: about -?\d+°F \w+ (morning|night) \(models range/.test(x)), out.join(" | "));
  assert.ok(out.some((x) => /^Windiest: .+ around 28 mph sustained/.test(x)), out.join(" | "));
  assert.ok(out.some((x) => /^NWS on fog and low clouds: “Areas of fog and low stratus remain in the Cache Valley/.test(x)), out.join(" | "));
});
