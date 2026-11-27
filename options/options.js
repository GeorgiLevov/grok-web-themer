/**
 * Options page: pick, check, and store one background image.
 */
(function () {
  const ext = globalThis.wgExt;
  const validate = globalThis.wgBgValidate;
  const sanitize = globalThis.wgSvgSanitize;
  const idb = globalThis.wgBgIdb;

  const fileInput = document.getElementById("wg-file");
  const coverInput = document.getElementById("wg-cover");
  const repeatInput = document.getElementById("wg-repeat");
  const tileInput = document.getElementById("wg-tile");
  const preview = document.getElementById("wg-preview");
  const errorEl = document.getElementById("wg-error");
  const saveButton = document.getElementById("wg-save");
  const resetButton = document.getElementById("wg-reset-rain");

  let pending = null;
  let previewUrl = null;

  function message(key) {
    if (!ext || !ext.i18n || typeof ext.i18n.getMessage !== "function") {
      return "";
    }
    return ext.i18n.getMessage(key);
  }

  function showError(text) {
    errorEl.textContent = text || "";
  }

  function clampTile(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) {
      return 32;
    }
    return Math.min(1024, Math.max(32, n));
  }

  function syncTileEnabled() {
    tileInput.disabled = !repeatInput.checked;
  }

  function revokePreview() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
  }

  function measure(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => reject(new Error("read"));
      img.src = url;
    });
  }

  function onFile() {
    const file = fileInput.files && fileInput.files[0];
    pending = null;
    showError("");
    if (!file) {
      return;
    }
    if (file.size > validate.MAX_BYTES) {
      showError(message("optionsErrorSize"));
      return;
    }
    file.arrayBuffer().then((buf) => {
      const bytes = new Uint8Array(buf);
      const verdict = validate.validateBytes(bytes);
      if (!verdict.ok) {
        showError(verdict.code === "size" ? message("optionsErrorSize") : message("optionsErrorType"));
        return null;
      }
      let next = bytes;
      if (verdict.mime === "image/svg+xml") {
        const clean = sanitize(new TextDecoder().decode(bytes));
        if (!clean) {
          showError(message("optionsErrorRead"));
          return null;
        }
        next = new TextEncoder().encode(clean);
      }
      revokePreview();
      const blob = new Blob([next], { type: verdict.mime });
      previewUrl = URL.createObjectURL(blob);
      preview.src = previewUrl;
      return measure(previewUrl).then((dims) => {
        const tile = clampTile(Math.max(dims.w, dims.h) || 32);
        tileInput.value = String(tile);
        pending = { bytes: next, mime: verdict.mime, name: file.name || "", tile };
      });
    }).catch(() => {
      pending = null;
      showError(message("optionsErrorRead"));
    });
  }

  function currentMode() {
    return repeatInput.checked ? "repeat" : "cover";
  }

  function save() {
    if (!pending || !idb) {
      return;
    }
    const record = {
      blob: new Blob([pending.bytes], { type: pending.mime }),
      type: pending.mime,
      size: pending.bytes.length,
      name: pending.name,
      updatedAt: Date.now(),
    };
    const tile = clampTile(tileInput.value || pending.tile);
    Promise.resolve(idb.putCustom(record))
      .then(() => ext.storage.local.get(["bgRev"]))
      .then((items) => {
        const rev = Number(items && items.bgRev) || 0;
        return ext.storage.local.set({
          bgKind: "upload",
          bgMode: currentMode(),
          bgTile: tile,
          bgRev: rev + 1,
        });
      })
      .then(() => showError(""))
      .catch(() => showError(message("optionsErrorRead")));
  }

  function resetRain() {
    const cleared = idb ? idb.deleteCustom() : null;
    Promise.resolve(cleared)
      .then(() => ext.storage.local.get(["bgRev"]))
      .then((items) => {
        const rev = Number(items && items.bgRev) || 0;
        return ext.storage.local.set({
          bgKind: "rain",
          bgMode: "cover",
          bgTile: 0,
          bgRev: rev + 1,
        });
      })
      .then(() => {
        pending = null;
        revokePreview();
        preview.removeAttribute("src");
        fileInput.value = "";
        coverInput.checked = true;
        syncTileEnabled();
        showError("");
      })
      .catch(() => showError(message("optionsErrorRead")));
  }

  coverInput.addEventListener("change", syncTileEnabled);
  repeatInput.addEventListener("change", syncTileEnabled);
  fileInput.addEventListener("change", onFile);
  saveButton.addEventListener("click", save);
  resetButton.addEventListener("click", resetRain);
  syncTileEnabled();
})();
