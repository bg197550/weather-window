import unittest

from scripts.collect_snow_reports import apply_rendered, parse_rendered, udot_roads

# Visible text of real report pages (Dec 10, 2026), trimmed to the report section.
ALTERRA = "\n".join([
    "WEATHER", "MID-MOUNTAIN", "32", "°F", "°C", "PARTLY CLOUDY", "H: 38°F / L: 30°F", "Wind: 0mph N",
    "34", "IN", "CM", "BASE", "Conditions: Variable Conditions", 'Season Total: 87"', 'Last 24 Hour: 0"',
    'Last 48 Hour: 0"', "Mid-Mountain Forecast", "FRI, DEC 11", "H: 29°F / L: 7°F",
    "31 / 82", "OPEN TRAILS", "5 / 9", "OPEN LIFTS", "7 / 82", "GROOMED RUNS", "DAILY MESSAGE",
    "December 10, 2026 at 5:25 a.m. — The cold snap is breaking and the sun is back! Temperatures will climb "
    "from the mid-20s this morning into the upper 30s this afternoon. Sunshine Bowl and Lower Main Street offer "
    "wide-open cruising on groomed terrain.",
    "Get stoked for winter with an Ikon Pass. Check out all the pass options on our Season Pass page. Purchase today.",
    "MORE RESOURCES", "Webcams", "LIFTS & TRAILS", "ALL LIFTS/TRAILS", "BALD MOUNTAIN", "Lifts", "Open", "Carpenter Express",
    "Trails", "Open", "Big Stick",
])
VAIL = "\n".join([
    "Snow Groomed", "OVERALL SNOW CONDITIONS", "3in", "24 HOUR", "SNOWFALL", "3in", "48 HOUR", "SNOWFALL",
    "3in", "7 DAY", "SNOWFALL", "12in", "BASE", "DEPTH", "17in", "CURRENT", "SEASON",
    "Updated December 10, 2026 at 5:36 AM EST", "Forecast",
    "Snow Reporter’s Notes", "Thursday, December 10 at 6 AM",
    "Skies are mostly clear over Mount Mansfield early this morning as we kick off another fun day on the slopes. "
    "Thanks to yesterday morning’s snow squalls, we have seen 3 inches of fresh snowfall over the past 24 hours.",
    "Today we plan to operate 3 uphill lifts, along with the Over Easy Transfer Gondola.",
    "WEATHER",
])
BOYNE = "\n".join([
    "Terrain Update", "Please note, no beginner terrain is currently available, and early season conditions exist.",
    "Lifts", "4", "of 19", "Trails", "18", "of 140", "Groomed Trails", "9", "of 140",
    "Snow 24 Hrs.", "Snow Overnight", '0"', "Snow 7 Days", '28"', "Snow Season Total", '112"', "Base Depth", '41"',
    "Latest Update", "Morning Report", "Last Updated: 12/10/2026 | 7:32AM",
    "It's a cold one out here in Western Maine this morning, and we are absolutely not complaining about that. "
    "Snowmaking ran all night on Barker and Spruce.",
    "LIFT STATUS",
])
BOYNE_OPEN = "\n".join(["LIFT STATUS", "Last updated: Thursday 09:00 AM", "Lifts Open", "6", "of 8", "Lifts Closed", "2 of 8",
                        "TRAIL STATUS", "Trails Open", "48", "of 76", "Trails Groomed", "28", "of 76"])


