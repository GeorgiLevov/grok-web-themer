/**
 * Reads storage.sync, applies theme vars, listens for live changes,
 * and self-heals root html/body state if grok hydration clears it.
 *
 * Background reveal: decide rain vs custom → hold shell → decode → luxuriously reveal.
 * Practices: prefer-simple-readable-code-over-clever-tricks;
 * design-reduced-motion-alternatives-and-explicit-opt-in-controls;
 * opt-in-to-motion-with-prefers-reduced-motion.
 */
(function () {
  const ext = wgExt;
  const ROOT = document.documentElement;
  const {
    STORAGE_KEYS,
    mapFromStorage,
    cacheEnabledOnPage,
    cacheVarsOnPage,
    cacheHasCustom,
    readVarsCache,
    applyPaintMirrorToPage,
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
    "--wg-bg-image",
    "--wg-bg-size",
    "--wg-bg-repeat",
    "--wg-bg-position",
    "filter",
  ];

  let bgObjectUrl = null;
  let lastEnabledVars = null;
  let rootHealObserver = null;
  let rootHealing = false;
  let loadGeneration = 0;
  let bgRevealGeneration = 0;
  let paintedRev = null;
  let paintedImage = null;
  let layerMeta = { bgMode: "cover", bgTile: 32 };
  let shownKind = null;

  function revokeBgObjectUrl() {
    if (!bgObjectUrl) {
      return;
    }
    URL.revokeObjectURL(bgObjectUrl);
    bgObjectUrl = null;
  }

  function safeRemoveAttribute(name) {
    if (typeof ROOT.removeAttribute === "function") {
      ROOT.removeAttribute(name);
    }
  }

  function findBgLayer() {
    return document.querySelector("div[data-wg-bg-layer]");
  }

  function clearBgLayer() {
    const nodes = document.querySelectorAll("div[data-wg-bg-layer]");
    for (let i = 0; i < nodes.length; i += 1) {
      nodes[i].remove();
    }
  }

  function clearCustomLayer() {
    revokeBgObjectUrl();
    paintedRev = null;
    paintedImage = null;
    shownKind = null;
    safeRemoveAttribute("data-wg-bg");
    safeRemoveAttribute("data-wg-bg-host");
    clearBgLayer();
    ROOT.style.removeProperty("--wg-bg-image");
    ROOT.style.removeProperty("--wg-bg-size");
    ROOT.style.removeProperty("--wg-bg-repeat");
    ROOT.style.removeProperty("--wg-bg-position");
    safeRemoveAttribute("data-wg-bg-shown");
    safeRemoveAttribute("data-wg-hold");
  }

  function prefersReducedMotion() {
    const query = ["(prefers-reduced-motion:", "reduce)"].join(" ");
    return typeof matchMedia === "function" && matchMedia(query).matches;
  }

  function whenDecoded(url, apply) {
    if (typeof Image !== "function") {
      apply();
      return;
    }
    const img = new Image();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const decoded = typeof img.decode === "function" ? img.decode() : Promise.resolve();
      Promise.resolve(decoded).then(apply, apply);
    };
    img.onload = finish;
    img.onerror = () => {
      if (!settled) {
        settled = true;
        apply();
      }
    };
    img.src = url;
    if (img.complete) finish();
  }

  function commitHiddenOpacity() {
    if (typeof getComputedStyle !== "function") return;
    void getComputedStyle(ROOT, "::after").opacity;
    const layer = findBgLayer();
    if (layer) void getComputedStyle(layer).opacity;
  }

  function revealBackground(gen) {
    if (gen !== bgRevealGeneration) {
      return;
    }
    if (prefersReducedMotion()) {
      ROOT.setAttribute("data-wg-bg-shown", "1");
      return;
    }
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => fn();
    raf(() =>
      raf(() => {
        if (gen !== bgRevealGeneration) {
          return;
        }
        commitHiddenOpacity();
        ROOT.setAttribute("data-wg-bg-shown", "1");
      })
    );
  }

  function holdShell() {
    ROOT.setAttribute("data-wg-hold", "image");
    safeRemoveAttribute("data-wg-bg-shown");
    ROOT.style.removeProperty("--wg-texture");
  }

  function rainTextureUrl() {
    if (!ext || !ext.runtime || typeof ext.runtime.getURL !== "function") {
      return "";
    }
    return ext.runtime.getURL("assets/rain-texture.webp");
  }

  function bytesFromBase64(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function isGecko() {
    return (
      typeof ext.runtime.getURL === "function" &&
      String(ext.runtime.getURL("")).startsWith("moz-extension:")
    );
  }

  function applyLayerBox(el, meta) {
    if (!el) return;
    if (meta && meta.bgMode === "repeat") {
      const tile = Math.min(1024, Math.max(32, Math.round(Number(meta.bgTile) || 32)));
      el.style.backgroundSize = `${tile}px auto`;
      el.style.backgroundRepeat = "repeat";
      el.style.backgroundPosition = "0 0";
    } else {
      el.style.backgroundSize = "cover";
      el.style.backgroundRepeat = "no-repeat";
      el.style.backgroundPosition = "center";
    }
  }

  function ensureBgLayer(meta) {
    const nodes = document.querySelectorAll("div[data-wg-bg-layer]");
    for (let i = 1; i < nodes.length; i += 1) nodes[i].remove();
    let el = nodes[0];
    if (!el) {
      el = document.createElement("div");
      el.setAttribute("data-wg-bg-layer", "");
      el.setAttribute("aria-hidden", "true");
      ROOT.appendChild(el);
    }
    applyLayerBox(el, meta);
    return el;
  }

  function customLayerPainted() {
    if (isGecko()) {
      const el = findBgLayer();
      if (!el || !paintedImage) return false;
      return (
        el.getAttribute("data-wg-bg-rev") === String(paintedRev) &&
        el.style.backgroundImage === paintedImage
      );
    }
    return Boolean(bgObjectUrl);
  }

  function healBgLayer() {
    if (!isGecko() || ROOT.getAttribute("data-wg-bg") !== "upload" || !paintedImage) return;
    const el = findBgLayer();
    if (el && el.getAttribute("data-wg-bg-rev") === String(paintedRev) && el.style.backgroundImage === paintedImage) {
      return;
    }
    const node = ensureBgLayer(layerMeta);
    node.style.backgroundImage = paintedImage;
    node.setAttribute("data-wg-bg-rev", String(paintedRev));
  }

  function placeCustom(meta) {
    if (meta.bgMode === "repeat") {
      const tile = Math.min(1024, Math.max(32, Math.round(Number(meta.bgTile) || 32)));
      ROOT.style.setProperty("--wg-bg-size", `${tile}px auto`);
      ROOT.style.setProperty("--wg-bg-repeat", "repeat");
      ROOT.style.setProperty("--wg-bg-position", "0 0");
    } else {
      ROOT.style.setProperty("--wg-bg-size", "cover");
      ROOT.style.setProperty("--wg-bg-repeat", "no-repeat");
      ROOT.style.setProperty("--wg-bg-position", "center");
    }
  }

  function fetchCustomPayload() {
    return Promise.resolve(ext.runtime.sendMessage({ type: "getCustomBackground" })).then((head) => {
      if (!head || !head.ok || head.base64 || !head.chunkCount) {
        return head;
      }
      const requests = [];
      for (let index = 0; index < head.chunkCount; index += 1) {
        requests.push(
          Promise.resolve(ext.runtime.sendMessage({ type: "getCustomBackgroundChunk", index })).then(
            (part) => (part && part.base64 ? part.base64 : "")
          )
        );
      }
      return Promise.all(requests).then((parts) => ({
        ok: true,
        mime: head.mime,
        base64: parts.join(""),
      }));
    });
  }

  function paintCustom(meta, payload, gen) {
    if (!meta || meta.bgKind !== "upload" || !payload || !payload.ok || !payload.base64) {
      paintRain(gen);
      return;
    }
    holdShell();
    try {
      cacheHasCustom(true);
    } catch {
      /* Shell still shows if the page blocks the flag. */
    }
    const mime = payload.mime || "application/octet-stream";
    const bytes = bytesFromBase64(payload.base64);
    const blob = new Blob([bytes], { type: mime });
    revokeBgObjectUrl();
    bgObjectUrl = URL.createObjectURL(blob);
    const previewUrl = bgObjectUrl;
    whenDecoded(previewUrl, () => {
      if (gen !== bgRevealGeneration || ROOT.getAttribute("data-wg-enabled") !== "true") {
        revokeBgObjectUrl();
        return;
      }
      layerMeta = { bgMode: meta.bgMode, bgTile: meta.bgTile };
      ROOT.setAttribute("data-wg-bg", "upload");
      safeRemoveAttribute("data-wg-bg-shown");
      paintedImage = `url("${previewUrl}")`;
      if (isGecko()) {
        ROOT.style.removeProperty("--wg-bg-image");
        ROOT.setAttribute("data-wg-bg-host", "gecko");
        const el = ensureBgLayer(meta);
        el.style.backgroundImage = paintedImage;
        el.setAttribute("data-wg-bg-rev", String(meta.bgRev));
      } else {
        safeRemoveAttribute("data-wg-bg-host");
        clearBgLayer();
        ROOT.style.setProperty("--wg-bg-image", paintedImage);
      }
      placeCustom(meta);
      paintedRev = meta.bgRev;
      shownKind = "upload";
      safeRemoveAttribute("data-wg-hold");
      revealBackground(gen);
    });
  }

  function paintRain(gen) {
    holdShell();
    try {
      cacheHasCustom(false);
    } catch {
      /* Rain still paints after decode. */
    }
    revokeBgObjectUrl();
    paintedRev = null;
    paintedImage = null;
    shownKind = null;
    safeRemoveAttribute("data-wg-bg");
    safeRemoveAttribute("data-wg-bg-host");
    clearBgLayer();
    ROOT.style.removeProperty("--wg-bg-image");
    ROOT.style.removeProperty("--wg-bg-size");
    ROOT.style.removeProperty("--wg-bg-repeat");
    ROOT.style.removeProperty("--wg-bg-position");
    const url = rainTextureUrl();
    if (!url) {
      safeRemoveAttribute("data-wg-hold");
      return;
    }
    whenDecoded(url, () => {
      if (gen !== bgRevealGeneration || ROOT.getAttribute("data-wg-enabled") !== "true") {
        return;
      }
      ROOT.style.setProperty("--wg-texture", `url("${url}")`);
      safeRemoveAttribute("data-wg-hold");
      shownKind = "rain";
      revealBackground(gen);
    });
  }

  function decideAndRevealBackground() {
    const gen = ++bgRevealGeneration;
    if (ROOT.getAttribute("data-wg-enabled") !== "true") {
      clearCustomLayer();
      return Promise.resolve();
    }
    if (!ext || !ext.storage || !ext.storage.local || !ext.runtime || !ext.runtime.sendMessage) {
      paintRain(gen);
      return Promise.resolve();
    }
    return Promise.resolve(ext.storage.local.get(["bgKind", "bgMode", "bgTile", "bgRev"]))
      .then((meta) => {
        if (gen !== bgRevealGeneration) {
          return null;
        }
        const rev = Number(meta && meta.bgRev);
        const stored = Boolean(meta) && meta.bgKind === "upload" && Number.isFinite(rev);
        if (!stored) {
          if (shownKind === "rain" && ROOT.getAttribute("data-wg-bg-shown") === "1") {
            const url = rainTextureUrl();
            if (url) {
              ROOT.style.setProperty("--wg-texture", `url("${url}")`);
            }
            try {
              cacheHasCustom(false);
            } catch {
              /* ignore */
            }
            return null;
          }
          paintRain(gen);
          return null;
        }
        holdShell();
        try {
          cacheHasCustom(true);
        } catch {
          /* ignore */
        }
        if (meta.bgRev === paintedRev && customLayerPainted() && shownKind === "upload") {
          layerMeta = { bgMode: meta.bgMode, bgTile: meta.bgTile };
          placeCustom(meta);
          if (isGecko()) applyLayerBox(findBgLayer(), meta);
          ROOT.setAttribute("data-wg-bg-shown", "1");
          safeRemoveAttribute("data-wg-hold");
          return null;
        }
        return fetchCustomPayload().then((payload) => {
          if (gen !== bgRevealGeneration) {
            return;
          }
          paintCustom(meta, payload, gen);
        });
      })
      .catch(() => {
        if (gen === bgRevealGeneration) {
          paintRain(gen);
        }
      });
  }

  function loadCustomBackground() {
    return decideAndRevealBackground();
  }

  function clearThemeInlineStyles() {
    clearCustomLayer();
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
    const custom =
      readVarsCache().hasCustom === true ||
      ROOT.getAttribute("data-wg-bg") === "upload" ||
      shownKind === "upload";
    const texture = ROOT.style.getPropertyValue("--wg-texture");
    if (custom) {
      if (texture) return false;
    } else if (!texture && (shownKind === "rain" || ROOT.getAttribute("data-wg-bg-shown") === "1")) {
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
    if (String(ROOT.style.getPropertyValue("--wg-glass-fill")) !== String(glassFill())) {
      return false;
    }
    if (String(ROOT.style.getPropertyValue("--wg-alpha-scale")) !== String(alphaScale(vars.wgDarkness))) {
      return false;
    }
    return true;
  }

  function paintRootState(vars) {
    const custom =
      readVarsCache().hasCustom === true ||
      ROOT.getAttribute("data-wg-bg") === "upload" ||
      shownKind === "upload";
    if (custom) {
      ROOT.setAttribute("data-wg-hold", "image");
      ROOT.style.removeProperty("--wg-texture");
    } else if (shownKind === "rain") {
      safeRemoveAttribute("data-wg-hold");
      const url = rainTextureUrl();
      if (url) {
        ROOT.style.setProperty("--wg-texture", `url("${url}")`);
      }
      ROOT.setAttribute("data-wg-bg-shown", "1");
    } else {
      holdShell();
    }
    ROOT.setAttribute("data-wg-enabled", "true");
    ROOT.style.setProperty("--wg-enabled", "1");
    ROOT.style.setProperty("--wg-blur", `${vars.wgBlur}px`);
    ROOT.style.setProperty("--wg-blur-num", String(vars.wgBlur));
    ROOT.style.setProperty("--wg-darkness", String(vars.wgDarkness));
    ROOT.style.setProperty("--wg-rain-overlay", String(rainOverlayAlpha(vars.wgDarkness)));
    ROOT.style.setProperty("--wg-alpha-scale", String(alphaScale(vars.wgDarkness)));
    ROOT.style.setProperty("--wg-glass-fill", String(glassFill()));
    ROOT.style.setProperty("--wg-panel-alpha", "0.65");
    const shell = shellBackgroundRgb(vars.wgBlur);
    ROOT.style.setProperty("background-color", `rgb(${shell.r}, ${shell.g}, ${shell.b})`);
    ROOT.style.removeProperty("filter");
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
    rootHealObserver = new MutationObserver((records) => {
      if (!rootHealing) {
        ensureRootState();
      }
      if (records.some((record) => record.type === "childList")) {
        healBgLayer();
      }
    });
    rootHealObserver.observe(ROOT, {
      attributes: true,
      childList: true,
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
      bgRevealGeneration += 1;
      ROOT.setAttribute("data-wg-enabled", "false");
      clearThemeInlineStyles();
      if (globalThis.wgSurfaceGuard) {
        wgSurfaceGuard.stop();
      }
      rootHealing = false;
      return;
    }

    lastEnabledVars = { ...vars };
    cacheVarsOnPage(vars);
    paintRootState(vars);
    decideAndRevealBackground();
    startRootHealObserver();

    if (globalThis.wgSurfaceGuard) {
      wgSurfaceGuard.start();
    }
  }

  function loadAndApply() {
    const gen = ++loadGeneration;
    if (!ext || !ext.storage || !ext.storage.sync) {
      applyVars(mapFromStorage({}), gen);
      return Promise.resolve();
    }
    const mirrorGet =
      ext.storage.local && typeof ext.storage.local.get === "function"
        ? Promise.resolve(
            ext.storage.local.get([
              "wgPaintBlur",
              "wgPaintDarkness",
              "wgPaintEnabled",
              "wgPaintHasCustom",
            ])
          ).then((items) => {
            applyPaintMirrorToPage(items);
          }, () => {})
        : Promise.resolve();
    return mirrorGet
      .then(() => Promise.resolve(ext.storage.sync.get(STORAGE_KEYS)))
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
      if (area === "local") {
        const bgKeys = ["bgKind", "bgMode", "bgTile", "bgRev"];
        if (bgKeys.some((key) => Object.hasOwn(changes, key))) {
          const defer =
            typeof queueMicrotask === "function"
              ? queueMicrotask
              : (fn) => {
                  Promise.resolve().then(fn);
                };
          defer(() => decideAndRevealBackground());
        }
        return;
      }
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

  /** Live slider preview from the in-page settings modal (no background re-decide). */
  function applyOptimistic(vars) {
    const mapped = mapFromStorage(vars || {});
    if (mapped.wgEnabled === false) {
      applyVars(mapped);
      return;
    }
    lastEnabledVars = { ...mapped };
    cacheVarsOnPage(mapped);
    paintRootState(mapped);
    startRootHealObserver();
    if (globalThis.wgSurfaceGuard) {
      wgSurfaceGuard.start();
    }
  }

  globalThis.wgThemeDiagnostics = collectThemeDiagnostics;
  globalThis.wgThemeApplyOptimistic = applyOptimistic;
  globalThis.wgThemeApplyVars = applyVars;
  const hooks = globalThis.wgContentTestHooks;
  if (hooks && typeof hooks === "object") {
    Object.assign(hooks, {
      ensureRootState,
      rootStateIntact,
      paintRootState,
      loadAndApply,
      applyVars,
      applyOptimistic,
      loadCustomBackground,
      decideAndRevealBackground,
      clearCustomLayer,
    });
  }
})();
