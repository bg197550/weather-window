/* Publish an AI-readable, read-only copy of everything Weather Window shows, from the SAME data as the pages:
   the page capture (scripts/capture-pages.mjs) and the data-branch files the pages read.
   Usage, in the data-branch working directory: node /path/to/scripts/build-ai-feed.mjs . [captureDir]
   Writes ai/index.json, ai/summary.md, ai/locations/<id>.json and .md, ai/discussions/<OFFICE>.txt and .json,
   ai/pages/<name>.txt. Every run replaces the previous copy; nothing builds up. A section this run couldn't read is
   carried over from the last copy and marked with its own time. Never fabricate forecasts: missing stays missing. */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const SnowCore = require("../assets/snowcore.js");

const dir = process.argv[2] || ".";
const cap = process.argv[3] || null;
const NOW = process.env.FEED_NOW ? Date.parse(process.env.FEED_NOW) : Date.now();
const H = 3600000;
const read = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};
const readText = (p) => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return null;
  }
};
const at = (...p) => join(dir, ...p);
const base = "https://raw.githubusercontent.com/bg197550/weather-window/data/";
const generatedAt = new Date(NOW).toISOString();
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const inch = (v) => (Number.isFinite(v) ? `${r1(v)} in` : "n/a");
const quant = (s, p) => {
  if (!s.length) return null;
  const i = (s.length - 1) * p,
    a = Math.floor(i),
    b = Math.ceil(i);
  return s[a] + (s[b] - s[a]) * (i - a);
};
const zoneOf = (section) => (section === "ne" ? "America/New_York" : "America/Denver");
const when = (iso, tz) => {
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return "unknown time";
  return new Date(t).toLocaleString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
};
/* "2026-12-30T03:00" (a place's own wall clock, as outlooks store it) → "Wed Dec 30, 3 AM". */
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const local = (t) => {
  const m = String(t || "").match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/);
  if (!m) return t || "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])),
    h = +m[4];
  return `${DOW[d.getUTCDay()]} ${MON[+m[2] - 1]} ${+m[3]}, ${h % 12 || 12}${m[5] !== "00" ? ":" + m[5] : ""} ${h < 12 ? "AM" : "PM"}`;
};
const ageText = (iso) => {
  const m = Math.round((NOW - Date.parse(iso)) / 60000);
  return !Number.isFinite(m) ? "" : m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

const summary = read(at("outlook/summary.json"));
const longRange = read(at("long-range.json"));
const us = read(at("us-snow.json"));
const prevIndex = read(at("ai/index.json"));

/* ---------- Models: every single model and ensemble, by window, by day and by storm ---------- */
function idx(o, ms) {
  const hh = (ms - Date.parse(o.built)) / H;
  let best = 0;
  for (let i = 0; i < o.h.length; i++) if (o.h[i] <= hh + 0.5) best = i;
  return best;
}
/* When a model's snow (or water) starts and stops inside a window: the first and last 3-hour step with 0.1″ snow
   (0.02″ water), as local times. */
function timing(o, cum, a, b, step) {
  let first = null,
    last = null;
  for (let i = a; i < b; i++) {
    const d = (cum?.[i + 1] ?? NaN) - (cum?.[i] ?? NaN);
    if (d >= step) {
      if (first == null) first = local(o.times[i]);
      last = local(o.times[i + 1]);
    }
  }
  return first ? { from: first, to: last } : null;
}
function modelsFor(o, fromMs, toMs, label) {
  const a = idx(o, Math.max(fromMs, Date.parse(o.built))),
    b = idx(o, toMs);
  const site = SnowCore.windowSnow(o, fromMs, toMs);
  const water = SnowCore.windowWater(o, fromMs, toMs);
  const single = SnowCore.modelWindow(o, fromMs, toMs).map((m, k) => {
    const d = o.dets[k];
    return { name: m.name, snow: r1(m.snow), rawSnow: r1(m.raw), water: r2(m.liq), coversWindow: !!m.full, snowTiming: timing(o, d.cum, a, b, 0.1), waterTiming: d.water ? timing(o, d.water, a, b, 0.02) : null };
  });
  const fams = {};
  for (const m of o.members || []) {
    const v = m.cum?.[b] != null && m.cum?.[a] != null ? m.cum[b] - m.cum[a] : null;
    if (Number.isFinite(v)) (fams[m.fam] ||= []).push(v);
  }
  const ensembles = Object.entries(fams).map(([name, v]) => {
    v.sort((x, y) => x - y);
    return { name, runs: v.length, snow: r1(quant(v, 0.5)), snowLo: r1(quant(v, 0.1)), snowHi: r1(quant(v, 0.9)) };
  });
  // Snow level in the window: the median model snow level in the 6-hour blocks with a real chance of precipitation.
  const t0 = Date.parse(o.built);
  const wet = (o.blocks || []).filter((k) => t0 + k.b * H > fromMs && t0 + k.a * H < toMs && k.chance >= 0.3 && Number.isFinite(k.med));
  return {
    label,
    from: local(o.times[a]),
    to: local(o.times[b]),
    site: { snow: r1(site.mid), snowLo: r1(site.lo), snowHi: r1(site.hi), water: r2(water) },
    snowLevelFt: wet.length ? { lowest: Math.round(Math.min(...wet.map((k) => k.med)) / 100) * 100, highest: Math.round(Math.max(...wet.map((k) => k.med)) / 100) * 100 } : null,
    models: single,
    ensembles,
  };
}
function modelSection(o, ins) {
  if (!o || o.error || !o.dets) return null;
  const t = Math.max(NOW, Date.parse(o.built));
  const windows = [
    ["next 24 hours", 24],
    ["next 48 hours", 48],
    ["next 72 hours", 72],
    ["next 5 days", 120],
    ["next 10 days", 240],
    ["next 15 days", 360],
  ].map(([l, h]) => modelsFor(o, t, t + h * H, l));
  const dates = [...new Set((o.segments || []).map((s) => s.date))].slice(0, 10);
  const byDay = dates.map((date) => ({ date, models: SnowCore.modelDay(o, date).map((m) => ({ name: m.name, snow: m.full ? r1(m.snow) : null, water: m.full ? r2(m.liq) : null })) }));
  return {
    basis: o.ski ? `summit, ${o.summit} ft` : `ground level, ${o.elev} ft`,
    built: o.built,
    nws: o.nws ? { grid: o.nws.cell, issued: o.nws.updated, coversThrough: local(o.times[idx(o, Date.parse(o.built) + o.nws.endIndex * H)]), nwsSnow: r1(o.nws.nwsIn), typicalModelRunBeforeAdjustment: r1(o.nws.ensIn), adjustmentFactor: o.nws.scale } : null,
    note: "snow = each model with the site's snow rules and its adjustment toward NWS (the same numbers as the Snow forecast chart lines); rawSnow = the model before that adjustment; water = liquid equivalent in inches. Ensembles are the median and 10th–90th percentile of their runs, adjusted the same way. site = Weather Window's forecast (NWS while it lasts, then the ensemble median).",
    windows,
    byDay,
    storms: ins?.storms || [],
    stormsNote: ins?.storms?.length ? "From Insights: each storm's window, with GFS, ECMWF, GEM and ICON water and snow, ensemble medians, NWS, NBM and HRRR (HRRR reaches only about 48 hours)." : null,
  };
}

/* ---------- Readable text for one place ---------- */
function placeMarkdown(L) {
  const tz = zoneOf(L.location.region);
  const out = [`# ${L.location.name} (${L.location.region === "ne" ? "New England" : "Utah"}) — Weather Window snapshot`, ""];
  out.push(`Captured ${L.capturedAt ? when(L.capturedAt, tz) : "unavailable"}. NWS forecast issued ${L.nws?.points?.[0]?.issued ? when(L.nws.points[0].issued, tz) : "unavailable"}. Snow and model outlook built ${L.models?.built ? when(L.models.built, tz) : "unavailable"}. Times below are ${tz === "America/Denver" ? "Mountain" : "Eastern"}.`);
  for (const [k, v] of Object.entries(L.carriedOver || {})) out.push(`Note: ${k} could not be read this run; shown from ${when(v, tz)}.`);
  out.push("");
  out.push("## Alerts", L.alerts?.length ? L.alerts.map((a) => `- ${a.event}: ${a.headline || ""}`).join("\n") : "No active NWS alerts.", "");
  for (const p of L.nws?.points || []) {
    out.push(`## NWS forecast · ${p.label}${p.where ? ` (${p.where})` : ""}${p.gridElevFt ? `, NWS grid ${p.gridElevFt} ft` : ""}${p.issued ? `, issued ${when(p.issued, tz)}` : ""}`);
    if (p.observed) out.push(`Now: ${p.observed.tempF ?? "?"}°F${p.observed.weather ? `, ${p.observed.weather}` : ""}${Number.isFinite(p.observed.windMph) ? `, wind ${p.observed.windMph} mph` : ""} at ${p.observed.station} (${ageText(p.observed.time)}${p.observed.stale ? ", no recent report" : ""}).`);
    out.push(...(p.periods || []).map((q) => `- ${q.name}: ${q.text}${q.pop != null ? ` (precip ${q.pop}%)` : ""}`));
    if (p.forecastError) out.push(`NWS forecast unavailable this run (${p.forecastError}).`);
    out.push("");
  }
  const M = L.models;
  if (M) {
    out.push(`## Snow and models (${M.basis})`);
    if (M.nws) out.push(`NWS gridded snow ${inch(M.nws.nwsSnow)} through ${M.nws.coversThrough}; the typical model run had ${inch(M.nws.typicalModelRunBeforeAdjustment)} for the same hours before adjustment (factor ×${M.nws.adjustmentFactor}).`);
    for (const w of M.windows) {
      out.push(`### ${w.label} (${w.from} to ${w.to})`);
      out.push(`- Weather Window forecast: ${inch(w.site.snow)} snow (likely ${inch(w.site.snowLo)}–${inch(w.site.snowHi)}), ${w.site.water ?? "n/a"} in water${w.snowLevelFt ? `; snow level ${w.snowLevelFt.lowest === w.snowLevelFt.highest ? w.snowLevelFt.lowest : `${w.snowLevelFt.lowest}–${w.snowLevelFt.highest}`} ft when wet` : ""}`);
      out.push(...w.models.map((m) => `- ${m.name}: ${inch(m.snow)} snow (raw ${inch(m.rawSnow)}), ${m.water ?? "n/a"} in water${m.snowTiming ? `, snow ${m.snowTiming.from} to ${m.snowTiming.to}` : ""}${m.coversWindow ? "" : " (model ends before the window does)"}`));
      out.push(...w.ensembles.map((e) => `- ${e.name} ensemble (${e.runs} runs): median ${inch(e.snow)}, 10–90% ${inch(e.snowLo)}–${inch(e.snowHi)}`));
    }
    if (M.byDay.length) {
      out.push("### Snow by day and model (inches, local midnight to midnight)");
      out.push(...M.byDay.map((d) => `- ${d.date}: ${d.models.map((m) => `${m.name} ${m.snow ?? "–"}`).join(", ")}`));
    }
    if (M.storms.length) {
      out.push("### Storms (from Insights)");
      for (const s of M.storms) {
        const parts = [`${when(s.start, tz)} to ${when(s.end, tz)}${s.confidence ? `, ${s.confidence.toLowerCase()} confidence` : ""}`];
        if (s.site) parts.push(`site ${inch(s.site.snow)} (${inch(s.site.snowLo)}–${inch(s.site.snowHi)})`);
        if (s.nws) parts.push(`NWS ${inch(s.nws.snow)} snow, ${s.nws.liquid ?? "n/a"} in water`);
        parts.push(...(s.models || []).map((m) => `${m.name} ${m.liquid ?? "n/a"} in water / ${inch(m.snow)} snow${m.onset ? ` from ${when(m.onset, tz)}` : ""}`));
        parts.push(...(s.ensembles || []).map((e) => `${e.name} median ${e.liquid ?? "n/a"} in water / ${inch(e.snow)} snow`));
        if (s.nbm) parts.push(`NBM ${s.nbm.liquid} in water / ${inch(s.nbm.snow)} snow`);
        if (s.hrrr) parts.push(`HRRR ${s.hrrr.liquid} in water through ${when(s.hrrr.through, tz)}`);
        out.push(`- ${parts.join("; ")}`);
      }
    }
    out.push("");
  }
  for (const d of L.dailyGuidance || []) {
    out.push(`## Daily model guidance · ${d.where} (as in Model comparison; snow is each model's raw estimate)`);
    out.push(...d.days.map((r) => `- ${r.date}: ${r.values.map((v) => `${v.name} ${v.high == null ? "?" : Math.round(v.high)}/${v.low == null ? "?" : Math.round(v.low)}°F, ${v.rain == null ? "?" : r2(v.rain)} in${v.snow != null ? `, ${r1(v.snow)} in snow` : ""}`).join("; ")}`));
    out.push("");
  }
  if (L.discussion) out.push(`## NWS forecast discussion`, `Office ${L.discussion.office}, issued ${L.discussion.issued ? when(L.discussion.issued, tz) : "unavailable"}. Full text: ai/discussions/${L.discussion.office}.txt`, "");
  for (const [k, t] of Object.entries(L.pages || {})) if (t) out.push(`## Page text · ${k}`, t, "");
  return out.join("\n");
}

/* ---------- Assemble ---------- */
mkdirSync(at("ai/locations"), { recursive: true });
mkdirSync(at("ai/discussions"), { recursive: true });
mkdirSync(at("ai/pages"), { recursive: true });
const discussions = {};
for (const f of readdirSync(at("ai/discussions")).filter((f) => f.endsWith(".json"))) discussions[f.slice(0, -5)] = read(at("ai/discussions", f));
if (cap && existsSync(join(cap, "discussions")))
  for (const f of readdirSync(join(cap, "discussions"))) {
    const d = read(join(cap, "discussions", f));
    const prev = discussions[f.slice(0, -5)];
    const use = d?.text ? { ...d, capturedAt: generatedAt } : prev?.text ? { ...prev, carriedOver: true } : d;
    if (!use?.office) continue;
    discussions[use.office] = use;
    writeFileSync(at("ai/discussions", f), JSON.stringify(use, null, 1) + "\n");
    if (use.text) writeFileSync(at("ai/discussions", f.replace(/\.json$/, ".txt")), `NWS Area Forecast Discussion · ${use.office} · issued ${use.issued}${use.carriedOver ? " (carried over: this run could not read a newer one)" : ""}\n\n${use.text}\n`);
  }
const pageNames = new Set(existsSync(at("ai/pages")) ? readdirSync(at("ai/pages")) : []);
if (cap && existsSync(join(cap, "pages")))
  for (const f of readdirSync(join(cap, "pages"))) {
    const t = readText(join(cap, "pages", f));
    if (t && t.trim().length > 40) {
      writeFileSync(at("ai/pages", f), `Weather Window page text, captured ${generatedAt}\n\n${t}`);
      pageNames.add(f);
    }
  }

const captured = {};
if (cap && existsSync(join(cap, "places"))) for (const f of readdirSync(join(cap, "places"))) captured[f.slice(0, -5)] = read(join(cap, "places", f));
const ids = new Set([...Object.keys(captured), ...Object.keys(summary?.places || {}), ...readdirSync(at("ai/locations")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5))]);
if (!ids.size) throw Error("Nothing to publish: no page capture and no mountain summary");
const locations = [];
const digest = [];
for (const id of ids) {
  const c = captured[id];
  const prev = read(at("ai/locations", `${id}.json`));
  const sp = summary?.places?.[id];
  const section = c?.section || sp?.section || prev?.location?.region;
  const o = c?.data?.outlook && !c.data.outlook.error && c.data.outlook.dets ? c.data.outlook : read(at("outlook", `${id}.json`));
  const L = {
    schemaVersion: 2,
    location: { id, name: c?.name || sp?.name || prev?.location?.name, region: section, type: c ? (c.mountain ? "ski-area" : "town") : prev?.location?.type || "ski-area", elevationFt: o?.elev ?? sp?.elev ?? null, baseFt: o?.base ?? sp?.base ?? null, summitFt: o?.summit ?? sp?.summit ?? null, timezone: zoneOf(section), points: c?.points?.map((p) => ({ lat: p[0], lon: p[1], where: p[2] })) || prev?.location?.points || null },
    generatedAt,
    capturedAt: c?.capturedAt || null,
    carriedOver: {},
    alerts: c?.data?.alerts || [],
    nws: c?.data?.points ? { points: c.data.points.map(({ hourly, ...p }) => p) } : null,
    hourly: c?.data?.points ? c.data.points.map((p) => ({ label: p.label, next48h: p.hourly || null })) : null,
    snowfall: o ? { basis: o.ski ? "summit" : "ground", built: o.built, unit: "in", totals: o.totals || null, spans: o.spans || null, segments: (o.segments || []).map(({ date, half, mid, lo, hi, src, temp }) => ({ date, half, mid, lo, hi, src, temp })) } : sp ? { built: sp.built, unit: "in", totals: sp.totals || null, segments: sp.segments || [] } : null,
    models: modelSection(o, c?.data?.insights),
    dailyGuidance: c?.data?.daily || [],
    discussion: null,
    pages: c ? { forecast: c.pages?.forecast || "", insights: c.pages?.insights || "", snow: (cap && readText(join(cap, "pages", `snow-${id}.txt`))) || "" } : null,
    pageStatus: c?.status || null,
    sources: { forecast: "NWS point forecast (text from forecast.weather.gov, as the dashboard shows it)", snow: "Weather Window SnowCore (assets/snowcore.js)", models: "Open-Meteo: ECMWF, GFS, ICON, GEM, HRRR, NBM; GEFS and ECMWF ensembles", modelDetailUrl: sp ? base + "outlook/" + id + ".json" : null },
  };
  // Keep the last good copy of a section this run couldn't read, labeled with its own time.
  const good = (x) => (Array.isArray(x) ? x.length > 0 : !!x && !(x.points && !x.points.some((p) => p.periods?.length)) && !(typeof x.forecast === "string" && !x.forecast && !x.insights));
  if (!c && prev) {
    // A run without a page capture (the outlook job refreshing the models): the rest stays as the last capture left it.
    for (const k of ["alerts", "capturedAt", "pageStatus"]) L[k] = prev[k];
    L.carriedOver = { ...(prev.carriedOver || {}) };
    for (const k of ["nws", "hourly", "dailyGuidance", "pages"]) if (!good(L[k]) && good(prev[k])) L[k] = prev[k];
  }
  for (const k of ["nws", "hourly", "models", "dailyGuidance", "pages"])
    if (!good(L[k]) && prev && good(prev[k])) {
      L[k] = prev[k];
      L.carriedOver[k] = prev.carriedOver?.[k] || prev.capturedAt || prev.generatedAt;
    }
  for (const k of Object.keys(L.carriedOver)) if (good(L[k]) && L[k] !== prev?.[k]) delete L.carriedOver[k];
  const office = L.nws?.points?.find((p) => p.office)?.office;
  if (office && discussions[office]) L.discussion = { office, issued: discussions[office].issued || null, url: base + `ai/discussions/${office}.txt` };
  writeFileSync(at("ai/locations", `${id}.json`), JSON.stringify(L) + "\n");
  writeFileSync(at("ai/locations", `${id}.md`), placeMarkdown(L) + "\n");
  locations.push({ id, name: L.location.name, region: section, type: L.location.type, json: base + `ai/locations/${id}.json`, text: base + `ai/locations/${id}.md`, capturedAt: L.capturedAt, nwsIssued: L.nws?.points?.[0]?.issued || null, outlookBuilt: L.models?.built || L.snowfall?.built || null, carriedOver: Object.keys(L.carriedOver) });
  // A few lines per place for ai/summary.md.
  const tz = zoneOf(section);
  const p0 = L.nws?.points?.[0];
  const w5 = L.models?.windows?.find((w) => w.label === "next 5 days");
  const lines = [`## ${L.location.name}${L.alerts?.length ? ` — ${L.alerts.map((a) => a.event).join(", ")}` : ""}`];
  if (p0?.periods?.length) lines.push(...p0.periods.slice(0, 3).map((q) => `- ${q.name}: ${q.short}, ${q.temp}°${q.unit}${q.pop != null ? `, precip ${q.pop}%` : ""}`));
  if (L.snowfall?.totals?.[5]) lines.push(`- Snow (${L.snowfall.basis || "summit"}): 5 days ${inch(L.snowfall.totals[5].mid)} (likely ${inch(L.snowfall.totals[5].lo)}–${inch(L.snowfall.totals[5].hi)}), 10 days ${inch(L.snowfall.totals[10]?.mid)}`);
  if (w5) lines.push(`- Models, next 5 days: ${w5.models.filter((m) => m.snow != null).map((m) => `${m.name} ${inch(m.snow)}`).join(", ")}${w5.ensembles.length ? "; " + w5.ensembles.map((e) => `${e.name} median ${inch(e.snow)}`).join(", ") : ""}`);
  lines.push(`- Full file: ai/locations/${id}.md (captured ${L.capturedAt ? when(L.capturedAt, tz) : "n/a"})`);
  digest.push([section, L.location.name || id, lines.join("\n")]);
}

