/* One snow calculation for the whole site (Snow tab, Snow report table and map, Insights).
   Runs in the browser (classic script: defines SnowCore) and in Node (scripts/update-snow-outlook.mjs builds the
   dashboard mountains every 3 hours, so every page reads the same numbers).

   Basis: ski areas are forecast at their summit; towns at ground level.
   Middle number: the NWS gridded snowfall while it lasts (about 7 days), then the ensemble median added on top,
   times the mountain's terrain correction.
   Range: every GEFS and ECMWF ensemble run, scaled so their middle matches NWS over the NWS days, and by the same
   terrain correction after that.
   Terrain correction: the 18–25 km ensembles can't tell Little Cottonwood from the Park City ridgeline; the 2.5 km
   NWS grid can. Each run compares NWS with the ensemble median over the NWS days at that mountain. The correction
   blends this run's ratio (trusted more the more snow it is based on) with the mountain's long-run ratio from earlier
   runs (opts.ratio, kept by the outlook job), so a light week doesn't swing it.
   Snow level: a model's own freezing level when it gives one; otherwise worked out from its 700 mb temperature AND its
   temperature at the forecast elevation (freezingBetween), so a 24°F New England summit is never called rain.
   Water: NWS liquid while it lasts, then the ensemble median, carried the same way as the snow.
   Totals: whole days (each ends at 6am), so "Next 5 days" is the sum of the first five day cards.
   Snow from rain: each run's liquid × a snow ratio from its temperature, counted as snow when its snow level
   (freezing level − 1,100 ft) is below the basis elevation (half within ±250 ft). */
