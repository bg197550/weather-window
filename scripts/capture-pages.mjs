/* Opens Weather Window's own pages in a headless browser and saves what each one shows, so the AI feed
   (scripts/build-ai-feed.mjs) can be built from the very numbers and words on the screen.
   Usage: node scripts/capture-pages.mjs <siteDir> <outDir>
   siteDir: a checkout of the site (served locally, so the capture runs the code in that checkout).
   Writes <outDir>/places/<slug>.json (page text plus the forecast data the page used), <outDir>/discussions/<OFFICE>.json,
   <outDir>/pages/<name>.txt and <outDir>/alerts.json. A page that won't finish loading is saved as far as it got,
   marked incomplete. Needs the playwright package and a Chromium (npx playwright install chromium). */
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";

const site = process.argv[2] || ".";
const out = process.argv[3] || "capture";
const only = (process.env.ONLY || "").split(",").filter(Boolean); // e.g. ONLY=snyderville,alta for a quick test
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

const server = createServer(async (req, res) => {
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
    let file = join(site, path);
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

for (const d of ["places", "discussions", "pages"]) await mkdir(join(out, d), { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ timezoneId: "America/Denver", locale: "en-US", serviceWorkers: "block", viewport: { width: 1280, height: 1600 } });
const page = await context.newPage();
page.on("pageerror", (e) => console.log("  page error:", e.message));

/* Wait until nothing on the page still says it is loading (or the time runs out), then a moment for late cards. */
async function settle(ms = 90000) {
  const t0 = Date.now();
  const done = await page
    .waitForFunction(
      () => {
        const root = document.querySelector("#content") || document.querySelector("main");
        const busy = [...(root?.querySelectorAll(".state") || [])].filter((e) => (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null) && /^(Loading|Checking|Searching)/.test(e.textContent.trim())); // hidden panels (an unopened hourly table) wait for a tap
        return root?.children.length && !busy.length;
      },
      null,
      { timeout: ms, polling: 500 },
    )
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(1500);
  return { complete: done, seconds: Math.round((Date.now() - t0) / 1000) };
}
async function contentText() {
  return page.evaluate(() => {
    const el = document.querySelector("#content") || document.querySelector("main");
    // Folded sections hold much of the detail; open them so the saved copy has everything the page can show.
    const shut = [...(el?.querySelectorAll("details:not([open])") || [])];
    shut.forEach((d) => (d.open = true));
    const text = (el?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    shut.forEach((d) => (d.open = false));
    return text;
  });
}
async function go(path, hash) {
  const url = base + path;
  const now = await page.evaluate(() => location.origin + location.pathname).catch(() => "");
  if (now === url) await page.evaluate((h) => (location.hash = h), hash);
  else await page.goto(url + "#" + hash, { waitUntil: "domcontentloaded", timeout: 60000 });
  return settle();
}

/* ---------- Weather pages: every place, Forecast and Insights ---------- */
await go("", "utah/snyderville/forecast");
const places = await page.evaluate(() => [
  ...utah.map((p, i) => ({ section: "utah", i, name: p.name, slug: slug(p.name), mountain: isMountain(p), points: p.p })),
  ...ne.map((p, i) => ({ section: "ne", i, name: p.name, slug: slug(p.name), mountain: isMountain(p), points: p.p })),
]);
// Alerts for every place, as the alert bar has them.
await page.evaluate(() => refreshAllAlerts()).catch(() => {});
const offices = new Map();
for (const pl of places) {
  if (only.length && !only.includes(pl.slug)) continue;
  console.log(`${pl.slug}:`);
  const rec = { name: pl.name, slug: pl.slug, section: pl.section, mountain: pl.mountain, points: pl.points, capturedAt: new Date().toISOString(), pages: {}, status: {} };
  for (const v of ["forecast", "insights"]) {
    const st = await go("", `${pl.section}/${pl.slug}/${v}`);
    rec.pages[v] = await contentText();
    rec.status[v] = st;
    console.log(`  ${v}: ${st.complete ? "loaded" : "incomplete"} in ${st.seconds} s, ${rec.pages[v].length} characters`);
  }
  // The data behind those views, read through the page's own functions (most come from its caches).
  rec.data = await page
    .evaluate(
      async ({ section, i }) => {
        const place = (section === "utah" ? utah : ne)[i];
        const err = (e) => String(e?.message || e);
        const pts = await (typeof forecastPoints === "function" ? forecastPoints(place, section) : uniquePoints(place, true)).catch(() => place.p.map((p) => ({ p, label: p[2], merged: [{ p }] })));
        const points = [];
        for (const pt of pts) {
          const x = { label: pt.label, lat: pt.p[0], lon: pt.p[1], where: pt.p[2], covers: pt.merged.map((m) => m.p[2]) };
          try {
            const d = await pointForecast(pt.p);
            Object.assign(x, {
              office: d.point.cwa || d.point.gridId,
              grid: `${d.point.gridId}/${d.point.gridX},${d.point.gridY}`,
              gridElevFt: gridFeet(d),
              issued: d.forecast.updateTime,
              periods: (d.forecast.periods || []).map((q) => ({ name: q.name, start: q.startTime, end: q.endTime, day: q.isDaytime, temp: q.temperature, unit: q.temperatureUnit, wind: q.windSpeed, windDir: q.windDirection, short: q.shortForecast, pop: q.probabilityOfPrecipitation?.value ?? null, text: q.detailedForecast })),
            });
          } catch (e) {
            x.forecastError = err(e);
          }
          try {
            const o = await observation(pt.obsP || pt.p);
            x.observed = { station: o.station, id: o.id, elevFt: o.elevFt, time: new Date(o.time).toISOString(), stale: !!o.stale, tempF: o.temp, weather: o.text, windMph: o.wind, gustMph: o.gust, windDir: o.dir, humidity: o.humidity, windChillF: o.windChill };
          } catch (e) {
            x.observedError = err(e);
          }
          try {
            const h = await hourly(pt.p);
            x.hourly = (h.periods || [])
              .filter((q) => Date.parse(q.endTime) > Date.now())
              .slice(0, 48)
              .map((q) => ({ start: q.startTime, temp: q.temperature, pop: q.probabilityOfPrecipitation?.value ?? null, wind: q.windSpeed, gust: q.windGust ?? null, windDir: q.windDirection, short: q.shortForecast }));
          } catch (e) {
            x.hourlyError = err(e);
          }
          points.push(x);
        }
        const alerts = (placeAlerts.get(section + ":" + i) || []).map((a) => ({ event: a.event, headline: a.headline, severity: a.severity, onset: a.onset, ends: a.ends || a.expires, areas: a.areaDesc, description: a.description, instruction: a.instruction }));
        // Daily model guidance, as in the Model comparison card (mid mountain and peak where the place has both).
        const daily = [];
        for (const p of place.p) {
          const e = modelCache.get(`${p[0]},${p[1]}`);
          if (!e) continue;
          const res = (await e.promise).filter((r) => r.status === "fulfilled" && r.value.data.daily?.time).map((r) => r.value);
          if (res.length) daily.push({ where: p[2], models: res.map((r) => r.name), days: modelRows(res, section).map((r) => ({ date: r.date, values: r.values })) });
        }
        let outlook = null;
        if (typeof SnowCore !== "undefined")
          outlook = await Promise.race([SnowCore.forPlace(place, section).catch((e) => ({ error: err(e) })), new Promise((r) => setTimeout(() => r({ error: "timed out" }), 30000))]);
        const ins = window.insLast;
        return { points, alerts, daily, outlook, insights: ins && points.some((q) => ins.key === `${q.lat},${q.lon}`) ? ins : ins ? { ...ins, note: "for the peak point" } : null };
      },
      { section: pl.section, i: pl.i },
    )
    .catch((e) => ({ error: String(e.message || e) }));
  for (const q of rec.data.points || []) if (q.office && !offices.has(q.office)) offices.set(q.office, [q.lat, q.lon]);
  await writeFile(join(out, "places", `${pl.slug}.json`), JSON.stringify(rec));
}

/* ---------- Forecast discussions, once per NWS office, the same latest issue the Discussion view shows ---------- */
for (const [code] of offices) {
  const afd = await page
    .evaluate(async (code) => {
      const list = await getJSON(`https://api.weather.gov/products/types/AFD/locations/${code}`);
      const latest = [...(list["@graph"] || [])].sort((a, b) => Date.parse(b.issuanceTime) - Date.parse(a.issuanceTime))[0];
      if (!latest?.["@id"]?.startsWith("https://api.weather.gov/products/")) throw Error("No discussion");
      const a = await getJSON(latest["@id"]);
      return { office: code, issued: a.issuanceTime, id: a.id, text: a.productText };
    }, code)
    .catch((e) => ({ office: code, error: String(e.message || e) }));
  console.log(`discussion ${code}: ${afd.issued || afd.error}`);
  await writeFile(join(out, "discussions", `${code}.json`), JSON.stringify(afd));
}
// Alerts across both regions, as the alert bar lists them.
await writeFile(join(out, "alerts.json"), JSON.stringify(await page.evaluate(() => ({ at: new Date().toISOString(), utah: regionAlerts.utah.map((a) => ({ event: a.event, headline: a.headline, severity: a.severity, onset: a.onset, ends: a.ends || a.expires, areas: a.areaDesc })), ne: regionAlerts.ne.map((a) => ({ event: a.event, headline: a.headline, severity: a.severity, onset: a.onset, ends: a.ends || a.expires, areas: a.areaDesc })) })).catch(() => null)));

/* ---------- Whole-site pages: long range, the Snow section and the US snow map ---------- */
const pagesToRead = [
  ["long-range", "", "long"],
  ["snow-utah", "snow/", "forecast/utah"],
  ["snow-new-england", "snow/", "forecast/ne"],
  ["snowpack", "snow/", "snowpack"],
  ...places.filter((p) => p.mountain && (!only.length || only.includes(p.slug))).map((p) => [`snow-${p.slug}`, "snow/", `mountain/${p.section}/${p.slug}`]),
  ["us-snow", "us-snow.html", ""],
];
for (const [name, path, hash] of pagesToRead) {
  const st = await go(path, hash);
  const text = await contentText();
  console.log(`page ${name}: ${st.complete ? "loaded" : "incomplete"} in ${st.seconds} s, ${text.length} characters`);
  await writeFile(join(out, "pages", `${name}.txt`), `${st.complete ? "" : "[incomplete: part of this page was still loading]\n"}${text}\n`);
}
await browser.close();
server.close();
