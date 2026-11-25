/**
 * Reads storage.sync, applies theme vars, listens for live changes,
 * and self-heals root html/body state if grok hydration clears it.
 */
(function () {
  const ext = wgExt;
  const ROOT = document.documentElement;
  const {
    STORAGE_KEYS,
    mapFromStorage,
    cacheEnabledOnPage,
    alphaScale,
    glassFill,
    rainOverlayAlpha,
    shellBackgroundRgb,
  } = wgSettings;

  const INLINE_VARS = [
    "--wg-texture",
    "--wg-enabled",
    "--wg-blur",
    "--wg-darkness",
    "--wg-panel-alpha",
    "--wg-blur-num",
    "--wg-rain-overlay",
    "--wg-alpha-scale",
    "--wg-glass-fill",
    "filter",
  ];

  let lastEnabledVars = null;
  let rootHealObserver = null;
  let rootHealing = false;

  function clearThemeInlineStyles() {
    for (const name of INLINE_VARS) {
      ROOT.style.removeProperty(name);
    }
    ROOT.style.removeProperty("background-color");
    ROOT.style.removeProperty("filter");
    if (document.body && document.body.style) {
      document.body.style.removeProperty("background-color");
      document.body.style.removeProperty("background");
    }
  }

  function rootStateIntact(vars) {
    if (ROOT.getAttribute("data-wg-enabled") !== "true") {
      return false;
    }
    if (!ROOT.style.getPropertyValue("--wg-enabled")) {
      return false;
    }
    if (!ROOT.style.getPropertyValue("--wg-texture")) {
      return false;
    }
    if (String(ROOT.style.getPropertyValue("--wg-darkness")) !== String(vars.wgDarkness)) {
      return false;
    }
    if (
      String(ROOT.style.getPropertyValue("--wg-rain-overlay")) !==
      String(rainOverlayAlpha(vars.wgDarkness))
    ) {
      return false;
    }
    if (String(ROOT.style.getPropertyValue("--wg-glass-fill")) !== String(glassFill(vars.wgBlur))) {
      return false;
    }
    if (String(ROOT.style.getPropertyValue("--wg-alpha-scale")) !== String(alphaScale(vars.wgDarkness))) {
      return false;
    }
    return true;
  }

  function paintRootState(vars) {
    if (ext && ext.runtime && ext.runtime.getURL) {
      ROOT.style.setProperty(
        "--wg-texture",
        `url("${ext.runtime.getURL("assets/rainy-glass.webp")}")`
      );
    }
    ROOT.setAttribute("data-wg-enabled", "true");
    ROOT.style.setProperty("--wg-enabled", "1");
    ROOT.style.setProperty("--wg-blur", `${vars.wgBlur}px`);
    ROOT.style.setProperty("--wg-blur-num", String(vars.wgBlur));
    ROOT.style.setProperty("--wg-darkness", String(vars.wgDarkness));
    ROOT.style.setProperty("--wg-rain-overlay", String(rainOverlayAlpha(vars.wgDarkness)));
    ROOT.style.setProperty("--wg-alpha-scale", String(alphaScale(vars.wgDarkness)));
    ROOT.style.setProperty("--wg-glass-fill", String(glassFill(vars.wgBlur)));
    ROOT.style.setProperty("--wg-panel-alpha", "0.65");
    const shell = shellBackgroundRgb(vars.wgBlur);
    const shade = Math.round(Number(vars.wgDarkness) * 56);
    ROOT.style.setProperty(
      "background-color",
      `rgb(${Math.max(0, shell.r - shade)}, ${Math.max(0, shell.g - shade)}, ${Math.max(0, shell.b - shade)})`
    );
    const bright = 1 - 0.16 * Number(vars.wgDarkness);
    const contrast = 1 + (Number(vars.wgBlur) - 8) * 0.014;
    ROOT.style.setProperty("filter", `brightness(${bright}) contrast(${contrast})`);
    if (document.body && document.body.style) {
      document.body.style.setProperty("background-color", "transparent", "important");
      document.body.style.setProperty("background", "transparent", "important");
    }
  }

  function ensureRootState() {
    if (rootHealing || !lastEnabledVars) {
      return false;
    }
    if (rootStateIntact(lastEnabledVars)) {
      return false;
    }
    rootHealing = true;
    paintRootState(lastEnabledVars);
    if (globalThis.wgSurfaceGuard) {
      wgSurfaceGuard.tagStableShell();
      wgSurfaceGuard.scheduleHydrationFullScan();
    }
    rootHealing = false;
    return true;
  }

  function startRootHealObserver() {
    if (rootHealObserver || typeof MutationObserver !== "function") {
      return;
    }
    const target = document.body || ROOT;
    rootHealObserver = new MutationObserver(() => {
      if (!rootHealing) {
        ensureRootState();
      }
    });
    rootHealObserver.observe(ROOT, {
      attributes: true,
      attributeFilter: ["class", "style", "data-wg-enabled"],
    });
    if (document.body) {
      rootHealObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ["class", "style"],
      });
    }
  }

  function stopRootHealObserver() {
    if (rootHealObserver) {
      rootHealObserver.disconnect();
      rootHealObserver = null;
    }
    lastEnabledVars = null;
  }

  function applyVars(vars, gen) {
    if (gen !== undefined && gen !== loadGeneration) {
      return;
    }
    const enabled = vars.wgEnabled !== false;
    cacheEnabledOnPage(enabled);

    if (!enabled) {
      rootHealing = true;
      stopRootHealObserver();
      lastEnabledVars = null;
      ROOT.setAttribute("data-wg-enabled", "false");
      clearThemeInlineStyles();
      if (globalThis.wgSurfaceGuard) {
        wgSurfaceGuard.stop();
      }
      rootHealing = false;
      return;
    }

    lastEnabledVars = { ...vars };
    paintRootState(vars);
    startRootHealObserver();

    if (globalThis.wgSurfaceGuard) {
      wgSurfaceGuard.start();
    }
  }

  let loadGeneration = 0;

  function loadAndApply() {
    const gen = ++loadGeneration;
    if (!ext || !ext.storage || !ext.storage.sync) {
      applyVars(mapFromStorage({}), gen);
      return Promise.resolve();
    }
    return Promise.resolve(ext.storage.sync.get(STORAGE_KEYS))
      .then(
        (items) => {
          applyVars(mapFromStorage(items), gen);
        },
        () => {
          if (gen === loadGeneration) {
            applyVars(mapFromStorage({}), gen);
          }
        }
      );
  }

  function collectThemeDiagnostics() {
    const untaggedOpaque = globalThis.wgSurfaceGuard?.findLargeUntaggedOpaque?.() ?? [];
    return {
      dataWgEnabled: ROOT.getAttribute("data-wg-enabled"),
      htmlClass: String(ROOT.className || "").slice(0, 120),
      htmlStyleAttr: ROOT.getAttribute("style")?.slice(0, 200) ?? null,
      inlineVars: Object.fromEntries(
        INLINE_VARS.map((name) => [name, ROOT.style.getPropertyValue(name)])
      ),
      bodyClass: document.body ? String(document.body.className || "").slice(0, 120) : null,
      opaqueFullScanCount: globalThis.wgSurfaceGuard?.getOpaqueFullScanCount?.() ?? null,
      glassTagCount: document.querySelectorAll?.("[data-wg-glass]").length ?? null,
      largeOpaqueUntagged: untaggedOpaque.slice(0, 12),
      hydrationRescansPending:
        globalThis.wgSurfaceGuard?.getHydrationRescansPending?.() ?? null,
    };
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
      const defer =
        typeof queueMicrotask === "function"
          ? queueMicrotask
          : (fn) => {
              Promise.resolve().then(fn);
            };
      defer(() => loadAndApply());
    });
  }

  globalThis.wgThemeDiagnostics = collectThemeDiagnostics;
  const hooks = globalThis.wgContentTestHooks;
  if (hooks && typeof hooks === "object") {
    Object.assign(hooks, {
      ensureRootState,
      rootStateIntact,
      paintRootState,
      loadAndApply,
      applyVars,
    });
  }
})();