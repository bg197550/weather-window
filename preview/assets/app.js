const CPC = "https://www.cpc.ncep.noaa.gov/products/predictions/";
/* Refreshed every 6 hours by .github/workflows/update-long-range.yml on the data branch. */
const LONG_RANGE_URL = "https://raw.githubusercontent.com/bg197550/weather-window/data/long-range.json";
const outlooks = [
  ["6–10 days", "610day/", "610temp.new.gif", "610prcp.new.gif", "Updated daily"],
  ["8–14 days", "814day/", "814temp.new.gif", "814prcp.new.gif", "Updated daily"],
  ["Weeks 3–4", "WK34/", "gifs/WK34temp.gif", "gifs/WK34prcp.gif", "Updated Fridays"],
];

let tab = "long",
  field = "temp",
  selection = { utah: 0, ne: 0 },
  view = { utah: "forecast", ne: "forecast" },
  afdCache = new Map(),
  modelCache = new Map(),
  modelElevation = { utah: 1, ne: 0 },
  longRegion = "utah",
  longData = null,
  modelMetric = { utah: "high", ne: "high" },
  modelDay = { utah: 0, ne: 0 },
  profileResort = 0,
  profileMetric = "temp",
  profileDay = 0,
  radarRegion = "utah",
  radarStation = { utah: "KMTX", ne: "KBOX" },
  radarMode = "loop",
  radarRefresh = Date.now();
const content = document.querySelector("#content");
document.querySelector("#today").textContent = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Denver",
}).format(new Date());
/* Region shown by the current view; kept in sync with the shared nav (assets/nav.js). */
function viewRegion() {
  if (tab === "utah" || tab === "ne") return tab;
  if (tab === "radar") return RADAR_PRESETS.utah.some((x) => x.id === radarPreset) ? "utah" : "ne";
  if (tab === "precip") return precipRegion;
  return longRegion;
}
function render() {
  WW.setRegion(viewRegion());
  if (tab === "utah" || tab === "ne") {
    const mode = view[tab],
      p = mode === "mountain" ? utahResorts()[profileResort] : (tab === "utah" ? utah : ne)[selection[tab]];
    WW.setActive(mode === "afd" ? "discussion" : mode === "insights" || mode === "models" ? "insights" : "forecast");
    if (p) WW.setPlace({ section: tab, slug: slug(p.name), name: p.name, cam: CAMS[p.name] || "", ...(isMountain(p) ? { mtn: true } : {}) });
  } else WW.setActive(tab);
  rememberPlace();
  if (tab !== "radar") destroyRadar();
  if (tab !== "precip" && precipMap) {
    try {
      precipMap.remove();
    } catch {}
    precipMap = null;
    precipOverlay = null;
  }
  if (tab === "long") longView();
  else if (tab === "radar") radarView();
  else if (tab === "precip") precipView();
  else forecastView();
  syncHash();
  updateAlertBadges();
}
/* Time zone of the place shown for a region, when it is a saved search (used by regionZone in common.js). */
function currentPlaceZone(section) {
  if (section !== "utah" && section !== "ne") return null;
  const place = (section === "utah" ? utah : ne)[selection[section]];
  return place?.searched && view[section] !== "mountain" ? place.zone : null;
}
/* The last place viewed in each region, so Forecast links from other pages land there. */
function rememberPlace() {
  if (tab !== "utah" && tab !== "ne") return;
  try {
    localStorage.setItem("ww:place:" + tab, String(selection[tab]));
  } catch {}
}
function recallPlace(region) {
  try {
    const i = +localStorage.getItem("ww:place:" + region);
    const list = region === "utah" ? utah : ne;
    return Number.isInteger(i) && i >= 0 && i < list.length ? i : 0;
  } catch {
    return 0;
  }
}
addEventListener("ww-region", (e) => {
  const r = e.detail;
  if (tab === "utah" || tab === "ne") tab = r;
  else if (tab === "radar") {
    radarPreset = RADAR_PRESETS[r][0].id;
    radarStation[r] = r === "utah" ? "KMTX" : "KBOX";
  } else if (tab === "precip") precipRegion = r;
  else longRegion = r;
  render();
});
function longView() {
  content.innerHTML = `<div class="toolbar"><div><h2>Long range outlook</h2><p class="sub">NOAA Climate Prediction Center · probabilities relative to normal</p></div><div class="seg" aria-label="Outlook variable"><button data-field="temp" class="${field === "temp" ? "active" : ""}">Temperature</button><button data-field="prcp" class="${field === "prcp" ? "active" : ""}">Precipitation</button></div></div><div class="outlooks">${outlooks.map(([title, dir, temp, prcp, update]) => `<article class="card outlook"><div class="outlook-head"><h3>${title}</h3><span class="muted">${update}</span></div><a href="${CPC + dir}" target="_blank" rel="noopener"><img class="map" alt="NOAA ${title} ${field === "temp" ? "temperature" : "precipitation"} probability outlook" src="${CPC + dir + (field === "temp" ? temp : prcp)}" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><span class="state" hidden>Map unavailable. Open NOAA outlook ↗</span></a><div class="outlook-foot"><span class="muted">${field === "temp" ? "Temperature" : "Precipitation"} probability</span><a href="${CPC + dir}" target="_blank" rel="noopener">NOAA outlook ↗</a></div></article>`).join("")}</div><p class="note">Outlook colors show which category is favored, not a specific temperature or snowfall amount. “Equal chances” means no category is clearly favored. The weeks 3–4 precipitation outlook is experimental.</p>`;
  const wso = "https://www.wpc.ncep.noaa.gov/wwd/wso/";
  const med = "https://www.wpc.ncep.noaa.gov/wwd/pwpf_d47/";
  const week = "https://www.cpc.ncep.noaa.gov/products/predictions/threats/";
  const stamp = Math.floor(Date.now()/3600000);
  const snowCard = (title, src, link, label) => `<article class="card outlook"><div class="outlook-head"><h3>${title}</h3></div><a href="${src}" target="_blank" rel="noopener"><img class="map" loading="lazy" src="${src}?t=${stamp}" alt="${title}: ${label}" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><span class="state" hidden>Map unavailable. Use source below.</span></a><div class="outlook-foot"><span class="muted">${label}</span><a href="${link}" target="_blank" rel="noopener">NOAA source ↗</a></div></article>`;
  // WPC's finished maps (state lines, legend and valid date drawn in). The ArcGIS service has bare shapes only, and its days can lag.
  const daily = [1,2,3,4].map(d => snowCard("Day "+d, wso+"images/WSO_snow_day_"+d+".png", wso, "Probability of winter storm warning snowfall")).join("");
  const extended = [4,5,6,7].map(d => snowCard("Day "+d, med+"gif/prbww_sn25_DAY"+d+"_conus.gif", med+"pwpf_medr.php", "Probability of 0.25 in. liquid-equivalent snow/sleet")).join("");
  content.insertAdjacentHTML("beforeend", `<section class="long-brief"><div class="toolbar"><div><h2>Snowfall outlook</h2><p class="sub">NOAA / WPC winter storm probabilities · national coverage</p></div></div><h3>Days 1–4 · Winter storm outlook</h3><div class="outlooks storm-maps">${daily}</div><p class="note">Probability of exceeding local winter storm warning snowfall criteria; not forecast inches. Each map covers the 24 hours ending at the time in its title (12Z is 5 AM MST / 7 AM EST). <a href="${wso}" target="_blank" rel="noopener">Official maps and legend ↗</a></p><h3>Days 4–7 · Extended winter weather</h3><div class="outlooks storm-maps">${extended}</div><h3>Days 8–14 · Heavy snow risk</h3><div class="outlooks">${snowCard("Week 2",week+"snow_probhazards_d8_14_contours.png",week,"Experimental heavy snow risk")}</div><p class="note">Beyond week 2, use the temperature and precipitation outlooks above; these are not snowfall forecasts.</p></section>`);
  content.querySelectorAll("[data-field]").forEach(
    (b) =>
      (b.onclick = () => {
        field = b.dataset.field;
        longView();
      }),
  );
}
const SURF_BASE = "https://bg197550.github.io/surf-window/";
const SURF_LINK = {
  Boston: ["overview", "New England surf"],
  "NH Seacoast": ["hampton", "North Hampton surf cam"],
  "Portsmouth, NH": ["hampton", "Nearby North Hampton surf cam"],
  "Newport, RI": ["firstbeach", "First Beach surf cam"],
  "Portland, ME": ["kennebunk", "Kennebunk surf cam"],
};
function surfLink(name) {
  const x = SURF_LINK[name];
  return x ? `<a class="xlink" href="${SURF_BASE}#${x[0]}">≋ ${escapeHTML(x[1])} ›</a>` : "";
}
const FORECAST_VIEWS = [
  ["forecast", "Forecast"],
  ["snow", "Snow"],
  ["insights", "Insights"],
  ["afd", "Forecast discussion"],
  ["models", "Model comparison"],
  ["mountain", "Mountain profile", "utah"],
];
const VIEW_NOTES = {
  forecast: "Current observation and every NWS forecast period; select a period for its hours",
  snow: "Snow by day and night, every model run, and the snow level",
  insights: "The written forecast, the week ahead and nearby totals",
  afd: "The full discussion from the responsible NWS office",
  models: "GFS, ECMWF and GEM scenarios for the next 10 days",
  mountain: "Mid mountain and peak conditions side by side",
};
/* Links to the same place elsewhere on the site: webcams, snow report, avalanche forecast, surf. */
function placeLinks(place, section) {
  const lbl = (long, short) => `<span class="lg">${long}</span><span class="sm">${short}</span>`;
  if (place.searched) return "";
  const links = [];
  if (section === "utah" && place.p.length > 1) {
    links.push(
      `<a class="xlink" href="${uacURL(place.name)}" target="_blank" rel="noopener">${lbl("Avalanche forecast", "Avalanche")} ↗</a>`,
    );
  }
  if (section === "ne") links.push(surfLink(place.name));
  return links.filter(Boolean).join("");
}
function placeOptions(section, selected, mode) {
  const group = (sec, label, list, offset) =>
    `<optgroup label="${label}">${list
      .map(
        (p, i) =>
          `<option value="${sec}:${i + offset}" ${sec === section && i + offset === selected ? "selected" : ""}>${escapeHTML(p.name)}</option>`,
      )
      .join("")}</optgroup>`;
  if (mode === "mountain") return group("utah", "Utah resorts", utahResorts(), 2);
  const builtIn = (sec, label, list) =>
    `<optgroup label="${label}">${list
      .map((p, i) =>
        p.searched
          ? ""
          : `<option value="${sec}:${i}" ${sec === section && i === selected ? "selected" : ""}>${escapeHTML(p.name)}</option>`,
      )
      .join("")}</optgroup>`;
  const mine = [
    ...utah.map((p, i) => [p, "utah", i]),
    ...ne.map((p, i) => [p, "ne", i]),
  ].filter(([p]) => p.searched);
  return `<option value="search">🔍 Search ZIP or town…</option>${builtIn("utah", "Utah", utah)}${builtIn("ne", "New England", ne)}${
    mine.length
      ? `<optgroup label="Your searches">${mine
          .map(
            ([p, sec, i]) =>
              `<option value="${sec}:${i}" ${sec === section && i === selected ? "selected" : ""}>${escapeHTML(p.name)}</option>`,
          )
          .join("")}</optgroup>`
      : ""
  }`;
}
/* One-tap place chips for the current region (all widths; scrolls sideways on phones). */
function placeChips(section, mode, selected) {
  if (mode !== "insights" && mode !== "afd") return "";
  const list = section === "utah" ? utah : ne;
  return `<nav class="place-chips" aria-label="${section === "utah" ? "Utah" : "New England"} places">${list
    .map((p, i) =>
      p.searched
        ? ""
        : `<button type="button" data-place-chip="${i}" aria-current="${i === selected}">${escapeHTML(p.name)}</button>`,
    )
    .join("")}</nav>`;
}
function forecastView() {
  const section = tab,
    mode = view[section],
    places = section === "utah" ? (mode === "mountain" ? utahResorts() : utah) : ne,
    selected = mode === "mountain" ? profileResort : selection[section],
    place = places[selected],
    absIndex = mode === "mountain" ? selected + 2 : selected,
    views = FORECAST_VIEWS.filter((v) => (!v[2] || v[2] === section) && (v[0] !== "mountain" || mode === "mountain" || place.p.length > 1));
  if (mode === "snow" && isMountain(place)) {
    location.href = `snow/#mountain/${section}/${slug(place.name)}`;
    return;
  }
  const body =
    mode === "snow"
      ? '<div id="place-snow"><div class="state">Loading the snow forecast…</div></div>'
      : mode === "afd"
        ? '<article class="card afd-card" id="area-discussion"><div class="state">Loading full NWS Area Forecast Discussion…</div></article>'
        : mode === "models"
          ? '<article class="card afd-card" id="model-comparison"><div class="state">Loading model guidance…</div></article>'
          : mode === "mountain"
            ? '<article class="card afd-card" id="mountain-profile"><div class="state">Loading mountain forecast grids…</div></article>'
            : mode === "forecast"
              ? '<div class="elevations discussion-mode" id="discussion"><div class="state">Loading NWS forecast…</div></div>'
              : '<div class="ov" id="ov"><div class="state">Loading NWS forecast…</div></div>';
  const kind = place.searched ? "Your search" : place.p.length > 1 ? "Resort" : (place.p[0][2] || "").split(" · ")[0];
  const more = [
    ...(section === "utah" && place.p.length > 1 && mode !== "mountain" ? [["mountain", "Mountain profile"]] : []),
  ];
  const back = ["models", "mountain", "snow"].includes(mode)
    ? `<button type="button" class="back-link" data-view="${mode === "models" ? "insights" : "forecast"}">‹ ${mode === "models" ? "Insights" : "Forecast"}</button>`
    : "";
  content.innerHTML = `${back}<div class="fc-head"><div class="fc-title"><button type="button" class="place-switch" id="place-switch" aria-expanded="false" aria-controls="place-search" title="Change place"><span class="fc-name">${escapeHTML(place.name)}</span><span class="ps-caret" aria-hidden="true">▾</span></button>${mode !== "forecast" ? `<p class="fc-sub"><span class="fc-kind">${escapeHTML(section === "utah" ? "Utah" : "New England")}${kind ? " · " + escapeHTML(kind) : ""}</span><span class="fc-note"> — ${escapeHTML(VIEW_NOTES[mode] || "")}</span></p>` : ""}</div><div class="fc-actions"><button type="button" class="icon-btn nearby" id="locate" title="Closest forecast to me" aria-label="Show the closest forecast to my location">⌖</button><button type="button" class="icon-btn" id="refresh" title="Refresh" aria-label="Refresh forecasts">↻</button></div></div><div class="place-search" id="place-search" hidden></div>${placeChips(section, mode, selected)}<div class="place-links">${placeLinks(place, section)}</div>${body}${
    mode === "insights" && more.length
      ? `<nav class="more-views" aria-label="More for ${escapeHTML(place.name)}"><h3>More for ${escapeHTML(place.name)}</h3>${more
          .map(([k, n, href]) =>
            href
              ? `<a class="more-link" href="${href}"><span><b>${n}</b><small>${escapeHTML(VIEW_NOTES[k])}</small></span><i aria-hidden="true">›</i></a>`
              : `<button type="button" data-view="${k}"><span><b>${n}</b><small>${escapeHTML(VIEW_NOTES[k])}</small></span><i aria-hidden="true">›</i></button>`,
          )
          .join("")}</nav>`
      : ""
  }${(mode === "forecast" && place.p.length > 1) ? `<p class="source">NWS forecasts use a grid of roughly 2.5 km. When two points fall in the same grid square they share one forecast and are shown once. Point elevations are approximate; each card shows the NWS grid elevation.</p>` : ""}`;
  const show = (sec, i) => {
    const target = (sec === "utah" ? utah : ne)[i];
    if (mode === "mountain" && sec === "utah" && target?.p.length > 1 && !target.searched)
      profileResort = utahResorts().indexOf(target);
    else {
      selection[sec] = i;
      view[sec] = mode === "afd" ? "afd" : ["insights", "models"].includes(mode) ? "insights" : mode === "snow" ? "snow" : "forecast";
    }
    tab = sec;
    render();
    rememberPlace();
    scrollTo(0, 0);
  };
  const openPicker = () => {
    const host = content.querySelector("#place-search"),
      btn = content.querySelector("#place-switch");
    openPlaceSearch(host, show, () => {
      for (const sec of ["utah", "ne"]) if (selection[sec] >= (sec === "utah" ? utah : ne).length) selection[sec] = 0;
      render();
      openPicker();
    }, { section, index: absIndex });
    btn.setAttribute("aria-expanded", String(!host.hidden));
  };
  content.querySelector("#place-switch").onclick = openPicker;
  content.querySelectorAll("[data-place-chip]").forEach((b) => (b.onclick = () => show(section, +b.dataset.placeChip)));
  content.querySelector('.place-chips [aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  content.querySelectorAll("[data-view]").forEach(
    (b) =>
      (b.onclick = () => {
        const v = b.dataset.view;
        if (v === "mountain" && mode !== "mountain") profileResort = Math.max(0, utahResorts().indexOf(place));
        if (mode === "mountain" && v !== "mountain") selection.utah = utah.indexOf(utahResorts()[profileResort]);
        view[section] = v;
        render();
        scrollTo(0, 0);
      }),
  );
  content.querySelector("#locate").onclick = () => showClosestForecast(false);
  if (!navigator.geolocation) content.querySelector("#locate").hidden = true;
  content.querySelector("#refresh").onclick = () => {
    clearCaches();
    lastLoad = Date.now();
    stampHeader();
    refreshAllAlerts();
    forecastView();
  };
  syncHash();
  updateAlertBadges();
  loadAlertBanner(place);
  if (mode === "snow") {
    const host = content.querySelector("#place-snow");
    host.addEventListener("click", (e) => {
      const b = e.target.closest("[data-view]");
      if (!b) return;
      profileResort = Math.max(0, utahResorts().indexOf(place));
      view[section] = b.dataset.view;
      render();
      scrollTo(0, 0);
    });
    loadPlaceSnow(place, section);
  } else if (mode === "afd") loadAFD(place.p[0]);
  else if (mode === "models") loadModels(place, section);
  else if (mode === "mountain") loadMountain(place);
  else if (mode === "forecast") loadDiscussion(place, section);
  else loadOverview(place, section);
}

/* A place’s distinct NWS grid points. Insights keeps peak first; Forecast starts at the place’s primary point. */
async function uniquePoints(place, primaryFirst = false) {
  const order = place.p.map((p, i) => ({ p, i }));
  if (!primaryFirst) order.reverse();
  const metas = await Promise.all(order.map((x) => pointMeta(x.p).catch(() => null)));
  const out = [];
  order.forEach((x, k) => {
    const m = metas[k],
      key = m ? `${m.gridId}/${m.gridX},${m.gridY}` : "p" + k,
      role = x.p[2].split(" · ")[0];
    const dup = out.find((o) => o.key === key);
    if (dup) {
      dup.merged.push(x);
      dup.label = `${dup.role} & ${role.toLowerCase()}`;
      return;
    }
    out.push({ ...x, key, role, label: role, merged: [x] });
  });
  return out;
}
/* The Forecast page's points: the place's distinct NWS squares, with the peak forecast taken from the NWS square the
   Snow section uses for the summit (the highest square near it), so the peak text and the summit snow totals agree.
   The peak keeps its own spot for current conditions (obsP). Falls back to uniquePoints() if that square is unknown. */
