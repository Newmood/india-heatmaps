// Air quality index systems. Each converts the same pollutant fields into its own scale.
//
// Input fields (all µg/m³, from CAMS via Open-Meteo, rolling means computed by the fetcher):
//   pm25, pm25_24, pm25_3, pm10, pm10_24, no2, no2_24, no2_3, so2, so2_24,
//   o3, o3_8, o3_3, co, co_8, co_24
// Indices are computed on a continuous scale so the heatmap blends smoothly between grid
// points; the displayed number is rounded the way each agency reports it.
import { piecewise, position, dominant, toPpb, toPpm, toMg } from './scale.js';

export const POLLUTANT_LABEL = {
  pm25: 'PM2.5', pm10: 'PM10', no2: 'NO₂', so2: 'SO₂', o3: 'O₃', co: 'CO',
};

const r = Math.round;

// ---------------------------------------------------------------- India (CPCB NAQI)
const IN_IDX = [0, 50, 100, 200, 300, 400, 500];
const IN_BP = {
  pm10: [0, 50, 100, 250, 350, 430, 510], // 24 h
  pm25: [0, 30, 60, 90, 120, 250, 380], // 24 h
  no2: [0, 40, 80, 180, 280, 400, 520], // 24 h
  o3: [0, 50, 100, 168, 208, 748, 1000], // 8 h
  co: [0, 1, 2, 10, 17, 34, 51], // 8 h, mg/m³
  so2: [0, 40, 80, 380, 800, 1600, 2400], // 24 h
};

const india = {
  id: 'in',
  label: 'India',
  name: 'National Air Quality Index (India)',
  authority: 'Central Pollution Control Board (CPCB), 2014',
  compute(f) {
    const sub = {
      pm25: piecewise(f.pm25_24, IN_BP.pm25, IN_IDX, 500),
      pm10: piecewise(f.pm10_24, IN_BP.pm10, IN_IDX, 500),
      no2: piecewise(f.no2_24, IN_BP.no2, IN_IDX, 500),
      o3: piecewise(f.o3_8, IN_BP.o3, IN_IDX, 500),
      co: piecewise(toMg(f.co_8), IN_BP.co, IN_IDX, 500),
      so2: piecewise(f.so2_24, IN_BP.so2, IN_IDX, 500),
    };
    const d = dominant(sub);
    return { value: d.value, sub, dominant: d.key };
  },
  format: (v) => (v >= 499.5 ? '500+' : String(r(v))),
  color: { type: 'stepped', min: 0, max: 500 },
  bands: [
    { from: 0, to: 50.5, label: 'Good', color: '#55A84F', range: '0–50', advice: 'Minimal impact.' },
    { from: 50.5, to: 100.5, label: 'Satisfactory', color: '#A3C853', range: '51–100', advice: 'Minor breathing discomfort for sensitive people.' },
    { from: 100.5, to: 200.5, label: 'Moderate', color: '#FFF833', range: '101–200', advice: 'Breathing discomfort for people with lung disease such as asthma, and discomfort for people with heart disease, children and older adults.' },
    { from: 200.5, to: 300.5, label: 'Poor', color: '#F29C33', range: '201–300', advice: 'Breathing discomfort for most people on prolonged exposure.' },
    { from: 300.5, to: 400.5, label: 'Very Poor', color: '#E93F33', range: '301–400', advice: 'Respiratory illness on prolonged exposure. Effects are more pronounced in people with lung and heart disease.' },
    { from: 400.5, to: Infinity, label: 'Severe', color: '#AF2D24', range: '401–500', advice: 'Affects healthy people and seriously affects those with existing diseases, even during light physical activity.' },
  ],
  about: `India's official index, published by CPCB for cities across the country. Each pollutant gets a sub-index on a 0–500 scale and the AQI is the highest of them. Particles, NO₂ and SO₂ use 24-hour averages; ozone and CO use 8-hour averages. India's bands are the most lenient of the systems here: PM2.5 up to 60 µg/m³ still counts as "Satisfactory".`,
  averaging: 'PM2.5, PM10, NO₂, SO₂: 24-hour mean · O₃, CO: 8-hour mean',
};

// ---------------------------------------------------------------- United States (EPA)
const US_IDX = [0, 50, 100, 150, 200, 300, 500];

