// Fetches air quality and weather forecasts for every grid point in data/grid.json from
// Open-Meteo and writes data/latest.json for the static site. No dependencies; Node 18+.
//
//   node scripts/fetch-data.mjs
//
// Open-Meteo's free tier allows 10,000 calls/day and 600/minute, where each location in a
// multi-location request counts as one call. One run uses about 2 × (number of grid points)
// calls, so requests are paced and the workflow runs every 6 hours.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { heatIndex } from '../js/metrics/heat.js';

const BATCH = 100; // locations per request
const PAUSE_MS = Number(process.env.PAUSE_MS ?? 11000); // keeps us under 600 calls/minute
const STEP_H = 3; // output time step in hours (CAMS global is natively 3-hourly)
const N_STEPS = 9; // 3 h before the current slot through +21 h
const IST_OFFSET_MS = 5.5 * 3600 * 1000;

const AQ_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const AQ_VARS = ['pm10', 'pm2_5', 'carbon_monoxide', 'nitrogen_dioxide', 'sulphur_dioxide', 'ozone', 'dust', 'aerosol_optical_depth'];
const WX_VARS = ['temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'wet_bulb_temperature_2m', 'visibility'];

const root = new URL('..', import.meta.url);
const grid = JSON.parse(readFileSync(new URL('data/grid.json', root)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, attempt = 1) {
  let res;
  try {
    res = await fetch(url, { headers: { 'User-Agent': 'aqi-india-heatmap (github pages)' } });
  } catch (err) {
    // Network-level failure (timeout, reset): retry with backoff.
    if (attempt >= 5) throw err;
    const wait = 15000 * attempt;
    console.warn(`network error (${err.cause?.code || err.message}), retrying in ${wait / 1000}s`);
    await sleep(wait);
    return getJson(url, attempt + 1);
  }
  if (res.ok) return res.json();
  const body = await res.text();
  // The daily quota is counted per IP and won't reset within this run, so don't wait on it.
  if (res.status === 429 && /daily/i.test(body)) {
    throw new Error(`Open-Meteo daily limit reached for this IP: ${body.slice(0, 200)}`);
  }
  if (attempt < 5 && (res.status === 429 || res.status >= 500)) {
    const wait = 30000 * attempt;
    console.warn(`HTTP ${res.status}, retrying in ${wait / 1000}s: ${body.slice(0, 200)}`);
    await sleep(wait);
    return getJson(url, attempt + 1);
  }
  throw new Error(`HTTP ${res.status} for ${url.slice(0, 120)}…: ${body.slice(0, 300)}`);
}

async function fetchAll(base, vars, extra) {
  const out = [];
  for (let i = 0; i < grid.points.length; i += BATCH) {
    const pts = grid.points.slice(i, i + BATCH);
    const params = new URLSearchParams({
      latitude: pts.map((p) => p[0]).join(','),
      longitude: pts.map((p) => p[1]).join(','),
      hourly: vars.join(','),
      timezone: 'GMT',
      ...extra,
    });
    const json = await getJson(`${base}?${params}`);
    const list = Array.isArray(json) ? json : [json];
    if (list.length !== pts.length) throw new Error(`expected ${pts.length} locations, got ${list.length}`);
    out.push(...list.map((x) => x.hourly));
    console.log(`${base.split('/')[2]}: ${Math.min(i + BATCH, grid.points.length)}/${grid.points.length}`);
    if (i + BATCH < grid.points.length) await sleep(PAUSE_MS);
  }
  return out;
}

const num = (v) => (v == null ? NaN : v);

/** Mean of the `n` hourly values ending at index i; NaN unless at least 75% are present. */
function rollingMean(arr, i, n) {
  let sum = 0, count = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const v = num(arr[k]);
    if (k >= 0 && Number.isFinite(v)) { sum += v; count++; }
  }
  return count >= Math.ceil(n * 0.75) ? sum / count : NaN;
}

const roundTo = (d) => (v) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const r0 = roundTo(0), r1 = roundTo(1), r2 = roundTo(2);
const utcHourKey = (ms) => new Date(ms).toISOString().slice(0, 13); // "2026-12-17T03"
const istDate = (ms) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

async function main() {
  const started = Date.now();
  const slot = Math.floor(started / (STEP_H * 3600e3)) * STEP_H * 3600e3;
  const times = Array.from({ length: N_STEPS }, (_, s) => slot + (s - 1) * STEP_H * 3600e3);

  console.log(`grid points: ${grid.points.length}`);
  const aq = await fetchAll(AQ_URL, AQ_VARS, { past_days: '1', forecast_days: '2', domains: 'cams_global' });
  await sleep(PAUSE_MS);
  const wx = await fetchAll(WX_URL, WX_VARS, { past_days: '1', forecast_days: '3' });

  const days = [...new Set(times.map(istDate))];
  const fields = {};
  const put = (name, s, k, v) => {
    fields[name] ??= times.map(() => new Array(grid.points.length).fill(null));
    fields[name][s][k] = v;
  };
  const daily = {};
  const putDaily = (name, d, k, v) => {
    daily[name] ??= days.map(() => new Array(grid.points.length).fill(null));
    daily[name][d][k] = v;
  };

  for (let k = 0; k < grid.points.length; k++) {
    const a = aq[k], w = wx[k];
    const aIdx = new Map(a.time.map((t, i) => [t.slice(0, 13), i]));
    const wIdx = new Map(w.time.map((t, i) => [t.slice(0, 13), i]));
    const hiSeries = w.time.map((_, i) => heatIndex(num(w.temperature_2m[i]), num(w.relative_humidity_2m[i])));

    times.forEach((ms, s) => {
      const i = aIdx.get(utcHourKey(ms));
      if (i != null) {
        const pm25 = a.pm2_5, pm10 = a.pm10, no2 = a.nitrogen_dioxide, so2 = a.sulphur_dioxide,
          o3 = a.ozone, co = a.carbon_monoxide;
        put('pm25', s, k, r1(num(pm25[i])));
        put('pm25_24', s, k, r1(rollingMean(pm25, i, 24)));
        put('pm25_3', s, k, r1(rollingMean(pm25, i, 3)));
        put('pm10', s, k, r1(num(pm10[i])));
        put('pm10_24', s, k, r1(rollingMean(pm10, i, 24)));
        put('no2', s, k, r1(num(no2[i])));
        put('no2_24', s, k, r1(rollingMean(no2, i, 24)));
        put('no2_3', s, k, r1(rollingMean(no2, i, 3)));
        put('so2', s, k, r1(num(so2[i])));
        put('so2_24', s, k, r1(rollingMean(so2, i, 24)));
        put('o3', s, k, r1(num(o3[i])));
        put('o3_8', s, k, r1(rollingMean(o3, i, 8)));
        put('o3_3', s, k, r1(rollingMean(o3, i, 3)));
        put('co', s, k, r0(num(co[i])));
        put('co_8', s, k, r0(rollingMean(co, i, 8)));
        put('co_24', s, k, r0(rollingMean(co, i, 24)));
        put('dust', s, k, r1(num(a.dust[i])));
        put('aod', s, k, r2(num(a.aerosol_optical_depth[i])));
      }
      const j = wIdx.get(utcHourKey(ms));
      if (j != null) {
        put('t', s, k, r1(num(w.temperature_2m[j])));
        put('rh', s, k, r0(num(w.relative_humidity_2m[j])));
        put('at', s, k, r1(num(w.apparent_temperature[j])));
        put('wb', s, k, r1(num(w.wet_bulb_temperature_2m[j])));
        put('hi', s, k, r1(hiSeries[j]));
        put('vis', s, k, r2(num(w.visibility[j]) / 1000));
      }
    });

    // Daily peaks over each IST calendar day.
    days.forEach((day, d) => {
      const peak = { t: -Infinity, at: -Infinity, wb: -Infinity, hi: -Infinity };
      w.time.forEach((t, i) => {
        if (istDate(Date.parse(`${t}:00Z`)) !== day) return;
        const vals = { t: num(w.temperature_2m[i]), at: num(w.apparent_temperature[i]), wb: num(w.wet_bulb_temperature_2m[i]), hi: hiSeries[i] };
        for (const key in peak) if (Number.isFinite(vals[key]) && vals[key] > peak[key]) peak[key] = vals[key];
      });
      for (const key in peak) putDaily(`${key}_max`, d, k, r1(Number.isFinite(peak[key]) ? peak[key] : NaN));
    });
  }

  const out = {
    version: 1,
    generatedAt: new Date().toISOString(),
    sources: {
      airQuality: 'CAMS global atmospheric composition forecast via Open-Meteo',
      weather: 'Open-Meteo best-match weather forecast',
    },
    grid: { lat0: grid.lat0, lon0: grid.lon0, step: grid.step, nLat: grid.nLat, nLon: grid.nLon, cells: grid.cells },
    times: times.map((ms) => new Date(ms).toISOString()),
    days,
    dayOfTime: times.map((ms) => days.indexOf(istDate(ms))),
    fields,
    daily,
  };
  mkdirSync(new URL('data', root), { recursive: true });
  writeFileSync(new URL('data/latest.json', root), JSON.stringify(out));
  console.log(`wrote data/latest.json (${(JSON.stringify(out).length / 1024).toFixed(0)} KB) in ${((Date.now() - started) / 1000).toFixed(0)}s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
