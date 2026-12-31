# Pi Roam QoL

Small quality-of-life improvements for Pi Roam. Install the repository as a
plugin source using the [root instructions](../../README.md#install) and enable
**Pi Roam QoL**.

## Copy path

In the **Files** pane, click the copy icon next to **…**. Choose **Copy folder
path** for the folder shown in the breadcrumbs, or **Copy file path** when the
pane is showing or highlighting a file. The action copies the full path on the
file's machine, not a Pi Roam URL or a shell-quoted string.

- Open a folder link in chat, then use the Files pane's copy icon.
- For an open file preview, you can also use its built-in **… → Copy path**.
- The button shows a check mark on success or an error icon if clipboard access
  is blocked.

This feature runs in the page: it doesn't read file contents or send paths
anywhere. Pi Roam 1.12 has no Files menu extension slot, so the feature uses the
pane's existing markup to place the button. A Pi Roam update won't overwrite
this plugin, but markup changes may require updating the feature.

## Image attachment previews

Paste or attach images to a prompt to see a strip of thumbnails above the
input. Thumbnails follow the order of badges in the draft, including when two
images have the same name. Removing a badge removes its thumbnail. Click a
thumbnail or image badge to open it in Pi Roam's **File** pane once the upload
has landed. While an image is still local (including on the new-session
screen), a large preview opens in a dialog instead.

Supports the native Picture viewer's formats: PNG, JPEG, GIF, WebP, AVIF, BMP
and ICO. This doesn't change the upload or what gets sent. The strip uses the
composer's draft value and places its UI in the existing composer header;
changes to the composer's markup may require an update.

## Development

From the repository root, run `npm run test:page -w packages/qol` to exercise
attachments in the real composer with Chrome or Chromium. The browser test is
an ES module (`.js` under this package's `"type": "module"`).
