# Privacy

This extension does not collect data. It does not send data to a server. It does not make network calls.

It saves theme settings (on/off, blur, darkness) in `browser.storage.sync`. If you upload a background image, the image bytes stay in IndexedDB inside the extension’s origin on your device. A small first-paint cache of slider values may also sit in page `localStorage` on grok.com so the themed shell can appear before storage finishes loading. Nothing leaves your browser.
