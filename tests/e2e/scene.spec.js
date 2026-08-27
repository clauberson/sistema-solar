import { expect, test } from '@playwright/test';
import {
  collectErrors,
  describeFrame,
  diffFrames,
  instrumentPointDraws,
  samplePointDraws,
  shootScene,
  waitForScene
} from './helpers.js';

let errors;

test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  // Must be installed before the first navigation to catch every draw call.
  await instrumentPointDraws(page);
  await page.goto('/');
  await waitForScene(page);
});

test.afterEach(() => {
  expect(errors, `erros no navegador:\n${errors.join('\n')}`).toEqual([]);
});

test('a cena 3D renderiza de fato, não apenas um canvas vazio', async ({ page }) => {
  // shootScene hides the HUD, so what is measured here is the canvas alone.
  const frame = await describeFrame(page, await shootScene(page));

  // Measured on this app with the HUD hidden: the real scene (star field,
  // gravity mesh, the Sun's glow, planets) lands around 1700 colours and 45%
  // lit, while a blanked canvas falls to 6 colours and 3.3% — the page
  // background showing through. These thresholds sit far from both.
  expect(frame.colors).toBeGreaterThan(200);
  expect(frame.litPct).toBeGreaterThan(15);
});

test('o HUD é populado pelo JS (o módulo executou até o fim)', async ({ page }) => {
  // Sun + 8 planets + 12 satellites + 3 comets + the "Sistema Solar" entry.
  await expect(page.locator('#focusSelect option')).toHaveCount(25);
  await expect(page.locator('#eventSelect option')).toHaveCount(6);
  await expect(page.locator('#utcTime')).toContainText('UTC');
  await expect(page.locator('#speedValue')).toContainText('dias/s');
});

test('o cinturão de asteroides desenha 2200 corpos distribuídos, não colapsados', async ({ page }) => {
  // Pause first so both captures share one simulation instant, and strip the
  // wireframe mesh and labels so the only variable left is the belt itself.
  await page.locator('#pauseButton').click();
  await page.locator('#gridToggle').uncheck();
  await page.locator('#labelToggle').uncheck();
  await page.locator('#topViewButton').click();
  await page.waitForTimeout(1200);

  await page.locator('#beltToggle').uncheck();
  await page.waitForTimeout(1000);
  const off = await shootScene(page);

  await page.locator('#beltToggle').check();
  await page.waitForTimeout(1200);
  const on = await shootScene(page);

  // Pixel coverage alone cannot tell 2200 bodies from 200: a reduced belt
  // would still light plenty of pixels across the annulus. Instrumenting the
  // gl.POINTS draw calls asserts the count actually submitted to the GPU.
  // The other POINTS draw in the scene is the 3600-star backdrop.
  const pointDraws = await samplePointDraws(page);
  expect(pointDraws, `contagens de gl.POINTS observadas: ${pointDraws}`).toContain(2200);
  expect(pointDraws).toContain(3600);

  const diff = await diffFrames(page, off, on);

  expect(diff.changedPx).toBeGreaterThan(500);

  // Comparing lit area rather than per-pixel direction: planets keep spinning
  // even while the clock is paused (updateBodies still advances rotation), so
  // individual pixels legitimately darken between the two captures. The belt
  // only ever adds points, so total lit area must go up.
  const litOff = (await describeFrame(page, off)).litPct;
  const litOn = (await describeFrame(page, on)).litPct;
  expect(litOn).toBeGreaterThan(litOff);

  // The regression guard: the belt is an annulus spanning most of the frame.
  // A bug in the shared scratch vector would still change pixels, but every
  // body would land on one spot and the spread would collapse.
  expect(diff.spreadRows).toBeGreaterThan(200);
  expect(diff.spreadCols).toBeGreaterThan(200);
});

test('selecionar um corpo atualiza o painel com dados heliocêntricos coerentes', async ({ page }) => {
  await page.locator('#focusSelect').selectOption('Júpiter');
  await page.waitForTimeout(1200);

  await expect(page.locator('#infoTitle')).toHaveText('Júpiter');
  await expect(page.locator('#infoXYZ')).toContainText('UA');

  // Jupiter's heliocentric distance stays within roughly 4.9-5.5 AU.
  const distance = await page.locator('#infoDistance').textContent();
  const au = Number(distance.split('UA')[0].trim().replace(',', '.'));
  expect(au).toBeGreaterThan(4.8);
  expect(au).toBeLessThan(5.6);
});

