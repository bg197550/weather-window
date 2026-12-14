/* US snow outlook: 7-day snowfall at ~60 ski areas across the lower 48 and Western Canada, a written outlook by region,
   the Weather Prediction Center's (WPC) forecaster headlines, and a list of WPC map images that are online.
   Usage: node scripts/update-us-snow.mjs <out.json> [previous.json]
   Snowfall is the mean of ECMWF, GFS and GEM (Open-Meteo, at each resort's mid-mountain elevation); low/high
   are the smallest and largest of the three. If a source is down, its part keeps the previous run's data. */
import { writeFileSync, readFileSync, existsSync } from "node:fs";

const out = process.argv[2] || "data/us-snow.json";
const prevPath = process.argv[3];
const prev = prevPath && existsSync(prevPath) ? JSON.parse(readFileSync(prevPath, "utf8")) : null;
const UA = "WeatherWindow/1.0 (github.com/bg197550/weather-window)";
const TZ = "America/Denver";
const DAYS = 7;

/* [name, state, lat, lon, mid-mountain elevation m] by region. */
const REGIONS = [
  ["wcanada", "Western Canada", [
    ["Whistler Blackcomb", "BC", 50.08, -122.92, 1500], ["Mt. Washington", "BC", 49.742, -125.297, 1300], ["Revelstoke", "BC", 50.96, -118.165, 1650], ["Revelstoke (upper)", "BC", 50.952, -118.15, 2100],
    ["Kicking Horse", "BC", 51.297, -117.048, 1850], ["Fernie", "BC", 49.463, -115.087, 1500], ["Red Mountain", "BC", 49.105, -117.846, 1600],
    ["Whitewater", "BC", 49.443, -117.15, 1900], ["Sun Peaks", "BC", 50.883, -119.886, 1750], ["Big White", "BC", 49.722, -118.929, 1950],
    ["Lake Louise", "AB", 51.442, -116.162, 2100], ["Sunshine Village", "AB", 51.079, -115.78, 2250], ["Marmot Basin", "AB", 52.8, -118.083, 2050],
    ["Silver Star", "BC", 50.36, -119.06, 1550], ["Shames Mountain", "BC", 54.49, -128.96, 1100], ["Hudson Bay Mountain", "BC", 54.785, -127.33, 1400],
  ]],
  ["pnw", "Pacific Northwest", [
    ["Mt. Baker", "WA", 48.857, -121.665, 1300], ["Stevens Pass", "WA", 47.745, -121.089, 1450], ["Alpental", "WA", 47.443, -121.426, 1150],
    ["Crystal Mountain", "WA", 46.935, -121.475, 1650], ["White Pass", "WA", 46.637, -121.391, 1550], ["Mt. Hood Meadows", "OR", 45.331, -121.665, 1750],
    ["Timberline", "OR", 45.331, -121.711, 1850], ["Mt. Bachelor", "OR", 43.979, -121.688, 2100], ["Anthony Lakes", "OR", 44.96, -118.23, 2350],
  ]],
  ["sierra", "California", [
    ["Palisades Tahoe", "CA", 39.197, -120.235, 2350], ["Heavenly", "CA", 38.935, -119.94, 2650], ["Kirkwood", "CA", 38.685, -120.065, 2500],
    ["Mammoth Mountain", "CA", 37.651, -119.027, 2950], ["Mt. Shasta Ski Park", "CA", 41.32, -122.2, 1950],
  ]],
  ["nrockies", "Northern Rockies", [
    ["Schweitzer", "ID", 48.368, -116.623, 1600], ["Brundage", "ID", 45.005, -116.155, 2000], ["Sun Valley", "ID", 43.67, -114.4, 2400],
    ["Whitefish", "MT", 48.485, -114.355, 1750], ["Big Sky", "MT", 45.284, -111.401, 2600], ["Bridger Bowl", "MT", 45.817, -110.897, 2250],
    ["Grand Targhee", "WY", 43.79, -110.958, 2650], ["Jackson Hole", "WY", 43.588, -110.828, 2650],
  ]],
  ["utah", "Utah", [
    ["Alta", "UT", 40.588, -111.638, 2900], ["Snowbird", "UT", 40.581, -111.656, 2900], ["Park City", "UT", 40.651, -111.508, 2500],
    ["Deer Valley", "UT", 40.624, -111.488, 2550], ["Snowbasin", "UT", 41.216, -111.857, 2350], ["Brian Head", "UT", 37.702, -112.85, 3050],
  ]],
  ["colorado", "Colorado", [
    ["Steamboat", "CO", 40.457, -106.805, 2800], ["Winter Park", "CO", 39.887, -105.762, 3050], ["Vail", "CO", 39.606, -106.355, 3050],
    ["Breckenridge", "CO", 39.48, -106.067, 3250], ["Aspen Snowmass", "CO", 39.209, -106.95, 3100], ["Telluride", "CO", 37.937, -107.846, 3250],
    ["Wolf Creek", "CO", 37.475, -106.793, 3300],
  ]],
  ["southwest", "Southwest", [["Taos", "NM", 36.596, -105.454, 3250], ["Arizona Snowbowl", "AZ", 35.33, -111.71, 3000]]],
  ["midwest", "Upper Midwest", [["Lutsen", "MN", 47.663, -90.715, 450], ["Mount Bohemia", "MI", 47.39, -88.02, 350], ["Boyne Mountain", "MI", 45.165, -84.93, 300]]],
  ["newengland", "New England", [
    ["Jay Peak", "VT", 44.937, -72.505, 900], ["Stowe", "VT", 44.53, -72.78, 950], ["Killington", "VT", 43.62, -72.8, 950],
    ["Stratton", "VT", 43.11, -72.906, 900], ["Sugarloaf", "ME", 45.031, -70.313, 950], ["Sunday River", "ME", 44.473, -70.857, 700],
    ["Loon", "NH", 44.036, -71.621, 800], ["Wachusett", "MA", 42.503, -71.887, 500],
  ]],
  ["newyork", "New York", [["Whiteface", "NY", 44.366, -73.903, 950], ["Gore", "NY", 43.67, -74.0, 750], ["Holiday Valley", "NY", 42.264, -78.67, 550]]],
  ["midatlantic", "Mid-Atlantic", [
    ["Snowshoe", "WV", 38.408, -79.994, 1400], ["Seven Springs", "PA", 40.023, -79.297, 850], ["Blue Mountain", "PA", 40.81, -75.51, 400],
    ["Wintergreen", "VA", 37.92, -78.94, 1050],
  ]],
];
const MODELS = ["ecmwf_ifs025", "gfs_seamless", "gem_seamless"];

