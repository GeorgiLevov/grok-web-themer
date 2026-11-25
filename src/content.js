/**
 * Reads storage.sync, applies theme vars, and listens for live changes.
 */
(function () {
  const ext = wgExt;
  const ROOT = document.documentElement;
  const { STORAGE_KEYS, mapFromStorage, cacheEnabledOnPage } = wgSettings;

  const INLINE_VARS = [
    "--wg-texture",
    "--wg-enabled",
    "--wg-density",
    "--wg-blur",
    "--wg-darkness",
    "--wg-panel-alpha",
  ];

  function clearThemeInlineStyles() {
    for (const name of INLINE_VARS) {
      ROOT.style.removeProperty(name);
    }
  }

  function applyVars(vars) {
    const enabled = vars.wgEnabled !== false;
    cacheEnabledOnPage(enabled);

    if (!enabled) {
      ROOT.setAttribute("data-wg-enabled", "false");
      clearThemeInlineStyles();
      if (globalThis.wgSurfaceGuard) {
        wgSurfaceGuard.stop();
      }
      return;
    }

    if (ext && ext.runtime && ext.runtime.getURL) {
      ROOT.style.setProperty(
        "--wg-texture",
        `url("${ext.runtime.getURL("assets/rainy-glass.webp")}")`
      );
    }

    ROOT.setAttribute("data-wg-enabled", "true");
    ROOT.style.setProperty("--wg-enabled", "1");
    ROOT.style.setProperty("--wg-density", String(vars.wgDensity));
    ROOT.style.setProperty("--wg-blur", `${vars.wgBlur}px`);
    ROOT.style.setProperty("--wg-darkness", String(vars.wgDarkness));
    ROOT.style.setProperty("--wg-panel-alpha", "0.65");

    if (globalThis.wgSurfaceGuard) {
      wgSurfaceGuard.start();
    }
  }

  function loadAndApply() {
    if (!ext || !ext.storage || !ext.storage.sync) {
      applyVars(mapFromStorage({}));
      return;
    }
    Promise.resolve(ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => applyVars(mapFromStorage(items)))
      .catch(() => applyVars(mapFromStorage({})));
  }

  loadAndApply();

  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync") {
        return;
      }
      const touched = STORAGE_KEYS.some((key) => Object.hasOwn(changes, key));
      if (!touched) {
        return;
      }
      loadAndApply();
    });
  }
})();