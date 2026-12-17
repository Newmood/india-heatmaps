import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AQI_SYSTEMS } from '../js/metrics/aqi.js';
import { heatIndex } from '../js/metrics/heat.js';
import { piecewise, bandFor } from '../js/metrics/scale.js';

const sys = Object.fromEntries(AQI_SYSTEMS.map((s) => [s.id, s]));
const pmOnly = (pm) => ({ pm25: pm, pm25_24: pm, pm25_3: pm });
const label = (s, f) => bandFor(s.compute(f).value, s.bands).label;

test('piecewise interpolation, extrapolation and missing values', () => {
  assert.equal(piecewise(25, [0, 50, 100], [0, 50, 100]), 25);
  assert.equal(piecewise(150, [0, 50, 100], [0, 50, 100], 120), 120);
  assert.ok(Number.isNaN(piecewise(NaN, [0, 1], [0, 1])));
  assert.ok(Number.isNaN(piecewise(null, [0, 1], [0, 1])));
});

test('India NAQI: CPCB breakpoints for PM2.5', () => {
  assert.equal(Math.round(sys.in.compute(pmOnly(30)).value), 50);
  assert.equal(Math.round(sys.in.compute(pmOnly(90)).value), 200);
  // 121–250 µg/m³ maps to 301–400.
  assert.equal(Math.round(sys.in.compute(pmOnly(153)).value), 325);
  assert.equal(label(sys.in, pmOnly(153)), 'Very Poor');
  assert.equal(sys.in.compute(pmOnly(5000)).value, 500);
  assert.equal(sys.in.compute(pmOnly(153)).dominant, 'pm25');
});

test('US AQI: 2024 PM2.5 breakpoints', () => {
  assert.equal(Math.round(sys.us.compute(pmOnly(9)).value), 50);
  assert.equal(Math.round(sys.us.compute(pmOnly(35.4)).value), 100);
  assert.equal(Math.round(sys.us.compute(pmOnly(153)).value), 228);
  assert.equal(label(sys.us, pmOnly(153)), 'Very Unhealthy');
});

test('US AQI: ozone uses 8-hour, and 1-hour above 0.125 ppm', () => {
  // 0.070 ppm ≈ 137 µg/m³ (8 h) → 100
  const f = { o3_8: 0.07 * 1000 * 48 / 24.45, o3: 50 };
  assert.equal(Math.round(sys.us.compute(f).value), 100);
  // 1-hour 0.165 ppm → 150 dominates a low 8-hour value
  const g = { o3_8: 40, o3: 0.165 * 1000 * 48 / 24.45 };
  assert.equal(Math.round(sys.us.compute(g).value), 150);
});

test('European EAQI: 2024 hourly bands', () => {
  assert.equal(label(sys.eu, { pm25: 4 }), 'Good');
  assert.equal(label(sys.eu, { pm25: 15 }), 'Moderate');
  assert.equal(label(sys.eu, { pm25: 60 }), 'Poor');
  assert.equal(label(sys.eu, { pm25: 141 }), 'Extremely Poor');
  assert.equal(sys.eu.format(sys.eu.compute({ pm25: 1000 }).value), 'Extremely Poor');
});

test('UK DAQI: 1–10 levels', () => {
  assert.equal(sys.uk.format(sys.uk.compute(pmOnly(11)).value), '1 · Low');
  assert.equal(sys.uk.format(sys.uk.compute(pmOnly(36)).value), '4 · Moderate');
  assert.equal(sys.uk.format(sys.uk.compute(pmOnly(71)).value), '10 · Very High');
  assert.equal(sys.uk.format(sys.uk.compute(pmOnly(500)).value), '10 · Very High');
});

test('China AQI: 2026 PM2.5 breakpoints', () => {
  assert.equal(Math.round(sys.cn.compute(pmOnly(35)).value), 50);
  assert.equal(Math.round(sys.cn.compute(pmOnly(60)).value), 100);
  assert.equal(Math.round(sys.cn.compute(pmOnly(153)).value), 203);
});

test('Canada AQHI: additive formula', () => {
  // 25 ppb NO2, 30 ppb O3, 10 µg/m³ PM2.5: 96.15 × (0.02202 + 0.01624 + 0.00488) = 4.15
  const f = { no2_3: 25 * 46.0055 / 24.45, o3_3: 30 * 48 / 24.45, pm25_3: 10 };
  assert.ok(Math.abs(sys.ca.compute(f).value - 4.15) < 0.02);
  assert.equal(sys.ca.format(sys.ca.compute(f).value), '4');
  assert.equal(sys.ca.format(sys.ca.compute({ no2_3: 80, o3_3: 60, pm25_3: 300 }).value), '10+');
});

test('missing data yields NaN, not a fake zero', () => {
  for (const s of AQI_SYSTEMS) {
    const v = s.compute({ pm25: NaN, pm25_24: NaN, pm25_3: NaN }).value;
    assert.ok(Number.isNaN(v), `${s.id} returned ${v}`);
  }
});

test('heat index matches NWS reference values', () => {
  // NWS heat index chart: 96 °F/65% → 121 °F, 100 °F/50% → 118 °F, 86 °F/90% → 105 °F.
  const f2c = (f) => ((f - 32) * 5) / 9;
  assert.ok(Math.abs(heatIndex(f2c(96), 65) - f2c(121)) < 0.6);
  assert.ok(Math.abs(heatIndex(f2c(100), 50) - f2c(118)) < 0.6);
  assert.ok(Math.abs(heatIndex(f2c(86), 90) - f2c(105)) < 0.6);
  assert.equal(heatIndex(5, 80), 5);
});
