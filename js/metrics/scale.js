// Shared helpers for metric definitions. Pure functions, no DOM: also imported by tests.

/**
 * Piecewise-linear map of concentration `c` onto an index scale.
 * xs: ascending concentration breakpoints, ys: matching index breakpoints.
 * Values above the last breakpoint are extrapolated with the last segment's slope,
 * then clamped to `cap` when given.
 */
export function piecewise(c, xs, ys, cap = Infinity) {
  if (c == null || Number.isNaN(c)) return NaN;
  if (c <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (c <= xs[i]) return ys[i - 1] + ((c - xs[i - 1]) * (ys[i] - ys[i - 1])) / (xs[i] - xs[i - 1]);
  }
  const n = xs.length - 1;
  const v = ys[n] + ((c - xs[n]) * (ys[n] - ys[n - 1])) / (xs[n] - xs[n - 1]);
  return Math.min(v, cap);
}

/** Position of `c` among ascending thresholds: 0..n, fractional inside a band. */
export function position(c, thresholds, cap) {
  const ys = thresholds.map((_, i) => i);
  return piecewise(c, thresholds, ys, cap ?? thresholds.length);
}

/** Index of the highest finite value in an object of sub-indices. */
export function dominant(sub) {
  let best = null, bestV = -Infinity;
  for (const [k, v] of Object.entries(sub)) {
    if (Number.isFinite(v) && v > bestV) { best = k; bestV = v; }
  }
  return { key: best, value: best ? bestV : NaN };
}

/** Band whose [from, to) range contains v. The last band is open-ended. */
export function bandFor(v, bands) {
  if (!Number.isFinite(v)) return null;
  for (let i = 0; i < bands.length; i++) {
    if (v < bands[i].to || i === bands.length - 1) return v >= bands[i].from || i === 0 ? bands[i] : null;
  }
  return null;
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Builds a colour lookup table over [min, max].
 * spec.type 'stepped': colour of the band containing the value (bands: {from,to,color}).
 * spec.type 'smooth' : linear blend between [value, colour] stops.
 */
export function buildLut(spec, size = 1024) {
  const { min, max } = spec;
  const lut = new Uint8ClampedArray(size * 3);
  const stops = spec.type === 'smooth' ? spec.stops.map(([v, c]) => [v, hexToRgb(c)]) : null;
  const bands = spec.type === 'stepped' ? spec.bands.map((b) => ({ ...b, rgb: hexToRgb(b.color) })) : null;
  for (let i = 0; i < size; i++) {
    const v = min + ((max - min) * i) / (size - 1);
    let rgb;
    if (bands) {
      rgb = (bandFor(v, bands) || bands[bands.length - 1]).rgb;
    } else {
      rgb = stops[stops.length - 1][1];
      if (v <= stops[0][0]) rgb = stops[0][1];
      else {
        for (let s = 1; s < stops.length; s++) {
          if (v <= stops[s][0]) {
            const t = (v - stops[s - 1][0]) / (stops[s][0] - stops[s - 1][0]);
            const a = stops[s - 1][1], b = stops[s][1];
            rgb = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
            break;
          }
        }
      }
    }
    lut[i * 3] = rgb[0]; lut[i * 3 + 1] = rgb[1]; lut[i * 3 + 2] = rgb[2];
  }
  return { lut, min, max, size };
}

export function lutColor({ lut, min, max, size }, v) {
  const t = Math.max(0, Math.min(1, (v - min) / (max - min)));
  const i = Math.round(t * (size - 1)) * 3;
  return [lut[i], lut[i + 1], lut[i + 2]];
}

// Unit conversion at 25 °C and 1 atm, as used by the US EPA: ppb = µg/m³ × 24.45 / MW.
export const MOLAR_MASS = { o3: 48.0, no2: 46.0055, so2: 64.066, co: 28.01 };
// Missing values (null/undefined) become NaN rather than 0.
const num = (v) => (v == null ? NaN : v);
export const toPpb = (ugm3, gas) => (num(ugm3) * 24.45) / MOLAR_MASS[gas];
export const toPpm = (ugm3, gas) => toPpb(ugm3, gas) / 1000;
export const toMg = (ugm3) => num(ugm3) / 1000;
