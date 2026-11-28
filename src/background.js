/**
 * Serves the uploaded image to content scripts as base64.
 * Chrome runtime messages are JSON, so bytes travel as text.
 */
if (typeof importScripts === "function" && !globalThis.wgBgIdb) {
  importScripts("bg-idb.js");
}

const CHUNK = 700000;
let cached = null;

function bytesToBase64(bytes) {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    const copy = new Array(slice.length);
    for (let j = 0; j < slice.length; j += 1) {
      copy[j] = slice[j];
    }
    bin += String.fromCharCode.apply(null, copy);
  }
  return btoa(bin);
}

function loadRecord() {
  return wgBgIdb.getCustom().then((record) => {
    if (!record || !record.blob) {
      cached = { ok: false };
      return cached;
    }
    return record.blob.arrayBuffer().then((buf) => {
      const bytes = new Uint8Array(buf);
      cached = {
        ok: true,
        mime: record.type || "application/octet-stream",
        size: record.size || bytes.length,
        name: record.name || "",
        base64: bytesToBase64(bytes),
      };
      return cached;
    });
  });
}

function headFrom(record) {
  if (!record || !record.ok) {
    return { ok: false };
  }
  if (record.base64.length <= CHUNK) {
    return {
      ok: true,
      mime: record.mime,
      size: record.size,
      name: record.name,
      base64: record.base64,
    };
  }
  return {
    ok: true,
    mime: record.mime,
    size: record.size,
    name: record.name,
    chunkCount: Math.ceil(record.base64.length / CHUNK),
  };
}

function chunkFrom(record, index) {
  if (!record || !record.ok) {
    return { ok: false };
  }
  const start = index * CHUNK;
  return { ok: true, base64: record.base64.slice(start, start + CHUNK) };
}

function install(ext) {
  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const type = msg && msg.type;
    if (type !== "getCustomBackground" && type !== "getCustomBackgroundChunk") {
      return false;
    }
    const ready = cached ? Promise.resolve(cached) : loadRecord();
    ready
      .then((record) => {
        if (type === "getCustomBackgroundChunk") {
          sendResponse(chunkFrom(record, Number(msg.index) || 0));
          return;
        }
        sendResponse(headFrom(record));
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  });

  if (ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && Object.hasOwn(changes, "bgRev")) {
        cached = null;
      }
    });
  }
}

const ext = globalThis.browser || globalThis.chrome;
if (ext && ext.runtime && ext.runtime.onMessage) {
  install(ext);
}