async function forecastPoints(place, section) {
  const pts = await uniquePoints(place, true);
  if (place.p.length < 2 || place.searched || typeof SnowCore === "undefined") return pts;
  try {
    const sum = await Promise.race([SnowCore.summary(), new Promise((_, no) => setTimeout(() => no(Error("slow")), 5000))]);
    const cell = sum?.cells?.[slug(place.name)];
    if (!/^[A-Z]{3}\/\d+,\d+$/.test(cell || "")) return pts;
    const i = place.p.length - 1,
      peak = place.p[i];
    const f = await getJSON(`https://api.weather.gov/gridpoints/${cell}/forecast`);
    const ring = (f.geometry?.coordinates?.[0] || []).slice(0, 4);
    if (ring.length < 4) return pts;
    const sp = [+(ring.reduce((a, c) => a + c[1], 0) / 4).toFixed(4), +(ring.reduce((a, c) => a + c[0], 0) / 4).toFixed(4), peak[2]];
    const m = await pointMeta(sp);
    if (`${m.gridId}/${m.gridX},${m.gridY}` !== cell) return pts;
    const out = pts
      .map((pt) => {
        const merged = pt.merged.filter((x) => x.p !== peak);
        if (merged.length === pt.merged.length) return pt;
        if (!merged.length) return null;
        const role = merged[0].p[2].split(" · ")[0];
        return { ...pt, p: merged[0].p, i: merged[0].i, role, label: role, merged };
      })
      .filter(Boolean);
    const same = out.find((o) => o.key === cell);
    if (same) {
      same.merged.push({ p: peak, i });
      same.label = `${same.role} & peak`;
    } else out.push({ p: sp, i, key: cell, role: "Peak", label: "Peak", merged: [{ p: peak, i }], summit: true, obsP: peak });
    return out;
  } catch {
    return pts;
  }
}
function pointElevFt(p) {
  const m = p[2].match(/~([\d,]+)\s*ft/);
  return m ? +m[1].replace(/,/g, "") : null;
}
function pointDetail(pt, gridFt) {
  const where = (p) => (p[2].includes(" · ") ? p[2].split(" · ")[1] : "");
  const note = (ft) => {
    const diff = ft != null && gridFt != null ? ft - gridFt : 0;
    return Math.abs(diff) >= 500
      ? `<div class="grid-note">The NWS grid here averages about ${(Math.round(Math.abs(diff) / 100) * 100).toLocaleString()} ft ${diff > 0 ? "below" : "above"} ${pt.merged.length > 1 ? "the peak" : "this point"}, so ${diff > 0 ? "expect it colder and windier up top than shown" : "conditions at the point may be milder than shown"}.</div>`
      : "";
  };
  if (pt.merged.length > 1) {
    const parts = pt.merged.map((x, k) => {
      const role = x.p[2].split(" · ")[0];
      return `${k ? role.toLowerCase() : role} (${escapeHTML(where(x.p))})`;
    });
    return `<div class="muted">${parts.join(" and ")} fall in one NWS grid square${gridFt != null ? ` averaging ${gridFt.toLocaleString()} ft` : ""}, so they share one forecast.</div>${note(Math.max(...pt.merged.map((x) => pointElevFt(x.p) ?? -1)))}`;
  }
  return `<div class="muted">Selected point${where(pt.p) ? " · " + escapeHTML(where(pt.p)) : ""}${gridFt != null ? ` · NWS grid ${gridFt.toLocaleString()} ft` : ""}${pt.summit ? "<br>The highest NWS grid square near the summit, the same one the Snow forecast uses." : ""}</div>${note(pointElevFt(pt.p))}`;
}
async function pointForecast(p) {
  const key = p.slice(0, 2).join(",");
  let data = cache.get(key);
  if (!data?.forecast) {
    const point = await pointMeta(p);
    const fc = await websiteText(p, (await getJSON(point.forecast)).properties);
    data = { ...(cache.get(key) || {}), point, forecast: fc, url: point.forecast };
    cache.set(key, data);
  }
  return data;
}
function gridFeet(data) {
  return data.forecast.elevation?.value != null ? Math.round(data.forecast.elevation.value * 3.28084) : null;
}
function nwsLink(p) {
  return `https://forecast.weather.gov/MapClick.php?lat=${p[0]}&lon=${p[1]}`;
}
function issuedLine(data, p, section) {
  return `<div class="source">NWS forecast issued ${regionTime(data.forecast.updateTime, section, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: undefined })} · <a href="${nwsLink(p)}" target="_blank" rel="noopener">Full NWS forecast ↗</a></div>`;
}
function pointError(label, p) {
  return `<h3>${escapeHTML(label)}</h3><div class="error">NWS forecast is temporarily unavailable.</div><a href="${nwsLink(p)}" target="_blank" rel="noopener">Open forecast at weather.gov ↗</a>`;
}

let daysPick = 0;
/* NWS periods alternate day and night; group them into one tile per day with its high and low. */
function forecastDays(periods) {
  const out = [];
  for (const q of periods) {
    const last = out[out.length - 1];
    if (!q.isDaytime && last && last.day && !last.night) last.night = q;
    else out.push(q.isDaytime ? { day: q, night: null } : { day: null, night: q });
  }
  return out.slice(0, 7);
}
/* "Today" / "Tonight" for the first tile, then the weekday (NWS sometimes names days after holidays). */
function dayName(q, first) {
  if (first) return q.isDaytime ? "Today" : "Tonight";
  return new Date(q.startTime).toLocaleDateString("en-US", { weekday: "short", timeZone: regionZone(tab) });
}
function daysStrip(periods) {
  return `<div class="days-strip">${forecastDays(periods)
    .map((d, i) => {
      const lead = d.day || d.night,
        pops = [d.day, d.night].map((q) => q?.probabilityOfPrecipitation?.value).filter(Number.isFinite),
        pop = pops.length ? Math.max(...pops) : null,
        text =
          lead.shortForecast +
          (d.day && d.night && d.night.shortForecast !== d.day.shortForecast
            ? `, then ${d.night.shortForecast.toLowerCase()} at night`
            : "");
      return `<div class="day-tile" title="${escapeHTML(text)}"><b class="day-name">${escapeHTML(dayName(lead, i === 0))}</b>${forecastIcon(lead, "small")}<span class="day-text">${escapeHTML(lead.shortForecast)}</span><span class="day-temps">${d.day ? `<strong>${d.day.temperature}°</strong>` : ""}${d.night ? `<span class="lo">${d.night.temperature}°</span>` : ""}</span><span class="day-pop">${pop == null ? "Precip unavailable" : `${pop}% precip`}</span></div>`;
    })
    .join("")}</div>`;
}
async function loadOverview(place, section) {
  const el = document.querySelector("#ov");
  let pts;
  try {
    pts = await uniquePoints(place);
  } catch {
    pts = place.p
      .map((p, i) => ({ p, i }))
      .reverse()
      .map((x, k) => ({
        ...x,
        key: "p" + k,
        role: x.p[2].split(" · ")[0],
        label: x.p[2].split(" · ")[0],
        merged: [x],
      }));
  }
  if (!el?.isConnected) return;
  const n = pts.length;
  if (daysPick >= n) daysPick = 0;
  hourlyPoint[section] = daysPick;
  el.dataset.n = n;
  el.classList.add("ov-ins");
  const draw = () => {
    el.innerHTML = `${
      n > 1
        ? `<div class="seg elev-toggle" role="group" aria-label="Elevation">${pts
            .map(
              (x, k) =>
                `<button type="button" data-elev="${k}" class="${k === daysPick ? "active" : ""}" aria-pressed="${k === daysPick}">${escapeHTML(x.label)}</button>`,
            )
            .join("")}</div>`
        : ""
    }<div class="ins" id="ins" data-key="${pts[daysPick].p.slice(0, 2).join(",")}"></div><details class="ins-ref ov-hourly"><summary>Hour by hour, next 48 hours</summary><article class="card afd-card hourly-card" id="hourly"><div class="state">Loading hourly forecast…</div></article></details><details class="ins-ref ov-models"><summary>Model comparison, day by day</summary><article class="card afd-card" id="model-comparison"><div class="state">Loading model comparison…</div></article></details>`;
    el.querySelectorAll("[data-elev]").forEach(
      (b) =>
        (b.onclick = () => {
          daysPick = +b.dataset.elev;
          hourlyPoint[section] = daysPick;
          draw();
        }),
    );
    // Insights loads after this script; on a fast first render it may not be defined yet.
    if (typeof loadInsights === "function") loadInsights(pts[daysPick], section);
    else window.addEventListener("load", () => typeof loadInsights === "function" && loadInsights(pts[daysPick], section), { once: true });
    loadHourly(place, section, pts);
    loadModels(place, section);
  };
  draw();
}
async function loadPointOverview(pt, k, section) {
  const now = document.querySelector("#now-" + k),
    days = document.querySelector("#days-" + k),
    p = pt.p;
  try {
    const data = await pointForecast(p);
    if (!now?.isConnected) return;
    const periods = data.forecast.periods || [],
      first = periods[0];
    now.innerHTML = `<h3>${escapeHTML(pt.label)}</h3>${pointDetail(pt, gridFeet(data))}<div class="forecast-hero">${forecastIcon(first, "hero")}<div><div class="forecast-period-label">${escapeHTML(first?.name || "Current period")} forecast ${first?.isDaytime ? "high" : "low"}</div><div class="current">${first?.temperature ?? "–"}°${first?.temperatureUnit ?? "F"}</div><div class="condition">${escapeHTML(first?.shortForecast || "Forecast unavailable")}</div></div></div><div class="metrics"><div class="metric"><span>Wind</span><strong>${escapeHTML(first?.windSpeed || "–")}</strong></div><div class="metric"><span>Direction</span><strong>${escapeHTML(first?.windDirection || "–")}</strong></div><div class="metric"><span>Precip.</span><strong>${first?.probabilityOfPrecipitation?.value != null ? first.probabilityOfPrecipitation.value + "%" : "–"}</strong></div></div>`;
    if (days?.isConnected)
      days.innerHTML = `<h3>${days.querySelector("h3")?.innerHTML || "7-day forecast"}</h3>${daysStrip(periods)}${issuedLine(data, p, section)}`;
    now.insertAdjacentHTML("beforeend", patternSummary(data.forecast, section));
  } catch {
    if (now?.isConnected) now.innerHTML = pointError(pt.label, p);
    if (days?.isConnected)
      days.innerHTML = `<h3>7-day forecast</h3><div class="error">Unavailable right now.</div>`;
  }
}

/* Full day/night groups, retaining every NWS period and its original hourly index. */
function detailedPeriods(periods, pointIndex, section) {
  if (!periods.length) return '<p>No forecast periods available.</p>';
  const groups = [];
  periods.forEach((q, index) => {
    const key = new Date(q.startTime).toLocaleDateString("en-CA", { timeZone: regionZone(section) });
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, lead: q, periods: [] };
      groups.push(group);
    }
    group.periods.push({ q, index });
  });
  return '<div class="forecast-day-groups">' + groups.map(g => {
    const date = regionTime(g.lead.startTime, section, { weekday: "long", month: "short", day: "numeric", timeZoneName: undefined });
    return `<section class="forecast-day-group"><div class="forecast-day-pair">${g.periods.map(({q, index}) => {
      const label = q.isDaytime ? date :
        regionTime(q.startTime, section, { weekday: "long", timeZoneName: undefined }) + " Night";
      return `<section class="discussion-period ${q.isDaytime ? "daytime" : "nighttime"}"><h4><button type="button" class="period-day-toggle discussion-heading" data-period-hourly="${index}" aria-expanded="false" aria-controls="period-hours-${pointIndex}-${index}" title="Show NOAA hourly forecast"><span class="period-title">${escapeHTML(label)}</span><span class="period-hour-label">Hourly <span aria-hidden="true">›</span></span></button></h4><p>${escapeHTML(q.detailedForecast || q.shortForecast || "No description available.")}</p><div class="period-hourly-body" id="period-hours-${pointIndex}-${index}" hidden><div class="state">Loading NOAA hourly forecast…</div></div></section>`;
    }).join("")}</div></section>`;
  }).join("") + '</div>';
}

/* A transparent summary of the current forecast, never a forecast-run comparison. */
function patternSummary(forecast, section) {
  const periods = forecast.periods || [];
  const age = Date.now() - Date.parse(forecast.updateTime);
  if (!Number.isFinite(age) || age > 24 * 3600000 || age < -3600000)
    return '<section class="pattern-summary"><h4>Forecast patterns</h4><p>Pattern summary unavailable: check the forecast issue time.</p></section>';
  const wet = periods.filter(q => Number.isFinite(q.probabilityOfPrecipitation?.value))
    .sort((a, b) => b.probabilityOfPrecipitation.value - a.probabilityOfPrecipitation.value)[0];
  const days = periods.filter(q => q.isDaytime && Number.isFinite(q.temperature));
  const notes = [];
  if (wet && wet.probabilityOfPrecipitation.value >= 30)
    notes.push(`Highest precipitation chance: ${wet.name}, ${wet.probabilityOfPrecipitation.value}%.`);
  else if (wet) notes.push('No provided period has a precipitation chance of 30% or higher.');
  if (days.length >= 2 && days[0].temperatureUnit === days[days.length - 1].temperatureUnit) {
    const delta = days[days.length - 1].temperature - days[0].temperature;
    if (Math.abs(delta) >= 5)
      notes.push(`Daytime ${delta < 0 ? "cooling" : "warming"}: ${days[0].temperature}° → ${days[days.length - 1].temperature}°${days[0].temperatureUnit} from ${days[0].name} to ${days[days.length - 1].name}.`);
  }
  const snow = periods.find(q => /snow|sleet|freezing rain/i.test(q.shortForecast || ""));
  if (snow) notes.push(`Wintry precipitation mentioned: ${snow.name}. See the full forecast for timing.`);
  return `<section class="pattern-summary"><h4>Forecast patterns</h4>${notes.length ? `<ul>${notes.map(s => `<li>${escapeHTML(s)}</li>`).join("")}</ul>` : '<p>No clear pattern signal in the available periods.</p>'}<p class="source">Derived from NWS forecast periods · not an alert or a change since the previous forecast. Issued ${escapeHTML(regionTime(forecast.updateTime, section, {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"}))}.</p></section>`;
}

/* Separate aligned scales: temperature and probability are never superimposed. */
function insightsHourlyChart(periods, zone, hours, width) {
  const rows = periods.slice(0, hours);
  if (rows.length < 2) return '<p class="muted">Hourly chart unavailable.</p>';
  const temps = rows.map(q => Number.isFinite(q.temperature) ? q.temperature : null);
  const valid = temps.filter(v => v !== null);
  if (!valid.length) return '<p class="muted">Hourly temperature unavailable. See hourly details.</p>';
  const unit = rows[0].temperatureUnit || "F";
  const w = Math.max(300, Math.round(width || 900)), left = 42, right = 28;
  const plotW = w - left - right, step = plotW / rows.length;
  const x = i => left + step * (i + .5);
  const low = Math.floor((Math.min(...valid) - 3) / 5) * 5;
  const high = Math.ceil((Math.max(...valid) + 3) / 5) * 5;
  const y = v => 28 + (high - v) / (high - low) * 120;
  const tick = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(plotW / 70))));
  const fmt = t => new Date(t).toLocaleString("en-US", {weekday:"short",hour:"numeric",timeZone:zone});
  let grid = "", labels = "", bars = "", line = "", pen = false, winds = "";
  for (let j=0; j<=4; j++) {
    const v = low + (high-low)*j/4;
    grid += `<line x1="${left}" y1="${y(v)}" x2="${w-right}" y2="${y(v)}" stroke="#294958"/><text x="${left-7}" y="${y(v)+4}" text-anchor="end" class="axis-label">${Math.round(v)}°</text>`;
  }
  rows.forEach((q,i) => {
    if (temps[i] !== null) { line += `${pen?"L":"M"}${x(i)},${y(temps[i])} `; pen=true; } else pen=false;
    const pop = q.probabilityOfPrecipitation?.value;
    const known = Number.isFinite(pop);
    const bh = known ? Math.max(1,Math.min(100,Math.max(0,pop))*.65) : 0;
    bars += known ? `<rect x="${x(i)-step*.32}" y="${285-bh}" width="${step*.64}" height="${bh}" rx="1" fill="#79d7e5"><title>${escapeHTML(fmt(q.startTime))}: ${pop}% chance</title></rect>` : `<text x="${x(i)}" y="278" text-anchor="middle" class="axis-label">?</text>`;
    if (i % tick === 0) {
      labels += `<text x="${x(i)}" y="174" text-anchor="middle" class="axis-label">${escapeHTML(fmt(q.startTime))}</text>`;
      winds += `<text x="${x(i)}" y="335" text-anchor="middle" class="axis-label">${escapeHTML((q.windDirection || "")+" "+(q.windSpeed || "–"))}</text>${q.gustMph > 0 ? `<text x="${x(i)}" y="349" text-anchor="middle" class="axis-label">G ${q.gustMph} mph</text>` : ""}`;
    }
    if (/snow|sleet|freezing/i.test(q.shortForecast || "")) bars += `<text x="${x(i)}" y="307" text-anchor="middle" class="snow-lbl">❄</text>`;
    else if (/rain|shower|drizzle|thunder/i.test(q.shortForecast || "")) bars += `<text x="${x(i)}" y="307" text-anchor="middle" class="rain-lbl">•</text>`;
  });
  const freeze = unit === "C" ? 0 : 32;
  const freezing = freeze >= low && freeze <= high ? `<line x1="${left}" y1="${y(freeze)}" x2="${w-right}" y2="${y(freeze)}" stroke="#a9c2cd" stroke-dasharray="4 4"/><text x="${w-right}" y="${y(freeze)-5}" text-anchor="end" class="axis-label">${freeze}° freezing</text>` : "";
  const popGrid = [0,50,100].map(v=>`<line x1="${left}" y1="${285-v*.65}" x2="${w-right}" y2="${285-v*.65}" stroke="#294958"/><text x="${left-7}" y="${289-v*.65}" text-anchor="end" class="axis-label">${v}%</text>`).join("");
  return `<div class="insights-chart" tabindex="0" role="region" aria-label="Hourly temperature and precipitation chart, scrolls sideways"><svg viewBox="0 0 ${w} 365" width="${w}" height="365" role="img" aria-label="Hourly temperature and precipitation probability on separate aligned scales"><text x="${left}" y="14" class="axis-label">TEMPERATURE · °${escapeHTML(unit)}</text>${grid}${freezing}<path d="${line}" fill="none" stroke="#f2c780" stroke-width="3"/>${labels}<text x="${left}" y="203" class="axis-label">PRECIPITATION CHANCE · %</text>${popGrid}${bars}<text x="0" y="335" class="axis-label">Wind</text>${winds}</svg><p class="source">Precipitation chance, not accumulation · ? = unavailable · ❄ snow/ice · • rain · times ${escapeHTML(zone)}</p></div>`;
}

/* ---------- Sky strip: next 48 NWS hours as labeled condition blocks (words + lightness, no hue coding) ---------- */
function skyKind(q) {
  const s = String(q?.shortForecast || "").toLowerCase(),
    chance = /chance/.test(s) && !(q?.probabilityOfPrecipitation?.value >= 60);
  let k;
  if (/thunder|t-storm/.test(s)) k = "Storms";
  else if (/snow|flurr|blizzard/.test(s) && /rain|sleet|freezing|mix/.test(s)) k = "Mix";
  else if (/snow|flurr|blizzard/.test(s)) k = "Snow";
  else if (/sleet|freezing|ice pellet/.test(s)) k = "Mix";
  else if (/rain|shower|drizzle/.test(s)) k = "Rain";
  else if (/fog|haze|smoke/.test(s)) k = "Fog";
  else if (/cloudy|overcast/.test(s) && !/partly/.test(s)) k = "Cloudy";
  else if (/partly/.test(s)) k = "Partly cloudy";
  else k = "Clear";
  const wet = ["Storms", "Mix", "Snow", "Rain"].includes(k);
  return { kind: k, label: wet && chance ? "Chance " + k.toLowerCase() : k, chance: wet && chance };
}
function skyRuns(periods, hours = 48) {
  const list = (periods || []).slice(0, hours), runs = [];
  list.forEach((q, i) => {
    const s = skyKind(q), last = runs[runs.length - 1];
    if (last && last.label === s.label) last.n++;
    else runs.push({ ...s, start: i, n: 1 });
  });
  return { runs, list };
}
function skyHour(value, section) {
  return regionTime(value, section, { hour: "numeric", timeZoneName: undefined }).replace(/\s?AM$/, "a").replace(/\s?PM$/, "p");
}
function skyStripHTML(periods, section) {
  const { runs, list } = skyRuns(periods);
  if (!list.length) return "";
  const total = list.length,
    endTime = (i) => (list[i] ? list[i].startTime : list[total - 1].endTime),
    range = (r) => `${skyHour(list[r.start].startTime, section)}–${skyHour(endTime(r.start + r.n), section)}`,
    blocks = runs
      .map(
        (r) =>
          /* Desktop text only where it fits (~24 px per hour at full width); phones use the list below. */
          `<span class="sky-block sky-${slug(r.kind)}${r.chance ? " sky-chance" : ""}" style="flex:${r.n} 1 0" title="${escapeHTML(r.label)}, ${range(r)}"><b>${r.n * 24 >= r.label.length * 7.5 + 16 ? escapeHTML(r.label) : ""}</b><small>${r.n * 24 >= Math.max(range(r).length * 6.5, r.label.length * 7.5) + 16 ? range(r) : ""}</small></span>`,
      )
      .join(""),
    rows = runs
      .map(
        (r) =>
          `<li><span class="sky-key sky-${slug(r.kind)}${r.chance ? " sky-chance" : ""}" aria-hidden="true"></span><span class="sky-when">${range(r)}</span><b>${escapeHTML(r.label)}</b></li>`,
      )
      .join(""),
    ticks = list
      .map((q, i) => ({ i, h: +regionTime(q.startTime, section, { hour: "numeric", hourCycle: "h23", timeZoneName: undefined }) }))
      .filter((t) => t.i > 0 && t.h % 6 === 0)
      .map(
        (t) =>
          `<span style="left:${((t.i / total) * 100).toFixed(2)}%">${t.h === 0 ? escapeHTML(regionTime(list[t.i].startTime, section, { weekday: "short", timeZoneName: undefined })) : skyHour(list[t.i].startTime, section)}</span>`,
      )
      .join(""),
    summary = runs.map((r) => `${r.label} ${range(r)}`).join("; ");
  return `<div class="sky-strip"><p class="sky-strip-title">Next ${total} hours</p><div class="sky-blocks" role="img" aria-label="${escapeHTML(summary)}">${blocks}</div><div class="sky-ticks" aria-hidden="true">${ticks}</div><ol class="sky-list" aria-hidden="true">${rows}</ol></div>`;
}
async function loadSkyStrip(p, el, section) {
  if (!el) return;
  try {
    const d = await hourly(p);
    if (el.isConnected) el.innerHTML = skyStripHTML(d.periods, section);
  } catch {
    if (el.isConnected) el.innerHTML = "";
  }
}

