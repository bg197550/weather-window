/* The written US snow outlook (headline and a line per region), shared by update-us-snow.mjs and sync-us-snow.mjs. */
const DOW = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
const span = (dates, a, b) => (a === b ? DOW(dates[a]) : `${DOW(dates[a])}–${DOW(dates[b])}`);
const inch = (x) => `${Math.round(x)}″`;
function level(top) {
  return top >= 24 ? ["big", "Big storm"] : top >= 12 ? ["solid", "Solid snow"] : top >= 4 ? ["light", "Light snow"] : ["quiet", "Little or no snow"];
}
/* The 1–3 day stretch that holds the most snow, summed over the region's resorts. */
function peak(dates, rs) {
  const sum = dates.map((_, k) => rs.reduce((a, r) => a + (r.days?.[k] || 0), 0));
  let best = null;
  for (let a = 0; a < dates.length; a++)
    for (let b = a; b < Math.min(dates.length, a + 3); b++) {
      const s = sum.slice(a, b + 1).reduce((x, y) => x + y, 0);
      // A longer stretch must add at least a quarter more snow to win.
      if (!best || s > best.s * (b - a > best.b - best.a ? 1.25 : 1)) best = { a, b, s };
    }
  return best && best.s > 0.5 ? best : null;
}
/* regionList: [[key, name], …] in page order. */
export function outlook(dates, all, regionList) {
  const regions = regionList.map(([key, name]) => {
    const rs = all.filter((r) => r.region === key && r.days).sort((a, b) => b.total - a.total);
    if (!rs.length) return { key, name, level: "quiet", label: "No data", text: "Forecast unavailable this run.", top: [] };
    const top = rs[0].total;
    const [lv, label] = level(top);
    const pk = peak(dates, rs);
    const leaders = rs.filter((r) => r.total >= Math.max(1, top * 0.6)).slice(0, 3);
    const wet = rs.filter((r) => r.rainTotal >= 0.75).sort((a, b) => b.rainTotal - a.rainTotal);
    let text;
    if (top < 1) text = "Dry or nearly dry at the ski areas all week.";
    else {
      text = `${pk ? `Most of it falls ${span(dates, pk.a, pk.b)}. ` : ""}${leaders.map((r) => `${r.name} ${inch(r.total)}`).join(", ")} over 7 days`;
      if (rs[0].high - rs[0].low >= Math.max(6, top * 0.5)) text += ` (${rs[0].src ? "likely" : "models range"} ${inch(rs[0].low)}–${inch(rs[0].high)} at ${rs[0].name})`;
      text += ".";
    }
    if (wet.length) {
      const w = wet[0];
      const k = w.rain.indexOf(Math.max(...w.rain));
      text += ` Rain is likely too: up to ${w.rainTotal.toFixed(1)}″ at ${w.name}, heaviest ${DOW(dates[k])}.`;
    }
    return { key, name, level: lv, label, text, max: top, top: rs.slice(0, 3).map((r) => ({ name: r.name, state: r.state, total: r.total })) };
  });
  const ranked = [...regions].filter((r) => r.max >= 1).sort((a, b) => b.max - a.max);
  let headline;
  if (!ranked.length) headline = "A quiet week: little or no snow at US ski areas over the next 7 days.";
  else {
    const [a, b] = ranked;
    headline = `${a.label === "Big storm" ? "Biggest storm" : "Most snow"}: ${a.name}, up to ${inch(a.max)} at ${a.top[0].name}.`;
    if (b && b.max >= 4) headline += ` Next: ${b.name}, up to ${inch(b.max)} at ${b.top[0].name}.`;
  }
  return { headline, regions };
}
