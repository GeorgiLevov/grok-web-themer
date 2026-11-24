# Store upload guide

This note tells you how to upload the local packages. It does not publish for you.

## Build packages

From the repo root run:

```bash
npm run package
```

You get two files in `dist/`:

| File | Store |
|------|--------|
| `dist/grok-wet-glass-firefox-<version>.zip` | [Firefox Add-ons Developer Hub](https://addons.mozilla.org/developers/) |
| `dist/grok-wet-glass-edge-<version>.zip` | [Microsoft Edge Add-ons Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/) |

Use the zip that matches the store. Do not upload the Firefox zip to Edge or the Edge zip to Firefox.

### Firefox (AMO)

1. Sign in to the AMO Developer Hub.
2. Open **Submit a New Add-on** (or your extension item for an update).
3. Choose **On this site** so the add-on is listed on addons.mozilla.org. Do not choose **On your own** unless you want a self-distributed (unlisted) build.
4. Upload `grok-wet-glass-firefox-<version>.zip`.
5. Complete the public listing forms: name, summary, description, screenshots, categories, and license.
6. Submit for review. AMO will publish the listing after approval if you enabled a public visible listing.

**Source code on AMO:** This project ships readable JavaScript, CSS, and JSON. There is no minify step, no transpile step, and no bundle step. You do not need to upload a separate source archive for review.

### Edge Add-ons

1. Sign in to the Edge Add-ons Partner Center.
2. Create a new extension or open an existing listing.
3. Go to the package upload step.
4. Upload `grok-wet-glass-edge-<version>.zip`.
5. Fill in the listing details and submit when ready.

## Privacy (for store forms)

This extension does not collect data. It does not send data to a server. It saves your settings only in `browser.storage.sync`. The extension does not make network calls.

## Icons

The PNG icons in the package are placeholders. Swap in final store icons before you publish the listing.

## Version

Package version comes from `manifest.json` (currently **0.2.0**). Raise it only when you release a new build to a store.