/* One location, one forecast. Ski areas with separate mid-mountain and peak NWS grid squares get a
   Mid mountain / Peak switch right under the heading; where both fall in one square, one forecast says so. */
const forecastPointPick = {};
async function loadDiscussion(place, section) {
  const wrap = document.querySelector("#discussion");
  if (!wrap?.isConnected || !place.p.length) return;
  const multi = place.p.length > 1;
  const links = !multi ? "" :
    (section === "utah" && !place.searched && utahResorts().includes(place)
      ? '<button type="button" class="forecast-profile-link">Mountain profile · compare elevations ›</button>' : "") +
    (isMountain(place) ? `<a class="forecast-snow-link" href="snow/#mountain/${section}/${slug(place.name)}">Snow forecast ›</a>` : "");
  const hasMore = multi && !!links;
  const stations = section === "utah" && !place.searched && typeof Stations !== "undefined" && Stations.has(slug(place.name));
  wrap.innerHTML = `<section class="card forecast-observation simple-current" aria-label="Current conditions"><div class="obs-slot" role="status">Loading current conditions…</div></section>
    ${stations ? '<section class="card stn" aria-label="Stations on the mountain"><p class="muted">Loading mountain stations…</p></section>' : ""}
    <article class="card forecast simple-forecast" id="forecast-0">
      <div class="simple-forecast-head"><h3>NWS forecast</h3>${hasMore ? '<button type="button" class="forecast-more-toggle" aria-expanded="false" aria-controls="forecast-more">More details</button>' : ""}</div>
      ${multi ? '<div class="forecast-point-switch"></div>' : ""}
      <div class="forecast-point-meta"></div>
      ${hasMore ? `<div class="forecast-more-panel" id="forecast-more" hidden>${links}</div>` : ""}
      <div class="forecast-periods-host"><div class="state">Loading NWS forecast…</div></div>
    </article>`;
  if (stations) Stations.load(slug(place.name), wrap.querySelector(".stn"));
  const primaryCard = wrap.querySelector("#forecast-0");
  const more = wrap.querySelector("#forecast-more");
  const moreToggle = wrap.querySelector(".forecast-more-toggle");
  const obsSlot = wrap.querySelector(".obs-slot");
  if (moreToggle) moreToggle.onclick = () => {
    const open = moreToggle.getAttribute("aria-expanded") !== "true";
    moreToggle.setAttribute("aria-expanded", String(open));
    moreToggle.textContent = open ? "Less details" : "More details";
    more.hidden = !open;
  };
  const profile = more?.querySelector(".forecast-profile-link");
  if (profile) profile.onclick = () => {
    profileResort = Math.max(0, utahResorts().indexOf(place));
    view[section] = "mountain";
    render();
    scrollTo(0, 0);
  };
  let pts;
  try {
    if (multi) pointForecast(place.p[0]).catch(() => {}); // start the mid-mountain forecast while the peak square is looked up
    pts = await forecastPoints(place, section);
  } catch {
    pts = place.p.map((p, i) => ({ p, i, role: p[2].split(" · ")[0], label: p[2].split(" · ")[0], merged: [{ p, i }] }));
  }
  if (!wrap.isConnected) return;
  let pick = Math.min(forecastPointPick[place.name] || 0, pts.length - 1);
  loadObs(pts[pick].obsP || pts[pick].p, obsSlot);
  let seq = 0;
  async function showPoint(pt, k, card) {
    const mine = ++seq;
    const host = card.querySelector(":scope > .forecast-periods-host");
    const meta = card.querySelector(":scope > .forecast-point-meta");
    const p = pt.p;
    try {
      const data = await pointForecast(p);
      if (!host.isConnected || mine !== seq) return;
      const periods = data.forecast.periods || [];
      if (multi && meta) meta.innerHTML = `${pts.length > 1 ? "" : `<strong>${escapeHTML(pt.label)}</strong>`}${pointDetail(pt, gridFeet(data))}`;
      host.innerHTML = detailedPeriods(periods, k, section) + issuedLine(data, p, section);
      host.querySelectorAll("[data-period-hourly]").forEach(button => {
        button.onclick = () => {
          const body = host.querySelector("#" + button.getAttribute("aria-controls"));
          const open = button.getAttribute("aria-expanded") !== "true";
          if (!body) return;
          button.setAttribute("aria-expanded", String(open));
          body.hidden = !open;
          if (open && !button.dataset.loaded) {
            button.dataset.loaded = "true";
            loadPeriodHourly(p, periods[+button.dataset.periodHourly], section, body);
          }
        };
      });
    } catch {
      if (!host.isConnected || mine !== seq) return;
      if (multi && meta) meta.textContent = pts.length > 1 ? "" : pt.label;
      host.innerHTML = '<div class="error">NWS forecast is temporarily unavailable.</div>' + `<a href="${nwsLink(p)}" target="_blank" rel="noopener">Open forecast at weather.gov ↗</a>`;
    }
  }
  const sw = multi ? primaryCard.querySelector(".forecast-point-switch") : null;
  if (sw && pts.length > 1) {
    sw.innerHTML = `<div class="seg" role="group" aria-label="Forecast elevation">${pts
      .map((pt, k) => `<button type="button" data-fpoint="${k}" class="${k === pick ? "active" : ""}" aria-pressed="${k === pick}">${escapeHTML(pt.label)}</button>`)
      .join("")}</div>`;
    sw.querySelectorAll("[data-fpoint]").forEach((b) => {
      b.onclick = () => {
        const k = +b.dataset.fpoint;
        if (k === pick) return;
        pick = forecastPointPick[place.name] = k;
        sw.querySelectorAll("[data-fpoint]").forEach((x) => {
          const on = +x.dataset.fpoint === k;
          x.classList.toggle("active", on);
          x.setAttribute("aria-pressed", String(on));
        });
        primaryCard.querySelector(":scope > .forecast-point-meta").innerHTML = "";
        primaryCard.querySelector(":scope > .forecast-periods-host").innerHTML = '<div class="state">Loading NWS forecast…</div>';
        obsSlot.innerHTML = "Loading current conditions…";
        loadObs(pts[k].obsP || pts[k].p, obsSlot);
        showPoint(pts[k], k, primaryCard);
      };
    });
  } else if (sw) sw.remove();
  await showPoint(pts[pick], pick, primaryCard);
}

/* One line on a ski area's Forecast page with the Snow section's numbers, so the two pages read as one forecast. */
async function loadSnowLine(place, section, slot) {
  if (!slot || typeof SnowCore === "undefined" || !isMountain(place)) return;
  try {
    const o = await SnowCore.forPlace(place, section);
    if (!slot.isConnected || !o.ski) return;
    const peak = pointElevFt(place.p[place.p.length - 1]);
    const t = (d) => `<b>${SnowCore.inches(o.totals[d].mid)}</b> in the next ${d} days (likely ${SnowCore.inchRange(o.totals[d].lo, o.totals[d].hi)})`;
    slot.innerHTML = `<div class="snow-line">❄ Snow at the summit: ${t(5)}, ${t(10)}. <a href="snow/#mountain/${section}/${slug(place.name)}">Snow forecast ›</a><small>For the ski area's summit, ${o.summit.toLocaleString()} ft${peak != null && Math.abs(peak - o.summit) >= 150 ? ` (the weather below is for the ${peak.toLocaleString()} ft point)` : ""}. The NWS text below gives amounts only for some periods and can be a few hours older.</small></div>`;
  } catch {}
}

