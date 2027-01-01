# weather-window
NOAA outlooks and local forecasts for Utah and New England

## Navigation

Every page shares one section bar: **Forecast · Radar · Webcams · Snow report · Precip models · Long range**, with a Utah / New England switch. On phones it becomes a bottom tab bar (Forecast, Radar, Cams, Snow, More); Precip models, Long range, the region switch and a Surf link sit under More. The region you pick is remembered on the device and used by every page, and Forecast reopens the last place you viewed in that region. With no link, the site opens on the forecast and, if location access is allowed, jumps to the closest listed place.

## What's on the dashboard

- **Forecast** (`#utah/...`, `#ne/...`): location pills on desktop, a location dropdown (both regions) on phones, plus a ⌖ closest-forecast button and refresh. The default Forecast view shows the current nearby observation and every full NWS forecast period, grouped by local day with day/night cards and expandable hourly tables and charts. Insights holds the period summary, derived forecast patterns, separate temperature/precipitation charts for 24/48 hours and the 7-day strip. Legacy overview and discussion URLs open Forecast. On desktop these share one screen; on phones they stack in that order, and resorts with separate peak and mid-mountain forecasts get one Peak / Mid toggle that switches all three. The full NWS Area Forecast Discussion has its own **Forecast discussion** tab in the section bar, between Forecast and Insights (`#utah/<place>/afd`). Insights, model comparison and (Utah) mountain profile are tabs on desktop and a "More for …" list on phones. Each resort links to its webcams, the snow report and the avalanche forecast.
  - **Same-grid points**: NWS forecasts use ~2.5 km grid squares. When a resort's peak and mid-mountain points fall in the same square they are shown as one forecast ("Peak & mid mountain") instead of two identical cards.
  - **Grid elevation note**: when the NWS grid averages 500 ft or more below (or above) a point, the card says so, e.g. Stowe's summit grid is about 1,000 ft below Mt. Mansfield.
  - **Observations**: each Utah point tries on-mountain stations first (`OBS_STATIONS` in `assets/common.js`), then the NWS nearest-station list. Readings older than 2 hours are not shown as current; the card says no station has reported recently.
