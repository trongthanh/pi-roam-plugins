# UI Preferences

Open the account menu, choose **Your preferences → Preferences**, and find **UI Preferences**. The choices are saved to your Pi Roam account and take effect without a reload.

| Setting | Plugin default | Other choices |
| --- | --- | --- |
| Accent color | Pi Roam default | Calamine Blue, Turquoise Green, Cream Yellow, Coral Red, Amethyst Violet |
| UI font | SF Pro Display | Niphra Sans (Default), curated installed fonts in the local desktop app |
| Chat font | Inherit UI Font (current UI font name) | Same curated installed families as the UI font |
| Monospace font | SF Mono | Niphra Mono (Default), installed fixed-width families in the local desktop app |
| Chat text size | Normal (default) | Small (0.875 rem), Large (1.125 rem), Extra large (1.25 rem) |
| Syntax theme | Dracula-inspired | GitHub-inspired, Solarized-inspired, Catppuccin, One Dark-inspired, Pi Roam default |

Accent swatches use Earendil’s design tokens. On small screens the palette wraps below the setting label. The selected color follows Pi Roam’s light/dark appearance and applies to the top-bar account button, primary buttons, links, focus rings and selected controls. Status colors and syntax highlighting are unchanged.

The syntax palettes follow Pi Roam's own light/dark appearance. Dracula-inspired pairs Alucard with Dracula, Catppuccin pairs Latte with Mocha, and One Dark-inspired pairs One Light with One Dark. The colors are adapted for contrast on Pi Roam's backgrounds. They recolor highlighted code blocks, tool steps, diffs and other surfaces that use Elanor's code tokens, without changing the surrounding UI or how languages are tokenized. The chat input uses the UI font. The chat font and text size settings apply to sent and received message prose on desktop and mobile, while code remains monospace. Neither setting changes the native terminal's rendering or the content of embedded apps/widgets.

The plugin does not bundle or download fonts. The UI uses SF Pro Display if the client exposes it (install it locally for the exact Display face); otherwise it uses the client's system UI font. Code uses SF Mono if it is available to the client, otherwise the system monospace stack. Source Serif 4 is an option when installed locally, just like the other discovered fonts.

## Desktop font discovery

For a Pi owner using the native desktop app with a local (loopback) Pi, the plugin checks the system font catalog with AppKit on macOS, the Windows font collection on Windows, or Fontconfig (`fc-list`) on Linux. The server returns only UI allowlist matches and public fixed-width family names, not font files or paths. Reopen Preferences after installing fonts; results can be cached for up to a minute.

The UI and Chat lists both include installed matches for SF Pro Display, Helvetica and Helvetica Neue, Inter, Roboto, New York, Source Serif 4, Georgia, and a selection of familiar system sans and serif faces. The monospace list is not restricted to an allowlist. macOS uses the fixed-pitch flag and checks glyph advances to exclude dual-width fonts; Windows compares representative glyph advances; Linux uses Fontconfig’s monospace and character-cell classifications.

Saved choices remain visible when a font is missing. Discovery checks the system's font catalog, not what the embedded browser exposes to a page, so the plugin uses fallback fonts when necessary. Standard browser pages and desktop connections to a remote Pi do not request a server font inventory.

## Install or remove

Pi Roam plugin ID: `trongthanh.ui-preferences`. Earlier saved choices are not migrated to this ID.

Requires Pi Roam 1.12 or newer in the 1.x series. Add this package folder from the owner’s **Plugins → Add plugin**, or run `pi-roam plugin install /absolute/path/to/packages/ui-preferences`. Disable **UI Preferences** from **Plugins** to restore built-in styling for everyone, or select the default option for an individual setting.

## Development

From this package run `npm run check` and `npm test` after installing workspace dependencies. This plugin uses Pi Roam's preference API and stylesheet tokens, not patches to Pi Roam. The user-text selector targets the current Elanor Message.Text class prefix; verify it after a major UI upgrade.

From the repository root, run `node --test packages/ui-preferences/test/accent-layout.browser.test.js` to check the mobile palette in Chromium. Set `CHROMIUM_BIN` if Chrome or Chromium is not on the test runner’s search path.