async function loadAFD(p) {
  const el = document.querySelector("#area-discussion");
  try {
    const key = p.slice(0, 2).join(",");
    let point = cache.get(key)?.point || (await getJSON(`https://api.weather.gov/points/${key}`)).properties;
    const code = point.cwa || point.gridId;
    if (!/^[A-Z]{3}$/.test(code)) throw Error("Forecast office unavailable");
    let entry = afdCache.get(code);
    if (!entry || Date.now() - entry.time > 600000) {
      entry = {
        time: Date.now(),
        promise: (async () => {
          const list = await getJSON(`https://api.weather.gov/products/types/AFD/locations/${code}`);
          const latest = [...(list["@graph"] || [])].sort(
            (a, b) => Date.parse(b.issuanceTime) - Date.parse(a.issuanceTime),
          )[0];
          if (!latest?.["@id"]?.startsWith("https://api.weather.gov/products/"))
            throw Error("No discussion found");
          return getJSON(latest["@id"]);
        })(),
      };
      afdCache.set(code, entry);
      entry.promise.catch(() => afdCache.get(code) === entry && afdCache.delete(code));
    }
    const afd = await entry.promise;
    if (!el || !el.isConnected) return;
    const names = { SLC: "Salt Lake City", BOX: "Boston/Norton", GYX: "Gray/Portland", ALY: "Albany" };
    const link = `https://forecast.weather.gov/product.php?site=${code}&issuedby=${code}&product=AFD&format=CI&version=1&glossary=1&highlight=off`;
    el.innerHTML = `<h3>Area Forecast Discussion · ${escapeHTML(names[code] || code)}</h3><p class="afd-intro">Complete NWS regional discussion. Sections may describe areas beyond this location.</p><div class="muted">Issued ${regionTime(afd.issuanceTime, tab, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div><pre class="afd-text">${escapeHTML(afd.productText || "Discussion text unavailable.")}</pre><div class="source"><a href="${link}" target="_blank" rel="noopener">Open original NWS discussion ↗</a></div>`;
  } catch (err) {
    if (el && el.isConnected)
      el.innerHTML = `<h3>Area Forecast Discussion</h3><div class="error">The NWS discussion is temporarily unavailable.</div><a href="https://www.weather.gov/" target="_blank" rel="noopener">Open weather.gov ↗</a>`;
  }
}
const MODELS = [
  ["GFS", "gfs_global"],
  ["ECMWF", "ecmwf_ifs025"],
  ["GEM", "gem_global"],
];
function modelURL(p, section, id) {
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  const params = {
    latitude: p[0],
    longitude: p[1],
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum",
    temperature_unit: "fahrenheit",
    precipitation_unit: "inch",
    timezone: section === "utah" ? "America/Denver" : "America/New_York",
    forecast_days: "10",
    models: id,
  };
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  return u.toString();
}
function modelRows(data, section) {
  const dates = [...new Set(data.flatMap(x => x.data.daily.time || []))].sort();
  return dates.map(date => ({
    date,
    values: data.map(model => {
      const d = model.data.daily, i = d.time.indexOf(date);
      const value = key => i >= 0 && Number.isFinite(d[key]?.[i]) ? d[key][i] : null;
      const snow = value("snowfall_sum");
      return { name: model.name, high: value("temperature_2m_max"), low: value("temperature_2m_min"),
        rain: value("precipitation_sum"), snow: snow == null ? null : model.data.daily_units?.snowfall_sum === "cm" ? snow / 2.54 : snow };
    }),
  })).filter(row => row.values.some(v => [v.high, v.low, v.rain, v.snow].some(Number.isFinite)));
}
function modelFlags(row, section) {
  const out = [];
  const rain = row.values.filter(v => Number.isFinite(v.rain));
  if (rain.length >= 2) {
    const wet = rain.reduce((a,b) => a.rain > b.rain ? a : b), dry = rain.reduce((a,b) => a.rain < b.rain ? a : b);
    if (wet.rain - dry.rain >= .35) out.push(`${wet.name} is wettest (${wet.rain.toFixed(2)} in) versus ${dry.name} (${dry.rain.toFixed(2)} in)`);
  }
  for (const [key,label] of [["high","high"],["low","low"]]) {
    const values = row.values.map(v => v[key]).filter(Number.isFinite);
    if (values.length >= 2 && Math.max(...values)-Math.min(...values) >= 8)
      out.push(`${label} temperatures differ by ${Math.round(Math.max(...values)-Math.min(...values))}°F`);
  }
  const snow = row.values.map(v => v.snow).filter(Number.isFinite);
  if (snow.length >= 2 && Math.max(...snow)-Math.min(...snow) >= 3)
    out.push(`snowfall estimates range ${Math.min(...snow).toFixed(1)}–${Math.max(...snow).toFixed(1)} in`);
  return out;
}
function guidanceValue(value, unit, digits = 0) {
  return Number.isFinite(value) ? value.toFixed(digits) + unit : "Unavailable";
}
function guidanceRange(values, unit, digits = 0) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return "Unavailable";
  const min = Math.min(...valid), max = Math.max(...valid);
  return min === max ? guidanceValue(min, unit, digits) : min.toFixed(digits) + "–" + max.toFixed(digits) + unit;
}
function modelFreshness(entry, data) {
  return `<p class="source guidance-freshness">Retrieved ${escapeHTML(new Date(entry.time).toLocaleString("en-US", {hour:"numeric",minute:"2-digit",timeZoneName:"short"}))} · ${data.length} of ${MODELS.length} models available. Retrieval time is not the model run time; source run times are not provided.</p>`;
}
async function loadModels(place, section) {
  const el = document.querySelector("#model-comparison"),
    idx = modelElevation[section] && place.p[1] ? 1 : 0,
    p = place.p[idx],
    key = `${p[0]},${p[1]}`;
  try {
    let entry = modelCache.get(key);
    if (!entry || Date.now() - entry.time > 600000) {
      entry = {
        time: Date.now(),
        promise: Promise.allSettled(
          MODELS.map(async ([name, id]) => ({ name, id, data: await getJSON(modelURL(p, section, id)) })),
        ),
      };
      modelCache.set(key, entry);
    }
    const results = await entry.promise;
    if (!el || !el.isConnected) return;
    const data = results
      .filter((x) => x.status === "fulfilled" && x.value.data.daily?.time)
      .map((x) => x.value);
    if (data.length < 2) throw Error("Insufficient model data");
    const rows = modelRows(data, section);
    // Snow at a ski area's summit comes from the shared outlook, the same numbers as the labeled lines on the Forecast
    // range chart. Elsewhere it is the model's own raw snowfall, shown for Utah only.
    const summit = isMountain(place) && idx === place.p.length - 1;
    let o = null;
    if (summit && typeof SnowCore !== "undefined")
      o = await Promise.race([SnowCore.forPlace(place, section).catch(() => null), new Promise((r) => setTimeout(() => r(null), 12000))]);
    if (!el?.isConnected) return;
    for (const r of rows) {
      const own = o ? SnowCore.modelDay(o, r.date) : [];
      for (const v of r.values) {
        const m = own.find((q) => q.name === v.name);
        v.snow = o ? (m?.full ? m.snow : null) : section === "utah" ? v.snow : null;
      }
    }
    const hasSnow = rows.some((r) => r.values.some((v) => Number.isFinite(v.snow)));
    const snowNote = o
      ? `Snow is each model at the summit, adjusted down where NWS is lighter than the runs: the same numbers as the labeled lines on the <a href="snow/#mountain/${section}/${slug(place.name)}">Snow forecast</a> chart. The site's forecast blends NWS with ${o.members.length} model runs, so no single model will match it.`
      : hasSnow
        ? `Snow is each model's own raw estimate at this point, with no terrain or temperature adjustment, so it usually runs below the Snow forecast${isMountain(place) ? ", which is for the summit" : ""}.`
        : "";
    const flagged = rows
        .map((r) => ({ row: r, notes: modelFlags(r, section) }))
        .filter((x) => x.notes.length)
        .slice(0, 4);
    if (!rows.length) throw Error("No daily guidance");
    el.innerHTML = `<h3>Model comparison · ${escapeHTML(place.name)}</h3><p class="afd-intro">Daily model guidance at the selected coordinate. These are independent scenarios, not the official NWS forecast.</p>${place.p.length > 1 ? `<div class="model-switch" aria-label="Model point"><button data-model-point="0" class="${idx === 0 ? "active" : ""}">Mid mountain</button><button data-model-point="1" class="${idx === 1 ? "active" : ""}">Peak</button></div>` : ""}<div class="muted">${escapeHTML(p[2])} · next ${rows.length} days · ${data.map((x) => x.name).join(", ")}${data.length < 3 ? " (one model unavailable)" : ""}</div>${modelFreshness(entry, data)}<div class="guidance-intro"><b>Compare scenarios, not certainty</b><span>Choose a day to compare values. Highlighted differences are model spread, not forecast probabilities.</span></div><div id="model-visual"></div><h3 style="margin-top:24px">Differences to watch</h3><div class="model-highlights">${flagged.length ? flagged.map(({ row, notes }) => `<div class="model-highlight"><strong>${escapeHTML(dateLabel(row.date))}</strong> · ${escapeHTML(notes.join("; "))}</div>`).join("") : "<p>No large day-by-day differences cross the comparison thresholds right now.</p>"}</div><div class="model-table-wrap"><table class="model-table"><thead><tr><th>Day</th>${data.map((x) => `<th>${escapeHTML(x.name)}<small>High / low / precip.${hasSnow ? " / snow" : ""}</small></th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr class="${modelFlags(r, section).length ? "flag" : ""}"><th>${escapeHTML(dateLabel(r.date))}</th>${r.values.map((v) => `<td data-label="${escapeHTML(v.name)}"><span class="model-values"><b>${guidanceValue(v.high,"°F")} <small>high</small></b><b>${guidanceValue(v.low,"°F")} <small>low</small></b><span>${guidanceValue(v.rain," in",2)} <small>precip</small></span>${Number.isFinite(v.snow) ? `<span>${v.snow.toFixed(1)} in <small>snow</small></span>` : ""}</span></td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="source">Precipitation is liquid equivalent. ${snowNote} Terrain and model grid elevation can differ from the selected mountain elevation. Highlight thresholds: 8°F high- or low-temperature spread, 0.35 in daily precipitation spread, or 3 in snow spread. Compare timing and trend; avoid treating one model as certain. Data: <a href="https://open-meteo.com/en/docs" target="_blank" rel="noopener">Open-Meteo model API ↗</a>. Official baseline: <a href="https://forecast.weather.gov/MapClick.php?lat=${p[0]}&lon=${p[1]}" target="_blank" rel="noopener">NWS point forecast ↗</a>.</p>`;
    el.querySelectorAll("[data-model-point]").forEach(
      (b) =>
        (b.onclick = () => {
          modelElevation[section] = +b.dataset.modelPoint;
          forecastView();
        }),
    );
    renderModelChart(el, rows, section);
  } catch (err) {
    if (el && el.isConnected)
      el.innerHTML = `<h3>Model comparison</h3><div class="error">Live model guidance is temporarily unavailable. The official NWS forecast remains in Forecast.</div><a href="https://open-meteo.com/en/docs" target="_blank" rel="noopener">Open model source ↗</a>`;
  }
}
function dateLabel(date) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
function makePlot(series, labels, unit, type, selected, annotate = false) {
  const n = labels.length,
    w = 760,
    h = 268,
    left = 48,
    right = type === "bar" ? 22 : 92,
    top = 25,
    bottom = 47,
    plotW = w - left - right,
    plotH = h - top - bottom;
  if (!n || !series.some(s => s.values.some(Number.isFinite))) return '<p class="note">Chart data unavailable for this metric. Choose another metric or consult the values below.</p>';
  let values = series.flatMap((x) => x.values).filter(Number.isFinite),
    inchLine = type === "line" && unit === " in",
    lo = type === "bar" || inchLine ? 0 : Math.floor(Math.min(...values) - 2),
    hi = Math.max(...values, lo + 1);
  if (type === "bar") hi = Math.max(hi * 1.15, 0.1);
  else if (inchLine) hi = Math.max(0.1, Math.ceil(Math.max(...values, 0) * 1.15 * 10) / 10);
  else hi = Math.ceil(hi + 2);
  const x = (i) => left + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1)),
    y = (v) => top + ((hi - v) / (hi - lo)) * plotH,
    colors = series.map((s,i) => ({GFS:"#79d7e5",ECMWF:"#f2c780",GEM:"#d1b3f1"}[s.name] || ["#79d7e5","#f2c780","#d1b3f1","#a8d6b0"][i])),
    dashes = series.map((s,i) => ({GFS:"",ECMWF:"9 5",GEM:"2 5"}[s.name] ?? ["","9 5","2 5","12 4 2 4"][i])),
    shapes = series.map((s,i) => ({GFS:"circle",ECMWF:"square",GEM:"triangle"}[s.name] || ["circle","square","triangle","diamond"][i])),
    mark = (j, cx, cy, r, i) =>
      shapes[j] === "circle"
        ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${colors[j]}" stroke="#102c3b" stroke-width="2" data-chart-day="${i}"/>`
        : shapes[j] === "diamond"
          ? `<path d="M${cx},${cy - r * 1.3}L${cx + r * 1.2},${cy}L${cx},${cy + r * 1.3}L${cx - r * 1.2},${cy}Z" fill="${colors[j]}" stroke="#102c3b" stroke-width="2" data-chart-day="${i}"/>`
          : shapes[j] === "square"
            ? `<rect x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" fill="${colors[j]}" stroke="#102c3b" stroke-width="2" data-chart-day="${i}"/>`
            : `<path d="M${cx},${cy - r * 1.2}L${cx + r * 1.1},${cy + r * 0.8}L${cx - r * 1.1},${cy + r * 0.8}Z" fill="${colors[j]}" stroke="#102c3b" stroke-width="2" data-chart-day="${i}"/>`,
    pat = (j) => ["none", "hatch", "dots", "hatch"][j];
  let marks = series
    .map((item, j) =>
      type === "bar"
        ? item.values
            .map((v, i) =>
              Number.isFinite(v)
                ? `<rect x="${x(i) - 24 + j * 16}" y="${y(v)}" width="14" height="${Math.max(0, top + plotH - y(v))}" rx="3" fill="${pat(j) === "none" ? colors[j] : `url(#bar-${pat(j)}-${j})`}" stroke="${colors[j]}" stroke-width="1.5" data-chart-day="${i}"/>`
                : "",
            )
            .join("")
        : `<path d="${item.values.map((v, i) => Number.isFinite(v) ? `${i && Number.isFinite(item.values[i-1]) ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}` : "").join(" ")}" fill="none" stroke="${colors[j]}" stroke-width="3" stroke-dasharray="${dashes[j]}"/>${item.values.map((v, i) => (Number.isFinite(v) ? mark(j, x(i), y(v), selected === i ? 7 : 5, i) : "")).join("")}`,
    )
    .join("");
  let ends =
    type === "bar"
      ? []
      : series
          .map((item, j) => {
            let k = item.values.length - 1;
            while (k > 0 && !Number.isFinite(item.values[k])) k--;
            return Number.isFinite(item.values[k])
              ? { j, x: x(k) + 10, y: y(item.values[k]) + 4, name: item.name }
              : null;
          })
          .filter(Boolean)
          .sort((a, b) => a.y - b.y);
  if (annotate) {
    ends.forEach((e, i) => {
      e.y = Math.max(top + 12, Math.min(top + plotH - 10, e.y));
      if (i) e.y = Math.max(e.y, ends[i - 1].y + 17);
    });
    for (let i = ends.length - 1; i >= 0; i--)
      ends[i].y = Math.min(ends[i].y, i === ends.length - 1 ? top + plotH - 10 : ends[i + 1].y - 17);
  } else
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  const formatValue = (v) => (unit === " in" ? `${v.toFixed(2)} in` : `${Math.round(v)}${unit}`);
  const endLbls = ends
    .map(
      (e) => `<text x="${e.x}" y="${e.y}" class="end-lbl" fill="${colors[e.j]}">${escapeHTML(e.name)}</text>`,
    )
    .join("");
  const selectedLabels = annotate
    ? series
        .map((item, j) => ({ j, v: item.values[selected] }))
        .filter((e) => Number.isFinite(e.v))
        .map((e) => ({ ...e, y: y(e.v) }))
        .sort((a, b) => a.y - b.y)
    : [];
  selectedLabels.forEach((e, i) => {
    e.ly = Math.max(top + 12, Math.min(top + plotH - 10, e.y));
    if (i) e.ly = Math.max(e.ly, selectedLabels[i - 1].ly + 17);
  });
  for (let i = selectedLabels.length - 1; i >= 0; i--)
    selectedLabels[i].ly = Math.min(
      selectedLabels[i].ly,
      i === selectedLabels.length - 1 ? top + plotH - 10 : selectedLabels[i + 1].ly - 17,
    );
  const pointLbls = selectedLabels
    .map(
      (e) =>
        `<text x="${x(selected) + (selected >= n / 2 ? -12 : 12)}" y="${e.ly}" text-anchor="${selected >= n / 2 ? "end" : "start"}" class="point-value selected-value" fill="${colors[e.j]}">${formatValue(e.v)}</text>`,
    )
    .join("");
  const turning = [];
  if (annotate && n > 2)
    series.forEach((item, j) => {
      for (let i = 1; i < n - 1; i++) {
        let v = item.values[i],
          a = item.values[i - 1],
          b = item.values[i + 1];
        if (![v, a, b].every(Number.isFinite)) continue;
        let peak = v >= a && v >= b && (v > a || v > b),
          dip = v <= a && v <= b && (v < a || v < b);
        if (peak && (unit !== " in" || v >= 0.05)) turning.push({ j, i, v, kind: "peak" });
        if (dip && unit !== " in") turning.push({ j, i, v, kind: "dip" });
      }
    });
  let picks = [];
  if (annotate) {
    let peaks = turning.filter((t) => t.kind === "peak").sort((a, b) => b.v - a.v),
      dips = turning.filter((t) => t.kind === "dip").sort((a, b) => a.v - b.v);
    for (const list of unit === " in" ? [peaks, peaks] : [peaks, dips]) {
      let choice = list.find(
        (t) => Math.abs(t.i - selected) > 1 && !picks.some((p) => Math.abs(p.i - t.i) < 2),
      );
      if (choice) picks.push(choice);
    }
  }
  const keyLbls = picks
    .map(
      (t) =>
        `<text x="${x(t.i) + (t.i >= n / 2 ? -10 : 10)}" y="${Math.max(top + 12, Math.min(top + plotH - 8, y(t.v) + (t.kind === "peak" ? -11 : 18)))}" text-anchor="${t.i >= n / 2 ? "end" : "start"}" class="point-value key-value" fill="${colors[t.j]}">${escapeHTML(series[t.j].name)} ${formatValue(t.v)}</text>`,
    )
    .join("");
  const hitDots = annotate
    ? series
        .map((item, j) =>
          item.values
            .map((v, i) =>
              Number.isFinite(v)
                ? `<circle class="chart-hit" cx="${x(i)}" cy="${y(v)}" r="20" fill="transparent" stroke="transparent" tabindex="0" role="button" aria-label="${escapeHTML(labels[i])}, ${escapeHTML(item.name)} ${formatValue(v)}; select day" data-chart-day="${i}" data-model="${escapeHTML(item.name)}" data-value="${formatValue(v)}"/>`
                : "",
            )
            .join(""),
        )
        .join("")
    : "";
  const defs = `<defs>${series.map((z, j) => `<pattern id="bar-hatch-${j}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#102c3b"/><line x1="0" y1="0" x2="0" y2="5" stroke="${colors[j]}" stroke-width="3"/></pattern><pattern id="bar-dots-${j}" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#102c3b"/><circle cx="2.5" cy="2.5" r="1.6" fill="${colors[j]}"/></pattern>`).join("")}</defs>`;
  return `<div class="chart-scroll"><svg class="forecast-chart" viewBox="0 0 ${w} ${h}" role="${hitDots ? "group" : "img"}" aria-label="${escapeHTML(series.map((x) => x.name).join(", "))} ${type === "bar" ? "bar" : "line"} chart">${defs}<line x1="${left}" y1="${top + plotH}" x2="${w - right}" y2="${top + plotH}" stroke="#3d6273"/><text x="4" y="${top + 7}" class="axis-label">${hi.toFixed(type === "bar" || inchLine ? 1 : 0)}${unit}</text><text x="4" y="${top + plotH}" class="axis-label">${lo.toFixed(type === "bar" || inchLine ? 1 : 0)}${unit}</text><rect x="${x(selected) - Math.min(25, plotW / n / 3)}" y="${top}" width="${Math.min(50, ((plotW / n) * 2) / 3)}" height="${plotH}" fill="#58b6d0" opacity=".12" pointer-events="none"/>${marks}${hitDots}${endLbls}${keyLbls}${pointLbls}${labels.map((q, i) => `<text x="${x(i)}" y="${h - 16}" text-anchor="middle" class="axis-label">${escapeHTML(q)}</text>`).join("")}${annotate ? '<g class="chart-tooltip" visibility="hidden" aria-hidden="true" pointer-events="none"><rect width="146" height="28" rx="6"/><text x="9" y="19"/></g>' : ""}</svg></div><div class="chart-legend">${series.map((z, i) => `<span><svg width="30" height="14" aria-hidden="true">${type === "bar" ? `<rect x="8" y="1" width="14" height="12" rx="2" fill="${pat(i) === "none" ? colors[i] : `url(#bar-${pat(i)}-${i})`}" stroke="${colors[i]}"/>` : `<line x1="0" y1="7" x2="30" y2="7" stroke="${colors[i]}" stroke-width="3" stroke-dasharray="${dashes[i]}"/>${mark(i, 15, 7, 4.5, "")}`}</svg>${escapeHTML(z.name)}</span>`).join("")}</div>`;
}
function renderModelChart(el, rows, section) {
  const target = el.querySelector("#model-visual");
  if (!target || !rows.length) return;
  if (modelMetric[section] === "snow" && !rows.some((r) => r.values.some((v) => Number.isFinite(v.snow)))) modelMetric[section] = "high";
  const metric = modelMetric[section],
    day = Math.min(modelDay[section], rows.length - 1);
  modelDay[section] = day;
  const names = rows[0].values.map((v) => v.name),
    series = names.map((name) => ({
      name,
      values: rows.map((r) => r.values.find((v) => v.name === name)?.[metric]),
    }));
  const labels = rows.map((r) =>
    new Date(`${r.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", day: "numeric" }),
  );
  const hasSnow = rows.some((r) => r.values.some((v) => Number.isFinite(v.snow)));
  target.innerHTML = `<div class="guidance-summary"><div><span>High temperature range</span><strong>${guidanceRange(rows[day].values.map(v=>v.high),"°F")}</strong></div><div><span>Precipitation range</span><strong>${guidanceRange(rows[day].values.map(v=>v.rain)," in",2)}</strong></div><div><span>Models reporting this metric</span><strong>${rows[day].values.filter(v=>Number.isFinite(v[metric])).length} / ${names.length}</strong></div></div><div class="model-visual-layout"><div class="chart-controls"><h3>Daily model paths</h3><div class="seg"><button data-chart-metric="high" class="${metric === "high" ? "active" : ""}">High temperature</button><button data-chart-metric="low" class="${metric === "low" ? "active" : ""}">Low temperature</button><button data-chart-metric="rain" class="${metric === "rain" ? "active" : ""}">Precipitation</button>${hasSnow ? `<button data-chart-metric="snow" class="${metric === "snow" ? "active" : ""}">Snowfall</button>` : ""}</div></div><div class="model-chart-area"><p class="model-scroll-hint">Swipe chart sideways to see all forecast days. Tap a dot for values.</p>${makePlot(series, labels, metric === "rain" || metric === "snow" ? " in" : "°F", metric === "rain" || metric === "snow" ? "bar" : "line", day, true)}</div><div class="day-pills" aria-label="Select forecast day">${rows.map((r, i) => `<button data-chart-day="${i}" class="${i === day ? "active" : ""}">${escapeHTML(labels[i])}</button>`).join("")}</div><div class="chart-details"><strong>${escapeHTML(dateLabel(rows[day].date))}</strong><div>${rows[day].values.map((v) => `<span><b>${escapeHTML(v.name)}</b> ${guidanceValue(v.high,"°F")} high · ${guidanceValue(v.low,"°F")} low · ${guidanceValue(v.rain," in",2)} precipitation${Number.isFinite(v.snow) ? ` · ${v.snow.toFixed(1)} in snow` : ""}</span>`).join("")}</div></div></div>`;
  target.querySelectorAll("[data-chart-metric]").forEach(
    (b) =>
      (b.onclick = () => {
        modelMetric[section] = b.dataset.chartMetric;
        renderModelChart(el, rows, section);
      }),
  );
  target.querySelectorAll("[data-chart-day]").forEach((b) => {
    const choose = () => {
      const i = +b.dataset.chartDay;
      if (!Number.isInteger(i) || i < 0 || i >= rows.length) return;
      modelDay[section] = i;
      renderModelChart(el, rows, section);
    };
    b.onclick = choose;
    if (b.classList.contains("chart-hit")) {
      const tip = target.querySelector(".chart-tooltip"),
        tipText = tip?.querySelector("text");
      const show = () => {
        if (!tip || !tipText) return;
        tipText.textContent = `${b.dataset.model} · ${b.dataset.value}`;
        const cx = +b.getAttribute("cx"),
          cy = +b.getAttribute("cy");
        tip.setAttribute(
          "transform",
          `translate(${Math.max(2, Math.min(612, cx - 73))} ${cy < 63 ? cy + 12 : cy - 40})`,
        );
        tip.setAttribute("visibility", "visible");
      };
      const hide = () => tip?.setAttribute("visibility", "hidden");
      b.onpointerenter = show;
      b.onpointerleave = hide;
      b.onfocus = show;
      b.onblur = hide;
      b.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          choose();
        }
      };
    }
  });
}

async function loadMountain(place) {
  const el = document.querySelector("#mountain-profile");
  try {
    const result = await Promise.all(place.p.map(mountainPoint));
    if (!el || !el.isConnected) return;
    renderMountain(el, place, result);
  } catch (err) {
    if (el && el.isConnected)
      el.innerHTML =
        '<h3>Mountain profile</h3><div class="error">NWS mountain grid data is temporarily unavailable. Select Forecast for the point forecast.</div>';
  }
}
function mountainRows(place, result) {
  const starts = [...new Set(result.flatMap(d => d.forecast.periods.map(q => q.startTime)))].sort((a,b)=>Date.parse(a)-Date.parse(b)).slice(0,6);
  return result.map((d,j) => ({
    name:j ? "Peak" : "Mid mountain", selected:place.p[j][2],
    gridFt:Number.isFinite(d.forecast.elevation?.value) ? Math.round(d.forecast.elevation.value*3.28084) : null,
    issued:d.forecast.updateTime, gridId:d.point.forecastGridData, snowLevel:snowLevelLow(d.grid),
    periods:starts.map(start => {
      const q=d.forecast.periods.find(q=>q.startTime===start);
      return q ? {name:q.name,start:q.startTime,temp:Number.isFinite(q.temperature)?q.temperature:null,
        wind:windNum(q.windSpeed),snow:periodSnow(d.grid.snowfallAmount?.values,Date.parse(q.startTime),Date.parse(q.endTime))}
        : {name:"Period unavailable",start,temp:null,wind:null,snow:null};
    }),
  }));
}
function renderMountain(el, place, result) {
  const rows=mountainRows(place,result), metric=profileMetric, n=rows[0]?.periods.length || 0;
  if(!n){el.innerHTML='<h3>Mountain profile</h3><p class="note">No forecast periods available.</p>';return;}
  const day=Math.max(0,Math.min(profileDay,n-1));profileDay=day;
  const labels=rows[0].periods.map(q=>regionTime(q.start,"utah",{weekday:"short",hour:"numeric"}));
  const series=rows.map(x=>({name:x.name,values:x.periods.map(q=>q[metric])}));
  const sameGrid=rows.length>1 && rows[0].gridId===rows[1].gridId;
  const levels=rows.map(x=>x.snowLevel?.ft).filter(Number.isFinite);
  const temps=rows.map(x=>x.periods[day].temp);
  el.innerHTML=`<h3>${escapeHTML(place.name)} · mountain profile</h3><p class="afd-intro">Compare mid mountain and peak on the same time axis. Choose a metric and forecast period below.</p>
    ${sameGrid?'<p class="note grid-comparison-note">Both points share one NWS grid. Identical guidance does not mean identical conditions at each elevation.</p>':""}
    <div class="guidance-summary"><div><span>Selected-period temperature range</span><strong>${guidanceRange(temps,"°F")}</strong></div><div><span>At or below freezing</span><strong>${rows.filter(x=>Number.isFinite(x.periods[day].temp)&&x.periods[day].temp<=32).map(x=>x.name).join(" · ")||(temps.some(Number.isFinite)?"None among available points":"Unavailable")}</strong></div><div><span>Lowest snow level during snowfall · next 72 h (NWS)</span><strong>${levels.length?Math.round(Math.min(...levels)).toLocaleString()+" ft":"Not available"}</strong></div></div>
    <div class="chart-controls"><div class="seg" aria-label="Mountain metric">${[["temp","Temperature"],["wind","Wind"],["snow","Snowfall"]].map(([id,label])=>`<button data-mountain-metric="${id}" class="${metric===id?"active":""}" aria-pressed="${metric===id}">${label}</button>`).join("")}</div></div>
    ${makePlot(series,labels,metric==="temp"?"°F":metric==="wind"?" mph":" in",metric==="snow"?"bar":"line",day,true)}
    <div class="day-pills" aria-label="Select forecast period">${labels.map((label,i)=>`<button data-mountain-day="${i}" class="${i===day?"active":""}" aria-pressed="${i===day}">${escapeHTML(label)}</button>`).join("")}</div>
    <div class="mountain-cards">${rows.map(x=>{const q=x.periods[day];return `<section><h4>${escapeHTML(x.name)}</h4><p class="mountain-elevation">${x.gridFt==null?"NWS grid elevation unavailable":x.gridFt.toLocaleString()+" ft · NWS grid"}</p><p class="source">Selected point: ${escapeHTML(x.selected)}</p><h5>${escapeHTML(q.name)}</h5><div class="mountain-metrics"><div><span>Temperature</span><strong>${guidanceValue(q.temp,"°F")}</strong></div><div><span>Wind</span><strong>${guidanceValue(q.wind," mph")}</strong></div><div><span>Forecast snow</span><strong>${guidanceValue(q.snow," in",1)}</strong></div></div><p class="source">NWS forecast issued ${x.issued?escapeHTML(regionTime(x.issued,"utah",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})):"time unavailable"}</p></section>`;}).join("")}</div>
    <p class="source">NWS gridded snow is summed over each forecast period; it is not measured resort snowfall. Snow level is the lowest forecast level during snowfall within 72 hours, not a precise rain/snow boundary. Grid elevation may differ from the selected point. <a href="https://www.weather.gov/documentation/services-web-api" target="_blank" rel="noopener">NWS source ↗</a></p>`;
  el.querySelectorAll("[data-mountain-metric]").forEach(b=>b.onclick=()=>{profileMetric=b.dataset.mountainMetric;renderMountain(el,place,result);});
  el.querySelectorAll("[data-mountain-day]").forEach(b=>b.onclick=()=>{profileDay=+b.dataset.mountainDay;renderMountain(el,place,result);});
  el.querySelectorAll("[data-chart-day]").forEach(b=>{
    const choose=()=>{const i=+b.dataset.chartDay;if(Number.isInteger(i)&&i>=0&&i<n){profileDay=i;renderMountain(el,place,result);}};
    b.onclick=choose;
    b.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose();}};
  });
}
// ===================== Additions: alerts, observations, hourly, resort snow, at-a-glance, radar, URL state, auto-refresh =====================
const REFRESH_MIN = 15;
let lastLoad = Date.now(),
  obsCache = new Map(),
  snowTable = null,
  radarState = null,
  leafletLoader = null;

function allPlaces() {
  return [
    ...utah.map((p, i) => ({ section: "utah", i, place: p })),
    ...ne.map((p, i) => ({ section: "ne", i, place: p })),
  ];
}

// ---------- #1 NWS alerts ----------

let regionAlerts = { utah: [], ne: [] },
  placeAlerts = new Map();
async function refreshAllAlerts() {
  const res = await Promise.allSettled(
    allPlaces().map(async (x) => ({ x, list: await alertsFor(x.place.p[0]) })),
  );
  regionAlerts = { utah: [], ne: [] };
  placeAlerts = new Map();
  for (const r of res) {
    if (r.status !== "fulfilled") continue;
    const { x, list } = r.value;
    placeAlerts.set(x.section + ":" + x.i, list);
    regionAlerts[x.section].push(...list);
  }
  regionAlerts.utah = sortAlerts(regionAlerts.utah);
  regionAlerts.ne = sortAlerts(regionAlerts.ne);
  updateAlertBadges();
}
function alertRegionForView() {
  if (tab === "utah" || tab === "ne") return tab;
  if (tab === "precip") return precipRegion;
  if (tab === "radar") return RADAR_PRESETS.utah.some((x) => x.id === radarPreset) ? "utah" : "ne";
  return null;
}
function alertsBar() {
  const el = document.querySelector("#alerts-bar");
  if (!el) return;
  const rows = [],
    only = alertRegionForView();
  [
    ["utah", utah],
    ["ne", ne],
  ]
    .filter(([sec]) => sec === only)
    .forEach(([sec, list]) =>
      regionAlerts[sec].forEach((a) => {
        const where = [];
        placeAlerts.forEach((v, k) => {
          if (k.startsWith(sec + ":") && v.some((z) => z.id === a.id)) where.push(list[+k.split(":")[1]]);
        });
        rows.push({ a, sec, where });
      }),
    );
  el.hidden = !rows.length;
  el.innerHTML = rows.length
    ? `<div class="alerts-bar-inner"><span class="alert-icon" aria-hidden="true">▲</span>${rows
        .map(
          (r) =>
            `<span class="ab-item"><button type="button" class="ab-event" data-alert="${rows.indexOf(r)}" title="Read the full alert">${escapeHTML(r.a.event)} ›</button> ${r.where
              .slice(0, 4)
              .map((pl) => `<a href="#${r.sec}/${slug(pl.name)}/forecast">${escapeHTML(pl.name)}</a>`)
              .join(
                ", ",
              )}${r.where.length > 4 ? ` +${r.where.length - 4}` : ""} <span class="muted">${escapeHTML(alertTime(r.a, r.sec))}</span></span>`,
        )
        .join("")}</div>`
    : "";
  el.querySelectorAll("[data-alert]").forEach((b) => {
    const r = rows[+b.dataset.alert];
    b.onclick = () => openAlertDialog(r.a, r.sec);
  });
}
function updateAlertBadges() {
  alertsBar();
  document.querySelectorAll("nav [data-tab]").forEach((b) => {
    const n = regionAlerts[b.dataset.tab]?.length || 0;
    let s = b.querySelector(".tab-alerts");
    if (!n) {
      s?.remove();
      return;
    }
    if (!s) {
      s = document.createElement("span");
      s.className = "tab-alerts";
      b.appendChild(s);
    }
    s.textContent = `▲ ${n}`;
    s.title = `${n} active NWS alert${n > 1 ? "s" : ""}`;
  });
  document.querySelectorAll(".place-pills [data-place]").forEach((b) => {
    const sec = tab,
      idx = view[sec] === "mountain" ? +b.dataset.place + 2 : +b.dataset.place,
      n = (placeAlerts.get(sec + ":" + idx) || []).length;
    b.classList.toggle("has-alert", n > 0);
    b.title = n ? `${n} active alert${n > 1 ? "s" : ""}` : "";
  });
}
async function loadAlertBanner(place) {
  const el = document.querySelector("#alert-banner");
  try {
    const list = sortAlerts((await Promise.all(place.p.map(alertsFor))).flat());
    if (el?.isConnected) el.innerHTML = alertHTML(list, tab);
  } catch {
    if (el?.isConnected) el.innerHTML = "";
  }
}

// ---------- #4 current observations ----------
/* Latest observation near a point: resort stations from OBS_STATIONS first, then the NWS list.
   Readings older than OBS_MAX_AGE are not shown, because a stale reading looks like current conditions. */
const OBS_MAX_AGE = 2 * 3600000;
function observedWeather(o) {
  const description = o.textDescription?.trim();
  if (description) return description;
  const reports = (o.presentWeather || []).map(({ weather, intensity }) =>
    weather ? [intensity, weather].filter(Boolean).join(" ") : ""
  ).filter(Boolean);
  if (reports.length) return [...new Set(reports)].join(", ");
  const layers = new Set((o.cloudLayers || []).map(({ amount }) => amount));
  return [
    ["OVC", "Overcast"], ["BKN", "Mostly cloudy"], ["SCT", "Partly cloudy"],
    ["FEW", "Few clouds"], ["CLR", "Clear"], ["SKC", "Clear"],
  ].find(([code]) => layers.has(code))?.[1] || "";
}
async function latestObs(id, name, elevM) {
  const o = (await getJSON(`https://api.weather.gov/stations/${id}/observations/latest?require_qc=false`))
    .properties;
  const t = cToF(o.temperature?.value);
  const text = observedWeather(o);
  if (t == null && !text) return null;
  return {
    station: name || o.stationName || id,
    id,
    elevFt: Number.isFinite(elevM)
      ? Math.round(elevM * 3.28084)
      : Number.isFinite(o.elevation?.value)
        ? Math.round(o.elevation.value * 3.28084)
        : null,
    time: Date.parse(o.timestamp),
    temp: t,
    text,
    wind: kmhToMph(o.windSpeed?.value),
    gust: kmhToMph(o.windGust?.value),
    dir: o.windDirection?.value,
    humidity: o.relativeHumidity?.value,
    dewpoint: cToF(o.dewpoint?.value),
    heatIndex: cToF(o.heatIndex?.value),
    windChill: cToF(o.windChill?.value),
    visibility: o.visibility?.value,
    barometer: o.barometricPressure?.value,
    seaLevelPressure: o.seaLevelPressure?.value,
    precipitation: [
      ["Precip. (1 hr)", o.precipitationLastHour?.value],
      ["Precip. (3 hr)", o.precipitationLast3Hours?.value],
      ["Precip. (6 hr)", o.precipitationLast6Hours?.value],
    ],
  };
}
async function observation(p) {
  const key = p.slice(0, 2).join(",");
  let e = obsCache.get(key);
  if (e && Date.now() - e.time < 10 * 60000) return e.promise;
  const promise = (async () => {
    const preferred = (OBS_STATIONS[key] || []).map((id) => ({ id }));
    let nws = [];
    try {
      const point = await pointMeta(p);
      nws = ((await getJSON(point.observationStations)).features || []).slice(0, 3).map((f) => ({
        id: f.properties.stationIdentifier,
        name: f.properties.name,
        elev: f.properties.elevation?.value,
      }));
    } catch {}
    const list = [...preferred, ...nws.filter((x) => !preferred.some((y) => y.id === x.id))];
    const found = await Promise.all(list.map((s) => latestObs(s.id, s.name, s.elev).catch(() => null)));
    const fresh = found.filter((o) => o && Date.now() - o.time <= OBS_MAX_AGE);
    if (fresh.length) return fresh.find((o) => o.temp != null) || fresh[0];
    const newest = found.filter(Boolean).sort((a, b) => b.time - a.time)[0];
    if (newest) return { ...newest, stale: true };
    throw Error("No observations");
  })();
  obsCache.set(key, { time: Date.now(), promise });
  promise.catch(() => obsCache.delete(key));
  return promise;
}
function obsLine(o) {
  if (o.stale)
    return `<div class="obs stale"><span class="obs-label">Observed</span> No report in the last 2 hours<div class="muted">Newest: ${escapeHTML(o.station)}, ${ago(o.time)} (NWS feeds are sometimes delayed)</div></div>`;
  const wind = o.wind == null ? null : o.wind === 0 ? "Calm" :
    [Number.isFinite(o.dir) ? compass(o.dir) : "", o.wind + " mph"].filter(Boolean).join(" ");
  const metrics = [
    ["Wind", wind],
    ["Gusts", Number.isFinite(o.gust) ? o.gust + " mph" : null],
    ["Humidity", Number.isFinite(o.humidity) ? Math.round(o.humidity) + "%" : null],
    ["Dew point", Number.isFinite(o.dewpoint) ? o.dewpoint + "°F" : null],
    ["Feels like", Number.isFinite(o.heatIndex) ? o.heatIndex + "°F" :
      Number.isFinite(o.windChill) ? o.windChill + "°F" : null],
    ["Visibility", Number.isFinite(o.visibility) ? (o.visibility / 1609.344).toFixed(1) + " mi" : null],
    ["Station pressure", Number.isFinite(o.barometer) ? (o.barometer / 3386.389).toFixed(2) + " inHg" : null],
    ["Sea-level pressure", Number.isFinite(o.seaLevelPressure) ? (o.seaLevelPressure / 3386.389).toFixed(2) + " inHg" : null],
    ...o.precipitation.map(([label, value]) => [label, Number.isFinite(value) ? (value / 25.4).toFixed(2) + " in" : null]),
  ].filter(([, value]) => value != null);
  const details = metrics.length ? `<dl class="obs-metrics">${metrics.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${escapeHTML(value)}</dd></div>`
  ).join("")}</dl>` : "";
  const temperature = o.temp == null ? "" : `<strong class="obs-temp">${o.temp}°F</strong>`;
  const weather = o.text ? `<span class="obs-weather">${escapeHTML(o.text)}</span>` : "";
  return `<div class="obs"><span class="obs-label">Current conditions</span><div class="obs-summary">${temperature}${weather}</div>${details}<div class="muted obs-station">${escapeHTML(o.station)} (${escapeHTML(o.id)}${o.elevFt ? `, ${o.elevFt.toLocaleString()} ft` : ""}) · ${ago(o.time)}</div></div>`;
}
async function loadObs(p, target) {
  try {
    const o = await observation(p);
    if (target?.isConnected) target.innerHTML = obsLine(o);
  } catch {
    if (target?.isConnected)
      target.innerHTML = '<div class="obs muted">Current observation unavailable</div>';
  }
}

// ---------- #3 hourly timeline (next 48 h) ----------
async function hourly(p) {
  const key = p.slice(0, 2).join(",");
  let e = hourlyCache.get(key);
  if (e && Date.now() - e.time < 10 * 60000) return e.promise;
  const promise = (async () => {
    const point = await pointMeta(p);
    const data = (await getJSON(point.forecastHourly)).properties;
    try {
      const gust = (await getJSON(point.forecastGridData)).properties.windGust;
      const factor = /km_h$/.test(gust?.uom || "") ? 0.621371 : /m_s$/.test(gust?.uom || "") ? 2.23694 : /mi_h$/.test(gust?.uom || "") ? 1 : null;
      if (factor !== null) for (const q of data.periods || []) {
        const t = Date.parse(q.startTime);
        const v = (gust.values || []).find(x => {
          const [s, duration] = x.validTime.split("/");
          const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration);
          const start = Date.parse(s);
          const ms = m ? ((+(m[1] || 0)*24 + +(m[2] || 0))*3600 + +(m[3] || 0)*60 + +(m[4] || 0))*1000 : 0;
          return t >= start && t < start + ms;
        });
        if (Number.isFinite(v?.value) && v.value > 0) q.gustMph = Math.round(v.value * factor);
      }
    } catch { /* Keep hourly forecast available if grid gust data fails. */ }
    return data;
  })();
  hourlyCache.set(key, { time: Date.now(), promise });
  promise.catch(() => hourlyCache.delete(key));
  return promise;
}

async function loadPeriodHourly(p, period, section, el) {
  const link = `https://forecast.weather.gov/MapClick.php?lat=${p[0]}&lon=${p[1]}`;
  try {
    const d = await hourly(p);
    if (!el?.isConnected) return;
    const start = Date.parse(period.startTime),
      end = Date.parse(period.endTime),
      rows = (d.periods || []).filter((q) => Date.parse(q.startTime) < end && Date.parse(q.endTime) > start),
      fmt = (t) =>
        regionTime(t, section, {
          weekday: "short",
          month: "short",
          day: "numeric",
          hour: "numeric",
          timeZoneName: undefined,
        });
    el.innerHTML = `<p class="hourly-period-caption">${escapeHTML(p[2])} · ${escapeHTML(fmt(period.startTime))}–${escapeHTML(regionTime(period.endTime, section, { hour: "numeric", timeZoneName: undefined }))}</p>${rows.length ? `<table class="period-hourly-table"><caption class="sr-only">NOAA hourly forecast for ${escapeHTML(period.name)} at ${escapeHTML(p[2])}</caption><thead><tr><th scope="col">Hour</th><th scope="col">Weather</th><th scope="col">Temp</th><th scope="col">Precip. chance</th><th scope="col">Wind</th></tr></thead><tbody>${rows.map((q) => `<tr><th scope="row">${escapeHTML(regionTime(q.startTime, section, { weekday: "short", hour: "numeric", timeZoneName: undefined }))}</th><td data-label="Weather">${escapeHTML(q.shortForecast || "–")}</td><td data-label="Temp">${q.temperature ?? "–"}°${escapeHTML(q.temperatureUnit || "F")}</td><td data-label="Precip. chance">${q.probabilityOfPrecipitation?.value != null ? q.probabilityOfPrecipitation.value + "%" : "–"}</td><td data-label="Wind">${escapeHTML(q.windDirection || "")} ${escapeHTML(q.windSpeed || "–")}${q.gustMph > 0 ? ` · gusts ${q.gustMph} mph` : ""}</td></tr>`).join("")}</tbody></table>` : '<p class="muted">NOAA has not provided hourly data for this period yet.</p>'}<p class="source">NOAA / National Weather Service · issued ${escapeHTML(regionTime(d.updateTime, section, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: undefined }))} · <a href="${link}" target="_blank" rel="noopener">Open NWS point forecast ↗</a></p>`;
  } catch {
    if (el?.isConnected)
      el.innerHTML = `<p class="error">NOAA hourly data is temporarily unavailable.</p><a href="${link}" target="_blank" rel="noopener">Open NWS point forecast ↗</a>`;
    const button = el?.closest(".discussion-period")?.querySelector("[data-period-hourly]");
    if (button) delete button.dataset.loaded;
  }
}

/* pts: the place's distinct points from uniquePoints(), peak first, matching the cards above. */
async function loadHourly(place, section, pts) {
  const el = document.querySelector("#hourly");
  pts = pts || place.p.map((p, i) => ({ p, label: p[2].split(" · ")[0] })).reverse();
  try {
    const idx = Math.min(hourlyPoint[section] || 0, pts.length - 1),
      p = pts[idx].p,
      hours = hourlyHours[section];
    const d = await hourly(p);
    if (!el?.isConnected) return;
    el.innerHTML = `<div class="chart-controls"><h3>Next ${hours} hours${pts.length > 1 ? ` · ${escapeHTML(pts[idx].label)}` : ""}</h3><div class="hourly-options"><div class="seg" aria-label="Hourly range"><button data-hourly-hours="24" class="${hours === 24 ? "active" : ""}" aria-pressed="${hours === 24}">24 h</button><button data-hourly-hours="48" class="${hours === 48 ? "active" : ""}" aria-pressed="${hours === 48}">48 h</button></div>${
      pts.length > 1
        ? `<div class="seg" aria-label="Elevation">${pts
            .map(
              (x, k) =>
                `<button data-hourly-point="${k}" class="${idx === k ? "active" : ""}" aria-pressed="${idx === k}">${escapeHTML(x.label)}</button>`,
            )
            .join("")}</div>`
        : ""
    }</div></div><div class="hourly-chart"></div><p class="source">NWS hourly forecast issued ${regionTime(d.updateTime, section, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>`;
    const box = el.querySelector(".hourly-chart"),
      draw = () => {
        if (box.isConnected)
          box.innerHTML = insightsHourlyChart((d.periods || []).filter(q => Date.parse(q.endTime) > Date.now()), regionZone(section), hours, chartWidth(el));
      };
    draw();
    redrawOnResize(el, draw);
    el.querySelectorAll("[data-hourly-hours]").forEach(
      (b) =>
        (b.onclick = () => {
          hourlyHours[section] = +b.dataset.hourlyHours;
          loadHourly(place, section, pts);
        }),
    );
    el.querySelectorAll("[data-hourly-point]").forEach(
      (b) =>
        (b.onclick = () => {
          hourlyPoint[section] = +b.dataset.hourlyPoint;
          loadHourly(place, section, pts);
        }),
    );
  } catch {
    if (el?.isConnected)
      el.innerHTML =
        '<h3>Hourly forecast</h3><div class="error">NWS hourly forecast is temporarily unavailable.</div>';
  }
}
let hourlyPoint = { utah: 0, ne: 0 },
  hourlyHours = { utah: 24, ne: 24 };

// ---------- #2 resort snow table ----------

// ---------- #6 at a glance ----------
// ---------- Radar (replaces the NWS RIDGE GIF tab) ----------
const RADAR_PRESETS = {
  utah: [
    { id: "wasatch", name: "Park City & Cottonwoods", c: [40.63, -111.6], z: 9 },
    { id: "nutah", name: "Northern Utah", c: [40.95, -111.8], z: 7 },
  ],
  ne: [
    { id: "boston", name: "Boston & South Shore", c: [42.3, -70.95], z: 8 },
    { id: "sne", name: "Southern New England", c: [41.8, -71.7], z: 7 },
    { id: "nne", name: "Northern New England", c: [43.9, -70.7], z: 7 },
  ],
};
const RADAR_NWS = {
  utah: [["KMTX", "Salt Lake (Promontory Pt)"]],
  ne: [
    ["KBOX", "Boston"],
    ["KOKX", "Upton NY"],
    ["KGYX", "Gray ME"],
  ],
};
let radarPreset = "wasatch",
  radarDisplay = "map";
const RADAR_FRAMES = [50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0];
function loadLeaflet() {
  return (
    leafletLoader ||
    (leafletLoader = new Promise((ok, no) => {
      const c = document.createElement("link");
      c.rel = "stylesheet";
      c.href = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(c);
      const j = document.createElement("script");
      j.src = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";
      j.onload = ok;
      j.onerror = no;
      document.head.appendChild(j);
    }))
  );
}
function windyURL(p) {
  return `https://embed.windy.com/embed.html?type=map&location=coordinates&metricRain=in&metricTemp=%C2%B0F&metricWind=mph&zoom=${Math.min(p.z, 10)}&overlay=radar&product=radar&level=surface&lat=${p.c[0]}&lon=${p.c[1]}&message=true`;
}
/* Dots for the forecast places with always-visible name labels. Labels that would overlap a label
   already shown are hidden (phones have no hover), and reappear as you zoom in. */
function placeLabels(map, places, radius) {
  const items = places.map((pl) => {
    const m = L.circleMarker([pl.p[0][0], pl.p[0][1]], {
      radius,
      color: "#fff",
      weight: 2,
      fillColor: "#10283a",
      fillOpacity: 1,
    })
      .bindTooltip(pl.name.replace(/, (MA|CT|NH|RI|ME|VT)$/, ""), {
        permanent: true,
        direction: "right",
        offset: [6, 0],
        className: "map-label",
      })
      .addTo(map);
    return m;
  });
  const layout = () => {
    const shown = [];
    items.forEach((m) => {
      const el = m.getTooltip()?.getElement();
      if (!el) return;
      el.style.visibility = "visible";
      const r = el.getBoundingClientRect(),
        box = { l: r.left - 3, r: r.right + 3, t: r.top - 2, b: r.bottom + 2 };
      const hit = shown.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t);
      if (hit) el.style.visibility = "hidden";
      else shown.push(box);
    });
  };
  map.on("zoomend moveend", layout);
  setTimeout(layout, 80);
}
function radarURL(m, stamp) {
  return `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913${m ? `-m${String(m).padStart(2, "0")}m` : ""}/{z}/{x}/{y}.png?_=${stamp}`;
}
function destroyRadar() {
  if (!radarState) return;
  clearInterval(radarState.timer);
  clearInterval(radarState.refresh);
  try {
    radarState.map.remove();
  } catch {}
  radarState = null;
}
async function radarScanTime(region, state, update) {
  try {
    const end = new Date(),
      start = new Date(end.getTime() - 90 * 60000),
      fmt = (d) => d.toISOString().slice(0, 16) + "Z";
    const url = `https://mesonet.agron.iastate.edu/json/radar.py?operation=list&radar=USCOMP&product=N0Q&start=${fmt(start)}&end=${fmt(end)}`;
    const r = await getJSON(url),
      latest = Date.parse(r.scans?.at(-1)?.ts);
    if (!Number.isFinite(latest)) throw Error("No recent scan metadata");
    state.scanTime = latest;
    state.scanStale = Date.now() - latest > 20 * 60000;
    update();
  } catch {
    state.scanTime = null;
    state.scanStale = true;
    update();
  }
}
function radarView() {
  const region = RADAR_PRESETS.utah.some((x) => x.id === radarPreset) ? "utah" : "ne",
    preset = RADAR_PRESETS[region].find((x) => x.id === radarPreset);
  radarRegion = region;
  destroyRadar();
  const nws = RADAR_NWS[region],
    defaultStation =
      region === "utah" ? "KMTX" : preset.id === "nne" ? "KGYX" : preset.id === "sne" ? "KOKX" : "KBOX";
  if (!nws.some((x) => x[0] === radarStation[region])) radarStation[region] = defaultStation;
  const station = nws.find((x) => x[0] === radarStation[region]) || nws[0],
    gif = `https://radar.weather.gov/ridge/standard/${station[0]}_loop.gif?t=${Math.floor(Date.now() / 300000)}`;
  content.innerHTML = `<div class="toolbar"><div><h2>Radar</h2><p class="sub">Recent NOAA NEXRAD base reflectivity</p></div><div class="seg" aria-label="Radar region"><button data-radar-region="utah" class="${region === "utah" ? "active" : ""}" aria-pressed="${region === "utah"}">Utah</button><button data-radar-region="ne" class="${region === "ne" ? "active" : ""}" aria-pressed="${region === "ne"}">New England</button></div></div><div class="radar-stations" aria-label="Radar view">${RADAR_PRESETS[region].map((x) => `<button data-radar-preset="${x.id}" class="${x.id === preset.id ? "active" : ""}" aria-pressed="${x.id === preset.id}">${x.name}</button>`).join("")}</div><div class="radar-controls"><div class="seg" aria-label="Radar source"><button data-radar-display="map" class="${radarDisplay === "map" ? "active" : ""}" aria-pressed="${radarDisplay === "map"}">Map loop</button><button data-radar-display="station" class="${radarDisplay === "station" ? "active" : ""}" aria-pressed="${radarDisplay === "station"}">NWS station loop</button><button data-radar-display="windy" class="${radarDisplay === "windy" ? "active" : ""}" aria-pressed="${radarDisplay === "windy"}">Windy</button></div></div><section class="card radar-panel">${radarDisplay === "windy" ? `<div class="radar-map-wrap"><iframe class="radar-windy" src="${windyURL(preset)}" title="Windy weather radar · ${preset.name}" allow="fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div><p class="radar-status">Windy weather radar centered on ${preset.name}. Press play on the timeline to animate recent radar; switch layers or open the full map from the Windy menu.</p>` : radarDisplay === "map" ? `<div class="radar-map-wrap"><div id="radar-map"></div><div class="radar-bar"><button type="button" class="radar-play" aria-label="Pause radar loop">❚❚</button><span class="radar-time">Checking radar time…</span></div><div class="radar-legend" aria-label="Reflectivity scale"><span>Light</span><i></i><span>Heavy</span></div></div><p class="radar-status" role="status">Checking the latest mosaic time…</p>` : `<div class="radar-stations radar-fallback-stations" aria-label="NWS radar station">${nws.map(([id, name]) => `<button data-radar-station="${id}" class="${id === station[0] ? "active" : ""}" aria-pressed="${id === station[0]}">${name}</button>`).join("")}</div><div class="radar-frame"><img class="radar-image" src="${gif}" alt="Animated NWS radar loop from ${station[1]}" width="600" height="550"><div class="state radar-error" hidden>NWS radar loop is temporarily unavailable. Open the NWS radar site below.</div></div><p class="radar-status">NWS station loop · the scan time is printed on the image. <button class="refresh radar-reload" type="button">Reload loop</button></p>`}<div class="radar-actions"><span class="radar-note">${region === "utah" ? "Wasatch terrain can block low-level radar coverage over Park City. " : ""}Radar shows precipitation aloft and can differ from what reaches the ground. ${radarDisplay === "map" ? "If the map looks blank during rain or snow, check the NWS station loop." : ""}</span><span class="radar-links">${radarDisplay === "windy" ? `<a href="https://www.windy.com/-Weather-radar-radar?radar,${preset.c[0]},${preset.c[1]},${preset.z}" target="_blank" rel="noopener">Open on Windy.com ↗</a> · ` : ""}<a href="https://radar.weather.gov/" target="_blank" rel="noopener">Open interactive NWS radar ↗</a></span></div><p class="source">${radarDisplay === "windy" ? 'Radar map embedded from <a href="https://www.windy.com/" target="_blank" rel="noopener">Windy.com</a>.' : radarDisplay === "map" ? 'Mosaic via <a href="https://mesonet.agron.iastate.edu/" target="_blank" rel="noopener">Iowa Environmental Mesonet</a> · map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>.' : "Station loop from the National Weather Service."}</p></section>`;
  content.querySelectorAll("[data-radar-region]").forEach(
    (b) =>
      (b.onclick = () => {
        radarPreset = RADAR_PRESETS[b.dataset.radarRegion][0].id;
        radarStation[b.dataset.radarRegion] = b.dataset.radarRegion === "utah" ? "KMTX" : "KBOX";
        WW.setRegion(b.dataset.radarRegion, true);
        radarView();
        syncHash();
      }),
  );
  content.querySelectorAll("[data-radar-preset]").forEach(
    (b) =>
      (b.onclick = () => {
        radarPreset = b.dataset.radarPreset;
        radarStation[region] =
          radarPreset === "nne"
            ? "KGYX"
            : radarPreset === "sne"
              ? "KOKX"
              : region === "utah"
                ? "KMTX"
                : "KBOX";
        radarView();
        syncHash();
      }),
  );
  content.querySelectorAll("[data-radar-display]").forEach(
    (b) =>
      (b.onclick = () => {
        radarDisplay = b.dataset.radarDisplay;
        radarView();
      }),
  );
  if (radarDisplay === "windy") return;
  if (radarDisplay === "station") {
    content.querySelectorAll("[data-radar-station]").forEach(
      (b) =>
        (b.onclick = () => {
          radarStation[region] = b.dataset.radarStation;
          radarView();
        }),
    );
    content.querySelector(".radar-reload").onclick = () => {
      radarRefresh = Date.now();
      const img = content.querySelector(".radar-image");
      img.src = `https://radar.weather.gov/ridge/standard/${radarStation[region]}_loop.gif?t=${radarRefresh}`;
    };
    const img = content.querySelector(".radar-image");
    img.onerror = () => {
      img.hidden = true;
      content.querySelector(".radar-error").hidden = false;
    };
    return;
  }
  loadLeaflet()
    .then(() => {
      const box = document.querySelector("#radar-map");
      if (!box || !window.L || radarDisplay !== "map") return;
      const map = L.map(box, { scrollWheelZoom: false }).setView(preset.c, preset.z);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 12,
        attribution: "© OpenStreetMap",
      }).addTo(map);
      let stamp = Math.floor(Date.now() / 300000);
      const layers = RADAR_FRAMES.map((m) =>
        L.tileLayer(radarURL(m, stamp), { opacity: 0, maxZoom: 12 }).addTo(map),
      );
      placeLabels(map, region === "utah" ? utah : ne, 5);
      const label = document.querySelector(".radar-time"),
        status = document.querySelector(".radar-status"),
        btn = document.querySelector(".radar-play");
      const st = {
        map,
        layers,
        i: RADAR_FRAMES.length - 1,
        hold: 0,
        playing: true,
        scanTime: null,
        scanStale: false,
      };
      radarState = st;
      const show = () => {
        layers.forEach((l, k) => l.setOpacity(k === st.i ? 0.75 : 0));
        const m = RADAR_FRAMES[st.i];
        label.textContent = st.scanTime
          ? `${m ? "~" : ""}${regionTime(st.scanTime - m * 60000, region, { hour: "numeric", minute: "2-digit" })}${m ? " frame" : ""}`
          : `${m ? m + " min before latest" : "Latest"} · time unavailable`;
        status.textContent = st.scanTime
          ? `${st.scanStale ? "Radar mosaic may be delayed. " : ""}Latest available mosaic: ${regionTime(st.scanTime, region, { weekday: "short", hour: "numeric", minute: "2-digit" })}. Frames are approximately 5 minutes apart; check the NWS station loop if echoes are missing.`
          : "Mosaic scan time unavailable. Check the NWS station loop to verify conditions.";
      };
      show();
      radarScanTime(region, st, show);
      let errors = 0;
      layers.forEach((l) =>
        l.on("tileerror", () => {
          if (++errors === 3 && radarState === st) {
            radarDisplay = "station";
            radarView();
          }
        }),
      );
      st.timer = setInterval(() => {
        if (!st.playing) return;
        if (st.i === RADAR_FRAMES.length - 1 && st.hold < 4) {
          st.hold++;
          return;
        }
        st.hold = 0;
        st.i = (st.i + 1) % RADAR_FRAMES.length;
        show();
      }, 600);
      btn.onclick = () => {
        st.playing = !st.playing;
        btn.textContent = st.playing ? "❚❚" : "▶";
        btn.setAttribute("aria-label", st.playing ? "Pause radar loop" : "Play radar loop");
        if (!st.playing) {
          st.i = RADAR_FRAMES.length - 1;
          show();
        }
      };
      st.refresh = setInterval(() => {
        stamp = Math.floor(Date.now() / 300000);
        layers.forEach((l, k) => l.setUrl(radarURL(RADAR_FRAMES[k], stamp)));
        radarScanTime(region, st, show);
      }, 300000);
      setTimeout(() => map.invalidateSize(), 50);
    })
    .catch(() => {
      if (radarDisplay === "map") {
        radarDisplay = "station";
        radarView();
      }
    });
}

