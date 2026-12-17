// Interactive India heatmap: a canvas raster (interpolated grid values, clipped to India)
// under an SVG layer with state borders, cities and the hover marker. D3 handles the
// projection and zoom. Zooming transforms the cached raster with CSS and re-renders it
// sharply once the gesture ends.
import * as d3 from 'd3';
import { feature, mesh } from 'topojson-client';
import { lutColor } from './metrics/scale.js';

const UPSAMPLE = 4; // grid refinement factor before per-pixel bilinear sampling
const MAX_ZOOM = 6;
const ALPHA = 255;

// [name, lat, lon, tier, label side]. Tier 1 always shows; tier 2 shows on wide screens or
// when zoomed; tier 3 only when zoomed. 'L' puts the label left of the dot to avoid collisions.
export const CITIES = [
  ['Delhi', 28.61, 77.21, 1], ['Mumbai', 19.08, 72.88, 1], ['Kolkata', 22.57, 88.36, 1],
  ['Chennai', 13.08, 80.27, 1], ['Bengaluru', 12.97, 77.59, 1, 'L'], ['Hyderabad', 17.39, 78.49, 1],
  ['Ahmedabad', 23.02, 72.57, 1, 'L'], ['Jaipur', 26.91, 75.79, 1, 'L'], ['Lucknow', 26.85, 80.95, 1],
  ['Patna', 25.59, 85.14, 1], ['Guwahati', 26.14, 91.74, 1], ['Srinagar', 34.08, 74.8, 1, 'L'],
  ['Bhopal', 23.26, 77.41, 2], ['Thiruvananthapuram', 8.52, 76.94, 2], ['Bhubaneswar', 20.3, 85.82, 2],
  ['Leh', 34.15, 77.58, 2], ['Nagpur', 21.15, 79.09, 2],
  ['Port Blair', 11.62, 92.73, 3], ['Pune', 18.52, 73.86, 3], ['Chandigarh', 30.73, 76.78, 3],
  ['Raipur', 21.25, 81.63, 3], ['Ranchi', 23.34, 85.31, 3], ['Dehradun', 30.32, 78.03, 3],
  ['Kochi', 9.93, 76.27, 3, 'L'], ['Visakhapatnam', 17.69, 83.22, 3], ['Varanasi', 25.32, 82.97, 3],
  ['Indore', 22.72, 75.86, 3, 'L'], ['Jodhpur', 26.24, 73.02, 3, 'L'], ['Shillong', 25.58, 91.89, 3],
  ['Amritsar', 31.63, 74.87, 3, 'L'], ['Kanpur', 26.45, 80.33, 3, 'L'], ['Surat', 21.17, 72.83, 3, 'L'],
  ['Madurai', 9.93, 78.12, 3], ['Gangtok', 27.33, 88.61, 3], ['Imphal', 24.82, 93.94, 3],
  ['Panaji', 15.49, 73.83, 3, 'L'],
];

/** Fill NaN cells from finite neighbours so cubic interpolation has full support near edges. */
function fillGaps(src, nx, ny) {
  let cur = Float32Array.from(src);
  for (let pass = 0; pass < 60; pass++) {
    const next = Float32Array.from(cur);
    let changed = 0, remaining = 0;
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const i = y * nx + x;
        if (!Number.isNaN(cur[i])) continue;
        let s = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const yy = y + dy, xx = x + dx;
            if (yy < 0 || yy >= ny || xx < 0 || xx >= nx) continue;
            const v = cur[yy * nx + xx];
            if (!Number.isNaN(v)) { s += v; n++; }
          }
        }
        if (n) { next[i] = s / n; changed++; } else remaining++;
      }
    }
    cur = next;
    if (!remaining || !changed) break;
  }
  return cur;
}

const catmull = (p0, p1, p2, p3, t) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

/** Catmull-Rom upsampling of a regular grid, clamped to the local range to avoid overshoot. */
function upsample(src, nx, ny, f) {
  const mx = (nx - 1) * f + 1, my = (ny - 1) * f + 1;
  const out = new Float32Array(mx * my);
  const at = (x, y) => src[Math.min(ny - 1, Math.max(0, y)) * nx + Math.min(nx - 1, Math.max(0, x))];
  for (let Y = 0; Y < my; Y++) {
    const gy = Y / f, y1 = Math.min(ny - 2, Math.floor(gy)), ty = gy - y1;
    for (let X = 0; X < mx; X++) {
      const gx = X / f, x1 = Math.min(nx - 2, Math.floor(gx)), tx = gx - x1;
      const rows = [];
      for (let j = -1; j <= 2; j++) {
        rows.push(catmull(at(x1 - 1, y1 + j), at(x1, y1 + j), at(x1 + 1, y1 + j), at(x1 + 2, y1 + j), tx));
      }
      let v = catmull(rows[0], rows[1], rows[2], rows[3], ty);
      const a = at(x1, y1), b = at(x1 + 1, y1), c = at(x1, y1 + 1), d = at(x1 + 1, y1 + 1);
      v = Math.min(Math.max(v, Math.min(a, b, c, d)), Math.max(a, b, c, d));
      out[Y * mx + X] = v;
    }
  }
  return { data: out, nx: mx, ny: my };
}

