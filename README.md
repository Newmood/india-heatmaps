# India air quality, heat stress and dust heatmaps

A static site with three interactive heatmaps of India:

- **Air Quality**: the same pollutant data shown in six AQI systems: India (CPCB), US (EPA), Europe (EEA), UK (DEFRA), China (MEE) and Canada (AQHI).
- **Heat Stress**: heat index, wet-bulb temperature, feels-like temperature and air temperature, for now or for today's peak.
- **Dust & Haze**: surface dust, aerosol optical depth and visibility.

Plain HTML, CSS and ES modules. D3 and topojson-client load from jsDelivr, and there is no build step.

## How it works

```
scripts/fetch-data.mjs   Open-Meteo → data/latest.json  (runs in GitHub Actions every 6 h)
js/metrics/*.js          index breakpoints, formulas, colour scales, descriptions
js/map.js                D3 Mercator projection + canvas raster + SVG borders, zoom/pan
js/main.js               tabs, pills, tooltip, legend, description section
data/india.topo.json     state boundaries (india-maps-data)
data/grid.json           0.75° sample points covering India (scripts/build-grid.mjs)
```

- **Sampling.** The fetcher requests 760 grid points: CAMS air quality from the Open-Meteo air-quality API, and weather from the Open-Meteo forecast API. It computes the rolling means each index needs (24 h, 8 h, 3 h), the NWS heat index, and daily peaks for each IST day. It stores a 3-hourly window from 3 h before the fetch to 21 h ahead, and the page picks the current time step.
- **Index computation.** All six AQI systems are computed in the browser from the same concentrations. Each index is evaluated continuously between breakpoints so the map blends smoothly, then rounded for display as each agency does.
- **Rendering.** Cell values are gap-filled, upsampled 4× with clamped Catmull-Rom interpolation, sampled bilinearly per pixel, coloured through a lookup table and clipped to India's outline.

## Run locally

```sh
npm install            # dev-only: d3-geo + topojson-client for build-grid
npm run fetch          # ~3 min, writes data/latest.json
npm run serve          # http://localhost:8080
npm test               # index and heat-index checks
```

## Deploy on GitHub Pages

1. Push to a GitHub repo on `main`.
2. Go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. The `Update data and deploy` workflow runs on every push and every 6 hours. You can also run it from the Actions tab.

Open-Meteo's free quota is counted per IP, and GitHub's runners share IPs, so a fetch can hit the daily limit. When that happens the workflow redeploys the data currently live on the site. If nothing is live yet, it uses a `data/latest.json` committed to the repo. To seed one from your machine, run `npm run fetch` and then `git add -f data/latest.json`.

GitHub disables scheduled workflows in public repos after 60 days without commits. Re-enable it from the Actions tab if the data goes stale.

**API budget.** One run makes about 1,520 Open-Meteo calls, one per location per API. At 4 runs a day that is about 6,100 calls, under the free limit of 10,000 a day for non-commercial use. Requests are paced to stay under 600 a minute.

## Caveats

- These are model values (CAMS global, about 45 km resolution; weather model best-match), not CPCB station readings. Local hotspots will read lower than at monitoring stations.
- The China breakpoints follow the 2026 revision of HJ 633 (PM2.5 "good" limit 60 µg/m³, PM10 120 µg/m³), as implemented in the `aqi-hub` package. Check them against the published standard if exact values matter.
- The dust and AOD category ranges are descriptive guides. There is no official standard for them.

## Data credits

- Copernicus Atmosphere Monitoring Service (CAMS) global atmospheric composition forecasts.
- [Open-Meteo](https://open-meteo.com/) APIs (CC BY 4.0).
- Boundaries: [udit-001/india-maps-data](https://github.com/udit-001/india-maps-data).
