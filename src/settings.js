/**
 * Shared storage keys, defaults, clamp helpers, and read-time v1 darkness mapping (content + popup).
 */
(function () {
  const MIN_BLUR = 0;
  const MAX_BLUR = 32;
  const MIN_DARKNESS = 0;
  const MAX_DARKNESS = 1;
  const SCHEMA_VERSION = 2;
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
   * Map pre-v2 wgDarkness (0–1, default 0.72) onto the v2 scale where
   * new 0 matches old 1.0 rain darkness. Values below 1.0 migrate to new 0.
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

  function rainOverlayAlpha(darkness) {
    const d = clampDarkness(darkness);
    return 0.5 * d;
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

  function cacheVarsOnPage(vars) {
    try {
      localStorage.setItem(
        VARS_CACHE_KEY,
        JSON.stringify({ wgBlur: clampBlur(vars.wgBlur), wgDarkness: clampDarkness(vars.wgDarkness) })
      );
    } catch {
      /* grok.com may block storage in edge cases */
    }
  }

  function readVarsCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(VARS_CACHE_KEY) || "{}") || {};
      return { wgBlur: clampBlur(raw.wgBlur), wgDarkness: clampDarkness(raw.wgDarkness) };
    } catch {
      return { wgBlur: DEFAULTS.wgBlur, wgDarkness: DEFAULTS.wgDarkness };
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
    readVarsCache,
  };
})();