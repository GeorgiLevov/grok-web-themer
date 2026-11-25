/**
 * Shared storage keys, defaults, clamp helpers, and v2 schema migration (content, popup, tests).
 */
(function () {
  const MIN_BLUR = 8;
  const MAX_BLUR = 32;
  const MIN_DARKNESS = 0;
  const MAX_DARKNESS = 1;
  const SCHEMA_VERSION = 2;
  const SCHEMA_KEY = "wgSchema";

  const DEFAULTS = {
    wgEnabled: true,
    wgBlur: 16,
    wgDarkness: 0,
  };

  const STORAGE_KEYS = ["wgEnabled", "wgBlur", "wgDarkness"];
  const MIGRATION_REMOVE_KEYS = ["wgDensity"];
  const ENABLED_CACHE_KEY = "grok-rainy-glass:enabled";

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
      wgEnabled: clampEnabled(vars.wgEnabled),
      wgBlur: clampBlur(vars.wgBlur),
      wgDarkness: clampDarkness(vars.wgDarkness),
    };
  }

  /**
   * One-time v2 migration: darkness rescale, drop wgDensity, set wgSchema.
   * @param {import('./ext').WgStorageSync | null | undefined} sync
   */
  function runSchemaMigration(sync) {
    if (!sync || typeof sync.get !== "function") {
      return Promise.resolve();
    }
    const readKeys = [...STORAGE_KEYS, SCHEMA_KEY, "wgDensity"];
    return Promise.resolve(sync.get(readKeys)).then((items) => {
      const schema = Number(items[SCHEMA_KEY]);
      if (Number.isFinite(schema) && schema >= SCHEMA_VERSION) {
        return undefined;
      }
      const patch = {
        [SCHEMA_KEY]: SCHEMA_VERSION,
        wgDarkness: clampDarkness(
          items.wgDarkness !== undefined
            ? migrateDarknessOldToNew(items.wgDarkness)
            : DEFAULTS.wgDarkness
        ),
      };
      const remove = [...MIGRATION_REMOVE_KEYS];
      return Promise.resolve(sync.set(patch)).then(() => {
        if (remove.length && typeof sync.remove === "function") {
          return sync.remove(remove);
        }
        return undefined;
      });
    });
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
    migrateDarknessOldToNew,
    clampBlur,
    clampDarkness,
    clampEnabled,
    mapFromStorage,
    mapForStorage,
    runSchemaMigration,
    cacheEnabledOnPage,
    readEnabledCache,
  };
})();