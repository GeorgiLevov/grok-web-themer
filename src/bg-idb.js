/**
 * IndexedDB for the uploaded background. Extension origin only.
 * Database gwt, store background, key custom.
 */
(function () {
  const DB_NAME = "gwt";
  const STORE = "background";
  const KEY = "custom";

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function run(mode, fn) {
    return openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, mode);
          const store = tx.objectStore(STORE);
          let result;
          try {
            result = fn(store);
          } catch (err) {
            reject(err);
            return;
          }
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        })
    );
  }

  function getCustom() {
    return openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readonly");
          const req = tx.objectStore(STORE).get(KEY);
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function putCustom(record) {
    return run("readwrite", (store) => {
      store.put(record, KEY);
    });
  }

  function deleteCustom() {
    return run("readwrite", (store) => {
      store.delete(KEY);
    });
  }

  globalThis.wgBgIdb = { getCustom, putCustom, deleteCustom };
})();
