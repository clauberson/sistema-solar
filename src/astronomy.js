export const AU_KM = 149_597_870.7;
export const MS_PER_DAY = 86_400_000;
export const J2000_JD = 2_451_545.0;
const DEG = Math.PI / 180;

// JPL Solar System Dynamics: Approximate Positions of the Planets.
// Table 1: 1800-2050. Table 2a/2b: long-range 3000 BC-3000 AD.
// Each element is [value at J2000, rate per Julian century].
const JPL_SHORT = {
  mercury: {
    a: [0.38709927, 0.00000037], e: [0.20563593, 0.00001906], I: [7.00497902, -0.00594749],
    L: [252.25032350, 149472.67411175], longPeri: [77.45779628, 0.16047689], node: [48.33076593, -0.12534081]
  },
  venus: {
    a: [0.72333566, 0.00000390], e: [0.00677672, -0.00004107], I: [3.39467605, -0.00078890],
    L: [181.97909950, 58517.81538729], longPeri: [131.60246718, 0.00268329], node: [76.67984255, -0.27769418]
  },
  earth: {
    a: [1.00000261, 0.00000562], e: [0.01671123, -0.00004392], I: [-0.00001531, -0.01294668],
    L: [100.46457166, 35999.37244981], longPeri: [102.93768193, 0.32327364], node: [0, 0]
  },
  mars: {
    a: [1.52371034, 0.00001847], e: [0.09339410, 0.00007882], I: [1.84969142, -0.00813131],
    L: [-4.55343205, 19140.30268499], longPeri: [-23.94362959, 0.44441088], node: [49.55953891, -0.29257343]
  },
  jupiter: {
    a: [5.20288700, -0.00011607], e: [0.04838624, -0.00013253], I: [1.30439695, -0.00183714],
    L: [34.39644051, 3034.74612775], longPeri: [14.72847983, 0.21252668], node: [100.47390909, 0.20469106]
  },
  saturn: {
    a: [9.53667594, -0.00125060], e: [0.05386179, -0.00050991], I: [2.48599187, 0.00193609],
    L: [49.95424423, 1222.49362201], longPeri: [92.59887831, -0.41897216], node: [113.66242448, -0.28867794]
  },
  uranus: {
    a: [19.18916464, -0.00196176], e: [0.04725744, -0.00004397], I: [0.77263783, -0.00242939],
    L: [313.23810451, 428.48202785], longPeri: [170.95427630, 0.40805281], node: [74.01692503, 0.04240589]
  },
  neptune: {
    a: [30.06992276, 0.00026291], e: [0.00859048, 0.00005105], I: [1.77004347, 0.00035372],
    L: [-55.12002969, 218.45945325], longPeri: [44.96476227, -0.32241464], node: [131.78422574, -0.00508664]
  }
};

const JPL_LONG = {
  mercury: {
    a: [0.38709843, 0.00000000], e: [0.20563661, 0.00002123], I: [7.00559432, -0.00590158],
    L: [252.25166724, 149472.67486623], longPeri: [77.45771895, 0.15940013], node: [48.33961819, -0.12214182]
  },
  venus: {
    a: [0.72332102, -0.00000026], e: [0.00676399, -0.00005107], I: [3.39777545, 0.00043494],
    L: [181.97970850, 58517.81560260], longPeri: [131.76755713, 0.05679648], node: [76.67261496, -0.27274174]
  },
  earth: {
    a: [1.00000018, -0.00000003], e: [0.01673163, -0.00003661], I: [-0.00054346, -0.01337178],
    L: [100.46691572, 35999.37306329], longPeri: [102.93005885, 0.31795260], node: [-5.11260389, -0.24123856]
  },
  mars: {
    a: [1.52371243, 0.00000097], e: [0.09336511, 0.00009149], I: [1.85181869, -0.00724757],
    L: [-4.56813164, 19140.29934243], longPeri: [-23.91744784, 0.45223625], node: [49.71320984, -0.26852431]
  },
  jupiter: {
    a: [5.20248019, -0.00002864], e: [0.04853590, 0.00018026], I: [1.29861416, -0.00322699],
    L: [34.33479152, 3034.90371757], longPeri: [14.27495244, 0.18199196], node: [100.29282654, 0.13024619]
  },
  saturn: {
    a: [9.54149883, -0.00003065], e: [0.05550825, -0.00032044], I: [2.49424102, 0.00451969],
    L: [50.07571329, 1222.11494724], longPeri: [92.86136063, 0.54179478], node: [113.63998702, -0.25015002]
  },
  uranus: {
    a: [19.18797948, -0.00020455], e: [0.04685740, -0.00001550], I: [0.77298127, -0.00180155],
    L: [314.20276625, 428.49512595], longPeri: [172.43404441, 0.09266985], node: [73.96250215, 0.05739699]
  },
  neptune: {
    a: [30.06952752, 0.00006447], e: [0.00895439, 0.00000818], I: [1.77005520, 0.00022400],
    L: [304.22289287, 218.46515314], longPeri: [46.68158724, 0.01009938], node: [131.78635853, -0.00606302]
  }
};

