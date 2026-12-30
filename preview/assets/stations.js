/* Weather Stations page (stations.html). Resorts that run several weather stations get a base-to-summit table
   from the free NWS feed. Loaded after common.js; the Forecast page uses Stations.has() to show the link.
   Stations often skip a sensor for a report or two, so each value is the newest one actually reported. */
const Stations = (() => {
  /* Keyed by the place's slug. "map" centers the Synoptic map link. A neighbor's station says whose it is. */
  const S = (id, name, ft) => ({ id, name, ft });
  const PARK_CITY = [
    S("PCM04", "9990", 9990),
    S("PCM01", "Murdock", 9326),
    S("PCM06", "Daybreak", 9240),
    S("PCM02", "Condor", 8995),
    S("PCM05", "Tombstone", 8927),
    S("PCM03", "Lookout", 8275),
    S("PC018", "Park City Mountain", 8183),
    S("WPKUT", "West Peak", 8093),
  ];
  const PLACES = {
    "deer-valley": { name: "Deer Valley", map: "12.6/40.613/-111.488", list: [
      S("EMPUT", "Empire Peak", 9570),
      S("MBY", "Mount Baldy", 9347),
      S("DVO", "Ontario", 9100),
      S("DVP", "Park Peak", 8868),
      S("DVB", "Bald Eagle", 8400),
      S("SNV", "Ruby", 8300),
      S("DVE", "Burns", 7333),
    ] },
    "park-city-mountain": { name: "Park City Mountain", map: "12/40.67/-111.56", list: PARK_CITY },
    "canyons-resort": { name: "Canyons Resort", map: "12/40.67/-111.56", list: PARK_CITY },
    alta: { name: "Alta", map: "12.6/40.583/-111.635", list: [
      S("AMB", "Mt Baldy", 11066),
      S("CLN", "Collins", 9662),
      S("PC064", "Albion Basin", 9026),
      S("AGD", "Guard House", 8799),
      S("ATH20", "Atwater", 8752),
    ] },
    snowbird: { name: "Snowbird", map: "12.6/40.573/-111.65", list: [
      S("AMB", "Alta: Mt Baldy", 11066),
      S("SBDU1", "Snowbird", 9177),
      S("UTALC", "Canyon road", 8537),
    ] },
    solitude: { name: "Solitude", map: "12.6/40.612/-111.592", list: [
      S("SOL", "Powderhorn", 9888),
      S("SOLSM", "Summit", 9641),
      S("BRC", "Brighton Crest", 9577),
      S("SOLMB", "Moonbeam", 8750),
      S("UTBTN", "Canyon road", 8729),
      S("PC056", "Brighton base", 8693),
    ] },
    brighton: { name: "Brighton", map: "12.6/40.598/-111.588", list: [
      S("BRW", "Great Western", 10565),
      S("BRC", "Brighton Crest", 9577),
      S("BRIU1", "Brighton SNOTEL", 8765),
      S("UTBTN", "Canyon road", 8729),
      S("PC056", "Brighton base", 8693),
    ] },
    snowbasin: { name: "Snowbasin", map: "12.6/41.203/-111.865", list: [
      S("SBT15", "Strawberry Tower 15", 8372),
      S("SBBWK", "Boardwalk", 7993),
      S("SWI", "Wildcat", 7703),
      S("SNI", "Middle Bowl", 7402),
    ] },
  };
  const MIN = 60000,
    MAX_AGE = 180 * MIN, // many Wasatch stations report hourly and reach NWS up to 2 hours late
    CACHE = 5 * MIN;
  const cache = new Map();

  // NWS marks readings that failed its checks with "X".
  const val = (q) => (q && Number.isFinite(q.value) && q.qualityControl !== "X" ? q.value : null);

  /* One station's reports → the row to show. Temperature: newest within 3 hours. Wind: newest within the hour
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
  function headline(all) {
    // Compare readings from about the same time: leave out ones over an hour behind the newest.
    const newest = Math.max(...all.map((r) => r.time || 0)),
      close = all.filter((r) => newest - (r.time || 0) <= 60 * MIN),
      rows = close.filter((r) => r.temp != null).length > 1 ? close : all;
    const temps = rows.filter((r) => r.temp != null).sort((a, b) => a.ft - b.ft);
    const out = [];
    if (temps.length > 1) {
      const low = temps[0],
        top = temps[temps.length - 1],
        warm = temps.filter((r) => r.ft - low.ft >= 300).reduce((a, b) => (b.temp > a.temp ? b : a), low);
      if (warm.temp - low.temp >= 3)
        out.push(`Inversion: ${warm.temp}° at ${warm.name}, ${low.temp}° lower down at ${low.name}`);
      else out.push(`${low.temp}° at ${low.name}, ${top.temp}° at ${top.name}`);
    }
    const g = rows.filter((r) => r.gust != null).sort((a, b) => b.gust - a.gust)[0];
    if (g && g.gust >= 15) out.push(`gusts to ${g.gust} mph at ${g.name}`);
    return out.join(" · ");
  }

  /* The station's own page on Synoptic: the past day's charts, usually fresher than the NWS feed. */
  const mapURL = (map, path = "") =>
    `https://viewer.synopticdata.com/map/data/now/station-plot${path}?spv=air_temp%2Crelative_humidity%2Cdew_point_temperature%2Cwind_gust%2Csea_level_pressure&display=current#map=${map}&country=US&state=UT`;
  const nameLink = (r, map) => `<a href="${escapeHTML(mapURL(map, `/${r.id}/plots/temperature`))}" target="_blank" rel="noopener">${escapeHTML(r.name)}</a>`;

  const windText = (r) =>
    r.wind == null ? "–" : r.wind === 0 ? "Calm" : `${r.dir == null ? "" : compass(r.dir) + " "}${r.wind}`;

  function html(rows, map) {
    const live = rows.filter((r) => r.time != null).sort((a, b) => b.ft - a.ft);
    const quiet = rows.filter((r) => r.time == null);
    if (!live.length)
      return '<p class="muted stn-note">No station has reported in the last 3 hours. NWS feeds are sometimes delayed.</p>';
    const body = live
      .map(
        (r) =>
          `<tr><th scope="row">${nameLink(r, map)}<small><span>${r.ft.toLocaleString("en-US")} ft</span> <span>${ago(r.time)}</span></small></th><td class="stn-temp">${r.temp == null ? "–" : r.temp + "°"}</td><td>${windText(r)}</td><td>${r.gust == null ? "–" : r.gust}</td></tr>`,
      )
      .join("");
    return `<p class="stn-head">${escapeHTML(headline(live))}</p>
      <table class="stn-table"><thead><tr><th scope="col">Station</th><th scope="col">Temp °F</th><th scope="col">Wind mph</th><th scope="col">Top gust, 1 hr</th></tr></thead><tbody>${body}</tbody></table>
      <p class="muted stn-note">Tap a station for its past-day charts on Synoptic. Table: stations via NWS; the feed can run up to 2 hours behind. A dash means NWS sent no value; it does not mean calm.${quiet.length ? ` Not reporting: ${quiet.map((r) => nameLink(r, map)).join(", ")}.` : ""}</p>`;
  }

  function fetchRows(key) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.time < CACHE) return hit.promise;
    let failed = 0;
    const promise = Promise.all(
      PLACES[key].list.map((st) =>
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
  async function load(key, el) {
    if (!el || !has(key)) return;
    el.dataset.place = key;
    const shown = () => el.isConnected && el.dataset.place === key;
    try {
      const rows = await fetchRows(key);
      if (shown()) el.innerHTML = html(rows, PLACES[key].map);
    } catch {
      if (shown()) el.innerHTML = '<p class="muted stn-note">Station readings are temporarily unavailable. Trying again in a minute.</p>';
    }
  }
  return { has, name: (key) => PLACES[key].name, mapLink: (key) => mapURL(PLACES[key].map), load, read, headline, html };
})();