const r1 = (x) => Math.round(x * 10) / 10;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, type = "json", tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: type === "json" ? "application/geo+json, application/json" : "*/*" } });
      if (!r.ok) throw Error(`${r.status} ${url}`);
      return type === "json" ? r.json() : type === "text" ? r.text() : r;
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(5000 * i);
    }
  }
}

/* ---- Resort snowfall ---- */
async function resorts() {
  const list = REGIONS.flatMap(([key, , rs]) => rs.map(([name, state, lat, lon, elev]) => ({ region: key, name, state, lat, lon, elev })));
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  for (const [k, v] of Object.entries({
    latitude: list.map((x) => x.lat).join(","),
    longitude: list.map((x) => x.lon).join(","),
    elevation: list.map((x) => x.elev).join(","),
    daily: "snowfall_sum,rain_sum",
    models: MODELS.join(","),
    precipitation_unit: "inch",
    timezone: TZ,
    forecast_days: DAYS,
  }))
    u.searchParams.set(k, v);
  const j = await get(u.href);
  const arr = Array.isArray(j) ? j : [j];
  if (arr.length !== list.length) throw Error(`Open-Meteo returned ${arr.length} of ${list.length} places`);
  const dates = arr[0].daily.time;
  return {
    dates,
    resorts: list.map((p, i) => {
      const d = arr[i].daily;
      // Snowfall units follow the response's daily_units (cm or inch); convert to inches.
      const units = arr[i].daily_units || {};
      const perModel = MODELS.map((m) => {
        const f = /cm/.test(units[`snowfall_sum_${m}`] || "cm") ? 1 / 2.54 : 1;
        return d[`snowfall_sum_${m}`]?.map((v) => (Number.isFinite(v) ? v * f : null));
      }).filter((s) => s && s.some((v) => v !== null));
      const rainModel = MODELS.map((m) => d[`rain_sum_${m}`]).filter((s) => s && s.some(Number.isFinite));
      if (!perModel.length) return { ...p, days: null };
      const mean = (series, k) => {
        const v = series.map((s) => s[k]).filter(Number.isFinite);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
      };
      const days = dates.map((_, k) => r1(mean(perModel, k)));
      const totals = perModel.map((s) => s.reduce((a, b) => a + (b || 0), 0));
      const rain = dates.map((_, k) => Math.round(mean(rainModel, k) * 100) / 100);
      return { ...p, days, rain, total: r1(days.reduce((a, b) => a + b, 0)), low: r1(Math.min(...totals)), high: r1(Math.max(...totals)), rainTotal: r1(rain.reduce((a, b) => a + b, 0)), models: perModel.length };
    }),
  };
}

