# First-user checklist for 0.2.3

Checked on Chromium (Chrome for Testing) and Firefox 161 on Linux. Screenshots live in `/cursor/stores/self/r023-qa/shots/`.

What exists: theme on/off, blur 0–32, darkness 0–1, one background (rain), and a Reset to defaults button. There is no options page, no density slider, and no other background mode. Density was removed; a saved `wgDensity` key is deleted on migration and is not a control. Reset writes the defaults from `DEFAULTS` in one `storage.sync.set()`.

Defaults: theme on, rain, blur 0, darkness 0.

## Fresh install

| Check | Result | Screenshot | Notes |
|---|---|---|---|
| [x] pass | Chromium loads the unpacked extension. Popup opens. No extension console error. | `popup-fresh-1920x1080-chromium.png` | Console log for the popup was empty. |
| [x] pass | Firefox temporary install on Xvfb. web-ext printed `Installed ... as a temporary add-on`. | `firefox-theme-on-1920x1080.png`, `firefox-theme-off-1920x1080.png`, `firefox-theme-on-2560x1440.png`, `firefox-theme-off-2560x1440.png` | Welcome skipped. The page viewport and the PNG are both 1920x1080 and both 2560x1440. No empty desktop. Theme on shows rain at blur 0. Theme off is the stock light page (`data-wg-enabled=false`, rain image `none`). |
| [x] pass | Toolbar icon files are present. | `assets/icons/icon-32.png` (in the repo) | The 32px droplet is smooth. The 16px file looks blocky if you enlarge it. That is the native 16px art, not a blur. |

## Defaults

| Check | Result | Screenshot | Notes |
|---|---|---|---|
| [x] pass | Fresh popup: theme on, blur 0px, darkness 0.00. | `popup-fresh-1920x1080-chromium.png` | Same card at 2560: `popup-fresh-2560x1440-chromium.png`. |
| [x] pass | grok.com signed out, theme on, rain visible, blur 0. | `grok-home-theme-on-1920x1080-chromium.png` | Inline style was `--wg-blur: 0px` and `--wg-darkness: 0`. |

## Each setting

Blur min 0, mid 16, max 32. Darkness min 0, mid 0.50, max 1.00. Density: no control. Background mode: rain only.

| Check | Result | Screenshot | Notes |
|---|---|---|---|
| [x] pass | Blur min / mid / max on the popup. Readouts 0px, 16px, 32px. | `popup-blur-min-1920x1080-chromium.png`, `popup-blur-mid-1920x1080-chromium.png`, `popup-blur-max-1920x1080-chromium.png` | Same three states also saved at 2560. Text fits. No scrollbar. |
| [x] pass | Darkness min / mid / max. Readouts 0.00, 0.50, 1.00. | `popup-dark-min-1920x1080-chromium.png`, `popup-dark-mid-1920x1080-chromium.png`, `popup-dark-max-1920x1080-chromium.png` | Same at 2560. |
| [x] pass | Rain is the only background. Cover, centered, sharp at 1920. | `rain-cover-1920x1080-chromium.png`, `grok-home-theme-on-1920x1080-chromium.png` | Pixel compare of the 1920 paint to the source, after undoing the mirror, was MAE 0. Scale 1.0. |
| [x] pass | 2560 cover scale 1.333, whole photo, no side crop. | `rain-cover-2560x1440-chromium.png`, `grok-home-theme-on-2560x1440-chromium.png` | Downscale of that shot back to 1920 matched the source within MAE 0.97. Droplets still read as sharp. This is the cover upscale the 0.2.3 brief asked for, not a blur. |

## Reset and theme off

| Check | Result | Screenshot | Notes |
|---|---|---|---|
| [x] pass | Reset button. Before: theme on, blur 24, darkness 0.60. After one click: theme on, blur 0, darkness 0.00. No confirm dialog. | `reset-before-popup-1920x1080.png`, `reset-after-popup-1920x1080.png`, `reset-before-popup-2560x1440.png`, `reset-after-popup-2560x1440.png` | The open grok.com tab updates from the same click. Home before is the darker rain; home after is blur 0 rain. |
| [x] pass | grok.com home before and after that reset, both viewports. | `reset-before-home-1920x1080.png`, `reset-after-home-1920x1080.png`, `reset-before-home-2560x1440.png`, `reset-after-home-2560x1440.png` | Rain stays on because the theme stays on. Darkness 0.60 is visibly darker than the reset. |
| [x] pass | Theme off on grok.com is the stock light page. No `--wg-*` inline styles, `data-wg-enabled="false"`, rain layer `background-image: none`. | `grok-home-theme-off-1920x1080-chromium.png`, `grok-home-theme-off-2560x1440-chromium.png` | Heading and composer stay in the same place as theme on. |
| [x] pass | Popup theme off is the checkbox cleared. The label stays "Theme on". There is no second on/off word. | `popup-off-1920x1080-chromium.png`, `popup-off-2560x1440-chromium.png` | Theme on: `popup-on-1920x1080-chromium.png` and `popup-on-2560x1440-chromium.png`. |

## Screens

| Screen | Result | Screenshot | Notes |
|---|---|---|---|
| [x] pass | Popup, both viewports, controls above. | `popup-*-1920x1080-chromium.png`, `popup-*-2560x1440-chromium.png` | Card is 280px. Labels are not clipped. No page scrollbar. |
| [x] pass | Options page: none exists. | none | Manifest has no options_ui. |
| [x] pass | grok.com home, signed out, theme on and off, both viewports. | `grok-home-theme-on-1920x1080-chromium.png`, `grok-home-theme-off-1920x1080-chromium.png`, `grok-home-theme-on-2560x1440-chromium.png`, `grok-home-theme-off-2560x1440-chromium.png` | Heading, composer, and cookie text are readable. No clipped labels. |
| [x] pass | Firefox grok.com home, theme on and theme off, both viewports. | `firefox-theme-on-1920x1080.png`, `firefox-theme-off-1920x1080.png`, `firefox-theme-on-2560x1440.png`, `firefox-theme-off-2560x1440.png` | PNG size equals the page viewport. Rain on is full-bleed. Theme off is the stock light page. A Google sign-in card from grok.com sits on the theme-off shots. |
| [ ] GME box check | Signed-in chat | none | This machine cannot log in. Not faked. |
| [ ] GME box check | Menus and dropdowns while signed in | none | The signed-out home did open its suggestion list. That list is readable. A signed-in menu was not opened. |
| [ ] GME box check | grok Settings dialog | none | Not opened. Requires a signed-in session. |

## Blur 0 sharpness

| Check | Result | Screenshot | Notes |
|---|---|---|---|
| [x] pass | blur(0px) saturate(1.18) matches a panel with no filter. Both checker samples had std 127.5. blur(32px) on the same panel had std 2.77. | `blur0-checker-chromium.png` | Glass tint stays. saturate does not soften the checker. |