// ---------- URL state ----------
function syncHash() {
  let h;
  if (tab === "long") h = tab;
  else if (tab === "radar") h = `radar/${radarPreset}`;
  else if (tab === "precip") h = `precip/${precipRegion}/${precipModel}`;
  else {
    const mode = view[tab],
      list = tab === "utah" ? utah : ne,
      idx = mode === "mountain" ? profileResort + 2 : selection[tab];
    h = `${tab}/${slug(list[idx]?.name || "")}/${mode}`;
  }
  if (location.hash.slice(1) !== h) history.replaceState(null, "", "#" + h);
}
function nearestForecast(lat, lon) {
  const rad = Math.PI / 180,
    places = [
      ...utah.map((place, i) => ({ section: "utah", place, i })),
      ...ne.map((place, i) => ({ section: "ne", place, i })),
    ];
  return places.reduce((best, x) => {
    const [a, b] = x.place.p[0],
      dLat = (a - lat) * rad,
      dLon = (b - lon) * rad,
      h = Math.sin(dLat / 2) ** 2 + Math.cos(lat * rad) * Math.cos(a * rad) * Math.sin(dLon / 2) ** 2,
      d = 2 * 3959 * Math.asin(Math.min(1, Math.sqrt(h)));
    return !best || d < best.miles ? { ...x, miles: d } : best;
  }, null);
}
let locationRequest = 0;
function showClosestForecast(auto = false) {
  if (!navigator.geolocation) return;
  const request = ++locationRequest,
    initialHash = location.hash,
    button = document.querySelector(".nearby");
  const icon = button?.classList.contains("icon-btn");
  if (button && !auto) {
    button.disabled = true;
    if (icon) button.classList.add("busy");
    else button.textContent = "Finding nearby forecast…";
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (request !== locationRequest) return;
      if (auto && location.hash !== initialHash) return;
      const match = nearestForecast(pos.coords.latitude, pos.coords.longitude);
      if (!match) return;
      tab = match.section;
      selection[tab] = match.i;
      view[tab] = "forecast";
      render();
      try {
        sessionStorage.setItem("weather:autoForecast", location.hash.slice(1));
      } catch {}
    },
    () => {
      if (button?.isConnected && !auto) {
        button.disabled = false;
        button.classList.remove("busy");
        if (!icon) button.textContent = "⌖ Closest forecast";
        button.title = "Allow location access in your browser to use this feature";
      }
    },
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
  );
}
function readHash() {
  const [t, a, b] = location.hash.slice(1).split("/");
  if (t === "long" || t === "glance") {
    tab = "long";
    return;
  }
  if (t === "precip") {
    tab = "precip";
    if (a === "utah" || a === "ne") precipRegion = a;
    if (b && PM.some((m) => m[0] === b)) precipModel = b;
    return;
  }
  if (t === "radar") {
    tab = "radar";
    if ([...RADAR_PRESETS.utah, ...RADAR_PRESETS.ne].some((x) => x.id === a)) radarPreset = a;
    return;
  }
  if (t === "utah" || t === "ne") {
    tab = t;
    const list = t === "utah" ? utah : ne,
      i = list.findIndex((x) => slug(x.name) === a),
      modes = ["forecast", "snow", "insights", "afd", "models", ...(t === "utah" ? ["mountain"] : [])];
    // A ski area's snow detail lives in the Snow section.
    if (b === "snow") {
      const pl = (t === "utah" ? utah : ne).find((x) => slug(x.name) === a);
      if (pl && isMountain(pl)) {
        location.replace(`snow/#mountain/${t}/${a}`);
        return;
      }
    }
    let mode = modes.includes(b) ? b : "forecast"; // Legacy overview/discussion links open the primary forecast.
    if (i >= 0) {
      if (mode === "mountain" && i < 2) mode = "forecast";
      if (mode === "mountain") profileResort = i - 2;
      else selection[t] = i;
    }
    view[t] = mode;
    return;
  }
  const c = WW.place(),
    list = c.section === "utah" ? utah : ne,
    i = list.findIndex((x) => slug(x.name) === c.slug);
  tab = c.section;
  if (i >= 0) selection[tab] = i;
}
window.addEventListener("hashchange", () => {
  const before = tab;
  readHash();
  render();
  if (tab !== before) scrollTo(0, 0);
});