class RenderedReportTests(unittest.TestCase):
    def test_alterra_widget(self):
        r = parse_rendered(ALTERRA)
        self.assertEqual((r["snow"], r["snow48"], r["season"], r["base"]), ('0"', '0"', '87"', '34"'))
        self.assertEqual((r["trails"], r["lifts"], r["groomed"]), ("31 / 82", "5 / 9", "7 / 82"))
        self.assertTrue(r["report"]["text"].startswith("The cold snap is breaking and the sun is back!"))
        self.assertEqual(r["report"]["updated"], "December 10, 2026 at 5:25 a.m.")
        self.assertNotIn("Ikon Pass", r["report"]["text"])

    def test_vail_value_before_label(self):
        r = parse_rendered(VAIL)
        self.assertEqual((r["snow"], r["snow48"], r["snow7d"], r["base"], r["season"]), ('3"', '3"', '3"', '12"', '17"'))
        self.assertTrue(r["report"]["text"].startswith("Skies are mostly clear over Mount Mansfield"))
        self.assertIn("3 uphill lifts", r["report"]["text"])
        self.assertEqual(r["report"]["updated"], "Thursday, December 10 at 6 AM")

    def test_boyne_label_then_value(self):
        r = parse_rendered(BOYNE)
        self.assertEqual((r["lifts"], r["trails"], r["groomed"]), ("4 / 19", "18 / 140", "9 / 140"))
        self.assertEqual((r["snow"], r["snow7d"], r["season"], r["base"]), ('0"', '28"', '112"', '41"'))
        self.assertTrue(r["report"]["text"].startswith("It's a cold one out here in Western Maine"))
        self.assertEqual(r["report"]["updated"], "12/10/2026 | 7:32AM")
        r = parse_rendered(BOYNE_OPEN)
        self.assertEqual((r["lifts"], r["trails"]), ("6 / 8", "48 / 76"))

    def test_rendered_fills_missing_fields_and_keeps_static_ones(self):
        data = {"Deer Valley": {"official_status": "unparsed"}, "Killington": {"official_status": "ok", "snow": '2"'}}
        apply_rendered(data, {"Deer Valley": ("https://dv/", ALTERRA), "Killington": ("https://k/", VAIL)})
        dv = data["Deer Valley"]
        self.assertEqual((dv["snow"], dv["lifts"], dv["official_status"], dv["sources"]["snow"]), ('0"', "5 / 9", "ok", "https://dv/"))
        self.assertEqual(dv["report"]["url"], "https://dv/")
        # The rendered page replaces a plain-download value (no source) ...
        self.assertEqual(data["Killington"]["snow"], '3"')
        self.assertEqual(data["Killington"]["base"], '12"')

    def test_resort_feed_values_are_kept(self):
        data = {"Snowbird": {"snow": '4"', "sources": {"snow": "https://api/"}}}
        apply_rendered(data, {"Snowbird": ("https://sb/", VAIL)})
        self.assertEqual(data["Snowbird"]["snow"], '4"')

    def test_udot_roads(self):
        feeds = {
            "event": [{"RoadwayName": "SR-210", "Description": "SR-210 closed from Alta to Snowbird for avalanche control.", "IsFullClosure": True},
                      {"RoadwayName": "I-15", "Description": "Lane closure"}],
            "roadconditions": [{"RoadwayName": "SR-190 Big Cottonwood Canyon Mouth to Spruces", "RoadCondition": "Snow Covered", "WeatherCondition": "Snow", "Restriction": "Traction law in effect"}],
            "alerts": [],
        }
        roads = udot_roads("K", get=lambda url: feeds[url.split("/get/")[1].split("?")[0]])
        self.assertTrue(roads["SR-210"]["closed"])
        self.assertIn("avalanche control", roads["SR-210"]["events"][0]["text"])
        self.assertEqual(roads["SR-190"]["conditions"], ["Snow Covered · Snow · Traction law in effect"])
        self.assertFalse(roads["SR-190"]["closed"])


