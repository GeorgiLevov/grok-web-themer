/**
 * Reads storage.sync, applies theme vars, listens for live changes,
 * and self-heals root html/body state if grok hydration clears it.
 */
(function () {
  const ext = wgExt;
  const ROOT = document.documentElement;
  const { STORAGE_KEYS, mapFromStorage, cacheEnabledOnPage, runSchemaMigration } = wgSettings;

  const INLINE_VARS = [
    "--wg-texture",
    "--wg-enabled",
    "--wg-blur",
    "--wg-darkness",
    "--wg-panel-alpha",
    "--wg-blur-num",
    "--wg-rain-overlay",
    "--wg-alpha-scale",
  ];

  function rainOverlayAlpha(darkness) {
    const d = Number(darkness);
    if (!Number.isFinite(d)) {
      return 0.25;
    }
    return Math.min(0.95, Math.max(0, 0.25 + 0.25 * d));
  }

  function applyForcedDarkShell(enable) {
    if (!ROOT.classList) {
      return;
    }
    if (enable) {
      ROOT.setAttribute("data-wg-forced-dark", "true");
      ROOT.classList.add("dark");
      ROOT.classList.remove("light");
      ROOT.style.setProperty("color-scheme", "dark");
    } else if (ROOT.getAttribute("data-wg-forced-dark") === "true") {
      ROOT.classList.remove("dark");
      if (typeof ROOT.removeAttribute === "function") {
        ROOT.removeAttribute("data-wg-forced-dark");
      }
      ROOT.style.removeProperty("color-scheme");
    }
  }

  let lastEnabledVars = null;
  let rootHealObserver = null;
  let rootHealing = false;

  function clearThemeInlineStyles() {
    for (const name of INLINE_VARS) {
      ROOT.style.removeProperty(name);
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
      ROOT.getAttribute("data-wg-forced-dark") !== "true" ||
      !ROOT.classList.contains("dark") ||
      ROOT.classList.contains("light")
    ) {
      return false;
    }
    if (
      String(ROOT.style.getPropertyValue("--wg-rain-overlay")) !==
      String(rainOverlayAlpha(vars.wgDarkness))
    ) {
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
    ROOT.style.setProperty("--wg-panel-alpha", "0.65");
    ROOT.style.setProperty("background-color", "#12141a");
    applyForcedDarkShell(true);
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
      applyForcedDarkShell(false);
      if (typeof ROOT.removeAttribute === "function") {
        ROOT.removeAttribute("data-wg-forced-dark");
      }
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
  let suppressStorageListener = false;

  function loadAndApply() {
    const gen = ++loadGeneration;
    if (!ext || !ext.storage || !ext.storage.sync) {
      applyVars(mapFromStorage({}), gen);
      return Promise.resolve();
    }
    return Promise.resolve(runSchemaMigration(ext.storage.sync))
      .then(() => ext.storage.sync.get(STORAGE_KEYS))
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

  function gateSyncDetail(ev) {
    if (ev && ev.detail && typeof ev.detail === "object") {
      return ev.detail;
    }
    if (ev && ev.data && ev.data.type === "wg-gate-sync" && ev.data.detail) {
      return ev.data.detail;
    }
    return null;
  }

  function gateSyncAck() {
    try {
      window.dispatchEvent(new CustomEvent("wg-gate-sync-ack"));
    } catch {
      /* ignore */
    }
    try {
      window.postMessage({ type: "wg-gate-sync-ack" }, "*");
    } catch {
      /* ignore */
    }
  }

  const GATE_ATTR = "data-wg-gate-payload";

  function parseGatePayload(raw) {
    if (!raw || typeof raw !== "string") {
      return null;
    }
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  function applyGatePayload(detail) {
    if (!detail || !ext || !ext.storage || !ext.storage.sync) {
      return Promise.resolve();
    }
    const gen = ++loadGeneration;
    suppressStorageListener = true;
    return Promise.resolve(ext.storage.sync.set(detail))
      .then(() => ext.storage.sync.get(STORAGE_KEYS))
      .then((items) => {
        const merged = { ...items, ...detail };
        applyVars(mapFromStorage(merged), gen);
      })
      .then(() => {
        try {
          ROOT.removeAttribute(GATE_ATTR);
        } catch {
          /* ignore */
        }
        gateSyncAck();
      })
      .finally(() => {
        suppressStorageListener = false;
      });
  }

  function onGateSyncEvent(ev) {
    const detail = gateSyncDetail(ev);
    if (!detail) {
      return;
    }
    applyGatePayload(detail);
  }

  function onGateAttribute() {
    const detail = parseGatePayload(ROOT.getAttribute(GATE_ATTR));
    if (!detail) {
      return;
    }
    applyGatePayload(detail);
  }

  loadAndApply();

  try {
    window.addEventListener("wg-gate-sync", onGateSyncEvent);
    window.addEventListener("message", (event) => {
      if (event.source !== window) {
        return;
      }
      onGateSyncEvent(event);
    });
    const gateObserver = new MutationObserver(() => {
      onGateAttribute();
    });
    gateObserver.observe(ROOT, { attributes: true, attributeFilter: [GATE_ATTR] });
  } catch {
    /* test / odd embed contexts */
  }

  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync" || suppressStorageListener) {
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
      defer(() => {
        if (!suppressStorageListener) {
          loadAndApply();
        }
      });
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