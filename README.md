# Pi Roam Plugins

A monorepo of custom plugins for [Pi Roam](https://pi.dev/roam).

| Plugin | What it does |
| --- | --- |
| [Browser](packages/browser/) | Browse the web in a pane beside your session that stays signed in, and let agents use it too. |
| [Codex Images](packages/codex-images/) | Generate and preview PNGs in Roam chat with a ChatGPT subscription, without adding duplicate GPT chat models. |
| [Pi Roam QoL](packages/qol/) | Copy file paths, preview image attachments, show a new session's folder, continue a draft on another device, undo and edit your last message, and find unread agent runs in the Inbox. |
| [OpenTelemetry](packages/telemetry/) | Send agent usage to Claude Code's OpenTelemetry endpoint under the same metric names. Off by default; turn it on per project. |
| [UI Preferences](packages/ui-preferences/) | Choose UI, code and chat fonts and a light/dark syntax palette in Preferences. |

## Plugin names

The table above shows display titles. Each folder under `packages/` has an npm
name of the form `@trongthanh/pi-roam-<folder>`. Pi Roam uses the separate,
stable ID declared in `plugin.json` and repeated in `plugin.ts`:

| Folder | Pi Roam ID |
| --- | --- |
| `browser` | `trongthanh.browser` |
| `codex-images` | `trongthanh.codex-images` |
| `qol` | `trongthanh.qol` |
| `telemetry` | `trongthanh.telemetry` |
| `ui-preferences` | `trongthanh.ui-preferences` |

For new plugins, use `trongthanh.<folder>` with a kebab-case folder name. Keep
existing IDs stable: Pi Roam uses them to identify plugins and namespace persisted
settings and kinds.

## Install

In Pi Roam, open **Plugins → Add plugin** and enter
`git:github.com/trongthanh/pi-roam-plugins`, or run:

```sh
pi-roam plugin install git:github.com/trongthanh/pi-roam-plugins
```

This installs the repository as one source. Follow each plugin's README to
configure it.

## Development

Use Node.js 26.15.1 or newer, matching the Pi Roam CLI minimum. `.nvmrc`
selects the latest Node 26 release. Run these commands from the repository root:

```sh
npm ci --ignore-scripts
npm run check
npm test
```

`npm run check` runs TypeScript and `pi-roam plugin check` for each plugin.

To develop against the running app, add the absolute path of this checkout as a
folder source in Roam, then use **Apply** on the Plugins page after changes.
The desktop app uses its bundled runtime independently of this repo's Node version.

Add each new plugin under `packages/<plugin-name>/` with its own `package.json`,
`plugin.json`, facets, README and tests. The root npm workspace shares one
lockfile; `chord.plugins` tells Pi Roam to discover the packages in that directory.

[MIT License](LICENSE)
