import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
from xml.etree import ElementTree


from lxml import html
import requests

URLS = {'Deer Valley': 'https://www.deervalley.com/explore-the-mountain/mountain-report',
 'Park City': 'https://www.parkcitymountain.com/the-mountain/mountain-conditions/weather-report.aspx',
 'Alta': 'https://www.alta.com/weather',
 'Snowbird': 'https://www.snowbird.com/the-mountain/mountain-report/current-conditions-weather/',
 'Solitude': 'https://www.solitudemountain.com/mountain-and-village/conditions-and-maps',
 'Brighton': 'https://www.brightonresort.com/conditions',
 'Snowbasin': 'https://www.snowbasin.com/the-mountain/mountain-report/',
 'Sundance': 'https://www.sundanceresort.com/mountain-report/',
 'Killington': 'https://www.killington.com/mountain-report',
 'Stratton': 'https://www.stratton.com/the-mountain/mountain-report',
 'Stowe': 'https://www.stowe.com/the-mountain/mountain-conditions/snow-and-weather-report.aspx',
 'Jay Peak': 'https://jaypeakresort.com/skiing-riding/snow-report-maps/snow-report',
 'Bromley': 'https://www.bromley.com/snow-report/',
 'Gunstock': 'https://www.gunstock.com/winter/snow-report/',
 'Loon': 'https://www.loonmtn.com/mountain-report',
 'Sunday River': 'https://www.sundayriver.com/mountain-report',
 'Sugarloaf': 'https://www.sugarloaf.com/mountain-report',
 'Wachusett': 'https://www.wachusett.com/the-mountain/your-visit/snow-report/',
 'Ski Sundown': 'https://skisundown.com/the-mountain/mountain-information/conditions-report/',
 'Mohawk Mountain': 'https://www.mohawkmtn.com/'}
ALIASES = {
    "Alta Ski Area": "Alta", "Brighton Resort": "Brighton", "Solitude Mountain Resort": "Solitude",
    "Park City Mountain": "Park City", "Deer Valley Resort": "Deer Valley",
    "Snowbasin Resort": "Snowbasin", "Sundance Mountain Resort": "Sundance",
    "Killington Resort": "Killington", "Stratton Mountain": "Stratton", "Stowe Mountain": "Stowe",
    "Bromley Mountain": "Bromley", "Loon Mountain": "Loon", "Wachusett Mountain Ski Area": "Wachusett",
}
FIELDS = ("lifts", "trails", "snow", "season")
SNOW = r'\d+(?:\.\d+)?\s*(?:["”″]|inch(?:es)?\b|in\b)'
FRACTION = r"\d+\s*(?:/|of)\s*\d+"
RELEVANT = re.compile(r"\b(?:snowfall|fresh snow|new snow|snowmaking|wind holds?|powder|"
                      r"(?:trail|terrain|lift|gondola|quad|mountain|season).{0,45}(?:open|clos)|"
                      r"(?:open|clos).{0,45}(?:trail|terrain|lift|gondola|quad))", re.I)
# Explainer series (e.g. "Snowmaking101 Lesson 2") match RELEVANT but say nothing about today's conditions.
EXPLAINER = re.compile(r"101|\blessons?\b|q\s*&\s*a|tutorial|how to|explained", re.I)
PROMOTION = re.compile(r"purchase|discount|book now|pass sale|college pass|last chance|scroll down|download the app|measurements are taken|description of how|historical snowfall|watch the mountain|create an? .{0,20}account|go card|sign up|subscribe|newsletter|season pass(?:es)? (?:are|on sale)|buy (?:now|tickets)", re.I)
YOUTUBE_CHANNEL = re.compile(
    r"https?://(?:www\.)?youtube\.com/(?:channel/UC[\w-]{22}|@[\w.-]+|user/[\w.-]+)(?:/|$)", re.I
)
SOCIAL_POST = re.compile(
    r"https://(?:www\.)?(?:(?:x|twitter)\.com/[^/]+/status/\d+|"
    r"instagram\.com/(?:p|reel)/[\w-]+|facebook\.com/[^/]+/posts/[^/?#]+)(?:[/?#]|$)", re.I
)