// ---------- Auto refresh ----------
/* Ski areas: dashboard resorts, summits and searched ski areas. */
function isMountain(p) {
  return !!(p && (WW.MOUNTAINS[slug(p.name)] || p.ski));
}
function clearCaches() {
  snowModelCache.clear();
  if (typeof SnowCore !== "undefined") SnowCore.clear();
  cache.clear();
  afdCache.clear();
  if (typeof insCache !== "undefined") insCache.clear();
  modelCache.clear();
  mountainCache.clear();
  alertCache.clear();
  obsCache.clear();
  if (typeof Stations !== "undefined") Stations.clear();
  hourlyCache.clear();
  longData = null;
}
function stampHeader() {
  const el = document.querySelector("#today");
  if (el)
    el.textContent = `${new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Denver" }).format(new Date())} · page checked ${ago(lastLoad)}`;
}
function autoRefresh(force) {
  if (!force && Date.now() - lastLoad < REFRESH_MIN * 60000) return;
  if (document.visibilityState !== "visible") return;
  const y = scrollY;
  clearCaches();
  lastLoad = Date.now();
  refreshAllAlerts();
  if (tab !== "radar") render();
  scrollTo(0, y);
  stampHeader();
}
setInterval(() => {
  autoRefresh(false);
  stampHeader();
}, 60000);
document.addEventListener("visibilitychange", () => autoRefresh(false));
// ---------- Long-range snowfall models (carried over from snow-intel) ----------

