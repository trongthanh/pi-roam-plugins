# Pi Roam Plugins

A monorepo of custom plugins for [Pi Roam](https://pi.dev/roam).

| Plugin | What it does |
| --- | --- |
| [Codex Images](packages/codex-images/) | Generate and preview PNGs in Roam chat with a ChatGPT subscription, without adding duplicate GPT chat models. |

## Install

In Pi Roam, open **Plugins → Add plugin** and enter
`git:github.com/trongthanh/pi-roam-plugins`, or run:

```sh
pi-roam plugin install git:github.com/trongthanh/pi-roam-plugins
```

This installs the repository as one source. Follow each plugin's README to
configure it.

## Development

Use Node.js 26.15.1 or newer and run these commands from the repository root:

```sh
npm ci --ignore-scripts
npm run check
npm test
```

To develop against the running app, add the absolute path of this checkout as a
folder source in Roam, then use **Apply** on the Plugins page after changes.

Add each new plugin under `packages/<plugin-name>/` with its own `package.json`,
`plugin.json`, facets, README and tests. The root npm workspace shares one
lockfile; `chord.plugins` tells Pi Roam to discover the packages in that directory.

[MIT License](LICENSE)
