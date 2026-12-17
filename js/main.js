import { HeatMap, CITIES } from './map.js';
import { Dataset, loadJson, AQ_FIELDS } from './data.js';
import { AQI_SYSTEMS, POLLUTANT_LABEL } from './metrics/aqi.js';
import { HEAT_METRICS } from './metrics/heat.js';
import { DUST_METRICS } from './metrics/dust.js';
import { buildLut, bandFor } from './metrics/scale.js';

const TABS = {
  aqi: {
    label: 'Air Quality', metrics: AQI_SYSTEMS, pillsLabel: 'Score India\'s air with the AQI used in',
    intro: 'Air quality across India, scored with the AQI scale of six different countries. The pollution data is the same in every view; only the scale changes.',
  },
  heat: {
    label: 'Heat Stress', metrics: HEAT_METRICS, pillsLabel: 'Metric', modes: true,
    intro: 'How much heat stress people face across India, either now or at today\'s peak, using four common measures that account for humidity differently.',
  },
  dust: {
    label: 'Dust & Haze', metrics: DUST_METRICS, pillsLabel: 'Metric',
    intro: 'Desert dust near the ground, haze through the whole atmosphere, and how far you can see, across India.',
  },
};

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
};

const state = { tab: 'aqi', metric: { aqi: 'in', heat: 'hi', dust: 'dust' }, mode: 'peak' };
let dataset, map, timeIdx;
const lutCache = new Map();
const valueCache = new Map();

