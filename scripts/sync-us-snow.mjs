/* Makes the US snow map agree with the Forecast range chart, wherever that forecast can be had cheaply.
   Usage: node scripts/sync-us-snow.mjs <us-snow.json> <outlook dir>   (rewrites us-snow.json in place)
   Both data jobs run this just before publishing: after a new US map, and after each new snow outlook.
   Utah and New England: the saved outlook files (summit forecast, 6am to 6am days, likely range).
   Other US ski areas: the NWS snowfall grid, which Forecast range also follows first. It costs no Open-Meteo calls (one
   more outlook would cost about 54 of the 10,000 free daily calls per run). NWS offices only
   have to forecast snow amounts 3 days out, and many Midwest and Eastern ones stop there. The days after that come from
   NOAA's National Blend of Models (r.nbm, 11 days everywhere in the lower 48), or the map's model average without it.
   Canada keeps the model average. Anything missing or old keeps the numbers already there. */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { outlook } from "./us-snow-text.mjs";
const SnowCore = createRequire(import.meta.url)("../assets/snowcore.js");

const H = 3600000,
  MAX_AGE = 12 * H,
  UA = "WeatherWindow/1.0 (github.com/bg197550/weather-window)";
export const FROM_OUTLOOK = {
  Alta: "alta", Snowbird: "snowbird", "Park City": "park-city-mountain", "Deer Valley": "deer-valley", Snowbasin: "snowbasin",
  "Jay Peak": "jay-peak", Stowe: "stowe", Killington: "killington", Stratton: "stratton-mountain",
  Sugarloaf: "sugarloaf", "Sunday River": "sunday-river", Loon: "loon", Wachusett: "wachusett",
};
const L = "America/Los_Angeles", M = "America/Denver", P = "America/Phoenix", C = "America/Chicago", E = "America/New_York";
/* [lat, lon, time zone]: the points the site's own search uses (ski-areas.json), so a mountain's Forecast range
   reads the same NWS square. */
export const FROM_NWS = {
  "Mt. Baker": [48.8571, -121.6652, L],
  "Stevens Pass": [47.7374, -121.091, L],
  "Alpental": [47.4441, -121.4316, L],
  "Crystal Mountain": [46.9348, -121.4902, L],
  "White Pass": [46.6241, -121.3969, L],
  "Mt. Hood Meadows": [45.3352, -121.6618, L],
  "Timberline": [45.3232, -121.7167, L],
  "Mt. Bachelor": [43.9939, -121.6829, L],
  "Anthony Lakes": [44.9612, -118.2409, L],
  "Palisades Tahoe": [39.1934, -120.2454, L],
  "Heavenly": [38.9375, -119.9108, L],
  "Kirkwood": [38.679, -120.0674, L],
  "Mammoth Mountain": [37.6444, -119.0088, L],
  "Mt. Shasta Ski Park": [41.3273, -122.2008, L],
  "Schweitzer": [48.3866, -116.6195, L],
  "Brundage": [44.9998, -116.1438, M],
  "Sun Valley": [43.6675, -114.3912, M],
  "Whitefish": [48.4946, -114.3449, M],
  "Big Sky": [45.2739, -111.4195, M],
  "Bridger Bowl": [45.818, -110.9123, M],
  "Grand Targhee": [43.7864, -110.9478, M],
  "Jackson Hole": [43.6032, -110.85, M],
  "Brian Head": [37.6892, -112.8461, M],
  "Steamboat": [40.461, -106.7769, M],
  "Winter Park": [39.866, -105.7808, M],
  "Vail": [39.6238, -106.3655, M],
  "Breckenridge": [39.4723, -106.0657, M],
  "Aspen Snowmass": [39.1984, -106.9499, M],
  "Telluride": [37.9197, -107.8348, M],
  "Wolf Creek": [37.4632, -106.7904, M],
  "Taos": [36.5779, -105.451, M],
  "Arizona Snowbowl": [35.3292, -111.698, P],
  "Lutsen": [47.6586, -90.7193, C],
  "Mount Bohemia": [47.3866, -88.0119, E],
  "Boyne Mountain": [45.165, -84.9435, E],
  "Whiteface": [44.3739, -73.8779, E],
  "Gore": [43.6815, -74.0164, E],
  "Holiday Valley": [42.2598, -78.6737, E],
  "Snowshoe": [38.4222, -79.9933, E],
  "Seven Springs": [40.0196, -79.2978, E],
  "Blue Mountain": [40.8164, -75.5118, E],
  "Wintergreen": [37.9178, -78.9407, E],
};
export const METHOD =
  "Utah and New England: the same summit forecast as Forecast range (National Weather Service, then the ensemble median), with its likely range; Brian Head uses the National Weather Service only. " +
  "Other US areas: National Weather Service snowfall for as many days as the local office covers, then NOAA's National Blend of Models. Those days run 6am to 6am. " +
  "Canada: mean of ECMWF, GFS and GEM daily snowfall from Open-Meteo at each ski area's mid-mountain elevation; the range is the lowest and highest model.";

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