const unitedStates = {
  id: 'us',
  label: 'US',
  pillLabel: 'United States',
  name: 'Air Quality Index (United States)',
  authority: 'US Environmental Protection Agency, PM2.5 breakpoints revised 2024',
  compute(f) {
    const o3_8 = toPpm(f.o3_8, 'o3');
    const o3_1 = toPpm(f.o3, 'o3');
    // EPA: use the 8-hour index up to 0.200 ppm, and the 1-hour index where 1-hour O₃ ≥ 0.125 ppm;
    // report whichever is higher.
    const o3Candidates = [
      !Number.isFinite(o3_8) ? NaN
        : o3_8 <= 0.2 ? piecewise(o3_8, [0, 0.054, 0.07, 0.085, 0.105, 0.2], [0, 50, 100, 150, 200, 300]) : 300,
      o3_1 >= 0.125 ? piecewise(o3_1, [0.125, 0.165, 0.205, 0.405, 0.605], [100, 150, 200, 300, 500], 500) : NaN,
    ].filter(Number.isFinite);
    const o3Index = o3Candidates.length ? Math.max(...o3Candidates) : NaN;
    const so2_1 = toPpb(f.so2, 'so2');
    const so2_24 = toPpb(f.so2_24, 'so2');
    const so2Index = so2_1 <= 304
      ? piecewise(so2_1, [0, 35, 75, 185, 304], [0, 50, 100, 150, 200])
      : so2_24 < 305 ? 200 : piecewise(so2_24, [304, 604, 1004], [200, 300, 500], 500);
    const sub = {
      pm25: piecewise(f.pm25_24, [0, 9, 35.4, 55.4, 125.4, 225.4, 325.4], US_IDX, 500),
      pm10: piecewise(f.pm10_24, [0, 54, 154, 254, 354, 424, 604], US_IDX, 500),
      o3: o3Index,
      co: piecewise(toPpm(f.co_8, 'co'), [0, 4.4, 9.4, 12.4, 15.4, 30.4, 50.4], US_IDX, 500),
      so2: so2Index,
      no2: piecewise(toPpb(f.no2, 'no2'), [0, 53, 100, 360, 649, 1249, 2049], US_IDX, 500),
    };
    const d = dominant(sub);
    return { value: d.value, sub, dominant: d.key };
  },
  format: (v) => (v >= 499.5 ? '500+' : String(r(v))),
  color: { type: 'stepped', min: 0, max: 500 },
  bands: [
    { from: 0, to: 50.5, label: 'Good', color: '#00E400', range: '0–50', advice: 'Air pollution poses little or no risk.' },
    { from: 50.5, to: 100.5, label: 'Moderate', color: '#FFFF00', range: '51–100', advice: 'Acceptable. A very small number of unusually sensitive people may be affected.' },
    { from: 100.5, to: 150.5, label: 'Unhealthy for Sensitive Groups', color: '#FF7E00', range: '101–150', advice: 'People with heart or lung disease, older adults and children may experience health effects. The general public is less likely to be affected.' },
    { from: 150.5, to: 200.5, label: 'Unhealthy', color: '#FF0000', range: '151–200', advice: 'Some of the general public may experience health effects; sensitive groups may experience more serious effects.' },
    { from: 200.5, to: 300.5, label: 'Very Unhealthy', color: '#8F3F97', range: '201–300', advice: 'Health alert: the risk of health effects is increased for everyone.' },
    { from: 300.5, to: Infinity, label: 'Hazardous', color: '#7E0023', range: '301–500', advice: 'Health warning of emergency conditions: everyone is more likely to be affected.' },
  ],
  about: `The index Google Maps shows in the United States. It has the same 0–500 shape as India's index but much stricter breakpoints: since 2024, "Good" ends at a 24-hour PM2.5 of 9 µg/m³, and anything above 55 µg/m³ is "Unhealthy". Gas concentrations are converted to ppb/ppm at 25 °C before comparing.`,
  averaging: 'PM2.5, PM10: 24-hour mean · O₃: 8-hour mean (1-hour above 0.125 ppm) · CO: 8-hour · NO₂, SO₂: 1-hour',
};

// ---------------------------------------------------------------- European Union (EEA EAQI, 2024 bands)
const EU_BP = {
  pm25: [0, 5, 15, 50, 90, 140],
  pm10: [0, 15, 45, 120, 195, 270],
  no2: [0, 10, 25, 60, 100, 150],
  o3: [0, 60, 100, 120, 160, 180],
  so2: [0, 20, 40, 125, 190, 275],
};

