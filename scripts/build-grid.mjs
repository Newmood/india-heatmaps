// One-off: builds data/grid.json, the list of sample points the data fetcher requests.
// Points are cells of a regular lat/lon grid that fall inside India, plus a one-cell
// border so the heatmap interpolates cleanly right up to the coastline and borders.
// Run again only if the grid step or the boundary file changes:  npm run grid
import { readFileSync, writeFileSync } from 'node:fs';
import { geoContains, geoCentroid } from 'd3-geo';
import { feature } from 'topojson-client';

const STEP = Number(process.env.GRID_STEP || 0.75);
const LAT0 = 6, LAT1 = 37.5, LON0 = 68, LON1 = 98;

const topo = JSON.parse(readFileSync(new URL('../data/india.topo.json', import.meta.url)));
const outline = feature(topo, topo.objects.outline).features[0];

const nLat = Math.round((LAT1 - LAT0) / STEP) + 1;
const nLon = Math.round((LON1 - LON0) / STEP) + 1;
const inside = new Uint8Array(nLat * nLon);
const round = (v) => Math.round(v * 1000) / 1000;

for (let i = 0; i < nLat; i++) {
  for (let j = 0; j < nLon; j++) {
    if (geoContains(outline, [LON0 + j * STEP, LAT0 + i * STEP])) inside[i * nLon + j] = 1;
  }
}

// Small islands (Lakshadweep, parts of Andaman & Nicobar) can fall between grid points.
// Make sure the cell nearest to every polygon's centroid is sampled.
for (const polygon of outline.geometry.coordinates) {
  const [lon, lat] = geoCentroid({ type: 'Polygon', coordinates: polygon });
  const i = Math.round((lat - LAT0) / STEP), j = Math.round((lon - LON0) / STEP);
  if (i >= 0 && i < nLat && j >= 0 && j < nLon) inside[i * nLon + j] = 1;
}

// Dilate by one cell (8-neighbourhood) so bilinear interpolation has values at the edges.
const keep = new Uint8Array(inside);
for (let i = 0; i < nLat; i++) {
  for (let j = 0; j < nLon; j++) {
    if (!inside[i * nLon + j]) continue;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const a = i + di, b = j + dj;
        if (a >= 0 && a < nLat && b >= 0 && b < nLon) keep[a * nLon + b] = 1;
      }
    }
  }
}

const cells = [];
for (let k = 0; k < keep.length; k++) if (keep[k]) cells.push(k);

const grid = {
  lat0: LAT0, lon0: LON0, step: STEP, nLat, nLon,
  // Flat cell index k = row * nLon + col, row counted northward from lat0.
  cells,
  points: cells.map((k) => [round(LAT0 + Math.floor(k / nLon) * STEP), round(LON0 + (k % nLon) * STEP)]),
};
writeFileSync(new URL('../data/grid.json', import.meta.url), JSON.stringify(grid));
console.log(`grid ${nLat}x${nLon} @ ${STEP}°, inside=${inside.reduce((a, b) => a + b, 0)}, sampled=${cells.length}`);
