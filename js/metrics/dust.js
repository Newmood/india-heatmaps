// Dust and haze metrics. dust and aod come from CAMS (Open-Meteo air quality API),
// vis (km) from the Open-Meteo weather forecast.

const dustMetric = {
  id: 'dust',
  label: 'Dust',
  name: 'Surface Dust Concentration',
  field: 'dust',
  unit: 'µg/m³',
  format: (v) => `${Math.round(v)} µg/m³`,
  color: {
    type: 'smooth', min: 0, max: 600,
    stops: [[0, '#f4f1ea'], [10, '#efe6cf'], [25, '#e6d3a3'], [50, '#dcb877'], [100, '#d39a4a'],
      [200, '#c8692f'], [350, '#a63d2c'], [600, '#6b1d2e']],
  },
  bands: [
    { from: -Infinity, to: 20, label: 'Low', color: '#efe6cf', range: '< 20', advice: 'Background levels.' },
    { from: 20, to: 50, label: 'Moderate', color: '#e6d3a3', range: '20–50', advice: 'Light dust in the air. Usually not noticeable.' },
    { from: 50, to: 150, label: 'High', color: '#d39b45', range: '50–150', advice: 'Visible dust haze. Adds directly to PM10 and the AQI.' },
    { from: 150, to: 500, label: 'Very High', color: '#c8692f', range: '150–500', advice: 'Dust event. People with asthma should stay indoors; expect lower visibility.' },
    { from: 500, to: Infinity, label: 'Dust storm', color: '#6b1d2e', range: '≥ 500', advice: 'Dust storm conditions. Stay indoors and avoid travel if possible.' },
  ],
  about: `Mineral dust near the ground, in micrograms per cubic metre of air. Dust blows in from the Thar desert and from as far as Arabia and the Sahara, and peaks from April to June over Rajasthan, Gujarat and the north-western plains. These ranges are descriptive guides; no Indian standard exists for dust alone.`,
  method: 'CAMS global forecast of desert dust at 10 m above ground.',
};

const aodMetric = {
  id: 'aod',
  label: 'Haze (AOD)',
  name: 'Aerosol Optical Depth',
  field: 'aod',
  unit: '',
  format: (v) => v.toFixed(2),
  color: {
    type: 'smooth', min: 0, max: 2,
    stops: [[0, '#eef5f8'], [0.1, '#cfe5ec'], [0.25, '#a3d0c6'], [0.4, '#d8d28a'], [0.6, '#dba657'],
      [0.9, '#cc6c3e'], [1.3, '#9e3a46'], [2, '#5a1f45']],
  },
  bands: [
    { from: -Infinity, to: 0.1, label: 'Very clear', color: '#cfe5ec', range: '< 0.10', advice: 'Clean air column with deep blue skies.' },
    { from: 0.1, to: 0.3, label: 'Clear', color: '#a3d0c6', range: '0.10–0.30', advice: 'Slight haze.' },
    { from: 0.3, to: 0.6, label: 'Hazy', color: '#d8d28a', range: '0.30–0.60', advice: 'Noticeable haze, with a washed-out sky and softer sunlight.' },
    { from: 0.6, to: 1.0, label: 'Heavy haze', color: '#dba657', range: '0.60–1.00', advice: 'Sun visibly dimmed. Typical of winter smog or dust events.' },
    { from: 1.0, to: Infinity, label: 'Very heavy', color: '#9e3a46', range: '≥ 1.00', advice: 'Thick smoke, smog or dust. About a third or less of direct sunlight gets through.' },
  ],
  about: `How much sunlight is blocked by particles in the whole column of air, from the ground to the top of the atmosphere, including dust, smoke and smog. An AOD of 1 means only about 37% of direct sunlight gets through. Unlike surface PM it also captures elevated smoke and dust layers, which is why the Indo-Gangetic Plain often shows some of the highest values in the world.`,
  method: 'CAMS global forecast of total aerosol optical depth at 550 nm.',
};

const visibilityMetric = {
  id: 'vis',
  label: 'Visibility',
  name: 'Visibility',
  field: 'vis',
  unit: 'km',
  format: (v) => (v < 1 ? `${Math.round(v * 1000)} m` : `${v.toFixed(v < 10 ? 1 : 0)} km`),
  // Low visibility renders as dark grey, clear air as pale blue.
  color: {
    type: 'smooth', min: 0, max: 30,
    stops: [[0, '#2b2f36'], [0.2, '#4a5059'], [0.5, '#6b727c'], [1, '#8e959e'], [4, '#b7c0c8'],
      [10, '#d6e3ea'], [20, '#eaf2f6'], [30, '#f3f8fa']],
  },
  bands: [
    { from: -Infinity, to: 0.05, label: 'Very dense fog', color: '#2b2f36', range: '< 50 m', advice: 'Roads, rail and flights are seriously disrupted.' },
    { from: 0.05, to: 0.2, label: 'Dense fog', color: '#4a5059', range: '50–200 m', advice: 'Flight delays are likely. Drive with low-beam lights.' },
    { from: 0.2, to: 0.5, label: 'Moderate fog', color: '#6b727c', range: '200–500 m', advice: 'Slow traffic.' },
    { from: 0.5, to: 1, label: 'Shallow fog', color: '#8e959e', range: '500 m–1 km', advice: '' },
    { from: 1, to: 4, label: 'Mist / haze', color: '#b7c0c8', range: '1–4 km', advice: '' },
    { from: 4, to: 10, label: 'Slight haze', color: '#d6e3ea', range: '4–10 km', advice: '' },
    { from: 10, to: Infinity, label: 'Clear', color: '#eaf2f6', range: '≥ 10 km', advice: '' },
  ],
  about: `How far you can see horizontally. Fog bands follow IMD's categories. Dense winter fog across the Indo-Gangetic Plain, from Punjab to Bihar, is driven by moisture plus pollution particles that water condenses on. Weather models predict fog less reliably than temperature, so treat this layer as an indication, not a report.`,
  method: 'Visibility from the Open-Meteo best-match weather model.',
};

export const DUST_METRICS = [dustMetric, aodMetric, visibilityMetric];