// Context for the shared "Ask AI" panel (suite.js): what's on screen, as text.
function aiPlaceMatches(question) {
  const q = String(question || "").toLowerCase(),
    all = [
      ...utah.map((place) => ({ place, section: "utah" })),
      ...ne.map((place) => ({ place, section: "ne" })),
    ];
  const aliases = {
    "NH Seacoast": ["nh coast", "new hampshire coast", "north hampton"],
    "Park City": ["park city town"],
    "Canyons Resort": ["canyons"],
    "Newport, RI": ["newport"],
  };
  let found = all.filter((x) =>
    [x.place.name.toLowerCase(), ...(aliases[x.place.name] || [])].some((n) => q.includes(n)),
  );
  if (found.length) return found;
  const broad =
    /\b(entire|whole|all (?:the )?(?:site|dashboard|locations)|across (?:the )?(?:site|dashboard)|overall (?:site|dashboard))\b/i.test(
      q,
    );
  if (broad) return all;
  if (/new england|\bne forecasts\b/i.test(q)) return all.filter((x) => x.section === "ne");
  if (/\butah\b/i.test(q)) return all.filter((x) => x.section === "utah");
  if (tab === "utah" || tab === "ne")
    return [{ place: (tab === "utah" ? utah : ne)[selection[tab]], section: tab }];
  return [];
}
async function aiPlaceContext(x, question, compact) {
  const { place, section } = x,
    p = place.p[0],
    key = p.slice(0, 2).join(",");
  try {
    let d = cache.get(key),
      point = d?.point || (await pointMeta(p));
    if (!d?.forecast) {
      const forecast = await websiteText(p, (await getJSON(point.forecast)).properties);
      d = { ...(cache.get(key) || {}), point, forecast };
      cache.set(key, d);
    }
    const fc = d.forecast;
    let out =
      "NWS point forecast for " +
      place.name +
      " (" +
      p[2] +
      "), issued " +
      regionTime(fc.updateTime, section, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) +
      ":\n" +
      (fc.periods || [])
        .slice(0, compact ? 8 : 14)
        .map(
          (v) =>
            regionTime(v.startTime, section, { weekday: "short", hour: "numeric" }) +
            " " +
            v.name +
            ": " +
            v.temperature +
            "°" +
            v.temperatureUnit +
            ", " +
            v.shortForecast +
            ", precip chance " +
            (v.probabilityOfPrecipitation?.value ?? "unknown") +
            "%; " +
            String(v.detailedForecast || "").slice(0, compact ? 90 : 180),
        )
        .join("\n");
    if (isMountain(place) && typeof SnowCore !== "undefined") {
      try {
        const o = await SnowCore.forPlace(place, section);
        const day = {};
        for (const g of o.segments) day[g.date] = (day[g.date] || 0) + (g.mid || 0);
        out += `\nThe site's own snow forecast for the summit (${o.summit} ft; NWS, then the ensemble median; use these for snow amounts): ${[5, 10, 15].map((d) => `next ${d} days ${o.totals[d].mid} in, likely ${o.totals[d].lo}-${o.totals[d].hi}`).join("; ")}. By day: ${Object.entries(day).slice(0, 10).map(([d, v]) => `${d} ${v.toFixed(1)} in`).join(", ")}.`;
      } catch {}
    }
    if (!compact) {
      try {
        const h = await hourly(p);
        out +=
          "\nNWS hourly forecast, next 48 hours (time in " +
          (section === "utah" ? "Mountain" : "Eastern") +
          "):\n" +
          (h.periods || [])
            .filter((v) => Date.parse(v.endTime) > Date.now())
            .slice(0, 48)
            .map(
              (v) =>
                regionTime(v.startTime, section, { weekday: "short", hour: "numeric" }) +
                ": " +
                v.temperature +
                "°F, precip " +
                (v.probabilityOfPrecipitation?.value ?? "unknown") +
                "%, " +
                v.shortForecast,
            )
            .join(" | ");
      } catch {
        out += "\nHourly data unavailable.";
      }
      if (/model|\bgfs\b|ecmwf|\bgem\b|guidance/i.test(question)) {
        try {
          const results = await Promise.allSettled(
            MODELS.map(async ([name, id]) => ({ name, id, data: await getJSON(modelURL(p, section, id)) })),
          );
          const data = results
            .filter((r) => r.status === "fulfilled" && r.value.data.daily?.time)
            .map((r) => r.value);
          if (data.length >= 2)
            out +=
              "\nIndependent model daily guidance (not official NWS):\n" +
              modelRows(data, section)
                .slice(0, 10)
                .map(
                  (r) =>
                    r.date +
                    ": " +
                    r.values
                      .map(
                        (v) =>
                          v.name +
                          " " +
                          Math.round(v.high) +
                          "°F, " +
                          v.rain.toFixed(2) +
                          " in liquid precip" +
                          (Number.isFinite(v.snow) ? ", " + v.snow.toFixed(1) + " in raw modeled snow (not the site forecast)" : ""),
                      )
                      .join("; "),
                )
                .join("\n");
        } catch {
          out += "\nModel guidance unavailable.";
        }
      }
      if (/discussion|\bafd\b/i.test(question)) {
        try {
          const code = point.cwa || point.gridId,
            list = await getJSON("https://api.weather.gov/products/types/AFD/locations/" + code),
            latest = [...(list["@graph"] || [])].sort(
              (a, b) => Date.parse(b.issuanceTime) - Date.parse(a.issuanceTime),
            )[0];
          if (latest?.["@id"]) {
            const afd = await getJSON(latest["@id"]);
            out +=
              "\nNWS Area Forecast Discussion " +
              code +
              " issued " +
              afd.issuanceTime +
              ":\n" +
              String(afd.productText || "").slice(0, 9000);
          }
        } catch {
          out += "\nArea discussion unavailable.";
        }
      }
    }
    return out;
  } catch {
    return "NWS forecast for " + place.name + " unavailable right now.";
  }
}
window.suiteContext = function (question) {
  const names = {
    utah: "Utah forecasts",
    ne: "New England forecasts",
    radar: "Radar",
    long: "Long range outlook",
    precip: "Precip models",
  };
  let label = names[tab] || tab;
  if (tab === "utah" || tab === "ne") {
    const list = tab === "utah" ? utah : ne,
      mode = view[tab],
      idx = mode === "mountain" ? profileResort + 2 : selection[tab];
    label += " · " + (mode === "snow" ? "all resorts" : list[idx]?.name || "") + " · " + mode;
  }
  const directory =
    "Weather dashboard sections: Long range (CPC 6–10 day, 8–14 day and weeks 3–4), Utah forecasts, New England forecasts, Precip models, Radar. Each forecast location has Overview (NWS 7-day and hourly), Detailed forecast, full Area Forecast Discussion, and model comparison. Separate linked Surf and Snow dashboards are outside this Weather context. Utah locations: " +
    utah.map((x) => x.name).join(", ") +
    ". New England locations: " +
    ne.map((x) => x.name).join(", ") +
    ".";
  const notes =
    "Forecasts are from the National Weather Service unless labeled as model guidance. The NWS hourly and daily values below were fetched for the question, regardless of the visible tab. Long-range CPC outlooks are regional probabilities and do not give the next local rain hour. Answer from the supplied data, cite the source and issuance time where useful, and state when a requested value is unavailable. Utah times are Mountain, New England times are Eastern.";
  const base = {
    app: "Weather Window",
    view: label,
    text: directory + "\n\nCurrent visible view:\n" + content.innerText.trim().slice(0, 6500),
    note: notes,
  };
  if (!question) return base;
  return (async () => {
    const matches = aiPlaceMatches(question),
      compact = matches.length > 3,
      forecast = matches.length
        ? await Promise.all(matches.map((x) => aiPlaceContext(x, question, compact)))
        : [];
    let long = longData;
    if (!long) {
      try {
        long = await getJSON(LONG_RANGE_URL + "?t=" + Math.floor(Date.now() / 600000));
      } catch {}
    }
    const outlook = long
      ? "Long-range CPC outlooks and ensemble means, generated " +
        (long.generatedAt || "unknown") +
        ":\n" +
        JSON.stringify({ periods: long.periods, guidance: long.guidance, modelNote: long.modelNote }).slice(
          0,
          9500,
        )
      : "Long-range dataset unavailable.";
    const alerts = ["utah", "ne"]
      .map(
        (sec) =>
          sec.toUpperCase() +
          " active NWS alerts: " +
          (regionAlerts[sec] || [])
            .map((a) => a.event + " (" + (a.areaDesc || "") + ") " + alertTime(a, sec))
            .join("; "),
      )
      .join("\n");
    return {
      ...base,
      text: [
        directory,
        forecast.join("\n\n"),
        outlook,
        alerts,
        "Current visible view:\n" + content.innerText.trim().slice(0, 4500),
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  })();
};
// ---------- Precip models: our own model maps from Open-Meteo grids (free, on demand) + Windy ----------
let precipRegion = "utah",
  precipModel = "ecmwf_ifs025",
  precipLayer = "rainAccu",
  precipWindyModel = "ecmwf",
  precipProduct = "precip",
  precipHours = 72,
  precipPeriod = "total",
  precipDay = 0,
  precipSlot = -1,
  precipView2 = "grid";
const PRECIP_REGIONS = {
  utah: {
    name: "Utah",
    lat: 40.62,
    lon: -111.6,
    zoom: 7,
    box: [38.9, -113.3, 42.1, -109.5],
    n: 12,
    tz: "America/Denver",
  },
  ne: {
    name: "New England",
    lat: 42.6,
    lon: -71.4,
    zoom: 7,
    box: [40.4, -75.2, 47.5, -66.8],
    n: 13,
    tz: "America/New_York",
  },
};
const PM = [
  // [open-meteo id, label, group, forecast hours available, note]
  ["ncep_hrrr_conus", "HRRR", "US short range", 48, "3 km, hourly updates; best for the next 1–2 days"],
  [
    "ncep_nam_conus",
    "NAM 3 km",
    "US short range",
    60,
    "3 km; good at mountain and coastal detail to 2.5 days",
  ],
  [
    "gem_regional",
    "GEM regional",
    "Short–medium range",
    84,
    "Canada's 10 km model; strong on northeast storms",
  ],
  [
    "ncep_nbm_conus",
    "NBM (NOAA blend)",
    "Blend",
    264,
    "NOAA's calibrated blend of many models; the NWS starting point",
  ],
  ["ecmwf_ifs025", "ECMWF IFS", "Global", 336, "Usually the most skillful global model"],
  ["ecmwf_aifs025_single", "ECMWF AIFS (AI)", "Global", 336, "ECMWF's AI model; strong on storm tracks"],
  ["gfs_seamless", "GFS", "Global", 336, "NOAA global model (runs 16 days; shown to 14)"],
  ["icon_seamless", "ICON (DWD)", "Global", 180, "German global model; a good independent check"],
  ["ukmo_seamless", "UK Met Office", "Global", 168, "Top-tier global model to 7 days"],
  ["gem_global", "GEM global", "Global", 240, "Canada's global model to 10 days"],
];
const PRODUCTS = [
  ["precip", "Total precip (liquid)"],
  ["snow", "Snowfall"],
  ["rain", "Rain only"],
];
const WINDOWS = [
  [3, "3 h"],
  [6, "6 h"],
  [12, "12 h"],
  [24, "24 h"],
  [48, "48 h"],
  [72, "72 h"],
  [120, "5 days"],
  [168, "7 days"],
  [240, "10 days"],
  [336, "14 days"],
];
function modelStep(model) {
  return model === "ncep_hrrr_conus" ? 3 : model === "ncep_nam_conus" ? 6 : model === "gem_regional" ? 12 : 0;
}
function hrsLabel(h) {
  return h <= 72 ? h + " h" : (h % 24 ? (h / 24).toFixed(1).replace(".0", "") : h / 24) + " days";
}
function modelWindows(max, model) {
  const step = modelStep(model),
    w = WINDOWS.filter(([h]) => h <= max && (step ? h >= step : h >= 24));
  if (!w.some(([h]) => h === max)) w.push([max, "Full run · " + hrsLabel(max)]);
  return w;
}
function localParts(at, tz, withHour = false) {
  const opts = { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" };
  if (withHour) {
    opts.hour = "2-digit";
    opts.minute = "2-digit";
    opts.hourCycle = "h23";
  }
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-US", opts)
      .formatToParts(new Date(at))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, +p.value]),
  );
}
function zonedMidnight(dateUTC, tz) {
  const target = dateUTC.getTime();
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const p = localParts(guess, tz, true),
      local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += target - local;
  }
  return guess;
}
function calendarDay(offset, tz, now = Date.now()) {
  const p = localParts(now, tz),
    date = new Date(Date.UTC(p.year, p.month - 1, p.day + offset)),
    next = new Date(Date.UTC(p.year, p.month - 1, p.day + offset + 1));
  const start = offset ? zonedMidnight(date, tz) : now,
    end = zonedMidnight(next, tz);
  return {
    startMs: start,
    endMs: end,
    label: new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(date),
  };
}
function modelDayOptions(maxH, tz, now = Date.now()) {
  const out = [];
  for (let i = 0; i < 17; i++) {
    const day = calendarDay(i, tz, now);
    if (i && day.endMs > now + maxH * 3600000) break;
    out.push(day);
  }
  return out;
}
function fitHours() {
  const m = PM.find((x) => x[0] === precipModel);
  if (m) {
    if (precipHours > m[3]) precipHours = modelWindows(m[3], precipModel).at(-1)[0];
    precipDay = Math.min(precipDay, modelDayOptions(m[3], PRECIP_REGIONS[precipRegion].tz).length - 1);
    precipSlot = -1;
  }
}
function modelSlots(day, step, tz, now = Date.now()) {
  if (!step) return [];
  const slots = [],
    span = step * 3600000,
    p = localParts(day.startMs, tz),
    midnight = zonedMidnight(new Date(Date.UTC(p.year, p.month - 1, p.day)), tz);
  for (let start = midnight; start < day.endMs; start += span) {
    const end = Math.min(start + span, day.endMs);
    if (end <= now || end > now + PM.find((x) => x[0] === precipModel)[3] * 3600000) continue;
    const a = Math.max(start, now),
      fmt = (t) =>
        new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(
          new Date(t),
        );
    slots.push({
      startMs: a,
      endMs: end,
      label: day.label + " · " + fmt(a) + "–" + fmt(end),
      shortLabel: fmt(a) + "–" + fmt(end),
    });
  }
  return slots;
}
function precipRange() {
  if (precipPeriod === "day") {
    const day = modelDayOptions(PM.find((x) => x[0] === precipModel)[3], PRECIP_REGIONS[precipRegion].tz)[
      precipDay
    ];
    return precipSlot < 0
      ? day
      : modelSlots(day, modelStep(precipModel), PRECIP_REGIONS[precipRegion].tz)[precipSlot] || day;
  }
  const start = Date.now();
  return {
    startMs: start,
    endMs: start + precipHours * 3600000,
    label: `Total · next ${hrsLabel(precipHours)}, to ${new Date(start + precipHours * 3600000).toLocaleString("en-US", { weekday: "short", hour: "numeric", timeZone: PRECIP_REGIONS[precipRegion].tz })}`,
  };
}
const gridCache = new Map();
// How often each model gets a new run on Open-Meteo, and roughly how many hours after the run time it appears (UTC).
const MODEL_RUNS = {
  ncep_hrrr_conus: [1, 2],
  ncep_nam_conus: [6, 4],
  gem_regional: [6, 5],
  ncep_nbm_conus: [3, 2],
  ecmwf_ifs025: [6, 7],
  ecmwf_aifs025_single: [6, 7],
  gfs_seamless: [6, 5],
  icon_seamless: [6, 4],
  ukmo_seamless: [6, 6],
  gem_global: [12, 6],
};
function nextRunAvailable(model, from = Date.now()) {
  const [every, delay] = MODEL_RUNS[model] || [3, 0],
    h = 3600000;
  let t = Math.floor((from - delay * h) / (every * h)) * every * h + delay * h;
  while (t <= from) t += every * h;
  return t;
}
function pmStoreGet(k) {
  try {
    const x = JSON.parse(localStorage.getItem("pm:" + k) || "null");
    if (x && Date.now() < (x.expires || 0)) return x.g;
  } catch {}
  return null;
}
function pmStoreSet(k, g) {
  try {
    const keys = Object.keys(localStorage)
      .filter((x) => x.startsWith("pm:"))
      .sort(
        (a, b) =>
          (JSON.parse(localStorage.getItem(a)).saved || 0) - (JSON.parse(localStorage.getItem(b)).saved || 0),
      );
    while (keys.length >= 14) localStorage.removeItem(keys.shift());
    localStorage.setItem(
      "pm:" + k,
      JSON.stringify({ saved: Date.now(), expires: nextRunAvailable(k.split("|")[0]), g }),
    );
  } catch {}
}
function blocks6(time, arr) {
  const t = [],
    v = [];
  for (let i = 0; i < time.length; i += 6) {
    t.push(time[i]);
    let s = 0,
      n = 0;
    for (let k = i; k < Math.min(i + 6, time.length); k++) {
      const a = arr ? arr[k] : null;
      if (Number.isFinite(a)) {
        s += a;
        n++;
      }
    }
    v.push(n ? Math.round(s * 100) / 100 : null);
  }
  return { t, v };
}
let precipMap = null,
  precipOverlay = null;
function gridPoints(R) {
  const [la0, lo0, la1, lo1] = R.box,
    pts = [];
  for (let i = 0; i < R.n; i++)
    for (let j = 0; j < R.n; j++)
      pts.push([la1 - ((la1 - la0) * i) / (R.n - 1), lo0 + ((lo1 - lo0) * j) / (R.n - 1)]);
  return pts;
}
async function modelGrid(model, regionKey) {
  const key = model + "|" + regionKey + "|hourly-v2";
  const c = gridCache.get(key);
  if (c && Date.now() < c.expires) return c.promise;
  const stored = pmStoreGet(key);
  if (stored) {
    const pr = Promise.resolve(stored);
    gridCache.set(key, { expires: nextRunAvailable(model), promise: pr });
    return pr;
  }
  const R = PRECIP_REGIONS[regionKey],
    pts = gridPoints(R);
  const promise = (async () => {
    const chunks = [];
    for (let i = 0; i < pts.length; i += 64) chunks.push(pts.slice(i, i + 64));
    const parts = [];
    for (const ch of chunks) {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${ch.map((p) => p[0].toFixed(3)).join(",")}&longitude=${ch.map((p) => p[1].toFixed(3)).join(",")}&hourly=precipitation,snowfall,rain&models=${model}&forecast_days=${Math.min(14, Math.ceil((PM.find((x) => x[0] === model)?.[3] || 168) / 24) + 1)}&precipitation_unit=inch&timezone=GMT`;
      const r = await fetch(u);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        const e = new Error(j.reason || "HTTP " + r.status);
        e.status = r.status;
        throw e;
      }
      parts.push(Array.isArray(j) ? j : [j]);
    }
    const locs = parts.flat();
    if (!locs.length || !locs[0].hourly) throw Error("no data");
    const snowCm = (locs[0].hourly_units?.snowfall || "").includes("cm");
    const tm = locs[0].hourly.time.map((t) => Date.parse(t + "Z")),
      short = modelStep(model) > 0;
    const compact = (a) => (short ? a : blocks6(tm, a).v);
    const g = {
      pts,
      time: short
        ? tm
        : blocks6(
            tm,
            tm.map(() => 0),
          ).t,
      vals: locs.map((l) => ({
        p: compact(l.hourly.precipitation),
        s: compact(l.hourly.snowfall.map((v) => (v == null ? null : snowCm ? v / 2.54 : v))),
        r: compact(l.hourly.rain),
      })),
      block: short ? 1 : 6,
    };
    pmStoreSet(key, g);
    return g;
  })();
  gridCache.set(key, { expires: nextRunAvailable(model), promise });
  promise.catch(() => gridCache.delete(key));
  return promise;
}
function windowSums(g, range, product) {
  const block = (g.block || 1) * 3600000,
    start = range.startMs,
    end = range.endMs;
  const idx = g.time
    .map((t, i) => ({ i, weight: Math.max(0, Math.min(t + block, end) - Math.max(t, start)) / block }))
    .filter((x) => x.weight > 0);
  return {
    values: g.vals.map((v) => {
      const a = product === "snow" ? v.s : product === "rain" ? v.r : v.p;
      if (!a) return null;
      let total = 0,
        n = 0;
      for (const { i, weight } of idx) {
        if (Number.isFinite(a[i])) {
          total += a[i] * weight;
          n++;
        }
      }
      return n ? total : null;
    }),
    covered: idx.length,
  };
}
// Single-hue-order viridis ramp: increasing brightness and saturation makes amounts readable without red/green cues.
const VIRIDIS = ["#440154", "#46327e", "#365c8d", "#277f8e", "#1fa187", "#4ac16d", "#a0da39", "#fde725"];
const SCALES = {
  precip: [0.01, 0.1, 0.25, 0.5, 1, 2, 4, 8].map((t, i) => [t, VIRIDIS[i]]),
  snow: [0.1, 1, 3, 6, 12, 18, 24, 36].map((t, i) => [t, VIRIDIS[i]]),
};
function colorFor(v, scale) {
  if (v == null || v < scale[0][0]) return null;
  let c = scale[0][1];
  for (const [t, col] of scale) if (v >= t) c = col;
  return c;
}
function hexRGB(h) {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function drawGrid(values, R, scale) {
  const n = R.n,
    W = 320,
    H = 320,
    cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d"),
    img = ctx.createImageData(W, H);
  const at = (i, j) => values[i * n + j];
  for (let y = 0; y < H; y++) {
    const fy = (y / (H - 1)) * (n - 1),
      i0 = Math.floor(fy),
      i1 = Math.min(n - 1, i0 + 1),
      ty = fy - i0;
    for (let x = 0; x < W; x++) {
      const fx = (x / (W - 1)) * (n - 1),
        j0 = Math.floor(fx),
        j1 = Math.min(n - 1, j0 + 1),
        tx = fx - j0;
      const q = [at(i0, j0), at(i0, j1), at(i1, j0), at(i1, j1)];
      if (q.some((v) => v == null)) continue;
      const v = (q[0] * (1 - tx) + q[1] * tx) * (1 - ty) + (q[2] * (1 - tx) + q[3] * tx) * ty;
      const c = colorFor(v, scale);
      if (!c) continue;
      const [r, g, b] = hexRGB(c),
        k = (y * W + x) * 4;
      img.data[k] = r;
      img.data[k + 1] = g;
      img.data[k + 2] = b;
      img.data[k + 3] = 210;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL();
}
function legendHTML(scale) {
  return `<div class="pm-legend" aria-label="Precipitation intensity in inches, increasing from dark purple to yellow"><span>Less</span>${scale.map(([t, c]) => `<span><i style="background:${c}"></i>${t}″</span>`).join("")}<span>More</span></div>`;
}
function nearestIdx(g, lat, lon) {
  let b = 0,
    d = 1e9;
  g.pts.forEach((p, i) => {
    const e = (p[0] - lat) ** 2 + (p[1] - lon) ** 2;
    if (e < d) {
      d = e;
      b = i;
    }
  });
  return b;
}
async function compareAt(lat, lon, el) {
  el.innerHTML = '<div class="state">Checking every model at this spot…</div>';
  const R = PRECIP_REGIONS[precipRegion];
  const range = precipRange();
  const rows = await Promise.all(
    PM.map(async ([id, name, , maxH]) => {
      try {
        const j = await (
          await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=precipitation,snowfall,rain&models=${id}&forecast_days=${Math.min(14, Math.ceil(maxH / 24) + 1)}&precipitation_unit=inch&timezone=GMT`,
          )
        ).json();
        const g = {
          time: j.hourly.time.map((t) => Date.parse(t + "Z")),
          vals: [
            {
              p: j.hourly.precipitation,
              s: j.hourly.snowfall.map((v) =>
                v == null ? null : (j.hourly_units?.snowfall || "").includes("cm") ? v / 2.54 : v,
              ),
              r: j.hourly.rain,
            },
          ],
        };
        const short = range.endMs > Date.now() + maxH * 3600000,
          w = short && precipPeriod === "day" ? null : windowSums(g, range, precipProduct);
        return { name, v: w?.values[0] ?? null, short, maxH };
      } catch {
        return { name, v: null };
      }
    }),
  );
  const f = (v) => (v == null ? "–" : v < 0.05 ? "0" : v.toFixed(v < 10 ? 1 : 0) + "″");
  const max = Math.max(...rows.map((r) => r.v || 0));
  el.innerHTML = `<h4>All models at ${lat.toFixed(2)}, ${lon.toFixed(2)} · ${PRODUCTS.find((p) => p[0] === precipProduct)[1]} · ${range.label}</h4><div class="pm-compare">${rows.map((r) => `<div class="pm-bar"><span>${escapeHTML(r.name)}${r.short ? ` <small>(only ${hrsLabel(r.maxH)})</small>` : ""}</span><i style="width:${max ? Math.max(1, ((r.v || 0) / max) * 100) : 0}%"></i><b>${f(r.v)}</b></div>`).join("")}</div>`;
}

