// Pure, UI/scene-independent helpers extracted from main.js so they can be
// unit tested without spinning up Three.js or the DOM.

export function visualDistance(au) {
  return 8 + 11 * Math.log2(1 + Math.max(au, 0));
}

// Bounds are required rather than defaulted: they are simulation tuning
// values that belong next to the code that owns them (main.js), not hidden
// as defaults in a shared util where a change would be invisible at the
// call site and silently pass the tests.
export function sliderToDaysPerSecond(value, minDaysPerSecond, maxDaysPerSecond) {
  const min = Math.log(minDaysPerSecond);
  const max = Math.log(maxDaysPerSecond);
  return Math.exp(min + (max - min) * (value / 100));
}

export function formatSpeed(value) {
  if (value < 1) return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} dia/s`;
  return `${Math.round(value).toLocaleString('pt-BR')} dias/s`;
}

export function satelliteDisplayDistance({ parentRadius, moonRadius, clearance, distanceKm, logScale }) {
  return parentRadius + moonRadius + clearance + Math.log1p(distanceKm / 200_000) * logScale;
}