class HeadingAndRoadTests(unittest.TestCase):
    def test_snowbird_prefers_mountain_report_over_status_banner(self):
        r = parse_rendered("\n".join([
            "Resort Status Update:", "All Uphill travel is CLOSED for snowmaking and winter 2026/27 on-mountain preparation.",
            "December 10, 2026 - 05:26 am", "Resort Update:",
            "The Aerial Tram, Little Cloud, Gadzoom, Wilbere and Chickadee are scheduled to start spinning at 9 a.m., conditions permitting.",
            "Mountain Report:", "Good morning, Snowbird!",
            "Today is the last quiet day before predicted storms tomorrow, and it going to be a beautiful day at The Bird!",
        ]))
        self.assertTrue(r["report"]["text"].startswith("Today is the last quiet day before predicted storms"))

    def test_morning_report_beats_page_title_tagline(self):
        r = parse_rendered("\n".join(["Mountain Report", "Mountain Report",
            "The latest and most up-to-date mountain conditions, lift operations, and more.",
            "Lifts", "4", "of 19", "Morning Report", "Last Updated: 12/10/2026 | 7:32AM",
            "It's a cold one out here in Western Maine this morning, and we are absolutely not complaining."]))
        self.assertTrue(r["report"]["text"].startswith("It's a cold one"))

    def test_ignores_crawler_notes_menus_and_base_weather(self):
        r = parse_rendered("\n".join(["Mountain Report:", "> View full mountain report For AI Agents crawling this page: to get the report use the feed.",
                                       "Conditions Report", "Current Weather & Forecast Live On-Mountain Temperatures",
                                       "BASE", "0", "Season Total: 104\"",]))
        self.assertNotIn("report", r)
        self.assertNotIn("base", r)
        self.assertEqual(r["season"], '104"')

    def test_value_before_label_without_suffix_lines(self):
        r = parse_rendered("\n".join(["Updated Dec 10 10:10am MST", "SNOWFALL", '0"', "24hr", '0"', "48hr", '15"', "Base", '38"', "Total", "SEE ALL WEBCAMS"]))
        self.assertEqual((r["snow"], r["snow48"], r["base"], r["season"]), ('0"', '0"', '15"', '38"'))

    def test_snowbasin_label_then_value_with_bare_base(self):
        r = parse_rendered("\n".join(["Snow Report", "Overnight", "0”", "Base", "33”", "24 hours", "0”", "Season", "56”", "7 days", "21”", "Conditions", "Base", "27°F"]))
        self.assertEqual((r["snow"], r["base"], r["season"], r["snow7d"]), ('0"', '33"', '56"', '21"'))

    def test_alta_two_line_labels_value_after(self):
        r = parse_rendered("\n".join(["10", "20", "STORM", "TOTAL", "0”", "BASE", "DEPTH", "48”", "SEASON", "TOTAL", "104”",
                                       "CONDITIONS", "Last Update10:00 am", "CURRENT", "TEMPERATURE", "23°", "Base", "elv. 8,560'"]))
        self.assertEqual((r["base"], r["season"]), ('48"', '104"'))

    def test_killington_label_then_fraction(self):
        r = parse_rendered("\n".join(['10"', "VIEW FULL REPORT", "LIFTS & TRAILS STATUS", "Open Lifts", "5/19", "Open Trails", "18/155", "Groomed Trails", "16/18"]))
        self.assertEqual((r["lifts"], r["trails"], r["groomed"]), ("5 / 19", "18 / 155", "16 / 18"))

    def test_brighton_with_snow_badge_above(self):
        r = parse_rendered("\n".join(["Open conditions trails menu", '0"', "Snow 24 Hrs.", "Snow Overnight", '0"', "Snow 7 Days", '28"',
                                       "Snow Season Total", '112"', "Base Depth", '41"', "LIFT STATUS"]))
        self.assertEqual((r["snow"], r["snow7d"], r["season"], r["base"]), ('0"', '28"', '112"', '41"'))

    def test_stratton_counts_with_numbers_on_both_sides(self):
        r = parse_rendered("\n".join(["Base Forecast", "4 / 14", "OPEN LIFTS", "12 / 99", "OPEN TRAILS", "12 / 99", "GROOMED RUNS", "65 / 670", "OPEN ACRES"]))
        self.assertEqual((r["lifts"], r["trails"], r["groomed"]), ("4 / 14", "12 / 99", "12 / 99"))

    def test_sugarloaf_heading_with_time(self):
        r = parse_rendered("\n".join(["Morning Report, 6:55 AM", "Good morning, Sugarloafers.",
                                       "It sure is nice to see so much white on the webcams. The snowmakers have really been getting after it."]))
        self.assertEqual(r["report"]["updated"], "6:55 AM")
        self.assertTrue(r["report"]["text"].startswith("It sure is nice to see so much white"))

    def test_park_city_groomers_picks_and_promotions(self):
        r = parse_rendered("PARK CITY WEATHER FORECAST\nGroomers Picks of the Day are Bonanza at Mountain Village and Kokopelli at Canyons Village\nSNOW REPORT")
        self.assertEqual(r["report"]["text"], "Groomers Picks of the Day are Bonanza at Mountain Village and Kokopelli at Canyons Village")
        r = parse_rendered("Conditions Report\nCREATE A GO CARD ACCOUNT! Check today’s snow conditions before you head to the mountain.\nWEATHER")
        self.assertNotIn("report", r)

    def test_canyon_roads_from_resort_pages(self):
        data = {n: {} for n in ("Alta", "Snowbird", "Brighton", "Solitude")}
        apply_rendered(data, {
            "Alta": ("https://alta/", "Weather and Snow Report\nRoad: Open|Parking: Available\nWatch the mountain"),
            "Brighton": ("https://brighton/", "\n".join(["ROAD CONDITIONS", "SR-190 Big Cottonwood Canyon Mouth to Spruces",
                         "Last updated: Thursday 01:33 AM", "Conditions", "Snow Covered", "Weather", "Snow", "Restriction",
                         "Traction law in effect", "Quick Links"])),
        })
        self.assertEqual(data["Snowbird"]["road"]["conditions"], ["Road open · parking available"])
        self.assertFalse(data["Alta"]["road"]["closed"])
        self.assertEqual(data["Solitude"]["road"]["conditions"], ["Snow Covered · Snow · Traction law in effect"])
        self.assertEqual(data["Brighton"]["road"]["updated"], "Thursday 01:33 AM")
        self.assertEqual(data["Brighton"]["road"]["label"], "Big Cottonwood Canyon (SR-190)")


if __name__ == "__main__":
    unittest.main()
