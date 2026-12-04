import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
from xml.etree import ElementTree


from lxml import html
import requests

URLS = {'Deer Valley': 'https://www.deervalley.com/explore-the-mountain/mountain-report',
 'Park City': 'https://www.parkcitymountain.com/the-mountain/mountain-conditions/snow-and-weather-report.aspx',
 'Alta': 'https://www.alta.com/weather',
 'Snowbird': 'https://www.snowbird.com/mountain-report/',
 'Solitude': 'https://www.solitudemountain.com/mountain-and-village/conditions-and-maps',
 'Brighton': 'https://www.brightonresort.com/conditions',
 'Snowbasin': 'https://www.snowbasin.com/the-mountain/conditions/',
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
PROMOTION = re.compile(r"purchase|discount|book now|pass sale|college pass|last chance|scroll down|download the app|measurements are taken|description of how|historical snowfall|watch the mountain", re.I)
YOUTUBE_CHANNEL = re.compile(
    r"https?://(?:www\.)?youtube\.com/(?:channel/UC[\w-]{22}|@[\w.-]+|user/[\w.-]+)(?:/|$)", re.I
)
SOCIAL_POST = re.compile(
    r"https://(?:www\.)?(?:(?:x|twitter)\.com/[^/]+/status/\d+|"
    r"instagram\.com/(?:p|reel)/[\w-]+|facebook\.com/[^/]+/posts/[^/?#]+)(?:[/?#]|$)", re.I
)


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

    if name == "Snowbird":
        try:
            api = "https://api.snowbird.com/api/v1/dor/agent-friendly/snow-reports"
            report = read(api).text
            for field, label, period in (("snow", "24 Hour Total", "24h"), ("season", "Season Total", None)):
                value = snow_value(search(rf"(?m)^{label}:\s*({SNOW})", report))
                add_field(result, field, value, api, overwrite=True, period=period)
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
                    add_field(result, field, f'{sum(entry["Status"]["Open"] for entry in active)} / {len(active)}', api, overwrite=True)
            report = payload.get("Report", {})
            if str(report.get("NewSnowTimeFrame")) == "24" and isinstance(report.get("NewSnow"), (int, float)):
                add_field(result, "snow", snow_value(str(report["NewSnow"])), api, overwrite=True, period="24h")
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
        if not (RELEVANT.search(title) and re.fullmatch(r"[\w-]{11}", video) and published):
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
    document = html.fromstring(markup)
    for table in document.xpath("//table"):
        headers = [clean(cell) for cell in table.xpath("(.//tr)[1]/th")]
        if not headers or headers[0] != "Resort Name":
            continue
        for row in table.xpath(".//tr[th[@scope='row']]"):
            names = row.xpath("./th/a")
            if not names:
                continue
            name = clean(names[0])
            report = data.get(ALIASES.get(name, name))
            if report is None:
                continue
            values = dict(zip(headers[1:], map(clean, row.xpath("./td"))))
            for field, label in (("lifts", "Lifts Open"), ("trails", "Runs Open")):
                add_field(report, field, ratio(values.get(label)), page)
            snow = values.get("3 Day Snowfall", "")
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

    if data["Gunstock"].get("opening_status"):
        data["Gunstock"].pop("projected_opening", None)
    checked = datetime.now(timezone.utc).isoformat()
    for name, report in data.items():
        report["checked"] = checked
        report["status"] = "ok" if any(report.get(field) for field in FIELDS) else "unavailable"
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
