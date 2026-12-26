/* Checks that the published outlooks can't contradict themselves on the page, for every mountain, after each build.
   Usage: node scripts/check-consistency.mjs <outlook dir>. Problems show as warnings on the job; they never block data. */
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
const SnowCore = createRequire(import.meta.url)("../assets/snowcore.js");

export function problems(o) {
  const out = [],
    first = o.times[0].slice(0, 10),
    dates = [...new Set(o.segments.map((s) => s.date))].filter((d) => d >= first);
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  for (const d of [5, 10, 15]) {
    const t = o.totals[d];
    if (!(t.lo <= t.mid && t.mid <= t.hi)) out.push(`${d}-day total ${t.mid} is outside its likely range ${t.lo}-${t.hi}`);
    const cards = o.segments.filter((s) => s.date <= dates[Math.min(d, dates.length) - 1]).reduce((x, s) => x + s.mid, 0);
    if (!near(cards, t.mid, 0.05 * d + 0.5)) out.push(`${d}-day total ${t.mid} but its day cards add up to ${cards.toFixed(1)}`);
  }
  for (const k of ["lo", "mid", "hi"]) if (o.totals[5][k] > o.totals[10][k] || o.totals[10][k] > o.totals[15][k]) out.push(`a longer total has a smaller ${k}`);
  if (o.mid.some((v, i) => i && v < o.mid[i - 1])) out.push("the running total goes down");
  // Most global models outside the range means the range and the models are on different scales.
  const t0 = Date.parse(o.built),
    end = t0 + o.totals[5].end * 3600000,
    w = SnowCore.windowSnow(o, t0, end),
    globals = SnowCore.modelWindow(o, t0, end).filter((m) => m.full && !["HRRR", "NBM"].includes(m.name));
  const away = globals.filter((m) => m.snow > w.hi + 1 || m.snow < w.lo - 1);
  if (globals.length >= 3 && away.length >= 3) out.push(`${away.length} of ${globals.length} models sit outside the likely range (${away.map((m) => `${m.name} ${m.snow.toFixed(1)}`).join(", ")} vs ${w.lo.toFixed(1)}-${w.hi.toFixed(1)})`);
  // Inches of snow per inch of water, over the first 5 days.
  const water = SnowCore.windowWater(o, t0, end);
  if (w.mid >= 3 && water != null && (water <= 0 || w.mid / water > 30)) out.push(`${w.mid.toFixed(1)} in of snow from ${water} in of water`);
  return out;
}

/* Mountains on one NWS square must share one NWS forecast. */
export function squareProblems(list) {
  const seen = new Map(),
    out = [];
  for (const o of list) {
    if (!o.nws?.cell) continue;
    const p = seen.get(o.nws.cell);
    if (!p) seen.set(o.nws.cell, o);
    else if (Math.abs(p.nws.nwsIn - o.nws.nwsIn) > 1 && Math.abs(Date.parse(p.built) - Date.parse(o.built)) < 3600000) out.push(`${p.name} and ${o.name} share NWS square ${o.nws.cell} but have ${p.nws.nwsIn} and ${o.nws.nwsIn} in`);
  }
  return out;
}

if (process.argv[2]) {
  let n = 0;
  const all = [];
  for (const f of readdirSync(process.argv[2]).filter((x) => x.endsWith(".json") && x !== "summary.json")) {
    const o = JSON.parse(readFileSync(`${process.argv[2]}/${f}`, "utf8"));
    if (!o.totals?.[5]?.end) continue;
    all.push(o);
    const t0 = Date.parse(o.built);
    console.log(`${o.slug}: 5 days ${o.totals[5].mid} (${o.totals[5].lo}-${o.totals[5].hi}), NWS ${o.nws?.nwsIn ?? "-"} vs runs ${o.nws?.ensIn ?? "-"}, warm-layer runs ${o.warmRuns ?? "-"}, models ${SnowCore.modelWindow(o, t0, t0 + o.totals[5].end * 3600000).map((m) => `${m.name} ${m.snow?.toFixed(1) ?? "-"}/${m.raw?.toFixed(1) ?? "-"}`).join(" ")}`);
    for (const p of problems(o)) {
      console.log(`::warning title=${o.name}::${p}`);
      n++;
    }
  }
  for (const p of squareProblems(all)) {
    console.log(`::warning title=NWS square::${p}`);
    n++;
  }
  console.log(n ? `${n} consistency problem(s)` : "Every mountain is consistent");
}
