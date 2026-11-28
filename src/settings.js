/**
 * Shared storage keys, defaults, clamp helpers, and read-time v1 darkness mapping (content + popup).
 */
(function () {
  const MIN_BLUR = 0;
  const MAX_BLUR = 32;
  const MIN_DARKNESS = 0;
  const MAX_DARKNESS = 1;
  const SCHEMA_VERSION = 3;
  const SCHEMA_KEY = "wgSchema";

  const DEFAULTS = {
    wgEnabled: true,
    wgBlur: 0,
    wgDarkness: 0,
  };

  const STORAGE_KEYS = ["wgEnabled", "wgBlur", "wgDarkness", SCHEMA_KEY];
  const MIGRATION_REMOVE_KEYS = ["wgDensity"];
  const ENABLED_CACHE_KEY = "grok-web-themer:enabled";
  // Last applied Blur and Darkness, so document_start can paint them on the first frame.
  const VARS_CACHE_KEY = "grok-web-themer:vars";
  // Previous on/off flag, read once so an upgrade keeps the saved setting.
  const LEGACY_ENABLED_CACHE_KEY = ["grok", "rainy", "glass"].join("-") + ":enabled";

  /**
   * Map a darkness value from before schema 3 onto the scale where new 0
   * paints the old darkness-1 rain overlay. Every saved value at or below
   * the old 1.00 maps to new 0. Schema 3 values are not passed here.
   * @param {number} oldDarkness
   */
  function migrateDarknessOldToNew(oldDarkness) {
    const n = Number(oldDarkness);
    if (!Number.isFinite(n)) {
      return DEFAULTS.wgDarkness;
    }
    if (n < 1) {
      return 0;
    }
    return Math.min(MAX_DARKNESS, Math.max(MIN_DARKNESS, n - 1));
  }

  function clampNum(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, n));
  }

  function clampBlur(value) {
    return Math.round(clampNum(value, MIN_BLUR, MAX_BLUR, DEFAULTS.wgBlur));
  }

  function clampDarkness(value) {
    return clampNum(value, MIN_DARKNESS, MAX_DARKNESS, DEFAULTS.wgDarkness);
  }

  /** Resolved panel tint scale from darkness (numeric token for rgba()). */
  function alphaScale(darkness) {
    const d = clampDarkness(darkness);
    return Math.min(0.98, Math.max(0.42, 0.62 + 0.38 * d));
  }

  /** Fixed glass fill. Equals the value the default Blur slider (0px) gives. */
  function glassFill() {
    return 0.32;
  }

  /** Black overlay on the background. New 0 matches the old darkness-1 alpha (0.5). */
  function rainOverlayAlpha(darkness) {
    const d = clampDarkness(darkness);
    return 0.5 + 0.25 * d;
  }

  function shellBackgroundRgb() {
    // Page tint behind the rain. Matches html background #12141a and does not follow blur.
    return { r: 18, g: 20, b: 26 };
  }

  function clampEnabled(value) {
    if (value === undefined || value === null) {
      return DEFAULTS.wgEnabled;
    }
    return Boolean(value);
  }

  /** @param {Record<string, unknown>} items */
  function mapFromStorage(items) {
    const schema = Number(items[SCHEMA_KEY]);
    const onLegacySchema = !Number.isFinite(schema) || schema < SCHEMA_VERSION;
    let darkness = items.wgDarkness;
    if (onLegacySchema && items.wgDarkness !== undefined) {
      darkness = migrateDarknessOldToNew(items.wgDarkness);
    }
    return {
      wgEnabled: clampEnabled(
        items.wgEnabled !== undefined ? items.wgEnabled : DEFAULTS.wgEnabled
      ),
      wgBlur: clampBlur(items.wgBlur !== undefined ? items.wgBlur : DEFAULTS.wgBlur),
      wgDarkness: clampDarkness(
        darkness !== undefined ? darkness : DEFAULTS.wgDarkness
      ),
    };
  }

  /** @param {ReturnType<mapFromStorage>} vars */
  function mapForStorage(vars) {
    return {
      [SCHEMA_KEY]: SCHEMA_VERSION,
      wgEnabled: clampEnabled(vars.wgEnabled),
      wgBlur: clampBlur(vars.wgBlur),
      wgDarkness: clampDarkness(vars.wgDarkness),
    };
  }

  function cacheEnabledOnPage(enabled) {
    try {
      localStorage.setItem(ENABLED_CACHE_KEY, enabled ? "true" : "false");
    } catch {
      /* grok.com may block storage in edge cases */
    }
  }

  function writeVarsCache(blur, darkness, hasCustom) {
    localStorage.setItem(
      VARS_CACHE_KEY,
      JSON.stringify({
        wgBlur: blur,
        wgDarkness: darkness,
        wgSchema: SCHEMA_VERSION,
        hasCustom: hasCustom === true,
      })
    );
  }

  function cacheVarsOnPage(vars, hasCustom) {
    try {
      const prev = readVarsCache();
      const flag = hasCustom === undefined ? prev.hasCustom === true : hasCustom === true;
      writeVarsCache(clampBlur(vars.wgBlur), clampDarkness(vars.wgDarkness), flag);
    } catch {
      /* grok.com may block storage in edge cases */
    }
  }

  /**
   * Popup / upload write a mirror into extension storage.local so the next
   * content pass can refresh the page localStorage first-paint cache.
   */
  function writePaintMirror(extStorageLocal, vars, hasCustom) {
    if (!extStorageLocal || typeof extStorageLocal.set !== "function") {
      return Promise.resolve();
    }
    const prev = typeof hasCustom === "boolean" ? hasCustom : undefined;
    return Promise.resolve(
      extStorageLocal.set({
        wgPaintBlur: clampBlur(vars.wgBlur),
        wgPaintDarkness: clampDarkness(vars.wgDarkness),
        wgPaintEnabled: clampEnabled(vars.wgEnabled),
        ...(prev === undefined ? {} : { wgPaintHasCustom: prev }),
      })
    );
  }

  function applyPaintMirrorToPage(items) {
    if (!items) return;
    try {
      const prev = readVarsCache();
      const hasCustom =
        typeof items.wgPaintHasCustom === "boolean" ? items.wgPaintHasCustom : prev.hasCustom === true;
      if (items.wgPaintBlur !== undefined || items.wgPaintDarkness !== undefined) {
        writeVarsCache(
          clampBlur(items.wgPaintBlur !== undefined ? items.wgPaintBlur : prev.wgBlur),
          clampDarkness(items.wgPaintDarkness !== undefined ? items.wgPaintDarkness : prev.wgDarkness),
          hasCustom
        );
      } else if (typeof items.wgPaintHasCustom === "boolean") {
        writeVarsCache(prev.wgBlur, prev.wgDarkness, items.wgPaintHasCustom);
      }
      if (items.wgPaintEnabled === true || items.wgPaintEnabled === false) {
        cacheEnabledOnPage(items.wgPaintEnabled);
      }
    } catch {
      /* grok.com may block storage in edge cases */
    }
  }

  /** Boolean only. Image bytes stay in IndexedDB, never in this cache. */
  function cacheHasCustom(flag) {
    try {
      const prev = readVarsCache();
      writeVarsCache(prev.wgBlur, prev.wgDarkness, flag === true);
    } catch {
      /* grok.com may block storage in edge cases */
    }
  }

  function readVarsCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(VARS_CACHE_KEY) || "{}") || {};
      const schema = Number(raw.wgSchema);
      const darkness = Number.isFinite(schema) && schema >= SCHEMA_VERSION
        ? clampDarkness(raw.wgDarkness)
        : migrateDarknessOldToNew(raw.wgDarkness);
      return {
        wgBlur: clampBlur(raw.wgBlur),
        wgDarkness: darkness,
        hasCustom: raw.hasCustom === true,
      };
    } catch {
      return { wgBlur: DEFAULTS.wgBlur, wgDarkness: DEFAULTS.wgDarkness, hasCustom: false };
    }
  }

  function readEnabledCache() {
    try {
      const current = localStorage.getItem(ENABLED_CACHE_KEY);
      if (current === "true" || current === "false") {
        return current;
      }
      const legacy = localStorage.getItem(LEGACY_ENABLED_CACHE_KEY);
      if (legacy === "true" || legacy === "false") {
        try {
          localStorage.setItem(ENABLED_CACHE_KEY, legacy);
          localStorage.removeItem(LEGACY_ENABLED_CACHE_KEY);
        } catch {
          /* The saved flag still applies even if the page blocks the rewrite. */
        }
        return legacy;
      }
      return current;
    } catch {
      return null;
    }
  }

  globalThis.wgSettings = {
    MIN_BLUR,
    MAX_BLUR,
    MIN_DARKNESS,
    MAX_DARKNESS,
    SCHEMA_VERSION,
    SCHEMA_KEY,
    DEFAULTS,
    STORAGE_KEYS,
    MIGRATION_REMOVE_KEYS,
    ENABLED_CACHE_KEY,
    VARS_CACHE_KEY,
    LEGACY_ENABLED_CACHE_KEY,
    migrateDarknessOldToNew,
    clampBlur,
    clampDarkness,
    clampEnabled,
    alphaScale,
    glassFill,
    rainOverlayAlpha,
    shellBackgroundRgb,
    mapFromStorage,
    mapForStorage,
    cacheEnabledOnPage,
    readEnabledCache,
    cacheVarsOnPage,
    cacheHasCustom,
    readVarsCache,
    writePaintMirror,
    applyPaintMirrorToPage,
  };
})();