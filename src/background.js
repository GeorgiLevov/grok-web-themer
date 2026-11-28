/**
 * Serves the uploaded image to content scripts as base64.
 * Chrome runtime messages are JSON, so bytes travel as text.
 * Toolbar click opens the in-page settings modal on grok.com (else a centered popup window).
 */
if (typeof importScripts === "function" && !globalThis.wgBgIdb) {
  importScripts("bg-idb.js");
}

const CHUNK = 700000;
let cached = null;
let loadPromise = null;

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

function base64ToBytes(base64) {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function loadRecord() {
  if (cached) {
    return Promise.resolve(cached);
  }
  if (loadPromise) {
    return loadPromise;
  }
  loadPromise = wgBgIdb
    .getCustom()
    .then((record) => {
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
    })
    .finally(() => {
      loadPromise = null;
    });
  return loadPromise;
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

function putCustomFromMessage(msg) {
  const mime = (msg && msg.mime) || "application/octet-stream";
  const name = (msg && msg.name) || "";
  const base64 = msg && msg.base64;
  if (!base64 || typeof base64 !== "string") {
    return Promise.resolve({ ok: false, error: "missing" });
  }
  let bytes;
  try {
    bytes = base64ToBytes(base64);
  } catch {
    return Promise.resolve({ ok: false, error: "decode" });
  }
  return wgBgIdb
    .putCustom({
      blob: new Blob([bytes], { type: mime }),
      type: mime,
      size: bytes.length,
      name,
      updatedAt: Date.now(),
    })
    .then(() => {
      cached = null;
      loadPromise = null;
      return { ok: true, size: bytes.length };
    });
}

function isGrokUrl(url) {
  return typeof url === "string" && /^https:\/\/grok\.com(\/|$)/i.test(url);
}

function openFallbackSettings(ext) {
  const url = ext.runtime.getURL("popup/popup.html?wgStandalone=1");
  if (ext.windows && typeof ext.windows.create === "function") {
    return Promise.resolve(
      ext.windows.create({
        url,
        type: "popup",
        width: 360,
        height: 640,
        focused: true,
      })
    ).catch(() => {
      if (ext.tabs && typeof ext.tabs.create === "function") {
        return ext.tabs.create({ url });
      }
      return null;
    });
  }
  if (ext.tabs && typeof ext.tabs.create === "function") {
    return Promise.resolve(ext.tabs.create({ url }));
  }
  return Promise.resolve(null);
}

function openSettingsForTab(ext, tab) {
  if (tab && isGrokUrl(tab.url) && tab.id != null && ext.tabs && typeof ext.tabs.sendMessage === "function") {
    return Promise.resolve(ext.tabs.sendMessage(tab.id, { type: "openSettingsModal" })).catch(() =>
      openFallbackSettings(ext)
    );
  }
  return openFallbackSettings(ext);
}

function relayToGrokTab(ext, sender, payload) {
  const tabId = sender && sender.tab && sender.tab.id;
  if (tabId == null || !ext.tabs || typeof ext.tabs.sendMessage !== "function") {
    return Promise.resolve({ ok: false });
  }
  return Promise.resolve(ext.tabs.sendMessage(tabId, payload)).then(
    () => ({ ok: true }),
    () => ({ ok: false })
  );
}

function install(ext) {
  ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const type = msg && msg.type;
    if (type === "getCustomBackground" || type === "getCustomBackgroundChunk") {
      loadRecord()
        .then((record) => {
          if (type === "getCustomBackgroundChunk") {
            sendResponse(chunkFrom(record, Number(msg.index) || 0));
            return;
          }
          sendResponse(headFrom(record));
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    if (type === "putCustomBackground") {
      putCustomFromMessage(msg)
        .then((result) => sendResponse(result))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    if (
      type === "wgOptimisticPaint" ||
      type === "closeSettingsModal" ||
      type === "wgSettingsFrameHeight"
    ) {
      relayToGrokTab(ext, sender, msg)
        .then((result) => sendResponse(result))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    return false;
  });

  if (ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && Object.hasOwn(changes, "bgRev")) {
        cached = null;
        loadPromise = null;
      }
    });
  }

  const action = ext.action || ext.browserAction;
  if (action && action.onClicked && typeof action.onClicked.addListener === "function") {
    action.onClicked.addListener((tab) => {
      openSettingsForTab(ext, tab);
    });
  }
}

const ext = globalThis.browser || globalThis.chrome;
if (ext && ext.runtime && ext.runtime.onMessage) {
  install(ext);
}