test('o modo científico troca escala, grade e legenda', async ({ page }) => {
  await page.locator('.mode-switch button[data-mode="scientific"]').click();
  await page.waitForTimeout(1500);

  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'scientific');
  await expect(page.locator('#scaleText')).toContainText('1 UA');
  // The gravity mesh is a visual-mode concept and must be disabled here.
  await expect(page.locator('#gridToggle')).toBeDisabled();

  // Scientific mode measures ~1711 colours with the HUD hidden, against 6 for
  // a blank canvas, so this stays well clear of a false pass.
  const frame = await describeFrame(page, await shootScene(page));
  expect(frame.colors).toBeGreaterThan(200);
});

test('o canvas acompanha o redimensionamento do container', async ({ page }) => {
  for (const viewport of [{ width: 900, height: 600 }, { width: 520, height: 780 }, { width: 1400, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(900);

    const size = await page.evaluate(() => {
      const c = document.querySelector('#scene canvas');
      return { cssW: c.clientWidth, cssH: c.clientHeight, bufW: c.width, bufH: c.height };
    });

    // Buffer is CSS size times devicePixelRatio (1 in headless), and must
    // track the container rather than keeping the size from first paint.
    expect(size.cssW).toBe(viewport.width);
    expect(size.bufW).toBe(size.cssW);
    expect(size.bufH).toBe(size.cssH);
  }
});

test('o tempo avança enquanto a simulação está rodando e para ao pausar', async ({ page }) => {
  const first = await page.locator('#utcTime').textContent();
  await page.waitForTimeout(2500);
  const second = await page.locator('#utcTime').textContent();
  expect(second).not.toBe(first);

  await page.locator('#pauseButton').click();
  await page.waitForTimeout(600);
  const paused = await page.locator('#utcTime').textContent();
  await page.waitForTimeout(2000);
  expect(await page.locator('#utcTime').textContent()).toBe(paused);
});

test('Esc alterna a visibilidade do HUD', async ({ page }) => {
  const app = page.locator('#app');
  await expect(app).not.toHaveClass(/hud-hidden/);

  await page.keyboard.press('Escape');
  await expect(app).toHaveClass(/hud-hidden/);

  await page.keyboard.press('Escape');
  await expect(app).not.toHaveClass(/hud-hidden/);
});

test('a simulação retoma após perda e restauração do contexto WebGL', async ({ page }) => {
  const pauseLabel = () => page.locator('#pauseButton').textContent();
  expect(await pauseLabel()).toBe('Pausar');

  const supported = await page.evaluate(() => {
    const canvas = document.querySelector('#scene canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(gl && gl.getExtension('WEBGL_lose_context'));
  });
  test.skip(!supported, 'WEBGL_lose_context indisponível neste navegador');

  // The extension handle has to be kept across both calls: once the context is
  // lost, getExtension() on it returns null, so it cannot be re-acquired to
  // restore what it just lost.
  await page.evaluate(() => {
    const canvas = document.querySelector('#scene canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    window.__loseContextExt = gl.getExtension('WEBGL_lose_context');
    window.__loseContextExt.loseContext();
  });
  await page.waitForTimeout(800);
  // Losing the context must pause the clock rather than spin on a dead canvas.
  expect(await pauseLabel()).toBe('Continuar');

  await page.evaluate(() => window.__loseContextExt.restoreContext());
  await page.waitForTimeout(1500);

  // ...and restoring it must put the simulation back the way it was, not
  // leave time frozen with no explanation.
  expect(await pauseLabel()).toBe('Pausar');

  // The restored context must be drawing again, not leaving a dead canvas.
  const frame = await describeFrame(page, await shootScene(page));
  expect(frame.colors).toBeGreaterThan(200);
});

test('atalhos de teclado controlam a reprodução fora de campos interativos', async ({ page }) => {
  await page.keyboard.press('Space');
  await expect(page.locator('#pauseButton')).toHaveText('Continuar');

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#pauseButton')).toHaveText('Pausar');
});

test('controles de reprodução permanecem disponíveis em telas pequenas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });

  for (const id of ['reverseButton', 'pauseButton', 'forwardButton', 'nowButton', 'topViewButton']) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
});

test('atalho Escape alterna a visibilidade do HUD', async ({ page }) => {
  const app = page.locator('#app');
  await expect(app).not.toHaveClass(/hud-hidden/);

  await page.keyboard.press('Escape');
  await expect(app).toHaveClass(/hud-hidden/);

  await page.keyboard.press('Escape');
  await expect(app).not.toHaveClass(/hud-hidden/);
});
