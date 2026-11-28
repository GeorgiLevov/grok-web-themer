/**
 * Keep a drawing-only SVG. Strip scripts, event handlers, and remote URLs.
 */
(function () {
  const ALLOW = new Set([
    "svg",
    "g",
    "path",
    "rect",
    "circle",
    "ellipse",
    "line",
    "polyline",
    "polygon",
    "text",
    "tspan",
    "defs",
    "use",
    "symbol",
    "clippath",
    "mask",
    "lineargradient",
    "radialgradient",
    "stop",
    "title",
    "desc",
  ]);

  function localHref(value) {
    const text = String(value || "").trim();
    return text.startsWith("#") && !text.includes("(") && !/[\s\\]/.test(text);
  }

  function stripQuotes(value) {
    const text = String(value || "").trim();
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === "'" || first === "\"") && last === first) {
      return text.slice(1, -1).trim();
    }
    return text;
  }

  function cssUnescape(value) {
    const text = String(value || "");
    let out = "";
    let i = 0;
    while (i < text.length) {
      if (text[i] !== "\\") {
        out += text[i];
        i += 1;
        continue;
      }
      const hex = /^[0-9a-fA-F]{1,6}/.exec(text.slice(i + 1));
      if (hex) {
        out += String.fromCharCode(parseInt(hex[0], 16));
        i += 1 + hex[0].length;
        if (text[i] === " ") {
          i += 1;
        }
        continue;
      }
      if (i + 1 < text.length) {
        out += text[i + 1];
        i += 2;
        continue;
      }
      i += 1;
    }
    return out;
  }

  function hasRemoteUrl(value) {
    const texts = [String(value || ""), cssUnescape(value)];
    for (const text of texts) {
      const lower = text.toLowerCase();
      let i = 0;
      while (i < text.length) {
        const at = lower.indexOf("url(", i);
        if (at === -1) {
          break;
        }
        const end = text.indexOf(")", at);
        if (end === -1) {
          return true;
        }
        const inner = stripQuotes(text.slice(at + 4, end)).trim();
        if (!inner.startsWith("#")) {
          return true;
        }
        i = end + 1;
      }
    }
    return false;
  }

  function cleanStyle(value) {
    let text = String(value || "");
    let at = text.toLowerCase().indexOf("@import");
    while (at !== -1) {
      const semi = text.indexOf(";", at);
      text = semi === -1 ? text.slice(0, at) : text.slice(0, at) + text.slice(semi + 1);
      at = text.toLowerCase().indexOf("@import");
    }
    let out = "";
    let i = 0;
    while (i < text.length) {
      if (text.slice(i, i + 4).toLowerCase() === "url(") {
        const end = text.indexOf(")", i);
        if (end === -1) {
          break;
        }
        const inner = stripQuotes(text.slice(i + 4, end));
        if (inner.startsWith("#")) {
          out += text.slice(i, end + 1);
        }
        i = end + 1;
        continue;
      }
      out += text[i];
      i += 1;
    }
    return out;
  }

  function sanitize(source) {
    if (typeof DOMParser !== "function") {
      return null;
    }
    const doc = new DOMParser().parseFromString(String(source), "image/svg+xml");
    if (!doc || doc.querySelector("parsererror")) {
      return null;
    }
    const root = doc.documentElement;
    if (!root || root.localName !== "svg") {
      return null;
    }
    const nodes = [root, ...root.querySelectorAll("*")];
    for (const node of nodes) {
      if (!ALLOW.has(node.localName)) {
        node.remove();
        continue;
      }
      for (const attr of [...node.attributes]) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) {
          node.removeAttribute(attr.name);
          continue;
        }
        const local = String(attr.localName || "").toLowerCase();
        if (local === "href") {
          if (!localHref(attr.value)) {
            node.removeAttribute(attr.name);
          }
          continue;
        }
        if (name === "style") {
          if (hasRemoteUrl(attr.value) && String(attr.value).includes("\\")) {
            node.removeAttribute(attr.name);
            continue;
          }
          const next = cleanStyle(attr.value);
          if (!next || hasRemoteUrl(next)) {
            node.removeAttribute(attr.name);
          } else if (next !== attr.value) {
            node.setAttribute(attr.name, next);
          }
          continue;
        }
        if (hasRemoteUrl(attr.value)) {
          node.removeAttribute(attr.name);
        }
      }
    }
    return new XMLSerializer().serializeToString(doc);
  }

  globalThis.wgSvgSanitize = sanitize;
})();
