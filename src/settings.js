/**
 * Shared storage keys, defaults, and clamp helpers (content, popup, tests).
 */
(function () {
  const MIN_DENSITY = 0.5;
  const MAX_DENSITY = 2;
  const MIN_BLUR = 8;
  const MAX_BLUR = 32;
  const MIN_DARKNESS = 0;
  const MAX_DARKNESS = 1;

  const DEFAULTS = {
    wgEnabled: true,
    wgDensity: 1,
    wgBlur: 16,
    wgDarkness: 0.72,
  };

  const STORAGE_KEYS = ["wgEnabled", "wgDensity", "wgBlur", "wgDarkness"];
  const ENABLED_CACHE_KEY = "grok-rainy-glass:enabled";

  function clampNum(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, n));
  }

  function clampDensity(value) {
    return clampNum(value, MIN_DENSITY, MAX_DENSITY, DEFAULTS.wgDensity);
  }

  function clampBlur(value) {
    return Math.round(clampNum(value, MIN_BLUR, MAX_BLUR, DEFAULTS.wgBlur));
  }

  function clampDarkness(value) {
    return clampNum(value, MIN_DARKNESS, MAX_DARKNESS, DEFAULTS.wgDarkness);
  }

  function clampEnabled(value) {
    if (value === undefined || value === null) {
      return DEFAULTS.wgEnabled;
    }
    return Boolean(value);
  }

  /** @param {Record<string, unknown>} items */
  function mapFromStorage(items) {
    return {
      wgEnabled: clampEnabled(
        items.wgEnabled !== undefined ? items.wgEnabled : DEFAULTS.wgEnabled
      ),
      wgDensity: clampDensity(
        items.wgDensity !== undefined ? items.wgDensity : DEFAULTS.wgDensity
      ),
      wgBlur: clampBlur(items.wgBlur !== undefined ? items.wgBlur : DEFAULTS.wgBlur),
      wgDarkness: clampDarkness(
        items.wgDarkness !== undefined ? items.wgDarkness : DEFAULTS.wgDarkness
      ),
    };
  }

  /** @param {ReturnType<mapFromStorage>} vars */
  function mapForStorage(vars) {
    return {
      wgEnabled: clampEnabled(vars.wgEnabled),
      wgDensity: clampDensity(vars.wgDensity),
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

  function readEnabledCache() {
    try {
      return localStorage.getItem(ENABLED_CACHE_KEY);
    } catch {
      return null;
    }
  }

  globalThis.wgSettings = {
    MIN_DENSITY,
    MAX_DENSITY,
    MIN_BLUR,
    MAX_BLUR,
    MIN_DARKNESS,
    MAX_DARKNESS,
    DEFAULTS,
    STORAGE_KEYS,
    ENABLED_CACHE_KEY,
    clampDensity,
    clampBlur,
    clampDarkness,
    clampEnabled,
    mapFromStorage,
    mapForStorage,
    cacheEnabledOnPage,
    readEnabledCache,
  };
})();