/* Model totals at each forecast location (town or mid-mountain point), one request per model. */
const placeGridCache = new Map();
function placeGrid(model, regionKey) {
  const key = model + "|" + regionKey;
  const c = placeGridCache.get(key);
  if (c && Date.now() < c.expires) return c.promise;
  const pts = (regionKey === "utah" ? utah : ne).map((pl) => pl.p[0]);
  const maxH = PM.find((x) => x[0] === model)?.[3] || 168;
  const promise = (async () => {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map((p) => p[0].toFixed(3)).join(",")}&longitude=${pts.map((p) => p[1].toFixed(3)).join(",")}&hourly=precipitation,snowfall,rain&models=${model}&forecast_days=${Math.min(14, Math.ceil(maxH / 24) + 1)}&precipitation_unit=inch&timezone=GMT`;
    const r = await fetch(u);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.reason || "HTTP " + r.status);
      e.status = r.status;
      throw e;
    }
    const locs = Array.isArray(j) ? j : [j];
    const snowCm = (locs[0].hourly_units?.snowfall || "").includes("cm");
    return {
      time: locs[0].hourly.time.map((t) => Date.parse(t + "Z")),
      block: 1,
      vals: locs.map((l) => ({
        p: l.hourly.precipitation,
        s: l.hourly.snowfall.map((v) => (v == null ? null : snowCm ? v / 2.54 : v)),
        r: l.hourly.rain,
      })),
    };
  })();
  placeGridCache.set(key, { expires: nextRunAvailable(model), promise });
  promise.catch(() => placeGridCache.delete(key));
  return promise;
}
let precipTableRun = 0;
async function drawPrecipTable() {
  const table = document.querySelector("#pm-table");
  if (!table) return;
  const run = ++precipTableRun,
    region = precipRegion,
    places = region === "utah" ? utah : ne,
    range = precipRange(),
    product = precipProduct;
  const label = document.querySelector("#pm-table-label");
  if (label) label.textContent = `${PRODUCTS.find((p) => p[0] === product)[1]} · ${range.label}`;
  const cols = await Promise.all(
    PM.map(async (m) => {
      try {
        const g = await placeGrid(m[0], region),
          short = range.endMs > Date.now() + m[3] * 3600000;
        if (short && precipPeriod === "day") return { m, short, vals: null };
        return { m, short, vals: windowSums(g, range, product).values };
      } catch (e) {
        return { m, err: e };
      }
    }),
  );
  if (run !== precipTableRun || !table.isConnected) return;
  // For snowfall, the site's own summit forecast beside the raw models. It fills in when ready.
  const anchor = product === "snow" && typeof SnowCore !== "undefined";
  const f = (v) => (v == null ? "–" : v < 0.05 ? "0" : v.toFixed(v < 10 ? 1 : 0) + "″");
  const anyShort = cols.some((c) => c.short && c.vals);
  table.innerHTML = `<thead><tr><th scope="col">Location</th>${anchor ? '<th scope="col" class="pm-site">Site forecast<br><small>summit</small></th>' : ""}${cols
    .map(
      (c) =>
        `<th scope="col" class="${c.m[0] === precipModel ? "sel" : ""}"><button type="button" data-pm-col="${c.m[0]}" title="Show ${escapeHTML(c.m[1])} on the map">${escapeHTML(c.m[1])}</button></th>`,
    )
    .join("")}</tr></thead><tbody>${places
    .map((pl, i) => {
      const row = cols.map((c) => (c.vals ? c.vals[i] : null)),
        max = Math.max(...row.filter((v) => v != null && v >= 0.05));
      return `<tr><th scope="row">${escapeHTML(pl.name)}</th>${anchor ? `<td class="pm-site" data-pm-site="${i}">–</td>` : ""}${cols
        .map((c, k) => {
          const v = row[k];
          return `<td class="${c.m[0] === precipModel ? "sel" : ""}${v != null && v === max ? " top" : ""}">${c.err ? '<span class="muted">n/a</span>' : f(v) + (c.short && c.vals ? "<sup>*</sup>" : "")}</td>`;
        })
        .join("")}</tr>`;
    })
    .join("")}</tbody>`;
  const note = document.querySelector("#pm-table-note");
  if (note)
    note.innerHTML = `Bold marks the highest model at each location.${anyShort ? " <sup>*</sup>The model's forecast ends before this window, so its total covers less time." : ""}${cols.some((c) => c.err) ? " n/a: that model didn't load (Open-Meteo's free limit may be used up)." : ""} Utah resorts use their mid-mountain point.${anchor ? " Site forecast is the Snow section's number for the ski area's summit over the same window (NWS, then the ensemble median). The model columns are each model's raw snowfall with no terrain adjustment, so in the mountains they usually read lower; compare them with each other, and use the site forecast for amounts." : ""}`;
  if (anchor)
    places.forEach(async (pl, i) => {
      if (!isMountain(pl)) return;
      try {
        const o = await SnowCore.forPlace(pl, region);
        const cell = table.querySelector(`[data-pm-site="${i}"]`);
        if (run !== precipTableRun || !cell) return;
        const w = SnowCore.windowSnow(o, range.startMs, range.endMs);
        cell.innerHTML = `<b>${SnowCore.inches(w.mid)}</b><br><small>${SnowCore.inchRange(w.lo, w.hi)}</small>`;
      } catch {}
    });
  table.querySelectorAll("[data-pm-col]").forEach(
    (b) =>
      (b.onclick = () => {
        precipModel = b.dataset.pmCol;
        fitHours();
        render();
      }),
  );
}
async function drawPrecipModel() {
  drawPrecipTable();
  const R = PRECIP_REGIONS[precipRegion],
    st = document.querySelector("#pm-status");
  if (!precipMap) return;
  st.textContent = "Loading model grid…";
  try {
    const g = await modelGrid(precipModel, precipRegion);
    const range = precipRange(),
      w = windowSums(g, range, precipProduct);
    const scale = precipProduct === "snow" ? SCALES.snow : SCALES.precip;
    if (precipOverlay) precipMap.removeLayer(precipOverlay);
    const [la0, lo0, la1, lo1] = R.box;
    precipOverlay = L.imageOverlay(
      drawGrid(w.values, R, scale),
      [
        [la0, lo0],
        [la1, lo1],
      ],
      { opacity: 0.9, interactive: false },
    ).addTo(precipMap);
    const vals = w.values.filter((v) => v != null),
      mx = vals.length ? Math.max(...vals) : 0,
      m = PM.find((x) => x[0] === precipModel);
    const nx = new Date(nextRunAvailable(precipModel)).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: R.tz,
    });
    st.innerHTML = `${escapeHTML(m[1])} · next run ~${nx} · ${range.label} · max in view ${mx < 0.05 ? "0" : mx.toFixed(mx < 10 ? 1 : 0)}″${range.endMs > Date.now() + m[3] * 3600000 ? ` · <b>this model only runs ${m[3]} h</b>` : ""}`;
    document.querySelector("#pm-legend").innerHTML = legendHTML(scale);
    precipMap._pmGrid = g;
  } catch (e) {
    const nm = PM.find((x) => x[0] === precipModel)[1];
    st.textContent =
      e.status === 429
        ? `Open-Meteo's free limit is used up for now (${e.message}). Maps come back within the minute or hour; the daily limit resets at midnight UTC.`
        : `${nm} couldn't load: ${e.message}`;
    if (precipOverlay) {
      precipMap.removeLayer(precipOverlay);
      precipOverlay = null;
    }
  }
}
function precipView() {
  fitHours();
  const R = PRECIP_REGIONS[precipRegion];
  if (precipMap) {
    try {
      precipMap.remove();
    } catch {}
    precipMap = null;
    precipOverlay = null;
  }
  const windy = `https://embed.windy.com/embed2.html?lat=${R.lat}&lon=${R.lon}&detailLat=${R.lat}&detailLon=${R.lon}&zoom=${R.zoom}&level=surface&overlay=${precipLayer}&product=${precipWindyModel}&menu=&message=true&marker=&calendar=now&type=map&location=coordinates&metricRain=in&metricSnow=in&metricTemp=%C2%B0F&metricWind=mph`;
  const groups = [...new Set(PM.map((m) => m[2]))];
  content.innerHTML = `<div class="toolbar"><div><h2>Precip models</h2><p class="sub">Rain and snow from 10 forecast models, mapped for your regions</p></div><div class="seg" aria-label="Region">${Object.entries(
    PRECIP_REGIONS,
  )
    .map(
      ([k, r]) =>
        `<button data-pr="${k}" class="${k === precipRegion ? "active" : ""}" aria-pressed="${k === precipRegion}">${r.name}</button>`,
    )
    .join("")}</div></div>
 <div class="seg pm-viewtabs" aria-label="View"><button data-pv="grid" class="${precipView2 === "grid" ? "active" : ""}">All models map</button><button data-pv="windy" class="${precipView2 === "windy" ? "active" : ""}">Windy animation</button></div>
 ${
   precipView2 === "grid"
     ? `<section class="card afd-card"><div class="pm-controls"><label>Model <select id="pm-model">${groups
         .map(
           (gr) =>
             `<optgroup label="${gr}">${PM.filter((m) => m[2] === gr)
               .map(
                 (m) => `<option value="${m[0]}" ${m[0] === precipModel ? "selected" : ""}>${m[1]}</option>`,
               )
               .join("")}</optgroup>`,
         )
         .join(
           "",
         )}</select></label><div class="seg" aria-label="Product">${PRODUCTS.map(([k, n]) => `<button data-pp="${k}" class="${k === precipProduct ? "active" : ""}">${n}</button>`).join("")}</div><div class="seg" aria-label="Period"><button data-pt="total" class="${precipPeriod === "total" ? "active" : ""}">Total from now</button><button data-pt="day" class="${precipPeriod === "day" ? "active" : ""}">Individual day</button></div>${
         precipPeriod === "total"
           ? `<div class="seg" aria-label="Window">${modelWindows(
               PM.find((x) => x[0] === precipModel)[3],
               precipModel,
             )
               .map(
                 ([h, n]) =>
                   `<button data-ph="${h}" class="${h === precipHours ? "active" : ""}">${n}</button>`,
               )
               .join("")}</div>`
           : `<div class="pm-day-nav" aria-label="Forecast date"><button type="button" data-day-step="-1" aria-label="Previous day" ${precipDay === 0 ? "disabled" : ""}>‹</button><span id="pm-day-label" aria-live="polite">${modelDayOptions(PM.find((x) => x[0] === precipModel)[3], R.tz)[precipDay].label}</span><button type="button" data-day-step="1" aria-label="Next day" ${precipDay === modelDayOptions(PM.find((x) => x[0] === precipModel)[3], R.tz).length - 1 ? "disabled" : ""}>›</button></div>`
       }</div>${precipPeriod === "day" && modelStep(precipModel) ? `<div id="pm-slots" class="pm-slots" aria-label="Short range forecast periods"></div>` : ""}<div class="pm-table-wrap"><h3>All models by location <span class="muted" id="pm-table-label"></span></h3><div class="model-table-wrap pm-scroll"><table class="pm-table" id="pm-table"><tbody><tr><td class="state">Loading every model…</td></tr></tbody></table></div><p class="source" id="pm-table-note"></p></div><h3 class="pm-map-title">Map · ${escapeHTML(PM.find((x) => x[0] === precipModel)[1])}</h3><p class="pm-note">${escapeHTML(PM.find((x) => x[0] === precipModel)[4])} · data to ${hrsLabel(PM.find((x) => x[0] === precipModel)[3])}</p>
 <div class="pm-meta"><span id="pm-status">Loading…</span><span id="pm-legend"></span></div><div class="pm-mapwrap" style="--pm-ar:${(((R.box[3] - R.box[1]) * Math.cos((((R.box[0] + R.box[2]) / 2) * Math.PI) / 180)) / (R.box[2] - R.box[0])).toFixed(3)}"><div id="pm-map"></div></div><p class="pm-hint">Tap anywhere on the map to compare all 10 models at that spot.</p><div id="pm-compare"></div><p class="source">Model data: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo ↗</a> (NOAA, ECMWF, Environment Canada, DWD, UK Met Office), sampled on a ${R.n}×${R.n} grid (about ${Math.round(((R.box[3] - R.box[1]) / (R.n - 1)) * 85)} km apart) and smoothed, so small terrain features are approximate. Snowfall is each model's own estimate. Total mode accumulates from now. Individual day uses local calendar dates: today covers the remaining hours, and later dates cover midnight to midnight. Short-range maps use hourly model values; longer-range maps use six-hour blocks apportioned at period boundaries. Amounts remain approximate because the map samples a coarse grid.</p></section>`
     : `<section class="card afd-card"><div class="chart-controls"><h3>Windy · ${R.name}</h3><div class="seg" aria-label="Model">${[
         ["ecmwf", "ECMWF"],
         ["gfs", "GFS"],
         ["icon", "ICON"],
       ]
         .map(
           ([k, n]) =>
             `<button data-pw="${k}" class="${k === precipWindyModel ? "active" : ""}">${n}</button>`,
         )
         .join("")}</div></div><div class="radar-stations">${[
         ["rainAccu", "Precip accumulation"],
         ["snowAccu", "Snow accumulation"],
         ["ptype", "Precip type"],
       ]
         .map(([k, n]) => `<button data-pl="${k}" class="${k === precipLayer ? "active" : ""}">${n}</button>`)
         .join(
           "",
         )}</div><iframe class="precip-frame" title="Windy precipitation map" src="${windy}" loading="lazy"></iframe><p class="source">Animated map by <a href="https://www.windy.com/" target="_blank" rel="noopener">Windy.com ↗</a>; use its timeline to step through the forecast.</p></section>`
 }`;
  const re = () => render();
  content.querySelectorAll("[data-pr]").forEach(
    (b) =>
      (b.onclick = () => {
        precipRegion = b.dataset.pr;
        re();
      }),
  );
  content.querySelectorAll("[data-pv]").forEach(
    (b) =>
      (b.onclick = () => {
        precipView2 = b.dataset.pv;
        re();
      }),
  );
  content.querySelectorAll("[data-pw]").forEach(
    (b) =>
      (b.onclick = () => {
        precipWindyModel = b.dataset.pw;
        re();
      }),
  );
  content.querySelectorAll("[data-pl]").forEach(
    (b) =>
      (b.onclick = () => {
        precipLayer = b.dataset.pl;
        re();
      }),
  );
  if (precipView2 !== "grid") return;
  const sel = document.querySelector("#pm-model");
  sel.onchange = () => {
    precipModel = sel.value;
    fitHours();
    render();
  };
  content.querySelectorAll("[data-pp]").forEach(
    (b) =>
      (b.onclick = () => {
        precipProduct = b.dataset.pp;
        content.querySelectorAll("[data-pp]").forEach((x) => x.classList.toggle("active", x === b));
        drawPrecipModel();
      }),
  );
  content.querySelectorAll("[data-pt]").forEach(
    (b) =>
      (b.onclick = () => {
        precipPeriod = b.dataset.pt;
        render();
      }),
  );
  function updatePrecipSlots() {
    const box = content.querySelector("#pm-slots");
    if (!box) return;
    const day = modelDayOptions(PM.find((x) => x[0] === precipModel)[3], R.tz)[precipDay],
      step = modelStep(precipModel),
      slots = modelSlots(day, step, R.tz);
    if (precipSlot >= slots.length) precipSlot = -1;
    box.innerHTML = `<span class="pm-slot-caption">${step}-hour periods</span><button type="button" data-slot="-1" class="${precipSlot < 0 ? "active" : ""}" aria-pressed="${precipSlot < 0}">Full day</button>${slots.map((slot, i) => `<button type="button" data-slot="${i}" class="${i === precipSlot ? "active" : ""}" aria-pressed="${i === precipSlot}">${escapeHTML(slot.shortLabel)}</button>`).join("")}`;
    box.querySelectorAll("[data-slot]").forEach(
      (b) =>
        (b.onclick = () => {
          precipSlot = +b.dataset.slot;
          updatePrecipSlots();
          content.querySelector("#pm-compare").innerHTML = "";
          precipMap?.closePopup();
          drawPrecipModel();
        }),
    );
  }
  updatePrecipSlots();
  content.querySelectorAll("[data-day-step]").forEach(
    (b) =>
      (b.onclick = () => {
        const days = modelDayOptions(PM.find((x) => x[0] === precipModel)[3], R.tz);
        precipDay = Math.max(0, Math.min(days.length - 1, precipDay + +b.dataset.dayStep));
        precipSlot = -1;
        content.querySelector("#pm-day-label").textContent = days[precipDay].label;
        content.querySelector('[data-day-step="-1"]').disabled = precipDay === 0;
        content.querySelector('[data-day-step="1"]').disabled = precipDay === days.length - 1;
        updatePrecipSlots();
        document.querySelector("#pm-compare").innerHTML = "";
        precipMap?.closePopup();
        drawPrecipModel();
      }),
  );
  content.querySelectorAll("[data-ph]").forEach(
    (b) =>
      (b.onclick = () => {
        precipHours = +b.dataset.ph;
        content.querySelectorAll("[data-ph]").forEach((x) => x.classList.toggle("active", x === b));
        document.querySelector("#pm-compare").innerHTML = "";
        precipMap?.closePopup();
        drawPrecipModel();
      }),
  );
  drawPrecipTable();
  loadLeaflet()
    .then(() => {
      const box = document.querySelector("#pm-map");
      if (!box || !window.L) return;
      const [la0, lo0, la1, lo1] = R.box;
      const bounds = L.latLngBounds([
        [la0, lo0],
        [la1, lo1],
      ]);
      precipMap = L.map(box, { scrollWheelZoom: false, zoomSnap: 0.25, zoomDelta: 0.5 }).fitBounds(bounds, {
        padding: [2, 2],
      });
      precipMap.setMinZoom(precipMap.getZoom());
      precipMap.setMaxBounds(bounds.pad(0.1));
      L.polygon(
        [
          [
            [85, -179],
            [85, 179],
            [-85, 179],
            [-85, -179],
          ],
          [
            [la0, lo0],
            [la1, lo0],
            [la1, lo1],
            [la0, lo1],
          ],
        ],
        { stroke: false, fillColor: "#071d2b", fillOpacity: 0.6, interactive: false },
      ).addTo(precipMap);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 12,
        attribution: "© OpenStreetMap",
      }).addTo(precipMap);
      placeLabels(precipMap, precipRegion === "utah" ? utah : ne, 4);
      precipMap.on("click", (e) => {
        const g = precipMap._pmGrid;
        const c = document.querySelector("#pm-compare");
        if (g) {
          const range = precipRange(),
            w = windowSums(g, range, precipProduct),
            v = w.values[nearestIdx(g, e.latlng.lat, e.latlng.lng)];
          L.popup()
            .setLatLng(e.latlng)
            .setContent(
              `${escapeHTML(PM.find((x) => x[0] === precipModel)[1])} · ${range.label}: <b>${v == null ? "–" : v.toFixed(1)}″</b>`,
            )
            .openOn(precipMap);
        }
        if (c) compareAt(e.latlng.lat, e.latlng.lng, c);
      });
      setTimeout(() => {
        precipMap.invalidateSize();
        precipMap.fitBounds(bounds, { padding: [2, 2] });
        precipMap.setMinZoom(precipMap.getZoom());
      }, 60);
      drawPrecipModel();
    })
    .catch(() => {
      const st = document.querySelector("#pm-status");
      if (st) st.textContent = "Map library unavailable right now.";
    });
}

WW.init({ base: "", active: "forecast" });
selection.utah = recallPlace("utah");
selection.ne = recallPlace("ne");
let lastAutoForecast = "";
try {
  lastAutoForecast = sessionStorage.getItem("weather:autoForecast") || "";
} catch {}
const openedWithoutForecastLink =
  !location.hash || (!!lastAutoForecast && location.hash.slice(1) === lastAutoForecast);
readHash();
render();
if (openedWithoutForecastLink) showClosestForecast(true);
refreshAllAlerts();
if (!longData) {
  getJSON(LONG_RANGE_URL + "?t=" + Math.floor(Date.now() / 600000))
    .then((d) => {
      if (!longData) longData = d;
    })
    .catch(() => {});
}
stampHeader();