const LONG_CORRECTIONS = {
  jupiter: { b: -0.00012452, c: 0.06064060, s: -0.35635438, f: 38.35125 },
  saturn: { b: 0.00025899, c: -0.13434469, s: 0.87320147, f: 38.35125 },
  uranus: { b: 0.00058331, c: -0.97731848, s: 0.17689245, f: 7.67025 },
  neptune: { b: -0.00041348, c: 0.68346318, s: -0.10162547, f: 7.67025 }
};

export const PLANET_KEYS = Object.freeze(Object.keys(JPL_SHORT));

export function julianDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new TypeError('Data inválida.');
  return 2440587.5 + date.getTime() / MS_PER_DAY;
}

function astronomicalYear(date) {
  return date.getUTCFullYear();
}

export function accuracyForDate(date) {
  const year = astronomicalYear(date);
  if (year >= 1800 && year <= 2050) {
    return { table: 'short', level: 'nominal', label: 'JPL 1800–2050', message: 'Faixa principal dos elementos JPL de menor erro nominal.' };
  }
  if (year >= -2999 && year <= 3000) {
    return { table: 'long', level: 'extended', label: 'JPL longo alcance', message: 'Aproximação de longo alcance JPL; erros crescem, sobretudo nos planetas externos.' };
  }
  return { table: 'long', level: 'outside', label: 'Fora da faixa JPL', message: 'Data fora da faixa de ajuste publicada (3000 a.C.–3000 d.C.). Resultado apenas extrapolado.' };
}

function normalizeDegrees(value) {
  let result = ((value + 180) % 360 + 360) % 360 - 180;
  if (result === -180) result = 180;
  return result;
}

function solveKepler(meanAnomalyRad, eccentricity) {
  let E = meanAnomalyRad + eccentricity * Math.sin(meanAnomalyRad);
  for (let i = 0; i < 12; i++) {
    const delta = (meanAnomalyRad - (E - eccentricity * Math.sin(E))) / (1 - eccentricity * Math.cos(E));
    E += delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return E;
}

export function orbitalElementsAt(planetKey, date) {
  const accuracy = accuracyForDate(date);
  const table = accuracy.table === 'short' ? JPL_SHORT : JPL_LONG;
  const source = table[planetKey];
  if (!source) throw new RangeError(`Planeta desconhecido: ${planetKey}`);

  const T = (julianDate(date) - J2000_JD) / 36525;
  const element = (pair) => pair[0] + pair[1] * T;
  const elements = {
    a: element(source.a),
    e: element(source.e),
    I: element(source.I),
    L: element(source.L),
    longPeri: element(source.longPeri),
    node: element(source.node),
    T,
    accuracy
  };

  let correction = 0;
  if (accuracy.table === 'long' && LONG_CORRECTIONS[planetKey]) {
    const { b, c, s, f } = LONG_CORRECTIONS[planetKey];
    correction = b * T * T + c * Math.cos(f * T * DEG) + s * Math.sin(f * T * DEG);
  }

  elements.omega = normalizeDegrees(elements.longPeri - elements.node);
  elements.M = normalizeDegrees(elements.L - elements.longPeri + correction);
  return elements;
}

function eclipticFromOrbitalPlane(xPrime, yPrime, elements) {
  const omega = elements.omega * DEG;
  const node = elements.node * DEG;
  const I = elements.I * DEG;
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);
  const cosO = Math.cos(node);
  const sinO = Math.sin(node);
  const cosI = Math.cos(I);
  const sinI = Math.sin(I);

  const x = (cosW * cosO - sinW * sinO * cosI) * xPrime
    + (-sinW * cosO - cosW * sinO * cosI) * yPrime;
  const y = (cosW * sinO + sinW * cosO * cosI) * xPrime
    + (-sinW * sinO + cosW * cosO * cosI) * yPrime;
  const z = (sinW * sinI) * xPrime + (cosW * sinI) * yPrime;
  return { x, y, z };
}

export function heliocentricPosition(planetKey, date) {
  const elements = orbitalElementsAt(planetKey, date);
  const E = solveKepler(elements.M * DEG, elements.e);
  const xPrime = elements.a * (Math.cos(E) - elements.e);
  const yPrime = elements.a * Math.sqrt(1 - elements.e * elements.e) * Math.sin(E);
  const ecliptic = eclipticFromOrbitalPlane(xPrime, yPrime, elements);
  const distanceAu = Math.hypot(ecliptic.x, ecliptic.y, ecliptic.z);

  return {
    ...ecliptic,
    distanceAu,
    distanceKm: distanceAu * AU_KM,
    eccentricAnomaly: E / DEG,
    elements,
    accuracy: elements.accuracy
  };
}

export function orbitPoints(planetKey, date, segments = 240) {
  const elements = orbitalElementsAt(planetKey, date);
  const points = [];
  for (let i = 0; i <= segments; i++) {
    const E = (i / segments) * Math.PI * 2;
    const xPrime = elements.a * (Math.cos(E) - elements.e);
    const yPrime = elements.a * Math.sqrt(1 - elements.e * elements.e) * Math.sin(E);
    points.push(eclipticFromOrbitalPlane(xPrime, yPrime, elements));
  }
  return points;
}