/* ---- Written outlook ---- */
const DOW = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
const span = (dates, a, b) => (a === b ? DOW(dates[a]) : `${DOW(dates[a])}–${DOW(dates[b])}`);
const inch = (x) => `${Math.round(x)}″`;
function level(top) {
  return top >= 24 ? ["big", "Big storm"] : top >= 12 ? ["solid", "Solid snow"] : top >= 4 ? ["light", "Light snow"] : ["quiet", "Little or no snow"];
}
/* The 1–3 day stretch that holds the most snow, summed over the region's resorts. */
function peak(dates, rs) {
  const sum = dates.map((_, k) => rs.reduce((a, r) => a + (r.days?.[k] || 0), 0));
  let best = null;
  for (let a = 0; a < dates.length; a++)
    for (let b = a; b < Math.min(dates.length, a + 3); b++) {
      const s = sum.slice(a, b + 1).reduce((x, y) => x + y, 0);
      // A longer stretch must add at least a quarter more snow to win.
      if (!best || s > best.s * (b - a > best.b - best.a ? 1.25 : 1)) best = { a, b, s };
    }
  return best && best.s > 0.5 ? best : null;
}
function outlook(dates, all) {
  const regions = REGIONS.map(([key, name]) => {
    const rs = all.filter((r) => r.region === key && r.days).sort((a, b) => b.total - a.total);
    if (!rs.length) return { key, name, level: "quiet", label: "No data", text: "Forecast unavailable this run.", top: [] };
    const top = rs[0].total;
    const [lv, label] = level(top);
    const pk = peak(dates, rs);
    const leaders = rs.filter((r) => r.total >= Math.max(1, top * 0.6)).slice(0, 3);
    const wet = rs.filter((r) => r.rainTotal >= 0.75).sort((a, b) => b.rainTotal - a.rainTotal);
    let text;
    if (top < 1) text = "Dry or nearly dry at the ski areas all week.";
    else {
      text = `${pk ? `Most of it falls ${span(dates, pk.a, pk.b)}. ` : ""}${leaders.map((r) => `${r.name} ${inch(r.total)}`).join(", ")} over 7 days`;
      if (rs[0].high - rs[0].low >= Math.max(6, top * 0.5)) text += ` (models range ${inch(rs[0].low)}–${inch(rs[0].high)} at ${rs[0].name})`;
      text += ".";
    }
    if (wet.length) {
      const w = wet[0];
      const k = w.rain.indexOf(Math.max(...w.rain));
      text += ` Rain is likely too: up to ${w.rainTotal.toFixed(1)}″ at ${w.name}, heaviest ${DOW(dates[k])}.`;
    }
    return { key, name, level: lv, label, text, max: top, top: rs.slice(0, 3).map((r) => ({ name: r.name, state: r.state, total: r.total })) };
  });
  const ranked = [...regions].filter((r) => r.max >= 1).sort((a, b) => b.max - a.max);
  let headline;
  if (!ranked.length) headline = "A quiet week: little or no snow at US ski areas over the next 7 days.";
  else {
    const [a, b] = ranked;
    headline = `${a.label === "Big storm" ? "Biggest storm" : "Most snow"}: ${a.name}, up to ${inch(a.max)} at ${a.top[0].name}.`;
    if (b && b.max >= 4) headline += ` Next: ${b.name}, up to ${inch(b.max)} at ${b.top[0].name}.`;
  }
  return { headline, regions };
}

