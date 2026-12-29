/* Insights: storm totals with model ranges, likely outcomes, and the synoptic pattern
   (troughs, ridges, surface highs and lows, fronts) for one forecast point.
   Sources: NWS gridded forecast (official totals), Open-Meteo deterministic models (GFS, ECMWF, GEM, ICON)
   and ensembles (GEFS, ECMWF ENS, GEM ENS), and the NWS Area Forecast Discussion. Classic script: globals. */

(() => {
const INS_MODELS = [
  ["GFS", "gfs_seamless"],
  ["ECMWF", "ecmwf_ifs025"],
  ["GEM", "gem_seamless"],
  ["ICON", "icon_seamless"],
];
const INS_ENS = ["ncep_gefs025", "ecmwf_ifs025_ensemble", "gem_global_ensemble"];
const INS_ENS_NAMES = { ncep_gefs025: "GEFS", ecmwf_ifs025_ensemble: "ECMWF ENS", gem_global_ensemble: "GEM ENS" };
const insCache = new Map();
/* What kind of place Insights is describing: "utah" (Wasatch), "ne" (New England) or "other" (a searched place). */
let insRegional = null;
let insKind = "utah",
  insHigh = true,
  insEvents = [],
  insTrend = null,
  insStoryLevels = [];
const CONF_WORD = { high: "High", moderate: "Moderate", low: "Low" };
const H = 3600000;

function insFetch(p) {
  const key = `${p[0]},${p[1]}`;
  const hit = insCache.get(key);
  if (hit && Date.now() - hit.time < 10 * 60000) return hit.promise;
  const det = new URL("https://api.open-meteo.com/v1/forecast");
  Object.entries({
    latitude: p[0],
    longitude: p[1],
    hourly:
      "precipitation,snowfall,temperature_2m,pressure_msl,wind_direction_10m,wind_speed_10m,wind_direction_700hPa,wind_speed_700hPa,temperature_700hPa,temperature_850hPa,geopotential_height_500hPa",
    models: INS_MODELS.map((m) => m[1]).join(","),
    forecast_hours: 240,
    past_hours: 6,
    timezone: "UTC",
    precipitation_unit: "inch",
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
  }).forEach(([k, v]) => det.searchParams.set(k, v));
  const ens = new URL("https://ensemble-api.open-meteo.com/v1/ensemble");
  Object.entries({
    latitude: p[0],
    longitude: p[1],
    hourly: "precipitation,snowfall",
    models: INS_ENS.join(","),
    forecast_hours: 240,
    past_hours: 6,
    timezone: "UTC",
    precipitation_unit: "inch",
  }).forEach(([k, v]) => ens.searchParams.set(k, v));
  // Yesterday's runs for the same hours, to say whether totals are trending up or down.
  const prev = new URL("https://previous-runs-api.open-meteo.com/v1/forecast");
  Object.entries({
    latitude: p[0],
    longitude: p[1],
    hourly: "precipitation_previous_day1",
    models: INS_MODELS.map((m) => m[1]).join(","),
    forecast_days: 10,
    past_days: 1,
    timezone: "UTC",
    precipitation_unit: "inch",
  }).forEach(([k, v]) => prev.searchParams.set(k, v));
  // Steering winds and moisture, for where a storm comes from and what kind it is.
  const air = new URL("https://api.open-meteo.com/v1/forecast");
  Object.entries({
    latitude: p[0],
    longitude: p[1],
    hourly: "wind_direction_500hPa,wind_speed_500hPa,total_column_integrated_water_vapour",
    models: "gfs_seamless,ecmwf_ifs025",
    forecast_hours: 240,
    past_hours: 6,
    timezone: "UTC",
    wind_speed_unit: "mph",
  }).forEach(([k, v]) => air.searchParams.set(k, v));
  const promise = Promise.allSettled([
    getJSON(det.toString()),
    getJSON(ens.toString()),
    mountainPoint(p),
    insAFD(p),
    getJSON(prev.toString()),
    getJSON(air.toString()),
  ]).then(([d, e, n, a, pr, ai]) => ({
    air: ai.status === "fulfilled" ? ai.value : null,
    det: d.status === "fulfilled" ? d.value : null,
    ens: e.status === "fulfilled" ? e.value : null,
    nws: n.status === "fulfilled" ? n.value : null,
    afd: a.status === "fulfilled" ? a.value : null,
    prev: pr.status === "fulfilled" ? pr.value : null,
  }));
  insCache.set(key, { time: Date.now(), promise });
  return promise;
}

async function insAFD(p) {
  const point = await pointMeta(p);
  const code = point.cwa || point.gridId;
  if (!/^[A-Z]{3}$/.test(code)) throw Error("No office");
  let entry = afdCache.get(code);
  if (!entry || Date.now() - entry.time > 600000) {
    entry = {
      time: Date.now(),
      promise: (async () => {
        const list = await getJSON(`https://api.weather.gov/products/types/AFD/locations/${code}`);
        const latest = [...(list["@graph"] || [])].sort((a, b) => Date.parse(b.issuanceTime) - Date.parse(a.issuanceTime))[0];
        if (!latest?.["@id"]?.startsWith("https://api.weather.gov/products/")) throw Error("No discussion");
        return getJSON(latest["@id"]);
      })(),
    };
    afdCache.set(code, entry);
  }
  return { code, afd: await entry.promise };
}

/* ---------- regional view: storm track, model differences, and the big pattern ---------- */
/* A transect of mountain points across the region (name, lat, lon, elevation m), plus points along one latitude
   for the upper-air pattern (west of us, over us, east of us). The high-resolution HRRR comes along too; it only
   reaches about 48 hours out. */
const TRACK_PTS = {
  utah: [
    ["Sun Valley, Idaho", 43.69, -114.35, 2300],
    ["the Tetons", 43.59, -110.83, 2500],
    ["far northern Utah", 41.92, -111.56, 2400],
    ["the northern Wasatch", 41.22, -111.86, 2300],
    ["the Cottonwoods", 40.59, -111.64, 2800],
    ["the Park City side", 40.64, -111.52, 2500],
    ["the Uintas", 40.72, -110.95, 2900],
    ["central Utah", 39.45, -111.35, 2700],
    ["southern Utah", 37.69, -112.85, 2900],
    ["western Colorado", 39.6, -106.4, 3000],
  ],
  ne: [
    ["northern New York", 44.3, -74.0, 600],
    ["northern Vermont", 44.94, -72.5, 700],
    ["southern Vermont", 43.1, -72.9, 700],
    ["the White Mountains", 44.27, -71.3, 800],
    ["western Maine", 44.9, -70.3, 600],
    ["the Berkshires", 42.4, -73.2, 500],
    ["the Boston area", 42.36, -71.06, 20],
    ["Cape Cod", 41.7, -70.0, 10],
    ["coastal Maine", 43.9, -69.8, 20],
  ],
};
const PATTERN_PTS = { utah: [[40, -125], [40, -111.5], [40, -98]], ne: [[42, -88], [42, -72], [42, -56]] };
const TRACK_MODELS = [...INS_MODELS, ["HRRR", "ncep_hrrr_conus"]];
const regionalCache = new Map(),
  pmdCache = new Map();
function regionalFetch(section) {
  const key = section === "ne" ? "ne" : "utah";
  const hit = regionalCache.get(key);
  if (hit && Date.now() - hit.time < 10 * 60000) return hit.promise;
  // Kept for 20 minutes in this browser: the transect is the same for every place in the region.
  const lsKey = `ww-regional-${key}`;
  try {
    const saved = JSON.parse(localStorage.getItem(lsKey) || "null");
    if (saved && Date.now() - saved.time < 20 * 60000 && saved.data?.track?.length) {
      const promise = Promise.resolve(saved.data);
      regionalCache.set(key, { time: saved.time, promise });
      return promise;
    }
  } catch {}
  const url = (pts, hourly, models) => {
    const u = new URL("https://api.open-meteo.com/v1/forecast");
    Object.entries({
      latitude: pts.map((q) => q[0]).join(","),
      longitude: pts.map((q) => q[1]).join(","),
      ...(pts.every((q) => q[2] != null) ? { elevation: pts.map((q) => q[2]).join(",") } : {}),
      hourly,
      models: models.map((m) => m[1]).join(","),
      forecast_hours: 240,
      past_hours: 6,
      timezone: "UTC",
      precipitation_unit: "inch",
      wind_speed_unit: "mph",
    }).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.toString();
  };
  // Open-Meteo answers 429 when a burst of requests lands at once: wait and try once more.
  const get = (u) => getJSON(u).catch((e) => (String(e.message) === "429" ? new Promise((r) => setTimeout(r, 2500)).then(() => getJSON(u)) : Promise.reject(e)));
  const arr = (j) => (Array.isArray(j) ? j : [j]);
  const promise = Promise.all([
    get(url(TRACK_PTS[key].map((q) => [q[1], q[2], q[3]]), "precipitation,geopotential_height_500hPa", TRACK_MODELS)),
    get(url(PATTERN_PTS[key].map((q) => [q[0], q[1], null]), "geopotential_height_500hPa,wind_direction_500hPa,wind_speed_500hPa", INS_MODELS)),
  ]).then(([t, p]) => {
    const data = { key, track: arr(t), pattern: arr(p) };
    try {
      localStorage.setItem(lsKey, JSON.stringify({ time: Date.now(), data }));
    } catch {}
    return data;
  });
  regionalCache.set(key, { time: Date.now(), promise });
  promise.catch(() => regionalCache.delete(key));
  return promise;
}
/* The National Blend of Models at this place (the starting point for NWS forecasts): hourly water and snowfall,
   at the summit for a ski area so it matches the story's numbers. */
function nbmFetch(lat, lon, elevFt) {
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  Object.entries({
    latitude: lat,
    longitude: lon,
    ...(Number.isFinite(elevFt) ? { elevation: Math.round(elevFt / 3.28084) } : {}),
    hourly: "precipitation,snowfall",
    models: "ncep_nbm_conus",
    forecast_hours: 240,
    past_hours: 6,
    timezone: "UTC",
    precipitation_unit: "inch",
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  return getJSON(u.toString());
}
/* NBM water and snow over a storm window, and how much of the window it covers. */
function nbmWindow(j, a, b) {
  const t = (j?.hourly?.time || []).map(insT),
    p = j?.hourly?.precipitation_ncep_nbm_conus || j?.hourly?.precipitation || [],
    sn = j?.hourly?.snowfall_ncep_nbm_conus || j?.hourly?.snowfall || [];
  let liq = 0,
    snow = 0,
    n = 0;
  for (let i = 0; i < t.length; i++)
    if (t[i] >= a && t[i] < b && Number.isFinite(p[i])) {
      liq += p[i];
      snow += Number.isFinite(sn[i]) ? sn[i] : 0;
      n++;
    }
  const hours = Math.max(1, Math.round((b - a) / H));
  return n >= 3 ? { liq, snow, cover: n / hours } : null;
}
/* The Climate Prediction Center's 6–10 / 8–14 day discussion (PMD MRD). */
function pmdFetch(loc = "MRD") {
  const hit = pmdCache.get(loc);
  if (hit && Date.now() - hit.time < 30 * 60000) return hit.promise;
  const promise = (async () => {
    const list = await getJSON(`https://api.weather.gov/products/types/PMD/locations/${loc}`);
    const latest = [...(list["@graph"] || [])].sort((a, b) => Date.parse(b.issuanceTime) - Date.parse(a.issuanceTime))[0];
    if (!latest?.["@id"]?.startsWith("https://api.weather.gov/products/")) throw Error("No discussion");
    return (await getJSON(latest["@id"])).productText || "";
  })();
  pmdCache.set(loc, { time: Date.now(), promise });
  promise.catch(() => pmdCache.delete(loc));
  return promise;
}
const zMeters = (v) => (Number.isFinite(v) ? (v > 8000 ? v / 3.28084 : v) : null);
/* Per storm: water at each transect point by model, each model's heaviest point and core position, its deepest
   500 mb height near us, and the HRRR's total here over the part of the storm it reaches. */
function stormTrack(reg, home, a, b) {
  if (!reg?.track?.length) return null;
  const names = TRACK_PTS[reg.key];
  const hourIdx = (j) => (j?.hourly?.time || []).map(insT);
  const tot = (j, id, v = "precipitation") => {
    const t = hourIdx(j),
      vals = j?.hourly?.[`${v}_${id}`] || [];
    let s = 0,
      n = 0,
      last = null;
    for (let i = 0; i < t.length; i++) if (t[i] >= a && t[i] < b && Number.isFinite(vals[i])) (s += vals[i]), n++, (last = t[i] + H);
    return n ? { s, n, last } : null;
  };
  const hours = Math.round((b - a) / H);
  const regions = reg.track.map((j, k) => {
    const byModel = {};
    for (const [nm, id] of INS_MODELS) {
      const r = tot(j, id);
      if (r && r.n >= hours * 0.9) byModel[nm] = r.s;
    }
    return { name: names[k][0], lat: names[k][1], lon: names[k][2], byModel, liq: mean(Object.values(byModel)) };
  });
  const dist = (r) => Math.hypot(r.lat - home.lat, (r.lon - home.lon) * Math.cos((home.lat * Math.PI) / 180));
  const near = reg.track[regions.indexOf([...regions].sort((x, y) => dist(x) - dist(y))[0])];
  const models = INS_MODELS.map(([nm, id]) => {
    const rs = regions.filter((r) => Number.isFinite(r.byModel[nm])).map((r) => ({ ...r, liq: r.byModel[nm] }));
    if (!rs.length) return null;
    const top = [...rs].sort((x, y) => y.liq - x.liq)[0];
    const max = top.liq,
      core = rs.filter((r) => r.liq >= 0.4 * max),
      w = core.map((r) => r.liq * r.liq),
      W = w.reduce((x, y) => x + y, 0) || 1;
    const t = hourIdx(near),
      z = near?.hourly?.[`geopotential_height_500hPa_${id}`] || [];
    let zMin = null;
    for (let i = 0; i < t.length; i++) if (t[i] >= a - 6 * H && t[i] < b + 6 * H && zMeters(z[i]) != null) zMin = zMin == null ? zMeters(z[i]) : Math.min(zMin, zMeters(z[i]));
    const mine = regions[reg.track.indexOf(near)]?.byModel?.[nm];
    return { name: nm, liq: Number.isFinite(mine) ? mine : null, top: max >= 0.1 ? top.name : null, cLat: core.reduce((x, r, i) => x + r.lat * w[i], 0) / W, cLon: core.reduce((x, r, i) => x + r.lon * w[i], 0) / W, zMin };
  }).filter(Boolean);
  const hr = tot(near, "ncep_hrrr_conus");
  const hrrr = hr && hr.n >= 3 ? { liq: hr.s, cover: hr.n / Math.max(1, hours), throughMs: hr.last } : null;
  return { home, regions, models, hrrr };
}
/* The pattern by local day for 10 days: ridge or trough overhead from the bend in 500 mb heights across three
   points along our latitude, otherwise the flow direction and speed over us. */
function patternRegimes(reg, section) {
  const P = reg?.pattern;
  if (!P || P.length < 3) return null;
  const zone = regionZone(section),
    now = Date.now();
  const t = (P[1].hourly?.time || []).map(insT);
  const zAvg = (j, i) => mean(INS_MODELS.map(([, id]) => zMeters(j.hourly?.[`geopotential_height_500hPa_${id}`]?.[i])));
  const days = new Map();
  t.forEach((ms, i) => {
    if (ms < now || ms > now + 10 * 24 * H) return;
    const k = new Date(ms).toLocaleDateString("en-CA", { timeZone: zone });
    const d = days.get(k) || { k, ms, W: [], C: [], E: [], dir: [], spd: [] };
    d.W.push(zAvg(P[0], i));
    d.C.push(zAvg(P[1], i));
    d.E.push(zAvg(P[2], i));
    d.dir.push(circMean(INS_MODELS.map(([, id]) => P[1].hourly?.[`wind_direction_500hPa_${id}`]?.[i])));
    d.spd.push(mean(INS_MODELS.map(([, id]) => P[1].hourly?.[`wind_speed_500hPa_${id}`]?.[i])));
    days.set(k, d);
  });
  const list = [...days.values()].filter((d) => d.C.filter(Number.isFinite).length >= 12);
  const cls = list.map((d) => {
    const W = mean(d.W),
      C = mean(d.C),
      E = mean(d.E),
      dir = circMean(d.dir),
      spd = mean(d.spd);
    const curv = C - (W + E) / 2;
    // Southwest flow between a trough to the west and a ridge to the east is the wet side of the pattern, not high
    // pressure overhead, even though heights bend like a ridge.
    const c =
      C - W >= 40 && dir != null && dir >= 190 && dir <= 255 && spd >= 25 ? "sw" : curv >= 40 ? "ridge" : curv <= -40 ? "trough" : W - C >= 40 && dir != null && dir >= 280 && dir <= 350 ? "nw" : dir != null && dir >= 190 && dir <= 255 ? "sw" : spd >= 70 ? "fast" : dir != null && dir > 255 && dir < 350 && W - C >= 20 ? "nw" : "zonal";
    return { ms: d.ms, cls: c };
  });
  const regimes = [];
  for (const d of cls) {
    const r = regimes[regimes.length - 1];
    if (r && r.cls === d.cls) r.toMs = d.ms;
    else regimes.push({ cls: d.cls, fromMs: d.ms, toMs: d.ms });
  }
  // Troughs passing over us: 500 mb height dips of 50 m+ (model average).
  const zc = t.map((ms, i) => (ms >= now && ms <= now + 10 * 24 * H ? zAvg(P[1], i) : null));
  const tt = t.filter((ms, i) => zc[i] != null),
    zz = zc.filter((v) => v != null);
  const troughs = zz.length > 48 ? extrema(tt, zz, 50, 30, "min").length : 0;
  return { regimes, troughs, ridgeDays: cls.filter((d) => d.cls === "ridge").length };
}

/* ---------- series helpers ---------- */
const insT = (s) => Date.parse(s + "Z");
const mean = (a) => {
  const v = a.filter(Number.isFinite);
  return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
};
function quantile(sorted, q) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q,
    lo = Math.floor(i),
    hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
function series(det, v) {
  return INS_MODELS.map(([name, id]) => ({ name, values: det.hourly[`${v}_${id}`] || [] })).filter((s) =>
    s.values.some(Number.isFinite),
  );
}
function meanSeries(det, v) {
  const ss = series(det, v);
  return det.hourly.time.map((_, i) => mean(ss.map((s) => s.values[i])));
}
function circMean(dirs) {
  const v = dirs.filter(Number.isFinite);
  if (!v.length) return null;
  const x = mean(v.map((d) => Math.cos((d * Math.PI) / 180))),
    y = mean(v.map((d) => Math.sin((d * Math.PI) / 180)));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass = (d) => (d == null ? "–" : COMPASS[Math.round(d / 22.5) % 16]);
const fToC = (f) => ((f - 32) * 5) / 9;

function insWhen(ms, section, withDay = true) {
  const d = new Date(ms);
  const zone = regionZone(section);
  const day = d.toLocaleDateString("en-US", { weekday: "short", timeZone: zone });
  const hr = d.toLocaleTimeString("en-US", { hour: "numeric", timeZone: zone }).replace(" ", "").toLowerCase();
  return withDay ? `${day} ${hr}` : hr;
}
function partOfDay(ms, section) {
  const zone = regionZone(section);
  const d = new Date(ms);
  const day = d.toLocaleDateString("en-US", { weekday: "short", timeZone: zone });
  const h = +d.toLocaleTimeString("en-US", { hour: "numeric", hour12: false, timeZone: zone }) % 24;
  const part = h < 5 ? "early" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 21 ? "evening" : "night";
  const key = (x) => new Date(x).toLocaleDateString("en-CA", { timeZone: zone });
  const days = Math.round((Date.parse(key(ms)) - Date.parse(key(Date.now()))) / 86400000);
  if (days === 0) return part === "night" ? "tonight" : part === "early" ? "early today" : `this ${part}`;
  const label = days >= 7 ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: zone }) : day;
  return part === "early" ? `early ${label}` : `${label} ${part}`;
}

/* ---------- storms ---------- */
function findStorms(det) {
  const t = det.hourly.time.map(insT),
    pr = meanSeries(det, "precipitation"),
    now = Date.now();
  const wet = pr.map((v) => (v || 0) >= 0.004);
  const storms = [];
  let cur = null,
    dry = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < now - 6 * H) continue;
    if (wet[i]) {
      if (!cur) cur = { a: i, b: i };
      cur.b = i;
      dry = 0;
    } else if (cur && ++dry > 12) {
      storms.push(cur);
      cur = null;
      dry = 0;
    }
  }
  if (cur) storms.push(cur);
  // Split back-to-back storms at a lull: 6+ hours of light or no precipitation (under 0.01″/h) with at
  // least 0.10″ of liquid on each side. Without this, a trickle between two systems merges them into one.
  const sum = (x, y) => pr.slice(x, y).reduce((p, q) => p + (q || 0), 0);
  const split = [];
  for (const s of storms) {
    let from = s.a,
      i = s.a;
    while (i <= s.b) {
      if ((pr[i] || 0) >= 0.01) {
        i++;
        continue;
      }
      let j = i;
      while (j <= s.b && (pr[j] || 0) < 0.01) j++;
      if (j - i >= 6 && i > from && sum(from, i) >= 0.1 && sum(j, s.b + 1) >= 0.1) {
        split.push({ a: from, b: i - 1 });
        from = j;
      }
      i = j;
    }
    split.push({ a: from, b: s.b });
  }
  const found = split.map((s) => ({ ...s, start: t[s.a], end: t[s.b] + H, total: pr.slice(s.a, s.b + 1).reduce((x, y) => x + (y || 0), 0) }));
  // Merge storms the model average splits but one model keeps going between (0.15″+ of water in a gap of
  // 36 hours or less): forecasters treat those as one storm, and the story shouldn't call that gap dry.
  // Otherwise remember the wettest model in the gap so the story can qualify "mostly dry".
  const models = series(det, "precipitation");
  const merged = [];
  for (const s of found) {
    const prev = merged[merged.length - 1];
    if (prev && s.start > prev.end) {
      const gaps = models.map((m) => ({ name: m.name, inches: sumWindow(t, m.values, prev.end, s.start) || 0 })).sort((x, y) => y.inches - x.inches);
      if ((s.start - prev.end) / H <= 36 && gaps[0]?.inches >= 0.15) {
        Object.assign(prev, { b: s.b, end: s.end, total: pr.slice(prev.a, s.b + 1).reduce((x, y) => x + (y || 0), 0), merged: gaps[0] });
        continue;
      }
      merged.push({ ...s, gap: gaps[0] || null });
    } else merged.push({ ...s });
  }
  return merged.filter((s) => s.total >= 0.05 && s.end > now).slice(0, 4);
}
/* Storms less than 12 hours apart, or overlapping once the NWS timing is applied, are one storm to anyone
   reading the forecast: join them so the list and the story never show "Friday into Saturday" twice. */
function joinClose(storms) {
  const out = [];
  for (const s of [...storms].sort((a, b) => a.start - b.start)) {
    const p = out[out.length - 1];
    if (p && s.start - p.end < 12 * H) {
      Object.assign(p, { b: Math.max(p.b ?? 0, s.b ?? 0), end: Math.max(p.end, s.end), total: (p.total || 0) + (s.total || 0), merged: p.merged || s.merged || null });
    } else out.push({ ...s });
  }
  return out;
}
/* Storm timing from the official NWS grid where it covers (about 7 days), so the storm list and the story
   match the NWS forecast and discussion; the model average only finds the storms and times the later ones.
   Each storm takes the NWS hours with measurable rain or snow (0.005″/h or more) within 12 hours of its model
   window, kept clear of its neighbours. Storms the NWS grid shows dry keep the model timing. */
function nwsTiming(storms, grid) {
  const vals = grid?.quantitativePrecipitation?.values;
  if (!vals?.length) return storms;
  const hours = [];
  let covered = 0;
  for (const q of vals) {
    const [stamp, dur] = q.validTime.split("/");
    const from = Date.parse(stamp),
      m = dur.match(/P(?:(\d+)D)?T?(?:(\d+)H)?/),
      n = (+(m?.[1] || 0)) * 24 + +(m?.[2] || 0) || 1;
    covered = Math.max(covered, from + n * H);
    if (Number.isFinite(q.value) && q.value / 25.4 / n >= 0.005) for (let k = 0; k < n; k++) hours.push(from + k * H);
  }
  const now = Date.now();
  return storms.map((s, i) => {
    if (s.end + 12 * H > covered) return s;
    const lo = Math.max(s.start - 12 * H, i ? storms[i - 1].end : -Infinity),
      hi = Math.min(s.end + 12 * H, storms[i + 1]?.start ?? Infinity);
    const wet = hours.filter((t) => t >= lo && t < hi && t + H > now);
    if (!wet.length) return s;
    return { ...s, start: Math.min(...wet), end: Math.max(...wet) + H, modelStart: s.start, modelEnd: s.end };
  });
}
function sumWindow(times, values, a, b) {
  let tot = 0,
    any = false;
  for (let i = 0; i < times.length; i++)
    if (times[i] >= a && times[i] < b && Number.isFinite(values[i])) {
      tot += values[i];
      any = true;
    }
  return any ? tot : null;
}
function nwsWindow(grid, prop, a, b) {
  const vals = grid?.[prop]?.values;
  if (!vals?.length) return null;
  let tot = 0,
    covered = 0,
    lastEnd = 0;
  for (const q of vals) {
    const [stamp, dur] = q.validTime.split("/");
    const from = Date.parse(stamp),
      m = dur.match(/P(?:(\d+)D)?T?(?:(\d+)H)?/),
      to = from + ((+(m?.[1] || 0)) * 24 + +(m?.[2] || 0)) * H;
    lastEnd = Math.max(lastEnd, to);
    const o = Math.max(0, Math.min(to, b) - Math.max(from, a));
    if (o && Number.isFinite(q.value)) {
      tot += (q.value * o) / (to - from);
      covered += o;
    }
  }
  return { inches: tot / 25.4, through: Math.min(lastEnd, b), full: lastEnd >= b - H };
}
function nwsSnowLevel(grid, a, b) {
  const vals = grid?.snowLevel?.values;
  if (!vals) return null;
  const v = vals
    .filter((q) => {
      const from = Date.parse(q.validTime.split("/")[0]);
      return from < b && from >= a - 6 * H && Number.isFinite(q.value);
    })
    .map((q) => q.value * 3.28084);
  return v.length ? { min: Math.min(...v), max: Math.max(...v) } : null;
}

const SNOW_BINS = [
  [0, 1, "under 1″"],
  [1, 3, "1–3″"],
  [3, 6, "3–6″"],
  [6, 12, "6–12″"],
  [12, 18, "12–18″"],
  [18, 24, "18–24″"],
  [24, Infinity, "24″+"],
];
const RAIN_BINS = [
  [0, 0.1, "under 0.10″"],
  [0.1, 0.25, "0.10–0.25″"],
  [0.25, 0.5, "0.25–0.50″"],
  [0.5, 1, "0.50–1.00″"],
  [1, 2, "1–2″"],
  [2, Infinity, "2″+"],
];

/* Snow level (ft) at a time: NWS grid where it covers, else estimated from the model 700 mb temperature
   (700 mb is about 10,000 ft; freezing level ≈ 10,000 ft + 500 ft per °C, snow level ≈ 1,000 ft below that). */
function snowLevelAt(grid, ms, t700F) {
  for (const q of grid?.snowLevel?.values || []) {
    const [stamp, dur] = q.validTime.split("/");
    const from = Date.parse(stamp),
      m = dur.match(/P(?:(\d+)D)?T?(?:(\d+)H)?/),
      to = from + ((+(m?.[1] || 0)) * 24 + +(m?.[2] || 0)) * H;
    if (ms >= from && ms < to && Number.isFinite(q.value)) return q.value * 3.28084;
  }
  return Number.isFinite(t700F) ? 9000 + fToC(t700F) * 500 : null;
}
function slrFor(t700F) {
  if (!Number.isFinite(t700F)) return 10;
  const c = fToC(t700F);
  return c > -4 ? 9 : c > -9 ? 12 : c > -16 ? 16 : 13;
}

/* Inches of snow per inch of liquid at this point for a given hour: full ratio when the snow level is
   300 ft or more below the point, half when within 300 ft, none above. */
function snowFactor(data, elevFt) {
  const det = data.det,
    t = det.hourly.time.map(insT),
    t700h = meanSeries(det, "temperature_700hPa"),
    tIndex = new Map(t.map((x, i) => [x, i]));
  return (ms) => {
    const i = tIndex.get(ms);
    const tf = i == null ? null : t700h[i];
    const lvl = snowLevelAt(data.nws?.grid, ms, tf);
    if (lvl == null || elevFt == null) return 0;
    return lvl <= elevFt - 300 ? slrFor(tf) : lvl <= elevFt + 300 ? slrFor(tf) / 2 : 0;
  };
}

function analyzeStorm(s, data, section, elevFt) {
  const det = data.det,
    t = det.hourly.time.map(insT),
    now = Date.now();
  const current = s.start <= now;
  const a = current ? now : s.start - 6 * H,
    b = s.end + 6 * H;
  // Hourly snow fraction and ratio for this point (Utah: derived from liquid; New England: model snowfall).
  const derive = insKind === "utah" && elevFt != null;
  const factor = snowFactor(data, elevFt);
  const snowSum = (times, liq, raw) => {
    if (!derive) return sumWindow(times, raw, a, b);
    let tot = 0;
    for (let i = 0; i < times.length; i++)
      if (times[i] >= a && times[i] < b && Number.isFinite(liq[i])) tot += liq[i] * factor(times[i]);
    return tot;
  };
  const models = INS_MODELS.map(([name, id]) => {
    const pr = det.hourly[`precipitation_${id}`] || [],
      sn = det.hourly[`snowfall_${id}`] || [];
    let onset = null,
      end = null;
    for (let i = 0; i < t.length; i++)
      if (t[i] >= a && t[i] < b && (pr[i] || 0) >= 0.01) {
        if (onset == null) onset = t[i];
        end = t[i] + H;
      }
    return {
      end, name, liquid: sumWindow(t, pr, a, b), snow: snowSum(t, pr, sn), onset };
  }).filter((m) => m.liquid != null);

  const members = [];
  if (data.ens?.hourly) {
    const et = data.ens.hourly.time.map(insT);
    for (const k of Object.keys(data.ens.hourly)) {
      const m = k.match(/^precipitation_(?:member\d+_)?(.+)$/);
      if (!m || !INS_ENS.includes(m[1])) continue;
      const liquid = sumWindow(et, data.ens.hourly[k], a, b);
      const snow = snowSum(et, data.ens.hourly[k], data.ens.hourly[k.replace("precipitation_", "snowfall_")] || []);
      if (liquid != null) members.push({ model: m[1], liquid, snow: snow ?? 0 });
    }
  }
  const liq = members.map((m) => m.liquid).sort((x, y) => x - y),
    snw = members.map((m) => m.snow).sort((x, y) => x - y);
  const medSnow = quantile(snw, 0.5) ?? mean(models.map((m) => m.snow)) ?? 0;
  const medLiq = quantile(liq, 0.5) ?? mean(models.map((m) => m.liquid)) ?? 0;
  const snowy = medSnow >= 1 || medSnow / Math.max(medLiq, 0.01) >= 5;
  const vals = snowy ? snw : liq,
    bins = snowy ? SNOW_BINS : RAIN_BINS;
  const dist = bins
    .map(([lo, hi, label]) => ({ label, lo, hi, pct: vals.length ? (100 * vals.filter((v) => v >= lo && v < hi).length) / vals.length : 0 }))
    .filter((x, i, arr) => x.pct >= 1 || (i > 0 && i < arr.length - 1 && arr.slice(0, i).some((y) => y.pct) && arr.slice(i + 1).some((y) => y.pct)));

  const nws = data.nws?.grid
    ? {
        liquid: nwsWindow(data.nws.grid, "quantitativePrecipitation", current ? now : s.start, s.end + 3 * H),
        snow: nwsWindow(data.nws.grid, "snowfallAmount", current ? now : s.start, s.end + 3 * H),
        level: nwsSnowLevel(data.nws.grid, s.start, s.end),
      }
    : null;

  // Upper-air character during the storm: 700 mb flow and temperature drive snow quality and orographic lift.
  const idx = t.map((x, i) => (x >= s.start && x < s.end ? i : -1)).filter((i) => i >= 0);
  const pick = (v) => idx.map((i) => mean(series(det, v).map((q) => q.values[i])));
  const dir700 = circMean(idx.map((i) => circMean(series(det, "wind_direction_700hPa").map((q) => q.values[i])))),
    spd700 = mean(pick("wind_speed_700hPa")),
    t700 = pick("temperature_700hPa").filter(Number.isFinite),
    t850 = pick("temperature_850hPa").filter(Number.isFinite),
    dir10 = circMean(idx.map((i) => circMean(series(det, "wind_direction_10m").map((q) => q.values[i])))),
    gust = Math.max(...pick("wind_speed_10m").filter(Number.isFinite), 0);

  const spread = vals.length ? quantile(vals, 0.9) - quantile(vals, 0.1) : null,
    mid = quantile(vals, 0.5);
  const conf =
    spread == null ? null : spread / Math.max(mid, snowy ? 2 : 0.15) < 0.9 ? "High" : spread / Math.max(mid, snowy ? 2 : 0.15) < 1.7 ? "Moderate" : "Low";
  const onsets = current ? [] : models.map((m) => m.onset).filter(Number.isFinite);
  return {
    ...s,
    current,
    derive,
    snowy,
    models,
    members,
    p10: quantile(vals, 0.1),
    p50: mid,
    p90: quantile(vals, 0.9),
    liqRange: [quantile(liq, 0.1), quantile(liq, 0.5), quantile(liq, 0.9)],
    snowRange: [quantile(snw, 0.1), quantile(snw, 0.5), quantile(snw, 0.9)],
    dist,
    conf,
    nws,
    dir700,
    spd700,
    t700min: t700.length ? Math.min(...t700) : null,
    t700mean: mean(t700),
    t850mean: mean(t850),
    dir10,
    gust,
    onsetSpread: onsets.length > 1 ? (Math.max(...onsets) - Math.min(...onsets)) / H : 0,
    elevFt,
    section,
  };
}

function likelyText(x) {
  const top = [...x.dist].sort((a, b) => b.pct - a.pct);
  if (!top.length) return null;
  const first = top[0],
    second = top[1];
  if (first.pct < 35)
    return `no clear favorite. Ensemble runs spread from ${fmtAmt(x.p10, x.snowy)} to ${fmtAmt(x.p90, x.snowy)} around a middle of ${fmtAmt(x.p50, x.snowy)}, so track or timing is still uncertain`;
  if (second && second.pct >= 0.6 * first.pct && second.pct >= 20 && Math.abs(x.dist.indexOf(first) - x.dist.indexOf(second)) > 1)
    return `two camps: ${first.label} (${Math.round(first.pct)}%) or ${second.label} (${Math.round(second.pct)}% of ensemble runs)`;
  if (second && second.pct >= 0.6 * first.pct && second.pct >= 20)
    return `${first.label} or ${second.label} (${Math.round(first.pct)}% / ${Math.round(second.pct)}% of ensemble members)`;
  return `${first.label} (${Math.round(first.pct)}% of ensemble members)`;
}
function sharedDist(vals) {
  return SNOW_BINS.map(([lo, hi, label]) => ({ label, lo, hi, pct: (100 * vals.filter((v) => v >= lo && v < hi).length) / vals.length })).filter(
    (x, i, arr) => x.pct >= 1 || (i > 0 && i < arr.length - 1 && arr.slice(0, i).some((y) => y.pct) && arr.slice(i + 1).some((y) => y.pct)),
  );
}
function fmtAmt(v, snowy) {
  if (v == null) return "–";
  return snowy ? (v < 1 ? v.toFixed(1) : Math.round(v)) + "″" : v.toFixed(2) + "″";
}
function snowQuality(t700F) {
  if (t700F == null) return null;
  const c = fToC(t700F);
  // Plain-words snow quality from the 700 mb temperature, with the usual snow-to-water ratio.
  if (c > -4) return { label: "Heavy, wet snow", ratio: "about 8–10″ of snow per 1″ of water", short: "8–10:1", c };
  if (c > -9) return { label: "Medium-weight snow", ratio: "about 10–13″ of snow per 1″ of water", short: "10–13:1", c };
  if (c > -16) return { label: "Light, dry snow", ratio: "about 14–18″ of snow per 1″ of water", short: "14–18:1", c };
  return { label: "Cold, fine snow", ratio: "about 12–15″ of snow per 1″ of water", short: "12–15:1", c };
}
function flowNote(x) {
  if (x.dir700 == null) return null;
  const d = x.dir700,
    from = compass(d),
    spd = x.spd700 != null ? `${Math.round(x.spd700)} mph` : "";
  if (insKind === "utah") {
    if (d >= 292 && d <= 345)
      return `700 mb flow from the ${from} at ${spd}: the classic orographic setup for the Wasatch. Northwest flow favors the Cottonwoods most, and Park City side resorts somewhat less.`;
    if (d >= 248 && d < 292)
      return `700 mb flow from the ${from} at ${spd}: westerly flow gives moderate upslope lift on the Wasatch; totals improve if winds turn northwest behind the front.`;
    if (d >= 190 && d < 248)
      return `700 mb flow from the ${from} at ${spd}: southwest flow is usually warmer and spreads snow more evenly, often with a higher snow level until the trough passes.`;
    return `700 mb flow from the ${from} at ${spd}: not a typical upslope direction for the Wasatch, so totals depend on the system's dynamics more than terrain.`;
  }
  const sfc = x.dir10 != null ? compass(x.dir10) : null;
  if (insKind !== "ne") return `700 mb flow from the ${from} at ${spd}; surface wind from the ${sfc || "–"} during the storm.`;
  if (sfc && x.dir10 >= 20 && x.dir10 <= 110)
    return `Surface wind from the ${sfc} during the storm: an onshore, nor'easter-style setup with a low passing to the south and east.`;
  if (sfc && x.dir10 >= 150 && x.dir10 <= 250)
    return `Surface wind from the ${sfc}: the low tracks west of the area, which usually means warmer air and rain over snow near the coast.`;
  return `700 mb flow from the ${from} at ${spd}; surface wind from the ${sfc || "–"}.`;
}
function ptypeNote(x) {
  if (insKind === "utah" || insHigh) return null;
  if (x.t850mean == null) return null;
  const c = fToC(x.t850mean);
  const sfc = x.snowRange[1] ?? 0;
  if (c <= -3 && sfc >= 1) return `850 mb temperatures average ${Math.round(c)}°C: cold enough for snow through the column.`;
  if (c <= 1) return `850 mb temperatures near ${Math.round(c)}°C: right on the rain/snow line, so small track shifts change precipitation type.`;
  return `850 mb temperatures around ${Math.round(c)}°C: too warm aloft for snow; expect rain.`;
}

function stormCard(x, section, idx, inner = false, lean = false) {
  const now = Date.now();
  const current = x.current;
  const title = idx === 0 ? (current ? "Current storm · still to come" : "Next storm") : `Storm ${idx + 1}`;
  const timing = `${current ? "Under way, ends" : `${partOfDay(x.start, section)} → `}${current ? " " + partOfDay(x.end, section) : partOfDay(x.end, section)}`;
  const unit = x.snowy ? "Snow" : "Precipitation";
  const range = x.p10 != null ? `${fmtAmt(x.p10, x.snowy)}–${fmtAmt(x.p90, x.snowy)}` : "–";
  const likely = likelyText(x);
  const nwsAmt = x.nws ? (x.snowy ? x.nws.snow : x.nws.liquid) : null;
  const nwsPart =
    nwsAmt
      ? nwsAmt.through < x.end - H && nwsAmt.inches < 0.05
        ? "–"
        : `${fmtAmt(nwsAmt.inches, x.snowy)}${nwsAmt.full ? "" : ` <small>through ${escapeHTML(insWhen(nwsAmt.through, section))} (NWS grid ends)</small>`}`
      : "–";
  const maxPct = Math.max(...x.dist.map((d) => d.pct), 1);
  const bars = x.dist
    .map(
      (d) =>
        `<div class="ins-bar"><span class="ins-bar-label">${escapeHTML(d.label)}</span><span class="ins-bar-track"><i style="width:${((d.pct / maxPct) * 100).toFixed(1)}%"></i></span><b>${Math.round(d.pct)}%</b></div>`,
    )
    .join("");
  const wettest = [...x.models].sort((a, b) => (x.snowy ? b.snow - a.snow : b.liquid - a.liquid));
  const q = x.snowy ? snowQuality(x.t700mean) : null;
  const notes = [];
  if (x.snowy && q)
    notes.push(
      x.f?.quality ? `<b>Snow quality:</b> ${x.f.quality}, about ${x.f.ratio} (inches of snow per inch of water).` : `<b>Snow quality:</b> ${q.label}, ${q.ratio}. 700 mb temperature averages ${Math.round(q.c)}°C during the storm.`,
    );
  if (!x.f && x.nws?.level && insKind !== "ne")
    notes.push(
      `<b>Snow level (NWS):</b> ${Math.round(x.nws.level.max / 100) * 100 === Math.round(x.nws.level.min / 100) * 100 ? Math.round(x.nws.level.min / 100) * 100 + " ft" : `${(Math.round(x.nws.level.max / 100) * 100).toLocaleString()} ft falling to ${(Math.round(x.nws.level.min / 100) * 100).toLocaleString()} ft`}${x.elevFt ? ` (this point ≈ ${Math.round(x.elevFt).toLocaleString()} ft)` : ""}.`,
    );
  const flow = flowNote(x);
  if (flow) notes.push(`<b>Flow:</b> ${escapeHTML(flow)}`);
  const pt = ptypeNote(x);
  if (pt) notes.push(`<b>Precip type:</b> ${escapeHTML(pt)}`);
  if (x.gust >= 25) notes.push(`<b>Wind:</b> models show sustained surface winds up to about ${Math.round(x.gust)} mph.`);
  if (wettest.length > 1) {
    const hi = wettest[0],
      lo = wettest[wettest.length - 1];
    const v = (m) => fmtAmt(x.snowy ? m.snow : m.liquid, x.snowy);
    notes.push(
      `<b>Models:</b> ${hi.name} is wettest (${v(hi)}), ${lo.name} driest (${v(lo)}). ${x.onsetSpread >= 6 ? `Onset timing differs by about ${Math.round(x.onsetSpread)} hours between models.` : "Models agree on timing within a few hours."}`,
    );
  }
  if (x.snowy && x.derive)
    notes.push(
      x.shared
        ? `<b>How model snow is figured:</b> each model's water at the summit × a snow ratio from its temperature there, counted when its snow level is below the summit: the same numbers as the labeled lines on the Snow forecast chart. Where NWS is lighter than the runs, they are adjusted down the same way as the likely range; “Unadjusted” is the model's own amount.`
        : `<b>How model snow is figured:</b> each model's liquid at this point × a snow ratio from its 700 mb temperature, counted only when the NWS snow level is below this point. Global models (9–25 km) smooth the Wasatch, so liquid amounts in the mountains often land in the upper half of the range.`,
    );
  const table = `<div class="model-table-wrap"><table class="model-table ins-models"><thead><tr><th>Model</th><th>Liquid</th><th>Snow</th>${x.modelSnow ? "<th>Unadjusted</th>" : ""}<th>${x.current ? "Ends" : "Starts"}</th></tr></thead><tbody>${x.models
    .map(
      (m) =>
        `<tr><th>${escapeHTML(m.name)}</th><td data-label="Liquid">${fmtAmt(m.liquid, false)}</td><td data-label="Snow">${fmtAmt(m.snow, true)}</td>${x.modelSnow ? `<td data-label="Unadjusted">${fmtAmt(m.raw, true)}</td>` : ""}<td data-label="${x.current ? "Ends" : "Starts"}">${x.current ? (m.end ? escapeHTML(insWhen(m.end, section)) : "–") : m.onset ? escapeHTML(insWhen(m.onset, section)) : "–"}</td></tr>`,
    )
    .join("")}${
    x.nws?.liquid
      ? `<tr class="flag"><th>NWS</th><td data-label="Liquid">${fmtAmt(x.nws.liquid.inches, false)}</td><td data-label="Snow">${x.nws.snow ? fmtAmt(x.nws.snow.inches, true) : "–"}</td>${x.modelSnow ? "<td>–</td>" : ""}<td data-label="${x.current ? "Ends" : "Starts"}">official</td></tr>`
      : ""
  }</tbody></table></div>`;
  const body = `<div class="ins-stats"><div><span>NWS forecast</span><strong>${nwsPart}</strong><small>${unit.toLowerCase()} · official</small></div><div><span>${x.shared ? "Likely range" : "Model range"}</span><strong>${range}</strong><small>10th–90th percentile of ${x.shared ? "the ensemble runs, scaled to NWS" : `${x.members.length} ensemble runs`}</small></div><div><span>Middle outcome</span><strong>${fmtAmt(x.p50, x.snowy)}</strong><small>${x.shared ? "same as Snow forecast" : "ensemble median"}${x.snowy ? ` · ${fmtAmt(x.f ? x.f.liq : x.liqRange[1], false)} water` : ""}</small></div></div>${likely ? `<p class="ins-likely"><b>Most likely:</b> ${escapeHTML(likely)}</p>` : ""}<div class="ins-bars" aria-label="Share of ensemble runs by total">${bars}</div><details class="ins-more"><summary>Technical details</summary><ul class="ins-notes">${notes.map((n) => `<li>${n}</li>`).join("")}</ul>${table}</details>`;
  // lean: only the odds, technical notes and model table (the storm section above it already has the rest).
  if (lean) return `<h5>Odds by amount</h5>${likely ? `<p class="ins-likely">${escapeHTML(likely)}</p>` : ""}<div class="ins-bars" aria-label="Share of ensemble runs by total">${bars}</div><h5>Models in detail</h5><ul class="ins-notes">${notes.map((n) => `<li>${n}</li>`).join("")}</ul>${table}`;
  if (inner) return body;
  return `<article class="card afd-card ins-storm"><div class="ins-head"><h3>${title}</h3><span class="ins-conf ins-conf-${(x.conf || "na").toLowerCase()}">${x.conf ? x.conf + " confidence" : "Confidence n/a"}</span></div><p class="ins-timing">${escapeHTML(timing)}</p>${body}</article>`;
}

/* ---------- pattern ---------- */
function extrema(times, vals, minDepth, win, kind) {
  const out = [];
  for (let i = win; i < vals.length - 2; i++) {
    const v = vals[i];
    if (!Number.isFinite(v)) continue;
    const lo = Math.max(0, i - win),
      hi = Math.min(vals.length - 1, i + win);
    const seg = vals.slice(lo, hi + 1).filter(Number.isFinite);
    if (kind === "min" ? v !== Math.min(...seg) : v !== Math.max(...seg)) continue;
    const left = vals.slice(lo, i + 1).filter(Number.isFinite),
      right = vals.slice(i, hi + 1).filter(Number.isFinite);
    const depth =
      kind === "min"
        ? Math.min(Math.max(...left) - v, Math.max(...right) - v)
        : Math.min(v - Math.min(...left), v - Math.min(...right));
    if (depth >= minDepth && (!out.length || times[i] - out[out.length - 1].t > win * H)) out.push({ t: times[i], v, i });
  }
  return out;
}
function fronts(times, temp, dir, section, now) {
  const scan = (step, lim, gradual) => {
    const out = [];
    for (let i = 0; i + step < temp.length; i++) {
      if (times[i] < now - 6 * H) continue;
      const a = temp[i],
        b = temp[i + step];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const dC = fToC(b) - fToC(a);
      const kind = dC <= -lim ? "cold" : dC >= lim ? "warm" : null;
      if (!kind) continue;
      const mid = times[i + step / 2];
      const last = out[out.length - 1];
      if (last && last.kind === kind && mid - last.t < 30 * H) {
        if (Math.abs(dC) > Math.abs(last.dC)) Object.assign(last, { t: mid, dC, before: dir[i], after: dir[i + step] });
        continue;
      }
      out.push({ kind, t: mid, dC, before: dir[i], after: dir[i + step], gradual, hours: step });
    }
    return out;
  };
  const sharp = scan(12, 4, false);
  const slow = scan(24, 4, true).filter((g) => !sharp.some((s) => s.kind === g.kind && Math.abs(s.t - g.t) < 30 * H));
  return [...sharp, ...slow].sort((a, b) => a.t - b.t);
}

function updatePatternSignals(data, section) {
  const det = data.det,
    t = det.hourly.time.map(insT),
    now = Date.now();
  const ftToM = det.hourly_units?.[`geopotential_height_500hPa_${INS_MODELS[0][1]}`] === "ft" || meanSeries(det, "geopotential_height_500hPa").some((v) => v > 8000);
  const z = meanSeries(det, "geopotential_height_500hPa").map((v) => (v != null && ftToM ? v / 3.28084 : v)),
    tUp = meanSeries(det, insHigh ? "temperature_700hPa" : "temperature_850hPa");
  const dirUp = det.hourly.time.map((_, i) => circMean(series(det, "wind_direction_700hPa").map((s) => s.values[i])));
  const fut = t.map((x, i) => (x >= now - 3 * H ? i : -1)).filter((i) => i >= 0);
  const ft = fut.map((i) => t[i]),
    fz = fut.map((i) => z[i]);
  insEvents = [];

  // Upper air: troughs and ridges at 500 mb.
  const troughs = extrema(ft, fz, 50, 30, "min"),
    ridges = extrema(ft, fz, 50, 30, "max");
  const zs = series(det, "geopotential_height_500hPa").map((q) => ({ ...q, values: q.values.map((v) => (v != null && ftToM ? v / 3.28084 : v)) }));
  [...troughs.map((x) => ({ ...x, kind: "trough" })), ...ridges.map((x) => ({ ...x, kind: "ridge" }))]
    .sort((a, b) => a.t - b.t)
    .slice(0, 4)
    .forEach((x) => {
      const gi = fut[x.i];
      const times = zs
        .map((s) => {
          let best = null;
          for (let k = Math.max(0, gi - 30); k <= Math.min(t.length - 1, gi + 30); k++)
            if (Number.isFinite(s.values[k]) && (best == null || (x.kind === "trough" ? s.values[k] < s.values[best] : s.values[k] > s.values[best]))) best = k;
          return best == null ? null : { name: s.name, t: t[best] };
        })
        .filter(Boolean);
      const spread = times.length > 1 ? (Math.max(...times.map((q) => q.t)) - Math.min(...times.map((q) => q.t))) / H : 0;
      const fastest = [...times].sort((a, b) => a.t - b.t)[0];
      insEvents.push({ t: x.t, kind: x.kind, spread, fastest: fastest?.name });
    });
  if (fz.length > 100) {
    const early = mean(fz.slice(0, 48)),
      late = mean(fz.slice(120, 192));
    const trend = late - early;
    insTrend = trend <= -60 ? "colder" : trend >= 60 ? "warmer" : "steady";
  } else insTrend = null;

  // Fronts from temperature change aloft (no daily cycle at 700/850 mb).
  fronts(t, tUp, dirUp, section, now)
    .filter((f) => f.t < now + 8 * 24 * H)
    .slice(0, 4)
    .forEach((f) => {
      insEvents.push({ t: f.t, kind: f.kind === "cold" ? "cold" : "warm", dF: Math.round(Math.abs(f.dC) * 1.8), gradual: f.gradual });
    });

  // Best snow pattern windows.
  if (insKind === "utah") {
    const pr = meanSeries(det, "precipitation");
    const good = [];
    for (let i = 0; i < t.length; i++) {
      if (t[i] < now) continue;
      const d = dirUp[i],
        c = Number.isFinite(tUp[i]) ? fToC(tUp[i]) : null;
      if (d != null && d >= 280 && d <= 340 && c != null && c <= -8 && (pr[i] || 0) >= 0.01) good.push(t[i]);
    }
    if (good.length) {
      const runs = [];
      for (const x of good) {
        const r = runs[runs.length - 1];
        if (r && x - r[1] <= 3 * H) r[1] = x;
        else runs.push([x, x]);
      }
      const best = runs.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
      insEvents.push({ t: best[0], kind: "powder", end: best[1] + H });
    }
  }
}

/* Forecaster sentences about confidence and the models, for the plain-English summary. */
function afdNotes(a) {
  if (!a?.afd?.productText) return null;
  const txt = a.afd.productText.replace(/\r/g, "");
  const grab = (name) => {
    const m = txt.match(new RegExp(`\\n\\.${name}[^\\n]*?\\.\\.\\.([\\s\\S]*?)(?=\\n&&|\\n\\s*\\n\\.[A-Z])`, "i"));
    return m ? m[1].trim() : "";
  };
  const flat = (s) => s.replace(/\s+/g, " ").trim();
  const keys = grab("KEY MESSAGES?")
    .split(/\n\s*[-*]\s+/)
    .map((x) => flat(x.replace(/^\s*[-*]\s+/, "")))
    .filter((x) => x.length > 20);
  const body = flat([grab("DISCUSSION"), grab("SHORT TERM"), grab("LONG TERM")].join(" ")).replace(/KEY MESSAGE \d+\.\.\./gi, " ");
  const sentences = body.match(/[^.!?]+[.!?]+/g) || [];
  const CONF = /\b(confiden\w*|uncertain\w*|spread|ensemble\w*|guidance|models?|agree\w*|disagree\w*|trend\w*|timing)\b/i;
  const conf = sentences
    .map((x) => flat(x))
    .filter((x) => CONF.test(x) && x.length > 40 && x.length < 320)
    .slice(0, 2);
  const all = (keys.join(" ") + " " + conf.join(" ")).toLowerCase();
  const tone = /low confidence|uncertain|lots of spread|large spread|disagree|difficult|tricky|wide range/.test(all)
    ? "unsure"
    : /high confidence|good agreement|good consensus|confident|well agreed|in agreement/.test(all)
      ? "sure"
      : null;
  return { keys, conf, tone, code: a.code, issued: a.afd.issuanceTime };
}

function afdCard(a, section) {
  if (!a?.afd?.productText) return "";
  const txt = a.afd.productText.replace(/\r/g, "");
  const grab = (re) => {
    const m = txt.match(re);
    return m ? m[1].replace(/&&[\s\S]*$/, "").trim() : null;
  };
  // Section headers look like ".KEY MESSAGES, Issued 906 PM...\n" or ".DISCUSSION...text starts here".
  const sec = (name) => grab(new RegExp(`\\n\\.${name}[^\\n]*?\\.\\.\\.([\\s\\S]*?)(?=\\n&&|\\n\\s*\\n\\.[A-Z])`, "i"));
  const key = sec("KEY MESSAGES?");
  const syn = sec("SYNOPSIS");
  const what = sec("WHAT HAS CHANGED");
  const disc = [sec("DISCUSSION"), sec("SHORT TERM"), sec("LONG TERM")].filter(Boolean).join("\n\n");
  const paras = disc
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !/^KEY MESSAGE/i.test(p) && !/^\.[A-Z ]+\.\.\.$/.test(p));
  const parts = [
    ["Key messages", key],
    ["Synopsis", syn],
    ["What changed", what],
  ].filter((x) => x[1]);
  const clean = (s) =>
    s
      .replace(/\n(?!\s*[-*]|\s*\d\))/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
  const short = (s) => s;
  const body = (s) => {
    const items = s.split(/\n\s*[-*]\s+/).map((x) => x.replace(/^\s*[-*]\s+/, ""));
    if (/^\s*[-*]\s/.test(s) && items.length > 1)
      return `<ul>${items.filter((x) => x.trim()).map((x) => `<li>${escapeHTML(short(clean(x)))}</li>`).join("")}</ul>`;
    return `<p>${escapeHTML(short(clean(s)))}</p>`;
  };
  const discHTML = paras.length
    ? `<section class="ins-disc"><h4>Forecaster discussion</h4><p>${escapeHTML(clean(paras[0]))}</p>${
        paras.length > 1
          ? `<details><summary>Rest of the discussion (${paras.length - 1} more paragraph${paras.length > 2 ? "s" : ""})</summary>${paras
              .slice(1)
              .map((p) => `<p>${escapeHTML(clean(p))}</p>`)
              .join("")}</details>`
          : ""
      }</section>`
    : "";
  const keyHTML = key ? body(key) : syn ? body(syn) : paras.length ? `<p>${escapeHTML(clean(paras[0]))}</p>` : "";
  return `<article class="card afd-card ins-afd"><h3>NWS key messages</h3>${keyHTML}<p class="source">${escapeHTML(a.code)} Area Forecast Discussion, issued ${escapeHTML(regionTime(a.afd.issuanceTime, section, { weekday: "short", hour: "numeric", minute: "2-digit" }))} · <button type="button" class="linkish" data-view="afd">Read the full discussion ›</button></p></article>`;
}


