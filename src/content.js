/**
 * Reads storage.sync and updates theme state after document_start bootstrap.
 */
(function () {
  const ext = wgExt;
  const ROOT = document.documentElement;

  const DEFAULTS = {
    wgEnabled: true,
    wgDensity: 1,
    wgBlur: 16,
    wgDarkness: 0.72,
  };

  function clearThemeInlineStyles() {
    for (const name of [
      "--wg-texture",
      "--wg-enabled",
      "--wg-density",
      "--wg-blur",
      "--wg-darkness",
      "--wg-panel-alpha",
    ]) {
      ROOT.style.removeProperty(name);
    }
  }

  function applyVars(vars) {
    const enabled = vars.wgEnabled !== false;

    if (!enabled) {
      ROOT.setAttribute("data-wg-enabled", "false");
      clearThemeInlineStyles();
      return;
    }

    if (ext && ext.runtime && ext.runtime.getURL) {
      ROOT.style.setProperty(
        "--wg-texture",
        `url("${ext.runtime.getURL("assets/wet-glass-texture.svg")}")`
      );
    }

    ROOT.setAttribute("data-wg-enabled", "true");
    ROOT.style.setProperty("--wg-enabled", "1");
    ROOT.style.setProperty("--wg-density", String(vars.wgDensity ?? DEFAULTS.wgDensity));
    ROOT.style.setProperty("--wg-blur", `${vars.wgBlur ?? DEFAULTS.wgBlur}px`);
    ROOT.style.setProperty(
      "--wg-darkness",
      String(vars.wgDarkness ?? DEFAULTS.wgDarkness)
    );
    ROOT.style.setProperty("--wg-panel-alpha", "0.65");
  }

  function mapStorage(items) {
    return {
      wgEnabled: items.wgEnabled !== undefined ? items.wgEnabled : DEFAULTS.wgEnabled,
      wgDensity: items.wgDensity !== undefined ? items.wgDensity : DEFAULTS.wgDensity,
      wgBlur: items.wgBlur !== undefined ? items.wgBlur : DEFAULTS.wgBlur,
      wgDarkness:
        items.wgDarkness !== undefined ? items.wgDarkness : DEFAULTS.wgDarkness,
    };
  }

  const STORAGE_KEYS = ["wgEnabled", "wgDensity", "wgBlur", "wgDarkness"];

  if (ext && ext.storage && ext.storage.sync) {
    Promise.resolve(ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => applyVars(mapStorage(items)))
      .catch(() => applyVars(DEFAULTS));
  } else {
    applyVars(DEFAULTS);
  }
})();