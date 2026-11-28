# Grok Web Themer

Version **0.2.7**.

Firefox and Chromium theme for [grok.com](https://grok.com). You can upload your own background image.

[Install on Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/)

## Screenshots

![Home with rain theme](media/home-rain.jpg)

![Chat with question card](media/chat-question.jpg)

![Settings with custom background](media/settings-custom.jpg)

## Features

- Enables theming on grok.com, only background image for now — accents coming soon
- Upload your own background (PNG, JPEG, WebP, AVIF, SVG, GIF up to 10 MB)
- Extension toolbar settings: **Toggle ON**, **Blur**, **Darkness**, **Cover/Repeat**, **Remove image**, and **Reset**
- Backgrounds decode fully; there is support for reduced motion as well

Settings persist in browser sync storage. Uploaded images stay in extension IndexedDB on your device. Changes apply to open grok.com tabs without a full page reload.

## Install

This branch is the **download face** of the project (README + packaged zips). It does not contain extension source.

### Firefox and Zen

- Store: https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/
- Temporary / sideload: download [`downloads/grok-web-themer-firefox.zip`](downloads/grok-web-themer-firefox.zip), open `about:debugging` → **This Firefox** → **Load Temporary Add-on** → select the zip (or `manifest.json` inside an unzipped copy).

### Chrome and Edge

1. Download [`downloads/grok-web-themer-chromium.zip`](downloads/grok-web-themer-chromium.zip) and unzip it.
2. Open `chrome://extensions` or `edge://extensions`.
3. Enable **Developer mode** → **Load unpacked** → choose the unzipped folder.

See [`downloads/README.md`](downloads/README.md) for zip sizes and checksums.

## Privacy

This extension does not collect data, does not send data to a server, and does not make network calls. Theme settings live in `browser.storage.sync`. Uploaded backgrounds stay in IndexedDB inside the extension on your device.

## Disclaimer

This extension is unofficial. Not affiliated with or endorsed by xAI.

## License

MIT. See [LICENSE](LICENSE).
