# Changelog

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

## 0.2.4

Avatar photo disks and bot marks keep their theme-off fill and color when the theme is on. The Primary Bot corner badge keeps its orange disk and white glyph. Working bot marks, which have no gaze mark, keep their color too. The empty status dot beside a Working mark keeps its fill, and the mark svg does not inherit the sidebar's light icon color.

## 0.2.3

Renamed from Grok Rainy Glass Web Theme to Grok Web Themer.
