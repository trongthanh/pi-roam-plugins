# UI Preferences

Open the account menu, choose **Your preferences → Preferences**, and find **UI Preferences**. The choices are saved to your Pi Roam account and take effect without a reload.

| Setting | Plugin default | Other choices |
| --- | --- | --- |
| UI font | SF Pro Display | Pi Roam default |
| Monospace font | SF Mono | Pi Roam default |
| Chat font | Source Serif 4 | Pi Roam default |
| Syntax theme | Dracula-inspired | GitHub-inspired, Solarized-inspired, Catppuccin, One Dark-inspired, Pi Roam default |

The syntax palettes follow Pi Roam's own light/dark appearance. Dracula-inspired pairs Alucard with Dracula, Catppuccin pairs Latte with Mocha, and One Dark-inspired pairs One Light with One Dark. The colors are adapted for contrast on Pi Roam's backgrounds. They recolor highlighted code blocks, tool steps, diffs and other surfaces that use Elanor's code tokens, without changing the surrounding UI or how languages are tokenized. The chat font changes transcript prose; code remains monospace. Neither setting changes the native terminal's rendering or the content of embedded apps/widgets.

Apple's fonts are not redistributed. The UI uses SF Pro Display if the client exposes it (install it locally for the exact Display face); otherwise it uses the client's system UI font. Code uses SF Mono if it is available to the client, otherwise the system monospace stack. Adobe's Source Serif 4 roman and italic variable fonts are served with the plugin; no third-party font connection is required. See [OFL.md](fonts/OFL.md) and the [upstream release](https://github.com/adobe-fonts/source-serif/tree/4.005R).

## Install or remove

Requires Pi Roam 1.12 or newer in the 1.x series. Add this package folder from the owner’s **Plugins → Add plugin**, or run `pi-roam plugin install /absolute/path/to/packages/ui-preferences`. Disable **UI Preferences** from **Plugins** to restore built-in styling for everyone, or select **Pi Roam default** for an individual setting.

## Development

From this package run `npm run check` and `npm test` after installing workspace dependencies. This plugin uses Pi Roam's preference API and stylesheet tokens, not patches to Pi Roam. The user-text selector targets the current Elanor Message.Text class prefix; verify it after a major UI upgrade.
