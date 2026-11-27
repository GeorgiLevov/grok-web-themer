/**
 * Popup controls: persist to storage.sync and show clamped values.
 */
(function () {
  const ext = wgExt;
  const { STORAGE_KEYS, DEFAULTS, mapFromStorage, mapForStorage } = wgSettings;
  const { runSchemaMigration } = wgStorageMigrate;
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
    blur: document.getElementById("wg-blur"),
    darkness: document.getElementById("wg-darkness"),
    reset: document.getElementById("wg-reset"),
    customize: document.getElementById("wg-customize"),
    removeImage: document.getElementById("wg-remove-image"),
    blurVal: document.getElementById("wg-blur-val"),
    darknessVal: document.getElementById("wg-darkness-val"),
  };

  let pendingWriteTimer = null;
  // Bumped on every user edit. A storage read or write that started
  // before the latest edit must not repaint the controls.
  let uiSeq = 0;

  function message(key, substitution) {
    if (!ext || !ext.i18n || typeof ext.i18n.getMessage !== "function") {
      return "";
    }
    if (substitution === undefined) {
      return ext.i18n.getMessage(key);
    }
    return ext.i18n.getMessage(key, String(substitution));
  }

  function updateLabels(vars) {
    els.blurVal.textContent = message("popupBlurValue", vars.wgBlur);
    els.darknessVal.textContent = message("popupDarknessValue", vars.wgDarkness.toFixed(2));
  }

  function syncUi(vars) {
    els.enabled.checked = vars.wgEnabled;
    els.blur.value = String(vars.wgBlur);
    els.darkness.value = String(vars.wgDarkness);
    updateLabels(vars);
  }

  function readUi() {
    return mapForStorage({
      wgEnabled: els.enabled.checked,
      wgBlur: Number(els.blur.value),
      wgDarkness: Number(els.darkness.value),
    });
  }

  function loadFromStorage() {
    if (!ext || !ext.storage || !ext.storage.sync) {
      syncUi(mapFromStorage({}));
      return;
    }
    const seq = uiSeq;
    Promise.resolve(runSchemaMigration(ext.storage.sync))
      .then(() => ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => {
        if (seq === uiSeq) syncUi(mapFromStorage(items));
      })
      .catch(() => {
        if (seq === uiSeq) syncUi(mapFromStorage({}));
      });
  }

  function persistAfterWriteFailure() {
    if (!ext || !ext.storage || !ext.storage.sync) {
      return;
    }
    const seq = uiSeq;
    Promise.resolve(ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => {
        if (seq === uiSeq) syncUi(mapFromStorage(items));
      })
      .catch(() => {
        if (seq === uiSeq) syncUi(mapFromStorage({}));
      });
  }

  function writeToSync(vars) {
    if (!ext || !ext.storage || !ext.storage.sync) {
      syncUi(vars);
      return;
    }
    const seq = uiSeq;
    Promise.resolve(ext.storage.sync.set(vars))
      .then(() => {
        if (seq === uiSeq) syncUi(vars);
      })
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

  function resetToDefaults() {
    uiSeq += 1;
    cancelPendingWrite();
    const vars = mapForStorage(DEFAULTS);
    syncUi(vars);
    writeToSync(vars);
  }

  function refreshRemoveButton(kind) {
    if (!els.removeImage) {
      return;
    }
    const on = kind === "upload";
    els.removeImage.disabled = !on;
    els.removeImage.hidden = !on;
  }

  function loadImageState() {
    if (!ext || !ext.storage || !ext.storage.local) {
      refreshRemoveButton("rain");
      return;
    }
    Promise.resolve(ext.storage.local.get(["bgKind"]))
      .then((items) => refreshRemoveButton(items && items.bgKind))
      .catch(() => refreshRemoveButton("rain"));
  }

  function removeImage() {
    const idb = globalThis.wgBgIdb;
    const cleared = idb && typeof idb.deleteCustom === "function" ? idb.deleteCustom() : null;
    Promise.resolve(cleared)
      .then(() => {
        if (!ext || !ext.storage || !ext.storage.local) {
          return null;
        }
        return Promise.resolve(ext.storage.local.get(["bgRev"])).then((items) => {
          const rev = Number(items && items.bgRev) || 0;
          return ext.storage.local.set({
            bgKind: "rain",
            bgMode: "cover",
            bgTile: 0,
            bgRev: rev + 1,
          });
        });
      })
      .then(() => refreshRemoveButton("rain"))
      .catch(() => refreshRemoveButton("upload"));
  }

  function onControlInput() {
    uiSeq += 1;
    updateLabels(readUi());
    schedulePersist();
  }

  function onControlChange() {
    uiSeq += 1;
    updateLabels(readUi());
    persistNow();
  }

  for (const el of [els.enabled, els.blur, els.darkness]) {
    el.addEventListener("input", onControlInput);
    el.addEventListener("change", onControlChange);
  }
  els.reset.addEventListener("click", resetToDefaults);
  if (els.customize) {
    els.customize.addEventListener("click", () => {
      if (ext && ext.runtime && typeof ext.runtime.openOptionsPage === "function") {
        ext.runtime.openOptionsPage();
      }
    });
  }
  if (els.removeImage) {
    els.removeImage.addEventListener("click", removeImage);
  }

  const hooks = globalThis.wgPopupTestHooks;
  if (hooks && typeof hooks === "object") {
    Object.assign(hooks, {
      schedulePersist,
      persistNow,
      writeToSync,
      readUi,
      cancelPendingWrite,
      resetToDefaults,
      getPendingTimer: () => pendingWriteTimer,
    });
  }

  loadFromStorage();
  loadImageState();
})();