- **Weather Stations** (`stations.html`, linked beside Current conditions on Deer Valley's Forecast page): the resort's seven stations, summit to base, from the NWS feed. Each value is the newest one reported in the last 2 hours; the gust is the strongest in the past hour. Stations are listed in `assets/stations.js`.
- **Radar**: NOAA NEXRAD base reflectivity loop (last 50 minutes) from the Iowa Environmental Mesonet on an OpenStreetMap basemap, with presets for the Wasatch, northern Utah, Boston, and southern/northern New England, plus the NWS station loops and an embedded [Windy](https://www.windy.com/) radar map. Place names are labeled on the map; labels that would overlap are hidden until you zoom in.
- **Webcams** (`webcams/`): resort cameras for Utah and New England (Killington, Stratton, Stowe, Jay Peak, Bromley, Gunstock, Loon, Sunday River, Sugarloaf, Wachusett, Ski Sundown and Mohawk Mountain). Feeds are the resorts' own public embeds (HDRelay, YouTube, CamStreamer, Brown Rice, WetMet, Angelcam, Roundshot, PrismCam); HDRelay cameras play live video and fall back to a 30-second still if the stream drops.
- **Precip models**: a table of all 10 models at every forecast location (bold = highest model at that place; click a model to map it), then the selected model's map with its legend on top, and the Windy animation.
- **Long range**: NOAA CPC temperature and precipitation outlook maps, plus the WPC and CPC snowfall outlook maps. The regional guidance built by `scripts/update-long-range.mjs` isn't shown on the page; Ask AI uses it to answer long range questions.

The URL keeps the current section, location and view (for example `#utah/deer-valley/mountain`), so views can be bookmarked. Open pages refresh their data every 15 minutes while visible. No API keys are used.

## Snow Report (`snow/`)

Resorts (NWS gridded snowfall 24/48/72 h at mid-mountain and peak, snow level, avalanche links, mountain alerts), Models (16-day GFS / ECMWF / AIFS / GEM snowfall by resort), Snowpack (measured USDA NRCS SNOTEL depth, 24 h and 7-day change, SWE) and Hourly (NWS 48-hour chart plus the point forecast for any resort). Utah only.

## US snow outlook (`us-snow.html`)

Snow section → **US outlook**. A national 7-day snow outlook, rebuilt every 6 hours by `.github/workflows/update-us-snow.yml` (`scripts/update-us-snow.mjs` → `us-snow.json` on the `data` branch):

- A headline and a written outlook for each region (Pacific Northwest, California, Northern Rockies, Utah, Colorado, Southwest, Upper Midwest, New England, New York, Mid-Atlantic): how big, when most of it falls, the top ski areas, the model spread and any rain.
- A map of 7-day (or single-day) snowfall at about 70 ski areas. Utah and New England use the same summit forecast as Forecast range; other US areas use the NWS snowfall grid, then NOAA's National Blend of Models once the local office's grid ends (many stop at 3 days); Canada uses the mean of ECMWF, GFS and GEM (Open-Meteo, mid-mountain). `scripts/sync-us-snow.mjs` does this, run by both the US map and snow outlook jobs before they publish.
- NOAA Weather Prediction Center maps (snow odds, precipitation and forecast charts; only those the job could load are listed) and the WPC forecasters' headlines.
- A day-by-day table for every ski area.

## One forecast, many views

Rules that keep every page telling the same story (`assets/snowcore.js`, checked by `tests/snowcore.test.mjs` and `tests/story.test.mjs`):

- **One snow forecast per mountain**, for the summit: Snow forecast, All mountains, Snow map, Insights, the Forecast page's snow line, the US map and Ask AI all read it. It is always written as the middle number with its likely range.
- **One "likely"**: the 10th–90th percentile of the runs. **One confidence** per storm: the story's.
- **Totals are whole days** (each ends at 6am), so "Next 5 days" is the sum of the first five day cards.
- **One number per single model** (`SnowCore.modelWindow` / `modelDay`): the Forecast range lines, the storm table, the story and Model comparison (peak). Precip models shows raw model snowfall, labeled as raw, beside the site forecast.
- **Models and the likely range share one scale**: the runs are scaled to NWS, so the global models' lines are too, only ever down (`SnowCore.modelCum`); HRRR and NBM are shown as they are. The storm table also lists the unadjusted amount, and a note says when NWS and the typical unadjusted run are far apart.
- **A fix never reads as a forecast change**: raise `METHOD_V` when the calculation changes; runs from another version aren't compared.
- **Every build is checked**: `scripts/check-consistency.mjs` runs on all mountains after each outlook build and puts warnings on the job.
- **Water, snow and ratio agree**: water is the NWS liquid while its grid lasts, then the ensemble median. High and low temperatures follow NWS while its grid lasts.
- **Snow level** uses the model's temperature at the forecast elevation as well as at 700 mb, so cold air dammed at low levels is not called rain; at summits below about 4,300 ft it also uses 850 mb (~4,800 ft), so a warm layer aloft is not called snow.
- When NWS sits outside 9 in 10 runs, the page says so instead of hiding it in a lopsided range.

## Offline

`sw.js` keeps the last copy of each page and of the forecast data (NWS, Open-Meteo, the long-range and SNOTEL files), so the dashboard still opens without signal; a banner says you're offline and each card keeps its issue time. Map tiles, radar loops, webcams and videos are never cached.

## Data jobs

Both GitHub Actions jobs publish to the `data` branch (not `main`), so refreshes don't add commits to the site's history or trigger site rebuilds, and they run one at a time so neither overwrites the other's file:

- `.github/workflows/update-long-range.yml` → `data/long-range.json` every 6 hours. The script parses each CPC horizon and each region's ensemble guidance independently; if a source is unreachable it keeps the previous data for that part and records it in `warnings`.
- `.github/workflows/update-snotel.yml` → `data/snotel.json` hourly.

The copy of `data/long-range.json` on `main` is only a fallback.

## AI feed (`ai/` on the `data` branch)

So Claude (or any assistant) can answer questions about the dashboard in a chat, `.github/workflows/update-ai-feed.yml` opens every page in headless Chromium about every hour: each run starts the next one itself, and the schedule and the other data jobs restart that chain if it stops; each run also starts the snow outlook, SNOTEL or resort snow report job when one has fallen well behind (`scripts/capture-pages.mjs`, running this checkout's own code) and `scripts/build-ai-feed.mjs` writes what they show:

- `ai/summary.md`: every place in a few lines (next NWS periods, alerts, snow totals, each model's 5-day snow).
- `ai/locations/<id>.md` and `.json` for every Utah and New England place, towns included: alerts, current observation, every NWS period at every point, the next 48 hours, the site's snow forecast, and each model (ECMWF, GFS, ICON, GEM, HRRR, NBM, GEFS and ECMWF ensembles) by window (24 h to 15 days), by day and by Insights storm, with snow, water and timing, then the Forecast, Insights and Snow page text.
- `ai/discussions/<OFFICE>.txt`: the latest NWS Area Forecast Discussion for each office the places use, with its issue time.
- `ai/pages/*.txt`: long range, All mountains, Snowpack, each mountain's Snow forecast and the US outlook.
- `ai/index.json`: what's where and when it was captured.

Each run replaces the previous copy (the data branch is a single commit), so nothing accumulates. A section a run couldn't read keeps its last good copy, labeled with its own time (`carriedOver`). The snow outlook job also refreshes the feed's snow and model numbers after each build. Insights leaves a plain copy of its storms on `window.insLast` for the capture; nothing on the page reads it.

## Code layout

| File | What it holds |
| --- | --- |
| `index.html`, `snow/index.html`, `webcams/index.html` | Page markup only |
| `assets/nav.js`, `assets/nav.css` | Shared section bar, phone tab bar, remembered region, offline banner, service worker registration |
| `assets/common.js` | Locations, observation stations, resort→webcam links, and helpers shared by the Weather and Snow pages (NWS requests, hourly chart, resort snow table, snowfall models) |
| `assets/app.js`, `assets/app.css` | Weather page (forecast, radar, precip models, long range); `app.css` is also the Snow page's base stylesheet |
| `assets/snow.js`, `assets/snow.css` | Snow Report page |
| `assets/webcams.js`, `assets/webcams.css` | Webcams page and camera list |
| `assets/theme.css` | Shared colour palette (CSS variables) and the visual refresh; loaded last on every page |
| `sw.js` | Offline cache |

Asset links carry a `?v=` date; bump it in the HTML pages when you change an asset so phones don't mix old and new files. To change a colour site-wide, edit the variables at the top of `assets/theme.css`.

The app bar (Weather / Surf / Snow and Ask AI) comes from the shared `suite.css`/`suite.js` served by Surf Window. New England locations include NH Seacoast (North Hampton), which the Surf Window beaches in New Hampshire link to.

## Comparison and webcam updates

- Model comparison aligns model guidance by date, retains missing-data gaps, uses consistent GFS / ECMWF / GEM colors, adds snowfall comparison in Utah, and shows selected-day ranges and data retrieval context. Retrieval time is not a model run timestamp.
- Mountain profile aligns mid/peak periods, retains wind-range maxima and unavailable values, and shows grid elevations, forecast issue times, selected-period freezing context, and the lowest snow level during snowfall in the next 72 hours when provided.
- Webcam directories group resorts by area and support search and feed-type filters without reloading feeds. A resort player is unverified until playback can be observed; HLS video is labeled playing only on a playback event. Still-image labels report load time, not camera capture time, and recover after a successful reload.
## Forecast story (Insights)

- A headline states the stakes when the outcome is wide open (the NWS discussion describes a much snowier scenario than the models at this point, or a meaningful share of ensemble runs reach a higher threshold) or the storm is big.
- Each storm lists scenarios from every ensemble run (low / most likely / high, and how many runs reach 1, 3, 6 or 12″), a confidence rating, the trend since yesterday's model runs, and — from the NWS Area Forecast Discussion — the forecasters' scenario sentences, the sentence on what decides the outcome, and a heads-up when their amounts are well above the models here.
- Storm track: water at a transect of mountain points (Idaho/Tetons through northern, central and southern Utah to western Colorado; Vermont to Cape Cod in New England) says where the storm's core goes. The models line (ECMWF, GFS, GEM, ICON, and the HRRR inside 48 hours) appears only when they disagree here or put the heaviest snow in different places, with the reason when there is a signal (trough depth at 500 mb, core position).
- "Likely" is the 10th–90th percentile of the ensemble runs, here and on every page; "half the runs" is the middle half.
- Big picture: the 10-day pattern by day (ridge or trough overhead, northwest, southwest or fast west flow) from 500 mb heights at three points along our latitude, the Climate Prediction Center's 6–10 and 8–14 day reasoning for the region, and the NWS forecasters' pattern sentence.
- Official forecast: each storm shows the NWS grid snowfall for the spot and the National Blend of Models (the starting point for NWS forecasts, fetched at the summit for ski areas). The NWS discussion's exceedance odds ("~60% chance of exceeding 12″ … Cottonwoods") and blend percentiles are read into an "NWS odds" line. When the official numbers run far above the ensemble, the headline, summary and a heads-up say so, with the causes forecasters name (lake effect, northwest flow, snow-growth zone) and why coarse global ensembles miss them.
- A multi-day stretch the forecasters describe as one ("The Friday-Wednesday period …") is noted in the summary.
- The recent-snow recap only reports a storm when at least one SNOTEL site gained an inch of depth.
- Storms the model average splits but one model keeps wet in between (0.15″+ of water in 36 hours or less) are treated as one storm; a gap a model shows some precipitation in is never called simply dry.

- Run regression checks with `node --test tests/*.test.mjs`.
