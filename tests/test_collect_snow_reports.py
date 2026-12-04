import datetime
import unittest

from scripts.collect_snow_reports import parse_official, parse_youtube_feed, regional_table


class SnowReportTests(unittest.TestCase):
    def test_source_labels_keep_forecast_and_projected_dates_out_of_statistics(self):
        data = {"Jay Peak": {}, "Bromley": {}}
        regional_table(data, "https://example.org/", """
            <table><tr><th>Resort Name</th><th>Runs Open</th><th>Lifts Open</th>
            <th>3 Day Snow Forecast</th><th>3 Day Snowfall</th></tr>
            <tr><th scope="row"><a>Jay Peak</a>, Vermont</th>
            <td>5 / 82</td><td>1 / 9</td><td>8"</td><td>0"</td></tr></table>
            <table><tr><th>Resort Name</th><th>Projected Opening</th><th>3 Day Snow Forecast</th></tr>
            <tr><th scope="row"><a>Bromley Mountain</a></th><td>Dec 11</td><td>4"</td></tr></table>
        """)
        self.assertEqual(data["Jay Peak"]["trails"], "5 / 82")
        self.assertEqual(data["Jay Peak"]["lifts"], "1 / 9")
        self.assertEqual(data["Jay Peak"]["snow"], '0"')
        self.assertEqual(data["Jay Peak"]["snow_period"], "72h")
        self.assertNotIn("snow", data["Bromley"])
        self.assertEqual(data["Bromley"]["projected_opening"]["date"], "Dec 11")

    def test_official_report_reads_closed_terrain_and_season_total(self):
        report = parse_official("Example", "https://example.org/",
                                '<main><p>0 Trails Open (of 27)</p><p>4” Season Snowfall Total</p></main>')
        self.assertEqual(report["trails"], "0 / 27")
        self.assertEqual(report["season"], '4"')

    def test_feed_keeps_recent_relevant_posts(self):
        now = datetime.datetime.fromisoformat("2026-12-04T10:00:00+00:00")
        feed = """
            <feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
              <entry><title>New snow this morning</title><yt:videoId>abcdefghijk</yt:videoId>
              <published>2026-12-04T08:00:00+00:00</published></entry>
              <entry><title>New snow in November</title><yt:videoId>lmnopqrstuv</yt:videoId>
              <published>2026-11-01T08:00:00+00:00</published></entry>
            </feed>
        """
        self.assertEqual(parse_youtube_feed(feed, now), [{
            "text": "New snow this morning", "url": "https://www.youtube.com/watch?v=abcdefghijk",
        }])
