/* NWS snow odds page: reads snow-odds.json and snow-odds/<region>-<hours>.json (scripts/update-snow-odds.mjs, data branch). */
(function () {
  const DATA = "https://raw.githubusercontent.com/bg197550/weather-window/data/";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const TZ = { utah: "America/Denver", ne: "America/New_York" };
  const VIEWS = { low: "Low", expected: "Expected", high: "High" };
  /* Dark to light in one steady climb, so amounts can be told apart by brightness alone (no red/green). */
  const STEPS = [
    [0.1, "#17365f"], [1, "#214b86"], [2, "#2f64a8"], [4, "#4a80bd"], [6, "#6b9cc9"], [8, "#93b8d3"],
    [12, "#c3cfc4"], [18, "#e9d98e"], [24, "#f7e76f"], [36, "#fff6b8"], [48, "#ffffff"],
  ];
  let region = WW.region() === "ne" ? "ne" : "utah",
    hours = 72,
    view = "expected",
    doc = null,
    grid = null,
    map = null,
    overlay = null,
    pins = null,
    fitted = null,
    ask = 0;
  const cache = {};

  const inch = (v) => (v >= 0.95 ? `${Math.round(v)}″` : v >= 0.45 ? "½″" : v >= 0.1 ? "<½″" : "0″");
  const pct = (v) => (v >= 99.5 ? ">99%" : v < 1 ? "<1%" : `${v}%`);
  const time = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", timeZone: TZ[region] });
  const name = (id) => WW.MOUNTAINS[id]?.[0] || id;
  const get = (path) =>
    fetch(`${DATA}${path}?t=${Math.floor(Date.now() / 6e5)}`, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw Error(r.status);
      return r.json();
    });

  function buttons(id, items, current, pick) {
    $(id).innerHTML = items.map(([k, label]) => `<button type="button" data-k="${k}" aria-pressed="${String(k) === String(current())}">${label}</button>`).join("");
    $(id).onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      pick(b.dataset.k);
      for (const x of $(id).children) x.setAttribute("aria-pressed", String(x.dataset.k === String(current())));
    };
  }

  function when() {
    $("so-when").textContent = `${time(doc.start)} to ${time(doc.ends[hours])} (${region === "ne" ? "Eastern" : "Mountain"}). NOAA run from ${time(doc.issued)}.`;
    const age = (Date.now() - Date.parse(doc.issued)) / 36e5;
    $("so-warn").hidden = age < 18;
    $("so-warn").textContent = `This NOAA run is ${Math.round(age)} hours old; newer data hasn't come through.`;
  }

  const here = () =>
    Object.entries(doc.places)
      .filter(([, p]) => p.region === region)
      .map(([id, p]) => ({ id, name: name(id), ...p, a: p.at[hours] }))
      .sort((x, y) => y.a.expected - x.a.expected);

  function cards() {
    $("so-cards").innerHTML = here()
      .map(
        (m) => `<article class="so-card"><header><h4>${esc(m.name)}</h4><span class="so-amt"><b>${inch(m.a.expected)}</b>${inch(m.a.low)} to ${inch(m.a.high)}</span></header><dl class="so-odds">${doc.thresholds
          .map((t) => `<div><dt>${t}″+</dt><dd>${pct(m.a.odds[t])}</dd><span class="so-bar" aria-hidden="true"><i style="width:${Math.min(100, m.a.odds[t])}%"></i></span></div>`)
          .join("")}</dl></article>`,
      )
      .join("");
  }

  const colorOf = (v) => {
    let c = null;
    for (const [from, hex] of STEPS) if (v >= from) c = hex;
    return c;
  };
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const amount = (b) => (b === 255 ? null : (b / 28) ** 2);

  function paint() {
    const { width: w, height: h } = grid,
      v = grid.vals[view];
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d"),
      img = ctx.createImageData(w, h);
    for (let i = 0; i < v.length; i++) {
      const a = amount(v[i]),
        c = a == null ? null : colorOf(a);
      if (!c) continue;
      const n = parseInt(c.slice(1), 16);
      img.data.set([n >> 16, (n >> 8) & 255, n & 255, 215], i * 4);
    }
    ctx.putImageData(img, 0, 0);
    const [s, west, n, e] = grid.bounds,
      b = L.latLngBounds([s, west], [n, e]);
    overlay?.remove();
    overlay = L.imageOverlay(cv.toDataURL(), b, { className: "so-grid", interactive: false }).addTo(map);
    if (fitted !== region) {
      // Open on the mountains rather than the whole grid, so a phone shows them at a useful size.
      // Snowbasin is 40 miles north of the rest of Utah's; including it would squeeze the others into one label.
      const pts = here().filter((m) => m.id !== "snowbasin").map((m) => [m.lat, m.lon]);
      map.setMaxBounds(b.pad(0.3));
      map.fitBounds(L.latLngBounds(pts), { padding: [44, 34], animate: false });
      fitted = region;
    }
    labels();
  }
  /* Mountain amounts printed on the map. Where labels would overlap, the snowier mountain keeps its label until you zoom in. */
  function labels() {
    if (!map || !grid) return;
    pins.clearLayers();
    const used = [];
    for (const m of here()) {
      const p = map.latLngToContainerPoint([m.lat, m.lon]),
        hw = Math.max(24, m.name.length * 3.2 + 9),
        box = [p.x - hw, p.y - 19, p.x + hw, p.y + 19];
      if (used.some((u) => box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1])) continue;
      used.push(box);
      L.marker([m.lat, m.lon], { keyboard: false, interactive: false, icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<span class="so-pin"><b>${inch(m.a[view])}</b>${esc(m.name)}</span>` }) }).addTo(pins);
    }
    $("so-maphint").textContent = `Tap anywhere for the amount there.${used.length < here().length ? " Zoom in or out to see more mountains." : ""}`;
  }
  function tap(e) {
    if (!grid) return;
    const [s, west, n, east] = grid.bounds,
      P = L.CRS.EPSG3857,
      a = P.project(L.latLng(n, west)),
      b = P.project(L.latLng(s, east)),
      q = P.project(e.latlng);
    const c = Math.floor(((q.x - a.x) / (b.x - a.x)) * grid.width),
      r = Math.floor(((a.y - q.y) / (a.y - b.y)) * grid.height);
    if (c < 0 || r < 0 || c >= grid.width || r >= grid.height) return;
    const at = (k) => amount(grid.vals[k][r * grid.width + c]);
    const html = at("expected") == null ? "No data here" : `<b>${inch(at("expected"))} expected</b>Low ${inch(at("low"))} · High ${inch(at("high"))}`;
    L.popup({ className: "so-pop", closeButton: false }).setLatLng(e.latlng).setContent(html).openOn(map);
  }
  async function drawMap() {
    $("so-maptitle").textContent = `${WW.REGIONS[region]} snowfall, ${hours} hours`;
    if (!window.L) return ($("so-maphint").textContent = "The map couldn't load. The odds above are still current.");
    if (!map) {
      // On touch screens one finger scrolls the page; two fingers move and zoom the map.
      const touch = matchMedia("(pointer: coarse)").matches;
      map = L.map("so-map", { dragging: !touch, scrollWheelZoom: false, minZoom: 6, maxZoom: 13, zoomSnap: 0.25 });
      map.setView([40.65, -111.55], 9);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: "Basemap © Esri · Snow NOAA/NWS" }).addTo(map);
      map.createPane("names").style.zIndex = 450;
      map.getPane("names").style.pointerEvents = "none";
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "names" }).addTo(map);
      pins = L.layerGroup().addTo(map);
      map.on("zoomend moveend", labels);
      map.on("click", tap);
    }
    const key = `${region}-${hours}`,
      mine = ++ask;
    try {
      const g = (cache[key] ??= await get(`snow-odds/${key}.json`));
      if (mine !== ask) return; // another region or period was picked meanwhile
      if (g.cycle !== doc.cycle) throw Error("Map and odds are from different runs");
      g.vals ??= Object.fromEntries(Object.keys(VIEWS).map((k) => [k, bytes(g[k])]));
      grid = g;
      map.closePopup();
      paint();
    } catch {
      delete cache[key];
      if (mine !== ask) return;
      grid = null;
      overlay?.remove();
      pins.clearLayers();
      $("so-maphint").textContent = "The map didn't load. Reload the page to try again.";
    }
  }
  function draw() {
    when();
    cards();
    drawMap();
  }

  buttons("so-region", Object.entries(WW.REGIONS), () => region, (k) => {
    region = k;
    WW.setRegion(k);
    if (doc) draw();
  });
  buttons("so-hours", [24, 48, 72].map((h) => [h, `${h} hours`]), () => hours, (k) => {
    hours = +k;
    if (doc) draw();
  });
  buttons("so-view", Object.entries(VIEWS), () => view, (k) => {
    view = k;
    if (grid) paint();
  });
  $("so-legend").innerHTML = STEPS.map(([from, hex]) => `<span><i style="background:${hex}"></i>${from < 1 ? ".1" : from}</span>`).join("");

  function load() {
    return get("snow-odds.json")
      .then((d) => {
        if (doc?.cycle === d.cycle) return;
        doc = d;
        for (const k of Object.keys(cache)) delete cache[k];
        draw();
      })
      .catch(() => {
        if (!doc) $("so-when").textContent = "The NOAA odds didn't load. Check your connection and reload.";
      });
  }
  load();
  setInterval(() => document.visibilityState === "visible" && load(), 15 * 60000);
})();
