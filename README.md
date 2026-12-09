# Solar System V3

**English** · [Português (Brasil)](README.pt-BR.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

![Node.js](https://img.shields.io/badge/Node.js-22.12%2B-339933?logo=node.js&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-179.1-000000?logo=three.js&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-Node.js%20%7C%20Playwright-45ba4b)

An interactive browser-based 3D solar system simulator built with Three.js. Explore the Sun, eight planets, 12 moons, the asteroid belt and three comets in visual and scientific modes, travel through time and synchronize positions with JPL Horizons ephemerides.

## Features

- Navigable 3D visualization with zoom, rotation and focus on celestial bodies.
- Visual and scientific scales, with distances in astronomical units in scientific mode.
- Date controls, continuous time speed and pause.
- Jump to historical events such as Apollo 11's landing and the Great Conjunction of 2020.
- Configurable layers for moons, asteroids and comets.
- Optional JPL Horizons queries, with caching and local model fallback.
- Desktop and mobile interface.

## Demo

[![Watch the MP4 demonstration: Saturn and its moons in visual mode.](docs/media/demonstracao.jpg)](docs/media/demonstracao.mp4)

Click the thumbnail to watch the 29-second video. It shows scene navigation, focus on Saturn and its moons, switching to scientific mode and synchronizing Jupiter with JPL on the date of the Great Conjunction of 2020.

## Run locally

Requires Node.js 22.12 or later and a WebGL 2 browser. At the project root, install dependencies and start the development server.

```bash
npm ci
npm run dev
```

This starts the Vite development server and Horizons proxy in the same application. Open [http://127.0.0.1:5173](http://127.0.0.1:5173).

The default address is `HOST=127.0.0.1` and `PORT=5173`. To customize it, create an `.env` file based on the [configuration example](.env.example).

## Explore the simulator

- **Visual** compresses distances from the Sun and uses a conceptual gravitational grid.
- **Scientific** shows linear distances in astronomical units (AU), with a J2000 ecliptic grid.

Drag the scene to rotate the camera and use the mouse wheel to zoom. Click **Vista superior** (top view) to return to the overview or use **Focar em** (focus on) to follow a body, view coordinates and identify the data source. **Luas**, **Asteroides** and **Cometas** toggle the respective layers.

Adjust **Data e hora local** (local date and time, between 1600 and 2500) and **Velocidade contínua** (continuous speed). Use **Pausar**, **Retroceder** and **Avançar** to control time.

Select a historical event and click **Viajar para a data** (travel to date). The scene pauses on the event date and attempts to synchronize the focused body.

Press **Esc** to hide or show the interface and scene labels.

## JPL Horizons ephemerides

Select a supported body and click **Sincronizar selecionado** to query its position on the simulation date. Synchronization requires server internet access. If the query fails, the scene continues with the local model.

The browser calls `/api/horizons` on the application server. The proxy sends one query at a time to JPL, enforces a minimum interval, caches in memory and validates the response's major version. Heliocentric vectors use the J2000 ecliptic (ICRF), positions in AU and velocities in AU/day. [Horizons API documentation](https://ssd-api.jpl.nasa.gov/doc/horizons.html)

### Model limitations

- The gravitational grid is illustrative. Body radii and separations between planets and moons are enlarged in the scene, while the panel reports coordinates before enlargement.
- The asteroid belt is procedurally generated with 2,200 points. Moons and comets follow simplified orbits when no synchronized vector is available for the date.
- The local planetary model uses lower nominal-error elements from 1800 through 2050 and the long-range table on other dates. The calculation uses UTC Julian date as an approximation of Barycentric Dynamical Time (TDB) Julian date. [JPL tables and nominal errors](https://ssd.jpl.nasa.gov/planets/approx_pos.html)

## Production

```bash
npm run build
npm start
```

The server serves generated files in `dist/` and keeps `/api/horizons` available. Proxy rate limiting uses the TCP connection IP. Behind a reverse proxy, forwarded requests may share that proxy's IP.

## Tests and validation

```bash
npm run check                    # check script syntax
npm test                         # run unit tests
npx playwright install chromium  # install the test browser
npm run test:e2e
```

The end-to-end test builds production files and checks scene rendering, the asteroid belt, body selection, modes, time controls, Esc, resizing and WebGL recovery. Headless Chromium uses SwiftShader software rendering. On Linux, `npx playwright install --with-deps chromium` also installs the necessary system libraries.

## Project structure

- [src/main.js](src/main.js) — 3D scene, animation and interaction.
- [src/hud.js](src/hud.js) — interface, controls and shortcuts.
- [src/data.js](src/data.js) — celestial bodies and historical events.
- [src/astronomy.js](src/astronomy.js) and [src/local-ephemeris.js](src/local-ephemeris.js) — calculations and local ephemerides.
- [src/horizons-client.js](src/horizons-client.js) and [server.mjs](server.mjs) — JPL Horizons integration.
- [src/sim-math.js](src/sim-math.js) and [src/prng.js](src/prng.js) — scales, speed and deterministic generation.
- [tests/e2e/](tests/e2e/) — Playwright end-to-end tests.

## Architecture overview

```mermaid
flowchart LR
    A[Browser / HUD] --> B[Three.js scene]
    A --> C[Simulation and local ephemerides]
    C --> B
    A --> D[Horizons client]
    D --> E[Application server / cache]
    E --> F[JPL Horizons API]
    D --> C
```

Remote integration is optional: the simulation keeps the local model as fallback. Review the scientific limitations above before using the results for applications requiring astronomical precision.

## Contributing

Include simulated date, selected body, visualization mode, browser and reproduction steps in reports. Run `npm run check`, `npm test` and, for interface changes, `npm run test:e2e` before proposing changes.

## License

Original code and documentation are licensed under [MIT](LICENSE), subject to the exclusions and attributions in [NOTICE](NOTICE).