const SnowCore = (() => {
  const M2FT = 3.28084,
    H = 3600000,
    LEVEL_OFFSET = 1100,
    MIX = 250;
  const DET = [
    { id: "ecmwf_ifs025", label: "ECMWF", color: "#e69f00", dash: "9 4" },
    { id: "gfs_seamless", label: "GFS", color: "#f0e442", dash: "" },
    { id: "icon_seamless", label: "ICON", color: "#cc79a7", dash: "2 3" },
    { id: "gem_seamless", label: "GEM", color: "#ff8a5c", dash: "12 3 2 3" },
    { id: "ncep_hrrr_conus", label: "HRRR", color: "#3cc79a", dash: "1 3" },
    { id: "ncep_nbm_conus", label: "NBM", color: "#c5d3dc", dash: "6 2 1 2 1 2" },
  ];
  const FAM = { ncep_gefs025: "GEFS", ecmwf_ifs025_ensemble: "ECMWF ENS" };
  /* Ski areas on the dashboard: summit point and elevations (ft). Key = slug of the dashboard name. */
  const MOUNTAINS = {
    "park-city-mountain": { lat: 40.6214, lon: -111.5588, base: 6800, summit: 10026 },
    "deer-valley": { lat: 40.60884, lon: -111.48047, base: 6530, summit: 9570 },
    "canyons-resort": { lat: 40.65793, lon: -111.59575, base: 6800, summit: 9990 },
    alta: { lat: 40.56784, lon: -111.63826, base: 8530, summit: 10550 },
    snowbird: { lat: 40.56106, lon: -111.64522, base: 7760, summit: 11000 },
    solitude: { lat: 40.60156, lon: -111.61403, base: 7988, summit: 10488 },
    brighton: { lat: 40.59023, lon: -111.59742, base: 8755, summit: 10500 },
    snowbasin: { lat: 41.19994, lon: -111.88244, base: 6391, summit: 9350 },
    "stratton-mountain": { lat: 43.0959, lon: -72.9214, base: 1872, summit: 3875 },
    killington: { lat: 43.6045, lon: -72.8201, base: 1165, summit: 4241 },
    stowe: { lat: 44.5437, lon: -72.8143, base: 1559, summit: 3625 },
    gunstock: { lat: 43.5256, lon: -71.3784, base: 900, summit: 2267 },
    bromley: { lat: 43.2278, lon: -72.9386, base: 1950, summit: 3284 },
    "jay-peak": { lat: 44.9242, lon: -72.5256, base: 1815, summit: 3862 },
    loon: { lat: 44.036, lon: -71.6214, base: 860, summit: 3050 },
    "sunday-river": { lat: 44.4635, lon: -70.896, base: 800, summit: 3140 },
    sugarloaf: { lat: 45.0314, lon: -70.3131, base: 1417, summit: 4237 },
    wachusett: { lat: 42.4887, lon: -71.8868, base: 1000, summit: 2006 },
    "ski-sundown": { lat: 41.887, lon: -72.935, base: 450, summit: 1075 },
    "mohawk-mountain": { lat: 41.83, lon: -73.3065, base: 960, summit: 1600 },
  };
  const TZ = { utah: "America/Denver", ne: "America/New_York" };

  /* ---------- small helpers ---------- */
  const fin = Number.isFinite;
  function quant(sorted, p) {
    if (!sorted.length) return null;
    const i = (sorted.length - 1) * p,
      a = Math.floor(i),
      b = Math.ceil(i);
    return sorted[a] + (sorted[b] - sorted[a]) * (i - a);
  }
  const med = (arr) => quant(arr.filter(fin).sort((a, b) => a - b), 0.5);
  const SLR = [
    [10, 17],
    [15, 16],
    [20, 14],
    [24, 12],
    [28, 10],
    [32, 8],
    [34, 7],
  ];
  /* Snow-to-liquid ratio from the temperature (°F): 8:1 at 32°F, 16–17:1 in the teens and colder. */
  function snowRatio(tF) {
    if (!fin(tF)) return 12;
    if (tF <= SLR[0][0]) return SLR[0][1];
    for (let i = 1; i < SLR.length; i++) {
      const [t1, r1] = SLR[i - 1],
        [t2, r2] = SLR[i];
      if (tF <= t2) return r1 + ((tF - t1) / (t2 - t1)) * (r2 - r1);
    }
    return 7;
  }
  /* Share falling as snow at elevFt: from the snow level when known, otherwise from the temperature there. */
  function snowShare(levelFt, elevFt, tF) {
    if (fin(levelFt) && fin(elevFt)) return levelFt <= elevFt - MIX ? 1 : levelFt >= elevFt + MIX ? 0 : (elevFt + MIX - levelFt) / (2 * MIX);
    return !fin(tF) ? 0 : tF <= 34 ? 1 : tF >= 38 ? 0 : (38 - tF) / 4;
  }
  const hourSnow = (liq, tF, levelFt, elevFt) => (liq > 0 ? liq * snowRatio(tF) * snowShare(levelFt, elevFt, tF) : 0);
  function freezingFt(t700F, z700ft) {
    if (!fin(t700F) || !fin(z700ft)) return null;
    return z700ft + ((t700F - 32) / 1.8 / 0.0065) * M2FT;
  }
  /* Freezing level (ft) for a model that doesn't report one. Extrapolating down from 700 mb (~10,000 ft) alone puts it
     thousands of feet too high when cold air is dammed at low levels (nor'easters), so below 700 mb the temperature at
     the forecast elevation decides: under freezing there, the level is below it; above, it's where the line between the
     two temperatures crosses 32°F. Warm air aloft over cold ground (sleet, freezing rain) keeps the higher level. */
  const Z850 = 4800; // usual height of the 850 mb level, ft
  function freezingBetween(t700F, z700ft, tF, elevFt, t850F) {
    const raw = freezingFt(t700F, z700ft);
    // A low summit with the 850 mb temperature known: a warm layer up there melts snow on its way down (sleet, freezing
    // rain or rain below), however cold the summit is; without one, the change happens between the summit and 850 mb.
    if (raw != null && fin(t850F) && fin(tF) && fin(elevFt) && elevFt < Z850 - 500) {
      if (t850F > 32) return t700F < 32 ? Z850 + ((t850F - 32) / (t850F - t700F)) * (z700ft - Z850) : raw;
      if (tF > 32) return elevFt + ((tF - 32) / (tF - t850F)) * (Z850 - elevFt);
    }
    if (raw == null || !fin(tF) || !fin(elevFt) || elevFt > z700ft - 1500 || t700F > 32) return raw;
    if (tF <= 32) return Math.min(raw, elevFt - ((32 - tF) / 1.8 / 0.0065) * M2FT);
    return elevFt + ((tF - 32) / (tF - t700F)) * (z700ft - elevFt);
  }
  /* Open-Meteo sends heights in feet when Fahrenheit is requested; models without data report "undefined". */
  function heightToFt(resp, word) {
    const u = Object.entries(resp?.hourly_units || {}).find(([k, v]) => k.includes(word) && (v === "ft" || v === "m"))?.[1];
    return u === "ft" ? 1 : M2FT;
  }
  /* "precipitation_member07_ncep_gefs025" → key "ncep_gefs025#07". */
  function seriesOf(hourly, v) {
    const re = new RegExp(`^${v}(?:_member(\\d+))?(?:_(.+))?$`);
    const out = new Map();
    for (const [k, vals] of Object.entries(hourly || {})) {
      const m = k.match(re);
      if (!m || /^probability/.test(m[2] || "")) continue;
      out.set(`${m[2] || ""}#${m[1] || "00"}`, { model: m[2] || "", member: m[1] || "00", values: vals });
    }
    return out;
  }
  function localHourKey(ms, tz) {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date(ms))
        .map((x) => [x.type, x.value]),
    );
    return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
  }
  /* NWS validTime "2026-11-13T18:00:00+00:00/PT6H" → [from, to] in ms. */
  function span(validTime) {
    const [stamp, dur] = validTime.split("/");
    const m = dur.match(/P(?:(\d+)D)?T?(?:(\d+)H)?/);
    const a = Date.parse(stamp);
    return [a, a + ((+(m?.[1] || 0)) * 24 + +(m?.[2] || 0)) * H];
  }

  /* ---------- places ---------- */
  /* place: { name, section, slug?, lat, lon, base?, summit?, town? } — basis elevation = summit for ski areas. */
  function placeFor(p, section) {
    const id = p.slug || slugOf(p.name),
      m = MOUNTAINS[id] || (p.ski ? { lat: p.p[0][0], lon: p.p[0][1], base: p.ski.base, summit: p.ski.summit } : null);
    if (m) return { name: p.name, slug: id, section, lat: m.lat, lon: m.lon, base: m.base, summit: m.summit, elev: m.summit, ski: true };
    const q = p.p ? p.p[0] : [p.lat, p.lon];
    return { name: p.name, slug: id, section, lat: q[0], lon: q[1], town: true, zone: p.zone || null };
  }
  const slugOf = (s) =>
    String(s)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  /* ---------- fetching ---------- */
  const RETRY_MS = [2000, 5000, 10000, 20000];
  async function fetchJSON(url, ua) {
    // In the browser, share downloads with the page's other panels (common.js getJSON).
    if (!ua && typeof getJSON === "function") return getJSON(url);
    // Data jobs: connections often drop for a moment, so retry the one request, not the whole mountain. Otherwise a
    // mountain ends up without its model lines or its warm-layer check while its neighbours have them.
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(url, ua ? { headers: { "User-Agent": ua, Accept: "application/geo+json" } } : { headers: { Accept: "application/json" } });
        if (r.ok) return await r.json();
        const e = Error(String(r.status));
        e.final = r.status < 500 && r.status !== 429;
        throw e;
      } catch (e) {
        if (e.final || attempt >= RETRY_MS.length) throw e;
        await new Promise((ok) => setTimeout(ok, RETRY_MS[attempt]));
      }
    }
  }
  function omURL(base, params) {
    const u = new URL(base);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.toString();
  }
  /* Everything one place needs. nwsUA: User-Agent for api.weather.gov in Node (browsers send their own). */
  /* NWS grid squares are 2.5 km, which flattens summits. With search > 0, also check the squares around the
     point and use the highest one, so a summit forecast comes from the highest terrain NWS models there. */
  const gridOf = (g, cell) => ({ snow: g.snowfallAmount?.values || [], water: g.quantitativePrecipitation?.values || [], temp: g.temperature?.values || [], updated: g.updateTime || null, elevM: g.elevation?.value ?? null, cell });
  async function nwsGrid(pl, ua, search, cell) {
    if (cell) {
      // A summit square found earlier by the outlook job: one request.
      const g = (await fetchJSON(`https://api.weather.gov/gridpoints/${cell}`, ua)).properties;
      return gridOf(g, cell);
    }
    const pt = await fetchJSON(`https://api.weather.gov/points/${pl.lat.toFixed(4)},${pl.lon.toFixed(4)}`, ua);
    const { gridId, gridX, gridY, forecastGridData } = pt.properties;
    const cells = [[0, 0]];
    if (search) for (let dx = -search; dx <= search; dx++) for (let dy = -search; dy <= search; dy++) if (dx || dy) cells.push([dx, dy]);
    let best = null;
    for (const [dx, dy] of cells) {
      try {
        const url = dx || dy ? `https://api.weather.gov/gridpoints/${gridId}/${gridX + dx},${gridY + dy}` : forecastGridData;
        const g = (await fetchJSON(url, ua)).properties;
        const elevM = g.elevation?.value ?? null;
        if (!best || (fin(elevM) && elevM > best.elevM)) best = gridOf(g, `${gridId}/${gridX + dx},${gridY + dy}`);
      } catch {}
    }
    if (!best) throw Error("NWS grid unavailable");
    return best;
  }
  async function fetchInputs(pl, { nwsUA, days = 15, nwsSearch = 0, nwsCell = null, nwsData: ready = null } = {}) {
    const tz = TZ[pl.section] || pl.zone || "auto";
    const common = {
      latitude: pl.lat,
      longitude: pl.lon,
      ...(pl.elev ? { elevation: Math.round(pl.elev / M2FT) } : {}),
      timezone: tz,
      forecast_days: days,
      precipitation_unit: "inch",
      temperature_unit: "fahrenheit",
    };
    const ENS = "https://ensemble-api.open-meteo.com/v1/ensemble";
    // The job reads every NWS square up front, so all mountains rest on the same NWS issue.
    const nws = ready ? Promise.resolve(ready) : nwsGrid(pl, nwsUA, pl.ski ? nwsSearch : 0, pl.ski ? nwsCell : null).catch(() => null);
    const [ens, g05, det, nwsData, t850] = await Promise.all([
      fetchJSON(omURL(ENS, { ...common, hourly: "precipitation,temperature_2m,cloud_cover,temperature_700hPa,geopotential_height_700hPa", models: "gfs025,ecmwf_ifs025" })),
      fetchJSON(omURL(ENS, { ...common, hourly: "temperature_700hPa,geopotential_height_700hPa", models: "gfs05" })).catch(() => null),
      fetchJSON(
        omURL("https://api.open-meteo.com/v1/forecast", {
          ...common,
          hourly: "precipitation,temperature_2m,freezing_level_height,temperature_850hPa,temperature_700hPa,geopotential_height_700hPa",
          models: DET.map((m) => m.id).join(","),
        }),
      ).catch(() => null),
      nws,
      // Only summits below 850 mb need it. Its own request, so the outlook still builds without it.
      pl.elev && pl.elev < Z850 - 500 ? fetchJSON(omURL(ENS, { ...common, hourly: "temperature_850hPa", models: "gfs05,ecmwf_ifs025" })).catch(() => null) : null,
    ]);
    return { ens, g05, det, nws: nwsData, t850 };
  }

  /* ---------- the outlook ---------- */
  /* Terrain correction for after the NWS days: this run's NWS/ensemble ratio, weighted by how much snow it rests
     on (half weight at 6″), blended with the long-run ratio ({r, w}: geometric mean ratio and its weight, 0–1). */
  const RUN_HALF = 6;
  /* Raise when the calculation changes enough to move the numbers: older runs then aren't compared with new ones, so a
     fix never reads as "up from yesterday's forecast". */
  const METHOD_V = 3;
  function carryRatio(nwsIn, ensIn, longRun) {
    const parts = [];
    if (fin(nwsIn) && fin(ensIn) && ensIn >= 0.3) {
      const S = Math.max(nwsIn, ensIn);
      parts.push([Math.log(Math.min(3, Math.max(1 / 3, nwsIn / ensIn))), S / (S + RUN_HALF)]);
    }
    if (longRun && fin(longRun.r) && longRun.r > 0 && fin(longRun.w) && longRun.w > 0) parts.push([Math.log(Math.min(3, Math.max(1 / 3, longRun.r))), Math.min(1, longRun.w)]);
    const w = parts.reduce((t, p) => t + p[1], 0);
    // Weight left over (little snow, no history) stays at 1: no correction.
    return w ? Math.exp(parts.reduce((t, p) => t + p[0] * p[1], 0) / Math.max(1, w)) : 1;
  }
  function build(pl, { ens, g05, det, nws, t850 = null }, nowMs = Date.now(), { ratio: longRun = null } = {}) {
    const times = ens?.hourly?.time;
    if (!times?.length) throw Error("No ensemble data");
    const tz = TZ[pl.section] || ens.timezone || "UTC";
    const offsetMs = (ens.utc_offset_seconds ?? 0) * 1000;
    let i0 = times.findIndex((t) => t >= localHourKey(nowMs, tz));
    if (i0 < 0) i0 = 0;
    const n = times.length - i0;
    const T = times.slice(i0);
    const msAt = (k) => Date.parse(T[k] + ":00Z") - offsetMs; // valid time (end of the hour's precipitation)
    const elev = pl.elev ?? (fin(ens.elevation) ? Math.round((ens.elevation * M2FT) / 10) * 10 : 0);
    const tail = (a) => (a ? a.slice(i0) : []);
    const levelFrom = (t7, z7, fl, zMul, fMul, t2, t8) =>
      Array.from({ length: n }, (_, k) => {
        const f = fin(fl?.[k]) ? fl[k] * fMul : fin(z7?.[k]) ? freezingBetween(t7?.[k], z7[k] * zMul, t2?.[k], elev, t8?.[k]) : null;
        return f == null ? null : f - LEVEL_OFFSET;
      });
    const cumulative = (liq, temp, level) => {
      const cum = new Array(n).fill(null);
      let tot = 0;
      cum[0] = 0;
      for (let k = 1; k < n; k++) {
        if (!fin(liq[k])) break;
        tot += hourSnow(liq[k], temp[k], level?.[k], elev);
        cum[k] = tot;
      }
      return cum;
    };
    const runningSum = (liq) => {
      const out = new Array(n).fill(null);
      out[0] = 0;
      for (let k = 1; k < n && fin(liq[k]); k++) out[k] = out[k - 1] + liq[k];
      return out;
    };

    // Snow levels: ECMWF ENS from its own 700 mb fields; GEFS 0.25° runs from the matching 0.5° GEFS run.
    const zE = heightToFt(ens, "geopotential"),
      T7 = seriesOf(ens.hourly, "temperature_700hPa"),
      Z7 = seriesOf(ens.hourly, "geopotential_height_700hPa");
    const gefsUpper = new Map();
    if (g05?.hourly?.time) {
      const off = g05.hourly.time.indexOf(times[i0]);
      if (off >= 0) {
        const t7 = seriesOf(g05.hourly, "temperature_700hPa"),
          z7 = seriesOf(g05.hourly, "geopotential_height_700hPa"),
          zG = heightToFt(g05, "geopotential");
        for (const [, s] of t7) {
          if (!s.values.some(fin)) continue;
          const zz = z7.get(`${s.model}#${s.member}`)?.values;
          gefsUpper.set(s.member, [s.values.slice(off), zz?.slice(off), zG]);
        }
      }
    }
    // 850 mb temperature by run: "E07" for ECMWF ENS member 7, "G07" for GEFS.
    const warm = new Map();
    if (t850?.hourly?.time) {
      const off = t850.hourly.time.indexOf(times[i0]);
      if (off >= 0) for (const [, s] of seriesOf(t850.hourly, "temperature_850hPa")) if (s.values.some(fin)) warm.set((/ecmwf/.test(s.model) ? "E" : "G") + s.member, s.values.slice(off));
    }
    const P = seriesOf(ens.hourly, "precipitation"),
      T2 = seriesOf(ens.hourly, "temperature_2m"),
      CC = seriesOf(ens.hourly, "cloud_cover");
    const members = [],
      levels = [];
    for (const [id, p] of P) {
      const liq = tail(p.values);
      if (!liq.some(fin)) continue;
      const own = T7.get(id)?.values;
      const temp = tail(T2.get(id)?.values);
      const up = own?.some(fin) ? [tail(own), tail(Z7.get(id)?.values), zE] : p.model === "ncep_gefs025" ? gefsUpper.get(p.member) : null;
      const level = up ? levelFrom(up[0], up[1], null, up[2], 1, temp, warm.get((/ecmwf/.test(p.model) ? "E" : "G") + p.member)) : null;
      const cum = cumulative(liq, temp, level);
      members.push({ fam: FAM[p.model] || p.model, liq, temp, cloud: tail(CC.get(id)?.values), level, cum, last: cum.findLastIndex((v) => v != null) });
      if (level) levels.push({ fam: FAM[p.model] || p.model, level });
    }
    const dets = [];
    if (det?.hourly?.time) {
      const off = det.hourly.time.indexOf(times[i0]);
      const zD = heightToFt(det, "geopotential"),
        fD = heightToFt(det, "freezing_level");
      if (off >= 0)
        for (const m of DET) {
          const g = (v) => det.hourly[`${v}_${m.id}`]?.slice(off) || [];
          const liq = g("precipitation");
          if (!liq.some(fin)) continue;
          const lv = levelFrom(g("temperature_700hPa"), g("geopotential_height_700hPa"), g("freezing_level_height"), zD, fD, g("temperature_2m"), g("temperature_850hPa"));
          const level = lv.some((v) => v != null) ? lv : null;
          dets.push({ label: m.label, color: m.color, dash: m.dash, cum: cumulative(liq, g("temperature_2m"), level), water: runningSum(liq) });
          if (level) levels.push({ fam: m.label, level, det: true });
        }
    }

    // NWS hourly cumulative while its grid lasts.
    let e = 0,
      nwsCum = null,
      nwsElev = null;
    // NWS amounts (mm over a period) as inches per hour of this outlook, and when the grid ends.
    const hourlyInches = (values) => {
      const per = new Array(n).fill(0);
      let end = 0;
      for (const q of values || []) {
        const [a, b] = span(q.validTime);
        end = Math.max(end, b);
        if (!fin(q.value) || b <= a) continue;
        const inch = q.value / 25.4 / ((b - a) / H);
        for (let k = 1; k < n; k++) {
          const t = msAt(k);
          if (t > a && t <= b) per[k] += inch;
        }
      }
      return { per, end };
    };
    if (nws?.snow?.length) {
      const { per, end } = hourlyInches(nws.snow);
      for (let k = 1; k < n && msAt(k) <= end; k++) e = k;
      if (e > 0) {
        nwsCum = new Array(n).fill(null);
        nwsCum[0] = 0;
        for (let k = 1; k <= e; k++) nwsCum[k] = nwsCum[k - 1] + per[k];
        nwsElev = fin(nws.elevM) ? Math.round(nws.elevM * M2FT) : null;
      }
    }

    // Blend. A run that ends within a day of the end keeps its last total so window totals stay comparable.
    const val = (m, k) => (m.cum[k] != null ? m.cum[k] : m.last >= Math.min(k, n - 1) - 24 ? m.cum[m.last] : null);
    let scale = 1,
      ensNws = null;
    if (e > 0) {
      ensNws = med(members.map((m) => val(m, e)));
      const nv = nwsCum[e];
      scale = ensNws != null && ensNws >= 0.3 ? Math.min(3, Math.max(1 / 3, nv / ensNws)) : 1;
    }
    // After the NWS days: the terrain correction (this run and the long run blended), or the long run alone
    // when there is no NWS grid this time.
    const carry = e > 0 ? carryRatio(nwsCum[e], ensNws, longRun) : carryRatio(null, null, longRun);
    const adj = (m, k) => {
      const v = val(m, k);
      if (v == null) return null;
      if (k <= e) return v * scale;
      const ve = val(m, e);
      return ve == null ? null : ve * scale + (v - ve) * carry;
    };
    const mid = new Array(n).fill(null);
    for (let k = 0; k < n; k++) {
      if (k <= e && nwsCum) mid[k] = nwsCum[k];
      else {
        const inc = med(members.map((m) => (val(m, k) != null && val(m, e) != null ? val(m, k) - val(m, e) : null)));
        // A running total never goes down, even where some runs end and the median shifts.
        mid[k] = Math.max(k > 0 ? mid[k - 1] : 0, inc == null ? 0 : (nwsCum ? nwsCum[e] : 0) + inc * carry);
      }
    }
    // Middle water, built like the middle snow: NWS liquid while it lasts, then the ensemble median × the same correction.
    const wSum = members.map((m) => runningSum(m.liq)),
      nwsWater = nws?.water?.length ? hourlyInches(nws.water) : null;
    let eW = 0;
    if (nwsWater) for (let k = 1; k <= e && msAt(k) <= nwsWater.end; k++) eW = k;
    const water = new Array(n).fill(0);
    for (let k = 1; k < n; k++) {
      if (k <= eW) water[k] = water[k - 1] + nwsWater.per[k];
      else {
        const inc = med(wSum.map((w) => (fin(w[k]) && fin(w[eW]) ? w[k] - w[eW] : null)));
        water[k] = Math.max(water[k - 1], inc == null ? 0 : water[eW] + inc * carry);
      }
    }
    const adjCum = members.map((m) => Array.from({ length: n }, (_, k) => adj(m, k)));
    /* Snow between hour indexes a and b: middle, and the 10th–90th percentile of the scaled runs. */
    const between = (a, b) => {
      const v = adjCum
        .map((c) => (c[a] != null && c[b] != null ? c[b] - c[a] : null))
        .filter(fin)
        .sort((x, y) => x - y);
      const m = Math.max(0, mid[b] - mid[a]);
      return { mid: m, lo: Math.min(m, Math.max(0, quant(v, 0.1) ?? m)), hi: Math.max(m, quant(v, 0.9) ?? m), runs: v.length, runsLo: quant(v, 0.1), runsHi: quant(v, 0.9) };
    };
    // NWS temperature by hour (°F) where its grid covers, so highs and lows match the Forecast page.
    const nwsTemp = new Array(n).fill(null);
    for (const q of nws?.temp || []) {
      const [a, b] = span(q.validTime);
      if (fin(q.value)) for (let k = 0; k < n; k++) if (msAt(k) >= a && msAt(k) < b) nwsTemp[k] = q.value * 1.8 + 32;
    }
    const tempMed = Array.from({ length: n }, (_, k) => med(members.map((m) => m.temp[k])));

    // Half days (6am–6pm, 6pm–6am local) and 6-hour blocks, keyed by local time.
    const hourOf = (k) => +T[k].slice(11, 13);
    const segs = [];
    {
      let cur = null;
      for (let k = 1; k < n; k++) {
        const prev = T[k - 1],
          h = +prev.slice(11, 13);
        const day = h >= 6 && h < 18;
        const date = !day && h < 6 ? shiftDate(prev.slice(0, 10), -1) : prev.slice(0, 10);
        const id = date + (day ? "d" : "n");
        if (!cur || cur.id !== id) segs.push((cur = { id, date, half: day ? "day" : "night", a: k - 1, b: k, full: false }));
        else cur.b = k;
      }
      for (const s of segs) s.full = s.b - s.a >= 11;
    }
    const segOut = segs.map((s) => {
      const w = between(s.a, s.b),
        own = nwsTemp.slice(s.a, s.b).filter(fin),
        temps = own.length >= s.b - s.a ? own : tempMed.slice(s.a + 1, s.b + 1).filter(fin);
      return { date: s.date, half: s.half, a: s.a, b: s.b, mid: r1(w.mid), lo: r1(w.lo), hi: r1(w.hi), src: s.b <= e ? "nws" : "model", temp: temps.length ? Math.round(s.half === "day" ? Math.max(...temps) : Math.min(...temps)) : null };
    });
    const blocks = [];
    {
      let cur = null;
      for (let k = 1; k < n; k++) {
        const hh = hourOf(k),
          start = Math.floor(((hh + 23) % 24) / 6) * 6,
          date = hh === 0 ? T[k - 1].slice(0, 10) : T[k].slice(0, 10),
          id = date + start;
        if (!cur || cur.id !== id) blocks.push((cur = { id, date, start, a: k - 1, b: k }));
        else cur.b = k;
      }
    }
    const blockOut = blocks.map((bl) => {
      const lv = [];
      for (const s of levels) for (let k = bl.a; k <= bl.b; k++) if (fin(s.level[k])) lv.push(s.level[k]);
      lv.sort((a, b) => a - b);
      const sums = members
        .map((m) => {
          let t = 0,
            any = false;
          for (let k = bl.a + 1; k <= bl.b; k++)
            if (fin(m.liq[k])) {
              t += m.liq[k];
              any = true;
            }
          return any ? t : null;
        })
        .filter((v) => v != null)
        .sort((a, b) => a - b);
      const clouds = members.flatMap((m) => m.cloud.slice(bl.a + 1, bl.b + 1)).filter(fin);
      const ml = quant(lv, 0.5);
      return {
        date: bl.date,
        start: bl.start,
        a: bl.a,
        b: bl.b,
        // Shown levels stop at sea level; the snow/rain call above uses the real value.
        min: lv.length ? shownFt(lv[0]) : null,
        med: ml == null ? null : shownFt(ml),
        max: lv.length ? shownFt(lv[lv.length - 1]) : null,
        chance: sums.length ? Math.round((sums.filter((v) => v >= 0.02).length / sums.length) * 100) / 100 : null,
        liq: sums.length ? Math.round(quant(sums, 0.5) * 100) / 100 : null,
        cloud: clouds.length ? Math.round(clouds.reduce((a, b) => a + b, 0) / clouds.length) : null,
        type: ml == null ? null : ml <= elev - MIX ? "snow" : ml >= elev + MIX ? "rain" : "mix",
      };
    });
    // Totals over whole days, from now to 6am after the last day, so they add up to the day cards.
    const dayList = [...new Set(segs.map((s) => s.date))].filter((d) => d >= T[0].slice(0, 10));
    const endOf = (d) => segs.filter((s) => s.date === dayList[Math.min(d, dayList.length) - 1]).at(-1)?.b ?? Math.min(n - 1, d * 24);
    const totals = {};
    let last = null;
    for (const d of [5, 10, 15]) {
      const end = endOf(d),
        w = between(0, end);
      // Longer windows can't hold less than shorter ones (fewer runs reach day 15).
      const lo = Math.max(w.lo, last?.lo ?? 0),
        hi = Math.max(w.hi, last?.hi ?? 0);
      totals[d] = { mid: r1(w.mid), lo: r1(lo), hi: r1(hi), runs: w.runs, end, through: dayList[Math.min(d, dayList.length) - 1] || null, runsLo: r1(w.runsLo), runsHi: r1(w.runsHi) };
      last = { lo, hi };
    }
    // Later stretches on their own (days 6–10, 11–15), from the same runs.
    const spans = {};
    for (const [a, b] of [[5, 10], [10, 15]]) {
      const w = between(totals[a].end, totals[b].end);
      spans[`${a}-${b}`] = { mid: r1(w.mid), lo: r1(w.lo), hi: r1(w.hi) };
    }
    return {
      v: METHOD_V,
      warmRuns: warm.size,
      name: pl.name,
      slug: pl.slug,
      section: pl.section,
      ski: !!pl.ski,
      base: pl.base ?? null,
      summit: pl.summit ?? null,
      elev,
      tz,
      built: new Date(nowMs).toISOString(),
      times: T,
      h: T.map((_, k) => k),
      mid: mid.map(r2),
      water: water.map(r2),
      members: adjCum.map((c, i) => ({ fam: members[i].fam, cum: c.map(r2) })),
      dets: dets.map((d) => ({ ...d, cum: d.cum.map(r2), water: d.water.map(r2) })),
      levels: levels.map((s) => ({ fam: s.fam, det: !!s.det, level: s.level.map((v) => (v == null ? null : shownFt(v))) })),
      temp: tempMed.map((v) => (v == null ? null : Math.round(v))),
      nws: e > 0 ? { endIndex: e, elev: nwsElev, scale: r2(scale), cell: nws.cell || null, updated: nws.updated || null, nwsIn: r2(nwsCum[e]), ensIn: r2(ensNws) } : null,
      carry: r2(carry),
      segments: segOut,
      blocks: blockOut,
      totals,
      spans,
    };
  }
  const shownFt = (v) => Math.max(0, Math.round(v));
  const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
  const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
  function shiftDate(d, days) {
    const t = new Date(d + "T12:00:00Z");
    t.setUTCDate(t.getUTCDate() + days);
    return t.toISOString().slice(0, 10);
  }

  /* Keep every 3rd hour (local hours divisible by 3, plus now) for the saved files; charts plot by hour offset. */
  function thin(o, every = 3) {
    const keep = o.times.map((t, k) => k === 0 || k === o.times.length - 1 || +t.slice(11, 13) % every === 0);
    const pick = (a) => a.filter((_, k) => keep[k]);
    return {
      ...o,
      times: pick(o.times),
      h: pick(o.h),
      mid: pick(o.mid),
      ...(o.water ? { water: pick(o.water) } : {}),
      members: o.members.map((m) => ({ ...m, cum: pick(m.cum) })),
      dets: o.dets.map((d) => ({ ...d, cum: pick(d.cum), ...(d.water ? { water: pick(d.water) } : {}) })),
      levels: o.levels.map((s) => ({ ...s, level: pick(s.level) })),
      temp: pick(o.temp),
    };
  }
  /* Snow between two times (ms) from an outlook: middle and range (10th–90th percentile of scaled runs). */
  function windowSnow(o, fromMs, toMs) {
    const t0 = Date.parse(o.built);
    const k = (ms) => {
      const hh = (ms - t0) / H;
      let best = 0;
      for (let i = 0; i < o.h.length; i++) if (o.h[i] <= hh + 0.5) best = i;
      return best;
    };
    const a = k(Math.max(fromMs, t0)),
      b = k(toMs);
    if (b <= a) return { mid: 0, lo: 0, hi: 0 };
    const v = o.members
      .map((m) => (m.cum[a] != null && m.cum[b] != null ? m.cum[b] - m.cum[a] : null))
      .filter(fin)
      .sort((x, y) => x - y);
    const m = Math.max(0, (o.mid[b] ?? 0) - (o.mid[a] ?? 0));
    return { mid: m, lo: Math.min(m, Math.max(0, quant(v, 0.1) ?? m)), hi: Math.max(m, quant(v, 0.9) ?? m), values: v };
  }
  /* Middle water (in) between two times; null for files saved before outlooks carried it. */
  function windowWater(o, fromMs, toMs) {
    if (!o.water) return null;
    const [a, b] = indexes(o, fromMs, toMs);
    return Math.max(0, (o.water[b] ?? 0) - (o.water[a] ?? 0));
  }
  /* Outlook indexes for two times (ms). */
  function indexes(o, fromMs, toMs) {
    const t0 = Date.parse(o.built);
    const at = (ms) => {
      const hh = (ms - t0) / H;
      let best = 0;
      for (let i = 0; i < o.h.length; i++) if (o.h[i] <= hh + 0.5) best = i;
      return best;
    };
    return [at(Math.max(fromMs, t0)), at(toMs)];
  }
  /* A single model's running snow on the same footing as the ensemble runs: × the NWS scale while the NWS grid lasts,
     then × the terrain correction. Without this the "likely" range is adjusted to NWS and the models beside it aren't, so
     every model can sit outside the range. Only ever down: scaling up makes up for terrain the coarse ensemble smooths
     out, which these finer models already see in part, and it would inflate a wet outlier. HRRR (3 km) and NBM (already calibrated) resolve terrain and stay as they are. */
  const FINE = ["HRRR", "NBM"];
  function modelCum(o, d) {
    if (FINE.includes(d.label)) return d.cum;
    const e = o.nws?.endIndex ?? 0,
      scale = Math.min(1, o.nws?.scale ?? 1),
      carry = Math.min(1, o.carry ?? 1);
    let ie = 0;
    for (let i = 0; i < o.h.length; i++) if (o.h[i] <= e) ie = i;
    const ve = d.cum[ie];
    return d.cum.map((v, i) => (v == null ? null : i <= ie ? v * scale : ve * scale + (v - ve) * carry));
  }
  /* NWS against the typical model run before any adjustment, between two times inside the NWS days: { nws, runs, factor }
     when they differ by 2″ or more and by a third or more; otherwise null. Runs up to 2.5 times lighter than NWS are normal
     in the mountains (coarse terrain), so that isn't reported. */
  function versus(o, fromMs = Date.parse(o.built), toMs = Infinity) {
    const s = o.nws?.scale;
    if (!s || (s > 1 && s < 2.5)) return null;
    const t0 = Date.parse(o.built),
      end = Math.min(toMs, t0 + o.nws.endIndex * H);
    if (end - fromMs < 6 * H) return null;
    const w = windowSnow(o, fromMs, end),
      runs = quant(w.values || [], 0.5);
    if (runs == null) return null;
    const raw = runs / s;
    return Math.abs(raw - w.mid) >= 2 && Math.max(raw, w.mid) >= 1.33 * Math.min(raw, w.mid) ? { nws: w.mid, runs: raw, factor: s, endMs: end } : null;
  }
  function versusText(o, fromMs, toMs) {
    const v = versus(o, fromMs, toMs);
    if (!v) return "";
    const when = new Date(v.endMs).toLocaleString("en-US", { weekday: "short", hour: "numeric", timeZone: o.tz });
    return `Through ${when}, NWS has ${inches(v.nws)} and the typical model run has ${inches(v.runs)} before adjustment. The forecast follows NWS, and the likely range${v.factor < 1 ? " and model amounts are" : " is"} adjusted toward it (×${v.factor}).${v.factor <= 0.34 || v.factor >= 2.99 ? " That gap is unusually large, so treat this forecast as uncertain." : ""}`;
  }
  /* Each single model's snow and water between two times, by the same snow rules and the same adjustment as the runs: the
     one source for model amounts on every page. raw: before the adjustment. full: the model covers the whole window. */
  function modelWindow(o, fromMs, toMs) {
    const [a, b] = indexes(o, fromMs, toMs);
    return modelsBetween(o, a, b);
  }
  function modelsBetween(o, a, b) {
    return (o.dets || []).map((d) => {
      const adj = modelCum(o, d);
      let end = b;
      while (end > a && !fin(d.cum[end])) end--;
      const ok = end > a && fin(d.cum[a]);
      return { name: d.label, snow: ok ? adj[end] - adj[a] : null, raw: ok ? d.cum[end] - d.cum[a] : null, liq: ok && d.water ? d.water[end] - d.water[a] : null, full: ok && o.h[b] - o.h[end] <= 3 };
    });
  }
  /* The same for one local calendar day ("2026-12-28"), midnight to midnight. */
  function modelDay(o, date) {
    const next = shiftDate(date, 1);
    const a = o.times.findIndex((t) => t >= `${date}T00:00`),
      b = o.times.findIndex((t) => t >= `${next}T00:00`);
    return a < 0 || o.times[a] >= `${next}T00:00` ? [] : modelsBetween(o, a, b < 0 ? o.times.length - 1 : b);
  }
  /* When the official number sits outside nearly all the model runs, one plain sentence; otherwise "". */
  function disagreement(t) {
    if (!t || !fin(t.runsLo) || !fin(t.runsHi)) return "";
    if (t.mid - t.runsHi >= Math.max(1, 0.2 * t.mid)) return `The NWS forecast is snowier than 9 in 10 model runs here, which top out near ${inches(t.runsHi)}.`;
    if (t.runsLo - t.mid >= Math.max(1, 0.2 * t.runsLo)) return `The NWS forecast is lighter than 9 in 10 model runs here, which start near ${inches(t.runsLo)}.`;
    return "";
  }
  /* One way to write a snow amount and a range, everywhere on the site. */
  const inches = (v) => (v == null ? "–" : v < 0.05 ? "0″" : `${v < 9.95 ? (Math.round(v * 10) / 10).toFixed(1) : Math.round(v)}″`);
  const inchRange = (lo, hi) => (inches(lo) === inches(hi) ? inches(hi) : `${inches(lo)}–${inches(hi)}`);
  /* An outlook as inches per 6am-to-6am day for the US map's dates, with its total and likely range; null when it can't
     cover them. r: the map's current entry, which keeps the days already over when the outlook was built. */
  function mapDays(r, o, dates, now = Date.now(), maxAge = 12 * H) {
    if (!o?.segments?.length || !(now - Date.parse(o.built) < maxAge)) return null;
    const lastDay = dates[dates.length - 1],
      segs = o.segments.filter((s) => s.date <= lastDay),
      end = segs[segs.length - 1];
    if (!end || end.date !== lastDay || end.half !== "night" || end.b - end.a < 11) return null;
    const first = o.times[0].slice(0, 10);
    const days = dates.map((d, k) => (d < first ? r.days?.[k] || 0 : 0));
    const kept = days.reduce((x, y) => x + y, 0),
      k0 = Math.max(0, dates.findIndex((d) => d >= first));
    for (const s of segs) days[Math.max(k0, dates.indexOf(s.date))] += s.mid;
    const t0 = Date.parse(o.built),
      w = windowSnow(o, t0, t0 + end.b * H),
      total = r1(days.reduce((x, y) => x + y, 0));
    return { ...r, days: days.map(r1), total, low: r1(Math.min(total, kept + w.lo)), high: r1(Math.max(total, kept + w.hi)), src: "range", built: o.built };
  }
  async function outlook(pl, opts = {}) {
    return build(pl, await fetchInputs(pl, opts), opts.now, { ratio: opts.ratio || null });
  }
  /* ---------- browser loading ----------
     1. The outlook job's file, when it is fresh (built within STALE).
     2. Otherwise this browser's own copy from the last hour (shared by every page of the site).
     3. Otherwise a live build here, saved for the other pages. Each mountain uses the same source on every page. */
  const DATA = "https://raw.githubusercontent.com/bg197550/weather-window/data/outlook/";
  const STALE = 6 * H,
    LOCAL_TTL = 60 * 60000,
    LOCAL_KEY = "ww:outlook3:"; // 3: warm layer near 5,000 ft; 2: water, whole-day totals and the low-level snow level
  const cache = new Map();
  function cached(key, ttl, make) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.time < ttl) return hit.promise;
    const promise = make();
    cache.set(key, { time: Date.now(), promise });
    promise.catch(() => cache.delete(key));
    return promise;
  }
  function readLocal(key) {
    try {
      const o = JSON.parse(localStorage.getItem(LOCAL_KEY + key) || "null");
      return o && Date.now() - Date.parse(o.built) < LOCAL_TTL ? o : null;
    } catch {
      return null;
    }
  }
  /* This browser's own recent copy of a dashboard mountain, if it built one (no download). */
  function localCopy(id, section) {
    const pl = placeFor({ name: id, slug: id }, section);
    return pl.ski ? readLocal(`${section}:${pl.slug}:${pl.lat.toFixed(3)},${pl.lon.toFixed(3)}`) : null;
  }
  function writeLocal(key, o) {
    try {
      localStorage.setItem(LOCAL_KEY + key, JSON.stringify(o));
    } catch {
      // Storage full: drop older outlooks and try once more.
      try {
        Object.keys(localStorage)
          .filter((k) => k.startsWith(LOCAL_KEY))
          .forEach((k) => localStorage.removeItem(k));
        localStorage.setItem(LOCAL_KEY + key, JSON.stringify(o));
      } catch {}
    }
  }
  /* At most two live builds at a time, so a page of mountains stays inside Open-Meteo's free limits. */
  let running = 0;
  const waiting = [];
  async function limited(fn) {
    if (running >= 2) await new Promise((r) => waiting.push(r));
    running++;
    try {
      return await fn();
    } finally {
      running--;
      waiting.shift()?.();
    }
  }
  const fresh = (o) => o && Date.now() - Date.parse(o.built) < STALE;
  /* The outlook for a dashboard place ({name, p, ski?, zone?, searched?}) in a region. */
  function forPlace(place, section) {
    const pl = placeFor(place, section);
    const key = `${section}:${pl.slug}:${pl.lat.toFixed(3)},${pl.lon.toFixed(3)}`;
    return cached("o:" + key, 10 * 60000, async () => {
      const own = MOUNTAINS[pl.slug] && !place.searched;
      const sum = own ? await summary().catch(() => null) : null;
      if (own && fresh(sum?.places?.[pl.slug])) {
        try {
          const o = await fetchJSON(`${DATA}${pl.slug}.json`);
          if (fresh(o)) return o;
        } catch {}
      }
      const local = readLocal(key);
      if (local) return local;
      const o = thin(await limited(() => outlook(pl, { nwsCell: sum?.cells?.[pl.slug] || null, ratio: sum?.ratios?.[pl.slug] || null })));
      writeLocal(key, o);
      return o;
    });
  }
  /* Segments and totals for every dashboard mountain (Snow report table and map), plus summit NWS squares. */
  function summary() {
    return cached("summary", 10 * 60000, () => fetchJSON(`${DATA}summary.json`));
  }
  const clear = () => cache.clear();
  /* Is a summary entry fresh enough to use as is? */
  const isFresh = fresh;
  return { MOUNTAINS, DET, TZ, placeFor, carryRatio, fetchInputs, nwsGrid, build, outlook, forPlace, summary, clear, isFresh, STALE, thin, windowSnow, windowWater, modelWindow, modelDay, modelCum, versus, versusText, disagreement, inches, inchRange, mapDays, localCopy, freezingBetween, snowRatio, snowShare, hourSnow, freezingFt, heightToFt, seriesOf, quant, localHourKey, slugOf };
})();
if (typeof module === "object" && module.exports) module.exports = SnowCore;