export class HeatMap {
  constructor(el, topo, { onHover, onLeave } = {}) {
    this.el = el;
    this.onHover = onHover;
    this.onLeave = onLeave;
    this.outline = feature(topo, topo.objects.outline);
    this.states = feature(topo, topo.objects.states).features;
    this.stateMesh = mesh(topo, topo.objects.states, (a, b) => a !== b);
    this.transform = d3.zoomIdentity;
    this.rasterTransform = d3.zoomIdentity;

    this.canvas = d3.select(el).append('canvas').attr('class', 'map-raster').node();
    this.svg = d3.select(el).append('svg').attr('class', 'map-svg');
    this.gBase = this.svg.append('g');
    this.borderPath = this.gBase.append('path').attr('class', 'state-borders').datum(this.stateMesh);
    this.outlinePath = this.gBase.append('path').attr('class', 'outline').datum(this.outline);
    this.gCities = this.svg.append('g').attr('class', 'cities');
    this.marker = this.svg.append('circle').attr('class', 'hover-marker').attr('r', 5).style('display', 'none');

    this.zoom = d3.zoom()
      .scaleExtent([1, MAX_ZOOM])
      .filter((event) => {
        if (event.type === 'wheel') {
          if (event.ctrlKey || event.metaKey) return true;
          this.el.dispatchEvent(new CustomEvent('wheelhint'));
          return false;
        }
        if (event.type === 'touchstart') return event.touches.length > 1 || this.transform.k > 1;
        return !event.button;
      })
      .on('zoom', (event) => this.#onZoom(event.transform))
      .on('end', () => this.#scheduleRender(120));
    this.svg.call(this.zoom).on('dblclick.zoom', null);
    this.svg.on('dblclick', (event) => {
      const [x, y] = d3.pointer(event);
      this.svg.transition().duration(350).call(this.zoom.scaleBy, 2, [x, y]);
    });
    // Let one-finger vertical swipes scroll the page when the map isn't zoomed in.
    this.svg.style('touch-action', 'pan-y');

    this.svg.on('pointermove', (event) => this.#hover(event));
    this.svg.on('pointerdown', (event) => { if (event.pointerType !== 'mouse') this.#hover(event); });
    this.svg.on('pointerleave', (event) => {
      if (event.pointerType === 'mouse') this.#leave();
    });

    this.resizeObserver = new ResizeObserver(() => this.#scheduleResize());
    this.resizeObserver.observe(el);
    this.#resize();
  }

  /** values: per-grid-cell index values (Float32Array, NaN where missing). lut: from buildLut. */
  setLayer(grid, values, lut) {
    const full = new Float32Array(grid.nLat * grid.nLon).fill(NaN);
    grid.cells.forEach((k, i) => { full[k] = values[i]; });
    const filled = fillGaps(full, grid.nLon, grid.nLat);
    this.layer = { grid, lut, fine: upsample(filled, grid.nLon, grid.nLat, UPSAMPLE) };
    this.#render();
  }

  zoomBy(factor) {
    this.svg.transition().duration(300).call(this.zoom.scaleBy, factor);
  }

  reset() {
    this.svg.transition().duration(450).call(this.zoom.transform, d3.zoomIdentity);
  }

  /** Interpolated layer value at [lon, lat]; NaN outside the grid. */
  sample(lon, lat) {
    if (!this.layer) return NaN;
    const { grid, fine } = this.layer;
    const gx = ((lon - grid.lon0) / grid.step) * UPSAMPLE;
    const gy = ((lat - grid.lat0) / grid.step) * UPSAMPLE;
    return bilinear(fine.data, fine.nx, fine.ny, gx, gy);
  }

  #scheduleResize() {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => this.#resize(), 80);
  }

  #resize() {
    const { width, height } = this.el.getBoundingClientRect();
    if (!width || !height) return;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    const pad = Math.max(16, Math.min(width, height) * 0.04);
    this.projection = d3.geoMercator().fitExtent([[pad, pad], [width - pad, height - pad]], this.outline);
    this.path = d3.geoPath(this.projection);
    this.svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);
    this.zoom.extent([[0, 0], [width, height]]).translateExtent([[0, 0], [width, height]]);
    this.borderPath.attr('d', this.path);
    this.outlinePath.attr('d', this.path);
    this.#drawCities();
    this.svg.call(this.zoom.transform, d3.zoomIdentity);
    this.#render();
  }

  #drawCities() {
    const sel = this.gCities.selectAll('g.city').data(CITIES, (d) => d[0]);
    const enter = sel.enter().append('g').attr('class', (d) => `city tier-${d[3]}`);
    enter.append('circle').attr('r', 2.2);
    enter.append('text')
      .attr('x', (d) => (d[4] === 'L' ? -5 : 5)).attr('y', 3.5)
      .attr('text-anchor', (d) => (d[4] === 'L' ? 'end' : 'start'))
      .text((d) => d[0]);
    this.#placeCities();
  }

  #placeCities() {
    const t = this.transform;
    this.gCities.classed('zoomed', t.k >= 1.8);
    this.gCities.selectAll('g.city').attr('transform', (d) => {
      const [x, y] = t.apply(this.projection([d[2], d[1]]));
      return `translate(${x},${y})`;
    });
  }

  #onZoom(t) {
    this.transform = t;
    this.gBase.attr('transform', t);
    this.#placeCities();
    const r = this.rasterTransform, a = t.k / r.k;
    this.canvas.style.transform = `translate(${t.x - a * r.x}px, ${t.y - a * r.y}px) scale(${a})`;
    if (this.lastHover) this.#placeMarker(this.lastHover);
  }

