// Indlæser settings.json og fletter med standardværdier.

export const DEFAULTS = {
  maskine: {
    maxX: 360, maxY: 380,
    offsetX: -10, offsetY: -10,
    pladeBredde: 380, pladeDybde: 400,
    penOppeZ: 50, penNedeZ: 60, tegnFraZ: 59.5,
    stregBredde: 2, stregFarve: '#d42030',
  },
  demo: {
    hastighed: 100, acceleration: 1000, simHastighed: 1, cyklustidMs: 10,
    vinkel: 0, skala: 100, afstand: 10,
    figur: [
      [16, 0, 60], [24, 0, 60], [24, 6, 60],
      [40, 6, 60], [30, 16, 60], [36, 16, 60], [28, 26, 60], [33, 26, 60], [25, 36, 60], [29, 36, 60],
      [20, 50, 60],
      [11, 36, 60], [15, 36, 60], [7, 26, 60], [12, 26, 60], [4, 16, 60], [10, 16, 60], [0, 6, 60],
      [16, 6, 60], [16, 0, 60],
    ],
  },
  forbindelse: { type: 'plcsim' },
};

function merge(base, extra) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) {
    return extra === undefined ? base : extra;
  }
  const out = { ...base };
  for (const k of Object.keys(extra || {})) {
    out[k] = k in base ? merge(base[k], extra[k]) : extra[k];
  }
  return out;
}

export async function loadSettings() {
  try {
    const res = await fetch('/settings.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    return { cfg: merge(DEFAULTS, json), warning: null };
  } catch (err) {
    return { cfg: structuredClone(DEFAULTS), warning: 'Kunne ikke læse settings.json (' + err.message + '). Bruger standardværdier.' };
  }
}
