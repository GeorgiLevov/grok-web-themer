/**
 * Popup-only v2 schema migration (writes storage.sync). Not loaded by content scripts.
 */
(function () {
  const {
    STORAGE_KEYS,
    SCHEMA_KEY,
    SCHEMA_VERSION,
    DEFAULTS,
    MIGRATION_REMOVE_KEYS,
    migrateDarknessOldToNew,
    clampDarkness,
  } = wgSettings;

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

  globalThis.wgStorageMigrate = { runSchemaMigration };
})();