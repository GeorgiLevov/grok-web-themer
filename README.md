# grok-wet-glass

Chrome and Edge Manifest V3 extension that skins [grok.com](https://grok.com) with a dark wet-glass look: static droplet texture, frosted panels, and high-contrast type.

PR 1 delivers the theme core only (no popup or options page).

## Load unpacked (Chrome)

1. Clone this repository and check out the branch you want to test.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked**.
5. Choose the repository root folder (the folder that contains `manifest.json`).

## Load unpacked (Microsoft Edge)

1. Clone this repository and check out the branch you want to test.
2. Open `edge://extensions`.
3. Turn on **Developer mode** (left sidebar).
4. Click **Load unpacked**.
5. Choose the repository root folder (the folder that contains `manifest.json`).

## Visual reference

See [docs/reference-wet-glass-ui.jpg](docs/reference-wet-glass-ui.jpg) for the target mood board.

## Theme toggle (until popup lands in PR 2)

The content script sets `data-wg-enabled="true"` on `<html>` when the theme is on. Remove the attribute or set `data-wg-enabled="false"` to disable styles. CSS custom properties:

| Variable | Default | Meaning |
|----------|---------|---------|
| `--wg-enabled` | `1` | `0` disables visual tokens (with `data-wg-enabled`) |
| `--wg-density` | `1` | Droplet layer strength |
| `--wg-blur` | `16px` | Panel backdrop blur |
| `--wg-darkness` | `0.72` | Panel tint strength |

## Local checks

```bash
npm install
npm run checks
npm run test:fixture   # writes docs/fixture-screenshot.png
```

## Desktop app feasibility

See [docs/desktop-feasibility.md](docs/desktop-feasibility.md). Future exploration only; the browser extension is the main focus.