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

## Drafts on every device

Start a prompt in a session on one device and continue it on another: attach a
photo on your phone, then type on your desktop, or the other way round. Text,
mentions, quotes, long pastes and uploaded files follow you as you write. Sending
or clearing the prompt clears it everywhere.

- If two devices change different parts of a draft, both changes are kept. If
  they change the same part, you get both versions, one below the other.
- A file appears on your other devices once its upload finishes. While one is
  uploading, or its upload has failed, the draft doesn't sync on that device.
- Only prompts in an existing session sync. On the new-session screen, Pi Roam
  keeps the draft and its files in the browser until you send the first message.
- Drafts over about 200,000 characters stay on their device.

Pi Roam itself keeps drafts only in each browser. This feature also saves them on
your Pi server, per person and conversation; other people using the session can't
see yours through it. They are deleted with the session or person.

## Unread Inbox

Open **Inbox → Unread** to see sessions with a new finished answer or an
unchecked stopped main run, newest activity first, from the last seven days.
The list shows at most one row per session. Open the session to check its run:
finished answers use Pi Roam's normal transcript read marks, and a stopped run
clears when you open its main chat in the foreground. **Unread** sits
between the native **Waiting for me** and **History** tabs (**History** shows
once you have some). The Inbox badge counts unread sessions plus
waiting requests.

This feature uses the session summaries Pi Roam publishes. A run with no final
answer is listed only if the session reports it as stopped. Pi Roam 1.12 has no
Inbox tab extension slot, so markup changes may require an update.

## Development

From the repository root, run `npm run test:page -w packages/qol` to exercise
image attachments, draft sync and the Inbox with Chrome or Chromium. The browser tests
are ES modules (`.js` under this package's `"type": "module"`).
