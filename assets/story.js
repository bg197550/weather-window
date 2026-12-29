/* The forecast story at the top of Insights: a short written forecast in the order a forecaster would tell it
   (summary, then each storm's timing, rounds, snow levels, water and snow, then the extended outlook), written
   from the shared snow outlook (assets/snowcore.js) so its numbers match the Snow section.
   Classic script for the browser; also loads in Node for tests (module.exports). */
const ForecastStory = (() => {
  const H = 3600000;
  const fin = Number.isFinite;
  const ft = (v) => (v < 50 ? "ground level" : `${(Math.round(v / 100) * 100).toLocaleString()} ft`);
  const inch = (v) => (v < 1 ? "under an inch" : `${Math.round(v)}″`);
  const range = (lo, hi) => (hi < 1 ? "under an inch" : `${Math.max(0, Math.round(lo))}–${Math.round(hi)}″`);
  const water = (v) => `${(Math.round(v * 20) / 20).toFixed(2).replace(/0$/, "")}″`;
  /* "about 0.25″" or "only a trace" (never "a trace″"). */
  const aboutWater = (v, upper) => (v < 0.05 ? `${upper ? "Only" : "only"} a trace` : `${upper ? "About" : "about"} ${water(v)}`);
  /* "up to 3″" only when the top of the range says more than "under an inch". */
  const upTo = (hi) => (Math.round(hi) > 1 ? `, up to ${inch(hi)}` : "");
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  /* ", likely 2–8″": the 10th–90th percentile of the runs, the same "likely" as every other page; nothing when that
     says no more than the single amount. */
  const likelyText = (n) => {
    const a = n.lo,
      b = n.hi;
    return Math.round(b) > 1 && Math.round(b) > Math.round(a) ? `, likely ${range(a, b)}` : "";
  };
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
      ["southern Vermont", ["stratton-mountain", "bromley", "killington"]],
      ["northern Vermont", ["stowe", "jay-peak"]],
      ["New Hampshire", ["loon", "gunstock"]],
      ["western Maine", ["sunday-river", "sugarloaf"]],
      ["southern New England", ["wachusett", "ski-sundown", "mohawk-mountain"]],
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
    // Interpolated percentiles, like every other page, so a range never reads 18″ here and 19″ there.
    const q = (p) => {
      if (!v.length) return null;
      const x = (v.length - 1) * p,
        k = Math.floor(x);
      return v[k] + (v[Math.min(k + 1, v.length - 1)] - v[k]) * (x - k);
    };
    const mid = Math.max(0, (o.mid[j] ?? 0) - (o.mid[i] ?? 0));
    // lo/hi: the 10th–90th percentile spread; p25/p75: the middle half of runs.
    return { mid, lo: Math.min(mid, q(0.1) ?? mid), hi: Math.max(mid, q(0.9) ?? mid), p25: Math.min(mid, q(0.25) ?? mid), p75: Math.max(mid, q(0.75) ?? mid), vals: v };
  }
  /* Middle water between two hours; null for outlooks saved before they carried it. */
  function waterBetween(o, a, b) {
    if (!o.water) return null;
    const at = (h) => {
      let i = 0;
      for (let j = 0; j < o.h.length; j++) if (o.h[j] <= h + 0.5) i = j;
      return o.water[i] ?? 0;
    };
    return Math.max(0, at(b) - at(a));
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
    return { n: v.length, lo: snow.lo, mid: snow.mid, hi: snow.hi, p25: snow.p25 ?? snow.lo, p75: snow.p75 ?? snow.hi, top, thr, hits: n, share: n / v.length };
  }
  const oddsText = (share) => {
    const k = Math.round(1 / share);
    return share >= 0.45 ? "about half" : k <= 10 ? `about 1 in ${k}` : "fewer than 1 in 10";
  };

  /* Sentences grouped by paragraph that apply to a time window. A sentence that names only other days ("this low ... on
     Saturday") belongs to a different storm, and so do the undated sentences that follow it in the same paragraph. */
  function forDays(paras, days) {
    const any = new RegExp(`\\b(${WEEKDAYS.join("|")})\\b`, "gi");
    return paras.flatMap((p) => {
      let mine = true;
      return (p.match(/[^.!?]+(?:\.(?!\s|$)[^.!?]*)*(?:\.(?=\s|$)|[!?])+/g) || [])
        .map((x) => x.trim())
        .filter((x) => {
          const named = x.match(any);
          if (named) mine = named.some((d) => days.has(cap(d.toLowerCase())));
          return mine;
        });
    });
  }
  const daysIn = (fromMs, toMs, local) => {
    const days = new Set();
    for (let t = fromMs - 6 * H; t <= toMs; t += 3 * H) days.add(local(t).weekday);
    return days;
  };
  /* Does the discussion use these words about the days this storm covers? (One mention of an atmospheric river
     midweek says nothing about next Monday.) Weekday names repeat after a week, so later storms never match. */
  function mentions(afdText, re, { fromMs, toMs, tz = "America/Denver", now = Date.now() } = {}) {
    if (!(toMs - now < 6.5 * 24 * H)) return false;
    const { local } = clock({ tz, built: new Date(now).toISOString() }, now);
    const days = daysIn(fromMs, toMs, local);
    const body = String(afdText || "").replace(/\r/g, "").split(/\n\.(?:AVIATION|FIRE WEATHER|MARINE)/i)[0].replace(/[\s\S]*?(?=\n\.(?:DISCUSSION|SHORT TERM|LONG TERM))/i, "");
    const paras = body.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim());
    const dayRe = new RegExp(`\\b(${[...days].join("|")})\\b`, "i");
    return forDays(paras.filter((p) => dayRe.test(p)), days).some((x) => re.test(x));
  }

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
    const days = daysIn(fromMs, toMs, local);
    const dayRe = new RegExp(`\\b(${[...days].join("|")})\\b`, "i");
    const keep = [];
    paras.forEach((p, i) => {
      if (dayRe.test(p)) keep.push(p);
      else if (keep.includes(paras[i - 1]) && /\b(this|the) (storm|system|event|trough|low)\b|uncertain/i.test(p) && !WEEKDAYS.some((d) => new RegExp(`\\b${d}\\b`).test(p))) keep.push(p);
    });
    if (!keep.length) return null;
    const sentences = forDays(keep, days);
    const AMT = /(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*(?:inches|inch|")|(?:upwards of|up to|as much as) (\d+(?:\.\d+)?)\s*(?:inches|inch|")/gi;
    const PROB = /third|quarter|half|percent|%|percentile|solutions|scenario|members|ensemble|chance|probabilit|potential/i;
    const scen = sentences.filter((s) => /\d\s*(?:-|to|–)\s*\d+\s*(?:inches|inch|")|(?:upwards of|up to|as much as) \d+\s*(?:inches|inch|")/i.test(s) && PROB.test(s));
    // Largest amount, by zone: each amount belongs to the place named right after it ("9-12 inches in the
    // northern Utah mountains"), else to the place named in the words before it.
    const amts = { mtn: [], valley: [], any: [] };
    const MTN = /mountain|peaks|higher terrain|higher elevations|benches|summits|cottonwoods|sessions/i,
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
    const whyAll = sentences.filter((s) => WHY.test(s) && !scen.includes(s) && s.length < 320).sort((a, b) => (/glancing|track|deeper|north|south/i.test(b) ? 1 : 0) - (/glancing|track|deeper|north|south/i.test(a) ? 1 : 0));
    const unsure = /uncertain|low confidence|low to (?:medium|moderate)|wide range|\bspread\b|subtle differences|disagree|tricky|difficult/i.test(sentences.join(" "));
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
    // Never quote the same sentence twice: "what decides it" skips anything already quoted.
    const why = whyAll.find((x) => !quotes.includes(x)) || null;
    // Exceedance odds ("~60% chance of exceeding 12" of snow across the Wasatch mountains ...") and blend
    // percentiles ("the minimum NBM snow total is .7" at KSLC and 6" in the mountains"): the most useful numbers
    // in a discussion, so they are read whole rather than quoted.
    const kj = sentences.join(" ");
    const NUM = `(\\.\\d+|\\d+(?:\\.\\d+)?)`;
    const probs = [];
    for (const m of kj.matchAll(new RegExp(`(?:~|about |around |roughly )?(\\d{1,3})\\s*(?:%|percent)\\s*(?:chance|probability|odds)\\s*(?:of|for)\\s*(?:exceeding|seeing|at least|more than|over|greater than|reaching)?\\s*${NUM}\\s*(?:"|″|inches|inch)([^.;]*)`, "gi"))) {
      const pct = +m[1], amt = +m[2];
      let where = (m[3].match(/\b(?:across|in|for|over|along)\s+(?:the\s+)?([^,;]+?)(?:\s+from\b|$)/i) || [])[1] || "";
      const thru = m[3].match(/from the (.+?)$/i);
      where = where.replace(/\bof snow\b/i, "").replace(/\bmountain\b/i, "mountains").replace(/\s+/g, " ").trim();
      if (thru) where = `${where} (${thru[1].replace(/\s+/g, " ").trim()})`;
      // "There is even a 25% chance of this amount across ..." repeats the last amount.
      if (fin(pct) && fin(amt) && pct <= 100) probs.push({ pct, amt, where, mtn: MTN.test(m[3]), valley: VAL.test(m[3]) && !MTN.test(m[3]) });
    }
    for (const m of kj.matchAll(/(?:~|about |around )?(\d{1,3})\s*(?:%|percent)\s*chance of this amount\s+(?:across|in|for|over)\s+(?:the\s+)?([^.;,]+)/gi)) {
      const last = probs[probs.length - 1];
      if (last) probs.push({ pct: +m[1], amt: last.amt, where: m[2].trim(), mtn: MTN.test(m[2]), valley: VAL.test(m[2]) && !MTN.test(m[2]) });
    }
    const pcts = [];
    for (const m of kj.matchAll(new RegExp(`(minimum|maximum|\\d{1,2}(?:st|nd|rd|th) percentile)[^.]*?\\bis\\s*${NUM}\\s*"\\s*at\\s*([A-Z]{3,4}|the [a-z ]+?)\\s*(?:and|with)\\s*(?:over\\s*|about\\s*)?${NUM}\\s*"\\s*in the (mountains?|benches|valleys?)`, "gi"))) {
      pcts.push({ label: /min/i.test(m[1]) ? "lowest" : /max/i.test(m[1]) ? "highest" : m[1].replace(/ percentile/i, " percentile"), valley: +m[2], at: m[3], mtn: +m[4], plus: /over/i.test(m[0].slice(m[0].lastIndexOf(m[3]))) });
    }
    // Causes forecasters name that coarse global models handle poorly.
    const causes = [];
    if (/lake[- ]effect/i.test(kj)) causes.push("lake-effect snow off the Great Salt Lake");
    if (/northwest flow|northwesterly flow|orographic|upslope/i.test(kj)) causes.push("steady northwest-flow snow wrung out by the terrain");
    if (/\bDGZ\b|dendritic|high (?:snow[- ]to[- ](?:liquid|water) )?ratios?|low density/i.test(kj)) causes.push("cold air in the snow-growth zone, which makes fluffy, high-ratio snow");
    return { scen: quotes.map(trim), why: why && trim(why), unsure, maxIn, odds, zone, probs, pcts, causes };
  }
  /* A multi-day stretch the forecasters describe as one ("The Friday-Wednesday period has the potential to be
     snowing for a majority period"), as {from, to, text} with weekday names. */
  function nwsStretch(afdText) {
    const body = String(afdText || "").replace(/\r/g, "").split(/\n\.AVIATION/i)[0].replace(/\s+/g, " ");
    const D = "(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)";
    const sen = (body.match(/[^.!?]+(?:\.(?!\d)|[!?])+/g) || []).map((x) => x.trim());
    for (const x of sen) {
      const m = x.match(new RegExp(`\\b${D}\\s*(?:-|–|through|to|into)\\s*${D}\\b`, "i"));
      if (m && /period|stretch|snowing|snowy|active|unsettled/i.test(x) && /snow|active|unsettled|wet/i.test(x) && x.length < 300) return { from: cap(m[1].toLowerCase()), to: cap(m[2].toLowerCase()), text: x.replace(/^[-*]\s*/, "") };
    }
    return null;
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
  function pickPrev(history, builtMs, v = 1) {
    const age = (x) => builtMs - Date.parse(x.built);
    const ok = (history || []).filter((x) => age(x) >= 9 * H && age(x) <= 40 * H && x.segs?.length && (x.v ?? 1) === v); // same calculation only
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
    const first = s.blocks[0];
    // Snow levels over every block with some precipitation, not just the first: warm storms often rise after they start.
    const lv = o.blocks.filter((b) => b.b > s.wa && b.a < s.wb && (b.liq ?? 0) >= 0.01 && (b.chance ?? 0) >= 0.4 && fin(b.med));
    const span = lv.length ? lv : s.blocks.filter((b) => fin(b.med));
    const lFirst = span[0] || first,
      high = span.reduce((m, b) => (b.med > m.med ? b : m), lFirst),
      after = span.filter((b) => b.a >= high.a),
      end = after.reduce((m, b) => (b.med < m.med ? b : m), high);
    // Water from the outlook's own middle water (NWS while it lasts), so water, snow and the ratio always agree.
    const snow = snowBetween(o, s.wa, s.wb);
    const w = waterBetween(o, s.wa, s.wb);
    if (w != null) s.liq = w;
    const avg = w != null && w >= 0.05 && snow.mid >= 0.5 ? Math.round(snow.mid / w) : null;
    // Snow quality from when the snow actually falls: the first and second half of the storm's water, each weighted by
    // water, scaled so the pair agrees with the storm's own snow-to-water ratio.
    const half = [[], []];
    let run = 0;
    const tot = s.blocks.reduce((t, b) => t + (b.liq || 0), 0);
    for (const b of s.blocks) {
      const r = ratioOf(tempAt(o, b.a + 3));
      if (r != null) half[run + (b.liq || 0) / 2 < tot / 2 ? 0 : 1].push([r, b.liq || 0.001]);
      run += b.liq || 0;
    }
    const wavg = (a) => (a.length ? a.reduce((t, [r, l]) => t + r * l, 0) / a.reduce((t, [, l]) => t + l, 0) : null);
    const all = wavg(half.flat()),
      k = avg != null && all ? avg / all : 1;
    const rA = wavg(half[0]) ?? all,
      rB = wavg(half[1]) ?? all;
    const r0 = rA == null ? null : Math.round(rA * k),
      rLow = rB == null ? null : Math.round(rB * k);
    const q0 = qualityWord(r0),
      q1 = qualityWord(rLow);
    // A change worth naming is 2:1 or more; less than that, or "lighter" without snow levels falling, is
    // one kind of snow, named by the storm's overall ratio.
    const turns = q0 && q1 && q0 !== q1 && Math.abs(rLow - r0) >= 2 && (rLow < r0 || high.med - end.med >= 1000);
    // Under 6″ of snow per inch of water means part of it fell as rain, which isn't a kind of snow.
    const mixed = avg != null && avg < 6;
    const quality = mixed ? "Wet snow mixed with rain" : !turns ? qualityWord(avg ?? (all == null ? null : Math.round(all))) : `${q0.split(" snow")[0]} → ${q1.toLowerCase()}`;
    return { ...s, avg, snow, l0: lFirst.med, lMax: high.med, lMaxMs: Date.parse(o.built) + Math.max(high.a, s.wa) * H, lMin: end.med, lMinMs: Date.parse(o.built) + end.b * H, r0, rLow, mixed, quality, ratio: avg != null ? `${avg}:1` : r0 != null ? (rLow != null && rLow !== r0 ? `${Math.min(r0, rLow)}–${Math.max(r0, rLow)}:1` : `${r0}:1`) : null };
  }
  /* The top of the page: what's coming, the best powder morning, how it will ski and the biggest question, from the same
     storm facts as everything below. */
  function bottomLine(o, S, { c, now, base, what, ext = [] }) {
    if (!S.length) return { lines: [], article: { headline: "No storms in the next week", summary: `No significant storms are in sight ${o.ski ? "at the summit" : "here"}.`, short: [], extended: ext.filter((x) => /^(Looking f|F)urther out/.test(x)).join(" ") } };
    const out = [];
    const at = o.ski ? "at the summit" : "here";
    const wd = (ms) => (c.dayName(ms).includes(",") ? c.dateName(ms) : c.local(ms).weekday);
    const ends = (s) => {
      const dated = c.dayName(s.toMs).includes(",");
      const nm = (ms) => (dated ? c.dateName(ms) : c.local(ms).weekday);
      return nm(s.fromMs) === nm(s.toMs) ? nm(s.fromMs) : `${nm(s.fromMs)}–${nm(s.toMs)}`;
    };
    const span = (s) => (s.ongoing ? (wd(now) === wd(s.toMs) ? "today" : `now through ${wd(s.toMs)}`) : ends(s));
    const amt = (s) => (s.snow.hi < 1 ? (s.liq >= 0.05 ? `about ${water(s.liq)} of ${what(s) === "rain" ? "rain" : "precipitation"}` : "little or nothing") : s.snow.mid < 1 ? "under an inch of snow" : `about ${inch(s.snow.mid)}`);
    const soon = S.filter((s) => s.fromMs - now < 7 * 24 * H);
    const main = soon.filter((s) => s.snow.mid >= 4 || (s.snow.hi < 1 && s.liq >= 0.4));
    const lead = main.length ? main.slice(0, 3) : S.slice(0, 1);
    const rest = S.filter((s) => !lead.includes(s));
    const snowy = lead.filter((s) => s.snow.mid >= 1);
    let t;
    if (lead.length > 1) {
      t = cap(lead.map((s) => `${amt(s)} ${span(s)}`).join(", then "));
      t += snowy.length === lead.length ? `. About ${inch(snowy.reduce((x, s) => x + s.snow.mid, 0))} in all ${at}.` : ".";
    } else {
      const s = lead[0];
      t = `${cap(amt(s))} ${at} ${span(s)}${s.snow.hi >= 1 ? likelyText(s.snow) : ""}.`;
    }
    // Lighter storms are in the day-by-day table; name the next one only when nothing bigger is coming.
    if (rest.length && !main.length) t += ` Next: ${amt(rest[0])} ${span(rest[0])}.`;
    out.push({ label: "What's coming", text: t });
    let best = null;

    if (o.ski) {
      // Fresh snow by 10 AM since the lifts closed at 4 PM the day before, for each of the next 7 mornings.
      const days = new Map();
      const t0 = Math.floor(Date.parse(o.built) / H) * H;
      const upTo = (ms) => {
        let v = 0;
        for (let j = 0; j < o.h.length; j++) if (t0 + o.h[j] * H <= ms + H / 2) v = o.mid[j] ?? v;
        return v;
      };
      for (let ms = Math.ceil(now / H) * H; ms < now + 7 * 24 * H; ms += H) {
        const l = c.local(ms);
        if (l.hour === 10) days.set(l.date, { ms, fresh: upTo(ms) - upTo(ms - 18 * H) });
      }
      const ranked = [...days.values()].filter((d) => d.fresh >= 3).sort((a, b) => b.fresh - a.fresh);
      const [a, b] = ranked;
      if (a) {
        best = a;
        const far = a.ms - now > 3 * 24 * H;
        const second = b && b.fresh >= 0.5 * a.fresh ? Math.round(b.fresh) === Math.round(a.fresh) ? ` ${wd(b.ms)} looks similar.` : ` ${wd(b.ms)} is next (${inch(b.fresh)}).` : "";
        out.push({ label: "Best powder morning", date: c.local(a.ms).date, fresh: a.fresh, text: `${cap(wd(a.ms))}, about ${inch(a.fresh)} overnight.${second}${far ? " Timing could shift." : ""}` });
      } else if (soon.some((s) => s.snow.mid >= 1)) out.push({ label: "Best powder morning", text: "None stands out yet." });

      const ski = lead.filter((s) => s.snow.mid >= 1 && s.quality);
      if (ski.length) {
        const q = ski.map((s) => {
          const wet = fin(s.lMax) && s.lMax > base + 250;
          const w = s.quality.includes("→") ? s.quality.replace(/ → /, " to ") : s.quality;
          return { s, w: w.replace(/^./, (x) => x.toLowerCase()), wet };
        });
        let line = q.every((x) => x.w === q[0].w) ? `${cap(q[0].w)}${q.length > 1 ? " in each storm" : ""}.` : `${cap(q.map((x) => `${x.w} ${span(x.s)}`).join(", then "))}.`;
        const w = q.filter((x) => x.wet);
        if (w.length) line += ` Rain or a mix is possible at the base (${base.toLocaleString()} ft).`;
        out.push({ label: "How it will ski", text: line });
      }
    }

    const open = lead.find((s) => s.meta?.offBig || s.meta?.probBig) || lead.find((s) => s.meta?.big) || lead.find((s) => s.meta?.wide);
    if (open) {
      const m = open.meta;
      let q = `How much falls ${span(open)}${m.sc && m.wide ? `: likely ${range(m.sc.lo, m.sc.hi)}` : ""}. `;
      if (m.official && m.zp) q += `NWS gives about ${m.zp.pct}% odds of ${m.zp.amt}″ or more${m.zp.where ? ` in the ${m.zp.where.replace(/^the /i, "")}` : ""}, well above the models here.`;
      else if (m.nwsBig) q += `The NWS forecast is about ${inch(m.nwsS)}, well above the models here.`;
      else if (m.offBig && m.nbm && m.nwsS != null) q += `NWS says ${m.nwsS < 1 ? "under an inch" : inch(m.nwsS)}; the National Blend's ${inch(m.nbm.snow)} is the high end.`;
      else if (m.offBig && m.nbm) q += `The National Blend, which NWS forecasts start from, has about ${inch(m.nbm.snow)}, well above the models here.`;
      else if (m.big) q += `NWS forecasters see ${m.nv.odds ? `${m.nv.odds} odds of ` : "a chance of "}up to ${m.nv.maxIn}″${m.nv.zone ? ` in the ${m.nv.zone}` : ""}.`;
      out.push({ label: "Biggest question", text: q.trim() });
    }

    /* The same facts as a short written forecast: headline, summary, a paragraph per main storm, then what's after. */
    const list = (l) => (l.length < 3 ? l.join(" and ") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
    const plainWhen = (ms) => c.when(ms).replace(/tomorrow \((\w+)\)/, "$1");
    const N = ["", "One", "Two", "Three"];
    const total = snowy.reduce((x, s) => x + s.snow.mid, 0);
    const one = lead[0];
    const headline = !main.length
      ? "A quiet stretch"
      : lead.length > 1
        ? `${N[lead.length]} storms by ${wd(lead.at(-1).toMs)}${snowy.length === lead.length ? `, about ${inch(total)} in all` : ""}`
        : one.ongoing
          ? `Storm under way, ${amt(one)} still to come`
          : `${cap(amt(one))} ${span(one)}`;
    const verb = (s, i) => (s.ongoing ? "is bringing" : i ? "brings another" : "brings");
    const nameOf = (s, i) => (i === 0 ? s.kind?.kind || "a storm" : i === 1 ? "a second storm" : "a third");
    const sums = [];
    if (main.length) sums.push(`${cap(lead.map((s, i) => `${nameOf(s, i)} ${verb(s, i)} ${i ? amt(s).replace(/^about /, "") : `${amt(s)} ${at}`} ${s.ongoing ? `through ${wd(s.toMs)}` : span(s)}`).join(", then "))}.`);
    else sums.push(`Nothing big is on the way. ${t}`);
    if (best) sums.push(`${cap(wd(best.ms))} looks like the best powder morning, with about ${inch(best.fresh)} overnight.`);
    const short = (main.length ? lead : []).map((s) => {
      const p = [];
      const wetName = s.snow.mid >= 1 ? "Snow" : what(s) === "rain" ? "Rain" : "Rain and snow";
      const start = plainWhen(s.fromMs),
        pk = plainWhen(Math.max(c.at(s.peak.a), s.fromMs)),
        end = plainWhen(s.toMs);
      p.push(`${wetName} ${s.ongoing ? "continues" : `starts ${start}`}${pk !== start && pk !== end ? `, peaks ${pk}` : ""} and tapers off ${end}.`);
      if (fin(s.lMax)) {
        const drop = s.lMax - s.lMin >= 1000 ? `, then drop to ${ft(s.lMin)}` : "";
        if (s.lMax > base + 250) p.push(`Snow levels reach about ${ft(s.lMax)}${drop}, so expect rain or a mix ${o.ski ? `at the ${base.toLocaleString()} ft base` : "here"}${drop ? " early on" : ""}.`);
        else if (s.snow.mid >= 1) p.push(o.ski ? "Snow levels stay below the base." : s.mixed ? "Snow levels hover near this elevation." : "It's cold enough for all snow.");
      }
      if (s.snow.hi >= 1) p.push(`Expect ${amt(s)} ${at}${likelyText(s.snow)}${s.quality && !s.mixed ? `: ${s.quality.replace(" → ", " turning to ").replace(/^./, (x) => x.toLowerCase())}` : s.mixed ? ", wet and mixed with rain" : ""}.`);
      else p.push(`Expect ${amt(s)}.`);
      const m = s.meta || {};
      if (m.offBig && m.nbm && !m.official && m.nwsS != null) p.push(`NWS says ${m.nwsS < 1 ? "under an inch" : inch(m.nwsS)}; the National Blend's ${inch(m.nbm.snow)} is the high end.`);
      else if (m.official && m.zp) p.push(`NWS is snowier, with about ${m.zp.pct}% odds of ${m.zp.amt}″ or more.`);
      else if (m.nwsBig) p.push(`NWS is snowier, at about ${inch(m.nwsS)}.`);
      else if (m.big && m.nv?.maxIn) p.push(`NWS sees a chance of up to ${m.nv.maxIn}″.`);
      if (s.level) p.push(`Confidence is ${s.level}.`);
      return { when: cap(span(s)), text: p.join(" "), fromMs: s.fromMs, toMs: s.toMs };
    });
    const after = [];
    const tail = rest.filter((s) => s.snow.mid >= 1 || s.liq >= 0.1);
    if (main.length && tail.length) after.push(`${cap(list(tail.map((s) => `${span(s)} (${amt(s)})`)))} could add a little more.`);
    if (S.filter((s) => s.fromMs - now < 10 * 24 * H).length >= 3 && !ext.some((x) => /mostly dry/.test(x))) after.push("The pattern stays active into next week.");
    after.push(...ext.filter((x) => /^(Looking f|F)urther out/.test(x)));
    return { lines: out, article: { headline, summary: sums.join(" "), short, extended: after.join(" ") } };
  }
  /* The story. kinds: Insights' storm descriptions [{start, end, kind, from}] (optional);
     history: earlier runs for this mountain from the region summary, to note meaningful changes. */
  function build(o, { section = "utah", now = Date.now(), sum = null, kinds = [], afdQuote = "", afdText = "", pattern = null, history = null } = {}) {
    const c = clock(o, now);
    const prev = pickPrev(history || sum?.history?.[o.slug], Date.parse(o.built), o.v ?? 1);
    const where = o.ski ? `at the summit (${o.summit.toLocaleString()} ft)` : "here";
    const elev = o.elev,
      base = o.base ?? elev;
    // Storms: the storm list's windows when Insights passes them (so both show the same storms and numbers),
    // otherwise the outlook's own wet stretches.
    // Windows that overlap describe one storm; keep them as one so the summary never names a span twice.
    const listed = [];
    for (const k of [...kinds].filter((q) => q.win).sort((a, b) => a.win[0] - b.win[0])) {
      const p = listed[listed.length - 1];
      if (p && k.win[0] < p.win[1] - 6 * H) listed[listed.length - 1] = { ...p, end: Math.max(p.end, k.end), win: [p.win[0], Math.max(p.win[1], k.win[1])], track: (k.track?.regions?.length && !p.track) ? k.track : p.track };
      else listed.push(k);
    }
    listed.splice(6);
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
    // Rate and total both count: a long storm of steady flakes that adds up to 8″ isn't "light".
    const intensity = (s) => {
      const r = s.peak.liq || 0,
        m = s.snow?.mid || 0;
      return r >= 0.3 || m >= 10 ? "heavy" : r >= 0.12 || m >= 3 ? "steady" : "light";
    };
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
            : `about ${inch(n.snow.mid)}${at}${likelyText(n.snow)}`;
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
      if (fin(s.lMax) && (s.lMax < base - 1000 || s.lMax <= 0)) {
        const peak = s.lMax > base - 2500 && s.lMax > 0 ? `peak near ${ft(s.lMax)}, ` : "stay ";
        p.push(o.ski ? `Snow levels ${peak}well below the base, so it's all snow.` : `Snow levels ${peak}well below this elevation, so it's all snow.`);
      } else if (fin(s.l0)) {
        const rise = s.lMax - s.l0 >= 300,
          fall = fin(s.lMin) && s.lMax - s.lMin >= 1000;
        let lvl = `Snow levels start around ${ft(s.l0)}`;
        if (rise) lvl += ` and rise to about ${ft(s.lMax)} ${c.when(s.lMaxMs)}`;
        const at1 = rise ? "" : " at first";
        if (o.ski && s.lMax > base + 250) lvl += s.lMax > elev - 250 ? ` — rain or mix even near the summit${at1}` : ` — rain or mix at the base (${base.toLocaleString()} ft)${at1}`;
        else if (!o.ski && s.lMax > elev + 250) lvl += ` — rain here${at1}`;
        lvl += fall ? `${rise || lvl.includes("—") ? ", then" : " and"} fall to ${ft(s.lMin)} by ${c.when(s.lMinMs)}.` : ".";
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
          : `${aboutWater(s.liq, true)} of water${trace ? " in the middle forecast" : ""}, which works out to ${s.snow.mid < 1 ? "under an inch" : `about ${inch(s.snow.mid)}`} ${at}${likelyText(s.snow)}.`;
      const word = qualityWord(s.avg ?? s.r0);
      if (s.mixed && s.snow.mid >= 1) ws += " Part of that water falls as rain, and the snow is wet.";
      else if (s.r0 != null && s.r0 <= 10 && s.snow.mid >= 1) ws += ` It starts heavy and wet, which holds totals down${s.rLow > s.r0 + 3 ? "; colder air later makes it lighter" : ""}.`;
      else if (s.quality?.includes("→") && s.rLow > s.r0 && s.snow.mid >= 1) ws += ` The snow gets lighter and drier as colder air arrives (about ${s.avg ?? s.rLow}:1 overall).`;
      else if (word && s.snow.mid >= 1) ws += /^Light/.test(word) ? ` Cold air means light, dry snow (about ${s.avg ?? s.r0}:1).` : ` ${word} (about ${s.avg ?? s.r0}:1).`;
      p.push(ws);
      const ch = changeNote(o, prev, c, s.fromMs, s.toMs, false);
      if (ch) p.push(ch);
      const g = groupLine(sum, section, s.fromMs, s.toMs);
      if (g) p.push(g);

      // Scenarios, confidence, what decides it and what to watch, next to the NWS forecasters' own view.
      const notes = [];
      const snowy = s.snow.hi >= 1 || (s.snow.vals || []).some((v) => v >= 1);
      const sc = snowy ? scenarios(s.snow) : null;
      const nv = s.toMs - now < 7 * 24 * H ? nwsView(afdText, { fromMs: s.fromMs, toMs: s.toMs, local: c.local, ski: o.ski }) : null;
      const amtS = (v) => (v < 0.5 ? "0″" : v < 1 ? "under 1″" : inch(v));
      if (sc) {
        const reach = sc.thr != null ? `. ${sc.hits} of ${sc.n} runs (${oddsText(sc.share)}) reach ${sc.thr}″ or more` : sc.top < sc.mid ? `. The NWS forecast is snowier than nearly all ${sc.n} runs, which top out near ${inch(Math.max(1, sc.top))}` : `. Few of the ${sc.n} runs go past ${inch(Math.max(1, sc.top))}`;
        const half = Math.round(sc.p75) <= 1 ? "most runs bring under an inch" : Math.round(sc.p75) > Math.round(sc.p25) ? `half the runs fall between ${range(sc.p25, sc.p75)}` : `half the runs land near ${amtS(sc.mid)}`;
        notes.push({ label: "Scenarios", text: `Most likely ${amtS(sc.mid)} ${at}; ${half}. Low end ${amtS(sc.lo)}, high end ${amtS(sc.hi)} (1 in 10 runs beyond either)${reach}.` });
      }
      const top = sc ? sc.hi : s.snow.hi;
      const wide = !!sc && (sc.hi - sc.lo >= 4 || (sc.hi >= 2 && sc.hi >= 3 * Math.max(sc.mid, 0.7)) || (sc.thr != null && sc.thr >= 3 && sc.share >= 0.1));
      // The official side: the NWS grid forecast and the National Blend of Models for this spot, and the
      // forecasters' exceedance odds for this kind of place (mountains for a ski area, valleys for a town).
      const off = s.kind?.official || {};
      const nwsS = off.nws && fin(off.nws.snow) && s.fromMs - now < 7 * 24 * H ? off.nws.snow : null;
      const nbm = off.nbm && fin(off.nbm.snow) && off.nbm.cover >= 0.8 ? off.nbm : null;
      const probs = nv?.probs || [];
      // Which of the forecasters' zones applies here. In Utah the Park City side (east of about 111.6°W) sits
      // outside both "the Cottonwoods" mountain zone and the Salt Lake Valley, and lake effect doesn't reach it.
      const backSide = section === "utah" && fin(o.lon) && o.lon > -111.6;
      const frontTown = section === "utah" && fin(o.lon) && o.lon < -111.75;
      const zp = !probs.length
        ? null
        : o.ski
          ? probs.find((q) => q.mtn && (!backSide || /park city|wasatch back|back side/i.test(q.where))) || null
          : frontTown || !fin(o.lon)
            ? probs.find((q) => q.valley) || null
            : null;
      const mid = Math.max(sc?.mid ?? s.snow.mid, 1);
      const offTop = Math.max(nwsS ?? 0, nbm?.snow ?? 0);
      const offBig = snowy && offTop >= Math.max(3, 1.75 * mid);
      const nwsBig = nwsS != null && nwsS >= Math.max(3, 1.5 * mid);
      const probBig = !!zp && zp.pct >= 40 && zp.amt >= Math.max(4, 2 * mid);
      // Who is snowier: the NWS forecast itself, or only the blend it starts from.
      // The forecasters' own odds count as the official view even when the point grid lags behind them.
      const official = nwsBig || probBig;
      const who = nwsBig ? "The official forecast" : probBig ? "NWS forecasters and the National Blend" : "The National Blend of Models (what NWS forecasts start from)";
      const nvBig = nv?.maxIn != null && nv.maxIn >= Math.max(4, 2 * top);
      const big = nvBig || offBig || probBig;
      if (nwsS != null || nbm) {
        const bits = [];
        if (nwsS != null) bits.push(`NWS forecast about ${amtS(nwsS)} for this spot${off.nws.full === false ? ` (its grid runs through ${c.when(off.nws.through)})` : ""}`);
        if (nbm) {
          const r = nbm.liq >= 0.05 ? Math.round(nbm.snow / nbm.liq) : null;
          bits.push(`the National Blend of Models, which NWS forecasts start from, about ${amtS(nbm.snow)} ${at} from ${water(nbm.liq)} of water${r && r >= 20 ? ` (fluffy snow, near ${r}:1)` : ""}`);
        }
        notes.push({ label: "Official forecast", text: `${cap(bits.join("; "))}.` });
      }
      if (probs.length || nv?.pcts?.length) {
        const bits = probs.map((q) => `about ${q.pct}% odds of ${q.amt}″ or more${q.where ? ` in the ${q.where.replace(/^the /i, "")}` : ""}`);
        for (const q of nv?.pcts || []) bits.push(`the blend's ${q.label} run has ${q.plus && q.label !== "lowest" ? "over " : ""}${q.mtn}″ in the mountains and ${q.valley}″ at ${q.at}`);
        notes.push({ label: "NWS odds", text: `${cap(bits.join("; "))}.` });
      }
      if (sc || nv) {
        const level = (nv?.unsure && (wide || big)) || (wide && big) ? "low" : nv?.unsure || wide || big ? "moderate" : "high";
        s.level = level;
        const why = [];
        if (nv?.unsure) why.push("NWS forecasters call this storm uncertain");
        if (offBig || probBig) why.push(official ? "the official forecast is far snowier than the ensemble here" : "the National Blend is far snowier than the ensemble here");
        else if (big) why.push(`their snowier scenario is well above the models here`);
        if (sc && wide) why.push(`the runs here span ${range(sc.lo, sc.hi)}`);
        else if (sc && !big) why.push(`the runs here mostly agree on ${Math.round(sc.hi) > 1 ? range(sc.lo, sc.hi) : "under an inch"}`);
        notes.push({ label: "Confidence", text: `${cap(level)}${why.length ? ` — ${why.join(", and ")}` : ""}.` });
      }
      if (s.kind?.versus) notes.push({ label: "NWS vs. models", text: s.kind.versus });
      const tr = s.kind?.trend;
      let trendDir = null;
      if (tr && fin(tr.before) && fin(tr.now) && Math.max(tr.before, tr.now) >= 0.05) {
        const d = (tr.now - tr.before) / Math.max(tr.before, 0.05);
        trendDir = d >= 0.25 ? "wetter" : d <= -0.25 ? "drier" : null;
        notes.push({ label: "Trend", text: trendDir ? `${cap(trendDir)} than yesterday's model runs (about ${water(tr.before)} → ${water(tr.now)} of water).` : `Little change from yesterday's model runs (about ${water(tr.now)} of water).` });
      }
      const ratio = s.liq >= 0.05 && s.snow.mid >= 0.5 ? Math.min(20, Math.max(6, s.snow.mid / s.liq)) : 12;
      notes.push(...trackNotes(s.kind?.track, { ratio, at, when: c.when, own: s.kind?.modelSnow }));
      if (nv?.why) notes.push({ label: "What decides it", text: `“${nv.why}”` });
      if (nv?.scen?.length) notes.push({ label: "NWS forecasters", text: nv.scen.map((x) => `“${x}”`).join(" ") });
      const causes = (nv?.causes || []).filter((x) => !(backSide && /lake-effect/.test(x)));
      // Only the blend is snowy: NWS looked at it and forecast much less.
      const blendOnly = !official && nwsS != null;
      if (offBig || probBig) {
        const lead = [];
        if (zp) lead.push(`forecasters give about ${zp.pct}% odds of ${zp.amt}″ or more${zp.where ? ` in the ${zp.where.replace(/^the /i, "")}` : ""}`);
        if (nbm && nbm.snow >= 1.5 * mid) lead.push(`the blend has about ${amtS(nbm.snow)} ${at}`);
        if (nwsBig) lead.push(`the NWS grid about ${amtS(nwsS)}`);
        const gridLags = !nwsBig && nwsS != null ? ` The NWS point forecast grid itself still says about ${amtS(nwsS)}.` : "";
        const why = causes.length
          ? ` They expect ${causes.length > 1 ? `${causes.slice(0, -1).join(", ")} and ${causes.at(-1)}` : causes[0]}. The global ensembles behind the numbers here run on 25–50 km grids that smooth out the mountains and can't resolve that, so treat the ensemble as the low end.`
          : blendOnly
            ? " The NWS forecast is much closer to the ensemble, so treat the blend as the high-end scenario."
            : " The ensemble here may be missing terrain-driven snow the forecasters expect; treat it as the low end.";
        const ens = (sc?.mid ?? s.snow.mid) < 1 ? "under an inch" : `about ${inch(sc?.mid ?? s.snow.mid)}`;
        const list = lead.length > 1 ? `${lead.slice(0, -1).join(", ")} and ${lead.at(-1)}` : lead[0] || "NWS expects much more";
        notes.push({ label: "Heads up", text: `${who} ${probBig && !nwsBig ? "run" : "runs"} far snowier than the ensemble here (${ens}): ${list}.${gridLags}${why}` });
      } else if (nvBig) notes.push({ label: "Heads up", text: `The NWS discussion describes up to ${nv.maxIn}″${nv.zone ? ` in the ${nv.zone}` : ""}${nv.odds ? ` (${nv.odds} odds)` : ""}, while the models at this point top out near ${inch(Math.max(1, top))}. Their discussion covers a whole region, but treat the low numbers here as the cautious case.` });
      const watch = offBig || probBig
        ? `Whether the next ensemble runs climb toward the ${official ? "blend and the NWS numbers" : "blend"}${blendOnly ? ", or the blend comes down to meet the NWS forecast" : ""}${(() => {
            const lake = causes.some((x) => /lake-effect/.test(x)),
              nwf = causes.some((x) => /northwest-flow/.test(x));
            return lake || nwf ? `, and how far the ${[lake && "lake effect", nwf && "northwest flow"].filter(Boolean).join(" and ")} ${lake && nwf ? "reach" : "reaches"} once the front passes` : "";
          })()}.`
        : big
        ? `Whether the next model runs shift toward NWS's snowier scenario. If they do, totals here would climb well past ${inch(Math.max(1, top))}.`
        : wide
          ? `Whether the next runs narrow the ${range(sc.lo, sc.hi)} spread.`
          : trendDir
            ? `Whether the ${trendDir} trend continues in the next runs.`
            : "";
      if (watch) notes.push({ label: "What to watch", text: watch });
      s.meta = { sc, nv, big, wide, offBig, probBig, zp, nbm, nwsS, offTop, nwsBig, official };

      const title = `${s.i === 0 ? (s.ongoing ? "Current storm" : "Next storm") : `Storm ${s.i + 1}`} · ${c.dayName(s.fromMs)}${c.dayName(s.fromMs) === c.dayName(s.toMs) ? "" : ` → ${c.dayName(s.toMs)}`}`;
      // brief: the same paragraph without the amounts and quality (the page shows those as tiles) or the other mountains.
      return { title, text: p.join(" "), brief: p.filter((x) => x !== ws && x !== g && !/^Snow levels /.test(x)).join(" "), across: g, notes, level: s.level || null, fromMs: s.fromMs, toMs: s.toMs };
    });

    // Headline: the stakes, when the outcome is wide open or the storm is big.
    let headline = "";
    {
      const wd = (ms) => (c.dayName(ms).includes(",") ? c.dayName(ms) : c.local(ms).weekday);
      const name = (s) => (wd(s.fromMs) === wd(s.toMs) ? `${wd(s.fromMs)}'s storm` : `${wd(s.fromMs)}–${wd(s.toMs)} storm`);
      const likely = (s) => (s.snow.mid < 1 ? "under an inch" : `about ${inch(s.snow.mid)}`);
      const h = S.find((s) => s.meta?.offBig || s.meta?.probBig) || S.find((s) => s.meta?.big) || S.find((s) => s.meta?.wide && s.meta.sc?.thr != null) || S.find((s) => s.meta && s.snow.mid >= 6);
      if (h?.meta?.offBig || h?.meta?.probBig) {
        const m = h.meta;
        const bits = [];
        if (m.zp) bits.push(`NWS gives about ${m.zp.pct}% odds of ${m.zp.amt}″ or more${m.zp.where ? ` in the ${m.zp.where.replace(/^the /i, "")}` : ""}`);
        if (m.nbm && m.nbm.snow >= 1.5 * Math.max(h.snow.mid, 1)) bits.push(`the blend has about ${inch(m.nbm.snow)} ${where}`);
        else if (m.nwsS != null && m.nwsS >= 1.5 * Math.max(h.snow.mid, 1)) bits.push(`the NWS grid has about ${inch(m.nwsS)} ${where}`);
        const lead = m.nwsBig ? "the official forecast runs" : m.probBig ? "NWS forecasters and the National Blend run" : "the National Blend of Models, which NWS forecasts start from, runs";
        const but = !m.nwsBig && m.nwsS != null ? `, while the NWS grid itself says about ${inch(Math.max(1, m.nwsS))}` : "";
        headline = `${name(h)}: ${lead} far snowier than the models here. ${cap(bits.join(", and "))}${but}; the ensemble's middle number is ${likely(h)}.`;
      } else if (h?.meta?.big)
        headline = `${name(h)}: wide range. Most likely ${likely(h)} ${where}, but NWS forecasters see ${h.meta.nv.odds ? `${h.meta.nv.odds} odds of ` : "a chance of "}a snowier path with up to ${h.meta.nv.maxIn}″${h.meta.nv.zone ? ` in the ${h.meta.nv.zone}` : ""}.`;
      else if (h?.meta?.wide && h.meta.sc.thr == null)
        headline = `${name(h)}: most likely ${likely(h)} ${where}, with a wide range of ${range(h.meta.sc.lo, h.meta.sc.hi)}.`;
      else if (h?.meta?.wide)
        headline = `${name(h)}: most likely ${likely(h)} ${where}, but ${h.meta.sc.hits} of ${h.meta.sc.n} runs (${oddsText(h.meta.sc.share)}) bring ${h.meta.sc.thr}″ or more.`;
      else if (h) headline = `${name(h)}: a significant storm, about ${inch(h.snow.mid)} ${where}${h.snow.hi - h.snow.mid >= 3 ? `, up to ${inch(h.snow.hi)}` : ""}.`;
    }

    // A multi-day stretch the forecasters describe as one, starting with the first storm here.
    const stretch = S.length ? nwsStretch(afdText) : null;
    if (stretch && stretch.from === c.local(S[0].fromMs).weekday && stretch.from !== stretch.to)
      sum1.splice(1, 0, `NWS forecasters see ${stretch.from} through ${stretch.to} as one long active stretch: “${stretch.text}”`);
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

    const bl = bottomLine(o, S, { c, now, base, what, ext });
    return { headline, bottom: bl.lines, article: bl.article, nwsView: sum1.find((x) => x.startsWith("NWS forecasters see")) || "", summary: sum1.join(" "), short, extended: ext.join(" "), big: bigPicture(pattern, c, S.filter((s) => s.snow.mid >= 2 || s.liq >= 0.2)), afdQuote };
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
    // A real storm leaves snow on the ground somewhere. Pillow drift or a few tenths of water with no depth
    // gain at any site isn't one, so say nothing rather than "Monday's storm added 0″".
    const depths = gains.map((g) => g.snow).filter((x) => x != null);
    if (depths.length ? Math.max(...depths) < 1 : Math.max(...gains.map((g) => g.water)) < 0.4) return null;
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
  /* ---- Storm track and model differences (only when they say something). ----
     t: { home:{lat,lon}, regions:[{name,lat,lon,liq,byModel:{}}], models:[{name,liq,top,cLat,cLon,zMin}], hrrr:{liq,cover,throughMs}|null }
     ratio: inches of snow per inch of water here, so model water reads as snow. */
  const GLOBALS = ["ECMWF", "GFS", "GEM", "ICON"];
  const mean = (a) => {
    const v = a.filter(fin);
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
  };
  const DIRS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  function centroid(regions) {
    const max = Math.max(...regions.map((r) => r.liq || 0));
    const core = regions.filter((r) => (r.liq || 0) >= 0.4 * max);
    const w = core.map((r) => r.liq * r.liq),
      tot = w.reduce((x, y) => x + y, 0) || 1;
    return { lat: core.reduce((x, r, i) => x + r.lat * w[i], 0) / tot, lon: core.reduce((x, r, i) => x + r.lon * w[i], 0) / tot };
  }
  /* own: each model's own snow and water here ({ GFS: {snow, liq} }) from the shared outlook, so its amount matches the
     Forecast range chart and the storm table; without it, the model's water × ratio. */
  function trackNotes(t, { ratio = 12, at = "here", when = null, own = null } = {}) {
    const out = [];
    if (!t?.regions?.length || !t.home) return out;
    const regs = t.regions.filter((r) => fin(r.liq)).sort((a, b) => b.liq - a.liq);
    if (!regs.length || regs[0].liq < 0.2) return out;
    const top = regs[0];
    const dist = (r) => Math.hypot(r.lat - t.home.lat, (r.lon - t.home.lon) * Math.cos((t.home.lat * Math.PI) / 180));
    const homeR = [...t.regions].filter((r) => fin(r.liq)).sort((a, b) => dist(a) - dist(b))[0];
    const c = centroid(regs);
    const dy = c.lat - t.home.lat,
      dx = (c.lon - t.home.lon) * Math.cos((t.home.lat * Math.PI) / 180);
    const off = Math.hypot(dx, dy);
    // Direction to the heaviest point itself, which matches the place named (the weighted core can sit between).
    const tx = (top.lon - t.home.lon) * Math.cos((t.home.lat * Math.PI) / 180),
      ty = top.lat - t.home.lat;
    const dir = DIRS[Math.round(((Math.atan2(tx, ty) * 180) / Math.PI + 360) / 45) % 8];
    const share = homeR.liq / top.liq;
    // The heaviest band is the same for every place in the region (points within 15% of the top amount),
    // so each page names it the same way and then says how this place compares.
    const band = regs.filter((r) => r.liq >= 0.85 * top.liq).slice(0, 3);
    const names = (list) => (list.length < 3 ? list.map((r) => r.name).join(" and ") : `${list.slice(0, -1).map((r) => r.name).join(", ")} and ${list.at(-1).name}`);
    const bLat = mean(band.map((r) => r.lat)),
      bLon = mean(band.map((r) => r.lon));
    const bx = (bLon - t.home.lon) * Math.cos((t.home.lat * Math.PI) / 180),
      by = bLat - t.home.lat;
    const bandDir = DIRS[Math.round(((Math.atan2(bx, by) * 180) / Math.PI + 360) / 45) % 8];
    const near = Math.hypot(bx, by) < 1;
    const amount = `about ${water(top.liq)} of water`;
    const gets = /^the \w*(?: \w+)*s$/i.test(homeR.name) && !/area$/i.test(homeR.name) ? "get" : "gets";
    // Heavy spots in different directions (southern Utah and Idaho) aren't one band to the "west": name each one's side.
    const far = band
      .map((r) => ({ r, x: (r.lon - t.home.lon) * Math.cos((t.home.lat * Math.PI) / 180), y: r.lat - t.home.lat }))
      .filter((q) => Math.hypot(q.x, q.y) >= 0.5)
      .map((q) => ({ ...q, deg: ((Math.atan2(q.x, q.y) * 180) / Math.PI + 360) % 360 }));
    const split = far.some((p) => far.some((q) => Math.abs(((p.deg - q.deg + 540) % 360) - 180) > 90));
    let text;
    if (split && !band.includes(homeR)) {
      const spots = far.map((q) => `${q.r.name} (${DIRS[Math.round(q.deg / 45) % 8]} of here)`);
      text = `The heaviest amounts split between ${spots.length < 3 ? spots.join(" and ") : `${spots.slice(0, -1).join(", ")} and ${spots.at(-1)}`}, ${amount}; ${homeR.name} ${gets} about ${water(homeR.liq)}${share >= 0.6 ? ", a bit less" : ""}.`;
    } else if (band.includes(homeR)) {
      const others = band.filter((r) => r !== homeR);
      text = `Aimed right at us: the heaviest band covers ${homeR.name}${others.length ? ` along with ${names(others)}` : ""} (${amount}).`;
    } else if (share >= 0.6)
      text = `The heaviest band sets up ${near ? "just " : ""}${bandDir} of here, over ${names(band)} (${amount}); ${homeR.name} ${gets} about ${water(homeR.liq)}, a bit less.`;
    else if (homeR.liq >= 0.5)
      text = `The heaviest amounts fall ${bandDir} of here, over ${names(band)} (${amount}); ${homeR.name} still ${gets} about ${water(homeR.liq)}, a solid hit.`;
    else text = `The storm's core tracks ${bandDir} of here, over ${names(band)} (${amount}); ${homeR.name} ${gets} about ${water(homeR.liq)}, a glancing blow.`;
    // Worth a line when the storm is sizable or its core misses us.
    if (top.liq >= 0.4 || share < 0.6) out.push({ label: "Track", text });
    // Models: only when they disagree here, or put the heaviest snow in different places.
    const ms = GLOBALS.map((n) => (t.models || []).find((m) => m.name === n)).filter((m) => m && fin(m.liq)).map((m) => (own?.[m.name] ? { ...m, ...own[m.name] } : m));
    if (ms.length < 2) return out;
    const byLiq = [...ms].sort((a, b) => b.liq - a.liq);
    const wet = byLiq[0],
      dry = byLiq.at(-1);
    const sn = (m) => Math.round(fin(m.snow) ? m.snow : m.liq * ratio);
    const spreadWide = wet.liq - dry.liq >= 0.15 && wet.liq >= 2 * Math.max(dry.liq, 0.05);
    const tops = new Map();
    ms.filter((m) => m.top).forEach((m) => tops.set(m.top, [...(tops.get(m.top) || []), m.name]));
    const big2 = ms.filter((m) => m.name === "ECMWF" || m.name === "GFS");
    const topsDiffer = big2.length === 2 && big2[0].top && big2[1].top && big2[0].top !== big2[1].top;
    const hr = t.hrrr && fin(t.hrrr.liq) && t.hrrr.cover >= 0.6 ? t.hrrr : null;
    const hrOff = hr && Math.abs(hr.liq - mean(ms.map((m) => m.liq))) >= 0.1;
    if (!spreadWide && !topsDiffer && !hrOff) return out;
    const p = [];
    p.push(`Here, ${ms.map((m) => `${m.name} ${sn(m) < 1 ? "under 1″" : `about ${sn(m)}″`}`).join(", ")} (${water(dry.liq)}–${water(wet.liq)} of water${ms.some((m) => fin(m.raw) && Math.abs(m.raw - m.snow) >= 1) ? `; amounts adjusted to NWS like the likely range, ${Math.round(Math.min(...ms.filter((m) => fin(m.raw)).map((m) => m.raw)))}–${Math.round(Math.max(...ms.filter((m) => fin(m.raw)).map((m) => m.raw)))}″ before that` : ""}).`);
    if (topsDiffer || tops.size > 1) {
      const groups = [...tops.entries()].sort((a, b) => b[1].length - a[1].length);
      if (groups.length >= 3) p.push(`They scatter the heaviest snow: ${groups.map(([where, names]) => `${names.join(" and ")} on ${where}`).join(", ")}, so where the band sets up is still unsettled.`);
      else if (groups.length > 1) p.push(`${groups.map(([where, names]) => `${names.join(" and ")} ${names.length > 1 ? "center" : "centers"} the heaviest on ${where}`).join("; ")}.`);
    }
    if (spreadWide || topsDiffer) {
      const why = [];
      const a = topsDiffer && !spreadWide ? big2.sort((x, y) => y.cLat - x.cLat)[0] : wet,
        b = topsDiffer && !spreadWide ? big2.find((m) => m !== a) : dry;
      const dz = fin(a.zMin) && fin(b.zMin) ? b.zMin - a.zMin : 0;
      if (spreadWide && dz >= 40) why.push(`${a.name} digs the upper-level trough about ${Math.round(dz / 10) * 10} m deeper over us, which brings colder air and more lift`);
      else if (spreadWide && dz <= -40) why.push(`${b.name} digs the trough deeper but sends its moisture elsewhere`);
      const dLat = fin(a.cLat) && fin(b.cLat) ? b.cLat - a.cLat : 0;
      if (Math.abs(dLat) >= 0.6) why.push(`${b.name} tracks the storm's core farther ${dLat > 0 ? "north" : "south"}${b.top ? ` (heaviest on ${b.top})` : ""}`);
      const zs = ms.map((m) => m.zMin).filter(fin);
      if (!why.length && zs.length >= 3 && Math.max(...zs) - Math.min(...zs) <= 30)
        why.push("every model has the upper-level trough at about the same strength, so the difference is where its band of snow sets up rather than how strong the storm is");
      if (why.length) p.push(`Why: ${why.join(", while ")}.`);
    }
    if (hr) {
      const close = [...ms].sort((x, y) => Math.abs(x.liq - hr.liq) - Math.abs(y.liq - hr.liq))[0];
      const thru = hr.cover < 0.98 && when ? ` through ${when(hr.throughMs)}` : "";
      const cmp = hr.liq > wet.liq + 0.05 ? "wetter than any global model" : hr.liq < dry.liq - 0.05 ? "drier than any global model" : `closest to ${close.name}`;
      p.push(`The high-resolution HRRR (it only runs 48 hours out) has ${sn(hr) < 1 ? "under 1″" : `about ${sn(hr)}″`}${thru}, ${cmp}.`);
    }
    out.push({ label: "Models", text: p.join(" ") });
    return out;
  }

  /* ---- Big picture: the pattern over the next 10 days, and why. ---- */
  const REGIME = {
    utah: {
      ridge: "high pressure overhead: dry, with valley inversions likely",
      trough: "a trough overhead: unsettled and colder",
      nw: "a ridge off the West Coast keeps us in northwest flow: colder, with storms dropping in from the north",
      sw: "a trough near the West Coast sends southwest flow over Utah: milder, with Pacific moisture streaming in",
      fast: "fast west flow: quick-hitting, progressive storms",
      zonal: "weak west flow: no strong storm signal",
    },
    ne: {
      ridge: "high pressure overhead: dry and quiet",
      trough: "a trough overhead: unsettled and colder",
      nw: "northwest flow: cold, dry air from Canada with passing snow showers",
      sw: "southwest flow: milder, with storms riding up from the south and west",
      fast: "fast west flow: quick-moving systems",
      zonal: "weak west flow: no strong storm signal",
    },
  };
  const JARGON = [
    [/\bpositive (?:500-hPa |mid-level |upper-level )?height anomalies\b/gi, "ridging (higher-than-normal pressure aloft)"],
    [/\bnegative (?:500-hPa |mid-level |upper-level )?height anomalies\b/gi, "troughing (lower-than-normal pressure aloft)"],
    [/\b500-hPa\b/g, "upper-level"],
    [/\bCONUS\b/g, "US"],
    [/\benhanced baroclinicity\b/gi, "strong temperature contrasts"],
    [/\bbaroclinicity\b/gi, "temperature contrast"],
    [/\bmanual height blend\b/gi, "forecast blend"],
  ];
  const plain = (x) =>
    JARGON.reduce((t, [re, r]) => t.replace(re, r), x)
      .replace(/\bUS\b/g, "U.S.")
      .replace(/((?:ridging|troughing) \([^)]*\)[^.,;]*?) are\b/gi, "$1 is")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[a-z]/, (ch) => ch.toUpperCase());
  const REGION_WORDS = {
    utah: /Great Basin|Intermountain|Rockies|Rocky Mountains|Four Corners|Utah|Wasatch|Southwest|southwestern (?:CONUS|US)|West Coast|western (?:CONUS|US)|\bthe West\b|California/i,
    ne: /Northeast|New England|Eastern Seaboard|East Coast|eastern (?:CONUS|US)|Mid-Atlantic|Great Lakes|Maritimes|\bthe East\b/i,
  };
  /* The Climate Prediction Center's 6–10 and 8–14 day reasoning for this region, in plain words. */
  function outlookLines(mrd, section = "utah") {
    const txt = String(mrd || "")
      .replace(/\r/g, "")
      .replace(/\n(?!\n)/g, " ")
      .replace(/ +/g, " ")
      .replace(/\bContiguous U\.S\. \(CONUS\)/g, "CONUS")
      .replace(/\bU\.S\./g, "US");
    const words = REGION_WORDS[section] || REGION_WORDS.utah;
    const out = [];
    for (const [label, re] of [
      ["6–10 days", /6-10 DAY OUTLOOK FOR ([A-Z]{3} \d+ - (?:[A-Z]{3} )?\d+) \d{4}([\s\S]*?)(?=8-14 DAY OUTLOOK|\bFORECASTER:|$)/],
      ["8–14 days", /8-14 DAY OUTLOOK FOR ([A-Z]{3} \d+ - (?:[A-Z]{3} )?\d+) \d{4}([\s\S]*?)(?=\bFORECASTER:|THE NEXT SET|$)/],
    ]) {
      const m = txt.match(re);
      if (!m) continue;
      const body = m[2].split(/The official (?:6-10|8-14|6 to 10|8 to 14)/i)[0];
      const sen = (body.match(/[^.!?]+(?:\.(?!\d)|[!?])+/g) || []).map((x) => x.trim()).filter((x) => x.length > 30 && x.length < 420);
      const mine = sen.filter((x) => words.test(x) && !/^[^,]*\b(Alaska|Hawaii|Mainland)\b/i.test(x));
      const precip = mine.find((x) => /precipitation/i.test(x));
      const temp = mine.find((x) => /temperature/i.test(x) && x !== precip);
      const pattern = sen.find((x) => /500-hPa|height|ridg|trough/i.test(x) && words.test(x) && x !== precip && x !== temp);
      const pick = [pattern, precip, temp].filter(Boolean).slice(0, 2);
      if (!pick.length) continue;
      const dates = m[1].replace(/([A-Z])([A-Z]+)/g, (a, b, c) => b + c.toLowerCase()).replace(" - ", "–");
      out.push({ label: `${label} (${dates})`, text: pick.map(plain).join(" ") });
    }
    return out;
  }
  /* The NWS forecasters' own sentence on where the pattern is headed. */
  function nwsPattern(afdText) {
    const txt = String(afdText || "").replace(/\r/g, "");
    const body = txt.split(/\n\.AVIATION|\n\.FIRE WEATHER|\n\.AIR QUALITY/i)[0].replace(/\s+/g, " ");
    const sen = (body.match(/[^.!?]+(?:\.(?!\d)|[!?])+/g) || []).map((x) => x.trim()).filter((x) => x.length > 40 && x.length < 320);
    const score = (x) => (/\bpattern\b/i.test(x) ? 3 : 0) + (/persist|active|progressive|amplif|blocking|stormy|unsettled|dry stretch|extended period/i.test(x) ? 2 : 0) + (/ridg|trough|flow|jet/i.test(x) ? 1 : 0);
    const best = sen.map((x, i) => ({ x, i, s: score(x) })).filter((q) => q.s >= 3).sort((a, b) => b.s - a.s || b.i - a.i)[0];
    return best ? best.x.replace(/^[-*]\s*/, "") : "";
  }
  /* pattern: { regimes:[{fromMs,toMs,cls}], troughs, ridgeDays, mrd, afd, section }; c: the story clock. */
  /* storms: this place's own storms, so the pattern never calls a stretch "dry" while the forecast above has snow in it. */
  function bigPicture(pattern, c, storms = []) {
    if (!pattern) return [];
    const out = [];
    const words = REGIME[pattern.section] || REGIME.utah;
    let rg = (pattern.regimes || []).filter((r) => words[r.cls]).map((r) => ({ ...r }));
    // A one-day blip between two longer stretches is noise in the pattern: fold it into the day before.
    for (let i = 1; i < rg.length; i++) {
      if (rg[i].toMs - rg[i].fromMs < 12 * H && i < rg.length - 1) {
        rg[i - 1].toMs = rg[i].toMs;
        rg.splice(i, 1);
        if (rg[i] && rg[i - 1].cls === rg[i].cls) (rg[i - 1].toMs = rg[i].toMs), rg.splice(i, 1);
        i--;
      }
    }
    rg = rg.slice(0, 4);
    if (rg.length) {
      const nm = (ms) => (c.dayName(ms).includes(",") ? c.dateName(ms) : c.local(ms).weekday.slice(0, 3));
      let wetRidge = false;
      const parts = rg.map((r, i) => {
        const a = nm(r.fromMs),
          b = nm(r.toMs);
        const when = i === 0 ? `Through ${b}` : a === b ? a : `${a}–${b}`;
        const stormy = r.cls === "ridge" && storms.filter((s) => s.fromMs < r.toMs + 12 * H && s.toMs > r.fromMs);
        if (stormy && stormy.length) {
          wetRidge = true;
          const days = stormy.map((s) => (nm(s.fromMs) === nm(s.toMs) ? nm(s.fromMs) : `${nm(s.fromMs)}–${nm(s.toMs)}`));
          return `${when}: high pressure aloft nearby, dry between storms; it doesn't block the ${days.join(" or ")} storm${days.length > 1 ? "s" : ""}`;
        }
        return `${when}: ${words[r.cls]}`;
      });
      let tail = "";
      if ((pattern.troughs || 0) >= 3) tail = ` Progressive overall: about ${pattern.troughs} troughs come through in 10 days, roughly one every ${Math.max(2, Math.round(10 / pattern.troughs))} days.`;
      else if ((pattern.ridgeDays || 0) >= 5 && !wetRidge) tail = ` A drier stretch overall: high pressure holds about ${pattern.ridgeDays} of the next 10 days.`;
      out.push({ label: "Next 10 days", text: `${parts.join(". ")}.${tail}` });
    }
    for (const l of outlookLines(pattern.mrd, pattern.section)) out.push({ label: `Climate Prediction Center, ${l.label}`, text: l.text });
    const nws = nwsPattern(pattern.afd);
    if (nws) out.push({ label: "NWS forecasters", text: `“${nws}”` });
    return out;
  }

  function html(story, { esc, title = "Forecast story", link = "" } = {}) {
    const e = esc || ((s) => String(s));
    const notes = (n) => (n?.length ? `<ul class="ins-notes">${n.map((x) => `<li><b>${e(x.label)}:</b> ${e(x.text)}</li>`).join("")}</ul>` : "");
    return `<article class="card afd-card ins-story"><div class="ins-head"><h3>${e(title)}</h3>${link}</div>${
      story.bottom?.length ? `<section class="ins-bottom"><h4>Bottom line</h4><ul>${story.bottom.map((x) => `<li><b>${e(x.label)}:</b> ${e(x.text)}</li>`).join("")}</ul></section>` : ""
    }${story.recap ? `<section><h4>Recent snow</h4><p>${e(story.recap)}</p></section>` : ""}${story.bottom?.length ? (story.nwsView ? `<section><p>${e(story.nwsView)}</p></section>` : "") : `<section><h4>Summary</h4><p>${e(story.summary)}</p></section>`}${
      story.short.length ? `<section><h4>Short term</h4>${story.short.map((s) => `<p><b>${e(s.title)}.</b> ${e(s.text)}</p>${notes(s.notes)}`).join("")}</section>` : ""
    }${story.extended ? `<section><h4>Extended</h4><p>${e(story.extended)}</p></section>` : ""}${story.big?.length ? `<section><h4>Big picture</h4>${notes(story.big)}</section>` : ""}${story.score ? `<section><h4>Season scorecard</h4><p>${e(story.score)}</p></section>` : ""}${story.afdQuote ? `<p class="ins-quote"><b>NWS forecasters:</b> “${e(story.afdQuote)}”</p>` : ""}</article>`;
  }
  return { mentions, build, html, findStorms, facts, qualityWord, recap, verify, scorecard, scenarios, nwsView, nwsStretch, trackNotes, outlookLines, nwsPattern, bigPicture, SNOTEL_SITES };
})();
if (typeof module === "object" && module.exports) module.exports = ForecastStory;