  #scheduleRender(delay) {
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => this.#render(), delay);
  }

  #render() {
    if (!this.layer || !this.projection) return;
    const { width, height } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(width * dpr), H = Math.round(height * dpr);
    const canvas = this.canvas;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W; canvas.height = H;
      canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    }
    const t = this.transform;
    const { grid, fine, lut } = this.layer;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(W, H);
    const px = img.data;

    // Mercator without rotation: longitude depends only on x, latitude only on y.
    const gxs = new Float32Array(W), gys = new Float32Array(H);
    for (let X = 0; X < W; X++) {
      const lon = this.projection.invert([(X / dpr - t.x) / t.k, 0])[0];
      gxs[X] = ((lon - grid.lon0) / grid.step) * UPSAMPLE;
    }
    for (let Y = 0; Y < H; Y++) {
      const lat = this.projection.invert([0, (Y / dpr - t.y) / t.k])[1];
      gys[Y] = ((lat - grid.lat0) / grid.step) * UPSAMPLE;
    }

    const { data, nx, ny } = fine;
    const lutSize = lut.size, lmin = lut.min, scale = (lutSize - 1) / (lut.max - lut.min), table = lut.lut;
    let o = 0;
    for (let Y = 0; Y < H; Y++) {
      const gy = gys[Y];
      if (gy < 0 || gy > ny - 1) { o += W * 4; continue; }
      const y0 = Math.min(ny - 2, gy | 0), fy = gy - y0, row0 = y0 * nx, row1 = row0 + nx;
      for (let X = 0; X < W; X++, o += 4) {
        const gx = gxs[X];
        if (gx < 0 || gx > nx - 1) continue;
        const x0 = Math.min(nx - 2, gx | 0), fx = gx - x0;
        const a = data[row0 + x0], b = data[row0 + x0 + 1], c = data[row1 + x0], d = data[row1 + x0 + 1];
        const v = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
        if (v !== v) continue; // NaN
        let li = Math.round((v - lmin) * scale);
        li = li < 0 ? 0 : li >= lutSize ? lutSize - 1 : li;
        px[o] = table[li * 3]; px[o + 1] = table[li * 3 + 1]; px[o + 2] = table[li * 3 + 2]; px[o + 3] = ALPHA;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Clip to India.
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.setTransform(dpr * t.k, 0, 0, dpr * t.k, dpr * t.x, dpr * t.y);
    ctx.beginPath();
    d3.geoPath(this.projection, ctx)(this.outline);
    ctx.fill();
    ctx.restore();

    this.rasterTransform = t;
    canvas.style.transform = 'none';
  }

  #hover(event) {
    if (!this.projection) return;
    const [x, y] = d3.pointer(event, this.svg.node());
    const [mx, my] = this.transform.invert([x, y]);
    const lonlat = this.projection.invert([mx, my]);
    if (!lonlat || !d3.geoContains(this.outline, lonlat)) { this.#leave(); return; }
    const state = this.states.find((s) => d3.geoContains(s, lonlat));
    const value = this.sample(lonlat[0], lonlat[1]);
    this.lastHover = lonlat;
    this.#placeMarker(lonlat);
    this.onHover?.({ lon: lonlat[0], lat: lonlat[1], value, state: state?.properties.name, x, y, event });
  }

  #placeMarker(lonlat) {
    const [x, y] = this.transform.apply(this.projection(lonlat));
    this.marker.style('display', null).attr('cx', x).attr('cy', y);
  }

  #leave() {
    this.lastHover = null;
    this.marker.style('display', 'none');
    this.onLeave?.();
  }
}

export function bilinear(data, nx, ny, gx, gy) {
  if (!(gx >= 0 && gy >= 0 && gx <= nx - 1 && gy <= ny - 1)) return NaN;
  const x0 = Math.min(nx - 2, Math.floor(gx)), y0 = Math.min(ny - 2, Math.floor(gy));
  const fx = gx - x0, fy = gy - y0;
  const a = data[y0 * nx + x0], b = data[y0 * nx + x0 + 1];
  const c = data[(y0 + 1) * nx + x0], d = data[(y0 + 1) * nx + x0 + 1];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

export { lutColor };