# ---- Rendered pages -------------------------------------------------------------------------
# Many resort reports are drawn in the browser, so a plain download sees an empty page. These are
# opened in a headless browser, the way a visitor sees them, and read from the page's visible text.
NUMBER = r"(\d+(?:\.\d+)?)"
VALUE_LINE = re.compile(rf'^{NUMBER}\s*(?:["”″]|in(?:ches)?\b|cm\b)?$', re.I)
LABELS = {
    "snow": re.compile(r"^(?:last )?24[ -]?(?:hours?|hrs?)\.?(?: snow(?:fall)?)?$|^snow 24 hrs?\.?$|^new snow(?: 24 ?hrs?)?$", re.I),
    "snow48": re.compile(r"^(?:last )?48[ -]?(?:hours?|hrs?)\.?(?: snow(?:fall)?)?$|^snow 48 hrs?\.?$", re.I),
    "snow7d": re.compile(r"^(?:last )?7[ -]?days?(?: snow(?:fall)?)?$|^snow 7 days$", re.I),
    "base": re.compile(r"^(?:mid-mountain )?base(?: depth)?$", re.I),
    "season": re.compile(r"^(?:snow )?season(?: total| snowfall)?$|^current season$|^season to date$|^total$", re.I),
}
INCHES = re.compile(r'["”″]|in(?:ches)?\b', re.I)
OVERNIGHT = re.compile(r"^(?:snow )?overnight$", re.I)  # read only to tell which side values sit on
INLINE = {
    "snow": re.compile(rf"^(?:last )?24[ -]?(?:hours?|hrs?)\.?\s*:\s*{NUMBER}", re.I),
    "snow48": re.compile(rf"^(?:last )?48[ -]?(?:hours?|hrs?)\.?\s*:\s*{NUMBER}", re.I),
    "snow7d": re.compile(rf"^(?:last )?7[ -]?days?\s*:\s*{NUMBER}", re.I),
    "base": re.compile(rf"^base(?: depth)?\s*:\s*{NUMBER}", re.I),
    "season": re.compile(rf"^season(?: total| snowfall)?\s*:\s*{NUMBER}", re.I),
}
# Labels some pages split over two lines ("BASE" / "DEPTH", "24 HOUR" / "SNOWFALL", "STORM" / "TOTAL").
SECOND_WORD = re.compile(r"^(?:depth|total|snowfall|season)$", re.I)
COUNTS = {
    "lifts": re.compile(r"^(?:open lifts|lifts(?: open)?)$", re.I),
    "trails": re.compile(r"^(?:open (?:trails|runs)|(?:trails|runs)(?: open)?)$", re.I),
    "groomed": re.compile(r"^(?:groomed (?:runs|trails)|(?:trails|runs) groomed)$", re.I),
}
FRACTION_LINE = re.compile(r"^(\d+)\s*/\s*(\d+)$")
# Headings a resort writes its report under, best first; "Morning Report, 6:55 AM" and "Mountain Report:" count too.
REPORT_HEADINGS = [
    r"daily report|daily message|morning report|afternoon report|snow reporter[’']s notes|written report|snow report notes|"
    r"snow report comments|today[’']s report|conditions report",
    r"mountain report",  # often also the page title, so it ranks below a dated morning report
    r"resort update|mountain update|terrain update",
]
# Page boilerplate that sits under report headings on several sites.
BOILERPLATE = re.compile(r"the latest (?:and|&) |everything you need to know|mountain report (?:is driven by|brings together)|"
                         r"this page is updated|check today[’']s (?:snow )?conditions|before you head to the mountain|we strive to keep|"
                         r"mountain conditions (?:&|and) resort operations|for ai agents|crawling this page|view full mountain report|"
                         r"^>|live on-mountain temperatures", re.I)
NARRATIVE = re.compile(rf"^({'|'.join(REPORT_HEADINGS)})\s*(?::|,\s*(.{{1,40}}))?$", re.I)
STOP = re.compile(r"^(?:more resources|lifts? (?:&|and) trails|weather|forecast|trail maps?|activities|webcams?|"
                  r"lift status|trail status|terrain parks?|uphill travel|road conditions|mountain safety|"
                  r"printer friendly|share|view all|read more)$", re.I)
UPDATED = re.compile(r"^(?:last )?updated:?\s*(.+)$|^((?:mon|tues|wednes|thurs|fri|satur|sun)day,? [a-z]+ \d{1,2}.*)$|^([a-z]+ \d{1,2}(?:st|nd|rd|th)?,? (?:\d{4},? )?(?:at |- )?\d{1,2}(?::\d\d)?\s*[ap]\.?m\.?.*)$", re.I)


def rendered_lines(text):
    return [" ".join(line.split()) for line in (text or "").splitlines() if line.strip()]


def join_split_labels(lines):
    out, i = [], 0
    while i < len(lines):
        line = lines[i]
        if i + 1 < len(lines) and SECOND_WORD.match(lines[i + 1]) and len(line) <= 12 and not VALUE_LINE.match(line) \
                and re.fullmatch(r"[A-Za-z0-9 -]+", line):
            out.append(f"{line} {lines[i + 1]}")
            i += 2
            continue
        out.append(line)
        i += 1
    return out