// ------------------------------------------------------------------ URL state (#/tab/metric[/mode])
function readHash() {
  const [tab, metric, mode] = location.hash.replace(/^#\/?/, '').split('/');
  if (TABS[tab]) {
    state.tab = tab;
    if (TABS[tab].metrics.some((m) => m.id === metric)) state.metric[tab] = metric;
    if (tab === 'heat' && (mode === 'now' || mode === 'peak')) state.mode = mode;
  }
}
function writeHash() {
  const parts = [state.tab, state.metric[state.tab]];
  if (state.tab === 'heat') parts.push(state.mode);
  history.replaceState(null, '', `#/${parts.join('/')}`);
}

const currentMetric = () => TABS[state.tab].metrics.find((m) => m.id === state.metric[state.tab]);

// ------------------------------------------------------------------ values per grid cell
function cellValues(tab, metric) {
  const key = `${tab}:${metric.id}:${tab === 'heat' ? state.mode : ''}:${timeIdx}`;
  if (valueCache.has(key)) return valueCache.get(key);
  const n = dataset.grid.cells.length;
  let out;
  if (tab === 'aqi') {
    out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = metric.compute(dataset.cellFields(AQ_FIELDS, timeIdx, i)).value;
  } else if (tab === 'heat' && state.mode === 'peak') {
    out = dataset.daily(`${metric.field}_max`, timeIdx);
  } else {
    out = dataset.field(metric.field, timeIdx);
  }
  valueCache.set(key, out);
  return out;
}

function lutFor(metric) {
  if (!lutCache.has(metric)) {
    const spec = metric.color.type === 'stepped' ? { ...metric.color, bands: metric.bands } : metric.color;
    lutCache.set(metric, buildLut(spec));
  }
  return lutCache.get(metric);
}

// ------------------------------------------------------------------ rendering
function renderTabs() {
  const nav = $('#tabs');
  nav.replaceChildren(...Object.entries(TABS).map(([id, t]) => el('button', {
    class: `tab${id === state.tab ? ' active' : ''}`, role: 'tab', 'aria-selected': id === state.tab,
    onclick: () => { state.tab = id; update(); },
  }, t.label)));
  // Sliding indicator under the active tab.
  requestAnimationFrame(() => {
    const active = nav.querySelector('.tab.active');
    const ind = $('#tab-indicator');
    if (active && ind) {
      ind.style.width = `${active.offsetWidth}px`;
      ind.style.transform = `translateX(${active.offsetLeft}px)`;
    }
  });
}

function renderPills() {
  const tab = TABS[state.tab];
  const pills = el('div', { class: 'pills', role: 'radiogroup', 'aria-label': tab.pillsLabel },
    tab.metrics.map((m) => el('button', {
      class: `pill${m.id === state.metric[state.tab] ? ' active' : ''}`, role: 'radio',
      'aria-checked': m.id === state.metric[state.tab], title: m.name,
      onclick: () => { state.metric[state.tab] = m.id; update(); },
    }, m.pillLabel || m.label)));
  const row = [el('div', { class: 'control' }, el('span', { class: 'control-label' }, tab.pillsLabel), pills)];
  if (tab.modes) {
    row.push(el('div', { class: 'control' }, el('span', { class: 'control-label' }, 'Time'),
      el('div', { class: 'pills', role: 'radiogroup', 'aria-label': 'Time' },
        [['peak', "Today's peak"], ['now', 'Now']].map(([id, label]) => el('button', {
          class: `pill${state.mode === id ? ' active' : ''}`, role: 'radio', 'aria-checked': state.mode === id,
          onclick: () => { state.mode = id; update(); },
        }, label)))));
  }
  $('#controls').replaceChildren(...row);
}

const IST = { timeZone: 'Asia/Kolkata' };
const fmtDay = (d) => d.toLocaleDateString('en-IN', { ...IST, weekday: 'short', day: 'numeric', month: 'short' });
const fmtTime = (d) => d.toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' });

/** What moment the map shows: the forecast time step nearest to now, or today's peak. */
function shownLabel() {
  if (state.tab === 'heat' && state.mode === 'peak') {
    return `Highest value on ${fmtDay(new Date(`${dataset.dayLabel(timeIdx)}T12:00:00+05:30`))}`;
  }
  const t = new Date(dataset.times[timeIdx]);
  return `${fmtDay(t)}, ${fmtTime(t)} IST`;
}

/** When the data was fetched, in plain words. */
function updatedLabel() {
  const issued = new Date(dataset.json.generatedAt);
  const hours = (Date.now() - issued) / 3600e3;
  const ago = hours < 1 ? 'less than an hour ago' : `${Math.round(hours)} h ago`;
  const stale = dataset.staleHours() > 0 ? ' (out of date)' : '';
  return `${ago}${stale}`;
}

function renderTime() {
  $('#map-time').replaceChildren(
    el('div', {}, el('dt', {}, 'Map shows'), el('dd', {}, shownLabel())),
    el('div', {}, el('dt', {}, 'Data updated'), el('dd', {}, updatedLabel())));
}

function renderHeadline(metric) {
  const sub = state.tab === 'aqi' ? metric.authority : metric.method;
  $('#map-title').textContent = metric.name;
  $('#map-sub').textContent = sub;
  $('#intro').textContent = TABS[state.tab].intro;
  renderTime();
}

function renderLegend(metric) {
  const legend = $('#legend');
  const bands = metric.bands;
  let bar;
  if (metric.color.type === 'stepped') {
    bar = el('div', { class: 'legend-steps' }, bands.map((b) => el('div', {
      class: 'legend-step', style: `background:${b.color}`, title: `${b.label}${b.range ? ` (${b.range})` : ''}`,
    })));
    const labels = el('div', { class: 'legend-step-labels' }, bands.map((b) => el('span', {}, shortLabel(metric, b))));
    legend.replaceChildren(el('div', { class: 'legend-title' }, metric.label === 'India' ? 'AQI (India)' : `${metric.label} index`), bar, labels, el('div', { class: 'legend-marker', id: 'legend-marker' }));
  } else {
    const { stops } = metric.color;
    const [lo, hi] = legendDomain(metric);
    const pct = (v) => ((v - lo) / (hi - lo)) * 100;
    const gradient = stops.filter(([v]) => v >= lo - 1e-9 && v <= hi + 1e-9).map(([v, c]) => `${c} ${pct(v).toFixed(1)}%`);
    bar = el('div', { class: 'legend-gradient', style: `background:linear-gradient(90deg, ${gradient.join(',')})` });
    const ticks = el('div', { class: 'legend-ticks' }, legendTicks(metric).map((v) => el('span', { style: `left:${pct(v)}%` }, tickLabel(metric, v))));
    legend.replaceChildren(el('div', { class: 'legend-title' }, `${metric.name}${metric.unit ? ` (${metric.unit})` : ''}`), bar, ticks, el('div', { class: 'legend-marker', id: 'legend-marker' }));
  }
}

function shortLabel(metric, band) {
  if (metric.id === 'uk' || metric.id === 'ca') return band.label.split(' ')[0];
  const short = {
    'Unhealthy for Sensitive Groups': 'Sensitive', 'Lightly Polluted': 'Light', 'Moderately Polluted': 'Moderate',
    'Heavily Polluted': 'Heavy', 'Severely Polluted': 'Severe', 'Extremely Poor': 'Ext. Poor',
    'Very Unhealthy': 'V. Unhealthy',
  };
  return short[band.label] || band.label;
}

// Legend domains: the part of each colour ramp that is useful over India.
function legendDomain(metric) {
  return { hi: [10, 54], at: [-5, 54], t: [-5, 50], wb: [0, 35], dust: [0, 600], aod: [0, 2], vis: [0, 20] }[metric.id]
    || [metric.color.min, metric.color.max];
}
function legendTicks(metric) {
  return { hi: [10, 27, 32, 39, 51], at: [0, 10, 20, 27, 32, 39, 46], t: [0, 10, 20, 30, 40, 47], wb: [0, 10, 20, 24, 28, 31, 35],
    dust: [0, 50, 150, 300, 500], aod: [0, 0.3, 0.6, 1, 1.5, 2], vis: [0, 1, 4, 10, 20] }[metric.id] || [];
}
const tickLabel = (metric, v) => (metric.id === 'vis' && v === 20 ? '20+' : String(v));

function legendPosition(metric, value) {
  if (!Number.isFinite(value)) return null;
  if (metric.color.type === 'stepped') {
    const bands = metric.bands;
    const band = bandFor(value, bands);
    const i = bands.indexOf(band);
    if (i < 0) return null;
    const span = Number.isFinite(band.to) ? band.to - band.from : (metric.color.max - band.from || 1);
    const within = Math.max(0, Math.min(1, (value - Math.max(0, band.from)) / span));
    return ((i + within) / bands.length) * 100;
  }
  const [lo, hi] = legendDomain(metric);
  return Math.max(0, Math.min(100, ((value - lo) / (hi - lo)) * 100));
}

function renderAbout(metric) {
  const tab = TABS[state.tab];
  const rows = (metric.table || metric.bands.map((b) => ({ ...b, colors: [b.color] })))
    .map((b) => el('tr', {},
      el('td', {}, el('span', { class: 'swatches' }, b.colors.map((c) => el('i', { style: `background:${c}` })))),
      el('td', { class: 'band-name' }, b.label),
      el('td', { class: 'band-range' }, b.range || ''),
      el('td', { class: 'band-advice' }, b.advice || '')));

  const meta = state.tab === 'aqi'
    ? [['Published by', metric.authority], ['Averaging', metric.averaging]]
    : [['Source', metric.method]];

  const children = [
    el('div', { class: 'about-head' },
      el('span', { class: 'eyebrow' }, tab.label),
      el('h2', {}, metric.name)),
    el('p', { class: 'lede' }, metric.about),
    el('dl', { class: 'meta' }, meta.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
    el('table', { class: 'bands' },
      el('thead', {}, el('tr', {}, el('th', {}), el('th', {}, 'Category'), el('th', {}, metric.id === 'eu' ? 'PM2.5 (µg/m³)' : 'Range'), el('th', {}, 'What it means'))),
      el('tbody', {}, rows)),
  ];
  if (state.tab === 'aqi') children.push(compareTable());
  children.push(el('p', { class: 'note' }, dataNote()));
  $('#about').replaceChildren(...children);
}

// Shows how each system rates the same PM2.5 level: the clearest way to see why they disagree.
function compareTable() {
  const levels = [10, 25, 50, 100, 200];
  const head = el('tr', {}, el('th', {}, '24-h PM2.5'), AQI_SYSTEMS.map((s) => el('th', {}, s.label)));
  const body = levels.map((pm) => {
    const f = { pm25: pm, pm25_24: pm, pm25_3: pm };
    return el('tr', {}, el('td', { class: 'band-name' }, `${pm} µg/m³`), AQI_SYSTEMS.map((s) => {
      const sub = s.compute(f);
      const v = s.id === 'ca' ? sub.sub.pm25 : sub.value;
      const band = bandFor(v, s.bands);
      const numeric = !s.categorical && s.id !== 'uk' && s.id !== 'ca';
      return el('td', { title: band?.label },
        el('span', { class: 'chip', style: `--c:${band?.color}` }, s.format(v), numeric && band ? el('small', {}, shortLabel(s, band)) : null));
    }));
  });
  return el('div', { class: 'compare' },
    el('h3', {}, 'How each system rates the same PM2.5 level'),
    el('p', {}, '24-hour mean PM2.5 only, with other pollutants set to zero. For reference, the WHO daily guideline is 15 µg/m³, and Delhi\'s winter average often exceeds 200.'),
    el('div', { class: 'table-scroll' }, el('table', { class: 'compare-table' }, el('thead', {}, head), el('tbody', {}, body))));
}

function dataNote() {
  const what = state.tab === 'heat'
    ? 'Values come from a weather model forecast, sampled on a 0.75° grid (about 80 km).'
    : 'Values come from the Copernicus (CAMS) atmospheric model, sampled on a 0.75° grid (about 80 km). They are model estimates, not readings from ground monitoring stations, and can differ from official CPCB city values, especially for local hotspots.';
  return `${what} The map uses the forecast time step nearest to now; steps are 3 hours apart.`;
}

// ------------------------------------------------------------------ tooltip
const haversineKm = (a, b) => {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

function placeName(lon, lat, stateName) {
  let best = null, bestD = 40;
  for (const [name, clat, clon] of CITIES) {
    const d = haversineKm([lon, lat], [clon, clat]);
    if (d < bestD) { best = name; bestD = d; }
  }
  return best ? { title: best, sub: stateName !== best ? stateName : null } : { title: stateName || 'India', sub: `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E` };
}

function showTooltip({ lon, lat, value, state: stateName, x, y }) {
  const metric = currentMetric();
  const tip = $('#tooltip');
  const place = placeName(lon, lat, stateName);
  const band = bandFor(value, metric.bands);
  const display = Number.isFinite(value) ? metric.format(value) : '–';
  const parts = [
    el('div', { class: 'tt-place' }, el('strong', {}, place.title), place.sub ? el('span', {}, place.sub) : null),
    el('div', { class: 'tt-main' },
      el('span', { class: 'tt-value' }, metric.categorical ? '' : display),
      band ? el('span', { class: 'tt-band', style: `--c:${band.color}` }, metric.categorical ? band.label : bandLabel(metric, band)) : null),
  ];

  if (state.tab === 'aqi') {
    const f = {};
    for (const n of AQ_FIELDS) f[n] = dataset.sampleAt(dataset.field(n, timeIdx), lon, lat);
    const res = metric.compute(f);
    if (res.dominant) parts.push(el('div', { class: 'tt-sub' }, `${res.additive ? 'Largest contributor' : 'Driven by'}: ${POLLUTANT_LABEL[res.dominant]}`));
    parts.push(el('div', { class: 'tt-grid' },
      [['PM2.5', f.pm25_24, '24h'], ['PM10', f.pm10_24, '24h'], ['NO₂', f.no2, '1h'], ['O₃', f.o3_8, '8h'], ['SO₂', f.so2, '1h'], ['CO', f.co_8 / 1000, '8h', 'mg']]
        .map(([k, v, avg, unit]) => el('div', {}, el('span', {}, `${k} `, el('small', {}, avg)), el('b', {}, Number.isFinite(v) ? (unit ? v.toFixed(2) : Math.round(v)) : '–')))));
    parts.push(el('div', { class: 'tt-others' }, AQI_SYSTEMS.filter((s) => s !== metric).map((s) => {
      const v = s.compute(f).value;
      const b = bandFor(v, s.bands);
      return el('div', {}, el('i', { style: `background:${b?.color ?? '#555'}` }), el('span', {}, s.label), el('b', {}, Number.isFinite(v) ? s.format(v) : '–'));
    })));
  } else {
    const others = TABS[state.tab].metrics.filter((m) => m !== metric);
    const src = (m) => (state.tab === 'heat' && state.mode === 'peak' ? dataset.daily(`${m.field}_max`, timeIdx) : dataset.field(m.field, timeIdx));
    const rows = others.map((m) => [m.label, dataset.sampleAt(src(m), lon, lat), m]);
    if (state.tab === 'heat' && state.mode === 'now') rows.push(['Humidity', dataset.sampleAt(dataset.field('rh', timeIdx), lon, lat), { format: (v) => `${Math.round(v)}%` }]);
    parts.push(el('div', { class: 'tt-grid two' }, rows.map(([k, v, m]) => el('div', {}, el('span', {}, k), el('b', {}, Number.isFinite(v) ? m.format(v) : '–')))));
    if (band?.advice) parts.push(el('div', { class: 'tt-advice' }, band.advice));
  }
  tip.replaceChildren(...parts);
  tip.classList.add('visible');

  // Keep the tooltip inside the map card.
  const box = $('#map').getBoundingClientRect();
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let left = x + 18, top = y - h / 2;
  if (left + w > box.width - 8) left = x - w - 18;
  top = Math.max(8, Math.min(box.height - h - 8, top));
  tip.style.transform = `translate(${Math.max(8, left)}px, ${top}px)`;

  const marker = $('#legend-marker');
  const pos = legendPosition(metric, value);
  if (marker && pos != null) { marker.style.left = `${pos}%`; marker.classList.add('visible'); }
}

function bandLabel(metric, band) {
  if (metric.id === 'uk') return band.label.split(' ').slice(1).join(' ');
  if (metric.id === 'ca') {
    const n = parseInt(band.label, 10);
    return Number.isNaN(n) || n > 10 ? 'Very high risk' : n <= 3 ? 'Low risk' : n <= 6 ? 'Moderate risk' : 'High risk';
  }
  return band.label;
}

function hideTooltip() {
  $('#tooltip').classList.remove('visible');
  $('#legend-marker')?.classList.remove('visible');
}

// ------------------------------------------------------------------ main update
function update() {
  writeHash();
  const metric = currentMetric();
  renderTabs();
  renderPills();
  renderHeadline(metric);
  renderLegend(metric);
  renderAbout(metric);
  hideTooltip();
  map.setLayer(dataset.grid, cellValues(state.tab, metric), lutFor(metric));
}

async function init() {
  readHash();
  try {
    const [topo, json] = await Promise.all([loadJson('data/india.topo.json'), loadJson('data/latest.json')]);
    dataset = new Dataset(json);
    timeIdx = dataset.timeIndex();
    map = new HeatMap($('#map'), topo, { onHover: showTooltip, onLeave: hideTooltip });
    $('#zoom-in').addEventListener('click', () => map.zoomBy(1.6));
    $('#zoom-out').addEventListener('click', () => map.zoomBy(1 / 1.6));
    $('#zoom-reset').addEventListener('click', () => map.reset());
    let hintTimer;
    $('#map').addEventListener('wheelhint', () => {
      $('#wheel-hint').classList.add('visible');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => $('#wheel-hint').classList.remove('visible'), 1200);
    });
    update();
    document.body.classList.add('ready');
    // Move to the next time step when the clock passes it, without a reload.
    setInterval(() => {
      const s = dataset.timeIndex();
      if (s !== timeIdx) { timeIdx = s; update(); } else renderTime();
    }, 5 * 60e3);
  } catch (err) {
    console.error(err);
    $('#map').replaceChildren(el('div', { class: 'error' }, 'Could not load map data. Please try again later.'));
  }
  window.addEventListener('hashchange', () => { readHash(); if (dataset) update(); });
  window.addEventListener('resize', () => renderTabs());
  // Tab widths change once the web font loads; realign the indicator.
  document.fonts?.ready.then(() => renderTabs());
}

init();
