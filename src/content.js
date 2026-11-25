/**
 * Reads storage.sync, applies theme vars, listens for live changes,
 * and keeps grok.com shell layers translucent after hydration (MutationObserver).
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

  const SURFACE_THROTTLE_MS = 220;
  const VIEWPORT_AREA_RATIO = 0.5;
  const PANEL_AREA_RATIO = 0.14;

  const STABLE_SHELL_SELECTORS = [
    '[class*="pane-card"]',
    '[class*="bg-surface-base"]',
    '[role="main"]',
    '[class*="sidebar-wrapper"]',
  ];

  const SKIP_TAGS = new Set([
    "SVG",
    "IMG",
    "VIDEO",
    "CANVAS",
    "IFRAME",
    "PICTURE",
    "INPUT",
    "TEXTAREA",
    "SELECT",
    "BUTTON",
  ]);

  let surfaceObserver = null;
  let surfaceTimer = null;
  let themeEnabled = true;

  function domReady() {
    return (
      typeof document !== "undefined" &&
      typeof document.querySelectorAll === "function" &&
      typeof window !== "undefined" &&
      typeof window.innerWidth === "number" &&
      typeof MutationObserver === "function"
    );
  }

  function clearThemeInlineStyles() {
    for (const name of INLINE_VARS) {
      ROOT.style.removeProperty(name);
    }
  }

  function isOpaqueBackground(color) {
    if (!color || color === "transparent" || color === "rgba(0, 0, 0, 0)") {
      return false;
    }
    if (/^(lab|oklab|oklch|lch)\(/i.test(color)) {
      return true;
    }
    const match = color.match(/rgba?\(([^)]+)\)/);
    if (!match) {
      return true;
    }
    const parts = match[1].split(",").map((part) => part.trim());
    if (parts.length === 4) {
      const alpha = parseFloat(parts[3]);
      return !Number.isNaN(alpha) && alpha > 0.12;
    }
    return true;
  }

  function shouldSkipElement(el) {
    if (!el || el === ROOT || el === document.body) {
      return true;
    }
    if (SKIP_TAGS.has(el.tagName)) {
      return true;
    }
    if (el.hasAttribute("data-wg-glass-skip")) {
      return true;
    }
    if (el.closest("[data-wg-glass-skip]")) {
      return true;
    }
    return false;
  }

  function classifyGlass(el, area, viewportArea) {
    if (el.matches('[class*="pane-card"]')) {
      return "panel";
    }
    if (el.getAttribute("role") === "main") {
      return "viewport";
    }
    if (area >= viewportArea * VIEWPORT_AREA_RATIO) {
      return "viewport";
    }
    if (area >= viewportArea * PANEL_AREA_RATIO) {
      return "panel";
    }
    if (el.matches('[class*="sidebar"]')) {
      return "shell";
    }
    return "shell";
  }

  function tagStableShell() {
    for (const selector of STABLE_SHELL_SELECTORS) {
      for (const el of document.querySelectorAll(selector)) {
        if (shouldSkipElement(el)) {
          continue;
        }
        const kind = el.matches('[class*="pane-card"]') ? "panel" : "viewport";
        el.setAttribute("data-wg-glass", kind);
      }
    }
  }

  function tagOpaqueLayers() {
    const viewportArea = window.innerWidth * window.innerHeight;
    if (viewportArea <= 0) {
      return;
    }
    for (const el of document.querySelectorAll("body *")) {
      if (shouldSkipElement(el)) {
        continue;
      }
      if (el.hasAttribute("data-wg-glass")) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (area < viewportArea * 0.08) {
        continue;
      }
      const bg = getComputedStyle(el).backgroundColor;
      if (!isOpaqueBackground(bg)) {
        continue;
      }
      const kind = classifyGlass(el, area, viewportArea);
      el.setAttribute("data-wg-glass", kind);
    }
  }

  function applySurfaceGuard() {
    if (!domReady() || !themeEnabled || ROOT.getAttribute("data-wg-enabled") !== "true") {
      return;
    }
    tagStableShell();
    tagOpaqueLayers();
  }

  function clearSurfaceGuard() {
    if (!domReady()) {
      return;
    }
    for (const el of document.querySelectorAll("[data-wg-glass]")) {
      el.removeAttribute("data-wg-glass");
    }
  }

  function scheduleSurfaceGuard() {
    if (!themeEnabled) {
      return;
    }
    if (surfaceTimer !== null) {
      return;
    }
    surfaceTimer = globalThis.setTimeout(() => {
      surfaceTimer = null;
      applySurfaceGuard();
    }, SURFACE_THROTTLE_MS);
  }

  function startSurfaceObserver() {
    if (!domReady()) {
      return;
    }
    if (surfaceObserver) {
      return;
    }
    applySurfaceGuard();
    surfaceObserver = new MutationObserver(() => {
      scheduleSurfaceGuard();
    });
    surfaceObserver.observe(ROOT, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });
  }

  function stopSurfaceObserver() {
    if (surfaceObserver) {
      surfaceObserver.disconnect();
      surfaceObserver = null;
    }
    if (surfaceTimer !== null) {
      globalThis.clearTimeout(surfaceTimer);
      surfaceTimer = null;
    }
    clearSurfaceGuard();
  }

  function applyVars(vars) {
    const enabled = vars.wgEnabled !== false;
    themeEnabled = enabled;
    cacheEnabledOnPage(enabled);

    if (!enabled) {
      ROOT.setAttribute("data-wg-enabled", "false");
      clearThemeInlineStyles();
      stopSurfaceObserver();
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
    if (domReady()) {
      startSurfaceObserver();
      scheduleSurfaceGuard();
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

  const hooks = globalThis.wgContentTestHooks;
  if (hooks && typeof hooks === "object") {
    Object.assign(hooks, {
      applySurfaceGuard,
      stopSurfaceObserver,
      isOpaqueBackground,
    });
  }
})();