def parse_rendered(text):
    """Report numbers and the written report from a page's visible text, whichever side of its label a value sits."""
    lines = join_split_labels(rendered_lines(text))
    out = {}

    def value_at(j, inches=False):
        m = VALUE_LINE.match(lines[j]) if 0 <= j < len(lines) else None
        return f'{m.group(1)}"' if m and (not inches or INCHES.search(lines[j])) else None

    def fraction_at(j):
        m = FRACTION_LINE.match(lines[j]) if 0 <= j < len(lines) else None
        return ratio(f"{m[1]}/{m[2]}") if m else None

    def order(marks, get):
        """True for value-first, False for label-first, None when the edges of the first label cluster don't say."""
        if not marks:
            return None
        cluster = [marks[0]]
        for m in marks[1:]:
            if m - cluster[-1] > 4:
                break
            cluster.append(m)
        for m in (cluster[0], cluster[-1]):
            before = bool(get(m - 1))
            after = bool(get(m + 1) or (m + 1 in marks and get(m + 2)))  # "Snow 24 Hrs." / "Snow Overnight" / 0"
            if before != after:
                return before
        return None

    def read_snow(first):
        got = {}
        for i, line in enumerate(lines):
            for field, pattern in LABELS.items():
                if field in got or not pattern.match(line):
                    continue
                bare_base = field == "base" and "depth" not in line.lower()
                if first:
                    value = value_at(i - 1, inches=bare_base)
                elif i >= 3 and lines[i - 1].upper() == "CM" and lines[i - 2].upper() == "IN":
                    value = value_at(i - 3)  # Alterra widget: "34" / "IN" / "CM" / "BASE"
                elif bare_base:
                    value = value_at(i + 1, inches=True)  # a bare "Base" is often base-area weather
                else:
                    value = value_at(i + 1) or (value_at(i + 2) if i + 2 < len(lines) and not VALUE_LINE.match(lines[i + 1]) and len(lines[i + 1]) < 30 else None)
                if value:
                    got[field] = value
        return got

    def read_counts(first):
        got = {}
        for i, line in enumerate(lines):
            for field, pattern in COUNTS.items():
                if field in got or not pattern.match(line):
                    continue
                value = fraction_at(i - 1) if first else fraction_at(i + 1)
                if not value and i + 2 < len(lines):  # "Lifts" / "4" / "of 19"
                    n = re.fullmatch(r"\d+", lines[i + 1])
                    of = re.fullmatch(r"(?:of|/)\s*(\d+)", lines[i + 2])
                    value = ratio(f"{n[0]}/{of[1]}") if n and of else None
                if value:
                    got[field] = value
        return got

    def num(v):
        return float(re.match(r"[\d.]+", v)[0]) if v else None

    def snow_score(got):
        order_ = [num(got.get(f)) for f in ("snow", "snow48", "snow7d", "season")]
        vals = [v for v in order_ if v is not None]
        ok = sum(a <= b for a, b in zip(vals, vals[1:])) - 2 * sum(a > b for a, b in zip(vals, vals[1:]))
        if got.get("base") and got.get("season"):
            ok += 1 if num(got["base"]) <= num(got["season"]) or num(got["season"]) == 0 else -2
        return ok + len(got)

    def count_score(got):
        total = {f: int(v.split(" / ")[1]) for f, v in got.items()}
        ok = 0
        if "lifts" in total and "trails" in total:
            ok += 1 if total["lifts"] < total["trails"] else -2
        if "groomed" in total and "trails" in total:
            ok += 1 if total["groomed"] <= total["trails"] else -2
        return ok + len(got)

    # Most pages put the label first; some print the value first ("0"" / "24hr" / "0"" / "48hr" ...).
    # The edges of the first cluster of labels usually say which; when they don't, keep the reading that
    # makes physical sense (24h <= 48h <= 7 days <= season, base <= season, fewer lifts than trails).
    for marks, get, read, score in (
        ([i for i, l in enumerate(lines) if any(p.match(l) for p in LABELS.values()) or OVERNIGHT.match(l)], value_at, read_snow, snow_score),
        ([i for i, l in enumerate(lines) if any(p.match(l) for p in COUNTS.values())], fraction_at, read_counts, count_score),
    ):
        first = order(marks, get)
        if first is None:
            a_, b_ = read(False), read(True)
            got = b_ if score(b_) > score(a_) else a_
        else:
            got = read(first)
        out.update(got)
    for line in lines:
        for field, pattern in INLINE.items():
            m = pattern.match(line)
            if m:
                out.setdefault(field, f'{m.group(1)}"')
    # The written report: the paragraph(s) under its heading, without dates, promotions or the next section.
    candidates = []
    for i, line in enumerate(lines):
        head = NARRATIVE.match(line)
        if not head:
            continue
        parts, updated = [], head.group(2)
        for nxt in lines[i + 1:i + 14]:
            if STOP.match(nxt) or NARRATIVE.match(nxt) or (nxt.isupper() and len(nxt) < 40 and parts):
                break
            m = UPDATED.match(nxt)
            if m and len(nxt) < 70:
                updated = updated or next(g for g in m.groups() if g)
                continue
            dated = re.match(r"^([A-Z][a-z]+ \d{1,2}(?:st|nd|rd|th)?,? (?:\d{4} )?(?:at )?\d{1,2}(?::\d\d)?\s*[ap]\.?m\.?)\s*[—–-]\s*(.+)$", nxt)
            if dated:
                updated, nxt = updated or dated[1], dated[2]
            if PROMOTION.search(nxt) or BOILERPLATE.search(nxt) or len(nxt) < 25 or (len(nxt) < 50 and re.match(r"^(?:good (?:morning|afternoon)|happy \w+|hello|hey)\b", nxt, re.I)):
                continue
            parts.append(nxt)
            if sum(map(len, parts)) > 650:
                break
        report = " ".join(parts).strip()
        # A real report reads as sentences, not a run of menu labels.
        if re.search(r"tap a status bar|jump to that section|current weather & forecast", report, re.I):
            continue
        if len(report) >= 40 and re.search(r"[a-z][.!?](?:\s|$)", report):
            if len(report) > 700:
                report = report[:690].rsplit(" ", 1)[0] + "…"
            rank = next(k for k, h in enumerate(REPORT_HEADINGS) if re.match(rf"^(?:{h})", line, re.I))
            candidates.append((rank, i, {"text": report, "updated": updated}))
    if candidates:
        out["report"] = min(candidates, key=lambda c: (c[0], c[1]))[2]
    else:
        picks = next((l for l in lines if re.match(r"^groomers? picks? of the day\b", l, re.I)), None)
        if picks:
            out["report"] = {"text": picks, "updated": None}
    # Canyon road status some resorts print: Alta's "Road: Open|Parking: Available" and the UDOT block
    # Brighton shows ("SR-190 Big Cottonwood Canyon ..." / Conditions / Dry / Weather / Fair / Restriction / None).
    for i, line in enumerate(lines):
        m = re.match(r"^Road:\s*([A-Za-z ]+?)\s*\|\s*Parking:\s*([A-Za-z ]+?)\s*$", line)
        if m:
            out["road"] = {"route": "SR-210", "closed": not re.match(r"open", m[1], re.I), "events": [],
                           "conditions": [f"Road {m[1].strip().lower()} · parking {m[2].strip().lower()}"]}
            break
        if re.match(r"^SR-?190\b", line):
            block = dict(zip(lines[i + 1:i + 12:1], lines[i + 2:i + 13:1]))
            bits = [block.get("Conditions"), block.get("Weather")]
            restriction = block.get("Restriction")
            if restriction and restriction.lower() != "none":
                bits.append(restriction)
            bits = [b for b in bits if b]
            if bits:
                out["road"] = {"route": "SR-190", "closed": bool(re.search(r"closed", " ".join(bits), re.I)), "events": [],
                               "conditions": [" · ".join(bits)], "updated": next((UPDATED.match(l).group(1) for l in lines[i + 1:i + 3] if UPDATED.match(l) and UPDATED.match(l).group(1)), None)}
            break
    return out


