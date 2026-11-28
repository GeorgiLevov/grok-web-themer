/**
 * Magic-byte checks for an uploaded background. Cap is 10,485,760 bytes.
 */
(function () {
  const MAX_BYTES = 10485760;

  function starts(bytes, sig, offset) {
    if (bytes.length < offset + sig.length) {
      return false;
    }
    for (let i = 0; i < sig.length; i += 1) {
      if (bytes[offset + i] !== sig[i]) {
        return false;
      }
    }
    return true;
  }

  function ascii(bytes, start, length) {
    let out = "";
    const end = Math.min(bytes.length, start + length);
    for (let i = start; i < end; i += 1) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }

  function looksLikeSvg(bytes) {
    const sample = bytes.subarray(0, Math.min(bytes.length, 512));
    let text = "";
    for (let i = 0; i < sample.length; i += 1) {
      text += String.fromCharCode(sample[i]);
    }
    const trimmed = text.replace(/^\uFEFF/, "").trimStart();
    return /^<\?xml[\s\S]*?\?>\s*<svg\b/i.test(trimmed) || /^<svg\b/i.test(trimmed);
  }

  function detectType(bytes) {
    if (starts(bytes, [0x89, 0x50, 0x4e, 0x47], 0)) {
      return "image/png";
    }
    if (starts(bytes, [0xff, 0xd8, 0xff], 0)) {
      return "image/jpeg";
    }
    if (starts(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], 0) || starts(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0)) {
      return "image/gif";
    }
    if (starts(bytes, [0x52, 0x49, 0x46, 0x46], 0) && ascii(bytes, 8, 4) === "WEBP") {
      return "image/webp";
    }
    if (ascii(bytes, 4, 4) === "ftyp" && /avif|avis/.test(ascii(bytes, 8, 24))) {
      return "image/avif";
    }
    if (looksLikeSvg(bytes)) {
      return "image/svg+xml";
    }
    return "";
  }

  function validateBytes(bytes) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (view.length > MAX_BYTES) {
      return { ok: false, code: "size" };
    }
    const mime = detectType(view);
    if (!mime) {
      return { ok: false, code: "type" };
    }
    return { ok: true, mime };
  }

  globalThis.wgBgValidate = { MAX_BYTES, detectType, validateBytes };
})();