/* NOAA's National Blend snowfall (Open-Meteo hourly, GMT) as inches per 6am-to-6am day; null if a day is missing. */
export function blendDays(hourly, unit, dates, tz) {
  const f = /cm/.test(unit || "cm") ? 1 / 2.54 : 1,
    days = dates.map(() => 0),
    seen = dates.map(() => 0);
  (hourly?.time || []).forEach((t, i) => {
    const v = hourly.snowfall?.[i];
    if (!Number.isFinite(v)) return;
    // Each value is the hour before its time stamp.
    const k = dates.indexOf(SnowCore.localHourKey(Date.parse(t + ":00Z") - 7 * H, tz).slice(0, 10));
    if (k >= 0) (days[k] += v * f), seen[k]++;
  });
  // The first day may be partly over; every later day must be whole.
  return seen.slice(1).every((n) => n >= 23) ? days.map((x) => Math.round(x * 100) / 100) : null;
}

/* The same from an NWS grid's snowfall periods (mm). Where the grid stops, the rest of the days come from the National
   Blend, or the map's model average (kept in r.model, so running this again never mixes it twice). Null when it covers under a day. */
export function fromNWS(r, periods, dates, tz, now = Date.now()) {
  const model = r.nbm || r.model || r.days || dates.map(() => 0);
  const today = SnowCore.localHourKey(now, tz).slice(0, 10);
  const nowHour = Math.floor(now / H) * H;
  const snow = new Map();
  let end = 0;
  for (const q of periods || []) {
    if (!Number.isFinite(q.value)) continue;
    const [from, dur] = q.validTime.split("/"),
      m = dur.match(/P(?:(\d+)D)?T?(?:(\d+)H)?/),
      hours = +(m?.[1] || 0) * 24 + +(m?.[2] || 0),
      a = Date.parse(from);
    end = Math.max(end, a + hours * H);
    for (let i = 0; i < hours; i++) snow.set(a + i * H, q.value / 25.4 / hours);
  }
  if (end < nowHour + 24 * H) return null;
  const days = dates.map((d, k) => (d < today ? r.days?.[k] || 0 : 0)),
    k0 = Math.max(0, dates.findIndex((d) => d >= today)),
    last = dates[dates.length - 1];
  let through = null;
  for (let t = nowHour; ; t += H) {
    const day = SnowCore.localHourKey(t - 6 * H, tz).slice(0, 10);
    if (day > last) break;
    const k = Math.max(k0, dates.indexOf(day));
    if (t < end) {
      days[k] += snow.get(t) || 0;
      through = day;
    } else days[k] += (model[k] || 0) / 24;
  }
  return { ...r, days: days.map(r1), total: r1(sum(days)), low: null, high: null, src: "nws", nwsThrough: through, rest: r.nbm ? "nbm" : "avg", model: r.model || r.days };
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => { throw Error("timed out"); })]);

export async function sync(data, readOutlook, readNWS, now = Date.now()) {
  const one = async (r) => {
    let next = null;
    try {
      if (FROM_OUTLOOK[r.name]) next = fromOutlook(r, await readOutlook(FROM_OUTLOOK[r.name]), data.dates, now);
      else if (FROM_NWS[r.name]) {
        const [lat, lon, tz] = FROM_NWS[r.name];
        next = fromNWS(r, await readNWS({ lat, lon }), data.dates, tz, now);
      } else return r;
    } catch (e) {
      console.log(`${r.name}: ${e.message}, keeping ${r.total}″`);
      return r;
    }
    if (next) console.log(`${r.name}: ${r.total}″ → ${next.total}″${next.nwsThrough ? ` (NWS through ${next.nwsThrough})` : ""}`);
    else console.log(`${r.name}: no current forecast, keeping ${r.total}″`);
    return next || r;
  };
  // Four at a time, to be polite to api.weather.gov.
  const resorts = [];
  for (let i = 0; i < data.resorts.length; i += 4) resorts.push(...(await Promise.all(data.resorts.slice(i, i + 4).map(one))));
  return { ...data, resorts, ...outlook(data.dates, resorts, data.regions.map((x) => [x.key, x.name])), method: METHOD };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, dir] = process.argv.slice(2);
  const data = await sync(
    JSON.parse(readFileSync(file, "utf8")),
    (slug) => JSON.parse(readFileSync(`${dir}/${slug}.json`, "utf8")),
    async (p) => {
      // api.weather.gov often fails for a moment and works on the next try.
      const get = () => within(SnowCore.nwsGrid(p, UA, 0), 15000);
      const g = await get().catch(() => sleep(2000).then(get));
      return g.snow;
    },
  );
  writeFileSync(file, JSON.stringify(data) + "\n");
  console.log(data.headline);
  process.exit(0); // don't wait on a request that timed out
}
