/* Weather Stations page (stations.html). Resorts that run several weather stations get a base-to-summit table
   from the free NWS feed. Loaded after common.js; the Forecast page uses Stations.has() to show the link.
   Stations often skip a sensor for a report or two, so each value is the newest one actually reported. */
const Stations = (() => {
  /* Keyed by the place's slug. "sec" is its Weather Window section, "st" its state for the Synoptic map, "map" centers
     that map. Ski-area lists are the resort's own stations, base to summit; a neighbor's station says whose it is.
     "near" lists are the closest stations in the NWS feed that report, with miles from the place's forecast point.
     Sunday River, Sugarloaf and Mohawk Mountain have none close enough to be useful, so they get no page. */
  const S = (id, name, ft) => ({ id, name, ft });
  const N = (id, name, ft, mi) => ({ id, name, ft, mi });
  const UT = (name, map, list) => ({ name, sec: "utah", st: "UT", map, list });
  const PLACES = {
    "deer-valley": UT("Deer Valley", "12.6/40.613/-111.488", [
      S("EMPUT", "Empire Peak", 9570),
      S("MBY", "Mount Baldy", 9347),
      S("DVO", "Ontario", 9100),
      S("DVP", "Park Peak", 8868),
      S("DVB", "Bald Eagle", 8400),
      S("SNV", "Ruby", 8300),
      S("DVE", "Burns", 7333),
    ]),
    "park-city-mountain": UT("Park City Mountain", "12.6/40.63/-111.54", [
      S("PKC", "Jupiter", 10015),
      S("PCT", "Summit", 9300),
      S("THCU1", "Thaynes Canyon SNOTEL", 9247),
      S("PCLML", "Limelite", 9040),
      S("PC018", "Park City Mountain", 8183),
    ]),
    "canyons-resort": UT("Canyons Resort", "12/40.67/-111.58", [
      S("PCM04", "9990", 9990),
      S("PCM01", "Murdock", 9326),
      S("PCM06", "Daybreak", 9240),
      S("PCM02", "Condor", 8995),
      S("PCM05", "Tombstone", 8927),
      S("PCM03", "Lookout", 8275),
      S("WPKUT", "West Peak, Olympic Park", 8093),
    ]),
    alta: UT("Alta", "12.6/40.583/-111.635", [
      S("AMB", "Mt Baldy", 11066),
      S("CLN", "Collins", 9662),
      S("PC064", "Albion Basin", 9026),
      S("AGD", "Guard House", 8799),
      S("ATH20", "Atwater", 8752),
    ]),
    snowbird: UT("Snowbird", "12.6/40.573/-111.65", [
      S("AMB", "Alta: Mt Baldy", 11066),
      S("SBDU1", "Snowbird", 9177),
      S("UTALC", "Canyon road", 8537),
    ]),
    solitude: UT("Solitude", "12.6/40.612/-111.592", [
      S("SOL", "Powderhorn", 9888),
      S("SOLSM", "Summit", 9641),
      S("BRC", "Brighton Crest", 9577),
      S("SOLMB", "Moonbeam", 8750),
      S("UTBTN", "Canyon road", 8729),
      S("PC056", "Brighton base", 8693),
    ]),
    brighton: UT("Brighton", "12.6/40.598/-111.588", [
      S("BRW", "Great Western", 10565),
      S("BRC", "Brighton Crest", 9577),
      S("BRIU1", "Brighton SNOTEL", 8765),
      S("UTBTN", "Canyon road", 8729),
      S("PC056", "Brighton base", 8693),
    ]),
    snowbasin: UT("Snowbasin", "12.6/41.203/-111.865", [
      S("SBT15", "Strawberry Tower 15", 8372),
      S("SBBWK", "Boardwalk", 7993),
      S("SWI", "Wildcat", 7703),
      S("SNI", "Middle Bowl", 7402),
    ]),
    snyderville: { name: "Snyderville", sec: "utah", st: "UT", near: true, map: "12.6/40.6957/-111.5442", list: [
      N("G5423", "Snyderville home station", 6574, 0.7),
      N("KIJ", "Kimball Junction, I-80", 6403, 2.2),
      N("UT224", "SR-224 at Meadows Dr", 6697, 1.8),
      N("ABGUT", "Olympic Park, Airbag", 7061, 1.4),
      N("WPKUT", "Olympic Park, West Peak", 8093, 1.6),
    ] },
    "park-city": { name: "Park City", sec: "utah", st: "UT", near: true, map: "12.6/40.647/-111.498", list: [
      N("PC065", "Aerie", 7481, 0.6),
      N("PACU1", "Park City golf course", 6856, 1.3),
      N("UTONM", "SR-224 at Ontario Mine", 7723, 1.5),
      N("DVE", "Deer Valley: Burns", 7333, 1.3),
      N("PC018", "Park City Mountain", 8183, 1.2),
    ] },
    boston: { name: "Boston", sec: "ne", st: "MA", near: true, map: "12.6/42.361/-71.057", list: [
      N("BHBM3", "Boston Harbor tide gauge", 49, 0.5),
      N("E2727", "Boston home station", 9, 1.3),
      N("0518W", "Northeastern University", 30, 2.4),
      N("KBOS", "Logan Airport", 20, 2.4),
    ] },
    "brookline-ma": { name: "Brookline, MA", sec: "ne", st: "MA", near: true, map: "11.2/42.331/-71.121", list: [
      N("0518W", "Northeastern University", 30, 1.7),
      N("0258W", "Boston College", 223, 2.5),
      N("E2727", "Boston home station", 9, 2.9),
      N("D7355", "Watertown home station", 26, 3.3),
      N("F9998", "Cambridge home station", 16, 4.6),
    ] },
    "avon-ct": { name: "Avon, CT", sec: "ne", st: "CT", near: true, map: "11.2/41.8096/-72.8307", list: [
      N("CT013", "Avon Mountain, Rt 44", 581, 1.5),
      N("C7491", "Simsbury", 410, 2.0),
      N("AR343", "West Simsbury", 284, 2.3),
      N("C0506", "Canton", 368, 4.3),
      N("AU464", "Unionville", 292, 4.9),
    ] },
    "portsmouth-nh": { name: "Portsmouth, NH", sec: "ne", st: "NH", near: true, map: "12/43.0718/-70.7626", list: [
      N("E1744", "Portsmouth home station", 0, 0.6),
      N("SEIM1", "Seavey Island tide gauge", 9, 1.2),
      N("C0333", "Kittery Point", 72, 2.6),
      N("KPSM", "Pease airport", 102, 2.8),
    ] },
    "newport-ri": { name: "Newport, RI", sec: "ne", st: "RI", near: true, map: "11.2/41.4901/-71.3128", list: [
      N("NWPR1", "Newport tide gauge", 0, 1.3),
      N("C6451", "Middletown", 77, 2.8),
      N("E8410", "Jamestown", 61, 5.0),
    ] },
    "stratton-mountain": { name: "Stratton Mountain", sec: "ne", st: "VT", near: true, note: "No station on the upper mountain reports to NWS, so these are all well below the summit.", map: "10.8/43.09585/-72.92142", list: [
      N("E1683", "Stratton Mountain village", 2271, 3.4),
      N("LBKV1", "Lye Brook", 2435, 6.5),
      N("VTWIN", "Winhall, Rt 11/30", 1928, 7.8),
    ] },
    killington: { name: "Killington", sec: "ne", st: "VT", near: true, note: "No station on the upper mountain reports to NWS, so these are both well below the peak.", map: "10.8/43.6045/-72.8201", list: [
      N("VTMNM", "Mendon Mountain, Rt 4", 2139, 4.1),
      N("AT451", "Shrewsbury", 1658, 7.2),
    ] },
    stowe: { name: "Stowe", sec: "ne", st: "VT", near: true, map: "10.8/44.5437/-72.8143", list: [
      N("UVM06", "Mt. Mansfield East", 2877, 1.9),
      N("UVM04", "Mt. Mansfield West", 2678, 1.4),
      N("MMSV1", "Mt. Mansfield, lower", 2236, 1.2),
      N("AU845", "Stowe village", 813, 7.6),
    ] },
    gunstock: { name: "Gunstock", sec: "ne", st: "NH", near: true, note: "The summit station usually doesn't reach the NWS feed; its name links to its charts on Synoptic.", map: "12/43.52563/-71.3784", list: [
      N("GUNSM", "Gunstock summit", 2228, 0.1),
      N("D3310", "Gilford", 1327, 2.5),
      N("KLCI", "Laconia airport", 545, 3.4),
    ] },
    bromley: { name: "Bromley", sec: "ne", st: "VT", near: true, note: "No station on the mountain reports to NWS, so these are both well below the summit.", map: "10.8/43.2278/-72.9386", list: [
      N("VTWIN", "Winhall, Rt 11/30", 1928, 1.9),
      N("E1683", "Stratton Mountain village", 2271, 7.8),
    ] },
    "jay-peak": { name: "Jay Peak", sec: "ne", st: "VT", near: true, note: "These are road stations in the valleys, well below the summit.", map: "12/44.9242/-72.5256", list: [
      N("VTWSF", "Westfield, Rt 242", 2202, 1.3),
      N("VTJAY", "Jay, Rt 105", 2092, 4.4),
    ] },
    loon: { name: "Loon", sec: "ne", st: "NH", near: true, note: "No station on the mountain reports to NWS, so these are all in the valleys around it.", map: "10.8/44.036/-71.6214", list: [
      N("NHLRV", "Lost River, Rt 112", 1827, 8.1),
      N("NHFN1", "Franconia Notch", 1775, 8.0),
      N("001NH", "Lincoln, I-93 exit 33", 896, 3.8),
      N("LICN3", "Lincoln", 875, 2.6),
      N("NHWOD", "Woodstock, I-93", 673, 5.3),
    ] },
    wachusett: { name: "Wachusett", sec: "ne", st: "MA", near: true, note: "These are home stations in the towns below the mountain.", map: "11.2/42.4887/-71.8868", list: [
      N("F0917", "Westminster", 882, 4.7),
      N("F8920", "Princeton", 686, 3.3),
    ] },
    "ski-sundown": { name: "Ski Sundown", sec: "ne", st: "CT", near: true, note: "These are home stations in nearby towns.", map: "12/41.887/-72.935", list: [
      N("C3094", "New Hartford", 1063, 4.2),
      N("C0506", "Canton", 368, 4.2),
    ] },
    "nh-seacoast": { name: "NH Seacoast", sec: "ne", st: "NH", near: true, map: "11.2/42.954/-70.784", list: [
      N("E5711", "Greenland", 103, 3.3),
      N("AV862", "Hampton", 53, 2.3),
      N("013NH", "Hampton, Rt 101", 33, 3.0),
      N("G6028", "Seabrook", 0, 5.0),
    ] },
    "portland-me": { name: "Portland, ME", sec: "ne", st: "ME", near: true, map: "12/43.659/-70.257", list: [
      N("G2090", "Portland home station", 102, 3.4),
      N("F8408", "South Portland", 91, 2.2),
      N("KPWM", "Portland Jetport", 72, 2.6),
      N("CASM1", "Portland Harbor", 0, 0.5),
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
  const mapURL = ({ map, st }, path = "") =>
    `https://viewer.synopticdata.com/map/data/now/station-plot${path}?spv=air_temp%2Crelative_humidity%2Cdew_point_temperature%2Cwind_gust%2Csea_level_pressure&display=current#map=${map}&country=US&state=${st}`;
  const nameLink = (r, place) => `<a href="${escapeHTML(mapURL(place, `/${r.id}/plots/temperature`))}" target="_blank" rel="noopener">${escapeHTML(r.name)}</a>`;

  const windText = (r) =>
    r.wind == null ? "–" : r.wind === 0 ? "Calm" : `${r.dir == null ? "" : compass(r.dir) + " "}${r.wind}`;

  function html(rows, place) {
    const live = rows.filter((r) => r.time != null).sort((a, b) => b.ft - a.ft);
    const quiet = rows.filter((r) => r.time == null);
    if (!live.length)
      return '<p class="muted stn-note">No station has reported in the last 3 hours. NWS feeds are sometimes delayed.</p>';
    const body = live
      .map(
        (r) =>
          `<tr><th scope="row">${nameLink(r, place)}<small><span>${r.ft.toLocaleString("en-US")} ft${r.mi == null ? "" : ` · ${r.mi} mi`}</span> <span>${ago(r.time)}</span></small></th><td class="stn-temp">${r.temp == null ? "–" : r.temp + "°"}</td><td>${windText(r)}</td><td>${r.gust == null ? "–" : r.gust}</td></tr>`,
      )
      .join("");
    return `<p class="stn-head">${escapeHTML(headline(live))}</p>
      <table class="stn-table"><thead><tr><th scope="col">Station</th><th scope="col">Temp °F</th><th scope="col">Wind mph</th><th scope="col">Top gust, 1 hr</th></tr></thead><tbody>${body}</tbody></table>
      <p class="muted stn-note">Tap a station for its past-day charts on Synoptic. ${place.near ? `Nearest stations in the NWS feed, with miles from the ${escapeHTML(place.name)} forecast point; many are road sensors and home weather stations. ${place.note ? escapeHTML(place.note) + " " : ""}` : ""}Table: stations via NWS; the feed can run up to 2 hours behind. A dash means NWS sent no value; it does not mean calm.${quiet.length ? ` Not reporting: ${quiet.map((r) => nameLink(r, place)).join(", ")}.` : ""}</p>`;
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
      if (shown()) el.innerHTML = html(rows, PLACES[key]);
    } catch {
      if (shown()) el.innerHTML = '<p class="muted stn-note">Station readings are temporarily unavailable. Trying again in a minute.</p>';
    }
  }
  return { has, name: (key) => PLACES[key].name, section: (key) => PLACES[key].sec, keys: () => Object.keys(PLACES), mapLink: (key) => mapURL(PLACES[key]), load, read, headline, html };
})();
