export const BODIES = [
  { key: 'sun', name: 'Sol', kind: 'star', radiusKm: 696340, radiusVisual: 3.15, radiusScientific: 1.45, color: 0xffc84a, well: 70, soft: 12, rotationHours: 609.12, horizonsTarget: 'sun' },
  { key: 'mercury', name: 'Mercúrio', kind: 'planet', radiusKm: 2439.7, radiusVisual: 0.40, radiusScientific: 0.32, color: 0xa9a3a0, well: 1.3, soft: 0.8, rotationHours: 1407.6, horizonsTarget: 'mercury' },
  { key: 'venus', name: 'Vênus', kind: 'planet', radiusKm: 6051.8, radiusVisual: 0.68, radiusScientific: 0.46, color: 0xd9ad62, well: 1.6, soft: 1.1, rotationHours: -5832.5, horizonsTarget: 'venus' },
  { key: 'earth', name: 'Terra', kind: 'planet', radiusKm: 6371.0, radiusVisual: 0.72, radiusScientific: 0.48, color: 0x3c86d8, well: 1.7, soft: 1.1, rotationHours: 23.934, horizonsTarget: 'earth' },
  { key: 'mars', name: 'Marte', kind: 'planet', radiusKm: 3389.5, radiusVisual: 0.54, radiusScientific: 0.38, color: 0xbb5b3c, well: 1.5, soft: 1.0, rotationHours: 24.623, horizonsTarget: 'mars' },
  { key: 'jupiter', name: 'Júpiter', kind: 'planet', radiusKm: 69911, radiusVisual: 1.72, radiusScientific: 0.95, color: 0xc59d78, well: 4.2, soft: 3.0, rotationHours: 9.925, horizonsTarget: 'jupiter' },
  { key: 'saturn', name: 'Saturno', kind: 'planet', radiusKm: 58232, radiusVisual: 1.48, radiusScientific: 0.86, color: 0xd4bd83, well: 3.4, soft: 2.7, rotationHours: 10.656, ring: true, horizonsTarget: 'saturn' },
  { key: 'uranus', name: 'Urano', kind: 'planet', radiusKm: 25362, radiusVisual: 1.02, radiusScientific: 0.65, color: 0x8bd5dc, well: 2.2, soft: 2.0, rotationHours: -17.24, horizonsTarget: 'uranus' },
  { key: 'neptune', name: 'Netuno', kind: 'planet', radiusKm: 24622, radiusVisual: 1.00, radiusScientific: 0.64, color: 0x4169d8, well: 2.3, soft: 2.0, rotationHours: 16.11, horizonsTarget: 'neptune' }
];

export const SATELLITES = [
  { key: 'moon', name: 'Lua', parent: 'earth', radiusKm: 1737.4, distanceKm: 384400, periodDays: 27.321661, inclinationDeg: 5.145, phaseDeg: 218, color: 0xd9d9d4, horizonsTarget: 'moon' },
  { key: 'io', name: 'Io', parent: 'jupiter', radiusKm: 1821.6, distanceKm: 421700, periodDays: 1.769138, inclinationDeg: 0.05, phaseDeg: 35, color: 0xe5c15d, horizonsTarget: 'io' },
  { key: 'europa', name: 'Europa', parent: 'jupiter', radiusKm: 1560.8, distanceKm: 671034, periodDays: 3.551181, inclinationDeg: 0.47, phaseDeg: 150, color: 0xc8b69a, horizonsTarget: 'europa' },
  { key: 'ganymede', name: 'Ganimedes', parent: 'jupiter', radiusKm: 2634.1, distanceKm: 1070412, periodDays: 7.154553, inclinationDeg: 0.20, phaseDeg: 265, color: 0x9b8a75, horizonsTarget: 'ganymede' },
  { key: 'callisto', name: 'Calisto', parent: 'jupiter', radiusKm: 2410.3, distanceKm: 1882709, periodDays: 16.689018, inclinationDeg: 0.28, phaseDeg: 310, color: 0x76695f, horizonsTarget: 'callisto' },
  { key: 'mimas', name: 'Mimas', parent: 'saturn', radiusKm: 198.2, distanceKm: 185539, periodDays: 0.942422, inclinationDeg: 1.57, phaseDeg: 20, color: 0xc9c9c4, horizonsTarget: 'mimas' },
  { key: 'enceladus', name: 'Encélado', parent: 'saturn', radiusKm: 252.1, distanceKm: 238042, periodDays: 1.370218, inclinationDeg: 0.01, phaseDeg: 82, color: 0xe6eef2, horizonsTarget: 'enceladus' },
  { key: 'tethys', name: 'Tétis', parent: 'saturn', radiusKm: 531.1, distanceKm: 294672, periodDays: 1.887802, inclinationDeg: 1.12, phaseDeg: 140, color: 0xd8d5cf, horizonsTarget: 'tethys' },
  { key: 'dione', name: 'Dione', parent: 'saturn', radiusKm: 561.4, distanceKm: 377415, periodDays: 2.736915, inclinationDeg: 0.02, phaseDeg: 205, color: 0xd7d4cd, horizonsTarget: 'dione' },
  { key: 'rhea', name: 'Reia', parent: 'saturn', radiusKm: 763.8, distanceKm: 527068, periodDays: 4.518212, inclinationDeg: 0.35, phaseDeg: 250, color: 0xbfbdb8, horizonsTarget: 'rhea' },
  { key: 'titan', name: 'Titã', parent: 'saturn', radiusKm: 2574.7, distanceKm: 1221865, periodDays: 15.945421, inclinationDeg: 0.33, phaseDeg: 315, color: 0xd49a48, horizonsTarget: 'titan' },
  { key: 'iapetus', name: 'Jápeto', parent: 'saturn', radiusKm: 734.5, distanceKm: 3560854, periodDays: 79.3215, inclinationDeg: 15.47, phaseDeg: 60, color: 0xa49b8c, horizonsTarget: 'iapetus' }
];

