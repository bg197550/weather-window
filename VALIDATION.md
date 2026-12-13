# Website validation

15 automated regression checks passed, covering Forecast/Insights routing and hourly expansion, date alignment across models, missing values, model spreads, chart gaps and stable colors, mountain period alignment and wind ranges, webcam labels and source links, non-reloading search/filtering, and still-image error recovery. JavaScript syntax checks passed for app.js and webcams.js.

No desktop apps or browsers were controlled for this update. Desktop/mobile visual review and live third-party feed playback have not been verified. Embedded resort-player health cannot reliably be inferred across origins and is labeled unverified. Existing forecast and camera source URLs are retained.

## Playwright audit (2026-12-13)

Every section (Forecast, Insights, Radar, Precip models, Long range, Snow, Webcams, Snow Reports) was loaded in headless Chrome at 1366 px desktop and 390 px and 360 px phone widths, with axe-core WCAG 2 A/AA checks. NWS and Open-Meteo responses were synthetic (the test machine could not reach them), so values on screen were not real forecasts; data-branch files were real. After the fixes no page is wider than the phone screen, axe reports no violations outside embedded players, and there are no script errors. Live webcam playback and map tiles were not checked.