const europe = {
  id: 'eu',
  label: 'Europe',
  pillLabel: 'European Union',
  name: 'European Air Quality Index',
  authority: 'European Environment Agency, bands revised 2024',
  compute(f) {
    const sub = {
      pm25: position(f.pm25, EU_BP.pm25, 6),
      pm10: position(f.pm10, EU_BP.pm10, 6),
      no2: position(f.no2, EU_BP.no2, 6),
      o3: position(f.o3, EU_BP.o3, 6),
      so2: position(f.so2, EU_BP.so2, 6),
    };
    const d = dominant(sub);
    return { value: d.value, sub, dominant: d.key };
  },
  // Categorical: shown as a level name, not a number.
  format: (v) => europe.bands[Math.min(5, Math.floor(v))].label,
  categorical: true,
  color: { type: 'stepped', min: 0, max: 6 },
  bands: [
    { from: 0, to: 1, label: 'Good', color: '#50F0E6', range: 'PM2.5 0–5', advice: 'Enjoy your usual outdoor activities.' },
    { from: 1, to: 2, label: 'Fair', color: '#50CCAA', range: 'PM2.5 5–15', advice: 'Enjoy your usual outdoor activities.' },
    { from: 2, to: 3, label: 'Moderate', color: '#F0E641', range: 'PM2.5 15–50', advice: 'Sensitive people: consider reducing intense outdoor activity if you have symptoms.' },
    { from: 3, to: 4, label: 'Poor', color: '#FF5050', range: 'PM2.5 50–90', advice: 'Everyone: consider reducing intense outdoor activity if you have sore eyes, a cough or sore throat. Sensitive people: reduce physical activity outdoors.' },
    { from: 4, to: 5, label: 'Very Poor', color: '#960032', range: 'PM2.5 90–140', advice: 'Everyone: reduce intense outdoor activity. Sensitive people: avoid it.' },
    { from: 5, to: Infinity, label: 'Extremely Poor', color: '#7D2181', range: 'PM2.5 > 140', advice: 'Everyone: reduce physical activity outdoors. Sensitive people: avoid physical activity outdoors.' },
  ],
  about: `The index Google Maps shows in EU countries. It has six named levels and no number. The EEA tightened the bands in 2024 to follow the WHO 2021 guidelines, which makes it the strictest index here: a PM2.5 level of 15 µg/m³, a typical clean day in South India, already counts as "Moderate". The level is set by the worst of five pollutants, each using its latest hourly concentration.`,
  averaging: 'PM2.5, PM10, NO₂, O₃, SO₂: hourly concentration',
};

// ---------------------------------------------------------------- United Kingdom (DEFRA DAQI)
// Integer thresholds from DEFRA; midpoints between bands keep the scale continuous.
const UK_BP = {
  pm25: [0, 11.5, 23.5, 35.5, 41.5, 47.5, 53.5, 58.5, 64.5, 70.5],
  pm10: [0, 16.5, 33.5, 50.5, 58.5, 66.5, 75.5, 83.5, 91.5, 100.5],
  no2: [0, 67.5, 134.5, 200.5, 267.5, 334.5, 400.5, 467.5, 534.5, 600.5],
  o3: [0, 33.5, 66.5, 100.5, 120.5, 140.5, 160.5, 187.5, 213.5, 240.5],
  so2: [0, 88.5, 177.5, 266.5, 354.5, 443.5, 532.5, 710.5, 887.5, 1064.5],
};
const UK_COLORS = ['#9CFF9C', '#31FF00', '#31CF00', '#FFFF00', '#FFCF00', '#FF9A00', '#FF6464', '#FF0000', '#990000', '#CE30FF'];
const UK_GROUP = (n) => (n <= 3 ? 'Low' : n <= 6 ? 'Moderate' : n <= 9 ? 'High' : 'Very High');

