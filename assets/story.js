/* The forecast story at the top of Insights: a short written forecast in the order a forecaster would tell it
   (summary, then each storm's timing, rounds, snow levels, water and snow, then the extended outlook), written
   from the shared snow outlook (assets/snowcore.js) so its numbers match the Snow section.
   Classic script for the browser; also loads in Node for tests (module.exports). */
const ForecastStory = (() => {
  const H = 3600000;
  const fin = Number.isFinite;
  const ft = (v) => `${(Math.round(v / 100) * 100).toLocaleString()} ft`;
  const inch = (v) => (v < 1 ? "under an inch" : `${Math.round(v)}″`);
  const range = (lo, hi) => (hi < 1 ? "under an inch" : `${Math.max(0, Math.round(lo))}–${Math.round(hi)}″`);
  const water = (v) => `${(Math.round(v * 20) / 20).toFixed(2).replace(/0$/, "")}″`;
  /* "about 0.25″" or "only a trace" (never "a trace″"). */
  const aboutWater = (v, upper) => (v < 0.05 ? `${upper ? "Only" : "only"} a trace` : `${upper ? "About" : "about"} ${water(v)}`);
  /* "up to 3″" only when the top of the range says more than "under an inch". */
  const upTo = (hi) => (Math.round(hi) > 1 ? `, up to ${inch(hi)}` : "");
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  /* "about a third" → "about 1 in 3": the odds phrases forecasters use for a scenario. */
  const ODDS = [
    [/\b(?:about |roughly |nearly )?(?:a|one)[- ]third\b/i, "about 1 in 3"],
    [/\btwo[- ]thirds\b/i, "about 2 in 3"],
    [/\b(?:about |roughly )?(?:a|one)[- ]quarter\b/i, "about 1 in 4"],
    [/\b(?:about |roughly )?half (?:of|the)\b/i, "about 1 in 2"],
    [/\b(\d{1,2})\s*(?:%|percent)(?! ?(?:ile|percentile))/i, (m) => `about ${m[1]}%`],
  ];
  /* Mountains that usually behave alike, for the "across the range" line. */
  const GROUPS = {
    utah: [
      ["the Cottonwoods", ["alta", "snowbird", "solitude", "brighton"]],
      ["the Park City side", ["park-city-mountain", "deer-valley", "canyons-resort"]],
      ["Snowbasin", ["snowbasin"]],
    ],
    ne: [
      ["southern Vermont", ["stratton-mountain", "killington"]],
      ["Stowe", ["stowe"]],
      ["Gunstock", ["gunstock"]],
    ],
  };
  const HOLIDAYS = (y) => {
    const nov1 = new Date(Date.UTC(y, 10, 1)).getUTCDay();
    const thanks = 1 + ((4 - nov1 + 7) % 7) + 21;
    return { [`${y}-11-${thanks}`]: "Thanksgiving", [`${y}-12-24`]: "Christmas Eve", [`${y}-12-25`]: "Christmas", [`${y}-12-31`]: "New Year's Eve", [`${y + 1}-01-01`]: "New Year's Day" };
  };

  function clock(o, now) {
    const zone = o.tz || "America/Denver";
    const t0 = Math.floor(Date.parse(o.built) / H) * H; // hour offsets in the outlook count from here
    const at = (h) => t0 + h * H;
    const local = (ms) => {
      const p = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "long" })
          .formatToParts(new Date(ms))
          .map((x) => [x.type, x.value]),
      );
      return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, weekday: p.weekday };
    };
    const today = local(now).date;
    const dayDiff = (d) => Math.round((Date.parse(d) - Date.parse(today)) / 86400000);
    /* "this morning", "midday today", "tonight", "Thursday afternoon", "early Friday" */
    const when = (ms) => {
      const { date, hour, weekday } = local(ms);
      const dd = dayDiff(date);
      const part = hour < 5 ? "early" : hour < 11 ? "morning" : hour < 14 ? "midday" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
      if (dd === 0) return part === "night" ? "tonight" : part === "early" ? "early this morning" : part === "midday" ? "around midday" : `this ${part}`;
      if (dd === 1 && part === "early") return "late tonight";
      const day = dd === 1 ? `tomorrow (${weekday})` : weekday;
      return part === "early" ? `early ${day}` : part === "midday" ? `${day} around midday` : `${day} ${part}`;
    };
    const dayName = (ms) => {
      const { date, weekday } = local(ms);
      const dd = dayDiff(date);
      return dd === 0 ? `today (${weekday})` : dd === 1 ? `tomorrow (${weekday})` : dd >= 7 ? dateName(ms) : weekday;
    };
    const dateName = (ms) => {
      const { date, weekday } = local(ms);
      const hol = HOLIDAYS(+date.slice(0, 4))[date];
      const md = new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
      return `${weekday.slice(0, 3)}, ${md}${hol ? ` (${hol})` : ""}`;
    };
    /* The time of day alone when it falls on the same day as ref ("around midday"), else the full phrase. */
    const whenAfter = (ms, ref) => {
      if (local(ms).date !== local(ref).date) return when(ms);
      const h = local(ms).hour;
      return h < 5 ? "early on" : h < 11 ? "in the morning" : h < 14 ? "around midday" : h < 17 ? "in the afternoon" : h < 21 ? "in the evening" : "overnight";
    };
    /* "yesterday morning's forecast", "last night's forecast", "this morning's forecast" */
    const runLabel = (ms) => {
      const { date, hour } = local(ms);
      const dd = dayDiff(date);
      const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
      if (dd === 0) return `this ${part}'s forecast`;
      if (dd === -1) return part === "evening" ? "last night's forecast" : `yesterday ${part}'s forecast`;
      return `${local(ms).weekday}'s forecast`;
    };
    return { at, when, whenAfter, dayName, dateName, local, runLabel };
  }

  /* Storms from the outlook's 6-hour blocks: wet blocks in a row, allowing one dry block (a lull) inside a storm. */
  function findStorms(o, horizonH) {
    const wet = (b) => (b.chance ?? 0) >= 0.5 && (b.liq ?? 0) >= 0.04;
    const blocks = o.blocks.filter((b) => b.a < horizonH);
    const storms = [];
    let cur = null,
      dry = 0;
    for (const b of blocks) {
      if (wet(b)) {
        if (cur && dry <= 1) {
          if (dry === 1) cur.rounds.push([b]);
          else cur.rounds[cur.rounds.length - 1].push(b);
        } else storms.push((cur = { rounds: [[b]] }));
        dry = 0;
      } else if (cur) dry++;
    }
    return storms
      .map((s) => {
        const all = s.rounds.flat();
        return { ...s, blocks: all, a: all[0].a, b: all[all.length - 1].b, liq: all.reduce((t, b) => t + (b.liq || 0), 0), peak: all.reduce((m, b) => ((b.liq || 0) > (m.liq || 0) ? b : m), all[0]) };
      })
      .filter((s) => s.liq >= 0.15);
  }
  function snowBetween(o, a, b) {
    const idx = (h) => {
      let i = 0;
      for (let j = 0; j < o.h.length; j++) if (o.h[j] <= h + 0.5) i = j;
      return i;
    };
    const i = idx(a),
      j = idx(b);
    const v = o.members
      .map((m) => (fin(m.cum[i]) && fin(m.cum[j]) ? m.cum[j] - m.cum[i] : null))
      .filter(fin)
      .sort((x, y) => x - y);
    const q = (p) => (v.length ? v[Math.min(v.length - 1, Math.max(0, Math.round((v.length - 1) * p)))] : null);
    const mid = Math.max(0, (o.mid[j] ?? 0) - (o.mid[i] ?? 0));
    return { mid, lo: Math.min(mid, q(0.1) ?? mid), hi: Math.max(mid, q(0.9) ?? mid), vals: v };
  }
  /* Scenarios from every ensemble run: low (10th percentile), most likely (the middle number), high (90th),
     the snowiest few runs, and how many runs reach a meaningful threshold above the middle. */
  function scenarios(snow) {
    const v = snow.vals || [];
    if (v.length < 10) return null;
    const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.round((v.length - 1) * p)))];
    const top = q(0.95);
    const thr = [12, 6, 3, 1].find((t) => t > snow.mid + 0.5 && v.filter((x) => x >= t).length / v.length >= 0.05) ?? null;
    const n = thr == null ? 0 : v.filter((x) => x >= thr).length;
    return { n: v.length, lo: snow.lo, mid: snow.mid, hi: snow.hi, top, thr, hits: n, share: n / v.length };
  }
  const oddsText = (share) => {
    const k = Math.round(1 / share);
    return share >= 0.45 ? "about half" : k <= 10 ? `about 1 in ${k}` : "fewer than 1 in 10";
  };

  /* What the NWS forecasters say about one storm: their scenario sentences (amounts with odds or percentiles),
     the sentence that says what decides the outcome, whether they call it uncertain, and the largest amount
     they mention (mountain amounts for a ski area, valley amounts for a town when they give both).
     Paragraphs count when they name a day the storm covers, plus a following paragraph about "this storm". */
  function nwsView(afdText, { fromMs, toMs, local, ski = false } = {}) {
    const txt = String(afdText || "").replace(/\r/g, "");
    if (!txt || !local) return null;
    const grab = (name) => {
      const m = txt.match(new RegExp(`\\n\\.${name}[^\\n]*?\\.\\.\\.([\\s\\S]*?)(?=\\n&&|\\n\\s*\\n\\.[A-Z])`, "i"));
      return m ? m[1] : "";
    };
    const body = [grab("DISCUSSION"), grab("SHORT TERM"), grab("LONG TERM")].join("\n\n");
    const paras = body
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter((p) => p.length > 40);
    const days = new Set();
    for (let t = fromMs - 6 * H; t <= toMs; t += 3 * H) days.add(local(t).weekday);
    const dayRe = new RegExp(`\\b(${[...days].join("|")})\\b`, "i");
    const keep = [];
    paras.forEach((p, i) => {
      if (dayRe.test(p)) keep.push(p);
      else if (keep.includes(paras[i - 1]) && /\b(this|the) (storm|system|event|trough|low)\b|uncertain/i.test(p) && !WEEKDAYS.some((d) => new RegExp(`\\b${d}\\b`).test(p))) keep.push(p);
    });
    if (!keep.length) return null;
    const sentences = keep.flatMap((p) => p.match(/[^.!?]+(?:\.(?!\d)|[!?])+/g) || []).map((s) => s.trim());
    const AMT = /(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*(?:inches|inch|")|(?:upwards of|up to|as much as) (\d+(?:\.\d+)?)\s*(?:inches|inch|")/gi;
    const PROB = /third|quarter|half|percent|%|percentile|solutions|scenario|members|ensemble|chance|probabilit|potential/i;
    const scen = sentences.filter((s) => /\d\s*(?:-|to|–)\s*\d+\s*(?:inches|inch|")|(?:upwards of|up to|as much as) \d+\s*(?:inches|inch|")/i.test(s) && PROB.test(s));
    // Largest amount, by zone: each amount belongs to the place named right after it ("9-12 inches in the
    // northern Utah mountains"), else to the place named in the words before it.
    const amts = { mtn: [], valley: [], any: [] };
    const MTN = /mountain|peaks|higher terrain|higher elevations|benches|summits/i,
      VAL = /valley|wasatch front|lower elevations|\bcity\b|basin/i;
    for (const sen of scen) {
      const ms = [...sen.matchAll(AMT)];
      ms.forEach((m, i) => {
        const hi = +(m[2] ?? m[3]);
        if (!fin(hi) || hi > 60) return;
        amts.any.push(hi);
        const after = sen.slice(m.index + m[0].length, ms[i + 1]?.index ?? m.index + m[0].length + 90);
        const before = sen.slice(Math.max(ms[i - 1] ? ms[i - 1].index + ms[i - 1][0].length : 0, m.index - 90), m.index);
        const z = (x) => (MTN.test(x) ? "mtn" : VAL.test(x) ? "valley" : null);
        const zone = z(after) || z(before);
        if (zone) amts[zone].push(hi);
      });
    }
    const pick = ski ? (amts.mtn.length ? amts.mtn : amts.any) : amts.valley.length ? amts.valley : amts.any;
    const zone = pick === amts.mtn ? "mountains" : pick === amts.valley ? "valleys" : "";
    const maxIn = pick.length ? Math.max(...pick) : null;
    let odds = null;
    for (const s of scen) {
      for (const [re, out] of ODDS) {
        const m = s.match(re);
        if (m) {
          odds = typeof out === "function" ? out(m) : out;
          break;
        }
      }
      if (odds) break;
    }
    // What decides it: the sentence about the track/depth/placement or model differences.
    const WHY = /\b(track|placement|position|positioning|depth|deeper|digs?|further (?:north|south|east|west)|farther (?:north|south|east|west)|glancing|depend\w*|hinge\w*|differences|key (?:question|uncertainty))\b/i;
    const why = sentences.filter((s) => WHY.test(s) && !scen.includes(s) && s.length < 320).sort((a, b) => (/glancing|track|deeper|north|south/i.test(b) ? 1 : 0) - (/glancing|track|deeper|north|south/i.test(a) ? 1 : 0))[0] || null;
    const unsure = /uncertain|low confidence|low to (?:medium|moderate)|wide range|spread|subtle differences|disagree|tricky|difficult/i.test(keep.join(" "));
    const trim = (s) => (s.length > 300 ? s.slice(0, 295).replace(/\s\S*$/, "") + "…" : s);
    // Without amounts, the sentences that give odds ("about 50% of the members have appreciable moisture")
    // or a trend ("the trend has been towards a wetter solution") still say the most.
    const ODDSY = /\b(\d{1,2})\s*(?:%|percent\b)|\b(?:a|one|two)[- ]thirds?\b|\b(?:a|one)[- ]quarter\b|\bhalf (?:of|the)\b/i;
    const view = scen.length ? scen : sentences.filter((x) => ODDSY.test(x) && /members|solutions|ensemble|guidance|models?/i.test(x) && x.length < 320).slice(0, 1);
    const trend = sentences.find((x) => /\btrend\w*\b/i.test(x) && !view.includes(x) && x.length < 320) || null;
    if (!odds)
      for (const x of view) {
        const m = x.match(ODDSY);
        if (m) {
          odds = m[1] ? `about ${m[1]}%` : ODDS.find(([re]) => re.test(m[0]))?.[1] ?? null;
          break;
        }
      }
    const quotes = [...view, ...(trend ? [trend] : [])].slice(0, 2);
    return { scen: quotes.map(trim), why: why && trim(why), unsure, maxIn, odds, zone };
  }
  const tempAt = (o, h) => {
    let best = null;
    for (let i = 0; i < o.h.length; i++) if (o.h[i] <= h + 0.5 && fin(o.temp[i])) best = o.temp[i];
    return best;
  };
  const ratioOf = (t) => (t == null ? null : t <= 10 ? 17 : t <= 15 ? 16 : t <= 20 ? 14 : t <= 24 ? 12 : t <= 28 ? 10 : t <= 32 ? 8 : 7);

  /* Snow over a time window at every mountain in a group (from the region summary's half days). */
  function groupLine(sum, section, fromMs, toMs) {
    const groups = GROUPS[section];
    if (!sum?.places || !groups) return "";
    const parts = [];
    for (const [label, ids] of groups) {
      const tot = ids
        .map((id) => sum.places[id])
        .filter((p) => p && Date.now() - Date.parse(p.built) < 6 * H)
        .map((p) => {
          const segs = p.segments.filter((s) => {
            const t0 = Math.floor(Date.parse(p.built) / H) * H;
            const a = t0 + s.a * H,
              b = t0 + s.b * H;
            return b > fromMs && a < toMs;
          });
          const mid = segs.reduce((t, s) => t + (s.mid || 0), 0),
            lo = segs.reduce((t, s) => t + (s.lo || 0), 0),
            hi = segs.reduce((t, s) => t + (s.hi || 0), 0);
          return { lo: mid - (mid - lo) * 0.6, hi: mid + (hi - mid) * 0.6 };
        });
      if (!tot.length) continue;
      const lo = Math.min(...tot.map((t) => t.lo)),
        hi = Math.max(...tot.map((t) => t.hi));
      parts.push(`${label} ${range(lo, hi)}`);
    }
    return parts.length >= 2 ? `Across the range: ${parts.join(", ")}.` : "";
  }

  /* An earlier run to compare with: the one closest to a day older than this outlook (at least 9 hours older). */
  function pickPrev(history, builtMs) {
    const age = (x) => builtMs - Date.parse(x.built);
    const ok = (history || []).filter((x) => age(x) >= 9 * H && age(x) <= 40 * H && x.segs?.length);
    return ok.sort((a, b) => Math.abs(age(a) - 24 * H) - Math.abs(age(b) - 24 * H))[0] || null;
  }
  /* Snow in a window from half-day segments: the same half days in this run and in the earlier one. */
  function segWindow(o, prev, c, fromMs, toMs) {
    const t0 = Math.floor(Date.parse(o.built) / H) * H;
    const keys = o.segments.filter((s) => t0 + s.b * H > fromMs && t0 + s.a * H < toMs).map((s) => `${s.date}${s.half}`);
    if (!keys.length) return null;
    const now = o.segments.filter((s) => keys.includes(`${s.date}${s.half}`)).reduce((t, s) => t + (s.mid || 0), 0);
    const old = prev.segs.filter(([d, h]) => keys.includes(`${d}${h}`));
    // The earlier run must cover every half day (a partial first half day in this run is fine).
    if (old.length < keys.length - 1) return null;
    return { now, old: old.reduce((t, [, , m]) => t + (m || 0), 0) };
  }
  /* "That's up from about 12″ in yesterday morning's forecast." when the change is meaningful (2″ and 25%). */
  function changeNote(o, prev, c, fromMs, toMs, short) {
    if (!prev) return "";
    const w = segWindow(o, prev, c, fromMs, toMs);
    if (!w) return "";
    const d = w.now - w.old;
    if (Math.abs(d) < 2 || Math.abs(d) < 0.25 * Math.max(w.old, w.now)) return "";
    const label = c.runLabel(Date.parse(prev.built));
    const dir = d > 0 ? "up" : "down";
    return short ? `${dir} from about ${inch(w.old)} in ${label}` : `That's ${dir} from about ${inch(w.old)} in ${label}${Math.abs(d) >= 6 ? ` — a big ${d > 0 ? "increase" : "drop"}` : ""}.`;
  }

  /* Snow quality in words from the snow-to-water ratio (shared by the story and the storm list). */
  const qualityWord = (r) => (r == null ? null : r <= 10 ? "Heavy, wet snow" : r <= 13 ? "Medium-weight snow" : "Light, dry snow");
  /* A storm over a fixed time window (the storm list's window), built from the outlook's 6-hour blocks. */
  function stormIn(o, fromMs, toMs) {
    const t0 = Date.parse(o.built);
    const ha = (fromMs - t0) / H,
      hb = (toMs - t0) / H;
    const wet = (b) => (b.chance ?? 0) >= 0.5 && (b.liq ?? 0) >= 0.04;
    const bl = o.blocks.filter((b) => b.b > ha && b.a < hb);
    if (!bl.length) return null;
    const w = bl.filter(wet).length ? bl.filter(wet) : bl;
    const rounds = [];
    let prevB = null;
    for (const b of w) {
      if (prevB != null && b.a - prevB >= 6) rounds.push([b]);
      else if (rounds.length) rounds[rounds.length - 1].push(b);
      else rounds.push([b]);
      prevB = b.b;
    }
    const all = rounds.flat();
    return {
      rounds,
      blocks: all,
      a: Math.max(all[0].a, 0),
      b: all[all.length - 1].b,
      wa: Math.max(ha, 0),
      wb: hb,
      liq: bl.reduce((t, b) => t + (b.liq || 0), 0),
      peak: all.reduce((m, b) => ((b.liq || 0) > (m.liq || 0) ? b : m), all[0]),
    };
  }
  /* Everything the storm list and the story both show for one storm, from one place. */
  function facts(o, fromMs, toMs) {
    const s = stormIn(o, fromMs, toMs);
    if (!s) return null;
    const first = s.blocks[0],
      low = s.blocks.reduce((m, b) => (fin(b.med) && (!fin(m.med) || b.med < m.med) ? b : m), first);
    const r0 = ratioOf(tempAt(o, s.a + 3)),
      rLow = ratioOf(tempAt(o, low.a + 3));
    const q0 = qualityWord(r0),
      q1 = qualityWord(rLow);
    const quality = q0 && q1 && q0 !== q1 ? `${q0.split(" snow")[0]} → ${q1.toLowerCase()}` : q0;
    return { ...s, snow: snowBetween(o, s.wa, s.wb), l0: first.med, lMin: low.med, lMinMs: Date.parse(o.built) + low.b * H, r0, rLow, quality, ratio: r0 != null ? (rLow != null && rLow !== r0 ? `${Math.min(r0, rLow)}–${Math.max(r0, rLow)}:1` : `${r0}:1`) : null };
  }
  /* The story. kinds: Insights' storm descriptions [{start, end, kind, from}] (optional);
     history: earlier runs for this mountain from the region summary, to note meaningful changes. */
  function build(o, { section = "utah", now = Date.now(), sum = null, kinds = [], afdQuote = "", afdText = "", impacts = [], history = null } = {}) {
    const c = clock(o, now);
    const prev = pickPrev(history || sum?.history?.[o.slug], Date.parse(o.built));
    const where = o.ski ? `at the summit (${o.summit.toLocaleString()} ft)` : "here";
    const elev = o.elev,
      base = o.base ?? elev;
    // Storms: the storm list's windows when Insights passes them (so both show the same storms and numbers),
    // otherwise the outlook's own wet stretches.
    const listed = kinds.filter((k) => k.win).slice(0, 6);
    const S = (listed.length ? listed.map((k) => ({ k, f: facts(o, k.win[0], k.win[1]) })) : findStorms(o, 8 * 24).slice(0, 3).map((x) => ({ k: null, f: facts(o, c.at(x.a), c.at(x.b)) })))
      .filter((x) => x.f)
      .map(({ k, f }, i) => {
        // Timing: the storm list's start and end when it gave them, so both read the same.
        const ongoing = k ? !!k.current || k.start <= now : f.a <= 1;
        const fromMs = k ? (ongoing ? now : k.start) : c.at(f.a),
          toMs = k ? k.end : c.at(f.b);
        const kind = k || kinds.find((q) => q.end > fromMs && q.start < toMs);
        // Rain storms use the official NWS water total when the storm list has one (snow storms keep the
        // outlook's water so water and snow stay consistent).
        const liq = k && fin(k.nwsLiq) && f.snow.hi < 1 && k.nwsLiq >= 0.05 ? k.nwsLiq : f.liq;
        return { ...f, liq, nwsLiq: liq !== f.liq, i, fromMs, toMs, winEnd: c.at(f.wb), kind, ongoing };
      });
    const intensity = (s) => ((s.peak.liq || 0) >= 0.3 ? "heavy" : (s.peak.liq || 0) >= 0.12 ? "steady" : "light");
    const what = (s) => (s.snow.mid >= 1 ? (o.ski ? "mountain snow" : "snow") : !fin(s.l0) || s.l0 <= base ? "snow showers" : s.l0 > elev + 250 ? "rain" : "rain and snow");

    // Summary.
    const sum1 = [];
    if (!S.length) sum1.push(`No significant storms in the next week ${where}. ${afdQuote ? "" : ""}`.trim());
    else {
      // One line per storm, in the same order and with the same amounts as the storm list below.
      // A rain storm reads as rain, not "little or nothing": snow amounts only when snow is in play.
      const amt = (n, at = "") =>
        n.snow.hi < 1
          ? n.liq >= 0.1
            ? `about ${water(n.liq)} of ${what(n) === "rain" ? "rain" : "precipitation"}${at}`
            : `little or nothing${at}`
          : n.snow.mid < 1
            ? `under an inch${at}${upTo(n.snow.hi)}`
            : `about ${inch(n.snow.mid)}${at}${n.snow.hi - n.snow.mid >= 2 ? `, up to ${inch(n.snow.hi)}` : ""}`;
      const span = (n) => {
        // Both ends as dates once either is a week out, so a span never mixes "Thursday" with "Fri, Nov 27".
        const dated = c.dayName(n.toMs).includes(",");
        const nm = (ms) => (dated ? c.dateName(ms) : c.dayName(ms));
        return nm(n.fromMs) === nm(n.toMs) ? nm(n.fromMs) : `${nm(n.fromMs)} into ${nm(n.toMs)}`;
      };
      const s = S[0];
      sum1.push(
        s.ongoing
          ? `A storm is under way with ${intensity(s)} ${what(s)} until ${c.when(s.toMs)}: ${amt(s, ` ${where}`)}.`
          : `Next up: ${intensity(s)} ${what(s)} ${span(s)}, ${amt(s, ` ${where}`)}.`,
      );
      const rest = S.slice(1).map((n) => `${span(n)} (${amt(n)})`);
      if (rest.length === 1) sum1.push(`After that: ${rest[0]}.`);
      else if (rest.length > 1) sum1.push(`After that: ${rest.slice(0, -1).join("; ")}; and ${rest.at(-1)}.`);
      // The 10-day total is on the storm card; the summary only mentions it when it moved meaningfully since about a day ago.
      const t10 = o.totals?.[10];
      const ch = changeNote(o, prev, c, now, now + 240 * H, true);
      if (t10 && ch) sum1.push(`The next 10 days add up to ${t10.mid < 1 ? "under an inch" : `about ${inch(t10.mid)}`} ${where}, ${ch}.`);
    }

    // Whole local days with no storm between two times ("Tuesday and Wednesday"), for the gap between storms.
    const dryDays = (fromMs, toMs) => {
      const hours = new Map();
      for (let t = Math.ceil(fromMs / H) * H; t < toMs; t += H) {
        const { date, weekday } = c.local(t);
        hours.set(date, { weekday, n: (hours.get(date)?.n || 0) + 1 });
      }
      const out = [...hours.values()].filter((d) => d.n >= 23).map((d) => d.weekday);
      return out.length > 2 ? `${out[0]} through ${out.at(-1)}` : out.join(" and ");
    };
    // Short term: every storm in the coming week (the first one always), each with what comes before it.
    const short = S.filter((s, i) => i === 0 || s.fromMs - now < 7 * 24 * H).map((s, i, all) => {
      const p = [];
      if (i > 0) {
        const gap = dryDays(all[i - 1].toMs, s.fromMs);
        const gw = s.kind?.gap;
        if (gap) p.push(`${gap} ${gap.includes(" ") ? "look" : "looks"} mostly dry between storms${gw && gw.inches >= 0.05 ? `, though ${gw.name} shows about ${water(gw.inches)} of water then` : ""}.`);
      }
      if (s.kind?.kind) p.push(`${cap(s.kind.kind)}${s.kind.from ? `, ${s.kind.from}` : ""}.`);
      if (s.kind?.merged) p.push(`Some models break this into two waves, but ${s.kind.merged.name} keeps precipitation going in between (about ${water(s.kind.merged.inches)}), so it's treated here as one storm.`);
      // Timing and rounds.
      if (s.rounds.length > 1) {
        const r2 = s.rounds[1];
        const lull = c.at(s.rounds[0][s.rounds[0].length - 1].b);
        p.push(`${s.ongoing ? "Snow continues" : `Precipitation arrives ${c.when(s.fromMs)}`}, heaviest ${c.whenAfter(c.at(s.peak.a), s.fromMs)}. Expect a lull ${c.whenAfter(lull, c.at(s.peak.a))} before a second round ${c.whenAfter(c.at(r2[0].a), lull)}${s.rounds.length > 2 ? ", then more bursts" : ""}. It tapers off ${c.when(s.toMs)}.`);
      } else {
        const start = s.ongoing ? "Snow continues" : `Precipitation arrives ${c.when(s.fromMs)}`;
        const peak = c.whenAfter(c.at(s.peak.a), s.fromMs);
        // Same part of the same day ("Friday around midday" twice) reads as one phrase.
        const part = (ms) => `${c.local(ms).date}${c.whenAfter(ms, ms)}`;
        const same = !s.ongoing && (peak === c.when(s.fromMs) || c.at(s.peak.a) <= s.fromMs || part(c.at(s.peak.a)) === part(s.fromMs));
        p.push(`${start}${same ? " and is heaviest early on" : `, heaviest ${peak}`}, tapering off ${c.when(s.toMs)}.`);
      }
      // Snow levels against the mountain.
      // A snow level far below the ground here isn't news: say it's all snow instead of quoting 2,700 ft.
      if (fin(s.l0) && s.l0 < base - 1000) p.push(o.ski ? "Snow levels stay well below the base, so it's all snow." : "Snow levels stay well below this elevation, so it's all snow.");
      else if (fin(s.l0)) {
        const fall = fin(s.lMin) && s.l0 - s.lMin >= 1000;
        let lvl = `Snow levels start around ${ft(s.l0)}`;
        if (o.ski && s.l0 > base + 250) lvl += s.l0 > elev - 250 ? ` — rain or mix even near the summit at first` : ` — rain or mix at the base (${base.toLocaleString()} ft) at first`;
        else if (!o.ski && s.l0 > elev + 250) lvl += ` — rain here at first`;
        lvl += fall ? ` and fall to ${ft(s.lMin)} by ${c.when(s.lMinMs)}.` : ".";
        p.push(lvl);
      }
      // Water and snow.
      const at = o.ski ? "at the summit" : "here";
      const trace = s.liq < 0.05;
      let ws =
        s.snow.hi < 1
          ? what(s) === "rain"
            ? `${aboutWater(s.liq, true)} of rain${s.nwsLiq ? " in the NWS forecast" : ""}${s.snow.hi >= 0.1 ? `, with less than an inch of snow ${at}` : ""}.`
            : `${aboutWater(s.liq, true)} of water${s.nwsLiq ? " in the NWS forecast" : ""}, and less than an inch of snow ${at}.`
          : `${aboutWater(s.liq, true)} of water${trace ? " in the middle forecast" : ""}, which works out to ${s.snow.mid < 1 ? "under an inch" : `about ${inch(s.snow.mid)}`} ${at}${Math.round(s.snow.hi) > 1 ? `, likely ${range(s.snow.lo, s.snow.hi)}` : ""}.`;
      if (s.r0 != null && s.r0 <= 10 && s.snow.mid >= 1) ws += ` It starts heavy and wet (around ${s.r0}:1), which holds totals down${s.rLow > s.r0 + 3 ? `; colder air later makes it lighter (about ${s.rLow}:1)` : ""}.`;
      else if (s.r0 != null && s.r0 >= 14 && s.snow.mid >= 1) ws += ` Cold air means light, dry snow (about ${s.r0}:1).`;
      p.push(ws);
      const ch = changeNote(o, prev, c, s.fromMs, s.toMs, false);
      if (ch) p.push(ch);
      const g = groupLine(sum, section, s.fromMs, s.toMs);
      if (g) p.push(g);

      // Scenarios, confidence, what decides it and what to watch, next to the NWS forecasters' own view.
      const notes = [];
      const snowy = s.snow.hi >= 1 || (s.snow.vals || []).some((v) => v >= 1);
      const sc = snowy ? scenarios(s.snow) : null;
      const nv = s.fromMs - now < 8 * 24 * H ? nwsView(afdText, { fromMs: s.fromMs, toMs: s.toMs, local: c.local, ski: o.ski }) : null;
      const amtS = (v) => (v < 0.5 ? "0″" : v < 1 ? "under 1″" : inch(v));
      if (sc) {
        const reach = sc.thr != null ? `; ${sc.hits} of ${sc.n} runs (${oddsText(sc.share)}) reach ${sc.thr}″ or more` : `; none of the ${sc.n} runs go much past ${inch(Math.max(1, sc.top))}`;
        notes.push({ label: "Scenarios", text: `Low ${amtS(sc.lo)}, most likely ${amtS(sc.mid)}, high ${amtS(sc.hi)} ${at} across ${sc.n} ensemble runs${reach}.` });
      }
      const top = sc ? sc.hi : s.snow.hi;
      const wide = !!sc && (sc.hi - sc.lo >= 4 || (sc.hi >= 2 && sc.hi >= 3 * Math.max(sc.mid, 0.7)) || (sc.thr != null && sc.thr >= 3 && sc.share >= 0.1));
      const big = nv?.maxIn != null && nv.maxIn >= Math.max(4, 2 * top);
      if (sc || nv) {
        const level = (nv?.unsure && (wide || big)) || (wide && big) ? "low" : nv?.unsure || wide || big ? "fair" : "good";
        const why = [];
        if (nv?.unsure) why.push("NWS forecasters call this storm uncertain");
        if (big) why.push(`their snowier scenario is well above the models here`);
        if (sc && wide) why.push(`the runs here span ${range(sc.lo, sc.hi)}`);
        else if (sc && !big) why.push(`the runs here mostly agree on ${Math.round(sc.hi) > 1 ? range(sc.lo, sc.hi) : "under an inch"}`);
        notes.push({ label: "Confidence", text: `${cap(level)}${why.length ? ` — ${why.join(", and ")}` : ""}.` });
      }
      const tr = s.kind?.trend;
      let trendDir = null;
      if (tr && fin(tr.before) && fin(tr.now) && Math.max(tr.before, tr.now) >= 0.05) {
        const d = (tr.now - tr.before) / Math.max(tr.before, 0.05);
        trendDir = d >= 0.25 ? "wetter" : d <= -0.25 ? "drier" : null;
        notes.push({ label: "Trend", text: trendDir ? `${cap(trendDir)} than yesterday's model runs (about ${water(tr.before)} → ${water(tr.now)} of water).` : `Little change from yesterday's model runs (about ${water(tr.now)} of water).` });
      }
      if (nv?.why) notes.push({ label: "What decides it", text: `“${nv.why}”` });
      if (nv?.scen?.length) notes.push({ label: "NWS forecasters", text: nv.scen.map((x) => `“${x}”`).join(" ") });
      if (big) notes.push({ label: "Heads up", text: `The NWS discussion describes up to ${nv.maxIn}″${nv.zone ? ` in the ${nv.zone}` : ""}${nv.odds ? ` (${nv.odds} odds)` : ""}, while the models at this point top out near ${inch(Math.max(1, top))}. Their discussion covers a whole region, but treat the low numbers here as the cautious case.` });
      const watch = big
        ? `Whether the next model runs shift toward NWS's snowier scenario. If they do, totals here would climb well past ${inch(Math.max(1, top))}.`
        : wide
          ? `Whether the next runs narrow the ${range(sc.lo, sc.hi)} spread.`
          : trendDir
            ? `Whether the ${trendDir} trend continues in the next runs.`
            : "";
      if (watch) notes.push({ label: "What to watch", text: watch });
      s.meta = { sc, nv, big, wide };
      const title = `${s.i === 0 ? (s.ongoing ? "Current storm" : "Next storm") : `Storm ${s.i + 1}`} · ${c.dayName(s.fromMs)}${c.dayName(s.fromMs) === c.dayName(s.toMs) ? "" : ` → ${c.dayName(s.toMs)}`}`;
      return { title, text: p.join(" "), notes };
    });

    // Headline: the stakes, when the outcome is wide open or the storm is big.
    let headline = "";
    {
      const wd = (ms) => (c.dayName(ms).includes(",") ? c.dayName(ms) : c.local(ms).weekday);
      const name = (s) => (wd(s.fromMs) === wd(s.toMs) ? `${wd(s.fromMs)}'s storm` : `${wd(s.fromMs)}–${wd(s.toMs)} storm`);
      const likely = (s) => (s.snow.mid < 1 ? "under an inch" : `about ${inch(s.snow.mid)}`);
      const h = S.find((s) => s.meta?.big) || S.find((s) => s.meta?.wide && s.meta.sc?.thr != null) || S.find((s) => s.meta && s.snow.mid >= 6);
      if (h?.meta?.big)
        headline = `${name(h)}: wide range. Most likely ${likely(h)} ${where}, but NWS forecasters see ${h.meta.nv.odds ? `${h.meta.nv.odds} odds of ` : "a chance of "}a snowier path with up to ${h.meta.nv.maxIn}″${h.meta.nv.zone ? ` in the ${h.meta.nv.zone}` : ""}.`;
      else if (h?.meta?.wide)
        headline = `${name(h)}: most likely ${likely(h)} ${where}, but ${h.meta.sc.hits} of ${h.meta.sc.n} runs (${oddsText(h.meta.sc.share)}) bring ${h.meta.sc.thr}″ or more.`;
      else if (h) headline = `${name(h)}: a significant storm, about ${inch(h.snow.mid)} ${where}${h.snow.hi - h.snow.mid >= 3 ? `, up to ${inch(h.snow.hi)}` : ""}.`;
    }

    // Extended: the quiet stretch after these storms, then what the ensemble runs show for days 8–15.
    const ext = [];
    const lastB = S.length ? Math.max(S[S.length - 1].b, S[S.length - 1].wb) : 0;
    const later = findStorms(o, 15 * 24).filter((s) => s.a > lastB + 6);
    const next = later[0];
    // Say which storm the quiet stretch follows, so it never reads as if it starts right after the first one.
    if (S.length) {
      const L = S[S.length - 1];
      const wd = (ms) => (c.dayName(ms).includes(",") ? c.dayName(ms) : c.local(ms).weekday);
      const name = wd(L.fromMs) === wd(L.toMs) ? `${wd(L.fromMs)}'s` : `the ${wd(L.fromMs)}–${wd(L.toMs)}`;
      const after = S.length > 1 ? `After ${name} storm clears ${c.when(L.toMs)}, quieter` : "Quieter";
      ext.push(next ? `${after} weather follows until about ${c.dateName(c.at(next.a))}.` : S.length > 1 ? `${after} weather follows.` : `Quieter weather follows from ${c.dayName(c.at(lastB))}.`);
    }
    const days = [];
    for (let d = Math.max(7, Math.ceil((lastB + 12) / 24)); d < 15; d++) {
      const a = d * 24,
        b = a + 24;
      const idx = (h) => {
        let i = 0;
        for (let j = 0; j < o.h.length; j++) if (o.h[j] <= h + 0.5) i = j;
        return i;
      };
      const i = idx(a),
        j = idx(b);
      const v = o.members.map((m) => (fin(m.cum[i]) && fin(m.cum[j]) ? m.cum[j] - m.cum[i] : null)).filter(fin);
      if (v.length >= 10) days.push({ d, share: v.filter((x) => x >= 2).length / v.length, n: v.length });
    }
    const best = days.sort((x, y) => y.share - x.share)[0];
    if (best && best.share >= 0.25) ext.push(`Looking further out, about ${Math.round(best.share * 10) * 10}% of the ${best.n} ensemble runs show another 2″ or more around ${c.dateName(c.at(best.d * 24 + 12))}; too far out to count on.`);
    else if (days.length) ext.push(`Further out, most ensemble runs stay mostly dry through ${c.dateName(c.at(15 * 24 - 12))}.`);

    return { headline, summary: sum1.join(" "), short, extended: ext.join(" "), impacts: (impacts || []).filter(Boolean), afdQuote };
  }
  /* ---- Recent snow: what the last storm actually left, measured at NRCS SNOTEL sites (data/snotel.json). ---- */
  const SNOTEL_NEAR = {
    alta: "766:UT:SNTL", snowbird: "766:UT:SNTL", brighton: "366:UT:SNTL", solitude: "628:UT:SNTL",
    "park-city-mountain": "814:UT:SNTL", "deer-valley": "814:UT:SNTL", "canyons-resort": "814:UT:SNTL",
    "park-city": "814:UT:SNTL", snyderville: "814:UT:SNTL", snowbasin: "332:UT:SNTL",
  };
  /* SNOTEL times are local standard time (MST in Utah). */
  const snoMs = (t) => Date.parse(t.length <= 10 ? `${t}T00:00:00-07:00` : `${t.replace(" ", "T")}:00-07:00`);
  function stationGain(st, nowMs) {
    const pts = [...(st.daily || []).map((x) => ({ ms: snoMs(x.date), depth: x.depth, swe: x.swe })), ...(st.hourly || []).map((x) => ({ ms: snoMs(x.time), depth: x.depth, swe: x.swe }))]
      .filter((x) => Number.isFinite(x.ms) && x.swe != null && x.ms <= nowMs + H && x.ms >= nowMs - 80 * H)
      .sort((a, b) => a.ms - b.ms);
    if (pts.length < 3 || nowMs - pts.at(-1).ms > 12 * H) return null;
    const last = pts.at(-1);
    const minSwe = Math.min(...pts.map((x) => x.swe));
    // The storm's start: the last reading at the low point before the snow water climbed.
    let b = -1;
    for (let i = 0; i < pts.length; i++) if (pts[i].swe <= minSwe + 0.05 && pts.slice(i + 1).some((x) => x.swe >= minSwe + 0.2)) b = i;
    if (b < 0) return null;
    const base = pts[b], after = pts.slice(b + 1);
    // Snow pillows drift with the sun, so take the median of the last few readings rather than the very last one.
    const tail = pts.slice(-6).map((x) => x.swe).sort((x, y) => x - y);
    const water = tail[Math.floor(tail.length / 2)] - base.swe;
    if (water < 0.2) return null;
    const withD = after.filter((x) => x.depth != null);
    const peak = withD.reduce((m, x) => (!m || x.depth > m.depth ? x : m), null);
    const snow = base.depth != null && peak ? Math.max(0, peak.depth - base.depth) : null;
    const startMs = (after.find((x) => x.swe >= base.swe + 0.1) || after[0]).ms;
    const endMs = peak ? peak.ms : last.ms;
    // Still snowing: depth up 2″+ over the last 3 hours of readings.
    const recent = withD.filter((x) => x.ms >= last.ms - 3 * H);
    const ongoing = recent.length > 1 && recent.at(-1).depth - Math.min(...recent.map((x) => x.depth)) >= 2;
    return { triplet: st.triplet, name: st.name || st.near, water, snow, baseMs: base.ms, startMs, endMs, ongoing };
  }
  function recap(snotel, { slug = "", tz = "America/Denver", now = Date.now() } = {}) {
    if (!snotel?.stations?.length) return null;
    const gains = snotel.stations.filter((s) => !s.stale).map((s) => stationGain(s, now)).filter(Boolean);
    if (!gains.length) return null;
    const c = clock({ tz, built: new Date(now).toISOString() }, now);
    const today = c.local(now).date;
    const dd = (ms) => Math.round((Date.parse(c.local(ms).date) - Date.parse(today)) / 86400000);
    const ongoing = gains.filter((g) => g.ongoing).length >= Math.max(2, Math.ceil(gains.length / 2));
    const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const startMs = med(gains.map((g) => g.startMs)),
      endMs = med(gains.map((g) => g.endMs));
    // Old news after two days: the recap only covers a storm that ended within the last 48 hours.
    if (!ongoing && now - endMs > 48 * H) return null;
    const st = c.local(startMs),
      en = c.local(endMs);
    // A storm that ends before dawn the next day still belongs to the day it started.
    const overnight = st.date !== en.date && en.hour < 6 && dd(endMs) - dd(startMs) === 1;
    if (overnight) en.date = st.date, en.weekday = st.weekday, en.overnight = true;
    const md = (x) => new Date(x.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const dates = st.date === en.date ? md(st) : st.date.slice(5, 7) === en.date.slice(5, 7) ? `${md(st)}–${+en.date.slice(8)}` : `${md(st)}–${md(en)}`;
    const days = st.date === en.date ? `${st.weekday}'s` : `The ${st.weekday}–${en.weekday}`;
    const ended = (() => {
      const d = dd(endMs);
      if (en.overnight) return "ended overnight";
      if (d === 0) return en.hour < 12 ? "ended this morning" : "ended this afternoon";
      if (d === -1) return en.hour < 12 ? "ended yesterday morning" : en.hour < 18 ? "ended yesterday afternoon" : "ended last night";
      return `ended ${en.weekday}`;
    })();
    const label = ongoing
      ? `Snow is still falling. Since ${st.weekday} (${md(st)}), the storm has added`
      : `${days} storm (${dates}, ${ended}) added`;
    const r1 = (x) => Math.round(x * 10) / 10;
    const rng = (a, u, f = (x) => x) => (f(Math.min(...a)) === f(Math.max(...a)) ? `${f(a[0])}${u}` : `${f(Math.min(...a))}–${f(Math.max(...a))}${u}`);
    const withSnow = gains.filter((g) => g.snow != null);
    const top = [...withSnow].sort((a, b) => b.snow - a.snow)[0];
    const parts = [];
    parts.push(
      `${label} ${withSnow.length ? `${rng(withSnow.map((g) => Math.round(g.snow)), "″")} of snow depth (${rng(gains.map((g) => r1(g.water)), "″", (x) => x.toFixed(1))} of water)` : `${rng(gains.map((g) => r1(g.water)), "″", (x) => x.toFixed(1))} of water`} at ${gains.length > 1 ? `${gains.length} SNOTEL sites` : "a SNOTEL site"} near the resorts${top && withSnow.length > 1 ? `, the most at ${top.name} (+${Math.round(top.snow)}″)` : ""}.`,
    );
    const mine = gains.find((g) => g.triplet === SNOTEL_NEAR[slug]);
    if (mine && mine !== top && mine.snow != null) parts.push(`The closest site, ${mine.name}, picked up ${Math.round(mine.snow)}″ from ${mine.water.toFixed(1)}″ of water.`);
    return { text: parts.filter(Boolean).join(" "), note: "Sensors measure settled depth, so ski-area new-snow reports usually run higher.", gains, ongoing, mine: mine?.triplet || null };
  }
  /* SNOTEL sites: lat, lon, elevation (m) — for pulling the earlier forecast at each sensor. */
  const SNOTEL_SITES = {
    "814:UT:SNTL": [40.62, -111.53, 2813], "684:UT:SNTL": [40.76, -111.63, 2312], "628:UT:SNTL": [40.66, -111.64, 2731],
    "366:UT:SNTL": [40.6, -111.58, 2667], "766:UT:SNTL": [40.57, -111.66, 2938], "332:UT:SNTL": [41.38, -111.94, 2438],
  };
  /* What fell vs. what was forecast ~a day ahead. fc: {triplet: inches of water forecast over that site's storm window}.
     afdText: the latest NWS discussion, searched for the forecasters' own explanation. */
  const AFD_WHY = /(over|under)[- ]?perform|(more|less|higher|lower|heavier|lighter) (than|snow than|precip\w* than|totals than|amounts than)( (was|were))? (expected|forecast|anticipated)|exceed\w* (expectations|forecasts?)|fell short|busted|bust\b/i;
  function verify(r, fc, afdText = "") {
    if (!r || r.ongoing || !fc) return "";
    const both = r.gains.filter((g) => Number.isFinite(fc[g.triplet]));
    if (both.length < 2) return "";
    const obs = both.reduce((t, g) => t + g.water, 0), fcs = both.reduce((t, g) => t + fc[g.triplet], 0);
    if (fcs < 0.1) return "";
    const ratio = obs / fcs;
    const avgO = (obs / both.length).toFixed(1), avgF = (fcs / both.length).toFixed(1);
    const out = [];
    const rs = both.map((g) => ({ g, r: g.water / Math.max(0.05, fc[g.triplet]) })).sort((x, y) => y.r - x.r);
    const hi = rs[0], lo = rs.at(-1);
    const site = (x) => `${x.g.name} (${x.g.water.toFixed(1)}″ vs. ${fc[x.g.triplet].toFixed(1)}″)`;
    if (ratio >= 1.25) out.push(`It came in wetter than forecast: about ${avgO}″ of water per site vs. ${avgF}″ in the model forecast a day earlier.`);
    else if (ratio <= 0.8) out.push(`It came in drier than forecast: about ${avgO}″ of water per site vs. ${avgF}″ in the model forecast a day earlier.`);
    else {
      // Close overall: point out the closest site if it missed, else the biggest single-site miss.
      const me = rs.find((x) => x.g.triplet === r.mine);
      const odd = me && (me.r >= 1.5 || me.r <= 0.6) ? me : hi.r >= 1 / lo.r ? (hi.r >= 1.5 ? hi : null) : lo.r <= 0.6 ? lo : null;
      out.push(`That was close to the model forecast a day earlier overall (about ${avgO}″ of water per site vs. ${avgF}″)${odd ? `, though ${site(odd)} ${odd.r > 1 ? "got more" : "fell short"}` : ""}.`);
    }
    if (ratio >= 1.25 && hi.r >= 1.5) out.push(`The biggest overperformer was ${site(hi)}.`);
    if (ratio <= 0.8 && lo.r <= 0.6) out.push(`The biggest shortfall was ${site(lo)}.`);
    if (ratio >= 1.25 || ratio <= 0.8 || hi.r >= 1.5 || lo.r <= 0.6) {
      const sent = String(afdText || "").replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).find((x) => AFD_WHY.test(x) && x.length < 260);
      if (sent) out.push(`NWS forecasters: “${sent.trim()}”`);
    }
    return out.join(" ");
  }
  /* Season scorecard line from data/scorecard.json (scripts/update-scorecard.mjs). */
  function scorecard(sc, { tz = "America/Denver" } = {}) {
    const st = sc?.storms || [];
    if (!st.length) return "";
    const md = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const span = (x) => (x.start === x.end ? md(x.start) : x.start.slice(5, 7) === x.end.slice(5, 7) ? `${md(x.start)}–${+x.end.slice(8)}` : `${md(x.start)}–${md(x.end)}`);
    const last = st.at(-1);
    const lastTxt = `${st.length > 1 ? "Most recent, " : "The one snow storm scored so far, "}${span(last)}: ${last.measured.toFixed(1)}″ of precipitation measured vs. ${last.forecast.toFixed(1)}″ forecast a day ahead.`;
    if (st.length < 2) return lastTxt;
    const m = st.reduce((t, x) => t + x.measured, 0), f = st.reduce((t, x) => t + x.forecast, 0);
    const within = st.filter((x) => x.forecast > 0 && Math.abs(x.measured / x.forecast - 1) <= 0.25).length;
    const pct = f > 0 ? Math.round((100 * m) / f) : null;
    const lean = pct == null ? "" : pct >= 110 ? ", so storms have been beating the forecast" : pct <= 90 ? ", so storms have been coming in under the forecast" : ", about on target";
    return `${st.length} snow storms so far this season. Measured precipitation has come to ${pct}% of the forecast made a day ahead${lean}; ${within} of ${st.length} landed within 25%. ${lastTxt}`;
  }
  function html(story, { esc, title = "Forecast story", link = "" } = {}) {
    const e = esc || ((s) => String(s));
    const notes = (n) => (n?.length ? `<ul class="ins-notes">${n.map((x) => `<li><b>${e(x.label)}:</b> ${e(x.text)}</li>`).join("")}</ul>` : "");
    return `<article class="card afd-card ins-story"><div class="ins-head"><h3>${e(title)}</h3>${link}</div>${story.headline ? `<p class="ins-headline">${e(story.headline)}</p>` : ""}${story.recap ? `<section><h4>Recent snow</h4><p>${e(story.recap)}</p></section>` : ""}<section><h4>Summary</h4><p>${e(story.summary)}</p></section>${
      story.short.length ? `<section><h4>Short term</h4>${story.short.map((s) => `<p><b>${e(s.title)}.</b> ${e(s.text)}</p>${notes(s.notes)}`).join("")}</section>` : ""
    }${story.impacts?.length ? `<section><h4>Beyond the snow</h4><ul class="ins-notes">${story.impacts.map((x) => `<li>${e(x)}</li>`).join("")}</ul></section>` : ""}${story.extended ? `<section><h4>Extended</h4><p>${e(story.extended)}</p></section>` : ""}${story.score ? `<section><h4>Season scorecard</h4><p>${e(story.score)}</p></section>` : ""}${story.afdQuote ? `<p class="ins-quote"><b>NWS forecasters:</b> “${e(story.afdQuote)}”</p>` : ""}</article>`;
  }
  return { build, html, findStorms, facts, qualityWord, recap, verify, scorecard, scenarios, nwsView, SNOTEL_SITES };
})();
if (typeof module === "object" && module.exports) module.exports = ForecastStory;
