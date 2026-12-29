/* US + Western Canada snow outlook page: reads data/us-snow.json (built by scripts/update-us-snow.mjs on the data branch). */
(function () {
  const URL_DATA = "https://raw.githubusercontent.com/bg197550/weather-window/data/us-snow.json";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const dow = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const md = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const inch = (x) => (x >= 0.5 ? `${Math.round(x)}″` : "0");
  /* What the forecast could range over: "3″–9″", or the source when it gives a single number. */
  const spread = (r) => (r.src === "nws" ? "NWS" : `${inch(r.low)}–${inch(r.high)}`);
  const spreadNote = (r) => (r.src === "nws" ? `National Weather Service forecast${r.nwsThrough && r.nwsThrough < data.dates[data.dates.length - 1] ? ` through ${dow(r.nwsThrough)}, then ${r.rest === "nbm" ? "NOAA's national blend" : "a model average"}` : ""}` : r.src === "range" ? `Likely range: ${spread(r)} · same forecast as the mountain's Snow forecast page${r.built ? `, built ${when(r.built)}` : ""}` : `Models: ${spread(r)}`);
  const when = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  /* Ski areas that stand in for cat-ski operators' terrain: [operators, ski area, note]. */
  const CAT = [
    ["K3 and Mustang", "Revelstoke (upper)", "Watch the upper-mountain base and new-snow totals, not the village figures."],
    ["Chatter Creek", "Kicking Horse", "Near Golden."],
    ["Skeena", "Shames Mountain", "Near Terrace. Ask Skeena which ski area they consider closest."],
    ["Skeena", "Hudson Bay Mountain", "Near Smithers. Ask Skeena which ski area they consider closest."],
    ["Flowline", "Big White", "Southern Monashees in general. Ask Flowline where they stage; that decides the better match."],
    ["Flowline", "Silver Star", "Southern Monashees in general. Ask Flowline where they stage; that decides the better match."],
    ["Baldface and Retallack", "Whitewater", "Near Nelson."],
  ];
  const catFor = (name) => [...new Set(CAT.filter((c) => c[1] === name).map((c) => c[0]))];
  let data = null,
    map = null,
    layer = null,
    period = "all";

  function head() {
    $("us-headline").textContent = data.headline;
    const d = data.dates;
    const age = (Date.now() - new Date(data.generatedAt)) / 36e5;
    $("us-meta").textContent = `${dow(d[0])} ${md(d[0])} – ${dow(d[d.length - 1])} ${md(d[d.length - 1])} · updated ${when(data.generatedAt)}${age > 18 ? " (older than usual)" : ""}`;
    if (data.warnings?.length) {
      $("us-warn").hidden = false;
      $("us-warn").textContent = data.warnings.join(" · ");
    }
  }

  /* A short paragraph on the week's biggest storm(s): where, when, and how much at the snowiest ski areas. */
  function peak(rs) {
    const sum = data.dates.map((_, k) => rs.reduce((a, r) => a + (r.days?.[k] || 0), 0));
    let best = null;
    for (let a = 0; a < sum.length; a++)
      for (let b = a; b < Math.min(sum.length, a + 3); b++) {
        const s = sum.slice(a, b + 1).reduce((x, y) => x + y, 0);
        if (!best || s > best.s * (b - a > best.b - best.a ? 1.25 : 1)) best = { a, b, s };
      }
    if (!best || best.s <= 0.5) return "";
    const d = data.dates;
    return best.a === best.b ? `on ${dow(d[best.a])}` : `${dow(d[best.a])}–${dow(d[best.b])}`;
  }
  const NO_THE = ["wcanada", "sierra", "utah", "colorado", "newengland", "newyork"];
  const place = (reg) => `${NO_THE.includes(reg.key) ? "" : "the "}<b>${esc(reg.name)}</b>`;
  function storms() {
    const ranked = data.regions
      .map((reg) => ({ reg, rs: data.resorts.filter((r) => r.region === reg.key && r.days).sort((a, b) => b.total - a.total) }))
      .filter((x) => x.rs.length && x.rs[0].total >= 1)
      .sort((a, b) => b.rs[0].total - a.rs[0].total);
    let text;
    if (!ranked.length) text = "No storms worth noting: little or no snow at ski areas over the next 7 days.";
    else {
      const [one, two] = ranked;
      const lead = one.rs[0];
      const win = peak(one.rs);
      const range = lead.high - lead.low >= 6 ? ` (${lead.src ? "likely" : "models range"} ${inch(lead.low)}–${inch(lead.high)})` : "";
      const next = one.rs.slice(1, 3).filter((r) => r.total >= lead.total * 0.6);
      const close = next.length ? `, with ${next.map((r) => `${esc(r.name)} ${inch(r.total)}`).join(" and ")} close behind` : "";
      if (lead.total >= 12)
        text = `The biggest storm hits ${place(one.reg)}${win ? `, mostly ${win}` : ""}. <b>${esc(lead.name)}</b> is in line for about <b>${inch(lead.total)}</b> of snow${range}${close}.`;
      else text = `No big storms this week. The most snow is in ${place(one.reg)}${win ? `, mostly ${win}` : ""}: about <b>${inch(lead.total)}</b> at ${esc(lead.name)}${close}.`;
      if (two && two.rs[0].total >= 12) {
        const w2 = peak(two.rs);
        text += ` A second storm brings up to <b>${inch(two.rs[0].total)}</b> to ${place(two.reg)}${w2 ? ` ${w2}` : ""}, led by ${esc(two.rs[0].name)}.`;
      }
    }
    $("us-regions").innerHTML = `<p>${text}</p>`;
  }

  function catWatch() {
    const d = data.dates;
    const rows = CAT.map(([op, name, note]) => {
      const r = data.resorts.find((x) => x.name === name && x.days);
      const rep = data.catReports?.[name];
      const cm = (v) => (v === null || v === undefined ? "–" : `${Math.round(v / 2.54)}″ <small>${Math.round(v)} cm</small>`);
      const season = rep?.seasonCm != null ? cm(rep.seasonCm) : `<span class="dim">Not reported</span>`;
      const base = rep?.seasonCm != null || rep?.baseCm != null ? cm(rep.baseCm) : "–";
      const snow = `<td class="tot">${season}</td><td>${base}</td>`;
      if (!r) return `<tr><td>${esc(op)}</td><td>${esc(name)}</td>${snow}<td colspan="3" class="dim">No forecast this run</td><td class="note">${esc(note)}</td></tr>`;
      const k = r.days.indexOf(Math.max(...r.days));
      return `<tr><td>${esc(op)}</td><td>${esc(name)}</td>${snow}<td class="tot">${inch(r.total)}</td><td>${r.days[k] >= 0.5 ? `${inch(r.days[k])} ${dow(d[k])}` : "–"}</td><td class="rng">${inch(r.low)}–${inch(r.high)}</td><td class="note">${esc(note)}</td></tr>`;
    }).join("");
    $("us-cat").innerHTML = `<thead><tr><th>Operator</th><th>Ski area to follow</th><th>Season to date</th><th>Base</th><th>Next 7 days</th><th>Biggest day</th><th>Models</th><th>Notes</th></tr></thead><tbody>${rows}</tbody>`;
  }

  const value = (r) => (period === "all" ? r.total : r.days?.[period] || 0);
  function bubbles() {
    if (layer) layer.remove();
    layer = L.layerGroup().addTo(map);
    const rs = data.resorts.filter((r) => r.days).sort((a, b) => value(a) - value(b));
    for (const r of rs) {
      const v = value(r);
      const size = Math.round(Math.min(58, 24 + Math.sqrt(v) * 5.5));
      const cls = v < 0.5 ? "zero" : v >= (period === "all" ? 24 : 10) ? "big" : "";
      const ops = catFor(r.name);
      const icon = L.divIcon({ className: "", html: `<div class="us-bub ${cls}${ops.length ? " cat" : ""}" style="width:${size}px;height:${size}px">${inch(v)}${ops.length ? '<span class="us-cattag">CAT</span>' : ""}</div>`, iconSize: [size, size] });
      const rows = data.dates.map((d, k) => `<tr><td>${dow(d)} ${md(d)}</td><td>${inch(r.days[k])}</td>${r.rain?.[k] >= 0.1 ? `<td>rain ${r.rain[k].toFixed(1)}″</td>` : "<td></td>"}</tr>`).join("");
      L.marker([r.lat, r.lon], { icon, title: `${r.name}: ${inch(v)}`, zIndexOffset: Math.round(v * 10) + (ops.length ? 2000 : 0) })
        .bindPopup(`<div class="us-pop"><b>${esc(r.name)}, ${esc(r.state)} · ${inch(r.total)} in 7 days</b>${ops.length ? `<i>Cat-ski watch: ${esc(ops.join(", "))}</i>` : ""}<table>${rows}</table><small>${spreadNote(r)}</small></div>`)
        .addTo(layer);
    }
  }
  function dayButtons() {
    const btns = [["all", "7-day total"], ...data.dates.map((d, k) => [k, `${dow(d)} ${md(d).split(" ")[1]}`])];
    $("us-days").innerHTML = btns.map(([k, l]) => `<button type="button" data-k="${k}" class="${String(k) === String(period) ? "active" : ""}" aria-pressed="${String(k) === String(period)}">${esc(l)}</button>`).join("");
    $("us-days").onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      period = b.dataset.k === "all" ? "all" : +b.dataset.k;
      dayButtons();
      bubbles();
    };
  }
  function drawMap() {
    if (!window.L) {
      $("us-map").textContent = "The map could not load.";
      return;
    }
    if (!map) {
      map = L.map("us-map", { scrollWheelZoom: false, minZoom: 3, maxZoom: 10 }).setView([43.5, -100], 4);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: "Basemap © Esri · Forecast NWS and Open-Meteo" }).addTo(map);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16 }).addTo(map);
      if (innerWidth < 760) map.setView([44, -100], 3);
    }
    dayButtons();
    bubbles();
  }

  function wpcMaps() {
    const list = data.maps || [];
    if (!list.length) {
      $("us-wpc-card").hidden = true;
      return;
    }
    let cur = list[0].id;
    const show = () => {
      const m = list.find((x) => x.id === cur);
      $("us-wpcimg").src = `${m.url}?t=${Math.floor(Date.now() / 36e5)}`;
      $("us-wpcimg").alt = `NOAA Weather Prediction Center map: ${m.group}, ${m.label}`;
      $("us-wpccap").innerHTML = `${esc(m.group)} · ${esc(m.label)} · <a href="${esc(m.url)}" target="_blank" rel="noopener">NOAA WPC</a>`;
      $("us-maptabs").innerHTML = list.map((x) => `<button type="button" data-id="${x.id}" class="${x.id === cur ? "active" : ""}" aria-pressed="${x.id === cur}">${esc(x.group)}: ${esc(x.label)}</button>`).join("");
    };
    $("us-maptabs").onclick = (e) => {
      const b = e.target.closest("button");
      if (b) {
        cur = b.dataset.id;
        show();
      }
    };
    $("us-wpcimg").onerror = () => ($("us-wpccap").textContent = "This NOAA map is not available right now.");
    show();
  }

  function wpcText() {
    const w = data.wpc;
    if (!w) {
      $("us-disc").hidden = true;
      return;
    }
    const part = (p, title) =>
      p && (p.headlines?.length || p.snow?.length)
        ? `<h4>${title}</h4><ul>${[...(p.headlines || []), ...(p.snow || []).slice(0, p.headlines?.length ? 2 : 4)].map((s) => `<li>${esc(s)}</li>`).join("")}</ul><p class="src">Issued ${esc(when(p.issued))} · <a href="${esc(p.url)}" target="_blank" rel="noopener">full discussion</a></p>`
        : "";
    $("us-wpc").innerHTML = part(w.short, "Next 2–3 days") + part(w.extended, "Days 3–7") || "<p>No discussion available.</p>";
  }

  function table() {
    const d = data.dates;
    const headRow = `<thead><tr><th>Ski area</th>${d.map((x) => `<th>${dow(x)}<br>${md(x).split(" ")[1]}</th>`).join("")}<th>7 days</th><th>Range</th></tr></thead>`;
    const body = data.regions
      .map((reg) => {
        const rs = data.resorts.filter((r) => r.region === reg.key && r.days).sort((a, b) => b.total - a.total);
        return `<tr class="reg"><th colspan="${d.length + 3}">${esc(reg.name)}</th></tr>${rs
          .map((r) => `<tr><td>${esc(r.name)}, ${esc(r.state)}${catFor(r.name).length ? ' <span class="us-cattag inline">CAT</span>' : ""}</td>${r.days.map((v) => `<td class="${v >= 6 ? "hi" : v < 0.5 ? "dim" : ""}">${inch(v)}</td>`).join("")}<td class="tot">${inch(r.total)}</td><td class="rng">${spread(r)}</td></tr>`)
          .join("")}`;
      })
      .join("");
    $("us-table").innerHTML = headRow + `<tbody>${body}</tbody>`;
    $("us-method").textContent = `${data.method} Bold gold = 6″ or more in a day. The model average uses a fixed snow-to-liquid ratio, so light, cold snow can run deeper than shown.`;
  }

  /* The outlook job sometimes skips a run, and then the Snow pages build a newer forecast in this browser. Use that copy
     here too, so a mountain never shows one total on this map and another on its own page. Nothing is downloaded. */
  function freshen() {
    if (typeof SnowCore === "undefined") return;
    const OWN = { Alta: "alta", Snowbird: "snowbird", "Park City": "park-city-mountain", "Deer Valley": "deer-valley", Snowbasin: "snowbasin", "Jay Peak": "jay-peak", Stowe: "stowe", Killington: "killington", Stratton: "stratton-mountain", Sugarloaf: "sugarloaf", "Sunday River": "sunday-river", Loon: "loon", Wachusett: "wachusett" };
    data.resorts = data.resorts.map((r) => {
      const o = OWN[r.name] && SnowCore.localCopy(OWN[r.name], r.region === "utah" ? "utah" : "ne");
      return o && !(Date.parse(r.built) >= Date.parse(o.built)) ? SnowCore.mapDays(r, o, data.dates) || r : r;
    });
  }

  async function load() {
    try {
      const r = await fetch(`${URL_DATA}?t=${Date.now()}`, { cache: "no-cache" });
      if (!r.ok) throw Error(r.status);
      data = await r.json();
      freshen();
    } catch (e) {
      $("us-headline").textContent = "The outlook isn't available yet. It's rebuilt every 6 hours; try again shortly.";
      return;
    }
    head();
    storms();
    catWatch();
    drawMap();
    wpcMaps();
    wpcText();
    table();
  }
  load();
  setInterval(() => document.visibilityState === "visible" && load(), 30 * 60 * 1000);
})();