const unitedKingdom = {
  id: 'uk',
  label: 'UK',
  pillLabel: 'United Kingdom',
  name: 'Daily Air Quality Index (UK)',
  authority: 'Department for Environment, Food & Rural Affairs (DEFRA)',
  compute(f) {
    const sub = {
      pm25: position(f.pm25_24, UK_BP.pm25, 10),
      pm10: position(f.pm10_24, UK_BP.pm10, 10),
      no2: position(f.no2, UK_BP.no2, 10),
      o3: position(f.o3_8, UK_BP.o3, 10),
      so2: position(f.so2, UK_BP.so2, 10),
    };
    const d = dominant(sub);
    return { value: d.value, sub, dominant: d.key };
  },
  format: (v) => {
    const n = Math.min(10, Math.floor(v) + 1);
    return `${n} · ${UK_GROUP(n)}`;
  },
  color: { type: 'stepped', min: 0, max: 10 },
  bands: UK_COLORS.map((color, i) => ({
    from: i, to: i === 9 ? Infinity : i + 1, label: `${i + 1} ${UK_GROUP(i + 1)}`, color,
  })),
  table: [
    { label: 'Low', range: '1–3', colors: UK_COLORS.slice(0, 3), advice: 'Enjoy your usual outdoor activities.' },
    { label: 'Moderate', range: '4–6', colors: UK_COLORS.slice(3, 6), advice: 'People with lung or heart problems who have symptoms should consider reducing strenuous activity, particularly outdoors.' },
    { label: 'High', range: '7–9', colors: UK_COLORS.slice(6, 9), advice: 'Anyone with sore eyes, a cough or sore throat should consider reducing activity outdoors. At-risk groups and older people should reduce physical exertion.' },
    { label: 'Very High', range: '10', colors: UK_COLORS.slice(9), advice: 'Everyone should reduce physical exertion, particularly outdoors. At-risk groups should avoid strenuous activity.' },
  ],
  about: `The UK's 1–10 scale, grouped into Low, Moderate, High and Very High. It saturates early: a 24-hour PM2.5 of 71 µg/m³ is already the top level, so on most winter days much of North India reads 10.`,
  averaging: 'PM2.5, PM10: 24-hour mean · O₃: 8-hour mean · NO₂: hourly · SO₂: 15-minute (hourly used here)',
};

// ---------------------------------------------------------------- China (MEE, HJ 633)
const CN_IDX = [0, 50, 100, 150, 200, 300, 400, 500];
const CN_BP = {
  pm25: [0, 35, 60, 115, 150, 250, 350, 500], // 24 h, revised 2026 (good/light boundary 75 → 60)
  pm10: [0, 50, 120, 250, 350, 420, 500, 600], // 24 h, revised 2026 (150 → 120)
  so2: [0, 50, 150, 475, 800, 1600, 2100, 2620], // 24 h
  no2: [0, 40, 80, 180, 280, 565, 750, 940], // 24 h
  co: [0, 2, 4, 14, 24, 36, 48, 60], // 24 h, mg/m³
  o3_8: [0, 100, 160, 215, 265, 800], // 8 h
  o3_1: [0, 160, 200, 300, 400, 800, 1000, 1200], // 1 h, used when 8 h > 800
};

const china = {
  id: 'cn',
  label: 'China',
  name: 'Air Quality Index (China)',
  authority: 'Ministry of Ecology and Environment, HJ 633 (2026 revision)',
  compute(f) {
    const sub = {
      pm25: piecewise(f.pm25_24, CN_BP.pm25, CN_IDX, 500),
      pm10: piecewise(f.pm10_24, CN_BP.pm10, CN_IDX, 500),
      so2: piecewise(f.so2_24, CN_BP.so2, CN_IDX, 500),
      no2: piecewise(f.no2_24, CN_BP.no2, CN_IDX, 500),
      co: piecewise(toMg(f.co_24), CN_BP.co, CN_IDX, 500),
      o3: f.o3_8 <= 800
        ? piecewise(f.o3_8, CN_BP.o3_8, CN_IDX.slice(0, 6))
        : piecewise(f.o3, CN_BP.o3_1, CN_IDX, 500),
    };
    const d = dominant(sub);
    return { value: d.value, sub, dominant: d.key };
  },
  format: (v) => (v >= 499.5 ? '500+' : String(r(v))),
  color: { type: 'stepped', min: 0, max: 500 },
  bands: [
    { from: 0, to: 50.5, label: 'Excellent', color: '#00E400', range: '0–50', advice: 'Little or no pollution. Normal activity.' },
    { from: 50.5, to: 100.5, label: 'Good', color: '#FFFF00', range: '51–100', advice: 'Acceptable. A very small number of unusually sensitive people should reduce outdoor activity.' },
    { from: 100.5, to: 150.5, label: 'Lightly Polluted', color: '#FF7E00', range: '101–150', advice: 'Children, older adults and people with heart or lung disease should cut down long or intense outdoor exercise.' },
    { from: 150.5, to: 200.5, label: 'Moderately Polluted', color: '#FF0000', range: '151–200', advice: 'Sensitive groups should avoid long or intense outdoor exercise; everyone else should cut down outdoor activity.' },
    { from: 200.5, to: 300.5, label: 'Heavily Polluted', color: '#99004C', range: '201–300', advice: 'Sensitive groups should stay indoors and avoid exertion; everyone else should reduce outdoor activity.' },
    { from: 300.5, to: Infinity, label: 'Severely Polluted', color: '#7E0023', range: '301–500', advice: 'Everyone should avoid outdoor activity. Sensitive groups should stay indoors.' },
  ],
  about: `China's index, which sits between India's and the US's in strictness. Like India it uses daily averages and a 0–500 scale. The 2026 revision of the national standard tightened the "Good" ceiling for PM2.5 from 75 to 60 µg/m³ and for PM10 from 150 to 120 µg/m³.`,
  averaging: 'PM2.5, PM10, NO₂, SO₂, CO: 24-hour mean · O₃: 8-hour mean',
};

