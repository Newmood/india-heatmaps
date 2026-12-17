// Heat stress metrics. Inputs come from the Open-Meteo forecast API (best-match model).
// Fields: t (air temperature), rh, at (apparent / feels-like), wb (wet-bulb), hi (heat index),
// plus *_max fields holding the day's peak in IST.

/** NOAA/NWS heat index (Rothfusz regression with Steadman's simple form below 80 °F). °C in, °C out. */
export function heatIndex(tC, rh) {
  if (!Number.isFinite(tC) || !Number.isFinite(rh)) return NaN;
  const T = (tC * 9) / 5 + 32;
  if (T < 50) return tC; // the index is not defined for cool air; humidity has no heating effect
  let hi = 0.5 * (T + 61 + (T - 68) * 1.2 + rh * 0.094);
  if ((hi + T) / 2 >= 80) {
    hi = -42.379 + 2.04901523 * T + 10.14333127 * rh - 0.22475541 * T * rh
      - 0.00683783 * T * T - 0.05481717 * rh * rh + 0.00122874 * T * T * rh
      + 0.00085282 * T * rh * rh - 0.00000199 * T * T * rh * rh;
    if (rh < 13 && T >= 80 && T <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
    else if (rh > 85 && T >= 80 && T <= 87) hi += ((rh - 85) / 10) * ((87 - T) / 5);
  }
  return ((hi - 32) * 5) / 9;
}

// One colour ramp for all temperature-like metrics, so maps are comparable across pills.
const TEMP_STOPS = [
  [-15, '#1d2b6b'], [-5, '#2f5fb8'], [5, '#2f9fd0'], [12, '#38c0b0'], [18, '#6fd38a'],
  [24, '#c9e26a'], [28, '#f6d356'], [32, '#f8a23e'], [36, '#f26a35'], [40, '#de2f3b'],
  [44, '#b3164c'], [48, '#7d0b5c'], [54, '#4b0552'],
];
const tempColor = { type: 'smooth', min: -15, max: 54, stops: TEMP_STOPS };
const fmt1 = (v) => `${v.toFixed(1)}°C`;
const fmt0 = (v) => `${Math.round(v)}°C`;

const heatIndexMetric = {
  id: 'hi',
  label: 'Heat Index',
  name: 'Heat Index',
  field: 'hi',
  unit: '°C',
  format: fmt0,
  color: tempColor,
  bands: [
    { from: -Infinity, to: 27, label: 'No heat stress', color: '#6fd38a', range: '< 27 °C', advice: 'Below the range where the heat index applies; it equals air temperature here.' },
    { from: 27, to: 32, label: 'Caution', color: '#f6d356', range: '27–32 °C', advice: 'Fatigue is possible with prolonged exposure or physical activity.' },
    { from: 32, to: 39, label: 'Extreme Caution', color: '#f8a23e', range: '32–39 °C', advice: 'Heat cramps and heat exhaustion are possible. Long exposure and activity can lead to heatstroke.' },
    { from: 39, to: 51, label: 'Danger', color: '#de2f3b', range: '39–51 °C', advice: 'Heat cramps and heat exhaustion are likely; heatstroke is possible with prolonged exposure.' },
    { from: 51, to: Infinity, label: 'Extreme Danger', color: '#7d0b5c', range: '≥ 51 °C', advice: 'Heatstroke is highly likely.' },
  ],
  about: `How hot it feels in the shade once humidity is taken into account. Humid air slows sweat evaporation, so 35 °C at 70% humidity feels like about 50 °C. The US National Weather Service formula and categories are used here. India's IMD has issued an experimental heat index on the same idea since 2024. Values assume shade and light wind; direct sun can add up to 8 °C.`,
  method: 'NWS Rothfusz regression from 2 m air temperature and relative humidity.',
};

const wetBulbMetric = {
  id: 'wb',
  label: 'Wet-bulb',
  name: 'Wet-bulb Temperature',
  field: 'wb',
  unit: '°C',
  format: fmt1,
  color: {
    type: 'smooth', min: -10, max: 36,
    stops: [[-10, '#1d2b6b'], [0, '#2f5fb8'], [10, '#2f9fd0'], [16, '#38c0b0'], [20, '#6fd38a'],
      [24, '#f6d356'], [26, '#f8a23e'], [28, '#f26a35'], [31, '#de2f3b'], [33, '#b3164c'], [35, '#4b0552']],
  },
  bands: [
    { from: -Infinity, to: 24, label: 'Low', color: '#6fd38a', range: '< 24 °C', advice: 'The body can shed heat by sweating without difficulty.' },
    { from: 24, to: 28, label: 'Moderate', color: '#f6d356', range: '24–28 °C', advice: 'Hard physical work becomes risky. Take breaks and drink water.' },
    { from: 28, to: 31, label: 'High', color: '#f26a35', range: '28–31 °C', advice: 'Dangerous for older adults, outdoor workers and people with health conditions. Avoid exertion.' },
    { from: 31, to: 35, label: 'Extreme', color: '#b3164c', range: '31–35 °C', advice: 'Lab studies show even healthy young adults cannot keep their core temperature stable here for long.' },
    { from: 35, to: Infinity, label: 'Beyond survivable', color: '#4b0552', range: '≥ 35 °C', advice: 'The theoretical limit: the body cannot cool itself at all, even at rest in the shade.' },
  ],
  about: `The lowest temperature air can reach by evaporating water into it. That makes it a direct measure of how well sweat can cool you. It is the metric used in climate research on survivability, and it matters most in humid coastal and eastern India, where wet-bulb values climb even when air temperatures look moderate.`,
  method: 'Open-Meteo wet-bulb temperature at 2 m, derived from temperature and humidity.',
};

const feelsLikeMetric = {
  id: 'at',
  label: 'Feels Like',
  name: 'Feels-like Temperature',
  field: 'at',
  unit: '°C',
  format: fmt0,
  color: tempColor,
  bands: [
    { from: -Infinity, to: 10, label: 'Cold', color: '#2f9fd0', range: '< 10 °C', advice: 'Dress warmly. Cold stress risk for vulnerable groups.' },
    { from: 10, to: 20, label: 'Cool', color: '#38c0b0', range: '10–20 °C', advice: 'Comfortable with a light layer.' },
    { from: 20, to: 27, label: 'Comfortable', color: '#c9e26a', range: '20–27 °C', advice: 'No thermal stress.' },
    { from: 27, to: 32, label: 'Warm', color: '#f6d356', range: '27–32 °C', advice: 'Drink water during activity.' },
    { from: 32, to: 39, label: 'Hot', color: '#f8a23e', range: '32–39 °C', advice: 'Limit strenuous activity at midday.' },
    { from: 39, to: 46, label: 'Very Hot', color: '#de2f3b', range: '39–46 °C', advice: 'Avoid the sun between noon and 4 pm. High risk of heat exhaustion.' },
    { from: 46, to: Infinity, label: 'Extreme', color: '#7d0b5c', range: '≥ 46 °C', advice: 'Heatstroke risk for everyone outdoors.' },
  ],
  about: `Apparent temperature combines air temperature, humidity and wind into a single "what it feels like" number. Unlike the heat index it also works in cold weather, where wind makes it feel colder. It is the feels-like value most weather apps show.`,
  method: 'Open-Meteo apparent temperature (Steadman), from temperature, humidity and wind speed.',
};

const temperatureMetric = {
  id: 't',
  label: 'Temperature',
  name: 'Air Temperature',
  field: 't',
  unit: '°C',
  format: fmt1,
  color: tempColor,
  bands: [
    { from: -Infinity, to: 4, label: 'Cold-wave range', color: '#2f5fb8', range: '< 4 °C', advice: 'IMD declares a cold wave in the plains when the minimum falls to 4 °C or below.' },
    { from: 4, to: 20, label: 'Cool', color: '#38c0b0', range: '4–20 °C', advice: '' },
    { from: 20, to: 30, label: 'Mild to warm', color: '#c9e26a', range: '20–30 °C', advice: '' },
    { from: 30, to: 40, label: 'Hot', color: '#f8a23e', range: '30–40 °C', advice: 'In the hills, 30 °C and above can already qualify as a heatwave.' },
    { from: 40, to: 45, label: 'Heatwave range', color: '#de2f3b', range: '40–45 °C', advice: 'In the plains, IMD declares a heatwave at 40 °C or more when it is also 4.5 °C above normal.' },
    { from: 45, to: 47, label: 'Heatwave', color: '#b3164c', range: '45–47 °C', advice: 'IMD declares a heatwave at 45 °C regardless of the normal.' },
    { from: 47, to: Infinity, label: 'Severe heatwave', color: '#7d0b5c', range: '≥ 47 °C', advice: 'IMD declares a severe heatwave at 47 °C or more.' },
  ],
  about: `Air temperature 2 m above the ground, in the shade. IMD's heatwave criteria are based on the daily maximum, so switch to "Today's peak" when comparing against them. The ranges below use IMD's thresholds for the plains. Coastal stations use 37 °C and hill stations 30 °C.`,
  method: '2 m air temperature from the Open-Meteo best-match weather model.',
};

export const HEAT_METRICS = [heatIndexMetric, wetBulbMetric, feelsLikeMetric, temperatureMetric];
