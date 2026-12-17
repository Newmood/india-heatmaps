// Loads data/latest.json and turns it into per-cell arrays for a chosen metric and time.

export async function loadJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
  return res.json();
}

const toFloat = (arr) => Float32Array.from(arr, (v) => (v == null ? NaN : v));

export class Dataset {
  constructor(json) {
    this.json = json;
    this.grid = json.grid;
    this.times = json.times.map((t) => Date.parse(t));
    this.cache = new Map();
  }

  /** Time step nearest to `now` (steps are 3 hours apart). */
  timeIndex(now = Date.now()) {
    let s = 0;
    this.times.forEach((t, i) => { if (Math.abs(t - now) < Math.abs(this.times[s] - now)) s = i; });
    return s;
  }

  /** Hours between `now` and the end of the covered window (positive means stale). */
  staleHours(now = Date.now()) {
    return (now - (this.times[this.times.length - 1] + 3 * 3600e3)) / 3600e3;
  }

  field(name, s) {
    const key = `f:${name}:${s}`;
    if (!this.cache.has(key)) {
      const src = this.json.fields[name]?.[s];
      this.cache.set(key, src ? toFloat(src) : new Float32Array(this.grid.cells.length).fill(NaN));
    }
    return this.cache.get(key);
  }

  daily(name, s) {
    const d = this.json.dayOfTime[s];
    const key = `d:${name}:${d}`;
    if (!this.cache.has(key)) {
      const src = this.json.daily[name]?.[d];
      this.cache.set(key, src ? toFloat(src) : new Float32Array(this.grid.cells.length).fill(NaN));
    }
    return this.cache.get(key);
  }

  dayLabel(s) {
    return this.json.days[this.json.dayOfTime[s]];
  }

  /** All fields at time s for one cell, as a plain object (used by AQI computations). */
  cellFields(names, s, i) {
    const f = {};
    for (const n of names) f[n] = this.field(n, s)[i];
    return f;
  }

  /** NaN-aware bilinear interpolation of per-cell values at a location. */
  sampleAt(values, lon, lat) {
    const { lat0, lon0, step, nLat, nLon } = this.grid;
    if (!this.cellIndex) {
      this.cellIndex = new Int32Array(nLat * nLon).fill(-1);
      this.grid.cells.forEach((k, i) => { this.cellIndex[k] = i; });
    }
    const gx = (lon - lon0) / step, gy = (lat - lat0) / step;
    const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    let sum = 0, wsum = 0;
    for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= nLon || y >= nLat) continue;
      const i = this.cellIndex[y * nLon + x];
      if (i < 0) continue;
      const v = values[i];
      if (Number.isFinite(v)) { sum += v * w; wsum += w; }
    }
    return wsum > 0.05 ? sum / wsum : NaN;
  }
}

export const AQ_FIELDS = ['pm25', 'pm25_24', 'pm25_3', 'pm10', 'pm10_24', 'no2', 'no2_24', 'no2_3',
  'so2', 'so2_24', 'o3', 'o3_8', 'o3_3', 'co', 'co_8', 'co_24'];
