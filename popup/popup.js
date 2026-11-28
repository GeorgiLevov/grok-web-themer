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
    removeImage: document.getElementById("wg-remove-image"),
    file: document.getElementById("wg-file"),
    cover: document.getElementById("wg-cover"),
    repeat: document.getElementById("wg-repeat"),
    tile: document.getElementById("wg-tile"),
    tileRow: document.getElementById("wg-tile-row"),
    extra: document.getElementById("wg-bg-extra"),
    error: document.getElementById("wg-error"),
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

  function classOff(el, off) {
    if (!el) return;
    const parts = String(el.className || "").split(/\s+/).filter((name) => name && name !== "wg-off");
    if (off) parts.push("wg-off");
    el.className = parts.join(" ");
  }

  function showError(text) {
    if (els.error) els.error.textContent = text || "";
  }

  function clampTile(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 32;
    return Math.min(1024, Math.max(32, n));
  }

  function syncImageControls(kind, mode) {
    const on = kind === "upload";
    classOff(els.extra, !on);
    if (els.removeImage) {
      els.removeImage.disabled = !on;
      els.removeImage.hidden = !on;
    }
    const repeat = mode === "repeat" || (els.repeat && els.repeat.checked && mode !== "cover");
    if (els.repeat && mode) els.repeat.checked = mode === "repeat";
    if (els.cover && mode) els.cover.checked = mode !== "repeat";
    classOff(els.tileRow, !(on && (mode === "repeat" || (els.repeat && els.repeat.checked))));
    if (els.tile) els.tile.disabled = !(on && repeat);
  }

  function loadImageState() {
    if (!ext || !ext.storage || !ext.storage.local) {
      syncImageControls("rain", "cover");
      return;
    }
    Promise.resolve(ext.storage.local.get(["bgKind", "bgMode", "bgTile"]))
      .then((items) => {
        const mode = items && items.bgMode === "repeat" ? "repeat" : "cover";
        if (els.tile && items && items.bgTile) els.tile.value = String(clampTile(items.bgTile));
        syncImageControls(items && items.bgKind, mode);
      })
      .catch(() => syncImageControls("rain", "cover"));
  }

  function writeImageMeta(patch) {
    if (!ext || !ext.storage || !ext.storage.local) return Promise.resolve();
    return Promise.resolve(ext.storage.local.get(["bgRev", "bgKind", "bgMode", "bgTile"])).then((items) => {
      const rev = Number(items && items.bgRev) || 0;
      const next = { ...(patch || {}) };
      const bump = Boolean(next.bumpRev);
      delete next.bumpRev;
      delete next.bgRev;
      return ext.storage.local.set({
        bgKind: "upload",
        bgMode: items && items.bgMode === "repeat" ? "repeat" : "cover",
        bgTile: Number(items && items.bgTile) || 0,
        ...next,
        bgRev: bump ? rev + 1 : rev,
      });
    });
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
      .then(() => {
        if (els.file) els.file.value = "";
        syncImageControls("rain", "cover");
      })
      .catch(() => syncImageControls("upload", "cover"));
  }

  function onFile() {
    const validate = globalThis.wgBgValidate;
    const sanitize = globalThis.wgSvgSanitize;
    const idb = globalThis.wgBgIdb;
    const file = els.file && els.file.files && els.file.files[0];
    showError("");
    if (!file || !validate || !idb) return;
    if (file.size > validate.MAX_BYTES) {
      showError(message("popupErrorSize"));
      return;
    }
    const named = file.name || "";
    // Read before any other await. A Firefox toolbar popup can close on the picker.
    const pendingRead = file.arrayBuffer();
    Promise.resolve(pendingRead)
      .then((buf) => {
        const bytes = new Uint8Array(buf);
        const verdict = validate.validateBytes(bytes);
        if (!verdict.ok) {
          showError(verdict.code === "size" ? message("popupErrorSize") : message("popupErrorType"));
          return null;
        }
        let next = bytes;
        if (verdict.mime === "image/svg+xml") {
          const clean = sanitize(new TextDecoder().decode(bytes));
          if (!clean) {
            showError(message("popupErrorRead"));
            return null;
          }
          next = new TextEncoder().encode(clean);
        }
        const mode = els.repeat && els.repeat.checked ? "repeat" : "cover";
        const tile = mode === "repeat" ? clampTile(els.tile && els.tile.value) : 0;
        if (els.tile && mode === "repeat") els.tile.value = String(tile || 32);
        return Promise.resolve(idb.putCustom({
          blob: new Blob([next], { type: verdict.mime }),
          type: verdict.mime,
          size: next.length,
          name: named,
          updatedAt: Date.now(),
        })).then(() => writeImageMeta({ bgMode: mode, bgTile: tile, bumpRev: true }));
      })
      .then((wrote) => {
        if (wrote === null) return;
        syncImageControls("upload", els.repeat && els.repeat.checked ? "repeat" : "cover");
      })
      .catch(() => showError(message("popupErrorRead")));
  }

  function onMode() {
    if (els.extra && String(els.extra.className || "").split(/\s+/).includes("wg-off")) return;
    const mode = els.repeat && els.repeat.checked ? "repeat" : "cover";
    const tile = mode === "repeat" ? clampTile(els.tile && els.tile.value) : 0;
    syncImageControls("upload", mode);
    writeImageMeta({ bgMode: mode, bgTile: tile }).catch(() => showError(message("popupErrorRead")));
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
  if (els.removeImage) els.removeImage.addEventListener("click", removeImage);
  if (els.file) els.file.addEventListener("change", onFile);
  if (els.cover) els.cover.addEventListener("change", onMode);
  if (els.repeat) els.repeat.addEventListener("change", onMode);
  if (els.tile) els.tile.addEventListener("change", onMode);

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