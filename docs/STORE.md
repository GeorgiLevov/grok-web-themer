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
| `dist/grok-web-themer-firefox-<version>.zip` | [Firefox Add-ons Developer Hub](https://addons.mozilla.org/developers/) |
| `dist/grok-web-themer-edge-<version>.zip` | [Microsoft Edge Add-ons Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/) |

Use the zip that matches the store. Do not upload the Firefox zip to Edge or the Edge zip to Firefox.

### Firefox (AMO)

1. Sign in to the AMO Developer Hub.
2. Open **Submit a New Add-on** (or your extension item for an update).
3. Choose **On this site** so the add-on is listed on addons.mozilla.org. Do not choose **On your own** unless you want a self-distributed (unlisted) build.
4. Upload `grok-web-themer-firefox-<version>.zip`.
5. Complete the public listing forms from [docs/copy/amo.md](copy/amo.md): name, summary, description, screenshots, categories, and license.
6. Submit for review. AMO will publish the listing after approval if you enabled a public visible listing.

**Source code on AMO:** This project ships readable JavaScript, CSS, and JSON. There is no minify step, no transpile step, and no bundle step. You do not need to upload a separate source archive for review.

### Edge Add-ons

1. Sign in to the Edge Add-ons Partner Center.
2. Create a new extension or open an existing listing.
3. Go to the package upload step.
4. Upload `grok-web-themer-edge-<version>.zip`.
5. Fill in the listing details from [docs/copy/edge.md](copy/edge.md). Submit when ready.

## Privacy (for store forms)

Use [docs/copy/privacy.md](copy/privacy.md). That file is the only copy of the privacy text.

## Icons

The PNG icons in the package are designer-provided finals (see repository `assets/icons/`). Replace them only when you ship new art.

## Version

Package version comes from `manifest.json` (currently **0.2.5**). Raise it only when you release a new build to a store.