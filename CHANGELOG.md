# Changelog

## 0.2.7

Toolbar click opens an in-page settings modal on grok.com (centered standalone window elsewhere). Blur and Darkness paint live while you drag. Upload stays in the panel. Selected request-card answers use a strong rim and badge. Live assistant messages get the same glass family as bot cards. Nested Base UI menus and checked menu rows share the opaque glass treatment.

## 0.2.6

Background reveal is a single pipeline: decide rain vs custom, hold the shell while the image loads, wait until it is decoded, then fade it in. Chromium and Firefox share the same reveal. Custom images use blob URLs on both engines. Chunk fetches run in parallel. Upload shows a saving state and clearer errors. Remove image re-reads storage on failure. Popup writes a first-paint mirror for blur and darkness. Repo docs match the live AMO listing.

## 0.2.5

Blur changes only the background image. Panel fill and panel backdrop-filter stay at the default slider values.

You can upload one background image. Reset keeps that image. Remove image restores rain.

The sidebar Unread dot keeps its fill and color when the theme is on. The Pinned icon stays recolored.

Question cards and cursor cards use the Settings glass. Titles, rows, badges, and details stay readable. The Messaged chip keeps the bot color.

Firefox loads the upload helper before the background script, so an image upload answers again. On Firefox a large upload is drawn by its own element, so the image is not stored in a CSS variable. Card badges and split buttons stay inside the card. Option rows darken on hover and focus. A slider move does not download the image again.

Remove image stays hidden until an image is stored. A later slider edit is not replaced by an older storage read.

Sidebar rows use a solid hover and focus fill, plus a 1px light rim, so the row stands out on mid rain. The active row keeps its own fill and uses the same rim. The New chat pill is unchanged.

A reload paints the last Blur and Darkness on the first frame. The first load after install shows the defaults until the page finishes loading.

The model picker and the Settings language list highlight the row under the pointer.

The composer shows the dark glass from the first frame, before the text box loads.

With an uploaded image, the sidebar uses the same glass as it does over the rain, so the image shows through it. That glass is a little darker so the sidebar text stays readable on a white image. The message cards and the composer keep their dark tint.

Background controls are in the popup. Open Background, choose an image, then Cover or Repeat. Tile size appears only for Repeat. Remove image appears only while an image is stored. There is no separate options page.

Darkness 0 is the old darkest rain. The slider only goes darker from there. Saved darkness values move to 0 once. Reset uses that same 0.

If an image is stored, the first frame is the plain dark page colour, not the rain. The image fades in when it is ready. Turning the theme off paints nothing. Removing the image brings the rain back.

A sidebar row under the pointer keeps a stronger light rim, so it still stands out on a white image at darkness 0. The open chat row keeps a dark pill, so its label stays readable there too.

Upload image opens a small tab. A good file is stored and the tab closes. A bad file stays open and shows the error.

Cover, Repeat, and tile size no longer blink the image back to the page colour.

## 0.2.4

Avatar photo disks and bot marks keep their theme-off fill and color when the theme is on. The Primary Bot corner badge keeps its orange disk and white glyph. Working bot marks, which have no gaze mark, keep their color too. The empty status dot beside a Working mark keeps its fill, and the mark svg does not inherit the sidebar's light icon color.

## 0.2.3

Renamed from Grok Rainy Glass Web Theme to Grok Web Themer.
