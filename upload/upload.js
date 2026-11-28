/**
 * One file picker. A good image is stored, the revision bumps, and this tab closes.
 * A bad file shows the error and stays open.
 */
(function () {
  const ext = wgExt;
  const file = document.getElementById("wg-file");
  const error = document.getElementById("wg-error");

  function message(key) {
    if (!ext || !ext.i18n || typeof ext.i18n.getMessage !== "function") return "";
    return ext.i18n.getMessage(key);
  }

  function showError(text) {
    if (error) error.textContent = text || "";
  }

  function isUnsafeSvg(text) {
    return /<script/i.test(text) || /\son[a-z0-9:-]+\s*=/i.test(text) || /javascript:/i.test(text);
  }

  function closeSelf() {
    const tabs = ext && ext.tabs;
    const finish = (tab) => {
      if (tab && tab.id != null && tabs && typeof tabs.remove === "function") {
        tabs.remove(tab.id);
        return;
      }
      if (typeof close === "function") close();
    };
    if (tabs && typeof tabs.getCurrent === "function") {
      const result = tabs.getCurrent((tab) => finish(tab));
      if (result && typeof result.then === "function") result.then((tab) => finish(tab));
      return;
    }
    finish(null);
  }

  function storeImage(bytes, mime, name) {
    const idb = globalThis.wgBgIdb;
    return Promise.resolve(idb.putCustom({
      blob: new Blob([bytes], { type: mime }),
      type: mime,
      size: bytes.length,
      name,
      updatedAt: Date.now(),
    })).then(() => ext.storage.local.get(["bgRev", "bgMode", "bgTile"])).then((items) => {
      const rev = Number(items && items.bgRev) || 0;
      return ext.storage.local.set({
        bgKind: "upload",
        bgMode: items && items.bgMode === "repeat" ? "repeat" : "cover",
        bgTile: Number(items && items.bgTile) || 0,
        bgRev: rev + 1,
      });
    }).then(() => closeSelf());
  }

  function onFile() {
    const validate = globalThis.wgBgValidate;
    const sanitize = globalThis.wgSvgSanitize;
    const idb = globalThis.wgBgIdb;
    const picked = file && file.files && file.files[0];
    showError("");
    if (!picked || !validate || !idb || !ext || !ext.storage) return;
    if (picked.size > validate.MAX_BYTES) {
      showError(message("popupErrorSize"));
      return;
    }
    const named = picked.name || "";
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
            showError(message("popupErrorRead"));
            return null;
          }
          const clean = sanitize(text);
          if (!clean) {
            showError(message("popupErrorRead"));
            return null;
          }
          next = new TextEncoder().encode(clean);
        }
        return storeImage(next, verdict.mime, named);
      })
      .catch(() => showError(message("popupErrorRead")));
  }

  if (file) file.addEventListener("change", onFile);
})();
