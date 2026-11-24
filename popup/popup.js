/**
 * Popup controls: persist to storage.sync and show clamped values.
 */
(function () {
  const ext = wgExt;
  const { STORAGE_KEYS, mapFromStorage, mapForStorage } = wgSettings;

  const els = {
    enabled: document.getElementById("wg-enabled"),
    density: document.getElementById("wg-density"),
    blur: document.getElementById("wg-blur"),
    darkness: document.getElementById("wg-darkness"),
    enabledVal: document.getElementById("wg-enabled-val"),
    densityVal: document.getElementById("wg-density-val"),
    blurVal: document.getElementById("wg-blur-val"),
    darknessVal: document.getElementById("wg-darkness-val"),
  };

  function formatDensity(v) {
    return Number(v).toFixed(2);
  }

  function updateLabels(vars) {
    els.enabledVal.textContent = vars.wgEnabled ? "on" : "off";
    els.densityVal.textContent = formatDensity(vars.wgDensity);
    els.blurVal.textContent = `${vars.wgBlur}px`;
    els.darknessVal.textContent = vars.wgDarkness.toFixed(2);
  }

  function syncUi(vars) {
    els.enabled.checked = vars.wgEnabled;
    els.density.value = String(vars.wgDensity);
    els.blur.value = String(vars.wgBlur);
    els.darkness.value = String(vars.wgDarkness);
    updateLabels(vars);
  }

  function readUi() {
    return mapForStorage({
      wgEnabled: els.enabled.checked,
      wgDensity: Number(els.density.value),
      wgBlur: Number(els.blur.value),
      wgDarkness: Number(els.darkness.value),
    });
  }

  function persist(vars) {
    if (!ext || !ext.storage || !ext.storage.sync) {
      syncUi(vars);
      return;
    }
    Promise.resolve(ext.storage.sync.set(vars))
      .then(() => syncUi(vars))
      .catch(() => syncUi(mapFromStorage({})));
  }

  function onControlChange() {
    const vars = readUi();
    updateLabels(vars);
    persist(vars);
  }

  for (const el of [els.enabled, els.density, els.blur, els.darkness]) {
    el.addEventListener("input", onControlChange);
    el.addEventListener("change", onControlChange);
  }

  if (ext && ext.storage && ext.storage.sync) {
    Promise.resolve(ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => syncUi(mapFromStorage(items)))
      .catch(() => syncUi(mapFromStorage({})));
  } else {
    syncUi(mapFromStorage({}));
  }
})();