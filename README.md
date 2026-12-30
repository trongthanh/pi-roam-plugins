# Pi Roam Plugins

A monorepo of custom plugins for [Pi Roam](https://pi.dev/roam).

| Plugin | What it does |
| --- | --- |
| [Anthropic OAuth](packages/anthropic-oauth/) | Sign in to Claude in Roam and stream chat through CLIProxyAPI. **Not tested with a live account.** |
| [Codex Images](packages/codex-images/) | Generate and preview PNGs in Roam chat with a ChatGPT subscription, without adding duplicate GPT chat models. |
| [Pi Roam QoL](packages/qol/) | Quality-of-life improvements, starting with copying paths from the Files pane. |
| [OpenTelemetry](packages/telemetry/) | Send agent usage to Claude Code's OpenTelemetry endpoint under the same metric names. Off by default; turn it on per project. |
| [UI Preferences](packages/ui-preferences/) | Choose UI, code and chat fonts and a light/dark syntax palette in Preferences. |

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