// ---------------------------------------------------------------- Canada (AQHI)
const CA_COLORS = ['#00CCFF', '#0099CC', '#006699', '#FFFF00', '#FFCC00', '#FF9933', '#FF6666', '#FF0000', '#CC0000', '#990000', '#660000'];

const canada = {
  id: 'ca',
  label: 'Canada',
  name: 'Air Quality Health Index (Canada)',
  authority: 'Health Canada & Environment and Climate Change Canada',
  compute(f) {
    // Stieb et al. (2008): excess mortality risk from 3-hour mean NO₂ (ppb), O₃ (ppb), PM2.5 (µg/m³).
    const no2 = Math.exp(0.000871 * toPpb(f.no2_3, 'no2')) - 1;
    const o3 = Math.exp(0.000537 * toPpb(f.o3_3, 'o3')) - 1;
    const pm = Math.exp(0.000487 * f.pm25_3) - 1;
    const k = (10 / 10.4) * 100;
    const sub = { no2: k * no2, o3: k * o3, pm25: k * pm };
    const value = sub.no2 + sub.o3 + sub.pm25;
    // AQHI is additive; the "dominant" term is the largest contributor.
    return { value: Number.isFinite(value) ? value : NaN, sub, dominant: dominant(sub).key, additive: true };
  },
  format: (v) => (v >= 10.5 ? '10+' : String(Math.max(1, r(v)))),
  color: { type: 'stepped', min: 0, max: 12 },
  bands: CA_COLORS.map((color, i) => ({
    from: i === 0 ? 0 : i + 0.5,
    to: i === 10 ? Infinity : i + 1.5,
    label: i === 10 ? '10+' : String(i + 1),
    color,
  })),
  table: [
    { label: 'Low risk', range: '1–3', colors: CA_COLORS.slice(0, 3), advice: 'Ideal for outdoor activities.' },
    { label: 'Moderate risk', range: '4–6', colors: CA_COLORS.slice(3, 6), advice: 'No need to change plans unless you have symptoms. At-risk people should consider rescheduling strenuous outdoor activity if they have symptoms.' },
    { label: 'High risk', range: '7–10', colors: CA_COLORS.slice(6, 10), advice: 'Consider reducing strenuous outdoor activity if you have symptoms. At-risk people, children and older adults should reduce or reschedule it.' },
    { label: 'Very high risk', range: '10+', colors: CA_COLORS.slice(10), advice: 'Reduce or reschedule strenuous outdoor activity. At-risk people, children and older adults should avoid it.' },
  ],
  about: `Canada's index works differently from the others. Instead of taking the worst pollutant, it adds up the estimated short-term health risk from NO₂, ozone and PM2.5 together, using 3-hour averages. It was built for Canadian air, which is far cleaner, so it reads "10+" across most of India on polluted days.`,
  averaging: 'NO₂, O₃, PM2.5: 3-hour mean, combined',
};

export const AQI_SYSTEMS = [india, unitedStates, europe, unitedKingdom, china, canada];
