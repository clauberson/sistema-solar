// A WebGL canvas created without preserveDrawingBuffer is cleared right after
// compositing, so reading it back with drawImage/toDataURL yields solid black
// even when the scene rendered correctly. Everything here therefore goes
// through page.screenshot(), which captures the composited frame, and decodes
// the resulting PNG inside the page.

/**
 * Screenshot the scene, with the HUD hidden first.
 *
 * This isolation is load-bearing, not cosmetic. #scene fills the viewport and
 * the HUD panels and CSS2D label layer paint over it, so a bounding-box
 * screenshot taken with the HUD visible carries plenty of colour and lit area
 * from plain HTML. Measured on this app: with the canvas blanked but the HUD
 * showing, a frame still reports ~1655 colours and ~18% lit — enough to satisfy
 * any "did it render" threshold without a single Three.js pixel. With the HUD
 * hidden the same blank canvas drops to 6 colours and 3.3%, against ~1700 and
 * ~45% for the real scene.
 */
export async function shootScene(page) {
  const wasHidden = await page.evaluate(() => {
    const app = document.querySelector('#app');
    const already = app.classList.contains('hud-hidden');
    app.classList.add('hud-hidden');
    return already;
  });
  // One frame for the compositor to drop the overlays before capturing.
  await page.waitForTimeout(250);
  try {
    return await page.locator('#scene').screenshot();
  } finally {
    if (!wasHidden) {
      await page.evaluate(() => document.querySelector('#app').classList.remove('hud-hidden'));
    }
  }
}

/** Decode a PNG in-page and summarise how much of it is actually drawn. */
export async function describeFrame(page, png) {
  return page.evaluate(async (bytes) => {
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);

    const palette = new Set();
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (r + g + b > 40) lit++;
      palette.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
    }
    return {
      width: bitmap.width,
      height: bitmap.height,
      colors: palette.size,
      litPct: +((100 * lit) / (bitmap.width * bitmap.height)).toFixed(3)
    };
  }, Array.from(png));
}

/**
 * Diff two frames. `bbox` is the decisive part for the asteroid belt: if the
 * per-frame position loop ever collapses every body onto one point, the pixels
 * still change but the bounding box shrinks to almost nothing.
 */
export async function diffFrames(page, pngA, pngB) {
  return page.evaluate(async ([a, b]) => {
    const decode = async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return { data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data, w: bitmap.width, h: bitmap.height };
    };
    const A = await decode(a);
    const B = await decode(b);

    let changed = 0;
    let brighter = 0;
    let minRow = Infinity; let maxRow = -1;
    let minCol = Infinity; let maxCol = -1;

    for (let i = 0, px = 0; i < A.data.length; i += 4, px++) {
      const delta = Math.abs(A.data[i] - B.data[i])
        + Math.abs(A.data[i + 1] - B.data[i + 1])
        + Math.abs(A.data[i + 2] - B.data[i + 2]);
      if (delta <= 18) continue;
      changed++;
      if (B.data[i] + B.data[i + 1] + B.data[i + 2] > A.data[i] + A.data[i + 1] + A.data[i + 2]) brighter++;
      const row = Math.floor(px / A.w);
      const col = px % A.w;
      if (row < minRow) minRow = row;
      if (row > maxRow) maxRow = row;
      if (col < minCol) minCol = col;
      if (col > maxCol) maxCol = col;
    }

    return {
      changedPx: changed,
      brighterPct: changed ? +((100 * brighter) / changed).toFixed(1) : 0,
      spreadRows: maxRow < 0 ? 0 : maxRow - minRow,
      spreadCols: maxCol < 0 ? 0 : maxCol - minCol
    };
  }, [Array.from(pngA), Array.from(pngB)]);
}

/**
 * Record how many vertices each gl.POINTS draw call submits.
 *
 * Must be installed before the page loads. This instruments the GPU boundary
 * rather than reaching into Three.js, so it needs no test hook in production
 * code and measures what is actually drawn rather than what was configured.
 */
export async function instrumentPointDraws(page) {
  await page.addInitScript(() => {
    window.__pointDraws = [];
    const patch = (proto) => {
      if (!proto || typeof proto.drawArrays !== 'function') return;
      const original = proto.drawArrays;
      proto.drawArrays = function patched(mode, first, count) {
        // 0x0000 is gl.POINTS in both WebGL 1 and 2.
        if (mode === 0x0000) window.__pointDraws.push(count);
        return original.call(this, mode, first, count);
      };
    };
    patch(window.WebGLRenderingContext?.prototype);
    patch(window.WebGL2RenderingContext?.prototype);
  });
}

/** Clear the recorded draws, let a few frames run, and return what was drawn. */
export async function samplePointDraws(page, settleMs = 1500) {
  await page.evaluate(() => { window.__pointDraws = []; });
  await page.waitForTimeout(settleMs);
  return page.evaluate(() => [...new Set(window.__pointDraws)].sort((a, b) => a - b));
}

/** Wait for the scene to exist and give the render loop time to settle. */
export async function waitForScene(page) {
  await page.waitForSelector('#scene canvas', { state: 'attached' });
  await page.waitForFunction(() => {
    const c = document.querySelector('#scene canvas');
    return c && c.width > 0 && c.height > 0;
  });
  await page.waitForTimeout(2500);
}

/** Collect console errors, page exceptions and failed requests for a test. */
export function collectErrors(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => {
    // Navigations aborted by the test teardown are not app failures.
    const reason = r.failure()?.errorText || '';
    if (!reason.includes('ERR_ABORTED')) errors.push(`requestfailed: ${r.url()} ${reason}`);
  });
  return errors;
}