def render_pages(urls, wait_ms=5000):
    """{name: visible text} for each page, rendered in headless Chromium. Empty when Playwright is missing."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("Playwright is not installed; skipping rendered pages.")
        return {}
    texts = {}
    with sync_playwright() as p:
        # Some resort CDNs reset HTTP/2 connections from headless browsers.
        browser = p.chromium.launch(args=["--disable-http2"])
        context = browser.new_context(
            user_agent="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 WeatherWindow/1.0",
            viewport={"width": 1280, "height": 2000},
        )
        context.route("**/*", lambda route: route.abort() if route.request.resource_type in ("image", "media", "font") else route.continue_())
        for name, url in urls.items():
            page = context.new_page()
            try:
                page.goto(url, wait_until="domcontentloaded", timeout=45000)
                page.wait_for_timeout(wait_ms)
                text = page.inner_text("body")
                # Small status badges that sit outside the main text flow (Alta's "Road: Open | Parking: Available").
                extras = page.evaluate("""() => [...document.querySelectorAll('div,span,p,a,li')]
                    .filter(e => e.children.length < 6 && /^\\s*(Road:|SR-?\\d)/.test(e.textContent))
                    .map(e => e.textContent.replace(/\\s+/g, ' ').trim()).filter(t => t.length < 90).slice(0, 4)""")
                texts[name] = (page.url, text + "\n" + "\n".join(extras))
            except Exception as error:  # a slow or broken page shouldn't stop the rest
                print(f"{name} rendered page: {error}")
            finally:
                page.close()
        browser.close()
    return texts


# Pages whose text isn't a daily report (Mohawk's link is its home page, which keeps old notices up).
NO_REPORT = {"Mohawk Mountain"}


def apply_rendered(data, rendered):
    for name, (url, text) in rendered.items():
        report = data.get(name)
        if report is None:
            continue
        parsed = parse_rendered(text)
        note = official_note(name, text, url)
        if note:
            if note.get("stale"):
                parsed = {}
            parsed["report"] = note
        if name in NO_REPORT:
            parsed.pop("report", None)
        for field in ("lifts", "trails", "snow", "season"):
            # The rendered page is read label by label, so it beats the plain-download text match (which has
            # no source) but not a resort's own data feed (Snowbird, Wachusett), which does.
            static = report.get(field) and field not in report.get("sources", {})
            add_field(report, field, parsed.get(field), url, overwrite=bool(static), period="24h" if field == "snow" else None)
        for field in ("snow48", "snow7d", "base", "groomed"):
            add_field(report, field, parsed.get(field), url)
        if parsed.get("report"):
            report["report"] = {**parsed["report"], "url": url}
        road = parsed.get("road")
        if road:
            canyon = CANYONS[road["route"]]
            for resort in canyon["resorts"]:
                if resort in data:
                    data[resort]["road"] = {"label": canyon["label"], **{k: v for k, v in road.items() if k != "route"}, "url": url, "source": f"{name} report"}
        if any(parsed.get(f) for f in FIELDS) and report.get("official_status") != "ok":
            report["official_status"] = "ok"


# ---- UDOT canyon roads (needs a free UDOT Traffic developer key in UDOT_KEY) -------------------
CANYONS = {
    "SR-210": {"label": "Little Cottonwood Canyon (SR-210)", "match": re.compile(r"\bSR[- ]?210\b|little cottonwood", re.I), "resorts": ("Alta", "Snowbird")},
    "SR-190": {"label": "Big Cottonwood Canyon (SR-190)", "match": re.compile(r"\bSR[- ]?190\b|big cottonwood", re.I), "resorts": ("Solitude", "Brighton")},
}


def udot_roads(key, get=None):
    """Closures, restrictions and road conditions for the Cottonwood canyons, keyed by route."""
    get = get or (lambda url: read(url).json())
    base = "https://www.udottraffic.utah.gov/api/v2/get"
    out = {route: {"label": c["label"], "events": [], "conditions": []} for route, c in CANYONS.items()}
    for kind in ("event", "roadconditions", "alerts"):
        try:
            items = get(f"{base}/{kind}?key={key}&format=json")
        except (requests.RequestException, ValueError) as error:
            print(f"UDOT {kind}: {error}")
            continue
        for item in items if isinstance(items, list) else []:
            blob = " ".join(str(v) for v in item.values() if isinstance(v, (str, int, float)))
            for route, c in CANYONS.items():
                if not c["match"].search(blob):
                    continue
                if kind == "roadconditions":
                    text = " · ".join(str(item[k]) for k in ("RoadCondition", "WeatherCondition", "Restriction") if item.get(k) and str(item[k]).lower() not in ("none", "no restrictions", "null"))
                    if text:
                        out[route]["conditions"].append(text)
                else:
                    text = item.get("Description") or item.get("Message") or item.get("EventType") or ""
                    if text:
                        closed = bool(item.get("IsFullClosure")) or bool(re.search(r"\bclos(?:ed|ure)\b|interlodge", text, re.I))
                        out[route]["events"].append({"text": " ".join(str(text).split())[:300], "closure": closed})
    for route in out.values():
        route["closed"] = any(e["closure"] for e in route["events"])
        route["events"] = route["events"][:3]
        route["conditions"] = list(dict.fromkeys(route["conditions"]))[:2]
    return out


def read(url):
    response = requests.get(url, timeout=20)
    response.raise_for_status()
    return response


def clean(node):
    return " ".join(node.text_content().split())


def search(pattern, text):
    match = re.search(pattern, text, re.I)
    return match.group(1) if match else None


def snow_value(value):
    amount = search(r"(\d+(?:\.\d+)?)", value or "")
    return f'{amount}"' if amount is not None else None


def ratio(value):
    values = re.findall(r"\d+", value or "")
    if len(values) == 2 and 0 <= int(values[0]) <= int(values[1]) and int(values[1]) > 0:
        return " / ".join(values)
    return None


def official_note(name, text, url):
    body = " ".join(text.split())
    if name == "Snowbasin":
        block = re.search(r"(?:Christmas Day \([^)]+\):\s*\d+am\s*-\s*\d+pm\s*|Operating Hours:\s*\d+am\s*-\s*\d+pm\s*)(.{60,1300}?)\s*Upcoming Events", body, re.I)
        if block and re.search(r"\b(terrain|grooming|snowmaking|new snow)\b", block[1], re.I):
            return {"text": re.sub(r"^Christmas Day \([^)]+\):\s*\d+am\s*-\s*\d+pm\s*", "", block[1], flags=re.I)[:720], "url": url}
    if name == "Bromley":
        block = re.search(r"Season Snowfall Total\s+(.{50,1600}?)\s*Please note: Uphill", body, re.I)
        if block and re.search(r"snowmakers|snowmaking|groomed|fresh snow", block[1], re.I):
            return {"text": block[1][:720], "url": url}
    if name == "Gunstock" and re.search(r"Opening Day of the [\d/]+ season has been delayed", body, re.I):
        note = "Opening day has been delayed."
        if "making snow at every opportunity" in body.lower():
            note += " Snowmaking continues as weather permits."
        stamp = re.search(r"Updated:\s*(\d+:\d+ [AP]M, [A-Za-z]+ \d+, \d{4})", body, re.I)
        return {"text": note, "url": url, "updated": stamp[1] if stamp else None}
    if name == "Ski Sundown":
        m = re.search(r"Last Updated\s*:?\s*([A-Za-z]+ \d{1,2}, \d{4})", body, re.I)
        if m:
            try:
                age = datetime.now(timezone.utc).date() - datetime.strptime(m[1], "%B %d, %Y").date()
            except ValueError:
                return
            if age.days > 2:
                return {"text": "The official conditions table is out of date. Current lift and trail counts are unconfirmed.", "updated": m[1], "url": url, "stale": True}
        status = re.search(r"\bStatus:\s*(\d+%\s+Open)\b", body, re.I)
        if status and m:
            return {"text": "Terrain status – " + status[1], "updated": m[1], "url": url}


def parse_official(name, page, markup):
    document = html.fromstring(markup)
    for element in document.xpath("//script|//style|//noscript"):
        element.drop_tree()
    content = " ".join(" ".join(document.itertext()).split())
    result = {}
    for field, noun in (("lifts", "lifts"), ("trails", "(?:trails|runs)")):
        value = search(rf"\b(?:open {noun}|{noun} open|{noun})\s*:?\s*({FRACTION})", content)
        if not value:
            match = re.search(rf"(\d+)\s+{noun} open\s*\(of (\d+)\)", content, re.I)
            value = "/".join(match.groups()) if match else None
        result[field] = ratio(value)
    result["snow"] = snow_value(search(rf"\b24[ -]*(?:hours?|hrs?)\s*:?\s*({SNOW})", content))
    season_label = r"(?:season(?: snowfall| total)?|(?:season|year)[ -]to[ -]date)"
    result["season"] = snow_value(search(rf"\b{season_label}\s*:?\s*({SNOW})", content))
    if not result["season"]:
        result["season"] = snow_value(search(
            rf"({SNOW})\s*(?:(?:current )?season snowfall|season total)", content
        ))

    if name == "Alta":
        snow_record = re.search(r'\{[^{}]*"last24"[^{}]*"year_to_date"[^{}]*\}', markup)
        if snow_record:
            record = json.loads(snow_record[0])
            result["snow"] = snow_value(record.get("last24"))
            result["season"] = snow_value(record.get("year_to_date"))

    updates = []
    for node in document.xpath("//main//p|//article//p|//blockquote"):
        announcement = clean(node)
        if not (35 <= len(announcement) <= 500 and RELEVANT.search(announcement)
                and not PROMOTION.search(announcement)):
            continue
        url = next((link for link in node.xpath(".//a/@href") if SOCIAL_POST.match(link)), page)
        entry = {"text": announcement, "url": url}
        if entry not in updates:
            updates.append(entry)
    if name == "Ski Sundown":
        trail_states = document.xpath('//*[@data-header="Currently Open"]/img/@alt')
        if trail_states and set(trail_states) <= {"yes", "no"}:
            result["trails"] = f'{trail_states.count("yes")} / {len(trail_states)}'
    note = official_note(name, content, page)
    if note:
        result["report"] = note
        if note.get("stale"):
            for field in FIELDS:
                result[field] = None
    else:
        for node in document.xpath("//main//p | //article//p"):
            paragraph = " ".join(node.text_content().split())
            if 45 <= len(paragraph) <= 1100 and re.search(r"\b(today|overnight|this morning|opening day|currently)\b", paragraph, re.I) and re.search(r"\b(snowmaking|groomed|fresh snow|inches of snow|trails open|lifts open|powder|opening day)\b", paragraph, re.I) and not re.search(r"tickets|subscribe|book now|discount|season pass|last season", paragraph, re.I):
                result["report"] = {"text": paragraph[:470] + ("…" if len(paragraph) > 470 else ""), "url": page}
                break
    result["updates"] = sorted(updates, key=lambda item: item["url"] == page)[:3]
    result["_youtube"] = next((link for link in document.xpath("//a/@href") if YOUTUBE_CHANNEL.match(link)), None)
    return result


def fetch_official(item):
    name, url = item
    result = {"url": url, "official_status": "unavailable"}
    try:
        response = read(url)
        result.update(parse_official(name, response.url, response.content.decode("utf-8", errors="replace")))
        result.update(url=response.url, official_status="ok" if any(result.get(f) for f in FIELDS) else "unparsed")
    except (requests.RequestException, ValueError) as error:
        print(f"{name}: {error}")

    if name == "Gunstock" and not result.get("report"):
        printable = url.rstrip("/") + "/printer-friendly/"
        try:
            response = read(printable)
            parsed = parse_official(name, printable, response.content.decode("utf-8", errors="replace"))
            for key, value in parsed.items():
                if value and not result.get(key):
                    result[key] = value
        except (requests.RequestException, ValueError) as error:
            print(f"Gunstock printable: {error}")

    if name == "Snowbird":
        try:
            api = "https://api.snowbird.com/api/v1/dor/agent-friendly/snow-reports"
            report = read(api).text
            for field, label, period in (("snow", "24 Hour Total", "24h"), ("season", "Season Total", None)):
                value = snow_value(search(rf"(?m)^{label}:\s*({SNOW})", report))
                add_field(result, field, value, URLS[name], overwrite=True, period=period)
            if result.get("sources"):
                result["official_status"] = "ok"
        except requests.RequestException as error:
            print(f"Snowbird report feed: {error}")

    if name == "Wachusett":
        try:
            api = "https://axiom-api.wachusett.com/api/SnowReport/Status"
            payload = read(api).json()
            for field, key in (("lifts", "Lifts"), ("trails", "Trails")):
                active = [entry for entry in payload.get(key, []) if entry.get("Active")]
                if active and all(isinstance(entry.get("Status", {}).get("Open"), bool) for entry in active):
                    add_field(result, field, f'{sum(entry["Status"]["Open"] for entry in active)} / {len(active)}', URLS[name], overwrite=True)
            report = payload.get("Report", {})
            if str(report.get("NewSnowTimeFrame")) == "24" and isinstance(report.get("NewSnow"), (int, float)):
                add_field(result, "snow", snow_value(str(report["NewSnow"])), URLS[name], overwrite=True, period="24h")
            if result.get("sources"):
                result["official_status"] = "ok"
        except (requests.RequestException, ValueError) as error:
            print(f"Wachusett report feed: {error}")
    channel = result.pop("_youtube", None)
    if channel:
        try:
            announcements = youtube_updates(channel)
            if name == "Killington":
                announcements = [item for item in announcements if not re.search(r"\bPico\b", item["text"], re.I)]
            result["updates"] = (announcements + result.get("updates", []))[:3]
        except (requests.RequestException, ElementTree.ParseError, ValueError) as error:
            print(f"{name} YouTube: {error}")
    return name, result


def youtube_updates(channel):
    channel_id = search(r"/channel/(UC[\w-]{22})", channel)
    if not channel_id:
        channel_id = search(r'"externalId":"(UC[\w-]{22})"', read(channel).text)
    if not channel_id:
        return []
    feed = read(f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}")
    return parse_youtube_feed(feed.content, datetime.now(timezone.utc))


def parse_youtube_feed(markup, now):
    namespace = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
    updates = []
    for entry in ElementTree.fromstring(markup).findall("atom:entry", namespace):
        title = entry.findtext("atom:title", "", namespace)
        video = entry.findtext("yt:videoId", "", namespace)
        published = entry.findtext("atom:published", "", namespace)
        if EXPLAINER.search(title) or not (RELEVANT.search(title) and re.fullmatch(r"[\w-]{11}", video) and published):
            continue
        date = datetime.fromisoformat(published)
        if now - timedelta(days=14) <= date <= now:
            updates.append({"text": title, "url": f"https://www.youtube.com/watch?v={video}"})
    return updates

def add_field(report, field, value, source, *, overwrite=False, period=None):
    if value is not None and (overwrite or not report.get(field)):
        report[field] = value
        report.setdefault("sources", {})[field] = source
        if period:
            report["snow_period"] = period


def ski_utah(data, page, markup):
    document = html.fromstring(markup)
    season_pages = []
    for row in document.xpath('//*[contains(concat(" ", normalize-space(@class), " "), " resort-row ")]'):
        names = row.xpath('.//*[contains(@class, "resort-img")]//img/@alt')
        if not names:
            continue
        name = ALIASES.get(names[0], names[0])
        values = row.xpath('.//dt[normalize-space(.)="24 hours"]/following-sibling::dd[1]')
        if name in data and values and re.fullmatch(SNOW, clean(values[0]), re.I):
            add_field(data[name], "snow", snow_value(clean(values[0])), page, period="24h")
        report_links = row.xpath('.//a[contains(@href, "/go/to/snowreport/")]/@href')
        if name in data and not data[name].get("season") and report_links:
            season_pages.append((name, report_links[0]))

    def read_season(item):
        name, url = item
        try:
            response = read(url)
            resort = html.fromstring(response.content)
            values = resort.xpath('.//dt[normalize-space(.)="year to date"]/following-sibling::dd[1]')
            if values and re.fullmatch(SNOW, clean(values[0]), re.I):
                return name, snow_value(clean(values[0])), response.url
        except (requests.RequestException, ValueError) as error:
            print(f"{name} Ski Utah season report: {error}")
        return name, None, url

    with ThreadPoolExecutor(max_workers=8) as pool:
        for name, value, url in pool.map(read_season, season_pages):
            add_field(data[name], "season", value, url)


def regional_table(data, page, markup):
    # OnTheSnow regional tables. Two layouts: the older one ("Resort Name", "Lifts Open", "Runs Open",
    # "3 Day Snowfall", name in <th scope="row">) and the Dec 2026 redesign ("Resort", "Lifts", "Runs",
    # "Last 3 days", name as the link in the first <td>, plus one-cell summary rows for phones).
    labels = {"lifts": ("Lifts Open", "Lifts"), "trails": ("Runs Open", "Runs"),
              "snow": ("3 Day Snowfall", "Last 3 days")}
    document = html.fromstring(markup)
    for table in document.xpath("//table"):
        headers = [clean(cell) for cell in table.xpath("(.//tr)[1]/th")]
        if not headers or headers[0] not in ("Resort Name", "Resort"):
            continue
        for row in table.xpath(".//tr[position() > 1]"):
            cells = row.xpath("./th[@scope='row'] | ./td")
            if len(cells) != len(headers):
                continue
            names = cells[0].xpath(".//a")
            if not names:
                continue
            name = clean(names[0])
            report = data.get(ALIASES.get(name, name))
            if report is None:
                continue
            values = dict(zip(headers[1:], map(clean, cells[1:])))
            def value(field):
                return next((values[label] for label in labels[field] if label in values), None)
            for field in ("lifts", "trails"):
                add_field(report, field, ratio(value(field)), page)
            snow = value("snow") or ""
            if re.fullmatch(SNOW, snow, re.I):
                add_field(report, "snow", snow_value(snow), page, period="72h")
            opening = values.get("Projected Opening", "")
            if re.fullmatch(r"[A-Z][a-z]{2} \d{1,2}", opening):
                report["projected_opening"] = {"date": opening, "url": page}


def ski_vermont(data, page, markup):
    document = html.fromstring(markup)
    for name in ("Killington", "Stowe", "Jay Peak", "Stratton", "Bromley"):
        links = document.xpath('//div[@class="name"]/a[@data-resort=$name]', name=name)
        if not links:
            continue
        card = links[0].getparent().getparent()
        report = data[name]
        for item in card.xpath('.//div[@class="item"][span]'):
            label = " ".join(item.xpath("./text()")).strip()
            value = clean(item.xpath("./span")[0])
            if label == "Last 24hr Snowfall" and re.fullmatch(SNOW, value, re.I):
                add_field(report, "snow", snow_value(value), page, period="24h")
            elif label in ("Lifts", "Trails"):
                add_field(report, label.lower(), ratio(value), page)


def ski_new_hampshire(data, page, markup):
    document = html.fromstring(markup)
    for name, label in (("Gunstock", "Gunstock Mountain Resort"), ("Loon", "Loon Mountain Resort")):
        heading = document.xpath('//h3/a[normalize-space(.)=$label]', label=label)
        if not heading:
            continue
        card = heading[0].getparent().getparent().getparent()
        content = clean(card)
        if "Opening Soon for Snow Sports" in content:
            data[name]["opening_status"] = {"text": "Opening soon", "url": page}
        for field, noun in (("lifts", "Lifts"), ("trails", "Trails")):
            value = search(rf"({FRACTION})\s+{noun}\b", content)
            add_field(data[name], field, ratio(value), page)


def collect():
    with ThreadPoolExecutor(max_workers=10) as pool:
        data = dict(pool.map(fetch_official, URLS.items()))
    # Each resort's own page as a visitor sees it: fills what the plain download missed, and the written report.
    apply_rendered(data, render_pages(URLS))
    supplemental = [
        ("https://www.skiutah.com/snowreport", ski_utah),
        ("https://www.onthesnow.com/utah/skireport", regional_table),
        ("https://www.onthesnow.com/new-england/skireport", regional_table),
        ("https://skivermont.com/conditions", ski_vermont),
        ("https://www.skinh.com/conditions", ski_new_hampshire),
    ]
    for page, parser in supplemental:
        try:
            parser(data, page, read(page).content.decode("utf-8", errors="replace"))
        except (requests.RequestException, ValueError) as error:
            print(f"{page}: {error}")

    closed_resorts = {
        "Stratton": "vermont/stratton-mountain",
        "Gunstock": "new-hampshire/gunstock",
        "Ski Sundown": "connecticut/ski-sundown",
    }
    for name, slug in closed_resorts.items():
        report = data[name]
        if report.get("lifts") and report.get("trails"):
            continue
        page = f"https://www.onthesnow.com/{slug}/skireport"
        try:
            document = html.fromstring(read(page).content)
            for node in document.xpath("//script|//style|//noscript"):
                node.drop_tree()
            content = " ".join(" ".join(document.itertext()).split())
            opening = search(r"Projected reopening:\s*([A-Z][a-z]{2} \d{1,2})", content)
            if opening:
                report["projected_opening"] = {"date": opening, "url": page}
            for field, label in (("lifts", "Lifts Open"), ("trails", "Runs Open")):
                add_field(report, field, ratio(search(rf"{label}\s+({FRACTION})", content)), page)
        except (requests.RequestException, ValueError) as error:
            print(f"{name} supplemental resort page: {error}")

    key = os.environ.get("UDOT_KEY", "").strip()
    if key:
        roads = udot_roads(key)
        checked_roads = datetime.now(timezone.utc).isoformat()
        for route in roads.values():
            route["checked"] = checked_roads
        for route, canyon in CANYONS.items():
            if roads[route]["events"] or roads[route]["conditions"]:
                for name in canyon["resorts"]:
                    data[name]["road"] = {**data[name].get("road", {}), **roads[route], "source": "UDOT Traffic"}
    if data["Gunstock"].get("opening_status"):
        data["Gunstock"].pop("projected_opening", None)
    checked = datetime.now(timezone.utc).isoformat()
    for name, report in data.items():
        if (name == "Gunstock" and not report.get("report") and
                not report.get("lifts") and not report.get("trails") and checked[:10] == "2026-12-16"):
            report["report"] = {"text": "Opening day was delayed. The resort listed 0 of 8 lifts and 0 of 44 trails open, with no replacement date confirmed.",
                                "url": URLS[name].rstrip("/") + "/printer-friendly/",
                                "updated": "Dec 14, 2026 · checked Dec 16", "stale": True}
        # Briefly retain a dated, manually verified notice during HTTP 503s.
        # Never treat the prior winter's counts as current.
        if (name == "Ski Sundown" and not report.get("report") and
                not any(report.get(k) for k in FIELDS) and checked[:10] == "2026-12-16"):
            report["report"] = {"text": "The resort is asking visitors to watch for snowmaking updates. Its conditions table still shows March 30, 2026.",
                                "url": URLS[name], "updated": "Checked Dec 16, 2026", "stale": True}
        if report.get("report"):
            report["official_status"] = "stale" if report["report"].get("stale") else "ok"
            if name == "Gunstock":
                report.pop("opening_status", None)
                report.pop("projected_opening", None)
        report["checked"] = checked
        report["status"] = "ok" if report.get("report") or any(report.get(field) for field in FIELDS) else "unavailable"
        count = sum(bool(report.get(field)) for field in FIELDS)
        print(f"{name}: {count}/{len(FIELDS)} statistics, official source {report['official_status']}")
    if not any(report["status"] == "ok" for report in data.values()):
        raise SystemExit("All reports are empty. Keeping the published snapshot.")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=Path("snow-reports/reports.json"))
    args = parser.parse_args()
    args.output.write_text(json.dumps(collect(), indent=2, ensure_ascii=False) + "\n")
