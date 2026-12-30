/* On-mountain stations panel (Forecast page). Resorts that run several weather stations get a base-to-summit
   table from the free NWS feed. Loaded after common.js; app.js calls Stations.load() under current conditions.
   Stations often skip a sensor for a report or two, so each value is the newest one actually reported. */
const Stations = (() => {
  const PLACES = {
    "deer-valley": [
      { id: "EMPUT", name: "Empire Peak", ft: 9570 },
      { id: "MBY", name: "Mount Baldy", ft: 9347 },
      { id: "DVO", name: "Ontario", ft: 9100 },
      { id: "DVP", name: "Park Peak", ft: 8868 },
      { id: "DVB", name: "Bald Eagle", ft: 8400 },
      { id: "SNV", name: "Ruby", ft: 8300 },
      { id: "DVE", name: "Burns", ft: 7333 },
    ],
  };
  const MIN = 60000,
    MAX_AGE = 120 * MIN, // same limit as the current conditions card
    CACHE = 5 * MIN;
  const cache = new Map();

  // NWS marks readings that failed its checks with "X".
  const val = (q) => (q && Number.isFinite(q.value) && q.qualityControl !== "X" ? q.value : null);

  /* One station's reports → the row to show. Temperature: newest within 2 hours. Wind: newest within the hour
     before the station's last report. Gust: the strongest in that hour. */
  function read(st, json, now = Date.now()) {
    const obs = (json?.features || [])
      .map((f) => ({ t: Date.parse(f.properties?.timestamp), p: f.properties }))
      .filter((o) => Number.isFinite(o.t) && o.t <= now + 10 * MIN && now - o.t <= MAX_AGE)
      .sort((a, b) => b.t - a.t);
    const row = { ...st, time: null, temp: null, wind: null, dir: null, gust: null };
    if (!obs.length) return row;
    const hour = obs.filter((o) => obs[0].t - o.t <= 60 * MIN);
    const t = obs.find((o) => val(o.p.temperature) != null);
    if (t) row.temp = cToF(val(t.p.temperature));
    const w = hour.find((o) => val(o.p.windSpeed) != null);
    if (w) {
      row.wind = kmhToMph(val(w.p.windSpeed));
      row.dir = val(w.p.windDirection);
    }
    const gusts = hour.map((o) => val(o.p.windGust)).filter((v) => v != null);
    if (gusts.length) row.gust = kmhToMph(Math.max(...gusts));
    // The row is as old as its oldest "current" value, so a filled-in reading never looks newer than it is.
    const used = [t?.t, w?.t].filter(Number.isFinite);
    if (used.length) row.time = Math.min(...used);
    else if (row.gust != null) row.time = obs[0].t;
    return row;
  }

  /* The one-line takeaway: how temperature changes with height, then the strongest gust. */
  function headline(rows) {
    const temps = rows.filter((r) => r.temp != null).sort((a, b) => a.ft - b.ft);
    const out = [];
    if (temps.length > 1) {
      const low = temps[0],
        top = temps[temps.length - 1],
        warm = temps.slice(1).reduce((a, b) => (b.temp > a.temp ? b : a));
      if (warm.temp - low.temp >= 3)
        out.push(`Inversion: ${warm.temp}° at ${warm.name}, ${low.temp}° lower down at ${low.name}`);
      else out.push(`${low.temp}° at ${low.name}, ${top.temp}° at ${top.name}`);
    }
    const g = rows.filter((r) => r.gust != null).sort((a, b) => b.gust - a.gust)[0];
    if (g && g.gust >= 15) out.push(`gusts to ${g.gust} mph at ${g.name}`);
    return out.join(" · ");
  }

  const windText = (r) =>
    r.wind == null ? "–" : r.wind === 0 ? "Calm" : `${r.dir == null ? "" : compass(r.dir) + " "}${r.wind}`;

  function html(rows, open) {
    const live = rows.filter((r) => r.time != null).sort((a, b) => b.ft - a.ft);
    const quiet = rows.filter((r) => r.time == null);
    const title = '<h3 class="stn-title">Stations on the mountain</h3>';
    if (!live.length)
      return `${title}<p class="muted stn-note">No station has reported in the last 2 hours. NWS feeds are sometimes delayed.</p>`;
    const body = live
      .map(
        (r) =>
          `<tr><th scope="row">${escapeHTML(r.name)}<small><span>${r.ft.toLocaleString("en-US")} ft</span> <span>${ago(r.time)}</span></small></th><td class="stn-temp">${r.temp == null ? "–" : r.temp + "°"}</td><td>${windText(r)}</td><td>${r.gust == null ? "–" : r.gust}</td></tr>`,
      )
      .join("");
    return `${title}<p class="stn-head">${escapeHTML(headline(live))}</p>
      <details class="stn-more"${open ? " open" : ""}><summary>${live.length} station${live.length === 1 ? "" : "s"}, summit to base</summary>
      <table class="stn-table"><thead><tr><th scope="col">Station</th><th scope="col">Temp °F</th><th scope="col">Wind mph</th><th scope="col">Top gust, 1 hr</th></tr></thead><tbody>${body}</tbody></table>
      <p class="muted stn-note">Deer Valley Resort stations via NWS; the feed can run close to an hour behind. A dash means no reading.${quiet.length ? ` Not reporting: ${quiet.map((r) => escapeHTML(r.name)).join(", ")}.` : ""}</p></details>`;
  }

  function fetchRows(key) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.time < CACHE) return hit.promise;
    let failed = 0;
    const promise = Promise.all(
      PLACES[key].map((st) =>
        getJSON(`https://api.weather.gov/stations/${st.id}/observations?limit=24`)
          .then((j) => read(st, j))
          .catch(() => (failed++, read(st, null))),
      ),
    ).then((rows) => {
      if (failed === rows.length) throw Error("No station data");
      if (failed) cache.delete(key); // try the missing ones again on the next refresh
      return rows;
    });
    cache.set(key, { time: Date.now(), promise });
    promise.catch(() => cache.delete(key));
    return promise;
  }

  const has = (key) => Object.hasOwn(PLACES, key);
  let userOpen = null; // remembers the reader's choice across refreshes
  async function load(key, el) {
    if (!el || !has(key)) return;
    try {
      const rows = await fetchRows(key);
      if (!el.isConnected) return;
      el.innerHTML = html(rows, userOpen ?? matchMedia("(min-width: 761px)").matches);
      const d = el.querySelector("details");
      d?.querySelector("summary").addEventListener("click", () => (userOpen = !d.open));
    } catch {
      if (el.isConnected)
        el.innerHTML = '<h3 class="stn-title">Stations on the mountain</h3><p class="muted stn-note">Station readings are temporarily unavailable.</p>';
    }
  }
  return { has, load, read, headline, html, clear: () => cache.clear() };
})();
