/**
 * Settings panel: persist to storage.sync, live paint preview, in-panel upload.
 * Used as the in-page modal iframe and as the off-grok standalone window.
 */
(function () {
  const ext = wgExt;
  const { STORAGE_KEYS, DEFAULTS, mapFromStorage, mapForStorage, writePaintMirror } = wgSettings;
  const { runSchemaMigration } = wgStorageMigrate;
  const WRITE_THROTTLE_MS = 100;
  const search = (typeof location !== "undefined" && location.search) || "";
  const inModal = /(?:^|[?&])wgModal=1(?:&|$)/.test(search);
  const standalone = /(?:^|[?&])wgStandalone=1(?:&|$)/.test(search);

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
    upload: document.getElementById("wg-upload"),
    file: document.getElementById("wg-file"),
    status: document.getElementById("wg-status"),
    imageName: document.getElementById("wg-image-name"),
    close: document.getElementById("wg-close"),
    cover: document.getElementById("wg-cover"),
    repeat: document.getElementById("wg-repeat"),
    tile: document.getElementById("wg-tile"),
    tileRow: document.getElementById("wg-tile-row"),
    extra: document.getElementById("wg-bg-extra"),
    error: document.getElementById("wg-error"),
    blurVal: document.getElementById("wg-blur-val"),
    darknessVal: document.getElementById("wg-darkness-val"),
    shell: typeof document.querySelector === "function" ? document.querySelector(".wg-shell") : null,
  };

  let pendingWriteTimer = null;
  let uiSeq = 0;
  let busy = false;
  let imageFileName = "";

  if (inModal || standalone) {
    document.documentElement.classList.add(inModal ? "wg-modal" : "wg-standalone");
    if (els.close) {
      els.close.hidden = false;
    }
  }

  function reportFrameHeight() {
    if (!inModal || !ext || !ext.runtime || typeof ext.runtime.sendMessage !== "function") {
      return;
    }
    const shell = els.shell || document.body;
    const height = Math.ceil((shell && shell.getBoundingClientRect().height) || document.documentElement.scrollHeight || 0);
    if (!height) {
      return;
    }
    Promise.resolve(ext.runtime.sendMessage({ type: "wgSettingsFrameHeight", height })).catch(() => {});
  }

  function scheduleFrameHeight() {
    if (!inModal) {
      return;
    }
    clock.setTimeout(reportFrameHeight, 0);
  }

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

  function postOptimistic(vars) {
    if (!ext || !ext.runtime || typeof ext.runtime.sendMessage !== "function") {
      return;
    }
    Promise.resolve(ext.runtime.sendMessage({ type: "wgOptimisticPaint", vars })).catch(() => {});
  }

  function requestClose() {
    if (inModal && ext && ext.runtime && typeof ext.runtime.sendMessage === "function") {
      Promise.resolve(ext.runtime.sendMessage({ type: "closeSettingsModal" })).catch(() => {});
      return;
    }
    if (typeof close === "function") {
      close();
    }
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
    const mapped = mapFromStorage(vars);
    Promise.resolve(ext.storage.sync.set(vars))
      .then(() => writePaintMirror(ext.storage.local, mapped))
      .then(() => {
        if (seq === uiSeq) syncUi(mapped);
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
    postOptimistic(vars);
    writeToSync(vars);
  }

  function classOff(el, off) {
    if (!el) return;
    const parts = String(el.className || "")
      .split(/\s+/)
      .filter((name) => name && name !== "wg-off");
    if (off) parts.push("wg-off");
    el.className = parts.join(" ");
  }

  function showError(text) {
    if (els.error) els.error.textContent = text || "";
  }

  function setBusy(on) {
    busy = on === true;
    if (els.file) els.file.disabled = busy;
    if (els.upload) els.upload.disabled = busy;
    if (els.status) els.status.textContent = busy ? message("popupUploadSaving") : "";
  }

  function clampTile(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 32;
    return Math.min(1024, Math.max(32, n));
  }

  function setImageName(name) {
    imageFileName = name ? String(name) : "";
    if (!els.imageName) {
      return;
    }
    if (!imageFileName) {
      els.imageName.hidden = true;
      els.imageName.textContent = "";
      return;
    }
    els.imageName.hidden = false;
    els.imageName.textContent = message("popupImageNamed", imageFileName);
  }

  function syncUploadLabel(on) {
    if (!els.upload) {
      return;
    }
    els.upload.textContent = on ? message("popupReplaceImage") : message("popupUpload");
  }

  function syncImageControls(kind, mode) {
    const on = kind === "upload";
    classOff(els.extra, !on);
    if (els.removeImage) {
      els.removeImage.disabled = !on;
      els.removeImage.hidden = !on;
    }
    if (!on) {
      setImageName("");
    }
    syncUploadLabel(on);
    const repeat = mode === "repeat" || (els.repeat && els.repeat.checked && mode !== "cover");
    if (els.repeat && mode) els.repeat.checked = mode === "repeat";
    if (els.cover && mode) els.cover.checked = mode !== "repeat";
    classOff(els.tileRow, !(on && (mode === "repeat" || (els.repeat && els.repeat.checked))));
    if (els.tile) els.tile.disabled = !(on && repeat);
    scheduleFrameHeight();
  }

  function loadCustomName() {
    if (!ext || !ext.runtime || typeof ext.runtime.sendMessage !== "function") {
      return Promise.resolve("");
    }
    return Promise.resolve(ext.runtime.sendMessage({ type: "getCustomBackground" }))
      .then((res) => (res && res.ok && res.name ? String(res.name) : ""))
      .catch(() => "");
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
        const kind = items && items.bgKind === "upload" ? "upload" : "rain";
        if (kind !== "upload") {
          syncImageControls(kind, mode);
          return null;
        }
        return loadCustomName().then((name) => {
          syncImageControls(kind, mode);
          setImageName(name);
          syncUploadLabel(true);
        });
      })
      .catch(() => syncImageControls("rain", "cover"));
  }

  function writeImageMeta(patch) {
    if (!ext || !ext.storage || !ext.storage.local) return Promise.resolve();
    return Promise.resolve(ext.storage.local.get(["bgRev", "bgKind", "bgMode", "bgTile"])).then(
      (items) => {
        if (!items || items.bgKind !== "upload") {
          return null;
        }
        const rev = Number(items.bgRev) || 0;
        const next = { ...(patch || {}) };
        delete next.bgRev;
        return ext.storage.local.set({
          bgKind: "upload",
          bgMode: items.bgMode === "repeat" ? "repeat" : "cover",
          bgTile: Number(items.bgTile) || 0,
          ...next,
          bgRev: rev,
        });
      }
    );
  }

  function readImageKind() {
    if (!ext || !ext.storage || !ext.storage.local) {
      return Promise.resolve({ kind: "rain", mode: "cover" });
    }
    return Promise.resolve(ext.storage.local.get(["bgKind", "bgMode", "bgTile"])).then((items) => {
      const mode = items && items.bgMode === "repeat" ? "repeat" : "cover";
      const kind = items && items.bgKind === "upload" ? "upload" : "rain";
      return { kind, mode, tile: items && items.bgTile };
    });
  }

  function removeImage() {
    showError("");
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
            wgPaintHasCustom: false,
          });
        });
      })
      .then(() => readImageKind())
      .then((state) => {
        syncImageControls(state.kind, state.mode);
        if (state.kind !== "rain") {
          showError(message("popupErrorRemove"));
        }
      })
      .catch(() => {
        readImageKind()
          .then((state) => {
            syncImageControls(state.kind, state.mode);
            showError(message("popupErrorRemove"));
          })
          .catch(() => {
            syncImageControls("rain", "cover");
            showError(message("popupErrorRemove"));
          });
      });
  }

  function bytesToBase64(bytes) {
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
      const copy = new Array(slice.length);
      for (let j = 0; j < slice.length; j += 1) {
        copy[j] = slice[j];
      }
      bin += String.fromCharCode.apply(null, copy);
    }
    return btoa(bin);
  }

  function isUnsafeSvg(text) {
    return /<script/i.test(text) || /\son[a-z0-9:-]+\s*=/i.test(text) || /javascript:/i.test(text);
  }

  function storeImage(bytes, mime, name) {
    const idb = globalThis.wgBgIdb;
    const viaIdb =
      idb && typeof idb.putCustom === "function"
        ? Promise.resolve(
            idb.putCustom({
              blob: new Blob([bytes], { type: mime }),
              type: mime,
              size: bytes.length,
              name,
              updatedAt: Date.now(),
            })
          )
        : Promise.resolve(
            ext.runtime.sendMessage({
              type: "putCustomBackground",
              mime,
              name,
              base64: bytesToBase64(bytes),
            })
          ).then((res) => {
            if (!res || !res.ok) {
              throw new Error("put");
            }
          });

    return viaIdb
      .then(() => ext.storage.local.get(["bgRev", "bgMode", "bgTile"]))
      .then((items) => {
        const rev = Number(items && items.bgRev) || 0;
        return ext.storage.local.set({
          bgKind: "upload",
          bgMode: items && items.bgMode === "repeat" ? "repeat" : "cover",
          bgTile: Number(items && items.bgTile) || 0,
          bgRev: rev + 1,
          wgPaintHasCustom: true,
        });
      })
      .then(() => Promise.resolve(ext.storage.sync.get(STORAGE_KEYS)))
      .then((syncItems) => writePaintMirror(ext.storage.local, mapFromStorage(syncItems || {}), true))
      .then(() => {
        syncImageControls("upload", "cover");
        setImageName(name);
        syncUploadLabel(true);
        showError("");
      });
  }

  function onFile() {
    const validate = globalThis.wgBgValidate;
    const sanitize = globalThis.wgSvgSanitize;
    const picked = els.file && els.file.files && els.file.files[0];
    showError("");
    if (busy || !picked || !validate || !ext || !ext.storage) return;
    if (picked.size > validate.MAX_BYTES) {
      showError(message("popupErrorSize"));
      return;
    }
    const named = picked.name || "";
    setBusy(true);
    Promise.resolve(picked.arrayBuffer())
      .then((buf) => {
        const bytes = new Uint8Array(buf);
        const verdict = validate.validateBytes(bytes);
        if (!verdict.ok) {
          showError(verdict.code === "size" ? message("popupErrorSize") : message("popupErrorType"));
          return null;
        }
        let next = bytes;
        if (verdict.mime === "image/svg+xml") {
          const text = new TextDecoder().decode(bytes);
          if (isUnsafeSvg(text)) {
            showError(message("popupErrorSanitize"));
            return null;
          }
          const clean = sanitize(text);
          if (!clean) {
            showError(message("popupErrorSanitize"));
            return null;
          }
          next = new TextEncoder().encode(clean);
        }
        return storeImage(next, verdict.mime, named);
      })
      .catch(() => showError(message("popupErrorRead")))
      .finally(() => {
        setBusy(false);
        if (els.file) els.file.value = "";
      });
  }

  function openFilePicker() {
    showError("");
    if (els.file) els.file.click();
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
    const vars = readUi();
    updateLabels(vars);
    postOptimistic(vars);
    schedulePersist();
  }

  function onControlChange() {
    uiSeq += 1;
    const vars = readUi();
    updateLabels(vars);
    postOptimistic(vars);
    persistNow();
  }

  for (const el of [els.enabled, els.blur, els.darkness]) {
    el.addEventListener("input", onControlInput);
    el.addEventListener("change", onControlChange);
  }
  els.reset.addEventListener("click", resetToDefaults);
  if (els.removeImage) els.removeImage.addEventListener("click", removeImage);
  if (els.upload) els.upload.addEventListener("click", openFilePicker);
  if (els.file) els.file.addEventListener("change", onFile);
  if (els.close) els.close.addEventListener("click", requestClose);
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
      postOptimistic,
      getPendingTimer: () => pendingWriteTimer,
      WRITE_THROTTLE_MS,
    });
  }

  if (inModal && typeof ResizeObserver === "function" && els.shell) {
    const ro = new ResizeObserver(() => scheduleFrameHeight());
    ro.observe(els.shell);
  }

  loadFromStorage();
  loadImageState();
  scheduleFrameHeight();
})();