export const COMETS = [
  { key: 'halley', name: '1P/Halley', kind: 'comet', a: 17.834, e: 0.96714, i: 162.26, node: 58.42, argPeri: 111.33, perihelionJd: 2446470.5, radiusVisual: 0.22, color: 0x9ee8ff, horizonsTarget: 'halley' },
  { key: 'hale-bopp', name: 'C/1995 O1 Hale-Bopp', kind: 'comet', a: 186.5, e: 0.99496, i: 89.4, node: 282.47, argPeri: 130.59, perihelionJd: 2450539.6, radiusVisual: 0.20, color: 0xc4f3ff, horizonsTarget: 'hale-bopp' },
  { key: 'neowise', name: 'C/2020 F3 NEOWISE', kind: 'comet', a: 358.0, e: 0.99921, i: 128.94, node: 61.01, argPeri: 37.28, perihelionJd: 2459034.18, radiusVisual: 0.18, color: 0x8fdcff, horizonsTarget: 'neowise' }
];

export const HORIZONS_TARGETS = Object.freeze({
  sun: { command: '10', label: 'Sol' }, mercury: { command: '199', label: 'Mercúrio' }, venus: { command: '299', label: 'Vênus' }, earth: { command: '399', label: 'Terra' }, moon: { command: '301', label: 'Lua' }, mars: { command: '499', label: 'Marte' },
  jupiter: { command: '599', label: 'Júpiter' }, io: { command: '501', label: 'Io' }, europa: { command: '502', label: 'Europa' }, ganymede: { command: '503', label: 'Ganimedes' }, callisto: { command: '504', label: 'Calisto' },
  saturn: { command: '699', label: 'Saturno' }, mimas: { command: '601', label: 'Mimas' }, enceladus: { command: '602', label: 'Encélado' }, tethys: { command: '603', label: 'Tétis' }, dione: { command: '604', label: 'Dione' }, rhea: { command: '605', label: 'Reia' }, titan: { command: '606', label: 'Titã' }, iapetus: { command: '608', label: 'Jápeto' },
  uranus: { command: '799', label: 'Urano' }, neptune: { command: '899', label: 'Netuno' },
  halley: { command: 'DES=1P;', label: '1P/Halley' }, 'hale-bopp': { command: 'DES=C/1995 O1;', label: 'C/1995 O1 Hale-Bopp' }, neowise: { command: 'DES=C/2020 F3;', label: 'C/2020 F3 NEOWISE' },
  ceres: { command: 'DES=1;', label: '1 Ceres' }, pallas: { command: 'DES=2;', label: '2 Pallas' }, vesta: { command: 'DES=4;', label: '4 Vesta' }
});

export const HISTORICAL_EVENTS = [
  { id: 'great-conjunction-2020', name: 'Grande Conjunção Júpiter–Saturno', date: '2020-12-21T18:22:00Z', focus: 'Júpiter', note: 'Aproximação aparente histórica de Júpiter e Saturno.' },
  { id: 'apollo-11', name: 'Apollo 11 — pouso na Lua', date: '1969-07-20T20:17:40Z', focus: 'Lua', note: 'Momento aproximado do pouso do módulo Eagle.' },
  { id: 'halley-1986', name: 'Halley — periélio de 1986', date: '1986-02-09T00:00:00Z', focus: '1P/Halley', note: 'Retorno histórico do cometa Halley ao periélio.' },
  { id: 'sl9-jupiter', name: 'Shoemaker–Levy 9 — impactos em Júpiter', date: '1994-07-16T20:15:00Z', focus: 'Júpiter', note: 'Início da sequência de impactos observada em Júpiter.' },
  { id: 'voyager-1', name: 'Voyager 1 — lançamento', date: '1977-09-05T12:56:00Z', focus: 'Júpiter', note: 'Data de lançamento da Voyager 1.' },
  { id: 'solar-eclipse-2017', name: 'Eclipse solar total de 2017', date: '2017-08-21T18:26:00Z', focus: 'Lua', note: 'Máximo aproximado do eclipse total sobre os EUA.' }
];

export const ASTEROID_BELT = Object.freeze({ count: 2200, minAu: 2.08, maxAu: 3.45, maxInclinationDeg: 18, seed: 742031 });
