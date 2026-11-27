# How to edit the words

You can change the words in GitHub. You do not need to change the code.

## Which file holds what

- `_locales/en/messages.json` holds every word the extension shows: the name, the description, and the popup labels.
- `docs/copy/amo.md` holds the Firefox Add-ons listing.
- `docs/copy/edge.md` holds the Edge Add-ons listing.
- `docs/copy/privacy.md` holds the privacy text. It is the only copy of that text.
- `docs/STORE.md` only tells you how to upload a package. It points here. Do not paste the listing or the privacy text back into that file.

## Rules

- Keep the keys. A key is the name on the left, such as `popupBlur`. Do not rename it and do not delete it.
- Edit only the `message` text. Leave `description` as the note that says where the words show, unless that note is wrong.
- Keep `$1` as it is. It stands for a number the extension fills in, such as the blur amount. Do not type the number yourself and do not join words together in the code.
- To add a language later, copy `_locales/en` to a new folder, such as `_locales/de`, and translate the `message` lines.
