/**
 * Popup controls: persist to storage.sync and show clamped values.
 */
(function () {
  const ext = wgExt;
  const { STORAGE_KEYS, mapFromStorage, mapForStorage } = wgSettings;
  const WRITE_THROTTLE_MS = 600;

  const clock = globalThis.wgPopupClock ?? {
    setTimeout(fn, ms) {
      return setTimeout(fn, ms);
    },
    clearTimeout(id) {
      clearTimeout(id);
    },
  };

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

  let pendingWriteTimer = null;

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

  function loadFromStorage() {
    if (!ext || !ext.storage || !ext.storage.sync) {
      syncUi(mapFromStorage({}));
      return;
    }
    Promise.resolve(ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => syncUi(mapFromStorage(items)))
      .catch(() => syncUi(mapFromStorage({})));
  }

  function persistAfterWriteFailure() {
    if (!ext || !ext.storage || !ext.storage.sync) {
      return;
    }
    Promise.resolve(ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => syncUi(mapFromStorage(items)))
      .catch(() => syncUi(mapFromStorage({})));
  }

  function writeToSync(vars) {
    if (!ext || !ext.storage || !ext.storage.sync) {
      syncUi(vars);
      return;
    }
    Promise.resolve(ext.storage.sync.set(vars))
      .then(() => syncUi(vars))
      .catch(() => persistAfterWriteFailure());
  }

  function cancelPendingWrite() {
    if (pendingWriteTimer !== null) {
      clock.clearTimeout(pendingWriteTimer);
      pendingWriteTimer = null;
    }
  }

  function schedulePersist() {
    cancelPendingWrite();
    pendingWriteTimer = clock.setTimeout(() => {
      pendingWriteTimer = null;
      writeToSync(readUi());
    }, WRITE_THROTTLE_MS);
  }

  function persistNow() {
    cancelPendingWrite();
    writeToSync(readUi());
  }

  function onControlInput() {
    updateLabels(readUi());
    schedulePersist();
  }

  function onControlChange() {
    updateLabels(readUi());
    persistNow();
  }

  for (const el of [els.enabled, els.density, els.blur, els.darkness]) {
    el.addEventListener("input", onControlInput);
    el.addEventListener("change", onControlChange);
  }

  const hooks = globalThis.wgPopupTestHooks;
  if (hooks && typeof hooks === "object") {
    Object.assign(hooks, {
      schedulePersist,
      persistNow,
      writeToSync,
      readUi,
      cancelPendingWrite,
      getPendingTimer: () => pendingWriteTimer,
    });
  }

  loadFromStorage();
})();