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
