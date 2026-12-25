/* Makes the US snow map agree with the Forecast range chart in Utah.
   Usage: node scripts/sync-us-snow.mjs <us-snow.json> <outlook dir>   (rewrites us-snow.json in place)
   Both data jobs run this just before publishing: after a new US map, and after each new snow outlook.
   Ski areas with an outlook file use its summit forecast (day = 6am to 6am, as on the Snow forecast page) and its
   likely range. Brian Head has no outlook file, so it uses the NWS snowfall grid, which is what Forecast range follows
   for the first 7 days, without spending Open-Meteo calls. Anything missing or old keeps the numbers already there. */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { outlook } from "./us-snow-text.mjs";
const SnowCore = createRequire(import.meta.url)("../assets/snowcore.js");

const H = 3600000,
  MAX_AGE = 12 * H,
  TZ = "America/Denver",
  UA = "WeatherWindow/1.0 (github.com/bg197550/weather-window)";
export const FROM_OUTLOOK = { Alta: "alta", Snowbird: "snowbird", "Park City": "park-city-mountain", "Deer Valley": "deer-valley", Snowbasin: "snowbasin" };
/* The point the site's own search uses for this ski area, so its Forecast range reads the same NWS square. */
export const FROM_NWS = { "Brian Head": { lat: 37.6892, lon: -112.8461 } };
export const METHOD =
  "Utah: the same summit forecast as Forecast range (National Weather Service, then the ensemble median), each day running 6am to 6am, with its likely range (Brian Head: National Weather Service only). " +
  "Everywhere else: mean of ECMWF, GFS and GEM daily snowfall from Open-Meteo at each ski area's mid-mountain elevation; the range is the lowest and highest model.";

const r1 = (x) => Math.round(x * 10) / 10;
const sum = (a) => a.reduce((x, y) => x + y, 0);

/* New days, total and range from an outlook file; null when it can't cover the map's dates. */
export function fromOutlook(r, o, dates, now = Date.now()) {
  if (!o?.segments?.length || !(now - Date.parse(o.built) < MAX_AGE)) return null;
  const last = dates[dates.length - 1],
    segs = o.segments.filter((s) => s.date <= last),
    end = segs[segs.length - 1];
  if (!end || end.date !== last || end.half !== "night" || end.b - end.a < 11) return null;
  // Days already over when the outlook was built keep their number; the hours before 6am count toward the first day.
  const first = o.times[0].slice(0, 10);
  const days = dates.map((d) => (d < first ? r.days?.[dates.indexOf(d)] || 0 : 0));
  const kept = sum(days),
    k0 = Math.max(0, dates.findIndex((d) => d >= first));
  for (const s of segs) days[Math.max(k0, dates.indexOf(s.date))] += s.mid;
  const t0 = Date.parse(o.built),
    w = SnowCore.windowSnow(o, t0, t0 + end.b * H);
  const total = r1(sum(days));
  return { ...r, days: days.map(r1), total, low: r1(Math.min(total, kept + w.lo)), high: r1(Math.max(total, kept + w.hi)), src: "range" };
}

/* The same from an NWS grid's snowfall periods (mm); null when the grid ends too early. */
export function fromNWS(r, periods, dates, now = Date.now()) {
  if (!periods?.length) return null;
  const today = SnowCore.localHourKey(now, TZ).slice(0, 10);
  const days = dates.map((d, k) => (d < today ? r.days?.[k] || 0 : 0)),
    k0 = Math.max(0, dates.findIndex((d) => d >= today));
  const nowHour = Math.floor(now / H) * H;
  let through = "";
  for (const q of periods) {
    const [from, dur] = q.validTime.split("/"),
      m = dur.match(/P(?:(\d+)D)?T?(?:(\d+)H)?/),
      hours = +(m?.[1] || 0) * 24 + +(m?.[2] || 0),
      a = Date.parse(from);
    for (let i = 0; i < hours; i++) {
      const t = a + i * H,
        day = SnowCore.localHourKey(t - 6 * H, TZ).slice(0, 10);
      if (day > through) through = day;
      if (t < nowHour || !Number.isFinite(q.value)) continue;
      const k = dates.indexOf(day);
      if (k >= 0 || day < dates[0]) days[Math.max(k0, k)] += q.value / 25.4 / hours;
    }
  }
  if (through < dates[dates.length - 1]) return null;
  return { ...r, days: days.map(r1), total: r1(sum(days)), low: null, high: null, src: "nws" };
}

export async function sync(data, readOutlook, readNWS, now = Date.now()) {
  const resorts = [];
  for (const r of data.resorts) {
    let next = null;
    if (r.region === "utah")
      try {
        if (FROM_OUTLOOK[r.name]) next = fromOutlook(r, await readOutlook(FROM_OUTLOOK[r.name]), data.dates, now);
        else if (FROM_NWS[r.name]) next = fromNWS(r, await readNWS(FROM_NWS[r.name]), data.dates, now);
        if (!next) console.log(`${r.name}: no current forecast, keeping ${r.total}″`);
      } catch (e) {
        console.log(`${r.name}: ${e.message}, keeping ${r.total}″`);
      }
    if (next) console.log(`${r.name}: ${r.total}″ → ${next.total}″`);
    resorts.push(next || r);
  }
  return { ...data, resorts, ...outlook(data.dates, resorts, data.regions.map((x) => [x.key, x.name])), method: METHOD };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, dir] = process.argv.slice(2);
  const data = await sync(
    JSON.parse(readFileSync(file, "utf8")),
    (slug) => JSON.parse(readFileSync(`${dir}/${slug}.json`, "utf8")),
    async (p) => (await SnowCore.nwsGrid(p, UA, 0)).snow,
  );
  writeFileSync(file, JSON.stringify(data) + "\n");
  console.log(data.headline);
}
