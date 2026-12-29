import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const Story = require("../assets/story.js");

/* A two-storm outlook: hour offsets from a build time of Tue 6am in Denver. */
function outlook() {
  const built = "2026-11-17T13:00:00.000Z";
  const n = 15 * 24 + 1;
  const h = Array.from({ length: n }, (_, k) => k);
  const wet = (k) => (k >= 5 && k < 23) || (k >= 72 && k < 102);
  const mid = [];
  let tot = 0;
  for (let k = 0; k < n; k++) mid.push((tot += k && wet(k) ? 0.6 : 0));
  const members = Array.from({ length: 20 }, (_, m) => ({ cum: mid.map((v) => v * (0.6 + m * 0.04)) }));
  const blocks = [];
  for (let a = 0; a < n - 6; a += 6) blocks.push({ a, b: a + 6, chance: wet(a + 1) ? 0.9 : 0.1, liq: wet(a + 1) ? 0.25 : 0, med: a < 12 ? 8500 : 5000, type: "snow" });
  return { name: "Alta", ski: true, base: 8530, summit: 10550, elev: 10550, tz: "America/Denver", built, times: h.map(() => "2026-11-17T06:00"), h, mid, members, temp: h.map((k) => (k < 12 ? 31 : 18)), blocks, segments: [] };
}
test("story tells timing, falling snow levels, water and snow, and the next storm", () => {
  const st = Story.build(outlook(), { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") });
  assert.match(st.summary, /^Next up: \w+ mountain snow today \(Tuesday\) into tomorrow \(Wednesday\), about \d+″ at the summit/);
  assert.match(st.short[0].text, /Snow levels start around 8,500 ft and fall to 5,000 ft/);
  assert.match(st.summary, /After that: Friday into Saturday \(about \d+″/);
  assert.equal(st.short.length, 2); // every storm in the coming week gets its own paragraph
  assert.match(st.short[1].title, /^Storm 2 · Friday → Saturday/);
  assert.match(st.short[1].text, /^Thursday looks mostly dry between storms\./);
  assert.match(st.extended, /^After the Friday–Saturday storm clears Saturday/); // the quiet stretch names the storm it follows
  assert.doesNotMatch(st.short[0].text, /rain or mix/); // 8,500 ft snow level vs an 8,530 ft base: snow
  assert.doesNotMatch(st.short[0].text, /around midday, heaviest around midday/);
  assert.match(st.short[0].text, /heavy and wet/);
  assert.match(st.short[0].text, /likely \d+–\d+″/);
});
test("no storms: says so", () => {
  const o = outlook();
  o.blocks.forEach((b) => (b.chance = 0));
  const st = Story.build(o, { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") });
  assert.match(st.summary, /No significant storms/);
  assert.equal(st.short.length, 0);
});
test("notes a meaningful change from about a day earlier, and stays quiet about small ones", () => {
  const o = outlook();
  const t0 = Date.parse(o.built);
  // Half days for this run: the first storm (hours 5–23) falls in Tuesday's day and night halves.
  o.segments = [
    { date: "2026-11-17", half: "day", a: 0, b: 12, mid: 6 },
    { date: "2026-11-17", half: "night", a: 12, b: 24, mid: 5 },
  ];
  const prevBuilt = new Date(t0 - 22 * 3600000).toISOString();
  const big = Story.build(o, { section: "utah", now: t0 + 1800000, history: [{ built: prevBuilt, segs: [["2026-11-17", "day", 2], ["2026-11-17", "night", 2]] }] });
  assert.match(big.short[0].text, /That's up from about 4″ in yesterday morning's forecast/);
  const small = Story.build(o, { section: "utah", now: t0 + 1800000, history: [{ built: prevBuilt, segs: [["2026-11-17", "day", 6], ["2026-11-17", "night", 4]] }] });
  assert.doesNotMatch(small.short[0].text, /from about/);
});

test("uses the storm list's windows and shares its numbers", () => {
  const o = outlook();
  const t0 = Date.parse(o.built);
  const win = [t0 - 6 * 3600000, t0 + 30 * 3600000];
  const st = Story.build(o, { section: "utah", now: t0 + 1800000, kinds: [{ start: t0, end: t0 + 24 * 3600000, win, kind: "a Pacific storm" }] });
  const f = Story.facts(o, ...win);
  assert.match(st.short[0].text, new RegExp(`about ${Math.round(f.snow.mid)}″ at the summit, likely ${Math.round(f.snow.lo)}–${Math.round(f.snow.hi)}″`));
  assert.ok(f.quality && f.ratio);
});
test("a rain storm's summary gives the rain, not 'little or nothing'", () => {
  const o = outlook();
  Object.assign(o, { ski: false, elev: 200, base: 200, tz: "America/New_York", mid: o.mid.map(() => 0), members: o.members.map((m) => ({ cum: m.cum.map(() => 0) })) });
  o.blocks.forEach((b) => (b.med = 9900));
  const st = Story.build(o, { section: "ne", now: Date.parse("2026-11-17T13:30:00Z") });
  assert.match(st.summary, /about 0\.75″ of rain here/);
  assert.match(st.summary, /After that: Friday into Saturday \(about 1\.25″ of rain\)/);
  assert.doesNotMatch(st.summary, /little or nothing/);
});
test("rain storms use the NWS water total the storm list passes", () => {
  const o = outlook();
  Object.assign(o, { ski: false, elev: 200, base: 200, tz: "America/New_York", mid: o.mid.map(() => 0), members: o.members.map((m) => ({ cum: m.cum.map(() => 0) })) });
  o.blocks.forEach((b) => (b.med = 9900));
  const t0 = Date.parse(o.built), H = 3600e3;
  const kinds = [
    { start: t0 + 5 * H, end: t0 + 23 * H, win: [t0 + 5 * H, t0 + 23 * H], nwsLiq: 1.69 },
    { start: t0 + 72 * H, end: t0 + 102 * H, win: [t0 + 72 * H, t0 + 102 * H] },
  ];
  const st = Story.build(o, { section: "ne", kinds, now: Date.parse("2026-11-17T13:30:00Z") });
  assert.match(st.summary, /about 1\.7″ of rain here/);
  assert.match(st.short[0].text, /About 1\.7″ of rain in the NWS forecast\./);
  assert.match(st.short[1].text, /About 1\.25″ of rain\./); // no NWS figure: outlook water
});

/* A Salt Lake City discussion with a two-scenario storm on Friday–Saturday (from the Dec 7, 2026 AFD). */
const AFD = `000
FXUS65 KSLC 072116
AFDSLC

.KEY MESSAGES...

- A potentially impactful winter storm will move into the region
  on Friday.

&&

.DISCUSSION...Weak high pressure remains well established over the
region, bringing a few areas of fog and low stratus across Utah.

Thereafter, we'll find the northern portions of the forecast area on
the periphery of another storm system passing to our north on
Wednesday morning. No significant impacts appear evident.

The focus of the forecast then shifts toward a potential winter storm
that would bring impacts across the northern half of the forecast area
from Friday into late Saturday. Ensemble guidance is in overall good
agreement on the large scale pattern introducing a deep, longwave
trough into the western U.S. That said, there are subtle differences
in the guidance that would support very different impacts. The current
ensemble mean from the GEFS and EPS both place this trough just far
enough north and east to produce a glancing blow, with limited snowfall
in the mountains and valleys of northern Utah. That said, about a third
of model solutions favor a deeper trough which would introduce a
greater amount of cold air and moisture into the region, in turn
favoring upwards of 9-12 inches in the northern Utah mountains and
upwards of 5-7 inches of snowfall in the Salt Lake Valley. On the lower
end of the model spectrum (25th percentile), only about 2-5 inches of
snowfall would fall in the northern mountains, with less than a half
inch in the Wasatch Front.

There is plenty of uncertainty to work through with this storm.

&&

.AVIATION...
KSLC...VFR conditions will prevail.
`;

test("reads the NWS scenarios, odds, zone amounts and what decides it", () => {
  const H = 3600e3;
  const local = (ms) => ({ weekday: new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Denver" }) });
  const fri = Date.parse("2026-11-20T18:00:00Z");
  const mtn = Story.nwsView(AFD, { fromMs: fri, toMs: fri + 30 * H, local, ski: true });
  assert.equal(mtn.maxIn, 12);
  assert.equal(mtn.zone, "mountains");
  assert.equal(mtn.odds, "about 1 in 3");
  assert.ok(mtn.unsure);
  assert.match(mtn.why, /glancing blow/);
  assert.match(mtn.scen[0], /about a third of model solutions/);
  const town = Story.nwsView(AFD, { fromMs: fri, toMs: fri + 30 * H, local, ski: false });
  assert.equal(town.maxIn, 7);
  assert.equal(town.zone, "valleys");
  // A day the discussion only mentions without amounts gives no scenario.
  const wed = Story.nwsView(AFD, { fromMs: Date.parse("2026-11-18T15:00:00Z"), toMs: Date.parse("2026-11-18T20:00:00Z"), local, ski: true });
  assert.equal(wed?.maxIn ?? null, null);
});

/* A small town storm that the models keep light while the NWS sees a snowier path. */
function lightTown() {
  const o = outlook();
  Object.assign(o, { name: "Snyderville", ski: false, elev: 6500, base: 6500 });
  const k0 = 72; // Friday's storm
  o.mid = o.h.map((k) => (k < k0 ? 0 : k < 102 ? ((k - k0) / 30) * 0.6 : 0.6));
  o.members = Array.from({ length: 20 }, (_, m) => ({ cum: o.mid.map((v) => v * (0.2 + m * 0.1)) }));
  o.blocks.forEach((b) => {
    const w = b.a >= 72 && b.a < 102;
    Object.assign(b, { chance: w ? 0.9 : 0.1, liq: w ? 0.05 : 0, med: 2700 });
  });
  return o;
}
test("headline, scenarios, confidence and the NWS view when the models and the discussion disagree", () => {
  const o = lightTown();
  const t0 = Date.parse(o.built), H = 3600e3;
  const kinds = [{ start: t0 + 72 * H, end: t0 + 102 * H, win: [t0 + 66 * H, t0 + 108 * H], kind: "a cold storm", trend: { before: 0.05, now: 0.12 } }];
  const st = Story.build(o, { section: "utah", kinds, afdText: AFD, now: t0 + 1800e3 });
  assert.match(st.headline, /^Friday–Saturday storm: wide range\. Most likely under an inch here, but NWS forecasters see about 1 in 3 odds of a snowier path with up to 7″ in the valleys\./);
  const s = st.short[0];
  assert.match(s.text, /Snow levels stay well below this elevation, so it's all snow\./);
  assert.doesNotMatch(s.text, /2,700 ft|a trace″|up to 1″/);
  const lab = Object.fromEntries(s.notes.map((n) => [n.label, n.text]));
  assert.match(lab.Scenarios, /^Most likely under 1″ here; most runs bring under an inch\. Low end 0″, high end \d″ \(1 in 10 runs beyond either\)/);
  assert.match(lab.Confidence, /^Low — NWS forecasters call this storm uncertain/);
  assert.match(lab.Trend, /^Wetter than yesterday's model runs \(about 0\.05″ → 0\.1″ of water\)/);
  assert.match(lab["What decides it"], /glancing blow/);
  assert.match(lab["Heads up"], /up to 7″ in the valleys \(about 1 in 3 odds\)/);
  assert.match(lab["What to watch"], /snowier scenario/);
  const html = Story.html(st);
  assert.match(html, /<section class="ins-bottom"><h4>Bottom line<\/h4>/);
  assert.match(html, /<li><b>Heads up:<\/b>/);
});
test("a merged storm says why, and a gap a model keeps wet isn't called simply dry", () => {
  const o = outlook();
  const t0 = Date.parse(o.built), H = 3600e3;
  const kinds = [
    { start: t0 + 5 * H, end: t0 + 23 * H, win: [t0 - H, t0 + 29 * H], merged: { name: "GFS", inches: 0.39 } },
    { start: t0 + 72 * H, end: t0 + 102 * H, win: [t0 + 66 * H, t0 + 108 * H], gap: { name: "GFS", inches: 0.08 } },
  ];
  const st = Story.build(o, { section: "utah", kinds, now: t0 + 1800e3 });
  assert.match(st.short[0].text, /Some models break this into two waves, but GFS keeps precipitation going in between \(about 0\.4″\), so it's treated here as one storm\./);
  assert.match(st.short[1].text, /^Thursday looks mostly dry between storms, though GFS shows about 0\.1″ of water then\./);
});
test("no 'heaviest around midday' repeat when the peak falls in the arrival's part of the day", () => {
  const o = outlook();
  const t0 = Date.parse(o.built), H = 3600e3;
  // Friday 12:00 local arrival; the 6-hour block holding the peak starts at Friday 11:00 local.
  const st = Story.build(o, { section: "utah", kinds: [{ start: t0 + 78 * H, end: t0 + 90 * H, win: [t0 + 77 * H, t0 + 96 * H] }], now: t0 + 1800e3 });
  assert.doesNotMatch(st.short[0].text, /around midday, heaviest around midday/);
});
test("without amounts, quotes the NWS odds and trend sentences", () => {
  const afd = `\n.DISCUSSION...High pressure holds through Thursday.\n\nThis Friday trough is well represented amongst the ensemble\nmembers, but only about 50% of the members have appreciable\nmoisture for northern Utah while the other members are\non the drier side. The trend has been towards a wetter solution\nwith a band that could bring valley and mountain snow.\n\nThe pattern keeps the door open for more cold air. Details remain uncertain for this storm.\n\n&&\n`;
  const local = (ms) => ({ weekday: new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Denver" }) });
  const fri = Date.parse("2026-11-20T18:00:00Z");
  const v = Story.nwsView(afd, { fromMs: fri, toMs: fri + 30 * 3600e3, local });
  assert.equal(v.maxIn, null);
  assert.equal(v.odds, "about 50%");
  assert.ok(v.unsure);
  assert.match(v.scen[0], /only about 50% of the members have appreciable moisture/);
  assert.match(v.scen[1], /^The trend has been towards a wetter solution/);
});

const TRACK = {
  home: { lat: 40.65, lon: -111.5 },
  regions: [
    { name: "the Tetons", lat: 43.59, lon: -110.83, liq: 0.8 },
    { name: "far northern Utah", lat: 41.92, lon: -111.56, liq: 0.55 },
    { name: "the Cottonwoods", lat: 40.59, lon: -111.64, liq: 0.3 },
    { name: "the Park City side", lat: 40.64, lon: -111.52, liq: 0.25 },
    { name: "southern Utah", lat: 37.69, lon: -112.85, liq: 0.02 },
  ],
  models: [
    { name: "ECMWF", liq: 0.15, top: "the Tetons", cLat: 43.2, cLon: -111, zMin: 5480 },
    { name: "GFS", liq: 0.5, top: "the Cottonwoods", cLat: 41.0, cLon: -111.5, zMin: 5400 },
    { name: "GEM", liq: 0.25, top: "the Tetons", cLat: 42.8, cLon: -111.2, zMin: 5460 },
    { name: "ICON", liq: 0.22, top: "the Tetons", cLat: 42.9, cLon: -111.1, zMin: 5470 },
  ],
  hrrr: { liq: 0.45, cover: 0.8, throughMs: Date.parse("2026-12-12T12:00:00Z") },
};
test("track and models: where the core goes, how the models differ and why", () => {
  const n = Story.trackNotes(TRACK, { ratio: 15, when: () => "Saturday morning" });
  const lab = Object.fromEntries(n.map((x) => [x.label, x.text]));
  assert.equal(lab.Track, "The storm's core tracks north of here, over the Tetons (about 0.8″ of water); the Park City side gets about 0.25″, a glancing blow.");
  assert.match(lab.Models, /^Here, ECMWF about 2″, GFS about 8″, GEM about 4″, ICON about 3″ \(0\.15″–0\.5″ of water\)\./);
  assert.match(lab.Models, /ECMWF and GEM and ICON center the heaviest on the Tetons; GFS centers the heaviest on the Cottonwoods\./);
  assert.match(lab.Models, /Why: GFS digs the upper-level trough about 80 m deeper over us, which brings colder air and more lift, while ECMWF tracks the storm's core farther north \(heaviest on the Tetons\)\./);
  assert.match(lab.Models, /The high-resolution HRRR \(it only runs 48 hours out\) has about 7″ through Saturday morning, closest to GFS\.$/);
});
test("no track or model lines when the storm is small and the models agree", () => {
  const quiet = {
    home: TRACK.home,
    regions: TRACK.regions.map((r) => ({ ...r, liq: 0.12 })),
    models: TRACK.models.map((m) => ({ ...m, liq: 0.1, top: "the Cottonwoods", zMin: 5450 })),
    hrrr: null,
  };
  assert.deepEqual(Story.trackNotes(quiet), []);
  const agree = { ...TRACK, models: TRACK.models.map((m) => ({ ...m, liq: 0.3, top: "the Tetons", cLat: 43 })), hrrr: null };
  assert.deepEqual(Story.trackNotes(agree).map((x) => x.label), ["Track"]);
});
const MRD = `FXUS06 KWBC 072003
PMDMRD
Prognostic Discussion for 6 to 10 and 8 to 14 day outlooks
NWS Climate Prediction Center College Park, MD
300 PM EST Mon December 07 2026

6-10 DAY OUTLOOK FOR DEC 13 - 17 2026

Today's numerical models are in fairly good agreement on the mean 500-hPa
pattern across North America and vicinity. The 6-10 day manual height blend
features broad troughing over the Bering Sea and North Pacific, positive height
anomalies over the West Coast, another trough over the central Contiguous U.S.
(CONUS) and moderate positive height anomalies covering New England.

Positive 500-hPa height anomalies over the California coast are likely to focus
incoming moisture from the Pacific northward, resulting in near- to below-normal
precipitation favored over much of the southwestern CONUS and into the Central
Plains, while above-normal precipitation is most likely for the Pacific
Northwest and Northern Rockies. Southwesterly flow weakly favors above-normal
precipitation for much of Alaska.

The official 6-10 day 500-hPa height blend consists of 33% of Today's 0z GFS.

8-14 DAY OUTLOOK FOR DEC 15 - 21 2026

Ridging is forecast to strengthen over the West Coast in week 2, with
northwesterly flow over the Great Basin and Rockies. Below-normal precipitation
is favored for the Great Basin and Southwest under the ridge.

FORECASTER: Someone
`;
test("Climate Prediction Center reasoning for the region, in plain words", () => {
  const l = Story.outlookLines(MRD, "utah");
  assert.equal(l.length, 2);
  assert.equal(l[0].label, "6–10 days (Dec 13–17)");
  assert.match(l[0].text, /features broad troughing over the Bering Sea and North Pacific, ridging \(higher-than-normal pressure aloft\) over the West Coast/);
  assert.match(l[0].text, /Ridging \(higher-than-normal pressure aloft\) over the California coast is likely to focus/);
  assert.doesNotMatch(l[0].text, /Alaska|CONUS/);
  assert.equal(l[1].label, "8–14 days (Dec 15–21)");
  assert.match(l[1].text, /^Ridging is forecast to strengthen over the West Coast in week 2/);
  const ne = Story.outlookLines(MRD, "ne");
  assert.match(ne[0].text, /New England/);
});
test("big picture: regime periods, progressive summary, CPC and the NWS pattern sentence", () => {
  const o = outlook();
  const t0 = Date.parse(o.built), D = 86400e3;
  const st = Story.build(o, {
    section: "utah",
    now: t0,
    pattern: {
      section: "utah",
      regimes: [
        { cls: "nw", fromMs: t0, toMs: t0 + 2 * D },
        { cls: "trough", fromMs: t0 + 3 * D, toMs: t0 + 4 * D },
        { cls: "ridge", fromMs: t0 + 5 * D, toMs: t0 + 9 * D },
      ],
      troughs: 2,
      ridgeDays: 5,
      mrd: MRD,
      afd: "\n.DISCUSSION...Snow ends Saturday.\n\nWe stay positioned on the eastern periphery of the west coast trough which will keep the door open for cold air. Details remain uncertain, but the pattern is setting up for relatively active weather to persist.\n\n&&\n.AVIATION...Fog.\n",
    },
  });
  const lab = Object.fromEntries(st.big.map((x) => [x.label, x.text]));
  assert.match(lab["Next 10 days"], /^Through \w{3}: a ridge off the West Coast keeps us in northwest flow: colder, with storms dropping in from the north\. \w{3}–\w{3}: a trough overhead: unsettled and colder\. .+: high pressure overhead: dry, with valley inversions likely\. A drier stretch overall: high pressure holds about 5 of the next 10 days\.$/);
  assert.ok(lab["Climate Prediction Center, 6–10 days (Dec 13–17)"]);
  assert.equal(lab["NWS forecasters"], "“Details remain uncertain, but the pattern is setting up for relatively active weather to persist.”");
  assert.match(Story.html(st), /<h4>Big picture<\/h4>/);
});
test("recent snow: no recap when no site gained an inch of depth", () => {
  const now = Date.parse("2026-12-08T19:00:00Z");
  const hourly = (sweEnd, depthEnd) =>
    Array.from({ length: 40 }, (_, i) => {
      const ms = now - (40 - i) * 3600e3;
      const f = Math.min(1, Math.max(0, (i - 10) / 10));
      return { time: new Date(ms - 7 * 3600e3).toISOString().slice(0, 16).replace("T", " "), swe: 10 + f * sweEnd, depth: 40 + f * depthEnd };
    });
  const blip = { stations: [{ triplet: "814:UT:SNTL", name: "Thaynes", hourly: hourly(0.25, 0) }, { triplet: "684:UT:SNTL", name: "Snyderville", hourly: hourly(0.2, 0) }] };
  assert.equal(Story.recap(blip, { now }), null);
  const real = { stations: [{ triplet: "814:UT:SNTL", name: "Thaynes", hourly: hourly(0.6, 7) }, { triplet: "684:UT:SNTL", name: "Snyderville", hourly: hourly(0.4, 4) }] };
  assert.ok(Story.recap(real, { now }));
});
test("scattered models: says the band placement is unsettled and why", () => {
  const scattered = {
    ...TRACK,
    models: [
      { name: "ECMWF", liq: 0.19, top: "the Tetons", cLat: 42.5, cLon: -111, zMin: 5444 },
      { name: "GFS", liq: 0.15, top: "the Uintas", cLat: 41.6, cLon: -111.2, zMin: 5423 },
      { name: "GEM", liq: 0.08, top: "the Cottonwoods", cLat: 41.0, cLon: -111.5, zMin: 5429 },
      { name: "ICON", liq: 0.37, top: "far northern Utah", cLat: 41.5, cLon: -111.6, zMin: 5433 },
    ],
    hrrr: null,
  };
  const m = Story.trackNotes(scattered, { ratio: 16 }).find((x) => x.label === "Models").text;
  assert.match(m, /They scatter the heaviest snow: ECMWF on the Tetons, GFS on the Uintas, GEM on the Cottonwoods, ICON on far northern Utah, so where the band sets up is still unsettled\./);
  assert.match(m, /Why: every model has the upper-level trough at about the same strength/);
});
test("CPC text keeps U.S. intact and a one-day blip folds into the pattern", () => {
  const l = Story.outlookLines(MRD, "utah");
  assert.match(l[0].text, /another trough over the central U\.S\. and moderate/);
  assert.match(l[0].text, /\. Ridging \(higher-than-normal pressure aloft\) over the California coast/);
  const o = outlook();
  const t0 = Date.parse(o.built), D = 86400e3;
  const big = Story.bigPicture(
    { section: "utah", regimes: [{ cls: "ridge", fromMs: t0, toMs: t0 + 3 * D }, { cls: "nw", fromMs: t0 + 4 * D, toMs: t0 + 4 * D }, { cls: "ridge", fromMs: t0 + 5 * D, toMs: t0 + 9 * D }] },
    { dayName: () => "Fri", dateName: () => "Fri", local: () => ({ weekday: "Friday" }) },
  );
  assert.equal((big[0].text.match(/high pressure overhead/g) || []).length, 1);
});
test("overlapping storm windows read as one storm in the summary", () => {
  const o = outlook();
  const t0 = Date.parse(o.built), H = 3600e3;
  const kinds = [
    { start: t0 + 72 * H, end: t0 + 84 * H, win: [t0 + 66 * H, t0 + 90 * H] },
    { start: t0 + 86 * H, end: t0 + 102 * H, win: [t0 + 80 * H, t0 + 108 * H] },
  ];
  const st = Story.build(o, { section: "utah", kinds, now: t0 + 1800e3 });
  assert.equal(st.short.length, 1);
  assert.doesNotMatch(st.summary, /After that/);
});
test("a sentence quoted as the forecasters' view isn't repeated as what decides it", () => {
  const afd = `\n.DISCUSSION...High pressure holds through Thursday.\n\nFor Friday, from an ensemble perspective, all ensemble members show the parent deeper trough moving through a portion of northern Utah and southwest Wyoming, with around 40% of members favoring a deeper trough over Utah. Details remain uncertain for this storm.\n\n&&\n`;
  const local = (ms) => ({ weekday: new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Denver" }) });
  const fri = Date.parse("2026-11-20T18:00:00Z");
  const v = Story.nwsView(afd, { fromMs: fri, toMs: fri + 30 * 3600e3, local });
  assert.match(v.scen[0], /40% of members favoring a deeper trough/);
  assert.ok(!v.scen.includes(v.why));
});

test("Alta and Snyderville describe the same heaviest band consistently", () => {
  const regions = [
    { name: "the northern Wasatch", lat: 41.22, lon: -111.86, liq: 0.45 },
    { name: "the Cottonwoods", lat: 40.59, lon: -111.64, liq: 0.44 },
    { name: "the Park City side", lat: 40.64, lon: -111.52, liq: 0.3 },
    { name: "the Tetons", lat: 43.59, lon: -110.83, liq: 0.2 },
    { name: "southern Utah", lat: 37.69, lon: -112.85, liq: 0.05 },
  ];
  const alta = Story.trackNotes({ home: { lat: 40.59, lon: -111.64 }, regions, models: [] })[0].text;
  const town = Story.trackNotes({ home: { lat: 40.7, lon: -111.54 }, regions, models: [] })[0].text;
  assert.equal(alta, "Aimed right at us: the heaviest band covers the Cottonwoods along with the northern Wasatch (about 0.45″ of water).");
  assert.equal(town, "The heaviest band sets up just northwest of here, over the northern Wasatch and the Cottonwoods (about 0.45″ of water); the Park City side gets about 0.3″, a bit less.");
});
test("plural place names take 'get'", () => {
  const regions = [
    { name: "the Tetons", lat: 43.59, lon: -110.83, liq: 0.5 },
    { name: "the Cottonwoods", lat: 40.59, lon: -111.64, liq: 0.3 },
  ];
  assert.match(Story.trackNotes({ home: { lat: 40.59, lon: -111.64 }, regions, models: [] })[0].text, /the Cottonwoods get about 0\.3″/);
});

const AFD_DEC9 = `
.DISCUSSION...A cold front moves through Friday.

All of the ensemble members have some amount of accumulating snow
for the Wasatch Front with this frontal passage. A quick 1 to 2
inches of snow with the initial passage is expected. The post-
frontal environment stays moist through much of the weekend with
the DGZ falling to ~8000-10000 feet with a stout northwest flow
and continued lift through the DGZ lasting through most of the day
on Saturday and into Sunday. Lake effect guidance is as high as
75% on Saturday with the favored areas being across the eastern
Salt Lake Valley. There is ~60% chance of exceeding 12" of snow
across the Wasatch mountain from the Sessions down through the
Cottonwoods. There is even a 25% chance of this amount across the
eastern Salt Lake Valley. It's worth pointing out that the minimum
NBM snow total is .7" at KSLC and 6" in the mountains. The 95th
percentile is 17" at KSLC with over 30" in the mountains, FWIW.

Another trailing wave is slated for Sunday night into Monday that
would keep a moist northwest flow ongoing. Guidance keeps the
pattern active with another potential wave on Tuesday evening.
The Friday-Wednesday period has the potential to be snowing for a
majority period across the Wasatch if the guidance holds as is.

&&
.AVIATION...VFR.
`;
test("official forecast and NWS odds lead when they run far snowier than the ensemble", () => {
  const o = lightTown();
  Object.assign(o, { name: "Alta", ski: true, summit: 10550, elev: 10550, base: 8530 });
  const t0 = Date.parse(o.built), H = 3600e3;
  // Built on a Wednesday so Friday's storm is "Friday".
  const kinds = [{ start: t0 + 72 * H, end: t0 + 102 * H, win: [t0 + 66 * H, t0 + 108 * H], official: { nws: { snow: 7, full: true }, nbm: { liq: 0.4, snow: 11, cover: 1 } } }];
  const st = Story.build(o, { section: "utah", kinds, afdText: AFD_DEC9, now: t0 + 1800e3 });
  const lab = Object.fromEntries(st.short[0].notes.map((n) => [n.label, n.text]));
  assert.match(st.headline, /the official forecast runs far snowier than the models here\. NWS gives about 60% odds of 12″ or more in the Wasatch mountains \(Sessions down through the Cottonwoods\), and the blend has about 11″ at the summit/);
  assert.match(lab["Official forecast"], /^NWS forecast about 7″ for this spot; the National Blend of Models, which NWS forecasts start from, about 11″ at the summit from 0\.4″ of water \(fluffy snow, near 28:1\)\.$/);
  assert.match(lab["NWS odds"], /About 60% odds of 12″ or more in the Wasatch mountains \(Sessions down through the Cottonwoods\); about 25% odds of 12″ or more in the eastern Salt Lake Valley; the blend's lowest run has 6″ in the mountains and 0\.7″ at KSLC; the blend's 95th percentile run has over 30″ in the mountains and 17″ at KSLC\./);
  assert.match(lab["Heads up"], /They expect lake-effect snow off the Great Salt Lake, steady northwest-flow snow wrung out by the terrain and cold air in the snow-growth zone/);
  assert.match(lab.Confidence, /the official forecast is far snowier than the ensemble here/);
  assert.match(st.summary, /NWS forecasters see Friday through Wednesday as one long active stretch: “The Friday-Wednesday period has the potential to be snowing for a majority period across the Wasatch if the guidance holds as is\.”/);
});
test("Park City side town: blend-only disagreement, no Salt Lake Valley odds or lake effect", () => {
  const o = lightTown();
  Object.assign(o, { name: "Snyderville", lat: 40.69, lon: -111.54 });
  const t0 = Date.parse(o.built), H = 3600e3;
  const kinds = [{ start: t0 + 72 * H, end: t0 + 102 * H, win: [t0 + 66 * H, t0 + 108 * H], official: { nws: { snow: 0.6, full: true }, nbm: { liq: 0.4, snow: 10, cover: 1 } } }];
  const st = Story.build(o, { section: "utah", kinds, afdText: AFD_DEC9, now: t0 + 1800e3 });
  assert.match(st.headline, /: the National Blend of Models, which NWS forecasts start from, runs far snowier than the models here\. The blend has about 10″ here, while the NWS grid itself says about 1″;/);
  assert.doesNotMatch(st.headline, /Salt Lake Valley/);
  const heads = st.short[0].notes.find((n) => n.label === "Heads up").text;
  assert.match(heads, /^The National Blend of Models \(what NWS forecasts start from\) runs far snowier/);
  assert.doesNotMatch(heads, /lake-effect|Salt Lake Valley/);
});

test("the headline and pattern never contradict the storm", () => {
  const o = outlook();
  const t0 = Date.parse(o.built), H = 3600e3;
  const st = Story.build(o, { section: "utah", now: t0 + 1800000, pattern: { section: "utah", regimes: [{ fromMs: t0, toMs: t0 + 9 * 24 * H, cls: "ridge" }], ridgeDays: 9 } });
  assert.doesNotMatch(st.headline, /null/);
  const p = st.big.find((x) => x.label === "Next 10 days").text;
  assert.doesNotMatch(p, /overhead: dry|drier stretch/i);
  assert.match(p, /doesn't block/);
});
test("each model's amount comes from the shared outlook when it is passed", () => {
  const t = { home: { lat: 40.6, lon: -111.6 }, regions: [{ name: "the Cottonwoods", lat: 40.6, lon: -111.6, liq: 1.5 }, { name: "the Tetons", lat: 43.7, lon: -110.9, liq: 3 }], models: [{ name: "GFS", liq: 2, top: "a" }, { name: "GEM", liq: 0.5, top: "b" }] };
  const out = Object.fromEntries(Story.trackNotes(t, { ratio: 20, own: { GFS: { snow: 24, liq: 1.9 }, GEM: { snow: 6, liq: 0.5 } } }).map((x) => [x.label, x.text]));
  assert.match(out.Models, /GFS about 24″, GEM about 6″/);
  assert.doesNotMatch(out.Track, /glancing/);
});

/* Dec 29, 2026: a warm atmospheric river Wed-Fri, a closed low Saturday, a weak wave Monday (real SLC discussion). */
const AFD_DEC29 = readFileSync(new URL("./fixtures/afd-slc-20261229.txt", import.meta.url), "utf8");
const NOW29 = Date.parse("2026-12-29T16:00:00Z");
const mst = (x) => Date.parse(`${x}-07:00`);
test("the atmospheric river label sticks only to the storms the discussion gives it", () => {
  const says = (a, b) => Story.mentions(AFD_DEC29, /atmospheric river|\bAR\b/, { fromMs: mst(a), toMs: mst(b), now: NOW29 });
  assert.equal(says("2026-12-30T07:00", "2027-01-01T11:00"), true);
  assert.equal(says("2027-01-01T22:00", "2027-01-03T09:00"), true);
  assert.equal(says("2027-01-04T11:00", "2027-01-04T22:00"), false);
  assert.equal(says("2027-01-06T07:00", "2027-01-07T08:00"), false); // next Wednesday isn't this Wednesday
});
test("a sentence about Saturday's low doesn't decide, or lower confidence in, the Wednesday-Friday storm", () => {
  const local = (ms) => ({ weekday: new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Denver" }) });
  const one = Story.nwsView(AFD_DEC29, { fromMs: mst("2026-12-30T07:00"), toMs: mst("2027-01-01T11:00"), local, ski: true });
  assert.equal(one.why, null);
  assert.equal(one.unsure, false); // "widespread" isn't a spread
  const two = Story.nwsView(AFD_DEC29, { fromMs: mst("2027-01-01T22:00"), toMs: mst("2027-01-03T09:00"), local, ski: true });
  assert.match(two.why, /track of this low center/);
  assert.ok(two.unsure);
});
test("snow levels that rise after the start are reported, with rain at the base", () => {
  const o = outlook();
  Object.assign(o, { base: 6530, summit: 9570, elev: 9570 });
  o.blocks.forEach((b) => (b.med = b.a < 12 ? 5900 : b.a < 24 ? 7100 : 5000));
  const st = Story.build(o, { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") });
  assert.match(st.short[0].text, /Snow levels start around 5,900 ft and rise to about 7,100 ft .+ — rain or mix at the base \(6,530 ft\)/);
  assert.match(st.bottom.find((x) => x.label === "How it will ski").text, /Rain or a mix is possible at the base \(6,530 ft\)/);
});
test("snow quality follows the storm's own ratio and the page never calls 13:1 light and dry", () => {
  const o = outlook();
  o.temp = o.h.map(() => 19); // 14:1 by temperature alone
  o.water = o.mid.map((v) => v / 12.7);
  const st = Story.build(o, { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") });
  const f = Story.facts(o, Date.parse(o.built), Date.parse(o.built) + 30 * 3600e3);
  assert.equal(f.quality, "Medium-weight snow");
  assert.match(st.short[0].text, /Medium-weight snow \(about 13:1\)/);
  assert.doesNotMatch(st.short[0].text, /light, dry/);
});
test("heavy spots on opposite sides are named separately, not averaged into one direction", () => {
  const regions = [
    { name: "southern Utah", lat: 37.69, lon: -112.85, liq: 1.15 },
    { name: "Sun Valley, Idaho", lat: 43.69, lon: -114.35, liq: 1.1 },
    { name: "the Cottonwoods", lat: 40.59, lon: -111.64, liq: 0.9 },
  ];
  const t = Story.trackNotes({ home: { lat: 40.59, lon: -111.64 }, regions, models: [] })[0].text;
  assert.match(t, /split between southern Utah \(south of here\) and Sun Valley, Idaho \(northwest of here\)/);
  assert.doesNotMatch(t, /sets up west/);
});
test("bottom line: storms, best powder morning, and a blend far above NWS reads as the high end", () => {
  const o = outlook();
  const t0 = Date.parse(o.built), H = 3600e3;
  const kinds = [
    { start: t0 + 5 * H, end: t0 + 23 * H, win: [t0 - H, t0 + 29 * H], official: { nws: { snow: 11, full: true }, nbm: { liq: 1.7, snow: 30, cover: 1 } } },
    { start: t0 + 72 * H, end: t0 + 102 * H, win: [t0 + 66 * H, t0 + 108 * H] },
  ];
  const st = Story.build(o, { section: "utah", kinds, now: t0 + 1800e3 });
  const b = Object.fromEntries(st.bottom.map((x) => [x.label, x.text]));
  assert.match(b["What's coming"], /^About 11″ Tuesday–Wednesday, then about 18″ Friday–Saturday\. About 29″ in all at the summit\.$/);
  assert.match(b["Best powder morning"], /^Saturday, about 11″ overnight/);
  assert.match(b["Biggest question"], /NWS says 11″; the National Blend's 30″ is the high end/);
  const lab = Object.fromEntries(st.short[0].notes.map((n) => [n.label, n.text]));
  assert.match(lab["Heads up"], /high-end scenario/);
  assert.doesNotMatch(lab["What to watch"], /lake effect|northwest flow/);
  assert.doesNotMatch(Story.html(st), /<h4>Summary<\/h4>/);
});
test("snow that's part rain isn't given a snow-to-water ratio as if it were powder", () => {
  const o = outlook();
  o.water = o.mid.map((v) => v / 3);
  const f = Story.facts(o, Date.parse(o.built), Date.parse(o.built) + 30 * 3600e3);
  assert.equal(f.quality, "Wet snow mixed with rain");
  assert.match(Story.build(o, { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") }).short[0].text, /Part of that water falls as rain/);
});

test("the bottom line stays short: four lines, about 70 words", () => {
  const o = outlook();
  const st = Story.build(o, { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") });
  const words = st.bottom.map((b) => `${b.label} ${b.text}`).join(" ").split(/\s+/).length;
  assert.ok(st.bottom.length <= 4 && words <= 70, `${words} words`);
});

test("the page reads as a daily forecast: headline, summary, a paragraph per main storm, extended", () => {
  const st = Story.build(outlook(), { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") });
  const a = st.article;
  assert.match(a.headline, /^Two storms by Saturday, about \d+″ in all$/);
  assert.match(a.summary, /then a second storm brings another \d+″ Friday–Saturday\./);
  assert.equal(a.short.length, 2);
  assert.match(a.short[0].text, /^Snow .+ tapers off .+\. .*Expect about \d+″ at the summit/);
  const words = [a.headline, a.summary, a.extended, ...a.short.map((q) => q.text)].join(" ").split(/\s+/).length;
  assert.ok(words <= 190, `${words} words`);
  const dry = outlook();
  dry.blocks.forEach((b) => (b.chance = 0));
  assert.match(Story.build(dry, { section: "utah", now: Date.parse("2026-11-17T13:30:00Z") }).article.headline, /No storms/);
});