/* ---------- plain-English summary ---------- */
function prevTotal(prev, a, b) {
  if (!prev?.hourly) return null;
  const t = prev.hourly.time.map(insT);
  const vals = INS_MODELS.map(([, id]) => sumWindow(t, prev.hourly[`precipitation_previous_day1_${id}`] || [], a, b)).filter((v) => v != null);
  return vals.length ? mean(vals) : null;
}
/* What kind of storm, where it comes from and where its moisture comes from, in plain words.
   Uses the steering wind at 500 mb (storms ride it), temperatures aloft, total water vapour,
   and the NWS discussion's own words when it names the setup. */
function airMean(air, v, a, b) {
  if (!air?.hourly) return null;
  const t = air.hourly.time.map(insT);
  const out = [];
  for (const id of ["gfs_seamless", "ecmwf_ifs025"]) {
    const vals = air.hourly[`${v}_${id}`] || [];
    t.forEach((x, i) => {
      if (x >= a && x < b && Number.isFinite(vals[i])) out.push(vals[i]);
    });
  }
  return out;
}
function stormStory(x, data, section) {
  const a = x.start - 12 * H,
    b = x.end;
  const dirs = airMean(data.air, "wind_direction_500hPa", a, b),
    iwv = airMean(data.air, "total_column_integrated_water_vapour", x.start, x.end);
  const steer = dirs?.length ? circMean(dirs) : x.dir700;
  const water = iwv?.length ? Math.max(...iwv) : null; // kg/m² = mm of water
  const afd = (data.afd?.afd?.productText || "").toLowerCase();
  const says = (re) => re.test(afd);
  const ne = insKind === "ne";
  // Temperature of the storm.
  const c = ne ? (x.t850mean != null ? fToC(x.t850mean) : null) : x.t700mean != null ? fToC(x.t700mean) : null;
  const temp = c == null ? "" : ne ? (c <= -6 ? "cold" : c >= 3 ? "mild" : "") : c <= -11 ? "cold" : c >= -4 ? "warm" : "";
  let kind = "",
    from = "",
    moisture = "",
    learn = "";
  const d = steer;
  if (!ne) {
    if (d == null) from = "";
    else if (d >= 290 || d < 20) from = "dropping in from the Gulf of Alaska and the Pacific Northwest";
    else if (d >= 245) from = "on a straight west-to-east track";
    else if (d >= 195) from = "coming up from the southwest, off California";
    else from = "coming up from the south, out of Baja and Arizona";
    if (water != null && water >= 18 && d != null && d >= 195 && d < 270) moisture = "a long plume of subtropical Pacific moisture — a wet one";
    else if (d != null && d >= 290) moisture = "the cold north Pacific, so it is fairly dry";
    else if (d != null && d < 195) moisture = "the subtropics to the south";
    else moisture = "the Pacific";
    // The discussion's own label counts only when it's about this storm's days, and only for a storm with real water.
    const saysHere = (re) => typeof ForecastStory !== "undefined" && ForecastStory.mentions(data.afd?.afd?.productText, re, { fromMs: x.start, toMs: x.end, tz: regionZone(section) });
    if ((saysHere(/atmospheric river|\bAR\b/) && (x.liqRange?.[1] ?? 0) >= 0.4) || (water != null && water >= 20 && d != null && d >= 195 && d < 270)) kind = "an atmospheric river";
    else if (saysHere(/cut-?off low|closed low/i)) kind = "a slow-moving cutoff low";
    else if (d != null && d >= 290 && temp !== "warm") kind = "a cold storm";
    else kind = `a ${temp ? temp + " " : ""}Pacific storm`;
    learn =
      kind === "an atmospheric river"
        ? "Atmospheric rivers carry the most water and usually run warm, so expect denser snow up high than a cold northwest storm brings, and rain lower down."
        : kind.includes("cutoff")
          ? "Cutoff lows are cut off from the jet stream, drift slowly and are hard to time, so forecasts often shift."
          : d != null && d >= 290
            ? "Cold northwest storms bring light, dry snow and favor the Cottonwoods; totals depend on how long the northwest flow lasts."
            : d != null && d >= 195 && d < 245
              ? "Southwest storms carry more moisture but run warmer, with higher snow levels until the cold front passes."
              : "Westerly storms are middle of the road: moderate amounts and steady snow levels.";
  } else {
    const sfc = x.dir10;
    const coastal = says(/nor'?easter|coastal (low|storm)/) || (sfc != null && sfc >= 20 && sfc <= 110);
    if (coastal) {
      kind = "a nor'easter (coastal storm)";
      from = "forming off the Southeast coast and tracking up the Atlantic";
      moisture = "the Atlantic, with a boost from the Gulf of Mexico";
      learn = "Nor'easters strengthen over the ocean; the exact track decides rain versus snow, and a 50-mile shift changes everything.";
    } else if (says(/clipper/) || (d != null && d >= 285 && (x.liqRange?.[1] ?? 0) < 0.3)) {
      kind = "an Alberta clipper";
      from = "dropping in fast from western Canada";
      moisture = "very little — clippers run dry";
      learn = "Clippers move fast with little moisture: cold air and usually light snow.";
    } else if (d != null && d >= 160 && d < 235) {
      kind = `a ${temp || ""} storm from the south`.replace("  ", " ");
      from = "coming up from the Gulf Coast and Ohio Valley";
      moisture = "the Gulf of Mexico and the Atlantic";
      learn = "When the low passes west of you, warm air wins: mostly rain. When it passes to the south and east, it's colder and snowier.";
    } else {
      kind = `a ${temp ? temp + " " : ""}system from the west`;
      from = "arriving across the Great Lakes";
      moisture = "limited, mostly off the Great Lakes";
      learn = "Lows that come over the Great Lakes usually bring a front with a burst of rain or snow, then colder, breezy weather.";
    }
  }
  const line = `<b>What kind:</b> ${cap(kind)}${from ? `, ${from}` : ""}.${moisture ? ` Moisture: ${moisture}.` : ""}`;
  return { line, learn, kind, from };
}

function shortStorm(x, data, section, idx) {
  let nwsAmt = x.nws ? (x.snowy ? x.nws.snow : x.nws.liquid) : null;
  if (nwsAmt && nwsAmt.through < x.end - H) nwsAmt = null;
  const what = x.snowy ? "snow" : "rain";
  const when = x.current ? `Now through ${partOfDay(x.end, section)}` : `${cap(partOfDay(x.start, section))} to ${partOfDay(x.end, section)}`;
  const amount = nwsAmt
    ? `<b>${fmtAmt(nwsAmt.inches, x.snowy)}</b> of ${what}${x.p10 != null ? ` (models ${fmtAmt(x.p10, x.snowy)}–${fmtAmt(x.p90, x.snowy)})` : ""}`
    : x.p10 != null
      ? `<b>${fmtAmt(x.p10, x.snowy)}–${fmtAmt(x.p90, x.snowy)}</b> of ${what}`
      : what;
  return `${idx === 0 ? (x.current ? "Storm under way" : "Next storm") : idx === 1 ? "After that" : "Then"}: ${when}, ${amount}.`;
}
function confidenceLine(x, data) {
  const ms = x.models.filter((m) => (x.snowy ? m.snow : m.liquid) != null);
  const v = (m) => (x.snowy ? m.snow : m.liquid);
  const sorted = [...ms].sort((a, b) => v(b) - v(a));
  const ratio = sorted.length > 1 ? v(sorted[0]) / Math.max(v(sorted[sorted.length - 1]), x.snowy ? 0.5 : 0.02) : 1;
  let s =
    ratio < 1.6
      ? "<b>Confidence: high.</b> The major models agree on amounts"
      : ratio < 3
        ? `<b>Confidence: moderate.</b> ${sorted[0].name} is wettest, ${sorted[sorted.length - 1].name} driest`
        : `<b>Confidence: low.</b> ${sorted[0].name} (${fmtAmt(v(sorted[0]), x.snowy)}) and ${sorted[sorted.length - 1].name} (${fmtAmt(v(sorted[sorted.length - 1]), x.snowy)}) are far apart`;
  if (x.onsetSpread >= 6 && !x.current) s += `, and they differ by ~${Math.round(x.onsetSpread)} h on timing`;
  const a = x.current ? Date.now() : x.start - 6 * H,
    before = prevTotal(data.prev, a, x.end + 6 * H),
    now = mean(x.models.map((m) => m.liquid));
  if (before != null && now != null && Math.max(before, now) >= 0.05) {
    const ch = (now - before) / Math.max(before, 0.05);
    s += ch >= 0.25 ? ". Trending wetter since yesterday" : ch <= -0.25 ? ". Trending drier since yesterday" : ". Steady since yesterday";
  }
  return s + ".";
}
function eventText(e, section) {
  const when = cap(partOfDay(e.t, section));
  if (e.kind === "trough") return `${when}: storm system passes`;
  if (e.kind === "ridge") return `${when}: high pressure — dry and milder`;
  if (e.kind === "cold") return `${when}: ${e.gradual ? "cooling" : "cold front"} (~${e.dF}°F colder)`;
  if (e.kind === "warm") return `${when}: warming (~${e.dF}°F warmer)`;
  if (e.kind === "powder") return `${when}: cold northwest flow (best snow quality)`;
  return "";
}
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
function summaryCard(storms, data, section) {
  const items = [];
  let learn = "";
  if (storms.length) {
    const x = storms[0],
      story = stormStory(x, data, section);
    items.push(shortStorm(x, data, section, 0));
    items.push(story.line);
    items.push(confidenceLine(x, data));
    learn = story.learn;
    storms.slice(1).forEach((s, i) => items.push(shortStorm(s, data, section, i + 1)));
  } else items.push("<b>No storms</b> in the next 10 days in any of the major models.");
  // One quote from the forecasters.
  const n = afdNotes(data.afd);
  if (n?.keys?.length) {
    const k = n.keys[0];
    items.push(`<b>NWS forecasters:</b> “${escapeHTML(k.length > 180 ? k.slice(0, 175).replace(/\s\S*$/, "") + "…" : k)}”`);
  }
  const pat = patternLine(section);
  if (pat) items.push(`<b>Pattern:</b> ${pat}`);
  const link = `<button type="button" class="linkish" data-view="afd">NWS forecast discussion ›</button>`;
  return `<article class="card afd-card ins-summary"><div class="ins-head"><h3>The short version</h3>${link}</div><ul>${items
    .map((t) => `<li>${t}</li>`)
    .join("")}</ul>${learn ? `<p class="ins-learn"><b>Good to know:</b> ${escapeHTML(learn)}</p>` : ""}</article>`;
}
/* The pattern in one line ("Wed: warming (~10°F warmer) → Fri: cold front (~15°F colder)."), shared by the
   short version and the story's "Beyond the snow". */
function patternLine(section) {
  const ev = insEvents
    .filter((e) => e.t > Date.now() - 6 * H && e.kind !== "trough")
    .sort((a, b) => a.t - b.t)
    .map((e) => eventText(e, section))
    .filter(Boolean)
    .reduce((acc, t) => {
      const [when, what] = t.split(": ");
      const last = acc[acc.length - 1];
      if (last && last.when === when) last.what += ` and ${what}`;
      else acc.push({ when, what });
      return acc;
    }, [])
    .map((x) => `${x.when}: ${x.what}`)
    .slice(0, 3);
  if (insTrend === "colder") ev.push("late next week turns colder and stormier");
  if (insTrend === "warmer") ev.push("late next week turns warmer and drier");
  return ev.length ? `${ev.join(" → ")}.` : "";
}

/* ---------- Wasatch storm cycle (Utah): every storm in the next 10 days, the 10-day total at this
   point with its ensemble range, and each resort's mid/peak snow per storm. ---------- */
const cycleResorts = () => utah.filter((r) => r.p.length > 1);
const elevOf = (label) => {
  const m = String(label || "").match(/~([\d,]+)\s*ft/);
  return m ? +m[1].replace(/,/g, "") : null;
};
let cycleCache = null;

function cycleFetch() {
  if (cycleCache && Date.now() - cycleCache.time < 10 * 60000) return cycleCache.promise;
  const pts = cycleResorts().flatMap((r) => r.p);
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  Object.entries({
    latitude: pts.map((q) => q[0]).join(","),
    longitude: pts.map((q) => q[1]).join(","),
    hourly: "precipitation,temperature_700hPa",
    models: INS_MODELS.map((m) => m[1]).join(","),
    forecast_hours: 240,
    past_hours: 6,
    timezone: "UTC",
    precipitation_unit: "inch",
    temperature_unit: "fahrenheit",
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const promise = getJSON(u.toString()).then((j) => (Array.isArray(j) ? j : [j]));
  cycleCache = { time: Date.now(), promise };
  promise.catch(() => (cycleCache = null));
  return promise;
}

/* Model-average snow (in) at one point between a and b: each model's hourly liquid × a snow ratio from its own
   700 mb temperature, counted only when the snow level estimated from that temperature is below the point. */
function pointSnow(j, elevFt, a, b) {
  if (!j?.hourly?.time || elevFt == null) return null;
  const t = j.hourly.time.map(insT);
  const per = INS_MODELS.map(([, id]) => {
    const pr = j.hourly[`precipitation_${id}`] || [],
      tf = j.hourly[`temperature_700hPa_${id}`] || [];
    let tot = 0,
      any = false;
    for (let i = 0; i < t.length; i++) {
      if (t[i] < a || t[i] >= b || !Number.isFinite(pr[i])) continue;
      any = true;
      const lvl = snowLevelAt(null, t[i], tf[i]);
      if (lvl == null) continue;
      tot += pr[i] * (lvl <= elevFt - 300 ? slrFor(tf[i]) : lvl <= elevFt + 300 ? slrFor(tf[i]) / 2 : 0);
    }
    return any ? tot : null;
  }).filter((v) => v != null);
  return mean(per);
}

/* Ensemble totals at this point between a and b, one per run, using the same snow rule as the resort table
   (snow level and ratio from the model 700 mb temperature, no NWS grid). Runs that end early are left out. */
function memberTotals(data, elevFt, a, b) {
  if (!data.ens?.hourly || elevFt == null) return [];
  const et = data.ens.hourly.time.map(insT),
    factor = snowFactor({ det: data.det, nws: null }, elevFt),
    out = [];
  for (const k of Object.keys(data.ens.hourly)) {
    const m = k.match(/^precipitation_(?:member\d+_)?(.+)$/);
    if (!m || !INS_ENS.includes(m[1])) continue;
    const v = data.ens.hourly[k];
    let tot = 0,
      last = 0;
    for (let i = 0; i < et.length; i++) {
      if (et[i] < a || et[i] >= b || !Number.isFinite(v[i])) continue;
      last = et[i] + H;
      tot += v[i] * factor(et[i]);
    }
    if (last >= b - H) out.push(tot);
  }
  return out.sort((x, y) => x - y);
}

/* Snow between a and b at this point: the middle is the GFS/ECMWF/GEM/ICON average (identical to this point's cell
   in the resort table); the low and high ends are the ensemble 10th/90th percentiles, rescaled so the ensemble
   median lands on that average. The coarser ensembles run dry over the Wasatch, so their raw amounts sit low. */
function cycleRange(data, elevFt, a, b) {
  const mid = pointSnow(data.det, elevFt, a, b),
    tots = memberTotals(data, elevFt, a, b),
    med = quantile(tots, 0.5);
  if (mid == null) return null;
  const k = med != null && med >= 0.3 ? mid / med : null;
  return {
    lo: k != null ? quantile(tots, 0.1) * k : null,
    mid,
    hi: k != null ? quantile(tots, 0.9) * k : null,
    n: tots.length,
  };
}

/* Running 10-day total at this point: model average for the middle line, rescaled ensemble range for the band. */
function cycleBand(data, elevFt) {
  if (!data.det?.hourly || elevFt == null) return null;
  const now = Date.now();
  const steps = Array.from({ length: 11 }, (_, d) => now + d * 24 * H);
  const r = steps.map((t, d) => (d ? cycleRange(data, elevFt, now, t) : { lo: 0, mid: 0, hi: 0, n: 0 }));
  if (!r[10]) return null;
  return {
    steps,
    p10: r.map((x) => x?.lo ?? null),
    p50: r.map((x) => x?.mid ?? null),
    p90: r.map((x) => x?.hi ?? null),
    n: r[10].n,
  };
}

function bandChart(band, storms, section) {
  const w = 560,
    h = 240,
    L = 40,
    R = 14,
    T = 16,
    B = 34,
    pw = w - L - R,
    ph = h - T - B;
  const t0 = band.steps[0],
    t1 = band.steps[band.steps.length - 1];
  const x = (ms) => L + ((ms - t0) / (t1 - t0)) * pw;
  const top = Math.max(4, ...band.p90.filter(Number.isFinite), ...band.p50.filter(Number.isFinite)) * 1.1;
  const y = (v) => T + ph - (v / top) * ph;
  const stepIn = top > 60 ? 20 : top > 30 ? 10 : top > 12 ? 5 : top > 6 ? 2 : 1;
  let grid = "";
  for (let v = 0; v <= top; v += stepIn)
    grid += `<line x1="${L}" x2="${w - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#294858" stroke-width="1"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" fill="#9fb1bc" font-size="14">${v}″</text>`;
  const shades = storms
    .map((s, i) => {
      const a = Math.max(s.start, t0),
        b = Math.min(s.end, t1);
      if (b <= a) return "";
      return `<rect x="${x(a).toFixed(1)}" y="${T}" width="${Math.max(2, x(b) - x(a)).toFixed(1)}" height="${ph}" fill="#79d7e5" opacity="0.08"/><text x="${((x(a) + x(b)) / 2).toFixed(1)}" y="${T + 12}" text-anchor="middle" fill="#cfe2e8" font-size="14" font-weight="600">${i + 1}</text>`;
    })
    .join("");
  const idx = band.steps.map((_, d) => d).filter((d) => Number.isFinite(band.p50[d]));
  const pts = (arr) => idx.map((d) => `${x(band.steps[d]).toFixed(1)},${y(arr[d]).toFixed(1)}`);
  const hasBand = idx.every((d) => Number.isFinite(band.p10[d]) && Number.isFinite(band.p90[d]));
  const area = hasBand ? `<polygon points="${[...pts(band.p90), ...pts(band.p10).reverse()].join(" ")}" fill="#79d7e5" opacity="0.22"/>` : "";
  const line = (arr, extra) => `<polyline points="${pts(arr).join(" ")}" fill="none" stroke="#79d7e5" ${extra}/>`;
  const zone = regionZone(section);
  const labels = band.steps
    .map((ms, d) =>
      d % 2 ? "" : `<text x="${x(ms).toFixed(1)}" y="${h - 12}" text-anchor="middle" fill="#9fb1bc" font-size="14">${d === 0 ? "Now" : new Date(ms).toLocaleDateString("en-US", { weekday: "short", timeZone: zone })}</text>`,
    )
    .join("");
  const last = idx[idx.length - 1];
  const label = `Running snow total over the next 10 days: ${band.shared ? "forecast" : "model average"} ${fmtAmt(band.p50[last], true)}${hasBand ? `, likely range ${fmtAmt(band.p10[last], true)} to ${fmtAmt(band.p90[last], true)}` : ""}.`;
  return `<svg class="ins-plume" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHTML(label)}">${grid}${shades}${area}${hasBand ? line(band.p10, 'stroke-width="1.5" stroke-dasharray="4 4"') + line(band.p90, 'stroke-width="1.5" stroke-dasharray="4 4"') : ""}${line(band.p50, 'stroke-width="3"')}${labels}</svg><p class="ins-legend"><span class="ins-key ins-key-line"></span>${band.shared ? "Forecast (NWS, then the ensemble median)" : "Model average"} ${hasBand ? `<span class="ins-key ins-key-band"></span>Likely range (spread of ${band.n} ensemble runs) ` : ""}<span class="ins-key ins-key-storm"></span>Storm windows</p>`;
}

const stormWindow = (x) => [x.current ? Date.now() : x.start - 6 * H, x.end + 6 * H];
const dayRange = (x, section) => {
  const zone = regionZone(section),
    d = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", timeZone: zone }),
    a = d(x.current ? Date.now() : x.start),
    b = d(x.end);
  return a === b ? a : `${a}–${b}`;
};

/* Running 10-day total from the shared outlook (assets/snowcore.js): forecast line and likely range per day. */
function bandFromOutlook(o) {
  const t0 = Date.parse(o.built);
  const steps = Array.from({ length: 11 }, (_, d) => t0 + d * 24 * H);
  const at = (d) => {
    let i = 0;
    for (let j = 0; j < o.h.length; j++) if (o.h[j] <= d * 24 + 0.5) i = j;
    return i;
  };
  const p = (d, q) => {
    const v = o.members.map((m) => m.cum[at(d)]).filter(Number.isFinite).sort((a, b) => a - b);
    return d === 0 ? 0 : quantile(v, q);
  };
  return { steps, p10: steps.map((_, d) => Math.min(p(d, 0.1) ?? 0, o.mid[at(d)] ?? 0)), p50: steps.map((_, d) => (d === 0 ? 0 : o.mid[at(d)])), p90: steps.map((_, d) => Math.max(p(d, 0.9) ?? 0, o.mid[at(d)] ?? 0)), n: o.members.length, shared: true };
}
function cycleCard(storms, data, section, elevFt, placeName, o, place2Mid = false) {
  const list = storms
    .map((x, i) => {
      const sl = (v) => (Math.round(v / 100) * 100).toLocaleString(); // same rounding as the story
      const lvl = o && x.f && Number.isFinite(x.f.l0) && (x.f.lMax ?? x.f.l0) <= Math.max(0, (o.base ?? o.elev) - 1000)
        ? `Snow level ${o.ski ? "below the base" : "near the ground"}`
        : x.f && Number.isFinite(x.f.l0)
        ? `Snow level ${sl(x.f.l0)}${x.f.lMax - x.f.l0 >= 300 ? ` → ${sl(x.f.lMax)}` : ""}${Number.isFinite(x.f.lMin) && (x.f.lMax ?? x.f.l0) - x.f.lMin >= 300 ? ` → ${sl(x.f.lMin)}` : ""} ft`
        : x.nws?.level
        ? `Snow level ${(Math.round(x.nws.level.max / 100) * 100).toLocaleString()}${Math.round(x.nws.level.max / 100) !== Math.round(x.nws.level.min / 100) ? ` → ${(Math.round(x.nws.level.min / 100) * 100).toLocaleString()}` : ""} ft (NWS)`
        : x.t700mean != null
          ? `Snow level about ${(Math.round(snowLevelAt(null, 0, x.t700mean) / 100) * 100).toLocaleString()} ft (models)`
          : "";
      const q = snowQuality(x.t700mean);
      const r = o ? SnowCore.windowSnow(o, ...stormWindow(x)) : cycleRange(data, elevFt, ...stormWindow(x));
      // A rain storm's header gives rain (NWS amount where it covers, else the ensemble median) with the ensemble
      // range, instead of 0.0″ of snow.
      const rainLiq = Number.isFinite(x.nws?.liquid?.inches) ? x.nws.liquid.inches : x.liqRange?.[1];
      const rainy = x.snowy === false && (!r || (r.hi ?? r.mid ?? 0) < 1) && Number.isFinite(rainLiq) && rainLiq >= 0.05;
      const amt = rainy
        ? `${fmtAmt(rainLiq, false)} rain${Number.isFinite(x.liqRange?.[0]) && Number.isFinite(x.liqRange?.[2]) ? ` <small class="rng">(${fmtAmt(x.liqRange[0], false)}–${fmtAmt(x.liqRange[2], false)})</small>` : ""}`
        : !r ? "–" : r.lo != null ? `${fmtAmt(r.mid, true)} <small class="rng">(${fmtAmt(r.lo, true)}–${fmtAmt(r.hi, true)})</small>` : fmtAmt(r.mid, true);
      return `<li><details${i === 0 ? " open" : ""}><summary><b>Storm ${i + 1}</b><span>${escapeHTML(x.current ? `Now → ${partOfDay(x.end, section)}` : `${cap(partOfDay(x.start, section))} → ${partOfDay(x.end, section)}`)}</span><span class="amt">${amt} here</span><span class="ins-conf ins-conf-${(x.conf || "na").toLowerCase()}">${x.conf ? x.conf + " confidence" : "Confidence n/a"}</span><small>${[lvl, x.f?.quality && x.snowy !== false ? `${x.f.quality} (${x.f.ratio})` : q && x.snowy !== false ? `${q.label} (${q.short})` : ""].filter(Boolean).map(escapeHTML).join(" · ")}</small><span class="ins-open" aria-hidden="true"></span></summary><div class="ins-storm-body">${stormCard(x, section, i, true)}</div></details></li>`;
    })
    .join("");
  const band = o ? bandFromOutlook(o) : cycleBand(data, elevFt);
  const last = band ? band.steps.map((_, d) => d).filter((d) => Number.isFinite(band.p50[d])).pop() : null;
  if (o && last != null) {
    if (o.totals[10].end) band.steps[last] = Date.parse(o.built) + o.totals[10].end * H;
    band.p10[last] = Math.min(o.totals[10].lo, o.totals[10].mid);
    band.p50[last] = o.totals[10].mid;
    band.p90[last] = Math.max(o.totals[10].hi, o.totals[10].mid);
  }
  const totals =
    band && last != null
      ? `<h4>10-day total${placeName ? ` · ${escapeHTML(placeName)}` : ""}</h4><div class="ins-stats"><div><span>Low end</span><strong>${fmtAmt(band.p10[last], true)}</strong><small>ensemble spread, 10th percentile</small></div><div><span>Middle</span><strong>${fmtAmt(band.p50[last], true)}</strong><small>${o ? "same as Snow forecast" : "model average"}</small></div><div><span>High end</span><strong>${fmtAmt(band.p90[last], true)}</strong><small>ensemble spread, 90th percentile</small></div></div>${bandChart(band, storms, section)}`
      : "";
  return `<article class="card afd-card ins-cycle"><div class="ins-head"><h3>${insKind === "utah" ? "Wasatch storm cycle" : "Storms"} · next 10 days</h3><span class="ins-conf">${storms.length} storm${storms.length === 1 ? "" : "s"}</span></div><ol class="ins-cycle-list">${list}</ol>${totals}<p class="ins-cycle-links"><a class="xlink" href="${o?.ski ? `snow/#mountain/${section}/${o.slug}` : `#${section}/${o ? o.slug : WW.place().slug}/snow`}">Snow forecast: day by day, every model run, snow level ›</a> <a class="xlink" href="snow/#forecast/${section}">Compare all mountains ›</a></p><p class="source">${
    o
      ? `Amounts are for ${o.ski ? `the summit (${o.summit.toLocaleString()} ft)` : "ground level"} and match the Snow section (Snow forecast and All mountains): the NWS forecast for its first ~7 days, then the GEFS and ECMWF ensemble median adjusted for this mountain\u2019s terrain (from how the NWS forecast compares with the ensembles here); ranges are the ensemble runs scaled the same way.`
      : place2Mid
        ? "Mid-mountain amounts are the GFS, ECMWF, GEM and ICON average at that elevation, so they differ from the Snow section, which forecasts the summit. Choose Peak above for the numbers that match it."
        : "Amounts use the GFS, ECMWF, GEM and ICON average with snow level and ratio from each model's 700 mb temperature (the shared snow forecast was unavailable)."
  }</p></article>`;
}

async function fillCycleTable(el, key, storms, section, pt) {
  const box = el.querySelector("#ins-cycle-table");
  if (!box) return;
  let res;
  try {
    res = await cycleFetch();
  } catch {
    if (box.isConnected) box.innerHTML = '<div class="error">Resort totals are temporarily unavailable.</div>';
    return;
  }
  if (!box.isConnected || el.dataset.key !== key) return;
  const resorts = cycleResorts();
  const now = Date.now(),
    ten = [now, now + 240 * H];
  let k = 0;
  const rows = resorts.map((r) => {
    const pts = r.p.map((q) => ({ q, j: res[k++], elev: elevOf(q[2]) }));
    const mid = pts[0],
      peak = pts[pts.length - 1];
    const cell = ([a, b]) => [pointSnow(mid.j, mid.elev, a, b), pointSnow(peak.j, peak.elev, a, b)];
    return {
      name: r.name,
      here: r.p.some((q) => q[0] === pt.p[0] && q[1] === pt.p[1]),
      storms: storms.map((x) => cell(stormWindow(x))),
      total: cell(ten),
    };
  });
  rows.sort((a, b) => (b.total[1] ?? -1) - (a.total[1] ?? -1));
  const r0 = (v) => (v == null ? "–" : `${v < 0.5 ? 0 : Math.round(v)}″`);
  const pair = ([m, p]) => (m == null && p == null ? "–" : `${r0(m)} <small>/ ${r0(p)}</small>`);
  const heads = storms.map((x, i) => `Storm ${i + 1}`),
    days = storms.map((x) => dayRange(x, section));
  box.innerHTML = `<div class="model-table-wrap"><table class="model-table ins-cycle-table"><thead><tr><th>Resort</th>${heads
    .map((h, i) => `<th>${escapeHTML(h)}<small>${escapeHTML(days[i])}</small></th>`)
    .join("")}<th>10 days</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr${r.here ? ' class="flag"' : ""}><th>${escapeHTML(r.name)}</th>${r.storms
          .map((c, i) => `<td data-label="${escapeHTML(heads[i])}">${pair(c)}</td>`)
          .join("")}<td data-label="10 days"><b>${pair(r.total)}</b></td></tr>`,
    )
    .join("")}</tbody></table></div><p class="ins-legend">Each cell: mid mountain / peak, model average. Sorted by 10-day peak total.</p>`;
}

/* The forecast story (summary, each storm, extended) from the shared snow outlook; "" when it isn't available. */
// Measured snow from the last storm (NRCS SNOTEL, refreshed hourly on the data branch) for the story's "Recent snow".
let insSnotel = null;
function loadSnotelRecap() {
  return fetch("https://raw.githubusercontent.com/bg197550/weather-window/data/snotel.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (insSnotel = d))
    .catch(() => null);
}
// The model forecast from ~a day before each hour (Open-Meteo previous-runs API) at the SNOTEL sites, summed over
// each site's storm window, so the recap can say whether the storm beat or missed the forecast.
let insPrevFc = null;
async function loadPrevForecast() {
  if (insPrevFc || !insSnotel || typeof ForecastStory === "undefined") return;
  const r = ForecastStory.recap(insSnotel, {});
  if (!r || r.ongoing) return;
  const sites = r.gains.filter((g) => ForecastStory.SNOTEL_SITES[g.triplet]);
  if (sites.length < 2) return;
  const S = sites.map((g) => ForecastStory.SNOTEL_SITES[g.triplet]);
  const u = `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${S.map((x) => x[0]).join(",")}&longitude=${S.map((x) => x[1]).join(",")}&elevation=${S.map((x) => x[2]).join(",")}&hourly=precipitation_previous_day1&past_days=4&forecast_days=1&precipitation_unit=inch&timezone=GMT`;
  try {
    const res = await fetch(u);
    if (!res.ok) return;
    let j = await res.json();
    if (!Array.isArray(j)) j = [j];
    const fc = {};
    sites.forEach((g, i) => {
      const h = j[i]?.hourly;
      if (!h?.time) return;
      let t = 0, n = 0;
      h.time.forEach((tm, k) => {
        const ms = Date.parse(tm + "Z");
        const v = h.precipitation_previous_day1?.[k];
        if (ms > g.baseMs && ms <= g.endMs + 3 * 3600e3 && v != null) { t += v; n++; }
      });
      if (n >= 3) fc[g.triplet] = t;
    });
    insPrevFc = fc;
  } catch {}
}
// Backcountry avalanche danger from the Utah Avalanche Center via avalanche.org's free public map layer.
let insAvy = null,
  insScore = null;
function loadScore() {
  return fetch("https://raw.githubusercontent.com/bg197550/weather-window/data/scorecard.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (insScore = j))
    .catch(() => null);
}
function loadAvy() {
  return fetch("https://api.avalanche.org/v2/public/products/map-layer/UAC")
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (insAvy = j))
    .catch(() => null);
}
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function avyZone(fc, lat, lon) {
  for (const f of fc?.features || []) {
    const g = f.geometry;
    const polys = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
    if (polys.some((p) => p[0] && inRing(lon, lat, p[0]))) return f.properties;
  }
  return null;
}
const AVY_WORD = { 1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Extreme" };
function avyLine(o, short = false) {
  const z = o && o.lat != null && avyZone(insAvy, o.lat, o.lon);
  if (!z || z.off_season) return "";
  const lvl = z.danger_level;
  const what = AVY_WORD[lvl] ? `<b>${AVY_WORD[lvl]}</b> (${lvl} of 5)` : "no danger rating issued today";
  const warn = z.warning?.product ? " <b>Avalanche warning in effect.</b>" : "";
  if (short) return `<p class="ins-avy"><b>Avalanche danger:</b> ${what}.${warn} <a href="${escapeHTML(z.link || "https://utahavalanchecenter.org/")}" target="_blank" rel="noopener">Full forecast ›</a></p>`;
  const adv = AVY_WORD[lvl] && z.travel_advice ? ` ${escapeHTML(z.travel_advice)}` : "";
  return `<p class="ins-avy"><b>Backcountry avalanche danger · ${escapeHTML(z.name)} (UAC):</b> ${what}.${warn}${adv} <a class="xlink" href="${escapeHTML(z.link || "https://utahavalanchecenter.org/")}" target="_blank" rel="noopener">Full forecast ›</a></p>`;
}
function storyData(o, kinds, data, section, sum, pt) {
    const st = ForecastStory.build({ ...o, lat: o.lat ?? pt?.p?.[0], lon: o.lon ?? pt?.p?.[1] }, { section, sum, kinds, afdQuote: "", afdText: data.afd?.afd?.productText || "", pattern: { ...(patternRegimes(insRegional?.reg, section) || {}), mrd: insRegional?.mrd || "", afd: data.afd?.afd?.productText || "", section: section === "ne" ? "ne" : "utah" } }); // NWS key messages have their own card below
    const rc = section === "utah" && insSnotel && ForecastStory.recap ? ForecastStory.recap(insSnotel, { slug: o.slug, tz: o.tz }) : null;
    if (section === "utah" && insScore) st.score = ForecastStory.scorecard(insScore);
    if (rc) st.recap = [rc.text, ForecastStory.verify(rc, insPrevFc, data.afd?.afd?.productText), rc.note].filter(Boolean).join(" ");
    insStoryLevels = st.short;
    return st;
}
function storyCard(o, kinds, data, section, sum, pt) {
  if (!o || typeof ForecastStory === "undefined") return "";
  try {
    const st = storyData(o, kinds, data, section, sum, pt);
    const learn = kinds[0]?.learn;
    return ForecastStory.html(st, {
      esc: escapeHTML,
      title: `Forecast story · ${o.name}`,
      link: `<button type="button" class="linkish" data-view="afd">NWS discussion ›</button>`,
    }).replace(
      "</article>",
      `${learn ? `<p class="ins-learn"><b>Good to know:</b> ${escapeHTML(learn)}</p>` : ""}${section === "utah" ? avyLine(o.lat != null ? o : { lat: pt?.p?.[0], lon: pt?.p?.[1] }) : ""}</article>`,
    );
  } catch (e) {
    console.warn("Forecast story", e);
    return "";
  }
}
/* ---------- The Insights page: short by default, detail on tap ----------
   Open: a written forecast (headline, summary, short term, extended), the next 7 days, nearby 5-day totals.
   Folded: storm details and sources, days 8-10, the pattern, the track record, NWS key messages, hourly, models. */
/* One row per local day from the shared outlook: new snow, rain, highest snow level while it's precipitating, high, wind. */
function dayRows(o, det, storms, section, now = Date.now()) {
  const zone = o.tz || regionZone(section);
  const key = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: zone });
  const hour = (ms) => +new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", hourCycle: "h23", timeZone: zone }) % 24;
  const t0 = Math.floor(Date.parse(o.built) / H) * H;
  const high = (o.ski ? o.summit : o.elev) >= 7000;
  const t = (det?.hourly?.time || []).map(insT),
    spd = det?.hourly ? meanSeries(det, high ? "wind_speed_700hPa" : "wind_speed_10m") : [];
  const days = new Map();
  for (const g of o.segments || []) {
    if (g.date < key(now)) continue;
    const d = days.get(g.date) || { date: g.date, snow: 0, liq: 0, level: null, high: null, wind: null, storms: [] };
    d.snow += g.mid || 0;
    if (Number.isFinite(g.temp)) d.high = d.high == null ? g.temp : Math.max(d.high, g.temp);
    days.set(g.date, d);
  }
  for (const b of o.blocks || []) {
    const d = days.get(key(t0 + ((b.a + b.b) / 2) * H));
    if (!d) continue;
    d.liq += b.liq || 0;
    if ((b.liq || 0) >= 0.01 && Number.isFinite(b.med)) d.level = Math.max(d.level ?? -Infinity, b.med);
    if (Number.isFinite(b.med)) d.any = Math.max(d.any ?? -Infinity, b.med);
  }
  // Far-out days can add up to snow with no single block that's wet in the middle run.
  for (const d of days.values()) if (d.level == null && d.snow >= 0.5 && d.any != null) d.level = d.any;
  t.forEach((ms, i) => {
    const d = days.get(key(ms)),
      h = hour(ms);
    if (d && h >= 8 && h <= 16 && Number.isFinite(spd[i])) d.wind = Math.max(d.wind ?? 0, spd[i]);
  });
  const list = [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 10);
  // A storm belongs to a day when it covers 3 hours or more of it.
  storms.forEach((x, i) => {
    const n = new Map();
    for (let ms = Math.max(x.start, now); ms < x.end; ms += H) n.set(key(ms), (n.get(key(ms)) || 0) + 1);
    for (const d of list) if ((n.get(d.date) || 0) >= 3) d.storms.push(i + 1);
  });
  return { list, high };
}
function daysCard(o, data, storms, section, best) {
  const { list, high } = dayRows(o, data.det, storms, section);
  if (!list.length) return "";
  const top = Math.max(6, ...list.map((d) => d.snow));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: o.tz || regionZone(section) });
  const base = o.base ?? o.elev;
  const row = (d) => {
      const noon = new Date(d.date + "T12:00:00Z");
      const nm = d.date === today ? "Today" : noon.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
      const tags = [d.date === best?.date ? "★ Best morning" : ""].filter(Boolean).join(" · ");
      const rain = d.snow < 0.5 && d.liq >= 0.05 && d.level != null && d.level > base;
      const amt = d.snow >= 0.5 ? `${Math.round(d.snow)}″` : rain ? `${d.liq.toFixed(1)}″ rain` : d.liq >= 0.02 ? "trace" : "–";
      const lvl = d.level == null ? "–" : d.level <= 0 ? "ground" : `${(Math.round(d.level / 100) * 100).toLocaleString()} ft`;
      const mix = d.level != null && d.level > base + 250 && d.liq >= 0.05;
      return `<tr${d.date === best?.date ? ' class="best"' : ""}><th scope="row">${nm} <span>${noon.getUTCDate()}</span>${tags ? `<small>${tags}</small>` : ""}</th><td class="snow"><b>${amt}</b><i aria-hidden="true"><u style="width:${d.snow < 0.5 ? 0 : ((d.snow / top) * 100).toFixed(0)}%"></u></i></td><td>${lvl}${mix ? "<small>rain</small>" : ""}</td><td>${d.high == null ? "–" : `${Math.round(d.high)}°`}</td><td>${d.wind == null ? "–" : d.wind < 5 ? "light" : `${Math.round(d.wind / 5) * 5}`}</td></tr>`;
    };
  const table = (l) => `<table><thead><tr><th scope="col">Day</th><th scope="col">New snow</th><th scope="col">Snow level</th><th scope="col">High</th><th scope="col">Wind mph</th></tr></thead><tbody>${l.map(row).join("")}</tbody></table>`;
  const t10 = o.totals?.[10];
  const band = t10 ? bandFromOutlook(o) : null;
  let total = "";
  if (band) {
    if (t10.end) band.steps[10] = Date.parse(o.built) + t10.end * H;
    band.p10[10] = Math.min(t10.lo, t10.mid);
    band.p50[10] = t10.mid;
    band.p90[10] = Math.max(t10.hi, t10.mid);
    total = `<details class="ins-more"><summary>10-day total: about ${fmtAmt(t10.mid, true)} (likely ${rngAmt(band.p10[10], band.p90[10], true)})</summary>${list.length > 7 ? table(list.slice(7)) : ""}${bandChart(band, storms, section)}<p class="source">${o.ski ? `Snow and high at the summit (${o.summit.toLocaleString()} ft).` : "Snow and high at this elevation."} Overnight snow counts toward the evening it started. Snow level is the highest while precipitation falls; “rain” means it's above ${o.ski ? "the base" : "this elevation"}. Wind is the daytime peak ${high ? "about 10,000 ft up" : "near the ground"}. Days 8–10 are only a trend.</p></details>`;
  }
  return `<article class="card afd-card ins-days"><div class="ins-head"><h3>Day by day</h3><a class="xlink" href="${o.ski ? `snow/#mountain/${section}/${o.slug}` : `#${section}/${o.slug}/snow`}">Snow forecast ›</a></div>${table(list.slice(0, 7))}${total}</article>`;
}
/* "4–12″": one inch mark for the pair. */
const rngAmt = (a, b, snowy) => `${fmtAmt(a, snowy).replace("″", "")}–${fmtAmt(b, snowy)}`;
/* Every source for one storm on one scale, with the site's likely range shaded behind all of them. */
function sourceRows(x, k) {
  const snowy = x.snowy !== false;
  const pick = (m) => (snowy ? m?.snow : m?.liq);
  const out = [];
  const nws = snowy ? k?.official?.nws?.snow : x.nws?.liquid?.inches;
  if (Number.isFinite(nws)) out.push({ name: "NWS forecast", v: nws });
  const nbm = k?.official?.nbm;
  if (nbm && nbm.cover >= 0.8 && Number.isFinite(pick(nbm))) out.push({ name: "National Blend", v: pick(nbm) });
  for (const m of x.models || []) {
    const v = snowy ? m.snow : m.liquid;
    if (Number.isFinite(v)) out.push({ name: m.name, v });
  }
  return out;
}
function sourcesChart(x, k) {
  const rows = sourceRows(x, k);
  if (rows.length < 2 || x.p50 == null) return "";
  const snowy = x.snowy !== false;
  const max = Math.max(x.p90 ?? 0, x.p50, ...rows.map((r) => r.v), snowy ? 1 : 0.1) * 1.04;
  const pc = (v) => `${((Math.max(0, v) / max) * 100).toFixed(1)}%`;
  const track = (v, main) => `<span class="src-track"><i style="left:${pc(x.p10)};width:${(((x.p90 - x.p10) / max) * 100).toFixed(1)}%"></i><b class="${main ? "main" : ""}" style="left:${pc(v)}"></b></span>`;
  const where = (v) => (v > x.p90 + (snowy ? 0.5 : 0.05) ? " above" : v < x.p10 - (snowy ? 0.5 : 0.05) ? " below" : "");
  return `<div class="ins-src"><h5>What each source says</h5><ul><li class="main"><span>This forecast</span>${track(x.p50, true)}<em>${fmtAmt(x.p50, snowy)}</em></li>${rows
    .map((r) => `<li><span>${escapeHTML(r.name)}</span>${track(r.v)}<em>${fmtAmt(r.v, snowy)}${where(r.v) ? `<small>${where(r.v)}</small>` : ""}</em></li>`)
    .join("")}</ul><p class="source">Striped band: likely range, 8 in 10 runs.</p></div>`;
}
function stormSection(x, i, s, k, o, section) {
  const snowy = x.snowy !== false;
  const lv = (v) => (Math.round(v / 100) * 100).toLocaleString();
  const f = x.f,
    base = o.base ?? o.elev;
  let level = "–",
    note = "";
  if (f && Number.isFinite(f.l0)) {
    const pts = [f.l0];
    if (f.lMax - f.l0 >= 300) pts.push(f.lMax);
    if (pts.at(-1) - f.lMin >= 300) pts.push(f.lMin);
    level = f.lMax <= 0 ? "Ground" : `${pts.map((v) => (v < 50 ? "ground" : lv(v))).join(" → ")}${pts.at(-1) < 50 ? "" : " ft"}`;
    note = f.lMax > base + 250 ? (o.ski ? `Rain or mix at the ${base.toLocaleString()} ft base` : "Rain or mix here") : o.ski ? "All snow at the base" : f.mixed ? "Near the rain line here" : "Snow here";
  }
  const dry = !snowy && (x.p50 ?? 0) < 0.01; // most runs miss us: say so instead of "0.00″ rain"
  // One line under the storm's name: snow level, what it means here, and the kind of snow.
  const line = [level === "–" ? "" : `Snow level ${level}`, note.startsWith("Rain") || note.startsWith("Near") ? note.toLowerCase() : "", snowy && f?.quality ? `${f.quality.toLowerCase()}${f.mixed ? "" : ` (${f.ratio})`}` : ""].filter(Boolean).join(" · ");
  const notes = s?.notes || [];
  const li = (n) => `<li><b>${escapeHTML(n.label)}:</b> ${escapeHTML(n.text)}</li>`;
  const conf = notes.find((n) => n.label === "Confidence");
  const more = notes.filter((n) => n !== conf);
  // Local knowledge, kept as words until past storms show how much it's worth in inches.
  const local = i > 0 && o.slug === "deer-valley" && snowy && x.dir700 >= 190 && x.dir700 < 248 ? "Deer Valley tends to do well in southwest flow; that isn't in these amounts." : "";
  return `<li><details><summary><b>${escapeHTML(x.current ? `Now → ${partOfDay(x.end, section)}` : `${cap(partOfDay(x.start, section))} → ${partOfDay(x.end, section)}`)}</b><span class="amt">${dry ? "Likely dry" : `${fmtAmt(x.p50, snowy)}${snowy ? "" : " rain"}`} ${x.p10 != null && !dry ? `<small class="rng">(${rngAmt(x.p10, x.p90, snowy)})</small>` : ""}</span><span class="ins-conf ins-conf-${(x.conf || "na").toLowerCase()}">${x.conf ? `${x.conf} confidence` : "Too far out to rate"}</span>${line ? `<small>${escapeHTML(line)}</small>` : ""}<span class="ins-open" aria-hidden="true"></span></summary><div class="ins-storm-body"><div class="ins-storm-cols"><div>${s ? `<p>${escapeHTML(s.brief)}</p>` : ""}${conf ? `<p><b>Confidence:</b> ${escapeHTML(conf.text)}</p>` : ""}${local ? `<p>${local}</p>` : ""}</div>${sourcesChart(x, k)}</div><details class="ins-more"><summary>Odds, storm track and model details</summary>${s?.across ? `<p>${escapeHTML(s.across)}</p>` : ""}${more.length ? `<ul class="ins-notes">${more.map(li).join("")}</ul>` : ""}${stormCard(x, section, i, true, true)}</details></div></details></li>`;
}
/* Five-day totals at this region's mountains, most snow first, from the same summary as the Snow section. */
function nearbyRows(sum, o, section, n = 8) {
  const all = Object.values(sum?.places || {})
    .filter((p) => p.ski && p.section === section && Number.isFinite(p.totals?.[5]?.mid) && Date.now() - Date.parse(p.built) < 12 * H)
    .map((p) => ({ name: p.name, slug: p.slug, v: p.slug === o.slug ? (o.totals?.[5]?.mid ?? p.totals[5].mid) : p.totals[5].mid, here: p.slug === o.slug }))
    .sort((a, b) => b.v - a.v);
  const top = all.slice(0, n),
    me = all.find((p) => p.here);
  if (me && !top.includes(me)) top[top.length - 1] = me;
  return top;
}
function nearbyCard(sum, o, section) {
  const rows = nearbyRows(sum, o, section);
  if (rows.length < 2) return "";
  return `<article class="card afd-card ins-near"><div class="ins-head"><h3>Nearby 5-day snow</h3><a class="xlink" href="snow/#forecast/${section}">All mountains ›</a></div><ol>${rows.map((r) => `<li${r.here ? ' class="here"' : ""}><a href="#${section}/${r.slug}/insights"${r.here ? ' aria-current="page"' : ""}>${escapeHTML(r.name)}</a><b>${fmtAmt(r.v, true)}</b></li>`).join("")}</ol></article>`;
}
function insightsPage(st, storms, kinds, o, data, section, pt, sum) {
  const best = st.bottom?.find((b) => b.date) || null;
  const avy = section === "utah" && o.ski ? avyLine(o.lat != null ? o : { lat: pt?.p?.[0], lon: pt?.p?.[1] }, true) : "";
  const li = (n) => `<li><b>${escapeHTML(n.label)}:</b> ${escapeHTML(n.text)}</li>`;
  // Written like a daily forecast: headline, summary, short term, extended. The tables beside it carry the numbers.
  const A = st.article;
  const local = o.slug === "deer-valley" && storms[0]?.dir700 >= 190 && storms[0]?.dir700 < 248 ? " Deer Valley tends to do well in southwest flow; that isn't in these amounts." : "";
  const issued = new Date(o.built).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: o.tz || regionZone(section) });
  const top = `<article class="card afd-card ins-story ins-article"><h3>${escapeHTML(A.headline)}</h3><p class="ins-by">${o.ski ? `Summit, ${o.summit.toLocaleString()} ft` : "At this elevation"} · Updated ${issued} · <button type="button" class="linkish" data-view="afd">NWS discussion ›</button></p><h4>Summary</h4><p>${escapeHTML(A.summary)}</p>${A.short.length ? `<h4>Short term forecast</h4>${A.short.map((q, i) => `<p><b>${escapeHTML(q.when)}:</b> ${escapeHTML(q.text)}${i ? "" : local}</p>`).join("")}` : ""}${A.extended ? `<h4>Extended forecast</h4><p>${escapeHTML(A.extended)}</p>` : ""}${avy}</article>`;
  // Each story paragraph goes with the first listed storm it overlaps; one storm never appears twice.
  const used = new Set();
  const items = storms
    .map((x0, i) => {
      // A light storm that could still bring an inch or more is a snow storm here, not "0.00″ rain".
      const fs = x0.f?.snow;
      const x = x0.snowy === false && fs && fs.hi >= 1 ? { ...x0, snowy: true, p10: fs.lo, p50: fs.mid, p90: fs.hi, shared: true, dist: fs.vals?.length ? sharedDist(fs.vals) : x0.dist } : x0;
      const s = st.short.find((q) => !used.has(q) && q.fromMs < x.end && q.toMs > (x.current ? Date.now() : x.start));
      if (s) used.add(s);
      return stormSection(x, i, s, kinds[i], o, section);
    })
    .join("");
  const big = st.big || [],
    cpc = big.filter((b) => /^Climate Prediction/.test(b.label)),
    near = big.filter((b) => !cpc.includes(b));
  const fold = (title, body) => (body ? `<details class="ins-ref"><summary>${title}</summary><div class="card afd-card ins-story">${body}</div></details>` : "");
  const later = fold("Further out: the pattern to day 14", `${st.extended ? `<p>${escapeHTML(st.extended)}</p>` : ""}${near.length || cpc.length ? `<ul class="ins-notes">${[...near, ...cpc].map(li).join("")}</ul>` : ""}`);
  const rec = fold("How the forecast has done", `${st.recap ? `<h4>Last storm</h4><p>${escapeHTML(st.recap)}</p>` : ""}${st.score ? `<h4>This season</h4><p>${escapeHTML(st.score)}</p>` : ""}`);
  const nws = afdCard(data.afd, section);
  const details = storms.length ? `<details class="ins-ref"><summary>Storm details: what each model says</summary><div class="card afd-card ins-cycle"><ol class="ins-cycle-list">${items}</ol></div></details>` : "";
  return `${top}<div class="ins-side">${daysCard(o, data, storms, section, best)}${nearbyCard(sum, o, section)}</div><div class="ins-folds">${details}${later}${rec}${nws ? `<details class="ins-ref"><summary>NWS key messages</summary>${nws}</details>` : ""}</div>`;
}
async function loadInsights(pt, section) {
  const el = document.querySelector("#ins");
  if (!el) return;
  el.innerHTML = '<article class="card afd-card"><div class="state">Loading storm totals, model ensembles and the NWS discussion…</div></article>';
  // The shared snow outlook (same numbers as the Snow tab) for the place's summit, or a town's ground level.
  const owner = [...utah, ...ne].find((x) => x.p.some((q) => q[0] === pt.p[0] && q[1] === pt.p[1]));
  const basis = owner && (owner.p.length === 1 || owner.p[owner.p.length - 1] === owner.p.find((q) => q[0] === pt.p[0] && q[1] === pt.p[1]));
  const outlookP = basis && typeof SnowCore !== "undefined" ? Promise.race([SnowCore.forPlace(owner, section).catch(() => null), new Promise((r) => setTimeout(() => r(null), 12000))]) : Promise.resolve(null);
  const sumP = basis && typeof SnowCore !== "undefined" ? SnowCore.summary().catch(() => null) : Promise.resolve(null);
  const snoP =
    section === "utah"
      ? Promise.race([Promise.all([(insSnotel ? Promise.resolve() : loadSnotelRecap()).then(loadPrevForecast), insAvy ? null : loadAvy(), insScore ? null : loadScore()]), new Promise((r) => setTimeout(r, 8000))])
      : Promise.resolve();
  const regP = Promise.race([regionalFetch(section).catch((e) => (console.warn("Regional view", e), null)), new Promise((r) => setTimeout(() => r(null), 12000))]);
  const mrdP = Promise.race([pmdFetch("MRD").catch(() => ""), new Promise((r) => setTimeout(() => r(""), 8000))]);
  const nbmP = outlookP.then((o) => Promise.race([nbmFetch(pt.p[0], pt.p[1], o ? (o.ski ? o.summit : o.elev) : null).catch(() => null), new Promise((r) => setTimeout(() => r(null), 8000))]));
  const [data, o, sum, , reg, mrd, nbm] = await Promise.all([insFetch(pt.p), outlookP, sumP, snoP, regP, mrdP, nbmP]);
  insRegional = { reg, mrd, nbm };
  if (!el.isConnected || el.dataset.key !== pt.p.slice(0, 2).join(",")) return;
  let html = "",
    paged = false, // the full page was built, NWS key messages included
    cycle = null;
  if (data.det?.hourly) {
    const elevFt = data.nws?.forecast?.elevation?.value != null ? data.nws.forecast.elevation.value * 3.28084 : elevOf(pt.p[2]);
    const [lat, lon] = pt.p;
    const wasatch = lat > 40.1 && lat < 41.5 && lon > -112.2 && lon < -111.1;
    const place = (section === "utah" ? utah : ne).find((x) => x.p.some((q) => q[0] === lat && q[1] === lon));
    insKind = place?.searched ? (wasatch ? "utah" : "other") : section;
    insHigh = insKind === "utah" || (elevFt ?? 0) > 4500;
    const storms = joinClose(nwsTiming(findStorms(data.det), data.nws?.grid))
      .map((s) => analyzeStorm(s, data, section, elevFt))
      .filter((x) => (x.liqRange[1] ?? 0) >= 0.03 || x.models.filter((m) => m.liquid >= 0.05).length >= 2);
    if (o)
      for (const x of storms) {
        const w = SnowCore.windowSnow(o, ...stormWindow(x));
        // The story and this list read one set of storm facts (amounts, snow level, quality, water).
        const f = typeof ForecastStory !== "undefined" ? ForecastStory.facts(o, ...stormWindow(x)) : null;
        if (f) Object.assign(w, { lo: f.snow.lo, mid: f.snow.mid, hi: f.snow.hi });
        x.f = f;
        if (!x.snowy && w.mid < 1) continue;
        Object.assign(x, { snowy: true, p10: w.lo, p50: w.mid, p90: w.hi, snowRange: [w.lo, w.mid, w.hi], shared: true });
        // Bucket shares from the very runs behind the range (already scaled to NWS), so the bars can't show amounts
        // the range rules out.
        if (w.values?.length >= 5) x.dist = sharedDist(w.values);
      }
    // Single-model amounts from the shared outlook, so the storm table, the story and the Forecast range chart agree.
    if (o && SnowCore.modelWindow)
      for (const x of storms) {
        const own = Object.fromEntries(SnowCore.modelWindow(o, ...stormWindow(x)).filter((m) => m.full && Number.isFinite(m.liq)).map((m) => [m.name, { snow: m.snow, raw: m.raw, liq: m.liq }]));
        x.modelSnow = own;
        for (const m of x.models) if (own[m.name]) Object.assign(m, { snow: own[m.name].snow, raw: own[m.name].raw, liquid: own[m.name].liq });
      }
    updatePatternSignals(data, section);
    const trendOf = (x) => ({ before: prevTotal(data.prev, x.current ? Date.now() : x.start - 6 * H, x.end + 6 * H), now: mean(x.models.map((m) => m.liquid)) });
    insStoryLevels = [];
    const kinds = storms.map((x) => {
        const win = o ? stormWindow(x) : null;
        const track = stormTrack(insRegional?.reg, { lat: pt.p[0], lon: pt.p[1] }, ...(win || [x.start, x.end]));
        const nw = win || [x.start, x.end];
        const official = { nws: x.nws?.snow ? { snow: x.nws.snow.inches, full: x.nws.snow.full, through: x.nws.snow.through } : null, nbm: nbmWindow(insRegional?.nbm, nw[0], nw[1]) };
        return { start: x.start, end: x.end, win, current: x.current, nwsLiq: x.nws?.liquid?.inches, official, merged: x.merged || null, gap: x.gap || null, trend: trendOf(x), track, modelSnow: x.modelSnow || null, versus: o && SnowCore.versusText ? SnowCore.versusText(o, win[0], win[1]) : "", ...stormStory(x, data, section) };
      });
    let st = null;
    if (o && typeof ForecastStory !== "undefined")
      try {
        st = storyData(o, kinds, data, section, sum, pt);
      } catch (e) {
        console.warn("Forecast story", e);
      }
    // One confidence per storm: the story's, which also weighs what the NWS forecasters say.
    for (const x of storms) {
      const s = insStoryLevels.find((q) => q.level && q.fromMs < x.end && q.toMs > x.start);
      if (s) x.conf = CONF_WORD[s.level];
    }
    if (st) {
      paged = true;
      html += insightsPage(st, storms, kinds, o, data, section, pt, sum);
      cycle = storms;
    } else if (storms.length) {
      // No shared outlook for this place: the storm list and the model summary on their own.
      const which = place && !place.searched ? `${place.name}${place.p.length > 1 ? ` ${pt.p[2]?.split(" · ")[0]?.toLowerCase() || ""}` : ""}` : "";
      html += cycleCard(storms, data, section, elevOf(pt.p[2]) ?? elevFt, which.trim(), o, !basis);
      cycle = storms;
    }
    if (!st) html += summaryCard(storms, data, section);
    html += storms.length || st
      ? ""
      : `<article class="card afd-card ins-storm"><h3>No storm in sight</h3><p>None of the GFS, ECMWF, GEM or ICON models show a meaningful precipitation event (0.05″ liquid or more) in the next 10 days.</p></article>`;
  } else {
    // Insights' own model data failed (often Open-Meteo's free limit); the story only needs the shared snow outlook.
    html += storyCard(o, [], data, section, sum, pt);
    html += '<article class="card afd-card"><h3>Model guidance</h3><div class="error">Model data is temporarily unavailable.</div></article>';
  }
  if (!paged) html += afdCard(data.afd, section);
  // A plain copy of the storms this view shows, for the saved text snapshot (scripts/capture-pages.mjs). Nothing on the
  // page reads it.
  try {
    const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
    const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
    window.insLast = {
      key: el.dataset.key,
      section,
      at: new Date().toISOString(),
      storms: (cycle || []).map((x) => {
        const w = stormWindow(x),
          tr = stormTrack(insRegional?.reg, { lat: pt.p[0], lon: pt.p[1] }, ...w),
          nbm = nbmWindow(insRegional?.nbm, ...w),
          fam = {};
        for (const m of x.members || []) (fam[INS_ENS_NAMES[m.model] || m.model] ||= []).push(m);
        return {
          start: iso(x.start),
          end: iso(x.end),
          window: w.map(iso),
          current: !!x.current,
          snowy: !!x.snowy,
          confidence: x.conf || null,
          site: x.snowy ? { snowLo: r2(x.p10), snow: r2(x.p50), snowHi: r2(x.p90) } : null,
          liquidRange: (x.liqRange || []).map(r2),
          nws: x.nws ? { snow: r2(x.nws.snow?.inches), snowThrough: iso(x.nws.snow?.through), liquid: r2(x.nws.liquid?.inches), snowLevelFt: x.nws.level ?? null } : null,
          models: (x.models || []).map((m) => ({ name: m.name, liquid: r2(m.liquid), snow: r2(m.snow), rawSnow: r2(m.raw), onset: iso(m.onset), end: iso(m.end) })),
          ensembles: Object.entries(fam).map(([name, ms]) => {
            const l = ms.map((m) => m.liquid).sort((a, b) => a - b),
              s = ms.map((m) => m.snow).sort((a, b) => a - b);
            return { name, runs: ms.length, liquid: r2(quantile(l, 0.5)), snow: r2(quantile(s, 0.5)), snowLo: r2(quantile(s, 0.1)), snowHi: r2(quantile(s, 0.9)) };
          }),
          nbm: nbm ? { liquid: r2(nbm.liq), snow: r2(nbm.snow), cover: r2(nbm.cover) } : null,
          hrrr: tr?.hrrr ? { liquid: r2(tr.hrrr.liq), cover: r2(tr.hrrr.cover), through: iso(tr.hrrr.throughMs) } : null,
          regional: (tr?.models || []).map((m) => ({ name: m.name, liquidHere: r2(m.liq), wettestArea: m.top })),
          dir700: Number.isFinite(x.dir700) ? Math.round(x.dir700) : null,
          t700min: r2(x.t700min),
        };
      }),
    };
  } catch (e) {
    window.insLast = { key: el.dataset.key, section, at: new Date().toISOString(), error: String(e) };
  }
  el.innerHTML = html;
  el.querySelectorAll("[data-view]").forEach(
    (b) =>
      (b.onclick = () => {
        view[section] = b.dataset.view;
        forecastView();
        content.scrollIntoView({ block: "start" });
      }),
  );
}

window.loadInsights = loadInsights;
window.insCache = insCache;
})();
