const app = document.querySelector('#app');

if (app) {
  const hudSelectors = ['.topbar', '.control-panel', '.info-card', '.legend'];
  let hudVisible = true;

  function setHudVisible(visible) {
    hudVisible = Boolean(visible);
    app.classList.toggle('hud-hidden', !hudVisible);
    app.dataset.hudVisible = String(hudVisible);

    for (const selector of hudSelectors) {
      const element = document.querySelector(selector);
      if (element) element.setAttribute('aria-hidden', String(!hudVisible));
    }

    const labelLayer = document.querySelector('#scene .label-layer');
    if (labelLayer) labelLayer.setAttribute('aria-hidden', String(!hudVisible));
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.repeat) return;
    event.preventDefault();
    setHudVisible(!hudVisible);
  }, { capture: true });

  setHudVisible(true);
}