/* ---- WPC forecaster text ---- */
/* NWS API first (type codes differ by office, so look the code up), then WPC's own page. */
let wnhTypes = null;
async function product(code) {
  try {
    if (!wnhTypes) {
      const t = await get("https://api.weather.gov/products/locations/KWNH/types");
      wnhTypes = (t["@graph"] || []).map((x) => x.productCode);
      console.log("KWNH product types:", wnhTypes.join(" "));
    }
    const try1 = [code, code.slice(0, 3)].filter((c) => wnhTypes.includes(c));
    for (const c of try1) {
      const list = await get(`https://api.weather.gov/products/types/${c}/locations/KWNH`);
      for (const item of (list["@graph"] || []).slice(0, 6)) {
        const p = await get(`https://api.weather.gov/products/${item.id}`);
        if (new RegExp(code.slice(3), "i").test(p.productText?.slice(0, 200) || "") || c === code) return { text: p.productText || "", issued: p.issuanceTime };
      }
    }
    throw Error(`No ${code} in the NWS API`);
  } catch (e) {
    console.log(e.message, "- trying the WPC page");
    const html = await get(`https://www.wpc.ncep.noaa.gov/discussions/hpcdiscussions.php?disc=${code.toLowerCase()}&fmt=reg`, "text");
    const pre = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
    if (!pre) throw Error(`No ${code} text on the WPC page`);
    const text = pre[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    const m = text.match(/(\d{3,4}) (AM|PM) (E[SD]T) \w{3} (\w{3}) (\d{1,2}) (\d{4})/);
    let issued = null;
    if (m) {
      const hh = m[1].padStart(4, "0");
      issued = new Date(`${m[4]} ${m[5]} ${m[6]} ${(+hh.slice(0, 2) % 12) + (m[2] === "PM" ? 12 : 0)}:${hh.slice(2)} ${m[3] === "EDT" ? "GMT-0400" : "GMT-0500"}`).toISOString();
    }
    return { text, issued };
  }
}
const clean = (s) => s.replace(/\s+/g, " ").replace(/\.\.\.$/, "").trim();
function headlines(text) {
  // WPC discussions open with "...Heavy snow for the Cascades..." headlines.
  return [...text.matchAll(/^\s*\.\.\.([\s\S]+?)\.\.\.\s*$/gm)].map((m) => clean(m[1])).filter((s) => s.length > 15 && s.length < 300 && s.split(" ").length >= 6).slice(0, 8);
}
function snowSentences(text, n) {
  // Skip the product header: start at the first "...headline..." line when there is one.
  const h = text.search(/^\s*\.\.\./m);
  if (h > 0) text = text.slice(h);
  // Leave out the "...headline..." lines (shown separately) and the product header.
  const body = text.replace(/^\s*\.\.\.[\s\S]+?\.\.\.\s*$/gm, " ").replace(/\n(?!\n)/g, " ").replace(/\s+/g, " ");
  return (body.match(/[^.!?]+[.!?]/g) || [])
    .map((s) => s.trim())
    .filter((s) => /^[A-Z]/.test(s) && /snow|blizzard|winter storm/i.test(s) && s.length > 40 && s.length < 400 && !/\bAlaska\b|\bHawaii\b/i.test(s))
    .slice(0, n);
}
async function wpc() {
  const short = await product("PMDSPD");
  let ext = null;
  try {
    ext = await product("PMDEPD");
  } catch (e) {
    console.log("Extended discussion unavailable:", e.message);
  }
  return {
    short: { issued: short.issued, headlines: headlines(short.text), snow: snowSentences(short.text, 4), url: "https://www.wpc.ncep.noaa.gov/discussions/hpcdiscussions.php?disc=pmdspd" },
    extended: ext ? { issued: ext.issued, headlines: headlines(ext.text), snow: snowSentences(ext.text, 4), url: "https://www.wpc.ncep.noaa.gov/discussions/hpcdiscussions.php?disc=pmdepd" } : prev?.wpc?.extended || null,
  };
}

/* ---- WPC map images: keep only the ones that answer with an image ---- */
const W = "https://www.wpc.ncep.noaa.gov";
const MAPS = [
  { id: "snow1", group: "Snow ≥ 4″ odds", label: "Day 1", alts: [`${W}/wwd/day1_psnow_gt_04_conus.gif`, `${W}/wwd/day1_psnow_gt_04.gif`] },
  { id: "snow2", group: "Snow ≥ 4″ odds", label: "Day 2", alts: [`${W}/wwd/day2_psnow_gt_04_conus.gif`, `${W}/wwd/day2_psnow_gt_04.gif`] },
  { id: "snow3", group: "Snow ≥ 4″ odds", label: "Day 3", alts: [`${W}/wwd/day3_psnow_gt_04_conus.gif`, `${W}/wwd/day3_psnow_gt_04.gif`] },
  { id: "qpf7", group: "Precipitation", label: "7-day total", alts: [`${W}/qpf/p168i.gif`] },
  { id: "qpf13", group: "Precipitation", label: "Days 1–3", alts: [`${W}/qpf/d13_fill.gif`, `${W}/qpf/fill_d13.gif`] },
  { id: "chart1", group: "Forecast chart", label: "Day 1", alts: [`${W}/noaa/noaad1.gif`] },
  { id: "chart2", group: "Forecast chart", label: "Day 2", alts: [`${W}/noaa/noaad2.gif`] },
  { id: "chart3", group: "Forecast chart", label: "Day 3", alts: [`${W}/noaa/noaad3.gif`] },
];
async function maps() {
  const okUrl = async (u) => {
    try {
      const r = await fetch(u, { headers: { "User-Agent": UA } });
      const ok = r.ok && /^image\//.test(r.headers.get("content-type") || "");
      await r.body?.cancel();
      return ok;
    } catch {
      return false;
    }
  };
  const found = [];
  for (const m of MAPS) {
    for (const u of m.alts)
      if (await okUrl(u)) {
        found.push({ id: m.id, group: m.group, label: m.label, url: u });
        break;
      }
    if (!found.some((f) => f.id === m.id)) console.log(`Map not found: ${m.id}`);
  }
  return found;
}

/* ---- Season-to-date snow from the mountains' own reports, via SnowSeekers (BC ski areas) ---- */
/* SnowSeekers draws each area's report as a chart whose numbers (cm) sit in the page's HTML. */
const CAT_REPORTS = {
  "Revelstoke (upper)": "revelstoke-mountain-resort", "Kicking Horse": "kicking-horse-mountain-resort",
  "Shames Mountain": "shames-mountain", "Hudson Bay Mountain": "hudson-bay-mountain-resort",
  "Big White": "big-white-ski-resort", "Silver Star": "silverstar-mountain-resort", "Whitewater": "whitewater-ski-resort",
};
async function catReports() {
  const out = {};
  for (const [name, slug] of Object.entries(CAT_REPORTS)) {
    const url = `https://www.snowseekers.ca/destination/${slug}`;
    try {
      const h = (await get(url, "text")).replace(/&quot;/g, '"');
      const val = (series) => {
        const m = h.match(new RegExp(`"name":"${series}"[^}]*?"data":\\[([^\\]]*)\\]`));
        const v = m ? parseFloat(m[1]) : NaN;
        return Number.isFinite(v) ? v : null;
      };
      const when = h.match(/reported\s+(\w{3}, \d\d\/\d\d\/\d{4} - \d\d:\d\d)/)?.[1] || null;
      const r = { url, reported: when, seasonCm: val("SnowfallYTD"), baseCm: val("SnowfallBase"), d24Cm: val("24Hr"), d7Cm: val("7Day") };
      out[name] = r.seasonCm === null && r.baseCm === null ? { url, reported: null } : r;
    } catch (e) {
      console.log(`Cat report ${name}: ${e.message}`);
    }
    await sleep(500);
  }
  return out;
}

/* ---- Run ---- */
const warnings = [];
let snow = null,
  text = null,
  imgs = null;
try {
  snow = await resorts();
} catch (e) {
  console.error("Resort snowfall:", e.message);
  warnings.push("Resort snowfall could not be refreshed" + (prev ? " (showing previous)" : ""));
}
try {
  text = await wpc();
} catch (e) {
  console.error("WPC:", e.message);
  warnings.push("WPC discussion unavailable" + (prev?.wpc ? " (showing previous)" : ""));
}
let cat = {};
try {
  cat = await catReports();
} catch (e) {
  console.error("Cat reports:", e.message);
}
try {
  imgs = await maps();
} catch (e) {
  console.error("Maps:", e.message);
}
if (!snow && !prev) throw Error("No resort data and no previous file");
const dates = snow?.dates || prev.dates;
const all = snow?.resorts || prev.resorts;
const output = {
  generatedAt: snow ? new Date().toISOString() : prev.generatedAt,
  checkedAt: new Date().toISOString(),
  dates,
  ...outlook(dates, all),
  resorts: all,
  wpc: text || prev?.wpc || null,
  maps: imgs?.length ? imgs : prev?.maps || [],
  // A report that could not be read this run keeps the previous one.
  catReports: Object.fromEntries(Object.keys(CAT_REPORTS).map((n) => [n, cat[n] || prev?.catReports?.[n] || null])),
  method: "Mean of ECMWF, GFS and GEM daily snowfall from Open-Meteo at each ski area's mid-mountain elevation; low/high are the lowest and highest model.",
  warnings,
};
writeFileSync(out, JSON.stringify(output) + "\n");
console.log(output.headline);
for (const r of output.regions) console.log(`${r.name} [${r.label}] ${r.text}`);
console.log("WPC headlines:", output.wpc?.short?.headlines);
console.log("Cat reports:", JSON.stringify(output.catReports));
console.log("Maps:", output.maps.map((m) => m.id).join(", "));
if (warnings.length) console.log("Warnings:", warnings.join("; "));