const order = (s) => (s === "utah" ? 0 : 1);
const sum = [
  `# Weather Window — everything at a glance`,
  `Built ${when(NOW, "America/Denver")}. Utah times are Mountain, New England Eastern. Each place's full file has every NWS period, the next 48 hours, snow and each model.`,
  "",
  `Forecast discussions: ${Object.values(discussions).map((d) => `${d.office} issued ${d.issued ? when(d.issued, d.office === "SLC" ? "America/Denver" : "America/New_York") : "unavailable"} (ai/discussions/${d.office}.txt)`).join("; ") || "none this run"}.`,
  "",
  ...digest.sort((a, b) => order(a[0]) - order(b[0])).map((x) => x[2] + "\n"),
].join("\n");
writeFileSync(at("ai/summary.md"), sum);

const overview = {
  schemaVersion: 2,
  generatedAt,
  capturedAt: cap ? generatedAt : prevIndex?.capturedAt || null,
  forecastUpdatedAt: summary?.updated || null,
  howToRead:
    "Start with ai/summary.md for every place in a few lines. Each place has ai/locations/<id>.md (readable: alerts, conditions, every NWS period, snow and each model by window, day and storm, then the page text) and ai/locations/<id>.json (the same, structured). NWS discussions are ai/discussions/<OFFICE>.txt. Check capturedAt and the issue times before calling anything current; carriedOver lists sections shown from an earlier run.",
  summary: base + "ai/summary.md",
  locations: locations.sort((a, b) => order(a.region) - order(b.region)),
  discussions: Object.values(discussions).map((d) => ({ office: d.office, issued: d.issued || null, text: base + `ai/discussions/${d.office}.txt`, carriedOver: !!d.carriedOver })),
  pages: [...pageNames].map((f) => ({ name: f.replace(/\.txt$/, ""), text: base + `ai/pages/${f}` })),
  sections: {
    forecast: { status: cap ? "available" : prevIndex?.sections?.forecast?.status || "partial", description: "NWS point forecast for every place and point, current observation and the next 48 hours" },
    snow: { status: "available", url: base + "outlook/summary.json" },
    models: { status: "available", description: "Each model and ensemble by window, day and storm, in each place's file", urlTemplate: base + "outlook/{locationId}.json" },
    insights: { status: cap ? "available" : prevIndex?.sections?.insights?.status || "partial", description: "The Insights page text (forecast story, storms, model comparison) in each place's file" },
    discussion: { status: Object.keys(discussions).length ? "available" : "unavailable" },
    longRange: { status: longRange ? "available" : "unavailable", url: longRange ? base + "long-range.json" : null, updatedAt: longRange?.generatedAt || null },
    usSnow: { status: us ? "available" : "unavailable", url: us ? base + "us-snow.json" : null, updatedAt: us?.generatedAt || null },
    radar: { status: "not-exported", description: "Radar, maps and webcams are pictures and video" },
  },
  source: "Weather Window",
  notes: "Read-only copy of what the dashboard shows. Data are public. Do not present stale forecasts as current.",
};
writeFileSync(at("ai/index.json"), JSON.stringify(overview, null, 2) + "\n");
console.log(`Published AI feed: ${locations.length} places, ${Object.keys(discussions).length} discussions, ${pageNames.size} pages`);
